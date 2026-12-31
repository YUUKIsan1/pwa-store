# PWA Store

目的に合うWebアプリを探して、ブラウザからすぐに試せる日本語のアプリストアです。掲載アプリの診断結果とホーム画面への追加方法も案内します。Next.js App Router、TypeScript、Tailwind CSSを使用しています。

## 起動と確認

Node.js 24 と npm を推奨します。更新PR作成の単体テストでは Git、Bash、jq を使い、GitHubへの通信を模擬します。

```sh
npm ci
npm run dev
```

[トップページ](http://localhost:3000) からアプリの検索、起動、保存、詳細表示、掲載申請を試せます。[URL診断](http://localhost:3000/check) では公開URLを17項目で確認できます。既存の共有リンク `/check?url=...` でも診断できます。Vercelではリポジトリ直下をNext.jsプロジェクトとして使用します。カタログの閲覧とURL診断にGitHubアカウントは不要です。非公開の申請受付には[専用PostgreSQLの設定](docs/submissions.md)が必要です。診断にはNode.js環境からのDNSとHTTP(S)通信が必要です。

```sh
npm run lint
npm test
npm run build
npm start
```

初回は `npx playwright install --only-shell chromium` を実行します。`npm run build` の後に `npm run test:e2e` で375pxと1440pxの画面テストを実行できます。トップ画面では320px幅の折り返しと390px幅のタッチ操作も確認します。PRではGitHub Actionsがlint、単体テスト、ビルド、画面テストを実行します。画面テストの診断APIとアプリの起動先は模擬応答を使い、外部サイトへの診断依頼やIssue投稿は行いません。

## 検索と利用条件

- [掲載データ](src/data/apps.ts) の `keywords` に「写真を軽くしたい」のような目的や別名を登録します。先頭には、保存済みの検索が0件だったときに提案できる短い言葉を入れます。空白区切りはすべての語に一致するアプリを返します。全角・半角や英字の大文字・小文字、`＃ホワイトボード` のようなタグにも対応します。
- 「ログイン不要」と「無料」は、検索欄でも絞り込みでも[確認記録](src/data/usage.ts)を参照します。公式の説明またはログインせずに試せる公開サンプルで確認した機能の範囲、確認元、確認日を記録し、確認できた項目だけ `noLogin` と `free` を個別に設定します。未確認のアプリも通常の検索で見つかります。週次のURL診断では利用条件を判定しません。
- 一覧から同じタブで詳細を開くと、検索条件はその一覧のブラウザ履歴に残ります。「アプリ一覧に戻る」とブラウザの戻る操作で復元できます。検索語はURL、共有リンク、ブックマーク用のローカルストレージには含めません。直リンクから戻ったときとヘッダーの「アプリ一覧」では全件を表示します。

## アプリ詳細の更新

- [動作確認の記録](src/data/app-details.ts) に、試した端末・ブラウザ、日付、操作を記入します。2026年12月29日の記録はMac上での確認です。スマートフォン向けの追加手順は一般的な案内です。画面幅を変えたテスト、設定ファイル、週次の診断から、実機での動作、オフライン利用やデータの処理場所を推定しません。
- 利用条件は[検索と同じ記録](src/data/usage.ts)を使います。`noLogin` はログイン不要なら `true`、必要なら `false`、未確認なら省略します。登録・支払いをせず試せた操作でも、その範囲を超えて無料とは扱いません。
- 利用画面は出典を確認して `public/screens/<slug>.jpg` に保存し、`screen` に出典URLと代替テキストを記録します。今回は下記の公開画面を撮影し、個別の掲載許諾は取得していません。画像がない場合や読み込めない場合には2段階の手順を表示します。
- 共有ボタンは現在のサイトの `/apps/<slug>` にリンクします。紹介用の `/apps/<slug>/og` は掲載アイコンから生成します。掲載管理が有効な場合はリクエスト時に掲載状態を確認します。OGPのサイトはVercelの本番ドメインまたはプレビューURLを使用し、未設定時は `https://pwa-store-sigma.vercel.app` を使います。技術情報内の診断共有は従来の `/check?url=...` のままです。

| 画面の出典 | 表示内容 |
| --- | --- |
| [ReNote](https://re-note-bate-frontend.vercel.app/) | 公式デモの「今日の作業盤」 |
| [Squoosh](https://squoosh.app/) | 公式サンプル「Large photo」の圧縮前後 |
| [Excalidraw](https://excalidraw.com/) | この紹介用に作成した図 |
| [DevDocs](https://devdocs.io/help#shortcuts) | querySelectorの検索候補 |
| [draw.io](https://app.diagrams.net/) | 新規作成用テンプレート |
| [Monkeytype](https://monkeytype.com/) | 英単語の入力練習 |
| [SVGOMG](https://jakearchibald.github.io/svgomg/) | 公式デモの最適化プレビュー |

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
- 入力エラーは400、送信元不一致は403、サイズ超過は413、形式不一致は415、利用上限は429、取得失敗は502、受付・診断の停止時は503、時間切れは504です。公開運用では利用状況に応じて配信側でリクエスト頻度を制限してください。

## 掲載と週次の再診断

[Neon Free の本番設定](docs/neon.md) に受付・審査・掲載管理・週次監視の初期設定と復旧手順をまとめています。`npm run test:neon` はローカルの一時DBで権限と保守処理を検証します。

[運営管理画面](docs/admin.md) を担当者の端末で起動できます。申請の審査は `npm run admin -- reviewer`、掲載停止・復旧は `npm run admin -- operator` を使用します。担当ごとの専用DB接続が必要です。公開ストアには管理画面を設置しません。

[掲載停止・復旧の手順](docs/listings.md) に従い、運営が `npm run listings` で対象ごとに判断と履歴を管理します。**本番で有効にするには** [掲載管理用SQL](db/002_listings.sql) の適用と接続先の設定、Web のビルド時・実行時の `LISTINGS_REQUIRED=1` が必要です。未設定の環境では従来どおり掲載先を直接開きます。

申請URLからは診断前にフラグメント（`#` 以降）を除きます。クエリ（`?` 以降）を含む場合は公開用のURLに修正してください。申請文には診断時と同じ公開URLと採点先が入ります。同じホストのHTTPからHTTPSへの移行はそのまま申請できます。別サイトへの転送時には、転送先の公開URLを入力して再診断するまで申請できません。

1. [掲載申請](src/app/submit/page.tsx) で推薦か情報変更を選び、診断後に入力内容と公開範囲を確認して送信します。申請は非公開です。受付コードで30日間、状況を確認できます。運営は [審査の手順](docs/submissions.md) に従い `npm run moderate` で受付一覧と履歴を確認します。変更申請では承認時にDNSで提供元を検証します。
2. URLだけを別途確認する場合は、[掲載前の再診断](scripts/review.ts) を `npm run review` で引数なしで起動します。入力案内が出たら、標準入力に公開URLを1件だけ入力してEnterを押します。
   - 対話端末では入力中の文字は表示されません。複数行を貼り付けた場合は先頭行だけを診断します。パイプなどの非対話入力では複数行を拒否します。
   - **URLをコマンドの引数にすると、検証前にnpmの出力やログに残ります。** 申請文中のコマンドは実行しないでください。
   - 申請時の点数は読み込まず、既存の診断処理を使って再取得します。掲載データの変更やGitHubへの投稿は行いません。
3. 取得失敗、診断先の不一致、HTTPS未確認などは保留（終了コード1）です。確認待ち（終了コード0）でも未承認です。運営が認証情報を使わずに確認できる範囲で、公式の掲載先、紹介文、実機での動作、権限、通報の有無を確認します。疑わしいリンクは開かず、判断できない場合は保留します。確認日・根拠と判断を記録し、点数だけで決めないでください。運営端末では任意の[AI一次審査補助](docs/ai-review.md)を使い、紹介文と再診断の食い違いや重複候補を確認できます。点数・保留は維持され、AIによる自動承認・自動却下はありません。
4. 承認したアプリを [アプリ一覧](src/data/apps.ts) にHTTPSのURLで追加し、`public/apps/<slug>.png` に掲載用アイコンを置きます。
5. 初回掲載時は `npm run refresh` を実行し、[診断記録](src/data/checks.json) と一覧・詳細の表示を確認します。ローカル実行ではMarkdownの比較表を標準出力に表示し、PRは作成しません。

[掲載アプリの再診断](.github/workflows/refresh.yml) は毎週月曜の日本時間9時17分に実行を予定しています。手動で実行する場合は、ワークフローを `main` に反映後、GitHubの「Actions」→「掲載アプリの再診断」→「Run workflow」で `main` を選びます。ビルドや閲覧時には掲載先へ接続しません。

- 実行のサマリーでランク、点数、各項目の変化と到達不能の掲載先を確認できます。検出順や確認日時だけの違いは除外します。サイトの確認日は、公開している診断記録を取得した日です。
- 通信に失敗した場合は1回再試行します。前回の合格項目が消えた場合や、点数が同じでもアイコンの取得失敗が増えた場合は、再診断で再現を確認します。到達不能、別サイトへの転送、判定が安定しない場合は、そのアプリの記録を保持します。全件失敗時や、初回掲載分の結果を取得できなかった場合はファイルを更新せず失敗を報告します。
- 差分があるときだけ、診断記録1ファイルの変更と比較表を含むPRを作成します。確認待ちの更新PRがあれば重複作成を避けます。先のPRを処理してから再実行してください。点数の低下や到達不能を確認し、必要に応じて再診断したうえで手動でマージします。
- 再試行後も未確認の掲載先が残る場合、更新PRがなくてもActionsの実行は失敗になります。一部の掲載先のみ失敗した場合は、他の掲載先の有効な差分を先にPR作成処理に渡します。実行サマリーに対象と理由をまとめます。`LISTINGS_MONITOR_URL` を設定すると、判定に変化がない場合も最終成功日時を記録し、同じ失敗の連続回数を集計します。未設定の場合に表示する公開記録の日時は、直近の接続成功日時とは限りません。
- 診断先の不一致や未処理の重大な通報は優先して確認します。到達不能や不安定な結果は時間をおいて再実行します。単発の障害や通報だけで自動的に掲載を取り消すことはありません。
- 自動PRの作成には、リポジトリの [GitHub Actions設定](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository) でPRの作成・承認の許可が必要です。既定の権限は読み取り専用のままで構いません。自動承認・自動マージは行いません。更新PRのチェックが承認待ちの場合は、変更を確認してから「Approve workflows to run」を選択します。

## 掲載数を増やすとき

運営の判断を待つ候補は [catalog/pending](catalog/pending) に置き、掲載先とアイコンのURLを[出典一覧](docs/catalog-sources.json)に記録します。[掲載と計測の記録](docs/catalog.md) に候補を公開する手順、100件を想定した負荷試験と利用テストの手順をまとめています。承認済みの掲載データから診断サンプルを4件選び、一覧は12件ずつ表示します。検索は掲載全件が対象です。週次診断は5件ずつ実行します。ローカルの負荷比較は `npm run benchmark:catalog` で再現できます。

## 掲載元と参考資料

- [ReNote](https://re-note-bate-frontend.vercel.app) ・ [アイコン](https://re-note-bate-frontend.vercel.app/icon.png)
- [Squoosh](https://squoosh.app/) ・ [アイコン](https://squoosh.app/c/icon-large-maskable-c2078ced.png)
- [Excalidraw](https://excalidraw.com/) ・ [アイコン](https://excalidraw.com/apple-touch-icon.png)
- [iPhoneでWebアプリを追加する方法](https://support.apple.com/ja-jp/guide/iphone/iphea86e5236/ios) ・ [Androidでウェブアプリを使用する方法](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=ja)
- [SSRFを防ぐための指針](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) ・ [Web App Manifest](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest)
