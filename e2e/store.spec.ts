import { test, expect, type Page } from "@playwright/test";
import { apps } from "../src/data/apps";
import checks from "../src/data/checks.json";
import { inspect } from "../src/lib/check";
import { score } from "../src/lib/score";

const checkedAt = "2026-12-27T12:34:00.000Z";
const send = (page: Page) => page.getByRole("button", { name: "申請を送信する" });
const revise = (page: Page) => page.getByRole("button", { name: "入力内容を修正" });
const submit = (page: Page) => page.getByRole("button", { name: "安全性をチェックする" });

async function application(page: Page, url: string) {
  const requests: string[] = [];
  await page.route("**/api/check", async (route) => {
    const input = route.request().postDataJSON().url;
    requests.push(input);
    const inputOrigin = new URL(input).origin;
    const finalOrigin =
      inputOrigin === "https://old.test" ? "https://new.test" : inputOrigin.replace(/^http:/, "https:");
    await route.fulfill({ json: { ...score(["https"]), inputOrigin, finalOrigin, checkedAt } });
  });
  await page.goto("/submit");
  await page.getByLabel("アプリのURL").fill(url);
  await page.getByLabel("アプリ名").fill("メモ");
  await page.getByLabel("カテゴリ").selectOption("画像編集");
  await page.getByLabel("紹介文").fill("メモを共有");
  return requests;
}

test("failed diagnosis can be retried and the scored site is visible", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/check", async (route) => {
    if (++attempts === 1) return route.fulfill({ status: 502, json: { error: "接続できませんでした。" } });
    const report = await inspect(route.request().postDataJSON().url, async (url) => {
      const target = new URL("https://new.test/");
      if (url === "https://old.test/")
        return {
          url: target,
          status: 200,
          headers: { "content-type": "text/html", "x-content-type-options": "nosniff" },
          body: '<script src="https://ads.doubleclick.net/app.js"></script>',
        };
      if (url === "https://new.test/manifest.json")
        return {
          url: new URL(url),
          status: 200,
          headers: {},
          body: JSON.stringify({ icons: [{ src: "/logo.svg" }, { src: "/broken.png" }] }),
        };
      if (url === "https://new.test/logo.svg")
        return {
          url: new URL(url),
          status: 200,
          headers: { "content-type": "image/svg+xml" },
          body: "<svg/>",
        };
      throw new Error("Not found");
    });
    return route.fulfill({ json: report });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "URL診断" }).click();
  await expect(page).toHaveURL("/check");
  await expect(page.getByText("17項目で自動診断します。")).toBeVisible();
  const url = page.getByLabel("診断するURL");
  await url.fill("https://old.test/");
  const check = page.getByRole("button", { name: "チェックする" });
  await check.click();
  await expect(page.getByText("接続できませんでした。")).toBeVisible();
  await expect(url).toHaveValue("https://old.test/");
  await check.click();
  const result = page.getByRole("region", { name: "診断結果" });
  await expect(result).toContainText("https://old.test");
  await expect(result).toContainText("https://new.test");
  await expect(result.getByText("25", { exact: true })).toBeVisible();
  await expect(result.getByRole("listitem")).toHaveCount(17);
  await expect(result.getByText(/2件中1件.*取得失敗/)).toBeVisible();
  await expect(result.getByText(/1ドメイン.*doubleclick\.net/)).toBeVisible();
  await expect(result.getByText(/security\.txtを確認できませんでした/)).toBeVisible();
  await expect(page.getByText("接続できませんでした。")).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("published details retain the scoring version of each stored check", async ({ page }) => {
  for (const app of apps) {
    const legacy = !("version" in checks[app.slug]);
    await page.goto("/apps/" + app.slug);
    const result = page.getByRole("region", { name: "診断結果" });
    await expect(result).toBeHidden();
    await page.getByText("技術情報・診断結果").click();
    await expect(result.getByRole("listitem")).toHaveCount(legacy ? 15 : 17);
    const csp = result.getByRole("listitem").filter({ hasText: "Content-Security-Policy" });
    await expect(csp).toContainText(legacy ? "/ 10点" : "/ 6点");
    await expect(result.getByText("外部スクリプトとトラッカー")).toHaveCount(legacy ? 0 : 1);
  }
});

