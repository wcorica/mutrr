"""Runs the real gateway and ffmpeg against stand-in models, so no GPU is needed."""
import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "gateway"), str(ROOT / "eval")]
KEY = "test-key-" + "x" * 24
os.environ["SAYSO_API_KEY"] = KEY
import app as gateway  # noqa: E402
import compare  # noqa: E402

RAW = "um send the clean neutral order on tuesday no wednesday please"
GOOD = "Send the Clean Nutra order on Wednesday, please."


def audio(tmp_path, kind="webm", source="sine=frequency=300:duration=2"):
    path = tmp_path / f"a.{kind}"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", source, str(path)], check=True)
    return path.read_bytes()


@pytest.fixture
def server(tmp_path, monkeypatch):
    vocabulary = tmp_path / "v.txt"
    vocabulary.write_text("# note\nClean Nutra\n", encoding="utf-8")
    monkeypatch.setattr(gateway, "VOCABULARY_FILE", vocabulary)
    state = {"raw": RAW, "reply": GOOD, "finish": "stop", "status": 200, "speech_status": 200, "calls": []}

    def fake(request):
        body = request.read()
        state["calls"].append((request.url.path, body))
        if request.url.path == "/health":
            return httpx.Response(state["speech_status"] if request.url.host == "speech" else state["status"])
        if "transcriptions" in request.url.path:
            text = state.get("with_hint", state["raw"]) if b'name="prompt"' in body else state["raw"]
            return httpx.Response(state["speech_status"], json={"text": text})
        return httpx.Response(state["status"], json={"choices": [
            {"finish_reason": state["finish"], "message": {"content": state["reply"]}}]})

    monkeypatch.setattr(gateway, "start_loading", lambda http: None)  # not at startup
    with TestClient(gateway.app) as client:
        monkeypatch.undo()
        monkeypatch.setattr(gateway, "VOCABULARY_FILE", vocabulary)
        monkeypatch.setattr(gateway, "loading", None)
        gateway.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(fake))
        client.state = state
        yield client


def post(client, data, headers=None, path="/v1/audio/transcriptions", **form):
    return client.post(path, files={"file": ("audio.webm", data)}, data=form,
                       headers={"X-Sayso-Key": KEY} if headers is None else headers)


@pytest.mark.parametrize("kind", ["webm", "wav", "m4a", "mp3", "ogg"])
def test_formats_and_cleanup(server, tmp_path, kind):
    reply = post(server, audio(tmp_path, kind), prompt="Ashwagandha", language="en-GB")
    assert reply.status_code == 200, reply.text
    assert reply.json()["text"] == GOOD and reply.json()["raw_text"] == RAW
    speech, cleanup = server.state["calls"]
    assert b"RIFF" in speech[1] and b"Clean Nutra, Ashwagandha" in speech[1]
    assert b'name="language"\r\n\r\nen\r\n' in speech[1]
    sent = json.loads(cleanup[1])
    assert sent["chat_template_kwargs"] == {"enable_thinking": False}
    assert "Clean Nutra" in sent["messages"][0]["content"] and RAW in sent["messages"][1]["content"]


def test_auth(server, tmp_path):
    data = audio(tmp_path)
    assert post(server, data, headers={}).status_code == 401
    assert post(server, data, headers={"X-Sayso-Key": "wrong"}).status_code == 401
    assert post(server, data, headers={"Authorization": f"Bearer {KEY}"}, path="/audio/transcriptions").status_code == 200
    assert server.get("/v1/models").status_code == 401


def test_raw_and_short_skip_cleanup(server, tmp_path):
    data = audio(tmp_path)
    assert post(server, data, model="sayso-raw").json()["text"] == RAW
    server.state["raw"] = "Sounds good."
    assert post(server, data).json()["cleanup"] == "skipped_short"
    assert all("chat" not in path for path, _ in server.state["calls"])


@pytest.mark.parametrize("change,status", [
    ({"status": 500}, "fallback_error"),
    ({"finish": "length"}, "fallback_truncated"),
    ({"reply": ""}, "fallback_empty"),
    ({"reply": "Order"}, "fallback_too_short"),
    ({"reply": "word " * 40}, "fallback_too_long"),
    ({"reply": "I cannot help because my knowledge lacks access here."}, "fallback_too_different"),
])
def test_bad_cleanup_returns_raw(server, tmp_path, change, status):
    server.state.update(change)
    result = post(server, audio(tmp_path)).json()
    assert (result["text"], result["cleanup"]) == (RAW, status)


