"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUpRight, BadgeCheck, Check, Copy, Link2 } from "lucide-react";
import type { App } from "@/data/apps";

const subscribe = () => () => {};
function useOrigin() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );
}

function CopyButton({ value, format }: { value: string; format?: string }) {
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

  const Icon = status === "copied" ? Check : format ? Copy : Link2;
  const label = format ? "コピー" : "結果リンクをコピー";
  return (
    <>
      <button
        type="button"
        disabled={!value}
        onClick={copy}
        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl font-bold transition ${
          format
            ? "px-3 text-xs text-brand hover:bg-blue-50"
            : "bg-brand px-3 text-[13px] text-white hover:bg-blue-700 sm:px-4 sm:text-sm"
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
              aria-label="結果リンク"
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

type ShareProps = { target: string; path: string; siteOnly: boolean; needsRecheck: boolean };

export function ShareLinks({ target, path, siteOnly, needsRecheck }: ShareProps) {
  const origin = useOrigin();
  if (needsRecheck) {
    return (
      <div className="mt-3">
        <p className="text-xs leading-5 text-muted">
          共有前に採点先のトップページを再診断してください。ページによって点数が変わることがあります。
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
  const intent = new URLSearchParams({ text: "PWA 安全チェッカーの診断結果", url });
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton key={url} value={url} />
        <a
          href={url ? `https://x.com/intent/tweet?${intent}` : undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-slate-950 px-3 text-[13px] font-bold text-white transition hover:bg-slate-800 sm:px-4 sm:text-sm"
        >
          X でシェア <ArrowUpRight size={15} aria-hidden />
        </a>
      </div>
      <p className="mt-2 text-xs leading-5 wrap-anywhere text-muted">
        リンクを開くと{siteOnly ? "採点先のトップページ" : "共有したURL"}を再診断します。
        {!siteOnly && <span className="block">共有するURL　{target}</span>}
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

export function BadgeEmbed({ app, guide = false }: { app: App; guide?: boolean }) {
  const origin = useOrigin();
  const detail = `/apps/${app.slug}`;
  const image = `/api/badge/${app.slug}`;
  const markdown = `[![PWA Store Verified](${origin}${image})](${origin}${detail})`;
  const html = `<a href="${origin}${detail}"><img src="${origin}${image}" alt="PWA Store Verified" width="264" height="60"></a>`;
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
        <Link href={detail} className="rounded-xl shadow-lg shadow-blue-950/10">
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
      <Link
        href={guide ? detail : `/badges?app=${app.slug}`}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand hover:underline"
      >
        {guide ? "リンク先の診断結果を見る" : "バッジの使い方を見る"} <ArrowRight size={16} aria-hidden />
      </Link>
    </section>
  );
}
