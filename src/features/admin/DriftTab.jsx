/**
 * DriftTab — Admin → 🩺 Driftstatus: kører synk-maskineriet, og er der
 * alarmer, et menneske skal se? Ejeren skal ALDRIG åbne GCP for det her.
 *
 * Kortene tegnes pr. FORVENTET kørsel (afledt af spillene med synk-provider —
 * ikke pr. dokument): en funktion, der aldrig har skrevet, er sit eget kort,
 * ikke et hul i listen. "Forældet" afgøres af serverens egen
 * naesteForventetFoer — klienten gætter aldrig kadencen.
 *
 * Kortene står i grupper pr. spil (driftGrupper): Platformen øverst, så
 * spillene i spiloversigtens rækkefølge (spilOrden.delAfsluttede — aktive
 * først, nyeste øverst), til sidst spil-id'er, der ikke står i spillisten.
 * Et AFSLUTTET spil har ingen forventede kort og viser kun de dokumenter, der
 * er et problem (fejl, advarsel eller forsinket) — et rødt eller gult kort kan
 * aldrig gemme sig.
 */
import { httpsCallable } from 'firebase/functions';
import { useState } from 'react';
import { functions } from '../../firebase';
import { useGames } from '../games/useGames';
import { useDriftStatus, ukvitterede } from './useDriftStatus';
import { callSendDriftAlarmMailNu, callFyrTestAlarm } from './adminActions';
import {
  harKickoffSynk, harKampdetaljer, harResultatSynk, forventerPaamindelser,
} from '../games/spilEvner';
import { forventerFacit, forventerFaseKampe } from '../../lib/facit';
import { formatKickoff } from '../../lib/daDate';
import { delAfsluttede, erAfsluttet } from '../games/spilOrden';
import { GAME_STATUS, GAME_STATUS_LABEL } from '../../lib/constants';

const TYPE_NAVN = {
  sweep: 'Times-sweep (facit + tabel)',
  minut: 'Minut-synk (kampdage)',
  livemaal: 'Live-mål (kampe i gang)',
  kickoff: 'Daglig kickoff-synk',
  reminder: 'Daglig tip-påmindelse',
  facitvagt: 'Facit-vagt (spil uden synk)',
  fasekampe: 'Fasekampe-vagt (næste fases kampe)',
  postbud: 'Alarm-mail (hvert 15. min)',
};

function niveauFarve(niveau) {
  if (niveau === 'fejl') return 'var(--c-err)';
  if (niveau === 'advarsel') return '#b8860b';
  return 'var(--c-pitch)';
}

/**
 * Er kortet forsinket? Serverens egen frist — aldrig en gættet kadence.
 * SAMME regel og signatur som erForsinket i functions-platform/postbud.js,
 * og den ENE regel for både kortets røde «HAR IKKE KØRT» og driftGrupper's
 * filter for afsluttede spil — de to må ikke kunne være uenige.
 */
export function erForsinket(k, nowMs) {
  return k?.naesteForventetFoer != null && nowMs > k.naesteForventetFoer;
}

function StatusKort({ forventet, doc, nu }) {
  // Serverens egen forventning afgør "forældet" — mangler dokumentet helt,
  // har kørslen aldrig skrevet (gråt: nyt maskineri afventer første kørsel).
  const forsinket = erForsinket(doc, nu);
  const niveau = !doc ? 'afventer' : (forsinket ? 'fejl' : doc.niveau);
  const farve = niveau === 'afventer' ? 'var(--c-muted)' : niveauFarve(niveau);
  return (
    <div className="card" style={{ marginBottom: '0.6rem', borderLeft: `4px solid ${farve}` }}>
      <div className="flex items-center justify-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        {/* Kun kørslens navn: spillet står i gruppens overskrift (klientens
            eget spilnavn — serveren kender kun gameId). */}
        <strong>{TYPE_NAVN[forventet.type] || forventet.type}</strong>
        <span className="badge badge--muted" style={{ color: farve, fontWeight: 700 }}>
          {niveau === 'afventer' ? 'afventer første kørsel'
            : forsinket ? 'HAR IKKE KØRT til tiden'
              : niveau === 'ok' ? 'ok' : niveau}
        </span>
      </div>
      {doc ? (
        <>
          <p style={{ whiteSpace: 'pre-line', margin: '0.35rem 0 0', fontSize: '0.9rem' }}>{doc.besked}</p>
          <p style={{ margin: '0.3rem 0 0', color: 'var(--c-muted)', fontSize: '0.78rem' }}>
            {doc.koertAt ? `Sidst kørt (skema): ${formatKickoff(doc.koertAt)}` : 'Skemaet har endnu ikke kørt'}
          </p>
        </>
      ) : (
        <p style={{ margin: '0.35rem 0 0', color: 'var(--c-muted)', fontSize: '0.9rem' }}>
          Har endnu ikke skrevet status — nyt maskineri, eller noget er galt med selve skrivningen
          (så står fejlen i functions-loggen).
        </p>
      )}
    </div>
  );
}

