import { noIndex, publicMetadata } from "@/lib/site";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CodeXml } from "lucide-react";
import { BadgeEmbed } from "@/components/share-badge";
import { pageListingStatus } from "@/lib/listing-status";
import { ListingNotice } from "@/components/listing-notice";
import { ListingHistory } from "@/components/listing-history";
import { apps } from "@/data/apps";
import checks from "@/data/checks.json";
import { checkedDate } from "@/lib/checked-date";
import { lastCheck } from "@/lib/directory";

type Props = { searchParams: Promise<{ app?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props) {
  const title = "Verified 安全バッジ";
  const { paused, unavailable } = await pageListingStatus();
  if (unavailable) return { title: "掲載状況を確認できません" };
  if ((await searchParams).app !== undefined || !apps.some(app => !paused.includes(app.slug))) {
    return { title: "安全バッジ", robots: noIndex };
  }
  return publicMetadata("/badges", title, "掲載アプリの診断結果を、WebサイトやREADMEにバッジで表示できます。");
}

export default async function BadgesPage({ searchParams }: Props) {
  const { app } = await searchParams;
  const status = await pageListingStatus();
  const stopped = typeof app === "string" && status.paused.includes(app);
  return (
    <ListingHistory status={status}>
      {status.unavailable || stopped
        ? <ListingNotice unavailable={status.unavailable} />
        : <BadgeGuide app={app} paused={status.paused} />}
    </ListingHistory>
  );
}

function BadgeGuide({ app, paused }: { app?: string | string[]; paused: string[] }) {
  const available = apps.filter(({ slug }) => !paused.includes(slug) && Object.hasOwn(checks, slug) && checks[slug]);
  const selected = available.find(({ slug }) => slug === app) ?? available[0];

  if (!selected) {
    return (
      <div className="wrap max-w-[700px] py-12">
        <h1 className="text-2xl font-bold">Verified 安全バッジ</h1>
        <p className="mt-4 leading-7 text-muted">
          掲載記録を確認できないため、現在表示できるバッジがありません。
        </p>
        <Link href="/" className="primary mt-6 text-sm">
          トップに戻る
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-slate-50">
      <div className="wrap max-w-[1000px] pt-3 pb-12 md:pt-6 md:pb-16">
        <Link
          href="/#directory"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand"
        >
          <ArrowLeft size={17} /> アプリ一覧に戻る
        </Link>
        <div className="mt-4 mb-6 md:mt-6 md:mb-9">
          <p className="flex items-center gap-1.5 text-sm font-bold text-brand">
            <CodeXml size={19} aria-hidden /> 開発者向け
          </p>
          <h1 className="mt-2 text-[27px] font-bold tracking-tight sm:text-4xl">Verified 安全バッジ</h1>
          <p className="mt-3 text-sm leading-7 text-muted sm:text-base">
            掲載アプリを選び、READMEにはMarkdown、WebサイトにはHTMLのコードを貼り付けます。
            <br className="hidden sm:block" />
            バッジを押すと、PWA Storeで診断の根拠を確認できます。
          </p>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[minmax(240px,1fr)_2fr] md:gap-8">
          <nav aria-label="バッジを表示するアプリ">
            <h2 className="mb-3 text-sm font-bold">アプリを選択</h2>
            <div className="grid grid-cols-3 gap-2 md:grid-cols-1 md:gap-3">
              {available.map((entry) => {
                const { slug, name } = entry;
                const active = slug === selected.slug;
                return (
                  <Link
                    key={slug}
                    href={`/badges?app=${slug}`}
                    scroll={false}
                    aria-current={active ? "page" : undefined}
                    className="relative flex min-w-0 flex-col items-center gap-2 rounded-xl border border-line bg-white px-1 py-3 text-xs font-bold transition hover:border-blue-300 aria-[current=page]:border-brand aria-[current=page]:bg-blue-50 aria-[current=page]:text-brand md:flex-row md:gap-3 md:p-4 md:text-base"
                  >
                    <Image
                      src={`/apps/${slug}.png`}
                      alt=""
                      width={40}
                      height={40}
                      unoptimized
                      className="size-8 rounded-lg ring-1 ring-black/5 md:size-10"
                    />
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {name}
                      <span className="mt-0.5 hidden text-xs font-normal text-muted md:block">
                        確認日 {checkedDate(lastCheck(entry).checkedAt)}
                      </span>
                    </span>
                    {active && (
                      <CheckCircle2
                        size={18}
                        className="absolute top-1.5 right-1.5 size-4 md:static md:size-[18px]"
                        aria-hidden
                      />
                    )}
                  </Link>
                );
              })}
            </div>
          </nav>
          <BadgeEmbed app={selected} guide />
        </div>
        <p className="mt-6 text-xs leading-6 text-muted">
          バッジには直近の掲載記録を表示します。記録を更新すると、コードを貼り替えずに点数が変わります。
          検証済みの表示は安全性を保証するものではありません。
        </p>
      </div>
    </div>
  );
}
