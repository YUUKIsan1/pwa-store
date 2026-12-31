import { apps } from "../../src/data/apps";
import { lastCheck } from "../../src/lib/directory";
import { listingConflict, listingStates, pauseReasons, prepareListing, restoreReasons } from "../listings";
import { Back, Refusal, time, versionOf, type Confirm, type Context, type Input } from "./shared";

const reasons = {
  destination: "転送先・提供元", availability: "利用不能", safety: "安全性", verification: "要確認",
  resolved: "問題の解消", cleared: "懸念の解消",
};
type Event = {
  url: string; actor: string; version: number; at: Date; reason: keyof typeof reasons;
  paused: boolean; checked_at: Date | null; score: number | null;
};

export async function listings({ db, diagnose }: Context, input: Input, confirm: Confirm) {
  const { action, id } = input;
  if (action === "list") {
    const lookup = await listingStates(db);
    const checks = await db`select slug, url, problem, reports, failures, since, last_success from listing.health`;
    return <>
      <span className="eyebrow">掲載担当</span><h1>掲載管理 <em>{apps.length}件</em></h1>
      <section className="panel rows">
        {apps.map((app) => {
          const state = lookup(app);
          const check = checks.find((item) => item.slug === app.slug && item.url === app.url);
          const priority = check?.reports > 0 || check?.problem === "診断先の不一致";
          return <form className="row" key={app.slug} method="post">
            <input type="hidden" name="id" value={app.slug} />
            <div><strong>{app.name}</strong><small>{app.url}</small>
              <small>版 {state.version}　{state.reason && reasons[state.reason]}</small>
              {state.notice && <small>{state.notice}</small>}</div>
            <div>{priority && <b>優先確認　</b>}{check?.problem ?? (check ? "診断成功" : "診断未取得")}
              <small>重大通報 {check?.reports ?? "未取得"}　連続失敗 {check?.failures ?? 0}回</small>
              {check?.since && <small>発生　{time(check.since)}</small>}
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
  const history = await db<Event[]>`
    select version, at, actor, url, paused, reason, checked_at, score
    from listing.decisions where slug = ${id} order by version desc`;
  const { paused, direct, version, notice } = (await listingStates(db))(app);
  if ((history[0]?.version ?? 0) !== version) throw new Refusal(409, listingConflict);
  const choices = direct ? restoreReasons : pauseReasons;
  return <>
    <Back /><h1>{app.name}</h1><p>{app.url}</p>
    <div className="grid">
      <section className="panel">
        <h2>掲載状態　<span className={paused ? "tag held" : "tag approved"}>{paused ? "停止中" : "掲載中"}</span></h2>
        <p>版 {version}　・　公開記録 {lastCheck(app).score}点</p>
        {notice && <p className="notice">{notice}停止元の掲載IDの判断履歴を確認してください。</p>}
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
        {!history.length && <p>停止・復旧の記録はありません。</p>}
        {history.map((entry) => <div className="event" key={entry.version}>
          <strong>版 {entry.version}　{entry.paused ? "停止" : "停止解除"} ・ {reasons[entry.reason]}</strong>
          <small>{time(entry.at)}　{entry.actor}</small><small>{entry.url}</small>
          {entry.checked_at && <p>再診断 {entry.score}点　{time(entry.checked_at)}</p>}
        </div>)}
      </section>
    </div>
  </>;
}