function AlarmKort({ alarm }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kvitteret = !!alarm.kvitteretAt;
  async function kvitter() {
    setBusy(true); setErr('');
    try {
      await httpsCallable(functions, 'kvitterDriftAlarm')({ alarmId: alarm.id });
    } catch (e) {
      setErr(e?.message || 'Kunne ikke kvittere.');
    }
    setBusy(false);
  }
  return (
    <div className="card" style={{ marginBottom: '0.6rem', borderLeft: `4px solid ${kvitteret ? 'var(--c-muted)' : 'var(--c-err)'}` }}>
      {/* Titlen kommer fra serveren (driftlog.js ALARM_TYPER), så kortet og
          alarm-mailen siger det samme om samme hændelse. Gamle dokumenter
          uden feltet falder tilbage på typen. */}
      <p style={{ margin: '0 0 0.2rem', fontSize: '0.9rem', fontWeight: 700 }}>{alarm.titel || alarm.type}</p>
      <p style={{ margin: 0, fontSize: '0.9rem', whiteSpace: 'pre-line' }}>{alarm.besked}</p>
      <p style={{ margin: '0.3rem 0 0', color: 'var(--c-muted)', fontSize: '0.78rem' }}>
        Set {alarm.antal} gang{alarm.antal === 1 ? '' : 'e'} · første {formatKickoff(alarm.foersteSetAt)}
        {' · '}seneste {formatKickoff(alarm.sidstSetAt)}
        {kvitteret ? ' · kvitteret' : ''}
      </p>
      {err && <p className="badge badge--red" style={{ marginTop: '0.3rem' }}>{err}</p>}
      {alarm.kraeverKvittering && !kvitteret && (
        <button className="btn btn--sm" style={{ marginTop: '0.4rem' }} disabled={busy} onClick={kvitter}>
          Kvittér — jeg har set den
        </button>
      )}
    </div>
  );
}

/**
 * «Send alarm-mail nu» og «Send en test-alarm» — postbudets to «start med
 * vilje»-veje (CLAUDE.md: en funktion, der kun kan startes af et skema, er
 * ikke færdig). Serverens svar vises som tekst — et klik må aldrig være tavst.
 */
function AlarmKnapper() {
  const [busy, setBusy] = useState(false);
  const [svar, setSvar] = useState('');
  const [niveau, setNiveau] = useState('ok');
  const [err, setErr] = useState('');
  async function sendNu() {
    setBusy(true); setErr(''); setSvar('');
    const r = await callSendDriftAlarmMailNu();
    // Serverens niveau følger med: et «fejl»-svar (SMTP mangler, ingen
    // modtager) må ikke stå som neutral tekst og ligne en succes (QC).
    if (r.ok) { setSvar(r.data?.besked || 'Postbudet kørte.'); setNiveau(r.data?.niveau || 'ok'); }
    else setErr(r.error);
    setBusy(false);
  }
  async function testAlarm() {
    setBusy(true); setErr(''); setSvar('');
    const r = await callFyrTestAlarm();
    if (r.ok) {
      setNiveau('ok');
      setSvar('Test-alarmen er oprettet. Mailen bør komme inden for 15 min (næste postbud) — '
        + 'eller tryk Send alarm-mail nu. Kvittér alarmen herunder bagefter; så forsvinder den.');
    } else {
      setErr(r.error);
    }
    setBusy(false);
  }
  return (
    <div style={{ margin: '0 0 0.8rem' }}>
      <p style={{ margin: '0 0 0.4rem', color: 'var(--c-muted)', fontSize: '0.85rem' }}>
        Test kæden: send en test-alarm, se mailen komme, og kvittér den.
      </p>
      <div className="flex" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <button className="btn btn--sm" disabled={busy} onClick={sendNu}>📨 Send alarm-mail nu</button>
        <button className="btn btn--sm" disabled={busy} onClick={testAlarm}>🧪 Send en test-alarm</button>
      </div>
      {svar && (
        <p
          className={niveau === 'fejl' ? 'badge badge--red' : undefined}
          style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', color: niveau === 'advarsel' ? '#b8860b' : undefined }}
        >
          {svar}
        </p>
      )}
      {err && <p className="badge badge--red" style={{ marginTop: '0.4rem' }}>{err}</p>}
    </div>
  );
}

