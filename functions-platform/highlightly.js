'use strict';
// ---------------------------------------------------------------------------
// functions-platform/highlightly.js — provideren for Highlightly Handball API
// (https://highlightly.net/documentation/handball). Kontrakten står i toppen
// af syncProviders.js; her står kun det, der er ANDERLEDES ved denne kilde.
//
// EJERENS AFGØRELSER (3/12 2026):
//   * Kilden bruges med ejerens EGEN konto på gratis-niveauet (100 opslag i
//     døgnet). Nøglen ligger i Secret Manager (HIGHLIGHTLY_API_KEY) og læses
//     KUN her, i headeren — aldrig i logs, fejltekster eller cachen.
//   * Highlightlys vilkår forbyder brug til «gambling, betting, wagering».
//     Ejeren har afgjort, at spillene på platformen spilles om point og ære
//     alene — ingen indsats, ingen penge og ingen præmier med værdi. Ændrer
//     det sig, skal denne kilde ud, før det sker.
//
// KVOTEN ER DESIGNET. 100 opslag i døgnet tåler ikke minut-jobbets kadence,
// så hvert kald går gennem kvote-vagten (kildeKvote.js: cache + loft), og
// provideren NÆGTER at kalde uden den (KRAEV_VAGT) — et glemt wrapper-led
// skal være en rød linje på Drift-kortet, ikke et tavst opbrugt døgn.
// Derudover spørger provideren kun om de DATOER, hvor en kamp kan have et nyt
// facit (≥ FOERSTE_KALD_MIN efter kickoff, ≤ MAKS_ALDER_DAGE gammel).
//
// FACIT-REGLEN (facit.js: stillingen efter 60 minutter; knockout desuden
// `slut`, INKL. forlængelse og straffekast — samme regel som ihfParse.js og
// scripts/lib/wikiHandball.mjs):
//   efter60 = firstHalf + secondHalf (kilden giver mål PR. HALVLEG, ikke
//   kumulativt — set på EM 2024: current 24-25 = 12-13 + 12-12).
//   «Finished», FØR knockout      facit = current. Der findes ingen forlængelse
//                                før knockout, så slutstillingen ER stillingen
//                                efter 60 min. Halvlegene bruges IKKE: de halter
//                                hos kilden (3/12 2026, bekræftet af ejeren:
//                                TUR-GRE 24-22 med 12-10 ved pausen, men 2.
//                                halvleg stod 12-11; SLO-ISL 33-29 med 14-18,
//                                men 2. halvleg 18-11 — fixtures/
//                                highlightly-2026-12-03.json). Et forkert
//                                current rettes KUN, mens en anden kamp samme
//                                danske dato venter (facitDatoer spørger kun om
//                                datoer med en ventende kamp, og minut-synken
//                                ser kun kampe uden facit). Dagens sidste kamp
//                                ses ikke igen — ret den med ✍️ (docs/drift.md).
//   «Finished», knockout          facit = efter60, og det SKAL være lig current
//                                (ellers kan der være spillet ud over 60 min,
//                                uden at tilstanden siger det → intet facit,
//                                kampen sættes med ✍️). Fail-closed, fordi et
//                                forlænget resultat ville give forkert 1X2.
//   «Finished after extra time»  slut = current, afgjort 'forlaenget'.
//   «Finished after penalties»   slut = current, afgjort 'straffe'.
//   Alt andet (Awarded, Cancelled, …) giver intet facit: det sættes i hånden,
//   og strandet-alarmen sørger for, at nogen ser det.
// «Finished after extra time» ER set på rigtige data: herre-EM-finalen 2024
// (fixtures/highlightly-herre-em-2024-01-28.json — halvlegene er 60-min-
// stillingen, current er slutresultatet). «after penalties» er IKKE set.
// Derfor er begge vogtet af facitFelter: et slut,
// der ikke hænger sammen med stillingen (fx et uafgjort current, fordi kilden
// ikke tæller straffekast med), forkastes HELT — intet skrives, og kampen
// sættes i hånden. Aldrig et halvt knockout-facit uden vinder.
//
// TO BESKRIVELSER PR. KAMP. Knockoutkampe tastes ind af admin (📥,
// faseKampe.js), og ingen garanterer, at hjemmeholdet er det samme som
// kildens. Hver kamp udsendes derfor både som h-a og som a-h (med mål og slut
// byttet). Kun den, der svarer til et dokument, opløses — og faseKampe (V3)
// tillader højst én kamp pr. hold pr. dag, så begge kan aldrig ramme.
// ---------------------------------------------------------------------------

