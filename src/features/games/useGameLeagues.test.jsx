// useGameLeagues — dokument-id'et binder identiteten, og navnet er en streng.
//
// Begge er Security-fund fra puljens afsløring (PR #202): et `id`-felt i
// liga-dokumentet skyggede for dokument-id'et og kunne få en fremmeds
// stilling til at forsvinde, og et map som navn kastede i alle forbrugere.
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));

const mockDocs = { current: [] };
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  onSnapshot: (_q, cb) => {
    cb({ docs: mockDocs.current.map((d) => ({ id: d.id, data: () => d.data })) });
    return () => {};
  },
}));

import { useGameLeagues, sorterLigaer } from './useGameLeagues';

describe('useGameLeagues', () => {
  it('dokument-id\'et vinder over et id-FELT i dokumentet', async () => {
    mockDocs.current = [
      { id: 'A', data: { name: 'Kontoret', memberUids: ['me'], id: 'fremmedLiga' } },
    ];
    const { result } = renderHook(() => useGameLeagues('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.leagues.map((l) => l.id)).toEqual(['A']);
    expect(result.current.leagues[0].name).toBe('Kontoret');
  });

  it('et navn, der ikke er en streng, bliver tomt — det må ikke nå React som objekt', async () => {
    mockDocs.current = [
      { id: 'B', data: { name: { a: 1 }, memberUids: ['me'] } },
      { id: 'C', data: { name: 'Familien', memberUids: ['me'] } },
      { id: 'D', data: { name: 7, memberUids: ['me'] } },
    ];
    const { result } = renderHook(() => useGameLeagues('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const navne = Object.fromEntries(result.current.leagues.map((l) => [l.id, l.name]));
    expect(navne).toEqual({ B: '', C: 'Familien', D: '' });
    // Sorteringen holder også uden String()-krykken: tomme først, så Familien.
    expect(result.current.leagues.map((l) => l.id)).toEqual(['B', 'D', 'C']);
  });

  // LIGAEN FOR ALLE STÅR SIDST — også når dens navn ville sortere først. Før
  // ligaen fandtes, var sorteringen ren alfabetisk (testen ovenfor); den
  // holder stadig for de private ligaer indbyrdes.
  it('ligaen for alle (id `alle`) står sidst — de private alfabetisk foran; en privat liga, der HEDDER «Alle i spillet», sorteres som de andre', async () => {
    mockDocs.current = [
      { id: 'alle', data: { name: 'Alle i spillet', ownerUid: null, code: null, memberUids: ['me'] } },
      { id: 'Z', data: { name: 'Zebraerne', memberUids: ['me'] } },
      { id: 'kopi', data: { name: 'Alle i spillet', ownerUid: 'x', code: 'K', memberUids: ['me'] } },
      { id: 'B', data: { name: 'Bænken', memberUids: ['me'] } },
    ];
    const { result } = renderHook(() => useGameLeagues('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.leagues.map((l) => l.id)).toEqual(['kopi', 'B', 'Z', 'alle']);
  });
});

// Komparatoren BEGGE veje: en halv gate (kun a ELLER kun b tjekket) kan
// overleve listetesten ovenfor, afhængigt af hvilke par sort() sammenligner
// (mutationstest: `aa = 0` overlevede).
describe('sorterLigaer', () => {
  const alle = { id: 'alle', name: 'Abe' }; // IKKE «Aa…» — på dansk sorteres Aa som Å (sidst)
  const b = { id: 'B', name: 'Bænken' };
  it('alle efter en privat liga — uanset argumenternes rækkefølge', () => {
    expect(sorterLigaer(alle, b)).toBeGreaterThan(0);
    expect(sorterLigaer(b, alle)).toBeLessThan(0);
    expect([alle, b].sort(sorterLigaer).map((l) => l.id)).toEqual(['B', 'alle']);
    expect([b, alle].sort(sorterLigaer).map((l) => l.id)).toEqual(['B', 'alle']);
  });
});

