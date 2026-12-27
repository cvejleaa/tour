// Forårets start-Elo regnes af serverens egen levendeElo på efterårets kampe.
// Kernen testes her mod en FIXTURE i kildens form (pulselive v2/matches) —
// netværket bruges aldrig i testen.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import {
  matchIdAf, erFaerdig, kampeTilRunde, hoejesteFuldeRunde, eloEfter, erstatEloBlok,
} from './foraarElo.mjs';

const require = createRequire(import.meta.url);
const { levendeElo } = require('../../functions-platform/gameScoring.js');
const { sportProfil } = require('../../functions-platform/superligaScoring.js');

const HOLD = [{ name: 'A', elo: 1600 }, { name: 'B', elo: 1500 }, { name: 'C', elo: 1450 }, { name: 'D', elo: 1400 }];
// Programmet: 2 runder à 2 kampe. Id'erne er vores `r{runde}-{matchId}`.
const PROGRAM = [
  { id: 'r1-101', round: 1, home: 'A', away: 'B' },
  { id: 'r1-102', round: 1, home: 'C', away: 'D' },
  { id: 'r2-201', round: 2, home: 'B', away: 'C' },
  { id: 'r2-202', round: 2, home: 'D', away: 'A' },
];
const kilde = (matchId, h, a, kickoff, period = 'FullTime') => ({
  matchId, period, kickoff, kickoffTimezoneString: 'Europe/London',
  homeTeam: { score: h }, awayTeam: { score: a },
});
// Runde 1 hel; runde 2: kamp 202 ikke spillet endnu. Kickoff i London-tid
// (sommertid → UTC −1 t).
const KILDE = [
  kilde(101, 0, 2, '2026-08-15 15:00:00'),
  kilde(102, 1, 1, '2026-08-15 17:30:00'),
  kilde(201, 3, 0, '2026-08-22 15:00:00'),
  kilde(202, null, null, '2026-08-22 17:30:00', 'PreMatch'),
];

describe('foraarElo — kernen', () => {
  it('matchId er halen af dokument-id\'et', () => {
    expect(matchIdAf('r17-2645356')).toBe('2645356');
  });

  it('kun FullTime med to tal er færdig', () => {
    expect(erFaerdig(KILDE[0])).toBe(true);
    expect(erFaerdig(KILDE[3])).toBe(false);
    expect(erFaerdig({ ...KILDE[0], period: 'Live' })).toBe(false);
    expect(erFaerdig({ ...KILDE[0], homeTeam: { score: null } })).toBe(false);
    expect(erFaerdig(undefined)).toBe(false);
  });

  it('kampeTilRunde: programmets navne og runde, kildens mål og kickoff (London → UTC)', () => {
    const { kampe, mangler } = kampeTilRunde(PROGRAM, KILDE, 1);
    expect(mangler).toEqual([]);
    expect(kampe).toEqual([
      { id: 'r1-101', round: 1, home: 'A', away: 'B', homeGoals: 0, awayGoals: 2, kickoff: Date.UTC(2026, 7, 15, 14, 0) },
      { id: 'r1-102', round: 1, home: 'C', away: 'D', homeGoals: 1, awayGoals: 1, kickoff: Date.UTC(2026, 7, 15, 16, 30) },
    ]);
    expect(kampeTilRunde(PROGRAM, KILDE, 2).mangler).toEqual(['r2-202']);
  });

  it('højeste fulde runde: 1 (runde 2 mangler én kamp) — og 0 uden noget', () => {
    expect(hoejesteFuldeRunde(PROGRAM, KILDE)).toBe(1);
    expect(hoejesteFuldeRunde(PROGRAM, [])).toBe(0);
    const alle = [...KILDE.slice(0, 3), kilde(202, 1, 0, '2026-08-22 17:30:00')];
    expect(hoejesteFuldeRunde(PROGRAM, alle)).toBe(2);
  });

  it('eloEfter er serverens levendeElo, afrundet — og et tab flytter rating den rigtige vej', () => {
    const { kampe } = kampeTilRunde(PROGRAM, KILDE, 1);
    const elo = eloEfter(HOLD, kampe);
    const { elo: rå } = levendeElo(HOLD, kampe, sportProfil({}));
    for (const t of HOLD) expect(elo[t.name], t.name).toBe(Math.round(rå.get(t.name)));
    // A tabte hjemme til B: A ned, B op; summen er bevaret (±afrunding).
    expect(elo.A).toBeLessThan(1600);
    expect(elo.B).toBeGreaterThan(1500);
    expect(Math.abs(Object.values(elo).reduce((a, b) => a + b, 0) - 5950)).toBeLessThanOrEqual(2);
    // Uden kampe: startværdierne.
    expect(eloEfter(HOLD, [])).toEqual({ A: 1600, B: 1500, C: 1450, D: 1400 });
  });

  it('erstatEloBlok skriver tallene og kommandoen/datoen/runden mellem markørerne — intet andet', () => {
    const fil = 'før\n// <foraar-elo>\ngammelt\n// </foraar-elo>\nefter\n';
    const ny = erstatEloBlok(fil, { A: 1601, 'Brighton and Hove Albion': 1499 }, {
      kommando: 'node scripts/foraar-elo.mjs --til-runde 17 --skriv', dato: '2026-12-27 12:00 UTC', tilRunde: 17, kampe: 170,
    });
    expect(ny.startsWith('før\n// <foraar-elo>\n// GENERERET af: node scripts/foraar-elo.mjs --til-runde 17 --skriv\n')).toBe(true);
    expect(ny).toContain('// Kørt 2026-12-27 12:00 UTC: Elo efter runde 17 (170 kampe)');
    expect(ny).toContain('  "A":                        1601,');
    expect(ny).toContain('  "Brighton and Hove Albion": 1499,');
    expect(ny).not.toContain('gammelt');
    expect(ny.endsWith('};\n// </foraar-elo>\nefter\n')).toBe(true);
    expect(() => erstatEloBlok('ingen markører', {}, {})).toThrow(/fandt ikke markørerne/);
  });
});
