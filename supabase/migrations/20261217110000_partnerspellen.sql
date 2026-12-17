-- =============================================================================
-- Partnerspellen (menu Partners in het beheer)
--
-- Een partner krijgt per stad een eigen spel, bijvoorbeeld "The Hunt Groningen –
-- Partnernaam". Dat is een nieuwe laag tussen de stad en op maat:
--
--   template (van ons) → stad (van ons) → partnerspel (van de partner) → op maat
--
-- - Het partnerspel hoort bij de organisatie van de partner. Wij maken het aan
--   (create_partner_game); de partner past het zelf aan en publiceert zelf.
-- - In de template zet een vinkje per opdracht de hele opdracht open voor
--   partners (overridable_fields met de laag 'partner'). Een partner mag
--   daarnaast alles wat een klant (op maat) mag, zoals de morsecodepuzzel.
--   Locaties, regels, tijdlijn en punten blijven van ons.
-- - Templateversie: de partner kiest zelf wanneer hij overstapt
--   (set_partner_template_version), tussen de minimumversie van de template
--   (games.partner_min_version) en de versie van de stad eronder. Onder het
--   minimum kan hij geen nieuwe tickets meer maken.
-- - Terugzetten: elke publicatie bewaart de eigen aanpassingen van het spel
--   (game_versions.snapshot). restore_game_version zet een oude versie terug
--   als nieuwe versie: v11 niet goed, terug naar v10, dat wordt v12.
-- - Fysieke puzzels: wij kunnen een puzzel aanbieden aan partners
--   (puzzles.partner_offer, met een notitie over de kosten); de partner kiest
--   per puzzelplek in zijn partnerspel.
-- - Wijzigingenlog (game_changes): wie wat wanneer aanpaste in een stad,
--   partnerspel of op-maatvariant, publicaties, terugzetten, overstappen naar
--   een andere templateversie en nieuwe of verwijderde tickets. De database
--   schrijft het log zelf; niemand kan het achteraf aanpassen.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Hulpfuncties voor de keten
-- -----------------------------------------------------------------------------

-- Het basisspel bovenaan de keten, nu met een laag extra (en dus recursief).
create or replace function public.root_game(p_game uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  with recursive up as (
    select id, parent_id, 0 as depth from public.games where id = p_game
    union all
    select g.id, g.parent_id, u.depth + 1 from up u join public.games g on g.id = u.parent_id where u.depth < 10
  )
  select id from up where parent_id is null limit 1
$$;

-- Het eerste spel van deze laag in de keten (het spel zelf of erboven).
create function public.chain_game(p_game uuid, p_layer public.game_layer)
returns uuid
language sql stable security definer set search_path = ''
as $$
  with recursive up as (
    select id, parent_id, layer, 0 as depth from public.games where id = p_game
    union all
    select g.id, g.parent_id, g.layer, u.depth + 1 from up u join public.games g on g.id = u.parent_id where u.depth < 10
  )
  select id from up where layer = p_layer order by depth limit 1
$$;

-- Templateversie waarop een spel draait: die van het partnerspel als dat in de
-- keten zit, anders die van de stad (null: de werkversie van de template).
create function public.effective_base_version(p_game uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select base_version from public.games where id = public.chain_game(p_game, 'partner')),
    (select base_version from public.games where id = public.chain_game(p_game, 'city'))
  )
$$;

