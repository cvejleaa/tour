// ---------------------------------------------------------------------------
// KAMPEN OM 5. PLADSEN I SEMIFINALERNES RUNDE (Dame-EM 2026, ejeren 3/12:
// «hvis 5. plads kampen ligger samtidig med semifinalerne, så lad den være
// med i den runde»). Kampen bærer mærket `placeringskamp: 5`, spillet har
// pladsen i `placeringskampe` (scripts/games.mjs), og serverens V13
// (faseKampe.js) kræver semierne og 5.-pladsen i ÉN omgang.
//
// Vigtigst (Spilfører og QC): 🏆 Semifinalisterne afregnes ALDRIG med en
// mærket kamp; en umærket 5.-plads-kamp + én semi afvises; og finaledagen
// låser sig ikke med 3 kampe i runde 15.
//
// Testene kører mod det RIGTIGE spil (games.mjs) og den rigtige holdliste.
// ---------------------------------------------------------------------------
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { GAMES } from '../scripts/games.mjs';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../src/data/haandboldEm2026DamerHold.js';
import * as srcPulje from '../src/lib/puljeFacit.js';
import * as srcFaser from '../src/lib/faser.js';
import { hem2026Hovedrunde } from '../src/test/hem2026Hovedrunde.js';
import { TEST_FASER } from '../src/test/faseKalender.js';

const require = createRequire(import.meta.url);
const {
  planFaseKampe, opretFaseKampeCore, dageStatus, faseStatus, faseVagtTilstand,
} = require('./faseKampe');
const {
  erPlaceringskamp, placeringsKampeFejl, placeringerIRunde, harPlaceringskampe, placeringTekst,
} = require('./faser');
const {
  rundeFacit, puljeKanAfregnes, puljeFaseFejl, faseHold, stadigMed,
} = require('./puljeFacit');
const { rundePuljeTilstand } = require('./gameScoring');
const { puljeKonfig } = require('./superligaScoring');

const FieldValue = { serverTimestamp: () => '@ts', delete: () => '@delete' };
const ts = (ms) => ({ toMillis: () => ms, __ts: ms });

/** Det rigtige spil med holdlisten, som seedet skrev den. */
function spil(over = {}) {
  const g = GAMES.find((x) => x.id === 'hem2026-damer');
  return { ...g, id: 'hem2026-damer', teams: HAANDBOLD_EM2026_DAMER_HOLD.map((t) => ({ ...t })), ...over };
}

// Hovedrundens 24 kampe (EHF 10/12 2026), hjemmeholdet vinder alle.
const MR = hem2026Hovedrunde();

// 16/12 kl. 23 dansk: hovedrunden er spillet; fre 18/12 og søn 20/12 ligger foran.
const NU = Date.parse('2026-12-16T22:00:00Z');
const k = (dato, tid, hjemme, ude, placeringskamp) => ({
  dato, tid, hjemme, ude, ...(placeringskamp !== undefined ? { placeringskamp } : {}),
});
// Rækkerne fre 18/12 (dansk tid).
const SEMI1 = k('2026-12-18', '18:00', 'Norge', 'Danmark');
const SEMI2 = k('2026-12-18', '20:30', 'Frankrig', 'Sverige');
const FEMTE = k('2026-12-18', '15:00', 'Rumænien', 'Tyskland', 5);
const FEMTE_UMAERKET = k('2026-12-18', '15:00', 'Rumænien', 'Tyskland');

// Oprettede kampe i runde 15.
const kamp = (id, home, away, iso, over = {}) => ({ id, round: 15, home, away, kickoff: Date.parse(iso), ...over });
const S1 = kamp('r15-nor-den', 'Norge', 'Danmark', '2026-12-18T17:00:00Z');
const S2 = kamp('r15-fra-swe', 'Frankrig', 'Sverige', '2026-12-18T19:30:00Z');
const P5 = kamp('r15-rou-ger', 'Rumænien', 'Tyskland', '2026-12-18T14:00:00Z', { placeringskamp: 5 });
const P5_UMAERKET = kamp('r15-rou-ger', 'Rumænien', 'Tyskland', '2026-12-18T14:00:00Z');
const medFacit = (m, result, h, a) => ({ ...m, result, homeGoals: h, awayGoals: a });

