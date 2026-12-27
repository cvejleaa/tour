// ---------------------------------------------------------------------------
// Premier League 2026/27 — FORÅR (pl2627-foraar, runde 19-38): hold + start-Elo.
//
// SAMME HOLD som efteråret — farver, trøjer, kortkoder og stadion kommer
// direkte fra PREMIER_LEAGUE_TEAMS_2026, så de to filer aldrig kan drive fra
// hinanden. KUN `elo` er anderledes: foråret starter fra efterårets SLUT-Elo
// (ejerens beslutning 27/12 2026), ikke fra augusts startværdier.
//
// TALLENE ER GENERERET af scripts/foraar-elo.mjs, der kører serverens egen
// gameScoring.levendeElo på efterårets seed-Elo og kildens (pulselive)
// resultater — se blokken nedenfor for præcis kommando, dato og runde.
// Efterårets runde 18 spilles 29.-30/12; tallene efter runde 18 kommer som en
// data-PR (kør kommandoen igen med --til-runde 18) og skrives på spillet med
// seedTeams før første kamp 1/1 20:00Z, efterfulgt af 💰 Ompris
// (docs/drift.md, «PL-foråret»).
//
// PRÆCIS ÉN EKSPORTERET LISTE. seed-football.mjs' loadTeams tager den FØRSTE
// eksporterede liste i modulets (alfabetiske) eksportorden — en fil, der også
// gen-eksporterede PREMIER_LEAGUE_TEAMS_2026, kunne seede augusts Elo
// (kortlægningens H2). seed-filer.test.mjs binder det.
// ---------------------------------------------------------------------------

import { PREMIER_LEAGUE_TEAMS_2026 } from './premierLeagueTeams2026.js';

// <foraar-elo>
// GENERERET af: node scripts/foraar-elo.mjs --til-runde 16 --skriv
// Kørt 2026-12-27 12:55 UTC: Elo efter runde 16 (160 kampe) — gameScoring.levendeElo
// på efterårets seed-Elo og kildens resultater. Ret ikke i hånden: kør kommandoen igen.
const FORAAR_ELO = {
  "Arsenal":                  1695,
  "Manchester City":          1642,
  "Aston Villa":              1566,
  "Manchester United":        1520,
  "Liverpool":                1625,
  "Bournemouth":              1531,
  "Brighton and Hove Albion": 1552,
  "Newcastle United":         1530,
  "Brentford":                1532,
  "Chelsea":                  1571,
  "Nottingham Forest":        1479,
  "Fulham":                   1448,
  "Everton":                  1463,
  "Crystal Palace":           1422,
  "Leeds United":             1516,
  "Tottenham Hotspur":        1540,
  "Sunderland":               1402,
  "Coventry City":            1340,
  "Ipswich Town":             1308,
  "Hull City":                1316,
};
// </foraar-elo>

/** Forårets holdliste: efterårets hold med efterårets slut-Elo. */
export const PREMIER_LEAGUE_TEAMS_2027_FORAAR = PREMIER_LEAGUE_TEAMS_2026.map((t) => {
  if (!Number.isInteger(FORAAR_ELO[t.name])) throw new Error(`premierLeagueTeams2027Foraar: ingen forårs-Elo for ${t.name}`);
  return { ...t, elo: FORAAR_ELO[t.name] };
});
