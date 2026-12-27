// Pulje-vælgeren skal vise SPILLETS hold.
//
// Den var det eneste sted i fodbold-fladen, der ikke allerede faldt tilbage på
// `game.teams` — den importerede den danske holdliste direkte. På et engelsk
// spil ville vælgeren derfor have vist tolv danske klubber, og et tip ville
// have været umuligt at afgive rigtigt.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('../../../firebase', () => ({ db: {} }));

// Seerens ligaer og liga-fæller i spillet: styrbare pr. test. Uden mocken
// ville hooken lytte på Firestore og altid give tomme lister, og forbeholdet
// kunne aldrig vises. PuljeTip bruger `useGameStandings` (ÉN lytter for både
// forbehold og afsløring), ikke `useGameLeagues` direkte.
const mockLeagues = { current: [] };
const mockStand = { current: [] };
vi.mock('../useGameStandings', () => ({
  useGameStandings: () => ({
    standings: mockStand.current, leagues: mockLeagues.current, loading: false, error: null,
  }),
}));

// Firestore-lytteren: styrbar pr. test — mockBet.current er spillerens
// gemte pulje-tip (null = intet tip endnu).
const mockBet = { current: null };
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_ref, cb) => {
    cb({ exists: () => mockBet.current != null, data: () => mockBet.current });
    return () => {};
  },
}));

// Afsløringen har sin egen testfil (PuljeAfsloering.test.jsx) og sin egen
// Firestore-læsning (getDocs). Denne fils firestore-mock kender kun
// doc/onSnapshot, så den rigtige komponent ville vælte på et låst spil.
// Her måles PuljeTip — afsløringen erstattes af en markør, der HUSKER sine
// props, så det kan asserteres både HVORNÅR den monteres og HVAD den får med.
// En markør, der ignorerede props, beviste 0 % om koblingen (Test Manager-fund).
const mockAfsloering = vi.fn(() => <div data-testid="pulje-afsloering-mock" />);
vi.mock('./PuljeAfsloering', () => ({
  default: (p) => mockAfsloering(p),
}));

vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'A' } }),
}));

const mockSetPuljeBet = vi.fn().mockResolvedValue({ ok: true });
vi.mock('../gameActions', () => ({ setPuljeBet: (...a) => mockSetPuljeBet(...a) }));

// Fixtures har game.pulje med: komponenten er konfigurations-gated (#8) og
// renderer intet uden pulje — fanen er alligevel data-gated på samme felt.
import PuljeTip, { topTitel, sektionsNavn, puljeLigaForbehold } from './PuljeTip';
import { PREMIER_LEAGUE_TEAMS_2026 } from '../../../data/premierLeagueTeams2026';
import { SUPERLIGA_TEAMS_2026 } from '../../../data/superligaTeams2026';
import { HAANDBOLD_SPIL } from '../../../test/faseKalender';
import {
  HVM27, INDLEDENDE, HOVED, KVART as KVART27, SEMI as SEMI27,
} from '../../../test/hvm2027Faser';

beforeEach(() => {
  vi.clearAllMocks(); mockBet.current = null; mockLeagues.current = []; mockStand.current = [];
});

