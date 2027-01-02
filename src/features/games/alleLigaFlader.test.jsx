// ---------------------------------------------------------------------------
// LIGAEN FOR ALLE — når den ud på skærmen, og siger fladerne det rigtige?
//
// Stillingen: med én privat liga + `alle` er den PRIVATE standardvisningen
// (dens skala og medlemmer), hele feltet er et valg — ikke omvendt (QC +
// Spilfører). «Alle mine ligaer» findes ikke ved siden af «Alle i spillet»;
// «samlet» er de egne ligaer. Tom-tilstanden peger på knappen.
//
// Ligaer-fanen: ligaen for alle har mærke, forklaring, ingen kode-række,
// ingen liga-spørgsmål, en væg uden skrivefelt og sin egen Forlad-dialog. Den,
// der ikke er med, får knappen øverst — med evnen, ikke uden.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render, screen, fireEvent, cleanup, waitFor,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('../../firebase', () => ({ db: {}, functions: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));
vi.mock('../../components/Avatar', () => ({ default: () => <span data-testid="avatar" /> }));
vi.mock('./football/SpillerDetalje', () => ({ default: () => <div /> }));

const mockVisible = vi.fn();
vi.mock('./useVisibleGameStandings', () => ({ useVisibleGameStandings: () => mockVisible() }));
const mockLeagues = vi.fn();
vi.mock('./useGameLeagues', () => ({ useGameLeagues: () => mockLeagues() }));
const mockStandings = vi.fn();
vi.mock('./useGameStandings', () => ({ useGameStandings: () => mockStandings() }));
vi.mock('./useLeagueMessages', () => ({ useLeagueMessages: () => ({ messages: [], loading: false }) }));
vi.mock('./useLeagueQuestions', () => ({ useLeagueQuestions: () => ({ questions: [], answersByQid: {} }) }));
vi.mock('./LeagueQuestions', () => ({ default: () => <div data-testid="liga-spoergsmaal" /> }));

const mockMeldInd = vi.fn();
const mockLeave = vi.fn();
vi.mock('./gameLeagueActions', async (orig) => ({
  ...(await orig()),
  meldMigIndIAlleLiga: (...a) => mockMeldInd(...a),
  leaveLeague: (...a) => mockLeave(...a),
}));

import GameStandings from './GameStandings';
import GameLeagues from './GameLeagues';

// Felt: Anna og Bo er i min private liga; Fremmed er kun i ligaen for alle.
const RÆKKER = [
  { uid: 'A', name: 'Anna', totalPoints: 30, rank: 1, previousRank: 1, perRound: { 1: 20, 2: 5, 3: 5 }, bonusPoints: 0 },
  { uid: 'F', name: 'Fremmed', totalPoints: 28, rank: 2, previousRank: 2, perRound: { 1: 10, 2: 9, 3: 9 }, bonusPoints: 0 },
  { uid: 'B', name: 'Bo', totalPoints: 24, rank: 3, previousRank: 3, perRound: { 1: 2, 2: 11, 3: 11 }, bonusPoints: 0 },
  { uid: 'me', name: 'Mig', totalPoints: 10, rank: 4, previousRank: 4, perRound: { 1: 4, 2: 3, 3: 3 }, bonusPoints: 0 },
];
const PRIVAT = { id: 'kon', name: 'Kontoret', ownerUid: 'A', code: 'KON123', memberUids: ['A', 'B', 'me'], startRound: 2 };
const FAMILIEN = { id: 'fam', name: 'Familien', ownerUid: 'A', code: 'FAM123', memberUids: ['A', 'me'] };
const ALLE = { id: 'alle', name: 'Alle i spillet', ownerUid: null, code: null, memberUids: ['A', 'B', 'F', 'me'] };
const SPIL = { id: 'sl', type: 'football', status: 'live' };

function stilling({ leagues, game = SPIL, standings = RÆKKER }) {
  mockVisible.mockReturnValue({ standings, leagues, leagueCount: leagues.length, loading: false, error: null });
  return render(
    <MemoryRouter initialEntries={['/spil/sl']}>
      <Routes><Route path="/spil/:gameId" element={<GameStandings gameId="sl" game={game} />} /></Routes>
    </MemoryRouter>,
  );
}
const valg = () => [...screen.getByLabelText('Vis stilling for').querySelectorAll('option')].map((o) => o.textContent);
const navneIStillingen = (c) => [...c.querySelectorAll('.podium__spot, tbody tr')].map((e) => e.textContent).join(' ');

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockStandings.mockReturnValue({ standings: RÆKKER, leagues: [], loading: false, error: null });
});

