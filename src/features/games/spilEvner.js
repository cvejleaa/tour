// Hvilke EVNER har et spil — afgjort af dets synk-provider. Klienten kan ikke
// importere serverens SYNCED_GAMES/PROVIDERS, så sættene her er SPEJLINGER og
// SKAL følge functions-platform/syncProviders.js. Ét sted, så en tredje kilde
// er én rettelse — ikke et hardkodet provider-navn spredt i fladen.
//
// Allowlister, ALDRIG `!!sync.provider`: et spil kan seedes med en provider,
// der endnu ikke er implementeret på serveren (games.mjs advarer selv om
// præcis det) — og så ville en sandheds-gate vise knapper, hvis kald kun kan
// fejle. En evne findes først, når serverens del af den findes.

// Kilder med DAGLIG kickoff-synk (provider har hentKickoffs på serveren).
// Mangler en kilde her, mister spillet BÅDE sit Drift-kort ("afventer/
// fejlede") OG sin manuelle "🗓️ Synk kamptider nu"-knap — dvs. en tavst
// fejlende synk bliver usynlig, og en flyttet kamp kan ikke rettes med vilje.
// EHF er med fra 6/12 2026 (dame-EM: Sverige–Slovakiet stod åben for tips
// under kampen, fordi programmets tid var forkert — ejerens beslutning:
// kamptiden følger EHF). Dame-EM's runde-pulje er tryg: kernen fryser en sat
// og passeret pulje-deadline (D1b). Highlightly er stadig med VILJE ikke her
// (QC på planen 3/12 2026): den har ingen hentKickoffs.
export const KICKOFF_PROVIDERE = new Set(['pulselive', 'superliga', 'ehf']);

// Kilder med resultat-synk (provider har hentFaerdige — den er obligatorisk i
// provider-kontrakten, så listen er identisk med de IMPLEMENTEREDE providere).
// Gater den manuelle "⬇️ Synk resultater nu"-knap. Håndboldkilderne
// (Highlightly, EHF) har resultat-synk, men hverken tabel eller xG —
// hentStandings og hentXg er VALGFRIE i kontrakten (kernen springer over).
export const RESULTAT_PROVIDERE = new Set(['pulselive', 'superliga', 'highlightly', 'ehf']);

// Kilder, hvis resultat-synk kun kigger på kampe UDEN facit fra de seneste TRE
// DØGN (highlightly.js MAKS_ALDER_DAGE, ehf.js MAKS_ALDER_DAGE) — modsat
// sæson-kilderne, der gennemgår hele sæsonen hver time. Gater ⬇️-knappens ord
// («Kampe fra de seneste tre døgn …»). Adskilt fra dagskvoten (QC på planen
// 3/12 2026): EHF har vinduet, men ingen kvote.
export const KORT_FACIT_VINDUE_PROVIDERE = new Set(['highlightly', 'ehf']);

// Kilder med xG (provider har hentXg på serveren — VALGFRI i kontrakten,
// modsat hentFaerdige). Gater den SPIL-brede forklaring i guiden.
//
// Bemærk forskellen på de to gates omkring xG: selve TALLET vises pr. KAMP,
// gatet på om felterne findes, fordi en netop afsluttet kamp mangler dem,
// indtil sweep'et har kørt. FORKLARINGEN kan ikke gates sådan — guiden er
// spil-scopet (FootballHelp.jsx:57-60), og en regelbog må ikke forklare et
// tal, spillet aldrig får. Derfor denne evne ved siden af felt-tjekket.
export const XG_PROVIDERE = new Set(['pulselive', 'superliga']);

// Spil, hvis kilde har en DAGSKVOTE (Highlightly gratis: 100 opslag pr. døgn).
// TOM siden 3/12 2026: dame-EM skiftede til EHF's ticker, som ingen kvote har.
// SPEJLER functions-platform/syncProviders.js' SYNCED_GAMES[].kvote — nøglet på
// SPILLET, fordi serveren nøgler kvote-vagten dér (fetchForSpil). Gater
// ⬇️-knappens ord: med en kvote koster hvert tryk opslag, og kilden kigges kun
// tre døgn tilbage — så «har kilden det ikke endnu» er ikke hele forklaringen.
export const KVOTE_SPIL = new Set([]);

