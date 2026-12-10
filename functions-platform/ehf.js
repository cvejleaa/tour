'use strict';
// ---------------------------------------------------------------------------
// functions-platform/ehf.js — provider `ehf`: facit OG live for dame-EM 2026
// fra EHF's officielle ticker (ticker.ehf.eu).
//
// KILDEN. `POST /v3/TickerData` med ét kamp-id svarer med hele kampen:
// lineup (holdkoder, kickoff), livescores[0].matchStats ({time, phase,
// state}) og events[0].phaseScores — den OFFICIELLE, kumulative stilling pr.
// fase. Ingen nøgle, ingen login, ingen browser-forklædning (Node's egen
// User-Agent; ingen Referer/X-Requested-With). Tickeren har ingen robots.txt.
// eurohandball.com's livescore-API ligger under /umbraco/, som robots.txt
// FORBYDER — det bruges ikke, heller ikke til opdagelse (husets regel).
// Ejerens beslutning 3/12 2026: «ja til EHF, live med fra starten» —
// rettighedsrisikoen (EOS/EHF-copyright) er ejerens; spillet er kun om point
// og ære.
//
// FACIT-REGLEN (facit.js): stillingen efter 60 min. Den står i fase 74
// «2nd half ended»; slutstillingen i fase 86 «Match ended». Før knockout kan
// en kamp ikke forlænges, så 86 (eller 74) er facit. I knockout er 74 facit,
// og afviger 86, er kampen forlænget eller afgjort på straffekast — HVILKEN
// af dem, aflæses af fase-navnene. Ingen forlænget kamp er set i tickeren
// endnu (3/12 2026), så en afvigelse, vi ikke kan klassificere, giver INTET
// facit (✍️ + strandet-alarmen). Fail-closed.
//
// KAMP-ID. Pinnet for den indledende runde (ehfKampe.js); resten OPDAGES ved
// at prøve id'erne OPDAG_FRA..OPDAG_TIL. Et id godtages kun, når tickerens
// lineup har dokumentets par (en af retningerne) og et kickoff ≤ 36 t fra
// dokumentets — og det efterprøves ved HVERT svar, så et forkert id aldrig
// kan skrive noget.
//
// BELASTNING. Et svar er 300-600 KB. Minut-jobbet spørger kun om kampe i
// vinduet (kickoff passeret, uden facit — pendingMatches), og hentFaerdige og
// hentLive DELER svaret (SVAR_TTL_MS), så hver kamp koster ét kald i
// minuttet — som én browser, der følger tickeren. Kaldene går parallelt med
// et loft (SAMTIDIGE), hvert med 10 s timeout.
// KICKOFF-SYNKEN (hentKickoffs, 6/12 2026) kører én gang i døgnet (06:10) og
// spørger om hver ufærdig kamp fra MAKS_ALDER_DAGE tilbage — i den indledende
// runde ≤14 kald, efter hovedrundens seed op til 24 + opdagelse fra en kold
// instans (≤44 kandidater, stopper når alle kampe har et id). Svaret er
// samtidig selve kickoff-læsningen (delt cache). Under 1 % af en kampdags
// minut-belastning.
// ---------------------------------------------------------------------------

const { EHF_KAMPE_HEM2026, faseKatalog } = require('./ehfKampe');
const { MAKS_MAAL } = require('./facit');
const { kbhDato } = require('./faser');

const TICKER_URL = 'https://ticker.ehf.eu/v3/TickerData';
/** EHF-koder, der ikke er vores hbKoder. Alle andre er ens (efterprøvet 3/12 2026). */
const EHF_KODE = Object.freeze({ FAR: 'FRO' });
/** Højst 36 t mellem tickerens og dokumentets kickoff, før de regnes for samme kamp. */
const MAKS_KICKOFF_AFSTAND_MS = 36 * 60 * 60 * 1000;
/** En håndboldkamp er tidligst færdig ~85 min efter kickoff; før det spørger facit-vejen ikke. */
const FOERSTE_FACIT_MIN = 80;
/** Ældre kampe uden facit spørges ikke om — de er strandet-alarmens og hånd-vejens. */
const MAKS_ALDER_DAGE = 3;
/** Et svar deles mellem hentFaerdige og hentLive i samme kørsel. */
const SVAR_TTL_MS = 30 * 1000;
/** Parallelle kald (loft). */
const SAMTIDIGE = 4;
/** Et svar over dette er ikke tickerens (de største er ~0,6 MB). */
const MAKS_SVAR_BYTES = 5 * 1024 * 1024;
/** Opdagelsens kandidat-id'er (hovedrunde 24 + knockout 4 + luft). */
const OPDAG_PREFIX = '202612010101';
const OPDAG_FRA = 37;
const OPDAG_TIL = 80;
/** Højst så mange opdagelses-kald pr. kørsel — resten tages næste minut. */
const OPDAG_PR_KOERSEL = 12;
/** Et tomt eller ufuldstændigt id (holdene ikke sat) prøves igen efter … */
const OPDAG_IGEN_MS = 60 * 60 * 1000;
/** …og et id, hvis kald FEJLEDE, efter … (Security: en hængt ticker må ikke
 *  koste 12 kald i HVER kørsel og æde minut-jobbets 120 s for alle spil). */
const OPDAG_FEJL_IGEN_MS = 5 * 60 * 1000;

