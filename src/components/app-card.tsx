import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Bookmark, ShieldCheck } from "lucide-react";
import { checkedDate } from "@/lib/checked-date";
import { ListingDates } from "./listing-dates";
import { type filterApps } from "@/lib/directory";
import { usageLabels, verifiedUsage } from "@/data/usage";

type CardProps = {
  app: ReturnType<typeof filterApps>[number];
  variant: "cover" | "pick" | "listing";
  saved: boolean;
  onSave: (keyboard: boolean) => void;
  onDetails?: () => void;
  onLaunch?: () => void;
  guarded?: boolean;
  showDates?: boolean;
  reason?: string;
};

export function AppCard({ app, variant, saved, onSave, onDetails, onLaunch, guarded, reason, showDates }: CardProps) {
  const cover = variant === "cover";
  const listing = variant === "listing";
  const site = new URL(app.url).hostname;
  const usage = verifiedUsage[app.slug];
  return (
    <article
      className={`group relative min-w-0 ${cover ? "overflow-hidden rounded-[20px] bg-mist" : ""} ${listing ? "@container rounded-2xl border border-line px-3 py-3 transition hover:border-brand/50 sm:px-4" : ""}`}
    >
      {cover && (
        <div className="relative isolate flex aspect-[360/142] min-h-32 flex-col justify-center overflow-hidden bg-[#112967] px-[5.5%] py-4 text-white">
          <Image
            src="/squoosh-lake.svg"
            alt=""
            fill
            unoptimized
            preload
            className="-z-10 object-cover transition-transform duration-500 group-hover:scale-[1.025]"
          />
          <p className="text-xs font-bold tracking-wider text-blue-100 sm:text-sm">今日のおすすめ</p>
          <p className="mt-2 text-[clamp(21px,6.4vw,36px)] leading-[1.32] font-extrabold tracking-[-.04em] lg:text-[40px]">
            きれいなまま、<br />写真を軽く。
          </p>
        </div>
      )}
      <div className={`flex items-center gap-1 sm:gap-2 ${cover ? "px-3 py-3 sm:px-5 sm:py-4" : listing ? "@max-[365px]:grid @max-[365px]:grid-cols-[auto_1fr_auto] @max-[365px]:gap-y-0" : "py-3 sm:py-4"}`}>
        <Image
          src={`/apps/${app.slug}.png`}
          width={56}
          height={56}
          alt=""
          unoptimized
          className="mr-1.5 size-11 rounded-xl ring-1 ring-black/5 max-[360px]:mr-0 max-[360px]:size-9 sm:mr-2 sm:size-14 sm:rounded-2xl"
        />
        <div className={`min-w-0 flex-1 ${listing ? "@max-[365px]:contents" : ""}`}>
          <h3 className="text-base leading-snug font-bold tracking-tight max-[360px]:text-sm sm:text-lg">
            <Link
              id={`detail-${app.slug}`}
              href={`/apps/${app.slug}`}
              onNavigate={onDetails}
              prefetch={false}
              aria-label={`${app.name}の詳細`}
              className="wrap-anywhere after:absolute after:inset-0 hover:text-brand"
            >
              {app.name}
            </Link>
          </h3>
          <p className={`mt-0.5 text-xs leading-5 text-balance text-muted sm:text-sm ${listing ? "@max-[365px]:row-start-2 @max-[365px]:col-span-2" : ""}`}>{app.tagline}</p>
          {!listing && <p className="mt-0.5 text-xs text-balance wrap-anywhere text-muted">{site}</p>}
        </div>
        <button
          id={`bookmark-${app.slug}`}
          type="button"
          aria-pressed={saved}
          aria-label={`${app.name}${saved ? "の保存を解除" : "を保存"}`}
          onClick={(event) => onSave(event.detail === 0)}
          className="relative grid size-11 shrink-0 place-items-center justify-self-end rounded-full text-muted transition hover:bg-brand/10 hover:text-brand aria-pressed:text-brand"
        >
          <Bookmark size={19} aria-hidden fill={saved ? "currentColor" : "none"} />
        </button>
        <a
          href={guarded ? `/open/${app.slug}` : app.url}
          onClick={onLaunch}
          onAuxClick={(event) => { if (event.button === 1) onLaunch?.(); }}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${app.name}を試す（${site}を新しいタブで開く）`}
          title={`${site}を新しいタブで開く`}
          className={`relative inline-flex min-h-11 shrink-0 items-center rounded-full text-[13px] font-bold sm:text-sm ${cover ? "text-white" : "text-brand"}`}
        >
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-2 transition max-[360px]:px-2 sm:px-4 ${cover ? "bg-[#2456db] hover:bg-[#1745bf]" : "bg-wash hover:bg-brand/20"}`}>
            試す <ArrowUpRight size={15} strokeWidth={2.4} aria-hidden />
          </span>
        </a>
      </div>
      {reason && <p className="mt-3 border-l-2 border-brand/40 pl-3 text-sm leading-6"><strong className="mr-2 text-brand">選んだ理由</strong>{reason}</p>}
      {showDates && <ListingDates slug={app.slug} />}
      {listing && usage && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-muted">
          <span className="rounded-md bg-wash px-2 py-0.5 font-semibold text-brand">{usageLabels(app.slug)}</span>
          <span>{usage.scope}</span>
        </p>
      )}
      {listing && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-line pt-2 text-xs text-muted">
          <span className="wrap-anywhere">{site}</span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck size={14} aria-hidden />
            <span className="sr-only">診断スコア</span>
            {app.score}点（{app.rank}）・{checkedDate(app.checkedAt)}
          </span>
        </div>
      )}
    </article>
  );
}
