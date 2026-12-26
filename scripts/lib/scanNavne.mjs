// ---------------------------------------------------------------------------
// scanNavne — REN optælling af navne i produktion (PR-0 i planen for det
// fælles navn). Ingen Firebase her: scripts/scan-navne.mjs læser users og
// games/*/players og giver dem til `scanNavne`, som returnerer en rapport.
//
// LÆS-ONLY. Funktionen skriver intet og returnerer kun det, rapporten viser.
//
// INGEN E-MAILS I RAPPORTEN. users-dokumenter kan stadig bære et ældre
// `email`-felt. Rapporten kopierer derfor aldrig et helt dokument, men kun de
// navngivne felter nedenfor (uid, displayName, status, kaldenavn, tidspunkter).
// Navne og uid'er må stå: det er ejerens egen drift-log i GitHub Actions.
// Testen (scripts/scan-navne.test.mjs) kræver, at en e-mail i et fixture
// ikke findes i hverken rapporten eller den formaterede tekst.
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
// Kategorierne (planens §2, PR-0):
//   a  antal users, spil og players pr. spil (grundlaget for læsetal og loft)
//   b  fælles navne, der fejler den kommende validering, med grund
//   b' fælles navne med tegn uden for hvidlisten, der med den udvidede fold
//      giver samme nøgle som en andens navn — MULIG FORFALSKNING
//   c  users uden fælles navn, fordelt på status
//   d  grupper af users med samme navneNoegle(displayName); afviste for sig
//   e  pr. spil: kaldenavn = en anden ikke-slettet spillers fælles navn
//   f  kaldenavn = fælles navn hos en, der IKKE er med i spillet (ubetinget)
// Exit 2 (se exitKode) ved fund i b', d, e eller f.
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

/** Millisekunder fra et tal, en Firestore-Timestamp eller en Date — ellers null. */
export function somMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (v && typeof v._seconds === 'number') return v._seconds * 1000;
  if (v && typeof v.seconds === 'number') return v.seconds * 1000;
  return null;
}
const somIso = (v) => {
  const ms = somMs(v);
  return ms == null ? null : new Date(ms).toISOString();
};

/**
 * Står der et tegn uden for hvidlisten? Hvidlisten testes med kaldenavnFejl
 * selv. Den tester længden FØR hvidlisten, og et fælles navn må være længere
 * end et kaldenavn. Derfor prøves navnet i stykker på højst 20 tegn med «xx»
 * foran: længde, bogstav og nøgle består da altid, og den første fejl, der
 * kan komme, er hvidlistens.
 */
export function udenForHvidliste(navn) {
  const n = normaliserKaldenavn(navn);
  const tegn = [...n];
  for (let i = 0; i < tegn.length; i += 20) {
    if (kaldenavnFejl(`xx${tegn.slice(i, i + 20).join('')}`) === BESKED_HVIDLISTE) return true;
  }
  return false;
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
 * Grundene til, at et fælles navn fejler den KOMMENDE validering. Tom liste =
 * gyldigt. «reserveret-delstreng» er dagens regel (erReserveret), som
 * «Bo Thomsen» rammer; «reserveret-pr-ord» er S2. Begge står, så ejeren kan
 * se, hvad S2 frigiver.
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
  if (erReserveret(noegle)) grunde.push('reserveret-delstreng');
  if (reserveretPrOrd(n)) grunde.push('reserveret-pr-ord');
  // «(» står uden for hvidlisten, men nævnes for sig: et navn med parentes kan efterligne skelt-formen «X (Y)».
  if (n.includes('(')) grunde.push('parentes');
  return grunde;
}

// Homoglyffer: tegn uden for hvidlisten, der ligner et tilladt bogstav.
// KUN TIL SCANNEN — aldrig i navneNoegle (se toppen).
const HOMOGLYFFER = {
  // kyrillisk
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ӏ: 'l', ԛ: 'q', ԝ: 'w', ү: 'y', һ: 'h', ɡ: 'g',
  А: 'a', В: 'b', Е: 'e', К: 'k', М: 'm', Н: 'h', О: 'o', Р: 'p', С: 'c', Т: 't', Х: 'x', І: 'i', Ј: 'j', Ѕ: 's', Ү: 'y',
  // græsk
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ω: 'w',
  Α: 'a', Β: 'b', Ε: 'e', Ζ: 'z', Η: 'h', Ι: 'i', Κ: 'k', Μ: 'm', Ν: 'n', Ο: 'o', Ρ: 'p', Τ: 't', Υ: 'y', Χ: 'x',
  // latinske varianter og små kapitæler
  ı: 'i', ɩ: 'i', ɪ: 'i', ʟ: 'l', ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ʜ: 'h', ᴊ: 'j', ᴋ: 'k', ᴍ: 'm',
  ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ɑ: 'a', ɒ: 'a',
};

