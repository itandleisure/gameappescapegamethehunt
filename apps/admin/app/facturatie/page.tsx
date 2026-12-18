'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BillingAddressForm } from '@/billing/BillingAddressForm';
import { useAuth } from '@/lib/auth';
import {
  ADDRESS_FIELDS,
  buildInvoice,
  centsToInput,
  invoiceReference,
  money,
  overviewTotal,
  parseMoney,
  periodLabel,
  previousPeriod,
  shiftPeriod,
  type BillingDetail,
  type OverviewRow,
  type Period,
  type PeriodKind,
} from '@/lib/billing';
import { useLanguage } from '@/lib/language';
import { useOrgSettings } from '@/lib/org-settings-store';
import { supabase } from '@/lib/supabase';

/**
 * Facturatie (alleen het platform): per maand of kwartaal per partner het
 * aantal tickets en de bestelde artikelen, met de afgesproken ticketprijs.
 * Per partner een conceptfactuur om te printen of als pdf op te slaan; de
 * echte factuur maak je in de boekhouding.
 */
export default function BillingPage() {
  const { org } = useAuth();
  const { t, locale } = useLanguage();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [p, setP] = useState<Period>(() => previousPeriod('month'));
  const [rows, setRows] = useState<OverviewRow[] | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const allowed = !!org && org.platform && ['owner', 'admin'].includes(org.role);

  const load = useCallback(async () => {
    if (!allowed) return;
    const { data, error: e } = await supabase().rpc('billing_overview', { p_from: p.from.toISOString(), p_to: p.to.toISOString() });
    if (e) setError(e.message);
    const list = (data ?? []) as OverviewRow[];
    setRows(list);
    setPrices(Object.fromEntries(list.map((r) => [r.org_id, centsToInput(r.ticket_price_cents)])));
  }, [allowed, p]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  if (!org) return null;
  if (!allowed) return <p className="muted">{t('Alleen eigenaars en beheerders van het platform zien de facturatie.')}</p>;

  const switchKind = (k: PeriodKind) => {
    setKind(k);
    setP(previousPeriod(k));
    setOpen(null);
  };

  const savePrice = async (row: OverviewRow) => {
    const cents = parseMoney(prices[row.org_id] ?? '');
    if (cents !== null && Number.isNaN(cents)) {
      setError(t('Vul een geldige prijs in, zoals 25,00.'));
      return;
    }
    if (cents === row.ticket_price_cents) return;
    setError(null);
    const { error: e } = await supabase().rpc('set_ticket_price', { p_org: row.org_id, p_price_cents: cents });
    if (e) setError(e.message);
    else setNotice(t('Ticketprijs van {partner} opgeslagen.', { partner: row.name }));
    setReload((n) => n + 1);
  };

  const active = (rows ?? []).filter((r) => r.tickets > 0 || r.orders > 0);
  const total = active.reduce((s, r) => s + overviewTotal(r), 0);

  return (
    <>
      <div className="noprint">
        <h1>{t('Facturatie')}</h1>
        <p className="muted">
          {t('Per periode per partner: de tickets (zonder testtickets) en de bestelde artikelen (zonder geannuleerde). Een ticket telt in de periode waarin het is aangemaakt, ook als het later is verwijderd.')}
        </p>

        <div className="periodbar">
          <div className="langs" style={{ margin: 0 }}>
            <button className={kind === 'month' ? '' : 'secondary'} onClick={() => switchKind('month')}>
              {t('Per maand')}
            </button>
            <button className={kind === 'quarter' ? '' : 'secondary'} onClick={() => switchKind('quarter')}>
              {t('Per kwartaal')}
            </button>
          </div>
          <button className="secondary" aria-label={t('Vorige periode')} onClick={() => (setP(shiftPeriod(p, -1)), setOpen(null))}>
            ‹
          </button>
          <strong>{periodLabel(p, locale)}</strong>
          <button className="secondary" aria-label={t('Volgende periode')} onClick={() => (setP(shiftPeriod(p, 1)), setOpen(null))}>
            ›
          </button>
        </div>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="notice">{notice}</p> : null}

        {rows === null ? (
          <p className="muted">{t('Laden…')}</p>
        ) : rows.length === 0 ? (
          <p className="muted">{t('Nog geen partners.')}</p>
        ) : (
          <div className="table-wrap">
            <table className="standings">
              <thead>
                <tr>
                  <th>{t('Partner')}</th>
                  <th className="num">{t('Tickets')}</th>
                  <th className="num">{t('Teams')}</th>
                  <th>{t('Prijs per ticket (€)')}</th>
                  <th className="num">{t('Artikelen')}</th>
                  <th className="num">{t('Totaal excl. btw')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.org_id} className={r.tickets || r.orders ? '' : 'muted'}>
                    <td>
                      {r.name}
                      {!r.address_complete && (r.tickets || r.orders) ? (
                        <div className="small warn">{t('Factuuradres ontbreekt')}</div>
                      ) : null}
                    </td>
                    <td className="num">{r.tickets}</td>
                    <td className="num">{r.teams}</td>
                    <td>
                      <input
                        className="qty"
                        inputMode="decimal"
                        aria-label={t('Prijs per ticket (€)')}
                        placeholder={t('niet ingesteld')}
                        value={prices[r.org_id] ?? ''}
                        onChange={(e) => setPrices({ ...prices, [r.org_id]: e.target.value })}
                        onBlur={() => void savePrice(r)}
                      />
                    </td>
                    <td className="num">{r.items}</td>
                    <td className="num">{money(overviewTotal(r), locale)}</td>
                    <td>
                      <button className="link" onClick={() => setOpen(open === r.org_id ? null : r.org_id)}>
                        {open === r.org_id ? t('Sluiten') : t('Conceptfactuur')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>{t('Totaal')}</td>
                  <td className="num">{active.reduce((s, r) => s + r.tickets, 0)}</td>
                  <td className="num">{active.reduce((s, r) => s + r.teams, 0)}</td>
                  <td />
                  <td className="num">{active.reduce((s, r) => s + r.items, 0)}</td>
                  <td className="num">{money(total, locale)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {open ? <PartnerInvoice key={`${open}-${p.from.toISOString()}-${reload}`} orgId={open} period={p} onChanged={() => setReload((n) => n + 1)} /> : null}
    </>
  );
}

function PartnerInvoice({ orgId, period, onChanged }: { orgId: string; period: Period; onChanged: () => void }) {
  const { org } = useAuth();
  const { t, locale } = useLanguage();
  const settings = useOrgSettings(org?.id);
  const [detail, setDetail] = useState<BillingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editAddress, setEditAddress] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase().rpc('billing_detail', {
      p_org: orgId,
      p_from: period.from.toISOString(),
      p_to: period.to.toISOString(),
    });
    if (e) setError(e.message);
    setDetail(data as BillingDetail);
  }, [orgId, period]);

  useEffect(() => {
    void load();
  }, [load]);

  const invoice = useMemo(() => (detail ? buildInvoice(detail, (game) => t('Tickets {game}', { game })) : null), [detail, t]);

  if (error) return <p className="error">{error}</p>;
  if (!detail || !invoice) return <p className="muted">{t('Laden…')}</p>;

  const date = (iso: string | Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const lastDay = new Date(period.to.getTime() - 86_400_000);
  const b = detail.billing;
  const addressLines = [
    b?.company || detail.partner,
    b?.attention ? `${t('T.a.v.')} ${b.attention}` : '',
    b?.address ?? '',
    [b?.postcode, b?.city].filter(Boolean).join(' '),
    b?.country ?? '',
    b?.vat_number ? `${t('Btw-nummer')}: ${b.vat_number}` : '',
  ].filter(Boolean);
  const company = settings?.company;

  const toggle = async (id: string, excluded: boolean) => {
    const { error: e } = await supabase().rpc('set_ticket_excluded', { p_ticket: id, p_excluded: excluded });
    if (e) setError(e.message);
    else {
      onChanged();
      void load();
    }
  };

  return (
    <div style={{ marginTop: 24 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <button onClick={() => window.print()}>{t('Printen of opslaan als pdf')}</button>
        <button className="secondary" onClick={() => setEditAddress(!editAddress)}>
          {t('Factuuradres wijzigen')}
        </button>
      </div>
      {editAddress ? (
        <div className="card noprint" style={{ marginBottom: 12 }}>
          <BillingAddressForm
            orgId={orgId}
            onSaved={() => {
              setEditAddress(false);
              onChanged();
              void load();
            }}
          />
        </div>
      ) : null}
      {invoice.missing_ticket_price ? (
        <p className="warn noprint">{t('Er is nog geen ticketprijs afgesproken met deze partner; de tickets staan op € 0.')}</p>
      ) : null}
      {!ADDRESS_FIELDS.some((f) => b?.[f]) ? <p className="warn noprint">{t('Factuuradres ontbreekt')}</p> : null}

      <div className="invoice">
        <div className="invoice-head">
          <div>
            <h2 style={{ margin: '0 0 4px' }}>{t('Conceptfactuur')}</h2>
            <div className="small">
              {t('Periode')}: {date(period.from)} – {date(lastDay)}
            </div>
            <div className="small">
              {t('Kenmerk')}: {invoiceReference(period, detail.partner)}
            </div>
            {b?.reference ? (
              <div className="small">
                {t('Referentie of inkoopnummer')}: {b.reference}
              </div>
            ) : null}
          </div>
          <div className="small" style={{ textAlign: 'right' }}>
            <strong>{company?.group || company?.name}</strong>
            {company?.email ? <div>{company.email}</div> : null}
            {company?.phone ? <div>{company.phone}</div> : null}
            {company?.website ? <div>{company.website}</div> : null}
          </div>
        </div>
        <address>{addressLines.join('\n')}</address>
        {b?.email ? <div className="small">{b.email}</div> : null}

        <table style={{ marginTop: 24 }}>
          <thead>
            <tr>
              <th>{t('Omschrijving')}</th>
              <th className="num">{t('Aantal')}</th>
              <th className="num">{t('Prijs')}</th>
              <th className="num">{t('Btw %')}</th>
              <th className="num">{t('Bedrag')}</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  {t('Niets te factureren in deze periode.')}
                </td>
              </tr>
            ) : (
              invoice.lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.description}</td>
                  <td className="num">{l.quantity}</td>
                  <td className="num">{money(l.unit_cents, locale)}</td>
                  <td className="num">{l.vat_rate}</td>
                  <td className="num">{money(l.total_cents, locale)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>{t('Subtotaal excl. btw')}</td>
              <td className="num">{money(invoice.subtotal_cents, locale)}</td>
            </tr>
            {invoice.vat.map((v) => (
              <tr key={v.rate}>
                <td colSpan={4}>{t('Btw {rate}% over {amount}', { rate: v.rate, amount: money(v.base_cents, locale) })}</td>
                <td className="num">{money(v.vat_cents, locale)}</td>
              </tr>
            ))}
            <tr className="grand">
              <td colSpan={4}>{t('Totaal incl. btw')}</td>
              <td className="num">{money(invoice.total_cents, locale)}</td>
            </tr>
          </tfoot>
        </table>

        {detail.tickets.length ? (
          <>
            <h3 style={{ marginTop: 24 }}>{t('Specificatie tickets')}</h3>
            <table className="inner">
              <thead>
                <tr>
                  <th>{t('Datum')}</th>
                  <th>{t('Ticket')}</th>
                  <th>{t('Spel')}</th>
                  <th className="num">{t('Teams')}</th>
                  <th className="noprint">{t('Factureren')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.tickets.map((tk) => (
                  <tr key={tk.id} className={tk.excluded ? 'muted noprint' : ''}>
                    <td>{date(tk.created_at)}</td>
                    <td>
                      {tk.name}
                      {tk.deleted ? <span className="small muted"> ({t('verwijderd')})</span> : null}
                    </td>
                    <td>{tk.game}</td>
                    <td className="num">{tk.max_teams ? `${tk.teams} / ${tk.max_teams}` : tk.teams}</td>
                    <td className="noprint">
                      <input
                        type="checkbox"
                        aria-label={t('Factureren')}
                        checked={!tk.excluded}
                        onChange={(e) => void toggle(tk.id, !e.target.checked)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}

        {detail.lines.length ? (
          <>
            <h3 style={{ marginTop: 24 }}>{t('Specificatie bestellingen')}</h3>
            <table className="inner">
              <thead>
                <tr>
                  <th>{t('Datum')}</th>
                  <th>{t('Nr.')}</th>
                  <th>{t('Artikel')}</th>
                  <th className="num">{t('Aantal')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l, i) => (
                  <tr key={i}>
                    <td>{date(l.date)}</td>
                    <td>{l.order}</td>
                    <td>
                      {l.name}
                      {l.note ? <div className="small muted">{l.note}</div> : null}
                    </td>
                    <td className="num">{l.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
      </div>
    </div>
  );
}
