// ---------------------------------------------------------------------------
// scanNavne — REN optælling af navne i produktion (PR-0 i planen for det
// fælles navn). Ingen Firebase her: scripts/scan-navne.mjs læser users,
// games/*/players og games/*/leagues og giver dem til `scanNavne`, som
// returnerer en rapport.
//
// LÆS-ONLY. Funktionen skriver intet og returnerer kun det, rapporten viser.
//
// ACTIONS-LOGGEN ER OFFENTLIG. Repoet er public, og enhver med en
// GitHub-konto kan læse en run-log (docs/drift.md siger det samme). Derfor
// printer `formaterRapport` som standard INGEN navne — hverken fælles navne,
// kaldenavne, liga-navne eller navnenøgler — kun uid'er, status, grunde,
// fremmede tegn som U+XXXX, spil-id'er og tidspunkter. Den fulde rapport med
// navne fås kun med `{ medNavne: true }`, som scriptet kun giver ved en
// lokal kørsel (`--med-navne`, afvist i Actions). Testen kræver, at ingen
// navn fra fixturet står i den offentlige tekst.
//
// INGEN E-MAILS, heller ikke lokalt. users-dokumenter kan stadig bære et
// ældre `email`-felt. Rapporten kopierer derfor aldrig et helt dokument, men
// kun navngivne felter (uid, displayName, status, kaldenavn, tidspunkter).
//
// FJENDTLIGE FELTER. users/{uid}.createdAt og flere andre felter er
// klient-skrevne uden typevagt i reglerne. Intet felt må kunne få scannen til
// at dø, før rapporten er printet — ellers kan en forfalsker skjule sig ved
// at sætte createdAt til 1e300 (Security-fund, bekræftet i emulatoren).
// Tidspunkter går derfor gennem `somMs`, som afviser alt uden for Date-rækken.
//
// REGLERNE GENTAGES IKKE. Nøglen, hvidlisten, reservationen og visningen
// kommer fra src/lib/spilNavn.js. Tre ting findes IKKE dér endnu og står
// derfor her, midlertidigt og kun til scannen:
//   - FAELLES_NAVN_MAKS (40) — kommer i spilNavn.js med PR-B.
//   - reservationen pr. ord (ejerens svar S2) — kommer i spilNavn.js med PR-B.
//   - den symmetriske C (markøren «(fælles navn)») — kommer med PR-B.
// Når PR-B er landet, skal de tre importeres herfra i stedet. Ellers måler
// scannen en regel, serveren ikke håndhæver.
// Den udvidede homoglyf-fold hører KUN til her. Den må aldrig flyttes ind i
// navneNoegle: en ændring af nøglen er en migrering af navne-indekset.
//
// Kategorierne (planens §2, PR-0, med ejerens svar i §9):
//   a  antal users, spil og players pr. spil (grundlaget for læsetal og loft)
//   b  fælles navne, der fejler den kommende validering (S2: pr. ord), med
//      grund. Navne, som KUN dagens delstrengs-regel ville afvise («Bo
//      Thomsen»), står for sig som «frigives af S2» og tælles ikke med.
//   b' fælles navne med tegn uden for hvidlisten, der med den udvidede fold
//      giver samme nøgle som en andens fælles navn ELLER et kaldenavn i et
//      hvilket som helst spil (S1 = ét globalt navnerum) — MULIG FORFALSKNING
//   c  users uden fælles navn, fordelt på status
//   d  grupper af users med samme navneNoegle(displayName); afviste for sig
//   e  pr. spil: kaldenavn = en anden ikke-slettet spillers fælles navn
//   f  kaldenavn = fælles navn hos en, der IKKE er med i spillet (ubetinget).
//      Er den udenforstående afvist, står fundet for sig (holder ikke navne).
// Exit 2 (se exitKode) ved fund i b', d, e eller f (uden de afviste).
// ---------------------------------------------------------------------------
import {
  KALDENAVN_MIN,
  normaliserKaldenavn,
  navneNoegle,
  erReserveret,
  kaldenavnFejl,
  faellesNavnAf,
  spilVisning,
  skelnDubletter,
} from '../../src/lib/spilNavn.js';

