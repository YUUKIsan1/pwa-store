"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";
import { ArrowLeft } from "lucide-react";
import type { App } from "@/data/apps";
import type { DirectoryFilters } from "@/lib/directory";

export type DirectoryView = Required<Omit<DirectoryFilters, "saved">> & {
  tab: "おすすめ" | "すべて" | "保存済み";
  filtersOpen: boolean;
  limit?: number;
};

let pendingDetail: App["slug"] | undefined;

function replaceResults(view: DirectoryView) {
  window.history.replaceState({ ...window.history.state, storeResults: view }, "");
}

// 同じタブで一覧から詳細を開いたときだけ、一覧の履歴に検索条件を追加する。
export function rememberResults(view: DirectoryView, slug: App["slug"], collection = false) {
  replaceResults(view);
  if (collection) window.history.replaceState({ ...window.history.state, collectionScroll: window.scrollY }, "");
  pendingDetail = slug;
}

export function currentResults(): DirectoryView | undefined {
  return window.history.state?.storeResults;
}

// A router refresh can replace the current history entry. Keep only our own fields
// and merge them into the new entry without restoring any of the router's old state.
export function preserveDirectoryHistory() {
  const { href } = window.location;
  const { storeResults, storeFromResults, collectionScroll } = window.history.state ?? {};
  if (!storeResults && !storeFromResults) return;
  return () => {
    if (window.location.href !== href) return;
    const state = { ...window.history.state };
    if (storeResults) state.storeResults ??= storeResults;
    if (collectionScroll !== undefined) state.collectionScroll ??= collectionScroll;
    if (storeFromResults) state.storeFromResults ??= storeFromResults;
    window.history.replaceState(state, "");
    // The guarded list had no height during the first scroll restoration.
    // Replay it once the fresh server response has made the list visible.
    if (typeof collectionScroll === "number") {
      requestAnimationFrame(() => {
        if (window.location.href === href) window.scrollTo(0, collectionScroll);
      });
    }
  };
}

// 復元後の変更は同じ履歴に上書きし、詳細へ「進む」経路を残す。
export function updateResults(changes: Partial<DirectoryView>) {
  const previous = currentResults();
  if (previous) replaceResults({ ...previous, ...changes });
}

export function forgetResults() {
  if (!currentResults()) return;
  const state = { ...window.history.state };
  delete state.storeResults;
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
