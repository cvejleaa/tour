/**
 * GameProfile — din profil I DETTE spil: dit navn og din avatar i spillet
 * (valgfrit — uden valg bruges den fælles profil) og dit yndlingshold, som er
 * spil-specifikt (holdene er forskellige fra spil til spil). Vælget gemmes på
 * games/{gameId}/players/{uid}.favoriteTeam og giver din avatar en RING i
 * holdets farve i spillets stilling og ligaer — se `football/useKlubFarver.js`.
 *
 * Ringen og ikke fyldet: fyldet er `avatarColor(uid)`, og det er dét, der
 * skiller spillerne fra hinanden. Indtil videre gjorde valget i øvrigt slet
 * intet uden for det her kort — den her linje beskrev en funktion, der ikke
 * fandtes.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import Avatar from '../../components/Avatar';
import ClubBadge from '../../components/ClubBadge';
import EmojiPicker from '../comments/EmojiPicker';
import { NEUTRAL_AVATAR_SET } from '../../data/avatarSet';
import { setPlayerFavoriteTeam, saetSpilNavn } from './gameActions';
import {
  spilVisning, faellesNavnAf, kaldenavnFejl, normaliserKaldenavn, KALDENAVN_MAKS,
} from '../../lib/spilNavn';
import { teamsOf, harLandeflag } from './football/teamInfo';
import { ringOgTemaTekst } from './football/yndlingsholdTekst';
import { badgeFor } from './football/badges';
import { useKlubFarver } from './football/useKlubFarver';
import { useKlubTema } from './useSpilTema';
import TroejeOversigt from './football/TroejeOversigt';

export default function GameProfile({ game, me }) {
  const gameId = game?.id;
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;

  // Spillets hold (fra spil-dokumentet), ellers Superliga-holdene som fallback.
  //
  // SORTERET PÅ DET VISTE NAVN, ikke på `name`. Listen vises med visningsnavnet
  // ("Nordsjælland"), og sorterede vi på `name` ("FC Nordsjælland"), stod den
  // under F og dermed et tilfældigt sted i en liste, brugeren læser som
  // alfabetisk. Værdien i `<option>` er stadig `name` — det er den, der gemmes
  // i `favoriteTeam` og matches på.
  const teams = useMemo(() => {
    const t = teamsOf(game);
    return [...t].sort((a, b) => (a.vis || a.name).localeCompare(b.vis || b.name, 'da'));
  }, [game]);

  // Ringen om avataren — se useKlubFarver. Følger det VALGTE hold i vælgeren,
  // ikke det gemte, så man kan se farven, før man trykker Gem.
  const klubFarver = useKlubFarver(game);
  // Temaets farve for det hold, man PEGER på. En anden farve end ringens, og
  // det er meningen — se `klubAccentAf` ved siden af `klubFarverAf`.
  const klubTema = useKlubTema(game);
  const [team, setTeam] = useState(me?.favoriteTeam ?? '');
  const [kaldenavn, setKaldenavn] = useState(typeof me?.kaldenavn === 'string' ? me.kaldenavn : '');
  const [spilAvatar, setSpilAvatar] = useState(typeof me?.spilAvatar === 'string' ? me.spilAvatar : null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // 'saved' | string | null
  // Navnets fejl står VED navnefeltet (fejl pr. felt): navnet går gennem
  // serveren, holdet og avataren gennem én skrivning — de kan fejle hver for sig.
  const [navnFejl, setNavnFejl] = useState(null);

  useEffect(() => { setTeam(me?.favoriteTeam ?? ''); }, [me?.favoriteTeam]);
  useEffect(() => { setKaldenavn(typeof me?.kaldenavn === 'string' ? me.kaldenavn : ''); }, [me?.kaldenavn]);
  useEffect(() => { setSpilAvatar(typeof me?.spilAvatar === 'string' ? me.spilAvatar : null); }, [me?.spilAvatar]);

  // Det fælles navn: users-profilen, ellers auth-brugerens navn, mens
  // profilen hentes (ellers blinker "?" ved hver indlæsning).
  const faellesNavn = faellesNavnAf(profile, null) || faellesNavnAf(user, '');
  // Avataren som spillet viser den: det GEMTE kaldenavn, den VALGTE avatar
  // (så man kan se den, før man trykker Gem). Samme helper som stillingen.
  const vis = spilVisning(
    { kaldenavn: me?.kaldenavn, spilAvatar },
    { displayName: faellesNavn, avatarEmoji: profile?.avatarEmoji },
    { fallback: '' },
  );

  const chosen = teams.find((t) => t.name === team) || null;
  const temafarve = klubTema(team);
  // Ringen for det valgte hold — null, når holdet ingen egen farve har (så
  // tegnes der ingen ring, og teksten må ikke love en).
  const ring = klubFarver(team);
  // Flag-spil: ingen trøje at tale om — se yndlingsholdTekst.js.
  const flagSpil = harLandeflag(game);
  // Trøjen som kampkortet ville tegne den — inkl. admin-overrides.
  const valgtBadge = useMemo(
    () => (chosen ? badgeFor(teams, chosen.name, game?.teamStyles, 'home') : null),
    [teams, chosen, game?.teamStyles],
  );

  async function save() {
    setBusy(true); setStatus(null); setNavnFejl(null);
    // NAVNET: kun når det er ændret — og gennem serveren, der ejer unikheden.
    // Formatet tjekkes først her med SAMME funktion som serveren, så en
    // åbenlys fejl ikke koster et kald.
    const nyt = normaliserKaldenavn(kaldenavn);
    const gammelt = typeof me?.kaldenavn === 'string' ? me.kaldenavn : '';
    let navnOk = true;
    if (nyt !== gammelt) {
      const fejl = nyt ? kaldenavnFejl(nyt) : null;
      const r = fejl ? { ok: false, error: fejl } : await saetSpilNavn(gameId, nyt);
      if (!r.ok) { setNavnFejl(r.error); navnOk = false; } else setKaldenavn(nyt);
    }
    const res = await setPlayerFavoriteTeam(uid, gameId, team, spilAvatar);
    // «Gemt ✓» KUN når alt lykkedes — ellers står den ved siden af en fejl.
    // Fejlede KUN navnet, er hold og avatar gemt alligevel, og det skal
    // siges: ellers tror spilleren, at intet blev gemt (QC).
    if (!res.ok) setStatus(res.error || 'error');
    else if (navnOk) setStatus('saved');
    else setStatus('delvist');
    setBusy(false);
  }

  return (
    <div className="card">
      <h3 className="card__title" style={{ marginTop: 0 }}>🙂 Din profil i {game?.name || 'spillet'}</h3>
      {/* TEKSTEN VAR FALSK, INDTIL RINGEN KOM. Her stod ordret, at valget
          "giver din avatar holdets farve i stillingen og i dine ligaer" — men
          `Avatar` brugte kun `favoriteTeam` til et Tour-cykelholds trøjebillede,
          og den kode er slået fra på platformen. Yndlingsholdet gjorde altså
          INTET synligt uden for det her kort. Nu passer sætningen, og den siger
          RING frem for "farve", fordi fyldet stadig er den personlige farve. */}
      {/* TO VIRKNINGER, TO FARVER — og de er med vilje forskellige. Ringen er
          TRØJEN (FCK hvid), temaet er KLUBFARVEN (FCK marineblå). Nævnes kun
          den ene, ser den anden ud som en fejl. Se `klubFarverAf` og
          `klubAccentAf` i football/badges.js. */}
      {/* NAVN OG AVATAR PR. SPIL — øverst, for det er det, en spiller, der vil
          skifte navn, leder efter (fanen hedder «Navn og hold»). */}
      <div className="form-group">
        <label className="form-label" htmlFor="game-kaldenavn">Dit navn i {game?.name || 'spillet'}</label>
        <input
          id="game-kaldenavn"
          className="input"
          type="text"
          value={kaldenavn}
          maxLength={KALDENAVN_MAKS}
          placeholder={faellesNavn || 'Dit navn'}
          onChange={(e) => { setKaldenavn(e.target.value); setNavnFejl(null); setStatus(null); }}
          style={{ maxWidth: 280 }}
          aria-describedby="game-kaldenavn-hjaelp"
          aria-invalid={navnFejl ? 'true' : undefined}
        />
        {navnFejl && <p className="form-error" role="alert" data-testid="navn-fejl" style={{ margin: '0.3rem 0 0' }}>{navnFejl}</p>}
        <p id="game-kaldenavn-hjaelp" style={{ color: 'var(--c-muted)', margin: '0.3rem 0 0', fontSize: '0.85rem' }} data-testid="kaldenavn-tekst">
          Du kan vælge et andet navn og en anden emoji i hvert spil. Ingen andre i {game?.name || 'spillet'} kan
          vælge det som spil-navn. Har to spillere samme navn, får spil-navnet det fælles navn i parentes, og den anden står som «Navn (fælles navn)».
          {' '}Uden et navn her ser de andre i {game?.name || 'spillet'} dit fælles navn «{faellesNavn}».
          {' '}De andre kan altid se dit fælles navn under dit spil-navn i stillingen.
          {/* KUN når spillet HAR Runde-Botten (aiRecaps !== false — samme
              gate som serverens opsamling), og kun «i næste opsamling»:
              skiftet meldes ikke straks (QC). */}
          {game?.aiRecaps !== false && ' Runde-Botten fortæller det i ligaens næste opsamling, når du skifter.'}
        </p>
      </div>

      <div className="form-group">
        <span className="form-label">Din avatar i {game?.name || 'spillet'}</span>
        <div className="flex gap-1" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <EmojiPicker
            onSelect={(e) => { setSpilAvatar(e); setStatus(null); }}
            emojis={NEUTRAL_AVATAR_SET}
            triggerLabel="😀"
            label="Vælg avatar i spillet"
          />
          <span style={{ fontSize: '1.5rem' }} data-testid="spil-avatar">{spilAvatar || '—'}</span>
          {spilAvatar && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSpilAvatar(null); setStatus(null); }}>
              Brug min profil-avatar
            </button>
          )}
          {!spilAvatar && (
            <span style={{ fontSize: '0.8rem', color: 'var(--c-muted)' }}>(uden valg bruges avataren fra din profil)</span>
          )}
        </div>
      </div>

      <p style={{ color: 'var(--c-muted)', marginTop: 0 }} data-testid="yndlingshold-tekst">
        Vælg dit <strong>yndlingshold</strong> i dette spil. {ringOgTemaTekst(flagSpil)}
        {' '}Holdet gælder kun her — andre spil har deres egne hold, og resten af appen bliver grøn.
      </p>

      <div className="flex items-center" style={{ gap: '0.75rem', margin: '0.5rem 0 1rem' }}>
        {/* NAVN OG EMOJI GÅR GENNEM spilVisning — kaldenavn og spil-avatar
            fra spiller-dokumentet, ellers users-profilen. Profilens felter
            (navn og avatar-emoji) læses ALDRIG fra spiller-dokumentet: dér
            stod de engang, ALTID undefined, så kortet viste "?" for hver
            eneste spiller, og en valgt avatar-emoji dukkede aldrig op
            (GameProfileAvatar.test.jsx). */}
        {/* `favoriteTeam` sendes IKKE med. Den prop betyder et CYKELHOLD i
            Tour-appen, og `team` her er et fodboldhold — i Tour-tilstand ville
            "Viborg FF" blive slået op i cykelholdene. Klubfarverne har deres
            egen prop netop derfor. */}
        <Avatar
          uid={uid}
          name={vis.navn}
          emoji={vis.emoji}
          klubFarver={ring}
          size={48}
        />
        <div>
          <div style={{ fontWeight: 700 }} data-testid="vist-navn">{vis.navn || faellesNavn}</div>
          <div style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            {/* TRØJEN VIA `badgeFor`, ikke via rådata. Her stod
                `chosen.troejer?.hjemme?.…` direkte, og så slog en admin-rettet
                farve (games/{id}.teamStyles) IKKE igennem — holdet kunne stå i
                én farve på kampkortet og en anden her. `badgeFor` er det ene
                sted, overrides læses. */}
            {chosen && <ClubBadge
              variant="troeje" code={valgtBadge.code} color={valgtBadge.color} size={22}
              color2={valgtBadge.color2} moenster={valgtBadge.moenster}
              aerme={valgtBadge.aerme} flag={valgtBadge.flag} title={chosen.name}
            />}
            {chosen ? (chosen.vis || chosen.name) : 'Intet hold valgt'}
          </div>
        </div>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="game-fav-team">Yndlingshold</label>
        <select
          id="game-fav-team" className="select" value={team}
          onChange={(e) => { setTeam(e.target.value); setStatus(null); }}
          style={{ maxWidth: 280 }}
        >
          <option value="">– Intet valgt –</option>
          {teams.map((t) => <option key={t.name} value={t.name}>{t.vis || t.name}</option>)}
        </select>
      </div>

      <div className="flex items-center" style={{ gap: '0.6rem', marginTop: '0.5rem' }}>
        <button className="btn btn--sm" onClick={save} disabled={busy}>{busy ? 'Gemmer…' : 'Gem'}</button>
        {status === 'saved' && <span className="badge badge--green">Gemt ✓</span>}
        {status === 'delvist' && (
          <span className="badge" data-testid="delvist-gemt">Hold og avatar er gemt — navnet er ikke ændret.</span>
        )}
        {status && status !== 'saved' && status !== 'delvist' && <span className="badge badge--red">{status === 'error' ? 'Kunne ikke gemme.' : status}</span>}
      </div>

      {/* HVAD VALGET GØR VED SIDEN — vist, ikke kun lovet.
          Ringen er trøjen og temaet er klubfarven, og for FCK er de hvid og
          marineblå. Uden en prøve at holde dem op imod ser den ene af dem ud
          som en fejl. Og for et hold UDEN kulør i nogen af de tre trøjer sker
          der ingenting — det skal siges dér, hvor valget træffes, ikke opdages
          bagefter. Crystal Palace står i datafilen med hvid, næsten sort og
          hvid igen. */}
      {chosen && (
        <p className="troejer__mrk" style={{ margin: '0 0 0.75rem' }} data-testid="tema-tekst">
          {/* ET FLAG-SPIL HAR INGEN TRØJE. Holdfilens landefarve giver både
              ring og tema (den har kulør nok, se haandboldVm2027Hold.js), så
              sætningen om, at de to «ikke altid er den samme farve», gælder
              kun, hvis de faktisk er forskellige — fx efter en admin-rettelse. */}
          {flagSpil ? (
            temafarve ? (
              <>
                <span
                  aria-hidden="true"
                  data-testid="temafarve"
                  style={{
                    width: 13, height: 13, borderRadius: 4, display: 'inline-block',
                    verticalAlign: '-1px', marginRight: '0.35rem',
                    background: temafarve.tema.pitch, border: '1px solid var(--c-border)',
                  }}
                />
                Spillet tones i landets farve.
                {/* RINGEN ER TOFARVET, når landet har en anden farve
                    (`sekundaerAf` i badges.js): den første yderst, den anden
                    som en stribe inderst. «Har samme farve» om en rød/hvid
                    ring var kun halvt sandt — og det er den hvide stribe, der
                    skiller Danmark fra Norge. */}
                {ring && (ring.primaer.toUpperCase() === temafarve.farve.toUpperCase()
                  ? (ring.sekundaer
                    ? ' Ringen om din avatar har samme farve yderst og landets anden farve inderst.'
                    : ' Ringen om din avatar har samme farve.')
                  : (ring.sekundaer
                    ? ' Ringen om din avatar har holdets første farve yderst og den anden inderst — her er temaet ikke ringens yderste farve.'
                    : ' Ringen om din avatar har holdets første farve — her er de to ikke den samme.'))}
              </>
            ) : (
              <>
                {chosen.vis || chosen.name} har ingen farve med kulør nok til at tone en hel side, så
                spillet bliver stående i appens grønne.
                {ring
                  ? (ring.sekundaer
                    ? ' Ringen om din avatar får stadig landets to farver.'
                    : ' Ringen om din avatar får stadig landets farve.')
                  : ' Holdet har ingen farve, så din avatar får ingen ring.'}
              </>
            )
          ) : temafarve ? (
            <>
              <span
                aria-hidden="true"
                data-testid="temafarve"
                style={{
                  width: 13, height: 13, borderRadius: 4, display: 'inline-block',
                  verticalAlign: '-1px', marginRight: '0.35rem',
                  background: temafarve.tema.pitch, border: '1px solid var(--c-border)',
                }}
              />
              Spillet tones i klubfarven. Ringen om din avatar er trøjen —
              de to er ikke altid den samme farve.
            </>
          ) : (
            <>
              Ingen af {chosen.vis || chosen.name}s tre trøjer har kulør nok til at tone en hel
              side, så spillet bliver stående i appens grønne.
              {ring ? ' Ringen om din avatar får trøjens farve som ellers.' : ' Holdet har ingen farve, så din avatar får ingen ring.'}
            </>
          )}
        </p>
      )}

      {/* OVERSIGTEN LIGGER HER, fordi man netop her skal vælge et hold — den er
          den hjælp, valget mangler, ikke et katalog for sig selv. */}
      <TroejeOversigt game={game} />
    </div>
  );
}
