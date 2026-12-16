-- Tests voor het fotoboek per team (losse boekingen), de 25 talen en de
-- slotpagina van een partner: elk team ziet alleen de eigen foto's, in de
-- eigen taal, met van de andere teams alleen naam en plek.
\set ON_ERROR_STOP on
begin;

create schema tests;
create function tests.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function tests.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'postgres', true);
end $$;
grant usage on schema tests to authenticated, anon;
grant execute on all functions in schema tests to authenticated, anon;

insert into auth.users (id) values
  ('a2000000-0000-0000-0000-000000000001'),  -- redacteur
  ('b2000000-0000-0000-0000-000000000001'),  -- andere organisatie
  ('c2000000-0000-0000-0000-000000000001'),  -- gezin 1 (Frans)
  ('c2000000-0000-0000-0000-000000000002'),  -- gezin 2 (Pools)
  ('c2000000-0000-0000-0000-000000000003');  -- gezin 3 (nog niet gestart)
insert into public.organizations (id, name, is_platform) values
  ('0a200000-0000-0000-0000-00000000000a', 'The Hunt', true), ('0b200000-0000-0000-0000-00000000000b', 'Ander', true);
insert into public.memberships values
  ('0a200000-0000-0000-0000-00000000000a', 'a2000000-0000-0000-0000-000000000001', 'editor'),
  ('0b200000-0000-0000-0000-00000000000b', 'b2000000-0000-0000-0000-000000000001', 'owner');
insert into public.games (id, org_id, layer, slug) values ('6a200000-0000-0000-0000-000000000001', '0a200000-0000-0000-0000-00000000000a', 'base', 'barcelona');
insert into public.game_versions (id, game_id, version, package) values
  ('7a200000-0000-0000-0000-000000000001', '6a200000-0000-0000-0000-000000000001', 1,
   '{"languages":["nl","fr","pl"],"defaultLanguage":"nl","tasks":[{"id":"fontein","title":{"nl":"De fontein","fr":"La fontaine"}}]}');
insert into public.sessions (id, org_id, game_version_id, name, join_code, status) values
  ('5a200000-0000-0000-0000-000000000001', '0a200000-0000-0000-0000-00000000000a', '7a200000-0000-0000-0000-000000000001', 'GetYourGuide 14:00', 'GYG001', 'open');

select tests.login('c2000000-0000-0000-0000-000000000001');
select (public.join_session('GYG001', 'Famille Dupont', 'fr')).id as team1 \gset
select tests.login('c2000000-0000-0000-0000-000000000002');
select (public.join_session('GYG001', 'Kowalscy', 'pl')).id as team2 \gset
select tests.login('c2000000-0000-0000-0000-000000000003');
select (public.join_session('GYG001', 'Later', 'nl')).id as team3 \gset
select tests.logout();
update public.teams set started_at = now() - interval '2 hours', ended_at = now() - interval '1 hour', score = 900 where id = :'team1';
update public.teams set started_at = now() - interval '2 hours', ended_at = now() - interval '1 hour', score = 1200 where id = :'team2';
insert into public.photos (team_id, task_key, path, created_at) values
  (:'team1', 'fontein', :'team1' || '/fontein/1.jpg', now() - interval '90 minutes'),
  (:'team1', '_teamfoto', :'team1' || '/_teamfoto/1.jpg', now() - interval '100 minutes'),
  (:'team1', 'fontein', :'team1' || '/fontein/2.mp4', now() - interval '80 minutes'),
  (:'team2', 'fontein', :'team2' || '/fontein/1.jpg', now() - interval '90 minutes');
insert into public.photobook_settings (org_id, stock_paths) values (
  '0a200000-0000-0000-0000-00000000000a',
  '["huisstijl/0a200000-0000-0000-0000-00000000000a/a.jpg", "huisstijl/0a200000-0000-0000-0000-00000000000a/b.jpg",
    "huisstijl/0b200000-0000-0000-0000-00000000000b/x.jpg"]');
insert into public.org_settings (org_id, settings) values (
  '0a200000-0000-0000-0000-00000000000a',
  '{"photobook": {"min_photos": 4, "closing": {"enabled": true, "url": "https://partner.example/activiteiten"}}}');

-- ---------------------------------------------------------------------------
-- Groepsboek in een taal die de beheerapp niet heeft
-- ---------------------------------------------------------------------------
select tests.login('a2000000-0000-0000-0000-000000000001');
insert into public.photobooks (session_id, title, city, language) values ('5a200000-0000-0000-0000-000000000001', 'Barcelona', 'Barcelona', 'pl');
do $$ begin
  update public.photobooks set language = 'xx';
  raise exception 'onbekende taal geaccepteerd';
