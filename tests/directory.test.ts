import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { candidates, candidateObservations, candidateSteps, candidateUsage } from "../catalog/pending";
import pendingChecks from "../catalog/pending/checks.json";
import sources from "../docs/catalog-sources.json";
import { validateListings } from "../scripts/catalog";
import { apps, categories, featuredSlug } from "../src/data/apps";
import { observations } from "../src/data/app-details";
import { verifiedUsage } from "../src/data/usage";
import checks from "../src/data/checks.json";
import { listingError } from "../src/lib/application";
import { createSearch, filterApps, lastCheck } from "../src/lib/directory";
import { rules } from "../src/lib/score";
import { parseBookmarks, toggleBookmark } from "../src/components/use-bookmarks";

test("each listed app has a unique HTTPS URL, icon and matching current diagnostic", () => {
  validateListings(apps);
  assert.deepEqual(Object.keys(checks).sort(), apps.map((app) => app.slug).sort());
  assert.deepEqual(Object.keys(sources).sort(), [...Object.keys(checks), ...Object.keys(pendingChecks)].sort());
  for (const app of apps) {
    const url = new URL(app.url);
    const source = sources[app.slug];
    assert.equal(source.url, app.url);
    if (source.icon.startsWith("/")) assert.equal(source.icon, "/apps/" + app.slug + ".png");
    else assert.equal(new URL(source.icon).origin, url.origin);
    assert.equal(url.protocol, "https:");
    assert.equal(url.username + url.password + url.search + url.hash, "");
    assert.match(app.slug, /^[a-z0-9-]+$/);
    assert.ok(app.tagline && app.description && app.category && app.gettingStarted && app.tags.length);
    const icon = readFileSync("public/apps/" + app.slug + ".png");
    assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(icon.readUInt32BE(16) >= 56 && icon.readUInt32BE(20) >= 56);
    const record = checks[app.slug];
    assert.equal(record.inputOrigin, url.origin);
    assert.equal(record.finalOrigin, url.origin);
    assert.ok(Number.isFinite(Date.parse(record.checkedAt)));
    assert.equal(record.version, 2);
    assert.ok(record.passed.includes("https"));
    assert.equal(new Set(record.passed).size, record.passed.length);
    assert.ok(record.passed.every((key) => Object.hasOwn(rules, key)));
    assert.equal(lastCheck(app).items.length, Object.keys(rules).length);
  }
});

test("accepts more than ten apps, but rejects duplicate slugs and equivalent URLs", () => {
  const entries = Array.from({ length: 101 }, (_, i) => ({ slug: "app-" + i, url: "https://example.org/app/" + i }));
  validateListings(entries);
  assert.throws(() => validateListings([...entries, { ...entries[10], url: "https://another.example" }]), /slug/);
  for (const url of [entries[10].url, "https://EXAMPLE.ORG/app/10/", "https://example.org/app/10?x"]) {
    assert.throws(() => validateListings([...entries, { slug: "another", url }]), /掲載URL/);
  }
});

test("recommended order features ReNote first and is unchanged by a stable score sort", () => {
  const original = apps.map((app) => app.slug);
  assert.equal(featuredSlug, "renote");
  assert.equal(original[0], featuredSlug);
  const byScore = filterApps({ order: "score" });
  for (const [i, app] of byScore.entries()) {
    assert.equal(app.score, lastCheck(app).score);
    if (i === 0) continue;
    const previous = byScore[i - 1];
    assert.ok(previous.score >= app.score);
    if (previous.score === app.score) assert.ok(original.indexOf(previous.slug) < original.indexOf(app.slug));
  }
  assert.deepEqual(byScore.map((app) => app.slug).sort(), [...original].sort());
  assert.deepEqual(
    filterApps().map((app) => app.slug),
    original,
  );
});

test("category, rank and saved filters intersect using the published report", () => {
  const saved = new Set(["renote", "drawio", "squoosh"]);
  assert.deepEqual(filterApps({ saved: new Set() }), []);
  assert.deepEqual(
    filterApps({ saved, category: "デザイン" }).map((app) => app.slug),
    ["drawio"],
  );
  for (const category of ["すべて", ...categories]) {
    const match = apps.filter((app) => category === "すべて" || app.category === category);
    const a = match.filter((app) => lastCheck(app).rank === "A");
    assert.deepEqual(
      filterApps({ category }).map((app) => app.slug),
      match.map((app) => app.slug),
    );
    assert.deepEqual(
      filterApps({ category, rank: "A" }).map((app) => app.slug),
      a.map((app) => app.slug),
    );
    assert.deepEqual(
      filterApps({ category, rank: "A", saved }).map((app) => app.slug),
      a.filter((app) => saved.has(app.slug)).map((app) => app.slug),
    );
  }
});

