import { writeFile } from "node:fs/promises";
import { apps } from "../src/data/apps";
import { inspect } from "../src/lib/check";

async function refresh() {
  const entries = await Promise.all(
    apps.map(async (app) => {
      const { items, checkedAt, score } = await inspect(app.url);
      const passed = items.filter((item) => item.passed).map((item) => item.id);
      console.log(app.name, score, passed.join(", "));
      return [app.slug, { checkedAt, passed }];
    }),
  );
  await writeFile("src/data/checks.json", JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
}

refresh().catch(() => {
  console.error("再確認に失敗したため、前回の記録を保持しました。");
  process.exitCode = 1;
});
