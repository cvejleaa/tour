// HelpPage i PLATFORM-tilstand: "Spillene lige nu" skal AFLEDES af den levende
// games-collection — den hardkodede liste stod med Touren som "i gang" efter
// sin afslutning og uden PL. Counter-proofs binder afledningen: status kommer
// fra data (et afsluttet spil må ALDRIG stå "i gang"), skjulte spil annonceres
// ikke, halen lover kun det, spillet kan holde (Guide kun for medlemmer), og
// pulje-linjen afledes af spillets egne labels.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../lib/platform', async (orig) => ({ ...(await orig()), PLATFORM_MODE: true }));

const mockUse = vi.fn();
// useGames mockes; splitGames er den ÆGTE (så afledningen testes, ikke en kopi).
vi.mock('../features/games/useGames', async (orig) => ({
  ...(await orig()),
  useGames: () => mockUse(),
}));

import HelpPage from './HelpPage';
import { HAANDBOLD_SPIL, TEST_FASER } from '../test/faseKalender';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const VM = {
  id: 'vm2026', name: 'VM 2026', emoji: '⚽', type: 'football',
  status: 'finished', joinable: false, externalUrl: 'https://vm.vejleaa.dk', order: 1,
};
const TOUR = {
  id: 'tour2026', name: 'Tour de France 2026', emoji: '🚴', type: 'cycling',
  status: 'finished', joinable: false, externalUrl: 'https://tour.vejleaa.dk', order: 2,
};
const SL = {
  id: 'superliga2627', name: 'Superligaen 2026/27', emoji: '⚽', type: 'football',
  status: 'open', joinable: true, order: 3,
  // SPEJLER DEN ÆGTE games.mjs-post: pulje UDEN labels. Ordene skal komme fra
  // puljeKonfigs defaults — et fixture med opfundne labels bekræftede sig selv
  // og skjulte, at en rå g.pulje.labels-læsning fjernede SL's pulje-linje
  // (QC-fund på 6341f42).
  pulje: { poolSize: 6 },
};
const PL = {
  id: 'pl2627-efteraar', name: 'Premier League 2026/27 — efterår', emoji: '⚽', type: 'football',
  status: 'open', joinable: true, order: 4,
  pulje: { poolSize: 4, nedSize: 3, labels: { top: 'top 4 juleaften', ned: 'nedrykningszonen juleaften' } },
};

function renderMed(games, myIds = [], loading = false) {
  mockUse.mockReturnValue({ games, myGameIds: new Set(myIds), loading });
  return render(<MemoryRouter><HelpPage /></MemoryRouter>);
}

// Håndbold-VM: en redaktionel post (grundformen) — og knockout-reglen AFLEDT
// af spillets fasekalender, så den hverken kan mangle eller stå på et spil
// uden knockout.
describe('HelpPage (platform) — håndbold-VM', () => {
  beforeEach(() => { mockUse.mockReset(); });
  const HVM = { ...HAANDBOLD_SPIL, id: 'hvm2027', status: 'open', joinable: true, order: 5 };

  it('posten og knockout-reglen fra kalenderen', () => {
    const { container } = renderMed([SL, HVM], []);
    expect(container.textContent).toContain('Tip VM-kampene i håndbold dag for dag (1X2).');
    expect(container.textContent).toContain('Knockout: vi tipper stillingen efter 60 min. Uafgjort er X, også når nogen vinder i forlængelsen.');
    // Reglen står ÉN gang — ved håndboldspillet, ikke ved Superligaen.
    expect(container.textContent.split('Knockout:').length).toBe(2);
  });

  it('uden knockout-faser: ingen regel', () => {
    const { container } = renderMed([{ ...HVM, faser: TEST_FASER.slice(0, 2) }], []);
    expect(container.textContent).not.toContain('Knockout:');
  });

  it('Superligaen og PL: ingen knockout-regel', () => {
    const { container } = renderMed([VM, TOUR, SL, PL], ['superliga2627']);
    expect(container.textContent).not.toMatch(/Knockout|60 min/);
  });
});