-- Wij (de makers van de template) zien de partnerspellen op onze template, en
-- op maat daarop. Op-maatvarianten die een partner rechtstreeks op een stad
-- maakt, blijven zoals voorheen alleen van de partner.
create or replace function public.can_view_game(p_game uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_member(public.game_org(p_game))
      or (public.chain_game(p_game, 'partner') is not null
          and public.is_member(public.game_org(public.root_game(p_game))))
      or exists (
        select 1 from public.game_shares s
        where public.is_member(s.org_id)
          and (
            s.game_id = p_game
            or exists (select 1 from public.games g1 where g1.id = s.game_id and g1.parent_id = p_game)
            or exists (
              select 1 from public.games g1 join public.games g2 on g2.id = g1.parent_id
              where g1.id = s.game_id and g2.parent_id = p_game
            )
          )
      );
$$;

-- Een partnerspel (en op maat daarop) mag de partner bewerken, en ook de
-- eigenaar of beheerder van de organisatie van de template (om te helpen).
create or replace function public.can_edit_game(p_game uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_member(public.game_org(p_game), array['owner', 'admin', 'editor']::public.member_role[])
      or (public.chain_game(p_game, 'partner') is not null
          and public.is_member(public.game_org(public.root_game(p_game)), array['owner', 'admin']::public.member_role[]));
$$;

-- Een partnerspel mag alles wat de template voor partners openzet, en daarbij
-- alles wat een klant (op maat) mag.
create or replace function public.may_override(p_game uuid, p_task uuid, p_field text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.game_layer_of(p_game) <> 'base'
     and exists (
       select 1 from public.overridable_fields f
       where f.game_id = public.root_game(p_game)
         and f.task_id is not distinct from p_task
         and f.field = p_field
         and (public.game_layer_of(p_game) = any (f.layers)
              or (public.game_layer_of(p_game) = 'partner' and 'client' = any (f.layers)))
     );
$$;

-- Teksten van keuzeopties (option.0, option.1, ...) horen bij het antwoord.
create or replace function public.may_translate(p_game uuid, p_entity text, p_entity_id text, p_field text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when public.game_layer_of(p_game) = 'base' then true
    when p_entity = 'game' then public.may_override(p_game, null, p_field)
    when p_entity = 'task' then public.may_override(
      p_game,
      (select t.id from public.tasks t where t.game_id = public.root_game(p_game) and t.key = p_entity_id),
      case when p_field like 'hint.%' then 'hints' when p_field like 'option.%' then 'answer' else p_field end
    )
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- Partnerspel: de laag zelf
-- -----------------------------------------------------------------------------

-- Een partner mag een partnerspel hebben op een stad die met hem gedeeld is.
drop policy games_write on public.games;
create policy games_write on public.games for all to authenticated
  using (public.is_member(org_id, array['owner', 'admin', 'editor']::public.member_role[]))
  with check (
    public.is_member(org_id, array['owner', 'admin', 'editor']::public.member_role[])
    and (
      parent_id is null
      or public.game_org(parent_id) = org_id
      or (layer = 'client' and public.is_shared_with(parent_id, org_id))
      or (layer = 'partner' and public.is_shared_with(parent_id, org_id))
    )
  );

-- Minimumversie voor partners, bij de template.
alter table public.games add column partner_min_version integer
  constraint games_partner_min_version_base check (partner_min_version is null or (layer = 'base' and partner_min_version >= 1));
comment on column public.games.partner_min_version is
  'Alleen bij een template: partnerspellen moeten minstens op deze templateversie draaien voor nieuwe tickets.';

-- Een partnerspel heeft een eigen templateversie. De koppeling met
-- base_versions kan niet meer via parent_id (de ouder is de stad), dus de
-- controle gaat nu via een trigger.
alter table public.games
  drop constraint games_base_version_fk,
  drop constraint games_base_version_city,
  add constraint games_base_version_layer check (base_version is null or layer in ('city', 'partner'));

create function public.games_check_chain()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_parent public.game_layer;
  v_root uuid;
  v_city_version integer;
  v_min integer;
begin
  if new.parent_id is not null then
    select layer into v_parent from public.games where id = new.parent_id;
    if not (
      (new.layer = 'city' and v_parent = 'base')
      or (new.layer = 'partner' and v_parent = 'city')
      or (new.layer = 'client' and v_parent in ('city', 'partner'))
    ) then
      raise exception 'een % kan niet op een % voortbouwen', new.layer, v_parent using errcode = '42501';
    end if;
    v_root := public.root_game(new.parent_id);
  end if;

  if new.layer = 'partner' and new.base_version is null then
    -- Standaard: de versie van de stad, of anders de nieuwste templateversie.
    new.base_version := coalesce(
      (select base_version from public.games where id = new.parent_id),
      (select max(version) from public.base_versions where game_id = v_root)
    );
  end if;

  if new.base_version is not null
     and (tg_op = 'INSERT' or new.base_version is distinct from old.base_version) then
    if not exists (select 1 from public.base_versions where game_id = v_root and version = new.base_version) then
      raise exception 'templateversie % bestaat niet', new.base_version using errcode = '23503';
    end if;
    if new.layer = 'partner' then
      select partner_min_version into v_min from public.games where id = v_root;
      if v_min is not null and new.base_version < v_min then
        raise exception 'templateversie % is lager dan de minimumversie % voor partners', new.base_version, v_min
          using errcode = 'P0008';
      end if;
      select base_version into v_city_version from public.games where id = new.parent_id;
      if v_city_version is not null and new.base_version > v_city_version then
        raise exception 'de stad draait nog op templateversie %; hoger kan pas als de stad is overgezet', v_city_version
          using errcode = 'P0008';
      end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger games_check_chain before insert or update of parent_id, layer, base_version on public.games
  for each row execute function public.games_check_chain();

-- Een templateversie waar nog een stad of partnerspel op draait, blijft staan.
create function public.base_versions_in_use()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.games g
    where g.base_version = old.version and g.layer in ('city', 'partner')
      and public.root_game(g.id) = old.game_id
  ) then
    raise exception 'er draaien nog spellen op templateversie %', old.version using errcode = '23503';
  end if;
  return old;
end;
$$;
create trigger base_versions_in_use before delete on public.base_versions
  for each row execute function public.base_versions_in_use();

-- Partnerspel aanmaken (wij, voor een partner). De stad wordt meteen met de
-- partner gedeeld als dat nog niet zo was.
create function public.create_partner_game(p_partner uuid, p_city uuid, p_name text)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_city public.games;
  v_id uuid;
  v_slug text;
  v_try text;
  v_n integer := 1;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_city from public.games where id = p_city;
  if not found or v_city.layer <> 'city'
     or not public.is_member(v_city.org_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'geen rechten om een partnerspel op deze stad te maken' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations where id = p_partner and not is_platform) then
    raise exception 'onbekende partner' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'geef het partnerspel een naam' using errcode = '22023';
  end if;

  insert into public.game_shares (game_id, org_id) values (p_city, p_partner) on conflict do nothing;

  v_slug := left(regexp_replace(lower(v_city.slug || '-partner'), '[^a-z0-9]+', '-', 'g'), 60);
  v_try := v_slug;
  while exists (select 1 from public.games where org_id = p_partner and slug = v_try) loop
    v_n := v_n + 1;
    v_try := v_slug || '-' || v_n;
  end loop;

  insert into public.games (org_id, parent_id, layer, slug, languages, default_language, settings)
  values (
    p_partner, p_city, 'partner', v_try, v_city.languages, v_city.default_language,
    jsonb_build_object('name', (select jsonb_object_agg(l, v_name) from unnest(v_city.languages) l))
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.create_partner_game(uuid, uuid, text) from public, anon;
grant execute on function public.create_partner_game(uuid, uuid, text) to authenticated;

-- Een stad met een partnerspel erop blijft gedeeld: zonder de stad kan de
-- partner zijn spel niet meer samenstellen.
create function public.game_shares_in_use()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.games where parent_id = old.game_id and org_id = old.org_id and layer = 'partner') then
    raise exception 'deze partner heeft een partnerspel op deze stad; verwijder dat eerst' using errcode = '23503';
  end if;
  return old;
end;
$$;
create trigger game_shares_in_use before delete on public.game_shares
  for each row execute function public.game_shares_in_use();

-- Overstappen naar een andere templateversie (de partner zelf, of wij).
create function public.set_partner_template_version(p_game uuid, p_version integer)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if public.game_layer_of(p_game) is distinct from 'partner' or not public.can_edit_game(p_game) then
    raise exception 'geen rechten om dit partnerspel aan te passen' using errcode = '42501';
  end if;
  update public.games set base_version = p_version, updated_at = now() where id = p_game;
end;
$$;
revoke execute on function public.set_partner_template_version(uuid, integer) from public, anon;
grant execute on function public.set_partner_template_version(uuid, integer) to authenticated;

-- Geen nieuwe tickets op een partnerspel onder de minimumversie.
create function public.sessions_partner_minimum()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_game uuid;
  v_partner uuid;
  v_version integer;
  v_min integer;
begin
  select game_id into v_game from public.game_versions where id = new.game_version_id;
  v_partner := public.chain_game(v_game, 'partner');
  if v_partner is null then
    return new;
  end if;
  select g.base_version, r.partner_min_version into v_version, v_min
  from public.games g join public.games r on r.id = public.root_game(g.id)
  where g.id = v_partner;
  if v_min is not null and coalesce(v_version, 0) < v_min then
    raise exception 'dit partnerspel draait op templateversie % en het minimum is %; stap eerst over naar een nieuwere versie', v_version, v_min
      using errcode = 'P0008';
  end if;
  return new;
end;
$$;
create trigger sessions_partner_minimum before insert or update of game_version_id on public.sessions
  for each row execute function public.sessions_partner_minimum();

-- -----------------------------------------------------------------------------
-- Versie terugzetten
-- -----------------------------------------------------------------------------

alter table public.game_versions
  add column snapshot jsonb,
  add column restored_from integer;
comment on column public.game_versions.snapshot is
  'De eigen aanpassingen van een stad, partnerspel of op-maatvariant op het moment van publiceren (om terug te zetten).';
comment on column public.game_versions.restored_from is
  'Gemaakt met Terugzetten: de versie waarvan dit een kopie is.';

-- De eigen aanpassingen van een variant (alles wat bij terugzetten terugkomt).
create function public.variant_snapshot(p_game uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'settings', g.settings,
    'base_version', g.base_version,
    'overrides', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select task_id, field, value from public.overrides where game_id = p_game) x), '[]'::jsonb),
    'translations', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select entity, entity_id, field, lang, text from public.translations where game_id = p_game) x), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select task_id, track, lat, lng, radius from public.task_locations where game_id = p_game) x), '[]'::jsonb)
  )
  from public.games g where g.id = p_game and g.layer <> 'base'
