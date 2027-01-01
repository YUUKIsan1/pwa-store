import { apps } from "../../src/data/apps";
import { lastCheck } from "../../src/lib/directory";
import { rate } from "../../src/lib/catalog-stats";
import { entryLabels, periodLabel, type Entry } from "../../src/lib/metrics";
import { listingHistory, listingStates, pauseReasons, prepareListing, restoreReasons, type ListingEvent } from "../listings";
import { Back, Refusal, time, versionOf, type Confirm, type Context, type Input } from "./shared";

const reasons = {
  destination: "転送先・提供元", availability: "利用不能", safety: "安全性", verification: "要確認",
  resolved: "問題の解消", cleared: "懸念の解消",
};

function Events({ entries }: { entries: ListingEvent[] }) {
  return entries.map((entry) => <div className="event" key={entry.version}>
    <strong>版 {entry.version}　{entry.paused ? "停止" : "停止解除"} ・ {reasons[entry.reason]}</strong>
    <small>{time(entry.at)}　{entry.actor}</small><small>{entry.url}</small>
    {entry.checked_at && <p>再診断 {entry.score}点　{time(entry.checked_at)}</p>}
  </div>);
}

async function trends(db: Context["db"]) {
  const [schema] = await db`select to_regnamespace('metrics') is not null as installed`;
  if (!schema.installed) return null;
  const [discovery] = await db`select to_regclass('metrics.entry_summary') is not null as installed`;
  const rows = await db`
    select start_day - date '1970-01-01' as day, browsers, returning_browsers, savers,
      returning_savers, searches, empty_searches, views, clicked, saved, source
    from (
      select *, 'home' as source from metrics.summary
      ${discovery.installed ? db`union all select * from metrics.entry_summary` : db``}
    ) reports order by day,source`.catch(() => null);
  if (!rows) return null; // Optional migration. A missing report cannot block a suspension.
  return <details className="panel">
    <summary>利用状況の比較（28日ごと）</summary>
    <p>参加ブラウザが30以上の確定期間を表示します。再訪は同じ期間の別の日、保存後の再訪は初回保存の翌日以降の利用です。</p>
    {discovery.installed && <p>新着・用途別特集・カテゴリは追加同意のある参加者だけが対象です。再訪は同じ種類の入口への再訪です。入口間で参加者が重複するため合算できません。</p>}
    {!rows.length && <p>基準にできる実測値はまだありません。</p>}
    {rows.map(row => <div className="event" key={row.day + row.source}>
      <strong>{row === rows.find(item => item.source === row.source) && "比較基準　"}{periodLabel(row.day)}
        {"　"}{row.source === "home" ? "トップ（一覧は「すべて」）" : entryLabels[row.source as Entry]}</strong>
      <div>検索0件率　{rate(row.empty_searches, row.searches)}</div>
      <div>一覧の「試す」クリック率　{rate(row.clicked, row.views)}</div>
      <div>一覧の保存率　{rate(row.saved, row.views)}</div>
      <div>再訪率　{rate(row.returning_browsers, row.browsers)}</div>
      <div>保存後の再訪率　{rate(row.returning_savers, row.savers)}</div>
    </div>)}
  </details>;
}

