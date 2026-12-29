"""Sayso Phase 1 gateway: audio in, polished text out. Stores and logs no content."""
import array
import asyncio
import hmac
import json
import logging
import os
import re
import sys
import tempfile
import time
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

API_KEY = os.environ["SAYSO_API_KEY"]
if len(API_KEY) < 24:
    raise RuntimeError("SAYSO_API_KEY must be at least 24 characters. Run scripts/setup.sh.")
SPEECH_URL = os.environ.get("SPEECH_URL", "http://speech:8000")
CLEANUP_URL = os.environ.get("CLEANUP_URL", "http://cleanup:8000")
VOCABULARY_FILE = Path(os.environ.get("VOCABULARY_FILE", "/config/vocabulary.txt"))
CLEANUP_NAME = os.environ.get("CLEANUP_NAME", "cleanup")
# Server-specific request fields. This default turns off "thinking" on vLLM.
CLEANUP_OPTIONS = json.loads(os.environ.get(
    "CLEANUP_OPTIONS", '{"chat_template_kwargs": {"enable_thinking": false}}'))
CLEANUP_TIMEOUT = float(os.environ.get("CLEANUP_TIMEOUT", "8"))
CLEANUP_CONNECT_TIMEOUT = 0.5  # if the cleanup server is down, give up fast and use raw text
CLEANUP_LOAD_TIMEOUT = 300   # how long a background load of the cleanup model may take
CLEANUP_PROMPT = (Path(__file__).parent / "cleanup_prompt.txt").read_text(encoding="utf-8").strip()

# Optional: another Mutrr server that does the dictations. This one takes over if it can't.
UPSTREAM_URL = os.environ.get("UPSTREAM_URL", "").rstrip("/")
UPSTREAM_KEY = os.environ.get("UPSTREAM_KEY", "")
UPSTREAM_TIMEOUT = httpx.Timeout(20, connect=1)
UPSTREAM_PAUSE = 60          # seconds to leave it alone after it fails

MAX_UPLOAD = 25 * 1024 * 1024
MAX_SECONDS = 600            # vLLM refuses longer clips by default
MIN_CLEANUP_WORDS = 4        # very short dictations skip cleanup
SILENCE_PEAK = 200           # out of 32767
MAX_HINT_CHARS = 4000
BYTES_PER_SECOND = 32000     # 16 kHz, 16-bit, mono

log = logging.getLogger("uvicorn.error")


loading: asyncio.Task | None = None  # the background load, if one has been started


async def load_cleanup(http: httpx.AsyncClient) -> None:
    """Send one tiny request with a long limit, so the cleanup model can finish loading."""
    start = time.perf_counter()
    try:
        reply = await http.post(
            f"{CLEANUP_URL}/v1/chat/completions",
            json={**CLEANUP_OPTIONS, "model": CLEANUP_NAME, "max_tokens": 1,
                  "messages": [{"role": "user", "content": "Hi"}]},
            timeout=httpx.Timeout(CLEANUP_LOAD_TIMEOUT, connect=CLEANUP_CONNECT_TIMEOUT))
        reply.raise_for_status()
        log.info("cleanup model ready after %.1fs", time.perf_counter() - start)
    except httpx.HTTPError as error:
        log.warning("cleanup model did not load: %s", type(error).__name__)


def start_loading(http: httpx.AsyncClient) -> None:
    """Load in the background, one at a time. Giving up on a request can cancel the server's own
    load, so without this a load slower than CLEANUP_TIMEOUT would restart on every dictation."""
    global loading
    if loading is None or loading.done():
        loading = asyncio.create_task(load_cleanup(http))


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with httpx.AsyncClient(timeout=60, trust_env=False) as client:
        app.state.http = client
        start_loading(client)
        yield
        if loading:
            loading.cancel()


