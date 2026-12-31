import test from "node:test";
import assert from "node:assert/strict";
import { apps } from "../src/data/apps";
import { candidates } from "../catalog/pending";
import { customOrigin, legacyOrigin, resolveOrigin } from "../src/lib/site";
import { publicPaths } from "../src/lib/public-pages";

test("only explicitly approved origins can replace the legacy URL", () => {
  assert.equal(resolveOrigin(undefined), legacyOrigin);
  assert.equal(resolveOrigin(legacyOrigin), legacyOrigin);
  assert.equal(resolveOrigin(customOrigin), customOrigin);
  for (const value of ["http://getpwastore.com", customOrigin + ".test", customOrigin + "/check", "https://preview.test"]) {
    assert.throws(() => resolveOrigin(value), /STORE_ORIGIN/);
  }
});

test("sitemap omits pending and paused entries including empty collections", () => {
  const paths = publicPaths([]);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) assert.match(path, /^\/[a-z0-9/-]*$/);
  for (const { slug } of candidates) assert.ok(!paths.includes("/apps/" + slug));
  assert.deepEqual(publicPaths(apps.map(app => app.slug)), ["/", "/check", "/policy"]);
});
