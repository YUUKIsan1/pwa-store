"use client";

import { useRef, useState } from "react";
import { ClipboardCopy, FileCheck2 } from "lucide-react";
import { isCode, reasons, stateLabels, type Application, type Receipt } from "@/lib/application";

type IntakeFailure = { kind: "rejected" | "temporary" | "unknown"; message: string };

export function useIntake() {
  const [result, setResult] = useState<Receipt>();
  const [failure, setFailure] = useState<IntakeFailure>();
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  async function send(code: string, application?: Application): Promise<"success" | "conflict" | undefined> {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setResult(undefined);
    setFailure(undefined);
    try {
      const response = await fetch("/api/submissions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, application }), signal: AbortSignal.timeout(20000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const temporary = response.status === 429 || (response.status === 503 && data?.accepted === false);
        // A rate-limited retry cannot resolve an earlier timeout for the same code.
        const unknown = temporary ? failure?.kind === "unknown" : response.status >= 500 || response.status === 408;
        setFailure({
          kind: unknown ? "unknown" : temporary ? "temporary" : "rejected",
          message: data?.error || "受付状況を確認できませんでした。",
        });
        return response.status === 409 ? "conflict" : undefined;
      }
      if (!data || !Object.hasOwn(stateLabels, data.status)) throw new Error();
      setResult(data);
      return "success";
    } catch {
      setFailure({
        kind: "unknown",
        message: application ? "通信が途切れました。受付コードで状況を確認するか、このまま再試行してください。"
          : "通信が途切れました。もう一度照会してください。",
      });
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return { result, failure, sending, send, clear: () => { setFailure(undefined); setResult(undefined); } };
}

export function ReceiptView({ result, code }: { result: Receipt; code?: string }) {
  const [copy, setCopy] = useState("");
  return (
    <section className="space-y-4 text-sm leading-6" aria-label="申請の状況">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <FileCheck2 className="text-brand" aria-hidden /> {stateLabels[result.status]}
      </h2>
      <p role="status">
        {result.reason ? reasons[result.reason] : result.status === "approved"
          ? "審査が完了しました。公開作業は運営が別途行います。"
          : result.status === "checking" ? "再診断中です。時間をおいて状況をご確認ください。"
            : "運営が内容を確認します。掲載はまだ確定していません。"}
        {result.status === "held" && result.reason !== "ownership" && result.reason !== "manual" && (
          <>運営が再確認します。再申請せず、受付コードで状況をご確認ください。</>
        )}
      </p>
      {result.proof && (
        <div className="space-y-2 rounded-xl bg-mist p-4 wrap-anywhere">
          <p className="font-bold">提供元の確認</p>
          <p>次のTXTレコードを設定し、審査完了まで残してください。この変更申請だけに使います。</p>
          <p>ホスト名 <code className="block select-all">{result.proof.host}</code></p>
          <p>値 <code className="block select-all">{result.proof.value}</code></p>
        </div>
      )}
      {code && (
        <div className="rounded-xl bg-wash p-4">
          <p className="font-bold">受付コードを保存してください</p>
          <code className="mt-2 block rounded-lg bg-white p-3 wrap-anywhere select-all">{code}</code>
          <button
            type="button" className="inline-flex min-h-11 items-center gap-2 font-bold text-brand"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopy("コピーしました");
              } catch {
                setCopy("上のコードを選択してコピーしてください");
              }
            }}
          >
            <ClipboardCopy size={16} aria-hidden /> {copy || "受付コードをコピー"}
          </button>
          <p className="text-xs leading-5 text-muted">30日間、受付状況の照会に使えます。第三者に教えないでください。再発行はできません。</p>
        </div>
      )}
    </section>
  );
}

export function Lookup({ initialCode = "" }: { initialCode?: string }) {
  const { result, failure, sending, send, clear } = useIntake();
  const [code, setCode] = useState(initialCode);
  return (
    <form method="post" className="surface grid gap-5 p-5 text-sm sm:p-7" onSubmit={(event) => {
      event.preventDefault();
      if (isCode(code)) send(code);
    }}>
      <label className="grid gap-2 font-bold">
        受付コード
        <input className="field font-mono" value={code} autoComplete="off" spellCheck={false}
          placeholder="申請時に発行されたコード" required disabled={sending} maxLength={40}
          onChange={(event) => { setCode(event.target.value.trim().toLowerCase()); clear(); }} />
      </label>
      <p className="-mt-3 text-xs leading-5 text-muted">受付から30日間、進捗と保留理由を確認できます。</p>
      <button type="submit" className="primary" disabled={!isCode(code) || sending}>{sending ? "照会中…" : "状況を確認する"}</button>
      {failure && <p role="alert" className="text-red-800">{failure.message}</p>}
      {result && <ReceiptView result={result} />}
    </form>
  );
}
