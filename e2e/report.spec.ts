import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { apps } from "../src/data/apps";

test.use({ serviceWorkers: "block" });

// Intercept every external destination, including any accidental request to a reported site.
async function captureExternal(context: BrowserContext, baseURL: string | undefined) {
  const requests: string[] = [];
  await context.route(
    (url) => url.origin !== baseURL,
    async (route) => {
      const request = route.request();
      requests.push(request.method() + " " + request.url());
      await route.fulfill({ contentType: "text/html", body: "<h1>Issue preview</h1>" });
    },
  );
  return requests;
}

const listed = (page: Page) => page.getByRole("combobox", { name: "掲載アプリを選択" });
const reason = (page: Page) => page.getByRole("combobox", { name: "通報理由" });
const details = (page: Page) => page.getByLabel("問題の詳細");
const submit = (page: Page) => page.getByRole("button", { name: "GitHubで通報内容を確認する" });

async function expectIssue(page: Page, requests: string[], title: string, body: string) {
  const expected = new URL("https://github.com/YUUKIsan1/pwa-store/issues/new");
  expected.searchParams.set("title", title);
  expected.searchParams.set("body", body);
  await expect(page).toHaveURL(expected.href);
  expect(requests).toEqual(["GET " + expected.href]);
}

test("details preselect the right app and the Issue uses the last selection", async ({
  page,
  context,
  baseURL,
}) => {
  const requests = await captureExternal(context, baseURL);
  for (const app of apps) {
    await page.goto("/apps/" + app.slug);
    await page.getByRole("link", { name: "問題を報告する" }).click();
    await expect(page).toHaveURL("/report?slug=" + app.slug);
    await expect(listed(page)).toHaveValue(app.slug);
    await expect(page.locator("form").getByText(app.url, { exact: true })).toBeVisible();
  }
  const selected = apps[0];
  await listed(page).selectOption(selected.slug);
  await reason(page).selectOption("その他");
  await details(page).fill("読み込みに失敗");
  await reason(page).selectOption("リンク切れ");
  await details(page).fill("起動時に404");
  await submit(page).click();
  await expectIssue(
    page,
    requests,
    `【通報】${selected.name}｜リンク切れ`,
    `## 通報対象\n\n    ${selected.name}\n    ${selected.url}\n\n## 通報理由\n\nリンク切れ\n\n## 詳細\n\n    起動時に404`,
  );
});

test("unknown and duplicate slugs require an explicit choice", async ({ page, context, baseURL }) => {
  const requests = await captureExternal(context, baseURL);
  for (const query of ["slug=unknown", "slug=renote&slug=squoosh", "slug=renote&slug=renote"]) {
    await page.goto("/report?" + query);
    await expect(page.getByText(/指定されたアプリを特定できません/)).toBeVisible();
    await expect(listed(page)).toHaveValue("");
    await reason(page).selectOption("その他");
    await details(page).fill("確認をお願いします");
    await submit(page).click();
    await expect(listed(page)).toBeFocused();
    await listed(page).selectOption(apps[0].slug);
    await expect(page.getByText(/指定されたアプリを特定できません/)).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});

test("switching to URL mode preserves the report through errors and drops the old app", async ({
  page,
  context,
  baseURL,
}) => {
  const requests = await captureExternal(context, baseURL);
  await page.goto("/report?slug=renote");
  await expect(listed(page)).toHaveValue("renote");
  await reason(page).selectOption("フィッシング");
  const description = "別のサイトでログインを要求\n@sample &labels=spam";
  await details(page).fill(description);
  await page.getByRole("radio", { name: "URLを入力" }).check();
  const url = page.getByLabel("通報するURL");
  const error = page.locator("form").getByRole("alert");
  for (const [input, message] of [
    ["http://localhost/", "公開用"],
    ["https://example.org/app?token=private", "認証情報"],
    ["https://example.org/" + "x".repeat(493), "512文字"],
  ]) {
    await url.fill(input);
    await submit(page).click();
    await expect(error).toContainText(message);
    await expect(reason(page)).toHaveValue("フィッシング");
    await expect(details(page)).toHaveValue(description);
    expect(requests).toEqual([]);
  }
  await url.fill("https://example.org/app");
  await expect(error).toHaveCount(0);
  await submit(page).click();
  await expectIssue(
    page,
    requests,
    "【通報】指定URL｜フィッシング",
    "## 通報対象\n\n    https://example.org/app\n\n## 通報理由\n\nフィッシング\n\n## 詳細\n\n    別のサイトでログインを要求\n    @sample &labels=spam",
  );
});

test("overlong details are not silently truncated and checking the policy keeps the draft", async ({
  page,
  context,
  baseURL,
}) => {
  const requests = await captureExternal(context, baseURL);
  await page.goto("/report?slug=renote");
  await reason(page).selectOption("過剰権限");
  const longText = "あ".repeat(501);
  await details(page).fill(longText);
  await submit(page).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("500文字");
  await expect(details(page)).toHaveValue(longText);
  expect(requests).toEqual([]);
  await details(page).fill("カメラの許可を要求");
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: /安全基準・通報後の対応を見る/ }).click();
  const policy = await popup;
  await expect(policy).toHaveURL("/policy");
  await expect(policy.getByRole("heading", { name: "安全基準・ポリシー" })).toBeVisible();
  await expect(policy.getByText(/ストア内の申請は非公開です/)).toBeVisible();
  await expect(policy.getByText(/メールアドレスは審査上の問い合わせにのみ使用/)).toBeVisible();
  await policy.close();
  await expect(listed(page)).toHaveValue("renote");
  await expect(reason(page)).toHaveValue("過剰権限");
  await expect(details(page)).toHaveValue("カメラの許可を要求");
  expect(requests).toEqual([]);
  await submit(page).click();
  await expectIssue(
    page,
    requests,
    "【通報】ReNote｜過剰権限",
    "## 通報対象\n\n    ReNote\n    https://re-note-bate-frontend.vercel.app\n\n## 通報理由\n\n過剰権限\n\n## 詳細\n\n    カメラの許可を要求",
  );
});
