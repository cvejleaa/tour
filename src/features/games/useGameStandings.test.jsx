// useGameStandings — forespørgslen bygges af MIT EGET players-dokuments
// leagueIds (samme kilde som reglen myLeagueIds()), ikke af ligaernes
// memberUids. Security-fundet på ligaen for alle: i vinduet mellem
// memberUids og leagueIds afviste reglen HELE forespørgslen, hvis ét id
// manglede i dokumentet. Og ingen slice(0, 30): id'erne deles i bidder à 30.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));
const mockLeagues = vi.fn();
vi.mock('./useGameLeagues', () => ({ useGameLeagues: () => mockLeagues() }));

const state = { me: null, queries: [], fejlIds: null };
vi.mock('firebase/firestore', () => ({
  collection: (_db, ...p) => ({ path: p.join('/') }),
  doc: (_db, ...p) => ({ doc: p.join('/') }),
  documentId: () => '__id__',
  where: (felt, op, v) => ({ felt, op, v }),
  query: (c, w) => ({ ...c, w }),
  onSnapshot: (ref, cb, fejl) => {
    if (ref.doc) {
      cb({ exists: () => !!state.me, id: 'me', data: () => state.me });
    } else {
      state.queries.push(ref);
      // En bid, der indeholder et id fra state.fejlIds, afvises (som reglen gør).
      if (ref.w?.felt === 'leagueIds' && state.fejlIds && ref.w.v.some((x) => state.fejlIds.includes(x))) {
        fejl(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
      } else cb({ docs: [] });
    }
    return () => {};
  },
}));

import { useGameStandings } from './useGameStandings';

const spillerQueries = () => state.queries.filter((q) => q.w?.felt === 'leagueIds');

beforeEach(() => {
  state.me = null;
  state.queries = [];
  state.fejlIds = null;
  // Ligaerne (memberUids) siger noget ANDET end mit dokument — forespørgslen må ikke bruge dem.
  mockLeagues.mockReturnValue({ leagues: [{ id: 'L1', memberUids: ['me'] }, { id: 'alle', memberUids: ['me'] }], loading: false });
});

describe('useGameStandings', () => {
  it('forespørger på mit dokuments leagueIds — ikke ligaernes memberUids', async () => {
    state.me = { leagueIds: ['L1', 7, '', 'L1'] }; // 'alle' er endnu ikke spejlet
    const { result } = renderHook(() => useGameStandings('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(spillerQueries().map((q) => q.w)).toEqual([{ felt: 'leagueIds', op: 'array-contains-any', v: ['L1'] }]);
  });

  it('31 id\'er → to forespørgsler (30 + 1), intet skåret fra — `alle` er med', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`).concat(['alle']);
    state.me = { leagueIds: ids };
    const { result } = renderHook(() => useGameStandings('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const q = spillerQueries();
    expect(q.map((x) => x.w.v.length)).toEqual([30, 1]);
    expect(q.flatMap((x) => x.w.v).sort()).toEqual([...ids].sort());
  });

  it('ingen leagueIds (eller intet dokument) → ingen forespørgsel — kun mig selv', async () => {
    state.me = { leagueIds: [] };
    const { result } = renderHook(() => useGameStandings('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(spillerQueries()).toEqual([]);
    expect(result.current.standings.map((r) => r.uid)).toEqual(['me']);
  });

  it('en afvist bid giver en dansk fejlbesked — og loading slutter (TM K45)', async () => {
    state.me = { leagueIds: ['L1', 'alle'] };
    state.fejlIds = ['alle'];
    const fejl = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useGameStandings('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('Kunne ikke hente stillingen.');
    fejl.mockRestore();
  });

  it('uden afvisning: ingen fejlbesked', async () => {
    state.me = { leagueIds: ['L1', 'alle'] };
    const { result } = renderHook(() => useGameStandings('sl'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
  });
});
