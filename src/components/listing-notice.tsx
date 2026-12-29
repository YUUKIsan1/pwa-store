import Link from "next/link";
import { PauseCircle } from "lucide-react";

export function ListingNotice({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <section className="wrap max-w-[640px] py-14 md:py-24">
      <div className="rounded-2xl bg-mist px-6 py-8 text-center md:p-12">
        <PauseCircle className="mx-auto text-muted" size={36} aria-hidden />
        <h1 className="mt-4 text-xl font-bold text-balance md:text-2xl">
          {unavailable ? "掲載状況を確認できません" : "掲載を一時停止しています"}
        </h1>
        <p className="mt-3 text-sm leading-7 text-balance text-muted">
          {unavailable
            ? "しばらくしてから、もう一度お試しください。"
            : "このアプリは現在、ストアから開けません。安全バッジの表示も停止しています。"}
        </p>
        <Link className="primary mt-6 text-sm" href={unavailable ? "/" : "/#directory"}>
          {unavailable ? "トップに戻る" : "ほかのアプリを探す"}
        </Link>
      </div>
    </section>
  );
}
