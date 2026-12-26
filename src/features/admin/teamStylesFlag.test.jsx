// ---------------------------------------------------------------------------
// HOLD-FARVER I ET FLAG-SPIL (QC på flagplanen, fund 3).
//
// Admin-teksten forklarer, hvordan kampkortet vælger mellem hjemme-, ude- og
// 3. farve, og sender ejeren til trøjerne under Mit hold. I et spil med
// landeflag er begge dele falske: badgen er flaget, og trøjeoversigten er
// skjult. Og det er netop her, ejeren sidder og retter farverne — så teksten
// skal sige, hvad farverne FAKTISK gør dér (ring og tema). Samme evne som
// badgen (`harLandeflag`).
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { HAANDBOLD_VM2027_HOLD } from '../../data/haandboldVm2027Hold';

vi.mock('../../firebase', () => ({ db: {} }));
// Mocken registrerer, HVAD der tegnes: teksten i et flag-spil siger, at
// cirklerne ved farverne blot viser farven, og det skal være sandt.
vi.mock('../../components/ClubBadge', () => ({
  default: ({ flag, variant }) => (
    <span data-testid="clubbadge" data-flag={flag ? 'ja' : 'nej'} data-variant={variant ?? 'cirkel'} />
  ),
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: () => Promise.resolve({ exists: () => true, data: () => ({ teamStyles: {} }) }),
}));
vi.mock('../games/gameActions', () => ({ setTeamStyles: vi.fn().mockResolvedValue({ ok: true }) }));

const mockSpil = { current: [] };
vi.mock('../games/useGames', () => ({ useGames: () => ({ games: mockSpil.current, loading: false }) }));

import TeamStylesTab from './TeamStylesTab';

const HB = { id: 'hvm2027', name: 'Håndbold-VM 2027', teams: HAANDBOLD_VM2027_HOLD.slice(0, 3) };
const SL = {
  id: 'sl', name: 'Superligaen',
  teams: [{ name: 'Brøndby IF', short: 'BIF', color: '#003DA5', awayColor: '#FFFFFF', thirdColor: '#FFD200' }],
};

const vis = async (spil) => {
  mockSpil.current = [spil];
  const r = render(<TeamStylesTab />);
  await waitFor(() => expect(screen.getByText(spil.name, { selector: 'strong' })).toBeInTheDocument());
  return r.container.textContent.replace(/\s+/g, ' ');
};

beforeEach(() => { mockSpil.current = []; });

describe('Hold-farver — teksten følger evnen', () => {
  it('flag-spil: siger, at farverne er ring og tema — ikke kampkortets trøjer', async () => {
    const t = await vis(HB);
    expect(screen.getByTestId('teamstyles-flag-tekst')).toBeInTheDocument();
    expect(t).toContain('viser landeflag i stedet for trøjer');
    // Udefarven er ringens anden farve (badges.js `sekundaerAf`) — den gamle
    // ordlyd, der gav hjemmefarven hele ringen, må ikke stå (QC på 3419ff6).
    expect(t).toContain('Ringen om spillernes avatar har hjemmefarven yderst og udefarven som en stribe inderst (er de ens, er ringen ensfarvet)');
    expect(t).not.toContain('Hjemmefarven er ringen');
    expect(t).toContain('spillets tema bliver den første af de tre farver, der har kulør nok til at tone en side.');
    // «Ingen badge» skal have stedet med: Picker tegner STADIG en ClubBadge-
    // cirkel ved hver farve på denne flade, så en ubetinget «tegner ingen
    // badge» modsagde fladen lige under teksten (QC på koden, BØR RETTES).
    expect(t).toContain('tegner ingen badge på kampkortet — cirklerne ved siden af hver farve viser blot farven.');
    expect(t).not.toMatch(/tegner ingen badge\. /);
    // …og naboen tegner faktisk cirkler, uden flag: 3 hold × 3 farver.
    const cirkler = await screen.findAllByTestId('clubbadge');
    expect(cirkler).toHaveLength(9);
    for (const c of cirkler) {
      expect(c.dataset.flag).toBe('nej');
      expect(c.dataset.variant).toBe('cirkel');
    }
    // Det, der IKKE må stå: reglen om ude/3. farve og henvisningen til fanen
    // (VENDT BEVIDST: fanen hedder nu «Navn og hold» — en fraværs-assertion på
    // det gamle navn ville blive tom og bestå, uanset hvad der stod).
    expect(t).not.toMatch(/udeholdet i udefarve/);
    expect(t).not.toMatch(/de to badges ligner/);
    expect(t).not.toMatch(/Navn og hold/);
    expect(t).not.toMatch(/Mit hold/);
  });

  it('Superligaen: kampkortets regel står som før', async () => {
    const t = await vis(SL);
    // Modprøven til fraværs-assertionen ovenfor: her SKAL fanen nævnes — med
    // sit nye navn. Uden den kunne flag-testen bestå på en tekst, der aldrig
    // nævner fanen nogen steder.
    expect(t).toContain('🙂 Navn og hold');
    expect(screen.queryByTestId('teamstyles-flag-tekst')).toBeNull();
    expect(t).toContain('I en kamp vises hjemmeholdet i hjemmefarve og udeholdet i udefarve');
    expect(t).not.toMatch(/landeflag/);
  });
});
