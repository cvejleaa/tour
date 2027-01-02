/**
 * HelpPage — "Sådan virker det". Indholdet skifter efter PLATFORM_MODE:
 *  - Platform (Vejleaa Tip / Superliga): fuld guide til fodbold-tipning.
 *  - Tour (standalone): den oprindelige cykel-guide.
 * Pointreglerne for Tour genbruges fra den centrale PointRules.
 */
import { Link } from 'react-router-dom';
import PointRules from '../components/PointRules';
import { PLATFORM_MODE } from '../lib/platform';
import { useGames } from '../features/games/useGames';
import { spilOversigt } from '../features/games/spilOrden';
import { GAME_STATUS_LABEL } from '../lib/constants';
import { puljeKonfig } from '../lib/superligaScoring';
import { harKnockout } from '../lib/faser';
import { knockoutRegel } from '../lib/facit';

function Section({ emoji, title, children }) {
  return (
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h2 className="card__title" style={{ marginTop: 0 }}>{emoji} {title}</h2>
      <div style={{ color: 'var(--c-text)', fontSize: '0.92rem', lineHeight: 1.7 }}>{children}</div>
    </div>
  );
}

/** Kort til ét spil i "Spillene lige nu"-oversigten. */
function GameBlurb({ emoji, name, status, children }) {
  return (
    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.5rem 0' }}>
      <span aria-hidden="true" style={{ fontSize: '1.4rem', lineHeight: 1 }}>{emoji}</span>
      <div>
        <div style={{ fontWeight: 600 }}>
          {name}
          {status && <span className="badge badge--muted" style={{ marginLeft: '0.4rem', fontWeight: 400 }}>{status}</span>}
        </div>
        <div style={{ color: 'var(--c-muted)' }}>{children}</div>
      </div>
    </div>
  );
}

// Redaktionelle beskrivelser pr. spil-id. BEVIDST evne-frie ud over spillets
// grundform: pulje-tippet (det felt, der skifter navn og form pr. spil)
// AFLEDES af game.pulje.labels nedenfor, så teksten ikke kan drifte fra
// virkeligheden ("et spejl af levende data er en løgn med forsinkelse").
// Et spil uden nøgle får en generisk hale — det kan mangle tekst, aldrig lyve.
const BLURBS = {
  superliga2627: (
    <>Tip fodboldkampene runde for runde (1X2). Point <strong>følger oddsene</strong>, og der er bonus
    for at ramme rundens kupon og et lille væddemål (Chancen). Følg holdenes Elo og dyst i mini-ligaer.</>
  ),
  'pl2627-efteraar': (
    <>Tip Premier League-kampene runde for runde (1X2). Point <strong>følger oddsene</strong>, med
    runde-bonus og Chancen — og følg holdenes Elo og dyst i mini-ligaer.</>
  ),
  // Foråret er en FORTSÆTTELSE: alle starter på 0, men Elo fortsætter fra
  // efterårets slutrating (samme ord som guiden og Elo-fanen).
  'pl2627-foraar': (
    <>Anden halvleg af Premier League: tip forårets kampe runde for runde (1X2). Point
    {' '}<strong>følger oddsene</strong>, med runde-bonus og Chancen. Alle starter på 0 — men holdenes
    Elo fortsætter fra efterårets slutrating. Dyst i mini-ligaer.</>
  ),
  // Håndbold-VM: grundformen alene. Knockout-reglen AFLEDES af spillets
  // fasekalender nedenfor (harKnockout), så den hverken kan mangle eller stå
  // på et spil, der ikke har knockout.
  hvm2027: (
    <>Tip VM-kampene i håndbold dag for dag (1X2). Point <strong>følger oddsene</strong>, med
    dagens bonus og Chancen — og følg holdenes Elo og dyst i mini-ligaer.</>
  ),
  'hem2026-damer': (
    <>Tip dame-EM-kampene i håndbold dag for dag (1X2). Point <strong>følger oddsene</strong>, med
    dagens bonus og Chancen — og følg holdenes Elo og dyst i mini-ligaer.</>
  ),
  tour2026: (
    <>Cykel-tipning etape for etape: hold på etapevinderen, bedste hold, bjerg- og sprintpoint.</>
  ),
  vm2026: (
    <>Vores fodbold-VM-tipning fra sommeren.</>
  ),
};

/** "Spillene lige nu" — AFLEDT af den levende games-collection via spilOversigt,
 *  så hjælpen pr. konstruktion viser præcis de spil, brugeren også ser under
 *  🎮 Spil: aldrig et skjult spil, aldrig en forkert status. Den hardkodede
 *  liste her stod med Touren som "i gang" efter sin afslutning og uden PL —
 *  det var netop den "lige nu"-løgn, reglen i CLAUDE.md er opkaldt efter.
 *  Også RÆKKEFØLGEN er oversigtens: sektionerne i samme orden som på 🎮 Spil
 *  (mine, andre, åbne, afsluttede), hver nyeste først — ingen egen sortering
 *  her, der kan drive fra den. */
