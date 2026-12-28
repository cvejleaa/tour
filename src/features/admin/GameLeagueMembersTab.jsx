/**
 * GameLeagueMembersTab (kun platform) — meld spillere ind i og ud af et spils
 * private ligaer.
 *
 * HVORFOR DEN FINDES. `LeaguesAdminTab` kunne det samme, men kun for Tour: den
 * læser top-niveau `leagues`, og fanen er skjult på platformen. Da ligaerne
 * flyttede ind under spillene, blev den en læser af en afløst datamodel, og
 * ingen dispositionerede den. Denne fane er den spil-scopede afløser; den
 * gamle røres ikke, for den virker for Tour.
 *
 * BEGGE VEJE GÅR GENNEM SERVEREN. firestore.rules tillader hverken en admin at
 * LÆSE en liga, han ikke selv er medlem af, eller nogen at ændre `memberUids`
 * ud over "fjern præcis mig selv". Reglerne er ikke åbnet — det er dem, der
 * forhindrer et medlem i at skrive en ny medlemsliste og lukke fremmede ind.
 * Fanens egen gate er derfor kosmetik; autoriteten er vagten i callable'en.
 *
 * NAVNE PR. SPIL. Serveren sender begge navne («Tipkongen (Anders J.)»), en
 * dublet-markør og om spilleren har et kaldenavn. Her sidder også admins
 * nødbremse, «Nulstil spil-navn» — dér, hvor begge navne står, og hvor en
 * administrator leder efter spillerne i et spil.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useGames } from '../games/useGames';
import {
  callHentLigaMedlemmer, callSaetLigaMedlem, callNulstilSpilNavn, callKopierLigaer,
} from './adminActions';
import { harLigaKopi } from '../../lib/ligaKopi';

/** Et tidspunkt i ms som dansk dato — «ukendt», hvis serveren ikke kender det. */
function dato(ms) {
  return typeof ms === 'number' && Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'ukendt';
}

/** Planens statusser i fladens ord — én tabel, så tør-tabellen og testen er enige. */
export const KOPI_STATUS_TEKST = {
  opret: 'Oprettes',
  tilfoej: 'Nye medlemmer',
  'venter-paa-ejer': 'Venter på ejeren — ejeren er ikke med i spillet endnu',
  'slettet-af-ejer': 'Slettet af ejeren — genskabes ikke',
  uaendret: 'Allerede kopieret — intet at gøre',
};

/** «1 alarm» / «2 alarmer». */
const alarmOrd = (n) => `${n} ${n === 1 ? 'alarm' : 'alarmer'}`;

/**
 * Bekræftelsen før den VÅDE kørsel. Siger præcis, hvad der sker — og hvad der
 * IKKE sker (ingen mails, ingen meldes ind i spillet, slettede genskabes ikke).
 * Eksporteret, så testen kan binde hver sætning.
 */
export function kopiBekraeftelse({ kildeNavn, spilNavn, opretter, melderInd }) {
  return `Kopiér ligaerne fra ${kildeNavn} til ${spilNavn}?\n\n`
    + `${opretter} ${opretter === 1 ? 'liga oprettes' : 'ligaer oprettes'} med samme navn, samme ejer og samme invitationskode som i ${kildeNavn}, `
    + `og ${melderInd} ${melderInd === 1 ? 'spiller meldes' : 'spillere meldes'} ind i ligaerne. `
    + `Kun spillere, der selv har meldt sig til ${spilNavn}, og som stod i ligaen i ${kildeNavn}, kommer med.\n\n`
    + 'De nye medlemmer kan se ALLE ligaens tips i spillet — og ligaen kan se deres.\n\n'
    + 'Ingen meldes ind i selve spillet, og der sendes ingen mails. '
    + 'En liga, hvis ejer ikke er med endnu, venter. En liga, ejeren har slettet, genskabes ikke. '
    + 'Den, der har forladt en kopieret liga eller er fjernet fra den, meldes ikke ind igen.';
}