// Svar-cache (pr. instans): id → { at, p: Promise<object> }. Fejl caches ikke.
/**
 * Kampuret går højst til 80 minutter (2 × 30 + to gange forlænget 2 × 5).
 * Et ur ud over det er ikke et håndbold-ur, og så vises intet minut.
 */
const MAKS_KAMPUR_MIN = 80;
/** Et navn fra kilden klippes her — det udleveres til alle klienter. */
const MAKS_NAVN = 40;

const svarCache = new Map();
// Opdagelses-kort (pr. instans): id → { par:'H-A', ms } | { igen: ms }.
const opdaget = new Map();
// Seneste opdagelses-kørsel (pr. instans): hentFaerdige og hentLive i samme
// minut opdager kun én gang.
let sidstOpdaget = -Infinity;

/** Kun til tests: tøm instansens caches. */
/** Kun til tests: antal svar i cachen (udsmidningen). */
function _cacheStoerrelse() { return svarCache.size; }

function _nulstil() { svarCache.clear(); opdaget.clear(); sidstOpdaget = -Infinity; }

/** Kun en STRENG er tekst fra kilden — alt andet er tomt (Security: {toString:1} kastede). */
function tekst(v) { return typeof v === 'string' ? v : ''; }

/** Et mål fra kilden: heltal 0..MAKS_MAAL (som facit.js), ellers ubrugeligt. */
function erMaal(v) { return Number.isInteger(v) && v >= 0 && v <= MAKS_MAAL; }

function kickoffMs(k) {
  if (k == null) return NaN;
  const ms = typeof k.toMillis === 'function' ? k.toMillis() : new Date(k).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function vores(kode) {
  const k = tekst(kode).trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(EHF_KODE, k) ? EHF_KODE[k] : k;
}

/** Dokument-id `r{n}-{h}-{a}` → ['H','A'] eller null. */
function docPar(id) {
  const m = /^r\d+-([a-z]{3})-([a-z]{3})$/.exec(String(id));
  return m ? [m[1].toUpperCase(), m[2].toUpperCase()] : null;
}

/** Hent ét kamp-id (delt svar i SVAR_TTL_MS). Kaster ved alt andet end et JSON-objekt. */
function hentTicker(fetchFn, id, nowMs = Date.now()) {
  // Smid udløbne svar ud (QC): et parset svar er 2-3 MB, og instansen lever
  // hele turneringen — uden udsmidning voksede cachen med hvert kamp-id.
  for (const [k, v] of svarCache) if (nowMs - v.at >= SVAR_TTL_MS) svarCache.delete(k);
  const c = svarCache.get(id);
  if (c && nowMs - c.at < SVAR_TTL_MS) return c.p;
  const p = (async () => {
    const res = await fetchFn(TICKER_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `matchID=${encodeURIComponent(id)}&ticket=&shortKeys=false&GetBase=false&VersionEvents=0`,
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!res || !res.ok) throw new Error(`ehf: ticker svarede ${res?.status} for ${id}`);
    // Afvis på content-length FØR svaret læses (Security d); loftet nedenfor
    // fanger et svar uden headeren.
    const laengde = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(laengde) && laengde > MAKS_SVAR_BYTES) throw new Error(`ehf: svar for ${id} er ${laengde} B — over loftet`);
    const krop = await res.text();
    if (krop.length > MAKS_SVAR_BYTES) throw new Error(`ehf: svar for ${id} er ${krop.length} B — over loftet`);
    let d;
    try { d = JSON.parse(krop); } catch { throw new Error(`ehf: svar for ${id} er ikke JSON`); }
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error(`ehf: svar for ${id} er ikke et objekt`);
    if (!Array.isArray(d.livescores) || !Array.isArray(d.events)) {
      throw new Error(`ehf: svar for ${id} mangler livescores/events — formatet er ændret`);
    }
    return d;
  })();
  svarCache.set(id, { at: nowMs, p });
  p.catch(() => { if (svarCache.get(id)?.p === p) svarCache.delete(id); });
  return p;
}

/**
 * Tickerens svar → det, vi bruger. Rent; kaster ikke.
 * @returns {{par:?string, h:?string, a:?string, ms:number, state:?number, phase:string,
 *            faser:Map<number,{h:number,a:number,navn:string}>, navne:string[]}}
 */
function laesTicker(d) {
  const l = d?.lineup || {};
  const h = vores(l.homeTeam?.team?.nationAbbreviation) || null;
  const a = vores(l.guestTeam?.team?.nationAbbreviation) || null;
  const ms = Date.parse(tekst(l.venue?.date?.utc));
  const st = d?.livescores?.[0]?.matchStats || {};
  const stateTal = Number(st.state);
  const faser = new Map();
  const navne = [];
  for (const f of d?.events?.[0]?.phaseScores || []) {
    const id = Number(f?.periodId);
    if (!Number.isInteger(id)) continue;
    // Mål bundet til 0..MAKS_MAAL (Security a): -7 eller 1e15 fra kilden må
    // hverken blive facit eller stå på kortene. En fase med ubrugelige mål
    // findes ikke for os — og mangler 74/86, skrives intet facit.
    if (erMaal(f.scoreA) && erMaal(f.scoreB)) {
      faser.set(id, { h: f.scoreA, a: f.scoreB, navn: tekst(f.name) });
    }
    if (id !== 0) navne.push(tekst(f.name).toLowerCase());
  }
  // KUN de spillede faser — ikke lineup.periods: den lister kampens MULIGE
  // perioder, og en knockoutkamp afgjort i forlænget spilletid kunne ellers
  // læses som straffekast, fordi straffekast-perioden står i planen.
  return {
    par: h && a ? `${h}-${a}` : null,
    h, a,
    ms,
    // Fasen, som EHF kalder den («Main Round», «Semi-finals», «Placement
    // Match 5/6» …). Kun «📋 Hent fra EHF» læser den: den er id'ets anden
    // vagt (ehfKampe.js EHF_FASE_KATALOG), fail-closed.
    faseNavn: tekst(l.comp?.phase?.name),
    state: st.state == null || !Number.isFinite(stateTal) ? null : stateTal,
    phase: tekst(st.phase),
    faser,
    navne,
    ur: tekst(st.time),
    sidste: sidsteMaalRaa(d),
    maal: rigtigeMaal(d),
  };
}

