#!/usr/bin/env node
// Compiles the hold-then-Space helper with the C# compiler that ships in Windows.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

if (process.platform !== "win32") process.exit(0);
const root = path.resolve(__dirname, "..");
const compiler = path.join(
  process.env.SystemRoot || "C:\\Windows",
  "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"
);
const output = path.join(root, "resources", "bin", "mutrr-lock-listener.exe");
fs.mkdirSync(path.dirname(output), { recursive: true });
execFileSync(
  compiler,
  ["/nologo", "/optimize+", "/platform:x64", "/target:exe", `/out:${output}`,
    path.join(root, "resources", "mutrr-lock-listener.cs")],
  { stdio: "inherit" }
);
console.log(`[mutrr-lock-listener] ${output}`);