def test_silence_and_echoed_vocabulary(server, tmp_path):
    assert post(server, audio(tmp_path, source="anullsrc=d=2")).json()["cleanup"] == "no_speech"
    assert server.state["calls"] == []
    server.state.update(raw="", with_hint="Clean Nutra.")
    assert post(server, audio(tmp_path)).json()["text"] == ""


@pytest.mark.parametrize("with_hint", ["", "Clean Nutra."])
def test_vocabulary_never_loses_a_dictation(server, tmp_path, with_hint):
    server.state["with_hint"] = with_hint
    assert post(server, audio(tmp_path)).json()["raw_text"] == RAW


def test_personal_vocabulary_and_corrections(server, tmp_path):
    (tmp_path / "v.personal.txt").write_text("berber een => berberine\nClean Nutra\nMike\n", encoding="utf-8")
    post(server, audio(tmp_path))
    speech, cleanup = server.state["calls"]
    assert b"Clean Nutra, berberine, Mike\r\n" in speech[1]
    assert 'berberine (may be misheard as "berber een")' in json.loads(cleanup[1])["messages"][0]["content"]


def test_slow_cleanup_model_loads_in_background(server, tmp_path, monkeypatch):
    """Like Ollama: the model needs 1 s to load, and hanging up cancels the load."""
    model = {"loaded": False, "started": 0}

    async def fake(request):
        if "transcriptions" in request.url.path:
            return httpx.Response(200, json={"text": RAW})
        if not model["loaded"]:
            model["started"] += 1
            await asyncio.sleep(1)
            model["loaded"] = True
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": GOOD}}]})

    monkeypatch.setattr(gateway, "CLEANUP_TIMEOUT", 0.2)
    gateway.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(fake))
    data = audio(tmp_path)
    first, second = post(server, data).json(), post(server, data).json()
    assert (first["text"], first["cleanup"]) == (RAW, "fallback_error")
    assert (second["text"], second["cleanup"]) == (RAW, "fallback_loading")
    assert second["timing_ms"]["cleanup"] < 100
    time.sleep(1.3)
    assert post(server, data).json()["cleanup"] == "cleaned"
    assert model["started"] == 2  # the cancelled one, then a single background load


def test_cleanup_server_down_starts_no_load(server, tmp_path):
    def down(request):
        if "chat" in request.url.path:
            raise httpx.ConnectTimeout("down")
        return httpx.Response(200, json={"text": RAW})
    gateway.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(down))
    assert post(server, audio(tmp_path)).json()["cleanup"] == "fallback_error"
    assert gateway.loading is None


def test_errors_and_limits(server, tmp_path):
    assert post(server, b"not audio").status_code == 400
    assert post(server, b"0" * (gateway.MAX_UPLOAD + 1)).status_code == 413
    assert post(server, audio(tmp_path, "mp3", "sine=duration=605")).status_code == 413
    server.state["speech_status"] = 500
    assert post(server, audio(tmp_path)).status_code == 502
    assert server.get("/health").status_code == 503


def test_logs_hold_no_content(server, tmp_path, caplog):
    caplog.set_level("DEBUG")
    post(server, audio(tmp_path))
    ours = " ".join(r.getMessage() for r in caplog.records)
    assert "dictation audio=" in ours and "wednesday" not in ours.lower()


def ask(client, key=KEY, **body):
    return client.post("/v1/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"})


def test_notes(server, caplog):
    messages = [{"role": "user", "content": "SECRET-CALL"}]
    assert ask(server, key="nope", messages=messages).status_code == 401
    assert server.state["calls"] == []
    reply = ask(server, messages=messages, model="anything", max_tokens=9, tools=["x"])
    assert reply.json()["choices"][0]["message"]["content"] == GOOD
    sent = json.loads(server.state["calls"][-1][1])
    assert sent["model"] == gateway.CLEANUP_NAME and sent["messages"] == messages and sent["max_tokens"] == 9
    assert sent["chat_template_kwargs"] == {"enable_thinking": False} and "tools" not in sent
    assert "SECRET-CALL" not in caplog.text and GOOD not in caplog.text


def test_notes_errors(server, monkeypatch):
    assert ask(server).status_code == 400
    assert ask(server, messages="hi").status_code == 400
    server.state["status"] = 400  # such as a call too long for the model
    assert ask(server, messages=[]).status_code == 400
    monkeypatch.setattr(gateway, "MAX_NOTES_BODY", 50)
    assert ask(server, messages=[{"role": "user", "content": "x" * 60}]).status_code == 413


