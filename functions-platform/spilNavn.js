// ---------------------------------------------------------------------------
// spilNavn — navn og avatar PR. SPIL (games/{g}/players/{uid}.kaldenavn og
// .spilAvatar), med den fælles profil (users/{uid}) som fallback.
//
// SPEJLET: functions-platform/spilNavn.js SKAL være identisk — kun `export `
// foran erklæringerne og export-linjen til sidst adskiller sig. Klienten
// bruger filen til stilling, ligaer og «hvem tippede hvad», serveren til
// Runde-Botten, mails og callablen, der håndhæver unikheden. Driver de fra
// hinanden, kan fladen godkende et navn, serveren afviser — eller værre: to
// navne, fladen tror er forskellige, som serveren regner for det samme.
// Paritetstesten i functions-platform/spilNavn.test.js holder dem i trit.
//
// GATEN ER DENNE FIL. Ingen flade spørger selv `p.kaldenavn || u.displayName`:
// et felt pr. spil, der går forud for profilens, er præcis det mønster, hvor
// én glemt læser viser det forkerte navn i ét hjørne af spillet. Testen
// «alle læsere bruger helperen» (spilNavn.test.js) grep'er efter dem.
// ---------------------------------------------------------------------------

const KALDENAVN_MIN = 2;
const KALDENAVN_MAKS = 24;

// Navne, ingen spiller må tage i et spil. Runde-Botten skriver på liga-væggen
// med 🤖, og et kaldenavn «Runde-Botten» ville ligne den. «Tidligere medlem»,
// «Spiller», «Ukendt spiller» og «Dig» er fladens og serverens egne
// pladsholdere — et kaldenavn med samme ord ville ligne en fejl eller en selv.
const RESERVEREDE = ['Runde-Botten', 'Bot', 'Tidligere medlem', 'Spiller', 'Ukendt spiller', 'Dig', 'Admin'];
// Alt, hvis NØGLE indeholder et af disse, er også reserveret: «Runde Bot» og
// «RundeBotten2» rammer ikke de eksakte navne ovenfor, men ligner botten lige
// så meget (QC-fund). Prisen er, at et navn som «Abbott» afvises — bevidst.
const RESERVEREDE_DELE = ['bot', 'runde'];

// Spil-avatarerne: præcis NEUTRAL_AVATAR_SET (src/data/avatarSet.jsx), som
// reglen også hvidlister (spilAvatarGyldigt i firestore.rules). Listen står
// her, fordi serveren ikke kan importere en .jsx-fil, og fordi LÆSEREN skal
// kunne afvise en avatar, reglen ikke har set: et felt skrevet før reglen
// kom (Security-fund), eller en avatar, der senere tages ud af sættet.
// Paritetstesten i src/data/avatarSet.test.js holder de tre lister ens.
const SPIL_AVATARER = [
  '🏆', '🥇', '🥈', '🥉', '🎖️', '👑', '⭐', '🔥',
  '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🥅',
  '😀', '😎', '🤩', '🥳', '🤓', '🧠', '💪', '🫶',
  '🦁', '🐯', '🐻', '🦊', '🐺', '🦅', '🦈', '🐐',
  '🚀', '⚡', '💥', '🎯', '🎲', '🎮', '🏅', '🎩',
  '🍀', '🌟', '❤️', '💙', '💚', '💛', '🧡', '💜',
];

/**
 * Den form, et kaldenavn GEMMES i: NFKC (fuldbredde-«Ａ» bliver «A»), uden
 * usynlige formattegn (\p{Cf}: ZWSP, retningsmarkører), med sammenklappede
 * mellemrum og trimmet. Valideringen og nøglen regnes af præcis den streng.
 */
function normaliserKaldenavn(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').trim();
}

/**
 * Fjern accenter — men IKKE ringen på å. Æ, ø og å er selvstændige danske
 * bogstaver (beslutning, ikke en detalje): «Åse» og «Ase» er to navne, ligesom
 * «Søren» og «Soren» er. Ø og æ har ingen NFD-opløsning, men å har (a + ring),
 * og uden genopbygningen her ville den blive til a.
 */
function udenAccenter(s) {
  return s.normalize('NFD')
    .replace(/a\u030A/g, '\u00E5')
    .replace(/A\u030A/g, '\u00C5')
    .replace(/\p{M}/gu, '');
}

