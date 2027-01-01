import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { apps } from "../src/data/apps";
import { connect } from "../src/lib/intake-db";
import { periodLabel, periodStart } from "../src/lib/metrics";
import { handleMetrics, popularity, rankEligible } from "../src/lib/store-metrics";

const live = { guarded: true, paused: [] as string[], unavailable: false };
const join = { type: "join", start: periodStart() };
const origin = "https://store.example";
function request(body: unknown, from = origin) {
  return new Request(origin + "/api/metrics", {
    method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", origin: from },
  });
}

test("fixed JST windows and the previous window are contiguous, including across years", () => {
  const day = Date.UTC(2026, 11, 28) / 86_400_000;
  assert.equal(periodStart(day - 1), day - 28);
  assert.equal(periodStart(day + 27), day);
  assert.equal(periodStart(day + 28), day + 28);
  assert.equal(periodLabel(day), "2026/12/28 〜 2027/01/24");
});

test("only consent for this window and allowlisted measurements reach storage", async () => {
  const click = { type: "click", key: randomUUID(), view: randomUUID(), mode: "search", slug: apps[0].slug };
  let opened = false;
  const send = async (body: unknown, status = live, from = origin) =>
    (await handleMetrics(request(body, from), () => { opened = true; throw new Error(); }, async () => status)).status;
  for (const data of [null, { ...join, start: join.start - 28 }, { ...click, term: "private" },
    { ...click, mode: "empty" }, { ...click, key: "not-a-key" }, { ...click, slug: "pending" },
    { ...click, view: "not-a-view" }, { ...join, stats: { searches: 42 } },
    { ...click, entry: "feature/images" }, { ...click, entry: "new", term: "private" },
    { ...click, entry: "constructor" }, { ...join, entry: "new" }]) {
    assert.equal(await send(data), 400);
  }
  assert.equal(await send(join, live, "https://elsewhere.example"), 403);
  assert.equal(await send(join, live, ""), 403);
  assert.equal(await send(click, { ...live, paused: [click.slug] }), 400);
  assert.equal(await send(click, { ...live, unavailable: true }), 503);
  assert.equal(await send(join, { ...live, guarded: false }), 503);
  assert.equal(opened, false);
});

test("operator pause blocks new events and still routes deletions", async () => {
  const original = process.env.METRICS_PAUSED;
  process.env.METRICS_PAUSED = "1";
  try {
    let attempts = 0;
    const open = () => { attempts++; throw new Error(); };
    assert.equal((await handleMetrics(request(join), open, async () => live)).status, 503);
    assert.equal(attempts, 0);
    await handleMetrics(request({ type: "delete", key: randomUUID() }), open);
    assert.equal(attempts, 1);
  } finally {
    if (original === undefined) delete process.env.METRICS_PAUSED;
    else process.env.METRICS_PAUSED = original;
  }
});

test("ranks keep ties, require three active destinations and discard unknown and changed listings", () => {
  const rows = apps.slice(0, 6).map(({ slug, url }, i) => ({ slug, target: url, browsers: [19,19,14,14,11,9][i] }));
  assert.deepEqual(rankEligible(rows, []).map(r => r.rank), [1,1,3,3]);
  const old = { ...rows[1], target: "https://old.example" };
  assert.deepEqual(rankEligible([...rows.slice(2), old, { ...rows[0], slug: "pending" }], [rows[3].slug]), []);
});

