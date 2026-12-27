export const apps = [
  {
    slug: "renote",
    name: "ReNote",
    url: "https://re-note-bate-frontend.vercel.app",
    category: "生産性・ノート",
    description: "メモやタスク、予定をプロジェクトごとにまとめて管理できます。",
  },
  {
    slug: "squoosh",
    name: "Squoosh",
    url: "https://squoosh.app",
    category: "画像編集",
    description: "元の画像と仕上がりを見比べながら、ブラウザで画像を圧縮・変換できます。",
  },
  {
    slug: "excalidraw",
    name: "Excalidraw",
    url: "https://excalidraw.com",
    category: "デザイン",
    description: "手描き風の図やアイデアを描いて共有できるオンラインホワイトボードです。",
  },
] as const;

export const categories = [...new Set(apps.map((app) => app.category))];
export type App = (typeof apps)[number];
