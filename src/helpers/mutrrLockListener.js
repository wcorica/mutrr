// Runs the hold-then-Space helper (resources/mutrr-lock-listener.cs) while a
// dictation hotkey is in Hold mode, and calls onLock when Space is pressed.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const debugLogger = require("./debugLogger");

const BINARY = "mutrr-lock-listener.exe";

function resolveBinary() {
  return [
    path.join(__dirname, "..", "..", "resources", "bin", BINARY),
    ...(process.resourcesPath ? [path.join(process.resourcesPath, "bin", BINARY)] : []),
  ].find((candidate) => !candidate.includes("app.asar") && fs.existsSync(candidate));
}

class MutrrLockListener {
  constructor(onLock, { spawnHelper = spawn, binary = resolveBinary } = {}) {
    this.onLock = onLock;
    this.spawnHelper = spawnHelper;
    this.binary = binary;
    this.children = new Map(); // hotkey -> child process
  }

  // Reconcile to exactly these hotkeys. Safe to call repeatedly.
  setKeys(keys) {
    const wanted = new Set(keys.filter(Boolean));
    for (const [key, child] of this.children) {
      if (wanted.has(key)) continue;
      this.children.delete(key);
      child.kill();
    }
    const binary = wanted.size > 0 ? this.binary() : null;
    if (!binary) return;
    for (const key of wanted) if (!this.children.has(key)) this._start(key, binary);
  }

  _start(key, binary) {
    const child = this.spawnHelper(binary, [key, String(process.pid)], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    this.children.set(key, child);
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (this.children.get(key) !== child) return;
      const lines = (buffer + chunk).split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) if (line.trim() === "SPACE_DOWN") this.onLock(key);
    });
    // A hotkey the helper can't watch (exit code 2) still works as plain Hold.
    const ended = (detail) => {
      if (this.children.get(key) !== child) return;
      debugLogger.warn("[MutrrLock] Helper is not running", { key, detail });
      child.kill?.();
    };
    child.on("error", (error) => ended(error.message));
    child.on("exit", (code) => ended(`exit ${code}`));
  }

  stop() {
    this.setKeys([]);
  }
}

module.exports = MutrrLockListener;
