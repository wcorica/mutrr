// Which Mutrr server this PC uses. The address is chosen on the setup screen or in
// Settings and kept in mutrr-server.json in the app's data folder. Without that file,
// the app uses the server in src/config/mutrr.json.
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const config = require("../config/mutrr.json");

const FILE = "mutrr-server.json";

// Plain HTTP would show the key and the audio to anyone on the way, so it is only
// accepted for this PC, private networks, Tailscale and names without a public domain.
function isPrivateHost(host) {
  if (net.isIPv4(host)) {
    const [a, b] = host.split(".").map(Number);
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (net.isIPv6(host)) return host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host);
  return !host.includes(".") || /\.(ts\.net|local|lan|internal|home\.arpa)$/.test(host);
}

/** "100.64.0.1:8080" -> "http://100.64.0.1:8080/v1". Throws with code "address" or "insecure". */
function normalizeServerUrl(input) {
  const fail = (code) => {
    throw Object.assign(new Error(`Mutrr server address: ${code}`), { code });
  };
  const typed = String(input ?? "").trim();
  if (!typed || /\s/.test(typed)) fail("address");
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    fail("address");
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname) fail("address");
  if (url.username || url.password || url.search || url.hash) fail("address");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (url.protocol === "http:" && !isPrivateHost(host)) fail("insecure");
  const base = url.pathname.replace(/\/+$/, "").replace(/\/v1$/, "");
  return `${url.origin}${base}/v1`;
}

function loadServerUrl(folder) {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(folder, FILE), "utf8"));
    return normalizeServerUrl(saved.serverUrl);
  } catch {
    return config.serverUrl;
  }
}

function saveServerUrl(folder, serverUrl) {
  const file = path.join(folder, FILE);
  const value = `${JSON.stringify({ serverUrl: normalizeServerUrl(serverUrl) }, null, 2)}\n`;
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(`${file}.new`, value);
  fs.renameSync(`${file}.new`, file);
}

/** "ok", "key" (refused) or "server" (no Mutrr server answered). */
async function testServer(serverUrl, key) {
  try {
    const response = await fetch(`${serverUrl}/models`, {
      headers: { "X-Sayso-Key": String(key) },
      redirect: "error", // never carry the key to another address
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401) return "key";
    if (!response.ok) return "server";
    const models = (await response.json())?.data ?? [];
    return models.some(({ id }) => id === config.dictationModel) ? "ok" : "server";
  } catch {
    return "server";
  }
}

module.exports = { loadServerUrl, normalizeServerUrl, saveServerUrl, testServer };
