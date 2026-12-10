'use strict';
// ---------------------------------------------------------------------------
// functions-platform/faseForslag.js — «📋 Hent fra EHF» i 📥-panelet
// (Admin → 🗓️ Spil-tidsplan → 📥 Læg næste fases kampe ind).
//
// HVAD DEN GØR. Oversætter kildens kampe for næste fase til RÆKKER i
// formularen — {dato, tid (dansk tid), hjemme, ude} — som admin så sender
// gennem den eksisterende tør-kørsel (faseKampe.js planFaseKampe, V1-V12) og
// opretter. Denne kerne SKRIVER INTET og har ingen egen opret-vej: den eneste
// vej ind i matches er stadig opretFaseKampeCore med tør-kørslens aftryk.
//
// MELDINGER FREM FOR UDFYLDNING. Alt, kernen ikke kan stå inde for, bliver en
// melding i panelet i stedet for en række:
//   - EHF har ikke holdene endnu (samlet pr. fase),
//   - EHF's fasenavn for id'et er et andet end det pinnede (QC, blokerende:
//     et 5.-plads-svar under et semifinale-id giver aldrig en række),
//   - en landekode, spillet ikke har (vist kun, hvis den ligner en kode),
//   - en dato uden for fasen, eller en dag, der er gået i gang,
//   - en knockout-fase, der allerede rummer en kamp, som ikke er en af EHF's
//     MED SAMME MÆRKE (QC, blokerende; QC B1c): så foreslås INTET i fasen.
//     En kamp om 5. pladsen, der er lagt ind UMÆRKET (eller en semifinale
//     mærket som 5.-pladsen), ville ellers stå i fasen med kildens kampe oven
//     i, og 🏆 Semifinalisterne blive skrevet med forkerte hold.
// KAMPEN OM 5. PLADSEN (063) foreslås MED MÆRKET (`placeringskamp: 5` på
// rækken) — kildens mærke, ikke et menneskes (ehfKampe.js).
// En PLADSHOLDERTID (00:00, ehf.erPladsholderTid) giver en række med holdene
// og TOM tid (QC bør): «Vis» er slået fra, til tiden er tastet, og serveren
// afviser en tom tid (gyldigTid).
//
// HJEMME/UDE er kildens: facit og live slår kampen op på dokument-id'et
// r{dag}-{hjemme}-{ude} i kildens retning.
// ---------------------------------------------------------------------------

const { forventerFaseKampe } = require('./facit');
const {
  faseFor, rundeForDato, kbhDato, kortDato, rundeEtiket, erPlaceringskamp, placeringTekst,
} = require('./faser');
const {
  dageStatus, kampId, kbhKlokke, visTid, hentSpil, fejl,
} = require('./faseKampe');
const { erPladsholderTid } = require('./ehf');

const parNoegle = (a, b) => [a, b].sort().join('|');
/** Parret OG mærket: en kamp er kildens, når begge passer (QC B1c). */
const kampNoegle = (a, b, placering) => `${parNoegle(a, b)}#${placering ?? ''}`;
const antalKampe = (n) => (n === 1 ? '1 kamp' : `${n} kampe`);

/**
 * «2 kampe» — eller «2 kampe + kampen om 5. pladsen», når rækkerne rummer en
 * placeringskamp (QC kan: aldrig «3 kampe» om semifinalernes runde).
 */
function antalRaekker(raekker) {
  const pladser = raekker.filter((r) => r.placeringskamp != null).map((r) => placeringTekst(r.placeringskamp));
  const n = raekker.length - pladser.length;
  if (!pladser.length) return antalKampe(n);
  return [...(n ? [antalKampe(n)] : []), ...pladser].join(' + ');
}

/** «Rumænien–Tyskland» — med «(kampen om 5. pladsen)», når kampen er mærket. */
function visKamp(home, away, placering) {
  return `${home}–${away}${placering != null ? ` (${placeringTekst(placering)})` : ''}`;
}

