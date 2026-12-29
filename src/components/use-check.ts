"use client";

import { useState } from "react";
import type { Report } from "@/lib/score";

export function useCheck() {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  function reset() {
    setReport(undefined);
    setError("");
  }

  async function check(url: string) {
    setPending(true);
    reset();
    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim().split("#", 1)[0] }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await response.json();
      if (response.ok) {
        setReport(data);
        return data as Report;
      }
      setError(data.error || "診断に失敗しました。");
    } catch {
      setError("診断できませんでした。通信状況を確認して、もう一度お試しください。");
    } finally {
      setPending(false);
    }
  }
  return { report, error, pending, check, reset };
}
