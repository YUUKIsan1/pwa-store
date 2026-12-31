"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowUpRight, MonitorSmartphone } from "lucide-react";
import { suggestGuide, type DesktopBrowser, type GuideChoice } from "@/lib/install-guide";
import { useGuideStats } from "./use-guide-stats";

const tabs = [
  { id: "iphone", label: "iPhone", browser: "Safari" },
  { id: "android", label: "Android", browser: "Chrome" },
  { id: "pc", label: "PC", browser: "パソコン" },
  { id: "other", label: "その他", browser: "通常起動" },
] as const;

const instructions = {
  iphone: [
    "Safariで開き、ページメニューから「共有」を選びます。共有ボタンがあれば直接タップします。",
    "「ホーム画面に追加」を選びます。見当たらない場合は「アクションを編集」を確認します。",
    "「ウェブアプリとして開く」があればオンにし、名前を確認して「追加」をタップします。",
  ],
  android: [
    "Chromeで開き、右上のメニュー（縦の3点）をタップします。",
    "「ホーム画面に追加」または「インストールしてショートカットを作成」を選びます。",
    "「インストール」があれば案内に従います。ショートカットの作成だけの場合は、サイトへのリンクが追加されます。",
  ],
  chrome: [
    "Chromeで開き、アドレスバーのインストールアイコンを探します。",
    "アイコンを選ぶか、右上のメニューから「キャスト、保存、共有」→「ページをアプリとしてインストール」を選びます。",
    "名前と提供元を確認し、画面の案内に従います。",
  ],
  edge: [
    "Edgeで開き、アドレスバーにアプリのインストールアイコンがあるか確認します。",
    "表示されていればアイコンを選び、名前と提供元を確認して「インストール」を押します。",
  ],
  safari: [
    "MacのSafariで開き、「ファイル」または共有ボタンから「Dockに追加」を選びます。",
    "名前とアドレスを確認して「追加」を押します。macOS Sonoma 14以降の手順です。",
  ],
  other: [
    "下のリンクからサイトを開きます。次回も使う場合はブラウザのブックマークに保存できます。",
    "アプリ内のブラウザでは、メニューから外部ブラウザで開き、上のタブでそのブラウザの手順を選んでください。",
  ],
};

const subscribe = () => () => {};
function browserHint() {
  return suggestGuide(navigator.userAgent, navigator.maxTouchPoints,
    matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
}

type Props = { name: string; host: string; href: string };

export function Guide({ name, host, href }: Props) {
  const hint = useSyncExternalStore<GuideChoice>(subscribe, browserHint, () => "other");
  const [tab, setTab] = useState<typeof tabs[number]["id"]>();
  const [desktopChoice, setDesktopChoice] = useState<DesktopBrowser>();
  const desktopHint = hint === "chrome" || hint === "edge" || hint === "safari";
  const selected = tab ?? (desktopHint ? "pc" : hint);
  const desktopBrowser = desktopChoice ?? (desktopHint ? hint : "chrome");
  const active = selected === "pc" ? desktopBrowser : selected;
  const { panel, click } = useGuideStats(selected !== "other");

  return (
    <section id="install-guide" aria-labelledby="guide-heading" tabIndex={-1} className="surface scroll-mt-4 p-4 sm:p-6">
      <h2 id="guide-heading" className="flex items-center gap-2 text-lg font-bold">
        <MonitorSmartphone size={21} className="text-brand" aria-hidden />端末への追加方法
      </h2>
      <p className="mt-2 text-sm leading-6">
        <strong className="wrap-anywhere">{name}</strong> を開いてから、提供元のサイトで操作してください。
        このページを追加すると PWA Store が開きます。
      </p>
      <div role="tablist" aria-label="端末とブラウザ" className="my-4 flex rounded-xl bg-mist p-1">
        {tabs.map(({ id, label, browser }, i) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`guide-${id}`}
            aria-controls="guide-panel"
            aria-selected={selected === id}
            tabIndex={selected === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={event => {
              const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length,
                Home: 0, End: tabs.length - 1 }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              const target = tabs[next].id;
              setTab(target);
              document.getElementById("guide-" + target)?.focus();
            }}
            className="min-h-12 flex-1 rounded-lg text-xs font-bold text-muted aria-selected:bg-paper aria-selected:text-brand aria-selected:shadow-sm sm:text-sm"
          >
            {label} <span className="block text-[11px] font-medium">{browser}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" ref={panel} id="guide-panel" aria-labelledby={`guide-${selected}`} tabIndex={0}>
        {selected === "pc" && (
          <label className="mb-4 flex items-center gap-3 text-sm font-semibold">
            ブラウザ
            <select className="field flex-1" value={desktopBrowser} onChange={event => setDesktopChoice(event.target.value as DesktopBrowser)}>
              <option value="chrome">Chrome</option>
              <option value="edge">Edge</option>
              <option value="safari">Safari（Mac）</option>
            </select>
          </label>
        )}
        <ol className="space-y-3">
          {instructions[active].map((text, i) => (
            <li key={text} className="flex items-start gap-3 text-sm leading-6">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-wash text-xs font-bold text-brand">
                {i + 1}
              </span>
              {text}
            </li>
          ))}
        </ol>
        {selected !== "other" && (
          <p className="mt-4 text-xs leading-5 text-muted">
            追加できるかはサイトと端末によります。項目がない場合はブラウザでそのまま使えます。
          </p>
        )}
      </div>
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={click}
        onAuxClick={event => { if (event.button === 1) click(); }}
        className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-wash px-3 text-sm font-bold text-brand hover:bg-brand/15">
        <span className="wrap-anywhere">{name}を開く</span><ArrowUpRight size={17} aria-hidden />
      </a>
      <p className="mt-2 text-center text-xs wrap-anywhere text-muted">{host} を新しいタブで開きます</p>
    </section>
  );
}