/**
 * Kørsler uden spil — alarm-postbudet. Holdes ADSKILT fra
 * forventedeKoersler(games), som er matrixen maskineri × spil og testet som
 * sådan: et globalt kort i dén liste ville give Touren et kort, den ikke har
 * (QC på planen). Uden kortet er et postbud, der aldrig har kørt, usynligt.
 */
export function globaleKoersler() {
  return [{ type: 'postbud', gameId: null, gameNavn: 'Platformen' }];
}

/**
 * Forventede kørsler — matrixen maskineri × spil — afledt af spillenes egne
 * felter, så klienten følger serveren (QC-fund: ellers står en tavst
 * fejlende synk uden "afventer"-kort). Ren funktion, så hver række i
 * matrixen kan testes med vilkårlige spil-id'er.
 *
 *   sweep      spil med resultat-synk (harResultatSynk — allowlisten over
 *              IMPLEMENTEREDE providere, aldrig !!sync.provider: et spil kan
 *              seedes med en provider, serveren ikke har, og så kommer der
 *              aldrig et sweep-kort — kun et gråt "afventer" for evigt)
 *   kickoff    kun kilder med en kickoff-provider (harKickoffSynk)
 *   livemaal   kun spil med livescore-kortlægning (harKampdetaljer) — jobbet
 *              har intet søskende-job, der opdager, at det er holdt op med
 *              at fyre (QC-fund, opgave #85); et gråt "afventer"-kort er det
 *              mindste, der gør fraværet synligt. Skrives kun på kampdage, så
 *              naesteForventetFoer er null, og kortet bliver aldrig rødt af
 *              stilhed — kun af en fejlet kørsel.
 *   reminder   egen gate (samme prædikat som 09-jobbet, IKKE sync.provider)
 *   fasekampe  spil, der forventer næste fases kampe (forventerFaseKampe,
 *              src/lib/facit.js — åbent/igangværende kampspil MED gyldig
 *              fasekalender), med eller uden synk: samme helper som
 *              📥-knappen, callablen og sweep'et (facitVagt.faseKampeVagt).
 *              Superligaen og Premier League har ingen kalender og intet kort.
 *   facitvagt  aktive kampspil UDEN synk (forventerFacit, src/lib/facit.js —
 *              spejl af serverens). Strandede-alarmen for dem kører i
 *              sweep'et (facitVagt.js), men de har intet sweep-kort, og en
 *              vagt, der aldrig har kørt, må ikke være usynlig. Serveren
 *              udelukker spillene i SYNCED_GAMES; klienten udelukker spil med
 *              harResultatSynk — SAMME helper som sweep-rækken og som
 *              Spil-tidsplanens knapper, så de tre flader ikke kan være
 *              uenige. Før stod her !g.sync?.provider: et spil med en endnu
 *              ikke implementeret provider fik så hverken sweep (serveren
 *              synker det ikke) eller facit-vagt-kort — vagten kørte tavst.
 *              At helperen og SYNCED_GAMES er samme sæt, binder
 *              syncProviders.test.js (paritet mod spilEvner.js).
 *
 * Holdes som ét sæt, så en tredje kilde er én rettelse — ikke endnu et
 * hardkodet provider-navn spredt i fladen.
 */
export function forventedeKoersler(games) {
  return [
    ...(games || []).filter(harResultatSynk).flatMap((g) => [
      { type: 'sweep', gameId: g.id, gameNavn: g.name },
      ...(harKickoffSynk(g) ? [{ type: 'kickoff', gameId: g.id, gameNavn: g.name }] : []),
      ...(harKampdetaljer(g) ? [{ type: 'livemaal', gameId: g.id, gameNavn: g.name }] : []),
    ]),
    // Et pauset spil beholder sit påmindelses-kort: pausen er kortets
    // indhold, ikke dets fravær.
    ...(games || []).filter(forventerPaamindelser).map((g) => ({ type: 'reminder', gameId: g.id, gameNavn: g.name })),
    ...(games || []).filter((g) => forventerFacit(g) && !harResultatSynk(g))
      .map((g) => ({ type: 'facitvagt', gameId: g.id, gameNavn: g.name })),
    // Næste fases kampe (D9.4): samme helper som knappen, callablen og
    // sweep'et — med eller uden synk.
    ...(games || []).filter(forventerFaseKampe)
      .map((g) => ({ type: 'fasekampe', gameId: g.id, gameNavn: g.name })),
  ];
}