const database = process.env.SUBMISSIONS_TEST_URL;
test("disposable PostgreSQL merges actions, honors deletion and closes only eligible cohorts", {
  skip: !database,
}, async () => {
  const url = new URL(database!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/pwa_test");
  const db = connect(url.href);
  const web = connect(url.href);
  const send = (data: unknown, status = live) => handleMetrics(request(data), () => web, async () => status);
  try {
    await web`set role pwa_metrics`;
    await web`begin`;
    const result = await send(join);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control")!, /no-store/);
    const { key } = await result.json();
    const click = { type: "click", mode: "search", slug: apps[0].slug, key, view: randomUUID() };
    for (const sample of [click, click, { type: "view", view: click.view, mode: click.mode, key }, { ...click, type: "save" }]) {
      assert.equal((await send(sample)).status, 200);
    }
    assert.equal((await send({ ...click, mode: "browse" })).status, 409);
    await web`commit`;
    const [member] = await db`select digest, requests, first_day=saved_day as saved from metrics.members`;
    assert.equal(member.digest, createHash("sha256").update(key).digest("hex"));
    assert.equal(member.requests, 4);
    assert.ok(member.saved);
    const views = await db`select * from metrics.views where clicked and saved`;
    assert.equal(views.length, 1);
    assert.equal((await db`select * from metrics.votes`).length, 1);
    const current = process.env.METRICS_DISCOVERY;
    const sample = { ...click, entry: "feature", slug: "squoosh" };
    try {
      process.env.METRICS_DISCOVERY = "0";
      assert.equal((await send(sample)).status, 503);
      process.env.METRICS_DISCOVERY = "1";
      assert.equal((await send(sample, { ...live, paused: ["squoosh"] })).status, 400);
      assert.equal((await send({ ...sample, slug: "renote" })).status, 400);
      for (const item of [sample, sample, { ...sample, type: "save" }]) {
        assert.equal((await send(item)).status, 200);
      }
      // 特集とカテゴリの両方に掲載される。新着12件から外れても同じ表示IDの競合を検証する。
      assert.equal((await send({ ...sample, entry: "category" })).status, 409);
      assert.equal((await db`select * from metrics.entry_views where clicked and saved`).length, 1);
      assert.equal((await db`select * from metrics.votes`).length, 1);
      await db`update metrics.entry_visits set requests=100`;
      assert.equal((await send(sample)).status, 429);
    } finally {
      if (current === undefined) delete process.env.METRICS_DISCOVERY;
      else process.env.METRICS_DISCOVERY = current;
    }
    await db`update metrics.members set requests=300`;
    assert.equal((await send(click)).status, 429);
    assert.equal((await send({ type: "delete", key }, { ...live, unavailable: true })).status, 200);
    assert.equal((await send(click)).status, 410);
    for (const table of ["members", "views", "votes", "entry_visits", "entry_views"]) {
      assert.equal((await db`select * from metrics.${db(table)}`).length, 0);
    }
    await db`update metrics.budgets set used=200 where kind='day'`;
    assert.equal((await send(join)).status, 429);
    await db`delete from metrics.budgets`;

    // All synthetic cohorts, including their aggregate results, are rolled back.
    await db`begin`;
    await db`insert into metrics.members(digest,start_day,first_day,last_day,saved_day)
      select lpad(to_hex(i),64,'0'), d, d, d + (i%3), case when i<=6 then d+least(i%3,1) end
      from generate_series(1,59) i,
      lateral (select metrics.period() - case when i<=30 then 28 else 56 end as d) dates`;
    await db`insert into metrics.views
      select digest,gen_random_uuid(),'search',true,saved_day is not null from metrics.members`;
    await db`insert into metrics.views
      select digest,gen_random_uuid(),'empty',false,false from metrics.members where saved_day is not null`;
    for (const [i, app] of apps.slice(0,5).entries()) {
      await db`insert into metrics.votes
        select digest,${app.slug},${app.url}, start_day + (row_number() over(order by digest) % ${i === 4 ? 2 : 3})::int
        from metrics.members where start_day=metrics.period()-28 order by digest limit ${[12,11,10,9,12][i]}`;
    }
    await db`insert into metrics.periods values(metrics.period()-392,30,0,0,0,0,0,0,0,0)`;
    await db`insert into metrics.entry_visits
      select digest,'new',first_day,last_day,saved_day,1 from metrics.members`;
    await db`insert into metrics.entry_visits
      select digest,'feature',first_day,last_day,null,1 from metrics.members where saved_day is not null`;
    await db`insert into metrics.entry_views
      select member,'new',view_id,mode,clicked,saved from metrics.views`;
    await db`insert into metrics.entry_periods values(metrics.period()-392,30,0,0,0,0,0,0,0,0,'category')`;
    await db`select metrics.close_periods()`;
    await db`select metrics.close_periods()`;
    const totals = await db`select start_day - date '1970-01-01' as day, browsers,returning_browsers,
      savers,returning_savers,searches,empty_searches,views,clicked,saved from metrics.summary`;
    assert.equal(totals.length, 1);
    assert.deepEqual(Object.values(totals[0]), [periodStart()-28,30,20,6,2,36,6,30,30,6]);
    const entries = await db`select source,browsers,returning_browsers,savers,returning_savers,
      searches,empty_searches,views,clicked,saved from metrics.entry_summary`;
    assert.equal(entries.length, 1);
    assert.deepEqual(Object.values(entries[0]), ["new",30,20,6,2,36,6,30,30,6]);
    assert.equal((await db`select * from metrics.entry_visits`).length, 0);
    assert.equal((await db`select * from metrics.members`).length, 0);
    assert.deepEqual((await popularity([], () => db)).map(r => r.browsers), [12,11,10]);
    assert.deepEqual(await popularity([apps[0].slug], () => db), []);
  } finally {
    await db`rollback`;
    await Promise.all([db.end(), web.end()]);
  }
});
