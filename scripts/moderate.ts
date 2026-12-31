import { Resolver } from "node:dns/promises";
import { createInterface } from "node:readline/promises";
import type postgres from "postgres";
import { isCode, listingError, ownershipProof, reasons, stateLabels, type Application, type Reason, type Receipt } from "../src/lib/application";
import { connect, consume } from "../src/lib/intake-db";
import { CheckError } from "../src/lib/network";
import { reassess, type Diagnose } from "../src/lib/review";
import { aiCommand, aiHelp } from "./ai-review";

type ReviewRow = Application & Receipt & { id: string; version: number };
type Action = "hold" | "return" | "approve";

async function records(host: string) {
  const resolver = new Resolver({ timeout: 2500, tries: 2 });
  return resolver.resolveTxt(host);
}

export async function decide(
  db: postgres.Sql, id: string, version: number, action: Action,
  diagnose?: Diagnose, resolve = records,
) {
  const [row] = await db<ReviewRow[]>`
    select id, kind, url, status, version from intake.applications
    where id = ${id} and version = ${version} and status in ('received','held')
      and created_at > now() - interval '30 days'`;
  if (!row) return null;

  let status: Receipt["status"] = action === "return" ? "returned" : "held";
  let reason: Reason | null = action === "return" ? "revise" : "manual";
  let evidence = null;
  let verified: Date | null = null;
  if (action === "approve") {
    if (listingError(row.kind, row.url)) {
      throw new CheckError(409, "掲載状況が変わったため承認できません。掲載先と申請種別を確認してください。");
    }
    await db.begin((tx) => consume(tx, "check", "reviewer"));
    const result = await reassess(row.url, diagnose);
    reason = result.reason;
    evidence = result.facts;
    if (!reason && row.kind === "change") {
      const { host, value } = ownershipProof(row.url, id);
      const answers = await resolve(host).catch(() => []);
      if (answers.some((parts) => parts.join("") === value)) verified = new Date();
      else reason = "ownership";
    }
    if (!reason) status = "approved";
  }

  // Do not overwrite a decision taken by another operator during network or DNS checks.
  const [updated] = await db<Receipt[]>`
    update intake.applications
      set status = ${status}, reason = ${reason}, version = version + 1, verified_at = ${verified},
          diagnosis = ${action === "approve" ? (evidence ? db.json(evidence) : null) : db`diagnosis`}
      where id = ${id} and version = ${version} and created_at > now() - interval '30 days'
      returning status, reason`;
  return updated ?? null;
}

async function main() {
  const url = process.env.REVIEW_DATABASE_URL;
  if (!url || !process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2) {
    throw new Error("Interactive reviewer access required");
  }
  const db = connect(url);
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const [user] = await db`select pg_has_role(current_user, 'pwa_reviewer', 'member') as allowed`;
    if (!user.allowed) throw new Error("Reviewer only");
    console.log("list / list all / show ID / contact ID / hold ID 版 / return ID 版 / approve ID 版 / quit");
    console.log(aiHelp);
    for (;;) {
      const args = (await input.question("審査 > ")).trim().split(/\s+/);
      const [command, id, version] = args;
      if (command === "ai" || command.startsWith("ai-")) {
        console.log(JSON.stringify(await aiCommand(db, args), null, 2));
        continue;
      }
      if (command === "quit") break;
      if (command === "list") {
        console.table(await db`
          select id, version, kind, name, status, reason, created_at from intake.applications
          where created_at > now() - interval '30 days' and (${id === "all"} or status in ('checking','received','held'))
          order by created_at`);
        continue;
      }
      if (!isCode(id)) continue;
      if (command === "show") {
        const rows = await db`
          select id, version, kind, url, name, description, category, created_at, status, reason
          from intake.applications where id = ${id} and created_at > now() - interval '30 days'`;
        if (!rows.length) continue;
        const history = await db`
          select version, at, actor, status, reason, diagnosis, verified_at
          from intake.history where application_id = ${id} order by version`;
        console.log(JSON.stringify({ ...rows[0], history }, null, 2));
        continue;
      }
      if (command === "contact") {
        const [entry] = await db`
          select email from intake.applications where id = ${id} and created_at > now() - interval '30 days'`;
        console.log(entry?.email ?? "連絡先なし");
        continue;
      }
      if (!(command === "hold" || command === "return" || command === "approve") || !/^\d+$/.test(version)) continue;
      if (command === "approve") {
        const answer = await input.question("提供元・紹介内容・実機動作・権限・通報を確認した場合は「確認済み」と入力してください > ");
        if (answer !== "確認済み") continue;
      }
      const result = await decide(db, id, Number(version), command);
      console.log(result ? stateLabels[result.status] + " " + (result.reason ? reasons[result.reason] : "") : "状態や版を再確認してください。");
    }
  } finally {
    input.close();
    await db.end();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("審査を実行できません。対話端末、審査権限、接続先、掲載状況、診断上限を確認してください。");
    process.exitCode = 1;
  });
}