/**
 * En kode fra kilden vises kun, når den ligner en landekode (aldrig rå markup)
 * — med artiklen, så sætningen også holder for en kode, der ikke kan vises.
 */
function visKode(k) {
  return typeof k === 'string' && /^[A-Z]{2,4}$/.test(k) ? `koden «${k}»` : 'en kode, der ikke kan vises,';
}

/** Et fasenavn fra kilden vises kun, når det er pænt (bogstaver, tal, mellemrum, / - .). */
function visFaseNavn(n) {
  return typeof n === 'string' && /^[\p{L}\d /.-]{1,40}$/u.test(n) ? `«${n}»` : 'en anden fase';
}

/**
 * hbKode → hold, kun for koder, der står på PRÆCIS ét hold (V2's krav — en
 * tvetydig kode giver intet forslag; tør-kørslen ville afvise den alligevel).
 */
function kodeOpslag(game) {
  const tal = new Map();
  const hold = new Map();
  for (const t of Array.isArray(game?.teams) ? game.teams : []) {
    if (!t || typeof t.name !== 'string' || typeof t.hbKode !== 'string') continue;
    tal.set(t.hbKode, (tal.get(t.hbKode) || 0) + 1);
    hold.set(t.hbKode, t);
  }
  for (const [k, n] of tal) if (n > 1) hold.delete(k);
  return hold;
}

/**
 * Kildens kampe → formularrækker og meldinger. Rent; skriver intet.
 *
 * @param {object} game  spil-dokumentet (med id)
 * @param {Array<object>} matches  spillets kampe (med id)
 * @param {{kilde:string, kampe:Array<object>, udeladt?:string[]}} raa  provider.hentFaseKampe
 * @param {number} nowMs
 * @returns {{kilde:string, forslag:Array<{dato:string, tid:string, hjemme:string, ude:string,
 *   kampId:string, ehfId:string, etiket:string, tidMangler:boolean, placeringskamp?:number}>,
 *   meldinger:string[]}}
 */
