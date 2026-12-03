// Dame-EM 2026's holdfil — samme krav som herre-VM 2027's (se
// haandboldVm2027Hold.test.js): koder skrevet ud, farver MÅLT i holdets eget
// flag, og hvert hold i programmet findes her.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HAANDBOLD_EM2026_DAMER_HOLD as HOLD } from './haandboldEm2026DamerHold';
import { holdForKode } from './haandboldVm2027Hold';
import { alleHarLandeflag } from '../features/games/football/landeflagKoder';
import { KULOER_GULV } from '../lib/accentTema';
import { holdStartElo, damerParametre, VAERT_EM2026_DAMER } from '../../scripts/lib/haandboldMaaling.mjs';
import { SPORT_PROFILER } from '../lib/superligaScoring';

const PROGRAM = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/haandbold-em2026-damer-program.json'), 'utf8'));

describe('dame-EM 2026: de 24 hold', () => {
  it('præcis 24 hold med entydige navne, kortkoder og kildekoder', () => {
    expect(HOLD).toHaveLength(24);
    for (const felt of ['name', 'short', 'hbKode', 'ihfNavn', 'iso2']) {
      expect(new Set(HOLD.map((t) => t[felt])).size, felt).toBe(24);
    }
  });

  it('kode → dansk navn → flag for alle 24 (skrevet ud, så et ombytte er rødt)', () => {
    expect(HOLD.map((t) => `${t.hbKode} ${t.name} ${t.iso2}`)).toEqual([
      'SLO Slovenien si', 'ISL Island is', 'HUN Ungarn hu', 'MNE Montenegro me',
      'SUI Schweiz ch', 'MKD Nordmakedonien mk', 'NOR Norge no', 'ROU Rumænien ro',
      'TUR Tyrkiet tr', 'GRE Grækenland gr', 'DEN Danmark dk', 'ESP Spanien es',
      'AUT Østrig at', 'CRO Kroatien hr', 'NED Holland nl', 'CZE Tjekkiet cz',
      'FRA Frankrig fr', 'POL Polen pl', 'FRO Færøerne fo', 'UKR Ukraine ua',
      'SWE Sverige se', 'GER Tyskland de', 'SVK Slovakiet sk', 'SRB Serbien rs',
    ]);
    for (const t of HOLD) expect(t.short, t.name).toBe(t.hbKode);
  });

  it('hvert hold i programmet findes i holdfilen, og alle 24 spiller tre kampe', () => {
    const kampe = new Map();
    for (const k of PROGRAM.fixtures) for (const n of [k.home, k.away]) kampe.set(n, (kampe.get(n) || 0) + 1);
    expect([...kampe.keys()].sort()).toEqual(HOLD.map((t) => t.name).sort());
    expect([...kampe.values()].every((n) => n === 3)).toBe(true);
    expect(holdForKode('DEN', HOLD).name).toBe('Danmark');
    expect(holdForKode('XYZ', HOLD)).toBeNull();
  });

  it('hele holdlisten har landeflag', () => {
    expect(alleHarLandeflag(HOLD)).toBe(true);
  });

  it('ingen venue, thirdColor eller troejer (flag-spil på neutral bane)', () => {
    for (const t of HOLD) {
      expect(t.venue, t.name).toBeUndefined();
      expect(t.thirdColor, t.name).toBeUndefined();
      expect(t.troejer, t.name).toBeUndefined();
    }
  });
});

// Farverne er MÅLT i flagfilerne — en farve skrevet fra hukommelsen er rød.
const FLAG_DIR = resolve(process.cwd(), 'node_modules/flag-icons/flags/4x3');
function flagFarver(iso2) {
  const svg = readFileSync(resolve(FLAG_DIR, `${iso2}.svg`), 'utf8');
  // Navngivne farver, flagene bruger: rød (Schweiz), guld (Ukraine).
  const NAVNE = { red: '#FF0000', white: '#FFFFFF', black: '#000000', gold: '#FFD700' };
  const ud = new Set();
  for (const [, v] of svg.matchAll(/fill="([^"]+)"/g)) {
    if (NAVNE[v]) { ud.add(NAVNE[v]); continue; }
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
    if (!m) continue;
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    ud.add(`#${h.toUpperCase()}`);
  }
  return ud;
}
function kuloer(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return Math.max(r, g, b) - Math.min(r, g, b);
}

describe('dame-EM 2026: landefarverne', () => {
  it('color og awayColor er #RRGGBB, forskellige og står i holdets eget flag', () => {
    const forkerte = [];
    for (const t of HOLD) {
      expect(t.color, t.name).toMatch(/^#[0-9A-F]{6}$/);
      expect(t.awayColor, t.name).toMatch(/^#[0-9A-F]{6}$/);
      expect(t.color, t.name).not.toBe(t.awayColor);
      const f = flagFarver(t.iso2);
      for (const [felt, v] of [['color', t.color], ['awayColor', t.awayColor]]) if (!f.has(v)) forkerte.push(`${t.name} ${felt} ${v}`);
    }
    expect(forkerte).toEqual([]);
  });

  it('color har kulør nok til at tone en side (ring = tema)', () => {
    for (const t of HOLD) expect(kuloer(t.color), t.name).toBeGreaterThanOrEqual(KULOER_GULV);
  });
});

// MÅLT, IKKE HÅNDRETTET: hvert tal er holdStartElo på damehistorikken med
// damerParametre (scripts/maal-haandbold-damer.mjs). Et håndrettet tal er rødt.

describe('dame-EM 2026: start-Elo er målingen', () => {
  const H = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/haandbold-historik-damer.json'), 'utf8'));
  const maalt = holdStartElo(H, HOLD, damerParametre(SPORT_PROFILER.haandbold), { vaerterNu: VAERT_EM2026_DAMER });

  it('hvert holds elo er målingens tal', () => {
    expect(HOLD.map((t) => [t.hbKode, t.elo])).toEqual(maalt.map((x) => [x.kode, x.elo]));
  });

  it('værterne er præcis de fem, og de har +25', () => {
    expect([...VAERT_EM2026_DAMER].sort()).toEqual(['CZE', 'POL', 'ROU', 'SVK', 'TUR']);
    expect(maalt.filter((x) => x.vaert).map((x) => [x.kode, x.vaert])).toEqual([['ROU', 25], ['TUR', 25], ['CZE', 25], ['POL', 25], ['SVK', 25]]);
  });

  it('kun Grækenland mangler historik (nyStart 1150) — og ingen står på skalaens nulpunkt 1500', () => {
    expect(maalt.filter((x) => !x.harHistorik).map((x) => [x.kode, x.elo])).toEqual([['GRE', 1150]]);
    expect(HOLD.some((t) => t.elo === 1500)).toBe(false);
  });

  // DELMÅLINGEN er synlig i data: historikken har 7 af damernes 8
  // turneringer. Når kvinde-VM 2025 kommer med, skal denne test vendes —
  // bevidst, sammen med tallene.
  it('historikken er (endnu) en delmåling uden kvinde-VM 2025', () => {
    expect(H.turneringer).toEqual(['kem2018', 'kvm2019', 'kem2020', 'kvm2021', 'kem2022', 'kvm2023', 'kem2024']);
  });
});
