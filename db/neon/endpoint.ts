// Require the direct hostname from the project dashboard, even for pooled connections.
export function validateEndpoint(value: string, host: string) {
  const url = new URL(value);
  const pooled = host.replace(".", "-pooler.");
  if (!/^ep-[a-z0-9-]+\.[a-z0-9-]+(\.[a-z0-9-]+)?\.(aws|azure)\.neon\.tech$/.test(host) ||
      host.includes("-pooler.") || ![host, pooled].includes(url.hostname) ||
      !["postgres:", "postgresql:"].includes(url.protocol) || !["", "5432"].includes(url.port) ||
      !url.password || !/^store_(intake|reader|monitor|maintenance|reviewer_01|operator_01)$/.test(url.username) ||
      url.pathname !== "/neondb" || /[\s\\?#]/.test(value)) throw new Error("Invalid Neon endpoint");
  return url.username;
}
