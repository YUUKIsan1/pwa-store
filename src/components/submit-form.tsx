"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, LoaderCircle, ScanLine } from "lucide-react";
import { categories } from "@/data/apps";
import { issueURL, publicUrl, type Submission } from "@/lib/submission";
import { useCheck } from "./use-check";
import { Result } from "./result";

export function SubmitForm() {
  const { report, pending, error, check, reset } = useCheck();
  const [fields, setFields] = useState<Submission>({ url: "", name: "", category: "", description: "" });

  const urlInput = useRef<HTMLInputElement>(null);
  const url = publicUrl(fields.url);
  const hasQuery = fields.url.split("#", 1)[0].includes("?");
  const href = report && issueURL(fields, report);

  function bind(key: keyof Submission) {
    return {
      value: fields[key],
      name: key,
      required: true,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        reset();
        const input = event.target;
        input.setCustomValidity(input.value.trim() ? "" : "内容を入力してください。");
        setFields({ ...fields, [key]: input.value });
      },
    };
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || report || !url) return;
        setFields({ ...fields, url });
        check(url);
      }}
    >
      <fieldset disabled={pending} className="surface grid min-w-0 gap-5 p-5 text-sm font-bold sm:p-7">
        <label className="grid gap-2">
          アプリのURL
          <input
            className="field"
            type="url"
            ref={urlInput}
            aria-describedby="url-hint"
            aria-invalid={Boolean(fields.url && !url)}
            onBlur={() => {
              if (fields.url.includes("#")) setFields({ ...fields, url: fields.url.split("#", 1)[0] });
            }}
            placeholder="https://example.com"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={512}
            {...bind("url")}
          />
        </label>
        <p
          id="url-hint"
          className={`-mt-3 text-xs leading-5 font-normal ${fields.url && !url ? "text-red-800" : "text-muted"}`}
        >
          {hasQuery
            ? "クエリを含まない公開URLを入力してください。「?」以降は申請できません。"
            : fields.url && !url
              ? "認証情報を含まない、標準ポートのHTTPまたはHTTPSのURLを入力してください。"
              : "「#」以降は診断と申請から除きます。"}
        </p>
        <label className="grid gap-2">
          アプリ名
          <input className="field" type="text" maxLength={60} {...bind("name")} />
        </label>
        <label className="grid gap-2">
          カテゴリ
          <select className="field" {...bind("category")}>
            <option disabled value="">
              選択してください
            </option>
            {[...categories, "ツール", "学習", "エンタメ", "その他"].map((category) => (
              <option key={category}>{category}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-2">
          紹介文
          <textarea
            className="field min-h-28 resize-y"
            placeholder="どんなことができるアプリですか？"
            maxLength={300}
            {...bind("description")}
          />
          <span className="text-right text-xs font-normal text-muted">
            {fields.description.length} / 300文字
          </span>
        </label>
        {error && (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        )}
        {!report && (
          <button className="primary disabled:cursor-not-allowed" type="submit" disabled={!url}>
            {pending ? <LoaderCircle size={19} className="animate-spin" /> : <ScanLine size={19} />}
            {pending ? "診断中…" : "安全性をチェックする"}
          </button>
        )}
      </fieldset>
      {report && (
        <div className="space-y-4">
          <Result report={report} compact />
          {href ? (
            <>
              <p role="status" className="text-sm leading-6 text-muted">
                自動診断が完了しました。申請はまだ送信されていません。GitHubでIssueを作成すると申請内容が公開され、運営の確認待ちになります。
              </p>
              <a className="primary w-full" href={href} rel="noreferrer" target="_blank">
                GitHubで申請内容を確認する
                <ArrowUpRight size={20} />
              </a>
            </>
          ) : (
            <>
              <p role="status" className="text-sm leading-6 text-muted">
                申請には転送先の公開URLで再診断が必要です。転送先を入力欄に反映し、必要なパスを追記してください。
              </p>
              <button
                type="button"
                className="primary w-full"
                onClick={() => {
                  reset();
                  setFields({ ...fields, url: new URL(report.finalOrigin).href });
                  urlInput.current?.focus();
                }}
              >
                転送先を入力欄に反映
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}
