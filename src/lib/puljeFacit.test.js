// Puljen «semifinalisterne»: HVORNÅR en runde-pulje er afgjort, og hvad facit er.
//
// Fælden, testene her er skrevet for: "alle kampe har mål" var serverens
// eneste vagt. I en turnering er den sand efter kvartfinalerne, FØR
// semifinalerne er lagt ind — og så ville puljen blive afregnet mod en tabel
// over hele turneringen. Den første test nedenfor er derfor præcis dén liste.
import { describe, it, expect } from 'vitest';
import {
  alleKampeSpillet, facitFase, faseHold, rundeFacit, puljeKanAfregnes, puljeKonfigFejl,
  puljeFaseFejl, puljeSeedFejl, rundePuljeDato, rundePuljeTekster,
  officielHalvsaeson, puljeAfgoeresUdenResultat, officielFacit, puljeLigeNu, officielTabelFejl,
  OFFICIEL_TABEL_FRIST_MS,
} from './puljeFacit';
import { GAMES } from '../../scripts/games.mjs';
import { puljeKonfig } from './superligaScoring';
import {
  TEST_FASER, TEST_FASER_EN_KVARTRUNDE, HAANDBOLD_SPIL, kl18,
} from '../test/faseKalender';

const RUNDE_PULJE = Object.freeze({ poolSize: 4, facitKilde: 'runde', facitFase: 'Semifinaler' });
const HVM = Object.freeze({ ...HAANDBOLD_SPIL, pulje: RUNDE_PULJE });
const K = puljeKonfig(HVM);

function kampe(runde, par, maal = false) {
  return par.map(([h, a], i) => ({
    id: `r${runde}-${i}`, round: runde, home: h, away: a, kickoff: kl18('2027-01-29'),
    ...(maal ? { homeGoals: 30, awayGoals: 28 } : {}),
  }));
}
// Kvartfinalerne spillet (runde 14-15), semifinalerne (runde 16) lagt ind uden mål.
const KVART = [
  ...kampe(14, [['DK', 'NO'], ['FR', 'ES']], true),
  ...kampe(15, [['SE', 'DE'], ['HR', 'IS']], true),
];
const SEMI = kampe(16, [['DK', 'FR'], ['SE', 'HR']]);

describe('puljeKanAfregnes — runde-puljen', () => {
  it('IKKE efter kvartfinalerne, selv om hver oprettet kamp har mål', () => {
    // Det gamle kriterium siger ja her. Det er hele fejlen.
    expect(alleKampeSpillet(KVART)).toBe(true);
    expect(puljeKanAfregnes(K, HVM, KVART)).toBe(false);
    expect(rundeFacit(K, HVM, KVART)).toBeNull();
  });

  it('JA, så snart semifinalerne er lagt ind — før de er spillet', () => {
    const liste = [...KVART, ...SEMI];
    // Og her siger det gamle kriterium nej (semifinalerne har ingen mål).
    expect(alleKampeSpillet(liste)).toBe(false);
    expect(puljeKanAfregnes(K, HVM, liste)).toBe(true);
    expect(rundeFacit(K, HVM, liste)).toEqual(['DK', 'FR', 'SE', 'HR']);
  });

  it('facit er KUN semifinalernes hold — ikke kvartfinalernes, ikke finalens', () => {
    const finale = kampe(17, [['DK', 'SE'], ['FR', 'HR']]);
    const facit = rundeFacit(K, HVM, [...KVART, ...SEMI, ...finale]);
    expect(facit).toEqual(['DK', 'FR', 'SE', 'HR']);
    for (const ude of ['NO', 'ES', 'DE', 'IS']) expect(facit).not.toContain(ude);
  });

  it('en HALV fase giver intet facit', () => {
    expect(puljeKanAfregnes(K, HVM, [...KVART, SEMI[0]])).toBe(false);
  });

  it('for MANGE kampe i fasens runder giver heller intet (en datafejl er ikke et facit)', () => {
    const ekstra = { ...SEMI[0], id: 'x', home: 'NO', away: 'ES' };
    expect(puljeKanAfregnes(K, HVM, [...KVART, ...SEMI, ekstra])).toBe(false);
  });

  it('et hold, der mangler, eller står tomt, giver intet facit', () => {
    expect(faseHold(HVM, [SEMI[0], { ...SEMI[1], away: null }], 'Semifinaler')).toBeNull();
    expect(faseHold(HVM, [SEMI[0], { ...SEMI[1], home: '   ' }], 'Semifinaler')).toBeNull();
    expect(faseHold(HVM, [SEMI[0], { ...SEMI[1], home: 7 }], 'Semifinaler')).toBeNull();
  });

  it('samme hold to gange giver intet facit', () => {
    expect(faseHold(HVM, [SEMI[0], { ...SEMI[1], home: 'DK' }], 'Semifinaler')).toBeNull();
  });

  it('holdnavne trimmes, og runde som tekst tæller ikke', () => {
    expect(faseHold(HVM, [{ ...SEMI[0], home: ' DK ' }, SEMI[1]], 'Semifinaler')).toEqual(['DK', 'FR', 'SE', 'HR']);
    expect(faseHold(HVM, [{ ...SEMI[0], round: '16' }, SEMI[1]], 'Semifinaler')).toEqual(['DK', 'FR', 'SE', 'HR']);
    expect(faseHold(HVM, [{ ...SEMI[0], round: 16.5 }, SEMI[1]], 'Semifinaler')).toBeNull();
  });

  it('fasen slås op på NAVN; ukendt, tomt eller dobbelt navn giver intet', () => {
    expect(facitFase(HVM, 'Semifinaler')).toMatchObject({ fra: 16, til: 16, antalKampe: 2, start: '2027-01-29' });
    expect(facitFase(HVM, ' Semifinaler ')).toMatchObject({ fra: 16 });
    expect(facitFase(HVM, 'Ottendedele')).toBeNull();
    expect(facitFase(HVM, '')).toBeNull();
    expect(facitFase(HVM, null)).toBeNull();
    expect(facitFase({ ...HVM, faser: undefined }, 'Semifinaler')).toBeNull();
  });

  it('uden antalKampe på fasen kan den aldrig afgøres', () => {
    const uden = { ...HVM, faser: TEST_FASER.map((f) => (f.navn === 'Semifinaler' ? { ...f, antalKampe: undefined } : f)) };
    expect(puljeKanAfregnes(puljeKonfig(uden), uden, [...KVART, ...SEMI])).toBe(false);
  });

  // QC-fund: badgen under Spil-tidsplan siger «bliver aldrig afregnet, før det
  // er rettet» ved ENHVER puljeKonfigFejl. Med fasen rigtigt lagt ind gav
  // prædikatet før ja til forkert poolSize og et bundspørgsmål — så serveren
  // afregnede, og PuljeTip viste et facit, under den røde advarsel.
  it('en konfigurationsfejl afgør intet — også med fasen rigtigt lagt ind', () => {
    const liste = [...KVART, ...SEMI];
    for (const pulje of [{ ...RUNDE_PULJE, poolSize: 6 }, { ...RUNDE_PULJE, nedSize: 2 }]) {
      const g = { ...HVM, pulje };
      expect(puljeKonfigFejl(g), JSON.stringify(pulje)).toHaveLength(1);
      expect(puljeKanAfregnes(puljeKonfig(g), g, liste), JSON.stringify(pulje)).toBe(false);
    }
    // Kontrol: den rigtige konfiguration afgør på samme liste.
    expect(puljeKanAfregnes(K, HVM, liste)).toBe(true);
  });
});

