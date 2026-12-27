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
    if (url === "https://example.com/assets/img.png")
      return {
        url: new URL(url),
        status: 200,
        headers: { "content-type": "image/png" },
        body: "\x89PNG\r\n\x1a\n...",
      };
    if (url === "https://example.com/.well-known/security.txt")
      return {
        url: new URL(url),
        status: 200,
        headers: { "content-type": "text/plain" },
        body: "Contact: mailto:security@example.com\nExpires: 2099-01-01T00:00:00Z",
      };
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
    ["https", "manifest", "scripts", "frame"],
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
    ["https", "csp", "scripts"],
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

function resource(url: string, body: string, type = "text/html") {
  return { url: new URL(url), status: 200, body, headers: { "content-type": type } };
}

test("inspect the first two icons relative to the final manifest URL, including partially broken sets", async () => {
  const requests: string[] = [];
  const result = await inspect(page.href, async (url) => {
    requests.push(url);
    if (url.endsWith("/manifest.json"))
      return resource(
        "https://cdn.test/app/site.json",
        JSON.stringify({ icons: [{ src: "./ok.svg" }, { src: "missing" }, { src: "third.png" }] }),
        "application/json",
      );
    if (url.endsWith("/ok.svg"))
      return resource(url, '<svg xmlns="http://www.w3.org/2000/svg"></svg>', "image/svg+xml");
    return resource(url, "<html>not an image</html>");
  });
  const icons = result.items.find((i) => i.id === "icons")!;
  assert.equal(icons.passed, false);
  assert.match(icons.evidence, /2件中1件/);
  assert.match(icons.evidence, /画像以外/);
  assert.deepEqual(
    requests.filter((url) => url.startsWith("https://cdn.test/")),
    ["https://cdn.test/app/ok.svg", "https://cdn.test/app/missing"],
  );
});

test("reject missing icons, false image types, mixed content and inaccessible URLs", async () => {
  for (const src of [
    "",
    "data:,x",
    "http://cdn.test/plain.png",
    "https://u:p@cdn.test/logo",
    "/bogus",
    "/missing",
  ]) {
    const requests: string[] = [];
    const result = await inspect(page.href, async (url) => {
      requests.push(url);
      if (url.endsWith("/manifest.json"))
        return resource(url, JSON.stringify({ icons: [{ src }] }), "application/json");
      if (url.endsWith("/missing")) throw new Error("not found");
      if (url.endsWith("/bogus")) return resource(url, "<html>not an image</html>", "image/png");
      return resource(url, "");
    });
    assert.equal(result.items.find((i) => i.id === "icons")?.passed, false, src);
    assert.ok(requests.every((url) => !url.includes("cdn.test")));
  }
});

test("count distinct script hosts, matching tracker domains on label boundaries without loading scripts", async () => {
  const requests: string[] = [];
  const html =
    '<base href="https://cdn.test/"><script src="app.js"></script><script src="//CDN.test/lib.js"></script>' +
    '<script src="https://example.com/own"></script><script src="https://stats.google-analytics.com./analytics.js?key=SECRET"></script>' +
    '<script src="https://notgoogle-analytics.com/pixel"></script><script src="data:text/javascript,void(0)"></script>';
  const report = await inspect(page.href, async (url) => {
    requests.push(url);
    return resource(url, url === page.href ? html : "");
  });
  const item = report.items.find((i) => i.id === "scripts")!;
  assert.equal(item.passed, false);
  assert.match(item.evidence, /3ドメイン/);
  assert.match(item.evidence, /google-analytics\.com/);
  assert.doesNotMatch(JSON.stringify(report), /SECRET|pixel|notgoogle/);
  assert.ok(requests.every((url) => new URL(url).hostname === page.hostname));
});

test("lookalikes and inline text do not count as tracker scripts", async () => {
  const report = await inspect(page.href, async (url) =>
    resource(
      url,
      '<script>const x="doubleclick.net"</script><script src="https://notdoubleclick.net/script"></script>' +
        '<script src="https://doubleclick.net.example.com/script"></script>',
    ),
  );
  const item = report.items.find((i) => i.id === "scripts")!;
  assert.ok(item.passed);
  assert.match(item.evidence, /2ドメイン/);
  assert.match(item.evidence, /未検出/);
});

