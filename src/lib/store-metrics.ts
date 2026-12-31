import { createHash, randomUUID } from "node:crypto";
import { apps } from "../data/apps";
import { isCode } from "./application";
import { connect } from "./intake-db";
import { listingStatus } from "./listing-status";
import { entryLabels, periodStart, windowDays, type Message } from "./metrics";
import { eligibleForEntry } from "./discovery";
import { CheckError } from "./network";
import { json, readJson } from "./post-json";

type Db = ReturnType<typeof connect>;
let pool: Db | undefined;

export function metricsEnabled() {
  return process.env.METRICS_PAUSED !== "1" && !!process.env.METRICS_DATABASE_URL && !!process.env.LISTINGS_DATABASE_URL;
}

export function discoveryMetricsEnabled() {
  return metricsEnabled() && process.env.METRICS_DISCOVERY === "1";
}

function database() {
  const url = process.env.METRICS_DATABASE_URL;
  if (!url) throw new Error();
  return pool ??= connect(url);
}

function valid(value: unknown): value is Message {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  let length = Object.keys(data).length;
  if (data.type === "join") return length === 2 && data.start === periodStart();
  if (!isCode(data.key)) return false;
  if (data.type === "delete") return length === 2;
  if ("entry" in data) {
    if (typeof data.entry !== "string" || !Object.hasOwn(entryLabels, data.entry)) return false;
    length--;
  }
  if (data.type === "visit") return length === 2;
  if (!isCode(data.view) || typeof data.mode !== "string" || !["browse", "search", "empty"].includes(data.mode)) return false;
  if (data.type === "view") return length === 4;
  return length === 5 && data.mode !== "empty" && (data.type === "click" || data.type === "save") &&
    apps.some(({ slug }) => data.slug === slug);
}

export async function handleMetrics(request: Request, open = database, status = listingStatus) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || !URL.canParse(origin) || !["http:", "https:"].includes(new URL(origin).protocol) ||
        new URL(origin).protocol !== new URL(request.url).protocol) return json({}, 403);
    const data = await readJson(request);
    if (!valid(data)) return json({}, 400);
    // Removal is independent of the catalog and must work during a listing outage.
    if (data.type !== "delete") {
      if (process.env.METRICS_PAUSED === "1") return json({}, 503);
      const state = await status();
      if (!state.guarded || state.unavailable) return json({}, 503);
      if ("slug" in data && state.paused.includes(data.slug)) return json({}, 400);
      if ("entry" in data && data.entry) {
        if (process.env.METRICS_DISCOVERY !== "1") return json({}, 503);
        if ("slug" in data && !eligibleForEntry(data.entry, data.slug, state.paused)) return json({}, 400);
      }
    }
    const key = data.type === "join" ? randomUUID() : data.key;
    const digest = createHash("sha256").update(key).digest("hex");
    const app = "slug" in data ? apps.find((entry) => entry.slug === data.slug) : null;
    const db = open();
    const [row] = "entry" in data && data.entry ? await db`
      select metrics.record_entry(${digest}, ${data.entry}, ${data.type},
        ${"view" in data ? data.view : null}, ${"mode" in data ? data.mode : null}) as status` : await db`
      select metrics.record(${digest}, ${data.type}, ${"view" in data ? data.view : null},
        ${"mode" in data ? data.mode : null}, ${app?.slug ?? null}, ${app?.url ?? null}) as status`;
    if (row.status !== 200) return json({}, row.status);
    return json(data.type === "join" ? { key } : {});
  } catch (error) {
    return json({}, error instanceof CheckError ? error.status : 503);
  }
}

type Result = { slug: string; target: string; browsers: number };

export function rankEligible(rows: Result[], paused: readonly string[]) {
  const eligible = apps.flatMap((app) => {
    if (paused.includes(app.slug)) return [];
    const found = rows.find((row) => row.slug === app.slug && row.target === app.url);
    return found && Number.isSafeInteger(found.browsers) && found.browsers >= 10
      ? [{ slug: app.slug, name: app.name, browsers: found.browsers }] : [];
  }).sort((a, b) => b.browsers - a.browsers || a.slug.localeCompare(b.slug));
  if (eligible.length < 3) return [];
  let rank = 0;
  return eligible.map((entry, i) => {
    if (!i || entry.browsers !== eligible[i - 1].browsers) rank = i + 1;
    return { ...entry, rank };
  }).filter((entry) => entry.rank <= 3);
}

export async function popularity(paused: readonly string[], open = database) {
  try {
    const db = open();
    const rows = await db<Result[]>`select slug, target, browsers from metrics.popular
      where start_day = date '1970-01-01' + ${periodStart() - windowDays}::int`;
    return rankEligible(rows, paused);
  } catch {
    return [];
  }
}
