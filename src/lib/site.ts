import type { Metadata } from "next";

export const legacyOrigin = "https://pwa-store-sigma.vercel.app";
export const customOrigin = "https://getpwastore.com";

// Adding an alias in Vercel must not switch published links before TLS and routing are ready.
export function resolveOrigin(value: string | undefined) {
  if (!value || value === legacyOrigin) return legacyOrigin;
  if (value === customOrigin) return customOrigin;
  throw new Error("Invalid STORE_ORIGIN");
}

export const siteOrigin = resolveOrigin(process.env.STORE_ORIGIN);
export const preview = !!process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production";
export const noIndex = { index: false, follow: false };

export function publicMetadata(path: string, title: string, description: string, shareTitle?: string): Metadata {
  const url = siteOrigin + path;
  const image = path.startsWith("/apps/") ? url + "/og" : siteOrigin + "/og";
  const social = {
    title: shareTitle ?? (path === "/" ? title : title + " | PWA Store"),
    description,
    images: [{ url: image, width: 1200, height: 630, alt: shareTitle ?? "PWA Store" }],
  };
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    robots: preview ? noIndex : undefined,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "PWA Store", locale: "ja_JP", url, ...social },
    twitter: { card: "summary_large_image", ...social },
  };
}
