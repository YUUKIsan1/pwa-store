export const logins = {
  intake: "store_intake",
  reader: "store_reader",
  monitor: "store_monitor",
  metrics: "store_metrics",
  reviewer: "store_reviewer_01",
  operator: "store_operator_01",
  maintenance: "store_maintenance",
} as const;
export type Purpose = keyof typeof logins;

// Require the direct hostname from the project dashboard, even for pooled connections.
export function validateEndpoint(value: string, host: string, purpose: Purpose) {
  const url = new URL(value);
  const web = purpose === "intake" || purpose === "reader" || purpose === "metrics";
  const expectedHost = web ? host.replace(".", "-pooler.") : host;
  if (!/^ep-[a-z0-9-]+\.[a-z0-9-]+(\.[a-z0-9-]+)?\.(aws|azure)\.neon\.tech$/.test(host) ||
      host.includes("-pooler.") || url.hostname !== expectedHost ||
      !["postgres:", "postgresql:"].includes(url.protocol) || !["", "5432"].includes(url.port) ||
      !url.password || url.username !== logins[purpose] ||
      url.pathname !== "/neondb" || /[\s\\?#]/.test(value)) throw new Error("Invalid Neon endpoint");
  return url.username;
}
