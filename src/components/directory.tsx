"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Bookmark, Search, SearchX, SlidersHorizontal } from "lucide-react";
import { apps, categories, featuredSlug, type App } from "@/data/apps";
import { filterApps } from "@/lib/directory";
import { AppCard } from "./app-card";
import { openDirectoryEvent } from "./directory-link";
import { useBookmarks } from "./use-bookmarks";

const tabs = ["おすすめ", "すべて", "保存済み"] as const;
type Tab = (typeof tabs)[number];
const picks = ["excalidraw", "photopea", featuredSlug] as const satisfies readonly App["slug"][];

export function Directory() {
  const { saved, toggle, temporaryOnly } = useBookmarks();
  const [tab, setTab] = useState<Tab>("おすすめ");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("すべて");
  const [rank, setRank] = useState<"all" | "A">("all");
  const [order, setOrder] = useState<"recommended" | "score">("recommended");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const library = tab === "保存済み";
  const emptyLibrary = library && saved.size === 0;
  const results = filterApps({ term, category, rank, order, saved: library ? saved : undefined });
  const cover = tab === "おすすめ" && results.find((app) => app.slug === "squoosh");
  const filtersActive = category !== "すべて" || rank !== "all" || order !== "recommended";
  const removedIndex = useRef<number | null>(null);

  function clearFilters() {
    setTerm("");
    setCategory("すべて");
    setRank("all");
    setOrder("recommended");
  }

  // ヘッダーや詳細から一覧を開くときは、検索・絞り込みを解除して全件表示へ。
  useLayoutEffect(() => {
    function openDirectory() {
      clearFilters();
      setFiltersOpen(false);
      setTab("すべて");
    }
    function syncHash() {
      if (window.location.hash === "#directory") openDirectory();
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    window.addEventListener(openDirectoryEvent, openDirectory);
    return () => {
      window.removeEventListener("hashchange", syncHash);
      window.removeEventListener(openDirectoryEvent, openDirectory);
    };
  }, []);

  useLayoutEffect(() => {
    if (removedIndex.current === null) return;
    const next = results[removedIndex.current] ?? results.at(-1);
    removedIndex.current = null;
    document.getElementById(next ? `bookmark-${next.slug}` : "library-reset")?.focus();
  }, [results]);

  function selectTab(next: Tab) {
    if (next !== "すべて" && window.location.hash === "#directory") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (next === "おすすめ") {
      clearFilters();
      setFiltersOpen(false);
    }
    setTab(next);
    document.getElementById(`library-tab-${tabs.indexOf(next)}`)?.focus();
  }

  function searchCatalog() {
    if (tab === "おすすめ") setTab("すべて");
  }

  return (
    <section id="directory" aria-labelledby="directory-heading" className="pt-5 md:pt-10">
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
        <h1 id="directory-heading" className="text-[23px] leading-snug font-extrabold tracking-[-.04em] md:text-[32px]">
          すぐに使えるWebアプリ
        </h1>
        <div className="flex min-w-0 gap-2 lg:w-1/2">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-mist px-3.5 focus-within:ring-2 focus-within:ring-brand max-[360px]:gap-1.5 max-[360px]:px-2">
            <Search size={19} className="text-muted" aria-hidden />
            <input
              type="search"
              aria-label="アプリを検索"
              placeholder="写真を軽くしたい、図を描きたい…"
              value={term}
              onChange={(event) => {
                searchCatalog();
                setTerm(event.target.value);
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-sm focus-visible:outline-none max-[360px]:placeholder:text-xs"
            />
          </label>
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="directory-filters"
            aria-label="絞り込み"
            onClick={() => setFiltersOpen(!filtersOpen)}
            className={`flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition hover:border-brand sm:px-4 ${filtersOpen || filtersActive ? "border-brand bg-wash text-brand" : "border-line"}`}
          >
            <SlidersHorizontal size={19} aria-hidden />
            <span className="hidden sm:inline">絞り込み</span>
          </button>
        </div>
      </div>
      <div role="tablist" aria-label="マイライブラリ" className="mt-2 mb-4 flex justify-between gap-1 border-b border-line sm:mt-4 sm:mb-6 sm:justify-start sm:gap-8">
        {tabs.map((label, index) => (
          <button
            type="button"
            key={label}
            role="tab"
            id={`library-tab-${index}`}
            aria-selected={tab === label}
            tabIndex={tab === label ? 0 : -1}
            aria-controls="library-panel"
            onClick={() => selectTab(label)}
            onKeyDown={(event) => {
              if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const step = event.key === "ArrowRight" ? 1 : -1;
              const next = (index + step + tabs.length) % tabs.length;
              selectTab(event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : tabs[next]);
            }}
            className="-mb-px flex min-h-12 items-center justify-center gap-1 border-b-[3px] border-transparent px-1 text-[13px] font-semibold text-muted hover:text-brand aria-selected:border-brand aria-selected:text-brand sm:gap-2 sm:text-sm"
          >
            {label === "保存済み" && <Bookmark size={15} aria-hidden />}
            {label}
            {label !== "おすすめ" && (
              <span className="text-xs tabular-nums">{label === "保存済み" ? saved.size : apps.length}</span>
            )}
          </button>
        ))}
      </div>
      <div id="directory-filters" hidden={!filtersOpen} className="mb-5 rounded-2xl bg-mist p-4">
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="カテゴリ">
          {["すべて", ...categories].map((label) => (
            <button
              type="button"
              key={label}
              aria-pressed={category === label}
              onClick={() => {
                searchCatalog();
                setCategory(label);
              }}
              className="min-h-11 rounded-full border border-line px-3 text-[13px] font-semibold hover:border-brand aria-pressed:border-transparent aria-pressed:bg-[#2456db] aria-pressed:text-white sm:px-4"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
          <label className="grid gap-1 text-xs text-muted">
            ランク
            <select
              aria-label="ランクで絞り込み"
              value={rank}
              onChange={(event) => {
                searchCatalog();
                setRank(event.target.value === "A" ? "A" : "all");
              }}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-mist px-2 text-sm font-medium text-ink sm:w-48"
            >
              <option value="all">すべて</option>
              <option value="A">Aランクのみ</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            並び替え
            <select
              aria-label="並び替え"
              value={order}
              onChange={(event) => {
                searchCatalog();
                setOrder(event.target.value === "score" ? "score" : "recommended");
              }}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-mist px-2 text-sm font-medium text-ink sm:w-48"
            >
              <option value="recommended">おすすめ順</option>
              <option value="score">安全スコア順</option>
            </select>
          </label>
          <button className="col-span-2 min-h-11 font-semibold text-brand sm:px-3" onClick={clearFilters}>
            条件をリセット
          </button>
        </div>
      </div>
      <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${tabs.indexOf(tab)}`}>
        {temporaryOnly ? (
          <p role="alert" className="mb-4 text-sm text-amber-700 dark:text-amber-300">
            ブラウザに保存できないため、変更はこの画面でのみ有効です。
          </p>
        ) : (
          library && <p className="mb-4 text-sm text-muted">マイライブラリはこのブラウザに保存されます。</p>
        )}
        {cover ? (
          <div className="grid items-center gap-5 md:gap-7 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
            <AppCard app={cover} variant="cover" saved={saved.has(cover.slug)} onSave={() => toggle(cover.slug)} />
            <section aria-labelledby="picked-tools">
              <h2 id="picked-tools" className="mb-0.5 text-lg font-bold tracking-tight sm:text-[21px]">おすすめのツール</h2>
              <div className="divide-y divide-line">
                {picks.map((slug) => {
                  const app = results.find((entry) => entry.slug === slug);
                  return app && (
                    <AppCard key={slug} app={app} variant="pick" saved={saved.has(slug)} onSave={() => toggle(slug)} />
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => selectTab("すべて")}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              >
                全{apps.length}件を見る <ArrowRight size={16} aria-hidden />
              </button>
            </section>
          </div>
        ) : (
          <>
            <p role="status" className="mb-3 text-sm font-semibold text-muted">
              {term.trim() && "検索結果　"}{results.length}件のアプリ
            </p>
            <div className="grid gap-3 md:grid-cols-2 md:gap-5">
              {results.map((app, index) => (
                <AppCard
                  key={app.slug}
                  app={app}
                  variant="listing"
                  saved={saved.has(app.slug)}
                  onSave={(keyboard) => {
                    if (library && keyboard) removedIndex.current = index;
                    toggle(app.slug);
                  }}
                />
              ))}
            </div>
          </>
        )}
        {!results.length && (
          <div className="rounded-2xl border border-line p-8 text-center">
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
                気になるアプリのブックマークを押すと、ここに表示されます。
              </p>
            )}
            <button
              id="library-reset"
              type="button"
              onClick={() => {
                clearFilters();
                selectTab(emptyLibrary ? "すべて" : tab);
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
