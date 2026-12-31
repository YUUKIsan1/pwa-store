import postgres from "postgres";
import { validateEndpoint } from "./endpoint";

async function maintain() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? "";
  const host = process.env.PGHOST_UNPOOLED ?? "";
  if (validateEndpoint(url, host) !== "store_maintenance") throw new Error();
  const db = postgres(url, {
    max: 1, prepare: false, fetch_types: false, ssl: "verify-full", connect_timeout: 10,
    onnotice: () => {},
  });
  try {
    await db`select intake.run_maintenance()`;
  } finally {
    await db.end({ timeout: 1 });
  }
}

// Neon strips client-supplied X-Neon-* headers. Do not expose this behind another proxy.
export async function handleSchedule(request: Request, run = maintain) {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/" ||
      !request.headers.get("x-neon-trigger-invocation-id")) return new Response(null, { status: 403 });
  try {
    await run();
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}

// Neon passes runtime context as additional arguments. Don't forward them as a callback.
const handler = { fetch: (request: Request) => handleSchedule(request) };
export default handler;
