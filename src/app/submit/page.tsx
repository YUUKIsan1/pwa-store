import { noIndex } from "@/lib/site";
import Link from "next/link";
import { ArrowLeft, ClipboardCheck, LockKeyhole, ScanLine, Store } from "lucide-react";
import { SubmitForm } from "@/components/submit-form";

export const metadata = { title: "掲載申請", robots: noIndex };

const steps = [
  [ScanLine, "公開URLを診断", "アプリの設定と、保存する内容を確認してから送信します。"],
  [ClipboardCheck, "運営が審査", "再診断の結果と提供元、紹介内容、実際の動作を確認します。"],
  [Store, "承認後に掲載", "運営が掲載作業を行います。受付コードで進捗を確認できます。"],
] as const;

export default function SubmitPage() {
  const paused = process.env.VERCEL === "1" && !process.env.SUBMISSIONS_DATABASE_URL;
  return (
    <div className="wrap max-w-[1040px] pt-3 pb-14 md:pt-5">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand">
        <ArrowLeft size={17} aria-hidden /> トップに戻る
      </Link>
      <h1 className="mt-4 text-[26px] font-extrabold tracking-tight md:text-4xl">アプリの掲載申請</h1>
      <p className="mt-2 mb-6 text-sm leading-6 text-muted md:mb-8">
        アカウント登録は不要です。申請内容は運営だけが確認できます。
      </p>
      {paused && (
        <p role="status" className="mb-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          現在、申請の受付と照会は準備中です。URLの診断と送信前の確認までお試しいただけます。
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[1.8fr_1fr] lg:gap-9">
        <SubmitForm paused={paused} />
        <aside className="rounded-3xl bg-mist p-5 sm:p-7">
          <h2 className="text-lg font-bold">申請から掲載まで</h2>
          <ol className="mt-6 grid gap-6">
            {steps.map(([Icon, title, detail]) => (
              <li className="flex gap-3.5" key={title}>
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand shadow-sm">
                  <Icon size={21} aria-hidden />
                </span>
                <div>
                  <h3 className="text-sm font-bold">{title}</h3>
                  <p className="mt-1 text-[13px] leading-6 text-muted">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-6 border-t border-line pt-5 text-[13px] leading-6">
            <p className="flex items-center gap-2 font-bold"><LockKeyhole size={16} aria-hidden /> 掲載の可否は運営が判断します。</p>
            <Link href="/policy#review" className="mt-2 inline-flex text-brand hover:underline">審査基準と情報の取り扱いを見る</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
