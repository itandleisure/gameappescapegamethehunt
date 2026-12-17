import { describe, expect, it } from 'vitest';
import { isOpenForPartners, partnerFieldChanges, PARTNER_FIELDS } from '../src/lib/partner-fields.js';
import type { OverridableRow } from '../src/lib/game-model.js';

const morse: OverridableRow[] = [
  { task_id: 't1', field: 'hints', layers: ['client'], label: null },
  { task_id: 't1', field: 'answer', layers: ['client'], label: 'Oplossing' },
  { task_id: 't2', field: 'body', layers: ['partner'], label: null },
];

describe('vinkje partners mogen aanpassen', () => {
  it('opent alle velden en laat bestaande lagen staan', () => {
    const c = partnerFieldChanges(morse, 't1', true);
    expect(c.update).toEqual([
      { field: 'answer', layers: ['client', 'partner'] },
      { field: 'hints', layers: ['client', 'partner'] },
    ]);
    expect(c.insert.map((r) => r.field)).toEqual(PARTNER_FIELDS.filter((f) => f !== 'answer' && f !== 'hints'));
    expect(c.remove).toEqual([]);
  });

  it('sluit weer: alleen de laag partner gaat eraf', () => {
    const open: OverridableRow[] = [
      ...PARTNER_FIELDS.map((field) => ({ task_id: 't1', field, layers: ['partner' as const], label: null })),
    ];
    open[3] = { ...open[3]!, layers: ['client', 'partner'] };
    expect(isOpenForPartners(open, 't1')).toBe(true);
    const c = partnerFieldChanges(open, 't1', false);
    expect(c.update).toEqual([{ field: PARTNER_FIELDS[3], layers: ['client'] }]);
    expect(c.remove).toHaveLength(PARTNER_FIELDS.length - 1);
  });

  it('half open telt als dicht', () => {
    expect(isOpenForPartners(morse, 't2')).toBe(false);
  });
});
