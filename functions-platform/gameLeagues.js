// ---------------------------------------------------------------------------
// functions-platform/gameLeagues.js — server-side "deltag i liga via kode".
//
// Ligaer (games/{gameId}/leagues) er kun læsbare for medlemmer, så en spiller
// kan ikke selv finde/tilføje sig til vilkårlige ligaer. Denne funktion slår
// ligaen op ud fra koden (Admin SDK) og tilføjer kalderen til memberUids.
//
// En liga-kode ER en invitation (deles bevidst af ejeren). Derfor virker den
// som ét-kliks tilmelding: en godkendt bruger tilføjes direkte, og en endnu
// ikke-godkendt / ikke-deltagende bruger bliver AUTO-godkendt og AUTO-tilmeldt
// spillet, før de føjes til ligaen. Kræver dog en eksisterende brugerprofil
// (oprettes ved registrering) — findes den ikke, kastes 'no-user'.
// ---------------------------------------------------------------------------

const { aktiveSpillere } = require('./forladSpil');
const { hentSpilVisning, visningsKort, spillerKort, somMs } = require('./spilProfil');
const { beggeNavne } = require('./spilNavn');
const { memberUidsOf } = require('./playerLeagues');
const { harLigaKopi } = require('./ligaKopi');
const {
  ALLE_LIGA_ID, ALLE_LIGA_NAVN, harAlleLiga, erAlleLiga,
} = require('./alleLiga');
const { meldAlarm, loesDriftAlarmer } = require('./driftlog');

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase();
}

/**
 * Fejlkoderne redeemLeagueCodeCore kaster, oversat til HttpsError-kode +
 * dansk besked. Bor HER og ikke i index.js, så en test kan holde listen op
 * mod de throws, der faktisk findes i filen: index.js kan ikke importeres
 * uden firebase-functions, og posten ville ellers være udækket.
 */
const LEAGUE_ERR = {
  unauthenticated: ['unauthenticated', 'Log ind for at deltage.'],
  'bad-code': ['invalid-argument', 'Indtast en gyldig kode.'],
  'no-user': ['failed-precondition', 'Opret en bruger først, så tilmelder vi dig ligaen.'],
  'not-found': ['not-found', 'Ingen liga fundet med den kode.'],
  // Samme ordlyd som Tour-udgaven (functions/invites.js), så en afvist bruger
  // får det samme svar uanset hvilken app hen står i.
  rejected: ['permission-denied', 'Din adgang er afvist. Kontakt en administrator.'],
  // Dørmanden for svar-status (#38) bruger samme tabel — én oversættelse pr. kode.
  'not-approved': ['permission-denied', 'Din bruger er ikke godkendt.'],
  'not-member': ['permission-denied', 'Kun ligaens medlemmer kan se svar-status.'],
  // Admin-medlemsstyringen (#61) deler tabellen — én oversættelse pr. kode.
  'not-admin': ['permission-denied', 'Kun en administrator kan ændre liga-medlemmer.'],
  'no-game': ['not-found', 'Spillet findes ikke.'],
  'no-league': ['not-found', 'Ligaen findes ikke i dette spil.'],
  'no-target': ['not-found', 'Brugeren findes ikke.'],
  'owner-locked': ['failed-precondition', 'Ligaens ejer kan ikke fjernes. Slet ligaen i stedet.'],
  // Liga-kopien (PL-foråret): spillet har ingen forgænger (harLigaKopi), eller
  // forgængeren findes ikke. Kilden læses af spil-dokumentet, aldrig af kaldet.
  'no-source': ['failed-precondition', 'Spillet har intet forrige spil at kopiere ligaer fra.'],
  // Liga-kopien: valget af ligaer (fluebenene) er ugyldigt — forkert form,
  // for mange, eller en liga, der ikke findes i forgængeren (valgFraKald).
  'bad-valg': ['invalid-argument', 'Valget af ligaer er ugyldigt. Tryk «vis hvad der sker» igen.'],
};

/**
 * Kernen (uden Cloud Functions-wrapper — testbar med injiceret db/FieldValue).
 * Kaster Error med en af nøglerne i LEAGUE_ERR ved fejl.
 * @returns {Promise<{leagueId:string, name:string, already:boolean}>}
 */
async function redeemLeagueCodeCore(db, FieldValue, { uid, gameId, code }) {
  const clean = normalizeCode(code);
  if (!uid) throw new Error('unauthenticated');
  if (!gameId || clean.length < 4) throw new Error('bad-code');

  // Brugerprofilen skal findes (oprettes ved registrering).
  const userRef = db.collection('users').doc(uid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) throw new Error('no-user');

  // En AFVIST bruger må ikke kunne gen-godkende sig selv via en liga-kode —
  // ellers omgås moderering fuldstændigt. Koden behøver ikke være hemmelig for
  // den bortviste: de var selv medlem, da de blev smidt ud. Tour-udgaven har
  // haft dette værn hele tiden (functions/invites.js); platformen manglede det.
  //
  // Tjekkes FØR liga-opslaget, så en afvist bruger ikke kan bruge funktionen
  // til at afgøre, om en kode findes.
  if (userSnap.data().status === 'rejected') throw new Error('rejected');

  // Slå ligaen op — en ugyldig kode må aldrig auto-godkende nogen.
  const q = await db.collection('games').doc(gameId).collection('leagues')
    .where('code', '==', clean).limit(1).get();
  if (q.empty) throw new Error('not-found');

  // Invitation → auto-godkend brugeren, hvis de ikke allerede er det.
  if (userSnap.data().status !== 'approved') {
    await userRef.update({ status: 'approved' });
  }
  // Invitation → auto-tilmeld spillet, hvis de ikke allerede er deltager.
  const playerRef = db.collection('games').doc(gameId).collection('players').doc(uid);
  const playerSnap = await playerRef.get();
  if (!playerSnap.exists) {
    await playerRef.set({ uid, joinedAt: FieldValue.serverTimestamp() });
  } else if (playerSnap.data()?.forladt === true) {
    // Har hun forladt spillet, er ligakoden en vej tilbage: arkivet vækkes,
    // ellers stod hun i ligaen som medlem, mens serveren regnede hende for ude.
    await playerRef.update({ forladt: FieldValue.delete(), forladtAt: FieldValue.delete(), joinedAt: FieldValue.serverTimestamp() });
  }

  const leagueDoc = q.docs[0];
  const data = leagueDoc.data();
  const members = Array.isArray(data.memberUids) ? data.memberUids : [];
  if (members.includes(uid)) {
    return { leagueId: leagueDoc.id, name: data.name, already: true };
  }
  await leagueDoc.ref.update({ memberUids: FieldValue.arrayUnion(uid) });
  return { leagueId: leagueDoc.id, name: data.name, already: false };
}

/**
 * Hvem mangler at svare på ligaens ÅBNE spørgsmål? (opgave #38)
 *
 * REN kerne — alle beslutninger her, så de kan mutationstestes:
 * - "Åbent" kopierer SKRIVEREGLEN i firestore.rules (kan der stadig svares?):
 *   se erAabent nedenfor. IKKE lqSettled og
 *   IKKE settledQuestionIds — de tre definitioner var allerede uenige, og
 *   listes nogen som "mangler" på et spørgsmål, de er låst ude af, er det en
 *   falsk anklage (QC-fund på planen).
 * - besvaret afgøres af DOKUMENT-EKSISTENS på de deterministiske id'er
 *   `${qId}_${uid}` for ligaens NUVÆRENDE medlemmer. Derfor kan et tidligere
 *   medlems svar aldrig tælle med ("5 af 4"-fælden), og der er ingen
 *   id-parsing, der kan pege på den forkerte (spilfører-fælden) — begge
 *   umulige pr. konstruktion, ikke pr. disciplin.
 * - Svar-DATA optræder ingen steder: kernen modtager kun eksistens-sæt.
 *
 * Sortering: nærmeste deadline først; uden deadline sidst ("ingen hastighed").
 */

// Åbent = kan der stadig SVARES? Kopierer skrivereglen PRÆCIST: i rules fejler
// et opslag på en MANGLENDE nøgle lukket (deny), så kun facit === null — nøglen
// sat til null, som createLeagueQuestion altid skriver — er åbent. `== null`
// regnede en udeladt nøgle som åben og listede folk som "mangler" på et
// spørgsmål, INGEN kunne svare på (Security-fund, emulator-bekræftet). Én
// definition, begge kaldesteder — så en mutation af den bliver rød ét sted.
function erAabent(q, nowMs) {
  return q.facit === null
    && (q.deadline === null || (typeof q.deadline === 'number' && nowMs < q.deadline));
}

/**
 * Dørmanden for svar-status — REN, så beslutningen kan mutationstestes
 * (Security-fund: en BORTVIST spiller beholdt adgang, fordi callablen kun
 * krævede login + medlemskab; rules kræver isApproved() på hver eneste
 * leagues-gren, og serveren må ikke være mere gavmild end browseren).
 * Approved-tjekket kommer FØR eksistens-svaret: en ikke-godkendt bruger må
 * heller ikke kunne sondere, OM et liga-id findes. Kaster LEAGUE_ERR-nøgler.
 */
function tjekSvarStatusAdgang({ uid, bruger, memberUids, ligaFindes }) {
  if (!bruger || bruger.status !== 'approved') throw new Error('not-approved');
  if (!ligaFindes) return; // not-found afgøres af kalderen — men først efter approved
  const admin = bruger.role === 'owner' || bruger.role === 'globalAdmin';
  if (!admin && !memberUids.includes(uid)) throw new Error('not-member');
}

/**
 * Må denne bruger STYRE liga-medlemmer? Én beslutning ét sted.
 *
 * Bevidst SNÆVRERE end tjekSvarStatusAdgang: dér må et medlem se sin egen
 * ligas svar-status, men her er der ingen medlems-gren. Medlemskab afgør, hvem
 * der ser hvis tips, og en tilføjelse afslører hele tip-historikken begge veje
 * (se firestore.rules-kommentaren ved leagueIds-spejlingen). Derfor: kun
 * globalAdmin og owner, læst af users/{uid}.role — samme kilde som
 * isGlobalAdmin() i reglerne. Klientens fane-gate er kosmetik; DEN HER er
 * autoriteten.
 */
function tjekMedlemsstyringAdgang(bruger) {
  if (!bruger || bruger.status !== 'approved') throw new Error('not-approved');
  if (bruger.role !== 'owner' && bruger.role !== 'globalAdmin') throw new Error('not-admin');
}

/**
 * @param {{visning:Map<string,{navn:string}>}} o – navnet I SPILLET pr. uid
 *   (hentSpilVisning): listen ses af ligaens medlemmer, så den viser samme
 *   navn som stillingen.
 */
