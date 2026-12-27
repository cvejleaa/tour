// Tests for FootballTip — indkoblingen af Elo på kampkortene.
//
// Baggrund: hele <MatchElo/>-linjen kunne fjernes fra tip-fladen, uden at én
// af 1362 tests sagde fra. Denne fil dækker, at Elo faktisk NÅR ud på hvert
// kampkort — selve visningen er dækket i MatchElo.test.jsx.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('../../../firebase', () => ({ db: {} }));

const mockBets = vi.fn(() => ({ betsByMatch: {}, loading: false }));
vi.mock('../useGameBets', () => ({ useGameBets: () => mockBets() }));
// Stillingen kan sættes pr. test (mockStilling.rows) — navne-kortet til
// «hvem tippede hvad» kommer derfra.
const mockStilling = { rows: [] };
vi.mock('../useVisibleGameStandings', () => ({
  useVisibleGameStandings: () => ({ standings: mockStilling.rows, leagues: [], leagueCount: 0, loading: false, error: null }),
}));
vi.mock('../betActions', () => ({
  setBet: vi.fn().mockResolvedValue({ ok: true }),
  // setChance SKAL med i mocken. Uden den er den `undefined` i hele filen, og
  // hver klik-test ville fejle på "not a function" i stedet for på det, den
  // prøver.
  setChance: vi.fn().mockResolvedValue({ ok: true, indsats: 0, flyttetFra: [] }),
}));
import { setBet, setChance } from '../betActions';
// Attrappen gemmer sine props, så det kan bevises, hvad KORTET sender med —
// LeagueBets.test.jsx dækker kun, hvad panelet gør med dem.
const mockLigaTips = vi.fn();
vi.mock('./LeagueBets', () => ({
  default: (p) => {
    mockLigaTips(p);
    return <div data-testid="liga-tips" data-kamp={p.match?.id} data-mit-tip={p.myBet?.pick ?? ''} data-ligaer={(p.leagueIds || []).join(',')} />;
  },
}));
vi.mock('../../../components/ClubBadge', () => ({ default: () => <span /> }));
// Delingsteksten var slet ikke testet, så combi-tegnet havde to grene og kun
// den ene var dækket.
const mockShare = vi.fn().mockResolvedValue({ ok: true, mode: 'clipboard' });
vi.mock('../../../lib/share', () => ({ shareText: (...a) => mockShare(...a) }));

import { TRAEF_BONUS } from '../../../lib/superligaScoring';
import FootballTip from './FootballTip';
import { HAANDBOLD_SPIL, TEST_FASER, kl18 } from '../../../test/faseKalender';
import { HVM27G, INDLEDENDE, hovedrundeKampe } from '../../../test/hvm2027Grupper';

const KICKOFF = new Date('2026-09-01T18:00:00Z');
const KICKOFF2 = new Date('2026-09-08T18:00:00Z');
// To runder, så rundenavigationen (og ?runde=) har noget at navigere MELLEM.
// Begge ligger i fremtiden, så runde 1 er den aktive.
const MATCHES = [
  { id: 'm1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF, odds: null, result: null },
  { id: 'm2', round: 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: KICKOFF, odds: null, result: null },
  { id: 'm3', round: 2, home: 'F.C. København', away: 'Brøndby IF', kickoff: KICKOFF2, odds: null, result: null },
  { id: 'm4', round: 2, home: 'FC Midtjylland', away: 'AGF', kickoff: KICKOFF2, odds: null, result: null },
];

// To spillede runder, så der er udviklingspunkter at vise.
const HISTORY = [
  { round: 1, elo: { AGF: 1510, 'F.C. København': 1590, 'Brøndby IF': 1550, 'FC Midtjylland': 1450 } },
  { round: 2, elo: { AGF: 1525, 'F.C. København': 1620, 'Brøndby IF': 1540, 'FC Midtjylland': 1460 } },
];
// Navnene skal være dem fra seedet: eloHistory og kampenes home/away nøgles
// på name, ikke på forkortelsen. Bruger testen forkortelser, ville den bestå,
// selv om navne-matchningen var brudt i produktion.
const TEAMS = [
  { name: 'AGF', short: 'AGF', elo: 1500 },
  { name: 'F.C. København', short: 'FCK', elo: 1600 },
  { name: 'Brøndby IF', short: 'BIF', elo: 1560 },
  { name: 'FC Midtjylland', short: 'FCM', elo: 1440 },
];

// Runden ligger i URL'en, så komponenten skal stå i en router. Ruten matcher
// den rigtige (/spil/:gameId), så GameTabLink kan bygge sine stier.
function UrlProbe() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}

const setup = (game = {}, url = '/spil/sl', matches = MATCHES, me = { uid: 'me', totalPoints: 100 }) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route
        path="/spil/:gameId"
        element={(
          <FootballTip
            game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY, ...game }}
            me={me}
            matches={matches}
          />
        )}
      />
    </Routes>
    <UrlProbe />
  </MemoryRouter>,
);

// activeRound bygger på Date.now(), og kampene ligger i sep. 2026. Uden en
// frossen tid ville testen skifte betydning, når den dato passerer.
beforeEach(() => {
  vi.clearAllMocks();
  mockBets.mockReturnValue({ betsByMatch: {}, loading: false });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-08-02T08:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('FootballTip — Elo på kampkortene', () => {

  // Kampkortets holdnavne er den fjerde indgang til holdsiden.
  // holdIndgange.test.jsx vogter de tre andre; denne hører hjemme her, hvor
  // kampkortets fixture og attrapper allerede står. Test Manager fandt hullet
  // ved at gøre HoldLink til en ren <span> — hele suiten forblev grøn.
  it('linker begge holdnavne til holdsiden med kortkoden', () => {
    setup();
    const hjemme = screen.getAllByRole('link', { name: /AGF/ })[0];
    expect(hjemme).toHaveAttribute('href', '/spil/sl?fane=elo&hold=AGF');
    const ude = screen.getAllByRole('link', { name: /K.benhavn/ })[0];
    expect(ude).toHaveAttribute('href', '/spil/sl?fane=elo&hold=FCK');
  });

  it('lader et hold UDEN kortkode blive ren tekst på kampkortet', () => {
    // badgeFor udleder en kode af navnet, når short mangler — en udledt kode
    // er ingen URL-nøgle, og et dødt link er værre end intet link.
    setup({
      teams: [
        { name: 'AGF', elo: 1500 },
        { name: 'F.C. København', elo: 1600 },
        { name: 'Brøndby IF', short: 'BIF', elo: 1560 },
        { name: 'FC Midtjylland', short: 'FCM', elo: 1440 },
      ],
    });
    expect(screen.queryByRole('link', { name: /^AGF$/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Br.ndby/ }).length).toBeGreaterThan(0);
  });
  it('viser Elo for begge hold på hver kamp i runden', () => {
    setup();
    expect(screen.getByTitle('AGF: rating 1525')).toBeInTheDocument();
    expect(screen.getByTitle('F.C. København: rating 1620')).toBeInTheDocument();
    expect(screen.getByTitle('Brøndby IF: rating 1540')).toBeInTheDocument();
    expect(screen.getByTitle('FC Midtjylland: rating 1460')).toBeInTheDocument();
  });

  it('viser udviklingspunkterne pr. hold', () => {
    setup();
    // To spillede runder → to punkter.
    expect(screen.getByLabelText(/AGF: udvikling over de seneste 2 runder/).children).toHaveLength(2);
  });

  // Sæsonens virkelighed lige nu: præcis én spillet runde.
  it('viser ét punkt, når kun én runde er spillet', () => {
    setup({ eloHistory: [HISTORY[0]] });
    expect(screen.getByLabelText(/AGF: udvikling seneste runde/).children).toHaveLength(1);
    expect(screen.getByTitle('AGF: rating 1510')).toBeInTheDocument();
  });

  // Har spillet ingen egne hold, falder opslaget tilbage til Superliga-seedet.
  // Uden det ville kampkortene stå uden Elo for et spil, der ellers har historik.
  it('falder tilbage til Superliga-seedet, når spillet ikke har egne hold', () => {
    setup({ teams: undefined });
    expect(screen.getByTitle('AGF: rating 1525')).toBeInTheDocument();
  });

  it('viser start-rating, når ingen runder er spillet', () => {
    setup({ eloHistory: [] });
    expect(screen.getByTitle('AGF: rating 1500')).toBeInTheDocument();
    expect(screen.getAllByText(/Start-rating/).length).toBeGreaterThan(0);
  });

  // ── Runden i URL'en ────────────────────────────────────────────────────────
  // setup() tog imod en url, men ingen test brugte den: intet beviste, at
  // ?runde= bliver LÆST eller SKREVET.

  it('åbner den runde, URL\'en peger på', () => {
    setup({}, '/spil/sl?runde=2');
    expect(screen.getByText(/Runde 2 af/)).toBeInTheDocument();
  });

  it('viser den aktive runde, når URL\'en ikke siger noget', () => {
    setup();
    expect(screen.getByText(/Runde 1 af/)).toBeInTheDocument();
  });

  // Fixturet ovenfor har ALLE kampe i fremtiden, så gammelt og nyt rundevalg
  // giver samme svar — testene ovenfor består også, hvis man erstatter kaldet
  // til activeRound med "altid første runde". De to nedenfor er de eneste, der
  // beviser, at fladen faktisk bruger det rigtige valg.

  // Man sad og så rundens sidste kamp, trykkede opdatér, og var pludselig i
  // næste runde. Kampen, man kiggede på, var væk fra skærmen.
  it('bliver i runden, mens dens sidste kamp spilles', () => {
    const iGang = [
      { id: 'm1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: new Date('2026-08-02T07:30:00Z'), odds: null, result: null },
      { id: 'm3', round: 2, home: 'F.C. København', away: 'Brøndby IF', kickoff: KICKOFF2, odds: null, result: null },
    ];
    setup({}, '/spil/sl', iGang);
    expect(screen.getByText(/Runde 1 af/)).toBeInTheDocument();
  });

  it('går videre til næste runde, når den forrige er afgjort', () => {
    const afgjort = [
      { id: 'm1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: new Date('2026-08-02T07:30:00Z'), odds: null, result: '1' },
      { id: 'm3', round: 2, home: 'F.C. København', away: 'Brøndby IF', kickoff: KICKOFF2, odds: null, result: null },
    ];
    setup({}, '/spil/sl', afgjort);
    expect(screen.getByText(/Runde 2 af/)).toBeInTheDocument();
  });

  // En delt eller redigeret URL må ikke give en tom side.
  it('falder tilbage til den aktive runde ved en runde, der ikke findes', () => {
    setup({}, '/spil/sl?runde=99');
    expect(screen.getByText(/Runde 1 af/)).toBeInTheDocument();
  });

  it('ignorerer en ugyldig runde-parameter', () => {
    setup({}, '/spil/sl?runde=abc');
    expect(screen.getByText(/Runde 1 af/)).toBeInTheDocument();
  });

  // ── Hop til ét kort (?kamp= fra holdsidens kampliste) ─────────────────────
  // jsdom har ingen scrollIntoView; stubben sættes pr. test og ryddes i
  // afterEach, så en fejlende assertion ikke lækker den til de øvrige tests.
  let scrollStub = null;
  afterEach(() => { if (scrollStub) { delete Element.prototype.scrollIntoView; scrollStub = null; } });

  it('?kamp= fremhæver PRÆCIS det kort og ruller det ind én gang — ikke ved hver gentegning', () => {
    const rulletPaa = [];
    scrollStub = vi.fn(function ruller() { rulletPaa.push(this.id); });
    Element.prototype.scrollIntoView = scrollStub;
    const { rerender } = setup({}, '/spil/sl?runde=2&kamp=m3');
    const kort = document.getElementById('kamp-m3');
    expect(kort).not.toBeNull();
    expect(kort.dataset.fremhaevet).toBe('true');
    expect(kort.className).toContain('match-card--fremhaevet');
    expect(document.getElementById('kamp-m4').dataset.fremhaevet).toBeUndefined();
    expect(document.getElementById('kamp-m4').className).not.toContain('match-card--fremhaevet');
    // Rullet ind på netop det kort — én gang.
    expect(rulletPaa).toEqual(['kamp-m3']);
    // En gentegning (live-tikket hvert 30. sekund) ruller IKKE igen.
    rerender(
      <MemoryRouter initialEntries={['/spil/sl?runde=2&kamp=m3']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballTip game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY }} me={{ uid: 'me', totalPoints: 100 }} matches={MATCHES} />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(rulletPaa).toEqual(['kamp-m3']);
  });

  it('et ukendt ?kamp= fremhæver intet og fejler ikke; hvert kort har ét unikt id', () => {
    scrollStub = vi.fn();
    Element.prototype.scrollIntoView = scrollStub;
    setup({}, '/spil/sl?runde=1&kamp=findes-ikke');
    expect(document.querySelectorAll('[data-fremhaevet]')).toHaveLength(0);
    expect(scrollStub).not.toHaveBeenCalled();
    expect(document.querySelectorAll('#kamp-m1')).toHaveLength(1);
  });

  it('et rundeskift fjerner ?kamp= — fremhævningen hører til én runde', () => {
    setup({}, '/spil/sl?runde=1&kamp=m1');
    expect(document.getElementById('kamp-m1').dataset.fremhaevet).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Næste runde/ }));
    expect(screen.getByTestId('url').textContent).toContain('runde=2');
    expect(screen.getByTestId('url').textContent).not.toContain('kamp=');
    expect(document.querySelectorAll('[data-fremhaevet]')).toHaveLength(0);
  });

  // ── Hvem tippede hvad: kortet sender sit eget tip med ─────────────────────
  // «Dig» skal komme fra kortets bet (betsByMatch), ikke fra panelets
  // forespørgsel — ellers mangler det, til leagueIds er spejlet ud på tippet.
  it('sender kortets EGET tip med til liga-panelet — på det rigtige kort', () => {
    vi.setSystemTime(new Date('2026-09-01T19:00:00Z')); // runde 1 er låst
    mockBets.mockReturnValue({ betsByMatch: { m1: { id: 'me_m1', uid: 'me', pick: '2' } }, loading: false });
    setup({}, '/spil/sl?runde=1');
    const paneler = screen.getAllByTestId('liga-tips');
    expect(paneler.map((p) => [p.dataset.kamp, p.dataset.mitTip])).toEqual([['m1', '2'], ['m2', '']]);
  });

  it('sender spillerens ligaer med til panelet — uden dem hentes intet', () => {
    vi.setSystemTime(new Date('2026-09-01T19:00:00Z'));
    setup({}, '/spil/sl?runde=1', MATCHES, { uid: 'me', totalPoints: 100, leagueIds: ['L1', 'L2'] });
    expect(screen.getAllByTestId('liga-tips').map((p) => p.dataset.ligaer)).toEqual(['L1,L2', 'L1,L2']);
  });

  // NAVN PR. SPIL: panelet får stillingens navne (kaldenavnet, dublet-skel),
  // så «hvem tippede hvad» siger det samme som stillingen.
  it('sender stillingens navne I SPILLET med til panelet', () => {
    vi.setSystemTime(new Date('2026-09-01T19:00:00Z'));
    mockStilling.rows = [{ uid: 'u1', name: 'Tipkongen', totalPoints: 3 }, { uid: 'me', name: 'Mig', totalPoints: 1 }];
    try {
      setup({}, '/spil/sl?runde=1', MATCHES, { uid: 'me', totalPoints: 100, leagueIds: ['L1'] });
      const props = mockLigaTips.mock.calls.at(-1)[0];
      expect(props.navne).toEqual({ u1: 'Tipkongen', me: 'Mig' });
    } finally {
      mockStilling.rows = [];
    }
  });

  it('viser intet liga-panel før kickoff', () => {
    setup({}, '/spil/sl?runde=1');
    expect(screen.queryByTestId('liga-tips')).not.toBeInTheDocument();
  });

  // Kortene ovenover vokser, når deres tips kommer — EFTER den første
  // rulning. Så skal ?kamp=-kortet rulles ind igen, indtil brugeren selv ruller.
  it('ruller ?kamp=-kortet ind IGEN, når et kort er færdigt med at hente — indtil brugeren rører siden', () => {
    vi.setSystemTime(new Date('2026-09-01T19:00:00Z'));
    const rulletPaa = [];
    scrollStub = vi.fn(function ruller() { rulletPaa.push(this.id); });
    Element.prototype.scrollIntoView = scrollStub;
    setup({}, '/spil/sl?runde=1&kamp=m2');
    expect(rulletPaa).toEqual(['kamp-m2']);
    const ovenover = mockLigaTips.mock.calls.map((c) => c[0]).find((p) => p.match.id === 'm1');
    act(() => ovenover.onHentet());
    expect(rulletPaa).toEqual(['kamp-m2', 'kamp-m2']);
    // Brugeren ruller selv — så er det hans rulning, ikke vores.
    fireEvent.wheel(window);
    act(() => ovenover.onHentet());
    expect(rulletPaa).toEqual(['kamp-m2', 'kamp-m2']);
  });

  it('ruller ikke igen, når ?kamp= er væk — heller ikke tilbage på samme runde', () => {
    // Frem og tilbage fjerner ?kamp=, men kortet m2 står der igen, og dets
    // naboer henter på ny ved mount. Uden vagten blev siden trukket tilbage til
    // et kort, brugeren for længst havde forladt. (Klik i testen sender ingen
    // pointerdown, så det er ?kamp=-vagten alene, der bæres her.)
    vi.setSystemTime(new Date('2026-09-01T19:00:00Z'));
    const rulletPaa = [];
    scrollStub = vi.fn(function ruller() { rulletPaa.push(this.id); });
    Element.prototype.scrollIntoView = scrollStub;
    setup({}, '/spil/sl?runde=1&kamp=m2');
    const onHentet = mockLigaTips.mock.calls[0][0].onHentet;
    fireEvent.click(screen.getByRole('button', { name: /Næste runde/ }));
    fireEvent.click(screen.getByRole('button', { name: /Forrige runde/ }));
    expect(document.getElementById('kamp-m2')).not.toBeNull();
    expect(screen.getByTestId('url').textContent).not.toContain('kamp=');
    act(() => onHentet());
    expect(rulletPaa).toEqual(['kamp-m2']);
  });

  it('skriver runden i URL\'en, når man bladrer', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Næste runde/ }));
    expect(screen.getByTestId('url').textContent).toContain('runde=2');
    expect(screen.getByText(/Runde 2 af/)).toBeInTheDocument();
  });

  // Fanen må ikke gå tabt, når runden skifter.
  it('bevarer fanen ved rundeskift', () => {
    setup({}, '/spil/sl?fane=tip&runde=1');
    fireEvent.click(screen.getByRole('button', { name: /Næste runde/ }));
    const url = screen.getByTestId('url').textContent;
    expect(url).toContain('fane=tip');
    expect(url).toContain('runde=2');
  });

  // Elo må ikke vælte tip-fladen for et spil, der slet ikke har ratings.
  it('viser stadig kampene, når spillet slet ingen Elo har', () => {
    const { container } = setup({ teams: [], eloHistory: undefined });
    const navne = [...container.querySelectorAll('.match-card__side-name')].map((e) => e.textContent);
    expect(navne).toContain('AGF');
    expect(navne).toContain('FC Midtjylland');
    // KORTKODEN ER VÆK FRA KAMPKORTET. Den blev vist på smal skærm, indtil det
    // viste sig, at spillerne ikke ved hvad forkortelserne betyder. Navnet
    // ombrydes i stedet — se navnVisning.test.js for selve ombrydningen; jsdom
    // anvender ingen CSS, så den her kan kun se markuppen.
    expect(container.querySelectorAll('.match-card__side-code')).toHaveLength(0);
  });

  // Samme runde og kickoff som fixturens egne kampe, så den frosne tid
  // stadig peger på den aktive runde.
  const BHA_KAMP = [{
    ...MATCHES[0], id: 'm-bha', home: 'Brighton and Hove Albion', away: 'Arsenal',
  }];

  // UDEHOLDET SPEJLVENDES, så de to trøjer står i hver sin ende af kortet.
  //
  // Begge sider var ens — trøje-så-navn, venstrestillet i hver sin 1fr-kolonne
  // — så udeholdets trøje klæbede til stregen i midten med et tomt felt ude til
  // højre. Det var teknisk uændret siden kortet blev lavet, men først synligt,
  // da #132 lod det fulde holdnavn stå i stedet for kortkoden.
  //
  // JSDOM ANVENDER INGEN CSS, så markuppen alene beviser ingenting: klassen
  // kunne stå på div'en, uden at der fandtes en regel for den. Derfor læser
  // testen også `theme.css`. Det er ikke pedanteri — hele grunden til, at
  // fejlen kunne overleve, er at layoutet lever i CSS og ikke i komponenten.
  it('spejlvender kun udeholdets side', () => {
    const { container } = setup();
    const sider = [...container.querySelectorAll('.match-card__side')];
    expect(sider.length).toBeGreaterThanOrEqual(2);
    // Præcis hver anden — hjemme, ude, hjemme, ude …
    const ude = sider.map((e) => e.classList.contains('match-card__side--ude'));
    expect(ude).toEqual(sider.map((_, i) => i % 2 === 1));
  });

  it('har en CSS-regel, der faktisk vender udesiden om', () => {
    const her = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(resolve(her, '../../../styles/theme.css'), 'utf8');
    const regel = css.match(/\.match-card__side--ude\s*\{([^}]*)\}/);
    expect(regel).not.toBeNull();
    // `row-reverse` og ikke `justify-content: flex-end`: med flex-end ville
    // rækkefølgen stadig være trøje-så-navn, og de to trøjer ville stå ved
    // siden af hinanden om stregen i stedet for i hver sin ende.
    expect(regel[1]).toMatch(/flex-direction:\s*row-reverse/);
    expect(regel[1]).toMatch(/text-align:\s*right/);
  });

  // VISNINGSNAVNET NÅR HELE VEJEN UD. Kæden er lang — holdlisten → teamsOf →
  // badgeFor → kampkortet — og hvert led kunne tabe den uden at noget andet
  // brød sammen. Brighton er det eneste navn, der ellers klippes på en telefon.
  it('viser Brighton, ikke Brighton and Hove Albion', () => {
    const { container } = setup({
      teams: [
        { name: 'Brighton and Hove Albion', short: 'BHA', elo: 1522 },
        { name: 'Arsenal', short: 'ARS', elo: 1664 },
      ],
    }, '/spil/sl', BHA_KAMP);
    const navne = [...container.querySelectorAll('.match-card__side-name')].map((e) => e.textContent);
    expect(navne).toContain('Brighton');
    expect(navne).not.toContain('Brighton and Hove Albion');
  });

  // Og spillets egen override slår husets forslag. Uden den her kunne
  // `teamStyles` tabes på vejen, og admin-feltet ville være uden virkning.
  it('lader spillets eget visningsnavn vinde over forslaget', () => {
    const { container } = setup({
      teams: [
        { name: 'Brighton and Hove Albion', short: 'BHA', elo: 1522 },
        { name: 'Arsenal', short: 'ARS', elo: 1664 },
      ],
      teamStyles: { 'Brighton and Hove Albion': { visningsnavn: 'Seagulls' } },
    }, '/spil/sl', BHA_KAMP);
    const navne = [...container.querySelectorAll('.match-card__side-name')].map((e) => e.textContent);
    expect(navne).toContain('Seagulls');
    expect(navne).not.toContain('Brighton');
  });

  // ET HOLD, DER IKKE STÅR I LISTEN, SKAL STADIG HAVE SIT NAVN PÅ KORTET.
  //
  // Før visningsnavnet stod `{m.home}` direkte i JSX'en og kunne slet ikke
  // blive tom. Nu står der `info?.vis || name`, og uden fallbacken renderer
  // kortet en TOM streng for et hold, opslaget ikke kender. Mutationen
  // `navn: info?.vis` overlevede hele suiten.
  //
  // Det er ikke en hypotetisk gren: navne driver mellem pulselive og seedet —
  // det er hele grunden til, at `teamNameAudit.js` findes.
  it('viser det rå navn for et hold, der ikke står i holdlisten', () => {
    const { container } = setup({
      // Kun ÉT af kampens to hold er i listen. Så beviser testen også, at det
      // ikke bare er hele kortet, der er tomt.
      teams: [{ name: 'Arsenal', short: 'ARS', elo: 1664 }],
    }, '/spil/sl', [{ ...MATCHES[0], id: 'm-ukendt', home: 'Hvidovre IF', away: 'Arsenal' }]);
    const navne = [...container.querySelectorAll('.match-card__side-name')].map((e) => e.textContent);
    expect(navne).toContain('Hvidovre IF');
    expect(navne).toContain('Arsenal');
    expect(navne).not.toContain('');
  });

  // HOLDNAVNET SKAL STÅ FULDT UD — ikke som en forkortelse. Det var hele
  // grunden til at fjerne kortkoden: spillerne kunne ikke tyde den.
  it('viser holdets fulde navn på begge sider af kortet', () => {
    const { container } = setup({
      teams: [
        { name: 'FC Midtjylland', short: 'FCM', elo: 1657 },
        { name: 'AGF', short: 'ÅRH', elo: 1578 },
      ],
    });
    const navne = [...container.querySelectorAll('.match-card__side-name')].map((e) => e.textContent);
    expect(navne).toContain('FC Midtjylland');
    expect(navne).toContain('AGF');
    // Og ingen af dem må være kortkoden.
    expect(navne).not.toContain('FCM');
    expect(navne).not.toContain('ÅRH');
  });
});

