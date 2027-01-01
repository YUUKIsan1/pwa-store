import { expect, test, type Page } from "@playwright/test";
import { candidates } from "../catalog/pending";
import { apps } from "../src/data/apps";
import { pageSize } from "../src/lib/directory";

const initialCount = Math.min(pageSize, apps.length);

test.use({ serviceWorkers: "block" });

async function expectFirstScreen(page: Page) {
  await expect(page.getByRole("searchbox", { name: "アプリを検索" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Squooshの詳細" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("写真を圧縮・変換", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("squoosh.app", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: /^Squooshを試す/ })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

test("search and a usable app appear before scrolling, with access to diagnosis and submission", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/PWA Store.*すぐに使えるWebアプリ/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("すぐに使えるWebアプリ");
  await expectFirstScreen(page);
  const nav = page.getByRole("navigation", { name: "メイン" });
  await expect(nav.getByRole("link", { name: "URL診断" })).toHaveAttribute("href", "/check");
  await expect(nav.getByRole("link", { name: "掲載を申請" })).toHaveAttribute("href", "/submit");
  await page.getByRole("searchbox").fill("写真を軽くしたい");
  await expect(page.getByRole("tab", { name: /すべて/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Squoosh"]);
  await page.getByRole("tab", { name: "おすすめ" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.getByRole("article")).toHaveCount(4);
});

test("recommendations show the launch domain even on narrow screens", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    const href = await card.getByRole("link", { name: /を試す/ }).getAttribute("href");
    await expect(card.getByText(new URL(href!).hostname, { exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("each listing shows its destination and offers separate detail, save and launch actions", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: `全${apps.length}件を見る` }).click();
  await expect(page.getByRole("article")).toHaveCount(initialCount);
  for (let count = initialCount; count < apps.length; count += pageSize) {
    await page.getByRole("button", { name: /^さらに\d+件を表示/ }).click();
  }
  await expect(page.getByRole("article")).toHaveCount(apps.length);
  for (const app of apps) {
    const card = page.getByRole("article").filter({ has: page.getByText(app.name, { exact: true }) });
    await expect(card.getByText(new URL(app.url).hostname, { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: app.name + "の詳細" })).toHaveAttribute("href", "/apps/" + app.slug);
    await expect(card.getByRole("button", { name: app.name + "を保存" })).toBeVisible();
    const launch = card.getByRole("link", { name: app.name + "を試す" });
    await expect(launch).toHaveAttribute("href", app.url);
    await expect(launch).toHaveAttribute("target", "_blank");
    await expect(launch).toHaveAttribute("rel", "noopener noreferrer");
  }
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const wraps = await page.getByRole("heading", { level: 3 }).evaluateAll((names) =>
    names.filter((name) => name.clientHeight > Math.ceil(parseFloat(getComputedStyle(name).lineHeight)))
      .map((name) => name.textContent),
  );
  expect(wraps).toEqual([]);
});

test("policy links to the original MIT notices for the new icons", async ({ page, request }) => {
  await page.goto("/policy");
  for (const [name, slug, author] of [["Carbon", "carbon", "Carbon"], ["JS Paint", "jspaint", "Isaiah Odhner"]]) {
    const path = `/licenses/${slug}.txt`;
    await expect(page.getByRole("link", { name: name + " の著作権表示とMITライセンス" })).toHaveAttribute("href", path);
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const notice = await response.text();
    expect(notice).toContain("Copyright (c) 2022 " + author);
    expect(notice).toContain("Permission is hereby granted");
  }
});

test("pending listings cannot be opened or embedded through public routes", async ({ request, page }) => {
  await page.goto("/#directory");
  await expect(page.getByRole("article")).toHaveCount(initialCount);
  const search = page.getByRole("searchbox");
  for (const { name, slug } of candidates) {
    await search.fill(name);
    await expect(page.getByRole("link", { name: name + "の詳細", exact: true })).toHaveCount(0);
    for (const path of [`/apps/${slug}`, `/apps/${slug}/og`, `/api/badge/${slug}`, `/apps/${slug}.png`]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      await response.dispose();
    }
  }
});

test("search covers hidden cards and detail navigation restores the expanded list", async ({ page }) => {
  await page.goto("/#directory");
  await expect(page.getByRole("article")).toHaveCount(initialCount);
  // Restore a shorter page while the published directory still fits on one page.
  const limit = Math.min(apps.length - 1, pageSize);
  if (limit < pageSize) {
    await page.evaluate((limit) => {
      const storeResults = { tab: "すべて", filtersOpen: false, category: "すべて", term: "",
        rank: "all", order: "recommended", free: false, noLogin: false, limit };
      history.replaceState({ ...history.state, storeResults }, "");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }, limit);
  }
  await expect(page.getByRole("article")).toHaveCount(limit);
  const more = page.getByRole("button", { name: /^さらに\d+件を表示/ });
  await more.press("Enter");
  const next = apps[limit];
  const link = page.getByRole("link", { name: next.name + "の詳細" });
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
  await link.press("Enter");
  await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
  await expect(link).toBeInViewport();
  const search = page.getByRole("searchbox");
  await search.fill(next.name);
  await expect(link).toBeVisible();
  await search.clear();
  await expect(page.getByRole("article")).toHaveCount(initialCount);
  await expect(more).toHaveCount(apps.length > pageSize ? 1 : 0);
  await search.fill("ＳＶＧ　無料");
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["SVGOMG"]);
});

test("the checker keeps a small sample and can diagnose any custom URL", async ({ page }) => {
  // A date formatter must not initialize the full directory on the checker.
  await page.route("**/*", (route) =>
    route.request().headers()["next-router-prefetch"] ? route.abort() : route.continue());
  await page.addInitScript((marker) => {
    const normalize = String.prototype.normalize;
    String.prototype.normalize = function (form) {
      if (this.includes(marker)) document.documentElement.dataset.indexBuilt = "true";
      return normalize.call(this, form);
    };
  }, apps[0].keywords[0]);
  await page.goto("/check");
  const hero = page.getByRole("heading", { name: /安全チェッカー/ }).locator("..");
  await expect(hero.getByRole("button")).toHaveText(["チェックする", "ReNote", "Squoosh", "Excalidraw", "DevDocs"]);
  await expect(page.getByLabel("診断するURL")).toBeEditable();
  expect(await page.locator("html").getAttribute("data-index-built")).toBeNull();
});

test("the directory link still reaches every app from details and the desktop menu", async ({ page }) => {
  await page.goto("/apps/devdocs");
  await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
  await expect(page).toHaveURL("/#directory");
  await expect(page.getByRole("article")).toHaveCount(initialCount);
  await page.getByRole("tab", { name: "おすすめ" }).click();
  await expect(page.getByRole("article")).toHaveCount(4);
  const menu = page.getByRole("link", { name: "アプリ一覧", exact: true });
  if (await menu.isVisible()) {
    await menu.click();
    await expect(page.getByRole("article")).toHaveCount(initialCount);
  }
});

test("the header restores all apps after a search, including repeated visits to #directory", async ({ page }, testInfo) => {
  // ヘッダーの一覧リンクが表示される最小幅とPC幅で確認する。
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/");
  const menu = page.getByRole("link", { name: "アプリ一覧", exact: true });
  const search = page.getByRole("searchbox");
  const filters = page.getByRole("button", { name: "絞り込み", exact: true });
  const cards = page.getByRole("article");
  await search.fill("該当なし");
  await expect(cards).toHaveCount(0);
  await menu.click();
  await expect(page).toHaveURL("/#directory");
  await expect(search).toHaveValue("");
  await expect(cards).toHaveCount(initialCount);

  await filters.click();
  await page.getByRole("button", { name: "デザイン", exact: true }).click();
  await page.getByLabel("ランクで絞り込み").selectOption("A");
  await page.getByLabel("並び替え").selectOption("score");
  await search.fill("ReNote");
  await expect(cards).toHaveCount(0);
  await expect(page).toHaveURL("/#directory");
  await menu.press("Enter");
  await expect(search).toHaveValue("");
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(apps.slice(0, pageSize).map((app) => app.name));
  await expect(page.getByLabel("並び替え")).toHaveValue("recommended");
});

for (const [link, path, heading] of [
  ["Squooshの詳細", "/apps/squoosh", "Squoosh"],
  ["URL診断", "/check", "PWA 安全チェッカー"],
  ["掲載を申請", "/submit", "アプリの掲載申請"],
]) {
  test(`browser history restores the header directory after visiting ${path}`, async ({ page }, testInfo) => {
    if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/");
    await page.getByRole("link", { name: "アプリ一覧", exact: true }).click();
    await expect(page).toHaveURL("/#directory");
    await expect(page.getByRole("article")).toHaveCount(initialCount);

    const title = page.getByRole("heading", { level: 1 });
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(title).toHaveText(heading);

    await page.goBack();
    await expect(page).toHaveURL("/#directory");
    await expect(page.getByRole("tab", { name: /すべて/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("article")).toHaveCount(initialCount);

    await page.goForward();
    await expect(page).toHaveURL(path);
    await expect(title).toHaveText(heading);
  });
}

test.describe("direct launch", () => {
  test.use({ hasTouch: true, colorScheme: "dark" });

  test("browsing and saving stay local until a deliberate launch, independently of details", async ({
    context, page, baseURL,
  }, testInfo) => {
    const touch = testInfo.project.name === "mobile";
    if (touch) await page.setViewportSize({ width: 390, height: 844 });
    const requests: string[] = [];
    await context.route(
      (url) => url.origin !== baseURL || url.pathname === "/api/check" ||
        (url.pathname === "/check" && url.searchParams.has("url")),
      async (route) => {
        requests.push(route.request().url());
        await route.fulfill({ contentType: "text/html", body: "App" });
      },
    );
    await page.goto("/");
    await expectFirstScreen(page);
    const detail = page.getByRole("link", { name: "Squooshの詳細" });
    const save = page.getByRole("button", { name: "Squooshを保存" });
    const trial = page.getByRole("link", { name: "Squooshを試す（squoosh.appを新しいタブで開く）" });
    if (touch) {
      await save.tap();
    } else {
      await detail.focus();
      await page.keyboard.press("Tab");
      await expect(save).toBeFocused();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(trial).toBeFocused();
    }
    await expect(page.getByRole("tab", { name: /保存済み/ })).toHaveAccessibleName(/^保存済み\s*1$/);
    await expect(page).toHaveURL("/");
    expect(requests).toEqual([]);
    const opened = page.waitForEvent("popup");
    if (touch) await trial.tap();
    else await page.keyboard.press("Enter");
    const popup = await opened;
    await expect(popup).toHaveURL("https://squoosh.app/");
    await popup.close();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("button", { name: "Squooshの保存を解除" })).toBeVisible();
    if (touch) await detail.tap();
    else await detail.press("Enter");
    await expect(page).toHaveURL("/apps/squoosh");
    expect(requests).toEqual(["https://squoosh.app/"]);
  });
});
