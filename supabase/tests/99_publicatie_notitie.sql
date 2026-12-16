-- Tests voor de notitie bij een gepubliceerde versie.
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

insert into auth.users (id, is_anonymous) values
  ('f5000000-0000-0000-0000-000000000001', false),
  ('f5000000-0000-0000-0000-000000000002', false);

select tests.login('f5000000-0000-0000-0000-000000000002');
select stub.create_organization('Ander BV') as other \gset

select tests.login('f5000000-0000-0000-0000-000000000001');
select stub.create_organization('Notitie BV') as org \gset
insert into public.games (id, org_id, layer, slug, languages, default_language, settings) values
  ('6f500000-0000-0000-0000-000000000001', :'org', 'base', 'notitie-spel', array['nl'], 'nl', '{}');
insert into public.games (id, org_id, parent_id, layer, slug, languages, default_language, settings) values
  ('6f500000-0000-0000-0000-000000000002', :'org', '6f500000-0000-0000-0000-000000000001', 'city', 'notitie-stad', array['nl'], 'nl', '{}');

-- Zonder notitie (zoals voorheen) en met notitie; spaties eromheen gaan weg, leeg wordt null.
select public.publish_game_version('6f500000-0000-0000-0000-000000000002', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}');
select public.publish_game_version('6f500000-0000-0000-0000-000000000002', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}', '  Locatie puzzel 3 verplaatst ');
select public.publish_game_version('6f500000-0000-0000-0000-000000000002', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}', '   ');
do $$ begin
  if (select array_agg(coalesce(note, '-') order by version) from public.game_versions where game_id = '6f500000-0000-0000-0000-000000000002')
     <> array['-', 'Locatie puzzel 3 verplaatst', '-'] then
    raise exception 'notitie niet goed opgeslagen';
  end if;
end $$;

-- Achteraf aanpassen kan.
update public.game_versions set note = 'Alleen live bijgewerkt' where game_id = '6f500000-0000-0000-0000-000000000002' and version = 3;
do $$ begin
  if (select note from public.game_versions where game_id = '6f500000-0000-0000-0000-000000000002' and version = 3) <> 'Alleen live bijgewerkt' then
    raise exception 'notitie niet aangepast';
  end if;
end $$;

-- Het pakket zelf blijft vast.
do $$ begin
  begin
    update public.game_versions set package = '{}'::jsonb;
    raise exception 'pakket aangepast';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Een buitenstaander verandert niets.
select tests.login('f5000000-0000-0000-0000-000000000002');
update public.game_versions set note = 'gehackt';
select tests.login('f5000000-0000-0000-0000-000000000001');
do $$ begin
  if exists (select 1 from public.game_versions where note = 'gehackt') then raise exception 'buitenstaander paste notitie aan'; end if;
end $$;

\echo Alle tests voor de notitie bij publiceren geslaagd
rollback;
