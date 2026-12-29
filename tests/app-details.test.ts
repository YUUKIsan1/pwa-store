import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { apps } from "../src/data/apps";
import { nextStep, observations } from "../src/data/app-details";

test("every published screen has a source, an observed action and a local JPEG", () => {
  const files: string[] = [];
  for (const app of apps) {
    assert.ok(nextStep[app.slug].trim());
    const record = observations[app.slug];
    if (!record) continue;
    assert.ok(record.action.trim());
    assert.ok(record.device.trim());
    assert.match(record.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
    if (!record.screen) continue;
    const source = new URL(record.screen.source);
    assert.equal(source.origin, new URL(app.url).origin);
    assert.equal(source.search, "");
    assert.ok(record.screen.alt.trim());
    const name = app.slug + ".jpg";
    const image = readFileSync("public/screens/" + name);
    assert.deepEqual([...image.subarray(0, 3)], [255, 216, 255]);
    files.push(name);
  }
  assert.deepEqual(readdirSync("public/screens").filter((name) => name.endsWith(".jpg")).sort(), files.sort());
});
