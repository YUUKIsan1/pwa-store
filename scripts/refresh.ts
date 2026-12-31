import { randomUUID } from "node:crypto";
import { appendFile, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { apps } from "../src/data/apps";
import { inspectRecord } from "../src/lib/check";
import { CheckError } from "../src/lib/network";
import { reportFromRecord, sameApp, type CheckRecord } from "../src/lib/score";
import { monitor, type Observation } from "./listing-monitor";
import { validateListings } from "./catalog";

export const diagnosticConcurrency = 5;

type Listing = { slug: string; name: string; url: string };
type Records = Record<string, CheckRecord>;
type Inspect = (url: string) => Promise<CheckRecord>;

function equivalent(a: CheckRecord, b: CheckRecord) {
  const content = (record: CheckRecord) => ({
    ...record,
    checkedAt: undefined,
    passed: [...record.passed].sort(),
  });
  return isDeepStrictEqual(content(a), content(b));
}

async function diagnose(app: Listing, previous: CheckRecord | undefined, inspect: Inspect) {
  const origin = new URL(app.url).origin;
  async function attempt() {
    try {
      const record = await inspect(app.url);
      if (record.inputOrigin !== origin || !sameApp(record)) return "診断先の不一致";
      return record;
    } catch (error) {
      if (error instanceof CheckError && error.status < 500) return "取得拒否";
      return "到達不能";
    }
  }

  let result = await attempt();
  if (result === "到達不能") result = await attempt();
  if (typeof result === "string") return result;

  // アイコンの一部が前回も不合格の場合、取得失敗が増えても点数は変わらない。
  const icons = result.observations?.icons;
  const changedIconFailures =
    icons && icons.failures.length > 0 && !isDeepStrictEqual(icons, previous?.observations?.icons);
  if (previous && (changedIconFailures || previous.passed.some((key) => !result.passed.includes(key)))) {
    const confirmation = await attempt();
    if (typeof confirmation === "string") return confirmation;
    if (equivalent(previous, confirmation) || equivalent(result, confirmation)) return confirmation;
    return "再診断の結果が不一致";
  }
  return result;
}

function describe(before: CheckRecord | undefined, after: CheckRecord) {
  const next = reportFromRecord(after);
  if (!before) return `— → ${next.rank} | — → ${next.score} | 新規`;
  const old = reportFromRecord(before);
  const delta = next.score - old.score;
  const diff = delta > 0 ? `+${delta}` : String(delta);
  const changes: string[] = [];
  if (old.rank !== next.rank) changes.push(delta < 0 ? "**ランク低下**" : "ランク上昇");
  for (const item of old.items) {
    if (item.passed && !after.passed.includes(item.id)) changes.push("−" + item.label);
  }
  for (const item of next.items) {
    if (item.passed && !before.passed.includes(item.id)) changes.push("＋" + item.label);
  }
  if (!changes.length) changes.push(before === after ? "変更なし" : "診断の根拠・採点方式を更新");
  return `${old.rank} → ${next.rank} | ${old.score} → ${next.score}（${diff}） | ${changes.join("、")}`;
}

export async function refresh(
  listings: readonly Listing[],
  previous: Records,
  inspect: Inspect = inspectRecord,
) {
  validateListings(listings);
  const records = { ...previous };
  const observations: Observation[] = [];
  const rows: string[] = [];
  let updated = 0;
  let failed = 0;
  let incomplete = false;
  for (const app of listings) {
    const before = previous[app.slug];
    if (before && (before.inputOrigin !== new URL(app.url).origin || !sameApp(before))) {
      throw new Error("前回の診断対象が掲載先と一致しません。");
    }
  }

  // 再試行も同じ枠内で行い、集計は応答順によらず掲載順にする。
  const results: Awaited<ReturnType<typeof diagnose>>[] = [];
  for (let i = 0; i < listings.length; i += diagnosticConcurrency) {
    const batch = listings.slice(i, i + diagnosticConcurrency);
    results.push(...await Promise.all(batch.map((app) => diagnose(app, previous[app.slug], inspect))));
  }
  for (const [index, app] of listings.entries()) {
    const before = previous[app.slug];
    const result = results[index];
    observations.push({
      slug: app.slug, url: app.url,
      problem: typeof result === "string" ? result : null,
      lastSuccess: typeof result === "string" ? before?.checkedAt ?? null : result.checkedAt,
    });
    const name = app.name.replace(/[\r\n|]/g, " ");
    if (typeof result === "string") {
      failed++;
      if (!before) incomplete = true;
      const old = before && reportFromRecord(before);
      const reason = result === "診断先の不一致" ? "優先確認・診断先の不一致" : result;
      const retained = before ? `前回の記録を保持・記録日時 ${before.checkedAt}` : "前回記録なし";
      rows.push(
        `| ${name} | ${old?.rank ?? "—"} | ${old?.score ?? "—"} | **${reason}**（${retained}） |`,
      );
      continue;
    }
    if (!before || !equivalent(before, result)) {
      records[app.slug] = result;
      updated++;
    }
    rows.push(`| ${name} | ${describe(before, records[app.slug])} |`);
  }

  const summary = [
    "## 掲載アプリの再診断",
    "",
    `対象 ${listings.length}件 ・ 差分 ${updated}件 ・ 再確認が必要 ${failed}件`,
    ...(failed ? ["", "**要確認**　記録を保持したアプリの点数は今回の診断結果ではありません。"] : []),
    ...(incomplete ? ["", "**初回診断に失敗したアプリがあるため、全件の更新を見送りました。**"] : []),
    "",
    "| アプリ | ランク | スコア（増減） | 診断結果 |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "確認日時だけの変更は除外しています。診断結果と到達できなかった掲載先を確認してください。",
  ].join("\n");
  return {
    observations,
    records: incomplete ? previous : records,
    changed: updated > 0 && !incomplete,
    failed,
    incomplete,
    summary,
  };
}

// Only pass a fixed flag to Actions. Keep site data and failure details out of workflow commands.
export function reviewOutput(run: { failed: number; attention?: boolean }) {
  return `needs_review=${run.failed > 0 || !!run.attention}\n`;
}

export function refreshCatalog(previous: Records, inspect: Inspect = inspectRecord) {
  return refresh(apps, previous, inspect);
}

async function main() {
  const path = "src/data/checks.json";
  const previous: Records = JSON.parse(await readFile(path, "utf8"));
  const run = await refreshCatalog(previous);
  console.log(run.summary);
  const { attention, summary } = await monitor(run.observations);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  else if (summary) console.error(summary);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, reviewOutput({ failed: run.failed, attention }));
  if (run.incomplete || run.failed === apps.length) process.exitCode = 1;
  if (!run.changed) return;
  const temporary = path + "." + randomUUID();
  try {
    await writeFile(temporary, JSON.stringify(run.records, null, 2) + "\n", { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("再診断を完了できなかったため、前回の記録を保持しました。");
    process.exitCode = 1;
  });
}
