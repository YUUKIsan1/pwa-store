import assert from "node:assert/strict";
import test from "node:test";
import { countActivity, emptyStats, parseStats, rate } from "../src/lib/catalog-stats";

test("zero results, clicked views, clicks and later days have separate denominators", () => {
  let stats = emptyStats(100);
  assert.equal(rate(0, 0), "未計測");
  stats = countActivity(stats, 100, { search: true, empty: true });
  stats = countActivity(stats, 100, { search: true, view: true });
  stats = countActivity(stats, 100, { click: true, firstClick: true });
  stats = countActivity(stats, 100, { click: true });
  stats = countActivity(stats, 103, { view: true });
  assert.deepEqual(stats, {
    start: 100, last: 103, days: 2, searches: 2, empty: 1, views: 2, clicks: 2, clicked: 1,
  });
  assert.equal(rate(stats.empty, stats.searches), "50%（1 / 2）");
  assert.equal(rate(stats.clicked, stats.views), "50%（1 / 2）");
});

test("expired, invalid and missing consent records are inactive and extra fields never persist", () => {
  const initial = emptyStats(100);
  assert.deepEqual(parseStats(JSON.stringify({ ...initial, term: "private" }), 127), initial);
  assert.equal(parseStats(JSON.stringify(initial), 128), null);
  for (const state of [null, "{", "null", "{}", JSON.stringify({ ...initial, clicked: 1 })]) {
    assert.equal(parseStats(state, 100), null);
  }
});
