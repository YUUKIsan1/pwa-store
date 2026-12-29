import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { matchesReport, publicUrl } from "../src/lib/submission";
import { listingError, parseApplication, urlKey } from "../src/lib/application";
import { handleApplication } from "../src/lib/intake";
import { CheckError } from "../src/lib/network";
import { score } from "../src/lib/score";

const fields = {
  kind: "recommend", name: "Notes", url: "https://example.com/app", category: "画像編集",
  description: "編集\nメモ", email: "",
};

test("normalize fields and reject private targets, injected decisions, bad contacts and oversized text", () => {
  assert.deepEqual(parseApplication({ ...fields, name: " Notes " }), fields);
  assert.equal(publicUrl(fields.url + "#token=PRIVATE?key=secret"), fields.url);
  for (const url of ["https://example.com/app?q=x", "https://user:pass@example.com", "javascript:alert(1)",
    "http://127.0.0.1", "https://internal.local", "https://example.com/#secret", "https://example.com:1234/"]) {
    assert.equal(parseApplication({ ...fields, url }), null);
  }
  for (const patch of [{ kind: "owner" }, { name: "  " }, { email: "malformed" }, { email: "a@b.c\nbcc:x@y.z" },
    { name: "x".repeat(61) }, { category: "not-listed" }, { description: "x".repeat(301) },
    { description: "hello\u001b[0m" }, { status: "approved" }, { score: 100 }, { verified: true }]) {
    assert.equal(parseApplication({ ...fields, ...patch }), null);
  }
});

test("deduplicate HTTP upgrades while keeping distinct public paths and rejecting mismatched reports", () => {
  const report = { ...score(["https"]), checkedAt: "", inputOrigin: "http://example.com", finalOrigin: "https://example.com" };
  assert.ok(matchesReport("http://example.com/app", report));
  assert.ok(!matchesReport("https://example.com/app", report));
  assert.ok(!matchesReport("http://example.com/app", { ...report, finalOrigin: "https://other.com" }));
  assert.equal(urlKey("http://EXAMPLE.COM/app/"), urlKey(fields.url));
  assert.notEqual(urlKey("https://example.com/other"), urlKey(fields.url));
  assert.ok(listingError("recommend", "https://SQUOOSH.app/"));
  assert.ok(listingError("change", "https://example.com/"));
  assert.ok(!listingError("change", "https://squoosh.app/"));
});

test("reject malformed and cross-site requests, and never expose a database exception", async () => {
  const code = randomUUID();
  const post = (data: unknown, origin = "https://store.test") => handleApplication(
    new Request("https://store.test/api/submissions", {
      method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(data),
    }), () => { throw new Error("PRIVATE-CONNECTION-DATA"); });
  assert.equal((await post({ code, application: fields }, "https://other.test")).status, 403);
  assert.equal((await post({ code, application: fields, admin: true })).status, 400);
  assert.equal((await post({ code: "bad", application: fields })).status, 400);
  assert.equal((await post({ code, application: { ...fields, description: "x".repeat(9000) } })).status, 413);
  const failed = await post({ code, application: fields });
  assert.equal(failed.status, 503);
  assert.match(failed.headers.get("cache-control")!, /no-store/);
  const body = await failed.json();
  assert.equal(body.accepted, undefined);
  assert.doesNotMatch(JSON.stringify(body), /PRIVATE|Notes|example\.com/);
});

test("a paused inbox explicitly reports that it did not accept the application", async () => {
  const response = await handleApplication(new Request("https://store.test/api/submissions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: randomUUID(), application: fields }),
  }), () => { throw new CheckError(503, "受付停止中"); });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "受付停止中", accepted: false });
});