function foreslaaFaseKampe(game, matches, raa, nowMs) {
  const kilde = typeof raa?.kilde === 'string' ? raa.kilde : 'kilden';
  const koder = kodeOpslag(game);
  const alle = (matches || []).filter(Boolean);
  const aaben = new Map(dageStatus(game, alle, nowMs).map((d) => [d.runde, d.aaben]));
  const forslag = [];
  const meldinger = [];

  // Pr. fase, i kildens rækkefølge.
  const prFase = new Map();
  for (const r of Array.isArray(raa?.kampe) ? raa.kampe : []) {
    if (!r || typeof r.fase !== 'string') continue;
    if (!prFase.has(r.fase)) prFase.set(r.fase, []);
    prFase.get(r.fase).push(r);
  }

  for (const [faseNavn, raekker] of prFase) {
    const kal = (game.faser || []).find((f) => f.navn === faseNavn);
    const fase = kal ? faseFor(game, kal.fra) : null;
    if (!fase) {
      meldinger.push(`Fasen «${faseNavn}» står ikke i spillets kalender — dens kampe hentes ikke. Tal med udvikleren.`);
      continue;
    }
    const bestemt = fase.bestemt;
    const lille = bestemt.toLowerCase();
    const eksisterende = alle.filter((m) => Number(m.round) >= fase.fra && Number(m.round) <= fase.til);
    const fasensMeldinger = [];
    const mangler = [];
    const tomme = [];
    const kandidater = [];

    for (const r of raekker) {
      if (r.fejl) {
        fasensMeldinger.push(`${kilde} svarede ikke for kamp-id ${r.ehfId} (${r.fejl}). Prøv igen om lidt, eller tast kampen i hånden.`);
        continue;
      }
      if (r.tom) { tomme.push(r); continue; }
      // Id'ets ANDEN vagt: fasenavnet er pinnet pr. id. Fail-closed.
      if (r.faseNavn !== r.ehfFase) {
        fasensMeldinger.push(`Kamp-id ${r.ehfId} er hos ${kilde} ${visFaseNavn(r.faseNavn)}, ikke «${r.ehfFase}» — den hentes ikke (${kilde} kan have nummereret om). Tal med udvikleren.`);
        continue;
      }
      if (!r.h || !r.a) { mangler.push(r); continue; }
      const hjemme = koder.get(r.h);
      const ude = koder.get(r.a);
      if (!hjemme || !ude) {
        const kode = hjemme ? r.a : r.h;
        fasensMeldinger.push(`${kilde}: ${visKode(kode)} står ikke i spillets holdliste — en kamp i ${lille} hentes ikke. Tast den i hånden.`);
        continue;
      }
      kandidater.push({ r, hjemme, ude });
    }

    // QC (blokerende): en knockout-fase med en kamp, der ikke er en af
    // kildens — par OG mærke (QC B1c) — får INGEN forslag. En umærket
    // 5.-plads-kamp (eller en semi mærket som 5.-pladsen) ville ellers
    // forfalske 🏆 Semifinalisterne.
    if (fase.knockout) {
      const kildens = new Set(kandidater.map((k) => kampNoegle(k.hjemme.name, k.ude.name, k.r.placeringskamp)));
      const fremmede = eksisterende.filter((m) => !kildens.has(kampNoegle(m.home, m.away, m.placeringskamp)));
      if (fremmede.length) {
        meldinger.push(`${bestemt} indeholder allerede ${fremmede.map((m) => visKamp(m.home, m.away, erPlaceringskamp(m) ? m.placeringskamp : null)).join(' og ')}, som ikke er en af ${kilde}'s kampe i ${lille} — eller er markeret anderledes end hos ${kilde} (semifinale eller placeringskamp). Læg ingen kampe ind i ${lille}, før det er rettet — tal med udvikleren.`);
        continue;
      }
    }

    if (mangler.length) {
      const tider = mangler.filter((r) => Number.isFinite(r.ms) && !erPladsholderTid(r.ms));
      fasensMeldinger.push(tider.length === mangler.length
        ? `${bestemt}: ${kilde} har tiderne (${tider.map((r) => visTid(r.ms)).join(' og ')}), men endnu ikke holdene (${antalRaekker(mangler)}).`
        : `${bestemt} har endnu ikke hold hos ${kilde} (${antalRaekker(mangler)}).`);
    }
    if (tomme.length) fasensMeldinger.push(`${bestemt}: ${antalRaekker(tomme)} findes endnu ikke hos ${kilde} (tomt svar).`);

    let allerede = 0;
    for (const { r, hjemme, ude } of kandidater) {
      const par = visKamp(hjemme.name, ude.name, r.placeringskamp);
      if (eksisterende.some((m) => parNoegle(m.home, m.away) === parNoegle(hjemme.name, ude.name))) {
        allerede += 1;
        continue;
      }
      if (!Number.isFinite(r.ms)) {
        fasensMeldinger.push(`${kilde} har holdene ${par}, men ingen dato — tast kampen fra kampprogrammet.`);
        continue;
      }
      const dato = kbhDato(r.ms);
      const runde = rundeForDato(game, dato);
      if (runde == null || faseFor(game, runde)?.navn !== fase.navn) {
        fasensMeldinger.push(`${kilde} siger ${kortDato(r.ms)} for ${par}, som ikke er en dag i ${lille} — den hentes ikke.`);
        continue;
      }
      if (aaben.get(runde) !== true) {
        fasensMeldinger.push(`${par} (${kortDato(r.ms)}) kan ikke lægges ind længere: ${rundeEtiket(game, runde)} er gået i gang.`);
        continue;
      }
      const pladsholder = erPladsholderTid(r.ms);
      if (pladsholder) {
        fasensMeldinger.push(`${kilde} har holdene ${par}, men endnu ikke tiden — rækken er udfyldt uden tid. Tast den fra kampprogrammet.`);
      }
      forslag.push({
        dato,
        tid: pladsholder ? '' : kbhKlokke(r.ms),
        hjemme: hjemme.name,
        ude: ude.name,
        kampId: kampId(runde, hjemme, ude),
        ehfId: r.ehfId,
        etiket: rundeEtiket(game, runde),
        tidMangler: pladsholder,
        // Kildens mærke — kun på en placeringskamp (serveren validerer det, V13).
        ...(r.placeringskamp != null ? { placeringskamp: r.placeringskamp } : {}),
      });
    }
    if (allerede) fasensMeldinger.push(`${bestemt}: ${antalKampe(allerede)} fra ${kilde} er allerede lagt ind.`);
    meldinger.push(...fasensMeldinger);
  }
  for (const t of Array.isArray(raa?.udeladt) ? raa.udeladt : []) if (typeof t === 'string') meldinger.push(t);
  forslag.sort((a, b) => (a.dato + (a.tid || '99:99')).localeCompare(b.dato + (b.tid || '99:99')));
  return { kilde, forslag, meldinger };
}

