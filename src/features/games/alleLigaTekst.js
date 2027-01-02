// ---------------------------------------------------------------------------
// Teksterne om LIGAEN FOR ALLE (games/{g}/leagues/alle). Rene funktioner, så
// testene kan assertere på indholdet — og på det, der IKKE må stå (CLAUDE.md).
//
// Evne-teksterne (deltag, tom-tilstand, forladt) gater på den DELTE helper
// harAlleLiga — samme gate som serveren (alleLigaVedTilmeldingCore), så fladen
// aldrig lover en indmelding, serveren ikke laver (fx i et afsluttet spil).
// Kort- og dialog-teksterne handler om ligaen selv og vises kun på den (gate:
// erAlleLiga på id'et, hos kalderen).
//
// LØFTET ER PRÆCIST DET, REGLERNE GØR (firestore.rules): alle i ligaen ser
// hinandens navn i spillet, point og — når en kamp er gået i gang — tips,
// også de tidligere. Tips FØR kickoff ser ingen. At forlade ligaen fjerner
// kun synligheden for dem, man ikke deler en anden liga med; det, de allerede
// har set, er set. ALDRIG «ingen kan se dine tips» (Security/QC).
// ---------------------------------------------------------------------------
import { harAlleLiga, ALLE_LIGA_NAVN } from '../../lib/alleLiga';

/** Knappens tekst — ens overalt, hvor man kan melde sig ind igen. */
export const ALLE_LIGA_KNAP = `Meld mig ind i «${ALLE_LIGA_NAVN}»`;

/** Deltag-kortet (GamePage) — null uden evnen. */
export function alleLigaDeltagTekst(game) {
  if (!harAlleLiga(game)) return null;
  return `Du kommer automatisk med i «${ALLE_LIGA_NAVN}», ligaen med alle i spillet. Alle dér kan se dit navn, dine point og dine tips på kampe, der er gået i gang — og du kan se deres. Du kan forlade ligaen, når du vil, og stadig være med i spillet og dine andre ligaer.`;
}

/**
 * Forladt-kortet (GamePage) — null uden evnen. En tilbagevenden er ikke en ny
 * tilmelding (D1): man melder sig selv ind igen.
 */
export function alleLigaForladtTekst(game) {
  if (!harAlleLiga(game)) return null;
  return `Det gælder også «${ALLE_LIGA_NAVN}»: når du er tilbage, melder du dig ind igen med knappen på Ligaer-fanen.`;
}

/**
 * Tom-tilstanden (Stilling, Ligaer-fanen og kampkortets tips) for den, der
 * IKKE er med i ligaen for alle — har forladt den, er vendt tilbage til
 * spillet, eller endnu ikke er meldt ind. Null uden evnen. Peger på knappen,
 * så fladen aldrig er en blindgyde (QC + Spilfører).
 */
export function alleLigaTomTekst(game) {
  if (!harAlleLiga(game)) return null;
  return `Du er ikke med i «${ALLE_LIGA_NAVN}», ligaen med alle i spillet. Meld dig ind med knappen, så ser du hele feltet — og de ser dig.`;
}

/** Kortet for ligaen selv (Ligaer-fanen): hvorfor man er med, hvad Forlad gør, og vejen ind igen. */
export function alleLigaKortTekst() {
  return `Alle i spillet er med automatisk. Du ser alle deltageres point og — når en kamp er gået i gang — deres tips, og de ser dine. Forlader du ligaen, ser kun dem, du deler en anden liga med, dine point og tips; du er stadig med i spillet og i dine andre ligaer, og du kan melde dig ind igen her på Ligaer-fanen. Væggen er Runde-Bottens — her skriver kun botten.`;
}

/** Forlad-dialogen for ligaen for alle. */
export function alleLigaForladTekst() {
  return `Forlad «${ALLE_LIGA_NAVN}»?\n\n`
    + 'Så ser kun dem, du deler en anden liga med, dine point og tips. Det, de andre allerede har set, kan ikke gøres uset. '
    + 'Du er stadig med i spillet og i dine andre ligaer, og du kan melde dig ind igen på Ligaer-fanen.';
}
