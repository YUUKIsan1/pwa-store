import test from "node:test";
import assert from "node:assert/strict";
import { apps, categories } from "../src/data/apps";
import { categoryPages, collections, eligibleForEntry, features, newest, publication, selectApps } from "../src/lib/discovery";
import { publishedIndex } from "../src/lib/directory";

test("collection paths and editorial dates cover the public catalog", () => {
  assert.equal(new Set(collections.map(page => page.path)).size, collections.length);
  for (const page of collections) assert.match(page.path, /^(new|(feature|category)\/[a-z-]+)$/);
  assert.deepEqual(categoryPages.map(page => page.category), categories);
  for (const app of apps) {
    const [listed, updated] = publication[app.slug];
    for (const day of [listed, updated]) assert.equal(new Date(day).toISOString().slice(0,10), day);
    assert.ok(listed <= updated);
  }
  const fresh = selectApps(newest, publishedIndex([]));
  assert.equal(fresh.length, Math.min(12,apps.length));
  assert.deepEqual(fresh.map(({ app }) => publication[app.slug][0]), apps.map(app => publication[app.slug][0]).sort().reverse().slice(0,12));
});

test("selection is limited to published apps, including complete category suspensions", () => {
  for (const page of collections) {
    const selected = selectApps(page,publishedIndex([]));
    assert.ok(selected.length > 0);
    if (page.category) assert.ok(selected.every(item => item.app.category === page.category));
    if (page.entry === "feature") {
      assert.equal(Object.keys(page.reasons ?? {}).length, selected.length);
      assert.ok(selected.every(item => page.reasons?.[item.app.slug]?.trim()));
    }
    const hidden = selected.map(({ app }) => app.slug);
    assert.ok(selectApps(page,publishedIndex(hidden)).every(item => !hidden.includes(item.app.slug)));
    assert.deepEqual(selectApps(page,[]), []);
  }
  assert.ok(features.length > 1);
  assert.equal(eligibleForEntry("feature","squoosh", []),true);
  assert.equal(eligibleForEntry("feature","squoosh", ["squoosh"]),false);
  assert.equal(eligibleForEntry("new","pending", []),false);
});
