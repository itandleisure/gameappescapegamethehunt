# Eigen kaart: kaartbestand per stad met huisstijl per spel

Status: gebouwd, december 2026. Vervolg op het plan in `ontwerp.md` §2.1.

## In het kort

- **Kaartdata**: per speelstad één klein kaartbestand (`.pmtiles`), uitgeknipt uit de open wereldkaart van [Protomaps](https://protomaps.com) (OpenStreetMap-data). Geen account, geen sleutel, geen kosten per kaartweergave.
- **Opslag**: Supabase Storage, bak `kaarten` (openbaar leesbaar). Supabase heeft ongeveer 5 GB gratis dataverkeer per maand; een stad is enkele MB per team. Pas bij veel meer verkeer is Cloudflare R2 het overwegen waard (alleen het adres van de bestanden verandert dan).
- **Huisstijl**: per spel (en via de lagen ook per stad of klant) een `brand` in de kaartinstellingen: basisstijl, kleuren en wat er op de kaart staat. Wordt in de beheeromgeving ingesteld bij **Kaart › Kaartstijl › Eigen kaart (huisstijl)**.
- **Spelinhoud** (speelveld, opdrachten, extractiepunten, hunters) komt er zoals altijd als losse laag overheen.
- **Offline**: het kaartbestand van de stad gaat bij het aanmelden in zijn geheel naar de telefoon.

## Een stad toevoegen

1. GitHub › Actions › **Kaart per stad** › Run workflow.
2. Vul de naam in (bijvoorbeeld `Leeuwarden`). Het gebied mag leeg blijven (dan het gebied van de plaats volgens OpenStreetMap), maar beter is het gebied van het speelveld met wat marge. Dat staat in de beheeromgeving onder de huisstijl zolang er nog geen kaartbestand is.
3. De workflow knipt de stad uit de nieuwste wereldkaart (tot zoom 15, straatniveau; dieper vergroot de kaart zelf) en zet hem in `kaarten/steden/<stad>-<datum>.pmtiles`, en bij de eerste keer ook de letters en pictogrammen in `kaarten/assets/`.
4. De stad staat daarna in `kaarten/steden.json` en is te kiezen in de beheeromgeving. Een spel stelt zelf voor welke stad bij het speelveld past.

Een stad opnieuw knippen (nieuwere kaart) maakt een nieuw bestand met de nieuwe datum. Het oude blijft staan, zodat gepubliceerde spellen blijven werken tot je in het spel de nieuwe kiest en opnieuw publiceert.

## Hoe het werkt

| Onderdeel | Waar |
|---|---|
| Huisstijl → MapLibre-stijl, kant-en-klare huisstijlen, steden kiezen | `packages/engine/src/basemap.ts` (staat los van de rest van de engine) |
| Welke stijl een kaart tekent (eigen kaart of stijladres) | `packages/engine/src/own-map.ts` |
| Kaartinstellingen van een spel | `MapSource.brand` en `MapSource.tiles` in `packages/engine/src/types.ts` |
| Telefoon (native): downloaden en lezen van het bestand op de telefoon | `apps/player/src/services/map-download.ts`, `map-style.ts`, `ui/map/NativeMap.tsx` |
| Webapp en Expo Go | `apps/player/src/ui/map/web-map-html.ts` (pmtiles-lezer), `map-download.web.ts`, `web/sw.js` |
| Beheeromgeving | `apps/admin/src/editor/BrandMapEditor.tsx`, `app/spellen/[id]/kaart/page.tsx`, `src/lib/maplibre.ts` |
| Kaart knippen en uploaden | `scripts/kaart/knip-stad.mjs`, `.github/workflows/kaart-stad.yml` |
| Opslagbak | `supabase/migrations/20261214170000_kaarten.sql` |
| Kaartstijlen (Toner, Zwart-wit, Nacht, Schatkaart) in de opslag zetten (map `stijlen/`) | `scripts/kaart/stijlen-uploaden.mjs`, `.github/workflows/kaartstijlen.yml` (na elke merge die een stijl wijzigt) |

**Telefoon (native app).** MapLibre Native leest PMTiles zelf (`pmtiles://https://...` en `pmtiles://file://...`). Offline-pakketten van MapLibre werken niet met PMTiles, daarom downloadt de app bij het aanmelden het hele stadsbestand plus de letters en pictogrammen naar de eigen opslag van de app. Zodra dat klaar is, leest de kaart van de telefoon. Na het spel worden de bestanden weer verwijderd.

**Webapp.** MapLibre GL JS krijgt de pmtiles-lezer. Het hele stadsbestand gaat bij het aanmelden in de opslag van de browser; de kaart vraagt steeds stukjes op en de service worker snijdt die uit het bewaarde bestand. Getest met de kaartserver uit: de kaart tekent volledig uit de opslag.

**Oudere versies van de app** kennen de eigen kaart niet. Daarom blijft `styleUrl` altijd gevuld: die versies tonen dan gewoon de oude kaart.

**Later in andere apps**: dit is nu alleen voor The Hunt, maar zo opgezet dat het mee kan naar andere apps. `basemap.ts` heeft alleen `@protomaps/basemaps` nodig en kan zo worden overgenomen, en het knipscript werkt voor elk Supabase-project met een bak `kaarten`.

## Huisstijl

Een huisstijl (`MapBrand`) bestaat uit:

- `flavor`: basisstijl van Protomaps (`light`, `dark`, `white`, `grayscale`, `black`);
- `colors`: eigen kleuren per groep (land, water, groen, gebouwen, straten, straatranden, spoor, namen, rand om namen);
- `labels`, `pois`, `buildings`: straatnamen, pictogrammen en gebouwen aan of uit;
- `inside`: optioneel een tweede stijl binnen het speelveld (zoals The Hunt: zwart-wit buiten, kleur binnen). Alleen in de webkaart; de native app toont de buitenstijl;
- `advanced`: losse Protomaps-kleuren voor wie verder wil.

Kant-en-klaar: The Hunt, Zwart-wit, Nacht, Schatkaart en een gewone kleurenkaart.
