import { createInterface } from "node:readline/promises";
import type postgres from "postgres";
import { apps, type App } from "../src/data/apps";
import { lastCheck } from "../src/lib/directory";
import { connect } from "../src/lib/intake-db";
import { reassess, type Diagnose } from "../src/lib/review";

export const pauseReasons = ["availability", "destination", "safety", "verification"] as const;
export const restoreReasons = ["resolved", "cleared"] as const;
export const listingConflict = "状態または版が変わっています。最新の履歴を確認してください。";

export async function decideListing(
  db: postgres.Sql, app: App, version: number, action: "pause" | "restore", reason: string,
  confirm: (message: string) => Promise<boolean>, diagnose?: Diagnose,
) {
  const prepared = await prepareListing(db, app, version, action, reason, diagnose);
  if (typeof prepared === "string") return prepared;
  if (!(await confirm(prepared.prompt))) return "取り消しました。";
  return prepared.commit();
}

// Both interfaces must show the exact recheck that will be recorded on confirmation.
export async function prepareListing(
  db: postgres.Sql, app: App, version: number, action: "pause" | "restore", reason: string, diagnose?: Diagnose,
) {
  const pause = action === "pause";
  const choices: readonly string[] = pause ? pauseReasons : restoreReasons;
  if (!choices.includes(reason)) return "理由の区分を確認してください。";
  const [prior] = await db`
    select version, paused from listing.decisions where slug = ${app.slug} order by version desc limit 1`;
  if ((prior?.version ?? 0) !== version || (prior?.paused ?? false) === pause) return listingConflict;

  // Never hold a transaction open across a network call or operator prompt.
  let checked: string | null = null;
  let score: number | null = null;
  let prompt = `${app.name}（${app.url}）を ${reason} で公開停止します。`;
  if (!pause) {
    const result = await reassess(app.url, diagnose);
    if (result.reason || !result.facts) return "再診断に合格しなかったため、公開停止を継続します。";
    const facts = result.facts;
    checked = facts.checkedAt;
    score = facts.score;
    prompt = [
      `${app.name}（${app.url}）を ${reason} で復旧します。`,
      `再診断 ${checked}　${facts.finalOrigin}　${score}点（公開記録 ${lastCheck(app).score}点）`,
      `未確認の項目　${facts.missing.join("、") || "なし"}`,
      "停止理由の解消、提供元、実機動作、権限、通報と公開記録を確認してください。",
    ].join("\n");
  }
  return {
    prompt,
    async commit() {
      const [row] = await db`
        select listing.decide(${app.slug}, ${app.url}, ${version}, ${pause}, ${reason}, true, ${checked}, ${score}) as changed`;
      if (!row.changed) return listingConflict;
      return pause ? "公開を停止しました。" : "掲載を復旧しました。";
    },
  };
}

async function main() {
  const url = process.env.LISTINGS_OPERATOR_URL;
  if (!url || !process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2) throw new Error();
  const db = connect(url);
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const [access] = await db`select pg_has_role(current_user,'pwa_listing_operator','member') as allowed`;
    if (!access.allowed) throw new Error();
    console.log("list / history slug / pause slug 版 理由 / restore slug 版 理由 / quit");
    console.log("停止", pauseReasons.join(" / "), "　復旧", restoreReasons.join(" / "));
    for (;;) {
      const [action, slug, version, reason, extra] = (await input.question("掲載管理 > ")).trim().split(/\s+/);
      if (action === "quit") break;
      if (action === "list") {
        const rows = await db`
          select distinct on (slug) slug, version, paused, reason from listing.decisions order by slug, version desc`;
        const health = await db`select * from listing.health`;
        console.table(apps.map((app) => {
          const state = rows.find((row) => row.slug === app.slug);
          const last = health.find((row) => row.slug === app.slug && row.url === app.url);
          return {
            slug: app.slug, 版: state?.version ?? 0, 状態: state?.paused ? "停止" : "掲載",
            優先: last?.reports || last?.problem === "診断先の不一致" ? "要確認" : "",
            重大通報: last?.reports ?? "未取得", 診断: last?.problem ?? (last ? "成功" : "未取得"),
            連続回数: last?.failures ?? 0, 発生開始: last?.since ?? "—", 最終成功: last?.last_success ?? "—",
          };
        }));
        continue;
      }
      const app = apps.find((entry) => entry.slug === slug);
      if (!app) continue;
      if (action === "history") {
        console.table(await db`
          select version, at, actor, url, paused, reason, checked_at, score
          from listing.decisions where slug = ${slug} order by version`);
        continue;
      }
      if ((action !== "pause" && action !== "restore") || !/^\d+$/.test(version) || extra) continue;
      const result = await decideListing(db, app, Number(version), action, reason, async (message) =>
        await input.question(message + "\n実行する場合は「確認済み」と入力してください > ") === "確認済み");
      console.log(result);
    }
  } finally {
    input.close();
    await db.end();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("掲載管理を完了できません。接続先・運営権限・対話端末と最新の履歴を確認してください。");
    process.exitCode = 1;
  });
}
