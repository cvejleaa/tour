// ---------------------------------------------------------------------------
// functions-platform/superligaSync.js — resultat-synkens KERNER.
//
// Henter færdigspillede kampe fra spillets kilde (via provideren i
// syncProviders.js) og sætter kampens facit (result = 1X2) på det matchende
// dokument i games/{gameId}/matches. At skrive result udløser
// recomputeGameMatch (afregning + levende Elo).
//
// Alt kilde-specifikt — URL'er, parsing, status-oversættelse og hvordan en
// API-kamp genfinder sit dokument — bor i syncProviders.js. Herinde bor det,
// der er ens for alle ligaer: vagterne, batchingen, rækkefølgen og de tidlige
// exits. Kun ændrede facit skrives (idempotent).
// ---------------------------------------------------------------------------

const {
  PROVIDERS, SYNCED_GAMES, SEASON_ID, TOURNAMENT_ID, STAGE_ID,
  matchDocId, liveStatus, resultsUrl, liveUrl, standingsUrl, rundeTal,
} = require('./syncProviders');

const { kickoffPlan } = require('./seedFootball');
// driftlog er afhængighedsfrit, så der opstår ingen cyklus.
const { meldAlarm, loesDriftAlarmer } = require('./driftlog');
const { puljeLockFraRunde } = require('./pointOpdeling');
// Fasekalenderen (runde = dansk dato for en turnering): kickoff-synkens
// runde-vagt spejler retKickoffCore (faseKampe.js) og bruger samme helpers.
const { harFaseKalender, rundeForDato, kbhDato, rundeEtiket } = require('./faser');
// Facit-kontrakten: HVAD et facit-dokument er, ét sted for synk og hånd-vej.
const { facitFelter, erManuelFacit } = require('./facit');
const { puljeKonfig } = require('./superligaScoring');
const { officielHalvsaeson, officielFacit } = require('./puljeFacit');

const GAME_ID = 'superliga2627';

/** Er to slut-felter ens? null/undefined = intet slut. */
function sammeSlut(a, b) {
  if (a == null || b == null) return a == null && b == null;
  return a.home === b.home && a.away === b.away && a.afgjort === b.afgjort;
}

// Hvor længe efter kickoff vi holder øje med en kamp. En kamp varer ~2 timer;
// den sidste halve time er luft til forlænget spilletid, afbrydelser og API'ets
// egen forsinkelse. Vinduet er et LOFT, ikke en fast pris: så snart kampen har
// facit, holder vi op med at spørge.
const WINDOW_MS = 2.5 * 60 * 60 * 1000;

// Hvor længe der MINDST skal være gået siden kickoff, før vi tør kalde en kamp
// slut: 2×45 minutter plus pausen plus lidt tillægstid.
//
// Vagten findes for HALVLEGSPAUSEN. Melder kilden en kamp ud af sin
// inprogress-liste i de 15 minutter, ville fraværet blive læst som slutfløjt,
// og så sagde hver eneste kamp "Slut · afventer facit" midt i kampen — en løgn
// to gange pr. kamp, hver kamp. Vi ved ikke, om kilden gør det; vagten koster
// os ingenting, hvis den ikke gør, for en kamp der FAKTISK er slut, er altid
// mere end 95 minutter gammel.
const MIN_SPILLETID_MS = 95 * 60 * 1000;

/**
 * Kickoff-synkens fortids-margin (QC B1): den skemalagte kørsel afviser en
 * flytning af en fremtidig kamp til et tidspunkt, der er passeret eller
 * ligger mindre end dette ude — tippet ville lukke, før nogen så ændringen.
 */
const FORTID_MARGIN_MS = 10 * 60 * 1000;
/** Ufærdige kampe så tæt på, som kilden ikke gav en tid for, gør kortet gult (QC B2). */
const IKKE_TJEKKET_VINDUE_MS = 48 * 60 * 60 * 1000;

