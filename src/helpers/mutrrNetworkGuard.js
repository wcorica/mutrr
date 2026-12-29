// Mutrr talks only to this PC, the chosen Mutrr server (mutrrServer.js) and the notes
// server in src/config/mutrr.json.
// Everything else is refused, whichever part of the app asks:
//  - pages and Electron's own requests: Chromium's resolver (applyChromiumRules)
//    and the per-session guard in devicePolicyNetwork.js (isUrlAllowed)
//  - Node code (http, https, fetch, ws): every outgoing socket (guardNodeSockets)
const net = require("node:net");
const config = require("../config/mutrr.json");

const LOOPBACK = ["localhost", "127.0.0.1", "::1"];
const normalizeHost = (host) =>
  String(host)
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
const hostOf = (url) => normalizeHost(new URL(url).hostname);
const allowedHosts = new Set([...LOOPBACK, hostOf(config.notesUrl)]);

// Called once at startup. Chromium's rules are fixed from then on, so a new server
// needs a restart.
function allowServer(serverUrl) {
  allowedHosts.add(hostOf(serverUrl));
}

// Lets the setup screen try a server before it is saved.
async function withServer(serverUrl, run) {
  const host = hostOf(serverUrl);
  if (allowedHosts.has(host)) return run();
  allowedHosts.add(host);
  try {
    return await run();
  } finally {
    allowedHosts.delete(host);
  }
}

const isHostAllowed = (host) => allowedHosts.has(normalizeHost(host));

function isUrlAllowed(target) {
  try {
    const url = new URL(target);
    if (!["http:", "https:", "ws:", "wss:", "ftp:"].includes(url.protocol)) return true;
    return isHostAllowed(url.hostname);
  } catch {
    return false;
  }
}

function applyChromiumRules(app) {
  const exclusions = [...allowedHosts].map(
    (host) => `EXCLUDE ${host.includes(":") ? `[${host}]` : host}`
  );
  app.commandLine.appendSwitch(
    "host-resolver-rules",
    ["MAP * ~NOTFOUND", ...exclusions].join(" , ")
  );
}

// The host a Socket#connect call dials, or null for a named pipe.
function dialedHost(args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (first && typeof first === "object") {
    if (first.path && !first.host && !first.port) return null;
    return first.host || "localhost";
  }
  if (typeof first === "string" && !/^\d+$/.test(first)) return null;
  return typeof args[1] === "string" ? args[1] : "localhost";
}

function guardNodeSockets(onBlocked = () => {}) {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function mutrrGuardedConnect(...args) {
    const host = dialedHost(args);
    if (host === null || isHostAllowed(host)) return connect.apply(this, args);
    onBlocked(host);
    const error = Object.assign(new Error(`Mutrr does not connect to ${host}`), {
      code: "MUTRR_HOST_BLOCKED",
    });
    process.nextTick(() => this.destroy(error));
    return this;
  };
  return () => {
    net.Socket.prototype.connect = connect;
  };
}

module.exports = {
  allowServer,
  applyChromiumRules,
  dialedHost,
  guardNodeSockets,
  isHostAllowed,
  isUrlAllowed,
  withServer,
};
