import checks from "@/data/checks.json";
import { apps, type App } from "@/data/apps";
import { reportFromRecord, sameApp } from "./score";

export function lastCheck(app: App) {
  const record = checks[app.slug];
  if (record.inputOrigin !== new URL(app.url).origin || !sameApp(record)) {
    throw new Error("掲載URLと診断対象が一致しません。公開前に再確認してください。");
  }
  return reportFromRecord(record);
}

export function checkedDate(time: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));
}

export type DirectoryFilters = {
  category?: string;
  term?: string;
  rank?: "all" | "A";
  order?: "recommended" | "score";
  saved?: ReadonlySet<string>;
};

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase();
}

export function filterApps({
  category = "すべて",
  term = "",
  rank = "all",
  order = "recommended",
  saved,
}: DirectoryFilters = {}) {
  const words = normalize(term).trim().split(/\s+/).filter(Boolean);
  const results = apps
    .filter((app) => {
      if (saved && !saved.has(app.slug)) return false;
      if (category !== "すべて" && category !== app.category) return false;
      if (!words.length) return true;
      const tags = app.tags.map((tag) => `#${tag}`);
      const text = normalize(
        [
          app.name,
          app.tagline,
          app.description,
          app.category,
          app.url,
          app.gettingStarted,
          ...tags,
          ...("keywords" in app ? app.keywords : []),
        ].join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .map((app) => {
      const { score, rank, checkedAt } = lastCheck(app);
      return { ...app, score, rank, checkedAt };
    })
    .filter((app) => rank === "all" || rank === app.rank);
  if (order === "score") results.sort((a, b) => b.score - a.score);
  return results;
}
