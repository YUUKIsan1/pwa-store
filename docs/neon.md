# Neon Free での本番運用

[#26](https://github.com/YUUKIsan1/pwa-store/issues/26) の本番専用プロジェクトで使う手順です。通常のビルドやPRのマージではDBやスケジュールを作成しません。Preview と CI は本番の接続情報を使いません。

## 導入前の確認

- Node.js 24、Docker、psql 17 以降、Neon CLI 9.26 で確認します。`npm ci` の後、`npm run test:neon` でローカル専用 PostgreSQL 16 コンテナを起動し、権限分離、申請と照会、掲載停止と復旧、定期処理を検証します。テスト後にこのコンテナを停止します。クラウドの TLS、プール、タイマー、利用枠は別途確認します。
- [Neon のプラン](https://neon.com/docs/introduction/plans)を確認し、Free 組織に新規プロジェクトを1件作成します。既存の本番DBや、個人情報を複製した開発ブランチは使用しません。Vercel Functions のリージョンに合わせ、Neon Functions の利用可否を確認します。ID、作成日、管理者、リージョン、プラン、利用量、復元可能期間と復旧担当者は非公開で記録します。
- 0.25 CU 固定、5分で休止する場合、30分ごとに5分だけ稼働すると31日で約31 CU時間です。起動・処理時間、閲覧、申請、監視の負荷は別にかかります。常時稼働なら月100 CU時間を超えます。Console で使用量・残日数・ストレージ・転送量を確認し、上限前に対応を判断します。自動で有料化する手順はありません。

```sh
npx neonctl login
npx neonctl orgs list
npx neonctl projects list --org-id "$ORG_ID"
# 同じ用途のプロジェクトがまだないときだけ実行
npx neonctl projects create --org-id "$ORG_ID" --name pwa-store-production \
  --region-id "$REGION_ID" --pg-version 16 --cu 0.25 --no-secrets
```

## 初回のDB設定

1. Console でデフォルトブランチの直接接続ホスト、DB名、所有者、ブランチIDを確認し、`NEON_DIRECT_HOST`、`NEON_BRANCH_ID`、`NEON_PROJECT_ID` を設定します。プール用ホストは初期化に使えません。Data API は有効化せず、接続情報をGit、ログ、コマンド引数、Issueへ書きません。
2. [initialize.psql](../db/neon/initialize.psql) は空の専用環境に一度だけ実行します。全ユーザースキーマで拡張機能に属さないテーブル、ビュー、シーケンスなどを検出した場合は変更前に中断します。接続先を再確認し、既存データは削除しないでください。初期化では001、002 を順に適用し、6ログイン、保守関数と期限確認トリガーを設定します。各段階でコミットするため、途中で失敗した場合は適用済みの段階を確認し、不足分だけを管理者が実行します。

```sh
export PGHOST="$NEON_DIRECT_HOST" PGDATABASE=neondb PGPORT=5432 PGUSER=neondb_owner
export PGSSLMODE=verify-full PGSSLROOTCERT=system
psql -X -W -v endpoint="$NEON_DIRECT_HOST" -f db/neon/initialize.psql
```

3. [SQLで作成するロール](https://neon.com/docs/manage/roles)に個別に生成したパスワードを設定します。Neon は `\password` が送る事前ハッシュを受け付けないため、所有者のTLS接続で下記をログインごとに実行します。秘密情報は専用のプロセス環境変数に読み込み、履歴や実行ログに残さず終了時に破棄します。運営の担当者を追加する場合は別のログインを発行します。

```sql
\getenv rolepwd ROLE_PASSWORD
alter role store_intake password :'rolepwd';
\unset rolepwd
```

4. [AI審査の試行](ai-review.md)を行う場合だけ、`psql -X -W -v ON_ERROR_STOP=1 -f db/003_ai_reviews.sql` を一度適用します。権限点検は追加テーブルも確認します。

5. [利用状況の全体集計](metrics.md)を使う場合は保守設定の後に004を適用し、専用ログインを追加して再度権限を点検します。

6. [入口別の比較](metrics.md#入口別の比較30)も行う場合は004の後に005を適用します。専用ログインは004と共通です。

## 接続情報

| 設定先 | 変数 | ログイン | 点検の引数 |
| --- | --- | --- | --- |
| Vercel Production | `SUBMISSIONS_DATABASE_URL` | store_intake | web |
| Vercel Production | `LISTINGS_DATABASE_URL` | store_reader | web |
| Vercel Production（任意） | `METRICS_DATABASE_URL` | store_metrics | metrics |
| GitHub Actions Secret | `LISTINGS_MONITOR_URL` | store_monitor | monitor |
| 審査担当端末 | `REVIEW_DATABASE_URL` | store_reviewer_01 | reviewer |
| 掲載担当端末 | `LISTINGS_OPERATOR_URL` | store_operator_01 | operator |
| 保守関数デプロイ時 | `MAINTENANCE_DATABASE_URL` | store_maintenance | maintenance |

- URL は `postgresql://LOGIN:PASSWORD@HOST:5432/neondb` 形式です。パスワードはURLエンコードし、クエリは付けません。接続コード側で TLS 証明書とホスト名を検証します。Web では [プール用ホスト](https://neon.com/docs/connect/connection-pooling)を使い、他は直接接続します。所有者の接続URLは配布しません。
- 所有者用の環境変数を引き継がないシェルで、用途に該当する変数だけを読み込み `npm run check:neon -- web "$NEON_DIRECT_HOST"` 等を実行します。`web` は上記2変数と `LISTINGS_REQUIRED=1` が必要です。どの用途でも引数には直接接続ホストを渡します。接続前に用途別のホストとログイン名を検査し、接続後にDB名と権限を確認します。

## 保守処理の設定

休止中にも起動できる [Neon のスケジュール](https://neon.com/docs/compute/functions/triggers/schedule)を使います。専用のシェルに保守用の直接接続URLと上記ホスト・IDを設定します。[neon.ts](../neon.ts) が関数に既定で渡される所有者用の接続設定を保守用に置き換えます。`--no-env-pull` を付けて所有者の接続情報が作業ディレクトリに書き出されるのを防ぎます。

```sh
npx neonctl deploy --project-id "$NEON_PROJECT_ID" --branch "$NEON_BRANCH_ID" --no-env-pull
npx neonctl triggers list --project-id "$NEON_PROJECT_ID" --branch "$NEON_BRANCH_ID"
```

- `expiry` が有効で、毎時06分・36分（UTC）に `maintenance` を呼び出すことを確認します。関数はNeonが付与するトリガー用ヘッダーを確認します。他のホストやプロキシには設置しません。保守ログインは専用関数の実行だけが可能です。旧 `db/schedule.sql` は適用しません。
- [保守SQL](../db/neon/maintenance.sql) は30日経過した申請と付随する履歴、期限切れの利用枠を削除し、2分以上中断した初回診断を保留にします。申請・照会の利用枠を確保するときにも期限を確認します。定期処理だけが成功時刻を更新します。
- 初回導入時と復旧時は、デプロイ後に必ず次の再開確認を行います。

### 受付開始・再開の確認

対象ブランチの ID と直接接続ホストを Console で照合します。所有者用シェルで初回設定と同じ TLS・DB・ユーザーを指定し、**デプロイ後の対象DBの時刻**を記録します。再デプロイや接続先の変更があれば取り直します。

```sh
export PGHOST="$NEON_DIRECT_HOST" PGDATABASE=neondb PGPORT=5432 PGUSER=neondb_owner
export PGSSLMODE=verify-full PGSSLROOTCERT=system
CUTOVER_EPOCH=$(psql -X -W -At -v ON_ERROR_STOP=1 -c 'select extract(epoch from clock_timestamp())')
```

対象ブランチの `expiry` の次の定期配信を待ち、記録時刻より後の配信が成功したことを Neon で確認します。同じ所有者用シェルで次を実行します。

```sh
psql -X -W -v endpoint="$NEON_DIRECT_HOST" -v cutover_epoch="${CUTOVER_EPOCH:?}" \
  -f db/neon/verify-resume.psql
```

[再開確認](../db/neon/verify-resume.psql) は接続先と権限を検査し、`last_success` が記録時刻より後、かつ直近65分以内であることを要求します。配信履歴と再開確認の両方が成功するまで受付を止めます。通常点検用の `verify.sql` の `recent_success` は復元前の記録でも真になり得ます。手動で `run_maintenance()` を呼んで成功時刻を更新しないでください。

## 切り替えと復旧

1. [申請・審査](submissions.md) と [停止・復旧](listings.md) を検証用データで確認します。本番は Vercel Production 限定でWebの2変数を秘密情報として登録し、`LISTINGS_REQUIRED=1` と同時に再ビルドします。Preview と Development は空のままにします。
2. `/submit` の準備中表示が消え、運営管理下のテスト申請と照会が通り、公開中アプリの起動が `/open/<slug>` 経由で307になることを確認します。停止中のアプリは起動できないことを確認します。
3. GitHub Actions の「掲載アプリの再診断」を main で実行し、週次監視の成功時刻が更新されることを確認します。診断記録の差分PRは手動で確認します。
4. 保守失敗・利用枠不足時は `SUBMISSIONS_DATABASE_URL` を外して再ビルドし、新規受付と照会を止めます。`LISTINGS_REQUIRED=1` は維持します。DB障害時は掲載と起動を停止したまま、利用量、TLS、各ロール、配信失敗履歴を確認します。

### 隔離した復元先を新しい本番にする場合

1. 受付・照会、掲載・起動、審査・掲載操作、週次監視を止めます。旧ブランチの ID とホストを控え、[Manage Triggers](https://neon.com/docs/compute/functions/triggers/schedule) で旧 `expiry` を無効化し、実行中の処理が終了したことを確認します。
2. [復元時点](https://neon.com/docs/postgres/backup-restore/branch-restore)を選び、隔離したブランチに復元します。復元先で所有者が `select intake.maintain();` を実行して期限切れ申請を再削除し、最新の掲載停止判断を照合・反映します。復元先で初期化SQLは実行しません。
3. 復元先に自動削除期限がないことを確認し、[デフォルトブランチに設定](https://neon.com/docs/manage/branches#set-a-branch-as-default)します。デプロイ先の制限は維持します。同じプロジェクトで `NEON_BRANCH_ID` と `NEON_DIRECT_HOST` を復元先に更新し、上表の6つのURLをすべて復元先用に再設定します。各担当が用途別の接続点検を行います。Web の設定は再開確認が済むまで公開しません。
4. [子ブランチが継承したトリガーは初期状態で無効です](https://neon.com/docs/compute/functions/triggers/overview#triggers-and-branching)。復元先の `MAINTENANCE_DATABASE_URL` で上記の保守処理を再デプロイします。復元先の `expiry` が有効で次回実行時刻があり、旧ブランチでは無効のままであることを確認します。
5. 復元先で「受付開始・再開の確認」を実施します。失敗時は停止を維持し、対象ブランチ・保守用URL・配信履歴を確認します。成功後に Web を再ビルドし、「切り替えと復旧」の手順1〜3に沿って受付・照会、起動制御と週次監視を再確認します。
6. 旧ブランチへのアプリ接続と旧 `expiry` は停止したままにします。旧側に申請データを保持する間も30日の保存期限を守るため、手順1で控えた旧ホストだけに直接接続する定期処理を使います。旧側の `store_maintenance` で30分ごとに `select intake.run_maintenance();` を実行します。旧DBの所有者が処理の成功と `intake.maintenance.last_success` の更新を確認します。旧側の成功記録は復元先の再開判定には使いません。
