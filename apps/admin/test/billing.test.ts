import { describe, expect, it } from 'vitest';
import {
  buildInvoice,
  centsToInput,
  currentPeriod,
  invoiceReference,
  overviewTotal,
  parseMoney,
  period,
  previousPeriod,
  shiftPeriod,
  type BillingDetail,
} from '../src/lib/billing.js';

describe('perioden', () => {
  it('maand en kwartaal', () => {
    const m = period('month', 2026, 12);
    expect(m.from).toEqual(new Date(2026, 11, 1));
    expect(m.to).toEqual(new Date(2027, 0, 1));
    const q = period('quarter', 2026, 2);
    expect(q.from).toEqual(new Date(2026, 3, 1));
    expect(q.to).toEqual(new Date(2026, 6, 1));
  });

  it('vorige periode over de jaargrens', () => {
    const jan = new Date(2027, 0, 15);
    expect(previousPeriod('month', jan)).toMatchObject({ year: 2026, index: 12 });
    expect(previousPeriod('quarter', jan)).toMatchObject({ year: 2026, index: 4 });
    expect(currentPeriod('quarter', new Date(2026, 11, 17))).toMatchObject({ year: 2026, index: 4 });
    expect(shiftPeriod(period('month', 2026, 12), 1)).toMatchObject({ year: 2027, index: 1 });
    expect(shiftPeriod(period('quarter', 2026, 1), -1)).toMatchObject({ year: 2025, index: 4 });
  });

  it('kenmerk', () => {
    expect(invoiceReference(period('month', 2026, 3), 'Partner Amersfoort')).toBe('2026-03-PARTNER-AMERSFOORT');
    expect(invoiceReference(period('quarter', 2026, 4), 'Café Zürich')).toBe('2026-Q4-CAFE-ZURICH');
  });
});

describe('bedragen invoeren', () => {
  it('leest komma en punt', () => {
    expect(parseMoney('25')).toBe(2500);
    expect(parseMoney('25,5')).toBe(2550);
    expect(parseMoney('€ 12.50')).toBe(1250);
    expect(parseMoney('1.234,56')).toBe(123456);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNaN();
    expect(centsToInput(3500)).toBe('35,00');
    expect(centsToInput(null)).toBe('');
  });
});

describe('conceptfactuur', () => {
  const detail: BillingDetail = {
    partner: 'Partner Amersfoort',
    billing: { org_id: 'x', ticket_price_cents: 3500, ticket_vat_rate: 21, company: 'Amersfoort Events BV' },
    tickets: [
      { id: '1', name: 'Bakker', game: 'The Hunt Amersfoort', created_at: '2026-12-03', teams: 2, max_teams: 4, deleted: false, excluded: false },
      { id: '2', name: 'Jansen', game: 'The Hunt Amersfoort', created_at: '2026-12-05', teams: 1, max_teams: null, deleted: true, excluded: false },
      { id: '3', name: 'Fout', game: 'The Hunt Amersfoort', created_at: '2026-12-06', teams: 0, max_teams: null, deleted: false, excluded: true },
    ],
    lines: [
      { order: 1001, date: '2026-12-04', status: 'sent', name: 'Morsecodepuzzel', kind: 'puzzle', quantity: 2, unit_price_cents: 2500, vat_rate: 21, note: null },
      { order: 1002, date: '2026-12-09', status: 'new', name: 'Morsecodepuzzel', kind: 'puzzle', quantity: 1, unit_price_cents: 2500, vat_rate: 21, note: null },
      { order: 1002, date: '2026-12-09', status: 'new', name: 'Spelboekjes', kind: 'booklet', quantity: 10, unit_price_cents: 150, vat_rate: 9, note: null },
    ],
  };

  it('telt tickets en artikelen bij elkaar, met btw per tarief', () => {
    const inv = buildInvoice(detail, (g) => `Tickets ${g}`);
    expect(inv.lines).toEqual([
      { description: 'Tickets The Hunt Amersfoort', quantity: 2, unit_cents: 3500, vat_rate: 21, total_cents: 7000 },
      { description: 'Morsecodepuzzel', quantity: 3, unit_cents: 2500, vat_rate: 21, total_cents: 7500 },
      { description: 'Spelboekjes', quantity: 10, unit_cents: 150, vat_rate: 9, total_cents: 1500 },
    ]);
    expect(inv.subtotal_cents).toBe(16000);
    expect(inv.vat).toEqual([
      { rate: 9, base_cents: 1500, vat_cents: 135 },
      { rate: 21, base_cents: 14500, vat_cents: 3045 },
    ]);
    expect(inv.total_cents).toBe(16000 + 135 + 3045);
    expect(inv.missing_ticket_price).toBe(false);
  });

  it('meldt een ontbrekende ticketprijs', () => {
    const inv = buildInvoice({ ...detail, billing: null, lines: [] }, (g) => g);
    expect(inv.missing_ticket_price).toBe(true);
    expect(inv.total_cents).toBe(0);
  });

  it('totaal in het overzicht', () => {
    expect(
      overviewTotal({ org_id: 'x', name: 'A', tickets: 3, teams: 5, ticket_price_cents: 3500, orders: 1, items: 2, items_cents: 5000, address_complete: true }),
    ).toBe(15500);
  });
});
