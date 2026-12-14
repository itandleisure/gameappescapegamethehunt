'use client';
/**
 * Vertaalbeheer van een basisspel: verouderde vertalingen bijwerken (alleen
 * de velden waarvan het Nederlands is veranderd) en de woordenlijst per taal
 * die de vertaler bij elke vertaling meekrijgt.
 */
import { useCallback, useEffect, useState } from 'react';
import { gameLanguageList, gameLanguageName } from '@/lib/game-languages';
import type { LayerRows } from '@/lib/game-model';
import { glossaryOf, saveGlossary, type Glossary } from '@/lib/glossary';
import { tKey } from '@/lib/i18n';
import { useT } from '@/lib/language';
import { supabase } from '@/lib/supabase';
import { sourceLanguage } from '@/lib/task-translate';
import { PartialTranslation, translateTexts } from '@/lib/translate-client';
import { loadSources, recordSources, sourcesForTranslations, staleJobs, staleTranslations, type SourceRow } from '@/lib/translation-sources';

interface Props {
  baseId: string;
  rows: LayerRows;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDone: (notice: string) => Promise<void>;
  onError: (message: string) => void;
}

const ENTITY_LABEL: Record<string, string> = {
  task: tKey('opdrachten'),
  rule: tKey('spelverloop'),
  ending: tKey('eindes'),
  playground: tKey('tabbladen'),
  game: tKey('spel'),
};

export function TranslationTools({ baseId, rows, busy, setBusy, onDone, onError }: Props) {
  const t = useT();
  const languages = rows.game.languages;
  const source = sourceLanguage(languages, rows.game.default_language);
  const targets = languages.filter((l) => l !== source);
  const [sources, setSources] = useState<SourceRow[] | null>(null);
  const [glossary, setGlossary] = useState<Glossary>(() => glossaryOf(rows.game.settings));
  const [glossLang, setGlossLang] = useState(targets[0] ?? '');
  const [glossDraft, setGlossDraft] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const reload = useCallback(async () => setSources(await loadSources(supabase(), baseId)), [baseId]);
  useEffect(() => {
    void reload();
  }, [reload, rows]);
  useEffect(() => setGlossary(glossaryOf(rows.game.settings)), [rows.game.settings]);

  if (targets.length === 0) return null;
  const stale = sources ? staleTranslations(rows.translations, sources, source) : [];
  const jobs = staleJobs(stale);
  const staleLangs = [...new Set(stale.map((s) => s.lang))];
  const where = [...new Set(stale.map((s) => s.entity))].map((e) => t(ENTITY_LABEL[e] ?? e));

  const updateStale = async () => {
    setBusy(true);
    setProgress({ done: 0, total: jobs.length });
    let n = 0;
    try {
      const db = supabase();
      for (const [i, job] of jobs.entries()) {
        let result;
        let partial: PartialTranslation | null = null;
        try {
          result = await translateTexts(source, job.langs, job.texts, glossary);
        } catch (err) {
          if (!(err instanceof PartialTranslation)) throw err;
          result = err.translations;
          partial = err;
        }
        // Alleen de verouderde velden overschrijven; de rest blijft zoals die is.
        const fresh: Record<string, Record<string, string>> = {};
        const write = [];
        for (const [lang, byField] of Object.entries(result)) {
          for (const [field, text] of Object.entries(byField)) {
            if (!job.pairs.has(`${field}\u0000${lang}`) || !text.trim()) continue;
            (fresh[lang] ??= {})[field] = text;
            write.push({ game_id: baseId, entity: job.entity, entity_id: job.key, field, lang, text });
          }
        }
        if (write.length) {
          const { error } = await db.from('translations').upsert(write, { onConflict: 'game_id,entity,entity_id,field,lang' });
          if (error) throw new Error(error.message);
          await recordSources(db, baseId, sourcesForTranslations(job.entity, job.key, job.texts, fresh));
          n += write.length;
        }
        if (partial) throw partial;
        setProgress({ done: i + 1, total: jobs.length });
      }
      await onDone(t('{n} verouderde vertalingen bijgewerkt. Controleer ze en sla de template daarna op als nieuwe versie.', { n }));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress(null);
      setBusy(false);
      await reload();
    }
  };

  const saveGloss = async () => {
    setBusy(true);
    try {
      setGlossary(await saveGlossary(supabase(), baseId, glossLang, glossDraft ?? ''));
      setGlossDraft(null);
      await onDone(t('Woordenlijst voor {lang} opgeslagen. Die gaat mee bij elke nieuwe vertaling.', { lang: gameLanguageName(glossLang) }));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>{t('Vertalingen')}</h2>

      <h3>{t('Verouderde vertalingen')}</h3>
      {sources === null ? (
        <p className="muted">{t('Laden…')}</p>
      ) : stale.length === 0 ? (
        <p className="muted" style={{ marginTop: 0 }}>
          {t('Alle vertalingen passen bij de Nederlandse tekst van nu.')}
        </p>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            {t('{n} vertaalde teksten horen nog bij een oudere Nederlandse tekst ({where}; {langs}).', {
              n: stale.length,
              where: where.join(', '),
              langs: staleLangs.map((l) => l.toUpperCase()).join(', '),
            })}
          </p>
          <div className="actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => void updateStale()}>
              {progress ? t('Vertalen… {done} van {n}', { done: progress.done, n: progress.total }) : t('Alleen verouderde teksten opnieuw vertalen')}
            </button>
          </div>
        </>
      )}
      <p className="muted small">
        {t('Een vertaling die je met de hand verbetert, blijft staan. Alleen als je daarna het Nederlands van die tekst wijzigt, wordt hij verouderd.')}
      </p>

      <h3>{t('Woordenlijst per taal')}</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        {t('Vaste vertalingen en afspraken die de vertaler altijd meekrijgt, zodat een verbeterde fout niet terugkomt. Bijvoorbeeld: "Hunters" blijft "Hunters"; spreek aan met "vous".')}
      </p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <label htmlFor="gloss-lang">{t('Taal')}</label>
          <select
            id="gloss-lang"
            value={glossLang}
            onChange={(e) => {
              setGlossLang(e.target.value);
              setGlossDraft(null);
            }}
          >
            {targets.map((l) => (
              <option key={l} value={l}>
                {gameLanguageName(l)}
                {glossary[l] ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>
      <textarea
        rows={5}
        maxLength={4000}
        value={glossDraft ?? glossary[glossLang] ?? ''}
        placeholder={t('Eén afspraak per regel, bijvoorbeeld: extractiepunt = point d\'extraction')}
        onChange={(e) => setGlossDraft(e.target.value)}
      />
      <div className="actions">
        <button type="button" disabled={busy || glossDraft === null} onClick={() => void saveGloss()}>
          {t('Woordenlijst opslaan')}
        </button>
        {Object.keys(glossary).length ? (
          <span className="muted small">{t('Ingevuld voor: {langs}', { langs: gameLanguageList(Object.keys(glossary)) })}</span>
        ) : null}
      </div>
    </section>
  );
}
