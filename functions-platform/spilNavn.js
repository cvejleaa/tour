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
// Det FÆLLES navn (users/{uid}.displayName) må være længere end et spil-navn:
// det er et rigtigt navn («Søren Østergaard Andersen» er 25 tegn), ikke et
// øgenavn i én tabel. Samme hvidliste, samme nøgle og samme reservation som
// spil-navnet — kun loftet er et andet (faellesNavnFejl).
const FAELLES_NAVN_MAKS = 40;

// Markøren i en BLANDET dublet-gruppe (skelnDubletter): rækken UDEN eget
// spil-navn står som «X (fælles navn)». Sand set fra begge sider — det er
// personens fælles navn. Parentesen står uden for hvidlisten, så intet
// valideret navn kan BÆRE markøren selv. Men en K-række får sit fælles navn i
// parentes («Søren (Mallory)»), så et fælles navn «Fælles navn» ville give en
// K-række, der lignede markøren (QC). Derfor står «Fælles navn» i RESERVEREDE.
// Det virker fuldt først, når reglerne låser det fælles navn til serveren.
// Forklaret i FootballHelp.
const SKELT_FAELLES = 'fælles navn';

// Navne, ingen spiller må tage. Runde-Botten skriver på liga-væggen med 🤖,
// og et navn «Runde-Botten» ville ligne den. «Tidligere medlem», «Spiller»,
// «Ukendt spiller» og «Dig» er fladens og serverens egne pladsholdere — et
// navn med samme ord ville ligne en fejl eller en selv. «Fælles navn» er
// dublet-markøren (SKELT_FAELLES).
const RESERVEREDE = ['Runde-Botten', 'Bot', 'Tidligere medlem', 'Spiller', 'Ukendt spiller', 'Dig', 'Admin', 'Fælles navn'];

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
  return s.normalize('NFKC')
    // TYPOGRAFISKE APOSTROFFER bliver til «'». iPhones «smart punctuation»
    // skriver ’ af sig selv, så «Mads’» ville ellers blive afvist af
    // hvidlisten for en helt almindelig bruger (navne-scannen fandt to af dem
    // blandt de fælles navne, run 52014041571). Nøglen er urørt: navneNoegle
    // fjerner alt andet end bogstaver og tal, og ʼ (U+02BC) foldes kun her.
    .replace(/[\u2018\u2019\u02BC\uFF07]/g, "'")
    .replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').trim();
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

/**
 * Er navnet reserveret? RESERVATION PR. ORD (ejerens svar S2, 26/12 2026) —
 * samme regel for spil-navne og fælles navne. Reserveret er:
 *   - et af de eksakte navne i RESERVEREDE (på nøglen: «Dlg», «Spi11er»),
 *   - et ORD med nøglen «bot» eller «botten» («Bot_Bo», «Søren Botten»),
 *   - et navn med både et ord «runde…» og et ord «bot…» («Runde-Bot»), og
 *   - en nøgle, der indeholder «rundebot» («RundeBotten2», «XRundeBot»).
 * Ord deles på ALLE tegn, der ikke er bogstav eller tal — ikke kun mellemrum —
 * så «Runde_Bot» og «Runde-Bot» er to ord (Spilfører). Prisen: «B.O.T.» er
 * tre ord og tilladt, fordi den har samme nøgle og samme ord-form som «Bo T.».
 * «Bo Thomsen», «Bo T.», «Robotten», «Abbott», «Botilda» og «Rundetårn» er
 * tilladt. Den gamle delstrengs-regel (nøglen indeholder «bot») afviste «Bo
 * Thomsen», fordi «bothomsen» indeholder «bot».
 *
 * Ø OG Å FOLDES — KUN HER. navneNoegle bevarer ø og å (de er selvstændige
 * bogstaver, og en ændring dér er en migrering af navne-indekset), men for
 * øjet er «Runde-Bøtten» Runde-Botten. Uden folden var «Runde-Bøtten»,
 * «Rundebøtten» og «Runde Bøt» gyldige navne (Security, kørt mod den ægte
 * callable), og en spiller med 🤖 som avatar kunne skrive som botten.
 * @param {unknown} navn
 * @returns {boolean}
 */
