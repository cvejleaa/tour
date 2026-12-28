// functions-platform/ligaKopi.js — KAN SPILLET ARVE LIGAER FRA ET FORRIGE SPIL?
//
// SPEJL af src/lib/ligaKopi.js. De to filer skal følges ad (CLAUDE.md), og
// pariteten er testdækket i ligaKopi.test.js.
//
// Serveren er eneste autoritet: kopierLigaerCore og ligaKopiVedTilmelding
// (gameLeagues.js) gater på denne helper; fladen gater sine tekster og sin
// knap på den samme, så fladen aldrig lover en kopi, serveren ikke laver.
//
// EVNEN ER `forgaenger` PÅ SPIL-DOKUMENTET (scripts/games.mjs — PL-foråret
// peger på efteråret). Den er DATA, ikke en proxy: knappen «🔁 Kopiér ligaerne»
// (Admin → 🧑‍🤝‍🧑 Liga-medlemmer OG forårets række under Admin → 🗓️
// Spil-tidsplan — samme kort, hvor admin også vælger, hvilke ligaer der
// kopieres), triggeren, der melder en ny spiller ind i sine gamle VALGTE
// ligaers kopier (ligaKopiVedTilmelding), og teksterne, der siger, at
// ligaerne kan følge med (Deltag-kortet, Ligaer-fanens tom-tilstand,
// invitationen), gater ALLE på denne ene helper. Evnen siger kun, at spillet
// KAN arve ligaer; hvilke det arver, er admins valg (games/{g}/ligaKopiValg,
// server-only — gameLeagues.ligaKopiPlan). En gate på navnet, sæsonen
// eller puljen ville knække tavst, den dag de skilles fra evnen (CLAUDE.md:
// «En gate skal teste evnen, ikke en nabo-egenskab»).
//
// Serveren læser kilden fra spil-dokumentet — aldrig fra klienten — så ingen
// kan pege kopien mod et vilkårligt spil.

/**
 * Har spillet et forrige spil, hvis ligaer følger med? Kun en ikke-tom streng
 * tæller: et tal, et objekt eller en tom streng er ingen forgænger.
 * @param {object|null|undefined} game  spil-dokumentets data
 * @returns {boolean}
 */
function harLigaKopi(game) {
  return typeof game?.forgaenger === 'string' && game.forgaenger.trim() !== '';
}

module.exports = { harLigaKopi };
