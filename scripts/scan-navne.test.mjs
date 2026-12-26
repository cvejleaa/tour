// Beviset for den rene scanNavne (scripts/lib/scanNavne.mjs): ét fixture pr.
// kategori, og for hver kategori også det, der IKKE må stå.
//
// Filen hedder .test.mjs, ikke .test.js: rodens vitest-konfiguration
// (vite.config.js, test.include) samler kun scripts/**/*.{test,spec}.mjs op.
// En .test.js her ville aldrig blive kørt — heller ikke i CI.
import { describe, it, expect } from 'vitest';
import {
  scanNavne, exitKode, formaterRapport, faellesNavnGrunde, reserveretPrOrd,
  udvidetNoegle, udenForHvidliste, skelnSymmetrisk, somMs, FAELLES_NAVN_MAKS,
} from './lib/scanNavne.mjs';
import { navneNoegle, spilVisning } from '../src/lib/spilNavn.js';

const u = (uid, displayName, status = 'approved', ekstra = {}) => ({ uid, displayName, status, ...ekstra });
const p = (uid, ekstra = {}) => ({ uid, ...ekstra });
const tom = (users = [], spil = []) => scanNavne({ users, spil });

describe('(a) optælling', () => {
  it('users pr. status, spil, players pr. spil og læsning pr. global scan', () => {
    const r = tom(
      [u('u1', 'Anna'), u('u2', 'Bo', 'pending'), u('u3', 'Carl', 'rejected'), u('u4', 'Dorte')],
      [
        { id: 'g1', navn: 'PL', players: [p('u1', { kaldenavn: 'Tipkongen' }), p('u2'), p('u4', { slettet: true })] },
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

describe('(b) fælles navne, der fejler den kommende validering', () => {
  it('«Bo Thomsen» står under dagens delstrengs-regel, men IKKE under pr.-ord-reglen (S2)', () => {
    expect(faellesNavnGrunde('Bo Thomsen')).toEqual(['reserveret-delstreng']);
    const r = tom([u('u1', 'Bo Thomsen')]);
    expect(r.b).toEqual([{ uid: 'u1', displayName: 'Bo Thomsen', status: 'approved', grunde: ['reserveret-delstreng'] }]);
    expect(r.b[0].grunde).not.toContain('reserveret-pr-ord');
    // b alene giver ikke exit 2.
    expect(exitKode(r)).toBe(0);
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
    // Hvidlisten fanges også efter tegn 24, hvor kaldenavnFejl ellers kun ville melde længden.
    expect(faellesNavnGrunde(`${'a'.repeat(30)}Ж`)).toEqual(['hvidliste']);
    expect(udenForHvidliste('Søren')).toBe(false);
    expect(udenForHvidliste('So\u0338ren')).toBe(true);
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
    expect(r.bMaerke).toEqual([{ uid: 'u2', displayName: falsk, status: 'approved', ligner: [{ uid: 'u1', navn: 'Søren', hvor: 'fælles navn' }] }]);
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
      { uid: 'u2', displayName: 'Tipk\u043Engen', status: 'approved', ligner: [{ uid: 'u1', navn: 'Tipkongen', hvor: 'kaldenavn i g1' }] },
      { uid: 'u3', displayName: 'So\u0338ren', status: 'approved', ligner: [{ uid: 'u4', navn: 'Søren', hvor: 'fælles navn' }] },
    ]);
  });

  it('et navn med fremmede tegn, der ikke ligner nogen, er ikke mistænkt — og et kaldenavn i et spil, man ikke er med i, tæller ikke', () => {
    const r = tom(
      [u('u1', 'Анна'), u('u2', 'Tipk\u043Engen'), u('u3', 'Bo')],
      [{ id: 'g1', players: [p('u3', { kaldenavn: 'Tipkongen' })] }],
    );
    expect(r.bMaerke).toEqual([]);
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
  it('to aktive med samme nøgle er en gruppe og giver exit 2', () => {
    const r = tom([u('u1', 'Søren'), u('u2', 'SØREN', 'pending'), u('u3', 'Anna')]);
    expect(r.d.grupper).toEqual([{ noegle: 'søren', users: [
      { uid: 'u1', displayName: 'Søren', status: 'approved' },
      { uid: 'u2', displayName: 'SØREN', status: 'pending' },
    ] }]);
    expect(r.d.medAfviste).toEqual([]);
    expect(exitKode(r)).toBe(2);
  });

  it('et afvist par står under medAfviste, ikke under grupper, og giver ikke exit 2', () => {
    const r = tom([u('u1', 'Tipkongen'), u('u2', 'Tlpkongen', 'rejected')]);
    expect(r.d.grupper).toEqual([]);
    expect(r.d.medAfviste).toEqual([{ noegle: 'tlpkongen', users: [
      { uid: 'u1', displayName: 'Tipkongen', status: 'approved' },
      { uid: 'u2', displayName: 'Tlpkongen', status: 'rejected' },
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
  it('visning i dag og efter symmetrisk C — ingen række står ren efter C', () => {
    const r = tom(
      [u('soeren', 'Søren J.'), u('mallory', 'Tipkongen')],
      [{ id: 'g1', players: [p('soeren', { kaldenavn: 'Tipkongen' }), p('mallory')] }],
    );
    expect(r.e).toEqual([{
      spil: 'g1',
      kaldenavn: { uid: 'soeren', navn: 'Tipkongen', iDag: 'Tipkongen (Søren J.)', efterC: 'Tipkongen (Søren J.)' },
      faellesNavn: { uid: 'mallory', navn: 'Tipkongen', iDag: 'Tipkongen', efterC: 'Tipkongen (fælles navn)' },
    }]);
    expect(r.e[0].faellesNavn.efterC).toMatch(/\(/);
    expect(exitKode(r)).toBe(2);
  });

  it('en slettet spiller tæller ikke med i spillet', () => {
    const r = tom(
      [u('soeren', 'Søren J.'), u('mallory', 'Tipkongen')],
      [{ id: 'g1', players: [p('soeren', { kaldenavn: 'Tipkongen' }), p('mallory', { slettet: true })] }],
    );
    expect(r.e).toEqual([]);
    // Mallory er IKKE med i spillet → det er en forudtagelse (f), ikke en kollision i spillet.
    expect(r.f.map((x) => x.udenforUid)).toEqual(['mallory']);
  });

  it('et kaldenavn lig ens EGET fælles navn er ingen kollision', () => {
    const r = tom([u('u1', 'Anna')], [{ id: 'g1', players: [p('u1', { kaldenavn: 'ANNA' })] }]);
    expect(r.e).toEqual([]);
  });
});

describe('symmetrisk C (lokalt i scannen)', () => {
  const v = (navn, faellesNavn, harKaldenavn) => ({ navn, faellesNavn, harKaldenavn });
  it('K≥2 og F=0 bevarer parentesen; K=0 og F≥2 forbliver umærket, men dublet', () => {
    expect(skelnSymmetrisk([v('X', 'A', true), v('X', 'B', true)]).map((r) => r.navn)).toEqual(['X (A)', 'X (B)']);
    const ff = skelnSymmetrisk([v('X', 'X', false), v('x', 'x', false)]);
    expect(ff.map((r) => [r.navn, r.dublet, r.skelt])).toEqual([['X', true, false], ['x', true, false]]);
  });
  it('grænsetilfældet: kaldenavn med samme nøgle som eget fælles navn tæller som F og får markøren', () => {
    const r = skelnSymmetrisk([v('Anna', 'Anna J.', true), v('ANNA', 'anna', true)]);
    expect(r.map((x) => x.navn)).toEqual(['Anna (Anna J.)', 'ANNA (fælles navn)']);
  });
});

describe('(f) forudtagelse: kaldenavn = fælles navn hos en, der IKKE er med i spillet', () => {
  it('fundet viser spil, uid\'er, kaldenavnSatAt og hvornår personen blev bruger', () => {
    const r = tom(
      [u('mallory', 'Mallory'), u('soeren', 'Søren J.', 'pending', { createdAt: { toMillis: () => Date.UTC(2026, 11, 1) } })],
      [{ id: 'g1', players: [p('mallory', { kaldenavn: 'Søren J.', kaldenavnSatAt: Date.UTC(2026, 10, 15) })] }],
    );
    expect(r.f).toEqual([{
      spil: 'g1',
      kaldenavn: 'Søren J.',
      spillerUid: 'mallory',
      kaldenavnSatAt: '2026-11-15T00:00:00.000Z',
      udenforUid: 'soeren',
      displayName: 'Søren J.',
      status: 'pending',
      brugerSiden: '2026-12-01T00:00:00.000Z',
    }]);
    expect(r.e).toEqual([]);
    expect(exitKode(r)).toBe(2);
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
});

describe('exit-kode og formatering', () => {
  it('et sundt datasæt: exit 0', () => {
    const r = tom([u('u1', 'Anna'), u('u2', 'Bo')], [{ id: 'g1', players: [p('u1', { kaldenavn: 'Tipkongen' }), p('u2')] }]);
    expect(exitKode(r)).toBe(0);
    expect(formaterRapport(r, 'demo').at(-1)).toBe('Exit 0: intet, der skal forelægges');
  });

  it('rapporten bærer ingen e-mail, heller ikke når users-dokumentet har et email-felt', () => {
    const r = tom(
      [u('u1', 'Søren', 'approved', { email: 'soeren@eksempel.dk' }), u('u2', 'SØREN', 'approved', { email: 'mallory@eksempel.dk' }), u('u3', undefined, 'pending', { email: 'x@eksempel.dk' })],
      [{ id: 'g1', players: [p('u1', { kaldenavn: 'Søren', email: 'p@eksempel.dk' })] }],
    );
    const tekst = `${JSON.stringify(r)}\n${formaterRapport(r, 'demo').join('\n')}`;
    expect(tekst).not.toMatch(/@/);
    expect(tekst).toContain('Søren');
  });

  it('hver kategori står i teksten med sit antal', () => {
    const r = tom(
      [u('u1', 'Bo Thomsen'), u('u2', 'Søren'), u('u3', 'S\u00F8r\u0435n'), u('u4', undefined, 'pending'), u('u5', 'søren')],
      [{ id: 'g1', players: [p('u1', { kaldenavn: 'Søren' }), p('u2')] }],
    );
    const t = formaterRapport(r, 'demo');
    expect(t).toContain('(b) fælles navne, der fejler den kommende validering: 2');
    expect(t).toContain("(b') MULIG FORFALSKNING (tegn uden for hvidlisten, ligner en andens navn): 1");
    expect(t).toContain('(c) users uden fælles navn: 1');
    expect(t).toContain('(d) grupper med samme navnenøgle (uden afviste): 1');
    expect(t).toContain('(e) kaldenavn = en anden spillers fælles navn i samme spil: 1');
    expect(t).toContain('(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: 1');
    expect(t.at(-1)).toMatch(/^Exit 2: /);
  });

  it('somMs læser tal, Timestamp, Date og serialiserede sekunder', () => {
    expect(somMs(5)).toBe(5);
    expect(somMs({ toMillis: () => 7 })).toBe(7);
    expect(somMs(new Date(9))).toBe(9);
    expect(somMs({ _seconds: 2 })).toBe(2000);
    expect(somMs('i går')).toBeNull();
  });

  it('spilVisning afgør, hvad et kaldenavn er — scannen gentager ikke reglen', () => {
    expect(spilVisning({ kaldenavn: 'Spiller' }, null).harKaldenavn).toBe(false);
  });
});
