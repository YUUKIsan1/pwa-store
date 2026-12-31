"use client";

import { Link2 } from "lucide-react";
import { useState } from "react";
import { useOrigin } from "./share-badge";

export function ShareCollection({ path }: { path: string }) {
  const origin = useOrigin();
  const url = origin ? new URL("/discover/" + path, origin).href : "";
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2">
      <span role="status" className="text-xs text-muted">
        {status === "copied" && "コピーしました"}
        {status === "manual" && "下のURLを選択してコピーしてください。"}
      </span>
      <button type="button" disabled={!url} className="inline-flex min-h-11 items-center gap-1" onClick={copy}>
        <Link2 size={17} aria-hidden />URLをコピー
      </button>
      {status === "manual" && (
        <input aria-label="一覧の共有URL" className="field basis-full" value={url} readOnly
          onFocus={event => event.currentTarget.select()} />
      )}
    </div>
  );
}
