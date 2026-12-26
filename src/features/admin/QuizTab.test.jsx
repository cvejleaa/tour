import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
const mockGetDocs = vi.fn();
vi.mock('firebase/firestore', () => ({
  collection: (...a) => ({ _c: a }),
  query: (...a) => ({ _q: a }),
  where: (...a) => ({ _w: a }),
  getDocs: (...a) => mockGetDocs(...a),
  documentId: () => '__id__',
}));
vi.mock('../games/useGames', () => ({
  useGames: () => ({ games: [{ id: 'superliga2627', status: 'open' }, { id: 'pl2627-efteraar', status: 'open' }, { id: 'vm2026', status: 'finished' }] }),
}));
const KAMPE = [{ id: 'm1', home: 'FCK', away: 'Brøndby', result: '1', odds: { 1: 2, X: 3, 2: 4 }, round: 1 }];
vi.mock('../games/useGame', () => ({
  useGame: () => ({ game: { id: 'g', type: 'football' }, matches: KAMPE, loading: false }),
}));
const LIGA = { id: 'L1', name: 'Dreamteam', memberUids: ['a', 'b', 'c'] };
const STILLING = [
  { uid: 'a', name: 'Joe', rank: 1, totalPoints: 40 },
  { uid: 'b', name: 'Sonja', rank: 2, totalPoints: 30 },
  { uid: 'c', name: 'Ole', rank: 3, totalPoints: 20 },
];
// Udskiftelig, så en test kan lade navnene lande EFTER pointene.
let mockStilling = STILLING;
vi.mock('../games/useVisibleGameStandings', () => ({
  useVisibleGameStandings: () => ({ standings: mockStilling, leagues: [LIGA], loading: false }),
}));
const mockLegacy = vi.fn();
vi.mock('./legacyResults', () => ({ fetchLegacyResults: (...a) => mockLegacy(...a) }));

import QuizTab from './QuizTab';

const top = (navne) => navne.map((name, i) => ({ rank: i + 1, name, points: 100 - i * 10 }));

const erBrugerOpslag = (args) => JSON.stringify(args).includes('"users"');

beforeEach(() => {
  vi.clearAllMocks();
  mockStilling = STILLING;
  mockGetDocs.mockResolvedValue({
    forEach: (fn) => [
      { id: 'a_m1', data: () => ({ uid: 'a', matchId: 'm1', pick: '1', points: 2 }) },
      { id: 'b_m1', data: () => ({ uid: 'b', matchId: 'm1', pick: 'X', points: 0 }) },
    ].forEach(fn),
  });
  mockLegacy.mockResolvedValue({
    ok: true,
    results: [
      { source: 'vm', name: 'Dreamteam', memberCount: 12, top: top(['Joe', 'Sonja', 'Ole', 'Better', 'No1.']) },
      { source: 'tour', name: 'dreamteam ', memberCount: 9, top: top(['Marianne', 'Oldefar', 'Joe', 'Forza Bif', 'Sonja']) },
      { source: 'vm', name: 'Andre', memberCount: 4, top: top(['X', 'Y']) },
    ],
  });
});

async function lav() {
  render(<QuizTab />);
  fireEvent.click(screen.getByRole('button', { name: 'Lav quizzen' }));
  await waitFor(() => expect(screen.getAllByTestId('quiz-runde')).toHaveLength(2));
}

