# 現行URLの検索登録と計測（#42）

対象は [PWA Store](https://pwa-store-sigma.vercel.app/) の URL プレフィックス `https://pwa-store-sigma.vercel.app/`。独自ドメインの契約、DNS変更、計測用スクリプトの追加は不要です。

## 本番反映後の手順

1. [Search Console](https://search.google.com/search-console) で上記と完全に一致するプロパティを開きます。2027年1月1日に追加して所有権の確認待ちです。確認済みならそのまま使います。
2. 未確認なら「HTML タグ」を展開します。本番トップのページソースの `<head>` にある `google-site-verification` の値が画面の値と一致することを確かめ、「確認」を押します。別の値が出る場合は、登録時のアカウントと対象URLを確認してください。確認後もタグは残します。[Google の所有権確認手順](https://support.google.com/webmasters/answer/9008080?hl=ja#meta_tag_verification)
3. 「サイトマップ」で [本番サイトマップ](https://pwa-store-sigma.vercel.app/sitemap.xml) の送信履歴を確認します。未送信ならプレフィックスに続けて `sitemap.xml` を送信します。送信日、最終読み込み日、ステータス、検出数を記録します。検出数とインデックス登録数は別に扱います。[サイトマップ レポート](https://support.google.com/webmasters/answer/7451001?hl=ja)
4. 表の各リンクを「URL 検査」に入力し、登録状況、Google が選択した正規URL、未登録の理由を記録します。未登録なら「公開 URL をテスト」で現在の応答も確認します。公開テストに合格しても登録済みとは数えません。[URL 検査の見方](https://support.google.com/webmasters/answer/9012289?hl=ja)

## 登録状況

2027年1月1日（日本時間）、本番で [robots.txt](https://pwa-store-sigma.vercel.app/robots.txt) からサイトマップへの参照を確認しました。サイトマップは HTTP 200、重複なしの34件でした。下表の5件は掲載され、いずれも HTTP 200、canonical が自身と一致し、noindex はありませんでした。Google 側への送信と検査は所有権確認後に行います。

| 種別と代表URL | Google の登録状況 | Google の正規URL・未登録理由 | 対応と再確認日 |
| --- | --- | --- | --- |
| [トップ](https://pwa-store-sigma.vercel.app/) | 未確認 | — | — |
| [アプリ詳細](https://pwa-store-sigma.vercel.app/apps/squoosh) | 未確認 | — | — |
| [新着](https://pwa-store-sigma.vercel.app/discover/new) | 未確認 | — | — |
| [カテゴリ](https://pwa-store-sigma.vercel.app/discover/category/images) | 未確認 | — | — |
| [特集](https://pwa-store-sigma.vercel.app/discover/feature/images) | 未確認 | — | — |

- 公開対象の誤った noindex、リンク切れ、異なる canonical、継続する 5xx はサイト側で調べます。掲載DB障害による 503 は復旧後に再検査します。
- 「検出」「クロール済み」で未登録なら、内部リンクと各ページ固有の内容を点検し、問題が見当たらなければ再確認日を記録します。Google が示した理由と調査上の仮説を分けます。
- 掲載停止、空の一覧、申請、通報、診断結果、個別バッジ案内、Preview は意図した除外です。代表URLが停止中なら同種の公開URLに差し替えます。診断入口の `/check` は公開対象です。初回に本番で `/submit`、`/report`、`/check?url=`、`/badges?app=squoosh` のサイトマップ除外と noindex を確認しました。

## 検索実績

[検索パフォーマンス](https://support.google.com/webmasters/answer/7576553?hl=ja) で検索タイプを「ウェブ」、他のフィルタなしにします。データが揃った期間の開始日と終了日を明記し、プロパティ全体の集計値を転記します。最初は7日分、その後は28日分を目安に確認します。表示回数がなくCTRや順位を算出できないときは未計測とします。

| 対象期間 | 表示回数 | クリック数 | CTR | 平均掲載順位 |
| --- | ---: | ---: | ---: | ---: |
| 所有権確認待ち | 未計測 | 未計測 | 未計測 | 未計測 |

#42 には確認日、公開URLの検査結果、対応内容、期間と集計値だけを記録します。アカウント情報、確認値、管理画面の画像、検索語、申請内容は転記しません。

## 実装の確認

[本番トップ](../src/app/page.tsx) は [現行ホストと本番環境](../src/lib/site.ts) の両方が一致するときだけ Google 発行の公開メタタグを付けます。追加の環境変数はありません。新ドメインには流用せず、[移行時](domain.md) に別途確認します。

ビルド後に `VERCEL_ENV=production npx playwright test e2e/seo.spec.ts -g "Search Console"` を実行すると、ローカルのサーバーに Host を指定して初期HTMLを検査できます。本番への送信や所有権確認は行いません。
