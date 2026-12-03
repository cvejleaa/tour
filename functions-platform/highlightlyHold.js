'use strict';
// ---------------------------------------------------------------------------
// functions-platform/highlightlyHold.js — Highlightlys HOLD-ID → vores hbKode.
//
// Kampene kobles på hold-ID, ALDRIG på navnet. Highlightly kalder Montenegro
// «RK Montenegro Women» (klub-præfiks på et landshold) og Tjekkiet «Czech
// Republic Women»; et navneopslag ville tavst miste de kampe — og en kamp uden
// kobling får aldrig facit fra synken.
//
// Tabellen er PINNET, ikke slået op: ID'erne er aflæst 3/12 2026 af
// /matches?leagueId=113967&date=2026-12-0{3,4,5} (3/12 fra ejerens prøve,
// 4/12 og 5/12 står i fixtures/highlightly-2026-12-0{4,5}.json). Testen
// (highlightly.test.js) binder den til PRÆCIS de 24 hbKoder i
// src/data/haandboldEm2026DamerHold.js og opløser hver fixture-kamp til en
// kamp i programmet med identisk kickoff.
//
// Et hold, der mangler her (fx en pladsholder for et knockout-hold, kilden
// ikke kender endnu), springes over af provideren — kampen bliver stående
// uden facit, og strandet-alarmen melder den. Det er den sikre retning.
// ---------------------------------------------------------------------------

/** Dame-EM 2026 (Highlightly liga 113967, «season» 2025). */
const HIGHLIGHTLY_HOLD_HEM2026 = Object.freeze({
  // Gruppe A
  1912981: 'SLO', // Slovenia Women
  1895961: 'ISL', // Iceland Women
  1895110: 'HUN', // Hungary Women
  1911279: 'MNE', // RK Montenegro Women
  // Gruppe B
  1908726: 'SUI', // Switzerland Women
  1912130: 'MKD', // North Macedonia Women
  193110: 'NOR', // Norway Women
  193961: 'ROU', // Romania Women
  // Gruppe C
  1909577: 'TUR', // Turkey Women
  1894259: 'GRE', // Greece Women
  191408: 'DEN', // Denmark Women
  1907024: 'ESP', // Spain Women
  // Gruppe D
  1886600: 'AUT', // Austria Women
  1889153: 'CRO', // Croatia Women
  1901918: 'NED', // Netherlands Women
  1890855: 'CZE', // Czech Republic Women
  // Gruppe E
  192259: 'FRA', // France Women
  1902769: 'POL', // Poland Women
  1891706: 'FRO', // Faroe Islands Women
  1910428: 'UKR', // Ukraine Women
  // Gruppe F
  1907875: 'SWE', // Sweden Women
  1893408: 'GER', // Germany Women
  1906173: 'SVK', // Slovakia Women
  1905322: 'SRB', // Serbia Women
});

module.exports = { HIGHLIGHTLY_HOLD_HEM2026 };
