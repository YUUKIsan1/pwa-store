import { strict as assert } from "node:assert";
import test from "node:test";
import { candidates } from "../catalog/pending";
import { diagnosticConcurrency, refresh, refreshCatalog, reviewOutput } from "../scripts/refresh";
import { apps } from "../src/data/apps";
import checks from "../src/data/checks.json";
import { CheckError } from "../src/lib/network";
import { rules, type CheckRecord } from "../src/lib/score";

const app = { slug: "example", name: "Example", url: "https://example.org/tool" };
const another = { slug: "another", name: "Another", url: "https://example.com" };
const full = Object.keys(rules);
function record(url: string, passed = full): CheckRecord {
  const origin = new URL(url).origin;
  return {
    version: 2,
    inputOrigin: origin,
    finalOrigin: origin,
    checkedAt: "2026-12-27T00:00:00.000Z",
    passed,
    observations: { scripts: { count: 1, trackers: [] } },
  };
}
test("weekly checks visit exactly the published URLs and never add pending records", async () => {
  const visited: string[] = [];
  const run = await refreshCatalog({}, async (url) => {
    visited.push(url);
    return record(url);
  });
  assert.equal(run.failed, 0);
  assert.deepEqual(visited.sort(), apps.map(({ url }) => url).sort());
  assert.deepEqual(Object.keys(run.records).sort(), Object.keys(checks).sort());
  for (const { slug, url } of candidates) {
    assert.ok(!visited.includes(url), slug);
    assert.ok(!Object.hasOwn(run.records, slug), slug);
  }
});

const good = record(app.url);
const lower = record(
  app.url,
  full.filter((key) => !["hsts", "worker", "redirect"].includes(key)),
);

test("refresh limits concurrent work, preserves order and rejects duplicates before sending", async () => {
  const entries = Array.from({ length: 101 }, (_, i) => ({
    slug: "app-" + i, name: "App " + i, url: "https://app-" + i + ".example/",
  }));
  let active = 0;
  let peak = 0;
  const run = await refresh(entries, {}, async (url) => {
    peak = Math.max(++active, peak);
    if (url === entries[0].url) await new Promise((resolve) => setImmediate(resolve));
    await Promise.resolve();
    active--;
    return record(url);
  });
  assert.equal(peak, diagnosticConcurrency);
  assert.ok(peak > 1 && peak <= 5);
  assert.deepEqual(Object.keys(run.records), entries.map(({ slug }) => slug));
  assert.ok(run.summary.indexOf("| App 0 |") < run.summary.indexOf("| App 1 |"));
  let calls = 0;
  await assert.rejects(refresh([...entries, entries[0]], {}, async () => {
    calls++;
    return good;
  }), /slug/);
  assert.equal(calls, 0);
});

test("reports rank drops, lost checks and signed score differences in both directions", async () => {
  const previous = { example: good, another: record(another.url, ["https"]) };
  const run = await refresh([app, another], previous, async (url) => (url === app.url ? lower : record(url)));
  assert.equal(run.changed, true);
  assert.equal(run.failed, 0);
  assert.deepEqual(run.records.example, lower);
  assert.match(run.summary, /Example.*A → B.*100 → 75.*-25.*ランク低下.*HSTS/);
  assert.match(run.summary, /Another.*D → A.*15 → 100.*\+85.*ランク上昇/);
  assert.equal(previous.example, good);
  assert.equal(reviewOutput(run), "needs_review=false\n");
});

test("ignores a new timestamp and detection order but includes evidence changes at the same score", async () => {
  const previous = { example: good };
  const next = { ...good, checkedAt: "2027-01-04T00:00:00.000Z", passed: [...full].reverse() };
  const same = await refresh([app], previous, async () => next);
  assert.equal(same.changed, false);
  assert.deepEqual(same.records, previous);
  assert.match(same.summary, /変更なし/);
  const changed = await refresh([app], previous, async () => ({
    ...next,
    observations: { scripts: { count: 2, trackers: [] } },
  }));
  assert.equal(changed.changed, true);
  assert.match(changed.summary, /100 → 100.*根拠/);
});

test("one unavailable app keeps its previous record while other updates survive", async () => {
  const previous = { example: good, another: record(another.url, ["https"]) };
  let attempts = 0;
  const run = await refresh([app, another], previous, async (url) => {
    if (url === app.url) {
      attempts++;
      throw new CheckError(504, "https://example.org/?secret=never-print");
    }
    return record(url);
  });
  assert.equal(attempts, 2);
  assert.equal(run.failed, 1);
  assert.equal(run.changed, true);
  assert.deepEqual(run.records.example, good);
  assert.deepEqual(run.records.another, record(another.url));
  assert.match(run.summary, /Example.*到達不能.*前回/);
  assert.equal(reviewOutput(run), "needs_review=true\n");
  assert.doesNotMatch(run.summary, /secret|never-print/);
});

