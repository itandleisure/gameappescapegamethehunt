-- =============================================================================
-- Schuifje "Live" in plaats van de knop Publiceren
--
-- Een stad, klant- of partnerspel krijgt bij elke opgeslagen wijziging meteen
-- een nieuwe versie (dat doet de beheeromgeving). Het schuifje Live bepaalt of
-- het spel gebruikt mag worden voor nieuwe tickets, ook vanuit de webshop.
-- Standaard staat een spel live, zoals bij Loquiz.
--
-- * games.live: aan of uit. Een template (basisspel) heeft geen schuifje.
-- * Een spel dat uit staat, krijgt geen nieuwe echte tickets; een stad die
--   uit staat neemt de partner- en klantspellen eronder mee. Testtickets
--   kunnen wel, zodat je een spel kunt uitproberen voordat het live gaat.
--   Lopende tickets spelen gewoon door.
-- * Een nieuw partnerspel begint uit, zodat de partner eerst met testtickets
--   kan proberen en het daarna zelf live zet. (Een nieuwe stad zet de
--   beheeromgeving ook uit; die gaat live na de proefronde.)
-- * Aan- en uitzetten komt in het wijzigingenlog (soort 'live').
-- =============================================================================

alter table public.games add column if not exists live boolean not null default true;

create or replace function public.sessions_game_live()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_live boolean;
begin
  if new.test_mode then
    return new;
  end if;
  -- Bij bijwerken alleen controleren als een testticket een echt ticket wordt.
  if tg_op = 'UPDATE' and not old.test_mode then
    return new;
  end if;
  -- Het spel zelf en alles erboven (stad onder een partner- of klantspel)
  -- moet live staan: een stad die uit staat, neemt de varianten mee.
  with recursive chain(id, parent_id, live, depth) as (
    select g.id, g.parent_id, g.live, 0
    from public.game_versions v join public.games g on g.id = v.game_id
    where v.id = new.game_version_id
    union all
    select g.id, g.parent_id, g.live, c.depth + 1
    from chain c join public.games g on g.id = c.parent_id
    where c.depth < 10 and g.layer <> 'base'
  )
  select bool_and(live) into v_live from chain;
  if v_live is false then
    raise exception 'dit spel (of de stad eronder) staat niet live; zet het eerst live of maak een testticket'
      using errcode = 'P0009';
  end if;
  return new;
end;
$$;
create trigger sessions_game_live before insert or update of test_mode on public.sessions
  for each row execute function public.sessions_game_live();

create or replace function public.games_live_logged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.layer <> 'base' and new.live is distinct from old.live then
    perform public.log_game_change(new.org_id, new.id, null, 'live', jsonb_build_object('live', new.live));
  end if;
  return null;
end;
$$;
create trigger games_live_logged after update of live on public.games
  for each row execute function public.games_live_logged();

-- Open tickets die nog op een oudere versie spelen dan de nieuwste, voor de
-- knop "Lopende spelers bijwerken" (opslaan zet ze niet vanzelf over).
create or replace function public.live_sessions_behind(p_game uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_latest integer;
begin
  if not public.can_edit_game(p_game) then
    raise exception 'geen rechten voor dit spel' using errcode = '42501';
  end if;
  select max(version) into v_latest from public.game_versions where game_id = p_game;
  return (
    select jsonb_build_object(
      'sessions', count(distinct s.id),
      'teams', count(t.id) filter (where t.started_at is not null and t.ended_at is null)
    )
    from public.sessions s
    left join public.teams t on t.session_id = s.id
    where s.id in (select public.live_sessions_of(p_game, coalesce(v_latest, 0)))
  );
end;
$$;
revoke execute on function public.live_sessions_behind(uuid) from public, anon;
grant execute on function public.live_sessions_behind(uuid) to authenticated;

-- Een nieuw partnerspel begint uit (eerst testen, dan live zetten).
create or replace function public.games_partner_starts_offline()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.live := false;
  return new;
end;
$$;
create trigger games_partner_starts_offline before insert on public.games
  for each row when (new.layer = 'partner') execute function public.games_partner_starts_offline();
