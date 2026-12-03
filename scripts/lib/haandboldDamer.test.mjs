// Damerne (dame-EM 2026's start-Elo): parseHold læser {{hbw|…}}/{{hbw-rt|…}},
// de ordrette rettelser (anvendRettelser), TURNERINGER_DAMER, og at koerElo
// regner damekampene med DAMERNES værter og opvarmning — ikke herrernes.
import { describe, it, expect } from 'vitest';
import { parseHold } from './wikiHandball.mjs';
import {
  TURNERINGER, TURNERINGER_DAMER, HISTORIKKER, anvendRettelser, udtraekKampe,
} from './haandboldHistorik.mjs';
import {
  koerElo, holdStartElo, damerParametre, valgteParametre, OPVARMNING_DAMER, VAERTER_DAMER, VAERT_EM2026_DAMER,
  STARTMETODE,
} from './haandboldMaaling.mjs';
import { SPORT_PROFILER } from '../../src/lib/superligaScoring.js';

describe('parseHold: damesidernes skabeloner', () => {
  it('{{hbw|KODE}} og {{hbw-rt|KODE}} giver koden', () => {
    expect(parseHold('{{hbw|NOR}}')).toEqual({ kode: 'NOR' });
    expect(parseHold('{{hbw-rt|DEN}}')).toEqual({ kode: 'DEN' });
    expect(parseHold(' {{ hbw | FRO | name=X }} ')).toEqual({ kode: 'FRO' });
  });
  it('kun præcis hbw og hbw-rt — en ukendt variant kaster stadig', () => {
    expect(() => parseHold('{{hbwx|NOR}}')).toThrow(/hverken/);
    expect(() => parseHold('{{hbw-lt|NOR}}')).toThrow(/hverken/);
  });
});

const RHF = "[[Russia women's national handball team|Russian Handball Federation]]";

describe('anvendRettelser: ordret, med antal', () => {
  const r = [{ fra: RHF, til: '{{hbw|RUS}}', gange: 2 }];
  it('erstatter hver forekomst og melder antallet', () => {
    const ud = anvendRettelser(`a ${RHF} b ${RHF} c`, r, 'kvm2021');
    expect(ud.tekst).toBe('a {{hbw|RUS}} b {{hbw|RUS}} c');
    expect(ud.rettet).toEqual([{ fra: RHF, til: '{{hbw|RUS}}', gange: 2 }]);
  });
  it('et andet antal på siden KASTER — også nul (siden har ændret sig)', () => {
    expect(() => anvendRettelser(`a ${RHF}`, r, 'kvm2021')).toThrow('kvm2021: rettelsen «[[Russia women');
    expect(() => anvendRettelser(`a ${RHF}`, r, 'kvm2021')).toThrow('står 1 gang(e) på siden, ikke 2');
    expect(() => anvendRettelser('intet', r, 'kvm2021')).toThrow('står 0 gang(e)');
    expect(() => anvendRettelser(`${RHF}${RHF}${RHF}`, r, 'x')).toThrow('står 3 gang(e)');
  });
  it('ingen rettelser: teksten urørt', () => {
    expect(anvendRettelser('abc')).toEqual({ tekst: 'abc', rettet: [] });
  });
});

