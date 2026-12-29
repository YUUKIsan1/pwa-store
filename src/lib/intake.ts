import { createHash } from "node:crypto";
import type postgres from "postgres";
import { isCode, listingError, ownershipProof, parseApplication, urlKey, type Application, type Receipt } from "./application";
import { clientKey, consume, intakeDb } from "./intake-db";
import { CheckError } from "./network";
import { json, readJson } from "./post-json";
import { reassess, type Diagnose } from "./review";

type Entry = Receipt & { id: string; url: string; kind: string; payload_hash: string };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

async function receipt(db: postgres.Sql, hash: string, payload?: string, conflict?: string): Promise<Receipt> {
  const [row] = await db<Entry[]>`
    select id, url, kind, status, reason, payload_hash from intake.applications
    where receipt_hash = ${hash} and created_at > now() - interval '30 days'`;
  if (payload && (!row || row.payload_hash !== payload)) {
    throw new CheckError(409, conflict ?? "同じURLまたは受付コードの申請があります。前回の受付コードで状況をご確認ください。");
  }
  if (!row) throw new CheckError(404, "申請が見つかりません。受付コードと有効期間をご確認ください。");
  const proof = row.kind === "change" && (row.status === "held" || row.status === "checking")
    ? ownershipProof(row.url, row.id) : undefined;
  return { status: row.status, reason: row.reason, proof };
}

async function submit(db: postgres.Sql, key: string, hash: string, app: Application, diagnose?: Diagnose) {
  const payload = digest(hash + JSON.stringify(app));
  const conflict = listingError(app.kind, app.url);
  // A catalog update can block new requests, but an exact retry still owns its receipt.
  if (conflict) return receipt(db, hash, payload, conflict);

  // Reserve the URL and receipt together. Concurrent retries cannot both pay for a check.
  const id = await db.begin(async (tx) => {
    const [entry] = await tx<{ id: string }[]>`
      insert into intake.applications
        (receipt_hash, payload_hash, kind, url, url_key, name, category, description, email)
      values (${hash}, ${payload}, ${app.kind}, ${app.url}, ${urlKey(app.url)}, ${app.name},
              ${app.category}, ${app.description}, ${app.email || null})
      on conflict do nothing returning id`;
    if (!entry) return null;
    await consume(tx, "submit", key);
    await consume(tx, "check", key);
    return entry.id;
  });
  if (id) {
    const { reason, facts } = await reassess(app.url, diagnose);
    const hold = reason ?? (app.kind === "change" ? "ownership" : null);
    await db`select intake.finish(${id}, ${hold}, ${facts ? db.json(facts) : null})`;
  }
  return receipt(db, hash, payload);
}

export async function handleApplication(request: Request, database = intakeDb, diagnose?: Diagnose) {
  try {
    const data = await readJson(request);
    if (!data || typeof data !== "object" || !("code" in data) || !isCode(data.code)) {
      throw new CheckError(400, "受付コードをご確認ください。");
    }
    const lookup = Object.keys(data).length === 1;
    const app = !lookup && Object.keys(data).length === 2 && "application" in data
      ? parseApplication(data.application) : null;
    if (!lookup && !app) throw new CheckError(400, "公開URLと入力内容をご確認ください。");
    const db = database();
    const key = clientKey(request.headers);
    const hash = digest(data.code);
    await db.begin((tx) => consume(tx, "lookup", key));
    return json(app ? await submit(db, key, hash, app, diagnose) : await receipt(db, hash));
  } catch (error) {
    if (error instanceof CheckError) return json({ error: error.message, accepted: false }, error.status);
    // Driver errors can contain SQL parameters. Never forward or log them.
    return json({ error: "受付状況を確認できません。同じ受付コードで再度お試しください。" }, 503);
  }
}
