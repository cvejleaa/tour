// ---------------------------------------------------------------------------
// Highlightly-provideren (dame-EM i håndbold) — mod kildens ÆGTE svar
// (fixtures/highlightly-2026-12-0{4,5}.json, hentet 3/12 2026) og mod
// spillets egne data (holdlisten og programfilen), så koblingen ikke kan
// drive fra nogen af dem.
// ---------------------------------------------------------------------------
import {
  describe, it, expect, beforeEach, afterEach,
} from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'node:fs';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../src/data/haandboldEm2026DamerHold.js';

const require = createRequire(import.meta.url);
const {
  highlightly, facitAfKamp, parseScore, facitDatoer, datoTtlMs, dagUrl, FOERSTE_KALD_MIN, erKnockout,
} = require('./highlightly');
const { HIGHLIGHTLY_HOLD_HEM2026 } = require('./highlightlyHold');
const { PROVIDERS } = require('./syncProviders');
const { syncResultsCore, syncLiveCore, syncStandingsCore } = require('./superligaSync');

const FX4 = JSON.parse(readFileSync(new URL('./fixtures/highlightly-2026-12-04.json', import.meta.url), 'utf8'));
const FX5 = JSON.parse(readFileSync(new URL('./fixtures/highlightly-2026-12-05.json', import.meta.url), 'utf8'));
// Herre-EM 2024, 28/1: finalen Frankrig–Danmark 27-27 efter 60 min, 33-31 e.f.
// — den ENESTE knockoutkamp ud over 60 min, vi har set hos kilden (QC B2).
const FX_EF = JSON.parse(readFileSync(new URL('./fixtures/highlightly-herre-em-2024-01-28.json', import.meta.url), 'utf8'));
const FX3 = JSON.parse(readFileSync(new URL('./fixtures/highlightly-2026-12-03.json', import.meta.url), 'utf8'));
const PROGRAM = JSON.parse(readFileSync(new URL('../scripts/haandbold-em2026-damer-program.json', import.meta.url), 'utf8'));

const SYNC = { leagueId: 113967, season: 2025, knockoutFraRunde: 15 };
const MIN = 60000;
const KO_DEN_ESP = Date.parse('2026-12-03T18:00:00Z');

/** Én kildekamp i Highlightlys form. */
function kamp({
  id = 174911069, home = 191408, away = 1907024, date = '2026-12-03T18:00:00.000Z',
  desc = 'Finished', cur = '30 - 25', h1 = '15 - 12', h2 = '15 - 13', league = 113967,
} = {}) {
  return {
    id, date, week: '1',
    homeTeam: { id: home, name: 'x' }, awayTeam: { id: away, name: 'y' },
    league: { id: league, name: 'European Championship Women', season: 2025 },
    state: { description: desc, score: { current: cur, firstHalf: h1, secondHalf: h2 } },
  };
}

/** fetch med kvote-mærket, der svarer med en liste og logger URL'erne. */
function vagtFetch(data, { status = 200, pagination } = {}) {
  const kald = [];
  const fn = async (url, opt) => {
    kald.push({ url, opt });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => (data === undefined ? {} : {
        data, pagination: pagination || { totalCount: data.length, offset: 0, limit: 100 }, plan: { tier: 'BASIC' },
      }),
    };
  };
  fn.kvoteVagt = true;
  fn.kald = kald;
  return fn;
}

const doc = (kickoffMs, extra = {}) => ({ kickoff: new Date(kickoffMs), ...extra });

let gemtNoegle;
beforeEach(() => { gemtNoegle = process.env.HIGHLIGHTLY_API_KEY; process.env.HIGHLIGHTLY_API_KEY = 'test-noegle'; });
afterEach(() => {
  if (gemtNoegle === undefined) delete process.env.HIGHLIGHTLY_API_KEY;
  else process.env.HIGHLIGHTLY_API_KEY = gemtNoegle;
});

describe('holdtabellen — kobling på ID, aldrig navn', () => {
  it('dækker PRÆCIS de 24 hold i spillets holdliste, hvert én gang', () => {
    const koder = Object.values(HIGHLIGHTLY_HOLD_HEM2026);
    expect(koder.length).toBe(24);
    expect(new Set(koder).size).toBe(24);
    expect([...koder].sort()).toEqual(HAANDBOLD_EM2026_DAMER_HOLD.map((h) => h.hbKode).sort());
  });

  it('hver kamp i kildens ægte svar opløses til programmets kamp med IDENTISK kickoff', () => {
    const docs = new Map(PROGRAM.fixtures.map((f) => [f.id, { kickoff: f.kickoff }]));
    const kampe = [...FX4.data, ...FX5.data];
    expect(kampe.length).toBe(12);
    for (const m of kampe) {
      const h = HIGHLIGHTLY_HOLD_HEM2026[m.homeTeam.id];
      const a = HIGHLIGHTLY_HOLD_HEM2026[m.awayTeam.id];
      expect(h && a, `${m.homeTeam.name} – ${m.awayTeam.name}`).toBeTruthy();
      const key = `${h.toLowerCase()}-${a.toLowerCase()}@${new Date(m.date).toISOString()}`;
      const id = highlightly.resolveDocs([key], docs.keys(), docs).get(key);
      expect(id, key).toBeTruthy();
      expect(Date.parse(docs.get(id).kickoff), key).toBe(Date.parse(m.date));
    }
  });

  it('Montenegro hedder «RK Montenegro Women» hos kilden — og kobles alligevel (på ID)', () => {
    const mne = FX5.data.find((m) => m.homeTeam.id === 1911279);
    expect(mne.homeTeam.name).toBe('RK Montenegro Women');
    expect(HIGHLIGHTLY_HOLD_HEM2026[1911279]).toBe('MNE');
  });
});

