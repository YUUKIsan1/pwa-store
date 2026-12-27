import test from "node:test";
import assert from "node:assert/strict";
import { issueURL, publicUrl } from "../src/lib/submission";
import { score } from "../src/lib/score";

const fields = {
  name: "Test & #1",
  url: "https://example.com/app",
  category: "画像編集",
  description: "例\n![x](https://other.test)\n@mention",
};
const report = {
  ...score(["https"]),
  checkedAt: "2026-12-27T12:34:00.000Z",
  inputOrigin: "https://example.com",
  finalOrigin: "https://example.com",
};

test("application links keep user input as text and use a fixed GitHub issue destination", () => {
  const href = issueURL(fields, report);
  assert.ok(href);
  const link = new URL(href);
  assert.equal(link.origin + link.pathname, "https://github.com/YUUKIsan1/pwa-store/issues/new");
  assert.equal(link.searchParams.get("title"), "掲載申請「Test & #1」");
  const body = link.searchParams.get("body") ?? "";
  for (const value of [
    fields.url,
    fields.category,
    "15 / 100",
    "ランク D",
    "HTTPS",
    "    ![x]",
    "    @mention",
  ]) {
    assert.ok(body.includes(value), value);
  }
});

test("remove fragments before diagnosis and publication; never publish queries or credentials", () => {
  const url = fields.url + "#token=PRIVATE?key=secret";
  assert.equal(publicUrl(url), fields.url);
  const href = issueURL({ ...fields, url }, report);
  assert.ok(href);
  assert.doesNotMatch(decodeURIComponent(href), /PRIVATE|secret/);
  for (const invalid of [
    fields.url + "?a=1&b=2#token",
    "https://user:pass@example.com",
    "javascript:alert(1)",
  ]) {
    assert.equal(publicUrl(invalid), null);
    assert.equal(issueURL({ ...fields, url: invalid }, report), null);
  }
});

test("do not attach a different site's score even when the form is changed to the destination", () => {
  const finalOrigin = "https://other.example.com";
  const redirected = { ...report, finalOrigin };
  assert.equal(issueURL(fields, redirected), null);
  assert.equal(issueURL({ ...fields, url: finalOrigin }, redirected), null);
  assert.equal(issueURL({ ...fields, url: finalOrigin }, report), null);
  assert.ok(issueURL({ ...fields, url: finalOrigin }, { ...redirected, inputOrigin: finalOrigin }));
});

test("same-host HTTP upgrade labels both the application URL and the scored origin", () => {
  const href = issueURL(
    { ...fields, url: "http://example.com/app" },
    { ...report, inputOrigin: "http://example.com" },
  );
  assert.ok(href);
  const body = new URL(href).searchParams.get("body") ?? "";
  assert.match(body, /http:\/\/example\.com\/app/);
  assert.match(body, /採点先.*https:\/\/example\.com/);
});