/** Midlertidig: kommer i spilNavn.js med PR-B (planens PR-2). */
export const FAELLES_NAVN_MAKS = 40;
/** Midlertidig: markøren fra den symmetriske C (planens C1). */
export const SKELT_FAELLES = 'fælles navn';

// Fejlteksterne aflæses af kaldenavnFejl selv, så scannen ikke kopierer dem.
const BESKED_HVIDLISTE = kaldenavnFejl('abЖ');

// Den største værdi, en Date kan bære (ECMAScript): ±8,64e15 ms.
const MAKS_DATO_MS = 8.64e15;

/**
 * Millisekunder fra et tal, en Firestore-Timestamp, en Date eller
 * serialiserede sekunder — ellers null. Også null for alt uden for
 * Date-rækken (1e300, Infinity, NaN), så `new Date(ms).toISOString()` aldrig
 * kaster. Det er den ENE vagt mod et fjendtligt createdAt (se toppen).
 */
export function somMs(v) {
  let ms = null;
  if (typeof v === 'number') ms = v;
  else if (v instanceof Date) ms = v.getTime();
  else if (v && typeof v.toMillis === 'function') ms = v.toMillis();
  else if (v && typeof v._seconds === 'number') ms = v._seconds * 1000;
  else if (v && typeof v.seconds === 'number') ms = v.seconds * 1000;
  // Én vagt: NaN og ±Infinity består heller ikke sammenligningen.
  return typeof ms === 'number' && Math.abs(ms) <= MAKS_DATO_MS ? ms : null;
}
const somIso = (v) => {
  const ms = somMs(v);
  return ms == null ? null : new Date(ms).toISOString();
};