describe('facitAfKamp — stillingen efter 60 min, og slut ved forlængelse/straffe', () => {
  it('parseScore læser «24 - 25» og afviser alt andet', () => {
    expect(parseScore('24 - 25')).toEqual({ h: 24, a: 25 });
    expect(parseScore('24-25')).toEqual({ h: 24, a: 25 });
    expect(parseScore(null)).toBeNull();
    expect(parseScore('24 - x')).toBeNull();
    expect(parseScore('24 - 25 - 1')).toBeNull();
  });

  it('Finished: facit = summen af halvlegene, intet slut', () => {
    expect(facitAfKamp(kamp())).toEqual({ home: 30, away: 25, slut: null });
  });

  it('KNOCKOUT: Finished, men halvlegene summer ikke til current: intet facit (kan være spillet ud over 60 min)', () => {
    expect(facitAfKamp(kamp({ cur: '33 - 31', h1: '14 - 14', h2: '14 - 14' }), { knockout: true })).toBeNull();
  });

  it('FØR KNOCKOUT: Finished giver current — også når halvlegene halter, og også uden halvlegs-tal', () => {
    expect(facitAfKamp(kamp({ cur: '33 - 31', h1: '14 - 14', h2: '14 - 14' }))).toEqual({ home: 33, away: 31, slut: null });
    expect(facitAfKamp(kamp({ cur: '24 - 22', h1: null, h2: null }))).toEqual({ home: 24, away: 22, slut: null });
    // Standardværdien er «ikke knockout» — men kun «Finished» slipper for halvlegene.
    expect(facitAfKamp(kamp({ desc: 'Second half', cur: '20 - 18' }))).toBeNull();
  });

  // ÆGTE DATA 3/12 2026 (fixtures/highlightly-2026-12-03.json). Ejeren har
  // bekræftet slutresultaterne og pausestillingerne: TUR-GRE 24-22 (12-10),
  // SLO-ISL 33-29 (14-18). Kildens 2. halvleg halter (12-11 og 18-11), så den
  // gamle regel (halvlegene SKAL summe til current) gav INTET facit for begge.
  it('ÆGTE DATA 3/12: gruppekampene får det bekræftede slutresultat, selv om kildens 2. halvleg halter', () => {
    const fx = (id) => FX3.data.find((m) => m.id === id);
    expect(fx(174909367).state.score).toEqual({ current: '24 - 22', firstHalf: '12 - 10', secondHalf: '12 - 11' });
    expect(facitAfKamp(fx(174909367))).toEqual({ home: 24, away: 22, slut: null });
    expect(facitAfKamp(fx(174910218))).toEqual({ home: 33, away: 29, slut: null });
    // Som knockoutkamp ville samme data stadig blive afvist (fail-closed).
    expect(facitAfKamp(fx(174909367), { knockout: true })).toBeNull();
    // Kampen i gang (1. halvleg) og den ikke-startede: intet.
    expect(FX3.data.filter((m) => facitAfKamp(m) == null).map((m) => m.state.description).sort())
      .toEqual(['First half', 'Not started']);
  });

  it('ÆGTE DATA: finalen 2024 (Finished after extra time) giver 27-27 efter 60 og 33-31 e.f.', () => {
    const finale = FX_EF.data.find((m) => m.id === 133782239);
    expect(finale.state.description).toBe('Finished after extra time');
    expect(facitAfKamp(finale)).toEqual({ home: 27, away: 27, slut: { home: 33, away: 31, afgjort: 'forlaenget' } });
    // Bronzekampen samme dag, afgjort i ordinær tid: halvlegene summer til current.
    expect(facitAfKamp(FX_EF.data.find((m) => m.id === 133781388))).toEqual({ home: 34, away: 31, slut: null });
  });

  it('Finished after extra time: efter 60 = halvlegene, slut = current, afgjort forlaenget', () => {
    expect(facitAfKamp(kamp({ desc: 'Finished after extra time', cur: '35 - 34', h1: '14 - 15', h2: '16 - 15' })))
      .toEqual({ home: 30, away: 30, slut: { home: 35, away: 34, afgjort: 'forlaenget' } });
  });

  it('Finished after penalties: slut = current INKL. straffekast, afgjort straffe', () => {
    expect(facitAfKamp(kamp({ desc: 'Finished after penalties', cur: '33 - 31', h1: '14 - 14', h2: '14 - 14' })))
      .toEqual({ home: 28, away: 28, slut: { home: 33, away: 31, afgjort: 'straffe' } });
  });

  it('ingen facit for kampe i gang, tildelte, aflyste — og uden halvlegs-tal', () => {
    for (const desc of ['Not started', 'Second half', 'Extra time', 'Penalties', 'Awarded', 'Cancelled', 'Unknown']) {
      expect(facitAfKamp(kamp({ desc })), desc).toBeNull();
    }
    // Uden halvlegs-tal: kun knockout afvises (den skal kunne se 60-min-
    // stillingen); før knockout er current nok (vendt bevidst 3/12 2026).
    expect(facitAfKamp(kamp({ h1: null }), { knockout: true })).toBeNull();
    expect(facitAfKamp(kamp({ h2: null }), { knockout: true })).toBeNull();
    expect(facitAfKamp(kamp({ h1: null }))).toEqual({ home: 30, away: 25, slut: null });
    expect(facitAfKamp(kamp({ cur: null }))).toBeNull();
    expect(facitAfKamp(kamp({ desc: 'Finished after extra time', h1: null }))).toBeNull();
  });
});

