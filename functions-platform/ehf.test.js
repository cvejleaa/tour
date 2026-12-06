// Tests for EHF-provideren (ehf.js) og den pinnede id-tabel (ehfKampe.js).
// Fixtures er ÆGTE tickersvar fra 3/12 2026, beskåret til de felter, ehf.js
// læser: TUR-GRE færdig (24-22, 12-10 ved pausen — ejeren har bekræftet),
// DEN-ESP live (16-11, 26:16 i 1. halvleg), HUN-MNE før kampstart og UKR-FRA
// planlagt (9/12). HUN-MNE live (9-11, 19:54 i 1. halvleg) bærer de sidste
// ti hændelser — mål, skud, dubletter — til kampuret og sidste målscorer.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { GAMES } from '../scripts/games.mjs';

const require = createRequire(import.meta.url);
const {
  ehf, laesTicker, facitAfTicker, liveStatusAf, iGang, klassificer, kendtId, erKnockout, vores, _nulstil, _cacheStoerrelse,
  minutAf, sidsteMaalAf, MAKS_KAMPUR_MIN, MAKS_NAVN, loebAf, rigtigeMaal, erPladsholderTid,
  TICKER_URL, MAKS_KICKOFF_AFSTAND_MS, FOERSTE_FACIT_MIN, MAKS_ALDER_DAGE, SVAR_TTL_MS,
  OPDAG_FRA, OPDAG_PR_KOERSEL, OPDAG_IGEN_MS, OPDAG_FEJL_IGEN_MS,
} = require('./ehf');
const { EHF_KAMPE_HEM2026 } = require('./ehfKampe');
const { PROVIDERS, SYNCED_GAMES } = require('./syncProviders');
const { syncResultsCore, syncLiveCore, syncKickoffsCore, sammeMaal } = require('./superligaSync');

const fx = (navn) => JSON.parse(readFileSync(new URL(`./fixtures/${navn}.json`, import.meta.url)));
const TUR_GRE = fx('ehf-tur-gre-slut');
const DEN_ESP = fx('ehf-den-esp-live');
const HUN_MNE_FOER = fx('ehf-hun-mne-foer');
const HUN_MNE_LIVE = fx('ehf-hun-mne-live');
const UKR_FRA = fx('ehf-ukr-fra-planlagt');
const program = JSON.parse(readFileSync(new URL('../scripts/haandbold-em2026-damer-program.json', import.meta.url)));

const KO_TUR_GRE = Date.parse('2026-12-03T15:30:00Z');
const KO_DEN_ESP = Date.parse('2026-12-03T18:00:00Z');
const KO_HUN_MNE = Date.parse('2026-12-03T19:00:00Z');
const SYNC = { knockoutFraRunde: 15 };
const ID = (n) => `202612010101${String(n).padStart(3, '0')}`;

/** Tom ticker (id findes ikke endnu) — tickerens ægte 90-bytes-svar. */
const TOM = (id) => ({ events: [], livescores: [], IsIball: false, matchId: id });

/** fetch, der svarer pr. matchID; tæller kald. */
function tickerFetch(svar, { status = 200 } = {}) {
  const f = vi.fn(async (url, opt) => {
    expect(url).toBe(TICKER_URL);
    expect(opt.method).toBe('POST');
    expect(opt.redirect).toBe('error');
    // Ingen browser-forklædning (husets regel): kun content-type.
    expect(Object.keys(opt.headers)).toEqual(['content-type']);
    const id = /matchID=(\d+)/.exec(opt.body)[1];
    const v = typeof svar === 'function' ? svar(id) : svar[id];
    const d = v === undefined ? TOM(id) : v;
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof d === 'string' ? d : JSON.stringify(d)) };
  });
  return f;
}

const kamp = (id, kickoffMs, extra = {}) => ({ id, data: { kickoff: new Date(kickoffMs), round: Number(/^r(\d+)/.exec(id)[1]), ...extra } });

/** Kopiér et fixture og sæt fase-tal/navne (syntetiske knockout-tilfælde). */
function medFaser(base, faser, { state = 2, phase = 'Match ended' } = {}) {
  const d = JSON.parse(JSON.stringify(base));
  d.livescores[0].matchStats = { time: '60:00', phase, state };
  d.events[0].phaseScores = faser.map(([periodId, name, scoreA, scoreB], i) => ({ periodId, name, scoreA, scoreB, order: i + 1 }));
  return d;
}

beforeEach(() => { _nulstil(); vi.restoreAllMocks(); });

// --- Id-tabellen ⇄ programmet ----------------------------------------------

describe('ehfKampe: de 36 pinnede id\'er er præcis den indledende runde', () => {
  const indl = program.fixtures.filter((f) => f.round <= 7);
  it('36 id\'er, 36 kampe — hver med samme par, RETNING og kickoff som programmet', () => {
    expect(indl).toHaveLength(36);
    const tabel = Object.entries(EHF_KAMPE_HEM2026);
    expect(tabel).toHaveLength(36);
    const set = new Set();
    for (const [id, [par, iso]] of tabel) {
      expect(id).toMatch(/^202612010101(0[0-2]\d|03[0-6])$/);
      const f = indl.find((x) => x.id.replace(/^r\d+-/, '').toUpperCase() === par);
      expect(f, `${id} ${par}`).toBeTruthy();
      expect(iso, id).toBe(f.kickoff);
      set.add(f.id);
    }
    expect(set.size).toBe(36);
  });
  it('mønstret: seks id\'er pr. gruppe, i gruppernes rækkefølge A-F', () => {
    for (const [id, [par]] of Object.entries(EHF_KAMPE_HEM2026)) {
      const n = Number(id.slice(-3));
      const f = indl.find((x) => x.id.replace(/^r\d+-/, '').toUpperCase() === par);
      expect('ABCDEF'[Math.floor((n - 1) / 6)], id).toBe(f.gruppe);
    }
  });
  it('de ægte svar passer på tabellen (TUR-GRE 013, DEN-ESP 014, HUN-MNE 002, UKR-FRA 029)', () => {
    for (const [d, n] of [[TUR_GRE, 13], [DEN_ESP, 14], [HUN_MNE_FOER, 2], [UKR_FRA, 29]]) {
      const t = laesTicker(d);
      expect(t.par).toBe(EHF_KAMPE_HEM2026[ID(n)][0]);
      expect(t.ms).toBe(Date.parse(EHF_KAMPE_HEM2026[ID(n)][1]));
    }
  });
  it('kendtId finder id\'et i begge retninger, men kun ved kickoff ≤ 36 t', () => {
    expect(kendtId(kamp('r1-tur-gre', KO_TUR_GRE))).toBe(ID(13));
    expect(kendtId(kamp('r1-gre-tur', KO_TUR_GRE))).toBe(ID(13));
    expect(kendtId(kamp('r1-tur-gre', KO_TUR_GRE + MAKS_KICKOFF_AFSTAND_MS))).toBe(ID(13));
    expect(kendtId(kamp('r1-tur-gre', KO_TUR_GRE + MAKS_KICKOFF_AFSTAND_MS + 1))).toBeNull();
    // Samme par i en knockoutkamp to uger senere er IKKE gruppekampen.
    expect(kendtId(kamp('r15-tur-gre', Date.parse('2026-12-18T17:00:00Z')))).toBeNull();
    expect(kendtId({ id: 'ukendt', data: { kickoff: new Date(KO_TUR_GRE) } })).toBeNull();
  });
});

// --- Læsning og facit-reglen -----------------------------------------------

describe('laesTicker + facitAfTicker på ægte svar', () => {
  it('TUR-GRE: 72 = 12-10, 74 = 24-22, 86 = 24-22, state 2', () => {
    const t = laesTicker(TUR_GRE);
    expect(t).toMatchObject({ par: 'TUR-GRE', state: 2, phase: 'Match ended' });
    expect(t.faser.get(72)).toMatchObject({ h: 12, a: 10 });
    expect(t.faser.get(74)).toMatchObject({ h: 24, a: 22 });
    expect(t.faser.get(86)).toMatchObject({ h: 24, a: 22 });
  });
  it('gruppekamp: slutstillingen er facit', () => {
    expect(facitAfTicker(laesTicker(TUR_GRE), { knockout: false })).toEqual({ home: 24, away: 22, slut: null });
  });
  it('knockout afgjort i ordinær tid: 74 er facit, intet slut', () => {
    expect(facitAfTicker(laesTicker(TUR_GRE), { knockout: true })).toEqual({ home: 24, away: 22, slut: null });
  });
  it('kampe i gang eller ikke startet giver intet facit', () => {
    for (const d of [DEN_ESP, HUN_MNE_FOER, UKR_FRA]) {
      expect(facitAfTicker(laesTicker(d), { knockout: false })).toBeNull();
    }
  });
  it('state 2 uden «Match ended» (86) giver intet facit — og 86 uden state 2 heller ikke', () => {
    expect(facitAfTicker(laesTicker(medFaser(TUR_GRE, [[74, '2nd half ended', 24, 22]])), { knockout: false })).toBeNull();
    expect(facitAfTicker(laesTicker(medFaser(TUR_GRE, [[86, 'Match ended', 24, 22]], { state: 1 })), { knockout: false })).toBeNull();
  });
  it('gruppekamp, hvor 74 og 86 er uenige: intet facit (kilden er i tvivl)', () => {
    const d = medFaser(TUR_GRE, [[74, '2nd half ended', 24, 22], [86, 'Match ended', 25, 22]]);
    expect(facitAfTicker(laesTicker(d), { knockout: false })).toBeNull();
  });
  it('gruppekamp uden 74, men med 86: 86 er facit', () => {
    const d = medFaser(TUR_GRE, [[86, 'Match ended', 30, 27]]);
    expect(facitAfTicker(laesTicker(d), { knockout: false })).toEqual({ home: 30, away: 27, slut: null });
  });
});

describe('knockout: forlænget og straffekast — fail-closed', () => {
  const ko = (navne) => medFaser(TUR_GRE, [
    [72, '1st half ended', 14, 14], [74, '2nd half ended', 28, 28], ...navne, [86, 'Match ended', 33, 31],
  ]);
  it('forlænget spilletid → slut med afgjort forlaenget; facit er 28-28', () => {
    const f = facitAfTicker(laesTicker(ko([[75, 'Extra time 1', 28, 28], [78, 'Extra time 2 ended', 33, 31]])), { knockout: true });
    expect(f).toEqual({ home: 28, away: 28, slut: { home: 33, away: 31, afgjort: 'forlaenget' } });
  });
  it('straffekast (også efter forlænget) → afgjort straffe', () => {
    const f = facitAfTicker(laesTicker(ko([[75, 'Extra time 1', 28, 28], [80, 'Penalty shootout', 30, 30]])), { knockout: true });
    expect(f.slut.afgjort).toBe('straffe');
  });
  it('afvigelse uden genkendelige fase-navne → INTET facit (✍️)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(facitAfTicker(laesTicker(ko([[90, 'Period 3', 30, 30]])), { knockout: true })).toBeNull();
  });
  it('uafgjort efter 60 uden afvigelse → INTET facit (en knockoutkamp har en vinder)', () => {
    const d = medFaser(TUR_GRE, [[74, '2nd half ended', 28, 28], [86, 'Match ended', 28, 28]]);
    expect(facitAfTicker(laesTicker(d), { knockout: true })).toBeNull();
    // ...men i en gruppekamp er uafgjort et facit.
    expect(facitAfTicker(laesTicker(d), { knockout: false })).toEqual({ home: 28, away: 28, slut: null });
  });
  it('knockout uden 74 → intet facit (stillingen efter 60 kendes ikke)', () => {
    expect(facitAfTicker(laesTicker(medFaser(TUR_GRE, [[86, 'Match ended', 30, 27]])), { knockout: true })).toBeNull();
  });
  it('inkonsistent: 74 ikke uafgjort, men 86 afviger → intet facit', () => {
    const d = medFaser(TUR_GRE, [[74, '2nd half ended', 28, 27], [78, 'Extra time 2 ended', 30, 27], [86, 'Match ended', 30, 27]]);
    expect(facitAfTicker(laesTicker(d), { knockout: true })).toBeNull();
  });
  it('klassificer læser KUN spillede faser — lineup.periods tæller ikke', () => {
    const d = ko([[75, 'Extra time 1', 28, 28]]);
    d.lineup.periods = [...d.lineup.periods, { name: 'Penalty shootout' }];
    expect(facitAfTicker(laesTicker(d), { knockout: true }).slut.afgjort).toBe('forlaenget');
    expect(klassificer(['1st half ended', '2nd half ended'])).toBeNull();
  });
  it('erKnockout: runde ≥ knockoutFraRunde; uden gyldigt felt FAIL-CLOSED (knockout)', () => {
    expect(erKnockout(SYNC, kamp('r14-den-nor', 0))).toBe(false);
    expect(erKnockout(SYNC, kamp('r15-den-nor', 0))).toBe(true);
    for (const s of [{}, { knockoutFraRunde: null }, { knockoutFraRunde: '' }, { knockoutFraRunde: 'x' }, null]) {
      expect(erKnockout(s, kamp('r1-tur-gre', 0)), JSON.stringify(s)).toBe(true);
    }
  });
  it('knockoutFraRunde i SYNCED_GAMES er dame-EM\'s første knockout-fase i games.mjs', async () => {
    const { GAMES } = await import('../scripts/games.mjs');
    const em = GAMES.find((g) => g.id === 'hem2026-damer');
    const s = SYNCED_GAMES.find((g) => g.gameId === 'hem2026-damer');
    expect(s.sync.knockoutFraRunde).toBe(em.faser.find((f) => f.knockout).fra);
  });
});

