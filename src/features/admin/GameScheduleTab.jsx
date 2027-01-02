/**
 * GameScheduleTab (kun samlet platform) — lad admin/ejer styre HVORNÅR hvert spil
 * går i gang (startAt) og HVORNÅR bonus-/pulje-tippet lukker (puljeLockAt).
 * Bevidst adskilt fra kamp-programmet: bonus-deadline behøver ikke ligge før
 * runde 1 — så der er tid til at få spillere med.
 *
 * Skriver til games/{gameId} (kun admin må skrive — se security rules). Tom
 * dato rydder feltet (ingen deadline / ingen fast start).
 */
import { useEffect, useRef, useState } from 'react';
import { useGames } from '../games/useGames';
import { delAfsluttede, erAfsluttet } from '../games/spilOrden';
import { useGameRounds } from './useGameRounds';
import { startRundeFor } from '../../lib/startGate';
import { setGameSchedule, setGameStatus, setGameJoinable } from '../games/gameActions';
import { callRecomputeGameScores, callBackfillPlayerLeagues, callRepriceGameOdds,
  callSyncGameKickoffs, callSyncGameResults, callSyncGameKampdetaljer, callAfregnPuljeNu } from './adminActions';
import { harKickoffSynk, harResultatSynk, harKampdetaljer, harDagskvote, harKortFacitVindue } from '../games/spilEvner';
import { erKampspil, forventerFaseKampe, uenigTekst } from '../../lib/facit';
import ManuelFacit from './ManuelFacit';
import FaseKampe from './FaseKampe';
import { LigaKopiKort } from './GameLeagueMembersTab';
import { harLigaKopi } from '../../lib/ligaKopi';
import { formatKickoff, formatDateRange } from '../../lib/daDate';
import {
  rundeEtiket, rundeFlertal, rundeOrd, rundeOrdene, harFaseKalender, faseKalenderAdvarsel, placeringsKampeFejl,
} from '../../lib/faser';
import { puljeKonfigFejl, puljeAfgoeresUdenResultat, officielHalvsaeson } from '../../lib/puljeFacit';
import { grupperAdvarsel, harGrupper } from '../../lib/grupper';
import { fmtDec, fmtPoints } from '../../lib/daNum';
import { puljeKonfig } from '../../lib/superligaScoring';
import { GAME_STATUS, GAME_STATUS_VALUES, GAME_STATUS_LABEL } from '../../lib/constants';

// Hvad hver status betyder i praksis — vises under vælgeren, så konsekvensen
// af "Afsluttet" ikke først opdages, når spillet er væk fra oversigten.
// En funktion af spillet, ikke en konstant: «sæsonen» er ligaens ord — en
// turnering har en turnering (rundeOrdene). Uden kalender: præcis som før.
export function statusHjaelp(status, game) {
  const o = rundeOrdene(game);
  return {
    [GAME_STATUS.OPEN]: `Åbent for tilmelding. Vises under "Åbne spil — deltag", hvis spillet er sat til Synligt nedenfor. Spillerne kan forlade spillet igen — også med point: de forsvinder fra stillingen og deres ligaer, tips på kommende kampe slettes, men point og historik arkiveres, og kommer de tilbage i ${o.saesonen}, får de stillingen igen.`,
    [GAME_STATUS.LIVE]: 'I gang. Påmindelser sendes (medmindre de er sat på pause under 🔔 Påmindelser), og Forlad-knappen er væk.',
    [GAME_STATUS.FINISHED]: 'Afsluttet: forsvinder fra "Åbne spil — deltag", og der sendes ikke flere påmindelser. Stilling og historik kan stadig ses. Spillet flytter ned under "Afsluttede spil" nederst på 🎮 Spil (for deltagerne) og her. På 🩺 Driftstatus forsvinder dets kørsler, medmindre en af dem fejler, advarer eller ikke har kørt til tiden.'
      + (afslutFoerAfregning(game) ? ` ${afslutAdvarsel(game)}` : ''),
  }[status] ?? null;
}

// HALVSÆSON-SPILLET (officielKampe — PL-foråret) afgøres af den officielle
// tabel, og tabelsynken FRYSER ved Afsluttet (superligaSync.js). Sættes det til
// Afsluttet, før puljen er afregnet, kan tabellen aldrig blive komplet, og
// puljen afregnes aldrig — uden at nogen får besked (QC). Advarslen står,
// hvor beslutningen træffes: under status-vælgeren.
//
// TO TILSTANDE, TO RÅD (QC-rest fra PR1): står spillet ALLEREDE som Afsluttet
// uden afregning, er tabellen frosset NU, og «vent» ville være forkert — så
// sker der aldrig noget. Dér er rådet at sætte spillet tilbage til I gang
// (tabelsynken fryser kun ved status 'finished'). Afgjort af det GEMTE
// status-felt, ikke af vælgerens værdi: vælgeren viser det, admin er ved at
// vælge; spillet står, som det står.
export const AFSLUT_FOER_AFREGNING = '⚠️ Puljen er IKKE afregnet endnu. Afsluttes spillet nu, fryses tabellen, og puljen bliver aldrig afregnet. Vent, til puljen er afregnet (sker af sig selv, når alle hold har spillet sidste runde).';
export const AFSLUTTET_UDEN_AFREGNING = '⚠️ Spillet står som Afsluttet, men puljen er IKKE afregnet. Tabellen er frosset, så puljen bliver aldrig afregnet, som spillet står nu. Sæt spillet tilbage til I gang: så opdateres tabellen igen, og puljen afregnes af sig selv, når alle hold har spillet sidste runde. Sæt det først til Afsluttet, når puljen er afregnet.';
function afslutFoerAfregning(game) {
  return officielHalvsaeson(puljeKonfig(game)) && game?.puljeAfregnetAt == null;
}
function afslutAdvarsel(game) {
  return game?.status === GAME_STATUS.FINISHED ? AFSLUTTET_UDEN_AFREGNING : AFSLUT_FOER_AFREGNING;
}

/** ms → værdi til <input type="datetime-local"> i LOKAL tid ('YYYY-MM-DDTHH:mm'). */
function toLocalInput(ms) {
  if (ms == null) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Firestore-Timestamp/ms/ISO → ms. */
function toMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v.seconds != null) return v.seconds * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

/**
 * Hvilke felter et Gem skriver — KUN de faktisk ændrede. datetime-local har kun
 * minut-præcision, så et blindt gem ville nulstille sekunderne på et startAt,
 * ingen havde rørt (fx når man kun kom for at skifte status). Tomt felt → null.
 *
 * Skilt ud som ren funktion, så write-guarden på puljeLockAt kan BEVISES
 * isoleret: et rundebaseret spil (harPuljeRunde) udleder puljeLockAt ved synken,
 * og et Gem må ALDRIG skrive en håndsat værdi (den overskrives — eller låser
 * genåbnings-forbuddet). UI'et rendrer slet ikke input-feltet for et runde-spil,
 * så en komponent-test kan ikke få state til at afvige og guarden ville ellers
 * stå ubevist (TM-fund). Her testes den direkte med en afvigende puljeLockAt.
 */
export function byggSchedulePatch({ game, startAt, startRound, puljeLockAt, harPulje, harPuljeRunde }) {
  const patch = {};
  if (startAt !== toLocalInput(toMs(game.startAt))) {
    patch.startAt = startAt ? new Date(startAt).getTime() : null;
  }
  const gemtRunde = Number.isFinite(game.startRound) ? String(game.startRound) : '';
  if (startRound !== gemtRunde) {
    patch.startRound = startRound === '' ? null : Number(startRound);
  }
  if (harPulje && !harPuljeRunde && puljeLockAt !== toLocalInput(toMs(game.puljeLockAt))) {
    patch.puljeLockAt = puljeLockAt ? new Date(puljeLockAt).getTime() : null;
  }
  return patch;
}

/**
 * Vælg spillets startrunde. Viser runderne MED datointerval, fordi det er
 * dét, ejeren tænker i ("vi starter efter sommerferien"), og fordi en runde
 * kan ligge spredt: Superligaens runde 3 spilles 7.-10. august bortset fra to
 * kampe den 2.-3. september. Står spændet på skærmen, kan man SE, at runden
 * ikke er en uge — og hvorfor gaten derfor tæller runder og ikke dage.
 */
/** Rundens spænd som "1. aug – 3. sep". `groupByRound` har allerede sorteret
 *  kampene på kickoff, så første og sidste er yderpunkterne. */
function rundeSpaend(matches) {
  const tider = matches.map((m) => toMs(m.kickoff)).filter((t) => t != null);
  if (!tider.length) return 'uden dato';
  return formatDateRange(Math.min(...tider), Math.max(...tider));
}

