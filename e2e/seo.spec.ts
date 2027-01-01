import { expect, test } from "@playwright/test";
import { apps } from "../src/data/apps";
import { collections } from "../src/lib/discovery";
import { customOrigin, legacyOrigin, searchVerification, siteOrigin } from "../src/lib/site";

test("Search Console receives verification in the initial head only on the production home page", async ({ request }) => {
  const host = new URL(legacyOrigin).host;
  const proof = searchVerification("production", host)!.google;
  for (const [domain, path] of [[host, "/"], [host, "/apps/squoosh"], [new URL(customOrigin).host, "/"], ["preview.vercel.app", "/"]]) {
    // Only override Host. Playwright still connects to the local Next server.
    const response = await request.get(path, {
      headers: { Host: domain, "User-Agent": "Google-Site-Verification/1.0" }, maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
    const html = await response.text();
    const tags = html.match(/<meta name="google-site-verification"[^>]*>/g) ?? [];
    if (process.env.VERCEL_ENV === "production" && domain === host && path === "/") {
      expect(tags).toHaveLength(1);
      expect(tags[0]).toContain(`content="${proof}"`);
      expect(html.slice(0, html.indexOf("</head>"))).toContain(tags[0]);
    } else {
      expect(tags).toHaveLength(0);
    }
  }
});

test("sitemap contains exactly the public pages, with matching search and social metadata", async ({ page, request }) => {
  const paths = ["/", "/policy", "/badges", "/check",
    ...apps.map(app => "/apps/" + app.slug),
    ...collections.map(item => "/discover/" + item.path)];
  const robots = await request.get("/robots.txt");
  expect(await robots.text()).toContain("Sitemap: " + siteOrigin + "/sitemap.xml");
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.headers()["cache-control"]).toContain("no-store");
  expect(sitemap.headers()["content-type"]).toContain("application/xml");
  const locations = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return Array.from(doc.querySelectorAll("url > loc"), item => item.textContent);
  }, await sitemap.text());
  expect(locations.sort()).toEqual(paths.map(path => siteOrigin + path).sort());

  const titles = new Set<string>();
  for (const path of paths) {
    const html = await request.get(path, { headers: { "User-Agent": "Twitterbot/1.0" }, maxRedirects: 0 });
    expect(html.status(), path).toBe(200);
    expect(html.headers()["x-robots-tag"]).toBeUndefined();
    const meta = await page.evaluate(html => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const value = (name: string) => doc.head.querySelector(`meta[name="${name}"],meta[property="${name}"]`)?.getAttribute("content");
      return {
        title: doc.title, description: value("description"), robots: value("robots"),
        canonical: doc.head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
        url: value("og:url"), image: value("og:image"), socialTitle: value("og:title"),
        socialDescription: value("og:description"), twitter: value("twitter:image"),
      };
    }, await html.text());
    expect(meta.title, path).toContain("PWA Store");
    expect(meta.description, path).toBeTruthy();
    expect(meta.robots ?? "", path).not.toContain("noindex");
    expect(meta.canonical, path).toBe(siteOrigin + path);
    expect(meta.url, path).toBe(meta.canonical);
    expect(meta.socialTitle, path).toContain("PWA Store");
    expect(meta.socialDescription, path).toEqual(meta.description);
    expect(meta.image, path).toBe(siteOrigin + (path.startsWith("/apps/") ? path : "") + "/og");
    expect(meta.twitter, path).toEqual(meta.image);
    titles.add(meta.title);
  }
  expect(titles.size).toBe(paths.length);
  const image = await request.get("/og");
  expect(image.headers()["content-type"]).toContain("image/png");
  const png = await image.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});

test("forms, diagnosis results and badge variants stay out of search", async ({ page, request }) => {
  for (const path of ["/report", "/submit", "/check?url=", "/badges?app=squoosh"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  }
  for (const path of ["/api/badge/squoosh", "/open/squoosh", "/check/og"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers()["x-robots-tag"], path).toContain("noindex");
  }
});

test.describe("domain rehearsal", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page, baseURL }) => {
    // Serve both hostnames from loopback. Never request DNS or TLS from a candidate domain.
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (![legacyOrigin, customOrigin].includes(url.origin)) return route.abort();
      if (url.searchParams.has("_rsc")) return route.abort();
      const response = await route.fetch({ url: baseURL + url.pathname + url.search, maxRedirects: 0 });
      await route.fulfill({ response });
    });
  });

  test("manual collection sharing uses the same canonical URL on the old host", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: {
        async writeText(value: string) {
          if (!sessionStorage.getItem("allow")) throw new Error("Clipboard denied");
          sessionStorage.setItem("copied", value);
        },
      } });
    });
    const path = "/discover/feature/images";
    await page.goto(legacyOrigin + path + "?from=demo#directory");
    const copy = page.getByRole("button", { name: "URLをコピー" });
    await copy.click();
    const manual = page.getByRole("textbox", { name: "一覧の共有URL" });
    await expect(manual).toHaveValue(siteOrigin + path);
    await expect(manual).not.toBeEditable();
    await manual.focus();
    expect(await manual.evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!))
      .toBe((siteOrigin + path).length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => sessionStorage.setItem("allow", "yes"));
    await copy.click();
    await expect(manual).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(siteOrigin + path);
  });

  test("old badge opens the diagnosis and new snippets use the configured domain", async ({ page }) => {
    await page.goto(legacyOrigin + "/apps/squoosh#diagnosis");
    await expect(page.locator("#diagnosis")).toBeVisible();
    const snippet = page.locator("pre code").first();
    await expect(snippet).toContainText(siteOrigin + "/api/badge/squoosh");
    await expect(snippet).toContainText(siteOrigin + "/apps/squoosh#diagnosis");
    const notice = page.getByRole("complementary", { name: "ストアの移転案内" });
    if (siteOrigin === customOrigin) {
      await expect(notice.getByRole("link", { name: "新しいストアを開く" })).toHaveAttribute("href", customOrigin + "/");
      await page.getByRole("button", { name: "Squooshを保存" }).click();
      await page.goto(customOrigin + "/apps/squoosh");
      await expect(page.getByRole("button", { name: "Squooshを保存" })).toBeVisible();
      await expect(notice).toHaveCount(0);
      await page.goto(legacyOrigin + "/apps/squoosh");
      await expect(page.getByRole("button", { name: "Squooshの保存を解除" })).toBeVisible();
    } else {
      await expect(notice).toHaveCount(0);
    }
    await page.unrouteAll({ behavior: "wait" });
  });
});

test("manifest and service worker stay scoped to each installation", async ({ page, baseURL }) => {
  const session = await page.context().newCDPSession(page);
  for (const origin of [baseURL!, baseURL!.replace("127.0.0.1", "localhost")]) {
    await page.goto(origin);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + "/sw.js");
    const manifest = await session.send("Page.getAppManifest");
    expect(manifest.errors).toEqual([]);
    expect(JSON.parse(manifest.data!)).toMatchObject({ id: "/", scope: "/", start_url: "/", display: "standalone" });
    const result = await session.send("Page.getInstallabilityErrors");
    expect(result.installabilityErrors).toEqual([]);
  }
});
