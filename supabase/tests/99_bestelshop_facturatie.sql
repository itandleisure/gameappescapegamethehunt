-- Tests voor de bestelshop en facturatie (migratie 20261217120000).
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
  ('bf000000-0000-0000-0000-000000000001', 'wij@voorbeeld.nl'),
  ('bf000000-0000-0000-0000-000000000002', 'amersfoort@voorbeeld.nl'),
  ('bf000000-0000-0000-0000-000000000003', 'zwolle@voorbeeld.nl');
insert into public.organizations (id, name, is_platform) values
  ('0bf00000-0000-0000-0000-000000000001', 'Wij', true),
  ('0bf00000-0000-0000-0000-000000000002', 'Partner Amersfoort', false),
  ('0bf00000-0000-0000-0000-000000000003', 'Partner Zwolle', false);
insert into public.memberships values
  ('0bf00000-0000-0000-0000-000000000001', 'bf000000-0000-0000-0000-000000000001', 'owner'),
  ('0bf00000-0000-0000-0000-000000000002', 'bf000000-0000-0000-0000-000000000002', 'editor'),
  ('0bf00000-0000-0000-0000-000000000003', 'bf000000-0000-0000-0000-000000000003', 'editor');

-- Spel van Amersfoort met een gepubliceerde versie.
insert into public.games (id, org_id, layer, slug, settings) values
  ('6bf00000-0000-0000-0000-000000000001', '0bf00000-0000-0000-0000-000000000002', 'base', 'hunt-amersfoort',
   '{"name": {"nl": "The Hunt Amersfoort"}}');
insert into public.game_versions (id, game_id, version, package) values
  ('8bf00000-0000-0000-0000-000000000001', '6bf00000-0000-0000-0000-000000000001', 1, '{}');

-- Tickets: twee in december (één test), één in november, één verwijderd in december.
insert into public.sessions (id, org_id, game_version_id, name, join_code, test_mode, created_at, max_teams) values
  ('5bf00000-0000-0000-0000-000000000001', '0bf00000-0000-0000-0000-000000000002', '8bf00000-0000-0000-0000-000000000001', 'Uitje Bakker', 'BFAAAA', false, '2026-12-03', 4),
  ('5bf00000-0000-0000-0000-000000000002', '0bf00000-0000-0000-0000-000000000002', '8bf00000-0000-0000-0000-000000000001', 'Proefrondje', 'BFBBBB', true, '2026-12-04', null),
  ('5bf00000-0000-0000-0000-000000000003', '0bf00000-0000-0000-0000-000000000002', '8bf00000-0000-0000-0000-000000000001', 'November', 'BFCCCC', false, '2026-11-20', null),
  ('5bf00000-0000-0000-0000-000000000004', '0bf00000-0000-0000-0000-000000000002', '8bf00000-0000-0000-0000-000000000001', 'Weg', 'BFDDDD', false, '2026-12-10', null);
insert into public.teams (session_id, name, language, login_order, track, team_code) values
  ('5bf00000-0000-0000-0000-000000000001', 'A', 'nl', 1, 1, 'BFT1'),
  ('5bf00000-0000-0000-0000-000000000001', 'B', 'nl', 2, 2, 'BFT2');
delete from public.sessions where id = '5bf00000-0000-0000-0000-000000000004';

do $$ begin
  assert (select count(*) from public.ticket_ledger) = 4, 'elk ticket van een partner in de lijst';
  assert (select teams from public.ticket_ledger where session_id = '5bf00000-0000-0000-0000-000000000001') = 2, 'teams geteld';
  assert (select game_name from public.ticket_ledger where session_id = '5bf00000-0000-0000-0000-000000000001') = 'The Hunt Amersfoort', 'spelnaam';
  assert (select count(*) from public.ticket_ledger where session_id is null and deleted_at is not null) = 1, 'verwijderd ticket blijft staan';
end $$;

-- Prijslijst: alleen wij.
select tests.login('bf000000-0000-0000-0000-000000000001');
insert into public.shop_items (id, name, kind, price_cents, sort) values
  ('9bf00000-0000-0000-0000-000000000001', 'Complete tas', 'bag', 45000, 1),
  ('9bf00000-0000-0000-0000-000000000002', 'Morsecodepuzzel', 'puzzle', 2500, 2),
  ('9bf00000-0000-0000-0000-000000000003', 'Oud artikel', 'other', 100, 3);
update public.shop_items set active = false where id = '9bf00000-0000-0000-0000-000000000003';
select public.set_ticket_price('0bf00000-0000-0000-0000-000000000002', 3500);

