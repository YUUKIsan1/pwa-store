# 検索と共有URLの運用

## 今の運用

**費用をかけずに継続する場合はここまで。** 既存の `https://pwa-store-sigma.vercel.app` を使い、`STORE_ORIGIN` は未設定にする。マージしてもドメインの契約や移行は発生しない。

- 公開URLの基準は [site.ts](../src/lib/site.ts) で固定する。Vercelのエイリアス追加やリクエストのHostでは変わらない。ローカル開発時の共有は手元で開けるURLを使う。
- トップ、通常の診断入口、ポリシー、バッジ案内、掲載中の詳細と空でない一覧に、タイトル・説明・canonical・OGPを付ける。アプリの画像は `/apps/<slug>/og`、共通画像は `/og`。掲載停止は詳細・画像・一覧・サイトマップに反映する。外部サービスの既存の画像キャッシュは残ることがある。
- `/sitemap.xml` はリクエスト時の公開状況から作る。本番はビルド時・実行時に `LISTINGS_REQUIRED=1` と掲載参照用の設定を維持する。更新日をビルド日で上書きしない。
- 掲載DBを読み取れないときは、トップ、バッジ案内、アプリ詳細、新着・特集・カテゴリとサイトマップで HTTP 503 と `Retry-After: 300` を返す。掲載情報と起動先は表示しない。復旧後は次のリクエストから再確認する。診断入口とポリシーは引き続き利用できる。
- 診断結果、個別バッジ案内、申請、通報、停止中の詳細、空の一覧は `noindex`。API・起動用URL・診断画像にも検索除外ヘッダーを返す。審査ツールは引き続きローカル専用。未承認の候補は公開リストに入れない。クローラーが指示を読めるよう `/robots.txt` は取得を許可する。[Google の robots 指示](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)
- Vercel Preview は全パスに `X-Robots-Tag: noindex, nofollow` を設定し、サイトマップは404、robotsにその参照を載せない。検索除外はアクセス制御を兼ねない。

現行URLの所有権確認と検索実績の記録は [Search Console の手順](search-console.md) を参照してください。移行前の基準値にも使えます。

## 独自ドメインの候補（未取得）

