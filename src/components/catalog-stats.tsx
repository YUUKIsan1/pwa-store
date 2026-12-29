"use client";

import { useState, useSyncExternalStore } from "react";
import { emptyStats, parseStats, rate, statsKey, todayJst } from "@/lib/catalog-stats";

const changed = "pwa-store:stats-changed";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(changed, refresh);
  };
}

function read() {
  try {
    return localStorage.getItem(statsKey);
  } catch {
    return null;
  }
}

export function CatalogStats() {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const stats = parseStats(raw, todayJst());
  const [error, setError] = useState(false);

  function toggle() {
    try {
      if (raw !== null) localStorage.removeItem(statsKey);
      else localStorage.setItem(statsKey, JSON.stringify(emptyStats(todayJst())));
      setError(false);
      window.dispatchEvent(new Event(changed));
    } catch {
      setError(true);
    }
  }

  return (
    <section id="catalog-stats" className="mt-8">
      <h2 className="font-bold">このブラウザでの利用状況</h2>
      <p className="mt-2 text-sm leading-7 text-muted">
        集計は任意です。オンにすると、28日間、検索や「試す」の回数、利用日数、開始日と最終利用日をこのブラウザに保存します。
        集計に検索語やアプリ名を含めず、外部には送信しません。期間終了後は次の一覧利用時に削除します。
      </p>
      {stats && (
        <div className="mt-3 rounded-2xl bg-mist p-4 text-sm leading-7">
          <p>検索結果が0件の割合　{rate(stats.empty, stats.searches)}</p>
          <p>「試す」が押された一覧の割合　{rate(stats.clicked, stats.views)}</p>
          <p>「試す」のクリック数　{stats.clicks}回</p>
          <p>利用日数　{stats.days}日（うち再訪 {Math.max(0, stats.days - 1)}日）</p>
          <p className="mt-2 text-xs leading-5 text-muted">
            検索とクリックは「すべて」タブで集計します。インストール数は計測していません。
            利用日はトップページを利用した日を日本時間で数えます。
          </p>
        </div>
      )}
      <button type="button" className="mt-2 min-h-11 text-sm font-bold text-brand" onClick={toggle}>
        {stats ? "集計を停止して記録を削除" : raw ? "期限切れの記録を削除" : "このブラウザで集計を開始"}
      </button>
      {error && <p role="alert" className="text-sm">ブラウザの保存設定を確認してください。変更できませんでした。</p>}
    </section>
  );
}