/** Millisekunder ud af et kickoff-felt (Firestore-Timestamp, Date eller streng). */
function kickoffMs(k) {
  if (k == null) return NaN;
  const ms = typeof k.toMillis === 'function' ? k.toMillis() : new Date(k).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

/**
 * Kampe, der er sat i gang inden for vinduet og STADIG mangler facit.
 *
 * Det er dette opslag, der gør ét kald i minuttet billigere end det gamle
 * kvarters-raster: en tom range-forespørgsel koster én enkelt læsning, mod de
 * 132 dokumenter syncResultsCore ellers henter hver gang. Uden for kampvinduet
 * er svaret tomt, og så røres hverken API eller resten af databasen.
 *
 * @returns {Promise<Array<{id:string, data:object}>>}
 */
async function pendingMatches(db, nowMs, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const snap = await db.collection('games').doc(gameId).collection('matches')
    .where('kickoff', '>=', new Date(nowMs - WINDOW_MS))
    .where('kickoff', '<=', new Date(nowMs))
    .get();
  return snap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter((m) => m.data.result == null || m.data.result === '');
}

/** Alle kampe i spillet, som {id, data} — ét opslag, der kan deles. */
async function allMatches(db, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const snap = await db.collection('games').doc(gameId).collection('matches').get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
}

/**
 * Kamplisten, som den ser ud EFTER et facit: de kampe, der netop fik facit
 * (`rettede` fra syncResultsCore), læses igen og udskiftes i listen.
 *
 * Sweep'et henter `alle` FØR facit-trinnet, og syncResultsCore ændrer ikke
 * listen. Alt, der læser den bagefter, så derfor en kamp, sweep'et SELV lige
 * havde afgjort, som om den stadig var uden facit: xG og kampdetaljer sprang
 * den over og skrev «alle færdige kampe har …», og strandede-alarmen skulle
 * have et særskilt fradrag for ikke at melde den. Kampen ventede så en time
 * på næste sweep uden målscorere, halvleg og xG (Brighton–United 2/1 2027:
 * sweep'et vandt kapløbet med minut-synken og tog dermed begge de hurtige
 * veje til detaljerne med sig).
 *
 * ÉN regel, ét sted: en kamp, der lige har fået facit, går kun videre til de
 * næste trin med FRISKE data. Kan de ikke skaffes (læsningen fejler, eller
 * dokumentet er væk), tages den ud af listen i denne kørsel og venter til
 * næste sweep — hellere det end at give xG/detaljer/alarmen et billede, der
 * vides at være forældet. Kaster aldrig: en fejl her må ikke koste tabel,
 * alarm eller næste spil.
 *
 * Ingen fletning af de skrevne felter i hukommelsen: datasættet bærer
 * sentinels (serverTimestamp, FieldValue.delete), og en fletning ville være en
 * kopi af Firestores merge-regler. Mangler et mål i en sådan kopi, svarer
 * detaljerAf 'uenig', og kampen går i syv døgns karantæne.
 *
 * Pris: én læsning pr. netop rettet kamp — typisk nul (samme array tilbage).
 *
 * @param {Array<{id:string, data:object}>} alle  listen fra allMatches
 * @param {string[]} rettede  kamp-id'er, der netop fik facit
 * @returns {Promise<Array<{id:string, data:object}>>}
 */
async function medFriskeKampe(db, gameId, alle, rettede) {
  const ids = new Set(Array.isArray(rettede) ? rettede.filter(Boolean) : []);
  if (!ids.size) return alle;
  const friske = new Map();
  try {
    const col = db.collection('games').doc(gameId || GAME_ID).collection('matches');
    for (const id of ids) {
      const snap = await col.doc(id).get();
      if (snap?.exists) friske.set(id, snap.data());
    }
  } catch (err) {
    console.warn(`Kunne ikke genlæse netop afgjorte kampe i ${gameId} — de venter til næste sweep:`, err?.message || err);
  }
  return alle.flatMap((m) => {
    if (!ids.has(m.id)) return [m];
    return friske.has(m.id) ? [{ id: m.id, data: friske.get(m.id) }] : [];
  });
}

/**
 * Kampe, der for længst er begyndt og STADIG mangler facit — dem vinduet har
 * sluppet. Ren funktion over en liste, så sweep'et kan nøjes med ÉT opslag
 * frem for at skanne de 132 kampe to gange.
 *
 * Findes der nogen af dem, er point ikke afregnet, og ingen ville opdage det:
 * puljebonussen kræver, at ALLE kampe har mål, så én strandet kamp blokerer
 * hele sæsonafregningen.
 *
 * Alt, vi ikke kan læse et tidspunkt ud af, rapporteres. Det er den sikre
 * retning: en kamp med et ubrugeligt kickoff kan aldrig komme i et vindue, så
 * tav alarmen om den, ville den stå uafregnet for evigt — og netop de
 * dokumenter, hvor data ser mærkelige ud, er dem man helst vil høre om.
 */
function strandedMatches(matches, nowMs) {
  const graense = nowMs - WINDOW_MS;
  return matches
    .filter((m) => m.data.result == null || m.data.result === '')
    .filter((m) => {
      const k = m.data.kickoff;
      if (k == null) return true;
      const ms = typeof k.toMillis === 'function' ? k.toMillis() : new Date(k).getTime();
      if (!Number.isFinite(ms)) return true; // tom streng, skrald, råt objekt
      return ms < graense;
    });
}

/** 1X2-udfald af mål (spejler superligaScoring.outcomeFromScore). */
function outcomeFromScore(h, a) {
  if (h == null || a == null) return null;
  const hn = Number(h);
  const an = Number(a);
  if (!Number.isFinite(hn) || !Number.isFinite(an)) return null;
  if (hn > an) return '1';
  if (hn < an) return '2';
  return 'X';
}

/**
 * Spillets provider + synk-konfiguration ud af opts — med Superligaen som
 * default, så alle eksisterende kaldeveje (og den manuelle synk uden
 * argumenter) opfører sig som før. opts.seasonId/stageId respekteres stadig
 * som enkeltfelts-overrides, fordi den manuelle synk og testene bruger dem.
 */
function providerAfOpts(opts) {
  const provider = opts.provider || PROVIDERS.superliga;
  const sync = opts.sync || {
    seasonId: opts.seasonId || SEASON_ID,
    stageId: opts.stageId || STAGE_ID,
  };
  return { provider, sync };
}

/**
 * Kernen (uden Cloud Functions-wrapper — kan unit-testes med injiceret fetch/db).
 * @param {object} db
 * @param {object} FieldValue
 * @param {{fetchFn?:Function, gameId?:string, seasonId?:number,
 *          provider?:object, sync?:object,
 *          only?:Array<{id:string,data:object}>}} [opts]
 * @returns {Promise<{checked:number, updated:number, rettede:string[],
 *          manuelle:string[], manuelleUenige:Array<{id:string, home:?string,
 *          away:?string, haand:{home:*, away:*}, kilde:{home:*, away:*}}>}>}
 *   manuelleUenige bærer holdnavne og BEGGE stillinger, så fladen og
 *   Drift-kortet kan sige "i hånden 1-1, kilden 2-1" — ikke kun et id.
 */
async function syncResultsCore(db, FieldValue, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const fetchFn = opts.fetchFn || fetch;
  const { provider, sync } = providerAfOpts(opts);

  // Nuværende kamp-dokumenter (så vi kun skriver ændrede facit).
  //
  // opts.only er kampene fra pendingMatches — dem der er i gang lige nu. Uden
  // den henter vi alle 132, og ved ét kald i minuttet ville det alene løbe op
  // i ~40.000 læsninger på en kampdag. Den manuelle synk sender ingen `only`
  // og gennemgår derfor stadig hele sæsonen.
  const matchesCol = db.collection('games').doc(gameId).collection('matches');
  const current = new Map();
  if (opts.only) {
    opts.only.forEach((m) => current.set(m.id, m.data));
  } else {
    const snap = await matchesCol.get();
    snap.docs.forEach((d) => current.set(d.id, d.data()));
  }

  // Kampene gives MED til provideren (valgfrit 3. argument i kontrakten): en
  // kilde med kvote (Highlightly) spørger kun om de datoer, hvor en kamp kan
  // have fået facit. Superligaen og PL ignorerer argumentet. Listen er læst
  // FØR API-kaldet, som den altid har været — kapløbet med facit i hånden
  // afgøres af transaktionen nedenfor, ikke af rækkefølgen her.
  const events = await provider.hentFaerdige(
    sync, fetchFn, [...current].map(([id, data]) => ({ id, data })), opts.nowMs ?? Date.now(),
  );

  // Hvordan en API-kamp genfinder sit dokument, er providerens viden — SL
  // genskaber seed-id'et af runde+holdnavne, PL slår kilde-id'et op som
  // suffiks. Ukendte nøgler er udeladt af mappet og springes over som altid.
  // Tredje argument (valgfrit i kontrakten): dokumenternes data, så en kilde
  // uden stabilt id (Highlightly) kan vælge kampen med nærmeste kickoff.
  const resolved = provider.resolveDocs(events.map((e) => e.sourceKey), current.keys(), current);

  // Skrivningerne samles og lægges i ÉN transaktion nedenfor (ikke en batch)
  // — se dér hvorfor.
  const tilSkriv = [];
  // Kampe med facit sat i hånden, som kilden OGSÅ har et facit for. De røres
  // ikke (se nedenfor), men tælles, så "⬇️ Synk resultater nu" kan sige det —
  // og `uenige` er dem, hvor kilden siger noget ANDET end hånden. Det er dem,
  // et menneske skal kigge på: enten var tastningen forkert, eller kilden er.
  const manuelle = [];
  const manuelleUenige = [];
  const meldManuel = (id, kamp, e) => {
    manuelle.push(id);
    if (kamp.result !== outcomeFromScore(e.homeGoals, e.awayGoals)
      || kamp.homeGoals !== e.homeGoals || kamp.awayGoals !== e.awayGoals
      || !sammeSlut(kamp.slut, e.slut)) {
      manuelleUenige.push({
        id,
        home: kamp.home ?? null,
        away: kamp.away ?? null,
        haand: { home: kamp.homeGoals ?? null, away: kamp.awayGoals ?? null },
        kilde: { home: e.homeGoals, away: e.awayGoals },
      });
    }
  };
  for (const e of events) {
    const id = resolved.get(e.sourceKey);
    const cur = id == null ? null : current.get(id);
    if (!cur) continue; // ukendt kamp (bør ikke ske — samme kilde som seedet)
    // `slut` (forlængelse/straffekast) kun fra en kilde, der leverer det —
    // facitFelter forkaster HELE facit, hvis slut modsiger stillingen.
    const felter = facitFelter({ home: e.homeGoals, away: e.awayGoals, slut: e.slut ?? null });
    if (!felter) continue;
    const { result } = felter;
    // FACIT I HÅNDEN ER FREDET. Uden vagten ville en kilde, der fejlparser,
    // vinde over nødbremsen ved næste kørsel — hvert minut i kampvinduet og
    // hver time i sweep'et — og hver gang afregne point om. Kampen gives
    // tilbage til synken med "Lad synken overtage igen" (manuelFacit.js).
    if (erManuelFacit(cur)) {
      meldManuel(id, cur, e);
      continue;
    }
    // Sammenlign på BÅDE facit og mål. Så længe kun facit talte, kunne en
    // rettet score aldrig komme ind: 2-1 → 3-1 er samme 1X2, så dokumentet
    // blev sprunget over for altid — også ved manuel synk. Usynligt dengang
    // målene ikke blev vist; synligt nu, hvor de står på kampkortet.
    // ...og på om der stadig ligger en live-stilling, der skal ryddes. Uden
    // det sidste led kunne en kamp, hvor facit og den sidste live-skrivning
    // landede i samme kørsel, stå med BÅDE slutresultat og "DIREKTE" for evigt.
    if (cur.result === result
        && cur.homeGoals === e.homeGoals
        && cur.awayGoals === e.awayGoals
        // ...og på slutresultatet: et tidligt «Finished» uden slut skal kunne
        // afløses af kildens «Finished after extra time» med slut.
        && sammeSlut(cur.slut, felter.slut)
        && cur.live == null
        && cur.liveMaal == null) continue;
    tilSkriv.push({ id, e, data: {
      // result, homeGoals, awayGoals, status — facit-kontrakten (facit.js).
      ...felter,
      resultSyncedAt: FieldValue.serverTimestamp(),
      // Facit slår live. Rydningen ligger HER og ikke i live-stien, fordi
      // sweep'et også sætter facit — og så er det den eneste kørsel, der kan
      // rydde op efter en kamp, minut-synken ikke nåede.
      live: FieldValue.delete(),
      // Live-målene (opgave #78) ryddes af FACIT, samme sted og af samme
      // grund: den validerede liste (kampDetaljer) afløser dem. Leddet i
      // skip-vagten ovenfor er den anden halvdel — uden det ville en kamp,
      // der fik facit og sidste live-skrivning i samme kørsel, beholde
      // begge lister for evigt.
      liveMaal: FieldValue.delete(),
      // Et slut, kilden ikke længere står ved, skal væk — merge ville ellers
      // lade det gamle stå ved siden af det nye facit. Kun når der ER et
      // (Superligaen og PL har det aldrig, så deres payload er uændret).
      ...(cur.slut != null && felter.slut == null ? { slut: FieldValue.delete() } : {}),
    } });
  }
  // KAPLØBET MED FACIT I HÅNDEN. Kampene ovenfor er læst FØR API-kaldet —
  // minut-synken har dem fra pendingMatches, sweep'et fra sin fælles liste.
  // Sætter en admin facit i hånden i mellemtiden, ville en blind batch.set
  // skrive kildens tal oven i nødbremsen. Derfor skrives der i én transaktion,
  // der LÆSER MÆRKET IGEN på præcis de kampe, der skal skrives, og springer
  // dem over, der er blevet manuelle. Én kapret kamp vælter altså ikke de
  // andre: den meldes som manuel, resten skrives. (Den anden retning er
  // dækket af manuelFacit.opdaterUaendret: lander synken først, afvises
  // hånd-skrivningen med "Kampen blev ændret, mens du kiggede".)
  //
  // Prisen er én læsning pr. kamp, der faktisk FÅR facit — typisk nul.
  // Payloaden er uændret for Superligaen og Premier League (bevist med
  // toEqual i superligaSync.test.js).
  const rettede = [];
  if (tilSkriv.length) {
    const kapret = await db.runTransaction(async (tx) => {
      // Lokalt pr. forsøg: transaktionen kan køres igen ved konflikt.
      const fundet = [];
      const refs = tilSkriv.map((w) => matchesCol.doc(w.id));
      const snaps = await tx.getAll(...refs);
      snaps.forEach((snap, i) => {
        const frisk = snap.exists ? snap.data() : null;
        if (erManuelFacit(frisk)) { fundet.push({ w: tilSkriv[i], frisk }); return; }
        tx.set(refs[i], tilSkriv[i].data, { merge: true });
      });
      return fundet;
    });
    const kapretIds = new Set(kapret.map((k) => k.w.id));
    for (const { w, frisk } of kapret) meldManuel(w.id, frisk, w.e);
    for (const w of tilSkriv) if (!kapretIds.has(w.id)) rettede.push(w.id);
  }
  // rettede: hvilke kampe der netop fik facit. Sweep'et genlæser netop dem
  // (medFriskeKampe), så xG, kampdetaljer og strandede-alarmen ser facit i
  // samme kørsel — uden at skanne alle 132 kampe en ekstra gang. Minut-synken
  // henter deres målscorere (efterFacitDetaljer).
  // checked tæller KILDE-KAMPE, ikke events: Highlightly beskriver hver kamp
  // to gange (begge retninger, samme `kildeId`). SL/PL har intet kildeId, og
  // for dem er tallet events.length som før.
  const checked = new Set(events.map((e) => e.kildeId ?? e.sourceKey)).size;
  return { checked, updated: rettede.length, rettede, manuelle, manuelleUenige };
}

/**
 * Er to «sidste mål» det samme? null/udeladt er ens; ellers sammenlignes de
 * felter, kortet viser og gater på.
 */
function sammeMaal(x, y) {
  const a = x ?? null;
  const b = y ?? null;
  if (a === null || b === null) return a === b;
  return a.navn === b.navn && a.side === b.side && a.minut === b.minut
    && a.home === b.home && a.away === b.away && (a.loeb ?? null) === (b.loeb ?? null);
}

/**
 * Levende stilling på kampe, der er i gang lige nu.
 *
 * Skriver KUN til feltet `live` — aldrig result, homeGoals, awayGoals eller
 * status. Det er ikke en høflighed: matchOutcome() i gameScoring udleder facit
 * FRA MÅLENE, når result mangler, så en levende 1-0 i homeGoals ville flytte
 * Elo på en halvlegsstilling, standse friske odds og få runden til at se
 * afgjort ud — hvorefter snapshotRoundRanks og Runde-Botten fyrer idempotent,
 * så det RIGTIGE snapshot aldrig blev taget. Og settlePuljeBets ville regne
 * kampen for spillet.
 *
 * Ét map-felt og ikke fire løse: så er rydningen én delete og kan ikke gøres
 * halvt.
 *
 * @param {{fetchFn?:Function, gameId?:string, seasonId?:number, nowMs?:number,
 *          only?:Array<{id:string,data:object}>}} [opts]
 * @returns {Promise<{live:number, skrevet:number, sluttet:number, sluttede:string[]}>}
 */
async function syncLiveCore(db, FieldValue, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const fetchFn = opts.fetchFn || fetch;
  const nowMs = opts.nowMs ?? Date.now();
  const { provider, sync } = providerAfOpts(opts);

  // Provideren SKAL kaste på et svar uden liste (se kontrakten): fravær af
  // data er et SKRIVE-signal her (det markerer kampe slut), så et svar, vi
  // ikke forstod, må aldrig ligne "ingen kampe i gang".
  //
  // stadigIGang === null betyder "kilden kan ikke levere live" (kontrakten):
  // så ved vi INTET om, hvem der stadig spiller, og slut-markeringen springes
  // over. En tom Set ville betyde det modsatte — alle kampe væk fra listen —
  // og give hver spillende kamp et falsk "Slut".
  // hentLive er VALGFRI (Highlightly har den ikke — kvoten tåler ikke live).
  // Uden den: intet skrevet, ingen puls — og tjekLivePuls har intet at
  // melde, for ingen kamp får en levende stilling.
  if (typeof provider.hentLive !== 'function') {
    return { live: 0, skrevet: 0, sluttet: 0, sluttede: [], pulsSkrevet: false, understoettet: false };
  }
  // Kampene gives MED (3. argument, som hentFaerdige): en kilde, der henter
  // PR. KAMP (EHF), har ingen sæsonliste og skal vide, hvilke kampe vinduet
  // holder. Superligaen og PL ignorerer argumentet. nowMs (4.) er kørslens
  // servertid: Superligaens kampur regnes af kildens tidsstempler mod den —
  // samme tid som pulsen, det rejses med.
  const current = new Map((opts.only || []).map((m) => [m.id, m.data]));
  const { events, stadigIGang } = await provider.hentLive(
    sync, fetchFn, [...current].map(([id, data]) => ({ id, data })), nowMs,
  );

  // Én opløsning for BÅDE stillings-events og stadig-i-gang-nøglerne, så
  // slut-løkken nedenfor kan sammenligne på dokument-id'er.
  const resolved = provider.resolveDocs(
    [...new Set([...events.map((e) => e.sourceKey), ...(stadigIGang || [])])],
    current.keys(),
    current,
  );
  const stadigDocs = stadigIGang == null
    ? null
    : new Set([...stadigIGang].map((k) => resolved.get(k)).filter((v) => v != null));

  const matchesCol = db.collection('games').doc(gameId).collection('matches');
  const batch = db.batch();
  let skrevet = 0;
  for (const e of events) {
    const id = resolved.get(e.sourceKey);
    const cur = id == null ? null : current.get(id);
    if (!cur) continue;
    if (cur.result != null && cur.result !== '') continue; // facit slår live
    const f = cur.live;
    // Skriv KUN når stillingen eller halvlegen faktisk har flyttet sig. Hvert
    // kampdokument lyttes på af hver åben browser, så en skrivning uden
    // ændring koster én læsning pr. klient — og under en kamp sidder folk der.
    //
    // KAMPUR OG SIDSTE MÅL (kun kilder, der sender nøglerne — i dag EHF)
    // sammenlignes med, ellers ville uret aldrig blive skrevet. Kilder UDEN
    // nøglerne skriver præcis som før. Nøglen skrives også som null: med
    // merge fletter Firestore dybt, og et udeladt felt ville lade den forrige
    // scorer stå under en ny stilling.
    const harUr = Object.prototype.hasOwnProperty.call(e, 'minut');
    const harMaal = Object.prototype.hasOwnProperty.call(e, 'sidsteMaal');
    const stillingSamme = !!f && f.home === e.home && f.away === e.away && f.status === e.status;
    if (stillingSamme
      && (!harUr || (f.minut ?? null) === (e.minut ?? null))
      && (!harMaal || sammeMaal(f.sidsteMaal, e.sidsteMaal))) continue;
    const live = {
      home: e.home,
      away: e.away,
      status: e.status,
      // Kun til fejlsøgning i loggen — må ALDRIG renderes. Klippet af
      // provideren: feltet kommer fra en fremmed kilde og udleveres til
      // alle klienter. Det renderes ikke i dag — og skal ikke kunne blive
      // en fælde for den, der en dag beslutter at vise det.
      statusRaw: e.statusRaw,
    };
    // `at` er hvornår STILLINGEN sidst flyttede sig — ikke uret. Et skift af
    // minuttet alene lader den stå (merge bevarer den gamle værdi).
    if (!stillingSamme) live.at = nowMs;
    if (harUr) live.minut = e.minut ?? null;
    if (harMaal) live.sidsteMaal = e.sidsteMaal ?? null;
    batch.set(matchesCol.doc(id), { live }, { merge: true });
    skrevet += 1;
  }

  // Er kampen forsvundet fra kildens liste, er den ikke i gang længere — og så
  // skal "DIREKTE" væk med det samme.
  //
  // Uden dette led kunne live KUN ryddes af facit. Kilden flytter ikke en kamp
  // fra 'inprogress' til 'finished' i samme øjeblik, så i hullet imellem stod
  // kortet med en rød, levende stilling på en kamp, der var fløjtet af. Værre:
  // pendingMatches slipper kampen 2,5 time efter kickoff, så landede facit
  // ikke inden da, rørte minut-synken den aldrig igen, og stillingen blev
  // stående til nattens sweep.
  //
  // Vi MARKERER, vi sletter ikke. Første udgave slettede feltet, og det kostede
  // en ægte fejl: en kamp, der stadig blev spillet, fik tallet visket ud, fordi
  // ét enkelt fravær fra kildens liste blev taget som bevis for slutfløjt. Et
  // fravær er et svagt signal — kilden kan flakke, og den melder fra, før den
  // melder facit. At slette på det signal modsiger klientens eget princip i
  // footballRounds.js: "Forældet, ikke forsvundet ... vi sletter aldrig
  // stillingen, vi dæmper den."
  //
  // Med 'slut' bliver tallet stående, kortet siger "Slut · afventer facit", og
  // et flakkende minut koster et forkert "Slut" i 60 sekunder i stedet for et
  // slettet resultat. Kommer kampen igen i kildens liste, skriver løkken
  // ovenfor den levende status tilbage — status er forskellig, så skrive-
  // vagten slipper den igennem. Selvhelbredende.
  //
  // Feltet ryddes stadig — men af facit (syncResultsCore), som er det stærke
  // signal. Indtil da er "Slut · afventer facit" sandt.
  //
  // Kun kampe, vi har spurgt om (opts.only), kun dem der faktisk HAR en
  // live-stilling, og kun dem der ikke allerede er markeret: ellers ville hvert
  // minut uden kampe koste en tom skrivning pr. kamp i vinduet.
  let sluttet = 0;
  const sluttede = [];
  // stadigDocs === null: kilden kan ikke fortælle, hvem der stadig spiller —
  // så er der intet fraværs-signal at markere slut på (se kontrakten).
  for (const m of (stadigDocs == null ? [] : (opts.only || []))) {
    const f = m.data.live;
    if (f == null) continue;
    // Facit slår live — samme vagt som skriveløkken har. Lander resultatet i
    // vinduet mellem pendingMatches og denne løkke, ville vi ellers hæfte en
    // live-stilling tilbage på en kamp, der lige er afgjort.
    if (m.data.result != null && m.data.result !== '') continue;
    if (stadigDocs.has(m.id)) continue;
    if (f.status === 'slut') continue;
    // En afbrudt kamp er ikke slut, den er afbrudt. Overskrev vi statussen her,
    // ville kortet holde op med at sige "Afbrudt" og begynde at sige "Slut",
    // og det er en anden — og forkert — påstand.
    if (f.status === 'afbrudt') continue;
    // Kan kampen overhovedet være slut endnu? Se MIN_SPILLETID_MS. Uden
    // kickoff kan vi ikke afgøre det; så markerer vi, for markeringen er
    // ikke-destruktiv, og alternativet var at lade kortet sige DIREKTE.
    const ko = kickoffMs(m.data.kickoff);
    if (Number.isFinite(ko) && nowMs - ko < MIN_SPILLETID_MS) continue;
    // `at` beholdes med vilje: det fortæller, hvornår stillingen sidst flyttede
    // sig, og det bliver ikke sandere af, at kampen er fløjtet af.
    batch.set(matchesCol.doc(m.id), { live: { ...f, status: 'slut' } }, { merge: true });
    sluttet += 1;
    sluttede.push(m.id);
  }

  if (skrevet || sluttet) await batch.commit();

  // Pulsen. Uden den ville et 0-0, der står stille i 40 minutter, give et
  // live.at fra kampens start — og kortet ville se dødt ud, selv om synken
  // kørte fint. Ét felt på SPIL-dokumentet i stedet for på hver kamp: det
  // koster én læsning pr. klient i minuttet frem for én pr. kamp, og useGame
  // lytter på dokumentet i forvejen. Ingen trigger hænger på games/{id}.
  //
  // KUN når mindst én live-hændelse hører til SPILLET (Security-fund):
  // kildernes lister er hele ligaen, så en fremmed kamp — en anden rundes
  // weekend, en playoff-kamp uden dokument — må ikke kunne holde pulsen
  // falsk-frisk; så slog klientens "forældet"-dæmpning aldrig til på en
  // strandet stilling. resolved indeholder netop kun nøgler med dokument.
  const pulsSkrevet = events.some((e) => resolved.get(e.sourceKey) != null);
  if (pulsSkrevet) {
    // KAMPURET rejser med pulsen (QC 3/12 2026): spil-dokumentet skrives
    // ALLEREDE hvert minut og lyttes på af alle klienter, så kildens minut
    // koster her hverken en skrivning eller en læsning ekstra — modsat et
    // minut i `live` på kampdokumentet (én læsning pr. klient pr. kamp pr.
    // minut). Det er kildens eget ur, ikke en fremskrivning: kortet viser det
    // kun, mens pulsen er frisk (liveScore → `uret`), og falder ellers
    // tilbage til klokkeslættet.
    //
    // En LISTE, ikke et map: med { merge: true } fletter Firestore et map
    // nøgle for nøgle, og en afsluttet kamps minut ville blive liggende. En
    // liste erstattes helt ved hver skrivning. Kun kampe med dokument og
    // uden facit (facit slår live), og kun et rent minut fra provideren.
    // ÉN post pr. kamp (Security-fund): en kilde, der lister samme kamp to
    // gange, må hverken give to minutter eller kunne gøre listen længere end
    // antallet af kampe i vinduet.
    //
    // Kun for en provider med markøren `liveUr: true` (QC): serveren bruger
    // selv den markør, klientens LIVEUR_PROVIDERE spejles mod. En kilde uden
    // (EHF: kampuret står på kampdokumentet) får kun pulsen.
    const puls = { liveHeartbeatAt: nowMs };
    if (provider.liveUr === true) {
      const ur = new Map();
      for (const e of events) {
        const id = resolved.get(e.sourceKey);
        const cur = id == null ? null : current.get(id);
        if (!cur || (cur.result != null && cur.result !== '')) continue;
        if (Number.isInteger(e.urMinut) && !ur.has(id)) ur.set(id, e.urMinut);
      }
      puls.liveUr = [...ur].map(([id, minut]) => ({ id, minut }));
    }
    await db.collection('games').doc(gameId).set(puls, { merge: true });
  }
  // pulsSkrevet rapporteres OP: udebliver pulsen, mens kampe er i vinduet,
  // står kortene med "OPDATERING AFBRUDT" — og det er i dag den ENESTE fejl,
  // ingen kan se bagefter (minut-kortet overskrives af næste grønne kørsel).
  // Se livetavsAlarm nedenfor.
  return { live: events.length, skrevet, sluttet, sluttede, pulsSkrevet };
}

/**
 * Synk den OFFICIELLE stilling fra spillets kilde til spil-dokumentet
 * (games/{gameId}.standings). Vi BEREGNER ikke selv tabellen — den hentes som
 * autoritativ kilde (samme princip som resultaterne). Provideren normaliserer
 * til FootballTable-formen, så klienten aldrig ser kildens egne feltnavne.
 * @returns {Promise<{rows:number}>}
 */
async function syncStandingsCore(db, FieldValue, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const fetchFn = opts.fetchFn || fetch;
  const { provider, sync } = providerAfOpts(opts);

  // En kilde uden tabel (Highlightly — grupperne regnes af kampene) er ikke
  // en fejl: intet kald, intet skrevet, og sweep'et udelader linjen.
  if (typeof provider.hentStandings !== 'function') return { rows: 0, changed: false, understoettet: false };
  const rows = await provider.hentStandings(sync, fetchFn);
  if (rows.length === 0) return { rows: 0, changed: false };

  // Skriv KUN når tabellen faktisk har flyttet sig. Spil-dokumentet lyttes på
  // af hver eneste åbne browser (useGame), så en skrivning uden ændring koster
  // én læsning pr. tilsluttet klient — og fik dem alle til at gentegne. Før
  // skrev vi ved hver kørsel, også midt om eftermiddagen uden en kamp i gang.
  const gameRef = db.collection('games').doc(gameId);
  const cur = await gameRef.get();
  // OPRET ALDRIG SPIL-DOKUMENTET. Synken løber over SYNCED_GAMES, som deployes
  // med functions — ofte FØR seedGames har oprettet et nyt spil. En
  // merge-skrivning her ville skabe dokumentet med kun `standings`, og så
  // ville seedGames tro, spillet fandtes, og droppe status og joinable
  // (seed-payload.mjs: ADMIN_OWNED) — spillet stod uden status og synligt
  // forkert. Uden dokument: intet skrevet (og intet at fejle).
  if (!cur.exists) return { rows: rows.length, changed: false, udenSpil: true };
  const spil = cur.data() || {};
  // FROSSET, NÅR SPILLET ER AFSLUTTET. Status 'finished' er selve evnen «spillet
  // er slut» (ikke en proxy): efterårets tabel må ikke flytte sig med forårets
  // kampe, når efteråret er lukket. Derfor: sæt ALDRIG et spil med officiel
  // facit til Afsluttet, før puljen er afregnet (docs/drift.md).
  if (spil.status === 'finished') return { rows: rows.length, changed: false, frosset: true };
  const changed = JSON.stringify(spil.standings || null) !== JSON.stringify(rows);
  if (changed) {
    await gameRef.set({
      standings: rows,
      standingsSyncedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  const pulje = await afregnVedKomplet(db, FieldValue, gameId, spil, rows, opts);
  return { rows: rows.length, changed, ...(pulje ? { pulje } : {}) };
}

/**
 * UDLØSEREN for et halvsæson-spils pulje (officielKampe — PL-foråret): når
 * den officielle tabel er KOMPLET (puljeFacit.officielFacit), og puljen ikke
 * er afregnet endnu (`puljeAfregnetAt` mangler), afregnes den her. Ellers
 * ville intet starte afregningen: spillets sidste facit kan lande, FØR
 * tabellen er opdateret, og så ser triggeren en ufærdig tabel — og bagefter
 * kommer der intet nyt facit (CLAUDE.md: kun startet af en tilfældig hændelse).
 *
 * KØRER VED HVER TABEL-SYNK, ikke kun ved en ændring: fejler afregningen, prøves
 * den igen ved næste synk (minut-jobbet eller Times-sweep'et), og fejlen
 * rapporteres op (`pulje.fejl`), så sweep-kortet bliver rødt — ikke tavst.
 * `puljeAfregnetAt` skrives af settlePuljeBets (ÉT sted, efter en afregning,
 * der ikke kastede) — ikke her. Knappen 🎖️ Afregn puljen er den manuelle vej
 * (samme kerne, samme stempel).
 *
 * null for alle andre spil (Superligaen: uændret — dens pulje afregnes af
 * triggeren som før).
 * @returns {Promise<{afregnet:number}|{fejl:string}|null>}
 */
async function afregnVedKomplet(db, FieldValue, gameId, spil, rows, opts = {}) {
  const konfig = puljeKonfig(spil);
  if (!officielHalvsaeson(konfig) || spil.puljeAfregnetAt != null) return null;
  // matches bruges ikke af halvsæson-reglen (kun tabellen og holdlisten).
  if (!officielFacit(konfig, { ...spil, standings: rows }, [])) return null;
  try {
    // Sen require: gameScoring kræver selv moduler, der kræver dette — en
    // top-niveau-require ville være en cirkel. opts.afregn er til tests.
    const afregn = opts.afregn || (async (d, fv, id) => {
      const snap = await d.collection('games').doc(id).collection('matches').get();
      const matches = snap.docs.map((x) => ({ ...x.data(), id: x.id }));
      const { settlePuljeBets } = require('./gameScoring');
      // Serverens egen plan FØRST: siger den nej (den læser spillet selv), er
      // det en fejl — så stemples puljeAfregnetAt IKKE, og næste synk prøver
      // igen. settlePuljeBets' {settled:0} kan ikke skelne «intet at afregne»
      // fra «må ikke afregnes».
      const plan = await settlePuljeBets(d, fv, id, matches, { dryRun: true });
      if (!plan.kanAfregnes) throw new Error(`serveren vil ikke afregne: ${plan.aarsag}`);
      return settlePuljeBets(d, fv, id, matches);
    });
    // Stemplet `puljeAfregnetAt` skrives af settlePuljeBets selv (ÉT sted —
    // så knappen 🎖️ Afregn puljen stempler med samme kode som udløseren).
    const res = await afregn(db, FieldValue, gameId);
    return { afregnet: Number(res?.settled) || 0 };
  } catch (err) {
    console.error(`afregnVedKomplet(${gameId}): puljen kunne ikke afregnes (prøves igen ved næste tabel-synk):`, err?.message || err);
    return { fejl: err?.message || String(err) };
  }
}

/**
 * ÉN skemalagt kørsel. Bor her og ikke i index.js, fordi index.js ikke kan
 * importeres uden firebase-functions — og så ville det tidlige exit, som er
 * hele pointen med at køre hvert minut, være udækket af tests.
 *
 * Rækkefølgen er selve besparelsen:
 *   1. Er en kamp overhovedet i gang uden facit? (ét opslag, ofte tomt)
 *   2. Kun i så fald: spørg API'et om resultater.
 *   3. Kun hvis et facit rent faktisk landede: hent den officielle stilling.
 *
 * Fejler tavst i hvert led, som Tour-synken: en nedbrudt kilde må hverken
 * vælte funktionen eller forhindre næste led i at prøve.
 *
 * @param {number} nowMs
 * `rettede` er de kampe, der NETOP fik facit — minut-jobbet henter deres
 * målscorere allersidst (efterFacitDetaljer), så kortet ikke står med facit
 * og uden scorere til næste sweep. (Får sweep'et facit først, henter det selv
 * detaljerne i samme kørsel — medFriskeKampe.)
 *
 * @returns {Promise<{pending:number, updated:number, live:object|null,
 *          standings:object|null, fejl:string|null, rettede:string[]}>}
 */
async function runScheduledSync(db, FieldValue, nowMs, opts = {}) {
  let venter;
  try {
    venter = await pendingMatches(db, nowMs, opts);
  } catch (err) {
    return { pending: 0, updated: 0, live: null, standings: null, fejl: `opslag: ${err?.message || err}`, rettede: [] };
  }
  if (venter.length === 0) return { pending: 0, updated: 0, live: null, standings: null, fejl: null, rettede: [] };
  // Kampe med en levende stilling på skærmen LIGE NU — alarmens grundlag.
  // Læses FØR synken skriver, så et kildesvigt ikke kan skjule dem.
  const liveIGang = kampeMedLevendeStilling(venter);

  let updated = 0;
  let rettede = [];
  let fejl = null;
  try {
    ({ updated, rettede } = await syncResultsCore(db, FieldValue, { ...opts, nowMs, only: venter }));
  } catch (err) {
    fejl = `resultater: ${err?.message || err}`;
  }

  // Levende stilling på dem, der STADIG spiller. Kampe, der lige fik facit,
  // holdes udenfor: listen `venter` er hentet FØR gen-synken, så uden det
  // ville vi skrive en live-stilling oven på en kamp, der lige er afgjort.
  //
  // Ligger efter resultaterne, men FØR det tidlige exit nedenfor — ellers
  // ville en kamp uden nyt facit (altså en kamp midt i spillet) aldrig få sin
  // live-stilling opdateret, hvilket er præcis det tilfælde, feltet findes for.
  const nyFacit = new Set(rettede);
  let live = null;
  try {
    live = await syncLiveCore(db, FieldValue, {
      ...opts,
      nowMs,
      only: venter.filter((m) => !nyFacit.has(m.id)),
    });
  } catch (err) {
    fejl = `${fejl ? `${fejl}; ` : ''}live: ${err?.message || err}`;
  }

  if (updated === 0) return { pending: venter.length, updated, live, standings: null, fejl, liveIGang, rettede };

  let standings = null;
  try {
    standings = await syncStandingsCore(db, FieldValue, opts);
  } catch (err) {
    fejl = `${fejl ? `${fejl}; ` : ''}stilling: ${err?.message || err}`;
  }
  return { pending: venter.length, updated, live, standings, fejl, liveIGang, rettede };
}

// Hvornår er en levende stilling "forældet" for spillerne? SPEJL af klientens
// LIVE_STALE_MS (src/features/games/football/footballRounds.js) — bundet af en
// paritetstest.
const LIVE_STALE_MS = 5 * 60 * 1000;

/**
 * Kampe, der LIGE NU viser en levende stilling på spillernes kort.
 *
 * Dette er alarmens grundlag, og valget ER rettelsen af to fejl (Security-
 * fund): tidligere talte vi `pending` — "kampe i 2,5-timers vinduet uden
 * facit" — men det er en PROXY, ikke symptomet:
 *
 *   - Efter slutfløjt dropper kilden kampen, og serveren sætter live.status
 *     'slut'. Kortet siger da "Slut · afventer facit", og pulsen er tavs helt
 *     efter hensigten. `pending` var stadig > 0, så alarmen råbte hver eneste
 *     kampaften, hvor facit var mere end fem minutter forsinket.
 *   - Før kilden har flippet kampen i gang, findes `live` slet ikke: kortet
 *     står låst uden stilling. Intet symptom, ingen grund til alarm. (Er
 *     kilden nede hele aftenen, fanges det af strandet-alarmen i sweep'et.)
 *
 * Vi tæller derfor præcis de kampe, hvis kort ville skifte til "Opdatering
 * afbrudt", hvis pulsen udebliver: en skrevet live-stilling, der hverken er
 * markeret slut eller afbrudt, og som endnu ikke har facit.
 *
 * @param {Array<{data:object}>} kampe – dokumenterne, som pendingMatches gav dem
 */
function kampeMedLevendeStilling(kampe) {
  return (kampe || []).filter((m) => erIGang(m?.data)).length;
}

/**
 * Er kampen I GANG lige nu — set fra dens eget dokument? ÉT prædikat, delt
 * mellem puls-alarmen ovenfor og live-mål-jobbet (liveMaal.js): en skrevet
 * live-stilling, der hverken er slut eller afbrudt, på en kamp uden facit.
 * Bor her, så de to aldrig kan drive fra hinanden — en proxy-gate ("pending")
 * var netop fejlen, kampeMedLevendeStilling blev skrevet for at rette.
 * Kaster aldrig: et giftigt dokument svarer false.
 */
function erIGang(data) {
  const l = data?.live;
  if (!l || typeof l !== 'object') return false;
  if (data.result != null && data.result !== '') return false;
  return l.status !== 'slut' && l.status !== 'afbrudt';
}

/**
 * Skal vi melde "live-pulsen står stille"? Ren funktion, fordi den er hele
 * dommen: den afgør, om ejeren vækkes.
 *
 * `liveIGang` kommer fra kampenes EGNE dokumenter, ikke fra kildesvaret — og
 * det er den anden halvdel af Security-rettelsen: kaster `hentLive` (HTTP 500,
 * timeout, formatbrud), er kildesvaret `null`, og en betingelse, der hang på
 * det, ville tie ved præcis det totale kildesvigt, alarmen findes for.
 * Dokumenterne ved stadig, at kampene var i gang.
 *
 * En puls, der aldrig er skrevet, tæller som forældet.
 *
 * @param {{liveIGang:number, pulsSkrevet:boolean, pulsAtMs:number|null, nowMs:number}} o
 */
function skalMeldeLiveTavs({ liveIGang, pulsSkrevet, pulsAtMs, nowMs }) {
  if (!(liveIGang > 0)) return false;
  if (pulsSkrevet) return false;
  if (!Number.isFinite(pulsAtMs)) return true;
  return nowMs - pulsAtMs > LIVE_STALE_MS;
}

/**
 * Alarmens tekst. Ren funktion, så INDHOLDET kan mutationstestes — teksten er
 * ejerens eneste vej fra rødt kort til handling, og den må kun nævne det
 * symptom, spillerne faktisk ser (se liveTavsSymptom).
 */
function liveTavsBesked({ liveIGang }) {
  return `Live-stillingen opdateres ikke for ${liveIGang} kamp${liveIGang === 1 ? '' : 'e'}, `
    + 'der er i gang: kortene står med den sidste stilling og "Opdatering afbrudt". '
    // Ikke længere «rammes IKKE»: for EHF (dame-EM) er facit og live SAMME
    // kilde, så et kildeudfald holder også facit tilbage (QC på planen 3/12 2026).
    + 'Facit og point går ikke tabt — de lander via sweep\'et, når kilden svarer; '
    + 'gør de ikke, melder strandet-alarmen kampen. '
    + 'Fejlteksten står på minut-kortet ovenfor, mens udfaldet står på. '
    + '(Er pulsen frisk her, men mærkatet gult i en browser, er det browserens '
    + 'forbindelse — genindlæs siden.)';
}

/**
 * Hele live-puls-vagten: læs spillets puls, fæld dommen, meld alarm.
 *
 * Bor HER og ikke i index.js, fordi index.js ikke kan unit-testes — en
 * tastefejl, der vender `!pulsSkrevet` om, ville ellers lande med grøn suite
 * (TM-fund). `meld` injiceres, så en test kan se, hvad der blev meldt.
 *
 * Læser KUN spil-dokumentet i den mistænkelige gren, så et normalt minut ikke
 * koster en ekstra læsning. Fejler ALDRIG hårdt: en fejlet vagt må ikke vælte
 * minut-kørslen for de øvrige spil.
 *
 * @returns {Promise<{meldt:boolean, besked?:string, fejl?:string}>}
 */
async function tjekLivePuls(db, FieldValue, { ud, nowMs = Date.now(), meld = meldAlarm } = {}) {
  // pulsSkrevet læses gennem !! — er kildesvaret null (hentLive kastede), er
  // pulsen ikke skrevet, og DET er netop det tilfælde, alarmen skal fange.
  const pulsSkrevet = !!(ud?.live && ud.live.pulsSkrevet);
  const liveIGang = ud?.liveIGang ?? 0;
  if (!(liveIGang > 0) || pulsSkrevet) return { meldt: false };
  try {
    const snap = await db.collection('games').doc(ud.gameId).get();
    const pulsAtMs = Number(snap.exists ? snap.data().liveHeartbeatAt : NaN);
    if (!skalMeldeLiveTavs({ liveIGang, pulsSkrevet: false, pulsAtMs, nowMs })) return { meldt: false };
    const besked = liveTavsBesked({ liveIGang });
    // kraeverKvittering + INGEN auto-lukning: et udfald, der heler sig selv,
    // må ikke slette sit eget spor, før ejeren har set det (QC-fund).
    await meld(db, FieldValue, {
      type: 'livetavs', gameId: ud.gameId, kampId: null, kraeverKvittering: true, besked,
    });
    return { meldt: true, besked };
  } catch (e) {
    console.error(`Live-puls-tjek ${ud?.gameId} (ignoreret):`, e && e.message);
    return { meldt: false, fejl: (e && e.message) || String(e) };
  }
}

/**
 * Daglig kickoff-synk: ret kamptider fra kilden — og INTET andet.
 *
 * PL flytter kampe løbende (tv-aftaler), og kickoff ER tip-deadlinen, så en
 * forældet tid er en forkert deadline. Beslutningerne (spring spillede over,
 * ryd aldrig en tid, alarm ved useedede kampe) er SPEJLET fra seed-vejens
 * kickoffPlan — samme svar ad begge veje, paritetstestet.
 *
 * INVARIANTEN, sagt højt: en kickoff-ændring rører ALDRIG round eller
 * dokument-id. Spillene er skåret på VORES rundenummer; en runde 18-kamp
 * flyttet til januar er stadig efterårets. Skrivningen er derfor update af
 * PRÆCIS to felter — kan hverken oprette kampe eller ændre andet.
 *
 * Tør-kørsel er default og fejler lukket: kun eksplicit dryRun === false
 * skriver — dét er den ENE vagt om skrivningen ("én vagt pr. sikkerhedsregel").
 *
 * Vagterne, der AFVISER en ændring (den står i en liste, aldrig i aendringer):
 *   genaabninger – passeret (eller under FORTID_MARGIN_MS ude) kickoff →
 *                  senere (ville genåbne tips),
 *   fortid       – fremtidigt kickoff → passeret; kun de id'er, et menneske
 *                  har set i tør-kørslen og sender med (opts.tilladFortid:
 *                  string[]), slipper igennem — de står i fortidTilladt,
 *   forkertRunde – en ny dansk dato uden for kampens runde (kun spil med
 *                  fasekalender — runden står i id'et).
 * ikkeTjekket er ufærdige kampe under 48 t ude, som kilden ikke leverede en
 * tid for — Drift-kortet bliver gult af dem (kickoffSynkDrift).
 *
 * @returns {Promise<{understoettet:boolean, dryRun?:boolean,
 *   aendringer?:Array<{id:string, fraMs:number|null, tilMs:number|null}>,
 *   mangler?:string[], spillet?:number, snart?:string[], genaabninger?:string[],
 *   fortid?:Array<{id:string, fraMs:number|null, tilMs:number}>,
 *   fortidTilladt?:Array<{id:string, fraMs:number|null, tilMs:number}>,
 *   forkertRunde?:Array<{id:string, fraMs:number|null, tilMs:number, runde:number, nyRunde:number|null}>,
 *   ikkeTjekket?:string[], tjekket?:number, puljeLock?:object|null, puljeLockAfvist?:object|null,
 *   puljeLockStatus?:'flyttet'|'frosset'|'uaendret'|'ingenKampe'|'afvist'|null, faseKalender?:boolean}>}
 */
async function syncKickoffsCore(db, FieldValue, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const fetchFn = opts.fetchFn || fetch;
  const nowMs = opts.nowMs ?? Date.now();
  const { provider, sync } = providerAfOpts(opts);
  const dryRun = opts.dryRun !== false;

  // En kilde uden hentKickoffs (kickoff-provider) springes over uden støj —
  // dens tider rettes kun ad seedKickoffs-vejen. PL, Superligaen og EHF
  // (dame-EM, 6/12 2026) HAR metoden og synkes dagligt.
  if (typeof provider.hentKickoffs !== 'function') return { understoettet: false };

  const alle = await allMatches(db, { gameId });
  // Spil-dokumentet: den runde-udledte pulje-deadline og fasekalenderen
  // (runde-vagten).
  const gameSnap = await db.collection('games').doc(gameId).get();
  // Kun kilde-kampe i SPILLETS runder tolkes (se kontrakten): ellers står
  // mangler-alarmen med 200 forårskampe hver morgen, og den ene ægte
  // manglende kamp bliver usynlig — og én ulæselig tid i en kamp, spillet
  // ikke har, kunne vælte hele dagens kørsel.
  // Begge operander gennem rundeTal: kilden sender strenge, og fik et dokument
  // en streng-runde (seed skriver tal, men matches har ingen type-vagt), ville
  // præcis den tavse fejl fra 6/9 vende tilbage — 0 rettet, 0 mangler, grønt
  // kort (Security-fund på #224).
  const runder = new Set(alle.map((m) => rundeTal(m.data.round)).filter(Number.isFinite));
  // Kampene og nowMs går med som VALGFRIE ekstra-argumenter (kontrakten i
  // syncProviders.js): EHF har intet sæson-kald, men spørger pr. dokument, og
  // skal derfor vide, hvilke kampe spillet har. PL og Superligaen ignorerer dem.
  const fixtures = await provider.hentKickoffs(sync, fetchFn, runder, alle, nowMs);
  const resolved = provider.resolveDocs(fixtures.map((f) => f.sourceKey), alle.map((m) => m.id));
  const nuvaerende = new Map(alle.map((m) => {
    const ms = kickoffMs(m.data.kickoff);
    return [m.id, { result: m.data.result, kickoffMs: Number.isFinite(ms) ? ms : null }];
  }));
  const game = gameSnap && gameSnap.exists ? gameSnap.data() : null;

  const plan = kickoffPlan(
    fixtures.filter((f) => resolved.has(f.sourceKey))
      .map((f) => ({ id: resolved.get(f.sourceKey), kickoff: f.kickoff })),
    nuvaerende,
  );
  // Kilde-kampe uden dokument er samme alarm som plan.mangler: aftenen før en
  // runde betyder det "aldrig seedet", og det må ikke drukne i de spillede.
  const mangler = [...plan.mangler, ...fixtures.filter((f) => !resolved.has(f.sourceKey)).map((f) => f.sourceKey)];

  // GENÅBNINGS-FORBUDDET (Security-fund, bevist mod regel-emulatoren): en
  // kickoff i FORTIDEN, der flyttes til fremtiden, gør `request.time <
  // kickoff` sand igen — og så kan tips OPRETTES på en kamp, der er i gang
  // eller spillet, EFTER at alles tips har været synlige. Samme klasse af
  // usynlig beslutning som at rydde en tid: rutinekørslen nægter, fejlen står
  // i loggen, og en ægte genopsat kamp rettes bevidst ad seed-vejen.
  //
  // MARGENEN (Security «kan», 6/12 2026): nowMs fastsættes FØR kilden spørges,
  // og en EHF-kørsel kan stå op til 300 s og vente. En kamp, der går i gang om
  // et øjeblik, kan derfor være passeret, når skrivningen sker — og en udsættelse
  // ville så genåbne den. En kamp under FORTID_MARGIN_MS ude (> timeout) regnes
  // derfor som passeret, når den flyttes til SENERE.
  const genaabninger = plan.aendringer
    .filter((a) => a.fraMs != null && a.fraMs <= nowMs + FORTID_MARGIN_MS
      && a.tilMs != null && a.tilMs > Math.max(a.fraMs, nowMs))
    .map((a) => a.id);
  for (const id of genaabninger) {
    console.error(`kickoff-synk ${gameId}: ${id} ville flytte en PASSERET (eller nært forestående) kickoff til senere og GENÅBNE tips på en lukket kamp — afvist. Er kampen ægte genopsat, så ret den ad seed-vejen eller i konsollen (drift.md).`);
  }
  const efterGenaabning = plan.aendringer.filter((a) => !genaabninger.includes(a.id));

  // FORTIDS-FORBUDDET (QC B1 på planen, 6/12 2026): en kamp, der i dag ligger
  // i FREMTIDEN, må den skemalagte kørsel aldrig flytte ind i fortiden. Andres
  // tips kan læses, så snart kickoff er passeret (firestore.rules), så en
  // falsk tidlig tid — fx en pladsholder-tid i kilden for et knockout-id —
  // viser alles tips med det samme, og genåbnings-forbuddet holder fejlen
  // fast. Ingen ægte kamp flyttes til før kl. 6 samme morgen.
  //
  // Den MANUELLE knap må — men KUN for de kampe, mennesket SÅ (Security «bør»,
  // 6/12 2026): tør-kørslen lister dem i `fortid`, og «Skriv» sender netop de
  // id'er med (opts.tilladFortid). Et blankt `true` åbnede før for ALT, kilden
  // sagde ved skrivningen — også en kamp, tør-kørslen aldrig viste. En ny
  // fortids-flytning ved «Skriv» afvises derfor som i den skemalagte kørsel.
  // Alt andet end en liste åbner intet, og Set.has sammenligner strengt, så
  // kun et id, der er PRÆCIS kampens, åbner. ÉN vagt om reglen — her;
  // kalderne vælger kun, hvad de har set.
  const tilladte = new Set(Array.isArray(opts.tilladFortid) ? opts.tilladFortid : []);
  const iFortiden = efterGenaabning
    .filter((a) => a.tilMs != null && a.tilMs <= nowMs + FORTID_MARGIN_MS && (a.fraMs == null || a.fraMs > nowMs))
    .map((a) => ({ id: a.id, fraMs: a.fraMs, tilMs: a.tilMs }));
  const fortid = iFortiden.filter((a) => !tilladte.has(a.id));
  const fortidTilladt = iFortiden.filter((a) => tilladte.has(a.id));
  for (const a of fortid) {
    console.error(`kickoff-synk ${gameId}: ${a.id} ville flytte en FREMTIDIG kickoff til ${new Date(a.tilMs).toISOString()}, som er passeret (eller under ${FORTID_MARGIN_MS / 60000} min ude) — afvist (ikke set i en tør-kørsel). Er tiden rigtig, så kør 🗓️ Synk kamptider nu.`);
  }
  const efterFortid = efterGenaabning.filter((a) => !fortid.some((f) => f.id === a.id));

  // RUNDE = DATO (D9) for et spil med fasekalender: kampens runde er dens
  // danske dato, og runden står i dokument-id'et. Flytter kilden en kamp over
  // midnat ind i en anden dag-runde, ville synken lovligt bryde dagDato/
  // rundeForDato — og kunne ændre, hvem der vinder dagen. Spejler
  // retKickoffCore ORDRET: tjekket kører KUN, når den danske dato skifter, så
  // en tidsrettelse på en kamp, der i forvejen står skævt, ikke afvises.
  // Gaten er EVNEN (harFaseKalender), ikke provideren.
  const faseKalender = harFaseKalender(game);
  const rundeAf = new Map(alle.map((m) => [m.id, m.data.round]));
  const forkertRunde = !faseKalender ? [] : efterFortid
    .filter((a) => {
      if (a.tilMs == null) return false;
      const nyDato = kbhDato(a.tilMs);
      if (a.fraMs != null && kbhDato(a.fraMs) === nyDato) return false;
      return rundeForDato(game, nyDato) !== Number(rundeAf.get(a.id));
    })
    .map((a) => {
      const runde = Number(rundeAf.get(a.id));
      const nyRunde = rundeForDato(game, kbhDato(a.tilMs));
      // Etiketterne («Hovedrunde · dag 2») følger med, så alarmen siger det
      // samme som fladen — den kender ikke spillet.
      return {
        id: a.id, fraMs: a.fraMs, tilMs: a.tilMs, runde, nyRunde,
        etiket: rundeEtiket(game, runde), nyEtiket: nyRunde == null ? null : rundeEtiket(game, nyRunde),
      };
    });
  for (const a of forkertRunde) {
    console.error(`kickoff-synk ${gameId}: ${a.id} ville flyttes til ${new Date(a.tilMs).toISOString()} (${kbhDato(a.tilMs)}), som ikke hører til kampens runde ${a.runde} — afvist. Runden står i id'et; ret i konsollen (drift.md).`);
  }
  const skrives = efterFortid.filter((a) => !forkertRunde.some((f) => f.id === a.id));

  // Rules validerer tips mod deadlinen i skriveøjeblikket, så tips afgivet før
  // en FREMRYKNING var lovlige og kan ikke maskinelt annulleres. Vagten er et
  // menneske: en ny tid i fortiden eller mindre end 48 timer ude skal SES.
  const snart = skrives
    .filter((a) => a.tilMs != null && a.tilMs - nowMs < 48 * 60 * 60 * 1000)
    .map((a) => a.id);
  for (const id of snart) {
    console.error(`kickoff-synk ${gameId}: ${id} flyttes til et tidspunkt under 48 timer ude (eller i fortiden) — tjek om nogen har tippet med facit i hånden.`);
  }

  // IKKE TJEKKET (QC B2 på planen): en kilde, der kun svarer for de
  // dokumenter, den selv kunne verificere (EHF: id + par + ≤36 t), kan aldrig
  // melde «mangler» — et ændret lineup-format eller en fejlet opdagelse gav
  // ellers et grønt «0 kamptider rettet» hver dag. Ufærdige kampe, der går i
  // gang inden for 48 timer, og som kilden IKKE leverede en tid for, står
  // derfor her — generisk regnet af kampene og de resolvede fixtures, så PL
  // og Superligaen (der leverer hele runden) holder listen tom.
  const medFixture = new Set(resolved.values());
  const ikkeTjekket = alle
    .filter((m) => {
      if (m.data.result || medFixture.has(m.id)) return false;
      const ms = kickoffMs(m.data.kickoff);
      return Number.isFinite(ms) && ms > nowMs && ms <= nowMs + IKKE_TJEKKET_VINDUE_MS;
    })
    .map((m) => m.id);

  if (!dryRun && skrives.length) {
    const matchesCol = db.collection('games').doc(gameId).collection('matches');
    const batch = db.batch();
    for (const a of skrives) {
      // update, aldrig set: kan ikke oprette kampe — og rører PRÆCIS to felter.
      batch.update(matchesCol.doc(a.id), {
        kickoff: new Date(a.tilMs),
        kickoffSyncedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  // Pulje-deadline UDLEDT af en runde (game.puljeLockRound): puljen lukker ved
  // det tidligste kickoff i den runde, og følger dermed kamptiderne, vi netop
  // har rettet — INDTIL DEN ER PASSERET. KUN spil med puljeLockRound røres —
  // Superligaens FASTE puljeLockAt (uden puljeLockRound) er derfor urørt.
  //
  // EN EKSPONERET DEADLINE FLYTTES ALDRIG (D1b, 6/12 2026). Er den sat og
  // passeret, er alles pulje-tips blevet synlige:
  //   - frem i tid ville GENÅBNE puljen, efter folk har set hinandens tip
  //     (afvist + alarm: puljeLockAfvist);
  //   - tilbage i tid (passeret → passeret) ville omskrive historikken uden at
  //     nogen bad om det — og bryde løftet i admin-guide/drift.md/Spil-
  //     tidsplan om, at en passeret deadline ikke flyttes (status 'frosset').
  // Undtagelsen er en IKKE-ENDELIG værdi (null/uparselig, QC bør 3): den må
  // stadig heles til rundens tid, når den nye værdi OGSÅ er passeret — så
  // eksponeres intet nyt, og rykkeren/recap'en får igen en deadline at læse.
  //
  // puljeLockStatus (QC bør 1) siger præcis, hvad der skete, så fladen ikke
  // skal gætte ud fra et null: 'flyttet' | 'frosset' | 'uaendret' |
  // 'ingenKampe' | 'afvist' — null for et spil uden puljeLockRound.
  let puljeLock = null;
  let puljeLockAfvist = null; // udfyldt KUN når en genåbning afvises (til alarm)
  let puljeLockStatus = null;
  const lockRunde = game ? game.puljeLockRound : null;
  if (lockRunde != null) {
    // Udled fra de OPDATEREDE kickoffs (anvend dagens ændringer in-memory).
    const nyeTider = new Map(skrives.map((a) => [a.id, a.tilMs]));
    const opdaterede = alle.map((m) => ({
      round: m.data.round,
      kickoff: nyeTider.has(m.id) ? nyeTider.get(m.id) : m.data.kickoff,
    }));
    const nyMs = puljeLockFraRunde(opdaterede, lockRunde);
    const nuMs = kickoffMs(game.puljeLockAt);
    // Er den NUVÆRENDE deadline allerede EKSPONERET (alle tips synlige)? Kun et
    // FRAVÆRENDE felt (allerførste udledning) er trygt: puljen har aldrig været
    // åben, og rules holder den lukket, til feltet sættes. Alt andet, der er SAT
    // men ikke et gyldigt FREMTIDIGT tidspunkt — et passeret kickoff (nuMs <=
    // now) ELLER en uparselig værdi (NaN, fx et felt sat til null, som rules
    // eksponerer) — regnes eksponeret. `nuMs != null` fangede IKKE NaN, så en
    // null-deadline slap forbi og kunne genåbnes; derfor Number.isFinite. Kan
    // vi ikke BEVISE, at puljen stadig er lukket, må deadlinen aldrig frem.
    const nuEndelig = Number.isFinite(nuMs);
    const nuEksponeret = game.puljeLockAt !== undefined && (!nuEndelig || nuMs <= nowMs);
    const genaabner = nuEksponeret && nyMs != null && nyMs > nowMs;
    if (nyMs == null) {
      puljeLockStatus = 'ingenKampe';
    } else if (nyMs === nuMs) {
      puljeLockStatus = 'uaendret';
    } else if (genaabner) {
      // Afvist genåbning er en TAVS fejl uden dette: deadlinen sidder fast på en
      // passeret/eksponeret værdi, og puljen kan aldrig få sin rigtige runde-
      // dato. Returnér detaljen, så den scheduled function kan meldAlarm (som
      // kickoff-søsteren) — ikke kun console.error, som ingen læser. nuMs kan
      // være NaN (felt sat til null), så new Date(nuMs).toISOString() ville
      // kaste; vis råværdien i stedet.
      puljeLockStatus = 'afvist';
      puljeLockAfvist = { fraMs: nuEndelig ? nuMs : null, tilMs: nyMs, runde: lockRunde };
      const fraTekst = nuEndelig ? new Date(nuMs).toISOString() : String(game.puljeLockAt);
      console.error(`pulje-lock ${gameId}: runde ${lockRunde} ville skubbe en allerede EKSPONERET deadline (${fraTekst}) ud i fremtiden (${new Date(nyMs).toISOString()}) — afvist for ikke at genåbne puljen.`);
    } else if (nuEksponeret && nuEndelig) {
      // Sat og passeret: frosset. Hverken frem (afvist ovenfor) eller tilbage.
      puljeLockStatus = 'frosset';
    } else {
      puljeLockStatus = 'flyttet';
      // eksponerer: deadlinen var ikke passeret før, men er det nu — alles
      // pulje-tips bliver synlige straks. Fladen skal sige det lige så tydeligt
      // som en kamp, der flyttes ind i fortiden (Security «kan», 6/12 2026).
      puljeLock = {
        fraMs: nuEndelig ? nuMs : null, tilMs: nyMs, runde: lockRunde, eksponerer: !nuEksponeret && nyMs <= nowMs,
      };
      if (!dryRun) {
        await db.collection('games').doc(gameId)
          .set({ puljeLockAt: new Date(nyMs) }, { merge: true });
      }
    }
  }

  return {
    understoettet: true, dryRun, aendringer: skrives, mangler, spillet: plan.spillet, snart,
    genaabninger, fortid, fortidTilladt, forkertRunde, ikkeTjekket, tjekket: medFixture.size,
    puljeLock, puljeLockAfvist, puljeLockStatus, faseKalender,
  };
}

/** "lør 6/12 15.30" i dansk tid — alarmernes tidsangivelse. */
function visKbh(ms) {
  if (!Number.isFinite(ms)) return 'ingen tid';
  return new Intl.DateTimeFormat('da-DK', {
    timeZone: 'Europe/Copenhagen', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ms));
}

/**
 * Hvor en kamptid rettes i hånden, når synken har afvist den. For en liga
 * er det seed-vejen (programfilen). For et spil med fasekalender dækker
 * seed-vejen KUN den indledende runde — kampe lagt ind med 📥 i hovedrunde og
 * knockout kan kun rettes i Firebase-konsollen (QC bør 6 på planen).
 */
function rettesHvor(faseKalender) {
  return faseKalender
    ? 'Firebase-konsollen (indledende runde: også seed-vejen) — drift.md «Kamptider»'
    : 'seed-vejen (drift.md)';
}

/**
 * Hele den skemalagte kickoff-kørsels melding for ét spil: loglinje, Drift-
 * kortets status og alarmerne. Bor HER og ikke i index.js, fordi index.js
 * ikke kan unit-testes — teksterne er ejerens eneste vej fra alarm til
 * handling, og advarslen for «ikke tjekket» er det, der gør en tavs kilde
 * synlig (QC B2). `meld`/`loes` injiceres (tjekLivePuls-mønstret).
 *
 * @param {{gameId:string, ud:object, st:{ok:Function, advarsel:Function, fejl:Function},
 *          meld?:Function, loes?:Function}} o
 */
async function kickoffSynkDrift(db, FieldValue, { gameId, ud, st, meld = meldAlarm, loes = loesDriftAlarmer }) {
  const fortid = ud.fortid || [];
  const forkertRunde = ud.forkertRunde || [];
  const ikkeTjekket = ud.ikkeTjekket || [];
  console.log(`Kickoff-synk ${gameId}: ${ud.aendringer.length} rettet, ${ud.spillet} spillede urørt`
    + (ud.mangler.length ? `, MANGLER dokument: ${ud.mangler.join(', ')}` : '')
    + (ud.genaabninger.length ? `, GENÅBNING afvist: ${ud.genaabninger.join(', ')}` : '')
    + (fortid.length ? `, FORTID afvist: ${fortid.map((a) => a.id).join(', ')}` : '')
    + (forkertRunde.length ? `, FORKERT RUNDE afvist: ${forkertRunde.map((a) => a.id).join(', ')}` : '')
    + (ikkeTjekket.length ? `, IKKE TJEKKET (<48t): ${ikkeTjekket.join(', ')}` : '')
    + (ud.snart.length ? `, <48t-alarm: ${ud.snart.join(', ')}` : '')
    + (ud.puljeLock ? `, pulje-deadline (runde ${ud.puljeLock.runde}) sat til ${new Date(ud.puljeLock.tilMs).toISOString()}` : '')
    + (ud.puljeLockAfvist ? `, pulje-deadline GENÅBNING afvist (runde ${ud.puljeLockAfvist.runde})` : '') + '.');
  // «af N tjekket» (QC «kan», 6/12 2026): for EHF er `spillet` altid 0 (kampe
  // med facit spørges ikke), så «0 spillede urørt» sagde intet. Antallet af
  // kampe, kilden faktisk gav en tid for, er det, der skiller en levende kilde
  // fra en tavs.
  const tjekket = Number.isFinite(ud.tjekket) ? ud.tjekket : null;
  st.ok(`${ud.aendringer.length} kamptider rettet`
    + (tjekket != null ? ` af ${tjekket} tjekket hos kilden` : '')
    + (ud.spillet ? `, ${ud.spillet} spillede urørt` : '') + '.',
  { rettet: ud.aendringer.length, tjekket, spillet: ud.spillet, ikkeTjekket: ikkeTjekket.length });
  if (ud.mangler.length) st.fejl(`${ud.mangler.length} kilde-kampe uden dokument: ${ud.mangler.join(', ')}`);
  // En kamp under 48 t ude, som kilden IKKE gav en tid for, er ikke tjekket —
  // kortet må ikke stå grønt over den (QC B2). Ingen alarm: det er en tilstand,
  // der løser sig selv, når kilden svarer, og kortet er dens plads.
  if (ikkeTjekket.length) {
    st.advarsel(`${ikkeTjekket.length} kamp${ikkeTjekket.length === 1 ? '' : 'e'} under 48 timer ude fik IKKE tjekket sin kamptid hos kilden: ${ikkeTjekket.join(', ')}. Tiden står, som den stod — tjek den hos kilden, og ret den med 🗓️ Synk kamptider nu eller i hånden.`,
      { ikkeTjekket: ikkeTjekket.length });
  }
  const hvor = rettesHvor(ud.faseKalender === true);
  // Alarmer, der kræver et menneske. Genåbning/fortid/runde/<48t løser
  // ALDRIG sig selv — de bliver stående til ejerens kvittering. Mangler
  // auto-lukkes, når kampen dukker op (eller kilden holder op med at melde den).
  for (const id of ud.genaabninger) {
    await meld(db, FieldValue, {
      type: 'genaabning', gameId, kampId: id, kraeverKvittering: true,
      besked: `Kilden ville flytte en PASSERET (eller nært forestående) kickoff til senere på ${id} — afvist: tips ville kunne afgives igen, efter alles tips har været synlige. Er kampen ægte genopsat, så ret den i ${hvor}. Alarmen meldes igen hver morgen, så længe kilden siger det samme.`,
    });
  }
  for (const a of fortid) {
    await meld(db, FieldValue, {
      type: 'kickoffFortid', gameId, kampId: a.id, kraeverKvittering: true,
      besked: `Kilden siger, at ${a.id} går i gang ${visKbh(a.tilMs)} — det er passeret (eller lige om lidt), og kampen står til ${visKbh(a.fraMs)}. Den skemalagte kørsel flytter aldrig en kamp ind i fortiden: alles tips ville blive synlige med det samme. Står kampen stadig åben for tips efter sin rigtige start, så tjek tiden hos kilden og kør 🗓️ Synk kamptider nu under Spil-tidsplan (tør-kørsel først) — knappen må flytte de kampe, tør-kørslen viser. Ellers ret den i ${hvor}. Alarmen meldes igen hver morgen, så længe kilden siger det samme.`,
    });
  }
  for (const a of forkertRunde) {
    await meld(db, FieldValue, {
      type: 'kickoffRunde', gameId, kampId: a.id, kraeverKvittering: true,
      besked: `Kilden ville flytte ${a.id} til ${visKbh(a.tilMs)}, men den dato hører ${a.nyEtiket == null ? 'ikke til nogen spilledag' : `til ${a.nyEtiket}`}, og kampen hører til ${a.etiket} — afvist: runden står i kampens id, så en kamp kan ikke skifte dag ad synken. Kampen står stadig til ${visKbh(a.fraMs)}. Er den nye tid rigtig, skal kampen lægges om i Firebase-konsollen (drift.md «Kamptider»). Alarmen meldes igen hver morgen, så længe kilden siger det samme.`,
    });
  }
  for (const id of ud.snart) {
    await meld(db, FieldValue, {
      type: 'kickoff48t', gameId, kampId: id, kraeverKvittering: true,
      besked: `${id} er flyttet til under 48 timer ude — tjek om nogen har tippet med facit i hånden.`,
    });
  }
  // Pulje-deadlinen sidder fast: den kan ikke rettes til rundens rigtige
  // tid, fordi den nuværende værdi allerede er passeret/eksponeret. Løser
  // ALDRIG sig selv — kræver et menneske (typisk en placeholder-dato sat
  // for tidligt i Spil-tidsplan). Uden denne alarm ville puljen stå med en
  // forkert deadline i tavshed.
  if (ud.puljeLockAfvist) {
    await meld(db, FieldValue, {
      type: 'puljeLockGenaabning', gameId, kraeverKvittering: true,
      besked: `Pulje-deadlinen (runde ${ud.puljeLockAfvist.runde}) kunne ikke sættes til rundens tidligste kickoff, fordi den nuværende deadline allerede er passeret — en genåbning ville vise alles pulje-tip igen. Ret puljeLockAt i Firebase-konsollen til den rigtige runde-dato, eller fjern en for tidligt sat placeholder-dato.`,
    });
  }
  for (const id of ud.mangler) {
    await meld(db, FieldValue, {
      type: 'mangler', gameId, kampId: String(id),
      besked: `Kilden melder en kamp (${id}) i spillets runder, som ikke findes som dokument — er den aldrig seedet?`,
    });
  }
  await loes(db, FieldValue, {
    type: 'mangler', gameId, aktuelleKampIds: ud.mangler.map(String),
  });
}

/**
 * Den skemalagte kørsel for ALLE synkede spil — én ad gangen, i listens
 * rækkefølge. Et spil, hvis provider mangler i registret, logges og springes
 * over; det må aldrig kunne vælte de andre spils synk. Sekventielt og ikke
 * parallelt: kørslen er billig (tidligt exit pr. spil), og så kan to spils
 * batches aldrig kappes om samme kvote i samme øjeblik.
 *
 * @returns {Promise<Array<{gameId:string, pending:number, updated:number,
 *          live:object|null, standings:object|null, fejl:string|null}>>}
 */
async function runScheduledSyncAll(db, FieldValue, nowMs, opts = {}) {
  const ud = [];
  for (const g of (opts.games || SYNCED_GAMES)) {
    // Object.hasOwn og ikke et rått opslag: PROVIDERS['constructor'] er
    // truthy (Object-konstruktøren), så en fejlskrevet statisk post ville
    // slippe forbi en !-vagt — samme fælde som LIVE_STATUS dokumenterer.
    const provider = Object.hasOwn(PROVIDERS, g.provider) ? PROVIDERS[g.provider] : null;
    if (!provider) {
      console.error(`synk: ukendt provider "${g.provider}" for ${g.gameId} — springes over.`);
      continue;
    }
    // fetchFor: kalderen (index.js) giver et spil med kvote sin kvote-vagt
    // (kildeKvote.fetchForSpil). undefined = kernens almindelige fetch.
    const egenFetch = typeof opts.fetchFor === 'function' ? opts.fetchFor(g) : undefined;
    const r = await runScheduledSync(db, FieldValue, nowMs, {
      ...opts, gameId: g.gameId, provider, sync: g.sync,
      ...(egenFetch ? { fetchFn: egenFetch } : {}),
    });
    ud.push({ gameId: g.gameId, ...r });
  }
  return ud;
}

/**
 * Højst så mange xG-kald pr. sweep-kørsel.
 *
 * xG koster ÉT kald pr. kamp hos begge kilder. Uden et loft ville den første
 * kørsel efter udrulningen forsøge ~132 kald for Superligaen alene og ramme
 * sweep'ets timeout — og så ville INGEN blive skrevet, hver gang. Med loftet
 * tager bagfyldningen nogle kørsler og bliver færdig af sig selv.
 *
 * 30 er valgt så en fuld sæsons efterslæb er hentet på under et døgn
 * (12 kørsler i døgnet), mens en normal runde på 6-10 kampe altid nås i den
 * første kørsel efter runden.
 */
const XG_LOFT = 30;
// Wall-clock-budget for ÉN xG-kørsel. Loftet ovenfor er sat efter kvote (132
// kampe, 12 kørsler i døgnet), ikke efter tid — og tid var det, der manglede:
// 30 sekventielle kald à 10 s er 300 s, hvilket alene overskrider budgettet
// for det job, kaldet sidder i. Kalderen sætter tallet ud fra SIT budget
// (se index.js); dette er gulvet, hvis ingen siger noget.
const XG_BUDGET_MS = 30000;

/**
 * Hent og skriv xG for FÆRDIGE kampe, der mangler det.
 *
 * KØRES KUN FRA SWEEP'ET. Se kontrakten i syncProviders.js: xG i minut-synken
 * ville være ~132 ekstra kald i minuttet og kunne tavst standse facit-synken,
 * fordi hentFaerdige kaster ved timeout og fejlen sluges.
 *
 * Funktionen er også BAGFYLDNINGEN. Der findes ikke et separat script: de
 * kampe, der allerede er spillet, mangler xG på præcis samme måde som en kamp
 * fra i aftes, og sweep'et kan ikke se forskel. Derfor henter den sig selv
 * ned mod nul, uden en tør-kørsel og uden en engangsskrivning i
 * produktionsdata. recomputeGameMatch returnerer tidligt, når `result` er
 * uændret, så en xG-skrivning på en afgjort kamp udløser hverken point, Elo
 * eller Runde-Bot.
 *
 * @returns {Promise<{manglede:number, hentet:number, skrevet:number}>}
 *   `manglede` er tallet FØR kørslen — det er dét, driftlog-kortet viser, og
 *   det skal gå mod 0.
 */
async function syncXgCore(db, FieldValue, opts = {}) {
  const gameId = opts.gameId || GAME_ID;
  const fetchFn = opts.fetchFn || fetch;
  const provider = opts.provider;
  // En kilde uden hentXg er ikke en fejl — den har bare ikke evnen.
  if (!provider || typeof provider.hentXg !== 'function') {
    return { manglede: 0, hentet: 0, skrevet: 0, understoettet: false };
  }
  const alle = opts.only || await allMatches(db, opts);

  // Kun kampe der ER afgjort og mangler tallet. `xgHome` er nok som prøve:
  // de to felter skrives altid sammen, aldrig det ene alene.
  // `typeof === 'number'` og ikke Number(): et felt med null ville ellers give
  // Number(null) === 0, tælle som "har xG" og aldrig blive prøvet igen.
  const harXg = (v) => typeof v === 'number' && Number.isFinite(v);
  const mangler = alle.filter((m) => m.data?.result && !harXg(m.data?.xgHome));
  if (!mangler.length) return { manglede: 0, hentet: 0, skrevet: 0 };

  const iAlt = mangler.length;
  const valgte = mangler.slice(0, XG_LOFT);
  // resolveDocs oversætter kildens nøgler til vores dokument-id'er. Vi skal
  // den anden vej, så mappet vendes — kun for de valgte, så en stor base
  // ikke bygger et map over hele sæsonen.
  const docIds = valgte.map((m) => m.id);
  // hentXg tager VORES id'er og giver KILDENS nøgler tilbage; resolveDocs
  // oversætter dem så den modsatte vej. Kernen kender dermed ikke id-formen
  // hos nogen af kilderne — se kontrakten i syncProviders.js.
  // Budgettet regnes HER og gives til provideren, som tjekker det pr. kamp.
  // Kernen kan ikke selv afbryde et await, og en Promise.race ville lade
  // kaldet løbe videre i baggrunden og stadig holde funktionen i live.
  const budgetMs = Number.isFinite(Number(opts.budgetMs)) && Number(opts.budgetMs) > 0
    ? Number(opts.budgetMs) : XG_BUDGET_MS;
  const rows = await provider.hentXg(opts.sync, fetchFn, docIds, Date.now() + budgetMs);
  const tilbage = provider.resolveDocs(rows.map((r) => r.sourceKey), docIds);

  const batch = db.batch();
  const matchesCol = db.collection('games').doc(gameId).collection('matches');
  let skrevet = 0;
  for (const r of rows) {
    const id = tilbage.get(r.sourceKey);
    if (!id) continue;
    // UDELAD frem for at sætte undefined: der er ingen
    // ignoreUndefinedProperties i dette projekt, og et undefined i en batch
    // KASTER og river hele skrivningen med.
    if (!harXg(r.xgHome) || !harXg(r.xgAway)) continue;
    // update og ikke set(merge): set ville OPRETTE et kamp-dokument, hvis en
    // nøgle nogensinde pegede forkert. Samme vagt som syncResultsCore bruger.
    batch.update(matchesCol.doc(id), {
      xgHome: r.xgHome,
      xgAway: r.xgAway,
      xgSyncedAt: FieldValue.serverTimestamp(),
    });
    skrevet += 1;
  }
  if (skrevet) await batch.commit();
  return { manglede: iAlt, hentet: rows.length, skrevet };
}

module.exports = {
  GAME_ID, SEASON_ID, TOURNAMENT_ID, STAGE_ID,
  outcomeFromScore, matchDocId, resultsUrl, syncResultsCore, pendingMatches, WINDOW_MS,
  skalMeldeLiveTavs, kampeMedLevendeStilling, erIGang, liveTavsBesked, tjekLivePuls, LIVE_STALE_MS,
  liveUrl, liveStatus, syncLiveCore, sammeMaal,
  standingsUrl, syncStandingsCore, afregnVedKomplet, runScheduledSync, runScheduledSyncAll,
  syncKickoffsCore, kickoffSynkDrift, FORTID_MARGIN_MS, IKKE_TJEKKET_VINDUE_MS, strandedMatches, allMatches, medFriskeKampe,
  syncXgCore, XG_LOFT, XG_BUDGET_MS,
};
