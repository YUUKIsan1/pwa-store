import type postgres from "postgres";
import { isCode, reasons, stateLabels, type Receipt } from "../src/lib/application";
import { eligible, findings, flags, type Evidence } from "./review-findings";
import { extractClaims, policy, sentences } from "./review-model";

type Snapshot = Evidence & Receipt;
type Run = {
  attempt: number;
  version: number;
  status: string;
  policy: { model: string; digest: string; criteria: string; input: string };
  findings: ReturnType<typeof findings> | null;
};
const fallback = (reason: string) => ({ 手動審査: reason });
const unavailable = "申請の状態・版・有効期限を確認してください。";
const limits = "利用上限に達しました。";
const failure = "AIの所見を取得できません。手動審査を続けてください。";

function display(app: Snapshot, run: Run) {
  const { model, digest, criteria, input } = run.policy;
  const outdated = model !== policy.model || digest !== policy.digest || criteria !== policy.criteria || input !== policy.input;
  const retry = run.attempt < policy.perApplication
    ? `現行の設定で再分析する場合は ai-retry ID ${run.version} ${run.attempt} を実行してください。`
    : "この申請の実行上限に達しています。手動で確認してください。";
  return {
    実行番号: run.attempt, 申請の版: run.version,
    実行時の設定: { モデル: model, ダイジェスト: digest, 判定基準: criteria, 入力基準: input },
    注意: outdated ? "現行の設定と異なる所見です。" + retry : undefined,
    申請状態: stateLabels[app.status], 保留理由: app.reason ? reasons[app.reason] : undefined,
    固定ルールの再診断: app.diagnosis ? { 日時: app.diagnosis.checkedAt, 点数: app.diagnosis.score } : "不明",
    紹介文の照合元: sentences(app.description).map((line, i) => [i + 1, line]),
    参考所見: run.findings,
  };
}

export async function assist(
  db: postgres.Sql, id: string, version: number, retry?: number,
  model = process.env.REVIEW_AI_MODEL, infer: typeof extractClaims = extractClaims,
) {
  if (model !== policy.model) return fallback("試行用のローカルモデルが未設定です。");
  // Serialize reservations on one application only. No transaction spans model inference.
  const reservation = await db.begin(async (tx) => {
    const [app] = await tx<Snapshot[]>`
      select kind, name, url, description, diagnosis, status, reason from intake.applications
      where id = ${id} and version = ${version} and status in ('received','held')
        and created_at > now() - interval '30 days' for update`;
    if (!app) return { stop: fallback(unavailable) };
    if (!eligible(app.description)) return { stop: fallback("紹介文に連絡先や認証情報などが含まれる可能性があります。") };
    await tx`update intake.ai_reviews set status='timeout'
      where application_id=${id} and status='running' and started_at < now() - interval '1 minute'`;
    const [last] = await tx<Run[]>`
      select attempt, version, status, policy, findings from intake.ai_reviews
      where application_id=${id} order by attempt desc limit 1`;
    if (last?.status === "running") return { stop: fallback("この申請は分析中です。") };
    if (retry !== undefined && (!last || retry !== last.attempt || last.version !== version)) {
      return { stop: fallback("最新の実行番号と版を確認してください。") };
    }
    if (last?.version === version && retry === undefined) {
      if (last.status === "ready") return { stop: display(app, last) };
      return { stop: { ...fallback(failure), 実行番号: last.attempt, 結果: last.status } };
    }
    const attempt = (last?.attempt ?? 0) + 1;
    if (attempt > policy.perApplication) return { stop: fallback(limits) };
    const [budget] = await tx`
      insert into intake.budgets (bucket, expires_at, used)
      values ('ai-review', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '24 hours', 1)
      on conflict (expires_at, bucket) do update set used=intake.budgets.used+1
        where intake.budgets.used < ${policy.daily} returning used`;
    if (!budget) return { stop: fallback(limits) };
    await tx`insert into intake.ai_reviews (application_id, attempt, version, policy)
      values (${id}, ${attempt}, ${version}, ${tx.json(policy)})`;
    return { app, attempt };
  });
  if ("stop" in reservation) return reservation.stop;
  const { app, attempt } = reservation;
  const started = performance.now();
  const signal = AbortSignal.timeout(policy.timeoutMs);
  let result = null;
  try {
    const answer = await infer(app.description, signal);
    signal.throwIfAborted();
    result = { report: findings(app, answer.claims), input: answer.inputTokens, output: answer.outputTokens };
  } catch {
    // Never log the model response or a transport exception. Failed attempts still consume the reservation.
  }
  const elapsed = Math.round(performance.now() - started);
  return db.begin(async (tx) => {
    const [current] = await tx`select id from intake.applications where id=${id} and version=${version}
      and status in ('received','held') and created_at > now() - interval '30 days' for update`;
    const status = !current ? "stale" : result ? "ready" : signal.aborted ? "timeout" : "failed";
    const [run] = await tx<Run[]>`
      update intake.ai_reviews set status=${status}, elapsed_ms=${elapsed},
          input_tokens=${result?.input ?? null}, output_tokens=${result?.output ?? null},
          findings=${current && result ? tx.json(result.report) : null}
        where application_id=${id} and attempt=${attempt} and status='running'
        returning status, attempt, version, policy, findings`;
    if (run?.status === "ready") return display(app, run);
    return { ...fallback(current ? failure : unavailable), 実行番号: attempt, 結果: status };
  });
}

