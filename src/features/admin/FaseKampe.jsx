/**
 * 📥 Læg næste fases kampe ind (Admin → 🗓️ Spil-tidsplan) — D9.
 *
 * PLACERING (CLAUDE.md trin 0b): lige efter ✍️ Sæt eller ret facit i hånden.
 * Natten efter en fase er arbejdsgangen «sæt facit → læg næste fase ind», og
 * det er hertil udeblivelses-alarmen (Drift → `faseKampe`) sender ejeren.
 *
 * GATE: forventerFaseKampe(game) — evnen «kalenderen ved, at en fase kommer»
 * (src/lib/facit.js, delt med callablen, Drift-kortet og sweep'et). Ikke
 * sporten og ikke fravær af synk.
 *
 * ORDLYD: panelet hedder stadig «Læg … ind» — det er DET, det gør. For et spil
 * UDEN kilde (Håndbold-VM 2027) står ordet «Hent» ingen steder: ejeren taster
 * det, kampprogrammet og TV viser.
 *
 * 📋 HENT FRA EHF (10/12 2026, ejerens ønske) — kun for et spil med et
 * fase-katalog hos kilden (faseKampKilde, nøglet på SPILLET: i dag dame-EM).
 * Knappen UDFYLDER rækkerne (fletForslag: tomme rækker erstattes, tastede
 * bevares) og opretter INTET: den nulstiller en gammel plan, kalder aldrig
 * opret-kaldet, og rækkerne går gennem samme tør-kørsel og samme serverregler
 * som håndtastede. Serveren (functions-platform/faseForslag.js) melder i
 * stedet for at udfylde, når den ikke kan stå inde for en række (ingen hold,
 * en anden fase hos EHF, en fremmed kamp i en knockout-fase …). En række
 * fra kilden bærer mærket «fra EHF», til datoen eller et hold rettes (en
 * tastet tid bevarer mærket og krydstjekket). Emojien er 📋, ikke
 * ⬇️: ⬇️ er «Synk resultater nu» på samme fane, og den SKRIVER (QC).
 * KRYDSTJEK: et forslag i en knockout-fase efter en gruppefase holdes op mod
 * 📊 Grupper (grupperOversigt) — det eneste net under en forkert id-mapning,
 * som hverken datoen eller serverens V9 kan se. På en dag med en
 * placeringskamp tjekkes OGSÅ de håndtastede rækker (QC B1a).
 *
 * KAMPEN OM 5. PLADSEN (dame-EM, ejeren 3/12 2026) ligger i semifinalernes
 * runde. På en dag med en plads til en placeringskamp (faser.placeringerIRunde)
 * får hver række en VÆLGER: «En af semifinalerne» / «Kampen om 5. pladsen».
 * Den starter UDEN valg, og «Vis» venter på et (QC kan). Mærket sendes som
 * `placeringskamp`, og serveren (faseKampe.js V13) afgør resten. En
 * kilde-række bevarer «fra EHF», når vælgeren ændres — og afviger valget fra
 * kildens mærke, siges det ved rækken (QC B1b).
 *
 * FORMULAREN (ejerens valg 3/11): dato, tid i DANSK tid og to rullelister fra
 * spillets egen holdliste. Klienten fortolker intet: den sender felterne, og
 * serveren (functions-platform/faseKampe.js) udleder dagen, validerer hver
 * regel og priser kampen. Gangen er husets tør → skriv:
 *   1. «Vis hvad der oprettes» — serverens tør-kørsel: en tabel med dag,
 *      ugedag, dato og tid i dansk tid (den eneste kontrol af det tastede),
 *      odds, fejl pr. linje og advarsler,
 *   2. først DA, og kun uden fejl, dukker «Opret de N kampe» op — og den
 *      opretter PRÆCIS tør-kørslens plan med dens aftryk. Er noget ændret
 *      imens (et facit, en pris, en kamp), afviser serveren.
 *
 * RET KICKOFF (QC B1): kickoff er tip-låsen. En tastefejl kan rettes her, så
 * længe kampen ikke har facit og ikke er gået i gang — i samme runde. En runde
 * over flere datoer (kvartfinalerne 26/1 og 27/1) får en datovælger med netop
 * rundens datoer (QC B2); alle andre runder har én dato og ingen vælger.
 *
 * INGEN FORUDFYLDT DATO for en runde over flere datoer (QC B2): formularen
 * kan ikke vide, om kampen er tirsdagens eller onsdagens, og en 27/1-kamp
 * tastet som 26/1 ville lukke for tips et døgn for tidligt. Ejeren vælger.
 */
import { useEffect, useRef, useState } from 'react';
import { useGameRounds } from './useGameRounds';
import { callOpretFaseKampe, callRetFaseKampKickoff, callHentFaseKampe } from './adminActions';
import { fmtDec } from '../../lib/daNum';
import { formatKickoff } from '../../lib/daDate';
import { harKickoffSynk, faseKampKilde } from '../games/spilEvner';
import {
  rundeEtiket, rundeDatoer, rundeForDato, kbhDato, kortDato, faseFor, placeringerIRunde, placeringTekst,
} from '../../lib/faser';
import { grupperOversigt } from '../../lib/grupper';