const { HIGHLIGHTLY_HOLD_HEM2026 } = require('./highlightlyHold');
const { kbhDato } = require('./faser');

const API_BASE = 'https://handball.highlightly.net';
const TZ = 'Europe/Copenhagen';

/** Holdtabel pr. liga — kobling på hold-ID, aldrig navn (highlightlyHold.js). */
const HOLD_TABELLER = Object.freeze({ 113967: HIGHLIGHTLY_HOLD_HEM2026 });

/** En håndboldkamp er tidligst færdig ~90 min efter kickoff (2×30 + pause + timeouts). */
const FOERSTE_KALD_MIN = 85;
/** Ældre kampe uden facit spørges ikke om — de er strandet-alarmens og hånd-vejens. */
const MAKS_ALDER_DAGE = 3;
/** Højst 36 t mellem kildens og dokumentets kickoff, før de regnes for samme kamp. */
const MAKS_KICKOFF_AFSTAND_MS = 36 * 60 * 60 * 1000;

const hentOpt = () => {
  const key = process.env.HIGHLIGHTLY_API_KEY;
  if (!key) throw new Error('highlightly: HIGHLIGHTLY_API_KEY mangler (Secret Manager) — intet kald foretaget.');
  // redirect: 'error' — Node's fetch bærer x-rapidapi-key med over et
  // cross-origin redirect (kun Authorization fjernes). Nøglen må aldrig
  // følge et svar til en anden vært (Security Reviewer, fund A).
  return { signal: AbortSignal.timeout(10000), redirect: 'error', headers: { 'x-rapidapi-key': key } };
};

/** Fail-closed: kun en fetch med kvote-vagten (kildeKvote.lavKvoteFetch) må bruges. */
function kraevVagt(fetchFn) {
  if (!fetchFn || fetchFn.kvoteVagt !== true) {
    throw new Error('highlightly: kaldt uden kvote-vagt — afvist for ikke at bruge døgnets kvote op.');
  }
}

/** URL til én dansk kalenderdags kampe i ligaen. */
function dagUrl(leagueId, dato) {
  return `${API_BASE}/matches?leagueId=${encodeURIComponent(leagueId)}&date=${dato}&timezone=${encodeURIComponent(TZ)}`;
}

/** «24 - 25» → {h:24, a:25}; alt andet → null. */
function parseScore(s) {
  if (typeof s !== 'string') return null;
  const m = /^\s*(\d{1,3})\s*-\s*(\d{1,3})\s*$/.exec(s);
  if (!m) return null;
  return { h: Number(m[1]), a: Number(m[2]) };
}

