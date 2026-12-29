import checks from "@/data/checks.json";
import { apps, type App } from "@/data/apps";
import { verifiedUsage } from "@/data/usage";
import { reportFromRecord, sameApp } from "./score";

export function lastCheck(app: App) {
  const record = checks[app.slug];
  if (record.inputOrigin !== new URL(app.url).origin || !sameApp(record)) {
    throw new Error("掲載URLと診断対象が一致しません。公開前に再確認してください。");
  }
  return reportFromRecord(record);
}

const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function checkedDate(time: string) {
  return dateFormat.format(new Date(time));
}

export const pageSize = 12;

export type DirectoryFilters = {
  category?: string;
  term?: string;
  rank?: "all" | "A";
  order?: "recommended" | "score";
  noLogin?: boolean;
  free?: boolean;
  saved?: ReadonlySet<string>;
};

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase();
}

// 利用条件は本文の部分一致から切り離し、絞り込みと同じ確認記録を使う。
function parseQuery(term: string) {
  const normalized = normalize(term);
  const withoutLogin = normalized.replace(
    /(?:ログイン|(?:会員)?登録|アカウント(?:登録|作成)?)\s*(?:不要|なし)[での]?/g, " ",
  );
  const text = withoutLogin.replace(/(?:基本(?:機能[がは]?)?)?無料[での]?/g, " ");
  return {
    words: text.split(/\s+/).filter(Boolean),
    noLogin: withoutLogin !== normalized,
    free: text !== withoutLogin,
  };
}

// 診断の展開と検索対象の正規化は入力のたびに繰り返さない。
export function buildSearchIndex(source: readonly App[]) {
  return source.map((app) => {
    const { score, rank, checkedAt } = lastCheck(app);
    const text = normalize([
      app.name,
      app.tagline,
      app.description,
      app.category,
      app.url,
      app.gettingStarted,
      ...app.tags.map((tag) => `#${tag}`),
      ...app.keywords,
    ].join(" "));
    return { app: { ...app, score, rank, checkedAt }, text };
  });
}

const searchIndex = buildSearchIndex(apps);

export function publishedIndex(paused: readonly string[]) {
  if (!paused.length) return searchIndex;
  const hidden = new Set(paused);
  return searchIndex.filter(({ app }) => !hidden.has(app.slug));
}

export function filterApps({
  category = "すべて",
  term = "",
  rank = "all",
  order = "recommended",
  noLogin,
  free,
  saved,
}: DirectoryFilters = {}, index = searchIndex) {
  const query = parseQuery(term);
  const results = index
    .filter(({ app, text }) => {
      if (rank !== "all" && rank !== app.rank) return false;
      if (saved && !saved.has(app.slug)) return false;
      if (category !== "すべて" && category !== app.category) return false;
      const usage = verifiedUsage[app.slug];
      if ((noLogin || query.noLogin) && !usage?.noLogin) return false;
      if ((free || query.free) && !usage?.free) return false;
      return query.words.every((word) => text.includes(word));
    })
    .map(({ app }) => app);
  if (order === "score") results.sort((a, b) => b.score - a.score);
  return results;
}
