/**
 * DineSpilNavne — «Dine navne i spillene» på profilsiden (kun platformen).
 *
 * En spiller, der vil skifte navn, klikker først på Profil. Navnet I ET SPIL
 * redigeres inde i spillet (🙂 Navn og hold), men her står, hvad man hedder i
 * hvert spil — og at det fælles navn ovenfor kun bruges dér, hvor man ikke har
 * valgt et spil-navn. Uden den sætning sagde siden «Gemt» om et nyt fælles
 * navn, mens et spil stadig viste det gamle kaldenavn (QC).
 *
 * Data kommer fra useGames' lytter på eget players-dokument pr. spil — ingen
 * ny forespørgsel.
 */
import { Link } from 'react-router-dom';
import { useGames, splitGames } from '../games/useGames';
import { gameTabPath } from '../games/GameTabLink';

export default function DineSpilNavne() {
  const { games, myGameIds, myNavne, loading } = useGames();
  if (loading) return null;
  // SAMME «mine» som spil-oversigten (splitGames): et eksternt spil kører i
  // sin egen app, og et «Vælg et navn»-link dertil ville føre til en fane,
  // der ikke findes her (QC).
  const { mine } = splitGames(games, myGameIds);
  if (mine.length === 0) return null;
  return (
    <div data-testid="dine-spil-navne" style={{ marginTop: '0.6rem' }}>
      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Dine navne i spillene</div>
      <p style={{ fontSize: '0.8rem', color: 'var(--c-muted)', margin: '0.15rem 0 0.35rem' }}>
        Dit navn bruges i de spil, hvor du ikke har valgt et spil-navn.
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '0.88rem' }}>
        {mine.map((g) => {
          const n = myNavne?.[g.id] || {};
          return (
            <li key={g.id} data-testid={`spil-navn-${g.id}`} style={{ marginBottom: '0.2rem' }}>
              <strong>{g.name || g.id}:</strong>{' '}
              {n.kaldenavn
                ? <>«{n.kaldenavn}»</>
                : <span style={{ color: 'var(--c-muted)' }}>bruger dit fælles navn</span>}
              {n.spilAvatar && <> {n.spilAvatar}</>}
              {' · '}
              <Link to={gameTabPath(g.id, { fane: 'profil' })}>{n.kaldenavn ? 'Skift' : 'Vælg et navn'}</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
