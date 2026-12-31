import test from "node:test";
import assert from "node:assert/strict";
import { suggestGuide } from "../src/lib/install-guide";
import { emptyStats, parseStats } from "../src/lib/catalog-stats";

test("browser hints select instructions, without treating other mobile browsers as Safari or Chrome", () => {
  const safari = "AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1";
  const chrome = "Chrome/130.0.0.0 Mobile Safari/537.36";
  for (const [ua, expected] of [
    ["(iPhone; CPU iPhone OS 18_2) " + safari, "iphone"],
    ["(iPhone) CriOS/144 Mobile/15E148 Safari/604.1", "other"],
    ["(iPhone) " + safari + " Line/14", "other"],
    ["(iPad) " + safari, "other"],
    ["(Linux; Android 14; K) " + chrome, "android"],
    ["(Linux; Android 14; K; wv) " + chrome, "other"],
    ["(Android 14) SamsungBrowser/29.0 " + chrome, "other"],
    ["(Android 14) " + chrome + " EdgA/140", "other"],
    ["(Windows NT 10.0) Chrome/139.0 Safari/537.36 Edg/139.0", "edge"],
    ["(X11; Linux x86_64) Chrome/139.0 Safari/537.36", "chrome"],
    ["(Macintosh; Intel Mac OS X) Version/17.0 Safari/605.1.15", "safari"],
    ["(Windows NT 10.0) Firefox/140", "other"],
    ["", "other"],
  ]) {
    assert.equal(suggestGuide(ua, 0, false), expected, ua);
    assert.equal(suggestGuide(ua, 0, true), "other", ua);
  }
  assert.equal(suggestGuide("(Macintosh) Version/18 Safari/605", 5, false), "other");
});

test("older local study records do not opt in and guide fields expire with the original study", () => {
  const read = (value: object, day = 200) => parseStats(JSON.stringify(value), day);
  assert.equal(read(emptyStats(200))?.guideViews, undefined);
  const optIn = emptyStats(200, true);
  assert.equal(read({ ...optIn, guideClicks: -1 }), null);
  assert.equal(read({ ...optIn, guideViews: "2" }), null);
  assert.deepEqual(read({ ...optIn, ua: "private", completed: 1 }), optIn);
  assert.equal(read(optIn, 228), null);
});
