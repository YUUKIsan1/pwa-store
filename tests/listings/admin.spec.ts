import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { startAdmin } from "../../scripts/admin/server";
import { policy } from "../../scripts/review-model";
import { findings } from "../../scripts/review-findings";
import { connect } from "../../src/lib/intake-db";
import { readPaused } from "../../src/lib/listing-status";
import { ownershipProof, urlKey } from "../../src/lib/application";
import { score } from "../../src/lib/score";
import { apps } from "../../src/data/apps";
import type { Diagnose } from "../../src/lib/review";

type Admin = Awaited<ReturnType<typeof startAdmin>>;
type Db = ReturnType<typeof connect>;
let owner: Db, reviewer: Db, operator: Db;
const servers: Admin[] = [];
const contact = "operator-test@example.test";
const ok: Diagnose = async (url) => ({
  ...score(["https"]), checkedAt: new Date().toISOString(),
  inputOrigin: new URL(url).origin, finalOrigin: new URL(url).origin,
});

test.beforeAll(async () => {
  const url = new URL(process.env.LISTINGS_TEST_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/pwa_test");
  owner = connect(url.href);
  await owner`do $$ begin
    if not exists (select from pg_roles where rolname = 'admin_review_test') then
      create role admin_review_test login password 'ci-local-only' in role pwa_reviewer;
      create role admin_listing_test login password 'ci-local-only' in role pwa_listing_operator;
    end if;
  end $$`;
  url.password = "ci-local-only";
  url.username = "admin_review_test";
  reviewer = connect(url.href);
  url.username = "admin_listing_test";
  operator = connect(url.href);
});

test.afterEach(async () => {
  for (const { server } of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});
test.afterAll(async () => {
  await Promise.all([owner?.end(), reviewer?.end(), operator?.end()]);
});

async function start(role: "reviewer" | "operator", diagnose = ok, answers: string[][] = []) {
  const admin = await startAdmin(role, {
    db: role === "reviewer" ? reviewer : operator, diagnose, resolve: async () => answers,
  });
  servers.push(admin);
  return admin;
}

async function seed(change = false, target?: string) {
  const id = randomUUID();
  const name = "手帳 " + id.slice(0, 8);
  const url = target ?? (change ? "https://carbon.now.sh/" : "https://example.test/" + id);
  const description = "<b>テスト用</b> 無料です。";
  await owner`insert into intake.applications
    (id, receipt_hash, payload_hash, kind, url, url_key, name, category, description, email, status)
    values (${id}, ${'private-receipt-' + id}, 'private-payload', ${change ? "change" : "recommend"},
      ${url}, ${urlKey(url)}, ${name}, 'その他', ${description}, ${contact}, 'received')`;
  return { id, name, url, description };
}

const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
async function login(page: Page, admin: Admin) {
  await page.goto(admin.url);
  await page.getByLabel("ワンタイムコード").fill(admin.code);
  await click(page, "ログイン");
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
}
async function confirm(page: Page) {
  await page.getByRole("checkbox").check();
  await click(page, "確定する");
  await expect(page.getByRole("heading", { name: "判断を記録しました" })).toBeVisible();
}

async function post(admin: Admin, key: string, data: Record<string, string>, origin = admin.url) {
  return fetch(admin.url + "/action", {
    method: "POST", headers: { origin, authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
}
async function session(admin: Admin) {
  const response = await post(admin, admin.code, { action: "login" });
  expect(response.status).toBe(200);
  return (await response.json()).session as string;
}

test("operators can compare completed periods, with zero denominators marked as unmeasured", async ({ page }) => {
  await owner`insert into metrics.periods values(metrics.period()-28,30,12,0,0,8,2,40,34,0)`;
  try {
    await owner`insert into metrics.entry_periods values(metrics.period()-28,32,12,3,2,10,1,50,18,3,'category')`;
    await login(page, await start("operator"));
    await page.getByText("利用状況の比較（28日ごと）").click();
    const report = page.locator("details").filter({ hasText: "比較基準" });
    await expect(report).toContainText("検索0件率　25%（2 / 8）");
    await expect(report).toContainText("一覧の「試す」クリック率　85%（34 / 40）");
    await expect(report).toContainText("一覧の保存率　0%（0 / 40）");
    await expect(report).toContainText("再訪率　40%（12 / 30）");
    await expect(report).toContainText("保存後の再訪率　未計測");
    await expect(report).toContainText("カテゴリ");
    await expect(report).toContainText("一覧の保存率　6%（3 / 50）");
  } finally {
    await owner`delete from metrics.entry_periods where start_day=metrics.period()-28`;
    await owner`delete from metrics.periods where start_day=metrics.period()-28`;
  }
});

test("catalog counts deduplicate reports and failures and ignore a previous destination", async ({ page }) => {
  const [first, second, third] = ["carbon","jspaint","drawio"].map(slug => apps.find(app => app.slug === slug)!);
  try {
    await owner`insert into listing.health (slug, url, failure_runs, observed_at, problem, reports) values
      (${first.slug}, ${first.url}, '{a}', now(), '到達不能', 2),
      (${second.slug}, ${second.url}, '{b}', now(), '取得拒否', null),
      (${third.slug}, 'https://old.example/', '{c}', now(), '診断先の不一致', 1)`;
    await login(page, await start("operator"));
    const summary = page.getByRole("region", { name: "掲載と監視の集計" });
    await expect(summary).toContainText("要確認 2件（うち優先 1件）");
    await expect(summary).toContainText("診断失敗 2件");
    const [count] = await owner`select count(*)::int as n from listing.health where slug = 'squoosh' and reports is not null`;
    await expect(summary).toContainText(`監視情報不足 ${apps.length - 1 - count.n}件`);
  } finally {
    await owner`delete from listing.health where slug in ('carbon','jspaint','drawio')`;
  }
});

test("review time includes waiting but excludes unfinished applications and expired records", async ({ page }) => {
  const previous = await owner`select extract(epoch from h.at - a.created_at) / 60 as minutes
    from intake.applications a join intake.history h on a.id=h.application_id and a.version=h.version
    where a.created_at > now() - interval '30 days' and a.status in ('returned', 'approved')`;
  const items = await Promise.all([seed(), seed(), seed(), seed()]);
  try {
    for (const [index, minutes] of [10, 20, 50000].entries()) {
      await owner`update intake.applications set created_at=now() - ${minutes} * interval '1 minute',
        status='returned', version=2 where id=${items[index].id}`;
    }
    await login(page, await start("reviewer"));
    const samples = [...previous.map(item => Number(item.minutes)), 10, 20].sort((a,b) => a-b);
    const median = (samples[Math.floor((samples.length-1)/2)] + samples[Math.floor(samples.length/2)]) / 2;
    await expect(page.getByText(`承認・差し戻し ${samples.length}件`)).toContainText(`中央値 ${median.toFixed(1)}分`);
  } finally {
    await owner`delete from intake.applications where id in ${owner(items.map(item => item.id))}`;
  }
});

test("dedicated roles, one-time login, origin, logout and private responses", async () => {
  await expect(startAdmin("reviewer", { db: operator })).rejects.toThrow();
  await expect(startAdmin("operator", { db: owner })).rejects.toThrow();
  const app = await seed();
  const inbox = await start("reviewer");
  const catalog = await start("operator");
  const show = { action: "contact", id: app.id, version: "1" };
  const unauthorized = await post(inbox, "wrong", show);
  expect(unauthorized.status).toBe(401);
  expect(await unauthorized.text()).not.toContain(contact);
  const key = await session(inbox);
  expect((await post(inbox, inbox.code, { action: "login" })).status).toBe(401);
  expect((await post(inbox, key, show, "https://example.test")).status).toBe(403);
  expect((await post(inbox, key, { action: "pause", id: "carbon" })).status).toBe(403);
  expect((await post(catalog, key, show)).status).toBe(401);
  const other = await session(catalog);
  expect((await post(catalog, other, show)).status).toBe(403);
  expect((await post(catalog, other, { ...show, action: "approve" })).status).toBe(403);
  for (const action of ["list", "detail", "contact"]) {
    const response = await post(inbox, key, { ...show, action });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = (await response.json()).page;
    expect(html.includes(contact)).toBe(action === "contact");
    expect(html).not.toMatch(/private-receipt|private-payload|<b>テスト用/);
  }
  expect((await post(inbox, key, { action: "logout" })).status).toBe(204);
  expect((await post(inbox, key, show)).status).toBe(401);
});

test("loss of DB privileges after login stops reads and decisions without disclosing server errors", async () => {
  const { id } = await seed();
  const admin = await start("reviewer");
  const key = await session(admin);
  const prepared = await post(admin, key, { action: "hold", id, version: "1" });
  const nonce = (await prepared.json()).page.match(/name="nonce" value="([^"]+)"/)[1];
  await owner`revoke pwa_reviewer from admin_review_test`;
  try {
    const response = await post(admin, key, { action: "confirm", nonce, confirmed: "yes" });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/example.test|admin_review_test|postgres|intake\./i);
  } finally {
    await owner`grant pwa_reviewer to admin_review_test`;
  }
  expect((await post(admin, key, { action: "contact", id, version: "1" })).status).toBe(401);
  const [entry] = await owner`select version from intake.applications where id=${id}`;
  expect(entry.version).toBe(1);
});

test("only reviewers can see aggregate comparisons without mixing versions or exposing applications", async ({ page }) => {
  const app = await seed();
  const old = { ...policy, input: "trial-previous" };
  try {
    await owner`insert into intake.ai_reviews(application_id, attempt, version, policy, status, findings)
      values (${app.id}, 1, 1, ${owner.json(old)}, 'ready', '{"flags":[]}'),
             (${app.id}, 2, 1, ${owner.json(policy)}, 'ready', '{"flags":["description"]}'),
             (${app.id}, 3, 1, ${owner.json(policy)}, 'ready', '{"flags":[]}')`;
    await owner`insert into intake.ai_comparisons(application_id,attempt,manual_flags,manual_seconds,assisted_seconds)
      values (${app.id},2,'{instruction}',70,48), (${app.id},3,'{}',50,32)`;
    const operator = await start("operator");
    expect((await post(operator, await session(operator), { action: "ai-stats" })).status).toBe(403);
    await login(page, await start("reviewer"));
    await page.getByRole("searchbox").fill(app.name);
    await click(page, "検索");
    await click(page, "手動審査とAI補助の比較");
    const current = page.locator("section").filter({ hasText: policy.input });
    await expect(current).toContainText("比較 2回（申請 1件）");
    await expect(current).toContainText("指摘区分の一致 1回");
    await expect(current).toContainText("手動のみの指摘あり 1回");
    await expect(current).toContainText("補助のみの指摘あり 1回");
    await expect(current).toContainText("手動 60秒　補助あり 40秒");
    await expect(current).toContainText("外部API費用 0米ドル");
    await expect(page.locator("section").filter({ hasText: old.input })).toContainText("比較は未計測");
    const content = await page.locator("main").innerText();
    for (const value of [app.id, app.name, app.url, app.description, contact]) expect(content).not.toContain(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await click(page, "一覧へ戻る");
    await expect(page.getByRole("searchbox")).toHaveValue(app.name);
  } finally {
    await owner`delete from intake.applications where id=${app.id}`;
  }
});

test("search, filter, recorded AI findings, private contact, cancel, hold and return", async ({ page }) => {
  const app = await seed();
  const notes = findings({ ...app, kind: "recommend", diagnosis: null }, [{ topic: "free", sentence: 1 }]);
  await owner`insert into intake.ai_reviews(application_id, attempt, version, policy, status, findings)
    values (${app.id}, 1, 1, ${owner.json(policy)}, 'ready', ${owner.json(notes)})`;
  await login(page, await start("reviewer"));
  await page.getByRole("searchbox").fill(app.name);
  await page.getByLabel("申請状態").selectOption("held");
  await click(page, "検索");
  await expect(page.getByText(/該当する申請/)).toBeVisible();
  await page.getByLabel("申請状態").selectOption("received");
  await click(page, "検索");
  await click(page, app.name + "の詳細");
  await expect(page.getByText(app.description, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/料金表と無料/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText(contact)).toHaveCount(0);
  await click(page, "連絡が必要な場合のみ連絡先を表示");
  await expect(page.getByText(contact)).toBeVisible();
  await click(page, "連絡先を隠す");
  await expect(page.getByText(contact)).toHaveCount(0);
  await click(page, "差し戻し");
  await click(page, "取り消す");
  await click(page, app.name + "の詳細");
  await click(page, "保留");
  await confirm(page);
  await expect(page.getByText(/追加で確認/)).toBeVisible();
  await click(page, "一覧へ戻る");
  await page.getByLabel("申請状態").selectOption("held");
  await click(page, "検索");
  await click(page, app.name + "の詳細");
  await expect(page.getByText(/過去の所見/)).toBeVisible();
  await click(page, "差し戻し");
  await confirm(page);
  await expect(page.getByText(/再申請/)).toBeVisible();
  const history = await owner`select status, actor from intake.history where application_id=${app.id} order by version`;
  expect(history.map((row) => row.status)).toEqual(["received", "held", "returned"]);
  expect(history[2].actor).toBe("admin_review_test");
});

test("server binds the confirmation to one decision and rejects replays, races and expired records", async () => {
  const { id } = await seed();
  const admin = await start("reviewer");
  const key = await session(admin);
  const send = (action: string, data = {}) => post(admin, key, { action, ...data });
  const prepare = async () => {
    const response = await send("approve", { id, version: "1" });
    const { page } = await response.json();
    return { nonce: page.match(/name="nonce" value="([^"]+)"/)[1], confirmed: "yes" };
  };
  expect((await send("confirm", { confirmed: "yes" })).status).toBe(409);
  expect((await send("confirm", { ...await prepare(), id })).status).toBe(409);
  const stale = await prepare();
  await owner`update intake.applications set status='held', version=2 where id=${id}`;
  expect((await send("confirm", stale)).status).toBe(409);
  expect((await send("return", { id, version: "1" })).status).toBe(409);
  const ready = await send("approve", { id, version: "2" });
  const nonce = (await ready.json()).page.match(/name="nonce" value="([^"]+)"/)[1];
  const execute = () => send("confirm", { nonce, confirmed: "yes" });
  const responses = await Promise.all([execute(), execute()]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await execute()).status).toBe(409);
  const history = await owner`select status from intake.history where application_id=${id} order by version`;
  expect(history.map((row) => row.status)).toEqual(["received", "held", "approved"]);
  await owner`update intake.applications set version=4, created_at = now() - interval '31 days' where id=${id}`;
  expect((await send("contact", { id, version: "4" })).status).toBe(404);
});

test("missing DNS and failed checks hold changes until recheck and proof succeed", async ({ page }) => {
  const app = await seed(true);
  const answers: string[][] = [];
  let healthy = false;
  await login(page, await start("reviewer", async (url) => {
    if (!healthy) throw new Error("private-diagnostic-error");
    return ok(url);
  }, answers));
  for (const text of ["再診断できませんでした", "DNSでの所有確認待ち", "公開には別途PR"]) {
    await click(page, app.name + "の詳細");
    await click(page, "承認");
    await confirm(page);
    await expect(page.getByText(new RegExp(text))).toBeVisible();
    await click(page, "一覧へ戻る");
    if (healthy) answers.push([ownershipProof(app.url, app.id).value]);
    healthy = true;
  }
  const [entry] = await owner`select verified_at, status from intake.applications where id=${app.id}`;
  expect(entry.status).toBe("approved");
  expect(entry.verified_at).toBeTruthy();
});

for (const status of [409, 429]) {
  test(`approval error ${status} keeps the decision unchanged and lets the reviewer continue`, async ({ page }) => {
    const app = await seed(false, status === 409 ? "https://jspaint.app/" : undefined);
    const other = await seed();
    // Cover the next window too in case the clock crosses the boundary before confirmation.
    const reset = (Math.floor(Date.now() / 600_000) + 1) * 600_000;
    const windows = [new Date(reset), new Date(reset + 600_000)];
    const prior = status === 429 ? await owner`select expires_at, used from intake.budgets
      where bucket='check:reviewer' and expires_at in ${owner(windows)}` : [];
    try {
      await login(page, await start("reviewer"));
      await click(page, app.name + "の詳細");
      await click(page, "承認");
      await page.getByRole("checkbox").check();
      if (status === 429) {
        await owner`insert into intake.budgets (bucket, expires_at, used)
          values ('check:reviewer', ${windows[0]}, 30), ('check:reviewer', ${windows[1]}, 30)
          on conflict (expires_at, bucket) do update set used=30`;
      }
      const response = page.waitForResponse((r) => r.url().endsWith("/action"));
      await click(page, "確定する");
      expect((await response).status()).toBe(status);
      await expect(page.getByRole("status")).toContainText(status === 409 ? "掲載状況" : "上限");
      await click(page, "最新の一覧を確認");
      await click(page, other.name + "の詳細");
      await expect(page.getByRole("heading", { name: other.name })).toBeVisible();
      const [row] = await owner`select version, status from intake.applications where id=${app.id}`;
      expect(row).toMatchObject({ version: 1, status: "received" });
      expect(await owner`select version from intake.history where application_id=${app.id}`).toHaveLength(1);
    } finally {
      if (status === 429) {
        await owner`delete from intake.budgets where bucket='check:reviewer' and expires_at in ${owner(windows)}`;
        for (const row of prior) {
          await owner`insert into intake.budgets (bucket, expires_at, used)
            values ('check:reviewer', ${row.expires_at}, ${row.used})`;
        }
      }
      await owner`delete from intake.applications where id in (${app.id}, ${other.id})`;
    }
  });
}

test("operator sees the restore recheck before confirming, failure and cancel keep the listing paused", async ({ page }) => {
  let healthy = false;
  let fixedTime = true;
  await login(page, await start("operator", async (url) => {
    if (!healthy) throw new Error();
    if (fixedTime) return { ...await ok(url), checkedAt: "2026-12-31T15:30:00.000Z" };
    return ok(url);
  }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await click(page, "Carbonの管理");
  await page.getByLabel("判断理由").selectOption("availability");
  await click(page, "掲載停止を確認");
  await confirm(page);
  await expect(page.getByText("公開を停止しました。")).toBeVisible();
  await click(page, "一覧へ戻る");
  const restore = async () => {
    await click(page, "Carbonの管理");
    await page.getByLabel("判断理由").selectOption("resolved");
    await click(page, "再診断して復旧を確認");
  };
  await restore();
  await expect(page.getByText(/公開停止を継続/)).toBeVisible();
  healthy = true;
  await click(page, "最新の一覧を確認");
  await restore();
  await expect(page.getByText(/未確認の項目/)).toBeVisible();
  await expect(page.locator(".notice")).toContainText("再診断 2027/1/1 0:30:00");
  await click(page, "取り消す");
  fixedTime = false;
  await restore();
  await confirm(page);
  await expect(page.getByText("掲載を復旧しました。")).toBeVisible();
  const [decision] = await owner`select actor, paused, score from listing.decisions where slug='carbon' order by version desc limit 1`;
  expect(decision.actor).toBe("admin_listing_test");
  expect(decision.paused).toBe(false);
  expect(decision.score).toBe(score(["https"]).score);
});

test("another slug can keep the same URL paused even after the current decision is cleared", async ({ page }) => {
  const legacy = "old-" + randomUUID();
  await login(page, await start("operator"));
  await click(page, "JS Paintの管理");
  await page.getByLabel("判断理由").selectOption("availability");
  await click(page, "掲載停止を確認");
  await confirm(page);
  await click(page, "一覧へ戻る");
  await click(page, "JS Paintの管理");
  await page.getByLabel("判断理由").selectOption("resolved");
  await click(page, "再診断して復旧を確認");
  // Another decision arrives between confirmation and commit. The catalog URL ends in "/".
  await owner`insert into listing.decisions (slug, version, url, paused, reason, at, actor, checked_at, score)
    values
      (${legacy}, 1, 'https://jspaint.app/', true, 'availability', '2026-12-01 01:00Z', 'first_operator', null, null),
      (${legacy}, 2, 'https://jspaint.app/', false, 'resolved', '2026-12-01 01:11Z', 'first_operator', '2026-12-01 01:10Z', 90),
      (${legacy}, 3, 'https://jspaint.app', true, 'verification', '2026-12-02 15:30Z', 'legacy_operator', null, null)`;
  try {
    await confirm(page);
    await expect(page.getByRole("main")).toContainText(legacy);
    await expect(page.getByRole("main")).not.toContainText("掲載を復旧しました");
    expect(await readPaused(operator)).toContain("jspaint");
    await click(page, "一覧へ戻る");
    const card = page.locator(".row").filter({ hasText: "JS Paint" });
    await expect(card).toContainText("停止中");
    await expect(card).toContainText(legacy);
    await click(page, "JS Paintの管理");
    await expect(page.getByRole("heading", { name: /掲載状態/ })).toContainText("停止中");
    const source = page.getByRole("region", { name: "停止元の判断履歴　" + legacy });
    await expect(source).toContainText("閲覧のみ");
    await expect(source.locator(".event strong")).toHaveText([
      "版 3　停止 ・ 要確認", "版 2　停止解除 ・ 問題の解消", "版 1　停止 ・ 利用不能",
    ]);
    await expect(source.locator(".event").first()).toContainText("2026/12/3 0:30:00　legacy_operator");
    await expect(source).toContainText("再診断 90点　2026/12/1 10:10:00");
    await expect(source.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /復旧を確認|掲載停止を確認/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await owner`select slug from listing.paused where slug in ('jspaint', ${legacy})`).toEqual([{ slug: legacy }]);
    await click(page, "一覧へ戻る");
    await click(page, "Carbonの管理");
    await expect(page.getByRole("heading", { name: "Carbon" })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("legacy_operator");
  } finally {
    await owner`delete from listing.decisions where slug=${legacy}`;
  }
  await click(page, "一覧へ戻る");
  await expect(page.locator(".row").filter({ hasText: "JS Paint" })).toContainText("掲載中");
});
