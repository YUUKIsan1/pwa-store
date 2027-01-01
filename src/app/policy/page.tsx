import { publicMetadata } from "@/lib/site";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { CatalogStats } from "@/components/catalog-stats";
import { connection } from "next/server";
import { Participation } from "@/components/participation";
import { periodStart } from "@/lib/metrics";
import { discoveryMetricsEnabled, metricsEnabled } from "@/lib/store-metrics";
import { rules } from "@/lib/score";

export const metadata = publicMetadata(
  "/policy", "安全基準・ポリシー",
  "PWA Storeの自動診断の基準、掲載審査の流れ、保存データや任意の利用集計の取り扱いを説明します。",
);

const groups = [
  [
    "通信の保護",
    ["https", "redirect", "hsts"],
    "HTTPSで通信できるか、HTTPから転送されるか、次回からも暗号化を求める設定（HSTS）があるかを確認します。",
  ],
  [
    "アプリの基本情報",
    ["manifest", "name", "icons", "display", "start"],
    "Web App Manifestという設定ファイルを取得し、アプリ名、アイコン、画面の表示方法、起動先のURLを確認します。",
  ],
  [
    "Service Worker",
    ["worker"],
    "オフライン対応などに使う仕組みです。登録コードや関連ファイルを探します。実際にオフラインで使えるかは確認できません。",
  ],
  [
    "セキュリティヘッダー",
    ["csp", "nosniff", "referrer", "frame"],
    "スクリプトなどの読み込み元を指定するCSPは、ヘッダーの有無だけを採点します。ファイル形式の誤認防止、参照元情報の送信、他サイトへの埋め込みに関する設定も確認します。",
  ],
  [
    "外部スクリプトとトラッカー",
    ["scripts"],
    "ページ内の外部スクリプトの参照先を調べ、確認対象の広告・追跡ドメインが見つからなければ加点します。すべての追跡を検出できるわけではありません。",
  ],
  [
    "脆弱性の連絡先",
    ["securityTxt"],
    "サイトの security.txt に、問題を見つけたときの連絡先と有効な期限があるかを確認します。",
  ],
  [
    "プライバシーと利用条件",
    ["privacy", "terms"],
    "プライバシーポリシーと利用規約へのリンクを探します。記載内容や実際のデータの扱いまでは調べません。",
  ],
] as const;

const ranks = [
  ["A", "80〜100点", "bg-emerald-50 text-emerald-800"],
  ["B", "60〜79点", "bg-blue-50 text-blue-800"],
  ["C", "40〜59点", "bg-amber-50 text-amber-900"],
  ["D", "0〜39点", "bg-rose-50 text-rose-800"],
];

