'use strict';
// functions-platform/faser.js — TURNERINGENS FASEKALENDER (CommonJS).
//
// SPEJL af src/lib/faser.js. De to filer skal følges ad (CLAUDE.md), og
// pariteten er testdækket i faser.test.js. Serveren bruger den til
// Runde-Botten (næste runde og dagens navn); klienten til fladerne.
//
// HVORFOR EN KALENDER. I en liga er "runde 7" et ord, alle forstår, og den
// sidste OPRETTEDE runde er også sæsonens sidste. I en turnering er ingen af
// delene sandt: "runde" er et fase-ord i dansk håndbold (hovedrunden), og
// kampene til en fase findes først, når holdene kendes. Tælleren sagde derfor
// "Runde 6 af 6" efter den indledende runde, og Runde-Botten læste en manglende
// næste runde som "sæsonen er slut" (QC, blokerende fund 1-2).
//
// `game.faser` er ÉN kilde for fire spørgsmål, der før havde hver sit gæt:
//   (a) hvad en dag hedder        → rundeEtiket  ("Indledende runde · dag 2")
//   (b) hvor mange dage der er    → dagTaeller   ("Dag 7 af 17")
//   (c) at en fase kommer, selv om dens kampe ikke findes endnu
//                                 → ventendeRunde, naesteKalenderRunde, naesteFase
//   (d) om en runde er knockout   → erKnockout
// En kamp får INTET fase- eller knockout-felt: det udledes af `round`. ÉN
// undtagelse: en placeringskamp i en knockout-runde bærer `placeringskamp`
// (se PLACERINGSKAMPE nederst) — runden kan ikke skelne den fra fasens kampe.
//
// FORMEN (seedes fra scripts/games.mjs):
//   faser: [{ navn, bestemt?, fra, til, start, sidsteDato?, knockout?, antalKampe? }, …]
//     navn       'Hovedrunde'   — ubestemt form, står i etiketten
//     bestemt    'Hovedrunden'  — bestemt form til sætninger ("… lægges ind").
//                Dansk bøjning kan ikke udledes ('Kvartfinaler' → 'Kvartfinalerne'),
//                så den skrives; mangler den, bruges navn.
//     fra, til   runde-numre (= spilledage). Første fase starter i 1, og hver
//                fase starter dagen efter, den forrige sluttede — ingen huller,
//                intet overlap. Ellers passer "Dag 7 af 17" ikke.
//     start      'YYYY-MM-DD', fasens første spilledag (dansk dato). Den eneste
//                dato, kalenderen kender: dagene inden i en fase ligger ikke
//                fast (hviledage), så en kamps dato kommer fra dens kickoff.
//                Men de ligger ikke TÆTTERE end én runde pr. dag (se
//                formkontrollen), så næste fase kan tidligst starte forrige
//                fases start + dens antal dage.
//     sidsteDato 'YYYY-MM-DD', KUN på en fase med ÉN runde (fra = til), hvis
//                runde spilles over flere datoer — én tipdag over to aftener
//                (kvartfinalerne 26/1 og 27/1). Runden dækker start..sidsteDato,
//                og næste fase kan tidligst starte dagen efter sidsteDato.
//                Ikke `slut`: det er slutresultatet efter forlængelse på en
//                kamp (facit.js). En fase med FLERE runder har stadig én runde
//                pr. dato og får ikke feltet (formkontrollen afviser det) —
//                datoer pr. runde i fx et gruppespil over flere dage er en
//                senere udvidelse, der skal afvises højlydt, ikke gættes.
//     knockout   true for udslagsfaser.
//     antalKampe forventet antal kampe i fasen (til D9 og puljen).
//
// UDEN `faser` (Superligaen, Premier League) — eller med en kalender, der ikke
// består formkontrollen — giver hver funktion PRÆCIS dagens tekst ("Runde N",
// "Runde N af M"). En halvt skrevet kalender må ikke give halvt rigtige tal;
// så hellere de gamle. Gaten er evnen `harFaseKalender`, ikke sporten.