function SpilleneLigeNu() {
  const { games, myGameIds, loading } = useGames();
  const { mine, andre, open, afsluttede } = spilOversigt(games, myGameIds);
  const synlige = [...mine, ...andre, ...open, ...afsluttede];

  if (loading) return <p style={{ margin: 0 }}>Henter spillene …</p>;
  if (synlige.length === 0) {
    return <p style={{ margin: 0 }}>Se alle spil under <Link to="/spil">🎮 Spil</Link>.</p>;
  }
  return (
    <>
      <p style={{ margin: '0 0 0.25rem', fontSize: '0.85rem' }}>
        Dine spil — og dem, du kan tilmelde dig (samme liste som under <Link to="/spil">🎮 Spil</Link>):
      </p>
      {synlige.map((g) => {
        // puljeKonfig — IKKE g.pulje.labels råt: Superligaens post har ingen
        // labels (kun poolSize), så en rå læsning fjernede hele pulje-linjen
        // for SL. puljeKonfig leverer default-ordene ("mesterskabsspillet"),
        // præcis som FootballHelp gør ét niveau dybere (QC-fund på 6341f42).
        const pulje = puljeKonfig(g);
        return (
          <GameBlurb key={g.id} emoji={g.emoji} name={g.name} status={GAME_STATUS_LABEL[g.status] ?? null}>
            {BLURBS[g.id]}
            {harKnockout(g) && <> {knockoutRegel(g)}</>}
            {pulje && (
              // En runde-pulje NÅR semifinalerne; «står i» er liga-sprog.
              <> Dertil et pulje-tip om, hvem der {pulje.facitKilde === 'runde' ? 'når' : 'står i'} <strong>{pulje.labels.top}</strong>
              {pulje.nedSize > 0 ? <> — og hvem der hænger i <strong>{pulje.labels.ned}</strong></> : null}.</>
            )}
            {/* Halen lover kun det, spillet kan holde: Guide-fanen findes kun
                for medlemmer (ellers ses kun Deltag-kortet), og eksterne spil
                åbnes i deres egen app. */}
            {g.externalUrl ? (
              <> Kører i sin egen app — <a href={g.externalUrl} target="_blank" rel="noopener noreferrer">åbn spillet ↗</a>.</>
            ) : myGameIds.has(g.id) ? (
              <> Fuld guide inde i spillet under <strong>❓ Guide</strong>.</>
            ) : (
              <> Tryk <strong>Deltag</strong> under <Link to="/spil">🎮 Spil</Link> for at være med.</>
            )}
          </GameBlurb>
        );
      })}
    </>
  );
}

// ── Platform-hjælp (samlesiden) — handler om HELE platformen, ikke ét spil ────
function PlatformHelp() {
  return (
    <div className="container">
      <h1 style={{ margin: '0 0 0.35rem', fontSize: '1.5rem' }}>❓ Velkommen til Vejleaa Tip</h1>
      <p style={{ color: 'var(--c-muted)', margin: '0 0 1.25rem', fontSize: '0.95rem' }}>
        Én konto — flere tippespil. Her forklarer vi, hvordan platformen hænger sammen. Hjælp til det
        <strong> enkelte spil</strong> finder du inde i spillet under fanen <strong>❓ Guide</strong>.
      </p>

      <Section emoji="🎮" title="Én bruger, flere spil">
        Du har <strong>én konto</strong> til det hele. Under <Link to="/spil">🎮 Spil</Link> ser du alle
        tippespil: dem du er med i, og dem du kan <strong>tilmelde dig</strong>. Tryk <strong>Deltag</strong>
        {' '}på et spil, så er du med — du kan sagtens være med i flere på én gang. Hvert spil har sin
        <strong> egen stilling, sine egne point og sine egne mini-ligaer</strong>, så de blander sig ikke.
        {/* Ligaen for alle gælder hvert spil (harAlleLiga er sand for alle
            ikke-afsluttede spil) — derfor ingen gate her på platformssiden. */}
        <span data-testid="hjaelp-alle-liga-platform">
          {' '}I hvert spil er der desuden ligaen <strong>«Alle i spillet»</strong>, som du kommer med i
          {' '}automatisk, når du tilmelder dig. Du kan forlade den — og melde dig ind igen — under spillets
          {' '}<strong>👥 Ligaer</strong>.
        </span>
      </Section>

      <Section emoji="🏟️" title="Spillene lige nu">
        <SpilleneLigeNu />
      </Section>

      <Section emoji="🙂" title="Din profil & login">
        <span data-testid="hjaelp-profil">
          Du logger ind med <strong>Google</strong> eller e-mail. På <Link to="/profil">Profil</Link> vælger du
          dit <strong>fælles navn og emoji</strong> og styrer dine e-mail-påmindelser. Dem bruger alle spil, hvor
          du ikke har valgt andet: inde i hvert spil kan du under <strong>«🙂 Navn og hold»</strong> give dig
          selv et <strong>andet navn og en anden emoji i netop dét spil</strong> — og vælge dit{' '}
          <strong>yndlingshold</strong> (holdene er jo forskellige fra spil til spil). De andre kan altid se dit
          fælles navn med småt under dit spil-navn i stillingen.
        </span>
      </Section>

      <Section emoji="💬" title="Skriv sammen">
        <Link to="/beskeder">Beskeder</Link> er private 1-til-1-beskeder mellem spillere. Derudover har hver
        mini-liga sin egen <strong>væg</strong> inde i det spil, ligaen hører til. Væggen i «Alle i spillet» er
        {' '}Runde-Bottens — dér skriver kun botten, og den giver ingen adgang til beskeder. Et rødt tal ved
        {' '}“Beskeder” viser ulæste beskeder.
      </Section>

      {/* MIT KRÆVER, AT NOTITSEN FØLGER MED FILERNE. Vite skriver ingen
          licensfil for assets, så notitsen ligger i public/licenser.txt, og
          linjen her peger på den. Et almindeligt <a> og ikke <Link>: filen er
          ikke en rute i appen. */}
      <p style={{ color: 'var(--c-muted)', fontSize: '0.8rem', marginTop: '1.25rem' }} data-testid="licenser">
        Landeflagene er fra <strong>flag-icons</strong> af Panayiotis Lipiridis (MIT-licens). De ligger
        {' '}på vores egen server, så der hentes intet fra andre. Licensteksten står
        {' '}i <a href="/licenser.txt">licenser.txt</a>.
      </p>
    </div>
  );
}

