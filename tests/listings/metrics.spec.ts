import { expect, test } from "@playwright/test";
import { apps } from "../../src/data/apps";
import { statsKey } from "../../src/lib/catalog-stats";
import { connect } from "../../src/lib/intake-db";
import { participationKey, periodLabel, periodStart } from "../../src/lib/metrics";

test.use({ serviceWorkers: "block" });

function localTestDatabase() {
  const url = new URL(process.env.LISTINGS_TEST_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/pwa_test");
  return connect(url.href);
}

test("sharing is independent of local history and stops before a failed deletion is retried", async ({ page, context }) => {
  const messages: { type: string; mode?: string; view?: string }[] = [];
  const statuses: number[] = [];
  const path = "**/api/metrics";
  page.on("request", request => {
    if (request.url().endsWith("/api/metrics")) messages.push(request.postDataJSON());
  });
  page.on("response", response => {
    if (response.url().endsWith("/api/metrics")) statuses.push(response.status());
  });
  const search = page.getByRole("searchbox");
  const local = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null"), statsKey);
  const participation = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null"), participationKey);
  await context.route("**/open/squoosh", route => route.fulfill({ body: "App" }));
  await page.goto("/");
  await expect(page.getByText("おすすめは運営が選定", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "人気ランキング" })).toHaveCount(0);
  await page.goto("/policy");
  await page.getByRole("button", { name: "このブラウザで集計を開始" }).click();
  await expect(page.locator("#catalog-stats")).toContainText("未計測");
  await page.goto("/");
  await search.fill("private-before-consent");
  await expect.poll(local).toMatchObject({ searches: 1, empty: 1 });
  expect(messages).toEqual([]);

  await page.goto("/policy");
  await page.getByRole("button", { name: "同意して今回の全体集計に参加" }).click();
  const stop = page.getByRole("button", { name: "全体集計を停止して記録を削除" });
  await expect(stop).toBeEnabled();
  expect(messages).toEqual([{ type: "join", start: periodStart() }]);
  await page.goto("/");
  await search.fill("private-after-consent");
  await expect.poll(() => messages.some(m => m.mode === "empty")).toBe(true);
  await search.fill("Squoosh");
  await page.getByRole("button", { name: "Squooshを保存" }).click();
  await page.getByRole("button", { name: "Squooshの保存を解除" }).click();
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: /^Squooshを試す/ }).click();
  await (await popup).close();
  await expect.poll(() => messages.some(m => m.type === "click")).toBe(true);
  await expect.poll(() => statuses.length).toBe(messages.length);
  expect(statuses.every(status => status === 200)).toBe(true);
  expect(messages.filter(m => m.type === "save")).toHaveLength(1);
  expect(messages.find(m => m.type === "save")?.view).toEqual(messages.find(m => m.type === "click")?.view);
  expect(JSON.stringify(messages)).not.toMatch(/private|searches|bookmarks|https?:|term/i);

  await page.goto("/policy");
  await page.route(path, route => route.abort());
  await stop.click();
  await expect(page.locator("#participation")).toContainText("削除が完了していません");
  expect(await participation()).toMatchObject({ stopped: true });
  const count = messages.length;
  await page.goto("/");
  await search.fill("private-stopped");
  await expect.poll(local).toMatchObject({ empty: 3 });
  expect(messages).toHaveLength(count);
  await page.unroute(path);
  await page.goto("/policy");
  await page.getByRole("button", { name: "停止済みの記録の削除を再試行" }).click();
  await expect(page.locator("#participation")).toContainText("今回の参加記録を削除しました");
  expect(await participation()).toBeNull();
  expect(await local()).toMatchObject({ empty: 3 });
  const db = localTestDatabase();
  try {
    expect(await db`select digest from metrics.members`).toHaveLength(0);
  } finally {
    await db.end();
  }
});

