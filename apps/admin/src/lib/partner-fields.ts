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

/** Hoeveel opdrachten helemaal open staan voor partners. */
export function openTaskCount(rows: readonly OverridableRow[], taskIds: readonly string[]): number {
  return taskIds.filter((id) => isOpenForPartners(rows, id)).length;
}

/** Wijzigingen om alle opdrachten in één keer open of dicht te zetten. */
export function allPartnerFieldChanges(
  rows: readonly OverridableRow[],
  taskIds: readonly string[],
  open: boolean,
): { insert: PartnerFieldChanges['insert']; update: (PartnerFieldChanges['update'][number] & { task_id: string })[]; remove: { task_id: string; field: string }[] } {
  const out = { insert: [] as PartnerFieldChanges['insert'], update: [] as (PartnerFieldChanges['update'][number] & { task_id: string })[], remove: [] as { task_id: string; field: string }[] };
  for (const taskId of taskIds) {
    const c = partnerFieldChanges(rows, taskId, open);
    out.insert.push(...c.insert);
    out.update.push(...c.update.map((u) => ({ ...u, task_id: taskId })));
    out.remove.push(...c.remove.map((field) => ({ task_id: taskId, field })));
  }
  return out;
}
