// ---------------------------------------------------------------------------
// DAME-EM 2026 — HOVEDRUNDENS 24 KAMPE, som EHF havde dem 10/12 2026 (id
// 037-060), til tests af det, der sker EFTER hovedrunden: semifinalerne og
// kampen om 5. pladsen i runde 15 (faser.js, PLACERINGSKAMPE).
// Hjemmeholdet vinder alle 30-25 — så er gruppestillingen entydig nok til
// at pege på to semifinalister og en treer pr. gruppe.
// ---------------------------------------------------------------------------
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../data/haandboldEm2026DamerHold.js';

/** [hjem, ude, kickoff UTC] i hbKoder. */
export const HOVEDRUNDE_EHF = Object.freeze([
  ['DEN', 'ROU', '2026-12-10T16:30:00Z'], ['HUN', 'ESP', '2026-12-10T14:00:00Z'], ['MNE', 'NOR', '2026-12-10T19:00:00Z'],
  ['DEN', 'NOR', '2026-12-12T19:00:00Z'], ['MNE', 'ESP', '2026-12-12T14:00:00Z'], ['HUN', 'ROU', '2026-12-12T16:30:00Z'],
  ['MNE', 'ROU', '2026-12-14T14:00:00Z'], ['HUN', 'DEN', '2026-12-14T19:00:00Z'], ['NOR', 'ESP', '2026-12-14T16:30:00Z'],
  ['MNE', 'DEN', '2026-12-15T16:30:00Z'], ['HUN', 'NOR', '2026-12-15T19:00:00Z'], ['ROU', 'ESP', '2026-12-15T14:00:00Z'],
  ['GER', 'POL', '2026-12-11T17:00:00Z'], ['CRO', 'SWE', '2026-12-11T14:30:00Z'], ['NED', 'FRA', '2026-12-11T19:30:00Z'],
  ['GER', 'FRA', '2026-12-13T17:00:00Z'], ['NED', 'SWE', '2026-12-13T19:30:00Z'], ['CRO', 'POL', '2026-12-13T14:30:00Z'],
  ['NED', 'POL', '2026-12-15T14:30:00Z'], ['CRO', 'GER', '2026-12-15T19:30:00Z'], ['FRA', 'SWE', '2026-12-15T17:00:00Z'],
  ['NED', 'GER', '2026-12-16T17:00:00Z'], ['CRO', 'FRA', '2026-12-16T14:30:00Z'], ['POL', 'SWE', '2026-12-16T19:30:00Z'],
]);

/** hbKode → holdnavn (spillets holdliste). */
export const HEM_HOLD = Object.freeze(Object.fromEntries(HAANDBOLD_EM2026_DAMER_HOLD.map((t) => [t.hbKode, t.name])));

const runde = (iso) => 8 + Math.round((Date.parse(iso.slice(0, 10)) - Date.parse('2026-12-10')) / 864e5);

/** Hovedrunden som oprettede kampe med facit (hjemmeholdet vandt 30-25). */
export function hem2026Hovedrunde() {
  return HOVEDRUNDE_EHF.map(([h, a, iso]) => ({
    id: `r${runde(iso)}-${h.toLowerCase()}-${a.toLowerCase()}`,
    round: runde(iso), home: HEM_HOLD[h], away: HEM_HOLD[a], kickoff: Date.parse(iso),
    result: '1', homeGoals: 30, awayGoals: 25,
  }));
}