export const KNAP_TEKST = '📥 Læg næste fases kampe ind';
// Står ordret i panelet OG i confirm — testen binder den.
export const ADVARSEL_FORTRYD = 'Oprettede kampe kan ikke fortrydes i appen: de kan hverken slettes eller flyttes til en anden dag. Kun kickoff kan rettes (nedenfor), så længe kampen ikke er gået i gang.';
// Kildeneutral (QC bør 5, 6/12 2026): «som IHF og TV viser dem» var forkert
// for dame-EM, hvis forbund er EHF.
export const FORKLARING = 'Tast dato og tid i dansk tid (som turneringens kampprogram og TV viser dem), og vælg de to hold. Serveren finder selv dagen i kalenderen, tjekker at holdene var med i fasen før, og priser kampen af den levende Elo.';
// For et spil MED kickoff-synk (harKickoffSynk — dame-EM fra EHF, 6/12 2026)
// er kilden autoritet: en hånd-rettet tid overskrives næste morgen, hvis
// kilden siger noget andet. Står i panelet OG i confirm (QC bør 5).
export const SYNK_OVERSKRIVER = 'Spillets kamptider følger kilden: den daglige kickoff-synk kl. 06.10 overskriver en tid, du retter her, hvis kilden næste morgen siger noget andet. Ret derfor kun til en tid, kilden også viser.';

// 📋 Hent fra kilden — teksterne står ordret i panelet (testen binder dem).
export const hentKnapTekst = (kilde) => `📋 Hent fra ${kilde}`;
export const henterTekst = (kilde) => `Henter fra ${kilde}…`;
export const udfyldtTekst = (n, kilde) => `${n} ${n === 1 ? 'kamp' : 'kampe'} udfyldt fra ${kilde} — intet er oprettet. Tjek dem, og tryk «Vis hvad der oprettes».`;
export const alleredeIRaekkerneTekst = (kilde) => `${kilde}'s kampe står allerede i rækkerne — intet er oprettet.`;
export const tomHentTekst = (kilde) => `${kilde} har ingen kampe, der mangler at blive lagt ind.`;
export const tidManglerTekst = (kilde) => `tid mangler hos ${kilde} — tast den fra kampprogrammet`;
// QC B1b: vælgeren på en kilde-række afviger fra kildens mærke.
export const maerkeAfvigelseTekst = (kilde, kildens, valgt) => `${kilde} siger, at kampen er ${kildens} — du har valgt ${valgt}. Tjek kampprogrammet, før du trykker «Vis hvad der oprettes».`;

// Hver række får sin egen nøgle, så React ikke flytter indtastningen, når en
// række fjernes. Nøglen sendes ikke til serveren (se kampeTilServer) — og
// heller ikke en forslagsrækkes `kilde`/`tidMangler`.
let naesteNoegle = 1;
// `placering`: vælgerens værdi — '' (intet valg endnu), '0' (en almindelig
// kamp i fasen) eller pladsen ('5'). Kun læst på en dag med en plads.
const tomRaekke = (dato = '') => ({ noegle: naesteNoegle++, dato, tid: '', hjemme: '', ude: '', placering: '' });

const parNoegle = (a, b) => [a, b].sort().join('|');

/** Pladserne til placeringskampe på datoens dag (faser.placeringerIRunde) — [] for alle andre. */
export function pladserForDato(game, dato) {
  return placeringerIRunde(game, rundeForDato(game, dato));
}

/** Rækkens mærke som tal: pladsen (5) eller 0 for en almindelig kamp (også uden valg). */
const raekkeMaerke = (r) => Number(r?.placering) || 0;

/** Med stort: «Kampen om 5. pladsen». */
const stort = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** «en af semifinalerne» / «kampen om 5. pladsen» — hvad et mærke betyder på datoens dag. */
function artTekst(game, dato, maerke) {
  if (maerke) return placeringTekst(maerke);
  const fase = faseFor(game, rundeForDato(game, dato));
  return `en af ${(fase?.bestemt || 'fasens kampe').toLowerCase()}`;
}

/**
 * Flet kildens forslag ind i formularens rækker. Ren.
 *   - en TOM række (ingen tid og ingen hold — datoen tæller ikke, den er
 *     forudfyldt) erstattes;
 *   - en række, admin har tastet i, bevares uændret;
 *   - et forslag, hvis dato, par (i vilkårlig retning) OG mærke allerede står
 *     i en række, tilføjes ikke (QC B1c: en håndrække med samme par og et
 *     andet mærke må ikke stå i stedet for kildens).
 * En kilde-række får vælgeren sat til kildens mærke (`placering`) og husker
 * det (`kildeMaerke`), så en afvigelse kan siges.
 * Tilføjes intet, står rækkerne urørt.
 * @returns {{raekker: Array<object>, tilfoejet: number}}
 */
