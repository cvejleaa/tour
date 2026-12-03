// ---------------------------------------------------------------------------
// scripts/maal-haandbold-damer.mjs — start-Elo for dame-EM 2026's 24 hold,
// MÅLT med præcis samme metode som herre-VM 2027's hold (feltet `elo` i
// src/data/haandboldVm2027Hold.js; scripts/maal-haandbold.mjs afsnit 7):
// Elo efter ALLE kampe i scripts/haandbold-historik-damer.json (kvinde-EM
// 2018-2024 og kvinde-VM 2019-2025, stillingen efter 60 min) med
// holdStartElo fra scripts/lib/haandboldMaaling.mjs.
//
// ANTAGELSE, IKKE MÅLING: parametrene er HERRERNES kalibrerede — profilens K
// og STARTMETODE (kOpvarmning, carry, nyStart, vaert) — uændret
// (damerParametre). Der var ikke tid til at kalibrere på damekampene, før
// dame-EM 2026 startede 3/12 2026. Damernes egne er kun opvarmningen (de to
// første turneringer, som hos herrerne) og værterne pr. turnering.
//
// Hold uden kampe i historikken får STARTMETODE.nyStart (står i noten).
// Værtsfordelen (+STARTMETODE.vaert) lægges på dame-EM 2026's fem værter
// (VAERT_EM2026_DAMER; ejerens beslutning 3/12 2026, samme som Tyskland for
// herrerne).
//
// Skriver intet. Printer tabellen, så tallet kan efterprøves.
//
// BRUG:
//   node scripts/maal-haandbold-damer.mjs
//   node scripts/maal-haandbold-damer.mjs --historik /sti/til/delmaaling.json   # fx uden én turnering
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScriptArgs } from './lib/wikiHent.mjs';
import { TURNERINGER_DAMER } from './lib/haandboldHistorik.mjs';
import { holdStartElo, damerParametre, VAERT_EM2026_DAMER } from './lib/haandboldMaaling.mjs';
import { SPORT_PROFILER } from '../src/lib/superligaScoring.js';

/** Dame-EM 2026's 24 hold: Wikipedias {{hbw|KODE}} og gruppen. */
const DAME_EM2026_HOLD = [
  ['A', 'SLO', 'Slovenien'], ['A', 'ISL', 'Island'], ['A', 'HUN', 'Ungarn'], ['A', 'MNE', 'Montenegro'],
  ['B', 'SUI', 'Schweiz'], ['B', 'MKD', 'Nordmakedonien'], ['B', 'NOR', 'Norge'], ['B', 'ROU', 'Rumænien'],
  ['C', 'TUR', 'Tyrkiet'], ['C', 'GRE', 'Grækenland'], ['C', 'DEN', 'Danmark'], ['C', 'ESP', 'Spanien'],
  ['D', 'AUT', 'Østrig'], ['D', 'CRO', 'Kroatien'], ['D', 'NED', 'Holland'], ['D', 'CZE', 'Tjekkiet'],
  ['E', 'FRA', 'Frankrig'], ['E', 'POL', 'Polen'], ['E', 'FRO', 'Færøerne'], ['E', 'UKR', 'Ukraine'],
  ['F', 'SWE', 'Sverige'], ['F', 'GER', 'Tyskland'], ['F', 'SVK', 'Slovakiet'], ['F', 'SRB', 'Serbien'],
].map(([gruppe, hbKode, name]) => ({ gruppe, hbKode, name }));

const args = parseScriptArgs(process.argv.slice(2), { vaerdier: ['historik'] });
const sti = args.historik
  ? resolve(process.cwd(), args.historik)
  : new URL('./haandbold-historik-damer.json', import.meta.url);
if (!existsSync(sti)) {
  console.error(`\n⚠️  ${sti instanceof URL ? sti.pathname : sti} findes ikke. Byg den med `
    + '`node scripts/haandbold-historik.mjs --damer --skriv` (alle otte), eller giv en delmåling med --historik.\n');
  process.exit(1);
}
const HISTORIK = JSON.parse(readFileSync(sti, 'utf8'));
const p = damerParametre(SPORT_PROFILER.haandbold);

// ALT ELLER INTET, også her: en delmåling må ikke ligne en fuld.
const forventet = TURNERINGER_DAMER.map((t) => t.noegle);
const mangler = forventet.filter((n) => !HISTORIK.turneringer.includes(n));
const ukendte = HISTORIK.turneringer.filter((n) => !forventet.includes(n));
if (ukendte.length) throw new Error(`historikken har turneringer, der ikke er damernes: ${ukendte.join(', ')} — forkert fil?`);
if (mangler.length) {
  console.log(`⚠️  DELMÅLING — historikken mangler ${mangler.join(', ')}. Tallene nedenfor er IKKE den fulde måling.\n`);
}

const hold = holdStartElo(HISTORIK, DAME_EM2026_HOLD, p, { vaerterNu: VAERT_EM2026_DAMER });
const gruppe = new Map(DAME_EM2026_HOLD.map((t) => [t.hbKode, t.gruppe]));

console.log(`Dame-EM 2026 — start-Elo efter ${HISTORIK.kampe.length} kampe (${HISTORIK.turneringer.join(', ')})`);
console.log(`Parametre (HERRERNES, uændret — antagelse): K ${p.k} · K-opvarmning ${p.kOpvarmning} (${p.opvarmning.join(', ')}) · `
  + `carry ${p.carry} · nyStart ${p.nyStart} · vært ${p.vaert}`);
console.log(`Værter, dame-EM 2026 (+${p.vaert}): ${VAERT_EM2026_DAMER.join(', ')}\n`);
console.log('gr  kode  hold              målt  inkl.vært  kampe  sidst    note');
for (const h of [...hold].sort((a, b) => b.elo - a.elo || a.kode.localeCompare(b.kode))) {
  const maalt = h.harHistorik ? h.elo - h.vaert : null;
  const note = [!h.harHistorik ? `ingen historik → nyStart ${p.nyStart}` : '', h.vaert ? `vært +${h.vaert}` : ''].filter(Boolean).join(' · ');
  console.log(`${gruppe.get(h.kode)}   ${h.kode}   ${h.navn.padEnd(16)}${String(maalt ?? '—').padStart(5)}  ${String(h.elo).padStart(9)}  `
    + `${String(h.kampe).padStart(5)}  ${h.sidst.padEnd(7)}  ${note}`);
}
const uden = hold.filter((h) => !h.harHistorik).map((h) => h.kode);
console.log(`\nUden historik (nyStart ${p.nyStart}): ${uden.length ? uden.join(', ') : 'ingen'}`);
