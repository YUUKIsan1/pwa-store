import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    <div style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", paddingLeft: 96,
      backgroundImage: "linear-gradient(115deg, #091b48 0%, #123c9d 66%, #347bff 100%)",
    }}>
      <svg width="630" height="630" viewBox="0 0 630 630" style={{ position: "absolute", top: 0, right: 0 }}>
        {[185, 250, 315, 380].map(r => (
          <circle key={r} cx="320" cy="315" r={r} stroke="#ffffff" strokeOpacity="0.16" strokeWidth="2" fill="none" />
        ))}
      </svg>
      <div style={{ display: "flex", flexDirection: "column", color: "white" }}>
        <div style={{ fontSize: 112, fontWeight: 700, letterSpacing: -5 }}>PWA Store</div>
        <div style={{ fontSize: 36, color: "#c8ddff", marginTop: 20 }}>Discover apps for the web</div>
      </div>
      <svg width="280" height="280" viewBox="0 0 40 40" style={{ position: "absolute", right: 170, top: 175 }}>
        <path fill="#2462ff" d="M1 28 20 17 39 28 20 39Z" />
        <path fill="#91daff" d="M1 20 20 9 39 20 20 31Z" />
        <path fill="#398bff" d="M1 12 20 1 39 12 20 23Z" />
        <path d="m13 11 5 3 8-5" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>,
    { width: 1200, height: 630 },
  );
}
