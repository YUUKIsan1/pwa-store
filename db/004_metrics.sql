-- Optional, after the Neon setup. No grants on the intake or listing schemas.
begin;
create role pwa_metrics nologin;
create role store_metrics login inherit in role pwa_metrics;
create schema metrics;
revoke all on schema metrics from public;

-- Fixed, non-overlapping 28-day windows, midnight in Japan. The caller cannot supply a date.
create function metrics.period() returns date language sql stable as $$
  select date '2026-12-28' + 28 * floor(((now() at time zone 'Asia/Tokyo')::date - date '2026-12-28') / 28.0)::int
$$;

create table metrics.members (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  start_day date not null,
  first_day date,
  last_day date,
  saved_day date,
  requests integer not null default 0
);
create table metrics.views (
  member text references metrics.members on delete cascade,
  view_id uuid,
  mode text not null check (mode in ('browse','search','empty')),
  clicked boolean not null,
  saved boolean not null,
  primary key (member, view_id)
);
create table metrics.votes (
  member text references metrics.members on delete cascade,
  slug text,
  target text not null,
  day date not null,
  primary key (member, slug)
);
create table metrics.budgets (bucket timestamptz, kind text, used integer not null, primary key (bucket, kind));

-- Only aggregate results survive a window. Never retain browser keys in the baseline.
create table metrics.periods (
  start_day date primary key,
  browsers integer not null, returning_browsers integer not null,
  savers integer not null, returning_savers integer not null,
  searches integer not null, empty_searches integer not null,
  views integer not null, clicked integer not null, saved integer not null
);
create table metrics.ranks (
  start_day date references metrics.periods on delete cascade,
  slug text, target text, browsers integer not null,
  primary key (start_day, slug, target)
);

create function metrics.record(
  participant text, operation text, list_id uuid, mode_name text, app text, destination text
) returns integer language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Tokyo')::date;
  span date := metrics.period();
  m metrics.members%rowtype;
begin
  -- Revocation is never rate limited and works even if listings are unavailable.
  if operation = 'delete' then
    delete from metrics.members where digest = participant;
    return 200;
  end if;
  if operation = 'join' then
    insert into metrics.budgets as b values (date_bin('10 minutes', now(), timestamptz '2000-01-01 UTC'), 'short', 1)
      on conflict (bucket,kind) do update set used=b.used+1 where b.used < 10;
    if not found then return 429; end if;
    insert into metrics.budgets as b values (today::timestamp at time zone 'Asia/Tokyo', 'day', 1)
      on conflict (bucket,kind) do update set used=b.used+1 where b.used < 200;
    if not found then return 429; end if;
    insert into metrics.members(digest, start_day) values (participant, span);
    return 200;
  end if;

  select * into m from metrics.members where digest=participant and start_day=span for update;
  if not found then return 410; end if;
  if m.last_day=today and m.requests >= 300 then return 429; end if;
  if operation in ('view','click','save') then
    if list_id is null or mode_name is null or mode_name not in ('browse','search','empty')
       or (operation <> 'view' and (mode_name='empty' or app is null or destination is null)) then
      return 400;
    end if;
    -- The first click can arrive before the debounced view. Merge flags in either order.
    insert into metrics.views as v values (participant, list_id, mode_name, operation='click', operation='save')
      on conflict (member, view_id) do update set clicked=v.clicked or excluded.clicked,
        saved=v.saved or excluded.saved where v.mode=excluded.mode;
    if not found then return 409; end if;
    if operation='click' then
      insert into metrics.votes values (participant, app, destination, today) on conflict do nothing;
    end if;
  elsif operation is distinct from 'visit' then
    return 400;
  end if;
  update metrics.members set first_day=coalesce(first_day,today), last_day=today,
    requests=case when last_day=today then requests+1 else 1 end,
    saved_day=coalesce(saved_day, case when operation='save' then today end)
    where digest=participant;
  return 200;
end $$;

-- The scheduler finalizes only closed windows. No on-demand snapshot of a participant.
create function metrics.close_periods() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  current_start date := metrics.period();
  span date;
begin
  delete from metrics.budgets where bucket < now() - interval '1 day';
  for span in select distinct start_day from metrics.members where start_day < current_start loop
    perform 1 from metrics.members where start_day=span for update;
    insert into metrics.periods
    select span, people.*, actions.* from (
      select count(*) as n, count(*) filter (where last_day > first_day),
        count(saved_day), count(*) filter (where last_day > saved_day)
      from metrics.members where start_day=span and first_day is not null
    ) people cross join (
      select count(*) filter (where mode <> 'browse'), count(*) filter (where mode='empty'),
        count(*) filter (where mode <> 'empty'), count(*) filter (where clicked), count(*) filter (where saved)
      from metrics.views v join metrics.members m on v.member=m.digest where m.start_day=span
    ) actions where people.n >= 30 on conflict do nothing;

    if found then
      insert into metrics.ranks
      select span, slug, target, count(*) from metrics.votes v join metrics.members m on v.member=m.digest
      where m.start_day=span group by slug, target
      having count(*) >= 10 and count(distinct day) >= 3;
    end if;
    delete from metrics.members where start_day=span;
  end loop;
  delete from metrics.periods where start_day < current_start - 13 * 28;
end $$;

create view metrics.popular as
  select start_day, slug, target, browsers from metrics.ranks where start_day=metrics.period()-28;

-- Operators can compare completed windows without access to individual keys or actions.
create view metrics.summary as
  select start_day, browsers, returning_browsers, savers, returning_savers,
    searches, empty_searches, views, clicked, saved from metrics.periods;

create function metrics.on_maintenance() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform metrics.close_periods();
  return new;
end $$;
-- Other PostgreSQL installations schedule metrics.close_periods() as owner instead.
do $$ begin
  if to_regclass('intake.maintenance') is not null then
    create trigger close_metrics after update on intake.maintenance
      for each statement execute function metrics.on_maintenance();
  end if;
end $$;
revoke all on all tables in schema metrics from public;
revoke all on all functions in schema metrics from public;
grant usage on schema metrics to pwa_metrics;
grant execute on function metrics.record(text,text,uuid,text,text,text), metrics.period() to pwa_metrics;
grant select on metrics.popular to pwa_metrics;
grant usage on schema metrics to pwa_listing_operator;
grant select on metrics.summary to pwa_listing_operator;
commit;
