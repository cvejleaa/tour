// Firestore-handlinger for admin-panelet.
// Alle skrivninger sker her — UI-komponenter kalder disse funktioner.
import {
  doc,
  updateDoc,
  deleteDoc,
  setDoc,
  addDoc,
  collection,
  serverTimestamp,
  Timestamp,
  arrayUnion,
  arrayRemove,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../../firebase';
import { COL, ROLES, BONUS_ANSWER_TYPE_VALUES, DEFAULT_BONUS_ANSWER_TYPE } from '../../lib/constants';

// ─── Brugerstyring (global admin: godkend/afvis · ejer: roller) ──────────────

/**
 * Godkend eller afvis en bruger.
 * @param {string} uid
 * @param {'approved'|'rejected'} newStatus
 */
export async function setUserStatus(uid, newStatus) {
  const ref = doc(db, COL.USERS, uid);
  await updateDoc(ref, { status: newStatus });
}

/**
 * Masse-godkend flere brugere på én gang (fx alle importerede VM-brugere).
 * Sætter status='approved' på hver. Der sendes INGEN besked ved godkendelse.
 * @param {string[]} uids
 * @returns {Promise<{ok:true,count:number}|{ok:false,error:string}>}
 */
export async function approveUsers(uids) {
  const list = [...new Set((uids || []).filter(Boolean))];
  if (list.length === 0) return { ok: true, count: 0 };
  try {
    for (let i = 0; i < list.length; i += 400) {
      const batch = writeBatch(db);
      for (const uid of list.slice(i, i + 400)) {
        batch.set(doc(db, COL.USERS, uid), { status: 'approved' }, { merge: true });
      }
      await batch.commit();
    }
    return { ok: true, count: list.length };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke godkende brugerne.' };
  }
}

/** Hent login-metode (providers) m.m. for alle Auth-brugere (owner/globalAdmin). */
export async function callAuthUserInfo() {
  try {
    const fn = httpsCallable(functions, 'adminAuthUserInfo');
    const res = await fn();
    return { ok: true, users: res.data?.users || [] };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke hente login-info.' };
  }
}

/**
 * Genberegn alle spilleres totaler i et spil med den aktuelle start-gate
 * (game.startRound). Bruges når startrunden lige er sat/ændret, så tidligere
 * runders point fjernes fra stillingen med det samme.
 * @param {string} gameId
 */
export async function callRecomputeGameScores(gameId) {
  try {
    const fn = httpsCallable(functions, 'recomputeGameScores', { timeout: 120000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke genberegne point.' };
  }
}

/**
 * Afregn spillets pulje-tip med vilje (callablen afregnPuljeNu).
 *
 * Triggeren afregner kun, når en kamps facit ændrer sig. En runde-pulje
 * afgøres af, at en fase LÆGGES IND — rettes en fejl i fasen efter finalen,
 * ville intet ellers starte afregningen.
 *
 * dryRun er DEFAULT SAND: kun et eksplicit `dryRun: false` skriver.
 * @param {{gameId:string, dryRun?:boolean}} p
 */
export async function callAfregnPuljeNu({ gameId, dryRun = true }) {
  try {
    const fn = httpsCallable(functions, 'afregnPuljeNu', { timeout: 120000 });
    const res = await fn({ gameId, dryRun: dryRun !== false });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke afregne puljen.' };
  }
}

/**
 * Ompris alle IKKE-LÅSTE kampe med den nuværende odds-model.
 *
 * Odds skrives normalt kun om, når en kamps facit ændrer sig. En ændring i
 * modellen ligger derfor død, indtil en tilfældig kamp bliver afgjort — og
 * den kamp er som regel selv låst til den tid. Denne knap starter det samme
 * arbejde manuelt.
 *
 * dryRun er DEFAULT SAND. Kaldet rører hver eneste ikke-låste kamps
 * pointværdi, og der er ingen oddsHistory at rulle tilbage til.
 * @param {{gameId: string, dryRun?: boolean}} o
 */
export async function callRepriceGameOdds({ gameId, dryRun = true } = {}) {
  try {
    const fn = httpsCallable(functions, 'repriceGameOdds', { timeout: 300000 });
    const res = await fn({ gameId, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke ompris kampene.' };
  }
}

/**
 * Synk kamptiderne fra kildens API NU — den manuelle udløsning af det daglige
 * kickoff-job. Det er "start med vilje"-vejen: efter en seed af et spil med
 * rundebaseret pulje-deadline (puljeLockRound) er dette den eneste måde at få
 * puljeLockAt sat MED DET SAMME i stedet for at vente på jobbet kl. 06:10.
 *
 * dryRun er DEFAULT SAND — kaldet skriver kamptider og pulje-deadlinen, så
 * forhåndsvisningen skal ses først (samme disciplin som Ompris).
 * tilladFortid er de kamp-id'er, tør-kørslen viste i `fortid`, og som admin
 * har bekræftet: KUN de må flyttes til en passeret tid (serveren afviser alle
 * andre). Default ingen.
 * @param {{gameId: string, dryRun?: boolean, tilladFortid?: string[]}} o
 */
export async function callSyncGameKickoffs({ gameId, dryRun = true, tilladFortid = [] } = {}) {
  try {
    // 300 s som serverens timeoutSeconds (index.js): en kold EHF-opdagelse
    // kan alene tage ~110 s (QC bør 7, 6/12 2026).
    const fn = httpsCallable(functions, 'syncGameKickoffsNow', { timeout: 300000 });
    const res = await fn({ gameId, dryRun, tilladFortid });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke synke kamptiderne.' };
  }
}

/**
 * Synk resultater fra kildens API NU — den manuelle udløsning af den synk,
 * minut-jobbet og times-sweep'et selv kører. Værdien ligger i hullet mellem
 * sweep'ets kørsler (nætterne + formiddagen): en strandet kamp, hvis facit
 * netop er kommet hos kilden, skal ikke vente på næste sweep.
 *
 * INGEN dryRun: serverens syncResultsCore har ingen, og sweep'et udfører
 * nøjagtig samme fulde sæsonskanning uovervåget hver time — der findes ingen
 * beslutning, en tør-kørsel kunne ændre; knappen fremrykker kun timingen.
 * Konsekvenserne (point, Elo/odds, Runde-Botten) står i confirm-teksten i
 * GameScheduleTab. Callablens navn er historisk (deployet under det) — den
 * synker et valgfrit spil fra SYNCED_GAMES.
 * Timeout matcher serverens timeoutSeconds: 300 (hele sæsonen skannes).
 * @param {string} gameId
 */
export async function callSyncGameResults(gameId) {
  try {
    const fn = httpsCallable(functions, 'syncSuperligaResultsNow', { timeout: 300000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke synke resultaterne.' };
  }
}

/**
 * FACIT I HÅNDEN (nødbremsen) — sæt eller ret facit på én kamp.
 *
 * dryRun er DEFAULT SAND, her som på serveren (dryRunFraKald): kun et
 * eksplicit `dryRun: false` skriver. Tør-kørslen svarer med 1/X/2 før → efter,
 * de point, der flytter sig, og om Runde-Botten poster.
 *
 * Målene er stillingen efter ORDINÆR tid (det, der tippes på). `slut` kun ved
 * knockout: `{home, away, afgjort: 'forlaenget'|'straffe'}`.
 * `aftryk`: tør-kørslens aftryk. Skrive-kaldet (dryRun:false) SKAL have det;
 * passer det ikke med kampen nu, afviser serveren ("Kampen er ændret siden
 * tør-kørslen").
 * Timeout matcher serverens timeoutSeconds: 120.
 * @param {{gameId:string, matchId:string, homeGoals:number, awayGoals:number,
 *          slut?:object|null, aftryk?:string|null, dryRun?:boolean}} args
 */
export async function callSaetFacitManuelt({
  gameId, matchId, homeGoals, awayGoals, slut = null, aftryk = null, dryRun = true,
} = {}) {
  try {
    const fn = httpsCallable(functions, 'saetFacitManuelt', { timeout: 120000 });
    const res = await fn({ gameId, matchId, homeGoals, awayGoals, slut, aftryk, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke sætte facit.' };
  }
}

/**
 * 📥 LÆG NÆSTE FASES KAMPE IND (D9) — opret kampe i et spil med fasekalender.
 *
 * dryRun er DEFAULT SAND, her som på serveren (dryRunFraKald): kun et
 * eksplicit `dryRun: false` opretter. Tør-kørslen svarer med kampene (dag,
 * hold, tid i dansk tid, odds), fejl pr. linje, advarsler, serverens status
 * og et aftryk, som skrive-kaldet SKAL sende med.
 * `kampe`: [{dato:'YYYY-MM-DD', tid:'HH:MM' (dansk tid), hjemme, ude,
 * placeringskamp?: number|null}] — holdnavnene fra spillets holdliste;
 * `placeringskamp` (fx 5) mærker kampen om 5. pladsen i semifinalernes runde
 * (rækkens vælger), null/udeladt er en almindelig kamp. Klienten fortolker
 * intet; serveren validerer alt (V13).
 * Timeout matcher serverens timeoutSeconds: 120.
 */
export async function callOpretFaseKampe({ gameId, kampe = [], aftryk = null, dryRun = true } = {}) {
  try {
    const fn = httpsCallable(functions, 'opretFaseKampe', { timeout: 120000 });
    const res = await fn({ gameId, kampe, aftryk, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke lægge kampene ind.' };
  }
}

/**
 * 📋 HENT FRA KILDEN (dame-EM: EHF) — FORSLAG til 📥-panelets rækker. Serveren
 * skriver intet; rækkerne går gennem callOpretFaseKampe's tør-kørsel som
 * håndtastede. Kun gameId sendes — serveren vælger selv kilde, faser og id'er.
 * Svar: { kilde, faser, forslag: [{dato, tid, hjemme, ude, kampId, ehfId,
 * etiket, tidMangler, placeringskamp?}], meldinger: [tekst] } —
 * `placeringskamp` står kun på kildens placeringskamp (fx 5), fra kataloget.
 * Timeout matcher serverens timeoutSeconds: 120.
 */
export async function callHentFaseKampe({ gameId } = {}) {
  try {
    const fn = httpsCallable(functions, 'hentFaseKampeFraKilde', { timeout: 120000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    // Hosting udrulles før functions (deploy-platform.yml): i minutterne
    // imellem siger knappen det i stedet for en rå «not-found».
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "hentFaseKampeFraKilde" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke hente fra kilden.';
    return { ok: false, error: msg };
  }
}

/**
 * Ret kickoff på én kamp (kun uden facit, før den er gået i gang, samme runde).
 * `tid`: 'HH:MM' i dansk tid. dryRun er DEFAULT SAND; skrive-kaldet kræver
 * tør-kørslens aftryk. Timeout matcher serverens timeoutSeconds: 120.
 */
export async function callRetFaseKampKickoff({
  gameId, matchId, tid, dato = '', aftryk = null, dryRun = true,
} = {}) {
  try {
    const fn = httpsCallable(functions, 'retFaseKampKickoff', { timeout: 120000 });
    // `dato` sendes kun, når en ny er valgt (en runde over flere datoer, QC B2)
    // — ellers beholder serveren kampens egen dato.
    const res = await fn({ gameId, matchId, tid, ...(dato ? { dato } : {}), aftryk, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke rette kickoff.' };
  }
}

/**
 * "Lad synken overtage igen" — fjern mærket resultatKilde:'manuel' fra én kamp.
 * Facit bliver stående; synken overskriver det ved næste kørsel, hvis kilden
 * siger noget andet. dryRun er DEFAULT SAND, som alle skrivende knapper.
 * @param {{gameId:string, matchId:string, dryRun?:boolean}} args
 */
export async function callFrigivFacitTilSynk({ gameId, matchId, dryRun = true } = {}) {
  try {
    const fn = httpsCallable(functions, 'frigivFacitTilSynk');
    const res = await fn({ gameId, matchId, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke give kampen tilbage til synken.' };
  }
}

/**
 * Synk KAMPDETALJER (halvleg, målscorere, tilskuertal) fra livescore NU.
 *
 * Findes, fordi et maskineri, der kun kan startes af skemaet, ikke er færdigt:
 * sweep'et kører 12 gange i døgnet, og uden knappen ville en rettelse i
 * parsningen ligge død, til en vilkårlig kørsel tilfældigvis kom forbi.
 *
 * INGEN dryRun, og det er en beslutning: forbudslisten i kampDetaljer.js
 * udelukker `result`, `homeGoals`, `awayGoals` og `kickoff`, og
 * `recomputeGameMatch` returnerer tidligt, når `result` er uændret — så
 * kaldet kan hverken afregne point, flytte Elo eller udløse Runde-Botten.
 * Der er intet, en forhåndsvisning kunne ændre beslutningen om.
 *
 * Timeout matcher serverens timeoutSeconds: 120. Uenige timeouts er fundet
 * forkert to gange før — brugeren ser en fejl, mens serveren skriver videre.
 * @param {string} gameId
 */
export async function callSyncGameKampdetaljer(gameId) {
  try {
    const fn = httpsCallable(functions, 'syncGameKampdetaljerNu', { timeout: 120000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke synke kampdetaljerne.' };
  }
}

/**
 * Genopbyg players/{uid}.leagueIds ud fra ligaernes medlemmer. Feltet er dét,
 * security rules bruger til at afgøre, hvem der må se hvis point — så en
 * genopbygning retter op, hvis noget er drevet fra hinanden.
 * @param {string} gameId
 */
export async function callBackfillPlayerLeagues(gameId) {
  try {
    const fn = httpsCallable(functions, 'backfillPlayerLeagues', { timeout: 120000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke genopbygge liga-medlemskab.' };
  }
}

/**
 * Skift en brugers e-mail direkte (kun ejer) — Auth-konto + profil + kontakt-mail.
 * Ingen bekræftelses-mail; skiftet gælder med det samme.
 * @param {string} uid
 * @param {string} email
 */
export async function callSetUserEmail(uid, email) {
  try {
    const fn = httpsCallable(functions, 'adminSetUserEmail');
    const res = await fn({ uid, email });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke ændre e-mailen.' };
  }
}

/**
 * Slet en bruger (kun ejer). force=true sletter selv med point.
 * `details.kanForceres` kommer fra serveren og siger, om fejlen er den ene,
 * force kan omgå (point) — en liga-ejer kan IKKE forceres væk.
 */
export async function callDeleteUser(uid, force = false) {
  try {
    const fn = httpsCallable(functions, 'adminDeleteUser');
    const res = await fn({ uid, force });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, code: err?.code, details: err?.details || null, error: err?.message || 'Kunne ikke slette brugeren.' };
  }
}

/**
 * Skift en brugers rolle mellem 'player' og 'globalAdmin'.
 * Kun ejeren kan udpege/fjerne globale admins (håndhæves også af reglerne).
 * Kan ikke ændre owner-rollen.
 * @param {string} uid
 * @param {string} currentRole
 */
export async function setGlobalAdminRole(uid, currentRole) {
  if (currentRole === ROLES.OWNER) {
    throw new Error('Kan ikke ændre owner-rollen.');
  }
  const newRole =
    currentRole === ROLES.GLOBAL_ADMIN ? ROLES.PLAYER : ROLES.GLOBAL_ADMIN;
  const ref = doc(db, COL.USERS, uid);
  await updateDoc(ref, { role: newRole });
}

/**
 * Send nulstillingslink til en bruger via vores egen SMTP (kun ejer).
 * Omgår Firebase' egen reset-mail, der nogle gange ikke når frem.
 * @param {string} uid
 * @returns {Promise<{ email: string, sent: boolean, link: string }>}
 */
export async function sendAdminPasswordReset(uid) {
  const fn = httpsCallable(functions, 'adminSendPasswordReset');
  const res = await fn({ uid });
  return res.data;
}

// ─── Indstillinger (kun ejer — config/settings) ──────────────────────────────

/**
 * Sæt tidspunktet for AI-morgenopslaget (Tour-Botten). Format 'HH:MM',
 * Europe/Copenhagen. Skrives til config/settings (kun ejer kan skrive iflg. reglerne).
 * @param {string} time  fx '08:15'
 */
export async function setRecapTime(time) {
  const ref = doc(db, COL.CONFIG, 'settings');
  await setDoc(ref, { recapTime: time }, { merge: true });
}

/**
 * Sæt straffen for en utippet etape. Gemmes som et positivt tal (antal point der
 * trækkes fra pr. manglende etape) i config/settings under `points.untippedPenalty`
 * — SAMME felt som serverens scoring (normalizePodium(points)) og Tour-fanens
 * pointeditor læser. (Tidligere blev et top-niveau-felt skrevet her, som scoringen
 * aldrig så — så indstillingen var reelt uden effekt.)
 * Kun owner kan skrive iflg. reglerne.
 * @param {number} penalty  positivt tal, fx 2 (= −2 pr. utippet etape). Decimaler ok.
 */
export async function setUntippedPenalty(penalty) {
  const ref = doc(db, COL.CONFIG, 'settings');
  // Dyb merge: rører kun points.untippedPenalty, ikke de øvrige points-felter.
  await setDoc(ref, { points: { untippedPenalty: Math.abs(Number(penalty)) || 0 } }, { merge: true });
}

/**
 * Kald Cloud Function 'migrateEmailPrivacy' (kun ejer) — flytter e-mail fra den
 * offentlige users-profil til den private userContacts-collection og fjerner
 * e-mail fra users-dokumentet. Idempotent.
 * @returns {Promise<{ok:boolean, data?:object, error?:string}>}
 */
export async function callMigrateEmailPrivacy() {
  try {
    const fn = httpsCallable(functions, 'migrateEmailPrivacy', { timeout: 120000 });
    const res = await fn();
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "migrateEmailPrivacy" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af migrateEmailPrivacy.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'backfillTipParticipation' for at genopbygge tip-deltagelse
 * ud fra alle eksisterende tips.
 */
export async function callBackfillTipParticipation() {
  try {
    const fn = httpsCallable(functions, 'backfillTipParticipation');
    const result = await fn();
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "backfillTipParticipation" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af backfillTipParticipation.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'sendTipRemindersNow' for at sende e-mail-påmindelser
 * med det samme (til test).
 */
export async function callSendTipRemindersNow() {
  try {
    const fn = httpsCallable(functions, 'sendTipRemindersNow');
    const result = await fn();
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "sendTipRemindersNow" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af sendTipRemindersNow.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'sendTestReminderToMe' — sender en testmail KUN til
 * admin selv med alle etaper for de første 3 etapedage.
 */
export async function callSendTestReminderToMe() {
  try {
    const fn = httpsCallable(functions, 'sendTestReminderToMe');
    const result = await fn();
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "sendTestReminderToMe" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af sendTestReminderToMe.';
    return { ok: false, error: msg };
  }
}

/**
 * Per-spil påmindelser (platform): send de rigtige påmindelser NU for ét spil.
 * @param {string} gameId
 */
export async function callSendGameTipRemindersNow(gameId) {
  try {
    const fn = httpsCallable(functions, 'sendGameTipRemindersNow');
    const result = await fn({ gameId });
    return { ok: true, data: result.data };
  } catch (err) {
    return { ok: false, error: err?.message ?? 'Kunne ikke sende påmindelser.' };
  }
}

/**
 * Pulje-status (platform): hvem har/mangler pulje-tippet i et spil.
 * remind=true sender samtidig en påmindelses-mail til dem der mangler.
 * @param {string} gameId
 * @param {{remind?: boolean}} [opts]
 */
export async function callGamePuljeStatus(gameId, { remind = false } = {}) {
  try {
    const fn = httpsCallable(functions, 'gamePuljeStatus', { timeout: 120000 });
    const res = await fn({ gameId, remind });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke hente pulje-status.' };
  }
}

/**
 * Tip-status for én runde (platform, admin): hvem mangler at tippe hvilke
 * kampe — aldrig HVAD der er tippet (serveren læser kun matchId af hvert bet).
 * Beskeden ved not-found matcher de øvrige: klient og functions skal deployes
 * i samme kørsel, og en gammel server skal fejle forståeligt.
 */
export async function callGameTipStatus(gameId, round) {
  try {
    const fn = httpsCallable(functions, 'gameTipStatus', { timeout: 120000 });
    const res = await fn({ gameId, round });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "gameTipStatus" er ikke deployet endnu.'
      : err?.message || 'Kunne ikke hente tip-status.';
    return { ok: false, error: msg };
  }
}

/**
 * Runde-Botten (platform): generér runde-opslaget for et spil. dryRun=true
 * returnerer kun teksten (forhåndsvisning); dryRun=false poster på alle
 * spillets liga-vægge. Uden runde vælges den seneste helt afgjorte.
 * @param {{gameId:string, round?:number|null, dryRun?:boolean}} args
 */
export async function callGenerateGameRecapNow({ gameId, round = null, dryRun = true } = {}) {
  try {
    const fn = httpsCallable(functions, 'generateGameRecapNow', { timeout: 300000 });
    const res = await fn({ gameId, round, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Kunne ikke generere opslaget.' };
  }
}

/**
 * Per-spil påmindelser (platform): send en testmail KUN til admin selv.
 * @param {string} gameId
 */
export async function callSendGameTestReminderToMe(gameId) {
  try {
    const fn = httpsCallable(functions, 'sendGameTestReminderToMe');
    const result = await fn({ gameId });
    return { ok: true, data: result.data };
  } catch (err) {
    return { ok: false, error: err?.message ?? 'Kunne ikke sende testmail.' };
  }
}

/**
 * Kald Cloud Function 'setAutomationPaused' — sæt/ophæv den globale pause for
 * ALLE skemalagte jobs (resultat-sync, AI-morgenopslag, påmindelses-mails).
 * Kun owner/global admin. Bruges når løbet er slut.
 * @param {boolean} paused
 */
export async function callSetAutomationPaused(paused) {
  try {
    const fn = httpsCallable(functions, 'setAutomationPaused');
    const result = await fn({ paused });
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "setAutomationPaused" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af setAutomationPaused.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'sendThankYouEmails' — afsluttende takke-mail med
 * løbs-tilbageblik + liga-slutstillinger. dryRun:true sender kun til
 * admin selv (til gennemsyn); dryRun:false sender til alle. Kun owner/global admin.
 * @param {{dryRun?: boolean}} [opts]
 */
export async function callSendThankYouEmails({ dryRun = true } = {}) {
  try {
    const fn = httpsCallable(functions, 'sendThankYouEmails');
    const result = await fn({ dryRun });
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "sendThankYouEmails" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af sendThankYouEmails.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'sendBroadcastEmail' — send en fritekst-besked til en
 * liste af modtagere (fx invitationer).
 * Timeout matcher serverens timeoutSeconds: 300 — mailene sendes én ad gangen,
 * og en invitation til et helt spils deltagere må ikke ende som en timeout
 * midt i listen (uden sent/failed, så ingen ved, hvem der fik den).
 * @param {{subject:string, body:string, recipients:string[]}} payload
 */
export async function callSendBroadcastEmail(payload) {
  try {
    const fn = httpsCallable(functions, 'sendBroadcastEmail', { timeout: 300000 });
    const result = await fn(payload);
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "sendBroadcastEmail" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af sendBroadcastEmail.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'uploadBroadcastImage' — upload et billede (base64) til
 * brug i Send mail. Serveren (requireAdmin) validerer type+størrelse, skriver
 * til Storage og returnerer en public URL, der indsættes som ![](url) i teksten.
 * @param {{contentType:string, data:string}} payload  data = base64 (evt. med data:-præfiks)
 * @returns {Promise<{ok:boolean, data?:{url:string}, error?:string}>}
 */
export async function callUploadBroadcastImage({ contentType, data } = {}) {
  try {
    const fn = httpsCallable(functions, 'uploadBroadcastImage', { timeout: 120000 });
    const result = await fn({ contentType, data });
    return { ok: true, data: result.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "uploadBroadcastImage" er ikke deployet endnu.'
        : err?.message ?? 'Kunne ikke uploade billedet.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'generateLeagueRecapNow' — generér AI-morgenopslag.
 * dryRun=true poster ikke, men returnerer teksten til forhåndsvisning.
 * @param {{ leagueId?: string, dryRun?: boolean }} [opts]
 */
export async function callGenerateLeagueRecapNow({ leagueId, dryRun = false } = {}) {
  try {
    const fn = httpsCallable(functions, 'generateLeagueRecapNow');
    const res = await fn({ leagueId, dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "generateLeagueRecapNow" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af generateLeagueRecapNow.';
    return { ok: false, error: msg };
  }
}

/**
 * Genskriv Tour-Bottens gamle opslag (owner). apply=false = tør-kør (eksempler);
 * apply=true gemmer i bidder (kald gentagne gange til remaining=0); reset=true
 * rydder genskrivnings-markeringen. Tidspunkterne (createdAt) røres aldrig.
 */
export async function callRegenerateRecaps({ apply = false, reset = false } = {}) {
  try {
    const fn = httpsCallable(functions, 'regenerateRecaps', { timeout: 540000 });
    const res = await fn({ apply, reset });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "regenerateRecaps" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af regenerateRecaps.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'syncStageInfo' — hent per-etape højdemeter (D+) og
 * hvilke klassementer (sprint/bjerg) der uddeler point, fra letour-proxyen.
 * dryRun=true skriver intet, men returnerer et preview.
 * @param {{ dryRun?: boolean }} [opts]
 */
export async function callSyncStageInfo({ dryRun = false } = {}) {
  try {
    const fn = httpsCallable(functions, 'syncStageInfo', { timeout: 120000 });
    const res = await fn({ dryRun });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "syncStageInfo" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af syncStageInfo.';
    return { ok: false, error: msg };
  }
}

/**
 * Kald Cloud Function 'syncStartlistNow' — hent startlisten (udtagne ryttere
 * pr. hold) fra TV2 via proxyen og skriv den til config/startlist. Den samme
 * sync kører automatisk hver 2. time.
 */
export async function callSyncStartlistNow() {
  try {
    const fn = httpsCallable(functions, 'syncStartlistNow', { timeout: 120000 });
    const res = await fn({});
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "syncStartlistNow" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af syncStartlistNow.';
    return { ok: false, error: msg };
  }
}

// ─── Ekspert-tips pr. etape (global admin + owner) ───────────────────────────

/**
 * Kald Cloud Function 'generateStageTip' — AI-generér ekspert-tip til en etape
 * eller (med all:true) alle etaper i sæsonen. Med force:true regenereres ALLE
 * (også dem der allerede har et tip), ellers kun de manglende.
 * @param {{ stageId?: string, all?: boolean, force?: boolean, season?: number }} [opts]
 */
export async function callGenerateStageTip({ stageId, all = false, force = false, season } = {}) {
  try {
    const fn = httpsCallable(functions, 'generateStageTip', { timeout: 540000 });
    const res = await fn({ stageId, all, force, season });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg =
      err?.code === 'functions/not-found'
        ? 'Cloud Function "generateStageTip" er ikke deployet endnu.'
        : err?.message ?? 'Ukendt fejl ved kald af generateStageTip.';
    return { ok: false, error: msg };
  }
}

/**
 * Gem et manuelt redigeret ekspert-tip på etape-dokumentet (override af AI-tekst).
 * @param {string} stageId
 * @param {string} text
 */
export async function saveStageTip(stageId, text) {
  const ref = doc(db, COL.STAGES, stageId);
  await updateDoc(ref, { expertTip: String(text ?? '').trim() });
}

// ─── Bonus (global admin + owner) ────────────────────────────────────────────

/**
 * Opret et generisk bonusspørgsmål. Backend scorer svar generisk mod facit;
 * klienten skriver ALDRIG point. `type` styrer både admin-facit-input og
 * spillerens svar-input (se BONUS_ANSWER_TYPES). options er valgfri.
 * @param {{ text: string, points: number, type?: string, deadline?: string|null, facit?: *, options?: string[] }} q
 */
export async function createBonusQuestion({ text, points, type, deadline = null, facit = null, options } = {}) {
  const ref = collection(db, COL.BONUS_QUESTIONS);
  const resolvedType = BONUS_ANSWER_TYPE_VALUES.includes(type) ? type : DEFAULT_BONUS_ANSWER_TYPE;
  const data = {
    text: String(text ?? '').trim(),
    points: Number(points) || 0,
    type: resolvedType,
    facit: facit ?? null,
    createdAt: serverTimestamp(),
  };
  if (deadline) data.deadline = Timestamp.fromDate(new Date(deadline));
  if (Array.isArray(options) && options.length) {
    data.options = options.map((o) => String(o).trim()).filter(Boolean);
  }
  await addDoc(ref, data);
}

/**
 * Opdater et eksisterende bonusspørgsmål (tekst, type, point, deadline, facit).
 * Validerer som createBonusQuestion. Skriver ALDRIG point på bonusBets — dette
 * er selve SPØRGSMÅLS-dokumentet. facit beholder sin form pr. type (array for 'teams').
 * @param {string} questionId
 * @param {{ text: string, type?: string, points: number, deadline?: string|null, facit?: * }} q
 */
export async function updateBonusQuestion(questionId, { text, type, points, deadline = null, facit = null } = {}) {
  const t = String(text ?? '').trim();
  if (!t) throw new Error('Spørgsmålstekst må ikke være tom.');
  const p = Number(points);
  if (!Number.isFinite(p) || p <= 0) throw new Error('Point skal være et positivt tal.');
  const resolvedType = BONUS_ANSWER_TYPE_VALUES.includes(type) ? type : DEFAULT_BONUS_ANSWER_TYPE;

  // Normaliser facit til naturlig form (array for 'teams', ellers streng); tomt → null.
  let facitValue = null;
  if (Array.isArray(facit)) {
    facitValue = facit.length ? facit : null;
  } else {
    const trimmed = String(facit ?? '').trim();
    facitValue = trimmed === '' ? null : trimmed;
  }

  const ref = doc(db, COL.BONUS_QUESTIONS, questionId);
  const data = {
    text: t,
    points: p,
    type: resolvedType,
    facit: facitValue,
    deadline: deadline ? Timestamp.fromDate(new Date(deadline)) : null,
  };
  await updateDoc(ref, data);
}

/**
 * Slet et bonusspørgsmål (kun globalAdmin/owner iflg. reglerne).
 * Evt. orphaned bonusBets er harmløse; recompute-triggeren no-op'er uden spørgsmål/facit.
 * @param {string} questionId
 */
export async function deleteBonusQuestion(questionId) {
  await deleteDoc(doc(db, COL.BONUS_QUESTIONS, questionId));
}

/**
 * Sæt facit på et bonusspørgsmål.
 * @param {string} questionId
 * @param {string} facit
 */
export async function saveBonusFacit(questionId, facit) {
  const ref = doc(db, COL.BONUS_QUESTIONS, questionId);
  await updateDoc(ref, { facit });
}

/**
 * Godkend et (fejlstavet) svar manuelt som korrekt for et bonusspørgsmål.
 * Lægges i acceptedAnswers; Cloud Function genberegner point automatisk.
 */
export async function approveBonusAnswer(questionId, answer) {
  const ref = doc(db, COL.BONUS_QUESTIONS, questionId);
  await updateDoc(ref, { acceptedAnswers: arrayUnion(answer) });
}

/** Fjern et tidligere godkendt svar igen. */
export async function removeBonusAnswer(questionId, answer) {
  const ref = doc(db, COL.BONUS_QUESTIONS, questionId);
  await updateDoc(ref, { acceptedAnswers: arrayRemove(answer) });
}

// ─── Hjælpefunktioner ─────────────────────────────────────────────────────────

/**
 * Formater Firestore-timestamp til dansk datostreng.
 * @param {import('firebase/firestore').Timestamp|null} ts
 * @returns {string}
 */
export function formatTimestamp(ts) {
  if (!ts) return '–';
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  return date.toLocaleString('da-DK', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Konverter dansk datetime-string til Firestore Timestamp.
 * @param {string} str - ISO-format, fx "2026-06-11T18:00"
 * @returns {Timestamp}
 */
export function datetimeToTimestamp(str) {
  return Timestamp.fromDate(new Date(str));
}

/**
 * Hent alle ligaer i ét spil med medlemsnavne — og spillets deltagere.
 *
 * En CALLABLE og ikke en query: firestore.rules tillader kun at læse en
 * spil-liga, hvis man selv står i memberUids, og der er ingen admin-gren
 * (modsat top-niveau `leagues`). En klient-query ville give permission-denied
 * for en admin, der ikke selv er medlem — eller en tom liste, hvis nogen
 * "løste" det med et catch. Reglen er ikke åbnet; læsningen ligger på serveren.
 */
export async function callHentLigaMedlemmer(gameId) {
  try {
    const fn = httpsCallable(functions, 'adminHentLigaMedlemmer', { timeout: 120000 });
    const res = await fn({ gameId });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "adminHentLigaMedlemmer" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke hente ligaerne.';
    return { ok: false, error: msg };
  }
}

/**
 * Meld en spiller ind i eller ud af en liga.
 * @param {{gameId:string, leagueId:string, maalUid:string, medlem:boolean}} o
 */
export async function callSaetLigaMedlem({ gameId, leagueId, maalUid, medlem }) {
  try {
    const fn = httpsCallable(functions, 'adminSaetLigaMedlem', { timeout: 120000 });
    const res = await fn({ gameId, leagueId, maalUid, medlem });
    return { ok: true, data: res.data };
  } catch (err) {
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "adminSaetLigaMedlem" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke ændre medlemskabet.';
    return { ok: false, error: msg };
  }
}

/**
 * «🔁 Kopiér ligaerne» — forgængerens ligaer ind i spillet (PL-foråret).
 *
 * dryRun er DEFAULT SAND: kun et eksplicit `dryRun: false` skriver. Svaret
 * bærer sit eget `dryRun`, så fladen kan skelne en tør kørsel fra en våd.
 * Svaret indeholder ALDRIG ligaernes invitationskoder.
 * `valg` ({kildeLigaId: boolean}, fluebenene) sendes kun, når kortet har et:
 * uden det regner serveren på det GEMTE valg. Serveren validerer det og
 * gemmer det kun ved en våd kørsel.
 * @param {{gameId:string, dryRun?:boolean, valg?:Object<string, boolean>}} p
 */
export async function callKopierLigaer({ gameId, dryRun = true, valg }) {
  try {
    const fn = httpsCallable(functions, 'kopierLigaerFraForgaenger', { timeout: 120000 });
    const res = await fn({ gameId, dryRun: dryRun !== false, ...(valg !== undefined ? { valg } : {}) });
    return { ok: true, data: res.data };
  } catch (err) {
    const ikkeUdrullet = err?.code === 'functions/not-found' && (!err?.message || err.message === 'not-found');
    const msg = ikkeUdrullet
      ? 'Cloud Function "kopierLigaerFraForgaenger" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke kopiere ligaerne.';
    return { ok: false, error: msg };
  }
}

/**
 * «👥 Meld alle ind i «Alle i spillet»» (callable meldAlleIndIAlleLiga) —
 * bagfyldningen af spillets liga for alle og reparationen efter en
 * alleLiga-alarm. TØR-KØRSEL ER STANDARD: kun et eksplicit dryRun:false
 * skriver (samme regel som serverens dryRunFraKald). Kaldet bærer KUN gameId —
 * hvem der meldes ind, regner serveren. 300 s (serverens timeout).
 * @param {{gameId:string, dryRun?:boolean}} p
 */
export async function callMeldAlleInd({ gameId, dryRun = true }) {
  try {
    const fn = httpsCallable(functions, 'meldAlleIndIAlleLiga', { timeout: 300000 });
    const res = await fn({ gameId, dryRun: dryRun !== false });
    return { ok: true, data: res.data };
  } catch (err) {
    const ikkeUdrullet = err?.code === 'functions/not-found' && (!err?.message || err.message === 'not-found');
    const msg = ikkeUdrullet
      ? 'Cloud Function "meldAlleIndIAlleLiga" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke melde spillerne ind.';
    return { ok: false, error: msg };
  }
}

/**
 * «Nulstil spil-navn» — admins nødbremse for et krænkende kaldenavn i ét spil.
 * Spilleren vender tilbage til sit fælles navn. Runde-Botten melder det IKKE
 * (et navneskift ville gentage det fjernede navn på ligavæggene). Samme
 * serverkerne som spillerens egen vej (saetSpilNavnCore); den afgør selv, at
 * kun admin og kun nulstilling er lov.
 *
 * «not-found» har TO betydninger her: funktionen er ikke udrullet (SDK'ets
 * egen besked er blot «not-found»), eller serveren fandt ikke spillet/
 * spilleren (med sin egen danske besked). Kun den første er en udrulningsfejl.
 * @param {{gameId:string, maalUid:string}} o
 */
export async function callNulstilSpilNavn({ gameId, maalUid }) {
  try {
    const fn = httpsCallable(functions, 'adminNulstilSpilNavn', { timeout: 60000 });
    const res = await fn({ gameId, maalUid });
    return { ok: true, data: res.data };
  } catch (err) {
    const ikkeUdrullet = err?.code === 'functions/not-found' && (!err?.message || err.message === 'not-found');
    const msg = ikkeUdrullet
      ? 'Cloud Function "adminNulstilSpilNavn" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke nulstille navnet.';
    return { ok: false, error: msg };
  }
}

/**
 * «📨 Send alarm-mail nu» — kør alarm-postbudet med det samme (manuel kilde,
 * rører ikke skemaets puls). Idempotent i praksis: kun umailede alarmer
 * sendes — knappen låses, mens kaldet kører, men to kørsler, der OVERLAPPER i
 * samme sekund (skemaet + et klik), kan give samme mail to gange (Security;
 * accepteret). Svaret er serverens status-linje med niveau.
 */
export async function callSendDriftAlarmMailNu() {
  try {
    const fn = httpsCallable(functions, 'sendDriftAlarmMailNu', { timeout: 120000 });
    const res = await fn({});
    return { ok: true, data: res.data };
  } catch (err) {
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "sendDriftAlarmMailNu" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke sende alarm-mailen.';
    return { ok: false, error: msg };
  }
}

/**
 * «🧪 Send en test-alarm» — opretter en test-alarm, som postbudet mailer ved
 * næste kørsel. Serveren tillader én pr. administrator hvert 10. minut.
 */
export async function callFyrTestAlarm() {
  try {
    const fn = httpsCallable(functions, 'fyrTestAlarm');
    const res = await fn({});
    return { ok: true, data: res.data };
  } catch (err) {
    const msg = err?.code === 'functions/not-found'
      ? 'Cloud Function "fyrTestAlarm" er ikke udrullet endnu.'
      : err?.message || 'Kunne ikke oprette test-alarmen.';
    return { ok: false, error: msg };
  }
}
