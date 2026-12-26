'use strict';
// ---------------------------------------------------------------------------
// spilProfil.js — navn PR. SPIL: callablen, der ejer kaldenavnet, og
// serverens ene vej til at slå spillernes viste navne op.
//
// HVORFOR EN CALLABLE OG IKKE EN REGEL. Navnet skal være unikt i spillet, og
// rules kan ikke spørge «er navnet taget?». Derfor skriver KUN serveren
// players/{uid}.kaldenavn (reglerne forbyder klienten feltet), og unikheden
// holdes af ét indeks-dokument pr. navn: games/{g}/navne/{nøgle} = {uid, satAt}.
// To samtidige krav på samme navn rammer samme dokument, og Firestore lader
// det ene forsøg tage om — det ser så navnet som taget. Samme idiom som bets'
// entydige dokument-id: «præcis én af slagsen» er et id, ikke et tjek.
//
// DOVEN FRIGIVELSE. Ingen trigger rydder indekset op. Et indeks-dokument er
// kun gyldigt, hvis holderens players-dokument findes, ikke er `slettet`, og
// stadig bærer et kaldenavn med samme nøgle. Alt andet tæller som ledigt ved
// næste krav. Admin kan derfor fjerne et krænkende navn med «Nulstil
// spil-navn» (eller ved at slette kaldenavn, forrigeKaldenavn og
// kaldenavnSatAt i konsollen — alle tre, ellers kan botten melde et skift).
//
// `forladt` BEHOLDER NAVNET. Arkivet består (forladSpil.js), og joinGame rører
// ikke kaldenavnet, så hun får det tilbage, hvis hun vender tilbage. Derfor
// siger fejlteksten «bruger eller har brugt».
//
// DET FÆLLES NAVN (saetFaellesNavnCore) bor her af samme grund: ét navnerum,
// én nøgle (navneNoegle), én helper til «er navnet optaget?» (navnOptaget) og
// ét forsøgsloft for begge callables.
// ---------------------------------------------------------------------------

const {
  navneNoegle, kaldenavnFejl, faellesNavnFejl, normaliserKaldenavn, spilVisning, skelnDubletter,
} = require('./spilNavn');

/**
 * Fejlkoderne, kernen kaster, oversat til HttpsError-kode + dansk besked.
 * Bor HER (ikke i index.js), så en test kan holde listen op mod de throws,
 * der faktisk findes i filen. «{spil}» udfyldes af `spilNavnFejl`.
 */
const SPILNAVN_ERR = {
  unauthenticated: ['unauthenticated', 'Log ind for at vælge et navn.'],
  'bad-input': ['invalid-argument', 'Mangler spil-id.'],
  // Kun SPILLEREN selv — admins nulstilling bremses ikke (spilProfil.js).
  'for-hurtigt': ['resource-exhausted', 'Vent et øjeblik, før du skifter navn igen.'],
  'not-approved': ['permission-denied', 'Din bruger er ikke godkendt.'],
  'not-admin': ['permission-denied', 'Kun en administrator kan nulstille en andens spil-navn.'],
  'no-game': ['not-found', 'Spillet findes ikke.'],
  'not-player': ['failed-precondition', 'Du deltager ikke i spillet.'],
  'no-target': ['not-found', 'Spilleren findes ikke i spillet.'],
  'no-maal': ['invalid-argument', 'Mangler spilleren.'],
  // Beskeden kommer fra kaldenavnFejl (err.besked) — samme tekst som fladen.
  'bad-name': ['invalid-argument', 'Navnet er ikke gyldigt.'],
  // «bruger eller har brugt»: navnet kan holdes af en, der har forladt
  // spillet, eller af en uden for ens egne ligaer — et navn, spilleren ikke
  // kan se nogen steder. «Optaget» alene ville lyde som en fejl (QC).
  'navn-optaget': ['already-exists', 'En anden spiller i {spil} bruger eller har brugt navnet — vælg et andet.'],
  // Spil-navnet er lig nogens FÆLLES navn — måske en, der slet ikke er med i
  // spillet. «… i {spil}» ville lyve, og navnet kan ikke ses i spillet.
  'navn-optaget-faelles': ['already-exists', 'Navnet bruges af en anden spiller — vælg et andet.'],
  // Det FÆLLES navn er taget (saetFaellesNavn). Teksten giver en vej frem
  // (Spilfører): med ét navnerum for hele platformen er «optaget» alene en
  // blindgyde for den, der hedder det samme som en anden.
  'faelles-optaget': ['already-exists', 'Navnet er allerede taget af en anden her. Tilføj fx et forbogstav: "Mads K."'],
  // Forsøgsloftet (navneForsoegTilladt) — begge navne-callables og alle spil
  // deler tælleren, og vinduet er en time fra FØRSTE forsøg. «Om lidt» ville
  // lyve for den, der prøver igen efter fem minutter (QC).
  'for-mange': ['resource-exhausted', 'For mange forsøg — prøv igen om en time.'],
};

