// 運営の掲載判断を待つ候補。公開アプリからは読み込まず、検証と審査にだけ使う。
import type { Observation } from "../../src/data/app-details";
import type { VerifiedUsage } from "../../src/data/usage";

export const candidates = [
  {
    slug: "bentopdf",
    name: "BentoPDF",
    tagline: "PDFをまとめる・分ける",
    keywords: ["PDFを結合したい", "PDFを分割したい", "PDF結合", "PDF分割", "PDFをまとめたい", "ページを抜き出したい", "ベントPDF"],
    url: "https://www.bentopdf.com/",
    category: "PDF・書類",
    description: "複数のPDFを並べ替えて1つの書類にまとめたり、必要なページだけを取り出したりできます。",
    tags: ["PDF", "結合"],
    gettingStarted: "「PDFの結合」を選択",
  },
  {
    slug: "pdf24",
    name: "PDF24 Tools",
    tagline: "写真をPDFにまとめる",
    keywords: ["画像をPDFにしたい", "写真をPDFにしたい", "JPGをPDFに変換", "PNGからPDF", "画像からPDF", "PDF変換"],
    url: "https://tools.pdf24.org/ja/",
    category: "PDF・書類",
    description: "写真やスキャン画像を1つのPDFにできます。提供元の案内では画像をサーバーに送信して処理します。",
    tags: ["PDF", "画像変換"],
    gettingStarted: "「画像をPDFに変換」を選択",
  },
  {
    slug: "desmos",
    name: "Desmos",
    tagline: "関数電卓で式を計算",
    keywords: ["関数電卓", "計算したい", "平方根", "三角関数", "べき乗", "デスモス"],
    url: "https://www.desmos.com/scientific",
    category: "学習・練習",
    description: "分数や平方根、三角関数を含む式を入力して、計算結果を確かめられます。",
    tags: ["数学", "電卓"],
    gettingStarted: "数字の「9」を選択",
  },
] as const;

type Slug = (typeof candidates)[number]["slug"];
const mac = { device: "Mac（Codex内ブラウザ）", checkedOn: "2026-12-29" };

export const candidateUsage: Record<Slug, VerifiedUsage> = {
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
  desmos: {
    scope: "関数電卓での計算",
    source: "https://www.desmos.com/scientific",
    checkedOn: "2026-12-29",
    noLogin: true,
    free: true,
  },
};

export const candidateObservations: Record<Slug, Observation> = {
  bentopdf: {
    ...mac,
    action: "「PDFの結合」でファイル選択欄と並べ替えの案内を確認しました。結合処理は未確認です。",
  },
  pdf24: {
    ...mac,
    action: "画像の選択画面と、提供元のサーバーで処理する旨の案内を確認しました。画像は送信していません。",
  },
  desmos: {
    ...mac,
    action: "「9」と自乗のキーを順に押し、計算結果が81になることを確認しました。",
  },
};

export const candidateSteps: Record<Slug, string> = {
  bentopdf: "PDFを複数選び、順番を確認して結合",
  pdf24: "公開してもよい画像を選び、並び順を確認してPDFを作成",
  desmos: "自乗のキーを押して計算結果を確認",
};
