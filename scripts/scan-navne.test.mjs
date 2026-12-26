// Beviset for den rene scanNavne (scripts/lib/scanNavne.mjs): ét fixture pr.
// kategori, og for hver kategori også det, der IKKE må stå.
//
// Filen hedder .test.mjs, ikke .test.js: rodens vitest-konfiguration
// (vite.config.js, test.include) samler kun scripts/**/*.{test,spec}.mjs op.
// En .test.js her ville aldrig blive kørt — heller ikke i CI.
import { describe, it, expect } from 'vitest';
import { resolve } from 'path';
import {
  scanNavne, exitKode, formaterRapport, faellesNavnGrunde, reserveretPrOrd, kunDelstreng,
  udvidetNoegle, udenForHvidliste, fremmedeTegn, somMs, q, FAELLES_NAVN_MAKS, SKELT_FAELLES,
} from './lib/scanNavne.mjs';
import * as spilNavn from '../src/lib/spilNavn.js';

const { navneNoegle, spilVisning } = spilNavn;

const u = (uid, displayName, status = 'approved', ekstra = {}) => ({ uid, displayName, status, ...ekstra });
const p = (uid, ekstra = {}) => ({ uid, ...ekstra });
const tom = (users = [], spil = []) => scanNavne({ users, spil });
const DEC1 = Date.UTC(2026, 11, 1);
const NOV15 = Date.UTC(2026, 10, 15);

describe('(a) optælling', () => {
  it('users pr. status, spil, players pr. spil og læsning pr. global scan — en slettet spillers kaldenavn tæller ikke', () => {
    const r = tom(
      [u('u1', 'Anna'), u('u2', 'Bo', 'pending'), u('u3', 'Carl', 'rejected'), u('u4', 'Dorte')],
      [
        { id: 'g1', navn: 'PL', players: [p('u1', { kaldenavn: 'Tipkongen' }), p('u2'), p('u4', { slettet: true, kaldenavn: 'Slettet' })] },
        { id: 'g2', players: [p('u1')] },
      ],
    );
    expect(r.a).toEqual({
      users: 4,
      usersPrStatus: { approved: 2, pending: 1, rejected: 1 },
      spil: 2,
      playersIalt: 4,
      playersPrSpil: [
        { spil: 'g1', navn: 'PL', players: 3, ikkeSlettede: 2, medKaldenavn: 1 },
        { spil: 'g2', navn: null, players: 1, ikkeSlettede: 1, medKaldenavn: 0 },
      ],
      laesningPrGlobalScan: 8,
    });
  });
});