function byggSpoergsmaalStatus({ spoergsmaal, memberUids, harSvaret, visning, nowMs }) {
  const aabne = (spoergsmaal || [])
    .filter((q) => erAabent(q, nowMs))
    .sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity));
  return aabne.map((q) => {
    const svaret = harSvaret.get(q.id) || new Set();
    const mangler = memberUids
      .filter((uid) => !svaret.has(uid))
      .map((uid) => {
        // Typevagten bor i spilVisning: users-reglen type-tjekker ikke
        // displayName, så et tal eller objekt må ikke kunne vælte kortet for
        // hele ligaen (localeCompare ville kaste).
        const navn = visning.get(uid)?.navn;
        return { uid, navn: (typeof navn === 'string' && navn ? navn : 'Spiller').slice(0, 60) };
      })
      .sort((a, b) => a.navn.localeCompare(b.navn, 'da'));
    return {
      id: q.id,
      label: typeof q.label === 'string' ? q.label.slice(0, 120) : '',
      deadline: q.deadline ?? null,
      besvaret: memberUids.length - mangler.length,
      ialt: memberUids.length,
      mangler,
    };
  });
}

/**
 * Tynd læser: adgangen afgøres HER (tjekSvarStatusAdgang), før noget dyrt
 * læses — callablen oversætter kun fejlkoderne til HttpsError via LEAGUE_ERR.
 * questionAnswers læses som RENE EKSISTENS-TJEK via db.getAll på de
 * deterministiske id'er — .data() kaldes aldrig på et svar, så svar-feltet
 * forlader aldrig databasen. Callablen findes, fordi questionAnswers som det
 * ENESTE sted i spillet ingen isGlobalAdmin-læsegren har (firestore.rules):
 * hverken ejer eller admin kan læse åbne svar fra browseren — og sådan skal
 * det blive ved med at være. "Forenkl" den aldrig til en klient-query.
 */
async function hentSpoergsmaalStatus(db, { gameId, leagueId, uid, nowMs = Date.now() }) {
  const leagueRef = db.collection('games').doc(gameId).collection('leagues').doc(leagueId);
  // Adgangen afgøres FØR de dyre læsninger (Security-fund: en afvist kalder
  // kostede før op mod tusindvis af svar-opslag pr. kald — uden App Check kan
  // det brænde kvoten af i en løkke; nu koster en afvisning 2 læsninger).
  const [leagueSnap, callerSnap] = await Promise.all([
    leagueRef.get(),
    db.collection('users').doc(uid).get(),
  ]);
  const memberUids = leagueSnap.exists
    ? (leagueSnap.data().memberUids || []).filter((u) => typeof u === 'string')
    : [];
  tjekSvarStatusAdgang({
    uid,
    bruger: callerSnap.exists ? callerSnap.data() : null,
    memberUids,
    ligaFindes: leagueSnap.exists,
  });
  if (!leagueSnap.exists) return null;

  const qSnap = await leagueRef.collection('questions').get();
  const spoergsmaal = qSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
  const aabne = spoergsmaal.filter((q) => erAabent(q, nowMs));
  const harSvaret = new Map();
  if (aabne.length && memberUids.length) {
    const refs = [];
    for (const q of aabne) {
      for (const uid of memberUids) refs.push(leagueRef.collection('questionAnswers').doc(`${q.id}_${uid}`));
    }
    const snaps = await db.getAll(...refs, { fieldMask: [] });
    let i = 0;
    for (const q of aabne) {
      const sæt = new Set();
      for (const uid of memberUids) {
        if (snaps[i].exists) sæt.add(uid);
        i += 1;
      }
      harSvaret.set(q.id, sæt);
    }
  }

  const visning = await hentSpilVisning(db, gameId, memberUids);

  return {
    leagueName: leagueSnap.data().name || leagueId,
    memberUids,
    spoergsmaal: byggSpoergsmaalStatus({ spoergsmaal, memberUids, harSvaret, visning, nowMs }),
  };
}

/**
 * LÆSE-vejen: alle ligaer i ét spil, med medlemmernes navne — til admin.
 *
 * HVORFOR DEN SKAL VÆRE EN CALLABLE. `firestore.rules:952` tillader kun at
 * læse en spil-liga, hvis man selv står i memberUids. Der er INGEN
 * admin-gren, modsat top-niveau `leagues` (linje 344) — og det er præcis
 * derfor Tour-adminfanen virker, mens en tilsvarende klient-query her ville
 * give permission-denied for en admin, der ikke selv er medlem. Reglen åbnes
 * ikke; læsningen flyttes til serveren.
 *
 * Returnerer OGSÅ spillets deltagere, så fladen kan tilbyde dem i vælgeren
 * uden et ekstra kald — og så "hvem kan tilføjes" er ét svar fra én kilde.
 */
async function hentLigaMedlemmer(db, { uid, gameId }) {
  if (!uid) throw new Error('unauthenticated');
  if (!gameId) throw new Error('bad-code');
  const brugerSnap = await db.collection('users').doc(uid).get();
  tjekMedlemsstyringAdgang(brugerSnap.exists ? brugerSnap.data() : null);

  const gameSnap = await db.collection('games').doc(gameId).get();
  if (!gameSnap.exists) throw new Error('no-game');

  const [ligaSnap, spillerSnap] = await Promise.all([
    db.collection('games').doc(gameId).collection('leagues').get(),
    db.collection('games').doc(gameId).collection('players').get(),
  ]);

  // Navne til alle, der optræder — både medlemmer og mulige tilføjelser.
  const uids = new Set();
  for (const d of ligaSnap.docs) for (const u of (d.data().memberUids || [])) uids.add(u);
  for (const d of spillerSnap.docs) uids.add(d.id);
  // BEGGE navne til admin («Tipkongen (Anders J.)»), en dublet-markør (QC B2:
  // to viste rækker med samme navn er en fejl, der ellers kun kan opstå
  // tavst) og harKaldenavn, så fladen ved, hvem «Nulstil spil-navn» gælder.
  const brugere = new Map();
  for (const del of [...uids]) {
    const u = await db.collection('users').doc(del).get();
    if (u.exists) brugere.set(del, u.data());
  }
  const spillere = spillerKort(spillerSnap.docs);
  const visning = visningsKort([...uids], spillere, brugere, { fallback: 'Spiller' });
  const navnFor = (u) => {
    const v = visning.get(u);
    const p = spillere.get(u);
    return {
      uid: u,
      navn: (beggeNavne(v) || 'Spiller').slice(0, 60),
      harKaldenavn: !!v?.harKaldenavn,
      dublet: !!v?.dublet,
      // HVEM KOM FØRST — kun for en dublet, hvor admin skal vælge mellem to
      // veje (QC): joinedAt for begge rækker og kaldenavnSatAt for den med
      // spil-navn, i ms (null = ukendt). joinedAt skrives igen, når en, der
      // har forladt spillet, vender tilbage (joinGame/redeem) — så er det
      // seneste tilmelding, ikke den første. `skelt`: står rækken med en
      // parentes? Fladen gater sit råd på DET, ikke på harKaldenavn — et
      // spil-navn lig ens eget fælles navn er en dublet uden parentes (QC).
      ...(v?.dublet ? {
        skelt: !!v.skelt,
        joinedAt: somMs(p?.joinedAt),
        kaldenavnSatAt: v.harKaldenavn ? somMs(p?.kaldenavnSatAt) : null,
      } : {}),
    };
  };

  return {
    // `code` udelades med vilje: en admin skal kunne styre medlemmer uden at
    // få ligaens invitationskode udleveret i en API-svar-krop.
    ligaer: ligaSnap.docs.map((d) => {
      const data = d.data();
      const members = Array.isArray(data.memberUids) ? data.memberUids : [];
      return {
        id: d.id,
        // TYPE-VAGT, ikke String(): reglerne kræver `name is string` ved
        // OPRETTELSE, men ejer-grenen ved OPDATERING (firestore.rules:979-983)
        // siger intet om feltet. En liga-ejer kan derfor lovligt skrive
        // { toString: null }, og String() ville kaste — fejlen rammer ikke
        // LEAGUE_ERR, kaldet svarer `internal`, og HELE fanen dør for spillet,
        // også for de ligaer der ikke er forgiftet. Så mister administratoren
        // netop evnen til at rydde op efter den, der gjorde det.
        //
        // Vagten hører HER og ikke i reglerne: `name is string` på
        // update-grenen ville låse en liga med et allerede skævt navn ude af
        // omdøbning. Samme værn som displayName har nedenfor.
        navn: (typeof data.name === 'string' ? data.name : '').slice(0, 80),
        ownerUid: data.ownerUid || null,
        medlemmer: members.map(navnFor),
      };
    }).sort((a, b) => a.navn.localeCompare(b.navn, 'da')),
    // Forladte er ikke deltagere — de skal selv vende tilbage (Deltag/ligakode),
    // ikke tilføjes af en admin som om intet var hændt.
    deltagere: aktiveSpillere(spillerSnap.docs).map((d) => navnFor(d.id))
      .sort((a, b) => a.navn.localeCompare(b.navn, 'da')),
  };
}

/**
 * SKRIVE-vejen: meld en spiller ind i eller ud af en liga i et spil.
 *
 * ARBEJDET ER KUN ÉN arrayUnion/arrayRemove. `syncPlayerLeagues`
 * (index.js, onDocumentWritten på games/{gameId}/leagues/{leagueId}) spejler
 * selv ændringen ned i players/{uid}.leagueIds OG i leagueIds på alle
 * spillerens bets. Skriv ALDRIG de felter her: to skrivepunkter om samme
 * sandhed betyder, at den sidste vinder, og at en fejl i den ene er usynlig.
 *
 * SPILLEREN OPRETTES, HVIS HAN MANGLER — samme adfærd som
 * redeemLeagueCodeCore. Det er ikke bekvemmelighed: `applyMembershipDelta`
 * SPRINGER TAVST OVER en uid uden players-dokument, og så ville brugeren stå
 * i memberUids uden leagueIds — han kunne læse ligaen og væggen, men ville
 * ikke optræde i stillingen og dele ingen tips. Første udkast af denne
 * funktion afviste i stedet, men det modsagde husets eget svar: en
 * liga-invitation ER en invitation til spillet.
 *
 * EJEREN KAN IKKE FJERNES. deleteLeague findes til at nedlægge en liga; en
 * ejerløs liga er en tilstand, ingen flade kan rette.
 */
