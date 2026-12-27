import { Parser } from "htmlparser2";
import { CheckError, fetchPage, InitialHttpConnectionError, parseUrl } from "./network";
import { score, type Key, type Report } from "./score";

type Page = Awaited<ReturnType<typeof fetchPage>>;
type Load = (url: string, signal: AbortSignal) => Promise<Page>;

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
  let worker = false;
  let privacy = false;
  let terms = false;
  new Parser({
    onopentag(tag, attrs) {
      if (tag === "base") base ??= webLink(attrs.href, page.url);
      if (tag === "link" && attrs.rel?.toLowerCase().split(/\s+/).includes("manifest")) {
        if (attrs.href?.trim()) manifestHref ??= attrs.href;
      }
      if (tag === "a" && !attrs.href?.startsWith("#") && webLink(attrs.href, page.url)) {
        link = attrs.href + " " + (attrs["aria-label"] ?? "");
      }
      if (tag === "script") {
        script = true;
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
  return { manifest: webLink(manifestHref, base ?? page.url), worker, privacy, terms };
}

function manifestFields(file: Page | undefined, page: URL) {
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
  if (
    Array.isArray(data.icons) &&
    data.icons.some((icon: { src?: unknown } | null) => webLink(icon?.src, file.url))
  ) {
    found.push("icons");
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

async function diagnose(input: string, load: Load, signal: AbortSignal): Promise<Report> {
  const target = parseUrl(input.trim());
  const isHttp = target.protocol === "http:";
  const optional = async (url: URL) => {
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
  if (html.privacy) found.push("privacy");
  if (html.terms) found.push("terms");
  const mixedContent = page.url.protocol === "https:" && html.manifest?.protocol === "http:";
  const inputOrigin = target.origin;
  const finalOrigin = page.url.origin;
  // The redirect check belongs to the scored host. Reuse the original HTTP
  // request only when it already tested that host.
  const probeRedirect = page.url.protocol === "https:" && (!isHttp || target.host !== page.url.host);
  // Never send paths, queries or credentials from an HTTPS URL over plaintext HTTP.
  const [httpPage, manifest, sw, serviceWorker] = await Promise.all([
    probeRedirect ? optional(new URL("http://" + page.url.host + "/")) : undefined,
    mixedContent ? undefined : optional(html.manifest ?? new URL("/manifest.json", page.url)),
    html.worker ? undefined : optional(new URL("/sw.js", page.url)),
    html.worker ? undefined : optional(new URL("/service-worker.js", page.url)),
  ]);
  if (redirected || httpPage?.url.origin === finalOrigin) found.push("redirect");
  found.push(...manifestFields(manifest, page.url));
  if (html.worker || workerFile(sw, page.url.origin) || workerFile(serviceWorker, page.url.origin))
    found.push("worker");
  return { ...score(found), inputOrigin, finalOrigin, checkedAt: new Date().toISOString() };
}

export async function inspect(input: string, load: Load = fetchPage, signal = AbortSignal.timeout(6000)) {
  // DNS lookup is not abortable. Race the entire check and abort active sockets at the same deadline.
  const timeout = new Promise<never>((_, reject) => {
    const expire = () =>
      reject(new CheckError(504, "診断がタイムアウトしました。時間をおいてお試しください。"));
    if (signal.aborted) expire();
    else signal.addEventListener("abort", expire, { once: true });
  });
  return Promise.race([diagnose(input, load, signal), timeout]);
}
