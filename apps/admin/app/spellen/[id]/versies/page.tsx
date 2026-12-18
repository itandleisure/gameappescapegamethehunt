"use client";
/**
 * Versiegeschiedenis van een stad of klant: elke keer dat iemand op
 * Publiceren klikt, ontstaat een nieuwe versie. Per versie staat wanneer en
 * door wie die is gepubliceerd, hoeveel tickets ermee spelen en wat er anders
 * is dan de versie ervoor. Bovenaan: wat er nu klaarstaat maar nog niet
 * gepubliceerd is.
 *
 * Terugzetten: een oudere versie wordt een nieuwe versie (v11 niet goed,
 * terug naar v10: dat wordt v12), met de aanpassingen van toen.
 */
import type { GamePackage } from "@hunt/engine";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { GameNav } from "@/editor/GameNav";
import { TemplateDiff } from "@/editor/TemplateDiff";
import { displayName } from "@/lib/game-name";
import type { LayerRows } from "@/lib/game-model";
import { draftPackage, loadChain, restoreGameVersion, setGameVersionNote } from "@/lib/game-store";
import { useLanguage } from "@/lib/language";
import { supabase } from "@/lib/supabase";
import { changeCounts, packageChanges } from "@/lib/version-diff";
import { hasChanges, type TemplateChanges } from "@/lib/template-diff";

interface VersionRow {
  id: string;
  version: number;
  published_at: string;
  published_by: string | null;
  /** Wat het team bij het publiceren opschreef; null als er niets is ingevuld. */
  note: string | null;
  package: GamePackage;
  /** Gemaakt met Terugzetten: de versie waarvan dit een kopie is. */
  restored_from: number | null;
  /** Instellingen uit de bewaarde aanpassingen; leeg bij versies van vóór Terugzetten. */
  snap: Record<string, unknown> | null;
}

