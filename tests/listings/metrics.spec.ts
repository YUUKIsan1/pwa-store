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
