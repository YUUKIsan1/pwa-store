import type postgres from "postgres";
import { isCode, reasons, stateLabels, type Application, type Receipt } from "../../src/lib/application";
import type { reassess } from "../../src/lib/review";
import { CheckError } from "../../src/lib/network";
import { decide } from "../moderate";
import { aiCommand, aiHistory, stats } from "../ai-review";
import { policy, sentences } from "../review-model";
import { Back, Refusal, time, versionOf, type Confirm, type Context, type Input } from "./shared";

type Entry = Omit<Application, "email"> & Receipt & {
  id: string; version: number; created_at: Date;
  diagnosis: Awaited<ReturnType<typeof reassess>>["facts"];
};
type Event = Pick<Entry, "version" | "status" | "reason" | "diagnosis"> & {
  actor: string; at: Date; verified_at: Date | null;
};

const labels = { hold: "保留", return: "差し戻し", approve: "承認" };
const kind = (app: Entry) => app.kind === "change" ? "掲載情報の変更" : "新規推薦";
const editable = (app: Entry) => app.status === "received" || app.status === "held";
const conflict = () => new Refusal(409, "状態・版または期限が変わりました。一覧から確認し直してください。");
const reason = (entry: Receipt) => entry.reason === "ownership" ? "DNSでの所有確認待ち" :
  entry.reason ? reasons[entry.reason] : "";