test("entry metrics require separate consent and never add ranking votes", async ({ page, context }) => {
  const posts: { entry?: string; type:string; mode?:string }[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/metrics")) posts.push(request.postDataJSON());
  });
  const join = page.getByRole("button", { name:"同意して今回の全体集計に参加" });
  const stop = page.getByRole("button", { name:"全体集計を停止して記録を削除" });
  await page.goto("/policy");
  await join.click();
  await expect(stop).toBeEnabled();
  await page.goto("/discover/new");
  await page.getByRole("button", { name:"Carbonを保存" }).click();
  await page.waitForTimeout(1000);
  expect(posts.map(item => item.type)).toEqual(["join"]);
  await page.goto("/policy");
  await stop.click();
  await expect(join).toBeEnabled();
  await page.getByRole("checkbox",{ name:/入口別の集計/ }).check();
  await join.click();
  await expect(stop).toBeEnabled();
  await context.route("**/open/squoosh", route => route.fulfill({ body:"App" }));
  await page.goto("/discover/feature/images");
  await page.getByRole("searchbox").fill("never-send-search");
  await expect.poll(() => posts.some(item => item.entry==="feature" && item.mode==="empty")).toBe(true);
  await page.goto("/discover/category/images");
  const popup = page.waitForEvent("popup");
  await page.getByRole("link",{name:/^Squooshを試す/}).click();
  await (await popup).close();
  await page.goto("/discover/new");
  await page.getByRole("button",{ name:"JS Paintを保存" }).click();
  const db = localTestDatabase();
  try {
    await expect.poll(async () => (await db`select * from metrics.entry_views where clicked or saved or mode='empty'`).length).toBe(3);
    expect(posts).toContainEqual(expect.objectContaining({ entry:"new", type:"save" }));
    expect(posts).toContainEqual(expect.objectContaining({ entry:"category", type:"click" }));
    expect(JSON.stringify(posts)).not.toMatch(/never-send-search|images|discover|https?:/);
    expect(await db`select * from metrics.votes`).toHaveLength(0);
    await page.goto("/policy");
    await stop.click();
    await expect(join).toBeEnabled();
    expect(await db`select * from metrics.entry_visits`).toHaveLength(0);
  } finally {
    await db.end();
  }
});

test("restoring a collection keeps one measured search including later saves and clicks", async ({ page, context }) => {
  const posts: { entry: string; type: string; view: string; mode: string }[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/metrics") && request.postDataJSON().entry) posts.push(request.postDataJSON());
  });
  await context.route("**/open/jspaint", route => route.fulfill({ body: "App" }));
  await page.goto("/policy");
  await page.getByRole("checkbox", { name: /入口別の集計/ }).check();
  await page.getByRole("button", { name: "同意して今回の全体集計に参加" }).click();
  const stop = page.getByRole("button", { name: "全体集計を停止して記録を削除" });
  await expect(stop).toBeEnabled();
  const db = localTestDatabase();
  try {
    for (const path of ["new", "feature/images", "category/images"]) {
      const entry = path.split("/")[0];
      await page.goto("/discover/" + path);
      const search = page.getByRole("searchbox");
      await search.fill("ドット絵を描きたい");
      const actions = () => posts.filter(item => item.entry === entry && item.mode === "search");
      await expect.poll(() => actions().length).toBe(1);
      await page.getByRole("link", { name: "JS Paintの詳細" }).click();
      await page.getByRole("link", { name: "アプリ一覧に戻る" }).click();
      await expect(search).toHaveValue("ドット絵を描きたい");
      await page.waitForTimeout(950);
      await page.getByRole("button", { name: "JS Paintを保存" }).click();
      const popup = page.waitForEvent("popup");
      await page.getByRole("link", { name: /^JS Paintを試す/ }).click();
      await (await popup).close();
      await expect.poll(() => actions().some(item => item.type === "click")).toBe(true);
      expect(actions().map(item => item.type)).toEqual(["view", "save", "click"]);
      expect(new Set(actions().map(item => item.view)).size).toBe(1);
      await expect.poll(async () => Array.from(await db`
        select clicked, saved from metrics.entry_views where source=${entry} and mode='search'`))
        .toEqual([{ clicked: true, saved: true }]);
      await page.getByRole("button", { name: "JS Paintの保存を解除" }).click();
      await search.fill("JS Paint");
      await expect.poll(() => actions().length).toBe(4);
      expect(actions()[3].view).not.toBe(actions()[0].view);
    }
  } finally {
    await db.end();
    await page.goto("/policy");
    await stop.click();
    await expect(page.locator("#participation")).toContainText("今回の参加記録を削除しました");
  }
});

