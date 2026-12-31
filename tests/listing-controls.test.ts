import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apps } from "../src/data/apps";
import { connect } from "../src/lib/intake-db";
import { guardedStatus, indexPauses, readPaused } from "../src/lib/listing-status";
import { filterApps, lastCheck, publishedIndex } from "../src/lib/directory";
import { decideListing, listingHistory } from "../scripts/listings";
import { monitor as monitorListings, priorityReports, recordHealth } from "../scripts/listing-monitor";
import { refresh, reviewOutput } from "../scripts/refresh";
import checks from "../src/data/checks.json";

const app = apps.find((item) => item.slug === "squoosh")!;

test("a pause follows the slug across URL changes and identifies all other pauses on the same URL", () => {
  const lookup = indexPauses([
    { slug: "current", url: "https://previous.test/" },
    { slug: "old-a", url: "https://example.test/" },
    { slug: "old-b", url: "https://example.test" },
  ]);
  assert.deepEqual(lookup({ slug: "current", url: "https://example.test/" }),
    { direct: true, related: ["old-a", "old-b"], paused: true });
  assert.deepEqual(lookup({ slug: "old-a", url: "https://example.test/" }),
    { direct: true, related: ["old-b"], paused: true });
  assert.deepEqual(lookup({ slug: "other", url: "https://example.test/other" }),
    { direct: false, related: [], paused: false });
});

test("a paused recommendation is absent from every search, including saved results", () => {
  const index = publishedIndex([app.slug]);
  assert.equal(filterApps({}, index).length, apps.length - 1);
  assert.deepEqual(filterApps({ term: "写真を軽くしたい" }, index), []);
  assert.deepEqual(filterApps({ saved: new Set([app.slug]) }, index), []);
  assert.equal(filterApps({ term: app.name }, publishedIndex([]))[0].slug, app.slug);
});

test("an unavailable status database hides every target and never exposes errors", async () => {
  const result = await guardedStatus(async () => { throw new Error("NOT_PUBLIC"); });
  assert.equal(result.unavailable, true);
  assert.equal(publishedIndex(result.paused).length, 0);
  assert.doesNotMatch(JSON.stringify(result), /NOT_PUBLIC/);
});

test("only known app names and priority report categories produce actionable counts", () => {
  const reports = priorityReports([
    "【通報】Squoosh｜マルウェア疑い", "【通報】Squoosh｜フィッシング",
    "【通報】ReNote｜過剰権限", "【通報】ReNote｜リンク切れ", "【通報】ReNote｜その他",
    "【通報】指定URL｜フィッシング", "【通報】NOT_PUBLIC｜過剰権限", "NOT_PUBLIC",
  ]);
  assert.deepEqual([...reports.counts], [["squoosh", 2], ["renote", 1]]);
  assert.equal(reports.unknown, 2);
  assert.equal(reviewOutput({ failed: 0, attention: true }), "needs_review=true\n");
});

test("weekly runs flag serious reports even without a diagnostic diff and never repeat raw titles", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "pwa-reports-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, "reports.jsonl");
  const run = () => monitorListings([], { LISTINGS_REPORTS_FILE: file });
  const missing = await run();
  assert.equal(missing.attention, true);
  assert.match(missing.summary, /通報の取得に失敗/);
  await writeFile(file, "");
  assert.equal((await run()).attention, false);
  await writeFile(file, ["【通報】Squoosh｜フィッシング", "【通報】NOT_PUBLIC｜過剰権限"]
    .map((title) => JSON.stringify(title)).join("\n"));
  const result = await run();
  assert.equal(result.attention, true);
  assert.match(result.summary, /squoosh（未確認の通報 1件）/);
  assert.match(result.summary, /対象の照合が必要な通報 1件/);
  assert.doesNotMatch(result.summary, /NOT_PUBLIC|フィッシング|過剰権限/);
});