/**
 * Bekræftelsen, når intet mangler, men triggerens alarmer står åbne: den våde
 * kørsel er det, der lukker dem (QC: uden denne vej stod de for evigt, for
 * skriv-knappen fandtes kun med noget at gøre, og alarmen kræver ingen
 * kvittering).
 */
export function lukBekraeftelse({ aabneAlarmer }) {
  return `Intet mangler i ligaerne lige nu. Luk ${alarmOrd(aabneAlarmer)} om ligaerne i 🩺 Drift?\n\n`
    + 'Kørslen regner planen igen på serveren og skriver kun, hvis der er kommet noget til siden tør-kørslen.';
}

/**
 * «🔁 Kopiér ligaerne» — kun når spillet har en forgænger (harLigaKopi, den
 * delte helper — samme gate som serveren). Tør først: tabellen viser pr. liga
 * ejer, status og HVEM der meldes ind. Skriv-knappen findes først efter en
 * tør-kørsel med noget at gøre — eller med åbne ligaKopi-alarmer, som kun den
 * våde kørsel lukker; bagefter hentes listen igen.
 */
export function LigaKopiKort({ game, kildeNavn, onSkrevet }) {
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);
  const [msg, setMsg] = useState(null); // { kind, text }

  // Skifter admin spil, gælder den gamle plan ikke længere.
  useEffect(() => { setPlan(null); setMsg(null); }, [game.id]);

  async function toer() {
    setBusy(true); setMsg(null); setPlan(null);
    const r = await callKopierLigaer({ gameId: game.id, dryRun: true });
    if (!r.ok) setMsg({ kind: 'err', text: r.error });
    else if (r.data?.dryRun !== true) setMsg({ kind: 'err', text: 'Serveren svarede ikke med en tør-kørsel. Intet vises — prøv igen.' });
    else {
      setPlan(r.data);
      const d = r.data;
      setMsg({
        kind: 'ok',
        text: d.ligaer.length === 0
          ? `Der er ingen ligaer i ${d.kilde.navn}.`
          : d.opretter + d.melderInd === 0
            ? (d.aabneAlarmer > 0
              ? `Tør-kørsel: intet mangler i ligaerne, men ${alarmOrd(d.aabneAlarmer)} om ligaerne står åbne i 🩺 Drift. Luk dem her.`
              : 'Tør-kørsel: intet at gøre lige nu.')
            : `Tør-kørsel: ${d.opretter} ${d.opretter === 1 ? 'liga oprettes' : 'ligaer oprettes'}, og ${d.melderInd} ${d.melderInd === 1 ? 'spiller meldes' : 'spillere meldes'} ind. Intet er skrevet endnu.`,
      });
    }
    setBusy(false);
  }

  async function skriv() {
    const ok = window.confirm(harNogetAtGoere
      ? kopiBekraeftelse({
        kildeNavn: plan.kilde.navn, spilNavn: game.name || game.id,
        opretter: plan.opretter, melderInd: plan.melderInd,
      })
      : lukBekraeftelse({ aabneAlarmer: plan.aabneAlarmer }));
    if (!ok) return;
    setBusy(true); setMsg(null);
    const r = await callKopierLigaer({ gameId: game.id, dryRun: false });
    if (!r.ok) setMsg({ kind: 'err', text: r.error });
    else if (r.data?.dryRun !== false) setMsg({ kind: 'err', text: 'Serveren tørkørte og skrev INTET. Prøv igen.' });
    else {
      const s = r.data.skrevet || { oprettet: 0, meldtInd: 0, fejl: [] };
      const fejl = s.fejl || [];
      const lukket = Number(r.data.lukkedeAlarmer) || 0;
      setMsg({
        kind: fejl.length ? 'err' : 'ok',
        text: `${s.oprettet} ${s.oprettet === 1 ? 'liga oprettet' : 'ligaer oprettet'}, ${s.meldtInd} ${s.meldtInd === 1 ? 'spiller' : 'spillere'} meldt ind.`
          + (fejl.length ? ` Fejlede: ${fejl.map((f) => `${f.navn} (${f.besked})`).join('; ')}. Tryk «vis hvad der sker» igen.` : '')
          + (lukket ? ` ${alarmOrd(lukket)} om ligaerne lukket i 🩺 Drift.` : ''),
      });
      setPlan(null);
      await onSkrevet();
    }
    setBusy(false);
  }

  const harNogetAtGoere = !!plan && plan.opretter + plan.melderInd > 0;
  const kunAlarmer = !!plan && !harNogetAtGoere && plan.aabneAlarmer > 0;
  return (
    <div className="card mb-2" data-testid="liga-kopi">
      <h3 className="card__title">🔁 Ligaerne fra {kildeNavn}</h3>
      <p style={{ color: 'var(--c-muted)', margin: '0 0 0.6rem' }}>
        Ligaerne fra {kildeNavn} følger med: hver liga kopieres med samme navn, ejer og
        invitationskode, så snart ejeren er med i {game.name || 'spillet'}, og dens medlemmer
        kommer med, når de selv melder sig til. Det sker af sig selv ved tilmelding. Knappen
        her bagfylder dem, der meldte sig til før — og reparerer, hvis det fejlede: står der
        en alarm om ligaerne i 🩺 Drift, så tryk her.
      </p>
      <div className="flex items-center" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--ghost btn--sm" onClick={toer} disabled={busy}>
          {busy ? 'Regner…' : '🔁 Kopiér ligaerne — vis hvad der sker'}
        </button>
        {harNogetAtGoere && (
          <button type="button" className="btn btn--sm" onClick={skriv} disabled={busy}>
            Opret {plan.opretter} og meld {plan.melderInd} ind
          </button>
        )}
        {kunAlarmer && (
          <button type="button" className="btn btn--sm" onClick={skriv} disabled={busy}>
            Luk {alarmOrd(plan.aabneAlarmer)} — intet mangler
          </button>
        )}
        {msg && (
          <span role={msg.kind === 'err' ? 'alert' : 'status'}
            className={`badge ${msg.kind === 'ok' ? 'badge--green' : 'badge--red'}`} data-testid="liga-kopi-besked">
            {msg.text}
          </span>
        )}
      </div>
      {plan && plan.ligaer.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '0.6rem', fontSize: '0.88rem' }} data-testid="liga-kopi-tabel">
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--c-muted)' }}>
              <th>Liga</th><th>Ejer</th><th>Status</th><th>Meldes ind</th>
            </tr>
          </thead>
          <tbody>
            {plan.ligaer.map((l) => (
              <tr key={l.kildeId} style={{ borderTop: '1px solid var(--c-border, #eee)' }}>
                <td>{l.navn || '(uden navn)'}</td>
                <td>{l.ejer?.navn}</td>
                <td>{KOPI_STATUS_TEKST[l.status] || l.status}</td>
                {/* NAVNENE, ikke et antal: tør-kørslen er kontroltrinnet før
                    skrivningen, og alarmen lover, at den viser hvem (QC). */}
                <td>{(l.status === 'opret' || l.status === 'tilfoej') && l.nye?.length ? l.nye.join(', ') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function GameLeagueMembersTab() {
  const { games, loading } = useGames();
  const spil = useMemo(() => (games || []), [games]);

  const [gameId, setGameId] = useState('');
  useEffect(() => {
    if (spil.length && !spil.some((g) => g.id === gameId)) setGameId(spil[0].id);
  }, [spil, gameId]);

  const [data, setData] = useState(null);
  const [henter, setHenter] = useState(false);
  const [fejl, setFejl] = useState('');
  const [besked, setBesked] = useState(null); // { kind, text }
  const [busy, setBusy] = useState('');
  const [valg, setValg] = useState({}); // { [leagueId]: uid }

  const hent = useCallback(async (id) => {
    if (!id) return;
    setHenter(true);
    setFejl('');
    const r = await callHentLigaMedlemmer(id);
    if (r.ok) setData(r.data);
    else { setData(null); setFejl(r.error); }
    setHenter(false);
  }, []);

  // Hentes ved spilskift. Ligaerne er få, og listen SKAL være frisk: den viser,
  // hvem der kan se hvis tips.
  useEffect(() => { hent(gameId); }, [gameId, hent]);

  const navnFor = (uid) => data?.deltagere?.find((d) => d.uid === uid)?.navn || uid;
  const valgtSpil = spil.find((g) => g.id === gameId) || null;

  async function saet(leagueId, maalUid, medlem, ligaNavn) {
    setBusy(`${leagueId}:${maalUid}`);
    setBesked(null);
    const r = await callSaetLigaMedlem({ gameId, leagueId, maalUid, medlem });
    if (!r.ok) setBesked({ kind: 'err', text: r.error });
    else {
      setBesked({
        kind: 'ok',
        text: r.data?.aendret
          ? `${navnFor(maalUid)} er ${medlem ? 'meldt ind i' : 'meldt ud af'} ${ligaNavn}.`
          : `${navnFor(maalUid)} var allerede ${medlem ? 'medlem' : 'ude'} — intet ændret.`,
      });
      await hent(gameId);
      setValg((v) => ({ ...v, [leagueId]: '' }));
    }
    setBusy('');
  }

  async function nulstil(m) {
    const spilNavn = spil.find((g) => g.id === gameId)?.name || 'spillet';
    const ok = window.confirm(
      `Nulstil spil-navnet for ${m.navn} i ${spilNavn}?\n\n`
      + 'Spilleren vises igen med sit fælles navn overalt i spillet. Runde-Botten melder det '
      + 'IKKE — så gentages det fjernede navn ikke på ligavæggene. Gamle opslag på ligavæggen '
      + 'beholder det gamle navn.\n\n'
      + 'Spilleren kan selv vælge et nyt navn bagefter.',
    );
    if (!ok) return;
    setBusy(`navn:${m.uid}`);
    setBesked(null);
    const r = await callNulstilSpilNavn({ gameId, maalUid: m.uid });
    if (!r.ok) setBesked({ kind: 'err', text: r.error });
    else {
      setBesked({ kind: 'ok', text: `Spil-navnet for ${m.navn} er nulstillet.` });
      await hent(gameId);
    }
    setBusy('');
  }

  // Dubletter (samme navn to gange i spillet) — en fejl, der ellers kun kan
  // opstå tavst: tilmelding og det fælles navn er frie skrivninger (QC B2).
  // TO SLAGS, TO RÅD. Har en af dem et spil-navn, er der TO veje — nulstil
  // spil-navnet, eller lad den uden spil-navn skifte sit fælles navn — og
  // rådet må ikke kun pege på den ene spiller (QC): den med spil-navnet kan
  // være den, der kom først. Derfor står hvem der kom med hvornår (serveren
  // sender joinedAt og kaldenavnSatAt for dublet-rækker). Deler to deres
  // FÆLLES navn, er der intet spil-navn at nulstille, og rådet om knappen
  // ville pege på noget, der ikke findes (QC).
  // GATEN ER `skelt` (står rækken med en parentes?), ikke harKaldenavn: et
  // spil-navn lig ens EGET fælles navn («ANNA» hos Anna) giver ingen parentes,
  // og rådet «Begge står med en parentes» ville lyve (QC). Står der både et
  // skelt par og et rent par i spillet, vises begge råd.
  const dubletter = (data?.deltagere || []).filter((d) => d.dublet);
  const harDubletter = dubletter.length > 0;
  const skelte = dubletter.filter((d) => d.skelt);
  const harUskelte = dubletter.some((d) => !d.skelt);

  if (loading) return <p style={{ color: 'var(--c-muted)' }}>Henter spil…</p>;
  if (!spil.length) return <p style={{ color: 'var(--c-muted)' }}>Der findes ingen spil endnu.</p>;

  return (
    <div>
      <div className="card mb-2">
        <h3 className="card__title">🧑‍🤝‍🧑 Liga-medlemmer</h3>
        <p style={{ color: 'var(--c-muted)', margin: '0 0 0.6rem' }}>
          Meld en spiller ind i eller ud af en privat liga. Vælg først spillet.
        </p>
        <label>
          Spil{' '}
          <select aria-label="Vælg spil" value={gameId} onChange={(e) => setGameId(e.target.value)}>
            {spil.map((g) => <option key={g.id} value={g.id}>{g.name || g.id}</option>)}
          </select>
        </label>
      </div>

      {/* GATEN ER EVNEN (harLigaKopi — spillets forgænger), den samme som
          serverens. Ikke navnet, ikke sæsonen. */}
      {harLigaKopi(valgtSpil) && (
        <LigaKopiKort
          game={valgtSpil}
          kildeNavn={spil.find((g) => g.id === valgtSpil.forgaenger)?.name || valgtSpil.forgaenger}
          onSkrevet={() => hent(gameId)}
        />
      )}

      {besked && (
        <p role={besked.kind === 'err' ? 'alert' : 'status'}
          className={`badge ${besked.kind === 'err' ? 'badge--red' : 'badge--green'} mb-2`}
          style={{ display: 'inline-block' }}
        >
          {besked.text}
        </p>
      )}

      {!henter && harDubletter && (
        <p role="status" className="badge badge--red mb-2" style={{ display: 'inline-block' }} data-testid="navne-dubletter">
          {skelte.length > 0 && '⚠ To spillere vises med samme navn i dette spil. Begge står med en parentes i stillingen: spil-navnet med det fælles navn, den anden som «(fælles navn)». To veje: nulstil spil-navnet (knappen «Nulstil spil-navn» ud for spilleren med spil-navn), eller bed spilleren uden spil-navn skifte sit fælles navn under Profil. Se, hvem der kom først:'}
          {skelte.length > 0 && (
            <span style={{ display: 'block', marginTop: '0.3rem' }} data-testid="dublet-tidslinje">
              {skelte.map((d) => (
                <span key={d.uid} style={{ display: 'block' }}>
                  {d.navn}: med i spillet siden {dato(d.joinedAt)}
                  {d.harKaldenavn ? `, spil-navn valgt ${dato(d.kaldenavnSatAt)}` : ', intet spil-navn'}
                </span>
              ))}
            </span>
          )}
          {harUskelte && (
            <span style={{ display: 'block', marginTop: skelte.length > 0 ? '0.3rem' : 0 }}>
              ⚠ To spillere har samme fælles navn i dette spil og kan ikke skelnes i stillingen. Der er intet spil-navn at nulstille — bed en af dem vælge et spil-navn under «Navn og hold» i spillet.
            </span>
          )}
        </p>
      )}

      {henter && <p style={{ color: 'var(--c-muted)' }}>Henter ligaer…</p>}
      {fejl && <p role="alert" style={{ color: 'var(--c-err)' }}>{fejl}</p>}

      {!henter && !fejl && data && data.ligaer.length === 0 && (
        <div className="card">
          <p style={{ margin: 0 }}>
            Der er ingen ligaer i dette spil endnu. En liga oprettes af en spiller
            selv under spillets <strong>👥 Ligaer</strong>-fane.
          </p>
        </div>
      )}

      {!henter && !fejl && data?.ligaer.map((lg) => {
        const medlemsUids = new Set(lg.medlemmer.map((m) => m.uid));
        // Kun spillets DELTAGERE tilbydes. En liga-tilmelding af en, der ikke
        // er i spillet, opretter ham — men listen skal vise det forventede.
        const kanTilfoejes = (data.deltagere || []).filter((d) => !medlemsUids.has(d.uid));
        return (
          <div className="card mb-2" key={lg.id}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h4 style={{ margin: 0 }}>{lg.navn}</h4>
              <span className="badge badge--muted">
                {lg.medlemmer.length} medlem{lg.medlemmer.length === 1 ? '' : 'mer'}
              </span>
            </div>

            <ul style={{ listStyle: 'none', padding: 0, margin: '0.6rem 0 0' }}>
              {lg.medlemmer.map((m) => {
                const erEjer = m.uid === lg.ownerUid;
                return (
                  <li key={m.uid} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
                    <span>{m.navn}</span>
                    {m.dublet && <span className="badge badge--red" title="Samme navn som en anden spiller i spillet">dublet</span>}
                    {erEjer && <span className="badge badge--muted">ejer</span>}
                    {m.harKaldenavn && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        style={erEjer ? { marginLeft: 'auto' } : undefined}
                        disabled={busy === `navn:${m.uid}`}
                        onClick={() => nulstil(m)}
                      >
                        Nulstil spil-navn
                      </button>
                    )}
                    {/* Ejeren kan ikke fjernes — en ejerløs liga er en tilstand,
                        ingen flade kan rette. Serveren afviser det også. */}
                    {!erEjer && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        style={{ marginLeft: 'auto' }}
                        disabled={busy === `${lg.id}:${m.uid}`}
                        onClick={() => {
                          // Konsekvenserne står i dialogen, ikke kun i planen.
                          const ok = window.confirm(
                            `Meld ${m.navn} ud af ${lg.navn}?\n\n`
                            + 'Han mister adgangen til ligaens tips og væg. '
                            + 'Er det hans eneste liga i spillet, ser han en TOM stilling '
                            + 'uden fejlbesked.\n\n'
                            + 'Hans egne opslag på ligavæggen bliver stående.\n\n'
                            + 'Det kan meldes ind igen bagefter — ingen point går tabt.',
                          );
                          if (ok) saet(lg.id, m.uid, false, lg.navn);
                        }}
                      >
                        Meld ud
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem' }}>
              {kanTilfoejes.length === 0 ? (
                <span style={{ color: 'var(--c-muted)', fontSize: '0.9rem' }}>
                  {(data.deltagere || []).length === 0
                    ? 'Ingen deltagere i spillet endnu.'
                    : 'Alle spillets deltagere er allerede medlem.'}
                </span>
              ) : (
                <>
                  <select
                    aria-label={`Vælg spiller til ${lg.navn}`}
                    value={valg[lg.id] || ''}
                    onChange={(e) => setValg((v) => ({ ...v, [lg.id]: e.target.value }))}
                  >
                    <option value="">Vælg spiller…</option>
                    {kanTilfoejes.map((d) => (
                      <option key={d.uid} value={d.uid}>{d.navn}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={!valg[lg.id] || busy.startsWith(`${lg.id}:`)}
                    onClick={() => {
                      const uid = valg[lg.id];
                      const navn = kanTilfoejes.find((d) => d.uid === uid)?.navn || 'spilleren';
                      // Knapteksten skal love præcis det, den gør: en
                      // tilføjelse afslører HELE tip-historikken begge veje,
                      // ikke kun fremtidige runder.
                      const ok = window.confirm(
                        `Meld ${navn} ind i ${lg.navn}?\n\n`
                        + 'Han kan så se ALLE ligaens tidligere tips — og ligaen kan se alle hans. '
                        + 'Det gælder hele spillets historik, ikke kun kommende runder.',
                      );
                      if (ok) saet(lg.id, uid, true, lg.navn);
                    }}
                  >
                    Meld ind
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
