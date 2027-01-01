import { apps, categories, type App } from "../data/apps";
import type { Entry } from "./metrics";

// Dates of first publication and last editorial change on main (JST).
// A new diagnostic, a pause or a restoration never resets either date.
export const publication = {
  renote: ["2026-12-27", "2026-12-29"],
  squoosh: ["2026-12-27", "2026-12-29"],
  excalidraw: ["2026-12-27", "2026-12-29"],
  devdocs: ["2026-12-27", "2026-12-29"],
  photopea: ["2026-12-27", "2026-12-29"],
  drawio: ["2026-12-27", "2026-12-29"],
  monkeytype: ["2026-12-27", "2026-12-29"],
  svgomg: ["2026-12-27", "2026-12-29"],
  geogebra: ["2026-12-27", "2026-12-29"],
  tldraw: ["2026-12-27", "2026-12-29"],
  carbon: ["2026-12-31", "2026-12-31"],
  jspaint: ["2026-12-31", "2026-12-31"],
  "mini-qr": ["2027-01-01", "2027-01-01"],
  livecodes: ["2027-01-01", "2027-01-01"],
  webstatus: ["2027-01-01", "2027-01-01"],
  pomofocus: ["2027-01-01", "2027-01-01"],
  stackedit: ["2027-01-01", "2027-01-01"],
  regex101: ["2027-01-01", "2027-01-01"],
  osm: ["2027-01-01", "2027-01-01"],
  lichess: ["2027-01-01", "2027-01-01"],
} satisfies Record<App["slug"], [string, string]>;

export const categoryPaths = {
  "生産性・ノート": "productivity",
  "画像編集": "images",
  "デザイン": "design",
  "開発": "development",
  "学習・練習": "learning",
  "地図・移動": "maps",
} satisfies Record<App["category"], string>;

type Reasons = Partial<Record<App["slug"], string>>;
export type Collection = {
  path: string;
  title: string;
  description: string;
  entry: Entry;
  reasons?: Reasons;
  category?: App["category"];
};

export const newest: Collection = {
  path: "new", title: "新着アプリ", entry: "new",
  description: "ストアに初めて掲載した日が新しい順に、最大12件を紹介します。",
};

export const features: Collection[] = [
  {
    path: "feature/images", title: "写真を投稿する前に", entry: "feature",
    description: "写真にひと手間加えたいときに。文字入れ、向きの調整、容量の削減から、必要な作業で選べます。",
    reasons: {
      photopea: "写真に文字を重ねて、告知用のバナーに仕上げたいときに。",
      jspaint: "横向きになった画像を回転したり、鉛筆で印を付けたりできます。",
      squoosh: "投稿前に画質を見比べながら、ファイルサイズを小さくできます。",
    },
  },
  {
    path: "feature/ideas", title: "アイデアを図にする", entry: "feature",
    description: "思いつきを集めるところから、人に説明できる図に仕上げるところまで。考えを整理する段階に合わせて選びました。",
    reasons: {
      tldraw: "思いついた言葉を付箋にして、近いものを並べ替えられます。",
      excalidraw: "手描き風の図形と矢印で、考えを素早くスケッチできます。",
      drawio: "手順や分岐を正確に伝えたいときは、フローチャートに。",
    },
  },
  {
    path: "feature/articles", title: "技術記事を書く", entry: "feature",
    description: "調べものから図版の準備まで、技術記事を公開する前に役立つツールを集めました。",
    reasons: {
      devdocs: "記事で使う関数の仕様を、複数のドキュメントから検索できます。",
      carbon: "コードの配色と余白を整えて、説明に添える画像を作れます。",
      svgomg: "記事に載せるSVGの見た目を確認しながら、容量を削れます。",
    },
  },
];

export const categoryPages: Collection[] = categories.map(category => ({
  path: "category/" + categoryPaths[category], title: category, entry: "category",
  category, description: category + "のアプリを、用途や利用条件から選べます。",
}));

export const collections = [newest, ...features, ...categoryPages];

export function selectApps<T extends { app: Pick<App, "slug" | "category"> }>(page: Collection, published: T[]): T[] {
  if (page.entry === "new") {
    return [...published].sort((a, b) => publication[b.app.slug][0].localeCompare(publication[a.app.slug][0])
      || a.app.slug.localeCompare(b.app.slug)).slice(0, 12);
  }
  if (page.entry === "category") return published.filter(({ app }) => app.category === page.category);
  const bySlug = new Map<string, T>(published.map(item => [item.app.slug, item]));
  return Object.keys(page.reasons ?? {}).flatMap(slug => bySlug.get(slug) ?? []);
}

export function eligibleForEntry(entry: Entry, slug: string, paused: string[]) {
  const published = apps.filter(app => !paused.includes(app.slug)).map(app => ({ app }));
  return collections.some(page => page.entry === entry && selectApps(page, published).some(item => item.app.slug === slug));
}