async function saetLigaMedlemCore(db, FieldValue, { uid, gameId, leagueId, maalUid, medlem }) {
  if (!uid) throw new Error('unauthenticated');
  if (!gameId || !leagueId || !maalUid) throw new Error('bad-code');
  const brugerSnap = await db.collection('users').doc(uid).get();
  tjekMedlemsstyringAdgang(brugerSnap.exists ? brugerSnap.data() : null);

  const maalSnap = await db.collection('users').doc(maalUid).get();
  if (!maalSnap.exists) throw new Error('no-target');

  const ligaRef = db.collection('games').doc(gameId).collection('leagues').doc(leagueId);
  const ligaSnap = await ligaRef.get();
  if (!ligaSnap.exists) throw new Error('no-league');
  const data = ligaSnap.data();
  const members = Array.isArray(data.memberUids) ? data.memberUids : [];

  if (!medlem) {
    if (data.ownerUid === maalUid) throw new Error('owner-locked');
    if (!members.includes(maalUid)) return { aendret: false, medlem: false };
    await ligaRef.update({ memberUids: FieldValue.arrayRemove(maalUid) });
    return { aendret: true, medlem: false };
  }

  // Vagten mod den bortviste hører KUN i tilføj-grenen. Stod den før
  // forgreningen, spærrede den også oprydningen: den bruger, man mest af alt
  // vil melde ud, ville være den eneste man ikke kunne — og administratoren
  // fik en fejl om MÅLETS status. Den afviste blev så stående i memberUids,
  // beholdt sine leagueIds og talte fortsat i ligaens stilling.
  if (maalSnap.data().status === 'rejected') throw new Error('rejected');

  if (members.includes(maalUid)) return { aendret: false, medlem: true };
  if (maalSnap.data().status !== 'approved') {
    await db.collection('users').doc(maalUid).update({ status: 'approved' });
  }
  const playerRef = db.collection('games').doc(gameId).collection('players').doc(maalUid);
  const playerSnap = await playerRef.get();
  if (!playerSnap.exists) {
    await playerRef.set({ uid: maalUid, joinedAt: FieldValue.serverTimestamp() });
  } else if (playerSnap.data()?.forladt === true) {
    // Samme som ligakoden: medlemskab uden deltagelse er en halv spiller.
    await playerRef.update({ forladt: FieldValue.delete(), forladtAt: FieldValue.delete(), joinedAt: FieldValue.serverTimestamp() });
  }
  await ligaRef.update({ memberUids: FieldValue.arrayUnion(maalUid) });
  return { aendret: true, medlem: true };
}

// ---------------------------------------------------------------------------
// LIGA-KOPIEN (PL-foråret): forgængerens ligaer følger med ind i spillet.
//
// To veje, ÉN kerne (ligaKopiPlan):
//   - knappen «🔁 Kopiér ligaerne» (kopierLigaerCore, admin, tør først) —
//     hvor admin VÆLGER ligaerne (fluebenene), bagfyldningen for alle, der
//     meldte sig til, før en liga blev valgt, og reparationen, hvis
//     triggeren fejlede. Kortet står både under 🧑‍🤝‍🧑 Liga-medlemmer og i
//     forårets række under 📅 Spil-tidsplan;
//   - triggeren ligaKopiVedTilmelding (ny spiller i spillet) — melder den nye
//     spiller ind i de VALGTE ligaers kopier, der findes, og opretter kopien
//     af en VALGT liga, når den nye spiller ER kildeligaens ejer.
//
// ADMIN VÆLGER, HVILKE LIGAER DER KOPIERES (ejeren 28/12: «Til kopiering vil
// jeg kunne vælge hvilke ligaer der skal kopieres»). Valget står i
// games/{g}/ligaKopiValg/{kildeLigaId} {valgt, af, aendretAt} — server-only
// som markøren (ingen regel matcher den). Tre tilstande:
//   - valgt         → maskineriet herunder, uændret;
//   - fravalgt      → «Aldrig kopieres»: hverken knappen eller triggeren
//                     opretter kopien eller melder nogen ind i den. En kopi,
//                     der allerede findes, slettes IKKE (kun ligaens ejer kan
//                     slette en liga) — automatikken standser, ligaen lever
//                     videre med sin kode;
//   - intet valg    → «Venter på dit valg»: intet kopieres, før admin vælger.
// UNDTAGELSEN, ÉT STED (ligaKopiPlan): findes der en markør, men intet
// valg-dokument, gælder ligaen som VALGT — kopien findes allerede (triggeren
// oprettede den før valget fandtes) og har medlemmer. Ingen bagfyldning.
// Valget står IKKE på markøren: markørens eksistens betyder «kopien er
// oprettet», og markøren er låsen (batch.create) — et valg dér ville kræve en
// ny lås.
//
// MEDLEMSKAB AFGØR, HVEM DER SER HVIS TIPS. Derfor kommer kun den med, der
// SELV har meldt sig til spillet (aktiv players-dokument), stod i kildeligaen
// og ikke er afvist. Ingen meldes ind i SPILLET af kopien; ingen mails sendes.
//
// MARKØREN ER NØGLEN OG LÅSEN. games/{g}/ligaKopier/{kildeLigaId} (server-only
// — ingen regel matcher den) skrives i SAMME batch som kopien, begge med
// create(). Findes markøren, oprettes kopien aldrig igen — heller ikke når
// ejeren har slettet den (status «slettet-af-ejer»).
//
// KOPIENS ID ER TILFÆLDIGT (leagues.doc()) og står i markøren (kopiId) — ALDRIG
// forudsigeligt. Security, bekræftet i emulatoren: en aktiv spiller må selv
// oprette en liga med et vilkårligt id, og Firestore beholder underkollektioner,
// når forælderen slettes. Med id'et kopi_{kildeLigaId} kunne et medlem oprette
// ligaen først, plante afgjorte liga-spørgsmål med egne svar, slette den — og
// kopien blev så oprettet oven på dem: liga-point uden loft. Et id, ingen
// kender, før kopien findes, kan ingen plante under.
//
// MARKØREN HUSKER, HVEM DER HAR FORLADT KOPIEN (udmeldte), og planen trækker
// dem fra. Den, der har forladt kopien («Forlad liga»), er fjernet (admins
// «Fjern»/ejeren), eller har forladt spillet (forladSpil rydder hendes
// ligaer), meldes ALDRIG ind igen af knappen eller triggeren — det ville være
// indmelding mod hendes vilje, og knappen er alarmens anviste remedie (QC +
// Security). Vejen tilbage er ligakoden eller admins «Meld ind».
//
// HUSKET VED AFGANG, ÉT STED: huskKopiAfgangCore, kaldt af syncPlayerLeagues
// (index.js) for hver ændring af en ligas memberUids. Første udgave huskede i
// stedet, hvem KOPIEN havde meldt ind — og så kunne den, der var kommet ind
// med ligakoden eller «Meld ind», forlade kopien og blive meldt ind igen af
// næste tryk (QC + TM, reproduceret). Kun afgangen ser ALLE veje ud af en liga
// (klientens arrayRemove, Fjern, forladSpil, kontosletning, ejerens sletning)
// — og en afgang er præcis det, reglen handler om. Knap og trigger skriver
// derfor INTET i udmeldte: et andet skrivepunkt om samme regel ville være en
// vagt, der kan fjernes med suiten grøn.
// ---------------------------------------------------------------------------

/** Statusser i planen — samme ord som fladen viser (GameLeagueMembersTab). */
const KOPI_STATUS = ['opret', 'tilfoej', 'venter-paa-ejer', 'slettet-af-ejer', 'uaendret', 'ikke-valgt', 'fravalgt'];

/**
 * REN PLAN — ingen læsning, ingen skrivning. Alle beslutninger om liga-kopien
 * står her, så de kan mutationstestes.
 *
 * For hver kildeliga:
 *   medlemmer = kildens memberUids ∩ aktive spillere i spillet ∖ afviste
 *   valgt     = valg-dokumentet; uden et: markør ⇒ valgt, ellers intet valg
 *   - markør, ingen kopi → «slettet-af-ejer» (genskabes ALDRIG — har forrang
 *                          for valget: der er intet at vælge)
 *   - intet valg         → «ikke-valgt» (venter på admins valg)
 *   - fravalgt           → «fravalgt» (aldrig kopieres; en kopi, der findes,
 *                          slettes ikke, men ingen meldes ind i den)
 *   - valgt:
 *     - markør + kopi  → «tilfoej» (de manglende, som ALDRIG har forladt kopien
 *                        — markørens udmeldte) / «uaendret»
 *     - ingen markør:
 *         ejeren aktiv (og ikke afvist) → «opret» med ejeren først
 *         ellers                        → «venter-paa-ejer»
 *
 * STANDARDEN ER ALDRIG «ALT VALGT». Uden valg-kort er alt uden markør
 * «ikke-valgt» — en glemt parameter kopierer intet.
 *
 * EJEREN SKAL VÆRE AKTIV. En liga, hvis ejer ikke selv har valgt spillet, ville
 * stå med en ejer uden players-dokument — applyMembershipDelta springer ham
 * over, og han ville være usynlig i sin egen liga for altid (arkitekt B1).
 *
 * kunUid (triggeren): kun kildeligaer, uid stod i; «tilfoej» kun af uid selv;
 * «opret» kun når uid ER ejeren. Alt andet udelades — knappens tør-kørsel er
 * stedet, hvor resten ses. «ikke-valgt» og «fravalgt» falder fra her af sig
 * selv: triggeren handler kun på valgte ligaer og melder ingen alarm (et
 * fravalg er en beslutning, ikke en fejl).
 *
 * Hver post bærer også valgt (true/false/null), medIForaaret (kildens
 * medlemmer, der er aktive og ikke afviste — et TAL), og om en kopi findes
 * (kopiFindes, kopiMedlemmer) — så fladen kan vise, hvad et fravalg rammer.
 *
 * @param {{kildeLigaer:Array<{id:string,data:object}>,
 *   markoerer:Map<string,{kopiId:string|null, udmeldte:Set<string>}>,
 *   kopier:Map<string,object>, aktive:Set<string>, afviste:Set<string>,
 *   valg?:Map<string,boolean>, kunUid?:string|null}} g
 * @returns {Array<{kildeId:string, kopiId:string|null, navn:string, ejerUid:string|null,
 *   status:string, medlemmer:string[], tilfoej:string[], valgt:boolean|null,
 *   medIForaaret:number, kopiFindes:boolean, kopiMedlemmer:number}>}
 */
/**
 * VALGET — afgørelsen står HER og kun her (planen og knappens «hvad ændres»
 * bruger den begge). Kun et boolean i valg-kortet er et valg; uden et gælder
 * en liga med markør som valgt (kopien findes allerede — oprettet før valget
 * fandtes), alt andet som «intet valg» — ALDRIG som valgt.
 * @returns {boolean|null}
 */
function effektivtValg(valg, markoerer, id) {
  if (valg.has(id)) return valg.get(id);
  return markoerer.has(id) ? true : null;
}