app = FastAPI(title="Mutrr", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def require_key(request: Request) -> None:
    given = request.headers.get("x-sayso-key", "")
    if not given:
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        given = token if scheme.lower() == "bearer" else ""
    if not hmac.compare_digest(given.strip().encode(), API_KEY.encode()):
        raise HTTPException(401, "Missing or wrong Mutrr key")


def load_vocabulary() -> tuple[list[str], list[str]]:
    """Return (correct terms, notes for the cleanup model).

    Reads vocabulary.txt plus an optional vocabulary.personal.txt beside it.
    A line is a term, or "what is heard => what to write".
    """
    terms, notes = {}, {}
    for path in (VOCABULARY_FILE, VOCABULARY_FILE.with_suffix(".personal.txt")):
        try:
            lines = path.read_text(encoding="utf-8-sig").splitlines()
        except FileNotFoundError:
            continue
        for line in map(str.strip, lines):
            if not line or line.startswith("#"):
                continue
            heard, arrow, term = (part.strip() for part in line.partition("=>"))
            if not arrow:
                heard, term = "", heard
            if term:
                terms.setdefault(term)
                notes.setdefault(f'{term} (may be misheard as "{heard}")' if heard else term)
    return list(terms), list(notes)


def words(text: str) -> list[str]:
    return re.findall(r"[^\W_]+(?:['’][^\W_]+)*", text.lower())


async def to_pcm(data: bytes) -> bytes:
    """Convert any recording to 16 kHz mono PCM. The temp file lives on tmpfs."""
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "audio"
        source.write_bytes(data)
        process = await asyncio.create_subprocess_exec(
            "ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
            "-i", str(source), "-t", str(MAX_SECONDS + 1), "-vn", "-ac", "1", "-ar", "16000",
            "-f", "s16le", "pipe:1",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            pcm, _ = await asyncio.wait_for(process.communicate(), 60)
        except BaseException:
            if process.returncode is None:
                process.kill()
                await process.wait()
            raise
    if process.returncode != 0:
        raise HTTPException(400, "Could not read that audio file")
    return pcm


def is_silent(pcm: bytes) -> bool:
    samples = array.array("h", pcm[: len(pcm) // 2 * 2])
    if sys.byteorder == "big":
        samples.byteswap()
    return not samples or max(max(samples), -min(samples)) < SILENCE_PEAK


def wav(pcm: bytes) -> bytes:
    import io
    import wave
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(pcm)
    return buffer.getvalue()


async def transcribe(http: httpx.AsyncClient, pcm: bytes, language: str, hint: str) -> str:
    form = {"model": "speech", "response_format": "json", "temperature": "0"}
    if language and language != "auto":
        form["language"] = language.split("-")[0].lower()
    if hint:
        form["prompt"] = hint
    try:
        reply = await http.post(f"{SPEECH_URL}/v1/audio/transcriptions", data=form,
                                files={"file": ("audio.wav", wav(pcm), "audio/wav")})
        reply.raise_for_status()
        return reply.json()["text"].strip()
    except (httpx.HTTPError, KeyError, ValueError) as error:
        log.error("speech model failed: %s", type(error).__name__)
        raise HTTPException(502, "The speech model is unavailable") from error


def cleanup_problem(raw: str, cleaned: str, vocabulary: list[str]) -> str | None:
    """Catch cleanups that answered, padded or gutted the dictation."""
    before, after = words(raw), words(cleaned)
    if not after:
        return "empty"
    if len(after) > len(before) * 1.3 + 4:
        return "too_long"
    if len(after) < len(before) * 0.35:
        return "too_short"
    known = set(before) | set(words(" ".join(vocabulary)))
    content = [w for w in after if not any(c.isdigit() for c in w)]
    new = [w for w in content if w not in known]
    if len(new) > max(3, len(content) * 0.35):
        return "too_different"
    return None


async def clean(http: httpx.AsyncClient, raw: str, vocabulary: list[str],
                notes: list[str] | None = None) -> tuple[str, str]:
    """Return (text, status). Any failure returns the raw transcript."""
    if len(words(raw)) < MIN_CLEANUP_WORDS:
        return raw, "skipped_short"
    if loading and not loading.done():
        return raw, "fallback_loading"  # do not keep the speaker waiting
    system = CLEANUP_PROMPT
    if vocabulary:
        system += "\n\nVocabulary:\n" + "\n".join(notes or vocabulary)
    body = {
        **CLEANUP_OPTIONS,
        "model": CLEANUP_NAME,
        "temperature": 0,
        "max_tokens": min(4096, len(raw) + 64),
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": f"<dictation>\n{raw}\n</dictation>"},
        ],
    }
    try:
        # wait_for caps the whole request; httpx timeouts only cap each read.
        reply = await asyncio.wait_for(
            http.post(f"{CLEANUP_URL}/v1/chat/completions", json=body,
                      timeout=httpx.Timeout(CLEANUP_TIMEOUT, connect=CLEANUP_CONNECT_TIMEOUT)),
            CLEANUP_TIMEOUT)
        reply.raise_for_status()
        choice = reply.json()["choices"][0]
        if choice.get("finish_reason") != "stop":
            return raw, "fallback_truncated"
        text = re.sub(r"</?dictation>", "", choice["message"]["content"] or "").strip()
    except (httpx.HTTPError, TimeoutError, KeyError, IndexError, TypeError, ValueError) as error:
        log.warning("cleanup failed, using raw text: %s", type(error).__name__)
        if isinstance(error, (TimeoutError, httpx.ReadTimeout)):
            start_loading(http)
        return raw, "fallback_error"
    problem = cleanup_problem(raw, text, vocabulary)
    return (raw, f"fallback_{problem}") if problem else (text, "cleaned")


upstream_paused_until = 0.0


async def ask_upstream(http: httpx.AsyncClient, data: bytes, form: dict[str, str]) -> dict | None:
    """The other server's whole answer, or None if this server should do the work."""
    global upstream_paused_until
    if not UPSTREAM_URL or time.monotonic() < upstream_paused_until:
        return None
    try:
        reply = await http.post(f"{UPSTREAM_URL}/v1/audio/transcriptions", data=form,
                                files={"file": ("audio", data)}, headers={"X-Sayso-Key": UPSTREAM_KEY},
                                timeout=UPSTREAM_TIMEOUT)
        reply.raise_for_status()
        answer = reply.json()
        if not isinstance(answer["text"], str):
            raise TypeError
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as error:
        log.warning("upstream failed, using this server: %s", type(error).__name__)
        upstream_paused_until = time.monotonic() + UPSTREAM_PAUSE
        return None
    return answer


@app.post("/v1/audio/transcriptions", dependencies=[Depends(require_key)])
@app.post("/audio/transcriptions", dependencies=[Depends(require_key)])
async def dictate(request: Request, file: UploadFile = File(...), model: str = Form("sayso"),
                  language: str = Form(""), prompt: str = Form("")):
    """OpenAI-compatible. model=sayso gives polished text, model=sayso-raw skips cleanup."""
    start = time.perf_counter()
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "Recording is larger than 25 MB")
    form = {"model": model, "language": language, "prompt": prompt}
    if answer := await ask_upstream(request.app.state.http, data, form):
        log.info("dictation upstream cleanup=%s ms=%d", answer.get("cleanup"),
                 (time.perf_counter() - start) * 1000)
        return answer
    pcm = await to_pcm(data)
    seconds = len(pcm) / BYTES_PER_SECOND
    if seconds > MAX_SECONDS:
        raise HTTPException(413, "Recording is longer than 10 minutes")
    converted = time.perf_counter()

    vocabulary, notes = load_vocabulary()
    # The app sends its own dictionary too. Words already in the vocabulary are not repeated.
    known = {term.casefold() for term in vocabulary}
    extra = [term for part in prompt.split(",") if (term := part.strip()) and term.casefold() not in known]
    hint = ", ".join([*vocabulary, *extra])[:MAX_HINT_CHARS]
    http = request.app.state.http
    raw = "" if is_silent(pcm) else await transcribe(http, pcm, language, hint)
    if hint and not is_silent(pcm) and (not raw or words(raw) == words(hint)):
        # A long vocabulary can make the model return nothing, or echo the list back.
        raw = await transcribe(http, pcm, language, "")
    heard = time.perf_counter()

    if not raw:
        text, status = "", "no_speech"
    elif model == "sayso-raw":
        text, status = raw, "off"
    else:
        text, status = await clean(request.app.state.http, raw, vocabulary, notes)
    done = time.perf_counter()

    timing = {"convert": round((converted - start) * 1000), "speech": round((heard - converted) * 1000),
              "cleanup": round((done - heard) * 1000), "total": round((done - start) * 1000)}
    log.info("dictation audio=%.1fs cleanup=%s ms=%s", seconds, status, timing)
    return {"text": text, "raw_text": raw, "cleanup": status, "timing_ms": timing}


NOTES_FIELDS = ("messages", "stream", "temperature", "max_tokens")
NOTES_TIMEOUT = 600          # a long call can take minutes to write up
MAX_NOTES_BODY = 4 * 1024 * 1024


@app.post("/v1/chat/completions", dependencies=[Depends(require_key)])
async def notes(request: Request):
    """Call notes. Passes the app's messages to the cleanup model and its answer straight back."""
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > MAX_NOTES_BODY:
            raise HTTPException(413, "That is too long for the notes model")
    try:
        asked = json.loads(data)
        body = {name: asked[name] for name in NOTES_FIELDS if name in asked}
        if not isinstance(body["messages"], list):
            raise TypeError
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(400, "Send a list of messages") from error
    http = request.app.state.http
    start = time.perf_counter()
    try:
        reply = await http.send(http.build_request(
            "POST", f"{CLEANUP_URL}/v1/chat/completions",
            json={**CLEANUP_OPTIONS, **body, "model": CLEANUP_NAME},
            timeout=httpx.Timeout(NOTES_TIMEOUT, connect=5)), stream=True)
    except httpx.HTTPError as error:
        log.error("notes model failed: %s", type(error).__name__)
        raise HTTPException(502, "The notes model is unavailable") from error

    async def answer():
        try:
            async for part in reply.aiter_bytes():
                yield part
        finally:
            await reply.aclose()
            log.info("notes status=%d ms=%d", reply.status_code, (time.perf_counter() - start) * 1000)

    return StreamingResponse(answer(), reply.status_code,
                             media_type=reply.headers.get("content-type", "application/json"))


@app.get("/v1/models", dependencies=[Depends(require_key)])
async def models():
    return {"object": "list", "data": [{"id": m, "object": "model", "owned_by": "sayso"}
                                       for m in ("sayso", "sayso-raw")]}


@app.get("/health")
async def health(request: Request):
    async def up(url: str) -> bool:
        try:
            # Ollama has no /health and answers 404, which still means it is up.
            return (await request.app.state.http.get(f"{url}/health", timeout=3)).status_code in (200, 404)
        except httpx.HTTPError:
            return False
    speech, cleanup = await asyncio.gather(up(SPEECH_URL), up(CLEANUP_URL))
    if not speech:
        raise HTTPException(503, {"speech": speech, "cleanup": cleanup})
    return {"status": "ok" if cleanup else "degraded", "speech": speech, "cleanup": cleanup}


# The phone page. It holds no data and asks for the key itself, so anyone who can reach the
# server may load it. Phones only allow the microphone over https.
PHONE_RULES = ("default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; "
               "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


@app.middleware("http")
async def phone_headers(request: Request, call_next):
    reply = await call_next(request)
    if request.url.path.startswith("/phone"):
        reply.headers["Content-Security-Policy"] = PHONE_RULES
        reply.headers["X-Content-Type-Options"] = "nosniff"
        reply.headers["Referrer-Policy"] = "no-referrer"
        reply.headers["Cache-Control"] = "no-cache"
    return reply


@app.get("/", include_in_schema=False)
async def home():
    return RedirectResponse("/phone/")


app.mount("/phone", StaticFiles(directory=Path(__file__).parent / "phone", html=True), name="phone")
