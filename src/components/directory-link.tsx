"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function DirectoryLink() {
  const className = "hidden py-3 hover:text-brand md:block";
  // 同じページ内では通常のアンカーにして、一覧側で hashchange を受け取る。
  return usePathname() === "/" ? (
    <a href="#directory" className={className}>アプリ一覧</a>
  ) : (
    <Link href="/#directory" className={className}>アプリ一覧</Link>
  );
}