/**
 * Kampur fra kilden — "mm:ss" eller "mm:s" ("60:0", "32:8"): MINUTTER:SEKUNDER,
 * så "2:5" er 125 s, ikke 2:50 — som det påbegyndte minut (19:54 → 20,
 * 0:00 → 1), eller null. Uret løber over halvlegene: 2. halvleg starter i 30:00.
 */
function minutAf(v) {
  const m = /^(\d{1,3}):(\d{1,2})$/.exec(tekst(v).trim());
  if (!m) return null;
  const sek = Number(m[2]);
  if (sek > 59) return null;
  const min = Math.max(1, Math.ceil((Number(m[1]) * 60 + sek) / 60));
  return min <= MAKS_KAMPUR_MIN ? min : null;
}

/**
 * Det seneste RIGTIGE mål i kildens hændelser, rå, eller null.
 *
 * KUN `result:'GOAL'` OG `action:'SHOT'` (Quality Control, talt i tre svar):
 * kilden lægger skygge-hændelser med result GOAL ved siden af skuddet — én
 * uden action og én som 'TO' (turnover) på det FORRIGE måls stilling, men med
 * næste scorers navn. Valgte vi størst `order` blandt alle GOAL, kunne et svar
 * mellem de to vise en spiller fra det forkerte hold under stillingen.
 */
function sidsteMaalRaa(d) {
  let bedst = null;
  for (const x of rigtigeMaal(d)) {
    if (bedst && x.order <= bedst.order) continue;
    bedst = x;
  }
  return bedst;
}

/** Alle RIGTIGE mål (samme filter som sidsteMaalRaa), i kildens rækkefølge. */
function rigtigeMaal(d) {
  const liste = d?.events?.[0]?.actions?.action;
  if (!Array.isArray(liste)) return [];
  return liste.filter((x) => x?.result === 'GOAL' && x?.action === 'SHOT' && Number.isInteger(x.order));
}

/**
 * LØBET: hvor mange mål i træk det hold, der scorede sidst, har scoret — et
 * heltal ≥ 1, eller null. Ejerens ønske 3/12 2026 efter Spilførers forslag
 * («Danmark har scoret 4 i træk»).
 *
 * Kun af en UBRUDT kæde: målene sorteret på `order` (strengt stigende — to mål
 * med samme order er null), fra 0-0, hvert mål +1 til præcis én side, og
 * sidste led er PRÆCIS `t.sidste` og stillingen `rh`-`ra` (rå retning). Ét
 * manglende eller dubleret mål giver ellers et forkert løb. Quality Control
 * kørte kæden på 22 ægte svar: ubrudt i alle.
 *
 * ÉN KILDE TIL LØB OG SCORER (QC K1): siden af kædens sidste trin skal være
 * scorerens organisation (rå retning), ellers null — ellers kunne linjen sige
 * «Danmark har scoret 4 i træk · seneste [norsk spiller]». Løbet bærer ingen
 * egen side; kortet tager holdet fra `sidsteMaal.side`.
 */
function loebAf(t, rh, ra) {
  const maal = [...t.maal].sort((x, y) => x.order - y.order);
  if (maal.length === 0 || maal[maal.length - 1] !== t.sidste) return null;
  let h = 0;
  let a = 0;
  let forrigeOrder = -Infinity;
  const sider = [];
  for (const x of maal) {
    if (x.order <= forrigeOrder) return null;
    forrigeOrder = x.order;
    if (x.scoreH === h + 1 && x.scoreA === a) sider.push('H');
    else if (x.scoreH === h && x.scoreA === a + 1) sider.push('A');
    else return null;
    h = x.scoreH;
    a = x.scoreA;
  }
  if (h !== rh || a !== ra) return null;
  const sidst = sider[sider.length - 1];
  const kode = vores(t.sidste?.competitor?.[0]?.organisation);
  if (kode !== (sidst === 'H' ? t.h : t.a)) return null;
  let n = 0;
  for (let i = sider.length - 1; i >= 0 && sider[i] === sidst; i -= 1) n += 1;
  return n;
}

/**
 * Et spillernavn fra kilden, gjort ufarligt at udlevere til alle klienter
 * (Security f/g, 3/12 2026):
 * - kontrol-, format- (bidi, usynlige) og linjeskift-tegn fjernes — et RLO
 *   kunne ellers vende «(Holdnavn)» og pege på det forkerte hold;
 * - ensomme surrogater gøres hele (toWellFormed): Firestores protobuf skrev
 *   ugyldig UTF-8 for en kort streng, og hele spillets live-batch faldt;
 * - klippes på KODEPUNKTER, så et klip aldrig deler et tegn;
 * - uden et eneste bogstav tilbage er det intet navn ('' → intet sidste mål).
 */
