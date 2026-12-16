-- Tests voor wie de nieuwsflitsen aanpast (migratie 20261216233000).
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

insert into auth.users (id, email, is_anonymous) values
  ('fc000000-0000-0000-0000-000000000001', 'anna@voorbeeld.nl', false),
  ('fc000000-0000-0000-0000-000000000002', 'bram@voorbeeld.nl', false),
  ('fc000000-0000-0000-0000-000000000003', 'buiten@voorbeeld.nl', false);

select tests.login('fc000000-0000-0000-0000-000000000001');
select stub.create_organization('Wie BV') as org \gset
select set_config('tests.org', :'org', false);
reset role;
insert into public.memberships (org_id, user_id, role) values (:'org', 'fc000000-0000-0000-0000-000000000002', 'editor');
insert into public.games (id, org_id, parent_id, layer, slug) values
  ('6fc00000-0000-0000-0000-000000000001', :'org', null, 'base', 'wie-basis'),
  ('6fc00000-0000-0000-0000-000000000002', :'org', '6fc00000-0000-0000-0000-000000000001', 'city', 'wie-stad');

-- Anna past de centrale lijst aan, daarna de automatische flitsen.
select tests.login('fc000000-0000-0000-0000-000000000001');
insert into public.org_settings (org_id, settings) values (:'org', '{"news":{"presets":[{"id":"a","icon":"📣","title":{"nl":"A"}}]}}');
update public.org_settings set settings = '{"news":{"presets":[{"id":"a","icon":"📣","title":{"nl":"A"}}],"auto":{"puzzle":false}},"tickets":{"x":1}}' where org_id = :'org';
-- Iets anders dan de nieuwsflitsen: geen regel.
update public.org_settings set settings = settings || '{"tickets":{"x":2}}' where org_id = :'org';

-- Bram zet eigen snelknoppen voor de stad aan, past ze aan en zet ze uit.
select tests.login('fc000000-0000-0000-0000-000000000002');
update public.games set settings = '{"news":{"presets":[]}}' where id = '6fc00000-0000-0000-0000-000000000002';
update public.games set settings = '{"news":{"presets":[{"id":"s","icon":"🏙","title":{"nl":"S"}}]}}' where id = '6fc00000-0000-0000-0000-000000000002';
update public.games set settings = '{"name":{"nl":"Stad"},"news":{"presets":[{"id":"s","icon":"🏙","title":{"nl":"S"}}]}}' where id = '6fc00000-0000-0000-0000-000000000002';
update public.games set settings = '{"name":{"nl":"Stad"}}' where id = '6fc00000-0000-0000-0000-000000000002';

do $$
declare
  c text;
begin
  select string_agg(coalesce(game_id::text, 'centraal') || ':' || email || ':' || array_to_string(changes, '+'), ' | ' order by id) into c
    from public.news_changes;
  assert c = 'centraal:anna@voorbeeld.nl:presets | centraal:anna@voorbeeld.nl:auto'
    || ' | 6fc00000-0000-0000-0000-000000000002:bram@voorbeeld.nl:own_on'
    || ' | 6fc00000-0000-0000-0000-000000000002:bram@voorbeeld.nl:own_changed'
    || ' | 6fc00000-0000-0000-0000-000000000002:bram@voorbeeld.nl:own_off', c;
end $$;

-- Terug naar de startset.
select tests.login('fc000000-0000-0000-0000-000000000001');
update public.org_settings set settings = settings - 'news' || '{"news":{"auto":{"puzzle":false}}}' where org_id = :'org';
do $$ begin
  assert (select changes from public.news_changes order by id desc limit 1) = array['presets_default'], 'startset';
end $$;

-- Buitenstaander ziet niets, en niemand kan de geschiedenis aanpassen.
select tests.login('fc000000-0000-0000-0000-000000000003');
do $$ begin
  assert (select count(*) from public.news_changes) = 0, 'buitenstaander ziet niets';
end $$;
select tests.login('fc000000-0000-0000-0000-000000000001');
do $$ begin
  begin
    delete from public.news_changes;
    raise exception 'geschiedenis gewist';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.log_news_change(current_setting('tests.org')::uuid, null, array['presets']);
    raise exception 'zelf een regel geschreven';
  exception when insufficient_privilege then null;
  end;
end $$;

\echo Alle tests voor wie de nieuwsflitsen aanpast geslaagd
rollback;