$$;
revoke all on function public.variant_snapshot(uuid) from public, anon, authenticated;

-- Publiceren: zoals voorheen, en nu met de eigen aanpassingen erbij.
create or replace function public.publish_game_version(p_game uuid, p_package jsonb, p_note text default null)
returns public.game_versions
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_version public.game_versions;
  v_next integer;
begin
  perform 1 from public.games where id = p_game for update;
  if not found or not public.can_edit_game(p_game) then
    raise exception 'geen rechten om dit spel te publiceren' using errcode = '42501';
  end if;
  if jsonb_typeof(p_package) <> 'object'
     or jsonb_typeof(p_package -> 'tasks') <> 'array'
     or jsonb_typeof(p_package -> 'languages') <> 'array'
     or not (p_package -> 'languages') ? (p_package ->> 'defaultLanguage') then
    raise exception 'ongeldig spelpakket' using errcode = '22023';
  end if;

  v_next := coalesce((select max(version) from public.game_versions where game_id = p_game), 0) + 1;
  insert into public.game_versions (game_id, version, package, published_by, note, snapshot)
  values (
    p_game,
    v_next,
    jsonb_set(
      jsonb_set(p_package, '{version}', to_jsonb(v_next)),
      '{publishedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint)
    ),
    auth.uid(),
    nullif(btrim(p_note), ''),
    public.variant_snapshot(p_game)
  )
  returning * into v_version;
  return v_version;
