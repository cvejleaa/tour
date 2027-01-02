import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import GameLeagueMembersTab, {
  KOPI_STATUS_TEKST, alleBekraeftelse, alleLukBekraeftelse, alleToerBesked, alleMeldUdTekst,
} from './GameLeagueMembersTab';

const mockGames = vi.fn();
vi.mock('../games/useGames', () => ({ useGames: () => mockGames() }));

const mockHent = vi.fn();
const mockSaet = vi.fn();
const mockNulstil = vi.fn();
const mockKopier = vi.fn();
const mockMeldAlle = vi.fn();
vi.mock('./adminActions', () => ({
  callHentLigaMedlemmer: (...a) => mockHent(...a),
  callSaetLigaMedlem: (...a) => mockSaet(...a),
  callNulstilSpilNavn: (...a) => mockNulstil(...a),
  callKopierLigaer: (...a) => mockKopier(...a),
  callMeldAlleInd: (...a) => mockMeldAlle(...a),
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

// ---------------------------------------------------------------------------
// «🔁 Kopiér ligaerne» (PL-foråret). Render-gaten er EVNEN (harLigaKopi —
// spillets forgænger), samme helper som serveren. Tør først; skriv-knappen
// findes først efter en tør-kørsel med noget at gøre; bekræftelsen siger
// præcist, hvad der sker — og hvad der ikke gør.
// ---------------------------------------------------------------------------
describe('GameLeagueMembersTab — kopiér ligaerne fra forgængeren', () => {
  const EFTERAAR = { id: 'pl2627-efteraar', name: 'Premier League 2026/27 — efterår' };
  const FORAAR = { id: 'pl2627-foraar', name: 'Premier League 2026/27 — forår', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };
  // Serverens svar MED valget (valgBrugt-kontrakten): alle fire er valgt —
  // D (slettet af ejeren) har intet at vælge, men står som valgt (markør).
  const post = (o) => ({ valgt: true, medIForaaret: 0, kopiFindes: false, kopiMedlemmer: 0, ejerensLigaer: [], ...o });
  const TOER = {
    dryRun: true,
    kilde: { id: 'pl2627-efteraar', navn: 'Premier League 2026/27 — efterår' },
    ligaer: [
      post({ kildeId: 'A', navn: 'Vennerne', ejer: { uid: 'e1', navn: 'Anne' }, status: 'opret', meldesInd: 3, nye: ['Eva', 'Finn', 'Gry'], medIForaaret: 4 }),
      post({ kildeId: 'B', navn: 'Kollegerne', ejer: { uid: 'e2', navn: 'Bo' }, status: 'tilfoej', meldesInd: 2, nye: ['Hans', 'Ida'], medIForaaret: 5, kopiFindes: true, kopiMedlemmer: 3 }),
      post({ kildeId: 'C', navn: 'Naboerne', ejer: { uid: 'e3', navn: 'Carl' }, status: 'venter-paa-ejer', meldesInd: 0, nye: [], medIForaaret: 2 }),
      post({ kildeId: 'D', navn: 'Gamle', ejer: { uid: 'e4', navn: 'Dorte' }, status: 'slettet-af-ejer', meldesInd: 0, nye: [] }),
    ],
    opretter: 1,
    melderInd: 5,
    aabneAlarmer: 0,
    valgBrugt: null,
    venterPaaValg: 0,
    valgAendres: 0,
  };
  /** Det valg, kortet sender for TOER: alle valgbare (ikke D) som vist. */
  const VALG = { A: true, B: true, C: true };
  const kopiKnap = () => screen.queryByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ });

  it('knappen vises KUN for et spil med forgænger — ikke for efteråret, ikke for et spil uden', async () => {
    for (const [spil, forventet] of [[FORAAR, true], [EFTERAAR, false], [{ id: 'sl', name: 'Superligaen' }, false], [{ ...FORAAR, forgaenger: '' }, false]]) {
      mockGames.mockReturnValue({ games: [spil, EFTERAAR], loading: false });
      const { unmount } = render(<GameLeagueMembersTab />);
      await screen.findByText('Vennerne'); // ligaerne er hentet
      expect(!!kopiKnap(), spil.id + JSON.stringify(spil.forgaenger)).toBe(forventet);
      unmount();
    }
  });

  it('tør-kørsel: tabellen med liga, ejer, status og NAVNENE på dem, der meldes ind — og INGEN skriv-knap før', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValue({ ok: true, data: TOER });
    render(<GameLeagueMembersTab />);
    const knap = await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ });
    expect(screen.getByTestId('liga-kopi').textContent).toContain('Ligaerne fra Premier League 2026/27 — efterår');
    expect(screen.queryByRole('button', { name: /^(Gem valget|Opret \d+ og meld)/ })).toBeNull();
    fireEvent.click(knap);
    const tabel = await screen.findByTestId('liga-kopi-tabel');
    expect(mockKopier).toHaveBeenCalledWith({ gameId: 'pl2627-foraar', dryRun: true });
    const raekker = [...tabel.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(raekker).toEqual([
      ['', 'Vennerne', '4', 'Anne', 'Oprettes', 'Eva, Finn, Gry'],
      ['', 'Kollegerne', '5', 'Bo', 'Nye medlemmer', 'Hans, Ida'],
      ['', 'Naboerne', '2', 'Carl', 'Venter på ejeren — ejeren er ikke med i spillet endnu', '—'],
      ['', 'Gamle', '0', 'Dorte', 'Slettet af ejeren — genskabes ikke', '—'],
    ]);
    // Kolonnen siger, HVOR tallet kommer fra (QC: ikke «med i kopien»).
    expect([...tabel.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'Kopiér', 'Liga', 'Fra ligaen, tilmeldt Premier League 2026/27 — forår', 'Ejer', 'Status', 'Meldes ind',
    ]);
    // Fluebenene starter i serverens valg; den slettede kan ikke vælges.
    expect(screen.getByRole('checkbox', { name: 'Kopiér «Vennerne»' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Kopiér «Gamle»' }).disabled).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Kopiér «Naboerne»' }).disabled).toBe(false);
    // «Spærret» findes ikke længere: kopiens id er tilfældigt (Security).
    expect(tabel.textContent).not.toMatch(/Spærret|kopiens id/);
    expect(screen.getByTestId('liga-kopi-besked').textContent)
      .toBe('Tør-kørsel: 1 liga oprettes, og 5 spillere meldes ind. Intet er skrevet endnu.');
    expect(screen.getByRole('button', { name: 'Opret 1 og meld 5 ind' })).toBeInTheDocument();
  });

  it('tør-kørsel uden noget at gøre og uden åbne alarmer: ingen skriv-knap', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValue({ ok: true, data: { ...TOER, ligaer: [{ ...TOER.ligaer[2] }], opretter: 0, melderInd: 0 } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    expect((await screen.findByTestId('liga-kopi-besked')).textContent).toBe('Tør-kørsel: intet at gøre lige nu.');
    expect(screen.queryByRole('button', { name: /^(Gem valget|Opret \d+ og meld)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Luk \d+ alarm/ })).toBeNull();
  });

  // QC: alarmen lukkes kun af en våd kørsel — og skriv-knappen fandtes kun med
  // noget at gøre. Fyldte admin hullet med «Meld ind», stod alarmen for evigt.
  it('intet at gøre, men åbne alarmer: «Luk N alarmer — intet mangler» kører den våde kørsel', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    const intet = { ...TOER, ligaer: [{ ...TOER.ligaer[2] }], opretter: 0, melderInd: 0, aabneAlarmer: 2 };
    mockKopier.mockResolvedValueOnce({ ok: true, data: intet })
      .mockResolvedValueOnce({ ok: true, data: { ...intet, dryRun: false, skrevet: { oprettet: 0, meldtInd: 0, fejl: [] }, lukkedeAlarmer: 2 } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    expect((await screen.findByTestId('liga-kopi-besked')).textContent)
      .toBe('Tør-kørsel: intet mangler i ligaerne, men 2 alarmer om ligaerne står åbne i 🩺 Drift. Luk dem her.');
    expect(screen.queryByRole('button', { name: /^(Gem valget|Opret \d+ og meld)/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Luk 2 alarmer — intet mangler' }));
    await waitFor(() => expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: false, valg: { C: true } }));
    const tekst = window.confirm.mock.calls.at(-1)[0];
    expect(tekst).toBe('Intet mangler i ligaerne lige nu. Luk 2 alarmer om ligaerne i 🩺 Drift?\n\n'
      + 'Kørslen regner planen igen på serveren og skriver kun, hvis der er kommet noget til siden tør-kørslen.');
    expect(tekst).not.toMatch(/oprettes|meldes ind/);
    expect((await screen.findByText('0 ligaer oprettet, 0 spillere meldt ind. 2 alarmer om ligaerne lukket i 🩺 Drift.'))).toBeInTheDocument();
  });

  // TM-fund (blokerende): fejllisten kunne fjernes, og `kind` kunne altid være
  // 'ok', med grøn suite — så admin så grønt, selv om ligaer fejlede.
  it('delvis fejl vises som ALERT med liganavn, besked og «Tryk «vis hvad der sker» igen» — ikke grønt', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValueOnce({ ok: true, data: TOER })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          ...TOER, dryRun: false, lukkedeAlarmer: 0,
          skrevet: { oprettet: 1, meldtInd: 3, fejl: [{ kildeId: 'B', navn: 'Kollegerne', besked: '5 NOT_FOUND' }] },
        },
      });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Opret 1 og meld 5 ind' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('1 liga oprettet, 3 spillere meldt ind. Fejlede: Kollegerne (5 NOT_FOUND). Tryk «vis hvad der sker» igen.');
    expect(alert.className).toContain('badge--red');
    expect(alert.className).not.toContain('badge--green');
    expect(alert.textContent).not.toMatch(/lukket/);
  });

  it('skriv: bekræftelsen siger præcist hvad der sker (og ikke sker); bagefter hentes listen igen', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValueOnce({ ok: true, data: TOER })
      .mockResolvedValueOnce({ ok: true, data: { ...TOER, dryRun: false, skrevet: { oprettet: 1, meldtInd: 5, fejl: [] } } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    const skriv = await screen.findByRole('button', { name: 'Opret 1 og meld 5 ind' });
    const hentFoer = mockHent.mock.calls.length;
    fireEvent.click(skriv);
    await waitFor(() => expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: false, valg: VALG }));
    const tekst = window.confirm.mock.calls.at(-1)[0];
    expect(tekst).toBe(
      'Kopiér ligaerne fra Premier League 2026/27 — efterår til Premier League 2026/27 — forår?\n\n'
      + 'Dit valg gemmes: 3 ligaer kopieres, 0 ligaer kopieres ikke (de kan vælges til senere). '
      + 'En liga uden flueben kopieres ikke, og ingen meldes ind i den af sig selv — heller ikke når ejeren eller medlemmerne melder sig til.\n\n'
      + '1 liga oprettes med samme navn, samme ejer og samme invitationskode som i Premier League 2026/27 — efterår, '
      + 'og 5 spillere meldes ind i ligaerne. '
      + 'Kun spillere, der selv har meldt sig til Premier League 2026/27 — forår, og som stod i ligaen i Premier League 2026/27 — efterår, kommer med.\n\n'
      + 'De nye medlemmer kan se ALLE ligaens tips i spillet — og ligaen kan se deres.\n\n'
      + 'Ingen meldes ind i selve spillet, og der sendes ingen mails. '
      + 'En liga, hvis ejer ikke er med endnu, venter. En liga, ejeren har slettet, genskabes ikke. '
      + 'Den, der har forladt en kopieret liga eller er fjernet fra den, meldes ikke ind igen.',
    );
    // Det, der IKKE må stå: en ny kode, alle spillets deltagere, mails.
    expect(tekst).not.toMatch(/ny (invitations)?kode/i);
    expect(tekst).not.toMatch(/alle (spillets )?deltagere/i);
    expect(tekst).not.toMatch(/sendes en mail|får en mail/i);
    // QC: en liga uden valg VENTER — den er ikke «aldrig» (ejerens eget svar).
    expect(tekst).not.toMatch(/aldrig kopieres/i);
    // Ingen fravalgt kopi her: afsnittet om, at kopier ikke slettes, står ikke.
    expect(tekst).not.toMatch(/slettes IKKE/);
    expect((await screen.findByText('1 liga oprettet, 5 spillere meldt ind.'))).toBeInTheDocument();
    await waitFor(() => expect(mockHent.mock.calls.length).toBeGreaterThan(hentFoer));
    // Planen er brugt: skriv-knappen er væk.
    expect(screen.queryByRole('button', { name: /^(Gem valget|Opret \d+ og meld)/ })).toBeNull();
  });

  it('fortryder admin, skrives intet', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValue({ ok: true, data: TOER });
    window.confirm.mockReturnValue(false);
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Opret 1 og meld 5 ind' }));
    expect(mockKopier).toHaveBeenCalledTimes(1);
    expect(mockKopier).not.toHaveBeenCalledWith(expect.objectContaining({ dryRun: false }));
  });

  it('svarer serveren ikke med dryRun:false på skriv, siges det — ikke «oprettet»', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    mockKopier.mockResolvedValue({ ok: true, data: TOER }); // også «skriv» svarer tørt
    render(<GameLeagueMembersTab />);
    fireEvent.click(await screen.findByRole('button', { name: /Kopiér ligaerne — vis hvad der sker/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Opret 1 og meld 5 ind' }));
    expect((await screen.findByText('Serveren tørkørte og skrev INTET. Prøv igen.'))).toBeInTheDocument();
    expect(screen.queryByText(/ligaer? oprettet/)).toBeNull();
  });

  it('kortet peger på 🩺 Drift, hvor en fejlet automatisk indmelding står', async () => {
    mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false });
    render(<GameLeagueMembersTab />);
    const kort = await screen.findByTestId('liga-kopi');
    expect(kort.textContent).toContain('står der en alarm om ligaerne i 🩺 Drift, så tryk her');
    expect(kort.textContent).toContain('samme navn, ejer og invitationskode');
    // Valget står i brødteksten — og hvad et manglende flueben betyder.
    // QC (kan) på be88708: fluebenene findes først efter tryk — teksten siger rækkefølgen.
    expect(kort.textContent).toContain('Du vælger, hvilke ligaer fra Premier League 2026/27 — efterår der følger med: tryk på knappen, sæt flueben ved dem, der skal med, og gem.');
    expect(kort.textContent).not.toContain('følger med: sæt flueben');
    expect(kort.textContent).toContain('En liga uden flueben kopieres ikke, og ingen meldes ind i den af sig selv; en kopi, der allerede findes, slettes ikke.');
    // Det ubetingede «følger med: hver liga kopieres» står ikke længere.
    expect(kort.textContent).not.toMatch(/følger med: hver liga kopieres/);
  });
});

