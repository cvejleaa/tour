// ---------------------------------------------------------------------------
// EN LIGA, DER STARTER VED RUNDE N — når den ud på skærmen?
//
// `ligaPoint.test.js` beviser, at summen er rigtig. Den beviser INTET om, at
// stillingen bruger den: `ligaRanking` kunne fjernes fra GameStandings og
// GameLeagues med alle kernetests grønne, og hver liga ville vise spillets
// totaler igen — tavst. Den her fil er listen over fladerne.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ligaRanking } from './gameStandings';
import { ligaPoint, harRundeVektor, vektorStemmer } from '../../lib/ligaPoint';

// Runde-vektorer, som serveren ville skrive dem. Anna vandt runde 1 stort;
// Bo har været bedst siden runde 2. Ligaens startrunde afgør, hvem der fører.
const RÆKKER = [
  { uid: 'A', name: 'Anna', totalPoints: 30, rank: 1, previousRank: 1, perRound: { 1: 20, 2: 5, 3: 5 }, bonusPoints: 0 },
  { uid: 'B', name: 'Bo', totalPoints: 24, rank: 2, previousRank: 2, perRound: { 1: 2, 2: 11, 3: 11 }, bonusPoints: 0 },
  { uid: 'C', name: 'Carla', totalPoints: 10, rank: 3, previousRank: 3, perRound: { 1: 4, 2: 3, 3: 3 }, bonusPoints: 0 },
];

describe('ligaRanking', () => {
  it('uden startrunde: spillets tal, uændret', () => {
    const ud = ligaRanking(RÆKKER, { memberUids: ['A', 'B'] }, ligaPoint, harRundeVektor, vektorStemmer);
    expect(ud.map((r) => [r.uid, r.totalPoints])).toEqual([['A', 30], ['B', 24]]);
  });

  // BÆRENDE: ordenen VENDER. Med spillets totaler fører Anna; tæller ligaen
  // først fra runde 2, fører Bo. En liga, der bare filtrerede, ville vise
  // Anna øverst — og så var hele opgaven en attrap.
  it('med startrunde: totalerne regnes forfra, og ordenen kan vende', () => {
    const ud = ligaRanking(RÆKKER, { memberUids: ['A', 'B', 'C'], startRound: 2 }, ligaPoint, harRundeVektor, vektorStemmer);
    expect(ud.map((r) => [r.uid, r.totalPoints, r.rank])).toEqual([
      ['B', 22, 1], ['A', 10, 2], ['C', 6, 3],
    ]);
  });

  // TO-SKALA-FEJLEN. Serverens previousRank er spillets skala (Anna nr. 1).
  // Brugtes den mod ligaens nye orden, fik Bo en evig grøn pil for at "overhale"
  // en Anna, han aldrig lå bag i ligaen. Pilene regnes derfor af samme vektor:
  // stillingen uden den seneste runde.
  it('pilene sammenligner ligaens egen skala, ikke spillets', () => {
    const ud = ligaRanking(RÆKKER, { memberUids: ['A', 'B', 'C'], startRound: 2 }, ligaPoint, harRundeVektor, vektorStemmer);
    // Før runde 3 (ligaens seneste): B=11, A=5, C=3 → samme orden som nu.
    // Ingen har flyttet sig, så previousRank == rank for alle — ingen pile.
    for (const r of ud) expect(r.previousRank).toBe(r.rank);
  });

  it('en spiller uden runde-vektor vises som "ikke klar", ikke som nul', () => {
    const raekker = [...RÆKKER, { uid: 'D', name: 'Dan', totalPoints: 50, rank: 1, perRound: null, bonusPoints: 0 }];
    const ud = ligaRanking(raekker, { memberUids: ['A', 'D'], startRound: 2 }, ligaPoint, harRundeVektor, vektorStemmer);
    const dan = ud.find((r) => r.uid === 'D');
    expect(dan.klar).toBe(false);
    expect(dan.rank).toBeNull();
  });

  it('en vektor, der IKKE summer til spillets total, er også "ikke klar"', () => {
    // Søstertesten til den ovenfor, og den vigtigere af de to: en MANGLENDE
    // vektor er synlig, en HALV er tavs. Dan har 30 point ifølge serveren,
    // men vektoren kender kun runde 2 og 3. Uden vagten ville ligaen vise ham
    // med 10 point og placere ham sidst — uden en eneste fejlbesked.
    //
    // Denne test findes, fordi mutationen "klar = harVektor(perRound)" — altså
    // vagten koblet FRA — overlevede hele suiten. `vektorStemmer` var bevist
    // som funktion, men intet beviste, at den var koblet PÅ.
    const halv = [
      ...RÆKKER,
      {
        uid: 'D', name: 'Dan', totalPoints: 30, rank: 4, previousRank: 4,
        perRound: { 2: 5, 3: 5 }, bonusPoints: 0,
      },
    ];
    const ud = ligaRanking(halv, { memberUids: ['A', 'D'], startRound: 2 }, ligaPoint, harRundeVektor, vektorStemmer);
    const dan = ud.find((r) => r.uid === 'D');
    expect(dan.klar).toBe(false);
    // Og han må ikke stå med et TAL — hverken det halve eller et nul, der
    // ligner en placering.
    expect(dan.rank).toBeNull();
    // Anna er derimod hel og skal stadig regnes.
    expect(ud.find((r) => r.uid === 'A').klar).toBe(true);
  });

  it('puljen følger sin regel gennem hele kæden', () => {
    // Spillets total SKAL vokse med puljen. Fixturet gav før kun bonussen og
    // lod totalen stå — en tilstand serveren aldrig skriver, og som
    // `vektorStemmer` nu (med rette) afviser som en ufuldstændig vektor.
    const medPulje = RÆKKER.map((r) => ({
      ...r, bonusPoints: 34, totalPoints: r.totalPoints + 34,
    }));
    const fra3 = ligaRanking(medPulje, { memberUids: ['A'], startRound: 3 }, ligaPoint, harRundeVektor, vektorStemmer);
    const fra4 = ligaRanking(medPulje, { memberUids: ['A'], startRound: 4 }, ligaPoint, harRundeVektor, vektorStemmer);
    expect(fra3[0].totalPoints).toBe(5 + 34); // runde 3 + pulje (grænsen er 3)
    expect(fra4[0].totalPoints).toBe(0);      // intet tilbage, pulje udeladt
  });
});