function rentNavn(s) {
  const ren = tekst(s).toWellFormed().replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  const klip = Array.from(ren).slice(0, MAKS_NAVN).join('').trim();
  return /\p{L}/u.test(klip) ? klip : '';
}

/**
 * Sidste mål i DOKUMENTETS retning, eller null:
 * `{ navn, side: 'home'|'away', minut, home, away }`.
 *
 * Kun når målets stilling er PRÆCIS stillingen, der skrives i samme event —
 * begge sider, ikke summen. En scorer, der modsiger tallet over den, er værre
 * end ingen (samme regel som liveMaal). Scoreren er atleten med rollen SCR,
 * ikke blot den første: listen bærer også assisten.
 */
function sidsteMaalAf(t, r, home, away) {
  const x = t.sidste;
  if (!x || !erMaal(x.scoreH) || !erMaal(x.scoreA)) return null;
  const vend = r === 'vendt';
  const mh = vend ? x.scoreA : x.scoreH;
  const ma = vend ? x.scoreH : x.scoreA;
  if (mh !== home || ma !== away) return null;
  const c = Array.isArray(x.competitor) ? x.competitor[0] : null;
  const kode = vores(c?.organisation);
  let side;
  if (kode && kode === t.h) side = vend ? 'away' : 'home';
  else if (kode && kode === t.a) side = vend ? 'home' : 'away';
  else return null;
  const atleter = c?.composition?.athlete;
  const scr = Array.isArray(atleter) ? atleter.find((a) => a?.role === 'SCR') : null;
  const ds = scr?.description || {};
  const navn = rentNavn(`${tekst(ds.givenName)} ${tekst(ds.familyName)}`);
  const minut = minutAf(x.when);
  if (!navn || minut == null) return null;
  // `loeb` står ALTID på objektet, også som null (QC K2): kernen fletter, og
  // et udeladt felt ville lade et gammelt «4 i træk» stå under en ny scorer.
  return { navn, side, minut, home: mh, away: ma, loeb: loebAf(t, x.scoreH, x.scoreA) };
}

/** Passer tickerens kamp på dokumentet? → 'lige' | 'vendt' | null. */
function retning(t, doc) {
  const p = docPar(doc.id);
  if (!p || !t.h || !t.a) return null;
  const ko = kickoffMs(doc.data?.kickoff);
  if (!Number.isFinite(ko) || !Number.isFinite(t.ms) || Math.abs(ko - t.ms) > MAKS_KICKOFF_AFSTAND_MS) return null;
  if (t.h === p[0] && t.a === p[1]) return 'lige';
  if (t.h === p[1] && t.a === p[0]) return 'vendt';
  return null;
}

/** Kendt id for dokumentet (pinnet eller opdaget), eller null. */
function kendtId(doc) {
  const p = docPar(doc.id);
  const ko = kickoffMs(doc.data?.kickoff);
  if (!p || !Number.isFinite(ko)) return null;
  const passer = (par, ms) => (par === `${p[0]}-${p[1]}` || par === `${p[1]}-${p[0]}`)
    && Math.abs(ms - ko) <= MAKS_KICKOFF_AFSTAND_MS;
  for (const [id, [par, iso]] of Object.entries(EHF_KAMPE_HEM2026)) {
    if (passer(par, Date.parse(iso))) return id;
  }
  for (const [id, v] of opdaget) {
    if (v.par && passer(v.par, v.ms)) return id;
  }
  return null;
}

/** Kør fn over liste med højst `n` samtidige. Første fejl kaster (efter alle er færdige). */
async function medLoft(liste, n, fn) {
  const ud = new Array(liste.length);
  let i = 0;
  let fejl = null;
  const arbejder = async () => {
    while (i < liste.length) {
      const j = i++;
      try { ud[j] = await fn(liste[j]); } catch (e) { fejl = fejl || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, liste.length) }, arbejder));
  if (fejl) throw fejl;
  return ud;
}

/**
 * Prøv kandidat-id'er for dokumenter uden kendt id. Fejl i et enkelt
 * opdagelses-kald er harmløse (id'et prøves igen næste kørsel) — opdagelse
 * skriver intet, den lærer kun.
 *
 * `maks` er loftet for kørslen: minut-jobbet tager OPDAG_PR_KOERSEL (resten
 * næste minut). Kickoff-synken kører én gang i døgnet på en KOLD instans uden
 * opdagelses-kort og skal nå alle kandidater på én gang — med loftet 12 ville
 * kun 12 af hovedrundens 24 id'er blive fundet. Opdagelsen stopper, så snart
 * alle dokumenterne har et id (de resterende kandidater spørges ikke).
 */