end;
$$;

-- Een oude versie terugzetten als nieuwe versie (v10 terug: wordt v12). Het
-- spel (de aanpassingen) en het gespeelde pakket worden weer die van v10;
-- v11 blijft gewoon in de lijst staan. Lopende tickets houden hun versie.
create function public.restore_game_version(p_version uuid, p_note text default null)
returns public.game_versions
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_old public.game_versions;
  v_game public.games;
  v_snap jsonb;
  v_next integer;
  v_row public.game_versions;
begin
  select * into v_old from public.game_versions where id = p_version;
  if not found then
    raise exception 'onbekende versie' using errcode = '22023';
  end if;
  select * into v_game from public.games where id = v_old.game_id for update;
  if not public.can_edit_game(v_game.id) then
    raise exception 'geen rechten om dit spel aan te passen' using errcode = '42501';
  end if;
  if v_game.layer = 'base' or v_old.snapshot is null then
    raise exception 'deze versie kan niet worden teruggezet (gepubliceerd vóór terugzetten bestond)' using errcode = '22023';
  end if;
  v_snap := v_old.snapshot;

  -- Eerst de templateversie: die controleert de minimumversie.
  if v_game.layer in ('city', 'partner') then
    update public.games
    set base_version = (v_snap ->> 'base_version')::integer,
        settings = coalesce(v_snap -> 'settings', '{}'::jsonb),
        updated_at = now()
    where id = v_game.id;
  else
    update public.games set settings = coalesce(v_snap -> 'settings', '{}'::jsonb), updated_at = now() where id = v_game.id;
  end if;

  delete from public.overrides where game_id = v_game.id;
  delete from public.translations where game_id = v_game.id;
  delete from public.task_locations where game_id = v_game.id;

  -- Alleen wat deze laag nu nog mag aanpassen (de template kan intussen veranderd zijn).
  insert into public.overrides (game_id, task_id, field, value)
  select v_game.id, (x ->> 'task_id')::uuid, x ->> 'field', x -> 'value'
  from jsonb_array_elements(coalesce(v_snap -> 'overrides', '[]'::jsonb)) x
  where public.may_override(v_game.id, (x ->> 'task_id')::uuid, x ->> 'field')
    and (x ->> 'task_id' is null or exists (select 1 from public.tasks t where t.id = (x ->> 'task_id')::uuid));

  insert into public.translations (game_id, entity, entity_id, field, lang, text)
  select v_game.id, x ->> 'entity', x ->> 'entity_id', x ->> 'field', x ->> 'lang', x ->> 'text'
  from jsonb_array_elements(coalesce(v_snap -> 'translations', '[]'::jsonb)) x
  where public.may_translate(v_game.id, x ->> 'entity', x ->> 'entity_id', x ->> 'field');

  if v_game.layer = 'city' then
    insert into public.task_locations (game_id, task_id, track, lat, lng, radius)
    select v_game.id, (x ->> 'task_id')::uuid, (x ->> 'track')::integer, (x ->> 'lat')::double precision,
           (x ->> 'lng')::double precision, (x ->> 'radius')::integer
    from jsonb_array_elements(coalesce(v_snap -> 'locations', '[]'::jsonb)) x
    where exists (select 1 from public.tasks t where t.id = (x ->> 'task_id')::uuid);
  end if;

  v_next := coalesce((select max(version) from public.game_versions where game_id = v_game.id), 0) + 1;
  insert into public.game_versions (game_id, version, package, published_by, note, snapshot, restored_from)
  values (
    v_game.id,
    v_next,
    jsonb_set(
      jsonb_set(v_old.package, '{version}', to_jsonb(v_next)),
      '{publishedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint)
    ),
    auth.uid(),
    coalesce(nullif(btrim(p_note), ''), v_old.note),
    public.variant_snapshot(v_game.id),
    v_old.version
  )
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.restore_game_version(uuid, text) from public, anon;
grant execute on function public.restore_game_version(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Fysieke puzzels aanbieden aan partners
-- -----------------------------------------------------------------------------

alter table public.puzzles
  add column partner_offer boolean not null default false,
  add column partner_note text check (partner_note is null or char_length(partner_note) <= 500);
comment on column public.puzzles.partner_offer is 'Partners met een gedeelde stad van deze organisatie kunnen deze puzzel kiezen.';
comment on column public.puzzles.partner_note is 'Uitleg voor partners, bijvoorbeeld wat de puzzel kost.';

-- Heeft de gebruiker een partner die een stad van deze organisatie speelt?
create function public.is_partner_of(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.game_shares s join public.games g on g.id = s.game_id
    where g.org_id = p_org and public.is_member(s.org_id)
  )
$$;

-- Een partner leest de puzzels van de organisatie waarvan hij een stad speelt:
-- de puzzels die de stad gekozen heeft, zijn nodig om zijn partnerspel samen
-- te stellen. Kiezen kan hij alleen uit de aangeboden puzzels (en zijn eigen).
drop policy puzzles_select on public.puzzles;
create policy puzzles_select on public.puzzles for select to authenticated
  using (public.is_member(org_id) or public.is_partner_of(org_id));

-- -----------------------------------------------------------------------------
-- Wijzigingenlog
-- -----------------------------------------------------------------------------

create table public.game_changes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Organisatie van het spel of het ticket: die ziet het log, en het platform.
  org_id uuid not null references public.organizations (id) on delete cascade,
  game_id uuid references public.games (id) on delete cascade,
  -- Geen verwijzing: het log van een verwijderd ticket blijft staan.
  session_id uuid,
  user_id uuid references auth.users (id) on delete set null,
  -- E-mailadres van dat moment, zodat de naam blijft staan als het account weg is.
  email text,
  -- texts, fields, locations, settings, template_version, created, published,
  -- restored, ticket_created, ticket_deleted
  kind text not null,
  -- Per soort: {"entries": [{"k": "puzzel-4 · body", "lang": "nl", "old": ..., "new": ...}]},
  -- {"keys": [...]}, {"old": 3, "new": 4}, {"version": 12, "note": ..., "from": 10}, {"name": ...}
  summary jsonb not null default '{}'::jsonb
);
create index game_changes_org_idx on public.game_changes (org_id, created_at desc);
create index game_changes_game_idx on public.game_changes (game_id, created_at desc) where game_id is not null;

