import { Parser } from "htmlparser2";
import { CheckError, fetchPage, InitialHttpConnectionError, parseUrl } from "./network";
import { reportFromRecord, type CheckRecord, type Key, type Observations } from "./score";

type Page = Awaited<ReturnType<typeof fetchPage>>;
type Load = (url: string, signal: AbortSignal) => Promise<Page>;
type Probe = (url: URL) => Promise<Page | undefined>;

const trackingDomains = [
  "google-analytics.com",
  "googletagmanager.com",
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "connect.facebook.net",
  "analytics.tiktok.com",
  "hotjar.com",
  "clarity.ms",
  "cdn.segment.com",
  "analytics.twitter.com",
  "static.ads-twitter.com",
];

function mime(file: Page) {
  return file.headers["content-type"]?.split(";")[0].trim().toLowerCase();
}

function webLink(value: unknown, base: URL) {
  if (typeof value !== "string" || !value.trim() || !URL.canParse(value, base)) return;
  const url = new URL(value, base);
  if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
}

function parseHtml(page: Page) {
  let base: URL | undefined;
  let manifestHref: string | undefined;
  let link = "";
  let script = false;
  const hosts = new Set<string>();
  const ownHost = page.url.hostname.replace(/\.+$/, "");
  let isHtml = mime(page) === "text/html" || mime(page) === "application/xhtml+xml";
  let worker = false;
  let privacy = false;
  let terms = false;
  new Parser({
    onopentag(tag, attrs) {
      if (tag === "html") isHtml = true;
      if (tag === "base") base ??= webLink(attrs.href, page.url);
      if (tag === "link" && attrs.rel?.toLowerCase().split(/\s+/).includes("manifest")) {
        if (attrs.href?.trim()) manifestHref ??= attrs.href;
      }
      if (tag === "a" && !attrs.href?.startsWith("#") && webLink(attrs.href, page.url)) {
        link = attrs.href + " " + (attrs["aria-label"] ?? "");
      }
      if (tag === "script") {
        script = true;
        isHtml = true;
        const host = webLink(attrs.src, base ?? page.url)?.hostname.replace(/\.+$/, "");
        if (host && host !== ownHost) hosts.add(host);
        if (/\/?registerSW\.js(?:[?#]|$)/i.test(attrs.src ?? "")) worker = true;
      }
    },
    ontext(text) {
      if (script && /\bserviceWorker\s*\.\s*register\s*\(/.test(text)) worker = true;
      if (link && link.length < 4096) link += text;
    },
    onclosetag(tag) {
      if (tag === "script") script = false;
      if (tag !== "a" || !link) return;
      if (/privacy|プライバシー|個人情報保護/i.test(link)) privacy = true;
      if (/\bterms\b|利用規約|利用条件/i.test(link)) terms = true;
      link = "";
    },
  }).end(page.body);
  // Report only known domain names. Never request scripts or expose their query strings.
  const sources = [...hosts];
  const trackers = trackingDomains.filter((domain) =>
    sources.some((host) => host === domain || host.endsWith("." + domain)),
  );
  return {
    manifest: webLink(manifestHref, base ?? page.url),
    worker,
    privacy,
    terms,
    scripts: { isHtml, count: hosts.size, trackers },
  };
}

function isImage(file: Page) {
  const { body } = file;
  switch (mime(file)) {
    case "image/png":
      return body.startsWith("\x89PNG\r\n\x1a\n");
    case "image/jpeg":
      return body.startsWith("\xff\xd8\xff");
    case "image/gif":
      return /^GIF8[79]a/.test(body);
    case "image/webp":
      return body.startsWith("RIFF") && body.slice(8, 12) === "WEBP";
    case "image/avif":
      return /^ftypavi[fs]/.test(body.slice(4, 12));
    case "image/x-icon":
    case "image/vnd.microsoft.icon":
      return body.startsWith("\x00\x00\x01\x00");
    case "image/svg+xml": {
      const prefix = body.slice(0, 4096).replace(/<!--[\s\S]*?-->/g, "");
      return /^\s*(?:<\?xml[^>]*>\s*)?<svg(?:\s|\/?>)/.test(prefix);
    }
    default:
      return false;
  }
}

async function checkIcons(icons: unknown, manifest: URL, page: URL, probe: Probe) {
  if (!Array.isArray(icons) || !icons.length) return;
  const results = await Promise.all(
    icons.slice(0, 2).map(async (icon) => {
      const src = webLink(icon?.src, manifest);
      if (
        !src ||
        (src.protocol === "http:" && (page.protocol === "https:" || manifest.protocol === "https:"))
      )
        return "無効なURL";
      const file = await probe(src);
      if (!file || file.status !== 200) return "取得失敗";
      return isImage(file) ? null : "画像以外または未対応の形式";
    }),
  );
  return { checked: results.length, failures: results.filter((reason) => reason !== null) };
}

function isFutureExpiry(value: string) {
  const timestamp =
    /^(\d{4})-(0[1-9]|1[0-2])-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;
  const parts = timestamp.exec(value);
  if (!parts) return false;
  // Check the written date before Date.parse normalizes overflow or applies a UTC offset.
  const [, year, month, day] = parts.map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= lastDay && Date.parse(value) > Date.now();
}

function validSecurityTxt(file: Page | undefined, origin: string) {
  if (!file || file.status !== 200 || file.url.origin !== origin || mime(file) !== "text/plain") return false;
  const lines = file.body.split(/\r?\n/).map((line) => line.trim());
  const expires = lines.filter((line) => /^Expires:/i.test(line));
  if (expires.length !== 1) return false;
  if (!isFutureExpiry(expires[0].slice("Expires:".length).trim())) return false;
  return lines.some((line) => {
    const contact = /^Contact:\s*(\S+)$/i.exec(line)?.[1];
    if (!contact) return false;
    return (
      /^(?:mailto:[^@\s]+@[^@\s]+|tel:\+?\d[\d-]*)$/i.test(contact) ||
      (/^https:\/\//i.test(contact) && !!webLink(contact, file.url))
    );
  });
}

async function manifestFields(file: Page | undefined, page: URL, probe: Probe, observations: Observations) {
  const found: Key[] = [];
  if (!file) return found;
  let data;
  try {
    data = JSON.parse(file.body);
  } catch {
    return found;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return found;
  found.push("manifest");
  if (typeof data.name === "string" && data.name.trim()) found.push("name");
  const icons = await checkIcons(data.icons, file.url, page, probe);
  if (icons) {
    observations.icons = icons;
    if (!icons.failures.length) found.push("icons");
  }
  if (["standalone", "minimal-ui"].includes(data.display)) found.push("display");
  if (webLink(data.start_url, file.url)?.origin === page.origin) found.push("start");
  if (webLink(data.serviceworker?.src, file.url)?.origin === page.origin) found.push("worker");
  return found;
}

function headerFields({ url, headers }: Page) {
  const found: Key[] = [];
  const header = (name: string) => String(headers[name] ?? "");
  if (url.protocol === "https:") {
    found.push("https");
    if (/(?:^|;)\s*max-age\s*=\s*0*[1-9]\d*\s*(?:;|$)/i.test(header("strict-transport-security")))
      found.push("hsts");
  }
  const csp = header("content-security-policy").trim();
  if (csp) found.push("csp");
  if (header("x-content-type-options").toLowerCase() === "nosniff") found.push("nosniff");
  if (
    /^(no-referrer|same-origin|strict-origin(-when-cross-origin)?|origin(-when-cross-origin)?|no-referrer-when-downgrade)$/i.test(
      header("referrer-policy").split(",").at(-1)?.trim() ?? "",
    )
  )
    found.push("referrer");
  const protectedFrame = csp.split(";").some((directive) => {
    const [name, ...sources] = directive.trim().toLowerCase().split(/\s+/);
    return name === "frame-ancestors" && sources.length > 0 && !sources.includes("*");
  });
  if (/^(deny|sameorigin)$/i.test(header("x-frame-options")) || protectedFrame) found.push("frame");
  return found;
}

function workerFile(file: Page | undefined, origin: string) {
  return (
    file?.url.origin === origin &&
    /(?:java|ecma)script/i.test(file.headers["content-type"] ?? "") &&
    /\b(?:addEventListener|importScripts|precacheAndRoute|skipWaiting)\s*\(/.test(file.body)
  );
}

async function diagnose(input: string, load: Load, signal: AbortSignal): Promise<CheckRecord> {
  const target = parseUrl(input.trim());
  const isHttp = target.protocol === "http:";
  const optional = async (url: URL) => {
    if (signal.aborted) return;
    const limit = AbortSignal.any([signal, AbortSignal.timeout(3000)]);
    return Promise.race([
      load(url.href, limit).catch(() => undefined),
      new Promise<undefined>((resolve) =>
        limit.addEventListener("abort", () => resolve(undefined), { once: true }),
      ),
    ]);
  };
  const secure = new URL(target);
  secure.protocol = "https:";
  let redirected = false;
  let page: Page;
  try {
    page = await load(target.href, signal);
    redirected = isHttp && page.url.origin === secure.origin;
  } catch (error) {
    if (!isHttp || !(error instanceof InitialHttpConnectionError)) throw error;
    signal.throwIfAborted();
    page = await load(secure.href, signal);
  }
  if (isHttp && page.url.origin === target.origin) {
    page = (await optional(secure)) ?? page;
  }
  const html = parseHtml(page);
  const found = headerFields(page);
  const { isHtml, count, trackers } = html.scripts;
  const observations: Observations = {};
  if (isHtml) observations.scripts = { count, trackers };
  if (isHtml && !trackers.length) found.push("scripts");
  if (html.privacy) found.push("privacy");
  if (html.terms) found.push("terms");
  const mixedContent = page.url.protocol === "https:" && html.manifest?.protocol === "http:";
  const inputOrigin = target.origin;
  const finalOrigin = page.url.origin;
  // The redirect check belongs to the scored host. Reuse the original HTTP
  // request only when it already tested that host.
  const probeRedirect = page.url.protocol === "https:" && (!isHttp || target.host !== page.url.host);
  // Never send paths, queries or credentials from an HTTPS URL over plaintext HTTP.
  const [httpPage, manifest, sw, serviceWorker, security] = await Promise.all([
    probeRedirect ? optional(new URL("http://" + page.url.host + "/")) : undefined,
    mixedContent
      ? []
      : optional(html.manifest ?? new URL("/manifest.json", page.url)).then((file) =>
          manifestFields(file, page.url, optional, observations),
        ),
    html.worker ? undefined : optional(new URL("/sw.js", page.url)),
    html.worker ? undefined : optional(new URL("/service-worker.js", page.url)),
    page.url.protocol === "https:" ? optional(new URL("/.well-known/security.txt", page.url)) : undefined,
  ]);
  if (redirected || httpPage?.url.origin === finalOrigin) found.push("redirect");
  found.push(...manifest);
  if (validSecurityTxt(security, finalOrigin)) found.push("securityTxt");
  if (html.worker || workerFile(sw, page.url.origin) || workerFile(serviceWorker, page.url.origin))
    found.push("worker");
  return {
    version: 2,
    passed: [...new Set(found)],
    observations,
    inputOrigin,
    finalOrigin,
    checkedAt: new Date().toISOString(),
  };
}

export async function inspectRecord(
  input: string,
  load: Load = fetchPage,
  signal = AbortSignal.timeout(6000),
) {
  // DNS lookup is not abortable. Race the entire check and abort active sockets at the same deadline.
  const timeout = new Promise<never>((_, reject) => {
    const expire = () =>
      reject(new CheckError(504, "診断がタイムアウトしました。時間をおいてお試しください。"));
    if (signal.aborted) expire();
    else signal.addEventListener("abort", expire, { once: true });
  });
  return Promise.race([diagnose(input, load, signal), timeout]);
}

export async function inspect(input: string, load?: Load, signal?: AbortSignal) {
  return reportFromRecord(await inspectRecord(input, load, signal));
}
