import { ImageResponse } from "next/og";
import { inspect } from "@/lib/check";
import { checkBudget } from "@/lib/intake-db";
import { CheckError } from "@/lib/network";
import { publicUrl } from "@/lib/submission";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll("url");
  const url = values.length === 1 && values[0].length <= 2048 ? publicUrl(values[0]) : null;
  const fail = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (!url) return fail(400);

  // Only the live report can supply the hostname, rank and score.
  let report;
  try {
    await checkBudget(request.headers);
    report = await inspect(url);
  } catch (error) {
    return fail(error instanceof CheckError ? error.status : 502);
  }
  const host = new URL(report.finalOrigin).hostname;
  const lines = host.match(/.{1,52}/g) ?? [];
  const size = Math.min(72, Math.floor(1400 / Math.min(host.length, 52)));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: "60px 74px",
          color: "white",
          backgroundImage: "linear-gradient(115deg, #0b1937 10%, #153371 68%, #1858e9 100%)",
        }}
      >
        <svg
          width="670"
          height="630"
          viewBox="0 0 670 630"
          style={{ position: "absolute", right: 0, top: 0 }}
        >
          {[160, 230, 300, 370, 440, 510].map((r) => (
            <circle
              key={r}
              cx="580"
              cy="240"
              r={r}
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.1"
              strokeWidth="2"
            />
          ))}
          <path
            d="M450 87 600 143V230Q600 353 450 427Q300 353 300 230V143Z"
            fill="#6ca6ff"
            fillOpacity="0.15"
          />
          <path
            d="m383 238 45 45 91-99"
            stroke="#badaff"
            strokeOpacity="0.28"
            strokeWidth="24"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
        <div style={{ display: "flex", alignItems: "center", fontSize: 40, fontWeight: 700 }}>
          <svg width="66" height="66" viewBox="0 0 40 40" style={{ marginRight: 16 }}>
            <path fill="#2462ff" d="M1 28 20 17 39 28 20 39Z" />
            <path fill="#91daff" d="M1 20 20 9 39 20 20 31Z" />
            <path fill="#398bff" d="M1 12 20 1 39 12 20 23Z" />
            <path
              d="m13 12 5 3 9-6"
              fill="none"
              stroke="white"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          PWA Store
        </div>
        <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center" }}>
          <div style={{ fontSize: 22, letterSpacing: 5, color: "#95d8ff", marginBottom: 16 }}>
            SAFETY REPORT
          </div>
          {lines.map((line, index) => (
            <div key={index} style={{ fontSize: size, fontWeight: 700, lineHeight: 1.12 }}>
              {line}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", height: 100, marginBottom: 38 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              background: "#eaf5ff",
              color: "#124bcd",
              padding: "8px 32px",
              borderRadius: 20,
            }}
          >
            <span style={{ fontSize: 26, letterSpacing: 2, marginRight: 22 }}>RANK</span>
            <span style={{ fontSize: 68, fontWeight: 700 }}>{report.rank}</span>
          </div>
          <span style={{ fontSize: 92, marginLeft: 38, fontWeight: 700 }}>{report.score}</span>
          <span style={{ fontSize: 42, color: "#c3dbff", marginLeft: 15, marginTop: 25 }}>/ 100</span>
        </div>
        <div style={{ display: "flex", height: 14, background: "#5573ab", borderRadius: 7 }}>
          <div style={{ width: `${report.score}%`, background: "#67e8dc", borderRadius: 7 }} />
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=300, s-maxage=900" } },
  );
}
