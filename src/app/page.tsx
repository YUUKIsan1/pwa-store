import { ShieldCheck } from "lucide-react";
import { Checker } from "@/components/checker";
import { Directory } from "@/components/directory";

export default function Home() {
  return (
    <>
      <div className="[&_.hero_button]:min-w-11">
        <Checker />
      </div>
      <div className="wrap">
        <Directory />
        <section id="about" className="my-10 flex gap-3 rounded-2xl bg-slate-50 p-5 sm:my-14 sm:gap-4 sm:p-7">
          <ShieldCheck size={24} className="text-brand" />
          <div>
            <h2 className="font-bold">安全性の考え方</h2>
            <p className="mt-2 text-sm leading-7 text-muted">
              通信やセキュリティ設定などを自動診断し、掲載後も毎週再確認します。スコアとその根拠は各アプリの詳細で公開します。「検証済み」は確認を行ったことを示し、安全を保証するものではありません。
            </p>
            <p className="mt-2 text-xs leading-6 text-muted">
              ランクの目安　
              {["A 80〜100点", "B 60〜79点", "C 40〜59点", "D 0〜39点"].map((band) => (
                <span key={band} className="mr-3 inline-block">
                  {band}
                </span>
              ))}
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
