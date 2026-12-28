import assert from "node:assert/strict";
import test from "node:test";
import { reviewSubmission } from "../scripts/review";
import { rules, score } from "../src/lib/score";

const origin = "https://example.test";
const report = {
  ...score(Object.keys(rules)),
  inputOrigin: origin,
  finalOrigin: origin,
  checkedAt: "2026-12-27T12:34:00.000Z",
};

test("a fresh check of the exact public path still requires a human at 100 points", async () => {
  const requests: string[] = [];
  const result = await reviewSubmission(origin + "/app#private", async (url) => {
    requests.push(url);
    return report;
  });
  assert.deepEqual(requests, [origin + "/app"]);
  assert.equal(result.status, "manual");
  assert.match(result.summary, /運営の確認待ち/);
  assert.match(result.summary, /100 \/ 100/);
  assert.ok(result.summary.includes(report.checkedAt));
  assert.ok(result.summary.includes(origin + "/app"));
  assert.doesNotMatch(result.summary, /private/);
  for (const label of ["提供元", "紹介文", "実機"]) assert.ok(result.summary.includes(label));
});

test("a low score lists missing checks without rejecting the application", async () => {
  const result = await reviewSubmission("http://example.test/app", async () => ({
    ...report,
    inputOrigin: "http://example.test",
    ...score(["https"]),
  }));
  assert.equal(result.status, "manual");
  assert.match(result.summary, /15 \/ 100/);
  assert.match(result.summary, /未確認.*Web App Manifest/);
  assert.match(result.summary, /https:\/\/example\.test/);
});

test("hold mismatched or insecure destinations regardless of score", async () => {
  for (const mismatch of [{ inputOrigin: "https://other.test" }, { finalOrigin: "https://other.test" }]) {
    const result = await reviewSubmission(origin, async () => ({ ...report, ...mismatch }));
    assert.equal(result.status, "hold");
    assert.match(result.summary, /一致しません/);
    assert.doesNotMatch(result.summary, /100 \/ 100/);
  }
  const result = await reviewSubmission(origin, async () => ({ ...report, ...score(["manifest"]) }));
  assert.equal(result.status, "hold");
  assert.match(result.summary, /HTTPS/);
});

test("invalid or private inputs are not passed to the checker or echoed", async () => {
  let called = false;
  for (const value of ["", "file:///private", origin + "?key=private", "https://private@example.test"]) {
    const result = await reviewSubmission(value, async () => {
      called = true;
      return report;
    });
    assert.equal(result.status, "hold");
    assert.doesNotMatch(result.summary, /private/);
  }
  assert.equal(called, false);
});

test("a failed check is held without printing network errors or using a stored score", async () => {
  const result = await reviewSubmission(origin, async () => {
    throw new Error("private");
  });
  assert.equal(result.status, "hold");
  assert.match(result.summary, /再診断できません/);
  assert.doesNotMatch(result.summary, /private|ランク/);
});