// ---------------------------------------------------------------------------
// Slutresultatet på kampkortet.
//
// Målene har ligget på kampdokumentet siden sæsonstart, men blev ikke vist
// nogen steder: pladsen mellem holdnavnene var en hardkodet streg. Kortet
// kunne altså på én gang sige "Ramt +6,0" og lade som om resultatet var ukendt.
// ---------------------------------------------------------------------------
describe('FootballTip — slutresultat på kampkortet', () => {
  const SPILLET = new Date('2026-08-01T16:00:00Z'); // før den frosne tid

  const spillede = (extra = {}) => ([
    {
      id: 'p1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: SPILLET,
      odds: { 1: 3.4, X: 6, 2: 1.8 }, result: '1', homeGoals: 3, awayGoals: 2, ...extra,
    },
  ]);

  it('viser scoren, når kampen er spillet', () => {
    setup({}, '/spil/sl', spillede());
    expect(screen.getByLabelText(/Slutresultat/)).toHaveTextContent('3 – 2');
  });

  it('nævner begge hold ved navn for skærmlæsere', () => {
    setup({}, '/spil/sl', spillede());
    // "3 – 2" alene oplæses uforudsigeligt; tallene skal knyttes til holdene.
    //
    // PUNKTUMMET ER VENDT BEVIDST. Etiketten sluttede før uden punktum. Da
    // halvlegsstillingen kom til, blev etiketten til to sætninger, og uden
    // punktum ville en skærmlæser løbe dem sammen: "…København 2 Ved pausen
    // stod den 1-1". Punktummet står derfor ALTID, også uden halvleg, så der
    // kun er én form at vedligeholde.
    expect(screen.getByLabelText('Slutresultat: AGF 3, F.C. København 2.')).toBeInTheDocument();
  });

  // ── Halvlegsstillingen ────────────────────────────────────────────────────
  // Den er en KVALIFIKATOR på scoren, ikke et nyt tal: den må aldrig kunne
  // forveksles med det resultat, point er afregnet efter.
  it('viser stillingen ved pausen under slutresultatet', () => {
    const { container } = setup({}, '/spil/sl', spillede({ halvlegHome: 1, halvlegAway: 1 }));
    const halvleg = container.querySelector('.match-card__halvleg');
    // INDHOLDET, ikke bare tilstedeværelsen: en test, der kun tjekker at
    // elementet findes, ville overleve at de to tal byttede plads eller blev
    // erstattet af slutresultatet.
    expect(halvleg).toHaveTextContent('ved pausen 1–1');
    // Og den må IKKE bære score-klassen: tripwiren nedenfor tæller den, og
    // den skal blive ved med at betyde "ét slutresultat på kortet".
    expect(container.querySelectorAll('.match-card__score')).toHaveLength(1);
  });

  it('fortæller skærmlæseren pausestillingen i samme etiket', () => {
    setup({}, '/spil/sl', spillede({ halvlegHome: 0, halvlegAway: 2 }));
    expect(screen.getByLabelText(
      'Slutresultat: AGF 3, F.C. København 2. Ved pausen stod den 0-2.',
    )).toBeInTheDocument();
  });

  it('viser en 0-0-pause — den er netop den mest interessante', () => {
    // `m.halvlegHome && …` ville skjule præcis den pause, der oftest adskiller
    // sig fra slutresultatet. Vagten skal være typeof, ikke sandhedsværdi.
    const { container } = setup({}, '/spil/sl', spillede({ halvlegHome: 0, halvlegAway: 0 }));
    expect(container.querySelector('.match-card__halvleg')).toHaveTextContent('ved pausen 0–0');
  });

  it('viser ingen pausestilling, når kilden ikke har den', () => {
    const { container } = setup({}, '/spil/sl', spillede());
    expect(container.querySelector('.match-card__halvleg')).toBeNull();
  });

  it('viser ingen pausestilling, hvis kun det ene tal findes', () => {
    const { container } = setup({}, '/spil/sl', spillede({ halvlegHome: 1 }));
    expect(container.querySelector('.match-card__halvleg')).toBeNull();
  });

  // ── Målscorere og tilskuertal ─────────────────────────────────────────────
  it('viser målscorere med minut, hold og oplægger', () => {
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [
        { hold: 'home', minut: 23, scorer: 'Anders And', oplaeg: 'Fedtmule' },
        { hold: 'away', minut: 90, scorer: 'Georg Gearløs' },
      ],
    }));
    const blok = container.querySelector('.match-card__maal');
    expect(blok).toHaveTextContent('23′ Anders And (AGF)');
    expect(blok).toHaveTextContent('opl. Fedtmule');
    expect(blok).toHaveTextContent('90′ Georg Gearløs (F.C. København)');
    // Og det, der IKKE må stå: appen dømmer ikke om et menneske i
    // vennekredsen. Ingen "du tippede", ingen "holdt til det 90.".
    expect(blok.textContent).not.toMatch(/du |dit |dine /i);
  });

  it('viser PRÆCIS én liste på en afgjort kamp med et efterladt liveMaal', () => {
    // Facit sletter liveMaal på serveren, men kortet må ikke afhænge af det:
    // gaten for live-listen er liveScore, som svarer null på facit.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ hold: 'home', minut: 23, scorer: 'Anders And' }],
      liveMaal: { maal: [{ hold: 'home', minut: 23, scorer: 'Anders And' }], annullerede: [], at: 1 },
      live: { home: 1, away: 0, status: 'anden', at: 1 },
    }));
    expect(container.querySelectorAll('.match-card__maal-liste')).toHaveLength(1);
    expect(container.querySelector('.match-card__maal')).not.toBeNull();
    expect(container.querySelector('.match-card__live-maal')).toBeNull();
  });

  it('lægger målene i EGEN blok, aldrig i meta-rækken', () => {
    // Meta-rækken er inline-flex UDEN wrap: et element mere dér klipper
    // venue-teksten. Samme fund som for xG-blokken.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ hold: 'home', minut: 5, scorer: 'A B' }],
    }));
    const blok = container.querySelector('.match-card__maal');
    expect(blok.closest('.match-card__meta')).toBeNull();
  });

  it('viser tilskuertallet med dansk tusindtalsseparator', () => {
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ hold: 'home', minut: 5, scorer: 'A B' }], tilskuere: 22975,
    }));
    expect(container.querySelector('.match-card__tilskuere')).toHaveTextContent('22.975 tilskuere');
  });

  it('viser INTET tilskuertal, når kilden manglede det', () => {
    // Kilden mangler det i 4 af 20 PL-kampe (målt). "0 tilskuere" ville være
    // en løgn med app-dækning.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ hold: 'home', minut: 5, scorer: 'A B' }],
    }));
    expect(container.querySelector('.match-card__tilskuere')).toBeNull();
  });

  it('viser ingen mål-blok på en kamp uden mål OG uden tilskuertal', () => {
    // En 0-0 skrives med en TOM målliste — blokken skal så forsvinde helt i
    // stedet for at stå med overskriften "Mål" og ingenting.
    const { container } = setup({}, '/spil/sl', spillede({ maal: [] }));
    expect(container.querySelector('.match-card__maal')).toBeNull();
  });

  it('viser stillingen EFTER hvert mål, ikke kun scorerne', () => {
    // Ejeren bad om resultatet med på hver begivenhed: listen skal kunne
    // læses som en kamp, der bevæger sig. Stillingen er UDLEDT på klienten
    // (maalRaekke.js), så den virker på de kampe, der allerede er hentet —
    // uden et nyt felt og uden en bagfyldning.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [
        { minut: 12, hold: 'home', scorer: 'Dreyer' },
        { minut: 40, hold: 'away', scorer: 'Bech' },
        { minut: 70, hold: 'home', scorer: 'Kadewere' },
      ],
    }));
    const tekst = container.querySelector('.match-card__maal').textContent;
    // ÉN POST PR. LINJE. Ejeren bad om linjeskift efter hver begivenhed: med
    // fem mål blev listen ellers til løbetekst, hvor stillingerne lå spredt
    // midt inde i linjerne.
    //
    // SELVE LINJESKIFTET ER CSS (display: block), og det kan jsdom ikke se —
    // det skal bekræftes i produktion. Det, testen KAN binde, er de to ting,
    // der gjorde løbeteksten: at hvert mål er sit eget element, og at
    // "·"-separatoren mellem dem er væk. Første udgave af denne assertion
    // sammenlignede et elements klasse med sig selv og kunne ikke fejle.
    expect(container.querySelectorAll('.match-card__maal-post')).toHaveLength(3);
    expect(tekst).not.toContain('·');
    // DOM-FORÆLDRESKABET, som CSS'en afhænger af: venstrestillingen sidder på
    // `.match-card__maal-liste`, så både labelen og posterne SKAL være dens
    // børn. Er labelen en søskende, står den et andet sted end kolonnen — og
    // dét kan jsdom faktisk se, modsat selve linjeskiftet.
    const liste = container.querySelector('.match-card__maal-liste');
    expect(liste.querySelector(':scope > .match-card__maal-label')).not.toBeNull();
    expect(liste.querySelectorAll(':scope > .match-card__maal-post')).toHaveLength(3);
    // Indholdet, ikke bare "noget blev vist": rækken SKAL være 1-0, 1-1, 2-1.
    expect([...container.querySelectorAll('.match-card__maal-stilling')]
      .map((e) => e.textContent)).toEqual(['1–0', '1–1', '2–1']);
    expect(tekst).toContain('Dreyer');
    expect(tekst).toContain('12′');
  });

  it('stillingen følger MINUTTET, også når målene ligger i uorden', () => {
    // Den fejl, en udledt stilling kan lave: arver den dokumentets
    // rækkefølge, bliver hver mellemstilling forkert, mens slutresultatet
    // stadig ser rigtigt ud — altså en fejl, totalen ikke afslører.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [
        { minut: 70, hold: 'home', scorer: 'Kadewere' },
        { minut: 12, hold: 'home', scorer: 'Dreyer' },
        { minut: 40, hold: 'away', scorer: 'Bech' },
      ],
    }));
    expect([...container.querySelectorAll('.match-card__maal-stilling')]
      .map((e) => e.textContent)).toEqual(['1–0', '1–1', '2–1']);
  });

  it('viser SCORERENS EGET hold ved et selvmål — ikke det, målet gavner', () => {
    // Ejer-rapport på den første udgave: den skrev modtageren i parentes og
    // hængte "selvmål" på til sidst. Modtageren står ALLEREDE to centimeter
    // til venstre — "1–0" siger, at hjemmeholdet fik målet — så parentesen
    // brugte sin plads på en gentagelse og lod det eneste, der manglede,
    // blive ude.
    //
    // Kampen er AGF (hjemme) mod F.C. København (ude). Et selvmål, der giver
    // hjemmeholdet målet, er scoret af en UDEbane-spiller.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ minut: 8, hold: 'home', scorer: 'Victor Lindelof', selvmaal: true }],
    }));
    const post = container.querySelector('.match-card__maal-post').textContent;
    expect(post).toContain('(F.C. København)');
    // …og dét, der IKKE må stå: modtagerens navn. En grøn suite beviser ikke,
    // at gentagelsen er væk.
    expect(post).not.toContain('(AGF)');
    // ORDET bliver — uden det ligner "1–0 … (F.C. København)" en fejl. Og
    // farven må ikke bære betydningen alene.
    expect(container.querySelector('.match-card__selvmaal')).toHaveTextContent('selvmål');
  });

  it('et ALMINDELIGT mål viser stadig scorerens eget hold', () => {
    // Den anden halvdel af vendingen: for et normalt mål ER modtageren og
    // scorerens hold det samme, og dét må ikke gå tabt.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ minut: 8, hold: 'home', scorer: 'Dreyer', selvmaal: false }],
    }));
    const post = container.querySelector('.match-card__maal-post').textContent;
    expect(post).toContain('(AGF)');
    expect(post).not.toContain('(F.C. København)');
  });

  it('vender også den anden vej — selvmål, der giver UDEholdet målet', () => {
    // Alle fire felter i sandhedstabellen skal bindes. Min første udgave var
    // et XOR-udtryk med en glemt negation og var omvendt i alle fire.
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ minut: 8, hold: 'away', scorer: 'Selvmaal Hansen', selvmaal: true }],
    }));
    const post = container.querySelector('.match-card__maal-post').textContent;
    expect(post).toContain('(AGF)');
    expect(post).not.toContain('(F.C. København)');
  });

  it('mærker IKKE et almindeligt mål', () => {
    const { container } = setup({}, '/spil/sl', spillede({
      maal: [{ minut: 8, hold: 'home', scorer: 'Dreyer', selvmaal: false }],
    }));
    expect(container.querySelector('.match-card__selvmaal')).toBeNull();
    expect(container.querySelector('.match-card__maal').textContent).not.toContain('selvmål');
  });

  it('viser tilskuertallet på en 0-0-kamp — det afhænger ikke af mål', () => {
    // VENDT BEVIDST. Første udgave gatede hele blokken på `maal.length > 0`,
    // så en målløs kamp aldrig viste tilskuertallet, og testen ovenfor
    // FASTFRØS den fejl uden at nævne den (Test Managers fund). To gates nu.
    const { container } = setup({}, '/spil/sl', spillede({ maal: [], tilskuere: 6111 }));
    expect(container.querySelector('.match-card__tilskuere')).toHaveTextContent('6.111 tilskuere');
    // …men uden overskriften "Mål", for der er ingen.
    expect(container.querySelector('.match-card__maal-label')).toBeNull();
  });

  it('viser 0-0 i stedet for at skjule kampen', () => {
    setup({}, '/spil/sl', spillede({ result: 'X', homeGoals: 0, awayGoals: 0 }));
    expect(screen.getByLabelText(/Slutresultat/)).toHaveTextContent('0 – 0');
  });

  it('beholder stregen på en kamp, der ikke er spillet', () => {
    const { container } = setup();   // MATCHES ligger alle i fremtiden
    expect(screen.queryByLabelText(/Slutresultat/)).toBeNull();
    expect(container.querySelectorAll('.match-card__dash').length).toBeGreaterThan(0);
  });

  it('beholder stregen, når facit er sat men målene mangler', () => {
    // Kan ikke opstå fremadrettet (synken skriver dem sammen), men et gammelt
    // dokument må vise en streg frem for "NaN – NaN".
    setup({}, '/spil/sl', [{
      id: 'p2', round: 1, home: 'AGF', away: 'F.C. København', kickoff: SPILLET,
      odds: null, result: '1',
    }]);
    expect(screen.queryByLabelText(/Slutresultat/)).toBeNull();
  });

  it('markerer det udfald, der faktisk blev til noget', () => {
    const { container } = setup({}, '/spil/sl', spillede());
    const vundet = container.querySelectorAll('.pick--won');
    expect(vundet).toHaveLength(1);              // præcis ét udfald pr. kamp
    expect(vundet[0]).toHaveTextContent('1');    // hjemmesejr 3-2
  });

  // Klassen bærer CSS'en i theme.css. Uden en assertion kan stilarten dø
  // ubemærket, og scoren ville se ud som den streg, den erstattede.
  it('scoren bærer sin egen klasse (så CSS\'en ikke kan dø ubemærket)', () => {
    const { container } = setup({}, '/spil/sl', spillede());
    expect(container.querySelectorAll('.match-card__score')).toHaveLength(1);
    expect(container.querySelectorAll('.match-card__dash')).toHaveLength(0);
  });

  it('en afgjort kamp lover ikke længere point for at gætte rigtigt', () => {
    setup({}, '/spil/sl', spillede());
    const vinder = screen.getByTitle('1 blev udfaldet');
    expect(vinder).toBeInTheDocument();
    // De to tabende udfald beholder deres odds-tekst; kun vinderen skifter.
    expect(screen.getAllByTitle(/point hvis rigtigt/)).toHaveLength(2);
    expect(vinder.title).not.toMatch(/hvis rigtigt/);
    // TEKSTEN SKAL BINDES, ikke bare tælles. Med træf-bonussen på 0 må der
    // ikke stå "+ 0 for at ramme" — og sættes skruen igen, skal tooltip'et
    // følge med. En ren optælling ville lyse grønt i begge tilfælde.
    for (const el of screen.getAllByTitle(/point hvis rigtigt/)) {
      expect(el.title).not.toMatch(/\+ 0 for at ramme/);
      expect(el.title).toMatch(TRAEF_BONUS > 0 ? /\+ \d/ : /kampens odds/);
    }
  });

  it('markerer intet udfald, før kampen er afgjort', () => {
    const { container } = setup();
    expect(container.querySelectorAll('.pick--won')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Levende stilling på kampkortet.
//
// Den vigtigste risiko er ikke teknisk: forveksler man en LEVENDE 1-0 med et
// ENDELIGT 1-0, tror man kampen er slut og lukker siden. Derfor tre
// uafhængige kanaler — pillen, teksten under tallet, og oplæsningen.
// ---------------------------------------------------------------------------
describe('FootballTip — kampen er i gang', () => {
  const NU = Date.parse('2026-08-02T08:00:00Z');   // samme frosne tid som ovenfor
  const IGANG = new Date(NU - 40 * 60000);

  const kampe = (live, extra = {}) => ([{
    id: 'L1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: IGANG,
    odds: { 1: 3.4, X: 6, 2: 1.8 }, result: null, live, ...extra,
  }]);
  const frisk = { liveHeartbeatAt: NU - 30_000 };
  const LIVE = { home: 1, away: 0, status: 'anden', statusRaw: '2nd half', at: NU - 10 * 60000 };

  it('viser den levende stilling', () => {
    setup(frisk, '/spil/sl', kampe(LIVE));
    expect(screen.getByLabelText(/Stillingen lige nu/)).toHaveTextContent('1 – 0');
  });

  it('siger DIREKTE med halvleg i stedet for "Låst"', () => {
    setup(frisk, '/spil/sl', kampe(LIVE));
    expect(screen.getByText(/DIREKTE · 2\. halvleg/)).toBeInTheDocument();
    expect(screen.queryByText('Låst')).toBeNull();
  });

  // Den afgørende forskel: en levende stilling må ikke oplæses som et facit.
  it('oplæses som en stilling under en kamp — ikke som et slutresultat', () => {
    setup(frisk, '/spil/sl', kampe(LIVE));
    expect(screen.queryByLabelText(/Slutresultat/)).toBeNull();
    const m = screen.getByLabelText(/Stillingen lige nu/);
    expect(m.getAttribute('aria-label')).toMatch(/AGF 1, F\.C\. København 0/);
    expect(m.getAttribute('aria-label')).toMatch(/Kampen er i gang, 2\. halvleg/);
  });

  // De fire klasser bærer hele den visuelle skelnen mellem levende og endelig.
  // Uden assertions kunne CSS'en dø ubemærket, og så stod en levende stilling
  // og lignede et facit.
  it('bærer sine egne klasser, så stilarten ikke kan dø ubemærket', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE));
    expect(container.querySelectorAll('.live-pill')).toHaveLength(1);
    expect(container.querySelectorAll('.live-pill__prik')).toHaveLength(1);
    expect(container.querySelectorAll('.match-card__score--live')).toHaveLength(1);
    expect(container.querySelectorAll('.match-card__score--doed')).toHaveLength(0);
    expect(container.querySelectorAll('.match-card__dash')).toHaveLength(0);
  });

  it('dæmper BÅDE pillen og tallet, når opdateringen er stoppet', () => {
    const { container } = setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(LIVE));
    expect(container.querySelectorAll('.live-pill--doed')).toHaveLength(1);
    expect(container.querySelectorAll('.match-card__score--doed')).toHaveLength(1);
    expect(container.querySelectorAll('.live-pill__prik')).toHaveLength(0); // ingen puls, ingen prik
  });

  // ── Målscorere, mens kampen spilles (opgave #78) ─────────────────────────
  const LIVE_MAAL = {
    maal: [{ hold: 'home', minut: 23, scorer: 'Anders And', oplaeg: 'Fedtmule', selvmaal: false }],
    annullerede: [],
    at: NU - 60000,
  };

  it('viser målene under den levende stilling — med stilling, minut, scorer og hold', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE, { liveMaal: LIVE_MAAL }));
    const blok = container.querySelector('.match-card__live-maal');
    expect(blok).not.toBeNull();
    expect(blok).toHaveTextContent('Mål indtil videre');
    expect(blok).toHaveTextContent('1–0 23′ Anders And (AGF)');
    expect(blok).toHaveTextContent('opl. Fedtmule');
    // ALDRIG facit-listens basisklasse: kortets øvrige tests skelner de to.
    expect(container.querySelector('.match-card__maal')).toBeNull();
    expect(container.querySelectorAll('.match-card__maal-liste')).toHaveLength(1);
    // Frisk og indhentet: ikke dæmpet.
    expect(container.querySelector('.match-card__live-maal--doed')).toBeNull();
    // Ingen dom om et menneske — heller ikke live.
    expect(blok.textContent).not.toMatch(/du |dit |dine /i);
  });

  it('oplæses som "indtil videre" med egen label — ikke oveni stillingens', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE, { liveMaal: LIVE_MAAL }));
    const blok = container.querySelector('.match-card__live-maal');
    expect(blok.getAttribute('aria-label')).toBe('Målscorere indtil videre: 23. minut Anders And, AGF.');
    expect(screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label')).not.toMatch(/Anders And/);
  });

  it('et annulleret mål bliver stående — overstreget, mærket, og UDEN stilling', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE, {
      liveMaal: { ...LIVE_MAAL, annullerede: [{ hold: 'away', minut: 40, scorer: 'Georg Gearløs' }] },
    }));
    const poster = container.querySelectorAll('.match-card__live-maal .match-card__maal-post');
    expect(poster).toHaveLength(2);
    const ann = poster[1];
    expect(ann.classList.contains('match-card__maal-post--annulleret')).toBe(true);
    expect(ann).toHaveTextContent('40′ Georg Gearløs (F.C. København) annulleret (VAR)');
    expect(ann.querySelector('.match-card__maal-stilling')).toBeNull();
    // Det tællende mål har sin stilling, og den er UPÅVIRKET af annulleringen.
    expect(poster[0].querySelector('.match-card__maal-stilling')).toHaveTextContent('1–0');
    expect(container.querySelector('.match-card__live-maal').getAttribute('aria-label'))
      .toContain('40. minut Georg Gearløs, F.C. København, annulleret af VAR');
  });

  it('kun et annulleret mål (0-0) er stadig en liste', () => {
    const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, home: 0 }, {
      liveMaal: { maal: [], annullerede: [{ hold: 'away', minut: 40, scorer: 'Georg Gearløs' }] },
    }));
    expect(container.querySelector('.match-card__live-maal')).toHaveTextContent('annulleret (VAR)');
    expect(container.querySelector('.match-card__live-maal--doed')).toBeNull();
  });

  it('dæmpes, når listen halter efter stillingen', () => {
    // Stillingen siger 2–0, listen kender ét mål: kilden er et minut bagud.
    const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, home: 2 }, { liveMaal: LIVE_MAAL }));
    expect(container.querySelector('.match-card__live-maal--doed')).not.toBeNull();
    expect(container.querySelector('.match-card__live-maal').getAttribute('aria-label'))
      .toContain('Listen er ikke nået frem til stillingen endnu.');
  });

  it('dæmpes, når kampen er slut', () => {
    const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }, { liveMaal: LIVE_MAAL }));
    expect(container.querySelector('.match-card__live-maal--doed')).not.toBeNull();
    expect(container.querySelector('.match-card__live-maal').getAttribute('aria-label')).toContain('Kampen er slut.');
  });

  it('dæmpes, når opdateringen er afbrudt', () => {
    const { container } = setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(LIVE, { liveMaal: LIVE_MAAL }));
    expect(container.querySelector('.match-card__live-maal--doed')).not.toBeNull();
    expect(container.querySelector('.match-card__live-maal').getAttribute('aria-label')).toContain('Opdateringen er afbrudt.');
  });

  it('et selvmål i live-listen nævner scorerens EGET hold — i listen og i oplæsningen', () => {
    // AGF fører 1–0 på et selvmål af en FCK-spiller: målet står på home,
    // men spilleren er F.C. Københavns. Oplæsningen havde sin egen kopi af
    // den vending, og den var udækket (Test Managers fund).
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE, {
      liveMaal: { maal: [{ hold: 'home', minut: 10, scorer: 'Selvmaal Hansen', selvmaal: true }], annullerede: [], at: NU },
    }));
    const blok = container.querySelector('.match-card__live-maal');
    expect(blok).toHaveTextContent('1–0 10′ Selvmaal Hansen (F.C. København) selvmål');
    expect(blok.getAttribute('aria-label')).toBe('Målscorere indtil videre: 10. minut Selvmaal Hansen, F.C. København, selvmål.');
    expect(blok.getAttribute('aria-label')).not.toContain('AGF');
  });

  it('viser INGEN live-liste uden liveMaal', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE));
    expect(container.querySelector('.match-card__live-maal')).toBeNull();
  });

  it('viser INGEN live-liste ved tomme lister', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE, { liveMaal: { maal: [], annullerede: [] } }));
    expect(container.querySelector('.match-card__live-maal')).toBeNull();
  });

  // Klokkeslættet er den tredje kanal. Bundet til sit eget element, ikke til
  // en løs tekstsøgning, så en tom streng ikke kan snige sig forbi.
  it('viser klokkeslættet for seneste opdatering under tallet', () => {
    const { container } = setup({ liveHeartbeatAt: Date.parse('2026-08-02T08:00:00Z') - 60_000 },
      '/spil/sl', kampe(LIVE));
    const note = container.querySelector('.match-card__score-note');
    expect(note).not.toBeNull();
    expect(note.textContent).toMatch(/^\d{2}[.:]\d{2}$/);   // fx "09.59"
  });

  it('sætter "sidst" foran klokkeslættet, når opdateringen er stoppet', () => {
    const { container } = setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(LIVE));
    expect(container.querySelector('.match-card__score-note').textContent).toMatch(/^sidst \d{2}[.:]\d{2}$/);
  });

  // KAMPURET (ejeren 3/12 2026): kildens minut, skrevet med pulsen på
  // spil-dokumentet (game.liveUr), står under tallet i stedet for klokkeslættet.
  const note = (c) => c.querySelector('.match-card__score-note').textContent;
  const PL_UR = { ...frisk, sync: { provider: 'pulselive' } };
  it('viser kampens minut under tallet, når kilden har et — og siger det i oplæsningen', () => {
    const { container } = setup({ ...PL_UR, liveUr: [{ id: 'L1', minut: 72 }] }, '/spil/pl', kampe(LIVE));
    expect(note(container)).toBe('72′');
    expect(note(container)).not.toMatch(/\d{2}[.:]\d{2}/);
    expect(screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label'))
      .toContain('Kampen er i gang, 2. halvleg, 72. minut.');
  });

  it('tillægstid står som «90+3′» — og i første halvleg «45+2′»', () => {
    const { container, unmount } = setup({ ...PL_UR, liveUr: [{ id: 'L1', minut: 93 }] }, '/spil/pl', kampe(LIVE));
    expect(note(container)).toBe('90+3′');
    unmount();
    const r2 = setup({ ...PL_UR, liveUr: [{ id: 'L1', minut: 47 }] }, '/spil/pl',
      kampe({ ...LIVE, status: 'foerste', statusRaw: 'FirstHalf' }));
    expect(note(r2.container)).toBe('45+2′');
  });

  it('en forældet puls viser ALDRIG et minut — kun «sidst» og klokkeslættet', () => {
    const { container } = setup({ ...PL_UR, liveHeartbeatAt: NU - 30 * 60000, liveUr: [{ id: 'L1', minut: 72 }] }, '/spil/pl', kampe(LIVE));
    expect(note(container)).toMatch(/^sidst \d{2}[.:]\d{2}$/);
    expect(note(container)).not.toContain('′');
  });

  it('intet minut for netop denne kamp → klokkeslættet som før', () => {
    const { container } = setup({ ...PL_UR, liveUr: [{ id: 'ANDEN', minut: 72 }] }, '/spil/pl', kampe(LIVE));
    expect(note(container)).toMatch(/^\d{2}[.:]\d{2}$/);
  });

  // QC: ejeren ville have kampens tid, ikke klokken — også i pausen.
  // Samme ord som dame-EM's kampur («ved pausen»): pillen siger allerede «Pause».
  it('i pausen står «ved pausen» under tallet, ikke klokkeslættet — og intet minut i oplæsningen', () => {
    const { container } = setup({ ...PL_UR, liveUr: [{ id: 'L1', minut: 45 }] }, '/spil/pl', kampe({ ...LIVE, status: 'pause', statusRaw: 'HalfTime' }));
    expect(note(container)).toBe('ved pausen');
    expect(screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label')).not.toMatch(/minut/);
  });

  it('oplæsningen siger tillægstid som «45 plus 2. minut»', () => {
    setup({ ...PL_UR, liveUr: [{ id: 'L1', minut: 47 }] }, '/spil/pl', kampe({ ...LIVE, status: 'foerste', statusRaw: 'FirstHalf' }));
    expect(screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label')).toContain('1. halvleg, 45 plus 2. minut.');
  });

  // KAMPUR OG SIDSTE MÅL (ejerens ønske 3/12 2026, dame-EM via EHF). Kortet er
  // data-drevet: kun en kilde, der sender `minut`, får uret. SL/PL får deres
  // minut ad en anden vej (game.liveUr, testene ovenfor); uden liveUr og uden
  // nøglen står klokkeslættet uændret.
  describe('kampur og sidste mål', () => {
    const MAAL = { navn: 'Matea Šošo', side: 'away', minut: 52, home: 1, away: 0 };
    const UR = { ...LIVE, minut: 53, sidsteMaal: null };
    const note = (c) => c.querySelector('.match-card__score-note').textContent;

    it('viser kampminuttet i stedet for klokkeslættet — og intet klokkeslæt', () => {
      const { container } = setup(frisk, '/spil/sl', kampe(UR));
      expect(note(container)).toBe('53′');
      expect(note(container)).not.toMatch(/\d{2}[.:]\d{2}/);
      const label = screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label');
      expect(label).toContain('Kampen er i gang, 2. halvleg, 53. minut.');
      // Oplæsningen beholder opdateringens klokkeslæt: det er dén, der siger, om noget halter.
      expect(label).toMatch(/Opdateret \d{2}[.:]\d{2}\./);
    });
    it('i pausen: «ved pausen», ikke «pause» (pillen siger det) og intet minut', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, status: 'pause', minut: null }));
      expect(note(container)).toBe('ved pausen');
    });
    it('forældet: klokkeslættet for seneste opdatering — ALDRIG «sidst 53′» (QC B3)', () => {
      const { container } = setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(UR));
      expect(note(container)).toMatch(/^sidst \d{2}[.:]\d{2}$/);
      expect(note(container)).not.toContain('′');
    });
    // VENDT BEVIDST (PR #260): SL/PL HAR nu et ur (game.liveUr) og siger
    // «ved pausen» (testen «i pausen står «ved pausen»» ovenfor). Tilbage står
    // kilden UDEN ur — her et spil uden provider.
    it('kilde UDEN ur i pausen: klokkeslættet, aldrig «ved pausen» (kun ur-kilder får den tekst)', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'pause' }));
      expect(note(container)).toMatch(/^\d{2}[.:]\d{2}$/);
      expect(note(container)).not.toContain('pausen');
    });
    it('afbrudt kamp: ingen minut under tallet — klokkeslættet i stedet', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, status: 'afbrudt' }));
      expect(note(container)).not.toContain('′');
      expect(note(container)).toMatch(/^\d{2}[.:]\d{2}$/);
    });
    it('forældet: oplæsningen nævner heller ikke minuttet', () => {
      setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(UR));
      expect(screen.getByLabelText(/Stillingen lige nu/).getAttribute('aria-label')).not.toMatch(/minut/);
    });
    it('slut: «ved slutfløjt», ikke minuttet', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, status: 'slut', minut: 60 }));
      expect(note(container)).toBe('ved slutfløjt');
    });
    it('kilde med ur, men uret kan ikke læses: klokkeslættet som før', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, minut: null }));
      expect(note(container)).toMatch(/^\d{2}[.:]\d{2}$/);
    });

    it('sidste mål: minut, navn og SCORERENS hold med navn — ingen kode', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, home: 1, away: 0, sidsteMaal: { ...MAAL, side: 'home' } }));
      const linje = screen.getByTestId('sidste-maal');
      expect(linje).toHaveTextContent('Sidste mål52′ Matea Šošo (AGF)');
      expect(linje.getAttribute('aria-label')).toBe('Sidste mål: Matea Šošo, AGF, i 52. minut.');
      expect(linje).not.toHaveTextContent('F.C. København');
      // Navnet er isoleret i <bdi>, så retningstegn ikke kan vende holdet (Security g).
      expect(linje.querySelector('bdi').textContent).toBe('Matea Šošo');
      expect(linje.className).not.toContain('--doed');
      expect(container.querySelectorAll('.match-card__live-maal')).toHaveLength(1);
    });
    it('LØB fra 3 i træk: «Holdet har scoret N i træk · seneste Navn M′» — og ikke den korte form', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL, loeb: 4 } }));
      const linje = screen.getByTestId('sidste-maal');
      expect(linje).toHaveTextContent('F.C. København har scoret 4 i træk · seneste Matea Šošo 52′');
      expect(linje).not.toHaveTextContent('Sidste mål');
      expect(linje).not.toHaveTextContent('AGF');
      expect(linje.getAttribute('aria-label')).toBe('F.C. København har scoret 4 mål i træk. Seneste: Matea Šošo i 52. minut.');
      expect(linje.querySelector('bdi').textContent).toBe('Matea Šošo');
      // «4 i træk» må ikke brydes midt i på en telefon (jsdom har intet layout,
      // så stilen asserteres direkte — QC og Test Manager).
      expect(screen.getByText('4 i træk').style.whiteSpace).toBe('nowrap');
      // Oplæsningen står i aria-label: den synlige tekst skal være skjult for skærmlæsere (ellers læses løbet to gange).
      expect(linje.querySelector('.match-card__maal-liste').getAttribute('aria-hidden')).toBe('true');
      expect(container.querySelectorAll('.match-card__live-maal')).toHaveLength(1);
    });
    it('løbet på hjemmeholdet nævner hjemmeholdet', () => {
      setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL, side: 'home', loeb: 3 } }));
      expect(screen.getByTestId('sidste-maal')).toHaveTextContent('AGF har scoret 3 i træk · seneste Matea Šošo 52′');
    });
    it('under 3 i træk (og uden løb): den korte form — grænsen er bogstavelig', () => {
      for (const loeb of [2, 1, null, undefined]) {
        const r = setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL, loeb } }));
        expect(r.getByTestId('sidste-maal')).toHaveTextContent('Sidste mål52′ Matea Šošo (F.C. København)');
        expect(r.getByTestId('sidste-maal')).not.toHaveTextContent('i træk');
        r.unmount();
      }
    });
    it('løbet dæmpes ved slutfløjt som linjen', () => {
      setup(frisk, '/spil/sl', kampe({ ...UR, status: 'slut', sidsteMaal: { ...MAAL, loeb: 5 } }));
      expect(screen.getByTestId('sidste-maal').className).toContain('match-card__live-maal--doed');
      expect(screen.getByTestId('sidste-maal')).toHaveTextContent('har scoret 5 i træk');
    });
    it('sidste mål for udeholdet nævner udeholdet', () => {
      setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL } }));
      expect(screen.getByTestId('sidste-maal')).toHaveTextContent('(F.C. København)');
      expect(screen.getByTestId('sidste-maal')).not.toHaveTextContent('AGF');
    });
    it('passer målets stilling ikke på tallet, vises INGEN linje (en forkert «sidste» er ikke sand dæmpet)', () => {
      setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL, home: 0, away: 1 } }));
      expect(screen.queryByTestId('sidste-maal')).toBeNull();
    });
    it('dæmpes ved slutfløjt og forældet — står i pausen', () => {
      const a = setup(frisk, '/spil/sl', kampe({ ...UR, status: 'slut', sidsteMaal: { ...MAAL } }));
      expect(a.getByTestId('sidste-maal').className).toContain('match-card__live-maal--doed');
      a.unmount();
      const b = setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL } }));
      expect(b.getByTestId('sidste-maal').className).toContain('match-card__live-maal--doed');
      b.unmount();
      const c = setup(frisk, '/spil/sl', kampe({ ...UR, status: 'pause', minut: null, sidsteMaal: { ...MAAL } }));
      expect(c.getByTestId('sidste-maal').className).not.toContain('--doed');
    });
    it('står der en målliste (liveMaal), vises sidste-mål-linjen IKKE — aldrig to målvisninger', () => {
      const { container } = setup(frisk, '/spil/sl', kampe({ ...UR, sidsteMaal: { ...MAAL } }, {
        liveMaal: { maal: [{ hold: 'home', minut: 10, scorer: 'Hansen' }], annullerede: [], at: NU },
      }));
      expect(screen.queryByTestId('sidste-maal')).toBeNull();
      expect(container.querySelectorAll('.match-card__live-maal')).toHaveLength(1);
    });
  });

  // Panelet vælger kampen ÉN gang ved montering. Tipper man sin første kamp,
  // mens panelet står åbent, gik listen fra tom til fyldt uden at valget fulgte
  // med — og <select> viste den første kamp, mens state stadig var tom. Så
  // påstod boksen "Odds er ikke lagt ind på kampen endnu", selv om oddsene stod
  // på knapperne lige ovenover, og knappen var død. Man kunne ikke sætte Chancen.
  it('vælger kampen, når man tipper sin FØRSTE kamp med panelet åbent', () => {
    const medOdds = [
      { id: 'm1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF, odds: { 1: 2.2, X: 4.1, 2: 3.4 }, result: null },
    ];
    // En FUNKTION, ikke en konstant: genbruger man samme element-reference i
    // render og rerender, springer React gentegningen over, og testen måler
    // ingenting.
    const tree = () => (
      <MemoryRouter initialEntries={['/spil/sl']}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY }}
                me={{ uid: 'me', totalPoints: 100 }}
                matches={medOdds}
              />
            )}
          />
        </Routes>
      </MemoryRouter>
    );

    mockBets.mockReturnValue({ betsByMatch: {}, loading: false });
    const { rerender } = render(tree());
    expect(screen.getByText(/Tip mindst én kamp i runden først/)).toBeInTheDocument();

    // Brugeren tipper kampen — panelet står stadig åbent.
    mockBets.mockReturnValue({ betsByMatch: { m1: { matchId: 'm1', pick: '1' } }, loading: false });
    rerender(tree());

    expect(screen.queryByText(/Odds er ikke lagt ind/)).toBeNull();
    // Det, der faktisk blokerede: knappen var deaktiveret, fordi `pick` blev
    // undefined sammen med kampen. Man kunne se panelet og ikke bruge det.
    expect(screen.getByRole('button', { name: /Aktivér Chancen/ })).toBeEnabled();
  });

  // Live har forrang over Chancen-pillen: chance-kampen er den, man følger tættest.
  it('lader live vinde over Chancen-pillen', () => {
    // Chancen kommer fra TIPPET, ikke fra spillet — og chance-kampen er
    // netop den, man følger tættest, så den må ikke miste sin live-markering.
    mockBets.mockReturnValue({
      betsByMatch: { L1: { pick: '1', chanceStake: 10 } }, loading: false,
    });
    const { container } = setup(frisk, '/spil/sl', kampe(LIVE));
    expect(screen.getByText(/DIREKTE/)).toBeInTheDocument();
    // Kun pillen PÅ KORTET — "Chancen" står også som overskrift i panelet nedenfor.
    expect(container.querySelectorAll('.match-card .chance-pill')).toHaveLength(0);
    expect(container.querySelectorAll('.match-card .live-pill')).toHaveLength(1);
  });

  it('siger "Afbrudt" i stedet for DIREKTE, når kampen er afbrudt', () => {
    setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'afbrudt' }));
    expect(screen.getByText('Afbrudt')).toBeInTheDocument();
    expect(screen.queryByText(/DIREKTE/)).toBeNull();
  });

  // REGRESSIONEN. Første udgave slettede live-feltet ved slutfløjt, og så stod
  // kortet med en streg, mens brugeren stadig troede, kampen var i gang.
  // Tallet SKAL blive stående, indtil facit lander.
  it('beholder stillingen og siger "Slut · afventer facit"', () => {
    setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    expect(screen.getByText(/Slut · afventer facit/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Stillingen ved slutfløjt/)).toHaveTextContent('1 – 0');
    expect(screen.queryByText(/DIREKTE/)).toBeNull();
  });

  // Uden disse assertions kan man fjerne HELE den visuelle forskel på "slut"
  // og "i gang", og alle tests bliver grønne: teksten ville sige "Slut", mens
  // den pulserende røde direkte-prik stod ved siden af, og tallet stod i
  // levende rød. Mutationstesten fandt præcis det hul.
  it('dæmper BÅDE pillen og tallet på en sluttet kamp — og viser ingen levende prik', () => {
    const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    expect(container.querySelectorAll('.live-pill--doed')).toHaveLength(1);
    expect(container.querySelectorAll('.match-card__score--doed')).toHaveLength(1);
    expect(container.querySelectorAll('.live-pill__prik')).toHaveLength(0);
  });

  // ⏸ er "noget er galt". Slutfløjt er ikke en fejl, og må ikke se ud som en.
  it('bruger målflaget, ikke pause-tegnet, når kampen er slut', () => {
    setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    expect(screen.getByText(/🏁/)).toBeInTheDocument();
    expect(screen.queryByText(/⏸/)).toBeNull();
  });

  it('skriver "ved slutfløjt" under tallet i stedet for et klokkeslæt', () => {
    const { container } = setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    expect(container.querySelector('.match-card__score-note').textContent).toBe('ved slutfløjt');
  });

  // Skærmlæseren er den eneste, der ikke kan se pillen. Uden det her mister
  // den helt beskeden om, at tallet er foreløbigt.
  it('oplæser en sluttet kamp som slut — uden at love en opdatering', () => {
    setup(frisk, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    const m = screen.getByLabelText(/Stillingen ved slutfløjt/);
    expect(m.getAttribute('aria-label')).toContain('Kampen er slut, det officielle resultat er ikke nået frem endnu.');
    expect(m.getAttribute('aria-label')).not.toMatch(/Opdateret|Opdateringen er afbrudt/);
  });

  // "Opdatering afbrudt" ville være en løgn på en sluttet kamp: synken fejler
  // ikke, den venter på resultatet. Derfor går `sluttet` forrest.
  it('siger ikke "Opdatering afbrudt" på en kamp, der er slut', () => {
    // Pulsen er gammel — uden forrangen ville kortet melde afbrudt opdatering.
    setup({ liveHeartbeatAt: NU - 60 * 60_000 }, '/spil/sl', kampe({ ...LIVE, status: 'slut' }));
    expect(screen.getByText(/Slut · afventer facit/)).toBeInTheDocument();
    expect(screen.queryByText(/Opdatering afbrudt/)).toBeNull();
  });

  // Vi sletter aldrig stillingen — vi siger, hvornår den sidst blev set.
  it('dæmper i stedet for at lyve, når opdateringen er stoppet', () => {
    setup({ liveHeartbeatAt: NU - 30 * 60000 }, '/spil/sl', kampe(LIVE));
    expect(screen.getByText(/Opdatering afbrudt/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Stillingen lige nu/)).toHaveTextContent('1 – 0');
  });

  // Uden et eget ur ville forbeholdet aldrig komme frem: gentegningerne under
  // en kamp kommer fra pulsen, og stopper synken, stopper pulsen med den.
  // Kortet ville fryse på "DIREKTE" i præcis det tilfælde, forbeholdet
  // findes for. Her gives INGEN nye props — kortet skal selv opdage det.
  it('bliver forældet af sig selv, når pulsen holder op', async () => {
    setup({ liveHeartbeatAt: NU - 60_000 }, '/spil/sl', kampe(LIVE));
    expect(screen.getByText(/DIREKTE/)).toBeInTheDocument();

    await act(async () => { vi.advanceTimersByTime(6 * 60_000); });

    expect(screen.getByText(/Opdatering afbrudt/)).toBeInTheDocument();
    expect(screen.queryByText(/DIREKTE/)).toBeNull();
  });

  // Uret må kun køre, mens der faktisk er noget at følge — ellers gentegner
  // hver eneste tip-side hvert halve minut resten af sæsonen.
  it('sætter kun et ur, når en kamp faktisk er i gang', () => {
    const { unmount } = setup(frisk, '/spil/sl', kampe(null));
    expect(vi.getTimerCount()).toBe(0);
    unmount();

    setup(frisk, '/spil/sl', kampe(LIVE));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('bliver IKKE forældet, mens pulsen stadig er frisk', async () => {
    setup({ liveHeartbeatAt: NU - 60_000 }, '/spil/sl', kampe(LIVE));
    await act(async () => { vi.advanceTimersByTime(2 * 60_000); });
    expect(screen.getByText(/DIREKTE/)).toBeInTheDocument();
  });

  it('viser stregen igen, når kampen hverken er i gang eller spillet', () => {
    const { container } = setup(frisk, '/spil/sl', kampe(null));
    expect(screen.queryByLabelText(/Stillingen lige nu/)).toBeNull();
    expect(container.querySelectorAll('.match-card__dash').length).toBeGreaterThan(0);
  });

  it('viser slutresultatet, ikke live, når kampen er afgjort', () => {
    setup(frisk, '/spil/sl', kampe(LIVE, { result: '1', homeGoals: 3, awayGoals: 2 }));
    expect(screen.getByLabelText(/Slutresultat/)).toHaveTextContent('3 – 2');
    expect(screen.queryByText(/DIREKTE/)).toBeNull();
  });
});

// --- Splittet runde: hvad ser spilleren, når en kamp er udsat? ---------------
//
// Skærmen er dét, der møder spillerne fredag kl. 19. Reglen selv er dækket i
// pointOpdeling.test.js; her handler det om, at man kan SE hvilke kampe der
// tæller i combi'en — uden at læse hjælpesiden.
describe('FootballTip — kuponen i en splittet runde', () => {
  const UGE = new Date('2026-08-07T17:00:00Z');   // fredag i rundens uge
  const UGE2 = new Date('2026-08-09T15:00:00Z');  // søndag, samme uge
  const SENT = new Date('2026-09-02T17:00:00Z');  // udsat ~4 uger

  // Fire kampe i ugen + to udsatte: præcis formen på runde 3 i 2026/27.
  const splittet = [
    { id: 's1', round: 3, home: 'AGF', away: 'F.C. København', kickoff: UGE, odds: null, result: null },
    { id: 's2', round: 3, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: UGE, odds: null, result: null },
    { id: 's3', round: 3, home: 'F.C. København', away: 'Brøndby IF', kickoff: UGE2, odds: null, result: null },
    { id: 's4', round: 3, home: 'FC Midtjylland', away: 'AGF', kickoff: UGE2, odds: null, result: null },
    { id: 's5', round: 3, home: 'AGF', away: 'FC Midtjylland', kickoff: SENT, odds: null, result: null },
    { id: 's6', round: 3, home: 'F.C. København', away: 'AGF', kickoff: SENT, odds: null, result: null },
  ];
  // Samme runde UDEN udsættelser — kontrolgruppen.
  const samlet = splittet.slice(0, 4);

  it('mærker hver kamp med om den er på kuponen', () => {
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.getAllByTestId('kupon-med')).toHaveLength(4);
    expect(screen.getAllByTestId('kupon-uden')).toHaveLength(2);
  });

  // Mærket skal betyde noget. Står det på hvert kort i hver runde, holder man
  // op med at se det — og så virker det ikke den ene gang, det gælder.
  it('mærker INTET, når hele runden ligger i samme uge', () => {
    setup({}, '/spil/sl?runde=3', samlet);
    expect(screen.queryByTestId('kupon-med')).toBeNull();
    expect(screen.queryByTestId('kupon-uden')).toBeNull();
  });

  it('siger øverst hvilke kampe der er rykket, og hvornår', () => {
    setup({}, '/spil/sl?runde=3', splittet);
    const note = screen.getByTestId('combi-udenfor');
    expect(note).toHaveTextContent('2 kampe i runden ligger uden for rundens uge');
    expect(note).toHaveTextContent('AGF–FC Midtjylland');
    expect(note).toHaveTextContent('F.C. København–AGF');
    expect(note).toHaveTextContent(/sep/);
  });

  it('siger i banneret, at Chancen følger RUNDEN — ikke kuponen', () => {
    // Quality Controls fund: den samme falske sætning, der blev rettet i
    // hjælpesiden, stod stadig her — og det her er værre, for banneret vises
    // i selve tip-øjeblikket, netop når runden er splittet.
    //
    // Combi-kuponen skæres pr. UGE (pointOpdeling), Chancen pr. RUNDE
    // (chanceGruppeKampe). Har man brugt sin ⚡ i weekenden, er den brugt, når
    // rundens udsatte kamp spilles en måned senere.
    setup({}, '/spil/sl?runde=3', splittet);
    const note = screen.getByTestId('combi-udenfor');
    expect(note).toHaveTextContent(/Chancen følger RUNDEN/);
    expect(note).toHaveTextContent(/er den brugt, også her/);
    // Og fraværs-assertionen: den gamle formulering må ikke snige sig tilbage
    // ved en senere omskrivning.
    expect(note.textContent).not.toMatch(/Chancen som altid/);
    expect(note.textContent).not.toMatch(/Chancen præcis som altid/);
  });

  // VISNINGSNAVNET I NOTEN. Fixturets fire hold har alle `vis` === `name`, så
  // testen ovenfor består både med og uden `visOf` — den beviser altså ikke, at
  // noten bruger det. Overriden gør forskellen målbar, og navnene er valgt, så
  // ingen af dem er delstreng af det rå navn.
  it('bruger visningsnavnet i udsat-noten', () => {
    setup(
      { teamStyles: { 'FC Midtjylland': { visningsnavn: 'Ulvene' }, 'F.C. København': { visningsnavn: 'Løverne' } } },
      '/spil/sl?runde=3',
      splittet,
    );
    const note = screen.getByTestId('combi-udenfor');
    expect(note).toHaveTextContent('AGF–Ulvene');
    expect(note).toHaveTextContent('Løverne–AGF');
    expect(note).not.toHaveTextContent('FC Midtjylland');
    expect(note).not.toHaveTextContent('F.C. København');
  });

  // LIGAENS ORDLYD BYTE FOR BYTE. Ordene blev gjort til variable, da en
  // turnering fik sine egne (D12), så hele sætningen og mærkernes title
  // bindes her — en ombytning af to variable ville ellers stå grøn.
  it('Superligaen: noten og mærkerne står ord for ord som før', () => {
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.getByTestId('combi-udenfor').textContent.replace(/\(.*?\)/, '(…)')).toBe(
      '🕒 2 kampe i runden ligger uden for rundens uge (…) og står derfor uden for kuponen: '
      + 'AGF–FC Midtjylland, F.C. København–AGF. De giver 1X2-point som altid — men runde-bonussen '
      + 'venter ikke på dem, og Chancen følger RUNDEN: har du brugt din ⚡ i denne runde, er den brugt, også her.',
    );
    expect(screen.getAllByTestId('kupon-med')[0]).toHaveAttribute('title', 'Tæller med i runde-bonussen');
    expect(screen.getAllByTestId('kupon-uden')[0])
      .toHaveAttribute('title', 'Uden for rundens uge — giver point, men tæller ikke i runde-bonussen');
  });

  // EN TURNERING har ingen «runde» og ingen «rundens uge». Guiden henviser
  // til netop dette kort, efter at «udsat kamp»-afsnittet er gatet væk dér
  // (FootballHelp), så kortet skal tale dagens sprog.
  it('turnering: dagens ord — og intet om runden eller rundens uge', () => {
    vi.setSystemTime(new Date('2027-01-26T08:00:00Z'));
    const dag = [
      { id: 'h1', round: 14, home: 'AGF', away: 'F.C. København', kickoff: new Date(kl18('2027-01-27')), odds: null, result: null },
      { id: 'h2', round: 14, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: new Date(kl18('2027-01-27') + 7200000), odds: null, result: null },
      { id: 'h3', round: 14, home: 'AGF', away: 'FC Midtjylland', kickoff: new Date(kl18('2027-02-10')), odds: null, result: null },
    ];
    setup({ ...HAANDBOLD_SPIL }, '/spil/hvm?runde=14', dag);
    const note = screen.getByTestId('combi-udenfor').textContent;
    expect(note).toContain('🕒 Én kamp på dagen ligger i en anden uge end dagens øvrige kampe (');
    expect(note).toContain('men dagens bonus venter ikke på den, og Chancen følger DAGEN: har du brugt din ⚡ på denne dag, er den brugt, også her.');
    expect(note).not.toMatch(/runde|RUNDEN|rundens uge/i);
    expect(screen.getAllByTestId('kupon-med')[0]).toHaveAttribute('title', 'Tæller med i dagens bonus');
    expect(screen.getByTestId('kupon-uden'))
      .toHaveAttribute('title', 'I en anden uge end dagens øvrige kampe — giver point, men tæller ikke i dagens bonus');
  });

  it('viser ingen udsat-note, når runden er hel', () => {
    setup({}, '/spil/sl?runde=3', samlet);
    expect(screen.queryByTestId('combi-udenfor')).toBeNull();
  });

  // Der er INTET kuponkrav. Kortet må aldrig sige "for at være med" — man ER
  // med, også med ét tip. Sagde det noget andet, ville spilleren tro, at en
  // glemt kamp havde kostet ham hele bonussen.
  it('stiller ikke krav om at have tippet hele kuponen', () => {
    setup({}, '/spil/sl?runde=3', splittet);
    const kort = screen.getByTestId('combi-kort');
    expect(kort).not.toHaveTextContent(/for at være med/);
    expect(kort).toHaveTextContent(/I spil/);
    expect(kort).toHaveTextContent(/koster dig ikke bonussen/);
  });

  // Men opfordringen skal stå der: hver ekstra ramt kamp ganger bonussen op.
  it('siger hvor mange af kuponens kampe der mangler', () => {
    mockBets.mockReturnValue({ betsByMatch: { s1: { pick: '1' }, s2: { pick: 'X' } }, loading: false });
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.getByTestId('combi-mangler')).toHaveTextContent('Du mangler 2 af kuponens 4 kampe');
  });

  it('siger intet om manglende tips, når kuponen er fuldt tippet', () => {
    mockBets.mockReturnValue({
      betsByMatch: { s1: { pick: '1' }, s2: { pick: 'X' }, s3: { pick: '2' }, s4: { pick: '1' } },
      loading: false,
    });
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.queryByTestId('combi-mangler')).toBeNull();
  });

  // Combi'en er I SPIL, så snart de fire på kuponen er tippet — også selv om
  // de to udsatte står urørte. Ventede kortet på dem, ville det sige "du er
  // ikke med" til en spiller, der ER med.
  it('er i spil, når kuponens fire er tippet — uanset de udsatte', () => {
    mockBets.mockReturnValue({
      betsByMatch: {
        s1: { pick: '1' }, s2: { pick: 'X' }, s3: { pick: '2' }, s4: { pick: '1' },
      },
      loading: false,
    });
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.getByTestId('combi-kort')).toHaveTextContent(/I spil/);
    expect(screen.getByTestId('combi-kort')).not.toHaveTextContent(/Tip alle/);
  });

  // Den, der tipper ALLE seks, skal også være med. Tælles der på rundens kampe
  // i stedet for kuponens, får den grundigste spiller besked om, at han ikke er
  // med — mens den, der kun tippede de fire, er.
  it('er i spil, også når man har tippet de udsatte oveni', () => {
    mockBets.mockReturnValue({
      betsByMatch: {
        s1: { pick: '1' }, s2: { pick: 'X' }, s3: { pick: '2' }, s4: { pick: '1' },
        s5: { pick: '1' }, s6: { pick: 'X' },
      },
      loading: false,
    });
    setup({}, '/spil/sl?runde=3', splittet);
    expect(screen.getByTestId('combi-kort')).toHaveTextContent(/I spil/);
    expect(screen.getByTestId('combi-kort')).not.toHaveTextContent(/Tip alle/);
  });

  // Datospændet i headeren følger kuponen. Før stod der "7. aug. – 2. sep." om
  // en runde, der gøres op den 9.
  it('viser kuponens datospænd i headeren, ikke de udsattes', () => {
    const { container } = setup({}, '/spil/sl?runde=3', splittet);
    const head = container.querySelector('.round-head__title');
    expect(head).toHaveTextContent('Runde 3');
    expect(head).not.toHaveTextContent(/sep/);
  });
});