export default async function PolicyPage() {
  await connection();
  return (
    <div className="wrap max-w-[860px] pt-3 pb-14 md:pt-6">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand">
        <ArrowLeft size={17} /> トップに戻る
      </Link>
      <h1 className="my-3 flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
        <ShieldCheck size={28} className="text-brand" aria-hidden /> 安全基準・ポリシー
      </h1>
      <p className="text-sm leading-7 text-muted sm:text-base sm:leading-8">
        PWA Storeでは、公開ページを自動診断し、掲載後も毎週再確認します。
        「検証済み」は確認時点の結果を示します。アプリを実行してマルウェアを検査することはできず、
        <strong className="text-ink">安全性を100%保証するものではありません。</strong>
      </p>
      <section className="mt-6 rounded-2xl bg-slate-50 p-5 sm:p-7">
        <h2 className="text-lg font-bold">スコアとランクの見方</h2>
        <p className="my-3 text-sm leading-7 text-muted">
          確認できた項目の点数を合計し、100点満点で評価します。項目ごとに配点が異なるので、ランクとあわせて診断の根拠もご覧ください。
        </p>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ranks.map(([rank, range, color]) => (
            <div
              key={rank}
              className="flex items-center gap-2 rounded-xl border border-line bg-white p-2 sm:gap-3 sm:p-3"
            >
              <dt className={`grid size-8 place-items-center rounded-lg font-bold ${color}`}>
                <span className="sr-only">ランク</span>
                {rank}
              </dt>
              <dd className="text-sm font-bold tabular-nums">{range}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="my-8">
        <h2 className="text-xl font-bold">自動診断で確認する17項目</h2>
        <p className="mt-2 text-sm leading-7 text-muted">
          通信エラーや読み込みのタイミングによって、機能を見落とすことがあります。診断時に確認できなかった項目には加点しません。
        </p>
        <dl className="mt-4 divide-y divide-line border-y border-line">
          {groups.map(([name, keys, description]) => (
            <div key={name} className="grid gap-2 py-4 sm:grid-cols-[16rem_1fr] sm:gap-7 sm:py-5">
              <dt className="flex items-baseline justify-between gap-2 font-bold">
                <span>{name}</span>
                <span className="shrink-0 text-sm text-brand">
                  {keys.reduce((total, key) => total + rules[key][1], 0)}点
                </span>
              </dt>
              <dd className="text-sm leading-6 text-muted">{description}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs leading-6 text-muted">
          掲載済みのアプリには、次の再確認まで旧基準（15項目・100点満点）の記録が残る場合があります。詳細ページで確認日と点数の内訳をご覧ください。
        </p>
      </section>
      <section id="review" className="rounded-2xl bg-blue-50 p-5 sm:p-7">
        <h2 className="text-lg font-bold">掲載審査と通報後の対応</h2>
        <p className="mt-2 text-sm leading-7">
          申請時の自動診断は、公開ページの設定を決められた基準で採点します。スコアが高くても自動では掲載されません。
          ストア内の申請は非公開です。掲載済みの情報変更には申請ごとに提供元ドメインのDNSで所有確認を行います。
          運営が掲載先を再診断し、提供元や紹介文、実際の動作などを確認して掲載の可否を判断します。
        </p>
        <p className="mt-3 text-sm leading-7">
          運営端末内のAIを使って、紹介文から確認すべき記述を拾い、再診断の結果と照合する場合があります。
          AIが読むのは紹介文だけです。外部のAIサービスには送信しません。所見は運営だけが確認し、点数や掲載可否を自動で変更することはありません。
        </p>
        <p className="mt-3 text-sm leading-7">
          承認後に公開するのはアプリ情報と診断内容です。任意のメールアドレスは審査上の問い合わせにのみ使用します。
          受付コードで30日間、状況を照会できます。申請内容・連絡先・審査履歴は受付から30日後の定期処理で削除します。
          受付コードや個人情報を公開の通報欄に書かないでください。
        </p>
        <p className="mt-3 text-sm leading-7">
          転送先の変更や、フィッシング・マルウェア・過剰な権限に関する通報は優先して確認します。
          通報だけで掲載が自動的に取り消されることはありません。運営が掲載を停止した場合、一覧から非表示になり、ストアからの起動と安全バッジの表示も停止します。
          公開URLを再診断し、運営が問題の解消を確認してから掲載を再開します。
        </p>
        <p className="mt-3 text-sm leading-7">不審なページは開き直さず、分かる範囲でお知らせください。</p>
        <Link href="/report" className="primary mt-4 w-full text-sm sm:w-auto">
          問題を報告する <ArrowRight size={17} />
        </Link>
      </section>
      <CatalogStats />
      <Participation enabled={metricsEnabled()} start={periodStart()} discoveryEnabled={discoveryMetricsEnabled()} />
      <section className="mt-8">
        <h2 className="font-bold">掲載アイコンのライセンス</h2>
        <p className="mt-2 text-sm leading-7 text-muted">
          Mini QR、LiveCodes、Web Platform Status、Pomofocus、StackEdit、regex101、OpenStreetMap、Lichess には
          PWA Store が用途を表すために作成したアイコンを使用しています。
        </p>
        <p className="mt-2 text-sm leading-7 text-muted">
          <a className="text-brand underline" href="/licenses/carbon.txt">Carbon の著作権表示とMITライセンス</a>
          <br />
          <a className="text-brand underline" href="/licenses/jspaint.txt">JS Paint の著作権表示とMITライセンス</a>
        </p>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">PWA Store自体の脆弱性を見つけた場合</h2>
        <p className="mt-2 text-sm leading-7 text-muted">
          GitHubで非公開の報告ができない場合は、公開Issueで連絡方法だけをお尋ねください。脆弱性の詳細や再現手順は公開しないでください。
        </p>
        <a
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand"
          href="https://github.com/YUUKIsan1/pwa-store/security"
        >
          GitHubで報告方法を確認する <ArrowRight size={16} />
        </a>
      </section>
    </div>
  );
}
