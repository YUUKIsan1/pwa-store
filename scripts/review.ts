import { createInterface } from "node:readline";
import { inspect } from "../src/lib/check";
import { sameApp, type Report } from "../src/lib/score";
import { publicUrl } from "../src/lib/submission";

type Review = { status: "hold" | "manual"; summary: string };

function hold(reason: string): Review {
  return { status: "hold", summary: `掲載保留　${reason}` };
}

// Accept only the public URL. The applicant can edit every field of the GitHub issue.
export async function reviewSubmission(
  input: string,
  diagnose: (url: string) => Promise<Report> = inspect,
): Promise<Review> {
  const url = publicUrl(input);
  if (!url) return hold("認証情報やクエリを含まない公開URLを指定してください。");

  let report: Report;
  try {
    report = await diagnose(url);
  } catch {
    return hold("再診断できませんでした。公開URLを確認し、時間をおいて再試行してください。");
  }
  if (report.inputOrigin !== new URL(url).origin || !sameApp(report)) {
    return hold("申請先と診断先が一致しません。転送先を確認し、正しいURLで再診断してください。");
  }

  const missing = report.items.filter((item) => !item.passed).map((item) => item.label);
  const facts = [
    `申請URL　${url}`,
    `採点先　${report.finalOrigin}`,
    `確認日時　${report.checkedAt}`,
    `設定の自動診断　${report.score} / 100 点（ランク ${report.rank}）`,
    `未確認の項目　${missing.join("、") || "なし"}`,
  ].join("\n");
  if (!report.finalOrigin.startsWith("https://") || !report.items.some((i) => i.id === "https" && i.passed)) {
    return hold("HTTPSでの取得を確認できませんでした。\n" + facts);
  }

  return {
    status: "manual",
    summary: [
      "運営の確認待ち　自動診断だけでは掲載を決定しません。",
      facts,
      "",
      "掲載前に運営が確認すること",
      "□ 提供元の公式情報と掲載するHTTPSのURLが一致するか",
      "□ アプリ名・紹介文・料金やログインの説明が実際のサービスと一致するか",
      "□ 実機での起動や主な操作、要求される権限に問題がないか",
      "□ 未確認の項目や既存の通報について追加の確認が必要か",
    ].join("\n"),
  };
}

// npm records command arguments before validation. Only read the URL after startup.
async function readSubmission() {
  if (process.argv.length !== 2) return;
  const { stdin } = process;
  const lines = createInterface({ input: stdin, terminal: stdin.isTTY, crlfDelay: Infinity });
  if (stdin.isTTY) {
    console.error("公開URLを1件入力してEnterを押してください。入力中の文字は表示されません。");
    console.error("複数行を貼り付けた場合は、先頭行だけを診断します。");
  }
  let input: string | undefined;
  try {
    for await (const line of lines) {
      if (input !== undefined) return;
      input = line;
      if (stdin.isTTY) break;
    }
    return input;
  } finally {
    lines.close();
  }
}

async function main() {
  const input = await readSubmission();
  if (!input?.trim()) {
    console.error("使い方　npm run review を引数なしで起動し、標準入力に公開URLを1行だけ入力してください。");
    process.exitCode = 1;
    return;
  }
  const { status, summary } = await reviewSubmission(input);
  console.log(summary);
  if (status === "hold") process.exitCode = 1;
}

if (require.main === module) {
  main().catch(() => {
    console.error("掲載保留　入力または再診断中にエラーが発生しました。");
    process.exitCode = 1;
  });
}