function ligaKopiPlan({ kildeLigaer, markoerer, kopier, aktive, afviste, valg = new Map(), kunUid = null }) {
  const med = (u) => aktive.has(u) && !afviste.has(u);
  const ud = [];
  for (const { id, data } of kildeLigaer || []) {
    const kilde = memberUidsOf(data);
    if (kunUid && !kilde.includes(kunUid)) continue;
    const ejerUid = typeof data?.ownerUid === 'string' && data.ownerUid ? data.ownerUid : null;
    // TYPE-VAGT (som hentLigaMedlemmer): ejer-grenen i reglerne type-tjekker
    // ikke name ved opdatering, og et objekt må ikke vælte hele kopien.
    const navn = (typeof data?.name === 'string' ? data.name : '').slice(0, 80);
    const m = markoerer.get(id);
    const v = effektivtValg(valg, markoerer, id);
    const kopi = m?.kopiId ? kopier.get(m.kopiId) : undefined;
    // En kopi med en ANDEN ejer end kildens er ikke vores: ejeren har slettet
    // kopien, og en anden har oprettet en liga under samme id (reglerne
    // tillader et vilkårligt liga-id). Ingen meldes ind dér (Security på
    // 8b3e70c) — samme vagt som kapløbsgrenen i udfoerLigaKopiPlan.
    const kopiFindes = !!m && !!kopi && kopi.ownerUid === ejerUid;
    const post = {
      kildeId: id, kopiId: m?.kopiId || null, navn, ejerUid, status: 'uaendret', medlemmer: [], tilfoej: [],
      valgt: v, medIForaaret: kilde.filter(med).length,
      kopiFindes, kopiMedlemmer: kopiFindes ? memberUidsOf(kopi).length : 0,
    };

    if (m && !kopiFindes) {
      post.status = 'slettet-af-ejer';
    } else if (v === null) {
      post.status = 'ikke-valgt';
    } else if (v !== true) {
      post.status = 'fravalgt';
    } else if (m) {
      const har = new Set(memberUidsOf(kopi));
      post.tilfoej = kilde.filter((u) => med(u) && !har.has(u) && !m.udmeldte.has(u));
      post.status = post.tilfoej.length ? 'tilfoej' : 'uaendret';
    } else if (ejerUid && med(ejerUid)) {
      post.status = 'opret';
      post.medlemmer = [ejerUid, ...kilde.filter((u) => u !== ejerUid && med(u))];
    } else {
      post.status = 'venter-paa-ejer';
    }

    if (kunUid) {
      if (post.status === 'tilfoej') {
        post.tilfoej = post.tilfoej.filter((u) => u === kunUid);
        if (!post.tilfoej.length) continue;
      } else if (!(post.status === 'opret' && ejerUid === kunUid)) {
        continue;
      }
    }
    ud.push(post);
  }
  return ud;
}

/** Markørens felter i planens form — et ugyldigt felt er fravær, ikke en fejl. */
function markoerFra(d) {
  return {
    kopiId: typeof d?.kopiId === 'string' && d.kopiId ? d.kopiId : null,
    udmeldte: new Set(Array.isArray(d?.udmeldte) ? d.udmeldte.filter((u) => typeof u === 'string') : []),
  };
}

/** Valg-dokumentets valgt — kun et boolean er et valg; alt andet er fravær. */
function valgFra(d) {
  return typeof d?.valgt === 'boolean' ? d.valgt : null;
}

/**
 * Læs grundlaget for planen: kildeligaerne, markørerne, valgene, kopierne
 * (via markørens kopiId) og — for hver uid i kildeligaerne — om hun er aktiv
 * i spillet og om hun er afvist. Med kunUid kun de kildeligaer, hun står i
 * (array-contains — enkeltfelt-indekset findes, intet nyt indeks). Markører
 * og valg læses i SAMME getAll — triggeren ser altid det gemte valg.
 */
async function hentLigaKopiGrundlag(db, { gameId, kildeId, kunUid = null }) {
  const spil = db.collection('games').doc(gameId);
  const kildeCol = db.collection('games').doc(kildeId).collection('leagues');
  const kildeSnap = kunUid
    ? await kildeCol.where('memberUids', 'array-contains', kunUid).get()
    : await kildeCol.get();
  // FORGÆNGERENS LIGA FOR ALLE KOPIERES ALDRIG — det nye spil har sin egen
  // (alleLigaVedTilmeldingCore). Filtreret HER, ét sted, så hverken planen,
  // valget (kildeIds → 'bad-valg') eller triggeren ser den. Uden filteret stod
  // den som «venter-paa-ejer» for evigt (ejerløs), og et flueben på den
  // ville være et løfte, maskineriet aldrig indfrier.
  const kildeLigaer = kildeSnap.docs
    .filter((d) => !erAlleLiga(d.id))
    .map((d) => ({ id: d.id, data: d.data() || {} }));
  const tom = { kildeLigaer, markoerer: new Map(), valg: new Map(), kopier: new Map(), aktive: new Set(), afviste: new Set() };
  if (!kildeLigaer.length) return tom;

  const uids = new Set();
  for (const l of kildeLigaer) {
    for (const u of memberUidsOf(l.data)) uids.add(u);
    if (typeof l.data.ownerUid === 'string' && l.data.ownerUid) uids.add(l.data.ownerUid);
  }
  const liste = [...uids];
  const refs = [
    ...kildeLigaer.map((l) => spil.collection('ligaKopier').doc(l.id)),
    ...kildeLigaer.map((l) => spil.collection('ligaKopiValg').doc(l.id)),
    ...liste.map((u) => spil.collection('players').doc(u)),
    ...liste.map((u) => db.collection('users').doc(u)),
  ];
  const docs = await db.getAll(...refs);
  const n = kildeLigaer.length;
  kildeLigaer.forEach((l, i) => {
    if (docs[i]?.exists) tom.markoerer.set(l.id, markoerFra(docs[i].data()));
    const v = docs[n + i]?.exists ? valgFra(docs[n + i].data()) : null;
    if (v !== null) tom.valg.set(l.id, v);
  });
  liste.forEach((u, i) => {
    const p = docs[2 * n + i];
    const b = docs[2 * n + liste.length + i];
    if (p?.exists && p.data()?.forladt !== true) tom.aktive.add(u);
    if (b?.exists && b.data()?.status === 'rejected') tom.afviste.add(u);
  });
  // Kopierne kendes kun gennem markøren (tilfældigt id).
  const kopiIds = [...tom.markoerer.values()].map((m) => m.kopiId).filter(Boolean);
  if (kopiIds.length) {
    const ks = await db.getAll(...kopiIds.map((k) => spil.collection('leagues').doc(k)));
    ks.forEach((k, i) => { if (k?.exists) tom.kopier.set(kopiIds[i], k.data() || {}); });
  }
  return tom;
}

/** Firestore's ALREADY_EXISTS (gRPC 6) — create() på et dokument, der findes. */
function erAlleredeFindes(err) {
  return err?.code === 6 || /ALREADY_EXISTS|already exists/i.test(String(err?.message || ''));
}

/**
 * UDFØR planen. Kaldes KUN efter dryRun-vagten (kopierLigaerCore) eller af
 * triggeren. Skriver ALDRIG leagueIds — det gør syncPlayerLeagues, når
 * memberUids ændres (to skrivepunkter om samme sandhed: den sidste vinder).
 *
 * «opret»: ÉN batch med create(markør {kopiId}) + create(kopi) under
 * et TILFÆLDIGT id. Kopien får KUN de hvidlistede felter {name, ownerUid,
 * memberUids, code, createdAt} — aldrig id, startRound (null = hele spillet:
 * subsetRanking, og puljen tæller), spørgsmål eller væg. Koden er kildens:
 * kopiens medlemmer er en delmængde af kildens, og en gammel kode i en
 * gruppechat virker så også her.
 * Fejler batchen med ALREADY_EXISTS, er det markøren — låsen: knap og trigger
 * kørte samtidig, og den anden nåede først. Så meldes de manglende (som ikke
 * har forladt den) ind i DENS kopi, men KUN hvis den findes og har kildens
 * ejer.
 * «tilfoej»: arrayUnion på kopiens memberUids. Markørens udmeldte skrives
 * ALDRIG her — kun ved afgang (huskKopiAfgangCore).
 *
 * Én ligas fejl stopper ikke de andre; fejlene samles og returneres.
 * @returns {Promise<{oprettet:number, meldtInd:number, fejl:Array<{kildeId:string, navn:string, besked:string}>}>}
 */
async function udfoerLigaKopiPlan(db, FieldValue, { gameId, kildeId, plan, kildeLigaer, af }) {
  const spil = db.collection('games').doc(gameId);
  const kodeFor = new Map((kildeLigaer || []).map((l) => [l.id, l.data?.code]));
  const ud = { oprettet: 0, meldtInd: 0, fejl: [] };
  const log = (kopiIdTekst, p, uids) => {
    for (const u of uids) {
      console.log(`Liga-kopi: medlem TILFOEJET spil=${gameId} liga=${kopiIdTekst} kilde=${kildeId}/${p.kildeId} maal=${u} af=${af}`);
    }
  };
  const meldInd = (kopiRef, uids) => kopiRef.update({ memberUids: FieldValue.arrayUnion(...uids) });
  for (const p of plan) {
    try {
      if (p.status === 'opret') {
        const markoerRef = spil.collection('ligaKopier').doc(p.kildeId);
        const kopiRef = spil.collection('leagues').doc(); // TILFÆLDIGT id — se afsnittets hoved
        const kode = kodeFor.get(p.kildeId);
        const batch = db.batch();
        batch.create(markoerRef, {
          kildeGameId: kildeId, kildeLeagueId: p.kildeId, kopiId: kopiRef.id,
          af, oprettetAt: FieldValue.serverTimestamp(),
        });
        batch.create(kopiRef, {
          name: p.navn,
          ownerUid: p.ejerUid,
          memberUids: p.medlemmer,
          code: typeof kode === 'string' ? kode : null,
          createdAt: FieldValue.serverTimestamp(),
        });
        try {
          await batch.commit();
          ud.oprettet += 1;
          ud.meldtInd += p.medlemmer.length - 1;
          log(kopiRef.id, p, p.medlemmer.filter((u) => u !== p.ejerUid));
        } catch (err) {
          if (!erAlleredeFindes(err)) throw err;
          const m = await markoerRef.get();
          const mk = markoerFra(m.exists ? m.data() : null);
          const andenRef = mk.kopiId ? spil.collection('leagues').doc(mk.kopiId) : null;
          const k = andenRef ? await andenRef.get() : null;
          if (!k?.exists || k.data()?.ownerUid !== p.ejerUid) {
            // Ikke en LEAGUE_ERR-kode: beskeden står i svarets fejlliste og i alarmen.
            const besked = 'kopien blev oprettet af en anden kørsel samtidig, men findes ikke længere med kildens ejer';
            throw new Error(besked);
          }
          const har = new Set(memberUidsOf(k.data()));
          const mangler = p.medlemmer.filter((u) => !har.has(u) && !mk.udmeldte.has(u));
          if (mangler.length) {
            await meldInd(andenRef, mangler);
            ud.meldtInd += mangler.length;
            log(mk.kopiId, p, mangler);
          }
        }
      } else if (p.status === 'tilfoej') {
        await meldInd(spil.collection('leagues').doc(p.kopiId), p.tilfoej);
        ud.meldtInd += p.tilfoej.length;
        log(p.kopiId, p, p.tilfoej);
      }
    } catch (err) {
      console.error(`Liga-kopi fejlede: spil=${gameId} kilde=${kildeId}/${p.kildeId}:`, err?.message || err);
      ud.fejl.push({ kildeId: p.kildeId, navn: p.navn, besked: String(err?.message || err).slice(0, 200) });
    }
  }
  return ud;
}

