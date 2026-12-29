import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache, Suspense } from "react";
import { ArrowLeft, CircleAlert, LoaderCircle } from "lucide-react";
import { apps, type App } from "@/data/apps";
import { Checker } from "@/components/checker";
import { Result, shareUrls } from "@/components/result";
import { listingStatus } from "@/lib/listing-status";
import { ListingHistory } from "@/components/listing-history";
import { inspect } from "@/lib/check";
import { checkBudget } from "@/lib/intake-db";
import { CheckError } from "@/lib/network";

type Props = { searchParams: Promise<{ url?: string | string[] }> };

const sampleSlugs = new Set<App["slug"]>(["renote", "squoosh", "excalidraw", "devdocs"]);
const samples = apps.filter((app) => sampleSlugs.has(app.slug)).map(({ slug, name, url }) => ({ slug, name, url }));

// Share one diagnosis between the page and its metadata within this request.
const diagnose = cache(async (input: string | undefined) => {
  const share = input && shareUrls(input, (await storeOrigin()) ?? "");
  if (!share) return { error: "診断には、認証情報やクエリを含まない公開URLが必要です。" };
  try {
    await checkBudget(await headers());
    return { share, report: await inspect(share.target) };
  } catch (error) {
    return { error: error instanceof CheckError ? error.message : "サイトに接続できませんでした。" };
  }
});

async function storeOrigin() {
  const deployment =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  if (deployment) return `https://${deployment}`;
  const host = (await headers()).get("host");
  if (!host || !/^(?:[a-z0-9.-]+|\[::1\])(?::\d{1,5})?$/i.test(host)) return null;
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { url } = await searchParams;
  if (url === undefined) {
    return {
      title: "PWA 安全チェッカー",
      description: "Webアプリの公開URLから通信設定やPWA対応状況を17項目で自動診断します。",
    };
  }
  const result = await diagnose(typeof url === "string" ? url : undefined);
  const robots = { index: false, follow: false };
  if (!result.report || !URL.canParse(result.share.page)) return { title: "PWAの診断結果", robots };
  const { finalOrigin, rank, score, items } = result.report;
  const title = `${new URL(finalOrigin).hostname} の診断結果`;
  const description = `ランク${rank}・${score}点／100点。PWAの対応状況と安全性を${items.length}項目で確認できます。`;
  const { page, image } = result.share;
  return {
    title,
    description,
    robots,
    openGraph: {
      title,
      description,
      siteName: "PWA Store",
      type: "website",
      locale: "ja_JP",
      url: page,
      images: [{ url: image, width: 1200, height: 630, alt: `${title}　ランク${rank}・${score}点` }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

async function Diagnosis({ input }: { input?: string }) {
  const result = await diagnose(input);
  if (result.report) return <Result report={result.report} share={result.share} applyFor={result.share.target} />;
  return (
    <div className="surface p-6 text-center sm:p-10" role="alert">
      <CircleAlert className="mx-auto text-amber-700" size={32} aria-hidden />
      <h2 className="mt-4 text-lg font-bold">診断できませんでした</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{result.error}</p>
      <Link href="/check" className="primary mt-5 text-sm">
        URLを入力して診断する
      </Link>
    </div>
  );
}

export default async function CheckPage({ searchParams }: Props) {
  const { url } = await searchParams;
  if (url === undefined) {
    const status = await listingStatus();
    return (
      <ListingHistory status={status}>
        <div className="pb-10 [&_.hero_button]:min-w-11">
          <Checker samples={samples.filter((app) => !status.paused.includes(app.slug))} />
        </div>
      </ListingHistory>
    );
  }
  return (
    <div className="wrap max-w-[780px] pt-3 pb-12 sm:pt-6">
      <Link href="/check" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand">
        <ArrowLeft size={17} /> 別のサイトを診断する
      </Link>
      <h1 className="mt-4 mb-5 text-2xl font-bold tracking-tight sm:text-3xl">PWA 安全チェッカー</h1>
      <Suspense
        fallback={
          <div
            role="status"
            className="surface flex items-center justify-center gap-3 p-12 text-sm font-bold"
          >
            <LoaderCircle className="animate-spin text-brand" size={20} /> 安全性を診断しています…
          </div>
        }
      >
        <Diagnosis input={typeof url === "string" ? url : undefined} />
      </Suspense>
    </div>
  );
}
