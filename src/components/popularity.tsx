import Link from "next/link";
import Image from "next/image";
import { ChevronRight, TrendingUp } from "lucide-react";
import { periodLabel, periodStart, windowDays } from "@/lib/metrics";
import type { rankEligible } from "@/lib/store-metrics";

export function Popularity({ entries, enabled }: {
  entries: ReturnType<typeof rankEligible>; enabled: boolean;
}) {
  if (!entries.length) {
    return (
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 border-t border-line pt-2 text-xs leading-5 text-muted sm:text-sm">
        <p>おすすめは運営が選定しています。{enabled && "集計条件を満たすまで順位は表示しません。"}</p>
        <Link href="/policy#participation" className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand">
          {enabled ? "全体集計に協力する" : "利用状況の集計について"} <ChevronRight size={15} aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <section aria-labelledby="popular" className="mt-8 border-t border-line pt-6">
      <h2 id="popular" className="flex items-center gap-2 text-lg font-bold sm:text-[21px]">
        <TrendingUp className="text-brand" size={22} aria-hidden />人気ランキング
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        {periodLabel(periodStart() - windowDays)}（日本時間）<br />
        「すべて」で「試す」を押した参加ブラウザ数の上位3位です。同じアプリは1ブラウザ1回まで。起動やインストールは未計測です。
      </p>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {entries.map(({ slug, name, rank, browsers }) => (
          <li key={slug}>
            <Link href={"/apps/" + slug} prefetch={false}
              className="flex items-center gap-3 rounded-2xl border border-line p-4 hover:border-brand">
              <span className="font-bold tabular-nums text-brand">{rank}位</span>
              <Image alt="" src={`/apps/${slug}.png`} unoptimized width={42} height={42} className="rounded-xl" />
              <span className="min-w-0 flex-1">
                <strong className="block wrap-anywhere">{name}</strong>
                <span className="text-xs text-muted">{browsers.toLocaleString("ja-JP")}ブラウザ</span>
              </span>
              <ChevronRight size={17} className="text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
      <Link href="/policy#participation" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand">
        順位の決め方と集計への参加 <ChevronRight size={16} aria-hidden />
      </Link>
    </section>
  );
}
