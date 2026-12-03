-- World tier caps raised to 20 / 25 / 30 / 30 (Ahmad, 2026-12-03: no round removes more than 30). Continents stay 8 / 12 / 15 / 20. Idempotent.
update public.game_config
set value = jsonb_set(value, '{world}', '[20, 25, 30, 30]'::jsonb)
where key = 'tier_caps' and value -> 'world' is distinct from '[20, 25, 30, 30]'::jsonb;
