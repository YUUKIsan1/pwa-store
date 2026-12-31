import assert from "node:assert/strict";
import test from "node:test";
import { validateEndpoint } from "../db/neon/endpoint";
import { handleSchedule } from "../db/neon/function";

const host = "ep-example-ab12.c-2.us-east-1.aws.neon.tech";
const direct = `postgresql://store_reader:test%40value@${host}:5432/neondb`;
const pooled = direct.replace("ep-example-ab12.", "ep-example-ab12-pooler.");

test("Neon preflight accepts only the selected host, database and restricted logins", () => {
  assert.equal(validateEndpoint(pooled, host), "store_reader");
  assert.equal(validateEndpoint(direct.replace(":5432", ""), host), "store_reader");
  for (const value of [
    pooled.replace("example", "other"), direct.replace("store_reader", "neondb_owner"),
    direct.replace("5432", "5433"), direct.replace("/neondb", "/other"),
    direct.replace("test%40value", ""), direct.replace("neon.tech", "neon.tech.example.test"),
    direct + "?sslmode=disable", direct + "?host=localhost", direct + "#extra",
  ]) assert.throws(() => validateEndpoint(value, host));
  assert.throws(() => validateEndpoint(pooled, new URL(pooled).hostname));
  assert.throws(() => validateEndpoint(direct, "localhost"));
});

test("the Neon handler runs only on scheduled POSTs and returns a generic retryable failure", async () => {
  const headers = { "x-neon-trigger-invocation-id": "test" };
  const url = "https://example.test/";
  let runs = 0;
  const run = async () => { runs++; };
  for (const request of [
    new Request(url, { method: "POST" }), new Request(url, { headers }),
    new Request(url + "other", { method: "POST", headers }),
  ]) assert.equal((await handleSchedule(request, run)).status, 403);
  assert.equal(runs, 0);
  const request = new Request(url, { method: "POST", headers });
  assert.equal((await handleSchedule(request, run)).status, 204);
  assert.equal(runs, 1);
  const failed = await handleSchedule(request, async () => { throw new Error("private"); });
  assert.equal(failed.status, 503);
  assert.equal(await failed.text(), "");
});

test("the half-hour schedule is pinned to the selected default branch and has no owner defaults", async (t) => {
  const fixture = {
    NEON_DIRECT_HOST: host, NEON_BRANCH_ID: "br-example",
    MAINTENANCE_DATABASE_URL: direct.replace("store_reader", "store_maintenance"),
  };
  for (const [key, value] of Object.entries(fixture)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const { default: config } = await import("../neon");
  const target = { id: "br-example", name: "main", exists: true, isDefault: true };
  assert.ok(config.branch);
  const branch = config.branch;
  assert.deepEqual(branch(target), {});
  assert.throws(() => branch({ ...target, id: "br-other" }));
  assert.throws(() => branch({ ...target, isDefault: false }));
  assert.deepEqual(config.triggers?.expiry, {
    type: "schedule", function: "maintenance", cron: "6,36 * * * *",
  });
  const env = config.functions?.maintenance.env;
  assert.equal(env?.PGUSER, "store_maintenance");
  assert.equal(env?.PGPASSWORD, "test@value");
  assert.equal(env?.PGDATABASE, "neondb");
  assert.equal(env?.PGHOST_UNPOOLED, host);
  assert.equal(env?.PGHOST, new URL(pooled).hostname);
  assert.equal(env?.DATABASE_URL_UNPOOLED, fixture.MAINTENANCE_DATABASE_URL);
  assert.equal(env?.DATABASE_URL, pooled.replace("store_reader", "store_maintenance"));
});
