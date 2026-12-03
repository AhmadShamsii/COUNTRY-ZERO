-- Ahmad 2026-12-03: questions that simply eliminate a whole region ("Eliminate all 12 countries in South America",
-- "...of the Middle East", groups whose members are exactly one region, such as ASEAN or the Pacific Islands Forum)
-- and questions about phone calling codes come out of the library. They are suspended, not deleted, so old
-- puzzles and player history keep working. Also: the last World round must be Expert (difficulty 4), so it is never
-- a giveaway. Idempotent.

create temporary table grp_removed on commit drop as
select q.id from public.questions q
join (values
  ('00c5fb26-a65d-4f0c-a758-7db6e5796604'::uuid),
  ('0539ee7a-cbf0-4c53-a6c6-40a2847b192c'::uuid),
  ('0c7476f1-1216-4e28-a125-8fcef1e2f31d'::uuid),
  ('1327dc0e-0916-49e9-a57c-eae8a1c790e1'::uuid),
  ('1ca30723-57bd-4d94-b12b-a3dc82969915'::uuid),
  ('224ac6fb-522a-4321-afdd-21bc7314bd80'::uuid),
  ('23d52a79-6cdc-4994-ac0b-8bd1e4581374'::uuid),
  ('28d6166b-35a0-4d60-a0ed-a2448975d02e'::uuid),
  ('30f6c4a4-4122-430f-a3fb-54cc4c73f39f'::uuid),
  ('34a71517-2f66-4667-ab82-052cc40ff9a5'::uuid),
  ('35da5a46-c9a4-468d-8050-d85217c36ab0'::uuid),
  ('3b705578-1276-4491-ae95-4715906f1429'::uuid),
  ('3daf4336-47fc-4664-af17-f1eb8eddb723'::uuid),
  ('41574e57-fd1a-4e6e-a738-a32195b2d1a3'::uuid),
  ('45b8f37d-788a-4d93-95ee-cb3a18c3a8ad'::uuid),
  ('46731576-a4f0-46f6-a53b-28e6771d04d6'::uuid),
  ('47d342a6-9c1a-4220-a134-4404f8837ce8'::uuid),
  ('4d2f6f3e-cdef-4c77-a683-8036d9d25455'::uuid),
  ('64f78be2-672f-4169-ac3f-7fee372d0450'::uuid),
  ('7237718e-2c7c-422c-a772-70728df2bc39'::uuid),
  ('77452cb0-1e46-4502-a33a-13091acf19f3'::uuid),
  ('79e6ee2d-b3c6-468c-adb4-8aab3e49c352'::uuid),
  ('7ad07223-00a9-494e-8329-6e2640d62c60'::uuid),
  ('7c5cc66d-af23-4781-a23e-53a7dbfe7ab2'::uuid),
  ('7c7de1bb-7119-4628-9d84-2376b21eb1c4'::uuid),
  ('801a07dd-8b74-4712-996b-eb26ee15aa9f'::uuid),
  ('81252b11-9cd6-4eca-b4ff-cab766465acd'::uuid),
  ('821d2726-9f56-4990-919a-47fa43c7a2e9'::uuid),
  ('848f6c91-77e1-4e99-a7a3-3d67bc97fd30'::uuid),
  ('888371db-a1d3-4760-8dc4-8a01b03dd706'::uuid),
  ('8a4e2ce4-4bb1-448f-b86d-38e784b6dafa'::uuid),
  ('9050ec95-29f3-47df-a27a-23f477c0536c'::uuid),
  ('936841b4-b72a-44a6-af97-94e4f2f7d249'::uuid),
  ('947a8fed-9db1-4141-8bf8-6a144cd2ca1c'::uuid),
  ('94cabfa5-28f7-4504-a526-a2442fa7c17e'::uuid),
  ('94e20651-53db-422a-a83e-2167e2d04701'::uuid),
  ('9a030fc4-d750-4be6-abf8-0bd24f3e67d3'::uuid),
  ('9a37da74-b442-4156-94fb-327fad195980'::uuid),
  ('ab8b7e24-deef-427d-a2a5-c9844b7f7faf'::uuid),
  ('ae39213f-840a-4db0-a388-14fb64c8487b'::uuid),
  ('b07537fa-badb-4ed5-aa60-833c8b28facd'::uuid),
  ('bbf781ac-f3e5-4b28-a87d-0d41c893dfc0'::uuid),
  ('bc7ebfcf-52a0-4f6c-a604-3c3988d1a8bf'::uuid),
  ('be0bd6b8-d773-4871-a40f-99566deaffcb'::uuid),
  ('bf27a65b-aa2d-42dc-8727-8deef31ea009'::uuid),
  ('c397b819-476b-4200-a3be-ff56e3b9480f'::uuid),
  ('c43ab861-8a4f-4d9e-a857-e4945c30fbab'::uuid),
  ('c540a59f-9f08-4b31-a39a-a2179e4828a7'::uuid),
  ('d37bff95-ead6-49f9-b7d9-b8cd4d1e4ca9'::uuid),
  ('d632e846-36c0-47f0-8b18-f98d5f3b2582'::uuid),
  ('d9b25486-cfe6-44a1-a50e-c11790d0d0d9'::uuid),
  ('daffde62-b44a-4469-af3d-17f3bdcee6c0'::uuid),
  ('df26e08e-a814-4bfd-945d-8e4c0daa933d'::uuid),
  ('e278814d-7e16-4fda-aeea-ef2446f89f00'::uuid),
  ('e61e63ed-8292-4612-ada2-e7bd6ee8960f'::uuid),
  ('fdc8fc05-5dfe-4c7e-a7ce-02cec44cc695'::uuid)
) v(id) on v.id = q.id
where q.status::text = 'published';

update public.questions q
set status = 'suspended'::public.question_status,
    removed_reason = 'Ahmad 2026-12-03: eliminates a whole region, or uses phone calling codes',
    removed_by = null, removed_at = now(), updated_at = now()
from grp_removed r where r.id = q.id;

insert into public.question_events (question_id, action, details)
select id, 'suspended', jsonb_build_object('reason', 'whole region or calling code') from grp_removed;

insert into public.game_config (key, value, is_public, description)
values ('world_final_difficulties', '[4]'::jsonb, false, 'Difficulties the last World round may use')
on conflict (key) do nothing;

do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.compute_challenge(game_mode, continent_group, text, uuid[])'::regprocedure);
  if position('final_round_too_easy' in d) = 0 then
    o := d;
    d := replace(d, $x$      if cardinality(v_active) > public.cfg_int('final_pool_max', 8) then v_errors := array_append(v_errors, 'final_pool_too_large'); end if;$x$,
      $x$      if cardinality(v_active) > public.cfg_int('final_pool_max', 8) then v_errors := array_append(v_errors, 'final_pool_too_large'); end if;
      -- World: the last round must be hard (Expert), never a giveaway.
      if p_mode = 'world' and not (coalesce((select value from public.game_config where key = 'world_final_difficulties'), '[4]') @> to_jsonb(v_qv.difficulty)) then
        v_errors := array_append(v_errors, 'final_round_too_easy');
      end if;$x$);
    if d = o then raise exception 'compute_challenge patch failed'; end if;
    execute d;
  end if;
end $$;
