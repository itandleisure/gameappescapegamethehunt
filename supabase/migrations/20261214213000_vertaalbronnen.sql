-- Vertaalbronnen: van welke brontekst (meestal het Nederlands) een vertaling
-- komt. Wijzigt de brontekst daarna, dan ziet de beheeromgeving dat de
-- vertaling verouderd is en kan ze alleen die velden opnieuw laten vertalen,
-- zonder vertalingen die met de hand zijn verbeterd te overschrijven.
--
-- Los van translations, omdat de beheeromgeving die rijen bij opslaan
-- weggooit en opnieuw schrijft.

create table if not exists public.translation_sources (
  game_id uuid not null references public.games (id) on delete cascade,
  entity text not null,
  entity_id text not null,
  field text not null,
  lang text not null,
  source_text text not null,
  updated_at timestamptz not null default now(),
  primary key (game_id, entity, entity_id, field, lang)
);

alter table public.translation_sources enable row level security;

drop policy if exists translation_sources_select on public.translation_sources;
create policy translation_sources_select on public.translation_sources for select to authenticated
  using (public.can_view_game(game_id));

drop policy if exists translation_sources_write on public.translation_sources;
create policy translation_sources_write on public.translation_sources for all to authenticated
  using (public.can_edit_game(game_id))
  with check (public.can_edit_game(game_id));

-- Beginstand: wat er nu staat, geldt als bijgewerkt. Bron is het Nederlands,
-- of de standaardtaal als het spel geen Nederlands heeft.
insert into public.translation_sources (game_id, entity, entity_id, field, lang, source_text)
select t.game_id, t.entity, t.entity_id, t.field, t.lang, s.text
  from public.translations t
  join public.games g on g.id = t.game_id
  join public.translations s
    on s.game_id = t.game_id and s.entity = t.entity and s.entity_id = t.entity_id and s.field = t.field
   and s.lang = case when 'nl' = any (g.languages) then 'nl' else g.default_language end
 where t.lang <> s.lang
on conflict do nothing;
