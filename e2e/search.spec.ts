import { expect, test, type Page } from "@playwright/test";
import { apps } from "../src/data/apps";
import { verifiedUsage } from "../src/data/usage";
import { filterApps, pageSize } from "../src/lib/directory";

function directory(page: Page) {
  return {
    search: page.getByRole("searchbox"),
    names: page.getByRole("heading", { level: 3 }),
    button: (name: string) => page.getByRole("button", { name, exact: true }),
    saved: page.getByRole("tab", { name: /保存済み/ }),
    rank: page.getByLabel("ランクで絞り込み"),
    order: page.getByLabel("並び替え"),
    back: page.getByRole("link", { name: "アプリ一覧に戻る" }),
  };
}

test("search by purpose finds approved tools even beyond the first page", async ({ page }) => {
  await page.goto("/#directory");
  const ui = directory(page);
  for (const [term, name, slug] of [
    ["コードを画像にしたい", "Carbon", "carbon"],
    ["ドット絵を描きたい", "JS Paint", "jspaint"],
    ["ブラウザ対応を調べたい", "Web Platform Status", "webstatus"],
    ["コードを書きたい", "LiveCodes", "livecodes"],
    ["ＱＲコード", "Mini QR", "mini-qr"],
    ["Markdownを書きたい", "StackEdit", "stackedit"],
    ["集中タイマー", "Pomofocus", "pomofocus"],
    ["チェスを学びたい", "Lichess", "lichess"],
    ["正規表現", "regex101", "regex101"],
    ["地図を見たい", "OpenStreetMap", "osm"],
  ]) {
    await ui.search.fill(term);
    await expect(ui.names).toHaveText([name]);
    await expect(page.getByRole("link", { name: name + "の詳細", exact: true })).toHaveAttribute("href", "/apps/" + slug);
  }
});

test("search by purpose, full-width tags and verified usage, then remove individual filters", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/");
  await ui.search.fill("写真を軽くしたい");
  await expect(ui.names).toHaveText(["Squoosh"]);
  await ui.search.fill("＃ホワイトボード　お絵描き");
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
  await ui.search.fill("ログイン不要");
  await expect(ui.names).toHaveText(apps.filter((app) => verifiedUsage[app.slug]?.noLogin).slice(0, pageSize).map((app) => app.name));
  await ui.search.fill("お絵描き");
  await ui.button("絞り込み").click();
  await ui.button("ログイン不要").click();
  await ui.button("無料").click();
  await expect(ui.names).toHaveText(["Excalidraw"]);
  await ui.button("絞り込み").click();
  await ui.button("ログイン不要を解除").click();
  await expect(ui.names).toHaveText(["Excalidraw"]);
  await ui.button("無料を解除").click();
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
  await expect(ui.search).toHaveValue("お絵描き");
  await ui.search.fill("無料 ReNote");
  await expect(ui.names).toHaveCount(0);
});

test("details return to both whiteboards, with no search text in any URL or share target", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/");
  const term = "ホワイトボード";
  await ui.search.fill(term);
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: /^Excalidrawを試す/ })).toHaveAttribute("href", "https://excalidraw.com");
  await page.getByRole("link", { name: "Excalidrawの詳細" }).press("Enter");
  await expect(page).toHaveURL("/apps/excalidraw");
  await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", "https://excalidraw.com");
  await page.getByRole("button", { name: "紹介ページを共有" }).click();
  const dialog = page.getByRole("dialog");
  const appShare = new URL((await dialog.getByRole("link", { name: "X でシェア" }).getAttribute("href"))!);
  expect(appShare.searchParams.get("url")).toEqual(page.url());
  expect(decodeURIComponent(appShare.href)).not.toContain(term);
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await page.getByText("技術情報・診断結果").click();
  const share = page.getByRole("region", { name: "診断結果" }).getByRole("link", { name: "X でシェア" });
  await expect(share).toHaveAttribute("href", /intent\/tweet/);
  const intent = new URL((await share.getAttribute("href"))!);
  const target = new URL(intent.searchParams.get("url")!);
  expect([...target.searchParams]).toEqual([["url", "https://excalidraw.com/"]]);
  const links = await page.getByRole("link").evaluateAll((items) => items.map((a) => a.getAttribute("href")));
  expect(decodeURIComponent(links.join(" "))).not.toContain(term);
  await ui.back.click();
  await expect(ui.search).toHaveValue(term);
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
  await page.goForward();
  await expect(page).toHaveURL("/apps/excalidraw");
  await page.goBack();
  await expect(ui.search).toHaveValue(term);
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
});

test("opening filters after returning keeps both whiteboards across forward and back", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/");
  await ui.search.fill("ホワイトボード");
  await page.getByRole("link", { name: "Excalidrawの詳細" }).click();
  await ui.back.click();
  await expect(ui.search).toHaveValue("ホワイトボード");
  await ui.button("絞り込み").click();

  await page.goForward();
  await expect(page).toHaveURL("/apps/excalidraw");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(ui.search).toHaveValue("ホワイトボード");
  await expect(ui.button("絞り込み")).toHaveAttribute("aria-expanded", "true");
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
});