/** [httpCode, dansk besked] for en kastet fejl — ukendte bliver `internal`. */
function spilNavnFejl(err) {
  const post = SPILNAVN_ERR[err?.message];
  if (!post) return ['internal', 'Kunne ikke gemme navnet.'];
  const [kode, tekst] = post;
  if (err.message === 'bad-name' && err.besked) return [kode, err.besked];
  return [kode, tekst.replace('{spil}', err.spil || 'spillet')];
}

/**
 * Kastet fejl → HttpsError til callablerne i index.js. Bor her, så
 * oversættelsen kan testes uden at starte en callable (index.js bevogtes
 * kun af et regex). Ukendte fejl logges — de er en kodefejl, ikke brugerens.
 */
function tilHttpsFejl(err, HttpsError, kalder) {
  const [httpCode, msg] = spilNavnFejl(err);
  if (httpCode === 'internal') console.error(`${kalder} fejlede:`, err);
  return new HttpsError(httpCode, msg);
}

function fejl(kode, ekstra = {}) {
  return Object.assign(new Error(kode), ekstra);
}

const erAdmin = (bruger) => bruger?.role === 'owner' || bruger?.role === 'globalAdmin';

/**
 * Pause mellem to navneskift for samme spiller. Hvert kald læser HELE
 * users-samlingen og spillets players (unikheden), så et script, der kaldte i
 * løkke, kunne drive Firestore-forbruget op (Security-fund). Ti sekunder
 * mærker ingen, der retter en tastefejl. Pausen bremser kun et FAKTISK skift;
 * fejlforsøg bremses af forsøgsloftet nedenfor.
 */
const NAVN_PAUSE_MS = 10_000;

/**
 * LOFT OVER DEN RÅ STRENG — før NFKC. NFKC kan gøre en streng op til 18
 * gange længere (fx U+FDFA), og normaliseringen, hvidlisten og nøglen køres
 * på hele strengen, før længden afvises. 200 er langt over begge lofter (24
 * og 40), så intet navn, et menneske skriver, rammer det.
 */
const NAVN_RAA_MAKS = 200;

/**
 * FORSØGSLOFT pr. uid, begge navne-callables. Hvert kald læser hele
 * users-samlingen plus players (saetSpilNavn: spillets; saetFaellesNavn: ALLE
 * spils via collectionGroup). Navne-scannen talte 46 users og 44 players i
 * produktion — 90 dokumenter pr. global scan (scripts/scan-navne.mjs,
 * workflowet scan-navne.yml, run 52014041571, 26/12 2026). Ti forsøg i
 * timen koster derfor højst ~900 læsninger pr. uid i timen, og ti er langt
 * mere, end nogen, der retter en tastefejl eller leder efter et ledigt navn,
 * bruger. BÅDE ok og fejl tæller — ellers kunne et script spørge «er navnet
 * taget?» i løkke uden at ramme noget.
 *
 * TILSTANDEN STÅR I SIN EGEN SAMLING, navneForsoeg/{uid} = {start, antal},
 * som kun Admin SDK kan læse og skrive (firestore.rules: `allow read, write:
 * if false`, samme mønster som inviteAttempts). Den stod først på
 * users/{uid}, men dér kan brugeren selv skrive ethvert felt, indtil reglerne
 * låser navnefelterne — og en fremmed, ikke-godkendt konto nulstillede
 * tælleren med én PATCH og fik 37 fulde scans ud af 40 kald (Security,
 * kørt mod emulatoren). Her virker loftet fra dag ét.
 */