const V13_EN_SEMI = 'Semifinalerne fredag 18/12 lægges ind i ÉN omgang: 2 semifinaler + kampen om 5. pladsen. '
  + 'Efter dette kald er der 2 af 2 semifinaler, og kampen om 5. pladsen mangler. '
  + 'Er en af rækkerne kampen om 5. pladsen, så vælg den i rækkens vælger; mangler den, så tilføj den som en ny række. '
  + 'Ellers kan 🏆 Semifinalisterne blive afregnet med forkerte hold.';

const fejlTekster = (p) => p.fejl.map((f) => f.tekst);

describe('faser: placeringskampe — konfigurationen og mærket', () => {
  const g = spil();
  it('dame-EM har pladsen i runde 15 — og ingen andre steder', () => {
    expect(placeringsKampeFejl(g)).toEqual([]);
    expect(harPlaceringskampe(g)).toBe(true);
    expect(placeringerIRunde(g, 15)).toEqual([5]);
    for (const r of [1, 8, 14, 16, 17, 15.5, null, '15']) expect(placeringerIRunde(g, r), String(r)).toEqual([]);
  });

  it('formkontrollen: knockout-runde med én runde og antalKampe, ulige placering ≥ 5, unik, kendte nøgler', () => {
    const f = (placeringskampe) => placeringsKampeFejl(spil({ placeringskampe }));
    expect(f([{ runde: 14, placering: 5 }])).toEqual(['placeringskamp 1: runde 14 («Hovedrunde») skal være en knockout-fase med én runde og antalKampe']);
    expect(f([{ runde: 17, placering: 5 }])).toEqual(['placeringskamp 1: runde skal være en runde i kalenderen']);
    expect(f([{ runde: '15', placering: 5 }])).toEqual(['placeringskamp 1: runde skal være en runde i kalenderen']);
    expect(f([{ runde: 15, placering: 3 }])).toEqual(['placeringskamp 1: placering skal være et ulige heltal ≥ 5 (3 er bronzen — en almindelig kamp)']);
    expect(f([{ runde: 15, placering: 6 }])).toHaveLength(1);
    expect(f([{ runde: 15, placering: '5' }])).toHaveLength(1);
    expect(f([{ runde: 15, placering: 5 }, { runde: 16, placering: 5 }])).toEqual(['placeringskamp 2: placering 5 står to gange']);
    expect(f([{ runde: 15, placering: 5, knockout: true }])).toEqual(['placeringskamp 1: ukendt nøgle "knockout"']);
    expect(f([null])).toEqual(['placeringskamp 1: ikke et objekt']);
    expect(f({ runde: 15, placering: 5 })).toEqual(['placeringskampe skal være en liste']);
    // Hvert led i fase-kravet for sig (mutationstest): en knockout-fase over
    // TO runder (testkalenderens kvartfinaler 14-15), og en fase med én runde,
    // der ikke er knockout.
    const tk = (faser, runde) => placeringsKampeFejl({ faser, placeringskampe: [{ runde, placering: 5 }] });
    expect(tk(TEST_FASER, 14)).toEqual(['placeringskamp 1: runde 14 («Kvartfinaler») skal være en knockout-fase med én runde og antalKampe']);
    expect(tk(TEST_FASER, 16)).toEqual([]);
    expect(tk(TEST_FASER.map((x) => (x.navn === 'Semifinaler' ? { ...x, knockout: false } : x)), 16))
      .toEqual(['placeringskamp 1: runde 16 («Semifinaler») skal være en knockout-fase med én runde og antalKampe']);
    expect(tk(TEST_FASER.map((x) => (x.navn === 'Semifinaler' ? { navn: x.navn, fra: 16, til: 16, start: x.start, knockout: true } : x)), 16))
      .toEqual(['placeringskamp 1: runde 16 («Semifinaler») skal være en knockout-fase med én runde og antalKampe']);
    // Finaledagen er også én knockout-runde med antal — en 7.-plads der er gyldig.
    expect(f([{ runde: 15, placering: 5 }, { runde: 16, placering: 7 }])).toEqual([]);
    // Uden gyldig kalender kan en runde ikke slås op.
    expect(placeringsKampeFejl({ placeringskampe: [{ runde: 15, placering: 5 }] })).toEqual(['placeringskampe kræver en gyldig fasekalender']);
  });

  it('QC bør 2+3: [] er «ingen pladser» (nødudvejen); en UGYLDIG konfiguration giver INGEN pladser', () => {
    for (const p of [[], null, undefined]) {
      const x = spil({ placeringskampe: p });
      expect(placeringsKampeFejl(x), String(p)).toEqual([]);
      expect(harPlaceringskampe(x)).toBe(false);
      expect(placeringerIRunde(x, 15)).toEqual([]);
    }
    const ugyldig = spil({ placeringskampe: [{ runde: 15, placering: 5 }, { runde: 15, placering: 4 }] });
    expect(placeringsKampeFejl(ugyldig)).toHaveLength(1);
    expect(placeringerIRunde(ugyldig, 15)).toEqual([]);
    // …så forventer dag 15 ikke 3 kampe uden et ord (fejlen står under Spil-tidsplan).
    expect(dageStatus(ugyldig, MR, NU).find((d) => d.runde === 15).forventet).toBe(2);
  });

  it('mærket afgøres KUN af kampen (fail-closed) — og teksten er én', () => {
    expect(erPlaceringskamp(P5)).toBe(true);
    expect(erPlaceringskamp(S1)).toBe(false);
    expect(erPlaceringskamp({ placeringskamp: null })).toBe(false);
    expect(erPlaceringskamp(null)).toBe(false);
    expect(placeringTekst(5)).toBe('kampen om 5. pladsen');
    expect(placeringTekst(undefined)).toBe('en placeringskamp');
  });
});