2026年12月31日（日本時間）に [Vercel Registrar](https://vercel.com/docs/domains/registrar-api) で照会した1年分の参考額。空き状況・価格・税額は将来の契約時に再確認する。

| 候補 | 初年度（USD） | 更新（USD/年） |
| --- | ---: | ---: |
| getpwastore.com（第一候補） | 11.90 | 11.90 |
| pwastore.dev | 13.00 | 13.00 |
| pwastore.net | 13.50 | 13.50 |
| pwa-store.org | 9.99 | 10.99 |

第一候補の選定のみ完了。購入、更新、DNS変更は未承認。以下は将来、別途移行を決め、対象ドメインを所有した場合の手順。別候補に変更する場合は先に許可リスト・案内・テストを更新する。

## 切り替え前のリハーサル

本番の環境変数やDBを使わないローカル環境で、READMEの開発準備後に実行する。以下の設定は各コマンドの間だけ有効。候補ホストへのアクセスはPlaywrightがローカルサーバーに振り向け、共有診断の外部応答も模擬する。

```sh
STORE_ORIGIN=https://getpwastore.com LISTINGS_REQUIRED=1 npm run build
STORE_ORIGIN=https://getpwastore.com npm run test:e2e -- --grep 'seo.spec.ts|copy, X and OGP'
LISTINGS_REQUIRED=1 npm run build
npm run test:e2e
```

掲載停止と復旧は使い捨てDBの [掲載管理テスト](../tests/listings/availability.spec.ts) で検証する。本番の掲載状態をテスト目的で変更しない。

## 将来の切り替え

1. 旧サイトを Search Console のURLプレフィックスで確認し、移行前28日間の検索実績と登録状況、現行デプロイID、DNSレコード、環境変数の変更前の状態を控える。機密値や受付コードは記録に貼らない。
2. Vercel の既存プロジェクト `pwa-store` の Production に新しいルートドメインを追加する。旧URLも同じデプロイに割り当てたままにする。DNS事業者で既存のMX・TXTを維持し、所有確認用TXTやルートのAなどはその時点の Settings → Domains の指示どおりに設定する。競合するレコードとTTLを確認する。wwwを使う場合だけ指定のCNAMEを追加し、wwwから新ルートへパス・クエリを保持して転送する。[Vercel のドメイン設定と証明書](https://vercel.com/docs/domains/working-with-domains/add-a-domain)
3. DNS反映、所有確認、証明書の発行と対象ホスト名、有効期限、HTTPからHTTPSへの転送を確認する。新旧両方で下表を試す。この段階のcanonicalは旧URLのまま。新サイトのSearch Console所有権も確認する。
4. 両方が正常な場合だけ Production の `STORE_ORIGIN` に `https://getpwastore.com` を末尾スラッシュなしで指定して再ビルド・再デプロイする。静的ファイルにも値を使うため実行時だけ変更しない。新旧で同じ新canonical・OGP・共有先・サイトマップになり、移転案内は旧サイトだけに出ることを確認する。
5. 旧ホストはインストール済みPWAと埋め込みのため当面併存させる。旧ホスト全体への恒久転送は行わない。検索エンジンが別の正規URLを選ぶ可能性があるため、URL検査で採用状況を追う。完全移転用のアドレス変更申請や恒久転送は、旧サイトの利用者の移行と互換性を再評価してから判断する。[Google の正規URL](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)・[URL変更を伴う移転](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes)

## 互換性の確認表

| 対象 | 新旧で確認すること |
| --- | --- |
| `/`、`/discover/new`、特集、カテゴリ、詳細 | サイトマップの全URLが200で開く。旧ホストの同じパスも開き、検索、保存、共有と戻る操作ができる。一覧URLのコピーを拒否した場合も、手動コピー欄にクエリやフラグメントを含まない新ホストのURLが表示される。 |
| `/apps/squoosh#diagnosis`、`/api/badge/squoosh` | 旧HTML・MarkdownでSVGが表示され、押すと診断欄が展開する。新規コードは画像と詳細の両方が新ホスト。 |
| `/check?url=…`、`/check/og?url=…` | 運営が管理する公開テストURLを使い、同じパスが再診断され、コピーとOG画像が同じ対象を指す。結果はnoindex。 |
| ホーム画面 | 切り替え前に旧サイトを追加し、切り替え後にアイコンから起動する。iOS Safari・Android Chromeで新サイトも追加して両方を再起動し、保存・起動先を個別に確認する。 |
| 保存・同意 | 旧サイトで保存したアプリが残り、新サイトでは未保存・集計未参加。旧サイトの `/policy#participation` から停止・削除できる。 |

利用者には「以前のアイコンと保存内容は旧サイトで使えます。新サイトでは必要なアプリを保存し直し、ホーム画面に追加してください。旧サイトの集計を停止する場合は、旧サイトの集計設定で削除してから旧アイコンを整理してください」と案内する。マニフェストのID・起動先・スコープは各ホストの `/`。保存済み一覧、端末内集計、同意・削除用のキー、Service Workerはオリジンごとに独立する。移転案内のリンクは新トップ固定で、クエリや受付コードを引き渡さない。[PWA のオリジン](https://web.dev/learn/pwa/architecture)・[localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

## 観測と切り戻し

- 切り替え当日に新サイトマップをSearch Consoleに送信。旧・新両方でトップ、代表の詳細・特集・カテゴリをURL検査し、選択された正規URL、登録・除外、404、5xx、リンク切れを確認する。翌日・7日後・28日後にも記録する。
- 同じ検索タイプ・期間で新旧のクリック数、表示回数、CTR、平均掲載順位を比較する。旧から新への移動と両サイト合計の流入変化を分けて見る。結果は #31 に日付・対象・集計値・要対応URLを記録する。計測前やデータ不足は未確認とし、0件扱いしない。[Search Console の検索パフォーマンス](https://support.google.com/webmasters/answer/7576553)
- 証明書エラー、主要ページの404・5xx、誤った共有先や旧PWAの起動不能があれば移行を中断する。`STORE_ORIGIN` を元に戻して再ビルドするか、動作確認済みの直前のデプロイへ戻し、次回用の環境変数も復元する。DNSに問題があれば変更したレコードだけを復元する。新URL配布後は可能な限り両方のホストと証明書を維持し、上表とサイトマップの正規URLを再確認する。
