import { inspect } from "@/lib/check";
import { checkBudget } from "@/lib/intake-db";
import { CheckError } from "@/lib/network";
import { json, readJson } from "@/lib/post-json";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const input = await readJson(request);
    if (!input || typeof input !== "object" || Object.keys(input).length !== 1 ||
        !("url" in input) || typeof input.url !== "string") {
      return json({ error: "URLを入力してください。" }, 400);
    }
    await checkBudget(request.headers);
    return json(await inspect(input.url));
  } catch (error) {
    if (error instanceof CheckError) return json({ error: error.message }, error.status);
    return json({ error: "サイトに接続できませんでした。URLを確認して再度お試しください。" }, 502);
  }
}
