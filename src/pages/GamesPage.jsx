/**
 * GamesPage – spil-vælger for den samlede platform.
 *
 * Fire sektioner, i denne rækkefølge (spilOversigt i features/games/spilOrden.js):
 *  - "Mine spil": mine AKTIVE spil (kort linker til selve spillet).
 *  - "Andre spil": AKTIVE spil i deres egen app (link ud). Skjult, når tom.
 *  - "Åbne spil — deltag": spil brugeren kan tilmelde sig (Deltag-knap).
 *  - "Afsluttede spil": mine afsluttede + afsluttede eksterne, nederst.
 *    Skjult, når tom.
 * Alle lister står nyeste først (samme sortering som Admin → Spil-tidsplan).
 *
 * Data hentes live via useGames(); uid kommer fra useAuth().
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useGames } from '../features/games/useGames';
import { spilOversigt } from '../features/games/spilOrden';
import { joinGame, leaveGame } from '../features/games/gameActions';
import { forladBekraeftelse, forladPointAdvarsel } from '../features/games/forladTekst';
import { GAME_STATUS, GAME_STATUS_LABEL as STATUS_LABEL } from '../lib/constants';

function statusBadgeClass(status) {
  if (status === GAME_STATUS.LIVE) return 'badge badge--green';
  if (status === GAME_STATUS.FINISHED) return 'badge badge--muted';
  return 'badge badge--blue';
}

// ── Kort til et EKSTERNT spil (kører i sin egen app, fx tour.vejleaa.dk) ───────
// Linker ud i stedet for ind i platformen — bruges indtil spillet er migreret.
function ExternalGameCard({ game }) {
  return (
    <div className="card card--link">
      <a
        href={game.externalUrl}
        target="_blank"
        rel="noopener noreferrer"
        style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
        aria-label={`Åbn ${game.name} i sin egen app (nyt faneblad)`}
      >
        <div className="flex items-center justify-between">
          <h3 className="card__title" style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
            {game.logo
              ? <img src={game.logo} alt="" width={22} height={22} style={{ borderRadius: 6, flexShrink: 0 }} />
              : game.emoji && <span aria-hidden="true">{game.emoji}</span>}
            {game.name}
          </h3>
          <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
            {game.season && <span className="badge badge--muted">{game.season}</span>}
            <span className={statusBadgeClass(game.status)}>{STATUS_LABEL[game.status] ?? game.status}</span>
          </span>
        </div>
        <div style={{ marginTop: '0.4rem', color: 'var(--c-pitch)', fontSize: '0.9rem', fontWeight: 600 }}>
          Åbn spillet ↗
        </div>
      </a>
    </div>
  );
}

// ── Spil-kort til "Mine spil" ─────────────────────────────────────────────────
function MyGameCard({ game, onLeave, leaving }) {
  if (game.externalUrl) return <ExternalGameCard game={game} />;
  // Forlad findes kun, mens spillet er åbent — også med point: serveren
  // arkiverer (forladSpil), og dialogerne siger, hvad det betyder.
  const canLeave = game.status === GAME_STATUS.OPEN;
  return (
    <div className="card card--link">
      <Link
        to={`/spil/${game.id}`}
        style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
        aria-label={`Åbn spil: ${game.name}`}
      >
        <div className="flex items-center justify-between">
          <h3 className="card__title" style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
            {game.logo
              ? <img src={game.logo} alt="" width={22} height={22} style={{ borderRadius: 6, flexShrink: 0 }} />
              : game.emoji && <span aria-hidden="true">{game.emoji}</span>}
            {game.name}
          </h3>
          <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
            {game.season && <span className="badge badge--muted">{game.season}</span>}
            <span className={statusBadgeClass(game.status)}>{STATUS_LABEL[game.status] ?? game.status}</span>
          </span>
        </div>
      </Link>
      {canLeave && (
        <div style={{ marginTop: '0.5rem' }}>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => onLeave(game)}
            disabled={leaving}
            aria-label={`Forlad ${game.name}`}
          >
            {leaving ? 'Forlader…' : 'Forlad'}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Spil-kort til "Åbne spil" ─────────────────────────────────────────────────
function OpenGameCard({ game, onJoin, joining, tilbage = false }) {
  if (game.externalUrl) return <ExternalGameCard game={game} />;
  return (
    <div className="card">
      <div className="flex items-center justify-between">
        <h3 className="card__title" style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
          {game.emoji && <span aria-hidden="true">{game.emoji}</span>}
          {game.name}
        </h3>
        <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
          {game.season && <span className="badge badge--muted">{game.season}</span>}
          <span className={statusBadgeClass(game.status)}>{STATUS_LABEL[game.status] ?? game.status}</span>
        </span>
      </div>
      <div style={{ marginTop: '0.5rem' }}>
        <button
          className="btn btn--sm"
          onClick={() => onJoin(game)}
          disabled={joining}
          aria-label={tilbage ? `Vend tilbage til ${game.name}` : `Deltag i ${game.name}`}
        >
          {joining ? 'Tilmelder…' : tilbage ? 'Vend tilbage' : 'Deltag'}
        </button>
      </div>
    </div>
  );
}

// ── Hoved-komponent ───────────────────────────────────────────────────────────
export default function GamesPage() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const navigate = useNavigate();
  const { games, myGameIds, myPoints = {}, myForladt = new Set(), loading } = useGames();
  const { mine, andre, open, afsluttede } = spilOversigt(games, myGameIds);
  // Har jeg været med i et spil, der nu er afsluttet? Så er «Mine spil» ikke
  // tom, fordi jeg aldrig har været med — spillene er flyttet ned.
  const harEgneAfsluttede = afsluttede.some((g) => !g.externalUrl);

  const [busyId, setBusyId] = useState(null); // id på spil der behandles
  const [error, setError] = useState('');

  async function handleJoin(game) {
    setBusyId(game.id);
    setError('');
    const res = await joinGame(uid, game.id);
    setBusyId(null);
    // Efter tilmelding: hop direkte ind i spillet (til Tip), så man ikke skal
    // finde kortet igen. Fejl vises på oversigten.
    if (res.ok) navigate(`/spil/${game.id}`);
    else setError(res.error);
  }

  async function handleLeave(game) {
    // To dialoger, ikke én: den første siger hvad der sker, den anden — kun
    // for spillere med point — siger TALLET og hvad der sker med det.
    if (!window.confirm(forladBekraeftelse(game))) return;
    const point = Number(myPoints[game.id]) || 0;
    if (point > 0 && !window.confirm(forladPointAdvarsel(game, point))) return;
    setBusyId(game.id);
    setError('');
    const res = await leaveGame(uid, game.id);
    if (!res.ok) setError(res.error);
    setBusyId(null);
  }

  return (
    <div>
      <div className="hero">
        <h1 className="hero__title">🏆 Vejleaa Tip</h1>
        <p className="hero__subtitle">
          Vælg et spil og tip mod vennerne. Én konto — flere spil, hver med sin egen stilling og ligaer.
        </p>
      </div>

      {error && (
        <p className="badge badge--red mb-2" role="alert" style={{ display: 'block' }}>{error}</p>
      )}

      {loading ? (
        <div className="spinner" role="status" aria-label="Indlæser" />
      ) : (
        <>
          {/* Mine spil */}
          <section className="mb-2" aria-labelledby="spil-mine">
            <h2 id="spil-mine" className="card__title mb-2">Mine spil</h2>
            {mine.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state__icon">🎮</div>
                <div className="empty-state__title">
                  {harEgneAfsluttede
                    ? 'Du er ikke med i et aktivt spil lige nu. Dine afsluttede spil står nederst.'
                    : 'Du deltager ikke i nogen spil endnu.'}
                </div>
              </div>
            ) : (
              <div className="grid-2">
                {mine.map((g) => (
                  <MyGameCard
                    key={g.id}
                    game={g}
                    onLeave={handleLeave}
                    leaving={busyId === g.id}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Aktive spil i deres egen app (link ud) */}
          {andre.length > 0 && (
            <section className="mb-2" aria-labelledby="spil-andre">
              <h2 id="spil-andre" className="card__title mb-2">Andre spil</h2>
              <div className="grid-2">
                {andre.map((g) => (
                  <ExternalGameCard key={g.id} game={g} />
                ))}
              </div>
            </section>
          )}

          {/* Åbne spil — deltag */}
          <section className={afsluttede.length > 0 ? 'mb-2' : undefined} aria-labelledby="spil-aabne">
            <h2 id="spil-aabne" className="card__title mb-2">Åbne spil — deltag</h2>
            {open.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state__icon">✅</div>
                <div className="empty-state__title">Ingen åbne spil at deltage i lige nu.</div>
              </div>
            ) : (
              <div className="grid-2">
                {open.map((g) => (
                  <OpenGameCard
                    key={g.id}
                    game={g}
                    onJoin={handleJoin}
                    joining={busyId === g.id}
                    tilbage={myForladt.has(g.id)}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Afsluttede spil — mine og de eksterne, nederst. MyGameCard tegner
              selv et eksternt spil som link-ud og viser ingen Forlad for et
              afsluttet spil. */}
          {afsluttede.length > 0 && (
            <section aria-labelledby="spil-afsluttede">
              <h2 id="spil-afsluttede" className="card__title mb-2">Afsluttede spil</h2>
              <div className="grid-2">
                {afsluttede.map((g) => (
                  <MyGameCard
                    key={g.id}
                    game={g}
                    onLeave={handleLeave}
                    leaving={busyId === g.id}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
