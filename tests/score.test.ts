import assert from "node:assert/strict";
import test from "node:test";
import { score, rank, rules } from "../src/lib/score";

test("weights sum to 100 and unknown or missing items earn no points", () => {
  const full = score(Object.keys(rules));
  assert.equal(full.score, 100);
  assert.equal(full.rank, "A");
  assert.equal(full.items.length, 17);
  assert.equal(score([]).score, 0);
  assert.equal(score(["https", "https", "bogus"]).score, 15);
  assert.equal(score(["https", "redirect", "hsts"]).score, 30);
  assert.ok(score([]).items.every((item) => !item.passed && item.evidence && item.advice));
});

test("rank boundaries", () => {
  assert.deepEqual([0, 39, 40, 59, 60, 79, 80, 100].map(rank), ["D", "D", "C", "C", "B", "B", "A", "A"]);
});

test("an unmet check explains the individual condition that could not be confirmed", () => {
  const items = score([]).items;
  assert.equal(new Set(items.map((item) => item.evidence)).size, items.length);
  assert.match(items.find((item) => item.id === "worker")!.evidence, /sw\.js/);
});

test("live diagnostics remain out of 100 with a small weight for security.txt", () => {
  const full = score(Object.keys(rules));
  const missing = score(Object.keys(rules).filter((key) => key !== "securityTxt"));
  assert.equal(full.score, 100);
  assert.equal(
    full.items.reduce((sum, item) => sum + item.points, 0),
    100,
  );
  assert.equal(missing.score, 98);
  assert.equal(missing.items.find((i) => i.id === "securityTxt")?.passed, false);
  assert.equal(score(["securityTxt", "securityTxt"]).score, 2);
  assert.equal(score(["scripts"]).score, 2);
});

test("existing snapshots do not invent new checks or claim an icon was downloaded", () => {
  const historic = score(["https", "hsts", "manifest", "icons"]);
  assert.equal(historic.score, 35);
  assert.equal(historic.items.length, 15);
  assert.match(historic.items.find((i) => i.id === "icons")!.evidence, /参照先/);
});

test("the refresh format reproduces each score from just the passed IDs", () => {
  for (const flags of [[], ["csp"], ["scripts"], ["securityTxt"], ["csp", "scripts", "securityTxt"]]) {
    const report = score(["https", ...flags], {});
    const saved = report.items.filter((item) => item.passed).map((item) => item.id);
    assert.equal(report.items.length, 17);
    assert.equal(score(saved).score, report.score);
    assert.equal(score(saved).rank, report.rank);
  }
});
