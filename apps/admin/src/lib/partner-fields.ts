/**
 * Het vinkje "Partners mogen deze opdracht aanpassen" in de template. Het zet
 * de hele opdracht open voor partnerspellen: vraag, antwoord (ook het soort
 * antwoord, zodat een partner er een andere puzzel van kan maken), hints,
 * teksten en foto. Punten, locaties en het spelverloop blijven dicht.
 *
 * In de database is dat per veld een rij in overridable_fields met de laag
 * 'partner' erbij; een veld dat al open stond voor een stad of klant, houdt dat.
 */
import type { Layer, OverridableRow } from './game-model';

export const PARTNER_FIELDS = ['title', 'body', 'image', 'answer', 'hints', 'confirm', 'correctComment', 'wrongComment'] as const;

/** Staat de opdracht open voor partners (alle velden)? */
export function isOpenForPartners(rows: readonly OverridableRow[], taskId: string): boolean {
  return PARTNER_FIELDS.every((f) => rows.some((r) => r.task_id === taskId && r.field === f && r.layers.includes('partner')));
}

export interface PartnerFieldChanges {
  insert: { task_id: string; field: string; layers: Layer[] }[];
  update: { field: string; layers: Layer[] }[];
  remove: string[];
}

/** Wat er in overridable_fields moet veranderen om de opdracht open of dicht te zetten. */
export function partnerFieldChanges(rows: readonly OverridableRow[], taskId: string, open: boolean): PartnerFieldChanges {
  const out: PartnerFieldChanges = { insert: [], update: [], remove: [] };
  for (const field of PARTNER_FIELDS) {
    const row = rows.find((r) => r.task_id === taskId && r.field === field);
    if (open) {
      if (!row) out.insert.push({ task_id: taskId, field, layers: ['partner'] });
      else if (!row.layers.includes('partner')) out.update.push({ field, layers: [...row.layers, 'partner'] });
    } else if (row?.layers.includes('partner')) {
      const layers = row.layers.filter((l) => l !== 'partner');
      if (layers.length) out.update.push({ field, layers });
      else out.remove.push(field);
    }
  }
  return out;
}
