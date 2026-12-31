// 参加を選んだブラウザ内だけの集計。検索語、URL、アプリ名、識別子は受け取らない。
export const statsKey = "pwa-store:catalog-stats:v1";
const period = 28;

export function todayJst() {
  return Math.floor((Date.now() + 9 * 3_600_000) / 86_400_000);
}

export function emptyStats(day: number, guides = false) {
  return { start: day, last: 0, days: 0, searches: 0, empty: 0, views: 0, clicked: 0, clicks: 0,
    ...(guides ? { guideViews: 0, guideClicks: 0 } : {}) };
}
type Stats = ReturnType<typeof emptyStats>;

export function parseStats(raw: string | null, day: number): Stats | null {
  if (!raw || raw.length > 512) return null;
  try {
    const parsed = JSON.parse(raw);
    const stats = emptyStats(day, parsed.guideViews !== undefined && parsed.guideClicks !== undefined);
    for (const key of Object.keys(stats) as (keyof Stats)[]) {
      if (!Number.isSafeInteger(parsed[key]) || parsed[key] < 0) return null;
      stats[key] = parsed[key];
    }
    if (day < stats.start || day - stats.start >= period || stats.last > day ||
        stats.days > period || stats.empty > stats.searches || stats.clicked > stats.views ||
        stats.clicked > stats.clicks) return null;
    return stats;
  } catch {
    return null;
  }
}

export type Activity = {
  view?: boolean;
  search?: boolean;
  empty?: boolean;
  click?: boolean;
  firstClick?: boolean;
};

export function countActivity(stats: Stats, day: number, event: Activity) {
  const next = { ...stats };
  if (day !== stats.last) {
    next.last = day;
    next.days++;
  }
  if (event.view) next.views++;
  if (event.search) {
    next.searches++;
    if (event.empty) next.empty++;
  }
  if (event.click) {
    next.clicks++;
    if (event.firstClick) next.clicked++;
  }
  return next;
}

export function rate(part: number, total: number) {
  return total ? `${Math.round(1000 * part / total) / 10}%（${part} / ${total}）` : "未計測";
}
