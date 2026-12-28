// ---------------------------------------------------------------------------
// Teksterne, der LOVER, at ligaerne fra det forrige spil følger med (PL-foråret
// arver efterårets ligaer). Gated på den DELTE helper harLigaKopi — samme gate
// som serveren (gameLeagues.ligaKopiPlan/ligaKopiVedTilmeldingCore), så fladen
// aldrig lover en kopi, serveren ikke laver.
//
// Løftet er præcist det, maskineriet gør: en ADMINISTRATOR vælger, hvilke
// ligaer der følger med (fluebenene i «🔁 Kopiér ligaerne» — en liga, der
// ikke er valgt, kopieres ikke); en valgt liga kopieres, når ligaens EJER er
// med i spillet; et medlem kommer med, når hun SELV melder sig til. Samme
// navn og samme kode. Ingen bliver meldt ind i spillet af kopien.
//
// TEKSTEN NÆVNER DEN, DER VÆLGER (QC + Spilfører): spilleren kan ikke se
// valget (server-only), og ligaens ejer kan heller ikke — så «spørg ejeren»
// alene ville sende hende til en, der ikke kan svare. Og intet «vent med at
// oprette»: en fravalgt liga kommer aldrig, og så venter hun forgæves.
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
  return `En administrator vælger, hvilke af ligaerne fra ${fraOrd(game)} der følger med. Er din liga valgt, kommer du med i den her, når du melder dig til — så snart ligaens ejer også er med. Samme navn og samme kode.`;
}

/**
 * Ligaer-fanens tom-tilstand (GameLeagues) — null uden evnen. Rådet mod
 * dubletter peger på dem, der KAN svare: ligaens ejer (er han med?) og en
 * administrator (er ligaen valgt?). Intet «vent»: en liga, der ikke er valgt,
 * kommer aldrig af sig selv (QC).
 */
export function ligaKopiTomTekst(game) {
  if (!harLigaKopi(game)) return null;
  return `En administrator vælger, hvilke af ligaerne fra ${fraOrd(game)} der følger med. Er jeres liga valgt, dukker den op her, så snart ligaens ejer også er med — samme navn og samme kode. Mangler jeres, så spørg ligaens ejer eller en administrator, før I opretter en ny — ellers får I to.`;
}
