-- Staging only: daily puzzle numbers count from staging's first day (#1 = 2026-12-03). Runs after migrations; idempotent.
do $$ begin
  if to_regclass('public.game_config') is not null then
    insert into public.game_config (key, value, is_public, description)
    values ('puzzle_epoch', '"2026-12-03"', true, 'Date of daily puzzle #1 (staging: its first day)')
    on conflict (key) do update set value = excluded.value where public.game_config.value is distinct from excluded.value;
  end if;
end $$;