// --- Chancen: den gemte indsats -------------------------------------------
//
// Brugerens ord: "man kan ikke se hvor meget man har satset i chancen".
// Det viste sig at være mere end en manglende visning. `stake` blev sat ÉN
// gang ved montering, og tips hentes asynkront — fladen venter kun på
// KAMPENE. Panelet monteredes derfor med betsByMatch = {}, tælleren stod på
// CHANCE.MIN, "Rammer du"-linjen viste tallene for et væddemål, man ikke havde
// indgået, og "Opdatér Chancen" skrev 1 oven i en indsats på 4.
describe('Chancen — den gemte indsats', () => {
  // Kampen skal have odds, ellers viser panelet "Odds er ikke lagt ind" i
  // stedet for den linje, indsatsen kan aflæses på.
  const MED_ODDS = MATCHES.map((m) => (
    m.id === 'm1' ? { ...m, odds: { 1: 3.9, X: 3.5, 2: 2.0 } }
      : m.id === 'm2' ? { ...m, odds: { 1: 2.2, X: 3.4, 2: 3.1 } } : m
  ));

  const tegn = (bets, {
    matches = MED_ODDS, me = { uid: 'me', totalPoints: 100 }, url = '/spil/sl', spil = {},
  } = {}) => {
    mockBets.mockReturnValue({ betsByMatch: bets, loading: false });
    return (
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY, ...spil }}
                me={me}
                matches={matches}
              />
            )}
          />
        </Routes>
      </MemoryRouter>
    );
  };

  it('viser den gemte indsats, når tippene lander EFTER første render', () => {
    const { rerender } = render(tegn({}));
    rerender(tegn({ m1: { pick: '1', chanceStake: 4 } }));

    expect(screen.getByRole('button', { name: /Opdatér Chancen/ })).toBeInTheDocument();
    // Med odds 3,90 og indsats 4: +11,6 → +12 ved gevinst, −4 ved tab.
    // Med den forkerte indsats 1 stod der +3 og −1.
    const linje = screen.getByText(/Rammer du:/);
    expect(linje).toHaveTextContent('−4');
    expect(linje).not.toHaveTextContent('−1');
  });

  // Chancen ligger med vilje på rundens ANDEN kamp: lå den på den første i
  // hver eneste test, kunne opslaget erstattes med roundMatches[0], uden at
  // noget fejlede — og så beviser linjen ikke, at det er den rigtige kamp,
  // der navngives.
  it('navngiver den kamp, chancen faktisk står på', () => {
    render(tegn({ m2: { pick: '2', chanceStake: 4 } }));
    const linje = screen.getByText(/På spil nu:/);
    expect(linje).toHaveTextContent('4 point');
    expect(linje).toHaveTextContent('Brøndby IF–FC Midtjylland');
    expect(linje).toHaveTextContent('(2)');
    expect(linje).not.toHaveTextContent('AGF');
  });

  // VISNINGSNAVNET GÆLDER OGSÅ HER. Panelet er en egen komponent, og `teams`
  // skulle sendes ned som prop for at nå den — glemmes den, falder hele
  // Chancen tilbage til rå navne, mens kampkortet lige ovenover viser de korte.
  //
  // Fixturets fire hold har alle `vis` === `name`, så en assertion på dem ville
  // bestå med og uden `visOf`. Overriden herunder er dét, der gør testen til
  // et bevis. Navnene er valgt, så ingen af dem er delstreng af det rå navn.
  it('bruger visningsnavnet i "På spil nu"-linjen', () => {
    render(tegn({ m2: { pick: '2', chanceStake: 4 } }, {
      spil: { teamStyles: { 'Brøndby IF': { visningsnavn: 'Vestegnen' }, 'FC Midtjylland': { visningsnavn: 'Ulvene' } } },
    }));
    const linje = screen.getByText(/På spil nu:/);
    expect(linje).toHaveTextContent('Vestegnen–Ulvene');
    expect(linje).not.toHaveTextContent('Brøndby IF');
    expect(linje).not.toHaveTextContent('FC Midtjylland');
  });

  // Og i kampvælgeren, som er en anden gren i samme komponent.
  it('bruger visningsnavnet i Chancens kampvælger', () => {
    render(tegn({ m1: { pick: '1' }, m2: { pick: '2' } }, {
      spil: { teamStyles: { 'F.C. København': { visningsnavn: 'Løverne' } } },
    }));
    const valg = [...screen.getByRole('combobox').options].map((o) => o.textContent);
    expect(valg.join(' ')).toContain('AGF–Løverne');
    expect(valg.join(' ')).not.toContain('F.C. København');
  });

  // OUTCOME_LABEL-opslaget: 'X' er den, der let falder igennem, fordi den
  // hverken er 1 eller 2.
  it('skriver X som valg, når chancen står på uafgjort', () => {
    render(tegn({ m1: { pick: 'X', chanceStake: 2 } }));
    expect(screen.getByText(/På spil nu:/)).toHaveTextContent('(X)');
  });

  // TRE TILSTANDE, hvor tallet var usynligt, mens der var point i spil. Alle
  // tre er helt almindelige — ikke kanttilfælde.

  // 1) Hele runden er låst: det meste af ugen. `options` filtrerer låste kampe
  //    fra, så panelet faldt i "Tip mindst én kamp i runden først" — en direkte
  //    usand sætning, når man har 4 point på spil.
  it('viser den gemte indsats, også når hele runden er låst', () => {
    vi.setSystemTime(new Date('2026-09-02T08:00:00Z')); // efter runde 1s kickoff
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }, { url: '/spil/sl?runde=1' }));
    const linje = screen.getByText(/På spil nu:/);
    expect(linje).toHaveTextContent('4 point');
    // "Tip mindst én kamp i runden først" er usandt her: man HAR tippet, og
    // man kan under ingen omstændigheder nå at gøre det, sætningen beder om.
    expect(screen.queryByText(/Tip mindst én kamp i runden først/)).not.toBeInTheDocument();
    // Med en aktiv chance på en låst kamp er den præcise besked den rigtige.
    expect(screen.getByText(/Chancen er brugt i denne runde/)).toBeInTheDocument();
  });

  // Uden en aktiv chance er det runden — ikke chancen — der er låst.
  it('siger at RUNDEN er låst, når der ingen chance er sat', () => {
    vi.setSystemTime(new Date('2026-09-02T08:00:00Z'));
    render(tegn({ m1: { pick: '1', chanceStake: 0 } }, { url: '/spil/sl?runde=1' }));
    // Hele sætningen: «Runde» + «en» gav engang «Rundeen».
    expect(screen.getByText(/^Runden er låst — Chancen kan ikke ændres nu\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/Tip mindst én kamp i runden først/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Chancen er brugt/)).not.toBeInTheDocument();
  });

  // 2) Saldoen er faldet under grænsen for at BRUGE Chancen — men den aktive
  //    chance forsvinder ikke af den grund.
  it('viser den gemte indsats, selv når saldoen er for lav til at sætte en ny', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }, { me: { uid: 'me', totalPoints: 5 } }));
    expect(screen.getByText(/Du kan sætte en NY chance, når du har mindst/)).toBeInTheDocument();
    expect(screen.getByText(/På spil nu:/)).toHaveTextContent('4 point');
  });

  // 3) maxStake følger den LEVENDE saldo. Et point tabt fredag kan sænke
  //    loftet, mens der stadig ligger mere gemt på søndagskampen. Linjen skal
  //    læse den rå gemte værdi — klampede den, ville den lyve om præcis det
  //    tal, den findes for at vise.
  it('viser den RÅ gemte indsats, også når loftet er faldet under den', () => {
    // totalPoints 20 → maks = min(8, floor(0,15 × 20)) = 3. Gemt: 8.
    render(tegn({ m1: { pick: '1', chanceStake: 8 } }, { me: { uid: 'me', totalPoints: 20 } }));
    expect(screen.getByText(/På spil nu:/)).toHaveTextContent('8 point');
    expect(screen.getByText(/af maks 3/)).toBeInTheDocument();
  });

  it('skriver indsatsen på ⚡-pillen — som "indsats", ikke som "point"', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    const pille = screen.getByText(/⚡ Chancen/);
    expect(pille).toHaveTextContent('indsats 4');
    // "4 point" på kortet ville kollidere med pick-knappernes POINT lige
    // nedenunder — dér betyder tallet udbetaling ved rigtigt tip.
    expect(pille.textContent).not.toMatch(/point/i);
  });

  // Synkronisér kun OPAD. Faldt tælleren til 1, når man valgte en anden kamp,
  // kunne man ikke flytte sin chance uden samtidig at sætte den ned.
  it('sætter ikke indsatsen ned, når man vælger en anden kamp', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'm2' } });
    expect(screen.getByRole('button', { name: /Flyt Chancen hertil/ })).toBeInTheDocument();
    expect(screen.getByText(/Rammer du ikke:/)).toHaveTextContent('−4');
  });

  // SKRIVNINGEN, ikke kun skærmen. save(clampedStake) kunne skiftes til
  // save(CHANCE.MIN) med hele suiten grøn. Det er det symptom, der KOSTER
  // POINT — panelet skrev 1 ned oven i en indsats på 4.
  //
  // VENDT BEVIDST: indsatsen går nu gennem setChance, ikke setBet. Assertionen
  // flyttede med, for det er stadig præcis samme fejl, der skal fanges.
  it('sender den viste indsats til serveren — ikke MIN', async () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    setChance.mockClear();
    // Tiden er frossen i denne fil, og waitFor hænger under fake timers —
    // act tømmer i stedet mikrotask-køen efter den mockede skrivning.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Opdatér Chancen/ })); });
    expect(setChance).toHaveBeenCalled();
    expect(setChance.mock.calls[0][0]).toMatchObject({ matchId: 'm1', stake: 4 });
  });

  it('sender den værdi, man har skruet op til', async () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    setChance.mockClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Opdatér Chancen/ })); });
    expect(setChance).toHaveBeenCalled();
    expect(setChance.mock.calls[0][0]).toMatchObject({ stake: 5 });
  });

  it('gemmer 1X2-valget FØR chancen — ellers afviser serveren med "intet-tip"', async () => {
    // Rækkefølgen er ikke kosmetisk. Firestore viser en lokal skrivning i
    // onSnapshot, før serveren har den (latency compensation), så fladen kan
    // vise et valg, callable'en endnu ikke kan se. Den awaitede setBet lukker
    // det kapløb — og uden denne test ville den næste "forenkling" fjerne den
    // som overflødig.
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    setBet.mockClear();
    setChance.mockClear();
    const raekkefoelge = [];
    setBet.mockImplementation(async () => { raekkefoelge.push('setBet'); return { ok: true }; });
    setChance.mockImplementation(async () => { raekkefoelge.push('setChance'); return { ok: true, indsats: 4, flyttetFra: [] }; });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Opdatér Chancen/ })); });
    expect(raekkefoelge).toEqual(['setBet', 'setChance']);
  });

  it('kalder IKKE serveren, hvis 1X2-valget ikke kunne gemmes', async () => {
    // Ellers ville spilleren se en chance-fejl for noget, der fejlede før.
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    setChance.mockClear();
    setBet.mockResolvedValueOnce({ ok: false, error: 'Tippet kunne ikke gemmes.' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Opdatér Chancen/ })); });
    expect(setChance).not.toHaveBeenCalled();
    // Og beskeden skal matche den knap, der blev trykket på.
    expect(screen.getByText(/Chancen blev ikke sat/)).toBeInTheDocument();
  });

  // DEPEN SKAL VÆRE ET TAL. Med bet-OBJEKTET i deps ville en ugemt ændring
  // blive nulstillet, hver gang serveren rørte dokumentet — objektet er nyt
  // ved hvert snapshot, også når tallet er uændret. Begrundelsen stod i
  // kommentaren, men var ubevist.
  it('beholder en ugemt ændring, når et nyt snapshot lander med samme tal', () => {
    const { rerender } = render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    expect(screen.getByText(/Rammer du ikke:/)).toHaveTextContent('−5');
    // Nyt objekt, samme tal — præcis som et Firestore-snapshot.
    rerender(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    expect(screen.getByText(/Rammer du ikke:/)).toHaveTextContent('−5');
  });

  // QC's fund: med chancen på en LÅST kamp pegede dropdownen på en anden,
  // åben kamp, og knappen sagde "Aktivér Chancen". Klikket nulstillede først
  // den låste (afvist af reglerne), men skrev derefter den nye — to bets med
  // chanceStake > 0 i samme runde, som serveren afregner hver for sig.
  it('tilbyder ikke at sætte en ny chance, når rundens chance er låst fast', () => {
    const LAAST = [
      { ...MED_ODDS[0], kickoff: new Date('2026-08-01T18:00:00Z') },
      MED_ODDS[1],
      ...MED_ODDS.slice(2),
    ];
    render(tegn(
      { m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } },
      { matches: LAAST, url: '/spil/sl?runde=1' },
    ));
    expect(screen.getByText(/Chancen er brugt i denne runde/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chancen/ })).not.toBeInTheDocument();
    // "Fjern" var lige så død — to kald uden virkning og ingen fejlbesked.
    expect(screen.queryByRole('button', { name: 'Fjern' })).not.toBeInTheDocument();
    // Men tallet står der stadig: chancen er jo i spil.
    expect(screen.getByText(/På spil nu:/)).toHaveTextContent('4 point');
  });

  // VENDT BEVIDST. Testen forsvarede klientens TO-TRINS nulstilning: først
  // nulstil den gamle kamp, så skriv den nye — og skriv ikke den nye, hvis
  // nulstillingen fejlede. Den halve tilstand kunne opstå, og testen vogtede,
  // at den ikke blev til to åbne chancer.
  //
  // Den mekanisme findes ikke længere. Serveren flytter chancen i ÉN
  // transaktion (setChanceCore), så klienten kan ikke efterlade en halv
  // tilstand — der er intet mellemtrin at fejle i. Invarianten "aldrig to
  // åbne chancer i samme runde" bevises nu i chanceVagt.test.js' dedup-tests,
  // ikke her. Det er vigtigt, at det står skrevet: bevises den INTET sted,
  // har vi slettet en vagt og troet, vi forenklede.
  it('flytter chancen med ÉT kald — serveren nulstiller selv den gamle', async () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'm2' } });
    setChance.mockClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Flyt Chancen hertil/ })); });
    expect(setChance).toHaveBeenCalledTimes(1);
    expect(setChance.mock.calls[0][0]).toMatchObject({ matchId: 'm2' });
  });

  it('viser serverens besked, når flytningen afvises', async () => {
    // Serveren oversætter selv sine afvisninger til dansk og nævner kampen,
    // chancen sidder fast på. Klienten må ikke erstatte den med sin egen,
    // vagere formulering.
    render(tegn({ m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'm2' } });
    setChance.mockResolvedValueOnce({
      ok: false, error: 'Chancen er allerede brugt i runden på Brøndby–FCK, og den kamp er i gang.',
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Flyt Chancen hertil/ })); });
    expect(screen.getByText(/allerede brugt i runden på Brøndby–FCK/)).toBeInTheDocument();
    // Og linjen om, hvor chancen FAKTISK ligger, skal stadig stå — det er den
    // dyreste misforståelse i mekanikken.
    expect(screen.getByText(/På spil nu:/)).toBeInTheDocument();
  });

  it('kvitterer, når serveren FLYTTEDE chancen — med kampens navn', async () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'm2' } });
    setChance.mockResolvedValueOnce({ ok: true, indsats: 4, flyttetFra: ['me_m1'], uaendret: false });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Flyt Chancen hertil/ })); });
    expect(screen.getByText(/Chancen er flyttet fra/)).toBeInTheDocument();
  });

  it('kvitterer OGSÅ når intet blev ændret — tavshed ligner en fejl', async () => {
    // Før kom ⚡-pillen med det samme fra den lokale skrivning. Nu er der en
    // rundtur, og uden et ord tilbage står fladen uændret — hvorefter
    // spilleren trykker igen.
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    setChance.mockResolvedValueOnce({ ok: true, indsats: 4, flyttetFra: [], uaendret: true });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Opdatér Chancen/ })); });
    expect(screen.getByText(/står, som den stod/)).toBeInTheDocument();
  });

  // Knappen skal sige, at chancen FLYTTES — intet sagde før, at et klik
  // fjerner den fra den anden kamp.
  it('siger at chancen flyttes, når man vælger en anden kamp', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 }, m2: { pick: 'X', chanceStake: 0 } }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'm2' } });
    expect(screen.getByRole('button', { name: 'Flyt Chancen hertil' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aktivér Chancen' })).not.toBeInTheDocument();
  });

  // Loftet kan falde under det gemte. Så modsagde fladen sig selv: "På spil
  // nu: 8 point" over en tæller på 3, og et klik satte de 8 ned uden varsel.
  it('siger det, når en opdatering ville sætte indsatsen ned', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 8 } }, { me: { uid: 'me', totalPoints: 20 } }));
    const advarsel = screen.getByText(/sættes indsatsen ned/);
    expect(advarsel).toHaveTextContent('fra 8 til 3');
    expect(advarsel).toHaveTextContent('maksimum er nu 3');
  });

  it('siger ikke noget om nedsættelse, når loftet rummer den gemte indsats', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }));
    expect(screen.queryByText(/sættes indsatsen ned/)).not.toBeInTheDocument();
  });

  // "På spil nu: 4 point" efterfulgt af "du skal have mindst 7" er tvetydigt,
  // hvis der ikke står, at de 4 stadig gælder.
  it('siger at en aktiv chance afregnes, selv når man ikke kan sætte en ny', () => {
    render(tegn({ m1: { pick: '1', chanceStake: 4 } }, { me: { uid: 'me', totalPoints: 5 } }));
    expect(screen.getByText(/afregnes som normalt/)).toBeInTheDocument();
  });
});

