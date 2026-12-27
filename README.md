# PWA Store

Webアプリの公開URLを17項目で診断し、掲載アプリの検証結果とホーム画面への追加方法を案内する日本語サイトです。Next.js App Router、TypeScript、Tailwind CSSを使用しています。

## 起動と確認

Node.js 24 と npm を推奨します。

```sh
npm ci
npm run dev
```

[トップページ](http://localhost:3000) から診断、掲載アプリの検索、詳細表示、掲載申請を試せます。Vercelではリポジトリ直下をNext.jsプロジェクトとして使用します。DBや環境変数、GitHubトークンは不要です。診断にはNode.js環境からのDNSとHTTP(S)通信が必要です。

```sh
npm run lint
npm test
npm run build
npm start
```

初回は `npx playwright install --only-shell chromium` を実行します。`npm run build` の後に `npm run test:e2e` で375pxと1440pxの画面テストを実行できます。PRではGitHub Actionsがlint、単体テスト、ビルド、画面テストを実行します。画面テストの診断APIは模擬応答を使い、外部サイトへの診断依頼やIssue投稿は行いません。

## 診断の読み方

`POST /api/check` に `application/json` で `{"url":"https://squoosh.app"}` を送ります。応答には合計点 `score`、ランク `rank`、確認時刻 `checkedAt`、各項目の判定・配点・根拠・改善案 `items` を含みます。

`inputOrigin` が入力元、`finalOrigin` が実際に採点したページのオリジンです。転送先のパスやクエリは返しません。別サイトに転送された場合、画面には両方を表示します。HTTPからの転送は採点先のホストで確認します。相対指定のManifestは有効な `<base href>` を考慮して取得します。

| 観点 | 配点 | 確認する内容 |
| --- | ---: | --- |
| 通信 | 30 | HTTPS 15、HTTPからの転送 5、HSTS 10 |
| Web App Manifest | 25 | 取得、name、icons、display、start_url 各5 |
| Service Worker | 10 | 登録コード、Manifestの記載、一般的なファイルのいずれか |
| セキュリティヘッダー | 21 | CSP 6、nosniff、Referrer-Policy、埋め込み制限 各5 |
| 外部スクリプト | 2 | HTML内の外部スクリプトのホスト数を表示し、確認対象の広告・追跡ドメインが未検出なら加点 |
| 脆弱性の連絡先 | 2 | 同一オリジンのHTTPSで取得した `/.well-known/security.txt` に連絡先と有効な期限があること |
| 方針の公開 | 10 | プライバシーポリシー、利用規約へのリンク 各5 |

新規診断と再確認後の掲載記録は17項目で採点します。アイコンは先頭2件までの応答形式と画像の先頭部分を確認します。外部スクリプトは取得・実行せず、HTML内の参照先を集計します。未検出でも追跡がないとは限りません。

以前の掲載記録は次の再確認まで15項目のまま表示します。旧方式ではCSPが10点で、アイコンは参照先の指定のみを確認しています。新旧とも100点満点で、Aは80点以上、Bは60〜79点、Cは40〜59点、Dは39点以下です。[配点と文言](src/lib/score.ts) に従い、未確認の項目には加点しません。動的な登録やリンク、外部通信の失敗により、実際に提供されている機能を見落とすことがあります。アプリの実行、通信内容の監査、マルウェア判定は行いません。

## 通信と入力の制限

- 公開用のURLだけを入力してください。リクエスト本文は8 KiB、URLは2,048文字までです。認証情報付きのURLと標準ポート以外は受け付けません。
- [取得処理](src/lib/network.ts) はDNSの全回答を検証し、選んだ公開IPに接続します。転送は各取得につき3回までで、転送先と関連ファイルも再検証します。HTTPSからHTTPへの転送を拒否します。
- 診断全体は6秒、関連ファイルなどの補助取得は各3秒、各応答本文は1,000,000バイトが上限です。非圧縮での応答を要求します。外部の本文は利用者に返しません。
- 入力エラーは400、送信元不一致は403、サイズ超過は413、形式不一致は415、取得失敗は502、時間切れは504です。公開運用では利用状況に応じて配信側でリクエスト頻度を制限してください。

## 掲載と月次の再確認

申請URLからは診断前にフラグメント（`#` 以降）を除きます。クエリ（`?` 以降）を含む場合は公開用のURLに修正してください。申請文には診断時と同じ公開URLと採点先が入ります。同じホストのHTTPからHTTPSへの移行はそのまま申請できます。別サイトへの転送時には、転送先の公開URLを入力して再診断するまで申請できません。掲載データの再確認でも別サイトの結果を保存せずに更新を止めます。

1. [掲載申請](src/app/submit/page.tsx) では診断後にGitHubの新規Issue画面を開きます。投稿の確定は申請者が行います。入力と結果は編集できるため、掲載前に運営側でも確認します。
2. 掲載時は [アプリ一覧](src/data/apps.ts) に追加し、`public/apps/<slug>.png` に掲載用アイコンを置きます。
3. 掲載時と毎月、管理者が `npm run refresh` を実行し、[確認日時と検出項目](src/data/checks.json) の差分を確認します。全件の診断が完了した場合だけファイルを更新します。新しい記録には採点方式の版（`version: 2`）、アイコンの確認件数と失敗理由、外部ホスト数と検出した既知のドメイン名を保存します。版がない旧記録に手動で版だけを追記すると根拠を復元できないため、再診断で更新してください。
4. 一覧と詳細の表示を確認し、更新内容をレビューして反映します。再確認は手動で、ビルドや閲覧時には掲載先へ接続しません。

## 掲載元と参考資料

- [ReNote](https://re-note-bate-frontend.vercel.app) ・ [アイコン](https://re-note-bate-frontend.vercel.app/icon.png)
- [Squoosh](https://squoosh.app/) ・ [アイコン](https://squoosh.app/c/icon-large-maskable-c2078ced.png)
- [Excalidraw](https://excalidraw.com/) ・ [アイコン](https://excalidraw.com/apple-touch-icon.png)
- [iPhoneでWebアプリを追加する方法](https://support.apple.com/ja-jp/guide/iphone/iphea86e5236/ios) ・ [Androidでウェブアプリを使用する方法](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=ja)
- [SSRFを防ぐための指針](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) ・ [Web App Manifest](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest)
