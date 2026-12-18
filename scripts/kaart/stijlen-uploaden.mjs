#!/usr/bin/env node
/**
 * Zet de kaartstijlen uit apps/admin/public/kaart/ (*.json en de plaatjes) in
 * de Supabase-opslag, bak "kaarten", map stijlen/. De app laadt ze daar
 * vandaan (zie STYLE_BASE in packages/engine/src/types.ts), zodat de
 * repository privé kan. Draait vanzelf na elke merge die een stijl wijzigt
 * (.github/workflows/kaartstijlen.yml).
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/kaart/stijlen-uploaden.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';

const BUCKET = 'kaarten';
const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY ?? '';
if (!SUPABASE_URL || !KEY) {
  console.error('Fout: SUPABASE_URL en SUPABASE_SERVICE_KEY zijn nodig.');
  process.exit(1);
}

const dir = new URL('../../apps/admin/public/kaart/', import.meta.url);
const TYPES = { '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

for (const name of readdirSync(dir).sort()) {
  const ext = name.slice(name.lastIndexOf('.'));
  const type = TYPES[ext];
  if (!type) continue;
  const body = readFileSync(new URL(name, dir));
  if (ext === '.json') JSON.parse(body.toString('utf8')); // kapotte stijl niet uploaden
  // Kort in de cache: een gewijzigde stijl is binnen een paar minuten overal te zien.
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/stijlen/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': type, 'x-upsert': 'true', 'cache-control': 'max-age=300' },
    body,
  });
  if (!res.ok) {
    console.error(`Fout: uploaden ${name} mislukt: ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  console.log(`- ${name}: ${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/stijlen/${encodeURIComponent(name)}`);
}