describe('puljeKanAfregnes — liga-puljerne er uændrede', () => {
  const SPILLET = [{ home: 'A', away: 'B', homeGoals: 1, awayGoals: 0 }];
  const HALVT = [...SPILLET, { home: 'C', away: 'D', homeGoals: null, awayGoals: null }];

  for (const [navn, game] of [
    ['Superligaen', { pulje: { poolSize: 6 } }],
    ['Premier League', { pulje: { poolSize: 4, nedSize: 3, facitKilde: 'egneKampe', tabelDeling: false } }],
    ['intet spil', null],
  ]) {
    it(`${navn}: alle kampe skal have mål`, () => {
      const k = puljeKonfig(game);
      expect(puljeKanAfregnes(k, game, SPILLET)).toBe(true);
      expect(puljeKanAfregnes(k, game, HALVT)).toBe(false);
      expect(puljeKanAfregnes(k, game, [])).toBe(false);
      // rundeFacit er KUN for runde-puljen.
      expect(rundeFacit(k, game, SPILLET)).toBeNull();
    });
  }

  it('alleKampeSpillet: tom streng og null er ikke mål; 0 er', () => {
    expect(alleKampeSpillet([{ homeGoals: 0, awayGoals: 0 }])).toBe(true);
    expect(alleKampeSpillet([{ homeGoals: '', awayGoals: 0 }])).toBe(false);
    expect(alleKampeSpillet([{ homeGoals: 1, awayGoals: undefined }])).toBe(false);
    expect(alleKampeSpillet(null)).toBe(false);
  });
});

