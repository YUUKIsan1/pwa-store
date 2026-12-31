import { expect, test } from "@playwright/test";
import { statsKey } from "../src/lib/catalog-stats";

test.use({ serviceWorkers: "block" });

for (const [label, ua, detail] of [
  ["iPhone Safari", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1", "共有"],
  ["Android Chrome", "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36", "ショートカット"],
  ["その他", "Mozilla/5.0 (Linux; Android 14; K; wv) Version/4.0 Chrome/140.0 Mobile Safari/537.36", "ブックマーク"],
]) {
  test(`${label} is selected by browser, independent of viewport`, async ({ page }) => {
    await page.addInitScript(ua => Object.defineProperty(navigator, "userAgent", { value: ua }), ua);
    await page.goto("/apps/svgomg");
    await page.getByRole("button", { name: "端末への追加方法" }).click();
    const guide = page.locator("#install-guide");
    await expect(guide).toBeFocused();
    await expect(guide.getByRole("tab", { name: label })).toHaveAttribute("aria-selected", "true");
    await expect(guide.getByRole("tabpanel")).toContainText(detail);
    await expect(guide).toContainText("PWA Store");
    await expect(guide.getByRole("link")).toHaveAttribute("href", "https://jakearchibald.github.io/svgomg/");
    await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", "https://jakearchibald.github.io/svgomg/");
  });
}

test("manual browser choice, keyboard navigation and standalone fallback work at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/apps/renote");
  const guide = page.locator("#install-guide");
  const other = guide.getByRole("tab", { name: "その他" });
  await expect(other).toHaveAttribute("aria-selected", "true");
  await other.press("ArrowRight");
  const iphone = guide.getByRole("tab", { name: "iPhone Safari" });
  await expect(iphone).toBeFocused();
  await iphone.press("End");
  await expect(other).toBeFocused();
  await other.press("ArrowLeft");
  const browser = guide.getByRole("combobox");
  for (const [key, expected] of [["safari", "Dockに追加"], ["edge", "Edge"], ["chrome", "キャスト、保存、共有"]]) {
    await browser.selectOption(key);
    await expect(guide.getByRole("tabpanel")).toContainText(expected);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("tab", { name: /PC/ }).press("Home");
  await expect(iphone).toBeFocused();
});

test("guide impressions and link clicks are separately opt-in and store events never confirm another app", async ({ page, context }) => {
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null"), statsKey);
  const sent: string[] = [];
  await context.route("https://squoosh.app/**", route => route.fulfill({ contentType: "text/html", body: "App" }));
  page.on("request", request => {
    if (request.url().includes("/api/metrics")) sent.push(request.url());
  });
  const visit = async () => {
    await page.goto("/apps/squoosh");
    await page.getByRole("button", { name: "端末への追加方法" }).click();
    await expect(page.getByRole("tabpanel")).toBeInViewport();
  };
  const launch = async () => {
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Squooshを開く" }).click()]);
    await expect(popup).toHaveURL("https://squoosh.app/");
    await popup.close();
  };
  await visit();
  await launch();
  expect(await read()).toBeNull();

  const start = page.getByRole("button", { name: "このブラウザで集計を開始" });
  const stop = page.getByRole("button", { name: "集計を停止して記録を削除", exact: true });
  await page.goto("/policy");
  await start.click();
  await visit();
  await launch();
  expect(await read()).not.toHaveProperty("guideClicks");
  await page.goto("/policy");
  await stop.click();
  await page.getByRole("checkbox", { name: /端末への追加手順/ }).check();
  await start.click();
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/apps/squoosh");
  await expect(page.getByRole("tabpanel")).not.toBeInViewport();
  expect(await read()).toMatchObject({ guideViews: 0, guideClicks: 0 });
  await page.getByRole("button", { name: "端末への追加方法" }).click();
  await expect.poll(read).toMatchObject({ guideViews: 1, guideClicks: 0 });
  await page.getByRole("tab", { name: "Android Chrome" }).click();
  await launch();
  await page.getByRole("tab", { name: "その他" }).click();
  await launch();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("beforeinstallprompt"));
    window.dispatchEvent(new Event("appinstalled"));
  });
  const stats = await read();
  expect(stats).toMatchObject({ guideViews: 1, guideClicks: 1, clicks: 0, views: 0, days: 0 });
  expect(JSON.stringify(stats)).not.toMatch(/squoosh|Chrome|Android|http|install|complete/i);
  expect(sent).toEqual([]);
  await expect(page.locator("#install-guide")).not.toContainText(/追加済み|インストール済み|インストール完了/);
  await page.goto("/policy");
  await expect(page.locator("#catalog-stats")).toContainText("表示 1回・リンクのクリック 1回");
  await stop.click();
  expect(await read()).toBeNull();
});

test("restricted browser storage cannot prevent ordinary launch through the guide", async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", {
    get() { throw new DOMException("Storage is blocked", "SecurityError"); },
  }));
  await context.route("https://squoosh.app/**", route => route.fulfill({ contentType: "text/html", body: "App" }));
  await page.goto("/apps/squoosh");
  await page.getByRole("tab", { name: "Android Chrome" }).click();
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Squooshを開く" }).click()]);
  await expect(popup).toHaveURL("https://squoosh.app/");
  await popup.close();
});
