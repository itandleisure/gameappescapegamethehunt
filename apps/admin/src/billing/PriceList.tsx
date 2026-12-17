'use client';
import { useCallback, useEffect, useState } from 'react';
import { ITEM_KINDS, KIND_LABELS, centsToInput, money, parseMoney, type ShopItem, type ShopItemKind } from '@/lib/billing';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

interface Draft {
  name: string;
  description: string;
  kind: ShopItemKind;
  price: string;
  vat: string;
  active: boolean;
  sort: string;
}

const EMPTY: Draft = { name: '', description: '', kind: 'puzzle', price: '', vat: '21', active: true, sort: '0' };

const toDraft = (i: ShopItem): Draft => ({
  name: i.name,
  description: i.description ?? '',
  kind: i.kind,
  price: centsToInput(i.price_cents),
  vat: String(Number(i.vat_rate)),
  active: i.active,
  sort: String(i.sort),
});

/** Prijslijst van de bestelshop (alleen het platform): artikelen toevoegen, wijzigen en uit de lijst halen. */
export function PriceList() {
  const { t, locale } = useLanguage();
  const [items, setItems] = useState<ShopItem[] | null>(null);
  /** Artikel dat bewerkt wordt ('new' voor een nieuw artikel). */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase().from('shop_items').select('*').order('sort').order('name');
    if (e) setError(e.message);
    setItems((data ?? []) as ShopItem[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const price = parseMoney(draft.price);
    const vat = Number(draft.vat.replace(',', '.'));
    if (!draft.name.trim()) return setError(t('Geef het artikel een naam.'));
    if (price === null || Number.isNaN(price)) return setError(t('Vul een geldige prijs in, zoals 25,00.'));
    if (!Number.isFinite(vat) || vat < 0 || vat > 100) return setError(t('Vul een btw-percentage tussen 0 en 100 in.'));
    const row = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      kind: draft.kind,
      price_cents: price,
      vat_rate: vat,
      active: draft.active,
      sort: Number.parseInt(draft.sort, 10) || 0,
    };
    setBusy(true);
    setError(null);
    const db = supabase();
    const { error: e } = editing === 'new' ? await db.from('shop_items').insert(row) : await db.from('shop_items').update(row).eq('id', editing!);
    setBusy(false);
    if (e) setError(e.message);
    else {
      setEditing(null);
      void load();
    }
  };

  const form = (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="addressgrid">
        <div>
          <label htmlFor="item-name">{t('Naam')}</label>
          <input id="item-name" maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div>
          <label htmlFor="item-kind">{t('Soort')}</label>
          <select id="item-kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ShopItemKind })}>
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(KIND_LABELS[k])}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="item-price">{t('Prijs excl. btw (€)')}</label>
          <input id="item-price" inputMode="decimal" value={draft.price} placeholder="25,00" onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
        </div>
        <div>
          <label htmlFor="item-vat">{t('Btw %')}</label>
          <input id="item-vat" inputMode="decimal" value={draft.vat} onChange={(e) => setDraft({ ...draft, vat: e.target.value })} />
        </div>
        <div>
          <label htmlFor="item-sort">{t('Volgorde')}</label>
          <input id="item-sort" type="number" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })} />
        </div>
      </div>
      <label htmlFor="item-description">{t('Omschrijving voor partners')}</label>
      <textarea
        id="item-description"
        rows={2}
        maxLength={1000}
        value={draft.description}
        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
      />
      <label className="check">
        <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> {t('Te bestellen door partners')}
      </label>
      <div className="actions">
        <button disabled={busy} onClick={() => void save()}>
          {t('Opslaan')}
        </button>
        <button className="secondary" onClick={() => setEditing(null)}>
          {t('Annuleren')}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <p className="muted small">
        {t('Wat partners kunnen bestellen, met de prijs excl. btw. Een prijswijziging geldt voor nieuwe bestellingen; eerdere bestellingen houden hun prijs.')}
      </p>
      {error ? <p className="error">{error}</p> : null}
      {items === null ? (
        <p className="muted">{t('Laden…')}</p>
      ) : items.length === 0 ? (
        <p className="muted small">{t('Er staat nog niets in de bestellijst.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Naam')}</th>
                <th>{t('Soort')}</th>
                <th className="num">{t('Prijs excl. btw')}</th>
                <th className="num">{t('Btw %')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className={i.active ? '' : 'muted'}>
                  <td>
                    {i.name}
                    {i.active ? null : <span className="badge" style={{ marginLeft: 6 }}>{t('niet te bestellen')}</span>}
                  </td>
                  <td>{t(KIND_LABELS[i.kind])}</td>
                  <td className="num">{money(i.price_cents, locale)}</td>
                  <td className="num">{Number(i.vat_rate)}</td>
                  <td>
                    <button
                      className="link"
                      onClick={() => {
                        setDraft(toDraft(i));
                        setEditing(i.id);
                      }}
                    >
                      {t('Wijzigen')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? (
        form
      ) : (
        <div className="actions">
          <button
            onClick={() => {
              setDraft(EMPTY);
              setEditing('new');
            }}
          >
            {t('Artikel toevoegen')}
          </button>
        </div>
      )}
    </>
  );
}
