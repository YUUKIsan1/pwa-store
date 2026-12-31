import { expect, test, type Page } from "@playwright/test";
import { score } from "../src/lib/score";

const url = "https://example.test/notes";
const email = "dummy@example.test";
const description = "共有前の非公開メモ";

async function interceptChecks(page: Page) {
  await page.route("**/api/check", (route) => {
    const origin = new URL(route.request().postDataJSON().url).origin;
    return route.fulfill({ json: {
      ...score(["https", "hsts"]), checkedAt: "2026-12-29T00:00:00Z", inputOrigin: origin, finalOrigin: origin,
    } });
  });
}

async function fillDetails(page: Page) {
  await page.getByLabel("アプリ名", { exact: true }).fill("Notes");
  await page.getByLabel("カテゴリ").selectOption("生産性・ノート");
  await page.getByLabel("紹介文").fill(description);
  await page.getByLabel("連絡先メール").fill(email);
  await page.getByRole("button", { name: "安全性をチェックする" }).click();
}

test("diagnosed path, preview and same-code retry stay inside the store", async ({ page }) => {
  await interceptChecks(page);
  const requests: { code: string; application?: Record<string, string> }[] = [];
  const external: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("github.com") || request.url().includes("dummy")) external.push(request.url());
  });
  await page.route("**/api/submissions", (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.abort();
    return route.fulfill({ json: { status: requests.length === 2 ? "received" : "returned",
      reason: requests.length === 2 ? null : "revise" } });
  });
  await page.goto("/check");
  await page.getByLabel("診断するURL").fill(url + "#PRIVATE");
  await page.getByRole("button", { name: "チェックする", exact: true }).click();
  await page.getByRole("link", { name: "このURLで掲載を申請する" }).click();
  await expect(page.getByLabel("アプリのURL")).toHaveValue(url);
  expect(page.url()).not.toContain("PRIVATE");
  await fillDetails(page);
  const confirm = page.getByRole("region", { name: "提出前の確認" });
  await expect(confirm.getByRole("heading", { name: "申請内容の確認" })).toBeInViewport();
  await expect(confirm).toContainText(description);
  await expect(confirm).toContainText(email);
  await expect(confirm).toContainText("30日");
  await expect(confirm).toContainText("運営だけ");
  await expect(confirm).toContainText("運営端末内のAI");
  await expect(confirm).toContainText("外部のAIサービスへの送信や、AIによる掲載の決定は行いません");
  expect(requests).toHaveLength(0);
  await page.getByRole("button", { name: "申請を送信する" }).click();
  await expect(confirm.getByRole("alert")).toContainText("通信が途切れました");
  await expect(confirm.getByRole("alert").locator("code")).toHaveText(requests[0].code);
  await expect(confirm).not.toContainText("まだ送信されていません");
  await page.getByRole("button", { name: "同じ内容で再試行" }).click();
  await expect(page.getByRole("heading", { name: "受付済み" })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0].application).toEqual({
    kind: "recommend", name: "Notes", url, email, category: "生産性・ノート", description,
  });
  const code = requests[0].code;
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "受付状況を確認" }).click();
  await page.getByLabel("受付コード").fill(code);
  await page.getByRole("button", { name: "状況を確認する" }).click();
  await expect(page.getByRole("heading", { name: "差し戻し" })).toBeVisible();
  expect(requests[2]).toEqual({ code });
  expect(page.url()).not.toContain(code);
  expect(external).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(code);
});

for (const [status, message] of [
  [409, "同じURLの申請があります。"],
  [429, "利用上限に達しました。"],
  [503, "現在、申請の受付と照会を停止しています。"],
] as const) {
  test(`a ${status} rejection does not present an unregistered lookup code`, async ({ page }) => {
    await interceptChecks(page);
    const codes: string[] = [];
    await page.route("**/api/submissions", (route) => {
      codes.push(route.request().postDataJSON().code);
      if (codes.length === 1) return route.fulfill({ status, json: { error: message, accepted: false } });
      return route.fulfill({ json: { status: "received", reason: null } });
    });
    await page.goto("/submit");
    await page.getByLabel("アプリのURL").fill(url);
    await fillDetails(page);
    await page.getByRole("button", { name: "申請を送信する" }).click();
    const confirm = page.getByRole("region", { name: "提出前の確認" });
    await expect(confirm.getByRole("alert")).toContainText(message);
    await expect(confirm).not.toContainText(codes[0]);
    await expect(confirm).not.toContainText("照会用の受付コード");
    if (status === 409) {
      await expect(confirm.getByRole("button", { name: "同じ内容で再試行" })).toHaveCount(0);
      await confirm.getByRole("button", { name: "入力内容を修正" }).click();
      await expect(page.getByLabel("アプリのURL")).toHaveValue(url);
    } else {
      await confirm.getByRole("button", { name: "同じ内容で再試行" }).click();
      await expect(page.getByRole("heading", { name: "受付済み" })).toBeVisible();
      expect(codes).toEqual([codes[0], codes[0]]);
    }
  });
}

