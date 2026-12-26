'use strict';

// Ryk-mailen til spillere, der mangler pulje-tippet.
//
// TRUKKET UD AF CALLABLE'EN (gamePuljeStatus i index.js), fordi teksten stod
// inline uden test og lovede «sæsonens bonusspørgsmål … sæsonafslutningen» i
// alle spil — også i en turnering, hvor puljen («semifinalisterne») afgøres
// midt i turneringen, når semifinalerne er lagt ind. Ordene kommer nu fra
// samme kilde som resten af appen (`rundeOrdene` i faser.js), så en liga
// læser byte for byte som før, og en turnering siger «turneringens».

const { rundeOrdene } = require('./faser');
const { aktiveSpillere } = require('./forladSpil');
const { visningsKort, spillerKort } = require('./spilProfil');
const { beggeNavne, umaerketNavn } = require('./spilNavn');

/**
 * Rækkerne i admins pulje-status (gamePuljeStatus) — REN, så navnene kan
 * testes uden callablen. Hver række bærer TO navne:
 *  - `name`: begge navne til admin («Tipkongen (Anders J.)»), så admin kan
 *    se, hvem der gemmer sig bag et spil-navn;
 *  - `spilNavn`: navnet I SPILLET til ryk-mailen — den går til spilleren
 *    selv og handler om ét spil (ejerens beslutning: spil-navnet overalt i
 *    spillet, også i mails om det). UDEN dublet-parentesen (umaerketNavn):
 *    mailen tiltaler modtageren selv.
 * Forladte spillere får ingen rykker og tæller ikke med (aktiveSpillere).
 * @param {{playersDocs:Array, usersDocs:Array, hasPulje:Set<string>}} o
 * @returns {{tipped:Array<{uid:string,name:string,spilNavn:string}>, missing:Array<{uid:string,name:string,spilNavn:string}>}}
 */
function puljeStatusRaekker({ playersDocs, usersDocs, hasPulje }) {
  const aktive = aktiveSpillere(playersDocs);
  const visning = visningsKort(
    aktive.map((d) => d.id),
    spillerKort(playersDocs),
    new Map((usersDocs || []).map((d) => [d.id, d.data()])),
    { fallback: 'Spiller' },
  );
  const tipped = [];
  const missing = [];
  for (const p of aktive) {
    const v = visning.get(p.id);
    const row = { uid: p.id, name: beggeNavne(v) || 'Spiller', spilNavn: umaerketNavn(v) || 'Spiller' };
    (hasPulje.has(p.id) ? tipped : missing).push(row);
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'da');
  tipped.sort(byName); missing.sort(byName);
  return { tipped, missing };
}

/**
 * @param {object} p
 * @param {string} p.navn          modtagerens visningsnavn (uescapet)
 * @param {string} p.gameName      spillets navn (uescapet)
 * @param {string|null} p.deadlineTxt  formateret deadline, eller null
 * @param {object} p.game          spil-dokumentet (til ordene)
 * @param {object} p.konfig        puljeKonfig(game)
 * @param {string} p.appUrl
 * @param {(s: string) => string} p.escapeHtml
 * @returns {{subject: string, html: string}}
 */
function puljeRykMail({ navn, gameName, deadlineTxt, game, konfig, appUrl, escapeHtml }) {
  const o = rundeOrdene(game);
  // En runde-pulje afgøres af en fase (fx semifinalerne), ikke af den sidste
  // kamp — «til sæsonafslutningen» ville være forkert om både tid og ord.
  const hvornaar = konfig && konfig.facitKilde === 'runde'
    ? 'det er dér, de store bonuspoint ligger.'
    : `det er dér, de store bonuspoint ligger til ${o.saesonens === 'sæsonens' ? 'sæsonafslutningen' : 'turneringens afslutning'}.`;
  const html = `
          <p>Hej ${escapeHtml(navn)} 👋</p>
          <p>Du mangler at sætte dit <strong>pulje-tip</strong> (${o.saesonens} bonusspørgsmål) i ${escapeHtml(gameName)} —
          ${hvornaar}</p>
          ${deadlineTxt ? `<p>Deadline: <strong>${escapeHtml(deadlineTxt)}</strong>.</p>` : ''}
          <p><a href="${appUrl}">Sæt dit pulje-tip på tip.vejleaa.dk</a> — det tager to minutter.</p>
          <p style="color:#888;font-size:12px">Du kan slå påmindelser fra på din profilside.</p>`;
  const subject = `Husk pulje-tippet i ${gameName}${deadlineTxt ? ` — deadline ${deadlineTxt}` : ''}`;
  return { subject, html };
}

module.exports = { puljeRykMail, puljeStatusRaekker };
