-- =============================================================================
-- Nieuwsflitsen per variant
--
-- De snelknoppen van de spelleider staan centraal bij de organisatie
-- (org_settings.settings -> 'news' -> 'presets', Instellingen › Nieuwsflitsen).
-- Een stad of een op-maatvariant kan daar nu een eigen lijst tegenover zetten,
-- in games.settings -> 'news' -> 'presets'. Bijvoorbeeld een partner die zijn
-- variant van Amersfoort op maat maakt met eigen vragen en ook eigen
-- snelknoppen wil.
--
-- Welke lijst de spelleider in de app krijgt, voor de variant waarop de hunt
-- draait, van specifiek naar algemeen:
--   1. de op-maatvariant (klantvariant) zelf,
--   2. de stad eronder,
--   3. de centrale lijst van de organisatie van de hunt,
--   4. geen lijst: de app gebruikt de startset.
-- Het basisspel (de template) telt niet mee: dat is van de makers van het
-- spel, de centrale lijst is van de organisatie die de hunt speelt.
--
-- Net als de centrale lijst gelden wijzigingen meteen, ook voor hunts die al
-- bezig zijn: de lijst wordt bij het openen gelezen, niet bij het publiceren.
-- =============================================================================

create function public.session_news_presets(p_session uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with recursive chain as (
    select g.id, g.parent_id, g.layer, g.settings, 0 as depth
      from public.sessions s
      join public.game_versions v on v.id = s.game_version_id
      join public.games g on g.id = v.game_id
     where s.id = p_session
    union all
    select p.id, p.parent_id, p.layer, p.settings, c.depth + 1
      from chain c join public.games p on p.id = c.parent_id
     where c.depth < 5
  )
  select coalesce(
    (select c.settings #> '{news,presets}' from chain c
      where c.layer <> 'base' and jsonb_typeof(c.settings #> '{news,presets}') = 'array'
      order by c.depth limit 1),
    (select o.settings #> '{news,presets}' from public.org_settings o
       join public.sessions s on s.org_id = o.org_id
      where s.id = p_session and jsonb_typeof(o.settings #> '{news,presets}') = 'array')
  );
$$;
revoke execute on function public.session_news_presets(uuid) from public, anon, authenticated;

-- Snelknoppen (nu met de lijst van de variant) en de laatst verstuurde flitsen.
create or replace function public.leader_news(p_session uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_session_leader(p_session);
  return jsonb_build_object(
    'presets', public.session_news_presets(p_session),
    'sent', coalesce((
      select jsonb_agg(n.item order by n.at desc)
      from (
        select public.news_json(f) as item, f.created_at as at
          from public.news_flashes f
         where f.session_id = p_session and f.kind = 'leader'
         order by f.created_at desc
         limit 30
      ) n
    ), '[]'::jsonb)
  );
end;
$$;
