import { CheckError, readBody } from "./network";

export async function readJson(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new CheckError(415, "JSON形式で送信してください。");
  }
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if ((site && site !== "same-origin" && site !== "none") ||
      (origin && (!URL.canParse(origin) || new URL(origin).host !== host))) {
    throw new CheckError(403, "送信元を確認できません。");
  }
  if (!request.body) throw new CheckError(400, "入力が必要です。");
  try {
    return JSON.parse(await readBody(request.body, 8192)) as unknown;
  } catch (error) {
    if (error instanceof CheckError) throw new CheckError(413, "入力サイズが上限を超えています。");
    throw new CheckError(400, "入力を読み取れませんでした。");
  }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
