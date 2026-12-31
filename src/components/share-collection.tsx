"use client";

import { Link2 } from "lucide-react";
import { useState } from "react";
import { useOrigin } from "./share-badge";

export function ShareCollection({ path }: { path: string }) {
  const origin = useOrigin();
  const [notice, setNotice] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL("/discover/" + path, origin).href);
      setNotice("コピーしました");
    } catch {
      setNotice("アドレスバーからURLをコピーしてください");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <span role="status" className="text-xs text-muted">{notice}</span>
      <button type="button" className="inline-flex min-h-11 items-center gap-1" onClick={copy}>
        <Link2 size={17} aria-hidden />URLをコピー
      </button>
    </div>
  );
}
