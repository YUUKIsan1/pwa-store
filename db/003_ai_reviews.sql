-- Optional, after 001_intake.sql. No changes to receipt access, decision history or the web role.
begin;
create table intake.ai_reviews (
  application_id uuid not null references intake.applications(id) on delete cascade,
  attempt integer not null check (attempt between 1 and 3),
  version integer not null,
  started_at timestamptz not null default clock_timestamp(),
  reviewer text not null default session_user,
  policy jsonb not null,
  status text not null default 'running' check (status in ('running','ready','timeout','failed','stale')),
  findings jsonb,
  elapsed_ms integer check (elapsed_ms >= 0),
  input_tokens integer,
  output_tokens integer,
  primary key (application_id, attempt),
  check ((status = 'ready') = (findings is not null))
);
create unique index one_ai_run on intake.ai_reviews (application_id) where status = 'running';

-- Blind manual findings are entered by an operator separately, once per trial.
create table intake.ai_comparisons (
  application_id uuid not null,
  attempt integer not null,
  reviewer text not null default session_user,
  recorded_at timestamptz not null default clock_timestamp(),
  manual_flags text[] not null check (manual_flags <@ array['provider','duplicate','description','instruction']),
  manual_seconds integer not null check (manual_seconds between 1 and 86400),
  assisted_seconds integer not null check (assisted_seconds between 1 and 86400),
  primary key (application_id, attempt),
  foreign key (application_id, attempt) references intake.ai_reviews on delete cascade
);

revoke all on intake.ai_reviews, intake.ai_comparisons from public, pwa_intake;
grant select, insert (application_id, attempt, version, policy),
  update (status, findings, elapsed_ms, input_tokens, output_tokens)
  on intake.ai_reviews to pwa_reviewer;
grant select, insert (application_id, attempt, manual_flags, manual_seconds, assisted_seconds)
  on intake.ai_comparisons to pwa_reviewer;
commit;
