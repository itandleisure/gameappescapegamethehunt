-- Tests voor het schuifje Live: een spel dat uit staat krijgt geen nieuwe echte tickets.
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

insert into auth.users (id, is_anonymous) values ('f6000000-0000-0000-0000-000000000001', false);

select tests.login('f6000000-0000-0000-0000-000000000001');
select stub.create_organization('Schuifje BV') as org \gset
insert into public.games (id, org_id, layer, slug, languages, default_language, settings) values
  ('6f600000-0000-0000-0000-000000000001', :'org', 'base', 'schuif-spel', array['nl'], 'nl', '{}');
insert into public.games (id, org_id, parent_id, layer, slug, languages, default_language, settings) values
  ('6f600000-0000-0000-0000-000000000002', :'org', '6f600000-0000-0000-0000-000000000001', 'city', 'schuif-stad', array['nl'], 'nl', '{}');

select (public.publish_game_version('6f600000-0000-0000-0000-000000000002', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}')).id as v1 \gset

-- Standaard live: een ticket maken kan.
do $$ begin
  assert (select live from public.games where id = '6f600000-0000-0000-0000-000000000002'), 'standaard live';
end $$;
insert into public.sessions (id, org_id, game_version_id, name, join_code, status) values
  ('5f600000-0000-0000-0000-000000000001', :'org', :'v1', 'Live', 'SCHUIF1', 'open');

-- Uitzetten: komt in het log, echte tickets kunnen niet meer, testtickets wel.
update public.games set live = false where id = '6f600000-0000-0000-0000-000000000002';
do $$ begin
  assert exists (select 1 from public.game_changes where game_id = '6f600000-0000-0000-0000-000000000002'
                 and kind = 'live' and summary = '{"live": false}'::jsonb), 'uitzetten gelogd';
end $$;
do $$ begin
  begin
    insert into public.sessions (org_id, game_version_id, name, join_code, status)
    select org_id, (select id from public.game_versions where game_id = '6f600000-0000-0000-0000-000000000002'), 'Uit', 'SCHUIF2', 'open'
    from public.games where id = '6f600000-0000-0000-0000-000000000002';
    raise exception 'ticket gemaakt op een spel dat uit staat';
  exception when sqlstate 'P0009' then null;
  end;
end $$;
insert into public.sessions (id, org_id, game_version_id, name, join_code, status, test_mode) values
  ('5f600000-0000-0000-0000-000000000003', :'org', :'v1', 'Test', 'SCHUIF3', 'open', true);

-- Een testticket wordt geen echt ticket zolang het spel uit staat.
do $$ begin
  begin
    update public.sessions set test_mode = false where id = '5f600000-0000-0000-0000-000000000003';
    raise exception 'testticket werd echt op een spel dat uit staat';
  exception when sqlstate 'P0009' then null;
  end;
end $$;

-- Het lopende ticket speelt door en kan nog bijgewerkt worden.
update public.sessions set name = 'Live (hernoemd)' where id = '5f600000-0000-0000-0000-000000000001';

-- Na een nieuwe versie spelen de open tickets op een oudere versie.
do $$ begin
  assert (public.live_sessions_behind('6f600000-0000-0000-0000-000000000002') ->> 'sessions')::int = 0, 'nog niets achter';
end $$;
select public.publish_game_version('6f600000-0000-0000-0000-000000000002', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}');
do $$ begin
  assert (public.live_sessions_behind('6f600000-0000-0000-0000-000000000002') ->> 'sessions')::int = 2, 'twee tickets achter';
end $$;

-- Een klantvariant onder een stad die uit staat: ook geen echte tickets.
insert into public.games (id, org_id, parent_id, layer, slug, languages, default_language, settings) values
  ('6f600000-0000-0000-0000-000000000003', :'org', '6f600000-0000-0000-0000-000000000002', 'client', 'schuif-klant', array['nl'], 'nl', '{}');
select (public.publish_game_version('6f600000-0000-0000-0000-000000000003', '{"languages":["nl"],"defaultLanguage":"nl","tasks":[]}')).id as vk \gset
do $$ begin
  begin
    insert into public.sessions (org_id, game_version_id, name, join_code, status)
    select org_id, (select id from public.game_versions where game_id = '6f600000-0000-0000-0000-000000000003'), 'Klant', 'SCHUIF4', 'open'
    from public.games where id = '6f600000-0000-0000-0000-000000000003';
    raise exception 'ticket op een klant onder een stad die uit staat';
  exception when sqlstate 'P0009' then null;
  end;
end $$;

-- Weer aanzetten: alles kan weer.
update public.games set live = true where id = '6f600000-0000-0000-0000-000000000002';
update public.sessions set test_mode = false where id = '5f600000-0000-0000-0000-000000000003';

insert into public.sessions (org_id, game_version_id, name, join_code, status) values
  (:'org', :'vk', 'Klant', 'SCHUIF5', 'open');

\echo Alle tests voor het schuifje Live geslaagd
rollback;
