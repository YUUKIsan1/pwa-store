import { apps, type App } from "@/data/apps";
import { observations } from "@/data/app-details";
import { verifiedUsage } from "@/data/usage";
import { listingStatus } from "@/lib/listing-status";

export const dynamic = "force-dynamic";

// The URL can select a kind of link, never supply its destination.
function destination(app: App, params: URLSearchParams) {
  const sources = params.getAll("source");
  if (!sources.length) return app.url;
  if (sources.length !== 1) return;
  if (sources[0] === "usage") return verifiedUsage[app.slug]?.source;
  if (sources[0] === "screen") return observations[app.slug]?.screen?.source;
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const app = apps.find((entry) => entry.slug === slug);
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const url = app && destination(app, new URL(request.url).searchParams);
  if (!url) return new Response(null, { status: 404, headers });
  const status = await listingStatus();
  if (!status.guarded || status.unavailable) return new Response("掲載状況を確認できません。", { status: 503, headers });
  // Even a link on a page opened before a suspension must check the current decision.
  const target = status.paused.includes(slug) ? "/apps/" + slug : url;
  return new Response(null, { status: 307, headers: { ...headers, Location: target } });
}
