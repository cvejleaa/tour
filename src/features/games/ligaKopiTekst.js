// ---------------------------------------------------------------------------
// Teksterne, der LOVER, at ligaerne fra det forrige spil følger med (PL-foråret
// arver efterårets ligaer). Gated på den DELTE helper harLigaKopi — samme gate
// som serveren (gameLeagues.ligaKopiPlan/ligaKopiVedTilmeldingCore), så fladen
// aldrig lover en kopi, serveren ikke laver.
//
// Løftet er præcist det, maskineriet gør: en kopi oprettes, når ligaens EJER
// er med i spillet; et medlem kommer med, når hun SELV melder sig til. Samme
// navn og samme kode. Ingen bliver meldt ind i spillet af kopien.
//
// Rene funktioner, så testene kan assertere på indholdet — og på det, der
// IKKE må stå (CLAUDE.md).
// ---------------------------------------------------------------------------
import { harLigaKopi } from '../../lib/ligaKopi';

/** «efteråret» for PL-foråret (saesonDel — data, ikke navnet); ellers neutralt. */
function fraOrd(game) {
  return game?.saesonDel === 'foraar' ? 'efteråret' : 'det forrige spil';
}

/** Deltag-kortet (GamePage) — null uden evnen. */
export function ligaKopiDeltagTekst(game) {
  if (!harLigaKopi(game)) return null;
  return `Dine ligaer fra ${fraOrd(game)} følger med: stod du i en liga dér, kommer du med i den her, når du melder dig til — så snart ligaens ejer også er med. Samme navn og samme kode.`;
}

/** Ligaer-fanens tom-tilstand (GameLeagues) — null uden evnen. */
export function ligaKopiTomTekst(game) {
  if (!harLigaKopi(game)) return null;
  return `Dine ligaer fra ${fraOrd(game)} følger med: stod du i en liga dér, dukker den op her, så snart ligaens ejer også er med — samme navn og samme kode. Opret derfor ikke en ny liga med de samme venner; så får I to.`;
}
