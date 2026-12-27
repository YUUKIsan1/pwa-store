"use client";

import { useState } from "react";
import { ArrowUpRight, LoaderCircle, ScanLine } from "lucide-react";
import { categories } from "@/data/apps";
import { issueURL, type Submission } from "@/lib/submission";
import { useCheck } from "./use-check";
import { Result } from "./result";

export function SubmitForm() {
  const { report, pending, error, check, reset } = useCheck();
  const [fields, setFields] = useState<Submission>({ url: "", name: "", category: "", description: "" });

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
        if (!pending && !report) check(fields.url);
      }}
    >
      <fieldset disabled={pending} className="surface grid min-w-0 gap-5 p-5 text-sm font-bold sm:p-7">
        <label className="grid gap-2">
          アプリのURL
          <input
            className="field"
            type="url"
            placeholder="https://example.com"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={512}
            {...bind("url")}
          />
        </label>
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
          <button className="primary" type="submit">
            {pending ? <LoaderCircle size={19} className="animate-spin" /> : <ScanLine size={19} />}
            {pending ? "診断中…" : "安全性をチェックする"}
          </button>
        )}
      </fieldset>
      {report && (
        <div className="space-y-4">
          <Result report={report} compact />
          <p role="status" className="text-sm leading-6 text-muted">
            診断が完了しました。次の画面に入力内容と結果が引き継がれます。GitHubでIssueを作成すると内容が公開されます。
          </p>
          <a className="primary w-full" href={issueURL(fields, report)} rel="noreferrer" target="_blank">
            GitHubで申請内容を確認する
            <ArrowUpRight size={20} />
          </a>
        </div>
      )}
    </form>
  );
}