describe('hentFaerdige — kun de datoer, hvor et facit kan være kommet', () => {
  it('nægter at kalde uden kvote-vagten (fail-closed)', async () => {
    const f = vagtFetch([kamp()]);
    delete f.kvoteVagt;
    const kampe = [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP) }];
    await expect(highlightly.hentFaerdige(SYNC, f, kampe, KO_DEN_ESP + 120 * MIN)).rejects.toThrow(/kvote-vagt/);
    expect(f.kald).toHaveLength(0);
  });

  it('nægter at kalde uden API-nøgle — og nøglen står i headeren, ikke i URL\'en', async () => {
    const kampe = [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP) }];
    delete process.env.HIGHLIGHTLY_API_KEY;
    const f = vagtFetch([kamp()]);
    await expect(highlightly.hentFaerdige(SYNC, f, kampe, KO_DEN_ESP + 120 * MIN)).rejects.toThrow(/HIGHLIGHTLY_API_KEY mangler/);
    expect(f.kald).toHaveLength(0);
    process.env.HIGHLIGHTLY_API_KEY = 'hemmelig-123';
    await highlightly.hentFaerdige(SYNC, f, kampe, KO_DEN_ESP + 120 * MIN);
    expect(f.kald[0].opt.headers['x-rapidapi-key']).toBe('hemmelig-123');
    // Nøglen må aldrig følge et redirect til en fremmed vært.
    expect(f.kald[0].opt.redirect).toBe('error');
    expect(f.kald[0].url).not.toContain('hemmelig');
    expect(f.kald[0].url).toBe(dagUrl(113967, '2026-12-03'));
  });

  it('ingen kald før 85 min efter kickoff, ét kald fra 85 min — og intet for kampe med facit eller > 3 døgn', () => {
    const k = (ms, extra) => [{ id: 'x', data: doc(ms, extra) }];
    const datoer = (kampe, nu) => facitDatoer(kampe, nu).map((d) => d.dato);
    expect(FOERSTE_KALD_MIN).toBe(85);
    expect(datoer(k(KO_DEN_ESP), KO_DEN_ESP + 84 * MIN)).toEqual([]);
    expect(datoer(k(KO_DEN_ESP), KO_DEN_ESP + 85 * MIN)).toEqual(['2026-12-03']);
    expect(datoer(k(KO_DEN_ESP, { result: '1' }), KO_DEN_ESP + 120 * MIN)).toEqual([]);
    expect(datoer(k(KO_DEN_ESP), KO_DEN_ESP + 3 * 86400000 + MIN)).toEqual([]);
    expect(datoer(k(KO_DEN_ESP), KO_DEN_ESP + 3 * 86400000 - MIN)).toEqual(['2026-12-03']);
    // Dansk dato: en kamp kl. 23.30 UTC den 3. er den 4. i København.
    expect(datoer(k(Date.parse('2026-12-03T23:30:00Z')), Date.parse('2026-12-04T03:00:00Z'))).toEqual(['2026-12-04']);
  });

  it('BACKOFF: cachens levetid følger den YNGSTE ventende kamp på datoen', () => {
    // 151-300 min: 55 min (før: 3 t). Under én time, så hvert times-sweep ser
    // et nyt svar — ellers gav en kilde, der melder færdig efter 150 min,
    // først facit næste nat (QC på koden).
    expect([datoTtlMs(85), datoTtlMs(110), datoTtlMs(111), datoTtlMs(150), datoTtlMs(151), datoTtlMs(300), datoTtlMs(301)])
      .toEqual([5 * MIN, 5 * MIN, 15 * MIN, 15 * MIN, 55 * MIN, 55 * MIN, 180 * MIN]);
    const kampe = [
      { id: 'gammel', data: doc(KO_DEN_ESP - 5 * 3600000) }, // samme dato, 5 t ældre
      { id: 'ny', data: doc(KO_DEN_ESP) },
    ];
    expect(facitDatoer(kampe, KO_DEN_ESP + 100 * MIN)).toEqual([{ dato: '2026-12-03', ttlMs: 5 * MIN }]);
    expect(facitDatoer(kampe, KO_DEN_ESP + 200 * MIN)).toEqual([{ dato: '2026-12-03', ttlMs: 55 * MIN }]);
    expect(facitDatoer(kampe, KO_DEN_ESP + 400 * MIN)).toEqual([{ dato: '2026-12-03', ttlMs: 180 * MIN }]);
  });

  it('TTL\'en går til vagten som kvoteTtlMs', async () => {
    const f = vagtFetch([kamp()]);
    await highlightly.hentFaerdige(SYNC, f, [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP) }], KO_DEN_ESP + 120 * MIN);
    expect(f.kald[0].opt.kvoteTtlMs).toBe(15 * MIN);
  });

  it('kaster, hvis kampene mangler (et glemt argument må ikke ligne «intet at hente»)', async () => {
    await expect(highlightly.hentFaerdige(SYNC, vagtFetch([]), undefined, KO_DEN_ESP)).rejects.toThrow(/kræver kampene/);
  });

  it('KNOCKOUT-VAGTEN: uafgjort efter 60 uden forlængelse i en knockoutrunde skrives ikke — i en gruppekamp gør den', async () => {
    const uafgjort = kamp({ cur: '27 - 27', h1: '14 - 14', h2: '13 - 13' });
    const nu = KO_DEN_ESP + 120 * MIN;
    const ko = await highlightly.hentFaerdige(SYNC, vagtFetch([uafgjort]), [{ id: 'r15-esp-den', data: doc(KO_DEN_ESP, { round: 15 }) }], nu);
    expect(ko).toEqual([]);
    const gruppe = await highlightly.hentFaerdige(SYNC, vagtFetch([uafgjort]), [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP, { round: 1 }) }], nu);
    expect(gruppe.map((e) => [e.homeGoals, e.awayGoals])).toEqual([[27, 27], [27, 27]]);
    // ...og en knockoutkamp MED slut skrives.
    const ef = kamp({ desc: 'Finished after extra time', cur: '33 - 31', h1: '14 - 14', h2: '13 - 13' });
    expect(await highlightly.hentFaerdige(SYNC, vagtFetch([ef]), [{ id: 'r15-den-esp', data: doc(KO_DEN_ESP, { round: 15 }) }], nu))
      .toHaveLength(2);
  });

  it('udsender kampen fra begge sider — mål og slut byttet i den vendte', async () => {
    const f = vagtFetch([kamp({ desc: 'Finished after extra time', cur: '35 - 34', h1: '14 - 15', h2: '16 - 15' })]);
    const ud = await highlightly.hentFaerdige(SYNC, f, [{ id: 'r15-den-esp', data: doc(KO_DEN_ESP) }], KO_DEN_ESP + 120 * MIN);
    expect(ud).toEqual([
      {
        sourceKey: 'den-esp@2026-12-03T18:00:00.000Z', kildeId: 'highlightly:174911069',
        homeGoals: 30, awayGoals: 30, slut: { home: 35, away: 34, afgjort: 'forlaenget' },
      },
      {
        sourceKey: 'esp-den@2026-12-03T18:00:00.000Z', kildeId: 'highlightly:174911069',
        homeGoals: 30, awayGoals: 30, slut: { home: 34, away: 35, afgjort: 'forlaenget' },
      },
    ]);
  });

  it('springer fremmede ligaer og ukoblede hold over', async () => {
    const f = vagtFetch([kamp({ league: 999 }), kamp({ home: 42 })]);
    expect(await highlightly.hentFaerdige(SYNC, f, [{ id: 'x', data: doc(KO_DEN_ESP) }], KO_DEN_ESP + 2 * 3600000)).toEqual([]);
  });

  it('kaster på HTTP-fejl, et svar uden liste og en afkortet side', async () => {
    const kampe = [{ id: 'x', data: doc(KO_DEN_ESP) }];
    const nu = KO_DEN_ESP + 2 * 3600000;
    await expect(highlightly.hentFaerdige(SYNC, vagtFetch([], { status: 500 }), kampe, nu)).rejects.toThrow(/HTTP 500/);
    await expect(highlightly.hentFaerdige(SYNC, vagtFetch(undefined), kampe, nu)).rejects.toThrow(/uden data-liste/);
    await expect(highlightly.hentFaerdige(SYNC, vagtFetch([kamp()], { pagination: { totalCount: 120 } }), kampe, nu))
      .rejects.toThrow(/paginering/);
  });
});