function StartRundeVaelger({ game, vaerdi, onVaelg }) {
  const { runder, henter, fejl } = useGameRounds(game.id);
  if (fejl) return <span className="badge badge--red">{fejl}</span>;
  if (henter) return <span style={{ color: 'var(--c-muted)', fontSize: '0.85rem' }}>Henter kampene…</span>;
  if (!runder.length) return <span style={{ color: 'var(--c-muted)', fontSize: '0.85rem' }}>Spillet har ingen kampe med rundenummer.</span>;

  // Hvad gaten gør LIGE NU. Uden runde i feltet udledes den af den gamle
  // startdato — og så skal ejeren kunne se hvilken runde det bliver, i stedet
  // for at skulle regne den ud af en dato.
  const udledt = startRundeFor({ startAt: game.startAt }, runder.flatMap((r) => r.matches));

  return (
    <>
      <select
        className="select" aria-label={`Startrunde for ${game.name}`}
        value={vaerdi} style={{ width: '100%' }}
        onChange={(e) => onVaelg(e.target.value)}
      >
        <option value="">
          {/* Samme etiket som valgene nedenfor — ellers står «runde 3» øverst
              og «Indledende runde · dag 3» under den om samme runde. Uden
              kalender: præcis som før (lille r). */}
          {udledt == null
            ? `– Ingen gate (alle ${rundeFlertal(game)} tæller) –`
            : `– Udled af startdatoen (${harFaseKalender(game) ? rundeEtiket(game, udledt) : `runde ${udledt}`}) –`}
        </option>
        {runder.map(({ round, matches }) => (
          <option key={round} value={String(round)}>
            {`${rundeEtiket(game, round)} · ${rundeSpaend(matches)}`}
          </option>
        ))}
      </select>
      <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--c-muted)', marginTop: '0.25rem' }}>
        {harFaseKalender(game) ? 'Dage' : 'Runder'} FØR den valgte giver ingen point og vises ikke. Efter en ændring
        skal point genberegnes — knappen står nedenfor.
      </span>
    </>
  );
}

/**
 * ⚠️ GRUPPERNE MOD KAMPENE (📊 Grupper). Hovedrundens grupper udledes af de
 * kampe, ejeren lægger ind med 📥 — så en fejlparret kamp (et hold fra C i
 * gruppe I), et hold for meget, eller et indlagt hold, som stillingen ikke
 * har over stregen (QC Q1: «Gruppe A: stillingen siger Tunesien som nr. 3,
 * men Uruguay er lagt ind …»), ville ellers kun stå forkert på fanen.
 *
 * KAMPENE HENTES HER, ved render — men KUN for et spil med evnen
 * harGrupper (Håndbold-VM: ét spil, under 100 kampe, kun admin). Superligaen
 * og Premier League monterer den aldrig, så fanens dovne kamphentning
 * (useGameRounds) gælder stadig for dem. Kampene er dem, der fandtes, da
 * fanen blev åbnet: efter 📥 vises en ny advarsel, når siden hentes igen.
 */
function GrupperKampAdvarsel({ game }) {
  const { kampe, henter, fejl } = useGameRounds(game.id);
  if (henter || fejl) return null;
  const advarsler = grupperAdvarsel(game, kampe);
  if (!advarsler.length) return null;
  return (
    <ul className="badge badge--red" data-testid="grupper-advarsel" role="alert"
      style={{ display: 'block', whiteSpace: 'normal', marginTop: '0.5rem', paddingLeft: '1.4rem' }}>
      {advarsler.map((a) => <li key={a}>{`⚠️ 📊 Grupper: ${a}`}</li>)}
    </ul>
  );
}

