const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const guard = require("../../src/helpers/mutrrNetworkGuard");

test("only this PC and the configured Mutrr servers are allowed", () => {
  for (const url of ["http://127.0.0.1:8080/v1", "http://localhost:11434", "http://[::1]:1/", "file:///C:/x"])
    assert.equal(guard.isUrlAllowed(url), true, url);
  for (const url of [
    "https://api.openwhispr.com/x", "https://example.com", "wss://api.openai.com",
    "http://127.0.0.1.example.com", "http://localhost@example.com", "not a url",
  ])
    assert.equal(guard.isUrlAllowed(url), false, url);
});

test("Node sockets, http and fetch to any other host are refused before dialing", async (t) => {
  const blocked = [];
  t.after(guard.guardNodeSockets((host) => blocked.push(host)));
  const server = http.createServer((_req, res) => res.end("ok"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), "ok");

  await assert.rejects(fetch("https://example.com/"), (e) => e.cause?.code === "MUTRR_HOST_BLOCKED");
  const viaHttp = await new Promise((r) => http.get("http://example.org/", r).on("error", r));
  assert.equal(viaHttp.code, "MUTRR_HOST_BLOCKED");
  const viaNet = await new Promise((r) => net.connect(443, "1.1.1.1").on("error", r));
  assert.equal(viaNet.code, "MUTRR_HOST_BLOCKED");
  assert.deepEqual(blocked, ["example.com", "example.org", "1.1.1.1"]);
});

test("named pipes are not treated as a network host", () => {
  assert.equal(guard.dialedHost([{ path: "\\\\.\\pipe\\x" }]), null);
  assert.equal(guard.dialedHost(["\\\\.\\pipe\\x"]), null);
  assert.equal(guard.dialedHost([{ path: "/v1", host: "example.com", port: 443 }]), "example.com");
  assert.equal(guard.dialedHost([443, "example.com"]), "example.com");
});

test("a server being tried is allowed only during the check; the chosen one stays allowed", async () => {
  const url = "http://100.64.0.9:8080/v1";
  await guard.withServer(url, async () => assert.equal(guard.isUrlAllowed(url), true));
  assert.equal(guard.isUrlAllowed(url), false);
  await assert.rejects(guard.withServer(url, async () => Promise.reject(new Error("no"))));
  assert.equal(guard.isUrlAllowed(url), false);
  guard.allowServer(url);
  await guard.withServer(url, async () => {});
  assert.equal(guard.isUrlAllowed(url), true);
});