describe('(b) fælles navne, der fejler den kommende validering (S2)', () => {
  it('«Bo Thomsen» fejler IKKE den kommende validering: den står under «frigives af S2», uden for (b)', () => {
    expect(faellesNavnGrunde('Bo Thomsen')).toEqual([]);
    expect(kunDelstreng('Bo Thomsen')).toBe(true);
    const r = tom([u('u1', 'Bo Thomsen'), u('u2', 'Anna')]);
    expect(r.b).toEqual([]);
    expect(r.bFrigives).toEqual([{ uid: 'u1', displayName: 'Bo Thomsen', status: 'approved' }]);
    const t = formaterRapport(r, 'demo');
    expect(t).toContain('(b) fælles navne, der fejler den kommende validering (S2, pr. ord): 0');
    expect(t).toContain('    frigives af S2 (kun dagens delstrengs-regel for spil-navne ville afvise dem; tælles ikke med): 1');
    expect(exitKode(r)).toBe(0);
  });

  it('et navn, pr.-ord-reglen afviser, står i (b) med grunden «reserveret» og IKKE under «frigives»', () => {
    expect(kunDelstreng('Søren Botten')).toBe(false);
    const r = tom([u('u1', 'Søren Botten')]);
    expect(r.b).toEqual([{ uid: 'u1', displayName: 'Søren Botten', status: 'approved', grunde: ['reserveret'], fremmede: [] }]);
    expect(r.bFrigives).toEqual([]);
  });

  it('pr.-ord-reglen: et ord bot/botten, eller både runde… og bot… — og ikke «Bo T.» eller «Abbott»', () => {
    for (const n of ['Bot', 'Runde-Botten', 'Runde Bot', 'RundeBotten2', 'Søren Botten', 'B0t Ole', 'Spiller', 'Admin']) {
      expect(reserveretPrOrd(n), n).toBe(true);
    }
    for (const n of ['Bo Thomsen', 'Bo T.', 'Abbott', 'Rundetårn', 'Botilda', 'Bo Tvede']) {
      expect(reserveretPrOrd(n), n).toBe(false);
    }
  });

  it('længde (2-40), hvidliste, bogstav, nøgle og «(» er hver sin grund', () => {
    expect(faellesNavnGrunde('A')).toEqual(['laengde', 'noegle']);
    expect(faellesNavnGrunde('a'.repeat(FAELLES_NAVN_MAKS))).toEqual([]);
    expect(faellesNavnGrunde('a'.repeat(FAELLES_NAVN_MAKS + 1))).toEqual(['laengde']);
    expect(faellesNavnGrunde('Søren Østergaard Andersen-Kjær')).toEqual([]); // 30 tegn: for langt som kaldenavn, gyldigt som fælles navn
    expect(faellesNavnGrunde('Анна')).toEqual(['hvidliste']);
    expect(faellesNavnGrunde('12')).toEqual(['bogstav']);
    expect(faellesNavnGrunde('Anna (admin)')).toEqual(['hvidliste', 'parentes']);
    expect(faellesNavnGrunde('Anna （x）')).toContain('parentes'); // fuldbredde-parentes efter NFKC
    expect(faellesNavnGrunde('Spiller')).toEqual(['reserveret']);
  });

  it('hvidlisten ses tegn for tegn — også efter tegn 24, og også et løst kombinerende tegn', () => {
    expect(faellesNavnGrunde(`${'a'.repeat(30)}Ж`)).toEqual(['hvidliste']);
    expect(udenForHvidliste('Søren')).toBe(false);
    expect(udenForHvidliste('So\u0338ren')).toBe(true);
    // q + U+0307 har ingen sammensat form og står løst. Med «xx» foran (uden bindestregen) blev det til «ẋ» og slap igennem.
    expect(udenForHvidliste('Sq\u0307ren')).toBe(true);
    expect(udenForHvidliste(`${'a'.repeat(19)}q\u0307`)).toBe(true);
  });

  it('de fremmede tegn står som U+XXXX, så ens-udseende navne kan skelnes', () => {
    expect(fremmedeTegn('S\u00F8r\u0435n')).toEqual(['U+0435']);
    expect(fremmedeTegn('Анна')).toEqual(['U+0410', 'U+043D', 'U+0430']);
    expect(fremmedeTegn('Søren Ågård-Ö')).toEqual([]);
    const r = tom([u('u1', 'Анна')]);
    expect(r.b[0].fremmede).toEqual(['U+0410', 'U+043D', 'U+0430']);
    // Tre forskellige fremmede tegn: uden navne vises kun antallet — ellers
    // kunne «Анна» læses tegn for tegn i den offentlige log.
    expect(formaterRapport(r, 'demo')).toContain('    u1  status=approved  → hvidliste  fremmede tegn: 3 forskellige');
    expect(formaterRapport(r, 'demo').join('\n')).not.toContain('U+0410');
    expect(formaterRapport(r, 'demo', { medNavne: true }).join('\n')).toContain('fremmede tegn: U+0410 U+043D U+0430');
    expect(formaterRapport(r, 'demo')).toContain("    Se også rækker med «hvidliste» efter med øjet: folden i (b') kender ikke alle skrifter.");
  });

  it('gyldige navne står ikke i (b)', () => {
    expect(tom([u('u1', 'Anna'), u('u2', 'Søren J.')]).b).toEqual([]);
  });
});

