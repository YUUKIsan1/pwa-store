import type { ReactNode } from "react";
import { randomBytes } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { Back, Refusal, type Role, type Context, type Input, type Decision } from "./shared";
import { listingConflict } from "../listings";
import { review } from "./review";
import { listings } from "./listings";

export function createConsole(role: Role, context: Context, actor: string) {
  let pending: { nonce: string; expires: number; commit: Decision["commit"] } | undefined;
  let filter: Input = { action: "list" };

  function frame(content: ReactNode) {
    return renderToStaticMarkup(<>
      <header>
        <strong><i>P</i> PWA Store</strong>
        <span>{role === "reviewer" ? "審査担当" : "掲載担当"}　{actor}</span>
        <form method="post"><button value="logout" name="action">ログアウト</button></form>
      </header>
      <main>{content}</main>
      <footer>運営専用　／　時刻は日本時間　／　15分間操作がないとロックします</footer>
    </>);
  }

  function confirm({ title, message, commit }: Decision) {
    const nonce = randomBytes(24).toString("hex");
    pending = { nonce, expires: Date.now() + 120_000, commit };
    return <section className="panel focused">
      <span className="eyebrow">最終確認</span><h1>{title}</h1>
      {message}
      <form method="post">
        <input type="hidden" name="nonce" value={nonce} />
        <label className="check"><input type="checkbox" required name="confirmed" value="yes" />対象と判断内容を確認しました</label>
        <div className="actions">
          <button className="primary" name="action" value="confirm">確定する</button>
          <button formNoValidate name="action" value="list">取り消す</button>
        </div>
        <small>2分以内に確定してください。取り消すと一覧に戻ります。</small>
      </form>
    </section>;
  }

  return async (input: Input) => {
    // Consume before awaiting any I/O. Neither the target nor evidence is accepted on commit.
    const ticket = pending;
    pending = undefined;
    if (input.action === "confirm") {
      if (!ticket || ticket.expires <= Date.now() || ticket.nonce !== input.nonce ||
          input.confirmed !== "yes" || Object.keys(input).length !== 3) {
        throw new Refusal(409, "確認が無効です。最新の状態からやり直してください。");
      }
      const result = await ticket.commit();
      if (result === listingConflict) throw new Refusal(409, result);
      return frame(<section className="panel focused"><h1>判断を記録しました</h1><p>{result}</p><Back /></section>);
    }
    const request = input.action === "search" ? { action: "list", term: input.term, status: input.status }
      : input.action === "list" ? filter : input;
    const handle = role === "reviewer" ? review : listings;
    const page = await handle(context, request, confirm);
    if (input.action === "search") filter = request;
    return frame(page);
  };
}
