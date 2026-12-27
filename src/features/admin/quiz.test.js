import { describe, it, expect } from 'vitest';
import { lavQuiz, rundeEt, rundeTo, tipStatistik, svarMuligheder, personNoegle, noeglerFor, PR_RUNDE, aktivtSpil } from './quiz';
import { GAMES } from '../../../scripts/games.mjs';

const VM = {
  source: 'vm', name: 'Dreamteam', memberCount: 12,
  top: [
    { rank: 1, name: 'Joe', points: 210.5 },
    { rank: 2, name: 'Sonja', points: 198 },
    { rank: 3, name: 'Ole', points: 190 },
    { rank: 4, name: 'Better', points: 185 },
    { rank: 5, name: 'No1.', points: 180 },
  ],
};
const TOUR = {
  source: 'tour', name: 'Dreamteam', memberCount: 9,
  top: [
    { rank: 1, name: 'Marianne', points: 1500 },
    { rank: 2, name: 'Oldefar', points: 1420 },
    { rank: 3, name: 'Joe', points: 1400 },
    { rank: 4, name: 'Forza Bif', points: 1300 },
    { rank: 5, name: 'Sonja', points: 1250 },
  ],
};

const kamp = (id, home, away, result, odds, round = 1) => ({ id, home, away, result, odds, round });
const MATCHES = [
  kamp('m1', 'FCK', 'Brøndby', '1', { 1: 2, X: 3.5, 2: 4 }),
  kamp('m2', 'AGF', 'OB', '2', { 1: 1.8, X: 3.6, 2: 5 }),
  kamp('m3', 'FCM', 'Randers', null, { 1: 1.5, X: 4, 2: 6 }), // ikke afgjort
];
const bet = (uid, matchId, pick, points, chanceStake = 0) => ({ uid, matchId, pick, points, chanceStake });
const SL = {
  rows: [
    { uid: 'a', name: 'Joe', rank: 1, totalPoints: 40 },
    { uid: 'b', name: 'Sonja', rank: 2, totalPoints: 33.5 },
    { uid: 'c', name: 'Ole', rank: 3, totalPoints: 20 },
  ],
  bets: [
    bet('a', 'm1', '1', 2), bet('a', 'm2', '2', 13, 2), // ramt med chance: 5 + 2×4 = 13
    bet('b', 'm1', '1', 6, 4), bet('b', 'm2', '1', -3, 3), // ramt m1 (2 + 4), tabt m2 (−3)
    bet('c', 'm1', 'X', 0), bet('c', 'm2', '2', 5),
    bet('c', 'm3', '1', null), // uafgjort kamp tæller ikke
  ],
  matches: MATCHES,
  startRound: null,
};
const PL = {
  rows: [
    { uid: 'a', name: 'Joe', rank: 2, totalPoints: 30 },
    { uid: 'b', name: 'Sonja', rank: 1, totalPoints: 35 },
    { uid: 'c', name: 'Ole', rank: 3, totalPoints: 10 },
  ],
  bets: [bet('b', 'p1', '1', 3)],
  matches: [kamp('p1', 'Arsenal', 'Chelsea', '1', { 1: 3, X: 3, 2: 3 })],
  startRound: null,
};

describe('svarMuligheder', () => {
  it('fire muligheder med det rigtige blandt dem, stabilt for samme nøgle', () => {
    const a = svarMuligheder('Joe', ['Joe', 'Sonja', 'Ole', 'Better', 'No1.'], 'q1');
    expect(a).toHaveLength(4);
    expect(a).toContain('Joe');
    expect(new Set(a).size).toBe(4);
    expect(svarMuligheder('Joe', ['Joe', 'Sonja', 'Ole', 'Better', 'No1.'], 'q1')).toEqual(a);
  });
  it('null uden andre navne', () => {
    expect(svarMuligheder('Joe', ['Joe'], 'q')).toBeNull();
  });
});