describe("(b') homoglyf-mistanke — kun med den udvidede fold", () => {
  it('kyrillisk «Sørеn» (е = U+0435) ligner «Søren»: mulig forfalskning, exit 2', () => {
    const falsk = 'S\u00F8r\u0435n';
    // Dagens nøgle ser dem som to navne — det er hullet.
    expect(navneNoegle(falsk)).not.toBe(navneNoegle('Søren'));
    expect(udvidetNoegle(falsk)).toBe(navneNoegle('Søren'));
    const r = tom([u('u1', 'Søren'), u('u2', falsk)]);
    expect(r.bMaerke).toEqual([{ uid: 'u2', displayName: falsk, status: 'approved', fremmede: ['U+0435'], ligner: [{ uid: 'u1', navn: 'Søren', hvor: 'fælles navn' }] }]);
    expect(r.b.map((x) => x.uid)).toEqual(['u2']);
    expect(r.d.grupper).toEqual([]); // dagens nøgle ser ingen dublet
    expect(exitKode(r)).toBe(2);
  });

  it('o + kombinerende skråstreg ligner ø, og et homoglyf-fælles navn ligner et kaldenavn i et fælles spil', () => {
    const r = tom(
      [u('u1', 'Anna'), u('u2', 'Tipk\u043Engen'), u('u3', 'So\u0338ren'), u('u4', 'Søren')],
      [{ id: 'g1', players: [p('u1', { kaldenavn: 'Tipkongen' }), p('u2')] }],
    );
    expect(r.bMaerke).toEqual([
      { uid: 'u2', displayName: 'Tipk\u043Engen', status: 'approved', fremmede: ['U+043E'], ligner: [{ uid: 'u1', navn: 'Tipkongen', hvor: 'kaldenavn i g1' }] },
      { uid: 'u3', displayName: 'So\u0338ren', status: 'approved', fremmede: ['U+0338'], ligner: [{ uid: 'u4', navn: 'Søren', hvor: 'fælles navn' }] },
    ]);
  });

  it('S1 = globalt: et kaldenavn i et spil, forfalskeren IKKE er med i, tæller også', () => {
    const r = tom(
      [u('u2', 'Tipk\u043Engen'), u('u3', 'Bo')],
      [{ id: 'g1', players: [p('u3', { kaldenavn: 'Tipkongen' })] }],
    );
    expect(r.bMaerke).toEqual([
      { uid: 'u2', displayName: 'Tipk\u043Engen', status: 'approved', fremmede: ['U+043E'], ligner: [{ uid: 'u3', navn: 'Tipkongen', hvor: 'kaldenavn i g1' }] },
    ]);
    expect(r.f).toEqual([]); // nøglerne er forskellige i dag — kun (b') ser det
    expect(exitKode(r)).toBe(2);
  });

  it('ingen mistanke: fremmede tegn, der ikke ligner nogen; ens EGET kaldenavn; en slettet spillers kaldenavn; et ugyldigt kaldenavn', () => {
    const r = tom(
      [u('u1', 'Анна'), u('u2', 'Tipk\u043Engen'), u('u3', 'Ole Kn\u0435gt'), u('u4', 'Bo'), u('u5', 'Cai'), u('u6', 'Spill\u0435r')],
      [{ id: 'g1', players: [
        p('u2', { kaldenavn: 'Tipkongen' }), // u2's eget kaldenavn
        p('u4', { kaldenavn: 'Ole Knegt', slettet: true }),
        p('u5', { kaldenavn: 'Spiller' }), // reserveret → ugyldigt → vises ikke → intet at efterligne
      ] }],
    );
    // Kontrol: de tre ville give samme udvidede nøgle, hvis vagterne manglede.
    expect(udvidetNoegle('Tipk\u043Engen')).toBe(udvidetNoegle('Tipkongen'));
    expect(udvidetNoegle('Ole Kn\u0435gt')).toBe(udvidetNoegle('Ole Knegt'));
    expect(udvidetNoegle('Spill\u0435r')).toBe(udvidetNoegle('Spiller'));
    expect(r.bMaerke).toEqual([]);
  });

  it('tabellen dækker hver blok: kyrillisk/græsk små og store, græsk med accent, armensk, små kapitæler, ı, skråstreg, NFKC og Hangul-fyld', () => {
    const tilfaelde = [
      ['S\u00F8r\u0435n', 'Søren'], // kyrillisk lille е
      ['\u0405\u00F8ren', 'Søren'], // kyrillisk stor Ѕ (via det lille bogstav)
      ['Tipk\u03BFngen', 'Tipkongen'], // græsk lille ο
      ['\u039Fle', 'Ole'], // græsk stor Ο (via det lille bogstav)
      ['Ole \u0397ansen', 'Ole Hansen'], // græsk stor Η → h (ikke som det lille η)
      ['S\u00F8r\u03ADn', 'Søren'], // græsk έ — fanges kun, fordi accenten skilles fra før tabellen (NFD)
      ['Tipk\u0585ngen', 'Tipkongen'], // armensk օ
      ['\u1D00nna', 'Anna'], // lille kapitæl ᴀ
      ['M\u0131a', 'Mia'], // prikløst ı
      ['So\u0338ren', 'Søren'], // o + kombinerende skråstreg
      ['O\u0338ster', 'Øster'], // O + kombinerende skråstreg
      ['Tipk\u{1D6D0}ngen', 'Tipkongen'], // matematisk ο — kræver NFKC FØR tabellen
      ['S\u00F8ren\u3164', 'Søren'], // Hangul-fyld (et usynligt «bogstav»)
    ];
    for (const [falsk, aegte] of tilfaelde) {
      expect(navneNoegle(falsk), falsk).not.toBe(navneNoegle(aegte));
      expect(udvidetNoegle(falsk), falsk).toBe(navneNoegle(aegte));
    }
  });

  it('den udvidede fold rører ikke navneNoegle', () => {
    expect(navneNoegle('S\u00F8r\u0435n')).toBe('sør\u0435n');
  });
});

describe('(c) users uden fælles navn, pr. status', () => {
  it('manglende, tomt og ikke-streng navn tælles; et navn tælles ikke', () => {
    const r = tom([u('u1', undefined, 'pending'), u('u2', '   ', 'approved'), u('u3', { a: 1 }, 'pending'), u('u4', 'Anna')]);
    expect(r.c).toEqual({ pending: ['u1', 'u3'], approved: ['u2'] });
  });
});

