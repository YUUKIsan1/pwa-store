import { writeFile } from "node:fs/promises";
import { apps } from "../src/data/apps";
import { inspectRecord } from "../src/lib/check";
import { reportFromRecord, sameApp } from "../src/lib/score";

async function refresh() {
  const entries = await Promise.all(
    apps.map(async (app) => {
      const record = await inspectRecord(app.url);
      if (!sameApp(record)) throw new Error("掲載先と異なるサイトへの転送を検出しました。");
      console.log(app.name, reportFromRecord(record).score, record.passed.join(", "));
      return [app.slug, record];
    }),
  );
  await writeFile("src/data/checks.json", JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
}

refresh().catch(() => {
  console.error("再確認に失敗したため、前回の記録を保持しました。");
  process.exitCode = 1;
});
