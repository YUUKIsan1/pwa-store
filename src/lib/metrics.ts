import { todayJst } from "./catalog-stats";

export const participationKey = "pwa-store:participation:v1";
export const windowDays = 28;
const dayMs = 86_400_000;
const anchor = Date.UTC(2026, 11, 28) / dayMs;

export function periodStart(day = todayJst()) {
  return anchor + Math.floor((day - anchor) / windowDays) * windowDays;
}

export function periodLabel(start: number) {
  const date = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10).replaceAll("-", "/");
  return date(start) + " 〜 " + date(start + windowDays - 1);
}

export type Mode = "browse" | "search" | "empty";
export const entryLabels = { new: "新着", feature: "用途別特集", category: "カテゴリ" } as const;
export type Entry = keyof typeof entryLabels;
export type Sample =
  | { type: "visit" }
  | { type: "view"; view: string; mode: Mode }
  | { type: "click" | "save"; view: string; mode: Mode; slug: string };
export type Message = { type: "join"; start: number } | { type: "delete"; key: string } | (Sample & { key: string; entry?: Entry });