describe('resolveDocs — par + nærmeste kickoff, retningsbundet', () => {
  const ids = ['r1-den-esp', 'r15-den-esp', 'r3-esp-gre'];
  const docs = new Map([
    ['r1-den-esp', doc(KO_DEN_ESP)],
    ['r15-den-esp', doc(Date.parse('2026-12-18T17:00:00Z'))],
    ['r3-esp-gre', doc(Date.parse('2026-12-05T15:30:00Z'))],
  ]);

  it('vælger kampen med nærmeste kickoff blandt samme par', () => {
    const m = highlightly.resolveDocs(['den-esp@2026-12-18T19:30:00.000Z', 'den-esp@2026-12-03T18:00:00.000Z'], ids, docs);
    expect(m.get('den-esp@2026-12-18T19:30:00.000Z')).toBe('r15-den-esp');
    expect(m.get('den-esp@2026-12-03T18:00:00.000Z')).toBe('r1-den-esp');
  });

  it('mere end 36 timer fra dokumentets kickoff: ikke samme kamp', () => {
    expect(highlightly.resolveDocs(['den-esp@2026-12-10T18:00:00.000Z'], ids, docs).size).toBe(0);
    expect(highlightly.resolveDocs(['esp-gre@2026-12-06T23:00:00.000Z'], ids, docs).size).toBe(1);
    expect(highlightly.resolveDocs(['esp-gre@2026-12-07T04:00:00.000Z'], ids, docs).size).toBe(0);
  });

  it('er RETNINGSBUNDET: den vendte kamp har sin egen nøgle', () => {
    expect(highlightly.resolveDocs(['gre-esp@2026-12-05T15:30:00.000Z'], ids, docs).size).toBe(0);
  });

  it('kræver dokumenternes data — og læser docIds ÉN gang (engangs-iterator)', () => {
    expect(() => highlightly.resolveDocs(['esp-gre@x'], ids)).toThrow(/kræver dokumenternes data/);
    const it1 = ids[Symbol.iterator]();
    expect(highlightly.resolveDocs(['esp-gre@2026-12-05T15:30:00.000Z'], it1, docs).get('esp-gre@2026-12-05T15:30:00.000Z'))
      .toBe('r3-esp-gre');
  });
});

