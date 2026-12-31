import { logins, type Purpose, validateEndpoint } from "../db/neon/endpoint";
import type postgres from "postgres";
import { connect } from "../src/lib/intake-db";

const connections = {
  intake: ["SUBMISSIONS_DATABASE_URL", "pwa_intake", "intake"],
  reader: ["LISTINGS_DATABASE_URL", "pwa_listing_reader", "listing"],
  monitor: ["LISTINGS_MONITOR_URL", "pwa_listing_monitor", "listing"],
  metrics: ["METRICS_DATABASE_URL", "pwa_metrics", "metrics"],
  reviewer: ["REVIEW_DATABASE_URL", "pwa_reviewer", "intake"],
  maintenance: ["MAINTENANCE_DATABASE_URL", null, "intake"],
  operator: ["LISTINGS_OPERATOR_URL", "pwa_listing_operator", "listing"],
} as const;

export async function checkLogin(db: postgres.Sql, purpose: Purpose, user: string) {
  const row = await checkRole(db, purpose);
  if (user !== logins[purpose] || row.login !== user || row.db_name !== "neondb") throw new Error();
}

export async function checkRole(db: postgres.Sql, purpose: Purpose) {
  const [, role, schema] = connections[purpose];
  const [row] = await db`
    select current_user as login, session_user as actor, current_database() as db_name,
      case when ${role}::name is null then
        has_function_privilege(current_user, 'intake.run_maintenance()', 'execute')
      else pg_has_role(current_user, ${role}::name, 'usage') end as member,
      has_schema_privilege(current_user, ${schema}::name, 'usage') as allowed,
      exists (select from pg_roles where rolname <> current_user and rolname is distinct from ${role}::name
        and pg_has_role(current_user, oid, 'member')) as extra,
      rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls as elevated
    from pg_roles where rolname=current_user`;
  if (!row || row.actor !== row.login ||
      !row.member || !row.allowed || row.extra || row.elevated) throw new Error();
  return row;
}

async function main() {
  const [target, ref, ...extra] = process.argv.slice(2);
  if (extra.length || !["web", "metrics", "monitor", "reviewer", "operator", "maintenance"].includes(target)) throw new Error();
  if (target === "web" && process.env.LISTINGS_REQUIRED !== "1") throw new Error();
  const purposes: Purpose[] = target === "web" ? ["intake", "reader"] : [target as Purpose];
  const planned = purposes.map((purpose) => {
    const url = process.env[connections[purpose][0]] ?? "";
    return { purpose, url, user: validateEndpoint(url, ref, purpose) };
  });
  for (const { purpose, url, user } of planned) {
    const db = connect(url);
    try {
      await checkLogin(db, purpose, user);
      console.log(connections[purpose][0] + " の接続先・ロールを確認しました。");
    } finally {
      await db.end({ timeout: 1 });
    }
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("接続確認に失敗しました。用途、接続先ホスト、環境変数、TLS、DB権限を確認してください。");
    process.exitCode = 1;
  });
}
