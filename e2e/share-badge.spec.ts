import { expect, test, type Page } from "@playwright/test";
import dns from "node:dns/promises";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { mock } from "node:test";
import next from "next";
import { apps } from "../src/data/apps";
import { score as calculateScore } from "../src/lib/score";

const source = "https://source.test/public/app";
const destination = "https://destination.test/private?key=hidden";

// Next.js shares its production renderer across requests in one worker.
let app: ReturnType<typeof next>;
test.beforeAll(async () => {
  app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
});
test.afterAll(async () => {
  await app.close();
});

// Browser routing cannot intercept the server-side diagnosis. Isolate the
// loopback listener, simulated responses and request log for each test.
async function withSites(run: (origin: string, requests: string[]) => Promise<void>) {
  const requests: string[] = [];
  const server = http.createServer(app.getRequestHandler());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not start");
  const get = (url: URL, _options: unknown, respond: (response: Readable) => void) => {
    requests.push(url.href);
    const location =
      url.href === source
        ? destination
        : url.href === "https://redirect.test/"
          ? "https://destination.test/"
          : undefined;
    const scored = url.href === destination || url.pathname === "/app";
    const home = url.href === "https://destination.test/" || url.href === "https://different.test/";
    const body = scored ? '<html><a href="/privacy">Privacy</a></html>' : "<html></html>";
    const headers = scored
      ? {
          "content-type": "text/html",
          "strict-transport-security": "max-age=3600",
          "x-frame-options": "DENY",
        }
      : location
        ? { location }
        : {};
    respond(
      Object.assign(Readable.from([Buffer.from(body)]), {
        statusCode: location ? 302 : scored || home ? 200 : 404,
        headers,
      }),
    );
    return new EventEmitter();
  };
  mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  mock.method(http, "get", get);
  mock.method(https, "get", get);
  try {
    await run(`http://127.0.0.1:${address.port}`, requests);
  } finally {
    mock.restoreAll();
    server.close();
  }
}

async function clipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          if (sessionStorage.getItem("deny")) throw new Error("Clipboard denied");
          sessionStorage.setItem("copied", text);
        },
      },
    });
  });
}

test("copy, X and OGP replay the same public path across a redirect", async ({ page }) => {
  await clipboard(page);
  await withSites(async (origin, requests) => {
    const query = new URLSearchParams({ url: source });
    const sharedOrigin = process.env.STORE_ORIGIN || origin;
    const link = `${sharedOrigin}/check?${query}`;
    await page.goto(`${origin}/check?${query}`);
    const report = page.getByRole("region", { name: "診断結果" });
    await expect(report).toContainText("https://destination.test");
    const expected = calculateScore(["https", "hsts", "frame", "privacy", "scripts"]);
    const score = String(expected.score);
    await expect(report.locator("b").first()).toHaveText(score);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", link);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    const image = `${sharedOrigin}/check/og?${query}`;
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", image);
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", image);
    const copy = report.getByRole("button", { name: "結果リンクをコピー" });
    await copy.click();
    await expect(report.getByText("コピーしました")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(link);
    const intent = new URL((await report.getByRole("link", { name: "X でシェア" }).getAttribute("href"))!);
    expect(intent.origin + intent.pathname).toBe("https://x.com/intent/tweet");
    expect(intent.searchParams.get("url")).toBe(link);
    await expect(report).not.toContainText(/private|hidden/);
    const items = await report.getByRole("listitem").count();
    expect(items).toBe(expected.items.length);
    for (const meta of ['property="og:description"', 'name="twitter:description"']) {
      const description = await page.locator(`meta[${meta}]`).getAttribute("content");
      expect(description).toContain(`${items}項目`);
      expect(description).toContain(`${score}点`);
    }
    const beforeImage = requests.length;
    const png = await page.request.get(`${origin}/check/og?${query}`);
    expect(requests.slice(beforeImage, beforeImage + 2)).toEqual([source, destination]);
    expect(png.headers()["content-type"]).toBe("image/png");
    const data = await png.body();
    expect(data.subarray(1, 4).toString()).toBe("PNG");
    expect([data.readUInt32BE(16), data.readUInt32BE(20)]).toEqual([1200, 630]);

    await page.evaluate(() => sessionStorage.setItem("deny", "true"));
    await page.reload();
    await copy.click();
    const manual = report.getByRole("textbox", { name: "結果リンク" });
    await expect(manual).toHaveValue(link);
    await manual.focus();
    expect(await manual.evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!)).toBe(
      link.length,
    );
    await expect(report.locator("b").first()).toHaveText(score);

    // The home checker only knows origins. Confirm the new score before sharing a different page.
    await page.goto(`${origin}/check?url=https%3A%2F%2Fsource.test%2Fmissing`);
    await expect(page.getByRole("heading", { name: "診断できませんでした" })).toBeVisible();
    await expect(report).toHaveCount(0);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
    await page.getByRole("link", { name: "URLを入力して診断する" }).click();
    await page.evaluate(() => sessionStorage.removeItem("deny"));
    await page.getByLabel("診断するURL").fill(source);
    await page.getByRole("button", { name: "チェックする" }).click();
    await expect(report.locator("b").first()).toHaveText(score);
    await expect(copy).toHaveCount(0);
    await expect(report.getByRole("link", { name: "X でシェア" })).toHaveCount(0);
    await report.getByRole("link", { name: "トップページを再診断して共有する" }).click();
    const homeScore = calculateScore(["https", "scripts"]).score;
    expect(homeScore).not.toBe(expected.score);
    await expect(report.locator("b").first()).toHaveText(String(homeScore));
    await expect(copy).toBeEnabled();
    const home = new URLSearchParams({ url: "https://destination.test/" });
    const homeLink = `${sharedOrigin}/check?${home}`;
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", homeLink);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
      "content",
      new RegExp(`${homeScore}点`),
    );
    await copy.click();
    await expect(report.getByText("コピーしました")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(homeLink);
    const homeIntent = await report.getByRole("link", { name: "X でシェア" }).getAttribute("href");
    expect(new URL(homeIntent!).searchParams.get("url")).toBe(homeLink);
  });
});

