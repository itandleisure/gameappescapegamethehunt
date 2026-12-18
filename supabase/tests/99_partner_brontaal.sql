-- Tests voor de brontaal per partner (migratie 20261218130000).
\set ON_ERROR_STOP on
begin;

create schema tests;
create function tests.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

insert into auth.users (id, email) values
  ('bd000000-0000-0000-0000-000000000001', 'wij@voorbeeld.nl'),
  ('bd000000-0000-0000-0000-000000000002', 'noord@voorbeeld.nl'),
  ('bd000000-0000-0000-0000-000000000003', 'zuid@voorbeeld.nl');
insert into public.organizations (id, name, is_platform) values
  ('0bd00000-0000-0000-0000-000000000001', 'Wij', true),
  ('0bd00000-0000-0000-0000-000000000002', 'Partner Noord', false),
  ('0bd00000-0000-0000-0000-000000000003', 'Partner Zuid', false);
insert into public.memberships values
  ('0bd00000-0000-0000-0000-000000000001', 'bd000000-0000-0000-0000-000000000001', 'owner'),
  ('0bd00000-0000-0000-0000-000000000002', 'bd000000-0000-0000-0000-000000000002', 'editor'),
  ('0bd00000-0000-0000-0000-000000000003', 'bd000000-0000-0000-0000-000000000003', 'editor');

insert into public.games (id, org_id, layer, slug) values
  ('6bd00000-0000-0000-0000-000000000001', '0bd00000-0000-0000-0000-000000000001', 'base', 'hunt');
insert into public.base_versions (game_id, version, snapshot) values
  ('6bd00000-0000-0000-0000-000000000001', 1, '{}');
insert into public.games (id, org_id, parent_id, layer, slug, base_version, languages) values
  ('6bd00000-0000-0000-0000-000000000002', '0bd00000-0000-0000-0000-000000000001', '6bd00000-0000-0000-0000-000000000001', 'city', 'hunt-amersfoort', 1, array['nl', 'en', 'de']);

select tests.login('bd000000-0000-0000-0000-000000000001');
select public.create_partner_game('0bd00000-0000-0000-0000-000000000002', '6bd00000-0000-0000-0000-000000000002', 'The Hunt Amersfoort – Noord') as pg \gset
select set_config('tests.pg', :'pg', false);

do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert (select source_language from public.partner_orgs() where id = '0bd00000-0000-0000-0000-000000000002') = 'nl', 'standaard Nederlands';
  perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000002', 'de');
  assert (select source_language from public.partner_orgs() where id = '0bd00000-0000-0000-0000-000000000002') = 'de', 'brontaal Duits';
  assert public.game_source_language(v_pg) = 'de', 'wij zien de brontaal van het partnerspel';
  assert public.game_source_language('6bd00000-0000-0000-0000-000000000002') is null, 'een stad heeft geen partnerbrontaal';
  perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000002', 'fr');
  assert public.game_source_language(v_pg) = 'fr', 'ook Frans kan';
  perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000002', 'de');
  begin
    perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000002', 'xx');
    raise exception 'onbekende brontaal';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000001', 'en');
    raise exception 'brontaal voor het platform zelf';
  exception when no_data_found then null;
  end;
end $$;

-- De partner ziet zijn eigen brontaal, maar mag hem niet zelf wijzigen.
select tests.login('bd000000-0000-0000-0000-000000000002');
do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert public.game_source_language(v_pg) = 'de', 'partner ziet zijn brontaal';
  begin
    perform public.set_partner_source_language('0bd00000-0000-0000-0000-000000000002', 'en');
    raise exception 'partner wijzigt zelf zijn brontaal';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Een andere partner ziet niets.
select tests.login('bd000000-0000-0000-0000-000000000003');
do $$
begin
  assert public.game_source_language(current_setting('tests.pg')::uuid) is null, 'andere partner ziet de brontaal niet';
end $$;

\echo Alle tests voor de brontaal per partner geslaagd
rollback;
