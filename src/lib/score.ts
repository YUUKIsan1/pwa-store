type Rule = [label: string, points: number, evidence: string, missing: string, advice: string];

export const rules = {
  https: [
    "HTTPS",
    15,
    "HTTPSでページを取得できました。",
    "HTTPSでページを取得できませんでした。",
    "有効な証明書を設定し、HTTPSで配信します。",
  ],
  redirect: [
    "HTTPSへの転送",
    5,
    "HTTPからHTTPSに転送されました。",
    "HTTPからHTTPSへの転送を確認できませんでした。",
    "HTTPへのアクセスをHTTPSに転送します。",
  ],
  hsts: [
    "HSTS",
    10,
    "有効期間が正のHSTSを検出しました。",
    "有効期間が正のStrict-Transport-Securityを確認できませんでした。",
    "HTTPSでStrict-Transport-Securityに有効期間を設定します。",
  ],
  manifest: [
    "Web App Manifest",
    5,
    "マニフェストをJSONとして取得できました。",
    "指定先または /manifest.json でマニフェストを読み取れませんでした。",
    "manifest.jsonを公開し、link要素で指定します。",
  ],
  name: [
    "アプリ名",
    5,
    "nameにアプリ名があります。",
    "マニフェストに空でないnameを確認できませんでした。",
    "nameに空でないアプリ名を設定します。",
  ],
  icons: [
    "アイコン",
    5,
    "iconsに画像の参照先があります。",
    "iconsに有効な画像URLを確認できませんでした。",
    "先頭2件のsrcに、公開された画像を指定して配信形式を確認します。",
  ],
  display: [
    "表示モード",
    5,
    "standalone または minimal-ui が指定されています。",
    "standalone または minimal-ui の指定を確認できませんでした。",
    "displayをstandaloneかminimal-uiに設定します。",
  ],
  start: [
    "起動URL",
    5,
    "start_urlはアプリと同じオリジンです。",
    "同一オリジンのstart_urlを確認できませんでした。",
    "start_urlに同一オリジンの起動先を指定します。",
  ],
  worker: [
    "Service Worker",
    10,
    "登録コードまたはワーカーファイルの手掛かりがあります。",
    "HTML、マニフェスト、/sw.js、/service-worker.js から登録の手掛かりを確認できませんでした。",
    "Service Workerを登録し、実機で動作を確認します。",
  ],
  csp: [
    "Content-Security-Policy",
    6,
    "CSPヘッダーがあります。",
    "応答ヘッダーにCSPを確認できませんでした。",
    "CSPでスクリプトなどの読み込み元を制限します。",
  ],
  scripts: [
    "外部スクリプトとトラッカー",
    2,
    "確認対象の広告・追跡ドメインは未検出です。",
    "外部スクリプトの確認結果がありません。",
    "必要なスクリプトだけを読み込み、利用目的や送信先を明示します。",
  ],
  securityTxt: [
    "脆弱性の連絡先（security.txt）",
    2,
    "HTTPSで連絡先と有効期限内のsecurity.txtを確認しました。",
    "有効な連絡先と期限を持つsecurity.txtを確認できませんでした。",
    "/.well-known/security.txt にContactとExpiresを記載し、HTTPSで公開します。",
  ],
  nosniff: [
    "X-Content-Type-Options",
    5,
    "nosniffが指定されています。",
    "nosniffの指定を確認できませんでした。",
    "X-Content-Type-Optionsにnosniffを指定します。",
  ],
  referrer: [
    "Referrer-Policy",
    5,
    "参照元の送信を制限する指定があります。",
    "参照元の送信を制限するヘッダーを確認できませんでした。",
    "Referrer-Policyで参照元の送信範囲を制限します。",
  ],
  frame: [
    "埋め込み制限",
    5,
    "X-Frame-Optionsまたはframe-ancestorsに制限があります。",
    "X-Frame-Optionsとframe-ancestorsのどちらにも制限を確認できませんでした。",
    "X-Frame-OptionsかCSPのframe-ancestorsで埋め込みを制限します。",
  ],
  privacy: [
    "プライバシーポリシー",
    5,
    "方針へのリンクを検出しました。",
    "ページのHTMLにプライバシーポリシーへのリンクを確認できませんでした。",
    "プライバシーポリシーへのリンクを設置します。",
  ],
  terms: [
    "利用規約",
    5,
    "規約へのリンクを検出しました。",
    "ページのHTMLに利用規約へのリンクを確認できませんでした。",
    "利用規約へのリンクを設置します。",
  ],
} satisfies Record<string, Rule>;

export type Key = keyof typeof rules;
export type Observations = {
  icons?: { checked: number; failures: string[] };
  scripts?: { count: number; trackers: string[] };
};

export type CheckRecord = Origins & {
  checkedAt: string;
  passed: readonly string[];
  version?: number;
  observations?: Observations;
};

export function rank(value: number) {
  return value >= 80 ? "A" : value >= 60 ? "B" : value >= 40 ? "C" : "D";
}

export function score(
  found: readonly string[],
  details: Partial<Record<Key, string>> = {},
  version: 1 | 2 = 2,
) {
  const keys = (Object.keys(rules) as Key[]).filter(
    (id) => version === 2 || (id !== "scripts" && id !== "securityTxt"),
  );
  const items = keys.map((id) => {
    const [label, weight, evidence, missing, advice] = rules[id];
    const points = id === "csp" && version === 1 ? 10 : weight;
    const passed = found.includes(id);
    return {
      id,
      label,
      points,
      passed,
      advice,
      evidence: details[id] ?? (passed ? evidence : missing),
    };
  });
  const total = items.reduce((sum, item) => sum + (item.passed ? item.points : 0), 0);
  return { score: total, rank: rank(total), items };
}

export type Origins = { inputOrigin: string; finalOrigin: string };
export type Report = ReturnType<typeof score> & Origins & { checkedAt: string };

export function reportFromRecord(record: CheckRecord): Report {
  const { version = 1, passed, checkedAt, inputOrigin, finalOrigin, observations } = record;
  if (version !== 1 && version !== 2) throw new Error("未対応の採点方式です。");
  const details: Partial<Record<Key, string>> = {};
  if (version === 2) {
    if (!observations) throw new Error("診断の根拠がありません。");
    const { icons, scripts } = observations;
    if (icons) {
      const { checked, failures } = icons;
      details.icons =
        `先頭${checked}件中${checked - failures.length}件を画像として確認しました。` +
        [...new Set(failures)].join("、");
    }
    if (scripts) {
      const { count, trackers } = scripts;
      const tracking = trackers.length
        ? `広告・追跡に使われる配信元として ${trackers.join("、")} を検出しました。`
        : "確認対象の広告・追跡ドメインは未検出です。";
      details.scripts = `外部スクリプトの参照先は${count}ドメイン。${tracking}`;
    } else {
      details.scripts = "HTMLとして確認できませんでした。";
    }
  }
  return { ...score(passed, details, version), checkedAt, inputOrigin, finalOrigin };
}

export function sameApp({ inputOrigin, finalOrigin }: Origins) {
  return inputOrigin === finalOrigin || inputOrigin.replace(/^http:/, "https:") === finalOrigin;
}
