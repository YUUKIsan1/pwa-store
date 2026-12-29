import { setTimeout as delay } from "node:timers/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { AppCard } from "../src/components/app-card";
import { apps } from "../src/data/apps";
import checks from "../src/data/checks.json";
import { verifiedUsage } from "../src/data/usage";
import { createSearch, pageSize } from "../src/lib/directory";
import { refresh } from "./refresh";

function medianMs(run: () => void, count = 1) {
  run();
  const times = Array.from({ length: 11 }, () => {
    const start = performance.now();
    for (let i = 0; i < count; i++) run();
    return (performance.now() - start) / count;
  });
  return times.sort((a, b) => a - b)[5];
}

// 通信を行わない。検索と描画には掲載データを繰り返し使い、診断には固有のテスト用URLを与える。
async function measure(size: number) {
  const source = Array.from({ length: size }, (_, i) => apps[i % apps.length]);
  const searchApps = createSearch(source, checks, verifiedUsage);
  const terms = ["", "ＰＤＦ", "画像", "ログイン不要 無料", "該当なし"];
  const search = medianMs(() => {
    for (const term of terms) searchApps({ term, order: "score" });
  }, 200) / terms.length;
  const results = searchApps();
  function render(count: number) {
    return medianMs(() => {
      renderToStaticMarkup(<>{results.slice(0, count).map((app, i) =>
        <AppCard key={i} app={app} variant="listing" saved={false} onSave={() => {}} />
      )}</>);
    });
  }
  const first = render(pageSize);
  const all = render(size);
  const listings = source.map(({ name }, i) => ({ name, slug: "app-" + i, url: "https://app-" + i + ".example" }));
  const start = performance.now();
  const run = await refresh(listings, {}, async (url) => {
    await delay(10);
    return {
      version: 2, inputOrigin: url, finalOrigin: url, passed: ["https"], checkedAt: new Date().toISOString(),
      observations: { scripts: { count: 0, trackers: [] } },
    };
  });
  if (run.failed) throw new Error("模擬診断に失敗しました。");
  return {
    件数: size,
    検索ms: search.toFixed(4),
    初回描画ms: first.toFixed(2),
    全件描画ms: all.toFixed(2),
    模擬診断ms: Math.round(performance.now() - start),
  };
}

async function main() {
  const rows = [];
  for (const size of [10, 20, 100]) rows.push(await measure(size));
  console.table(rows);
}

void main();