// --- Kernen med den ÆGTE provider ------------------------------------------

function fakeDb(matchDocs) {
  const docs = new Map(Object.entries(matchDocs));
  const spil = {};
  const col = {
    async get() { return { docs: [...docs.entries()].map(([id, data]) => ({ id, data: () => data })) }; },
    doc: (id) => ({ __id: id }),
  };
  return {
    _docs: docs,
    _spil: spil,
    collection: () => ({
      doc: () => ({
        collection: () => col,
        async get() { return { exists: true, data: () => spil }; },
        async set(p) { Object.assign(spil, p); },
      }),
    }),
    batch() { return { set() {}, update() {}, async commit() {} }; },
    async runTransaction(fn) {
      const ops = [];
      const ud = await fn({
        async getAll(...refs) { return refs.map((r) => ({ exists: docs.has(r.__id), data: () => docs.get(r.__id) })); },
        set(ref, data) { ops.push({ id: ref.__id, data }); },
      });
      for (const op of ops) docs.set(op.id, { ...docs.get(op.id), ...op.data });
      return ud;
    },
  };
}
const FV = { serverTimestamp: () => '__ts', delete: () => '__del' };
// Dame-EM skiftede 3/12 2026 til EHF (ehf.js); Highlightly-provideren ligger
// tilbage som bibliotek og testes stadig gennem kernen — med sin egen sync.
const EM = { gameId: 'hem2026-damer', provider: 'highlightly', sync: SYNC };
const optsEM = (fetchFn, nowMs) => ({ gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn, nowMs });

