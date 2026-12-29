import { expect, test } from "@playwright/test";
import { statsKey } from "../src/lib/catalog-stats";

test.use({ serviceWorkers: "block" });

test("resuming the same list checks the JST day and expiry without counting a second view", async ({ page }) => {
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), statsKey);
  const at = (date: string) => page.clock.setFixedTime(new Date(date));
  async function visibility(hidden: boolean) {
    await page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }

  await at("2026-01-01T14:59:00Z");
  await page.goto("/policy");
  await page.getByRole("button", { name: "このブラウザで集計を開始" }).click();
  await page.goto("/");
  await page.getByRole("searchbox").fill("Squoosh");
  await expect.poll(stored).toMatchObject({ days: 1, views: 1, searches: 1 });
  await visibility(true);
  await at("2026-01-01T15:01:00Z");
  await visibility(false);
  await expect.poll(stored).toMatchObject({ days: 2, views: 1, searches: 1 });
  await visibility(true);
  await at("2026-01-28T15:01:00Z");
  await visibility(false);
  await expect.poll(stored).toBeNull();
});

test("catalog counts are opt-in, local, debounced and erasable", async ({ page, context }) => {
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), statsKey);
  const search = page.getByRole("searchbox");
  const launch = page.getByRole("link", { name: /^Squooshを試す/ });
  await context.route("https://squoosh.app/**", (route) => route.fulfill({ contentType: "text/html", body: "App" }));
  const open = async () => {
    const popup = page.waitForEvent("popup");
    await launch.click();
    await (await popup).close();
  };
  await page.goto("/");
  await search.fill("Squoosh");
  await open();
  expect(await stored()).toBeNull();

  await page.goto("/policy");
  await page.getByRole("button", { name: "このブラウザで集計を開始" }).click();
  await expect(page.getByText("検索結果が0件の割合", { exact: false })).toContainText("未計測");
  await page.goto("/");
  await search.fill("private-search-abcd");
  await expect.poll(stored).toMatchObject({ searches: 1, empty: 1, days: 1, views: 0 });
  await search.fill("Ｓｑｕｏｏｓｈ");
  await open();
  await open();
  const data = await stored();
  expect(data).toMatchObject({ searches: 2, empty: 1, views: 1, clicks: 2, clicked: 1, days: 1 });
  expect(JSON.stringify(data)).not.toMatch(/private|squoosh|Ｓｑｕｏｏｓｈ|http|install/i);
  await page.goto("/policy");
  const panel = page.locator("#catalog-stats");
  await expect(panel).toContainText("50%（1 / 2）");
  await expect(panel).toContainText("100%（1 / 1）");
  await panel.getByRole("button", { name: "集計を停止して記録を削除" }).click();
  expect(await stored()).toBeNull();
});
