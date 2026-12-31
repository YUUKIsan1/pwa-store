import { noIndex, publicMetadata } from "@/lib/site";
import { publishedIndex } from "@/lib/directory";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Directory } from "@/components/directory";
import { ListingHistory } from "@/components/listing-history";
import { ListingNotice } from "@/components/listing-notice";
import { ShareCollection } from "@/components/share-collection";
import { collections, selectApps } from "@/lib/discovery";
import { pageListingStatus } from "@/lib/listing-status";
import { discoveryMetricsEnabled } from "@/lib/store-metrics";

type Props = { params: Promise<{ path: string[] }> };

async function resolvePage({ params }: Props) {
  const { path } = await params;
  const page = collections.find(item => item.path === path.join("/"));
  if (!page || path.some(segment => segment.includes("/"))) notFound();
  return page;
}

export async function generateMetadata(props: Props) {
  const [page, status] = await Promise.all([resolvePage(props), pageListingStatus()]);
  if (status.unavailable) return { title: "掲載状況を確認できません" };
  if (!selectApps(page, publishedIndex(status.paused)).length) {
    return { title: page.title, robots: noIndex };
  }
  return publicMetadata("/discover/" + page.path, page.title, page.description);
}

export default async function Discover(props: Props) {
  const [page, status] = await Promise.all([resolvePage(props), pageListingStatus()]);
  const label = { new: "新着", category: "カテゴリ", feature: "用途別特集" }[page.entry];
  return (
    <ListingHistory status={status}>
      {status.unavailable ? <ListingNotice unavailable /> : (
        <div className="wrap pt-3 pb-12 sm:pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-brand">
            <Link href="/" className="inline-flex min-h-11 items-center gap-1"><ArrowLeft size={16} aria-hidden />トップに戻る</Link>
            <ShareCollection path={page.path} />
          </div>
          <div className="mt-3 rounded-2xl bg-mist px-5 py-6 sm:px-8 sm:py-8">
            <p className="text-xs font-bold tracking-wider text-brand">{label}</p>
            <h1 id="directory-heading" className="mt-1 text-2xl font-extrabold tracking-tight sm:text-[32px]">{page.title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted sm:text-base">{page.description}</p>
          </div>
          <Directory key={page.path} collection={page} guarded={status.guarded} paused={status.paused}
            metricsEnabled={status.guarded && discoveryMetricsEnabled()} />
          <Link className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand hover:underline" href="/#directory">
            <ArrowLeft size={16} aria-hidden />すべてのアプリから探す
          </Link>
        </div>
      )}
    </ListingHistory>
  );
}
