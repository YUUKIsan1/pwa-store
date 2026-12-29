-- Apply once as the database owner. Neither group role can log in by itself.
begin;
create role pwa_intake nologin;
create role pwa_reviewer nologin;
create schema intake;
revoke all on schema intake from public;
grant usage on schema intake to pwa_intake, pwa_reviewer;

create table intake.applications (
  id uuid primary key default gen_random_uuid(),
  receipt_hash text unique not null,
  payload_hash text not null,
  kind text not null check (kind in ('recommend', 'change')),
  url text not null,
  url_key text not null,
  name text not null,
  category text not null,
  description text not null,
  email text,
  created_at timestamptz not null default now(),
  version integer not null default 1,
  status text not null default 'checking' check (status in ('checking','received','held','returned','approved')),
  reason text,
  diagnosis jsonb,
  verified_at timestamptz,
  check (status <> 'approved' or (diagnosis is not null and reason is null and
    (kind = 'recommend' or verified_at is not null)))
);
-- Only one open review per URL, even during a catalog update.
create unique index one_pending_url on intake.applications (url_key)
  where status in ('checking','received','held');
-- Keep an approved recommendation reserved until publication without blocking owner changes.
create unique index one_active_recommendation on intake.applications (url_key)
  where kind = 'recommend' and status <> 'returned';
create index by_created on intake.applications (created_at);

create table intake.history (
  application_id uuid not null references intake.applications(id) on delete cascade,
  version integer not null,
  at timestamptz not null default now(),
  actor text not null,
  status text not null,
  reason text,
  diagnosis jsonb,
  verified_at timestamptz,
  primary key (application_id, version)
);

create function intake.record_event() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into intake.history (application_id, version, actor, status, reason, diagnosis, verified_at)
    values (new.id, new.version, session_user, new.status, new.reason, new.diagnosis, new.verified_at);
  return new;
end $$;
create trigger log_event after insert or update on intake.applications
  for each row execute function intake.record_event();

-- No network call inside a transaction. Only the initial diagnostic can be completed by the web role.
create function intake.finish(request_id uuid, problem text, facts jsonb) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  update intake.applications
    set status = case when problem is null then 'received' else 'held' end,
        reason = problem, diagnosis = facts, version = version + 1
    where id = request_id and status = 'checking'
      and (problem is null or problem in ('unavailable','mismatch','insecure','ownership'));
$$;

create table intake.budgets (
  bucket text not null,
  expires_at timestamptz not null,
  used integer not null,
  primary key (expires_at, bucket)
);
-- Schedule every 10 minutes. A terminated function must not leave a URL stuck in 'checking'.
create function intake.maintain() returns void
language sql set search_path = pg_catalog, pg_temp as $$
  update intake.applications set status = 'held', reason = 'unavailable', version = version + 1
    where status = 'checking' and created_at < now() - interval '2 minutes';
  delete from intake.applications where created_at <= now() - interval '30 days';
  delete from intake.budgets where expires_at <= now();
$$;

revoke all on all functions in schema intake from public;
revoke all on all tables in schema intake from public;
grant select, insert, update (used) on intake.budgets to pwa_intake, pwa_reviewer;
grant insert (receipt_hash, payload_hash, kind, url, url_key, name, category, description, email),
      select (id, receipt_hash, payload_hash, status, reason, kind, url, created_at)
  on intake.applications to pwa_intake;
grant execute on function intake.finish(uuid,text,jsonb) to pwa_intake;
grant select, update (status, reason, diagnosis, verified_at, version) on intake.applications to pwa_reviewer;
grant select on intake.history to pwa_reviewer;
commit;
