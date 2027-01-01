import type { App } from "./apps";

export type Screen = {
  source: string;
  alt: string;
  demo?: boolean;
};

export type Observation = {
  device: string;
  checkedOn: string;
  action: string;
  screen?: Screen;
};

// 端末で試した範囲だけを記録する。週次のURL診断や公式の案内とは独立。
const mac = { device: "Mac（Codex内ブラウザ）", checkedOn: "2026-12-29" };

export const observations: Partial<Record<App["slug"], Observation>> = {
  renote: {
    ...mac,
    action: "公開デモと利用開始時のログイン画面を確認しました。ログイン後の操作は未確認です。",
    screen: {
      source: "https://re-note-bate-frontend.vercel.app/",
      alt: "進行中のプロジェクト、今日のタスク、最近のメモが並ぶ作業盤",
      demo: true,
    },
  },
  squoosh: {
    ...mac,
    action: "サンプル写真を圧縮し、元の画像と比較して保存リンクを確認しました。",
    screen: {
      source: "https://squoosh.app/",
      alt: "レッサーパンダの写真を左右で比較し、圧縮後の容量を確認する画面",
    },
  },
  excalidraw: {
    ...mac,
    action: "Mermaidのテキストから日本語のフローチャートを作成しました。",
    screen: {
      source: "https://excalidraw.com/",
      alt: "「アプリを探す」から始まる手描き風のフローチャート",
    },
  },
  devdocs: {
    ...mac,
    action: "「querySelector」を入力し、該当するAPIの候補を表示しました。",
    screen: {
      source: "https://devdocs.io/help#shortcuts",
      alt: "querySelectorの検索候補とキーボードショートカットの一覧",
    },
  },
  drawio: {
    ...mac,
    action: "図の新規作成を選び、フローチャートのテンプレートを表示しました。",
    screen: {
      source: "https://app.diagrams.net/",
      alt: "フローチャートのひな形を選べるテンプレート一覧",
    },
  },
  monkeytype: {
    ...mac,
    action: "英単語を入力し、タイマーの開始と入力箇所の変化を確認しました。",
    screen: {
      source: "https://monkeytype.com/",
      alt: "英単語の入力中に残り時間と入力済みの文字を示す練習画面",
    },
  },
  svgomg: {
    ...mac,
    action: "デモのSVGを開き、最適化後のプレビューと容量を確認しました。",
    screen: {
      source: "https://jakearchibald.github.io/svgomg/",
      alt: "赤い車のSVGのプレビューと最適化の設定、変更前後の容量",
    },
  },
  geogebra: {
    ...mac,
    action: "「x²」を入力して、放物線を描画しました。",
  },
  carbon: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2026-12-31",
    action: "サンプルの配色をSetiからMonokaiに切り替え、書き出しメニューでPNGを確認しました。画像の保存や共有はしていません。",
  },
  jspaint: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2026-12-31",
    action: "白いキャンバスを塗りつぶし、「編集」から「元に戻す」で白に戻しました。",
  },
  "mini-qr": {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "「PWA Store Demo」と入力し、QRコードと画像形式の選択肢を確認しました。読み取りや保存は試していません。",
  },
  livecodes: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "空のプロジェクトのHTML欄に「PWA Store」と入力し、プレビューに表示されることを確認しました。",
  },
  webstatus: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "「grid」で検索し、Grid や Subgrid がブラウザ別の対応表に表示されることを確認しました。",
  },
  pomofocus: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "25分のタイマーを開始し、一時停止しました。",
  },
  stackedit: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "Welcome file の見出しと新規作成の入口を確認しました。同期や公開は試していません。",
  },
  regex101: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2026-12-31",
    action: "式「cat」と例文「one cat」で1件の一致を確認しました。公開保存はしていません。",
  },
  osm: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "地図を拡大し、レイヤー一覧で「標準」の選択を確認しました。位置情報は提供していません。",
  },
  lichess: {
    device: "Mac（Codex内ブラウザ）",
    checkedOn: "2027-01-01",
    action: "ルークを星の位置まで動かし、星3つの評価と次の問題の表示を確認しました。",
  },
};

export const nextStep: Record<App["slug"], string> = {
  renote: "プロジェクトに最初のタスクを追加",
  squoosh: "境界線を動かして画質を見比べ、保存",
  excalidraw: "図形を矢印でつないで流れを表現",
  devdocs: "候補から調べたい項目を選択",
  photopea: "文字ツールを選び、写真の上をクリックして入力",
  drawio: "新しい図を作成し、ひな形を選択",
  monkeytype: "制限時間内に次の単語へ進む",
  svgomg: "設定を切り替えて仕上がりと容量を比較",
  geogebra: "「y = 2x²」に変えてグラフの形を比較",
  tldraw: "付箋にアイデアを書き、近いものをひとまとめに",
  carbon: "「Export」のメニューで画像形式を選択",
  jspaint: "虫眼鏡で拡大して、鉛筆でマスを塗る",
  "mini-qr": "プレビューでQRコードを確認",
  livecodes: "HTML欄に「Hello」と書いてプレビューを確認",
  webstatus: "「Grid」の行でブラウザごとの対応状況を比較",
  pomofocus: "一区切りついたら「Short Break」で休憩",
  stackedit: "「New file」で文書を作り「# 見出し」と入力",
  regex101: "「Test String」に「item 15」と入力して一致箇所を確認",
  osm: "「レイヤー」で標準と交通マップを切り替え",
  lichess: "盤面の星を目指して駒を動かす",
};
