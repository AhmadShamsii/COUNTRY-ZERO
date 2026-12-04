-- Ahmad 2026-12-04: Continents start with 20 points (not 30); World stays at 80. Idempotent.
update public.game_config set value = '20'::jsonb where key = 'continent_mistake_budget' and value is distinct from '20'::jsonb;
