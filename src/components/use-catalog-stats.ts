"use client";

import { useLayoutEffect, useRef } from "react";
import { countActivity, parseStats, statsKey, todayJst, type Activity } from "@/lib/catalog-stats";
import { collectionSample, saveCollectionSample, type DirectoryView } from "./directory-history";
import { participationKey, type Entry } from "@/lib/metrics";
import { share } from "./participation";

function record(event: Activity) {
  try {
    const day = todayJst();
    const raw = localStorage.getItem(statsKey);
    if (raw === null) return false;
    const stats = parseStats(raw, day);
    if (!stats) {
      localStorage.removeItem(statsKey);
      return false;
    }
    if (stats.last !== day || event.view || event.search || event.click) {
      localStorage.setItem(statsKey, JSON.stringify(countActivity(stats, day, event)));
    }
    return true;
  } catch {
    // 保存を拒否したブラウザでも一覧と外部リンクはそのまま利用できる。
    return false;
  }
}

export function useCatalogStats(view: DirectoryView, empty: boolean, enabled: boolean, visible: boolean, entry?: Entry) {
  const { tab, category, rank, order, free, noLogin } = view;
  const term = view.term.trim();
  type Action = { type: "click" | "save"; slug: string };
  const action = useRef<((event: Action) => void) | null>(null);

  useLayoutEffect(() => {
    if (!visible) return;
    let counted = false;
    let clicked = false;
    const listing = tab === "すべて";
    // Keep the search text out of the sample. Editing it invalidates the ID in updateResults.
    const filters = { category, rank, order, free, noLogin };
    let shared: { key: string; day: number; id: string } | undefined;

    function observe(event?: Action) {
      if (document.hidden && !event) return;
      if (enabled) share((key, scope) => {
        const day = todayJst();
        const mode = !listing || (empty && !term) ? "visit" : empty ? "empty" : term ? "search" : "browse";
        if (shared?.key !== key) {
          const prior = entry && scope ? collectionSample(scope, mode, filters) : undefined;
          shared = prior && { key, id: prior.id, day: prior.day };
        }
        const repeat = !!shared;
        if (!shared || shared.day !== day) {
          shared = { key, day, id: shared?.id ?? crypto.randomUUID() };
          if (entry && scope) saveCollectionSample({ scope, mode, filters, id: shared.id, day });
          if (repeat && !event) return { type: "visit" };
        } else if (!event) {
          return null;
        }
        if (mode === "visit") return { type: "visit" };
        return { ...(event ?? { type: "view" }), mode, view: shared.id };
      }, entry);
      // The independent local study keeps its original timing and event definitions.
      if (entry || event?.type === "save") return;
      const click = event?.type === "click";
      // 復帰時は同じ一覧でも利用日と期限を再確認する。表示数と検索数は増やさない。
      const recorded = record({
        view: !counted && listing && !empty,
        search: !counted && listing && !!term,
        empty,
        click,
        firstClick: click && !clicked,
      });
      counted = recorded;
      clicked = recorded && (clicked || click);
    }

    // 絞り込みパネルの開閉や「さらに表示」は同じ一覧。早い起動操作は待たずに数える。
    action.current = listing && !empty ? observe : null;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(observe, 800);
    }
    function sync(event: StorageEvent) {
      if (event.key === participationKey) schedule();
      if (event.key === null || event.key === statsKey && (!event.oldValue || !event.newValue)) {
        counted = false;
        clicked = false;
        schedule();
      }
    }
    schedule();
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      action.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [tab, term, category, rank, order, free, noLogin, empty, enabled, visible, entry]);

  return (event: Action) => action.current?.(event);
}