describe('🏆 Semifinalisterne afregnes ALDRIG med en mærket kamp (test 1 — vigtigst)', () => {
  const g = spil();
  const konfig = puljeKonfig(g);
  const fase = srcPulje.facitFase(g, 'Semifinaler');

  it('[semi, semi, 5.-plads (mærket)] → facit er PRÆCIS de fire semifinalister — server og klient', () => {
    const kampe = [...MR, P5, S1, S2];
    for (const [navn, m] of [['server', { rundeFacit, puljeKanAfregnes, faseHold }], ['src', srcPulje]]) {
      expect(m.rundeFacit(konfig, g, kampe), navn).toEqual(['Norge', 'Danmark', 'Frankrig', 'Sverige']);
      expect(m.puljeKanAfregnes(konfig, g, kampe), navn).toBe(true);
      expect(m.faseHold(g, kampe, 'Semifinaler'), navn).toEqual(['Norge', 'Danmark', 'Frankrig', 'Sverige']);
    }
    expect(rundePuljeTilstand(g, kampe, NU)).toEqual({ kan: true, fejl: [] });
    // Mærket kamp ALENE med én semi: fasen er ikke hel (1 af 2).
    expect(rundeFacit(konfig, g, [...MR, P5, S1])).toBeNull();
  });

  it('samme kampe UDEN mærke → intet facit (3 ≠ 2) og en fejl — aldrig et forkert facit', () => {
    const kampe = [...MR, P5_UMAERKET, S1, S2];
    for (const m of [{ rundeFacit, puljeKanAfregnes, puljeFaseFejl }, srcPulje]) {
      expect(m.rundeFacit(konfig, g, kampe)).toBeNull();
      expect(m.puljeKanAfregnes(konfig, g, kampe)).toBe(false);
      expect(m.puljeFaseFejl(g, kampe, NU)).toBe('«Semifinaler» har 3 kampe, men kalenderen siger 2');
    }
    // Og den farlige: én semi + en umærket 5.-plads-kamp = «hel» med forkerte hold.
    // Det er derfor, serveren afviser den (V13 nedenfor) — her ses, hvad den ellers ville give.
    expect(rundeFacit(konfig, g, [...MR, P5_UMAERKET, S1])).toEqual(['Rumænien', 'Tyskland', 'Norge', 'Danmark']);
  });

  it('test 5: puljeFaseFejl er null med 3 kampe, hvoraf én er mærket — også efter startdagen', () => {
    const efter = Date.parse('2026-12-19T12:00:00Z');
    expect(fase.start).toBe('2026-12-18');
    expect(puljeFaseFejl(g, [...MR, P5, S1, S2], efter)).toBeNull();
    expect(srcPulje.puljeFaseFejl(g, [...MR, P5, S1, S2], efter)).toBeNull();
    // Kun 5.-pladsen efter startdagen: semierne mangler (den mærkede tæller ikke).
    expect(puljeFaseFejl(g, [...MR, P5], efter)).toBe('«Semifinaler» skulle være begyndt fredag 18. december, men kun 0 af 2 kampe er lagt ind');
  });

  it('«stadig med»-pulsen: 5.-plads-holdene er IKKE med i semifinalerne', () => {
    const p = stadigMed(g, [...MR, P5, S1, S2]);
    expect(p.fase.navn).toBe('Semifinaler');
    expect([...p.hold].sort()).toEqual(['Danmark', 'Frankrig', 'Norge', 'Sverige']);
  });
});