const NAVN_FORSOEG_MAKS = 10;
const NAVN_FORSOEG_VINDUE_MS = 60 * 60 * 1000;

/** Millisekunder fra tal/Timestamp — null, hvis feltet ikke kan læses. */
function somMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  return null;
}

/**
 * Den rå streng, FØR normaliseringen: en ikke-streng eller en streng over
 * NAVN_RAA_MAKS afvises med bad-name (se NAVN_RAA_MAKS).
 */
function tjekRaatNavn(raa) {
  if (typeof raa !== 'string' || raa.length > NAVN_RAA_MAKS) throw fejl('bad-name');
}

/**
 * Må uid'et forsøge igen? REN: returnerer {tilladt, ny}, hvor `ny` er den
 * tilstand, der skal skrives. Et vindue begynder ved første forsøg og varer
 * NAVN_FORSOEG_VINDUE_MS; et `start` i fremtiden eller et skævt `antal`
 * regnes som intet vindue — ellers kunne en skæv værdi (fx efter et ur, der
 * gik forkert) låse brugeren ude for altid.
 * @param {{start?:unknown, antal?:unknown}|null} f – navneForsoeg/{uid}
 * @param {number} nowMs
 * @returns {{tilladt:boolean, ny:{start:number, antal:number}|null}}
 */
function navneForsoegTilladt(f, nowMs) {
  const start = somMs(f?.start);
  const antal = Number.isInteger(f?.antal) && f.antal > 0 ? f.antal : 0;
  const iVindue = start != null && nowMs >= start && nowMs - start < NAVN_FORSOEG_VINDUE_MS;
  if (!iVindue) return { tilladt: true, ny: { start: nowMs, antal: 1 } };
  if (antal >= NAVN_FORSOEG_MAKS) return { tilladt: false, ny: null };
  return { tilladt: true, ny: { start, antal: antal + 1 } };
}

/**
 * Tæl et forsøg (egen lille transaktion, FØR resten af kaldet), så også et
 * kald, der senere fejler, tæller. Kaster `for-mange` over loftet. Tælleren
 * står i navneForsoeg/{uid} (se NAVN_FORSOEG_MAKS) — også for en konto uden
 * users-dokument, så den tælles uden at noget oprettes i users.
 */
async function taelNavneForsoeg(db, uid, nowMs) {
  const ref = db.collection('navneForsoeg').doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const { tilladt, ny } = navneForsoegTilladt(snap.exists ? snap.data() : null, nowMs);
    if (!tilladt) throw fejl('for-mange');
    tx.set(ref, ny);
  });
}

/**
 * Er navne-nøglen optaget af en ANDEN? REN — kalderne vælger kredsen.
 * Returnerer hvad den ramte: 'kaldenavn' (en andens spil-navn), 'faellesNavn'
 * (en andens fælles navn) eller null.
 *
 * Springes over: `undtagUid` selv, players med `slettet === true` (en slettet
 * konto frigiver navnet) og users med `status === 'rejected'` (afviste holder
 * ikke navne — Afvis frigiver navnet; planens §5). Pending HOLDER navnet:
 * ellers kunne to ventende få samme navn og begge blive godkendt.
 * @param {{spillere?: Array<{uid:string, kaldenavn?:unknown, slettet?:unknown}>,
 *          brugere?: Array<{uid:string, displayName?:unknown, status?:unknown}>,
 *          noegle:string, undtagUid:string}} a
 * @returns {'kaldenavn'|'faellesNavn'|null}
 */
