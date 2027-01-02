/**
 * GamePage RENDERET: "Vend tilbage"-kortet er bundet til me.forladt.
 * GamePage.test.jsx tester kun de rene fane-funktioner — Test Manager fandt,
 * at isMember-vagten i useGame kunne fjernes med hele suiten grøn.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../firebase', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));
vi.mock('../features/games/gameActions', () => ({ joinGame: vi.fn().mockResolvedValue({ ok: true }) }));
// Tunge faner og layout ud af billedet — testen handler om kortet før fanerne.
vi.mock('../features/games/GameLayout', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../features/games/GameStandings', () => ({ default: () => null }));
vi.mock('../features/games/GameLeagues', () => ({ default: () => null }));
vi.mock('../features/games/GameProfile', () => ({ default: () => null }));
vi.mock('../features/games/football/FootballTip', () => ({ default: () => null }));
vi.mock('../features/games/football/MyTips', () => ({ default: () => null }));
vi.mock('../features/games/football/PuljeTip', () => ({ default: () => null }));
vi.mock('../features/games/football/EloTable', () => ({ default: () => null }));
vi.mock('../features/games/football/HoldXgListe', () => ({ default: () => null }));
vi.mock('../features/games/football/HoldSide', () => ({ default: () => null }));
vi.mock('../features/games/football/FootballTable', () => ({ default: () => null }));
vi.mock('../features/games/football/FootballHelp', () => ({ default: () => null }));
vi.mock('../components/ScrollRaekke', () => ({ default: ({ children }) => <div>{children}</div> }));

let me = null;
const SL = { id: 'sl', name: 'Superligaen', type: 'football', status: 'open' };
let spil = SL;
vi.mock('../features/games/useGame', async () => {
  const actual = await vi.importActual('../features/games/useGame');
  return {
    ...actual,
    useGame: () => ({
      game: spil,
      me,
      // Samme regel som hooken: forladt er ikke medlem. Testen nedenfor
      // efterprøver KUN kortet — hookens egen regel har sin egen test.
      isMember: me != null && me.forladt !== true,
      matches: [],
      loading: false,
    }),
  };
});

import GamePage from './GamePage';
import { HAANDBOLD_SPIL } from '../test/faseKalender';

function UrlProbe() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}

function renderSide(url = '/spil/sl') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/spil/:gameId" element={<GamePage />} /></Routes>
      <UrlProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => { me = null; spil = SL; });

describe('GamePage — kortet før fanerne', () => {
  it('uden deltagelse: "Deltag i …" og et løfte, der er sandt for arkiv-modellen', () => {
    renderSide();
    expect(screen.getByRole('heading', { name: 'Deltag i Superligaen' })).toBeInTheDocument();
    expect(screen.getByText(/kommer du tilbage i sæsonen, får du din stilling igen/)).toBeInTheDocument();
    expect(screen.queryByText(/så længe du ikke har point/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deltag' })).toBeInTheDocument();
  });

  // En turnering har ingen sæson (QC-klient 2, del 3).
  it('uden deltagelse i en turnering med fasekalender: «kommer du tilbage i turneringen»', () => {
    spil = { ...HAANDBOLD_SPIL, status: 'open' };
    renderSide('/spil/hvm-test');
    expect(screen.getByText(/kommer du tilbage i turneringen, får du din stilling igen\./)).toBeInTheDocument();
    expect(screen.queryByText(/sæson/)).not.toBeInTheDocument();
  });

  it('forladt: "Vend tilbage til …", stillingen står klar, ligaerne skal meldes ind igen — ingen faner', () => {
    me = { uid: 'me', forladt: true, totalPoints: 12.5 };
    renderSide();
    expect(screen.getByRole('heading', { name: 'Vend tilbage til Superligaen' })).toBeInTheDocument();
    expect(screen.getByText(/Din stilling står klar i arkivet/)).toBeInTheDocument();
    expect(screen.getByText(/dine ligaer skal du melde dig ind i igen/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vend tilbage' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  // LIGA-KOPIEN (PL-foråret): løftet står KUN med evnen (harLigaKopi —
  // forgaenger), samme gate som serveren. Ordret, og ikke for den forladte
  // (en tilbagevenden meldes bevidst IKKE ind — det står allerede i kortet).
  it('PL-foråret: Deltag-kortet lover, at ligaerne følger med — ordret; uden forgænger: intet løfte', () => {
    spil = { id: 'pl2627-foraar', name: 'Premier League 2026/27 — forår', type: 'football', status: 'open', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };
    const { unmount } = renderSide('/spil/pl2627-foraar');
    expect(screen.getByTestId('liga-kopi-loefte').textContent).toBe(
      'En administrator vælger, hvilke af ligaerne fra efteråret der følger med. Er din liga valgt, kommer du med i den her, når du melder dig til — så snart ligaens ejer også er med. Samme navn og samme kode.',
    );
    expect(screen.getByTestId('liga-kopi-loefte').textContent).not.toMatch(/Dine ligaer/);
    unmount();
    for (const s of [SL, { ...spil, forgaenger: undefined }]) {
      spil = s;
      const r = renderSide();
      expect(screen.queryByTestId('liga-kopi-loefte'), JSON.stringify(s.forgaenger)).toBeNull();
      expect(document.body.textContent).not.toMatch(/følger med/);
      r.unmount();
    }
    // Forladt i foråret: «Vend tilbage»-kortet — uden løftet.
    spil = { id: 'pl2627-foraar', name: 'PL forår', type: 'football', status: 'open', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };
    me = { uid: 'me', forladt: true };
    renderSide('/spil/pl2627-foraar');
    expect(screen.queryByTestId('liga-kopi-loefte')).toBeNull();
    expect(screen.getByText(/dine ligaer skal du melde dig ind i igen/)).toBeInTheDocument();
  });

  it('aktiv deltager: fanerne, intet kort', () => {
    me = { uid: 'me', totalPoints: 3 };
    renderSide();
    expect(screen.queryByRole('heading', { name: /Deltag i|Vend tilbage/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });
});

describe('GamePage — parametre, der hører til ÉN fane, følger ikke med til den næste', () => {
  // Test Managers overlevende mutation på #225: `next.delete('kamp')` i setTab
  // havde ingen test. ?kamp= fremhæver ét kort på Tip-fanen (og ?hold= viser
  // ét hold på Elo-fanen); bliver de hængende, viser den næste fane noget,
  // brugeren troede han havde forladt — eller intet, hvis man kommer tilbage.
  it('faneskift tørrer ?kamp= og ?hold= af — som ?runde= IKKE tørres af', () => {
    me = { uid: 'me', totalPoints: 3 };
    renderSide('/spil/sl?runde=3&kamp=r3-agf-ob&hold=AGF');
    const faner = screen.getAllByRole('tab');
    const anden = faner.find((f) => f.getAttribute('aria-selected') !== 'true');
    fireEvent.click(anden);
    const url = screen.getByTestId('url').textContent;
    expect(url).toContain('fane=');
    expect(url).toContain('runde=3');
    expect(url).not.toContain('kamp=');
    expect(url).not.toContain('hold=');
  });
});

// LIGAEN FOR ALLE på kortet før fanerne — samme gate som triggeren (harAlleLiga).
describe('GamePage — ligaen for alle på kortet', () => {
  it('Deltag-kortet bærer løftet ordret — hvem der ser hvad, og at man må forlade', () => {
    renderSide();
    expect(screen.getByTestId('alle-liga-loefte').textContent).toBe(
      'Du kommer automatisk med i «Alle i spillet», ligaen med alle i spillet. Alle dér kan se dit navn, dine point og dine tips på kampe, der er gået i gang — og du kan se deres. Du kan forlade ligaen, når du vil, og stadig være med i spillet og dine andre ligaer.',
    );
    expect(screen.queryByTestId('alle-liga-forladt')).toBeNull();
  });

  it('Vend tilbage-kortet: man melder sig SELV ind igen — intet automatisk løfte', () => {
    me = { uid: 'me', forladt: true };
    renderSide();
    expect(screen.getByTestId('alle-liga-forladt').textContent).toBe(
      'Det gælder også «Alle i spillet»: når du er tilbage, melder du dig ind igen med knappen på Ligaer-fanen.',
    );
    expect(screen.queryByTestId('alle-liga-loefte')).toBeNull();
    expect(screen.queryByText(/Du kommer automatisk med/)).toBeNull();
  });

  it('afsluttet spil: intet løfte på nogen af kortene', () => {
    spil = { ...SL, status: 'finished' };
    const { unmount } = renderSide();
    expect(screen.queryByTestId('alle-liga-loefte')).toBeNull();
    unmount();
    me = { uid: 'me', forladt: true };
    renderSide();
    expect(screen.queryByTestId('alle-liga-forladt')).toBeNull();
  });
});