// --- Chancens udfald på kampkortet ----------------------------------------
//
// DET STØRSTE HUL. ⚡-pillen lå i grenen EFTER m.result, så den forsvandt helt,
// så snart facit kom — på præcis den skærm, man står på lige efter runden.
// Rundens facit-kort trak de fire point fra uden at sige hvor.
describe('kampkortet — hvad chancen kostede', () => {
  const SPILLET = [
    { id: 'p1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF,
      odds: { 1: 3.9, X: 3.5, 2: 2 }, result: '1' },
    { id: 'p2', round: 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: KICKOFF,
      odds: { 1: 2.2, X: 3.4, 2: 3.1 }, result: 'X' },
  ];
  const tegn = (bets, matches = SPILLET) => {
    mockBets.mockReturnValue({ betsByMatch: bets, loading: false });
    return render(
      <MemoryRouter initialEntries={['/spil/sl?runde=1']}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY }}
                me={{ uid: 'me', totalPoints: 100 }}
                matches={matches}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    );
  };

  it('viser tabet på kortet, når chancen er tabt', () => {
    tegn({ p1: { pick: '2', points: -4, chanceStake: 4 } });
    const maerke = screen.getByText(/⚡ −4/);
    expect(maerke).toHaveAttribute('title', 'Chancen tabt: 4 point');
    expect(maerke).toHaveClass('badge--red');
    // Og 1X2-mærket står stadig ved siden af: de to tal lægges sammen.
    expect(screen.getByText('Ikke ramt')).toBeInTheDocument();
  });

  it('viser gevinsten på kortet, når chancen er vundet', () => {
    tegn({ p1: { pick: '1', points: 15.9, chanceStake: 4 } });
    const maerke = screen.getByText(/⚡ \+12/);
    expect(maerke).toBeInTheDocument();
    // Farven og teksten skal følge fortegnet: et tab må ikke kunne blive grønt.
    expect(maerke).toHaveClass('badge--green');
    expect(maerke).toHaveAttribute('title', 'Chancen vundet: 12 point oveni');
    // "Ramt +3,9" er 1X2 ALENE og skal blive stående — erstattede vi det med
    // summen, ville kortet vise ét tal og Mine tips et andet for samme kamp.
    expect(screen.getByText(/Ramt \+3,9/)).toBeInTheDocument();
  });

  it('siger hvorfor, når kampen mangler odds — og gætter ikke et tal', () => {
    const udenOdds = [{ ...SPILLET[0], odds: null }, SPILLET[1]];
    tegn({ p1: { pick: '2', points: 0, chanceStake: 4 } }, udenOdds);
    expect(screen.getByText(/⚡ ingen odds/)).toHaveTextContent('hverken vundet eller tabt');
    expect(screen.queryByText(/⚡ −4/)).not.toBeInTheDocument();
  });

  // Facit står på kampen, før triggeren har scoret bettet. Uden en egen
  // tilstand viste kortet dér det modsatte af sandheden.
  it('siger "afregnes om lidt", mens bettet venter på serveren', () => {
    tegn({ p1: { pick: '2', chanceStake: 4 } }); // intet points-felt
    expect(screen.getByText(/⚡ afregnes om lidt/)).toBeInTheDocument();
    expect(screen.queryByText(/⚡ [−+]/)).not.toBeInTheDocument();
  });

  it('sætter ikke et chance-mærke på en kamp uden chance', () => {
    tegn({ p1: { pick: '1', points: 3.9, chanceStake: 0 } });
    // Panelets overskrift hedder "Chancen ⚡", så der SKAL søges på mærket —
    // ikke på tegnet alene.
    expect(screen.queryByText(/⚡ [−+]/)).not.toBeInTheDocument();
    expect(screen.queryByText(/⚡ ikke afregnet/)).not.toBeInTheDocument();
  });
});

