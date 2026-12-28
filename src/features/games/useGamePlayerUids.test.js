// useGamePlayerUids: AKTIVE deltagere + dem, der har forladt spillet — og
// loading er SAND fra første render, når der er et spil. Ellers er første
// render «0 deltagere, færdig», og invitationen til forgængerens deltagere
// minus spillets ville i det øjeblik ramme alle, også dem, der er med.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
let lytter;
vi.mock('firebase/firestore', () => ({
  collection: (...a) => a.slice(1).join('/'),
  onSnapshot: (ref, ok, fejl) => { lytter = { ref, ok, fejl }; return () => {}; },
}));

const { useGamePlayerUids } = await import('./useGamePlayerUids');
const doc = (id, data = {}) => ({ id, data: () => data });

describe('useGamePlayerUids', () => {
  beforeEach(() => { lytter = null; vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('loading er sand fra FØRSTE render med et spil — og falsk uden', () => {
    // Første render aflæses FØR effekten kører (renderHook viser kun den
    // sidste): dér må der ikke stå «0 deltagere, færdig».
    const foerste = [];
    const { result } = renderHook(() => { const r = useGamePlayerUids('pl'); foerste.push(r.loading); return r; });
    expect(foerste[0]).toBe(true);
    expect(result.current.loading).toBe(true);
    expect(result.current.uids).toEqual([]);
    const uden = renderHook(() => useGamePlayerUids(null));
    expect(uden.result.current.loading).toBe(false);
  });

  it('skiller aktive fra forladte', () => {
    const { result } = renderHook(() => useGamePlayerUids('pl'));
    expect(lytter.ref).toBe('games/pl/players');
    act(() => lytter.ok({ docs: [doc('a'), doc('b', { forladt: true }), doc('c', { forladt: false })] }));
    expect(result.current).toEqual({ uids: ['a', 'c'], forladteUids: ['b'], loading: false, error: '' });
  });

  it('en fejl giver en ærlig tekst og loading falsk', () => {
    const { result } = renderHook(() => useGamePlayerUids('pl'));
    act(() => lytter.fejl(new Error('permission-denied')));
    expect(result.current.error).toBe('Kunne ikke hente spillets deltagere. Kræver global admin.');
    expect(result.current.loading).toBe(false);
  });
});