const FASE_NOEGLER = ['navn', 'bestemt', 'fra', 'til', 'start', 'sidsteDato', 'knockout', 'antalKampe'];

const UGEDAG_KORT = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'];
const UGEDAG_LANG = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
const MAANED = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august',
  'september', 'oktober', 'november', 'december'];

/** 'YYYY-MM-DD', og en dato der findes (ikke 2027-02-30). */
function gyldigDato(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 'YYYY-MM-DD' + n kalenderdage (UTC-regning på en ren dato — ingen sommertid). */
function plusDage(dato, n) {
  const [y, m, d] = dato.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Hvad er der galt med kalenderen? Tom liste = intet. Bruges af
 * scripts/games.test.mjs (før seed) og af `harFaseKalender` (ved hver læsning).
 * @param {unknown} faser
 * @returns {string[]}
 */
function faseKalenderFejl(faser) {
  if (!Array.isArray(faser) || faser.length === 0) return ['faser skal være en ikke-tom liste'];
  const fejl = [];
  let forrige = null;
  faser.forEach((f, i) => {
    const hvor = `fase ${i + 1}`;
    if (!f || typeof f !== 'object' || Array.isArray(f)) {
      fejl.push(`${hvor}: ikke et objekt`);
      forrige = null;
      return;
    }
    for (const k of Object.keys(f)) {
      if (!FASE_NOEGLER.includes(k)) fejl.push(`${hvor}: ukendt nøgle "${k}"`);
    }
    if (typeof f.navn !== 'string' || !f.navn.trim()) fejl.push(`${hvor}: navn mangler`);
    if (f.bestemt !== undefined && (typeof f.bestemt !== 'string' || !f.bestemt.trim())) {
      fejl.push(`${hvor}: bestemt skal være en tekst`);
    }
    const fraOk = Number.isInteger(f.fra) && f.fra >= 1;
    if (!fraOk) fejl.push(`${hvor}: fra skal være et rundenummer ≥ 1`);
    if (!(Number.isInteger(f.til) && fraOk && f.til >= f.fra)) fejl.push(`${hvor}: til skal være et rundenummer ≥ fra`);
    if (!gyldigDato(f.start)) fejl.push(`${hvor}: start skal være en dato (YYYY-MM-DD)`);
    if (f.sidsteDato !== undefined) {
      // (a) en dato EFTER start, (b) kun på en fase med én runde.
      if (!gyldigDato(f.sidsteDato)) {
        fejl.push(`${hvor}: sidsteDato skal være en dato (YYYY-MM-DD)`);
      } else if (gyldigDato(f.start) && f.sidsteDato <= f.start) {
        fejl.push(`${hvor}: sidsteDato ${f.sidsteDato} skal ligge efter start ${f.start}`);
      }
      if (fraOk && Number.isInteger(f.til) && f.til !== f.fra) {
        fejl.push(`${hvor}: sidsteDato er kun tilladt på en fase med én runde (fra = til) — fasen har runde ${f.fra}-${f.til}`);
      }
    }
    if (f.knockout !== undefined && typeof f.knockout !== 'boolean') fejl.push(`${hvor}: knockout skal være true/false`);
    if (f.antalKampe !== undefined && !(Number.isInteger(f.antalKampe) && f.antalKampe > 0)) {
      fejl.push(`${hvor}: antalKampe skal være et positivt heltal`);
    }
    if (i === 0 && fraOk && f.fra !== 1) fejl.push(`${hvor}: første fase skal starte i runde 1 (ikke ${f.fra})`);
    if (forrige) {
      if (fraOk && Number.isInteger(forrige.til) && f.fra !== forrige.til + 1) {
        fejl.push(`${hvor}: starter i runde ${f.fra}, men forrige fase sluttede i runde ${forrige.til} — ingen huller eller overlap`);
      }
      // ÉN RUNDE PR. DAG. Kalenderen FORUDSÆTTER, at en runde er én
      // spilledag ("Dag 7 af 17"), så en fase på 7 runder fra 20/1 har sin
      // sidste dag tidligst 26/1, og næste fase kan tidligst starte 27/1. En
      // fase fra 21/1 efter den ville være en tastefejl i enten `start` eller
      // `til` — og ventelinjen ville love en dato midt i forrige fase.
      // Hviledage er tilladt (senere start), tætpakning er ikke. Kontrollen
      // dækker også "start skal stige", for hver fase har mindst én dag. Er
      // forrige fases fra/til ugyldige, er det allerede meldt ovenfor.
      //
      // (c) En fase med `sidsteDato` slutter dér: næste fase kan tidligst
      // starte dagen efter. Er feltet ugyldigt, er det meldt ovenfor, og
      // kontrollen falder tilbage til én runde pr. dag.
      const forrigeOk = Number.isInteger(forrige.fra) && Number.isInteger(forrige.til) && forrige.til >= forrige.fra;
      if (forrigeOk && gyldigDato(f.start) && gyldigDato(forrige.start)) {
        const dageFoer = forrige.til - forrige.fra + 1;
        const medSidste = gyldigDato(forrige.sidsteDato) && forrige.sidsteDato > forrige.start;
        const tidligst = medSidste ? plusDage(forrige.sidsteDato, 1) : plusDage(forrige.start, dageFoer);
        if (f.start < tidligst) {
          fejl.push(medSidste
            ? `${hvor}: start ${f.start} ligger før ${tidligst} — forrige fase spilles fra ${forrige.start} til ${forrige.sidsteDato}`
            : `${hvor}: start ${f.start} ligger før ${tidligst} — forrige fase har ${dageFoer} ${dageFoer === 1 ? 'dag' : 'dage'} fra ${forrige.start} (én runde pr. dag)`);
        }
      }
    }
    forrige = f;
  });
  return fejl;
}

// Kalenderen slås op ved hver gentegning af Tip-fladen — formkontrollen huskes
// pr. liste. WeakMap: et nyt spil-dokument giver en ny liste og en ny kontrol.
const gyldigCache = new WeakMap();

/** EVNEN: har spillet en gyldig fasekalender? Alle flader gater på den. */
function harFaseKalender(game) {
  const faser = game?.faser;
  if (!Array.isArray(faser)) return false;
  if (!gyldigCache.has(faser)) gyldigCache.set(faser, faseKalenderFejl(faser).length === 0);
  return gyldigCache.get(faser);
}

/**
 * HAR SPILLET EN KALENDER, DER IKKE TÆLLER? `harFaseKalender` falder med vilje
 * tilbage til ligaens tekster — men tavst var det farligt: botten ville sige
 * "sæsonen er slut" efter den indledende runde, og ingen ville se hvorfor.
 *   null      → spillet har intet `faser`-felt (en liga: intet at advare om),
 *               eller kalenderen er gyldig.
 *   [fejl…]   → formkontrollens fejl. Serveren logger dem (Runde-Botten), og
 *               admin ser dem under Spil-tidsplan.
 */
function faseKalenderAdvarsel(game) {
  if (game?.faser == null) return null;
  if (harFaseKalender(game)) return null;
  return faseKalenderFejl(game.faser);
}

/** Kalenderens sidste runde (sidste fases `til`), eller null uden kalender. */
function sidsteKalenderRunde(game) {
  if (!harFaseKalender(game)) return null;
  return game.faser[game.faser.length - 1].til;
}

/**
 * Fasen, en runde hører til — med dagens nummer inden i fasen.
 * `dage` er antallet af RUNDER (tipdage), ikke af datoer.
 * `sidsteDato` står KUN på en fase med én runde: kalenderens `sidsteDato`,
 * ellers `start` (én dato). En fase med flere runder får den ikke — dér har
 * hver runde sin egen dato (rundeDatoer), og fasens sidste dato ville kun
 * være en nedre grænse (QC på planen, KAN K1).
 * @returns {{navn:string, bestemt:string, fra:number, til:number, start:string,
 *   sidsteDato?:string, knockout:boolean, antalKampe:number|null, dag:number,
 *   dage:number, nummer:number}|null}
 */
function faseFor(game, round) {
  if (!harFaseKalender(game) || !Number.isInteger(round)) return null;
  const i = game.faser.findIndex((f) => round >= f.fra && round <= f.til);
  if (i < 0) return null;
  const f = game.faser[i];
  return {
    navn: f.navn,
    bestemt: f.bestemt || f.navn,
    fra: f.fra,
    til: f.til,
    start: f.start,
    ...(f.fra === f.til ? { sidsteDato: f.sidsteDato || f.start } : {}),
    knockout: f.knockout === true,
    antalKampe: Number.isInteger(f.antalKampe) ? f.antalKampe : null,
    dag: round - f.fra + 1,
    dage: f.til - f.fra + 1,
    nummer: i + 1,
  };
}

/**
 * Rundens datoer (dansk dato) ifølge kalenderen: { foerste, sidste }.
 *   fase med flere runder:     én dato pr. runde — start + (runde − fra)
 *   fase med én runde:          start..sidsteDato (eller blot start)
 * null uden kalender eller uden for den.
 */
function rundeDatoer(game, round) {
  const f = faseFor(game, round);
  if (!f) return null;
  if (f.sidsteDato) return { foerste: f.start, sidste: f.sidsteDato };
  const d = plusDage(f.start, round - f.fra);
  return { foerste: d, sidste: d };
}

/**
 * Hvilken runde en dansk dato hører til ifølge kalenderen — omvendt af
 * rundeDatoer, så de to ikke kan drive fra hinanden. null uden for
 * kalenderen (en hviledag mellem to faser eller en dato uden for
 * turneringen). D9 (faseKampe.js, V4) udleder kampens runde med den, og en
 * kilde (D8) skal bruge samme regel.
 */
function rundeForDato(game, dato) {
  if (!gyldigDato(dato) || !harFaseKalender(game)) return null;
  for (const f of game.faser) {
    for (let r = f.fra; r <= f.til; r += 1) {
      const d = rundeDatoer(game, r);
      if (dato >= d.foerste && dato <= d.sidste) return r;
    }
  }
  return null;
}

/** Er runden en knockout-runde? Uden kalender: aldrig. */
function erKnockout(game, round) {
  return faseFor(game, round)?.knockout === true;
}

/** Navneordet for en runde: 'runde' (liga) eller 'dag' (turnering). */
function rundeNavneord(game) {
  return harFaseKalender(game) ? 'dag' : 'runde';
}

/** Flertal: 'runder' (liga) eller 'dage' (turnering). */
function rundeFlertal(game) {
  return harFaseKalender(game) ? 'dage' : 'runder';
}

/** Kort form med stort: "Runde 7" / "Dag 7". Til knapper og kolonner. */
function rundeKort(game, round) {
  return harFaseKalender(game) ? `Dag ${round}` : `Runde ${round}`;
}

/** Kort form inde i en sætning: "runde 7" / "dag 7". */
function rundeOrd(game, round) {
  return `${rundeNavneord(game)} ${round}`;
}

/**
 * Kolonne-overskriften for en runde, hvor pladsen er knap: "R7" (liga) /
 * "Dag 7" (turnering). "R7" er en forkortelse af et ord, ingen bruger i en
 * turnering ("runde" er et fase-ord dér), og "D7" kan ingen tyde. Uden
 * kalender: præcis som før.
 */
function rundeKolonne(game, round) {
  return harFaseKalender(game) ? `Dag ${round}` : `R${round}`;
}

// Ordene i en sætning om runder. Frosset: listen deles af alle kald.
// Forholdsordet følger med ("i runden", men "på dagen") — det kan ikke
// sættes foran et ord, der skifter.
const ORDENE_LIGA = Object.freeze({
  runde: 'runde', runden: 'runden', rundens: 'rundens', runder: 'runder', runderne: 'runderne',
  Runde: 'Runde', Runden: 'Runden', Rundens: 'Rundens', saesonen: 'sæsonen', saesonens: 'sæsonens',
  i: 'i', iRunden: 'i runden', iDenneRunde: 'i denne runde',
});
const ORDENE_TURNERING = Object.freeze({
  runde: 'dag', runden: 'dagen', rundens: 'dagens', runder: 'dage', runderne: 'dagene',
  Runde: 'Dag', Runden: 'Dagen', Rundens: 'Dagens', saesonen: 'turneringen', saesonens: 'turneringens',
  i: 'på', iRunden: 'på dagen', iDenneRunde: 'på denne dag',
});

/**
 * Ordene for "runde" i alle de bøjninger, en sætning skal bruge — og hvad
 * hele forløbet hedder ("sæsonen" / "turneringen"). Dansk bøjning kan ikke
 * udledes af grundformen, så de står skrevet. Uden kalender: ligaens ord,
 * præcis som teksterne altid har stået.
 * @returns {runde:string, runden:string, rundens:string, runder:string, runderne:string,
 *   Runde:string, Runden:string, Rundens:string, saesonen:string, saesonens:string,
 *   i:string, iRunden:string, iDenneRunde:string}
 *   `i` er forholdsordet alene («i»/«på»); `iRunden` og `iDenneRunde` er
 *   færdige led med forholdsord («i runden»/«på dagen», «i denne runde»/«på denne dag»).
 */
function rundeOrdene(game) {
  return harFaseKalender(game) ? ORDENE_TURNERING : ORDENE_LIGA;
}

/**
 * HVORNÅR PULJEN BLEV TIPPET, som et led efter «før»: «runde 20», når spillet
 * har en deadline-runde efter sin første (puljeLockRound > 1 — PL-foråret
 * lukker ved runde 20, efteråret ved runde 3), ellers «sæsonen» /
 * «turneringen». Liga-dialogen og guiden sagde før altid «før sæsonen» — og
 * det er forkert for et spil, hvis pulje lukker i runde 20.
 */
function puljeTippetFoer(game) {
  const r = game?.puljeLockRound;
  return Number.isInteger(r) && r > 1 ? rundeOrd(game, r) : rundeOrdene(game).saesonen;
}

/**
 * Har turneringen knockout-faser? Til tekster, der gælder HELE spillet
 * (invitationen, guiden) — en enkelt kamp spørger erKnockout(game, round).
 */
function harKnockout(game) {
  return harFaseKalender(game) && game.faser.some((f) => f.knockout === true);
}

/** Copenhagen-datoen for et tidspunkt som [år, måned (1-12), dag, ugedag (0=søn)]. */
function kbhDel(ms) {
  const dele = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Copenhagen', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short',
  }).formatToParts(new Date(ms));
  const v = (type) => dele.find((p) => p.type === type)?.value;
  const ugedag = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(v('weekday'));
  return [Number(v('year')), Number(v('month')), Number(v('day')), ugedag];
}

