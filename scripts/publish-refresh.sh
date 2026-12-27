#!/usr/bin/env bash
set -euo pipefail

file=src/data/checks.json
summary=${1:?Markdownファイルを指定してください}
if git diff --quiet HEAD -- "$file"; then
  echo "診断結果に変更がありません。"
  exit 0
elif [[ $? -ne 1 ]]; then
  echo "診断記録を比較できませんでした。" >&2
  exit 1
fi

test -s "$summary"
test -s "$file"
repo=${GITHUB_REPOSITORY:?}
base=$(git rev-parse HEAD)
if [[ "$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)" != "$base" ]]; then
  echo "診断中にmainが更新されました。最新のmainで再実行してください。" >&2
  exit 1
fi

# レビュー中の変更を上書きせず、同じ目的のPRの重複も防ぐ。
pending=$(gh pr list --repo "$repo" --base main --state open --json headRefName,isCrossRepository,url \
  --jq '[.[] | select(.isCrossRepository == false and (.headRefName | startswith("updates/pwa-checks-")))] | .[0].url // empty')
if [[ -n "$pending" ]]; then
  echo "確認待ちの更新PRがあります。 $pending"
  exit 0
fi

# HEADのツリーに診断記録だけを重ねる。作業中のほかのファイルは含めない。
title="掲載アプリの安全診断結果を更新"
tree=$(gh api "repos/$repo/git/trees" -f "base_tree=$(git rev-parse HEAD^{tree})" \
  -f "tree[][path]=$file" -f 'tree[][mode]=100644' -f 'tree[][type]=blob' \
  -F "tree[][content]=@$file" --jq .sha)
commit=$(gh api "repos/$repo/git/commits" -f "message=$title" -f "tree=$tree" -f "parents[]=$base" --jq .sha)
branch="updates/pwa-checks-${commit:0:12}"
gh api "repos/$repo/git/refs" -f "ref=refs/heads/$branch" -f "sha=$commit" --silent
gh pr create --repo "$repo" --base main --head "$branch" --title "$title" --body-file "$summary"
