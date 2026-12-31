import { publishedIndex } from "./directory";
import { collections, selectApps } from "./discovery";

export function publicPaths(paused: string[]) {
  const active = publishedIndex(paused);
  return [
    "/", "/check", "/policy",
    ...(active.length ? ["/badges"] : []),
    ...active.map(({ app }) => "/apps/" + app.slug),
    ...collections.filter(page => selectApps(page, active).length).map(page => "/discover/" + page.path),
  ];
}
