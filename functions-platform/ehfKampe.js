'use strict';
// ---------------------------------------------------------------------------
// functions-platform/ehfKampe.js — EHF-tickerens KAMP-ID'ER for dame-EM 2026.
//
// Tickeren (ticker.ehf.eu) har intet kampprogram — den svarer kun på ét
// kamp-id ad gangen. Id'erne for den indledende runde er PINNET her:
// 24 aflæst af ejerens browser-HAR fra eurohandball.com 3/12 2026 og alle 36
// efterprøvet samme aften mod tickerens eget lineup (koder + kickoff) — men
// påstanden holdt ikke for kickoff: 033 (Sverige–Slovakiet) stod til 19:30Z
// her og i programmet (Wikipedia), mens tickeren sagde 14:30Z, og kampen blev
// spillet dér (6/12 2026). Rettet til tickerens tid — i programmet som en
// navngiven rettelse (scripts/lib/haandboldProgram.mjs: rettelser). Siden da
// retter den daglige kickoff-synk dokumenternes tider fra tickeren. Testen
// (ehf.test.js) binder tabellen til PRÆCIS de 36 kampe i
// scripts/haandbold-em2026-damer-program.json — par, retning og kickoff.
//
// Mønstret er `202612010101NNN`, seks pr. gruppe (A 001-006 … F 031-036).
// Hovedrunde og knockout har ingen id endnu (037 svarer tomt 3/12); dem
// finder provideren selv ved OPDAGELSE (ehf.js: OPDAG_FRA..OPDAG_TIL) og
// godtager kun et id, hvis tickerens lineup har kampens par og et kickoff
// højst 36 t fra dokumentets. Et pinnet id efterprøves på samme måde ved
// HVERT kald — tabellen kan derfor aldrig alene skrive et facit.
//
// Koderne er vores hbKoder (EHF skriver Færøerne FAR — se ehf.js EHF_KODE).
// ---------------------------------------------------------------------------

/** EHF-id → ['HJEM-UDE' (hbKoder), kickoff UTC]. */
const EHF_KAMPE_HEM2026 = Object.freeze({
  // Gruppe A
  '202612010101001': ['SLO-ISL', '2026-12-03T16:30:00Z'],
  '202612010101002': ['HUN-MNE', '2026-12-03T19:00:00Z'],
  '202612010101003': ['HUN-SLO', '2026-12-05T19:00:00Z'],
  '202612010101004': ['MNE-ISL', '2026-12-05T16:30:00Z'],
  '202612010101005': ['ISL-HUN', '2026-12-07T19:00:00Z'],
  '202612010101006': ['SLO-MNE', '2026-12-07T16:30:00Z'],
  // Gruppe B
  '202612010101007': ['SUI-MKD', '2026-12-04T16:30:00Z'],
  '202612010101008': ['NOR-ROU', '2026-12-04T19:00:00Z'],
  '202612010101009': ['NOR-SUI', '2026-12-06T19:00:00Z'],
  '202612010101010': ['ROU-MKD', '2026-12-06T16:30:00Z'],
  '202612010101011': ['MKD-NOR', '2026-12-08T19:00:00Z'],
  '202612010101012': ['SUI-ROU', '2026-12-08T16:30:00Z'],
  // Gruppe C
  '202612010101013': ['TUR-GRE', '2026-12-03T15:30:00Z'],
  '202612010101014': ['DEN-ESP', '2026-12-03T18:00:00Z'],
  '202612010101015': ['DEN-TUR', '2026-12-05T18:00:00Z'],
  '202612010101016': ['ESP-GRE', '2026-12-05T15:30:00Z'],
  '202612010101017': ['GRE-DEN', '2026-12-07T18:00:00Z'],
  '202612010101018': ['TUR-ESP', '2026-12-07T15:30:00Z'],
  // Gruppe D
  '202612010101019': ['AUT-CRO', '2026-12-04T17:00:00Z'],
  '202612010101020': ['NED-CZE', '2026-12-04T19:30:00Z'],
  '202612010101021': ['NED-AUT', '2026-12-06T19:30:00Z'],
  '202612010101022': ['CZE-CRO', '2026-12-06T17:00:00Z'],
  '202612010101023': ['CRO-NED', '2026-12-08T19:30:00Z'],
  '202612010101024': ['AUT-CZE', '2026-12-08T17:00:00Z'],
  // Gruppe E
  '202612010101025': ['FRO-UKR', '2026-12-05T19:30:00Z'],
  '202612010101026': ['FRA-POL', '2026-12-05T17:00:00Z'],
  '202612010101027': ['FRA-FRO', '2026-12-07T19:30:00Z'],
  '202612010101028': ['POL-UKR', '2026-12-07T17:00:00Z'],
  '202612010101029': ['UKR-FRA', '2026-12-09T19:30:00Z'],
  '202612010101030': ['FRO-POL', '2026-12-09T17:00:00Z'],
  // Gruppe F
  '202612010101031': ['SVK-SRB', '2026-12-04T19:30:00Z'],
  '202612010101032': ['SWE-GER', '2026-12-04T17:00:00Z'],
  '202612010101033': ['SWE-SVK', '2026-12-06T14:30:00Z'], // rettet 6/12 2026 (tickeren; se ovenfor)
  '202612010101034': ['GER-SRB', '2026-12-06T17:00:00Z'],
  '202612010101035': ['SRB-SWE', '2026-12-08T19:30:00Z'],
  '202612010101036': ['SVK-GER', '2026-12-08T17:00:00Z'],
});