/** Spillets kilde — eller kast 'no-source'. Læses af spil-dokumentet. */
function kildeFor(game, gameId) {
  if (!harLigaKopi(game) || game.forgaenger === gameId) throw new Error('no-source');
  return game.forgaenger;
}

/** Højst så mange ligaer i ét valg — langt over et spils ligaer, langt under en batch (500). */
const VALG_MAX = 400;

/**
 * Fluebenene fra kaldet: undefined (intet valg sendt — det gemte gælder) eller
 * {kildeLigaId: boolean}. Alt andet — et array, null, et ikke-boolean, en tom
 * eller for lang nøgle, en nøgle med «/», for mange — er 'bad-valg'. Om
 * nøglerne er kildeligaer, afgør kopierLigaerCore (den kender dem).
 * @returns {Map<string, boolean>|null}
 */
function valgFraKald(raw) {
  if (raw === undefined) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('bad-valg');
  const par = Object.entries(raw);
  if (par.length > VALG_MAX) throw new Error('bad-valg');
  const ud = new Map();
  for (const [k, v] of par) {
    if (!k || k.length > 128 || k.includes('/') || typeof v !== 'boolean') throw new Error('bad-valg');
    ud.set(k, v);
  }
  return ud;
}

/**
 * GEM VALGET — kaldes KUN efter dryRun-vagten (kopierLigaerCore). Én batch
 * med set() pr. ÆNDRET liga; en gentaget kørsel uden ændringer skriver 0
 * gange. Hver ændring logges med hvem (af=uid), som «Meld ind».
 * @returns {Promise<number>} antal gemte valg
 */
async function gemLigaKopiValg(db, FieldValue, { gameId, kildeId, aendringer, af }) {
  if (!aendringer.length) return 0;
  const col = db.collection('games').doc(gameId).collection('ligaKopiValg');
  const batch = db.batch();
  for (const [id, valgt] of aendringer) {
    batch.set(col.doc(id), { valgt, af, aendretAt: FieldValue.serverTimestamp() });
  }
  await batch.commit();
  for (const [id, valgt] of aendringer) {
    console.log(`Liga-kopi: valg ${valgt ? 'TIL' : 'FRA'} spil=${gameId} kilde=${kildeId}/${id} af=${af}`);
  }
  return aendringer.length;
}

/**
 * Ligaer, som en kildeligas EJER allerede selv har oprettet i spillet (ikke
 * kopierne): vælger admin den gamle liga bagefter, får gruppen to (QC).
 * Kun navnene, pr. ejer. Rådgivende: et fejlet opslag må ikke vælte
 * tør-kørslen — så vises intet, og fejlen logges.
 * @returns {Promise<Map<string, string[]>>}
 */
async function hentEjerensLigaer(db, { gameId, ejere, kopiIds }) {
  const ud = new Map();
  const liste = [...new Set(ejere)].filter(Boolean);
  try {
    for (let i = 0; i < liste.length; i += 30) {
      const snap = await db.collection('games').doc(gameId).collection('leagues')
        .where('ownerUid', 'in', liste.slice(i, i + 30)).get();
      for (const d of snap.docs) {
        if (kopiIds.has(d.id)) continue;
        const data = d.data() || {};
        const navn = (typeof data.name === 'string' ? data.name : '').slice(0, 80);
        if (!ud.has(data.ownerUid)) ud.set(data.ownerUid, []);
        ud.get(data.ownerUid).push(navn || '(uden navn)');
      }
    }
  } catch (err) {
    console.error(`kopierLigaerCore(${gameId}): ejernes egne ligaer kunne ikke slås op:`, err?.message || err);
    return new Map();
  }
  return ud;
}

/** Åbne ligaKopi-alarmer for spillet (samme forespørgsel som loesDriftAlarmer). */
function taelLigaKopiAlarmer(db, gameId) {
  return taelAabneAlarmer(db, gameId, 'ligaKopi');
}

/**
 * KNAPPEN «🔁 Kopiér ligaerne» (callable kopierLigaerFraForgaenger).
 * Gate: tjekMedlemsstyringAdgang (owner/globalAdmin OG godkendt) — medlemskab
 * afgør, hvem der ser hvis tips; requireAdmin tjekker ikke status.
 *
 * SVARET INDEHOLDER ALDRIG `code` (som hentLigaMedlemmer): pr. liga kun navn,
 * ejer (uid + navn i kildespillet), status, antal og NAVNENE på dem, der
 * meldes ind — tør-kørslen er kontroltrinnet før skrivningen, og alarmen
 * lover, at den viser hvem. Svaret bærer `dryRun`, så fladen kan skelne en
 * tør fra en våd kørsel, og `aabneAlarmer`: står der ligaKopi-alarmer, men
 * intet mangler, skal fladen stadig kunne lukke dem (ellers står de for
 * evigt — QC).
 *
 * Planen regnes på SERVEREN ved hver kørsel — klientens tør-plan stoles der
 * ikke på. Anden kørsel efter en skriv har intet at gøre (0 skrivninger).
 *
 * VALGET (fluebenene): `valg` lægges OVER det gemte valg, før planen regnes —
 * så tør-kørslen viser, hvad valget gør, og den våde gemmer præcis det,
 * admin så. Svaret bærer `valgBrugt` (valget fra kaldet, eller null): fladen
 * viser kun flueben og skrive-knap, når den findes — en server, der ikke
 * kender valget, kan ikke tavst tabe adminens flueben (QC-kontraktvagt). De
 * ændrede valg gemmes under DEN ENE dryRun-vagt, før kopieringen.
 */
async function kopierLigaerCore(db, FieldValue, {
  uid, gameId, dryRun, valg, loes = loesDriftAlarmer, taelAlarmer = taelLigaKopiAlarmer, nowMs = Date.now(),
}) {
  if (!uid) throw new Error('unauthenticated');
  if (!gameId) throw new Error('bad-code');
  const valgKald = valgFraKald(valg);
  const brugerSnap = await db.collection('users').doc(uid).get();
  tjekMedlemsstyringAdgang(brugerSnap.exists ? brugerSnap.data() : null);

  const gameSnap = await db.collection('games').doc(gameId).get();
  if (!gameSnap.exists) throw new Error('no-game');
  const kildeId = kildeFor(gameSnap.data(), gameId);
  const kildeSnap = await db.collection('games').doc(kildeId).get();
  if (!kildeSnap.exists) throw new Error('no-source');
  const kildeData = kildeSnap.data() || {};

  const grundlag = await hentLigaKopiGrundlag(db, { gameId, kildeId });
  const kildeIds = new Set(grundlag.kildeLigaer.map((l) => l.id));
  if (valgKald && [...valgKald.keys()].some((k) => !kildeIds.has(k))) throw new Error('bad-valg');
  const plan = ligaKopiPlan({ ...grundlag, valg: new Map([...grundlag.valg, ...(valgKald || [])]) });
  // Det, der gemmes: valg fra kaldet, der afviger fra det EFFEKTIVE valg i
  // dag (effektivtValg). En kopi fra før valget fandtes (markør, intet
  // dokument) ER valgt — et «til» for den er ingen ændring og skrives ikke;
  // ellers sagde knappen «Dit valg ændres» for ligaer, admin aldrig rørte
  // (QC på be88708). En slettet kopi har intet at vælge.
  const aendringer = valgKald
    ? plan.filter((p) => p.status !== 'slettet-af-ejer' && valgKald.has(p.kildeId)
      && effektivtValg(grundlag.valg, grundlag.markoerer, p.kildeId) !== valgKald.get(p.kildeId))
      .map((p) => [p.kildeId, valgKald.get(p.kildeId)])
    : [];
  // Dublet-advarslen giver kun mening, hvor admin kan vælge: ikke når kopien
  // findes, og ikke når ejeren har slettet den (fluebenet er låst — QC).
  const advarDublet = (p) => !p.kopiFindes && p.status !== 'slettet-af-ejer';
  const kopiIds = new Set([...grundlag.markoerer.values()].map((m) => m.kopiId).filter(Boolean));
  const ejerensLigaer = await hentEjerensLigaer(db, {
    gameId, kopiIds, ejere: plan.filter(advarDublet).map((p) => p.ejerUid),
  });
  // De, der meldes ind (ejeren tæller ikke — han ejer kopien).
  const nyeFor = (p) => (p.status === 'opret' ? p.medlemmer.slice(1) : p.tilfoej);
  const visning = await hentSpilVisning(db, kildeId, [
    ...plan.map((p) => p.ejerUid).filter(Boolean),
    ...plan.flatMap(nyeFor),
  ]);
  const navnPaa = (u) => String(visning.get(u)?.navn || 'Spiller').slice(0, 60);
  const ligaer = plan.map((p) => ({
    kildeId: p.kildeId,
    navn: p.navn,
    ejer: { uid: p.ejerUid, navn: navnPaa(p.ejerUid) },
    status: p.status,
    meldesInd: nyeFor(p).length,
    nye: nyeFor(p).map(navnPaa).sort((a, b) => a.localeCompare(b, 'da')),
    valgt: p.valgt,
    medIForaaret: p.medIForaaret,
    kopiFindes: p.kopiFindes,
    kopiMedlemmer: p.kopiMedlemmer,
    ejerensLigaer: !advarDublet(p) ? [] : (ejerensLigaer.get(p.ejerUid) || []).slice().sort((a, b) => a.localeCompare(b, 'da')),
  })).sort((a, b) => a.navn.localeCompare(b.navn, 'da'));
  let aabneAlarmer = null;
  try {
    aabneAlarmer = await taelAlarmer(db, gameId);
  } catch (err) {
    console.error(`kopierLigaerCore(${gameId}): ligaKopi-alarmerne kunne ikke tælles:`, err?.message || err);
  }
  const svar = {
    dryRun,
    kilde: { id: kildeId, navn: (typeof kildeData.name === 'string' ? kildeData.name : kildeId).slice(0, 80) },
    ligaer,
    opretter: plan.filter((p) => p.status === 'opret').length,
    melderInd: ligaer.reduce((s, l) => s + l.meldesInd, 0),
    aabneAlarmer,
    valgBrugt: valgKald ? Object.fromEntries(valgKald) : null,
    venterPaaValg: plan.filter((p) => p.status === 'ikke-valgt').length,
    valgAendres: aendringer.length,
  };

  // DEN ENE VAGT. Alt under denne linje skriver.
  if (dryRun) return svar;

  // Valget først: en kopi oprettes aldrig af et valg, der ikke er gemt.
  const valgGemt = await gemLigaKopiValg(db, FieldValue, { gameId, kildeId, aendringer, af: uid });
  const skrevet = await udfoerLigaKopiPlan(db, FieldValue, {
    gameId, kildeId, plan, kildeLigaer: grundlag.kildeLigaer, af: uid,
  });
  // En våd kørsel uden fejl har fyldt hullerne, triggeren efterlod — eller der
  // var intet at fylde: så er dens alarmer for spillet løst. En fejlet liga
  // lader dem stå (alarmen er det eneste spor efter en tabt tilmelding).
  // Alarmen må ikke vælte svaret.
  let lukkedeAlarmer = 0;
  if (!skrevet.fejl.length) {
    try {
      const r = await loes(db, FieldValue, { type: 'ligaKopi', gameId, aktuelleKampIds: [], nowMs });
      lukkedeAlarmer = Number(r?.lukket) || 0;
    } catch (err) {
      console.error(`kopierLigaerCore(${gameId}): ligaKopi-alarmerne kunne ikke lukkes:`, err?.message || err);
    }
  }
  return { ...svar, skrevet, lukkedeAlarmer, valgGemt };
}

