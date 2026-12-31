import Link from "next/link";
import { ArrowUpRight, ChevronRight, CodeXml, Image as Photo, Shapes, Sparkles } from "lucide-react";
import { categoryPages, features, newest, selectApps } from "@/lib/discovery";
import { publishedIndex } from "@/lib/directory";

const art = [
  { Icon: Photo, color: "bg-[#fff1e6] text-[#9c4412]" },
  { Icon: Shapes, color: "bg-[#efedff] text-[#5341b0]" },
  { Icon: CodeXml, color: "bg-[#dff6f1] text-[#066856]" },
];

export function Discovery({ paused }: { paused: string[] }) {
  const published = publishedIndex(paused);
  if (!published.length) return null;
  return (
    <nav aria-label="アプリを見つける" className="mt-7 sm:mt-10">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-lg font-bold tracking-tight sm:text-[21px]">用途別の特集</h2>
        <Link href={"/discover/" + newest.path} prefetch={false} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-brand hover:underline">
          <Sparkles size={16} aria-hidden />新着アプリ<ChevronRight size={16} aria-hidden />
        </Link>
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-3 md:gap-4">
        {features.map((feature, i) => {
          const count = selectApps(feature, published).length;
          const { Icon, color } = art[i % art.length];
          return count > 0 && (
            <Link key={feature.path} href={"/discover/" + feature.path} prefetch={false}
              className={"group flex items-center gap-3 overflow-hidden rounded-2xl px-4 py-3.5 sm:px-5 md:py-6 " + color}>
              <span className="grid size-12 shrink-0 -rotate-6 place-items-center rounded-2xl bg-white/85 transition-transform group-hover:rotate-0 md:size-14">
                <Icon size={27} strokeWidth={1.8} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block leading-snug tracking-tight text-ink lg:text-lg">{feature.title}</strong>
                <span className="text-xs font-semibold">{count}件のアプリ</span>
              </span>
              <ArrowUpRight size={18} aria-hidden />
            </Link>
          );
        })}
      </div>
      <h2 className="mt-6 mb-2 text-lg font-bold tracking-tight sm:text-[21px]">カテゴリから探す</h2>
      <div className="flex flex-wrap gap-2">
        {categoryPages.map(page => {
          const count = selectApps(page, published).length;
          return count > 0 && (
            <Link key={page.path} href={"/discover/" + page.path} prefetch={false}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-3.5 text-sm font-semibold hover:border-brand hover:text-brand">
              {page.title}<span className="text-xs tabular-nums text-muted">{count}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
