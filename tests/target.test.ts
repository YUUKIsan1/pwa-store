import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../src/lib/check";
import { fetchPage } from "../src/lib/network";

function page(url: string, body = "") {
  return { url: new URL(url), body, headers: {}, status: 200 };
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

test("ordinary same-host HTTP upgrade earns redirect credit", async () => {
  const result = await inspect("http://example.com/start", async (url) =>
    page(url.replace("http:", "https:")),
  );
  assert.equal(result.inputOrigin, "http://example.com");
  assert.equal(result.finalOrigin, "https://example.com");
  assert.ok(result.items.find((i) => i.id === "redirect")?.passed);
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
