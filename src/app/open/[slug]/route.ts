import { apps } from "@/data/apps";
import { listingStatus } from "@/lib/listing-status";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const app = apps.find((entry) => entry.slug === slug);
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!app) return new Response(null, { status: 404, headers });
  const status = await listingStatus();
  if (!status.guarded || status.unavailable) return new Response("掲載状況を確認できません。", { status: 503, headers });
  // Even a link on a page opened before a suspension must check the current decision.
  const target = status.paused.includes(slug) ? "/apps/" + slug : app.url;
  return new Response(null, { status: 307, headers: { ...headers, Location: target } });
}