test("a controlling service worker caches static files only and recovers from offline launch", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
  const { statuses, badgeType, cached } = await page.evaluate(async () => {
    const responses = await Promise.all([
      fetch("/icon.svg"),
      fetch("/shield.svg?query=test"),
      fetch("/api/badge/renote"),
      fetch("/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
    ]);
    const entries = await Promise.all(
      (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
    );
    return {
      statuses: responses.map((r) => r.status),
      badgeType: responses[2].headers.get("content-type"),
      cached: entries.flat().map((request) => new URL(request.url).pathname + new URL(request.url).search),
    };
  });
  expect(statuses).toEqual([200, 200, 200, 400]);
  expect(badgeType).toBe("image/svg+xml; charset=utf-8");
  expect(cached).toContain("/icon.svg");
  expect(cached.some((key) => key.startsWith("/api/") || key.includes("?"))).toBe(false);
  await context.setOffline(true);
  try {
    const response = await page.reload({ waitUntil: "domcontentloaded" });
    expect(response?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole("heading", { name: "オフラインです" })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(page.getByLabel("診断するURL")).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole("link", { name: "再読み込み" }).click();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(page.getByRole("link", { name: "URL診断" })).toHaveAttribute("href", "/check");
});

test("clear search and category filters after an empty result, then switch installation guides", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み" }).click();
  await page.getByRole("button", { name: "デザイン" }).click();
  await page.getByRole("searchbox").fill("ReNote");
  await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
  await page.getByRole("button", { name: "検索条件をクリア" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.getByRole("button", { name: "すべて" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "ReNoteの詳細" }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel).toContainText("Chrome");
  await page.getByRole("tab", { name: "Android Chrome" }).click();
  await expect(panel).toContainText("Chrome");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "iPhone Safari" })).toBeFocused();
  await expect(panel).toContainText("Safari");
});

test("a public URL is used throughout and edits discard the report", async ({ page }) => {
  const requests = await application(page, "http://example.test/app?key=hidden#private");
  await expect(page.getByText("掲載の可否は運営が判断します。")).toBeVisible();
  const url = page.getByLabel("アプリのURL");
  await expect(page.getByText(/クエリを含まない公開URL/)).toBeVisible();
  await expect(submit(page)).toBeDisabled();
  await expect(send(page)).toHaveCount(0);
  await url.fill("http://example.test/app#private");
  await submit(page).click();
  await expect(send(page)).toBeVisible();
  await expect(page.getByRole("status")).toContainText("申請はまだ送信されていません");
  await expect(page.getByRole("status")).toContainText("運営の確認待ち");
  expect(requests).toEqual(["http://example.test/app"]);
  const preview = page.getByRole("region", { name: "提出前の確認" });
  await expect(preview).toContainText("http://example.test/app");
  await expect(preview).not.toContainText(/private|hidden/);
  await expect(preview.getByRole("link", { name: /GitHub/ })).toHaveCount(0);
  await page.getByText("診断結果を確認").click();
  await expect(preview.getByRole("region", { name: "診断結果" })).toContainText("https://example.test");
  await revise(page).click();
  await page.getByLabel("紹介文").fill("変更後");
  await expect(send(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "診断結果" })).toHaveCount(0);
  await expect(submit(page)).toBeEnabled();
});

test("a different origin requires a new public URL and a fresh diagnosis", async ({ page }) => {
  const requests = await application(page, "https://old.test/app");
  await submit(page).click();
  const report = page.getByRole("region", { name: "診断結果" });
  await expect(report).toContainText("https://new.test");
  await expect(report).toContainText("https://old.test");
  await expect(send(page)).toHaveCount(0);
  await page.getByRole("button", { name: "転送先を入力欄に反映" }).click();
  const url = page.getByLabel("アプリのURL");
  await expect(url).toHaveValue("https://new.test/");
  await expect(send(page)).toHaveCount(0);
  await url.fill("https://new.test/start");
  await submit(page).click();
  await expect(send(page)).toBeVisible();
  expect(requests).toEqual(["https://old.test/app", "https://new.test/start"]);
  const preview = page.getByRole("region", { name: "提出前の確認" });
  await expect(preview).toContainText("https://new.test/start");
  await expect(preview).not.toContainText("old.test");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a failed check after editing the URL leaves no score or submit button and allows retry", async ({
  page,
}) => {
  await application(page, "https://example.test/app");
  await submit(page).click();
  await expect(send(page)).toBeVisible();

  await revise(page).click();
  await page.getByLabel("アプリのURL").fill("http://source.test/app");
  await page.route(
    "**/api/check",
    (route) => route.fulfill({ status: 502, json: { error: "ページを取得できませんでした。" } }),
    { times: 1 },
  );
  await submit(page).click();
  const error = page.locator("form").getByRole("alert");
  await expect(error).toBeVisible();
  await expect(error).toContainText("ページを取得できませんでした。");
  await expect(page.getByRole("region", { name: "診断結果" })).toHaveCount(0);
  await expect(send(page)).toHaveCount(0);
  await expect(submit(page)).toBeEnabled();
  await submit(page).click();
  await expect(send(page)).toBeVisible();
  await expect(error).toHaveCount(0);
});