describe('live-status og i-gang', () => {
  it('DEN-ESP (ægte, 26:16 i 1. halvleg): i gang, foerste', () => {
    const t = laesTicker(DEN_ESP);
    expect(iGang(t)).toBe(true);
    expect(liveStatusAf(t)).toBe('foerste');
    expect(t.faser.get(0)).toMatchObject({ h: 16, a: 11 });
  });
  it('før kampstart (ægte HUN-MNE, state 0) og planlagt (UKR-FRA, ingen livescores): ikke i gang', () => {
    expect(iGang(laesTicker(HUN_MNE_FOER))).toBe(false);
    expect(iGang(laesTicker(UKR_FRA))).toBe(false);
  });
  it('færdig (TUR-GRE): ikke i gang', () => {
    expect(iGang(laesTicker(TUR_GRE))).toBe(false);
  });
  it('PAUSEN er i gang — ellers holdt pulsen op og live-tavs-alarmen gik i hver pause (QC A)', () => {
    // Pausen: 1. halvleg slut (72), 2. ikke begyndt — uanset hvad state og phase siger.
    for (const [state, phase] of [[1, 'Half time'], [1, '1st half ended'], [0, '-'], [3, 'Break']]) {
      const d = medFaser(DEN_ESP, [[71, '1st Half', 0, 0], [72, '1st half ended', 15, 12], [0, 'current', 15, 12]], { state, phase });
      const t = laesTicker(d);
      expect(iGang(t), `${state} ${phase}`).toBe(true);
      expect(liveStatusAf(t), `${state} ${phase}`).toBe('pause');
    }
  });
  it('2. halvleg aflæses af phase, og af faserne når phase er ukendt', () => {
    const d = medFaser(DEN_ESP, [[71, '1st Half', 0, 0], [72, '1st half ended', 15, 12], [73, '2nd Half', 15, 12], [0, 'current', 20, 18]], { state: 1, phase: '2nd Half' });
    expect(liveStatusAf(laesTicker(d))).toBe('anden');
    d.livescores[0].matchStats.phase = 'noget nyt';
    expect(liveStatusAf(laesTicker(d))).toBe('anden');
  });
  it('forlænget/straffekast vises som blot DIREKTE (ukendt) — aldrig fodboldens «Straffespark»', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = medFaser(DEN_ESP, [[71, '1st Half', 0, 0], [72, '1st half ended', 15, 12], [73, '2nd Half', 15, 12], [74, '2nd half ended', 28, 28], [0, 'current', 29, 28]], { state: 1, phase: 'Extra time 1' });
    expect(liveStatusAf(laesTicker(d))).toBe('ukendt');
  });
  it('vores(): FAR → FRO, resten uændret', () => {
    expect(vores('FAR')).toBe('FRO');
    expect(vores('den')).toBe('DEN');
    expect(vores('constructor')).toBe('CONSTRUCTOR');
  });
});

// --- Provideren gennem fetch ------------------------------------------------

describe('ehf.hentFaerdige', () => {
  const NU = KO_TUR_GRE + 2 * 3600000;
  it('TUR-GRE → 24-22 på dokumentet, kildeId ehf:<id>', async () => {
    const f = tickerFetch({ [ID(13)]: TUR_GRE });
    const ud = await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], NU);
    expect(ud).toEqual([{ sourceKey: 'r1-tur-gre', kildeId: `ehf:${ID(13)}`, homeGoals: 24, awayGoals: 22, slut: null }]);
  });
  it('dokumentet tastet VENDT (Grækenland–Tyrkiet) får målene fra sin egen side', async () => {
    const f = tickerFetch({ [ID(13)]: TUR_GRE });
    const ud = await ehf.hentFaerdige(SYNC, f, [kamp('r1-gre-tur', KO_TUR_GRE)], NU);
    expect(ud).toEqual([{ sourceKey: 'r1-gre-tur', kildeId: `ehf:${ID(13)}`, homeGoals: 22, awayGoals: 24, slut: null }]);
  });
  it('vendt knockoutkamp: slut vendes med', async () => {
    const ko = Date.parse('2026-12-18T17:00:00Z');
    const d = medFaser(TUR_GRE, [[74, '2nd half ended', 28, 28], [75, 'Extra time 1', 28, 28], [86, 'Match ended', 33, 31]]);
    d.lineup.venue.date.utc = '2026-12-18T17:00:00Z';
    d.lineup.homeTeam.team.nationAbbreviation = 'DEN';
    d.lineup.guestTeam.team.nationAbbreviation = 'NOR';
    const f = tickerFetch((id) => (id === ID(OPDAG_FRA) ? d : undefined));
    const ud = await ehf.hentFaerdige(SYNC, f, [kamp('r15-nor-den', ko)], ko + 3 * 3600000);
    expect(ud).toEqual([{ sourceKey: 'r15-nor-den', kildeId: `ehf:${ID(OPDAG_FRA)}`, homeGoals: 28, awayGoals: 28, slut: { home: 31, away: 33, afgjort: 'forlaenget' } }]);
  });
  it('lineup, der ikke passer (andet par eller kickoff > 36 t), giver intet', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const andet = JSON.parse(JSON.stringify(TUR_GRE));
    andet.lineup.guestTeam.team.nationAbbreviation = 'ESP';
    expect(await ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: andet }), [kamp('r1-tur-gre', KO_TUR_GRE)], NU)).toEqual([]);
    _nulstil();
    const flyttet = JSON.parse(JSON.stringify(TUR_GRE));
    flyttet.lineup.venue.date.utc = '2026-12-05T15:30:00Z';
    expect(await ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: flyttet }), [kamp('r1-tur-gre', KO_TUR_GRE)], NU)).toEqual([]);
  });
  it('FAR i tickeren er FRO hos os (Færøerne)', async () => {
    const d = JSON.parse(JSON.stringify(TUR_GRE));
    d.lineup.homeTeam.team.nationAbbreviation = 'FAR';
    d.lineup.guestTeam.team.nationAbbreviation = 'UKR';
    d.lineup.venue.date.utc = '2026-12-05T19:30:00Z';
    const ko = Date.parse('2026-12-05T19:30:00Z');
    const ud = await ehf.hentFaerdige(SYNC, tickerFetch({ [ID(25)]: d }), [kamp('r3-fro-ukr', ko)], ko + 2 * 3600000);
    expect(ud).toMatchObject([{ sourceKey: 'r3-fro-ukr', homeGoals: 24, awayGoals: 22 }]);
  });
  it('spørger ikke om kampe med facit, kampe yngre end FOERSTE_FACIT_MIN eller ældre end MAKS_ALDER_DAGE', async () => {
    const f = tickerFetch({ [ID(13)]: TUR_GRE });
    const kampe = [
      kamp('r1-tur-gre', KO_TUR_GRE, { result: '1' }),
      kamp('r1-tur-gre', NU - (FOERSTE_FACIT_MIN - 1) * 60000),
      kamp('r1-tur-gre', NU - (MAKS_ALDER_DAGE * 1440 + 1) * 60000),
    ];
    expect(await ehf.hentFaerdige(SYNC, f, kampe, NU)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
    // Grænsen selv er med: præcis FOERSTE_FACIT_MIN gammel spørges der om.
    await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', NU - FOERSTE_FACIT_MIN * 60000)], NU);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('kræver kampene — et glemt argument må ikke ligne «ingen kampe»', async () => {
    await expect(ehf.hentFaerdige(SYNC, tickerFetch({}), undefined, 0)).rejects.toThrow(/kræver kampene/);
  });
  it('HTTP-fejl og et svar uden livescores/events KASTER (minut-kortet bliver rødt)', async () => {
    await expect(ehf.hentFaerdige(SYNC, tickerFetch({}, { status: 503 }), [kamp('r1-tur-gre', KO_TUR_GRE)], NU)).rejects.toThrow(/503/);
    _nulstil();
    await expect(ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: { lineup: {} } }), [kamp('r1-tur-gre', KO_TUR_GRE)], NU)).rejects.toThrow(/formatet/);
    _nulstil();
    await expect(ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: '<html>' }), [kamp('r1-tur-gre', KO_TUR_GRE)], NU)).rejects.toThrow(/ikke JSON/);
  });
});

describe('ehf.hentLive', () => {
  const NU = KO_DEN_ESP + 27 * 60000;
  it('DEN-ESP live: 16-11, foerste, og i stadigIGang', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    const { events, stadigIGang } = await ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], NU);
    // 26:16 er det 27. minut. Fixturet har ingen hændelser → intet sidste mål,
    // men nøglen står der som null (kernen skriver med merge).
    expect(events).toEqual([{
      sourceKey: 'r1-den-esp', home: 16, away: 11, status: 'foerste', statusRaw: '1st Half 1', minut: 27, sidsteMaal: null,
    }]);
    expect([...stadigIGang]).toEqual(['r1-den-esp']);
  });
  it('vendt dokument (Spanien–Danmark) får stillingen fra sin egen side', async () => {
    const { events } = await ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: DEN_ESP }), [kamp('r1-esp-den', KO_DEN_ESP)], NU);
    expect(events[0]).toMatchObject({ home: 11, away: 16 });
  });
  it('færdig kamp og kamp før start: ingen events, ikke i stadigIGang (en tom Set, ikke null)', async () => {
    const f = tickerFetch({ [ID(13)]: TUR_GRE, [ID(2)]: HUN_MNE_FOER });
    const { events, stadigIGang } = await ehf.hentLive(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE), kamp('r1-hun-mne', KO_HUN_MNE)], KO_HUN_MNE + 60000);
    expect(events).toEqual([]);
    expect(stadigIGang).toEqual(new Set());
  });
  it('kampe uden kickoff passeret eller med facit spørges der ikke om', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    await ehf.hentLive(SYNC, f, [kamp('r1-den-esp', NU + 60000), kamp('r1-den-esp', KO_DEN_ESP, { result: '1' })], NU);
    expect(f).not.toHaveBeenCalled();
  });
  it('fejler ÉT kald, kaster hele hentLive — en tavst udeladt kamp ville se slut ud og holde pulsen frisk (QC C)', async () => {
    const f = vi.fn(async (url, opt) => {
      if (opt.body.includes(ID(14))) return { ok: true, status: 200, text: async () => JSON.stringify(DEN_ESP) };
      return { ok: false, status: 500, text: async () => '' };
    });
    await expect(ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP), kamp('r1-hun-mne', KO_DEN_ESP)], NU)).rejects.toThrow(/500/);
  });
  it('kræver kampene', async () => {
    await expect(ehf.hentLive(SYNC, tickerFetch({}), undefined, NU)).rejects.toThrow(/kræver kampene/);
  });
});