describe('Stillingen med ligaen for alle', () => {
  // BÆRENDE (Spilfører-blokerende): fixturet {én privat liga med startRound +
  // alle}. Uden ligaFelt ville enesteLiga være null (to ligaer), standarden
  // blive HELE FELTET på spillets skala — og Fremmed stå i min stilling.
  it('én privat liga (med startrunde) + `alle`: den PRIVATE er standarden — dens skala, dens medlemmer, ingen fremmede', () => {
    const { container } = stilling({ leagues: [PRIVAT, ALLE] });
    expect(screen.getByLabelText('Vis stilling for').value).toBe('kon');
    expect(screen.getByText(/Viser de 3 spillere i Kontoret\./)).toBeInTheDocument();
    expect(screen.getByText(/Tæller fra runde 2\./)).toBeInTheDocument();
    expect(navneIStillingen(container)).not.toMatch(/Fremmed/);
    // Ligaens skala: fra runde 2 fører Bo (22) foran Anna (10) — spillets orden vendt.
    expect(container.querySelector('.podium__spot')).not.toBeNull();
  });

  it('vælgeren: ingen «Alle mine ligaer» ved siden af «Alle i spillet» — og hele feltet er ét valg væk', () => {
    const { container } = stilling({ leagues: [PRIVAT, ALLE] });
    expect(valg()).toEqual(['Kontoret', 'Alle i spillet']);
    expect(valg()).not.toContain('Alle mine ligaer');
    fireEvent.change(screen.getByLabelText('Vis stilling for'), { target: { value: 'alle' } });
    expect(screen.getByText(/Viser de 4 spillere i Alle i spillet\./)).toBeInTheDocument();
    expect(navneIStillingen(container)).toMatch(/Fremmed/);
  });

  it('to private ligaer + `alle`: «Mine egne ligaer samlet» er standarden — vennekredsen, ikke hele feltet', () => {
    const { container } = stilling({ leagues: [FAMILIEN, { ...PRIVAT, startRound: undefined }, ALLE] });
    expect(valg()).toEqual(['Mine egne ligaer samlet', 'Familien', 'Kontoret', 'Alle i spillet']);
    expect(screen.getByText(/Viser de 3 spillere i dine egne ligaer\./)).toBeInTheDocument();
    expect(navneIStillingen(container)).not.toMatch(/Fremmed/);
  });

  it('KUN `alle`: den er stillingen — ingen vælger, hele feltet', () => {
    const { container } = stilling({ leagues: [ALLE] });
    expect(screen.queryByLabelText('Vis stilling for')).toBeNull();
    expect(screen.getByText(/Viser de 4 spillere i Alle i spillet\./)).toBeInTheDocument();
    expect(navneIStillingen(container)).toMatch(/Fremmed/);
  });

  it('uden ligaen for alle er alt som før: «Alle mine ligaer» står først og er standarden', () => {
    stilling({ leagues: [FAMILIEN, { ...PRIVAT, startRound: undefined }] });
    expect(valg()).toEqual(['Alle mine ligaer', 'Familien', 'Kontoret']);
  });

  it('tom-tilstand MED evnen: teksten ordret og knappen — som melder MIG ind', async () => {
    mockMeldInd.mockResolvedValue({ ok: true });
    stilling({ leagues: [], standings: [RÆKKER[3]] });
    expect(screen.getByText('Du er ikke med i en liga endnu.')).toBeInTheDocument();
    expect(screen.getByTestId('alle-liga-tom').textContent).toContain(
      'Du er ikke med i «Alle i spillet», ligaen med alle i spillet. Meld dig ind med knappen, så ser du hele feltet — og de ser dig.',
    );
    fireEvent.click(screen.getByRole('button', { name: '👥 Meld mig ind i «Alle i spillet»' }));
    await waitFor(() => expect(mockMeldInd).toHaveBeenCalledWith({ uid: 'me', gameId: 'sl' }));
    expect(await screen.findByText('Du er meldt ind — stillingen opdateres om et øjeblik.')).toBeInTheDocument();
  });

  it('knappens fejl vises — knappen forsvinder ikke tavst', async () => {
    mockMeldInd.mockResolvedValue({ ok: false, error: 'Du kunne ikke meldes ind.' });
    stilling({ leagues: [], standings: [RÆKKER[3]] });
    fireEvent.click(screen.getByRole('button', { name: '👥 Meld mig ind i «Alle i spillet»' }));
    expect(await screen.findByText('Du kunne ikke meldes ind.')).toBeInTheDocument();
  });

  it('tom-tilstand i et AFSLUTTET spil: ingen knap, intet løfte (samme gate som triggeren)', () => {
    stilling({ leagues: [], standings: [RÆKKER[3]], game: { ...SPIL, status: 'finished' } });
    expect(screen.getByText('Du er ikke med i en liga endnu.')).toBeInTheDocument();
    expect(screen.queryByTestId('alle-liga-tom')).toBeNull();
    expect(screen.queryByRole('button', { name: /Meld mig ind/ })).toBeNull();
  });
});