/** Nøglen med den udvidede fold: homoglyffer → latin, o + skråstreg → ø, derefter navneNoegle. */
export function udvidetNoegle(s) {
  if (typeof s !== 'string') return '';
  const foldet = [...s.normalize('NFKC')]
    .map((c) => HOMOGLYFFER[c] ?? c)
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
 * @param {{users: Array<{uid:string}&object>, spil: Array<{id:string, navn?:string, players: Array<{uid:string}&object>}>}} data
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
      if (!spilAf.has(p.uid)) spilAf.set(p.uid, new Set());
      spilAf.get(p.uid).add(s.id);
    }
  }

  const medNavn = users.filter((u) => faellesNavnAf(u, null) != null);

  // ── b ──
  const b = medNavn
    .map((u) => ({ uid: u.uid, displayName: u.displayName, status: status(u), grunde: faellesNavnGrunde(u.displayName) }))
    .filter((r) => r.grunde.length > 0);

  // ── b' ── kun navne med tegn uden for hvidlisten
  const bMaerke = [];
  for (const u of medNavn) {
    if (!udenForHvidliste(u.displayName)) continue;
    const egen = udvidetNoegle(u.displayName);
    if (!egen) continue;
    const ligner = [];
    // Mod andres fælles navne — globalt (S1 = ét navnerum).
    for (const v of medNavn) {
      if (v.uid === u.uid) continue;
      if (udvidetNoegle(v.displayName) === egen) ligner.push({ uid: v.uid, navn: v.displayName, hvor: 'fælles navn' });
    }
    // Mod kaldenavne i de spil, u selv er med i (kun dér ses de sammen).
    for (const s of spil) {
      if (!spilAf.get(u.uid)?.has(s.id)) continue;
      for (const p of s.players) {
        if (p.uid === u.uid || !erMed(p) || typeof p.kaldenavn !== 'string') continue;
        if (udvidetNoegle(p.kaldenavn) === egen) ligner.push({ uid: p.uid, navn: p.kaldenavn, hvor: `kaldenavn i ${s.id}` });
      }
    }
    if (ligner.length) bMaerke.push({ uid: u.uid, displayName: u.displayName, status: status(u), ligner });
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
  const efterNoegle = new Map();
  for (const u of medNavn) {
    const n = navneNoegle(u.displayName);
    if (!n) continue;
    if (!efterNoegle.has(n)) efterNoegle.set(n, []);
    efterNoegle.get(n).push({ uid: u.uid, displayName: u.displayName, status: status(u) });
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
  for (const s of spil) {
    const med = s.players.filter(erMed);
    const medUids = new Set(med.map((p) => p.uid));
    const raekker = med.map((p) => ({ uid: p.uid, ...spilVisning(p, brugere.get(p.uid), { fallback: 'Spiller' }) }));
    const iDag = new Map(skelnDubletter(raekker).map((v) => [v.uid, v.navn]));
    const efterC = new Map(skelnSymmetrisk(raekker).map((v) => [v.uid, v.navn]));
    const spiller = new Map(med.map((p) => [p.uid, p]));

    for (const r of raekker) {
      if (!r.harKaldenavn) continue;
      const k = navneNoegle(r.navn);
      // e: en ANDEN ikke-slettet spiller i spillet har det fælles navn.
      for (const anden of raekker) {
        if (anden.uid === r.uid) continue;
        const dn = brugere.get(anden.uid)?.displayName;
        if (typeof dn !== 'string' || navneNoegle(dn) !== k) continue;
        e.push({
          spil: s.id,
          kaldenavn: { uid: r.uid, navn: r.navn, iDag: iDag.get(r.uid), efterC: efterC.get(r.uid) },
          faellesNavn: { uid: anden.uid, navn: dn, iDag: iDag.get(anden.uid), efterC: efterC.get(anden.uid) },
        });
      }
      // f: en, der IKKE er med i spillet, har det fælles navn — en latent omvending.
      for (const u of medNavn) {
        if (medUids.has(u.uid) || navneNoegle(u.displayName) !== k) continue;
        f.push({
          spil: s.id,
          kaldenavn: r.navn,
          spillerUid: r.uid,
          kaldenavnSatAt: somIso(spiller.get(r.uid)?.kaldenavnSatAt),
          udenforUid: u.uid,
          displayName: u.displayName,
          status: status(u),
          brugerSiden: somIso(u.createdAt),
        });
      }
    }
  }

  return { a, b, bMaerke, c, d, e, f };
}

/** 2 ved fund i b', d, e eller f — ellers 0. Afviste i d og b/c alene giver ikke exit 2. */
export function exitKode(r) {
  return r.bMaerke.length || r.d.grupper.length || r.e.length || r.f.length ? 2 : 0;
}

/** Rapporten som tekstlinjer til Actions-loggen. Kun felterne fra scanNavne — ingen e-mails. */
export function formaterRapport(r, projekt = '?') {
  const L = [];
  const q = (s) => JSON.stringify(s);
  L.push(`Navne-scan, projekt ${projekt} (læs-kun)`);
  L.push('');
  L.push(`(a) users: ${r.a.users} (${Object.entries(r.a.usersPrStatus).map(([k, v]) => `${k}=${v}`).join(', ') || 'ingen'})`);
  L.push(`    spil: ${r.a.spil}, players i alt: ${r.a.playersIalt}, læsning pr. global scan: ${r.a.laesningPrGlobalScan}`);
  for (const s of r.a.playersPrSpil) {
    L.push(`    ${s.spil}${s.navn ? ` (${s.navn})` : ''}: ${s.players} players, ${s.ikkeSlettede} ikke-slettede, ${s.medKaldenavn} med kaldenavn`);
  }
  L.push('');
  L.push(`(b) fælles navne, der fejler den kommende validering: ${r.b.length}`);
  for (const x of r.b) L.push(`    ${x.uid}  ${q(x.displayName)}  status=${x.status}  → ${x.grunde.join(', ')}`);
  L.push('');
  L.push(`(b') MULIG FORFALSKNING (tegn uden for hvidlisten, ligner en andens navn): ${r.bMaerke.length}`);
  for (const x of r.bMaerke) {
    L.push(`    ${x.uid}  ${q(x.displayName)}  status=${x.status}  ligner ${x.ligner.map((l) => `${l.uid} ${q(l.navn)} (${l.hvor})`).join('; ')}`);
  }
  L.push('');
  const cAntal = Object.values(r.c).reduce((s, l) => s + l.length, 0);
  L.push(`(c) users uden fælles navn: ${cAntal}`);
  for (const [st, uids] of Object.entries(r.c)) L.push(`    ${st}: ${uids.length}  ${uids.join(', ')}`);
  L.push('');
  L.push(`(d) grupper med samme navnenøgle (uden afviste): ${r.d.grupper.length}`);
  for (const g of r.d.grupper) L.push(`    ${g.noegle}: ${g.users.map((u) => `${u.uid} ${q(u.displayName)} (${u.status})`).join('; ')}`);
  L.push(`    grupper, hvor en afvist indgår (holder ikke navne, giver ikke exit 2): ${r.d.medAfviste.length}`);
  for (const g of r.d.medAfviste) L.push(`    ${g.noegle}: ${g.users.map((u) => `${u.uid} ${q(u.displayName)} (${u.status})`).join('; ')}`);
  L.push('');
  L.push(`(e) kaldenavn = en anden spillers fælles navn i samme spil: ${r.e.length}`);
  for (const x of r.e) {
    L.push(`    ${x.spil}: kaldenavn ${x.kaldenavn.uid} ${q(x.kaldenavn.navn)} / fælles navn ${x.faellesNavn.uid} ${q(x.faellesNavn.navn)}`);
    L.push(`      i dag: ${q(x.kaldenavn.iDag)} og ${q(x.faellesNavn.iDag)}  →  efter symmetrisk C: ${q(x.kaldenavn.efterC)} og ${q(x.faellesNavn.efterC)}`);
  }
  L.push('');
  L.push(`(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: ${r.f.length}`);
  for (const x of r.f) {
    L.push(`    ${x.spil}: ${q(x.kaldenavn)} hos ${x.spillerUid} (kaldenavnSatAt ${x.kaldenavnSatAt ?? 'ukendt'})`
      + `  =  fælles navn hos ${x.udenforUid} ${q(x.displayName)} (status=${x.status}, bruger siden ${x.brugerSiden ?? 'ukendt'})`);
  }
  L.push('');
  L.push(`Exit ${exitKode(r)}: ${exitKode(r) ? "fund i (b'), (d), (e) eller (f) — forelægges ejeren (S3)" : 'intet, der skal forelægges'}`);
  return L;
}
