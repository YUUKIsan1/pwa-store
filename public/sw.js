const prefix = "pwa-store-static-";
const cacheName = prefix + "v1";
const artwork = new Set(["/icon.svg", "/shield.svg"]);

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function asset(request, immutable) {
  const cache = await caches.open(cacheName).catch(() => null);
  if (!cache) return fetch(request);
  const saved = await cache.match(request).catch(() => undefined);
  if (immutable && saved) return saved;
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
  if (
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected &&
    !/\b(private|no-store|no-cache)\b/i.test(response.headers.get("Cache-Control") || "")
  ) {
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    url.search ||
    request.headers.has("authorization") ||
    request.headers.has("range")
  )
    return;

  // Never save documents, application data or responses from redirects.
  if (request.mode === "navigate") {
    if (url.pathname === "/")
      event.respondWith(
        fetch(request).catch(
          () =>
            new Response(
              '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PWA Store</title>' +
                '<main style="max-width:32rem;margin:12vh auto;padding:1.5rem;font:16px/1.8 system-ui;color:#101e3c"><strong>PWA Store</strong>' +
                '<h1 style="font-size:1.4rem">オフラインです</h1><p>診断とアプリ情報の確認にはインターネット接続が必要です。</p>' +
                '<a href="/" style="display:inline-block;background:#1858e9;color:white;padding:10px 20px;border-radius:12px">再読み込み</a></main></html>',
              {
                status: 503,
                headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
              },
            ),
        ),
      );
    return;
  }

  const immutable = url.pathname.startsWith("/_next/static/");
  if (immutable || artwork.has(url.pathname) || /^\/apps\/[\w-]+\.png$/.test(url.pathname)) {
    event.respondWith(asset(request, immutable));
  }
});
