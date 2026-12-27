import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

// テスト内でGitHubへの操作を置き換え、実際の差分判定とPR作成の引数を確認する。
test("publish only the changed checks file, using the Markdown summary and the inspected main commit", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "pwa-refresh-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = resolve("scripts/publish-refresh.sh");
  const run = (command: string, args: string[], state = "") => {
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      env: { PATH: process.env.PATH, NODE_ENV: "test", GITHUB_REPOSITORY: "sample/store", STATE: state },
    });
    return result;
  };
  const git = (...args: string[]) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const file = "src/data/checks.json";
  mkdirSync(join(cwd, "src/data"), { recursive: true });
  writeFileSync(join(cwd, file), "{}\n");
  writeFileSync(join(cwd, "summary.md"), "## 掲載アプリの再診断\n");
  git("init", "-q");
  git("add", file);
  git("-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-qm", "initial");

  const publish = (state = "") =>
    run(
      "bash",
      [
        "-c",
        `
    gh() {
      echo "$*" >> calls
      case "$1 $2" in
        "api repos/sample/store/git/ref/heads/main")
          if [[ "$STATE" == stale ]]; then echo newer; else git rev-parse HEAD; fi ;;
        "pr list") if [[ "$STATE" == pending ]]; then echo pending; fi ;;
        "api repos/sample/store/git/trees") echo tree-id ;;
        "api repos/sample/store/git/commits") echo 1234567890abcdef ;;
        "api repos/sample/store/git/refs") true ;;
        "pr create") echo created ;;
        *) return 1 ;;
      esac
    }
    source "$1" summary.md
  `,
        "bash",
        script,
      ],
      state,
    );

  writeFileSync(join(cwd, "calls"), "");
  const calls = () => readFileSync(join(cwd, "calls"), "utf8");
  assert.equal(publish().status, 0);
  assert.equal(calls(), "");
  writeFileSync(join(cwd, file), '{"example":{}}\n');
  assert.notEqual(publish("stale").status, 0);
  assert.equal(publish("pending").status, 0);
  assert.doesNotMatch(calls(), /git\/trees|git\/commits|git\/refs|pr create/);

  const result = publish();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /created/);
  const requests = calls();
  assert.ok(requests.includes("base_tree=" + git("rev-parse", "HEAD^{tree}")));
  assert.ok(requests.includes("tree[][path]=" + file));
  assert.ok(requests.includes("tree[][content]=@" + file));
  assert.ok(requests.includes("tree=tree-id -f parents[]=" + git("rev-parse", "HEAD")));
  assert.match(requests, /ref=refs\/heads\/updates\/pwa-checks-1234567890ab/);
  assert.match(
    requests,
    /pr create .*--base main --head updates\/pwa-checks-1234567890ab .*--body-file summary.md/,
  );
  assert.doesNotMatch(requests, /pr merge|pr review/);
});
