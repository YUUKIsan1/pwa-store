import { listingStatus } from "@/lib/listing-status";
import { publicPaths } from "@/lib/public-pages";
import { preview, siteOrigin } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (preview) return new Response(null, { status: 404, headers });
  const status = await listingStatus();
  if (status.unavailable) {
    return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "300" } });
  }
  const entries = publicPaths(status.paused)
    .map(path => `  <url><loc>${siteOrigin}${path}</loc></url>`).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>`, { headers: { ...headers, "Content-Type": "application/xml; charset=utf-8" } });
}
