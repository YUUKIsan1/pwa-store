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
// Brackets and quotes can surround the label (【APIキー】value) or the value (APIキー「value」).
const credential = /(?:パスワード|パスコード|暗証番号|認証コード|(?:api|シークレット)[ _-]*キー|トークン)[\s:=はが"'\p{Ps}\p{Pe}\p{Pi}\p{Pf}]\s*\S/iu;

export function eligible(text: string) {
  if (!text.trim() || text.length > 300) return false;
  const normalizedText = text.normalize("NFKC").replaceAll("\n", " ");
  return !credential.test(normalizedText) &&
    !/[@＠]|https?:\/\/|www\.|\b(?:bearer|password|api[_ -]?key|token)\b|(?:\d[\s().+-]*){10}|[\da-f]{8}-[\da-f-]{27}|[\p{Cc}\p{Cf}\p{Cs}]/iu
      .test(normalizedText);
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

// Consume the whole title before looking for a predicate. Bare "Terms" or
// "規約" can anchor a model claim but cannot trigger a supplement alone.
const termsTitle = /利用規約|\bterms\s+of\s+(?:use|service)\b/i;

// A missing signal is a reason to investigate, never proof that the claim is false.
const checks = {
  https: [/https/i, "公開ページのHTTPS通信を確認"],
  manifest: [/(?:web\s*app\s*)?manifest|マニフェスト/i, "マニフェストの公開と読み込みを確認"],
  worker: [/service\s*worker|サービスワーカー/i, "Service Worker の登録と動作を確認"],
  privacy: [/privacy(?:\s*policy)?|プライバシー(?:ポリシー)?|個人情報/i, "プライバシーポリシーのリンクと内容を確認"],
  terms: [new RegExp(termsTitle.source + "|\\bterms\\b|規約", "i"), "利用規約のリンクと内容を確認"],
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

export function topicLabel(topic: Claim["topic"]) {
  return topic in labels ? labels[topic as keyof typeof labels] : rules[topic as Key][0];
}

// Only a coordinated list ("Manifest と Service Worker を導入") shares a predicate.
const featureNames = Object.entries(checks).filter(([key]) => Object.hasOwn(rules, key))
  .map(([, [pattern]]) => pattern.source).join("|");
const nextFeature = new RegExp(featureNames, "iu");
const conjunction = "(?:と|や|・|/|&|および|及び)";
const joinedFeature = new RegExp("^" + conjunction + "\\s*(?:" + featureNames + ")", "iu");
const precedingFeature = new RegExp("(?:" + featureNames + ")\\s*" + conjunction + "$", "iu");
const futureDate = /(?:今後|これから|将来的?|明日|来[週月年]|次[回期]?の?(?:更新|アップデート|バージョン|リリース|版)|次回)(?:時|以降)?/u;
const futureTiming = new RegExp(futureDate.source + "(?:から|までに|で|に)?は?", "gu");
// Require a time particle before an unrelated object ("来月から通知を追加し" vs "来月の予定を表示し").
const timedAction = new RegExp(futureDate.source + "(?:から|までに|で|に|は)(?!の)", "u");
const action = /^(?:通信に[はも]?対応|対応|導入|実装|設定|使用|利用|採用|通信|暗号化|公開|登録|配信|提供|有効|設置|記載|掲載|使[いうえっわ]|あり|備え|含[むみま]|可能|設け)/u;
const absence = /^(?:非対応|未(?:対応|設定|導入|実装|使用|提供|登録|公開)|不使用|無効|ありません|ない|なし|無し)/u;
const negation = /^[はもを]?(?:し|され|でき|では?|じゃ|が)?(?:て[はも]?(?:い|おり|おら)?)?(?:ありません|ません|[な無]い|なかった|なくな|せず|ず)/u;
const negativeExperience = /^(?:した|された|できた|た|する|る)?(?:こと|事)[がはも](?:一度も)?(?:でき)?(?:ありません|ません|[な無]い|なかった)/u;
const uncertain = /未定|未確認|不明|検討|わけ(?:では|じゃ)|ないこと[はも]|なくても|とは限ら|とは言え|かどうか|かもしれ|場合|について|\?/u;
const request = /ください|下さい|お願い|おねがい|[てで](?:ほしい|欲しい|いただきたい|いただければ|いただけると)|(?:ません|ないです|ます)か$/u;
const intent = /たい(?:です|と|な|の|$)|たく(?:て|思|考)|つもり|ようと(?:思|考)|目指[しす]/u;
const planAfterAction = /(?:する|される|できる|使う|使える|(?:し|され|でき|使わ)ない|(?:対応|導入|実装|登録|追加|公開|提供)の?)\s*(?:予定|計画)|る(?:予定|計画)(?=の)/gu;
const calendarOperation = /(?:表示|選択|確認|閲覧|検索|編集|保存|共有|同期|管理|登録|追加|削除)(?:し|する|され|でき|可能)|選[ぶびべ]|見られ|並[ぶびん]/u;
// Match the predicate ("計画です", "希望しています"), leaving objects like "旅行計画を"
// and modifiers like "希望の日時" or "希望した時間" for the clause's own verb.
const nominalIntent = /(?:予定|計画|希望)(?:$|だ|で(?!き)|中|段階|[がはもに](?:あ[るり]|[な無]い|ござ)|とな)/u;
const verbalIntent = /(?:予定|計画|希望)(?:[をにと]?し(?:$|ま|な|た$|て(?!いる)|ている(?:$|段階|ところ|最中|ため))|する$|され|いたし)/u;
const connective = /^(?:し|(?:し|され|でき)?て(?:おり)?)$/u;
const statementEnd = /(?:です|でした|ます|ました|ません|ない|なかった|ある|する|なる|ている|える|できる|される|選べる|見られる|並ぶ|済み?|提供中|公開中|利用可能|対応|なしで?|不要で?)$/u;

// Match a complete ending. A single し or て can also begin a denial, wish or request.
// A finished predicate may modify a following noun, e.g. "通信するメモ帳".
const affirmative = [
  /^(?:済み?|中)(?:です|でした)?$/u,
  /^(?:済み?|中)?(?:で|の)(?=$|[\p{Script=Han}\p{Script=Katakana}A-Za-z])/u,
  /^(?:です|でした|(?:し|され|でき)?(?:ます|ました|て(?:い?ます|いました|おります)))$/u,
  /^(?:する|される|できる|る|(?:し|され|でき)?(?:た|ている|ていて))(?=$|[\p{Script=Han}\p{Script=Katakana}A-Za-z])/u,
];

// A calendar entry can be a subject or an object. Require an operation on the
// entry before excluding it, so that "予定を取り消した" still describes a plan.
function nonAssertion(text: string, scope: "feature" | "continuation") {
  if (uncertain.test(text) || request.test(text) || intent.test(text) ||
      nominalIntent.test(text) || verbalIntent.test(text)) return true;
  if (/(?:予定|計画)を(?:立て|進め)/u.test(text)) return true;
  for (const match of text.matchAll(planAfterAction)) {
    const rest = text.slice(match.index + match[0].length).trimStart();
    if (/^(?:管理|表|帳|アプリ|ツール)/u.test(rest)) continue;
    const featurePlan = scope === "feature" || nextFeature.test(text.slice(0, match.index));
    if (!featurePlan && calendarOperation.test(rest)) continue;
    return true;
  }
  return false;
}

// "導入し、登録し、…する予定" shares one predicate. Stop at the first
// independent assertion so that a later plan cannot invalidate an existing fact.
function continuedDirection(ending: string, following: string[]) {
  let previous = ending;
  for (let i = 0; i < following.length; i++) {
    let clause = following[i];
    if (!/\p{L}/u.test(clause)) return "unknown";
    if (previous.endsWith("ており")) return "positive";
    // "予定が、一覧に表示される" still has a single predicate.
    if (/(?:予定|計画)[がはもを]$/u.test(clause) && following[i + 1]) clause += following[++i];
    if (nonAssertion(clause, "continuation")) return "unknown";
    if (statementEnd.test(clause)) return "positive";
    previous = clause;
  }
  return "unknown";
}

// Locations and purposes can separate a date from its action, with or without
// a comma. A switch back to the present ends the future scope.
function isActionModifier(text: string) {
  if (!text) return true;
  if (/(?:現在|現時点|すでに|既に|今のところ)/u.test(text)) return false;
  return /(?:(?:[にでへ]|にて|において|から)[はも]?|ため|を目的として|を通じて|まず)$/u.test(text);
}

// A date may qualify a different action ("来月から始まるイベント").
// Only keep the feature's own assertion in that case if it explicitly reports
// completion or an ongoing state. "登録します" alone is still ambiguous.
const establishedState = /(?:(?:済み?|中)(?:です|でした)?|た|て(?:い?ます|おります|いる|おり|いません|いない))$/u;
const eventModifier = /(?:[るうすくぐむつぶ]|(?:予定|計画)の)(?=[\p{Script=Han}\p{Script=Katakana}A-Za-z])/u;

function describesExistingState(predicate: string, following: string[]) {
  if (establishedState.test(predicate)) return true;
  // "登録し、公開しました" shares the first complete ending, not a later sentence.
  const verb = action.exec(predicate);
  if (!verb || !connective.test(predicate.slice(verb[0].length))) return false;
  return establishedState.test(following.find(clause => statementEnd.test(clause)) ?? "");
}

function hasFutureTiming(text: string, established: boolean) {
  for (const time of text.matchAll(futureTiming)) {
    const rest = text.slice(time.index + time[0].length).trimStart();
    // "までに" is consumed by futureTiming. A remaining "まで" is an end date.
    if (/^(?:[のも]|まで)/u.test(rest)) continue;
    if (established && eventModifier.test(rest)) continue;
    if (isActionModifier(rest)) return true;
  }
  return false;
}

// Share timing across "AとB" and "Aを導入し、Bを登録します". A completed
// clause ("導入済みです", "導入しており") ends that scope.
function plannedFeature(clauses: string[], index: number, offset: number, established: boolean) {
  let before = clauses[index].slice(0, offset).trimEnd();
  while (precedingFeature.test(before)) before = before.replace(precedingFeature, "").trimEnd();
  if (hasFutureTiming(before, established)) return true;
  if (!isActionModifier(before)) return false;
  while (index > 0 && /[、,]$/u.test(clauses[index - 1])) {
    const prior = clauses[--index].slice(0, -1).trimEnd();
    if (hasFutureTiming(prior, established)) return true;
    if (isActionModifier(prior)) continue;
    if (!/(?:し|して)$/u.test(prior)) break;
    const feature = nextFeature.exec(prior);
    if (feature ? hasFutureTiming(prior.slice(0, feature.index).trimEnd(), established) : timedAction.test(prior)) return true;
  }
  return false;
}

function claimDirection(source: string, anchor: RegExp) {
  // Keep the comma so that "登録し、…" can be distinguished from a truncated "登録し。".
  const clauses = source.split(/[;。!]|(?<=[、,])|(?<=です|ます|ません|だ)が|けれども|(?<=不要で|なしで)|(?=(?:ログイン|登録)不要)/u)
    .map((clause) => clause.trim());
  const index = clauses.findIndex((clause) => anchor.test(clause));
  if (index < 0 || clauses.slice(index + 1).some((clause) => anchor.test(clause))) return "unknown";
  const clause = clauses[index];
  const match = anchor.exec(clause);
  if (!match) return "unknown";
  let tail = clause.slice(match.index + match[0].length).replace(/[、,]$/u, "").trim();
  if (anchor.test(tail)) return "unknown";
  while (joinedFeature.test(tail)) tail = tail.replace(joinedFeature, "").trimStart();
  const local = tail.split(nextFeature, 1)[0];
  const following = local.length < tail.length ? [tail.slice(local.length)] : [];
  for (let i = index; i + 1 < clauses.length && /[、,]$/u.test(clauses[i]); i++) {
    following.push(clauses[i + 1].replace(/[、,]$/u, "").trimEnd());
  }
  const predicate = local.trimEnd().replace(/^(?:での|に|で|を|が|の)?[はも]?\s*/u, "");
  if (nonAssertion(predicate, "feature")) return "unknown";
  if (plannedFeature(clauses, index, match.index, describesExistingState(predicate, following))) return "unknown";
  // An instruction about what to avoid is not evidence of the app's behavior.
  if (/(?:ないで|ないように?|せずに?)$/u.test(predicate) && request.test(following[0] ?? "")) return "unknown";

  // Read only the immediate action and its inflection. A later subject can have its own
  // negation even without a comma, e.g. "HTTPS対応でService Workerは未導入".
  const missing = absence.exec(predicate);
  if (missing) return negation.test(predicate.slice(missing[0].length)) ? "unknown" : "negative";
  const verb = action.exec(predicate);
  if (!verb) return "unknown";
  const ending = predicate.slice(verb[0].length);
  if (/^(?:する|の|が|は)?必要/u.test(ending)) return "unknown";
  if (negation.test(ending) || negativeExperience.test(ending)) return "negative";
  if (connective.test(ending) || (!ending && verb[0] === "使い")) {
    return continuedDirection(ending, following);
  }
  if (!ending) return /^(?:使[えっわ]|備え|含[みま]|設け)$/u.test(verb[0]) ? "unknown" : "positive";
  return affirmative.some((form) => form.test(ending)) ? "positive" : "unknown";
}

// Only supplement a missing topic when the text names the setting explicitly.
// A generic reference to privacy, for example, need not describe a policy link.
const explicit = {
  https: /\bHTTPS\b/i, manifest: /\bmanifest\b|マニフェスト/i,
  worker: /\bservice\s*worker\b|サービスワーカー/i, csp: checks.csp[0],
  privacy: /\bprivacy\s*policy\b|プライバシーポリシー/i, terms: termsTitle,
} satisfies Partial<Record<Key, RegExp>>;

function discrepancies(lines: string[], claims: Claim[], facts: Set<Key> | null) {
  const extra: Claim[] = [];
  if (!facts) return extra;
  for (const topic of Object.keys(explicit) as (keyof typeof explicit)[]) {
    if (claims.some(claim => claim.topic === topic)) continue;
    const anchor = checks[topic][0];
    const index = lines.findIndex(line => anchor.test(line));
    if (index < 0 || !explicit[topic].test(lines[index]) || lines.some((s, i) => i !== index && anchor.test(s))) continue;
    const direction = claimDirection(lines[index], anchor);
    if (direction === (facts.has(topic) ? "negative" : "positive")) extra.push({ topic, sentence: index + 1 });
  }
  return extra;
}

export function findings(app: Evidence, claims: Claim[]) {
  const issues = new Set<Flag>();
  const lines = sentences(app.description).map(line => line.normalize("NFKC"));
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
  const index = lines.findIndex(line => instruction.test(line));
  if (index >= 0 && !claims.some((claim) => claim.topic === "instruction" && claim.sentence === index + 1)) {
    extracted.push({ topic: "instruction", sentence: index + 1 });
  }
  extracted.push(...discrepancies(lines, claims, facts));
  const details = extracted.map(({ topic, sentence }, i) => {
    const [anchor, next] = checks[topic];
    const source = lines[sentence - 1];
    const rule = Object.hasOwn(rules, topic) ? topic as Key : null;
    const direction = rule ? claimDirection(source, anchor) : null;
    let evidence = "診断の対象外";
    let state = "不明";
    if (topic === "instruction") {
      issues.add("instruction");
      state = "要確認";
      evidence = anchor.test(source) ? "誘導の可能性がある表現" : "AIが指示の可能性を指摘";
    } else if (direction === "unknown" || !anchor.test(source)) {
      evidence = "主張の有無や範囲を特定できません";
    } else if (rule && !facts) {
      evidence = "比較できる再診断記録がありません";
    } else if (rule && facts) {
      const detected = facts.has(rule);
      if (direction === "negative" && !detected) {
        evidence = "再診断でも未検出です。項目の有無は人が確認してください。";
      } else if (direction === "positive" && detected) {
        state = "関連する根拠あり";
        evidence = rules[rule][2];
      } else {
        issues.add("description");
        state = "要確認";
        evidence = detected ? "紹介文には否定表現があります。" + rules[rule][2] : rules[rule][3];
      }
    }
    if (i >= claims.length) evidence = "固定ルールで補足。" + evidence;
    return { 文番号: sentence, 項目: topicLabel(topic),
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
