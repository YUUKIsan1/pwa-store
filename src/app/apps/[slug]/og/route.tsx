import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { apps } from "@/data/apps";
import { listingStatus } from "@/lib/listing-status";

export function generateStaticParams() {
  return apps.map(({ slug }) => ({ slug }));
}

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const app = apps.find((entry) => entry.slug === slug);
  if (!app) return new Response(null, { status: 404 });

  const status = await listingStatus();
  if (status.paused.includes(slug)) {
    return new Response(null, { status: status.unavailable ? 503 : 404, headers: { "Cache-Control": "no-store" } });
  }

  // 掲載時のローカル画像だけを使い、共有時に外部サイトへアクセスしない。
  const icon = await readFile(join(process.cwd(), "public", "apps", app.slug + ".png"));
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "70px 80px",
        color: "white", backgroundImage: "linear-gradient(115deg, #091b48 0%, #123c9d 66%, #347bff 100%)",
      }}>
        <svg width="630" height="630" viewBox="0 0 630 630" style={{ position: "absolute", top: 0, right: 0 }}>
          {[185, 250, 315, 380].map((r) => (
            <circle key={r} cx="360" cy="315" r={r} stroke="#ffffff" strokeOpacity="0.16" strokeWidth="2" fill="none" />
          ))}
        </svg>
        <div style={{ display: "flex", alignItems: "center", fontSize: 42, fontWeight: 700 }}>
          <svg width="62" height="62" viewBox="0 0 40 40" style={{ marginRight: 16 }}>
            <path fill="#2462ff" d="M1 28 20 17 39 28 20 39Z" />
            <path fill="#91daff" d="M1 20 20 9 39 20 20 31Z" />
            <path fill="#398bff" d="M1 12 20 1 39 12 20 23Z" />
            <path d="m13 11 5 3 8-5" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          PWA Store
        </div>
        <div style={{ marginTop: 112, fontSize: Math.min(110, 900 / app.name.length), fontWeight: 700, letterSpacing: -3 }}>
          {app.name}
        </div>
        <div style={{ marginTop: 18, fontSize: 36, color: "#c8ddff" }}>{new URL(app.url).hostname}</div>
        <div style={{
          display: "flex", position: "absolute", right: 126, top: 171, padding: 16, background: "white",
          borderRadius: 72, transform: "rotate(8deg)", boxShadow: "0 25px 60px #05133166",
        }}>
          {/* next/og renders static markup, without the Next.js image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/png;base64,${icon.toString("base64")}`} alt="" width={256} height={256} style={{ borderRadius: 56 }} />
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "no-store" } },
  );
}
