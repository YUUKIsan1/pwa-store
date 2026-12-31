import { cache } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { apps } from "../data/apps";
import { urlKey } from "./application";
import { connect } from "./intake-db";

type Db = ReturnType<typeof connect>;
let pool: Db | undefined;

function enabled() {
  return !!process.env.LISTINGS_DATABASE_URL || process.env.LISTINGS_REQUIRED === "1";
}

type Target = { slug: string; url: string };

// Decisions belong to a single slug. Their effect also follows the normalized URL.
export function indexPauses(rows: readonly Target[]) {
  const slugs = new Set<string>();
  const byUrl = new Map<string, string[]>();
  for (const row of rows) {
    slugs.add(row.slug);
    const key = urlKey(row.url);
    const matches = byUrl.get(key) ?? [];
    matches.push(row.slug);
    byUrl.set(key, matches);
  }
  return ({ slug, url }: Target) => {
    const direct = slugs.has(slug);
    const related = (byUrl.get(urlKey(url)) ?? []).filter((other) => other !== slug);
    return { direct, related, paused: direct || related.length > 0 };
  };
}

// Only the public projection is accessible to the reader. An outage must never re-enable a link.
export async function readPaused(db: Db): Promise<string[]> {
  const lookup = indexPauses(await db<Target[]>`select slug, url from listing.paused`);
  return apps.filter((app) => lookup(app).paused).map((app) => app.slug);
}

export async function guardedStatus(read: () => Promise<string[]>) {
  try {
    return { guarded: true, paused: await read(), unavailable: false };
  } catch {
    return { guarded: true, paused: apps.map((app) => app.slug), unavailable: true };
  }
}

export async function readListingStatus() {
  if (!enabled()) return { guarded: false, paused: [] as string[], unavailable: false };
  return guardedStatus(async () => {
    const url = process.env.LISTINGS_DATABASE_URL;
    if (!url) throw new Error();
    return readPaused(pool ??= connect(url));
  });
}

// Launches, badges, metrics and the sitemap always read their own current decisions.
export const listingStatus = cache(async () => {
  if (enabled()) await connection();
  return readListingStatus();
});

export const pausedHeader = "x-store-paused-slugs";

// Only the documents covered by proxy.ts share its read with the page and metadata.
export const pageListingStatus = cache(async () => {
  if (enabled()) {
    const value = (await headers()).get(pausedHeader);
    if (value) {
      const paused: string[] = value === "-" ? [] : value.split(",");
      return { guarded: true, paused, unavailable: false };
    }
  }
  return listingStatus();
});