function GameRow({ game, kildeNavn }) {
  const [startAt, setStartAt] = useState('');
  // Startrunden. Kamplisten hentes FØRST når ejeren beder om at vælge en —
  // se useGameRounds.
  const [vaelgRunde, setVaelgRunde] = useState(false);
  const [startRound, setStartRound] = useState('');
  const [puljeLockAt, setPuljeLockAt] = useState('');
  const [gameStatus, setGameStatusField] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveMsg, setSaveMsg] = useState(null); // 'saved' | 'error' | dansk fejltekst
  // Skiftede Gem spillet ind i eller ud af «Afsluttede spil»? Så flytter
  // rækken, når snapshottet kommer tilbage — og kvitteringen siger hvorhen,
  // så admin ikke ser sit spil forsvinde uden forklaring.
  // { tekst, tilAfsluttet } — målet huskes, så kvitteringen kan rulles frem,
  // når rækken faktisk STÅR i den sektion, beskeden siger.
  const [flyttet, setFlyttet] = useState(null);
  const kvitteringRef = useRef(null);
  const afsluttetNu = erAfsluttet(game);
  // Kvitteringen ligger INDE i rækken, og rækken flytter — uden rul står
  // skærmen stille, og admin ser et andet spils knapper (målt på telefon:
  // den øverste række landede ~2500 px under skærmkanten). Rul derfor, når
  // rækken står i målsektionen. Rækkefølgen er ikke fast: Firestores lokale
  // skriv kan flytte rækken, FØR beskeden sættes, eller snapshottet kan komme
  // bagefter — betingelsen dækker begge og ruller kun én gang pr. flytning.
  useEffect(() => {
    if (flyttet && afsluttetNu === flyttet.tilAfsluttet) {
      kvitteringRef.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [flyttet, afsluttetNu]);
  const [recalcBusy, setRecalcBusy] = useState(false);
  const [recalcMsg, setRecalcMsg] = useState(null); // { kind, text }
  // Pulje-afregning med vilje (kun runde-puljer). Tør → skriv: skrive-knappen
  // findes først, når tør-kørslen har vist, hvad der ville ske.
  const [afregnBusy, setAfregnBusy] = useState(false);
  const [afregnMsg, setAfregnMsg] = useState(null); // { kind, text }
  const [afregnPlan, setAfregnPlan] = useState(null); // tør-kørslens svar
  const [synligBusy, setSynligBusy] = useState(false);
  const [synligFejl, setSynligFejl] = useState(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null); // { kind, text }
  const [prisBusy, setPrisBusy] = useState(false);
  const [prisMsg, setPrisMsg] = useState(null); // { kind, text }
  // Kickoff-synk (ethvert spil med harKickoffSynk — også dem uden rundebaseret
  // pulje-deadline). Samme tør→skriv-disciplin som Ompris: planen skal SES,
  // før skrive-knappen dukker op.
  const [kickBusy, setKickBusy] = useState(false);
  const [kickMsg, setKickMsg] = useState(null); // { kind, text }
  const [kickPlan, setKickPlan] = useState(null); // hele ud-objektet fra tør-kørslen
  const [kickSkrevet, setKickSkrevet] = useState(false);
  // Resultat-synk (⬇️). Ingen tør→skriv: se resultatSynk().
  const [resBusy, setResBusy] = useState(false);
  const [resMsg, setResMsg] = useState(null); // { kind, text }
  // Kampdetalje-synk (⚽). Ingen tør→skriv: se kampdetaljeSynk().
  const [detBusy, setDetBusy] = useState(false);
  const [detMsg, setDetMsg] = useState(null); // { kind, text }
  // Tør-kørslens resultat. Først når det ligger her, må skrive-knappen vises:
  // man skal have SET ændringerne, før man kan udføre dem.
  const [prisPlan, setPrisPlan] = useState(null); // { updated, aendringer }
  // Er planen skrevet? Så bliver tabellen stående som kvittering, men
  // skrive-knappen forsvinder.
  const [prisSkrevet, setPrisSkrevet] = useState(false);

  // Synk felterne når spillet (gen)indlæses. Deps er bevidst PRIMITIVER:
  // game.startAt/puljeLockAt er Timestamp-objekter, som useGames laver forfra
  // ved hver snapshot. Med objekterne i deps ville et ugemt valg blive
  // nulstillet, hver gang noget andet på spil-dokumentet blev skrevet — fx
  // resultat-synken, der opdaterer standings løbende i kampvinduet. Admin ville
  // se sit valg hoppe tilbage uden besked.
  const startMs = toMs(game.startAt);
  const puljeMs = toMs(game.puljeLockAt);
  useEffect(() => {
    setStartAt(toLocalInput(startMs));
    setPuljeLockAt(toLocalInput(puljeMs));
    setGameStatusField(game.status || '');
    setStartRound(Number.isFinite(game.startRound) ? String(game.startRound) : '');
  }, [startMs, puljeMs, game.status, game.startRound]);

  const isFootball = game.type === 'football';
  const kalenderFejl = faseKalenderAdvarsel(game);
  // Ugyldige grupper slår fanen 📊 Grupper og kortets mærke fra — men ikke
  // tavst. Uden kampe: kun felt-fejlene (grupperFejl); kampenes advarsler står
  // i GrupperKampAdvarsel, der kun monteres med evnen.
  const grupperFejlTekst = grupperAdvarsel(game, []);
  // Pulje-deadlinen hører til spil MED en pulje. Uden gaten kunne ejeren i god
  // tro sætte en deadline på Premier League — og så ville et puljetip faktisk
  // blive gemt og senere afregnet mod PL-stillingen, selv om ligaen ikke har
  // et mesterskabsspil. Feltets tilstedeværelse på spillet er signalet.
  const harPulje = Boolean(game.pulje);
  // Rundebaseret deadline: puljeLockAt UDLEDES af kickoff-synken (tidligste
  // kickoff i puljeLockRound) og må ikke sættes i hånden — en manuel værdi
  // bliver overskrevet ved næste synk, og en for tidligt sat placeholder, der
  // passerer inden da, låser genåbnings-forbuddet, så den rigtige dato aldrig
  // kan sættes. For sådanne spil er feltet ren oplysning + 🗓️-knappen nedenfor.
  //
  // MEN KUN NÅR NOGET FAKTISK UDLEDER DEN. `puljeLockRound` alene er en
  // proxy: det er kickoff-synken, der sætter puljeLockAt, og et spil uden
  // kickoff-synk (en turnering, hvis provider ikke er i drift endnu) ville
  // ellers stå med en deadline, der aldrig kommer, og et felt, der ikke kan
  // redigeres — puljen ville være "Endnu ikke åbnet" til første kickoff og
  // derefter for evigt. Gaten er evnen (harKickoffSynk), ikke feltet.
  const puljeRundeUdenSynk = Number.isFinite(game.puljeLockRound) && !harKickoffSynk(game);
  const harPuljeRunde = Number.isFinite(game.puljeLockRound) && !puljeRundeUdenSynk;
  // En runde-pulje ("hvem når semifinalerne?"), der aldrig kan afgøres, er en
  // tavs fejl indtil semifinalerne — derfor står den her, ved spillet.
  const puljeFejl = harPulje ? puljeKonfigFejl(game) : [];
  // Pladserne til placeringskampe (kampen om 5. pladsen i semifinalernes
  // runde). En ugyldig konfiguration giver INGEN pladser — så afviser
  // serveren kampen om 5. pladsen, og vagten mod en umærket er slukket. Det
  // må ikke være tavst (QC bør 3): fejlen står her, ved spillet.
  const placeringFejl = placeringsKampeFejl(game);
  // AFREGN PULJEN MED VILJE — for en pulje, der afgøres af noget ANDET end et
  // resultat i spillets egne kampe (puljeFacit.puljeAfgoeresUdenResultat):
  // en RUNDE-pulje afgøres af, at en fase LÆGGES IND, og et HALVSÆSON-spil
  // (PL-foråret, officielKampe) af, at den officielle tabel bliver komplet —
  // ingen af delene giver et resultat, der starter afregningen. Liga-puljen
  // (Superligaen) afgøres af sæsonens sidste kamp, og den kamps facit starter
  // selv afregningen. Gaten er den DELTE helper, ikke facitKilde eller sporten.
  const afregnKnap = puljeAfgoeresUdenResultat(puljeKonfig(game));
  const statusChanged = gameStatus && gameStatus !== game.status;
  // Synlighed læses direkte af spillet — ikke af en lokal kopi. Knappen
  // skriver med det samme, og etiketten vender, når snapshottet kommer
  // tilbage; det ER kvitteringen. Et felt, man skulle huske at gemme, ville
  // gøre "afslør spillet" til to handlinger, hvor den ene er usynlig.
  const synlig = game.joinable === true;
  // joinable læses KUN af "åbne spil"-filteret i splitGames. Et eksternt spil
  // vises altid som link-ud, og et afsluttet spil er altid ude af de åbne — på
  // dem gør feltet ingenting. Uden gaten kunne man klikke "Vis spillet" på et
  // afsluttet spil og få etiketten "Synligt for spillerne", mens status-hjælpen
  // to linjer længere oppe sagde "forsvinder fra Åbne spil — deltag". To
  // nabosætninger, der modsiger hinanden.
  const synlighedStyres = !game.externalUrl && game.status !== GAME_STATUS.FINISHED;
  // EN PULJE, HVIS DEADLINE SÆTTES I HÅNDEN, OG SOM MANGLER DEN. Uden
  // puljeLockAt er pulje-tippet lukket for evigt (fail-closed, PuljeTip og
  // reglerne), og invitationen nævner ingen deadline (functions-platform/
  // inviteTemplate.js: puljeLukker giver null). Rækkefølgen «deadline → Vis spillet →
  // invitationer» var en runbook-linje uden vagt (D6, alle roller). Gaten er
  // evnen — deadlinen udledes IKKE af en synk (harPuljeRunde) — ikke sporten
  // eller spillet: samme hul ville ramme et ligaspil med fast deadline.
  // Læser den GEMTE værdi (puljeMs), ikke feltet: et udfyldt, ugemt felt
  // vogter ingenting.
  const manglerHaandDeadline = harPulje && !harPuljeRunde && puljeMs == null;

  async function save() {
    setBusy(true); setSaveMsg(null); setFlyttet(null);
    const patch = byggSchedulePatch({ game, startAt, startRound, puljeLockAt, harPulje, harPuljeRunde });
    const res = Object.keys(patch).length ? await setGameSchedule(game.id, patch) : { ok: true };
    // Status skrives kun når den faktisk er ændret — så en gemt tidsplan ikke
    // rører ved livscyklussen.
    const statusRes = res.ok && statusChanged
      ? await setGameStatus(game.id, gameStatus)
      : { ok: true };
    const failed = !res.ok ? res : (!statusRes.ok ? statusRes : null);
    setSaveMsg(failed ? (failed.error || 'error') : 'saved');
    // ÉN vagt for flyttebeskeden: kun et lykket statusskift ind i eller ud af
    // Afsluttet. Render-stedet viser blot det, der står i state.
    if (!failed && statusChanged) {
      if (gameStatus === GAME_STATUS.FINISHED) setFlyttet({ tekst: 'Spillet står nu under "Afsluttede spil" nederst.', tilAfsluttet: true });
      else if (game.status === GAME_STATUS.FINISHED) setFlyttet({ tekst: 'Spillet står nu oppe blandt de aktive spil.', tilAfsluttet: false });
    }
    setBusy(false);
  }

  async function skiftSynlighed() {
    setSynligBusy(true); setSynligFejl(null);
    const res = await setGameJoinable(game.id, !synlig);
    if (!res.ok) setSynligFejl(res.error || 'Kunne ikke ændre spillets synlighed.');
    setSynligBusy(false);
  }

  async function recalc() {
    setRecalcBusy(true); setRecalcMsg(null);
    const res = await callRecomputeGameScores(game.id);
    setRecalcMsg(res.ok
      ? { kind: 'ok', text: `Genberegnet for ${res.data?.players ?? '?'} spillere (${res.data?.gatedMatches ?? 0} kampe før start udeladt).` }
      : { kind: 'err', text: res.error });
    setRecalcBusy(false);
  }

  // Tør-kørsel af pulje-afregningen: facit, antal tip og point — eller hvorfor
  // puljen ikke kan afgøres. Skriver intet.
  async function afregnToer() {
    setAfregnBusy(true); setAfregnMsg(null); setAfregnPlan(null);
    const res = await callAfregnPuljeNu({ gameId: game.id, dryRun: true });
    if (!res.ok) { setAfregnMsg({ kind: 'err', text: res.error }); setAfregnBusy(false); return; }
    const d = res.data || {};
    if (!d.kanAfregnes) {
      setAfregnMsg({
        kind: d.fejl?.length ? 'err' : 'ok',
        text: d.fejl?.length
          ? `Puljen kan IKKE afgøres: ${d.aarsag}.`
          : `Puljen kan ikke afgøres endnu: ${d.aarsag}.`,
      });
    } else if (!d.tip) {
      setAfregnMsg({ kind: 'ok', text: 'Puljen kan afgøres, men ingen har afgivet et pulje-tip.' });
    } else {
      setAfregnPlan(d);
      setAfregnMsg({
        kind: 'ok',
        text: `Tør-kørsel: ${d.tip} pulje-tip ville blive afregnet mod ${(d.facit || []).join(', ')} — ${fmtPoints(d.point)} point i alt.`,
      });
    }
    setAfregnBusy(false);
  }

  // Afregn for alvor — samme kørsel som triggeren (idempotent). Kræver en
  // tør-kørsel, der fandt noget at afregne; knappen findes ikke før.
  async function afregnSkriv() {
    setAfregnBusy(true); setAfregnMsg(null);
    const res = await callAfregnPuljeNu({ gameId: game.id, dryRun: false });
    if (!res.ok) { setAfregnMsg({ kind: 'err', text: res.error }); setAfregnBusy(false); return; }
    // Svaret bærer sit eget dryRun — brug DET (samme fælde som Ompris).
    // settled 0 på et skriv betyder, at intet blev afregnet: facit, fasen
    // eller tippene har ændret sig mellem de to klik (serveren afregner kun,
    // når puljen kan afgøres, og kun de tip, der findes). Det må ikke stå som
    // «0 pulje-tip er afregnet, og stillingen er genberegnet» (QC-fund).
    const settled = Number(res.data?.settled) || 0;
    setAfregnMsg(res.data?.dryRun !== false
      ? { kind: 'err', text: 'Serveren tørkørte og skrev INTET. Prøv igen.' }
      : settled > 0
        ? { kind: 'ok', text: `${settled} pulje-tip er afregnet, og stillingen er genberegnet.` }
        : { kind: 'err', text: 'Intet blev afregnet: puljen har ændret sig siden tør-kørslen. Kør 🎖️ Afregn puljen igen for at se, hvordan den står nu.' });
    setAfregnPlan(null);
    setAfregnBusy(false);
  }

  // Tør-kørsel: hent hvad der VILLE ændre sig, og vis det. Skriver intet.
  async function omprisToer() {
    setPrisBusy(true); setPrisMsg(null); setPrisPlan(null); setPrisSkrevet(false);
    const res = await callRepriceGameOdds({ gameId: game.id, dryRun: true });
    if (!res.ok) { setPrisMsg({ kind: 'err', text: res.error }); setPrisBusy(false); return; }
    setPrisPlan(res.data);
    setPrisMsg(res.data.updated === 0
      ? { kind: 'ok', text: 'Ingen kampe ville ændre sig — oddsene er allerede i takt med modellen.' }
      : { kind: 'ok', text: `Tør-kørsel: ${res.data.updated} kampe ville få nye odds. Se listen nedenfor.` });
    setPrisBusy(false);
  }

  // Skriv for alvor. Kræver en tør-kørsel først — knappen findes ikke før.
  async function omprisSkriv() {
    const n = prisPlan?.updated ?? 0;
    // TEKSTEN SAGDE FØR "Point ændres ikke". Det er forkert, og det er præcis
    // dét, beslutningen handler om: point afregnes af kampens FROSNE odds på
    // kamp-dokumentet, ikke af tippet. Ompriser man en ikke-låst kamp, ændrer
    // man derfor værdien af tips, der ALLEREDE er afgivet — både 1X2-træffet
    // og Chancens udbetaling. Den eneste tekst, en admin læser før et
    // uigenkaldeligt klik, må ikke love det modsatte af, hvad der sker.
    if (!window.confirm(
      `Skriv nye odds på ${n} kampe i "${game.name}"?\n\n`
      + 'Allerede afgivne tips på de kampe afregnes til de NYE odds — også Chancen. '
      + 'Point, der allerede er tildelt for spillede kampe, ændres ikke.\n\n'
      + 'Låste og spillede kampe røres ikke.\n\n'
      + 'Der findes INGEN oddsHistory — det kan ikke fortrydes.',
    )) return;
    setPrisBusy(true); setPrisMsg(null);
    const res = await callRepriceGameOdds({ gameId: game.id, dryRun: false });
    if (!res.ok) { setPrisMsg({ kind: 'err', text: res.error }); setPrisBusy(false); return; }
    // `updated` tælles ens i tør og våd tilstand, så tallet alene kan ikke
    // skelne. Svaret bærer sit eget dryRun — brug DET, ellers kunne admin få
    // "2 kampe har fået nye odds" om en kørsel, der intet skrev.
    setPrisMsg(res.data?.dryRun === false
      ? { kind: 'ok', text: `${res.data.updated} kampe har fået nye odds. Listen nedenfor er kvitteringen — gem den.` }
      : { kind: 'err', text: 'Serveren tørkørte og skrev INTET. Prøv igen.' });
    // Tabellen bliver stående. Den er det eneste spor af, hvad før-oddsene var
    // — der er ingen oddsHistory, og loggen ligger i Cloud Console. Ryddes kun
    // skrive-knappen, så man ikke kan trykke to gange på et forældet grundlag.
    if (res.data?.dryRun === false) setPrisSkrevet(true);
    setPrisBusy(false);
  }

  // Beskriv et synk-resultat i én dansk sætning: kamptider, afvisninger og
  // pulje-deadline. Pulje-delen skrives ud fra serverens EKSPLICITTE status
  // (puljeLockStatus, QC bør 1 6/12 2026) — et null betød før både «ingen
  // kampe», «uændret» og «frosset», og fladen gættede på det første.
  function synkTekst(ud, toer) {
    const dele = [];
    const n = ud.aendringer?.length ?? 0;
    dele.push(toer
      ? `${n} kamptider ville blive rettet`
      : `${n} kamptider rettet`);
    // Afvisningerne SKAL stå her — ellers står en afvist flytning som et grønt
    // «0 kamptider rettet» (QC på planen).
    const liste = (a) => a.map((x) => (typeof x === 'string' ? x : x.id)).join(', ');
    if (ud.genaabninger?.length) dele.push(`${ud.genaabninger.length} afvist: en passeret kamp ville blive genåbnet for tips (${liste(ud.genaabninger)})`);
    // FORTID (Security «bør», 6/12 2026): i tør-kørslen er det IKKE en
    // afvisning — «Skriv» sender netop disse id'er med, og så flyttes de. Det
    // skal stå før klikket, hvad det koster: alles tips bliver synlige straks.
    // Ved skrivningen står kun de nye (ikke set i tør-kørslen) som afvist.
    if (ud.fortid?.length) {
      dele.push(toer
        ? `${ud.fortid.length} ville blive flyttet ind i fortiden — alles tips på ${ud.fortid.length === 1 ? 'den' : 'dem'} bliver synlige straks (${liste(ud.fortid)})`
        : `${ud.fortid.length} afvist: ville blive flyttet ind i fortiden, men stod ikke i tør-kørslen (${liste(ud.fortid)})`);
    }
    if (ud.fortidTilladt?.length) dele.push(`${ud.fortidTilladt.length} flyttet ind i fortiden — alles tips på ${ud.fortidTilladt.length === 1 ? 'den' : 'dem'} er nu synlige (${liste(ud.fortidTilladt)})`);
    if (ud.forkertRunde?.length) {
      dele.push(`${ud.forkertRunde.length} afvist: den nye dato hører til en anden ${harFaseKalender(game) ? 'dag' : 'runde'} — ret i Firebase-konsollen (${liste(ud.forkertRunde)})`);
    }
    if (ud.ikkeTjekket?.length) dele.push(`${ud.ikkeTjekket.length} kampe under 48 t ude fik IKKE tjekket deres tid hos kilden (${liste(ud.ikkeTjekket)})`);
    // Et svar uden status (en server fra før 6/12 2026) læses som før.
    const status = ud.puljeLockStatus ?? (ud.puljeLock ? 'flyttet' : (ud.puljeLockAfvist ? 'afvist' : null));
    const lockRunde = ud.puljeLock?.runde ?? ud.puljeLockAfvist?.runde ?? game.puljeLockRound;
    // «runde 3» med lille r midt i sætningen; et fasekalender-spil får sin
    // etiket («Indledende runde · dag 4») som i Udled-feltet ovenfor.
    const rundeNavn = (r) => (harFaseKalender(game) ? rundeEtiket(game, r) : `runde ${r}`);
    const deadline = `pulje-deadlinen (${rundeNavn(lockRunde)})`;
    if (status === 'flyttet' && ud.puljeLock) {
      // En deadline, der flyttes ind i fortiden, viser alles pulje-tips straks —
      // siges lige så tydeligt som en kamp i fortiden (Security «kan»).
      const eksponerer = ud.puljeLock.eksponerer
        ? ` — det er passeret: alles pulje-tips ${toer ? 'bliver' : 'er nu'} synlige`
        : '';
      dele.push(`${deadline} ${toer ? 'ville blive sat' : 'sat'} til ${formatKickoff(ud.puljeLock.tilMs)}${eksponerer}`);
    } else if (status === 'afvist') {
      dele.push(`${deadline} kunne IKKE sættes: den nuværende er allerede passeret, og en genåbning ville vise alles tip. Ret puljeLockAt i Firebase-konsollen`);
    } else if (status === 'frosset') {
      dele.push(`${deadline} er passeret og står fast — en passeret deadline flyttes ikke`);
    } else if (status === 'uaendret') {
      dele.push(`${deadline} står allerede på ${rundeOrdene(game).rundens} tidligste kickoff`);
    } else if (status === 'ingenKampe') {
      // Uden denne gren ville en grøn "0 kamptider rettet" ligne en fuldført
      // deadline-sætning, mens feltet ovenfor stadig siger "Endnu ikke sat" (QC).
      dele.push(`pulje-deadlinen kunne endnu ikke udledes — ${rundeNavn(lockRunde)} har ingen kampe med kickoff endnu`);
    }
    if (ud.mangler?.length) dele.push(`${ud.mangler.length} kilde-kampe mangler dokument`);
    if (ud.snart?.length) dele.push(`${ud.snart.length} rykket til under 48 t`);
    return dele.join('; ') + '.';
  }

  // Rødt mærke, når noget kræver et menneske — en afvist flytning eller en
  // kamp, kilden ikke svarede for, må ikke stå grønt.
  function synkKraeverBlik(ud) {
    return Boolean(ud.puljeLockAfvist || ud.genaabninger?.length || ud.fortid?.length
      || ud.fortidTilladt?.length || ud.puljeLock?.eksponerer
      || ud.forkertRunde?.length || ud.ikkeTjekket?.length || ud.mangler?.length);
  }

  // Tør-kørsel: vis hvad synken VILLE gøre — især hvilken pulje-deadline den
  // udleder. Skriver intet.
  async function synkToer() {
    setKickBusy(true); setKickMsg(null); setKickPlan(null); setKickSkrevet(false);
    const res = await callSyncGameKickoffs({ gameId: game.id, dryRun: true });
    if (!res.ok) { setKickMsg({ kind: 'err', text: res.error }); setKickBusy(false); return; }
    setKickPlan(res.data);
    setKickMsg({
      kind: synkKraeverBlik(res.data) ? 'err' : 'ok',
      text: `Tør-kørsel: ${synkTekst(res.data, true)}`,
    });
    setKickBusy(false);
  }

  // Skriv for alvor. Kræver en tør-kørsel først — knappen findes ikke før.
  // «Skriv» starter en NY kørsel med en frisk hentning, så den kan se andet
  // end tør-kørslen. Det farlige — en kamp ind i fortiden — bindes derfor til
  // det, der blev vist: kun tør-kørslens `fortid`-id'er sendes med, og serveren
  // afviser enhver anden (Security «bør», 6/12 2026). Viser alles tips straks,
  // så det bekræftes først.
  async function synkSkriv() {
    const fortidIds = (kickPlan?.fortid || []).map((a) => a.id);
    const deadlineEksponerer = Boolean(kickPlan?.puljeLock?.eksponerer);
    if ((fortidIds.length || deadlineEksponerer) && !window.confirm(
      `Skriv kamptiderne for "${game.name}"?\n\n`
      + (fortidIds.length
        ? `${fortidIds.length} kamp${fortidIds.length === 1 ? '' : 'e'} flyttes ind i fortiden (${fortidIds.join(', ')}): alles tips på ${fortidIds.length === 1 ? 'den' : 'dem'} bliver synlige med det samme, og der kan ikke længere tippes.\n\n`
        : '')
      + (deadlineEksponerer ? 'Pulje-deadlinen sættes til et passeret tidspunkt: alles pulje-tips bliver synlige med det samme.\n\n' : '')
      + 'Det kan ikke gøres om — tips, der er set, kan ikke gøres usete.',
    )) return;
    setKickBusy(true); setKickMsg(null);
    const res = await callSyncGameKickoffs({ gameId: game.id, dryRun: false, tilladFortid: fortidIds });
    if (!res.ok) { setKickMsg({ kind: 'err', text: res.error }); setKickBusy(false); return; }
    // Svaret bærer sit eget dryRun — brug DET, så en tør-kørsel ikke kan melde
    // sig som skrevet (samme fælde som Ompris).
    if (res.data?.dryRun === false) {
      setKickMsg({ kind: synkKraeverBlik(res.data) ? 'err' : 'ok', text: synkTekst(res.data, false) });
      setKickSkrevet(true);
    } else {
      setKickMsg({ kind: 'err', text: 'Serveren tørkørte og skrev INTET. Prøv igen.' });
    }
    setKickBusy(false);
  }

  // ⬇️ Synk resultater nu — manuel udløsning af den synk, minut-jobbet og
  // times-sweep'et selv kører. INGEN tør-kørsel, med vilje: sweep'et udfører
  // nøjagtig samme fulde sæsonskanning uovervåget hver time, så der findes
  // ingen beslutning, en forhåndsvisning kunne ændre — knappen fremrykker kun
  // timingen. Confirm'en navngiver i stedet konsekvenserne, især den eneste
  // ikke-idempotente: Runde-Bottens opslag lander NU, ikke ved næste sweep.
  async function resultatSynk() {
    // Turneringens ord, når spillet har en kalender (rundeOrdene) — «hele
    // sæsonen» og «en runde» er ligaens. Runde-Botten er et navn og bliver.
    const o = rundeOrdene(game);
    // En håndboldkilde (Highlightly, EHF) tjekker IKKE hele sæsonen: den slår
    // kun kampe fra de seneste tre døgn uden facit op. Har kilden også en
    // dagskvote (Highlightly), koster hvert tryk opslag af den. Siges før,
    // ikke bagefter. To evner, ikke én (QC 3/12 2026): EHF har vinduet uden kvoten.
    const vindue = harKortFacitVindue(game);
    const kvote = harDagskvote(game);
    if (!window.confirm(
      `Hent resultater for "${game.name}" hos kilden nu?\n\n`
      + (vindue
        ? `Kampe fra de seneste tre døgn, der mangler facit, slås op — det er, hvad den automatiske synk selv gør; du fremrykker den bare.${kvote ? ' Kilden har en dagskvote: hvert tryk koster ét opslag pr. kampdag af dagens kvote.' : ''}\n\n`
        : `Hele ${o.saesonen} tjekkes — det er præcis, hvad den automatiske synk selv gør hver time; du fremrykker den bare.\n\n`)
      + `Nye facit afregner point og flytter Elo og odds med det samme. Fuldender et facit en ${o.runde}, poster Runde-Botten sit opslag på liga-væggene NU (højst én gang pr. ${o.runde}) — så vælg et tidspunkt, hvor folk er vågne.`,
    )) return;
    setResBusy(true); setResMsg(null);
    const res = await callSyncGameResults(game.id);
    if (!res.ok) { setResMsg({ kind: 'err', text: res.error }); setResBusy(false); return; }
    const d = res.data;
    // En kilde uden tabel (Highlightly — grupperne regnes af kampene) giver
    // understoettet:false og ingen tabel-sætning; ikke et misvisende «0 hold».
    const tabel = d.standings?.understoettet === false ? ''
      : d.standings?.error
        ? ` Tabellen kunne ikke synkes: ${d.standings.error}.`
        : ` Tabellen: ${d.standings?.rows ?? '?'} hold, ${d.standings?.changed ? 'opdateret' : 'uændret'}.`;
    // Kampe med facit sat i hånden rører synken ikke. Siger kilden noget
    // ANDET om dem, skal et menneske se på det — enten var tastningen forkert,
    // eller kilden er. Nævnes kun, når der er nogen.
    // Bøjet som Drift-kortets linje (facitVagt.meldManuelleUenige): "1 kamp".
    const kampe = (n) => `${n} ${n === 1 ? 'kamp' : 'kampe'}`;
    const manuelle = d.manuelle?.length
      ? ` ${kampe(d.manuelle.length)} er sat i hånden og røres ikke af synken${d.manuelleUenige?.length ? ` — kilden siger noget andet om ${d.manuelleUenige.length}: ${d.manuelleUenige.map(uenigTekst).join('; ')}` : ''}.`
      : '';
    // "Intet manglede" er sandt og alligevel en halv besked i alarm-scenariet:
    // den strandede kamp er netop IKKE blandt kildens færdige kampe. Sig
    // næste skridt — og peg på KNAPPEN, ikke på en guide — ellers er alarm →
    // knap → "intet manglede" en blindgyde.
    setResMsg(d.updated > 0
      ? { kind: 'ok', text: `${kampe(d.updated)} fik nyt facit: ${(d.rettede || []).join(', ')}.${tabel} Fuldendte et facit en ${o.runde}, poster Runde-Botten på liga-væggene nu.${manuelle}` }
      : { kind: 'ok', text: `Intet manglede — de ${d.checked} færdige kampe hos kilden står allerede rigtigt.${tabel} Står en kamp stadig uden facit, ${vindue ? 'har kilden det ikke endnu, er kampen mere end tre døgn gammel, eller er det en knockoutkamp, kilden ikke har afgjort med forlænget spilletid/straffekast' : 'har kilden det ikke endnu'} — brug ✍️ Sæt eller ret facit i hånden nedenfor.${manuelle}` });
    setResBusy(false);
  }

  // ⚽ Synk kampdetaljer nu — halvleg, målscorere og tilskuertal fra livescore,
  // og målscorerne for kampe i gang lige nu (live-listen på kortet).
  //
  // INGEN confirm, modsat naboknapperne, og det er en bevidst forskel:
  // resultat-synken kan afregne point og få Runde-Botten til at poste, og
  // ompris-knappen kan ændre værdien af allerede afgivne tips. Denne kan
  // ingen af delene — forbudslisten i kampDetaljer.js udelukker result,
  // homeGoals, awayGoals og kickoff. En confirm foran en harmløs handling
  // lærer folk at klikke OK uden at læse, og så virker den ikke dér, hvor den
  // skal.
  async function kampdetaljeSynk() {
    setDetBusy(true); setDetMsg(null);
    const res = await callSyncGameKampdetaljer(game.id);
    if (!res.ok) { setDetMsg({ kind: 'err', text: res.error }); setDetBusy(false); return; }
    const d = res.data || {};
    const tilbage = (d.manglede ?? 0) - (d.skrevet ?? 0);
    if (d.afbrudt) {
      setDetMsg({ kind: 'err', text: 'Kilden afviste os (429/403), og kørslen stoppede sig selv for ikke at ramme de andre synk. Prøv igen om en time.' });
    } else if ((d.manglede ?? 0) === 0) {
      setDetMsg({ kind: 'ok', text: 'Alle færdige kampe har allerede halvleg og målscorere.' });
    } else {
      // De to afvisningstal nævnes HVER FOR SIG: de har hver sin remedie.
      // "uenige" betyder, at vores facit og kildens er forskellige — det skal
      // et menneske se på. "kunne ikke parses" betyder, at VORES parsning er
      // mangelfuld. Ét fælles tal kunne ikke sige hvilken.
      const dele = [`${d.skrevet ?? 0} kampe fik detaljer`, `${tilbage} mangler endnu`];
      if (d.uenige) dele.push(`${d.uenige} hvor kildens facit er et andet end vores`);
      if (d.uparsede) dele.push(`${d.uparsede} kunne ikke læses`);
      if (d.ukendte) dele.push(`${d.ukendte} kunne ikke kobles til kilden`);
      if (d.utilgaengelige) dele.push(`${d.utilgaengelige} hvor kilden ikke svarede`);
      // HALEN SIGES KUN, NÅR DEN ER SAND. Første udgave hængte "Afviste kampe
      // prøves igen om en uge" på ubetinget, og den sætning var direkte
      // forkert for en UKOBLET kamp: karantænen (detaljerAfvistAt) sættes kun
      // ved uenig/ulæselig. En ukoblet kamp prøves igen ved HVER kørsel og
      // bliver ved med at fejle, til koblingen rettes — så beskeden fik
      // ejeren til at vente på noget, der aldrig sker af sig selv. Det er
      // husets "korrekt er ikke komplet" i tekstform.
      const hale = [];
      if (d.uenige || d.uparsede) hale.push('Afviste kampe prøves igen om en uge');
      if (d.ukendte) hale.push('Ukoblede kampe retter sig IKKE selv — kortlægningen skal ses efter');
      if (d.utilgaengelige) hale.push('Kilden var nede; de prøves igen ved næste kørsel');
      setDetMsg({
        // Ukoblet og ulæselig kræver en hånd; uenig og nede gør ikke.
        kind: (d.uparsede || d.ukendte) ? 'err' : 'ok',
        text: `${dele.join(', ')}.${hale.length ? ` ${hale.join('. ')} — se Drift-kortet.` : ''}`,
      });
    }
    // Live-delen af knappen: kampe i gang LIGE NU (samme callable). Nævnes
    // kun, når der er nogen — "0 i gang" en tirsdag formiddag er støj.
    const lv = d.live;
    if (lv && (lv.fejl || lv.iGang > 0)) {
      const liveTekst = lv.fejl
        ? ` Live-mål fejlede: ${lv.fejl}.`
        : ` Live: ${lv.iGang} i gang, ${lv.skrevet} lister skrevet`
          + `${lv.uaendrede ? `, ${lv.uaendrede} uændrede` : ''}`
          + `${lv.uenige ? `, ${lv.uenige} uenige om stillingen` : ''}`
          + `${lv.ukendte ? `, ${lv.ukendte} uden id hos kilden` : ''}.`;
      setDetMsg((prev) => (prev ? { ...prev, text: prev.text + liveTekst } : prev));
    }
    setDetBusy(false);
  }

  async function syncLeagues() {
    setSyncBusy(true); setSyncMsg(null);
    const res = await callBackfillPlayerLeagues(game.id);
    setSyncMsg(res.ok
      ? { kind: 'ok', text: `Gennemgik ${res.data?.players ?? '?'} spillere (rettede ${res.data?.changed ?? 0}) og ${res.data?.bets ?? 0} tips (rettede ${res.data?.betsChanged ?? 0}).` }
      : { kind: 'err', text: res.error });
    setSyncBusy(false);
  }

  return (
    <div className="card mb-2" data-testid={`spil-raekke-${game.id}`}>
      <div className="flex items-center justify-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '1rem' }}>
          {game.emoji && <span aria-hidden="true" style={{ marginRight: '0.35rem' }}>{game.emoji}</span>}
          {game.name}
        </strong>
        <span className="badge badge--muted">{game.id}</span>
      </div>

      {/* EN UGYLDIG FASEKALENDER SLÅR FRA — MEN IKKE TAVST. Fladerne og
          Runde-Botten falder tilbage til ligaens «Runde N», og botten ville
          sige «sæsonen er slut» efter den indledende runde. Her ser admin
          hvorfor (serveren logger det samme). Et spil uden faser-felt
          (Superligaen, Premier League) får ingen linje. */}
      {puljeFejl.length > 0 && (
        <p className="badge badge--red" data-testid="pulje-ugyldig" role="alert"
          style={{ display: 'block', whiteSpace: 'normal', marginTop: '0.5rem' }}>
          {`⚠️ Puljen kan ikke afgøres: ${puljeFejl.join('; ')}. Pulje-tippene bliver aldrig afregnet, før det er rettet. Ret pulje (og faser) i scripts/games.mjs og kør Deploy platform med seedGames — først som tør-kørsel, så med seedGamesSkriv.`}
        </p>
      )}

      {placeringFejl.length > 0 && (
        <p className="badge badge--red" data-testid="placeringskampe-ugyldige" role="alert"
          style={{ display: 'block', whiteSpace: 'normal', marginTop: '0.5rem' }}>
          {`⚠️ Pladserne til placeringskampe er ugyldige: ${placeringFejl.join('; ')}. Indtil det er rettet, har spillet INGEN plads til kampen om 5. pladsen: serveren afviser den, og semifinalerne kan lægges ind uden den. Ret placeringskampe i scripts/games.mjs og kør Deploy platform med seedGames — først som tør-kørsel, så med seedGamesSkriv.`}
        </p>
      )}

      {kalenderFejl && (
        <p className="badge badge--red" data-testid="fasekalender-ugyldig" role="alert"
          style={{ display: 'block', whiteSpace: 'normal', marginTop: '0.5rem' }}>
          {`⚠️ Fasekalenderen er ugyldig: ${kalenderFejl.join('; ')}. Spillet vises med «Runde N» i stedet for dagens navn, Runde-Botten ser ikke de kommende faser, og ✍️ facit i hånden kender ingen knockout-kampe (intet slutresultat efter forlængelse). Ret faser i scripts/games.mjs og kør Deploy platform med seedGames — først som tør-kørsel, så med seedGamesSkriv.`}
        </p>
      )}

      {grupperFejlTekst.length > 0 && (
        <p className="badge badge--red" data-testid="grupper-ugyldige" role="alert"
          style={{ display: 'block', whiteSpace: 'normal', marginTop: '0.5rem' }}>
          {`⚠️ ${grupperFejlTekst.join('; ')}. Kampkortene viser ingen gruppe. Ret grupper i scripts/games.mjs (kopien af programfilen) og kør Deploy platform med seedGames — først som tør-kørsel, så med seedGamesSkriv.`}
        </p>
      )}
      {harGrupper(game) && <GrupperKampAdvarsel game={game} />}

      <div className="grid-2" style={{ gap: '0.75rem', marginTop: '0.75rem' }}>
        <label style={{ display: 'block' }}>
          <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: '0.25rem' }}>
            {/* GATER IKKE LÆNGERE. Feltet står stadig, fordi det bruges som
                fald-tilbage for spil uden startrunde — men står runden, er
                datoen ren oplysning. Uden den tilføjelse ville ejeren tro, at
                han flyttede spillets start ved at flytte datoen. */}
            🚦 Spil-start {Number.isFinite(game.startRound) ? '(kun oplysning)' : '(bruges til at udlede runden)'}
          </span>
          <input
            type="datetime-local" value={startAt}
            onChange={(e) => { setStartAt(e.target.value); setSaveMsg(null); }}
            style={{ width: '100%' }}
          />
        </label>

        {/* STARTRUNDEN ER DEN, DER GATER. Datoen ovenfor er kun et fald-tilbage
            for spil, der ikke har fået en runde endnu — en dato kan skære en
            runde midt over, og så bygges combi-kuponen af resten. Feltet står
            HER, ved siden af datoen, fordi det er den samme beslutning. */}
        {/* IKKE ET <label>. Et <button> er et labelable element, så et
            omsluttende <label> bliver knappens tilgængelige navn — en
            skærmlæser ville sige "Startrunde" om en knap, der hedder "Vælg
            runde". Overskriften står derfor som ren tekst, og vælgeren har sin
            egen aria-label. */}
        <div>
          <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: '0.25rem' }}>
            🔢 Startrunde
          </span>
          {vaelgRunde ? (
            <StartRundeVaelger
              game={game}
              vaerdi={startRound}
              onVaelg={(v) => { setStartRound(v); setSaveMsg(null); }}
            />
          ) : (
            <button
              type="button" className="btn btn--ghost btn--sm"
              onClick={() => setVaelgRunde(true)}
              style={{ width: '100%' }}
            >
              {startRound === '' ? 'Udledes af datoen — vælg runde…' : `${rundeEtiket(game, Number(startRound))} — skift`}
            </button>
          )}
        </div>

        {harPulje && !harPuljeRunde && (
          <label style={{ display: 'block' }}>
            <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: '0.25rem' }}>
              🎖️ Bonus-/pulje-deadline
            </span>
            <input
              type="datetime-local" value={puljeLockAt}
              onChange={(e) => { setPuljeLockAt(e.target.value); setSaveMsg(null); }}
              style={{ width: '100%' }}
            />
            {puljeRundeUdenSynk && (
              <span data-testid="pulje-runde-uden-synk"
                style={{ display: 'block', fontSize: '0.78rem', color: 'var(--c-muted)', marginTop: '0.25rem' }}>
                {`Pulje-deadlinen hører til ${rundeEtiket(game, game.puljeLockRound)}, men spillet har ingen kickoff-synk, så intet udleder den. Sæt den her — til ${rundeOrdene(game).rundens} første kickoff. Får spillet senere en kickoff-synk, flytter den deadlinen til ${rundeOrdene(game).rundens} tidligste kickoff, så længe den ikke er passeret.`}
              </span>
            )}
          </label>
        )}

        {harPulje && harPuljeRunde && (
          <div>
            <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: '0.25rem' }}>
              🎖️ Bonus-/pulje-deadline (udledt af {rundeOrd(game, game.puljeLockRound)})
            </span>
            <div className="badge badge--muted" style={{ display: 'inline-block' }}>
              {puljeMs != null
                ? formatKickoff(puljeMs)
                : 'Endnu ikke sat — kør 🗓️ Synk kamptider nu nedenfor'}
            </div>
            <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--c-muted)', marginTop: '0.25rem' }}>
              {`Sættes IKKE i hånden: udledes automatisk til ${rundeOrdene(game).rundens} tidligste kickoff ved kickoff-synken og følger med, hvis kampen flyttes — indtil den er passeret.`}
            </span>
          </div>
        )}
      </div>

      {/* Livscyklus. Adskilt fra startAt: et spil kan være gået i gang uden at
          være markeret "I gang", og et spil er ikke afsluttet, bare fordi
          sidste kamp er spillet — det er et bevidst valg, admin træffer. */}
      <label style={{ display: 'block', marginTop: '0.75rem' }}>
        <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: '0.25rem' }}>
          🏁 Status
        </span>
        <select
          value={gameStatus}
          onChange={(e) => { setGameStatusField(e.target.value); setSaveMsg(null); }}
          style={{ width: '100%', maxWidth: '20rem' }}
          aria-label={`Status for ${game.name}`}
        >
          {!game.status && <option value="">— ikke sat —</option>}
          {GAME_STATUS_VALUES.map((s) => (
            <option key={s} value={s}>{GAME_STATUS_LABEL[s]}</option>
          ))}
        </select>
      </label>
      <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: 'var(--c-muted)' }}>
        {statusHjaelp(gameStatus, game) ?? 'Vælg spillets tilstand.'}
      </p>

      {/* Synlighed. Et nyt spil bliver til i samme sekund, som det kan ses —
          med mindre der findes en måde at holde det tilbage på. Uden knappen
          var den eneste udvej at markere spillet "Afsluttet", og det er
          usandt: påmindelser stopper, og oversigten skriver Afsluttet på et
          spil, der ikke er begyndt. */}
      <div style={{ marginTop: '0.75rem' }}>
        {synlighedStyres ? (
          <>
            {manglerHaandDeadline && (
              <p className="badge badge--red" data-testid="mangler-pulje-deadline" role="alert"
                style={{ display: 'block', whiteSpace: 'normal', marginBottom: '0.5rem' }}>
                {synlig
                  ? '⚠️ Bonus-deadlinen er ikke sat. Spillet er synligt, men pulje-tippet er lukket («Endnu ikke åbnet»), og en invitation nævner ingen deadline. Sæt deadlinen i feltet ovenfor og tryk Gem, før du sender invitationer.'
                  : '⚠️ Bonus-deadlinen er ikke sat. Uden den er pulje-tippet lukket («Endnu ikke åbnet»), og en invitation nævner ingen deadline. Sæt deadlinen i feltet ovenfor og tryk Gem — FØR du viser spillet og sender invitationer.'}
              </p>
            )}
            <div className="flex items-center" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                className="btn btn--ghost btn--sm"
                onClick={skiftSynlighed}
                disabled={synligBusy}
              >
                {synligBusy ? 'Ændrer…' : (synlig ? '🙈 Skjul spillet' : '👁️ Vis spillet')}
              </button>
              <span className={`badge ${synlig ? 'badge--green' : ''}`}>
                {synlig ? 'Synligt for spillerne' : 'Skjult'}
              </span>
              {synligFejl && <span className="badge badge--red">{synligFejl}</span>}
            </div>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: 'var(--c-muted)' }}>
              {synlig
                ? 'Spillet står under "Åbne spil — deltag" og kan tilmeldes.'
                : 'Skjult: spillet står ikke under "Åbne spil — deltag", så ingen bliver budt ind, mens du gennemgår det.'}
              {' '}
              Skjult betyder KUN &quot;ikke annonceret&quot;: spillet ligger i
              enhver godkendt brugers spil-liste, kampene kan læses af alle
              godkendte, og den der kender adressen kan tilmelde sig. Vil du
              selv gennemgå kampene, så åbn /spil/{game.id} og tilmeld dig —
              en ikke-tilmeldt ser kun et Deltag-kort. Spillere, der allerede
              er tilmeldt, beholder spillet under &quot;Mine spil&quot;.
              Knappen virker med det samme; Gem rører den ikke.
            </p>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--c-muted)' }}>
            {game.externalUrl
              ? 'Synlighed styres ikke her: et eksternt spil vises altid på oversigten som link-ud.'
              : 'Synlighed styres ikke her: et afsluttet spil er altid ude af "Åbne spil — deltag".'}
          </p>
        )}
      </div>

      <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
        <button className="btn btn--sm" onClick={save} disabled={busy}>
          {busy ? 'Gemmer…' : 'Gem'}
        </button>
        {saveMsg === 'saved' && <span className="badge badge--green">Gemt ✓</span>}
        {flyttet && (
          <span ref={kvitteringRef} data-testid="flyttet-kvittering" style={{ fontSize: '0.8rem', color: 'var(--c-muted)' }}>{flyttet.tekst}</span>
        )}
        {saveMsg && saveMsg !== 'saved' && <span className="badge badge--red">{saveMsg === 'error' ? 'Kunne ikke gemme.' : saveMsg}</span>}
        <span style={{ fontSize: '0.8rem', color: 'var(--c-muted)' }}>
          Tomt felt = ingen {harPulje ? 'deadline/start' : 'fast start'}.
          {isFootball && puljeLockAt && ` Deadline: ${formatKickoff(new Date(puljeLockAt).getTime())}.`}
        </span>
      </div>

      {/* Genberegn stillingen med den aktuelle start-gate — så tidligere runders
          point fjernes fra totalerne straks efter et start-skift (fodbold). */}
      {isFootball && (
        <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <button className="btn btn--ghost btn--sm" onClick={recalc} disabled={recalcBusy}>
            {recalcBusy ? 'Genberegner…' : '🔄 Genberegn point efter start-ændring'}
          </button>
          {recalcMsg && (
            <span className={`badge ${recalcMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
              {recalcMsg.text}
            </span>
          )}
        </div>
      )}

      {/* PULJEN AFREGNES MED VILJE — en runde-pulje ("hvem når
          semifinalerne?") og et halvsæson-spil (officiel sluttabel). Ved siden af Genberegn, fordi det er samme slags
          handling: få stillingen i takt, uden at vente på et resultat. */}
      {afregnKnap && (
        <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <button className="btn btn--ghost btn--sm" onClick={afregnToer} disabled={afregnBusy}>
            {afregnBusy ? 'Regner…' : '🎖️ Afregn puljen — vis hvad der sker'}
          </button>
          {afregnPlan && (
            <button className="btn btn--sm" onClick={afregnSkriv} disabled={afregnBusy}>
              Afregn de {afregnPlan.tip} pulje-tip
            </button>
          )}
          {afregnMsg && (
            <span className={`badge ${afregnMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`} data-testid="pulje-afregn-besked">
              {afregnMsg.text}
            </span>
          )}
        </div>
      )}

      {/* Ompris kampene med den nuværende odds-model.

          Odds skrives normalt KUN om, når en kamps facit ændrer sig. En ændring
          i modellen ligger derfor død, indtil en tilfældig kamp bliver afgjort
          — og den kamp er som regel selv låst til den tid. Uden denne knap er
          enhver model-rettelse en timing-øvelse. */}
      {isFootball && (
        <div style={{ marginTop: '0.6rem' }}>
          <div className="flex items-center" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
            <button className="btn btn--ghost btn--sm" onClick={omprisToer} disabled={prisBusy}>
              {prisBusy ? 'Regner…' : '💰 Ompris kampene — vis hvad der ændrer sig'}
            </button>
            {prisPlan && prisPlan.updated > 0 && !prisSkrevet && (
              <button className="btn btn--sm" onClick={omprisSkriv} disabled={prisBusy}>
                Skriv de {prisPlan.updated} ændringer
              </button>
            )}
            {prisMsg && (
              <span className={`badge ${prisMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
                {prisMsg.text}
              </span>
            )}
          </div>
          {prisPlan && prisPlan.updated > 0 && (
            <div style={{ marginTop: '0.5rem', maxHeight: '18rem', overflowY: 'auto', fontSize: '0.85rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--c-muted)' }}>
                    <th style={{ padding: '0.15rem 0.4rem' }}>Rd</th>
                    <th style={{ padding: '0.15rem 0.4rem' }}>Kamp</th>
                    {/* Kickoff er det, beslutningen hænger på: er kampen i
                        aften med på listen eller ej? Dataen lå der i forvejen. */}
                    <th style={{ padding: '0.15rem 0.4rem' }}>Spilles</th>
                    <th style={{ padding: '0.15rem 0.4rem' }}>Før (1/X/2)</th>
                    <th style={{ padding: '0.15rem 0.4rem' }}>Efter (1/X/2)</th>
                  </tr>
                </thead>
                <tbody>
                  {prisPlan.aendringer.map((a) => (
                    <tr key={a.id} style={{ borderTop: '1px solid var(--c-border, #eee)' }}>
                      <td style={{ padding: '0.15rem 0.4rem' }}>{a.round ?? '—'}</td>
                      <td style={{ padding: '0.15rem 0.4rem' }}>{a.home} – {a.away}</td>
                      <td style={{ padding: '0.15rem 0.4rem', color: 'var(--c-muted)' }}>
                        {a.kickoff ? formatKickoff(a.kickoff) : '—'}
                      </td>
                      <td style={{ padding: '0.15rem 0.4rem', color: 'var(--c-muted)' }}>
                        {a.foer ? `${fmtDec(a.foer['1'], 2)} / ${fmtDec(a.foer.X, 2)} / ${fmtDec(a.foer['2'], 2)}` : '—'}
                      </td>
                      <td style={{ padding: '0.15rem 0.4rem' }}>
                        <strong>{fmtDec(a.efter['1'], 2)} / {fmtDec(a.efter.X, 2)} / {fmtDec(a.efter['2'], 2)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 🗓️ Synk kamptider nu — den manuelle udløsning af det daglige kickoff-
          job. Vises for ETHVERT spil med en kickoff-synk (harKickoffSynk), ikke
          kun rundebaserede: også Superligaen (fast puljeLockAt) har brug for at
          kunne hente flyttede kamptider med vilje uden at vente på jobbet kl.
          06:10. For et spil med rundebaseret pulje-deadline sætter synken OGSÅ
          puljeLockAt (tidligste kickoff i runden) med det samme — for de øvrige
          rører den kun kamptiderne. Tør-kørsel først. */}
      {harKickoffSynk(game) && (
        <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <button className="btn btn--ghost btn--sm" onClick={synkToer} disabled={kickBusy}>
            {kickBusy ? 'Synker…' : '🗓️ Synk kamptider nu — vis hvad der ændrer sig'}
          </button>
          {kickPlan && !kickSkrevet && (
            <button className="btn btn--sm" onClick={synkSkriv} disabled={kickBusy}>
              Skriv
            </button>
          )}
          {kickMsg && (
            <span className={`badge ${kickMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
              {kickMsg.text}
            </span>
          )}
        </div>
      )}

      {/* ⬇️ Synk resultater nu — remediet, den strandede-alarm i 🩺 Driftstatus
          peger på. Gate't på harResultatSynk (allowlisten over IMPLEMENTEREDE
          providere), aldrig på !!sync.provider: et spil kan seedes med en
          provider, serveren ikke har endnu, og så ville knappen kun kunne
          fejle. ⬇️ og ikke 🔄 — 🔄 er optaget af Genberegn ovenfor, og TourTab
          bruger allerede ⬇️ om præcis denne handling. */}
      {harResultatSynk(game) && (
        <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <button className="btn btn--ghost btn--sm" onClick={resultatSynk} disabled={resBusy}>
            {resBusy ? 'Henter…' : '⬇️ Synk resultater nu'}
          </button>
          {resMsg && (
            <span className={`badge ${resMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
              {resMsg.text}
            </span>
          )}
        </div>
      )}

      {/* ✍️ Sæt eller ret facit i hånden — NØDBREMSEN. Lige under "⬇️ Synk
          resultater nu", fordi det er dér, man leder, når et facit mangler
          eller er forkert, og dér alarmen og synk-knappens "intet manglede"
          sender ejeren hen (trin 0b). For ALLE kampspil — gate't på
          erKampspil, ikke på en synk-evne: et spil uden kilde har mest brug
          for den. "Lad synken overtage igen" vises derimod kun for spil MED
          resultat-synk (harResultatSynk) — uden synk er der intet at give
          kampen tilbage til. */}
      {erKampspil(game) && <ManuelFacit game={game} harSynk={harResultatSynk(game)} />}

      {/* 📥 Læg næste fases kampe ind (D9) — LIGE EFTER ✍️: natten efter en
          fase er arbejdsgangen «sæt facit → læg næste fase ind», og det er
          hertil udeblivelses-alarmen (Drift → faseKampe) sender ejeren (trin
          0b). Gate't på evnen forventerFaseKampe (åbent/igangværende kampspil
          med gyldig fasekalender) — samme helper som callablen, Drift-kortet
          og sweep'et. Superligaen og Premier League har ingen kalender og får
          den ikke. Har spillet en kilde til næste fases kampe (faseKampKilde,
          i dag dame-EM fra EHF), står «📋 Hent fra …» INDE i panelet, ved
          rækkerne den udfylder — ikke her: den opretter intet selv. */}
      {forventerFaseKampe(game) && <FaseKampe game={game} />}

      {/* ⚽ Synk kampdetaljer nu — halvleg, målscorere og tilskuertal, og
          live-målene for kampe i gang.
          PLACERET HER, lige under "⬇️ Synk resultater nu", fordi det er
          kampdata: en administrator, der savner en målscorer på et kampkort,
          leder dér, hvor kampenes andre synk-knapper står — ikke under en
          fane, der tilfældigvis deler datamodel (trin 0b).

          Gate't på harKampdetaljer, som er nøglet på SPILLET og ikke på
          facit-provideren. Livescore er en tredje, ortogonal kilde, så
          harResultatSynk ville være en proxy-gate — den ville tilfældigvis
          passe i dag og give et fremtidigt spil en knap, hvis kald kun kan
          fejle. Det er puljeLockRound-fejlen. */}
      {harKampdetaljer(game) && (
        <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <button className="btn btn--ghost btn--sm" onClick={kampdetaljeSynk} disabled={detBusy}>
            {detBusy ? 'Henter…' : '⚽ Synk kampdetaljer nu'}
          </button>
          {detMsg && (
            <span className={`badge ${detMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
              {detMsg.text}
            </span>
          )}
        </div>
      )}

      {/* Liga-medlemskabet står både på spillerne (hvem ser hvis point) og på
          tippene (hvem ser hvis tip efter kickoff). Serveren holder begge dele
          opdateret — knappen genopbygger dem ud fra ligaernes memberUids. */}
      <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
        <button className="btn btn--ghost btn--sm" onClick={syncLeagues} disabled={syncBusy}>
          {syncBusy ? 'Genopbygger…' : '🔐 Genopbyg liga-adgang til stilling og tips'}
        </button>
        {syncMsg && (
          <span className={`badge ${syncMsg.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>
            {syncMsg.text}
          </span>
        )}
      </div>

      {/* 🔁 Kopiér ligaerne — OGSÅ her, ikke kun under 🧑‍🤝‍🧑 Liga-medlemmer:
          ejeren ledte efter den her, hvor resten af sæsonstarten bor (synk,
          ompris, vis spillet). Genfindelighed vinder over intern konsistens
          (CLAUDE.md trin 0b). Samme kort og samme gate (harLigaKopi — evnen,
          spillets forgænger) som på Liga-medlemmer — også fluebenene, hvor
          admin vælger, hvilke ligaer der kopieres. Der er intet at hente igen
          her efter en våd kørsel (onSkrevet er kortets no-op-standard). */}
      {harLigaKopi(game) && (
        <div style={{ marginTop: '0.8rem' }}>
          <LigaKopiKort game={game} kildeNavn={kildeNavn || game.forgaenger} />
        </div>
      )}
    </div>
  );
}

export default function GameScheduleTab() {
  const { games, loading } = useGames();
  // Aktive først, så «Afsluttede spil» nederst — begge nyeste først (den delte
  // sortering i spilOrden.js, samme som 🎮 Spil). Ikke foldet sammen: advarslen
  // AFSLUTTET_UDEN_AFREGNING på et afsluttet spil må ikke gemmes bag et klik.
  const { aktive, afsluttede } = delAfsluttede(games);
  // kildeNavn slås op i HELE listen, ikke i sektionen: PL-foråret (aktivt) har
  // efteråret (afsluttet) som forgænger.
  const raekke = (g) => (
    <GameRow key={g.id} game={g} kildeNavn={games.find((x) => x.id === g.forgaenger)?.name} />
  );
  // ÉT array med keys under SAMME forælder — ikke to containere. Skifter Gem
  // et spils status til/fra Afsluttet, flytter rækken over/under overskriften;
  // med samme forælder bevarer React rækkens state («Gemt ✓», tør-kørsler),
  // mens to containere ville tegne den forfra og tabe kvitteringen.
  const raekker = [
    ...aktive.map(raekke),
    ...(afsluttede.length > 0
      ? [<h2 key="afsluttede-overskrift" className="card__title" style={{ margin: '1.5rem 0 0.75rem' }}>Afsluttede spil</h2>]
      : []),
    ...afsluttede.map(raekke),
  ];

  if (loading) return <div className="spinner" role="status" aria-label="Indlæser" />;
  if (!games?.length) return <p style={{ color: 'var(--c-muted)' }}>Ingen spil fundet.</p>;

  return (
    <div>
      <p style={{ marginTop: 0, color: 'var(--c-muted)' }}>
        Styr hvornår hvert spil går i gang, og hvornår bonus-/pulje-tippet lukker. Bonus-deadline er
        uafhængig af kamp-programmet — så du kan holde bonus-tippet åbent efter runde 1, indtil flere
        spillere er kommet med.
      </p>
      {raekker}
    </div>
  );
}