describe('(d) samme navnenøgle — afviste for sig', () => {
  it('to aktive med samme nøgle er en gruppe med «bruger siden» og spil, og giver exit 2', () => {
    const r = tom(
      [u('u1', 'Søren', 'approved', { createdAt: NOV15 }), u('u2', 'SØREN', 'pending', { createdAt: DEC1 }), u('u3', 'Anna')],
      [{ id: 'g1', players: [p('u1')] }, { id: 'g2', players: [p('u1'), p('u2', { slettet: true })] }],
    );
    expect(r.d.grupper).toEqual([{ noegle: 'søren', users: [
      { uid: 'u1', displayName: 'Søren', status: 'approved', brugerSiden: '2026-11-15T00:00:00.000Z', spil: ['g1', 'g2'] },
      { uid: 'u2', displayName: 'SØREN', status: 'pending', brugerSiden: '2026-12-01T00:00:00.000Z', spil: [] },
    ] }]);
    expect(r.d.medAfviste).toEqual([]);
    expect(exitKode(r)).toBe(2);
  });

  it('et afvist par står under medAfviste, ikke under grupper, og giver ikke exit 2', () => {
    const r = tom([u('u1', 'Tipkongen'), u('u2', 'Tlpkongen', 'rejected')]);
    expect(r.d.grupper).toEqual([]);
    expect(r.d.medAfviste).toEqual([{ noegle: 'tlpkongen', users: [
      { uid: 'u1', displayName: 'Tipkongen', status: 'approved', brugerSiden: null, spil: [] },
      { uid: 'u2', displayName: 'Tlpkongen', status: 'rejected', brugerSiden: null, spil: [] },
    ] }]);
    expect(exitKode(r)).toBe(0);
  });

  it('to aktive og en afvist: gruppen står med de to aktive, og hele trioen under medAfviste', () => {
    const r = tom([u('u1', 'Bo'), u('u2', 'bo'), u('u3', 'BO', 'rejected')]);
    expect(r.d.grupper[0].users.map((x) => x.uid)).toEqual(['u1', 'u2']);
    expect(r.d.medAfviste[0].users.map((x) => x.uid)).toEqual(['u1', 'u2', 'u3']);
  });
});

