/**
 * Bestelshop en facturatie voor partners (migratie 20261217120000).
 *
 * Bewust los van de rest van het beheer: alles over prijzen, bestellingen en
 * facturen staat hier, zodat het later naar een centrale partnerdatabase over
 * meerdere spellen kan verhuizen.
 */
import { tKey } from './i18n';

export type ShopItemKind = 'bag' | 'puzzle' | 'booklet' | 'other';
export type OrderStatus = 'new' | 'in_progress' | 'sent' | 'cancelled';
export type PeriodKind = 'month' | 'quarter';

export const ITEM_KINDS: ShopItemKind[] = ['bag', 'puzzle', 'booklet', 'other'];
export const KIND_LABELS: Record<ShopItemKind, string> = {
  bag: tKey('Tas'),
  puzzle: tKey('Puzzel'),
  booklet: tKey('Spelboekje'),
  other: tKey('Overig'),
};
export const ORDER_STATUSES: OrderStatus[] = ['new', 'in_progress', 'sent', 'cancelled'];
export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: tKey('Nieuw'),
  in_progress: tKey('In behandeling'),
  sent: tKey('Verstuurd'),
  cancelled: tKey('Geannuleerd'),
};

export interface ShopItem {
  id: string;
  name: string;
  description: string | null;
  kind: ShopItemKind;
  price_cents: number;
  vat_rate: number;
  active: boolean;
  sort: number;
}

export interface OrderLine {
  id: string;
  name: string;
  kind: ShopItemKind;
  quantity: number;
  unit_price_cents: number;
  vat_rate: number;
  note: string | null;
  position: number;
}

export interface ShopOrder {
  id: string;
  number: number;
  org_id: string;
  status: OrderStatus;
  note: string | null;
  created_at: string;
  created_by_email: string | null;
  status_changed_at: string | null;
  shop_order_lines: OrderLine[];
  organizations?: { name: string } | null;
}

export const ADDRESS_FIELDS = ['company', 'attention', 'address', 'postcode', 'city', 'country', 'vat_number', 'email', 'reference'] as const;
export type AddressField = (typeof ADDRESS_FIELDS)[number];
export type BillingAddress = Partial<Record<AddressField, string | null>>;

export const ADDRESS_LABELS: Record<AddressField, string> = {
  company: tKey('Bedrijfsnaam'),
  attention: tKey('T.a.v.'),
  address: tKey('Adres'),
  postcode: tKey('Postcode'),
  city: tKey('Plaats'),
  country: tKey('Land'),
  vat_number: tKey('Btw-nummer'),
  email: tKey('E-mail voor facturen'),
  reference: tKey('Referentie of inkoopnummer'),
};

export interface Billing extends BillingAddress {
  org_id: string;
  ticket_price_cents: number | null;
  ticket_vat_rate: number;
}

export interface OverviewRow {
  org_id: string;
  name: string;
  tickets: number;
  teams: number;
  ticket_price_cents: number | null;
  orders: number;
  items: number;
  items_cents: number;
  address_complete: boolean;
}

export interface DetailTicket {
  id: string;
  name: string;
  game: string;
  created_at: string;
  teams: number;
  max_teams: number | null;
  deleted: boolean;
  excluded: boolean;
}

export interface DetailLine {
  order: number;
  date: string;
  status: OrderStatus;
  name: string;
  kind: ShopItemKind;
  quantity: number;
  unit_price_cents: number;
  vat_rate: number;
  note: string | null;
}

export interface BillingDetail {
  partner: string;
  billing: Billing | null;
  tickets: DetailTicket[];
  lines: DetailLine[];
}

/** Een periode: van (inclusief) tot (exclusief), als lokale datums. */
export interface Period {
  kind: PeriodKind;
  year: number;
  /** Maand 1–12 of kwartaal 1–4. */
  index: number;
  from: Date;
  to: Date;
}

export function period(kind: PeriodKind, year: number, index: number): Period {
  const startMonth = kind === 'month' ? index - 1 : (index - 1) * 3;
  const months = kind === 'month' ? 1 : 3;
  return { kind, year, index, from: new Date(year, startMonth, 1), to: new Date(year, startMonth + months, 1) };
}

/** De vorige afgesloten periode: in januari is dat december, in april het eerste kwartaal. */
export function previousPeriod(kind: PeriodKind, now = new Date()): Period {
  return shiftPeriod(currentPeriod(kind, now), -1);
}

