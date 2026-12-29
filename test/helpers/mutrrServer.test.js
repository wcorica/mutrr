const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const config = require("../../src/config/mutrr.json");
const server = require("../../src/helpers/mutrrServer");

test("server addresses are completed, and refused when wrong or unsafe", () => {
  for (const [typed, expected] of [
    ["100.113.0.1:8080", "http://100.113.0.1:8080/v1"],
    [" http://localhost:8080/v1/ ", "http://localhost:8080/v1"],
    ["hgx:8080", "http://hgx:8080/v1"],
    ["mutrr.tail1.ts.net:8080", "http://mutrr.tail1.ts.net:8080/v1"],
    ["[::1]:8080", "http://[::1]:8080/v1"],
    ["https://voice.example.com/mutrr", "https://voice.example.com/mutrr/v1"],
  ])
    assert.equal(server.normalizeServerUrl(typed), expected);
  for (const typed of ["", "a b", "ftp://hgx", "http://me:pw@hgx", "http://hgx/?a=1", "http://"])
    assert.throws(() => server.normalizeServerUrl(typed), { code: "address" }, typed);
  for (const typed of [
    "voice.example.com",
    "http://8.8.8.8:8080",
    "100.128.0.1",
    "ts.net.example.com",
  ])
    assert.throws(() => server.normalizeServerUrl(typed), { code: "insecure" }, typed);
});

test("the chosen server is remembered, and a missing or damaged file falls back", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mutrr-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  assert.equal(server.loadServerUrl(folder), config.serverUrl);
  server.saveServerUrl(folder, "100.64.0.1:8080");
  assert.equal(server.loadServerUrl(folder), "http://100.64.0.1:8080/v1");
  for (const broken of ["{", "null", '{"serverUrl":"http://example.com"}']) {
    fs.writeFileSync(path.join(folder, "mutrr-server.json"), broken);
    assert.equal(server.loadServerUrl(folder), config.serverUrl, broken);
  }
});

test("a server is accepted only if it is Mutrr and takes the key, and redirects are not followed", async (t) => {
  const seen = [];
  const web = http.createServer((req, res) => {
    seen.push(req.url);
    if (req.url.startsWith("/moved")) return res.writeHead(307, { location: "/v1/models" }).end();
    if (req.url.startsWith("/other")) return res.end('{"data":[{"id":"llama"}]}');
    const ok = req.headers["x-sayso-key"] === "good";
    res.writeHead(ok ? 200 : 401).end('{"data":[{"id":"sayso"}]}');
  });
  await new Promise((resolve) => web.listen(0, "127.0.0.1", resolve));
  t.after(() => web.close());
  const base = `http://127.0.0.1:${web.address().port}`;
  assert.equal(await server.testServer(`${base}/v1`, "good"), "ok");
  assert.equal(await server.testServer(`${base}/v1`, "bad"), "key");
  assert.equal(await server.testServer(`${base}/other`, "good"), "server");
  seen.length = 0;
  assert.equal(await server.testServer(`${base}/moved`, "good"), "server");
  assert.deepEqual(seen, ["/moved/models"]);
  assert.equal(await server.testServer("http://127.0.0.1:1/v1", "good"), "server");
});
