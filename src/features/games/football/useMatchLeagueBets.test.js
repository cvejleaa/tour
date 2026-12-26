/**
 * Tests for useMatchLeagueBets — selve hentningen af liga-kammeraternes tips.
 *
 * Komponenttesten mocker hooken væk, så uden disse ville forespørgslen være
 * helt udækket. Det farligste er array-contains-any-leddet: fjerner man det,
 * rammer forespørgslen dokumenter, reglen afviser, og så fejler HELE
 * forespørgslen — ikke bare de dokumenter, man ikke må se.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const mockGetDocs = vi.fn();
const mockWhere = vi.fn((field, op, value) => ({ _where: [field, op, value] }));
const mockQuery = vi.fn((col, ...clauses) => ({ _col: col, _clauses: clauses }));

vi.mock('firebase/firestore', () => ({
  collection: (db, ...path) => ({ _path: path }),
  documentId: () => '__name__',
  getDocs: (...a) => mockGetDocs(...a),
  query: (...a) => mockQuery(...a),
  where: (...a) => mockWhere(...a),
}));

vi.mock('../../../firebase', () => ({ db: {} }));

import { useMatchLeagueBets, chunk, hentNavne, nulstilNavneCache } from './useMatchLeagueBets';

/** Byg et snapshot, som forEach kan gå igennem. */
const snap = (docs) => ({ forEach: (fn) => docs.forEach(fn) });
const betDoc = (id, data) => ({ id, data: () => data });

beforeEach(() => {
  vi.clearAllMocks();
  // Navnecachen ligger på modulniveau — uden nulstilling ville én tests navne
  // lække ind i den næste.
  nulstilNavneCache();
  mockGetDocs.mockResolvedValue(snap([]));
});

/** Alle where-led fra alle query()-kald, fladt. */
const allClauses = () => mockQuery.mock.calls.flatMap((c) => c.slice(1)).map((c) => c._where);

describe('chunk', () => {
  it('deler i klumper på højst 30 — Firestores grænse', () => {
    const ids = Array.from({ length: 31 }, (_, i) => `L${i}`);
    expect(chunk(ids).map((c) => c.length)).toEqual([30, 1]);
  });

  it('giver ingen klumper for en tom liste', () => {
    expect(chunk([])).toEqual([]);
  });
});

