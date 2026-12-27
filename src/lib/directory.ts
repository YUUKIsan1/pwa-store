import checks from "@/data/checks.json";
import type { App } from "@/data/apps";
import { sameApp, score } from "./score";

export function lastCheck(app: App) {
  const { passed, ...record } = checks[app.slug];
  if (record.inputOrigin !== new URL(app.url).origin || !sameApp(record)) {
    throw new Error("掲載URLと診断対象が一致しません。公開前に再確認してください。");
  }
  return { ...score(passed), ...record };
}

export function checkedDate(time: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));
}
