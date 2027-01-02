/**
 * Tests for GamesPage.
 * Mocker useAuth, useGames-hooken og gameActions.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import GamesPage from './GamesPage';

// Undgå den rigtige Firebase-init (useGames-modulet importeres via importActual).
vi.mock('../firebase', () => ({ db: {}, auth: {} }));

// ── Mock AuthContext ──────────────────────────────────────────────────────────
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'me-uid' } }),
}));

// ── Mock useGames-hooken (sektionerne kommer fra den ÆGTE spilOrden.js, der ikke mockes) ──
let gamesData = [];
let myGameIds = new Set();
let myPoints = {};
let myForladt = new Set();
vi.mock('../features/games/useGames', async () => {
  const actual = await vi.importActual('../features/games/useGames');
  return {
    splitGames: actual.splitGames,
    useGames: () => ({ games: gamesData, myGameIds, myPoints, myForladt, loading: false }),
  };
});

// ── Mock gameActions ──────────────────────────────────────────────────────────
vi.mock('../features/games/gameActions', () => ({
  joinGame: vi.fn().mockResolvedValue({ ok: true }),
  leaveGame: vi.fn().mockResolvedValue({ ok: true }),
}));

global.confirm = vi.fn(() => true);
global.prompt = vi.fn(() => null);

const allGames = [
  { id: 'wm', name: 'VM 2026', emoji: '⚽', order: 1, season: '2026', status: 'open', joinable: true },
  { id: 'tour', name: 'Tour de France', emoji: '🚴', order: 2, season: '2026', status: 'live', joinable: true },
  { id: 'super', name: 'Superligaen', emoji: '🏆', order: 3, season: '2026/27', status: 'open', joinable: true },
];

function renderPage() {
  return render(<MemoryRouter><GamesPage /></MemoryRouter>);
}

describe('GamesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gamesData = allGames;
    myGameIds = new Set(['wm']); // jeg deltager i VM
    myPoints = { wm: 0 };
    myForladt = new Set();
  });

  it('viser mine spil under "Mine spil"', () => {
    renderPage();
    expect(screen.getByText('VM 2026')).toBeInTheDocument();
    // Linker til spillet
    const link = screen.getByRole('link', { name: /åbn spil: VM 2026/i });
    expect(link).toHaveAttribute('href', '/spil/wm');
  });

  it('viser åbne spil jeg ikke er med i', () => {
    renderPage();
    expect(screen.getByText('Tour de France')).toBeInTheDocument();
    expect(screen.getByText('Superligaen')).toBeInTheDocument();
    // Deltag-knapper for de åbne spil
    expect(screen.getByRole('button', { name: /deltag i Tour de France/i })).toBeInTheDocument();
  });

  it('kalder joinGame ved klik på Deltag', async () => {
    const { joinGame } = await import('../features/games/gameActions');
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /deltag i Tour de France/i }));
    await waitFor(() => {
      expect(joinGame).toHaveBeenCalledWith('me-uid', 'tour');
    });
  });

  it('kalder leaveGame ved bekræftet Forlad', async () => {
    const { leaveGame } = await import('../features/games/gameActions');
    renderPage();
    // VM er "open" → Forlad-affordance vises
    fireEvent.click(screen.getByRole('button', { name: /forlad VM 2026/i }));
    await waitFor(() => {
      expect(leaveGame).toHaveBeenCalledWith('me-uid', 'wm');
    });
  });

  // Forlad arkiverer (serveren): man forsvinder fra stilling og ligaer, tips
  // på kommende kampe slettes. Knappen findes kun, mens spillet er åbent — også
  // hvis admin sætter et spil tilbage fra "Afsluttet" til en anden status.
  it('spørger KUN én gang, når spilleren ingen point har — og dialogen siger hvad der sker', async () => {
    const { leaveGame } = await import('../features/games/gameActions');
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /forlad VM 2026/i }));
    await waitFor(() => expect(leaveGame).toHaveBeenCalledWith('me-uid', 'wm'));
    expect(global.confirm).toHaveBeenCalledTimes(1);
    const [tekst] = global.confirm.mock.calls[0];
    expect(tekst).toContain('Forlad "VM 2026"?');
    expect(tekst).toContain('tips på kommende kampe slettes');
    expect(global.prompt).not.toHaveBeenCalled();
  });

  it('spørger TO gange med tallet, når spilleren har point — og forlader først ved andet ja', async () => {
    const { leaveGame } = await import('../features/games/gameActions');
    myPoints = { wm: 12.5 };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /forlad VM 2026/i }));
    await waitFor(() => expect(leaveGame).toHaveBeenCalledWith('me-uid', 'wm'));
    expect(global.confirm).toHaveBeenCalledTimes(2);
    const [anden] = global.confirm.mock.calls[1];
    expect(anden).toContain('Du står med 12,5 point i VM 2026.');
    expect(anden).toContain('får du din stilling igen');
  });

  it('forlader IKKE, når spilleren siger nej til anden dialog', async () => {
    const { leaveGame } = await import('../features/games/gameActions');
    myPoints = { wm: 4 };
    global.confirm.mockImplementationOnce(() => true).mockImplementationOnce(() => false);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /forlad VM 2026/i }));
    await new Promise((r) => setTimeout(r, 0));
    expect(global.confirm).toHaveBeenCalledTimes(2);
    expect(leaveGame).not.toHaveBeenCalled();
  });

  it('et forladt spil står under Åbne spil med "Vend tilbage", ikke "Deltag"', () => {
    myGameIds = new Set();            // forladt = ikke medlem …
    myForladt = new Set(['wm']);      // … men arkivet ligger der
    renderPage();
    expect(screen.getByRole('button', { name: 'Vend tilbage til VM 2026' })).toHaveTextContent('Vend tilbage');
    expect(screen.queryByRole('button', { name: /deltag i VM 2026/i })).not.toBeInTheDocument();
    // De andre åbne spil siger stadig Deltag.
    expect(screen.getByRole('button', { name: /deltag i Superligaen/i })).toBeInTheDocument();
  });

  it('viser ikke Forlad for et spil i gang', () => {
    myGameIds = new Set(['tour']);
    renderPage();
    expect(screen.queryByRole('button', { name: /forlad Tour de France/i })).not.toBeInTheDocument();
  });

  // Et afsluttet spil, jeg var med i, flytter fra «Mine spil» ned under
  // «Afsluttede spil» — stadig som link ind i spillet, men uden Forlad.
  it('viser et afsluttet spil under "Afsluttede spil" — ikke under "Mine spil" — og uden Forlad', () => {
    gamesData = allGames.map((g) => (g.id === 'wm' ? { ...g, status: 'finished' } : g));
    renderPage();
    const afsluttede = screen.getByRole('region', { name: 'Afsluttede spil' });
    expect(within(afsluttede).getByText('Afsluttet')).toBeInTheDocument();
    expect(within(afsluttede).getByRole('link', { name: /åbn spil: VM 2026/i })).toHaveAttribute('href', '/spil/wm');
    const mine = screen.getByRole('region', { name: 'Mine spil' });
    expect(within(mine).queryByText('VM 2026')).toBeNull();
    expect(screen.queryByRole('button', { name: /forlad VM 2026/i })).not.toBeInTheDocument();
  });

  // Det brugeren bad om: et afsluttet eksternt spil skal STÅ på oversigten med
  // grå etiket — ikke forsvinde. Kortet skal stadig linke til sin egen app.
  // VENDT BEVIDST (spil-sortering): før stod det under «Andre spil»; nu står
  // det under «Afsluttede spil», og «Andre spil» findes ikke uden aktive
  // eksterne spil.
  it('viser et afsluttet eksternt spil under "Afsluttede spil" med link i behold — "Andre spil" er væk', () => {
    gamesData = [
      { id: 'tour2026', name: 'Tour de France 2026', emoji: '🚴', order: 1, season: '2026',
        status: 'finished', joinable: false, externalUrl: 'https://tour.vejleaa.dk' },
    ];
    myGameIds = new Set();
    renderPage();
    expect(screen.queryByText('Andre spil')).toBeNull();
    const afsluttede = screen.getByRole('region', { name: 'Afsluttede spil' });
    expect(within(afsluttede).getByText('Afsluttet')).toBeInTheDocument();
    const link = within(afsluttede).getByRole('link', { name: /åbn Tour de France 2026 i sin egen app/i });
    expect(link).toHaveAttribute('href', 'https://tour.vejleaa.dk');
    // …og det reklameres ikke som noget, man kan deltage i.
    expect(screen.getByText('Ingen åbne spil at deltage i lige nu.')).toBeInTheDocument();
  });

  it('et AKTIVT eksternt spil står under "Andre spil" — og "Afsluttede spil" findes ikke', () => {
    gamesData = [
      { id: 'tour2027', name: 'Tour de France 2027', emoji: '🚴', order: 9, season: '2027',
        status: 'live', joinable: false, externalUrl: 'https://tour.vejleaa.dk' },
    ];
    myGameIds = new Set();
    renderPage();
    const andre = screen.getByRole('region', { name: 'Andre spil' });
    expect(within(andre).getByRole('link', { name: /åbn Tour de France 2027 i sin egen app/i })).toBeInTheDocument();
    expect(screen.queryByText('Afsluttede spil')).toBeNull();
  });

  it('viser tom-tilstand når jeg ikke deltager i nogen spil', () => {
    myGameIds = new Set();
    renderPage();
    expect(screen.getByText('Du deltager ikke i nogen spil endnu.')).toBeInTheDocument();
    expect(screen.queryByText(/Du er ikke med i et aktivt spil lige nu/)).toBeNull();
  });

  // Kun afsluttede deltagelser: «Mine spil» er tom, fordi spillene er flyttet
  // ned — ikke fordi jeg aldrig har været med. Teksten peger på, hvor de er.
  it('kun afsluttede deltagelser: tom-teksten peger ned på de afsluttede', () => {
    gamesData = allGames.map((g) => (g.id === 'wm' ? { ...g, status: 'finished' } : g));
    renderPage();
    const mine = screen.getByRole('region', { name: 'Mine spil' });
    expect(within(mine).getByText('Du er ikke med i et aktivt spil lige nu. Dine afsluttede spil står nederst.')).toBeInTheDocument();
    expect(screen.queryByText('Du deltager ikke i nogen spil endnu.')).toBeNull();
  });

  // Et afsluttet EKSTERNT spil er ikke en deltagelse: tom-teksten må ikke
  // påstå, at «dine» afsluttede spil står nederst.
  it('kun afsluttede EKSTERNE spil: den gamle tom-tekst, ikke «dine afsluttede»', () => {
    gamesData = [
      { id: 'vm2026', name: 'VM 2026', order: 1, status: 'finished', joinable: false, externalUrl: 'https://vm.vejleaa.dk' },
    ];
    myGameIds = new Set();
    renderPage();
    expect(screen.getByText('Du deltager ikke i nogen spil endnu.')).toBeInTheDocument();
    expect(screen.queryByText(/Dine afsluttede spil står nederst/)).toBeNull();
  });

  // Ejerens oversigt 2/1 2027 (skærmbilledet), med de ÆGTE spil fra games.mjs:
  // sektionernes rækkefølge og hver sektion nyeste først.
  it('produktionen 2/1 2027: Mine spil, Åbne spil, Afsluttede spil — hver nyeste først', async () => {
    const { GAMES } = await import('../../scripts/games.mjs');
    const status = {
      vm2026: 'finished', tour2026: 'finished', superliga2627: 'open', 'pl2627-efteraar': 'finished',
      hvm2027: 'open', 'hem2026-damer': 'finished', 'pl2627-foraar': 'open',
    };
    gamesData = GAMES.map((g) => ({ ...g, status: status[g.id] }));
    myGameIds = new Set(['superliga2627', 'pl2627-efteraar', 'hvm2027', 'hem2026-damer', 'pl2627-foraar']);
    renderPage();
    const overskrifter = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(overskrifter).toEqual(['Mine spil', 'Åbne spil — deltag', 'Afsluttede spil']);
    const titler = (navn) => within(screen.getByRole('region', { name: navn }))
      .getAllByRole('heading', { level: 3 }).map((h) => h.textContent.replace(/^[^\p{L}]+/u, '').trim()); // uden emoji
    expect(titler('Mine spil')).toEqual([
      'Premier League 2026/27 — forår', 'Håndbold-VM 2027', 'Superligaen 2026/27',
    ]);
    expect(titler('Afsluttede spil')).toEqual([
      'Dame-EM i håndbold 2026', 'Premier League 2026/27 — efterår', 'Tour de France 2026', 'VM 2026',
    ]);
    // De eksterne står som link-ud under de afsluttede.
    const afsluttede = screen.getByRole('region', { name: 'Afsluttede spil' });
    expect(within(afsluttede).getByRole('link', { name: /åbn VM 2026 i sin egen app/i })).toBeInTheDocument();
  });
});