const kodepunkt = (c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

/**
 * Tegnene uden for hvidlisten, som U+XXXX — så ejeren kan SE forskel på
 * «Søren» og «Sørеn» (kyrillisk е), som ellers står ens på skærmen.
 * Hvidlisten testes med kaldenavnFejl selv, ét tegn ad gangen efter
 * normaliseringen, med «xx-» foran: længde, bogstav og nøgle består da
 * altid, og den eneste fejl, der kan komme, er hvidlistens. Bindestregen står
 * der, fordi den ikke kan sammensættes med et kombinerende tegn: med «xx»
 * alene ville et løst U+0307 blive til «ẋ» og slippe igennem.
 */
export function fremmedeTegn(navn) {
  const ud = new Set();
  for (const c of normaliserKaldenavn(navn)) {
    if (kaldenavnFejl(`xx-${c}`) === BESKED_HVIDLISTE) ud.add(kodepunkt(c));
  }
  return [...ud];
}

/** Står der et tegn uden for hvidlisten? (Se fremmedeTegn.) */
export function udenForHvidliste(navn) {
  return fremmedeTegn(navn).length > 0;
}

/**
 * Reservationen pr. ord (ejerens svar S2, 26/12 2026). Midlertidig her til
 * PR-B. Et navn er reserveret, når
 *   - hele nøglen er et af de eksakte reserverede navne (som i dag),
 *   - et ord har nøglen «bot» eller «botten», eller
 *   - navnet har både et ord «runde…» og et ord «bot…» (også i ét ord:
 *     «RundeBotten2», som delstrengs-reglen i dag fanger).
 * «Bo Thomsen» og «Bo T.» er tilladt.
 */
export function reserveretPrOrd(navn) {
  const n = normaliserKaldenavn(navn);
  const hel = navneNoegle(n);
  if (!hel) return false;
  // Den eksakte del af den nuværende regel: erReserveret på en nøgle uden bot/runde rammer kun de eksakte navne.
  if (!hel.includes('bot') && !hel.includes('runde') && erReserveret(hel)) return true;
  const ord = n.split(/[^\p{L}\p{N}]+/u).map(navneNoegle).filter(Boolean);
  if (ord.some((o) => o === 'bot' || o === 'botten')) return true;
  const runde = ord.some((o) => o.startsWith('runde'));
  const bot = ord.some((o) => o.startsWith('bot') || (o.startsWith('runde') && o.slice(5).includes('bot')));
  if (runde && bot) return true;
  // De eksakte navne med bot/runde i («Runde-Botten», «Bot») er dækket ovenfor.
  return false;
}

/**
 * Grundene til, at et fælles navn fejler den KOMMENDE validering (S2: pr.
 * ord). Tom liste = gyldigt. Dagens delstrengs-regel er IKKE en grund: den
 * har aldrig gjaldt fælles navne, og S2 afskaffer den også for spil-navne.
 * Se `kunDelstreng` for de navne, S2 frigiver.
 */
export function faellesNavnGrunde(navn) {
  const n = normaliserKaldenavn(navn);
  const grunde = [];
  if (n.length < KALDENAVN_MIN || n.length > FAELLES_NAVN_MAKS) grunde.push('laengde');
  const udenfor = udenForHvidliste(n);
  if (udenfor) grunde.push('hvidliste');
  const noegle = navneNoegle(n);
  if (!udenfor) {
    // Bogstavet tælles på navnet, ikke nøglen: nøglen folder 1 til l, så «12» får nøglen «l2».
    if (!/\p{L}/u.test(n)) grunde.push('bogstav');
    else if (noegle.length < KALDENAVN_MIN) grunde.push('noegle');
  }
  if (reserveretPrOrd(n)) grunde.push('reserveret');
  // «(» står uden for hvidlisten, men nævnes for sig: et navn med parentes kan efterligne skelt-formen «X (Y)».
  if (n.includes('(')) grunde.push('parentes');
  return grunde;
}

/** Ville KUN dagens delstrengs-regel afvise navnet («Bo Thomsen»)? Det er de navne, S2 frigiver. */
export function kunDelstreng(navn) {
  const n = normaliserKaldenavn(navn);
  return erReserveret(navneNoegle(n)) && !reserveretPrOrd(n);
}

// Homoglyffer: tegn uden for hvidlisten, der ligner et tilladt bogstav.
// KUN TIL SCANNEN — aldrig i navneNoegle (se toppen). Slås op på tegnet og
// derefter på dets lille bogstav, så store kyrilliske/græske bogstaver, der
// ligner deres små, ikke skal stå to gange.
const HOMOGLYFFER = {
  // kyrillisk
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ӏ: 'l', ԛ: 'q', ԝ: 'w', ү: 'y', һ: 'h', ɡ: 'g',
  // græsk (accenterne er væk efter NFD, så έ fanges som ε)
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ω: 'w',
  // store græske, der ligner et ANDET latinsk bogstav end deres lille
  Ζ: 'z', Η: 'h', Μ: 'm', Ν: 'n', Υ: 'y',
  // armensk
  օ: 'o', Օ: 'o', ս: 'u', ո: 'n', հ: 'h', ց: 'g', զ: 'q',
  // latinske varianter og små kapitæler
  ı: 'i', ɩ: 'i', ɪ: 'i', ʟ: 'l', ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ʜ: 'h', ᴊ: 'j', ᴋ: 'k', ᴍ: 'm',
  ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ɑ: 'a', ɒ: 'a',
};
// Tomme «bogstaver»: Hangul-fyld og blindskrift-blank er \p{L}/\p{So}, ikke \p{Cf}, og overlever derfor normaliseringen.
// (Alternation, ikke en tegnklasse: U+115F efterfulgt af U+1160 kan læses som ét sammensat tegn.)
const USYNLIGE = /\u115F|\u1160|\u3164|\uFFA0|\u2800|\u180E|\u17B4|\u17B5/gu;

/**
 * Nøglen med den udvidede fold: NFKC → uden tomme «bogstaver» → NFD (så
 * accenter på fremmede bogstaver skilles fra) → homoglyffer → latin, o +
 * skråstreg → ø, og til sidst navneNoegle.
 */
export function udvidetNoegle(s) {
  if (typeof s !== 'string') return '';
  const foldet = [...s.normalize('NFKC').replace(USYNLIGE, '').normalize('NFD')]
    .map((c) => HOMOGLYFFER[c] ?? HOMOGLYFFER[c.toLowerCase()] ?? c)
    .join('')
    .replace(/o\u0338/g, 'ø')
    .replace(/O\u0338/g, 'Ø');
  return navneNoegle(foldet);
}

/**
 * Den symmetriske C (planens C1), lokalt til scannen. I en gruppe med samme
 * nøgle deles rækkerne i K (eget kaldenavn med en anden nøgle end rækkens
 * fælles navn) og F (resten — også grænsetilfældet, hvor kaldenavnet har
 * samme nøgle som det fælles navn):
 *   K≥1, F≥1: K får «X (fælles navn hos personen)», F får «X (fælles navn)».
 *   K≥2, F=0: K får parentesen.
 *   K=0, F≥2: uændret, kun dublet.
 * Ingen række står ren i en blandet gruppe.
 */
export function skelnSymmetrisk(visninger) {
  const grupper = new Map();
  const erK = (v) => v.harKaldenavn && navneNoegle(v.faellesNavn) !== navneNoegle(v.navn);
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
    const f = g.antal - g.k;
    if (erK(v)) return { ...v, dublet, skelt: true, navn: `${v.navn} (${v.faellesNavn})` };
    if (g.k >= 1 && f >= 1) return { ...v, dublet, skelt: true, navn: `${v.navn} (${SKELT_FAELLES})` };
    return { ...v, dublet, skelt: false };
  });
}

