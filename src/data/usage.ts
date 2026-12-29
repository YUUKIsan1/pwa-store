import type { App } from "./apps";

type VerifiedUsage = {
  scope: string;
  source: string;
  checkedOn: string;
  noLogin?: true;
  free?: true;
};

// 確認した操作に限り登録する。未確認の項目は省略し、紹介文や診断スコアから推定しない。
export const verifiedUsage: Partial<Record<App["slug"], VerifiedUsage>> = {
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
};

export function usageLabels(slug: App["slug"]) {
  const usage = verifiedUsage[slug];
  return [usage?.noLogin && "ログイン不要", usage?.free && "無料"].filter(Boolean).join("・");
}
