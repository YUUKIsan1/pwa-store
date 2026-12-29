import { inspect } from "./check";
import { matchesReport } from "./submission";
import type { Report } from "./score";

export type Diagnose = (url: string) => Promise<Report>;

// Keep only the evidence needed by reviewers. Never retain response bodies, redirect paths or errors.
export async function reassess(url: string, diagnose: Diagnose = inspect) {
  let report: Report;
  try {
    report = await diagnose(url);
  } catch {
    return { reason: "unavailable", facts: null } as const;
  }
  if (!matchesReport(url, report)) return { reason: "mismatch", facts: null } as const;
  const { finalOrigin, checkedAt, score, rank, items } = report;
  const facts = { finalOrigin, checkedAt, score, rank, missing: items.filter((item) => !item.passed).map((item) => item.label) };
  if (!finalOrigin.startsWith("https://") || !items.some((item) => item.id === "https" && item.passed)) {
    return { reason: "insecure", facts } as const;
  }
  return { reason: null, facts } as const;
}
