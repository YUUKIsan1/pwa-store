"use client";

import { useState } from "react";
import { Compass, Globe, Share, EllipsisVertical, SquarePlus, Check } from "lucide-react";

const guides = [
  {
    label: "iOS Safari",
    steps: [
      [Compass, "Safariでアプリのサイトを開きます。"],
      [Share, "共有ボタンをタップします。見当たらない場合はページメニューを開きます。"],
      [SquarePlus, "「ホーム画面に追加」を選びます。"],
      [Check, "「Webアプリとして開く」があればオンにして、「追加」をタップします。"],
    ],
  },
  {
    label: "Android Chrome",
    steps: [
      [Globe, "Chromeでアプリのサイトを開きます。"],
      [EllipsisVertical, "右上のメニューをタップします。"],
      [SquarePlus, "「ホーム画面に追加」または「インストールしてショートカットを作成」を選びます。"],
      [Check, "「インストール」または「追加」をタップして画面の案内に従います。"],
    ],
  },
] as const;

export function Guide() {
  const [index, select] = useState(0);
  return (
    <section className="surface p-5 sm:p-6">
      <h2 className="text-lg font-bold">ホーム画面に追加</h2>
      <p className="mt-1 text-xs leading-5 text-muted">一般的な手順です。表示は端末やサイトにより異なります。</p>
      <div role="tablist" aria-label="端末とブラウザ" className="my-5 flex rounded-xl bg-mist p-1">
        {guides.map(({ label }, i) => (
          <button
            key={label}
            role="tab"
            id={`tab-${i}`}
            aria-controls="steps"
            aria-selected={index === i}
            tabIndex={index === i ? 0 : -1}
            onClick={() => select(i)}
            onKeyDown={(event) => {
              if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - i;
              select(next);
              document.getElementById(`tab-${next}`)?.focus();
            }}
            className="min-h-11 flex-1 rounded-lg text-[13px] font-bold text-muted aria-selected:bg-paper aria-selected:text-brand aria-selected:shadow-sm"
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="steps" aria-labelledby={`tab-${index}`} tabIndex={0}>
        <ol className="space-y-5">
          {guides[index].steps.map(([Icon, text], n) => (
            <li key={n} className="flex items-start gap-3 text-sm leading-6">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-wash text-brand">
                <Icon size={20} />
              </span>
              <span>
                <b className="mr-2 text-brand">{n + 1}.</b>
                {text}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
