"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const reopenDirectoryEvent = "pwa-store:reopen-directory";

export function DirectoryLink() {
  const className = "hidden py-3 hover:text-brand md:block";
  return usePathname() === "/" ? (
    <a
      href="#directory"
      className={className}
      onClick={(event) => {
        // 同じハッシュを開き直しても hashchange は発生しない。
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        if (window.location.hash === "#directory") window.dispatchEvent(new Event(reopenDirectoryEvent));
      }}
    >
      アプリ一覧
    </a>
  ) : (
    <Link href="/#directory" className={className}>アプリ一覧</Link>
  );
}