export async function listings({ db, diagnose }: Context, input: Input, confirm: Confirm) {
  const { action, id } = input;
  if (action === "list") {
    const lookup = await listingStates(db);
    const checks = await db`select slug, url, problem, reports, failures, since, last_success, observed_at from listing.health`;
    const bySlug = new Map(checks.map(item => [item.slug, item]));
    const rows = apps.map(app => {
      const record = bySlug.get(app.slug);
      const check = record?.url === app.url ? record : undefined;
      const priority = check?.reports > 0 || check?.problem === "診断先の不一致";
      return { app, state: lookup(app), check, priority };
    });
    const paused = rows.filter(row => row.state.paused).length;
    const attention = rows.filter(row => row.priority || row.check?.problem);
    const missing = rows.filter(row => !row.check || row.check.reports == null);
    return <>
      <span className="eyebrow">掲載担当</span><h1>掲載管理 <em>{apps.length}件</em></h1>
      <section className="panel" aria-label="掲載と監視の集計">
        <h2>公開中 {rows.length - paused}件　停止中 {paused}件</h2>
        <p>要確認 {attention.length}件（うち優先 {attention.filter(row => row.priority).length}件）　
          診断失敗 {rows.filter(row => row.check?.problem).length}件　監視情報不足 {missing.length}件</p>
        <small>停止中を含む直近の監視記録です。診断失敗と重大通報の重複は要確認に1件と数えます。
          診断または通報が未取得のアプリは、監視情報不足にも数えます。</small>
      </section>
      {await trends(db)}
      <section className="panel rows">
        {rows.map(({ app, state, check, priority }) => {
          return <form className="row" key={app.slug} method="post">
            <input type="hidden" name="id" value={app.slug} />
            <div><strong>{app.name}</strong><small>{app.url}</small>
              <small>版 {state.version}　{state.reason && reasons[state.reason]}</small>
              {state.notice && <small>{state.notice}</small>}</div>
            <div>{priority && <b>優先確認　</b>}{check?.problem ?? (check ? "診断成功" : "診断未取得")}
              <small>重大通報 {check?.reports ?? "未取得"}　連続失敗 {check?.failures ?? 0}回</small>
              {check?.since && <small>発生　{time(check.since)}</small>}
              <small>監視日時　{time(check?.observed_at)}</small>
              <small>最終成功　{time(check?.last_success)}</small>
            </div>
            <span className={state.paused ? "tag held" : "tag approved"}>{state.paused ? "停止中" : "掲載中"}</span>
            <button name="action" value="history" aria-label={app.name + "の管理"}>管理 →</button>
          </form>;
        })}
      </section>
    </>;
  }
  if (!["history", "pause", "restore"].includes(action)) throw new Refusal(403);
  const app = apps.find((item) => item.slug === id);
  if (!app) throw new Refusal(404);
  if (action === "pause" || action === "restore") {
    const version = versionOf(input.version);
    const prepared = await prepareListing(db, app, version, action, input.reason, diagnose, time);
    if (typeof prepared === "string") throw new Refusal(409, prepared);
    return confirm({
      title: (action === "pause" ? "掲載停止" : "復旧") + "の確認",
      message: <>
        <strong>版 {version}　{reasons[input.reason as keyof typeof reasons]}</strong>
        <p className="notice">{prepared.prompt}</p>
      </>,
      commit: prepared.commit,
    });
  }
  const { state, history, sources } = await listingHistory(db, app);
  const { paused, direct, version, notice } = state;
  const choices = direct ? restoreReasons : pauseReasons;
  return <>
    <Back /><h1>{app.name}</h1><p>{app.url}</p>
    <div className="grid">
      <section className="panel">
        <h2>掲載状態　<span className={paused ? "tag held" : "tag approved"}>{paused ? "停止中" : "掲載中"}</span></h2>
        <p>版 {version}　・　公開記録 {lastCheck(app).score}点</p>
        {notice && <p className="notice">{notice}下の「停止元の判断履歴」を確認してください。</p>}
        {direct && <p>再診断の結果を確認してから、この掲載IDの停止を解除できます。</p>}
        {!paused && <p>停止すると一覧・起動・バッジが無効になります。</p>}
        {(!paused || direct) && <form method="post" className="actions">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} />
          <select name="reason" aria-label="判断理由" required defaultValue="">
            <option value="" disabled>理由を選択</option>
            {choices.map((key) => <option value={key} key={key}>{reasons[key]}</option>)}
          </select>
          <button className={direct ? "primary" : "danger"} name="action" value={direct ? "restore" : "pause"}>
            {direct ? "再診断して復旧を確認" : "掲載停止を確認"}
          </button>
        </form>}
      </section>
      <section className="panel"><h2>判断履歴</h2>
        {!history.length && <p>この掲載IDに停止・復旧の記録はありません。</p>}
        <Events entries={history} />
      </section>
    </div>
    {Array.from(sources, ([slug, entries]) =>
      <section key={slug} className="panel" aria-labelledby={"source-" + slug}>
        <h2 id={"source-" + slug}>停止元の判断履歴　{slug}</h2>
        <small>閲覧のみ。同じURLに対する判断を表示しています。</small>
        <Events entries={entries} />
      </section>)}
  </>;
}
