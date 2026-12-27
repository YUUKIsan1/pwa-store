import assert from "node:assert/strict";
import test from "node:test";
import { score, rank, rules } from "../src/lib/score";

test("weights sum to 100 and unknown or missing items earn no points", () => {
  const full = score(Object.keys(rules));
  assert.equal(full.score, 100);
  assert.equal(full.rank, "A");
  assert.equal(full.items.length, 15);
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
