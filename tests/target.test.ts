import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../src/lib/check";
import { CheckError, fetchPage, type Transport } from "../src/lib/network";
import { sameApp } from "../src/lib/score";
import { issueURL } from "../src/lib/submission";

const app = { name: "Notes", category: "生産性・ノート", description: "メモを整理" };

function page(url: string, body = "") {
  return { url: new URL(url), body, headers: {}, status: 200 };
}

function withTransport(send: Transport) {
  return (url: string, signal: AbortSignal) => fetchPage(url, signal, async () => ["1.1.1.1"], send);
}

test("report identifies the final document, not the input, a probe, or a manifest destination", async () => {
  const input = "http://first.test/start?secret=value";
  const result = await inspect(input, async (url) => {
    if (url === input)
      return page("https://final.test/private?key=hidden", '<link rel="manifest" href="/app.json">');
    if (url.endsWith("app.json")) return page("https://files.test/m.json", "{}");
    return page(url);
  });
  assert.equal(result.inputOrigin, "http://first.test");
  assert.equal(result.finalOrigin, "https://final.test");
  assert.doesNotMatch(JSON.stringify(result), /secret|private|hidden/);
  assert.equal(result.items.find((i) => i.id === "redirect")?.passed, false);
});

test("a cross-host HTTP redirect keeps the actual landing page even when the source also serves HTTPS", async () => {
  const input = "http://source.test/app";
  const destination = "http://other.test/notes";
  const alternative = "https://source.test/app";
  const requested: string[] = [];
  const send: Transport = async ({ url }) => {
    requested.push(url.href);
    switch (url.href) {
      case input:
        return { status: 302, headers: { location: destination }, body: "" };
      case destination:
        return { status: 200, headers: {}, body: '<a href="/terms">利用規約</a>' };
      case alternative:
        return { status: 200, headers: { "strict-transport-security": "max-age=3600" }, body: "" };
      default:
        return { status: 404, headers: {}, body: "" };
    }
  };
  const result = await inspect(input, withTransport(send));
  assert.equal(result.inputOrigin, "http://source.test");
  assert.equal(result.finalOrigin, "http://other.test");
  assert.equal(sameApp(result), false);
  assert.equal(issueURL({ ...app, url: input }, result), null);
  assert.equal(issueURL({ ...app, url: destination }, result), null);
  assert.ok(!requested.includes(alternative));
  assert.deepEqual(
    result.items.filter((item) => item.passed).map((item) => item.id),
    ["terms"],
  );

  const fresh = await inspect(destination, withTransport(send));
  assert.ok(sameApp(fresh));
  assert.ok(issueURL({ ...app, url: destination }, fresh));
});

for (const failure of ["DNS", "connection refused", "second redirect", "404"] as const) {
  test(`a failed redirect (${failure}) cannot substitute the source's HTTPS page`, async () => {
    const input = "http://source.test/app";
    const intermediate = "http://source.test/next";
    const destination = "http://other.test/notes";
    const requested: string[] = [];
    const resolved: string[] = [];
    const resolve = async (host: string) => {
      resolved.push(host);
      if (host === "other.test" && failure === "DNS") throw new Error("getaddrinfo ENOTFOUND other.test");
      return ["1.1.1.1"];
    };
    const send: Transport = async ({ url }) => {
      requested.push(url.href);
      if (url.href === input || url.href === intermediate) {
        const location = url.href === input && failure === "second redirect" ? intermediate : destination;
        return { status: 302, headers: { location }, body: "" };
      }
      if (url.href === destination) {
        if (failure === "404") return { status: 404, headers: {}, body: "" };
        throw Object.assign(new Error("connect ECONNREFUSED other.test"), {
          syscall: "connect",
          code: "ECONNREFUSED",
        });
      }
      // The source HTTPS site would succeed if the checker retried it.
      return { status: 200, headers: { "strict-transport-security": "max-age=3600" }, body: "" };
    };
    await assert.rejects(
      inspect(input, (url, signal) => fetchPage(url, signal, resolve, send)),
      (error) => error instanceof CheckError && error.status === 502 && !error.message.includes("other.test"),
    );
    const expected = failure === "second redirect" ? [input, intermediate] : [input];
    assert.deepEqual(resolved, [...expected.map(() => "source.test"), "other.test"]);
    assert.deepEqual(requested, failure === "DNS" ? expected : [...expected, destination]);
  });
}

test("a broken response or malformed redirect is not a failed initial connection", async () => {
  for (const failure of ["read", "location"]) {
    const input = "http://source.test/app";
    const requested: string[] = [];
    const send: Transport = async ({ url }) => {
      requested.push(url.href);
      if (url.href !== input) return { status: 200, headers: {}, body: "" };
      if (failure === "read")
        throw Object.assign(new Error("reset"), { syscall: "read", code: "ECONNRESET" });
      return { status: 302, headers: { location: "http://[" }, body: "" };
    };
    await assert.rejects(inspect(input, withTransport(send)), { status: 502 });
    assert.deepEqual(requested, [input]);
  }
});

test("ordinary same-host HTTP upgrade earns redirect credit", async () => {
  const input = "http://example.com/start";
  const result = await inspect(
    input,
    withTransport(async ({ url }) => {
      if (url.href === input)
        return { status: 302, headers: { location: "https://example.com/start" }, body: "" };
      return { status: 200, headers: {}, body: "" };
    }),
  );
  assert.equal(result.inputOrigin, "http://example.com");
  assert.equal(result.finalOrigin, "https://example.com");
  assert.ok(result.items.find((i) => i.id === "redirect")?.passed);
  assert.ok(sameApp(result));
  assert.ok(issueURL({ ...app, url: input }, result));
});

test("a same-origin HTTP response can still discover HTTPS without earning redirect credit", async () => {
  const result = await inspect("http://example.com/start", async (url) => page(url));
  assert.equal(result.finalOrigin, "https://example.com");
  assert.equal(result.items.find((i) => i.id === "redirect")?.passed, false);
});

test("an unrelated HTTP probe landing cannot earn HTTPS redirect points", async () => {
  const result = await inspect("https://example.com", async (url) =>
    page(url.startsWith("http:") ? "https://unrelated.test" : url),
  );
  assert.equal(result.items.find((i) => i.id === "redirect")?.passed, false);
});

test("resolve a manifest against the first valid document base", async () => {
  const input = "https://example.com/guide/";
  const requests: string[] = [];
  const result = await inspect(input, async (url) => {
    requests.push(url);
    if (url === input)
      return page(input, '<base href="/app/"><base href="/other/"><link rel="manifest" href="pwa.json">');
    return page(url, url === "https://example.com/app/pwa.json" ? '{"name":"Example","start_url":"./"}' : "");
  });
  assert.ok(requests.includes("https://example.com/app/pwa.json"));
  assert.ok(result.items.find((i) => i.id === "start")?.passed);
});

test("base-derived manifest URLs still pass through DNS and address validation", async () => {
  let attempted = false;
  const input = "https://example.com/guide/";
  const result = await inspect(input, (url, signal) =>
    fetchPage(
      url,
      signal,
      async (host) => {
        if (host === "files.test") {
          attempted = true;
          return ["10.0.0.1"];
        }
        return ["1.1.1.1"];
      },
      async ({ url }) => ({
        status: 200,
        headers: {},
        body:
          url.href === input
            ? '<base href="https://files.test/app/"><link rel="manifest" href="pwa.json">'
            : "{}",
      }),
    ),
  );
  assert.ok(attempted);
  assert.equal(result.items.find((i) => i.id === "manifest")?.passed, false);
});