function ligaer({ leagues, game = SPIL, url = '/spil/sl?fane=ligaer' }) {
  mockLeagues.mockReturnValue({ leagues, loading: false, error: null });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/spil/:gameId" element={<GameLeagues gameId="sl" game={game} />} /></Routes>
    </MemoryRouter>,
  );
}

describe('Ligaer-fanen med ligaen for alle', () => {
  it('kortet for `alle`: mærke, forklaringen ordret, ingen kode-række, ingen liga-spørgsmål, væg uden skrivefelt', () => {
    ligaer({ leagues: [ALLE], url: '/spil/sl?fane=ligaer&liga=alle' });
    expect(screen.getByTestId('alle-liga-maerke').textContent).toBe('hele feltet');
    expect(screen.getByTestId('alle-liga-kort').textContent).toBe(
      'Alle i spillet er med automatisk. Du ser alle deltageres point og — når en kamp er gået i gang — deres tips, og de ser dine. Forlader du ligaen, ser kun dem, du deler en anden liga med, dine point og tips; du er stadig med i spillet og i dine andre ligaer, og du kan melde dig ind igen her på Ligaer-fanen. Væggen er Runde-Bottens — her skriver kun botten.',
    );
    expect(screen.queryByText(/Invitationskode/)).toBeNull();
    expect(screen.queryByTestId('liga-spoergsmaal')).toBeNull();
    expect(screen.queryByPlaceholderText(/Skriv til ligaen/)).toBeNull();
    expect(screen.getByTestId('vaeg-kun-botten').textContent).toBe(
      'Her skriver kun Runde-Botten. Vil du skrive til nogen, så gør det i en af dine egne ligaer.',
    );
    // Ingen ejer-knapper — kun Forlad.
    expect(screen.queryByRole('button', { name: 'Omdøb' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Slet liga' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Forlad' })).toBeInTheDocument();
  });

  it('en PRIVAT liga er uændret: kode, spørgsmål og skrivefelt — også én, der HEDDER «Alle i spillet» (gate på id\'et)', () => {
    ligaer({ leagues: [{ ...PRIVAT, name: 'Alle i spillet' }], url: '/spil/sl?fane=ligaer&liga=kon' });
    expect(screen.getByText(/Invitationskode/)).toBeInTheDocument();
    expect(screen.getByText('KON123')).toBeInTheDocument();
    expect(screen.getByTestId('liga-spoergsmaal')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Skriv til ligaen/)).toBeInTheDocument();
    expect(screen.queryByTestId('alle-liga-maerke')).toBeNull();
    expect(screen.queryByTestId('alle-liga-kort')).toBeNull();
  });

  it('Forlad på `alle` viser ligaens egen dialog — og lover ALDRIG, at ingen kan se dine tips', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockLeave.mockResolvedValue({ ok: true });
    ligaer({ leagues: [ALLE], url: '/spil/sl?fane=ligaer&liga=alle' });
    fireEvent.click(screen.getByRole('button', { name: 'Forlad' }));
    const t = confirm.mock.calls[0][0];
    expect(t).toBe('Forlad «Alle i spillet»?\n\nSå ser kun dem, du deler en anden liga med, dine point og tips. Det, de andre allerede har set, kan ikke gøres uset. Du er stadig med i spillet og i dine andre ligaer, og du kan melde dig ind igen på Ligaer-fanen.');
    expect(t).not.toMatch(/ingen kan se/i);
    await waitFor(() => expect(mockLeave).toHaveBeenCalledWith({ uid: 'me', gameId: 'sl', leagueId: 'alle' }));
    confirm.mockRestore();
  });

  it('ikke med i `alle` (MED evnen): kortet med knappen står øverst — også når man har private ligaer', () => {
    ligaer({ leagues: [PRIVAT] });
    expect(screen.getByTestId('alle-liga-tom').textContent).toContain('Du er ikke med i «Alle i spillet»');
    expect(screen.getByRole('button', { name: '👥 Meld mig ind i «Alle i spillet»' })).toBeInTheDocument();
  });

  it('med i `alle`: ingen knap — og uden evnen (afsluttet spil, intet spil): heller ingen', () => {
    const { unmount } = ligaer({ leagues: [PRIVAT, ALLE] });
    expect(screen.queryByTestId('alle-liga-tom')).toBeNull();
    unmount();
    for (const game of [{ ...SPIL, status: 'finished' }, null]) {
      const r = ligaer({ leagues: [PRIVAT], game });
      expect(screen.queryByTestId('alle-liga-tom')).toBeNull();
      r.unmount();
    }
  });
});