async function inbox(db: postgres.Sql, { term = "", status = "open" }: Input) {
  if (term.length > 256 || !(status === "open" || status === "all" || Object.hasOwn(stateLabels, status))) {
    throw new Refusal();
  }
  const entries = await db<Entry[]>`
    select id, name, kind, url, status, version, created_at from intake.applications
    where created_at > now() - interval '30 days'
      and (${status} = 'all' or (${status} = 'open' and status in ('checking','received','held')) or status = ${status})
      and strpos(lower(concat_ws(' ', name, url, category, id)), lower(${term.trim()})) > 0
    order by created_at, id`;
  // 受付日を基準にし、自動保留や審査途中のイベントを所要時間に混ぜない。
  const [review] = await db`
    select count(*)::int as total,
      round((percentile_cont(0.5) within group (order by extract(epoch from h.at - a.created_at)))::numeric / 60, 1) as minutes
    from intake.applications a join intake.history h on h.application_id = a.id and h.version = a.version
    where a.created_at > now() - interval '30 days' and a.status in ('approved', 'returned')`;
  return <>
    <span className="eyebrow">審査担当</span>
    <h1>掲載申請 <em>{entries.length}件</em></h1>
    <p>直近30日に受け付けた全申請のうち承認・差し戻し {review.total}件　
      受付から判断までの中央値 {review.total ? review.minutes + "分" : "未計測"}（待ち時間を含む）</p>
    <form className="toolbar" method="post" autoComplete="off">
      <input type="search" aria-label="申請を検索" placeholder="アプリ名・URL・カテゴリ・管理ID" name="term" maxLength={256} defaultValue={term} />
      <select aria-label="申請状態" name="status" defaultValue={status}>
        <option value="open">対応中すべて</option><option value="all">すべての状態</option>
        {Object.entries(stateLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <button className="primary" name="action" value="search">検索</button>
    </form>
    <form method="post" className="actions">
      <button name="action" value="ai-stats">手動審査とAI補助の比較</button>
    </form>
    <section className="panel rows">
      {entries.map((item) => <form key={item.id} className="row" method="post">
        <input type="hidden" name="id" value={item.id} />
        <div><strong>{item.name}</strong><small>{item.url}</small></div>
        <div>{kind(item)}<small>{time(item.created_at)}</small></div>
        <span className={"tag " + item.status}>{stateLabels[item.status]}</span>
        <button name="action" value="detail" aria-label={item.name + "の詳細"}>詳細 →</button>
      </form>)}
      {!entries.length && <p>該当する申請はありません。検索語や状態を変更してください。</p>}
    </section>
    <small>受付から30日以内の申請を、古い順に表示しています。</small>
  </>;
}

async function comparisons(db: postgres.Sql) {
  const groups = await stats(db).catch(() => null);
  return <>
    <Back /><h1>手動審査とAI補助の比較</h1>
    <p>直近30日に受け付けた全申請が対象です。指摘は提供元・重複・紹介文・審査への誘導の4区分で比較します。
      同じ申請の再分析は別の実行として数えます。</p>
    {!groups ? <p>集計を取得できません。手動で審査できます。</p> :
      !groups.length && <p>対象期間に分析記録はありません。</p>}
    {groups?.map(group => <section className="panel" key={JSON.stringify([group.model, group.digest, group.criteria, group.input])}>
      <h2>{group.model}　{group.criteria}　{group.input}</h2>
      <small>モデルのダイジェスト　{group.digest}</small>
      <p>所見を取得 {group.ready} / {group.runs}回　外部API費用 {group.external_usd}米ドル</p>
      {group.compared ? <>
        <strong>比較 {group.compared}回（申請 {group.compared_applications}件）　指摘区分の一致 {group.compared - group.different}回</strong>
        <p>手動のみの指摘あり {group.missed}回　補助のみの指摘あり {group.extra}回</p>
        <small>別の区分で双方に指摘があれば両方に数えます。</small>
        <p>平均確認時間　手動 {group.manual_seconds}秒　補助あり {group.assisted_seconds}秒（推論待ちを含む）</p>
      </> : <p>手動との比較は未計測です。</p>}
    </section>)}
    <small>比較はAI所見を見ずに確認した担当者の記録を用意し、審査用CLIの ai-compare で登録します。</small>
  </>;
}

function Diagnosis({ facts }: { facts: Entry["diagnosis"] }) {
  if (!facts) return <p>再診断の記録はありません。</p>;
  return <div>
    <strong>{facts.score}点（{facts.rank}）</strong>　{facts.finalOrigin}
    <small>{time(facts.checkedAt)}</small>
    <p>未確認の項目　{facts.missing.join("、") || "なし"}</p>
  </div>;
}

async function advice(db: postgres.Sql, app: Entry, action: string, attempt: string) {
  const enabled = process.env.REVIEW_AI_MODEL === policy.model;
  const retry = action === "ai-retry";
  const analyze = action === "ai" || retry;
  if (analyze && (!editable(app) || !enabled || (retry && !/^[1-3]$/.test(attempt)))) throw new Refusal();
  const result = analyze ? await aiCommand(db, [action, app.id, String(app.version), ...(retry ? [attempt] : [])]) : null;
  const runs = await aiHistory(db, app.id).catch(() => null);
  const last = runs?.at(-1);
  const same = last?.version === app.version;
  const canRun = enabled && editable(app) && runs && (!last || last.attempt < policy.perApplication);
  return <section className="panel">
    <h2>AIの参考所見</h2>
    {result && typeof result === "object" && "手動審査" in result && <p>{String(result.手動審査)}</p>}
    {!enabled || !runs ? <p>新しい分析は利用できません。手動で審査できます。</p> :
      <p>所見は参考情報です。判断と公開は運営が行います。</p>}
    {last && <small>実行 {last.attempt}回目 ・ 版 {last.version} ・ {last.policy.model} ・ {last.policy.criteria}</small>}
    {last && (!same || last.policy.criteria !== policy.criteria || last.policy.digest !== policy.digest ||
      last.policy.input !== policy.input || last.policy.model !== policy.model) &&
      <p className="notice">現在の版または分析設定と異なる過去の所見です。</p>}
    {last?.findings ? <>
      <ol>{sentences(app.description).map((sentence, i) => <li key={i}>{sentence}</li>)}</ol>
      {[
        { label: "提供元", ...last.findings.提供元 },
        { label: "重複", ...last.findings.重複 },
        ...last.findings.紹介文.map((item) => ({
          label: "文番号" in item ? "文" + item.文番号 + "・" + item.項目 : "紹介文", ...item,
        })),
      ].map((item, i) =>
        <div className="event" key={i}>
          <strong>{item.label}　{item.所見}</strong>
          <div>{item.根拠}</div>
          {i === 1 && <small>{last.findings?.重複.候補.join("、")}</small>}
          <small>{item.人の確認}</small>
        </div>)}
    </> : <small>{last ? "分析結果は未取得です。" : "所見の記録はありません。"}</small>}
    {canRun && <form method="post">
      <Target app={app} />
      {same && <input type="hidden" name="attempt" value={last.attempt} />}
      <button name="action" value={same ? "ai-retry" : "ai"}>{same ? "再分析する" : "端末内で分析する"}</button>
    </form>}
  </section>;
}

function Target({ app }: { app: Entry }) {
  return <><input type="hidden" name="id" value={app.id} /><input type="hidden" name="version" value={app.version} /></>;
}

export async function review({ db, diagnose, resolve }: Context, input: Input, confirm: Confirm) {
  const { action, id } = input;
  if (action === "list") return inbox(db, input);
  if (action === "ai-stats") return comparisons(db);
  if (!["detail", "contact", "ai", "ai-retry", ...Object.keys(labels)].includes(action)) throw new Refusal(403);
  if (!isCode(id)) throw new Refusal();
  const [app] = await db<Entry[]>`
    select id, version, name, kind, category, description, url, created_at, diagnosis, status, reason
    from intake.applications where id = ${id} and created_at > now() - interval '30 days'`;
  if (!app) throw new Refusal(404, "申請が見つからないか、有効期限を過ぎました。");
  if (action !== "detail" && versionOf(input.version) !== app.version) throw conflict();
  if (action === "hold" || action === "return" || action === "approve") {
    if (!editable(app)) throw conflict();
    return confirm({
      title: labels[action] + "の確認",
      message: <>
        <strong>{app.name} ・ 版 {app.version}</strong><p>{app.url}</p>
        {action === "approve" ? <p>提供元・紹介文・実機動作・権限・通報を確認してください。確定後に再診断し、
          変更申請ではDNSも照合します。確認できない場合は保留になります。承認後も公開には別途PRが必要です。</p>
          : <p>{action === "hold" ? reasons.manual : reasons.revise}</p>}
      </>,
      commit: async () => {
        const entry = await decide(db, id, app.version, action, diagnose, resolve).catch((error) => {
          // These two checks fail before the application or its history is updated.
          if (error instanceof CheckError && (error.status === 409 || error.status === 429)) {
            throw new Refusal(error.status, error.message);
          }
          throw error;
        });
        if (!entry) throw conflict();
        return app.name + "　" + stateLabels[entry.status] + "　" + reason(entry) +
          (entry.status === "approved" ? "公開には別途PRが必要です。" : "");
      },
    });
  }

  const history = await db<Event[]>`
    select h.version, h.at, h.actor, h.status, h.reason, h.diagnosis, h.verified_at
    from intake.history h join intake.applications a on a.id = h.application_id
    where a.id = ${id} and a.created_at > now() - interval '30 days' order by h.version desc`;
  if (history[0]?.version !== app.version) throw conflict();
  const [contact] = action === "contact" ? await db`
    select email from intake.applications where id = ${id} and version = ${app.version}
    and created_at > now() - interval '30 days'` : [];
  return <>
    <Back /><h1>{app.name}</h1>
    <p>{kind(app)}　・　版 {app.version}　<span className={"tag " + app.status}>{stateLabels[app.status]}</span></p>
    <div className="grid">
      <div>
        <section className="panel">
          <h2>申請内容</h2><strong>{app.url}</strong><p>{app.category}</p>
          <p className="notice">{app.description}</p>
          <small>受付日時　{time(app.created_at)}</small><small>管理ID　{app.id}</small>
          <form method="post">
            <Target app={app} />
            {contact ? <><p>{contact.email || "連絡先なし"}</p><button name="action" value="detail">連絡先を隠す</button></>
              : <button name="action" value="contact">連絡が必要な場合のみ連絡先を表示</button>}
          </form>
        </section>
        <section className="panel"><h2>全{history.length}件の判断履歴</h2>
          {history.map((event) => <details key={event.version} className="event">
            <summary>版 {event.version}　{stateLabels[event.status]}　{time(event.at)}</summary>
            <p>{event.actor}　{reason(event)}</p>
            {event.verified_at && <p>DNS確認　{time(event.verified_at)}</p>}
            <Diagnosis facts={event.diagnosis} />
          </details>)}
        </section>
      </div>
      <div>
        <section className="panel"><h2>再診断</h2><Diagnosis facts={app.diagnosis} />
          {app.reason && <p className="notice">{reason(app)}</p>}
          {editable(app) && <form method="post" className="actions">
            <Target app={app} />
            <button name="action" value="hold">保留</button>
            <button name="action" value="return">差し戻し</button>
            <button name="action" value="approve" className="primary">承認</button>
          </form>}
          <small>承認後も自動公開されません。</small>
        </section>
        {await advice(db, app, action, input.attempt)}
      </div>
    </div>
  </>;
}
