/**
 * Wijzigingenlog van spellen en tickets (tabel game_changes, zie migratie
 * 20261217110000_partnerspellen.sql). De database schrijft het log zelf; hier
 * staat alleen hoe het beheer het leest en toont.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { tKey } from './i18n';

export type ChangeKind =
  | 'texts'
  | 'fields'
  | 'locations'
  | 'settings'
  | 'template_version'
  | 'created'
  | 'published'
  | 'live'
  | 'restored'
  | 'ticket_created'
  | 'ticket_deleted';

export interface ChangeEntry {
  /** Wat er veranderde, bv. "puzzel-4 · body" of "puzzel-4 · track 2". */
  k: string;
  lang?: string;
  old: unknown;
  new: unknown;
}

export interface GameChange {
  id: number;
  created_at: string;
  updated_at: string;
  org_id: string;
  game_id: string | null;
  session_id: string | null;
  email: string | null;
  kind: ChangeKind;
  summary: Record<string, unknown>;
}

export const CHANGE_COLUMNS = 'id, created_at, updated_at, org_id, game_id, session_id, email, kind, summary';

/** Kopjes per soort wijziging (Nederlandse sleutels, vertaald met t()). */
export const KIND_LABEL: Record<ChangeKind, string> = {
  texts: tKey('Teksten aangepast'),
  fields: tKey('Opdrachten aangepast'),
  locations: tKey('Locaties aangepast'),
  settings: tKey('Instellingen aangepast'),
  template_version: tKey('Andere templateversie'),
  created: tKey('Spel aangemaakt'),
  published: tKey('Nieuwe versie'),
  live: tKey('Live aan of uit'),
  restored: tKey('Versie teruggezet'),
  ticket_created: tKey('Ticket aangemaakt'),
  ticket_deleted: tKey('Ticket verwijderd'),
};

/** Namen van velden in het log (het laatste stuk van k). */
const FIELD_LABEL: Record<string, string> = {
  title: tKey('titel'),
  body: tKey('tekst'),
  answer: tKey('antwoord'),
  confirm: tKey('bevestiging'),
  correctComment: tKey('reactie bij goed'),
  wrongComment: tKey('reactie bij fout'),
  image: tKey('foto'),
  points: tKey('punten'),
  name: tKey('naam'),
  hints: tKey('hints'),
};

/** Leesbare naam van een plek in het log: "puzzel-4 · body" → ["puzzel-4", "tekst"], "hint.1" → "hint 2". */
export function entryLabel(k: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const parts = k.split(' · ');
  const field = parts[parts.length - 1]!;
  const hint = /^hint\.(\d+)$/.exec(field);
  const option = /^option\.(\d+)$/.exec(field);
  const label = hint
    ? t('hint {n}', { n: Number(hint[1]) + 1 })
    : option
      ? t('keuze {n}', { n: Number(option[1]) + 1 })
      : FIELD_LABEL[field]
        ? t(FIELD_LABEL[field]!)
        : field;
  return [...parts.slice(0, -1), label].join(' · ');
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * De echte wijzigingen van een regel. Het beheer slaat een opdracht op als
 * "weghalen en opnieuw invoegen"; per plek (en taal) telt daarom de waarde
 * van vóór de eerste stap en die na de laatste. Wat daarna gelijk is, valt weg.
 */
export function changeEntries(change: Pick<GameChange, 'summary'>): ChangeEntry[] {
  const raw = Array.isArray(change.summary.entries) ? (change.summary.entries as ChangeEntry[]) : [];
  const byPlace = new Map<string, { first: ChangeEntry; last: ChangeEntry }>();
  for (const e of raw) {
    const key = `${e.k}\u0000${e.lang ?? ''}`;
    const seen = byPlace.get(key);
    if (seen) seen.last = e;
    else byPlace.set(key, { first: e, last: e });
  }
  const out: ChangeEntry[] = [];
  for (const { first, last } of byPlace.values()) {
    const entry: ChangeEntry = { k: first.k, old: first.old ?? null, new: last.new ?? null };
    if (first.lang) entry.lang = first.lang;
    if (!same(entry.old, entry.new)) out.push(entry);
  }
  return out;
}

/** Laat een regel zien? Een opslag die niets veranderde, niet. */
export function isVisible(change: Pick<GameChange, 'kind' | 'summary'>): boolean {
  if (change.kind === 'texts' || change.kind === 'fields' || change.kind === 'locations') return changeEntries(change).length > 0;
  return true;
}

/** Een waarde uit het log als korte tekst. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return '–';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const v = value as Record<string, unknown>;
  if (v.type === 'text' && Array.isArray(v.accepted)) return (v.accepted as unknown[]).join(', ');
  if (v.type === 'number' && v.value !== undefined) return String(v.value);
  if (typeof v.lat === 'number' && typeof v.lng === 'number') return `${(v.lat as number).toFixed(5)}, ${(v.lng as number).toFixed(5)}`;
  const text = JSON.stringify(value);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

/** De laatste regels uit het log, van één organisatie of één spel. */
export async function loadGameChanges(
  db: SupabaseClient,
  filter: { orgId?: string; orgIds?: string[]; gameId?: string; gameIds?: string[] },
  limit = 200,
): Promise<GameChange[]> {
  let q = db.from('game_changes').select(CHANGE_COLUMNS).order('updated_at', { ascending: false }).limit(limit);
  if (filter.orgId) q = q.eq('org_id', filter.orgId);
  if (filter.orgIds) q = q.in('org_id', filter.orgIds.length ? filter.orgIds : ['00000000-0000-0000-0000-000000000000']);
  if (filter.gameId) q = q.eq('game_id', filter.gameId);
  if (filter.gameIds) q = q.in('game_id', filter.gameIds.length ? filter.gameIds : ['00000000-0000-0000-0000-000000000000']);
  const r = await q;
  if (r.error) throw new Error(r.error.message);
  return ((r.data ?? []) as GameChange[]).filter(isVisible);
}