describe('TURNERINGER_DAMER', () => {
  it('otte slutrunder i kronologisk orden; nøglerne kan ikke forveksles med herrernes', () => {
    expect(TURNERINGER_DAMER.map((t) => t.noegle))
      .toEqual(['kem2018', 'kvm2019', 'kem2020', 'kvm2021', 'kem2022', 'kvm2023', 'kem2024', 'kvm2025']);
    const herrer = new Set(TURNERINGER.map((t) => t.noegle));
    expect(TURNERINGER_DAMER.filter((t) => herrer.has(t.noegle))).toEqual([]);
    for (const t of TURNERINGER_DAMER) expect(t.titel).toMatch(/^20\d\d (World|European) Women's Handball Championship$/);
  });
  it('16-holds-EM\'erne (47 kampe) har et gulv under 47; resten bruger standarden', () => {
    expect(TURNERINGER_DAMER.filter((t) => t.minSpillede).map((t) => [t.noegle, t.minSpillede]))
      .toEqual([['kem2018', 40], ['kem2020', 40], ['kem2022', 40]]);
  });
  it('HISTORIKKER: herrernes fil er urørt, damernes er sin egen', () => {
    expect(HISTORIKKER.herrer.fil).toBe('haandbold-historik.json');
    expect(HISTORIKKER.damer.fil).toBe('haandbold-historik-damer.json');
    expect(HISTORIKKER.herrer.turneringer).toBe(TURNERINGER);
    expect(HISTORIKKER.damer.turneringer).toBe(TURNERINGER_DAMER);
  });
  it('kvm2021: RHF er RUS i kampene, og infoboksens udtryk giver kamptallet', () => {
    const t = TURNERINGER_DAMER.find((x) => x.noegle === 'kvm2021');
    const boks = (i, h, u) => `{{handballbox\n|date=${(i % 15) + 1} December 2021\n|time=18:00\n|team1=${h}\n|score=30–${20 + (i % 9)}\n|team2=${u}\n|HT=15–10\n}}\n`;
    const side = `{{Infobox International Handball Competition\n| matches = {{#expr: 108 - 3}}\n}}\n== Groups ==\n`
      + Array.from({ length: 105 }, (_, i) => (i < 13 ? boks(i, '{{hbw-rt|NOR}}', RHF) : boks(i, '{{hbw-rt|DEN}}', '{{hbw|NOR}}'))).join('');
    const r = udtraekKampe(side, 'kvm2021', { rettelser: t.rettelser });
    expect(r.infoboksKampe).toBe(105);
    expect(r.kampe).toHaveLength(105);
    expect(r.kampe.filter((k) => k.ude === 'RUS')).toHaveLength(13);
    expect(r.afviste).toEqual([]);
    expect(r.rettet.map((x) => x.gange)).toEqual([13, 1]);
  });
});

describe('damernes Elo: egne værter og opvarmning, herrernes parametre', () => {
  const P = damerParametre(SPORT_PROFILER.haandbold);
  it('parametrene ER herrernes (antagelsen) — kun opvarmning og værter er damernes', () => {
    const { opvarmning, vaerter, ...rest } = P;
    expect(rest).toEqual(valgteParametre(SPORT_PROFILER.haandbold));
    expect(rest).toEqual({ k: SPORT_PROFILER.haandbold.elo.K, ...STARTMETODE });
    expect(opvarmning).toEqual(['kem2018', 'kvm2019']);
    expect(OPVARMNING_DAMER).toEqual(TURNERINGER_DAMER.slice(0, 2).map((t) => t.noegle));
    expect(vaerter).toBe(VAERTER_DAMER);
    expect(Object.keys(VAERTER_DAMER)).toEqual(TURNERINGER_DAMER.map((t) => t.noegle));
    expect(VAERTER_DAMER.kvm2025).toEqual(['GER', 'NED']);
    expect(VAERT_EM2026_DAMER).toEqual(['CZE', 'POL', 'ROU', 'SVK', 'TUR']);
  });

  const kamp = (turnering, hjemme, ude, h, u, dato = '2018-12-01') => ({ turnering, dato, tid: '18:00', sektion: 'G', hjemme, ude, efter60: { h, u } });
  it('koerElo bruger p.vaerter: FRA er vært i kem2018 (damer), ikke i herrernes tabel', () => {
    const k = [kamp('kem2018', 'FRA', 'NOR', 25, 25)];
    expect(koerElo(k, P).obs[0].hfa).toBe(P.vaert);
    expect(koerElo(k, valgteParametre(SPORT_PROFILER.haandbold)).obs[0].hfa).toBe(0);
  });
  it('holdStartElo med vaerterNu: værtsfordelen på dame-EM 2026\'s værter, nyStart uden historik', () => {
    const h = { turneringer: ['kem2018', 'kvm2019'], kampe: [kamp('kem2018', 'POL', 'NOR', 30, 20), kamp('kvm2019', 'DEN', 'POL', 20, 20, '2019-12-01')] };
    const hold = [{ hbKode: 'POL', name: 'Polen' }, { hbKode: 'NOR', name: 'Norge' }, { hbKode: 'GRE', name: 'Grækenland' }];
    const st = koerElo(h.kampe, P).ratings;
    const [pol, nor, gre] = holdStartElo(h, hold, P, { vaerterNu: VAERT_EM2026_DAMER });
    expect(pol.elo).toBe(Math.round(st.get('POL')) + 25);
    expect(nor.elo).toBe(Math.round(st.get('NOR')));
    expect(gre).toMatchObject({ harHistorik: false, elo: STARTMETODE.nyStart });
    // Uden vaerterNu: herrernes (GER) — Polen får intet.
    expect(holdStartElo(h, hold, P)[0].elo).toBe(Math.round(st.get('POL')));
  });
});