/**
 * TRIGGEREN (onDocumentCreated på games/{gameId}/players/{uid}): en ny
 * spiller kommer med i sine gamle ligaers kopier.
 *
 * KUN CREATE. Players-dokumentet omskrives ved hver afregning, og en
 * tilbagevenden fra «forladt» er en UPDATE — den meldes bevidst IKKE ind:
 * hun har aktivt forladt spillet, og knappen eller ligakoden er vejen tilbage.
 *
 * Gaten er harLigaKopi (spil-dokumentet). En afvist bruger kommer aldrig med —
 * det afgør planen (afviste), ÉT sted. Det samme gør «udmeldte»: sletter en
 * spiller sit players-dokument og opretter det igen, meldes hun ikke ind i en
 * kopi, hun har forladt. Og VALGET: en liga, admin ikke har valgt eller har
 * fravalgt, kopieres ikke, og ingen meldes ind i dens kopi — uden alarm, for
 * et fravalg er en beslutning, ikke en fejl (planen udelader dem).
 *
 * KAN IKKE FEJLE TAVST: en fejl melder alarmen `ligaKopi` (🩺 Drift og
 * alarm-mailen) med spillerens navn og næste skridt: knappen, hvis
 * tør-kørsel viser præcis, hvem der mangler — og hvis våde kørsel lukker
 * alarmen.
 * @returns {Promise<object>}
 */
async function ligaKopiVedTilmeldingCore(db, FieldValue, {
  gameId, uid, meld = meldAlarm, nowMs = Date.now(),
}) {
  const gameSnap = await db.collection('games').doc(gameId).get();
  const game = gameSnap.exists ? gameSnap.data() : null;
  if (!harLigaKopi(game) || game.forgaenger === gameId) return { sprunget: 'ingen-ligakopi' };
  const kildeId = game.forgaenger;
  try {
    const grundlag = await hentLigaKopiGrundlag(db, { gameId, kildeId, kunUid: uid });
    const plan = ligaKopiPlan({ ...grundlag, kunUid: uid });
    if (!plan.length) return { oprettet: 0, meldtInd: 0, fejl: [] };
    const res = await udfoerLigaKopiPlan(db, FieldValue, {
      gameId, kildeId, plan, kildeLigaer: grundlag.kildeLigaer, af: `tilmelding:${uid}`,
    });
    if (res.fejl.length) throw new Error(res.fejl.map((f) => `«${f.navn}»: ${f.besked}`).join('; '));
    return res;
  } catch (err) {
    const besked = String(err?.message || err).slice(0, 300);
    console.error(`ligaKopiVedTilmelding(${gameId}/${uid}):`, besked);
    // HVEM — så alarmen kan holdes op mod tør-kørslens navne. Et navn, der
    // ikke kan slås op, må ikke koste alarmen.
    let hvem = 'En ny spiller';
    try {
      const navn = (await hentSpilVisning(db, gameId, [uid], { fallback: '' })).get(uid)?.navn;
      if (typeof navn === 'string' && navn) hvem = `«${navn.slice(0, 60)}»`;
    } catch (e1) {
      console.error(`ligaKopiVedTilmelding(${gameId}/${uid}): navnet kunne ikke slås op:`, e1?.message || e1);
    }
    try {
      await meld(db, FieldValue, {
        type: 'ligaKopi', gameId, kampId: uid, nowMs,
        besked: `${hvem} meldte sig til «${typeof game.name === 'string' ? game.name.slice(0, 60) : gameId}», men kom ikke med i sine ligaer fra det forrige spil: ${besked}. `
          + 'Vælg spillet under Admin → 🧑‍🤝‍🧑 Liga-medlemmer og tryk «🔁 Kopiér ligaerne — vis hvad der sker». '
          + 'Tør-kørslen viser, hvem der mangler i hvilke ligaer; den våde kørsel melder dem ind og lukker alarmen — '
          + 'også når intet mangler længere.',
      });
    } catch (e2) {
      console.error(`ligaKopiVedTilmelding(${gameId}/${uid}): alarmen kunne ikke skrives:`, e2?.message || e2);
    }
    return { fejl: [besked] };
  }
}

/**
 * AFGANGEN HUSKES (syncPlayerLeagues, index.js — onDocumentWritten på
 * games/{gameId}/leagues/{leagueId}): forsvinder nogen fra en KOPIS memberUids,
 * lægges de i markørens udmeldte, og hverken knappen eller triggeren melder
 * dem ind igen (ligaKopiPlan). Det gælder UANSET hvordan de kom ind — kopien
 * selv, ligakoden eller admins «Meld ind» — og hvordan de gik: «Forlad liga»
 * (klientens arrayRemove), admins «Fjern», forladSpil og kontosletning
 * (rydOpEfterSpiller), eller at ejeren sletter kopien. Se afsnittets hoved.
 *
 * Kun AFGANGEN huskes — ikke tilgangen. Reglen handler om den, der er gået;
 * en tilgang er allerede dækket af, at planen aldrig melder et medlem ind, og
 * at huske den også ville give reglen to vagter (CLAUDE.md).
 *
 * En liga, der ikke er en kopi, har ingen markør — så skrives intet. Opslaget
 * er én enkeltfelt-lighed (kopiId ==), som Firestore indekserer automatisk.
 * Uden afgang læses intet: triggeren kører ved HVER liga-skrivning.
 *
 * FEJL GIVER INGEN DRIFT-ALARM — kun Cloud Logging: en fejl logges med
 * spillet, ligaen og hvem der IKKE blev husket («Liga-kopi: afgang IKKE
 * husket»), og kastes videre, så funktionskaldet står som fejlet. De kan
 * meldes ind igen af næste tryk, men tør-kørslen viser dem ved navn først
 * (docs/drift.md, trin 7). Bevidst valgt: samme synlighed som leagueIds-synken.
 * @returns {Promise<{husket:number, kildeId?:string}>}
 */