const database = process.env.SUBMISSIONS_TEST_URL;
test("private listing review, read-only store and independent weekly monitor", { skip: !database }, async (t) => {
  const target = new URL(database!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/pwa_test");
  const reader = connect(database!);
  const operator = connect(database!);
  const monitor = connect(database!);
  const other = connect(database!);
  t.after(() => Promise.all([reader.end(), operator.end(), monitor.end(), other.end()]).then(() => {}));
  await reader`set role pwa_listing_reader`;
  await operator`set role pwa_listing_operator`;
  await other`set role pwa_listing_operator`;
  await monitor`set role pwa_listing_monitor`;
  const yes = async () => true;
  const no = async () => false;
  const healthy = async () => ({ ...lastCheck(app), checkedAt: new Date().toISOString() });
  const denied = { code: "42501" };

  await t.test("readers and monitors cannot decide; only operators can see the audit history", async () => {
    await assert.rejects(reader`select * from listing.decisions`, denied);
    await assert.rejects(reader`select * from listing.health`, denied);
    await assert.rejects(monitor`select * from listing.decisions`, denied);
    for (const db of [reader, monitor]) {
      await assert.rejects(db`select listing.decide('a','https://a.test',0,true,'safety',true,null,null)`, denied);
    }
    await assert.rejects(operator`delete from listing.decisions`, denied);
    await assert.rejects(operator`update listing.decisions set reason='verification'`, denied);
    assert.deepEqual(await readPaused(reader), []);
  });

  await t.test("unchanged successes, repeat failures, same-run retries, priority reports and recovery", async () => {
    const fresh = new Date().toISOString();
    const success = await refresh([app], checks, async () => ({ ...checks[app.slug], checkedAt: fresh }));
    assert.equal(success.changed, false);
    await recordHealth(monitor, "1", success.observations, new Map([[app.slug, 2]]));
    assert.deepEqual(await readPaused(reader), []);
    const failure = await refresh([app], checks, async () => { throw new Error("NOT_PUBLIC"); });
    assert.equal(failure.changed, false);
    for (const [runId, count] of [["2", 1], ["2", 1], ["3", 2]] as const) {
      const [row] = await recordHealth(monitor, runId, failure.observations, new Map());
      assert.equal(row.failures, count);
      assert.equal(row.last_success?.toISOString(), fresh);
    }
    const [row] = await recordHealth(monitor, "4", success.observations, new Map());
    assert.equal(row.failures, 0);
    assert.deepEqual(await readPaused(reader), []);
  });

  await t.test("only distinct runs in the current failure streak count, even after intervening runs", async () => {
    const check = async (id: string, problem: string | null, url: string = app.url) => {
      const [row] = await recordHealth(monitor, id, [
        { slug: "test-streak", url, problem, lastSuccess: null },
      ], new Map());
      return row.failures;
    };
    assert.equal(await check("100", "到達不能"), 1);
    assert.equal(await check("101", "到達不能"), 2);
    assert.equal(await check("100", "到達不能"), 2);
    assert.equal(await check("102", "到達不能"), 3);
    assert.equal(await check("103", "取得拒否"), 1);
    assert.equal(await check("104", "取得拒否", "https://other.test/"), 1);
    assert.equal(await check("105", null), 0);
    assert.equal(await check("106", "到達不能"), 1);
  });

  await t.test("confirmation is required; competing operators cannot overwrite each other", async () => {
    assert.match(await decideListing(operator, app, 0, "pause", "safety", no), /取り消し/);
    assert.match(await decideListing(operator, app, 0, "pause", "NOT_PUBLIC", yes), /理由/);
    assert.deepEqual(await readPaused(reader), []);
    const attempts = await Promise.all([operator, other].map((db) => decideListing(db, app, 0, "pause", "safety", yes)));
    assert.equal(attempts.filter((value) => value === "公開を停止しました。").length, 1);
    assert.deepEqual(await readPaused(reader), [app.slug]);
    const [entry] = await reader`select * from listing.paused`;
    assert.deepEqual(Object.keys(entry).sort(), ["slug", "url"]);
  });

  await t.test("a weekly success, failed recheck, changed destination, stale check or cancellation cannot restore", async () => {
    await recordHealth(monitor, "5", [{ slug: app.slug, url: app.url, problem: null, lastSuccess: new Date().toISOString() }], new Map());
    for (const check of [
      async () => { throw new Error("NOT_PUBLIC"); },
      async () => ({ ...await healthy(), finalOrigin: "https://different.test" }),
      async () => ({ ...await healthy(), items: [] }),
      async () => ({ ...await healthy(), checkedAt: "2020-01-01T00:00:00Z" }),
    ]) {
      const result = await decideListing(operator, app, 1, "restore", "cleared", yes, check);
      assert.doesNotMatch(result, /復旧しました|NOT_PUBLIC/);
    }
    await decideListing(operator, app, 1, "restore", "resolved", no, healthy);
    assert.deepEqual(await readPaused(reader), [app.slug]);
  });

  await t.test("review the fresh findings before restoration and retain the private reasons", async () => {
    const sequence: string[] = [];
    const outcome = await decideListing(operator, app, 1, "restore", "resolved", async (message) => {
      assert.match(message, /未確認の項目/);
      sequence.push("operator");
      return true;
    }, async (url) => {
      sequence.push("check");
      assert.equal(url, app.url);
      const [clock] = await operator`select clock_timestamp() as now`;
      return { ...await healthy(), checkedAt: clock.now.toISOString() };
    });
    assert.deepEqual(sequence, ["check", "operator"]);
    assert.equal(outcome, "掲載を復旧しました。");
    assert.deepEqual(await readPaused(reader), []);
    const log = await operator`select * from listing.decisions where slug = ${app.slug} order by version`;
    assert.deepEqual(log.map((row) => row.reason), ["safety", "resolved"]);
    assert.ok(log[1].checked_at && log[1].actor);
    assert.equal(log[1].score, lastCheck(app).score);
  });

  await t.test("related history includes only current sources and decisions for the matching URL", async () => {
    const pause = async (slug: string, version: number, url: string) => {
      const [row] = await operator`select listing.decide(${slug}, ${url}, ${version}, true, 'verification', true, null, null) as changed`;
      assert.ok(row.changed);
    };
    const release = async (slug: string, version: number, url: string) => {
      const [row] = await operator`select listing.decide(${slug}, ${url}, ${version}, false, 'resolved', true, clock_timestamp(), 90) as changed`;
      assert.ok(row.changed);
    };
    const previous = "https://previous.test/";
    await pause("old-a", 0, previous);
    await release("old-a", 1, previous);
    await pause("old-a", 2, app.url);
    await pause("old-b", 0, app.url);
    const { state, sources } = await listingHistory(operator, app);
    assert.equal(state.direct, false);
    assert.equal(state.paused, true);
    assert.deepEqual([...sources.keys()], ["old-a", "old-b"]);
    assert.deepEqual(sources.get("old-a")?.map((entry) => entry.version), [3]);
    await release("old-a", 3, app.url);
    assert.deepEqual([...(await listingHistory(operator, app)).sources.keys()], ["old-b"]);
    await release("old-b", 1, app.url);
    assert.equal((await listingHistory(operator, app)).sources.size, 0);
    assert.deepEqual(await readPaused(reader), []);
  });
});
