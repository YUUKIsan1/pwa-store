"use client";

import { useContext, useEffect, useRef } from "react";
import { parseStats, statsKey, todayJst } from "@/lib/catalog-stats";
import { ListingVisible } from "./listing-history";

// Only new, explicit local opt-ins include these fields. Neither signal confirms installation.
function record(field: "guideViews" | "guideClicks") {
  try {
    const raw = localStorage.getItem(statsKey);
    if (raw === null) return;
    const stats = parseStats(raw, todayJst());
    if (!stats) {
      localStorage.removeItem(statsKey);
      return;
    }
    const count = stats[field];
    if (count !== undefined) localStorage.setItem(statsKey, JSON.stringify({ ...stats, [field]: count + 1 }));
  } catch {
    // Private browsing or a full storage quota must not block the link.
  }
}

export function useGuideStats(hasSteps: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);
  const visible = useContext(ListingVisible) && hasSteps;

  useEffect(() => {
    if (!visible || !panel.current || viewed.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (viewed.current || document.hidden || !entries.some(entry => entry.intersectionRatio >= 0.5)) return;
      viewed.current = true;
      record("guideViews");
      observer.disconnect();
    }, { threshold: 0.5 });
    function sync() {
      observer.disconnect();
      if (!document.hidden && !viewed.current && panel.current) observer.observe(panel.current);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      observer.disconnect();
    };
  }, [visible]);

  function click() {
    if (visible) record("guideClicks");
  }

  return { panel, click };
}
