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

insert into storage.buckets (id, name, public, file_size_limit)
values ('kaarten', 'kaarten', true, 200 * 1024 * 1024)
on conflict (id) do update set public = true;