test("search normalizes width, whitespace and case across tags, names, descriptions and URLs", () => {
  const search = (term: string) => filterApps({ term }).map((app) => app.slug);
  assert.deepEqual(search("  ＳＶＧ　圧縮 "), ["svgomg"]);
  assert.deepEqual(search("ｒＥＮＯＴＥ"), ["renote"]);
  assert.deepEqual(search("PSD"), ["photopea"]);
  assert.deepEqual(search("app.diagrams.net"), ["drawio"]);
  assert.deepEqual(search("手描き風"), ["excalidraw"]);
  assert.deepEqual(search("写真を軽くしたい"), ["squoosh"]);
  assert.ok(search("図を描きたい").includes("excalidraw"));
  assert.deepEqual(search("写真に文字"), ["photopea"]);
  assert.deepEqual(filterApps({ term: "ReNote", category: "デザイン" }), []);
  assert.deepEqual(filterApps({ term: "ReNote", saved: new Set(["squoosh"]) }), []);
  assert.equal(search("  ").length, apps.length);
});

test("queries find apps by purpose, alternative names and combinations of terms", () => {
  const search = (term: string) => filterApps({ term }).map((app) => app.slug);
  assert.deepEqual(search("お絵描き"), ["excalidraw", "tldraw"]);
  assert.deepEqual(search("お絵かき"), search("お絵描き"));
  assert.deepEqual(search("ホワイトボード"), ["excalidraw", "tldraw"]);
  assert.deepEqual(search("＃ホワイトボード　お絵描き　付箋"), ["tldraw"]);
  assert.deepEqual(search("画像を圧縮"), ["squoosh"]);
  assert.deepEqual(search("スクイッシュ"), ["squoosh"]);
  assert.deepEqual(search("メモを取りたい"), ["renote"]);
  assert.deepEqual(search("タイピング　練習したい"), ["monkeytype"]);
  assert.deepEqual(search("グラフを描きたい"), ["geogebra"]);
});

test("pending apps have separate evidence and are not published or treated as owner changes", () => {
  validateListings([...apps, ...candidates]);
  assert.deepEqual(Object.keys(pendingChecks).sort(), candidates.map(app => app.slug).sort());
  for (const app of candidates) {
    const { slug, url } = app;
    assert.equal(sources[slug].url, url);
    assert.equal(new URL(sources[slug].icon).origin, new URL(url).origin);
    const icon = readFileSync("catalog/pending/icons/" + slug + ".png");
    assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(icon.readUInt32BE(16) >= 56 && icon.readUInt32BE(20) >= 56);
    assert.ok(!existsSync("public/apps/" + slug + ".png"));
    assert.ok(!Object.hasOwn(checks, slug));
    assert.equal(pendingChecks[slug].inputOrigin, new URL(url).origin);
    assert.equal(pendingChecks[slug].finalOrigin, new URL(url).origin);
    assert.ok(Number.isFinite(Date.parse(pendingChecks[slug].checkedAt)));
    assert.ok(pendingChecks[slug].passed.includes("https"));
    assert.ok(candidateSteps[slug] && candidateObservations[slug].action && candidateUsage[slug].scope);
    assert.equal(listingError("recommend", url), undefined);
    assert.ok(listingError("change", url));
    assert.equal(parseBookmarks(JSON.stringify([slug])).size, 0);
  }
});