const status = (u) => (typeof u?.status === 'string' && u.status ? u.status : 'ukendt');
const erMed = (p) => !!p && p.slettet !== true;

/**
 * @param {{users: Array<{uid:string}&object>,
 *          spil: Array<{id:string, navn?:string, players: Array<{uid:string}&object>, ligaer?: Array<{id:string, navn?:string}>}>}} data
 * @returns {object} rapporten — kun navngivne felter, aldrig hele dokumenter
 */
export function scanNavne({ users = [], spil = [] } = {}) {
  const brugere = new Map(users.map((u) => [u.uid, u]));

  // ── a ──
  const usersPrStatus = {};
  for (const u of users) usersPrStatus[status(u)] = (usersPrStatus[status(u)] || 0) + 1;
  const playersPrSpil = spil.map((s) => ({
    spil: s.id,
    navn: typeof s.navn === 'string' ? s.navn : null,
    players: s.players.length,
    ikkeSlettede: s.players.filter(erMed).length,
    medKaldenavn: s.players.filter((p) => erMed(p) && spilVisning(p, null).harKaldenavn).length,
  }));
  const playersIalt = playersPrSpil.reduce((sum, s) => sum + s.players, 0);
  const a = {
    users: users.length,
    usersPrStatus,
    spil: spil.length,
    playersIalt,
    playersPrSpil,
    // Læsningen, en global unikheds-scan koster pr. kald: alle users + alle players.
    laesningPrGlobalScan: users.length + playersIalt,
  };

  // Hvilke spil er hver uid ikke-slettet spiller i?
  const spilAf = new Map();
  for (const s of spil) {
    for (const p of s.players) {
      if (!erMed(p)) continue;
      if (!spilAf.has(p.uid)) spilAf.set(p.uid, []);
      spilAf.get(p.uid).push(s.id);
    }
  }
  const brugerInfo = (u) => ({
    uid: u.uid,
    displayName: faellesNavnAf(u, null),
    status: status(u),
    brugerSiden: somIso(u?.createdAt),
    spil: spilAf.get(u.uid) || [],
  });

  const medNavn = users.filter((u) => faellesNavnAf(u, null) != null);

  // ── b ──
  const b = [];
  const bFrigives = [];
  for (const u of medNavn) {
    const grunde = faellesNavnGrunde(u.displayName);
    if (grunde.length) b.push({ uid: u.uid, displayName: u.displayName, status: status(u), grunde, fremmede: fremmedeTegn(u.displayName) });
    if (kunDelstreng(u.displayName)) bFrigives.push({ uid: u.uid, displayName: u.displayName, status: status(u) });
  }

  // ── b' ── kun navne med tegn uden for hvidlisten, sammenlignet GLOBALT (S1):
  // mod alle andres fælles navne og mod alle gyldige kaldenavne i alle spil.
  const udvidetFaelles = medNavn.map((v) => ({ uid: v.uid, navn: v.displayName, n: udvidetNoegle(v.displayName) }));
  const udvidetKalde = [];
  for (const s of spil) {
    for (const p of s.players) {
      if (!erMed(p)) continue;
      const vis = spilVisning(p, null);
      if (vis.harKaldenavn) udvidetKalde.push({ uid: p.uid, navn: vis.navn, n: udvidetNoegle(vis.navn), hvor: `kaldenavn i ${s.id}` });
    }
  }
  const bMaerke = [];
  for (const u of medNavn) {
    const fremmede = fremmedeTegn(u.displayName);
    if (!fremmede.length) continue;
    const egen = udvidetNoegle(u.displayName);
    if (!egen) continue;
    const ligner = [
      ...udvidetFaelles.filter((v) => v.uid !== u.uid && v.n === egen).map((v) => ({ uid: v.uid, navn: v.navn, hvor: 'fælles navn' })),
      ...udvidetKalde.filter((v) => v.uid !== u.uid && v.n === egen).map((v) => ({ uid: v.uid, navn: v.navn, hvor: v.hvor })),
    ];
    if (ligner.length) bMaerke.push({ uid: u.uid, displayName: u.displayName, status: status(u), fremmede, ligner });
  }

  // ── c ──
  const c = {};
  for (const u of users) {
    if (faellesNavnAf(u, null) != null) continue;
    const st = status(u);
    if (!c[st]) c[st] = [];
    c[st].push(u.uid);
  }

  // ── d ── Afviste holder ikke navne (planens §5), så de tælles for sig.
  // Hver bruger står med «bruger siden» og sine spil, så ejeren kan se, hvem der kom først.
  const efterNoegle = new Map();
  for (const u of medNavn) {
    const n = navneNoegle(u.displayName);
    if (!n) continue;
    if (!efterNoegle.has(n)) efterNoegle.set(n, []);
    efterNoegle.get(n).push(brugerInfo(u));
  }
  const d = { grupper: [], medAfviste: [] };
  for (const [noegle, gruppe] of efterNoegle) {
    if (gruppe.length < 2) continue;
    const aktive = gruppe.filter((r) => r.status !== 'rejected');
    if (aktive.length >= 2) d.grupper.push({ noegle, users: aktive });
    if (aktive.length < gruppe.length) d.medAfviste.push({ noegle, users: gruppe });
  }

  // ── e og f ── pr. spil
  const e = [];
  const f = [];
  const fAfviste = [];
  for (const s of spil) {
    const spilNavn = typeof s.navn === 'string' ? s.navn : null;
    const ligaNavn = new Map((Array.isArray(s.ligaer) ? s.ligaer : []).map((l) => [l.id, typeof l.navn === 'string' ? l.navn : null]));
    const med = s.players.filter(erMed);
    const medUids = new Set(med.map((p) => p.uid));
    const raekker = med.map((p) => ({ uid: p.uid, ...spilVisning(p, brugere.get(p.uid), { fallback: 'Spiller' }) }));
    const iDag = new Map(skelnDubletter(raekker).map((v) => [v.uid, v.navn]));
    const efterC = new Map(skelnSymmetrisk(raekker).map((v) => [v.uid, v.navn]));
    const spiller = new Map(med.map((p) => [p.uid, p]));
    // «Nulstil spil-navn» findes kun på en række i en liga (GameLeagueMembersTab) — derfor står ligaerne med.
    const ligaerAf = (p) => (Array.isArray(p?.leagueIds) ? p.leagueIds : [])
      .filter((id) => typeof id === 'string')
      .map((id) => ({ id, navn: ligaNavn.get(id) ?? null }));
    const kaldenavnsholder = (uid) => {
      const p = spiller.get(uid);
      return { kaldenavnSatAt: somIso(p?.kaldenavnSatAt), ligaer: ligaerAf(p), forladt: p?.forladt === true };
    };

    for (const r of raekker) {
      if (!r.harKaldenavn) continue;
      const k = navneNoegle(r.navn);
      // e: en ANDEN ikke-slettet spiller i spillet har det fælles navn (sammenlignet på nøglen).
      for (const anden of raekker) {
        if (anden.uid === r.uid) continue;
        const dn = faellesNavnAf(brugere.get(anden.uid), null);
        if (dn == null || navneNoegle(dn) !== k) continue;
        e.push({
          spil: s.id,
          spilNavn,
          kaldenavn: { uid: r.uid, navn: r.navn, iDag: iDag.get(r.uid), efterC: efterC.get(r.uid), ...kaldenavnsholder(r.uid) },
          faellesNavn: { uid: anden.uid, navn: dn, iDag: iDag.get(anden.uid), efterC: efterC.get(anden.uid) },
        });
      }
      // f: en, der IKKE er med i spillet, har det fælles navn — en latent omvending.
      for (const u of medNavn) {
        if (medUids.has(u.uid) || navneNoegle(u.displayName) !== k) continue;
        const { kaldenavnSatAt, ligaer, forladt } = kaldenavnsholder(r.uid);
        const holder = brugere.get(r.uid);
        const fund = {
          spil: s.id,
          spilNavn,
          kaldenavn: r.navn,
          kaldenavnSatAt,
          spiller: {
            uid: r.uid,
            faellesNavn: faellesNavnAf(holder, null),
            status: status(holder),
            brugerSiden: somIso(holder?.createdAt),
            ligaer,
            forladt,
          },
          udenfor: { uid: u.uid, displayName: u.displayName, status: status(u), brugerSiden: somIso(u.createdAt) },
        };
        // Afviste holder ikke navne (planens §5): vist for sig, uden exit 2.
        (status(u) === 'rejected' ? fAfviste : f).push(fund);
      }
    }
  }

  return { a, b, bFrigives, bMaerke, c, d, e, f, fAfviste };
}

