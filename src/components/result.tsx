import Link from "next/link";
import { CheckCircle2, ChevronDown, CircleMinus, ShieldCheck } from "lucide-react";
import { sameApp, type Report } from "@/lib/score";
import { checkedDate } from "@/lib/checked-date";
import { matchesReport, publicUrl, reportTarget } from "@/lib/submission";
import { ShareLinks } from "./share-badge";

// Replay the original public request, including its path. Redirect destinations
// can contain private information and their home pages can have different scores.
export function shareUrls(input: string, origin = "") {
  const target = input.length <= 2048 && publicUrl(input);
  if (!target) return;
  const query = new URLSearchParams({ url: target });
  return { target, page: `${origin}/check?${query}`, image: `${origin}/check/og?${query}` };
}

type Props = { report: Report; compact?: boolean; share?: ReturnType<typeof shareUrls>; applyFor?: string };

export function Result({ report, compact = false, share, applyFor }: Props) {
  const target = applyFor && publicUrl(applyFor);
  // An origin alone cannot tell us whether the checked path was the home page.
  const links = share ?? shareUrls(report.finalOrigin);
  return (
    <section aria-label="診断結果" className="surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-wash/80 px-5 py-5 sm:px-7">
        <div>
          <h2 className="flex items-center gap-2 font-bold sm:text-lg">
            <ShieldCheck className="text-brand" size={22} />
            診断結果
          </h2>
          <p className="mt-1 text-xs text-muted">確認日 {checkedDate(report.checkedAt)}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-muted">
            <b className="text-3xl text-ink">{report.score}</b> / 100
          </span>
          <span className="rounded-lg bg-[#2456db] px-2.5 py-1.5 text-sm font-bold text-white">
            ランク {report.rank}
          </span>
        </div>
      </div>
      <div className="px-5 sm:px-7">
        <div className="space-y-2 border-b border-line py-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {report.inputOrigin !== report.finalOrigin && (
              <>
                <dt className="text-muted">入力元</dt>
                <dd className="wrap-anywhere">{report.inputOrigin}</dd>
              </>
            )}
            <dt className="text-muted">採点先</dt>
            <dd className="wrap-anywhere font-semibold">{report.finalOrigin}</dd>
          </dl>
          {!sameApp(report) && (
            <p className="rounded-lg bg-amber-50 p-3 leading-relaxed text-amber-950">
              別のサイトに転送されました。この点数は転送先の評価です。
            </p>
          )}
          {!compact && links && <ShareLinks target={links.target} path={links.page} needsRecheck={!share} />}
          {target && reportTarget(target) && matchesReport(target, report) && (
            <Link className="inline-flex min-h-11 items-center font-bold text-brand hover:underline"
              href={`/submit#url=${encodeURIComponent(target)}`}>
              このURLで掲載を申請する →
            </Link>
          )}
        </div>
        <details open={!compact} className="group">
          <summary className="flex min-h-14 items-center justify-between gap-2 text-sm font-bold">
            根拠と改善方法（{report.items.filter((i) => i.passed).length}/{report.items.length}項目を確認）
            <ChevronDown className="group-open:rotate-180" size={18} />
          </summary>
          <ul>
            {report.items.map((item) => (
              <li key={item.id} className="flex items-start gap-2.5 border-t border-line py-4 text-sm">
                {item.passed ? (
                  <CheckCircle2 size={18} className="mt-0.5 text-emerald-600" />
                ) : (
                  <CircleMinus size={18} className="mt-0.5 text-advice" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-2 font-bold">
                    <h3 className="wrap-anywhere">{item.label}</h3>
                    <span className="shrink-0 font-medium tabular-nums">
                      {item.passed ? item.points : 0} / {item.points}点
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{item.evidence}</p>
                  {!item.passed && (
                    <p className="mt-1 text-[13px] leading-relaxed text-advice">改善案　{item.advice}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </details>
        <p className="border-t border-line py-4 text-xs leading-relaxed text-muted">
          公開ページから確認できた項目の合計です。動的に読み込む機能は検出できない場合があります。安全性を保証するものではありません。
        </p>
      </div>
    </section>
  );
}