// ⚡ ER CHANCEN OVERALT I APPEN — PointOpdeling siger det eksplicit, og
// TipsHistorik bruger 🔗 til combi af netop den grund. Facit-kortet og
// delingsteksten skrev stadig "combi +N ⚡", så samme tegn stod for to ting på
// samme skærm.
describe('combi-mærket', () => {
  it('bruger 🔗 til combi, ikke ⚡', () => {
    const alle = [
      { id: 'k1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF, odds: { 1: 2, X: 3, 2: 4 }, result: '1' },
      { id: 'k2', round: 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: KICKOFF, odds: { 1: 2, X: 3, 2: 4 }, result: '1' },
    ];
    mockBets.mockReturnValue({
      betsByMatch: { k1: { pick: '1', points: 2 }, k2: { pick: '1', points: 2 } }, loading: false,
    });
    render(
      <MemoryRouter initialEntries={['/spil/sl?runde=1']}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY }}
                me={{ uid: 'me', totalPoints: 100 }}
                matches={alle}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    );
    const combi = screen.getByText(/combi \+/);
    expect(combi).toHaveTextContent('🔗');
    expect(combi.textContent).not.toMatch(/⚡/);
  });

  it('deler combi med 🔗, ikke ⚡', async () => {
    const alle = [
      { id: 'k1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF, odds: { 1: 2, X: 3, 2: 4 }, result: '1' },
      { id: 'k2', round: 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: KICKOFF, odds: { 1: 2, X: 3, 2: 4 }, result: '1' },
    ];
    mockBets.mockReturnValue({
      betsByMatch: { k1: { pick: '1', points: 2 }, k2: { pick: '1', points: 2 } }, loading: false,
    });
    render(
      <MemoryRouter initialEntries={['/spil/sl?runde=1']}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'sl', type: 'football', teams: TEAMS, eloHistory: HISTORY }}
                me={{ uid: 'me', totalPoints: 100 }}
                matches={alle}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Del i chatten/ })); });
    const tekst = mockShare.mock.calls[0][0];
    expect(tekst).toMatch(/combi \+.*🔗/);
    expect(tekst).not.toMatch(/⚡/);
  });

  // Delingsteksten skal bære SPILLETS navn. Hardcodet "Superliga R5" i en
  // Premier League-deling sender venner til den forkerte liga — og mutationen
  // "sæt den tilbage" overlevede hele suiten, fordi ingen test læste teksten.
  it('delingsteksten bærer spillets shortName — ikke Superliga', async () => {
    const alle = [
      { id: 'k1', round: 1, home: 'AGF', away: 'F.C. København', kickoff: KICKOFF, odds: { 1: 2, X: 3, 2: 4 }, result: '1' },
    ];
    mockBets.mockReturnValue({ betsByMatch: { k1: { pick: '1', points: 2 } }, loading: false });
    render(
      <MemoryRouter initialEntries={['/spil/pl?runde=1']}>
        <Routes>
          <Route
            path="/spil/:gameId"
            element={(
              <FootballTip
                game={{ id: 'pl', type: 'football', shortName: 'PL efterår', teams: TEAMS, eloHistory: HISTORY }}
                me={{ uid: 'me', totalPoints: 100 }}
                matches={alle}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Del i chatten/ })); });
    const tekst = mockShare.mock.calls[0][0];
    expect(tekst).toContain('⚽ PL efterår R1');
    expect(tekst).not.toContain('Superliga');
  });
});

