import { defineConfig } from "@neon/config/v1";
import { validateEndpoint } from "./db/neon/endpoint";

const connection = process.env.MAINTENANCE_DATABASE_URL ?? "";
const host = process.env.NEON_DIRECT_HOST ?? "";
if (validateEndpoint(connection, host) !== "store_maintenance") throw new Error("Use the maintenance role");
const url = new URL(connection);
if (url.hostname !== host) throw new Error("Use the direct maintenance connection");
const pooled = new URL(url);
pooled.hostname = host.replace(".", "-pooler.");

export default defineConfig({
  branch: (branch) => {
    if (!branch.exists || !branch.isDefault || !branch.id || branch.id !== process.env.NEON_BRANCH_ID) {
      throw new Error("Confirm the production branch ID");
    }
    return {};
  },
  functions: {
    maintenance: {
      name: "PWA Store maintenance",
      source: "./db/neon/function.ts",
      // Override every owner connection injected by Neon, including libpq defaults.
      env: {
        DATABASE_URL: pooled.href, DATABASE_URL_UNPOOLED: url.href,
        PGHOST: pooled.hostname, PGHOST_UNPOOLED: host, PGDATABASE: "neondb",
        PGUSER: url.username, PGPASSWORD: decodeURIComponent(url.password),
      },
    },
  },
  triggers: {
    expiry: { type: "schedule", function: "maintenance", cron: "6,36 * * * *" },
  },
});
