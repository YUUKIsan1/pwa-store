import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SubmitForm } from "@/components/submit-form";

export const metadata = { title: "掲載申請" };

export default function SubmitPage() {
  return (
    <div className="bg-slate-50">
      <div className="wrap max-w-[700px] pt-3 pb-12 md:pt-6">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand">
          <ArrowLeft size={17} />
          トップに戻る
        </Link>
        <h1 className="my-3 text-2xl font-bold tracking-tight md:text-3xl">アプリの掲載申請</h1>
        <div className="mb-5 space-y-2 text-sm leading-6 text-muted">
          <p>
            公開ページの設定を自動診断した後、GitHubで申請内容を確認して投稿します。
            <strong className="text-ink">掲載の可否は運営が判断します。</strong>
          </p>
          <p>投稿内容は公開されます。個人情報や秘密のURLは入力しないでください。</p>
        </div>
        <SubmitForm />
      </div>
    </div>
  );
}