describe('belastning: ét svar pr. kamp pr. kørsel', () => {
  it('hentFaerdige og hentLive i samme minut deler svaret (SVAR_TTL_MS) — ét kald', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    const k = [kamp('r1-den-esp', KO_DEN_ESP)];
    const nu = KO_DEN_ESP + 100 * 60000;
    await ehf.hentFaerdige(SYNC, f, k, nu);
    await ehf.hentLive(SYNC, f, k, nu + 5000);
    expect(f).toHaveBeenCalledTimes(1);
    // ...men næste minut er et nyt kald.
    await ehf.hentLive(SYNC, f, k, nu + SVAR_TTL_MS + 1);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('en fejl caches ikke — næste forsøg kalder igen', async () => {
    let n = 0;
    const f = vi.fn(async () => { n += 1; return n === 1 ? { ok: false, status: 502, text: async () => '' } : { ok: true, status: 200, text: async () => JSON.stringify(DEN_ESP) }; });
    const k = [kamp('r1-den-esp', KO_DEN_ESP)];
    await expect(ehf.hentLive(SYNC, f, k, KO_DEN_ESP + 60000)).rejects.toThrow(/502/);
    await expect(ehf.hentLive(SYNC, f, k, KO_DEN_ESP + 61000)).resolves.toMatchObject({ events: [{ home: 16 }] });
  });
  it('et svar over 5 MB afvises', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, text: async () => ' '.repeat(5 * 1024 * 1024 + 1) }));
    await expect(ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000)).rejects.toThrow(/loftet/);
  });
});

describe('opdagelse af hovedrunde- og knockout-id\'er', () => {
  const KO = Date.parse('2026-12-10T17:00:00Z');
  const hovedrunde = (h, a, iso = '2026-12-10T17:00:00Z') => {
    const d = JSON.parse(JSON.stringify(DEN_ESP));
    d.lineup.homeTeam.team.nationAbbreviation = h;
    d.lineup.guestTeam.team.nationAbbreviation = a;
    d.lineup.venue.date.utc = iso;
    return d;
  };
  it('prøver kandidaterne fra OPDAG_FRA, finder kampen på par + kickoff og bruger den', async () => {
    const f = tickerFetch((id) => (id === ID(OPDAG_FRA + 3) ? hovedrunde('DEN', 'NOR') : (id === ID(OPDAG_FRA + 1) ? hovedrunde('SWE', 'HUN') : undefined)));
    const { events } = await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 27 * 60000);
    expect(events).toMatchObject([{ sourceKey: 'r8-den-nor', home: 16, away: 11 }]);
    expect(kendtId(kamp('r8-den-nor', KO))).toBe(ID(OPDAG_FRA + 3));
    expect(kendtId(kamp('r8-swe-hun', KO))).toBe(ID(OPDAG_FRA + 1));
    // Aldrig et pinnet id som kandidat.
    for (const [, opt] of f.mock.calls) expect(Number(/matchID=\d{12}(\d{3})/.exec(opt.body)[1])).toBeGreaterThanOrEqual(OPDAG_FRA);
  });
  it('et forkert par på et kandidat-id bruges ikke — samme par med kickoff > 36 t heller ikke', async () => {
    const f = tickerFetch((id) => (id === ID(OPDAG_FRA) ? hovedrunde('DEN', 'NOR', '2026-12-20T17:00:00Z') : undefined));
    const { events } = await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 60000);
    expect(events).toEqual([]);
    expect(kendtId(kamp('r8-den-nor', KO))).toBeNull();
  });
  it(`højst OPDAG_PR_KOERSEL (${OPDAG_PR_KOERSEL}) kald pr. kørsel; tomme id'er prøves først igen efter OPDAG_IGEN_MS`, async () => {
    const f = tickerFetch(() => undefined);
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 60000);
    expect(f).toHaveBeenCalledTimes(OPDAG_PR_KOERSEL);
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 2 * 60000);
    expect(f).toHaveBeenCalledTimes(2 * OPDAG_PR_KOERSEL); // de NÆSTE kandidater
    const foer = f.mock.calls.length;
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + OPDAG_IGEN_MS);
    const ids = f.mock.calls.slice(foer).map(([, o]) => /matchID=(\d+)/.exec(o.body)[1]);
    expect(ids.every((id) => Number(id.slice(-3)) > OPDAG_FRA + 2 * OPDAG_PR_KOERSEL - 1)).toBe(true);
    const efter = f.mock.calls.length;
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 60000 + OPDAG_IGEN_MS + 1);
    expect(f.mock.calls.slice(efter).map(([, o]) => /matchID=(\d+)/.exec(o.body)[1])[0]).toBe(ID(OPDAG_FRA));
  });
  it('en fejl i opdagelsen vælter ikke kørslen (id\'et prøves igen)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(async () => ({ ok: false, status: 500, text: async () => '' }));
    await expect(ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 60000)).resolves.toEqual({ events: [], stadigIGang: new Set() });
  });
  it('ingen opdagelse, når alle kampe har et kendt id', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    await ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

// --- Kernen med den ÆGTE provider ------------------------------------------

function fakeDb(matchDocs, spil = {}) {
  const docs = new Map(Object.entries(matchDocs));
  const col = {
    async get() { return { docs: [...docs.entries()].map(([id, data]) => ({ id, data: () => data })) }; },
    doc: (id) => ({ __id: id }),
  };
  const alleOps = []; // [metode, id, felter] for hver batch-operation
  const spilSkrevet = [];
  return {
    _docs: docs,
    _ops: alleOps,
    _spilSkrevet: spilSkrevet,
    collection: () => ({
      doc: () => ({
        collection: () => col,
        async get() { return { exists: true, data: () => spil }; },
        async set(d) { spilSkrevet.push(d); },
      }),
    }),
    batch() {
      const ops = [];
      return {
        set(ref, data) { ops.push([ref.__id, data]); alleOps.push(['set', ref.__id, Object.keys(data).sort()]); },
        update(ref, data) { ops.push([ref.__id, data]); alleOps.push(['update', ref.__id, Object.keys(data).sort()]); },
        async commit() { for (const [id, d] of ops) docs.set(id, { ...docs.get(id), ...d }); },
      };
    },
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
const EM = SYNCED_GAMES.find((g) => g.gameId === 'hem2026-damer');

describe('kernen + EHF (den ægte SYNCED_GAMES-post)', () => {
  it('dame-EM synker med provider ehf', () => {
    expect(EM.provider).toBe('ehf');
    expect(PROVIDERS[EM.provider]).toBe(ehf);
  });
  it('syncResultsCore skriver TUR-GRE 24-22 fra tickeren', async () => {
    const db = fakeDb({ 'r1-tur-gre': { home: 'Tyrkiet', away: 'Grækenland', round: 1, kickoff: new Date(KO_TUR_GRE) } });
    const ud = await syncResultsCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(13)]: TUR_GRE }), nowMs: KO_TUR_GRE + 2 * 3600000,
    });
    expect(ud).toMatchObject({ updated: 1, rettede: ['r1-tur-gre'] });
    expect(db._docs.get('r1-tur-gre')).toMatchObject({ result: '1', homeGoals: 24, awayGoals: 22 });
  });
  it('syncLiveCore giver kampene videre til hentLive og skriver live på DEN-ESP', async () => {
    const db = fakeDb({ 'r1-den-esp': { home: 'Danmark', away: 'Spanien', round: 1, kickoff: new Date(KO_DEN_ESP) } });
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    const ud = await syncLiveCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(14)]: DEN_ESP }), nowMs: KO_DEN_ESP + 27 * 60000, only,
    });
    expect(ud).toMatchObject({ skrevet: 1 });
    expect(db._docs.get('r1-den-esp').live).toMatchObject({ home: 16, away: 11, status: 'foerste' });
  });
});

// --- Rettelser efter Security og QC på koden (3/12 2026) --------------------

describe('fjendtlige værdier fra kilden (Security a/b)', () => {
  it('mål uden for 0..99 gør fasen ubrugelig — intet facit og ingen live-stilling', async () => {
    for (const [h, a] of [[-7, 22], [24, 1e15], [24.5, 22], [100, 22]]) {
      const d = medFaser(TUR_GRE, [[74, '2nd half ended', h, a], [86, 'Match ended', h, a]]);
      expect(facitAfTicker(laesTicker(d), { knockout: false }), `${h}-${a}`).toBeNull();
    }
    const live = medFaser(DEN_ESP, [[71, '1st Half', 0, 0], [0, 'current', -1, 11]], { state: 1, phase: '1st Half' });
    const { events, stadigIGang } = await ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: live }), [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000);
    expect(events).toEqual([]);
    expect(stadigIGang.has('r1-den-esp')).toBe(true); // i gang — bare uden brugbar stilling
  });
  it('ikke-strenge (fx {toString:1}) i navne, phase og holdkoder vælter intet', async () => {
    const gift = { toString: 1 };
    const d = medFaser(TUR_GRE, [[74, gift, 24, 22], [86, 'Match ended', 24, 22]], { phase: gift });
    d.lineup.venue.date.utc = gift;
    expect(() => laesTicker(d)).not.toThrow();
    const d2 = JSON.parse(JSON.stringify(TUR_GRE));
    d2.lineup.homeTeam.team.nationAbbreviation = 7;
    expect(laesTicker(d2).par).toBeNull();
    expect(vores(gift)).toBe('');
    // ...og en giftig kamp koster ikke de andres facit.
    const giftig = JSON.parse(JSON.stringify(TUR_GRE));
    giftig.events[0].phaseScores[0].name = gift;
    giftig.livescores[0].matchStats.phase = gift;
    const ud = await ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: giftig }), [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 2 * 3600000);
    expect(ud).toMatchObject([{ homeGoals: 24, awayGoals: 22 }]);
  });
  it('content-length over loftet afvises FØR svaret læses', async () => {
    const tekstFn = vi.fn(async () => JSON.stringify(DEN_ESP));
    const f = vi.fn(async () => ({ ok: true, status: 200, headers: { get: (h) => (h === 'content-length' ? String(5 * 1024 * 1024 + 1) : null) }, text: tekstFn }));
    await expect(ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000)).rejects.toThrow(/loftet/);
    expect(tekstFn).not.toHaveBeenCalled();
  });
});

describe('pausen og «slut» (QC)', () => {
  it('state 2 UDEN fase 86 er stadig i gang — kun «Match ended» er slut', () => {
    const d = medFaser(DEN_ESP, [[71, '1st Half', 0, 0], [72, '1st half ended', 15, 12], [0, 'current', 15, 12]], { state: 2, phase: 'Half time' });
    expect(iGang(laesTicker(d))).toBe(true);
    expect(liveStatusAf(laesTicker(d))).toBe('pause');
    // ...og giver intet facit.
    expect(facitAfTicker(laesTicker(d), { knockout: false })).toBeNull();
  });
  it('et svar, der ikke passer på dokumentet, holder kampen I GANG i live — aldrig et falsk «Slut»', async () => {
    const andet = JSON.parse(JSON.stringify(DEN_ESP));
    andet.lineup.guestTeam.team.nationAbbreviation = 'NOR';
    const { events, stadigIGang } = await ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: andet }), [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000);
    expect(events).toEqual([]);
    expect([...stadigIGang]).toEqual(['r1-den-esp']);
  });
});

describe('facit isoleret pr. kamp (QC)', () => {
  // 3 t efter TUR-GRE: SLO-ISL (kickoff en time senere) er da 2 t gammel og
  // over FOERSTE_FACIT_MIN — ellers blev den aldrig spurgt, og testen
  // prøvede ingen isolation (TM-mutant overlevede, 3/12 2026).
  const NU = KO_TUR_GRE + 3 * 3600000;
  const kampe = [kamp('r1-tur-gre', KO_TUR_GRE), kamp('r1-slo-isl', Date.parse('2026-12-03T16:30:00Z'))];
  it('én kamps fejl koster ikke den andens facit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(async (url, opt) => (opt.body.includes(ID(13))
      ? { ok: true, status: 200, text: async () => JSON.stringify(TUR_GRE) }
      : { ok: false, status: 500, text: async () => '' }));
    expect(await ehf.hentFaerdige(SYNC, f, kampe, NU)).toMatchObject([{ sourceKey: 'r1-tur-gre', homeGoals: 24 }]);
    expect(f).toHaveBeenCalledTimes(2); // begge kampe blev faktisk spurgt
  });
  it('fejler ALLE, kastes der (minut-kortet bliver rødt, ikke «0 nye facit»)', async () => {
    await expect(ehf.hentFaerdige(SYNC, tickerFetch({}, { status: 503 }), kampe, NU)).rejects.toThrow(/503/);
  });
});

