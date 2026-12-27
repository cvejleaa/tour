#!/usr/bin/env node
// ---------------------------------------------------------------------------
// scripts/foraar-elo.mjs — regn PL-forårets start-Elo af efterårets kampe.
//
// LÆS-KUN mod kilden: ét GET-gennemløb af pulselive v2/matches (samme
// endpoint og samme browser-agtige Origin/Referer som syncProviders.js'
// plAlleKampe — ingen nøgle). Intet skrives i Firestore, aldrig.
//
// BRUG
//   node scripts/foraar-elo.mjs                 # vis Elo efter højeste fulde runde
//   node scripts/foraar-elo.mjs --til-runde 17  # … efter runde 17 (fejler, hvis ufærdig)
//   node scripts/foraar-elo.mjs --til-runde 17 --skriv
//       skriv tallene ind mellem markørerne i src/data/premierLeagueTeams2027Foraar.js
//       — sammen med kommandoen og datoen (CLAUDE.md: «et tal uden kode er en påstand»).
//
// EFTERPRØVNING: tallene skal være 1:1 Elo-fanens seneste kolonne for
// efteråret i produktion efter samme runde (eloCurrent er afrundet på samme
// måde). Afviger de, er en kamp i produktion afgjort anderledes end hos kilden
// (✍️ facit i hånden) — find den, før foråret seedes.
//
// Kernen (rene funktioner) bor i scripts/lib/foraarElo.mjs og er testet mod
// en fixture.
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import {
  kampeTilRunde, hoejesteFuldeRunde, eloEfter, erstatEloBlok,
} from './lib/foraarElo.mjs';
import { PREMIER_LEAGUE_TEAMS_2026 } from '../src/data/premierLeagueTeams2026.js';

const ROD = new URL('..', import.meta.url).pathname;
const MAALFIL = resolve(ROD, 'src/data/premierLeagueTeams2027Foraar.js');
const SDP = 'https://sdp-prem-prod.premier-league-prod.pulselive.com/api/v2/matches?competition=8&season=2026&_limit=100';
const HEADERS = { Origin: 'https://www.premierleague.com', Referer: 'https://www.premierleague.com/' };

const argv = process.argv.slice(2);
const skriv = argv.includes('--skriv');
const i = argv.indexOf('--til-runde');
const oenskeRunde = i >= 0 ? Number(argv[i + 1]) : null;
if (i >= 0 && !(Number.isInteger(oenskeRunde) && oenskeRunde >= 1 && oenskeRunde <= 18)) {
  console.error('--til-runde skal være et helt tal 1-18 (efterårets runder).');
  process.exit(1);
}

async function hentKilde() {
  const alle = [];
  let next = '';
  for (let side = 0; side < 10; side += 1) {
    const res = await fetch(`${SDP}${next ? `&_next=${encodeURIComponent(next)}` : ''}`, { headers: HEADERS });
    if (!res.ok) throw new Error(`pulselive HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.data)) throw new Error('pulselive: svar uden data-liste');
    alle.push(...data.data);
    next = data.pagination?._next || '';
    if (!next) return alle;
  }
  throw new Error('pulselive: mere end 10 sider — cursor i ring?');
}

const program = JSON.parse(readFileSync(resolve(ROD, 'scripts/premier-league-fixtures-2627.json'), 'utf8'));
const fixtures = (Array.isArray(program) ? program : program.fixtures).filter((f) => f.round <= 18);
const kilde = await hentKilde();
const fuld = hoejesteFuldeRunde(fixtures, kilde);
const tilRunde = oenskeRunde ?? fuld;
const { kampe, mangler } = kampeTilRunde(fixtures, kilde, tilRunde);
if (mangler.length) {
  console.error(`Runde 1-${tilRunde} er ikke færdigspillet hos kilden — ${mangler.length} kampe mangler: ${mangler.join(', ')}.`);
  console.error(`Højeste fulde runde lige nu: ${fuld}.`);
  process.exit(1);
}
const elo = eloEfter(PREMIER_LEAGUE_TEAMS_2026, kampe);
console.log(`Kilden: ${kilde.length} kampe. Elo efter runde ${tilRunde} (${kampe.length} kampe):`);
for (const [navn, r] of Object.entries(elo).sort((a, b) => b[1] - a[1])) {
  const start = PREMIER_LEAGUE_TEAMS_2026.find((t) => t.name === navn).elo;
  console.log(`  ${navn.padEnd(26)} ${String(r).padStart(5)}  (august ${start}, ${r - start >= 0 ? '+' : ''}${r - start})`);
}
if (skriv) {
  const kommando = `node scripts/foraar-elo.mjs --til-runde ${tilRunde} --skriv`;
  const dato = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  writeFileSync(MAALFIL, erstatEloBlok(readFileSync(MAALFIL, 'utf8'), elo, { kommando, dato, tilRunde, kampe: kampe.length }));
  console.log(`\nSkrevet til ${MAALFIL}.`);
} else {
  console.log('\nVist — intet skrevet. Tilføj --skriv for at lægge tallene i holdlistefilen.');
}
