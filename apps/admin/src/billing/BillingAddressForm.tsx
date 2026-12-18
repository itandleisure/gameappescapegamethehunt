'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { ADDRESS_FIELDS, ADDRESS_LABELS, type AddressField, type BillingAddress } from '@/lib/billing';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';

const MAX: Record<AddressField, number> = {
  company: 120,
  attention: 120,
  address: 200,
  postcode: 20,
  city: 80,
  country: 80,
  vat_number: 40,
  email: 200,
  reference: 120,
};

/** Factuuradres van een partner: in te vullen door de partner zelf of door ons. */
export function BillingAddressForm({ orgId, onSaved }: { orgId: string; onSaved?: () => void }) {
  const { t } = useLanguage();
  const [value, setValue] = useState<BillingAddress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setValue(null);
    void supabase()
      .from('partner_billing')
      .select(ADDRESS_FIELDS.join(', '))
      .eq('org_id', orgId)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!alive) return;
        if (e) setError(e.message);
        setValue((data as BillingAddress | null) ?? {});
      });
    return () => {
      alive = false;
    };
  }, [orgId]);

  if (!value) return <p className="muted">{t('Laden…')}</p>;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error: err } = await supabase().rpc('save_billing_address', { p_org: orgId, p_address: value });
    setBusy(false);
    if (err) setError(err.message);
    else {
      setNotice(t('Factuurgegevens opgeslagen.'));
      onSaved?.();
    }
  };

  return (
    <form onSubmit={(e) => void save(e)}>
      <div className="addressgrid">
        {ADDRESS_FIELDS.map((f) => (
          <div key={f}>
            <label htmlFor={`billing-${f}`}>{t(ADDRESS_LABELS[f])}</label>
            <input
              id={`billing-${f}`}
              type={f === 'email' ? 'email' : 'text'}
              maxLength={MAX[f]}
              value={value[f] ?? ''}
              onChange={(e) => setValue({ ...value, [f]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="actions">
        <button disabled={busy}>{t('Opslaan')}</button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="notice">{notice}</p> : null}
    </form>
  );
}
