import { expect, test } from "@playwright/test";
import { statsKey } from "../src/lib/catalog-stats";

test.use({ serviceWorkers: "block" });

test("catalog counts are opt-in, local, debounced and erasable", async ({ page, context }) => {
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), statsKey);
  const search = page.getByRole("searchbox");
  const launch = page.getByRole("link", { name: /^BentoPDFを試す/ });
  await context.route("https://www.bentopdf.com/**", (route) => route.fulfill({ contentType: "text/html", body: "App" }));
  const open = async () => {
    const popup = page.waitForEvent("popup");
    await launch.click();
    await (await popup).close();
  };
  await page.goto("/");
  await search.fill("PDF");
  await open();
  expect(await stored()).toBeNull();

  await page.goto("/policy");
  await page.getByRole("button", { name: "このブラウザで集計を開始" }).click();
  await expect(page.getByText("検索結果が0件の割合", { exact: false })).toContainText("未計測");
  await page.goto("/");
  await search.fill("private-search-abcd");
  await expect.poll(stored).toMatchObject({ searches: 1, empty: 1, days: 1, views: 0 });
  await search.fill("ＰＤＦを結合したい");
  await open();
  await open();
  const data = await stored();
  expect(data).toMatchObject({ searches: 2, empty: 1, views: 1, clicks: 2, clicked: 1, days: 1 });
  expect(JSON.stringify(data)).not.toMatch(/private|pdf|ＰＤＦ|http|install/i);
  await page.goto("/policy");
  const panel = page.locator("#catalog-stats");
  await expect(panel).toContainText("50%（1 / 2）");
  await expect(panel).toContainText("100%（1 / 1）");
  await panel.getByRole("button", { name: "集計を停止して記録を削除" }).click();
  expect(await stored()).toBeNull();
});
