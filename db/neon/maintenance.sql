-- Only the dedicated Neon Function records scheduled completions.
create table intake.maintenance (
  singleton boolean primary key default true check (singleton),
  last_success timestamptz
);
insert into intake.maintenance default values;

create function intake.run_maintenance() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform intake.maintain();
  update intake.maintenance set last_success = clock_timestamp();
end $$;
revoke all on function intake.run_maintenance() from public;
grant usage on schema intake to store_maintenance;
grant execute on function intake.run_maintenance() to store_maintenance;

-- The API reserves the global lookup budget once before every submission or status lookup.
-- BEFORE INSERT also fires on ON CONFLICT DO UPDATE. Expire stale rows before unique checks.
create function intake.expire_on_lookup() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if exists (select from intake.applications where created_at <= now() - interval '30 days'
       or (status='checking' and created_at < now() - interval '2 minutes')) then
    perform intake.maintain();
  end if;
  return new;
end $$;
revoke all on function intake.expire_on_lookup() from public;
create trigger check_expiry before insert on intake.budgets
  for each row when (new.bucket='lookup') execute function intake.expire_on_lookup();
