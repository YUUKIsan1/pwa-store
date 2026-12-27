import test from "node:test";
import assert from "node:assert/strict";
import { readBody, resolveTarget, fetchPage, type Transport } from "../src/lib/network";

const publicDNS = async () => ["1.1.1.1", "2606:4700:4700::1111"];

test("accepts public HTTP(S) domains and literal IPv4/IPv6 addresses", async () => {
  for (const url of ["http://example.com/", "https://1.1.1.1", "https://[2606:4700:4700::1111]/"]) {
    assert.ok((await resolveTarget(url, publicDNS)).address);
  }
});

test("rejects non-web URLs, credentials, internal names and non-public addresses before connecting", async () => {
  const denied = [
    "file:///etc/hosts",
    "data:,a",
    "javascript:alert(1)",
    "ftp://example.com",
    "https://a:b@example.com",
    "http://example.com:8080",
    "invalid",
    ...[
      "localhost",
      "a.localhost.",
      "printer.local",
      "127.0.0.1",
      "127.1",
      "0",
      "2130706433",
      "0x7f000001",
      "0177.0.0.1",
      "10.1.1.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.2",
      "169.254.169.254",
      "100.64.1.1",
      "224.0.0.1",
      "[::]",
      "[::1]",
      "[fc00::1]",
      "[fd99::2]",
      "[fe80::1]",
      "[febf::2]",
      "[::ffff:127.0.0.1]",
      "[::ffff:a00:1]",
      "[64:ff9b::7f00:1]",
      "[2002:7f00:1::]",
      "[::192.168.1.1]",
    ].map((host) => "http://" + host),
  ];
  for (const url of denied) {
    await assert.rejects(resolveTarget(url, publicDNS), { status: 400 }, url);
  }
});

test("DNS must return only public results and the transport receives a verified IP", async () => {
  for (const addresses of [[], ["127.0.0.1"], ["1.1.1.1", "fd00::1"], ["1.1.1.1", "10.0.0.2"]]) {
    await assert.rejects(resolveTarget("https://example.com", async () => addresses));
  }
  let calls = 0;
  const transport: Transport = async ({ address }) => {
    assert.equal(address, "1.1.1.1");
    calls++;
    return { status: 302, headers: { location: "/next" }, body: "" };
  };
  await assert.rejects(
    fetchPage(
      "https://example.com",
      AbortSignal.timeout(500),
      async () => (calls ? ["::1"] : ["1.1.1.1"]),
      transport,
    ),
    { status: 400 },
  );
  assert.equal(calls, 1);
});

test("follows three redirects but refuses a fourth hop or a private target", async () => {
  const fetchChain = (end: number, location?: string) =>
    fetchPage("https://example.com/0", AbortSignal.timeout(500), publicDNS, async ({ url }) => {
      const n = Number(url.pathname.slice(1));
      return n === end
        ? { status: 200, headers: {}, body: "ok" }
        : { status: 301, headers: { location: location ?? "/" + (n + 1) }, body: "" };
    });
  assert.equal((await fetchChain(3)).body, "ok");
  await assert.rejects(fetchChain(4), { status: 502 });
  await assert.rejects(fetchChain(1, "//[::1]"), { status: 400 });
});

test("limits streamed bytes even without Content-Length", async () => {
  async function* chunks() {
    yield Buffer.alloc(1_000_000);
    yield Buffer.from("!");
  }
  await assert.rejects(readBody(chunks()), { status: 413 });
});

test("never downgrades HTTPS to cleartext on redirect", async () => {
  await assert.rejects(
    fetchPage("https://example.com", AbortSignal.timeout(500), publicDNS, async () => ({
      status: 302,
      headers: { location: "http://example.com" },
      body: "",
    })),
    { status: 400 },
  );
});

test("DNS64 aliases require a verified public IPv4 and are never selected for the connection", async () => {
  const target = (answers: string[]) => resolveTarget("https://example.com", async () => answers);
  assert.equal((await target(["64:ff9b::101:101", "1.1.1.1"])).address, "1.1.1.1");
  await assert.rejects(target(["64:ff9b::7f00:1", "1.1.1.1"]));
  await assert.rejects(target(["64:ff9b::101:101"]));
});

test("DNS64 may return a different public CDN edge, but never a translated private address", async () => {
  const target = (answers: string[]) => resolveTarget("https://example.com", async () => answers);
  assert.equal((await target(["64:ff9b::d8c6:4f43", "216.198.79.3"])).address, "216.198.79.3");
  await assert.rejects(target(["64:ff9b::a00:1", "216.198.79.3"]));
});

test("icon and security.txt requests enforce the same DNS and redirect checks as the document", async () => {
  const { inspect } = await import("../src/lib/check");
  const requests: string[] = [];
  const lookups: string[] = [];
  const send: Transport = async ({ url }) => {
    requests.push(url.href);
    if (url.pathname === "/manifest.json")
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          icons: [{ src: "https://internal-icon.test/icon.svg" }, { src: "/icon.png" }],
        }),
      };
    if (url.pathname === "/icon.png" || url.pathname === "/.well-known/security.txt")
      return { status: 302, headers: { location: "https://blocked.test/" }, body: "" };
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      body: '<script src="https://internal-script.test/js"></script>',
    };
  };
  const report = await inspect("https://example.test/", (url, signal) =>
    fetchPage(
      url,
      signal,
      async (host) => {
        lookups.push(host);
        return host === "example.test" ? ["1.1.1.1"] : ["192.168.1.1"];
      },
      send,
    ),
  );
  assert.ok(lookups.includes("internal-icon.test"));
  assert.equal(lookups.filter((h) => h === "blocked.test").length, 2);
  assert.ok(!lookups.includes("internal-script.test"));
  assert.ok(requests.every((url) => new URL(url).hostname === "example.test"));
  assert.equal(report.items.find((item) => item.id === "icons")?.passed, false);
  assert.equal(report.items.find((item) => item.id === "securityTxt")?.passed, false);
});

test("binary icon signatures survive split chunks and enforce the 1 MB limit before decoding", async () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  async function* data(extra: number) {
    yield png.subarray(0, 1);
    yield png.subarray(1);
    yield Buffer.alloc(extra);
  }
  assert.equal(await readBody(data(0), undefined, "latin1"), "\x89PNG\r\n\x1a\n");
  await assert.rejects(readBody(data(1_000_001 - png.length), undefined, "latin1"), { status: 413 });
});