describe('opdagelsens backoff og glemsel (Security 2/e, QC 3)', () => {
  const KO = Date.parse('2026-12-10T17:00:00Z');
  const hr = (h, a) => { const d = JSON.parse(JSON.stringify(DEN_ESP)); d.lineup.homeTeam.team.nationAbbreviation = h; d.lineup.guestTeam.team.nationAbbreviation = a; d.lineup.venue.date.utc = '2026-12-10T17:00:00Z'; return d; };
  it('en fejlet probe prøves først igen efter OPDAG_FEJL_IGEN_MS — og kun én opdagelse pr. kørsel', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(async () => ({ ok: false, status: 500, text: async () => '' }));
    const k = [kamp('r8-den-nor', KO)];
    await ehf.hentFaerdige(SYNC, f, [kamp('r8-den-nor', KO - 2 * 3600000)], KO);
    await ehf.hentLive(SYNC, f, k, KO + 1000); // samme kørsel: ingen ny opdagelse
    expect(f).toHaveBeenCalledTimes(OPDAG_PR_KOERSEL);
    const foer = f.mock.calls.length;
    await ehf.hentLive(SYNC, f, k, KO + OPDAG_FEJL_IGEN_MS - 1);
    // De fejlede venter; de NÆSTE kandidater prøves.
    expect(f.mock.calls.slice(foer).map(([, o]) => Number(/(\d{3})&/.exec(o.body)[1]))[0]).toBe(OPDAG_FRA + OPDAG_PR_KOERSEL);
    const efter = f.mock.calls.length;
    // Næste kørsel (ét minut efter backoff'en for første hold): de første er tilbage.
    await ehf.hentLive(SYNC, f, k, KO + OPDAG_FEJL_IGEN_MS + 60000);
    expect(f.mock.calls.slice(efter).map(([, o]) => Number(/(\d{3})&/.exec(o.body)[1]))[0]).toBe(OPDAG_FRA);
  });
  it('et opdaget id, der skifter hold, glemmes og genopdages', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let hold = ['NOR', 'DEN'];
    const f = tickerFetch((id) => (id === ID(OPDAG_FRA) ? hr(...hold) : undefined));
    await ehf.hentLive(SYNC, f, [kamp('r15-nor-den', KO)], KO + 60000);
    expect(kendtId(kamp('r15-nor-den', KO))).toBe(ID(OPDAG_FRA));
    hold = ['FRA', 'HUN'];
    await ehf.hentLive(SYNC, f, [kamp('r15-nor-den', KO)], KO + 2 * 60000);
    expect(kendtId(kamp('r15-nor-den', KO))).toBeNull();
    await ehf.hentLive(SYNC, f, [kamp('r15-fra-hun', KO)], KO + 3 * 60000);
    expect(kendtId(kamp('r15-fra-hun', KO))).toBe(ID(OPDAG_FRA));
  });
  it('et PINNET id glemmes aldrig, selv om svaret ikke passer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const andet = JSON.parse(JSON.stringify(TUR_GRE));
    andet.lineup.guestTeam.team.nationAbbreviation = 'ESP';
    await ehf.hentFaerdige(SYNC, tickerFetch({ [ID(13)]: andet }), [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 2 * 3600000);
    expect(kendtId(kamp('r1-tur-gre', KO_TUR_GRE))).toBe(ID(13));
  });
  it('svar-cachen smider udløbne svar ud (QC: 2-3 MB pr. svar, instansen lever hele turneringen)', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP, [ID(13)]: TUR_GRE });
    await ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP + 60000);
    expect(_cacheStoerrelse()).toBe(1);
    await ehf.hentLive(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], KO_DEN_ESP + 60000 + SVAR_TTL_MS);
    expect(_cacheStoerrelse()).toBe(1);
  });
});

