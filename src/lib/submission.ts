import { sameApp, type Report } from "./score";

export type Submission = { url: string; name: string; category: string; description: string };

export function publicUrl(value: string) {
  const input = value.trim().split("#", 1)[0];
  if (!/^https?:\/\//i.test(input) || input.includes("?") || !URL.canParse(input)) return null;
  const url = new URL(input);
  if (url.username || url.password || url.port) return null;
  return url.href;
}

export function issueURL(fields: Submission, report: Report) {
  const url = publicUrl(fields.url);
  if (!url || new URL(url).origin !== report.inputOrigin || !sameApp(report)) return null;
  const link = new URL("https://github.com/YUUKIsan1/pwa-store/issues/new");
  // Indent every line as literal text so submitted Markdown cannot embed remote content.
  const text = (value: string) =>
    value
      .trim()
      .split(/\r\n?|\n/)
      .map((line) => "    " + line)
      .join("\n");
  link.searchParams.set("title", `掲載申請「${fields.name.trim()}」`);
  link.searchParams.set(
    "body",
    [
      "## アプリ情報",
      text([fields.name, url, fields.category, fields.description].join("\n")),
      text(`入力元　${report.inputOrigin}\n採点先　${report.finalOrigin}`),
      "## 自動診断（申請時）",
      `${report.score} / 100 点（ランク ${report.rank}）　${report.checkedAt}`,
      report.items
        .map((item) => `- ${item.label}　${item.passed ? item.points : 0} / ${item.points} 点`)
        .join("\n"),
    ].join("\n\n"),
  );
  return link.href;
}
