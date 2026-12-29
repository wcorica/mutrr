// Mutrr on a phone: record, send to this server, show and copy the text.
const $ = (id) => document.getElementById(id);
const KEY = "mutrr-key";
const MAX_MS = 590000; // the server takes clips of up to 10 minutes
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];

let key = localStorage.getItem(KEY) || "";
let state = "idle"; // idle, starting, recording, sending
let recorder, chunks, limit, screenLock;

const say = (message) => ($("status").textContent = message);

function show() {
  $("setup").hidden = !!key;
  $("talk").hidden = $("change").hidden = !key;
}

function setState(next) {
  state = next;
  $("record").disabled = next === "starting" || next === "sending";
  $("record").setAttribute("aria-pressed", String(next === "recording"));
  $("label").textContent = {
    idle: "Tap to talk",
    starting: "Starting…",
    recording: "Listening. Tap to stop",
    sending: "Writing it down…",
  }[next];
}

function refreshButtons() {
  $("copy").disabled = $("share").disabled = !$("text").value.trim();
}

function forget(message) {
  localStorage.removeItem(KEY);
  key = "";
  show();
  say(message);
}

const call = (path, options = {}, given = key) =>
  fetch(path, { ...options, headers: { "X-Sayso-Key": given }, cache: "no-store" });

$("setup").addEventListener("submit", async (event) => {
  event.preventDefault();
  const given = $("key").value.trim();
  if (!given) return;
  say("Checking…");
  try {
    const reply = await call("/v1/models", {}, given);
    if (reply.status === 401)
      return say("That key wasn't accepted. Check that you copied all of it.");
    if (!reply.ok) throw new Error();
  } catch {
    return say("Can't reach the Mutrr server. Check that Tailscale is connected.");
  }
  localStorage.setItem(KEY, given);
  key = given;
  $("key").value = "";
  show();
  say("Connected.");
});

$("change").addEventListener("click", () => state === "idle" && forget(""));

async function start() {
  if (!navigator.mediaDevices || !window.MediaRecorder)
    return say("The microphone only works here over a secure https address.");
  setState("starting");
  say("");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  } catch {
    setState("idle");
    return say(
      "Mutrr can't use the microphone. Allow it in your phone's settings, then try again."
    );
  }
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  chunks = [];
  recorder = new MediaRecorder(stream, {
    ...(mimeType && { mimeType }),
    audioBitsPerSecond: 64000,
  });
  recorder.ondataavailable = ({ data }) => data.size && chunks.push(data);
  // Also covers a phone call or the system ending the recording.
  recorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    clearTimeout(limit);
    screenLock?.release().catch(() => {});
    if (state === "recording") void finish();
  };
  recorder.start(1000);
  limit = setTimeout(() => recorder.stop(), MAX_MS);
  setState("recording");
  screenLock = await navigator.wakeLock?.request("screen").catch(() => null);
}

async function send() {
  setState("sending");
  const form = new FormData();
  form.append("file", new Blob(chunks, { type: recorder.mimeType }), "dictation");
  form.append("model", "sayso");
  const reply = await call("/v1/audio/transcriptions", { method: "POST", body: form });
  if (reply.status === 401) {
    forget("That key no longer works. Enter the new one.");
    return "";
  }
  if (!reply.ok) throw new Error();
  return (await reply.json()).text;
}

/** `written` is set when the browser lets the tap that stopped the recording also copy the text. */
async function finish(result = send(), written) {
  try {
    const text = await result;
    if (!key) return;
    if (!text) return say("Mutrr didn't hear anything. Try again.");
    $("text").value = text;
    refreshButtons();
    say((await written) ? "Copied. Paste it anywhere." : "Done. Tap Copy to use it.");
  } catch {
    say("That didn't reach the server. Check that Tailscale is connected, then try again.");
  } finally {
    chunks = [];
    setState("idle");
  }
}

$("record").addEventListener("click", () => {
  if (state === "idle") return void start();
  if (state !== "recording") return;
  // Phones only allow copying during a tap, so the copy is started now and filled in later.
  const stopped = new Promise((resolve) =>
    recorder.addEventListener("stop", resolve, { once: true })
  );
  setState("sending");
  const result = stopped.then(send);
  let written = Promise.resolve(false);
  try {
    const item = new ClipboardItem({
      "text/plain": result.then((text) => {
        if (!text) throw new Error("nothing to copy");
        return new Blob([text], { type: "text/plain" });
      }),
    });
    written = navigator.clipboard.write([item]).then(
      () => true,
      () => false
    );
  } catch {
    // Older browsers: the Copy button still works.
  }
  recorder.stop();
  void finish(result, written);
});

$("text").addEventListener("input", refreshButtons);
$("copy").addEventListener("click", () =>
  navigator.clipboard.writeText($("text").value).then(
    () => say("Copied."),
    () => say("Couldn't copy. Select the text and copy it yourself.")
  )
);
$("share").hidden = !navigator.share;
$("share").addEventListener("click", () =>
  navigator.share({ text: $("text").value }).catch(() => {})
);

setState("idle");
show();
