"use client";

import { useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { ArrowRight, ArrowLeft, CheckCircle2, ChevronDown, LoaderCircle, ScanLine } from "lucide-react";
import { apps } from "@/data/apps";
import { listingError, options, parseApplication, type Application } from "@/lib/application";
import { matchesReport, publicUrl, reportTarget, urlLimit } from "@/lib/submission";
import { useCheck } from "./use-check";
import { Lookup, ReceiptView, useIntake } from "./submission-status";
import { Result } from "./result";

const empty: Application = { kind: "recommend", url: "", name: "", category: "", description: "", email: "" };
const privacy = "メールは審査に関する問い合わせにのみ使用します。申請内容・連絡先・審査履歴は受付から30日後の定期処理で削除します。";

function subscribe(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

function fromChecker() {
  const url = new URLSearchParams(window.location.hash.slice(1)).get("url");
  return url && reportTarget(url) || "";
}

export function SubmitForm({ paused }: { paused: boolean }) {
  const initial = useSyncExternalStore(subscribe, fromChecker, () => "");
  const [lookup, setLookup] = useState(false);
  const [draft, setDraft] = useState<Application>();
  const fields = draft ?? { ...empty, url: initial };
  const { report, pending, error, check, reset } = useCheck();
  const { result, failure, sending, send, clear } = useIntake();
  const [code, setCode] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(() => new Map<string, string>());
  const [invalid, setInvalid] = useState("");
  const start = useRef<HTMLDivElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const url = publicUrl(fields.url);
  const valid = url && reportTarget(url);
  const conflict = valid && listingError(fields.kind, valid);
  const confirm = !!report && !!valid && matchesReport(valid, report);
  // Only match the normalized application from parseApplication, as the API does.
  const retryCode = confirm ? unconfirmed.get(JSON.stringify(fields)) : undefined;
  const displayedCode = result || failure?.kind === "unknown" ? code : undefined;
  const previousCodes = [...unconfirmed.values()].filter(saved => saved !== displayedCode);
  const change = fields.kind === "change";

  function showStep() {
    requestAnimationFrame(() => {
      start.current?.focus({ preventScroll: true });
      start.current?.scrollIntoView({ block: "start" });
    });
  }

  function edit(patch: Partial<Application>) {
    if (failure?.kind === "unknown" && code) {
      setUnconfirmed(previous => new Map(previous).set(JSON.stringify(fields), code));
    }
    reset();
    clear();
    setInvalid("");
    setCode("");
    setDraft({ ...fields, ...patch });
  }

  async function submit() {
    const token = code || retryCode || crypto.randomUUID();
    setCode(token);
    const outcome = await send(token, fields);
    if (outcome === "success") showStep();
    if (outcome === "conflict") {
      setCode("");
      // Only an exact retry can resolve an earlier lost response for this code.
      if (token === retryCode) {
        setUnconfirmed(previous => {
          const next = new Map(previous);
          next.delete(JSON.stringify(fields));
          return next;
        });
      }
    }
  }

  function bind(key: keyof Application) {
    return {
      value: fields[key],
      name: key,
      required: key !== "email",
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        edit({ [key]: event.target.value });
      },
    };
  }

  return (
    <div className="min-w-0 scroll-mt-4" ref={start} tabIndex={-1}>
      <div className="mb-5 flex rounded-2xl bg-mist p-1 text-sm font-bold">
        {["掲載を申請", "受付状況を確認"].map((label, i) => (
          <button key={label} type="button" className="min-h-11 flex-1 rounded-xl text-muted aria-pressed:bg-white aria-pressed:text-brand aria-pressed:shadow-sm"
            disabled={pending || sending || (paused && i === 1)} aria-pressed={lookup === Boolean(i)} onClick={() => setLookup(Boolean(i))}>
            {label}
          </button>
        ))}
      </div>
      {!lookup && previousCodes.length > 0 && (
        <div className="mb-5 space-y-2 rounded-xl bg-mist p-4 text-sm leading-6">
          <p>通信が途切れた申請の受付コードです。「受付状況を確認」で照会できます。ページを離れる前に保存してください。</p>
          {previousCodes.map(saved => <code key={saved} className="block wrap-anywhere select-all">{saved}</code>)}
        </div>
      )}
      {lookup ? <Lookup initialCode={displayedCode ?? retryCode ?? previousCodes.at(-1)} /> : result ? (
        <div className="surface p-5 sm:p-7">
          <ReceiptView result={result} code={code} />
          <button type="button" className="mt-5 min-h-11 text-sm font-bold text-brand" onClick={() => { setUnconfirmed(new Map()); edit(empty); showStep(); }}>
            別のアプリを申請する <ArrowRight className="inline" size={16} aria-hidden />
          </button>
        </div>
      ) : confirm ? (
        <section className="surface space-y-5 p-5 text-sm leading-6 sm:p-7" aria-label="提出前の確認">
          <h2 className="flex items-center gap-2 text-lg font-bold"><CheckCircle2 className="text-brand" size={22} />申請内容の確認</h2>
          {!sending && !failure && !retryCode && (
            <p role="status">申請はまだ送信されていません。送信するとサーバーで再診断し、運営の確認待ちまたは保留になります。</p>
          )}
          <dl className="divide-y divide-line border-y border-line">
            {[
              ["申請の種類", change ? "掲載情報の変更" : "新しいアプリの推薦"],
              ["アプリのURL", fields.url], ["アプリ名", fields.name], ["カテゴリ", fields.category],
              ["紹介文", fields.description], ["連絡先（非公開）", fields.email || "なし"],
            ].map(([label, value]) => (
              <div key={label} className="grid gap-1 py-2.5 sm:grid-cols-[140px_1fr]">
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold wrap-anywhere whitespace-pre-wrap">{value}</dd>
              </div>
            ))}
          </dl>
          <details className="group">
            <summary className="flex min-h-11 items-center justify-between gap-2 font-bold text-brand">
              診断結果を確認（{report.score} / 100点）<ChevronDown className="group-open:rotate-180" size={18} />
            </summary>
            <Result report={report} compact />
          </details>
          <div className="space-y-2 rounded-xl bg-mist p-4 text-[13px]">
            <p>入力内容と再診断結果は運営だけが確認できます。承認後にアプリ情報と診断内容を公開します。</p>
            <p>紹介文の確認に運営端末内のAIを使う場合があります。外部のAIサービスへの送信や、AIによる掲載の決定は行いません。</p>
            {change && <p>変更には提供元ドメインの所有確認が必要です。送信後にDNSの設定方法を表示します。</p>}
            <p className="text-muted">{privacy}</p>
          </div>
          {failure && (
            <div role="alert" className="space-y-2 text-red-800">
              <p>{failure.message}</p>
              {failure.kind === "unknown" && (
                <p className="text-ink">照会用の受付コード <code className="block wrap-anywhere select-all">{code}</code></p>
              )}
            </div>
          )}
          <div className="flex flex-wrap-reverse gap-3">
            <button type="button" className="inline-flex min-h-11 items-center gap-1 font-bold text-brand"
              disabled={sending} onClick={() => { edit({}); showStep(); }}>
              <ArrowLeft size={16} aria-hidden /> 入力内容を修正
            </button>
            {failure?.kind !== "rejected" && (
              <button type="button" className="primary min-w-44 flex-1" disabled={sending || paused} onClick={submit}>
                {paused ? "受付準備中" : sending ? "送信中…" : failure || retryCode ? "同じ内容で再試行" : "申請を送信する"}
                <ArrowRight size={18} aria-hidden />
              </button>
            )}
          </div>
        </section>
      ) : (
        <form method="post" onSubmit={async (event) => {
          event.preventDefault();
          if (pending || report || !valid || conflict) return;
          const parsed = parseApplication({ ...fields, url: valid });
          if (!parsed) {
            setInvalid("入力内容を確認してください。空白のみの項目や制御文字は使用できません。");
            return;
          }
          setDraft(parsed);
          const checked = await check(parsed.url);
          if (checked && matchesReport(parsed.url, checked)) showStep();
        }}>
          <fieldset disabled={pending} className="surface grid min-w-0 gap-5 p-5 text-sm font-bold sm:p-7">
            <div>
              <h2 className="mb-3">申請の種類</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["recommend", "change"] as const).map((kind) => (
                  <label key={kind} className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3.5 has-checked:border-brand has-checked:bg-wash has-checked:text-brand">
                    <input type="radio" name="kind" checked={fields.kind === kind} className="size-4 accent-brand"
                      onChange={() => edit({ kind })} />
                    {kind === "recommend" ? "新しいアプリの推薦" : "掲載情報の変更"}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs leading-5 font-normal text-muted">
                {change ? "提供元の方専用です。申請後、DNSのTXTレコードでドメインの所有を確認します。" : "開発者ご本人も、アプリの利用者も推薦できます。"}
              </p>
            </div>
            <label className="grid gap-2">
              アプリのURL
              <input className="field" type="url" ref={urlInput} aria-describedby="url-hint"
                list={change ? "listed-apps" : undefined}
                onBlur={() => { if (fields.url.includes("#")) edit({ url: fields.url.split("#", 1)[0] }); }}
                placeholder="https://example.com" spellCheck={false} autoCapitalize="none"
                maxLength={urlLimit} {...bind("url")} />
              {change && <datalist id="listed-apps">{apps.map((app) => <option key={app.slug} value={app.url}>{app.name}</option>)}</datalist>}
            </label>
            <p id="url-hint" className={`-mt-3 text-xs leading-5 font-normal ${(fields.url && !valid) || conflict ? "text-red-800" : "text-muted"}`}>
              {fields.url.split("#", 1)[0].includes("?") ? "クエリを含まない公開URLを入力してください。「?」以降は申請できません。"
                : fields.url && !valid ? "認証情報を含まない、一般に公開されたURLを入力してください。"
                : conflict || "「#」以降は診断と申請から除きます。"}
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="grid gap-2">アプリ名<input className="field" maxLength={60} placeholder="アプリの名前" {...bind("name")} /></label>
              <label className="grid gap-2">カテゴリ
                <select className="field" {...bind("category")}>
                  <option disabled value="">選択してください</option>
                  {options.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
            </div>
            <label className="grid gap-2">
              紹介文
              <textarea className="field min-h-28 resize-y" placeholder="どんなことができるアプリですか？" maxLength={300} {...bind("description")} />
              <span className="flex justify-between gap-2 text-xs font-normal text-muted">
                <span>個人情報や秘密のURLは書かないでください。</span>
                <span className="shrink-0">{fields.description.length} / 300文字</span>
              </span>
            </label>
            <label className="grid gap-2">連絡先メールアドレス（任意・非公開）
              <input className="field" type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" {...bind("email")} />
              <span className="text-xs leading-5 font-normal text-muted">{privacy}</span>
            </label>
            {(invalid || error) && <p role="alert" className="text-red-800">{invalid || error}</p>}
            {!report && (
              <button className="primary disabled:cursor-not-allowed" type="submit" disabled={!valid || !!conflict}>
                {pending ? <LoaderCircle size={19} className="animate-spin" /> : <ScanLine size={19} />}
                {pending ? "診断中…" : "安全性をチェックする"}
              </button>
            )}
          </fieldset>
          {report && (
            <div className="mt-5 space-y-4">
              <p role="status" className="text-sm leading-6">転送先の公開URLで再診断してください。反映後に必要なパスを追記してください。</p>
              <button type="button" className="primary w-full" onClick={() => {
                edit({ url: new URL(report.finalOrigin).href });
                urlInput.current?.focus();
              }}>転送先を入力欄に反映</button>
              <Result report={report} compact />
            </div>
          )}
        </form>
      )}
    </div>
  );
}
