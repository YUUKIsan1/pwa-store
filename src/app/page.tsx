import { publicMetadata, searchVerification } from "@/lib/site";
import { headers } from "next/headers";
import Link from "next/link";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { pageListingStatus } from "@/lib/listing-status";
import { ListingNotice } from "@/components/listing-notice";
import { ListingHistory } from "@/components/listing-history";
import { Directory } from "@/components/directory";
import { Discovery } from "@/components/discovery";
import { Popularity } from "@/components/popularity";
import { metricsEnabled, popularity } from "@/lib/store-metrics";

export async function generateMetadata() {
  if ((await pageListingStatus()).unavailable) return { title: "掲載状況を確認できません" };
  const metadata = publicMetadata(
    "/", "PWA Store | すぐに使えるWebアプリ",
    "画像編集やメモ、図解など、目的に合うWebアプリを探してブラウザですぐに試せます。ホーム画面への追加方法や公開ページの診断結果も確認できます。",
  );
  metadata.verification = searchVerification(process.env.VERCEL_ENV, (await headers()).get("host"));
  return metadata;
}

export default async function Home() {
  const status = await pageListingStatus();
  return (
    <ListingHistory status={status}>
      {status.unavailable ? <ListingNotice unavailable /> : <Storefront paused={status.paused} guarded={status.guarded} />}
    </ListingHistory>
  );
}

async function Storefront({ paused, guarded }: { paused: string[]; guarded: boolean }) {
  const enabled = guarded && metricsEnabled();
  const entries = enabled ? await popularity(paused) : [];
  return (
    <div className="wrap">
      <Directory paused={paused} guarded={guarded} metricsEnabled={enabled}>
        <Discovery paused={paused} />
        <Popularity entries={entries} enabled={enabled} />
      </Directory>
      <section id="about" className="my-7 grid grid-cols-[auto_1fr] items-center gap-x-3 rounded-2xl bg-mist p-4 sm:my-10 sm:grid-cols-[auto_1fr_auto] sm:gap-x-4 sm:p-6">
        <ShieldCheck size={24} className="text-brand" aria-hidden />
        <div>
          <h2 className="text-sm font-bold sm:text-base">掲載後も毎週、公開ページを自動チェック</h2>
          <p className="mt-1 text-xs leading-5 text-muted sm:text-sm">
            通信設定やPWA対応状況を確認しています。診断結果は安全性を保証するものではありません。
          </p>
        </div>
        <Link href="/policy" className="col-start-2 inline-flex min-h-11 items-center gap-1 justify-self-start text-sm font-semibold text-brand sm:col-start-3">
          診断基準を見る <ChevronRight size={16} aria-hidden />
        </Link>
      </section>
    </div>
  );
}
