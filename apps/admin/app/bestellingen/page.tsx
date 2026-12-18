'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BillingAddressForm } from '@/billing/BillingAddressForm';
import { PriceList } from '@/billing/PriceList';
import { useAuth } from '@/lib/auth';
import {
  KIND_LABELS,
  ORDER_STATUSES,
  STATUS_LABELS,
  money,
  type OrderStatus,
  type ShopItem,
  type ShopOrder,
} from '@/lib/billing';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

const ORDER_SELECT =
  'id, number, org_id, status, note, created_at, created_by_email, status_changed_at, organizations(name), shop_order_lines(id, name, kind, quantity, unit_price_cents, vat_rate, note, position)';

/**
 * Bestellingen.
 * - Partner: spullen bestellen uit onze prijslijst (een hele tas, losse
 *   puzzels, spelboekjes), de eigen bestellingen volgen en het factuuradres
 *   invullen. Er wordt niet direct betaald: het komt op de periodieke factuur.
 * - Platform: alle bestellingen van partners, met de status, en de prijslijst.
 */
export default function OrdersPage() {
  const { org } = useAuth();
  const { t } = useLanguage();
  if (!org) return null;
  if (org.role === 'instructor') return <p className="muted">{t('Spelleiders kunnen niet bestellen.')}</p>;
  return org.platform ? (
    ['owner', 'admin'].includes(org.role) ? (
      <PlatformOrders />
    ) : (
      <p className="muted">{t('Alleen eigenaars en beheerders van het platform zien de bestellingen.')}</p>
    )
  ) : (
    <PartnerShop orgId={org.id} />
  );
}

