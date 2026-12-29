import { apps } from "../data/apps";
import { reportTarget } from "./submission";
export { reportTarget, urlLimit } from "./submission";

export const reportReasons = ["フィッシング", "マルウェア疑い", "リンク切れ", "過剰権限", "その他"];
export const detailsLimit = 500;

type ReportFields = { slug: string; url: string; reason: string; details: string };

const unsafeText = /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u;

export function reportDetails(details: string) {
  if (typeof details !== "string" || details.length > detailsLimit) return null;
  const text = details.replace(/\r\n?|[\u2028\u2029]/g, "\n").trim();
  if (!/[^\s\p{Default_Ignorable_Code_Point}]/u.test(text) || unsafeText.test(text.replace(/[\n\t]/g, "")))
    return null;
  return text;
}

export function reportIssueURL(fields: ReportFields) {
  if (!fields) return null;
  const { slug, url, reason, details } = fields;
  if (
    typeof slug !== "string" ||
    typeof url !== "string" ||
    Boolean(slug) === Boolean(url) ||
    !reportReasons.includes(reason)
  )
    return null;

  const app = apps.find((entry) => entry.slug === slug);
  const target = slug ? app?.url : reportTarget(url);
  const text = reportDetails(details);
  if (!target || !text) return null;

  // Keep all user text in indented code blocks, including lines containing Markdown fences.
  const literal = (value: string) =>
    value
      .split("\n")
      .map((line) => "    " + line)
      .join("\n");
  const name = app?.name ?? "指定URL";
  const issue = new URL("https://github.com/YUUKIsan1/pwa-store/issues/new");
  issue.searchParams.set("title", "【通報】" + name + "｜" + reason);
  issue.searchParams.set(
    "body",
    [
      "## 通報対象",
      literal(app ? name + "\n" + target : target),
      "## 通報理由",
      reason,
      "## 詳細",
      literal(text),
    ].join("\n\n"),
  );
  // Percent encoding can expand Japanese text and already-encoded paths significantly.
  return issue.href.length <= 7500 ? issue.href : null;
}
