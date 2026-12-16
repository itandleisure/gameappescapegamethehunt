-- =============================================================================
-- Fotoboek in 25 talen, per team en met een slotpagina voor partners
--
-- 1. Talen: een fotoboek kan in elke taal van het spel (25), niet alleen in de
--    6 talen van de beheerapp.
-- 2. Fotoboek per team: bij losse boekingen (gezinnen via TripAdvisor of
--    GetYourGuide) krijgt elk team een eigen fotoboek, in de taal die het team
--    in de app koos. Daarin alleen de eigen foto's (plus de vaste foto's van de
--    organisatie), de eigen cijfers en de eindstand met alleen teamnamen.
--    - sessions.photobook_per_team: per hunt aan of uit; null volgt de
--      instelling van de organisatie (org_settings photobook.per_team).
--    - team_photobooks: link, wachtwoord, taal en einddatum per team. Het
--      boek zelf wordt bij het openen samengesteld uit de foto's van het team,
--      dus het staat meteen klaar en groeit mee met later geüploade foto's.
--    - my_team_photobook(team): de link voor het team zelf (eindscherm van de
--      app); team_photobooks(sessie): het overzicht voor de beheerapp.
-- 3. Slotpagina van een partner: org_settings photobook.closing
--    { enabled, url }. shared_photobook geeft hem mee, met naam en logo.
-- shared_photobook(token, wachtwoord) werkt voor beide soorten links.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Talen
-- -----------------------------------------------------------------------------

create function public.book_languages()
returns text[]
language sql immutable set search_path = ''
as $$
  select array['nl', 'en', 'de', 'fr', 'es', 'it', 'pt', 'da', 'sv', 'no', 'fi', 'pl', 'cs', 'sk', 'hu',
               'ro', 'bg', 'el', 'hr', 'sl', 'et', 'lv', 'lt', 'ga', 'mt']
$$;
grant execute on function public.book_languages() to authenticated, service_role;

alter table public.photobooks drop constraint if exists photobooks_language_check;
alter table public.photobooks add constraint photobooks_language_check check (language = any (public.book_languages()));

-- -----------------------------------------------------------------------------
-- 2. Fotoboek per team
-- -----------------------------------------------------------------------------

alter table public.sessions add column photobook_per_team boolean;
comment on column public.sessions.photobook_per_team is
  'Fotoboek per team (losse boekingen) in plaats van één voor de groep; null = de instelling van de organisatie.';