describe('(e) kaldenavn = en anden spillers fælles navn i samme spil', () => {
  it('visningen (symmetrisk C), plus kaldenavnSatAt, ligaer og forladt — ingen række står ren', () => {
    const r = tom(
      [u('soeren', 'Søren J.'), u('mallory', 'Tipkongen')],
      [{
        id: 'g1', navn: 'PL', ligaer: [{ id: 'L1', navn: 'Pip' }],
        players: [p('soeren', { kaldenavn: 'Tipkongen', kaldenavnSatAt: NOV15, leagueIds: ['L1', 'L9'] }), p('mallory')],
      }],
    );
    // Efter PR-B er visningen den symmetriske (skelnDubletter fra spilNavn.js):
    // felterne «i dag»/«efter C» er slået sammen til én «visning».
    expect(r.e).toEqual([{
      spil: 'g1',
      spilNavn: 'PL',
      kaldenavn: {
        uid: 'soeren', navn: 'Tipkongen', visning: 'Tipkongen (Søren J.)',
        kaldenavnSatAt: '2026-11-15T00:00:00.000Z', ligaer: [{ id: 'L1', navn: 'Pip' }, { id: 'L9', navn: null }], forladt: false,
      },
      faellesNavn: { uid: 'mallory', navn: 'Tipkongen', visning: 'Tipkongen (fælles navn)' },
    }]);
    expect(r.e[0].faellesNavn.visning).toMatch(/\(/);
    expect(exitKode(r)).toBe(2);
  });

  it('kaldenavn og fælles navn sammenlignes på NØGLEN: «TIPKONGEN» og «Tlpkongen» er samme navn', () => {
    const r = tom(
      [u('a', 'Anna'), u('b', 'TIPKONGEN'), u('c', 'Tlpkongen')],
      [{ id: 'g1', players: [p('a', { kaldenavn: 'Tipkongen' }), p('b'), p('c')] }],
    );
    expect(r.e.map((x) => [x.kaldenavn.uid, x.faellesNavn.uid, x.faellesNavn.navn])).toEqual([['a', 'b', 'TIPKONGEN'], ['a', 'c', 'Tlpkongen']]);
  });

  it('fundet findes også i spil nr. 2 — og en forladt spiller er markeret', () => {
    const r = tom(
      [u('soeren', 'Søren J.'), u('mallory', 'Tipkongen')],
      [
        { id: 'g1', players: [p('soeren'), p('mallory')] },
        { id: 'g2', players: [p('soeren', { kaldenavn: 'Tipkongen', forladt: true }), p('mallory')] },
      ],
    );
    expect(r.e.map((x) => [x.spil, x.kaldenavn.forladt])).toEqual([['g2', true]]);
  });

  it('en slettet spiller tæller ikke med i spillet', () => {
    const r = tom(
      [u('soeren', 'Søren J.'), u('mallory', 'Tipkongen')],
      [{ id: 'g1', players: [p('soeren', { kaldenavn: 'Tipkongen' }), p('mallory', { slettet: true })] }],
    );
    expect(r.e).toEqual([]);
    // Mallory er IKKE med i spillet → det er en forudtagelse (f), ikke en kollision i spillet.
    expect(r.f.map((x) => x.udenfor.uid)).toEqual(['mallory']);
  });

  it('et kaldenavn lig ens EGET fælles navn er ingen kollision', () => {
    const r = tom([u('u1', 'Anna')], [{ id: 'g1', players: [p('u1', { kaldenavn: 'ANNA' })] }]);
    expect(r.e).toEqual([]);
  });
});

describe('REGLERNE GENTAGES IKKE — scannen bruger spilNavn.js (PR-B)', () => {
  it('reservationen, loftet og markøren ER spilNavn.js\'s — ikke kopier', () => {
    expect(reserveretPrOrd).toBe(spilNavn.reserveretPrOrd);
    expect(FAELLES_NAVN_MAKS).toBe(spilNavn.FAELLES_NAVN_MAKS);
    expect(SKELT_FAELLES).toBe(spilNavn.SKELT_FAELLES);
  });

  it('kilden har ingen lokal reservation eller dublet-visning tilbage', async () => {
    const { readFileSync } = await import('fs');
    const kilde = readFileSync(resolve(process.cwd(), 'scripts/lib/scanNavne.mjs'), 'utf8');
    expect(kilde).not.toMatch(/function reserveretPrOrd|function skelnSymmetrisk|const FAELLES_NAVN_MAKS|const SKELT_FAELLES/);
  });

  it('apostrof-folden (§11): «Mads’» står IKKE i (b); emoji gør, som «hvidliste» med kodepunktet', () => {
    const r = tom([u('u1', 'Mads\u2019'), u('u2', 'Bo \u{1F3C5}')]);
    expect(r.b).toEqual([{ uid: 'u2', displayName: 'Bo \u{1F3C5}', status: 'approved', grunde: ['hvidliste'], fremmede: ['U+1F3C5'] }]);
  });
});

describe('(f) forudtagelse: kaldenavn = fælles navn hos en, der IKKE er med i spillet', () => {
  it('fundet viser spil, begge personer med status og «bruger siden», kaldenavnSatAt og spillerens ligaer', () => {
    const r = tom(
      [
        u('mallory', 'Mallory', 'approved', { createdAt: NOV15 }),
        u('soeren', 'Søren J.', 'pending', { createdAt: { toMillis: () => DEC1 } }),
      ],
      [{ id: 'g1', navn: 'PL', ligaer: [{ id: 'L1', navn: 'Pip' }], players: [p('mallory', { kaldenavn: 'Søren J.', kaldenavnSatAt: NOV15, leagueIds: ['L1'] })] }],
    );
    expect(r.f).toEqual([{
      spil: 'g1',
      spilNavn: 'PL',
      kaldenavn: 'Søren J.',
      kaldenavnSatAt: '2026-11-15T00:00:00.000Z',
      spiller: {
        uid: 'mallory', faellesNavn: 'Mallory', status: 'approved', brugerSiden: '2026-11-15T00:00:00.000Z',
        ligaer: [{ id: 'L1', navn: 'Pip' }], forladt: false,
      },
      udenfor: { uid: 'soeren', displayName: 'Søren J.', status: 'pending', brugerSiden: '2026-12-01T00:00:00.000Z' },
    }]);
    expect(r.fAfviste).toEqual([]);
    expect(r.e).toEqual([]);
    expect(exitKode(r)).toBe(2);
  });

  it('et klient-valgt liga-id med linjeskift og workflow-kommando printes ikke rå i den offentlige log', () => {
    const ondt = 'L1\n::add-mask::Exit\n::error::Søren Hansen';
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.')],
      [{ id: 'g1', ligaer: [{ id: ondt, navn: 'Pip' }, { id: 'ok_id-2', navn: null }], players: [p('mallory', { kaldenavn: 'Søren J.', leagueIds: [ondt, 'ok_id-2'] })] }],
    );
    const tekst = formaterRapport(r, 'demo').join('\n');
    expect(tekst).toContain('ligaer: ugyldigt-liga-id, ok_id-2');
    expect(tekst).not.toContain('::error::');
    expect(tekst).not.toContain('Søren Hansen');
    expect(tekst.split('\n').some((l) => l.startsWith('::'))).toBe(false);
    // Lokalt (med navne) citeres id'et escapet — stadig på én linje.
    expect(formaterRapport(r, 'demo', { medNavne: true }).join('\n')).toContain(JSON.stringify(ondt));
  });

  it('fundet findes også i spil nr. 2', () => {
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.')],
      [{ id: 'g1', players: [p('mallory')] }, { id: 'g2', players: [p('mallory', { kaldenavn: 'Søren J.' })] }],
    );
    expect(r.f.map((x) => [x.spil, x.spiller.uid, x.udenfor.uid])).toEqual([['g2', 'mallory', 'soeren']]);
  });

  it('en afvist udenforstående står for sig og giver IKKE exit 2 (afviste holder ikke navne)', () => {
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.', 'rejected')],
      [{ id: 'g1', players: [p('mallory', { kaldenavn: 'Søren J.' })] }],
    );
    expect(r.f).toEqual([]);
    expect(r.fAfviste.map((x) => [x.spil, x.spiller.uid, x.udenfor.uid, x.udenfor.status])).toEqual([['g1', 'mallory', 'soeren', 'rejected']]);
    expect(exitKode(r)).toBe(0);
  });

  it('en, der ER med i spillet, er ikke en forudtagelse (den står under e)', () => {
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.')],
      [{ id: 'g1', players: [p('mallory', { kaldenavn: 'Søren J.' }), p('soeren')] }],
    );
    expect(r.f).toEqual([]);
    expect(r.e).toHaveLength(1);
  });

  it('et ugyldigt kaldenavn vises ikke og er derfor ingen forudtagelse; en slettet spillers kaldenavn heller ikke', () => {
    const r = tom(
      [u('a', 'Ann'), u('b', 'Spiller'), u('c', 'Tipkongen')],
      [{ id: 'g1', players: [p('a', { kaldenavn: 'Spiller' }), p('x', { kaldenavn: 'Tipkongen', slettet: true })] }],
    );
    expect(r.f).toEqual([]);
  });

  it('spilleren uden liga får besked om, at knappen ikke findes for hende', () => {
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.')],
      [{ id: 'g1', players: [p('mallory', { kaldenavn: 'Søren J.', leagueIds: [] })] }],
    );
    expect(formaterRapport(r, 'demo')).toContain('      mallory: INGEN liga — «Nulstil spil-navn» findes ikke for spilleren');
  });
});

