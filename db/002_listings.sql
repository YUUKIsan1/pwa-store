-- Independent of the submission inbox. Apply once as the schema owner.
begin;
create role pwa_listing_reader nologin;
create role pwa_listing_operator nologin;
create role pwa_listing_monitor nologin;
create schema listing;
revoke all on schema listing from public;
grant usage on schema listing to pwa_listing_reader, pwa_listing_operator, pwa_listing_monitor;

-- Private, append-only decisions. No free text, reporter identity or raw HTTP response.
create table listing.decisions (
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  version integer not null check (version > 0),
  at timestamptz not null default clock_timestamp(),
  actor text not null default session_user,
  url text not null check (url ~ '^https://[^?#[:space:]@]+$'),
  paused boolean not null,
  reason text not null,
  checked_at timestamptz,
  score integer,
  primary key (slug, version),
  check (
    (paused and reason in ('destination','availability','safety','verification') and checked_at is null and score is null)
    or (not paused and reason in ('resolved','cleared') and checked_at is not null and score is not null and score between 0 and 100)
  )
);

-- The web role cannot see the reason, operator, or history.
create view listing.paused as
  select slug, url from (
    select distinct on (slug) slug, url, paused from listing.decisions order by slug, version desc
  ) latest where paused;

create function listing.decide(
  target text, target_url text, expected integer, pause boolean, category text,
  confirmed boolean, checked timestamptz, points integer
) returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  previous listing.decisions%rowtype;
begin
  select * into previous from listing.decisions where slug = target order by version desc limit 1;
  if confirmed is not true or expected is distinct from coalesce(previous.version, 0)
     or pause is not distinct from coalesce(previous.paused, false) then
    return false;
  end if;
  if not pause and (checked is null or checked <= previous.at
     or checked < clock_timestamp() - interval '10 minutes' or checked > clock_timestamp() + interval '30 seconds') then
    return false;
  end if;
  -- Competing decisions for the same version cannot both commit.
  insert into listing.decisions (slug, version, url, paused, reason, checked_at, score)
    values (target, expected + 1, target_url, pause, category, checked, points)
    on conflict (slug, version) do nothing;
  return found;
end $$;

-- One row per monitored target. Weekly runs never change listing decisions.
create table listing.health (
  slug text primary key,
  url text not null,
  -- Remember distinct attempts only for the active streak, not every weekly run.
  failure_runs text[] not null,
  observed_at timestamptz not null,
  last_success timestamptz,
  problem text check (problem in ('到達不能','取得拒否','診断先の不一致','再診断の結果が不一致')),
  since timestamptz,
  failures integer generated always as (cardinality(failure_runs)) stored,
  reports integer check (reports >= 0)
);

revoke all on all tables in schema listing from public;
revoke all on all functions in schema listing from public;
grant select on listing.paused to pwa_listing_reader, pwa_listing_operator;
grant select on listing.decisions, listing.health to pwa_listing_operator;
grant execute on function listing.decide(text,text,integer,boolean,text,boolean,timestamptz,integer) to pwa_listing_operator;
grant select, insert, update on listing.health to pwa_listing_monitor;
commit;