def test_notes_stream_as_they_are_written(server):
    chunks = [b"data: one\n\n", b"data: [DONE]\n\n"]

    async def written():
        for chunk in chunks:
            yield chunk

    gateway.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, content=written(), headers={"content-type": "text/event-stream"})))
    reply = ask(server, messages=[], stream=True)
    assert reply.headers["content-type"].startswith("text/event-stream")
    assert reply.content == b"".join(chunks)


def test_upstream_does_the_work_and_this_server_takes_over(server, tmp_path, monkeypatch, caplog):
    monkeypatch.setattr(gateway, "UPSTREAM_URL", "http://upstream:1")
    monkeypatch.setattr(gateway, "UPSTREAM_KEY", "other-key")
    monkeypatch.setattr(gateway, "upstream_paused_until", 0.0)
    here, seen, state = gateway.app.state.http, [], {"reply": httpx.Response(200, json={"text": "FROM-UPSTREAM"})}

    async def route(request):
        if request.url.host != "upstream":
            return await here.send(httpx.Request(request.method, request.url, headers=request.headers,
                                                 content=await request.aread()))
        seen.append((request.headers["x-sayso-key"], await request.aread()))
        if isinstance(state["reply"], Exception):
            raise state["reply"]
        return state["reply"]

    gateway.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(route))
    clip = audio(tmp_path)
    assert post(server, clip, model="sayso-raw", prompt="Zed").json()["text"] == "FROM-UPSTREAM"
    assert server.state["calls"] == [] and seen[0][0] == "other-key"
    assert b"sayso-raw" in seen[0][1] and b"Zed" in seen[0][1] and clip in seen[0][1]
    for broken in (httpx.ConnectTimeout("x"), httpx.Response(401), httpx.Response(502), httpx.Response(200, text="?")):
        state["reply"] = broken
        monkeypatch.setattr(gateway, "upstream_paused_until", 0.0)
        assert post(server, clip).json()["text"] == GOOD
        tries = len(seen)
        assert post(server, clip).json()["text"] == GOOD and len(seen) == tries  # paused, so no wait
    assert "FROM-UPSTREAM" not in caplog.text


def test_phone_page_loads_without_a_key_and_nothing_else_does(server):
    page = server.get("/")
    assert page.status_code == 200 and page.url.path == "/phone/" and "Connect this phone" in page.text
    assert "script-src 'self'" in page.headers["content-security-policy"]
    for name in ("phone.js", "phone.css", "manifest.webmanifest", "icon-180.png", "icon-512.png", "onest.woff2"):
        assert server.get(f"/phone/{name}").status_code == 200, name
    assert server.get("/phone/../app.py").status_code == 404
    assert server.get("/phone/%2e%2e/app.py").status_code == 404
    assert server.get("/v1/models").status_code == 401


def test_word_errors_and_terms():
    n = compare.normalize
    assert compare.edits(n("Send it, today."), n("send it today")) == 0
    assert compare.edits(n("a b c"), n("a x c d")) == 2
    assert compare.edits([], ["a"]) == 1
    assert compare.term_hits(["Clean Nutra"], "Clean Nutra and Clean Nutra", "Clean Nutra, clean neutral") == (1, 2)


def test_compare_end_to_end(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(compare, "HERE", tmp_path)
    monkeypatch.setenv("SAYSO_API_KEY", KEY)
    (tmp_path / "m.csv").write_text('file,reference,speaker,category\n1.wav,"Clean Nutra ships",v,q\n', encoding="utf-8")
    (tmp_path / "v.txt").write_text("Clean Nutra\n", encoding="utf-8")
    common = ["--manifest", str(tmp_path / "m.csv"), "--vocabulary", str(tmp_path / "v.txt"), "--url", "http://x"]
    for name, text in (("sayso", "Clean Nutra ships"), ("wispr", "</script>Clean neutral")):
        monkeypatch.setattr(compare, "send", lambda *a, t=text: ({"text": t}, 100))
        assert compare.main(["run", "--name", name, *common]) == 0
    assert "Vocabulary right  1 of 1" in capsys.readouterr().out
    results = tmp_path / "results"
    compare.main(["blind", str(results / "sayso.csv"), str(results / "wispr.csv")])
    assert (results / "blind.html").read_text(encoding="utf-8").count("</script>") == 1
    side = "left" if json.loads((results / "blind-key.json").read_text())["1.wav"]["left"] == "sayso" else "right"
    (tmp_path / "votes.json").write_text(json.dumps([{"file": "1.wav", "vote": side}]))
    capsys.readouterr()
    compare.main(["score", str(tmp_path / "votes.json")])
    assert "sayso" in capsys.readouterr().out