exception when check_violation then null;
end $$;

-- ---------------------------------------------------------------------------
-- Zonder fotoboek per team krijgt een team geen eigen link
-- ---------------------------------------------------------------------------
select tests.login('c2000000-0000-0000-0000-000000000001');
do $$ begin
  assert public.my_team_photobook((select id from public.teams where name = 'Famille Dupont')) is null, 'geen teamboek zonder fotoboek per team';
end $$;
do $$ begin
  perform public.set_photobook_per_team('5a200000-0000-0000-0000-000000000001', true);
  raise exception 'speler kon fotoboek per team aanzetten';
exception when insufficient_privilege then null;
end $$;

select tests.login('b2000000-0000-0000-0000-000000000001');
do $$ begin
  perform public.set_photobook_per_team('5a200000-0000-0000-0000-000000000001', true);
  raise exception 'andere organisatie kon fotoboek per team aanzetten';
exception when insufficient_privilege then null;
end $$;

-- De instelling van de organisatie geldt, tot de hunt zelf iets kiest.
select tests.logout();
update public.org_settings set settings = jsonb_set(settings, '{photobook,per_team}', 'true')
where org_id = '0a200000-0000-0000-0000-00000000000a';
select tests.login('a2000000-0000-0000-0000-000000000001');
do $$ begin
  assert public.session_photobook_per_team('5a200000-0000-0000-0000-000000000001'), 'standaard van de organisatie';
  assert not public.set_photobook_per_team('5a200000-0000-0000-0000-000000000001', false), 'hunt kiest zelf';
  assert public.set_photobook_per_team('5a200000-0000-0000-0000-000000000001', null), 'terug naar de standaard';
end $$;

-- ---------------------------------------------------------------------------
-- Het team zelf krijgt link en wachtwoord, in de eigen taal
-- ---------------------------------------------------------------------------
select tests.login('c2000000-0000-0000-0000-000000000001');
select public.my_team_photobook(:'team1') as link1 \gset
do $$ begin
  perform public.my_team_photobook((select team_id from public.team_members where user_id = 'c2000000-0000-0000-0000-000000000002'));
  raise exception 'speler kreeg de link van een ander team';
exception when insufficient_privilege then null;
end $$;
select tests.login('c2000000-0000-0000-0000-000000000003');
do $$ begin
  assert public.my_team_photobook((select team_id from public.team_members where user_id = auth.uid())) is null, 'niet gestart team: nog geen boek';
end $$;
select tests.logout();
select set_config('tests.link1', :'link1', false);
do $$
declare
  l jsonb := current_setting('tests.link1')::jsonb;
begin
  assert l ->> 'language' = 'fr', 'taal van het team: ' || l::text;
  assert length(l ->> 'token') >= 24 and l ->> 'password' ~ '^[A-HJ-NP-Z2-9]{4}-', 'link en wachtwoord';
  assert (l ->> 'shared_until')::timestamptz between now() + interval '27 days' and now() + interval '29 days', 'te zien voor de ingestelde termijn';
end $$;

-- ---------------------------------------------------------------------------
-- De klantpagina van een teamboek: alleen de eigen foto's
-- ---------------------------------------------------------------------------
do $$
declare
  l jsonb := current_setting('tests.link1')::jsonb;
  b jsonb := public.shared_photobook(l ->> 'token', lower(l ->> 'password'));
