import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { AppCard } from "../src/components/app-card";
import { candidates, candidateUsage } from "../catalog/pending";
import pendingChecks from "../catalog/pending/checks.json";
import { apps } from "../src/data/apps";
import checks from "../src/data/checks.json";
import { verifiedUsage } from "../src/data/usage";
import { createSearch, pageSize } from "../src/lib/directory";
import { refresh } from "./refresh";
import { validateListings } from "./catalog";

// #15 の固定課題。実利用の検索語や、参加ブラウザの集計値は使わない。
const tasks = [
  "PDFを結合したい", "ドット絵を描きたい", "Markdownを書きたい", "集中タイマー",
  "関数電卓", "地図を見たい", "チェスを学びたい", "正規表現",
  "画像を切り抜きたい", "ブラウザ対応を調べたい", "コードを書きたい", "QRコード",
];

function coverage() {
  validateListings([...apps, ...candidates]);
  const published = createSearch(apps, checks, verifiedUsage);
  const pending = createSearch(candidates, pendingChecks, candidateUsage);
  const missing = tasks.filter(term => !published({ term }).length);
  console.log(`掲載データ ${apps.length}件、審査待ち ${candidates.length}件、固定課題の該当なし ${missing.length}/${tasks.length}例（本番の停止状態は未反映）`);
  for (const term of missing) {
    const names = pending({ term }).map(app => app.name);
    console.log(term, names.length ? "審査待ち " + names.join("、") : "候補なし");
  }
}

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
  assert.equal(results.length, size);
  assert.equal(searchApps({ term: "該当なし" }).length, 0);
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
  const elapsed = performance.now() - start;
  assert.equal(run.failed, 0);

  // 最初の1件は一度だけ失敗、最後の1件は再試行でも失敗させる。
  const retryStart = performance.now();
  const recordsByUrl = new Map(listings.map(app => [app.url, run.records[app.slug]]));
  const attempts = new Map<string, number>();
  const last = listings[size - 1];
  const retry = await refresh(listings, run.records, async url => {
    await delay(10);
    const count = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, count);
    if ((url === listings[0].url && count === 1) || url === last.url) throw new Error("模擬通信障害");
    return recordsByUrl.get(url)!;
  });
  const retryElapsed = performance.now() - retryStart;
  assert.deepEqual(listings.map(app => attempts.get(app.url)), listings.map((_, i) => i === 0 || i === size - 1 ? 2 : 1));
  assert.equal(retry.failed, 1);
  assert.deepEqual(retry.observations.filter(item => item.problem).map(item => item.slug), [last.slug]);
  assert.deepEqual(retry.records[last.slug], run.records[last.slug]);
  return {
    件数: size,
    検索ms: search.toFixed(4),
    初回描画ms: first.toFixed(2),
    全件描画ms: all.toFixed(2),
    模擬診断ms: Math.round(elapsed),
    再試行込みms: Math.round(retryElapsed),
    要確認: retry.failed,
  };
}

async function main() {
  coverage();
  const rows = [];
  for (const size of new Set([apps.length, 20, 50, 100])) rows.push(await measure(size));
  console.table(rows);
}

void main();
