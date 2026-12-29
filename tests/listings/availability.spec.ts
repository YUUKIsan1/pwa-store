import { expect, test } from "@playwright/test";
import { decideListing } from "../../scripts/listings";
import { apps } from "../../src/data/apps";
import { lastCheck } from "../../src/lib/directory";
import { connect } from "../../src/lib/intake-db";

test.use({ serviceWorkers: "block" });

test("a live suspension protects old launch links, deep links, OG and badges until reviewed restoration", async ({
  page, request,
}) => {
  const url = new URL(process.env.LISTINGS_TEST_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/pwa_test");
  const operator = connect(url.href);
  const app = apps.find(({ slug }) => slug === "squoosh")!;
  const approve = async () => true;
  const badge = "/api/badge/squoosh";
  const detail = "/apps/squoosh";
  const launch = "/open/squoosh";
  const destination = () => request.get(launch + "?url=https://other.test", { maxRedirects: 0 });
  const control = async (action: "pause" | "restore", version: number) =>
    decideListing(operator, app, version, action, action === "pause" ? "safety" : "resolved", approve, async () => {
      const [clock] = await operator`select clock_timestamp() as now`;
      return { ...lastCheck(app), checkedAt: clock.now.toISOString() };
    });
  try {
    await operator`set role pwa_listing_operator`;
    const [prior] = await operator`select max(version) as version from listing.decisions where slug = ${app.slug}`;
    const version = prior.version ?? 0;
    await page.goto("/");
    const trial = page.getByRole("link", { name: /^Squooshを試す/ });
    await expect(trial).toHaveAttribute("href", launch);
    await page.getByRole("button", { name: "Squooshを保存" }).click();
    expect((await destination()).headers().location).toBe(app.url);
    expect(await (await request.get(badge)).text()).toContain("Verified");
    expect((await request.get(detail + "/og")).status()).toBe(200);
    expect(await control("pause", version)).toBe("公開を停止しました。");

    const stale = await destination();
    expect(stale.status()).toBe(307);
    expect(stale.headers().location).toBe(detail);
    expect(stale.headers()["cache-control"]).toContain("no-store");
    await page.reload();
    await expect(trial).toHaveCount(0);
    await page.getByRole("tab", { name: /保存済み/ }).click();
    await expect(page.getByText(/掲載停止中のアプリは非表示/)).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
    await page.getByRole("tab", { name: /すべて/ }).click();
    await page.getByRole("searchbox").fill("写真を軽くしたい");
    await expect(page.getByText("条件に合うアプリがありません。")).toBeVisible();
    await page.goto("/check");
    await expect(page.getByRole("button", { name: "Squoosh" })).toHaveCount(0);

    for (const path of [detail + "#diagnosis", "/badges?app=squoosh"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: /掲載を一時停止/ })).toBeVisible();
      await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveCount(0);
      await expect(page.getByText(/技術情報・診断結果|埋め込みコード/)).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(/squoosh.app|safety|resolved|Verified/);
    }
    await page.goto("/badges");
    await expect(page.getByRole("link", { name: /Squoosh/ })).toHaveCount(0);
    const stopped = await request.get(badge);
    expect(stopped.headers()["cache-control"]).toContain("no-store");
    const svg = await stopped.text();
    expect(svg).toContain("掲載停止中");
    expect(svg).not.toMatch(/Verified|\/100|safety|resolved/);
    expect((await request.get(detail + "/og")).status()).toBe(404);
    expect((await request.get("/open/unknown")).status()).toBe(404);

    expect(await control("restore", version + 1)).toBe("掲載を復旧しました。");
    await page.goto(detail);
    await expect(page.getByRole("link", { name: "アプリを開く" })).toHaveAttribute("href", launch);
    await page.goto("/");
    await page.getByRole("tab", { name: /保存済み/ }).click();
    await expect(trial).toBeVisible();
    expect((await destination()).headers().location).toBe(app.url);
    expect(await (await request.get(badge)).text()).toContain("Verified");
    expect((await request.get(detail + "/og")).status()).toBe(200);
  } finally {
    await operator.end();
  }
});