// --- Test Manager: lukker mutanter, der overlevede -----------------------------
describe('TM: overlevende mutanter', () => {
  const NU = KO_DEN_ESP + 27 * 60000;
  const iGangFase = (state, faser, phase = 'x') => laesTicker(medFaser(DEN_ESP, faser, { state, phase }));

  // Første linje VENDT BEVIDST efter QC på koden: «slut» er KUN fase 86 —
  // pausens state er ikke set, og var den 2, gik live-tavs-alarmen hver kampdag.
  it('iGang: state 2 uden 86 ER i gang (pausen); 86 med state 1 er IKKE i gang; state 1 uden fase 71 ER i gang', () => {
    expect(iGang(iGangFase(2, [[71, '1st Half', 0, 0], [0, 'current', 5, 5]]))).toBe(true);
    expect(iGang(iGangFase(2, [[0, 'current', 5, 5]]))).toBe(false); // ikke startet: hverken state 1 eller fase 71
    expect(iGang(iGangFase(1, [[71, '1st Half', 0, 0], [86, 'Match ended', 30, 20], [0, 'current', 30, 20]]))).toBe(false);
    expect(iGang(iGangFase(1, [[0, 'current', 1, 0]]))).toBe(true);
  });
  it('i gang uden brugbar stilling (ingen fase 0) er i stadigIGang, men uden event', async () => {
    const d = medFaser(DEN_ESP, [[71, '1st Half', 0, 0]], { state: 1, phase: '1st Half' });
    const { events, stadigIGang } = await ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: d }), [kamp('r1-den-esp', KO_DEN_ESP)], NU);
    expect(events).toEqual([]);
    expect(stadigIGang).toEqual(new Set(['r1-den-esp']));
  });
  // stadigIGang VENDT BEVIDST efter Security på koden: et svar, der ikke
  // passer, siger INTET om kampen — fraværet ville ellers give et falsk «Slut».
  it('hentLive: et pinnet id, hvis lineup ikke passer, skriver ingen stilling — og kampen regnes stadig i gang', async () => {
    const d = JSON.parse(JSON.stringify(DEN_ESP));
    d.lineup.guestTeam.team.nationAbbreviation = 'NOR';
    const { events, stadigIGang } = await ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: d }), [kamp('r1-den-esp', KO_DEN_ESP)], NU);
    expect(events).toEqual([]);
    expect(stadigIGang).toEqual(new Set(['r1-den-esp']));
  });
  it('hentFaerdige: grænserne er 80 min og 3 døgn (bogstavelige tal)', async () => {
    const f = tickerFetch({ [ID(13)]: TUR_GRE });
    await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 79 * 60000);
    expect(f).not.toHaveBeenCalled();
    await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 80 * 60000);
    expect(f).toHaveBeenCalledTimes(1);
    _nulstil();
    await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 3 * 86400000);
    expect(f).toHaveBeenCalledTimes(2);
    _nulstil();
    await ehf.hentFaerdige(SYNC, f, [kamp('r1-tur-gre', KO_TUR_GRE)], KO_TUR_GRE + 3 * 86400000 + 60000);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('hentLive: kickoff præcis nu er med', async () => {
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    await ehf.hentLive(SYNC, f, [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('kickoff-afstand: præcis 36 t passer, 36 t + 1 ms gør ikke (kendtId)', () => {
    expect(kendtId(kamp('r1-den-esp', KO_DEN_ESP + 36 * 3600000))).toBe(ID(14));
    expect(kendtId(kamp('r1-den-esp', KO_DEN_ESP + 36 * 3600000 + 1))).toBeNull();
  });
  it('opdagelse: kandidaterne er præcis 037-080 (44), i rækkefølge', async () => {
    const KO = Date.parse('2026-12-10T17:00:00Z');
    const f = tickerFetch(() => undefined);
    for (let i = 1; i <= 5; i += 1) await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + i * 60000);
    const ids = f.mock.calls.map(([, o]) => Number(/matchID=\d{12}(\d{3})/.exec(o.body)[1]));
    expect(ids).toEqual(Array.from({ length: 44 }, (_, i) => 37 + i));
  });
  it('opdagelse: et fundet id spørges ikke om igen som kandidat', async () => {
    const KO = Date.parse('2026-12-10T17:00:00Z');
    const g = tickerFetch((id) => {
      if (id !== ID(37)) return undefined;
      const d = JSON.parse(JSON.stringify(DEN_ESP));
      d.lineup.homeTeam.team.nationAbbreviation = 'SWE'; d.lineup.guestTeam.team.nationAbbreviation = 'HUN';
      d.lineup.venue.date.utc = '2026-12-10T17:00:00Z';
      return d;
    });
    const kampe = [kamp('r8-den-nor', KO), kamp('r8-swe-hun', KO)];
    await ehf.hentLive(SYNC, g, kampe, KO + 60000);
    await ehf.hentLive(SYNC, g, kampe, KO + 3 * 60000);
    const mod37 = g.mock.calls.filter(([, o]) => o.body.includes('matchID=' + ID(37)));
    // 1. kørsel: opdagelse (1). 2. kørsel: kun live-hentningen af swe-hun (1) — IKKE også som kandidat.
    expect(mod37.length).toBe(2);
    // Kvoten: 1. kørsel tog 037-048 (037 fundet, 038-048 tomme) — 2. kørsel skal tage 049-060, ikke bruge en plads på 037.
    expect(g.mock.calls.some(([, o]) => o.body.includes('matchID=' + ID(60)))).toBe(true);
  });
  it('opdagelse: præcis 12 kald i første kørsel (bogstaveligt tal)', async () => {
    const KO = Date.parse('2026-12-10T17:00:00Z');
    const f = tickerFetch(() => undefined);
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', KO)], KO + 60000);
    expect(f).toHaveBeenCalledTimes(12);
  });
  it('live-status aflæses af phase alene, når faserne mangler', () => {
    const st = (phase) => liveStatusAf(laesTicker(medFaser(DEN_ESP, [[0, 'current', 3, 2]], { state: 1, phase })));
    expect(st('1st Half')).toBe('foerste');
    expect(st('2nd Half')).toBe('anden');
    expect(st('Half time')).toBe('pause');
    expect(st('Break')).toBe('pause');
  });
  it('knockout: 74 uafgjort og 86 uafgjort (men forskellig) → intet facit', () => {
    const t = laesTicker(medFaser(TUR_GRE, [[74, '2nd half ended', 28, 28], [75, 'Extra time 1', 28, 28], [86, 'Match ended', 30, 30]]));
    expect(facitAfTicker(t, { knockout: true })).toBeNull();
  });
  it('syncLiveCore giver nowMs videre: kickoff i fremtiden set fra nowMs → intet kald (uafhængigt af vægurets tid)', async () => {
    const db = fakeDb({ 'r1-den-esp': { home: 'Danmark', away: 'Spanien', round: 1, kickoff: new Date(KO_DEN_ESP) } });
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    const f = tickerFetch({ [ID(14)]: DEN_ESP });
    await syncLiveCore(db, FV, { gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn: f, nowMs: KO_DEN_ESP - 60000, only });
    expect(f).not.toHaveBeenCalled();
  });
  it('svar uden events (men med livescores) kaster', async () => {
    await expect(ehf.hentLive(SYNC, tickerFetch({ [ID(14)]: { lineup: {}, livescores: [] } }), [kamp('r1-den-esp', KO_DEN_ESP)], NU)).rejects.toThrow(/formatet/);
  });
});

// ---------------------------------------------------------------------------
// KAMPUR OG SIDSTE MÅL (ejerens ønske 3/12 2026: «skrive tiden fra kampen» og
// «sidste målscorer»).
// ---------------------------------------------------------------------------
describe('minutAf — kampuret som påbegyndt minut', () => {
  it('minutter:sekunder, også uden nulpolstring ("2:5" er 125 s → 3, ikke 2:50 → 3 ved et uheld)', () => {
    expect(minutAf('19:54')).toBe(20);
    expect(minutAf('20:00')).toBe(20);
    expect(minutAf('20:01')).toBe(21);
    expect(minutAf('2:5')).toBe(3);
    expect(minutAf('2:0')).toBe(2); // "2:0" er 120 s (som "60:0" i tickeren) — ikke 2:00-misforstået som 2,0 min + 1
    expect(minutAf('0:00')).toBe(1);
    expect(minutAf(' 32:8 ')).toBe(33);
  });
  it('loftet er 80 minutter (to gange forlænget), og grænsen er bogstavelig', () => {
    expect(MAKS_KAMPUR_MIN).toBe(80);
    expect(minutAf('80:00')).toBe(80);
    expect(minutAf('79:01')).toBe(80);
    expect(minutAf('80:01')).toBeNull();
  });
  it('alt andet end mm:ss er intet minut', () => {
    for (const v of ['-', '', '12:60', '12', '1234:00', '12:345', 'ab:cd', null, undefined, 1200, { toString: () => '12:00' }]) {
      expect(minutAf(v)).toBeNull();
    }
  });
});

describe('sidste målscorer', () => {
  const NU = KO_HUN_MNE + 24 * 60000;
  const kopi = () => JSON.parse(JSON.stringify(HUN_MNE_LIVE));
  // _nulstil først: svar-cachen deler et svar i 30 s, og testene her spørger
  // flere gange om samme id med ændrede svar.
  const live = async (d, docId = 'r1-hun-mne') => (_nulstil(), await ehf.hentLive(SYNC, tickerFetch({ [ID(2)]: d }), [kamp(docId, KO_HUN_MNE)], NU)).events[0];

  it('ægte svar ved 19:54: 9-11, 20. minut, Matea Šošo for Montenegro (ude)', async () => {
    const ev = await live(HUN_MNE_LIVE);
    expect(ev).toMatchObject({ home: 9, away: 11, status: 'foerste', minut: 20 });
    expect(ev.sidsteMaal).toEqual({ navn: 'Matea Šošo', side: 'away', minut: 20, home: 9, away: 11, loeb: 1 });
  });
  it('vendt dokument: siden og stillingen følger dokumentet', async () => {
    const ev = await live(HUN_MNE_LIVE, 'r1-mne-hun');
    expect(ev).toMatchObject({ home: 11, away: 9 });
    expect(ev.sidsteMaal).toEqual({ navn: 'Matea Šošo', side: 'home', minut: 20, home: 11, away: 9, loeb: 1 });
  });
  it('en skygge uden action og en «TO»-forløber med næste scorers navn vælges ALDRIG (QC B1)', async () => {
    // Mønstret fra TUR-GRE: order 167 «TO, GOAL, 16-15, Gökdemir (TUR)» lå
    // lige før 168 «SHOT, GOAL, 17-15, Gökdemir» — men 16-15 var GRE's mål.
    // Her: en HUN-forløber på 9-11 med størst order. Valgtes den, stod der
    // «Horváth (Ungarn)» under et mål, Montenegro scorede.
    const d = kopi();
    const forloeber = JSON.parse(JSON.stringify(d.events[0].actions.action.find((x) => x.order === 71)));
    Object.assign(forloeber, { order: 99, action: 'TO', result: 'GOAL', scoreH: 9, scoreA: 11, when: '19:58' });
    const skygge = { ...JSON.parse(JSON.stringify(forloeber)), order: 100 };
    delete skygge.action;
    d.events[0].actions.action.push(forloeber, skygge);
    expect((await live(d)).sidsteMaal).toMatchObject({ navn: 'Matea Šošo', side: 'away' });
  });
  it('største order vinder, ikke listens rækkefølge', async () => {
    const d = kopi();
    d.events[0].actions.action.reverse();
    expect((await live(d)).sidsteMaal).toMatchObject({ navn: 'Matea Šošo' });
  });
  it('målets stilling skal være PRÆCIS stillingen — begge sider, ikke summen', async () => {
    const d = kopi();
    // Hændelserne halter: seneste mål står på 9-10, stillingen siger 9-11.
    d.events[0].actions.action = d.events[0].actions.action.filter((x) => x.order !== 75);
    expect((await live(d)).sidsteMaal).toBeNull();
    // Samme sum, byttede sider: 11-9 ≠ 9-11.
    const e = kopi();
    const m = e.events[0].actions.action.find((x) => x.order === 75);
    Object.assign(m, { scoreH: 11, scoreA: 9 });
    expect((await live(e)).sidsteMaal).toBeNull();
  });
  it('scoreren er atleten med rollen SCR, ikke den første (assisten kan stå først)', async () => {
    const d = kopi();
    const m = d.events[0].actions.action.find((x) => x.order === 75);
    const atl = m.competitor[0].composition.athlete;
    atl.unshift({ role: 'ASSIST', description: { givenName: 'Assist', familyName: 'Spiller' } });
    expect((await live(d)).sidsteMaal.navn).toBe('Matea Šošo');
    // Uden en SCR er der ingen scorer — og så intet sidste mål.
    for (const a of atl) if (a.role === 'SCR') a.role = 'GK';
    expect((await live(d)).sidsteMaal).toBeNull();
  });
  it('et hold, der ikke er i kampen, eller et minut, der ikke kan læses → intet sidste mål', async () => {
    const d = kopi();
    d.events[0].actions.action.find((x) => x.order === 75).competitor[0].organisation = 'NOR';
    expect((await live(d)).sidsteMaal).toBeNull();
    const e = kopi();
    e.events[0].actions.action.find((x) => x.order === 75).when = '-';
    expect((await live(e)).sidsteMaal).toBeNull();
  });
  it('navnet: kun strenge, trimmet og klippet til 40 tegn', async () => {
    expect(MAKS_NAVN).toBe(40);
    const d = kopi();
    const ds = d.events[0].actions.action.find((x) => x.order === 75).competitor[0].composition.athlete.find((a) => a.role === 'SCR').description;
    ds.givenName = ` ${'x'.repeat(60)} `;
    expect((await live(d)).sidsteMaal.navn).toBe('x'.repeat(40));
    ds.givenName = { toString: () => 'Ondsindet' };
    ds.familyName = ' Šošo ';
    expect((await live(d)).sidsteMaal.navn).toBe('Šošo');
    ds.familyName = 7;
    expect((await live(d)).sidsteMaal).toBeNull();
  });
  it('mål uden for 0..99 fra kilden giver intet sidste mål', () => {
    const t = laesTicker(HUN_MNE_LIVE);
    t.sidste = { ...t.sidste, scoreH: -1 };
    expect(sidsteMaalAf(t, 'lige', -1, 11)).toBeNull();
  });
  it('pausen: intet minut (uret står stille, kortet siger «ved pausen»), men sidste mål består', async () => {
    const d = kopi();
    d.livescores[0].matchStats = { time: '30:00', phase: 'Half time', state: 1 };
    const ev = await live(d);
    expect(ev.status).toBe('pause');
    expect(ev.minut).toBeNull();
    expect(ev.sidsteMaal).toMatchObject({ navn: 'Matea Šošo' });
  });
  it('forlænget spilletid (status ukendt) beholder sit minut — uret løber jo', async () => {
    const d = kopi();
    d.livescores[0].matchStats = { time: '63:12', phase: 'Extra time 1st half', state: 1 };
    // Begge halvlege spillet (72-74), så fase-fallbacken ikke gætter «foerste».
    d.events[0].phaseScores.push(
      { periodId: 72, name: '1st half ended', scoreA: 9, scoreB: 11 },
      { periodId: 73, name: '2nd Half', scoreA: 9, scoreB: 11 },
      { periodId: 74, name: '2nd half ended', scoreA: 9, scoreB: 11 },
    );
    const ev = await live(d);
    expect(ev.status).toBe('ukendt');
    expect(ev.minut).toBe(64);
  });
  it('begge nøgler står ALTID på eventet, også som null (kernen fletter med merge)', async () => {
    const d = kopi();
    d.livescores[0].matchStats.time = 'nonsens';
    d.events[0].actions.action = [];
    const ev = await live(d);
    expect(Object.prototype.hasOwnProperty.call(ev, 'minut')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(ev, 'sidsteMaal')).toBe(true);
    expect(ev.minut).toBeNull();
    expect(ev.sidsteMaal).toBeNull();
  });
  it('evne-markøren: kun EHF har kampur', () => {
    expect(ehf.kampur).toBe(true);
    expect(Object.entries(PROVIDERS).filter(([, p]) => p.kampur === true).map(([k]) => k)).toEqual(['ehf']);
  });
});

// --- Kernens skrivning af kampur og sidste mål ------------------------------
//
// Firestores merge FLETTER map-felter dybt: et underfelt, der ikke skrives
// med, bliver stående. Den delte fakeDb ovenfor erstatter hele `live`, og den
// kan derfor ikke se Quality Controls fund B2 — her flettes som Firestore.
function fletDb(matchDocs) {
  const db = fakeDb(matchDocs);
  const docs = db._docs;
  const flet = (gl, ny) => {
    const ud = { ...(gl || {}) };
    for (const [k, v] of Object.entries(ny)) {
      ud[k] = v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && k === 'live'
        ? { ...(gl?.[k] || {}), ...v } : v;
    }
    return ud;
  };
  db.batch = () => {
    const ops = [];
    return {
      set(ref, data, opt) { expect(opt).toEqual({ merge: true }); ops.push([ref.__id, data]); },
      update(ref, data) { ops.push([ref.__id, data]); },
      async commit() { for (const [id, d] of ops) docs.set(id, flet(docs.get(id), d)); },
    };
  };
  return db;
}

describe('kernen skriver kampur og sidste mål (EHF)', () => {
  const DOC = 'r1-hun-mne';
  const NU = KO_HUN_MNE + 24 * 60000;
  const grund = { home: 'Ungarn', away: 'Montenegro', round: 1, kickoff: new Date(KO_HUN_MNE) };
  const MAAL = { navn: 'Matea Šošo', side: 'away', minut: 20, home: 9, away: 11, loeb: 1 };
  const koer = async (db, svar, nowMs = NU) => {
    _nulstil();
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    return syncLiveCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(2)]: svar }), nowMs, only,
    });
  };
  const kopi = () => JSON.parse(JSON.stringify(HUN_MNE_LIVE));

  it('første skrivning: stilling, minut og sidste mål', async () => {
    const db = fletDb({ [DOC]: { ...grund } });
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live).toEqual({
      home: 9, away: 11, status: 'foerste', statusRaw: '1st Half 1', at: NU, minut: 20, sidsteMaal: MAAL,
    });
  });
  it('samme stilling, samme minut, samme mål → INGEN skrivning (hver skrivning koster en læsning pr. klient)', async () => {
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'foerste', statusRaw: 'x', at: 1, minut: 20, sidsteMaal: { ...MAAL } } } });
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 0 });
  });
  it('kun minuttet flytter sig → skrives, men `at` (stillingens alder) står', async () => {
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'foerste', statusRaw: 'x', at: 1, minut: 19, sidsteMaal: { ...MAAL } } } });
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live).toMatchObject({ minut: 20, at: 1 });
  });
  it('kun det sidste mål flytter sig (fx scorerens navn rettet) → skrives', async () => {
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'foerste', statusRaw: 'x', at: 1, minut: 20, sidsteMaal: { ...MAAL, navn: 'M. Šošo' } } } });
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live.sidsteMaal).toEqual(MAAL);
  });
  it('B2: halter hændelserne efter stillingen, SLETTES den forrige scorer — den står ikke under det nye tal', async () => {
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 10, status: 'foerste', statusRaw: 'x', at: 1, minut: 19, sidsteMaal: { navn: 'Fanni Horváth', side: 'home', minut: 19, home: 9, away: 10 } } } });
    const d = kopi();
    d.events[0].actions.action = d.events[0].actions.action.filter((x) => x.order !== 75);
    await koer(db, d);
    const l = db._docs.get(DOC).live;
    expect(l).toMatchObject({ home: 9, away: 11 });
    expect(l.sidsteMaal).toBeNull();
  });
  it('B2: i pausen skrives minuttet som null — et gammelt «20′» bliver ikke stående', async () => {
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'foerste', statusRaw: 'x', at: 1, minut: 20, sidsteMaal: { ...MAAL } } } });
    const d = kopi();
    d.livescores[0].matchStats = { time: '30:00', phase: 'Half time', state: 1 };
    expect(await koer(db, d)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live).toMatchObject({ status: 'pause', minut: null, sidsteMaal: MAAL });
    // Og pausen falder til ro: minuttet er null i begge, så næste minut skrives intet.
    expect(await koer(db, d, NU + 60000)).toMatchObject({ skrevet: 0 });
  });
});

describe('slutfløjt bevarer kampuret og sidste mål (QC, P2 server-side)', () => {
  it('TUR-GRE «Match ended» uden facit: status slut, minut og sidste mål står — kortet viser «ved slutfløjt» og en dæmpet linje', async () => {
    const MAAL = { navn: 'Erika Zeneli', side: 'away', minut: 60, home: 24, away: 22 };
    const db = fletDb({
      'r1-tur-gre': {
        home: 'Tyrkiet', away: 'Grækenland', round: 1, kickoff: new Date(KO_TUR_GRE),
        live: { home: 24, away: 22, status: 'anden', statusRaw: 'x', at: 7, minut: 60, sidsteMaal: { ...MAAL } },
      },
    });
    _nulstil();
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    const ud = await syncLiveCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(13)]: TUR_GRE }), nowMs: KO_TUR_GRE + 100 * 60000, only,
    });
    expect(ud).toMatchObject({ sluttet: 1 });
    expect(db._docs.get('r1-tur-gre').live).toEqual({
      home: 24, away: 22, status: 'slut', statusRaw: 'x', at: 7, minut: 60, sidsteMaal: MAAL,
    });
  });
});