export function fletForslag(raekker, forslag, kilde) {
  const beholdt = raekker.filter((r) => r.tid || r.hjemme || r.ude);
  const ud = [...beholdt];
  let tilfoejet = 0;
  for (const f of forslag || []) {
    const maerke = Number(f.placeringskamp) || 0;
    if (ud.some((r) => r.dato === f.dato && parNoegle(r.hjemme, r.ude) === parNoegle(f.hjemme, f.ude) && raekkeMaerke(r) === maerke)) continue;
    ud.push({
      noegle: naesteNoegle++,
      dato: f.dato,
      tid: f.tid || '',
      hjemme: f.hjemme,
      ude: f.ude,
      placering: String(maerke),
      kilde,
      kildeMaerke: maerke,
      tidMangler: f.tidMangler === true,
    });
    tilfoejet += 1;
  }
  return tilfoejet ? { raekker: ud, tilfoejet } : { raekker, tilfoejet: 0 };
}

/**
 * QC bør: en række, admin selv har tastet (uden kildens mærke), i en
 * knockout-fase, hvor kilden HAR foreslået kampe, men som ikke er en af dem
 * — eller har samme par, men et andet valg i vælgeren end kildens (QC B1c:
 * en semi valgt som kampen om 5. pladsen eller omvendt). Serverens
 * fremmed-vagt ser kun OPRETTEDE kampe. Ren. @returns {string[]}
 */
export function fremmedeRaekker(game, raekker, forslag, kilde) {
  const prFase = new Map(); // fasenavn → Map(kildens par → mærke)
  for (const f of forslag || []) {
    const fase = faseFor(game, rundeForDato(game, f.dato));
    if (!fase?.knockout) continue;
    if (!prFase.has(fase.navn)) prFase.set(fase.navn, new Map());
    prFase.get(fase.navn).set(parNoegle(f.hjemme, f.ude), Number(f.placeringskamp) || 0);
  }
  const ud = [];
  for (const r of raekker) {
    if (r.kilde || !r.dato || !r.hjemme || !r.ude) continue;
    const fase = faseFor(game, rundeForDato(game, r.dato));
    const par = fase && prFase.get(fase.navn);
    if (!par) continue;
    const dag = kortDato(Date.parse(`${r.dato}T12:00:00Z`));
    const noegle = parNoegle(r.hjemme, r.ude);
    if (!par.has(noegle)) {
      ud.push(`Rækken ${r.hjemme}–${r.ude} (${dag}) står i ${fase.bestemt.toLowerCase()}, men er ikke en af ${kilde}'s kampe dér. Fjern eller ret den, før du trykker «Vis hvad der oprettes».`);
      continue;
    }
    // Vælgeren findes kun på en dag med en plads — ellers er der intet at afvige fra.
    if (!pladserForDato(game, r.dato).length || par.get(noegle) === raekkeMaerke(r)) continue;
    ud.push(`Rækken ${r.hjemme}–${r.ude} (${dag}) er valgt som ${artTekst(game, r.dato, raekkeMaerke(r))}, men hos ${kilde} er den ${artTekst(game, r.dato, par.get(noegle))}. Ret rækkens vælger, før du trykker «Vis hvad der oprettes».`);
  }
  return ud;
}

/**
 * Knockout-fasen efter en GRUPPEFASE, en dato hører til — { fase, foer } —
 * eller null. Kun dér kan stillingen krydstjekke kildens hold.
 */
function knockoutEfterGruppe(game, dato) {
  const fase = faseFor(game, rundeForDato(game, dato));
  if (!fase?.knockout) return null;
  const i = (game.faser || []).findIndex((f) => f.navn === fase.navn);
  const foer = i > 0 ? game.faser[i - 1] : null;
  if (!foer || foer.knockout) return null;
  return { fase, foer };
}

/**
 * Skal rækken krydstjekkes? Kildens rækker altid (QC bør) — og på en dag med
 * en placeringskamp ALLE hele rækker, også de håndtastede (QC B1a: et menneske
 * kan forveksle, hvilken kamp der er 5.-pladsen, og serveren kan ikke se det).
 */
const skalKrydstjekkes = (game, r) => Boolean(r.hjemme && r.ude && (r.kilde || pladserForDato(game, r.dato).length));

/**
 * KRYDSTJEK (QC bør): rækker i en knockout-fase efter en gruppefase holdt op
 * mod 📊 Grupper. En almindelig kamp skal have begge hold blandt de `videre`
 * første i deres gruppe. Kampen om p. pladsen skal have to hold, der er nr.
 * (p+1)/2 — kampen om 5. pladsen spilles af de to treere. Den regel ANTAGER
 * to grupper i fasen før (dame-EM: hovedrundegruppe I og II); med et andet
 * antal tjekkes en placeringsrække ikke. Uenigheden siges; den afgør intet
 * (den faktiske afgørelse vinder). Ren. @returns {string[]}
 */