// ---------------------------------------------------------------------------
// VALGET — fluebenene (ejeren 28/12: «Til kopiering vil jeg kunne vælge hvilke
// ligaer der skal kopieres»). Skriv-knappen findes KUN, når tabellen er regnet
// på præcis de flueben, der står (QC). Kontraktvagten: uden valgBrugt i svaret
// vises hverken flueben eller skriv-knap.
// ---------------------------------------------------------------------------
describe('GameLeagueMembersTab — valget af ligaer', () => {
  // Paritet mod serveren (CLAUDE.md: et spejl uden vagt er den næste løgn):
  // hver status, planen kan give, har fladens ord — og ingen ekstra.
  it('KOPI_STATUS_TEKST har præcis serverens KOPI_STATUS (gameLeagues.js)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const kilde = readFileSync(resolve(process.cwd(), 'functions-platform/gameLeagues.js'), 'utf8');
    const linje = kilde.match(/const KOPI_STATUS = \[([^\]]+)\];/);
    expect(linje).not.toBeNull();
    const server = [...linje[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(server).toHaveLength(7);
    expect(Object.keys(KOPI_STATUS_TEKST).sort()).toEqual([...server].sort());
  });

  const EFTERAAR = { id: 'pl2627-efteraar', name: 'Premier League 2026/27 — efterår' };
  const FORAAR = { id: 'pl2627-foraar', name: 'Premier League 2026/27 — forår', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };
  const post = (o) => ({ valgt: null, medIForaaret: 0, kopiFindes: false, kopiMedlemmer: 0, ejerensLigaer: [], meldesInd: 0, nye: [], ...o });
  const kilde = { id: 'pl2627-efteraar', navn: 'Premier League 2026/27 — efterår' };
  // Første tryk, intet valgt endnu: alt venter.
  const VENTER = {
    dryRun: true, kilde, opretter: 0, melderInd: 0, aabneAlarmer: 0, valgBrugt: null, venterPaaValg: 2, valgAendres: 0,
    ligaer: [
      post({ kildeId: 'A', navn: 'Vennerne', ejer: { uid: 'e1', navn: 'Anne' }, status: 'ikke-valgt', medIForaaret: 4, ejerensLigaer: ['Vennerne 2'] }),
      post({ kildeId: 'B', navn: 'Kollegerne', ejer: { uid: 'e2', navn: 'Bo' }, status: 'ikke-valgt', medIForaaret: 0 }),
    ],
  };
  // Tør med valget {A: true, B: false}.
  const MED_VALG = {
    ...VENTER, valgBrugt: { A: true, B: false }, venterPaaValg: 0, valgAendres: 2, opretter: 1, melderInd: 3,
    ligaer: [
      post({ ...VENTER.ligaer[0], status: 'opret', valgt: true, meldesInd: 3, nye: ['Eva', 'Finn', 'Gry'] }),
      post({ ...VENTER.ligaer[1], status: 'fravalgt', valgt: false }),
    ],
  };
  const toerKnap = () => screen.getByRole('button', { name: '🔁 Kopiér ligaerne — vis hvad der sker' });
  const skrivKnap = () => screen.queryByRole('button', { name: /^(Gem valget|Opret \d+ og meld)/ });
  beforeEach(() => { mockGames.mockReturnValue({ games: [FORAAR, EFTERAAR], loading: false }); });

  it('intet valgt: «venter på dit valg», ingen skriv-knap; flueben → «vis igen» sender PRÆCIS fluebenene; gem sender det viste valg', async () => {
    mockKopier.mockResolvedValueOnce({ ok: true, data: VENTER })
      .mockResolvedValueOnce({ ok: true, data: MED_VALG })
      .mockResolvedValueOnce({ ok: true, data: { ...MED_VALG, dryRun: false, valgGemt: 2, skrevet: { oprettet: 1, meldtInd: 3, fejl: [] } } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    expect((await screen.findByTestId('liga-kopi-besked')).textContent).toBe(
      'Tør-kørsel: 2 ligaer venter på dit valg. Sæt flueben ved dem, der skal med til Premier League 2026/27 — forår, og tryk «vis hvad der sker» igen. Intet er skrevet endnu.',
    );
    expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: true }); // første tryk: det gemte valg
    const tabel = screen.getByTestId('liga-kopi-tabel');
    expect(tabel.textContent).toContain('Ikke valgt — venter på dit valg; kopieres ikke, før du sætter flueben');
    // QC: ejeren har selv oprettet en liga — dubletten vises før valget.
    expect(screen.getByTestId('liga-kopi-dublet').textContent)
      .toBe(' Ejeren har allerede oprettet «Vennerne 2» i Premier League 2026/27 — forår — vælges denne også, kan gruppen få to ligaer.');
    // QC (kan): ejerens nye liga kan være til en anden gruppe — «får» er for skråsikkert.
    expect(screen.getByTestId('liga-kopi-dublet').textContent).not.toContain('får gruppen to');
    expect(screen.getByRole('checkbox', { name: 'Kopiér «Vennerne»' }).checked).toBe(false);
    expect(skrivKnap()).toBeNull();
    expect(screen.queryByTestId('liga-kopi-aendret')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Kopiér «Vennerne»' }));
    expect(screen.getByTestId('liga-kopi-aendret').textContent).toBe('Valget er ændret — tryk «vis hvad der sker» igen for at se, hvad det gør.');
    expect(skrivKnap()).toBeNull();
    fireEvent.click(toerKnap());
    await waitFor(() => expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: true, valg: { A: true, B: false } }));
    expect((await screen.findByTestId('liga-kopi-besked')).textContent)
      .toBe('Tør-kørsel: 1 liga oprettes, og 3 spillere meldes ind. Dit valg ændres for 2 ligaer. Intet er skrevet endnu.');
    expect(screen.getByTestId('liga-kopi-tabel').textContent).toContain('Fravalgt — kopieres ikke');
    const skriv = screen.getByRole('button', { name: 'Gem valget, opret 1 og meld 3 ind' });
    expect(screen.queryByTestId('liga-kopi-aendret')).toBeNull();

    fireEvent.click(skriv);
    await waitFor(() => expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: false, valg: { A: true, B: false } }));
    const tekst = window.confirm.mock.calls.at(-1)[0];
    expect(tekst.split('\n\n').slice(0, 2)).toEqual([
      'Kopiér ligaerne fra Premier League 2026/27 — efterår til Premier League 2026/27 — forår?',
      'Dit valg gemmes: 1 liga kopieres, 1 liga kopieres ikke (de kan vælges til senere). '
        + 'En liga uden flueben kopieres ikke, og ingen meldes ind i den af sig selv — heller ikke når ejeren eller medlemmerne melder sig til.',
    ]);
    expect(tekst).not.toMatch(/aldrig kopieres|slettes IKKE/i);
    expect((await screen.findByText('Valget er gemt for 2 ligaer. 1 liga oprettet, 3 spillere meldt ind.'))).toBeInTheDocument();
  });

  it('ændres et flueben efter tør-kørslen, forsvinder skriv-knappen — og kommer igen, når det sættes tilbage', async () => {
    mockKopier.mockResolvedValue({ ok: true, data: MED_VALG });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    // Første tryk viser det gemte valg (her samme som MED_VALG) — alt er afgjort.
    expect(await screen.findByRole('button', { name: 'Gem valget, opret 1 og meld 3 ind' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kopiér «Kollegerne»' }));
    expect(skrivKnap()).toBeNull();
    expect(screen.getByTestId('liga-kopi-aendret')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kopiér «Kollegerne»' }));
    expect(screen.getByRole('button', { name: 'Gem valget, opret 1 og meld 3 ind' })).toBeInTheDocument();
    expect(screen.queryByTestId('liga-kopi-aendret')).toBeNull();
  });

  it('FRAVALG af en kopi, der findes: rækken og bekræftelsen siger, at kopien IKKE slettes, og hvem der kan', async () => {
    const fra = {
      ...MED_VALG, opretter: 0, melderInd: 0, valgAendres: 1, valgBrugt: { A: false, B: false },
      ligaer: [post({ ...MED_VALG.ligaer[0], status: 'fravalgt', valgt: false, meldesInd: 0, nye: [], kopiFindes: true, kopiMedlemmer: 5, ejerensLigaer: [] }), MED_VALG.ligaer[1]],
    };
    mockKopier.mockResolvedValueOnce({ ok: true, data: fra })
      .mockResolvedValueOnce({ ok: true, data: { ...fra, dryRun: false, valgGemt: 1, skrevet: { oprettet: 0, meldtInd: 0, fejl: [] } } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    const raekke = (await screen.findByRole('checkbox', { name: 'Kopiér «Vennerne»' })).closest('tr');
    expect(raekke.textContent).toContain('Fravalgt — kopien findes (5 medlemmer) og slettes ikke; ingen flere meldes ind af sig selv. Vil du have den væk, skal ligaens ejer slette den.');
    expect(screen.getByTestId('liga-kopi-besked').textContent)
      .toBe('Tør-kørsel: ingen ligaer oprettes, og ingen meldes ind. Dit valg ændres for 1 liga. Intet er skrevet endnu.');
    fireEvent.click(screen.getByRole('button', { name: 'Gem valget' }));
    await waitFor(() => expect(mockKopier).toHaveBeenLastCalledWith({ gameId: 'pl2627-foraar', dryRun: false, valg: { A: false, B: false } }));
    const tekst = window.confirm.mock.calls.at(-1)[0];
    expect(tekst).toContain('Dit valg gemmes: 0 ligaer kopieres, 2 ligaer kopieres ikke (de kan vælges til senere). ');
    expect(tekst).toContain('Fravalgte ligaer, der allerede er kopieret, slettes IKKE: «Vennerne» (5 medlemmer). '
      + 'Kopien lever videre med sine medlemmer og sin kode, men ingen flere meldes ind af sig selv. '
      + 'Vil du have en kopi væk, skal ligaens ejer slette den.\n\n');
    // Kollegerne er fravalgt UDEN kopi: den nævnes ikke som en kopi.
    expect(tekst).not.toContain('«Kollegerne»');
    expect(await screen.findByText('Valget er gemt for 1 liga. 0 ligaer oprettet, 0 spillere meldt ind.')).toBeInTheDocument();
  });

  it('KONTRAKTVAGTEN: et svar uden valgBrugt (server, der ikke kender valget) giver hverken flueben eller skriv-knap', async () => {
    const gammel = { ...MED_VALG };
    delete gammel.valgBrugt;
    mockKopier.mockResolvedValue({ ok: true, data: gammel });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    expect((await screen.findByRole('alert')).textContent)
      .toBe('Serveren kender ikke valget af ligaer endnu (functions er ikke udrullet). Intet kan skrives herfra.');
    expect(screen.getByTestId('liga-kopi-tabel')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(skrivKnap()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Luk \d+ alarm/ })).toBeNull();
  });

  // TM (bør) på be88708: entalsgrenen var udækket — «1 ligaer venter» gav grøn suite.
  it('én liga venter: «1 liga venter på dit valg» (ental)', async () => {
    mockKopier.mockResolvedValue({ ok: true, data: { ...VENTER, venterPaaValg: 1, ligaer: [VENTER.ligaer[0]] } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    const besked = (await screen.findByTestId('liga-kopi-besked')).textContent;
    expect(besked).toBe('Tør-kørsel: 1 liga venter på dit valg. Sæt flueben ved dem, der skal med til Premier League 2026/27 — forår, og tryk «vis hvad der sker» igen. Intet er skrevet endnu.');
    expect(besked).not.toMatch(/1 ligaer/);
  });

  // TM (blokerende) på be88708: «Luk N alarmer» laver SAMME våde kald som
  // skrive-knappen og sender fluebenene som valg. Vagten (somVist) skal også
  // sidde på den — ellers gemmes et valg, admin aldrig har set konsekvensen
  // af, under en bekræftelse, der siger «Intet mangler».
  const INTET_MED_ALARM = {
    ...VENTER, valgBrugt: { A: true }, venterPaaValg: 0, valgAendres: 0, aabneAlarmer: 1,
    ligaer: [post({ ...VENTER.ligaer[0], status: 'uaendret', valgt: true, kopiFindes: true, kopiMedlemmer: 4, ejerensLigaer: [] })],
  };
  const lukKnap = () => screen.queryByRole('button', { name: /^Luk \d+ alarm/ });

  it('forældet plan med åbne alarmer: et ændret flueben skjuler OGSÅ «Luk 1 alarm» — og intet vådt kald', async () => {
    mockKopier.mockResolvedValue({ ok: true, data: INTET_MED_ALARM });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    // Kontrol: med tabellen regnet på fluebenene står knappen.
    expect(await screen.findByRole('button', { name: 'Luk 1 alarm — intet mangler' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kopiér «Vennerne»' }));
    expect(lukKnap()).toBeNull();
    expect(skrivKnap()).toBeNull();
    expect(screen.getByTestId('liga-kopi-aendret')).toBeInTheDocument();
    expect(mockKopier).not.toHaveBeenCalledWith(expect.objectContaining({ dryRun: false }));
    // Sættes fluebenet tilbage, er tabellen igen regnet på det, der står.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kopiér «Vennerne»' }));
    expect(screen.getByRole('button', { name: 'Luk 1 alarm — intet mangler' })).toBeInTheDocument();
  });

  it('server uden valgBrugt: heller ingen «Luk»-knap — selv med åbne alarmer', async () => {
    const gammel = { ...INTET_MED_ALARM };
    delete gammel.valgBrugt;
    mockKopier.mockResolvedValue({ ok: true, data: gammel });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    expect((await screen.findByRole('alert')).textContent)
      .toBe('Serveren kender ikke valget af ligaer endnu (functions er ikke udrullet). Intet kan skrives herfra.');
    expect(lukKnap()).toBeNull();
    expect(skrivKnap()).toBeNull();
    expect(mockKopier).not.toHaveBeenCalledWith(expect.objectContaining({ dryRun: false }));
  });

  // TM (bør) på 37c3296: «Luk N alarmer — intet mangler» må ikke stå ved siden
  // af skrive-knappen, når der netop MANGLER noget (leddet !harNogetAtGoere).
  it('noget at gøre OG åbne alarmer: kun skrive-knappen — ingen «Luk»-knap', async () => {
    mockKopier.mockResolvedValue({ ok: true, data: {
      ...INTET_MED_ALARM, opretter: 1, melderInd: 2,
      ligaer: [post({ ...VENTER.ligaer[0], status: 'opret', valgt: true, meldesInd: 2, nye: ['Eva', 'Finn'], ejerensLigaer: [] })],
    } });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    expect(await screen.findByRole('button', { name: 'Opret 1 og meld 2 ind' })).toBeInTheDocument();
    expect(lukKnap()).toBeNull();
  });

  // QC (bør) på be88708: seks kolonner er bredere end en telefon (390 px →
  // 512 px), og «Meldes ind» — kontroltrinnet — havnede uden for kortet.
  it('tabellen ruller vandret i kortet; kolonneoverskriften bruger spillets korte navn', async () => {
    mockGames.mockReturnValue({ games: [{ ...FORAAR, shortName: 'PL forår' }, EFTERAAR], loading: false });
    mockKopier.mockResolvedValue({ ok: true, data: MED_VALG });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    const tabel = await screen.findByTestId('liga-kopi-tabel');
    const rulle = screen.getByTestId('liga-kopi-rulle');
    expect(tabel.parentElement).toBe(rulle);
    expect(rulle.style.overflowX).toBe('auto');
    expect(screen.getByTestId('liga-kopi').contains(rulle)).toBe(true);
    expect([...tabel.querySelectorAll('thead th')].map((th) => th.textContent)[2]).toBe('Fra ligaen, tilmeldt PL forår');
  });

  it('serverens valgt og udkastet skal være ens: svarer serveren med et andet valg end det sendte, gemmes intet', async () => {
    // Serveren ignorerede valget (B står stadig som ikke valgt).
    const ignoreret = { ...MED_VALG, ligaer: [MED_VALG.ligaer[0], post({ ...VENTER.ligaer[1] })] };
    mockKopier.mockResolvedValueOnce({ ok: true, data: VENTER }).mockResolvedValueOnce({ ok: true, data: ignoreret });
    render(<GameLeagueMembersTab />);
    await screen.findByText('Vennerne');
    fireEvent.click(toerKnap());
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Kopiér «Vennerne»' }));
    fireEvent.click(toerKnap());
    await waitFor(() => expect(mockKopier).toHaveBeenCalledTimes(2));
    await screen.findByTestId('liga-kopi-tabel');
    expect(skrivKnap()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// LIGAEN FOR ALLE — «👥 Meld alle ind». Vises for ETHVERT spil (evnen gælder
// alle), tør først, NAVNENE, kontraktvagt, skriv-knap kun efter tør-kørsel,
// luk-knap ved 0 nye med åbne alarmer (QC), og en bekræftelse der siger hvem
// ser hvad — og at der IKKE sendes mails.
// ---------------------------------------------------------------------------
describe('GameLeagueMembersTab — ligaen for alle', () => {
  const TOER_ALLE = {
    dryRun: true, spil: { id: 'sl', navn: 'Superligaen', status: 'live' }, lukket: false,
    ligaFindes: false, konflikt: false, status: 'opret', medlemmer: 3, aktive: 5, melderInd: 3,
    nye: ['Anne', 'Bo', 'Carl'], sprunget: { forlodLigaen: ['Dorte'], afviste: 1 }, spejlMangler: 0, aabneAlarmer: 0,
  };
  const kort = () => screen.getByTestId('alle-liga-kort');
  const toerKnap = () => screen.findByRole('button', { name: '👥 Meld alle ind — vis hvad der sker' });

  it('vises for ethvert spil — også uden forgænger — og skriv-knappen findes IKKE før tør-kørslen', async () => {
    render(<GameLeagueMembersTab />);
    await toerKnap();
    expect(kort().textContent).toContain('Hvert spil har en liga for alle. Nye deltagere meldes ind af sig selv, når de tilmelder sig.');
    expect(kort().textContent).toContain('Den, der selv har forladt ligaen, meldes ikke ind igen.');
    expect(screen.queryByTestId('liga-kopi')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Meld \d+ spiller/ })).toBeNull();
    expect(mockMeldAlle).not.toHaveBeenCalled();
  });

  it('tør-kørsel: navnene, de sprungne, beskeden ordret — og så skriv-knappen', async () => {
    mockMeldAlle.mockResolvedValue({ ok: true, data: TOER_ALLE });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    expect(mockMeldAlle).toHaveBeenCalledWith({ gameId: 'sl', dryRun: true });
    const tabel = await screen.findByTestId('alle-liga-tabel');
    expect([...tabel.querySelectorAll('dt')].map((x) => x.textContent)).toEqual([
      'Meldes ind (3)', 'Springes over — har selv forladt ligaen (1)', 'Springes over — afvist bruger',
    ]);
    expect([...tabel.querySelectorAll('dd')].map((x) => x.textContent)).toEqual(['Anne, Bo, Carl', 'Dorte', '1 spiller']);
    expect(screen.getByTestId('alle-liga-besked').textContent).toBe('Tør-kørsel: 3 spillere meldes ind, og ligaen oprettes. Intet er skrevet endnu.');
    expect(screen.getByRole('button', { name: 'Meld 3 spillere ind' })).toBeInTheDocument();
  });

  it('kontraktvagt: et svar uden dryRun:true vises IKKE som en plan, og giver ingen skriv-knap', async () => {
    mockMeldAlle.mockResolvedValue({ ok: true, data: { ...TOER_ALLE, dryRun: false } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    expect((await screen.findByTestId('alle-liga-besked')).textContent).toBe('Serveren svarede ikke med en tør-kørsel. Intet vises — prøv igen.');
    expect(screen.queryByTestId('alle-liga-tabel')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Meld \d+ spiller/ })).toBeNull();
  });

  it('våd kørsel: bekræftelsen ordret, dryRun:false, resultatet — og listen hentes igen', async () => {
    mockMeldAlle
      .mockResolvedValueOnce({ ok: true, data: TOER_ALLE })
      .mockResolvedValueOnce({ ok: true, data: { ...TOER_ALLE, dryRun: false, skrevet: { oprettet: true, meldtInd: 3, sprunget: 0, fejl: [] }, lukkedeAlarmer: 1 } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    fireEvent.click(await screen.findByRole('button', { name: 'Meld 3 spillere ind' }));
    expect(window.confirm).toHaveBeenLastCalledWith(alleBekraeftelse({ spilNavn: 'Superligaen', melderInd: 3, opretter: true }));
    await waitFor(() => expect(mockMeldAlle).toHaveBeenLastCalledWith({ gameId: 'sl', dryRun: false }));
    expect((await screen.findByText(/meldt ind, og ligaen er oprettet/)).textContent)
      .toBe('3 spillere meldt ind, og ligaen er oprettet. 1 alarm om ligaen lukket i 🩺 Drift.');
    await waitFor(() => expect(mockHent).toHaveBeenCalledTimes(2));
  });

  it('bekræftelsen siger, hvem der ser hvad, rådet om mail FØRST — og at INGEN mails sendes', () => {
    const t = alleBekraeftelse({ spilNavn: 'Superligaen', melderInd: 1, opretter: false });
    expect(t.startsWith('Meld 1 spiller ind i «Alle i spillet» i Superligaen?\n\n')).toBe(true);
    expect(t).toContain('Det gælder hele spillets historik, ikke kun kommende runder.');
    expect(t).toContain('Har du ikke allerede skrevet til spillets deltagere om ligaen, så gør det først under 📣 Send mail.');
    expect(t).toContain('Den, der har forladt ligaen, meldes ikke ind igen.');
    expect(t).toContain('Ingen meldes ind i selve spillet, og der sendes ingen mails.');
    expect(t).not.toContain('Ligaen oprettes nu');
    expect(alleBekraeftelse({ spilNavn: 'X', melderInd: 2, opretter: true })).toContain('Ligaen oprettes nu — den findes ikke i spillet endnu.');
  });

  it('0 nye, men åbne alarmer: luk-knappen kører den våde kørsel (QC)', async () => {
    const intet = { ...TOER_ALLE, ligaFindes: true, status: 'uaendret', melderInd: 0, nye: [], sprunget: { forlodLigaen: [], afviste: 0 }, aabneAlarmer: 2 };
    mockMeldAlle.mockResolvedValueOnce({ ok: true, data: intet })
      .mockResolvedValueOnce({ ok: true, data: { ...intet, dryRun: false, skrevet: { oprettet: false, meldtInd: 0, sprunget: 0, fejl: [] }, lukkedeAlarmer: 2 } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    expect((await screen.findByTestId('alle-liga-besked')).textContent).toBe('Tør-kørsel: ingen mangler, men 2 alarmer om ligaen står åbne i 🩺 Drift. Luk dem her.');
    expect(screen.queryByTestId('alle-liga-tabel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Luk 2 alarmer — ingen mangler' }));
    expect(window.confirm).toHaveBeenLastCalledWith(alleLukBekraeftelse({ aabneAlarmer: 2 }));
    await waitFor(() => expect(mockMeldAlle).toHaveBeenLastCalledWith({ gameId: 'sl', dryRun: false }));
  });

  it('0 nye og ingen alarmer: ingen skriv-knap', async () => {
    mockMeldAlle.mockResolvedValue({ ok: true, data: { ...TOER_ALLE, ligaFindes: true, melderInd: 0, nye: [], sprunget: { forlodLigaen: [], afviste: 0 } } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    expect((await screen.findByTestId('alle-liga-besked')).textContent).toBe('Tør-kørsel: ingen mangler — alle aktive spillere er med, eller har selv forladt ligaen.');
    expect(screen.queryByRole('button', { name: /^(Meld \d+|Luk \d+)/ })).toBeNull();
  });

  it('konflikt og afsluttet spil: ingen skriv-knap, beskeden siger hvorfor — også med åbne alarmer', async () => {
    for (const [data, besked] of [
      [{ ...TOER_ALLE, konflikt: true, status: 'konflikt', nye: [], melderInd: 0, aabneAlarmer: 3 }, /Et andet dokument står under ligaens id/],
      [{ ...TOER_ALLE, lukket: true, aabneAlarmer: 3 }, /^Superligaen er afsluttet — ligaen for alle bagfyldes ikke\.$/],
    ]) {
      mockMeldAlle.mockResolvedValue({ ok: true, data });
      const { unmount } = render(<GameLeagueMembersTab />);
      fireEvent.click(await toerKnap());
      expect((await screen.findByTestId('alle-liga-besked')).textContent).toMatch(besked);
      expect(screen.queryByRole('button', { name: /^(Meld \d+|Luk \d+)/ })).toBeNull();
      expect(screen.queryByTestId('alle-liga-tabel')).toBeNull();
      unmount();
    }
  });

  it('Annuller i bekræftelsen sender intet vådt kald — for både «Meld N spillere ind» og «Luk N alarmer» (TM K38)', async () => {
    const intet = { ...TOER_ALLE, ligaFindes: true, status: 'uaendret', melderInd: 0, nye: [], sprunget: { forlodLigaen: [], afviste: 0 }, aabneAlarmer: 2 };
    for (const [data, knapNavn] of [[TOER_ALLE, 'Meld 3 spillere ind'], [intet, 'Luk 2 alarmer — ingen mangler']]) {
      mockMeldAlle.mockReset();
      mockMeldAlle.mockResolvedValue({ ok: true, data });
      window.confirm.mockReturnValue(false);
      const { unmount } = render(<GameLeagueMembersTab />);
      fireEvent.click(await toerKnap());
      fireEvent.click(await screen.findByRole('button', { name: knapNavn }));
      expect(window.confirm).toHaveBeenCalled();
      // Giv et evt. kald tid til at ske, før fraværet asserteres.
      await new Promise((r) => { setTimeout(r, 0); });
      expect(mockMeldAlle).toHaveBeenCalledTimes(1);
      expect(mockMeldAlle).not.toHaveBeenCalledWith({ gameId: 'sl', dryRun: false });
      // Planen og knappen står der stadig — intet er skrevet.
      expect(screen.getByRole('button', { name: knapNavn })).toBeInTheDocument();
      unmount();
    }
  });

  it('kontraktvagt ved VÅD kørsel: et svar med dryRun:true siger «skrev INTET» — ikke «meldt ind» (TM K37)', async () => {
    mockMeldAlle
      .mockResolvedValueOnce({ ok: true, data: TOER_ALLE })
      .mockResolvedValueOnce({ ok: true, data: { ...TOER_ALLE, dryRun: true, skrevet: { oprettet: true, meldtInd: 3, sprunget: 0, fejl: [] } } });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    fireEvent.click(await screen.findByRole('button', { name: 'Meld 3 spillere ind' }));
    await waitFor(() => expect(screen.getByTestId('alle-liga-besked').textContent).toBe('Serveren tørkørte og skrev INTET. Prøv igen.'));
    expect(screen.queryByText(/meldt ind/)).toBeNull();
    expect(screen.getByTestId('alle-liga-besked').getAttribute('role')).toBe('alert');
    expect(mockHent).toHaveBeenCalledTimes(1);
  });

  it('skift af spil fjerner planen og skriv-knappen — ingen skrivning i spil B på spil A\'s tør-kørsel (TM K43)', async () => {
    mockMeldAlle.mockResolvedValue({ ok: true, data: TOER_ALLE });
    render(<GameLeagueMembersTab />);
    fireEvent.click(await toerKnap());
    expect(await screen.findByRole('button', { name: 'Meld 3 spillere ind' })).toBeInTheDocument();
    expect(screen.getByTestId('alle-liga-tabel')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Vælg spil' }), { target: { value: 'pl' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Meld 3 spillere ind' })).toBeNull());
    expect(screen.queryByTestId('alle-liga-tabel')).toBeNull();
    expect(screen.queryByTestId('alle-liga-besked')).toBeNull();
  });

  it('spejlMangler: beskeden peger på genopbygningen ved navn og fane', () => {
    expect(alleToerBesked({ ...TOER_ALLE, melderInd: 0, aabneAlarmer: 0, spejlMangler: 2 })).toBe(
      'Tør-kørsel: ingen mangler — alle aktive spillere er med, eller har selv forladt ligaen. 2 spillere står i ligaen, men mangler den i deres adgang til stilling og tips — tryk «🔐 Genopbyg liga-adgang til stilling og tips» under 🗓️ Spil-tidsplan.',
    );
  });

  it('listen: `alle` er mærket, og «Meld ud» siger, at det IKKE er en udelukkelse', async () => {
    mockHent.mockResolvedValue({ ok: true, data: {
      ligaer: [{ id: 'alle', navn: 'Alle i spillet', ownerUid: null, medlemmer: [{ uid: 'med', navn: 'Bo' }] }, DATA.ligaer[0]],
      deltagere: DATA.deltagere,
    } });
    render(<GameLeagueMembersTab />);
    expect((await screen.findByTestId('admin-alle-liga')).textContent).toBe('liga for alle · ingen ejer, ingen kode');
    expect(screen.getAllByTestId('admin-alle-liga')).toHaveLength(1);
    const [udAfAlle] = screen.getAllByRole('button', { name: 'Meld ud' });
    fireEvent.click(udAfAlle);
    expect(window.confirm).toHaveBeenLastCalledWith(alleMeldUdTekst('Bo'));
    const t = alleMeldUdTekst('Bo');
    expect(t).toContain('Det er IKKE en udelukkelse: han kan selv melde sig ind igen med knappen.');
    expect(t).not.toMatch(/TOM stilling\s+uden fejlbesked/);
    await waitFor(() => expect(mockSaet).toHaveBeenCalledWith({ gameId: 'sl', leagueId: 'alle', maalUid: 'med', medlem: false }));
  });
});

