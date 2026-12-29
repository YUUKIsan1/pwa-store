import { apps } from "@/data/apps";
import checks from "@/data/checks.json";
import { listingStatus } from "@/lib/listing-status";
import { lastCheck } from "@/lib/directory";

function escapeXML(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const colors: Record<string, string> = { A: "#047857", B: "#1858e9", C: "#a35309", D: "#b4233b" };

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const app = apps.find((entry) => entry.slug === slug);
  if (!app || !Object.hasOwn(checks, slug)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const headers = {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
  };
  const { unavailable, paused } = await listingStatus();
  if (paused.includes(slug)) {
    const label = unavailable ? "掲載状況を確認できません" : "掲載停止中";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="60" role="img" aria-label="PWA Store · ${label}">
  <rect width="264" height="60" rx="12" fill="#303848"/>
  <g font-family="sans-serif" fill="white" text-anchor="middle">
    <text x="132" y="21" font-size="12">PWA Store</text>
    <text x="132" y="44" font-size="16" font-weight="bold">${label}</text>
  </g>
</svg>`;
    return new Response(svg, { headers: { ...headers, "Cache-Control": "no-store" } });
  }

  const { score, rank } = lastCheck(app);
  const name = escapeXML(app.name);
  // Leave 10px between a long name at x=55 and the score panel at x=165.
  const fitName = app.name.length > 11 ? ' textLength="100" lengthAdjust="spacingAndGlyphs"' : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="60" viewBox="0 0 264 60" role="img" aria-label="${name} · PWA Store Verified · ${rank} · ${score}/100">
  <rect width="264" height="60" rx="12" fill="#101e3c"/>
  <path fill="${colors[rank]}" d="M165 0h87a12 12 0 0 1 12 12v36a12 12 0 0 1-12 12h-87z"/>
  <path fill="#428bff" d="M30 12 46 18v10q0 13-16 20Q14 41 14 28V18Z"/>
  <path d="m23 29 5 5 10-11" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
  <g font-family="Arial,sans-serif" fill="white" font-weight="bold">
    <text x="55" y="24" font-size="11" fill="#bed6ff">PWA Store Verified</text>
    <text x="55" y="43" font-size="16"${fitName}>${name}</text>
    <text x="187" y="40" font-size="28" text-anchor="middle">${rank}</text>
    <text x="228" y="35" font-size="14" text-anchor="middle">${score}/100</text>
  </g>
</svg>`;
  return new Response(svg, { headers: { ...headers, "Cache-Control": "public, max-age=0, must-revalidate" } });
}
