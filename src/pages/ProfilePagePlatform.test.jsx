/**
 * ProfilePage i PLATFORM-tilstand.
 *
 * Yndlingshold hører til ét spil ad gangen på platformen, så feltet vises ikke
 * her. Regressionsværn: profilen må heller ikke SENDE feltet med — migrerede
 * brugere har et hold fra et andet spil i den globale profil, og den værdi
 * fik tidligere hele profil-gemningen til at fejle med "Ukendt hold".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MemoryRouter, Routes, Route, useParams, useSearchParams,
} from 'react-router-dom';

function FaneVisning() {
  const { gameId } = useParams();
  const [sp] = useSearchParams();
  return <div data-testid="fane-visning">{gameId} {sp.get('fane')}</div>;
}

// Profilsiden linker til spillenes faner (Dine navne i spillene) — derfor i en router.
const render = (ui) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

vi.mock('../lib/platform', () => ({ PLATFORM_MODE: true }));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'me', email: 'mig@eksempel.dk' },
    profile: {
      displayName: 'Carsten',
      avatarEmoji: null,
      // Efterladt af VM-migreringen: et fodboldlandshold i den globale profil.
      favoriteTeam: 'Danmark',
      emailOptOut: false,
    },
  }),
}));

const updateProfileMock = vi.fn(async () => {});
vi.mock('../features/profile/profileActions', () => ({
  updateProfile: (...a) => updateProfileMock(...a),
  updateDisplayName: vi.fn(async () => {}),
  updateContactEmail: vi.fn(async () => {}),
  changeLoginEmail: vi.fn(async () => {}),
  linkGoogleLogin: vi.fn(async () => {}),
  hasProvider: () => false,
}));

vi.mock('../features/comments/EmojiPicker', () => ({ default: () => null }));

// Mine spil og mine navne i dem — fra useGames' lytter på eget players-doc.
const mockSpil = {
  games: [
    { id: 'superliga2627', name: 'Superligaen' },
    { id: 'pl2627', name: 'Premier League' },
    { id: 'andet', name: 'Ikke mit spil' },
    // Eksternt spil (egen app) — med et players-dokument. Det må ikke få et
    // «Vælg et navn»-link til en fane, der ikke findes her (QC).
    { id: 'tour2026', name: 'Touren', externalUrl: 'https://tour.vejleaa.dk' },
  ],
  myGameIds: new Set(['superliga2627', 'pl2627', 'tour2026']),
  myNavne: { superliga2627: { kaldenavn: 'Tipkongen', spilAvatar: '🦁' }, pl2627: { kaldenavn: null, spilAvatar: null } },
  loading: false,
};
// splitGames er den ÆGTE — så filteret på eksterne spil testes, ikke en kopi.
vi.mock('../features/games/useGames', async (orig) => ({ ...(await orig()), useGames: () => mockSpil }));

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false, media: query, addListener: vi.fn(), removeListener: vi.fn(),
  })),
});

const { default: ProfilePage } = await import('./ProfilePage');

describe('ProfilePage (platform)', () => {
  beforeEach(() => {
    localStorage.clear();
    updateProfileMock.mockClear();
  });

  // QC: «Dine navne i spillene» LIGE under Navn-feltet, med sætningen om, hvor
  // det fælles navn bruges — ellers siger siden «Gemt» om et nyt navn, mens et
  // spil stadig viser kaldenavnet.
  it('lister mine navne i spillene lige under Navn — med sætningen om det fælles navn', () => {
    render(<ProfilePage />);
    const boks = screen.getByTestId('dine-spil-navne');
    expect(boks).toHaveTextContent('Dit navn bruges i de spil, hvor du ikke har valgt et spil-navn.');
    expect(within(boks).getByTestId('spil-navn-superliga2627').textContent.replace(/\s+/g, ' '))
      .toBe('Superligaen: «Tipkongen» 🦁 · Skift');
    expect(within(boks).getByTestId('spil-navn-pl2627').textContent.replace(/\s+/g, ' '))
      .toBe('Premier League: bruger dit fælles navn · Vælg et navn');
    // Et spil, jeg ikke er med i, står der ikke — og heller ikke et eksternt.
    expect(boks).not.toHaveTextContent('Ikke mit spil');
    expect(boks).not.toHaveTextContent('Touren');
    expect(within(boks).queryByTestId('spil-navn-tour2026')).toBeNull();
    expect(within(boks).getByRole('link', { name: 'Skift' })).toHaveAttribute('href', '/spil/superliga2627?fane=profil');
    expect(within(boks).getByRole('link', { name: 'Vælg et navn' })).toHaveAttribute('href', '/spil/pl2627?fane=profil');
    // Lige under Navn-feltet: samme form-group som feltet.
    expect(screen.getByTestId('profile-name').closest('.form-group')).toContainElement(boks);
  });

  it('linket fører til spillets «Navn og hold»-fane', async () => {
    rtlRender(
      <MemoryRouter initialEntries={['/profil']}>
        <Routes>
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/spil/:gameId" element={<FaneVisning />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Skift' }));
    expect(screen.getByTestId('fane-visning')).toHaveTextContent('superliga2627 profil');
  });

  it('viser ikke yndlingshold — det vælges inde i spillet', () => {
    render(<ProfilePage />);
    expect(screen.queryByLabelText('Yndlingshold')).toBeNull();
  });

  it('sender ikke favoriteTeam med, når profilen gemmes', async () => {
    render(<ProfilePage />);
    await userEvent.click(screen.getByRole('button', { name: /Gem profil/i }));
    expect(updateProfileMock).toHaveBeenCalledTimes(1);
    const payload = updateProfileMock.mock.calls[0][1];
    expect(payload).not.toHaveProperty('favoriteTeam');
    expect(payload).toEqual({ avatarEmoji: null, emailOptOut: false });
  });
});