export function krydsTjek(game, kampe, raekker) {
  const oversigt = grupperOversigt(game, kampe);
  const ud = [];
  for (const r of raekker) {
    if (!skalKrydstjekkes(game, r)) continue;
    const k = knockoutEfterGruppe(game, r.dato);
    const gf = k && oversigt.find((o) => o.fase === k.foer.navn);
    if (!gf) continue;
    const maerke = pladserForDato(game, r.dato).length ? raekkeMaerke(r) : 0;
    if (maerke && gf.grupper.length !== 2) continue;
    const forventet = maerke ? (maerke + 1) / 2 : null;
    const hvem = r.kilde ? `${r.kilde} siger` : 'rækken har';
    let siger = r.kilde
      ? `${r.kilde} siger ${r.hjemme}–${r.ude} i ${k.fase.bestemt.toLowerCase()}`
      : `rækken ${r.hjemme}–${r.ude} står i ${k.fase.bestemt.toLowerCase()}`;
    if (maerke) siger = `${hvem} ${r.hjemme}–${r.ude} som ${placeringTekst(maerke)}, som spilles af nr. ${forventet} fra hver gruppe`;
    for (const hold of [r.hjemme, r.ude]) {
      const g = gf.grupper.find((x) => x.hold.includes(hold));
      if (!g) {
        ud.push(`Ifølge stillingen har ${hold} ingen plads i ${(k.foer.bestemt || k.foer.navn).toLowerCase()} — ${siger}.`);
        continue;
      }
      if (!g.raekker) continue;
      const plads = g.raekker.findIndex((x) => x.teamName === hold) + 1;
      if (maerke ? plads !== forventet : plads > gf.videre) ud.push(`Ifølge stillingen er ${hold} nr. ${plads} i gruppe ${g.navn} — ${siger}.`);
    }
  }
  return ud;
}

/** Krydstjekket i panelet — kamplisten hentes først, når et forslag kalder på det. */
function KrydsTjek({ game, raekker }) {
  const { kampe, henter, fejl } = useGameRounds(game.id);
  if (henter) return null;
  if (fejl) {
    return <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', color: 'var(--c-muted)' }}>Krydstjekket mod stillingen kunne ikke køre: {fejl}</p>;
  }
  const adv = krydsTjek(game, kampe, raekker);
  if (!adv.length) return null;
  return (
    <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.85rem' }} aria-label="Krydstjek mod stillingen">
      {/* Indeks i nøglen: to rækker kan give samme tekst. */}
      {adv.map((a, i) => <li key={`${i}-${a}`}>⚠ {a}</li>)}
    </ul>
  );
}

/** Rundens datoer som liste ('YYYY-MM-DD'), første til sidste — [] uden kalender. */
export function rundensDatoListe(game, round) {
  const d = rundeDatoer(game, round);
  if (!d) return [];
  const ud = [d.foerste];
  while (ud[ud.length - 1] < d.sidste) {
    const [y, m, dag] = ud[ud.length - 1].split('-').map(Number);
    ud.push(new Date(Date.UTC(y, m - 1, dag + 1)).toISOString().slice(0, 10));
  }
  return ud;
}

/**
 * Datoen, en ny række forudfyldes med: den givne — undtagen når den hører
 * til en runde over flere datoer (QC B2). Så er feltet tomt, og ejeren
 * vælger selv tirsdag eller onsdag.
 */
export function forudfyldDato(game, dato) {
  if (!dato) return '';
  return rundensDatoListe(game, rundeForDato(game, dato)).length > 1 ? '' : dato;
}
/**
 * Kun de felter, serveren læser — og `placeringskamp` KUN på en række, der er
 * valgt som placeringskamp på en dag med en plads. Ren.
 */
export const kampeTilServer = (game, rs) => rs.map((r) => {
  const maerke = pladserForDato(game, r.dato).length ? raekkeMaerke(r) : 0;
  return {
    dato: r.dato, tid: r.tid, hjemme: r.hjemme, ude: r.ude, ...(maerke ? { placeringskamp: maerke } : {}),
  };
});

function toMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v.seconds != null) return v.seconds * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
const harFacit = (m) => m.result != null && m.result !== '';

/** Kampe, hvis kickoff kan rettes: uden facit og ikke gået i gang. */
export function retteKandidater(kampe, nowMs) {
  return (kampe || [])
    .filter((m) => !harFacit(m) && toMs(m.kickoff) != null && toMs(m.kickoff) > nowMs)
    .sort((a, b) => toMs(a.kickoff) - toMs(b.kickoff));
}

