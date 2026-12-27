import test from "node:test";
import assert from "node:assert/strict";
import { issueURL } from "../src/lib/submission";
import { score } from "../src/lib/score";

test("application links keep user input as text and use a fixed GitHub issue destination", () => {
  const fields = {
    name: "Test & #1",
    url: "https://example.com/?a=1&b=2",
    category: "画像編集",
    description: "例\n![x](https://other.test)\n@mention",
  };
  const link = new URL(issueURL(fields, { ...score(["https"]), checkedAt: "2026-12-27T12:34:00.000Z" }));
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
