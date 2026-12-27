// ---------------------------------------------------------------------------
// SPEJLINGEN AF PULJE-FACIT.
//
// Serveren afregner puljen (settlePuljeBets), og fladen viser facit-kortet
// (PuljeTip). Spørger de hver sit, kan fladen vise et facit, serveren aldrig
// har afregnet — eller serveren afregne, mens fladen siger "intet er afgjort".
//
// To vagter: (1) KILDEN er den samme byte for byte (bortset fra hovedet,
// import/require og eksporten), og (2) ADFÆRDEN er den samme på en matrix af
// spil × kamplister — også spil uden kalender og liga-puljerne.
// Selve reglerne er testet i src/lib/puljeFacit.test.js.
// ---------------------------------------------------------------------------
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { TEST_FASER, HAANDBOLD_SPIL, kl18 } from '../src/test/faseKalender.js';

const require = createRequire(import.meta.url);
const server = require('./puljeFacit');
const { puljeKonfig } = require('./superligaScoring');
const her = dirname(fileURLToPath(import.meta.url));

/** Kroppen uden hovedkommentar, import/require og module.exports. */
function krop(fil) {
  const linjer = readFileSync(resolve(her, fil), 'utf8').split('\n');
  const start = linjer.findIndex((l) => l.startsWith('// ÉT PRÆDIKAT'));
  const slut = linjer.findIndex((l) => l.startsWith('module.exports'));
  return linjer.slice(start, slut === -1 ? undefined : slut)
    .filter((l) => !/^import |^const \{ .* \} = require\(/.test(l))
    .map((l) => l.replace(/^export (function|const) /, '$1 '))
    .join('\n').trimEnd();
}

const RUNDE_PULJE = { poolSize: 4, facitKilde: 'runde', facitFase: 'Semifinaler' };
const HVM = { ...HAANDBOLD_SPIL, pulje: RUNDE_PULJE };

/** n kampe i en runde, med hold og evt. mål. */
function kampe(runde, par, maal = false) {
  return par.map(([h, a], i) => ({
    id: `r${runde}-${i}`, round: runde, home: h, away: a, kickoff: kl18('2027-01-29'),
    ...(maal ? { homeGoals: 30, awayGoals: 28 } : {}),
  }));
}
const KVART = kampe(14, [['DK', 'NO'], ['FR', 'ES']], true).concat(kampe(15, [['SE', 'DE'], ['HR', 'IS']], true));
const SEMI = kampe(16, [['DK', 'FR'], ['SE', 'HR']]);

describe('puljeFacit: server-spejlet er src', () => {
  it('kilden er den samme (bortset fra hovedet og eksporten)', () => {
    expect(krop('./puljeFacit.js')).toBe(krop('../src/lib/puljeFacit.js'));
    // Ikke tom: en kilde, krop ikke kunne finde, ville gøre testen grøn.
    expect(krop('./puljeFacit.js').length).toBeGreaterThan(3000);
  });

  it('eksporterer de samme funktioner', async () => {
    const src = await import('../src/lib/puljeFacit.js');
    expect(Object.keys(server).sort()).toEqual(Object.keys(src).sort());
    expect(Object.keys(server).length).toBeGreaterThanOrEqual(9);
  });

  const SPIL = [
    ['SL', { id: 'superliga2627', pulje: { poolSize: 6 } }],
    ['PL', { id: 'pl', pulje: { poolSize: 4, nedSize: 3, facitKilde: 'egneKampe', tabelDeling: false } }],
    ['intet', null],
    ['håndbold uden pulje', HAANDBOLD_SPIL],
    ['håndbold med runde-pulje', HVM],
    ['runde-pulje uden kalender', { pulje: RUNDE_PULJE }],
    ['ukendt fase', { ...HVM, pulje: { ...RUNDE_PULJE, facitFase: 'Ottendedele' } }],
    ['fase uden antalKampe', { ...HVM, faser: TEST_FASER.map((f) => (f.navn === 'Semifinaler' ? { ...f, antalKampe: undefined } : f)) }],
    ['forkert poolSize', { ...HVM, pulje: { ...RUNDE_PULJE, poolSize: 6 } }],
    ['med bund', { ...HVM, pulje: { ...RUNDE_PULJE, nedSize: 2 } }],
  ];
  // Før, på og efter semifinalernes startdag — og uden ur.
  // 23.30Z fredag = 00.30 dansk tid lørdag: døgnskiftet, hvor UTC og dansk dato er uenige.
  const UR = [Date.parse('2027-01-28T12:00:00Z'), Date.parse('2027-01-29T22:00:00Z'), Date.parse('2027-01-29T23:30:00Z'),
    Date.parse('2027-01-30T12:00:00Z'), undefined];
  const LISTER = [
    ['ingen', []],
    ['kvart spillet', KVART],
    ['kvart + semi', KVART.concat(SEMI)],
    ['halv semi', KVART.concat(SEMI.slice(0, 1))],
    ['semi uden udehold', KVART.concat([{ ...SEMI[0] }, { ...SEMI[1], away: '' }])],
    ['semi med samme hold to gange', KVART.concat([SEMI[0], { ...SEMI[1], home: 'DK' }])],
  ];

  for (const [spilNavn, spil] of SPIL) {
    it(`adfærden er den samme: ${spilNavn}`, async () => {
      const src = await import('../src/lib/puljeFacit.js');
      const srcKonfig = (await import('../src/lib/superligaScoring.js')).puljeKonfig;
      expect(server.puljeKonfigFejl(spil)).toEqual(src.puljeKonfigFejl(spil));
      expect(server.puljeSeedFejl(spil)).toEqual(src.puljeSeedFejl(spil));
      expect(server.rundePuljeTekster(spil, puljeKonfig(spil))).toEqual(src.rundePuljeTekster(spil, srcKonfig(spil)));
      expect(server.rundePuljeDato(spil, puljeKonfig(spil))).toEqual(src.rundePuljeDato(spil, srcKonfig(spil)));
      for (const t of UR) {
        expect(server.rundePuljeTekster(spil, puljeKonfig(spil), t)).toEqual(src.rundePuljeTekster(spil, srcKonfig(spil), t));
      }
      for (const [listeNavn, liste] of LISTER) {
        const hvor = `${spilNavn} · ${listeNavn}`;
        expect(server.puljeKanAfregnes(puljeKonfig(spil), spil, liste), hvor)
          .toBe(src.puljeKanAfregnes(srcKonfig(spil), spil, liste));
        expect(server.rundeFacit(puljeKonfig(spil), spil, liste), hvor)
          .toEqual(src.rundeFacit(srcKonfig(spil), spil, liste));
        expect(server.faseHold(spil, liste, 'Semifinaler'), hvor).toEqual(src.faseHold(spil, liste, 'Semifinaler'));
        expect(server.alleKampeSpillet(liste), hvor).toBe(src.alleKampeSpillet(liste));
        // «Stadig med»-pulsen (P1): samme hold, samme fase, samme fejl.
        expect(server.stadigMed(spil, liste), hvor).toEqual(src.stadigMed(spil, liste));
        for (const tilRunde of [undefined, 13, 15, 16]) {
          expect(server.stadigMed(spil, liste, { tilRunde }), `${hvor} · ${tilRunde}`).toEqual(src.stadigMed(spil, liste, { tilRunde }));
        }
        const puls = server.stadigMed(spil, liste);
        expect(server.pulsFor(['DK', 'NO', 'SE', 'IS'], puls), hvor).toEqual(src.pulsFor(['DK', 'NO', 'SE', 'IS'], src.stadigMed(spil, liste)));
        for (const t of UR) {
          expect(server.puljeFaseFejl(spil, liste, t), `${hvor} · ${t}`).toEqual(src.puljeFaseFejl(spil, liste, t));
        }
      }
    });
  }

  // Matrixen ovenfor er kun en vagt, hvis den rammer BEGGE svar. Ellers
  // kunne begge ender sige false overalt og være "enige".
  it('pulsen i matrixen rammer både en fase og ingen — og null for liga-puljerne', () => {
    const medHold = { ...HVM, teams: ['DK', 'NO', 'FR', 'ES', 'SE', 'DE', 'HR', 'IS'].map((name) => ({ name })) };
    // TEST_FASER: dag 1-13 uden kampe; kvartfinalerne hele → 8 hold.
    expect(server.stadigMed(medHold, KVART).fase).toEqual({ navn: 'Kvartfinaler', bestemt: 'Kvartfinalerne', fra: 14 });
    expect(server.stadigMed(medHold, KVART.concat(SEMI)).hold).toEqual(new Set(['DK', 'FR', 'SE', 'HR']));
    expect(server.stadigMed(HVM, []).fase).toBeNull();
    expect(server.stadigMed({ id: 'superliga2627', pulje: { poolSize: 6 } }, KVART)).toBeNull();
  });

  it('matrixen rammer både et afgjort og et uafgjort udfald', () => {
    expect(server.puljeKanAfregnes(puljeKonfig(HVM), HVM, KVART.concat(SEMI))).toBe(true);
    expect(server.rundeFacit(puljeKonfig(HVM), HVM, KVART.concat(SEMI))).toEqual(['DK', 'FR', 'SE', 'HR']);
    expect(server.puljeKanAfregnes(puljeKonfig(HVM), HVM, KVART)).toBe(false);
    // …og fase-fejlen rammer både en fejl og intet.
    expect(server.puljeFaseFejl(HVM, KVART, UR[3])).toMatch(/kun 0 af 2 kampe/);
    expect(server.puljeFaseFejl(HVM, KVART, UR[0])).toBeNull();
  });

  // Spejltesten ovenfor kan ikke se en SYMMETRISK fejl (begge ender ens
  // forkerte). Derfor står serverens egne svar her for de kanter, TM fandt
  // ubundne: døgnskiftet i dansk tid og en konfigurationsfejl med fasen lagt ind.
  it('serveren: 00.30 dansk tid er dagen efter — 23.30 dansk tid er ikke', () => {
    expect(server.puljeFaseFejl(HVM, KVART, Date.parse('2027-01-29T22:30:00Z'))).toBeNull();
    expect(server.puljeFaseFejl(HVM, KVART, Date.parse('2027-01-29T23:30:00Z')))
      .toBe('«Semifinaler» skulle være begyndt fredag 29. januar, men kun 0 af 2 kampe er lagt ind');
  });

  it('serveren: en konfigurationsfejl afgør intet, selv med fasen lagt ind', () => {
    for (const pulje of [{ ...RUNDE_PULJE, poolSize: 6 }, { ...RUNDE_PULJE, nedSize: 2 }]) {
      const g = { ...HVM, pulje };
      expect(server.puljeKanAfregnes(puljeKonfig(g), g, KVART.concat(SEMI)), JSON.stringify(pulje)).toBe(false);
    }
  });

  it('serveren: seed-vagten kræver en eksplicit puljegrænse på en runde-pulje — kun dér', () => {
    expect(server.puljeSeedFejl({ ...HVM, pulje: { ...RUNDE_PULJE, maksStartRunde: 1 } })).toEqual([]);
    expect(server.puljeSeedFejl(HVM)).toEqual(['maksStartRunde skal sættes eksplicit på en runde-pulje (ejerens valg — håndbold-VM: 1)']);
    expect(server.puljeSeedFejl({ ...HVM, pulje: { ...RUNDE_PULJE, maksStartRunde: 1.5 } })).toHaveLength(1);
    expect(server.puljeSeedFejl({ ...HVM, pulje: { ...RUNDE_PULJE, maksStartRunde: 0 } })).toHaveLength(1);
    expect(server.puljeSeedFejl({ pulje: { poolSize: 6 } })).toEqual([]);
  });
});

// HALVSÆSON-FACIT (PL-foråret): de nye funktioner er enige i BEGGE ender —
// over en matrix, der rammer både facit, intet facit og en fejl.
describe('puljeFacit: halvsæson-facit er det samme i begge ender', async () => {
  const src = await import('../src/lib/puljeFacit.js');
  const srcKonfig = (await import('../src/lib/superligaScoring.js')).puljeKonfig;
  const { GAMES } = await import('../scripts/games.mjs');
  const navne = Array.from({ length: 20 }, (_, i) => `H${i + 1}`);
  const tabel = (ns, played) => ns.map((teamName, i) => ({ rank: i + 1, teamName, played }));
  const base = GAMES.find((g) => g.id === 'pl2627-foraar');
  const sl = GAMES.find((g) => g.id === 'superliga2627');
  const jul = GAMES.find((g) => g.id === 'pl2627-efteraar');
  const teams = navne.map((name) => ({ name }));
  const SPIL = [
    ['forår komplet', { ...base, teams, standings: tabel(navne, 38) }],
    ['forår 37', { ...base, teams, standings: tabel(navne, 37) }],
    ['forår fremmed navn', { ...base, teams, standings: tabel([...navne.slice(0, 19), 'X'], 38) }],
    ['forår dublet', { ...base, teams, standings: tabel([...navne.slice(0, 19), 'H1'], 38) }],
    ['forår uden tabel', { ...base, teams }],
    ['SL', { ...sl, teams: teams.slice(0, 12), standings: tabel(navne.slice(0, 12), 1) }],
    ['Juletabellen', { ...jul, teams, standings: tabel(navne, 18) }],
  ];
  const K = [{ id: 'a', home: 'H1', away: 'H2', homeGoals: 1, awayGoals: 0, kickoff: Date.UTC(2027, 4, 23) }];
  const UR = [Date.UTC(2027, 4, 23, 12), Date.UTC(2027, 4, 26)];
  for (const [navn, spil] of SPIL) {
    it(navn, () => {
      const ks = puljeKonfig(spil);
      const kc = srcKonfig(spil);
      expect(ks).toEqual(kc);
      expect(server.officielHalvsaeson(ks)).toBe(src.officielHalvsaeson(kc));
      expect(server.puljeAfgoeresUdenResultat(ks)).toBe(src.puljeAfgoeresUdenResultat(kc));
      for (const liste of [[], K, Array(6).fill(K[0])]) {
        expect(server.officielFacit(ks, spil, liste)).toEqual(src.officielFacit(kc, spil, liste));
        expect(server.puljeLigeNu(ks, spil, liste)).toEqual(src.puljeLigeNu(kc, spil, liste));
        expect(server.puljeKanAfregnes(ks, spil, liste)).toBe(src.puljeKanAfregnes(kc, spil, liste));
        for (const t of UR) expect(server.officielTabelFejl(ks, spil, liste, t)).toBe(src.officielTabelFejl(kc, spil, liste, t));
      }
      for (const runder of [undefined, '19-38', '1-18']) {
        expect(server.puljeSeedFejl(spil, { runder })).toEqual(src.puljeSeedFejl(spil, { runder }));
      }
    });
  }
  it('matrixen rammer facit, intet facit og en fejl', () => {
    expect(server.officielFacit(puljeKonfig(SPIL[0][1]), SPIL[0][1], K)).not.toBeNull();
    expect(server.officielFacit(puljeKonfig(SPIL[1][1]), SPIL[1][1], K)).toBeNull();
    expect(server.officielTabelFejl(puljeKonfig(SPIL[1][1]), SPIL[1][1], K, UR[1])).toMatch(/ikke komplet/);
    expect(server.officielTabelFejl(puljeKonfig(SPIL[2][1]), SPIL[2][1], K, UR[0])).toMatch(/X står ikke/);
    expect(server.OFFICIEL_TABEL_FRIST_MS).toBe(src.OFFICIEL_TABEL_FRIST_MS);
  });
});
