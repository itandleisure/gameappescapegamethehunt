'use client';
/**
 * Partnerspel: per puzzelplek een andere fysieke puzzel kiezen. De keuzelijst
 * bevat de eigen puzzels van de partner en de puzzels die wij aan partners
 * aanbieden (met wat ze kosten). Geen keuze = de puzzel van de stad.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '@/lib/language';
import { supabase } from '@/lib/supabase';
import { saveVersion, savedNotice } from '@/lib/game-store';

interface Offer {
  id: string;
  name: string;
  org_id: string;
  partner_offer: boolean;
  partner_note: string | null;
}

export function PartnerPuzzles({
  gameId,
  orgId,
  settings,
  slots,
  cityChoice,
  onDone,
  onError,
}: {
  gameId: string;
  /** Organisatie van het partnerspel (eigen puzzels). */
  orgId: string;
  settings: Record<string, unknown>;
  /** De puzzelplekken in spelvolgorde. */
  slots: { key: string; title: string }[];
  /** Keuze van de stad per plek (id van de puzzel), om te tonen wat er nu in zit. */
  cityChoice: Record<string, string | null>;
  onDone: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const { t } = useLanguage();
  const [list, setList] = useState<Offer[]>([]);
  const saved = (settings.puzzles ?? {}) as Record<string, string | null>;
  const [choice, setChoice] = useState<Record<string, string>>(() =>
    Object.fromEntries(slots.map((s) => [s.key, typeof saved[s.key] === 'string' ? saved[s.key]! : ''])),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase()
      .from('puzzles')
      .select('id, name, org_id, partner_offer, partner_note')
      .order('name')
      .then((r) => setList((r.data ?? []) as Offer[]));
  }, []);

  if (slots.length === 0) return null;
  const byId = new Map(list.map((p) => [p.id, p]));
  const dirty = slots.some((s) => (choice[s.key] ?? '') !== (typeof saved[s.key] === 'string' ? saved[s.key] : ''));

  const save = async () => {
    setBusy(true);
    try {
      const puzzles = Object.fromEntries(slots.map((s) => [s.key, choice[s.key] || null]));
      const r = await supabase().from('games').update({ settings: { ...settings, puzzles } }).eq('id', gameId);
      if (r.error) throw new Error(r.error.message);
      await onDone(t('Puzzels opgeslagen.') + ' ' + (savedNotice(await saveVersion(supabase(), gameId), t) ?? ''));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const optionLabel = (p: Offer) =>
    p.org_id === orgId ? p.name : `${p.name} · ${t('aangeboden')}${p.partner_note ? ` · ${p.partner_note}` : ''}`;

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>{t('Fysieke puzzels')}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {t('Kies per puzzelplek een andere puzzel uit je tas, of een puzzel die wij aanbieden. Laat leeg om de puzzel van de stad te houden.')}
      </p>
      {slots.map((s) => {
        const city = cityChoice[s.key];
        return (
          <div key={s.key} className="row" style={{ alignItems: 'flex-end' }}>
            <div>
              <label htmlFor={`pz-${s.key}`}>{s.title}</label>
              <select
                id={`pz-${s.key}`}
                value={choice[s.key] ?? ''}
                disabled={busy}
                onChange={(e) => setChoice({ ...choice, [s.key]: e.target.value })}
              >
                <option value="">
                  {t('Zoals de stad')}
                  {city && byId.get(city) ? ` (${byId.get(city)!.name})` : ''}
                </option>
                {list
                  .filter((p) => p.org_id === orgId || p.partner_offer)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {optionLabel(p)}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        );
      })}
      <div className="actions">
        <button type="button" onClick={() => void save()} disabled={busy || !dirty}>
          {busy ? t('Bezig…') : t('Puzzels opslaan')}
        </button>
      </div>
    </section>
  );
}
