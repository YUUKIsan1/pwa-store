import { readFile } from "node:fs/promises";
import type postgres from "postgres";
import { apps } from "../src/data/apps";
import { connect } from "../src/lib/intake-db";

export type Observation = {
  slug: string;
  url: string;
  problem: string | null;
  lastSuccess: string | null;
};

// Untrusted titles only signal that a human should look. Never copy title, body, or author to a log.
export function priorityReports(titles: string[]) {
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const title of titles) {
    const match = /^【通報】(.+)｜(?:フィッシング|マルウェア疑い|過剰権限)$/u.exec(title);
    if (!match) continue;
    const app = apps.find((entry) => entry.name === match[1]);
    if (app) counts.set(app.slug, (counts.get(app.slug) ?? 0) + 1);
    else unknown++;
  }
  return { counts, unknown };
}

type Health = { slug: string; last_success: Date | null; failures: number };

// An unchanged successful check advances last_success without touching the published checks.json.
export async function recordHealth(
  db: postgres.Sql, runId: string, observations: Observation[], reports: Map<string, number> | null,
) {
  const data = observations.map(({ slug, url, problem, lastSuccess }) => ({
    slug, url, problem, success: lastSuccess, reports: reports ? reports.get(slug) ?? 0 : null,
  }));
  return db<Health[]>`
    insert into listing.health as h
      (slug, url, failure_runs, observed_at, last_success, problem, since, reports)
    select slug, url, case when problem is null then '{}'::text[] else array[${runId}::text] end,
           now(), success, problem, case when problem is not null then now() end, reports
    from jsonb_to_recordset(${db.json(data)}::jsonb) as t(
      slug text, url text, problem text, success timestamptz, reports integer)
    on conflict (slug) do update set
      url = excluded.url, observed_at = excluded.observed_at,
      last_success = case when h.url = excluded.url then greatest(h.last_success, excluded.last_success)
                          else excluded.last_success end,
      problem = excluded.problem, reports = excluded.reports,
      since = case when h.url = excluded.url and h.problem = excluded.problem then h.since else excluded.since end,
      failure_runs = case
        when h.url <> excluded.url or h.problem is distinct from excluded.problem then excluded.failure_runs
        when h.failure_runs @> excluded.failure_runs then h.failure_runs
        else h.failure_runs || excluded.failure_runs
      end
    returning slug, last_success, failures`;
}

// Operational details stay out of the public update PR. Only known slugs, fixed labels and counts are printed.
export async function monitor(
  observations: Observation[],
  env: Record<string, string | undefined> = process.env,
) {
  const rows: string[] = [];
  let attention = false;
  let reports: Map<string, number> | null = null;
  const file = env.LISTINGS_REPORTS_FILE;
  if (file) {
    try {
      const titles = (await readFile(file, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
      if (!titles.every((title) => typeof title === "string")) throw new Error();
      const result = priorityReports(titles);
      reports = result.counts;
      for (const [slug, count] of reports) rows.push(`- **優先確認**　${slug}（未確認の通報 ${count}件）`);
      if (result.unknown) rows.push(`- **優先確認**　対象の照合が必要な通報 ${result.unknown}件`);
      attention = rows.length > 0;
    } catch {
      rows.push("- 通報の取得に失敗しました。未処理の通報を手動で確認してください。");
      attention = true;
    }
  }

  let history: Health[] = [];
  const url = env.LISTINGS_MONITOR_URL;
  if (url) {
    try {
      const db = connect(url);
      try {
        history = await recordHealth(db, env.GITHUB_RUN_ID ?? new Date().toISOString(), observations, reports);
      } finally {
        await db.end();
      }
    } catch {
      attention = true;
      rows.push("- 監視履歴を更新できませんでした。接続と権限を確認してください。");
    }
  } else {
    rows.push("- 監視DB未設定のため、連続回数は未集計です。失敗時の日時は公開記録を示します。");
  }
  for (const item of observations) {
    if (!item.problem) continue;
    const prior = history.find(({ slug }) => slug === item.slug);
    const date = prior?.last_success?.toISOString() ?? item.lastSuccess ?? "未取得";
    const label = prior ? `連続${prior.failures}回、最終成功` : "公開記録";
    const priority = item.problem === "診断先の不一致" ? "**優先確認**　" : "";
    rows.push(`- ${priority}${item.slug}　${item.problem}（${label} ${date}）`);
  }
  return { attention, summary: rows.length ? ["## 運営の確認事項", "", ...rows, ""].join("\n") : "" };
}