describe('V13 — serveren afviser en umærket kamp om 5. pladsen (test 2)', () => {
  const g = spil();

  it('[semi, semi, 5.-plads (mærket)] i én omgang: godkendt, puljen afgøres, og advarslen NÆVNER holdene', () => {
    const p = planFaseKampe(g, MR, [FEMTE, SEMI1, SEMI2], NU);
    expect(p.fejl).toEqual([]);
    expect(p.nye.map((n) => [n.id, n.placeringskamp])).toEqual([['r15-rou-ger', 5], ['r15-nor-den', undefined], ['r15-fra-swe', undefined]]);
    expect(p.puljeAfgoeres).toBe(true);
    expect(p.advarsler).toContain('Når du opretter disse, afgøres 🏆 Semifinalisterne, og bonussen skrives på stillingen med det samme. '
      + '🏆 Semifinalisterne bliver Norge, Danmark, Frankrig, Sverige; kampen om 5. pladsen: Rumænien–Tyskland.');
  });

  it('[5.-plads (UMÆRKET), semi] afvises — det er «hel med forkerte hold»', () => {
    const p = planFaseKampe(g, MR, [FEMTE_UMAERKET, SEMI1], NU);
    expect(fejlTekster(p)).toEqual([V13_EN_SEMI]);
    expect(p.puljeAfgoeres).toBe(true); // DET er faren — men fejlen blokerer skrivningen.
  });

  it('[semi, semi, 5.-plads (UMÆRKET)] afvises af V8 — og teksten peger på vælgeren (QC bør 4)', () => {
    const p = planFaseKampe(g, MR, [SEMI1, SEMI2, FEMTE_UMAERKET], NU);
    expect(fejlTekster(p)).toContain('Semifinaler har 0 kampe, og 3 til giver 3 — kalenderen siger 2. Er en af dem kampen om 5. pladsen, så vælg den i rækkens vælger.');
    expect(fejlTekster(p).some((t) => t.includes('og kampen om 5. pladsen mangler'))).toBe(true);
    // Uden pladser (hvm2027-formen) står V8-teksten PRÆCIS som før — ingen vælger.
    const uden = planFaseKampe(spil({ placeringskampe: [] }), MR, [SEMI1, SEMI2, FEMTE_UMAERKET], NU);
    expect(fejlTekster(uden)).toEqual(['Semifinaler har 0 kampe, og 3 til giver 3 — kalenderen siger 2']);
  });

  it('[semi, semi] uden 5.-pladsen afvises — og [semi] alene efter en lagt 5.-plads ligeså', () => {
    expect(fejlTekster(planFaseKampe(g, MR, [SEMI1, SEMI2], NU))).toEqual([V13_EN_SEMI]);
    expect(fejlTekster(planFaseKampe(g, [...MR, P5], [SEMI1], NU))).toEqual([
      'Semifinalerne fredag 18/12 lægges ind i ÉN omgang: 2 semifinaler + kampen om 5. pladsen. Efter dette kald er der 1 af 2 semifinaler. '
      + 'Er en af rækkerne kampen om 5. pladsen, så vælg den i rækkens vælger; mangler den, så tilføj den som en ny række. '
      + 'Ellers kan 🏆 Semifinalisterne blive afregnet med forkerte hold.',
    ]);
  });

  it('et rent MÆRKET kald er altid tilladt — og så kan semierne komme bagefter', () => {
    const foer = planFaseKampe(g, MR, [FEMTE], NU);
    expect(foer.fejl).toEqual([]);
    expect(foer.puljeAfgoeres).toBe(false);
    const semier = planFaseKampe(g, [...MR, P5], [SEMI1, SEMI2], NU);
    expect(semier.fejl).toEqual([]);
    expect(semier.puljeAfgoeres).toBe(true);
  });

  it('NØDUDVEJEN (placeringskampe: []): semierne alene godtages igen, og et mærke afvises', () => {
    const x = spil({ placeringskampe: [] });
    expect(planFaseKampe(x, MR, [SEMI1, SEMI2], NU).fejl).toEqual([]);
    expect(fejlTekster(planFaseKampe(x, MR, [FEMTE], NU))).toEqual([
      'Semifinaler har ingen plads til kampen om 5. pladsen — vælg «Semifinalerne» i rækkens vælger, eller ret datoen',
    ]);
  });

  it('V13 (i): et mærke skal ramme en LEDIG plads i sin runde — ellers en linjefejl', () => {
    // Finaledagen har ingen plads.
    expect(planFaseKampe(g, MR, [k('2026-12-20', '15:00', 'Rumænien', 'Tyskland', 5)], NU).fejl)
      .toEqual([{ linje: 1, tekst: 'Finaledag har ingen plads til kampen om 5. pladsen — vælg «Finaledagen» i rækkens vælger, eller ret datoen' }]);
    // En anden placering end pladsens.
    expect(fejlTekster(planFaseKampe(g, MR, [k('2026-12-18', '15:00', 'Rumænien', 'Tyskland', 7)], NU)))
      .toEqual(['Semifinaler har ingen plads til kampen om 7. pladsen — vælg «Semifinalerne» i rækkens vælger, eller ret datoen']);
    // Allerede lagt ind.
    expect(fejlTekster(planFaseKampe(g, [...MR, P5], [k('2026-12-18', '15:00', 'Ungarn', 'Holland', 5)], NU)))
      .toEqual(['kampen om 5. pladsen er allerede lagt ind (Rumænien–Tyskland)']);
    // To rækker med samme mærke i ét kald.
    expect(planFaseKampe(g, MR, [FEMTE, k('2026-12-18', '16:00', 'Ungarn', 'Holland', 5)], NU).fejl)
      .toEqual([{ linje: 2, tekst: 'kampen om 5. pladsen står allerede i en anden række (Rumænien–Tyskland)' }]);
    // Et mærke, der ikke er et heltal.
    expect(fejlTekster(planFaseKampe(g, MR, [k('2026-12-18', '15:00', 'Rumænien', 'Tyskland', '5')], NU)))
      .toEqual(['rækkens placering er ugyldig — vælg den igen i rækkens vælger']);
    // Et heltal uden for 1-99 ekkoes ikke tilbage som «kampen om 1e+300. pladsen»
    // (Security kan) — og hverken 0 eller 99/100-grænsen glider over i pladsteksten.
    for (const p of [1e300, 100, 0, -5]) {
      expect(fejlTekster(planFaseKampe(g, MR, [k('2026-12-18', '15:00', 'Rumænien', 'Tyskland', p)], NU)), String(p))
        .toEqual(['rækkens placering er ugyldig — vælg den igen i rækkens vælger']);
    }
    expect(fejlTekster(planFaseKampe(g, MR, [k('2026-12-18', '15:00', 'Rumænien', 'Tyskland', 99)], NU)))
      .toEqual(['Semifinaler har ingen plads til kampen om 99. pladsen — vælg «Semifinalerne» i rækkens vælger, eller ret datoen']);
    // null er en almindelig kamp (klienten sender den for «En af semifinalerne»).
    expect(planFaseKampe(g, MR, [{ ...SEMI1, placeringskamp: null }, { ...SEMI2, placeringskamp: null }, FEMTE], NU).fejl).toEqual([]);
  });

  it('V3 tæller den mærkede med: et hold kan ikke stå i både en semi og 5.-pladsen', () => {
    const p = planFaseKampe(g, MR, [SEMI1, SEMI2, k('2026-12-18', '15:00', 'Norge', 'Tyskland', 5)], NU);
    expect(fejlTekster(p)[0]).toMatch(/^Norge spiller allerede i semifinalerne \(Norge–Danmark/);
  });

  it('V9 for 5.-pladsen: begge hold skal have en kamp i hovedrunden', () => {
    const p = planFaseKampe(g, MR, [SEMI1, SEMI2, k('2026-12-18', '15:00', 'Rumænien', 'Island', 5)], NU);
    expect(fejlTekster(p)).toContain('Island har ingen kamp i hovedrunden');
  });

  it('QC B1: en semi forvekslet med 5.-pladsen GODTAGES af serveren — men tør-kørslen siger holdene højt', () => {
    // Serveren kan ikke se forbytningen (grupper er ikke spejlet: «IHF afgør»).
    // Nettet er klientens krydstjek og denne advarsel: holdene står ved navn.
    const p = planFaseKampe(g, MR, [{ ...SEMI1, placeringskamp: 5 }, SEMI2, FEMTE_UMAERKET], NU);
    expect(p.fejl).toEqual([]);
    expect(p.advarsler).toContain('Når du opretter disse, afgøres 🏆 Semifinalisterne, og bonussen skrives på stillingen med det samme. '
      + '🏆 Semifinalisterne bliver Frankrig, Sverige, Rumænien, Tyskland; kampen om 5. pladsen: Norge–Danmark.');
  });
});

describe('finaledagen låser sig ikke med 3 kampe i runde 15 (test 3)', () => {
  const g = spil();
  const semier = [
    medFacit(S1, '1', 30, 25), medFacit(S2, '2', 24, 28),
    medFacit(P5, '1', 31, 29),
  ];
  const NU_FIN = Date.parse('2026-12-18T23:00:00Z');

  it('bronze (taberne) og finale (vinderne) kan lægges ind efter [semi, semi, 5.-plads (mærket)]', () => {
    const p = planFaseKampe(g, [...MR, ...semier], [
      k('2026-12-20', '15:15', 'Danmark', 'Frankrig'),
      k('2026-12-20', '18:00', 'Norge', 'Sverige'),
    ], NU_FIN);
    expect(p.fejl).toEqual([]);
    expect(p.nye.map((n) => n.id)).toEqual(['r16-den-fra', 'r16-nor-swe']);
  });

  it('5.-plads-holdene har ingen plads på finaledagen', () => {
    const p = planFaseKampe(g, [...MR, ...semier], [k('2026-12-20', '15:15', 'Rumænien', 'Danmark')], NU_FIN);
    expect(fejlTekster(p)).toEqual(['Rumænien har ingen kamp i semifinalerne']);
  });

  it('finaledagen venter ikke på kampen om 5. pladsen (forrigeFaseVenter) — men på semierne', () => {
    const udenFemteFacit = [semier[0], semier[1], P5];
    const dag16 = dageStatus(g, [...MR, ...udenFemteFacit], NU_FIN).find((d) => d.runde === 16);
    expect(dag16.venterPaa).toBeNull();
    expect(planFaseKampe(g, [...MR, ...udenFemteFacit], [k('2026-12-20', '18:00', 'Norge', 'Sverige')], NU_FIN).fejl).toEqual([]);
    const udenSemiFacit = [S1, semier[1], semier[2]];
    expect(dageStatus(g, [...MR, ...udenSemiFacit], NU_FIN).find((d) => d.runde === 16).venterPaa)
      .toEqual({ fase: 'semifinalerne', uden: 1 });
  });
});

describe('dagens forventede antal og panelets tekster (test 6)', () => {
  const g = spil();
  it('dag 15 forventer 3 med pladsen, 2 uden — dag 16 er uændret', () => {
    const d15 = dageStatus(g, MR, NU).find((d) => d.runde === 15);
    expect(d15).toMatchObject({ forventet: 3, pladser: [5], har: 0, harFast: 0, harPladser: [] });
    expect(dageStatus(g, MR, NU).find((d) => d.runde === 16)).toMatchObject({ forventet: 2, pladser: [] });
    expect(dageStatus(spil({ placeringskampe: [] }), MR, NU).find((d) => d.runde === 15).forventet).toBe(2);
    const fuld = dageStatus(g, [...MR, P5, S1, S2], NU).find((d) => d.runde === 15);
    expect(fuld).toMatchObject({ har: 3, harFast: 2, harPladser: [5] });
  });

  it('QC kan: «0 af 2 + kampen om 5. pladsen» — aldrig «0 af 3» eller «3 af 2»', () => {
    const s = faseStatus(g, MR, NU);
    expect(s.linjer).toContain('Semifinaler: 0 af 2 kampe er lagt ind, og kampen om 5. pladsen mangler.');
    expect(s.linjer.at(-1)).toBe('Dage, der mangler kampe og stadig kan få dem: Semifinaler (fre 18/12) 0 af 2 + kampen om 5. pladsen (mangler); Finaledag (søn 20/12) 0 af 2.');
    expect(s.faser.find((f) => f.navn === 'Semifinaler')).toEqual({ navn: 'Semifinaler', har: 0, antalKampe: 2 });
    const kunFemte = faseStatus(g, [...MR, P5], NU);
    expect(kunFemte.linjer).toContain('Semifinaler: 0 af 2 kampe er lagt ind, og kampen om 5. pladsen er også lagt ind.');
    const fuld = faseStatus(g, [...MR, P5, S1, S2], NU);
    expect(fuld.faser.find((f) => f.navn === 'Semifinaler').har).toBe(2);
    expect(fuld.linjer.join(' ')).not.toMatch(/Semifinaler:/);
    expect(fuld.aabneDage.map((d) => d.runde)).toEqual([16]);
    // Semierne uden 5.-pladsen (kun muligt uden om V13): fasen siger, hvad der mangler.
    expect(faseStatus(g, [...MR, S1, S2], NU).linjer).toContain('Semifinaler: 2 af 2 kampe er lagt ind, og kampen om 5. pladsen mangler.');
  });

  it('alarmen (faseVagtTilstand) og advarslen efter oprettelse bruger samme form', () => {
    const t = faseVagtTilstand(g, MR, Date.parse('2026-12-17T11:30:00Z'));
    const r15 = t.alarmer.find((a) => a.kampId === 'r15');
    expect(r15.besked).toContain('Semifinaler (fre 18/12): 0 af 2 kampe + kampen om 5. pladsen (mangler) er lagt ind.');
    const p = planFaseKampe(g, MR, [FEMTE], NU);
    expect(p.advarsler).toContain('Semifinaler (fre 18/12): 0 af 2 kampe + kampen om 5. pladsen (lagt ind) efter denne oprettelse. Læg helst hele dagen ind ad gangen — Tip-siden ser færdig ud med en halv dag.');
  });
});

/** Fake Firestore: spil + kampe; batch.create fejler på et eksisterende id. */
function makeDb(game, matches) {
  const docs = new Map(matches.map((m) => [m.id, { ...m }]));
  const matchesCol = {
    async get() { return { docs: [...docs].map(([id, d]) => ({ id, data: () => d })) }; },
    doc: (id) => ({ __id: id }),
  };
  const gameRef = {
    async get() { return { exists: true, data: () => game }; },
    collection: () => matchesCol,
  };
  return {
    _docs: docs,
    collection: () => ({ doc: () => gameRef }),
    batch() {
      const ops = [];
      return {
        create(ref, data) { ops.push({ id: ref.__id, data }); },
        async commit() { for (const o of ops) docs.set(o.id, o.data); },
      };
    },
  };
}

describe('aftrykket binder mærket, og kun serveren skriver det (test 4)', () => {
  const g = spil();
  const settle = async () => ({ settled: 0 });

  it('tør-kørsel med mærket på 5.-pladsen + skrivning med mærket på en semi → afvist, intet skrevet', async () => {
    const db = makeDb(g, MR);
    const toer = await opretFaseKampeCore(db, FieldValue, { gameId: 'hem2026-damer', kampe: [FEMTE, SEMI1, SEMI2], nowMs: NU, tilTimestamp: ts, settle });
    expect(toer.fejl).toEqual([]);
    const byttet = [FEMTE_UMAERKET, { ...SEMI1, placeringskamp: 5 }, SEMI2];
    await expect(opretFaseKampeCore(db, FieldValue, {
      gameId: 'hem2026-damer', kampe: byttet, nowMs: NU, tilTimestamp: ts, settle, dryRun: false, aftryk: toer.aftryk,
    })).rejects.toMatchObject({ kode: 'failed-precondition', message: expect.stringMatching(/Noget er ændret siden tør-kørslen/) });
    expect(db._docs.size).toBe(MR.length);
  });

  it('skrivningen: PRÆCIS kampens felter + placeringskamp på 5.-pladsen — semierne får intet mærke', async () => {
    const db = makeDb(g, MR);
    const kald = [];
    const toer = await opretFaseKampeCore(db, FieldValue, { gameId: 'hem2026-damer', kampe: [FEMTE, SEMI1, SEMI2], nowMs: NU, tilTimestamp: ts, settle });
    // Tør-kørslen viser mærket (nyVisning) — kun på den mærkede.
    expect(toer.nye.map((n) => [n.id, n.placering])).toEqual([
      ['r15-rou-ger', 'kampen om 5. pladsen'], ['r15-nor-den', undefined], ['r15-fra-swe', undefined],
    ]);
    const res = await opretFaseKampeCore(db, FieldValue, {
      gameId: 'hem2026-damer', kampe: [FEMTE, SEMI1, SEMI2], nowMs: NU, tilTimestamp: ts, dryRun: false, aftryk: toer.aftryk,
      settle: async (d, fv, id, matches) => { kald.push(rundeFacit(puljeKonfig(g), g, matches)); return { settled: 2 }; },
    });
    expect(res.skrevet).toBe(true);
    const femte = db._docs.get('r15-rou-ger');
    expect(Object.keys(femte).sort()).toEqual(['away', 'eloAway', 'eloHome', 'home', 'kickoff', 'odds', 'placeringskamp', 'round', 'updatedAt']);
    expect(femte.placeringskamp).toBe(5);
    expect(Object.keys(db._docs.get('r15-nor-den'))).not.toContain('placeringskamp');
    // Afregningen (V12) så PRÆCIS de fire semifinalister.
    expect(res.puljeAfregnet).toEqual({ settled: 2 });
    expect(kald).toEqual([['Norge', 'Danmark', 'Frankrig', 'Sverige']]);
  });
});

describe('spejlet: de nye hjælpere svarer ens i klient og server', () => {
  const SPIL = [
    spil(), spil({ placeringskampe: [] }), spil({ placeringskampe: [{ runde: 14, placering: 5 }] }),
    spil({ placeringskampe: [{ runde: 15, placering: 5 }, { runde: 16, placering: 7 }] }), { placeringskampe: [{ runde: 15, placering: 5 }] }, null,
  ];
  const server = require('./faser');
  it('placeringsKampeFejl, harPlaceringskampe, placeringerIRunde', () => {
    for (const g of SPIL) {
      expect(server.placeringsKampeFejl(g)).toEqual(srcFaser.placeringsKampeFejl(g));
      expect(server.harPlaceringskampe(g)).toBe(srcFaser.harPlaceringskampe(g));
      for (const r of [14, 15, 16, null]) expect(server.placeringerIRunde(g, r)).toEqual(srcFaser.placeringerIRunde(g, r));
    }
    for (const m of [P5, S1, null, { placeringskamp: 0 }]) expect(server.erPlaceringskamp(m)).toBe(srcFaser.erPlaceringskamp(m));
    for (const n of [5, 7, undefined]) expect(server.placeringTekst(n)).toBe(srcFaser.placeringTekst(n));
  });
});