describe('puljeKonfigFejl — en pulje, der aldrig kan afgøres, siges højt', () => {
  it('den rigtige form har ingen fejl', () => {
    expect(puljeKonfigFejl(HVM)).toEqual([]);
  });

  it('SL, PL og spil uden pulje har aldrig fejl her', () => {
    expect(puljeKonfigFejl({ pulje: { poolSize: 6 } })).toEqual([]);
    expect(puljeKonfigFejl({ pulje: { poolSize: 4, nedSize: 3, facitKilde: 'egneKampe' } })).toEqual([]);
    expect(puljeKonfigFejl(HAANDBOLD_SPIL)).toEqual([]);
    expect(puljeKonfigFejl(null)).toEqual([]);
  });

  it('hver fejl har sin egen tekst', () => {
    expect(puljeKonfigFejl({ ...HVM, pulje: { ...RUNDE_PULJE, facitFase: '' } })[0]).toMatch(/facitFase mangler/);
    expect(puljeKonfigFejl({ ...HVM, faser: undefined })[0]).toMatch(/ingen gyldig fasekalender/);
    expect(puljeKonfigFejl({ ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Ottendedele' } }))
      .toEqual(['fasen «Ottendedele» findes ikke i kalenderen']);
    expect(puljeKonfigFejl({ ...HVM, pulje: { ...RUNDE_PULJE, poolSize: 6 } }))
      .toEqual(['puljen beder om 6 hold, men «Semifinaler» har 4 (2 kampe)']);
    // …og FOR FÅ er også en fejl (M07b: «!==» → «>» overlevede, fordi kun
    // «6 > 4» var testet).
    expect(puljeKonfigFejl({ ...HVM, pulje: { ...RUNDE_PULJE, poolSize: 2 } }))
      .toEqual(['puljen beder om 2 hold, men «Semifinaler» har 4 (2 kampe)']);
    // Manglende poolSize er 6 i normalizeren — og det er det, fladen beder om.
    expect(puljeKonfigFejl({ ...HVM, pulje: { facitKilde: 'runde', facitFase: 'Semifinaler' } }))
      .toEqual(['puljen beder om 6 hold, men «Semifinaler» har 4 (2 kampe)']);
    expect(puljeKonfigFejl({ ...HVM, pulje: { ...RUNDE_PULJE, nedSize: 2 } }))
      .toEqual(['en runde-pulje har intet bundspørgsmål (nedSize skal være 0)']);
    const udenAntal = { ...HVM, faser: TEST_FASER.map((f) => (f.navn === 'Semifinaler' ? { ...f, antalKampe: undefined } : f)) };
    expect(puljeKonfigFejl(udenAntal)[0]).toMatch(/intet antalKampe/);
  });

  it('to faser med samme navn er en fejl, ikke et valg', () => {
    // En gyldig kalender kan godt have to faser med samme navn (formkontrollen
    // ser kun på runder og datoer).
    const faser = TEST_FASER.map((f) => (f.navn === 'Finaledag' ? { ...f, navn: 'Semifinaler' } : f));
    const g = { ...HVM, faser };
    expect(puljeKonfigFejl(g)).toEqual(['fasen «Semifinaler» står 2 gange i kalenderen']);
    expect(facitFase(g, 'Semifinaler')).toBeNull();
  });
});

describe('rundePuljeTekster — ordene og datoen kommer af kalenderen', () => {
  it('spørgsmålet og hvornår puljen afgøres', () => {
    expect(rundePuljeTekster(HVM, K)).toEqual({
      spoergsmaal: 'Hvilke fire hold når semifinalerne?',
      afgoeres: 'Puljen afgøres, når semifinalerne er lagt ind — de spilles fredag 29. januar.',
    });
  });

  it('en fase over flere dage siger "fra"', () => {
    const g = { ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Kvartfinaler', poolSize: 8 } };
    expect(rundePuljeTekster(g, puljeKonfig(g))).toEqual({
      spoergsmaal: 'Hvilke otte hold når kvartfinalerne?',
      afgoeres: 'Puljen afgøres, når kvartfinalerne er lagt ind — de spilles fra onsdag 27. januar.',
    });
  });

  it('omdøbes fasen i kalenderen, følger teksten med (intet spejl i labels)', () => {
    const faser = TEST_FASER.map((f) => (f.navn === 'Semifinaler' ? { ...f, bestemt: 'De sidste fire' } : f));
    const g = { ...HVM, faser };
    expect(rundePuljeTekster(g, puljeKonfig(g)).spoergsmaal).toBe('Hvilke fire hold når de sidste fire?');
  });

  it('uden fasen i kalenderen loves ingen dato', () => {
    const g = { ...HVM, faser: undefined };
    const t = rundePuljeTekster(g, puljeKonfig(g));
    expect(t.afgoeres).toBe('Puljen afgøres, når semifinaler er lagt ind.');
    expect(t.afgoeres).not.toMatch(/januar|spilles/);
  });

  it('null for alle andre puljer', () => {
    expect(rundePuljeTekster({ pulje: { poolSize: 6 } }, puljeKonfig({ pulje: { poolSize: 6 } }))).toBeNull();
    expect(rundePuljeTekster(HAANDBOLD_SPIL, null)).toBeNull();
  });

  it('tal over ti skrives med cifre', () => {
    const g = { ...HVM, pulje: { ...RUNDE_PULJE, poolSize: 16 } };
    expect(rundePuljeTekster(g, puljeKonfig(g)).spoergsmaal).toBe('Hvilke 16 hold når semifinalerne?');
  });
});

// ---------------------------------------------------------------------------
// FASENS KAMPE LAGT FORKERT IND (modstander-fund R4b). faseHold svarer null
// både for "ikke lagt ind endnu" og for "lagt forkert ind"; den første er
// normal, den anden en tavs fejl. Semifinalerne starter fredag 29/1 2027.
// ---------------------------------------------------------------------------
describe('puljeFaseFejl — fasen lagt forkert ind siges højt', () => {
  const FOER = Date.parse('2027-01-28T12:00:00Z');   // dagen før
  const DAGEN = Date.parse('2027-01-29T22:00:00Z');  // fredag aften, dansk tid (23.00)
  const EFTER = Date.parse('2027-01-30T12:00:00Z');  // dagen efter

  it('rigtigt lagt ind: ingen fejl — før, på og efter startdagen', () => {
    for (const t of [FOER, DAGEN, EFTER]) expect(puljeFaseFejl(HVM, [...KVART, ...SEMI], t)).toBeNull();
  });

  it('ikke lagt ind endnu er IKKE en fejl — før og på startdagen', () => {
    for (const t of [FOER, DAGEN]) {
      expect(puljeFaseFejl(HVM, KVART, t)).toBeNull();
      expect(puljeFaseFejl(HVM, [...KVART, SEMI[0]], t)).toBeNull();
      expect(puljeFaseFejl(HVM, [...KVART, SEMI[0], { ...SEMI[1], away: '' }], t)).toBeNull();
    }
  });

  it('efter startdagen er en manglende kamp en fejl — med tal og dato', () => {
    expect(puljeFaseFejl(HVM, KVART, EFTER))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men kun 0 af 2 kampe er lagt ind');
    expect(puljeFaseFejl(HVM, [...KVART, SEMI[0]], EFTER))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men kun 1 af 2 kampe er lagt ind');
  });

  it('efter startdagen er et manglende hold en fejl', () => {
    expect(puljeFaseFejl(HVM, [...KVART, SEMI[0], { ...SEMI[1], away: '' }], EFTER))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men et hold mangler i fasens kampe');
    expect(puljeFaseFejl(HVM, [...KVART, SEMI[0], { ...SEMI[1], home: null, away: ' ' }], EFTER))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men 2 hold mangler i fasens kampe');
  });

  it('for mange kampe og et hold i to kampe er fejl MED DET SAMME', () => {
    const tre = [...KVART, ...SEMI, { id: 'x', round: 16, home: 'NO', away: 'ES' }];
    expect(puljeFaseFejl(HVM, tre, FOER)).toBe('«Semifinaler» har 3 kampe, men kalenderen siger 2');
    const dublet = [...KVART, SEMI[0], { ...SEMI[1], home: 'DK' }];
    expect(puljeFaseFejl(HVM, dublet, FOER)).toBe('DK står i to kampe i «Semifinaler»');
  });

  it('en konfigurationsfejl meldes af puljeKonfigFejl, ikke her — og liga-puljer har aldrig fejl her', () => {
    expect(puljeFaseFejl({ ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Ottendedele' } }, KVART, EFTER)).toBeNull();
    for (const g of [{ pulje: { poolSize: 6 } }, { pulje: { poolSize: 4, nedSize: 3, facitKilde: 'egneKampe' } }, HAANDBOLD_SPIL, null]) {
      expect(puljeFaseFejl(g, KVART, EFTER)).toBeNull();
    }
  });

  // DANSK DATO, IKKE UTC (TM-fund). 00.30 dansk tid lørdag er 23.30Z fredag:
  // i UTC er semifinalernes startdag ikke passeret endnu. Testens øvrige
  // tidspunkter (12.00Z, 22.00Z) ligger, hvor de to datoer er ens, så en
  // `toISOString()` i stedet for kbhDato overlevede. Begge ender skal ramme
  // døgnskiftet: 23.30 dansk tid fredag er IKKE begyndt.
  it('døgnskiftet er dansk: 00.30 lørdag tæller fasen som begyndt, 23.30 fredag gør ikke', () => {
    const fredag2330 = Date.parse('2027-01-29T22:30:00Z');
    const loerdag0030 = Date.parse('2027-01-29T23:30:00Z');
    expect(puljeFaseFejl(HVM, KVART, fredag2330)).toBeNull();
    expect(puljeFaseFejl(HVM, KVART, loerdag0030))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men kun 0 af 2 kampe er lagt ind');
    expect(rundePuljeTekster(HVM, K, fredag2330).afgoeres)
      .toBe('Puljen afgøres, når semifinalerne er lagt ind — de spilles fredag 29. januar.');
    expect(rundePuljeTekster(HVM, K, loerdag0030).afgoeres)
      .toBe('Puljen afgøres, når semifinalerne er lagt ind — de skulle være begyndt fredag 29. januar.');
  });

  it('uden et ur er intet "begyndt" — kun de strukturelle fejl meldes', () => {
    expect(puljeFaseFejl(HVM, KVART, undefined)).toBeNull();
    expect(puljeFaseFejl(HVM, [...KVART, SEMI[0], { ...SEMI[1], home: 'DK' }], undefined)).toBe('DK står i to kampe i «Semifinaler»');
  });

  // DEN BINDENDE EGENSKAB: efter startdagen er "intet facit" ALDRIG tavst.
  // Hver liste, hvor faseHold er null, har en grund — og hver grund betyder,
  // at der intet facit er.
  it('efter startdagen: faseHold null ⇔ en fejl (matrix)', () => {
    const LISTER = [
      KVART, [...KVART, ...SEMI], [...KVART, SEMI[0]], [...KVART, SEMI[0], { ...SEMI[1], away: '' }],
      [...KVART, SEMI[0], { ...SEMI[1], home: 'DK' }], [...KVART, ...SEMI, { id: 'x', round: 16, home: 'NO', away: 'ES' }],
      [...KVART, SEMI[0], { ...SEMI[1], home: '  ' }], [...SEMI],
    ];
    let nul = 0;
    for (const liste of LISTER) {
      const tomt = faseHold(HVM, liste, 'Semifinaler') == null;
      if (tomt) nul += 1;
      expect(puljeFaseFejl(HVM, liste, EFTER) != null, JSON.stringify(liste.slice(-2))).toBe(tomt);
    }
    expect(nul).toBeGreaterThanOrEqual(5); // matrixen rammer begge udfald
  });
});

describe('rundePuljeDato og den forsinkede tekst', () => {
  it('datoen er én funktion — med "fra" over flere dage, null uden fasen', () => {
    expect(rundePuljeDato(HVM, K)).toBe('fredag 29. januar');
    const kvart = { ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Kvartfinaler', poolSize: 8 } };
    expect(rundePuljeDato(kvart, puljeKonfig(kvart))).toBe('fra onsdag 27. januar');
    expect(rundePuljeDato({ ...HVM, faser: undefined }, puljeKonfig({ ...HVM, faser: undefined }))).toBeNull();
    expect(rundePuljeDato({ pulje: { poolSize: 6 } }, puljeKonfig({ pulje: { poolSize: 6 } }))).toBeNull();
  });

  // «fra» spørger kalenderen om DATOER, ikke om antallet af runder: en
  // kvartfinalerunde over 26/1 og 27/1 er én runde (dage = 1), og den gamle
  // proxy `dage > 1` gav «tirsdag 26. januar» uden «fra» — rød her.
  it('en fase med ÉN runde over to datoer starter med «fra»; en fase på én dato gør ikke', () => {
    const en = { ...HAANDBOLD_SPIL, faser: TEST_FASER_EN_KVARTRUNDE };
    const kvart = { ...en, pulje: { ...RUNDE_PULJE, facitFase: 'Kvartfinaler', poolSize: 8 } };
    expect(rundePuljeDato(kvart, puljeKonfig(kvart))).toBe('fra tirsdag 26. januar');
    const semi = { ...en, pulje: RUNDE_PULJE };
    expect(rundePuljeDato(semi, puljeKonfig(semi))).toBe('fredag 29. januar');
    // En fase med flere runder (én dato hver) har stadig «fra».
    const hoved = { ...en, pulje: { ...RUNDE_PULJE, facitFase: 'Hovedrunde', poolSize: 8 } };
    expect(rundePuljeDato(hoved, puljeKonfig(hoved))).toBe('fra onsdag 20. januar');
  });

  it('er startdagen passeret, loves ingen dato, der er gået', () => {
    const efter = Date.parse('2027-01-30T12:00:00Z');
    expect(rundePuljeTekster(HVM, K, efter).afgoeres)
      .toBe('Puljen afgøres, når semifinalerne er lagt ind — de skulle være begyndt fredag 29. januar.');
    // Over flere dage: "skulle være begyndt" UDEN "fra".
    const kvart = { ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Kvartfinaler', poolSize: 8 } };
    expect(rundePuljeTekster(kvart, puljeKonfig(kvart), efter).afgoeres)
      .toBe('Puljen afgøres, når kvartfinalerne er lagt ind — de skulle være begyndt onsdag 27. januar.');
  });

  it('på startdagen og før: som før — og uden ur: som før', () => {
    for (const t of [Date.parse('2027-01-29T22:00:00Z'), Date.parse('2027-01-01T12:00:00Z'), undefined]) {
      expect(rundePuljeTekster(HVM, K, t).afgoeres)
        .toBe('Puljen afgøres, når semifinalerne er lagt ind — de spilles fredag 29. januar.');
    }
  });
});

// SEEDETS VAGT (scripts/seed-games.mjs afviser HELE kørslen ved én fejl).
// Den er også bundet i scripts/games.test.mjs og functions-platform — her står
// den lokalt ved sin egen kilde, så en mutation, der tager pladserne til
// placeringskampe ud af vagten, er rød i src/lib alene (Test Manager kan).
describe('puljeSeedFejl — seedets vagt', () => {
  const SPIL = Object.freeze({ ...HVM, pulje: { ...RUNDE_PULJE, maksStartRunde: 1 } });

  it('afviser en ugyldig plads til en placeringskamp — ikke kun puljens egne fejl', () => {
    expect(puljeSeedFejl(SPIL)).toEqual([]);
    // TEST_FASER: semifinalerne er runde 16 (én runde, antalKampe 2).
    expect(puljeSeedFejl({ ...SPIL, placeringskampe: [{ runde: 16, placering: 5 }] })).toEqual([]);
    expect(puljeSeedFejl({ ...SPIL, placeringskampe: [{ runde: 16, placering: 4 }] }))
      .toEqual(['placeringskamp 1: placering skal være et ulige heltal ≥ 5 (3 er bronzen — en almindelig kamp)']);
    expect(puljeSeedFejl({ ...SPIL, placeringskampe: { runde: 16, placering: 5 } }))
      .toEqual(['placeringskampe skal være en liste']);
    // Nødudvejen (docs/drift.md): en tom liste er «ingen pladser».
    expect(puljeSeedFejl({ ...SPIL, placeringskampe: [] })).toEqual([]);
  });

  it('puljens egne fejl og pladsernes fejl står ved siden af hinanden', () => {
    const fejl = puljeSeedFejl({ ...SPIL, pulje: RUNDE_PULJE, placeringskampe: 'x' });
    expect(fejl).toContain('placeringskampe skal være en liste');
    expect(fejl).toContain('maksStartRunde skal sættes eksplicit på en runde-pulje (ejerens valg — håndbold-VM: 1)');
    expect(fejl).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// HALVSÆSON-FACIT (PL-foråret): den officielle tabel efter alle 38 runder.
// Fixturen er spillets EGEN post i scripts/games.mjs — ikke en kopi.
// ---------------------------------------------------------------------------
const FORAAR = GAMES.find((g) => g.id === 'pl2627-foraar');
const HOLD20 = Array.from({ length: 20 }, (_, i) => `Hold ${String.fromCharCode(65 + i)}`); // Hold A … Hold T
/** En officiel tabel: rækkefølgen er rangen, `played` for alle. */
const tabel = (navne, played = 38) => navne.map((teamName, i) => ({ rank: i + 1, teamName, played, points: 100 - i }));
const FORAAR_SPIL = (standings) => ({ ...FORAAR, teams: HOLD20.map((name) => ({ name })), standings });
const KF = puljeKonfig(FORAAR);
// Forårets EGNE kampe: kun 2 hold har spillet — og de har spillet det
// OMVENDTE af tabellen. Faldt facit tilbage på egne kampe, ville toppen være
// Hold T og Hold S.
const EGNE = [
  { id: 'r19-1', round: 19, home: 'Hold T', away: 'Hold A', homeGoals: 5, awayGoals: 0, kickoff: Date.UTC(2027, 4, 23, 15) },
  { id: 'r19-2', round: 19, home: 'Hold S', away: 'Hold B', homeGoals: 4, awayGoals: 0, kickoff: Date.UTC(2027, 4, 23, 15) },
];

describe('officielFacit — halvsæson (pulje.officielKampe)', () => {
  it('foråret ER et halvsæson-spil, og knappen-gaten følger evnen', () => {
    expect(KF.officielKampe).toBe(38);
    expect(officielHalvsaeson(KF)).toBe(true);
    expect(puljeAfgoeresUdenResultat(KF)).toBe(true);
    // Superligaen (officiel UDEN officielKampe) og Juletabellen (egneKampe): nej.
    const sl = GAMES.find((g) => g.id === 'superliga2627');
    const jul = GAMES.find((g) => g.id === 'pl2627-efteraar');
    expect(officielHalvsaeson(puljeKonfig(sl))).toBe(false);
    expect(puljeAfgoeresUdenResultat(puljeKonfig(sl))).toBe(false);
    expect(officielHalvsaeson(puljeKonfig(jul))).toBe(false);
    expect(puljeAfgoeresUdenResultat(puljeKonfig(jul))).toBe(false);
    expect('officielKampe' in puljeKonfig(sl)).toBe(false);
  });

  it('komplet tabel (alle 20 har spillet 38): top 4 og BUNDEN 3 af tabellen — ikke af egne kampe', () => {
    const g = FORAAR_SPIL(tabel(HOLD20));
    expect(officielFacit(KF, g, EGNE)).toEqual({
      top: ['Hold A', 'Hold B', 'Hold C', 'Hold D'],
      bund: ['Hold R', 'Hold S', 'Hold T'],
    });
    expect(puljeKanAfregnes(KF, g, EGNE)).toBe(true);
    // Kampene behøver IKKE alle have facit: tabellen afgør (den tæller
    // efteråret med) — en ufærdig forårskamp i vores egen liste blokerer ikke.
    expect(puljeKanAfregnes(KF, g, [...EGNE, { id: 'x', home: 'Hold A', away: 'Hold B' }])).toBe(true);
  });

  it('INGEN tilbagefald: ét hold med 37 kampe → intet facit, heller ikke af egne kampe', () => {
    const st = tabel(HOLD20);
    st[7] = { ...st[7], played: 37 };
    const g = FORAAR_SPIL(st);
    expect(officielFacit(KF, g, EGNE)).toBeNull();
    expect(puljeKanAfregnes(KF, g, EGNE)).toBe(false);
    // Uden tabel overhovedet: også null (SL ville falde tilbage — se nedenfor).
    expect(officielFacit(KF, FORAAR_SPIL(undefined), EGNE)).toBeNull();
    expect(puljeKanAfregnes(KF, FORAAR_SPIL(undefined), EGNE)).toBe(false);
  });

  it('played skal være PRÆCIS 38 — også 39 (kildefejl) afvises', () => {
    expect(officielFacit(KF, FORAAR_SPIL(tabel(HOLD20, 39)), EGNE)).toBeNull();
    expect(officielFacit(KF, FORAAR_SPIL(tabel(HOLD20, 18)), EGNE)).toBeNull(); // efterårets tal
  });

  it('NAVNEVAGTEN: et holdnavn, spillet ikke kender, giver intet facit', () => {
    const st = tabel(HOLD20);
    st[2] = { ...st[2], teamName: 'Spurs' }; // ikke i game.teams
    expect(officielFacit(KF, FORAAR_SPIL(st), EGNE)).toBeNull();
    // Trimmet navn er det samme navn.
    const trim = tabel(HOLD20);
    trim[0] = { ...trim[0], teamName: ' Hold A ' };
    expect(officielFacit(KF, FORAAR_SPIL(trim), EGNE)).not.toBeNull();
  });

  it('præcis spillets hold, hver én gang: 19 rækker, 21 rækker og en dublet afvises', () => {
    expect(officielFacit(KF, FORAAR_SPIL(tabel(HOLD20.slice(0, 19))), EGNE)).toBeNull();
    expect(officielFacit(KF, FORAAR_SPIL(tabel([...HOLD20, 'Hold A'])), EGNE)).toBeNull();
    const dublet = tabel([...HOLD20.slice(0, 19), 'Hold A']);
    expect(officielFacit(KF, FORAAR_SPIL(dublet), EGNE)).toBeNull();
  });

  it('en tabel med forkerte rang-numre (hul i toppen) giver intet facit frem for et halvt', () => {
    const st = tabel(HOLD20).map((r) => (r.rank === 2 ? { ...r, rank: 0 } : r));
    expect(officielFacit(KF, FORAAR_SPIL(st), EGNE)).toBeNull();
  });
});

describe('officielFacit — Superligaen er UÆNDRET (officiel uden officielKampe)', () => {
  const sl = GAMES.find((g) => g.id === 'superliga2627');
  const SLK = puljeKonfig(sl);
  const H12 = HOLD20.slice(0, 12);
  const slSpil = (standings) => ({ ...sl, teams: H12.map((name) => ({ name })), standings });
  // 132 kampe = 22 runder à 6 → forventet played 22.
  const k132 = Array.from({ length: 132 }, (_, i) => ({ id: `m${i}`, home: 'Hold A', away: 'Hold B', homeGoals: 1, awayGoals: 0 }));

  it('top 6 af tabellen, når played passer med kampene; ingen bund', () => {
    expect(officielFacit(SLK, slSpil(tabel(H12, 22)), k132)).toEqual({
      top: ['Hold A', 'Hold B', 'Hold C', 'Hold D', 'Hold E', 'Hold F'], bund: null,
    });
  });

  it('null, når tabellen ikke passer med kampene (forbrugeren falder så tilbage som før)', () => {
    expect(officielFacit(SLK, slSpil(tabel(H12, 21)), k132)).toBeNull();
    expect(officielFacit(SLK, slSpil(tabel(H12.slice(0, 11), 22)), k132)).toBeNull();
    expect(officielFacit(SLK, slSpil(null), k132)).toBeNull();
  });

  it('navnevagten gælder IKKE Superligaen — dens adfærd er byte for byte den gamle', () => {
    const st = tabel(H12, 22);
    st[0] = { ...st[0], teamName: 'Ukendt FC' };
    expect(officielFacit(SLK, slSpil(st), k132).top[0]).toBe('Ukendt FC');
    // Antal kampe går ikke op i 6: ingen played-kontrol (som før).
    expect(officielFacit(SLK, slSpil(tabel(H12, 3)), k132.slice(0, 131))).not.toBeNull();
  });

  it('Juletabellen (egneKampe) får aldrig et officielt facit', () => {
    const jul = GAMES.find((g) => g.id === 'pl2627-efteraar');
    expect(officielFacit(puljeKonfig(jul), { ...jul, standings: tabel(HOLD20, 18) }, EGNE)).toBeNull();
  });
});

describe('puljeLigeNu — samme kilde som facit', () => {
  it('halvsæson: «lige nu» læser den officielle TABEL, ikke forårets egne kampe', () => {
    const g = FORAAR_SPIL(tabel(HOLD20, 20)); // midt i foråret: 20 spillet
    const nu = puljeLigeNu(KF, g, EGNE);
    expect([...nu.top]).toEqual(['Hold A', 'Hold B', 'Hold C', 'Hold D']);
    expect([...nu.bund]).toEqual(['Hold R', 'Hold S', 'Hold T']);
    // Egne kampe ville have sagt Hold T og Hold S i toppen.
    expect(nu.top.has('Hold T')).toBe(false);
    expect(nu.bund.has('Hold T')).toBe(true);
    // Uden tabel: intet at vise (ikke et tilbagefald til egne kampe).
    expect(puljeLigeNu(KF, FORAAR_SPIL(undefined), EGNE)).toBeNull();
  });

  it('Juletabellen: «lige nu» er stadig tabellen af spillets egne kampe', () => {
    const jul = GAMES.find((g) => g.id === 'pl2627-efteraar');
    const nu = puljeLigeNu(puljeKonfig(jul), { ...jul, standings: tabel(HOLD20) }, [
      ...EGNE,
      { id: 'r1', home: 'Hold C', away: 'Hold D', homeGoals: 1, awayGoals: 0 },
      { id: 'r2', home: 'Hold E', away: 'Hold F', homeGoals: 1, awayGoals: 0 },
      { id: 'r3', home: 'Hold G', away: 'Hold H', homeGoals: 1, awayGoals: 0 },
    ]);
    expect(nu.top.has('Hold T')).toBe(true);
    expect(nu.top.has('Hold A')).toBe(false);
  });
});

describe('officielTabelFejl — alarmen for et halvsæson-spil', () => {
  const SIDSTE = Date.UTC(2027, 4, 23, 15);
  const alleSpillet = EGNE; // begge har facit; sidste kickoff SIDSTE

  it('alle kampe har facit, men tabellen er ikke komplet EFTER fristen → fejl', () => {
    const st = tabel(HOLD20, 37);
    const fejl = officielTabelFejl(KF, FORAAR_SPIL(st), alleSpillet, SIDSTE + OFFICIEL_TABEL_FRIST_MS + 1);
    expect(fejl).toBe('alle 2 kampe har facit, men den officielle tabel er ikke komplet (20 af 20 hold har ikke spillet 38 kampe)');
  });

  it('INDEN fristen: ingen fejl (kilden er bare forsinket) — grænsen er fristen', () => {
    const g = FORAAR_SPIL(tabel(HOLD20, 37));
    expect(officielTabelFejl(KF, g, alleSpillet, SIDSTE + OFFICIEL_TABEL_FRIST_MS - 1)).toBeNull();
    expect(officielTabelFejl(KF, g, alleSpillet, SIDSTE + OFFICIEL_TABEL_FRIST_MS)).not.toBeNull();
    expect(OFFICIEL_TABEL_FRIST_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('en kamp uden facit: sæsonen er ikke slut → ingen fejl, uanset tid', () => {
    const g = FORAAR_SPIL(tabel(HOLD20, 37));
    expect(officielTabelFejl(KF, g, [...EGNE, { id: 'x', home: 'Hold A', away: 'Hold B', kickoff: SIDSTE }], SIDSTE * 2)).toBeNull();
  });

  it('tabellen mangler helt: fejlen siger det', () => {
    expect(officielTabelFejl(KF, FORAAR_SPIL(undefined), alleSpillet, SIDSTE + OFFICIEL_TABEL_FRIST_MS + 1))
      .toBe('alle 2 kampe har facit, men den officielle tabel er ikke komplet (tabellen mangler)');
  });

  it('komplet tabel med et fremmed navn → fejl MED DET SAMME, med navnet', () => {
    const st = tabel(HOLD20);
    st[5] = { ...st[5], teamName: 'Spurs' };
    expect(officielTabelFejl(KF, FORAAR_SPIL(st), [], 0)).toMatch(/^den officielle tabel er komplet, men Spurs står ikke i spillets holdliste/);
  });

  it('komplet tabel med en dublet → fejl', () => {
    expect(officielTabelFejl(KF, FORAAR_SPIL(tabel([...HOLD20.slice(0, 19), 'Hold A'])), [], 0))
      .toMatch(/ikke spillets 20 hold hver én gang/);
  });

  it('facit findes, eller spillet er ikke et halvsæson-spil → null', () => {
    expect(officielTabelFejl(KF, FORAAR_SPIL(tabel(HOLD20)), alleSpillet, SIDSTE * 2)).toBeNull();
    const sl = GAMES.find((g) => g.id === 'superliga2627');
    expect(officielTabelFejl(puljeKonfig(sl), { ...sl, standings: [] }, alleSpillet, SIDSTE * 2)).toBeNull();
  });
});

describe('puljeSeedFejl — officielKampe og puljeLockRound', () => {
  it('alle spil i scripts/games.mjs består (med deres seed-interval)', async () => {
    const { SEED_FILER } = await import('../../scripts/seed-filer.mjs');
    for (const g of GAMES) expect(puljeSeedFejl(g, { runder: SEED_FILER[g.id]?.runder }), g.id).toEqual([]);
  });

  it('officielKampe: positivt heltal og KUN med officiel facit', () => {
    expect(puljeSeedFejl({ ...FORAAR, pulje: { ...FORAAR.pulje, officielKampe: 0 } }))
      .toContain('officielKampe skal være et positivt heltal, ikke 0');
    expect(puljeSeedFejl({ ...FORAAR, pulje: { ...FORAAR.pulje, officielKampe: '38' } }))
      .toContain('officielKampe skal være et positivt heltal, ikke "38"');
    expect(puljeSeedFejl({ ...FORAAR, pulje: { ...FORAAR.pulje, facitKilde: 'egneKampe' } }))
      .toContain("officielKampe kræver facitKilde 'officiel' (står: 'egneKampe')");
  });

  it('puljeLockRound må ikke ligge efter maksStartRunde', () => {
    expect(puljeSeedFejl({ ...FORAAR, puljeLockRound: 21 }))
      .toContain('puljeLockRound 21 ligger efter maksStartRunde 20 — en liga kunne tippe puljen uden at få den talt med');
    expect(puljeSeedFejl({ ...FORAAR, puljeLockRound: 20 })).toEqual([]);
  });

  it('puljeLockRound skal være en af spillets egne runder (seed-intervallet)', () => {
    expect(puljeSeedFejl({ ...FORAAR, puljeLockRound: 18 }, { runder: '19-38' }))
      .toContain('puljeLockRound 18 ligger uden for spillets runder (19-38)');
    expect(puljeSeedFejl({ ...FORAAR, puljeLockRound: 19 }, { runder: '19-38' })).toEqual([]);
    // Øvre grænse — maksStartRunde løftet, så KUN interval-reglen kan slå til.
    const langt = { ...FORAAR, pulje: { ...FORAAR.pulje, maksStartRunde: 40 } };
    expect(puljeSeedFejl({ ...langt, puljeLockRound: 39 }, { runder: '19-38' }))
      .toEqual(['puljeLockRound 39 ligger uden for spillets runder (19-38)']);
    expect(puljeSeedFejl({ ...langt, puljeLockRound: 38 }, { runder: '19-38' })).toEqual([]);
    // Uden interval: ingen interval-vagt (Superligaen).
    expect(puljeSeedFejl({ ...FORAAR, puljeLockRound: 18 })).toEqual([]);
  });
});
