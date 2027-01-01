import { expect, test } from "@playwright/test";
import { candidates } from "../../catalog/pending";
import { decideListing } from "../../scripts/listings";
import { apps } from "../../src/data/apps";
import { observations } from "../../src/data/app-details";
import { verifiedUsage } from "../../src/data/usage";
import { lastCheck, pageSize } from "../../src/lib/directory";
import { collections } from "../../src/lib/discovery";
import { connect } from "../../src/lib/intake-db";

test.use({ serviceWorkers: "block" });

const app = apps.find(({ slug }) => slug === "squoosh")!;
const badge = "/api/badge/squoosh";
const detail = "/apps/squoosh";
const launch = "/open/squoosh";

async function withOperator(run: (control: (action: "pause" | "restore") => Promise<void>) => Promise<void>, target = app) {
  const url = new URL(process.env.LISTINGS_TEST_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/pwa_test");
  const operator = connect(url.href);
  try {
    await operator`set role pwa_listing_operator`;
    const [prior] = await operator`select max(version) as version from listing.decisions where slug = ${target.slug}`;
    let version = prior.version ?? 0;
    let paused = false;
    const control = async (action: "pause" | "restore") => {
      const reason = action === "pause" ? "safety" : "resolved";
      const result = await decideListing(operator, target, version, action, reason, async () => true, async () => {
        const [clock] = await operator`select clock_timestamp() as now`;
        return { ...lastCheck(target), checkedAt: clock.now.toISOString() };
      });
      expect(result).toBe(action === "pause" ? "公開を停止しました。" : "掲載を復旧しました。");
      paused = action === "pause";
      version++;
    };
    try {
      await run(control);
    } finally {
      if (paused) await control("restore");
    }
  } finally {
    await operator.end();
  }
}

test("public documents return 503 during a listing outage and recover on the next request", async ({ request, page }) => {
  const url = new URL(process.env.LISTINGS_TEST_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/pwa_test");
  const db = connect(url.href);
  const paths = ["/", "/badges", ...apps.map(app => "/apps/" + app.slug),
    ...collections.map(item => "/discover/" + item.path)];
  const headers = { "User-Agent": "Googlebot/2.1" };
  try {
    // Only the disposable database is affected. Keep the app running through recovery.
    await db`alter view listing.paused rename to paused_offline`;
    try {
      for (const path of paths) {
        const response = await request.get(path, { headers, maxRedirects: 0 });
        expect(response.status(), path).toBe(503);
        expect(response.headers()["retry-after"]).toBe("300");
        expect(response.headers()["cache-control"]).toContain("no-store");
        expect(response.headers()["x-robots-tag"]).toBeUndefined();
        const html = await response.text();
        expect(html).toContain("掲載状況を確認できません");
        expect(html).not.toMatch(/noindex|squoosh|\/open\/|listing\.paused/i);
      }
      expect((await request.head(detail)).status()).toBe(503);
      expect((await page.goto(detail))?.status()).toBe(503);
      await expect(page.getByRole("heading", { name: "掲載状況を確認できません" })).toBeVisible();
      expect((await request.get("/sitemap.xml")).status()).toBe(503);
      for (const path of ["/check", "/policy", "/apps/squoosh.png"]) {
        expect((await request.get(path)).status(), path).toBe(200);
      }
      for (const path of ["/apps/unknown", "/discover/unknown"]) {
        expect((await request.get(path)).status(), path).toBe(404);
      }
    } finally {
      await db`alter view listing.paused_offline rename to paused`;
    }
    await page.getByRole("link", { name: "再読み込み" }).click();
    await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", launch);
    for (const path of paths) {
      const response = await request.get(path, { headers });
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      expect(html, path).toContain('rel="canonical"');
      expect(html, path).not.toContain("noindex");
    }
    expect(await (await request.get("/sitemap.xml")).text()).toContain(detail);
  } finally {
    await db.end();
  }
});

test("history restores filters and bookmarks but rechecks the listing before displaying it", async ({ page }) => {
  await withOperator(async (control) => {
    await page.goto("/");
    const initial = await page.evaluate(() => performance.timeOrigin);
    await page.getByRole("button", { name: "Squooshを保存" }).click();
    const term = "写真を軽くしたい";
    await page.getByRole("searchbox").fill(term);
    await page.getByRole("link", { name: "Squooshの詳細" }).click();
    const open = page.getByRole("link", { name: "アプリを開く" });
    await expect(open).toBeVisible();
    await control("pause");
    // Hold the new server response so a briefly visible, cached launch link fails the test.
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    await page.route((url) => url.pathname === "/", async (route) => {
      await waiting;
      await route.continue();
    });
    try {
      await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
      await expect(page.getByText("掲載状況を確認しています…")).toBeVisible();
      await expect(page.getByRole("link", { name: /^Squoosh/ })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveValue(term);
    await expect(page.getByRole("link", { name: /^Squoosh/ })).toHaveCount(0);
    await page.goForward();
    await expect(page.getByRole("heading", { name: /掲載を一時停止/ })).toBeVisible();
    await expect(open).toHaveCount(0);
    await control("restore");
    await page.goBack();
    await expect(page.getByRole("searchbox")).toHaveValue(term);
    await expect(page.getByRole("button", { name: "Squooshの保存を解除" })).toBeVisible();
    await page.goForward();
    await expect(open).toHaveAttribute("href", launch);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(initial);
  });
});

for (const path of ["/", "/#directory"]) {
  test(`a listing refresh restores the expanded home directory at ${path}`, async ({ page }) => {
    await page.goto(path);
    if (path === "/") await page.getByRole("button", { name: /^全\d+件を見る/ }).click();
    const cards = page.getByRole("article");
    for (let count = pageSize; count < apps.length; count += pageSize) {
      await expect(cards).toHaveCount(count);
      await page.getByRole("button", { name: /^さらに\d+件を表示/ }).click();
    }
    await expect(cards).toHaveCount(apps.length);
    const last = cards.last().getByRole("link", { name: /の詳細$/ });
    await last.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(0);
    await last.click();
    const back = page.getByRole("link", { name: "アプリ一覧に戻る" });
    await expect(back).toBeVisible();
    if (path === "/") await back.click();
    else await page.goBack();
    await expect(cards).toHaveCount(apps.length);
    await expect(last).toBeInViewport();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
  });
}

test("a listing refresh keeps the scroll offset after returning to new arrivals", async ({ page }) => {
  await page.goto("/discover/new");
  const last = page.getByRole("link", { name: /の詳細$/ }).last();
  await last.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await last.click();
  await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(before, 0);
  await page.evaluate(() => window.scrollTo(0, 280));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(280);
  await page.goForward();
  await expect(page.getByRole("link", { name: "アプリ一覧に戻る" })).toBeVisible();
  await page.goBack();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(280);
  await page.getByRole("navigation", { name: "メイン" }).getByRole("link", { name: "URL診断" }).click();
  await expect(page).toHaveURL(/\/check$/);
  await page.goBack();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("a hidden collection waits for the recheck before measuring a changed search result", async ({ page }) => {
  const modes: string[] = [];
  await page.route("**/api/metrics", route => {
    const { type, mode } = route.request().postDataJSON();
    if (type === "view") modes.push(mode);
    return route.fulfill({ json: type === "join" ? { key: crypto.randomUUID() } : {} });
  });
  await page.goto("/policy");
  await page.getByRole("checkbox", { name: /入口別の集計/ }).check();
  await page.getByRole("button", { name: "同意して今回の全体集計に参加" }).click();
  await expect(page.getByRole("button", { name: "全体集計を停止して記録を削除" })).toBeEnabled();
  await withOperator(async control => {
    await page.goto("/discover/category/images");
    await page.getByRole("searchbox").fill("写真を軽くしたい");
    await page.getByRole("link", { name: "Squooshの詳細" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Squoosh");
    await control("pause");
    modes.length = 0;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname === "/discover/category/images", async route => {
      await waiting;
      await route.continue();
    });
    try {
      await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
      await expect(page.getByText("掲載状況を確認しています…")).toBeVisible();
      await page.waitForTimeout(1000);
      expect(modes).toEqual([]);
    } finally {
      release();
    }
    await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
    await expect.poll(() => modes).toEqual(["empty"]);
  });
});

test("a collection rechecks on back, hides a paused app in all entries and restores it", async ({ page }) => {
  const paths = ["/discover/feature/images","/discover/new","/discover/category/images"];
  await withOperator(async control => {
    await page.goto(paths[0]);
    await page.getByRole("searchbox").fill("ドット絵を描きたい");
    await page.getByRole("link", { name: "JS Paintの詳細" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("JS Paint");
    await control("pause");
    await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
    await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveValue("ドット絵を描きたい");
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("link", { name:/JS Paint/ })).toHaveCount(0);
    }
    await control("restore");
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("link", { name:/^JS Paintを試す/ })).toHaveAttribute("href", "/open/jspaint");
    }
  }, apps.find(item => item.slug === "jspaint")!);
});

test("empty category keeps a way out and is hidden on home", async ({ page }) => {
  await withOperator(async control => {
    await control("pause");
    await page.goto("/");
    await expect(page.locator('a[href="/discover/category/maps"]')).toHaveCount(0);
    await page.goto("/discover/category/maps");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    const xml = await (await page.request.get("/sitemap.xml")).text();
    expect(xml).not.toContain("/discover/category/maps");
    expect(xml).not.toContain("/apps/osm");
    expect(xml).toContain("/discover/new");
    await expect(page.getByText("現在、この一覧で公開中のアプリはありません。")).toBeVisible();
    await page.getByRole("link", { name:"すべてのアプリから探す" }).click();
    await expect(page.getByRole("tab", { name:/すべて/ })).toHaveAttribute("aria-selected","true");
  }, apps.find(item => item.slug === "osm")!);
});

test("guarded launches cover the public catalog and exclude every pending app", async ({ request }) => {
  for (const { slug, url } of apps) {
    const response = await request.get(`/open/${slug}`, { maxRedirects: 0 });
    expect(response.status(), slug).toBe(307);
    expect(response.headers().location, slug).toBe(url);
  }
  for (const { slug } of candidates) {
    for (const suffix of ["", "?source=usage", "?source=screen"]) {
      const response = await request.get(`/open/${slug}${suffix}`, { maxRedirects: 0 });
      expect(response.status(), slug + suffix).toBe(404);
      expect(response.headers().location).toBeUndefined();
    }
  }
});

test("source redirects use only the registered URL, including its query or fragment", async ({ request }) => {
  const redirect = (path: string) => request.get(path, { maxRedirects: 0 });
  for (const { slug } of apps) {
    const sources = { usage: verifiedUsage[slug]?.source, screen: observations[slug]?.screen?.source };
    for (const [kind, source] of Object.entries(sources)) {
      const response = await redirect(`/open/${slug}?source=${kind}&url=https://other.test/`);
      expect(response.status()).toBe(source ? 307 : 404);
      expect(response.headers().location).toBe(source);
      expect(response.headers()["cache-control"]).toContain("no-store");
    }
  }
  for (const query of ["source=", "source=https://other.test/", "source=usage&source=screen"]) {
    const response = await redirect(`${launch}?${query}`);
    expect(response.status()).toBe(404);
    expect(response.headers().location).toBeUndefined();
  }
});

test("source and guide links on an already open detail respect suspension and restoration", async ({
  page, context, request, baseURL,
}) => {
  const external: string[] = [];
  await context.route((url) => url.origin !== baseURL, (route) => {
    external.push(route.request().url());
    return route.fulfill({ status: 200, body: "unexpected external navigation" });
  });
  await withOperator(async (control) => {
    await page.goto(detail);
    const links = {
      usage: page.getByRole("link", { name: /確認$/ }),
      screen: page.getByRole("link", { name: "画面の出典" }),
      guide: page.getByRole("link", { name: "Squooshを開く" }),
    };
    for (const link of Object.values(links)) await expect(link).toBeVisible();
    await control("pause");
    for (const link of Object.values(links)) {
      const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
      await expect(popup).toHaveURL(detail);
      await expect(popup.getByRole("heading", { name: /掲載を一時停止/ })).toBeVisible();
      await popup.close();
    }
    expect(external).toEqual([]);
    await control("restore");
    for (const [kind, link] of Object.entries(links)) {
      const href = kind === "guide" ? launch : `${launch}?source=${kind}`;
      await expect(link).toHaveAttribute("href", href);
      const response = await request.get(href, { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(kind === "guide" ? app.url : new URL(app.url).href);
    }
  });
});

test("a persisted pageshow rechecks a restored document", async ({ page }) => {
  await withOperator(async (control) => {
    await page.goto("/badges?app=squoosh");
    await expect(page.getByLabel("HTMLの埋め込みコード")).toContainText(badge);
    await control("pause");
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(page.getByRole("heading", { name: /掲載を一時停止/ })).toBeVisible();
    await expect(page.getByLabel("HTMLの埋め込みコード")).toHaveCount(0);
  });
});

test("a badge embedded before suspension keeps a neutral accessible name", async ({ page }) => {
  await withOperator(async (control) => {
    await page.goto("/badges?app=squoosh");
    const snippet = page.getByLabel("HTMLの埋め込みコード");
    await expect(snippet).toContainText(badge);
    const html = await snippet.innerText();
    await control("pause");
    await page.setContent(html);
    await page.locator("img").evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.getByRole("link")).toHaveAccessibleName("PWA Storeで掲載状況を確認");
    await expect(page.getByRole("img")).toHaveAccessibleName("PWA Storeで掲載状況を確認");
  });
});

test("a live suspension protects old launch links, deep links, OG and badges until reviewed restoration", async ({
  page, request,
}) => {
  const destination = () => request.get(launch + "?url=https://other.test", { maxRedirects: 0 });
  await withOperator(async (control) => {
    await page.goto("/");
    const trial = page.getByRole("link", { name: /^Squooshを試す/ });
    await expect(trial).toHaveAttribute("href", launch);
    await page.getByRole("button", { name: "Squooshを保存" }).click();
    expect((await destination()).headers().location).toBe(app.url);
    expect(await (await request.get(badge)).text()).toContain("Verified");
    expect((await request.get(detail + "/og")).status()).toBe(200);
    await control("pause");

    const stale = await destination();
    expect(stale.status()).toBe(307);
    expect(stale.headers().location).toBe(detail);
    expect(stale.headers()["cache-control"]).toContain("no-store");
    await page.reload();
    await expect(trial).toHaveCount(0);
    await page.getByRole("tab", { name: /保存済み/ }).click();
    await expect(page.getByText(/掲載停止中のアプリは非表示/)).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
    await page.getByRole("tab", { name: /すべて/ }).click();
    await page.getByRole("searchbox").fill("写真を軽くしたい");
    await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
    await page.goto("/check");
    await expect(page.getByRole("button", { name: "Squoosh" })).toHaveCount(0);

    for (const path of [detail + "#diagnosis", "/badges?app=squoosh"]) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator('link[rel="canonical"], meta[property="og:url"]')).toHaveCount(0);
      await expect(page.getByRole("heading", { name: /掲載を一時停止/ })).toBeVisible();
      await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveCount(0);
      await expect(page.locator("#install-guide")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "端末への追加方法" })).toHaveCount(0);
      await expect(page.getByText(/技術情報・診断結果|埋め込みコード/)).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(/squoosh.app|safety|resolved|Verified/);
    }
    await page.goto("/badges");
    await expect(page.getByRole("link", { name: /Squoosh/ })).toHaveCount(0);
    const stopped = await request.get(badge);
    expect(stopped.headers()["cache-control"]).toContain("no-store");
    const svg = await stopped.text();
    expect(svg).toContain("掲載停止中");
    expect(svg).not.toMatch(/Verified|\/100|safety|resolved/);
    expect((await request.get(detail + "/og")).status()).toBe(404);
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain(detail);
    expect((await request.get("/open/unknown")).status()).toBe(404);

    await control("restore");
    await page.goto(detail);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    expect(await (await request.get("/sitemap.xml")).text()).toContain(detail);
    await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", launch);
    await page.goto("/");
    await page.getByRole("tab", { name: /保存済み/ }).click();
    await expect(trial).toBeVisible();
    expect((await destination()).headers().location).toBe(app.url);
    expect(await (await request.get(badge)).text()).toContain("Verified");
    expect((await request.get(detail + "/og")).status()).toBe(200);
  });
});
