import ipaddr from "ipaddr.js";
import { apps } from "../data/apps";
import { publicUrl } from "./submission";

export const reportReasons = ["フィッシング", "マルウェア疑い", "リンク切れ", "過剰権限", "その他"];
export const urlLimit = 512;
export const detailsLimit = 500;

type ReportFields = { slug: string; url: string; reason: string; details: string };

const unsafeText = /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u;

// The browser never requests this URL. Exclude private literals and common local names
// before putting any address in a public issue.
export function reportTarget(input: string) {
  if (
    typeof input !== "string" ||
    input.length > urlLimit ||
    /[\s\\#]|%(?![\da-f]{2})|^https?:\/\/\//iu.test(input) ||
    unsafeText.test(input)
  )
    return null;
  const target = publicUrl(input);
  if (!target) return null;
  const host = new URL(target).hostname.replace(/^\[|\]$|\.$/g, "");
  if (ipaddr.isValid(host)) {
    const ip = ipaddr.parse(host);
    if (ip.range() !== "unicast" || (ip.kind() === "ipv6" && (ip.toByteArray()[0] & 0xe0) !== 0x20))
      return null;
  } else if (
    host.length > 253 ||
    !host.includes(".") ||
    host.split(".").some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)) ||
    /(^|\.)(localhost|local|internal|home\.arpa)$/i.test(host)
  ) {
    return null;
  }
  return target;
}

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
