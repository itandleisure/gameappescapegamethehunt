/*
 * Service worker van de webapp (speler-app in de browser). Gemaakt door
 * scripts/web-build.mjs, dat de versie en de lijst met bestanden invult.
 *
 * - De app zelf (pagina, scripts, plaatjes) staat na de eerste keer op de
 *   telefoon, zodat hij ook zonder bereik opstart.
 * - Kaartdelen (tegels, letters, plaatjes) komen eerst uit de opslag: die zet
 *   de app er bij het aanmelden in voor het speelveld (map-download.web.ts),
 *   en alles wat de kaart onderweg laadt komt er ook bij.
 * - Beschrijvingen van de kaart (stijl en tegelbeschrijving, .json) komen
 *   eerst van het netwerk. OpenFreeMap zet elke week nieuwe tegels online in
 *   een nieuwe map en haalt oude weg; een bewaarde tegelbeschrijving wijst dan
 *   naar tegels die niet meer bestaan en de kaart blijft leeg. Zonder bereik
 *   komt de bewaarde versie.
 * - Eigen kaart (Supabase-opslag, map kaarten/): letters en pictogrammen
 *   eerst uit de opslag. Het kaartbestand (.pmtiles) vraagt de kaart in
 *   stukjes op (Range); staat het hele bestand in de opslag (gezet door
 *   map-download.web.ts), dan snijden we het stukje daaruit, ook zonder bereik.
 * - De server (Supabase) gaat verder altijd rechtstreeks; zonder bereik bewaart het
 *   spel zelf wat er nog verstuurd moet worden.
 */
const VERSION = '__VERSION__';
const BASE = '__BASE__';
const PRECACHE = __PRECACHE__;
const EXTERNAL = __EXTERNAL__;
const APP_CACHE = 'hunt-app-' + VERSION;
const MAP_CACHE = 'hunt-kaart';
const MAP_HOSTS = ['tiles.openfreemap.org', 'api.maptiler.com', 'unpkg.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      await cache.addAll(PRECACHE);
      // Kaartbibliotheek; mag mislukken (dan bij het eerste gebruik).
      await Promise.all(EXTERNAL.map((url) => cache.add(new Request(url, { mode: 'cors' })).catch(() => undefined)));
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('hunt-app-') && key !== APP_CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** Eerst uit de opslag, anders ophalen en bewaren. */
async function cacheFirst(request, cacheName) {
  const hit = await caches.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') {
    const cache = await caches.open(cacheName);
    await cache.put(request, res.clone()).catch(() => undefined);
  }
  return res;
}

/** Kaartdelen die niet veranderen: tegels, letters en plaatjes. */
function isMapAsset(url) {
  return /\.(pbf|mvt|png|jpe?g|webp|js|css)$/i.test(url.pathname) || url.pathname.startsWith('/fonts/');
}

/** Eerst het netwerk (met een korte wachttijd), zonder bereik de bewaarde versie. */
async function networkFirst(request, cacheName) {
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('traag')), 4000)),
    ]);
    if (res.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(request, res.clone()).catch(() => undefined);
      return res;
    }
  } catch {
    // geen bereik of te traag
  }
  return (await caches.match(request, { ignoreVary: true })) || fetch(request);
}

/** De pagina: eerst het netwerk (nieuwste versie), zonder bereik de bewaarde pagina. */
async function page(request) {
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('traag')), 5000)),
    ]);
    if (res.ok) return res;
  } catch {
    // geen bereik of te traag
  }
  return (await caches.match(BASE + '/index.html')) || (await caches.match(BASE)) || Response.error();
}

/** Map met de eigen kaart in de Supabase-opslag. */
function isOwnMap(url) {
  return url.pathname.includes('/storage/v1/object/public/kaarten/');
}

/** Laatst gelezen kaartbestand in het geheugen, zodat niet elk stukje het hele bestand opnieuw leest. */
const pmtilesMemory = new Map();
/** Stukje uit het bewaarde kaartbestand; zonder bewaard bestand gewoon van het netwerk. */
async function pmtilesRangeCached(request) {
  const key = request.url.split('?')[0];
  let body = pmtilesMemory.get(key);
  if (!body) {
    const hit = await caches.match(request.url, { ignoreVary: true, ignoreSearch: true });
    if (!hit) return fetch(request);
    body = await hit.arrayBuffer();
    pmtilesMemory.clear();
    pmtilesMemory.set(key, body);
  }
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) return new Response(body.slice(0), { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.byteLength) } });
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : body.byteLength - 1, body.byteLength - 1);
  if (start >= body.byteLength) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + body.byteLength } });
  const part = body.slice(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(part.byteLength),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + body.byteLength,
    },
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (!url.pathname.startsWith(BASE + '/') && url.pathname !== BASE) return;
    if (request.mode === 'navigate') return event.respondWith(page(request));
    if (url.pathname.endsWith('/sw.js')) return;
    return event.respondWith(cacheFirst(request, APP_CACHE));
  }
  if (isOwnMap(url)) {
    if (url.pathname.endsWith('.pmtiles')) return event.respondWith(pmtilesRangeCached(request));
    // Lijst met steden en de kaartstijlen kunnen wijzigen: eerst het netwerk.
    if (url.pathname.endsWith('/steden.json') || url.pathname.includes('/kaarten/stijlen/')) return event.respondWith(networkFirst(request, MAP_CACHE));
    return event.respondWith(cacheFirst(request, MAP_CACHE));
  }
  if (MAP_HOSTS.includes(url.hostname)) {
    if (url.hostname === 'unpkg.com') return event.respondWith(cacheFirst(request, APP_CACHE));
    event.respondWith(isMapAsset(url) ? cacheFirst(request, MAP_CACHE) : networkFirst(request, MAP_CACHE));
  }
});