begin
  assert b ->> 'mode' = 'team' and b ->> 'title' = 'Famille Dupont' and b ->> 'language' = 'fr', 'teamboek: ' || b::text;
  assert b ->> 'city' = 'Barcelona', 'stad uit het groepsboek';
  assert jsonb_array_length(b -> 'items') = 4, 'teamfoto, opdrachtfoto en twee vaste foto''s (geen video, geen andere teams): ' || (b -> 'items')::text;
  assert b #>> '{items,0,path}' like '%/_teamfoto/1.jpg' and (b #>> '{items,0,large}')::boolean, 'teamfoto eerst en groot';
  assert b #>> '{items,0,caption}' = 'Famille Dupont', 'onderschrift teamfoto';
  assert b #>> '{items,1,caption}' = 'Famille Dupont · La fontaine', 'opdracht in de taal van het boek';
  assert b #>> '{items,2,source}' = 'stock' and b #>> '{items,3,source}' = 'stock', 'aangevuld met vaste foto''s van de eigen organisatie';
  assert jsonb_array_length(b -> 'teams') = 2, 'eindstand van de gestarte teams';
  assert b #>> '{teams,0,name}' = 'Kowalscy' and not (b #>> '{teams,0,own}')::boolean, 'ander team: alleen naam en plek';
  assert b #> '{teams,0}' ? 'photos' = false, 'geen foto''s van andere teams';
  assert (b #>> '{teams,1,own}')::boolean and (b #>> '{teams,1,rank}')::int = 2, 'eigen plek';
  assert b ->> 'pdf_path' is null, 'teamboek heeft geen vooraf gemaakte PDF';
  assert b #>> '{closing,url}' = 'https://partner.example/activiteiten', 'slotpagina van de partner';
  assert jsonb_array_length(b -> 'extra_paths') = 2, 'vaste foto''s voor review en vacature';
end $$;

do $$ begin
  perform public.shared_photobook(current_setting('tests.link1')::jsonb ->> 'token', 'AAAA-BBBB-CCCC');
  raise exception 'verkeerd wachtwoord geaccepteerd';
exception when sqlstate '28P01' then null;
end $$;

-- ---------------------------------------------------------------------------
-- Beheerapp: overzicht, taal, delen en nieuwe link
-- ---------------------------------------------------------------------------
select tests.login('c2000000-0000-0000-0000-000000000001');
do $$ begin
  perform public.team_photobooks('5a200000-0000-0000-0000-000000000001');
  raise exception 'speler zag alle teamboeken';
exception when insufficient_privilege then null;
end $$;

select tests.login('a2000000-0000-0000-0000-000000000001');
do $$
declare
  list jsonb := public.team_photobooks('5a200000-0000-0000-0000-000000000001');
begin
  assert jsonb_array_length(list) = 2, 'alleen gestarte teams: ' || list::text;
  assert list #>> '{0,name}' = 'Kowalscy' and list #>> '{0,language}' = 'pl' and (list #>> '{0,photos}')::int = 1, 'Pools gezin eerst (meeste punten)';
  assert (list #>> '{1,photos}')::int = 2, 'video telt niet mee';
end $$;
select public.set_team_photobook_language(:'team1', 'en');
do $$ begin
  perform public.set_team_photobook_language((select team_id from public.team_photobooks limit 1), 'xx');
  raise exception 'onbekende taal geaccepteerd';
exception when sqlstate '22023' then null;
end $$;
select public.share_team_photobook(:'team1', false);
select tests.logout();
do $$ begin
  assert (select language from public.team_photobooks where team_id = (select id from public.teams where name = 'Famille Dupont')) = 'en', 'taal gewijzigd';
  perform public.shared_photobook(current_setting('tests.link1')::jsonb ->> 'token', current_setting('tests.link1')::jsonb ->> 'password');
  raise exception 'niet gedeeld teamboek toch zichtbaar';
exception when no_data_found then null;
end $$;

select tests.login('a2000000-0000-0000-0000-000000000001');
select public.share_team_photobook(:'team1', true);
select public.rotate_team_photobook(:'team1');
select tests.logout();
do $$ begin
  perform public.shared_photobook(current_setting('tests.link1')::jsonb ->> 'token', current_setting('tests.link1')::jsonb ->> 'password');
  raise exception 'oude link werkt nog';
exception when no_data_found then null;
end $$;

select tests.login('b2000000-0000-0000-0000-000000000001');
do $$ begin
  assert not exists (select 1 from public.team_photobooks), 'andere organisatie ziet geen teamboeken';
  perform public.share_team_photobook((select id from public.teams limit 1), true);
  raise exception 'andere organisatie kon delen';
exception when insufficient_privilege then null;
end $$;

-- Een gedeeld teamboek houdt de hunt vast; opruimen haalt het weg.
select tests.logout();
update public.teams set created_at = now() - interval '60 days', started_at = now() - interval '60 days', ended_at = now() - interval '60 days';
update public.sessions set created_at = now() - interval '60 days';
update public.photobooks set shared = false;
do $$ begin
  assert not exists (select 1 from public.expired_sessions(28) where session_id = '5a200000-0000-0000-0000-000000000001'), 'gedeeld teamboek houdt de hunt vast';
end $$;
update public.team_photobooks set shared = false;
do $$ begin
  assert exists (select 1 from public.expired_sessions(28) where session_id = '5a200000-0000-0000-0000-000000000001'), 'zonder gedeeld boek opruimen';
end $$;
select public.anonymize_session('5a200000-0000-0000-0000-000000000001');
do $$ begin
  assert not exists (select 1 from public.team_photobooks), 'teamboeken opgeruimd';
end $$;

\echo Alle tests voor het fotoboek per team geslaagd
rollback;
