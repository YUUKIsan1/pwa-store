"use client";

import { useState } from "react";
import Image from "next/image";
import { Link2, LoaderCircle, ScanLine } from "lucide-react";
import { apps, type App } from "@/data/apps";
import { useCheck } from "./use-check";
import { Result } from "./result";

const sampleSlugs = ["renote", "squoosh", "excalidraw", "bentopdf"] as const satisfies readonly App["slug"][];
const samples = apps.filter((app) => sampleSlugs.some((slug) => slug === app.slug));

export function Checker() {
  const [url, setUrl] = useState("");
  const { report, pending, error, check, reset } = useCheck();
  return (
    <>
      <section className="hero">
        <div className="wrap relative pt-3 pb-7 md:py-16 lg:py-[78px]">
          <Image
            src="/shield.svg"
            width={540}
            height={396}
            alt=""
            className="hero-art pointer-events-none"
            unoptimized
            preload
          />
          <div className="relative text-center md:w-[59%] md:text-left">
            <h1 className="text-[clamp(25px,8.2vw,41px)] leading-tight font-extrabold tracking-[-.045em] md:text-[clamp(32px,4vw,54px)]">
              <span className="text-brand">PWA</span> 安全チェッカー
            </h1>
            <p className="mx-auto mt-3 max-w-[28em] text-balance text-sm leading-7 font-medium text-[#425575] sm:text-base md:mx-0 md:mt-4 md:max-w-none md:text-[clamp(14px,1.28vw,17px)]">
              <span className="inline-block">Webアプリの安全性とPWA対応状況を、</span>
              <span className="inline-block">17項目で自動診断します。</span>
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                check(url);
              }}
              className="url-box mt-5 flex flex-col gap-1.5 rounded-2xl border border-blue-100 bg-white p-2 focus-within:border-blue-400 sm:flex-row md:mt-8"
            >
              <label className="flex min-h-[46px] min-w-0 flex-1 items-center gap-3 px-3">
                <Link2 size={21} className="text-slate-500" />
                <input
                  type="url"
                  aria-label="診断するURL"
                  className="min-w-0 flex-1 text-base outline-none focus-visible:outline-none"
                  required
                  disabled={pending}
                  autoComplete="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="https://example.com"
                  maxLength={2048}
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    reset();
                  }}
                />
              </label>
              <button type="submit" className="primary sm:min-h-[52px] sm:px-6" disabled={pending}>
                {pending ? <LoaderCircle size={21} className="animate-spin" /> : <ScanLine size={21} />}
                {pending ? "診断中…" : "チェックする"}
              </button>
            </form>
            {error && (
              <p role="alert" className="mt-3 text-left text-sm font-semibold text-red-800">
                {error}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 text-[13px] md:justify-start md:gap-x-4">
              <span className="text-muted">サンプルで試す</span>
              {samples.map((app) => (
                <button
                  key={app.slug}
                  type="button"
                  className="min-h-11 font-semibold text-brand underline-offset-4 hover:underline"
                  disabled={pending}
                  onClick={() => {
                    setUrl(app.url);
                    check(app.url);
                  }}
                >
                  {app.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <div role="status" className="sr-only">
        {pending
          ? "診断中です"
          : report
            ? `診断が完了しました。${report.score}点、ランク${report.rank}です。`
            : ""}
      </div>
      {report && (
        <div className="wrap pt-7">
          <Result report={report} applyFor={url} />
        </div>
      )}
    </>
  );
}