export function currentPeriod(kind: PeriodKind, now = new Date()): Period {
  const month = now.getMonth();
  return period(kind, now.getFullYear(), kind === 'month' ? month + 1 : Math.floor(month / 3) + 1);
}

export function shiftPeriod(p: Period, by: number): Period {
  const per = p.kind === 'month' ? 12 : 4;
  const n = p.year * per + (p.index - 1) + by;
  return period(p.kind, Math.floor(n / per), (((n % per) + per) % per) + 1);
}

/** Bijvoorbeeld "december 2026" of "K4 2026". */
export function periodLabel(p: Period, locale: string): string {
  if (p.kind === 'quarter') return `Q${p.index} ${p.year}`;
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(p.from);
}

/** Bedrag in euro's, zoals "€ 1.234,50". */
export function money(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

/** "12,50" of "12.50" → 1250; leeg → null; ongeldig → NaN. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/[€\s]/g, '');
  if (!s) return null;
  // Laatste komma of punt met 1 of 2 cijfers erna is het decimaalteken.
  const m = /^(\d{1,3}(?:[.,]?\d{3})*|\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return Number.NaN;
  const whole = Number(m[1]!.replace(/[.,]/g, ''));
  const frac = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  return whole * 100 + frac;
}

export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export interface InvoiceLine {
  description: string;
  detail?: string;
  quantity: number;
  unit_cents: number;
  vat_rate: number;
  total_cents: number;
}

export interface Invoice {
  lines: InvoiceLine[];
  subtotal_cents: number;
  /** Btw per tarief, oplopend. */
  vat: { rate: number; base_cents: number; vat_cents: number }[];
  total_cents: number;
  /** Tickets zonder afgesproken prijs: die staan op € 0. */
  missing_ticket_price: boolean;
}

/**
 * Conceptfactuur uit het detail van één partner: één regel voor de tickets
 * (per spel) en één regel per besteld artikel met dezelfde naam en prijs.
 * Uitgezette tickets tellen niet.
 */
export function buildInvoice(detail: BillingDetail, ticketLabel: (game: string) => string): Invoice {
  const price = detail.billing?.ticket_price_cents ?? null;
  const ticketVat = Number(detail.billing?.ticket_vat_rate ?? 21);
  const lines: InvoiceLine[] = [];

  const perGame = new Map<string, number>();
  for (const t of detail.tickets) if (!t.excluded) perGame.set(t.game, (perGame.get(t.game) ?? 0) + 1);
  for (const [game, n] of [...perGame].sort(([a], [b]) => a.localeCompare(b))) {
    const unit = price ?? 0;
    lines.push({ description: ticketLabel(game), quantity: n, unit_cents: unit, vat_rate: ticketVat, total_cents: n * unit });
  }

  const items = new Map<string, InvoiceLine>();
  for (const l of detail.lines) {
    const vat = Number(l.vat_rate);
    const key = `${l.name}|${l.unit_price_cents}|${vat}`;
    const line = items.get(key);
    if (line) {
      line.quantity += l.quantity;
      line.total_cents += l.quantity * l.unit_price_cents;
    } else {
      items.set(key, { description: l.name, quantity: l.quantity, unit_cents: l.unit_price_cents, vat_rate: vat, total_cents: l.quantity * l.unit_price_cents });
    }
  }
  lines.push(...items.values());

  const byRate = new Map<number, number>();
  for (const l of lines) byRate.set(l.vat_rate, (byRate.get(l.vat_rate) ?? 0) + l.total_cents);
  const vat = [...byRate]
    .sort(([a], [b]) => a - b)
    .map(([rate, base]) => ({ rate, base_cents: base, vat_cents: Math.round((base * rate) / 100) }));
  const subtotal = lines.reduce((s, l) => s + l.total_cents, 0);
  return {
    lines,
    subtotal_cents: subtotal,
    vat,
    total_cents: subtotal + vat.reduce((s, v) => s + v.vat_cents, 0),
    missing_ticket_price: price === null && perGame.size > 0,
  };
}

/** Totaal excl. btw voor een regel in het overzicht. */
export function overviewTotal(row: OverviewRow): number {
  return row.tickets * (row.ticket_price_cents ?? 0) + Number(row.items_cents);
}

/** Factuurnummer-voorstel, zoals "2026-12-AMERSFOORT"; de echte nummering doet de boekhouding. */
export function invoiceReference(p: Period, partner: string): string {
  const slug = partner
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase()
    .slice(0, 24);
  const part = p.kind === 'month' ? String(p.index).padStart(2, '0') : `Q${p.index}`;
  return `${p.year}-${part}-${slug}`;
}
