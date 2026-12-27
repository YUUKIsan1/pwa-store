import { lookup } from "node:dns/promises";
import http, { type IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export class CheckError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class InitialHttpConnectionError extends CheckError {
  constructor() {
    super(502, "HTTPで接続できませんでした。");
  }
}

const invalid = () => new CheckError(400, "公開されている HTTP または HTTPS のURLを入力してください。");
const tooLarge = () => new CheckError(413, "ページのサイズが1MBを超えています。");
const unavailable = () => new CheckError(502, "ページを取得できませんでした。URLをご確認ください。");
const resolveDNS = async (host: string) =>
  (await lookup(host, { all: true })).map((record) => record.address);

const dns64 = ipaddr.IPv6.parseCIDR("64:ff9b::/96");

function publicAddress(address: string, answers: string[]): boolean {
  if (!isIP(address) || address.includes("%") || address === "168.63.129.16") return false;
  const ip = ipaddr.parse(address);
  // DNS64 and A records can come from different CDN edges. Check the embedded
  // address too, but only ever connect to a separately verified A record.
  if (ip instanceof ipaddr.IPv6 && ip.match(dns64)) {
    const embedded = ip.toByteArray().slice(-4).join(".");
    return answers.some((a) => isIP(a) === 4) && publicAddress(embedded, []);
  }
  if (ip.range() !== "unicast") return false;
  // Only globally allocated IPv6 space. Excludes compatible and translation addresses.
  return ip.kind() === "ipv4" || (ip.toByteArray()[0] & 0xe0) === 0x20;
}

export function parseUrl(input: string) {
  if (input.length > 2048 || !/^https?:\/\//i.test(input) || !URL.canParse(input)) throw invalid();
  const url = new URL(input);
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (url.username || url.password || url.port || /(^|\.)(localhost|local|internal|home\.arpa)$/.test(host))
    throw invalid();
  url.hash = "";
  return url;
}

export async function resolveTarget(input: string, resolve = resolveDNS) {
  const url = parseUrl(input);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await resolve(host);
  if (!addresses.length || !addresses.every((address) => publicAddress(address, addresses))) throw invalid();
  return { url, address: addresses.find((a) => isIP(a) === 4) ?? addresses[0] };
}

const maxBytes = 1_000_000;
export async function readBody(
  stream: AsyncIterable<Uint8Array>,
  limit = maxBytes,
  encoding: "utf8" | "latin1" = "utf8",
) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString(encoding);
}

type ResponseData = { status: number; headers: IncomingHttpHeaders; body: string };
export type Transport = (
  target: Awaited<ReturnType<typeof resolveTarget>>,
  signal: AbortSignal,
) => Promise<ResponseData>;

const request: Transport = ({ url, address }, signal) =>
  new Promise((resolve, reject) => {
    // Keep the URL's Host header and TLS identity, but never perform a second DNS lookup.
    const client = url.protocol === "https:" ? https : http;
    const req = client.get(
      url,
      {
        signal,
        agent: false,
        family: isIP(address),
        lookup: (_host, _options, done) => done(null, address, isIP(address)),
        headers: { "Accept-Encoding": "identity", "User-Agent": "PWA-Store/1.0" },
        maxHeaderSize: 16384,
      },
      async (response) => {
        const { statusCode: status = 0, headers } = response;
        try {
          if (status < 200 || status >= 300) {
            resolve({ status, headers, body: "" });
            return;
          }
          if (Number(headers["content-length"]) > maxBytes) throw tooLarge();
          if (headers["content-encoding"] && headers["content-encoding"] !== "identity") {
            throw new CheckError(502, "圧縮されたページを読み取れませんでした。");
          }
          // Preserve binary signatures without decoding or rendering remote images.
          const type = headers["content-type"]?.split(";")[0].trim().toLowerCase();
          const binary = type?.startsWith("image/") && type !== "image/svg+xml";
          resolve({ status, headers, body: await readBody(response, maxBytes, binary ? "latin1" : "utf8") });
        } catch (error) {
          reject(error);
        } finally {
          response.destroy();
        }
      },
    );
    req.on("error", reject);
  });

export async function fetchPage(input: string, signal: AbortSignal, resolve = resolveDNS, send = request) {
  let next = input;
  for (let hop = 0; hop <= 3; hop++) {
    signal.throwIfAborted();
    let target;
    let response;
    try {
      target = await resolveTarget(next, resolve);
      signal.throwIfAborted();
      response = await send(target, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CheckError) throw error;
      // Only a failed TCP connect on the first HTTP request permits an HTTPS retry.
      if (
        hop === 0 &&
        target?.url.protocol === "http:" &&
        error instanceof Error &&
        "syscall" in error &&
        error.syscall === "connect"
      ) {
        throw new InitialHttpConnectionError();
      }
      throw unavailable();
    }
    const { status, headers } = response;
    if (![301, 302, 303, 307, 308].includes(status) || !headers.location) {
      if (status < 200 || status >= 300) throw unavailable();
      return { ...response, url: target.url };
    }
    if (!URL.canParse(headers.location, target.url)) throw unavailable();
    const dest = new URL(headers.location, target.url);
    if (target.url.protocol === "https:" && dest.protocol !== "https:") throw invalid();
    next = dest.href;
  }
  throw new CheckError(502, "リダイレクトが3回を超えました。");
}
