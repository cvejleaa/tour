/**
 * spilOrden: den ÉNE sortering («nyeste først») og opdelingen i aktive og
 * afsluttede, som 🎮 Spil, ❓ Hjælp og Admin → 🗓️ Spil-tidsplan deler.
 *
 * Fixtures er de ÆGTE spil fra scripts/games.mjs med den status, de har i
 * produktion 2/1 2027 (seedet rører ikke status på spil, der findes — derfor
 * sættes den her, som ejerens skærmbillede viste den).
 */
import { describe, it, expect } from 'vitest';
import { GAMES } from '../../../scripts/games.mjs';
import { nyesteFoerst, erAfsluttet, delAfsluttede, splitGames, spilOversigt } from './spilOrden';

const STATUS_2_1_2027 = {
  vm2026: 'finished',
  tour2026: 'finished',
  superliga2627: 'open',
  'pl2627-efteraar': 'finished',
  hvm2027: 'open',
  'hem2026-damer': 'finished',
  'pl2627-foraar': 'open',
};
const PROD = GAMES.map((g) => ({ ...g, status: STATUS_2_1_2027[g.id] }));
const ids = (xs) => xs.map((g) => g.id);

describe('nyesteFoerst', () => {
  it('de syv ægte spil: højeste order øverst', () => {
    // Fanger en vendt sammenligner: stigende ville give vm2026 først.
    expect(ids([...GAMES].sort(nyesteFoerst))).toEqual([
      'pl2627-foraar', 'hem2026-damer', 'hvm2027', 'pl2627-efteraar',
      'superliga2627', 'tour2026', 'vm2026',
    ]);
  });

  it('samme order: id afgør, uafhængigt af inputtets rækkefølge', () => {
    // Array.sort er stabil — uden tie-break ville ['b', 'a'] blive stående.
    expect(ids([{ id: 'b', order: 3 }, { id: 'a', order: 3 }].sort(nyesteFoerst))).toEqual(['a', 'b']);
    expect(ids([{ id: 'a', order: 3 }, { id: 'b', order: 3 }].sort(nyesteFoerst))).toEqual(['a', 'b']);
  });

  it('manglende order tæller som 0 (nederst blandt positive)', () => {
    expect(ids([{ id: 'u' }, { id: 'm', order: 1 }].sort(nyesteFoerst))).toEqual(['m', 'u']);
  });
});

describe('erAfsluttet', () => {
  it('kun status finished — Åben og I gang er aktive', () => {
    expect(erAfsluttet({ status: 'finished' })).toBe(true);
    expect(erAfsluttet({ status: 'open' })).toBe(false);
    expect(erAfsluttet({ status: 'live' })).toBe(false);
    expect(erAfsluttet({})).toBe(false);
    expect(erAfsluttet(null)).toBe(false);
  });
});

describe('delAfsluttede (Admin → Spil-tidsplan)', () => {
  it('produktionen 2/1 2027: aktive nyeste først, så de afsluttede nyeste først', () => {
    const { aktive, afsluttede } = delAfsluttede(PROD);
    expect(ids(aktive)).toEqual(['pl2627-foraar', 'hvm2027', 'superliga2627']);
    expect(ids(afsluttede)).toEqual(['hem2026-damer', 'pl2627-efteraar', 'tour2026', 'vm2026']);
  });

  it('muterer ikke inputtet, og tåler undefined', () => {
    const input = [{ id: 'a', order: 1, status: 'open' }, { id: 'b', order: 2, status: 'open' }];
    delAfsluttede(input);
    expect(ids(input)).toEqual(['a', 'b']);
    expect(delAfsluttede(undefined)).toEqual({ aktive: [], afsluttede: [] });
  });
});

describe('spilOversigt (🎮 Spil)', () => {
  // Ejeren er med i alle fem platformspil; VM og Tour er eksterne.
  const MIG = ['superliga2627', 'pl2627-efteraar', 'hvm2027', 'hem2026-damer', 'pl2627-foraar'];

  it('produktionen 2/1 2027: fire sektioner i den rigtige rækkefølge', () => {
    const o = spilOversigt(PROD, MIG);
    expect(ids(o.mine)).toEqual(['pl2627-foraar', 'hvm2027', 'superliga2627']);
    expect(o.andre).toEqual([]);
    expect(o.open).toEqual([]);
    // Egne afsluttede OG afsluttede eksterne — flettet nyeste først.
    expect(ids(o.afsluttede)).toEqual(['hem2026-damer', 'pl2627-efteraar', 'tour2026', 'vm2026']);
  });

  it('et afsluttet spil står KUN under afsluttede — aldrig under mine/andre', () => {
    const o = spilOversigt(PROD, MIG);
    for (const g of [...o.mine, ...o.andre, ...o.open]) expect(erAfsluttet(g)).toBe(false);
    expect(o.afsluttede.every(erAfsluttet)).toBe(true);
  });

  // Sektionen FLETTER mine og de eksterne — den hænger dem ikke efter
  // hinanden. I produktionen er de to tilfældigvis allerede i rækkefølge
  // (de eksterne har de laveste order), så det skal bindes for sig.
  it('afsluttede flettes nyeste først på tværs af mine og eksterne', () => {
    const o = spilOversigt([
      { id: 'gammel', order: 1, status: 'finished' },
      { id: 'ny-ekstern', order: 9, status: 'finished', externalUrl: 'https://x' },
      { id: 'midt', order: 5, status: 'finished' },
    ], ['gammel', 'midt']);
    expect(ids(o.afsluttede)).toEqual(['ny-ekstern', 'midt', 'gammel']);
  });

  it('et AKTIVT eksternt spil står under andre, ikke under afsluttede', () => {
    const live = PROD.map((g) => (g.id === 'tour2026' ? { ...g, status: 'live' } : g));
    const o = spilOversigt(live, MIG);
    expect(ids(o.andre)).toEqual(['tour2026']);
    expect(ids(o.afsluttede)).not.toContain('tour2026');
    expect(ids(o.mine)).not.toContain('tour2026');
  });

  it('afsluttede eksterne spil er med, også for en, der ikke er med i noget', () => {
    const o = spilOversigt(PROD, []);
    expect(ids(o.afsluttede)).toEqual(['tour2026', 'vm2026']);
    expect(o.mine).toEqual([]);
  });

  it('et afsluttet platformspil, jeg ikke var med i, vises IKKE', () => {
    const o = spilOversigt(PROD, ['pl2627-foraar']);
    expect(ids(o.afsluttede)).not.toContain('hem2026-damer');
    expect(ids(o.afsluttede)).not.toContain('pl2627-efteraar');
    expect(ids(o.afsluttede)).toEqual(['tour2026', 'vm2026']);
  });

  it('åbne spil er uændret splitGames.open', () => {
    const aaben = PROD.map((g) => (g.id === 'hvm2027' ? { ...g, joinable: true } : g));
    const o = spilOversigt(aaben, ['pl2627-foraar']);
    expect(ids(o.open)).toEqual(ids(splitGames(aaben, ['pl2627-foraar']).open));
    expect(ids(o.open)).toEqual(['hvm2027', 'superliga2627']);
  });

  it('sektionerne tilsammen = præcis de spil, splitGames viser (intet tabt, intet fundet på)', () => {
    const o = spilOversigt(PROD, MIG);
    const s = splitGames(PROD, MIG);
    const a = ids([...o.mine, ...o.andre, ...o.open, ...o.afsluttede]).sort();
    const b = ids([...s.mine, ...s.open, ...s.external]).sort();
    expect(a).toEqual(b);
  });
});
