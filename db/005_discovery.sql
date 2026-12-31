-- Optional after 004. Preserve the existing cohort, ranking and opt-out path.
begin;
create table metrics.entry_visits (
  member text references metrics.members on delete cascade,
  source text check (source in ('new','feature','category')),
  first_day date not null, last_day date not null, saved_day date,
  requests int not null,
  primary key (member,source)
);
create table metrics.entry_views (
  member text, source text, view_id uuid,
  mode text not null check (mode in ('browse','search','empty')),
  clicked boolean not null, saved boolean not null,
  primary key (member,view_id),
  foreign key (member,source) references metrics.entry_visits on delete cascade
);
create table metrics.entry_periods (
  like metrics.periods,
  source text,
  primary key (start_day,source)
);

create function metrics.record_entry(participant text, channel text, operation text, list_id uuid, mode_name text)
returns integer language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Tokyo')::date;
  prior metrics.entry_visits%rowtype;
begin
  if channel is null or channel not in ('new','feature','category')
    or operation is null or operation not in ('visit','view','click','save')
    or (operation <> 'visit' and (list_id is null or mode_name is null
      or mode_name not in ('browse','search','empty') or (mode_name='empty' and operation <> 'view'))) then
    return 400;
  end if;
  -- Serialize with withdrawal. Only an existing, current membership can add an entry.
  perform 1 from metrics.members where digest=participant and start_day=metrics.period() for update;
  if not found then return 410; end if;
  select * into prior from metrics.entry_visits where member=participant and source=channel;
  if prior.last_day=today and prior.requests >= 100 then return 429; end if;
  if operation <> 'visit' and exists (
    select from metrics.entry_views where member=participant and view_id=list_id
      and (source<>channel or mode<>mode_name)
  ) then return 409; end if;
  insert into metrics.entry_visits as v values
    (participant,channel,today,today,case when operation='save' then today end,1)
    on conflict(member,source) do update set last_day=today,
      saved_day=coalesce(v.saved_day,excluded.saved_day),
      requests=case when v.last_day=today then v.requests+1 else 1 end;
  if operation <> 'visit' then
    insert into metrics.entry_views as v values
      (participant,channel,list_id,mode_name,operation='click',operation='save')
      on conflict(member,view_id) do update set clicked=v.clicked or excluded.clicked,
        saved=v.saved or excluded.saved;
  end if;
  return 200;
end $$;

-- Aggregate before 004 erases expired memberships and their dependent rows.
alter function metrics.close_periods() rename to close_catalog_periods;
create function metrics.close_periods() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform 1 from metrics.members where start_day < metrics.period() for update;
  insert into metrics.entry_periods
    (start_day,source,browsers,returning_browsers,savers,returning_savers,searches,empty_searches,views,clicked,saved)
  select start_day,source,count(*),count(*) filter(where last_day>first_day),
    count(saved_day),count(*) filter(where last_day>saved_day),
    sum(searches),sum(empty_searches),sum(views),sum(clicked),sum(saved)
  from (
    select m.start_day,v.source,v.member,v.first_day,v.last_day,v.saved_day,
      count(*) filter(where a.mode <> 'browse') as searches, count(*) filter(where a.mode='empty') as empty_searches,
      count(*) filter(where a.mode <> 'empty') as views, count(*) filter(where a.clicked) as clicked,
      count(*) filter(where a.saved) as saved
    from metrics.members m join metrics.entry_visits v on m.digest=v.member
    left join metrics.entry_views a using(member,source)
    where m.start_day < metrics.period()
    group by m.start_day,v.source,v.member
  ) per_browser group by start_day,source having count(*) >= 30
  on conflict do nothing;
  delete from metrics.entry_periods where start_day < metrics.period() - 13 * 28;
  perform metrics.close_catalog_periods();
end $$;

create view metrics.entry_summary as select * from metrics.entry_periods;
revoke all on metrics.entry_visits,metrics.entry_views,metrics.entry_periods,metrics.entry_summary from public;
revoke all on function metrics.close_periods(),metrics.record_entry(text,text,text,uuid,text) from public;
grant execute on function metrics.record_entry(text,text,text,uuid,text) to pwa_metrics;
grant select on metrics.entry_summary to pwa_listing_operator;
commit;