export async function compare(
  db: postgres.Sql, id: string, attempt: number, manual: string, alone: number, assisted: number,
) {
  const selected = manual === "none" ? [] : [...new Set(manual.split(","))];
  if (selected.some((key) => !flags.some((allowed) => allowed === key)) ||
      ![alone, assisted].every((s) => Number.isInteger(s) && s >= 1 && s <= 86400)) return false;
  const rows = await db`
    insert into intake.ai_comparisons (application_id, attempt, manual_flags, manual_seconds, assisted_seconds)
    select r.application_id, r.attempt, array(select jsonb_array_elements_text(${db.json(selected)}::jsonb)), ${alone}, ${assisted}
      from intake.ai_reviews r join intake.applications a on a.id=r.application_id
      where a.id=${id} and r.attempt=${attempt} and r.status='ready' and a.created_at > now()-interval '30 days'
    on conflict do nothing returning attempt`;
  return rows.length === 1;
}

export async function stats(db: postgres.Sql) {
  return db`
    select policy->>'criteria' as criteria, policy->>'input' as input, policy->>'model' as model, policy->>'digest' as digest,
      count(*)::int as runs, count(*) filter (where r.status='ready')::int as ready,
      coalesce(sum(input_tokens + output_tokens),0)::int as tokens, round(avg(elapsed_ms))::int as avg_ms,
      sum((policy->>'externalCostUsd')::numeric)::float as external_usd,
      count(c.attempt)::int as compared,
      count(distinct c.application_id)::int as compared_applications,
      count(*) filter (where not (manual_flags @> ai and manual_flags <@ ai))::int as different,
      count(*) filter (where not manual_flags <@ ai)::int as missed,
      count(*) filter (where not ai <@ manual_flags)::int as extra,
      round(avg(manual_seconds))::int as manual_seconds, round(avg(assisted_seconds))::int as assisted_seconds
    from intake.ai_reviews r
      join intake.applications a on a.id=r.application_id
      left join intake.ai_comparisons c using (application_id, attempt)
      cross join lateral (select array(select jsonb_array_elements_text(r.findings->'flags')) as ai) f
    where a.created_at > now()-interval '30 days'
    group by policy->>'criteria', policy->>'input', policy->>'model', policy->>'digest'
    order by max(r.started_at) desc`;
}

export const aiHelp = "ai ID 版 / ai-retry ID 版 前回番号 / ai-history ID / ai-compare ID 番号 手動指摘 手動秒 補助あり秒 / ai-stats";

export async function aiHistory(db: postgres.Sql, id: string) {
  return await db<Run[]>`
    select r.attempt, r.version, r.started_at, r.status, r.reviewer, r.policy, r.elapsed_ms,
      r.input_tokens, r.output_tokens, r.findings, to_jsonb(c.manual_flags) as manual_flags, c.manual_seconds, c.assisted_seconds
    from intake.ai_reviews r join intake.applications a on a.id=r.application_id
    left join intake.ai_comparisons c using (application_id, attempt)
    where a.id=${id} and a.created_at > now()-interval '30 days' order by r.attempt`;
}

export async function aiCommand(db: postgres.Sql, args: string[]) {
  const [command, id, version, value, alone, assisted] = args;
  try {
    if (command === "ai-stats" && args.length === 1) return await stats(db);
    if (!isCode(id)) return aiHelp;
    if (command === "ai-history" && args.length === 2) return await aiHistory(db, id);
    if (!/^[1-9]\d*$/.test(version)) return aiHelp;
    if (command === "ai-compare" && args.length === 6) {
      return await compare(db, id, Number(version), value, Number(alone), Number(assisted))
        ? "比較を記録しました。" : "実行番号、指摘、秒数、記録済みかどうかを確認してください。";
    }
    if (command === "ai" && args.length === 3) return await assist(db, id, Number(version));
    if (command === "ai-retry" && args.length === 4 && /^[1-3]$/.test(value)) {
      return await assist(db, id, Number(version), Number(value));
    }
    return aiHelp;
  } catch {
    // Optional migration or DB connection missing. Keep the existing moderation loop usable.
    return fallback(failure);
  }
}
