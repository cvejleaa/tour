// ---------------------------------------------------------------------------
// NAVN OG AVATAR PR. SPIL på «🙂 Navn og hold» (GameProfile).
//
// Husets regel: en test, der kun tjekker at noget blev VIST, beviser ikke hvad
// der stod. Fejlteksterne assertes ordret — og det, der IKKE må stå («Gemt ✓»
// ved siden af en fejl).
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_ref, cb) => { cb({ exists: () => false, data: () => null }); return () => {}; },
}));
const mockSetHold = vi.fn();
const mockSaetNavn = vi.fn();
vi.mock('./gameActions', () => ({
  setPlayerFavoriteTeam: (...a) => mockSetHold(...a),
  saetSpilNavn: (...a) => mockSaetNavn(...a),
}));

const auth = { user: { uid: 'A' }, profile: { displayName: 'Anders J.', avatarEmoji: '🦊' } };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));

const { default: GameProfile } = await import('./GameProfile');
const { NEUTRAL_AVATAR_SET } = await import('../../data/avatarSet');

const SPIL = { id: 'superliga2627', name: 'Superligaen', type: 'football', teams: [{ name: 'Brøndby IF', short: 'BIF', color: '#E5B905' }] };

beforeEach(() => {
  vi.clearAllMocks();
  mockSetHold.mockResolvedValue({ ok: true });
  mockSaetNavn.mockResolvedValue({ ok: true, kaldenavn: 'Tipkongen' });
});

const felt = () => screen.getByLabelText('Dit navn i Superligaen');
const gem = () => fireEvent.click(screen.getByRole('button', { name: 'Gem' }));

