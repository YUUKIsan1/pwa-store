import { cache } from "react";
import { connection } from "next/server";
import { apps } from "../data/apps";
import { urlKey } from "./application";
import { connect } from "./intake-db";

type Db = ReturnType<typeof connect>;
let pool: Db | undefined;

function enabled() {
  return !!process.env.LISTINGS_DATABASE_URL || process.env.LISTINGS_REQUIRED === "1";
}

// Only the public projection is accessible to the reader. An outage must never re-enable a link.
export async function readPaused(db: Db): Promise<string[]> {
  const rows = await db<{ slug: string; url: string }[]>`select slug, url from listing.paused`;
  const slugs = new Set(rows.map((row) => row.slug));
  const urls = new Set(rows.map((row) => urlKey(row.url)));
  return apps.filter((app) => slugs.has(app.slug) || urls.has(urlKey(app.url))).map((app) => app.slug);
}

export async function guardedStatus(read: () => Promise<string[]>) {
  try {
    return { guarded: true, paused: await read(), unavailable: false };
  } catch {
    return { guarded: true, paused: apps.map((app) => app.slug), unavailable: true };
  }
}

export const listingStatus = cache(async () => {
  if (!enabled()) return { guarded: false, paused: [] as string[], unavailable: false };
  // Request-scoped only, including the page metadata. Keep unconfigured builds independent of a DB.
  await connection();
  return guardedStatus(async () => {
    const url = process.env.LISTINGS_DATABASE_URL;
    if (!url) throw new Error();
    return readPaused(pool ??= connect(url));
  });
});
