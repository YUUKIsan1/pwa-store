import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import config from "../next.config";
import { inspect } from "../src/lib/check";
import { reportIssueURL, reportReasons } from "../src/lib/report";
import { apps } from "../src/data/apps";

const fields = { slug: "renote", url: "", reason: "リンク切れ", details: "起動すると404になります。" };
const custom = { ...fields, slug: "", url: "https://example.org/path&labels=spam" };

test("listed reports use the directory name and URL and only offer the five reasons", () => {
  assert.deepEqual(reportReasons, ["フィッシング", "マルウェア疑い", "リンク切れ", "過剰権限", "その他"]);
  for (const app of apps) {
    for (const reason of reportReasons) {
      const href = reportIssueURL({ ...fields, slug: app.slug, reason });
      assert.ok(href);
      const link = new URL(href);
      assert.equal(link.origin + link.pathname, "https://github.com/YUUKIsan1/pwa-store/issues/new");
      const title = link.searchParams.get("title") ?? "";
      const body = link.searchParams.get("body") ?? "";
      assert.ok(title.includes(reason) && title.includes(app.name));
      for (const part of [app.name, app.url, reason, fields.details]) assert.ok(body.includes(part));
    }
  }
});

test("untrusted URLs and every line of the description stay literal in one Issue body", () => {
  const lines = [
    "詳細&labels=bad#fragment + 100%",
    "![image](https://example.org/pixel)",
    "~~~",
    "<img src=x onerror=alert(1)>",
    "@someone #123",
    "## 偽の見出し",
  ];
  const details = lines.join("\r\n").replace("~~~\r\n", "~~~\r");
  const href = reportIssueURL({ ...custom, details });
  assert.ok(href);
  const link = new URL(href);
  assert.equal(link.origin + link.pathname, "https://github.com/YUUKIsan1/pwa-store/issues/new");
  assert.deepEqual([...link.searchParams.keys()], ["title", "body"]);
  assert.equal(link.hash, "");
  assert.doesNotMatch(link.searchParams.get("title")!, /example|labels|@someone/);
  const body = link.searchParams.get("body")!;
  assert.ok(body.includes("\n\n    " + custom.url));
  assert.ok(body.endsWith("\n\n    " + lines.join("\n    ")));
});

test("reject unknown or conflicting targets, arbitrary reasons and invalid details", () => {
  for (const patch of [
    { slug: "" },
    { slug: "__proto__" },
    { slug: "missing" },
    { url: custom.url },
    { reason: "" },
    { reason: "その他\n@someone" },
    { reason: ["リンク切れ"] },
    { details: null },
    { details: "  \t\n" },
    { details: "\u200b" },
    { details: "a\u0000b" },
    { details: "abc\u202e.txt" },
    { details: "あ".repeat(501) },
  ]) {
    assert.equal(reportIssueURL({ ...fields, ...patch } as typeof fields), null);
  }
  assert.ok(reportIssueURL({ ...fields, details: "あ".repeat(500) }));
});

test("the site's headers and security contact pass the same checks as listed apps", async () => {
  const routes = await config.headers!();
  const headersFor = (source: string) =>
    Object.fromEntries(
      routes
        .filter((route) => route.source === "/:path*" || route.source === source)
        .flatMap((route) => route.headers.map(({ key, value }) => [key.toLowerCase(), value])),
    );
  const headers = headersFor("/report");
  assert.equal(headers["x-frame-options"], "DENY");
  assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.match(headers["permissions-policy"], /camera=\(\)/);
  assert.match(headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.match(headersFor("/api/badge/:path*")["content-security-policy"], /default-src 'none';.*sandbox/);

  const contact = readFileSync("public/.well-known/security.txt", "utf8");
  const report = await inspect("https://store.test/", async (input) => {
    const url = new URL(input);
    const security = url.pathname === "/.well-known/security.txt";
    return {
      url,
      status: security || url.pathname === "/" ? 200 : 404,
      headers: headersFor(url.pathname),
      body: security ? contact : "<html></html>",
    };
  });
  for (const id of ["hsts", "csp", "nosniff", "referrer", "frame", "securityTxt"]) {
    assert.ok(report.items.find((item) => item.id === id)?.passed, id);
  }
});

test("only accept bounded HTTP(S) targets without secrets or local addresses", () => {
  for (const url of [
    "",
    "not a URL",
    "javascript:alert(1)",
    "file:///local",
    "//example.org",
    "https://user:pass@example.org",
    "https://example.org:8080/",
    "https://example.org/?token=secret",
    "https://example.org/#secret",
    "https://example.org/\n@user",
    "https://example.org/\\other",
    "http://localhost.",
    "http://app.local",
    "http://127.1",
    "http://192.168.0.5",
    "http://[::1]",
    "https://.example.org",
    "https://example..org",
    "https:///example.org",
    "https://example.org/%xx",
    "https://example.org/" + "a".repeat(493),
  ]) {
    assert.equal(reportIssueURL({ ...custom, url }), null, url);
  }
  assert.ok(reportIssueURL({ ...custom, url: "http://example.org/アプリ" }));
  assert.ok(reportIssueURL({ ...custom, url: "https://example.org/" + "a".repeat(492) }));
  assert.equal(
    reportIssueURL({ ...custom, url: "https://example.org/" + "あ".repeat(490), details: "あ".repeat(500) }),
    null,
  );
});
