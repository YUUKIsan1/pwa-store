import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowUpRight, ChevronDown, Flag, Globe, MonitorCheck, ScanSearch } from "lucide-react";
import { apps, type App } from "@/data/apps";
import { listingStatus } from "@/lib/listing-status";
import { ListingNotice } from "@/components/listing-notice";
import { ListingHistory } from "@/components/listing-history";
import { nextStep, observations } from "@/data/app-details";
import { verifiedUsage } from "@/data/usage";
import { AppActions } from "@/components/app-actions";
import { AppPreview } from "@/components/app-preview";
import { DirectoryBackLink } from "@/components/directory-history";
import { ListingDates } from "@/components/listing-dates";
import { checkedDate } from "@/lib/checked-date";
import { lastCheck } from "@/lib/directory";
import type { Key, Report } from "@/lib/score";
import { Guide } from "@/components/guide";
import { Result, shareUrls } from "@/components/result";
import { BadgeEmbed, DiagnosisAnchor } from "@/components/share-badge";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return apps.map(({ slug }) => ({ slug }));
}

async function lookup({ params }: Props) {
  const { slug } = await params;
  return apps.find((app) => app.slug === slug) ?? notFound();
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const app = await lookup(props);
  const status = await listingStatus();
  if (status.paused.includes(app.slug)) {
    return { title: status.unavailable ? "掲載状況を確認できません" : "掲載停止中", robots: { index: false, follow: false } };
  }
  const deployment = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_URL;
  const url = `https://${deployment || "pwa-store-sigma.vercel.app"}/apps/${app.slug}`;
  const title = `${app.name}｜${app.tagline} - PWA Store`;
  const description = app.description;
  const images = [{ url: `${url}/og`, width: 1200, height: 630, alt: `${app.name} | PWA Store` }];
  return {
    title: app.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "PWA Store", locale: "ja_JP", url, title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

function Usage({ slug, guarded }: { slug: App["slug"]; guarded: boolean }) {
  const usage = verifiedUsage[slug];
  return (
    <section aria-label="利用条件" className="mt-5 border-t border-line pt-4">
      <dl className="flex flex-wrap gap-x-7 gap-y-2 text-sm">
        <div className="flex gap-3">
          <dt className="text-muted">料金</dt>
          <dd className="font-bold">{usage?.free ? "無料" : "未確認"}</dd>
        </div>
        <div className="flex gap-3">
          <dt className="text-muted">ログイン</dt>
          <dd className="font-bold">{usage?.noLogin === undefined ? "未確認" : usage.noLogin ? "不要" : "必要"}</dd>
        </div>
      </dl>
      {usage ? (
        <p className="mt-2 text-xs leading-5 text-muted">
          {usage.scope}に限ります。{" "}
          <a
            href={guarded ? `/open/${slug}?source=usage` : usage.source}
            rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-1 text-brand hover:underline"
          >
            {checkedDate(usage.checkedOn)} 確認 <ArrowUpRight size={13} aria-hidden />
          </a>
        </p>
      ) : (
        <p className="mt-2 text-xs leading-5 text-muted">最新の利用条件は提供元でご確認ください。</p>
      )}
    </section>
  );
}

const groups: { label: string; ids: Key[]; description: string }[] = [
  { label: "通信設定", ids: ["https", "redirect", "hsts"], description: "HTTPS接続、転送、HSTS" },
  {
    label: "PWAの設定",
    ids: ["manifest", "name", "icons", "display", "start", "worker"],
    description: "アプリ名、アイコン、起動設定など",
  },
  { label: "方針リンク", ids: ["privacy", "terms"], description: "プライバシーポリシーと利用規約へのリンク" },
];

function CheckSummary({ report }: { report: Report }) {
  return (
    <section aria-label="公開ページのチェック" className="border-t border-line pt-5">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <ScanSearch size={21} className="text-brand" aria-hidden /> 公開ページのチェック
      </h2>
      <p className="mt-1 text-xs leading-5 text-muted">
        {checkedDate(report.checkedAt)} 自動診断 · 安全性や動作を保証するものではありません。
      </p>
      <dl className="mt-4 space-y-3">
        {groups.map(({ label, ids, description }) => {
          const items = report.items.filter(({ id }) => ids.includes(id));
          return (
            <div key={label} className="flex items-start justify-between gap-2">
              <dt className="text-sm font-semibold">{label}
                <span className="mt-0.5 block text-xs leading-5 font-normal text-muted">{description}</span>
              </dt>
              <dd className="shrink-0 text-[13px] font-semibold tabular-nums">
                {items.filter((item) => item.passed).length} / {items.length} 項目を確認
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export default async function AppDetails(props: Props) {
  const app = await lookup(props);
  const status = await listingStatus();
  return (
    <ListingHistory status={status}>
      {status.paused.includes(app.slug)
        ? <ListingNotice unavailable={status.unavailable} />
        : <PublishedApp app={app} guarded={status.guarded} />}
    </ListingHistory>
  );
}

function PublishedApp({ app, guarded }: { app: App; guarded: boolean }) {
  const report = lastCheck(app);
  const observation = observations[app.slug];
  return (
    <div id="app-detail" className="wrap pt-2 pb-14 md:pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-[13px] font-semibold sm:text-sm">
        <DirectoryBackLink slug={app.slug} />
        <Link
          href={{ pathname: "/report", query: { slug: app.slug } }}
          className="inline-flex min-h-11 items-center gap-1.5 text-muted hover:text-brand"
        >
          <Flag size={15} aria-hidden />
          問題を報告する
        </Link>
      </div>
      <div className="mt-5 grid items-start gap-6 pb-8 sm:mt-7 lg:grid-cols-[0.83fr_1.17fr] lg:gap-12 lg:pb-10">
        <div className="min-w-0 lg:pt-3">
          <div className="flex items-center gap-4">
            <Image
              src={`/apps/${app.slug}.png`}
              width={96} height={96} alt="" unoptimized
              className="size-[72px] rounded-2xl ring-1 ring-black/5 sm:size-24 sm:rounded-3xl"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-brand sm:text-sm">{app.category}</p>
              <h1 className="my-1 text-[28px] leading-tight font-extrabold tracking-[-.035em] wrap-anywhere sm:text-4xl">{app.name}</h1>
              <p className="flex items-center gap-1 text-xs wrap-anywhere text-muted sm:text-sm">
                <Globe size={14} aria-hidden />
                <span className="sr-only">提供元</span>{new URL(app.url).hostname}
              </p>
            </div>
          </div>
          <p className="mt-5 text-xl font-bold tracking-tight sm:mt-7 sm:text-2xl">{app.tagline}</p>
          <p className="mt-2 mb-5 text-sm leading-6 text-muted sm:mb-6 sm:text-base sm:leading-7">{app.description}</p>
          <AppActions slug={app.slug} name={app.name} url={guarded ? `/open/${app.slug}` : app.url} tagline={app.tagline} />
          <Usage slug={app.slug} guarded={guarded} />
          <ListingDates slug={app.slug} />
        </div>
        <AppPreview key={app.slug} slug={app.slug} name={app.name} screen={observation?.screen} guarded={guarded}
          gettingStarted={app.gettingStarted} nextStep={nextStep[app.slug]} />
      </div>
      <div className="grid items-start gap-6 border-t border-line py-7 lg:grid-cols-2 lg:gap-12 lg:py-10">
        <div className="space-y-5">
          <section aria-label="動作確認">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <MonitorCheck size={21} className="text-brand" aria-hidden /> 動作確認
            </h2>
            {observation && (
              <>
                <p className="mt-2 text-xs leading-5 text-muted">{observation.device} · {checkedDate(observation.checkedOn)}</p>
                <p className="mt-1 text-sm leading-6">{observation.action}</p>
              </>
            )}
            <p className="mt-3 rounded-xl bg-mist px-4 py-3 text-[13px] leading-6 text-muted">
              {observation ? "iPhone・Androidの実機での動作" : "実機での動作"}、オフライン利用は未確認です。データの処理場所は実測していません。
            </p>
          </section>
          <CheckSummary report={report} />
        </div>
        <Guide />
      </div>
      <details className="group/tech border-t border-line">
        <summary className="flex min-h-16 items-center justify-between gap-2 text-sm font-bold sm:text-base">
          技術情報・診断結果
          <span className="ml-auto text-xs font-medium text-muted">参考 {report.score} / 100点</span>
          <ChevronDown size={18} aria-hidden className="group-open/tech:rotate-180" />
        </summary>
        <DiagnosisAnchor>
          <Result report={report} share={shareUrls(app.url)} />
        </DiagnosisAnchor>
      </details>
      <details className="group border-y border-line">
        <summary className="flex min-h-16 items-center justify-between gap-2 text-sm font-bold sm:text-base">
          安全バッジの埋め込み <ChevronDown size={18} aria-hidden className="group-open:rotate-180" />
        </summary>
        <div className="pb-6"><BadgeEmbed app={app} /></div>
      </details>
    </div>
  );
}
