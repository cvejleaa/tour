// MessagesPage i PLATFORM-tilstand: kontaktkredsen kommer fra mini-ligaerne på
// tværs af spil, og en sendt besked SKAL bære både leagueId og gameId — ellers
// afviser serverens game-league-gren den. Payload-asserten her er båndet, der
// gør mutationen "drop gameId" rød. Desuden: uden delt mini-liga skal den tomme
// tilstand være en invitation, ikke "vælg en spiller ovenfor" (der er ingen).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../lib/platform', async (orig) => ({ ...(await orig()), PLATFORM_MODE: true }));
vi.mock('../components/Avatar', () => ({ default: () => null }));
vi.mock('../features/comments/EmojiPicker', () => ({ default: () => null }));

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));
vi.mock('../features/leaderboard/useStandings', () => ({
  useStandings: () => ({
    standings: [
      { uid: 'me', displayName: 'Mig' },
      { uid: 'b', displayName: 'Bo' },
      { uid: 'x', displayName: 'Xenia' }, // deler INGEN mini-liga → må ikke stå i dropdownen
    ],
    loading: false,
  }),
}));
// Tour-kilden er tom; på platformen bruges cross-game-hooken.
vi.mock('../features/leagues/useLeagues', () => ({ useLeagues: () => ({ leagues: [] }) }));

const mockLeagues = vi.fn();
vi.mock('../features/games/useMyLeaguesAcrossGames', () => ({
  useMyLeaguesAcrossGames: () => mockLeagues(),
}));

const mockMessages = vi.fn(() => ({ messages: [], loading: false }));
vi.mock('../features/comments/useMessages', async (orig) => ({
  ...(await orig()),
  useMyMessages: () => mockMessages(),
}));

const mockSend = vi.fn(() => Promise.resolve('new-id'));
vi.mock('../features/comments/commentActions', async (orig) => ({
  ...(await orig()),
  sendMessage: (...a) => mockSend(...a),
  deleteMessage: vi.fn(),
}));
vi.mock('../features/comments/dmRead', () => ({ markConversationSeen: vi.fn() }));

import MessagesPage from './MessagesPage';

function renderPage() {
  return render(<MemoryRouter><MessagesPage /></MemoryRouter>);
}

describe('MessagesPage (platform) — mini-liga-kontakter + gameId på beskeden', () => {
  beforeEach(() => {
    mockSend.mockClear();
    mockMessages.mockReturnValue({ messages: [], loading: false });
  });

  it('dropdownen viser KUN mini-liga-fæller, og Send bærer både leagueId og gameId', async () => {
    // me deler mini-ligaen L (i spil G) med b — ikke med x.
    mockLeagues.mockReturnValue({
      leagues: [{ id: 'L', gameId: 'G', memberUids: ['me', 'b'] }],
      loading: false,
    });
    renderPage();

    const select = screen.getByLabelText('Vælg modtager');
    // Bo er en mulig modtager; Xenia (ingen delt liga) er det IKKE.
    expect(screen.getByRole('option', { name: 'Bo' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Xenia' })).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    const ta = screen.getByLabelText('Ny privat besked');
    fireEvent.change(ta, { target: { value: 'Hej Bo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
      from: 'me', to: 'b', text: 'Hej Bo', leagueId: 'L', gameId: 'G',
    }));
  });

  it('en regel-afvisning (permission-denied) vises som en dansk, handlingsanvisende fejl — ikke Firestores engelske', async () => {
    mockLeagues.mockReturnValue({
      leagues: [{ id: 'L', gameId: 'G', memberUids: ['me', 'b'] }],
      loading: false,
    });
    // Modparten har fx netop forladt mini-ligaen → serveren afviser.
    const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    mockSend.mockRejectedValueOnce(denied);
    renderPage();

    fireEvent.change(screen.getByLabelText('Vælg modtager'), { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.change(screen.getByLabelText('Ny privat besked'), { target: { value: 'Hej' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Dansk tekst der nævner (mini-)ligaen — og IKKE Firestores rå besked.
    expect(await screen.findByText(/deler måske ikke længere en mini-liga/i)).toBeInTheDocument();
    // QC på 45c21f0: to, der begge står i «Alle i spillet», deler stadig en liga —
    // teksten skal sige, at den ikke tæller.
    expect(screen.getByText(/deler måske ikke længere en mini-liga/i).textContent)
      .toBe('Beskeden kunne ikke sendes — I deler måske ikke længere en mini-liga. «Alle i spillet» tæller ikke — den giver ikke privatbeskeder.');
    expect(screen.queryByText(/insufficient permissions/i)).not.toBeInTheDocument();
  });

  it('uden delt mini-liga viser den tomme tilstand en invitation med link til Spil — ikke "vælg en spiller"', () => {
    mockLeagues.mockReturnValue({ leagues: [], loading: false });
    renderPage();

    // Ærlig invitation, ikke blindgyden.
    expect(screen.getByTestId('dm-no-contacts')).toBeInTheDocument();
    expect(screen.getByText(/kom med i en pulje/i)).toBeInTheDocument();
    // QC på 45c21f0: en ny spiller står altid i «Alle i spillet» — teksten må
    // ikke modsige Ligaer-fanen.
    expect(screen.getByTestId('dm-no-contacts').textContent.replace(/\s+/g, ' ')).toBe(
      'Du deler endnu ikke en mini-liga med nogen. Du kan skrive privat med spillere, du deler en mini-liga med — kom med i en pulje under Spil. «Alle i spillet» tæller ikke — den giver ikke privatbeskeder.',
    );
    expect(screen.getByRole('link', { name: 'Spil' })).toHaveAttribute('href', '/spil');
    expect(screen.queryByText(/Vælg en spiller ovenfor/i)).not.toBeInTheDocument();
    // Ingen modtagere i dropdownen.
    expect(screen.queryByRole('option', { name: 'Bo' })).not.toBeInTheDocument();
  });

  it('viser STADIG gamle samtaler, når man ikke længere deler en mini-liga (historik går ikke tabt)', () => {
    // Ingen delt liga nu (dropdownen tom) — men en tidligere samtale med b
    // findes. Den skal vises, ikke skjules af invitations-tomtilstanden.
    mockLeagues.mockReturnValue({ leagues: [], loading: false });
    mockMessages.mockReturnValue({
      messages: [{
        id: 'm1', participants: ['b', 'me'], from: 'b', to: 'me',
        text: 'gammel besked', createdAt: { toMillis: () => 1 },
      }],
      loading: false,
    });
    renderPage();

    expect(screen.getByTestId('dm-conversation')).toBeInTheDocument();
    expect(screen.getByText('gammel besked')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('dm-conversation'));
    expect(screen.getByText(/I deler ikke længere en mini-liga/).textContent.replace(/\s+/g, ' ').trim())
      .toBe('I deler ikke længere en mini-liga, så du kan ikke skrive nye beskeder her. «Alle i spillet» tæller ikke — den giver ikke privatbeskeder.');
    // Invitationen må IKKE overtage, når der er en samtale at vise.
    expect(screen.queryByTestId('dm-no-contacts')).not.toBeInTheDocument();
  });
});
