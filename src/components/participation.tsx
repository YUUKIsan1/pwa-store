"use client";

import { useState, useSyncExternalStore } from "react";
import { isCode } from "@/lib/application";
import { participationKey, periodLabel, periodStart, type Entry, type Message, type Sample } from "@/lib/metrics";

const changed = "pwa-store:participation-changed";
type Participation = { start: number; key: string; stopped: boolean; discovery: boolean; discoveryScope?: string };

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(changed, notify);
  };
}

function raw() {
  try {
    return localStorage.getItem(participationKey);
  } catch {
    return null;
  }
}

function parse(value: string | null): Participation | null {
  if (!value || value.length > 256) return null;
  try {
    const data = JSON.parse(value);
    if (isCode(data?.key) && data.start === periodStart() && typeof data.stopped === "boolean") {
      return { start: data.start, key: data.key, stopped: data.stopped, discovery: data.discovery === true,
        discoveryScope: isCode(data.discoveryScope) ? data.discoveryScope : undefined };
    }
  } catch {
    // Corrupt storage never signals consent.
  }
  return null;
}

function write(value: Participation | null) {
  if (value) localStorage.setItem(participationKey, JSON.stringify(value));
  else localStorage.removeItem(participationKey);
  window.dispatchEvent(new Event(changed));
}

function post(message: Message) {
  return fetch("/api/metrics", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message),
    credentials: "omit", referrerPolicy: "origin", cache: "no-store", redirect: "error", keepalive: true,
  });
}

export function share(build: (key: string, discoveryScope?: string) => Sample | null, entry?: Entry) {
  const value = raw();
  if (!value) return;
  const state = parse(value);
  if (!state) {
    try { write(null); } catch { /* Storage may be read-only. */ }
    return;
  }
  if (!state.stopped && (!entry || state.discovery) && typeof crypto.randomUUID === "function") {
    const sample = build(state.key, state.discoveryScope);
    if (!sample) return;
    // No queue, retry or backfill. Losing a sample must not interrupt a launch.
    void post({ ...sample, key: state.key, entry }).catch(() => {});
  }
}