// ── Tour / standalone-hjælp (uændret) ─────────────────────────────────────────
function TourHelp() {
  return (
    <div className="container">
      <h1 style={{ margin: '0 0 1rem', fontSize: '1.4rem' }}>❓ Sådan virker det</h1>

      <Section emoji="🚴" title="Tip etaperne">
        Gå til <Link to="/etaper">Etaper</Link> og tip cykelhold på hver etape: etapevinderens hold,
        bedste hold blandt de første ryttere, flest bjergpoint og flest sprintpoint. Du kan rette
        dit tip helt indtil <strong>etapestart</strong> – derefter låses det. Find hurtigt de etaper,
        du mangler, under filteret <em>“Mangler tip”</em> eller via <Link to="/">forsidens</Link> “Mine opgaver”.
      </Section>

      <Section emoji="🎯" title="Sådan får du point">
        <PointRules />
      </Section>

      <Section emoji="🎁" title="Bonusspørgsmål">
        På <Link to="/bonus">Bonus</Link> svarer du på sæson- og klassements-spørgsmål, fx hvem
        der vinder den samlede Tour eller bjergtrøjen. Hvert spørgsmål giver det antal point,
        der står ved spørgsmålet, hvis du svarer rigtigt. Spørgsmålene har deres egen deadline og låses derefter.
      </Section>

      <Section emoji="🏆" title="Mini-ligaer">
        På <Link to="/ligaer">Ligaer</Link> kan du oprette en liga (du får en join-kode) eller
        tilmelde dig en eksisterende. I en liga dyster I på en stilling, og ligaens manager kan stille
        <strong> ligaens egne bonusspørgsmål</strong>. Husk at svare på dem – de tæller kun i den liga.
        Mangler du svar i en liga, vises det på forsidens “Mine opgaver”.
      </Section>

      <Section emoji="📋" title="Mine opgaver">
        På <Link to="/">forsiden</Link> samler “Mine opgaver” alt, du mangler at svare på inden deadline:
        utippede etaper, åbne bonusspørgsmål og liga-bonus på tværs af dine ligaer. Tallet i menuen
        viser, hvor meget der mangler i alt.
      </Section>

      <Section emoji="💬" title="Skriv sammen">
        I har to steder at snakke: <Link to="/beskeder">Beskeder</Link> er private 1-til-1-beskeder
        mellem spillere, og hver liga har sin egen <strong>væg</strong>, hvor I kan kommentere og
        sætte emoji-reaktioner. Et rødt tal ved “Beskeder” viser ulæste beskeder.
      </Section>

      <Section emoji="✉️" title="E-mail-påmindelser">
        Du får automatisk en <strong>e-mail-påmindelse</strong> på etapedage, hvis du mangler at tippe.
        Vil du være fri, kan du slå dem fra under <Link to="/profil">Profil</Link> (“Send mig
        e-mail-påmindelser …”).
      </Section>

      <Section emoji="🙂" title="Din profil & avatar">
        På <Link to="/profil">Profil</Link> kan du vælge et <strong>emoji som profilbillede</strong> i
        stedet for dine initialer, sætte dit yndlingshold og styre dine e-mail-præferencer.
      </Section>
    </div>
  );
}

export default function HelpPage() {
  return PLATFORM_MODE ? <PlatformHelp /> : <TourHelp />;
}