describe('runde 1 (VM + Tour)', () => {
  const r = rundeEt(VM, TOUR, { superliga: 3, pl: 3 });
  it('har 10 spørgsmål, blandet multiple choice og åbne', () => {
    expect(r).toHaveLength(PR_RUNDE);
    expect(r.some((q) => q.type === 'valg')).toBe(true);
    expect(r.some((q) => q.type === 'aaben')).toBe(true);
  });
  it('svarene kommer af dataene', () => {
    const find = (t) => r.find((q) => q.tekst === t);
    expect(find('Hvem vandt ligaen til VM 2026?').svar).toBe('Joe');
    expect(find('Hvor mange point fik vinderen til VM 2026?').svar).toBe('210,5 point (Joe)');
    expect(find('Hvor mange point skilte vinderen og nr. 2 i Tour de France?').svar).toBe('80 point (Marianne 1500 – Oldefar 1420)');
    expect(find('Hvor mange var med i ligaen til VM 2026?').svar).toBe('12');
    expect(find('Hvem blev nr. 3 i Tour de France?').svar).toBe('Joe');
    // Joe og Sonja er i top 5 begge steder → åbent spørgsmål med antal.
    expect(find('Hvor mange sluttede i top 5 i både VM 2026 og Tour de France?').svar).toBe('2 (Joe, Sonja)');
    const flest = find('I hvilket spil havde ligaen flest deltagere?');
    expect(flest.svarValg).toBe('VM 2026');
    expect(flest.valg).toContain('VM 2026');
  });
  it('multiple choice har altid det rigtige svar blandt mulighederne', () => {
    for (const q of r.filter((x) => x.type === 'valg')) {
      expect(q.valg).toContain(q.svarValg ?? q.svar);
    }
  });
  it('en delt førsteplads giver intet «hvem vandt»-spørgsmål', () => {
    const delt = { ...VM, top: [{ rank: 1, name: 'Joe', points: 200 }, { rank: 1, name: 'Sonja', points: 200 }, ...VM.top.slice(2)] };
    const q = rundeEt(delt, TOUR).map((x) => x.tekst);
    expect(q).not.toContain('Hvem vandt ligaen til VM 2026?');
    expect(q).not.toContain('Hvor mange point fik vinderen til VM 2026?');
  });
  it('uden data: tom runde, ingen fejl', () => {
    expect(rundeEt(null, null)).toEqual([]);
  });
});

// Dreamteams RIGTIGE top 5 (legacyLeagueResults, læst 28/11 med
// scripts/quiz-tjek.mjs). Vinderen af begge spil hed «No1.» til VM og «Nr. 1»
// i Touren — samme person (P1). Quizzen svarede «3» på «top 5 i begge», fordi
// den sammenlignede navne; rigtigt er 4.
describe('runde 1 med de rigtige Dreamteam-data — samme person under to navne', () => {
  const t = (rank, name, points, uid) => ({ rank, name, points, uid });
  const vm = { source: 'vm', name: 'Dreamteam', memberCount: 7, top: [
    t(1, 'No1.', 342, 'P1'), t(2, 'SAN003', 330, 'P2'), t(3, 'Bibamus', 321, 'P3'), t(4, 'Joe', 317, 'P4'), t(5, 'Claude', 276, 'P5'),
  ] };
  const tour = { source: 'tour', name: 'Dreamteam', memberCount: 5, top: [
    t(1, 'Nr. 1', 103, 'P1'), t(2, 'Bibamus', 100, 'P3'), t(3, 'SAN003', 99, 'P2'), t(4, 'Tommy', 88, 'P6'), t(5, 'Joe', 72, 'P4'),
  ] };
  const r = rundeEt(vm, tour);
  const find = (x) => r.find((q) => q.tekst === x);

  it('«top 5 i begge» tæller vinderen af begge spil med: 4, ikke 3', () => {
    expect(find('Hvor mange sluttede i top 5 i både VM 2026 og Tour de France?').svar).toBe('4 (No1., SAN003, Bibamus, Joe)');
  });
  it('samme person står aldrig under to navne i svarmulighederne', () => {
    for (const q of r.filter((x) => x.type === 'valg')) {
      expect(q.valg.includes('No1.') && q.valg.includes('Nr. 1')).toBe(false);
      expect(q.valg).not.toContain('Nr. 1'); // VM-navnet (første forekomst) vinder
    }
  });
  it('uden uid falder nøglen tilbage til navnet — og så er de to navne to personer', () => {
    const uden = (x) => ({ ...x, top: x.top.map((r) => ({ ...r, uid: undefined })) });
    const q = rundeEt(uden(vm), uden(tour)).find((x) => x.tekst === 'Hvor mange sluttede i top 5 i både VM 2026 og Tour de France?');
    expect(q.svar).toBe('3 (SAN003, Bibamus, Joe)');
    expect(personNoegle({ name: ' Joe ' })).toBe(personNoegle({ name: 'joe' }));
    expect(personNoegle({ name: 'Joe', uid: 'P4' })).not.toBe(personNoegle({ name: 'Joe' }));
  });
});