// ---------------------------------------------------------------------------
// TIP-FLADEN SKAL RESPEKTERE STARTRUNDEN.
//
// Test Manager erstattede `fraStartRunde(matches, startRunde)` med bare
// `matches` her — og alle 2260 tests blev grønne. Tip-siden måtte altså vise
// runder, spillet ikke giver point for, uden at nogen sagde fra. `MyTips` og
// `SpillerDetalje` var dækket; netop den flade, man tipper på, var ikke.
// ---------------------------------------------------------------------------
describe('FootballTip — startrunden', () => {
  // VENDT BEVIDST. Kommentaren her sagde før, at "Runde N af M" er
  // sidevælgerens PLADS og ikke rundenummeret — og testene nedenfor
  // FASTFRØS den adfærd med `af 1` / `af 2`. Den var forkert, og ejeren så
  // den i produktion: Superligaen starter i runde 2, så tælleren skrev
  // "Runde 6 af 21", mens overskriften under den sagde RUNDE 7 og knappen
  // ved siden af "← Runde 6". At skelne plads fra rundenummer er rigtigt i
  // koden og forkert på skærmen — brugeren har kun ét begreb om "runde".
  const runder = () => screen.getByTestId('round-nav-count').textContent;

  it('skjuler runder FØR startrunden', () => {
    setup({ startRound: 2 }, '/spil/sl?runde=1');
    // RUNDENUMMERET, ikke pladsen: den gamle kode skrev "Runde 1 af 1" her.
    expect(runder()).toBe('Runde 2 af 2');
    expect(screen.getByText('Runde 2')).toBeInTheDocument();
    expect(screen.queryByText('Runde 1')).toBeNull();
  });

  it('viser dem, når startrunden er 1', () => {
    setup({ startRound: 1 }, '/spil/sl?runde=1');
    expect(runder()).toBe('Runde 1 af 2');
    expect(screen.getByText('Runde 1')).toBeInTheDocument();
  });

  // …og gaten skal virke gennem det gamle startAt også, så et ikke-migreret
  // spil ikke pludselig viser runder, det ikke giver point for.
  it('skjuler runder via et gammelt startAt', () => {
    setup({ startAt: KICKOFF2 }, '/spil/sl?runde=1');
    expect(runder()).toBe('Runde 2 af 2');
    expect(screen.queryByText('Runde 1')).toBeNull();
  });
});