// ---------------------------------------------------------------------------
// STILLINGS-FANEN: vælger man en liga med startrunde, skal DENS tal stå der.
// ---------------------------------------------------------------------------
const mockStandings = vi.fn();
vi.mock('./useVisibleGameStandings', () => ({
  useVisibleGameStandings: () => mockStandings(),
}));
vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'A' } }) }));
vi.mock('./useGamePlayerUids', () => ({ useGamePlayerUids: () => ({ uids: [], loading: false }) }));
vi.mock('./football/useSpillerOpdeling', () => ({ useSpillerOpdeling: () => ({ opdeling: null, loading: false }) }));

const { default: GameStandings } = await import('./GameStandings');
const { MemoryRouter } = await import('react-router-dom');

describe('stillings-fanen med en liga-startrunde', () => {
  beforeEach(() => {
    cleanup();
    mockStandings.mockReturnValue({
      standings: RÆKKER,
      leagues: [
        { id: 'fam', name: 'Familien', memberUids: ['A', 'B', 'C'] },
        { id: 'kon', name: 'Kontoret', memberUids: ['A', 'B', 'C'], startRound: 2 },
      ],
      leagueCount: 2,
      loading: false,
      error: null,
    });
  });

  // Tre spillere ender ALLE på podiet — der er ingen tabelrækker at spørge
  // om. Podie-pladserne bærer navn og pointtal, så der måles på dem.
  const vaelg = (navn) => {
    const { container } = render(
      <MemoryRouter>
        <GameStandings gameId="sl" game={{ id: 'sl', type: 'football' }} />
      </MemoryRouter>,
    );
    // Præcis etiketten: vælgeren «Visning» (Samlet / Runde N) matcher også /vis/i.
    fireEvent.change(screen.getByLabelText('Vis stilling for'), { target: { value: navn } });
    return container;
  };

  const plads = (container, navn) => [...container.querySelectorAll('.podium__spot')]
    .map((e) => e.textContent)
    .find((t) => t.includes(navn));

  it('viser ligaens EGNE totaler, når ligaen har en startrunde', async () => {
    const container = vaelg('kon');
    // Bo fører med 22 — ikke Anna med 30. Stod spillets tal her, var
    // beregningen koblet fra fanen.
    await waitFor(() => {
      expect(plads(container, 'Bo')).toContain('22');
      expect(plads(container, 'Anna')).toContain('10');
      expect(plads(container, 'Anna')).not.toContain('30');
      // …og rækkefølgen er ligaens: Bo står som nummer 1.
      expect(plads(container, 'Bo')).toContain('🥇');
    });
  });

  it('viser spillets tal for en liga UDEN startrunde', async () => {
    const container = vaelg('fam');
    await waitFor(() => {
      expect(plads(container, 'Anna')).toContain('30');
      expect(plads(container, 'Anna')).toContain('🥇');
    });
  });
});

