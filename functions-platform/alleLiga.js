// functions-platform/alleLiga.js — LIGAEN FOR ALLE: hvert spil har én liga,
// alle nye deltagere meldes ind i automatisk.
//
// SPEJL af src/lib/alleLiga.js. De to filer skal følges ad (CLAUDE.md), og
// pariteten er testdækket i alleLiga.test.js — også at id'et står i
// firestore.rules' regelgrene.
//
// EJERENS KRAV (2/1 2027): «en generel liga, så når man tilmelder sig et spil,
// er man automatisk med i en liga for alle». Tre bindende svar: (1) ALLE spil
// får den, også fremtidige, uden at nogen slår den til — derfor intet
// opt-out-felt på spillet; (2) de allerede tilmeldte meldes ind ved en
// bagfyldning, ejeren selv trykker på; (3) man MÅ forlade den som enhver liga.
//
// IDENTITETEN ER DOKUMENT-ID'ET `alle` (games/{g}/leagues/alle) — ingen
// markør-felt, for to kendetegn ville være to sandheder. Reglerne ser
// `leagueId`, klienten `l.id`, serveren `event.params.leagueId`. Gate ALDRIG
// på navnet: en spiller kan oprette en almindelig liga, der hedder «Alle i
// spillet» (Security).
//
// LIGAEN HAR INGEN EJER OG INGEN KODE (ownerUid: null, code: null — skrevet
// EKSPLICIT af serveren; et manglende felt giver en evalueringsfejl i
// forlad-grenen, og så kan ingen forlade ligaen). Derfor kan ingen klient
// omdøbe, slette, sætte startrunde, oprette liga-spørgsmål eller indløse en
// kode til den (firestore.rules).
//
// EVNEN (harAlleLiga) — ÉN gate for alle flader, der afhænger af ligaen:
//   server: alleLigaVedTilmeldingCore (triggeren), meldAlleIndCore (knappen
//           «👥 Meld alle ind i «Alle i spillet»»), gameLeagues.js;
//   klient: Deltag-kortets løfte (GamePage), Stillingens og Ligaer-fanens
//           tom-tilstand og knappen «Meld mig ind igen», Forlad-dialogen,
//           Forladt-kortet, admin-kortet AlleLigaKort, hjælpesiden og guiden
//           (alleLigaTekst.js).
// Identiteten (erAlleLiga) — ligaens egne flader: kortets badge og tekst,
// skjult kode-række, skjulte liga-spørgsmål, læse-only væg, sortering (sidst),
// «eneste liga» i Stillingen og Tip-fanens facit (ligaFelt.js), kontaktlisten
// i Beskeder (contactLeagues.js), liga-invitationen i Send mail (BroadcastTab)
// og liga-kopien, der aldrig kopierer en forgængers liga for alle
// (gameLeagues.hentLigaKopiGrundlag).
//
// EVNEN ER SAND FOR ETHVERT SPIL, DER FINDES OG IKKE ER AFSLUTTET. Et manglende
// spil-dokument er false: players-create har ingen spil-gate, så en spiller
// kan oprette games/<vilkårligt id>/players/{mig} — triggeren må ikke oprette
// en liga dér (Security). Et afsluttet spil er false (D5): et joinGame i et
// afsluttet spil ville ellers åbne hele den historiske stilling og alle tips.

/** Ligaens faste dokument-id i games/{g}/leagues. */
const ALLE_LIGA_ID = 'alle';

/** Navnet, serveren skriver ved oprettelsen (D4: alle visninger står inde i ét spil). */
const ALLE_LIGA_NAVN = 'Alle i spillet';

/**
 * Har spillet en liga for alle? Sand for ethvert spil-dokument, der ikke er
 * afsluttet. Et manglende dokument (null/undefined), en streng, et array eller
 * status 'finished' er false.
 * @param {object|null|undefined} game  spil-dokumentets data
 * @returns {boolean}
 */
function harAlleLiga(game) {
  return !!game && typeof game === 'object' && !Array.isArray(game) && game.status !== 'finished';
}

/**
 * Er dette liga-id ligaen for alle? Kun det eksakte id — aldrig navnet.
 * @param {*} id
 * @returns {boolean}
 */
function erAlleLiga(id) {
  return id === ALLE_LIGA_ID;
}

module.exports = { ALLE_LIGA_ID, ALLE_LIGA_NAVN, harAlleLiga, erAlleLiga };