for (const { input, status, finalOrigin } of [
  {
    input: "https://different.test/app?key=hidden#private",
    status: 200,
    finalOrigin: "https://different.test",
  },
  { input: "https://redirect.test/app", status: 302, finalOrigin: "https://destination.test" },
  { input: "https://missing.test/app", status: 404, finalOrigin: null },
]) {
  test(`a same-site /app result requires a separate check before sharing / (${status})`, async ({ page }) => {
    await clipboard(page);
    await withSites(async (origin, requests) => {
      const root = new URL("/", input).href;
      const query = new URLSearchParams({ url: root });
      const link = `${origin}/check?${query}`;
      await page.goto(origin + "/check");
      await page.getByLabel("診断するURL").fill(input);
      await page.getByRole("button", { name: "チェックする" }).click();
      const report = page.getByRole("region", { name: "診断結果" });
      const copy = page.getByRole("button", { name: "結果リンクをコピー" });
      const x = page.getByRole("link", { name: "X でシェア" });
      const original = calculateScore(["https", "hsts", "frame", "privacy", "scripts"]);
      await expect(report.locator("b").first()).toHaveText(String(original.score));
      await expect(report).toContainText(new URL(input).origin);
      await expect(copy).toHaveCount(0);
      await expect(x).toHaveCount(0);
      const recheck = report.getByRole("link", { name: "トップページを再診断して共有する" });
      await expect(recheck).toHaveAttribute("href", `/check?${query}`);
      expect(requests).not.toContain(root);
      await recheck.click();
      await expect(page).toHaveURL(link);
      if (!finalOrigin) {
        await expect(page.getByRole("heading", { name: "診断できませんでした" })).toBeVisible();
        await expect(report).toHaveCount(0);
        await expect(copy).toHaveCount(0);
        await expect(x).toHaveCount(0);
        await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
        return;
      }
      const checked = calculateScore(["https", "scripts"]);
      expect(checked.score).not.toBe(original.score);
      await expect(report.locator("b").first()).toHaveText(String(checked.score));
      await expect(report).toContainText(finalOrigin);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", link);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        `${origin}/check/og?${query}`,
      );
      await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
        "content",
        new RegExp(`${checked.score}点`),
      );
      await copy.click();
      await expect(report.getByText("コピーしました")).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(link);
      expect(new URL((await x.getAttribute("href"))!).searchParams.get("url")).toBe(link);
    });
  });
}