test("collection IDs follow the filters and order actually restored without opening details", async ({ page }) => {
  const posts: { type: string; view: string }[] = [];
  await page.route("**/api/metrics", route => {
    const message = route.request().postDataJSON();
    if (message.entry === "new") posts.push(message);
    return route.fulfill({ json: message.type === "join" ? { key: crypto.randomUUID() } : {} });
  });
  await page.goto("/policy");
  await page.getByRole("checkbox", { name: /入口別の集計/ }).check();
  await page.getByRole("button", { name: "同意して今回の全体集計に参加" }).click();
  await expect(page.getByRole("button", { name: "全体集計を停止して記録を削除" })).toBeEnabled();

  await page.goto("/discover/new");
  const filters = page.getByRole("button", { name: "絞り込み", exact: true });
  const saveCarbon = page.getByRole("button", { name: "Carbonを保存" });
  await filters.click();
  await page.getByRole("button", { name: "画像編集", exact: true }).click();
  await expect(saveCarbon).toHaveCount(0);
  posts.length = 0;
  await expect.poll(() => posts.length).toBe(1);
  await page.getByRole("link", { name: "すべてのアプリから探す" }).click();
  await expect(page.getByRole("tab", { name: /すべて/ })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(saveCarbon).toBeVisible();
  await expect.poll(() => posts.length).toBe(2);
  await saveCarbon.click();
  await expect.poll(() => posts.map(post => post.type)).toEqual(["view", "view", "save"]);
  expect(posts[1].view).not.toBe(posts[0].view);
  expect(posts[2].view).toBe(posts[1].view);

  await filters.click();
  const order = page.getByLabel("並び替え");
  await order.selectOption("score");
  await expect.poll(() => posts.length).toBe(4);
  await page.reload();
  await expect(order).toHaveValue("recommended");
  await expect.poll(() => posts.length).toBe(5);
  expect(posts[4].view).not.toBe(posts[3].view);
  // Reloading the same default list must keep its ID, even for an immediate save.
  await page.reload();
  await page.getByRole("button", { name: "LiveCodesを保存" }).click();
  await expect.poll(() => posts.at(-1)?.type).toBe("save");
  expect(posts).toHaveLength(6);
  expect(posts[5].view).toBe(posts[4].view);
  expect(JSON.stringify(posts)).not.toMatch(/画像編集|score|recommended/);
});

test("a new participation starts a distinct view when returning to the same collection", async ({ page, context }) => {
  const views: string[] = [];
  const requests: string[] = [];
  await context.route("**/api/metrics", route => {
    const { type, view } = route.request().postDataJSON();
    requests.push(route.request().postData()!);
    if (type === "view") views.push(view);
    return route.fulfill({ json: type === "join" ? { key: crypto.randomUUID() } : {} });
  });
  const policy = await context.newPage();
  await policy.goto("/policy");
  const stop = policy.getByRole("button", { name: "全体集計を停止して記録を削除" });
  const join = async () => {
    await policy.getByRole("checkbox", { name: /入口別の集計/ }).check();
    await policy.getByRole("button", { name: "同意して今回の全体集計に参加" }).click();
    await expect(stop).toBeEnabled();
  };
  await join();
  await page.goto("/discover/category/images");
  await expect.poll(() => views.length).toBe(1);
  const participation = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), participationKey);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(participation.key);
  expect(requests.join("")).not.toContain(participation.discoveryScope);
  await page.getByRole("link", { name: "Squooshの詳細" }).click();
  const back = page.getByRole("link", { name: "アプリ一覧に戻る" });
  await expect(back).toBeVisible();
  await stop.click();
  await join();
  await back.click();
  await expect.poll(() => views.length).toBe(2);
  expect(views[1]).not.toBe(views[0]);
});

test("only the completed period is labelled and linked as popular", async ({ page }) => {
  const db = localTestDatabase();
  try {
    await db`insert into metrics.periods values(metrics.period()-28,30,12,4,1,8,2,40,34,4)`;
    for (const [i, app] of apps.slice(0,3).entries()) {
      await db`insert into metrics.ranks values(metrics.period()-28,${app.slug},${app.url},${12-i})`;
    }
    await page.goto("/");
    const ranking = page.getByRole("region", { name: "人気ランキング" });
    await expect(ranking).toContainText(periodLabel(periodStart()-28));
    await expect(ranking.getByRole("listitem")).toHaveCount(3);
    await expect(ranking.getByRole("link").first()).toHaveAttribute("href", "/apps/" + apps[0].slug);
    await expect(ranking).toContainText("12ブラウザ");
    await page.getByRole("tab", { name: /すべて/ }).click();
    await expect(ranking).toHaveCount(0);
  } finally {
    await db`delete from metrics.periods where start_day=metrics.period()-28`;
    await db.end();
  }
});