describe('fjendtlige felter: intet felt kan få scannen til at dø, før rapporten er printet', () => {
  it('somMs læser tal, Timestamp, Date og serialiserede sekunder — og afviser alt uden for Date-rækken', () => {
    expect(somMs(5)).toBe(5);
    expect(somMs({ toMillis: () => 7 })).toBe(7);
    expect(somMs(new Date(9))).toBe(9);
    expect(somMs({ _seconds: 2 })).toBe(2000);
    expect(somMs({ seconds: 3 })).toBe(3000);
    expect(somMs(8.64e15)).toBe(8.64e15);
    for (const v of ['i går', 1e300, 9e15, -1e20, Infinity, NaN, { _seconds: 9e12 }, { seconds: 1e300 }, new Date(NaN), { toMillis: () => 1e300 }, null, undefined, {}]) {
      expect(somMs(v), String(v)).toBeNull();
    }
  });

  it('createdAt, kaldenavnSatAt, leagueIds, status og navne af forkert type kaster ikke — i nogen af de to formater', () => {
    const fjendtlige = [1e300, 9e15, { _seconds: 9e12 }, { seconds: 1e300 }, Infinity, 'x', { toMillis: () => 1e300 }];
    const users = [
      ...fjendtlige.map((createdAt, i) => u(`f${i}`, 'Tipkongen', 'pending', { createdAt })),
      u('m', 'Mallory', { ond: 1 }, { createdAt: [1] }),
      u('o', 42), u('o2', ['Søren']),
    ];
    const spil = [
      {
        id: 'g1', navn: { x: 1 }, ligaer: 'ikke en liste',
        players: [
          p('m', { kaldenavn: 'Tipkongen', kaldenavnSatAt: 1e300, leagueIds: 'L1', forladt: 'ja' }),
          p('o', { kaldenavn: 42 }),
        ],
      },
      { id: 'g2', ligaer: [{ id: 'L2', navn: 7 }], players: [p('m', { kaldenavn: 'Tipkongen', kaldenavnSatAt: { seconds: 1e300 }, leagueIds: [7, null, 'L2'] })] },
    ];
    let r;
    expect(() => { r = scanNavne({ users, spil }); }).not.toThrow();
    expect(r.f).toHaveLength(2 * fjendtlige.length);
    for (const x of r.f) {
      expect(x.udenfor.brugerSiden).toBeNull();
      expect(x.kaldenavnSatAt).toBeNull();
      expect(x.spiller.ligaer).toEqual(x.spil === 'g1' ? [] : [{ id: 'L2', navn: null }]);
      expect(x.spiller.forladt).toBe(false);
      expect(x.spiller.status).toBe('ukendt');
      expect(x.spilNavn).toBeNull();
    }
    expect(() => formaterRapport(r, 'demo')).not.toThrow();
    expect(() => formaterRapport(r, 'demo', { medNavne: true })).not.toThrow();
    expect(formaterRapport(r, 'demo')).toContain('      = fælles navn hos f0 (pending, bruger siden ukendt)');
  });
});

// Fælles fixture med ét fund i HVER kategori og navne, der ikke kan stå i rapporten ved et tilfælde.
const ALT = () => tom(
  [
    u('ub', 'Xerxes Botten', 'approved', { email: 'xb@eksempel.dk' }), // b (reserveret)
    u('ufri', 'Bo Tvede'), // frigives af S2
    u('uq', 'Quorra'), u('ufalsk', 'Qu\u043Erra', 'pending', { email: 'falsk@eksempel.dk' }), // b'
    u('uc', undefined, 'pending'), // c
    u('ud1', 'Zelda Kvist', 'approved', { createdAt: NOV15 }), u('ud2', 'ZELDA KVIST', 'pending', { createdAt: DEC1 }), // d
    u('ua1', 'Ingeborg Fjeld'), u('ua2', 'Ingeb0rg Fjeld', 'rejected'), // d med afviste
    u('ke', 'Konrad Ege'), u('fe', 'Ylvakongen'), // e
    u('kf', 'Kasimir Lund'), u('uf', 'Wilhelmina', 'approved', { createdAt: DEC1 }), // f
    u('ur', 'Rosalind', 'rejected'), // f med afvist
  ],
  [{
    id: 'g1', navn: 'PL', ligaer: [{ id: 'L1', navn: 'Ligaen Pip' }],
    players: [
      p('ke', { kaldenavn: 'Ylvakongen', kaldenavnSatAt: NOV15, leagueIds: ['L1'] }), p('fe'),
      p('kf', { kaldenavn: 'Wilhelmina', kaldenavnSatAt: NOV15, leagueIds: ['L1'], forladt: true }),
      p('uq', { kaldenavn: 'Rosalind' }),
    ],
  }],
);
const NAVNE = ['Xerxes Botten', 'Bo Tvede', 'Quorra', 'Qu\u043Erra', 'Zelda Kvist', 'ZELDA KVIST', 'Ingeborg Fjeld', 'Ingeb0rg Fjeld',
  'Konrad Ege', 'Ylvakongen', 'Kasimir Lund', 'Wilhelmina', 'Rosalind', 'Ligaen Pip'];