test("switching apps points the badge, both snippets and guide at the stored diagnosis", async ({ page, baseURL }) => {
  await clipboard(page);
  await page.goto("/badges");
  const selector = page.getByRole("navigation", { name: "バッジを表示するアプリ" });
  const embed = page.getByRole("region", { name: "安全バッジの埋め込み" });
  for (const { slug, name } of [...apps.slice(1), apps[0]]) {
    await selector.getByRole("link", { name: new RegExp(name) }).click();
    await expect(embed.getByRole("heading", { level: 2 })).toContainText(name);
    const detail = `/apps/${slug}#diagnosis`;
    const image = `/api/badge/${slug}`;
    await expect(embed.locator("img")).toHaveAttribute("src", image);
    await expect(embed.getByRole("link", { name: `${name} の安全バッジと診断結果` })).toHaveAttribute("href", detail);
    await embed.locator("img").evaluate((node: HTMLImageElement) => node.decode());
    await expect(embed.getByRole("link", { name: "リンク先の診断結果を見る" })).toHaveAttribute(
      "href",
      detail,
    );
    for (const format of ["Markdown", "HTML"]) {
      await embed.getByRole("button", { name: new RegExp(format) }).click();
      const value = await page.evaluate(() => sessionStorage.getItem("copied"));
      expect(value).toBe(await embed.getByLabel(`${format}の埋め込みコード`).textContent());
      expect(value).not.toContain("Verified");
      if (format === "Markdown") {
        expect(value).toContain("![PWA Storeで掲載状況を確認]");
        expect(value).toContain(`](${baseURL}${image})](${baseURL}${detail})`);
      } else {
        expect(value).toContain('alt="PWA Storeで掲載状況を確認"');
        expect(value).toContain(`href="${baseURL}${detail}"`);
        expect(value).toContain(`src="${baseURL}${image}"`);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await embed.getByRole("link", { name: "リンク先の診断結果を見る" }).click();
  await expect(page).toHaveURL(`/apps/${apps[0].slug}#diagnosis`);
  await expect(page.getByRole("heading", { name: "診断結果", exact: true })).toBeInViewport();
  await expect(embed).toBeHidden();
  await page.getByText("安全バッジの埋め込み", { exact: true }).click();
  await page.evaluate(() => sessionStorage.setItem("deny", "true"));
  await embed.getByRole("button", { name: /HTML/ }).click();
  await expect(embed.getByRole("status")).toContainText("下のコードを選択");
  await expect(embed.getByLabel("HTMLの埋め込みコード")).toContainText(
    `${baseURL}/api/badge/${apps[0].slug}`,
  );
});

test("badge deep links reveal the diagnosis while ordinary app links keep it collapsed", async ({ page }) => {
  const path = "/apps/excalidraw";
  const heading = page.getByRole("heading", { name: "診断結果", exact: true });
  await page.goto("/");
  const search = page.getByRole("searchbox");
  await search.fill("ホワイトボード");
  await page.getByRole("link", { name: "Excalidrawの詳細" }).click();
  await expect(page).toHaveURL(path);
  await expect(heading).toBeHidden();
  await page.getByText("安全バッジの埋め込み", { exact: true }).click();
  const badge = page.getByRole("link", { name: "Excalidraw の安全バッジと診断結果" });
  await badge.click();
  await expect(page).toHaveURL(path + "#diagnosis");
  await expect(heading).toBeInViewport();
  await page.getByText("技術情報・診断結果").click();
  await expect(heading).toBeHidden();
  await badge.click();
  await expect(heading).toBeInViewport();
  await page.goBack();
  await expect(search).toHaveValue("ホワイトボード");
  await page.goForward();
  await expect(page).toHaveURL(path + "#diagnosis");
  await expect(heading).toBeInViewport();

  // 先頭のリンクから戻ると履歴のスクロール位置も先頭になる。展開状態を確認する。
  await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
  await expect(search).toHaveValue("ホワイトボード");
  await page.goForward();
  await expect(heading).toBeVisible();

  await page.goto("/apps/squoosh#diagnosis");
  await expect(heading).toBeInViewport();
  await expect(page.getByRole("heading", { name: "Squoosh", exact: true })).toBeVisible();
});