test("an uncertain submission can be retried, and a diagnostic hold waits for staff", async ({ page }) => {
  await interceptChecks(page);
  const codes: string[] = [];
  await page.route("**/api/submissions", (route) => {
    codes.push(route.request().postDataJSON().code);
    if (codes.length === 1) return route.fulfill({ status: 503, json: { error: "受付状況を確認できません。" } });
    if (codes.length === 2) return route.fulfill({ status: 429, json: { error: "利用上限に達しました。" } });
    return route.fulfill({ json: { status: "held", reason: "unavailable" } });
  });
  await page.goto("/submit");
  await page.getByLabel("アプリのURL").fill(url);
  await fillDetails(page);
  await page.getByRole("button", { name: "申請を送信する" }).click();
  const alert = page.getByRole("region", { name: "提出前の確認" }).getByRole("alert");
  await expect(alert).toContainText("受付状況を確認できません");
  await expect(alert.locator("code")).toHaveText(codes[0]);
  await page.getByRole("button", { name: "同じ内容で再試行" }).click();
  await expect(alert).toContainText("利用上限に達しました");
  await expect(alert.locator("code")).toHaveText(codes[0]);
  await page.getByRole("button", { name: "同じ内容で再試行" }).click();
  const result = page.getByRole("region", { name: "申請の状況" });
  await expect(result).toContainText("保留");
  await expect(result).toContainText(/運営.*再確認/);
  await expect(result).not.toContainText("再試行");
  await page.getByRole("button", { name: "受付状況を確認" }).click();
  await page.getByLabel("受付コード").fill(codes[0]);
  await page.getByRole("button", { name: "状況を確認する" }).click();
  await expect(result).toContainText(/運営.*再確認/);
  expect(codes).toEqual([codes[0], codes[0], codes[0], codes[0]]);
});

