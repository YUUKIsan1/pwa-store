import { expect, test, type Page } from "@playwright/test";
import { apps } from "../src/data/apps";
import { lastCheck, pageSize } from "../src/lib/directory";

function directory(page: Page) {
  const root = page.getByRole("region", { name: "すぐに使えるWebアプリ" });
  const button = (name: string) => root.getByRole("button", { name, exact: true });
  return {
    all: root.getByRole("tab", { name: /すべて/ }),
    saved: root.getByRole("tab", { name: /保存済み/ }),
    names: root.getByRole("heading", { level: 3 }),
    empty: root.getByText("保存済みのアプリはありません。"),
    warning: root.getByRole("alert"),
    search: root.getByRole("searchbox"),
    rank: root.getByRole("combobox", { name: "ランクで絞り込み" }),
    order: root.getByRole("combobox", { name: "並び替え" }),
    button,
    save: (name: string) => button(name + "を保存"),
    remove: (name: string) => button(name + "の保存を解除"),
  };
}

test("saved count and contents survive reload, and removing the last app leads back to all apps", async ({
  page,
}) => {
  await page.goto("/");
  const ui = directory(page);
  await expect(ui.saved).toHaveAccessibleName(/^保存済み\s*0$/);
  await ui.save("ReNote").click();
  await expect(ui.remove("ReNote")).toHaveAttribute("aria-pressed", "true");
  await expect(ui.saved).toHaveAccessibleName(/^保存済み\s*1$/);
  await ui.saved.click();
  await expect(ui.names).toHaveText(["ReNote"]);

  await page.reload();
  await expect(ui.saved).toHaveAccessibleName(/^保存済み\s*1$/);
  await ui.all.press("ArrowRight");
  await expect(ui.saved).toBeFocused();
  await expect(ui.names).toHaveText(["ReNote"]);
  await ui.remove("ReNote").press("Enter");
  await expect(ui.saved).toHaveAccessibleName(/^保存済み\s*0$/);
  await expect(ui.empty).toBeVisible();
  const back = ui.button("すべてのアプリを見る");
  await expect(back).toBeFocused();
  await back.press("Enter");
  await expect(ui.all).toBeFocused();
  await expect(ui.all).toHaveAttribute("aria-selected", "true");
  await expect(ui.names).toHaveText(apps.slice(0, pageSize).map((app) => app.name));
  await page.reload();
  await ui.saved.click();
  await expect(ui.empty).toBeVisible();
});

test("two open tabs receive saves and removals without a reload", async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  const first = directory(page);
  const second = directory(other);
  await second.saved.click();
  await expect(second.empty).toBeVisible();
  await first.save("Squoosh").click();
  await expect(second.names).toHaveText(["Squoosh"]);
  await expect(second.saved).toHaveAccessibleName(/^保存済み\s*1$/);
  await first.saved.click();
  await expect(first.names).toHaveText(["Squoosh"]);
  await second.remove("Squoosh").click();
  await expect(first.empty).toBeVisible();
  await expect(first.saved).toHaveAccessibleName(/^保存済み\s*0$/);
});

test("search, category, rank and score order apply only to saved apps and reset keeps the library", async ({
  page,
}) => {
  await page.goto("/");
  const ui = directory(page);
  await ui.all.click();
  const selected = apps.filter((app) =>
    ["renote", "squoosh", "excalidraw", "drawio", "tldraw"].includes(app.slug),
  );
  for (const app of selected) await ui.save(app.name).click();
  await ui.saved.click();
  await expect(ui.names).toHaveText(selected.map((app) => app.name));
  await ui.search.fill("＃ホワイトボード");
  await expect(ui.names).toHaveText(["Excalidraw", "tldraw"]);
  await ui.search.clear();
  await ui.button("絞り込み").click();
  await ui.button("デザイン").click();
  const design = selected.filter((app) => app.category === "デザイン");
  await expect(ui.names).toHaveText(design.map((app) => app.name));
  await ui.rank.selectOption({ label: "Aランクのみ" });
  // 再診断で点数とランクは変わるため、期待値は掲載記録から求める。
  const expected = design.filter((app) => lastCheck(app).rank === "A");
  await expect(ui.names).toHaveText(expected.map((app) => app.name));
  await ui.search.fill("ReNote");
  await ui.button("検索条件をクリア").click();
  await expect(ui.search).toHaveValue("");
  await expect(ui.button("すべて")).toHaveAttribute("aria-pressed", "true");
  await expect(ui.rank).toHaveValue("all");
  await expect(ui.saved).toHaveAttribute("aria-selected", "true");
  await expect(ui.names).toHaveText(selected.map((app) => app.name));
  await ui.order.selectOption({ label: "安全スコア順" });
  const sorted = [...selected].sort((a, b) => lastCheck(b).score - lastCheck(a).score);
  await expect(ui.names).toHaveText(sorted.map((app) => app.name));
  await ui.order.selectOption({ label: "おすすめ順" });
  await expect(ui.names).toHaveText(selected.map((app) => app.name));
  await ui.remove("ReNote").press("Enter");
  await expect(ui.remove("Squoosh")).toBeFocused();
});

for (const mode of ["read", "write"] as const) {
  test(`storage ${mode} failure explains temporary saves and still allows removal`, async ({ page }) => {
    await page.addInitScript((failure) => {
      if (failure === "read") {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Storage access denied", "SecurityError");
          },
        });
      } else {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === window.localStorage) throw new DOMException("Storage full", "QuotaExceededError");
          write.call(this, key, value);
        };
      }
    }, mode);
    await page.goto("/");
    const ui = directory(page);
    if (mode === "write") await expect(ui.warning).toHaveCount(0);
    await ui.save("ReNote").click();
    await expect(ui.warning).toContainText("この画面でのみ有効");
    await ui.saved.click();
    await expect(ui.names).toHaveText(["ReNote"]);
    await ui.remove("ReNote").click();
    await expect(ui.empty).toBeVisible();
    await ui.all.click();
    await ui.save("Squoosh").click();
    await expect(ui.warning).toContainText("この画面でのみ有効");
    await expect(ui.saved).toHaveAccessibleName(/^保存済み\s*1$/);
    await page.reload();
    await ui.saved.click();
    await expect(ui.empty).toBeVisible();
  });
}
