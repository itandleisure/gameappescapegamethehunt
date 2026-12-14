-- -----------------------------------------------------------------------------
-- Eigen kaart (zie docs/kaart.md): kaartbestanden per stad (PMTiles, uit de
-- open wereldkaart van Protomaps), plus letters en pictogrammen.
--
--   kaarten/steden.json             lijst met steden en hun kaartbestand
--   kaarten/steden/<stad>-<datum>.pmtiles
--   kaarten/assets/fonts/...        letters voor straatnamen
--   kaarten/assets/sprites/v4/...   pictogrammen
--
-- Openbaar leesbaar, zodat elke app (The Hunt, en later ook andere spellen
-- en merken) de kaart met een gewoon adres kan laden. Alleen de workflow
-- "Kaart per stad" (met de servicesleutel) zet er bestanden in; daarom geen
-- policies voor schrijven.
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('kaarten', 'kaarten', true)
on conflict (id) do update set public = true;

-- Kaartbestanden tot 200 MB (een stad is meestal enkele MB tot enkele tientallen MB).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    update storage.buckets set file_size_limit = 200 * 1024 * 1024 where id = 'kaarten';
  end if;
end $$;