describe('QuizTab', () => {
  it('laver to runder for ligaen «Dreamteam» — navnet matches uden forskel på store/små bogstaver og mellemrum', async () => {
    await lav();
    const [r1, r2] = screen.getAllByTestId('quiz-runde');
    expect(within(r1).getByText(/Runde 1/)).toBeInTheDocument();
    expect(within(r1).getByText('Hvem vandt ligaen til VM 2026?')).toBeInTheDocument();
    expect(within(r1).getByText('Hvem vandt ligaen i Tour de France?')).toBeInTheDocument();
    expect(within(r2).getByText('Hvem fører ligaen i Superligaen lige nu?')).toBeInTheDocument();
    expect(screen.getByTestId('quiz-kilder').textContent).toMatch(/VM 2026: top 5 af 12/);
    expect(screen.getByTestId('quiz-kilder').textContent).toMatch(/Superligaen: 3 spillere/);
    // Ligamedlemmernes tips hentes pr. spil.
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('svarene er skjult, indtil man beder om dem — ét ad gangen eller alle', async () => {
    await lav();
    expect(screen.queryAllByTestId('quiz-svar')).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Vis svar' })[0]);
    expect(screen.getAllByTestId('quiz-svar')).toHaveLength(1);
    expect(screen.getAllByTestId('quiz-svar')[0].textContent).toBe('Svar: Joe');
    fireEvent.click(screen.getByRole('button', { name: 'Vis alle svar' }));
    expect(screen.getAllByTestId('quiz-svar').length).toBe(screen.getAllByTestId('quiz-spoergsmaal').length);
    fireEvent.click(screen.getByRole('button', { name: 'Skjul alle svar' }));
    expect(screen.getAllByTestId('quiz-svar')).toHaveLength(1);
  });

  it('et nyt tryk på samme liga henter forfra og ender med en quiz igen', async () => {
    await lav();
    fireEvent.click(screen.getByRole('button', { name: 'Lav quizzen' }));
    await waitFor(() => expect(screen.getAllByTestId('quiz-runde')).toHaveLength(2));
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });

  // Hændelsen 28/11: profilerne (navnene) landede efter pointene, og quizzen
  // blev stående med «Ukendt spiller» som fører af Superligaen.
  it('navne, der lander efter pointene, når frem til quizzen', async () => {
    mockStilling = STILLING.map((r) => (r.uid === 'a' ? { ...r, name: 'Ukendt spiller' } : r));
    const { rerender } = render(<QuizTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Lav quizzen' }));
    await waitFor(() => expect(screen.getAllByTestId('quiz-runde')).toHaveLength(2));
    mockStilling = STILLING;
    rerender(<QuizTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Vis alle svar' }));
    await waitFor(() => {
      const q = screen.getByText('Hvem fører ligaen i Superligaen lige nu?').closest('[data-testid="quiz-spoergsmaal"]');
      expect(within(q).getByTestId('quiz-svar').textContent).toBe('Svar: Joe');
    });
    expect(screen.queryByText(/Ukendt spiller/)).toBeNull();
  });

  // NAVN PR. SPIL: quizzen sammenligner personer PÅ TVÆRS af spil, så den
  // skal bruge det FÆLLES navn. Et kaldenavn i Superligaen («Tipkongen») ville
  // ellers gøre Joe til to personer og stå som svar på et spørgsmål om ligaen.
  it('bruger det fælles navn — ikke spil-navnet — fra stillingen', async () => {
    mockStilling = STILLING.map((r) => (r.uid === 'a'
      ? { ...r, name: 'Tipkongen', faellesNavn: 'Joe', harKaldenavn: true } : { ...r, faellesNavn: r.name }));
    await lav();
    fireEvent.click(screen.getByRole('button', { name: 'Vis alle svar' }));
    const q = screen.getByText('Hvem fører ligaen i Superligaen lige nu?').closest('[data-testid="quiz-spoergsmaal"]');
    expect(within(q).getByTestId('quiz-svar').textContent).toBe('Svar: Joe');
    expect(screen.queryByText(/Tipkongen/)).toBeNull();
  });

  // Hændelsen 28/11: Tour-vinderen hed «Nr. 1» i den gamle app, VM-vinderen
  // «No1.» — samme person. Med platform-uid'et fra eksporten står hans navn
  // på platformen begge steder, og «top 5 i begge» tæller ham med.
  it('VM og Tour får platformens navne, når eksporten kender uid\'et', async () => {
    const t = (rank, name, uid) => ({ rank, name, points: 100 - rank, uid });
    mockLegacy.mockResolvedValue({ ok: true, results: [
      { source: 'vm', name: 'Dreamteam', memberCount: 7, top: [t(1, 'No1.', 'P1'), t(2, 'SAN003', 'P2'), t(3, 'Claude', 'P5')] },
      { source: 'tour', name: 'Dreamteam', memberCount: 5, top: [t(1, 'Nr. 1', 'P1'), t(2, 'SAN003', 'P2'), t(3, 'Tommy', null)] },
    ] });
    const BETS = mockGetDocs.getMockImplementation();
    mockGetDocs.mockImplementation((...args) => (erBrugerOpslag(args)
      ? Promise.resolve({ forEach: (fn) => [
        { id: 'P1', data: () => ({ displayName: 'No1.', status: 'approved' }) },
        { id: 'P2', data: () => ({ displayName: 'San', status: 'approved' }) },
      ].forEach(fn) })
      : (BETS ? BETS(...args) : Promise.resolve({ forEach: () => {} }))));
    await lav();
    fireEvent.click(screen.getByRole('button', { name: 'Vis alle svar' }));
    const [r1] = screen.getAllByTestId('quiz-runde');
    const svar = (tekst) => within(within(r1).getByText(tekst).closest('[data-testid="quiz-spoergsmaal"]')).getByTestId('quiz-svar').textContent;
    expect(svar('Hvem vandt ligaen i Tour de France?')).toBe('Svar: No1.');
    expect(svar('Hvor mange sluttede i top 5 i både VM 2026 og Tour de France?')).toBe('Svar: 2 (No1., San)');
    expect(r1.textContent).not.toMatch(/Nr\. 1|SAN003/);
    expect(r1.textContent).toMatch(/Claude/); // uden profil: eksportens navn står
  });

  // Fald-tilbage-vejene i medPlatformNavne (TM-fund): hver af dem må ikke
  // tømme runde 1 eller hænge fanen.
  const legacyMedUid = (n = 2) => ({ ok: true, results: [
    { source: 'vm', name: 'Dreamteam', memberCount: 7, top: Array.from({ length: n }, (_, i) => ({ rank: i + 1, name: `Gammel${i}`, points: 100 - i, uid: `U${i}` })) },
    { source: 'tour', name: 'Dreamteam', memberCount: 5, top: [{ rank: 1, name: 'Gammel0', points: 9, uid: 'U0' }, { rank: 2, name: 'Tommy', points: 8, uid: null }] },
  ] });
  const medBrugere = (svar) => {
    const BETS = mockGetDocs.getMockImplementation();
    mockGetDocs.mockImplementation((...args) => (erBrugerOpslag(args) ? svar(args) : BETS(...args)));
  };
  const brugerKald = () => mockGetDocs.mock.calls.filter(erBrugerOpslag);

  it('VM/Tour kunne ikke hentes → fejlen vises, runde 2 laves stadig, og ingen profiler slås op', async () => {
    mockLegacy.mockResolvedValue({ ok: false, error: 'nægtet' });
    await lav();
    expect(screen.getByTestId('quiz-kilder').textContent).toMatch(/Kunne ikke hente VM\/Tour: nægtet/);
    expect(screen.getByText('Hvem fører ligaen i Superligaen lige nu?')).toBeInTheDocument();
    expect(brugerKald()).toHaveLength(0);
  });

  it('profilopslaget fejler → eksportens navne står, runde 1 er ikke tom', async () => {
    mockLegacy.mockResolvedValue(legacyMedUid());
    medBrugere(() => Promise.reject(new Error('net')));
    await lav();
    const [r1] = screen.getAllByTestId('quiz-runde');
    expect(r1.textContent).toMatch(/Hvem vandt ligaen til VM 2026\?/);
    expect(r1.textContent).toMatch(/Gammel0/);
  });

  it('blankt navn eller en ikke-godkendt profil overskriver ikke eksportens navn', async () => {
    mockLegacy.mockResolvedValue(legacyMedUid());
    medBrugere(() => Promise.resolve({ forEach: (fn) => [
      { id: 'U0', data: () => ({ displayName: '   ', status: 'approved' }) },
      { id: 'U1', data: () => ({ displayName: 'Squatter', status: 'pending' }) },
    ].forEach(fn) }));
    await lav();
    const [r1] = screen.getAllByTestId('quiz-runde');
    expect(r1.textContent).toMatch(/Gammel0/);
    expect(r1.textContent).toMatch(/Gammel1/);
    expect(r1.textContent).not.toMatch(/Squatter/);
  });

  it('mange profiler slås op i bidder af højst 30 (Firestores loft for «in»)', async () => {
    mockLegacy.mockResolvedValue(legacyMedUid(31));
    medBrugere(() => Promise.resolve({ forEach: () => {} }));
    await lav();
    const stoerrelser = brugerKald().map((args) => JSON.stringify(args).match(/"U\d+"/g).length);
    expect(stoerrelser).toEqual([30, 1]);
  });

  it('kan udskrives', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await lav();
    fireEvent.click(screen.getByRole('button', { name: '🖨️ Udskriv' }));
    expect(print).toHaveBeenCalled();
  });

  it('en ukendt liga giver ingen spørgsmål om de levende spil og siger hvorfor', async () => {
    render(<QuizTab />);
    fireEvent.change(screen.getByLabelText('Liga'), { target: { value: 'Ukendt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lav quizzen' }));
    await waitFor(() => expect(screen.getByTestId('quiz-kilder').textContent).toMatch(/Superligaen: du er ikke med i ligaen her/));
    expect(screen.queryByText('Hvem fører ligaen i Superligaen lige nu?')).toBeNull();
  });
});