// Blandet tilstand (QC-fund): eksporten kobler kun dem, hvis e-mail findes på
// platformen. «Joe» fandtes fx ikke — og havde han uid i det ene spil og ikke
// i det andet, måtte han ikke af den grund tælle som to.
describe('blandet uid/navn', () => {
  const t = (rank, name, uid) => ({ rank, name, points: 100 - rank, uid });
  const spoerg = (vm, tour) => rundeEt({ source: 'vm', memberCount: 5, top: vm }, { source: 'tour', memberCount: 5, top: tour })
    .find((q) => /i top 5 i både VM 2026 og Tour de France\?$/.test(q.tekst)).svar;

  it('uid på den ene side og intet på den anden → samme person, når navnet er det samme', () => {
    // Én fælles → multiple choice-varianten («Hvem af disse …»), svaret er Joe.
    expect(spoerg([t(1, 'Joe', 'P4'), t(2, 'Ole', 'P7')], [t(1, 'joe ', null), t(2, 'Tommy', null)])).toBe('Joe');
  });
  it('to FORSKELLIGE uid\'er med samme navn er to personer — og et navnløst lån er så tvetydigt', () => {
    expect(spoerg([t(1, 'Joe', 'P4'), t(2, 'Ole', null)], [t(1, 'Joe', 'P9'), t(2, 'Tommy', null)])).toBe('0 — ingen');
    const n = noeglerFor([t(1, 'Joe', 'P4'), t(2, 'Joe', 'P9')]);
    expect(n(t(3, 'Joe', null))).toBe('navn:joe');
    expect(n(t(3, 'Joe', 'P4'))).toBe('uid:P4');
  });
});

describe('tipStatistik', () => {
  it('tæller kun afgjorte kampe og regner Chancens netto', () => {
    const { pr, bedsteKamp, mestRamte } = tipStatistik(SL.bets, SL.matches);
    expect(pr.get('a')).toEqual({ tippet: 2, ramt: 2, chancer: 1, chanceNetto: 8 });
    expect(pr.get('b')).toEqual({ tippet: 2, ramt: 1, chancer: 2, chanceNetto: 1 }); // +4 og −3
    expect(pr.get('c')).toEqual({ tippet: 2, ramt: 1, chancer: 0, chanceNetto: 0 });
    expect(bedsteKamp).toMatchObject({ uid: 'a', point: 13, kamp: 'AGF–OB' });
    expect(bedsteKamp.delt).toBeUndefined();
    expect(mestRamte).toMatchObject({ kamp: 'FCK–Brøndby', n: 2, delt: true }); // m1 og m2 har begge 2
  });
  it('Chancens netto er samme tal som tipshistorikkens «heraf ⚡» — serveren runder oddsene', () => {
    // Ramt til odds 2,04: tippet giver 2,0 (én decimal), indsats 5 vinder
    // round(5 × 1,04) = 5 → points 7,0. Chancens del er 5 — ikke 7 − 2,04.
    // Uden odds på udfaldet er Chancen hverken vundet eller tabt og tæller ikke.
    const m = [kamp('x', 'A', 'B', '1', { 1: 2.04, X: 3, 2: 4 }), kamp('y', 'C', 'D', '1', { X: 3 })];
    const { pr } = tipStatistik([bet('a', 'x', '1', 7, 5), bet('a', 'y', '1', 0, 4)], m);
    expect(pr.get('a')).toEqual({ tippet: 2, ramt: 2, chancer: 1, chanceNetto: 5 });
  });
  it('startrunden skærer tidligere runder fra', () => {
    const m = [kamp('x', 'A', 'B', '1', { 1: 2 }, 1), kamp('y', 'C', 'D', '1', { 1: 2 }, 5)];
    const { pr } = tipStatistik([bet('a', 'x', '1', 2), bet('a', 'y', '1', 2)], m, 3);
    expect(pr.get('a').tippet).toBe(1);
  });
});

