import checks from "@/data/checks.json";
import type { App } from "@/data/apps";
import { score } from "./score";

export function lastCheck(app: App) {
  const { passed, checkedAt } = checks[app.slug];
  return { ...score(passed), checkedAt };
}

export function checkedDate(time: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));
}