describe('kernen + Highlightly — facit, også for en vendt knockoutkamp', () => {
  it('skriver facit på gruppekampen og tæller kilde-kampen ÉN gang', async () => {
    const db = fakeDb({ 'r1-den-esp': { home: 'Danmark', away: 'Spanien', round: 1, kickoff: new Date(KO_DEN_ESP) } });
    const ud = await syncResultsCore(db, FV, optsEM(vagtFetch([kamp()]), KO_DEN_ESP + 2 * 3600000));
    expect(ud).toMatchObject({ checked: 1, updated: 1, rettede: ['r1-den-esp'] });
    expect(db._docs.get('r1-den-esp')).toMatchObject({ result: '1', homeGoals: 30, awayGoals: 25, status: 'finished' });
    expect(db._docs.get('r1-den-esp')).not.toHaveProperty('slut');
  });

  it('en knockoutkamp tastet VENDT (Spanien–Danmark) får mål og slut fra Spaniens side', async () => {
    const ko = Date.parse('2026-12-18T17:00:00Z');
    const db = fakeDb({ 'r15-esp-den': { home: 'Spanien', away: 'Danmark', round: 15, kickoff: new Date(ko) } });
    const f = vagtFetch([kamp({
      date: '2026-12-18T17:00:00.000Z', desc: 'Finished after penalties', cur: '33 - 31', h1: '14 - 14', h2: '14 - 14',
    })]);
    await syncResultsCore(db, FV, optsEM(f, ko + 3 * 3600000));
    expect(db._docs.get('r15-esp-den')).toMatchObject({
      result: 'X', homeGoals: 28, awayGoals: 28, slut: { home: 31, away: 33, afgjort: 'straffe' },
    });
  });

  it('straffekast uden vinder i current (kilden tæller dem ikke med): INTET skrives — hånd-vejen', async () => {
    const ko = Date.parse('2026-12-18T17:00:00Z');
    const db = fakeDb({ 'r15-den-esp': { home: 'Danmark', away: 'Spanien', round: 15, kickoff: new Date(ko) } });
    const f = vagtFetch([kamp({
      date: '2026-12-18T17:00:00.000Z', desc: 'Finished after penalties', cur: '28 - 28', h1: '14 - 14', h2: '14 - 14',
    })]);
    const ud = await syncResultsCore(db, FV, optsEM(f, ko + 3 * 3600000));
    expect(ud.updated).toBe(0);
    expect(db._docs.get('r15-den-esp').result).toBeUndefined();
  });

  it('et tidligt «Finished» afløses af «Finished after extra time» — og slut skrives', async () => {
    const ko = Date.parse('2026-12-18T17:00:00Z');
    const db = fakeDb({
      'r15-den-esp': {
        home: 'Danmark', away: 'Spanien', round: 15, kickoff: new Date(ko), result: 'X', homeGoals: 30, awayGoals: 30, status: 'finished',
      },
    });
    const f = vagtFetch([kamp({
      date: '2026-12-18T17:00:00.000Z', desc: 'Finished after extra time', cur: '35 - 34', h1: '14 - 15', h2: '16 - 15',
    })]);
    // Sweep-vejen: alle kampe, også dem med facit — men facitDatoer springer
    // kampe MED result over, så en rettelse kommer via den manuelle knap,
    // der heller ikke kigger på kampe med facit … derfor kaldes provideren
    // her med kampen som "uden facit" for datoens skyld, og kernen afgør.
    const prov = {
      ...PROVIDERS.highlightly,
      hentFaerdige: (s, fn, _k, nu) => PROVIDERS.highlightly.hentFaerdige(s, fn, [{ id: 'x', data: { kickoff: new Date(ko) } }], nu),
    };
    const ud = await syncResultsCore(db, FV, { ...optsEM(f, ko + 3 * 3600000), provider: prov });
    expect(ud.updated).toBe(1);
    expect(db._docs.get('r15-den-esp').slut).toEqual({ home: 35, away: 34, afgjort: 'forlaenget' });
  });

  it('live og tabel: ingen metode, intet kald, intet skrevet', async () => {
    const f = vagtFetch([kamp()]);
    const db = fakeDb({ 'r1-den-esp': { kickoff: new Date(KO_DEN_ESP), live: null } });
    expect(await syncLiveCore(db, FV, { ...optsEM(f, KO_DEN_ESP + 30 * MIN), only: [{ id: 'r1-den-esp', data: {} }] }))
      .toMatchObject({ skrevet: 0, sluttet: 0, pulsSkrevet: false, understoettet: false });
    expect(await syncStandingsCore(db, FV, optsEM(f))).toEqual({ rows: 0, changed: false, understoettet: false });
    expect(f.kald).toHaveLength(0);
    expect(db._spil).toEqual({});
  });
});

// --- Test Manager: huller fundet ved mutationstest ---------------------------

