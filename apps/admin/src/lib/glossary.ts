/**
 * Woordenlijst per taal: vaste vertalingen en stijlafspraken die de vertaler
 * bij elke vertaling meekrijgt (bijvoorbeeld "Hunters blijft Hunters" of
 * "spreek aan met vous"). Staat in games.settings.glossary van het basisspel,
 * zodat steden en klanten dezelfde lijst gebruiken.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type Glossary = Record<string, string>;

export function glossaryOf(settings: Record<string, unknown> | null | undefined): Glossary {
  const raw = settings?.glossary;
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
}

/** Slaat de woordenlijst van één taal op (leeg: weghalen). Leest eerst de instellingen opnieuw. */
export async function saveGlossary(db: SupabaseClient, baseId: string, lang: string, text: string): Promise<Glossary> {
  const r = await db.from('games').select('settings').eq('id', baseId).single();
  if (r.error) throw new Error(r.error.message);
  const settings = ((r.data as { settings: Record<string, unknown> | null }).settings ?? {}) as Record<string, unknown>;
  const glossary = { ...glossaryOf(settings) };
  const value = text.trim().slice(0, 4000);
  if (value) glossary[lang] = value;
  else delete glossary[lang];
  const u = await db.from('games').update({ settings: { ...settings, glossary } }).eq('id', baseId);
  if (u.error) throw new Error(u.error.message);
  return glossary;
}
