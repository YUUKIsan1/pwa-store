import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowUpRight, Flag } from "lucide-react";
import { apps } from "@/data/apps";
import { usageLabels, verifiedUsage } from "@/data/usage";
import { DirectoryBackLink } from "@/components/directory-history";
import { lastCheck } from "@/lib/directory";
import { Guide } from "@/components/guide";
import { Result, shareUrls } from "@/components/result";
import { BadgeEmbed } from "@/components/share-badge";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return apps.map(({ slug }) => ({ slug }));
}

async function lookup({ params }: Props) {
  const { slug } = await params;
  return apps.find((app) => app.slug === slug) ?? notFound();
}

export async function generateMetadata(props: Props) {
  const app = await lookup(props);
  return { title: app.name, description: app.description };
}

export default async function AppDetails(props: Props) {
  const app = await lookup(props);
  const usage = verifiedUsage[app.slug];
  return (
    <div className="wrap pt-4 pb-14 md:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm font-semibold">
        <DirectoryBackLink slug={app.slug} />
        <Link
          href={{ pathname: "/report", query: { slug: app.slug } }}
          className="inline-flex min-h-11 items-center gap-1.5 text-muted hover:text-brand"
        >
          <Flag size={16} aria-hidden />
          問題を報告する
        </Link>
      </div>
      <div className="mt-4 mb-6 flex flex-wrap items-center gap-4 rounded-2xl bg-blue-50 p-5 md:gap-x-6 md:p-8">
        <Image
          src={`/apps/${app.slug}.png`}
          width={92}
          height={92}
          alt=""
          unoptimized
          className="size-16 rounded-2xl ring-1 ring-black/5 sm:size-[92px]"
        />
        <div className="flex-1">
          <p className="text-sm text-muted">{app.category}</p>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{app.name}</h1>
          <p className="mt-1 hidden text-sm leading-6 text-muted md:block">{app.description}</p>
        </div>
        <p className="w-full text-sm leading-6 text-muted md:hidden">{app.description}</p>
        <a href={app.url} className="primary w-full md:w-fit" rel="noopener noreferrer" target="_blank">
          アプリを開く
          <ArrowUpRight size={19} />
        </a>
        {usage && (
          <p className="w-full text-xs leading-5 text-muted">
            {usage.scope}は{usageLabels(app.slug)}（{usage.checkedOn} 確認）
          </p>
        )}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[1.45fr_1fr] lg:grid-rows-[auto_1fr]">
        <div className="lg:col-start-2 lg:row-start-1">
          <Guide />
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <Result report={lastCheck(app)} share={shareUrls(app.url)} />
        </div>
        <BadgeEmbed app={app} />
      </div>
    </div>
  );
}