test("candidate searches use a separate index and preserve the public directory", () => {
  const search = createSearch([...apps, ...candidates], { ...checks, ...pendingChecks }, { ...verifiedUsage, ...candidateUsage });
  const evidence = { ...observations, ...candidateObservations };
  const usage = { ...verifiedUsage, ...candidateUsage };
  const tasks = {
    "ＰＤＦを結合したい": "bentopdf", "画像をPDFにしたい": "pdf24", "ドット絵を描きたい": "jspaint",
    "集中タイマー": "pomofocus", "Markdownを書きたい": "stackedit", "関数電卓": "desmos",
    "コードを画像にしたい": "carbon", "正規表現": "regex101", "地図を見たい": "osm", "チェスを学びたい": "lichess",
    "ブラウザ対応を調べたい": "webstatus", "コードを書きたい": "livecodes", "ＱＲコード": "mini-qr",
  };
  for (const [term, slug] of Object.entries(tasks)) {
    const app = search({ term, noLogin: true, free: true }).find((app) => app.slug === slug);
    assert.ok(app, term);
    assert.ok(evidence[app.slug]?.action);
    assert.ok(usage[app.slug]?.scope);
    assert.equal(filterApps({ term }).some(entry => entry.slug === slug), Object.hasOwn(checks, slug));
  }
});

test("usage labels have dated evidence, and unverified fields never pass a usage filter", () => {
  for (const app of apps) {
    const usage = verifiedUsage[app.slug];
    if (usage) {
      assert.ok(usage.noLogin !== undefined || usage.free);
      assert.ok(usage.scope.trim());
      assert.equal(new URL(usage.source).protocol, "https:");
      assert.match(usage.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
    }
    for (const [key, label] of [["noLogin", "ログイン不要"], ["free", "無料"]] as const) {
      const found = filterApps({ term: label }).some((result) => result.slug === app.slug);
      assert.equal(found, usage?.[key] === true, app.name + " " + label);
    }
  }
});

test("usage terms require affirmative checks and intersect with regular filters", () => {
  const search = (term: string) => filterApps({ term }).map((app) => app.slug);
  assert.deepEqual(search("写真を軽くしたい　ログイン不要"), ["squoosh"]);
  assert.deepEqual(search("無料でお絵描き"), ["excalidraw"]);
  assert.deepEqual(search("ログインなしで無料でお絵かきしたい"), ["excalidraw"]);
  assert.deepEqual(search("ログイン不要のホワイトボード"), ["excalidraw"]);
  assert.deepEqual(search("登録不要　＃ＰＳＤ"), ["photopea"]);
  assert.deepEqual(search("ログイン 不要 フローチャート"), ["drawio"]);
  assert.deepEqual(search("ReNote ログイン不要"), []);
  assert.deepEqual(search("ReNote 無料"), []);
  assert.deepEqual(search("無料"), filterApps({ free: true }).map((app) => app.slug));
  assert.deepEqual(search("ログイン不要"), filterApps({ noLogin: true }).map((app) => app.slug));
  assert.deepEqual(
    filterApps({ category: "デザイン", noLogin: true, free: true, saved: new Set(["drawio", "tldraw", "squoosh"]) })
      .map((app) => app.slug),
    ["drawio"],
  );
});

test("bookmarks ignore malformed data, unknown slugs and duplicates", () => {
  for (const raw of [null, "{", "null", "{}", '"renote"', "[123, false, null]"]) {
    assert.equal(parseBookmarks(raw).size, 0);
  }
  const raw = JSON.stringify(["renote", "__proto__", {}, "renote", "squoosh", "removed"]);
  assert.deepEqual(parseBookmarks(raw), new Set(["renote", "squoosh"]));
});

test("search accepts the displayed hashtag, full-width input and getting-started text", () => {
  const search = (term: string) => filterApps({ term }).map((app) => app.slug);
  assert.deepEqual(search("#PSD"), ["photopea"]);
  assert.deepEqual(search("ＳＶＧ　＃圧縮"), ["svgomg"]);
  assert.deepEqual(search("デバイス"), ["drawio"]);
  assert.deepEqual(search("#画像編集"), []);
});

test("a delayed storage event cannot invert the requested bookmark action", () => {
  const shown = new Set(["renote"]);
  const updated = '["squoosh","drawio"]';
  assert.deepEqual(toggleBookmark(shown, updated, "renote"), new Set(["squoosh", "drawio"]));
  assert.deepEqual(toggleBookmark(shown, updated, "drawio"), new Set(["squoosh", "drawio"]));
  assert.deepEqual(toggleBookmark(shown, updated, "devdocs"), new Set(["squoosh", "drawio", "devdocs"]));
  assert.deepEqual(toggleBookmark(shown, null, "squoosh"), new Set(["renote", "squoosh"]));
  assert.deepEqual(shown, new Set(["renote"]));
});