function navnOptaget({ spillere = [], brugere = [], noegle, undtagUid }) {
  if (!noegle) return null;
  for (const p of spillere) {
    if (p.uid === undtagUid || p.slettet === true) continue;
    if (typeof p.kaldenavn === 'string' && navneNoegle(p.kaldenavn) === noegle) return 'kaldenavn';
  }
  for (const u of brugere) {
    if (u.uid === undtagUid || u.status === 'rejected') continue;
    if (typeof u.displayName === 'string' && navneNoegle(u.displayName) === noegle) return 'faellesNavn';
  }
  return null;
}

/** Dokumenter → [{...data, uid: id}] til navnOptaget (id'et vinder over et felt). */
const somRaekker = (docs) => (docs || []).map((d) => ({ ...(d.data() || {}), uid: d.id }));

/**
 * Sæt (eller ryd) et kaldenavn i ét spil. Kaster Error med en nøgle fra
 * SPILNAVN_ERR.
 *
 * Én kerne for BEGGE veje: spilleren selv (maalUid udeladt) og admins
 * «Nulstil spil-navn» (maalUid = en anden, kaldenavn = ''). Adgangen afgøres
 * ÉT sted — se `admin`-grenen — så en mutation af den bliver rød.
 *
 * UNIKHED (QC B1). Afvis, hvis nøglen er lig en ANDEN spillers kaldenavn
 * ELLER nogens fælles navn — ikke kun det effektive navn. Ellers kunne A tage
 * «Anders», mens B (fælles navn «Anders») bar et andet kaldenavn, og B's
 * rydning ville bagefter give to «Anders». Eget fælles navn er tilladt.
 * - Kaldenavnene: alle ikke-slettede spillere i spillet, også dem, der har
 *   forladt det — de beholder deres navn, hvis de vender tilbage.
 * - De fælles navne: ALLE ikke-afviste brugere på platformen, også dem, der
 *   ikke er med i spillet. Ellers kunne et spil-navn tages på forhånd, før
 *   personen med det fælles navn meldte sig til (QC + Security).
 *
 * FORSØGSLOFT. Spilleren selv tælles (navneForsoegTilladt); admins
 * nulstilling læser intet navnerum og tælles ikke.
 *
 * NAVNESKIFT TIL RUNDE-BOTTEN. `forrigeKaldenavn` er det navn, ligaen sidst
 * KENDTE — ikke nødvendigvis det seneste. Skifter man to gange mellem to
 * opsamlinger, har ligaen aldrig set mellemnavnet, så forrige bevares, til
 * botten har meldt skiftet (games/{g}.sidsteRecapAt). null = det fælles navn.
 *
 * @param {object} db         Admin-Firestore (eller en fake med samme form)
 * @param {object} FieldValue
 * @param {{uid:string, gameId:string, kaldenavn:string, maalUid?:string, nowMs?:number}} args
 * @returns {Promise<{ok:true, kaldenavn:string|null, uaendret?:boolean}>}
 */