describe('PuljeTip — holdene kommer fra spillet', () => {
  it('viser de engelske hold på et Premier League-spil', () => {
    render(<PuljeTip game={{ id: 'pl', teams: PREMIER_LEAGUE_TEAMS_2026, pulje: { poolSize: 4, nedSize: 3, facitKilde: 'egneKampe', tabelDeling: false } }} matches={[]} />);
    // PL-konfigurationen har BÅDE top- og bund-sektion, så hvert hold står
    // i to grids — deraf getAllByText (2 = én pr. sektion).
    expect(screen.getAllByText('Arsenal')).toHaveLength(2);
    expect(screen.getAllByText('Manchester City')).toHaveLength(2);
    // …og ingen danske. Dét var fejlen.
    expect(screen.queryByText('Brøndby IF')).not.toBeInTheDocument();
    expect(screen.queryByText('F.C. København')).not.toBeInTheDocument();
  });

  it('viser de danske hold på Superligaen', () => {
    render(<PuljeTip game={{ id: 'sl', teams: SUPERLIGA_TEAMS_2026, pulje: { poolSize: 6 } }} matches={[]} />);
    expect(screen.getByText('Brøndby IF')).toBeInTheDocument();
    expect(screen.queryByText('Arsenal')).not.toBeInTheDocument();
  });

  // Fallbacken må ikke vinde over spillets egne hold — den er kun til et spil,
  // der endnu ikke er seedet.
  it('falder tilbage på Superligaen for et spil uden hold', () => {
    render(<PuljeTip game={{ id: 'nyt', pulje: { poolSize: 6 } }} matches={[]} />);
    expect(screen.getByText('Brøndby IF')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// #8: konfigurationsdrevet pulje — to sektioner, ærlig deadline-tekst, delt
// facit-kilde og "lige nu"-puls. Små egne hold, så tabellen er forudsigelig.
// ---------------------------------------------------------------------------
const HOLD8 = Array.from({ length: 8 }, (_, i) => ({ name: `H${i + 1}`, short: `H${i + 1}` }));
const PL_KONFIG = {
  poolSize: 4, nedSize: 3, perTeam: 4, perfectBonus: 10, facitKilde: 'egneKampe', tabelDeling: false,
  labels: { overskrift: '🎄 Juletabellen', top: 'top 4 juleaften', ned: 'nedrykningszonen', facit: 'stillingen, når alle 18 runder er spillet' },
};
// 4 spillede kampe → 8 hold i tabellen: H1,H3,H5,H7 vandt.
const SPILLEDE = [
  { home: 'H1', away: 'H2', homeGoals: 2, awayGoals: 0 },
  { home: 'H3', away: 'H4', homeGoals: 1, awayGoals: 0 },
  { home: 'H5', away: 'H6', homeGoals: 3, awayGoals: 1 },
  { home: 'H7', away: 'H8', homeGoals: 1, awayGoals: 0 },
];
const plGame = (over = {}) => ({
  id: 'pl', teams: HOLD8, pulje: PL_KONFIG, puljeLockAt: Date.now() + 86400000, ...over,
});

describe('PuljeTip — PL-formen (top + bund)', () => {
  it('UDEN deadline: ærlig "ikke åbnet"-tekst, ingen Gem-knap, knapper slået fra', () => {
    render(<PuljeTip game={plGame({ puljeLockAt: undefined })} matches={[]} />);
    // Den gamle tekst "🟢 Åbent — deadline fastsættes af admin" inviterede til
    // en gemme-knap, rules garanteret afviste (QC-fund). Assertér på begge.
    expect(screen.getByText(/Endnu ikke åbnet — arrangøren har ikke sat en deadline/)).toBeInTheDocument();
    expect(screen.queryByText(/Åbent/)).toBeNull();
    expect(screen.queryByText('Gem pulje-tip')).toBeNull();
    expect(screen.getAllByText('H1')[0].closest('button')).toBeDisabled();
  });

  it('to sektioner med hver sit antal — Gem er låst, til BEGGE er fulde, og gemmer samlet', async () => {
    render(<PuljeTip game={plGame()} matches={[]} />);
    expect(screen.getByText(/Toppen — vælg 4/)).toBeInTheDocument();
    expect(screen.getByText(/Bunden — vælg 3/)).toBeInTheDocument();
    // Overskriften og reglen kommer fra konfigurationen — ikke hårdkodet SL.
    expect(screen.getByText('🎄 Juletabellen')).toBeInTheDocument();
    expect(screen.queryByText(/mesterskabsspillet/)).toBeNull();

    const knap = () => screen.getByText('Gem pulje-tip').closest('button');
    // getAllByText(navn): [0] = top-griddet, [1] = bund-griddet.
    for (const navn of ['H1', 'H2', 'H3', 'H4']) fireEvent.click(screen.getAllByText(navn)[0]);
    expect(knap()).toBeDisabled(); // halvt svar må ikke kunne gemmes (QC-fund)
    expect(screen.getByText(/begge dele gemmes samlet/)).toBeInTheDocument();
    for (const navn of ['H6', 'H7', 'H8']) fireEvent.click(screen.getAllByText(navn)[1]);
    expect(knap()).not.toBeDisabled();
    fireEvent.click(knap());
    await waitFor(() => expect(mockSetPuljeBet).toHaveBeenCalled());
    const [uid, gameId, picks, opts] = mockSetPuljeBet.mock.calls[0];
    expect(uid).toBe('A');
    expect(gameId).toBe('pl');
    expect(picks).toEqual(['H1', 'H2', 'H3', 'H4']);
    expect(opts.relegation).toEqual(['H6', 'H7', 'H8']);
    expect(opts.konfig.poolSize).toBe(4);
  });

  it('et hold kan ikke vælges i BÅDE toppen og bunden (rules-spejl)', () => {
    render(<PuljeTip game={plGame()} matches={[]} />);
    fireEvent.click(screen.getAllByText('H1')[0]); // toppen
    fireEvent.click(screen.getAllByText('H1')[1]); // bunden — skal ignoreres
    expect(screen.getByText('1/4 valgt')).toBeInTheDocument();
    expect(screen.getByText('0/3 valgt')).toBeInTheDocument();
  });

  it('facit-kortet SPLITTER de to spørgsmål — bonus-summen har en forklaring', () => {
    mockBet.current = {
      championship: ['H1', 'H3', 'H5', 'H7'], relegation: ['H2', 'H4', 'H8'],
      correct: 2, points: 8, nedCorrect: 1, nedPoints: 4,
    };
    // Alle kampe spillet → egneKampe-facit findes (klienten regnede før med
    // en 12-holds-antagelse og viste ALDRIG kortet for PL — QC-fund).
    render(<PuljeTip game={plGame()} matches={SPILLEDE} />);
    expect(screen.getByText('Facit: top 4 juleaften')).toBeInTheDocument();
    expect(screen.getByText('Facit: nedrykningszonen')).toBeInTheDocument();
    expect(screen.getByText(/2\/4 rigtige/)).toBeInTheDocument();
    expect(screen.getByText(/1\/3 rigtige/)).toBeInTheDocument();
  });

  // «PÅ VEJ» ER RUNDE-PULJENS. Uden gaten på facitKilde ville PL med et
  // synligt facit og et tip, serveren ikke har afregnet endnu, vise "+8 på
  // vej" og «Top 4 juleaften er lagt ind…» (modstander-fund R3: gaten kunne
  // fjernes med hele suiten grøn). Liga-puljen viser præcis det, den gjorde.
  it('PL: facit synligt, tip IKKE afregnet — ingen "på vej", serverens felter som før', () => {
    mockBet.current = { championship: ['H1', 'H3', 'H5', 'H7'], relegation: ['H2', 'H4', 'H8'] };
    render(<PuljeTip game={plGame()} matches={SPILLEDE} />);
    expect(screen.getByText('Facit: top 4 juleaften')).toBeInTheDocument();
    expect(screen.queryByTestId('pulje-afventer')).toBeNull();
    expect(document.body.textContent).not.toMatch(/på vej|er lagt ind|Pointene skrives/);
    expect(screen.getByText(/0\/4 rigtige · \+0/)).toBeInTheDocument();
  });

  it('"lige nu"-linjen viser pulsen midt i sæsonen — og siger, at intet er afgjort', () => {
    mockBet.current = { championship: ['H1', 'H3', 'H5', 'H7'], relegation: ['H2', 'H4', 'H8'] };
    const medUspillet = [...SPILLEDE, { home: 'H1', away: 'H3', homeGoals: null, awayGoals: null }];
    render(<PuljeTip game={plGame()} matches={medUspillet} />);
    const linje = screen.getByTestId('pulje-ligenu');
    expect(linje.textContent).toContain('Lige nu');
    expect(linje.textContent).toContain('hvis tabellen sluttede i dag');
    expect(linje.textContent).toContain('Intet er afgjort endnu');
    // Vinderne af de 4 kampe er toppen lige nu → 4 af 4; bunden: 2 af 3.
    expect(linje.textContent).toContain('4 af 4');
  });

  it('SL-formen: ét grid, 6 valg, ingen bund-sektion — men EN overskrift', () => {
    render(<PuljeTip game={{ id: 'sl', teams: HOLD8, pulje: { poolSize: 6 }, puljeLockAt: Date.now() + 86400000 }} matches={[]} />);
    expect(screen.queryByText(/Bunden — vælg/)).toBeNull();
    expect(screen.getByText('0/6 valgt')).toBeInTheDocument();
    expect(screen.getByText(/mesterskabsspillet/)).toBeInTheDocument();
    // Overskriften manglede HELT for spil uden bundsektion — antallet stod kun
    // i brødteksten, mens PL sagde det direkte over gitteret.
    expect(screen.getByRole('heading', { name: '🏆 Mesterskabsspillet — vælg 6' })).toBeInTheDocument();
    // Og den må ikke hedde "Toppen": der er ingen bund at være top FOR.
    expect(screen.queryByText(/Toppen — vælg/)).toBeNull();
  });
});

describe('PuljeTip — "lige nu" har brug for nok spillede kampe', () => {
  it('tidligt i sæsonen (færre hold i tabellen end top+bund) vises INGEN "lige nu"-linje', () => {
    // TM-fund: tilstrækkeligheds-vagten (leagueTable(spillede).length <
    // poolSize+nedSize) var udækket. VIGTIGT at der er USPILLEDE kampe med,
    // ellers er "alle spillet" sandt → seasonDone → facit-kortet vises i
    // stedet, og "lige nu" testes aldrig. Her: 1 spillet (2 hold i tabellen)
    // + 1 uspillet → seasonDone=false, men kun 2 < 7 hold → vagten skal
    // undertrykke linjen (mutant uden vagt ville vise "på tomt grundlag").
    mockBet.current = { championship: ['H1', 'H2', 'H3', 'H4'], relegation: ['H6', 'H7', 'H8'] };
    render(<PuljeTip game={plGame()} matches={[
      { home: 'H1', away: 'H2', homeGoals: 1, awayGoals: 0 },
      { home: 'H3', away: 'H4', homeGoals: null, awayGoals: null }, // uspillet
    ]} />);
    expect(screen.queryByTestId('pulje-ligenu')).toBeNull();
  });
});

describe('sektionsNavn + topTitel — overskriften over holdgitteret', () => {
  it('spil MED bund: "toppen", fordi der er en bund at være top for', () => {
    const k = { poolSize: 4, nedSize: 3, labels: { top: 'top 4 juleaften' } };
    expect(sektionsNavn(k)).toBe('toppen');
    expect(topTitel(k)).toBe('🏆 Toppen — vælg 4');
  });

  it('spil UDEN bund: spillets eget ord, med stort begyndelsesbogstav', () => {
    const k = { poolSize: 6, nedSize: 0, labels: { top: 'mesterskabsspillet' } };
    expect(sektionsNavn(k)).toBe('mesterskabsspillet');
    expect(topTitel(k)).toBe('🏆 Mesterskabsspillet — vælg 6');
  });

  it('ANTALLET følger konfigurationen — det var hele pointen med overskriften', () => {
    expect(topTitel({ poolSize: 8, nedSize: 0, labels: { top: 'slutspillet' } }))
      .toBe('🏆 Slutspillet — vælg 8');
  });

  it('LÅST siger den, hvad man HAR — ikke hvad man skal', () => {
    // "vælg 6" over et gitter, man ikke kan vælge i, er en imperativ, ingen
    // kan følge. Efter at overskriften kom til, var den den eneste tekst dér.
    const k = { poolSize: 6, nedSize: 0, labels: { top: 'mesterskabsspillet' } };
    expect(topTitel(k, true)).toBe('🏆 Mesterskabsspillet — dine 6');
    expect(topTitel(k, true)).not.toContain('vælg');
    expect(topTitel({ poolSize: 4, nedSize: 3 }, true)).toBe('🏆 Toppen — dine 4');
  });

  it('tomt eller manglende ord falder tilbage på "Toppen", ikke på et hul', () => {
    // `puljeKonfig` typetjekker labels.top, men ikke længden — en admin kan
    // sætte "". Uden vagten ville overskriften blive "🏆  — vælg 6".
    expect(topTitel({ poolSize: 6, nedSize: 0, labels: { top: '' } }))
      .toBe('🏆 Toppen — vælg 6');
    expect(topTitel({ poolSize: 6, nedSize: 0, labels: { top: '   ' } }))
      .toBe('🏆 Toppen — vælg 6');
    expect(topTitel({ poolSize: 6, nedSize: 0 })).toBe('🏆 Toppen — vælg 6');
  });
});

describe('PuljeTip — den LÅSTE Superliga, som ejeren faktisk kigger på', () => {
  const laastSL = { id: 'sl', teams: HOLD8, pulje: { poolSize: 6 }, puljeLockAt: Date.now() - 1000 };
  const aabenSL = { id: 'sl', teams: HOLD8, pulje: { poolSize: 6 }, puljeLockAt: Date.now() + 86400000 };

  it('overskriften siger "dine 6" — ikke "vælg 6" — og tælleren bliver stående', () => {
    render(<PuljeTip game={laastSL} matches={[]} />);
    expect(screen.getByRole('heading', { name: '🏆 Mesterskabsspillet — dine 6' })).toBeInTheDocument();
    expect(screen.queryByText(/vælg 6/)).toBeNull();
    // Tælleren var skjult, når der var låst. En spiller, der aldrig nåede at
    // tippe, fik dermed ingen besked om det.
    expect(screen.getByText(/0\/6 valgt · låst/)).toBeInTheDocument();
  });

  // R3: SL med det officielle facit synligt og et tip, serveren ikke har
  // afregnet — samme kort som før D10: serverens felter (0/6 · +0), intet
  // "på vej" og ingen runde-sætning.
  it('facit synligt, tip IKKE afregnet: intet "på vej" — kortet er som før', () => {
    mockBet.current = { championship: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6'] };
    const standings = HOLD8.map((t, i) => ({ teamName: t.name, rank: i + 1, played: 0 }));
    render(<PuljeTip game={{ ...laastSL, standings }} matches={[]} />);
    expect(screen.getByText('Facit: mesterskabsspillet')).toBeInTheDocument();
    expect(screen.getByText(/0\/6 rigtige · \+0/)).toBeInTheDocument();
    expect(screen.queryByTestId('pulje-afventer')).toBeNull();
    expect(document.body.textContent).not.toMatch(/på vej|er lagt ind|Pointene skrives/);
  });

  it('ÅBEN: "vælg 6", og tælleren står uden låse-mærket', () => {
    render(<PuljeTip game={aabenSL} matches={[]} />);
    expect(screen.getByRole('heading', { name: '🏆 Mesterskabsspillet — vælg 6' })).toBeInTheDocument();
    expect(screen.getByText('0/6 valgt')).toBeInTheDocument();
    expect(screen.queryByText(/låst/)).toBeNull();
  });

  it('låst gitter mærkes; åbent gør ikke', () => {
    const { container, unmount } = render(<PuljeTip game={laastSL} matches={[]} />);
    expect([...container.querySelectorAll('.pulje-team')].every((k) => k.classList.contains('pulje-team--laast'))).toBe(true);
    unmount();
    const { container: c2 } = render(<PuljeTip game={aabenSL} matches={[]} />);
    expect([...c2.querySelectorAll('.pulje-team')].some((k) => k.classList.contains('pulje-team--laast'))).toBe(false);
  });

  it('"lige nu"-linjen bruger SPILLETS ord for sektionen, ikke "toppen"', () => {
    // Sektionen fik et spil-specifikt navn i overskriften, men linjen sagde
    // stadig "i toppen" — og så stod ordet "toppen" intet andet sted på
    // Superligaens side (QC-fund). De to skal komme fra samme beslutning.
    // Linjen kræver et GEMT pulje-tip: `ligeNuTop` er null uden `bet`.
    mockBet.current = { championship: ['H1', 'H3', 'H5', 'H7', 'H2', 'H4'] };
    const medUspillet = [...SPILLEDE, { home: 'H1', away: 'H3', homeGoals: null, awayGoals: null }];
    render(<PuljeTip game={aabenSL} matches={medUspillet} />);
    const linje = screen.getByTestId('pulje-ligenu');
    expect(linje.textContent).toContain('i mesterskabsspillet');
    expect(linje.textContent).not.toContain('i toppen');
  });

  it('PL beholder "i toppen" — dér ER der en bund at være top for', () => {
    mockBet.current = { championship: ['H1', 'H3', 'H5', 'H7'], relegation: ['H2', 'H4', 'H8'] };
    const medUspillet = [...SPILLEDE, { home: 'H1', away: 'H3', homeGoals: null, awayGoals: null }];
    render(<PuljeTip game={plGame()} matches={medUspillet} />);
    const linje = screen.getByTestId('pulje-ligenu');
    expect(linje.textContent).toContain('i toppen');
    expect(linje.textContent).toContain('i bunden');
  });

  it('"endnu ikke åbnet" mærkes IKKE som låst — dér er dæmpningen det rigtige signal', () => {
    // Ingen puljeLockAt = deadline ikke udledt endnu. Der er ingen spillede
    // kampe, altså ingen pokaler, ingen tæller og ingen gem-knap: et fuldt
    // oplyst, klikbart-udseende gitter ville love noget, det ikke kan holde.
    const { container } = render(<PuljeTip game={{ id: 'sl', teams: HOLD8, pulje: { poolSize: 6 } }} matches={[]} />);
    expect([...container.querySelectorAll('.pulje-team')].some((k) => k.classList.contains('pulje-team--laast'))).toBe(false);
  });
});

describe('Pulje-gitteret — CSS\'en MÅLES, ikke læses', () => {
  // Den første udgave af denne test asserterede på regel-TEKST, og var derfor
  // grøn på en regel, der ikke gjorde noget: undtagelsen
  // `.pulje-team--laast:disabled > * { opacity: 1 }` vejede (0,2,0) mod
  // basisreglens (0,3,0) — `:not()` arver sit arguments specificitet — og tabte
  // uanset kilderækkefølge. Hele det låste gitter stod stadig dæmpet.
  //
  // Jsdom regner faktisk kaskaden for `opacity` med `:not()` og `>`, så
  // effekten kan måles. Det er forskellen på at bevise, at reglen STÅR der, og
  // at den VIRKER.
  const css = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/theme.css'),
    'utf8',
  );
  const blok = css.slice(css.indexOf('.pulje-team {'), css.indexOf('.pulje-team__name {'));

  const maal = (klasser) => {
    document.head.innerHTML = `<style>${blok}</style>`;
    document.body.innerHTML = `<button class="${klasser}" disabled>
      <span class="pulje-team__name">A</span>
      <span class="pulje-team__actual">🏆</span></button>`;
    const knap = document.querySelector('button');
    return {
      navn: getComputedStyle(knap.querySelector('.pulje-team__name')).opacity,
      pokal: getComputedStyle(knap.querySelector('.pulje-team__actual')).opacity,
    };
  };

  it('POKALEN dæmpes aldrig — heller ikke på et felt, der er fravalgt af maks', () => {
    expect(maal('pulje-team').pokal).toBe('1');
  });

  it('et fravalgt felt dæmpes stadig — dæmpningen ER beskeden dér', () => {
    expect(maal('pulje-team').navn).toBe('0.55');
  });

  it('et LÅST felt dæmpes slet ikke', () => {
    // Rød af den gamle to-regel-form: dér målte begge 0.55.
    const laast = maal('pulje-team pulje-team--laast');
    expect(laast.navn).toBe('1');
    expect(laast.pokal).toBe('1');
  });
});

describe('puljeLigaForbehold — puljen tæller ikke i en sent startet liga', () => {
  it('siger INTET, når alle ligaer tæller puljen med', () => {
    expect(puljeLigaForbehold([{ name: 'Kontoret', startRound: 1 }])).toBeNull();
    expect(puljeLigaForbehold([{ name: 'Kontoret', startRound: 3 }])).toBeNull();
    // PULJE_MAKS_STARTRUNDE er 3 — grænsen skal være INDE, ikke ude.
  });

  it('siger INTET uden ligaer — spillets egen skala tæller altid puljen', () => {
    expect(puljeLigaForbehold([])).toBeNull();
    expect(puljeLigaForbehold(null)).toBeNull();
    expect(puljeLigaForbehold(undefined)).toBeNull();
  });

  it('en liga UDEN startrunde tæller puljen med', () => {
    expect(puljeLigaForbehold([{ name: 'Dreamteam' }])).toBeNull();
    expect(puljeLigaForbehold([{ name: 'Dreamteam', startRound: null }])).toBeNull();
  });

  it('NAVNGIVER ligaen og siger først hvad der TÆLLER', () => {
    const t = puljeLigaForbehold([{ name: 'Kontoret', startRound: 20 }]);
    // "Puljen tæller ikke i dine ligaer" ville være usandt: med 2+ ligaer og
    // intet valg viser stillingen SPILLETS skala, hvor puljen altid tæller.
    expect(t).toBe('Puljen tæller i spillets samlede stilling, men tæller ikke i Kontoret.');
    expect(t).not.toContain('dine ligaer');
    // Ordlyden er den samme som de fire andre flader bruger.
    expect(t).toContain('tæller ikke');
  });

  it('opremser flere ligaer på dansk — og tager kun dem, der ikke tæller', () => {
    expect(puljeLigaForbehold([
      { name: 'Kontoret', startRound: 20 },
      { name: 'Familien', startRound: 1 },
      { name: 'Vennerne', startRound: 12 },
    ])).toBe('Puljen tæller i spillets samlede stilling, men tæller ikke i Kontoret og Vennerne.');

    expect(puljeLigaForbehold([
      { name: 'A', startRound: 9 }, { name: 'B', startRound: 9 }, { name: 'C', startRound: 9 },
    ])).toBe('Puljen tæller i spillets samlede stilling, men tæller ikke i A, B og C.');
  });

  it('en liga uden navn får en læselig plads i sætningen', () => {
    expect(puljeLigaForbehold([{ startRound: 20 }]))
      .toContain('en liga uden navn');
  });
});

describe('PuljeTip — forbeholdet på kortet', () => {
  const sl = { id: 'sl', teams: HOLD8, pulje: { poolSize: 6 }, puljeLockAt: Date.now() + 86400000 };

  it('vises ved LØFTET, når seeren har en sent startet liga', () => {
    mockLeagues.current = [{ id: 'k', name: 'Kontoret', startRound: 20 }];
    render(<PuljeTip game={sl} matches={[]} />);
    expect(screen.getByTestId('pulje-liga-forbehold')).toHaveTextContent(
      'Puljen tæller i spillets samlede stilling, men tæller ikke i Kontoret.',
    );
  });

  it('vises IKKE, når alle seerens ligaer tæller puljen med', () => {
    mockLeagues.current = [{ id: 'd', name: 'Dreamteam' }];
    render(<PuljeTip game={sl} matches={[]} />);
    expect(screen.queryByTestId('pulje-liga-forbehold')).toBeNull();
  });
});

describe('PuljeTip — afsløringen monteres KUN når tippet er låst', () => {
  const base = { id: 'sl', teams: HOLD8, pulje: { poolSize: 6 } };

  it('låst: monteres', () => {
    render(<PuljeTip game={{ ...base, puljeLockAt: Date.now() - 1000 }} matches={[]} />);
    expect(screen.getByTestId('pulje-afsloering-mock')).toBeInTheDocument();
  });

  it('åben: IKKE monteret — det ville være at kigge i kortene', () => {
    render(<PuljeTip game={{ ...base, puljeLockAt: Date.now() + 86400000 }} matches={[]} />);
    expect(screen.queryByTestId('pulje-afsloering-mock')).toBeNull();
  });

  it('"endnu ikke åbnet": IKKE monteret — reglen fejler lukket uden deadline', () => {
    // Et forsøg på at læse ville bare give en fejl at sluge.
    render(<PuljeTip game={base} matches={[]} />);
    expect(screen.queryByTestId('pulje-afsloering-mock')).toBeNull();
  });
});

describe('PuljeTip — afsløringen får det, den skal regne på', () => {
  // Låst PL-spil med kampe i gang: "lige nu" findes, facit gør ikke.
  const laastPL = plGame({ puljeLockAt: Date.now() - 1000 });
  const medUspillet = [...SPILLEDE, { home: 'H1', away: 'H3', homeGoals: null, awayGoals: null }];

  it('midt i sæsonen: spillets id, seerens uid, hold, konfiguration, stilling, ligaer og "lige nu" — facit er null', () => {
    mockLeagues.current = [{ id: 'k', name: 'Kontoret', memberUids: ['A', 'B'] }];
    mockStand.current = [{ uid: 'A', name: 'Anna' }, { uid: 'B', name: 'Bo' }];
    render(<PuljeTip game={laastPL} matches={medUspillet} />);
    expect(mockAfsloering).toHaveBeenCalled();
    const p = mockAfsloering.mock.calls.at(-1)[0];
    expect(p.gameId).toBe('pl');
    expect(p.uid).toBe('A');
    // Holdene får visningsnavne på vejen (`vis`) — det er SPILLETS 8 hold.
    expect(p.teams.map((t) => t.name)).toEqual(HOLD8.map((t) => t.name));
    expect(p.konfig).toEqual(expect.objectContaining({ poolSize: 4, nedSize: 3, perTeam: 4, perfectBonus: 10 }));
    expect(p.standings).toBe(mockStand.current);
    expect(p.leagues).toBe(mockLeagues.current);
    expect(p.loading).toBe(false);   // hookens loading, sendt med — ikke udeladt
    // Vinderne af de 4 kampe er toppen lige nu; bunden er 3 af taberne.
    expect(p.ligeNu.top).toEqual(new Set(['H1', 'H3', 'H5', 'H7']));
    expect(p.ligeNu.bund).toBeInstanceOf(Set);
    expect(p.ligeNu.bund.size).toBe(3);
    expect(p.facit).toBeNull();
  });

  it('sæsonslut: facit med top og bund — og "lige nu" er null, så afsløringen selv må falde tilbage', () => {
    render(<PuljeTip game={laastPL} matches={SPILLEDE} />);
    const p = mockAfsloering.mock.calls.at(-1)[0];
    expect(p.facit.top).toEqual(expect.arrayContaining(['H1', 'H3', 'H5', 'H7']));
    expect(p.facit.top).toHaveLength(4);
    expect(p.facit.bund).toHaveLength(3);
    expect(p.ligeNu).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// RUNDE-PULJEN ("semifinalisterne", håndbold-VM). Facit er holdene i en fase
// af kalenderen; teksterne og datoen kommer af kalenderen. Gaten er
// konfigurationen (facitKilde: 'runde'), aldrig sporten.
// ---------------------------------------------------------------------------
describe('PuljeTip — runde-puljen (semifinalisterne)', () => {
  const VM_HOLD = ['DK', 'NO', 'FR', 'ES', 'SE', 'DE', 'HR', 'IS'].map((n) => ({ name: n, short: n }));
  const hvm = (over = {}) => ({
    ...HAANDBOLD_SPIL, teams: VM_HOLD, puljeLockAt: Date.now() + 86400000,
    pulje: { poolSize: 4, facitKilde: 'runde', facitFase: 'Semifinaler', labels: { overskrift: '🏆 Semifinalisterne' } },
    ...over,
  });
  const k = (id, round, home, away, hg = null, ag = null) => ({ id, round, home, away, homeGoals: hg, awayGoals: ag });
  // Kvartfinalerne spillet (runde 14-15). NO taber, men scorer flest — en
  // tabel ville sætte NO i toppen.
  const KVART = [
    k('q1', 14, 'DK', 'NO', 31, 30), k('q2', 14, 'FR', 'ES', 25, 20),
    k('q3', 15, 'SE', 'DE', 27, 26), k('q4', 15, 'HR', 'IS', 24, 23),
  ];
  const SEMI = [k('s1', 16, 'DK', 'FR'), k('s2', 16, 'SE', 'HR')];

  it('spørgsmålet, reglen og HVORNÅR puljen afgøres — fra kalenderen', () => {
    render(<PuljeTip game={hvm()} matches={[]} />);
    expect(screen.getByText('🏆 Semifinalisterne')).toBeInTheDocument();
    expect(screen.getByTestId('pulje-spoergsmaal').textContent).toBe('Hvilke fire hold når semifinalerne?');
    expect(screen.getByTestId('pulje-afgoeres').textContent)
      .toBe('Puljen afgøres, når semifinalerne er lagt ind — de spilles fredag 29. januar.');
    const kort = screen.getByTestId('pulje-spoergsmaal').closest('.card').textContent;
    expect(kort).toContain('Vælg de 4 hold, du tror når semifinalerne');
    expect(kort).toContain('+4 point pr. hold, du rammer');
    expect(kort).toContain('+10 bonus hvis du rammer alle');
    // Liga-sproget må IKKE stå på en turnering.
    expect(kort).not.toMatch(/står i|mesterskabsspillet|slutstilling|Afgøres på/);
    expect(screen.getByRole('heading', { name: '🏆 Semifinalerne — vælg 4' })).toBeInTheDocument();
    expect(screen.queryByText(/Bunden — vælg/)).toBeNull();
  });

  it('efter kvartfinalerne — alle kampe har mål — er der INTET facit og ingen "lige nu"', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'HR'] };
    render(<PuljeTip game={hvm()} matches={KVART} />);
    expect(screen.queryByText(/^Facit:/)).toBeNull();
    // En tabel på tværs af grupper siger intet om semifinalerne.
    expect(screen.queryByTestId('pulje-ligenu')).toBeNull();
    expect(document.body.textContent).not.toContain('Lige nu');
    expect(document.body.textContent).not.toContain('hvis tabellen sluttede i dag');
  });

  // DEN FORRIGE TEST BEVISTE KUN PULJETIPS EGEN LINJE. Deadline var i
  // fremtiden, så afsløringen — som er mocket her — blev aldrig monteret, og
  // dens «Lige nu, hvis tabellen sluttede i dag» kunne stå på skærmen med
  // testen grøn (modstander-fund B1). Her er tippet LÅST: afsløringen
  // monteres og får hverken "lige nu" eller facit. Hvad den så viser, er
  // bevist på den rigtige komponent i PuljeAfsloering.test.jsx.
  it('låst efter kvartfinalerne: afsløringen monteres uden "lige nu" og uden facit', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'HR'] };
    render(<PuljeTip game={hvm({ puljeLockAt: Date.now() - 1000 })} matches={KVART} />);
    expect(screen.getByTestId('pulje-afsloering-mock')).toBeInTheDocument();
    const p = mockAfsloering.mock.calls.at(-1)[0];
    expect(p.konfig.facitKilde).toBe('runde');
    expect(p.ligeNu).toBeNull();
    expect(p.facit).toBeNull();
  });

  it('låst med semifinalerne lagt ind: afsløringen får semifinaleholdene som facit', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'HR'] };
    render(<PuljeTip game={hvm({ puljeLockAt: Date.now() - 1000 })} matches={[...KVART, ...SEMI]} />);
    const p = mockAfsloering.mock.calls.at(-1)[0];
    expect(p.ligeNu).toBeNull();
    expect(p.facit).toEqual({ top: ['DK', 'FR', 'SE', 'HR'], bund: null });
  });

  it('semifinalerne lagt ind, endnu IKKE afregnet: facit med de point, der er på vej', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'NO'] }; // 3 rigtige, ingen points endnu
    render(<PuljeTip game={hvm()} matches={[...KVART, ...SEMI]} />);
    expect(screen.getByText('Facit: semifinalerne')).toBeInTheDocument();
    const afventer = screen.getByTestId('pulje-afventer');
    expect(afventer.textContent).toBe('3/4 rigtige · +12 på vej');
    expect(screen.getByText(/Semifinalerne er lagt ind\. Pointene skrives på stillingen senest ved næste afgjorte kamp\./)).toBeInTheDocument();
    // "0/4 rigtige · +0" var løgnen, før grenen fandtes.
    expect(document.body.textContent).not.toContain('0/4 rigtige');
    // Pokalen står på holdene i semifinalerne — og ikke på NO, der tabte.
    const pokal = (navn) => screen.getAllByText(navn)[0].closest('button').querySelector('[title="Facit"]');
    expect(pokal('DK')).not.toBeNull();
    expect(pokal('HR')).not.toBeNull();
    expect(pokal('NO')).toBeNull();
  });

  it('afregnet: serverens tal, ikke fladens', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'NO'], correct: 3, points: 12 };
    render(<PuljeTip game={hvm()} matches={[...KVART, ...SEMI]} />);
    expect(screen.getByText(/3\/4 rigtige · \+12/)).toBeInTheDocument();
    expect(screen.queryByTestId('pulje-afventer')).toBeNull();
    expect(document.body.textContent).not.toContain('på vej');
  });

  it('en halv semifinale-dag giver intet facit', () => {
    mockBet.current = { championship: ['DK', 'FR', 'SE', 'HR'] };
    render(<PuljeTip game={hvm()} matches={[...KVART, SEMI[0]]} />);
    expect(screen.queryByText(/^Facit:/)).toBeNull();
  });

  // R4b: efter semifinalernes startdag uden facit lovede fladen stadig «de
  // spilles fredag 29. januar» — også efter finalen.
  it('startdagen passeret uden facit: ingen dato, der er gået', () => {
    const nu = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-02-01T12:00:00Z'));
    try {
      const { unmount } = render(<PuljeTip game={hvm({ puljeLockAt: Date.parse('2027-01-13T16:00:00Z') })} matches={KVART} />);
      expect(screen.getByTestId('pulje-afgoeres').textContent)
        .toBe('Puljen afgøres, når semifinalerne er lagt ind — de skulle være begyndt fredag 29. januar.');
      expect(screen.getByTestId('pulje-afgoeres').textContent).not.toContain('spilles');
      unmount();
      // MED facit er sætningen bare reglen igen.
      render(<PuljeTip game={hvm({ puljeLockAt: Date.parse('2027-01-13T16:00:00Z') })} matches={[...KVART, ...SEMI]} />);
      expect(screen.getByTestId('pulje-afgoeres').textContent)
        .toBe('Puljen afgøres, når semifinalerne er lagt ind — de spilles fredag 29. januar.');
    } finally {
      nu.mockRestore();
    }
  });

  it('uden fasen i kalenderen loves ingen dato', () => {
    render(<PuljeTip game={hvm({ faser: undefined })} matches={[]} />);
    expect(screen.getByTestId('pulje-afgoeres').textContent).toBe('Puljen afgøres, når semifinaler er lagt ind.');
  });

  // FORBEHOLDET følger SPILLETS grænse. Med maksStartRunde 8 beholder en liga
  // fra dag 5 puljen; uden feltet (standard 3) mister den den.
  it('liga-forbeholdet bruger spillets puljegrænse', () => {
    mockLeagues.current = [{ name: 'Kontoret', startRound: 5 }];
    const { unmount } = render(<PuljeTip game={hvm()} matches={[]} />);
    expect(screen.getByTestId('pulje-liga-forbehold').textContent).toContain('tæller ikke i Kontoret');
    unmount();
    render(<PuljeTip game={hvm({ pulje: { ...hvm().pulje, maksStartRunde: 8 } })} matches={[]} />);
    expect(screen.queryByTestId('pulje-liga-forbehold')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// «STADIG MED»-PULSEN (planens P2) — på det RIGTIGE spil: 36 hovedrundekampe
// fra dag 8. Linjen udledes af de HELE faser (puljeFacit.stadigMed), aldrig af
// `ligeNu` — de eksisterende fraværs-assertions ovenfor (pulje-ligenu,
// «Lige nu», «hvis tabellen sluttede i dag», p.ligeNu null) bliver stående
// som vagten mod netop det.
// ---------------------------------------------------------------------------
describe('PuljeTip — «stadig med» (runde-puljen)', () => {
  // Deadline passeret (testens ur er i dag, ikke januar 2027).
  const spil = (over = {}) => ({ ...HVM27, puljeLockAt: Date.now() - 1000, ...over });
  const linje = () => screen.queryByTestId('pulje-stadig-med');
  const tip = (championship) => { mockBet.current = { championship }; };

  it('hel hovedrunde + låst + ét udskilt hold: hele teksten — og det, der IKKE må stå', () => {
    tip(['Danmark', 'Norge', 'Uruguay', 'Tyskland']);
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED]} />);
    expect(linje().textContent).toBe('Tre af dine fire er med i hovedrunden — Uruguay er ude.');
    for (const t of ['Lige nu', 'lige nu', 'hvis tabellen sluttede', 'point', '+']) {
      expect(linje().textContent).not.toContain(t);
    }
    // Den gentager ikke kortets «afgøres» (QC Bør 2).
    expect(linje().textContent).not.toMatch(/afgøres/);
  });

  it('kvartfinalerne hele: fasens ord skifter, og to udskilte nævnes', () => {
    tip(['Danmark', 'Norge', 'Sverige', 'Egypten']);
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED, ...KVART27]} />);
    expect(linje().textContent).toBe('To af dine fire er med i kvartfinalerne — Sverige og Egypten er ude.');
  });

  it('alle med og ingen med — uden «point endnu» (Spilfører)', () => {
    tip(['Danmark', 'Norge', 'Sverige', 'Island']);
    const { unmount } = render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED]} />);
    expect(linje().textContent).toBe('Alle dine fire er med i hovedrunden.');
    unmount();
    tip(['Uruguay', 'Angola', 'Kuwait', 'Grækenland']);
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED]} />);
    expect(linje().textContent).toBe('Ingen af dine fire er med i hovedrunden.');
  });

  // FRAVÆR (nye): hver af de fire betingelser alene slukker linjen.
  it('kun den indledende runde: ingen linje (alle er med — «4 af 4» er støj)', () => {
    tip(['Danmark', 'Norge', 'Uruguay', 'Tyskland']);
    render(<PuljeTip game={spil()} matches={INDLEDENDE} />);
    expect(linje()).toBeNull();
  });
  it('ikke låst: ingen linje', () => {
    tip(['Danmark', 'Norge', 'Uruguay', 'Tyskland']);
    render(<PuljeTip game={spil({ puljeLockAt: Date.now() + 86400000 })} matches={[...INDLEDENDE, ...HOVED]} />);
    expect(linje()).toBeNull();
  });
  it('uden tip: ingen linje', () => {
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED]} />);
    expect(linje()).toBeNull();
  });
  it('med facit (semifinalerne lagt ind): ingen linje — facit-kortet tager over', () => {
    tip(['Danmark', 'Norge', 'Uruguay', 'Tyskland']);
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED, ...KVART27, ...SEMI27]} />);
    expect(linje()).toBeNull();
    expect(screen.getByText('Facit: semifinalerne')).toBeInTheDocument();
  });

  it('afsløringen får pulsen — og den er IKKE ligeNu', () => {
    tip(['Danmark', 'Norge', 'Uruguay', 'Tyskland']);
    render(<PuljeTip game={spil()} matches={[...INDLEDENDE, ...HOVED]} />);
    const p = mockAfsloering.mock.calls.at(-1)[0];
    expect(p.stadigMed.hold.size).toBe(24);
    expect(p.stadigMed.fase.navn).toBe('Hovedrunde');
    expect(p.ligeNu).toBeNull();
    // Kun den indledende runde: ingen puls til afsløringen.
    mockAfsloering.mockClear();
    render(<PuljeTip game={spil()} matches={INDLEDENDE} />);
    expect(mockAfsloering.mock.calls.at(-1)[0].stadigMed).toBeNull();
  });

  // Gaten er facit-kilden — en liga-pulje får aldrig linjen, heller ikke låst.
  it('liga-puljen (Superligaen, låst) har aldrig linjen', () => {
    mockBet.current = { championship: SUPERLIGA_TEAMS_2026.slice(0, 6).map((t) => t.name) };
    render(<PuljeTip game={{ id: 'sl', teams: SUPERLIGA_TEAMS_2026, pulje: { poolSize: 6 }, puljeLockAt: Date.now() - 1000 }} matches={[]} />);
    expect(linje()).toBeNull();
    expect(mockAfsloering.mock.calls.at(-1)[0].stadigMed).toBeNull();
  });
});

