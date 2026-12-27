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
        <p className="mb-5 text-sm leading-7 text-muted">
          アプリを診断し、結果と申請内容をGitHubで確認してから投稿できます。個人情報や秘密のURLは入力しないでください。
        </p>
        <SubmitForm />
      </div>
    </div>
  );
}
