-- Tests voor het dashboard: tickets per partner, stad en maand (migratie 20261218170000).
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
  ('db000000-0000-0000-0000-000000000001', 'wij@voorbeeld.nl'),
  ('db000000-0000-0000-0000-000000000002', 'partner@voorbeeld.nl'),
  ('db000000-0000-0000-0000-000000000003', 'ander@voorbeeld.nl');
insert into public.organizations (id, name, is_platform) values
  ('0db00000-0000-0000-0000-000000000001', 'Wij', true),
  ('0db00000-0000-0000-0000-000000000002', 'Partner Midden', false),
  ('0db00000-0000-0000-0000-000000000003', 'Partner Noord', false);
insert into public.memberships values
  ('0db00000-0000-0000-0000-000000000001', 'db000000-0000-0000-0000-000000000001', 'owner'),
  ('0db00000-0000-0000-0000-000000000002', 'db000000-0000-0000-0000-000000000002', 'instructor'),
  ('0db00000-0000-0000-0000-000000000003', 'db000000-0000-0000-0000-000000000003', 'editor');

-- Partner Midden heeft twee steden (Amersfoort en Utrecht) en in Utrecht een op-maatvariant.
insert into public.games (id, org_id, parent_id, layer, slug, settings) values
  ('6db00000-0000-0000-0000-0000000000b0', '0db00000-0000-0000-0000-000000000001', null, 'base', 'the-hunt', '{}'),
  ('6db00000-0000-0000-0000-0000000000c1', '0db00000-0000-0000-0000-000000000001', '6db00000-0000-0000-0000-0000000000b0', 'city', 'stad-amersfoort', '{"name": "Amersfoort"}'),
  ('6db00000-0000-0000-0000-0000000000c2', '0db00000-0000-0000-0000-000000000001', '6db00000-0000-0000-0000-0000000000b0', 'city', 'stad-utrecht', '{"name": "Utrecht"}'),
  ('6db00000-0000-0000-0000-0000000000c3', '0db00000-0000-0000-0000-000000000001', '6db00000-0000-0000-0000-0000000000b0', 'city', 'stad-zwolle', '{"name": "Zwolle"}');
insert into public.games (id, org_id, parent_id, layer, slug, settings) values
  ('6db00000-0000-0000-0000-000000000001', '0db00000-0000-0000-0000-000000000002', '6db00000-0000-0000-0000-0000000000c1', 'partner', 'amersfoort',
   '{"name": {"nl": "The Hunt Amersfoort"}}'),
  ('6db00000-0000-0000-0000-000000000002', '0db00000-0000-0000-0000-000000000002', '6db00000-0000-0000-0000-0000000000c2', 'partner', 'utrecht',
   '{"name": "The Hunt Utrecht"}'),
  ('6db00000-0000-0000-0000-000000000003', '0db00000-0000-0000-0000-000000000002', '6db00000-0000-0000-0000-000000000002', 'client', 'utrecht-bakker',
   '{"name": "Bedrijfsuitje Bakker"}'),
  ('6db00000-0000-0000-0000-000000000004', '0db00000-0000-0000-0000-000000000003', '6db00000-0000-0000-0000-0000000000c3', 'partner', 'zwolle',
   '{"name": "The Hunt Zwolle"}');
insert into public.game_versions (id, game_id, version, package) values
  ('8db00000-0000-0000-0000-000000000001', '6db00000-0000-0000-0000-000000000001', 1, '{}'),
  ('8db00000-0000-0000-0000-000000000002', '6db00000-0000-0000-0000-000000000002', 1, '{}'),
  ('8db00000-0000-0000-0000-000000000003', '6db00000-0000-0000-0000-000000000003', 1, '{}'),
  ('8db00000-0000-0000-0000-000000000004', '6db00000-0000-0000-0000-000000000004', 1, '{}');
-- Een nieuw partnerspel begint uit (schuifje Live); deze partners hebben al getest.
update public.games set live = true where layer = 'partner' and id::text like '6db00000-%';