// ---------------------------------------------------------------------------
// LIGA-KORTET: ejeren sætter runden HER — trin 0b: dér hvor en ligaejer leder,
// ved siden af Omdøb/Slet. Og valgets konsekvens skal stå VED valget.
// ---------------------------------------------------------------------------
const mockSetStartRound = vi.fn();
vi.mock('./gameLeagueActions', async (orig) => ({
  // Alt andet ægte (konstanter m.m.) — kun skrivningerne mockes.
  ...(await orig()),
  createLeague: vi.fn(),
  joinLeagueByCode: vi.fn(),
  leaveLeague: vi.fn(),
  renameLeague: vi.fn(),
  deleteLeague: vi.fn(),
  setLeagueStartRound: (...a) => mockSetStartRound(...a),
}));
// Foranderlig, så badge-testene kan prøve BEGGE sider af puljegrænsen.
let mockLigaer = [];
vi.mock('./useGameLeagues', () => ({
  useGameLeagues: () => ({ leagues: mockLigaer, loading: false, error: null }),
}));
vi.mock('./useGameStandings', () => ({ useGameStandings: () => ({ standings: RÆKKER }) }));
vi.mock('./useLeagueMessages', () => ({ useLeagueMessages: () => ({ messages: [], loading: false, error: null }) }));
vi.mock('./useLeagueQuestions', () => ({ useLeagueQuestions: () => ({ questions: [], answersByQid: {} }) }));

const { default: GameLeagues } = await import('./GameLeagues');

