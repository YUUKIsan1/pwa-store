import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type postgres from "postgres";
import { aiCommand, assist, compare, stats } from "../scripts/ai-review";
import { policy, type Inference } from "../scripts/review-model";
import { decide } from "../scripts/moderate";
import { score } from "../src/lib/score";

export async function reviewTrial(t: TestContext, owner: postgres.Sql, web: postgres.Sql, reviewer: postgres.Sql, other: postgres.Sql) {
  const diagnosis = {
    finalOrigin: "https://squoosh.app", checkedAt: new Date().toISOString(), score: 15, rank: "D",
    missing: score(["https"]).items.filter((item) => !item.passed).map((item) => item.label),
  };
  const description = "Web App Manifest を導入済みです。";
  const [app] = await owner`
    insert into intake.applications (receipt_hash,payload_hash,kind,url,url_key,name,category,description,
      email,version,status,reason,diagnosis)
    values ('PRIVATE-CODE','PRIVATE-HASH','change','https://squoosh.app/ai-test','squoosh.app/ai-test',
      'Squoosh','画像編集',${description},'private@example.test',2,'held','ownership',${owner.json(diagnosis)})
    returning id`;
  const { id } = app;
  const analyze = (retry?: number, db = reviewer) => assist(db, id, 2, retry, policy.model, check);
  const answer: Inference = { claims: [{ topic: "manifest", sentence: 1 }], inputTokens: 115, outputTokens: 15 };
  let calls = 0;
  async function check(text: string) {
    assert.equal(text, description);
    calls++;
    return answer;
  }
  await other`set role pwa_reviewer`;

  await t.test("web cannot access trial data; missing model or invalid version doesn't reserve anything", async () => {
    await assert.rejects(web`select * from intake.ai_reviews`, { code: "42501" });
    await assert.rejects(web`select * from intake.ai_comparisons`, { code: "42501" });
    await assert.rejects(web`insert into intake.ai_reviews (application_id,attempt,version,policy)
      values (${id},1,2,'{}')`, { code: "42501" });
    for (const run of [await assist(reviewer, id, 2, undefined, "", check), await assist(reviewer, id, 1, undefined, policy.model, check)]) {
      assert.match(JSON.stringify(run), /手動審査/);
    }
    assert.equal((await stats(reviewer)).length, 0);
    assert.equal(calls, 0);
  });

  await t.test("replays, parallel calls and duplicate retries do not run the model twice or remove an ownership hold", async () => {
    const reports = await Promise.all([analyze(), analyze(undefined, other)]);
    assert.ok(reports.some((run) => JSON.stringify(run).includes("参考所見")));
    const cached = JSON.stringify(await analyze());
    assert.match(cached, /保留理由.*所有確認/);
    assert.match(cached, /マニフェスト/);
    assert.doesNotMatch(cached, /ai-test|PRIVATE-|@/);
    assert.equal(calls, 1);
    await Promise.all([analyze(1), analyze(1, other)]);
    assert.equal(calls, 2);
    const rows = await reviewer`select * from intake.ai_reviews where application_id=${id} order by attempt`;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0].policy, policy);
    assert.doesNotMatch(JSON.stringify(rows), /PRIVATE-|private@|導入済み/);
    const [current] = await reviewer`select status, reason, version, diagnosis from intake.applications where id=${id}`;
    assert.deepEqual({ ...current }, { status: "held", reason: "ownership", version: 2, diagnosis });
    assert.equal((await reviewer`select * from intake.history where application_id=${id}`).length, 1);
  });

  await t.test("manual comparison captures missed and extra findings, time, tokens and zero API fees once", async () => {
    assert.equal(await compare(reviewer, id, 1, "approve", 70, 49), false);
    assert.equal(await compare(reviewer, id, 1, "instruction", 70, 49), true);
    assert.equal(await compare(reviewer, id, 1, "none", 50, 30), false);
    assert.equal(await compare(reviewer, id, 2, "none", 50, 33), true);
    const [metrics] = await stats(reviewer);
    assert.equal(metrics.compared, 2);
    assert.equal(metrics.compared_applications, 1);
    assert.equal(metrics.input, policy.input);
    assert.equal(metrics.different, 2);
    assert.equal(metrics.missed, 1);
    assert.equal(metrics.extra, 2);
    assert.equal(metrics.manual_seconds, 60);
    assert.equal(metrics.assisted_seconds, 41);
    assert.equal(metrics.external_usd, 0);
    assert.equal(metrics.tokens, 260);
    const history = await aiCommand(reviewer, ["ai-history", id]);
    assert.ok(JSON.stringify(history).includes(policy.criteria));
  });

  await t.test("separate comparisons by input policy even with the same model and criteria", async () => {
    try {
      await owner`update intake.ai_reviews set policy=${owner.json({ ...policy, input: "previous" })}
        where application_id=${id} and attempt=1`;
      const groups = await stats(reviewer);
      assert.equal(groups.length, 2);
      const first = groups.find(row => row.input === "previous")!;
      const current = groups.find(row => row.input === policy.input)!;
      assert.equal(first.compared, 1);
      assert.equal(first.missed, 1);
      assert.equal(current.compared, 1);
      assert.equal(current.missed, 0);
      assert.equal(current.manual_seconds, 50);
    } finally {
      await owner`update intake.ai_reviews set policy=${owner.json(policy)} where application_id=${id} and attempt=1`;
    }
  });

  await t.test("daily and per-application caps prevent inference; malformed responses fall back without logging", async () => {
    await owner`update intake.budgets set used=${policy.daily} where bucket='ai-review'`;
    assert.match(JSON.stringify(await analyze(2)), /上限/);
    assert.equal(calls, 2);
    await owner`update intake.budgets set used=2 where bucket='ai-review'`;
    const failed = await assist(reviewer, id, 2, 2, policy.model, async () => { throw Error("PRIVATE-ANSWER"); });
    assert.match(JSON.stringify(failed), /手動審査/);
    assert.doesNotMatch(JSON.stringify(failed), /PRIVATE/);
    assert.deepEqual(await analyze(), failed);
    const history = await aiCommand(reviewer, ["ai-history", id]);
    assert.ok(Array.isArray(history));
    assert.deepEqual(history.map((row) => [row.status, !!row.findings]), [["ready", true], ["ready", true], ["failed", false]]);
    assert.match(JSON.stringify(await analyze(3)), /上限/);
    assert.equal(calls, 2);
  });

  const seed = async (n: number, text = description) => {
    const [entry] = await owner`
      insert into intake.applications (receipt_hash,payload_hash,kind,url,url_key,name,category,description,status)
      values (${"ai-" + n},'hash','recommend','https://demo.test/',${"demo.test/" + n},
        'Notes','画像編集',${text},'received') returning id`;
    return entry.id;
  };
  await t.test("Japanese credentials stop before inference, reservation and daily billing", async () => {
    const budget = () => owner`select used from intake.budgets where bucket='ai-review'`;
    const before = await budget();
    let inferred = 0;
    const labels = ["試用パスワード", "APIキー", "アクセストークン"];
    const prefixes = labels.flatMap((label) => [label + "：", "【" + label + "】"]);
    for (const [index, prefix] of prefixes.entries()) {
      const item = await seed(10 + index, prefix + "SAMPLE-ONLY");
      const result = await assist(reviewer, item, 1, undefined, policy.model, async () => {
        inferred++;
        return answer;
      });
      assert.match(JSON.stringify(result), /手動審査/);
      assert.doesNotMatch(JSON.stringify(result), /SAMPLE-ONLY/);
      assert.equal((await reviewer`select attempt from intake.ai_reviews where application_id=${item}`).length, 0);
    }
    assert.equal(inferred, 0);
    assert.deepEqual(await budget(), before);
  });

  await t.test("cached results identify old model and criteria without spending another attempt", async () => {
    const item = await seed(20);
    let inferred = 0;
    const run = (retry?: number) => assist(reviewer, item, 1, retry, policy.model, async () => {
      inferred++;
      return answer;
    });
    const first = JSON.stringify(await run());
    assert.ok(first.includes(policy.model) && first.includes(policy.criteria));
    assert.doesNotMatch(first, /ai-retry/);
    for (const previous of [{ criteria: "claims-v1" }, { model: "older-model" }, { digest: "older-digest" }, { input: "older-input" }]) {
      await owner`update intake.ai_reviews set policy=${owner.json({ ...policy, ...previous })} where application_id=${item}`;
      const replay = JSON.stringify(await run());
      assert.ok(replay.includes(Object.values(previous)[0]));
      assert.match(replay, /ai-retry ID 1 1/);
      assert.match(replay, /参考所見/);
    }
    assert.equal(inferred, 1);
    const current = JSON.stringify(await run(1));
    assert.equal(inferred, 2);
    assert.ok(current.includes(policy.criteria));
    assert.doesNotMatch(current, /ai-retry/);
    assert.equal((await reviewer`select attempt from intake.ai_reviews where application_id=${item}`).length, 2);
    await run(2);
    await owner`update intake.ai_reviews set policy=${owner.json({ ...policy, criteria: "claims-v1" })}
      where application_id=${item} and attempt=3`;
    const limited = JSON.stringify(await run());
    assert.match(limited, /実行上限/);
    assert.doesNotMatch(limited, /ai-retry/);
    assert.equal(inferred, 3);
  });

  await t.test("a timeout keeps manual review available and stores no model findings", async (test) => {
    const item = await seed(1);
    const mock = test.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
    const response = await assist(reviewer, item, 1, undefined, policy.model, async () => answer);
    mock.mock.restore();
    assert.match(JSON.stringify(response), /timeout/);
    assert.equal((await decide(reviewer, item, 1, "hold"))?.status, "held");
    const [row] = await reviewer`select findings from intake.ai_reviews where application_id=${item}`;
    assert.equal(row.findings, null);
  });
  await t.test("a human decision during inference wins; stale findings are discarded", async () => {
    const item = await seed(2);
    const result = await assist(reviewer, item, 1, undefined, policy.model, async () => {
      assert.equal((await decide(other, item, 1, "return"))?.status, "returned");
      return answer;
    });
    assert.match(JSON.stringify(result), /stale/);
    const [row] = await reviewer`select findings from intake.ai_reviews where application_id=${item}`;
    assert.equal(row.findings, null);
    assert.match(JSON.stringify(await assist(reviewer, item, 2, undefined, policy.model, check)), /手動審査/);
  });
}
