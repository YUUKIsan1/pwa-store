import { writeFile } from "node:fs/promises";
import { apps } from "../src/data/apps";
import { inspect } from "../src/lib/check";
import { sameApp } from "../src/lib/score";

async function refresh() {
  const entries = await Promise.all(
    apps.map(async (app) => {
      const report = await inspect(app.url);
      if (!sameApp(report)) throw new Error("掲載先と異なるサイトへの転送を検出しました。");
      const { items, checkedAt, score, inputOrigin, finalOrigin } = report;
      const passed = items.filter((item) => item.passed).map((item) => item.id);
      console.log(app.name, score, passed.join(", "));
      return [app.slug, { checkedAt, inputOrigin, finalOrigin, passed }];
    }),
  );
  await writeFile("src/data/checks.json", JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
}

refresh().catch(() => {
  console.error("再確認に失敗したため、前回の記録を保持しました。");
  process.exitCode = 1;
});
