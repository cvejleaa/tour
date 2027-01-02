/**
 * Rækkefølgen og opdelingen af spillene — ÉT sted for alle flader:
 * 🎮 Spil (/spil), ❓ Hjælp («Spillene lige nu») og Admin → 🗓️ Spil-tidsplan.
 *
 * Rene funktioner uden Firebase: de kan importeres af admin-fanen, uden at
 * dens tests (der mocker useGames-modulet helt) mister dem, og testes direkte.
 *
 * «NYESTE FØRST» = game.order FALDENDE, id som tie-break. order er den
 * rækkefølge, spillene blev oprettet i (scripts/games.mjs), og passer med
 * startrækkefølgen på én undtagelse: Håndbold-VM 2027 (order 5) starter
 * 13/1 2027 — efter Dame-EM 2026 (order 6, startede 3/12 2026). HVM står
 * derfor under PL-foråret, mens det er aktivt, og under Dame-EM, når begge er
 * afsluttet. Rettelsen er at bytte order 5 og 6 i games.mjs, hvilket er en
 * skrivning i produktionsdata (seedGames) — ejerens beslutning, ikke en
 * klientændring. startAt er IKKE brugt: det er tip-gaten, ikke spillets
 * startdato, og er ved at blive afløst af startRound (lib/startGate.js).
 */
import { GAME_STATUS } from '../../lib/constants';

/** Sammenligner: højeste order først; ved samme order alfabetisk på id. */
export function nyesteFoerst(a, b) {
  const d = (b?.order ?? 0) - (a?.order ?? 0);
  if (d !== 0) return d;
  const ia = String(a?.id ?? '');
  const ib = String(b?.id ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/** Kun status 'finished' er afsluttet — Åben og I gang er begge aktive. */
export function erAfsluttet(game) {
  return game?.status === GAME_STATUS.FINISHED;
}

/**
 * Del spillene i aktive og afsluttede, begge nyeste først.
 * @param {Array<object>} games
 * @returns {{ aktive: Array<object>, afsluttede: Array<object> }}
 */
export function delAfsluttede(games) {
  const alle = [...(games || [])].sort(nyesteFoerst);
  return {
    aktive: alle.filter((g) => !erAfsluttet(g)),
    afsluttede: alle.filter(erAfsluttet),
  };
}

/**
 * Opdel spil i tre lister, alle nyeste først.
 *   - external : kører i sin egen app (externalUrl) — vises som link-ud
 *   - mine     : jeg deltager, og spillet er ikke eksternt (OGSÅ afsluttede —
 *                profilens «Dine spil» og hjælpen regner med dem)
 *   - open     : jeg deltager IKKE, spillet er joinable og ikke afsluttet
 * @param {Array<object>} games       – alle spil
 * @param {Set<string>|Array<string>} myGameIds – id'er på mine spil
 * @returns {{ mine: Array<object>, open: Array<object>, external: Array<object> }}
 */
export function splitGames(games, myGameIds) {
  const ids = myGameIds instanceof Set ? myGameIds : new Set(myGameIds || []);
  // Eksterne spil (kører i deres egen app, fx tour.vejleaa.dk) vises altid som
  // link-ud — uanset medlemskab OG uanset status. Et afsluttet spil skal stå
  // med et gråt "Afsluttet"-mærkat, ikke forsvinde: appen er der stadig, og
  // stillingen er værd at kunne slå op bagefter. At det ikke reklameres som
  // noget, man kan deltage i, klarer "åbne"-filteret nedenfor.
  const isExternal = (g) => !!g.externalUrl;
  const external = (games || []).filter(isExternal).sort(nyesteFoerst);
  const mine = (games || []).filter((g) => ids.has(g.id) && !isExternal(g)).sort(nyesteFoerst);
  const open = (games || [])
    .filter((g) => !ids.has(g.id) && g.joinable && !erAfsluttet(g) && !isExternal(g))
    .sort(nyesteFoerst);
  return { mine, open, external };
}

/**
 * Sektionerne på 🎮 Spil, i den rækkefølge de vises:
 *   - mine       : mine AKTIVE spil (ikke eksterne)
 *   - andre      : AKTIVE eksterne spil (link-ud)
 *   - open       : som splitGames (aldrig afsluttede)
 *   - afsluttede : mine afsluttede + afsluttede eksterne, nyeste først.
 *                  Et afsluttet ikke-eksternt spil, jeg ikke var med i, er
 *                  IKKE med — det har intet at vise mig.
 * @returns {{ mine: Array<object>, andre: Array<object>, open: Array<object>, afsluttede: Array<object> }}
 */
export function spilOversigt(games, myGameIds) {
  const { mine, open, external } = splitGames(games, myGameIds);
  return {
    mine: mine.filter((g) => !erAfsluttet(g)),
    andre: external.filter((g) => !erAfsluttet(g)),
    open,
    afsluttede: [...mine, ...external].filter(erAfsluttet).sort(nyesteFoerst),
  };
}