async function saetSpilNavnCore(db, FieldValue, { uid, gameId, kaldenavn, maalUid = null, nowMs = Date.now() }) {
  if (!uid) throw fejl('unauthenticated');
  // Et '/' i id'et ville gøre games/{id} til en sti dybere nede (fx
  // 'g/navne/x'). Det gav kun not-player, fordi det indlejrede dokument ikke
  // findes — vagten står her i stedet for at hvile på det (Security-fund).
  if (!gameId || typeof gameId !== 'string' || gameId.includes('/')) throw fejl('bad-input');
  const maal = maalUid || uid;
  tjekRaatNavn(kaldenavn);
  const ny = normaliserKaldenavn(kaldenavn);

  const callerSnap = await db.collection('users').doc(uid).get();
  const caller = callerSnap.exists ? callerSnap.data() : null;
  if (!caller || caller.status !== 'approved') throw fejl('not-approved');
  // ÉN VAGT: en anden end en selv kræver admin — og admin kan kun NULSTILLE.
  // Et navn, admin satte på en spiller, ville være et øgenavn, ingen kan
  // tage ansvaret for på væggen.
  const admin = maal !== uid;
  if (admin && (!erAdmin(caller) || ny !== '')) throw fejl('not-admin');
  if (!admin) await taelNavneForsoeg(db, uid, nowMs);

  const gameRef = db.collection('games').doc(gameId);
  const gameSnap = await gameRef.get();
  if (!gameSnap.exists) throw fejl('no-game');
  const game = gameSnap.data() || {};
  const spil = typeof game.name === 'string' && game.name ? game.name : 'spillet';

  const playerRef = gameRef.collection('players').doc(maal);
  const playerSnap = await playerRef.get();
  const player = playerSnap.exists ? playerSnap.data() : null;
  if (!player || player.slettet === true) throw fejl(admin ? 'no-target' : 'not-player');
  // Spilleren selv skal være AKTIV deltager (samme gate som erAktivDeltager i
  // reglerne). Admin må nulstille også en, der har forladt spillet — det
  // krænkende navn står stadig i de gamle opslag og i arkivet.
  if (!admin && player.forladt === true) throw fejl('not-player');
  // Pausen gælder kun et FAKTISK skift: «Gem» med samme navn (fx for at
  // skifte hold) svarer «uændret» i transaktionen. Et tidspunkt i fremtiden
  // (skrevet af en klient før reglen lukkede feltet) låser ikke for altid.
  const sidstSat = somMs(player.kaldenavnSatAt);
  const nuvaerende = typeof player.kaldenavn === 'string' ? player.kaldenavn : '';
  if (!admin && ny !== nuvaerende && sidstSat != null
    && nowMs >= sidstSat && nowMs - sidstSat < NAVN_PAUSE_MS) {
    throw fejl('for-hurtigt');
  }

  if (ny) {
    const besked = kaldenavnFejl(ny);
    if (besked) throw fejl('bad-name', { besked });
  }
  const nyNoegle = ny ? navneNoegle(ny) : '';

  // Uden for transaktionen: de andres kaldenavne i spillet og ALLE fælles
  // navne. Det fælles navn er en fri klient-skrivning på users/{uid}, så ingen
  // transaktion kan gøre det tjek atomart alligevel; kaldenavnene dækkes
  // atomart af indekset. Læsningen: hele users + spillets players (se
  // NAVN_FORSOEG_MAKS for tallene).
  if (nyNoegle) {
    const [spillerSnap, brugerSnap] = await Promise.all([
      gameRef.collection('players').get(),
      db.collection('users').get(),
    ]);
    const hvem = navnOptaget({
      spillere: somRaekker(spillerSnap.docs),
      brugere: somRaekker(brugerSnap.docs),
      noegle: nyNoegle,
      undtagUid: maal,
    });
    if (hvem === 'kaldenavn') throw fejl('navn-optaget', { spil });
    if (hvem === 'faellesNavn') throw fejl('navn-optaget-faelles');
  }

  const sidsteRecapAt = somMs(game.sidsteRecapAt);

  return db.runTransaction(async (tx) => {
    // ALLE læsninger før skrivningerne (Firestores transaktionsregel).
    const pSnap = await tx.get(playerRef);
    const p = pSnap.exists ? pSnap.data() : null;
    if (!p || p.slettet === true) throw fejl(admin ? 'no-target' : 'not-player');
    const gammel = typeof p.kaldenavn === 'string' ? p.kaldenavn : '';
    // Admin går ALTID videre til nulstillings-grenen: har spilleren selv ryddet
    // navnet, efter botten meldte det, står forrigeKaldenavn tilbage og ville
    // ellers give «Grimtnavn hedder nu Anders» i næste opsamling (QC).
    if (gammel === ny && !admin) return { ok: true, kaldenavn: ny || null, uaendret: true };
    const gammelNoegle = navneNoegle(gammel);

    const navneCol = gameRef.collection('navne');
    let nyRef = null;
    if (nyNoegle) {
      nyRef = navneCol.doc(nyNoegle);
      const idx = await tx.get(nyRef);
      const holder = idx.exists ? idx.data()?.uid : null;
      if (holder && holder !== maal) {
        const hSnap = await tx.get(gameRef.collection('players').doc(holder));
        const h = hSnap.exists ? hSnap.data() : null;
        const gyldig = !!h && h.slettet !== true && navneNoegle(h.kaldenavn) === nyNoegle;
        if (gyldig) throw fejl('navn-optaget', { spil });
      }
    }
    // Det gamle indeks slettes kun, hvis det peger på MIG — et forældet
    // dokument, en anden siden har overtaget, er hans nu.
    let gammelRef = null;
    if (gammelNoegle && gammelNoegle !== nyNoegle) {
      const ref = navneCol.doc(gammelNoegle);
      const g = await tx.get(ref);
      if (g.exists && g.data()?.uid === maal) gammelRef = ref;
    }

    if (nyRef) tx.set(nyRef, { uid: maal, satAt: nowMs });
    if (gammelRef) tx.delete(gammelRef);

    // ADMINS NULSTILLING MELDES IKKE. Knappen findes til krænkende navne; et
    // navneskift ville få Runde-Botten til at skrive det fjernede navn på
    // hver af spillerens ligavægge («Grimtnavn hedder nu Anders») — præcis
    // det, admin ville have væk (QC, blokerende). Både forrige navn og
    // tidspunktet slettes, så navneskiftFakta intet har at melde, og et
    // senere skift fra spilleren selv regnes fra det fælles navn.
    if (admin) {
      tx.update(playerRef, {
        kaldenavn: FieldValue.delete(),
        kaldenavnSatAt: FieldValue.delete(),
        forrigeKaldenavn: FieldValue.delete(),
      });
      return { ok: true, kaldenavn: null };
    }
    const forrigeSatAt = somMs(p.kaldenavnSatAt);
    const meldt = forrigeSatAt == null || (sidsteRecapAt != null && forrigeSatAt <= sidsteRecapAt);
    const opdatering = {
      kaldenavn: ny || FieldValue.delete(),
      kaldenavnSatAt: nowMs,
    };
    if (meldt) opdatering.forrigeKaldenavn = gammel || null;
    tx.update(playerRef, opdatering);
    return { ok: true, kaldenavn: ny || null };
  });
}

