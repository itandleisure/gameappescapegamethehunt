-- Tests voor partnerspellen (migratie 20261217110000).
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

-- Wij (platform), partner Noord en partner Zuid.
insert into auth.users (id, email) values
  ('ad000000-0000-0000-0000-000000000001', 'wij@voorbeeld.nl'),
  ('ad000000-0000-0000-0000-000000000002', 'noord@voorbeeld.nl'),
  ('ad000000-0000-0000-0000-000000000003', 'zuid@voorbeeld.nl');
insert into public.organizations (id, name, is_platform) values
  ('0ad00000-0000-0000-0000-000000000001', 'Wij', true),
  ('0ad00000-0000-0000-0000-000000000002', 'Partner Noord', false),
  ('0ad00000-0000-0000-0000-000000000003', 'Partner Zuid', false);
insert into public.memberships values
  ('0ad00000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000001', 'owner'),
  ('0ad00000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-000000000002', 'editor'),
  ('0ad00000-0000-0000-0000-000000000003', 'ad000000-0000-0000-0000-000000000003', 'editor');

-- Template met de kaartpuzzel (partner mag aanpassen), de morse (klant mag) en een gewone opdracht.
insert into public.games (id, org_id, layer, slug) values
  ('6ad00000-0000-0000-0000-000000000001', '0ad00000-0000-0000-0000-000000000001', 'base', 'hunt');
insert into public.tasks (id, game_id, key, points) values
  ('7ad00000-0000-0000-0000-000000000001', '6ad00000-0000-0000-0000-000000000001', 'puzzel-4', 100),
  ('7ad00000-0000-0000-0000-000000000002', '6ad00000-0000-0000-0000-000000000001', 'puzzel-morse', 100),
  ('7ad00000-0000-0000-0000-000000000003', '6ad00000-0000-0000-0000-000000000001', 'start', 0);
insert into public.overridable_fields (game_id, task_id, field, layers) values
  ('6ad00000-0000-0000-0000-000000000001', '7ad00000-0000-0000-0000-000000000001', 'answer', array['partner']::public.game_layer[]),
  ('6ad00000-0000-0000-0000-000000000001', '7ad00000-0000-0000-0000-000000000001', 'body', array['partner']::public.game_layer[]),
  ('6ad00000-0000-0000-0000-000000000001', '7ad00000-0000-0000-0000-000000000002', 'hints', array['client']::public.game_layer[]);
insert into public.base_versions (game_id, version, snapshot) values
  ('6ad00000-0000-0000-0000-000000000001', 1, '{}'),
  ('6ad00000-0000-0000-0000-000000000001', 2, '{}'),
  ('6ad00000-0000-0000-0000-000000000001', 3, '{}');
insert into public.games (id, org_id, parent_id, layer, slug, base_version, languages) values
  ('6ad00000-0000-0000-0000-000000000002', '0ad00000-0000-0000-0000-000000000001', '6ad00000-0000-0000-0000-000000000001', 'city', 'hunt-groningen', 2, array['nl', 'en']);
insert into public.task_locations (game_id, task_id, lat, lng, radius) values
  ('6ad00000-0000-0000-0000-000000000002', '7ad00000-0000-0000-0000-000000000001', 53.2, 6.56, 25);

