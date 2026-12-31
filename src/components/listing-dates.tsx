import type { App } from "@/data/apps";
import { publication } from "@/lib/discovery";

export function ListingDates({ slug }: { slug: App["slug"] }) {
  const [listed, updated] = publication[slug];
  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-muted">
      <span>掲載日 <time dateTime={listed}>{listed.replaceAll("-", "/")}</time></span>
      <span>掲載情報の更新日 <time dateTime={updated}>{updated.replaceAll("-", "/")}</time></span>
    </p>
  );
}