test("editing an uncertain submission keeps its receipt through rechecking and a temporary limit", async ({ page }) => {
  await interceptChecks(page);
  const requests: { code: string; application: Record<string, string> }[] = [];
  await page.route("**/api/submissions", (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.abort();
    if (requests.length === 2) return route.fulfill({ status: 429, json: { error: "利用上限に達しました。" } });
    return route.fulfill({ json: { status: "received", reason: null } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/submit");
  await page.getByLabel("アプリのURL").fill(url);
  await fillDetails(page);
  await button("申請を送信する").click();
  await expect(page.getByText(/通信が途切れました/)).toBeVisible();
  const receipt = page.getByText(requests[0].code, { exact: true });
  await button("入力内容を修正").click();
  await expect(receipt).toBeVisible();
  await button("安全性をチェックする").click();
  await expect(receipt).toBeVisible();
  await expect(page.getByText(/まだ送信されていません/)).toHaveCount(0);
  await button("同じ内容で再試行").click();
  await expect(page.getByText("利用上限に達しました。")).toBeVisible();
  await expect(receipt).toBeVisible();
  await button("同じ内容で再試行").click();
  await expect(page.getByRole("heading", { name: "受付済み" })).toBeVisible();
  await expect(receipt).toBeVisible();
  expect(requests).toEqual([requests[0], requests[0], requests[0]]);
  await button("別のアプリを申請する").click();
  await expect(receipt).toHaveCount(0);
});

for (const keepEarlier of [false, true]) {
  test(`a 409 on an identical retry discards only the rejected code (earlier code: ${keepEarlier})`, async ({ page }) => {
    await interceptChecks(page);
    const codes: string[] = [];
    await page.route("**/api/submissions", (route) => {
      const { code } = route.request().postDataJSON();
      const retry = codes.includes(code);
      codes.push(code);
      if (!retry) return route.abort();
      return route.fulfill({ status: 409, json: { accepted: false, error: "同じURLの申請があります。" } });
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto("/submit");
    await page.getByLabel("アプリのURL").fill(url);
    await fillDetails(page);
    await button("申請を送信する").click();
    await expect(page.getByText(/通信が途切れました/)).toBeVisible();
    if (keepEarlier) {
      await button("入力内容を修正").click();
      await page.getByLabel("連絡先メール").fill("changed@example.test");
      await button("安全性をチェックする").click();
      await button("申請を送信する").click();
      await expect(page.getByText(/通信が途切れました/)).toBeVisible();
      expect(codes[1]).not.toBe(codes[0]);
    }
    const rejected = codes.at(-1)!;
    await button("入力内容を修正").click();
    await button("安全性をチェックする").click();
    await button("同じ内容で再試行").click();
    await expect(page.getByText("同じURLの申請があります。")).toBeVisible();
    expect(codes.at(-1)).toBe(rejected);
    await expect(page.getByText(rejected, { exact: true })).toHaveCount(0);
    if (keepEarlier) await expect(page.getByText(codes[0], { exact: true })).toBeVisible();
    await button("受付状況を確認").click();
    await expect(page.getByLabel("受付コード")).toHaveValue(keepEarlier ? codes[0] : "");
    await button("掲載を申請").click();
    await button("入力内容を修正").click();
    await button("安全性をチェックする").click();
    await expect(button("申請を送信する")).toBeVisible();
    await expect(page.getByText(rejected, { exact: true })).toHaveCount(0);
  });
}

test("changed details get a new code without losing the first code on conflict", async ({ page }) => {
  await interceptChecks(page);
  const codes: string[] = [];
  await page.route("**/api/submissions", (route) => {
    const data = route.request().postDataJSON();
    codes.push(data.code);
    if (codes.length === 1) return route.abort();
    if (data.application && data.code !== codes[0]) {
      return route.fulfill({ status: 409, json: { error: "同じURLの申請があります。" } });
    }
    return route.fulfill({ json: { status: "received", reason: null } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/submit");
  await page.getByLabel("アプリのURL").fill(url);
  await fillDetails(page);
  await button("申請を送信する").click();
  await expect(page.getByText(/通信が途切れました/)).toBeVisible();
  await button("入力内容を修正").click();
  await page.getByLabel("連絡先メール").fill("changed@example.test");
  await button("安全性をチェックする").click();
  await button("申請を送信する").click();
  await expect(page.getByText("同じURLの申請があります。")).toBeVisible();
  expect(codes[1]).not.toEqual(codes[0]);
  await expect(page.getByText(codes[1], { exact: true })).toHaveCount(0);
  await expect(page.getByText(codes[0], { exact: true })).toBeVisible();
  await button("受付状況を確認").click();
  await expect(page.getByLabel("受付コード")).toHaveValue(codes[0]);
  await button("状況を確認する").click();
  await expect(page.getByRole("heading", { name: "受付済み" })).toBeVisible();
  expect(codes[2]).toBe(codes[0]);
  await button("掲載を申請").click();
  await button("入力内容を修正").click();
  await page.getByLabel("連絡先メール").fill(email);
  await page.getByLabel("紹介文").fill("  " + description + "  ");
  await button("安全性をチェックする").click();
  await button("同じ内容で再試行").click();
  await expect(page.getByRole("heading", { name: "受付済み" })).toBeVisible();
  expect(codes[3]).toBe(codes[0]);
  expect(page.url()).not.toContain(codes[0]);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]))).not.toContain(codes[0]);
});

test("listed apps require the change route and show only the separate domain proof", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await interceptChecks(page);
  await page.route("**/api/submissions", (route) => {
    expect(route.request().postDataJSON().application.kind).toBe("change");
    return route.fulfill({ json: { status: "held", reason: "ownership", proof: {
      host: "_pwa-store.squoosh.app", value: "pwa-store-verification=67e93f15-de2e-4c05-b475-b12a93829c02",
    } } });
  });
  await page.goto("/submit");
  await page.getByLabel("アプリのURL").fill("https://squoosh.app/");
  await expect(page.getByText(/このアプリは掲載済みです/)).toBeVisible();
  await expect(page.getByRole("button", { name: "安全性をチェックする" })).toBeDisabled();
  await page.getByLabel("掲載情報の変更").check();
  await fillDetails(page);
  await expect(page.getByText(/変更には提供元/)).toBeVisible();
  await page.getByRole("button", { name: "申請を送信する" }).click();
  await expect(page.getByRole("heading", { name: "保留" })).toBeVisible();
  await expect(page.getByText("_pwa-store.squoosh.app")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
