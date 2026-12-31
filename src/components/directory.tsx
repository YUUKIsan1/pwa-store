"use client";

import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Bookmark, Check, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { featuredSlug, type App } from "@/data/apps";
import { filterApps, pageSize, publishedIndex } from "@/lib/directory";
import { selectApps, type Collection } from "@/lib/discovery";
import { AppCard } from "./app-card";
import { currentResults, forgetResults, rememberResults, trackCollectionScroll, updateResults, type DirectoryView } from "./directory-history";
import { openDirectoryEvent } from "./directory-link";
import { useCatalogStats } from "./use-catalog-stats";
import { useBookmarks } from "./use-bookmarks";
import { ListingVisible } from "./listing-history";

const tabs = ["おすすめ", "すべて", "保存済み"] as const;
const defaults = {
  term: "", category: "すべて", rank: "all", order: "recommended", noLogin: false, free: false,
} as const;
const conditions = [
  ["noLogin", "ログイン不要"],
  ["free", "無料"],
] as const;
const picks = ["excalidraw", "photopea", featuredSlug] as const satisfies readonly App["slug"][];

export function Directory({ paused, guarded, children, collection, metricsEnabled = false }: {
  paused: string[]; guarded: boolean; children?: ReactNode; collection?: Collection; metricsEnabled?: boolean;
}) {
  const catalog = useMemo(() => {
    const published = publishedIndex(paused);
    return collection ? selectApps(collection, published) : published;
  }, [paused, collection]);
  const categories = [...new Set(catalog.map(({ app }) => app.category))];
  const { saved: bookmarks, toggle, temporaryOnly } = useBookmarks();
  // Keep suspended bookmarks on disk so that restoration doesn't lose a user's saved app.
  const saved = new Set([...bookmarks].filter((slug) => !paused.includes(slug)));
  const [view, setView] = useState<DirectoryView>({ ...defaults, tab: collection ? "すべて" : "おすすめ", filtersOpen: false });
  const { tab, term, category, rank, order, filtersOpen, limit = pageSize } = view;
  const library = tab === "保存済み";
  const emptyLibrary = library && saved.size === 0;
  const results = filterApps({ ...view, saved: library ? saved : undefined }, catalog);
  const listingVisible = useContext(ListingVisible);
  const collectionPath = collection?.path;
  const activity = useCatalogStats(view, results.length === 0, metricsEnabled && catalog.length > 0, listingVisible, collection?.entry);
  const visible = results.slice(0, limit);
  const remaining = results.length - visible.length;
  const cover = tab === "おすすめ" && results.find((app) => app.slug === "squoosh");
  const recommended = tab === "おすすめ" ? picks.flatMap((slug) => results.filter((app) => app.slug === slug)) : [];
  const active: { label: string; reset: Partial<DirectoryView> }[] = [];
  if (category !== "すべて") active.push({ label: category, reset: { category: defaults.category } });
  if (rank === "A") active.push({ label: "Aランクのみ", reset: { rank: defaults.rank } });
  if (order === "score") active.push({ label: "安全スコア順", reset: { order: defaults.order } });
  for (const [key, label] of conditions) {
    if (view[key]) active.push({ label, reset: { [key]: false } });
  }
  const filtersActive = active.length > 0;
  const firstNewCard = useRef<string | null>(null);
  const removedIndex = useRef<number | null>(null);

  function update(changes: Partial<DirectoryView>) {
    updateResults(view, changes);
    setView((previous) => ({ ...previous, ...changes }));
  }

  // 詳細からの履歴移動は復元し、ヘッダーと直リンクからは全件を表示する。
  useLayoutEffect(() => {
    function openDirectory() {
      if (collectionPath) return;
      forgetResults();
      setView({ ...defaults, tab: "すべて", filtersOpen: false });
    }
    function syncHistory() {
      if (window.location.pathname !== (collectionPath ? "/discover/" + collectionPath : "/")) return;
      const restored = currentResults();
      if (restored) setView(restored);
      else if (window.location.hash === "#directory") openDirectory();
    }
    syncHistory();
    window.addEventListener("popstate", syncHistory);
    window.addEventListener("hashchange", syncHistory);
    window.addEventListener(openDirectoryEvent, openDirectory);
    return () => {
      window.removeEventListener("popstate", syncHistory);
      window.removeEventListener("hashchange", syncHistory);
      window.removeEventListener(openDirectoryEvent, openDirectory);
    };
  }, [collectionPath]);

  useLayoutEffect(() => {
    if (collectionPath && listingVisible) return trackCollectionScroll("/discover/" + collectionPath);
  }, [collectionPath, listingVisible]);

  useLayoutEffect(() => {
    if (firstNewCard.current) {
      document.getElementById(firstNewCard.current)?.focus();
      firstNewCard.current = null;
    }
    if (removedIndex.current === null) return;
    const next = visible[removedIndex.current] ?? visible.at(-1);
    removedIndex.current = null;
    document.getElementById(next ? `bookmark-${next.slug}` : "library-reset")?.focus();
  }, [visible]);

  function selectTab(next: DirectoryView["tab"], reset = false) {
    if (next !== "すべて" && window.location.hash === "#directory") {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    update({
      ...(next === "おすすめ" || reset ? defaults : {}),
      tab: next,
      limit: pageSize,
      filtersOpen: next !== "おすすめ" && filtersOpen,
    });
    document.getElementById(`library-tab-${tabs.indexOf(next)}`)?.focus();
  }

  function searchCatalog(filters: Partial<DirectoryView>) {
    update({ ...filters, limit: pageSize, tab: library ? "保存済み" : "すべて" });
  }

  return (
    <section id="directory" aria-labelledby="directory-heading" className="pt-5 md:pt-10">
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
        {!collection && <h1 id="directory-heading" className="text-[23px] leading-snug font-extrabold tracking-[-.04em] md:text-[32px]">
          すぐに使えるWebアプリ
        </h1>}
        <div className={collection ? "mb-4 flex w-full min-w-0 gap-2" : "flex min-w-0 gap-2 lg:w-1/2"}>
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-mist px-3.5 focus-within:ring-2 focus-within:ring-brand max-[360px]:gap-1.5 max-[360px]:px-2">
            <Search size={19} className="text-muted" aria-hidden />
            <input
              id="directory-search"
              type="search"
              aria-label="アプリを検索"
              placeholder={collection ? "この一覧から検索" : "写真を軽くしたい、図を描きたい…"}
              value={term}
              onChange={(event) => searchCatalog({ term: event.target.value })}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-sm focus-visible:outline-none max-[360px]:placeholder:text-xs"
            />
          </label>
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="directory-filters"
            aria-label="絞り込み"
            onClick={() => update({ filtersOpen: !filtersOpen })}
            className={`flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition hover:border-brand sm:px-4 ${filtersOpen || filtersActive ? "border-brand bg-wash text-brand" : "border-line"}`}
          >
            <SlidersHorizontal size={19} aria-hidden />
            <span className="hidden sm:inline">絞り込み</span>
          </button>
        </div>
      </div>
      {!collection && <div role="tablist" aria-label="マイライブラリ" className="mt-2 mb-4 flex justify-between gap-1 border-b border-line sm:mt-4 sm:mb-6 sm:justify-start sm:gap-8">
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
              <span className="text-xs tabular-nums">{label === "保存済み" ? saved.size : catalog.length}</span>
            )}
          </button>
        ))}
      </div>}
      <div id="directory-filters" hidden={!filtersOpen} className="mb-5 rounded-2xl bg-mist p-4">
        {(!collection || categories.length > 1 || category !== "すべて") && <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="カテゴリ">
          {["すべて", ...categories].map((label) => (
            <button
              type="button"
              key={label}
              aria-pressed={category === label}
              onClick={() => searchCatalog({ category: label })}
              className="min-h-11 rounded-full border border-line px-3 text-[13px] font-semibold hover:border-brand aria-pressed:border-transparent aria-pressed:bg-[#2456db] aria-pressed:text-white sm:px-4"
            >
              {label}
            </button>
          ))}
        </div>}
        <div role="group" aria-label="利用条件" className="mb-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {conditions.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view[key]}
              onClick={() => searchCatalog({ [key]: !view[key] })}
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line px-3 text-[13px] font-semibold hover:border-brand aria-pressed:border-transparent aria-pressed:bg-[#2456db] aria-pressed:text-white sm:px-4"
            >
              {view[key] && <Check size={15} aria-hidden />}
              {label}
            </button>
          ))}
          <p className="text-xs leading-5 text-muted sm:ml-2">基本機能の利用条件を確認できたアプリに絞ります。</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
          <label className="grid gap-1 text-xs text-muted">
            ランク
            <select
              aria-label="ランクで絞り込み"
              value={rank}
              onChange={(event) => searchCatalog({ rank: event.target.value === "A" ? "A" : "all" })}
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
              onChange={(event) => searchCatalog({ order: event.target.value === "score" ? "score" : "recommended" })}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-mist px-2 text-sm font-medium text-ink sm:w-48"
            >
              <option value="recommended">{collection?.entry === "new" ? "掲載日の新しい順" : "おすすめ順"}</option>
              <option value="score">安全スコア順</option>
            </select>
          </label>
          <button className="col-span-2 min-h-11 font-semibold text-brand sm:px-3" onClick={() => update({ ...defaults, limit: pageSize })}>
            条件をリセット
          </button>
        </div>
      </div>
      {!filtersOpen && filtersActive && (
        <div className="mb-3 flex flex-wrap gap-x-2" role="group" aria-label="適用中の条件">
          {active.map(({ label, reset }) => (
            <button
              type="button"
              key={label}
              aria-label={`${label}を解除`}
              className="flex min-h-11 items-center text-xs font-semibold text-brand"
              onClick={() => update({ ...reset, limit: pageSize })}
            >
              <span className="inline-flex items-center gap-1.5 rounded-full bg-wash px-3 py-2">
                {label} <X size={14} aria-hidden />
              </span>
            </button>
          ))}
        </div>
      )}
      <div id="library-panel" role={collection ? undefined : "tabpanel"} aria-labelledby={collection ? undefined : `library-tab-${tabs.indexOf(tab)}`}>
        {temporaryOnly ? (
          <p role="alert" className="mb-4 text-sm text-amber-700 dark:text-amber-300">
            ブラウザに保存できないため、変更はこの画面でのみ有効です。
          </p>
        ) : (
          library && <p className="mb-4 text-sm text-muted">マイライブラリはこのブラウザに保存されます。</p>
        )}
        {library && bookmarks.size > saved.size && (
          <p className="mb-4 text-sm text-muted">掲載停止中のアプリは非表示です。掲載が再開すると保存済みに戻ります。</p>
        )}
        {cover || recommended.length ? (
          <div className={cover ? "grid items-center gap-5 md:gap-7 lg:grid-cols-[1.25fr_1fr] lg:gap-10" : "mx-auto max-w-2xl"}>
            {cover && <AppCard guarded={guarded} app={cover} variant="cover" saved={saved.has(cover.slug)} onSave={() => toggle(cover.slug)} />}
            <section aria-labelledby="picked-tools">
              <h2 id="picked-tools" className="mb-0.5 text-lg font-bold tracking-tight sm:text-[21px]">おすすめのツール</h2>
              <div className="divide-y divide-line">
                {recommended.map((app) => (
                  <AppCard guarded={guarded} key={app.slug} app={app} variant="pick" saved={saved.has(app.slug)} onSave={() => toggle(app.slug)} />
                ))}
              </div>
              <button
                type="button"
                onClick={() => selectTab("すべて")}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              >
                全{catalog.length}件を見る <ArrowRight size={16} aria-hidden />
              </button>
            </section>
          </div>
        ) : (
          <>
            <p role="status" className="mb-3 text-sm font-semibold text-muted">
              {term.trim() && "検索結果　"}{results.length}件のアプリ
            </p>
            <div className="grid gap-3 md:grid-cols-2 md:gap-5">
              {visible.map((app, index) => (
                <AppCard
                  key={app.slug}
                  app={app}
                  guarded={guarded}
                  variant="listing"
                  onLaunch={() => activity({ type: "click", slug: app.slug })}
                  showDates={collection?.entry === "new"}
                  reason={collection?.reasons?.[app.slug]}
                  onDetails={() => rememberResults(view, app.slug, !!collection)}
                  saved={saved.has(app.slug)}
                  onSave={(keyboard) => {
                    if (library && keyboard) removedIndex.current = index;
                    if (toggle(app.slug)) activity({ type: "save", slug: app.slug });
                  }}
                />
              ))}
            </div>
            {remaining > 0 && (
              <button
                type="button"
                className="mx-auto mt-5 flex min-h-11 items-center rounded-full bg-wash px-6 text-sm font-bold text-brand"
                onClick={() => {
                  firstNewCard.current = `detail-${results[limit].slug}`;
                  update({ limit: limit + pageSize });
                }}
              >
                さらに{Math.min(pageSize, remaining)}件を表示
              </button>
            )}
          </>
        )}
        {collection && !catalog.length ? (
          <p className="rounded-2xl bg-mist p-6 text-center text-sm">現在、この一覧で公開中のアプリはありません。</p>
        ) : !results.length && (
          <div className="rounded-2xl border border-line p-8 text-center">
            {emptyLibrary ? (
              <Bookmark className="mx-auto mb-3 text-brand" size={32} aria-hidden />
            ) : (
              <SearchX className="mx-auto mb-3 text-muted" size={32} aria-hidden />
            )}
            <p className="font-medium">
              {emptyLibrary ? (bookmarks.size ? "現在表示できる保存済みアプリはありません。" : "保存済みのアプリはありません。") : "条件に合うアプリがありません。"}
            </p>
            {emptyLibrary ? (
              <p className="mt-2 text-sm leading-6 text-muted">
                気になるアプリのブックマークを押すと、ここに表示されます。
              </p>
            ) : (
              <SearchSuggestions
                index={catalog}
                term={term}
                filtersActive={filtersActive}
                saved={library ? saved : undefined}
                onSearch={(suggestion) => {
                  searchCatalog({ ...defaults, term: suggestion, filtersOpen: false });
                  document.getElementById("directory-search")?.focus();
                }}
              />
            )}
            <button
              id="library-reset"
              type="button"
              onClick={() => selectTab(emptyLibrary ? "すべて" : tab, true)}
              className="mt-2 min-h-11 text-sm font-bold text-brand"
            >
              {emptyLibrary ? "すべてのアプリを見る" : "検索条件をクリア"}
            </button>
          </div>
        )}
      </div>
      {tab === "おすすめ" && children}
    </section>
  );
}