describe('rentNavn — fjendtlige navne fra kilden (Security f/g)', () => {
  const { rentNavn } = require('./ehf');
  it('ensomt surrogat gøres helt (ellers faldt hele spillets live-batch)', () => {
    const n = rentNavn('Matea\ud800');
    expect(n).toBe('Matea�');
    expect(n.isWellFormed()).toBe(true);
  });
  it('klip på kodepunkter deler aldrig et tegn', () => {
    const n = rentNavn(`${'x'.repeat(39)}😀😀`);
    expect(Array.from(n)).toHaveLength(40);
    expect(n.isWellFormed()).toBe(true);
    expect(n.endsWith('😀')).toBe(true);
  });
  it('bidi-, usynlige, kontrol- og linjeskift-tegn fjernes; mellemrum samles', () => {
    expect(rentNavn('Ma\u202Etea\u200B  Šo\nšo\0')).toBe('Matea Šošo');
    expect(rentNavn('A\u2028B\u2029C\u2066D\u2069')).toBe('ABCD');
  });
  it('uden et bogstav tilbage er det intet navn', () => {
    for (const s of ['\u200B', '  ', '123', '\u202E\u202C', '', null, { toString: () => 'x' }]) expect(rentNavn(s)).toBe('');
  });
  it('end-to-end: et usynligt navn giver intet sidste mål — ikke «20′  (Montenegro)»', async () => {
    _nulstil();
    const d = JSON.parse(JSON.stringify(HUN_MNE_LIVE));
    const ds = d.events[0].actions.action.find((x) => x.order === 75).competitor[0].composition.athlete.find((a) => a.role === 'SCR').description;
    ds.givenName = '\u200B';
    ds.familyName = '\u200B';
    const { events } = await ehf.hentLive(SYNC, tickerFetch({ [ID(2)]: d }), [kamp('r1-hun-mne', KO_HUN_MNE)], KO_HUN_MNE + 24 * 60000);
    expect(events[0].sidsteMaal).toBeNull();
  });
  it('end-to-end: et ensomt surrogat i det RÅ svar (JSON-escape) ender velformet', async () => {
    _nulstil();
    const raa = JSON.stringify(HUN_MNE_LIVE).replaceAll('"familyName":"Šošo"', '"familyName":"Šošo\\ud800"');
    expect(raa).toContain('\\ud800');
    const { events } = await ehf.hentLive(SYNC, tickerFetch({ [ID(2)]: raa }), [kamp('r1-hun-mne', KO_HUN_MNE)], KO_HUN_MNE + 24 * 60000);
    expect(events[0].sidsteMaal.navn).toBe('Matea Šošo�');
  });
});

// ---------------------------------------------------------------------------
// LØBET («Danmark har scoret 4 i træk») — ejerens ønske 3/12 2026 efter
// Spilførers forslag. Kun af en ubrudt kæde, og løb og scorer af SAMME mål.
// ---------------------------------------------------------------------------
describe('løbet på sidste mål', () => {
  const NU = KO_HUN_MNE + 24 * 60000;
  const SKABELON = HUN_MNE_LIVE.events[0].actions.action.find((x) => x.order === 75);
  const HOLD = { H: 'HUN', A: 'MNE' };
  /** Et svar, hvis mål er præcis sekvensen af sider ('H'/'A'), stilling og fase efter sidste mål. */
  function medSider(sider, { tweak } = {}) {
    const d = JSON.parse(JSON.stringify(HUN_MNE_LIVE));
    let h = 0;
    let a = 0;
    const maal = [...sider].map((s, i) => {
      if (s === 'H') h += 1; else a += 1;
      const x = JSON.parse(JSON.stringify(SKABELON));
      Object.assign(x, { order: 1000 + 10 * i, scoreH: h, scoreA: a, when: `${Math.min(i + 1, 59)}:00` });
      x.competitor[0].organisation = HOLD[s];
      return x;
    });
    d.events[0].actions.action = maal;
    d.events[0].phaseScores = [{ periodId: 71, name: '1st Half', scoreA: 0, scoreB: 0 }, { periodId: 0, name: 'current', scoreA: h, scoreB: a }];
    if (tweak) tweak(maal, d);
    return d;
  }
  const live = async (d, docId = 'r1-hun-mne') => (_nulstil(), (await ehf.hentLive(SYNC, tickerFetch({ [ID(2)]: d }), [kamp(docId, KO_HUN_MNE)], NU)).events[0]);

  it('ægte svar ved 19:54 (20 mål, kæden ubrudt fra 0-0): Montenegros 11. mål er ét i træk', async () => {
    expect(rigtigeMaal(HUN_MNE_LIVE)).toHaveLength(20);
    expect((await live(HUN_MNE_LIVE)).sidsteMaal.loeb).toBe(1);
  });
  it('tæller sidste holds mål i træk bagfra', async () => {
    expect((await live(medSider('HAHHAAAA'))).sidsteMaal).toMatchObject({ side: 'away', loeb: 4, home: 3, away: 5 });
    expect((await live(medSider('AAAH'))).sidsteMaal).toMatchObject({ side: 'home', loeb: 1 });
    expect((await live(medSider('HHHHHH'))).sidsteMaal).toMatchObject({ side: 'home', loeb: 6 });
    expect((await live(medSider('A'))).sidsteMaal).toMatchObject({ loeb: 1 });
  });
  it('vendt dokument: løbet er et rent tal — holdet følger sidsteMaal.side', async () => {
    expect((await live(medSider('HAAA'), 'r1-mne-hun')).sidsteMaal).toMatchObject({ side: 'home', loeb: 3, home: 3, away: 1 });
  });
  it('listens rækkefølge er ligegyldig — order afgør', async () => {
    expect((await live(medSider('HAAA', { tweak: (m) => m.reverse() }))).sidsteMaal.loeb).toBe(3);
  });
  it('et manglende mål i kæden → intet løb (men scoreren står)', async () => {
    const ev = await live(medSider('HAAA', { tweak: (m) => m.splice(1, 1) }));
    expect(ev.sidsteMaal).toMatchObject({ navn: 'Matea Šošo', loeb: null });
  });
  it('et dubleret mål (samme stilling to gange) → intet løb', async () => {
    const ev = await live(medSider('HAAA', { tweak: (m) => m.splice(2, 0, { ...m[1], order: m[1].order + 5 }) }));
    expect(ev.sidsteMaal.loeb).toBeNull();
  });
  it('to mål med samme order → intet løb (sortering og «sidste» kunne være uenige)', async () => {
    const ev = await live(medSider('HAAA', { tweak: (m) => { m[2].order = m[1].order; } }));
    expect(ev.sidsteMaal.loeb).toBeNull();
  });
  it('kæden skal starte i 0-0 — en beskåret liste giver scoreren, men intet løb', async () => {
    // Første mål fjernet: listen starter i 1-1, men sidste mål (1-3) passer stadig på stillingen.
    const ev = await live(medSider('HAAA', { tweak: (m) => m.shift() }));
    expect(ev.sidsteMaal).toMatchObject({ navn: 'Matea Šošo', home: 1, away: 3, loeb: null });
  });
  it('K1: stillingens trin og scorerens hold uenige → intet løb, aldrig «4 i træk · seneste [modstander]»', async () => {
    const ev = await live(medSider('HAAAA', { tweak: (m) => { m[4].competitor[0].organisation = 'HUN'; } }));
    // Scoreren er nu ungarsk (siden følger organisationen), men stillingen steg på MNE's side.
    expect(ev.sidsteMaal).toMatchObject({ side: 'home', loeb: null });
  });
  it('loebAf kræver, at kædens sidste led ER det viste mål', () => {
    const t = laesTicker(medSider('HAAA'));
    expect(loebAf(t, 1, 3)).toBe(3);
    expect(loebAf({ ...t, sidste: { ...t.sidste } }, 1, 3)).toBeNull();
    expect(loebAf(t, 1, 4)).toBeNull();
    // Hver side af slutstillingen for sig (rå retning): 2-3 og 1-4 mod kædens 1-3.
    expect(loebAf(t, 2, 3)).toBeNull();
    expect(loebAf({ ...t, maal: [] }, 0, 0)).toBeNull();
  });

  it('K2: kernen skriver loeb: null, når kæden bryder — et gammelt «4 i træk» står ikke tilbage', async () => {
    const DOC = 'r1-hun-mne';
    const db = fletDb({
      [DOC]: {
        home: 'Ungarn', away: 'Montenegro', round: 1, kickoff: new Date(KO_HUN_MNE),
        live: { home: 1, away: 3, status: 'foerste', statusRaw: 'x', at: 1, minut: 4, sidsteMaal: { navn: 'Matea Šošo', side: 'away', minut: 4, home: 1, away: 3, loeb: 4 } },
      },
    });
    _nulstil();
    const d = medSider('HAAA', { tweak: (m) => m.splice(1, 1) });
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    const ud = await syncLiveCore(db, FV, { gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn: tickerFetch({ [ID(2)]: d }), nowMs: NU, only });
    expect(ud).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live.sidsteMaal).toMatchObject({ loeb: null });
    // Og den falder til ro: samme svar igen giver ingen skrivning.
    const ud2 = await syncLiveCore(db, FV, { gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn: tickerFetch({ [ID(2)]: d }), nowMs: NU + 60000, only: [...db._docs].map(([id, data]) => ({ id, data })) });
    expect(ud2).toMatchObject({ skrevet: 0 });
  });
});

// ---------------------------------------------------------------------------
// TM: overlevende mutanter på kampur og sidste mål
// ---------------------------------------------------------------------------
describe('TM: kampur og sidste mål — overlevende mutanter', () => {
  const NU = KO_HUN_MNE + 24 * 60000;
  const kopi = () => JSON.parse(JSON.stringify(HUN_MNE_LIVE));
  const live = async (d, docId = 'r1-hun-mne') => (_nulstil(), await ehf.hentLive(SYNC, tickerFetch({ [ID(2)]: d }), [kamp(docId, KO_HUN_MNE)], NU)).events[0];
  const skud75 = (d) => d.events[0].actions.action.find((x) => x.order === 75);

  it('minutAf: 59 sekunder er gyldigt (grænsen er > 59, ikke > 58)', () => {
    expect(minutAf('12:59')).toBe(13);
    expect(minutAf('12:60')).toBeNull();
  });
  it('et mål med ikke-heltals order (streng) vælges aldrig, selv med størst tal', async () => {
    const d = kopi();
    const x = JSON.parse(JSON.stringify(skud75(d)));
    // Ungarn på 9-10: ville (som streng "999" > 75) vinde og vise forkert scorer.
    Object.assign(x, { order: '999', scoreH: 9, scoreA: 10 });
    d.events[0].actions.action.push(x);
    expect((await live(d)).sidsteMaal).toMatchObject({ navn: 'Matea Šošo', side: 'away', away: 11 });
  });
  it('konsistens: HJEMMESIDEN alene skal også passe (8-11 mod stilling 9-11 → intet)', async () => {
    const d = kopi();
    skud75(d).scoreH = 8;
    expect((await live(d)).sidsteMaal).toBeNull();
  });
  it('side: scorer fra tickerens hjemmehold er "home" i lige dokument og "away" i vendt', async () => {
    const d = kopi();
    skud75(d).competitor[0].organisation = 'HUN';
    expect((await live(d)).sidsteMaal).toMatchObject({ side: 'home', home: 9, away: 11 });
    expect((await live(d, 'r1-mne-hun')).sidsteMaal).toMatchObject({ side: 'away', home: 11, away: 9 });
  });
  it('udeholdets mål: scoreA skal være et gyldigt mål (-1 afvises, også når hjemmesiden er gyldig)', () => {
    const t = laesTicker(HUN_MNE_LIVE);
    t.sidste = { ...t.sidste, scoreA: -1 };
    expect(sidsteMaalAf(t, 'lige', 9, -1)).toBeNull();
  });
  it('navnet: fornavn og efternavn trimmes hver for sig (ingen dobbelt mellemrum)', async () => {
    const d = kopi();
    const ds = skud75(d).competitor[0].composition.athlete.find((a) => a.role === 'SCR').description;
    ds.givenName = 'Matea  ';
    ds.familyName = 'Šošo';
    expect((await live(d)).sidsteMaal.navn).toBe('Matea Šošo');
    ds.givenName = 'Matea';
    ds.familyName = '  Šošo';
    expect((await live(d)).sidsteMaal.navn).toBe('Matea Šošo');
  });
});