// Kilder med LEVENDE STILLING (provider har hentLive på serveren — minut-
// synken skriver `live` på kampen, og kampkortet viser DIREKTE og halvlegen).
// Gater guidens afsnit om, hvad man ser, MENS kampen spilles: en regelbog må
// ikke love et rødt DIREKTE på et spil, hvis kilde aldrig leverer det (plan
// §5 punkt 12: håndboldens live-stilling er valgfri og kommer senere). EHF's
// ticker leverer den (ehf.js hentLive) — dame-EM har live fra 3/12 2026.
export const LIVE_PROVIDERE = new Set(['pulselive', 'superliga', 'ehf']);

// Kilder, hvis live-stilling også bærer KAMPURET og SIDSTE MÅL (`minut`,
// `sidsteMaal` på live-feltet). Spejles mod serverens markør `kampur: true`
// på provideren (ehf.js). Fladerne: kortets note under tallet og
// sidste-mål-linjen (data-drevne, FootballTip.jsx) og guidens live-afsnit
// (FootballHelp.jsx, gatet her).
export const LIVE_KAMPUR_PROVIDERE = new Set(['ehf']);

// Spil med KAMPDETALJER fra livescore (halvleg, målscorere, tilskuertal).
//
// NØGLET PÅ SPILLET, ikke på provideren — som den eneste af listerne her, og
// det er med vilje. De andre evner ER egenskaber ved facit-kilden: kan
// api.superliga.dk levere xG, kan pulselive levere kamptider. Livescore er en
// TREDJE, ortogonal kilde: den er den samme for begge spil, uanset hvor facit
// kommer fra. Gatede man på {'pulselive','superliga'}, gættede man på en
// korrelation, der kun tilfældigvis holder i dag, fordi begge spil har begge
// dele — og et fremtidigt pulselive-spil uden livescore-kortlægning ville få
// knap og hjælpetekst gratis. Det er `puljeLockRound`-fejlen: en gate, der
// tester en nabo-egenskab i stedet for evnen selv, knækker tavst den dag
// korrelationen brydes, og den kan ikke findes med grep, fordi den ikke
// indeholder evnens navn.
//
// SPEJLER functions-platform/syncProviders.js' SYNCED_GAMES[].livescore.
// Mangler et spil her, mister det BÅDE sit Drift-kort OG sin manuelle
// "⚽ Synk kampdetaljer nu"-knap — altså bliver en tavst fejlende synk
// usynlig, og en rettelse i parsningen kan ikke prøves af med vilje.
export const KAMPDETALJE_SPIL = new Set(['superliga2627', 'pl2627-efteraar', 'pl2627-foraar']);

// Spil, hvis NÆSTE FASES KAMPE kan HENTES fra kilden (📥-panelets
// «📋 Hent fra …», Admin → 🗓️ Spil-tidsplan) — spil-id → kildens navn på
// knappen.
//
// NØGLET PÅ SPILLET, ikke på provideren (QC på planen, 10/12 2026): kildens
// kamp-id'er er pinnet pr. spil (functions-platform/ehfKampe.js
// EHF_FASE_KATALOG). Gatede man på provideren 'ehf', fik et kommende
// EHF-spil (herre-EM) knappen og spurgte om dame-EM's id'er — proxy-fælden.
// SPEJLER serverens katalog (paritetstestet mod dets nøgler og kildenavne).
//
// EVNENS FLADER (optalt): knappen i 📥-panelet (FaseKampe.jsx) og panelets
// meldinger. Serverens gate er callablen hentFaseKampeFraKilde (samme
// katalog). Intet skemalagt maskineri: knappen er selv udløseren, og fejl
// står i panelet og i Cloud-loggen — intet Drift-kort.
export const FASEKAMP_KILDE_SPIL = new Map([['hem2026-damer', 'EHF']]);

/**
 * Kan spillets næste fases kampe hentes fra en kilde? → kildens navn
 * ('EHF') eller null.
 * @param {{id?: string}} game
 * @returns {string|null}
 */
export function faseKampKilde(game) {
  return FASEKAMP_KILDE_SPIL.get(game?.id) ?? null;
}