describe('MUTATIONSHULLER — facitAfKamp, knockout-vagt, URL og grænser', () => {
  it('Finished: afvises, når KUN hjemmemålene eller KUN udemålene afviger fra current', () => {
    // halvlegene = 30-25; current 31-25 (kun hjemme) og 30-26 (kun ude).
    // Gælder KUN knockout — før knockout er current facit (ægte data 3/12).
    expect(facitAfKamp(kamp({ cur: '31 - 25' }), { knockout: true })).toBeNull();
    expect(facitAfKamp(kamp({ cur: '30 - 26' }), { knockout: true })).toBeNull();
  });

  it('dagUrl: ligaen, datoen OG den danske tidszone (ellers flytter en sen kamp til forkert dato)', () => {
    expect(dagUrl(113967, '2026-12-03')).toBe(
      'https://handball.highlightly.net/matches?leagueId=113967&date=2026-12-03&timezone=Europe%2FCopenhagen',
    );
  });

  it('facitDatoer: præcis 3 døgn gammel spørges stadig, 3 døgn + 1 min ikke (grænsen er inklusiv)', () => {
    const k = [{ id: 'x', data: doc(KO_DEN_ESP) }];
    expect(facitDatoer(k, KO_DEN_ESP + 3 * 86400000).map((d) => d.dato)).toEqual(['2026-12-03']);
    expect(facitDatoer(k, KO_DEN_ESP + 3 * 86400000 + MIN)).toEqual([]);
  });

  it('facitDatoer: result «» (tom streng) og null tæller begge som UDEN facit — et rigtigt facit gør ikke', () => {
    const datoer = (result) => facitDatoer([{ id: 'x', data: doc(KO_DEN_ESP, { result }) }], KO_DEN_ESP + 120 * MIN);
    expect(datoer('')).toHaveLength(1);
    expect(datoer(null)).toHaveLength(1);
    expect(datoer('X')).toEqual([]);
  });

  it('resolveDocs: PRÆCIS 36 t fra dokumentets kickoff regnes stadig for samme kamp', () => {
    const d = new Map([['r3-esp-gre', doc(Date.parse('2026-12-05T15:30:00Z'))]]);
    const k = 'esp-gre@2026-12-07T03:30:00.000Z'; // + 36 t præcis
    expect(highlightly.resolveDocs([k], d.keys(), d).get(k)).toBe('r3-esp-gre');
  });

  it('KNOCKOUT: en kamp afgjort INDEN 60 min (ikke uafgjort) skrives — vagten rammer kun uafgjort uden slut', async () => {
    const nu = KO_DEN_ESP + 120 * MIN;
    const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([kamp()]), [{ id: 'r15-den-esp', data: doc(KO_DEN_ESP, { round: 15 }) }], nu);
    expect(ud.map((e) => [e.homeGoals, e.awayGoals])).toEqual([[30, 25], [25, 30]]);
  });

  it('KNOCKOUT: vagten virker for dokument-id\'et i BEGGE retninger (den-esp og esp-den)', async () => {
    const uafgjort = kamp({ cur: '27 - 27', h1: '14 - 14', h2: '13 - 13' });
    const nu = KO_DEN_ESP + 120 * MIN;
    for (const id of ['r15-den-esp', 'r15-esp-den']) {
      const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([uafgjort]), [{ id, data: doc(KO_DEN_ESP, { round: 15 }) }], nu);
      expect(ud, id).toEqual([]);
    }
  });

  it('KNOCKOUT: en GRUPPEKAMP-uafgjort skrives, selv om samme par har en knockoutkamp 2 uger senere', async () => {
    const uafgjort = kamp({ cur: '27 - 27', h1: '14 - 14', h2: '13 - 13' });
    const kampe = [
      { id: 'r1-den-esp', data: doc(KO_DEN_ESP, { round: 1 }) },
      { id: 'r15-den-esp', data: doc(Date.parse('2026-12-18T17:00:00Z'), { round: 15 }) },
    ];
    const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([uafgjort]), kampe, KO_DEN_ESP + 120 * MIN);
    expect(ud.map((e) => [e.homeGoals, e.awayGoals])).toEqual([[27, 27], [27, 27]]);
  });

  it('den vendte udsendelse har MÅLENE byttet (ikke kun slut) — også uden slut og uden uafgjort', async () => {
    const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([kamp()]), [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP, { round: 1 }) }], KO_DEN_ESP + 120 * MIN);
    expect(ud.map((e) => [e.sourceKey.split('@')[0], e.homeGoals, e.awayGoals, e.slut])).toEqual([
      ['den-esp', 30, 25, null],
      ['esp-den', 25, 30, null],
    ]);
  });

  it('en kamp med ulæselig dato springes over — hele kørslen kaster ikke', async () => {
    const f = vagtFetch([kamp({ date: 'ikke-en-dato' }), kamp({ id: 2, date: '2026-12-03T18:00:00.000Z' })]);
    const ud = await highlightly.hentFaerdige(SYNC, f, [{ id: 'r1-den-esp', data: doc(KO_DEN_ESP, { round: 1 }) }], KO_DEN_ESP + 120 * MIN);
    expect(ud.map((e) => e.kildeId)).toEqual(['highlightly:2', 'highlightly:2']);
  });
});

describe('MUTATIONSHULLER — kernen og slut-feltet (superligaSync via Highlightly)', () => {
  const ko = Date.parse('2026-12-18T17:00:00Z');
  const DATO = '2026-12-18T17:00:00.000Z';
  // Provideren får kampen som «uden facit», så datoen spørges (jf. testen ovenfor).
  const prov = {
    ...PROVIDERS.highlightly,
    hentFaerdige: (s, fn, _k, nu) => PROVIDERS.highlightly.hentFaerdige(s, fn, [{ id: 'x', data: { kickoff: new Date(ko) } }], nu),
  };
  const kor = async (docData, kildeKamp) => {
    const db = fakeDb({ 'r15-den-esp': { home: 'Danmark', away: 'Spanien', round: 15, kickoff: new Date(ko), ...docData } });
    const ud = await syncResultsCore(db, FV, { ...optsEM(vagtFetch([kildeKamp]), ko + 3 * 3600000), provider: prov });
    return { db, ud };
  };
  const GAMMEL = { result: 'X', homeGoals: 30, awayGoals: 30, status: 'finished' };
  const ef = (cur, desc = 'Finished after extra time') => kamp({ date: DATO, desc, cur, h1: '15 - 15', h2: '15 - 15' });

  it('kilden står ikke længere ved et slut: det GAMLE slut slettes (FieldValue.delete), ikke efterladt ved siden af facit', async () => {
    const { db, ud } = await kor(
      { ...GAMMEL, slut: { home: 35, away: 34, afgjort: 'forlaenget' }, round: 1 },
      kamp({ date: DATO, desc: 'Finished', cur: '30 - 30', h1: '15 - 15', h2: '15 - 15' }),
    );
    expect(ud.updated).toBe(1);
    expect(db._docs.get('r15-den-esp').slut).toBe('__del');
  });

  it('et NYT slut afløser det gamle — og overskrives IKKE af en sletning', async () => {
    const { db, ud } = await kor({ ...GAMMEL, slut: { home: 35, away: 34, afgjort: 'forlaenget' } }, ef('36 - 35', 'Finished after penalties'));
    expect(ud.updated).toBe(1);
    expect(db._docs.get('r15-den-esp').slut).toEqual({ home: 36, away: 35, afgjort: 'straffe' });
  });

  it.each([
    ['kun afgjort er ændret', '35 - 34', 'Finished after penalties', { home: 35, away: 34, afgjort: 'straffe' }],
    ['kun udemål er ændret', '35 - 33', 'Finished after extra time', { home: 35, away: 33, afgjort: 'forlaenget' }],
    ['kun hjemmemål er ændret', '36 - 34', 'Finished after extra time', { home: 36, away: 34, afgjort: 'forlaenget' }],
  ])('skip-vagten ser forskel på slut: %s → rettes', async (_n, cur, desc, forventet) => {
    const { db, ud } = await kor({ ...GAMMEL, slut: { home: 35, away: 34, afgjort: 'forlaenget' } }, ef(cur, desc));
    expect(ud.updated).toBe(1);
    expect(db._docs.get('r15-den-esp').slut).toEqual(forventet);
  });

  it('uændret facit OG uændret slut: springes over (intet skrevet)', async () => {
    const { ud } = await kor({ ...GAMMEL, slut: { home: 35, away: 34, afgjort: 'forlaenget' } }, ef('35 - 34'));
    expect(ud.updated).toBe(0);
  });

  it('facit i hånden uden slut, kilden siger forlænget med slut: meldes som UENIG (stillingen er ens, sluttet ikke)', async () => {
    const { db, ud } = await kor({ ...GAMMEL, resultatKilde: 'manuel' }, ef('35 - 34'));
    expect(ud.updated).toBe(0);
    expect(ud.manuelle).toEqual(['r15-den-esp']);
    expect(ud.manuelleUenige).toHaveLength(1);
    expect(db._docs.get('r15-den-esp').slut).toBeUndefined();
  });
});

