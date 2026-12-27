// ---------------------------------------------------------------------------
// Puljens afsløring — vises KUN når tippet er låst.
//
// Reglerne har siden længe tilladt, at spillets deltagere ser hinandens
// pulje-tip efter deadline, men ingen klient brugte det: puljen var et
// solo-væddemål, og reveal-øjeblikket var bygget uden aftager. Tallene regnes
// i puljeAfsloering.js; her hentes dokumenterne og tegnes.
//
// TO VISNINGER, MED HVER SIN KREDS:
//
//  * "Sådan tippede I" — én række pr. HOLD, uden navne og uden rangering,
//    regnet på HELE spillet. Konsensus og enegængere i samme billede, ingen
//    udfoldninger (Spilfører-fund: "3 af 6" er et tal, picksene er en holdning).
//    Uden navne og rangering findes hverken liga-artefakten, etrækkeren ved
//    nul ligaer eller udfoldningerne fra opgave #60.
//
//  * "Sådan står puljen" — rangliste pr. spiller, for ÉN liga ad gangen.
//    Aldrig unionen af mine ligaer: en rangliste dér matcher INGEN ligas
//    stilling, og den fejl er sket før (gameRecap.js). Under to liga-fæller
//    vises den ikke — en etrækkers "rangliste" over én selv er værre end
//    ingenting.
//
// LÆSES MED getDocs, IKKE onSnapshot. En lytter tegnet før deadline fejler
// permanent og heler ikke sig selv, når deadline passeres (Security-fund).
// Og reglen bruger serverens ur, klienten sit eget: et ur et minut foran får
// permission-denied. Så fejler vi STILLE — ingen rød alarm for en tilstand,
// der retter sig selv om et minut.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../../firebase';
import { COL } from '../../../lib/constants';
import ClubBadge from '../../../components/ClubBadge';
import { fmtPoints } from '../../../lib/daNum';
import {
  erAfgjort, holdTilslutning, puljeRangliste, puljeVindere,
  afventerAfregningTekst, rundeRanglisteVenter,
} from './puljeAfsloering';
import { puljeAfgoeresUdenResultat } from '../../../lib/puljeFacit';

/** Set uanset om kilden gav et Set, en liste eller ingenting. */
function saet(x) {
  if (x instanceof Set) return x;
  return new Set(Array.isArray(x) ? x : []);
}

/**
 * En enegænger blandt to tip er en mønt, ikke en bedrift. Samme tærskel som
 * `ENSOM_MINIMUM` i LeagueBets.jsx — én regel for "hvornår er alene noget".
 */
export const ENEGAENGER_MINIMUM = 3;

/**
 * Sætningen ved en enegænger. Navnet må KUN nævnes, når personen er en
 * liga-fælle — det er synlighedsmodellens grænse. Ellers "kun én spiller":
 * aggregatet er spillets, navnene er ligaens.
 */
export function enegaengerTekst(enesteUid, uid, navnAf) {
  if (!enesteUid) return null;
  if (enesteUid === uid) return 'kun dig';
  const navn = navnAf(enesteUid);
  return navn ? `kun ${navn}` : 'kun én spiller';
}

/**
 * @param {object} p
 * @param {Array} p.standings  liga-fæller MED navne — fra `useGameStandings`,
 *   givet med som prop. Komponenten åbner ingen egen lytter: første udgave
 *   kaldte hooken selv, oven i at PuljeTip allerede havde `useGameLeagues`,
 *   og `useGameStandings` kalder dén IGEN indeni — samme forespørgsel, to
 *   abonnementer, stik imod hookens egen kommentar (QC-fund). Én lytter, ét
 *   sted, sendt ned.
 * @param {Array} p.leagues     seerens ligaer i spillet
 * @param {boolean} p.loading   stillingens lyttere har ikke svaret endnu
 * @param {{top:Set|null, bund:Set|null}|null} p.facit     endeligt (klientens)
 * @param {{top:Set|null, bund:Set|null}|null} p.ligeNu    "hvis tabellen sluttede i dag"
 * @param {{hold:Set<string>}|null} [p.stadigMed]  runde-puljens puls
 *   (puljeFacit.stadigMed), kun når en fase efter den første er HEL. Et hold
 *   uden for den streges over i holdtabellen — på sin plads, ikke sorteret
 *   ned (Spilfører: faldet skal ses, hvor favoritten stod). Overstregningen
 *   bliver stående efter facit: dér er pulsen lig facit (QC Bør 6). Uden
 *   prop (liga-puljerne) streges intet over.
 */