describe('liga-kortet', () => {
  beforeEach(() => {
    cleanup();
    mockSetStartRound.mockResolvedValue({ ok: true });
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 20 }];
  });

  // Spillet HAR en pulje — ellers er der ingen puljebonus at miste, og
  // badgen må ikke nævne den (se testen «uden pulje» nedenfor).
  const tegn = (game = { id: 'sl', type: 'football', pulje: { poolSize: 6 } }) => render(
    <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
      <GameLeagues gameId="sl" game={game} />
    </MemoryRouter>,
  );

  // FASTFROSSET FØR: den første test herunder tegnede et spil UDEN pulje og
  // krævede «puljen tæller ikke» — grøn, fordi den forsvarede fejlen. Et spil
  // uden pulje har ingen puljebonus, så kortet må ikke advare om at miste den.
  it('nævner IKKE puljen, når spillet slet ikke har en pulje', () => {
    tegn({ id: 'sl', type: 'football' });
    const badge = screen.getByTestId('liga-startrunde');
    expect(badge.textContent).toContain('Tæller fra runde 20');
    expect(badge.textContent).not.toContain('puljen');
  });

  it('viser startrunden på kortet — og at puljen ikke tæller', () => {
    tegn();
    const badge = screen.getByTestId('liga-startrunde');
    expect(badge.textContent).toContain('Tæller fra runde 20');
    // Startrunde 20 > grænsen på 3: puljereglen skal stå på kortet, ikke
    // opdages i stillingen ved sæsonslut.
    expect(badge.textContent).toContain('puljen tæller ikke');
  });

  // DEN ANDEN SIDE AF GRÆNSEN. Uden denne test kunne "· puljen tæller ikke"
  // vises UBETINGET med grøn suite — og en liga fra runde 2, hvis stilling
  // faktisk tæller puljen med, ville have en badge, der modsagde dens egne tal.
  it('nævner IKKE puljen for en liga inden for grænsen', () => {
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 2 }];
    tegn();
    const badge = screen.getByTestId('liga-startrunde');
    expect(badge.textContent).toContain('Tæller fra runde 2');
    expect(badge.textContent).not.toContain('puljen tæller ikke');
  });

  // SPILLETS GRÆNSE (game.pulje.maksStartRunde). En turnering med én runde
  // pr. dag kan flytte grænsen; kortet og forklaringen skal følge med, og
  // uden feltet er de præcis som ovenfor.
  it('følger spillets puljegrænse — badge og forklaring', () => {
    render(
      <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
        <GameLeagues gameId="sl" game={{ id: 'sl', type: 'football', pulje: { poolSize: 6, maksStartRunde: 25 } }} />
      </MemoryRouter>,
    );
    const badge = screen.getByTestId('liga-startrunde');
    expect(badge.textContent).toContain('Tæller fra runde 20');
    expect(badge.textContent).not.toContain('puljen tæller ikke');
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    const t = document.body.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Starter ligaen efter runde 25, tæller puljebonussen ikke med');
    expect(t).not.toContain('efter runde 3');
  });

  it('ejeren kan sætte runden, og den gemmes som TAL', async () => {
    tegn();
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    const felt = screen.getByLabelText(/Ligaen tæller fra runde/);
    fireEvent.change(felt, { target: { value: '21' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Gem' })[0]);
    await waitFor(() => expect(mockSetStartRound).toHaveBeenCalled());
    const arg = mockSetStartRound.mock.calls[0][0];
    expect(arg).toMatchObject({ gameId: 'sl', leagueId: 'kon', startRound: 21 });
    expect(typeof arg.startRound).toBe('number');
  });

  it('forklarer konsekvensen VED valget', () => {
    tegn();
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    const t = document.body.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Runder før den valgte tæller ikke i ligaens stilling');
    expect(t).toContain('tæller puljebonussen ikke med');
    expect(t).toContain('tæller puljebonussen ikke med — den blev tippet før sæsonen.');
  });

  // LIGA-TABELLEN INDE PÅ KORTET skal også bruge ligaens tal — den har sin
  // egen vej gennem leagueRankingWithQuestions, og den kunne før kun spillets.
  it('liga-tabellen viser ligaens totaler, ikke spillets', () => {
    const { container } = tegn();
    const tekst = container.textContent;
    // Med startrunde 20 og vektorer, der kun har runde 1-3, har alle 0 point.
    // Spillets totaler (30/24) må IKKE stå i tabellen.
    expect(tekst).not.toContain('30');
    expect(tekst).not.toContain('24');
  });
});

// ---------------------------------------------------------------------------
// FASEKALENDEREN (delopgave 5): i en turnering er «runde» et fase-ord, så
// liga-kortet og stillingen siger «dag». Uden kalender: «runde» som før —
// det bevises af testene ovenfor (SL-spillet) og af modprøven her.
// ---------------------------------------------------------------------------
describe('fasekalender: liga-kortet og stillingen siger «dag»', () => {
  const HB = {
    id: 'sl', type: 'football', sport: 'haandbold',
    faser: [
      { navn: 'Indledende runde', fra: 1, til: 6, start: '2027-01-13' },
      { navn: 'Hovedrunde', fra: 7, til: 30, start: '2027-01-20' },
    ],
  };

  it('liga-kortet: «Tæller fra dag 20», og valget hedder «dag»', () => {
    cleanup();
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 20 }];
    render(
      <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
        <GameLeagues gameId="sl" game={HB} />
      </MemoryRouter>,
    );
    const badge = screen.getByTestId('liga-startrunde');
    expect(badge.textContent).toContain('Tæller fra dag 20');
    expect(badge.textContent).not.toContain('runde');
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    expect(screen.getByLabelText(/Ligaen tæller fra dag/)).toBeInTheDocument();
    const t = document.body.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Dage før den valgte tæller ikke i ligaens stilling');
    // VENDT MED VILJE (PL-foråret, planens tillæg): spillet har INGEN pulje,
    // så dialogen må ikke love en puljebonus. Før stod sætningen for ethvert
    // spil — og denne test forsvarede det.
    expect(t).not.toContain('puljebonus');
    expect(t).not.toContain('Runder før den valgte');
    expect(t).not.toContain('sæson');
  });

  it('liga-kortet MED pulje: «dag», og tippet «før turneringen» (ingen deadline-runde)', () => {
    cleanup();
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 20 }];
    render(
      <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
        <GameLeagues gameId="sl" game={{ ...HB, pulje: { poolSize: 4 } }} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    const t = document.body.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Starter ligaen efter dag 3, tæller puljebonussen ikke med — den blev tippet før turneringen.');
  });

  it('liga-kortet UDEN kalender: «runde» som før', () => {
    cleanup();
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 20 }];
    render(
      <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
        <GameLeagues gameId="sl" game={{ id: 'sl', type: 'football' }} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    expect(screen.getByLabelText(/Ligaen tæller fra runde/)).toBeInTheDocument();
    const t = document.body.textContent.replace(/\s+/g, ' ');
    // VENDT MED VILJE: uden pulje ingen puljebonus-sætning (se ovenfor).
    expect(t).not.toContain('puljebonus');
    expect(t).not.toMatch(/fra dag|efter dag|Dage før/);
  });

  // PL-FORÅRET: spillets EGEN post i scripts/games.mjs. Puljen lukker ved
  // runde 20 (puljeLockRound) — «tippet før sæsonen» ville være forkert.
  it('PL-foråret: «Starter ligaen efter runde 20 … tippet før runde 20» — ikke «før sæsonen»', async () => {
    const { GAMES } = await import('../../../scripts/games.mjs');
    const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
    cleanup();
    mockLigaer = [{ id: 'kon', name: 'Kontoret', code: 'KODE12', ownerUid: 'A', memberUids: ['A', 'B'], startRound: 22 }];
    render(
      <MemoryRouter initialEntries={['/spil/sl/ligaer?liga=kon']}>
        <GameLeagues gameId="sl" game={{ ...foraar, id: 'sl' }} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Startrunde/ }));
    const t = document.body.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Starter ligaen efter runde 20, tæller puljebonussen ikke med — den blev tippet før runde 20.');
    expect(t).not.toContain('tippet før sæsonen');
  });

  const stilling = (game) => {
    cleanup();
    mockStandings.mockReturnValue({
      standings: RÆKKER,
      leagues: [
        { id: 'fam', name: 'Familien', memberUids: ['A', 'B', 'C'] },
        { id: 'kon', name: 'Kontoret', memberUids: ['A', 'B', 'C'], startRound: 2 },
      ],
      leagueCount: 2,
      loading: false,
      error: null,
    });
    const { container } = render(
      <MemoryRouter>
        <GameStandings gameId="sl" game={game} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Vis stilling for'), { target: { value: 'kon' } });
    return container;
  };

  it('stillingen: «Dag 3»-knappen og «Tæller fra dag 2»', () => {
    const c = stilling(HB);
    expect(screen.getByRole('button', { name: 'Dag 3' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Runde 3' })).toBeNull();
    expect(c.textContent).toContain('Tæller fra dag 2');
    // VENDT I D12: «rundens point» om en spilledag var en rest fra D5, som
    // denne test fastfrøs. Nu siger linjen dagens ord.
    expect(c.textContent).toContain('Dag 3: tallet under totalen er dagens point.');
    expect(c.textContent).not.toMatch(/Tæller fra runde|Runde 3|rundens point/);
    fireEvent.click(screen.getByRole('button', { name: 'Dag 3' }));
    expect(c.textContent).toContain('Dag 3 alene — sorteret efter dagens point.');
    expect(c.textContent).not.toMatch(/rundens point|runden er ikke færdigspillet|i runden/);
  });

  // TITLER, ARIA-LABEL OG STREGEN (fix D, TM-D12 S1-S5/S8/S12-S14). Ordene
  // står i title og aria-label, som textContent ikke ser — så «i runden»
  // hardkodet dér, eller `o` slet ikke sendt ned til RundeCelle og
  // IngenRundePoint, gav en grøn suite. Carla har intet afgjort tip på dag 3
  // (ingen nøgle i perRound — og totalen passer, så hun er «klar»). Bo fører
  // dagen med 11. Dan er nr. 4 og står i LISTEN under podiet (med tre ville
  // alle stå på podiet, og listens RundeCelle var utestet).
  const UDEN_DAG3 = [
    ...RÆKKER.map((r) => (r.uid === 'C' ? { ...r, totalPoints: 7, perRound: { 1: 4, 2: 3 } } : r)),
    { uid: 'D', name: 'Dan', totalPoints: 3, rank: 4, previousRank: 4, perRound: { 1: 3 }, bonusPoints: 0 },
  ];
  const stillingUdenDag3 = (game) => {
    cleanup();
    mockStandings.mockReturnValue({
      standings: UDEN_DAG3,
      leagues: [{ id: 'kon', name: 'Kontoret', memberUids: ['A', 'B', 'C', 'D'], startRound: 2 }],
      leagueCount: 1,
      loading: false,
      error: null,
    });
    const { container } = render(
      <MemoryRouter>
        <GameStandings gameId="sl" game={game} />
      </MemoryRouter>,
    );
    return container;
  };
  const titler = (c) => [...c.querySelectorAll('[title]')].map((e) => e.getAttribute('title'));
  const etiketter = (c) => [...c.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'));

  it('titler, aria-label og stregen siger «på dagen» — aldrig «i runden»', () => {
    const c = stillingUdenDag3(HB);
    // Dan står i listen (ikke på podiet) — ellers måler testen kun podiet.
    expect(c.querySelector('table')?.textContent).toContain('Dan');
    // Samlet: dagens tal under totalen — 🔥 hos Bo, streg hos Carla og Dan.
    expect(titler(c)).toContain('Flest point på dagen indtil videre');
    expect(etiketter(c)).toContain('Flest point på dagen');
    expect(titler(c)).toContain('Ingen afgjorte tips på dagen endnu');
    // FRAVÆR i Samlet — podiet og listen hver for sig har en RundeCelle, og
    // toContain ovenfor ville være opfyldt af podiet alene.
    expect([...titler(c), ...etiketter(c)].join(' | ')).not.toMatch(/i runden/);
    fireEvent.click(screen.getByRole('button', { name: 'Dag 3' }));
    // Dagsvisningen: rangens streg og linjen, der forklarer stregen.
    expect(titler(c)).toContain('Ingen afgjorte tips på dagen endnu');
    expect(c.textContent).toContain('Stregen – betyder ingen afgjorte tips på dagen endnu.');
    const alt = [c.textContent, ...titler(c), ...etiketter(c)].join(' | ');
    expect(alt).not.toMatch(/i runden|rundens point/);
  });

  // Alle med et afgjort tip på dag 3 ramte forbi: tal, men ingen rang. Rangens
  // streg siger «ingen fører dagen» — ikke «runden» (S10).
  it('ingen fører dagen: rangens title siger «dagen»', () => {
    cleanup();
    mockStandings.mockReturnValue({
      standings: [
        { uid: 'A', name: 'Anna', totalPoints: 25, rank: 1, previousRank: 1, perRound: { 1: 20, 2: 5, 3: 0 }, bonusPoints: 0 },
        { uid: 'B', name: 'Bo', totalPoints: 13, rank: 2, previousRank: 2, perRound: { 1: 2, 2: 11, 3: 0 }, bonusPoints: 0 },
        ...UDEN_DAG3.slice(2),
      ],
      leagues: [{ id: 'kon', name: 'Kontoret', memberUids: ['A', 'B', 'C', 'D'], startRound: 2 }],
      leagueCount: 1,
      loading: false,
      error: null,
    });
    const { container: c } = render(<MemoryRouter><GameStandings gameId="sl" game={HB} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Dag 3' }));
    expect(titler(c)).toContain('Ingen rang — ingen fører dagen endnu');
    expect(titler(c).join(' | ')).not.toMatch(/runden/);
  });

  it('titler, aria-label og stregen UDEN kalender: «i runden» som før', () => {
    const c = stillingUdenDag3({ id: 'sl', type: 'football' });
    expect(titler(c)).toContain('Flest point i runden indtil videre');
    expect(etiketter(c)).toContain('Flest point i runden');
    expect(titler(c)).toContain('Ingen afgjorte tips i runden endnu');
    fireEvent.click(screen.getByRole('button', { name: 'Runde 3' }));
    expect(c.textContent).toContain('Stregen – betyder ingen afgjorte tips i runden endnu.');
    expect([c.textContent, ...titler(c), ...etiketter(c)].join(' | ')).not.toMatch(/på dagen/);
  });

  it('stillingen UDEN kalender: «Runde 3» og «Tæller fra runde 2» som før', () => {
    const c = stilling({ id: 'sl', type: 'football' });
    expect(screen.getByRole('button', { name: 'Runde 3' })).toBeInTheDocument();
    expect(c.textContent).toContain('Tæller fra runde 2');
    expect(c.textContent).toContain('Runde 3: tallet under totalen er rundens point.');
    expect(c.textContent).not.toMatch(/Tæller fra dag|Dag 3|dagens point|på dagen/);
  });
});
