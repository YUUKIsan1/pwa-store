"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Flag } from "lucide-react";
import { apps } from "@/data/apps";
import {
  detailsLimit,
  reportDetails,
  reportIssueURL,
  reportReasons,
  reportTarget,
  urlLimit,
} from "@/lib/report";

function ReportForm({ initialSlug }: { initialSlug?: string }) {
  const [custom, setCustom] = useState(false);
  const [slug, setSlug] = useState(initialSlug ?? "");
  const [url, setUrl] = useState("");
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const detailsTooLong = details.length > detailsLimit;
  const app = apps.find((entry) => entry.slug === slug);

  return (
    <form
      className="surface grid gap-5 p-5 text-sm font-bold sm:p-7"
      onChange={() => setError("")}
      onSubmit={(event) => {
        event.preventDefault();
        const href = reportIssueURL({ slug: custom ? "" : slug, url: custom ? url : "", reason, details });
        if (href) {
          window.location.assign(href);
        } else if (custom && url.length > urlLimit) {
          setError(`URLは${urlLimit}文字以内で入力してください。`);
        } else if (custom && !reportTarget(url)) {
          setError("認証情報や「?」「#」を含まない、公開用のHTTPまたはHTTPSのURLを入力してください。");
        } else if (detailsTooLong) {
          setError(`問題の詳細は${detailsLimit}文字以内で入力してください。`);
        } else if (!reportDetails(details)) {
          setError("問題の詳細を入力してください。空白だけの文章や制御文字は使えません。");
        } else {
          setError("通報用のリンクが長すぎます。URLまたは詳細を短くしてください。");
        }
      }}
    >
      <fieldset className="min-w-0">
        <legend>通報対象</legend>
        <div className="my-2 flex flex-wrap gap-x-6">
          {(
            [
              ["掲載アプリ", false],
              ["URLを入力", true],
            ] as const
          ).map(([label, byURL]) => (
            <label key={label} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="target"
                className="size-5 accent-brand"
                checked={custom === byURL}
                onChange={() => setCustom(byURL)}
              />
              {label}
            </label>
          ))}
        </div>
        {custom ? (
          <>
            <input
              type="url"
              className="field"
              aria-label="通報するURL"
              aria-describedby="url-help"
              placeholder="https://example.com/app"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <p id="url-help" className="mt-2 text-xs leading-5 font-normal text-muted">
              「?」「#」や認証情報を含まない公開URLを{urlLimit}
              文字以内で入力してください。入力先には接続しません。
            </p>
          </>
        ) : (
          <>
            <select
              className="field"
              aria-label="掲載アプリを選択"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              required
            >
              <option value="" disabled>
                アプリを選択してください
              </option>
              {apps.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </select>
            {app && <p className="mt-2 text-xs font-normal wrap-anywhere text-muted">{app.url}</p>}
            {initialSlug === "" && !app && (
              <p className="mt-2 text-xs leading-5 text-amber-900">
                指定されたアプリを特定できません。選び直すか、URLを入力してください。
              </p>
            )}
          </>
        )}
      </fieldset>
      <label className="grid gap-2">
        通報理由
        <select className="field" required value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="" disabled>
            理由を選択してください
          </option>
          {reportReasons.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <label htmlFor="details">問題の詳細</label>
          <span
            id="count"
            className={`text-xs tabular-nums ${detailsTooLong ? "text-red-800" : "font-normal text-muted"}`}
          >
            {details.length} / {detailsLimit}文字
          </span>
        </div>
        <textarea
          id="details"
          aria-describedby="count"
          className="field min-h-28 resize-y"
          placeholder="いつ、どの画面で、何が起きたかを記入してください。"
          aria-invalid={detailsTooLong}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          required
        />
      </div>
      <p className="rounded-xl bg-amber-50 p-3 text-xs leading-6 font-normal text-amber-950 sm:text-sm">
        <strong>GitHubで投稿すると内容が公開されます。</strong>
        入力内容は確認画面のURLにも含まれます。個人情報、パスワード、非公開のURL、脆弱性を悪用する手順は書かないでください。
      </p>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      <button type="submit" className="primary">
        GitHubで通報内容を確認する <ArrowRight size={18} aria-hidden />
      </button>
    </form>
  );
}

function ReportTarget() {
  const slugs = useSearchParams().getAll("slug");
  const slug = slugs.length === 1 && apps.find((app) => app.slug === slugs[0])?.slug;
  const initial = slugs.length ? slug || "" : undefined;
  return <ReportForm key={initial} initialSlug={initial} />;
}

export default function ReportPage() {
  return (
    <div className="bg-slate-50">
      <div className="wrap max-w-[700px] pt-3 pb-12 md:pt-6">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand">
          <ArrowLeft size={17} /> トップに戻る
        </Link>
        <h1 className="my-3 flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
          <Flag className="text-brand" aria-hidden /> 問題を報告する
        </h1>
        <p className="mb-5 text-sm leading-7 text-muted">
          不審な動作や改ざん、リンク切れをお知らせください。入力内容をGitHubのIssue作成画面に引き継ぎ、そこで投稿を確定できます。
        </p>
        <Suspense fallback={<p role="status">通報フォームを読み込んでいます…</p>}>
          <ReportTarget />
        </Suspense>
        <Link
          href="/policy"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand"
        >
          安全基準・通報後の対応を見る（別タブ） <ArrowUpRight size={16} aria-hidden />
        </Link>
      </div>
    </div>
  );
}
