// ---------------------------------------------------------------------------
// scripts/lib/foraarElo.mjs — FORÅRETS START-ELO, regnet af efterårets kampe.
//
// PL-foråret (pl2627-foraar) fortsætter fra efterårets slut-Elo (ejerens
// beslutning 27/12 2026). Tallet findes i produktion som
// games/pl2627-efteraar.eloCurrent — men «et tal uden kode er en påstand»
// (CLAUDE.md), og produktionsnøglen ligger ikke i repoet. Derfor regnes det
// HER, af præcis den funktion, serveren selv bruger (gameScoring.levendeElo,
// eksporteret), på:
//   · efterårets seed-Elo (src/data/premierLeagueTeams2026.js — teamsVagt har
//     afvist enhver elo-ændring på efteråret, så filen ER produktionens seed),
//   · kildens FAKTISKE resultater for runde 1..N (pulselive v2/matches — samme
//     kilde, efterårets facit er synket fra), med
//   · kildens faktiske kickoff som rækkefølge (levendeElo sorterer på kickoff;
//     kampprogrammets standard-slots fra august er forkerte fra runde 6).
// Navne og runder kommer fra kampprogrammet (scripts/premier-league-fixtures-
// 2627.json — samme fil, kampene er seedet fra), koblet på kildens matchId.
//
// Kun rene funktioner her — kaldet mod kilden og skrivningen af filen bor i
// scripts/foraar-elo.mjs. Testet mod en fixture i foraarElo.test.mjs.
// ---------------------------------------------------------------------------

import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { levendeElo } = require('../../functions-platform/gameScoring.js');
const { sportProfil } = require('../../functions-platform/superligaScoring.js');
const { londonTilUtcMs } = require('../../functions-platform/seedFootball.js');

/** Kildens matchId — halen af vores dokument-id `r{runde}-{matchId}`. */
export function matchIdAf(fixtureId) {
  const s = String(fixtureId);
  return s.slice(s.lastIndexOf('-') + 1);
}

/** Er kildens kamp færdigspillet med et brugbart resultat? */
export function erFaerdig(k) {
  return String(k?.period ?? '').trim().toLowerCase() === 'fulltime'
    && Number.isFinite(k?.homeTeam?.score) && Number.isFinite(k?.awayTeam?.score);
}

/**
 * Programmets kampe i runde 1..tilRunde med kildens resultat og kickoff.
 * @param {Array<{id:string, round:number, home:string, away:string}>} fixtures
 * @param {Array<object>} kildeKampe  pulselive v2/matches-rækker
 * @returns {{kampe:Array<object>, mangler:string[]}}  mangler: programkampe i
 *   intervallet uden et færdigt resultat hos kilden
 */
export function kampeTilRunde(fixtures, kildeKampe, tilRunde) {
  const kilde = new Map((kildeKampe || []).map((k) => [String(k.matchId), k]));
  const kampe = [];
  const mangler = [];
  for (const f of fixtures || []) {
    if (!(f.round >= 1 && f.round <= tilRunde)) continue;
    const k = kilde.get(matchIdAf(f.id));
    if (!erFaerdig(k)) { mangler.push(f.id); continue; }
    kampe.push({
      id: f.id,
      round: f.round,
      home: f.home,
      away: f.away,
      homeGoals: k.homeTeam.score,
      awayGoals: k.awayTeam.score,
      kickoff: londonTilUtcMs(k.kickoff),
    });
  }
  return { kampe, mangler };
}

/**
 * Den højeste runde N, hvor ALLE programkampe i runde 1..N er færdigspillet
 * hos kilden. 0, hvis runde 1 ikke er.
 */
export function hoejesteFuldeRunde(fixtures, kildeKampe) {
  const runder = [...new Set((fixtures || []).map((f) => f.round))].sort((a, b) => a - b);
  let n = 0;
  for (const r of runder) {
    if (r !== n + 1) break;
    if (kampeTilRunde(fixtures.filter((f) => f.round === r), kildeKampe, r).mangler.length) break;
    n = r;
  }
  return n;
}

/**
 * Elo efter kampene — levendeElo fra serveren, afrundet som eloCurrent.
 * @returns {Record<string, number>} holdnavn → rating (heltal)
 */
export function eloEfter(teams, kampe) {
  const { elo } = levendeElo(teams, kampe, sportProfil({}));
  const ud = {};
  for (const t of teams) ud[t.name] = Math.round(elo.get(t.name));
  return ud;
}

const START = '// <foraar-elo>';
const SLUT = '// </foraar-elo>';

/**
 * Erstat blokken mellem markørerne i holdlistefilen med nye tal og en
 * kommentar, der siger præcis, hvordan de blev regnet.
 * @param {string} kilde  filens tekst
 * @param {Record<string, number>} elo
 * @param {{kommando:string, dato:string, tilRunde:number, kampe:number}} meta
 */
export function erstatEloBlok(kilde, elo, meta) {
  const a = kilde.indexOf(START);
  const b = kilde.indexOf(SLUT);
  if (a < 0 || b < a) throw new Error(`fandt ikke markørerne ${START} … ${SLUT}`);
  const navne = Object.keys(elo);
  const bredde = Math.max(...navne.map((n) => JSON.stringify(n).length));
  const linjer = [
    START,
    `// GENERERET af: ${meta.kommando}`,
    `// Kørt ${meta.dato}: Elo efter runde ${meta.tilRunde} (${meta.kampe} kampe) — gameScoring.levendeElo`,
    '// på efterårets seed-Elo og kildens resultater. Ret ikke i hånden: kør kommandoen igen.',
    'const FORAAR_ELO = {',
    ...navne.map((n) => `  ${`${JSON.stringify(n)}:`.padEnd(bredde + 1)} ${elo[n]},`),
    '};',
    '',
  ];
  return kilde.slice(0, a) + linjer.join('\n') + kilde.slice(b);
}
