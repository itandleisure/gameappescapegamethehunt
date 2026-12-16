-- =============================================================================
-- Nieuwsflitsen: wie heeft wat aangepast
--
-- Nu meerdere mensen in het beheer werken, houden we bij wie de nieuwsflitsen
-- aanpast: de centrale lijst en de automatische flitsen
-- (org_settings.settings -> 'news') en de eigen snelknoppen van een stad of
-- op-maatvariant (games.settings -> 'news').
--
-- Een trigger schrijft bij elke echte wijziging een regel in news_changes, met
-- het account (en het e-mailadres van dat moment, zodat de naam blijft staan
-- als het account later weg is). Zo werkt het ook als iemand buiten het
-- beheer om schrijft, en kan niemand de geschiedenis zelf aanpassen.
--
-- Lezen: leden van de organisatie waar de lijst bij hoort, en het platform.
-- =============================================================================

create table public.news_changes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Leeg bij de centrale lijst van de organisatie.
  game_id uuid references public.games (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  email text,
  -- Wat er veranderd is:
  --   centraal: 'presets' (snelknoppen), 'presets_default' (terug naar de startset), 'auto' (automatische flitsen)
  --   spel:     'own_on' (eigen snelknoppen aangezet), 'own_changed', 'own_off' (volgt weer de lijst erboven)
  changes text[] not null check (cardinality(changes) > 0)
);
create index news_changes_org_idx on public.news_changes (org_id, created_at desc);
create index news_changes_game_idx on public.news_changes (game_id, created_at desc) where game_id is not null;

alter table public.news_changes enable row level security;
create policy news_changes_select on public.news_changes for select to authenticated
  using (public.is_platform_admin() or public.is_member(org_id));
revoke all on public.news_changes from anon, authenticated;
grant select on public.news_changes to authenticated;

create function public.log_news_change(p_org uuid, p_game uuid, p_changes text[])
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if cardinality(p_changes) = 0 then
    return;
  end if;
  insert into public.news_changes (org_id, game_id, user_id, email, changes)
  values (p_org, p_game, auth.uid(), (select email from auth.users where id = auth.uid()), p_changes);
end;
$$;
revoke execute on function public.log_news_change(uuid, uuid, text[]) from public, anon, authenticated;

-- Centrale lijst en automatische flitsen.
create function public.org_settings_news_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op = 'UPDATE' then old.settings -> 'news' end;
  v_new jsonb := new.settings -> 'news';
  v_changes text[] := '{}';
  v_old_presets jsonb := case when jsonb_typeof(v_old -> 'presets') = 'array' then v_old -> 'presets' end;
  v_new_presets jsonb := case when jsonb_typeof(v_new -> 'presets') = 'array' then v_new -> 'presets' end;
begin
  if v_new_presets is distinct from v_old_presets then
    v_changes := v_changes || case when v_new_presets is null then 'presets_default' else 'presets' end;
  end if;
  if coalesce(v_new -> 'auto', '{}'::jsonb) is distinct from coalesce(v_old -> 'auto', '{}'::jsonb) then
    v_changes := v_changes || 'auto'::text;
  end if;
  perform public.log_news_change(new.org_id, null, v_changes);
  return null;
end;
$$;
create trigger org_settings_news_changed after insert or update of settings on public.org_settings
  for each row execute function public.org_settings_news_changed();

-- Eigen snelknoppen van een stad of op-maatvariant.
create function public.games_news_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op = 'UPDATE' and jsonb_typeof(old.settings #> '{news,presets}') = 'array'
                      then old.settings #> '{news,presets}' end;
  v_new jsonb := case when jsonb_typeof(new.settings #> '{news,presets}') = 'array'
                      then new.settings #> '{news,presets}' end;
begin
  if new.layer = 'base' or v_new is not distinct from v_old then
    return null;
  end if;
  perform public.log_news_change(new.org_id, new.id, array[
    case when v_old is null then 'own_on' when v_new is null then 'own_off' else 'own_changed' end
  ]);
  return null;
end;
$$;
create trigger games_news_changed after insert or update of settings on public.games
  for each row execute function public.games_news_changed();