/** Kickoff-felt (Timestamp, Date, streng, tal) → ms eller NaN. */
function kickoffMs(k) {
  if (k == null) return NaN;
  const ms = typeof k.toMillis === 'function' ? k.toMillis() : new Date(k).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

/**
 * Facit for én kildekamp, eller null. home/away = efter 60 min; slut kun ved
 * forlængelse/straffekast. Valideringen af slut bor i facit.facitFelter (én
 * vagt pr. regel) — her afgøres kun, HVAD kilden siger.
 */
function facitAfKamp(m, { knockout = false } = {}) {
  const desc = String(m?.state?.description ?? '').trim().toLowerCase();
  const sc = m?.state?.score || {};
  const cur = parseScore(sc.current);
  if (!cur) return null;
  // Før knockout kan en kamp ikke forlænges: slutstillingen er facit, og de
  // (haltende) halvlegs-tal er ligegyldige. Se FACIT-REGLEN øverst.
  if (desc === 'finished' && !knockout) return { home: cur.h, away: cur.a, slut: null };
  const h1 = parseScore(sc.firstHalf);
  const h2 = parseScore(sc.secondHalf);
  if (!h1 || !h2) return null;
  const efter60 = { h: h1.h + h2.h, a: h1.a + h2.a };
  if (desc === 'finished') {
    if (efter60.h !== cur.h || efter60.a !== cur.a) {
      console.warn(`highlightly: kamp ${m.id} er «Finished», men halvlegene (${efter60.h}-${efter60.a}) summer ikke til ${cur.h}-${cur.a} — intet facit.`);
      return null;
    }
    return { home: efter60.h, away: efter60.a, slut: null };
  }
  const afgjort = desc === 'finished after extra time' ? 'forlaenget'
    : desc === 'finished after penalties' ? 'straffe' : null;
  if (!afgjort) return null;
  return { home: efter60.h, away: efter60.a, slut: { home: cur.h, away: cur.a, afgjort } };
}

/** Holdkoderne (små bogstaver, som dokument-id'erne) — eller null ved ukendt hold. */
function koder(sync, m) {
  const tabel = HOLD_TABELLER[sync?.leagueId] || {};
  const own = (id) => (Object.prototype.hasOwnProperty.call(tabel, id) ? tabel[id] : null);
  const h = own(m?.homeTeam?.id);
  const a = own(m?.awayTeam?.id);
  if (!h || !a) return null;
  return { h: h.toLowerCase(), a: a.toLowerCase() };
}

/** Én dags kampe. Kaster på alt, der ikke er en fuld, forstået liste. */
async function hentDag(sync, fetchFn, dato, ttlMs) {
  kraevVagt(fetchFn);
  // kvoteTtlMs læses af kvote-vagten (cachens levetid for netop denne dato)
  // og sendes ALDRIG videre til kilden.
  const res = await fetchFn(dagUrl(sync.leagueId, dato), { ...hentOpt(), kvoteTtlMs: ttlMs });
  if (!res.ok) throw new Error(`highlightly HTTP ${res.status} (${dato})`);
  const data = await res.json();
  if (!data || !Array.isArray(data.data)) throw new Error(`highlightly: svar uden data-liste (${dato})`);
  const total = Number(data.pagination?.totalCount);
  if (Number.isFinite(total) && total > data.data.length) {
    throw new Error(`highlightly: ${total} kampe ${dato}, men kun ${data.data.length} i svaret — paginering ikke understøttet.`);
  }
  // Kun spillets liga — en fremmed kamp må aldrig kunne opløses.
  return data.data.filter((m) => Number(m?.league?.id) === Number(sync.leagueId));
}

/**
 * Cachens levetid for én dato — KVOTENS BACKOFF. Jo længere den yngste
 * ventende kamp har stået uden facit, jo sjældnere spørges der:
 *   ≤ 110 min efter kickoff   5 min  (facit kommer typisk ved 95-100 min)
 *   ≤ 150 min                15 min  (forsinket — men stadig minut-jobbets)
 *   ≤ 300 min                55 min  (sweep'ets — under én time, så hvert
 *                                     sweep ser et nyt svar: en sen kilde giver
 *                                     facit samme aften, ikke næste nat)
 *   ældre                     3 timer (typisk en kamp, reglen afviser —
 *                                     forlænget uden «after», tildelt)
 * Prognosen over hele programmet: scripts/kvote-prognose-highlightly.mjs.
 */
function datoTtlMs(alderMin) {
  if (alderMin <= 110) return 5 * 60000;
  if (alderMin <= 150) return 15 * 60000;
  if (alderMin <= 300) return 55 * 60000;
  return 3 * 3600000;
}

/**
 * De danske datoer, hvor en kamp uden facit kan være færdig nu — med cachens
 * levetid pr. dato (datoTtlMs af den YNGSTE ventende kamp den dag).
 * @returns {Array<{dato:string, ttlMs:number}>}
 */
function facitDatoer(kampe, nowMs) {
  const yngst = new Map(); // dato → mindste alder i minutter
  for (const k of kampe) {
    const d = k?.data || {};
    if (d.result != null && d.result !== '') continue;
    const ms = kickoffMs(d.kickoff);
    if (!Number.isFinite(ms)) continue;
    const alderMin = (nowMs - ms) / 60000;
    if (alderMin < FOERSTE_KALD_MIN) continue;
    if (alderMin > MAKS_ALDER_DAGE * 1440) continue;
    const dato = kbhDato(ms);
    yngst.set(dato, Math.min(yngst.get(dato) ?? Infinity, alderMin));
  }
  return [...yngst.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([dato, alderMin]) => ({ dato, ttlMs: datoTtlMs(alderMin) }));
}

function noegle(h, a, iso) { return `${h}-${a}@${iso}`; }

/**
 * Er kildekampen en KNOCKOUTKAMP i spillet? Afgøres af de dokumenter, den
 * kan opløses til (samme par i en af retningerne, kickoff ≤ 36 t) og
 * `sync.knockoutFraRunde` (bundet til spillets fasekalender af en test).
 */
function erKnockout(sync, kampe, h, a, kildeMs) {
  // FAIL-CLOSED: uden knockoutFraRunde kan intet afgøre, om kampen er en
  // knockoutkamp — så den regnes for én (streng facit-regel; uafgjort uden
  // slut skrives ikke). Ellers ville en forlænget kamp med blot «Finished»
  // få slutstillingen som facit (Test Manager + Security, 3/12 2026).
  if (sync?.knockoutFraRunde == null || sync.knockoutFraRunde === '') return true;
  const fra = Number(sync.knockoutFraRunde);
  if (!Number.isFinite(fra)) return true;
  return kampe.some((k) => {
    const hale = String(k.id).replace(/^r\d+-/, '');
    if (hale !== `${h}-${a}` && hale !== `${a}-${h}`) return false;
    if (Math.abs(kickoffMs(k.data?.kickoff) - kildeMs) > MAKS_KICKOFF_AFSTAND_MS) return false;
    return Number(k.data?.round) >= fra;
  });
}

const highlightly = {
  /**
   * @param {object} sync
   * @param {Function} fetchFn  SKAL være kvote-vagten (kildeKvote.lavKvoteFetch)
   * @param {Array<{id:string,data:object}>} kampe  dokumenterne, kernen kigger på
   * @param {number} [nowMs]
   */
  async hentFaerdige(sync, fetchFn, kampe, nowMs = Date.now()) {
    // Et glemt argument må ikke betyde «ingen ventende kampe» — så ville intet
    // blive hentet, og minut-kortet stod grønt med «0 nye facit».
    if (!Array.isArray(kampe)) throw new Error('highlightly: hentFaerdige kræver kampene (kontraktens 3. argument).');
    const ud = [];
    for (const { dato, ttlMs } of facitDatoer(kampe, nowMs)) {
      for (const m of await hentDag(sync, fetchFn, dato, ttlMs)) {
        const k = koder(sync, m);
        if (!k) { console.warn(`highlightly: kamp ${m?.id} har et hold uden kobling — springes over.`); continue; }
        const kildeMs = Date.parse(m.date);
        if (!Number.isFinite(kildeMs)) continue;
        const knockout = erKnockout(sync, kampe, k.h, k.a, kildeMs);
        const f = facitAfKamp(m, { knockout });
        if (!f) continue;
        // KNOCKOUT-VAGTEN: uafgjort efter 60 min UDEN slut kan ikke være en
        // knockoutkamps facit (facit.facitFejl med knockout). Et kortvarigt
        // «Finished» ved fuld tid ville ellers skrive X uden vinder — Runde-
        // Botten fyrer, og 📥 til næste fase blokerer (V9).
        if (f.home === f.away && !f.slut && knockout) {
          console.warn(`highlightly: knockoutkamp ${m.id} står ${f.home}-${f.away} uden forlængelse/straffe — venter.`);
          continue;
        }
        const iso = new Date(kildeMs).toISOString();
        const kildeId = `highlightly:${m.id}`; // så kernen tæller kampen én gang
        ud.push({ sourceKey: noegle(k.h, k.a, iso), kildeId, homeGoals: f.home, awayGoals: f.away, slut: f.slut });
        // Samme kamp set fra den anden side (se toppen: to beskrivelser).
        ud.push({
          sourceKey: noegle(k.a, k.h, iso),
          kildeId,
          homeGoals: f.away,
          awayGoals: f.home,
          slut: f.slut ? { home: f.slut.away, away: f.slut.home, afgjort: f.slut.afgjort } : null,
        });
      }
    }
    return ud;
  },

  // INGEN hentLive: med kvotens kadence (≥ 5 min) ville en stilling altid
  // være «forældet» på kortet og kunne udløse live-tavs-alarmen. Kernen
  // springer en provider uden metoden over (syncLiveCore), og evnen
  // (LIVE_PROVIDERE, spilEvner.js) er netop sættet af kilder MED metoden.
  //
  // INGEN hentKickoffs (QC på planen, 3/12 2026): spillet har en runde-
  // pulje (puljeLockRound), og kickoff-synken UDLEDER pulje-deadlinen af
  // runde 1 — den kunne flytte en fremtidig deadline til fortiden og lukke
  // puljen. Programmet ligger fast, og knockout-tiderne tastes med 📥 og
  // rettes med retFaseKampKickoff. Kommer kickoff-synken, skal den vagt løses
  // først. Dame-EM's kickoff-synk kom 6/12 2026 — men fra EHF (ehf.js), ikke
  // herfra. Kernen fryser siden da en EKSPONERET (sat og passeret) deadline
  // (superligaSync.js, D1b); fremtid → fortid er stadig tilladt dér, så
  // Highlightly forbliver uden synk.
  //
  // INGEN hentStandings og ingen hentXg: grupperne regnes af kampene, og
  // kilden har ingen xG. Kernen springer begge over.

  /**
   * Nøgle `{h}-{a}@{iso}` → dokument `r{n}-{h}-{a}` med kickoff nærmest
   * kildens (≤ 36 t). RETNINGSBUNDET: hjemme/ude skal passe — den vendte
   * kamp har sin egen nøgle (to beskrivelser). `docs` (id → data) er
   * PÅKRÆVET her: uden kickoff kan en gentaget parring ikke skelnes.
   * docIds kan være en engangs-iterator — læses én gang.
   */
  resolveDocs(sourceKeys, docIds, docs) {
    if (!docs || typeof docs.get !== 'function') {
      throw new Error('highlightly: resolveDocs kræver dokumenternes data (kontraktens 3. argument).');
    }
    const efterHale = new Map();
    for (const id of docIds) {
      const hale = String(id).replace(/^r\d+-/, '');
      if (!efterHale.has(hale)) efterHale.set(hale, []);
      efterHale.get(hale).push(id);
    }
    const map = new Map();
    for (const key of sourceKeys) {
      const m = /^([a-z]{3})-([a-z]{3})@(.+)$/.exec(String(key));
      if (!m) continue;
      const kildeMs = Date.parse(m[3]);
      let valgt = null;
      let bedst = Infinity;
      for (const id of efterHale.get(`${m[1]}-${m[2]}`) || []) {
        const afstand = Math.abs(kickoffMs(docs.get(id)?.kickoff) - kildeMs);
        if (Number.isFinite(afstand) && afstand <= MAKS_KICKOFF_AFSTAND_MS && afstand < bedst) {
          bedst = afstand; valgt = id;
        }
      }
      if (valgt != null) map.set(key, valgt);
    }
    return map;
  },
};

module.exports = {
  highlightly, facitAfKamp, parseScore, dagUrl, facitDatoer, datoTtlMs, koder, erKnockout,
  HOLD_TABELLER, FOERSTE_KALD_MIN, MAKS_ALDER_DAGE, API_BASE,
};
