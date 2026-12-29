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
};

// 同じタブの Link.onNavigate でのみ記録する。検索語は一覧の履歴に留める。
let pendingDetail: App["slug"] | undefined;

export function rememberResults(view: DirectoryView, slug: App["slug"]) {
  window.history.replaceState({ ...window.history.state, storeResults: view }, "");
  pendingDetail = slug;
}

export function currentResults(): DirectoryView | undefined {
  return window.history.state?.storeResults;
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
