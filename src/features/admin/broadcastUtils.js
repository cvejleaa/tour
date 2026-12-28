/**
 * Hjælpere til "Send mail"-fanen. Rene funktioner — nemme at teste.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Parser en fritekst-liste af modtagere (adskilt af komma, semikolon, mellemrum
 * eller linjeskift) til gyldige/ugyldige adresser. Dedupliker uafhængigt af
 * store/små bogstaver, og bevarer rækkefølgen.
 * @param {string} text
 * @returns {{ valid: string[], invalid: string[] }}
 */
export function parseRecipients(text) {
  const parts = String(text || '').split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const valid = [];
  const invalid = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (EMAIL_RE.test(p)) valid.push(p); else invalid.push(p);
  }
  return { valid, invalid };
}

/**
 * Må brugeren få post ad «deltagerne»-vejene? Godkendt OG med ÉN gyldig
 * adresse. ÉT prædikat for «🎯 Indsæt deltagerne», «➕ Indsæt ALLE
 * godkendte» og invitationen til et spils forgængers deltagere, så knapperne
 * ikke kan drive fra hinanden: en spærret (pending/rejected) bruger får ikke
 * post, bare fordi han står i en deltagerliste.
 *
 * HELE strengen skal være én adresse (Security på 20cda8b, bekræftet i
 * emulatoren): reglerne for userContacts validerer ikke e-mailen, så en
 * spiller kan skrive «mig@x.dk offer1@y.dk, offer2@z.dk» på sin egen kontakt.
 * Listen samles med linjeskift i modtagerfeltet, og parseRecipients splitter
 * igen på mellemrum/komma/semikolon — én person blev til tre modtagere af
 * platformens mail. En ugyldig adresse står i stedet under «ingen gyldig
 * e-mail» med navn.
 * @param {{status?:string, email?:string}|null|undefined} u
 */
export function godkendtMedMail(u) {
  return u?.status === 'approved' && typeof u?.email === 'string' && EMAIL_RE.test(u.email);
}

/** Navnet, admin dømmer personen på — aldrig tomt. */
function navnAf(u, uid) {
  return u?.displayName || u?.email || uid;
}

/**
 * MODTAGERKREDSEN for «Inviter deltagerne fra {forgænger} til {spil}»:
 * forgængerens AKTIVE deltagere minus dem, der allerede er med i spillet,
 * minus dem, der har forladt spillet (hun valgte at gå — samme princip som
 * liga-kopien), minus dem, der ikke er godkendt eller ikke har en adresse, og
 * — som standard — minus dem, der har frabedt sig mails (`emailOptOut`).
 *
 * Hver udeladelse returneres med NAVN, så ejeren kan dømme personerne, ikke
 * tællingen (QC + Spilfører). `medFravalgt` tager dem med `emailOptOut` med
 * alligevel (ejerens klik «Tag dem med»).
 *
 * `klar === false` (en af kilderne indlæser endnu eller fejlede) giver INGEN
 * modtagere: et halvt billede gætter aldrig en kreds — «0 i spillet» ville
 * ellers invitere alle, også dem, der er med.
 *
 * Ren funktion — mutationstestet (BroadcastTabForgaenger.test.jsx +
 * broadcastUtils.test.js).
 * @returns {{ emails: string[], modtagere: Array<{uid:string,navn:string,email:string}>,
 *   udeladt: { alleredeMed: Array, forladtSpillet: Array, ukendt: Array, ikkeGodkendt: Array, udenMail: Array, fravalgtMail: Array } }}
 */
export function forgaengerModtagere({
  forgaengerUids = [], spilUids = [], spilForladteUids = [], users = [], klar = false, medFravalgt = false,
} = {}) {
  const udeladt = { alleredeMed: [], forladtSpillet: [], ukendt: [], ikkeGodkendt: [], udenMail: [], fravalgtMail: [] };
  const tom = { emails: [], modtagere: [], udeladt };
  if (klar !== true) return tom;
  const iSpillet = new Set(spilUids);
  const forladt = new Set(spilForladteUids);
  const brugere = new Map(users.map((u) => [u.id, u]));
  const modtagere = [];
  const set = new Set();
  for (const uid of forgaengerUids) {
    if (set.has(uid)) continue;
    set.add(uid);
    const u = brugere.get(uid);
    const person = { uid, navn: navnAf(u, uid) };
    if (iSpillet.has(uid)) udeladt.alleredeMed.push(person);
    else if (forladt.has(uid)) udeladt.forladtSpillet.push(person);
    else if (!u) udeladt.ukendt.push(person);
    else if (!godkendtMedMail(u)) (u.status !== 'approved' ? udeladt.ikkeGodkendt : udeladt.udenMail).push(person);
    else if (u.emailOptOut === true && !medFravalgt) udeladt.fravalgtMail.push({ ...person, email: u.email });
    else modtagere.push({ ...person, email: u.email });
  }
  return { emails: modtagere.map((m) => m.email), modtagere, udeladt };
}

/** «PL forår» (shortName) eller det fulde navn. */
function kortNavn(g) {
  return (typeof g?.shortName === 'string' && g.shortName) || g?.name || 'spillet';
}

/**
 * Standard-EMNE for invitationen til et spils forgængers deltagere — kun
 * udfyldt, når feltet er tomt. Ingen dato: heroen henter selv «Første kamp»
 * af kampene, og en dato her ville være et spejl, der kan lyve.
 */
export function invitationsEmne(spil) {
  return `${spil?.emoji ? `${spil.emoji} ` : ''}${kortNavn(spil)} er åbent — meld dig til igen`;
}

/**
 * Standard-INTRO (kun når feltet er tomt). Siger det, modtageren skal vide:
 * det er et NYT spil, alle starter på 0, og hun skal selv melde sig til —
 * liga-kopien melder ingen ind i spillet. «er spillet færdigt» kun, når
 * forgængeren faktisk ER afsluttet (status), ellers «er snart»: invitationen
 * går typisk ud, før forgængerens sidste runde er afgjort.
 */
export function invitationsIntro(spil, forgaenger) {
  const faerdig = forgaenger?.status === 'finished' ? 'er spillet færdigt' : 'er snart spillet færdigt';
  return `${kortNavn(forgaenger)} ${faerdig}. ${kortNavn(spil)} er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.`;
}
