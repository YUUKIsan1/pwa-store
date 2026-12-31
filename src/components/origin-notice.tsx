"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function OriginNotice({ previous, current }: { previous: string; current: string }) {
  const show = useSyncExternalStore(subscribe, () => location.origin === previous, () => false);
  if (!show) return null;
  return (
    <aside aria-label="ストアの移転案内" className="bg-mist">
      <div className="wrap py-3 text-sm leading-6">
        PWA Store は移転しました。保存したアプリと集計設定はこのサイトに残ります。
        新サイトではアプリの保存とホーム画面への追加をやり直してください。
        集計の停止・削除はこのサイトの
        <a className="font-bold text-brand underline" href="/policy#participation">集計設定</a>から行えます。
        <a className="ml-2 inline-block font-bold text-brand underline" href={current + "/"} rel="noreferrer">
          新しいストアを開く
        </a>
      </div>
    </aside>
  );
}