export default function PuljeAfsloering({
  gameId, uid, teams, konfig, standings, leagues, loading, facit, ligeNu, stadigMed = null,
}) {
  // undefined = henter · [] = ingen tip ELLER må ikke læse. De to sidste er
  // med vilje SAMME tilstand: begge skal tie, og ingen læser forskellen.
  // Første udgave holdt dem adskilt (null/[]), og mutationen "behandl fejl
  // som tom liste" overlevede — fordi den var ækvivalent.
  const [bets, setBets] = useState(undefined);
  const [ligaId, setLigaId] = useState(null);

  useEffect(() => {
    if (!gameId) return undefined;
    let aktiv = true;
    getDocs(collection(db, COL.GAMES, gameId, COL.GAME_PULJE))
      // DOKUMENT-ID'ET BINDER IDENTITETEN — som på serveren (gameScoring.js,
      // index.js bruger d.id). Første udgave havde spreadet SIDST, så et
      // `uid`-felt i data overskrev id'et: et skævt dokument (kun muligt fra
      // konsollen eller et script — reglen kræver uid == id ved skrivning)
      // kunne få fladen til at sige "kun dig" om en andens tip (Security-fund).
      .then((snap) => { if (aktiv) setBets(snap.docs.map((d) => ({ ...d.data(), uid: d.id }))); })
      .catch(() => { if (aktiv) setBets([]); });   // stille — se toppen
    return () => { aktiv = false; };
  }, [gameId]);

  const afgjort = erAfgjort(bets);
  // ÉN KILDE: er puljen afgjort, bruges det endelige facit; ellers "lige nu".
  //
  // MEN "LIGE NU" KAN VÆRE TOM, NÅR DET BETYDER MEST. PuljeTip nulstiller
  // `ligeNu`, så snart klientens eget facit findes — "lige nu" er bygget til
  // puls MENS sæsonen kører. Er serveren så endnu ikke afregnet (ét af vores
  // kampdokumenter mangler et resultat, mens den officielle tabel er komplet
  // — en race, huset kender), ville toppen være tom, `puljeScore` give 0 for
  // ALLE, og hele ranglisten sige "ingen ramte noget" i det øjeblik puljen
  // faktisk afgøres (QC-fund, blokerende). Derfor falder "lige nu" tilbage på
  // klientens facit, når den selv er tom.
  const kilde = afgjort ? facit : (ligeNu || facit);
  // EN RUNDE-PULJE HAR INTET "LIGE NU" (PuljeTip: en tabel på tværs af
  // grupper siger intet om semifinalerne). Uden facit er der derfor INGEN
  // kilde — og en rangliste på ingen kilde gav «0 af 4» til alle under «hvis
  // tabellen sluttede i dag». Med facit er tallet ikke "lige nu", men
  // endeligt og kun ikke afregnet endnu (modstander-fund B1). Gaten er
  // facit-kilden, ikke sporten.
  const rundePulje = konfig.facitKilde === 'runde';
  // «Facit, ikke afregnet endnu» gælder ALLE puljer, der afgøres uden et
  // resultat — også HALVSÆSON-spillet (PL-foråret): dér er facit den
  // komplette officielle tabel, og afregningen kommer bagefter. Gaten er den
  // delte helper (QC: facitKilde === 'runde' glemte foråret og sagde «Lige
  // nu … Intet er afgjort endnu» under et kendt facit).
  const fraFacit = afgjort || (puljeAfgoeresUdenResultat(konfig) && facit != null);
  const topSet = useMemo(() => saet(kilde?.top), [kilde]);
  const bundSet = useMemo(() => saet(kilde?.bund), [kilde]);

  const navnAf = (u) => standings.find((s) => s.uid === u)?.name || null;

  // Ligaen, der rangeres i. Ingen "alle mine ligaer"-mulighed — se toppen.
  const valgtLiga = useMemo(() => {
    if (!leagues.length) return null;
    return leagues.find((l) => l.id === ligaId) || leagues[0];
  }, [leagues, ligaId]);
  const medlemmer = useMemo(() => {
    if (!valgtLiga) return [];
    const ids = new Set(valgtLiga.memberUids || []);
    return standings.filter((s) => ids.has(s.uid)).map((s) => ({ uid: s.uid, name: s.name }));
  }, [valgtLiga, standings]);

  if (!bets?.length) return null; // henter, må ikke læse, eller ingen har tippet — tie

  const valg = {
    antal: konfig.poolSize, perTeam: konfig.perTeam, perfectBonus: konfig.perfectBonus,
    nedSize: konfig.nedSize,
  };
  // ALLE hold, også dem ingen tror på. Første udgave filtrerede 0-stemmer væk
  // uden begrundelse; "ingen tror på Randers" er information i sig selv, og
  // planen lovede konsensus OG enegængere i samme billede (QC-fund).
  const hold = holdTilslutning(bets, teams);
  const antalTip = bets.length;
  const nedSize = Number(konfig.nedSize) || 0;
  const maxRigtige = konfig.poolSize + nedSize;
  // Serveren giver perfekt-bonus PR. SPØRGSMÅL (gameScoring.js: top og bund
  // afregnes hver for sig med samme `perfectBonus`). En perfekt række i PL er
  // derfor +20, ikke +10 — første udgave skrev spillets ene tal.
  const perfektBonus = konfig.perfectBonus * (nedSize > 0 ? 2 : 1);
  const raekker = medlemmer.length >= 2 && !(rundePulje && !fraFacit)
    ? puljeRangliste(bets, medlemmer, { top: topSet, bund: bundSet }, valg, afgjort)
    : null;
  // Ligaen findes, men dens medlemmer er (endnu) ikke i `standings` — det
  // server-skrevne `players.leagueIds` kan halte efter en tilmelding. Uden
  // en sætning ville hele afsnittet bare udeblive; stillingen forklarer det
  // (GameStandings.jsx), så det gør vi også (QC-fund). MEN IKKE MENS DER
  // HENTES: `standings` starter tom, og uden gaten ville sætningen blinke
  // forbi på en liga med rigtige fæller, hver gang fanen åbnes — stillingen
  // gater præcis sådan (GameStandings.jsx), og mønstret blev først kopieret
  // uden gaten (QC-fund).
  const ligaUdenFaeller = !loading && valgtLiga && medlemmer.length < 2;
  const vindere = afgjort && raekker ? puljeVindere(raekker) : null;

  return (
    <div className="mb-2" data-testid="pulje-afsloering">
      {/* KREDSEN SIGES ÆRLIGT. Reglen giver spillets deltagere adgang, ikke kun
          liga-fæller — og gaten er en afgrænsning, ikke en fortrolighedsgrænse
          (Security-fund: players-create har ingen vagt på spillets tilstand).
          Der loves derfor ikke "kun din liga kan se dette". */}
      <p style={{ color: 'var(--c-muted)', fontSize: '0.85rem', margin: '0.75rem 0 0.35rem' }}>
        Efter deadline er puljen åben for alle i spillet.
      </p>

      <h4 style={{ margin: '0.6rem 0 0.35rem' }}>Sådan tippede I</h4>
      <table className="table" style={{ width: '100%' }} data-testid="pulje-holdtabel">
        <tbody>
          {hold.map((h) => {
            const t = teams.find((x) => x.name === h.navn);
            const ene = antalTip >= ENEGAENGER_MINIMUM ? enegaengerTekst(h.enesteUid, uid, navnAf) : null;
            const ude = Boolean(stadigMed?.hold) && !stadigMed.hold.has(h.navn);
            const navn = t?.vis || h.navn;
            return (
              <tr key={h.navn} className={ude ? 'pulje-hold--ude' : undefined}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {t && (
                    <ClubBadge
                      variant="troeje" code={t.short} color={t.color} size={20}
                      color2={t.troejer?.hjemme?.sekundaer} moenster={t.troejer?.hjemme?.moenster}
                      aerme={t.troejer?.hjemme?.aerme} flag={t.flag} title={t.name}
                    />
                  )}
                  {' '}{ude ? <><s>{navn}</s><span className="sr-only"> (ude)</span></> : navn}
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <strong>{h.antal} af {antalTip}</strong>
                  {topSet.has(h.navn) && <span title={fraFacit ? 'Facit' : 'Står der lige nu'}> 🏆</span>}
                </td>
                <td style={{ color: 'var(--c-muted)', fontSize: '0.85rem' }}>
                  {ene && <>— {ene}</>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {ligaUdenFaeller && (
        <p style={{ color: 'var(--c-muted)', fontSize: '0.85rem', margin: '0.9rem 0 0' }} data-testid="pulje-ingen-faeller">
          Ingen af ligaens medlemmer er med i stillingen endnu — puljens rangliste kommer, når de er.
        </p>
      )}

      {rundePulje && !fraFacit && medlemmer.length >= 2 && (
        <p style={{ color: 'var(--c-muted)', fontSize: '0.85rem', margin: '0.9rem 0 0' }} data-testid="pulje-rangliste-venter">
          {rundeRanglisteVenter(konfig)}
        </p>
      )}

      {raekker && (
        <>
          <div className="flex items-center justify-between" style={{ gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.9rem' }}>
            <h4 style={{ margin: '0 0 0.35rem' }}>Sådan står puljen</h4>
            {/* Vælgeren vises kun, når der er noget at vælge imellem. Ingen
                "alle mine ligaer" — en rangliste på unionen matcher ingen ligas
                stilling. */}
            {leagues.length > 1 && (
              <select
                value={valgtLiga?.id || ''}
                onChange={(e) => setLigaId(e.target.value)}
                aria-label="Vis puljen for"
                style={{ maxWidth: '14rem' }}
              >
                {leagues.map((l) => (
                  <option key={l.id} value={l.id}>{l.name || 'Liga uden navn'}</option>
                ))}
              </select>
            )}
          </div>
          {vindere && (
            <p className="badge badge--green" style={{ display: 'block' }} data-testid="pulje-vinder">
              🏆 Puljen er afgjort: <strong>{vindere.map((v) => (v.uid === uid ? 'du' : v.navn)).join(' og ')}</strong>
              {' '}vandt med {vindere[0].rigtige} af {maxRigtige}
              {vindere[0].rigtige === maxRigtige && perfektBonus > 0 && <> — perfekt række, +{perfektBonus} bonus</>}
              {' '}(+{fmtPoints(vindere[0].point)} point).
            </p>
          )}
          <ol style={{ margin: 0, paddingLeft: '1.4rem' }} data-testid="pulje-rangliste">
            {raekker.map((r) => (
              <li key={r.uid} style={{ fontWeight: r.uid === uid ? 700 : 400 }}>
                {r.uid === uid ? 'du' : r.navn}
                {' — '}
                {r.tippede
                  ? <>{r.rigtige} af {maxRigtige}{afgjort && <> · +{fmtPoints(r.point)}</>}</>
                  : <span style={{ color: 'var(--c-muted)' }}>tippede ikke</span>}
              </li>
            ))}
          </ol>
          {!afgjort && (
            <p style={{ color: 'var(--c-muted)', fontSize: '0.8rem', margin: '0.35rem 0 0' }} data-testid="pulje-rangliste-fodnote">
              {fraFacit
                ? afventerAfregningTekst(konfig)
                : 'Lige nu, hvis tabellen sluttede i dag. Intet er afgjort endnu.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}