describe('formatering — uden navne (standard: Actions-loggen er offentlig)', () => {
  it('ingen navn, kaldenavn, liga-navn eller navnenøgle står i teksten — men uid\'erne gør', () => {
    const r = ALT();
    const tekst = formaterRapport(r, 'demo').join('\n');
    for (const n of NAVNE) {
      expect(tekst, n).not.toContain(n);
      expect(tekst.toLowerCase(), navneNoegle(n)).not.toContain(navneNoegle(n));
    }
    for (const uid of ['ub', 'ufri', 'ufalsk', 'uq', 'uc', 'ud1', 'ud2', 'ua1', 'ua2', 'ke', 'fe', 'kf', 'uf', 'ur']) {
      expect(tekst).toMatch(new RegExp(`\\b${uid}\\b`));
    }
    expect(tekst).toContain('Navne er udeladt: Actions-loggen er offentlig. Den fulde rapport fås lokalt:');
    expect(tekst).toContain('  SA=/sti/til/sa.json node scripts/scan-navne.mjs --med-navne');
  });

  it('hver kategori printer selve fundet — uid, status, grunde, tidspunkter og ligaer', () => {
    const t = formaterRapport(ALT(), 'demo');
    expect(t).toContain('(b) fælles navne, der fejler den kommende validering (S2, pr. ord): 2');
    expect(t).toContain('    ub  status=approved  → reserveret');
    expect(t).toContain('    ufalsk  status=pending  → hvidliste  fremmede tegn: U+043E');
    expect(t).toContain('    ufri  status=approved');
    expect(t).toContain("(b') MULIG FORFALSKNING (tegn uden for hvidlisten, ligner en andens navn): 1");
    expect(t).toContain('    ufalsk  status=pending  fremmede tegn: U+043E');
    expect(t).toContain('      ligner uq (fælles navn)');
    expect(t).toContain('(c) users uden fælles navn: 1');
    expect(t).toContain('    pending: 1  uc');
    expect(t).toContain('(d) grupper med samme navnenøgle (uden afviste): 1');
    expect(t).toContain('    gruppe 1: ud1 (approved, bruger siden 2026-11-15T00:00:00.000Z, spil: ingen); ud2 (pending, bruger siden 2026-12-01T00:00:00.000Z, spil: ingen)');
    expect(t).toContain('    afvist-gruppe 1: ua1 (approved, bruger siden ukendt, spil: ingen); ua2 (rejected, bruger siden ukendt, spil: ingen)');
    expect(t).toContain('(e) kaldenavn = en anden spillers fælles navn i samme spil: 1');
    expect(t).toContain('    g1 ("PL"): kaldenavn hos ke / fælles navn hos fe');
    expect(t).toContain('      ke: kaldenavnSatAt 2026-11-15T00:00:00.000Z, ligaer: L1');
    expect(t).toContain('(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: 1');
    expect(t).toContain('    g1 ("PL"): kaldenavn hos kf (approved, bruger siden ukendt, kaldenavnSatAt 2026-11-15T00:00:00.000Z)');
    expect(t).toContain('      kf: ligaer: L1, HAR FORLADT spillet');
    expect(t).toContain('      = fælles navn hos uf (approved, bruger siden 2026-12-01T00:00:00.000Z)');
    expect(t).toContain('    heraf hos en afvist (holder ikke navne, giver ikke exit 2): 1');
    expect(t).toContain('      = fælles navn hos ur (rejected, bruger siden ukendt)');
    expect(t).toContain('Handling efter S3 — ejeren afgør hvert fund; scriptet retter intet:');
    expect(t.at(-1)).toBe("Exit 2: fund i (b'), (d), (e) eller (f) — forelægges ejeren (S3)");
  });
});

