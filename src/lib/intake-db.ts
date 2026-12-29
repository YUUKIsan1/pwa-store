import { createHmac } from "node:crypto";
import postgres from "postgres";
import { CheckError } from "./network";

export function connect(url: string) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  return postgres(url, {
    max: 1, prepare: false, fetch_types: false, idle_timeout: 10, connect_timeout: 4,
    ssl: local ? false : "verify-full",
    onnotice: () => {},
  });
}

let pool: postgres.Sql | undefined;
export function intakeDb() {
  const url = process.env.SUBMISSIONS_DATABASE_URL;
  if (!url) throw new CheckError(503, "現在、申請の受付と照会を停止しています。時間をおいてお試しください。");
  return pool ??= connect(url);
}

type Action = "check" | "submit" | "lookup";
const limits = {
  check: { perClient: 30, perDay: 300 },
  submit: { perClient: 5, perDay: 50 },
  lookup: { perClient: 30, perDay: 1000 },
};

export function clientKey(headers: Headers) {
  // Only trust the platform's overwritten IP header. Self-hosted requests share one bucket.
  const ip = process.env.VERCEL === "1" ? headers.get("x-vercel-forwarded-for") : null;
  return createHmac("sha256", process.env.SUBMISSIONS_DATABASE_URL ?? "local").update(ip ?? "shared").digest("hex");
}

const exhausted = () => new CheckError(429, "利用上限に達しました。時間をおいてから再度お試しください。");

function buckets(action: Action, key: string, now: number) {
  const { perClient, perDay } = limits[action];
  const expiry = (ms: number) => new Date((Math.floor(now / ms) + 1) * ms);
  return [
    { bucket: action + ":" + key, cap: perClient, expires: expiry(600_000) },
    { bucket: action, cap: perDay, expires: expiry(86_400_000) },
  ];
}

export async function consume(tx: postgres.TransactionSql, action: Action, key: string) {
  for (const { bucket, cap, expires } of buckets(action, key, Date.now())) {
    const rows = await tx`
      insert into intake.budgets as b (bucket, expires_at, used) values (${bucket}, ${expires}, 1)
      on conflict (expires_at, bucket) do update set used = b.used + 1 where b.used < ${cap}
      returning used`;
    if (!rows.length) throw exhausted();
  }
}

// Keep the existing checker usable before intake is provisioned. Never accept private data in memory.
const local = new Map<string, { count: number; until: number }>();
export async function checkBudget(headers: Headers) {
  if (!process.env.SUBMISSIONS_DATABASE_URL) {
    const now = Date.now();
    for (const { bucket, cap, expires } of buckets("check", "local", now)) {
      const prior = local.get(bucket);
      const count = prior && prior.until > now ? prior.count + 1 : 1;
      if (count > cap) throw exhausted();
      local.set(bucket, { count, until: expires.getTime() });
    }
    return;
  }
  try {
    await intakeDb().begin((tx) => consume(tx, "check", clientKey(headers)));
  } catch (error) {
    if (error instanceof CheckError && error.status === 429) throw error;
    throw new CheckError(503, "現在、診断を利用できません。時間をおいてお試しください。");
  }
}