select tests.login('bf000000-0000-0000-0000-000000000002');
do $$
declare v jsonb;
begin
  assert (select count(*) from public.shop_items) = 2, 'partner ziet alleen actieve artikelen';
  update public.shop_items set price_cents = 1;
  assert not exists (select 1 from public.shop_items where price_cents = 1), 'partner past geen prijzen aan';
  begin
    perform public.set_ticket_price('0bf00000-0000-0000-0000-000000000002', 1);
    raise exception 'partner zette eigen ticketprijs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.place_shop_order('0bf00000-0000-0000-0000-000000000002',
      '[{"item": "9bf00000-0000-0000-0000-000000000003", "quantity": 1}]');
    raise exception 'inactief artikel besteld';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.place_shop_order('0bf00000-0000-0000-0000-000000000003',
      '[{"item": "9bf00000-0000-0000-0000-000000000002", "quantity": 1}]');
    raise exception 'besteld voor een andere partner';
  exception when insufficient_privilege then null;
  end;
  v := public.place_shop_order('0bf00000-0000-0000-0000-000000000002',
    '[{"item": "9bf00000-0000-0000-0000-000000000002", "quantity": 2, "note": "Engelse versie"},
      {"item": "9bf00000-0000-0000-0000-000000000001", "quantity": 1}]', 'Graag voor vrijdag');
  assert (v ->> 'number')::int >= 1001, 'bestelnummer';
  assert (select count(*) from public.shop_order_lines) = 2, 'twee regels';
  assert (select unit_price_cents from public.shop_order_lines where kind = 'puzzle') = 2500, 'prijs vastgelegd';
  assert (select created_by_email from public.shop_orders) = 'amersfoort@voorbeeld.nl', 'besteller onthouden';

  -- Nog een bestelling, die de partner zelf annuleert; daarna niet terug te zetten.
  v := public.place_shop_order('0bf00000-0000-0000-0000-000000000002', '[{"item": "9bf00000-0000-0000-0000-000000000002", "quantity": 1}]');
  perform set_config('tests.second', v ->> 'id', false);
  perform public.set_shop_order_status((v ->> 'id')::uuid, 'cancelled');
  begin
    perform public.set_shop_order_status((v ->> 'id')::uuid, 'new');
    raise exception 'partner zette status terug';
  exception when insufficient_privilege then null;
  end;

  -- Factuuradres zelf invullen.
  perform public.save_billing_address('0bf00000-0000-0000-0000-000000000002',
    '{"company": "Amersfoort Events BV", "address": "Hof 1", "postcode": "3811 CJ", "city": "Amersfoort", "ticket_price_cents": 1}');
  assert (select ticket_price_cents from public.partner_billing) = 3500, 'ticketprijs blijft van ons';
  assert (select company from public.partner_billing) = 'Amersfoort Events BV', 'adres opgeslagen';

  -- Eigen overzicht wel, dat van alle partners niet.
  assert (select count(*) from public.billing_overview('2026-12-01', '2027-01-01')) = 0, 'geen overzicht van alle partners';
  v := public.billing_detail('0bf00000-0000-0000-0000-000000000002', '2026-12-01', '2027-01-01');
  assert jsonb_array_length(v -> 'tickets') = 2, 'eigen tickets (zonder test)';
end $$;

select tests.login('bf000000-0000-0000-0000-000000000003');
do $$ begin
  assert (select count(*) from public.shop_orders) = 0, 'Zwolle ziet de bestellingen van Amersfoort niet';
  assert (select count(*) from public.ticket_ledger) = 0, 'Zwolle ziet de tickets van Amersfoort niet';
  assert (select count(*) from public.partner_billing) = 0, 'Zwolle ziet het adres van Amersfoort niet';
  begin
    perform public.billing_detail('0bf00000-0000-0000-0000-000000000002', '2026-12-01', '2027-01-01');
    raise exception 'Zwolle las de factuur van Amersfoort';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_billing_address('0bf00000-0000-0000-0000-000000000002', '{"company": "gekaapt"}');
    raise exception 'Zwolle paste het adres van Amersfoort aan';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Wij: overzicht december.
select tests.login('bf000000-0000-0000-0000-000000000001');
do $$
declare r record; v jsonb;
begin
  select * into r from public.billing_overview('2026-12-01', '2027-01-01') where name = 'Partner Amersfoort';
  assert r.tickets = 2, 'december: Bakker en het verwijderde ticket, niet de test';
  assert r.teams = 2, 'teams';
  assert r.orders = 1 and r.items = 3, 'geannuleerde bestelling telt niet';
  assert r.items_cents = 2 * 2500 + 45000, 'bedrag artikelen';
  assert r.ticket_price_cents = 3500, 'ticketprijs';
  assert r.address_complete, 'adres compleet';
  assert (select count(*) from public.billing_overview('2026-12-01', '2027-01-01')) = 2, 'beide partners, niet wijzelf';

  -- Verwijderd ticket niet factureren.
  perform public.set_ticket_excluded((select id from public.ticket_ledger where session_id is null), true);
  assert (select tickets from public.billing_overview('2026-12-01', '2027-01-01') where name = 'Partner Amersfoort') = 1, 'uitgezet ticket telt niet';
  v := public.billing_detail('0bf00000-0000-0000-0000-000000000002', '2026-12-01', '2027-01-01');
  assert jsonb_array_length(v -> 'tickets') = 2 and jsonb_array_length(v -> 'lines') = 2, 'detail';
  assert (select count(*) from jsonb_array_elements(v -> 'tickets') t where (t ->> 'excluded')::boolean) = 1, 'uitgezet zichtbaar';

  perform public.set_shop_order_status((select id from public.shop_orders where status = 'new'), 'sent');
  assert (select count(*) from public.shop_orders where status = 'sent') = 1, 'status gezet';
  -- Een prijswijziging verandert oude bestellingen niet.
  update public.shop_items set price_cents = 9999 where kind = 'puzzle';
  assert (select items_cents from public.billing_overview('2026-12-01', '2027-01-01') where name = 'Partner Amersfoort') = 50000, 'oude prijs blijft';
end $$;

rollback;
\echo 'Alle tests voor de bestelshop en facturatie geslaagd'
