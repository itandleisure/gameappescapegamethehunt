/**
 * Dashboard (migratie 20261218170000): tickets per maand per partner en stad,
 * en per opdracht hoe vaak teams hem goed of fout hebben.
 */
import type { GamePackage } from '@hunt/engine';
import { buildResults, scoredTasks, type EventRow, type TeamRow } from './results';
import { t as text } from '@hunt/engine';

/** Rij uit ticket_stats(). */
export interface TicketStatRow {
  org_id: string;
  partner: string;
  /** Eerste dag van de maand, yyyy-mm-dd. */
  month: string;
  game_id: string | null;
  game: string;
  tickets: number;
  teams: number;
  max_teams: number;
  /** Testtickets (tellen niet in tickets). */
  test_tickets: number;
}

export interface TicketLine {
  key: string;
  orgId: string;
  partner: string;
  game: string;
  /** Tickets per maand (index 0 = januari). */
  months: number[];
  total: number;
  teams: number;
  /** Testtickets in het jaar. */
  tests: number;
}

export interface TicketTable {
  lines: TicketLine[];
  /** Totaal per maand over alle regels. */
  months: number[];
  total: number;
  teams: number;
  tests: number;
}

/** Eén regel per partner en stad, met de tickets per maand van één jaar. */
export function ticketTable(rows: readonly TicketStatRow[], year: number): TicketTable {
  const lines = new Map<string, TicketLine>();
  const months = Array<number>(12).fill(0);
  let total = 0;
  let teams = 0;
  let tests = 0;
  for (const r of rows) {
    const [y, m] = r.month.split('-').map(Number);
    if (y !== year || !m) continue;
    const key = `${r.org_id}|${r.game_id ?? r.game}`;
    const line = lines.get(key) ?? { key, orgId: r.org_id, partner: r.partner, game: r.game, months: Array<number>(12).fill(0), total: 0, teams: 0, tests: 0 };
    line.months[m - 1]! += r.tickets;
    line.total += r.tickets;
    line.teams += r.teams;
    line.tests += r.test_tickets ?? 0;
    lines.set(key, line);
    months[m - 1]! += r.tickets;
    total += r.tickets;
    teams += r.teams;
    tests += r.test_tickets ?? 0;
  }
  const sorted = [...lines.values()].sort((a, b) => a.partner.localeCompare(b.partner, 'nl') || a.game.localeCompare(b.game, 'nl'));
  return { lines: sorted, months, total, teams, tests };
}

/** De tabel als CSV (puntkomma, voor Excel). */
export function ticketTableCsv(table: TicketTable, monthNames: string[], labels: { partner: string; game: string; total: string; teams: string; tests: string }): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [labels.partner, labels.game, ...monthNames, labels.total, labels.teams, labels.tests];
  const body = table.lines.map((l) => [l.partner, l.game, ...l.months, l.total, l.teams, l.tests]);
  const foot = [labels.total, '', ...table.months, table.total, table.teams, table.tests];
  return '\ufeff' + [head, ...body, foot].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** Eén gespeeld ticket: het spel zoals het toen was, met teams en gebeurtenissen. */
export interface PlayedTicket {
  game: GamePackage;
  teams: TeamRow[];
  events: EventRow[];
}

export interface TaskStat {
  id: string;
  title: string;
  /** Plaats in het spel (1-based), zoals in de antwoordenlijst. */
  order: number;
  /** Teams die de opdracht hebben afgerond of een antwoord gaven. */
  answered: number;
  correct: number;
  wrong: number;
  /** Foto of video: geen goed of fout. */
  open: boolean;
  /** Aandeel goed van de goed/fout-antwoorden (0–1), of null. */
  correctRate: number | null;
  /** Gemiddeld aantal pogingen per team. */
  avgAttempts: number;
  /** Aandeel teams dat een hint gebruikte (0–1). */
  hintRate: number;
  /** Meest gegeven foute antwoorden, vaakst eerst. */
  wrongAnswers: { answer: string; count: number }[];
}

/** Opdrachten waar minder dan de helft het goed heeft, met genoeg teams om iets te zeggen. */
export const HARD_RATE = 0.5;
export const MIN_TEAMS = 5;
export const isHard = (s: TaskStat) => s.correctRate !== null && s.answered >= MIN_TEAMS && s.correctRate < HARD_RATE;

/**
 * Telt over alle tickets per opdracht hoe vaak teams hem goed of fout hadden,
 * hoeveel pogingen en hints ze nodig hadden en welke foute antwoorden vaak
 * terugkomen. Opdrachten herkennen we aan hun id, ook over versies heen; de
 * titel komt uit de nieuwste versie (`latest`).
 */
export function taskStats(tickets: readonly PlayedTicket[], latest: GamePackage, now: number, lang = 'nl'): TaskStat[] {
  interface Acc {
    answered: number;
    correct: number;
    wrong: number;
    open: boolean;
    attempts: number;
    hints: number;
    wrongAnswers: Map<string, { answer: string; count: number }>;
  }
  const acc = new Map<string, Acc>();
  for (const ticket of tickets) {
    const view = buildResults(ticket.game, ticket.teams, ticket.events, now);
    for (const team of view.teams) {
      for (const a of team.answers) {
        const s = acc.get(a.task) ?? { answered: 0, correct: 0, wrong: 0, open: false, attempts: 0, hints: 0, wrongAnswers: new Map() };
        s.answered += 1;
        s.attempts += Math.max(1, a.attempts);
        if (a.hintsUsed > 0) s.hints += 1;
        if (a.result === 'correct') s.correct += 1;
        else if (a.result === 'wrong') {
          s.wrong += 1;
          const norm = a.answer.trim().toLowerCase();
          if (norm) {
            const w = s.wrongAnswers.get(norm) ?? { answer: a.answer.trim(), count: 0 };
            w.count += 1;
            s.wrongAnswers.set(norm, w);
          }
        } else s.open = true;
        acc.set(a.task, s);
      }
    }
  }
  const order = new Map(scoredTasks(latest).map((task, i) => [task.id, { i, task }]));
  const titleOf = (id: string) => {
    const task = order.get(id)?.task;
    return (task && text(task.title, lang as never, latest.defaultLanguage)) || id;
  };
  return [...acc.entries()]
    .map(([id, s]): TaskStat => {
      const graded = s.correct + s.wrong;
      return {
        id,
        title: titleOf(id),
        order: (order.get(id)?.i ?? 9999) + 1,
        answered: s.answered,
        correct: s.correct,
        wrong: s.wrong,
        open: s.open && graded === 0,
        correctRate: graded ? s.correct / graded : null,
        avgAttempts: s.answered ? s.attempts / s.answered : 0,
        hintRate: s.answered ? s.hints / s.answered : 0,
        wrongAnswers: [...s.wrongAnswers.values()].sort((a, b) => b.count - a.count).slice(0, 3),
      };
    })
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'nl'));
}

interface GameNode {
  id: string;
  parent_id: string | null;
}

/** Het spel met alle spellen eronder (partnerspellen, op maat). */
export function withDescendants(id: string, games: readonly GameNode[]): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const g of games) if (g.parent_id === out[i] && !out.includes(g.id)) out.push(g.id);
  }
  return out;
}
