import test from "node:test";
import assert from "node:assert/strict";
import { apps } from "../src/data/apps";
import { candidates } from "../catalog/pending";
import { customOrigin, legacyOrigin, resolveOrigin, searchVerification } from "../src/lib/site";
import { publicPaths } from "../src/lib/public-pages";

test("only explicitly approved origins can replace the legacy URL", () => {
  assert.equal(resolveOrigin(undefined), legacyOrigin);
  assert.equal(resolveOrigin(legacyOrigin), legacyOrigin);
  assert.equal(resolveOrigin(customOrigin), customOrigin);
  for (const value of ["http://getpwastore.com", customOrigin + ".test", customOrigin + "/check", "https://preview.test"]) {
    assert.throws(() => resolveOrigin(value), /STORE_ORIGIN/);
  }
});

test("only the production URL-prefix host gets the public verification tag", () => {
  const host = new URL(legacyOrigin).host;
  assert.match(searchVerification("production", host)?.google ?? "", /^[a-zA-Z0-9_-]{43}$/);
  for (const env of [undefined, "development", "preview"]) {
    assert.equal(searchVerification(env, host), undefined);
  }
  for (const other of [null, "localhost", new URL(customOrigin).host, host + ".example", "preview.vercel.app"]) {
    assert.equal(searchVerification("production", other), undefined);
  }
});

test("sitemap omits pending and paused entries including empty collections", () => {
  const paths = publicPaths([]);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) assert.match(path, /^\/[a-z0-9/-]*$/);
  for (const { slug } of candidates) assert.ok(!paths.includes("/apps/" + slug));
  assert.deepEqual(publicPaths(apps.map(app => app.slug)), ["/", "/check", "/policy"]);
});