function Plan({ plan }) {
  return (
    <div style={{ marginTop: '0.5rem' }}>
      {plan.nye.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.85rem' }} aria-label="Kampe, der oprettes">
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th style={{ padding: '0.15rem 0.4rem' }}>Dag</th>
                <th style={{ padding: '0.15rem 0.4rem' }}>Kamp</th>
                <th style={{ padding: '0.15rem 0.4rem' }}>Spilles (dansk tid)</th>
                <th style={{ padding: '0.15rem 0.4rem' }}>Odds (1/X/2)</th>
              </tr>
            </thead>
            <tbody>
              {plan.nye.map((n) => (
                <tr key={n.id} style={{ borderTop: '1px solid var(--c-border, #eee)' }}>
                  <td style={{ padding: '0.15rem 0.4rem' }}>{n.etiket}</td>
                  <td style={{ padding: '0.15rem 0.4rem' }}>
                    {n.home} – {n.away}
                    {n.placering && <> <span className="badge" data-testid={`plan-placering-${n.id}`}>{stort(n.placering)}</span></>}
                  </td>
                  <td style={{ padding: '0.15rem 0.4rem' }}><strong>{n.tid}</strong></td>
                  <td style={{ padding: '0.15rem 0.4rem' }}>
                    {fmtDec(n.odds['1'], 2)} / {fmtDec(n.odds.X, 2)} / {fmtDec(n.odds['2'], 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.fejl.length > 0 && (
        <ul className="badge--red" style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.85rem' }} aria-label="Fejl">
          {plan.fejl.map((f) => (
            <li key={`${f.linje}-${f.tekst}`}>{f.linje ? `Kamp ${f.linje}: ` : ''}{f.tekst}</li>
          ))}
        </ul>
      )}
      {plan.advarsler.length > 0 && (
        <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.85rem' }} aria-label="Advarsler">
          {plan.advarsler.map((a) => <li key={a}>⚠ {a}</li>)}
        </ul>
      )}
    </div>
  );
}

function RetKickoff({ game, onSkrevet }) {
  const { kampe, henter, fejl } = useGameRounds(game.id);
  const [matchId, setMatchId] = useState('');
  const [tid, setTid] = useState('');
  const [dato, setDato] = useState('');
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (fejl) return <span className="badge badge--red">{fejl}</span>;
  if (henter) return <span style={{ color: 'var(--c-muted)', fontSize: '0.85rem' }}>Henter kampene…</span>;
  const kandidater = retteKandidater(kampe, Date.now());
  if (!kandidater.length) {
    return <p style={{ margin: '0.35rem 0 0', fontSize: '0.85rem', color: 'var(--c-muted)' }}>Ingen kampe uden facit, der ikke er gået i gang — der er intet kickoff at rette.</p>;
  }
  const nulstil = () => { setPlan(null); setMsg(null); };
  const synk = harKickoffSynk(game);
  const valgt = kandidater.find((m) => m.id === matchId);
  // Kun en runde over flere datoer har en anden dato at flytte til.
  const datoer = valgt ? rundensDatoListe(game, valgt.round) : [];
  async function vis() {
    setBusy(true); nulstil();
    const res = await callRetFaseKampKickoff({
      gameId: game.id, matchId, tid, ...(dato ? { dato } : {}), dryRun: true,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.error }); return; }
    setPlan(res.data);
  }
  async function skriv() {
    if (!window.confirm(`Ret kickoff for ${plan.kamp.home} – ${plan.kamp.away}?\n\n${plan.foer.tid} → ${plan.efter.tid} (dansk tid). Tip-låsen flytter med.${plan.advarsler.length ? `\n\n${plan.advarsler.join('\n')}` : ''}${synk ? `\n\n${SYNK_OVERSKRIVER}` : ''}`)) return;
    setBusy(true); setMsg(null);
    const res = await callRetFaseKampKickoff({
      gameId: game.id, matchId: plan.kamp.id, tid, ...(dato ? { dato } : {}), aftryk: plan.aftryk, dryRun: false,
    });
    setBusy(false);
    if (!res.ok) { setPlan(null); setMsg({ kind: 'err', text: res.error }); return; }
    if (res.data?.dryRun === false && res.data?.skrevet === true) {
      onSkrevet({ kind: 'ok', text: `Kickoff rettet: ${res.data.kamp.home} – ${res.data.kamp.away} spilles ${res.data.efter.tid}.` });
    } else {
      setMsg({ kind: 'err', text: 'Serveren skrev INTET. Vis rettelsen igen.' });
    }
  }
  return (
    <div style={{ marginTop: '0.4rem' }}>
      {synk && (
        <p data-testid="ret-kickoff-synk" style={{ margin: '0 0 0.4rem', fontSize: '0.85rem' }}>⚠ {SYNK_OVERSKRIVER}</p>
      )}
      <div className="flex items-center" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
        <select
          className="select" aria-label={`Kamp at rette kickoff på i ${game.name}`} value={matchId}
          onChange={(e) => { setMatchId(e.target.value); setDato(''); nulstil(); }}
        >
          <option value="">– Vælg kamp –</option>
          {kandidater.map((m) => (
            <option key={m.id} value={m.id}>
              {rundeEtiket(game, m.round)} · {m.home} – {m.away} · {formatKickoff(toMs(m.kickoff))}
            </option>
          ))}
        </select>
        {datoer.length > 1 && (
          <select
            className="select" aria-label="Ny dato (inden for runden)"
            value={dato || kbhDato(toMs(valgt.kickoff))}
            onChange={(e) => { setDato(e.target.value); nulstil(); }}
          >
            {/* QC (KAN): «tir 26/1», ikke ISO — værdien er stadig ÅÅÅÅ-MM-DD. */}
            {datoer.map((d) => <option key={d} value={d}>{kortDato(Date.parse(`${d}T12:00:00Z`))}</option>)}
          </select>
        )}
        <input
          type="time" aria-label="Nyt kickoff (dansk tid)" value={tid}
          onChange={(e) => { setTid(e.target.value); nulstil(); }}
        />
        <button className="btn btn--ghost btn--sm" onClick={vis} disabled={busy || !matchId || !tid}>Vis rettelsen</button>
        {plan && <button className="btn btn--sm" onClick={skriv} disabled={busy}>Ret kickoff</button>}
      </div>
      {plan && (
        <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.85rem' }}>
          <li>{plan.kamp.home} – {plan.kamp.away}: {plan.foer.tid} → <strong>{plan.efter.tid}</strong> (dansk tid).</li>
          {plan.advarsler.map((a) => <li key={a}>⚠ {a}</li>)}
        </ul>
      )}
      {msg && <p className={`badge ${msg.kind === 'ok' ? 'badge--green' : 'badge--red'}`} style={{ marginTop: '0.4rem' }}>{msg.text}</p>}
    </div>
  );
}

function Panel({ game, onSkrevet }) {
  const [status, setStatus] = useState(null);
  const [raekker, setRaekker] = useState([tomRaekke()]);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [henter, setHenter] = useState(false);
  const [hentet, setHentet] = useState(null);
  const [msg, setMsg] = useState(null);
  const [visRet, setVisRet] = useState(false);
  const kilde = faseKampKilde(game);
  // Rækkerne, som de står, NÅR svaret kommer — ikke som de stod ved klikket.
  const raekkerRef = useRef(raekker);
  raekkerRef.current = raekker;
  const hold = (Array.isArray(game.teams) ? game.teams : [])
    .map((t) => t?.name).filter((n) => typeof n === 'string').sort((a, b) => a.localeCompare(b, 'da'));

  // Serverens status (hvilke dage mangler kampe og kan stadig få dem) — en
  // tør-kørsel uden kampe. Klienten tæller ikke selv.
  useEffect(() => {
    let afbrudt = false;
    (async () => {
      const res = await callOpretFaseKampe({ gameId: game.id, kampe: [], dryRun: true });
      if (afbrudt) return;
      if (!res.ok) { setMsg({ kind: 'err', text: res.error }); return; }
      setStatus(res.data.status);
      const forste = res.data.status?.aabneDage?.[0]?.dato || '';
      setRaekker([tomRaekke(forudfyldDato(game, forste))]);
    })();
    return () => { afbrudt = true; };
  // Kalenderen (game) læses kun ved første status; spillet skifter med id'et.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  const nulstil = () => { setPlan(null); setMsg(null); };
  // En rettet DATO eller et rettet HOLD fjerner kildens mærke — så lyver «fra
  // EHF» aldrig om parret. En tastet TID fjerner kun «tid mangler»: datoen og
  // parret er stadig kildens, så mærket og krydstjekket bliver (QC bør —
  // ellers forsvandt advarslen «nr. 3 i gruppe I» netop i pladsholder-stien,
  // hvor admin MÅ taste tiden). VÆLGEREN (semifinale/5.-plads) bevarer også
  // «fra EHF» — parret er stadig kildens — og en afvigelse fra kildens valg
  // siges ved rækken (QC B1b); ellers forsvandt krydstjekket med mærket.
  const ret = (i, felt, v) => {
    setRaekker((rs) => rs.map((r, j) => {
      if (j !== i) return r;
      const rest = { ...r, [felt]: v };
      delete rest.tidMangler;
      if (felt !== 'tid' && felt !== 'placering') { delete rest.kilde; delete rest.kildeMaerke; }
      return rest;
    }));
    nulstil();
  };
  // På en dag med en plads kræver rækken et valg i vælgeren (den starter uden).
  const manglerValg = (r) => pladserForDato(game, r.dato).length > 0 && !r.placering;
  const komplet = (r) => r.dato && r.tid && r.hjemme && r.ude && !manglerValg(r);
  const udfyldt = raekker.length > 0 && raekker.every(komplet);
  // QC (KAN): «Vis» er slået fra, til hver række er udfyldt — sig hvilke.
  const begyndt = raekker.some((r) => r.tid || r.hjemme || r.ude);
  const halve = begyndt ? raekker.map((r, i) => (komplet(r) ? null : i + 1)).filter(Boolean) : [];

  async function hent() {
    setBusy(true); setHenter(true); nulstil(); setHentet(null);
    const res = await callHentFaseKampe({ gameId: game.id });
    setBusy(false); setHenter(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.error }); return; }
    const forslag = Array.isArray(res.data?.forslag) ? res.data.forslag : [];
    const meldinger = Array.isArray(res.data?.meldinger) ? res.data.meldinger : [];
    const flet = fletForslag(raekkerRef.current, forslag, kilde);
    setRaekker(flet.raekker);
    const fremmede = fremmedeRaekker(game, flet.raekker, forslag, kilde);
    setHentet({ forslag: forslag.length, tilfoejet: flet.tilfoejet, meldinger: [...fremmede, ...meldinger] });
  }

  async function vis() {
    setBusy(true); nulstil();
    const res = await callOpretFaseKampe({ gameId: game.id, kampe: kampeTilServer(game, raekker), dryRun: true });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.error }); return; }
    setPlan({ ...res.data, raekker });
  }

  async function opret() {
    if (!window.confirm(
      `Opret ${plan.nye.length} ${plan.nye.length === 1 ? 'kamp' : 'kampe'} i "${game.name}"?\n\n`
      + `${plan.nye.map((n) => `${n.etiket}: ${n.home} – ${n.away}${n.placering ? ` (${n.placering})` : ''}, ${n.tid}`).join('\n')}\n\n`
      + `${plan.advarsler.length ? `${plan.advarsler.join('\n')}\n\n` : ''}${ADVARSEL_FORTRYD}`,
    )) return;
    setBusy(true); setMsg(null);
    // PLANEN oprettes — de rækker, tør-kørslen så — med dens aftryk.
    const res = await callOpretFaseKampe({
      gameId: game.id, kampe: kampeTilServer(game, plan.raekker), aftryk: plan.aftryk, dryRun: false,
    });
    setBusy(false);
    if (!res.ok) { setPlan(null); setMsg({ kind: 'err', text: res.error }); return; }
    if (res.data?.dryRun === false && res.data?.skrevet === true) {
      const afregnet = res.data.puljeAfregnet;
      const pulje = !afregnet ? ''
        : afregnet.fejl ? ` Puljen kunne IKKE afregnes (${afregnet.fejl}) — tryk 🎖️ Afregn puljen.`
          : ` Puljen er afgjort og afregnet (${afregnet.settled} tip).`;
      onSkrevet({ kind: 'ok', text: `${res.data.nye.length} ${res.data.nye.length === 1 ? 'kamp' : 'kampe'} oprettet.${pulje}` });
    } else {
      setMsg({ kind: 'err', text: 'Serveren oprettede INTET. Vis igen.' });
    }
  }

  const kanOprette = plan && plan.fejl.length === 0 && plan.nye.length > 0;
  return (
    <div style={{ marginTop: '0.5rem', padding: '0.6rem', border: '1px solid var(--c-border, #ddd)', borderRadius: '0.5rem' }}>
      <p role="note" style={{ margin: '0 0 0.4rem', fontSize: '0.85rem' }}><strong>{ADVARSEL_FORTRYD}</strong></p>
      <p style={{ margin: '0 0 0.4rem', fontSize: '0.85rem', color: 'var(--c-muted)' }}>{FORKLARING}</p>
      {status && (
        <ul style={{ margin: '0 0 0.5rem', paddingLeft: '1.2rem', fontSize: '0.85rem' }} aria-label="Status">
          {status.linjer.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      {raekker.map((r, i) => (
        <div key={r.noegle} className="flex items-center" style={{ gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.3rem' }} data-testid={`raekke-${i + 1}`}>
          <input type="date" aria-label={`Dato, kamp ${i + 1}`} value={r.dato} onChange={(e) => ret(i, 'dato', e.target.value)} />
          <input type="time" aria-label={`Tid (dansk tid), kamp ${i + 1}`} value={r.tid} onChange={(e) => ret(i, 'tid', e.target.value)} />
          <select className="select" aria-label={`Hjemmehold, kamp ${i + 1}`} value={r.hjemme} onChange={(e) => ret(i, 'hjemme', e.target.value)}>
            <option value="">– Hjemme –</option>
            {hold.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
          <span>–</span>
          <select className="select" aria-label={`Udehold, kamp ${i + 1}`} value={r.ude} onChange={(e) => ret(i, 'ude', e.target.value)}>
            <option value="">– Ude –</option>
            {hold.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
          {pladserForDato(game, r.dato).length > 0 && (
            <select className="select" aria-label={`Kampens art, kamp ${i + 1}`} value={r.placering || ''} onChange={(e) => ret(i, 'placering', e.target.value)}>
              <option value="">– Vælg kampens art –</option>
              <option value="0">{stort(artTekst(game, r.dato, 0))}</option>
              {pladserForDato(game, r.dato).map((p) => <option key={p} value={String(p)}>{stort(placeringTekst(p))}</option>)}
            </select>
          )}
          {raekker.length > 1 && (
            <button className="btn btn--ghost btn--sm" aria-label={`Fjern kamp ${i + 1}`} onClick={() => { setRaekker((rs) => rs.filter((_, j) => j !== i)); nulstil(); }}>✕</button>
          )}
          {r.kilde && <span className="badge" data-testid={`fra-kilde-${i + 1}`}>fra {r.kilde}</span>}
          {r.tidMangler && <span style={{ fontSize: '0.85rem' }} data-testid={`tid-mangler-${i + 1}`}>⚠ {tidManglerTekst(r.kilde)}</span>}
          {r.kilde && r.kildeMaerke != null && r.placering && pladserForDato(game, r.dato).length > 0 && raekkeMaerke(r) !== r.kildeMaerke && (
            <span style={{ fontSize: '0.85rem' }} data-testid={`maerke-afvigelse-${i + 1}`}>
              ⚠ {maerkeAfvigelseTekst(r.kilde, artTekst(game, r.dato, r.kildeMaerke), artTekst(game, r.dato, raekkeMaerke(r)))}
            </span>
          )}
        </div>
      ))}
      {halve.length > 0 && (
        <p style={{ margin: '0.3rem 0 0', fontSize: '0.85rem', color: 'var(--c-muted)' }} data-testid="halve-raekker">
          {halve.length === 1 ? `Kamp ${halve[0]} er` : `Kamp ${halve.join(', ')} er`} ikke udfyldt — «Vis hvad der oprettes» kræver dato, tid og begge hold i hver række{raekker.some(manglerValg) ? ' — og et valg i «Kampens art» på en dag med en placeringskamp' : ''}.
        </p>
      )}
      <div className="flex items-center" style={{ gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
        {kilde && (
          <button className="btn btn--ghost btn--sm" onClick={hent} disabled={busy || !status}>
            {henter ? henterTekst(kilde) : hentKnapTekst(kilde)}
          </button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => { setRaekker((rs) => [...rs, tomRaekke(forudfyldDato(game, rs[rs.length - 1]?.dato))]); nulstil(); }}>
          ＋ Tilføj kamp
        </button>
        <button className="btn btn--ghost btn--sm" onClick={vis} disabled={busy || !udfyldt}>
          {busy ? 'Regner…' : 'Vis hvad der oprettes'}
        </button>
        {kanOprette && (
          <button className="btn btn--sm" onClick={opret} disabled={busy}>
            Opret de {plan.nye.length} {plan.nye.length === 1 ? 'kamp' : 'kampe'}
          </button>
        )}
      </div>
      {hentet && (
        <div role="region" aria-label={`Fra ${kilde}`} style={{ marginTop: '0.4rem', fontSize: '0.85rem' }}>
          {hentet.tilfoejet > 0 && <p className="badge badge--green" style={{ margin: 0 }}>{udfyldtTekst(hentet.tilfoejet, kilde)}</p>}
          {hentet.forslag > 0 && hentet.tilfoejet === 0 && <p style={{ margin: 0 }}>{alleredeIRaekkerneTekst(kilde)}</p>}
          {/* Den tomme tilstand KUN uden både forslag og meldinger — ellers
              modsiger den «Semifinalerne har endnu ikke hold» lige under sig (QC). */}
          {hentet.forslag === 0 && hentet.meldinger.length === 0 && <p style={{ margin: 0 }}>{tomHentTekst(kilde)}</p>}
          {hentet.meldinger.length > 0 && (
            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.2rem' }} aria-label={`Meldinger fra ${kilde}`}>
              {/* Indeks i nøglen: to fremmede koder giver samme melding. */}
              {hentet.meldinger.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}
            </ul>
          )}
        </div>
      )}
      {raekker.some((r) => skalKrydstjekkes(game, r) && knockoutEfterGruppe(game, r.dato)) && <KrydsTjek game={game} raekker={raekker} />}
      {plan && <Plan plan={plan} />}
      {msg && <p className={`badge ${msg.kind === 'ok' ? 'badge--green' : 'badge--red'}`} style={{ marginTop: '0.4rem' }}>{msg.text}</p>}

      <div style={{ marginTop: '0.6rem' }}>
        <button className="btn btn--ghost btn--sm" onClick={() => setVisRet((x) => !x)} aria-expanded={visRet}>
          🕒 Ret kickoff på en kamp
        </button>
        {visRet && <RetKickoff game={game} onSkrevet={onSkrevet} />}
      </div>
    </div>
  );
}

export default function FaseKampe({ game }) {
  const [aaben, setAaben] = useState(false);
  // Efter en skrivning monteres panelet forfra (ny status, ny kampliste) —
  // kvitteringen står herude og overlever det.
  const [version, setVersion] = useState(0);
  const [kvittering, setKvittering] = useState(null);
  return (
    <div style={{ marginTop: '0.6rem' }}>
      <div className="flex items-center" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
        <button className="btn btn--ghost btn--sm" onClick={() => { setAaben((x) => !x); setKvittering(null); }} aria-expanded={aaben}>
          {KNAP_TEKST}
        </button>
        {kvittering && (
          <span className={`badge ${kvittering.kind === 'ok' ? 'badge--green' : 'badge--red'}`}>{kvittering.text}</span>
        )}
      </div>
      {aaben && (
        <Panel
          key={version} game={game}
          onSkrevet={(k) => { setKvittering(k); setVersion((v) => v + 1); }}
        />
      )}
    </div>
  );
}
