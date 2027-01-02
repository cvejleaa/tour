// ---------------------------------------------------------------------------
// HVILKET FELT ER «MIT»? — Stillingen og Tip-fanens facit-kort spørger begge,
// og de skal svare ens (GameStandings.jsx, FootballTip.jsx). Rene funktioner,
// så svaret kan testes ét sted — rettet i den ene og glemt i søsteren var
// præcis den drift, «eneste liga»-vagten tidligere blev ramt af.
//
// LIGAEN FOR ALLE ÆNDRER UNIONEN (QC + Spilfører på planen). Før den fandtes,
// var «alle mine ligaer» vennekredsen, og «min eneste liga» var den private
// liga. Med `alle` oveni ville begge tavst blive HELE FELTET for alle med én
// privat liga: facit-kortets «nr. 2 af 6» blev til «nr. 41 af 80», rivalen
// lige over blev en fremmed, og ligaens startrunde-skala forsvandt. Derfor:
//
//   VENNEKREDSEN = mine ligaer UDEN ligaen for alle — eller, har jeg ingen
//   andre, ligaen for alle alene. Den er standardvisningen, grundlaget for
//   «eneste liga» og for «Mine ligaer samlet». Ligaen for alle er en
//   EKSTRA linje oven i, ikke en erstatning.
//
// Identiteten er id'et (erAlleLiga), aldrig navnet.
// ---------------------------------------------------------------------------
import { erAlleLiga } from '../../lib/alleLiga';
import { leagueMateUids, subsetRanking } from './gameStandings';

const erMedlem = (l, uid) => !!uid && (l?.memberUids || []).includes(uid);

/** Ligaen for alle, hvis jeg er medlem — ellers null. */
export function alleLigaFor(leagues, uid) {
  return (leagues || []).find((l) => erAlleLiga(l?.id) && erMedlem(l, uid)) || null;
}

/** Vennekredsens ligaer (se filhovedet): de private — ellers alle mine. */
export function vennekredsLigaer(leagues) {
  const alle = leagues || [];
  const private_ = alle.filter((l) => !erAlleLiga(l?.id));
  return private_.length ? private_ : alle;
}

/**
 * Min ENESTE liga i vennekredsen — den, hvis skala (startrunde) og medlemmer
 * ER stillingen, når der ikke er andet at vælge imellem. null ved to eller
 * flere, eller når ligaen ikke lister mig (en skæv liga må ikke kunne tømme
 * ens egen stilling — samme defensive tjek som leagueMateUids).
 */
export function enesteLiga(leagues, uid) {
  const kreds = vennekredsLigaer(leagues);
  return kreds.length === 1 && erMedlem(kreds[0], uid) ? kreds[0] : null;
}

/**
 * Vennekredsens rækker samlet, gen-rangeret — «Mine ligaer samlet». Uden en
 * liga for alle er det præcis `alleMine` (uændret adfærd).
 */
export function vennekredsRaekker(alleMine, leagues, uid) {
  if (!alleLigaFor(leagues, uid)) return alleMine;
  return subsetRanking(alleMine, leagueMateUids(vennekredsLigaer(leagues), uid));
}

/** Skal vælgeren tilbyde «samlet»? Kun når vennekredsen har mere end én liga. */
export function harSamletValg(leagues) {
  return vennekredsLigaer(leagues).length > 1;
}