async function opdag(fetchFn, docs, nowMs, { maks = OPDAG_PR_KOERSEL } = {}) {
  const mangler = docs.filter((d) => docPar(d.id) && kendtId(d) == null);
  if (mangler.length === 0) return;
  // Én opdagelse pr. kørsel: hentFaerdige og hentLive kaldes i samme minut.
  if (nowMs - sidstOpdaget < SVAR_TTL_MS) return;
  sidstOpdaget = nowMs;
  const pinnet = new Set(Object.keys(EHF_KAMPE_HEM2026));
  const kandidater = [];
  for (let n = OPDAG_FRA; n <= OPDAG_TIL && kandidater.length < maks; n += 1) {
    const id = `${OPDAG_PREFIX}${String(n).padStart(3, '0')}`;
    if (pinnet.has(id)) continue;
    const v = opdaget.get(id);
    if (v?.par) continue;
    if (v?.igen != null && nowMs < v.igen) continue;
    kandidater.push(id);
  }
  await medLoft(kandidater, SAMTIDIGE, async (id) => {
    // Alle har et id nu? Så er resten af kandidaterne spild.
    if (mangler.every((d) => kendtId(d) != null)) return;
    try {
      const t = laesTicker(await hentTicker(fetchFn, id, nowMs));
      if (t.par && Number.isFinite(t.ms)) opdaget.set(id, { par: t.par, ms: t.ms });
      else opdaget.set(id, { igen: nowMs + OPDAG_IGEN_MS });
      // Et kandidat-svar, ingen af dokumenterne bruger, smides ud med det samme
      // (Security «kan», 6/12 2026): kickoff-synken holder nowMs fast hele
      // kørslen, så TTL-udsmidningen i hentTicker rammer aldrig — op til 44
      // parsede svar blev liggende, og under 512 MiB var det for stramt, hvis
      // kilden sendte store svar. Kortet (opdaget) husker parret; svaret hentes
      // igen, hvis et dokument senere får brug for id'et.
      if (!mangler.some((d) => kendtId(d) === id)) svarCache.delete(id);
    } catch (e) {
      opdaget.set(id, { igen: nowMs + OPDAG_FEJL_IGEN_MS });
      console.warn(`ehf: opdagelse af ${id} fejlede (prøves igen om 5 min): ${e?.message || e}`);
    }
  });
}

/** Er dokumentet en knockoutkamp? FAIL-CLOSED uden gyldig knockoutFraRunde. */
function erKnockout(sync, doc) {
  if (sync?.knockoutFraRunde == null || sync.knockoutFraRunde === '') return true;
  const fra = Number(sync.knockoutFraRunde);
  if (!Number.isFinite(fra)) return true;
  return Number(doc.data?.round) >= fra;
}

/** Forlænget eller straffekast, aflæst af fase-navnene — eller null (ukendt). */
function klassificer(navne) {
  const alle = navne.join(' | ');
  if (/penalt|7m|7-m|7 m|shoot/.test(alle)) return 'straffe';
  if (/extra|overtime/.test(alle)) return 'forlaenget';
  return null;
}

/**
 * Facit for én tickerkamp i TICKERENS retning (h = lineup.homeTeam), eller null.
 * Rent; afgør kun, hvad kilden siger — valideringen bor i facit.js.
 */
function facitAfTicker(t, { knockout }) {
  const slutFase = t.faser.get(86);
  if (t.state !== 2 || !slutFase) return null;
  const f60 = t.faser.get(74);
  if (!knockout) {
    // Før knockout kan en kamp ikke forlænges: 86 er facit. Siger 74 noget
    // andet, er noget galt hos kilden — intet facit.
    if (f60 && (f60.h !== slutFase.h || f60.a !== slutFase.a)) {
      console.warn(`ehf: gruppekamp med 74 ${f60.h}-${f60.a} ≠ 86 ${slutFase.h}-${slutFase.a} — intet facit.`);
      return null;
    }
    return { home: slutFase.h, away: slutFase.a, slut: null };
  }
  if (!f60) return null;
  if (f60.h === slutFase.h && f60.a === slutFase.a) {
    // Afgjort i ordinær tid. Uafgjort uden slut kan ikke være knockout-facit.
    if (f60.h === f60.a) return null;
    return { home: f60.h, away: f60.a, slut: null };
  }
  if (f60.h !== f60.a || slutFase.h === slutFase.a) return null; // inkonsistent
  const afgjort = klassificer(t.navne);
  if (!afgjort) {
    console.warn(`ehf: knockoutkamp ${t.par} ${f60.h}-${f60.a} → ${slutFase.h}-${slutFase.a}, men afgørelsen kan ikke aflæses (${t.navne.join(', ')}) — ✍️.`);
    return null;
  }
  return { home: f60.h, away: f60.a, slut: { home: slutFase.h, away: slutFase.a, afgjort } };
}

/**
 * Er kampen i gang? Startet (state 1, eller 1. halvleg begyndt) og ikke slut.
 * «Slut» er KUN fase 86 «Match ended» — ikke state 2: pausens state er ikke
 * set, og var den 2, faldt pausen ud af stadigIGang, og live-tavs-alarmen gik
 * hver kampdag (QC). Facit kræver alligevel både state 2 og fase 86.
 */
function iGang(t) {
  if (t.faser.has(86)) return false;
  return t.state === 1 || t.faser.has(71);
}

/** Vores lukkede live-status. Forlænget/straffekast vises som blot DIREKTE ('ukendt'). */
function liveStatusAf(t) {
  const ph = t.phase.trim().toLowerCase();
  if (ph === '1st half') return 'foerste';
  if (ph === '2nd half') return 'anden';
  if (/half ?time|break|pause|1st half ended/.test(ph)) return 'pause';
  // Pausen kan stå som en fase-overgang uden egen phase-tekst: 1. halvleg
  // slut (72), 2. ikke begyndt (73).
  if (t.faser.has(72) && !t.faser.has(73)) return 'pause';
  if (t.faser.has(73) && !t.faser.has(74)) return 'anden';
  if (t.faser.has(71) && !t.faser.has(72)) return 'foerste';
  if (ph) console.warn(`ehf: ukendt fase "${t.phase.slice(0, 40)}" — vises som blot "direkte".`);
  return 'ukendt';
}

