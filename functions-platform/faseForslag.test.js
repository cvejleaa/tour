// ---------------------------------------------------------------------------
// «📋 Hent fra EHF» (faseForslag.js + ehf.hentFaseKampe + ehfKampe.js
// EHF_FASE_KATALOG). Kernen SKRIVER INTET — den udfylder kun rækker, der
// derefter går gennem tør-kørslen (planFaseKampe) som håndtastede.
//
// Fixtures er ÆGTE tickersvar fra 10/12 2026 (beskåret): 037 hovedrunde
// (DEN–ROU), 061 semifinale (hold «MR 1. I»/«MR 2. II» uden landekode, tid
// 00:00Z), 063 kampen om 5. pladsen, 064 bronze og 065 finale (tider, intet
// hold). Hovedrundens 24 par og tider nedenfor er aflæst samme morgen.
// ---------------------------------------------------------------------------
import {
  describe, it, expect, beforeEach, afterAll, vi,
} from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { GAMES } from '../scripts/games.mjs';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../src/data/haandboldEm2026DamerHold.js';

const require = createRequire(import.meta.url);
const { foreslaaFaseKampe, hentFaseForslagCore, kodeOpslag } = require('./faseForslag');
const {
  ehf, laesTicker, _nulstil, _cacheStoerrelse, TICKER_URL, SAMTIDIGE,
} = require('./ehf');
const { EHF_KAMPE_HEM2026, EHF_FASE_KATALOG, faseKatalog } = require('./ehfKampe');
const { PROVIDERS, SYNCED_GAMES } = require('./syncProviders');
const { kbhTilMs, planFaseKampe } = require('./faseKampe');
const { faseFor, placeringerIRunde } = require('./faser');

const fx = (navn) => JSON.parse(readFileSync(new URL(`./fixtures/${navn}.json`, import.meta.url)));
const MR037 = fx('ehf-037-hovedrunde');
const SF061 = fx('ehf-061-semifinale');
const PM063 = fx('ehf-063-femteplads');
const PM064 = fx('ehf-064-bronze');
const F065 = fx('ehf-065-finale');
const UKR_FRA = fx('ehf-ukr-fra-planlagt');

const ID = (n) => `202612010101${String(n).padStart(3, '0')}`;
const TOM = (id) => ({ events: [], livescores: [], IsIball: false, matchId: id });

/** Det rigtige spil med holdlisten, som seedet skrev den. */
function spil(over = {}) {
  const g = GAMES.find((x) => x.id === 'hem2026-damer');
  return { ...g, id: 'hem2026-damer', teams: HAANDBOLD_EM2026_DAMER_HOLD.map((t) => ({ ...t })), ...over };
}
const HOLD = Object.fromEntries(HAANDBOLD_EM2026_DAMER_HOLD.map((t) => [t.hbKode, t.name]));

// Hovedrundens 24 kampe hos EHF 10/12 2026 (id 037-060): [hjem, ude, kickoff UTC].
const HOVEDRUNDE = [
  ['DEN', 'ROU', '2026-12-10T16:30:00Z'], ['HUN', 'ESP', '2026-12-10T14:00:00Z'], ['MNE', 'NOR', '2026-12-10T19:00:00Z'],
  ['DEN', 'NOR', '2026-12-12T19:00:00Z'], ['MNE', 'ESP', '2026-12-12T14:00:00Z'], ['HUN', 'ROU', '2026-12-12T16:30:00Z'],
  ['MNE', 'ROU', '2026-12-14T14:00:00Z'], ['HUN', 'DEN', '2026-12-14T19:00:00Z'], ['NOR', 'ESP', '2026-12-14T16:30:00Z'],
  ['MNE', 'DEN', '2026-12-15T16:30:00Z'], ['HUN', 'NOR', '2026-12-15T19:00:00Z'], ['ROU', 'ESP', '2026-12-15T14:00:00Z'],
  ['GER', 'POL', '2026-12-11T17:00:00Z'], ['CRO', 'SWE', '2026-12-11T14:30:00Z'], ['NED', 'FRA', '2026-12-11T19:30:00Z'],
  ['GER', 'FRA', '2026-12-13T17:00:00Z'], ['NED', 'SWE', '2026-12-13T19:30:00Z'], ['CRO', 'POL', '2026-12-13T14:30:00Z'],
  ['NED', 'POL', '2026-12-15T14:30:00Z'], ['CRO', 'GER', '2026-12-15T19:30:00Z'], ['FRA', 'SWE', '2026-12-15T17:00:00Z'],
  ['NED', 'GER', '2026-12-16T17:00:00Z'], ['CRO', 'FRA', '2026-12-16T14:30:00Z'], ['POL', 'SWE', '2026-12-16T19:30:00Z'],
];
/** Runde for en hovedrundekamp: dag 8 = 10/12. */
const mrRunde = (iso) => 8 + Math.round((Date.parse(iso.slice(0, 10)) - Date.parse('2026-12-10')) / 864e5);

/** Hovedrunden som oprettede kampe (med facit: hjemmeholdet vandt). */
function hovedrundeKampe() {
  return HOVEDRUNDE.map(([h, a, iso]) => ({
    id: `r${mrRunde(iso)}-${h.toLowerCase()}-${a.toLowerCase()}`,
    round: mrRunde(iso), home: HOLD[h], away: HOLD[a], kickoff: Date.parse(iso),
    result: '1', homeGoals: 30, awayGoals: 25,
  }));
}

/** Et tickersvar fra en fixture med andre hold/tid. */
function svar(base, { h, a, utc } = {}) {
  const d = JSON.parse(JSON.stringify(base));
  if (h !== undefined) d.lineup.homeTeam.team.nationAbbreviation = h;
  if (a !== undefined) d.lineup.guestTeam.team.nationAbbreviation = a;
  if (utc !== undefined) d.lineup.venue.date.utc = utc;
  return d;
}

/** fetch, der svarer pr. matchID; tæller og husker kaldene. */
function tickerFetch(tabel) {
  return vi.fn(async (url, opt) => {
    expect(url).toBe(TICKER_URL);
    const id = /matchID=(\d+)/.exec(opt.body)[1];
    const v = typeof tabel === 'function' ? tabel(id) : tabel[id];
    if (v instanceof Error) throw v;
    if (v === 500) return { ok: false, status: 500, text: async () => '' };
    const d = v === undefined ? TOM(id) : v;
    return { ok: true, status: 200, text: async () => JSON.stringify(d) };
  });
}
const kaldteIds = (f) => f.mock.calls.map(([, opt]) => /matchID=(\d+)/.exec(opt.body)[1]).sort();

