-- Staging only (2026-12-03, Ahmad): Sunday's daily puzzle is the World challenge (not a third mystery continent).
-- Live keeps 'mystery' until Ahmad approves World on the live schedule. Idempotent.
update public.game_config set value = '"world"'::jsonb where key = 'sunday_mode' and value is distinct from '"world"'::jsonb;
