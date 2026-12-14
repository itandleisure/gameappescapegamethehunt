/**
 * Verouderde vertalingen herkennen. Bij elke vertaling onthouden we van welke
 * brontekst (meestal het Nederlands) hij komt, in de tabel
 * translation_sources. Is de brontekst daarna veranderd, dan is de vertaling
 * verouderd. Puur, zodat het te testen is; laden en opslaan staan onderaan.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TranslationRow } from './game-model';
import { isBlank, type Translations } from './task-translate';

export interface SourceRow {
  entity: TranslationRow['entity'];
  entity_id: string;
  field: string;
  lang: string;
  source_text: string;
}

export interface StaleField {
  entity: TranslationRow['entity'];
  entity_id: string;
  field: string;
  lang: string;
  /** De brontekst zoals die nu is. */
  source: string;
  /** De (verouderde) vertaling. */
  text: string;
}

const k = (entity: string, id: string, field: string, lang: string) => `${entity}\u0000${id}\u0000${field}\u0000${lang}`;

/**
 * Vertalingen waarvan de brontekst is veranderd sinds ze zijn gemaakt of
 * met de hand zijn bijgewerkt. Een vertaling zonder bekende bron telt niet
 * als verouderd (dat weten we dan niet).
 */
export function staleTranslations(rows: readonly TranslationRow[], sources: readonly SourceRow[], source: string): StaleField[] {
  const recorded = new Map(sources.map((s) => [k(s.entity, s.entity_id, s.field, s.lang), s.source_text]));
  const current = new Map<string, string>();
  for (const r of rows) if (r.lang === source) current.set(k(r.entity, r.entity_id, r.field, ''), r.text);
  const out: StaleField[] = [];
  for (const r of rows) {
    if (r.lang === source || isBlank(r.text)) continue;
    const src = current.get(k(r.entity, r.entity_id, r.field, ''));
    if (src === undefined || isBlank(src)) continue;
    const was = recorded.get(k(r.entity, r.entity_id, r.field, r.lang));
    if (was !== undefined && was !== src) out.push({ entity: r.entity, entity_id: r.entity_id, field: r.field, lang: r.lang, source: src, text: r.text });
  }
  return out;
}

/** Per onderdeel (opdracht, regel …): de velden en talen die opnieuw vertaald moeten worden. */
export function staleJobs(stale: readonly StaleField[]): { entity: TranslationRow['entity']; key: string; texts: Record<string, string>; langs: string[]; pairs: Set<string> }[] {
  const jobs = new Map<string, { entity: TranslationRow['entity']; key: string; texts: Record<string, string>; langs: string[]; pairs: Set<string> }>();
  for (const s of stale) {
    const id = `${s.entity}\u0000${s.entity_id}`;
    if (!jobs.has(id)) jobs.set(id, { entity: s.entity, key: s.entity_id, texts: {}, langs: [], pairs: new Set() });
    const job = jobs.get(id)!;
    job.texts[s.field] = s.source;
    if (!job.langs.includes(s.lang)) job.langs.push(s.lang);
    job.pairs.add(`${s.field}\u0000${s.lang}`);
  }
  return [...jobs.values()];
}

/** Bronrijen voor vertalingen die net gemaakt zijn. */
export function sourcesForTranslations(
  entity: TranslationRow['entity'],
  entityId: string,
  sourceTexts: Record<string, string>,
  translations: Translations,
): SourceRow[] {
  const out: SourceRow[] = [];
  for (const [lang, byField] of Object.entries(translations)) {
    for (const [field, text] of Object.entries(byField)) {
      const src = sourceTexts[field];
      if (src === undefined || isBlank(text)) continue;
      out.push({ entity, entity_id: entityId, field, lang, source_text: src });
    }
  }
  return out;
}

type FieldTexts = Record<string, Partial<Record<string, string>>>;

/**
 * Bij opslaan: vertalingen die zijn gewijzigd (met de hand of door de
 * vertaalknop) gelden als bijgewerkt naar de brontekst van nu.
 */
export function sourcesForEdits(
  entity: TranslationRow['entity'],
  entityId: string,
  before: FieldTexts,
  after: FieldTexts,
  source: string,
): SourceRow[] {
  const out: SourceRow[] = [];
  for (const [field, texts] of Object.entries(after)) {
    const src = texts[source];
    if (src === undefined || isBlank(src)) continue;
    for (const [lang, text] of Object.entries(texts)) {
      if (lang === source || text === undefined || isBlank(text)) continue;
      if (before[field]?.[lang] === text) continue;
      out.push({ entity, entity_id: entityId, field, lang, source_text: src });
    }
  }
  return out;
}

export async function loadSources(db: SupabaseClient, gameId: string): Promise<SourceRow[]> {
  const out: SourceRow[] = [];
  // Per 1000 rijen: meer geeft de server niet in één keer.
  for (let from = 0; ; from += 1000) {
    const r = await db
      .from('translation_sources')
      .select('entity, entity_id, field, lang, source_text')
      .eq('game_id', gameId)
      .order('entity')
      .order('entity_id')
      .order('field')
      .order('lang')
      .range(from, from + 999);
    // Tabel nog niet live (migratie nog niet gedraaid): dan weten we niets.
    if (r.error) return out;
    out.push(...((r.data ?? []) as SourceRow[]));
    if ((r.data ?? []).length < 1000) return out;
  }
}

export async function recordSources(db: SupabaseClient, gameId: string, rows: readonly SourceRow[]): Promise<void> {
  if (!rows.length) return;
  const { error } = await db
    .from('translation_sources')
    .upsert(
      rows.map((r) => ({ ...r, game_id: gameId, updated_at: new Date().toISOString() })),
      { onConflict: 'game_id,entity,entity_id,field,lang' },
    );
  // Niet fataal: de vertaling zelf is wel opgeslagen.
  if (error) console.warn('Vertaalbron niet opgeslagen:', error.message);
}
