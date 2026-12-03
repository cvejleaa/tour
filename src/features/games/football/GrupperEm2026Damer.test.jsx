// 📊 Grupper med DAME-EM 2026's format (QC 3/12 2026): hovedrundegrupperne
// kommer fra TRE indledende grupper, og kun TO går videre. Teksterne var
// skrevet til herre-VM (to grupper, tre videre) og sagde «fra gruppe A og B
// og C» og «mod de ét andre hold». Assertér på indholdet — og på det, der
// ikke må stå.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'A' } }) }));
vi.mock('firebase/firestore', () => ({
  doc: (...a) => ({ sti: a.slice(1).join('/') }),
  onSnapshot: (ref, cb) => { cb({ exists: () => false, data: () => null }); return () => {}; },
}));

import Grupper, { andreVidereTekst } from './Grupper';
import { GAMES } from '../../../../scripts/games.mjs';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../../../data/haandboldEm2026DamerHold';

const PROGRAM = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/haandbold-em2026-damer-program.json'), 'utf8'));
const GAME = { ...GAMES.find((g) => g.id === 'hem2026-damer'), teams: HAANDBOLD_EM2026_DAMER_HOLD };
const INDLEDENDE = PROGRAM.fixtures.map((f) => ({ id: f.id, round: f.round, home: f.home, away: f.away, kickoff: f.kickoff }));
// Hovedrunde I, dag 8 (10/12): tre kampe med seks hold fra A, B og C.
const DAG8_I = [
  ['Slovenien', 'Island'], ['Ungarn', 'Norge'], ['Rumænien', 'Danmark'],
].map(([home, away], i) => ({ id: `r8-${i}`, round: 8, home, away, kickoff: `2026-12-10T1${5 + i}:00:00Z` }));

const vis = (matches) => render(
  <MemoryRouter initialEntries={['/spil/hem2026-damer?fane=grupper']}>
    <Routes><Route path="/spil/:gameId" element={<Grupper game={GAME} matches={matches} />} /></Routes>
  </MemoryRouter>,
);

describe('📊 Grupper — dame-EM 2026', () => {
  it('seks indledende grupper; hovedrundegruppe II venter med «de to bedste fra gruppe D, E og F»', () => {
    vis([...INDLEDENDE, ...DAG8_I]);
    expect(screen.getByTestId('gruppe-F')).toBeInTheDocument();
    expect(screen.queryByTestId('gruppe-G')).toBeNull();
    expect(screen.getByTestId('gruppe-II').textContent).toBe('Gruppe II · de to bedste fra gruppe D, E og F');
    expect(screen.getByTestId('gruppefase-2').textContent).not.toMatch(/ og E og /);
  });

  it('med én videre ud over holdet selv: «mod det andet hold fra samme gruppe» — aldrig «de ét andre»', () => {
    vis([...INDLEDENDE, ...DAG8_I]);
    const fase2 = screen.getByTestId('gruppefase-2').textContent;
    expect(fase2).toContain('mod det andet hold fra samme gruppe, der også gik videre, tæller med.');
    expect(fase2).not.toMatch(/de ét andre/);
  });

  it('andreVidereTekst: ét → «det andet hold», flere → «de to andre hold» (VM: tre videre)', () => {
    expect(andreVidereTekst(2)).toBe('det andet hold');
    expect(andreVidereTekst(3)).toBe('de to andre hold');
  });
});