/**
 * Admins «Nulstil spil-navn». Kræver en spiller: et tomt maalUid ville i
 * saetSpilNavnCore betyde «mig selv» — så nulstillede admin sit EGET navn og
 * fik et «er nulstillet» for en anden.
 */
async function nulstilSpilNavnCore(db, FieldValue, { uid, gameId, maalUid, nowMs }) {
  const maal = typeof maalUid === 'string' ? maalUid.trim() : '';
  if (!maal) throw fejl('no-maal');
  return saetSpilNavnCore(db, FieldValue, { uid, gameId, kaldenavn: '', maalUid: maal, nowMs });
}

/** Stien games/{g}/players/{uid} — og ikke en anden samling, der også hedder «players». */
const SPILLER_STI = /^games\/[^/]+\/players\/[^/]+$/;

/**
 * Sæt det FÆLLES navn (users/{uid}.displayName) — serverens vej til navnet,
 * der står i hver stilling, hvor spilleren ikke har valgt et spil-navn. Kaster
 * Error med en nøgle fra SPILNAVN_ERR.
 *
 * INERT INDTIL KLIENTEN SKIFTER. Ingen flade kalder callablen endnu; profilen
 * og signup skriver stadig feltet direkte, til reglerne låser det. Navnet på
 * Auth-kontoen (updateProfile) hører til klienten og røres ikke her.
 *
 * ÉT NAVNERUM FOR HELE PLATFORMEN (ejerens svar S1). Afvist, hvis nøglen er
 * lig en ANDEN ikke-afvist brugers fælles navn eller en ANDEN spillers
 * spil-navn i ET HVILKET SOM HELST spil (collectionGroup('players'), kun
 * stierne games/{g}/players/{uid}). Slettede spillere og afviste brugere
 * holder ikke navne (navnOptaget). Eksisterende dubletter må stå — man kan
 * bare ikke skifte TIL et optaget navn. Egen gamle nøgle er altid tilladt
 * («anders j» → «Anders J.»).
 *
 * RÆKKEFØLGEN ER BESLUTNINGER:
 * 1. Login, så den rå streng (før NFKC), så forsøgsloftet (navneForsoeg/{uid},
 *    tælles også for en konto uden users-dokument).
 * 2. Afviste brugere afvises. Pending er tilladt: navnet vælges før
 *    godkendelsen. MANGLER users-dokumentet, behandles kontoen som en
 *    navneløs pending — dokumentet oprettes først sammen med navnet (trin 7).
 * 3. UÆNDRET FØR VALIDERING. Et gammelt navn, den nye validering ikke kunne
 *    godkende («Mads 🏅», «Bo  Thomsen»), kan altid «gemmes» uden ændring —
 *    ellers kunne en bruger ikke gemme sin profil uden at skifte navn.
 *    Sammenligningen er på den NORMALISEREDE form (apostrof-folden indgår).
 * 4. Tom streng og formatfejl (faellesNavnFejl) afvises.
 * 5. Pausen (NAVN_PAUSE_MS) på faellesNavnSatAt; første navn bremses ikke.
 * 6. Unikheden — sprunget over, når nøglen er den gamle.
 * 7. Skrivningen: præcis {displayName, faellesNavnSatAt}. role og status
 *    skrives aldrig på et eksisterende dokument. Mangler dokumentet, oprettes
 *    det som {role:'player', status:'pending', createdAt} plus navnet — præcis
 *    det, reglerne lader enhver bruger oprette selv.
 *
 * @param {object} db         Admin-Firestore (eller en fake med samme form)
 * @param {object} FieldValue
 * @param {{uid:string, navn:unknown, nowMs?:number}} args
 * @returns {Promise<{ok:true, displayName:string, uaendret?:boolean}>}
 */
