import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { Plus } from "lucide-react";
import { DirectoryLink } from "@/components/directory-link";
import { ServiceWorkerRegistration } from "@/components/sw-register";
import { OriginNotice } from "@/components/origin-notice";
import { legacyOrigin, siteOrigin } from "@/lib/site";
import mark from "./icon.svg";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PWA Store | すぐに使えるWebアプリ", template: "%s | PWA Store" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" data-store-origin={process.env.STORE_ORIGIN || process.env.VERCEL_ENV ? siteOrigin : undefined}>
      <body className="flex min-h-dvh flex-col">
        <ServiceWorkerRegistration />
        <header className="border-b border-line">
          <div className="wrap flex h-16 items-center justify-between md:h-[76px]">
            <Link
              href="/"
              className="flex min-h-11 items-center gap-1.5 text-[19px] font-extrabold tracking-[-.045em] sm:gap-2 sm:text-[25px]"
            >
              <Image src={mark} alt="" width={37} height={37} className="size-7 sm:size-[37px]" unoptimized />
              PWA Store
            </Link>
            <nav aria-label="メイン" className="flex items-center gap-3 text-xs font-semibold sm:gap-7 sm:text-sm">
              <DirectoryLink />
              <Link href="/#about" className="hidden py-3 hover:text-brand md:block">
                安全性について
              </Link>
              <Link href="/check" className="inline-flex min-h-11 items-center hover:text-brand">
                URL診断
              </Link>
              <Link
                href="/submit"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl px-1 text-brand transition hover:bg-brand/5 sm:gap-1.5 sm:border sm:border-brand/35 sm:px-5"
              >
                <Plus size={17} aria-hidden className="max-[360px]:hidden" />
                掲載を申請
              </Link>
            </nav>
          </div>
        </header>
        {siteOrigin !== legacyOrigin && <OriginNotice previous={legacyOrigin} current={siteOrigin} />}
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <div className="wrap flex flex-wrap items-center justify-between gap-x-4 py-5 text-xs text-muted">
            <span>© PWA Store</span>
            <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4">
              <Link className="py-4 hover:text-brand" href="/#about">
                安全性について
              </Link>
              <Link className="py-4 hover:text-brand" href="/policy">
                安全基準・ポリシー
              </Link>
              <Link className="min-w-11 py-4 text-center hover:text-brand" href="/report">
                通報
              </Link>
              <Link className="py-4 hover:text-brand" href="/submit">
                掲載申請
              </Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
