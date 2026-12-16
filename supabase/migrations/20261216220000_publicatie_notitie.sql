-- Notitie bij een gepubliceerde versie.
--
-- Bij Publiceren kan het team kort opschrijven wat er veranderd is
-- ("locatie puzzel 3 verplaatst"). De notitie staat op de pagina Versies,
-- naast de automatische lijst met wijzigingen. Achteraf aanpassen kan ook,
-- door wie het spel mag bewerken. Het pakket zelf blijft vast.

alter table public.game_versions
  add column note text check (note is null or length(note) <= 2000);

create policy game_versions_update on public.game_versions for update to authenticated
  using (public.can_edit_game(game_id))
  with check (public.can_edit_game(game_id));
-- Alleen de notitie: het pakket, het nummer en wie publiceerde blijven vast.
revoke update on public.game_versions from authenticated;
grant update (note) on public.game_versions to authenticated;

-- Publiceren: zelfde als voorheen, met een optionele notitie.
drop function public.publish_game_version(uuid, jsonb);
create function public.publish_game_version(p_game uuid, p_package jsonb, p_note text default null)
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
  insert into public.game_versions (game_id, version, package, published_by, note)
  values (
    p_game,
    v_next,
    jsonb_set(
      jsonb_set(p_package, '{version}', to_jsonb(v_next)),
      '{publishedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint)
    ),
    auth.uid(),
    nullif(btrim(p_note), '')
  )
  returning * into v_version;
  return v_version;
end;
$$;
revoke execute on function public.publish_game_version(uuid, jsonb, text) from public, anon;
grant execute on function public.publish_game_version(uuid, jsonb, text) to authenticated;
