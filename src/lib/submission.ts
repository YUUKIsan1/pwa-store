import ipaddr from "ipaddr.js";
import { sameApp, type Report } from "./score";

export const urlLimit = 512;
const unsafeText = /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u;

export function publicUrl(value: string) {
  const input = value.trim().split("#", 1)[0];
  if (!/^https?:\/\//i.test(input) || input.includes("?") || !URL.canParse(input)) return null;
  const url = new URL(input);
  if (url.username || url.password || url.port) return null;
  return url.href;
}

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

export function matchesReport(input: string, report: Report) {
  const url = publicUrl(input);
  return !!url && new URL(url).origin === report.inputOrigin && sameApp(report);
}
