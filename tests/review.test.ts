import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { reviewSubmission } from "../scripts/review";
import { rules, score } from "../src/lib/score";

const origin = "https://example.test";
const report = {
  ...score(Object.keys(rules)),
  inputOrigin: origin,
  finalOrigin: origin,
  checkedAt: "2026-12-27T12:34:00.000Z",
};

test("npm run review keeps rejected input and removed fragments out of output and npm logs", (t) => {
  const cache = mkdtempSync(join(tmpdir(), "pwa-review-"));
  t.after(() => rmSync(cache, { recursive: true, force: true }));
  const logs = join(cache, "_logs");
  const run = (input: string) => {
    const result = spawnSync("npm", ["run", "review"], {
      input,
      encoding: "utf8",
      timeout: 15_000,
      env: {
        ...process.env,
        npm_config_cache: cache,
        npm_config_logs_dir: logs,
        npm_config_offline: "true",
        npm_config_node_options: "--import=./tests/fixtures/review-network.mjs",
      },
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout, /DUMMYREJECTED|DUMMYFRAGMENT/);
    assert.doesNotMatch(result.stderr, /DUMMYREJECTED|DUMMYFRAGMENT/);
    return result;
  };

  const rejected = run(origin + "/app?key=DUMMYREJECTED\n");
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /掲載保留/);
  const accepted = run(origin + "/app#DUMMYFRAGMENT\r\n");
  assert.equal(accepted.status, 0);
  assert.match(accepted.stdout, /運営の確認待ち/);
  assert.ok(accepted.stdout.includes(origin + "/app"));

  const files = readdirSync(logs).filter((name) => name.endsWith(".log"));
  assert.ok(files.length >= 2, "both npm invocations must produce logs");
  for (const name of files) {
    assert.doesNotMatch(readFileSync(join(logs, name), "utf8"), /DUMMYREJECTED|DUMMYFRAGMENT/);
  }
});

test("the CLI rejects missing input, multi-line non-interactive input and positional arguments", () => {
  for (const { input, args } of [
    { input: "", args: [] },
    { input: origin + "/app\n" + origin + "/app\n", args: [] },
    { input: origin + "/app\n", args: ["DUMMYARG"] },
  ]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/review.ts", ...args], {
      input,
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /標準入力/);
    assert.doesNotMatch(result.stdout + result.stderr, /DUMMYARG|example\.test/);
  }
});

test("a fresh check of the exact public path still requires a human at 100 points", async () => {
  const requests: string[] = [];
  const result = await reviewSubmission(origin + "/app#private", async (url) => {
    requests.push(url);
    return report;
  });
  assert.deepEqual(requests, [origin + "/app"]);
  assert.equal(result.status, "manual");
  assert.match(result.summary, /運営の確認待ち/);
  assert.match(result.summary, /100 \/ 100/);
  assert.ok(result.summary.includes(report.checkedAt));
  assert.ok(result.summary.includes(origin + "/app"));
  assert.doesNotMatch(result.summary, /private/);
  for (const label of ["提供元", "紹介文", "実機"]) assert.ok(result.summary.includes(label));
});

test("a low score lists missing checks without rejecting the application", async () => {
  const result = await reviewSubmission("http://example.test/app", async () => ({
    ...report,
    inputOrigin: "http://example.test",
    ...score(["https"]),
  }));
  assert.equal(result.status, "manual");
  assert.match(result.summary, /15 \/ 100/);
  assert.match(result.summary, /未確認.*Web App Manifest/);
  assert.match(result.summary, /https:\/\/example\.test/);
});

test("hold mismatched or insecure destinations regardless of score", async () => {
  for (const mismatch of [{ inputOrigin: "https://other.test" }, { finalOrigin: "https://other.test" }]) {
    const result = await reviewSubmission(origin, async () => ({ ...report, ...mismatch }));
    assert.equal(result.status, "hold");
    assert.match(result.summary, /一致しません/);
    assert.doesNotMatch(result.summary, /100 \/ 100/);
  }
  const result = await reviewSubmission(origin, async () => ({ ...report, ...score(["manifest"]) }));
  assert.equal(result.status, "hold");
  assert.match(result.summary, /HTTPS/);
});

test("invalid or private inputs are not passed to the checker or echoed", async () => {
  let called = false;
  for (const value of ["", "file:///private", origin + "?key=private", "https://private@example.test"]) {
    const result = await reviewSubmission(value, async () => {
      called = true;
      return report;
    });
    assert.equal(result.status, "hold");
    assert.doesNotMatch(result.summary, /private/);
  }
  assert.equal(called, false);
});

test("a failed check is held without printing network errors or using a stored score", async () => {
  const result = await reviewSubmission(origin, async () => {
    throw new Error("private");
  });
  assert.equal(result.status, "hold");
  assert.match(result.summary, /再診断できません/);
  assert.doesNotMatch(result.summary, /private|ランク/);
});
