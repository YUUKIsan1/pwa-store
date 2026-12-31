import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { once } from "node:events";
import { connect } from "../../src/lib/intake-db";
import { readBody } from "../../src/lib/network";
import { checkRole } from "../check-neon";
import { createConsole } from "./console";
import { Refusal, type Context, type Input, type Role } from "./shared";

const token = () => randomBytes(32).toString("base64url");
const minute = 60_000;
const assets = new Map([
  ["/", ["text/html", "index.html"]],
  ["/app.js", ["text/javascript", "app.js"]],
  ["/style.css", ["text/css", "style.css"]],
].map(([path, [mime, file]]) => [path, { mime, data: readFileSync(join(__dirname, file)) }] as const));

async function form(request: IncomingMessage): Promise<Input> {
  try {
    const value = JSON.parse(await readBody(request, 4096));
    if (value && typeof value.action === "string" &&
        Object.values(value).every((field) => typeof field === "string")) return value;
  } catch {
    // Never log request data or parser errors.
  }
  throw new Refusal();
}

function matches(value: string | undefined, key: string) {
  const expected = Buffer.from("Bearer " + key);
  const supplied = Buffer.from(value ?? "");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

// One operator, one browser session and a single DB role per loopback listener.
export async function startAdmin(role: Role, context: Context) {
  const { db } = context;
  const identity = await checkRole(db, role);
  const actor = identity.login;
  let code = token();
  const deadline = Date.now() + 5 * minute;
  let session = "";
  let expires = 0;
  let idle = 0;
  let busy = false;
  let run = createConsole(role, context, actor);

  function lock() {
    session = "";
    run = createConsole(role, context, actor);
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const host = "127.0.0.1:" + req.socket.localPort;
    if (req.headers.host !== host) throw new Refusal(403);
    const asset = assets.get(req.url ?? "");
    if (req.method === "GET" && asset) {
      res.setHeader("Content-Type", asset.mime + "; charset=utf-8");
      return res.end(asset.data);
    }
    if (req.method !== "POST" || req.url !== "/action") throw new Refusal(404);
    if (req.headers.origin !== "http://" + host || req.headers["content-type"] !== "application/json") {
      throw new Refusal(403);
    }
    const input = await form(req);
    const login = input.action === "login";
    const now = Date.now();
    if (!login && (now >= idle || now >= expires)) lock();
    const key = login ? (now < deadline ? code : "") : session;
    if (!key || !matches(req.headers.authorization, key)) {
      throw new Refusal(401, "認証できません。コードの使用後や期限切れの場合は端末で再起動してください。");
    }
    if (busy) throw new Refusal(409, "処理中です。完了後に一覧を確認してください。");
    busy = true;
    try {
      if (input.action === "logout") {
        lock();
        return res.writeHead(204).end();
      }
      const current = await checkRole(db, role).catch(() => null);
      if (!current || current.login !== actor || current.db_name !== identity.db_name) {
        throw new Refusal(503, "権限または接続を確認できないためロックしました。端末で再起動してください。");
      }
      const page = await run(login ? { action: "list" } : input);
      if (login) {
        code = "";
        session = token();
        expires = now + 60 * minute;
      }
      idle = now + 15 * minute;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ page, session: login ? session : undefined }));
    } finally {
      busy = false;
    }
  }

  const server = createServer({ requestTimeout: 10_000 }, (req, res) => {
    handle(req, res).catch((error) => {
      const refusal = error instanceof Refusal ? error : new Refusal(503,
        "結果を確認できないためロックしました。端末で再起動し、再実行前に最新の履歴を確認してください。");
      if (refusal.status === 503) lock();
      res.writeHead(refusal.status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: refusal.message }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  return { server, url: "http://127.0.0.1:" + address.port, code };
}

async function main() {
  const role = process.argv[2];
  if (process.argv.length !== 3 || !process.stdin.isTTY || !process.stdout.isTTY ||
      (role !== "reviewer" && role !== "operator") || process.env.VERCEL) throw new Error();
  const url = role === "reviewer" ? process.env.REVIEW_DATABASE_URL : process.env.LISTINGS_OPERATOR_URL;
  if (!url) throw new Error();
  const db = connect(url);
  try {
    const admin = await startAdmin(role, { db });
    process.stdout.write(`運営画面　${admin.url}\nワンタイムコード（5分間有効）　${admin.code}\n終了は Ctrl+C\n`);
    await once(admin.server, "close");
  } finally {
    await db.end({ timeout: 1 });
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("運営画面を開始できません。対話端末、担当の指定と専用DBログインを確認してください。");
    process.exitCode = 1;
  });
}