const TYPE_ORDEN = Object.keys(TYPE_NAVN);
function typeIndeks(type) {
  const i = TYPE_ORDEN.indexOf(type);
  return i < 0 ? TYPE_ORDEN.length : i;
}
/** Øvrige dokumenter i en gruppe: TYPE_NAVN-rækkefølge, ukendte typer sidst. */
function efterType(a, b) {
  return typeIndeks(a.type) - typeIndeks(b.type) || String(a.type).localeCompare(String(b.type));
}
const noegle = (k) => `${k.type}-${k.gameId}`;
const somKort = (d) => ({ forventet: { type: d.type, gameId: d.gameId }, doc: d });

/**
 * Er dokumentet et problem, ejeren skal se? Fejl, advarsel, et ukendt niveau
 * (hellere vist end skjult) eller forsinket. Kun et ok, ikke-forsinket
 * dokument er det ikke.
 */
export function erProblem(doc, nowMs) {
  return doc.niveau !== 'ok' || erForsinket(doc, nowMs);
}

/**
 * Kørslerne grupperet pr. spil — ren funktion, testet uden render.
 *
 * Rækkefølge:
 *   1. Platformen — kørsler uden spil (postbudet). Et rødt postbud betyder,
 *      at alarmkæden er død, så det står øverst.
 *   2. Spillene i delAfsluttede-orden (samme som 🎮 Spil og Spil-tidsplan):
 *      aktive, så afsluttede, begge nyeste først. Ingen egen sortering.
 *   3. Spil-id'er, der ikke findes i spillisten (forældreløse dokumenter),
 *      én gruppe pr. id, sorteret på id. Status kendes ikke, så ALT vises.
 *
 * Inden i en gruppe: de forventede kort i matrixens rækkefølge, så øvrige
 * dokumenter (typisk minut-synken) i TYPE_NAVN-rækkefølge. Tomme grupper
 * udelades.
 *
 * Reglen for afsluttede spil står HER og kun her (én vagt): et kendt,
 * afsluttet spil har ingen forventede kort — heller intet «afventer» — og
 * viser kun dokumenter, der er et problem (erProblem). forventedeKoersler er
 * med vilje uændret: den følger serveren, og serveren kører stadig sweep og
 * kickoff for afsluttede spil (functions-platform/index.js). Garantien:
 * hvert dokument, der er et problem, står i præcis én gruppe — uanset type,
 * spilstatus, og om spillet findes i listen.
 *
 * @returns {Array<{ key: string, titel: string, afsluttet: boolean, ukendt: boolean,
 *   kort: Array<{ forventet: {type: string, gameId: string|null}, doc: object|undefined }> }>}
 */
export function driftGrupper(games, status, nowMs) {
  const docs = status || [];
  const docAf = new Map(docs.map((d) => [noegle(d), d]));
  const grupper = [];

  const medForventede = (forventede, hoererTil) => {
    const brugt = new Set(forventede.map(noegle));
    return [
      ...forventede.map((f) => ({ forventet: f, doc: docAf.get(noegle(f)) })),
      ...docs.filter((d) => hoererTil(d) && !brugt.has(noegle(d))).sort(efterType).map(somKort),
    ];
  };

  grupper.push({
    key: 'platform', titel: 'Platformen', afsluttet: false, ukendt: false,
    kort: medForventede(globaleKoersler(), (d) => d.gameId == null || d.gameId === ''),
  });

  const { aktive, afsluttede } = delAfsluttede(games);
  const alleForventede = forventedeKoersler(games);
  for (const g of [...aktive, ...afsluttede]) {
    const afsluttet = erAfsluttet(g);
    const kort = afsluttet
      ? docs.filter((d) => d.gameId === g.id && erProblem(d, nowMs)).sort(efterType).map(somKort)
      : medForventede(alleForventede.filter((f) => f.gameId === g.id), (d) => d.gameId === g.id);
    grupper.push({ key: `spil-${g.id}`, titel: g.name || g.id, afsluttet, ukendt: false, kort });
  }

  const kendte = new Set((games || []).map((g) => g.id));
  const ukendte = [...new Set(docs.map((d) => d.gameId)
    .filter((id) => id != null && id !== '' && !kendte.has(id)))].sort();
  for (const id of ukendte) {
    grupper.push({
      key: `ukendt-${id}`, id, titel: `${id} (findes ikke i spillisten)`, afsluttet: false, ukendt: true,
      kort: docs.filter((d) => d.gameId === id).sort(efterType).map(somKort),
    });
  }

  return grupper.filter((gr) => gr.kort.length > 0);
}