export function Participation({ enabled, start, discoveryEnabled }: { enabled: boolean; start: number; discoveryEnabled: boolean }) {
  const value = useSyncExternalStore(subscribe, raw, () => null);
  const state = parse(value);
  const [pending, setPending] = useState(false);
  const [discovery, setDiscovery] = useState(false);
  const [notice, setNotice] = useState("");

  async function toggle() {
    if (pending) return;
    setPending(true);
    setNotice("");
    try {
      if (state) {
        // Stop locally before requesting removal. Preserve only what a failed removal needs.
        write({ ...state, stopped: true });
        if (!(await post({ type: "delete", key: state.key })).ok) throw new Error();
        if (parse(raw())?.key === state.key) write(null);
        setNotice("送信を停止し、今回の参加記録を削除しました。");
      } else if (value) {
        write(null);
      } else if (enabled) {
        const response = await post({ type: "join", start });
        if (!response.ok) throw new Error();
        const { key } = await response.json();
        if (!isCode(key)) throw new Error();
        try {
          if (start !== periodStart() || raw() !== null) throw new Error();
          const optedIn = discoveryEnabled && discovery;
          // This local marker distinguishes re-enrolment without putting the participation key in history.
          write({ start, key, stopped: false, discovery: optedIn,
            discoveryScope: optedIn ? crypto.randomUUID() : undefined });
          setDiscovery(false);
        } catch {
          void post({ type: "delete", key }).catch(() => {});
          throw new Error();
        }
        setNotice("これからの操作だけを集計します。");
      }
    } catch {
      setNotice(state ? "削除が完了していません。ブラウザの保存設定や接続を確認して再試行してください。" :
        "参加を開始できませんでした。ページを更新してから再度お試しください。");
    } finally {
      setPending(false);
    }
  }

  return (
    <section id="participation" className="mt-8 rounded-2xl border border-line p-5 sm:p-7">
      <h2 className="text-lg font-bold">ストア全体の集計に協力する</h2>
      <p className="mt-2 text-sm leading-7">
        探しやすさの改善と人気ランキングのための任意の集計です。初期設定はオフです。
        上の端末内集計とは別に、同意後の操作だけをPWA Storeに送信します。
      </p>
      <p className="my-3 text-sm font-semibold">今回の期間　{periodLabel(start)}（日本時間）</p>
      <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
        <li>トップの利用日と、「すべて」での一覧表示、検索の有無と結果0件、保存追加と「試す」の対象アプリを送ります。保存先のアプリ名は記録に残しません。検索語、連絡先、過去の保存一覧は送りません。</li>
        <li>重複防止と削除のため、今回だけのランダムな参加キーをこのブラウザに保存し、一覧ごとの乱数とともに送信します。サーバーでは参加キーをハッシュ化します。</li>
        <li>ここで停止すると送信を止め、期間内の参加記録を削除できます。ブラウザのデータを先に消すと個別削除ができません。</li>
        <li>28日ごとの区切りで自動終了します。端末のキーは次の一覧利用時、サーバーの個別記録は終了後の定期処理で削除します。確定した集計値は13期間保存し、個別の取り消しはできません。</li>
      </ul>
      <details className="mt-4 text-sm leading-7">
        <summary className="font-semibold text-brand">指標と人気ランキングの決め方</summary>
        <p className="mt-2">「すべて」で0.8秒表示するか、先に「試す」や保存をした一覧を数えます。検索0件率は検索した一覧のうち結果が0件だった割合です。クリック率と保存率は、結果がある一覧のうち「試す」または新しい保存があった割合です。各操作は一覧ごとに1回まで数えます。</p>
        <p className="mt-2">再訪率は利用したブラウザのうち、期間内に別の日にも利用した割合です。保存後の再訪は保存したブラウザのうち、保存の翌日以降にも利用した割合です。</p>
        <p className="mt-2">前の28日間に30ブラウザ以上の利用があり、3日以上にわたって10ブラウザ以上が「試す」を押した掲載中のアプリが3件以上あるとき、ブラウザ数の多い順に上位3位まで表示します。同数は同順位です。実際の起動やインストールは計測しません。</p>
      </details>
      {(discoveryEnabled || state?.discovery) && <div className="mt-4 rounded-xl bg-mist px-4 py-3 text-sm leading-6">
        {!value ? <label className="flex min-h-11 items-center gap-2 font-semibold">
          <input type="checkbox" className="size-5" checked={discovery} disabled={pending}
            onChange={event => setDiscovery(event.target.checked)} />
          入口別の集計にも協力する（任意）
        </label> : <strong>入口別の集計{state?.discovery && !state.stopped && discoveryEnabled ? "にも参加中" : "はオフです"}</strong>}
        <p>新着・用途別特集・カテゴリでの利用日と、上記と同じ一覧の操作を入口の種類別に集計します。特集名、カテゴリ名、検索語は送りません。人気ランキングには含めません。期間と削除方法は全体集計と共通です。参加中に設定を変えるには全体集計を停止・削除してから再参加してください。</p>
        <p>戻る操作で同じ一覧を二重に数えないよう、タブの履歴に一覧ID・入口・結果区分・利用日・絞り込み・並び順と再参加を区別する乱数を残します。絞り込み・並び順とこの乱数は端末外に送りません。</p>
      </div>}
      {!enabled && <p className="mt-4 text-sm text-muted">現在、全体集計を休止しています。</p>}
      {(enabled || value) &&
        <button type="button" disabled={pending} className="mt-4 min-h-11 font-bold text-brand" onClick={toggle}>
          {state?.stopped ? "停止済みの記録の削除を再試行" : state ? "全体集計を停止して記録を削除" :
            value ? "期限切れの参加キーを削除" : "同意して今回の全体集計に参加"}
        </button>}
      {notice && <p role="status" className="mt-2 text-sm">{notice}</p>}
    </section>
  );
}