alter table public.game_changes enable row level security;
create policy game_changes_select on public.game_changes for select to authenticated
  using (public.is_platform_admin() or public.is_member(org_id));
revoke all on public.game_changes from anon, authenticated;
grant select on public.game_changes to authenticated;

-- Een wijziging vastleggen. Teksten, velden en locaties die dezelfde persoon
-- binnen twee minuten aan hetzelfde spel wijzigt, komen in één regel (het
-- beheer slaat een opdracht op als "weghalen en opnieuw invoegen").
create function public.log_game_change(p_org uuid, p_game uuid, p_session uuid, p_kind text, p_summary jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_entries jsonb;
begin
  -- Organisatie of spel wordt net verwijderd: niets meer te loggen.
  if not exists (select 1 from public.organizations where id = p_org) then
    return;
  end if;
  if p_game is not null and not exists (select 1 from public.games where id = p_game) then
    p_game := null;
  end if;
  if p_kind in ('texts', 'fields', 'locations') then
    select id into v_id from public.game_changes
    where game_id = p_game and kind = p_kind and user_id is not distinct from auth.uid()
      and updated_at > now() - interval '2 minutes'
    order by id desc limit 1;
    if v_id is not null then
      update public.game_changes
      set summary = jsonb_build_object('entries', (
            select coalesce(jsonb_agg(e), '[]'::jsonb) from (
              select e from jsonb_array_elements(coalesce(summary -> 'entries', '[]'::jsonb) || coalesce(p_summary -> 'entries', '[]'::jsonb)) e
              limit 400
            ) x)),
          updated_at = clock_timestamp()
      where id = v_id;
      return;
    end if;
  end if;
  v_entries := p_summary;
  insert into public.game_changes (org_id, game_id, session_id, user_id, email, kind, summary)
  values (p_org, p_game, p_session, auth.uid(), (select email from auth.users where id = auth.uid()), p_kind, v_entries);
end;
$$;
revoke execute on function public.log_game_change(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

-- Korte versie van een tekst voor het log.
create function public.log_text(p_text text)
returns text
language sql immutable set search_path = ''
as $$ select case when p_text is null then null when char_length(p_text) > 300 then left(p_text, 300) || '…' else p_text end $$;

-- Teksten, velden en locaties worden per statement gelogd, zodat 25 talen of
-- 100 locaties één regel worden. De trigger zet de gewijzigde rijen om naar
-- JSON (rows: [{"old": rij of null, "new": rij of null}]) en log_rows doet de rest.
create function public.log_rows(p_table text, p_rows jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r record;
begin
  for r in
    with x as (
      select coalesce(e -> 'new', e -> 'old') as row, e -> 'old' as o, e -> 'new' as n
      from jsonb_array_elements(p_rows) e
    ), y as (
      select (x.row ->> 'game_id')::uuid as game_id,
             case p_table
               when 'translations' then
                 case when x.row ->> 'entity' = 'game' then x.row ->> 'field'
                      else (x.row ->> 'entity_id') || ' · ' || (x.row ->> 'field') end
               when 'overrides' then
                 coalesce((select t.key from public.tasks t where t.id = (x.row ->> 'task_id')::uuid) || ' · ', '') || (x.row ->> 'field')
               else
                 coalesce((select t.key from public.tasks t where t.id = (x.row ->> 'task_id')::uuid), '?')
                   || coalesce(' · track ' || (x.row ->> 'track'), '')
             end as k,
             x.row ->> 'lang' as lang,
             case p_table
               when 'translations' then to_jsonb(public.log_text(x.o ->> 'text'))
               when 'overrides' then x.o -> 'value'
               else case when x.o is null then null else jsonb_build_object('lat', x.o -> 'lat', 'lng', x.o -> 'lng', 'radius', x.o -> 'radius') end
             end as old_value,
             case p_table
               when 'translations' then to_jsonb(public.log_text(x.n ->> 'text'))
               when 'overrides' then x.n -> 'value'
               else case when x.n is null then null else jsonb_build_object('lat', x.n -> 'lat', 'lng', x.n -> 'lng', 'radius', x.n -> 'radius') end
             end as new_value
      from x
      where x.o is null or x.n is null or x.o is distinct from x.n
    )
    select y.game_id, g.org_id,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('k', y.k, 'lang', y.lang)) || jsonb_build_object('old', y.old_value, 'new', y.new_value)) as entries
    from y join public.games g on g.id = y.game_id
    where g.layer <> 'base'
    group by y.game_id, g.org_id
  loop
    perform public.log_game_change(r.org_id, r.game_id, null,
      case p_table when 'translations' then 'texts' when 'overrides' then 'fields' else 'locations' end,
      jsonb_build_object('entries', r.entries));
  end loop;
end;
$$;
revoke execute on function public.log_rows(text, jsonb) from public, anon, authenticated;

create function public.rows_logged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if tg_op = 'INSERT' then
    select jsonb_agg(jsonb_build_object('old', null, 'new', to_jsonb(n))) into v_rows from new_rows n;
  elsif tg_op = 'DELETE' then
    select jsonb_agg(jsonb_build_object('old', to_jsonb(o), 'new', null)) into v_rows from old_rows o;
  else
    select jsonb_agg(jsonb_build_object('old', to_jsonb(o), 'new', to_jsonb(n))) into v_rows
    from new_rows n join old_rows o on o.id = n.id;
  end if;
  if v_rows is not null then
    perform public.log_rows(tg_table_name, v_rows);
  end if;
  return null;
end;
$$;

create trigger translations_logged_ins after insert on public.translations
  referencing new table as new_rows for each statement execute function public.rows_logged();
create trigger translations_logged_del after delete on public.translations
  referencing old table as old_rows for each statement execute function public.rows_logged();
create trigger translations_logged_upd after update on public.translations
  referencing old table as old_rows new table as new_rows for each statement execute function public.rows_logged();
create trigger overrides_logged_ins after insert on public.overrides
  referencing new table as new_rows for each statement execute function public.rows_logged();
create trigger overrides_logged_del after delete on public.overrides
  referencing old table as old_rows for each statement execute function public.rows_logged();
create trigger overrides_logged_upd after update on public.overrides
  referencing old table as old_rows new table as new_rows for each statement execute function public.rows_logged();
create trigger task_locations_logged_ins after insert on public.task_locations
  referencing new table as new_rows for each statement execute function public.rows_logged();
create trigger task_locations_logged_del after delete on public.task_locations
  referencing old table as old_rows for each statement execute function public.rows_logged();
create trigger task_locations_logged_upd after update on public.task_locations
  referencing old table as old_rows new table as new_rows for each statement execute function public.rows_logged();

-- Het spel zelf: aangemaakt, instellingen (naam, puzzels, nieuwsflitsen, ...)
-- en de templateversie.
create function public.games_logged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_keys jsonb;
begin
  if new.layer = 'base' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform public.log_game_change(new.org_id, new.id, null, 'created',
      jsonb_build_object('layer', new.layer, 'base_version', new.base_version));
    return null;
  end if;
  if new.base_version is distinct from old.base_version then
    perform public.log_game_change(new.org_id, new.id, null, 'template_version',
      jsonb_build_object('old', old.base_version, 'new', new.base_version));
  end if;
  if new.settings is distinct from old.settings then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_keys
    from (
      select k from jsonb_object_keys(new.settings || old.settings) k
      where (new.settings -> k) is distinct from (old.settings -> k)
    ) x;
    if jsonb_array_length(v_keys) > 0 then
      perform public.log_game_change(new.org_id, new.id, null, 'settings', jsonb_build_object('keys', v_keys));
    end if;
  end if;
  return null;
end;
$$;
create trigger games_logged after insert or update of settings, base_version on public.games
  for each row execute function public.games_logged();

-- Publiceren en terugzetten.
create function public.game_versions_logged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_game public.games;
begin
  select * into v_game from public.games where id = new.game_id;
  if v_game.layer = 'base' then
    return null;
  end if;
  perform public.log_game_change(v_game.org_id, v_game.id, null,
    case when new.restored_from is null then 'published' else 'restored' end,
    jsonb_build_object('version', new.version, 'note', new.note, 'from', new.restored_from,
                       'base_version', public.effective_base_version(v_game.id)));
  return null;
end;
$$;
create trigger game_versions_logged after insert on public.game_versions
  for each row execute function public.game_versions_logged();

-- Tickets aangemaakt en verwijderd.
create function public.sessions_logged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.sessions := case when tg_op = 'DELETE' then old else new end;
  v_game uuid;
  v_version integer;
begin
  select game_id, version into v_game, v_version from public.game_versions where id = v_row.game_version_id;
  perform public.log_game_change(v_row.org_id, v_game, v_row.id,
    case when tg_op = 'DELETE' then 'ticket_deleted' else 'ticket_created' end,
    jsonb_build_object('name', v_row.name, 'version', v_version));
  return null;
end;
$$;
create trigger sessions_logged after insert or delete on public.sessions
  for each row execute function public.sessions_logged();

revoke execute on function public.rows_logged(), public.games_logged(), public.game_versions_logged(),
  public.sessions_logged(), public.game_shares_in_use(), public.games_check_chain(), public.base_versions_in_use(), public.sessions_partner_minimum()
  from public, anon, authenticated;