// Gruppekampen i hentFaerdige: kildens haltende 2. halvleg må ikke koste
// facit (ægte data 3/12) — og samme data som knockoutkamp skrives IKKE.
describe('hentFaerdige med haltende halvlegs-tal (ægte data 3/12 2026)', () => {
  const TUR_GRE_MS = Date.parse('2026-12-03T15:30:00Z');
  const nu = TUR_GRE_MS + 3 * 3600000;
  const halter = kamp({ id: 174909367, home: 1909577, away: 1894259, date: '2026-12-03T15:30:00.000Z', cur: '24 - 22', h1: '12 - 10', h2: '12 - 11' });

  it('gruppekamp: facit 24-22 i begge retninger', async () => {
    const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([halter]), [{ id: 'r1-tur-gre', data: doc(TUR_GRE_MS, { round: 1 }) }], nu);
    expect(ud.map((e) => [e.sourceKey.split('@')[0], e.homeGoals, e.awayGoals, e.slut])).toEqual([
      ['tur-gre', 24, 22, null], ['gre-tur', 22, 24, null],
    ]);
  });

  it('knockoutkamp med samme data: intet facit (halvlegene summer ikke til current)', async () => {
    const ud = await highlightly.hentFaerdige(SYNC, vagtFetch([halter]), [{ id: 'r15-tur-gre', data: doc(TUR_GRE_MS, { round: 15 }) }], nu);
    expect(ud).toEqual([]);
  });
});

// Uden knockoutFraRunde ved provideren ikke, om en kamp er knockout — så
// gælder den STRENGE regel (fail-closed), ikke gruppekampenes current-regel.
describe('erKnockout uden knockoutFraRunde: fail-closed', () => {
  const MS = Date.parse('2026-12-03T15:30:00Z');
  const kampe = [{ id: 'r1-tur-gre', data: doc(MS, { round: 1 }) }];
  it('manglende, tomt eller ulæseligt felt regnes for knockout; et tal afgør som før', () => {
    for (const sync of [{}, { knockoutFraRunde: null }, { knockoutFraRunde: '' }, { knockoutFraRunde: 'x' }, null]) {
      expect(erKnockout(sync, kampe, 'tur', 'gre', MS), JSON.stringify(sync)).toBe(true);
    }
    expect(erKnockout({ knockoutFraRunde: 15 }, kampe, 'tur', 'gre', MS)).toBe(false);
    expect(erKnockout({ knockoutFraRunde: 1 }, kampe, 'tur', 'gre', MS)).toBe(true);
  });

  it('hentFaerdige uden feltet: haltende halvlege giver INTET facit (som knockout)', async () => {
    const halter = kamp({ id: 174909367, home: 1909577, away: 1894259, date: '2026-12-03T15:30:00.000Z', cur: '24 - 22', h1: '12 - 10', h2: '12 - 11' });
    const { knockoutFraRunde, ...udenFelt } = SYNC;
    expect(knockoutFraRunde).toBe(15);
    expect(await highlightly.hentFaerdige(udenFelt, vagtFetch([halter]), kampe, MS + 3 * 3600000)).toEqual([]);
  });
});
