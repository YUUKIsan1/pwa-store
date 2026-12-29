import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { apps } from "../src/data/apps";
import { handleApplication } from "../src/lib/intake";
import { connect, consume } from "../src/lib/intake-db";
import { score } from "../src/lib/score";
import { decide } from "../scripts/moderate";
import { reviewTrial } from "./ai-review-db";
import type { Receipt } from "../src/lib/application";

const database = process.env.SUBMISSIONS_TEST_URL;
const input = {
  kind: "recommend", url: "https://example.test/app", name: "Private App",
  description: "NOT_PUBLIC", category: "画像編集", email: "private@example.test",
};
const healthy = async (url: string) => ({
  ...score(["https"]), checkedAt: new Date().toISOString(),
  inputOrigin: new URL(url).origin, finalOrigin: new URL(url).origin,
});

// A dedicated disposable PostgreSQL instance is initialized in CI.
test("PostgreSQL intake, private review and retention", { skip: !database }, async (t) => {
  const target = new URL(database!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/pwa_test");
  const owner = connect(database!);
  const web = connect(database!);
  const other = connect(database!);
  const reviewer = connect(database!);
  t.after(async () => {
    await Promise.all([web.end(), other.end(), reviewer.end(), owner.end()]);
  });
  assert.equal((await owner`select 1 from intake.applications limit 1`).length, 0, "requires a fresh test database");
  assert.equal((await owner`select 1 from intake.budgets limit 1`).length, 0, "requires a fresh test database");
  await web`set role pwa_intake`;
  await other`set role pwa_intake`;
  await reviewer`set role pwa_reviewer`;
  let calls = 0;
  const check = async (url: string) => { calls++; return healthy(url); };
  const send = (code: string, application?: typeof input, db = web, diagnose = check) => handleApplication(
    new Request("https://store.test/api/submissions", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, application }),
    }), () => db, diagnose,
  );
  const query = async (code: string): Promise<Receipt> => (await send(code)).json();
  const code = randomUUID();
  await t.test("concurrent requests reserve once, acknowledge the same receipt and never leak fields", async () => {
    const responses = await Promise.all([send(code, input), send(code, input, other)]);
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.doesNotMatch(await response.text(), /example|NOT_PUBLIC|Private App|@|hash|score/);
    }
    assert.deepEqual(await query(code), { status: "received", reason: null });
    assert.equal((await send(randomUUID(), { ...input, url: "http://example.test/app/" })).status, 409);
    assert.equal((await send(code, { ...input, name: "modified" })).status, 409);
    assert.equal((await send(randomUUID())).status, 404);
    assert.equal(calls, 1);
    assert.equal((await owner`select count(*)::int as n from intake.applications`)[0].n, 1);
    assert.ok(!JSON.stringify(apps).includes("NOT_PUBLIC"));
  });

  await t.test("the intake role cannot see contacts, approve, read history or erase the inbox", async () => {
    await assert.rejects(web`select email from intake.applications`, { code: "42501" });
    await assert.rejects(web`update intake.applications set status='approved'`, { code: "42501" });
    await assert.rejects(web`select * from intake.history`, { code: "42501" });
    await assert.rejects(web`select intake.maintain()`, { code: "42501" });
  });

  await t.test("manual hold and return require the current version and leave an ordered history", async () => {
    const [row] = await reviewer`select id, version, email from intake.applications`;
    assert.equal(row.email, input.email);
    assert.equal((await decide(reviewer, row.id, row.version, "hold"))?.status, "held");
    assert.equal(await decide(reviewer, row.id, row.version, "approve", healthy), null);
    assert.equal((await decide(reviewer, row.id, row.version + 1, "return"))?.status, "returned");
    assert.equal((await query(code)).status, "returned");
    const history = await reviewer`select status from intake.history where application_id=${row.id} order by version`;
    assert.deepEqual(history.map((event) => event.status), ["checking", "received", "held", "returned"]);
    await assert.rejects(reviewer`delete from intake.history`, { code: "42501" });
  });

  const recommendation = randomUUID();
  await t.test("network failure is held and no client score or exception survives", async () => {
    const response = await send(recommendation, input, web, async () => { throw Error("PRIVATE-FAILURE"); });
    assert.deepEqual(await response.json(), { status: "held", reason: "unavailable" });
    const [row] = await reviewer`select id, version, diagnosis from intake.applications where status = 'held'`;
    assert.equal(row.diagnosis, null);
    const approved = await decide(reviewer, row.id, row.version, "approve", healthy);
    assert.equal(approved?.status, "approved");
    assert.ok(!JSON.stringify(apps).includes("NOT_PUBLIC"));
  });

  await t.test("changes require a fresh host-specific ownership proof and a passing independent check", async () => {
    const token = randomUUID();
    const change = { ...input, kind: "change", url: "https://squoosh.app/" };
    const response = await send(token, change);
    const { proof, reason } = await response.json();
    assert.equal(reason, "ownership");
    assert.equal(proof.host, "_pwa-store.squoosh.app");
    assert.ok(!proof.value.includes(token));
    const [row] = await reviewer`select id, version from intake.applications where kind='change'`;
    const decideChange = (v: number, value: string) => decide(reviewer, row.id, v, "approve", healthy, async (host) => {
      assert.equal(host, proof.host);
      return [[value]];
    });
    assert.equal((await decideChange(row.version, proof.value + "wrong"))?.status, "held");
    assert.equal((await decideChange(row.version + 1, proof.value))?.status, "approved");
    assert.deepEqual(await query(token), { status: "approved", reason: null });
    assert.ok((await reviewer`select verified_at from intake.applications where id=${row.id}`)[0].verified_at);
  });

  await t.test("a matching retry returns the stored decision even after publication", async (t) => {
    const before = calls;
    // While publication is pending, a second recommendation must still be rejected.
    assert.equal((await send(randomUUID(), input)).status, 409);
    t.mock.property<{ url: string }, "url">(apps[0], "url", input.url);
    const replay = await send(recommendation, input);
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), { status: "approved", reason: null });
    assert.equal((await send(recommendation, { ...input, description: "changed" })).status, 409);
    assert.equal((await send(randomUUID(), input)).status, 409);
    assert.equal(calls, before);
  });

  await t.test("a published recommendation allows one pending change with its own proof", async (t) => {
    t.mock.property<{ url: string }, "url">(apps[0], "url", input.url);
    const change = { ...input, kind: "change", description: "updated" };
    const before = calls;
    const codes = [randomUUID(), randomUUID()];
    const results = await Promise.all([send(codes[0], change), send(codes[1], change, other)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const receipt = await query(codes[results.findIndex((r) => r.ok)]);
    assert.equal(receipt.status, "held");
    assert.equal(receipt.reason, "ownership");
    assert.equal(receipt.proof?.host, "_pwa-store.example.test");
    assert.equal((await send(codes[results.findIndex((r) => !r.ok)])).status, 404);
    assert.deepEqual(await query(recommendation), { status: "approved", reason: null });
    assert.equal(calls, before + 1);
  });

  await t.test("per-client and daily limits are atomic and exhausted budgets roll back reservations", async () => {
    for (let i = 0; i < 5; i++) await web.begin((tx) => consume(tx, "submit", "test"));
    await assert.rejects(web.begin((tx) => consume(tx, "submit", "test")), { status: 429 });
    await owner`update intake.budgets set used=300 where bucket='check'`;
    const limited = randomUUID();
    const before = calls;
    assert.equal((await send(limited, { ...input, url: "https://another.test/" })).status, 429);
    assert.equal((await send(limited)).status, 404);
    assert.equal(calls, before);
  });

  await t.test("interrupted diagnostics become reviewable holds and cannot be overwritten by late results", async () => {
    const [row] = await owner`
      insert into intake.applications (receipt_hash, payload_hash, kind, url, url_key, name, category, description, created_at)
      values ('test','test','recommend','https://interrupted.test/','interrupted.test','Test','画像編集','Test',
        now()-interval '5 minutes') returning id`;
    await owner`select intake.maintain()`;
    await web`select intake.finish(${row.id}, null, null)`;
    const [saved] = await reviewer`select status, reason from intake.applications where id=${row.id}`;
    assert.equal(saved.status, "held");
    assert.equal(saved.reason, "unavailable");
  });

  await t.test("private AI trial", (test) => reviewTrial(test, owner, web, reviewer, other));

  await t.test("scheduled cleanup removes contacts, receipt lookup, budgets and decision history", async () => {
    await owner`update intake.applications set created_at=now()-interval '31 days', version=version+1`;
    assert.equal((await send(code)).status, 404);
    await owner`update intake.budgets set expires_at=expires_at-interval '2 days'`;
    await owner`select intake.maintain()`;
    assert.equal((await owner`select * from intake.budgets`).length, 0);
    assert.equal((await owner`select * from intake.applications`).length, 0);
    assert.equal((await owner`select * from intake.history`).length, 0);
    assert.equal((await owner`select * from intake.ai_reviews`).length, 0);
    assert.equal((await owner`select * from intake.ai_comparisons`).length, 0);
  });
});