function OrderList({ orders, platform, onStatus }: { orders: ShopOrder[]; platform: boolean; onStatus: (o: ShopOrder, s: OrderStatus) => void }) {
  const { t, locale } = useLanguage();
  const when = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  if (orders.length === 0) return <p className="muted small">{t('Nog geen bestellingen.')}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{t('Nr.')}</th>
            <th>{t('Datum')}</th>
            {platform ? <th>{t('Partner')}</th> : null}
            <th>{t('Wat')}</th>
            <th className="num">{t('Bedrag excl. btw')}</th>
            <th>{t('Status')}</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const lines = [...o.shop_order_lines].sort((a, b) => a.position - b.position);
            const total = lines.reduce((s, l) => s + l.quantity * l.unit_price_cents, 0);
            return (
              <tr key={o.id}>
                <td>{o.number}</td>
                <td className="small">
                  {when(o.created_at)}
                  {platform && o.created_by_email ? <div className="muted">{o.created_by_email}</div> : null}
                </td>
                {platform ? <td>{o.organizations?.name ?? '–'}</td> : null}
                <td>
                  <ul className="orderlines">
                    {lines.map((l) => (
                      <li key={l.id}>
                        {l.quantity} × {l.name} <span className="muted small">({t(KIND_LABELS[l.kind])})</span>
                        {l.note ? <div className="small muted">{l.note}</div> : null}
                      </li>
                    ))}
                  </ul>
                  {o.note ? <p className="small">“{o.note}”</p> : null}
                </td>
                <td className="num">{money(total, locale)}</td>
                <td>
                  {platform ? (
                    <select value={o.status} onChange={(e) => onStatus(o, e.target.value as OrderStatus)} aria-label={t('Status')}>
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t(STATUS_LABELS[s])}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <span className={`badge status-${o.status}`}>{t(STATUS_LABELS[o.status])}</span>
                      {o.status === 'new' ? (
                        <div>
                          <button className="link small" onClick={() => onStatus(o, 'cancelled')}>
                            {t('Annuleren')}
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PlatformOrders() {
  const { t } = useLanguage();
  const [orders, setOrders] = useState<ShopOrder[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let q = supabase().from('shop_orders').select(ORDER_SELECT).order('created_at', { ascending: false }).limit(200);
    if (!showAll) q = q.in('status', ['new', 'in_progress']);
    const { data, error: e } = await q;
    if (e) setError(e.message);
    setOrders((data ?? []) as unknown as ShopOrder[]);
  }, [showAll]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (o: ShopOrder, status: OrderStatus) => {
    setError(null);
    const { error: e } = await supabase().rpc('set_shop_order_status', { p_order: o.id, p_status: status });
    if (e) setError(e.message);
    void load();
  };

  return (
    <>
      <h1>{t('Bestellingen')}</h1>
      <p className="muted">
        {t('Bestellingen van partners. Er wordt niet direct betaald: alles komt op de factuur van die periode (zie Facturatie). Geannuleerde bestellingen tellen niet mee.')}
      </p>
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> {t('Ook verstuurde en geannuleerde bestellingen')}
        </label>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {orders ? <OrderList orders={orders} platform onStatus={(o, s) => void setStatus(o, s)} /> : <p className="muted">{t('Laden…')}</p>}

      <h2 style={{ marginTop: 32 }}>{t('Prijslijst')}</h2>
      <PriceList />
    </>
  );
}

function PartnerShop({ orgId }: { orgId: string }) {
  const { t, locale } = useLanguage();
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = supabase();
    const [i, o] = await Promise.all([
      db.from('shop_items').select('*').eq('active', true).order('sort').order('name'),
      db.from('shop_orders').select(ORDER_SELECT).eq('org_id', orgId).order('created_at', { ascending: false }).limit(50),
    ]);
    const e = i.error ?? o.error;
    if (e) setError(e.message);
    setItems((i.data ?? []) as ShopItem[]);
    setOrders((o.data ?? []) as unknown as ShopOrder[]);
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const chosen = (items ?? [])
    .map((item) => ({ item, quantity: Number.parseInt(qty[item.id] ?? '', 10) }))
    .filter((c) => Number.isFinite(c.quantity) && c.quantity > 0);
  const total = chosen.reduce((s, c) => s + c.quantity * c.item.price_cents, 0);

  const place = async (e: FormEvent) => {
    e.preventDefault();
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const { data, error: err } = await supabase().rpc('place_shop_order', {
      p_org: orgId,
      p_lines: chosen.map((c) => ({ item: c.item.id, quantity: c.quantity, note: notes[c.item.id]?.trim() || null })),
      p_note: note.trim() || null,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setQty({});
    setNotes({});
    setNote('');
    setNotice(t('Bestelling {n} is verstuurd. We gaan ermee aan de slag; de kosten komen op de eerstvolgende factuur.', { n: (data as { number: number }).number }));
    void load();
  };

  const cancel = async (o: ShopOrder) => {
    if (!window.confirm(t('Bestelling {n} annuleren?', { n: o.number }))) return;
    const { error: e } = await supabase().rpc('set_shop_order_status', { p_order: o.id, p_status: 'cancelled' });
    if (e) setError(e.message);
    void load();
  };

  return (
    <>
      <h1>{t('Bestellen')}</h1>
      <p className="muted">
        {t('Bestel hier een nieuwe tas, losse puzzels of spelboekjes. Je betaalt niet direct: we tellen elke periode je tickets en bestellingen bij elkaar en sturen één factuur naar je factuuradres.')}
      </p>

      <form onSubmit={(e) => void place(e)}>
        {items === null ? (
          <p className="muted">{t('Laden…')}</p>
        ) : items.length === 0 ? (
          <p className="muted">{t('Er staat nog niets in de bestellijst.')}</p>
        ) : (
          <div className="shopgrid">
            {items.map((item) => (
              <div key={item.id} className="card shopitem">
                <span className="badge">{t(KIND_LABELS[item.kind])}</span>
                <h3>{item.name}</h3>
                {item.description ? <p className="small muted" style={{ margin: 0, whiteSpace: 'pre-line' }}>{item.description}</p> : null}
                <span className="price">
                  {money(item.price_cents, locale)} <span className="small muted">{t('excl. btw')}</span>
                </span>
                <label htmlFor={`qty-${item.id}`}>{t('Aantal')}</label>
                <input
                  id={`qty-${item.id}`}
                  className="qty"
                  type="number"
                  min={0}
                  max={1000}
                  inputMode="numeric"
                  value={qty[item.id] ?? ''}
                  placeholder="0"
                  onChange={(e) => setQty({ ...qty, [item.id]: e.target.value })}
                />
                {Number.parseInt(qty[item.id] ?? '', 10) > 0 ? (
                  <input
                    aria-label={t('Opmerking bij dit artikel')}
                    placeholder={item.kind === 'bag' ? t('Welke puzzels moeten erin?') : t('Opmerking (optioneel)')}
                    maxLength={500}
                    value={notes[item.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
        <div className="card" style={{ marginTop: 12 }}>
          <label htmlFor="order-note">{t('Opmerking bij de bestelling')}</label>
          <textarea id="order-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="actions" style={{ alignItems: 'center' }}>
            <button disabled={busy || chosen.length === 0}>{t('Bestelling plaatsen')}</button>
            {chosen.length > 0 ? <span>{t('Totaal {amount} excl. btw', { amount: money(total, locale) })}</span> : null}
          </div>
          {error ? <p className="error">{error}</p> : null}
          {notice ? <p className="notice">{notice}</p> : null}
        </div>
      </form>

      <h2 style={{ marginTop: 32 }}>{t('Mijn bestellingen')}</h2>
      <OrderList orders={orders} platform={false} onStatus={(o) => void cancel(o)} />

      <h2 style={{ marginTop: 32 }}>{t('Factuurgegevens')}</h2>
      <div className="card">
        <p className="small muted">{t('Hier sturen we de factuur naartoe.')}</p>
        <BillingAddressForm orgId={orgId} />
      </div>
    </>
  );
}
