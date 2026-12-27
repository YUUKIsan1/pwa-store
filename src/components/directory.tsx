"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, LayoutGrid, Search, SearchX } from "lucide-react";
import { apps, categories, type App } from "@/data/apps";
import { checkedDate, lastCheck } from "@/lib/directory";

function Card({ app }: { app: App }) {
  const { score, rank, checkedAt } = lastCheck(app);
  return (
    <Link
      href={`/apps/${app.slug}`}
      className="surface group flex flex-col p-5 transition hover:-translate-y-1 hover:border-blue-300 hover:shadow-[0_10px_26px_#1d4ed813] lg:p-6"
    >
      <div className="flex items-start justify-between">
        <Image
          src={`/apps/${app.slug}.png`}
          alt=""
          width={64}
          height={64}
          unoptimized
          className="size-[60px] rounded-[15px] ring-1 ring-black/5 lg:size-16"
        />
        <div
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-bold ${rank === "A" ? "bg-emerald-50 text-emerald-800" : "bg-blue-50 text-blue-800"}`}
        >
          <BadgeCheck size={17} />
          <span>{score}点</span>
          <span className="ml-1 border-l border-current/20 pl-2 text-[13px]">
            <span className="sr-only">ランク</span>
            {rank}
          </span>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <h3 className="text-[22px] leading-8 font-bold tracking-tight">{app.name}</h3>
        <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-muted">
          {app.category}
        </span>
      </div>
      <p className="mt-2 mb-5 flex-1 text-sm leading-6 text-muted">{app.description}</p>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line pt-4 text-xs text-muted">
        <span>確認日 {checkedDate(checkedAt)}</span>
        <span className="flex items-center gap-1.5 text-[13px] font-bold text-brand">
          詳細を見る
          <ArrowRight size={16} className="transition group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
}

export function Directory() {
  const [category, setCategory] = useState("すべて");
  const [term, setTerm] = useState("");
  const query = term.trim().normalize("NFKC").toLowerCase();
  const results = apps.filter(
    (app) =>
      (category === "すべて" || category === app.category) &&
      [app.name, app.description, app.category, app.url]
        .join(" ")
        .normalize("NFKC")
        .toLowerCase()
        .includes(query),
  );
  return (
    <section id="directory" aria-labelledby="directory-heading" className="pt-9 md:pt-14">
      <div className="flex items-center gap-2.5">
        <LayoutGrid className="size-6 text-brand md:size-7" strokeWidth={2.3} />
        <h2
          id="directory-heading"
          className="text-[clamp(18px,5.4vw,27px)] leading-snug font-bold tracking-[-.035em]"
        >
          検証済み PWA ディレクトリ
        </h2>
      </div>
      <div className="my-5 flex flex-col-reverse gap-3 lg:my-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-x-1.5 gap-y-1 sm:gap-x-2" role="group" aria-label="カテゴリ">
          {["すべて", ...categories].map((label) => (
            <button
              key={label}
              aria-pressed={category === label}
              onClick={() => setCategory(label)}
              className="min-h-11 rounded-full border border-line px-[9px] text-xs font-semibold text-muted transition hover:bg-blue-50 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white sm:px-5 sm:text-sm"
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-300 px-3.5 focus-within:border-brand focus-within:ring-3 focus-within:ring-blue-100 lg:w-72">
          <Search size={19} className="text-slate-500" />
          <input
            type="search"
            aria-label="アプリを検索"
            placeholder="キーワードで検索"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="min-w-0 flex-1 text-base outline-none placeholder:text-sm focus-visible:outline-none"
          />
        </label>
      </div>
      <span role="status" className="sr-only">
        {results.length}件のアプリ
      </span>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {results.map((app) => (
          <Card key={app.slug} app={app} />
        ))}
      </div>
      {!results.length && (
        <div className="surface p-9 text-center">
          <SearchX className="mx-auto mb-3 text-muted" size={32} />
          <p className="font-medium">条件に合うアプリがありません。</p>
          <button
            onClick={() => {
              setCategory("すべて");
              setTerm("");
            }}
            className="mt-2 min-h-11 text-sm font-bold text-brand"
          >
            検索条件をクリア
          </button>
        </div>
      )}
    </section>
  );
}
