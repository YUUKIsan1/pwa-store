"use client";

import { useRef } from "react";
import { ArrowUpRight, Bookmark, ChevronDown, MonitorSmartphone, Share, X } from "lucide-react";
import type { App } from "@/data/apps";
import { ShareActions, useOrigin } from "./share-badge";
import { useBookmarks } from "./use-bookmarks";

type Props = Pick<App, "slug" | "name" | "tagline"> & { url: string };

export function AppActions({ slug, name, url, tagline }: Props) {
  const { saved, toggle, temporaryOnly } = useBookmarks();
  const bookmarked = saved.has(slug);
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useOrigin();
  const detail = origin ? `${origin}/apps/${slug}` : "";
  const secondary = "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full bg-wash px-3 font-bold text-brand transition hover:bg-brand/20 sm:px-4";

  return (
    <div>
      <div className="flex flex-wrap gap-2 text-[13px] sm:text-sm">
        <a
          className="primary flex-1 rounded-full bg-[#2456db] px-3 whitespace-nowrap max-[365px]:basis-full sm:px-5"
          href={url} target="_blank" rel="noopener noreferrer"
        >
          アプリを開く <ArrowUpRight size={18} aria-hidden />
        </a>
        <button
          type="button"
          className={`${secondary} max-[365px]:flex-1`}
          aria-label={`${name}${bookmarked ? "の保存を解除" : "を保存"}`}
          aria-pressed={bookmarked}
          onClick={() => toggle(slug)}
        >
          <Bookmark size={17} aria-hidden fill={bookmarked ? "currentColor" : "none"} />
          {bookmarked ? "保存済み" : "保存"}
        </button>
        <button
          type="button"
          className={`${secondary} max-[365px]:flex-1`}
          aria-label="紹介ページを共有"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          <Share size={17} aria-hidden /> 共有
        </button>
      </div>
      <button
        type="button" aria-controls="install-guide"
        className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-brand hover:underline"
        onClick={() => {
          const guide = document.getElementById("install-guide");
          guide?.focus({ preventScroll: true });
          guide?.scrollIntoView({ block: "start" });
        }}
      >
        <MonitorSmartphone size={16} aria-hidden />端末への追加方法<ChevronDown size={15} aria-hidden />
      </button>
      {temporaryOnly && (
        <p role="status" className="mt-2 text-xs text-muted">端末に保存できないため、この画面でのみ反映されます。</p>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="share-title"
        className="m-auto w-[min(91%,420px)] rounded-3xl bg-paper p-5 text-ink shadow-2xl backdrop:bg-slate-950/50 sm:p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="share-title" className="text-lg font-bold">紹介ページを共有</h2>
          <button
            type="button" aria-label="閉じる" className="grid size-11 place-items-center rounded-full bg-mist"
            onClick={() => dialog.current?.close()}
          >
            <X size={19} aria-hidden />
          </button>
        </div>
        <p className="mt-4 font-bold">{name} <span className="text-sm font-normal text-muted">{tagline}</span></p>
        <p className="mt-2 mb-5 rounded-xl bg-mist p-3 text-sm wrap-anywhere select-all">{detail}</p>
        <ShareActions url={detail} title={`${name}｜${tagline} - PWA Store`} linkName="紹介リンク" />
      </dialog>
    </div>
  );
}