function reserveretPrOrd(navn) {
  const n = normaliserKaldenavn(navn);
  const fold = (s) => navneNoegle(s).replace(/ø/g, 'o').replace(/å/g, 'a');
  const hel = fold(n);
  if (!hel) return false;
  // De eksakte navne sammenlignes på hele nøglen — UNDTAGEN bot-navnene, som
  // ordreglerne nedenfor dækker. «Bo T.» har nøglen «bot» ligesom «Bot», men
  // er to ord, og ejeren har sagt ja til den (S2).
  if (RESERVEREDE.some((r) => navneNoegle(r) === hel && !hel.includes('bot'))) return true;
  if (hel.includes('rundebot')) return true;
  const ord = n.split(/[^\p{L}\p{N}]+/u).map(fold).filter(Boolean);
  if (ord.some((o) => o === 'bot' || o === 'botten')) return true;
  return ord.some((o) => o.startsWith('runde')) && ord.some((o) => o.startsWith('bot'));
}

/**
 * Fælles kerne for begge navnetyper: null = gyldigt; ellers en dansk
 * fejltekst, som både fladen og callablen viser (samme tekst begge steder,
 * fordi det er samme funktion). Kun loftet (`maks`) er forskelligt.
 *
 * HVIDLISTE, IKKE SKRIFTSYSTEM. Efter accenterne er fjernet, må kun a-z, æ, ø,
 * å, 0-9, mellemrum og . ' _ - stå tilbage. «Alle latinske bogstaver» lukkede
 * forvekslinger ind, folden ikke fanger: ı (prikløst i), ɩ, ʟ, ᴀ — «Mıa» og
 * «Mia» fik forskellige nøgler (QC-fund). Kyrillisk og græsk afvises af samme
 * grund.
 *
 * EMOJIS får deres egen tekst. Navne-scannen fandt to fælles navne med emoji
 * (🏅 og ⚽); hvidlistens «brug kun a-z …» siger ikke, hvad der er galt, og
 * avataren er netop stedet til et billede.
 *
 * MINDST ÉT BOGSTAV OG EN NØGLE PÅ MINDST TO TEGN. «--» og «. .» består
 * længden og tegnsættet, men giver nøglen «» — et ugyldigt dokument-id, der
 * ellers ville fejle som «internal» i callablen.
 * @param {unknown} s
 * @param {number} maks
 * @returns {string|null}
 */
function navnFejl(s, maks) {
  const navn = normaliserKaldenavn(s);
  if (navn.length < KALDENAVN_MIN || navn.length > maks) {
    return `Navnet skal være ${KALDENAVN_MIN}-${maks} tegn.`;
  }
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(navn)) {
    return 'Emojis kan ikke bruges i navnet — vælg en avatar i stedet.';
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
  if (reserveretPrOrd(navn)) return 'Navnet er reserveret.';
  return null;
}

/**
 * Er spil-navnet (kaldenavnet) gyldigt? Se navnFejl. Tom streng betyder
 * «ryd» og afgøres af kalderen, ikke her.
 * @param {unknown} s
 * @returns {string|null}
 */
function kaldenavnFejl(s) {
  return navnFejl(s, KALDENAVN_MAKS);
}

/**
 * Er det fælles navn gyldigt? Se navnFejl — samme regler, loft 40. Tom streng
 * afgøres af kalderen (callablen kræver et navn).
 * @param {unknown} s
 * @returns {string|null}
 */
