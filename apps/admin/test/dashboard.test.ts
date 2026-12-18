import { composeGame, type GameEvent } from '@hunt/engine';
import { describe, expect, it } from 'vitest';
import { INTRO, leeuwarden, leeuwardenPoints as P, theHuntBase } from '../../../packages/engine/test/fixtures/the-hunt.js';
import { min, Script, T0 } from '../../../packages/engine/test/helpers.js';
import { isHard, taskStats, ticketTable, ticketTableCsv, withDescendants, type TicketStatRow } from '../src/lib/dashboard.js';
import type { EventRow, TeamRow } from '../src/lib/results.js';

const game = composeGame(theHuntBase, [leeuwarden], { id: 'the-hunt-leeuwarden', version: 1 });

function rows(teamId: string, events: GameEvent[]): EventRow[] {
  return events.map((e) => {
    const { id, at, type, ...rest } = e as GameEvent & Record<string, unknown>;
    const { task, ...payload } = rest as { task?: string } & Record<string, unknown>;
    return { id: `${teamId}-${id}`, team_id: teamId, type, task_key: task ?? null, payload, client_time: new Date(at).toISOString() };
  });
}
const team = (id: string): TeamRow => ({
  id, name: id, track: 1, language: 'nl', score: 0, outcome: null, started_at: new Date(T0).toISOString(), ended_at: null,
});
function played(id: string, tangram: string) {
  const s = new Script();
  s.reach(0.5, 'start', P.start).ok(0.7, 'start');
  INTRO.forEach((x, i) => s.ok(1 + i * 0.5, x));
  s.text(8, 'puzzel-tangram', tangram);
  return { teams: [team(id)], events: rows(id, s.events) };
}

describe('dashboard: tickets per maand', () => {
  const stat = (partner: string, game: string, month: string, tickets: number): TicketStatRow => ({
    org_id: partner, partner, month, game_id: game, game, tickets, teams: tickets * 2, max_teams: 0, test_tickets: game === 'Utrecht' ? 3 : 0,
  });
  const data = [
    stat('Midden', 'Amersfoort', '2027-01-01', 50),
    stat('Midden', 'Amersfoort', '2027-02-01', 23),
    stat('Midden', 'Utrecht', '2027-01-01', 4),
    stat('Noord', 'Zwolle', '2027-02-01', 7),
    stat('Noord', 'Zwolle', '2026-12-01', 99),
  ];

  it('één regel per partner en stad, met totalen per maand', () => {
    const table = ticketTable(data, 2027);
    expect(table.lines.map((l) => `${l.partner} ${l.game} ${l.total}`)).toEqual(['Midden Amersfoort 73', 'Midden Utrecht 4', 'Noord Zwolle 7']);
    expect(table.lines[0]!.months.slice(0, 3)).toEqual([50, 23, 0]);
    expect(table.months.slice(0, 2)).toEqual([54, 30]);
    expect(table.total).toBe(84);
    expect(table.tests).toBe(3);
    expect(table.lines[1]!.tests).toBe(3);
  });

  it('maakt een CSV voor Excel', () => {
    const csv = ticketTableCsv(ticketTable(data, 2027), ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'], {
      partner: 'Partner', game: 'Stad', total: 'Totaal', teams: 'Teams', tests: 'Test',
    });
    expect(csv.split('\r\n')[1]).toBe('Midden;Amersfoort;50;23;0;0;0;0;0;0;0;0;0;0;73;146;0');
  });
});

describe('dashboard: puzzels', () => {
  const tickets = [
    { game, ...played('a', 'Vluchtroute') },
    { game, ...played('b', 'iets anders') },
    { game, ...played('c', 'Iets anders ') },
    { game, ...played('d', 'nog iets') },
    { game, ...played('e', 'Vluchtroute') },
  ];
  const stats = taskStats(tickets, game, min(30));
  const tangram = stats.find((s) => s.id === 'puzzel-tangram')!;

  it('telt goed en fout per opdracht over alle tickets', () => {
    expect(tangram.answered).toBe(5);
    expect(tangram.correct).toBe(2);
    expect(tangram.wrong).toBe(3);
    expect(tangram.correctRate).toBeCloseTo(0.4);
    expect(isHard(tangram)).toBe(true);
  });

  it('noemt de foute antwoorden die vaak terugkomen', () => {
    expect(tangram.wrongAnswers[0]).toEqual({ answer: expect.stringMatching(/iets anders/i), count: 2 });
  });

  it('zoekt spellen eronder', () => {
    const games = [{ id: 'stad', parent_id: 'base' }, { id: 'p1', parent_id: 'stad' }, { id: 'k1', parent_id: 'p1' }, { id: 'x', parent_id: 'base' }];
    expect(withDescendants('stad', games)).toEqual(['stad', 'p1', 'k1']);
  });
});