-- Wij maken het partnerspel voor Noord.
select tests.login('ad000000-0000-0000-0000-000000000001');
select public.create_partner_game('0ad00000-0000-0000-0000-000000000002', '6ad00000-0000-0000-0000-000000000002', 'The Hunt Groningen – Noord') as pg \gset
select set_config('tests.pg', :'pg', false);
do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert (select layer from public.games where id = v_pg) = 'partner', 'partnerspel aangemaakt';
  assert (select org_id from public.games where id = v_pg) = '0ad00000-0000-0000-0000-000000000002', 'van de partner';
  assert (select base_version from public.games where id = v_pg) = 2, 'begint op de versie van de stad';
  assert not (select live from public.games where id = v_pg), 'begint uit (eerst testen)';
  assert (select settings #>> '{name,en}' from public.games where id = v_pg) = 'The Hunt Groningen – Noord', 'naam in elke taal';
  assert exists (select 1 from public.game_shares where game_id = '6ad00000-0000-0000-0000-000000000002' and org_id = '0ad00000-0000-0000-0000-000000000002'),
    'stad meteen gedeeld';
  assert (select count(*) from public.games where id = v_pg) = 1, 'wij zien het partnerspel';
  -- Delen stoppen kan pas als het partnerspel weg is.
  begin
    delete from public.game_shares where game_id = '6ad00000-0000-0000-0000-000000000002' and org_id = '0ad00000-0000-0000-0000-000000000002';
    raise exception 'stad niet meer gedeeld terwijl er een partnerspel op staat';
  exception when foreign_key_violation then null;
  end;
  -- Een platformspel kan geen partnerspel worden.
  begin
    perform public.create_partner_game('0ad00000-0000-0000-0000-000000000001', '6ad00000-0000-0000-0000-000000000002', 'Eigen');
    raise exception 'partnerspel voor het platform zelf';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Partner Noord past zijn spel aan.
select tests.login('ad000000-0000-0000-0000-000000000002');
do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert (select count(*) from public.games) = 3, 'partner ziet template, stad en zijn partnerspel';
  -- Kaartpuzzel: ander antwoord en andere tekst.
  insert into public.overrides (game_id, task_id, field, value)
  values (v_pg, '7ad00000-0000-0000-0000-000000000001', 'answer', '{"type":"text","accepted":["noord"]}');
  insert into public.translations (game_id, entity, entity_id, field, lang, text)
  values (v_pg, 'task', 'puzzel-4', 'body', 'nl', 'Zoek de toren'),
         (v_pg, 'task', 'puzzel-4', 'option.0', 'nl', 'Optie hoort bij het antwoord');
  -- Morse: wat een klant mag, mag een partner ook.
  insert into public.translations (game_id, entity, entity_id, field, lang, text)
  values (v_pg, 'task', 'puzzel-morse', 'hint.0', 'nl', 'Eigen hint');
  -- Niet opengezet: punten en de startopdracht.
  begin
    insert into public.overrides (game_id, task_id, field, value) values (v_pg, '7ad00000-0000-0000-0000-000000000003', 'points', '5');
    raise exception 'niet-opengezet veld aangepast';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.translations (game_id, entity, entity_id, field, lang, text) values (v_pg, 'task', 'start', 'body', 'nl', 'x');
    raise exception 'niet-opengezette tekst aangepast';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.task_locations (game_id, task_id, lat, lng, radius) values (v_pg, '7ad00000-0000-0000-0000-000000000001', 53, 6, 25);
    raise exception 'partner verplaatste een locatie';
  exception when insufficient_privilege then null;
  end;
  -- Geen stad onder een partnerspel.
  begin
    insert into public.games (org_id, parent_id, layer, slug) values ('0ad00000-0000-0000-0000-000000000002', v_pg, 'city', 'x');
    raise exception 'stad onder een partnerspel';
  exception when insufficient_privilege then null;
  end;
  -- Op maat op het eigen partnerspel kan wel.
  insert into public.games (org_id, parent_id, layer, slug) values ('0ad00000-0000-0000-0000-000000000002', v_pg, 'client', 'noord-bedrijfsuitje');

  -- Templateversie: niet hoger dan de stad (2), wel lager.
  begin
    perform public.set_partner_template_version(v_pg, 3);
    raise exception 'hoger dan de stad';
  exception when sqlstate 'P0008' then null;
  end;
  perform public.set_partner_template_version(v_pg, 1);
  assert (select base_version from public.games where id = v_pg) = 1, 'terug naar versie 1';
  assert public.effective_base_version(v_pg) = 1, 'het partnerspel bepaalt de versie';
end $$;

-- Partner Zuid ziet niets van Noord en kan het niet aanpassen.
select tests.login('ad000000-0000-0000-0000-000000000003');
do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert (select count(*) from public.games) = 0, 'Zuid ziet geen spellen';
  assert (select count(*) from public.game_changes) = 0, 'Zuid ziet het log van Noord niet';
  begin
    perform public.set_partner_template_version(v_pg, 2);
    raise exception 'Zuid paste Noord aan';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Publiceren en terugzetten.
select tests.login('ad000000-0000-0000-0000-000000000002');
do $$
declare
  v_pg uuid := current_setting('tests.pg')::uuid;
  v1 public.game_versions;
  v2 public.game_versions;
  v3 public.game_versions;
begin
  v1 := public.publish_game_version(v_pg, '{"tasks":[],"languages":["nl"],"defaultLanguage":"nl","name":{"nl":"een"}}', 'goed');
  assert v1.snapshot is not null, 'aanpassingen bewaard bij publiceren';
  -- Versie 2 is niet goed: ander antwoord, tekst weg, en naar templateversie 2.
  update public.overrides set value = '{"type":"text","accepted":["fout"]}' where game_id = v_pg;
  delete from public.translations where game_id = v_pg and field = 'body';
  perform public.set_partner_template_version(v_pg, 2);
  v2 := public.publish_game_version(v_pg, '{"tasks":[],"languages":["nl"],"defaultLanguage":"nl","name":{"nl":"twee"}}');
  v3 := public.restore_game_version(v1.id);
  assert v3.version = 3 and v3.restored_from = 1, 'terugzetten wordt versie 3, op basis van 1';
  assert v3.package #>> '{name,nl}' = 'een' and (v3.package ->> 'version')::int = 3, 'het pakket van versie 1';
  assert v3.note = 'goed', 'notitie van versie 1';
  assert (select value #>> '{accepted,0}' from public.overrides where game_id = v_pg) = 'noord', 'antwoord terug';
  assert (select text from public.translations where game_id = v_pg and field = 'body') = 'Zoek de toren', 'tekst terug';
  assert (select base_version from public.games where id = v_pg) = 1, 'templateversie terug';
  assert (select count(*) from public.game_versions where game_id = v_pg) = 3, 'versie 2 blijft in de lijst';
end $$;

-- Minimumversie: wij zetten 2 als minimum; tickets op versie 1 kunnen niet meer.
reset role;
update public.games set partner_min_version = 2 where id = '6ad00000-0000-0000-0000-000000000001';
select tests.login('ad000000-0000-0000-0000-000000000002');
do $$
declare
  v_pg uuid := current_setting('tests.pg')::uuid;
  v_version uuid := (select id from public.game_versions where game_id = v_pg and version = 3);
begin
  -- De partner heeft getest en zet het spel live.
  update public.games set live = true where id = v_pg;
  assert (select live from public.games where id = v_pg), 'partner zet zelf live';
  begin
    insert into public.sessions (org_id, game_version_id, name, join_code)
    values ('0ad00000-0000-0000-0000-000000000002', v_version, 'Te oud', 'OUD001');
    raise exception 'ticket onder de minimumversie';
  exception when sqlstate 'P0008' then null;
  end;
  perform public.set_partner_template_version(v_pg, 2);
  begin
    perform public.set_partner_template_version(v_pg, 1);
    raise exception 'onder het minimum gezet';
  exception when sqlstate 'P0008' then null;
  end;
  insert into public.sessions (org_id, game_version_id, name, join_code)
  values ('0ad00000-0000-0000-0000-000000000002', v_version, 'Bedrijfsuitje', 'NRD001');
  -- Een templateversie waar nog een partnerspel op draait, blijft staan.
  reset role;
  begin
    delete from public.base_versions where game_id = '6ad00000-0000-0000-0000-000000000001' and version = 2;
    raise exception 'versie in gebruik verwijderd';
  exception when foreign_key_violation then null;
  end;
end $$;

-- Wijzigingenlog: Noord en wij zien wat er gebeurd is.
select tests.login('ad000000-0000-0000-0000-000000000002');
do $$
declare v_pg uuid := current_setting('tests.pg')::uuid;
begin
  assert exists (select 1 from public.game_changes where game_id = v_pg and kind = 'created'), 'aangemaakt';
  assert exists (select 1 from public.game_changes where game_id = v_pg and kind = 'texts'
                 and summary -> 'entries' @> '[{"k":"puzzel-4 · body","lang":"nl","new":"Zoek de toren"}]'), 'tekst met oude en nieuwe waarde';
  assert exists (select 1 from public.game_changes where game_id = v_pg and kind = 'fields'), 'antwoord aangepast';
  assert exists (select 1 from public.game_changes where game_id = v_pg and kind = 'template_version'
                 and summary = '{"old":2,"new":1}'), 'overgestapt naar een andere templateversie';
  assert (select count(*) from public.game_changes where game_id = v_pg and kind = 'published') = 2, 'twee keer gepubliceerd';
  assert exists (select 1 from public.game_changes where game_id = v_pg and kind = 'restored' and (summary ->> 'from')::int = 1), 'teruggezet';
  assert exists (select 1 from public.game_changes where kind = 'ticket_created' and summary ->> 'name' = 'Bedrijfsuitje'), 'ticket gelogd';
  assert (select email from public.game_changes where game_id = v_pg and kind = 'published' limit 1) = 'noord@voorbeeld.nl', 'met wie';
  -- Niemand kan het log aanpassen.
  begin
    update public.game_changes set kind = 'x';
    raise exception 'log aangepast';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.game_changes;
    raise exception 'log verwijderd';
  exception when insufficient_privilege then null;
  end;
end $$;
select tests.login('ad000000-0000-0000-0000-000000000001');
do $$ begin
  assert (select count(*) from public.game_changes where org_id = '0ad00000-0000-0000-0000-000000000002') > 5, 'wij zien het log van de partner';
end $$;

-- Fysieke puzzels: de partner leest onze puzzels (de stad kan ze gekozen hebben) en ziet welke aangeboden zijn.
reset role;
insert into public.puzzles (org_id, name, answer, partner_offer, partner_note) values
  ('0ad00000-0000-0000-0000-000000000001', 'Cryptex', '{"type":"text","accepted":["x"]}', true, '€ 25 per tas'),
  ('0ad00000-0000-0000-0000-000000000001', 'Geheim', '{"type":"text","accepted":["y"]}', false, null);
select tests.login('ad000000-0000-0000-0000-000000000002');
do $$ begin
  assert (select count(*) from public.puzzles) = 2, 'partner leest de puzzels van de stad';
  assert (select count(*) from public.puzzles where partner_offer) = 1, 'een daarvan is aangeboden';
  assert (select partner_note from public.puzzles where partner_offer) = '€ 25 per tas', 'met de kosten';
  update public.puzzles set name = 'gekaapt';
  assert not exists (select 1 from public.puzzles where name = 'gekaapt'), 'partner past onze puzzels niet aan';
end $$;
select tests.login('ad000000-0000-0000-0000-000000000003');
do $$ begin
  assert (select count(*) from public.puzzles) = 0, 'partner zonder gedeelde stad ziet geen puzzels';
end $$;

rollback;
\echo 'Alle tests voor partnerspellen geslaagd'