create function public.session_photobook_per_team(p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    s.photobook_per_team,
    case when jsonb_typeof(o.settings #> '{photobook,per_team}') = 'boolean' then (o.settings #>> '{photobook,per_team}')::boolean end,
    false)
  from public.sessions s left join public.org_settings o on o.org_id = s.org_id
  where s.id = p_session
$$;
revoke execute on function public.session_photobook_per_team(uuid) from public, anon;
grant execute on function public.session_photobook_per_team(uuid) to authenticated, service_role;

-- Aan, uit of (null) terug naar de instelling van de organisatie.
create function public.set_photobook_per_team(p_session uuid, p_value boolean)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.can_watch_session(p_session) then
    raise exception 'geen toegang tot deze sessie' using errcode = '42501';
  end if;
  update public.sessions set photobook_per_team = p_value where id = p_session;
  return public.session_photobook_per_team(p_session);
end;
$$;
revoke execute on function public.set_photobook_per_team(uuid, boolean) from public, anon;
grant execute on function public.set_photobook_per_team(uuid, boolean) to authenticated;

create table public.team_photobooks (
  team_id uuid primary key references public.teams (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  language text not null check (language = any (public.book_languages())),
  share_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  share_password text not null default public.photobook_password(),
  shared boolean not null default true,
  shared_until timestamptz,
  created_at timestamptz not null default now()
);
create index team_photobooks_session_idx on public.team_photobooks (session_id);

-- Alleen lezen via de functies hieronder; de beheerapp ziet de rijen van haar hunts.
alter table public.team_photobooks enable row level security;
create policy team_photobooks_select on public.team_photobooks for select to authenticated
  using (public.can_watch_session(session_id));
grant select on public.team_photobooks to authenticated;

-- Het fotoboek van een team, aangemaakt als het er nog niet is: in de taal van
-- het team (Engels als die taal geen fototaal is), gedeeld voor de ingestelde
-- termijn vanaf nu. Alleen voor gestarte teams van een hunt met fotoboek per team.
create function public.ensure_team_photobook(p_team uuid)
returns public.team_photobooks
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.team_photobooks;
  v_team public.teams;
begin
  select * into v_row from public.team_photobooks where team_id = p_team;
  if v_row.team_id is not null then
    return v_row;
  end if;
  select * into v_team from public.teams where id = p_team;
  if v_team.id is null or v_team.started_at is null or not public.session_photobook_per_team(v_team.session_id) then
    return null;
  end if;
  insert into public.team_photobooks (team_id, session_id, language, shared_until)
  select v_team.id, v_team.session_id,
         case when v_team.language = any (public.book_languages()) then v_team.language else 'en' end,
         now() + make_interval(days => public.photobook_share_days(s.org_id))
  from public.sessions s where s.id = v_team.session_id
  on conflict (team_id) do nothing;
  select * into v_row from public.team_photobooks where team_id = p_team;
  return v_row;
end;
$$;
revoke execute on function public.ensure_team_photobook(uuid) from public, anon, authenticated;

-- Voor het team zelf (eindscherm van de app): link en wachtwoord, of null als
-- de hunt geen fotoboek per team heeft of het niet (meer) te zien is.
create function public.my_team_photobook(p_team uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.team_photobooks;
begin
  if not public.is_team_member(p_team) then
    raise exception 'geen lid van dit team' using errcode = '42501';
  end if;
  v_row := public.ensure_team_photobook(p_team);
  if v_row.team_id is null or not v_row.shared or (v_row.shared_until is not null and v_row.shared_until < now()) then
    return null;
  end if;
  return jsonb_build_object('token', v_row.share_token, 'password', v_row.share_password,
                            'language', v_row.language, 'shared_until', v_row.shared_until);
end;
$$;
revoke execute on function public.my_team_photobook(uuid) from public, anon;
grant execute on function public.my_team_photobook(uuid) to authenticated;

-- Voor de beheerapp: de fotoboeken van alle gestarte teams (ontbrekende worden
-- aangemaakt), met plek, aantal foto's en telefoonnummer om de link te sturen.
create function public.team_photobooks(p_session uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_team uuid;
begin
  if not public.can_watch_session(p_session) then
    raise exception 'geen toegang tot deze sessie' using errcode = '42501';
  end if;
  if not public.session_photobook_per_team(p_session) then
    return '[]'::jsonb;
  end if;
  for v_team in select id from public.teams where session_id = p_session and started_at is not null loop
    perform public.ensure_team_photobook(v_team);
  end loop;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'team_id', b.team_id, 'name', r ->> 'name', 'rank', (r ->> 'rank')::int,
             'language', b.language, 'share_token', b.share_token, 'share_password', b.share_password,
             'shared', b.shared, 'shared_until', b.shared_until,
             'photos', (select count(*) from public.photos ph where ph.team_id = b.team_id and ph.path !~* '\.(mp4|mov|m4v)$'),
             'phone', (select c.phone from public.team_contacts c where c.team_id = b.team_id))
           order by (r ->> 'rank')::int, r ->> 'name')
    from public.team_photobooks b
    join jsonb_array_elements(public.build_session_results(p_session) -> 'teams') r on (r ->> 'id')::uuid = b.team_id
    where b.session_id = p_session
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.team_photobooks(uuid) from public, anon;
grant execute on function public.team_photobooks(uuid) to authenticated;

-- Delen aan of uit; aanzetten (of verlengen) geeft de ingestelde termijn vanaf nu.
create function public.share_team_photobook(p_team uuid, p_shared boolean)
returns timestamptz
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_session uuid := public.team_session(p_team);
  v_until timestamptz;
begin
  if v_session is null or not public.can_watch_session(v_session) then
    raise exception 'geen toegang tot deze sessie' using errcode = '42501';
  end if;
  if p_shared then
    select now() + make_interval(days => public.photobook_share_days(s.org_id)) into v_until
    from public.sessions s where s.id = v_session;
  end if;
  update public.team_photobooks set shared = p_shared, shared_until = v_until where team_id = p_team;
  if not found then
    raise exception 'fotoboek niet gevonden' using errcode = 'P0002';
  end if;
  return v_until;
end;
$$;

-- Nieuwe link en nieuw wachtwoord.
create function public.rotate_team_photobook(p_team uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_session uuid := public.team_session(p_team);
begin
  if v_session is null or not public.can_watch_session(v_session) then
    raise exception 'geen toegang tot deze sessie' using errcode = '42501';
  end if;
  update public.team_photobooks
     set share_token = encode(extensions.gen_random_bytes(18), 'hex'), share_password = public.photobook_password()
   where team_id = p_team;
end;
$$;

-- Andere taal voor het fotoboek van een team.
create function public.set_team_photobook_language(p_team uuid, p_language text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_session uuid := public.team_session(p_team);
begin
  if v_session is null or not public.can_watch_session(v_session) then
    raise exception 'geen toegang tot deze sessie' using errcode = '42501';
  end if;
  if not (p_language = any (public.book_languages())) then
    raise exception 'onbekende taal' using errcode = '22023';
  end if;
  update public.team_photobooks set language = p_language where team_id = p_team;
end;
$$;

revoke execute on function public.share_team_photobook(uuid, boolean), public.rotate_team_photobook(uuid),
  public.set_team_photobook_language(uuid, text) from public, anon;
grant execute on function public.share_team_photobook(uuid, boolean), public.rotate_team_photobook(uuid),
  public.set_team_photobook_language(uuid, text) to authenticated;

-- Titel van een opdracht uit het spelpakket, in de taal van het boek.
create function public.package_task_title(p_package jsonb, p_task text, p_language text)
returns text
language sql immutable set search_path = ''
as $$
  select case jsonb_typeof(tk -> 'title')
           when 'string' then tk ->> 'title'
           when 'object' then coalesce(
             nullif(tk -> 'title' ->> p_language, ''),
             nullif(tk -> 'title' ->> coalesce(p_package ->> 'defaultLanguage', 'nl'), ''),
             (select e.value from jsonb_each_text(tk -> 'title') e where e.value <> '' limit 1))
         end
  from jsonb_array_elements(case when jsonb_typeof(p_package -> 'tasks') = 'array' then p_package -> 'tasks' else '[]'::jsonb end) tk
  where tk ->> 'id' = p_task
  limit 1
$$;

-- -----------------------------------------------------------------------------
-- Het fotoboek via link en wachtwoord: voor de groep of voor één team
--
-- Alleen foto's die bij het boek horen komen mee: bij een groepsboek die van
-- de sessie, bij een teamboek alleen die van het team zelf (en de vaste foto's
-- van de organisatie). Van andere teams alleen naam, plek, punten en afstand.
-- Fouten: P0002 onbekend of niet gedeeld, 28P01 verkeerd wachtwoord,
-- HT410 verlopen.
-- -----------------------------------------------------------------------------

create or replace function public.shared_photobook(p_token text, p_password text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_book public.photobooks;
  v_teambook public.team_photobooks;
  v_session uuid;
  v_org uuid;
  v_lang text;
  v_items jsonb;
  v_teams jsonb := '[]'::jsonb;
  v_settings public.photobook_settings;
  v_general jsonb;
  v_company jsonb;
  v_team public.teams;
  v_package jsonb;
  v_min int;
  v_count int;
  v_closing jsonb;
begin
  if length(coalesce(p_token, '')) < 24 then
    raise exception 'onbekend of niet gedeeld fotoboek' using errcode = 'P0002';
  end if;
  select * into v_book from public.photobooks where share_token = p_token and shared;
  if v_book.session_id is null then
    select * into v_teambook from public.team_photobooks where share_token = p_token and shared;
    if v_teambook.team_id is null then
      raise exception 'onbekend of niet gedeeld fotoboek' using errcode = 'P0002';
    end if;
    if upper(replace(trim(coalesce(p_password, '')), ' ', '')) <> v_teambook.share_password then
      raise exception 'verkeerd wachtwoord' using errcode = '28P01';
    end if;
    if v_teambook.shared_until is not null and v_teambook.shared_until < now() then
      raise exception 'fotoboek verlopen' using errcode = 'HT410';
    end if;
    v_session := v_teambook.session_id;
    v_lang := v_teambook.language;
    -- Stad en tekst op de voorkant mogen uit het groepsboek komen (als dat er is).
    select * into v_book from public.photobooks where session_id = v_session;
  else
    if upper(replace(trim(coalesce(p_password, '')), ' ', '')) <> v_book.share_password then
      raise exception 'verkeerd wachtwoord' using errcode = '28P01';
    end if;
    if v_book.shared_until is not null and v_book.shared_until < now() then
      raise exception 'fotoboek verlopen' using errcode = 'HT410';
    end if;
    v_session := v_book.session_id;
    v_lang := v_book.language;
  end if;

  select s.org_id, v.package into v_org, v_package
  from public.sessions s join public.game_versions v on v.id = s.game_version_id where s.id = v_session;
  select * into v_settings from public.photobook_settings where org_id = v_org;
  select settings into v_general from public.org_settings where org_id = v_org;
  v_company := coalesce(v_general -> 'company', '{}'::jsonb);
  if jsonb_typeof(v_general #> '{photobook,closing,enabled}') = 'boolean'
     and (v_general #>> '{photobook,closing,enabled}')::boolean
     and nullif(trim(v_general #>> '{photobook,closing,url}'), '') is not null then
    v_closing := jsonb_build_object('url', trim(v_general #>> '{photobook,closing,url}'));
  end if;

  if v_teambook.team_id is not null then
    select * into v_team from public.teams where id = v_teambook.team_id;
    -- Eerst de teamfoto (groot), dan de andere foto's op tijd; geen video's.
    select coalesce(jsonb_agg(jsonb_build_object(
             'source', 'game', 'path', x.path,
             'caption', case when x.task_key = '_teamfoto' then v_team.name
                             else v_team.name || coalesce(' · ' || public.package_task_title(v_package, x.task_key, v_lang), '') end)
             || case when x.n = 1 and x.task_key = '_teamfoto' then '{"large": true}'::jsonb else '{}'::jsonb end
             order by x.n), '[]'::jsonb), count(*)
    into v_items, v_count
    from (
      select ph.path, ph.task_key,
             row_number() over (order by (ph.task_key = '_teamfoto') desc, ph.created_at, ph.id) as n
      from public.photos ph
      where ph.team_id = v_team.id and ph.path !~* '\.(mp4|mov|m4v)$'
    ) x;
    -- Weinig foto's: aanvullen met de vaste foto's van de organisatie.
    v_min := coalesce(case when jsonb_typeof(v_general #> '{photobook,min_photos}') = 'number'
                           then least(40, greatest(0, (v_general #>> '{photobook,min_photos}')::numeric::int)) end, 8);
    if v_count < v_min and v_settings.org_id is not null then
      v_items := v_items || coalesce((
        select jsonb_agg(jsonb_build_object('source', 'stock', 'path', p.value, 'caption', '') order by p.n)
        from jsonb_array_elements_text(v_settings.stock_paths) with ordinality as p(value, n)
        where p.n <= v_min - v_count and public.photobook_org(p.value) = v_org
      ), '[]'::jsonb);
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
             'rank', (t ->> 'rank')::int, 'name', t ->> 'name', 'score', (t ->> 'score')::int,
             'duration_seconds', (t ->> 'duration_seconds')::int, 'distance_m', (t ->> 'distance_m')::int,
             'own', (t ->> 'id')::uuid = v_team.id)), '[]'::jsonb)
    into v_teams
    from jsonb_array_elements(public.build_session_results(v_session) -> 'teams') t
    where t ->> 'started_at' is not null;
  else
    select coalesce(jsonb_agg(i.item order by i.n), '[]'::jsonb) into v_items
    from jsonb_array_elements(v_book.items) with ordinality as i(item, n)
    where (i.item ->> 'source' = 'own'
           and public.photobook_session(i.item ->> 'path') = v_session)
       or (i.item ->> 'source' = 'stock'
           and public.photobook_org(i.item ->> 'path') = v_org)
       or (i.item ->> 'source' = 'game'
           and exists (select 1 from public.photos ph join public.teams tm on tm.id = ph.team_id
                       where ph.path = i.item ->> 'path' and tm.session_id = v_session));
    if v_book.show_ranking then
      select coalesce(jsonb_agg(jsonb_build_object(
               'rank', (t ->> 'rank')::int, 'name', t ->> 'name', 'score', (t ->> 'score')::int,
               'duration_seconds', (t ->> 'duration_seconds')::int, 'distance_m', (t ->> 'distance_m')::int)), '[]'::jsonb)
      into v_teams
      from jsonb_array_elements(public.build_session_results(v_session) -> 'teams') t
      where t ->> 'started_at' is not null;
    end if;
  end if;

  return (
    select jsonb_build_object(
      'mode', case when v_teambook.team_id is not null then 'team' else 'group' end,
      'title', case when v_teambook.team_id is not null then v_team.name else coalesce(nullif(v_book.title, ''), s.name) end,
      'city', coalesce(v_book.city, ''),
      'intro', coalesce(v_book.intro, ''),
      'language', v_lang,
      'session', case when v_teambook.team_id is not null then v_team.name else s.name end,
      'starts_at', s.starts_at,
      'timezone', s.timezone,
      'items', v_items,
      'teams', v_teams,
      'cover_path', case when public.photobook_org(v_settings.cover_path) = v_org then v_settings.cover_path end,
      -- Twee vaste foto's voor de pagina's met de review en de vacature.
      'extra_paths', coalesce((
        select jsonb_agg(p.value order by p.n)
        from jsonb_array_elements_text(coalesce(v_settings.stock_paths, '[]'::jsonb)) with ordinality as p(value, n)
        where p.n <= 2 and public.photobook_org(p.value) = v_org), '[]'::jsonb),
      -- Contactgegevens staan bij het bedrijf (Instellingen) en gaan voor.
      'links', coalesce(v_settings.links, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
        'website', nullif(trim(v_company ->> 'website'), ''),
        'email', nullif(trim(v_company ->> 'email'), ''),
        'phone', nullif(trim(v_company ->> 'phone'), ''))),
      'company', jsonb_build_object(
        'name', nullif(trim(v_company ->> 'name'), ''),
        'group', nullif(trim(v_company ->> 'group'), ''),
        'logo_path', case when public.photobook_org(v_company ->> 'logo_path') = v_org then v_company ->> 'logo_path' end),
      'closing', v_closing,
      'texts', case when jsonb_typeof(v_general #> '{photobook,texts}') = 'object' then v_general #> '{photobook,texts}' else '{}'::jsonb end,
      -- null: nog nooit ingesteld, de beheerapp vult dan de standaardspellen in.
      'games', case when v_settings.games is null then null else (
        select coalesce(jsonb_agg(
                 g - 'image_path' || jsonb_build_object('image_path',
                   case when public.photobook_org(g ->> 'image_path') = v_org then g ->> 'image_path' end)
                 order by n), '[]'::jsonb)
        from jsonb_array_elements(v_settings.games) with ordinality as x(g, n)
        where jsonb_typeof(g) = 'object') end,
      -- Een teamboek heeft geen vooraf gemaakte PDF: die maakt de klantpagina zelf.
      'pdf_path', case when v_teambook.team_id is null and public.photobook_session(v_book.pdf_path) = v_session then v_book.pdf_path end,
      'pdf_made_at', case when v_teambook.team_id is null then v_book.pdf_made_at end,
      'shared_until', case when v_teambook.team_id is not null then v_teambook.shared_until else v_book.shared_until end
    )
    from public.sessions s
    where s.id = v_session
  );
end;
$$;

revoke execute on function public.shared_photobook(text, text) from public, anon, authenticated;
grant execute on function public.shared_photobook(text, text) to service_role;

-- -----------------------------------------------------------------------------
-- Bewaartermijn: een gedeeld teamboek houdt de hunt net zo vast als een
-- gedeeld groepsboek, en gaat bij het opruimen mee weg.
-- -----------------------------------------------------------------------------

create or replace function public.expired_sessions(p_days integer default 28)
returns table (session_id uuid, photo_paths text[], photobook_paths text[])
language sql stable security definer set search_path = ''
as $$
  select s.id,
         coalesce((select array_agg(ph.path) from public.photos ph join public.teams t on t.id = ph.team_id
                   where t.session_id = s.id and ph.storage_provider = 'supabase'), '{}'),
         coalesce((select array_agg(o.name) from storage.objects o
                   where o.bucket_id = 'photobooks' and o.name like s.id::text || '/%'), '{}')
  from public.sessions s
  where s.anonymized_at is null
    and public.session_last_activity(s.id) < now() - make_interval(days => p_days)
    and not exists (
      select 1 from public.photobooks b
      where b.session_id = s.id and b.shared and b.shared_until is not null and b.shared_until > now()
    )
    and not exists (
      select 1 from public.team_photobooks b
      where b.session_id = s.id and b.shared and b.shared_until is not null and b.shared_until > now()
    )
$$;

create or replace function public.anonymize_session(p_session uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.teams t
     set distance_m = coalesce(t.distance_m, public.team_distance(t.id, t.started_at, t.ended_at)),
         name = 'Team ' || t.login_order,
         team_code = 'ANON-' || replace(t.id::text, '-', '')
   where t.session_id = p_session;
  delete from public.team_contacts c using public.teams t where t.id = c.team_id and t.session_id = p_session;
  delete from public.positions p using public.teams t where t.id = p.team_id and t.session_id = p_session;
  delete from public.photos ph using public.teams t where t.id = ph.team_id and t.session_id = p_session;
  delete from public.team_members m using public.teams t where t.id = m.team_id and t.session_id = p_session;
  delete from public.messages where session_id = p_session;
  delete from public.news_flashes where session_id = p_session and kind = 'leader';
  delete from public.photobooks where session_id = p_session;
  delete from public.team_photobooks where session_id = p_session;
  update public.sessions
     set anonymized_at = now(),
         results_shared = false,
         results_token = encode(extensions.gen_random_bytes(18), 'hex'),
         status = 'closed'
   where id = p_session;
end;
$$;
revoke execute on function public.expired_sessions(integer), public.anonymize_session(uuid) from public, anon, authenticated;
grant execute on function public.expired_sessions(integer), public.anonymize_session(uuid) to service_role;