/**
 * Et OPDAGET id, hvis svar ikke længere passer på dokumentet, glemmes, så det
 * læses igen (Security 2: et knockout-id med pladsholder-hold, der senere får
 * de rigtige hold, hang ellers på det gamle par til næste kolde start).
 * Pinnede id'er glemmes ikke — de står i tabellen.
 */
function glemHvisOpdaget(id) {
  if (!Object.prototype.hasOwnProperty.call(EHF_KAMPE_HEM2026, id)) opdaget.delete(id);
}

/** Dokumenterne, provideren skal kigge på, med deres id. */
function medId(docs) {
  return docs.map((d) => ({ doc: d, id: kendtId(d) })).filter((x) => x.id != null);
}

/**
 * Er tickerens tid en PLADSHOLDER — præcis kl. 00:00 (UTC eller dansk tid)?
 * Ingen håndboldkamp starter ved midnat, men et knockout-id kan stå i
 * tickeren med de rigtige hold, før EHF har sat tiden (planens 6b). Synken
 * ville så lukke tippet på en semifinale dagen før — det værst tænkelige
 * tidspunkt at stjæle spænding (Spilfører). Obligatorisk vagt, ikke valgfri.
 * «Præcis» er minuttet: 00:00:00-00:00:59.
 */
function erPladsholderTid(ms) {
  if (!Number.isFinite(ms)) return false;
  const DOEGN = 24 * 60 * 60 * 1000;
  const utcMidnat = ((ms % DOEGN) + DOEGN) % DOEGN < 60 * 1000;
  // Første minut af en dansk dato: datoen et minut før er en anden.
  const kbhMidnat = kbhDato(ms) !== kbhDato(ms - 60 * 1000);
  return utcMidnat || kbhMidnat;
}

function kraevKampe(kampe, navn) {
  if (!Array.isArray(kampe)) throw new Error(`ehf: ${navn} kræver kampene (kontraktens 3. argument).`);
}

