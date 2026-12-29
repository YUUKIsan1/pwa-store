import { urlKey } from "../src/lib/application";
import { reportTarget } from "../src/lib/submission";

type Target = { slug: string; url: string };

// 掲載申請と週次診断で、同じURLを別アプリとして扱わない。
export function validateListings(listings: readonly Target[]) {
  const slugs = new Set<string>();
  const urls = new Set<string>();
  for (const { slug, url } of listings) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug in Object.prototype || slugs.has(slug)) {
      throw new Error("不正または重複したslugです。");
    }
    if (!url.startsWith("https://") || !reportTarget(url) || urls.has(urlKey(url))) {
      throw new Error("不正または重複した掲載URLです。");
    }
    slugs.add(slug);
    urls.add(urlKey(url));
  }
}