async function huskKopiAfgangCore(db, FieldValue, { gameId, leagueId, removed }) {
  const uids = (Array.isArray(removed) ? removed : []).filter((u) => typeof u === 'string' && u);
  if (!gameId || !leagueId || !uids.length) return { husket: 0 };
  try {
    const snap = await db.collection('games').doc(gameId).collection('ligaKopier')
      .where('kopiId', '==', leagueId).limit(1).get();
    if (snap.empty) return { husket: 0 };
    const markoer = snap.docs[0];
    await markoer.ref.update({ udmeldte: FieldValue.arrayUnion(...uids) });
    for (const u of uids) {
      console.log(`Liga-kopi: afgang HUSKET spil=${gameId} liga=${leagueId} markoer=${markoer.id} uid=${u}`);
    }
    return { husket: uids.length, kildeId: markoer.id };
  } catch (err) {
    console.error(`Liga-kopi: afgang IKKE husket spil=${gameId} liga=${leagueId} uids=${uids.join(',')} — `
      + '«🔁 Kopiér ligaerne» kan melde dem ind igen (tør-kørslen viser dem ved navn):', err?.message || err);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// LIGAEN FOR ALLE: hvert spil har én liga, alle nye deltagere meldes ind i
// automatisk (ejeren 2/1 2027). Evnen og identiteten bor i alleLiga.js.
//
// DOKUMENTET: games/{g}/leagues/alle = {name, ownerUid: null, code: null,
// memberUids, createdAt}. Ingen startRound (hele spillet tæller, og puljen
// med). ownerUid og code skrives ALTID eksplicit som null — et manglende felt
// får forlad-grenen i reglerne til at fejle med en evalueringsfejl, så ingen
// kan forlade ligaen (Security, emulator-bekræftet).
//
// To veje, ÉN plan (alleLigaPlan):
//   - triggeren alleLigaVedTilmelding (ny spiller i spillet) — opretter
//     ligaen dovent ved første tilmelding og melder den nye ind;
//   - knappen «👥 Meld alle ind i «Alle i spillet»» (meldAlleIndCore, admin,
//     tør først) — bagfyldningen for dem, der var tilmeldt før ligaen fandtes,
//     og reparationen, hvis triggeren fejlede.
// Ingen trigger på games/{g}: et spil uden spillere har ikke brug for ligaen.
//
// LÅSEN ER create() PÅ DET FASTE ID. Fejler den med ALREADY_EXISTS, nåede en
// samtidig tilmelding (eller knappen) først: dokumentet læses igen, og er det
// vores (ownerUid === null OG code === null, strengt), meldes de manglende ind
// med arrayUnion. Er det ikke vores — et dokument under id'et fra før
// reglerne lukkede for det — er status «konflikt»: intet skrives, og alarmen
// melder det.
//
// AFGANGEN HUSKES (huskAlleLigaAfgangCore, kaldt af syncPlayerLeagues): den,
// der har forladt ligaen ad en hvilken som helst vej — «Forlad», admins «Meld
// ud», forladSpil, kontosletning — står i games/{g}/alleLigaAfgang/udmeldte
// (server-only; ingen regel matcher den) og meldes ALDRIG ind igen af
// triggeren eller knappen. Samme lektie som liga-kopien: kun afgangen ser alle
// veje ud. Vejen tilbage er spillerens egen knap «Meld mig ind igen» (én
// regelgren, firestore.rules) eller admins «Meld ind» — begge melder ind
// uden at røre listen, som kun spærrer for de AUTOMATISKE indmeldinger.
//
// TILBAGEVENDEN TIL SPILLET (D1) er en UPDATE på players (joinGame sletter
// forladt), så create-triggeren fyrer ikke — og forladSpil har meldt hende ud
// af ligaen og dermed skrevet hende i udmeldte. Hun melder sig selv ind igen
// med knappen (Forladt-kortet og tom-tilstandene siger det).
//
// KAN IKKE FEJLE TAVST: triggerens fejl melder alarmen `alleLiga` (🩺 Drift
// og alarm-mailen) med spillerens navn og næste skridt; knappens tør-kørsel
// viser, hvem der mangler (og `spejlMangler`: medlemmer, hvis players-dokument
// endnu ikke bærer 'alle' i leagueIds — så synken ikke kan halte tavst);
// dens våde kørsel uden fejl lukker alarmerne — også når intet manglede.
// ---------------------------------------------------------------------------

/** Statusser i planen. */
const ALLE_STATUS = ['opret', 'tilfoej', 'uaendret', 'konflikt'];

/**
 * Så mange uid'er pr. arrayUnion. Hver skrivning udløser syncPlayerLeagues,
 * der skriver SEKVENTIELT pr. spiller — inklusive alle spillerens tips
 * (playerLeagues.applyMembershipDelta). Små bidder holder hver synk-kørsel
 * kort; et skøn, ikke en måling (Release Manager følger kørselstiden).
 */
const ALLE_BID = 10;
// Konflikten er en INTERN fejl: den fanges altid (fejl-listen i
// udfoerAlleLigaPlan, alarmen i alleLigaVedTilmeldingCore) og når aldrig
// LEAGUE_ERR-oversættelsen i en callable — meldAlleIndCore svarer
// `konflikt: true` i stedet for at kaste. Derfor en dansk tekst, ikke en kode.
const ALLE_KONFLIKT = 'et andet dokument står under ligaens id (games/…/leagues/alle)';

/** Er et liga-dokument under id'et `alle` VORES? Strengt null — ikke falsy. */
function erVoresAlleLiga(data) {
  return !!data && data.ownerUid === null && data.code === null;
}

/**
 * REN PLAN — ingen læsning, ingen skrivning. Alle beslutninger om, hvem der
 * meldes ind i ligaen for alle, står her, så de kan mutationstestes.
 *
 *   nye = kandidater ∩ aktive ∖ afviste ∖ udmeldte ∖ nuværende medlemmer
 *   kandidater = [kunUid] (triggeren) — ellers alle aktive (knappen)
 *
 *   - ligaen findes, men er ikke vores → «konflikt» (nye tom: ingen meldes ind)
 *   - ligaen findes ikke, og der er nye → «opret»
 *   - ligaen findes, og der er nye      → «tilfoej»
 *   - ellers                             → «uaendret» (en tom liga oprettes aldrig)
 *
 * sprunget: dem, der IKKE meldes ind, og hvorfor — forlodLigaen (uid'er i
 * udmeldte, aktive, ikke medlem) og afviste (antal). Forladte spillere tælles
 * ikke: de er ikke med i spillet.
 *
 * @param {{liga:object|null, aktive:Set<string>, afviste:Set<string>,
 *   udmeldte:Set<string>, kunUid?:string|null}} g
 * @returns {{status:string, nye:string[], medlemmer:string[], forlodLigaen:string[], afviste:number}}
 */
function alleLigaPlan({ liga, aktive, afviste, udmeldte, kunUid = null }) {
  const medlemmer = liga ? memberUidsOf(liga) : [];
  const har = new Set(medlemmer);
  const kandidater = kunUid ? [kunUid] : [...aktive];
  const ude = kandidater.filter((u) => aktive.has(u) && !har.has(u));
  const forlodLigaen = ude.filter((u) => udmeldte.has(u) && !afviste.has(u));
  const antalAfviste = ude.filter((u) => afviste.has(u)).length;
  const nye = ude.filter((u) => !afviste.has(u) && !udmeldte.has(u));
  let status;
  if (liga && !erVoresAlleLiga(liga)) status = 'konflikt';
  else if (!nye.length) status = 'uaendret';
  else status = liga ? 'tilfoej' : 'opret';
  return {
    status, nye: status === 'konflikt' ? [] : nye, medlemmer, forlodLigaen, afviste: antalAfviste,
  };
}

/** Afgangs-dokumentets udmeldte i planens form — et ugyldigt felt er fravær. */
function udmeldteFra(d) {
  return new Set(Array.isArray(d?.udmeldte) ? d.udmeldte.filter((u) => typeof u === 'string') : []);
}

/** Referencerne, begge veje deler. */
function alleLigaRefs(db, gameId) {
  const spil = db.collection('games').doc(gameId);
  return {
    spil,
    liga: spil.collection('leagues').doc(ALLE_LIGA_ID),
    afgang: spil.collection('alleLigaAfgang').doc('udmeldte'),
  };
}

/**
 * Læs grundlaget: ligaen, afgangen og spillerne (aktive, afviste og — for
 * knappen — hver aktiv spillers leagueIds, til spejlMangler). Med kunUid kun
 * den ene spiller: fire dokumenter i ét getAll.
 *
 * FORLADT OG UDMELDT HER ER IKKE VAGTEN (Test Manager på 45c21f0, S2/S6):
 * grundlaget afgør kun, hvad planen VISER (tør-kørslens navne, «springes
 * over») og om triggeren overhovedet kalder udfør. Vagten, der holder
 * skrivningen, er gentjekBid — læst igen lige før hver bid, ét sted. Fjernes
 * filtrene her, melder gentjekket stadig ingen forladt eller udmeldt ind;
 * derfor kan en mutation af dem overleve, og det er meningen.
 */
async function hentAlleLigaGrundlag(db, { gameId, kunUid = null }) {
  const r = alleLigaRefs(db, gameId);
  const ud = {
    liga: null, aktive: new Set(), afviste: new Set(), udmeldte: new Set(), leagueIds: new Map(),
  };
  if (kunUid) {
    const [liga, afgang, p, b] = await db.getAll(
      r.liga, r.afgang, r.spil.collection('players').doc(kunUid), db.collection('users').doc(kunUid),
    );
    ud.liga = liga?.exists ? (liga.data() || {}) : null;
    ud.udmeldte = udmeldteFra(afgang?.exists ? afgang.data() : null);
    if (p?.exists && p.data()?.forladt !== true) ud.aktive.add(kunUid);
    if (b?.exists && b.data()?.status === 'rejected') ud.afviste.add(kunUid);
    return ud;
  }
  const [[liga, afgang], spillere] = await Promise.all([
    db.getAll(r.liga, r.afgang),
    r.spil.collection('players').get(),
  ]);
  ud.liga = liga?.exists ? (liga.data() || {}) : null;
  ud.udmeldte = udmeldteFra(afgang?.exists ? afgang.data() : null);
  const aktive = aktiveSpillere(spillere.docs);
  for (const d of aktive) {
    ud.aktive.add(d.id);
    const li = d.data()?.leagueIds;
    ud.leagueIds.set(d.id, Array.isArray(li) ? li : []);
  }
  const liste = [...ud.aktive];
  for (let i = 0; i < liste.length; i += 300) {
    const bid = liste.slice(i, i + 300);
    const docs = await db.getAll(...bid.map((u) => db.collection('users').doc(u)));
    docs.forEach((b, j) => { if (b?.exists && b.data()?.status === 'rejected') ud.afviste.add(bid[j]); });
  }
  return ud;
}

/**
 * GENTJEK FØR HVER BID (Security): en bagfyldning kan tage minutter, og en
 * spiller kan forlade spillet eller ligaen imens. Umiddelbart før hver
 * skrivning læses afgangen og bidens players-dokumenter igen; den, der nu er
 * forladt, mangler eller står i udmeldte, falder fra. Kun her — én vagt.
 * @returns {Promise<{beholdt:string[], sprunget:number}>}
 */
async function gentjekBid(db, r, uids) {
  const docs = await db.getAll(r.afgang, ...uids.map((u) => r.spil.collection('players').doc(u)));
  const udmeldte = udmeldteFra(docs[0]?.exists ? docs[0].data() : null);
  const beholdt = uids.filter((u, i) => {
    const p = docs[i + 1];
    return p?.exists && p.data()?.forladt !== true && !udmeldte.has(u);
  });
  return { beholdt, sprunget: uids.length - beholdt.length };
}

/**
 * UDFØR planen. Kaldes KUN efter dryRun-vagten (meldAlleIndCore) eller af
 * triggeren. Skriver ALDRIG leagueIds (syncPlayerLeagues gør det) og ALDRIG
 * udmeldte (kun afgangen, huskAlleLigaAfgangCore).
 *
 * «opret»: create() på det faste id med første bid som medlemmer — felterne
 * er hvidlistede {name, ownerUid: null, code: null, memberUids, createdAt}.
 * ALREADY_EXISTS ⇒ læs igen: vores ⇒ meld de manglende ind; ellers fejl.
 * Resten (og «tilfoej») i bidder à ALLE_BID med arrayUnion.
 * @returns {Promise<{oprettet:boolean, meldtInd:number, sprunget:number, fejl:string[]}>}
 */
async function udfoerAlleLigaPlan(db, FieldValue, { gameId, plan, af, bid = ALLE_BID }) {
  const r = alleLigaRefs(db, gameId);
  const ud = {
    oprettet: false, meldtInd: 0, sprunget: 0, fejl: [],
  };
  if (plan.status !== 'opret' && plan.status !== 'tilfoej') return ud;
  const log = (uids) => {
    for (const u of uids) console.log(`Liga for alle: medlem TILFOEJET spil=${gameId} maal=${u} af=${af}`);
  };
  let skalOprettes = plan.status === 'opret';
  for (let i = 0; i < plan.nye.length; i += bid) {
    try {
      const { beholdt, sprunget } = await gentjekBid(db, r, plan.nye.slice(i, i + bid));
      ud.sprunget += sprunget;
      if (!beholdt.length) continue;
      if (skalOprettes) {
        skalOprettes = false;
        try {
          await r.liga.create({
            name: ALLE_LIGA_NAVN,
            ownerUid: null,
            code: null,
            memberUids: beholdt,
            createdAt: FieldValue.serverTimestamp(),
          });
          ud.oprettet = true;
          ud.meldtInd += beholdt.length;
          log(beholdt);
          continue;
        } catch (err) {
          if (!erAlleredeFindes(err)) throw err;
          // Kapløbet: en samtidig tilmelding nåede først. Faldt igennem til
          // arrayUnion herunder — men kun, hvis dokumentet er vores.
        }
      }
      const snap = await r.liga.get();
      if (!snap.exists || !erVoresAlleLiga(snap.data())) {
        throw new Error(`${ALLE_KONFLIKT} — ingen er meldt ind`);
      }
      const har = new Set(memberUidsOf(snap.data()));
      const mangler = beholdt.filter((u) => !har.has(u));
      if (!mangler.length) continue;
      await r.liga.update({ memberUids: FieldValue.arrayUnion(...mangler) });
      ud.meldtInd += mangler.length;
      log(mangler);
    } catch (err) {
      console.error(`Liga for alle fejlede: spil=${gameId}:`, err?.message || err);
      ud.fejl.push(String(err?.message || err).slice(0, 200));
      // En fejl i én bid stopper ikke de næste — men «opret» er ikke sket, så
      // næste bid prøver oprettelsen igen (create er låsen).
      if (!ud.oprettet && plan.status === 'opret') skalOprettes = true;
    }
  }
  return ud;
}

/** Åbne alarmer af én type for spillet (samme forespørgsel som loesDriftAlarmer). */
async function taelAabneAlarmer(db, gameId, type) {
  const snap = await db.collection('driftAlarmer')
    .where('gameId', '==', gameId)
    .where('type', '==', type)
    .where('loestAt', '==', null)
    .get();
  return snap.docs.length;
}

/** Åbne alleLiga-alarmer for spillet. */
function taelAlleLigaAlarmer(db, gameId) {
  return taelAabneAlarmer(db, gameId, 'alleLiga');
}

/**
 * KNAPPEN «👥 Meld alle ind i «Alle i spillet»» (callable meldAlleIndIAlleLiga)
 * under Admin → 🧑‍🤝‍🧑 Liga-medlemmer. Gate: tjekMedlemsstyringAdgang
 * (owner/globalAdmin OG godkendt) — medlemskab afgør, hvem der ser hvis tips.
 *
 * TØR-KØRSEL ER STANDARD (callablen: dryRunFraKald). Svaret viser pr. spil,
 * hvem der meldes ind (navne), hvem der springes over og hvorfor, om ligaen
 * findes, om id'et er i konflikt, hvor mange medlemmer der mangler 'alle' i
 * leagueIds (spejlMangler) og hvor mange alleLiga-alarmer der står åbne.
 * Svaret bærer ALDRIG `code` og tager ALDRIG imod en uid-liste: hvem der
 * meldes ind, regnes på serveren ved hver kørsel (og gentjekkes pr. bid).
 *
 * Et afsluttet spil (harAlleLiga false — D5) bagfyldes ikke: svaret siger
 * `lukket: true`, og en våd kørsel skriver intet.
 *
 * DEN ENE dryRun-vagt står lige før udfoerAlleLigaPlan. En våd kørsel uden
 * fejl lukker spillets alleLiga-alarmer — også med 0 nye, så en alarm, der er
 * løst ad en anden vej (admins «Meld ind»), kan lukkes (QC).
 */
async function meldAlleIndCore(db, FieldValue, {
  uid, gameId, dryRun, loes = loesDriftAlarmer, taelAlarmer = taelAlleLigaAlarmer, nowMs = Date.now(),
}) {
  if (!uid) throw new Error('unauthenticated');
  if (!gameId) throw new Error('bad-code');
  const brugerSnap = await db.collection('users').doc(uid).get();
  tjekMedlemsstyringAdgang(brugerSnap.exists ? brugerSnap.data() : null);

  const gameSnap = await db.collection('games').doc(gameId).get();
  if (!gameSnap.exists) throw new Error('no-game');
  const game = gameSnap.data() || {};
  const lukket = !harAlleLiga(game);

  const grundlag = await hentAlleLigaGrundlag(db, { gameId });
  const plan = lukket
    ? { ...alleLigaPlan(grundlag), status: 'uaendret', nye: [] }
    : alleLigaPlan(grundlag);
  const har = new Set(plan.medlemmer);
  const spejlMangler = [...grundlag.aktive]
    .filter((u) => har.has(u) && !(grundlag.leagueIds.get(u) || []).includes(ALLE_LIGA_ID)).length;
  const visning = await hentSpilVisning(db, gameId, [...plan.nye, ...plan.forlodLigaen]);
  const navnPaa = (u) => String(visning.get(u)?.navn || 'Spiller').slice(0, 60);
  const sorteret = (uids) => uids.map(navnPaa).sort((a, b) => a.localeCompare(b, 'da'));
  let aabneAlarmer = null;
  try {
    aabneAlarmer = await taelAlarmer(db, gameId);
  } catch (err) {
    console.error(`meldAlleIndCore(${gameId}): alleLiga-alarmerne kunne ikke tælles:`, err?.message || err);
  }
  const svar = {
    dryRun,
    spil: {
      id: gameId,
      navn: (typeof game.name === 'string' ? game.name : gameId).slice(0, 80),
      status: typeof game.status === 'string' ? game.status : null,
    },
    lukket,
    ligaFindes: !!grundlag.liga,
    konflikt: plan.status === 'konflikt',
    status: plan.status,
    medlemmer: plan.medlemmer.length,
    aktive: grundlag.aktive.size,
    melderInd: plan.nye.length,
    nye: sorteret(plan.nye),
    sprunget: { forlodLigaen: sorteret(plan.forlodLigaen), afviste: plan.afviste },
    spejlMangler,
    aabneAlarmer,
  };

  // DEN ENE VAGT. Alt under denne linje skriver.
  if (dryRun) return svar;

  const skrevet = await udfoerAlleLigaPlan(db, FieldValue, { gameId, plan, af: uid });
  // Kun en våd kørsel UDEN fejl og uden konflikt lukker alarmerne — også med
  // 0 nye. Alarmen må ikke vælte svaret.
  let lukkedeAlarmer = 0;
  if (!skrevet.fejl.length && plan.status !== 'konflikt' && !lukket) {
    try {
      const res = await loes(db, FieldValue, { type: 'alleLiga', gameId, aktuelleKampIds: [], nowMs });
      lukkedeAlarmer = Number(res?.lukket) || 0;
    } catch (err) {
      console.error(`meldAlleIndCore(${gameId}): alleLiga-alarmerne kunne ikke lukkes:`, err?.message || err);
    }
  }
  return { ...svar, skrevet, lukkedeAlarmer };
}

/**
 * TRIGGEREN (onDocumentCreated på games/{gameId}/players/{uid}): en ny
 * spiller meldes ind i spillets liga for alle — og ligaen oprettes, hvis den
 * ikke findes.
 *
 * KUN CREATE. En tilbagevenden fra «forladt» er en UPDATE og meldes bevidst
 * ikke ind (D1): hun står i udmeldte, fordi forladSpil meldte hende ud, og
 * hun melder sig selv ind igen med knappen.
 *
 * Gaten er harAlleLiga på SPIL-DOKUMENTET, læst her: et spil, der ikke findes,
 * eller som er afsluttet, får ingen liga (Security). Resten afgør planen: en
 * afvist bruger og den, der står i udmeldte (har forladt ligaen, også før et
 * slet+genopret af players-dokumentet), meldes ikke ind — uden alarm, for det
 * er beslutninger, ikke fejl.
 *
 * KAN IKKE FEJLE TAVST: en fejl (også «konflikt») melder alarmen `alleLiga`
 * med spillerens navn og næste skridt. Kernen kaster aldrig.
 */
async function alleLigaVedTilmeldingCore(db, FieldValue, {
  gameId, uid, meld = meldAlarm, nowMs = Date.now(),
}) {
  const gameSnap = await db.collection('games').doc(gameId).get();
  const game = gameSnap.exists ? gameSnap.data() : null;
  if (!harAlleLiga(game)) return { sprunget: 'ingen-alleliga' };
  try {
    const grundlag = await hentAlleLigaGrundlag(db, { gameId, kunUid: uid });
    const plan = alleLigaPlan({ ...grundlag, kunUid: uid });
    if (plan.status === 'konflikt') {
      throw new Error(ALLE_KONFLIKT);
    }
    if (!plan.nye.length) return { oprettet: false, meldtInd: 0, sprunget: 0, fejl: [] };
    const res = await udfoerAlleLigaPlan(db, FieldValue, { gameId, plan, af: `tilmelding:${uid}` });
    if (res.fejl.length) throw new Error(res.fejl.join('; '));
    return res;
  } catch (err) {
    const besked = String(err?.message || err).slice(0, 300);
    console.error(`alleLigaVedTilmelding(${gameId}/${uid}):`, besked);
    let hvem = 'En ny spiller';
    try {
      const navn = (await hentSpilVisning(db, gameId, [uid], { fallback: '' })).get(uid)?.navn;
      if (typeof navn === 'string' && navn) hvem = `«${navn.slice(0, 60)}»`;
    } catch (e1) {
      console.error(`alleLigaVedTilmelding(${gameId}/${uid}): navnet kunne ikke slås op:`, e1?.message || e1);
    }
    try {
      await meld(db, FieldValue, {
        type: 'alleLiga', gameId, kampId: uid, nowMs,
        besked: `${hvem} meldte sig til «${typeof game.name === 'string' ? game.name.slice(0, 60) : gameId}», men kom ikke med i «${ALLE_LIGA_NAVN}»: ${besked}. `
          + 'Vælg spillet under Admin → 🧑‍🤝‍🧑 Liga-medlemmer og tryk «👥 Meld alle ind — vis hvad der sker». '
          + 'Tør-kørslen viser, hvem der mangler; den våde kørsel melder dem ind og lukker alarmen — '
          + 'også når intet mangler længere.',
      });
    } catch (e2) {
      console.error(`alleLigaVedTilmelding(${gameId}/${uid}): alarmen kunne ikke skrives:`, e2?.message || e2);
    }
    return { fejl: [besked] };
  }
}

/**
 * AFGANGEN HUSKES (syncPlayerLeagues, index.js): forsvinder nogen fra ligaen
 * for alles memberUids — ad en hvilken som helst vej — lægges de i
 * games/{g}/alleLigaAfgang/udmeldte, og hverken triggeren eller knappen melder
 * dem ind igen. En anden liga end `alle` gør intet (ingen læsning, ingen
 * skrivning). Dokumentet oprettes ved første afgang (set + merge).
 *
 * FEJL GIVER INGEN DRIFT-ALARM — kun Cloud Logging («Liga for alle: afgang
 * IKKE husket»), og kastes videre, så funktionskaldet står som fejlet. Samme
 * synlighed som liga-kopiens afgang og leagueIds-synken.
 * @returns {Promise<{husket:number}>}
 */
async function huskAlleLigaAfgangCore(db, FieldValue, { gameId, leagueId, removed }) {
  if (!erAlleLiga(leagueId)) return { husket: 0 };
  const uids = (Array.isArray(removed) ? removed : []).filter((u) => typeof u === 'string' && u);
  if (!gameId || !uids.length) return { husket: 0 };
  try {
    await alleLigaRefs(db, gameId).afgang.set({ udmeldte: FieldValue.arrayUnion(...uids) }, { merge: true });
    for (const u of uids) console.log(`Liga for alle: afgang HUSKET spil=${gameId} uid=${u}`);
    return { husket: uids.length };
  } catch (err) {
    console.error(`Liga for alle: afgang IKKE husket spil=${gameId} uids=${uids.join(',')} — `
      + '«👥 Meld alle ind» kan melde dem ind igen (tør-kørslen viser dem ved navn):', err?.message || err);
    throw err;
  }
}

module.exports = {
  normalizeCode, redeemLeagueCodeCore, LEAGUE_ERR,
  byggSpoergsmaalStatus, hentSpoergsmaalStatus, tjekSvarStatusAdgang,
  tjekMedlemsstyringAdgang, hentLigaMedlemmer, saetLigaMedlemCore,
  KOPI_STATUS, ligaKopiPlan, hentLigaKopiGrundlag, udfoerLigaKopiPlan, valgFraKald,
  kopierLigaerCore, ligaKopiVedTilmeldingCore, taelLigaKopiAlarmer, huskKopiAfgangCore,
  ALLE_STATUS, ALLE_BID, alleLigaPlan, hentAlleLigaGrundlag, udfoerAlleLigaPlan,
  meldAlleIndCore, alleLigaVedTilmeldingCore, huskAlleLigaAfgangCore, taelAlleLigaAlarmer,
};