// Rundens header lovede én "Deadline" for hele runden — men runden HAR ingen
// samlet deadline: hver kamp låser for sig, og tælleren viser blot den næste
// ulåste kamps kickoff. Etiketten skal sige dét — og det gamle ord må ikke
// stå der (indholds-asserten, ikke kun "noget blev vist").
describe('FootballTip — rundens header: næste kamp låser, ikke "Deadline"', () => {
  it('kalder tælleren "Næste kamp låser" og nævner aldrig en runde-deadline', () => {
    setup();
    expect(screen.getByText(/^Næste kamp låser om/)).toBeInTheDocument();
    expect(screen.getByText('Hver kamp låser ved sin egen kampstart')).toBeInTheDocument();
    // 'deadline passeret' i en gem-fejl er en anden streng — her tjekkes
    // headeren: intet element må starte med det gamle "Deadline …".
    expect(screen.queryByText(/^Deadline\b/)).toBeNull();
  });

  it('ruller videre til NÆSTE ulåste kamp, når den første er gået i gang', () => {
    // 10:00: kamp A (09:00) er låst, kamp B (12:00) er næste → "om 2 t".
    // Stod tælleren stille på rundens FØRSTE kickoff, ville den sige "lukket".
    vi.setSystemTime(new Date('2026-08-02T10:00:00Z'));
    const staggered = [
      { id: 'a', round: 1, home: 'AGF', away: 'F.C. København', kickoff: new Date('2026-08-02T09:00:00Z'), odds: null, result: null },
      { id: 'b', round: 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: new Date('2026-08-02T12:00:00Z'), odds: null, result: null },
    ];
    setup({}, '/spil/sl', staggered);
    expect(screen.getByText('Næste kamp låser om 2 t')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// KAMPE FRA EN ANDEN RUNDE, DER SPILLES I DENNE UGE.
//
// Ejer-rapport: tip-fanen åbnede på runde 2, fordi to udsatte runde-2-kampe
// blev spillet onsdag og torsdag, mens runde 7 begyndte fredag. Brugerne troede,
// spillet var gået i stå — og kampene var i praksis umulige at finde.
//
// DE VISES, DE FLYTTES IKKE. Det er hele forskellen på denne ændring og en
// scoringsændring: kuponen, tælleren, datospændet og hver eneste pointudregning
// ser de samme kampe som før.
// ---------------------------------------------------------------------------
describe('FootballTip — kampe fra en anden runde i samme uge', () => {
  // Ugen løber tirsdag→mandag, så 2. og 4.-5. sep. er SAMME uge.
  const UGE = [
    // Runde 2: to kampe i august, én skudt til september.
    { id: 'r2a', round: 2, home: 'AGF', away: 'F.C. København', kickoff: new Date('2026-08-08T16:00:00Z'), odds: null, result: '1' },
    { id: 'r2b', round: 2, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: new Date('2026-08-09T16:00:00Z'), odds: null, result: 'X' },
    { id: 'udsat', round: 2, home: 'F.C. København', away: 'FC Midtjylland', kickoff: new Date('2026-09-02T18:00:00Z'), odds: null, result: null },
    // Runde 7: to kampe senere i samme uge.
    { id: 'r7a', round: 7, home: 'AGF', away: 'Brøndby IF', kickoff: new Date('2026-09-04T17:00:00Z'), odds: null, result: null },
    { id: 'r7b', round: 7, home: 'FC Midtjylland', away: 'F.C. København', kickoff: new Date('2026-09-05T16:00:00Z'), odds: null, result: null },
  ];

  it('åbner på runde 7 — ikke på runde 2, som den gjorde før', () => {
    // DET var ejerens klage. Den udsatte kamp har det tidligste fremtidige
    // kickoff, og uden vagten i activeRound lander fanen på runde 2.
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    setup({}, '/spil/sl', UGE);
    expect(screen.getByTestId('round-nav-count')).toHaveTextContent('Runde 7 af 7');
  });

  it('viser den udsatte kamp PÅ runde 7 — og siger hvor pointene tæller', () => {
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    const { container } = setup({}, '/spil/sl', UGE);
    // Tre kort: den udsatte plus rundens to egne.
    expect(container.querySelectorAll('.match-card')).toHaveLength(3);
    const maerkat = screen.getByTestId('fra-runde');
    // INDHOLDET, ikke bare at noget blev vist. Mærkaten skal sige, hvor
    // pointene tæller — ellers læses kortet som runde 7's point.
    expect(maerkat).toHaveTextContent('Runde 2');
    expect(maerkat).toHaveTextContent('point tæller dér');
    // Og ordet, der IKKE må stå: "udsat" er en påstand, huset ikke bakker op
    // (se kommentaren ved combi-udenfor-teksten).
    expect(maerkat.textContent.toLowerCase()).not.toContain('udsat');
  });

  it('kampene står i KICKOFF-rækkefølge, så ugen kan læses ovenfra og ned', () => {
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    const { container } = setup({}, '/spil/sl', UGE);
    // Den udsatte spilles 2. sep. og skal derfor stå FØRST — ellers ville
    // "næste kamp låser"-tælleren pege på et kort længere nede.
    const foerste = container.querySelector('.match-card');
    expect(foerste.className).toContain('match-card--udenfor');
    expect(foerste).toHaveTextContent('Runde 2');
  });

  it('TÆLLEREN og kuponen ændrer sig IKKE — kampen er lånt, ikke flyttet', () => {
    // Den dyreste fejl, ændringen kunne have lavet: at en kamp fra runde 2
    // begyndte at tælle i runde 7. Runde 7 har to egne kampe, og det skal
    // "0/2 tippet" blive ved med at sige — ikke 0/3.
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    setup({}, '/spil/sl', UGE);
    expect(screen.getByText('0/2 tippet')).toBeInTheDocument();
    expect(screen.queryByText('0/3 tippet')).toBeNull();
  });

  it('"Næste kamp låser" peger på den LÅNTE kamp, når den låser først', () => {
    // Ejer-rapport: FCK–FCN (runde 3, vist på runde 7) låste om en time, men
    // tælleren sagde "om 23 t" — den så kun rundens egne kampe. 2. sep. 16:00:
    // den udsatte låser 18:00 (om 2 t), runde 7's første først 4. sep.
    vi.setSystemTime(new Date('2026-09-02T16:00:00Z'));
    const { container } = setup({}, '/spil/sl', UGE);
    expect(screen.getByText('Næste kamp låser om 2 t')).toBeInTheDocument();
    expect(screen.queryByText(/Næste kamp låser om 2 d/)).toBeNull();
    // Præcis 2 t er IKKE "snart" (grænsen er < 2 t) — se testen nedenfor.
    expect(container.querySelector('.round-head__deadline--soon')).toBeNull();
  });

  it('"snart"-markeringen følger med: under 2 t til den lånte kamp lyser tælleren', () => {
    // Test Managers fund: deadlineSoon kunne sættes til false med grøn suite.
    vi.setSystemTime(new Date('2026-09-02T17:00:00Z'));
    const { container } = setup({}, '/spil/sl', UGE);
    expect(screen.getByText('Næste kamp låser om 1 t')).toBeInTheDocument();
    expect(container.querySelector('.round-head__deadline--soon')).not.toBeNull();
  });

  it('er alle viste kampe låst — også den lånte — forsvinder tælleren', () => {
    // Efter runde 7's sidste kickoff (5. sep. 16:00) er intet ulåst tilbage.
    vi.setSystemTime(new Date('2026-09-05T17:00:00Z'));
    setup({}, '/spil/sl', UGE);
    expect(screen.queryByText(/^Næste kamp låser/)).toBeNull();
  });

  it('forklarer det i tekst — og forveksler det ikke med rundens egne', () => {
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    setup({}, '/spil/sl', UGE);
    const p = screen.getByTestId('combi-efterslaeb');
    expect(p).toHaveTextContent('Én kamp fra en anden runde spilles');
    expect(p).toHaveTextContent('runde 2');
    expect(p).toHaveTextContent('giver point i sin egen runde');
  });

  it('viser ⚡ på en lånt kamp, spilleren FAKTISK har chancet', () => {
    // TEST MANAGERS FUND: `isChance` kunne sættes tilbage til det gamle,
    // runde-scopede `m.id === chanceMatchId` uden at én test fejlede — selv om
    // kodekommentaren netop lover, at en ⚡ ikke må forsvinde fra kortet.
    // Ingen fixture satte chanceStake på en lånt kamp. Løftet var altså
    // skrevet ned og ubundet, og det er den værste slags: den næste læser
    // tror, der er dækning.
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    mockBets.mockReturnValue({
      betsByMatch: { udsat: { pick: '1', chanceStake: 5 } },
      loading: false,
    });
    const { container } = setup({}, '/spil/sl', UGE);
    const laant = container.querySelector('.match-card');
    expect(laant).toHaveTextContent('Runde 2');
    expect(laant.className).toContain('match-card--chance');
  });

  it('nævner FLERE lånte kampe i flertal', () => {
    // Ental/flertal skal dræbes hver for sig (CLAUDE.md). Alle øvrige tests
    // brugte ét-efterslæber-fixturet, så de tre ternaries i teksten kunne
    // hardkodes til ental med grøn suite.
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    const to = [...UGE, {
      id: 'udsat2', round: 2, home: 'Brøndby IF', away: 'AGF',
      kickoff: new Date('2026-09-03T18:00:00Z'), odds: null, result: null,
    }];
    setup({}, '/spil/sl', to);
    const p = screen.getByTestId('combi-efterslaeb');
    expect(p).toHaveTextContent('2 kampe fra andre runder spilles');
    expect(p).toHaveTextContent('De giver point i deres egne runder');
    expect(p).toHaveTextContent('de står ikke på kuponen her');
    // …og entalsformen må IKKE stå der.
    expect(p).not.toHaveTextContent('Én kamp fra en anden runde');
  });

  it('runde 2 viser IKKE sin egen udsatte kamp to gange', () => {
    vi.setSystemTime(new Date('2026-09-01T07:00:00Z'));
    const { container } = setup({}, '/spil/sl?runde=2', UGE);
    // Runde 2 har tre kampe, og den udsatte er én af dem — ikke fire kort.
    expect(container.querySelectorAll('.match-card')).toHaveLength(3);
    expect(screen.queryByTestId('fra-runde')).toBeNull();
    expect(screen.queryByTestId('combi-efterslaeb')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// FASEKALENDEREN PÅ TIP-FLADEN (delopgave 5, QC's blokerende fund 1-2).
//
// Efter den indledende runde findes hovedrundens kampe ikke endnu. Tælleren
// sagde "Runde 6 af 6", overskriften "Runde 6", og fladen landede tavst på
// sidste afgjorte runde — som om turneringen var slut. Med en fasekalender:
// "Dag 6 af 17", dagens navn, og en linje om, hvornår hovedrunden kommer.
// Uden kalender (SL, PL) er alt som før — testet nederst og i blokkene ovenfor.
// ---------------------------------------------------------------------------
describe('FootballTip — fasekalender', () => {
  const DAGE = ['2027-01-13', '2027-01-14', '2027-01-15', '2027-01-16', '2027-01-17', '2027-01-18'];
  // To kampe pr. dag, alle spillet, med odds (så facit og deling kan vises).
  const indledende = DAGE.flatMap((d, i) => [
    { id: `d${i + 1}a`, round: i + 1, home: 'AGF', away: 'F.C. København', kickoff: new Date(kl18(d)), odds: { 1: 2, X: 8, 2: 2.5 }, result: '1' },
    { id: `d${i + 1}b`, round: i + 1, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff: new Date(kl18(d) + 7200000), odds: { 1: 2, X: 8, 2: 2.5 }, result: '2' },
  ]);
  const hb = { ...HAANDBOLD_SPIL };
  const taeller = () => screen.getByTestId('round-nav-count').textContent;

  it('efter den indledende runde: "Dag 6 af 17", dagens navn og hovedrundens dato', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    setup(hb, '/spil/hvm', indledende);
    expect(taeller()).toBe('Dag 6 af 17');
    expect(taeller()).not.toBe('Runde 6 af 6');
    expect(screen.getByText('Indledende runde · dag 6')).toBeInTheDocument();
    expect(screen.getByTestId('fase-venter').textContent)
      .toBe('📅 Hovedrunden lægges ind, så snart holdene kendes. Første kamp onsdag 20. januar.');
    // Ordet "Runde N" må ikke stå nogen steder i navigationen eller overskriften.
    expect(screen.getByTestId('round-nav').textContent).not.toMatch(/Runde \d/);
    expect(screen.getByTestId('round-nav-prev').textContent).toBe('← Dag 5');
    expect(screen.getByTestId('round-nav-prev')).toHaveAttribute('aria-label', 'Forrige dag (dag 5)');
    expect(screen.queryByText(/^Runde 6$/)).toBeNull();
    // Elo-punkterne på kampkortet bærer også dagens navn (spillet sendes med).
    expect(screen.getAllByTitle('Indledende runde · dag 2').length).toBeGreaterThan(0);
    expect(screen.queryByTitle('Runde 2')).toBeNull();
  });

  it('← Dag 5 bladrer tilbage til dag 5 — og tælleren følger med', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    setup(hb, '/spil/hvm', indledende);
    fireEvent.click(screen.getByTestId('round-nav-prev'));
    expect(screen.getByTestId('url').textContent).toBe('?runde=5');
    expect(taeller()).toBe('Dag 5 af 17');
    expect(screen.getByText('Indledende runde · dag 5')).toBeInTheDocument();
    // Ventelinjen står stadig: der er stadig ingen kamp at tippe. Og den
    // handler om det, der VENTER efter sidst oprettede dag (dag 6 → hovedrunden),
    // ikke om dagen efter den viste (dag 5 → «Indledende runde · dag 6»), som
    // jo allerede er spillet.
    expect(screen.getByTestId('fase-venter').textContent)
      .toBe('📅 Hovedrunden lægges ind, så snart holdene kendes. Første kamp onsdag 20. januar.');
    expect(screen.getByTestId('fase-venter').textContent).not.toContain('dag 6');
  });

  // «Ingen kamp tilbage» måles på ALLE kampe — en udsat kamp fra en anden
  // dag er også en kamp at tippe. Stod der kun dagens kampe, ville linjen
  // sige «hovedrunden lægges ind», mens en kamp fra dag 3 stadig venter.
  it('en udsat kamp fra en anden dag: ingen ventelinje, selv på en færdig dag', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    const udsat = indledende.map((m) => (m.id === 'd3b'
      ? { ...m, kickoff: new Date(kl18('2027-01-22')), result: null }
      : m));
    setup(hb, '/spil/hvm?runde=6', udsat);
    expect(taeller()).toBe('Dag 6 af 17');
    expect(screen.queryByTestId('fase-venter')).toBeNull();
    // Modprøven: samme dag og tid, men kampen ER spillet → linjen står.
    cleanup();
    setup(hb, '/spil/hvm?runde=6', indledende);
    expect(screen.getByTestId('fase-venter')).toBeInTheDocument();
  });

  it('dagen efter hovedrundens startdag lover fladen ikke en passeret dato', () => {
    vi.setSystemTime(new Date('2027-01-21T08:00:00Z'));
    setup(hb, '/spil/hvm', indledende);
    const t = screen.getByTestId('fase-venter').textContent;
    expect(t).toBe('📅 Hovedrunden skulle være begyndt onsdag 20. januar, men kampene er ikke lagt ind endnu.');
    expect(t).not.toContain('Første kamp');
  });

  it('midt i den indledende runde: ingen ventelinje, "Dag 2 af 17"', () => {
    vi.setSystemTime(new Date('2027-01-14T08:00:00Z'));
    const kommende = indledende.map((m) => (m.round >= 2 ? { ...m, result: null } : m));
    setup(hb, '/spil/hvm', kommende);
    expect(taeller()).toBe('Dag 2 af 17');
    expect(screen.getByText('Indledende runde · dag 2')).toBeInTheDocument();
    expect(screen.queryByTestId('fase-venter')).toBeNull();
    expect(screen.getByTestId('round-nav-next').textContent).toBe('Dag 3 →');
    expect(screen.getByTestId('round-nav-next')).toHaveAttribute('aria-label', 'Næste dag (dag 3)');
  });

  // En kamp fra dag 1 er flyttet til hovedrundens første dag (samme uge).
  // Den lånes ind på dag 7 — og alle tre tekster om den skal tale om DAGE:
  // mærkaten, efterslæbs-linjen og ordet for ugen.
  it('en lånt kamp fra en anden dag: «Dag 1 · point tæller dér» og dage, ikke runder', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    const flyttet = indledende.map((m) => (m.id === 'd1b'
      ? { ...m, kickoff: new Date(kl18('2027-01-20') + 3600000), result: null }
      : m));
    const dag7 = [
      { id: 'd7a', round: 7, home: 'AGF', away: 'Brøndby IF', kickoff: new Date(kl18('2027-01-20')), odds: null, result: null },
      { id: 'd7b', round: 7, home: 'F.C. København', away: 'FC Midtjylland', kickoff: new Date(kl18('2027-01-20') + 7200000), odds: null, result: null },
    ];
    setup(hb, '/spil/hvm?runde=7', [...flyttet, ...dag7]);
    expect(screen.getByTestId('fra-runde').textContent).toBe('Dag 1 · point tæller dér');
    const p = screen.getByTestId('combi-efterslaeb').textContent;
    expect(p).toMatch(/^📅 Én kamp fra en anden dag spilles i samme uge som denne dag og står derfor med herunder: .+–.+ \(dag 1\)\. /);
    expect(p).toContain('Den giver point på sin egen dag — ikke på denne — og den står ikke på kuponen her.');
    // \b: «herunder» indeholder «runde».
    expect(p).not.toMatch(/\brunde|i denne uge/);
  });

  it('hovedrundens første dag er oprettet: "Dag 7 af 17" og "Hovedrunde · dag 1"', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    const dag7 = [
      { id: 'd7a', round: 7, home: 'AGF', away: 'Brøndby IF', kickoff: new Date(kl18('2027-01-20')), odds: null, result: null },
    ];
    setup(hb, '/spil/hvm', [...indledende, ...dag7]);
    expect(taeller()).toBe('Dag 7 af 17');
    expect(screen.getByText('Hovedrunde · dag 1')).toBeInTheDocument();
    // Der ER en kamp at tippe — så ingen ventelinje.
    expect(screen.queryByTestId('fase-venter')).toBeNull();
  });

  it('delingsteksten bærer spillets tegn og dagens navn — ikke ⚽ og "R6"', async () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    mockBets.mockReturnValue({
      betsByMatch: { d6a: { pick: '1', points: 2 }, d6b: { pick: '2', points: 2.5 } }, loading: false,
    });
    setup(hb, '/spil/hvm?runde=6', indledende);
    expect(screen.getByText('Indledende runde · dag 6 · facit')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Del i chatten/ })); });
    const tekst = mockShare.mock.calls[0][0];
    expect(tekst.startsWith('🤾 VM · Indledende runde · dag 6: ')).toBe(true);
    expect(tekst).not.toContain('⚽');
    expect(tekst).not.toMatch(/\bR6\b/);
  });

  it('UDEN kalender: alt spillet giver INGEN ventelinje og den gamle tæller', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    setup({}, '/spil/sl', indledende);
    expect(screen.queryByTestId('fase-venter')).toBeNull();
    expect(taeller()).toBe('Runde 6 af 6');
    expect(screen.getByText('Runde 6')).toBeInTheDocument();
    expect(screen.getByTestId('round-nav-prev').textContent).toBe('← Runde 5');
    expect(screen.getByTestId('round-nav-prev')).toHaveAttribute('aria-label', 'Forrige runde (runde 5)');
  });

  it('UDEN kalender: den lånte kamp og efterslæbs-linjen siger «runde» og «i denne uge» som før', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    const flyttet = indledende.map((m) => (m.id === 'd1b'
      ? { ...m, kickoff: new Date(kl18('2027-01-20') + 3600000), result: null }
      : m));
    const r7 = [{ id: 'd7a', round: 7, home: 'AGF', away: 'Brøndby IF', kickoff: new Date(kl18('2027-01-20')), odds: null, result: null }];
    setup({}, '/spil/sl?runde=7', [...flyttet, ...r7]);
    expect(screen.getByTestId('fra-runde').textContent).toBe('Runde 1 · point tæller dér');
    const p = screen.getByTestId('combi-efterslaeb').textContent;
    expect(p).toMatch(/^📅 Én kamp fra en anden runde spilles i denne uge og står derfor med herunder: .+–.+ \(runde 1\)\. /);
    expect(p).toContain('Den giver point i sin egen runde — ikke i denne — og den står ikke på kuponen her.');
    expect(p).not.toMatch(/\bdag/);
  });

  it('en UGYLDIG kalender tæller ikke — fladen viser de gamle tekster', () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    setup({ ...hb, faser: [{ ...TEST_FASER[0], fra: 2 }, ...TEST_FASER.slice(1)] }, '/spil/hvm', indledende);
    expect(taeller()).toBe('Runde 6 af 6');
    expect(screen.queryByTestId('fase-venter')).toBeNull();
  });

  it('UDEN kalender: delingsteksten er præcis som før (⚽ og R-nummer)', async () => {
    vi.setSystemTime(new Date('2027-01-19T08:00:00Z'));
    mockBets.mockReturnValue({
      betsByMatch: { d6a: { pick: '1', points: 2 }, d6b: { pick: '2', points: 2.5 } }, loading: false,
    });
    setup({ shortName: 'Superliga', emoji: '⚽' }, '/spil/sl?runde=6', indledende);
    expect(screen.getByText('Runde 6 · facit')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Del i chatten/ })); });
    expect(mockShare.mock.calls[0][0].startsWith('⚽ Superliga R6: ')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// KNOCKOUT PÅ KAMPKORTET (delopgave 11, ejerens beslutning §11.1).
// Reglen står ved TIP-KNAPPERNE på hver knockout-kamp — før kampen, hvor den
// skal læses, og efter, hvor den forklarer et X på en kamp, nogen vandt.
// Slutresultatet efter forlængelse står under stillingen efter 60 min, og
// oplæsningen siger, hvad det store tal er.
// ---------------------------------------------------------------------------
describe('FootballTip — knockout', () => {
  const REGEL = 'Knockout: vi tipper stillingen efter 60 min. Uafgjort er X, også når nogen vinder i forlængelsen.';
  const hb = { ...HAANDBOLD_SPIL };
  // Kvartfinalerne er runde 14-15 i testkalenderen.
  const kvart = (extra = {}) => [
    { id: 'q1', round: 14, home: 'AGF', away: 'F.C. København', kickoff: new Date(kl18('2027-01-27')), odds: { 1: 2, X: 7, 2: 2.5 }, result: null, ...extra },
  ];

  it('før kampen: reglen står lige over 1X2-knapperne', () => {
    vi.setSystemTime(new Date('2027-01-26T08:00:00Z'));
    const { container } = setup(hb, '/spil/hvm?runde=14', kvart());
    const regel = screen.getByTestId('ko-regel');
    expect(regel.textContent).toBe(REGEL);
    // Placeringen: i kampkortet, umiddelbart før knapperne.
    expect(regel.closest('.match-card')).not.toBeNull();
    expect(regel.nextElementSibling.className).toBe('pick-grid');
    expect(container.querySelectorAll('[data-testid="ko-regel"]')).toHaveLength(1);
    expect(screen.queryByTestId('kamp-slut')).toBeNull();
  });

  it('efter forlængelse: «30 – 30» med «35-34 e.f.» under — og oplæsningen siger 60 min', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    const { container } = setup(hb, '/spil/hvm?runde=14', kvart({
      homeGoals: 30, awayGoals: 30, result: 'X', slut: { home: 35, away: 34, afgjort: 'forlaenget' },
    }));
    expect(screen.getByTestId('kamp-slut').textContent).toBe('35-34 e.f.');
    // Det synlige span er aria-hidden (oplæsningen siger det fulde navn) —
    // en seende bruger får det som title (fix D, QC-klient 6).
    expect(screen.getByTestId('kamp-slut').getAttribute('title')).toBe('efter forlænget spilletid');
    const score = container.querySelector('.match-card__score');
    expect(score.getAttribute('aria-label')).toBe(
      'Stillingen efter 60 min: AGF 30, F.C. København 30. Slutresultat efter forlænget spilletid: AGF 35, F.C. København 34.',
    );
    expect(score.getAttribute('aria-label')).not.toMatch(/^Slutresultat: /);
    // Én score pr. kort (tripwiren) — slutresultatet har sin egen klasse.
    expect(container.querySelectorAll('.match-card__score')).toHaveLength(1);
    // X er den rigtige knap, og reglen står stadig ved knapperne.
    expect(container.querySelector('.pick--won .pick__label').textContent).toBe('X');
    expect(screen.getByTestId('ko-regel').textContent).toBe(REGEL);
  });

  // Halvlegen er en kvalifikator på stillingen — den må ikke forsvinde af
  // oplæsningen, fordi kampen gik i forlængelse (den står jo på skærmen).
  it('med halvleg: oplæsningen siger pausen også efter en forlængelse', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    const { container } = setup(hb, '/spil/hvm?runde=14', kvart({
      homeGoals: 30, awayGoals: 30, result: 'X', slut: { home: 35, away: 34, afgjort: 'forlaenget' },
      halvlegHome: 14, halvlegAway: 15,
    }));
    expect(container.querySelector('.match-card__score').getAttribute('aria-label')).toBe(
      'Stillingen efter 60 min: AGF 30, F.C. København 30. Slutresultat efter forlænget spilletid: AGF 35, F.C. København 34.'
      + ' Ved pausen stod den 14-15.',
    );
  });

  it('straffekast: «e.str.» og «efter straffekast»', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    const { container } = setup(hb, '/spil/hvm?runde=14', kvart({
      homeGoals: 28, awayGoals: 28, result: 'X', slut: { home: 31, away: 33, afgjort: 'straffe' },
    }));
    expect(screen.getByTestId('kamp-slut').textContent).toBe('31-33 e.str.');
    expect(screen.getByTestId('kamp-slut').getAttribute('title')).toBe('efter straffekast');
    expect(container.querySelector('.match-card__score').getAttribute('aria-label')).toContain('Slutresultat efter straffekast: AGF 31, F.C. København 33.');
  });

  it('afgjort i ordinær tid: reglen, men intet slutresultat — og den gamle oplæsning', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    const { container } = setup(hb, '/spil/hvm?runde=14', kvart({ homeGoals: 31, awayGoals: 29, result: '1' }));
    expect(screen.queryByTestId('kamp-slut')).toBeNull();
    expect(screen.getByTestId('ko-regel')).toBeInTheDocument();
    expect(container.querySelector('.match-card__score').getAttribute('aria-label')).toBe('Slutresultat: AGF 31, F.C. København 29.');
  });

  it('et slut, der modsiger stillingen, vises ikke', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    setup(hb, '/spil/hvm?runde=14', kvart({ homeGoals: 31, awayGoals: 29, result: '1', slut: { home: 31, away: 29, afgjort: 'forlaenget' } }));
    expect(screen.queryByTestId('kamp-slut')).toBeNull();
    expect(screen.queryByText(/e\.f\./)).toBeNull();
  });

  it('den indledende runde er ikke knockout: ingen regel', () => {
    vi.setSystemTime(new Date('2027-01-12T08:00:00Z'));
    setup(hb, '/spil/hvm?runde=1', [{ ...kvart()[0], id: 'i1', round: 1, kickoff: new Date(kl18('2027-01-13')) }]);
    expect(screen.queryByTestId('ko-regel')).toBeNull();
    expect(screen.queryByText(/Knockout:/)).toBeNull();
  });

  it('Superligaen: ingen regel — et slut-felt vises som data, reglen kræver knockout', () => {
    setup({}, '/spil/sl', [{ ...MATCHES[0], homeGoals: 1, awayGoals: 1, result: 'X', slut: { home: 2, away: 1, afgjort: 'forlaenget' } }]);
    expect(screen.queryByTestId('ko-regel')).toBeNull();
    // Data-gaten: et slut-felt, der hænger sammen, VISES — også i en liga
    // (Superligaen får det aldrig; serveren skriver det kun på knockout).
    // Men reglen (evnen) gør ikke: Superligaen har ingen knockout.
    expect(screen.getByTestId('kamp-slut').textContent).toBe('2-1 e.f.');
    expect(screen.queryByText(/Knockout:|60 min/)).toBeNull();
  });

  it('dagens bonus og Chancens ord i en turnering', () => {
    vi.setSystemTime(new Date('2027-01-26T08:00:00Z'));
    mockBets.mockReturnValue({ betsByMatch: { q1: { pick: '1' } }, loading: false });
    setup(hb, '/spil/hvm?runde=14', kvart());
    expect(screen.getByText('🎯 Dagens bonus')).toBeInTheDocument();
    expect(screen.queryByText(/Runde-bonus/)).toBeNull();
    expect(screen.getByText(/Sæt point på spil på ét af dine tips på dagen\./)).toBeInTheDocument();
    expect(screen.queryByText(/tips i runden/)).toBeNull();
  });

  // Modstykket (fix D, TM-D12 blokerende 2): «altid Dagens bonus» gav en grøn
  // suite, for kun turnerings-siden var testet. Superligaens overskrift er
  // P1-fladen — den skal stå, og turneringens ord må ikke.
  it('Superligaen: combi-kortet hedder «🎯 Runde-bonus» — aldrig «Dagens bonus»', () => {
    setup({}, '/spil/sl?runde=1', MATCHES);
    const kort = screen.getByTestId('combi-kort');
    expect(within(kort).getByText('🎯 Runde-bonus')).toBeInTheDocument();
    expect(screen.queryByText(/Dagens bonus/)).toBeNull();
  });

  // Chance-panelet uden et eneste tip: opfordringen bruger dagens ord. En
  // hardkodet «i runden» ville stå grøn uden denne test (T9e).
  it('Chancen uden tips i en turnering: «Tip mindst én kamp på dagen først»', () => {
    vi.setSystemTime(new Date('2027-01-26T08:00:00Z'));
    setup(hb, '/spil/hvm?runde=14', kvart());
    expect(screen.getByText('Tip mindst én kamp på dagen først.')).toBeInTheDocument();
    expect(screen.queryByText(/i runden først/)).toBeNull();
  });

  it('en låst dag: «Dagen er låst» — aldrig «Dagen en» eller «Rundeen»', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    mockBets.mockReturnValue({ betsByMatch: { q1: { pick: '1', chanceStake: 0 } }, loading: false });
    setup(hb, '/spil/hvm?runde=14', kvart());
    expect(screen.getByText(/^Dagen er låst — Chancen kan ikke ændres nu\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/Rundeen|Dagen en|Dagen er låst en/)).toBeNull();
  });

  it('en brugt Chance på en låst kamp: «på denne dag» — ikke «i denne runde»', () => {
    vi.setSystemTime(new Date('2027-01-28T08:00:00Z'));
    mockBets.mockReturnValue({ betsByMatch: { q1: { pick: '1', chanceStake: 4 } }, loading: false });
    setup(hb, '/spil/hvm?runde=14', kvart());
    expect(screen.getByText(/^Chancen er brugt på denne dag — kampen er låst/)).toBeInTheDocument();
    expect(screen.queryByText(/i denne runde/)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// GRUPPEMÆRKET («Gruppe A», «Gruppe I») i stadionets plads på kampkortet.
// To forskellige bogstaver, så en literal falder. Mærket ER `.match-card__venue`
// (håndbold har intet stadion), og ellers er meta-rækken uændret: samme
// elementer som på det samme kort uden grupper (QC Q8).
// ---------------------------------------------------------------------------
describe('FootballTip — gruppemærket', () => {
  const hvm = () => ({ ...HVM27G, eloHistory: [] });
  const metaKlasser = (c, id) => [...c.querySelector(`#kamp-${id} .match-card__meta`).querySelectorAll('*')]
    .map((e) => `${e.tagName}.${e.className}`);

  it('den indledende runde: r1-srb-uru er præcis «Gruppe A», r1-ita-ksa «Gruppe B»', () => {
    const { container } = setup(hvm(), '/spil/hvm2027?runde=1', INDLEDENDE);
    const a = container.querySelector('#kamp-r1-srb-uru .match-card__meta .match-card__venue');
    const b = container.querySelector('#kamp-r1-ita-ksa .match-card__meta .match-card__venue');
    expect(a.textContent).toBe('Gruppe A');
    expect(b.textContent).toBe('Gruppe B');
    expect(a).toHaveAttribute('data-testid', 'kamp-gruppe');
    expect(a.textContent).not.toMatch(/pulje/i);
    // Hver af dagens kampe har sit mærke — programmets gruppe (en uafhængig kilde).
    expect(screen.getAllByTestId('kamp-gruppe').map((e) => e.textContent).sort()).toEqual(INDLEDENDE.filter((m) => m.round === 1).map((m) => `Gruppe ${m.gruppe}`).sort());
  });

  it('intet ANDET nyt element i meta-rækken — kun mærket', () => {
    const med = setup(hvm(), '/spil/hvm2027?runde=1', INDLEDENDE).container;
    const medK = metaKlasser(med, 'r1-srb-uru');
    cleanup();
    const udenGrupper = { ...hvm(), grupper: undefined };
    const uden = setup(udenGrupper, '/spil/hvm2027?runde=1', INDLEDENDE).container;
    const udenK = metaKlasser(uden, 'r1-srb-uru');
    expect(udenK).not.toContain('SPAN.match-card__venue');
    expect(medK.filter((k) => !k.startsWith('SPAN.match-card__venue'))).toEqual(udenK);
    expect(medK.filter((k) => k.startsWith('SPAN.match-card__venue'))).toEqual(['SPAN.match-card__venue match-card__venue--gruppe']);
  });

  it('hovedrunden: «Gruppe I» … «Gruppe IV» af de indledende grupper', () => {
    const kampe = [...INDLEDENDE, ...hovedrundeKampe({}, { runder: [8, 9] })];
    setup(hvm(), '/spil/hvm2027?runde=8', kampe);
    expect(screen.getAllByTestId('kamp-gruppe').map((e) => e.textContent).sort())
      .toEqual(['Gruppe I', 'Gruppe I', 'Gruppe I', 'Gruppe III', 'Gruppe III', 'Gruppe III']);
    cleanup();
    setup(hvm(), '/spil/hvm2027?runde=9', kampe);
    expect(screen.getAllByTestId('kamp-gruppe').map((e) => e.textContent).sort())
      .toEqual(['Gruppe II', 'Gruppe II', 'Gruppe II', 'Gruppe IV', 'Gruppe IV', 'Gruppe IV']);
  });

  it('knockout: intet mærke', () => {
    const kvart = [...INDLEDENDE, { id: 'r14-a', round: 14, home: 'Danmark', away: 'Norge', kickoff: new Date('2027-01-26T17:00:00Z') }];
    const { container } = setup(hvm(), '/spil/hvm2027?runde=14', kvart);
    expect(container.querySelector('#kamp-r14-a')).not.toBeNull();
    expect(screen.queryByTestId('kamp-gruppe')).toBeNull();
    expect(container.querySelector('#kamp-r14-a').textContent).not.toMatch(/Gruppe/);
  });

  // TM: mutationerne `[gruppe && ..., h.venue]` → kun gruppen, og omvendt
  // rækkefølge, overlevede (ingen test havde både gruppe og stadion).
  it('gruppe OG stadion: «Gruppe A · stadion», gruppen først, og kun da må rækken ombrydes', () => {
    const teams = HVM27G.teams.map((t) => (t.name === 'Serbien' ? { ...t, venue: 'Arena Beograd' } : t));
    const { container } = setup({ ...hvm(), teams }, '/spil/hvm2027?runde=1', INDLEDENDE);
    const v = container.querySelector('#kamp-r1-srb-uru .match-card__meta .match-card__venue');
    expect(v.textContent).toBe('Gruppe A · Arena Beograd');
    // Uden gruppe er højre halvdel som før: ingen ombrydning (et langt stadionnavn får sin ellipse).
    expect(v.parentElement.style.flexWrap).toBe('wrap');
    cleanup();
    const uden = setup({ ...hvm(), teams, grupper: undefined }, '/spil/hvm2027?runde=1', INDLEDENDE).container;
    const u = uden.querySelector('#kamp-r1-srb-uru .match-card__meta .match-card__venue');
    expect(u.textContent).toBe('Arena Beograd');
    expect(u.parentElement.style.flexWrap).toBe('');
  });

  it('Superligaen: intet gruppemærke nogen steder', () => {
    const { container } = setup();
    expect(container.querySelectorAll('.match-card').length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/Gruppe/);
    expect(screen.queryByTestId('kamp-gruppe')).toBeNull();
    expect(screen.queryByTestId('kamp-placering')).toBeNull();
  });

  // KAMPEN OM 5. PLADSEN i semifinalernes runde (Spilførerens krav): under
  // overskriften «Semifinaler» skal kortet sige, at den IKKE er en semifinale.
  // Gaten er kampens eget mærke — semierne ved siden af får intet.
  it('kampen om 5. pladsen: mærket «Kampen om 5. pladsen» KUN på den mærkede kamp', () => {
    const dag = [
      ...INDLEDENDE,
      { id: 'r15-ger-den', round: 15, home: 'Tyskland', away: 'Danmark', kickoff: new Date('2027-01-29T16:30:00Z') },
      { id: 'r15-swe-esp', round: 15, home: 'Sverige', away: 'Spanien', kickoff: new Date('2027-01-29T19:30:00Z') },
      { id: 'r15-nor-fra', round: 15, home: 'Norge', away: 'Frankrig', placeringskamp: 5, kickoff: new Date('2027-01-29T14:00:00Z') },
    ];
    const { container } = setup(hvm(), '/spil/hvm2027?runde=15', dag);
    const maerker = screen.getAllByTestId('kamp-placering');
    expect(maerker).toHaveLength(1);
    expect(maerker[0].textContent).toBe('Kampen om 5. pladsen');
    expect(container.querySelector('#kamp-r15-nor-fra [data-testid="kamp-placering"]')).toBe(maerker[0]);
    for (const id of ['r15-ger-den', 'r15-swe-esp']) {
      expect(container.querySelector(`#kamp-${id}`).textContent, id).not.toMatch(/pladsen/);
    }
    // Mærket ombryder som gruppen (krymper aldrig ud af kortet på 360 px).
    expect(maerker[0].parentElement.style.flexWrap).toBe('wrap');
    expect(maerker[0]).toHaveClass('match-card__venue--gruppe');
  });
});

// ---------------------------------------------------------------------------
// PL-FORÅRET: kampene er runde 19-38 — spillet STARTER i runde 19. Tælleren
// skal sige rundenummeret («Runde 19 af 38»), ikke positionen («Runde 1 af 20»),
// og ←-knappen må ikke findes i den første runde (der er ingen runde 18 HER).
// Spillet er spillets egen post i scripts/games.mjs.
// ---------------------------------------------------------------------------
describe('FootballTip — PL-foråret (runde 19-38)', () => {
  const ANDEN = new Date('2027-01-06T20:00:00Z');
  const runde = (r, kickoff) => [
    { id: `r${r}-a`, round: r, home: 'AGF', away: 'F.C. København', kickoff, odds: null, result: null },
    { id: `r${r}-b`, round: r, home: 'Brøndby IF', away: 'FC Midtjylland', kickoff, odds: null, result: null },
  ];
  // Runde 19 (1/1 20:00Z), 20, … og sidste runde 38.
  const FORAAR_KAMPE = [
    ...runde(19, new Date('2027-01-01T20:00:00Z')),
    ...runde(20, ANDEN),
    ...runde(38, new Date('2027-05-23T15:00:00Z')),
  ];

  it('første runde er 19: «Runde 19 af 38», ingen ← — og → peger på runde 20', async () => {
    const { GAMES } = await import('../../../../scripts/games.mjs');
    const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
    vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
    setup({ ...foraar, id: 'sl' }, '/spil/sl', FORAAR_KAMPE);
    expect(screen.getByTestId('round-nav-count').textContent).toBe('Runde 19 af 38');
    expect(screen.queryByTestId('round-nav-prev')).toBeNull();
    expect(screen.getByTestId('round-nav-next').textContent).toContain('Runde 20');
    expect(document.body.textContent).not.toMatch(/Runde 1 af|Runde 18/);
  });
});
