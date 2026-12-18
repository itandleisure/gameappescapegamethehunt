-- =============================================================================
-- Dashboard: tickets per partner, per stad en per maand
--
-- Voor het tabblad Dashboard in het beheer. Wij zien alle partners, een
-- partner ziet alleen zichzelf. Een partner met meerdere steden (Amersfoort en
-- Utrecht) krijgt een regel per stad; tickets van een op-maatvariant tellen
-- bij het partnerspel of de stad erboven.
--
-- - ticket_ledger.game_id: het spel van het ticket, zodat we per stad kunnen
--   tellen ook als de naam van het spel later verandert. Bestaande regels
--   krijgen het spel van hun ticket (als dat er nog is).
-- - ticket_stats(): aantallen per maand (Nederlandse tijd), per partner en per
--   stad. tickets telt precies zoals de facturatie: geen testtickets, geen
--   tickets die wij op "niet factureren" zetten, wel tickets die later zijn
--   verwijderd. test_tickets telt de testtickets apart, om te zien of een
--   partner de testmodus (gratis, opdrachten openen zonder op de plek te zijn)
--   vaak gebruikt.
-- =============================================================================

alter table public.ticket_ledger
  add column game_id uuid references public.games (id) on delete set null;

create or replace function public.sessions_ledger()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.organizations where id = coalesce(new.org_id, old.org_id) and is_platform) then
    return case when tg_op = 'DELETE' then old end;
  end if;
  if tg_op = 'INSERT' then
    insert into public.ticket_ledger (session_id, org_id, name, game_name, game_id, created_at, test_mode, max_teams)
    values (new.id, new.org_id, new.name, coalesce(public.session_game_name(new.game_version_id), ''),
            (select game_id from public.game_versions where id = new.game_version_id),
            new.created_at, new.test_mode, new.max_teams)
    on conflict (session_id) do nothing;
  elsif tg_op = 'UPDATE' then
    update public.ticket_ledger
    set name = new.name, test_mode = new.test_mode, max_teams = new.max_teams
    where session_id = new.id;
  else
    -- Vóór het verwijderen: daarna staat session_id al op leeg.
    update public.ticket_ledger set deleted_at = now() where session_id = old.id;
    return old;
  end if;
  return null;
end;
$$;
revoke execute on function public.sessions_ledger() from public, anon, authenticated;

update public.ticket_ledger l
set game_id = v.game_id
from public.sessions s join public.game_versions v on v.id = s.game_version_id
where s.id = l.session_id and l.game_id is null;

-- Naam van een spel in het beheer: settings.name (Nederlands, Engels of de
-- eerste taal), anders de sleutel.
create function public.game_display_name(p_game uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    nullif(case jsonb_typeof(g.settings -> 'name')
      when 'string' then g.settings ->> 'name'
      when 'object' then coalesce(g.settings -> 'name' ->> 'nl', g.settings -> 'name' ->> 'en',
                                  (select value from jsonb_each_text(g.settings -> 'name') limit 1))
    end, ''),
    g.slug)
  from public.games g where g.id = p_game
$$;
revoke execute on function public.game_display_name(uuid) from public, anon, authenticated;

-- Het partnerspel of de stad waar een spel bij hoort: het spel zelf of het
-- dichtstbijzijnde spel erboven met de laag partner of stad.
create function public.ticket_game_group(p_game uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  with recursive up as (
    select g.id, g.parent_id, g.layer::text as layer, 0 as depth from public.games g where g.id = p_game
    union all
    select g.id, g.parent_id, g.layer::text, up.depth + 1
    from public.games g join up on g.id = up.parent_id
    where up.layer not in ('partner', 'city') and up.depth < 10
  )
  select coalesce((select id from up where layer in ('partner', 'city') order by depth limit 1), p_game)
$$;
revoke execute on function public.ticket_game_group(uuid) from public, anon, authenticated;

-- Tickets per maand, partner en stad in [p_from, p_to).
-- p_org leeg: alle partners (alleen het platform). Anders die ene partner,
-- voor het platform of een lid van die partner.
create function public.ticket_stats(p_from timestamptz, p_to timestamptz, p_org uuid default null)
returns table (
  org_id uuid, partner text, month date, game_id uuid, game text, tickets integer, teams integer, max_teams integer,
  test_tickets integer
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_platform_admin() or (p_org is not null and public.is_member(p_org))) then
    raise exception 'geen toegang' using errcode = '42501';
  end if;
  return query
    with rows as (
      select l.org_id, l.teams, l.max_teams, l.test_mode,
             (date_trunc('month', l.created_at at time zone 'Europe/Amsterdam'))::date as month,
             case when l.game_id is null then null else public.ticket_game_group(l.game_id) end as grp,
             l.game_name
      from public.ticket_ledger l
      where (p_org is null or l.org_id = p_org)
        and (l.test_mode or not l.excluded)
        and l.created_at >= p_from and l.created_at < p_to
    )
    select r.org_id, o.name, r.month, r.grp,
           coalesce(public.game_display_name(r.grp), min(r.game_name)),
           (count(*) filter (where not r.test_mode))::integer,
           coalesce(sum(r.teams) filter (where not r.test_mode), 0)::integer,
           coalesce(sum(r.max_teams) filter (where not r.test_mode), 0)::integer,
           (count(*) filter (where r.test_mode))::integer
    from rows r join public.organizations o on o.id = r.org_id
    group by r.org_id, o.name, r.month, r.grp, case when r.grp is null then r.game_name end
    order by r.month, o.name, 5;
end;
$$;
revoke execute on function public.ticket_stats(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.ticket_stats(timestamptz, timestamptz, uuid) to authenticated;