function faellesNavnFejl(s) {
  return navnFejl(s, FAELLES_NAVN_MAKS);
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
 * Gør to viste navne med samme nøgle skelnelige — SYMMETRISK: i en gruppe,
 * hvor nogen har eget spil-navn og nogen ikke har, står INGEN række ren.
 *
 * Rækkerne i en gruppe med samme nøgle deles i K (eget spil-navn med en anden
 * nøgle end rækkens fælles navn) og F (resten):
 *   - K ≥ 1, F ≥ 1: K får sit fælles navn i parentes («Tipkongen (Søren)»),
 *     F får markøren «Tipkongen (fælles navn)» (SKELT_FAELLES).
 *   - K ≥ 2, F = 0: K får sit fælles navn i parentes.
 *   - K = 0, F ≥ 2: uændret — der er intet at skelne med. Kun `dublet`.
 * GRÆNSETILFÆLDET: et spil-navn med samme nøgle som rækkens EGET fælles navn
 * («ANNA» hos Anna) tæller som F — en parentes med samme navn ville intet sige.
 *
 * HVORFOR SYMMETRISK. Stod F-rækken ren, var «ren» en præmie: den, der tog et
 * navn først — som spil-navn før personen meldte sig til, eller som fælles
 * navn efter et spil-navn — stod som originalen, og den rigtige som
 * kopien med parentes (QC + Security, bekræftet i emulatoren). Nu bærer
 * begge en parentes, og markøren på F er sand: navnet ER rækkens fælles navn.
 *
 * HVORFOR DET ER NØDVENDIGT, SKØNT CALLABLEN HÅNDHÆVER UNIKHED. Callablen
 * afviser et spil-navn, der er lig nogens fælles navn — men det fælles navn er
 * stadig en fri skrivning på users/{uid} (indtil reglerne låser det), og
 * homoglyffer slipper uden om nøglen. Løftet om unikke navne holdes derfor
 * også HER, hvor navnene vises.
 *
 * `dublet` sættes på ALLE rækker, der deler nøgle, så admin kan se begge
 * parter (GameLeagueMembersTab).
 * @template {{navn:string, faellesNavn:string, harKaldenavn:boolean}} T
 * @param {T[]} visninger
 * @returns {Array<T & {dublet:boolean, skelt:boolean}>}
 */
function skelnDubletter(visninger) {
  const erK = (v) => v.harKaldenavn && navneNoegle(v.faellesNavn) !== navneNoegle(v.navn);
  const grupper = new Map();
  for (const v of visninger) {
    const n = navneNoegle(v.navn);
    if (!n) continue;
    const g = grupper.get(n) || { antal: 0, k: 0 };
    g.antal += 1;
    if (erK(v)) g.k += 1;
    grupper.set(n, g);
  }
  return visninger.map((v) => {
    const g = grupper.get(navneNoegle(v.navn));
    const dublet = !!g && g.antal > 1;
    if (!dublet) return { ...v, dublet: false, skelt: false };
    if (erK(v)) return { ...v, dublet, skelt: true, navn: `${v.navn} (${v.faellesNavn})` };
    // F-række i en gruppe med mindst én K: markøren. (Uden K: uændret.)
    if (g.k >= 1) return { ...v, dublet, skelt: true, navn: `${v.navn} (${SKELT_FAELLES})` };
    return { ...v, dublet, skelt: false };
  });
}

/**
 * Navnet UDEN skelnDubletters parentes — det navn, spilleren selv har valgt
 * (spil-navnet eller det fælles navn). Til steder, hvor parentesen ville lyve
 * eller forvirre: Runde-Bottens navneskift (ellers blev en F-række, der fik
 * markøren, meldt som et skift «Anna → Anna (fælles navn)», QC) og mails,
 * der tiltaler modtageren selv («Hej Anna», ikke «Hej Anna (fælles navn)»).
 * Halen er enten « (<fælles navn>)» (K-rækken) eller « (fælles navn)»
 * (F-rækken); et navn kan ikke selv indeholde «(» (hvidlisten).
 * @param {{navn:string, faellesNavn:string, skelt?:boolean}|null|undefined} v
 * @returns {string}
 */
function umaerketNavn(v) {
  if (!v || typeof v.navn !== 'string') return '';
  if (!v.skelt) return v.navn;
  for (const hale of [` (${v.faellesNavn})`, ` (${SKELT_FAELLES})`]) {
    if (v.navn.endsWith(hale)) return v.navn.slice(0, -hale.length);
  }
  return v.navn;
}

/**
 * Begge navne til admin og profilsiden: «Tipkongen (Anders J.)», når
 * spilleren har et kaldenavn, der ikke er hendes fælles navn. Har
 * skelnDubletter allerede sat en parentes (det fælles navn eller markøren
 * «(fælles navn)»), kommer der ikke en til.
 * @param {{navn:string, faellesNavn:string, harKaldenavn:boolean, skelt?:boolean}|null|undefined} v
 * @returns {string}
 */
function beggeNavne(v) {
  if (!v) return '';
  if (!v.harKaldenavn || v.skelt || navneNoegle(v.faellesNavn) === navneNoegle(v.navn)) return v.navn;
  return `${v.navn} (${v.faellesNavn})`;
}

module.exports = {
  KALDENAVN_MIN, KALDENAVN_MAKS, FAELLES_NAVN_MAKS, SKELT_FAELLES, RESERVEREDE, SPIL_AVATARER, normaliserKaldenavn, navneNoegle,
  reserveretPrOrd, kaldenavnFejl, faellesNavnFejl, faellesNavnAf, spilVisning, skelnDubletter, umaerketNavn, beggeNavne,
};
