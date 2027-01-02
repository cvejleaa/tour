// Vennekredsen med ligaen for alle (QC + Spilfører D6) — ét sted for både
// Stillingen og facit-kortet. Identiteten er id'et, aldrig navnet.
import { describe, it, expect } from 'vitest';
import {
  alleLigaFor, vennekredsLigaer, enesteLiga, vennekredsRaekker, harSamletValg,
} from './ligaFelt';

const P1 = { id: 'p1', name: 'Kontoret', memberUids: ['me', 'a'] };
const P2 = { id: 'p2', name: 'Familien', memberUids: ['me', 'b'] };
const ALLE = { id: 'alle', name: 'Alle i spillet', memberUids: ['me', 'a', 'b', 'f'] };
const NAVNE_KOPI = { id: 'k', name: 'Alle i spillet', memberUids: ['me', 'a'] };
const RÆKKER = [
  { uid: 'f', name: 'F', totalPoints: 40, rank: 1 },
  { uid: 'a', name: 'A', totalPoints: 30, rank: 2 },
  { uid: 'me', name: 'Mig', totalPoints: 20, rank: 3 },
  { uid: 'b', name: 'B', totalPoints: 10, rank: 4 },
];

describe('ligaFelt', () => {
  it('alleLigaFor: kun på id\'et, og kun når jeg er medlem', () => {
    expect(alleLigaFor([P1, ALLE], 'me')).toBe(ALLE);
    expect(alleLigaFor([P1, NAVNE_KOPI], 'me')).toBeNull();
    expect(alleLigaFor([{ ...ALLE, memberUids: ['a'] }], 'me')).toBeNull();
    expect(alleLigaFor(null, 'me')).toBeNull();
  });

  it('vennekredsLigaer: de private — eller, uden private, alle mine', () => {
    expect(vennekredsLigaer([P1, ALLE])).toEqual([P1]);
    expect(vennekredsLigaer([ALLE])).toEqual([ALLE]);
    expect(vennekredsLigaer([NAVNE_KOPI, ALLE])).toEqual([NAVNE_KOPI]);
    expect(vennekredsLigaer(undefined)).toEqual([]);
  });

  it('enesteLiga: én privat + alle → den private; kun alle → alle; to private → null; lister mig ikke → null', () => {
    expect(enesteLiga([P1, ALLE], 'me')).toBe(P1);
    expect(enesteLiga([ALLE], 'me')).toBe(ALLE);
    expect(enesteLiga([P1, P2, ALLE], 'me')).toBeNull();
    expect(enesteLiga([{ ...P1, memberUids: ['a'] }, ALLE], 'me')).toBeNull();
  });

  it('vennekredsRaekker: med alle → kun vennekredsen, gen-rangeret; uden alle → uændret', () => {
    const v = vennekredsRaekker(RÆKKER, [P1, P2, ALLE], 'me');
    expect(v.map((r) => [r.uid, r.rank])).toEqual([['a', 1], ['me', 2], ['b', 3]]);
    expect(v.some((r) => r.uid === 'f')).toBe(false);
    expect(vennekredsRaekker(RÆKKER, [P1, P2], 'me')).toBe(RÆKKER);
  });

  it('harSamletValg: kun med mere end én liga i vennekredsen', () => {
    expect(harSamletValg([P1, ALLE])).toBe(false);
    expect(harSamletValg([P1, P2, ALLE])).toBe(true);
    expect(harSamletValg([ALLE])).toBe(false);
    expect(harSamletValg([P1, P2])).toBe(true);
  });
});
