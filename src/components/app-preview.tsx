"use client";

import Image from "next/image";
import { useState } from "react";
import { ArrowUpRight, Expand, MousePointerClick } from "lucide-react";
import type { App } from "@/data/apps";
import type { Screen } from "@/data/app-details";

type Props = Pick<App, "name" | "slug" | "gettingStarted"> & {
  screen?: Screen;
  guarded: boolean;
  nextStep: string;
};

export function AppPreview({ screen, name, slug, gettingStarted, nextStep, guarded }: Props) {
  const [failed, setFailed] = useState(false);
  const src = `/screens/${slug}.jpg`;

  const showScreen = screen && !failed;
  const steps = (
    <ol className={`flex text-sm leading-6 ${showScreen ? "flex-wrap gap-x-4 gap-y-2" : "flex-col gap-4"}`}>
      {[gettingStarted, nextStep].map((step, i) => (
        <li key={i} className="flex items-start gap-2">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-wash text-xs font-bold text-brand">{i + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  );

  if (!showScreen) {
    return (
      <section className="flex aspect-video w-full flex-col justify-center gap-5 rounded-3xl bg-mist p-6 sm:px-10">
        <MousePointerClick size={32} className="text-brand" aria-hidden />
        <h2 className="text-xl font-bold">{name}の使い始め方</h2>
        {steps}
      </section>
    );
  }

  return (
    <figure>
      <a
        href={src} target="_blank" rel="noopener noreferrer" aria-label={`${name}の画面を拡大（新しいタブ）`}
        className="group relative block overflow-hidden rounded-2xl bg-mist ring-1 ring-line sm:rounded-3xl"
      >
        <Image
          src={src} width={1280} height={720} alt={screen.alt} preload unoptimized
          onError={() => setFailed(true)}
          className="aspect-video h-auto w-full object-contain"
        />
        <span className="absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-slate-950/65 text-white transition group-hover:bg-slate-950">
          <Expand size={18} aria-hidden />
        </span>
      </a>
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted">
        <span>{screen.demo ? "公式デモ" : "利用画面"} · {name}</span>
        <a
          href={guarded ? `/open/${slug}?source=screen` : screen.source}
          target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 hover:text-brand hover:underline"
        >
          画面の出典 <ArrowUpRight aria-hidden size={14} />
        </a>
      </figcaption>
      <div className="mt-2">
        <h2 className="mb-2 text-sm font-bold">使い始め方</h2>
        {steps}
      </div>
    </figure>
  );
}
