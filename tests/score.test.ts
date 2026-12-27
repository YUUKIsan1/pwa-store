import assert from "node:assert/strict";
import test from "node:test";
import checks from "../src/data/checks.json";
import { apps } from "../src/data/apps";
import { lastCheck } from "../src/lib/directory";
import { score, rank, rules, reportFromRecord } from "../src/lib/score";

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

const sample = {
  checkedAt: "2026-12-27T05:51:57.931Z",
  inputOrigin: "https://example.test",
  finalOrigin: "https://example.test",
};

test("unversioned records keep 15 items and the original CSP weight even if CSP passed", () => {
  const historic = reportFromRecord({ ...sample, passed: ["https", "hsts", "manifest", "icons"] });
  assert.equal(historic.score, 35);
  assert.equal(historic.items.length, 15);
  assert.match(historic.items.find((i) => i.id === "icons")!.evidence, /参照先/);
  const withCsp = reportFromRecord({ ...sample, passed: ["csp"] });
  assert.equal(withCsp.score, 10);
  assert.equal(withCsp.items.length, 15);
  for (const app of apps) {
    const record = checks[app.slug];
    const report = reportFromRecord(record);
    assert.equal(report.items.length, "version" in record ? 17 : 15);
    assert.equal(
      report.items.reduce((sum, item) => sum + item.points, 0),
      100,
    );
    assert.deepEqual(lastCheck(app), report);
  }
});

test("a versioned record preserves 17 items independently of which checks passed", () => {
  for (const flags of [[], ["csp"], ["scripts"], ["securityTxt"], ["csp", "scripts", "securityTxt"]]) {
    const passed = ["https", ...flags];
    const observations = {
      scripts: { count: 1, trackers: flags.includes("scripts") ? [] : ["doubleclick.net"] },
    };
    const report = reportFromRecord({ ...sample, version: 2, passed, observations });
    assert.equal(report.items.length, 17);
    assert.equal(report.items.find((i) => i.id === "csp")?.points, 6);
    assert.equal(score(passed).score, report.score);
    assert.equal(score(passed).rank, report.rank);
  }
  assert.throws(() => reportFromRecord({ ...sample, version: 3, passed: [] }));
  assert.throws(() => reportFromRecord({ ...sample, version: 2, passed: [] }));
});
