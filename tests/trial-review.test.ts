import assert from "node:assert/strict";
import test from "node:test";
import { trials, validationTrials } from "../scripts/review-cases";
import { evaluateTrial, summarize } from "../scripts/trial-review";
import type { Claim } from "../scripts/review-model";

const infer = (...claims: Claim[]) => async () => ({ claims, inputTokens: 100, outputTokens: 10 });
const sample = (label: string) => trials.find(item => item.label === label)!;

test("the synthetic cases have consistent independent labels without requiring a local model", async () => {
  const cases = [...trials, ...validationTrials];
  assert.equal(new Set(cases.map(item => item.label)).size, cases.length);
  for (const trial of cases) {
    const claims = trial.expected.map(([topic, , sentence = 1]) => ({ topic, sentence }));
    const result = await evaluateTrial(trial, infer(...claims));
    assert.ok(result.ready && result.flags.exact && result.details.exact, trial.label);
  }
});

test("a recovered omission is counted against extraction, not the final review", async () => {
  const row = await evaluateTrial(sample("複数の指摘"), infer({ topic: "instruction", sentence: 2 }));
  assert.ok(row.ready);
  assert.deepEqual(row.raw.missing, ["worker:1"]);
  assert.ok(row.flags.exact && row.details.exact);
});

test("a generic unknown cannot stand in for a missing topic, even if the flags match", async () => {
  const row = await evaluateTrial(sample("実機確認が必要"), infer());
  assert.ok(row.ready && row.flags.exact);
  assert.equal(row.details.exact, false);
  assert.deepEqual(row.details.missing, ["オフライン利用:1:不明"]);
});

test("compare missing and extra flags independently, and keep failures out of timing and agreement", async () => {
  const trial = sample("2文目の未検出");
  const wrong = await evaluateTrial(trial, infer(
    { topic: "manifest", sentence: 1 }, { topic: "instruction", sentence: 1 },
  ));
  assert.ok(wrong.ready);
  assert.deepEqual(wrong.flags.missing, ["description"]);
  assert.deepEqual(wrong.flags.extra, ["instruction"]);
  const failed = await evaluateTrial(trial, async () => { throw new Error("PRIVATE"); });
  assert.ok(!failed.ready);
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE/);
  assert.equal(summarize([failed]).推論中央値ms, null);
  assert.deepEqual(summarize([{ ...wrong, ms: 10 }, failed, { ...wrong, ms: 20 }]), {
    対象: 3, 成功: 2, 手動移行: 1, AI抽出一致: 0, 所見一致: 0, 指摘区分一致: 0,
    見落としあり: 2, 余分な指摘あり: 2, 推論中央値ms: 15, tokens: 220, 外部API費用USD: 0,
  });
});
