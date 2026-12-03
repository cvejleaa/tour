// Dame-EM 2026 (3/12 2026): samme bygger som herre-VM 2027 med dame-
// formatet. Fixturen er siden, beskåret af scripts/haandbold-program.mjs
// --turnering em2026d --skriv; programfilen er det, scriptet skrev.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { byggProgram, programFil, EM2026_DAMER_FORMAT, klassificer } from './haandboldProgram.mjs';
import { sidensForskydning, parseHold } from './wikiHandball.mjs';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../../src/data/haandboldEm2026DamerHold.js';

const HER = dirname(fileURLToPath(import.meta.url));
const SIDE = readFileSync(resolve(HER, '../testdata/wiki-em2026-damer.wikitext'), 'utf8');
const FIL = JSON.parse(readFileSync(resolve(HER, '../haandbold-em2026-damer-program.json'), 'utf8'));
const P = byggProgram(SIDE, { hold: HAANDBOLD_EM2026_DAMER_HOLD, format: EM2026_DAMER_FORMAT });

describe('dame-EM 2026: den committede programfil er det, modulet bygger', () => {
  it('programFil(...) med filens egen kilde er filen, felt for felt', () => {
    const bygget = programFil(P, { titel: FIL.kilde.side, revid: FIL.kilde.revid, hentet: FIL.kilde.hentet, format: EM2026_DAMER_FORMAT });
    expect(bygget).toStrictEqual(FIL);
    expect(FIL._note).toMatch(/^Håndbold-EM 2026 \(damer\), den indledende runde: 36 kampe\./);
    expect(FIL._note).not.toMatch(/VM 2027|herrer/);
  });

  it('36 kampe på 7 spilledage, kickoff i UTC (siden: UTC+1) — den første er Tyrkiet–Grækenland 3/12 kl. 16.30 dansk tid', () => {
    expect(P.fixtures).toHaveLength(36);
    expect(P.forskydningMin).toBe(60);
    expect(P.fixtures[0]).toEqual({ id: 'r1-tur-gre', round: 1, home: 'Tyrkiet', away: 'Grækenland', kickoff: '2026-12-03T15:30:00Z', gruppe: 'C' });
    expect(P.fixtures.find((k) => k.home === 'Danmark' && k.away === 'Spanien'))
      .toMatchObject({ id: 'r1-den-esp', round: 1, kickoff: '2026-12-03T18:00:00Z' });
    expect([...new Set(P.fixtures.map((k) => k.round))]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(P.usikreTider).toEqual([]);
  });

  it('kalenderen: ingen kvartfinaler, semifinalerne og finaledagen er hver én runde — 16 i alt', () => {
    expect(P.faser).toEqual([
      { navn: 'Indledende runde', bestemt: 'Den indledende runde', fra: 1, til: 7, start: '2026-12-03', antalKampe: 36 },
      { navn: 'Hovedrunde', bestemt: 'Hovedrunden', fra: 8, til: 14, start: '2026-12-10', antalKampe: 24 },
      { navn: 'Semifinaler', bestemt: 'Semifinalerne', fra: 15, til: 15, start: '2026-12-18', antalKampe: 2, knockout: true },
      { navn: 'Finaledag', bestemt: 'Finaledagen', fra: 16, til: 16, start: '2026-12-20', antalKampe: 2, knockout: true },
    ]);
  });

  it('grupperne: 6 à 4 (2 videre) → hovedrunde I fra A-C og II fra D-F (2 videre)', () => {
    expect(P.grupper.faser[0].videre).toBe(2);
    expect(P.grupper.faser[0].grupper.map((g) => g.navn)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(P.grupper.faser[0].grupper.find((g) => g.navn === 'C').hold).toEqual(['Tyrkiet', 'Grækenland', 'Danmark', 'Spanien']);
    expect(P.grupper.faser[1]).toEqual({ fase: 'Hovedrunde', videre: 2, grupper: [{ navn: 'I', fra: ['A', 'B', 'C'] }, { navn: 'II', fra: ['D', 'E', 'F'] }] });
  });

  // Kampen om 5. pladsen er en PLACERINGSKAMP og er ikke med i programmet
  // (se EM2026_DAMER_FORMAT): den må hverken tælle i finaledagens antal eller
  // stå som en kamp.
  it('kampen om 5. pladsen er fravalgt — ikke i kalenderens antal', () => {
    expect(klassificer(['Knockout stage', 'Fifth place game'])).toEqual({ fra: 'placering' });
    expect(P.faser.at(-1).antalKampe).toBe(2);
  });
});

describe('parseren: damesidernes skabeloner og tidszone-linje', () => {
  it('{{hbw|KODE}} og {{hbw-rt|KODE}} er hold som {{hb|…}}', () => {
    expect(parseHold('{{hbw|DEN}}')).toEqual({ kode: 'DEN' });
    expect(parseHold('{{hbw-rt|ESP}}')).toEqual({ kode: 'ESP' });
    expect(() => parseHold('{{hbx|DEN}}')).toThrow(/hverken/);
  });

  it('«All times are [[Central European Time|UTC+1]]» (uden «local») er UTC+1', () => {
    expect(sidensForskydning("''All times are [[Central European Time|UTC+1]].''")).toBe(60);
    expect(sidensForskydning('All times are local (UTC+1)')).toBe(60);
    expect(() => sidensForskydning('All times are [[Central European Time|CET]].')).toThrow(/uden en forskydning/);
    expect(() => sidensForskydning('All times are UTC+1. All times are local (UTC+2)')).toThrow(/flere tidszoner/);
  });
});
