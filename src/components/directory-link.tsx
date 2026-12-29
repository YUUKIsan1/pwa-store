"use client";

import Link from "next/link";

export const openDirectoryEvent = "pwa-store:open-directory";

export function DirectoryLink() {
  // 同じページ内でも Next.js に履歴管理を任せ、一覧のリセットは別途通知する。
  return (
    <Link
      href="/#directory"
      className="hidden py-3 hover:text-brand md:block"
      onNavigate={() => window.dispatchEvent(new Event(openDirectoryEvent))}
    >
      アプリ一覧
    </Link>
  );
}