describe('navn i spillet', () => {
  it('feltet viser det gemte kaldenavn, og teksten siger, hvad der vises uden', () => {
    render(<GameProfile game={SPIL} me={{ kaldenavn: 'Tipkongen' }} />);
    expect(felt()).toHaveValue('Tipkongen');
    const t = screen.getByTestId('kaldenavn-tekst').textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Du kan vælge et andet navn og en anden emoji i hvert spil.');
    // Løftet er det, serveren HOLDER: ingen andre kan VÆLGE navnet. En ny
    // tilmelding kan stadig give en dublet — så lover teksten ikke mere (QC).
    expect(t).toContain('Ingen andre i Superligaen kan vælge det som spil-navn.');
    // VENDT (symmetrisk skel): samme ordlyd som guiden (FootballHelp).
    expect(t).toContain('Har to spillere samme navn, får spil-navnet det fælles navn i parentes, og den anden står som «Navn (fælles navn)».');
    expect(t).not.toContain('vises dit fælles navn i parentes');
    // Den gamle ordlyd lovede parentes ved et navn, serveren AFVISER (navn-optaget).
    expect(t).not.toContain('i forvejen');
    expect(t).not.toContain('kan hedde det samme');
    expect(t).toContain('Uden et navn her ser de andre i Superligaen dit fælles navn «Anders J.».');
    expect(t).toContain('dit fælles navn under dit spil-navn i stillingen');
    expect(t).toContain('Runde-Botten fortæller det i ligaens næste opsamling, når du skifter.');
    expect(t).not.toContain('fortæller ligaen, når du skifter');
    // Det vist navn på kortet er spillets — ikke det fælles.
    expect(screen.getByTestId('vist-navn')).toHaveTextContent('Tipkongen');
  });

  it('et nyt navn går gennem serveren (normaliseret) — og «Gemt ✓» vises', async () => {
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.change(felt(), { target: { value: '  Tip   Kongen ' } });
    gem();
    await waitFor(() => expect(screen.getByText('Gemt ✓')).toBeInTheDocument());
    expect(mockSaetNavn).toHaveBeenCalledWith('superliga2627', 'Tip Kongen');
    expect(mockSetHold).toHaveBeenCalledWith('A', 'superliga2627', '', null);
  });

  it('OPTAGET: serverens fulde tekst står ved feltet — og IKKE «Gemt ✓»', async () => {
    const tekst = 'En anden spiller i Superligaen bruger eller har brugt navnet — vælg et andet.';
    mockSaetNavn.mockResolvedValue({ ok: false, error: tekst });
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.change(felt(), { target: { value: 'Bo' } });
    gem();
    await waitFor(() => expect(screen.getByTestId('navn-fejl')).toHaveTextContent(tekst));
    expect(screen.getByTestId('navn-fejl').textContent).toBe(tekst);
    expect(screen.queryByText('Gemt ✓')).not.toBeInTheDocument();
    expect(felt()).toHaveAttribute('aria-invalid', 'true');
  });

  it('et ugyldigt navn afvises FØR serveren — med samme tekst som serveren ville give', async () => {
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.change(felt(), { target: { value: 'Runde Bot' } });
    gem();
    await waitFor(() => expect(screen.getByTestId('navn-fejl')).toHaveTextContent('Navnet er reserveret.'));
    expect(mockSaetNavn).not.toHaveBeenCalled();
    expect(screen.queryByText('Gemt ✓')).not.toBeInTheDocument();
  });

  it('uændret navn: intet serverkald — kun holdet/avataren gemmes', async () => {
    render(<GameProfile game={SPIL} me={{ kaldenavn: 'Tipkongen' }} />);
    gem();
    await waitFor(() => expect(screen.getByText('Gemt ✓')).toBeInTheDocument());
    expect(mockSaetNavn).not.toHaveBeenCalled();
  });

  it('uden Runde-Botten (aiRecaps: false) lover teksten ingen opsamling', () => {
    render(<GameProfile game={{ ...SPIL, aiRecaps: false }} me={{}} />);
    const t = screen.getByTestId('kaldenavn-tekst').textContent;
    expect(t).not.toContain('Runde-Botten');
    expect(t).toContain('dit fælles navn under dit spil-navn i stillingen');
  });

  it('fejler KUN navnet, siges det, at hold og avatar er gemt — uden «Gemt ✓» (QC)', async () => {
    mockSaetNavn.mockResolvedValue({ ok: false, error: 'En anden spiller i Superligaen bruger eller har brugt navnet — vælg et andet.' });
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.change(felt(), { target: { value: 'Bo' } });
    gem();
    await waitFor(() => expect(screen.getByTestId('delvist-gemt')).toHaveTextContent('Hold og avatar er gemt — navnet er ikke ændret.'));
    expect(screen.queryByText('Gemt ✓')).not.toBeInTheDocument();
    expect(screen.queryByText('Kunne ikke gemme.')).not.toBeInTheDocument();
  });

  it('fejler holdet, vises holdets fejl — ikke «delvist gemt»', async () => {
    mockSetHold.mockResolvedValue({ ok: false, error: 'Ingen adgang.' });
    mockSaetNavn.mockResolvedValue({ ok: false, error: 'Navnet er taget.' });
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.change(felt(), { target: { value: 'Bo' } });
    gem();
    await waitFor(() => expect(screen.getByText('Ingen adgang.')).toBeInTheDocument());
    expect(screen.queryByTestId('delvist-gemt')).not.toBeInTheDocument();
  });

  it('`me` lander EFTER mount: feltet og avataren følger med — og «Gem» rydder dem ikke (TM-fund)', async () => {
    // Spiller-dokumentet kommer fra en snapshot og er ofte tomt ved første
    // render. Uden synkroniseringen stod feltet tomt, og «Gem» (fx for at
    // skifte hold) sendte '' til serveren og null som avatar.
    const { rerender } = render(<GameProfile game={SPIL} me={{}} />);
    expect(felt()).toHaveValue('');
    rerender(<GameProfile game={SPIL} me={{ kaldenavn: 'Tipkongen', spilAvatar: '🐻' }} />);
    expect(felt()).toHaveValue('Tipkongen');
    expect(screen.getByTestId('spil-avatar')).toHaveTextContent('🐻');
    gem();
    await waitFor(() => expect(screen.getByText('Gemt ✓')).toBeInTheDocument());
    expect(mockSaetNavn).not.toHaveBeenCalled();
    expect(mockSetHold).toHaveBeenCalledWith('A', 'superliga2627', '', '🐻');
  });

  it('et tømt felt RYDDER navnet (tom streng til serveren)', async () => {
    render(<GameProfile game={SPIL} me={{ kaldenavn: 'Tipkongen' }} />);
    fireEvent.change(felt(), { target: { value: '   ' } });
    gem();
    await waitFor(() => expect(mockSaetNavn).toHaveBeenCalledWith('superliga2627', ''));
  });
});

describe('avatar i spillet', () => {
  it('den gemte spil-avatar vises på kortet og sendes med ved Gem', async () => {
    render(<GameProfile game={SPIL} me={{ spilAvatar: '🐻' }} />);
    expect(screen.getByTestId('spil-avatar')).toHaveTextContent('🐻');
    gem();
    await waitFor(() => expect(mockSetHold).toHaveBeenCalledWith('A', 'superliga2627', '', '🐻'));
  });

  it('«Brug min profil-avatar» rydder valget (null) — profilens avatar vises igen', async () => {
    render(<GameProfile game={SPIL} me={{ spilAvatar: '🐻' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Brug min profil-avatar' }));
    expect(screen.getByTestId('spil-avatar')).toHaveTextContent('—');
    gem();
    await waitFor(() => expect(mockSetHold).toHaveBeenCalledWith('A', 'superliga2627', '', null));
  });

  it('vælgeren tilbyder det neutrale sæt — samme liste som reglens hvidliste', () => {
    render(<GameProfile game={SPIL} me={{}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vælg avatar i spillet' }));
    const valg = screen.getAllByRole('menuitem').map((b) => b.getAttribute('aria-label').replace('Emoji ', ''));
    expect(valg).toEqual(NEUTRAL_AVATAR_SET);
    expect(valg).not.toContain('🤖');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Emoji 🦈' }));
    expect(screen.getByTestId('spil-avatar')).toHaveTextContent('🦈');
  });
});