function SearchSuggestions({
  index, term, filtersActive, saved, onSearch,
}: {
  index: ReturnType<typeof publishedIndex>;
  term: string;
  filtersActive: boolean;
  saved?: ReadonlySet<string>;
  onSearch: (term: string) => void;
}) {
  const relaxed = filtersActive && term.trim() ? filterApps({ term, saved }, index).length : 0;
  const choices = saved
    ? index.filter(({ app }) => saved.has(app.slug)).map(({ app }) => app.keywords[0])
    : ["写真を軽くしたい", "お絵描き", "メモを取りたい"].filter((term) => filterApps({ term }, index).length);
  const suggestions = [...new Set(choices)].filter((choice) => choice !== term.trim()).slice(0, 3);

  return (
    <>
      {relaxed > 0 && (
        <button type="button" className="mt-4 min-h-11 rounded-xl bg-[#2456db] px-4 text-sm font-bold text-white hover:bg-[#1745bf]" onClick={() => onSearch(term)}>
          絞り込みを外して{relaxed}件を表示
        </button>
      )}
      {suggestions.length > 0 && (
        <>
          <p className="mt-3 text-sm leading-6 text-muted">
            {filtersActive ? "絞り込みを外して、別の目的で探す" : "こんな言葉で探してみませんか？"}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {suggestions.map((suggestion) => (
              <button
                type="button"
                key={suggestion}
                className="min-h-11 rounded-full bg-wash px-4 text-sm font-semibold text-brand hover:bg-brand/20"
                onClick={() => onSearch(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
