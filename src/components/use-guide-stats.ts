"use client";

import { useContext, useEffect, useRef } from "react";
import { parseStats, statsKey, todayJst } from "@/lib/catalog-stats";
import { ListingVisible } from "./listing-history";

// Only new, explicit local opt-ins include these fields. Neither signal confirms installation.
function record(field: "guideViews" | "guideClicks") {
  try {
    const raw = localStorage.getItem(statsKey);
    if (raw === null) return false;
    const stats = parseStats(raw, todayJst());
    if (!stats) {
      localStorage.removeItem(statsKey);
      return false;
    }
    const count = stats[field];
    if (count === undefined) return false;
    localStorage.setItem(statsKey, JSON.stringify({ ...stats, [field]: count + 1 }));
    return true;
  } catch {
    // Private browsing or a full storage quota must not block the link.
    return false;
  }
}

export function useGuideStats(hasSteps: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);
  const visible = useContext(ListingVisible) && hasSteps;

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (viewed.current || document.hidden || !entries.some(entry => entry.intersectionRatio >= 0.5)) return;
      if (record("guideViews")) {
        viewed.current = true;
        observer.disconnect();
      }
    }, { threshold: 0.5 });
    function sync() {
      observer.disconnect();
      if (visible && !document.hidden && !viewed.current && panel.current) observer.observe(panel.current);
    }
    // Track consent changes even on the "other" tab. Counter updates keep the same opt-in.
    function onStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== statsKey) return;
      if (event.oldValue !== null && event.newValue !== null) return;
      viewed.current = false;
      sync();
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", sync);
      observer.disconnect();
      observer.takeRecords();
    };
  }, [visible]);

  function click() {
    if (visible) record("guideClicks");
  }

  return { panel, click };
}