describe('TM: sammeMaal', () => {
  const M = { navn: 'Matea Šošo', side: 'away', minut: 20, home: 9, away: 11 };
  it('null, undefined og udeladt er ens; null mod et mål er forskelligt (begge veje)', () => {
    expect(sammeMaal(null, null)).toBe(true);
    expect(sammeMaal(undefined, null)).toBe(true);
    expect(sammeMaal(null, undefined)).toBe(true);
    expect(sammeMaal(undefined, undefined)).toBe(true);
    expect(sammeMaal(null, M)).toBe(false);
    expect(sammeMaal(M, null)).toBe(false);
    expect(sammeMaal(undefined, M)).toBe(false);
    expect(sammeMaal(M, undefined)).toBe(false);
  });
  it('hvert felt for sig tæller: navn, side, minut, home, away', () => {
    expect(sammeMaal(M, { ...M })).toBe(true);
    for (const ændring of [{ navn: 'X' }, { side: 'home' }, { minut: 21 }, { home: 8 }, { away: 10 }, { loeb: 3 }]) {
      expect(sammeMaal(M, { ...M, ...ændring })).toBe(false);
    }
  });
  it('løbet: null og udeladt er ens (gamle dokumenter); et tal mod null er forskelligt (QC K2)', () => {
    expect(sammeMaal(M, { ...M, loeb: null })).toBe(true);
    expect(sammeMaal({ ...M, loeb: 4 }, { ...M, loeb: null })).toBe(false);
    expect(sammeMaal({ ...M, loeb: null }, { ...M, loeb: 4 })).toBe(false);
    expect(sammeMaal({ ...M, loeb: 4 }, { ...M, loeb: 4 })).toBe(true);
  });
});

describe('TM: kernen — ændringsdetektion', () => {
  const DOC = 'r1-hun-mne';
  const NU = KO_HUN_MNE + 24 * 60000;
  const grund = { home: 'Ungarn', away: 'Montenegro', round: 1, kickoff: new Date(KO_HUN_MNE) };
  const MAAL = { navn: 'Matea Šošo', side: 'away', minut: 20, home: 9, away: 11, loeb: 1 };
  const koer = async (db, svar, nowMs = NU) => {
    _nulstil();
    const only = [...db._docs].map(([id, data]) => ({ id, data }));
    return syncLiveCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(2)]: svar }), nowMs, only,
    });
  };
  const gl = (extra) => ({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'foerste', statusRaw: 'x', at: 1, minut: 20, sidsteMaal: { ...MAAL }, ...extra } } });

  it('kun hjemmesiden flytter sig (minut og mål uændrede) → skrives, og `at` følger stillingen', async () => {
    const db = fletDb(gl({ home: 8 }));
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live).toMatchObject({ home: 9, away: 11, at: NU });
  });
  it('kun udesiden flytter sig → skrives', async () => {
    const db = fletDb(gl({ away: 10 }));
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
  });
  it('kun halvlegen flytter sig → skrives', async () => {
    const db = fletDb(gl({ status: 'anden' }));
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live).toMatchObject({ status: 'foerste', at: NU });
  });
  it('et ældre live-felt UDEN minut/sidsteMaal-nøgler og et nu-null-ur (pause) giver ingen ny skrivning', async () => {
    // Alle felter ens, men dokumentet har aldrig fået nøglerne: undefined og null er «intet».
    const d = JSON.parse(JSON.stringify(HUN_MNE_LIVE));
    d.livescores[0].matchStats = { time: '30:00', phase: 'Half time', state: 1 };
    d.events[0].actions.action = [];
    const db = fletDb({ [DOC]: { ...grund, live: { home: 9, away: 11, status: 'pause', statusRaw: 'Half time 1', at: 1 } } });
    expect(await koer(db, d)).toMatchObject({ skrevet: 0 });
  });
  it('mål gik fra et scorer til intet (null) → skrives, og det gamle mål slettes', async () => {
    const d = JSON.parse(JSON.stringify(HUN_MNE_LIVE));
    d.events[0].actions.action = [];
    const db = fletDb(gl({}));
    expect(await koer(db, d)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live.sidsteMaal).toBeNull();
  });
  it('intet mål → et mål (null → objekt) skrives', async () => {
    const db = fletDb(gl({ sidsteMaal: null }));
    expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
    expect(db._docs.get(DOC).live.sidsteMaal).toEqual(MAAL);
  });
  it.each([['side', { side: 'home' }], ['minut', { minut: 19 }], ['home', { home: 8 }], ['away', { away: 10 }]])(
    'kun målets %s er anderledes → skrives', async (_n, ændring) => {
      const db = fletDb(gl({ sidsteMaal: { ...MAAL, ...ændring } }));
      expect(await koer(db, HUN_MNE_LIVE)).toMatchObject({ skrevet: 1 });
      expect(db._docs.get(DOC).live.sidsteMaal).toEqual(MAAL);
    });
});

// --- Kamptider (hentKickoffs, 6/12 2026) ------------------------------------
// Hændelsen: Sverige–Slovakiet (033) stod til 19:30Z, tickeren sagde 14:30Z,
// og kampen blev spillet dér — åben for tips under og efter kampen.

/** Kopiér et ægte svar og sæt par og kickoff. */
function medLineup(base, h, a, iso) {
  const d = JSON.parse(JSON.stringify(base));
  d.lineup.homeTeam.team.nationAbbreviation = h;
  d.lineup.guestTeam.team.nationAbbreviation = a;
  d.lineup.venue.date.utc = iso;
  return d;
}