// spilMangler: spillisten er tom (læsefejl — useGames sætter [] uden fejl).
// Så er «findes ikke i spillisten» ikke et fund om kortet, men om listen, og
// slette-rådet må ikke stå: det ville få ejeren til at slette et levende kort.
function Gruppe({ gruppe, nu, spilMangler }) {
  const overskriftId = `drift-gruppe-${gruppe.key}`.replace(/\s/g, '_');
  const titel = spilMangler && gruppe.ukendt ? gruppe.id : gruppe.titel;
  return (
    <section aria-labelledby={overskriftId} style={{ marginBottom: '0.9rem' }}>
      <h4 id={overskriftId} style={{ margin: '0.6rem 0 0.4rem' }}>
        {gruppe.afsluttet ? `${titel} ` : titel}
        {gruppe.afsluttet && (
          <span style={{ color: 'var(--c-muted)', fontWeight: 400 }}>· {GAME_STATUS_LABEL[GAME_STATUS.FINISHED]}</span>
        )}
      </h4>
      {gruppe.ukendt && !spilMangler && (
        <p style={{ margin: '0 0 0.4rem', color: 'var(--c-muted)', fontSize: '0.85rem' }}>
          Kortene hører til et spil-id, der ikke står i spillisten, fx et slettet eller endnu ikke
          oprettet spil. Står det stadig i synken, skrives kortet igen ved næste kørsel. Ellers kan
          det slettes i Firestore-konsollen (collection driftlog).
        </p>
      )}
      {gruppe.kort.map(({ forventet, doc }) => (
        <StatusKort key={noegle(forventet)} forventet={forventet} doc={doc} nu={nu} />
      ))}
    </section>
  );
}

export default function DriftTab() {
  // loading: spillisten kommer fra sin egen lytter. Før den har svaret, er
  // games [] — og så stod hvert spils kort som «findes ikke i spillisten».
  const { games, loading: spilHentes } = useGames();
  const { status, alarmer, loading, error } = useDriftStatus();

  const nu = Date.now();
  const grupper = driftGrupper(games, status, nu);
  const spilMangler = !spilHentes && (games || []).length === 0;
  const aabneAlarmer = alarmer.filter((a) => !a.loestAt);
  const skalKvitteres = ukvitterede(alarmer);

  return (
    <div>
      <p style={{ color: 'var(--c-muted)', margin: '0 0 1rem', fontSize: '0.9rem' }}>
        Kører maskineriet — og er der noget, du skal se? Historikken bor i functions-loggen;
        her står kun NU-billedet. Minut-synken skriver kun på kampdage — sweepet er dens alarm.
        Nye alarmer og kørsler, der fejler eller udebliver, mailes til administratorerne inden for 15 min.
        {' '}Kørslerne står under hvert sit spil, de aktive først og nyeste øverst. Sættes et spil
        til Afsluttet under 🗓️ Spil-tidsplan, forsvinder det herfra og kommer kun igen, hvis en af
        dets kørsler fejler, advarer eller ikke har kørt til tiden.
      </p>

      {error && <p className="badge badge--red">{error}</p>}
      {loading && !error && <p style={{ color: 'var(--c-muted)' }}>Henter…</p>}

      {!loading && !error && (
        <>
          <h3 style={{ margin: '0 0 0.5rem' }}>
            🔔 Alarmer {aabneAlarmer.length === 0 ? '— ingen åbne' : `(${aabneAlarmer.length} åbne, ${skalKvitteres.length} venter på dig)`}
          </h3>
          <AlarmKnapper />
          {aabneAlarmer.map((a) => <AlarmKort key={a.id} alarm={a} />)}

          <h3 style={{ margin: '1rem 0 0.5rem' }}>🩺 Kørsler</h3>
          {/* Status-dokumenter UDEN et forventet kort vises også (driftGrupper)
              — ikke kun minut-synkens. Driver klientens afledte liste fra
              serverens SYNCED_GAMES (QC-fund), må et rødt dokument aldrig
              kunne gemme sig i hullet. Kun et ok-kort for et kendt, afsluttet
              spil udelades. Et fraværende minut-dokument er normalt. */}
          {/* Alarmerne ovenfor venter ikke på spillisten — kun kørslerne gør. */}
          {spilHentes && <p style={{ color: 'var(--c-muted)' }}>Henter spillene…</p>}
          {spilMangler && (
            <p className="badge badge--red">
              Spillisten er tom eller kunne ikke hentes. Kørslerne står derfor under spillets id, og
              der vises ingen forventede kort. Intet er skjult — genindlæs siden.
            </p>
          )}
          {!spilHentes && grupper.map((gr) => (
            <Gruppe key={gr.key} gruppe={gr} nu={nu} spilMangler={spilMangler} />
          ))}
        </>
      )}
    </div>
  );
}
