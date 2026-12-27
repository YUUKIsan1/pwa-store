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
    "iconsに画像のsrcを指定します。",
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
    10,
    "CSPヘッダーがあります。",
    "応答ヘッダーにCSPを確認できませんでした。",
    "CSPでスクリプトなどの読み込み元を制限します。",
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

export function rank(value: number) {
  return value >= 80 ? "A" : value >= 60 ? "B" : value >= 40 ? "C" : "D";
}

export function score(found: readonly string[]) {
  const items = (Object.keys(rules) as Key[]).map((id) => {
    const [label, points, evidence, missing, advice] = rules[id];
    const passed = found.includes(id);
    return {
      id,
      label,
      points,
      passed,
      advice,
      evidence: passed ? evidence : missing,
    };
  });
  const total = items.reduce((sum, item) => sum + (item.passed ? item.points : 0), 0);
  return { score: total, rank: rank(total), items };
}

export type Origins = { inputOrigin: string; finalOrigin: string };
export type Report = ReturnType<typeof score> & Origins & { checkedAt: string };

export function sameApp({ inputOrigin, finalOrigin }: Origins) {
  return inputOrigin === finalOrigin || inputOrigin.replace(/^http:/, "https:") === finalOrigin;
}
