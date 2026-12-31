import { handleMetrics } from "@/lib/store-metrics";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleMetrics(request);
}
