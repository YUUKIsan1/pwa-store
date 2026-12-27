import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/badge/[slug]/route";
import { GET as getPreview } from "../src/app/check/og/route";
import { apps } from "../src/data/apps";
import checks from "../src/data/checks.json";
import { lastCheck } from "../src/lib/directory";

function badge(slug: string) {
  return GET(new Request("https://store.test/api/badge/" + encodeURIComponent(slug) + "?score=100&rank=A"), {
    params: Promise.resolve({ slug }),
  });
}

test("each registered badge uses the stored check even with a forged score in the query", async () => {
  for (const app of apps) {
    const { score, rank } = lastCheck(app);
    const response = await badge(app.slug);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.match(response.headers.get("cache-control") ?? "", /public, max-age=\d+/);
    const svg = await response.text();
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.ok(svg.includes(app.name));
    assert.ok(svg.includes(`>${rank}</text>`));
    assert.ok(svg.includes(`>${score}/100</text>`));
    assert.doesNotMatch(svg, /<script|<image|href=/i);
  }
});

test("app names are escaped in both XML attributes and text", async () => {
  const app = apps[0];
  const original = app.name;
  try {
    Object.assign(app, { name: `A&B <script>"x" 'y'</script>` });
    const svg = await (await badge(app.slug)).text();
    const safe = "A&amp;B &lt;script&gt;&quot;x&quot; &apos;y&apos;&lt;/script&gt;";
    assert.ok(svg.includes(`>${safe}</text>`));
    assert.ok(svg.includes(`aria-label="${safe}`));
    assert.doesNotMatch(svg, /<script|A&B/);
  } finally {
    Object.assign(app, { name: original });
  }
});

test("unknown slugs and inherited keys have no badge", async () => {
  for (const slug of ["missing", "ReNote", "__proto__", "constructor", "toString", "https://site.test"]) {
    const response = await badge(slug);
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /<svg/);
  }
});

test("the directory entry alone is not enough without a stored check", async () => {
  const slug = apps[0].slug;
  const record = checks[slug];
  try {
    Reflect.deleteProperty(checks, slug);
    assert.equal((await badge(slug)).status, 404);
  } finally {
    Object.assign(checks, { [slug]: record });
  }
});

test("the share image rejects private, ambiguous and sensitive targets even with a forged rank", async () => {
  for (const targets of [
    [],
    ["javascript:alert(1)"],
    ["http://127.0.0.1/"],
    ["http://[::1]/"],
    ["http://localhost/"],
    ["https://user:pass@site.test/"],
    ["https://site.test/?token=private"],
    ["https://one.test/", "https://two.test/"],
  ]) {
    const query = new URLSearchParams({ rank: "A", score: "100" });
    for (const url of targets) query.append("url", url);
    const response = await getPreview(new Request(`https://store.test/check/og?${query}`));
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
});
