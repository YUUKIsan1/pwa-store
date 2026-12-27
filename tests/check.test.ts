import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../src/lib/check";
import { fetchPage, type Transport } from "../src/lib/network";
import { POST } from "../src/app/api/check/route";

const page = new URL("https://example.com/");
const manifest = {
  name: "<img onerror=alert(1)>",
  icons: [{ src: "img.png" }],
  display: "minimal-ui",
  start_url: "/",
};
const html = `<link href="assets/web.json" rel="manifest"><a href="/privacy">方針</a>
  <a href="/guide"><span>利用規約</span></a><script>navigator.serviceWorker.register('app.js')</script>`;

test("scores a complete page using the linked manifest and frame-ancestors; never returns remote markup", async () => {
  const result = await inspect(page.href, async (url) => {
    assert.ok([page.href, "http://example.com/", "https://example.com/assets/web.json"].includes(url));
    return {
      url: new URL(url.replace("http:", "https:")),
      status: 200,
      body: url.endsWith(".json") ? JSON.stringify(manifest) : html,
      headers: {
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
        "strict-transport-security": "max-age=1234; includeSubDomains",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    };
  });
  assert.equal(result.score, 100);
  assert.doesNotMatch(JSON.stringify(result), /onerror/);
});

test("fallback manifest, disabled policies, invalid fields and HTML fallback for worker scripts", async () => {
  const result = await inspect(page.href, async (url) => ({
    status: 200,
    url: new URL(url),
    headers: { "strict-transport-security": "max-age=0", "x-frame-options": "SAMEORIGIN" },
    body: url.endsWith("manifest.json")
      ? JSON.stringify({ name: " ", start_url: "//elsewhere.test/", display: "browser", icons: [{}] })
      : "<html><body>fallback</body></html>",
  }));
  assert.deepEqual(
    result.items.filter((i) => i.passed).map((i) => i.id),
    ["https", "manifest", "frame"],
  );
});

test("malformed input, unexpected fields, oversized input and internal destinations fail closed", async () => {
  function post(body: string) {
    return POST(
      new Request("https://site.test/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
    );
  }
  for (const data of [
    "{",
    "null",
    "[]",
    '{"url":1}',
    '{"url":"http://127.0.0.1"}',
    '{"url":"https://example.com","unexpected":true}',
  ]) {
    assert.equal((await post(data)).status, 400);
  }
  assert.equal((await post("x".repeat(8193))).status, 413);
});

test("retains HTTPS support if the HTTP endpoint is unavailable and does not reward wildcard framing", async () => {
  const requested: string[] = [];
  const send: Transport = async ({ url }) => {
    requested.push(url.href);
    if (url.protocol === "http:")
      throw Object.assign(new Error("unreachable"), { syscall: "connect", code: "ECONNREFUSED" });
    return {
      status: 200,
      body: "<html></html>",
      headers: { "content-security-policy": "frame-ancestors 'self' *" },
    };
  };
  const result = await inspect("http://example.com/", (url, signal) =>
    fetchPage(url, signal, async () => ["1.1.1.1"], send),
  );
  assert.deepEqual(requested.slice(0, 2), ["http://example.com/", "https://example.com/"]);
  assert.deepEqual(
    result.items.filter((i) => i.passed).map((i) => i.id),
    ["https", "csp"],
  );
});

test("deadline covers unresolved DNS or transport", async () => {
  const controller = new AbortController();
  const report = inspect(page.href, () => new Promise(() => {}), controller.signal);
  controller.abort();
  await assert.rejects(report, { status: 504 });
});

test("recognizes a same-origin service worker script only with a JS content type", async () => {
  const result = await inspect(page.href, async (url) => ({
    status: 200,
    url: new URL(url),
    headers: { "content-type": "application/javascript" },
    body: url.endsWith("sw.js") ? "self.addEventListener('fetch', handler)" : "",
  }));
  assert.ok(result.items.find((i) => i.id === "worker")?.passed);
});

test("rejects cross-origin requests and form submissions", async () => {
  const request = (headers: Record<string, string>) =>
    new Request("https://site.test/api/check", {
      method: "POST",
      headers,
      body: "{}",
    });
  assert.equal((await POST(request({ "content-type": "text/plain" }))).status, 415);
  assert.equal(
    (await POST(request({ "content-type": "application/json", origin: "https://other.test" }))).status,
    403,
  );
  assert.equal(
    (await POST(request({ "content-type": "application/json", "sec-fetch-site": "cross-site" }))).status,
    403,
  );
});

test("an HTTPS page never triggers a cleartext fetch of its manifest or private query", async () => {
  const fetched: string[] = [];
  await inspect("https://example.com/path?token=secret", async (url) => {
    fetched.push(url);
    return {
      status: 200,
      url: new URL(url),
      headers: {},
      body: '<link rel="manifest" href="http://example.com/app.json">',
    };
  });
  assert.deepEqual(
    fetched.filter((url) => url.startsWith("http:")),
    ["http://example.com/"],
  );
});
