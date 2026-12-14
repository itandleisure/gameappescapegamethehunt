#!/usr/bin/env node
/**
 * Knipt het kaartbestand van één stad uit de open wereldkaart van Protomaps
 * en zet het in de Supabase-opslag (bak "kaarten"), samen met de letters en
 * pictogrammen. Draait in GitHub › Actions › Kaart per stad
 * (.github/workflows/kaart-stad.yml); zie docs/kaart.md.
 *
 *   node scripts/kaart/knip-stad.mjs --naam "Leeuwarden" [--id leeuwarden]
 *        [--bbox west,zuid,oost,noord] [--maxzoom 15]
 *        [--assets ./basemaps-assets [--assets-opnieuw]]
 *
 * Nodig: het programma `pmtiles` (go-pmtiles) in het pad, en
 * SUPABASE_URL + SUPABASE_SERVICE_KEY in de omgeving.
 * Zonder --bbox zoekt het script het gebied van de plaats op bij OpenStreetMap (Nominatim).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'ja']] : acc), []),
);
const BUCKET = 'kaarten';
const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY ?? '';
const out = (msg) => console.log(msg);
const fail = (msg) => {
  console.error(`Fout: ${msg}`);
  process.exit(1);
};

function slug(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** West, zuid, oost, noord uit "w,s,e,n". */
function parseBbox(text) {
  const p = String(text).split(',').map((v) => Number(v.trim()));
  if (p.length !== 4 || p.some((v) => !Number.isFinite(v))) throw new Error(`Ongeldig gebied: ${text} (verwacht west,zuid,oost,noord)`);
  const [w, s, e, n] = p;
  if (w >= e || s >= n) throw new Error(`Ongeldig gebied: ${text} (west < oost en zuid < noord)`);
  return [w, s, e, n];
}

async function lookup(name) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(name)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'kaart-per-stad-workflow/1.0' } });
  if (!res.ok) throw new Error(`Nominatim: ${res.status}`);
  const [hit] = await res.json();
  if (!hit) throw new Error(`Plaats "${name}" niet gevonden; geef --bbox.`);
  const [s, n, w, e] = hit.boundingbox.map(Number);
  return { bbox: [w, s, e, n], label: hit.display_name };
}

/** Nieuwste dagelijkse wereldkaart van Protomaps (de bouwsels blijven een paar dagen staan). */
async function latestBuild() {
  for (let back = 0; back < 14; back++) {
    const d = new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://build.protomaps.com/${d}.pmtiles`;
    const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (res?.ok) return { url, date: d };
  }
  throw new Error('Geen recente wereldkaart gevonden op build.protomaps.com.');
}

async function upload(path, body, contentType, cacheControl = '31536000') {
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': contentType, 'x-upsert': 'true', 'cache-control': `max-age=${cacheControl}` },
    body,
  });
  if (!res.ok) throw new Error(`Uploaden ${path} mislukt: ${res.status} ${await res.text()}`);
}

const publicUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;

/** Letters (alleen de Noto Sans-varianten die de stijlen gebruiken) en pictogrammen uit protomaps/basemaps-assets. */
async function uploadAssets(dir, force) {
  const probe = await fetch(publicUrl('assets/sprites/v4/light.json'), { method: 'HEAD' }).catch(() => null);
  if (probe?.ok && !force) {
    out('Letters en pictogrammen staan er al.');
    return;
  }
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  for (const font of ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']) {
    const d = join(dir, 'fonts', font);
    if (!existsSync(d)) fail(`Letters ontbreken: ${d}`);
    walk(d);
  }
  walk(join(dir, 'sprites', 'v4'));
  out(`Letters en pictogrammen uploaden (${files.length} bestanden)…`);
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const file = files[next++];
      const rel = relative(dir, file).split('\\').join('/');
      const type = rel.endsWith('.png') ? 'image/png' : rel.endsWith('.json') ? 'application/json' : 'application/x-protobuf';
      await upload(`assets/${rel}`, readFileSync(file), type, '604800');
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  out('Letters en pictogrammen staan klaar.');
}

async function main() {
  if (!SUPABASE_URL || !KEY) fail('SUPABASE_URL en SUPABASE_SERVICE_KEY zijn nodig.');
  if (!args.naam && !args.bbox && !args.assets) fail('Geef --naam (en eventueel --bbox) of alleen --assets.');
  if (args.assets) await uploadAssets(args.assets, args['assets-opnieuw'] === 'ja');
  if (!args.naam && !args.bbox) return;

  const found = args.bbox ? { bbox: parseBbox(args.bbox), label: args.naam ?? 'gebied' } : await lookup(args.naam);
  const name = args.naam ?? found.label;
  const id = slug(args.id ?? name);
  const maxzoom = Number(args.maxzoom ?? 15);
  const [w, s, e, n] = found.bbox;
  out(`Stad: ${name} (${id}), gebied ${found.bbox.join(',')} (${found.label}), tot zoom ${maxzoom}`);

  const build = await latestBuild();
  out(`Wereldkaart: ${build.url}`);
  const file = join(process.env.RUNNER_TEMP ?? '/tmp', `${id}.pmtiles`);
  const run = spawnSync('pmtiles', ['extract', build.url, file, `--bbox=${w},${s},${e},${n}`, `--maxzoom=${maxzoom}`], { stdio: 'inherit' });
  if (run.status !== 0) fail('pmtiles extract mislukt.');
  const size = statSync(file).size;
  out(`Kaartbestand: ${(size / 1024 / 1024).toFixed(1)} MB`);

  const path = `steden/${id}-${build.date}.pmtiles`;
  await upload(path, readFileSync(file), 'application/vnd.pmtiles');

  // Lijst met steden bijwerken (een nieuwe kaart van dezelfde stad vervangt de oude in de lijst;
  // het oude bestand blijft staan, zodat gepubliceerde spellen blijven werken tot ze opnieuw kiezen).
  const listRes = await fetch(`${publicUrl('steden.json')}?t=${Date.now()}`);
  const list = listRes.ok ? await listRes.json() : { cities: [] };
  const cities = (Array.isArray(list.cities) ? list.cities : []).filter((c) => c.id !== id);
  cities.push({ id, name, bbox: [w, s, e, n], url: publicUrl(path), built: build.date, size });
  cities.sort((a, b) => a.name.localeCompare(b.name));
  await upload('steden.json', JSON.stringify({ cities }, null, 2), 'application/json', '60');
  out(`Klaar: ${publicUrl(path)}`);
  out('Kies dit kaartbestand in de beheeromgeving bij Kaart › Kaartstijl › Eigen kaart.');
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