/** db-attrap: læser spillet og kampene — HVER skrive-metode kaster (T14). */
function attrapDb(game, matches) {
  const skriv = () => { throw new Error('faseForslag må ALDRIG skrive'); };
  const kampRef = { set: skriv, update: skriv, create: skriv, delete: skriv };
  const kampe = {
    get: async () => ({ docs: matches.map(({ id, ...d }) => ({ id, data: () => d })) }),
    doc: () => kampRef, add: skriv,
  };
  const gameRef = {
    get: async () => ({ exists: true, data: () => ({ ...game }) }),
    collection: () => kampe, set: skriv, update: skriv, create: skriv, delete: skriv,
  };
  return { collection: () => ({ doc: () => gameRef, add: skriv }), batch: skriv, runTransaction: skriv, bulkWriter: skriv };
}

// 16/12 kl. 23 dansk: hovedrunden er spillet, semifinalerne (18/12) og finaledagen (20/12) ligger foran.
const NU = Date.parse('2026-12-16T22:00:00Z');
const SEMI = (o) => svar(SF061, o);

beforeEach(() => { _nulstil(); vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('kataloget (ehfKampe.js EHF_FASE_KATALOG) ⇄ kalenderen og fixturerne', () => {
  const kat = EHF_FASE_KATALOG['hem2026-damer'];
  const g = spil();
  it('T13: almindelige id\'er pr. fase = fasens antalKampe i games.mjs (24/2/2), og navnene findes i kalenderen', () => {
    const tal = {};
    for (const [fase, , placering] of Object.values(kat.kampe)) if (placering == null) tal[fase] = (tal[fase] || 0) + 1;
    expect(tal).toEqual({ Hovedrunde: 24, Semifinaler: 2, Finaledag: 2 });
    for (const [navn, n] of Object.entries(tal)) {
      const f = g.faser.find((x) => x.navn === navn);
      expect(f, navn).toBeTruthy();
      expect(f.antalKampe).toBe(n);
    }
  });
  // VENDT BEVIDST (kampen om 5. pladsen, ejeren 3/12 2026): før stod 063 i
  // INGEN fase og kun i `udeladt`. Nu hentes den MED mærket — og mærket skal
  // ramme en plads, spillet har (games.mjs placeringskampe), ellers afviser
  // serveren forslaget (V13 i).
  it('T13: ingen overlap med den indledende runde, ét præfiks — og 063 er kampen om 5. pladsen MED mærket', () => {
    for (const id of Object.keys(kat.kampe)) {
      expect(EHF_KAMPE_HEM2026[id], id).toBeUndefined();
      expect(id).toMatch(/^202612010101\d{3}$/);
    }
    expect(kat.kampe[ID(63)]).toEqual(['Semifinaler', 'Placement Match 5/6', 5]);
    expect(kat.udeladt).toEqual({});
    expect(Object.keys(kat.kampe).sort()).toEqual([...Array.from({ length: 24 }, (_, i) => ID(37 + i)), ID(61), ID(62), ID(63), ID(64), ID(65)].sort());
    // Hver mærket post rammer en plads i sin fases runde — og kun 063 er mærket.
    const maerkede = Object.entries(kat.kampe).filter(([, [, , p]]) => p != null);
    expect(maerkede.map(([id]) => id)).toEqual([ID(63)]);
    for (const [id, [fase, , p]] of maerkede) {
      expect(placeringerIRunde(g, g.faser.find((f) => f.navn === fase).fra), id).toContain(p);
    }
  });
  it('det pinnede fasenavn er PRÆCIS tickerens for de gemte svar — og 063 er en anden fase', () => {
    expect(laesTicker(MR037).faseNavn).toBe(kat.kampe[ID(37)][1]);
    expect(laesTicker(SF061).faseNavn).toBe(kat.kampe[ID(61)][1]);
    expect(laesTicker(PM064).faseNavn).toBe(kat.kampe[ID(64)][1]);
    expect(laesTicker(F065).faseNavn).toBe(kat.kampe[ID(65)][1]);
    expect(laesTicker(PM063).faseNavn).toBe(kat.kampe[ID(63)][1]);
    expect(laesTicker(PM063).faseNavn).not.toBe(kat.kampe[ID(61)][1]);
    expect(laesTicker(UKR_FRA).faseNavn).toBe('Preliminary Round');
  });
  it('«ingen hold» hos EHF er en pladsholder UDEN landekode — laesTicker giver h/a null (ikke en ukendt kode)', () => {
    const t = laesTicker(SF061);
    expect(SF061.lineup.homeTeam.team.name).toBe('MR 1. I');
    expect(t.h).toBeNull();
    expect(t.a).toBeNull();
    expect(laesTicker(F065).h).toBeNull();
    expect(laesTicker(MR037).par).toBe('DEN-ROU');
  });
  it('gaten sidder på SPILLET: kun hem2026-damer har et katalog', () => {
    expect(faseKatalog('hem2026-damer')).toBe(kat);
    expect(faseKatalog('hem2028-herrer')).toBeNull();
    expect(faseKatalog('hvm2027')).toBeNull();
    expect(faseKatalog('toString')).toBeNull();
    expect(faseKatalog(undefined)).toBeNull();
    expect(ehf.faseKatalog).toBe(faseKatalog);
  });
});

describe('ehf.hentFaseKampe — kun katalogets id\'er for de ønskede faser', () => {
  // VENDT BEVIDST (kampen om 5. pladsen): før PRÆCIS 4 kald og «aldrig 063».
  it('T10 + T11: med hovedrunden komplet går der PRÆCIS 5 kald (061-065) — og 063 bærer mærket', async () => {
    const f = tickerFetch({ [ID(61)]: SF061, [ID(62)]: SF061, [ID(63)]: PM063, [ID(64)]: PM064, [ID(65)]: F065 });
    const ud = await ehf.hentFaseKampe({}, f, 'hem2026-damer', ['Semifinaler', 'Finaledag'], NU);
    expect(kaldteIds(f)).toEqual([ID(61), ID(62), ID(63), ID(64), ID(65)]);
    expect(ud.kilde).toBe('EHF');
    expect(ud.udeladt).toEqual([]);
    expect(ud.kampe.map((k) => [k.ehfId, k.fase, k.ehfFase, k.placeringskamp])).toEqual([
      [ID(61), 'Semifinaler', 'Semi-finals', undefined], [ID(62), 'Semifinaler', 'Semi-finals', undefined],
      [ID(63), 'Semifinaler', 'Placement Match 5/6', 5],
      [ID(64), 'Finaledag', 'Placement Match 3/4', undefined], [ID(65), 'Finaledag', 'Final', undefined],
    ]);
    // Mærket følger med på ALLE svarformer — også et tomt og et fejlet svar.
    _nulstil();
    const tom = await ehf.hentFaseKampe({}, tickerFetch({ [ID(61)]: SF061 }), 'hem2026-damer', ['Semifinaler'], NU);
    expect(tom.kampe.find((k) => k.ehfId === ID(63))).toEqual({ ehfId: ID(63), fase: 'Semifinaler', ehfFase: 'Placement Match 5/6', placeringskamp: 5, tom: true });
    _nulstil();
    const fejl = await ehf.hentFaseKampe({}, tickerFetch({ [ID(61)]: SF061, [ID(63)]: 500 }), 'hem2026-damer', ['Semifinaler'], NU);
    expect(fejl.kampe.find((k) => k.ehfId === ID(63))).toMatchObject({ placeringskamp: 5, fejl: expect.stringMatching(/svarede 500/) });
    // Svarene smides ud efter læsning (nowMs står stille hele kaldet).
    expect(_cacheStoerrelse()).toBe(0);
  });
  it('kun Finaledag → kun 064 og 065, og 063-meldingen kommer ikke med', async () => {
    const f = tickerFetch({});
    const ud = await ehf.hentFaseKampe({}, f, 'hem2026-damer', ['Finaledag'], NU);
    expect(kaldteIds(f)).toEqual([ID(64), ID(65)]);
    expect(ud.udeladt).toEqual([]);
    expect(ud.kampe.every((k) => k.tom)).toBe(true);
  });
  it('hovedrunden = 24 kald (037-060)', async () => {
    const f = tickerFetch({});
    await ehf.hentFaseKampe({}, f, 'hem2026-damer', ['Hovedrunde'], NU);
    expect(kaldteIds(f)).toEqual(Array.from({ length: 24 }, (_, i) => ID(37 + i)));
  });
  it('TM: højst SAMTIDIGE (4) kald ad gangen mod tickeren — også for hovedrundens 24', async () => {
    let i = 0;
    let top = 0;
    const f = vi.fn(async (url, opt) => {
      i += 1; top = Math.max(top, i);
      await new Promise((r) => { setTimeout(r, 5); });
      i -= 1;
      const id = /matchID=(\d+)/.exec(opt.body)[1];
      return { ok: true, status: 200, text: async () => JSON.stringify(TOM(id)) };
    });
    await ehf.hentFaseKampe({}, f, 'hem2026-damer', ['Hovedrunde'], NU);
    expect(f).toHaveBeenCalledTimes(24);
    expect(SAMTIDIGE).toBe(4);
    // Loftet nås (kaldene ER parallelle) og overskrides aldrig.
    expect(top).toBe(SAMTIDIGE);
  });
  it('et spil uden katalog: kaster, og INTET kald', async () => {
    const f = tickerFetch({});
    await expect(ehf.hentFaseKampe({}, f, 'hem2028-herrer', ['Semifinaler'], NU)).rejects.toThrow(/intet fase-katalog/);
    expect(f).not.toHaveBeenCalled();
  });
  it('T12: ét id fejler → en fejl-række, resten svarer; ALLE fejler → kaster', async () => {
    const f = tickerFetch({ [ID(61)]: 500, [ID(62)]: SEMI({ h: 'NOR', a: 'FRA', utc: '2026-12-18T17:00:00Z' }) });
    const ud = await ehf.hentFaseKampe({}, f, 'hem2026-damer', ['Semifinaler'], NU);
    expect(ud.kampe[0]).toEqual({ ehfId: ID(61), fase: 'Semifinaler', ehfFase: 'Semi-finals', fejl: `ehf: ticker svarede 500 for ${ID(61)}` });
    expect(ud.kampe[1]).toMatchObject({ ehfId: ID(62), h: 'NOR', a: 'FRA', faseNavn: 'Semi-finals' });
    _nulstil();
    await expect(ehf.hentFaseKampe({}, tickerFetch(() => 500), 'hem2026-damer', ['Semifinaler'], NU)).rejects.toThrow(/svarede 500/);
  });
});

describe('foreslaaFaseKampe — rækker og meldinger (ren)', () => {
  const g = spil();
  const mr = hovedrundeKampe();
  const raa = (kampe, udeladt = []) => ({ kilde: 'EHF', kampe, udeladt });
  const semi = (n, h, a, utc, faseNavn = 'Semi-finals') => ({
    ehfId: ID(n), fase: 'Semifinaler', ehfFase: 'Semi-finals', faseNavn, ms: Date.parse(utc), h, a,
  });

  it('T2: semifinaler uden hold → ÉN samlet melding, ingen rækker', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([semi(61, null, null, '2026-12-18T00:00:00Z'), semi(62, null, null, '2026-12-18T00:00:00Z')]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['Semifinalerne har endnu ikke hold hos EHF (2 kampe).']);
  });

  it('finaledagen: kendte tider, ukendte hold → meldingen siger tiderne', () => {
    const fin = (n, utc, ehfFase) => ({ ehfId: ID(n), fase: 'Finaledag', ehfFase, faseNavn: ehfFase, ms: Date.parse(utc), h: null, a: null });
    const ud = foreslaaFaseKampe(g, mr, raa([fin(64, '2026-12-20T14:15:00Z', 'Placement Match 3/4'), fin(65, '2026-12-20T17:00:00Z', 'Final')]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['Finaledagen: EHF har tiderne (søn 20/12 kl. 15.15 og søn 20/12 kl. 18.00), men endnu ikke holdene (2 kampe).']);
  });

  it('T7 + T9: EHF\'s hjemmehold bevares, tiden er dansk tid PRÆCIS, og kamp-id\'et følger V10', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z'), semi(62, 'FRA', 'SWE', '2026-12-18T14:00:00Z')]), NU);
    expect(ud.meldinger).toEqual([]);
    expect(ud.forslag).toEqual([
      { dato: '2026-12-18', tid: '15:00', hjemme: 'Frankrig', ude: 'Sverige', kampId: 'r15-fra-swe', ehfId: ID(62), etiket: 'Semifinaler', tidMangler: false },
      { dato: '2026-12-18', tid: '18:00', hjemme: 'Norge', ude: 'Danmark', kampId: 'r15-nor-den', ehfId: ID(61), etiket: 'Semifinaler', tidMangler: false },
    ]);
    for (const r of ud.forslag) {
      const ms = r.ehfId === ID(61) ? Date.parse('2026-12-18T17:00:00Z') : Date.parse('2026-12-18T14:00:00Z');
      expect(kbhTilMs(r.dato, r.tid)).toBe(ms);
    }
  });

  it('T8: EHF\'s FAR er vores FRO (Færøerne) — gennem den ægte udlæsning', () => {
    const t = laesTicker(svar(SF061, { h: 'FAR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }));
    const ud = foreslaaFaseKampe(g, mr, raa([{ ehfId: ID(61), fase: 'Semifinaler', ehfFase: 'Semi-finals', faseNavn: t.faseNavn, ms: t.ms, h: t.h, a: t.a }]), NU);
    expect(ud.forslag.map((r) => [r.hjemme, r.ude, r.kampId])).toEqual([['Færøerne', 'Danmark', 'r15-fro-den']]);
  });

  it('T1: PLADSHOLDERTID (00:00Z) med kendte hold → rækken udfyldes UDEN tid, og meldingen siger det', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([semi(61, 'NOR', 'DEN', '2026-12-18T00:00:00Z')]), NU);
    expect(ud.forslag).toEqual([
      { dato: '2026-12-18', tid: '', hjemme: 'Norge', ude: 'Danmark', kampId: 'r15-nor-den', ehfId: ID(61), etiket: 'Semifinaler', tidMangler: true },
    ]);
    expect(ud.meldinger).toEqual(['EHF har holdene Norge–Danmark, men endnu ikke tiden — rækken er udfyldt uden tid. Tast den fra kampprogrammet.']);
    // Og midnat DANSK tid (23:00Z dagen før) er også en pladsholder — datoen er stadig 18/12.
    const dk = foreslaaFaseKampe(g, mr, raa([semi(61, 'NOR', 'DEN', '2026-12-17T23:00:00Z')]), NU);
    expect(dk.forslag[0]).toMatchObject({ dato: '2026-12-18', tid: '', tidMangler: true });
  });

  it('T3: en fremmed kode giver ingen række — vist, når den ligner en kode, ellers aldrig rå', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([semi(61, 'XYZ', 'DEN', '2026-12-18T17:00:00Z')]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['EHF: koden «XYZ» står ikke i spillets holdliste — en kamp i semifinalerne hentes ikke. Tast den i hånden.']);
    const ond = foreslaaFaseKampe(g, mr, raa([semi(61, 'DEN', '<SCRIPT>', '2026-12-18T17:00:00Z')]), NU);
    expect(ond.forslag).toEqual([]);
    expect(ond.meldinger).toEqual(['EHF: en kode, der ikke kan vises, står ikke i spillets holdliste — en kamp i semifinalerne hentes ikke. Tast den i hånden.']);
    expect(ond.meldinger.join(' ')).not.toContain('SCRIPT');
  });

  it('TM: EHF har holdene, men INGEN dato → ingen række, og meldingen siger det', () => {
    const udenDato = { ...semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z'), ms: null };
    const ud = foreslaaFaseKampe(g, mr, raa([udenDato]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['EHF har holdene Norge–Danmark, men ingen dato — tast kampen fra kampprogrammet.']);
  });

  it('TM: en hbKode på TO hold er tvetydig → intet forslag (ikke et vilkårligt af holdene)', () => {
    const dublet = spil({ teams: [...spil().teams, { name: 'Danmark B', hbKode: 'DEN' }] });
    expect(kodeOpslag(dublet).has('DEN')).toBe(false);
    expect(kodeOpslag(dublet).get('NOR')?.name).toBe('Norge');
    const ud = foreslaaFaseKampe(dublet, mr, raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z')]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['EHF: koden «DEN» står ikke i spillets holdliste — en kamp i semifinalerne hentes ikke. Tast den i hånden.']);
  });

  it('T4: en dato uden for fasen giver ingen række (lør 19/12 og tir 16/12)', () => {
    for (const [utc, dag] of [['2026-12-19T17:00:00Z', 'lør 19/12'], ['2026-12-16T17:00:00Z', 'ons 16/12']]) {
      const ud = foreslaaFaseKampe(g, mr, raa([semi(61, 'NOR', 'DEN', utc)]), Date.parse('2026-12-15T12:00:00Z'));
      expect(ud.forslag, utc).toEqual([]);
      expect(ud.meldinger).toEqual([`EHF siger ${dag} for Norge–Danmark, som ikke er en dag i semifinalerne — den hentes ikke.`]);
    }
  });

  it('QC (blokerende): et 5.-plads-svar under et semifinale-id giver ALDRIG en række — fasenavnet er pinnet', () => {
    const t = laesTicker(svar(PM063, { h: 'ROU', a: 'GER' }));
    const ud = foreslaaFaseKampe(g, mr, raa([{ ehfId: ID(61), fase: 'Semifinaler', ehfFase: 'Semi-finals', faseNavn: t.faseNavn, ms: t.ms, h: t.h, a: t.a }]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual([`Kamp-id ${ID(61)} er hos EHF «Placement Match 5/6», ikke «Semi-finals» — den hentes ikke (EHF kan have nummereret om). Tal med udvikleren.`]);
    // Et grimt fasenavn gentages ikke.
    const grim = foreslaaFaseKampe(g, mr, raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z', '<img onerror=x>')]), NU);
    expect(grim.forslag).toEqual([]);
    expect(grim.meldinger[0]).toContain('er hos EHF en anden fase,');
  });

  it('T5: en kamp, der allerede er lagt ind (i VILKÅRLIG retning), foreslås ikke igen', () => {
    const eks = [...mr, { id: 'r15-den-nor', round: 15, home: 'Danmark', away: 'Norge', kickoff: Date.parse('2026-12-18T17:00:00Z') }];
    const ud = foreslaaFaseKampe(g, eks, raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z'), semi(62, 'FRA', 'SWE', '2026-12-18T14:00:00Z')]), NU);
    expect(ud.forslag.map((r) => r.kampId)).toEqual(['r15-fra-swe']);
    expect(ud.meldinger).toEqual(['Semifinalerne: 1 kamp fra EHF er allerede lagt ind.']);
  });

  // QC (blokerende): en kamp om 5. pladsen, der står UMÆRKET i runde 15,
  // må ikke ende med, at Hent foreslår semifinalerne oven i, så
  // 🏆 Semifinalisterne skrives forkert.
  const femte063 = (h, a) => ({
    ehfId: ID(63), fase: 'Semifinaler', ehfFase: 'Placement Match 5/6', faseNavn: 'Placement Match 5/6', ms: Date.parse('2026-12-18T14:00:00Z'), h, a, placeringskamp: 5,
  });
  const FREMMED_HALE = 'som ikke er en af EHF\'s kampe i semifinalerne — eller er markeret anderledes end hos EHF (semifinale eller placeringskamp). Læg ingen kampe ind i semifinalerne, før det er rettet — tal med udvikleren.';
  it('QC: en FREMMED kamp i en knockout-fase → nul forslag i fasen, og meldingen nævner kampen', () => {
    const femte = { id: 'r15-rou-ger', round: 15, home: 'Rumænien', away: 'Tyskland', kickoff: Date.parse('2026-12-18T14:00:00Z') };
    const ud = foreslaaFaseKampe(g, [...mr, femte], raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z'), semi(62, 'FRA', 'SWE', '2026-12-18T19:30:00Z')]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual([`Semifinalerne indeholder allerede Rumænien–Tyskland, ${FREMMED_HALE}`]);
    // Også når EHF endnu ikke har semifinalernes hold.
    const ingen = foreslaaFaseKampe(g, [...mr, femte], raa([semi(61, null, null, '2026-12-18T00:00:00Z')]), NU);
    // QC B1c: SAMME par som kildens 063, men UMÆRKET — stadig fremmed (mærket
    // sammenlignes), så den umærkede 5.-plads-kamp kan ikke gemme sig.
    const sammePar = foreslaaFaseKampe(g, [...mr, femte], raa([femte063('ROU', 'GER'), semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z')]), NU);
    expect(sammePar.forslag).toEqual([]);
    expect(sammePar.meldinger).toEqual([`Semifinalerne indeholder allerede Rumænien–Tyskland, ${FREMMED_HALE}`]);
    // …og en SEMI, der er mærket som 5.-pladsen, er også fremmed.
    const semiMaerket = { id: 'r15-nor-den', round: 15, home: 'Norge', away: 'Danmark', placeringskamp: 5, kickoff: Date.parse('2026-12-18T17:00:00Z') };
    const forkert = foreslaaFaseKampe(g, [...mr, semiMaerket], raa([semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z')]), NU);
    expect(forkert.forslag).toEqual([]);
    expect(forkert.meldinger).toEqual([`Semifinalerne indeholder allerede Norge–Danmark (kampen om 5. pladsen), ${FREMMED_HALE}`]);
    // Den RIGTIGT mærkede 063 er kildens: ingen spærring, og de to semier foreslås.
    const rigtig = foreslaaFaseKampe(g, [...mr, { ...femte, placeringskamp: 5 }], raa([femte063('ROU', 'GER'), semi(61, 'NOR', 'DEN', '2026-12-18T17:00:00Z'), semi(62, 'FRA', 'SWE', '2026-12-18T19:30:00Z')]), NU);
    expect(rigtig.forslag.map((r) => r.kampId)).toEqual(['r15-nor-den', 'r15-fra-swe']);
    expect(rigtig.meldinger).toEqual(['Semifinalerne: 1 kamp fra EHF er allerede lagt ind.']);
    expect(ingen.meldinger[0]).toMatch(/^Semifinalerne indeholder allerede Rumænien–Tyskland/);
    // Konflikt (samme hold mod en anden) er også fremmed — fasen spærres.
    const konflikt = foreslaaFaseKampe(g, [...mr, { id: 'r15-den-fra', round: 15, home: 'Danmark', away: 'Frankrig', kickoff: Date.parse('2026-12-18T17:00:00Z') }],
      raa([semi(61, 'DEN', 'NOR', '2026-12-18T17:00:00Z')]), NU);
    expect(konflikt.forslag).toEqual([]);
    expect(konflikt.meldinger[0]).toMatch(/^Semifinalerne indeholder allerede Danmark–Frankrig/);
  });

  it('en fremmed kamp i HOVEDRUNDEN spærrer ikke (kun knockout) — de manglende foreslås', () => {
    const nu = Date.parse('2026-12-09T12:00:00Z');
    const mr1 = { ehfId: ID(37), fase: 'Hovedrunde', ehfFase: 'Main Round', faseNavn: 'Main Round', ms: Date.parse('2026-12-10T16:30:00Z'), h: 'DEN', a: 'ROU' };
    const ud = foreslaaFaseKampe(g, [{ id: 'r8-hun-esp', round: 8, home: 'Ungarn', away: 'Spanien', kickoff: Date.parse('2026-12-10T14:00:00Z') }], raa([mr1]), nu);
    expect(ud.forslag.map((r) => [r.kampId, r.dato, r.tid, r.etiket])).toEqual([['r8-den-rou', '2026-12-10', '17:30', 'Hovedrunde · dag 1']]);
  });

  it('en dag, der er gået i gang, får ingen række — meldingen siger hvorfor', () => {
    const nu = Date.parse('2026-12-10T15:00:00Z'); // dagens første kamp (14:00Z) er i gang
    const mr1 = { ehfId: ID(37), fase: 'Hovedrunde', ehfFase: 'Main Round', faseNavn: 'Main Round', ms: Date.parse('2026-12-10T16:30:00Z'), h: 'DEN', a: 'ROU' };
    const ud = foreslaaFaseKampe(g, [{ id: 'r8-hun-esp', round: 8, home: 'Ungarn', away: 'Spanien', kickoff: Date.parse('2026-12-10T14:00:00Z') }], raa([mr1]), nu);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual(['Danmark–Rumænien (tor 10/12) kan ikke lægges ind længere: Hovedrunde · dag 1 er gået i gang.']);
  });

  it('fejl-, tomme og ukendte fase-rækker bliver meldinger', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([
      { ehfId: ID(61), fase: 'Semifinaler', ehfFase: 'Semi-finals', fejl: 'ehf: ticker svarede 500' },
      { ehfId: ID(62), fase: 'Semifinaler', ehfFase: 'Semi-finals', tom: true },
      { ehfId: ID(99), fase: 'Kvartfinaler', ehfFase: 'Quarter-finals', tom: true },
    ]), NU);
    expect(ud.forslag).toEqual([]);
    expect(ud.meldinger).toEqual([
      `EHF svarede ikke for kamp-id ${ID(61)} (ehf: ticker svarede 500). Prøv igen om lidt, eller tast kampen i hånden.`,
      'Semifinalerne: 1 kamp findes endnu ikke hos EHF (tomt svar).',
      'Fasen «Kvartfinaler» står ikke i spillets kalender — dens kampe hentes ikke. Tal med udvikleren.',
    ]);
  });

  // Det, forslaget er til: rækkerne går gennem den RIGTIGE tør-kørsel uden
  // fejl — formatet er præcis det, gyldigDato/gyldigTid og V1-V12 kræver.
  // VENDT BEVIDST (kampen om 5. pladsen): før bestod de TO semifinaler alene.
  // Nu har runde 15 en plads, og serveren kræver semierne og kampen om 5.
  // pladsen i én omgang — forslagene, MED kildens mærke, består tør-kørslen.
  it('forslagene — med 063 og mærket — består serverens tør-kørsel (planFaseKampe) uændret', () => {
    const ud = foreslaaFaseKampe(g, mr, raa([semi(61, 'DEN', 'GER', '2026-12-18T17:00:00Z'), semi(62, 'HUN', 'NED', '2026-12-18T19:30:00Z'), femte063('ROU', 'FRA')]), NU);
    expect(ud.meldinger).toEqual([]);
    expect(ud.forslag.map((r) => [r.kampId, r.tid, r.placeringskamp])).toEqual([
      ['r15-rou-fra', '15:00', 5], ['r15-den-ger', '18:00', undefined], ['r15-hun-ned', '20:30', undefined],
    ]);
    const tilServer = ud.forslag.map(({
      dato, tid, hjemme, ude, placeringskamp,
    }) => ({ dato, tid, hjemme, ude, placeringskamp }));
    const plan = planFaseKampe(g, mr, tilServer, NU);
    expect(plan.fejl).toEqual([]);
    expect(plan.nye.map((n) => n.id)).toEqual(ud.forslag.map((r) => r.kampId));
    expect(plan.nye.map((n) => n.placeringskamp)).toEqual([5, undefined, undefined]);
    // Uden mærket (en klient, der tabte det) afviser serveren HELE kaldet.
    const udenMaerke = planFaseKampe(g, mr, tilServer.map((r) => ({ dato: r.dato, tid: r.tid, hjemme: r.hjemme, ude: r.ude })), NU);
    expect(udenMaerke.fejl.map((f) => f.tekst).join(' ')).toMatch(/kalenderen siger 2\. Er en af dem kampen om 5\. pladsen, så vælg den i rækkens vælger\./);
  });
});

describe('hentFaseForslagCore — rørføringen bag callablen', () => {
  const g = spil();
  const mr = hovedrundeKampe();

  // VENDT BEVIDST (kampen om 5. pladsen): 063 spørges nu, og meldingen om
  // manglende hold skiller den fra semifinalerne (QC kan: aldrig «2 kampe»
  // om en semi + kampen om 5. pladsen).
  it('T14: læser, henter og foreslår — og SKRIVER INTET (db-attrappens skrive-metoder kaster)', async () => {
    const f = tickerFetch({
      [ID(61)]: SEMI({ h: 'NOR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }), [ID(62)]: SF061, [ID(63)]: PM063, [ID(64)]: PM064, [ID(65)]: F065,
    });
    const ud = await hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: f,
    });
    expect(kaldteIds(f)).toEqual([ID(61), ID(62), ID(63), ID(64), ID(65)]);
    expect(ud.faser).toEqual(['Semifinaler', 'Finaledag']);
    expect(ud.kilde).toBe('EHF');
    expect(ud.forslag.map((r) => r.kampId)).toEqual(['r15-nor-den']);
    expect(ud.meldinger).toEqual([
      'Semifinalerne har endnu ikke hold hos EHF (1 kamp + kampen om 5. pladsen).',
      'Finaledagen: EHF har tiderne (søn 20/12 kl. 15.15 og søn 20/12 kl. 18.00), men endnu ikke holdene (2 kampe).',
    ]);
    // Kun kampen om 5. pladsen mangler hold — og kun den svarer tomt.
    _nulstil();
    const kun063 = await hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS,
      fetchFn: tickerFetch({ [ID(61)]: SEMI({ h: 'NOR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }), [ID(62)]: SEMI({ h: 'FRA', a: 'SWE', utc: '2026-12-18T19:30:00Z' }), [ID(63)]: PM063 }),
    });
    expect(kun063.meldinger[0]).toBe('Semifinalerne: EHF har tiderne (fre 18/12 kl. 15.00), men endnu ikke holdene (kampen om 5. pladsen).');
    _nulstil();
    const tom063 = await hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS,
      fetchFn: tickerFetch({ [ID(61)]: SEMI({ h: 'NOR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }), [ID(62)]: SEMI({ h: 'FRA', a: 'SWE', utc: '2026-12-18T19:30:00Z' }) }),
    });
    expect(tom063.meldinger).toContain('Semifinalerne: kampen om 5. pladsen findes endnu ikke hos EHF (tomt svar).');
  });

  // Semifinalernes runde er HEL med 2 semier + kampen om 5. pladsen (mærket).
  it('kun faser, der MANGLER kampe: hele semifinaler (stadig åbne) spørges ikke — kun finaledagen', async () => {
    const semier = [
      { id: 'r15-nor-den', round: 15, home: 'Norge', away: 'Danmark', kickoff: Date.parse('2026-12-18T17:00:00Z') },
      { id: 'r15-fra-hun', round: 15, home: 'Frankrig', away: 'Ungarn', kickoff: Date.parse('2026-12-18T19:30:00Z') },
      { id: 'r15-rou-ger', round: 15, home: 'Rumænien', away: 'Tyskland', placeringskamp: 5, kickoff: Date.parse('2026-12-18T14:00:00Z') },
    ];
    const f = tickerFetch({ [ID(64)]: PM064, [ID(65)]: F065 });
    const ud = await hentFaseForslagCore(attrapDb(g, [...mr, ...semier]), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: f,
    });
    expect(ud.faser).toEqual(['Finaledag']);
    expect(kaldteIds(f)).toEqual([ID(64), ID(65)]);
    // To semier UDEN kampen om 5. pladsen: dagen er ikke hel (2 af 3), så
    // semifinalerne spørges stadig — 063 mangler.
    _nulstil();
    const f2 = tickerFetch({ [ID(64)]: PM064, [ID(65)]: F065 });
    const halv = await hentFaseForslagCore(attrapDb(g, [...mr, ...semier.slice(0, 2)]), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: f2,
    });
    expect(halv.faser).toEqual(['Semifinaler', 'Finaledag']);
  });

  it('kun ÅBNE faser, der mangler kampe: ingen åbne dage → intet kald og en melding', async () => {
    const f = tickerFetch({});
    const ud = await hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: Date.parse('2026-12-21T12:00:00Z'), synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: f,
    });
    expect(f).not.toHaveBeenCalled();
    expect(ud).toEqual({ kilde: 'EHF', faser: [], forslag: [], meldinger: ['Ingen dage mangler kampe — der er intet at hente.'] });
  });

  it('GATEN er spillets katalog: et EHF-spil uden katalog afvises (failed-precondition), og intet hentes', async () => {
    const f = tickerFetch({});
    const andet = spil({ id: 'hem2028-herrer', name: 'Herre-EM 2028' });
    const synced = [...SYNCED_GAMES, { gameId: 'hem2028-herrer', provider: 'ehf', sync: { knockoutFraRunde: 15 } }];
    await expect(hentFaseForslagCore(attrapDb(andet, mr), {
      gameId: 'hem2028-herrer', nowMs: NU, synced, providers: PROVIDERS, fetchFn: f,
    })).rejects.toMatchObject({ kode: 'failed-precondition', message: '«Herre-EM 2028» har ingen kilde, næste fases kampe kan hentes fra — læg dem ind i hånden.' });
    expect(f).not.toHaveBeenCalled();
  });

  it('et spil uden synk (hvm2027) og en provider uden hentFaseKampe afvises', async () => {
    const hvm = { ...GAMES.find((x) => x.id === 'hvm2027'), id: 'hvm2027', teams: [] };
    await expect(hentFaseForslagCore(attrapDb(hvm, []), {
      gameId: 'hvm2027', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: tickerFetch({}),
    })).rejects.toMatchObject({ kode: 'failed-precondition' });
    const { hentFaseKampe, ...udenMetode } = PROVIDERS.ehf;
    expect(typeof hentFaseKampe).toBe('function');
    await expect(hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: { ...PROVIDERS, ehf: udenMetode }, fetchFn: tickerFetch({}),
    })).rejects.toMatchObject({ kode: 'failed-precondition' });
  });

  it('et provider-navn, der er en prototype-nøgle, afvises (failed-precondition), og intet hentes', async () => {
    for (const navn of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const f = tickerFetch({});
      const synced = [{ gameId: 'hem2026-damer', provider: navn, sync: {} }];
      await expect(hentFaseForslagCore(attrapDb(g, mr), {
        gameId: 'hem2026-damer', nowMs: NU, synced, providers: PROVIDERS, fetchFn: f,
      })).rejects.toMatchObject({ kode: 'failed-precondition', message: expect.stringMatching(/har ingen kilde/) });
      expect(f).not.toHaveBeenCalled();
    }
  });

  it('et spil-id med «/» er ugyldigt (invalid-argument) — Firestore spørges aldrig', async () => {
    const db = { collection: vi.fn(() => { throw new Error('må ikke læses'); }) };
    for (const id of ['a/b', '../users/own', 'games/hem2026-damer']) {
      await expect(hentFaseForslagCore(db, {
        gameId: id, nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: tickerFetch({}),
      })).rejects.toMatchObject({ kode: 'invalid-argument', message: 'Ugyldigt spil-id.' });
    }
    expect(db.collection).not.toHaveBeenCalled();
  });

  it('et spil, der ikke forventer fasekampe (afsluttet), afvises før kilden spørges', async () => {
    const f = tickerFetch({});
    await expect(hentFaseForslagCore(attrapDb(spil({ status: 'finished' }), mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: f,
    })).rejects.toMatchObject({ kode: 'failed-precondition' });
    expect(f).not.toHaveBeenCalled();
  });

  it('T12: fejler ALLE kald, er svaret en dansk failed-precondition (ikke en rå intern fejl)', async () => {
    await expect(hentFaseForslagCore(attrapDb(g, mr), {
      gameId: 'hem2026-damer', nowMs: NU, synced: SYNCED_GAMES, providers: PROVIDERS, fetchFn: tickerFetch(() => 500),
    })).rejects.toMatchObject({ kode: 'failed-precondition', message: expect.stringMatching(/^EHF svarede ikke \(ehf: ticker svarede 500 for \d+\)\. Prøv igen om lidt — eller læg kampene ind i hånden\.$/) });
  });

  it('fasen afgøres af kalenderen: games.mjs har Semifinaler som knockout (fremmed-vagten gælder)', () => {
    expect(faseFor(g, 15)).toMatchObject({ navn: 'Semifinaler', knockout: true });
    expect(faseFor(g, 16)).toMatchObject({ navn: 'Finaledag', knockout: true });
  });
});

describe('index.js: hentFaseKampeFraKilde er ren rørføring bag requireAdmin', () => {
  const kilde = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const krop = (kilde.split('exports.hentFaseKampeFraKilde = ')[1] || '').split('\nexports.')[0];

  // Admin-gaten og dens rækkefølge bindes IKKE her (en tekst-match kunne
  // overleve `if (false) await requireAdmin(…)`) — den KØRES i describe-blokken
  // «callablen hentFaseKampeFraKilde, kørt» nedenfor.
  it('120 s og 512 MiB; fejl oversættes; kun gameId fra klienten', () => {
    expect(krop.length).toBeGreaterThan(200);
    expect(krop).toMatch(/^onCall\(\{ region: REGION, timeoutSeconds: 120, memory: '512MiB' \}, async \(request\) => \{/);
    expect(krop.match(/hentFaseForslagCore\(/g)).toHaveLength(1);
    expect(krop).toMatch(/\} catch \(err\) \{\n\s+throw facitHttpsFejl\(err, HttpsError\);/);
    // Klienten sender kun gameId — aldrig kilde-id'er, faser eller en fetch.
    expect([...krop.matchAll(/\bd\.(\w+)/g)].map((m) => m[1]).every((f) => f === 'gameId')).toBe(true);
    expect(krop).toMatch(/gameId: d\.gameId, synced: SYNCED_GAMES, providers: PROVIDERS,/);
  });

  it('callablen skriver intet selv (ingen set/update/create/delete/batch) og kalder aldrig opret-kernen', () => {
    expect(krop).not.toMatch(/\.(set|update|create|delete|add|batch|commit|runTransaction)\(/);
    expect(krop).not.toMatch(/opretFaseKampeCore|dryRun/);
  });

  it('klienten kalder med samme timeout (120000 ms)', () => {
    const klient = readFileSync(new URL('../src/features/admin/adminActions.js', import.meta.url), 'utf8');
    expect(klient).toContain("httpsCallable(functions, 'hentFaseKampeFraKilde', { timeout: 120000 })");
  });
});

// ---------------------------------------------------------------------------
// TM (blokerende): callablen KØRT — ikke læst som tekst. index.js indlæses
// som i produktionen; Firestore-instansen (getFirestore-singletonen) får en
// attrap-`collection`, tickeren en stub af global fetch, og fetchForSpil i
// kildeKvote pakkes ind FØR index.js læses (den destruktureres ved require).
//
// BEVIST HER om rækkefølgen requireAdmin → kernen: en ikke-admin afvises, og
// HVERKEN spillet læses (kun users), kilden spørges eller fetchForSpil kaldes.
// Deaktiveres gaten (`if (false) await requireAdmin(…)`) eller flyttes den
// efter kernen, læses games og tickeren spørges → rød. Reducér det ikke igen
// til strengpositioner i kildeteksten.
// ---------------------------------------------------------------------------
describe('callablen hentFaseKampeFraKilde, kørt', () => {
  const kildeKvote = require('./kildeKvote');
  const aegteFetchForSpil = kildeKvote.fetchForSpil;
  const fetchForSpilKald = [];
  kildeKvote.fetchForSpil = (...a) => { fetchForSpilKald.push(a); return aegteFetchForSpil(...a); };
  const fns = require('./index');
  const { getFirestore } = require('firebase-admin/firestore');
  const fs = getFirestore();
  afterAll(() => { delete fs.collection; kildeKvote.fetchForSpil = aegteFetchForSpil; vi.unstubAllGlobals(); });

  const ROLLER = {
    own: 'owner', ga: 'globalAdmin', spl: 'player', pen: 'pending', Own: 'Owner', arr: ['owner'],
  };
  let laest;
  function seed(game = spil(), matches = hovedrundeKampe()) {
    laest = [];
    const spilDb = attrapDb(game, matches);
    fs.collection = (navn) => {
      laest.push(navn);
      if (navn === 'users') {
        return {
          doc: (uid) => ({
            get: async () => (Object.hasOwn(ROLLER, uid)
              ? { exists: true, data: () => ({ role: ROLLER[uid] }) }
              : { exists: false, data: () => undefined }),
          }),
        };
      }
      return spilDb.collection(navn);
    };
  }
  const kald = (auth, data) => fns.hentFaseKampeFraKilde.run({ auth, data, rawRequest: {} });

  beforeEach(() => {
    fetchForSpilKald.length = 0;
    vi.spyOn(Date, 'now').mockReturnValue(NU);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('ikke-admin afvises FØR kernen: intet spil læses, ingen kilde spørges, ingen fetchForSpil', async () => {
    const tilfaelde = [
      [undefined, 'unauthenticated', []],
      [{ uid: 'spl', token: {} }, 'permission-denied', ['users']],
      [{ uid: 'pen', token: {} }, 'permission-denied', ['users']],
      [{ uid: 'Own', token: {} }, 'permission-denied', ['users']],
      [{ uid: 'arr', token: {} }, 'permission-denied', ['users']],
      [{ uid: 'ingen', token: {} }, 'permission-denied', ['users']],
      // Et token-krav tæller ikke — kun users-dokumentets rolle.
      [{ uid: 'spl', token: { admin: true, role: 'owner' } }, 'permission-denied', ['users']],
    ];
    for (const [auth, kode, forventetLaest] of tilfaelde) {
      seed();
      const f = tickerFetch({ [ID(61)]: SEMI({ h: 'NOR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }) });
      vi.stubGlobal('fetch', f);
      await expect(kald(auth, { gameId: 'hem2026-damer' })).rejects.toMatchObject({ code: kode });
      expect(laest).toEqual(forventetLaest);
      expect(f).not.toHaveBeenCalled();
      expect(fetchForSpilKald).toEqual([]);
    }
  });

  it('owner og globalAdmin får forslag; klientens ekstra felter styrer intet; fetchForSpil kaldes som MANUEL kørsel', async () => {
    for (const uid of ['own', 'ga']) {
      seed();
      fetchForSpilKald.length = 0;
      const f = tickerFetch({ [ID(61)]: SEMI({ h: 'NOR', a: 'DEN', utc: '2026-12-18T17:00:00Z' }), [ID(62)]: SF061, [ID(64)]: PM064, [ID(65)]: F065 });
      vi.stubGlobal('fetch', f);
      const ud = await kald({ uid, token: {} }, {
        gameId: 'hem2026-damer', faser: ['Hovedrunde'], ids: [ID(63)], nowMs: 0, dryRun: false,
      });
      expect(laest).toEqual(['users', 'games']);
      // 063 (kampen om 5. pladsen) spørges også — vendt bevidst.
      expect(kaldteIds(f)).toEqual([ID(61), ID(62), ID(63), ID(64), ID(65)]);
      expect(ud.faser).toEqual(['Semifinaler', 'Finaledag']);
      expect(ud.forslag.map((r) => r.kampId)).toEqual(['r15-nor-den']);
      // Rørføringen: spillets SYNCED_GAMES-post og { manuel: true } — et
      // tryk er en manuel kørsel (tæller i kvoten som én, hvis spillet får en).
      expect(fetchForSpilKald).toHaveLength(1);
      expect(fetchForSpilKald[0][2]).toBe(SYNCED_GAMES.find((x) => x.gameId === 'hem2026-damer'));
      expect(fetchForSpilKald[0][3]).toEqual({ manuel: true });
      _nulstil();
    }
  });

  it('kernens fejl når klienten som HttpsError med samme danske besked', async () => {
    seed();
    vi.stubGlobal('fetch', tickerFetch({}));
    await expect(kald({ uid: 'own', token: {} }, { gameId: 'a/b' })).rejects.toMatchObject({ code: 'invalid-argument', message: 'Ugyldigt spil-id.' });
    await expect(kald({ uid: 'own', token: {} }, { gameId: 'hvm2027' })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
