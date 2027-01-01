// Synthetic inputs only. No inbox, DB, remote provider or human timings.
import { trials, validationTrials, type Trial } from "./review-cases";
import { eligible, findings, topicLabel } from "./review-findings";
import { extractClaims, policy } from "./review-model";

function difference(expected: string[], actual: string[]) {
  const missing = expected.filter(key => !actual.includes(key));
  const extra = actual.filter(key => !expected.includes(key));
  return { missing, extra, exact: !missing.length && !extra.length };
}

export async function evaluateTrial(trial: Trial, infer = extractClaims) {
  const { app, label, expected, flags } = trial;
  if (!eligible(app.description)) throw new Error("試行対象外の紹介文です。");
  const started = performance.now();
  const signal = AbortSignal.timeout(policy.timeoutMs);
  const answer = await infer(app.description, signal).catch(() => null);
  const ms = Math.round(performance.now() - started);
  if (!answer || signal.aborted) return { label, ms, ready: false as const };

  const report = findings(app, answer.claims);
  const raw = difference(
    expected.map(([topic, , sentence = 1]) => topic + ":" + sentence),
    answer.claims.map(claim => claim.topic + ":" + claim.sentence),
  );
  const details = difference(
    expected.map(([topic, state, sentence = 1]) => [topicLabel(topic), sentence, state].join(":")),
    report.紹介文.flatMap(note => "文番号" in note ? [[note.項目, note.文番号, note.所見].join(":")] : []),
  );
  return {
    label, ms, ready: true as const, tokens: answer.inputTokens + answer.outputTokens,
    raw, details, flags: difference(flags, report.flags),
  };
}

type Result = Awaited<ReturnType<typeof evaluateTrial>>;

export function summarize(rows: Result[]) {
  const ready = rows.filter(row => row.ready);
  const times = ready.map(row => row.ms).sort((a,b) => a-b);
  const mid = Math.floor(times.length / 2);
  return {
    対象: rows.length, 成功: ready.length, 手動移行: rows.length - ready.length,
    AI抽出一致: ready.filter(row => row.raw.exact).length,
    所見一致: ready.filter(row => row.details.exact).length,
    指摘区分一致: ready.filter(row => row.flags.exact).length,
    見落としあり: ready.filter(row => row.flags.missing.length).length,
    余分な指摘あり: ready.filter(row => row.flags.extra.length).length,
    推論中央値ms: times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : null,
    tokens: ready.reduce((sum, row) => sum + row.tokens, 0),
    外部API費用USD: policy.externalCostUsd * rows.length,
  };
}

function changes(diff: ReturnType<typeof difference>) {
  return diff.exact ? "一致" : [
    ...diff.missing.map(key => "−" + key),
    ...diff.extra.map(key => "＋" + key),
  ].join(" ");
}

async function evaluateGroup(label: string, cases: Trial[]) {
  console.log(label);
  const rows: Result[] = [];
  for (const trial of cases) rows.push(await evaluateTrial(trial));
  console.table(rows.map(row => row.ready ? {
    例: row.label, AI抽出: changes(row.raw), 所見: changes(row.details),
    指摘区分: changes(row.flags), ms: row.ms, tokens: row.tokens,
  } : { 例: row.label, AI抽出: "手動審査", ms: row.ms }));
  console.log("− は不足、＋ は余分。各一致数の分母は成功例。人の確認時間は未計測です。");
  console.log(summarize(rows));
  if (rows.some(row => !row.ready || !row.flags.exact)) process.exitCode = 1;
}

async function main() {
  if (process.env.REVIEW_AI_MODEL !== policy.model) throw new Error();
  console.log(policy.model, policy.digest, policy.criteria, policy.input);
  await evaluateGroup("調整用", trials);
  await evaluateGroup("追加検証用", validationTrials);
}

if (require.main === module) {
  main().catch(() => {
    console.error("試行用のローカルモデルと架空例の設定を確認してください。");
    process.exitCode = 1;
  });
}