test("a partial failure is visible without a score diff and prioritizes destination changes", async () => {
  const third = { slug: "third", name: "Third", url: "https://third.test" };
  const previous = { example: good, another: record(another.url), third: record(third.url) };
  const run = await refresh([app, another, third], previous, async (url) => {
    if (url === another.url) return { ...previous.another, finalOrigin: "https://different.test" };
    if (url === third.url) throw new CheckError(504, "private");
    return good;
  });
  assert.equal(run.changed, false);
  assert.deepEqual(run.records, previous);
  assert.equal(run.failed, 2);
  assert.equal(reviewOutput(run), "needs_review=true\n");
  assert.match(run.summary, /Another.*優先確認.*診断先の不一致/);
  assert.match(run.summary, /Third.*到達不能.*2026-12-27T00:00:00.000Z/);
  assert.doesNotMatch(run.summary, /different\.test|private/);
});

test("a destination mismatch only on downgrade confirmation still gets priority", async () => {
  for (const confirmation of [{ ...lower, finalOrigin: "https://different.test" }, record(another.url)]) {
    let attempts = 0;
    const run = await refresh([app], { example: good }, async () => (++attempts === 1 ? lower : confirmation));
    assert.equal(attempts, 2);
    assert.equal(run.failed, 1);
    assert.equal(run.changed, false);
    assert.deepEqual(run.records.example, good);
    assert.equal(reviewOutput(run), "needs_review=true\n");
    assert.match(run.summary, /Example.*優先確認・診断先の不一致/);
    assert.doesNotMatch(run.summary, /different\.test|example\.com/);
  }
});

test("a total outage retains all records and reports one review flag", async () => {
  const previous = { example: good, another: record(another.url) };
  const run = await refresh([app, another], previous, async () => {
    throw new CheckError(502, "unavailable");
  });
  assert.equal(run.failed, 2);
  assert.equal(run.changed, false);
  assert.deepEqual(run.records, previous);
  assert.equal(reviewOutput(run), "needs_review=true\n");
});

test("a single timeout or one missing optional resource cannot erase a passing result", async () => {
  for (const first of [new CheckError(502, "offline"), lower]) {
    let calls = 0;
    const run = await refresh([app], { example: good }, async () => {
      if (++calls > 1) return good;
      if (first instanceof Error) throw first;
      return first;
    });
    assert.equal(calls, 2);
    assert.equal(run.changed, false);
    assert.equal(run.failed, 0);
    assert.deepEqual(run.records.example, good);
  }
});

function iconCheck(failures: string[], checkedAt: string): CheckRecord {
  return {
    ...good,
    checkedAt,
    passed: full.filter((key) => key !== "icons"),
    observations: { ...good.observations, icons: { checked: 2, failures } },
  };
}

const oneIcon = iconCheck(["取得失敗"], good.checkedAt);
const noIcons = iconCheck(["取得失敗", "取得失敗"], "2027-01-04T00:00:00.000Z");

test("one of two icons recovers after a timeout and the original evidence and date are retained", async () => {
  let calls = 0;
  const run = await refresh([app], { example: oneIcon }, async () =>
    ++calls === 1 ? noIcons : { ...oneIcon, checkedAt: "2027-01-04T00:00:01.000Z" },
  );
  assert.equal(calls, 2);
  assert.equal(run.changed, false);
  assert.equal(run.failed, 0);
  assert.deepEqual(run.records.example, oneIcon);
  assert.match(run.summary, /変更なし/);
});

test("two consecutive failures of the remaining icon update evidence without changing the score", async () => {
  let calls = 0;
  const run = await refresh([app], { example: oneIcon }, async () => {
    calls++;
    return noIcons;
  });
  assert.equal(calls, 2);
  assert.equal(run.changed, true);
  assert.equal(run.failed, 0);
  assert.deepEqual(run.records.example, noIcons);
  assert.match(run.summary, /95 → 95.*根拠/);
});

test("a different destination, refused request or inconsistent downgrade never replaces a check", async () => {
  const attempts = [
    async () => ({ ...good, finalOrigin: "https://example.net" }),
    async () => record(another.url),
    async () => {
      throw new CheckError(400, "rejected");
    },
    async () => {
      throw new CheckError(502, "unreachable");
    },
  ];
  let count = 0;
  attempts.push(async () => (++count === 1 ? lower : record(app.url, ["https"])));
  for (const inspect of attempts) {
    const run = await refresh([app], { example: good }, inspect);
    assert.equal(run.changed, false);
    assert.equal(run.failed, 1);
    assert.deepEqual(run.records.example, good);
  }
});

test("reports new listings and avoids publishing an incomplete initial record", async () => {
  const first = await refresh([app], {}, async () => good);
  assert.equal(first.changed, true);
  assert.match(first.summary, /新規/);
  const incomplete = await refresh([app, another], { example: lower }, async (url) => {
    if (url === another.url) throw new CheckError(502, "offline");
    return good;
  });
  assert.equal(incomplete.changed, false);
  assert.equal(incomplete.failed, 1);
  assert.deepEqual(incomplete.records, { example: lower });
  assert.match(incomplete.summary, /更新を見送り/);
});

test("a change within a rank shows the score delta without a rank warning", async () => {
  const run = await refresh([app], { example: good }, async () =>
    record(
      app.url,
      full.filter((key) => key !== "securityTxt"),
    ),
  );
  assert.match(run.summary, /A → A.*100 → 98.*-2/);
  assert.doesNotMatch(run.summary, /ランク低下|ランク上昇/);
});
