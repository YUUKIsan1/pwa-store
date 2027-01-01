"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";
import { ArrowLeft } from "lucide-react";
import type { App } from "@/data/apps";
import type { DirectoryFilters } from "@/lib/directory";
import type { Mode } from "@/lib/metrics";

export type DirectoryView = Required<Omit<DirectoryFilters, "saved">> & {
  tab: "おすすめ" | "すべて" | "保存済み";
  filtersOpen: boolean;
  limit?: number;
};

let pendingDetail: App["slug"] | undefined;

// 同じタブで一覧から詳細を開いたときだけ、検索条件と表示位置を履歴に残す。
export function rememberResults(view: DirectoryView, slug: App["slug"]) {
  const state = { ...window.history.state, storeResults: view, collectionScroll: window.scrollY };
  window.history.replaceState(state, "");
  pendingDetail = slug;
}

export function currentResults(): DirectoryView | undefined {
  return window.history.state?.storeResults;
}

type PageNavigation = EventTarget & { currentEntry: { key: string } | null; entries(): { key: string }[] };
const positions = new Map<string, number>();

// A history traversal can precede the next scroll event. Capture its outgoing
// position without calling replaceState during navigation (which can cancel it).
export function trackDirectoryScroll(path: string) {
  const navigation = (window as Window & { navigation?: PageNavigation }).navigation;
  let timer: number;
  function leaving(event: Event) {
    // The header can open /#directory without remounting the home page.
    const key = navigation?.currentEntry?.key;
    if (!navigation || !key || !("navigationType" in event) || event.navigationType === "replace" ||
        window.location.pathname !== path || !currentResults()) return;
    const active = new Set(navigation.entries().map(item => item.key));
    for (const saved of positions.keys()) if (!active.has(saved)) positions.delete(saved);
    positions.set(key, window.scrollY);
  }
  function savePosition() {
    window.clearTimeout(timer);
    if (window.location.pathname !== path || !currentResults()) return;
    const state = window.history.state;
    if (state.collectionScroll !== window.scrollY) {
      window.history.replaceState({ ...state, collectionScroll: window.scrollY }, "");
    }
  }
  function onScroll() {
    window.clearTimeout(timer);
    timer = window.setTimeout(savePosition, 150);
  }
  // Wait for the guarded list to regain its height and the router to restore history.
  const frame = requestAnimationFrame(() => {
    if (window.location.pathname !== path) return;
    const key = navigation?.currentEntry?.key;
    const position = (key && positions.get(key)) ?? window.history.state?.collectionScroll;
    if (key) positions.delete(key);
    if (currentResults() && typeof position === "number") window.scrollTo(0, position);
    navigation?.addEventListener("navigate", leaving);
    window.addEventListener("scroll", onScroll);
    window.addEventListener("scrollend", savePosition);
  });
  return () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    navigation?.removeEventListener("navigate", leaving);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("scrollend", savePosition);
  };
}

type CollectionFilters = Pick<DirectoryView, "category" | "rank" | "order" | "free" | "noLogin">;
type CollectionSample = {
  scope: string; path: string; mode: Mode | "visit"; filters: CollectionFilters; id: string; day: number;
};

function sameFilters(a: CollectionFilters, b: CollectionFilters) {
  return a.category === b.category && a.rank === b.rank && a.order === b.order &&
    a.free === b.free && a.noLogin === b.noLogin;
}

export function collectionSample(scope: string, mode: CollectionSample["mode"], filters: CollectionFilters) {
  const sample: CollectionSample | undefined = window.history.state?.collectionSample;
  // Without a detail visit, a reload can reset filters while keeping the same history entry.
  if (sample?.scope === scope && sample.path === window.location.pathname && sample.mode === mode &&
      sample.filters && sameFilters(sample.filters, filters)) return sample;
}

export function saveCollectionSample(data: Omit<CollectionSample, "path">) {
  const sample: CollectionSample = { ...data, path: window.location.pathname };
  window.history.replaceState({ ...window.history.state, collectionSample: sample }, "");
}

// A router refresh can replace the current history entry. Keep only our own fields
// and merge them into the new entry without restoring any of the router's old state.
export function preserveDirectoryHistory() {
  const { href } = window.location;
  const { storeResults, storeFromResults, collectionScroll, collectionSample } = window.history.state ?? {};
  if (!storeResults && !storeFromResults && !collectionSample) return;
  return () => {
    if (window.location.href !== href) return;
    const state = { ...window.history.state };
    if (storeResults) state.storeResults ??= storeResults;
    if (collectionSample) state.collectionSample ??= collectionSample;
    if (collectionScroll !== undefined) state.collectionScroll ??= collectionScroll;
    if (storeFromResults) state.storeFromResults ??= storeFromResults;
    window.history.replaceState(state, "");
  };
}

// 復元後の変更は同じ履歴に上書きし、詳細へ「進む」経路を残す。
export function updateResults(view: DirectoryView, changes: Partial<DirectoryView>) {
  const previous = currentResults();
  const state = { ...window.history.state };
  if (!previous && !state.collectionSample) return;
  const next = { ...view, ...changes };
  if (view.term.trim() !== next.term.trim() || view.tab !== next.tab || !sameFilters(view, next)) {
    delete state.collectionSample;
  }
  if (previous) state.storeResults = { ...previous, ...changes };
  window.history.replaceState(state, "");
}

export function forgetResults() {
  if (!currentResults()) return;
  const state = { ...window.history.state };
  delete state.storeResults;
  delete state.collectionScroll;
  window.history.replaceState(state, "");
}

export function DirectoryBackLink({ slug }: { slug: App["slug"] }) {
  const router = useRouter();
  useLayoutEffect(() => {
    // 「進む」や詳細の再読み込み後も、一覧から開いた履歴だけを識別する。
    if (pendingDetail === slug) {
      window.history.replaceState({ ...window.history.state, storeFromResults: slug }, "");
    }
    pendingDetail = undefined;
  }, [slug]);

  return (
    <Link
      href="/#directory"
      className="inline-flex min-h-11 items-center gap-2 text-brand"
      onNavigate={(event) => {
        if (window.history.state?.storeFromResults === slug && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
    >
      <ArrowLeft size={17} aria-hidden />
      アプリ一覧に戻る
    </Link>
  );
}
