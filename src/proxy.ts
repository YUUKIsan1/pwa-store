import { NextResponse, type NextRequest } from "next/server";
import { apps } from "@/data/apps";
import { collections } from "@/lib/discovery";
import { pausedHeader, readListingStatus } from "@/lib/listing-status";

// Skip static icons under /apps and leave /apps/:slug/og to its route handler.
export const config = { matcher: ["/", "/badges", "/apps/:slug([^/.]+)", "/discover/:path+"] };

const documents = new Set([
  "/", "/badges", ...apps.map(app => "/apps/" + app.slug),
  ...collections.map(page => "/discover/" + page.path),
]);

const unavailable = `<!doctype html><html lang="ja"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>掲載状況を確認できません | PWA Store</title>
  <main style="max-width:36rem;margin:12vh auto;padding:1rem;font:16px/1.8 system-ui;color:#101e3c">
    <h1 style="font-size:1.4rem">掲載状況を確認できません</h1>
    <p>しばらくしてから、もう一度お試しください。</p>
    <a href="">再読み込み</a>　<a href="/policy">安全基準・ポリシー</a>
  </main></html>`;

// A page cannot change the HTTP status once Next starts streaming its HTML.
export async function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(pausedHeader);
  if (documents.has(request.nextUrl.pathname)) {
    const status = await readListingStatus();
    if (status.unavailable) {
      return new Response(request.method === "HEAD" ? null : unavailable, {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" },
      });
    }
    // Always replace client input. Forward only public IDs, never the DB rows or URLs.
    if (status.guarded) headers.set(pausedHeader, status.paused.join(",") || "-");
  }
  return NextResponse.next({ request: { headers } });
}
