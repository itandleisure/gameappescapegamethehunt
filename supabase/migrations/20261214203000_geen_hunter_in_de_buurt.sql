-- =============================================================================
-- Waarschuwing "Hunter in de buurt" weg
--
-- Een team krijgt nooit meer een melding, trilling of rood scherm dat er een
-- Hunter (spelleider) in de buurt is. De server rekent het ook niet meer uit:
-- team_signals geeft geen 'hunter_near' meer terug en hunter_nearby verdwijnt.
-- Een oudere app die nog naar 'hunter_near' kijkt, ziet dan "nee" en
-- waarschuwt dus ook niet meer.
--
-- De posities van de Hunters (session_leaders) blijven alleen voor de
-- spelleiding zelf; teams zien ze nooit.
-- =============================================================================

create or replace function public.team_signals(p_team uuid, p_since double precision default 0, p_news_since double precision default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_session uuid;
  v_auto jsonb;
begin
  if not public.is_team_member(p_team) then
    raise exception 'geen lid van dit team' using errcode = '42501';
  end if;
  select session_id into v_session from public.teams where id = p_team;
  v_auto := public.session_news_auto(v_session);
  return jsonb_build_object(
    'caught', coalesce((
      select jsonb_agg(c order by c.at)
      from (
        select e.id, e.team_id, t.name as team_name, (e.payload ->> 'points')::numeric as points,
               floor(extract(epoch from e.server_time) * 1000)::bigint as at
          from public.events e join public.teams t on t.id = e.team_id
         where t.session_id = v_session and e.type = 'caught'
           and floor(extract(epoch from e.server_time) * 1000) > coalesce(p_since, 0)
         order by e.server_time desc
         limit 20
      ) c
    ), '[]'::jsonb),
    'news', coalesce((
      select jsonb_agg(n.item order by n.at)
      from (
        select public.news_json(f) as item, f.created_at as at
          from public.news_flashes f
         where p_news_since is not null
           and f.session_id = v_session
           and floor(extract(epoch from f.created_at) * 1000) > p_news_since
           -- Eigen nieuws niet: dat weet het team zelf al.
           and (f.team_id is null or f.team_id <> p_team)
           and (f.kind = 'leader' or coalesce((v_auto ->> f.kind)::boolean, true))
         order by f.created_at desc
         limit 20
      ) n
    ), '[]'::jsonb),
    'news_auto', v_auto
  );
end;
$$;
revoke execute on function public.team_signals(uuid, double precision, double precision) from public, anon;
grant execute on function public.team_signals(uuid, double precision, double precision) to authenticated;

drop function public.hunter_nearby(uuid);