describe('HelpPage (platform) — Spillene lige nu afledes af games-collectionen', () => {
  beforeEach(() => { mockUse.mockReset(); });

  it('status kommer fra DATA: afsluttede spil står "Afsluttet" — og "I gang" findes ikke, når intet spil er i gang', () => {
    renderMed([VM, TOUR, SL, PL], ['superliga2627']);
    // Begge afsluttede spil bærer det ærlige badge …
    expect(screen.getAllByText('Afsluttet').length).toBe(2);
    // … og løgnen fra den hardkodede liste kan ikke opstå: intet "i gang"
    // uden et live-spil i data. (Det var præcis Tour-fejlen.)
    expect(screen.queryByText(/i gang/i)).toBeNull();
    // De åbne spil viser deres data-status.
    expect(screen.getAllByText('Åben').length).toBe(2);
  });

  it('PL vises nu — med navn fra data og Deltag-opfordring til ikke-medlemmer', () => {
    renderMed([VM, TOUR, SL, PL], ['superliga2627']);
    expect(screen.getByText('Premier League 2026/27 — efterår')).toBeInTheDocument();
    // Halen lover kun det, spillet kan holde: medlem (SL) → Guide-fanen,
    // ikke-medlem (PL) → Deltag. Præcis én af hver.
    expect(screen.getAllByText(/Fuld guide inde i spillet/).length).toBe(1);
    expect(screen.getAllByText(/for at være med/).length).toBe(1);
  });

  // «samme liste som under 🎮 Spil» gælder også RÆKKEFØLGEN: oversigtens
  // sektioner (mine, andre, åbne, afsluttede), hver nyeste først. Før stod
  // listen efter order stigende — VM, Tour, SL, PL — med de afsluttede øverst.
  it('rækkefølgen er oversigtens: mine, åbne, så de afsluttede nederst — nyeste først', () => {
    const { container } = renderMed([VM, TOUR, SL, PL], ['superliga2627']);
    const t = container.textContent;
    const pos = (navn) => {
      const i = t.indexOf(navn);
      expect(i).toBeGreaterThan(-1);
      return i;
    };
    const raekke = ['Superligaen 2026/27', 'Premier League 2026/27 — efterår', 'Tour de France 2026', 'VM 2026']
      .map(pos);
    expect(raekke).toEqual([...raekke].sort((a, b) => a - b));
    // Et afsluttet spil står efter et åbent, man kan tilmelde sig.
    expect(pos('VM 2026')).toBeGreaterThan(pos('Premier League 2026/27 — efterår'));
  });

  // Et AKTIVT eksternt spil står under «Andre spil» på 🎮 Spil — og dermed
  // mellem mine og de åbne her. Uden dette fixture kunne `andre` fjernes helt
  // fra listen (eller byttes med de åbne) med grøn suite (Test Manager-bør).
  it('et aktivt eksternt spil står i listen — mellem mine og de åbne', () => {
    const vmLive = { ...VM, status: 'live' };
    const { container } = renderMed([vmLive, SL, PL], ['superliga2627']);
    const t = container.textContent;
    const pos = (navn) => {
      const i = t.indexOf(navn);
      expect(i).toBeGreaterThan(-1);
      return i;
    };
    expect(pos('Superligaen 2026/27')).toBeLessThan(pos('VM 2026'));
    expect(pos('VM 2026')).toBeLessThan(pos('Premier League 2026/27 — efterår'));
    expect(screen.getByRole('link', { name: /åbn spillet/ }).getAttribute('href')).toBe('https://vm.vejleaa.dk');
  });

  it('et SKJULT spil annonceres aldrig (samme synlighed som 🎮 Spil)', () => {
    const skjult = { id: 'hemmelig', name: 'Hemmeligt spil', emoji: '🤫', status: 'open', joinable: false, order: 9 };
    renderMed([SL, skjult], []);
    expect(screen.queryByText('Hemmeligt spil')).toBeNull();
    expect(screen.getByText('Superligaen 2026/27')).toBeInTheDocument();
  });

  it('pulje-linjen går gennem puljeKonfig: PL får sine egne labels, SL får DEFAULT-ordene uden labels i posten', () => {
    renderMed([VM, TOUR, SL, PL], ['superliga2627']);
    // PL: egne labels fra data.
    expect(screen.getByText('top 4 juleaften')).toBeInTheDocument();
    expect(screen.getByText('nedrykningszonen juleaften')).toBeInTheDocument();
    // SL: posten har INGEN labels (som i games.mjs) — "mesterskabsspillet" kan
    // KUN komme fra puljeKonfigs defaults. En rå g.pulje.labels-læsning ville
    // fjerne hele SL's pulje-linje og gøre denne assertion rød.
    expect(screen.getByText('mesterskabsspillet')).toBeInTheDocument();
    // Kun spil MED pulje får linjen (SL + PL = 2); Tour/VM har ingen.
    expect(screen.getAllByText(/Dertil et pulje-tip/).length).toBe(2);
  });

  // En turnering med runde-pulje: holdene NÅR semifinalerne. «står i» er
  // liga-sprog — og de to liga-puljer siger det stadig.
  it('runde-puljen: «hvem der når semifinalerne» — ligaerne siger stadig «står i»', () => {
    const HVM = {
      ...HAANDBOLD_SPIL, id: 'hvm2027', name: 'Håndbold-VM 2027', emoji: '🤾', type: 'football',
      status: 'open', joinable: true, order: 5,
      pulje: { poolSize: 4, facitKilde: 'runde', facitFase: 'Semifinaler' },
    };
    const { container } = renderMed([SL, PL, HVM]);
    const t = container.textContent;
    expect(t).toContain('Dertil et pulje-tip om, hvem der når semifinalerne.');
    expect(t).not.toContain('hvem der står i semifinalerne');
    expect(t).toContain('Dertil et pulje-tip om, hvem der står i mesterskabsspillet.');
    expect(t).toContain('Dertil et pulje-tip om, hvem der står i top 4 juleaften');
  });

  it('eksterne spil (VM + Tour) vises som link-ud med deres egen URL fra data', () => {
    renderMed([VM, TOUR, SL, PL], []);
    const links = screen.getAllByRole('link', { name: /åbn spillet/ });
    const hrefs = links.map((a) => a.getAttribute('href')).sort();
    expect(hrefs).toEqual(['https://tour.vejleaa.dk', 'https://vm.vejleaa.dk']);
  });

  it('et NYT ukendt spil mangler måske tekst, men lyver aldrig: navn + status + generisk hale', () => {
    const nyt = { id: 'x2027', name: 'X-ligaen 2027', emoji: '🏐', status: 'open', joinable: true, order: 5 };
    renderMed([nyt], []);
    expect(screen.getByText('X-ligaen 2027')).toBeInTheDocument();
    expect(screen.getByText('Åben')).toBeInTheDocument();
    expect(screen.getByText(/for at være med/)).toBeInTheDocument();
  });

  it('tom liste er en henvisning, ikke en tavs tom overskrift — og loading siger Henter', () => {
    const { unmount } = renderMed([], []);
    expect(screen.getByText(/Se alle spil under/)).toBeInTheDocument();
    unmount();
    renderMed([], [], true);
    expect(screen.getByText(/Henter spillene/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// LICENSEN FOR LANDEFLAGENE. MIT kræver, at notitsen følger med filerne, og
// Vite skriver ingen licensfil for assets — derfor public/licenser.txt og en
// linje her, der peger på den. Filen er et SPEJL af pakkens LICENSE, bundet
// af testen: opgraderes flag-icons med en ny notits, er spejlet rødt.
// ---------------------------------------------------------------------------
describe('HelpPage (platform) — licensen for landeflagene', () => {
  beforeEach(() => { mockUse.mockReset(); });

  it('nævner flag-icons, MIT og forfatteren — og linker til licenser.txt', () => {
    renderMed([SL], []);
    const linje = screen.getByTestId('licenser');
    expect(linje.textContent.replace(/\s+/g, ' ')).toContain('Landeflagene er fra flag-icons af Panayiotis Lipiridis (MIT-licens).');
    expect(linje.textContent).toContain('der hentes intet fra andre');
    const link = linje.querySelector('a');
    expect(link.getAttribute('href')).toBe('/licenser.txt');
  });

  // ET ALMINDELIGT LINK, IKKE <Link>. Filen er ikke en rute i appen: en
  // router-Link ville fange klikket (preventDefault) og vise appens tomme
  // side i stedet for licensteksten. Klikket her skal altså gå UBERØRT
  // igennem appen; testen stopper det selv bagefter (jsdom kan ikke navigere).
  it('klik på licenser.txt fanges ikke af routeren', () => {
    renderMed([SL], []);
    const link = screen.getByTestId('licenser').querySelector('a');
    let fangetAfAppen = null;
    const efterAppen = (e) => { fangetAfAppen = e.defaultPrevented; e.preventDefault(); };
    window.addEventListener('click', efterAppen);
    try {
      fireEvent.click(link);
    } finally {
      window.removeEventListener('click', efterAppen);
    }
    expect(fangetAfAppen).toBe(false);
  });

  it('public/licenser.txt bærer pakkens LICENSE ordret', () => {
    const rod = process.cwd();
    const licens = readFileSync(resolve(rod, 'node_modules/flag-icons/LICENSE'), 'utf8').trim();
    const vores = readFileSync(resolve(rod, 'public/licenser.txt'), 'utf8');
    expect(vores).toContain(licens);
    expect(vores).toContain('flag-icons 7.6.0');
    // Versionen i filen er den, der er låst i package.json (--save-exact).
    const pkg = JSON.parse(readFileSync(resolve(rod, 'package.json'), 'utf8'));
    expect(pkg.dependencies['flag-icons']).toBe('7.6.0');
  });
});

// NAVN OG EMOJI PR. SPIL (QC): siden sagde «Profilen følger dig på tværs af
// alle spillene» — det er ikke længere hele sandheden. Assertér det nye løfte
// og fraværet af det gamle.
describe('HelpPage (platform) — profil og navn pr. spil', () => {
  beforeEach(() => { mockUse.mockReset(); });
  it('siger, at navn og emoji kan vælges pr. spil under «Navn og hold»', () => {
    renderMed([SL], []);
    const t = screen.getByTestId('hjaelp-profil').textContent.replace(/\s+/g, ' ');
    expect(t).toContain('dit fælles navn og emoji');
    expect(t).toContain('Dem bruger alle spil, hvor du ikke har valgt andet');
    expect(t).toContain('«🙂 Navn og hold»');
    expect(t).toContain('andet navn og en anden emoji i netop dét spil');
    expect(t).toContain('dit fælles navn med småt under dit spil-navn i stillingen');
    expect(t).not.toMatch(/følger dig på tværs af alle spillene/);
  });
});

// LIGAEN FOR ALLE: siden siger, at den findes i hvert spil, at man kommer med
// automatisk og kan forlade den — og at dens væg kun er bottens (D2/D3).
describe('HelpPage (platform) — ligaen for alle', () => {
  beforeEach(() => { mockUse.mockReset(); });
  it('nævner ligaen, automatikken og vejen ud og ind — og bot-væggen', () => {
    const { container } = renderMed([SL], []);
    expect(screen.getByTestId('hjaelp-alle-liga-platform').textContent.replace(/\s+/g, ' ')).toBe(
      ' I hvert spil er der desuden ligaen «Alle i spillet», som du kommer med i automatisk, når du tilmelder dig. Du kan forlade den — og melde dig ind igen — under spillets 👥 Ligaer.',
    );
    const t = container.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Væggen i «Alle i spillet» er Runde-Bottens — dér skriver kun botten, og den giver ingen adgang til beskeder.');
    expect(t).not.toMatch(/ingen kan se/i);
  });
});

// PL-FORÅRET: spillets EGEN post i scripts/games.mjs (afsløret, så den står
// på siden). Blurben er forårets — fortsættelsen, alle starter på 0, Elo
// fortsætter — og efterårets blurb står ikke ved det.
describe('HelpPage (platform) — PL-foråret', () => {
  beforeEach(() => { mockUse.mockReset(); });

  it('egen blurb: anden halvleg, alle starter på 0, Elo fra efterårets slutrating', async () => {
    const { GAMES } = await import('../../scripts/games.mjs');
    const foraar = { ...GAMES.find((g) => g.id === 'pl2627-foraar'), joinable: true };
    const { container } = renderMed([SL, foraar], []);
    const t = container.textContent.replace(/\s+/g, ' ');
    expect(screen.getByText('Premier League 2026/27 — forår')).toBeInTheDocument();
    expect(t).toContain('Anden halvleg af Premier League: tip forårets kampe runde for runde (1X2).');
    expect(t).toContain('Alle starter på 0 — men holdenes Elo fortsætter fra efterårets slutrating.');
    // Ikke efterårets blurb ved foråret (den nævner hverken forår eller 0).
    expect(t).not.toContain('Tip Premier League-kampene runde for runde (1X2).');
  });
});