describe('puljeLigaForbehold — grænsen er et argument', () => {
  it('standarden er den gamle (3); en anden grænse flytter den', () => {
    const ligaer = [{ name: 'Kontoret', startRound: 5 }];
    expect(puljeLigaForbehold(ligaer)).toBe('Puljen tæller i spillets samlede stilling, men tæller ikke i Kontoret.');
    expect(puljeLigaForbehold(ligaer, 8)).toBeNull();
    expect(puljeLigaForbehold(ligaer, 4)).toBe('Puljen tæller i spillets samlede stilling, men tæller ikke i Kontoret.');
  });
});

// ---------------------------------------------------------------------------
// PL-FORÅRET (🏁 Sluttabellen, pulje.officielKampe). «Lige nu» og facit læser
// den OFFICIELLE tabel — her er de to tabeller med vilje UENIGE: forårets egne
// kampe har H20, H19, H18, H17 i toppen, den officielle tabel H1-H4. Den
// gamle kilde (egne kampe) gav pokalerne til de forkerte.
// ---------------------------------------------------------------------------
describe('PuljeTip — PL-foråret: «lige nu» og facit af den officielle tabel', async () => {
  const { GAMES } = await import('../../../../scripts/games.mjs');
  const FORAAR = GAMES.find((g) => g.id === 'pl2627-foraar');
  const HOLD20 = Array.from({ length: 20 }, (_, i) => ({ name: `H${i + 1}`, short: `H${i + 1}` }));
  const tabel = (played) => HOLD20.map((t, i) => ({ rank: i + 1, teamName: t.name, played }));
  // Egne kampe: bunden af tabellen vinder alt.
  const EGNE = [
    { home: 'H20', away: 'H1', homeGoals: 3, awayGoals: 0 },
    { home: 'H19', away: 'H2', homeGoals: 3, awayGoals: 0 },
    { home: 'H18', away: 'H3', homeGoals: 3, awayGoals: 0 },
    { home: 'H17', away: 'H4', homeGoals: 3, awayGoals: 0 },
    { home: 'H5', away: 'H6', homeGoals: null, awayGoals: null },
  ];
  const spil = (standings) => ({ ...FORAAR, teams: HOLD20, standings, puljeLockAt: Date.now() - 86400000 });
  // Pokalen i et hold-felt: knappen med holdnavnet i TOP-gitteret (første forekomst).
  const pokal = (navn) => screen.getAllByText(navn)[0].closest('button').querySelector('.pulje-team__actual');

  it('lige nu (tabel 20 spillet): 🏆 til H1-H4 fra TABELLEN — IKKE til egne kampes vindere', () => {
    mockBet.current = { championship: ['H1', 'H2', 'H20', 'H19'], relegation: ['H18', 'H19', 'H20'] };
    render(<PuljeTip game={spil(tabel(20))} matches={EGNE} />);
    for (const n of ['H1', 'H2', 'H3', 'H4']) {
      expect(pokal(n)?.textContent, n).toBe('🏆');
      expect(pokal(n).getAttribute('title')).toBe('Står der lige nu — intet er afgjort');
    }
    for (const n of ['H20', 'H19', 'H18', 'H17', 'H5']) expect(pokal(n), n).toBeNull();
    // Overskrift og regel er Sluttabellens.
    expect(screen.getByText('🏁 Sluttabellen')).toBeInTheDocument();
    expect(document.body.textContent).toContain('Afgøres på den officielle Premier League-tabel efter alle 38 runder — efterårets kampe tæller med');
    // Spørgsmålet er rent dansk — QC: den første etiket gav «du tror hænger i
    // de 3, der rykker ned».
    expect(document.body.textContent).toContain('du tror hænger i nedrykningszonen, når sæsonen slutter');
    expect(document.body.textContent).not.toContain('hænger i de 3');
    // «Lige nu»: 2 af 4 i toppen (H1, H2); bunden H18-H20: 3 af 3.
    const linje = screen.getByTestId('pulje-ligenu').textContent;
    expect(linje).toContain('2 af 4');
    expect(linje).toContain('3 af 3');
    // Intet facit-kort før tabellen er komplet.
    expect(screen.queryByText(/^Facit:/)).toBeNull();
  });

  it('facit først, når ALLE 20 har spillet 38 — ellers intet facit-kort, heller ikke af egne kampe', () => {
    mockBet.current = { championship: ['H1', 'H2', 'H3', 'H4'], relegation: ['H18', 'H19', 'H20'], correct: 4, points: 26, nedCorrect: 3, nedPoints: 22 };
    const st = tabel(38);
    st[9] = { ...st[9], played: 37 };
    const { unmount } = render(<PuljeTip game={spil(st)} matches={EGNE} />);
    expect(screen.queryByText('Facit: top 4, når sæsonen slutter')).toBeNull();
    unmount();
    render(<PuljeTip game={spil(tabel(38))} matches={EGNE} />);
    expect(screen.getByText('Facit: top 4, når sæsonen slutter')).toBeInTheDocument();
    expect(screen.getByText('Facit: nedrykningszonen, når sæsonen slutter')).toBeInTheDocument();
    for (const n of ['H1', 'H2', 'H3', 'H4']) expect(pokal(n)?.getAttribute('title'), n).toBe('Facit');
    expect(pokal('H20')).toBeNull();
  });
  // KOMPLET TABEL, IKKE AFREGNET ENDNU (tabel-synken afregner bagefter —
  // sekunder normalt, timer hvis den fejler). Tallene er endelige og «på vej»
  // — ikke «0/4 rigtige · +0» på et perfekt tip (QC).
  it('komplet tabel, ikke afregnet: endelige tal «på vej» for top OG bund — aldrig «0/4 · +0»', () => {
    mockBet.current = { championship: ['H1', 'H2', 'H3', 'H4'], relegation: ['H18', 'H19', 'H20'] };
    render(<PuljeTip game={spil(tabel(38))} matches={EGNE} />);
    expect(screen.getByTestId('pulje-afventer').textContent).toBe('4/4 rigtige · +26 på vej');
    expect(screen.getByTestId('pulje-afventer-ned').textContent).toBe('3/3 rigtige · +22 på vej');
    const t = document.body.textContent;
    expect(t).toContain('Den officielle tabel er komplet. Pointene skrives på stillingen, så snart puljen er afregnet.');
    expect(t).not.toMatch(/0\/4 rigtige|0\/3 rigtige|næste afgjorte kamp|Intet er afgjort endnu/);
    // Intet klokkeslæt-løfte (QC-rest): afregningen venter på tabel-synken.
    expect(t).not.toMatch(/næste time/);
  });

  it('afregnet: de grønne server-tal — intet «på vej»', () => {
    mockBet.current = { championship: ['H1', 'H2', 'H3', 'H4'], relegation: ['H18', 'H19', 'H20'], correct: 4, points: 26, nedCorrect: 3, nedPoints: 22 };
    render(<PuljeTip game={spil(tabel(38))} matches={EGNE} />);
    expect(screen.queryByTestId('pulje-afventer')).toBeNull();
    expect(screen.queryByTestId('pulje-afventer-ned')).toBeNull();
    expect(document.body.textContent).toContain('3/3 rigtige · +22');
    expect(document.body.textContent).not.toContain('på vej');
  });
});
