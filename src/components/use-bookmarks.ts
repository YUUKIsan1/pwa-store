"use client";

import { useSyncExternalStore, useState } from "react";
import { apps, type App } from "@/data/apps";

const key = "pwa-store:bookmarks:v1";
const changed = "pwa-store:bookmarks-changed";
const known = new Set<string>(apps.map((app) => app.slug));

export function parseBookmarks(raw: string | null): Set<string> {
  if (!raw || raw.length > 4096) return new Set();
  try {
    const entries: unknown = JSON.parse(raw);
    if (Array.isArray(entries)) {
      return new Set(entries.filter((slug) => typeof slug === "string" && known.has(slug)));
    }
  } catch {
    // 破損したデータは次の保存時に置き換える。
  }
  return new Set();
}

export function toggleBookmark(shown: ReadonlySet<string>, latest: string | null, slug: App["slug"]) {
  // クリック時の表示で保存・解除を決め、ほかのアプリには別タブでの変更を反映する。
  const next = latest === null ? new Set(shown) : parseBookmarks(latest);
  if (shown.has(slug)) next.delete(slug);
  else next.add(slug);
  return next;
}

function readBookmarks() {
  try {
    return window.localStorage.getItem(key) ?? "[]";
  } catch {
    return null;
  }
}

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changed, notify);
  };
}

export function useBookmarks() {
  const raw = useSyncExternalStore(subscribe, readBookmarks, () => "[]");
  const [temporary, setTemporary] = useState<Set<string> | null>(null);
  const saved = temporary ?? parseBookmarks(raw);

  function toggle(slug: App["slug"]) {
    const latest = temporary === null ? readBookmarks() : null;
    const next = toggleBookmark(saved, latest, slug);
    if (latest === null) {
      setTemporary(next);
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      setTemporary(next);
      return;
    }
    window.dispatchEvent(new Event(changed));
    return !parseBookmarks(latest).has(slug) && next.has(slug);
  }

  return { saved, toggle, temporaryOnly: temporary !== null || raw === null };
}
