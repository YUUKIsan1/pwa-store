"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpDown,
  BadgeCheck,
  Bookmark,
  ChevronDown,
  LayoutGrid,
  ListFilter,
  MousePointerClick,
  Search,
  SearchX,
  Sparkles,
} from "lucide-react";
import { apps, categories, featuredSlug } from "@/data/apps";
import { checkedDate, filterApps } from "@/lib/directory";
import { useBookmarks } from "./use-bookmarks";

type CardProps = {
  app: ReturnType<typeof filterApps>[number];
  wide: boolean;
  saved: boolean;
  onSave: (keyboard: boolean) => void;
};

function Card({ app, wide, saved, onSave }: CardProps) {
  const featured = app.slug === featuredSlug;
  return (
    <article
      className={`surface relative flex min-w-0 transition hover:border-blue-300 hover:shadow-md ${featured ? "border-blue-200 bg-linear-to-r from-blue-50 to-white" : ""} ${wide ? "col-span-full" : ""}`}
    >
      <Link
        href={`/apps/${app.slug}`}
        className={`group flex w-full flex-col rounded-2xl p-5 ${wide ? "md:grid md:grid-cols-[auto_1fr_auto] md:items-center md:gap-x-6 md:p-7" : ""}`}
      >
        <Image
          src={`/apps/${app.slug}.png`}
          alt=""
          width={80}
          height={80}
          unoptimized
          className={`size-14 rounded-2xl ring-1 ring-black/5 ${wide ? "md:row-span-2 md:size-20" : ""}`}
        />
        <div
          className={`flex w-fit items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-bold max-md:absolute max-md:top-6 max-md:right-28 ${wide ? "md:col-start-3 md:row-start-1 md:mr-24 md:justify-self-end" : "absolute top-6 right-28"} ${app.rank === "A" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-ink"}`}
        >
          <BadgeCheck size={17} aria-hidden />
          <span>{app.score}点</span>
          <span className="ml-1 border-l border-current/20 pl-2">
            <span className="sr-only">ランク</span>
            {app.rank}
          </span>
        </div>
        <div className={wide ? "mt-4 md:col-start-2 md:row-span-2 md:row-start-1 md:mt-0" : "mt-4 flex-1"}>
          {featured && (
            <p className="mb-1 flex items-center gap-1.5 text-sm font-bold text-brand">
              <Sparkles size={16} aria-hidden />
              注目のアプリ
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-[22px] leading-8 font-bold tracking-tight">{app.name}</h3>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-muted">
              {app.category}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-medium text-muted">
            {app.tags.map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </p>
          <p className="mt-3 text-sm leading-6">{app.description}</p>
          <p className="mt-2 flex items-center gap-1.5 text-[13px] leading-5 text-muted">
            <MousePointerClick size={16} aria-hidden />
            <span>
              <span className="sr-only">始め方　</span>
              {app.gettingStarted}
            </span>
          </p>
        </div>
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-xs text-muted ${wide ? "md:col-start-3 md:row-start-2 md:flex-col md:items-end md:border-none md:pt-0" : ""}`}
        >
          <span>確認日 {checkedDate(app.checkedAt)}</span>
          <span className="flex items-center gap-1.5 text-[13px] font-bold text-brand">
            詳細を見る
            <ArrowRight size={16} aria-hidden className="transition group-hover:translate-x-1" />
          </span>
        </div>
      </Link>
      <button
        id={`bookmark-${app.slug}`}
        type="button"
        aria-pressed={saved}
        aria-label={`${app.name}${saved ? "の保存を解除" : "を保存"}`}
        onClick={(event) => onSave(event.detail === 0)}
        className={`absolute top-4 right-4 flex min-h-11 min-w-20 items-center justify-center gap-1 rounded-xl border border-line bg-white px-2 text-[13px] font-bold text-muted transition hover:border-blue-300 aria-pressed:border-blue-200 aria-pressed:bg-blue-50 aria-pressed:text-brand ${wide ? "md:top-7 md:right-7" : ""}`}
      >
        <Bookmark size={17} aria-hidden fill={saved ? "currentColor" : "none"} />
        {saved ? "保存済み" : "保存"}
      </button>
    </article>
  );
}

const tabs = ["すべて", "保存済み"] as const;

export function Directory() {
  const { saved, toggle, temporaryOnly } = useBookmarks();
  const [tab, setTab] = useState<(typeof tabs)[number]>("すべて");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("すべて");
  const [rank, setRank] = useState<"all" | "A">("all");
  const [order, setOrder] = useState<"recommended" | "score">("recommended");
  const library = tab === "保存済み";
  const emptyLibrary = library && saved.size === 0;
  const results = filterApps({ term, category, rank, order, saved: library ? saved : undefined });
  const removedIndex = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (removedIndex.current === null) return;
    const next = results[removedIndex.current] ?? results.at(-1);
    removedIndex.current = null;
    document.getElementById(next ? `bookmark-${next.slug}` : "library-reset")?.focus();
  }, [results]);

  function clearFilters() {
    setTerm("");
    setCategory("すべて");
    setRank("all");
  }

  return (
    <section id="directory" aria-labelledby="directory-heading" className="pt-9 md:pt-14">
      <div className="flex items-center gap-2.5">
        <LayoutGrid className="size-6 text-brand md:size-7" strokeWidth={2.3} aria-hidden />
        <h2
          id="directory-heading"
          className="text-[clamp(18px,5.4vw,27px)] leading-snug font-bold tracking-[-.035em]"
        >
          検証済み PWA ディレクトリ
        </h2>
      </div>
      <div className="mt-5 grid gap-3 lg:grid-cols-[auto_1fr] lg:items-center lg:gap-6">
        <div
          role="tablist"
          aria-label="マイライブラリ"
          className="grid grid-cols-2 rounded-xl bg-slate-100 p-1"
        >
          {tabs.map((label, index) => (
            <button
              type="button"
              key={label}
              role="tab"
              id={`library-tab-${index}`}
              aria-selected={tab === label}
              tabIndex={tab === label ? 0 : -1}
              aria-controls="library-panel"
              onClick={() => setTab(label)}
              onKeyDown={(event) => {
                if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
                setTab(tabs[next]);
                document.getElementById("library-tab-" + next)?.focus();
              }}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-bold text-muted aria-selected:bg-white aria-selected:text-brand aria-selected:shadow-sm"
            >
              {index === 1 && <Bookmark size={16} aria-hidden />}
              {label}
              <span className="text-xs tabular-nums">{index === 1 ? saved.size : apps.length}</span>
            </button>
          ))}
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-4 md:grid-cols-[1fr_10.5rem_11rem]">
          <label className="col-span-2 flex min-h-12 min-w-0 items-center gap-2.5 rounded-xl border border-slate-300 px-3.5 focus-within:border-brand focus-within:ring-3 focus-within:ring-blue-100 md:col-span-1">
            <Search size={19} className="text-slate-500" aria-hidden />
            <input
              type="search"
              aria-label="アプリを検索"
              placeholder="アプリ名・タグ・キーワードで検索"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              className="min-h-11 min-w-0 flex-1 text-base outline-none placeholder:text-sm focus-visible:outline-none"
            />
          </label>
          <label className="relative flex items-center">
            <span className="absolute -top-2 left-3 bg-white px-1 text-xs font-medium text-muted">
              ランク
            </span>
            <ListFilter size={17} aria-hidden className="pointer-events-none absolute left-3 text-muted" />
            <select
              aria-label="ランクで絞り込み"
              value={rank}
              onChange={(event) => setRank(event.target.value === "A" ? "A" : "all")}
              className="field min-h-12 appearance-none py-2 pr-6 pl-9 font-medium"
            >
              <option value="all">すべて</option>
              <option value="A">Aランクのみ</option>
            </select>
            <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-2 text-muted" />
          </label>
          <label className="relative flex items-center">
            <span className="absolute -top-2 left-3 bg-white px-1 text-xs font-medium text-muted">
              並び替え
            </span>
            <ArrowUpDown size={17} aria-hidden className="pointer-events-none absolute left-3 text-muted" />
            <select
              aria-label="並び替え"
              value={order}
              onChange={(event) => setOrder(event.target.value === "score" ? "score" : "recommended")}
              className="field min-h-12 appearance-none py-2 pr-6 pl-9 font-medium"
            >
              <option value="recommended">おすすめ順</option>
              <option value="score">安全スコア順</option>
            </select>
            <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-2 text-muted" />
          </label>
        </div>
      </div>
      <div className="my-4 flex flex-wrap gap-2 lg:my-5" role="group" aria-label="カテゴリ">
        {["すべて", ...categories].map((label) => (
          <button
            type="button"
            key={label}
            aria-pressed={category === label}
            onClick={() => setCategory(label)}
            className="min-h-11 rounded-full border border-line px-3 text-[13px] font-semibold text-muted transition hover:bg-blue-50 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white sm:px-5 sm:text-sm"
          >
            {label}
          </button>
        ))}
      </div>
      <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${tabs.indexOf(tab)}`}>
        <span role="status" className="sr-only">
          {results.length}件のアプリ
        </span>
        {temporaryOnly ? (
          <p role="alert" className="mb-4 text-sm text-amber-900">
            ブラウザに保存できないため、変更はこの画面でのみ有効です。
          </p>
        ) : (
          library && <p className="mb-4 text-sm text-muted">マイライブラリはこのブラウザに保存されます。</p>
        )}
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {results.map((app, index) => (
            <Card
              key={app.slug}
              app={app}
              saved={saved.has(app.slug)}
              wide={app.slug === featuredSlug && order === "recommended"}
              onSave={(keyboard) => {
                if (library && keyboard) removedIndex.current = index;
                toggle(app.slug);
              }}
            />
          ))}
        </div>
        {!results.length && (
          <div className="surface p-8 text-center">
            {emptyLibrary ? (
              <Bookmark className="mx-auto mb-3 text-brand" size={32} aria-hidden />
            ) : (
              <SearchX className="mx-auto mb-3 text-muted" size={32} aria-hidden />
            )}
            <p className="font-medium">
              {emptyLibrary ? "保存済みのアプリはありません。" : "条件に合うアプリがありません。"}
            </p>
            {emptyLibrary && (
              <p className="mt-2 text-sm leading-6 text-muted">
                気になるアプリの「保存」を押すと、ここに表示されます。
              </p>
            )}
            <button
              id="library-reset"
              type="button"
              onClick={() => {
                clearFilters();
                if (emptyLibrary) setTab("すべて");
                document.getElementById(`library-tab-${emptyLibrary ? 0 : tabs.indexOf(tab)}`)?.focus();
              }}
              className="mt-2 min-h-11 text-sm font-bold text-brand"
            >
              {emptyLibrary ? "すべてのアプリを見る" : "検索条件をクリア"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
