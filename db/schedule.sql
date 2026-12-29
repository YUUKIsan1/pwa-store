-- Run as the owner after enabling pg_cron.
select cron.schedule('pwa-intake-maintenance', '*/10 * * * *', 'select intake.maintain()');