/** "tor 14/1" — dansk ugedag og dato for et kickoff (dansk tid). */
function kortDato(ms) {
  if (!Number.isFinite(ms)) return '';
  const [, m, d, u] = kbhDel(ms);
  return `${UGEDAG_KORT[u]} ${d}/${m}`;
}

/** 'YYYY-MM-DD' for dagen, et tidspunkt falder på i dansk tid. */
function kbhDato(ms) {
  const [y, m, d] = kbhDel(ms);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "søndag 18. januar" — en fases startdato i en sætning. */
function fmtFaseStart(start) {
  if (!gyldigDato(start)) return '';
  const [y, m, d] = start.split('-').map(Number);
  const u = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${UGEDAG_LANG[u]} ${d}. ${MAANED[m - 1]}`;
}

/**
 * Hvad runden hedder.
 *   uden kalender:  "Runde 7"                         (præcis som før)
 *   med kalender:   "Indledende runde · dag 2"        (fase over flere dage)
 *                   "Finaledag"                       (fase på én dag)
 *                   + " · tor 14/1", når foersteMs gives
 *                   + " · tir 26/1–ons 27/1", når også sidsteMs gives, og
 *                     de to kickoffs falder på hver sin danske dato (én
 *                     tipdag over to aftener). Samme dato: kun den ene.
 *   uden for den:   "Dag 18"                          (bør ikke ske; data-fejl)
 * Datoerne kommer fra rundens KAMPE, ikke fra kalenderen (QC B4): lægges alle
 * fire kvartfinaler på 27/1, siger etiketten ikke 26/1. Uden kickoff er der
 * ingen dato — som for alle andre runder.
 * @param {object} game
 * @param {number} round
 * @param {number} [foersteMs] rundens første kickoff — giver datoen med
 * @param {number} [sidsteMs]  rundens sidste kickoff — giver et datospænd
 */
function rundeEtiket(game, round, foersteMs, sidsteMs) {
  if (!harFaseKalender(game)) return `Runde ${round}`;
  const f = faseFor(game, round);
  if (!f) return `Dag ${round}`;
  const navn = f.dage > 1 ? `${f.navn} · dag ${f.dag}` : f.navn;
  if (!Number.isFinite(foersteMs)) return navn;
  const spaend = Number.isFinite(sidsteMs) && kbhDato(sidsteMs) !== kbhDato(foersteMs);
  return `${navn} · ${kortDato(foersteMs)}${spaend ? `–${kortDato(sidsteMs)}` : ''}`;
}

/**
 * Tælleren over rundevælgeren.
 *   uden kalender: "Runde 7 af 22"  — nævneren er sidste OPRETTEDE runde (som før)
 *   med kalender:  "Dag 7 af 17"    — nævneren er KALENDERENS sidste dag, så
 *                  den ikke siger "6 af 6", før hovedrunden er lagt ind.
 */
function dagTaeller(game, round, sidsteOprettede) {
  if (!harFaseKalender(game)) return `Runde ${round} af ${sidsteOprettede}`;
  return `Dag ${round} af ${sidsteKalenderRunde(game)}`;
}

/**
 * Næste runde ifølge kalenderen — også når dens kampe ikke er oprettet.
 * null, når kalenderen er udtømt, eller når spillet ikke har en.
 */
function naesteKalenderRunde(game, round) {
  const sidste = sidsteKalenderRunde(game);
  if (sidste == null || !Number.isInteger(round)) return null;
  return round + 1 <= sidste ? round + 1 : null;
}

/**
 * Den runde, der VENTER: kalenderens næste efter den sidst oprettede. Findes
 * den, er turneringen ikke slut — dens kampe er bare ikke lagt ind endnu.
 * Kræver en OPRETTET runde (heltal ≥ 1): uden kampe har Tip intet at stå på
 * (den viser "ingen kampe" før dette kaldes), så der er ingen "før dag 1"-tekst.
 * @returns {{runde:number, fase:object, foersteDag:boolean}|null}
 */
function ventendeRunde(game, sidsteOprettede) {
  if (!Number.isInteger(sidsteOprettede) || sidsteOprettede < 1) return null;
  const runde = naesteKalenderRunde(game, sidsteOprettede);
  if (runde == null) return null;
  const fase = faseFor(game, runde);
  return { runde, fase, foersteDag: fase.dag === 1 };
}

/**
 * Teksten på Tip, når der ikke er flere kampe at tippe, men kalenderen siger,
 * at der kommer flere. null, når der ikke venter noget (eller ingen kalender).
 *   "Hovedrunden lægges ind, så snart holdene kendes. Første kamp søndag 18. januar."
 * Er fasens startdag passeret, lover teksten ikke en dato, der er gået.
 */
function ventetekst(game, sidsteOprettede, nowMs) {
  const v = ventendeRunde(game, sidsteOprettede);
  if (!v) return null;
  if (!v.foersteDag) {
    return `${v.fase.navn} · dag ${v.fase.dag} lægges ind, så snart kampene er klar.`;
  }
  const dato = fmtFaseStart(v.fase.start);
  if (Number.isFinite(nowMs) && v.fase.start < kbhDato(nowMs)) {
    return `${v.fase.bestemt} skulle være begyndt ${dato}, men kampene er ikke lagt ind endnu.`;
  }
  return `${v.fase.bestemt} lægges ind, så snart holdene kendes. Første kamp ${dato}.`;
}

/**
 * Kalenderens næste fase set fra et tidspunkt: den første, hvis startdag
 * (dansk dato) er i dag eller senere. På startdagen er fasen stadig "næste" —
 * dens første kamp er ikke spillet. Til automatikken (D9), der skal vide,
 * hvilken fase den venter på, uden at kende de oprettede kampe.
 * @returns {object|null} samme form som faseFor (dag = 1)
 */
function naesteFase(game, nowMs) {
  if (!harFaseKalender(game) || !Number.isFinite(nowMs)) return null;
  const idag = kbhDato(nowMs);
  const f = game.faser.find((x) => x.start >= idag);
  return f ? faseFor(game, f.fra) : null;
}

// ---------------------------------------------------------------------------
// PLACERINGSKAMPE (Dame-EM 2026, ejeren 3/12 2026: «hvis 5. plads kampen ligger
// samtidig med semifinalerne, så lad den være med i den runde»).
//
// En placeringskamp spilles samme dag som en knockout-fase og ligger derfor i
// fasens RUNDE (én tipdag), men den hører IKKE til fasen: dens hold er ikke
// semifinalister, og ingen går videre fra den. Runden kan ikke skelne den fra
// fasens kampe, så kampen bærer et MÆRKE — `placeringskamp: 5` — som kun
// serveren skriver (functions-platform/faseKampe.js). Det er den ene
// undtagelse fra kontrakten øverst («en kamp får INTET fasefelt»).
//
// TO FELTER, TO OPGAVER:
//   kampen   `placeringskamp: <placering>` — hvad kampen ER. Alle læsere, der
//            tæller fasens kampe (puljeFacit.faseKampeKomplette/puljeFaseFejl,
//            faseKampe.forrigeFaseGrundlag/-Venter, grupper.fasensKampe), ser
//            bort fra en mærket kamp — og spørger KUN mærket (erPlaceringskamp),
//            aldrig konfigurationen. Falder mærket af, ligger der 3 kampe i en
//            fase med antalKampe 2, og så afregnes intet (fail-closed).
//   spillet  `placeringskampe: [{ runde, placering }]` — hvor der ER en plads.
//            Ved SIDEN AF `faser`, ikke i dem: faseKalenderFejl afviser ukendte
//            nøgler, og en ny fasenøgle, der seedes før klient og server kender
//            den, ville slå hele kalenderen ihjel. `antalKampe` forbliver
//            fasens eget antal (2): puljeKonfigFejl binder poolSize = 2 ×
//            antalKampe. Serveren kræver, at en runde med pladser lægges ind
//            i ÉN omgang med alle pladser fyldt (faseKampe.js, V13), så en glemt
//            markering ikke kan gøre fasen «hel» med forkerte hold.
//   `placeringskampe: []` betyder «ingen pladser» — nødudvejen (docs/drift.md):
//   seedGames merger og fjerner aldrig et felt, så en tom liste er den eneste
//   måde at tage pladsen af et spil igen.
// ---------------------------------------------------------------------------

const PLACERING_NOEGLER = ['runde', 'placering'];

/** Er kampen en placeringskamp? Spørger KUN mærket på kampen (fail-closed). */
function erPlaceringskamp(m) {
  return m?.placeringskamp != null;
}

/**
 * Hvad er der galt med spillets `placeringskampe`? Tom liste = intet — også
 * uden feltet og med en tom liste («ingen pladser»). Bruges af seedets
 * afvisning (puljeFacit.puljeSeedFejl), af Spil-tidsplan og af
 * harPlaceringskampe (ved hver læsning).
 * @returns {string[]}
 */
function placeringsKampeFejl(game) {
  const p = game?.placeringskampe;
  if (p == null) return [];
  if (!Array.isArray(p)) return ['placeringskampe skal være en liste'];
  if (p.length === 0) return [];
  if (!harFaseKalender(game)) return ['placeringskampe kræver en gyldig fasekalender'];
  const fejl = [];
  const set = new Set();
  p.forEach((x, i) => {
    const hvor = `placeringskamp ${i + 1}`;
    if (!x || typeof x !== 'object' || Array.isArray(x)) {
      fejl.push(`${hvor}: ikke et objekt`);
      return;
    }
    for (const k of Object.keys(x)) {
      if (!PLACERING_NOEGLER.includes(k)) fejl.push(`${hvor}: ukendt nøgle "${k}"`);
    }
    const f = Number.isInteger(x.runde) ? faseFor(game, x.runde) : null;
    if (!f) {
      fejl.push(`${hvor}: runde skal være en runde i kalenderen`);
    } else if (!f.knockout || f.fra !== f.til || !f.antalKampe) {
      fejl.push(`${hvor}: runde ${x.runde} («${f.navn}») skal være en knockout-fase med én runde og antalKampe`);
    }
    if (!(Number.isInteger(x.placering) && x.placering >= 5 && x.placering % 2 === 1)) {
      fejl.push(`${hvor}: placering skal være et ulige heltal ≥ 5 (3 er bronzen — en almindelig kamp)`);
    } else if (set.has(x.placering)) {
      fejl.push(`${hvor}: placering ${x.placering} står to gange`);
    } else {
      set.add(x.placering);
    }
  });
  return fejl;
}

/** EVNEN: har spillet gyldige pladser til placeringskampe? */
function harPlaceringskampe(game) {
  return Array.isArray(game?.placeringskampe) && game.placeringskampe.length > 0
    && placeringsKampeFejl(game).length === 0;
}

/**
 * Placeringerne, der har en plads i runden (stigende) — [] uden (gyldig)
 * konfiguration. En ugyldig konfiguration giver INGEN pladser: så forventer
 * dagen ikke 3 kampe på en forkert dag uden et ord (fejlen står under
 * Spil-tidsplan), og et mærke afvises af serveren.
 * @returns {number[]}
 */
function placeringerIRunde(game, runde) {
  if (!Number.isInteger(runde) || !harPlaceringskampe(game)) return [];
  return game.placeringskampe.filter((x) => x.runde === runde).map((x) => x.placering).sort((a, b) => a - b);
}

/** «kampen om 5. pladsen» — ÉN formulering til panelet, kortet og botten. */
function placeringTekst(n) {
  return Number.isInteger(n) ? `kampen om ${n}. pladsen` : 'en placeringskamp';
}

module.exports = {
  faseKalenderFejl, harFaseKalender, faseKalenderAdvarsel, sidsteKalenderRunde, faseFor, rundeDatoer, rundeForDato, erKnockout,
  rundeNavneord, rundeFlertal, rundeKort, rundeOrd, rundeKolonne, rundeOrdene, puljeTippetFoer, harKnockout, kortDato, kbhDato, fmtFaseStart, rundeEtiket, dagTaeller,
  naesteKalenderRunde, ventendeRunde, ventetekst, naesteFase,
  erPlaceringskamp, placeringsKampeFejl, harPlaceringskampe, placeringerIRunde, placeringTekst,
};