const ehf = {
  /**
   * Evne-markør: hentLive sender kampur (`minut`) og sidste mål. Klientens
   * LIVE_KAMPUR_PROVIDERE (spilEvner.js) spejles mod netop denne markør.
   */
  kampur: true,

  /**
   * @param {object} sync
   * @param {Function} fetchFn
   * @param {Array<{id:string,data:object}>} kampe
   * @param {number} [nowMs]
   */
  async hentFaerdige(sync, fetchFn, kampe, nowMs = Date.now()) {
    kraevKampe(kampe, 'hentFaerdige');
    const docs = kampe.filter((k) => {
      const d = k?.data || {};
      if (d.result != null && d.result !== '') return false;
      const ms = kickoffMs(d.kickoff);
      if (!Number.isFinite(ms)) return false;
      const alderMin = (nowMs - ms) / 60000;
      return alderMin >= FOERSTE_FACIT_MIN && alderMin <= MAKS_ALDER_DAGE * 1440;
    });
    if (docs.length === 0) return [];
    await opdag(fetchFn, docs, nowMs);
    // FACIT ISOLERES PR. KAMP (QC): modsat live er fravær her ikke et skrive-
    // signal, så én kamps brudte svar må ikke spærre de andres facit. Fejler
    // ALLE, kastes der — så bliver minut-kortet rødt i stedet for at sige «0 nye».
    const medIds = medId(docs);
    const fejl = [];
    const svar = await medLoft(medIds, SAMTIDIGE, async ({ doc, id }) => {
      let d;
      try { d = await hentTicker(fetchFn, id, nowMs); } catch (e) { fejl.push(e); return null; }
      const t = laesTicker(d);
      const r = retning(t, doc);
      if (!r) {
        console.warn(`ehf: ${id} passer ikke på ${doc.id} (${t.par ?? 'intet lineup'}) — intet facit.`);
        glemHvisOpdaget(id);
        return null;
      }
      const knockout = erKnockout(sync, doc);
      const f = facitAfTicker(t, { knockout });
      if (!f) return null;
      const vend = r === 'vendt';
      return {
        sourceKey: doc.id,
        kildeId: `ehf:${id}`,
        homeGoals: vend ? f.away : f.home,
        awayGoals: vend ? f.home : f.away,
        slut: !f.slut ? null : (vend
          ? { home: f.slut.away, away: f.slut.home, afgjort: f.slut.afgjort }
          : f.slut),
      };
    });
    if (fejl.length > 0 && fejl.length === medIds.length) throw fejl[0];
    for (const e of fejl) console.warn(`ehf: ${e?.message || e} — de øvrige kampes facit skrives.`);
    return svar.filter(Boolean);
  },

  /**
   * Live for kampene i vinduet. KASTER, hvis bare ét kald fejler: fravær er
   * et SKRIVE-signal i live-kernen (kampe væk fra stadigIGang markeres slut),
   * og en kamp, der tavst faldt ud, mens de andre lykkedes, ville holde
   * spillets puls frisk over en død stilling (QC på planen, 3/12 2026). Kastet
   * giver «Opdatering afbrudt» på kortene og live-tavs-alarmen — ærligt.
   */
  async hentLive(sync, fetchFn, kampe, nowMs = Date.now()) {
    kraevKampe(kampe, 'hentLive');
    const docs = kampe.filter((k) => {
      const d = k?.data || {};
      if (d.result != null && d.result !== '') return false;
      return Number.isFinite(kickoffMs(d.kickoff)) && kickoffMs(d.kickoff) <= nowMs;
    });
    if (docs.length === 0) return { events: [], stadigIGang: new Set() };
    await opdag(fetchFn, docs, nowMs);
    const svar = await medLoft(medId(docs), SAMTIDIGE, async ({ doc, id }) => {
      const t = laesTicker(await hentTicker(fetchFn, id, nowMs));
      const r = retning(t, doc);
      // Passer svaret ikke, ved vi INTET om kampen: den regnes for i gang
      // (ingen stilling skrives), så et forkert id aldrig giver et falsk
      // «Slut» på en kamp, der spilles (Security, mindre fund).
      if (!r) { glemHvisOpdaget(id); return { doc, igang: true }; }
      if (!iGang(t)) return { doc, igang: false };
      const cur = t.faser.get(0);
      if (!cur) return { doc, igang: true }; // i gang, men ingen brugbar stilling endnu
      const vend = r === 'vendt';
      const home = vend ? cur.a : cur.h;
      const away = vend ? cur.h : cur.a;
      const status = liveStatusAf(t);
      return {
        doc,
        igang: true,
        ev: {
          sourceKey: doc.id,
          home,
          away,
          status,
          // Kun til fejlsøgning i loggen — må ALDRIG renderes (kontrakten).
          statusRaw: `${t.phase} ${t.state ?? ''}`.trim().slice(0, 40),
          // BEGGE NØGLER ALTID MED, også som null (Quality Control): kernen
          // skriver med merge, og et udeladt felt ville lade den forrige
          // scorer stå under den nye stilling. I pausen står uret stille, og
          // kortet siger «ved pausen» — intet minut. 'ukendt' (forlænget,
          // straffekast) får sit minut: uret løber jo.
          minut: status === 'pause' ? null : minutAf(t.ur),
          sidsteMaal: sidsteMaalAf(t, r, home, away),
        },
      };
    });
    const ok = svar.filter(Boolean);
    return {
      events: ok.filter((x) => x.ev).map((x) => x.ev),
      // Bygget på i-gang-tilstanden, ikke på om stillingen kunne læses
      // (samme princip som PL's stadigIGang).
      stadigIGang: new Set(ok.filter((x) => x.igang).map((x) => x.doc.id)),
    };
  },

  /**
   * Kamptider fra tickeren (6/12 2026: Sverige–Slovakiet stod til 19:30Z,
   * tickeren og kampen sagde 14:30Z, og kampen stod åben for tips under og
   * efter kampen). Ejerens beslutning: kamptiden følger EHF.
   *
   * Udvalg: kampe UDEN facit med et læseligt kickoff, der højst er
   * MAKS_ALDER_DAGE gammelt (kun et `r{n}-{h}-{a}`-id kan få et kamp-id). Passerede kampe uden facit
   * er med, så en udsat kamp kan udløse genåbnings-alarmen i kernen. Kun en
   * kamp, hvis id er kendt (pinnet eller opdaget) OG hvis svar passer på
   * dokumentet (par + ≤36 t, `retning`), får en tid — synken kan derfor højst
   * flytte en kamp 36 t pr. skridt. En tickertid præcis ved midnat er en
   * pladsholder og giver INGEN tid (erPladsholderTid).
   *
   * Fejlisoleret som hentFaerdige: én kamps fejl koster ikke de andres tider;
   * fejler ALLE, kastes der (Drift-kortet bliver rødt). En kamp uden svar står
   * i kernens `ikkeTjekket` og gør kortet gult, hvis den er under 48 t ude.
   *
   * @param {object} sync
   * @param {Function} fetchFn
   * @param {Set<number>} runder  (ignoreres — dokumenterne afgrænser)
   * @param {Array<{id:string,data:object}>} kampe
   * @param {number} [nowMs]
   * @returns {Promise<Array<{sourceKey:string, kickoff:string}>>}
   */
  async hentKickoffs(sync, fetchFn, runder, kampe, nowMs = Date.now()) {
    kraevKampe(kampe, 'hentKickoffs');
    const docs = kampe.filter((k) => {
      const d = k?.data || {};
      if (d.result != null && d.result !== '') return false;
      // Et id uden `r{n}-{h}-{a}` får aldrig et kamp-id (kendtId), så det
      // falder fra i medId — intet eget filter (det var et ækvivalent mutant).
      const ms = kickoffMs(d.kickoff);
      if (!Number.isFinite(ms)) return false;
      return ms >= nowMs - MAKS_ALDER_DAGE * 24 * 60 * 60 * 1000;
    });
    if (docs.length === 0) return [];
    await opdag(fetchFn, docs, nowMs, { maks: OPDAG_TIL - OPDAG_FRA + 1 });
    const medIds = medId(docs);
    const fejl = [];
    const svar = await medLoft(medIds, SAMTIDIGE, async ({ doc, id }) => {
      let d;
      try { d = await hentTicker(fetchFn, id, nowMs); } catch (e) { fejl.push(e); return null; }
      const t = laesTicker(d);
      if (!retning(t, doc)) {
        console.warn(`ehf: ${id} passer ikke på ${doc.id} (${t.par ?? 'intet lineup'}) — ingen kamptid.`);
        glemHvisOpdaget(id);
        return null;
      }
      if (erPladsholderTid(t.ms)) {
        console.warn(`ehf: ${id} (${doc.id}) står til ${new Date(t.ms).toISOString()} i tickeren — en pladsholder ved midnat, ingen kamptid.`);
        return null;
      }
      return { sourceKey: doc.id, kickoff: new Date(t.ms).toISOString() };
    });
    if (fejl.length > 0 && fejl.length === medIds.length) throw fejl[0];
    for (const e of fejl) console.warn(`ehf: ${e?.message || e} — de øvrige kampes tider tjekkes.`);
    return svar.filter(Boolean);
  },

  /**
   * Spillets fase-katalog (ehfKampe.js), eller null. GATEN for «📋 Hent fra
   * EHF» sidder på SPILLET, ikke på provideren (QC): et EHF-spil uden
   * katalog har ingen knap, og callablen afviser det.
   */
  faseKatalog,

  /**
   * NÆSTE FASES KAMPE fra tickeren — FORSLAG til 📥-panelet, aldrig en
   * skrivning (faseForslag.js oversætter dem til formularrækker; serverens
   * tør-kørsel og alle V-regler gælder stadig).
   *
   * Spørger KUN om katalogets id'er for de givne faser — aldrig om et udeladt
   * id. Hvert id giver ét af:
   *   { ehfId, fase, ehfFase, faseNavn, ms, h, a }   et svar (h/a null = EHF
   *                                                  har ikke holdene endnu)
   *   { ehfId, fase, ehfFase, tom: true }            id'et svarer tomt
   *   { ehfId, fase, ehfFase, fejl: 'tekst' }        kaldet fejlede
   * — og `placeringskamp` (fx 5) på hver af dem, når id'et er en
   * placeringskamp i kataloget (063, kampen om 5. pladsen).
   * Fejlisoleret som hentKickoffs: én fejl er en melding; fejler ALLE, kastes
   * der. Svaret smides ud af cachen efter læsning (som opdag): callablen
   * holder nowMs fast, så TTL-udsmidningen rammer aldrig inden for kaldet, og
   * 24 parsede svar à 2-3 MB skal ikke ligge til instansen dør.
   *
   * @param {object} sync
   * @param {Function} fetchFn
   * @param {string} gameId
   * @param {string[]} faseNavne  spillets fasenavne (games.mjs faser[].navn)
   * @param {number} [nowMs]
   * @returns {Promise<{kilde:string, kampe:Array<object>, udeladt:string[]}>}
   */
  async hentFaseKampe(sync, fetchFn, gameId, faseNavne, nowMs = Date.now()) {
    const katalog = faseKatalog(gameId);
    if (!katalog) throw new Error(`ehf: «${gameId}» har intet fase-katalog — der er intet at hente.`);
    const oenskede = new Set(Array.isArray(faseNavne) ? faseNavne : []);
    const ids = Object.entries(katalog.kampe).filter(([, [fase]]) => oenskede.has(fase));
    const udeladt = Object.values(katalog.udeladt).filter((u) => oenskede.has(u.fase)).map((u) => u.tekst);
    if (ids.length === 0) return { kilde: katalog.kilde, kampe: [], udeladt };
    let fejlede = 0;
    let foersteFejl = null;
    const kampe = await medLoft(ids, SAMTIDIGE, async ([ehfId, [fase, ehfFase, placering]]) => {
      const id = { ehfId, fase, ehfFase, ...(placering != null ? { placeringskamp: placering } : {}) };
      let d;
      try {
        d = await hentTicker(fetchFn, ehfId, nowMs);
      } catch (e) {
        fejlede += 1;
        foersteFejl = foersteFejl || e;
        console.warn(`ehf: hentFaseKampe ${ehfId} fejlede: ${e?.message || e}`);
        return { ...id, fejl: String(e?.message || e).slice(0, 200) };
      }
      svarCache.delete(ehfId);
      if (!d.lineup || typeof d.lineup !== 'object') return { ...id, tom: true };
      const t = laesTicker(d);
      return { ...id, faseNavn: t.faseNavn, ms: t.ms, h: t.h, a: t.a };
    });
    if (fejlede === ids.length) throw foersteFejl;
    return { kilde: katalog.kilde, kampe, udeladt };
  },

  // INGEN hentStandings (grupperne regnes af kampene), INGEN hentXg.

  /** sourceKey ER dokument-id'et (provideren henter pr. dokument). */
  resolveDocs(sourceKeys, docIds) {
    const ids = new Set(docIds);
    const map = new Map();
    for (const k of sourceKeys) if (ids.has(k)) map.set(k, k);
    return map;
  },
};

module.exports = {
  ehf, laesTicker, facitAfTicker, liveStatusAf, iGang, klassificer, retning, kendtId, erKnockout,
  minutAf, sidsteMaalAf, sidsteMaalRaa, rentNavn, loebAf, rigtigeMaal, MAKS_KAMPUR_MIN, MAKS_NAVN,
  hentTicker, docPar, vores, erPladsholderTid, _nulstil, _cacheStoerrelse, SAMTIDIGE,
  EHF_KODE, TICKER_URL, MAKS_KICKOFF_AFSTAND_MS, FOERSTE_FACIT_MIN, MAKS_ALDER_DAGE, SVAR_TTL_MS,
  OPDAG_FRA, OPDAG_TIL, OPDAG_PR_KOERSEL, OPDAG_IGEN_MS, OPDAG_FEJL_IGEN_MS,
};