-- Januari: 2 Amersfoort, 1 Utrecht, 1 op maat (telt bij Utrecht), 1 test. Februari: 1 Amersfoort.
-- 31 januari 23:30 Nederlandse tijd is nog januari.
insert into public.sessions (id, org_id, game_version_id, name, join_code, test_mode, created_at, max_teams) values
  ('5db00000-0000-0000-0000-000000000001', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000001', 'A1', 'DBAAAA', false, '2027-01-05 10:00+01', 4),
  ('5db00000-0000-0000-0000-000000000002', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000001', 'A2', 'DBBBBB', false, '2027-01-31 23:30+01', 2),
  ('5db00000-0000-0000-0000-000000000003', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000002', 'U1', 'DBCCCC', false, '2027-01-10 10:00+01', null),
  ('5db00000-0000-0000-0000-000000000004', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000003', 'U2', 'DBDDDD', false, '2027-01-11 10:00+01', 3),
  ('5db00000-0000-0000-0000-000000000005', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000001', 'Test', 'DBEEEE', true, '2027-01-12 10:00+01', null),
  ('5db00000-0000-0000-0000-000000000006', '0db00000-0000-0000-0000-000000000002', '8db00000-0000-0000-0000-000000000001', 'A3', 'DBFFFF', false, '2027-02-02 10:00+01', null),
  ('5db00000-0000-0000-0000-000000000007', '0db00000-0000-0000-0000-000000000003', '8db00000-0000-0000-0000-000000000004', 'Z1', 'DBGGGG', false, '2027-01-15 10:00+01', null);
insert into public.teams (session_id, name, language, login_order, track, team_code) values
  ('5db00000-0000-0000-0000-000000000001', 'A', 'nl', 1, 1, 'DBT1'),
  ('5db00000-0000-0000-0000-000000000001', 'B', 'nl', 2, 2, 'DBT2'),
  ('5db00000-0000-0000-0000-000000000003', 'C', 'nl', 1, 1, 'DBT3');
-- Een verwijderd ticket telt (net als op de factuur) gewoon mee, bij zijn stad.
delete from public.sessions where id = '5db00000-0000-0000-0000-000000000003';

do $$ begin
  assert (select game_id from public.ticket_ledger where name = 'A1') = '6db00000-0000-0000-0000-000000000001', 'spel vastgelegd';
  assert (select game_id from public.ticket_ledger where name = 'U1') = '6db00000-0000-0000-0000-000000000002', 'spel blijft na verwijderen';
end $$;

-- Wij: alle partners.
select tests.login('db000000-0000-0000-0000-000000000001');
do $$
declare r record;
begin
  select * into r from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')
   where game = 'The Hunt Amersfoort' and month = '2027-01-01';
  assert r.tickets = 2 and r.teams = 2 and r.max_teams = 6 and r.partner = 'Partner Midden', 'Amersfoort januari';
  select * into r from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')
   where game = 'The Hunt Utrecht' and month = '2027-01-01';
  assert r.tickets = 2 and r.teams = 1, 'Utrecht januari, met op maat en het verwijderde ticket';
  assert (select tickets from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')
           where game = 'The Hunt Amersfoort' and month = '2027-02-01') = 1, 'Amersfoort februari';
  assert (select sum(tickets) from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')) = 6, 'totaal zonder test';
  assert (select sum(test_tickets) from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')) = 1, 'testticket apart';
  assert (select test_tickets from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')
           where game = 'The Hunt Amersfoort' and month = '2027-01-01') = 1, 'testticket bij Amersfoort januari';
  assert (select count(distinct org_id) from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01')) = 2, 'beide partners';
end $$;

-- Partner Midden (ook een spelleider): alleen zichzelf.
select tests.login('db000000-0000-0000-0000-000000000002');
do $$
begin
  assert (select sum(tickets) from public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01', '0db00000-0000-0000-0000-000000000002')) = 5, 'eigen tickets';
  begin
    perform public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01');
    assert false, 'alle partners alleen voor het platform';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ticket_stats('2027-01-01 00:00+01', '2027-03-01 00:00+01', '0db00000-0000-0000-0000-000000000003');
    assert false, 'geen andere partner';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
\echo 'Alle tests voor het dashboard geslaagd'
