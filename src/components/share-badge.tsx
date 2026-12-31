"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, BadgeCheck, Check, Copy, Link2 } from "lucide-react";
import type { App } from "@/data/apps";

const subscribe = () => () => {};
export function useOrigin() {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.storeOrigin || window.location.origin,
    () => "",
  );
}

function CopyButton({
  value, format, linkName = "結果リンク",
}: { value: string; format?: string; linkName?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("idle"), 2200);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }

  const label = format ? "コピー" : `${linkName}をコピー`;
  const Icon = status === "copied" ? Check : format ? Copy : Link2;
  return (
    <>
      <button
        type="button"
        disabled={!value}
        onClick={copy}
        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl font-bold transition ${
          format
            ? "px-3 text-xs text-brand hover:bg-wash"
            : "bg-[#2456db] px-3 text-[13px] text-white hover:bg-blue-700 sm:px-4 sm:text-sm"
        }`}
      >
        <Icon size={16} aria-hidden />
        {format && <span className="sr-only">{format}を</span>}
        <span aria-live="polite">{status === "copied" ? "コピーしました" : label}</span>
      </button>
      {status === "manual" && (
        <div className="order-last w-full text-xs leading-5 text-muted" role="status">
          コピーできませんでした。{format ? "下のコード" : "下のリンク"}を選択してコピーしてください。
          {!format && (
            <input
              aria-label={linkName}
              className="field mt-2"
              value={value}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      )}
    </>
  );
}

export function ShareActions({
  url, title, linkName,
}: { url: string; title: string; linkName?: string }) {
  const intent = new URLSearchParams({ text: title, url });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CopyButton key={url} value={url} linkName={linkName} />
      <a
        href={url ? `https://x.com/intent/tweet?${intent}` : undefined}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-slate-950 px-3 text-[13px] font-bold text-white transition hover:bg-slate-800 sm:px-4 sm:text-sm"
      >
        X でシェア <ArrowUpRight size={15} aria-hidden />
      </a>
    </div>
  );
}

type ShareProps = { target: string; path: string; needsRecheck: boolean };

export function ShareLinks({ target, path, needsRecheck }: ShareProps) {
  const origin = useOrigin();
  if (needsRecheck) {
    return (
      <div className="mt-3">
        <p className="text-xs leading-5 text-muted">
          共有前にトップページを再診断して、採点先と点数を確認してください。
          <span className="block wrap-anywhere">再診断するURL　{target}</span>
        </p>
        <Link
          href={path}
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1.5 font-bold text-brand hover:underline"
        >
          トップページを再診断して共有する <ArrowRight size={16} aria-hidden />
        </Link>
      </div>
    );
  }
  const url = origin ? new URL(path, origin).href : "";
  return (
    <div className="mt-4">
      <ShareActions url={url} title="PWA 安全チェッカーの診断結果" />
      <p className="mt-2 text-xs leading-5 wrap-anywhere text-muted">
        リンクを開くと共有したURLを再診断します。
        <span className="block">共有するURL　{target}</span>
      </p>
    </div>
  );
}

function Snippet({ format, code }: { format: string; code: string }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between pb-1">
        <h3 className="text-sm font-bold">{format}</h3>
        <CopyButton key={code} value={code} format={format} />
      </div>
      <pre
        tabIndex={0}
        aria-label={`${format}の埋め込みコード`}
        className="rounded-xl border border-line bg-slate-50 px-3.5 py-3 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap text-slate-700 select-all"
      >
        <code>{code || "…"}</code>
      </pre>
    </div>
  );
}

const diagnosisId = "diagnosis";

function revealDiagnosis() {
  const details = document.getElementById(diagnosisId)?.closest("details");
  if (!details) return;
  details.open = true;
  details.querySelector("summary")?.focus({ preventScroll: true });
  details.scrollIntoView();
}

export function DiagnosisAnchor({ children }: { children: ReactNode }) {
  // クライアント遷移や履歴の復元時にも、バッジのリンク先を展開する。
  useLayoutEffect(() => {
    if (window.location.hash === `#${diagnosisId}`) revealDiagnosis();
  }, []);

  return <div id={diagnosisId} className="scroll-mt-16 pb-6">{children}</div>;
}

export function BadgeEmbed({ app, guide = false }: { app: App; guide?: boolean }) {
  const origin = useOrigin();
  const detail = `/apps/${app.slug}#${diagnosisId}`;
  const image = `/api/badge/${app.slug}`;
  // Embedded alt text stays on the host page even when the SVG changes.
  const alt = "PWA Storeで掲載状況を確認";
  const markdown = `[![${alt}](${origin}${image})](${origin}${detail})`;
  const html = `<a href="${origin}${detail}"><img src="${origin}${image}" alt="${alt}" width="264" height="60"></a>`;
  return (
    <section className="surface min-w-0 p-5 sm:p-6" aria-label="安全バッジの埋め込み">
      <div className="flex items-center gap-2">
        <BadgeCheck size={22} className="text-brand" aria-hidden />
        <h2 className="text-lg font-bold">{guide ? `${app.name} のバッジ` : "安全バッジを埋め込む"}</h2>
      </div>
      <div
        className="mt-4 grid min-h-32 place-items-center rounded-xl border border-blue-100 bg-blue-50/50 px-2"
        style={{
          backgroundImage: "radial-gradient(#cbddf9 1px, transparent 1px)",
          backgroundSize: "13px 13px",
        }}
      >
        <Link
          href={detail}
          className="rounded-xl shadow-lg shadow-blue-950/10"
          onNavigate={(event) => {
            if (guide) return;
            // 詳細内では履歴を増やさず、検索した一覧へ一度で戻れるようにする。
            event.preventDefault();
            window.history.replaceState(window.history.state, "", `#${diagnosisId}`);
            revealDiagnosis();
          }}
        >
          <Image
            src={image}
            alt={`${app.name} の安全バッジと診断結果`}
            width={264}
            height={60}
            unoptimized
            className="h-auto max-w-full"
          />
        </Link>
      </div>
      <div className="mt-2 space-y-2">
        <Snippet format="Markdown" code={origin ? markdown : ""} />
        <Snippet format="HTML" code={origin ? html : ""} />
      </div>
      <p className="mt-3 text-xs leading-5 text-muted">
        以前のコードで代替テキストが「PWA Store Verified」の場合は、掲載停止後も誤って読み上げられないよう、上のコードに貼り替えてください。
      </p>
      <Link
        href={guide ? detail : `/badges?app=${app.slug}`}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand hover:underline"
      >
        {guide ? "リンク先の診断結果を見る" : "バッジの使い方を見る"} <ArrowRight size={16} aria-hidden />
      </Link>
    </section>
  );
}
