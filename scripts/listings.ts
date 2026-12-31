import { createInterface } from "node:readline/promises";
import type postgres from "postgres";
import { apps, type App } from "../src/data/apps";
import { urlKey } from "../src/lib/application";
import { lastCheck } from "../src/lib/directory";
import { connect } from "../src/lib/intake-db";
import { indexPauses } from "../src/lib/listing-status";
import { reassess, type Diagnose } from "../src/lib/review";

export const pauseReasons = ["availability", "destination", "safety", "verification"] as const;
export const restoreReasons = ["resolved", "cleared"] as const;
export const listingConflict = "状態または版が変わっています。最新の履歴を確認してください。";

type Latest = {
  slug: string; url: string; version: number; paused: boolean;
  reason: typeof pauseReasons[number] | typeof restoreReasons[number];
};

export type ListingEvent = Latest & {
  at: Date; actor: string; checked_at: Date | null; score: number | null;
};

export async function listingStates(db: postgres.ISql) {
  const rows = await db<Latest[]>`
    select distinct on (slug) slug, url, version, paused, reason from listing.decisions order by slug, version desc`;
  const latest = new Map(rows.map((row) => [row.slug, row]));
  const lookup = indexPauses(rows.filter((row) => row.paused));
  return (app: App) => {
    const own = latest.get(app.slug);
    const { direct, related, paused } = lookup(app);
    const notice = related.length ? `同じURLの別の掲載ID（${related.join("、")}）が停止中です。` : "";
    return { version: own?.version ?? 0, reason: own?.reason, direct, paused, related, notice };
  };
}

export async function listingHistory(db: postgres.Sql, app: App) {
  // Resolve the active pauses and their history from the same snapshot.
  return db.begin("isolation level repeatable read read only", async (tx) => {
    const state = (await listingStates(tx))(app);
    const rows = await tx<ListingEvent[]>`
      select slug, version, at, actor, url, paused, reason, checked_at, score
      from listing.decisions where slug in ${tx([app.slug, ...state.related])} order by slug, version desc`;
    const key = urlKey(app.url);
    const history = rows.filter((row) => row.slug === app.slug);
    const sources = Map.groupBy(
      rows.filter((row) => row.slug !== app.slug && urlKey(row.url) === key), (row) => row.slug,
    );
    return { state, history, sources };
  });
}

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
  formatTime: (value: string) => string = (value) => value,
) {
  const pause = action === "pause";
  const choices: readonly string[] = pause ? pauseReasons : restoreReasons;
  if (!choices.includes(reason)) return "理由の区分を確認してください。";
  const prior = (await listingStates(db))(app);
  if (prior.version !== version || prior.direct === pause) return listingConflict;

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
      `${app.name}（${app.url}）の停止を ${reason} で解除します。`,
      ...(prior.notice ? [prior.notice + "この操作では他の掲載IDの停止は解除されません。"] : []),
      `再診断 ${formatTime(checked)}　${facts.finalOrigin}　${score}点（公開記録 ${lastCheck(app).score}点）`,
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
      if (pause) return "公開を停止しました。";
      // Another slug may have been paused while the operator reviewed the recheck.
      const current = (await listingStates(db))(app);
      if (current.paused) return "停止解除を記録しましたが、公開停止は継続中です。" +
        (current.notice || "新しい停止判断を履歴で確認してください。");
      return "掲載を復旧しました。";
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
        const lookup = await listingStates(db);
        const health = await db`select * from listing.health`;
        console.table(apps.map((app) => {
          const state = lookup(app);
          const last = health.find((row) => row.slug === app.slug && row.url === app.url);
          return {
            slug: app.slug, 版: state.version, 状態: state.paused ? "停止" : "掲載", 関連する停止: state.notice,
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
        const { history, sources } = await listingHistory(db, app);
        console.table(history.reverse());
        for (const [source, events] of sources) {
          console.log("停止元の判断履歴（閲覧のみ）", source);
          console.table(events.reverse());
        }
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
