// Opt-in rehearsal. Always create a new local container; never accept a database URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { apps } from "../../src/data/apps";
import { handleApplication } from "../../src/lib/intake";
import { connect } from "../../src/lib/intake-db";
import { readPaused } from "../../src/lib/listing-status";
import { lastCheck } from "../../src/lib/directory";
import { score } from "../../src/lib/score";
import { decide } from "../../scripts/moderate";
import { checkLogin } from "../../scripts/check-neon";
import { decideListing } from "../../scripts/listings";
import { recordHealth } from "../../scripts/listing-monitor";

const image = "postgres:16-alpine";
const secret = () => randomBytes(24).toString("hex");
const owner = secret();
function docker(args: string[], input?: string) {
  return execFileSync("docker", args, {
    encoding: "utf8", input, stdio: "pipe",
    env: { ...process.env, POSTGRES_PASSWORD: owner, PGPASSWORD: owner },
  }).trim();
}

async function eventually(check: () => boolean, message: string) {
  for (let n = 0; n < 45; n++) {
    if (check()) return;
    await delay(1000);
  }
  assert.fail(message);
}

test("local Neon-compatible PostgreSQL initialization and least-privilege rehearsal", async (t) => {
  const host = process.env.DOCKER_HOST || docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  assert.ok(host.startsWith("unix://") && !process.env.DOCKER_CONTEXT, "Use a local Docker socket");
  const id = docker(["run", "-d", "--rm", "--tmpfs", "/var/lib/postgresql/data",
    "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD", image,
    "postgres", "-c", "log_min_messages=warning"]);
  assert.match(id, /^[0-9a-f]{64}$/);
  const clients: ReturnType<typeof connect>[] = [];
  t.after(async () => {
    try {
      await Promise.all(clients.map((db) => db.end({ timeout: 1 })));
    } finally {
      docker(["stop", "--time", "5", id]);
    }
  });
  const sql = (statement: string, ref = "local-test") => docker([
    "exec", "-i", "-e", "PGPASSWORD", id, "psql", "-XqAt", "-U", "neondb_owner", "-d", "neondb",
    "-h", "/var/run/postgresql", "-p", "5432", "-v", "ON_ERROR_STOP=1", "-v", "endpoint=" + ref,
  ], statement);
  const init = "\\i /tmp/store-db/neon/initialize.psql";
  const verify = "\\i /tmp/store-db/neon/verify.sql";
  await eventually(() => {
    try {
      return docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]).includes("accepting connections");
    } catch { return false; }
  }, "Database did not start");
  docker(["cp", "db", id + ":/tmp/store-db"]);
  docker(["exec", "-i", "-e", "PGPASSWORD", id, "psql", "-Xq", "-U", "postgres", "-v", "ON_ERROR_STOP=1"],
    "create role neondb_owner login createrole; create database neondb owner neondb_owner; create role anon;");

  await t.test("reject the wrong target and existing application tables before changing anything", () => {
    assert.throws(() => sql(init, "another-project"), /Unexpected endpoint/);
    sql("create table public.busy (id int)");
    assert.throws(() => sql(init), /Existing application objects/);
    assert.equal(sql("select count(*) from pg_roles where rolname='pwa_intake'"), "0");
    sql("drop table public.busy");
  });

  await t.test("reject non-public application data before creating any schemas or logins", () => {
    sql("create schema business; create table business.orders (id int); insert into business.orders values (1)");
    assert.throws(() => sql(init), /Existing application objects/);
    assert.equal(sql("select id from business.orders"), "1");
    assert.equal(sql("select count(*) from pg_namespace where nspname in ('intake','listing')"), "0");
    assert.equal(sql("select count(*) from pg_roles where rolname ~ '^(store|pwa)_'"), "0");
    sql("drop table business.orders; drop schema business");
  });

  await t.test("initialize once, detect privilege drift and a disabled expiry trigger", () => {
    // Extension-owned views in a managed database are not application data.
    docker(["exec", "-i", "-e", "PGPASSWORD", id, "psql", "-Xq", "-U", "postgres", "-d", "neondb",
      "-v", "ON_ERROR_STOP=1"], "create schema extensions; create extension pg_stat_statements schema extensions;");
    sql(init);
    assert.throws(() => sql(init), /Existing application objects/);
    assert.throws(() => sql("begin; grant usage on schema intake to anon;\n" + verify), /Unexpected access/);
    assert.throws(() => sql("begin; grant select on intake.applications to store_intake;\n" + verify), /Unexpected application/);
    assert.throws(() => sql("begin; grant pwa_reviewer to store_reader;\n" + verify), /Unexpected login/);
    assert.throws(() => sql("begin; alter table intake.budgets disable trigger check_expiry;\n" + verify), /Unexpected maintenance/);
    assert.match(sql(verify), /^\|f$/);
  });

  await t.test("verify optional AI history separately and reject disclosure of even a single column", () => {
    sql("\\i /tmp/store-db/003_ai_reviews.sql");
    assert.match(sql(verify), /^\|f$/);
    assert.throws(() => sql("begin; grant select (findings) on intake.ai_reviews to store_intake;\n" + verify),
      /Unexpected AI review privileges/);
  });

  const port = docker(["port", id, "5432/tcp"]).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
  assert.ok(port);
  const client = (login: string) => {
    const password = secret();
    sql(`alter role ${login} password '${password}'`);
    const db = connect(`postgresql://${login}:${password}@127.0.0.1:${port}/neondb`);
    clients.push(db);
    return db;
  };
  const web = client("store_intake");
  const reviewer = client("store_reviewer_01");
  const reader = client("store_reader");
  const operator = client("store_operator_01");
  const monitor = client("store_monitor");
  const maintenance = client("store_maintenance");
  const denied = { code: "42501" };

  await t.test("optional metrics login, aggregate-only access and automatic expiry", async () => {
    sql("\\i /tmp/store-db/004_metrics.sql");
    const metrics = client("store_metrics");
    sql(verify);
    await checkLogin(metrics, "metrics", "store_metrics");
    await assert.rejects(metrics`select * from intake.applications`, denied);
    await assert.rejects(metrics`select * from listing.decisions`, denied);
    await assert.rejects(metrics`select * from metrics.summary`, denied);
    await assert.rejects(metrics`select metrics.close_periods()`, denied);
    sql("\\i /tmp/store-db/005_discovery.sql");
    sql(verify);
    await assert.rejects(metrics`select * from metrics.entry_summary`, denied);
    await assert.rejects(metrics`select metrics.close_catalog_periods()`, denied);
    await assert.rejects(operator`select * from metrics.entry_visits`, denied);
    assert.equal((await operator`select * from metrics.entry_summary`).length, 0);
    const [missing] = await metrics`select metrics.record_entry('absent','new','visit',null,null) as status`;
    assert.equal(missing.status, 410);
    for (const db of [web, reader, reviewer, operator, maintenance, monitor, metrics]) {
      await assert.rejects(db`select * from metrics.members`, denied);
    }
    sql("insert into metrics.members(digest,start_day) values (repeat('f',64),metrics.period()-28)");
    sql("insert into metrics.entry_visits values(repeat('f',64),'feature',metrics.period()-28,metrics.period()-28,null,1)");
    await maintenance`select intake.run_maintenance()`;
    assert.equal(sql("select count(*) from metrics.entry_visits"), "0");
    assert.equal(sql("select count(*) from metrics.members"), "0");
    assert.equal((await operator`select * from metrics.summary`).length, 0);
    assert.equal((await metrics`select * from metrics.popular`).length, 0);
    sql("update intake.maintenance set last_success=null");
  });

  await t.test("read-only preflight verifies the exact login and rejects cross-wired credentials", async () => {
    await checkLogin(maintenance, "maintenance", "store_maintenance");
    await checkLogin(web, "intake", "store_intake");
    await checkLogin(reader, "reader", "store_reader");
    await checkLogin(monitor, "monitor", "store_monitor");
    await checkLogin(operator, "operator", "store_operator_01");
    await checkLogin(reviewer, "reviewer", "store_reviewer_01");
    await assert.rejects(checkLogin(reader, "operator", "store_reader"));
    await assert.rejects(checkLogin(operator, "operator", "store_operator_02"));
  });

  await t.test("submit, check status, hold and approve through separate logins", async () => {
    const code = randomUUID();
    const app = { kind: "recommend", name: "Sample", description: "サンプル", category: "画像編集",
      email: "qa@example.test", url: "https://example.test/qa" };
    const check = async () => ({ ...score(["https"]), inputOrigin: "https://example.test",
      finalOrigin: "https://example.test", checkedAt: new Date().toISOString() });
    const send = async (application?: typeof app) => {
      const response = await handleApplication(new Request("https://store.test/api/submissions", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ application, code }),
      }), () => web, check);
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.deepEqual(await send(app), { status: "received", reason: null });
    await assert.rejects(web`select email from intake.applications`, denied);
    await assert.rejects(reader`select email from intake.applications`, denied);
    await assert.rejects(web`select findings from intake.ai_reviews`, denied);
    await assert.rejects(reader`select manual_flags from intake.ai_comparisons`, denied);
    assert.equal((await reviewer`select findings from intake.ai_reviews`).length, 0);
    const [row] = await reviewer`select id,version from intake.applications`;
    await decide(reviewer, row.id, row.version, "hold");
    assert.deepEqual(await send(), { status: "held", reason: "manual" });
    await decide(reviewer, row.id, row.version + 1, "approve", check);
    assert.deepEqual(await send(), { status: "approved", reason: null });
    const history = await reviewer`select actor from intake.history order by version`;
    assert.equal(history.at(-1)?.actor, "store_reviewer_01");
  });

  await t.test("suspend, monitor and restore without sharing write privileges", async () => {
    const app = apps.find(({ slug }) => slug === "squoosh")!;
    await assert.rejects(reader`select * from listing.decisions`, denied);
    await assert.rejects(monitor`select * from listing.decisions`, denied);
    await assert.rejects(operator`select * from intake.applications`, denied);
    const yes = async () => true;
    await decideListing(operator, app, 0, "pause", "verification", yes);
    const [health] = await recordHealth(monitor, "test", [{ slug: app.slug, url: app.url,
      lastSuccess: null, problem: "到達不能" }], new Map());
    assert.equal(health.failures, 1);
    assert.deepEqual(await readPaused(reader), [app.slug]);
    await decideListing(operator, app, 1, "restore", "resolved", yes, async () => {
      const [time] = await operator`select clock_timestamp() as now`;
      return { ...lastCheck(app), checkedAt: time.now.toISOString() };
    });
    assert.deepEqual(await readPaused(reader), []);
    const actors = await operator`select actor from listing.decisions`;
    assert.deepEqual(actors.map((row) => row.actor), ["store_operator_01", "store_operator_01"]);
  });

  const expire = () => sql(`update intake.applications set version=version+1,created_at=now()-interval '31 days';
    insert into intake.applications (receipt_hash,payload_hash,kind,url,url_key,name,category,description,created_at)
    values ('interrupted','fixture','recommend','https://offline.test/','offline.test','QA','Test','Test',
      now()-interval '5 minutes');`);
  const assertExpired = () => {
    assert.equal(sql("select count(*) from intake.applications where status='held' and reason='unavailable'"), "1");
    assert.equal(sql("select count(*) from intake.applications"), "1");
    assert.equal(sql("select count(*) from intake.history where status='approved'"), "0");
  };

  await t.test("lookups recover interrupted checks and expire old rows without reporting scheduled success", async () => {
    expire();
    const request = new Request("https://store.test/api/submissions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: randomUUID() }),
    });
    assert.equal((await handleApplication(request, () => web)).status, 404);
    assertExpired();
    assert.match(sql(verify), /^\|f$/);
  });

  await t.test("only the scheduler can record success and retries do not duplicate history", async () => {
    for (const db of [web, reader, operator, monitor, reviewer]) {
      await assert.rejects(db`select intake.run_maintenance()`, denied);
    }
    await assert.rejects(maintenance`select email from intake.applications`, denied);
    await assert.rejects(maintenance`update intake.maintenance set last_success = now()`, denied);
    sql("update intake.applications set version=version+1, receipt_hash='old', url_key='old'");
    expire();
    await maintenance`select intake.run_maintenance()`;
    await maintenance`select intake.run_maintenance()`;
    assertExpired();
    assert.equal(sql("select count(*) from intake.history"), "2");
    assert.match(sql(verify), /\|t$/);
  });

  await t.test("reopening requires a fresh scheduled success on the selected database after cutover", async () => {
    const resume = "\\i /tmp/store-db/neon/verify-resume.psql";
    const cutover = sql("select extract(epoch from clock_timestamp())");
    const check = "\\set cutover_epoch " + cutover + "\n" + resume;
    sql("update intake.maintenance set last_success=now()-interval '40 minutes'");
    assert.match(sql(verify), /\|t$/);
    assert.throws(() => sql(check), /No scheduled success after cutover/);
    sql(`update intake.maintenance set last_success=to_timestamp(${cutover})`);
    assert.throws(() => sql(check), /No scheduled success after cutover/);
    await maintenance`select intake.run_maintenance()`;
    assert.match(sql(check), /\|t$/);
    assert.throws(() => sql(check, "another-project"), /Unexpected endpoint/);
    assert.throws(() => sql(resume), /cutover_epoch/);
    assert.throws(() => sql("begin; grant usage on schema intake to anon;\n" + check), /Unexpected access/);
    assert.throws(() => sql("begin; delete from intake.maintenance;\n" + check), /No scheduled success after cutover/);
    assert.throws(() => sql("begin; update intake.maintenance set last_success=now()+interval '1 minute';\n" +
      check), /No scheduled success after cutover/);
    assert.throws(() => sql("begin; update intake.maintenance set last_success=now()-interval '66 minutes';\n" +
      "\\set cutover_epoch 1\n" + resume), /No scheduled success after cutover/);
  });
});
