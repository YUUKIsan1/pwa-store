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
    slug: "pomofocus",
    name: "Pomofocus",
    tagline: "集中と休憩を切り替える",
    keywords: ["集中タイマー", "ポモドーロタイマー", "集中したい", "時間管理", "仕事に集中したい", "勉強タイマー", "ポモフォーカス"],
    url: "https://pomofocus.io/",
    category: "生産性・ノート",
    description: "25分の作業と5分の休憩を切り替えて、仕事や勉強の時間に区切りをつけられます。",
    tags: ["ポモドーロ", "タイマー"],
    gettingStarted: "「Pomodoro」を選び「START」で開始",
  },
  {
    slug: "stackedit",
    name: "StackEdit",
    tagline: "Markdownで下書き",
    keywords: ["Markdownを書きたい", "マークダウンで書きたい", "議事録を書きたい", "仕事の文書", "下書き", "スタックエディット"],
    url: "https://stackedit.io/app",
    category: "生産性・ノート",
    description: "見出しや箇条書きの仕上がりを見ながら、議事録や記事の下書きを整えられます。",
    tags: ["Markdown", "文書作成"],
    gettingStarted: "左上のファイル一覧を開く",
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
  {
    slug: "regex101",
    name: "regex101",
    tagline: "正規表現を試す",
    keywords: ["正規表現を試したい", "正規表現をテストしたい", "文字列を抽出したい", "正規表現チェッカー", "regexp"],
    url: "https://regex101.com/",
    category: "開発",
    description: "テスト用の文章でパターンに一致した箇所を確認し、式を構成する記号の意味を調べられます。",
    tags: ["正規表現", "文字列"],
    gettingStarted: "「Regular Expression」に「[0-9]+」を入力",
  },
  {
    slug: "osm",
    name: "OpenStreetMap",
    tagline: "地図を見比べる",
    keywords: ["地図を見たい", "場所を調べたい", "交通マップ", "旅行", "オープンストリートマップ", "OSM"],
    url: "https://www.openstreetmap.org/",
    category: "地図・移動",
    description: "行きたい場所を地図で探し、道路や交通の情報をレイヤーで切り替えて見られます。",
    tags: ["地図", "交通"],
    gettingStarted: "調べたい場所を地図で表示",
  },
  {
    slug: "lichess",
    name: "Lichess",
    tagline: "チェスの駒の動きを学ぶ",
    keywords: ["チェスを学びたい", "チェスのルール", "チェスを練習したい", "リチェス", "初心者"],
    url: "https://lichess.org/",
    category: "学習・練習",
    description: "駒を動かす練習問題を通して、ルークやビショップの進み方を覚えられます。",
    tags: ["チェス", "入門"],
    gettingStarted: "「学ぶ」でルークを選択",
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

export const candidateObservations: Record<Slug, Observation> = {
  bentopdf: {
    ...mac,
    action: "「PDFの結合」でファイル選択欄と並べ替えの案内を確認しました。結合処理は未確認です。",
  },
  pdf24: {
    ...mac,
    action: "画像の選択画面と、提供元のサーバーで処理する旨の案内を確認しました。画像は送信していません。",
  },
  pomofocus: {
    ...mac,
    action: "5分の休憩に切り替えた後、25分のタイマーを開始して一時停止しました。",
  },
  stackedit: {
    ...mac,
    action: "サンプル文書でMarkdownの見出しとプレビューを見比べ、ファイル一覧から新規作成の入口を確認しました。",
  },
  desmos: {
    ...mac,
    action: "「9」と自乗のキーを順に押し、計算結果が81になることを確認しました。",
  },
  regex101: {
    ...mac,
    action: "テスト用の文字列「item 15」のうち「15」だけが式に一致することを確認しました。",
  },
  osm: {
    ...mac,
    action: "地図のレイヤー一覧で「標準」と「交通マップ」の選択肢を確認しました。",
  },
  lichess: {
    ...mac,
    action: "「学ぶ」からルークの最初の問題を開き、星印まで駒を動かす説明を確認しました。",
  },
};

export const candidateSteps: Record<Slug, string> = {
  bentopdf: "PDFを複数選び、順番を確認して結合",
  pdf24: "公開してもよい画像を選び、並び順を確認してPDFを作成",
  pomofocus: "一区切りついたら「Short Break」で休憩",
  stackedit: "「New file」で文書を作り「# 見出し」と入力",
  desmos: "自乗のキーを押して計算結果を確認",
  regex101: "「Test String」に「item 15」と入力して一致箇所を確認",
  osm: "「レイヤー」で標準と交通マップを切り替え",
  lichess: "盤面の星を目指して駒を動かす",
};