describe('useMatchLeagueBets', () => {
  // QC/RM (BØR): første billede må ikke være «ingen tips» — LeagueBets viser
  // den forsigtige sætning, når loading er falsk og der ingen tips er.
  it('første render siger «henter», ikke «ingen tips», når der skal hentes', () => {
    mockGetDocs.mockReturnValue(new Promise(() => {}));
    // renderHook kører effekten i act(), før result læses — derfor optages
    // HVER render, og det er den FØRSTE, der skal stå til eftersyn.
    const renders = [];
    renderHook(() => {
      const r = useMatchLeagueBets('sl', 'm1', ['L1'], true);
      renders.push(r);
      return r;
    });
    expect(renders[0]).toEqual({ bets: [], loading: true, error: '' });
  });

  it('uden noget at hente er loading falsk fra første render', () => {
    const { result } = renderHook(() => useMatchLeagueBets('sl', 'm1', [], true));
    expect(result.current.loading).toBe(false);
    const { result: r2 } = renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1'], false));
    expect(r2.current.loading).toBe(false);
  });

  it('henter ikke, når enabled er false', () => {
    renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1'], false));
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  it('henter ikke uden ligaer — reglen ville afvise forespørgslen', () => {
    renderHook(() => useMatchLeagueBets('sl', 'm1', [], true));
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  // Uden dette led fejler HELE forespørgslen, ikke bare de dokumenter man ikke
  // må se. Det er repoets "regler er ikke filtre"-fælde.
  it('spørger på matchId OG array-contains-any med mine ligaer', async () => {
    renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1', 'L2'], true));
    await waitFor(() => expect(mockGetDocs).toHaveBeenCalled());
    expect(allClauses()).toContainEqual(['matchId', '==', 'm1']);
    expect(allClauses()).toContainEqual(['leagueIds', 'array-contains-any', ['L1', 'L2']]);
  });

  it('deler mere end 30 ligaer op i flere forespørgsler', async () => {
    const many = Array.from({ length: 31 }, (_, i) => `L${String(i).padStart(2, '0')}`);
    renderHook(() => useMatchLeagueBets('sl', 'm1', many, true));
    // 2 tip-forespørgsler (30 + 1). Navneopslag sker kun hvis der er tips.
    await waitFor(() => expect(mockGetDocs).toHaveBeenCalledTimes(2));
  });

  it('viser samme tip én gang, selv når to ligaer er fælles', async () => {
    const many = Array.from({ length: 31 }, (_, i) => `L${String(i).padStart(2, '0')}`);
    // Samme dokument kommer igen i anden klump.
    mockGetDocs
      .mockResolvedValueOnce(snap([betDoc('u1_m1', { uid: 'u1', matchId: 'm1', pick: '1' })]))
      .mockResolvedValueOnce(snap([betDoc('u1_m1', { uid: 'u1', matchId: 'm1', pick: '1' })]))
      .mockResolvedValue(snap([{ id: 'u1', data: () => ({ displayName: 'Anne' }) }]));
    const { result } = renderHook(() => useMatchLeagueBets('sl', 'm1', many, true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.bets).toHaveLength(1);
    expect(result.current.bets[0].name).toBe('Anne');
  });

  it('sorterer på navn (dansk)', async () => {
    mockGetDocs
      .mockResolvedValueOnce(snap([
        betDoc('u1_m1', { uid: 'u1', matchId: 'm1', pick: '1' }),
        betDoc('u2_m1', { uid: 'u2', matchId: 'm1', pick: 'X' }),
      ]))
      .mockResolvedValue(snap([
        { id: 'u1', data: () => ({ displayName: 'Østergaard' }) },
        { id: 'u2', data: () => ({ displayName: 'Andersen' }) },
      ]));
    const { result } = renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1'], true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.bets.map((b) => b.name)).toEqual(['Andersen', 'Østergaard']);
  });

  it('falder tilbage til et navn, når profilen mangler', async () => {
    mockGetDocs
      .mockResolvedValueOnce(snap([betDoc('u9_m1', { uid: 'u9', matchId: 'm1', pick: '2' })]))
      .mockResolvedValue(snap([]));
    const { result } = renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1'], true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.bets[0].name).toBe('Ukendt spiller');
  });

  it('giver en dansk fejl, når forespørgslen afvises', async () => {
    mockGetDocs.mockRejectedValue(Object.assign(new Error('nej'), { code: 'permission-denied' }));
    const { result } = renderHook(() => useMatchLeagueBets('sl', 'm1', ['L1'], true));
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error).toMatch(/kunne ikke hente/i);
    expect(result.current.bets).toEqual([]);
  });
});

// --- Prisen: en fælles navnecache ------------------------------------------
//
// Panelet henter nu automatisk for HVERT låst kort, ikke kun ved et tryk. En
// spillet PL-runde er ti kort. Uden cachen slog hvert kort de samme venners
// navne op igen: 10 × (tips + navne) = 20 forespørgsler pr. visning.

/** Ruter getDocs efter samling: tips svarer med fem venner, users med navnene. */
function routedGetDocs(navneKald) {
  const VENNER = ['u1', 'u2', 'u3', 'u4', 'u5'];
  mockGetDocs.mockImplementation(async (q) => {
    const sti = q._col._path;
    if (sti[0] === 'users') {
      navneKald.push(q._clauses[0]._where[2]);
      return snap(q._clauses[0]._where[2].map((u) => ({ id: u, data: () => ({ displayName: `Navn ${u}` }) })));
    }
    const matchId = q._clauses[0]._where[2];
    return snap(VENNER.map((u) => betDoc(`${u}_${matchId}`, { uid: u, matchId, pick: '1' })));
  });
}

describe('navnecachen', () => {
  // VENDT BEVIDST (navn pr. spil): før var 11 det mindste, man kunne nå. Nu
  // har FootballTip stillingens navne-kort, og når det dækker alle fem
  // venner, slås INGEN navne op — 10 forespørgsler. Testen herunder (11) er
  // nu fallback-vejen: et kort uden navne, fx tidligere liga-fæller.
  it('MÅLT: ti låste kort, hvor stillingen har navnene, giver 10 forespørgsler — ingen navne-opslag', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    const navne = { u1: 'Tipkongen', u2: 'Navn u2', u3: 'Navn u3', u4: 'Navn u4', u5: 'Navn u5' };
    const kort = Array.from({ length: 10 }, (_, i) => `m${i}`);
    const hooks = kort.map((m) => renderHook(() => useMatchLeagueBets('pl', m, ['L1'], true, navne)));
    await waitFor(() => hooks.forEach((h) => expect(h.result.current.loading).toBe(false)));
    hooks.forEach((h) => expect(h.result.current.bets.map((r) => r.name))
      .toEqual(['Navn u2', 'Navn u3', 'Navn u4', 'Navn u5', 'Tipkongen']));
    expect(mockGetDocs).toHaveBeenCalledTimes(10);
    expect(navneKald).toEqual([]);
  });

  it('kun de uid\'er, stillingen IKKE har, slås op — med det fælles navn', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    const navne = { u1: 'Tipkongen', u2: 'B', u3: 'C' };
    const { result } = renderHook(() => useMatchLeagueBets('pl', 'm1', ['L1'], true, navne));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(navneKald).toEqual([['u4', 'u5']]);
    expect(result.current.bets.map((r) => r.name)).toEqual(['B', 'C', 'Navn u4', 'Navn u5', 'Tipkongen']);
  });

  it('navnene sættes på VED RENDER: en stilling, der lander sent, omdøber OG omsorterer', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    const { result, rerender } = renderHook(
      ({ navne }) => useMatchLeagueBets('pl', 'm1', ['L1'], true, navne),
      { initialProps: { navne: null } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.bets[0].name).toBe('Navn u1');
    rerender({ navne: { u1: 'Ø-manden', u2: 'Anne' } });
    expect(result.current.bets.map((r) => r.name))
      .toEqual(['Anne', 'Navn u3', 'Navn u4', 'Navn u5', 'Ø-manden']);
    // Ingen ny hentning — kortet er ikke en afhængighed af forespørgslen.
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('MÅLT (fallback): ti låste kort UDEN stillingens navne giver 11 forespørgsler — ikke 20', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    const kort = Array.from({ length: 10 }, (_, i) => `m${i}`);
    const hooks = kort.map((m) => renderHook(() => useMatchLeagueBets('pl', m, ['L1'], true)));
    await waitFor(() => hooks.forEach((h) => expect(h.result.current.loading).toBe(false)));
    // Hvert kort fik stadig navnene.
    hooks.forEach((h) => expect(h.result.current.bets.map((r) => r.name))
      .toEqual(['Navn u1', 'Navn u2', 'Navn u3', 'Navn u4', 'Navn u5']));
    // 10 på tips + 1 på navne. Uden cachen: 10 + 10 = 20.
    expect(mockGetDocs).toHaveBeenCalledTimes(11);
    expect(navneKald).toEqual([['u1', 'u2', 'u3', 'u4', 'u5']]);
  });

  it('slår kun de NYE navne op', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    await hentNavne(['u1', 'u2']);
    const navne = await hentNavne(['u2', 'u3']);
    expect(navneKald).toEqual([['u1', 'u2'], ['u3']]);
    expect(navne).toEqual({ u2: 'Navn u2', u3: 'Navn u3' });
  });

  it('beholder ikke et mislykket opslag — næste forsøg spørger igen', async () => {
    mockGetDocs.mockRejectedValueOnce(new Error('netværk'));
    await expect(hentNavne(['u1'])).rejects.toThrow('netværk');
    mockGetDocs.mockResolvedValue(snap([{ id: 'u1', data: () => ({ displayName: 'Anne' }) }]));
    expect(await hentNavne(['u1'])).toEqual({ u1: 'Anne' });
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('deler KUN displayName — en profil uden navn bliver «Ukendt spiller», aldrig email eller andre felter', async () => {
    // Cachen er delt mellem alle kort. Den må ikke kunne bære andet end det
    // navn, reglen i forvejen lader en liga-kammerat se.
    mockGetDocs.mockResolvedValue(snap([
      { id: 'u1', data: () => ({ email: 'hemmelig@example.dk', phone: '12345678', displayName: '' }) },
      { id: 'u2', data: () => ({ email: 'anden@example.dk', displayName: 'Bo' }) },
    ]));
    const navne = await hentNavne(['u1', 'u2']);
    expect(navne).toEqual({ u1: 'Ukendt spiller', u2: 'Bo' });
    expect(JSON.stringify(navne)).not.toMatch(/example|1234/);
  });

  it('slår hvert uid op én gang, også når det står flere gange på listen', async () => {
    const navneKald = [];
    routedGetDocs(navneKald);
    await hentNavne(['u1', 'u1', 'u2']);
    expect(navneKald).toEqual([['u1', 'u2']]);
  });

  it('et sent svar for en FORRIGE kamp overskriver ikke den nuværende', async () => {
    // Kortet skifter kamp, mens første hentning stadig er undervejs.
    let slip;
    const sent = new Promise((r) => { slip = r; });
    mockGetDocs.mockImplementation(async (q) => {
      const sti = q._col._path;
      if (sti[0] === 'users') return snap([{ id: 'u1', data: () => ({ displayName: 'Anne' }) }]);
      const matchId = q._clauses[0]._where[2];
      if (matchId === 'm1') await sent;
      return snap([betDoc(`u1_${matchId}`, { uid: 'u1', matchId, pick: matchId === 'm1' ? '1' : '2' })]);
    });
    const { result, rerender } = renderHook(({ m }) => useMatchLeagueBets('sl', m, ['L1'], true), { initialProps: { m: 'm1' } });
    rerender({ m: 'm2' });
    await waitFor(() => expect(result.current.bets.map((b) => b.pick)).toEqual(['2']));
    slip();
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.bets.map((b) => b.pick)).toEqual(['2']);
  });
});