/**
 * Kernen bag callablen hentFaseKampeFraKilde. Læser spillet og kampene,
 * spørger kilden om de faser, der har ÅBNE dage, der mangler kampe, og
 * oversætter. SKRIVER INTET (bevist med en db-attrap, hvis skrive-metoder
 * kaster). Admin-gaten (requireAdmin) sidder i callablen.
 *
 * GATEN SIDDER PÅ SPILLET (QC bør): kun et spil, hvis provider har et
 * fase-katalog for netop dette spil-id, kan hente.
 *
 * @param {object} db
 * @param {{gameId:string, nowMs?:number, synced:Array<object>, providers:object, fetchFn?:Function}} args
 */
async function hentFaseForslagCore(db, {
  gameId, nowMs = Date.now(), synced, providers, fetchFn = globalThis.fetch,
} = {}) {
  const { game, matches } = await hentSpil(db, gameId);
  if (!forventerFaseKampe(game)) {
    throw fejl('failed-precondition', `«${game.name || gameId}» kan ikke få kampe lagt ind her: det skal være et åbent eller igangværende kampspil med en gyldig fasekalender.`);
  }
  const g = (synced || []).find((x) => x.gameId === game.id);
  // Én vagt: et provider-navn, der rammer en prototype-nøgle ('constructor',
  // '__proto__'), har ingen faseKatalog-funktion og afvises af typeof-tjekket
  // (testen binder det) — en ekstra hasOwn-vagt kunne fjernes med grøn suite.
  const provider = g && providers ? providers[g.provider] : null;
  const katalog = provider && typeof provider.faseKatalog === 'function' ? provider.faseKatalog(game.id) : null;
  if (!katalog || typeof provider.hentFaseKampe !== 'function') {
    throw fejl('failed-precondition', `«${game.name || gameId}» har ingen kilde, næste fases kampe kan hentes fra — læg dem ind i hånden.`);
  }
  const faser = [...new Set(dageStatus(game, matches, nowMs)
    .filter((d) => d.aaben && d.har < d.forventet).map((d) => d.fase.navn))];
  if (!faser.length) {
    return { kilde: katalog.kilde, faser, forslag: [], meldinger: ['Ingen dage mangler kampe — der er intet at hente.'] };
  }
  let raa;
  try {
    raa = await provider.hentFaseKampe(g.sync, fetchFn, game.id, faser, nowMs);
  } catch (err) {
    throw fejl('failed-precondition', `${katalog.kilde} svarede ikke (${String(err?.message || err).slice(0, 200)}). Prøv igen om lidt — eller læg kampene ind i hånden.`);
  }
  return { faser, ...foreslaaFaseKampe(game, matches, raa, nowMs) };
}

module.exports = { foreslaaFaseKampe, hentFaseForslagCore, kodeOpslag };
