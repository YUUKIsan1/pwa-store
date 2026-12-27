import { inspect } from "@/lib/check";
import { CheckError, readBody } from "@/lib/network";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const fail = (status: number, error: string) => Response.json({ error }, { status });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return fail(415, "JSON形式でURLを送信してください。");
  }
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (
    (site && site !== "same-origin" && site !== "none") ||
    (origin && (!URL.canParse(origin) || new URL(origin).host !== host))
  )
    return fail(403, "送信元を確認できません。");
  try {
    if (!request.body) return fail(400, "URLが必要です。");
    let input: unknown;
    try {
      input = JSON.parse(await readBody(request.body, 8192));
    } catch (error) {
      return error instanceof CheckError
        ? fail(413, "入力サイズが上限を超えています。")
        : fail(400, "入力を読み取れませんでした。");
    }
    if (
      !input ||
      typeof input !== "object" ||
      Object.keys(input).length !== 1 ||
      !("url" in input) ||
      typeof input.url !== "string"
    )
      return fail(400, "URLを入力してください。");
    return Response.json(await inspect(input.url), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CheckError) return fail(error.status, error.message);
    return fail(502, "サイトに接続できませんでした。URLを確認して再度お試しください。");
  }
}
