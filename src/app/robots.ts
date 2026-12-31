import type { MetadataRoute } from "next";
import { preview, siteOrigin } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  // Leave noindex responses crawlable so crawlers can read the directive.
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: preview ? undefined : siteOrigin + "/sitemap.xml",
  };
}