describe('ehf.hentKickoffs', () => {
  const KO_033 = Date.parse(EHF_KAMPE_HEM2026[ID(33)][1]);
  const NU = Date.parse('2026-12-06T05:10:00Z'); // 06:10 dansk tid

  it('kickoff-ISO er tickerens tid PRÆCIS (toEqual) — dokumentet står til 19:30Z, tickeren siger 14:30Z', async () => {
    const f = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', '2026-12-06T14:30:00Z') });
    const ud = await ehf.hentKickoffs(SYNC, f, new Set([4]), [kamp('r4-swe-svk', Date.parse('2026-12-06T19:30:00Z'))], NU);
    expect(ud).toEqual([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-06T14:30:00.000Z' }]);
  });

  it('en kamp MED facit spørges der ikke om (intet kald)', async () => {
    const f = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', '2026-12-06T14:30:00Z') });
    const ud = await ehf.hentKickoffs(SYNC, f, new Set([4]), [kamp('r4-swe-svk', KO_033, { result: '1' })], NU);
    expect(ud).toEqual([]);
    expect(f).toHaveBeenCalledTimes(0);
  });

  it('kampe ældre end MAKS_ALDER_DAGE, uden læseligt kickoff eller uden r{n}-{h}-{a}-id spørges der ikke om', async () => {
    const f = tickerFetch({});
    const gammel = kamp('r1-tur-gre', NU - MAKS_ALDER_DAGE * 86400000 - 1);
    const udenTid = { id: 'r1-den-esp', data: { round: 1, kickoff: null } };
    const fremmed = { id: 'finale', data: { round: 16, kickoff: new Date(NU + 86400000) } };
    expect(await ehf.hentKickoffs(SYNC, f, new Set([1]), [gammel, udenTid, fremmed], NU)).toEqual([]);
    expect(f).toHaveBeenCalledTimes(0);
    // Grænsen er med: præcis MAKS_ALDER_DAGE gammel spørges der om.
    const graense = kamp('r1-tur-gre', NU - MAKS_ALDER_DAGE * 86400000);
    const g = tickerFetch({});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await ehf.hentKickoffs(SYNC, g, new Set([1]), [graense], NU);
    // TUR-GRE's kort står 3/12 15:30Z — 3 døgn før NU er 3/12 05:10Z, inden for 36 t.
    expect(g).toHaveBeenCalledTimes(1);
  });

  it('kræver kampene — et glemt argument må ikke ligne «ingen kampe»', async () => {
    await expect(ehf.hentKickoffs(SYNC, tickerFetch({}), new Set([1]))).rejects.toThrow(/kræver kampene/);
  });

  it('et pinnet id, der svarer med et ANDET par, giver ingen tid (retning, ikke kendtId alene)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'DEN', 'ESP', '2026-12-06T14:30:00Z') });
    expect(await ehf.hentKickoffs(SYNC, f, new Set([4]), [kamp('r4-swe-svk', KO_033)], NU)).toEqual([]);
  });

  it('36 t-grænsen mellem tickerens og dokumentets tid: præcis 36 t er med, 36 t + 1 ms er ikke', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const iso = (ms) => new Date(ms).toISOString();
    const med = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', iso(KO_033 + MAKS_KICKOFF_AFSTAND_MS)) });
    expect(await ehf.hentKickoffs(SYNC, med, new Set([4]), [kamp('r4-swe-svk', KO_033)], NU))
      .toEqual([{ sourceKey: 'r4-swe-svk', kickoff: iso(KO_033 + MAKS_KICKOFF_AFSTAND_MS) }]);
    _nulstil();
    const uden = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', iso(KO_033 + MAKS_KICKOFF_AFSTAND_MS + 1)) });
    expect(await ehf.hentKickoffs(SYNC, uden, new Set([4]), [kamp('r4-swe-svk', KO_033)], NU)).toEqual([]);
  });

  it('det vendte dokument får tickerens tid (tid har ingen retning)', async () => {
    const f = tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', '2026-12-06T14:30:00Z') });
    const ud = await ehf.hentKickoffs(SYNC, f, new Set([4]), [kamp('r4-svk-swe', KO_033)], NU);
    expect(ud).toEqual([{ sourceKey: 'r4-svk-swe', kickoff: '2026-12-06T14:30:00.000Z' }]);
  });

  describe('PLADSHOLDER-VAGTEN (obligatorisk — Spilfører og QC)', () => {
    // DEN-ESP (014) står 3/12 18:00Z. En tickertid ved midnat (UTC eller dansk)
    // er en pladsholder: ingen tid, logget.
    for (const [navn, iso] of [['00:00 UTC', '2026-12-03T00:00:00Z'], ['00:00 dansk tid (23:00Z)', '2026-12-02T23:00:00Z'], ['00:00:59 UTC', '2026-12-03T00:00:59Z']]) {
      it(`${navn} giver INGEN tid og logges`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const f = tickerFetch({ [ID(14)]: medLineup(DEN_ESP, 'DEN', 'ESP', iso) });
        const ud = await ehf.hentKickoffs(SYNC, f, new Set([1]), [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP - 86400000);
        expect(ud).toEqual([]);
        expect(warn.mock.calls.some(([m]) => /pladsholder/.test(m) && m.includes('r1-den-esp'))).toBe(true);
      });
    }
    it('ét minut efter midnat (UTC 00:01, dansk 00:01) er en rigtig tid', async () => {
      for (const iso of ['2026-12-03T00:01:00Z', '2026-12-02T23:01:00Z']) {
        _nulstil();
        const f = tickerFetch({ [ID(14)]: medLineup(DEN_ESP, 'DEN', 'ESP', iso) });
        const ud = await ehf.hentKickoffs(SYNC, f, new Set([1]), [kamp('r1-den-esp', KO_DEN_ESP)], KO_DEN_ESP - 86400000);
        expect(ud).toEqual([{ sourceKey: 'r1-den-esp', kickoff: new Date(iso).toISOString() }]);
      }
    });
    it('erPladsholderTid: grænserne', () => {
      expect(erPladsholderTid(Date.parse('2026-12-18T00:00:00Z'))).toBe(true);
      expect(erPladsholderTid(Date.parse('2026-12-17T23:00:00Z'))).toBe(true); // dansk midnat (vintertid)
      expect(erPladsholderTid(Date.parse('2026-06-17T22:00:00Z'))).toBe(true); // dansk midnat (sommertid)
      expect(erPladsholderTid(Date.parse('2026-12-18T00:00:59.999Z'))).toBe(true);
      // Hele det danske midnats-MINUT, ikke kun 00:00:00.000 (TM: `ms - 1` i
      // stedet for ét minut overlevede, fordi kun præcis midnat var dækket).
      expect(erPladsholderTid(Date.parse('2026-12-17T23:00:30Z'))).toBe(true); // 00:00:30 dansk
      expect(erPladsholderTid(Date.parse('2026-12-17T23:00:59.999Z'))).toBe(true);
      expect(erPladsholderTid(Date.parse('2026-12-17T23:01:00Z'))).toBe(false);
      expect(erPladsholderTid(Date.parse('2026-12-18T00:01:00Z'))).toBe(false);
      expect(erPladsholderTid(Date.parse('2026-12-17T22:59:59.999Z'))).toBe(false);
      expect(erPladsholderTid(Date.parse('2026-12-18T17:00:00Z'))).toBe(false);
      expect(erPladsholderTid(NaN)).toBe(false);
    });
  });

  describe('fejlisolering som hentFaerdige', () => {
    const svar = { [ID(13)]: medLineup(DEN_ESP, 'TUR', 'GRE', '2026-12-03T16:30:00Z'), [ID(14)]: medLineup(DEN_ESP, 'DEN', 'ESP', '2026-12-03T19:00:00Z') };
    const kampe = () => [kamp('r1-tur-gre', KO_TUR_GRE), kamp('r1-den-esp', KO_DEN_ESP)];
    const fejlFor = (doer) => vi.fn(async (url, opt) => {
      const id = /matchID=(\d+)/.exec(opt.body)[1];
      if (doer.has(id)) return { ok: false, status: 503, text: async () => '' };
      return { ok: true, status: 200, text: async () => JSON.stringify(svar[id]) };
    });
    it('ÉN kamps fejl koster ikke den andens tid', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ud = await ehf.hentKickoffs(SYNC, fejlFor(new Set([ID(13)])), new Set([1]), kampe(), KO_TUR_GRE - 86400000);
      expect(ud).toEqual([{ sourceKey: 'r1-den-esp', kickoff: '2026-12-03T19:00:00.000Z' }]);
    });
    it('fejler ALLE, kastes der (Drift-kortet bliver rødt — ikke «0 rettet»)', async () => {
      await expect(ehf.hentKickoffs(SYNC, fejlFor(new Set([ID(13), ID(14)])), new Set([1]), kampe(), KO_TUR_GRE - 86400000))
        .rejects.toThrow(/503/);
    });
  });

  it('en KOLD instans finder ALLE hovedrundens id\'er i én kørsel (ikke kun OPDAG_PR_KOERSEL) — og stopper, når alle har et id', async () => {
    // 20 hovedrundekampe med id'erne 037-056. Med minut-jobbets loft (12)
    // ville kun 12 få en tid — resten først næste morgen, og så er det for sent.
    const BOGST = 'ABCDEFGHIJKLMNOPQRST';
    const par = (i) => [`H${BOGST[i]}X`, `U${BOGST[i]}X`];
    const iso = '2026-12-10T17:00:00Z';
    const kampe = Array.from({ length: 20 }, (_, i) => kamp(`r8-${par(i)[0].toLowerCase()}-${par(i)[1].toLowerCase()}`, Date.parse('2026-12-10T19:30:00Z')));
    const f = tickerFetch((id) => {
      const n = Number(id.slice(-3)) - OPDAG_FRA;
      return n >= 0 && n < 20 ? medLineup(DEN_ESP, par(n)[0], par(n)[1], iso) : undefined;
    });
    const ud = await ehf.hentKickoffs(SYNC, f, new Set([8]), kampe, Date.parse('2026-12-10T05:10:00Z'));
    expect(ud).toHaveLength(20);
    expect(ud.every((x) => x.kickoff === '2026-12-10T17:00:00.000Z')).toBe(true);
    // Svaret fra opdagelsen ER kickoff-læsningen (delt cache): ét kald pr. id,
    // og opdagelsen stopper, når alle 20 har et id (højst SAMTIDIGE-1 i luften).
    const ids = f.mock.calls.map(([, o]) => Number(/matchID=\d{12}(\d{3})/.exec(o.body)[1]));
    expect(ids.length).toBeLessThanOrEqual(20 + 3);
    expect(ids).not.toContain(80);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // Security «kan» (6/12 2026): nowMs står fast hele kørslen, så TTL-udsmidningen
  // rammer aldrig — alle 44 kandidat-svar blev liggende (målt 223 MB efter GC med
  // svar under loftet). Kun svar, et dokument BRUGER, må blive.
  it('svar-cachen beholder KUN de svar, et dokument bruger — kandidater med andre par smides ud med det samme', async () => {
    const BOGST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const RIGTIG = OPDAG_FRA + 23; // 060
    const iso = '2026-12-10T17:00:00Z';
    const f = tickerFetch((id) => {
      const n = Number(id.slice(-3));
      if (n === RIGTIG) return medLineup(DEN_ESP, 'DEN', 'NOR', iso);
      const i = n - OPDAG_FRA;
      return medLineup(DEN_ESP, `Q${BOGST[i % 26]}A`, `Q${BOGST[i % 26]}B`, iso);
    });
    const ud = await ehf.hentKickoffs(SYNC, f, new Set([8]), [kamp('r8-den-nor', Date.parse('2026-12-10T19:30:00Z'))], Date.parse('2026-12-10T05:10:00Z'));
    expect(ud).toEqual([{ sourceKey: 'r8-den-nor', kickoff: '2026-12-10T17:00:00.000Z' }]);
    expect(f.mock.calls.length).toBeGreaterThan(20); // der BLEV hentet mange kandidater …
    expect(_cacheStoerrelse()).toBe(1); // … men kun den brugte står tilbage
    // Og den brugte blev ikke hentet to gange (opdagelsen ER kickoff-læsningen).
    const ids = f.mock.calls.map(([, o]) => Number(/matchID=\d{12}(\d{3})/.exec(o.body)[1]));
    expect(ids.filter((n) => n === RIGTIG)).toHaveLength(1);
  });

  it('minut-jobbets opdagelse beholder sit loft (OPDAG_PR_KOERSEL) — kun kickoff-synken tager alle', async () => {
    const f = tickerFetch(() => undefined);
    await ehf.hentLive(SYNC, f, [kamp('r8-den-nor', Date.parse('2026-12-10T17:00:00Z'))], Date.parse('2026-12-10T17:01:00Z'));
    expect(f).toHaveBeenCalledTimes(OPDAG_PR_KOERSEL);
    _nulstil();
    const g = tickerFetch(() => undefined);
    await ehf.hentKickoffs(SYNC, g, new Set([8]), [kamp('r8-den-nor', Date.parse('2026-12-10T17:00:00Z'))], Date.parse('2026-12-10T05:10:00Z'));
    expect(g).toHaveBeenCalledTimes(44); // 037-080
  });
});

describe('36 t-samspillet: kortet ⇄ dokumentet efter en flytning', () => {
  it('kendtId finder stadig 033, når dokumentet er flyttet 5 t fra kortet — og mister den først over 36 t', () => {
    const kort = Date.parse(EHF_KAMPE_HEM2026[ID(33)][1]);
    expect(kendtId(kamp('r4-swe-svk', kort + 5 * 3600000))).toBe(ID(33));
    expect(kendtId(kamp('r4-swe-svk', kort - 5 * 3600000))).toBe(ID(33));
    expect(kendtId(kamp('r4-swe-svk', kort + MAKS_KICKOFF_AFSTAND_MS))).toBe(ID(33));
    expect(kendtId(kamp('r4-swe-svk', kort + MAKS_KICKOFF_AFSTAND_MS + 1))).toBeNull();
  });
});

describe('kernen + EHF: kickoff-synk END-TO-END (den ægte provider, falsk fetch)', () => {
  const FRA = Date.parse('2026-12-06T19:30:00Z');
  const TIL = '2026-12-06T14:30:00Z';
  const f = () => tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', TIL) });
  const db0 = (kickoff, spil) => fakeDb({ 'r4-swe-svk': { home: 'Sverige', away: 'Slovakiet', round: 4, kickoff: new Date(kickoff) } }, spil);

  it('06:10 dansk tid: én ændring (19:30Z → 14:30Z), i snart, skrevet som update af PRÆCIS to felter', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = db0(FRA);
    const ud = await syncKickoffsCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: f(), nowMs: Date.parse('2026-12-06T05:10:00Z'), dryRun: false,
    });
    expect(ud.aendringer).toEqual([{ id: 'r4-swe-svk', fraMs: FRA, tilMs: Date.parse(TIL) }]);
    expect(ud.snart).toEqual(['r4-swe-svk']);
    expect(ud.fortid).toEqual([]);
    expect(ud.ikkeTjekket).toEqual([]);
    expect(db._ops).toEqual([['update', 'r4-swe-svk', ['kickoff', 'kickoffSyncedAt']]]);
    expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(Date.parse(TIL));
  });

  it('15:00Z (kampen er i gang): den SKEMALAGTE kørsel afviser (fortid), den MANUELLE flytter det, tør-kørslen viste — og det er ingen genåbning', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const nu = Date.parse('2026-12-06T15:00:00Z');
    const skema = db0(FRA);
    const a = await syncKickoffsCore(skema, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn: f(), nowMs: nu, dryRun: false,
    });
    expect(a.fortid.map((x) => x.id)).toEqual(['r4-swe-svk']);
    expect(a.aendringer).toEqual([]);
    expect(skema._docs.get('r4-swe-svk').kickoff.getTime()).toBe(FRA);
    _nulstil();
    const manuel = db0(FRA);
    const b = await syncKickoffsCore(manuel, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync, fetchFn: f(), nowMs: nu, dryRun: false,
      tilladFortid: a.fortid.map((x) => x.id), // det, tør-kørslen viste
    });
    expect(b.genaabninger).toEqual([]);
    expect(b.fortid).toEqual([]);
    expect(b.fortidTilladt.map((x) => x.id)).toEqual(['r4-swe-svk']);
    expect(b.aendringer.map((x) => x.id)).toEqual(['r4-swe-svk']);
    expect(manuel._docs.get('r4-swe-svk').kickoff.getTime()).toBe(Date.parse(TIL));
  });

  it('omvendt: dokumentet er passeret, tickeren siger senere → genåbning afvist, intet skrevet', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = db0(Date.parse(TIL));
    const ud = await syncKickoffsCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch({ [ID(33)]: medLineup(DEN_ESP, 'SWE', 'SVK', '2026-12-06T19:30:00Z') }),
      nowMs: Date.parse('2026-12-06T15:00:00Z'), dryRun: false,
    });
    expect(ud.genaabninger).toEqual(['r4-swe-svk']);
    expect(ud.aendringer).toEqual([]);
    expect(db._ops).toEqual([]);
  });

  it('dame-EM\'s ÆGTE spil (games.mjs): den håndsatte, passerede pulje-deadline FRYSES (D1b) — og ingen runde-afvisning', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const em = GAMES.find((g) => g.id === 'hem2026-damer');
    const haandsat = Date.parse('2026-12-03T15:00:00Z'); // som ejeren satte den 3/12
    const spil = { ...em, puljeLockAt: new Date(haandsat) };
    const db = fakeDb({
      'r1-tur-gre': { round: 1, kickoff: new Date(KO_TUR_GRE), result: '1' },
      'r4-swe-svk': { round: 4, kickoff: new Date(FRA) },
    }, spil);
    const ud = await syncKickoffsCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: f(), nowMs: Date.parse('2026-12-06T05:10:00Z'), dryRun: false,
    });
    expect(ud.faseKalender).toBe(true);
    expect(ud.forkertRunde).toEqual([]);
    expect(ud.puljeLockStatus).toBe('frosset');
    expect(ud.puljeLock).toBeNull();
    expect(ud.puljeLockAfvist).toBeNull();
    expect(db._spilSkrevet).toEqual([]);
  });

  it('en hovedrundekamp uden opdaget id under 48 t ude står i ikkeTjekket (tavs kilde → gult kort)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = fakeDb({ 'r8-den-nor': { round: 8, kickoff: new Date(Date.parse('2026-12-10T17:00:00Z')) } });
    const ud = await syncKickoffsCore(db, FV, {
      gameId: EM.gameId, provider: PROVIDERS[EM.provider], sync: EM.sync,
      fetchFn: tickerFetch(() => undefined), nowMs: Date.parse('2026-12-09T05:10:00Z'), dryRun: false,
    });
    expect(ud.aendringer).toEqual([]);
    expect(ud.ikkeTjekket).toEqual(['r8-den-nor']);
    expect(ud.tjekket).toBe(0);
  });
});
