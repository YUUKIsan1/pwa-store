import { apps, categories } from "../data/apps";
import { reportTarget, urlLimit } from "./submission";

export const options = [...categories, "ツール", "学習", "エンタメ", "その他"];
export type Application = {
  kind: "recommend" | "change";
  url: string;
  name: string;
  category: string;
  description: string;
  email: string;
};
export const stateLabels = {
  checking: "再診断中", received: "受付済み", held: "保留", returned: "差し戻し", approved: "承認済み",
};
export const reasons = {
  unavailable: "再診断できませんでした。公開URLを確認し、時間をおいて再試行してください。",
  mismatch: "申請先と診断先が一致しません。転送先を確認し、正しいURLで再診断してください。",
  insecure: "HTTPSでの取得を確認できませんでした。",
  ownership: "提供元の所有確認が必要です。下記のDNSレコードを設定してください。",
  manual: "運営が動作や掲載内容を追加で確認しています。",
  revise: "URLや紹介文を見直し、実際の機能に合わせて再申請してください。",
};
export type Reason = keyof typeof reasons;
export type Receipt = {
  status: keyof typeof stateLabels;
  reason: Reason | null;
  proof?: { host: string; value: string };
};

export const isCode = (input: unknown): input is string =>
  typeof input === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input);

export function urlKey(input: string) {
  const url = new URL(input);
  return url.hostname.toLowerCase().replace(/\.$/, "") + url.pathname.replace(/\/$/, "");
}

export function listingError(kind: Application["kind"], url: string) {
  const listed = apps.some((app) => urlKey(app.url) === urlKey(url));
  if (kind === "recommend" && listed) return "このアプリは掲載済みです。提供元の方は「掲載情報の変更」を選択してください。";
  if (kind === "change" && !listed) return "変更には掲載中のアプリと同じURLを指定してください。";
}

// Only explicitly allowed fields reach the private inbox. Scores, roles and decisions are server-owned.
export function parseApplication(value: unknown): Application | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = ["kind", "url", "name", "category", "description", "email"];
  const data = value as Record<string, string>;
  if (Object.keys(data).length !== keys.length || keys.some((key) => typeof data[key] !== "string")) return null;
  const { kind, category } = data;
  const url = reportTarget(data.url.trim());
  const name = data.name.trim();
  const description = data.description.replace(/\r\n?/g, "\n").trim();
  const email = data.email.trim();
  if (
    (kind !== "recommend" && kind !== "change") || !options.includes(category) ||
    !url || url.length > urlLimit || !name || name.length > 60 || !description || description.length > 300 ||
    /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name + description.replaceAll("\n", "") + email) ||
    email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  ) return null;
  return { kind, url, name, category, description, email };
}

export function ownershipProof(url: string, id: string) {
  return { host: "_pwa-store." + new URL(url).hostname.replace(/\.$/, ""), value: "pwa-store-verification=" + id };
}