async function saetFaellesNavnCore(db, FieldValue, { uid, navn, nowMs = Date.now() }) {
  if (!uid) throw fejl('unauthenticated');
  tjekRaatNavn(navn);
  await taelNavneForsoeg(db, uid, nowMs);

  const userRef = db.collection('users').doc(uid);
  // Et manglende dokument er en navneløs pending (oprettes ved skrivningen).
  const lesBruger = (snap) => {
    const u = snap.exists ? (snap.data() || {}) : {};
    if (u.status === 'rejected') throw fejl('not-approved');
    return u;
  };
  const bruger = lesBruger(await userRef.get());
  const nuvaerende = typeof bruger.displayName === 'string' ? bruger.displayName : '';
  const ny = normaliserKaldenavn(navn);

  if (ny && ny === normaliserKaldenavn(nuvaerende)) return { ok: true, displayName: nuvaerende, uaendret: true };

  if (!ny) throw fejl('bad-name', { besked: 'Du skal have et navn.' });
  const besked = faellesNavnFejl(ny);
  if (besked) throw fejl('bad-name', { besked });

  const sidstSat = somMs(bruger.faellesNavnSatAt);
  if (sidstSat != null && nowMs >= sidstSat && nowMs - sidstSat < NAVN_PAUSE_MS) throw fejl('for-hurtigt');

  const nyNoegle = navneNoegle(ny);
  if (nyNoegle !== navneNoegle(nuvaerende)) {
    const [brugerSnap, spillerSnap] = await Promise.all([
      db.collection('users').get(),
      db.collectionGroup('players').get(),
    ]);
    const hvem = navnOptaget({
      spillere: spillerSnap.docs.filter((d) => SPILLER_STI.test(d.ref?.path || '')).map((d) => ({ ...(d.data() || {}), uid: d.id })),
      brugere: somRaekker(brugerSnap.docs),
      noegle: nyNoegle,
      undtagUid: uid,
    });
    if (hvem) throw fejl('faelles-optaget');
  }

  return db.runTransaction(async (tx) => {
    // Status kan være skiftet til «afvist» siden læsningen ovenfor.
    const snap = await tx.get(userRef);
    lesBruger(snap);
    const navnFelter = { displayName: ny, faellesNavnSatAt: nowMs };
    if (snap.exists) tx.update(userRef, navnFelter);
    else tx.create(userRef, { role: 'player', status: 'pending', createdAt: FieldValue.serverTimestamp(), ...navnFelter });
    return { ok: true, displayName: ny };
  });
}