export default function VersiesPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useLanguage();
  const [chain, setChain] = useState<LayerRows[] | null>(null);
  const [versions, setVersions] = useState<VersionRow[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [tickets, setTickets] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<TemplateChanges | null | "error">(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  /** Notitie die nu wordt aangepast: versie-id en tekst. */
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  /** Versie die teruggezet gaat worden (na bevestigen). */
  const [restoring, setRestoring] = useState<VersionRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const db = supabase();
    (async () => {
      try {
        const [c, v, g] = await Promise.all([
          loadChain(db, id),
          db
            .from("game_versions")
            .select("id, version, published_at, published_by, note, package, restored_from, snap:snapshot->settings")
            .eq("game_id", id)
            .order("version", { ascending: false }),
          db.from("games").select("org_id").eq("id", id).maybeSingle(),
        ]);
        if (v.error) throw new Error(v.error.message);
        const rows = (v.data ?? []) as VersionRow[];
        setChain(c);
        setVersions(rows);
        // Standaard open: de nieuwste versie.
        if (rows[0]) setOpen(new Set([rows[0].version]));

        // Wie publiceerde (e-mailadres van het lid), en hoeveel tickets per versie.
        const orgId = (g.data as { org_id?: string } | null)?.org_id;
        if (orgId) {
          const m = await db.rpc("org_members", { p_org: orgId });
          if (!m.error && Array.isArray(m.data))
            setPeople(Object.fromEntries((m.data as { user_id: string; email: string }[]).map((r) => [r.user_id, r.email])));
        }
        if (rows.length) {
          const s = await db.from("sessions").select("game_version_id").in("game_version_id", rows.map((r) => r.id));
          if (!s.error) {
            const n: Record<string, number> = {};
            for (const r of (s.data ?? []) as { game_version_id: string }[]) n[r.game_version_id] = (n[r.game_version_id] ?? 0) + 1;
            setTickets(n);
          }
        }

        // Wat er klaarstaat maar nog niet gepubliceerd is.
        if (rows[0]) {
          try {
            setDraft(packageChanges(rows[0].package, await draftPackage(db, id), { ignoreImages: true }));
          } catch {
            setDraft("error");
          }
        }
      } catch (err) {
        setErrors([err instanceof Error ? err.message : String(err)]);
      }
    })();
  }, [id, reload]);

  // Wijzigingen per versie ten opzichte van de versie ervoor.
  const diffs = useMemo(() => {
    const out = new Map<number, TemplateChanges>();
    if (!versions) return out;
    for (let i = 0; i < versions.length - 1; i++) out.set(versions[i]!.version, packageChanges(versions[i + 1]!.package, versions[i]!.package));
    return out;
  }, [versions]);

  if (!chain || !versions)
    return errors.length ? (
      <ul className="errors">
        {errors.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    ) : (
      <p className="muted">{t("Laden…")}</p>
    );

  const self = chain[chain.length - 1]!;
  const title = displayName(self.game, self.translations);
  const toggle = (n: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  const saveNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErrors([]);
    try {
      await setGameVersionNote(supabase(), editing.id, editing.text);
      const text = editing.text.trim() || null;
      setVersions((list) => list && list.map((v) => (v.id === editing.id ? { ...v, note: text } : v)));
      setEditing(null);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : String(err)]);
    } finally {
      setSaving(false);
    }
  };

  const doRestore = async () => {
    if (!restoring) return;
    setSaving(true);
    setErrors([]);
    setNotice(null);
    try {
      const r = await restoreGameVersion(supabase(), restoring.id, "", false);
      setNotice(
        t("Versie {from} is teruggezet als versie {n}. Nieuwe tickets spelen met versie {n}; lopende tickets houden hun versie.", {
          from: restoring.version,
          n: r.version,
        }),
      );
      setRestoring(null);
      setReload((n) => n + 1);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : String(err)]);
    } finally {
      setSaving(false);
    }
  };

  /** "3 opdrachten · 1 tabblad" */
  const summary = (c: TemplateChanges): string => {
    if (!hasChanges(c)) return t("geen wijzigingen");
    const n = changeCounts(c);
    return [
      n.task ? t("{n} opdrachten", { n: n.task }) : "",
      n.rule ? t("{n} regels spelverloop", { n: n.rule }) : "",
      n.ending ? t("{n} eindes", { n: n.ending }) : "",
      n.playground ? t("{n} tabbladen", { n: n.playground }) : "",
      n.general ? t("{n} algemeen", { n: n.general }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <>
      <p className="muted">
        <Link href="/spellen">{t("Spellen")}</Link>
        {chain.map((c) => (
          <span key={c.game.id}>
            {" "}
            › <Link href={`/spellen/${c.game.id}`}>{displayName(c.game, c.translations)}</Link>
          </span>
        ))}
      </p>
      <h1>{t("Versies van {name}", { name: title })}</h1>
      <GameNav id={id} layer={self.game.layer} active="versies" />
      <p className="muted">
        {t("Elke keer dat je een wijziging opslaat, ontstaat een nieuwe versie. Hier zie je per versie wat er veranderd is ten opzichte van de versie ervoor.")}
      </p>

      {notice ? <p className="notice">{notice}</p> : null}
      {errors.length > 0 ? (
        <ul className="errors">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}

      {versions.length === 0 ? (
        <p>{t("Nog niet opgeslagen als versie.")}</p>
      ) : (
        <>
          <section className="card" style={{ marginTop: 16 }}>
            <h2 style={{ marginTop: 0 }}>{t("Nog niet in een versie")}</h2>
            {draft === null ? (
              <p className="muted">{t("Laden…")}</p>
            ) : draft === "error" ? (
              <p className="muted">{t("Kon niet bepalen wat er sinds de laatste versie is veranderd.")}</p>
            ) : (
              <>
                {hasChanges(draft) ? (
                  <p className="muted" style={{ marginTop: 0 }}>
                    {t("Dit komt in de volgende versie als je op Opslaan klikt op het overzicht (foto's niet meegerekend).")}
                  </p>
                ) : null}
                <TemplateDiff changes={draft} empty={t("Alles is opgeslagen: niets veranderd sinds versie {n}.", { n: versions[0]!.version })} />
              </>
            )}
          </section>

          {versions.map((v, i) => {
            const diff = diffs.get(v.version);
            const isOpen = open.has(v.version);
            const by = v.published_by ? people[v.published_by] : undefined;
            const count = tickets[v.id] ?? 0;
            return (
              <section key={v.id} className="card" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="link"
                  onClick={() => toggle(v.version)}
                  aria-expanded={isOpen}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: 0 }}
                >
                  <strong>v{v.version}</strong>
                  {i === 0 ? <> <span className="badge open">{t("nieuwste")}</span></> : null}
                  {v.restored_from ? <> <span className="badge test">{t("teruggezet van v{n}", { n: v.restored_from })}</span></> : null}{" "}
                  <span className="muted">
                    {new Date(v.published_at).toLocaleString(locale)}
                    {by ? ` · ${t("door {who}", { who: by })}` : ""}
                    {count ? ` · ${count === 1 ? t("1 ticket") : t("{n} tickets", { n: count })}` : ""}
                  </span>
                  <div className="small">{diff ? summary(diff) : t("eerste versie")}</div>
                </button>
                {editing?.id === v.id ? (
                  <form onSubmit={(e) => void saveNote(e)} style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={editing.text}
                      maxLength={2000}
                      autoFocus
                      disabled={saving}
                      onChange={(e) => setEditing({ id: v.id, text: e.target.value })}
                      placeholder={t("Wat is er veranderd? (optioneel)")}
                      aria-label={t("Notitie bij deze versie")}
                      style={{ flex: "1 1 260px" }}
                    />
                    <button type="submit" disabled={saving}>
                      {saving ? t("Bezig…") : t("Opslaan")}
                    </button>
                    <button type="button" className="link" disabled={saving} onClick={() => setEditing(null)}>
                      {t("Annuleren")}
                    </button>
                  </form>
                ) : (
                  <p style={{ margin: "6px 0 0" }}>
                    {v.note ? <><em>“{v.note}”</em>{" "}</> : null}
                    <button type="button" className="link small" onClick={() => setEditing({ id: v.id, text: v.note ?? "" })}>
                      {v.note ? t("Notitie aanpassen") : t("Notitie toevoegen")}
                    </button>
                    {i > 0 && v.snap ? (
                      <>
                        {" · "}
                        <button type="button" className="link small" disabled={saving} onClick={() => setRestoring(v)}>
                          {t("Terugzetten")}
                        </button>
                      </>
                    ) : null}
                  </p>
                )}
                {restoring?.id === v.id ? (
                  <div className="actions" style={{ marginTop: 8 }}>
                    <span>
                      {t("Versie {from} terugzetten? Het spel krijgt weer de aanpassingen van toen en dat wordt versie {n}. Versie {latest} blijft in de lijst staan.", {
                        from: v.version,
                        n: versions[0]!.version + 1,
                        latest: versions[0]!.version,
                      })}
                    </span>
                    <button type="button" onClick={() => void doRestore()} disabled={saving}>
                      {saving ? t("Bezig…") : t("Ja, terugzetten")}
                    </button>
                    <button type="button" className="secondary" onClick={() => setRestoring(null)} disabled={saving}>
                      {t("Annuleren")}
                    </button>
                  </div>
                ) : null}
                {isOpen ? (
                  <div style={{ marginTop: 10 }}>
                    {diff ? (
                      <TemplateDiff changes={diff} empty={t("Niets veranderd ten opzichte van versie {n}.", { n: versions[i + 1]!.version })} />
                    ) : (
                      <p className="muted" style={{ margin: 0 }}>
                        {t("De eerste gepubliceerde versie: er is nog niets om mee te vergelijken.")}
                      </p>
                    )}
                  </div>
                ) : null}
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
