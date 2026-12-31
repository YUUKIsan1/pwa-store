-- Read-only catalog checks. No application data, tokens or password hashes are selected.
do $$
declare
  account record;
  api_role text;
  ai_table text;
  metrics_installed boolean := to_regnamespace('metrics') is not null;
  ai_installed boolean := to_regclass('intake.ai_reviews') is not null
                      or to_regclass('intake.ai_comparisons') is not null;
begin
  if not exists (select from pg_roles where rolname='store_maintenance' and rolcanlogin
      and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls))
    or exists (select from pg_roles where rolname <> 'store_maintenance'
       and pg_has_role('store_maintenance',oid,'member'))
    or not has_schema_privilege('store_maintenance','intake','usage')
    or not has_function_privilege('store_maintenance','intake.run_maintenance()','execute')
    or has_function_privilege('store_maintenance','intake.maintain()','execute')
    or has_function_privilege('store_maintenance','intake.finish(uuid,text,jsonb)','execute')
    or has_schema_privilege('store_maintenance','listing','usage,create')
    or has_schema_privilege('store_maintenance','intake','create')
    or exists (select from pg_class where relnamespace = 'intake'::regnamespace and relkind='r'
       and (has_any_column_privilege('store_maintenance',oid,'select,insert,update')
         or has_table_privilege('store_maintenance',oid,'delete,truncate')))
    or not exists (select from pg_trigger where tgrelid='intake.budgets'::regclass
      and tgname='check_expiry' and tgenabled='O') then
    raise exception 'Unexpected maintenance configuration';
  end if;
  for api_role in select rolname from pg_roles where rolname in
      ('anonymous','anon','authenticated','service_role','authenticator') loop
    if has_schema_privilege(api_role,'intake','usage,create')
       or has_schema_privilege(api_role,'listing','usage,create')
       or has_schema_privilege(api_role,to_regnamespace('metrics'),'usage,create') then
      raise exception 'Unexpected access to a private schema for %', api_role;
    end if;
  end loop;

  if metrics_installed then
    if has_schema_privilege('store_maintenance','metrics','usage,create')
       or not exists (select from pg_trigger where tgrelid='intake.maintenance'::regclass
           and tgname='close_metrics' and tgenabled='O') then
      raise exception 'Unexpected metrics maintenance configuration';
    end if;
  end if;
  for account in select * from (values
    ('store_intake','pwa_intake','intake'),
    ('store_reviewer_01','pwa_reviewer','intake'),
    ('store_reader','pwa_listing_reader','listing'),
    ('store_operator_01','pwa_listing_operator','listing'),
    ('store_monitor','pwa_listing_monitor','listing')
  ) as a(login_name, group_name, private_schema)
  union all select 'store_metrics','pwa_metrics','metrics' where metrics_installed
  loop
    if not exists (select from pg_roles where rolname=account.login_name and rolcanlogin
        and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls))
       or not pg_has_role(account.login_name, account.group_name, 'usage')
       or exists (select from pg_roles where rolname not in (account.login_name,account.group_name)
           and pg_has_role(account.login_name,oid,'member'))
       or not has_schema_privilege(account.login_name,account.private_schema,'usage')
       or has_schema_privilege(account.login_name,case account.private_schema
            when 'intake' then 'listing' else 'intake' end,'usage')
       or has_schema_privilege(account.login_name,'intake','create')
       or has_schema_privilege(account.login_name,'listing','create') then
      raise exception 'Unexpected login privileges for %', account.login_name;
    end if;
    if has_function_privilege(account.login_name,'intake.run_maintenance()','execute')
       or has_any_column_privilege(account.login_name,'intake.maintenance','select,insert,update')
       or has_function_privilege(account.login_name,'intake.maintain()','execute')
       or has_column_privilege(account.login_name,'intake.applications','email','select')
           <> (account.group_name='pwa_reviewer')
       or has_column_privilege(account.login_name,'intake.applications','status','update')
           <> (account.group_name='pwa_reviewer')
       or has_function_privilege(account.login_name,'intake.finish(uuid,text,jsonb)','execute')
           <> (account.group_name='pwa_intake')
       or has_table_privilege(account.login_name,'listing.paused','select')
           <> (account.group_name in ('pwa_listing_reader','pwa_listing_operator'))
       or has_function_privilege(account.login_name,
            'listing.decide(text,text,integer,boolean,text,boolean,timestamptz,integer)','execute')
           <> (account.group_name='pwa_listing_operator')
       or has_any_column_privilege(account.login_name,'listing.decisions','select')
           <> (account.group_name='pwa_listing_operator')
       or has_any_column_privilege(account.login_name,'listing.decisions','insert,update')
       or has_table_privilege(account.login_name,'listing.decisions','delete,truncate')
       or has_table_privilege(account.login_name,'listing.health','insert')
           <> (account.group_name='pwa_listing_monitor')
       or has_any_column_privilege(account.login_name,'listing.health','update')
           <> (account.group_name='pwa_listing_monitor') then
      raise exception 'Unexpected application privileges for %', account.login_name;
    end if;

    if metrics_installed then
      if to_regclass('metrics.entry_visits') is not null then
        if has_function_privilege(account.login_name,'metrics.record_entry(text,text,text,uuid,text)','execute')
              <> (account.group_name='pwa_metrics')
           or has_function_privilege(account.login_name,'metrics.close_catalog_periods()','execute')
           or has_table_privilege(account.login_name,'metrics.entry_summary','select')
              <> (account.group_name='pwa_listing_operator') then
          raise exception 'Unexpected discovery privileges for %', account.login_name;
        end if;
      end if;
      if has_schema_privilege(account.login_name,'metrics','create')
         or has_schema_privilege(account.login_name,'metrics','usage')
            <> (account.group_name in ('pwa_metrics','pwa_listing_operator'))
         or (account.group_name='pwa_metrics' and has_schema_privilege(account.login_name,'listing','usage'))
         or exists (select from pg_class where relnamespace='metrics'::regnamespace and relkind='r'
           and (has_any_column_privilege(account.login_name,oid,'select,insert,update')
             or has_table_privilege(account.login_name,oid,'delete,truncate')))
         or has_function_privilege(account.login_name,'metrics.close_periods()','execute')
         or has_function_privilege(account.login_name,'metrics.record(text,text,uuid,text,text,text)','execute')
            <> (account.group_name='pwa_metrics')
         or has_table_privilege(account.login_name,'metrics.popular','select') <> (account.group_name='pwa_metrics')
         or has_table_privilege(account.login_name,'metrics.summary','select') <> (account.group_name='pwa_listing_operator') then
        raise exception 'Unexpected metrics privileges for %', account.login_name;
      end if;
    end if;
    -- The optional 003 migration must be complete and private if present.
    if ai_installed then
      foreach ai_table in array array['intake.ai_reviews','intake.ai_comparisons'] loop
        if to_regclass(ai_table) is null
           or has_any_column_privilege(account.login_name, ai_table, 'select')
                <> (account.group_name = 'pwa_reviewer')
           or has_any_column_privilege(account.login_name, ai_table, 'insert')
                <> (account.group_name = 'pwa_reviewer')
           or has_any_column_privilege(account.login_name, ai_table, 'update')
                <> (account.group_name = 'pwa_reviewer' and ai_table = 'intake.ai_reviews')
           or has_table_privilege(account.login_name, ai_table, 'delete,truncate') then
          raise exception 'Unexpected AI review privileges for %', account.login_name;
        end if;
      end loop;
    end if;
  end loop;
end $$;

-- Verify the actual schedule in Neon too. A request must never refresh this timestamp.
select last_success, coalesce(last_success > now() - interval '65 minutes', false) as recent_success
from intake.maintenance;
