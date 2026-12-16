-- Tests voor nieuwsflitsen per variant (migratie 20261216220000).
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
  ('fe000000-0000-0000-0000-000000000001', false),  -- beheerder
  ('fe000000-0000-0000-0000-000000000002', true);   -- spelleider

select tests.login('fe000000-0000-0000-0000-000000000001');
select stub.create_organization('Variant BV') as org \gset
select set_config('tests.org', :'org', false);
reset role;

-- Basisspel → stad Amersfoort → op-maatvariant voor een groep; een hunt op de variant
-- en een hunt op de stad.
insert into public.games (id, org_id, parent_id, layer, slug, settings) values
  ('6fe00000-0000-0000-0000-000000000001', :'org', null, 'base', 'basis',
   '{"news":{"presets":[{"id":"b","icon":"🅱","title":{"nl":"Basis"}}]}}'),
  ('6fe00000-0000-0000-0000-000000000002', :'org', '6fe00000-0000-0000-0000-000000000001', 'city', 'amersfoort', '{}'),
  ('6fe00000-0000-0000-0000-000000000003', :'org', '6fe00000-0000-0000-0000-000000000002', 'client', 'amersfoort-groep', '{}');
insert into public.game_versions (id, game_id, version, package) values
  ('7fe00000-0000-0000-0000-000000000002', '6fe00000-0000-0000-0000-000000000002', 1, '{"languages":["nl"]}'),
  ('7fe00000-0000-0000-0000-000000000003', '6fe00000-0000-0000-0000-000000000003', 1, '{"languages":["nl"]}');
insert into public.sessions (id, org_id, game_version_id, name, join_code, status) values
  ('5fe00000-0000-0000-0000-000000000002', :'org', '7fe00000-0000-0000-0000-000000000002', 'Stad', 'VARST1', 'open'),
  ('5fe00000-0000-0000-0000-000000000003', :'org', '7fe00000-0000-0000-0000-000000000003', 'Groep', 'VARGR1', 'open');

select tests.login('fe000000-0000-0000-0000-000000000001');
select public.leader_code('5fe00000-0000-0000-0000-000000000002') as stadcode \gset
select public.leader_code('5fe00000-0000-0000-0000-000000000003') as groepcode \gset
select tests.login('fe000000-0000-0000-0000-000000000002');
select public.leader_join(:'stadcode', 'Piet');
select public.leader_join(:'groepcode', 'Piet');

-- Zonder eigen lijsten: geen lijst (de app gebruikt de startset); het basisspel telt niet mee.
do $$ begin
  assert public.leader_news('5fe00000-0000-0000-0000-000000000003') -> 'presets' = 'null'::jsonb, 'startset';
end $$;

-- De centrale lijst van de organisatie.
reset role;
insert into public.org_settings (org_id, settings)
values (current_setting('tests.org')::uuid, '{"news":{"presets":[{"id":"c","icon":"📣","title":{"nl":"Centraal"}}]}}');
select tests.login('fe000000-0000-0000-0000-000000000002');
do $$ begin
  assert public.leader_news('5fe00000-0000-0000-0000-000000000003') #>> '{presets,0,title,nl}' = 'Centraal', 'centraal';
  assert public.leader_news('5fe00000-0000-0000-0000-000000000002') #>> '{presets,0,title,nl}' = 'Centraal', 'centraal bij de stad';
end $$;

-- De stad zet een eigen lijst: geldt ook voor de variant erop.
reset role;
update public.games set settings = '{"news":{"presets":[{"id":"s","icon":"🏙","title":{"nl":"Amersfoort"}}]}}'
 where id = '6fe00000-0000-0000-0000-000000000002';
select tests.login('fe000000-0000-0000-0000-000000000002');
do $$ begin
  assert public.leader_news('5fe00000-0000-0000-0000-000000000002') #>> '{presets,0,title,nl}' = 'Amersfoort', 'stad';
  assert public.leader_news('5fe00000-0000-0000-0000-000000000003') #>> '{presets,0,title,nl}' = 'Amersfoort', 'variant volgt de stad';
end $$;

-- De op-maatvariant zet een eigen lijst, ook een lege (geen snelknoppen).
reset role;
update public.games set settings = '{"name":{"nl":"Groep"},"news":{"presets":[]}}'
 where id = '6fe00000-0000-0000-0000-000000000003';
select tests.login('fe000000-0000-0000-0000-000000000002');
do $$ begin
  assert public.leader_news('5fe00000-0000-0000-0000-000000000003') -> 'presets' = '[]'::jsonb, 'eigen lege lijst';
  assert public.leader_news('5fe00000-0000-0000-0000-000000000002') #>> '{presets,0,title,nl}' = 'Amersfoort', 'stad blijft';
end $$;

-- Alleen via leader_news, niet rechtstreeks.
do $$ begin
  perform public.session_news_presets('5fe00000-0000-0000-0000-000000000003');
  raise exception 'session_news_presets rechtstreeks aan te roepen';
exception when insufficient_privilege then null;
end $$;

\echo Alle tests voor nieuwsflitsen per variant geslaagd
rollback;