/** 2 ved fund i b', d, e eller f — ellers 0. Afviste (d.medAfviste, fAfviste) og b/c alene giver ikke exit 2. */
export function exitKode(r) {
  return r.bMaerke.length || r.d.grupper.length || r.e.length || r.f.length ? 2 : 0;
}

/**
 * Citér en streng til loggen: JSON-escaping (linjeskift, ANSI, «::»-kommandoer
 * i kolonne 0 er umulige) plus C1-tegn og linje-/afsnitsskilletegn, som
 * JSON.stringify lader stå.
 */
export function q(s) {
  return JSON.stringify(String(s ?? '')).replace(/[\u007f-\u009f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * Rapporten som tekstlinjer. Som standard UDEN navne (Actions-loggen er
 * offentlig — se toppen). `medNavne: true` tilføjer fælles navne, kaldenavne,
 * liga-navne, nøgler og visningerne; det er kun til en lokal kørsel.
 */
export function formaterRapport(r, projekt = '?', { medNavne = false } = {}) {
  const L = [];
  const N = (s) => (medNavne ? ` ${q(s)}` : '');
  const tid = (iso) => iso ?? 'ukendt';
  // Uden navne vises kodepunkterne kun for 1-2 forvekslingstegn: et navn i
  // ikke-latinsk skrift ville ellers kunne læses tegn for tegn (QC).
  const fremmed = (l) => (!l.length ? ''
    : (medNavne || l.length <= 2) ? `  fremmede tegn: ${l.join(' ')}` : `  fremmede tegn: ${l.length} forskellige`);
  // Liga-id'er vælges af klienten ved oprettelse — et id uden for [\w-] kunne
  // bære workflow-kommandoer eller et navn ind i den offentlige log (QC).
  const ligaId = (id) => (/^[\w-]+$/.test(String(id)) ? String(id) : (medNavne ? q(id) : 'ugyldigt-liga-id'));
  const ligaTekst = (ligaer) => (ligaer.length
    ? `ligaer: ${ligaer.map((l) => `${ligaId(l.id)}${medNavne && l.navn ? ` ${q(l.navn)}` : ''}`).join(', ')}`
    : 'INGEN liga — «Nulstil spil-navn» findes ikke for spilleren');
  const spilTekst = (id, navn) => `${id}${navn ? ` (${q(navn)})` : ''}`;
  const bruger = (x) => `${x.uid}${N(x.displayName)} (${x.status}, bruger siden ${tid(x.brugerSiden)}, spil: ${x.spil.join(', ') || 'ingen'})`;

  L.push(`Navne-scan, projekt ${projekt} (læs-kun)${medNavne ? ' — MED NAVNE, kun til lokal brug' : ''}`);
  if (!medNavne) {
    L.push('Navne er udeladt: Actions-loggen er offentlig. Den fulde rapport fås lokalt:');
    L.push('  SA=/sti/til/sa.json node scripts/scan-navne.mjs --med-navne');
  }
  L.push('');
  L.push(`(a) users: ${r.a.users} (${Object.entries(r.a.usersPrStatus).map(([k, v]) => `${k}=${v}`).join(', ') || 'ingen'})`);
  L.push(`    spil: ${r.a.spil}, players i alt: ${r.a.playersIalt}, læsning pr. global scan: ${r.a.laesningPrGlobalScan}`);
  for (const s of r.a.playersPrSpil) {
    L.push(`    ${spilTekst(s.spil, s.navn)}: ${s.players} players, ${s.ikkeSlettede} ikke-slettede, ${s.medKaldenavn} med kaldenavn`);
  }
  L.push('');
  L.push(`(b) fælles navne, der fejler den kommende validering (S2, pr. ord): ${r.b.length}`);
  for (const x of r.b) L.push(`    ${x.uid}${N(x.displayName)}  status=${x.status}  → ${x.grunde.join(', ')}${fremmed(x.fremmede)}`);
  if (r.b.some((x) => x.grunde.includes('hvidliste'))) {
    L.push('    Se også rækker med «hvidliste» efter med øjet: folden i (b\') kender ikke alle skrifter.');
  }
  L.push(`    frigives af S2 (kun dagens delstrengs-regel for spil-navne ville afvise dem; tælles ikke med): ${r.bFrigives.length}`);
  for (const x of r.bFrigives) L.push(`    ${x.uid}${N(x.displayName)}  status=${x.status}`);
  L.push('');
  L.push(`(b') MULIG FORFALSKNING (tegn uden for hvidlisten, ligner en andens navn): ${r.bMaerke.length}`);
  for (const x of r.bMaerke) {
    L.push(`    ${x.uid}${N(x.displayName)}  status=${x.status}${fremmed(x.fremmede)}`);
    L.push(`      ligner ${x.ligner.map((l) => `${l.uid}${N(l.navn)} (${l.hvor})`).join('; ')}`);
  }
  L.push('');
  const cAntal = Object.values(r.c).reduce((s, l) => s + l.length, 0);
  L.push(`(c) users uden fælles navn: ${cAntal}`);
  for (const [st, uids] of Object.entries(r.c)) L.push(`    ${st}: ${uids.length}  ${uids.join(', ')}`);
  L.push('');
  L.push(`(d) grupper med samme navnenøgle (uden afviste): ${r.d.grupper.length}`);
  r.d.grupper.forEach((g, i) => L.push(`    gruppe ${i + 1}${N(g.noegle)}: ${g.users.map(bruger).join('; ')}`));
  L.push(`    grupper, hvor en afvist indgår (holder ikke navne, giver ikke exit 2): ${r.d.medAfviste.length}`);
  r.d.medAfviste.forEach((g, i) => L.push(`    afvist-gruppe ${i + 1}${N(g.noegle)}: ${g.users.map(bruger).join('; ')}`));
  L.push('');
  L.push(`(e) kaldenavn = en anden spillers fælles navn i samme spil: ${r.e.length}`);
  for (const x of r.e) {
    const k = x.kaldenavn;
    L.push(`    ${spilTekst(x.spil, x.spilNavn)}: kaldenavn hos ${k.uid}${N(k.navn)} / fælles navn hos ${x.faellesNavn.uid}${N(x.faellesNavn.navn)}`);
    L.push(`      ${k.uid}: kaldenavnSatAt ${tid(k.kaldenavnSatAt)}, ${ligaTekst(k.ligaer)}${k.forladt ? ', HAR FORLADT spillet' : ''}`);
    if (medNavne) {
      L.push(`      i dag: ${q(k.iDag)} og ${q(x.faellesNavn.iDag)}  →  efter symmetrisk C: ${q(k.efterC)} og ${q(x.faellesNavn.efterC)}`);
    }
  }
  L.push('');
  const fLinjer = (x) => {
    const sp = x.spiller;
    L.push(`    ${spilTekst(x.spil, x.spilNavn)}: kaldenavn${N(x.kaldenavn)} hos ${sp.uid}${N(sp.faellesNavn)} (${sp.status}, bruger siden ${tid(sp.brugerSiden)}, kaldenavnSatAt ${tid(x.kaldenavnSatAt)})`);
    L.push(`      ${sp.uid}: ${ligaTekst(sp.ligaer)}${sp.forladt ? ', HAR FORLADT spillet' : ''}`);
    L.push(`      = fælles navn hos ${x.udenfor.uid}${N(x.udenfor.displayName)} (${x.udenfor.status}, bruger siden ${tid(x.udenfor.brugerSiden)})`);
  };
  L.push(`(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: ${r.f.length}`);
  r.f.forEach(fLinjer);
  L.push(`    heraf hos en afvist (holder ikke navne, giver ikke exit 2): ${r.fAfviste.length}`);
  r.fAfviste.forEach(fLinjer);
  L.push('');
  L.push('Handling efter S3 — ejeren afgør hvert fund; scriptet retter intet:');
  L.push('  (e)/(f): «Nulstil spil-navn» under Admin → 🧑‍🤝‍🧑 Liga-medlemmer, på spillerens række i en af ligaerne.');
  L.push('           Uden liga findes knappen ikke: så er det en særskilt opgave med tør-kørsel og ejerens ja.');
  L.push("  (b'):    Afvis brugeren under Admin → Brugere, eller ret navnet i konsollen.");
  L.push('  (d):     Eksisterende dubletter må stå (S1). Se efter, om én af dem er en efterligning.');
  L.push('');
  L.push(`Exit ${exitKode(r)}: ${exitKode(r) ? "fund i (b'), (d), (e) eller (f) — forelægges ejeren (S3)" : 'intet, der skal forelægges'}`);
  return L;
}
