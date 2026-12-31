"use client";

import { useRouter } from "next/navigation";
import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { listingStatus } from "@/lib/listing-status";
import { preserveDirectoryHistory } from "./directory-history";

type Props = { status: Awaited<ReturnType<typeof listingStatus>>; children: ReactNode };

export const ListingVisible = createContext(true);

// The router can restore an earlier server response without contacting the server.
// Track that response by identity, so identical results from a fresh read still count as fresh.
const displayed = new WeakSet<Props["status"]>();

export function ListingHistory({ status, children }: Props) {
  if (!status.guarded) return children;
  return <GuardedView status={status}>{children}</GuardedView>;
}

function GuardedView({ status, children }: Props) {
  const router = useRouter();
  const [stale, setStale] = useState<Props["status"] | null>(null);
  const restoreHistory = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    function recheck() {
      restoreHistory.current = preserveDirectoryHistory();
      setStale(status);
      router.refresh();
    }
    function onShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }
    if (displayed.has(status)) {
      recheck();
    } else {
      displayed.add(status);
      restoreHistory.current?.();
      restoreHistory.current = undefined;
    }
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [router, status]);

  // Keep the directory mounted to preserve filters, history state and temporary saves.
  return (
    <>
      {stale === status && <p role="status" className="wrap py-12 text-center">掲載状況を確認しています…</p>}
      <div hidden={stale === status}>
        <ListingVisible value={stale !== status}>{children}</ListingVisible>
      </div>
    </>
  );
}
