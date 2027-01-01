import { expect, test } from "@playwright/test";
import { collections } from "../src/lib/discovery";

test.use({ serviceWorkers: "block" });

test("home links to every collection, with stable shared URLs and usable cards", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.route("https://**", route => route.fulfill({ body: "Application" }));
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "アプリを見つける" });
  const paths = await menu.locator("a").evaluateAll(links => links.map(link => link.getAttribute("href")));
  expect(paths.sort()).toEqual(collections.map(page => "/discover/" + page.path).sort());
  for (const [name, path] of [["新着アプリ","new"],["写真を投稿する前に","feature/images"],["画像編集","category/images"]]) {
    await menu.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    const url = new URL("/discover/" + path, page.url()).href;
    await expect(page).toHaveURL(url);
    const cards = page.getByRole("article");
    if (path === "new") {
      await expect(cards.first()).toContainText("掲載日 2027/01/01");
      await expect(cards.last()).toContainText("掲載情報の更新日 2026/12/29");
    } else if (path === "feature/images") {
      await expect(page.getByText("選んだ理由")).toHaveCount(3);
    }
    await page.getByRole("searchbox").fill("private-search");
    await expect(cards).toHaveCount(0);
    await page.getByRole("button",{ name:"URLをコピー" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await page.getByRole("button", { name: "検索条件をクリア" }).click();
    await page.getByRole("button", { name: "JS Paintを保存" }).click();
    const popup = page.waitForEvent("popup");
    await page.getByRole("link", { name: /^JS Paintを試す/ }).click();
    const app = await popup;
    await expect(app).toHaveURL("https://jspaint.app/");
    await app.close();
    await page.getByRole("link", { name: "JS Paintの詳細" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("JS Paint");
    await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
    await expect(page).toHaveURL(url);
    await page.getByRole("button", { name: "JS Paintの保存を解除" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("link", { name:"トップに戻る" }).click();
  }
});

test("back restores collection position, search and filters without adding private terms to URLs", async ({ page }) => {
  await page.goto("/discover/new");
  await page.getByRole("button",{name:"絞り込み",exact:true}).click();
  await page.getByLabel("並び替え").selectOption("score");
  const last = page.getByRole("link",{name:/の詳細$/}).last();
  await last.scrollIntoViewIfNeeded();
  const previous = await page.evaluate(() => scrollY);
  expect(previous).toBeGreaterThan(0);
  await last.click();
  await expect(page).toHaveURL(/\/apps\//);
  await page.goBack();
  await expect(page.getByLabel("並び替え")).toHaveValue("score");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(previous,0);
  await page.getByRole("searchbox").fill("ドット絵を描きたい");
  await page.getByRole("link", { name:"JS Paintの詳細" }).click();
  await page.getByRole("link", { name:"アプリ一覧に戻る" }).click();
  await expect(page).toHaveURL(/\/discover\/new$/);
  await expect(page.getByRole("searchbox")).toHaveValue("ドット絵を描きたい");
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("unknown collections return a real 404", async ({ request }) => {
  expect((await request.get("/discover/category/unknown")).status()).toBe(404);
});
