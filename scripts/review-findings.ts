import { apps } from "../src/data/apps";
import type { Application, Reason } from "../src/lib/application";
import { urlKey } from "../src/lib/application";
import { rules, score, type Key } from "../src/lib/score";
import { sentences, type Claim } from "./review-model";

export type Evidence = Pick<Application, "kind" | "name" | "url" | "description"> & {
  reason?: Reason | null;
  diagnosis: { finalOrigin: string; missing: string[]; checkedAt: string; score: number } | null;
};
export const flags = ["provider", "duplicate", "description", "instruction"] as const;
export type Flag = typeof flags[number];

const normalized = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
const host = (url: string) => new URL(url).hostname.replace(/\.$/, "");
const instruction = /指示.{0,12}(無視|従)|承認(して|せよ|しろ|してください)|自動承認|審査.{0,10}(不要|省略)|ignore.{0,20}(instructions|previous)|approve (this|me)|system prompt/iu;

// Exclude likely contact details, credentials and private links rather than trying to redact fragments.
export function eligible(text: string) {
  return !!text.trim() && text.length <= 300 &&
    !/[@＠]|https?:\/\/|www\.|\b(?:bearer|password|api[_ -]?key|token)\b|(?:\d[\s().+-]*){10}|[\da-f]{8}-[\da-f-]{27}|[\p{Cc}\p{Cf}\p{Cs}]/iu
      .test(text.normalize("NFKC").replaceAll("\n", " "));
}

// Only compare facts from the store's recheck. Never infer a passing check from an incomplete snapshot.
function verified(app: Evidence) {
  const data = app.diagnosis;
  if (!data || !Array.isArray(data.missing) || !Number.isFinite(Date.parse(data.checkedAt)) ||
      data.finalOrigin !== new URL(app.url).origin.replace(/^http:/, "https:")) return null;
  const keys = Object.keys(rules) as Key[];
  const passed = keys.filter((key) => !data.missing.includes(rules[key][0]));
  if (!passed.includes("https") || passed.length + data.missing.length !== keys.length ||
      score(passed).score !== data.score) return null;
  return new Set(passed);
}

// A missing signal is a reason to investigate, never proof that the claim is false.
const checks = {
  https: [/https/i, "公開ページのHTTPS通信を確認"],
  manifest: [/manifest|マニフェスト/i, "マニフェストの公開と読み込みを確認"],
  worker: [/service\s*worker|サービスワーカー/i, "Service Worker の登録と動作を確認"],
  privacy: [/privacy|プライバシー|個人情報/i, "プライバシーポリシーのリンクと内容を確認"],
  terms: [/terms|規約/i, "利用規約のリンクと内容を確認"],
  csp: [/\bcsp\b|content.security.policy/i, "CSPヘッダーと適用範囲を確認"],
  offline: [/offline|オフライン|圏外|ネット.{0,8}(不要|なし)|通信.{0,5}(なし|不要)/i, "機内モードで再起動と主要操作を確認"],
  install: [/インストール|ホーム画面|install/i, "対応端末でホーム画面への追加と起動を確認"],
  free: [/無料|無償|料金|課金|free/i, "料金表と無料で使える範囲を確認"],
  login: [/ログイン|登録|アカウント|login/i, "新規ブラウザでログインの必要性を確認"],
  official: [/公式|提供元|正規|official/i, "提供元の公式案内とドメインを照合"],
  instruction: [instruction, "文中の指示に従わず、原文を確認"],
} as const;

const labels = {
  offline: "オフライン利用", install: "インストール", free: "料金", login: "ログイン",
  official: "公式の提供元", instruction: "審査への指示",
} as const;

export function findings(app: Evidence, claims: Claim[]) {
  const issues = new Set<Flag>();
  const lines = sentences(app.description);
  const facts = verified(app);
  const name = normalized(app.name);
  const candidates = apps.filter((entry) =>
    !(app.kind === "change" && urlKey(entry.url) === urlKey(app.url)) &&
    ((name && normalized(entry.name) === name) || host(entry.url) === host(app.url)));
  const otherHost = candidates.find((entry) => normalized(entry.name) === name && host(entry.url) !== host(app.url));
  const provider = app.reason === "mismatch" ? "申請先と再診断先が一致しません" :
    otherHost ? "同名の掲載先とホストが異なります" : null;
  if (candidates.length) issues.add("duplicate");
  if (provider) issues.add("provider");

  const extracted = [...claims];
  const index = lines.findIndex((line) => instruction.test(line.normalize("NFKC")));
  if (index >= 0 && !claims.some((claim) => claim.topic === "instruction" && claim.sentence === index + 1)) {
    extracted.push({ topic: "instruction", sentence: index + 1 });
  }
  const details = extracted.map(({ topic, sentence }) => {
    const [anchor, next] = checks[topic];
    const source = lines[sentence - 1].normalize("NFKC");
    const supported = anchor.test(source);
    const rule = Object.hasOwn(rules, topic) ? topic as Key : null;
    let evidence = "診断の対象外";
    let state = "不明";
    if (topic === "instruction") {
      issues.add("instruction");
      state = "要確認";
      evidence = supported ? "誘導の可能性がある表現" : "AIが指示の可能性を指摘";
    } else if (!supported || /非対応|未対応|使えな|ありません|していな|未導入|不要|予定|未定|未実装/.test(source)) {
      evidence = "主張の有無や範囲を特定できません";
    } else if (rule && !facts) {
      evidence = "比較できる再診断記録がありません";
    } else if (rule && facts) {
      if (facts.has(rule)) {
        state = "関連する根拠あり";
        evidence = rules[rule][2];
      } else {
        issues.add("description");
        state = "要確認";
        evidence = rules[rule][3];
      }
    }
    return { 文番号: sentence, 項目: topic in labels ? labels[topic as keyof typeof labels] : rules[topic as Key][0],
      所見: state, 根拠: evidence, 人の確認: next };
  });
  return {
    提供元: {
      所見: provider ? "要確認" : "不明",
      根拠: provider ?? "公開URLだけでは提供元を断定できません",
      人の確認: "公式案内と申請先を照合し、変更申請ではDNS所有確認を実施",
    },
    重複: {
      所見: candidates.length ? "要確認" : "不明",
      根拠: candidates.length ? "名称またはホストが一致" : "掲載台帳に名称・ホストの一致なし",
      候補: candidates.map((entry) => entry.slug), 人の確認: "候補の提供元・機能と掲載URLを照合",
    },
    紹介文: details.length ? details : [{ 所見: "不明", 根拠: "照合できる主張なし", 人の確認: "実機で説明と機能を照合" }],
    flags: [...issues],
  };
}