describe('formatering — med navne (kun lokalt)', () => {
  it('hver kategori printer selve fundet med navnene', () => {
    const t = formaterRapport(ALT(), 'demo', { medNavne: true });
    expect(t[0]).toBe('Navne-scan, projekt demo (læs-kun) — MED NAVNE, kun til lokal brug');
    expect(t).not.toContain('Navne er udeladt: Actions-loggen er offentlig. Den fulde rapport fås lokalt:');
    expect(t).toContain('    ub "Xerxes Botten"  status=approved  → reserveret');
    expect(t).toContain('    ufri "Bo Tvede"  status=approved');
    expect(t).toContain('    ufalsk "Qu\u043Erra"  status=pending  fremmede tegn: U+043E');
    expect(t).toContain('      ligner uq "Quorra" (fælles navn)');
    expect(t).toContain('    gruppe 1 "zeldakvlst": ud1 "Zelda Kvist" (approved, bruger siden 2026-11-15T00:00:00.000Z, spil: ingen); ud2 "ZELDA KVIST" (pending, bruger siden 2026-12-01T00:00:00.000Z, spil: ingen)');
    expect(t).toContain('    afvist-gruppe 1 "lngeborgfjeld": ua1 "Ingeborg Fjeld" (approved, bruger siden ukendt, spil: ingen); ua2 "Ingeb0rg Fjeld" (rejected, bruger siden ukendt, spil: ingen)');
    expect(t).toContain('    g1 ("PL"): kaldenavn hos ke "Ylvakongen" / fælles navn hos fe "Ylvakongen"');
    expect(t).toContain('      ke: kaldenavnSatAt 2026-11-15T00:00:00.000Z, ligaer: L1 "Ligaen Pip"');
    expect(t).toContain('      vises som: "Ylvakongen (Konrad Ege)" og "Ylvakongen (fælles navn)"');
    expect(t).toContain('    g1 ("PL"): kaldenavn "Wilhelmina" hos kf "Kasimir Lund" (approved, bruger siden ukendt, kaldenavnSatAt 2026-11-15T00:00:00.000Z)');
    expect(t).toContain('      kf: ligaer: L1 "Ligaen Pip", HAR FORLADT spillet');
    expect(t).toContain('      = fælles navn hos uf "Wilhelmina" (approved, bruger siden 2026-12-01T00:00:00.000Z)');
    expect(t).toContain('    g1 ("PL"): kaldenavn "Rosalind" hos uq "Quorra" (approved, bruger siden ukendt, kaldenavnSatAt ukendt)');
    expect(t).toContain('      = fælles navn hos ur "Rosalind" (rejected, bruger siden ukendt)');
  });
});

describe('exit-kode, escaping og e-mails', () => {
  it('et sundt datasæt: exit 0', () => {
    const r = tom([u('u1', 'Anna'), u('u2', 'Bo')], [{ id: 'g1', players: [p('u1', { kaldenavn: 'Tipkongen' }), p('u2')] }]);
    expect(exitKode(r)).toBe(0);
    expect(formaterRapport(r, 'demo').at(-1)).toBe('Exit 0: intet, der skal forelægges');
  });

  it('rapporten bærer ingen e-mail i nogen af formaterne, heller ikke for rækker i (b), (b\') og (d)', () => {
    const r = tom(
      [
        u('u1', 'Søren', 'approved', { email: 'soeren@eksempel.dk' }), u('u2', 'SØREN', 'approved', { email: 'mallory@eksempel.dk' }),
        u('u3', undefined, 'pending', { email: 'x@eksempel.dk' }), u('u4', 'Spiller', 'approved', { email: 'b@eksempel.dk' }),
        u('u5', 'S\u00F8r\u0435n', 'pending', { email: 'falsk@eksempel.dk' }),
      ],
      [{ id: 'g1', players: [p('u1', { kaldenavn: 'Søren', email: 'p@eksempel.dk' })] }],
    );
    expect(r.b.length).toBeGreaterThan(0);
    expect(r.bMaerke.length).toBeGreaterThan(0);
    const tekst = `${JSON.stringify(r)}\n${formaterRapport(r, 'demo').join('\n')}\n${formaterRapport(r, 'demo', { medNavne: true }).join('\n')}`;
    expect(tekst).not.toMatch(/@/);
    expect(tekst).toContain('Søren');
  });

  it('navne og spil-navne kan ikke bryde ud af linjen: linjeskift, C1-tegn og U+2028/2029 escapes', () => {
    expect(q('a\n::error::b')).toBe('"a\\n::error::b"');
    expect(q('a\u0085b\u009bc\u2028d\u2029e')).toBe('"a\\u0085b\\u009bc\\u2028d\\u2029e"');
    const r = tom(
      [u('u1', 'Anna\n::error::x\u0085\u2028'), u('u2', 'Bo')],
      [{ id: 'g1', navn: 'PL\n::warning::y\u009b', players: [p('u1')] }],
    );
    for (const medNavne of [false, true]) {
      const tekst = formaterRapport(r, 'demo', { medNavne }).join('\n');
      expect(tekst.split('\n').some((l) => l.startsWith('::'))).toBe(false);
      expect(tekst).not.toMatch(/[\u0085\u009b\u2028\u2029]/);
    }
  });

  it('spilVisning afgør, hvad et kaldenavn er — scannen gentager ikke reglen', () => {
    expect(spilVisning({ kaldenavn: 'Spiller' }, null).harKaldenavn).toBe(false);
  });
});
