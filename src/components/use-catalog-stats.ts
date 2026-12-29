"use client";

import { useLayoutEffect, useRef } from "react";
import { countActivity, parseStats, statsKey, todayJst, type Activity } from "@/lib/catalog-stats";
import type { DirectoryView } from "./directory-history";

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

export function useCatalogStats(view: DirectoryView, empty: boolean) {
  const { tab, category, rank, order, free, noLogin } = view;
  const term = view.term.trim();
  const launch = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    let counted = false;
    let clicked = false;
    const listing = tab === "すべて";

    function observe(click = false) {
      if (document.hidden && !click) return;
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
    launch.current = listing && !empty ? () => observe(true) : null;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(observe, 800);
    }
    function sync(event: StorageEvent) {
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
      launch.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [tab, term, category, rank, order, free, noLogin, empty]);

  return () => launch.current?.();
}
