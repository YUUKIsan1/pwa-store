import { expect, test } from "@playwright/test";
import { apps } from "../src/data/apps";
import { observations } from "../src/data/app-details";

test("saving and removing on a detail page updates the same filtered library", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("写真を軽くしたい");
  const open = page.getByRole("link", { name: "Squooshの詳細" });
  const back = page.getByRole("link", { name: "アプリ一覧に戻る" });
  await open.click();
  await expect(page).toHaveURL("/apps/squoosh");
  await page.getByRole("button", { name: "Squooshを保存" }).click();
  const remove = page.getByRole("button", { name: "Squooshの保存を解除" });
  await expect(remove).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(remove).toHaveAttribute("aria-pressed", "true");
  await back.click();
  await expect(page.getByRole("searchbox")).toHaveValue("写真を軽くしたい");
  await expect(remove).toHaveAttribute("aria-pressed", "true");
  const library = page.getByRole("tab", { name: /保存済み/ });
  await library.click();
  await expect(library).toHaveAttribute("aria-selected", "true");
  await open.click();
  await expect(page).toHaveURL("/apps/squoosh");
  await remove.click();
  await expect(page.getByRole("button", { name: "Squooshを保存" })).toHaveAttribute("aria-pressed", "false");
  await back.click();
  await expect(library).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("保存済みのアプリはありません。")).toBeVisible();
  await page.reload();
  await expect(library).toHaveAccessibleName(/保存済み\s*0/);
});

test("copy and X share the clean detail URL while diagnosis keeps the original public path", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(value: string) {
          if (sessionStorage.deny) throw new Error("denied");
          sessionStorage.copied = value;
        },
      },
    });
  });
  const url = baseURL + "/apps/svgomg";
  await page.goto(url + "?private=example#section");
  const launch = page.getByRole("link", { name: "アプリを開く" });
  const original = "https://jakearchibald.github.io/svgomg/";
  await expect(launch).toHaveAttribute("href", original);
  await expect(launch).toHaveAttribute("target", "_blank");
  const share = page.getByRole("button", { name: "紹介ページを共有" });
  await share.click();
  const dialog = page.getByRole("dialog", { name: "紹介ページを共有" });
  const intent = new URL((await dialog.getByRole("link", { name: "X でシェア" }).getAttribute("href"))!);
  expect(intent.origin).toEqual("https://x.com");
  expect(intent.searchParams.get("url")).toEqual(url);
  await dialog.getByRole("button", { name: "紹介リンクをコピー" }).click();
  await expect(dialog.getByText("コピーしました")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.copied)).toEqual(url);
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  await page.getByText("技術情報・診断結果").click();
  const report = page.getByRole("region", { name: "診断結果" });
  await report.getByRole("button", { name: "結果リンクをコピー" }).click();
  await expect(report.getByText("コピーしました")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.copied)).toEqual(baseURL + "/check?" + new URLSearchParams({ url: original }));
  await page.evaluate(() => { sessionStorage.deny = "yes"; });
  await page.reload();
  await share.click();
  await dialog.getByRole("button", { name: "紹介リンクをコピー" }).click();
  await expect(dialog.getByRole("textbox", { name: "紹介リンク" })).toHaveValue(url);
});

test("each listing has its own preview and dated evidence only for recorded observations", async ({ page, request }) => {
  for (const app of apps) {
    const path = "/apps/" + app.slug;
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(app.name);
    await expect(page.getByText(app.gettingStarted)).toBeVisible();
    await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", app.url);
    const record = observations[app.slug];
    const check = page.getByRole("region", { name: "動作確認" });
    await expect(check).toContainText("オフライン利用は未確認です。データの処理場所は実測していません");
    if (record) {
      await expect(check).toContainText(record.device);
      await expect(check).toContainText(record.checkedOn.replaceAll("-", "/"));
      await expect(check).toContainText(record.action);
    } else {
      await expect(check).toContainText("実機での動作、");
      await expect(check).not.toContainText(/\d{4}\/\d{2}/);
    }
    if (record?.screen) {
      const image = page.getByAltText(record.screen.alt);
      await expect(image).toBeVisible();
      expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1280);
      await expect(page.getByRole("link", { name: "画面の出典" })).toHaveAttribute("href", record.screen.source);
    } else {
      await expect(page.getByRole("heading", { name: app.name + "の使い始め方" })).toBeVisible();
    }
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(new URL(canonical!).pathname).toBe(path);
    const meta = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`);
    await expect(meta("og:url")).toHaveAttribute("content", canonical!);
    await expect(meta("og:title")).toHaveAttribute("content", new RegExp(app.name));
    for (const tag of ["og:image", "twitter:image"]) {
      await expect(meta(tag)).toHaveAttribute("content", canonical + "/og");
    }
    const response = await request.get(path + "/og");
    expect(response.headers()["content-type"]).toMatch(/^image\/png/);
    const png = await response.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  }
  expect((await request.get("/apps/unknown/og")).status()).toBe(404);
});

test("unknown usage and missing images keep steps, device tabs and controls usable at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route("**/screens/renote.jpg", (route) => route.abort());
  for (const slug of ["renote", "tldraw"]) {
    await page.goto("/apps/" + slug);
    await expect(page.getByRole("heading", { name: /の使い始め方/ })).toBeVisible();
    const usage = page.getByRole("region", { name: "利用条件" });
    await expect(usage.getByText("未確認", { exact: true })).toHaveCount(slug === "renote" ? 1 : 2);
    if (slug === "renote") await expect(usage.getByText("必要", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Android Chrome" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("Chrome");
    await page.getByRole("button", { name: /を保存$/ }).click();
    await page.getByRole("button", { name: "紹介ページを共有" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.getByRole("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});
