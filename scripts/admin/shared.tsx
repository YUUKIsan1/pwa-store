import type postgres from "postgres";
import type { ReactNode } from "react";
import type { Diagnose } from "../../src/lib/review";

export type Role = "reviewer" | "operator";
export type Input = Record<string, string>;
export type Context = {
  db: postgres.Sql;
  diagnose?: Diagnose;
  resolve?: (host: string) => Promise<string[][]>;
};

export class Refusal extends Error {
  constructor(readonly status = 400, message = "操作内容を確認してください。") {
    super(message);
  }
}

export function versionOf(value: string) {
  if (!/^(0|[1-9]\d{0,9})$/.test(value) || Number(value) > 2147483647) throw new Refusal();
  return Number(value);
}

export function time(value: Date | string | null) {
  return value ? new Date(value).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "未取得";
}

export function Back({ children = "一覧へ戻る" }: { children?: ReactNode }) {
  return <form method="post"><button name="action" value="list">{children}</button></form>;
}

export type Decision = {
  title: string;
  message: ReactNode;
  commit: () => Promise<string>;
};

export type Confirm = (decision: Decision) => ReactNode;