test("security.txt must be a current same-site HTTPS disclosure contact, not an HTML fallback", async () => {
  const good = "Contact: mailto:security@example.com\r\nExpires: 2099-01-01T00:00:00Z\r\n";
  for (const [body, type, path, expected] of [
    [good, "text/plain; charset=utf-8", "", true],
    [good.replace("mailto:security@example.com", "https://example.com/contact"), "text/plain", "", true],
    [good, "text/html", "", false],
    [good.replace("2099", "2020"), "text/plain", "", false],
    [good.replace("mailto:security@example.com", "invalid"), "text/plain", "", false],
    [good + "Expires: 2098-01-01T00:00:00Z", "text/plain", "", false],
    ["<html>contact</html>", "text/plain", "", false],
    [good, "text/plain", "https://other.test/security.txt", false],
  ] as const) {
    const report = await inspect(page.href, async (url) =>
      url === "https://example.com/.well-known/security.txt"
        ? resource(path || url, body, type)
        : resource(url, ""),
    );
    assert.equal(report.items.find((i) => i.id === "securityTxt")?.passed, expected);
    assert.doesNotMatch(JSON.stringify(report), /security@example|other\.test/);
  }
});

test("the diagnosis deadline cancels pending icon and security.txt probes", async () => {
  const controller = new AbortController();
  const pending: AbortSignal[] = [];
  const report = inspect(
    page.href,
    async (url, signal) => {
      if (url.endsWith("/manifest.json"))
        return resource(url, JSON.stringify({ icons: [{ src: "/logo.svg" }] }), "application/json");
      if (url.endsWith("/logo.svg") || url.endsWith("/security.txt")) {
        pending.push(signal);
        if (pending.length === 2) controller.abort();
        return new Promise<never>(() => {});
      }
      return resource(url, "<html></html>");
    },
    controller.signal,
  );
  await assert.rejects(report, { status: 504 });
  assert.equal(pending.length, 2);
  assert.ok(pending.every((signal) => signal.aborted));
});

test("security.txt rejects impossible calendar dates before interpreting the time zone", async () => {
  for (const [expiry, valid] of [
    ["2099-02-31T12:00:00Z", false],
    ["2099-02-29T00:00:00+09:00", false],
    ["2100-02-29T12:00:00Z", false],
    ["2099-04-31T12:00:00Z", false],
    ["2099-01-01T24:00:00Z", false],
    ["2099-01-01T23:59:59+24:00", false],
    ["2099-02-28T23:59:59-04:00", true],
    ["2096-02-29T00:01:00.125+09:00", true],
    ["2400-02-29T12:00:00Z", true],
    ["2099-04-30T23:59:59Z", true],
  ] as const) {
    const report = await inspect(page.href, async (url) =>
      url.endsWith("/.well-known/security.txt")
        ? resource(url, "Contact: mailto:security@example.com\nExpires: " + expiry, "text/plain")
        : resource(url, "<html></html>"),
    );
    assert.equal(report.items.find((item) => item.id === "securityTxt")?.passed, valid, expiry);
  }
});

test("monthly JSON preserves all 17 items when CSP, scripts and security.txt fail together", async () => {
  const { inspectRecord } = await import("../src/lib/check");
  const { reportFromRecord } = await import("../src/lib/score");
  const url = "https://example.test/notes?key=PRIVATE";
  const load = async (href: string) => {
    if (href === url)
      return resource(href, '<script src="https://ad.doubleclick.net/pixel.js?key=PRIVATE"></script>');
    if (href.endsWith("/manifest.json"))
      return resource(
        href,
        JSON.stringify({ icons: [{ src: "/logo.svg" }, { src: "/missing" }] }),
        "application/json",
      );
    if (href.endsWith("/logo.svg")) return resource(href, "<svg/>", "image/svg+xml");
    throw new Error("not found");
  };
  const live = await inspect(url, load);
  assert.equal(live.score, 20);
  assert.equal(live.items.length, 17);
  const json = JSON.stringify(await inspectRecord(url, load));
  assert.doesNotMatch(json, /PRIVATE|pixel\.js|\/logo|\/missing|ad\.doubleclick|<script/);
  const record = JSON.parse(json);
  assert.equal(record.version, 2);
  assert.deepEqual(record.passed, ["https", "manifest"]);
  const restored = reportFromRecord(record);
  assert.equal(restored.score, 20);
  assert.equal(restored.rank, live.rank);
  assert.deepEqual(restored.items, live.items);
  assert.match(restored.items.find((item) => item.id === "scripts")!.evidence, /1ドメイン.*doubleclick\.net/);
  assert.match(restored.items.find((item) => item.id === "icons")!.evidence, /2件中1件.*取得失敗/);
  assert.equal(restored.items.find((item) => item.id === "securityTxt")?.passed, false);
});