describe('runde 2 (Superligaen + PL)', () => {
  const r = rundeTo(SL, PL);
  const find = (t) => r.find((q) => q.tekst === t);
  it('har 10 spørgsmål med svar af dataene', () => {
    expect(r).toHaveLength(PR_RUNDE);
    expect(find('Hvem fører ligaen i Superligaen lige nu?').svar).toBe('Joe');
    expect(find('Hvor mange point har føreren i Superligaen?').svar).toBe('40 point (Joe)');
    expect(find('Hvem har ramt flest kampe i Superligaen?').svar).toBe('Joe (2 rigtige)');
    expect(find('Hvem har tjent mest på ⚡ Chancen i Superligaen?').svar).toBe('Joe (netto 8 point)');
    expect(find('Hvem fik flest point på én enkelt kamp i Superligaen — og hvor mange?').svar).toBe('Joe: 13 point på AGF–OB');
    expect(find('Hvem fører ligaen i Premier League lige nu?').svar).toBe('Sonja');
  });
  it('multiple choice har altid det rigtige svar blandt mulighederne', () => {
    for (const q of r.filter((x) => x.type === 'valg')) {
      expect(q.valg).toContain(q.svarValg ?? q.svar);
    }
  });
});

describe('lavQuiz', () => {
  it('to runder', () => {
    const q = lavQuiz({ vm: VM, tour: TOUR, sl: SL, pl: PL });
    expect(q.map((x) => x.spoergsmaal.length)).toEqual([10, 10]);
    expect(q[0].titel).toMatch(/Runde 1/);
    expect(q[1].titel).toMatch(/Runde 2/);
  });
});

// PL HAR TO SPIL I SAMME SÆSON. Omkring nytår står begge 'open' — quizzen skal
// handle om efteråret, til det er Afsluttet, og først derefter om foråret.
// Før afhang svaret af games-listens rækkefølge.
describe('aktivtSpil — det levende spil i serien', () => {
  const pl = (id) => GAMES.find((g) => g.id === id);
  it('begge PL-spil åbne: efteråret (laveste order) — uanset listens rækkefølge', () => {
    expect(aktivtSpil([pl('pl2627-foraar'), pl('pl2627-efteraar')], 'pl')).toBe('pl2627-efteraar');
    expect(aktivtSpil([pl('pl2627-efteraar'), pl('pl2627-foraar')], 'pl')).toBe('pl2627-efteraar');
  });
  it('efteråret afsluttet: foråret', () => {
    expect(aktivtSpil([{ ...pl('pl2627-efteraar'), status: 'finished' }, pl('pl2627-foraar')], 'pl')).toBe('pl2627-foraar');
  });
  it('alt afsluttet eller intet med præfikset: null — og Superligaen findes af sit eget præfiks', () => {
    expect(aktivtSpil([{ id: 'pl1', status: 'finished' }], 'pl')).toBeNull();
    expect(aktivtSpil([], 'pl')).toBeNull();
    expect(aktivtSpil(GAMES, 'superliga')).toBe('superliga2627');
  });
  it('uden order (testdata): id-orden som sidste udvej', () => {
    expect(aktivtSpil([{ id: 'pl-b', status: 'open' }, { id: 'pl-a', status: 'open' }], 'pl')).toBe('pl-a');
  });
});
