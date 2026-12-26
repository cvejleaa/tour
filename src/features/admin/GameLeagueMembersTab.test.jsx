import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import GameLeagueMembersTab from './GameLeagueMembersTab';

const mockGames = vi.fn();
vi.mock('../games/useGames', () => ({ useGames: () => mockGames() }));

const mockHent = vi.fn();
const mockSaet = vi.fn();
const mockNulstil = vi.fn();
vi.mock('./adminActions', () => ({
  callHentLigaMedlemmer: (...a) => mockHent(...a),
  callSaetLigaMedlem: (...a) => mockSaet(...a),
  callNulstilSpilNavn: (...a) => mockNulstil(...a),
}));

const SPIL = [{ id: 'sl', name: 'Superligaen' }, { id: 'pl', name: 'Premier League' }];
const DATA = {
  ligaer: [{
    id: 'L1',
    navn: 'Vennerne',
    ownerUid: 'ejer',
    medlemmer: [{ uid: 'ejer', navn: 'Anne' }, { uid: 'med', navn: 'Bo' }],
  }],
  deltagere: [
    { uid: 'ejer', navn: 'Anne' }, { uid: 'med', navn: 'Bo' }, { uid: 'fri', navn: 'Carl' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGames.mockReturnValue({ games: SPIL, loading: false });
  mockHent.mockResolvedValue({ ok: true, data: DATA });
  mockSaet.mockResolvedValue({ ok: true, data: { aendret: true, medlem: true } });
  mockNulstil.mockResolvedValue({ ok: true, data: { ok: true, kaldenavn: null } });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

// NAVN PR. SPIL: serveren sender begge navne, dublet-markøren og
// harKaldenavn. Fanen er admins nødbremse for et krænkende navn.
describe('GameLeagueMembersTab — navne pr. spil', () => {
  // Kurt tog spil-navnet, EFTER den anden var med i spillet — admin skal kunne se det.
  const D_MED = Date.UTC(2026, 7, 1, 12);
  const K_MED = Date.UTC(2026, 7, 10, 12);
  const K_NAVN = Date.UTC(2026, 8, 3, 12);
  const MED_NAVNE = {
    ligaer: [{
      id: 'L1',
      navn: 'Vennerne',
      ownerUid: 'ejer',
      medlemmer: [
        { uid: 'ejer', navn: 'Anne', harKaldenavn: false, dublet: false },
        { uid: 'k', navn: 'Tipkongen (Kurt)', harKaldenavn: true, dublet: true, skelt: true, joinedAt: K_MED, kaldenavnSatAt: K_NAVN },
        { uid: 'd', navn: 'Tipkongen (fælles navn)', harKaldenavn: false, dublet: true, skelt: true, joinedAt: D_MED, kaldenavnSatAt: null },
      ],
    }],
    deltagere: [
      { uid: 'ejer', navn: 'Anne', harKaldenavn: false, dublet: false },
      { uid: 'k', navn: 'Tipkongen (Kurt)', harKaldenavn: true, dublet: true, skelt: true, joinedAt: K_MED, kaldenavnSatAt: K_NAVN },
      { uid: 'd', navn: 'Tipkongen (fælles navn)', harKaldenavn: false, dublet: true, skelt: true, joinedAt: D_MED, kaldenavnSatAt: null },
    ],
  };
  const dk = (ms) => new Date(ms).toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });

  it('viser begge navne og markerer dubletten — og advarer øverst', async () => {
    mockHent.mockResolvedValue({ ok: true, data: MED_NAVNE });
    render(<GameLeagueMembersTab />);
    expect(await screen.findByText('Tipkongen (Kurt)')).toBeInTheDocument();
    expect(screen.getAllByText('dublet')).toHaveLength(2);
    expect(screen.getAllByText('Tipkongen (fælles navn)').length).toBeGreaterThan(0);
    const advarsel = screen.getByTestId('navne-dubletter').textContent;
    expect(advarsel).toContain('To spillere vises med samme navn i dette spil.');
    // VENDT (C4): rådet nævner BEGGE veje — ikke kun knappen ud for den ene spiller.
    expect(advarsel).toContain('To veje: nulstil spil-navnet (knappen «Nulstil spil-navn» ud for spilleren med spil-navn), eller bed spilleren uden spil-navn skifte sit fælles navn under Profil.');
    expect(advarsel).toContain('Begge står med en parentes i stillingen');
    expect(advarsel).not.toContain('overvej at nulstille');
    expect(advarsel).not.toContain('intet spil-navn at nulstille');
    // Hvem kom først: begge rækkers tilmelding, og hvornår spil-navnet blev valgt.
    const tid = screen.getByTestId('dublet-tidslinje').textContent;
    expect(tid).toContain(`Tipkongen (Kurt): med i spillet siden ${dk(K_MED)}, spil-navn valgt ${dk(K_NAVN)}`);
    expect(tid).toContain(`Tipkongen (fælles navn): med i spillet siden ${dk(D_MED)}, intet spil-navn`);
    expect(tid).not.toContain('ukendt');
    // Kun dublet-rækkerne står i tidslinjen.
    expect(tid).not.toContain('Anne');
  });

  it('et ukendt tidspunkt står som «ukendt» — ikke som «Invalid Date» eller 1970', async () => {
    const uden = JSON.parse(JSON.stringify(MED_NAVNE));
    for (const r of uden.deltagere) { delete r.joinedAt; r.kaldenavnSatAt = null; }
    mockHent.mockResolvedValue({ ok: true, data: uden });
    render(<GameLeagueMembersTab />);
    const tid = (await screen.findByTestId('dublet-tidslinje')).textContent;
    expect(tid).toContain('Tipkongen (Kurt): med i spillet siden ukendt, spil-navn valgt ukendt');
    expect(tid).not.toMatch(/Invalid|1970/);
  });

  it('to med samme FÆLLES navn (intet kaldenavn): advarslen peger IKKE på en knap, der ikke findes (QC)', async () => {
    mockHent.mockResolvedValue({
      ok: true,
      data: {
        ligaer: [{
          id: 'L1', navn: 'Vennerne', ownerUid: 'm1',
          medlemmer: [
            { uid: 'm1', navn: 'Martin', harKaldenavn: false, dublet: true },
            { uid: 'm2', navn: 'Martin', harKaldenavn: false, dublet: true },
          ],
        }],
        deltagere: [
          { uid: 'm1', navn: 'Martin', harKaldenavn: false, dublet: true },
          { uid: 'm2', navn: 'Martin', harKaldenavn: false, dublet: true },
        ],
      },
    });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    const advarsel = screen.getByTestId('navne-dubletter').textContent;
    expect(advarsel).toContain('To spillere har samme fælles navn i dette spil');
    expect(advarsel).toContain('Der er intet spil-navn at nulstille');
    expect(advarsel).toContain('«Navn og hold»');
    expect(advarsel).not.toContain('To veje');
    expect(screen.queryByTestId('dublet-tidslinje')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nulstil spil-navn' })).not.toBeInTheDocument();
  });

  it('grænsetilfældet — spil-navn lig ens EGET fælles navn, ingen parentes: rådet om parenteser vises IKKE (QC)', async () => {
    // «ANNA» hos Anna og en anden «Anna» uden spil-navn: begge er F-rækker,
    // ingen står med parentes. harKaldenavn er true for den ene, men det er
    // ikke det, rådet handler om.
    const r = [
      { uid: 'a1', navn: 'ANNA', harKaldenavn: true, dublet: true, skelt: false, joinedAt: D_MED, kaldenavnSatAt: K_NAVN },
      { uid: 'a2', navn: 'Anna', harKaldenavn: false, dublet: true, skelt: false, joinedAt: K_MED, kaldenavnSatAt: null },
    ];
    mockHent.mockResolvedValue({ ok: true, data: { ligaer: [{ id: 'L1', navn: 'Vennerne', ownerUid: 'a1', medlemmer: r }], deltagere: r } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    const advarsel = screen.getByTestId('navne-dubletter').textContent;
    expect(advarsel).not.toContain('Begge står med en parentes');
    expect(advarsel).not.toContain('To veje');
    expect(advarsel).toContain('kan ikke skelnes i stillingen');
    expect(screen.queryByTestId('dublet-tidslinje')).not.toBeInTheDocument();
  });

  it('et skelt par OG et rent par i samme spil: begge råd vises, og tidslinjen viser kun det skelte par', async () => {
    const r = [
      ...MED_NAVNE.deltagere,
      { uid: 'm1', navn: 'Martin', harKaldenavn: false, dublet: true, skelt: false, joinedAt: D_MED, kaldenavnSatAt: null },
      { uid: 'm2', navn: 'Martin', harKaldenavn: false, dublet: true, skelt: false, joinedAt: K_MED, kaldenavnSatAt: null },
    ];
    mockHent.mockResolvedValue({ ok: true, data: { ligaer: [{ id: 'L1', navn: 'Vennerne', ownerUid: 'ejer', medlemmer: r }], deltagere: r } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    const advarsel = screen.getByTestId('navne-dubletter').textContent;
    expect(advarsel).toContain('Begge står med en parentes i stillingen');
    expect(advarsel).toContain('To spillere har samme fælles navn i dette spil og kan ikke skelnes i stillingen.');
    const tid = screen.getByTestId('dublet-tidslinje').textContent;
    expect(tid).toContain('Tipkongen (Kurt)');
    expect(tid).not.toContain('Martin');
  });

  it('«Nulstil spil-navn» står KUN ud for en spiller med kaldenavn', async () => {
    mockHent.mockResolvedValue({ ok: true, data: MED_NAVNE });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Tipkongen (Kurt)');
    expect(screen.getAllByRole('button', { name: 'Nulstil spil-navn' })).toHaveLength(1);
  });

  it('nulstiller efter en dialog, der siger konsekvensen — og henter listen igen', async () => {
    mockHent.mockResolvedValue({ ok: true, data: MED_NAVNE });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Tipkongen (Kurt)');
    fireEvent.click(screen.getByRole('button', { name: 'Nulstil spil-navn' }));
    const tekst = window.confirm.mock.calls[0][0];
    expect(tekst).toContain('Nulstil spil-navnet for Tipkongen (Kurt) i Superligaen?');
    expect(tekst).toContain('vises igen med sit fælles navn overalt i spillet');
    // Botten melder det IKKE — knappen er til krænkende navne (QC, blokerende).
    expect(tekst).toContain('Runde-Botten melder det IKKE');
    expect(tekst).not.toContain('melder skiftet');
    expect(tekst).toContain('Gamle opslag på ligavæggen beholder det gamle navn');
    await waitFor(() => expect(mockNulstil).toHaveBeenCalledWith({ gameId: 'sl', maalUid: 'k' }));
    expect(await screen.findByText('Spil-navnet for Tipkongen (Kurt) er nulstillet.')).toBeInTheDocument();
    expect(mockHent).toHaveBeenCalledTimes(2);
  });

  it('en AFVIST nulstilling viser serverens fejl — og ingen succesbesked (TM-fund)', async () => {
    mockHent.mockResolvedValue({ ok: true, data: MED_NAVNE });
    mockNulstil.mockResolvedValue({ ok: false, error: 'Kun en administrator kan nulstille en andens spil-navn.' });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Tipkongen (Kurt)');
    fireEvent.click(screen.getByRole('button', { name: 'Nulstil spil-navn' }));
    expect(await screen.findByText('Kun en administrator kan nulstille en andens spil-navn.')).toBeInTheDocument();
    expect(screen.queryByText(/er nulstillet/)).not.toBeInTheDocument();
    expect(mockHent).toHaveBeenCalledTimes(1);
  });

  it('fortryder man dialogen, sker der intet', async () => {
    mockHent.mockResolvedValue({ ok: true, data: MED_NAVNE });
    window.confirm.mockReturnValue(false);
    render(<GameLeagueMembersTab />);
    await screen.findByText('Tipkongen (Kurt)');
    fireEvent.click(screen.getByRole('button', { name: 'Nulstil spil-navn' }));
    expect(mockNulstil).not.toHaveBeenCalled();
  });

  it('uden dubletter: ingen advarsel og ingen markør', async () => {
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    expect(screen.queryByTestId('navne-dubletter')).not.toBeInTheDocument();
    expect(screen.queryByText('dublet')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nulstil spil-navn' })).not.toBeInTheDocument();
  });
});

describe('GameLeagueMembersTab', () => {
  it('henter for det valgte spil og viser medlemmerne', async () => {
    render(<GameLeagueMembersTab />);
    await waitFor(() => expect(mockHent).toHaveBeenCalledWith('sl'));
    expect(await screen.findByText('Vennerne')).toBeInTheDocument();
    expect(screen.getByText('Anne')).toBeInTheDocument();
    expect(screen.getByText('2 medlemmer')).toBeInTheDocument();
  });

  it('henter igen, når spillet skiftes', async () => {
    render(<GameLeagueMembersTab />);
    await waitFor(() => expect(mockHent).toHaveBeenCalledWith('sl'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Vælg spil' }), { target: { value: 'pl' } });
    await waitFor(() => expect(mockHent).toHaveBeenCalledWith('pl'));
  });

  it('tilbyder KUN deltagere, der ikke allerede er medlem', async () => {
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    const navne = [...vaelger.querySelectorAll('option')].map((o) => o.textContent);
    expect(navne).toEqual(['Vælg spiller…', 'Carl']);
  });

  it('ADVARER om at hele historikken afsløres BEGGE veje, før nogen meldes ind', async () => {
    // Det er den farlige vej: applyBetLeagueDelta rører ALLE spillerens tips,
    // ikke kun fremtidige. Knapteksten skal love præcis det, den gør.
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    fireEvent.click(screen.getByRole('button', { name: 'Meld ind' }));
    const tekst = window.confirm.mock.calls[0][0];
    expect(tekst).toContain('ALLE ligaens tidligere tips');
    expect(tekst).toContain('kan se alle hans');
    expect(tekst).toMatch(/ikke kun kommende runder/);
    await waitFor(() => expect(mockSaet).toHaveBeenCalledWith({
      gameId: 'sl', leagueId: 'L1', maalUid: 'fri', medlem: true,
    }));
  });

  it('gør INTET, hvis man fortryder i dialogen', async () => {
    window.confirm.mockReturnValue(false);
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    fireEvent.click(screen.getByRole('button', { name: 'Meld ind' }));
    expect(mockSaet).not.toHaveBeenCalled();
  });

  it('ADVARER om den tomme stilling og de efterladte opslag, før nogen meldes ud', async () => {
    render(<GameLeagueMembersTab />);
    await screen.findByText('Bo');
    fireEvent.click(screen.getByRole('button', { name: 'Meld ud' }));
    const tekst = window.confirm.mock.calls[0][0];
    // HOVEDKONSEKVENSEN først. Uden denne assertion overlevede en mutation,
    // der udvandede linjen til "OK?" — bivirkningerne var dækket, men ikke
    // det, handlingen faktisk gør.
    expect(tekst).toMatch(/mister adgangen til ligaens tips og væg/);
    expect(tekst).toContain('Bo');
    expect(tekst).toContain('Vennerne');
    expect(tekst).toMatch(/TOM stilling/);
    expect(tekst).toMatch(/uden fejlbesked/);
    expect(tekst).toMatch(/opslag på ligavæggen bliver stående/);
    // Og at det KAN fortrydes — ellers tør ingen bruge knappen.
    expect(tekst).toMatch(/ingen point går tabt/);
  });

  it('viser INGEN meld-ud-knap for ligaens ejer', async () => {
    // En ejerløs liga er en tilstand, ingen flade kan rette. Serveren afviser
    // det også, men knappen må ikke findes.
    render(<GameLeagueMembersTab />);
    await screen.findByText('Anne');
    expect(screen.getAllByRole('button', { name: 'Meld ud' })).toHaveLength(1);
    expect(screen.getByText('ejer')).toBeInTheDocument();
  });

  it('siger til, når alle deltagere allerede er medlem', async () => {
    mockHent.mockResolvedValue({
      ok: true,
      data: { ...DATA, deltagere: [{ uid: 'ejer', navn: 'Anne' }, { uid: 'med', navn: 'Bo' }] },
    });
    render(<GameLeagueMembersTab />);
    expect(await screen.findByText(/alle spillets deltagere er allerede medlem/i)).toBeInTheDocument();
  });

  it('siger til, når spillet slet ingen deltagere har', async () => {
    mockHent.mockResolvedValue({ ok: true, data: { ...DATA, deltagere: [] } });
    render(<GameLeagueMembersTab />);
    expect(await screen.findByText(/ingen deltagere i spillet endnu/i)).toBeInTheDocument();
  });

  it('henviser til, HVOR en liga oprettes, når spillet ingen har', async () => {
    mockHent.mockResolvedValue({ ok: true, data: { ligaer: [], deltagere: [] } });
    render(<GameLeagueMembersTab />);
    expect(await screen.findByText(/ingen ligaer i dette spil endnu/i)).toBeInTheDocument();
    expect(screen.getByText(/Ligaer/)).toBeInTheDocument();
  });

  it('viser serverens fejl frem for en tom liste', async () => {
    // "Regler er ikke filtre": en afvist læsning må aldrig se ud som nul ligaer.
    mockHent.mockResolvedValue({ ok: false, error: 'Kun en administrator kan ændre liga-medlemmer.' });
    render(<GameLeagueMembersTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Kun en administrator/);
    expect(screen.queryByText(/ingen ligaer i dette spil/i)).not.toBeInTheDocument();
  });

  it('HENTER LISTEN IGEN efter en ændring — den viser, hvem der ser hvis tips', async () => {
    // Kommentaren i koden lover en frisk liste. Uden denne test kunne
    // genhentningen fjernes med grøn suite, og admin ville stå med et
    // forældet billede af, hvem der har adgang til hvad.
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    expect(mockHent).toHaveBeenCalledTimes(1);
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    fireEvent.click(screen.getByRole('button', { name: 'Meld ind' }));
    await waitFor(() => expect(mockHent).toHaveBeenCalledTimes(2));
  });

  it('NULSTILLER vælgeren efter en vellykket tilføjelse', async () => {
    // Ellers står den med et navn, der nu er medlem — og næste klik ville
    // gentage en handling, admin tror er en ny.
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    expect(vaelger.value).toBe('fri');
    fireEvent.click(screen.getByRole('button', { name: 'Meld ind' }));
    // Elementet slås op på ny: en fastholdt reference kan pege på en node,
    // React har skiftet ud under genrenderingen.
    await waitFor(() => {
      const nu = screen.getByRole('combobox', { name: /Vælg spiller til Vennerne/i });
      expect(nu.value).toBe('');
    });
  });

  it('SPÆRRER knappen, mens kaldet er undervejs — dobbeltklik må ikke gå igennem', async () => {
    let slip;
    mockSaet.mockReturnValue(new Promise((r) => { slip = r; }));
    render(<GameLeagueMembersTab />);
    await screen.findByText('Bo');
    const knap = screen.getByRole('button', { name: 'Meld ud' });
    fireEvent.click(knap);
    await waitFor(() => expect(knap).toBeDisabled());
    fireEvent.click(knap);
    expect(mockSaet).toHaveBeenCalledTimes(1);
    slip({ ok: true, data: { aendret: true, medlem: false } });
    await waitFor(() => expect(mockHent).toHaveBeenCalledTimes(2));
  });

  it('SPÆRRER meld-ind-knappen — både uden valg og mens kaldet er undervejs', async () => {
    let slip;
    mockSaet.mockReturnValue(new Promise((r) => { slip = r; }));
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    const knap = screen.getByRole('button', { name: 'Meld ind' });
    // Uden et valg må knappen ikke kunne trykkes — ellers ville et klik sende
    // en tom uid til serveren.
    expect(knap).toBeDisabled();
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    expect(knap).not.toBeDisabled();
    fireEvent.click(knap);
    await waitFor(() => expect(knap).toBeDisabled());
    fireEvent.click(knap);
    expect(mockSaet).toHaveBeenCalledTimes(1);
    slip({ ok: true, data: { aendret: true, medlem: true } });
    await waitFor(() => expect(mockHent).toHaveBeenCalledTimes(2));
  });

  it('siger det, når intet blev ændret — frem for at melde succes', async () => {
    mockSaet.mockResolvedValue({ ok: true, data: { aendret: false, medlem: true } });
    render(<GameLeagueMembersTab />);
    const vaelger = await screen.findByRole('combobox', { name: /Vælg spiller til Vennerne/i });
    fireEvent.change(vaelger, { target: { value: 'fri' } });
    fireEvent.click(screen.getByRole('button', { name: 'Meld ind' }));
    expect(await screen.findByText(/var allerede medlem — intet ændret/i)).toBeInTheDocument();
  });
});