test("the detail link restores the latest tab, query and filters after going forward", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/#directory");
  await ui.button("Excalidrawを保存").click();
  await ui.button("tldrawを保存").click();
  await ui.search.fill("ホワイトボード");
  await page.getByRole("link", { name: "Excalidrawの詳細" }).click();
  await page.waitForURL("/apps/excalidraw");
  await page.goBack();
  await expect(ui.search).toHaveValue("ホワイトボード");

  await ui.saved.click();
  await ui.search.fill("お絵描き");
  await ui.button("絞り込み").click();
  await ui.button("デザイン").click();
  await ui.button("無料").click();
  await ui.order.selectOption("score");
  await ui.button("絞り込み").click();
  await expect(ui.names).toHaveText(["Excalidraw"]);
  await ui.button("無料を解除").click();
  await expect(ui.names).toHaveCount(2);

  await page.goForward();
  await expect(page).toHaveURL("/apps/excalidraw");
  await ui.back.click();
  await expect(page).toHaveURL("/");
  await expect(ui.saved).toHaveAttribute("aria-selected", "true");
  await expect(ui.search).toHaveValue("お絵描き");
  await expect(ui.button("デザインを解除")).toBeVisible();
  await expect(ui.button("安全スコア順を解除")).toBeVisible();
  await expect(ui.names).toHaveCount(2);
});

test("the saved tab, all filters and sorting survive return from details and a detail reload", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/#directory");
  await ui.button("draw.ioを保存").click();
  await ui.button("Excalidrawを保存").click();
  await ui.button("ReNoteを保存").click();
  await ui.saved.click();
  await ui.button("絞り込み").click();
  await ui.button("デザイン").click();
  await ui.button("ログイン不要").click();
  await ui.button("無料").click();
  await ui.search.fill("図を描きたい");
  // 週次診断でAランクの対象がなくなっても詳細に遷移できる条件を使う。
  const subset = { saved: new Set(["drawio", "excalidraw"]), order: "score" } as const;
  const rank = filterApps({ ...subset, rank: "A" }).length ? "A" : "all";
  const expected = filterApps({ ...subset, rank });
  await ui.rank.selectOption(rank);
  await ui.order.selectOption("score");
  await expect(ui.names).toHaveText(expected.map((app) => app.name));
  await page.getByRole("link", { name: expected[0].name + "の詳細" }).click();
  await expect(page).toHaveURL("/apps/" + expected[0].slug);
  await page.reload();
  await ui.back.click();
  await expect(ui.saved).toHaveAttribute("aria-selected", "true");
  await expect(ui.search).toHaveValue("図を描きたい");
  await expect(ui.button("絞り込み")).toHaveAttribute("aria-expanded", "true");
  for (const label of ["デザイン", "ログイン不要", "無料"]) {
    await expect(ui.button(label)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(ui.rank).toHaveValue(rank);
  await expect(ui.order).toHaveValue("score");
  await expect(ui.names).toHaveText(expected.map((app) => app.name));
});

test("direct links and new tabs do not inherit the previous query, even for the same app", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/#directory");
  await ui.search.fill("ホワイトボード");
  const detail = page.getByRole("link", { name: "Excalidrawの詳細" });
  const opened = page.context().waitForEvent("page", { timeout: 4500 });
  await detail.click({ button: "middle" });
  const other = await opened;
  await directory(other).back.click();
  await expect(directory(other).names).toHaveCount(Math.min(pageSize, apps.length));
  await other.close();
  await expect(ui.search).toHaveValue("ホワイトボード");
  await detail.click();
  await expect(page).toHaveURL("/apps/excalidraw");
  await ui.back.click();
  await expect(ui.search).toHaveValue("ホワイトボード");
  await page.goto("/apps/excalidraw");
  await ui.back.click();
  await expect(page).toHaveURL("/#directory");
  await expect(ui.search).toHaveValue("");
  await expect(ui.names).toHaveCount(Math.min(pageSize, apps.length));
});

test("zero-result suggestions clear conflicting filters and stay inside a saved library", async ({ page }) => {
  const ui = directory(page);
  await page.goto("/");
  await ui.button("ReNoteを保存").click();
  await ui.button("絞り込み").click();
  await ui.button("デザイン").click();
  await ui.search.fill("写真を軽くしたい");
  await expect(ui.button("写真を軽くしたい")).toHaveCount(0);
  await ui.button("絞り込みを外して1件を表示").click();
  await expect(ui.names).toHaveText(["Squoosh"]);
  await expect(ui.search).toHaveValue("写真を軽くしたい");
  await ui.button("絞り込み").click();
  await ui.button("デザイン").click();
  await ui.search.fill("対象外");
  await ui.button("写真を軽くしたい").click();
  await expect(ui.names).toHaveText(["Squoosh"]);
  await expect(ui.search).toBeFocused();
  await ui.saved.click();
  await expect(ui.names).toHaveCount(0);
  await expect(ui.button("お絵描き")).toHaveCount(0);
  await ui.button("メモを取りたい").click();
  await expect(ui.saved).toHaveAttribute("aria-selected", "true");
  await expect(ui.names).toHaveText(["ReNote"]);
});
