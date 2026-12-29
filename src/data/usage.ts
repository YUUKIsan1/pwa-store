import type { App } from "./apps";

type VerifiedUsage = {
  scope: string;
  source: string;
  checkedOn: string;
  noLogin?: boolean;
  free?: true;
};

// 確認した操作に限り登録する。未確認の項目は省略し、紹介文や診断スコアから推定しない。
export const verifiedUsage: Partial<Record<App["slug"], VerifiedUsage>> = {
  renote: {
    scope: "自分の作業盤の利用",
    source: "https://re-note-bate-frontend.vercel.app/login?next=%2Fdashboard",
    checkedOn: "2026-12-29",
    noLogin: false,
  },
  squoosh: {
    scope: "画像の圧縮",
    source: "https://squoosh.app/", // 公式サンプルの圧縮結果と保存リンクを確認
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  excalidraw: {
    scope: "ホワイトボードでの描画",
    source: "https://plus.excalidraw.com/how-to-start",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  photopea: {
    scope: "画像の基本編集",
    source: "https://www.photopea.com/schools/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  drawio: {
    scope: "端末に保存する図の編集",
    source: "https://www.drawio.com/docs/manual/collaboration/share-to-edit-diagram/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  devdocs: {
    scope: "APIの検索",
    source: "https://devdocs.io/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  monkeytype: {
    scope: "英単語の入力練習",
    source: "https://monkeytype.com/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  svgomg: {
    scope: "デモ画像の最適化",
    source: "https://jakearchibald.github.io/svgomg/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  geogebra: {
    scope: "数式のグラフ表示",
    source: "https://www.geogebra.org/calculator",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  bentopdf: {
    scope: "PDFの結合",
    source: "https://www.bentopdf.com/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  pdf24: {
    scope: "画像のPDF化（サーバー処理）",
    source: "https://tools.pdf24.org/ja/images-to-pdf",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  jspaint: {
    scope: "描画ツールと回転設定の利用",
    source: "https://jspaint.app/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  pomofocus: {
    scope: "作業と休憩のタイマー",
    source: "https://pomofocus.io/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  stackedit: {
    scope: "サンプル文書のプレビュー",
    source: "https://stackedit.io/app",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  desmos: {
    scope: "関数電卓での計算",
    source: "https://www.desmos.com/scientific",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  carbon: {
    scope: "コードのプレビュー",
    source: "https://carbon.now.sh/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  regex101: {
    scope: "正規表現のテスト",
    source: "https://regex101.com/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  osm: {
    scope: "地図の閲覧",
    source: "https://www.openstreetmap.org/",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
  lichess: {
    scope: "チェスの入門問題",
    source: "https://lichess.org/learn",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
};

export function usageLabels(slug: App["slug"]) {
  const usage = verifiedUsage[slug];
  const login = usage?.noLogin === undefined ? "" : usage.noLogin ? "ログイン不要" : "ログインが必要";
  return [login, usage?.free && "無料"].filter(Boolean).join("・");
}