// ---------------------------------------------------------------------------
// FASE-KATALOGET — hvilke id'er «📋 Hent fra EHF» (📥-panelet) spørger om,
// pr. SPIL og pr. fase i spillets kalender (scripts/games.mjs: faser).
//
// NØGLET PÅ SPILLET, ikke på provideren (QC på planen, 10/12 2026): id'erne
// og præfikset 202612010101 gælder kun dame-EM 2026. Et kommende EHF-spil
// (herre-EM) må ikke arve knappen og spørge om dame-EM's id'er — det er
// proxy-fælden. Klientens gate (spilEvner.js FASEKAMP_KILDE_SPIL) er
// paritetstestet mod nøglerne her.
//
// FASENAVNET ER PINNET PR. ID (QC, blokerende): datoen kan ikke skille
// kampen om 5. pladsen fra semifinalerne — alle tre ligger fre 18/12 i runde
// 15. Svarer EHF med et andet `lineup.comp.phase.name` end det pinnede, giver
// id'et INTET forslag, kun en melding (fail-closed): har EHF nummereret om,
// foreslås kampen om 5. pladsen aldrig som en semifinale.
//
// KAMPEN OM 5. PLADSEN (063, «Placement Match 5/6») hentes MED MÆRKET (ejeren
// 3/12 2026: «lad den være med i den runde»). Den står under Semifinaler,
// fordi den ligger i semifinalernes runde, og bærer placeringen som tredje
// felt — forslaget får `placeringskamp: 5`, og serveren skriver mærket på
// kampen (faseKampe.js V13), så 🏆 Semifinalisterne ser bort fra den. Med
// 📋 kommer mærket fra kilden, ikke fra et menneske: det bedste net mod et
// forkert mærke.
//
// Efterprøvet mod tickeren 10/12 2026 kl. 07 dansk tid (beskårne svar i
// fixtures/ehf-037-hovedrunde.json, -061-semifinale, -063-femteplads,
// -064-bronze, -065-finale): 037-060 «Main Round» (gruppe I 037-048, II
// 049-060, med hold og tid), 061-062 «Semi-finals» (hold «MR 1. I»/«MR 2. II»
// uden landekode, tid 00:00Z), 063 «Placement Match 5/6» (18/12 14:00Z),
// 064 «Placement Match 3/4» (20/12 14:15Z), 065 «Final» (20/12 17:00Z) — de
// tre sidste uden landekode. 066 svarer tomt.
// ---------------------------------------------------------------------------

const id = (n) => `202612010101${String(n).padStart(3, '0')}`;

/**
 * id → [spillets fase (games.mjs faser[].navn), EHF's fasenavn
 * (lineup.comp.phase.name), placering?] — placeringen KUN på en placeringskamp
 * i en knockout-runde (games.mjs placeringskampe).
 */
function faseKampe() {
  const ud = {};
  for (let n = 37; n <= 60; n += 1) ud[id(n)] = Object.freeze(['Hovedrunde', 'Main Round']);
  ud[id(61)] = Object.freeze(['Semifinaler', 'Semi-finals']);
  ud[id(62)] = Object.freeze(['Semifinaler', 'Semi-finals']);
  ud[id(63)] = Object.freeze(['Semifinaler', 'Placement Match 5/6', 5]);
  ud[id(64)] = Object.freeze(['Finaledag', 'Placement Match 3/4']);
  ud[id(65)] = Object.freeze(['Finaledag', 'Final']);
  return Object.freeze(ud);
}

/** gameId → { kilde (visningsnavn), kampe, udeladt }. */
const EHF_FASE_KATALOG = Object.freeze({
  'hem2026-damer': Object.freeze({
    kilde: 'EHF',
    kampe: faseKampe(),
    // Id'er, der med vilje ALDRIG hentes — { [id]: { fase, tekst } }, og
    // teksten vises i panelet, når fasen hentes. Tom siden 063 (kampen om 5.
    // pladsen) hentes med mærket; mekanismen bliver til et id, der skal
    // holdes ude.
    udeladt: Object.freeze({}),
  }),
});

/** Spillets fase-katalog, eller null (spillet har ingen kilde til næste fases kampe). */
function faseKatalog(gameId) {
  return typeof gameId === 'string' && Object.prototype.hasOwnProperty.call(EHF_FASE_KATALOG, gameId)
    ? EHF_FASE_KATALOG[gameId] : null;
}

module.exports = { EHF_KAMPE_HEM2026, EHF_FASE_KATALOG, faseKatalog };