/**
 * Sammenligningsnøglen for et navn — to navne med samme nøgle er «det samme
 * navn» i et spil. NFKC → uden \p{Cf} → uden accenter (å bevaret) → små
 * bogstaver (da) → fold de tegn, der ligner hinanden (1, i og | bliver l; 0
 * bliver o) → kun bogstaver og tal tilbage.
 *
 * EN ÆNDRING HER ER EN MIGRERING. Navne-indekset (games/{g}/navne/{nøgle})
 * bruger nøglen som dokument-id. Ændres reglen, peger de gamle dokumenter på
 * nøgler, der ikke længere findes — navnet regnes da for ledigt, og to
 * spillere kan ende med samme navn. Ret aldrig folden uden en plan for
 * de eksisterende indeks-dokumenter.
 * @param {unknown} s
 * @returns {string}
 */
function navneNoegle(s) {
  if (typeof s !== 'string') return '';
  return udenAccenter(s.normalize('NFKC').replace(/\p{Cf}/gu, ''))
    .toLocaleLowerCase('da')
    .replace(/[1i|]/g, 'l')
    .replace(/0/g, 'o')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Er nøglen reserveret (eksakt navn eller indeholder bot/runde)? */
function erReserveret(noegle) {
  if (!noegle) return false;
  return RESERVEREDE.some((r) => navneNoegle(r) === noegle)
    || RESERVEREDE_DELE.some((d) => noegle.includes(navneNoegle(d)));
}

/**
 * Er kaldenavnet gyldigt? null = ja; ellers en dansk fejltekst, som både
 * fladen og callablen viser (samme tekst begge steder, fordi det er samme
 * funktion). Tom streng betyder «ryd» og afgøres af kalderen, ikke her.
 *
 * HVIDLISTE, IKKE SKRIFTSYSTEM. Efter accenterne er fjernet, må kun a-z, æ, ø,
 * å, 0-9, mellemrum og . ' _ - stå tilbage. «Alle latinske bogstaver» lukkede
 * forvekslinger ind, folden ikke fanger: ı (prikløst i), ɩ, ʟ, ᴀ — «Mıa» og
 * «Mia» fik forskellige nøgler (QC-fund). Kyrillisk og græsk afvises af samme
 * grund.
 *
 * MINDST ÉT BOGSTAV OG EN NØGLE PÅ MINDST TO TEGN. «--» og «. .» består
 * længden og tegnsættet, men giver nøglen «» — et ugyldigt dokument-id, der
 * ellers ville fejle som «internal» i callablen.
 * @param {unknown} s
 * @returns {string|null}
 */
function kaldenavnFejl(s) {
  const navn = normaliserKaldenavn(s);
  if (navn.length < KALDENAVN_MIN || navn.length > KALDENAVN_MAKS) {
    return `Navnet skal være ${KALDENAVN_MIN}-${KALDENAVN_MAKS} tegn.`;
  }
  const bogstaver = udenAccenter(navn).toLocaleLowerCase('da');
  // LØSE ACCENT-TEGN AFVISES. Hvidlisten testes på navnet UDEN accenter, men
  // navnet gemmes MED dem. Efter NFKC er de legitime accenter (é, ü, å)
  // sammensat til ét bogstav; et \p{M}, der står tilbage, er et kombinerende
  // tegn uden forkomponeret form — «So\u0338ren» ligner «Søren», men har
  // nøglen «soren», og zalgo-stakke fylder rækken (Security-fund).
  if (/\p{M}/u.test(navn) || !/^[a-z0-9æøå .'_-]+$/.test(bogstaver)) {
    return 'Brug kun bogstaverne a-z, æ, ø og å, tal, mellemrum og tegnene . \' _ -';
  }
  if (!/[a-zæøå]/.test(bogstaver)) return 'Navnet skal indeholde mindst ét bogstav.';
  const noegle = navneNoegle(navn);
  if (noegle.length < KALDENAVN_MIN) return 'Navnet skal have mindst to bogstaver eller tal.';
  if (erReserveret(noegle)) return 'Navnet er reserveret.';
  return null;
}

/**
 * Det fælles navn (users/{uid}.displayName) med typevagt: KUN en ikke-tom
 * streng er et navn. users-reglen type-tjekker ikke feltet, og et objekt her
 * kaster i React (localeCompare, rendering) og hvidner fanen for alle
 * liga-fæller (Security-fund).
 */
function faellesNavnAf(user, fallback = 'Ukendt spiller') {
  const dn = user?.displayName;
  return typeof dn === 'string' && dn.trim() ? dn : fallback;
}

/**
 * Det, en spiller VISES som i ét spil.
 *
 * - navn: kaldenavnet, ellers det fælles navn, ellers `fallback`.
 * - emoji: spil-avataren, ellers profilens avatar, ellers null. Samme
 *   typevagt på begge: et map som emoji kaster i Avatar.
 * - faellesNavn: altid det fælles navn — undertekst, admin og quizzen, der
 *   sammenligner personer PÅ TVÆRS af spil.
 * - harKaldenavn: om navnet er spillets eget.
 *
 * Bevidst andre feltnavne end profilens: `displayName`/`avatarEmoji` på
 * players-dokumentet læses ALDRIG (GameProfileAvatar.test.jsx). Med samme
 * navne kunne en `{...user, ...player}`-spredning tavst begynde at vise dem.
 * @param {object|null|undefined} player – games/{g}/players/{uid}
 * @param {object|null|undefined} user   – users/{uid}
 * @param {{fallback?:string}} [o]
 * @returns {{navn:string, emoji:string|null, faellesNavn:string, harKaldenavn:boolean}}
 */
function spilVisning(player, user, { fallback = 'Ukendt spiller' } = {}) {
  const faellesNavn = faellesNavnAf(user, fallback);
  const k = player?.kaldenavn;
  // VALIDERET VED LÆSNING, ikke kun ved skrivning. Reglerne forbyder nu
  // klienten feltet, men en regel retter ikke et dokument, der allerede er
  // skrevet: før udrulningen kunne enhver skrive {kaldenavn:'Runde-Botten'}
  // eller {spilAvatar:'🤖'} på sit eget players-dokument (Security-fund).
  // Et navn, callablen ikke kunne have godkendt, og en avatar uden for sættet
  // vises derfor ikke — så falder visningen tilbage til den fælles profil.
  const harKaldenavn = typeof k === 'string' && kaldenavnFejl(k) === null;
  const sa = player?.spilAvatar;
  const ua = user?.avatarEmoji;
  return {
    navn: harKaldenavn ? k : faellesNavn,
    emoji: SPIL_AVATARER.includes(sa) ? sa : (typeof ua === 'string' ? ua : null),
    faellesNavn,
    harKaldenavn,
  };
}

/**
 * Gør to viste navne med samme nøgle skelnelige: kaldenavnet får det fælles
 * navn i parentes («Anders (Anders J.)»).
 *
 * HVORFOR DET ER NØDVENDIGT, SKØNT CALLABLEN HÅNDHÆVER UNIKHED. Callablen ser
 * kun kaldenavne. Det fælles navn er en fri skrivning på users/{uid}, og
 * tilmelding (joinGame) er en fri oprettelse — en ny spiller, hvis fælles navn
 * er lig et eksisterende kaldenavn, giver en dublet, ingen server ser (QC B2).
 * Løftet om unikke navne holdes derfor også HER, hvor navnene vises.
 *
 * `dublet` sættes på ALLE rækker, der deler nøgle — også dem uden kaldenavn —
 * så admin kan se begge parter (GameLeagueMembersTab).
 * @template {{navn:string, faellesNavn:string, harKaldenavn:boolean}} T
 * @param {T[]} visninger
 * @returns {Array<T & {dublet:boolean, skelt:boolean}>}
 */
function skelnDubletter(visninger) {
  const antal = new Map();
  for (const v of visninger) {
    const n = navneNoegle(v.navn);
    if (n) antal.set(n, (antal.get(n) || 0) + 1);
  }
  return visninger.map((v) => {
    const n = navneNoegle(v.navn);
    const dublet = (antal.get(n) || 0) > 1;
    const skel = dublet && v.harKaldenavn && navneNoegle(v.faellesNavn) !== n;
    return { ...v, dublet, skelt: skel, navn: skel ? `${v.navn} (${v.faellesNavn})` : v.navn };
  });
}

/**
 * Begge navne til admin og profilsiden: «Tipkongen (Anders J.)», når
 * spilleren har et kaldenavn, der ikke er hendes fælles navn. Står det fælles
 * navn allerede i parentes (skelnDubletter), gentages det ikke.
 * @param {{navn:string, faellesNavn:string, harKaldenavn:boolean, skelt?:boolean}|null|undefined} v
 * @returns {string}
 */
function beggeNavne(v) {
  if (!v) return '';
  if (!v.harKaldenavn || v.skelt || navneNoegle(v.faellesNavn) === navneNoegle(v.navn)) return v.navn;
  return `${v.navn} (${v.faellesNavn})`;
}

module.exports = {
  KALDENAVN_MIN, KALDENAVN_MAKS, RESERVEREDE, RESERVEREDE_DELE, SPIL_AVATARER, normaliserKaldenavn, navneNoegle, erReserveret,
  kaldenavnFejl, faellesNavnAf, spilVisning, skelnDubletter, beggeNavne,
};
