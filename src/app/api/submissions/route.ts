import { handleApplication } from "@/lib/intake";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleApplication(request);
}