/**
 * Viste navne for et sæt spillere i ÉT spil — REN, så kalderne kan genbruge
 * de dokumenter, de allerede har læst. Dubletter (samme nøgle blandt de
 * viste) skelnes med en parentes på begge rækker — se skelnDubletter.
 * @param {string[]} uids
 * @param {Map<string,object>} spillere – uid → players-data
 * @param {Map<string,object>} brugere  – uid → users-data
 * @param {{fallback?:string}} [o]
 * @returns {Map<string, {navn:string, emoji:string|null, faellesNavn:string, harKaldenavn:boolean, dublet:boolean, skelt:boolean}>}
 */
function visningsKort(uids, spillere, brugere, { fallback = 'Spiller' } = {}) {
  const liste = (uids || []).map((u) => ({
    uid: u, ...spilVisning(spillere.get(u), brugere.get(u), { fallback }),
  }));
  return new Map(skelnDubletter(liste).map((v) => [v.uid, v]));
}

/**
 * players-dokumenterne fra en læsning, som Map uid → data. Tolerant over for
 * et dokument uden data (samme greb som aktiveSpillere).
 */
function spillerKort(docs) {
  return new Map((docs || []).map((d) => [d.id, typeof d.data === 'function' ? (d.data() || {}) : {}]));
}

/**
 * Den ene server-vej til viste navne: ét getAll over players- og
 * users-dokumenterne → visningsKort. Erstatter de syv kopier af
 * `getAll(users…) → brugere`, der hver slog `displayName` op selv.
 * @returns {Promise<Map<string, object>>}
 */
async function hentSpilVisning(db, gameId, uids, { fallback = 'Spiller' } = {}) {
  const unikke = [...new Set((uids || []).filter((u) => typeof u === 'string' && u))];
  if (unikke.length === 0) return new Map();
  const gameRef = db.collection('games').doc(gameId);
  const docs = await db.getAll(
    ...unikke.map((u) => gameRef.collection('players').doc(u)),
    ...unikke.map((u) => db.collection('users').doc(u)),
  );
  const spillere = new Map();
  const brugere = new Map();
  unikke.forEach((u, i) => {
    const p = docs[i];
    const b = docs[unikke.length + i];
    if (p?.exists) spillere.set(u, p.data());
    if (b?.exists) brugere.set(u, b.data());
  });
  return visningsKort(unikke, spillere, brugere, { fallback });
}

module.exports = {
  SPILNAVN_ERR, NAVN_PAUSE_MS, NAVN_RAA_MAKS, NAVN_FORSOEG_MAKS, NAVN_FORSOEG_VINDUE_MS,
  somMs, spilNavnFejl, tilHttpsFejl, navneForsoegTilladt, navnOptaget, saetSpilNavnCore, nulstilSpilNavnCore, saetFaellesNavnCore,
  visningsKort, spillerKort, hentSpilVisning,
};