/**
 * Har spillet kampdetaljer fra livescore — og dermed et Drift-kort, en manuel
 * udløser og guidens afsnit om halvleg og målscorere?
 *
 * EVNENS FLADER (optalt, så en udvidelse følges hele vejen ud): kampkortets
 * facit-liste (FootballTip: match-card__maal) og LIVE-liste under den levende
 * stilling (match-card__live-maal, feltet `liveMaal`), Drift-kortene
 * "Times-sweep" (Kampdetaljer-linjen) og "Live-mål" (kampdage), knappen
 * "⚽ Synk kampdetaljer nu" (facit + kampe i gang), guidens ⚽-afsnit.
 *
 * Bemærk skellet, som xG også har: SELVE TALLENE vises pr. kamp, gatet på om
 * felterne findes, fordi en netop afsluttet kamp mangler dem indtil sweep'et
 * har kørt. FORKLARINGEN kan ikke gates sådan — guiden er spil-scopet, og en
 * regelbog må ikke forklare et tal, spillet aldrig får.
 *
 * @param {{id?: string}} game
 * @returns {boolean}
 */
export function harKampdetaljer(game) {
  return KAMPDETALJE_SPIL.has(game?.id);
}

/**
 * Kan spillets kilde levere xG (målchancer)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harXg(game) {
  return XG_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Har spillets kilde en levende stilling (DIREKTE på kampkortet)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harLiveStilling(game) {
  return LIVE_PROVIDERE.has(game?.sync?.provider);
}

// Spil, hvis kilde giver et KAMPUR (minuttet) med live-stillingen:
//   pulselive  Pulselives eget `clock` (observeret i 1. og 2. halvleg, 3/12 2026)
//   superliga  regnet af kildens tidsstempler for halvlegenes start
//              (properties.gameStarted/secondHalfStarted, sl-live-runde5.json)
// Begge skrives med pulsen (game.liveUr). Spejles mod serverens markør
// `liveUr: true` på provideren (syncProviders.js). Et live-spil uden ur viser
// klokkeslættet for seneste opdatering.
//
// IKKE det samme som LIVE_KAMPUR_PROVIDERE ovenfor: dér står minuttet (og
// sidste mål) på KAMPDOKUMENTETS live-felt. To veje til samme visning, med
// vilje: et minut hvert minut på hvert kampdokument koster én læsning pr.
// klient pr. kamp — fodbolden har op til 10 kampe samtidig.
export const LIVEUR_PROVIDERE = new Set(['pulselive', 'superliga']);

/** Viser live-kortet kampens minut fra game.liveUr (i stedet for klokkeslættet)? */
export function harLiveUr(game) {
  return harLiveStilling(game) && LIVEUR_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Viser live-kortet kampuret og sidste målscorer (i stedet for klokkeslættet
 * for seneste opdatering)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harLiveKampur(game) {
  return LIVE_KAMPUR_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Har spillet en daglig kickoff-synk (og dermed et Drift-kort + en manuel
 * "Synk kamptider nu"-udløser)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harKickoffSynk(game) {
  return KICKOFF_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Har spillet resultat-synk (og dermed en manuel "Synk resultater nu"-udløser)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harResultatSynk(game) {
  return RESULTAT_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Kigger spillets resultat-synk kun tre døgn tilbage (kampe uden facit)?
 * @param {{sync?: {provider?: string}}} game
 * @returns {boolean}
 */
export function harKortFacitVindue(game) {
  return KORT_FACIT_VINDUE_PROVIDERE.has(game?.sync?.provider);
}

/**
 * Har spillets kilde en dagskvote (kildeKvote.js på serveren)? Så koster hvert
 * ⬇️-tryk opslag, og knappens tekster skal sige det.
 * @param {{id?: string}} game
 * @returns {boolean}
 */
export function harDagskvote(game) {
  return KVOTE_SPIL.has(game?.id);
}

/**
 * Forventer spillet daglige tip-påmindelser (og dermed et Drift-kort for
 * 09-jobbet)? SPEJLET PAR med functions-platform/paamindelsesGate.js — samme
 * prædikat som selve jobbets, og det ENESTE sted klienten må spørge (før
 * fandtes tre uenige kopier: jobbet, Påmindelser-fanen og ingen i DriftTab).
 *
 * `paused` indgår med vilje IKKE: pausen er en TILSTAND, kortet rapporterer
 * (gult/rødt), ikke en gate der fjerner kortet — ellers blev "nogen har slået
 * påmindelserne fra" usynligt netop dér, hvor man leder efter tavse udfald.
 * Heller ikke gated på sync.provider: påmindelser afhænger ikke af en kilde.
 * @param {{type?: string, status?: string}} game
 * @returns {boolean}
 */
export function forventerPaamindelser(game) {
  return game?.type === 'football' && (game?.status === 'open' || game?.status === 'live');
}
