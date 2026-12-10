// Tests for 📥 Læg næste fases kampe ind (FaseKampe.jsx, D9).
//
// Fladen opretter kampe i produktion gennem serveren, og en oprettet kamp kan
// ikke slettes i appen. Testene binder derfor: at advarslen står ORDRET (og
// at «Hent» ikke står for et spil UDEN kilde — VM 2027 taster i hånden; dame-EM
// har «📋 Hent fra EHF», bundet nedenfor), at formularens rullelister er
// spillets egne hold, at det, der sendes, er de rå felter (ingen fortolkning
// i klienten), at tør-kørslens tabel viser tiden i dansk tid, at
// «Opret»-knappen KUN findes efter en tør-kørsel uden fejl og forsvinder, når
// et felt ændres, og at confirm navngiver kampene og advarslen.
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor, within,
} from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
const mockGetDocs = vi.fn();
vi.mock('firebase/firestore', () => ({
  collection: (...a) => ({ __sti: a.slice(1) }),
  getDocs: (...a) => mockGetDocs(...a),
}));
const mockOpret = vi.fn();
const mockRet = vi.fn();
const mockHent = vi.fn();
vi.mock('./adminActions', () => ({
  callOpretFaseKampe: (...a) => mockOpret(...a),
  callRetFaseKampKickoff: (...a) => mockRet(...a),
  callHentFaseKampe: (...a) => mockHent(...a),
}));

import FaseKampe, {
  KNAP_TEKST, ADVARSEL_FORTRYD, FORKLARING, SYNK_OVERSKRIVER, retteKandidater, forudfyldDato, rundensDatoListe,
  fletForslag, krydsTjek, fremmedeRaekker, hentKnapTekst, udfyldtTekst, tomHentTekst, tidManglerTekst, alleredeIRaekkerneTekst,
  kampeTilServer, pladserForDato, maerkeAfvigelseTekst,
} from './FaseKampe';
import { TEST_FASER, TEST_FASER_EN_KVARTRUNDE } from '../../test/faseKalender';
import { GAMES } from '../../../scripts/games.mjs';
import { HAANDBOLD_VM2027_HOLD } from '../../data/haandboldVm2027Hold';
import { HAANDBOLD_EM2026_DAMER_HOLD } from '../../data/haandboldEm2026DamerHold';
import { grupperOversigt } from '../../lib/grupper';
import {
  HVM27G, INDLEDENDE as HVM_INDLEDENDE, medFacit, hovedrundeKampe, GRUPPE_A_KNAEK, A_KNAEK_ORDEN,
} from '../../test/hvm2027Grupper';

const HVM = { ...GAMES.find((g) => g.id === 'hvm2027'), id: 'hvm2027', teams: HAANDBOLD_VM2027_HOLD };
// Kvartfinalerne som én runde over tir 26/1 + ons 27/1 (sidsteDato).
const HVM_EN = { ...HVM, faser: TEST_FASER_EN_KVARTRUNDE };

const STATUS = {
  faser: [{ navn: 'Hovedrunde', har: 0, antalKampe: 36 }],
  aabneDage: [{ runde: 8, etiket: 'Hovedrunde · dag 1 (ons 20/1)', dato: '2027-01-20', har: 0, forventet: 6 }],
  linjer: ['Hovedrunde: 0 af 36 kampe er lagt ind.', 'Dage, der mangler kampe og stadig kan få dem: Hovedrunde · dag 1 (ons 20/1) 0 af 6.'],
};
const PLAN = {
  dryRun: true, skrevet: false, aftryk: 'aftryk-1', status: STATUS, puljeAfgoeres: false,
  nye: [{ id: 'r8-den-nor', round: 8, etiket: 'Hovedrunde · dag 1', home: 'Danmark', away: 'Norge', kickoff: 1, tid: 'ons 20/1 kl. 18.00', odds: { 1: 1.4, X: 9.5, 2: 4.25 } }],
  fejl: [],
  advarsler: ['Hovedrunde · dag 1 (ons 20/1): 1 af 6 kampe efter denne oprettelse. Læg helst hele dagen ind ad gangen — Tip-siden ser færdig ud med en halv dag.'],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockOpret.mockResolvedValue({ ok: true, data: { ...PLAN, nye: [], advarsler: [] } });
});

async function aabn(game = HVM) {
  render(<FaseKampe game={game} />);
  fireEvent.click(screen.getByRole('button', { name: KNAP_TEKST }));
  await screen.findByText('Hovedrunde: 0 af 36 kampe er lagt ind.');
}

function udfyld(i, { dato, tid, hjemme, ude }) {
  if (dato != null) fireEvent.change(screen.getByLabelText(`Dato, kamp ${i}`), { target: { value: dato } });
  fireEvent.change(screen.getByLabelText(`Tid (dansk tid), kamp ${i}`), { target: { value: tid } });
  fireEvent.change(screen.getByLabelText(`Hjemmehold, kamp ${i}`), { target: { value: hjemme } });
  fireEvent.change(screen.getByLabelText(`Udehold, kamp ${i}`), { target: { value: ude } });
}

describe('📥 Læg næste fases kampe ind', () => {
  it('knappen siger «Læg … ind» — aldrig «Hent» — og panelet bærer advarslen ordret', async () => {
    await aabn();
    expect(screen.getByRole('button', { name: '📥 Læg næste fases kampe ind' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(ADVARSEL_FORTRYD);
    expect(ADVARSEL_FORTRYD).toBe('Oprettede kampe kan ikke fortrydes i appen: de kan hverken slettes eller flyttes til en anden dag. Kun kickoff kan rettes (nedenfor), så længe kampen ikke er gået i gang.');
    expect(screen.getByText(FORKLARING)).toBeInTheDocument();
    expect(FORKLARING).toMatch(/dansk tid/);
    // Kildeneutral (QC bør 5): dame-EM er EHF's, ikke IHF's.
    expect(FORKLARING).toContain('(som turneringens kampprogram og TV viser dem)');
    expect(FORKLARING).not.toMatch(/IHF|EHF/);
    // FRAVÆRS-ASSERTION MED VILJE (10/12 2026): VM 2027 har INGEN kilde til
    // næste fases kampe (faseKampKilde → null), så hverken knappen «📋 Hent
    // fra …» eller ordet «Hent» må stå. Dame-EM har knappen — se
    // «📋 Hent fra EHF» nedenfor. Vendes, når VM 2027 får et fase-katalog.
    expect(screen.queryByText(/\bHent\b/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Hent fra/ })).toBeNull();
    // Status kommer fra serveren — en tør-kørsel uden kampe.
    expect(mockOpret).toHaveBeenCalledWith({ gameId: 'hvm2027', kampe: [], dryRun: true });
    expect(screen.getByText(/Hovedrunde · dag 1 \(ons 20\/1\) 0 af 6/)).toBeInTheDocument();
  });

  it('første række starter på serverens første åbne dag; rullelisterne er spillets 32 hold, sorteret', async () => {
    await aabn();
    expect(screen.getByLabelText('Dato, kamp 1').value).toBe('2027-01-20');
    const valg = within(screen.getByLabelText('Hjemmehold, kamp 1')).getAllByRole('option').map((o) => o.value).filter(Boolean);
    expect(valg).toHaveLength(32);
    expect(valg).toEqual([...HAANDBOLD_VM2027_HOLD.map((t) => t.name)].sort((a, b) => a.localeCompare(b, 'da')));
    expect(valg).not.toContain('AGF');
  });

  it('«Vis hvad der oprettes» sender de RÅ felter; tabellen viser tiden i dansk tid og odds', async () => {
    await aabn();
    expect(screen.getByRole('button', { name: 'Vis hvad der oprettes' })).toBeDisabled();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    const tabel = await screen.findByRole('table', { name: 'Kampe, der oprettes' });
    expect(mockOpret).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', kampe: [{ dato: '2027-01-20', tid: '18:00', hjemme: 'Danmark', ude: 'Norge' }], dryRun: true,
    });
    expect(within(tabel).getByText('ons 20/1 kl. 18.00')).toBeInTheDocument();
    expect(within(tabel).getByText('Danmark – Norge')).toBeInTheDocument();
    expect(within(tabel).getByText('1,40 / 9,50 / 4,25')).toBeInTheDocument();
    expect(screen.getByText(/1 af 6 kampe efter denne oprettelse/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Opret de 1 kamp' })).toBeInTheDocument();
  });

  it('med fejl: ingen «Opret»-knap — og fejlen står med kampens nummer', async () => {
    await aabn();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: { ...PLAN, nye: [], fejl: [{ linje: 1, tekst: 'Norge har ingen kamp i den indledende runde' }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    expect(await screen.findByText('Kamp 1: Norge har ingen kamp i den indledende runde')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
  });

  it('et ændret felt efter tør-kørslen fjerner «Opret»-knappen', async () => {
    await aabn();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    await screen.findByRole('button', { name: 'Opret de 1 kamp' });
    fireEvent.change(screen.getByLabelText('Tid (dansk tid), kamp 1'), { target: { value: '20:30' } });
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
  });

  it('«Opret» spørger med kampene og advarslen, og opretter PLANEN med aftrykket', async () => {
    await aabn();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    const knap = await screen.findByRole('button', { name: 'Opret de 1 kamp' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockOpret.mockResolvedValueOnce({ ok: true, data: { ...PLAN, dryRun: false, skrevet: true, puljeAfregnet: { settled: 7 } } });
    fireEvent.click(knap);
    await screen.findByText('1 kamp oprettet. Puljen er afgjort og afregnet (7 tip).');
    const tekst = confirm.mock.calls[0][0];
    expect(tekst).toContain('Hovedrunde · dag 1: Danmark – Norge, ons 20/1 kl. 18.00');
    expect(tekst).toContain(ADVARSEL_FORTRYD);
    expect(tekst).toContain('1 af 6 kampe efter denne oprettelse');
    // Kald 1 = status, 2 = tør-kørslen, 3 = oprettelsen (4 = ny status efter genmonteringen).
    expect(mockOpret).toHaveBeenNthCalledWith(3, {
      gameId: 'hvm2027', kampe: [{ dato: '2027-01-20', tid: '18:00', hjemme: 'Danmark', ude: 'Norge' }], aftryk: 'aftryk-1', dryRun: false,
    });
    confirm.mockRestore();
  });

  it('nej i confirm opretter intet; et svar uden skrevet siger det', async () => {
    await aabn();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    const knap = await screen.findByRole('button', { name: 'Opret de 1 kamp' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(knap);
    expect(mockOpret).toHaveBeenCalledTimes(2);
    confirm.mockReturnValue(true);
    mockOpret.mockResolvedValueOnce({ ok: true, data: { ...PLAN, dryRun: true, skrevet: false } });
    fireEvent.click(knap);
    expect(await screen.findByText('Serveren oprettede INTET. Vis igen.')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('serverens afvisning («noget er ændret») vises, og planen forsvinder', async () => {
    await aabn();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    const knap = await screen.findByRole('button', { name: 'Opret de 1 kamp' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockOpret.mockResolvedValueOnce({ ok: false, error: 'Noget er ændret siden tør-kørslen (et facit, en pris eller en kamp) — vis igen. Intet er oprettet.' });
    fireEvent.click(knap);
    expect(await screen.findByText(/Noget er ændret siden tør-kørslen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
    confirm.mockRestore();
  });

  it('en anden dato sendes, som den er tastet — klienten udleder ikke dagen', async () => {
    await aabn();
    udfyld(1, { dato: '2027-01-21', tid: '20:30', hjemme: 'Sverige', ude: 'Island' });
    mockOpret.mockResolvedValueOnce({ ok: true, data: { ...PLAN, nye: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    await waitFor(() => expect(mockOpret).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', kampe: [{ dato: '2027-01-21', tid: '20:30', hjemme: 'Sverige', ude: 'Island' }], dryRun: true,
    }));
  });

  it('flere kampe: ＋ Tilføj kamp arver datoen, og ✕ fjerner rækken', async () => {
    await aabn();
    fireEvent.click(screen.getByRole('button', { name: '＋ Tilføj kamp' }));
    expect(screen.getByLabelText('Dato, kamp 2').value).toBe('2027-01-20');
    fireEvent.click(screen.getByRole('button', { name: 'Fjern kamp 2' }));
    expect(screen.queryByLabelText('Dato, kamp 2')).toBeNull();
  });
});

describe('🕒 Ret kickoff på en kamp', () => {
  const nu = Date.now();
  const KAMPE = [
    { id: 'r8-den-nor', round: 8, home: 'Danmark', away: 'Norge', kickoff: nu + 5 * 3600e3 },
    { id: 'r7-isl-mkd', round: 7, home: 'Island', away: 'Nordmakedonien', kickoff: nu - 3600e3 },
    { id: 'r8-swe-esp', round: 8, home: 'Sverige', away: 'Spanien', kickoff: nu + 6 * 3600e3, result: '1' },
  ];
  it('kun kampe uden facit, der ikke er gået i gang, kan vælges', () => {
    expect(retteKandidater(KAMPE, nu).map((m) => m.id)).toEqual(['r8-den-nor']);
  });
  it('tør-kørsel → før og efter i dansk tid → ret med aftrykket', async () => {
    mockGetDocs.mockResolvedValue({ docs: KAMPE.map(({ id, ...d }) => ({ id, data: () => d })) });
    await aabn();
    fireEvent.click(screen.getByRole('button', { name: '🕒 Ret kickoff på en kamp' }));
    const select = await screen.findByLabelText('Kamp at rette kickoff på i Håndbold-VM 2027');
    expect(within(select).getAllByRole('option').map((o) => o.value)).toEqual(['', 'r8-den-nor']);
    fireEvent.change(select, { target: { value: 'r8-den-nor' } });
    fireEvent.change(screen.getByLabelText('Nyt kickoff (dansk tid)'), { target: { value: '18:00' } });
    const svar = {
      dryRun: true, skrevet: false, aftryk: 'k-1', advarsler: [],
      kamp: { id: 'r8-den-nor', home: 'Danmark', away: 'Norge' },
      foer: { tid: 'ons 20/1 kl. 20.30' }, efter: { tid: 'ons 20/1 kl. 18.00' },
    };
    mockRet.mockResolvedValueOnce({ ok: true, data: svar });
    fireEvent.click(screen.getByRole('button', { name: 'Vis rettelsen' }));
    expect(await screen.findByText(/ons 20\/1 kl\. 20\.30 →/)).toBeInTheDocument();
    expect(mockRet).toHaveBeenLastCalledWith({ gameId: 'hvm2027', matchId: 'r8-den-nor', tid: '18:00', dryRun: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockRet.mockResolvedValueOnce({ ok: true, data: { ...svar, dryRun: false, skrevet: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Ret kickoff' }));
    await waitFor(() => expect(mockRet).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', matchId: 'r8-den-nor', tid: '18:00', aftryk: 'k-1', dryRun: false,
    }));
    expect(confirm.mock.calls[0][0]).toContain('ons 20/1 kl. 20.30 → ons 20/1 kl. 18.00 (dansk tid). Tip-låsen flytter med.');
    // VM 2027 har ingen kickoff-synk: intet om at synken overskriver.
    expect(confirm.mock.calls[0][0]).not.toContain('kickoff-synk');
    expect(screen.queryByTestId('ret-kickoff-synk')).toBeNull();
    expect(await screen.findByText('Kickoff rettet: Danmark – Norge spilles ons 20/1 kl. 18.00.')).toBeInTheDocument();
    confirm.mockRestore();
  });

  // QC bør 5 (6/12 2026): dame-EM's kamptider følger EHF. En hånd-rettet tid
  // overskrives næste morgen, hvis kilden siger noget andet — dialogen SIGER det
  // (panel og confirm), for PRÆCIS dette spil, som games.mjs har det.
  it('dame-EM (kickoff-synk): panelet og confirm siger, at synken overskriver en hånd-rettet tid', async () => {
    const HEM = { ...GAMES.find((g) => g.id === 'hem2026-damer'), id: 'hem2026-damer', teams: HAANDBOLD_VM2027_HOLD };
    const ko = nu + 30 * 3600e3;
    mockGetDocs.mockResolvedValue({ docs: [{ id: 'r8-den-nor', data: () => ({ round: 8, home: 'Danmark', away: 'Norge', kickoff: ko }) }] });
    await aabn(HEM);
    fireEvent.click(screen.getByRole('button', { name: '🕒 Ret kickoff på en kamp' }));
    const note = await screen.findByTestId('ret-kickoff-synk');
    expect(note.textContent).toBe(`⚠ ${SYNK_OVERSKRIVER}`);
    expect(SYNK_OVERSKRIVER).toBe('Spillets kamptider følger kilden: den daglige kickoff-synk kl. 06.10 overskriver en tid, du retter her, hvis kilden næste morgen siger noget andet. Ret derfor kun til en tid, kilden også viser.');
    fireEvent.change(screen.getByLabelText('Kamp at rette kickoff på i Dame-EM i håndbold 2026'), { target: { value: 'r8-den-nor' } });
    fireEvent.change(screen.getByLabelText('Nyt kickoff (dansk tid)'), { target: { value: '18:00' } });
    mockRet.mockResolvedValueOnce({
      ok: true,
      data: {
        dryRun: true, skrevet: false, aftryk: 'k-2', advarsler: [],
        kamp: { id: 'r8-den-nor', home: 'Danmark', away: 'Norge' }, foer: { tid: 'a' }, efter: { tid: 'b' },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Vis rettelsen' }));
    await screen.findByRole('button', { name: 'Ret kickoff' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ret kickoff' }));
    expect(confirm.mock.calls[0][0]).toContain(`\n\n${SYNK_OVERSKRIVER}`);
    confirm.mockRestore();
  });
});

// QC B2: en runde over flere datoer får INGEN forudfyldt dato — en 27/1-kamp
// tastet som 26/1 lukkede for tips et døgn for tidligt. Og Ret kickoff kan
// flytte en kamp mellem rundens egne datoer.
describe('en runde over to datoer (kvartfinalerne 26/1 + 27/1)', () => {
  const KV_STATUS = {
    ...STATUS,
    aabneDage: [{ runde: 14, etiket: 'Kvartfinaler (tir 26/1–ons 27/1)', dato: '2027-01-26', har: 0, forventet: 4 }],
  };

  it('forudfyldDato: tom for en dato i runden over to datoer — uændret ellers', () => {
    expect(forudfyldDato(HVM_EN, '2027-01-26')).toBe('');
    expect(forudfyldDato(HVM_EN, '2027-01-27')).toBe('');
    expect(forudfyldDato(HVM_EN, '2027-01-29')).toBe('2027-01-29');
    expect(forudfyldDato(HVM_EN, '2027-01-20')).toBe('2027-01-20');
    // Produktionens kalender HAR nu kvartfinalerne som én runde over to datoer
    // (før forudfyldtes 26/1 her) — og en kvartfinale over FLERE runder
    // (TEST_FASER: én runde pr. dato) forudfyldes stadig.
    expect(forudfyldDato(HVM, '2027-01-26')).toBe('');
    expect(forudfyldDato(HVM, '2027-01-27')).toBe('');
    expect(forudfyldDato({ ...HVM, faser: TEST_FASER }, '2027-01-27')).toBe('2027-01-27');
    expect(forudfyldDato(HVM_EN, '')).toBe('');
    expect(rundensDatoListe(HVM_EN, 14)).toEqual(['2027-01-26', '2027-01-27']);
    expect(rundensDatoListe(HVM_EN, 8)).toEqual(['2027-01-20']);
    expect(rundensDatoListe({ id: 'sl' }, 8)).toEqual([]);
  });

  it('første række står UDEN dato, når serverens første åbne dag er kvartfinalerunden — og ＋ arver ikke en kvartfinaledato', async () => {
    mockOpret.mockResolvedValue({ ok: true, data: { ...PLAN, status: KV_STATUS, nye: [], advarsler: [] } });
    await aabn(HVM_EN);
    expect(screen.getByLabelText('Dato, kamp 1').value).toBe('');
    fireEvent.change(screen.getByLabelText('Dato, kamp 1'), { target: { value: '2027-01-27' } });
    fireEvent.click(screen.getByRole('button', { name: '＋ Tilføj kamp' }));
    expect(screen.getByLabelText('Dato, kamp 2').value).toBe('');
    // En semifinaledato (én dato) arves som før.
    fireEvent.change(screen.getByLabelText('Dato, kamp 2'), { target: { value: '2027-01-29' } });
    fireEvent.click(screen.getByRole('button', { name: '＋ Tilføj kamp' }));
    expect(screen.getByLabelText('Dato, kamp 3').value).toBe('2027-01-29');
  });

  it('Ret kickoff: en kvartfinale får en datovælger med rundens to datoer, og den valgte dato sendes', async () => {
    // Test Manager (KAN): tiden fryses, så fixturet ikke skifter betydning,
    // når 26/1 2027 passerer.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-20T10:00:00Z'));
    const nu = Date.now();
    // Kampen står i dag på 26/1-datoen (dansk tid); tiden er i fremtiden.
    const kickoff = Date.parse('2027-01-26T19:30:00Z');
    const kampe = [
      { id: 'r14-fra-swe', round: 14, home: 'Frankrig', away: 'Sverige', kickoff: Math.max(kickoff, nu + 3600e3) },
      { id: 'r15-ger-den', round: 15, home: 'Tyskland', away: 'Danmark', kickoff: Math.max(Date.parse('2027-01-29T16:30:00Z'), nu + 7200e3) },
    ];
    mockGetDocs.mockResolvedValue({ docs: kampe.map(({ id, ...d }) => ({ id, data: () => d })) });
    await aabn(HVM_EN);
    fireEvent.click(screen.getByRole('button', { name: '🕒 Ret kickoff på en kamp' }));
    const select = await screen.findByLabelText('Kamp at rette kickoff på i Håndbold-VM 2027');
    // Semifinalen har én dato: ingen datovælger.
    fireEvent.change(select, { target: { value: 'r15-ger-den' } });
    expect(screen.queryByLabelText('Ny dato (inden for runden)')).toBeNull();
    fireEvent.change(select, { target: { value: 'r14-fra-swe' } });
    const datoValg = screen.getByLabelText('Ny dato (inden for runden)');
    expect(within(datoValg).getAllByRole('option').map((o) => o.value)).toEqual(['2027-01-26', '2027-01-27']);
    expect(within(datoValg).getAllByRole('option').map((o) => o.textContent)).toEqual(['tir 26/1', 'ons 27/1']);
    fireEvent.change(datoValg, { target: { value: '2027-01-27' } });
    fireEvent.change(screen.getByLabelText('Nyt kickoff (dansk tid)'), { target: { value: '18:00' } });
    mockRet.mockResolvedValueOnce({
      ok: true,
      data: {
        dryRun: true, skrevet: false, aftryk: 'k-2', advarsler: [],
        kamp: { id: 'r14-fra-swe', home: 'Frankrig', away: 'Sverige' },
        foer: { tid: 'tir 26/1 kl. 20.30' }, efter: { tid: 'ons 27/1 kl. 18.00' },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Vis rettelsen' }));
    expect(await screen.findByText(/tir 26\/1 kl\. 20\.30 →/)).toBeInTheDocument();
    expect(mockRet).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', matchId: 'r14-fra-swe', tid: '18:00', dato: '2027-01-27', dryRun: true,
    });
    vi.useRealTimers();
  });
});

// Test Manager (kvart-tm): Ret kickoff i en runde over to datoer. Tre
// mutationer overlevede den grønne suite — skrive-kaldet sendte ikke datoen
// (serveren regner så et andet aftryk og afviser rettelsen), valget af en
// dato blev ikke nulstillet ved skift af kamp, og vælgerens standardværdi var
// ikke kampens EGEN dato. Tiden fryses (kun Date), så fixturet ikke skifter
// betydning, når 26/1 2027 passerer.
describe('🕒 Ret kickoff — runden over to datoer: skrive-kaldet og valget', () => {
  const KV = [
    // Frankrig–Sverige: tir 26/1 kl. 20.30 dansk tid (19.30 UTC).
    { id: 'r14-fra-swe', round: 14, home: 'Frankrig', away: 'Sverige', kickoff: Date.parse('2027-01-26T19:30:00Z') },
    // Danmark–Norge: tir 26/1 kl. 18.00.
    { id: 'r14-den-nor', round: 14, home: 'Danmark', away: 'Norge', kickoff: Date.parse('2027-01-26T17:00:00Z') },
    // Spanien–Kroatien: ons 27/1 kl. 18.00.
    { id: 'r14-esp-cro', round: 14, home: 'Spanien', away: 'Kroatien', kickoff: Date.parse('2027-01-27T17:00:00Z') },
  ];
  const svar = (matchId, home, away) => ({
    dryRun: true, skrevet: false, aftryk: 'k-3', advarsler: [],
    kamp: { id: matchId, home, away },
    foer: { tid: 'tir 26/1 kl. 20.30' }, efter: { tid: 'ons 27/1 kl. 18.00' },
  });

  async function aabnRet() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-20T10:00:00Z'));
    mockGetDocs.mockResolvedValue({ docs: KV.map(({ id, ...d }) => ({ id, data: () => d })) });
    await aabn(HVM_EN);
    fireEvent.click(screen.getByRole('button', { name: '🕒 Ret kickoff på en kamp' }));
    return screen.findByLabelText('Kamp at rette kickoff på i Håndbold-VM 2027');
  }
  afterEach(() => { vi.useRealTimers(); });

  it('den valgte dato følger med i BÅDE tør-kørslen og skrive-kaldet — sammen med aftrykket', async () => {
    const select = await aabnRet();
    fireEvent.change(select, { target: { value: 'r14-fra-swe' } });
    fireEvent.change(screen.getByLabelText('Ny dato (inden for runden)'), { target: { value: '2027-01-27' } });
    fireEvent.change(screen.getByLabelText('Nyt kickoff (dansk tid)'), { target: { value: '18:00' } });
    mockRet.mockResolvedValueOnce({ ok: true, data: svar('r14-fra-swe', 'Frankrig', 'Sverige') });
    fireEvent.click(screen.getByRole('button', { name: 'Vis rettelsen' }));
    expect(await screen.findByText(/tir 26\/1 kl\. 20\.30 →/)).toBeInTheDocument();
    expect(mockRet).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', matchId: 'r14-fra-swe', tid: '18:00', dato: '2027-01-27', dryRun: true,
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockRet.mockResolvedValueOnce({ ok: true, data: { ...svar('r14-fra-swe', 'Frankrig', 'Sverige'), dryRun: false, skrevet: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Ret kickoff' }));
    await waitFor(() => expect(mockRet).toHaveBeenLastCalledWith({
      gameId: 'hvm2027', matchId: 'r14-fra-swe', tid: '18:00', dato: '2027-01-27', aftryk: 'k-3', dryRun: false,
    }));
    confirm.mockRestore();
  });

  it('vælgeren står på kampens EGEN dato — og et skift af kamp nulstiller en tidligere valgt dato', async () => {
    const select = await aabnRet();
    // Onsdagskampen: vælgeren viser onsdag (ikke rundens første dato).
    fireEvent.change(select, { target: { value: 'r14-esp-cro' } });
    expect(screen.getByLabelText('Ny dato (inden for runden)').value).toBe('2027-01-27');
    // Tirsdagskampen: flyttes til onsdag i vælgeren …
    fireEvent.change(select, { target: { value: 'r14-fra-swe' } });
    fireEvent.change(screen.getByLabelText('Ny dato (inden for runden)'), { target: { value: '2027-01-27' } });
    // … men et skift til en anden tirsdagskamp må ikke tage onsdagen med.
    fireEvent.change(select, { target: { value: 'r14-den-nor' } });
    expect(screen.getByLabelText('Ny dato (inden for runden)').value).toBe('2027-01-26');
    fireEvent.change(screen.getByLabelText('Nyt kickoff (dansk tid)'), { target: { value: '17:30' } });
    mockRet.mockResolvedValueOnce({ ok: true, data: svar('r14-den-nor', 'Danmark', 'Norge') });
    fireEvent.click(screen.getByRole('button', { name: 'Vis rettelsen' }));
    await screen.findByText(/tir 26\/1 kl\. 20\.30 →/);
    // Ingen dato valgt for DENNE kamp → ingen dato sendt: serveren beholder kampens egen.
    const kald = mockRet.mock.calls.at(-1)[0];
    expect(kald).toEqual({
      gameId: 'hvm2027', matchId: 'r14-den-nor', tid: '17:30', dryRun: true,
    });
    expect(kald).not.toHaveProperty('dato');
  });
});

// ---------------------------------------------------------------------------
// 📋 HENT FRA EHF (dame-EM, 10/12 2026). Knappen UDFYLDER rækkerne og
// opretter INTET: tør-kørslen er stadig eneste vej, og det, der sendes, er
// præcis de fire felter — som håndtastet.
// ---------------------------------------------------------------------------
const HEM = { ...GAMES.find((g) => g.id === 'hem2026-damer'), id: 'hem2026-damer', teams: HAANDBOLD_EM2026_DAMER_HOLD };
const HEM_STATUS = {
  faser: [{ navn: 'Semifinaler', har: 0, antalKampe: 2 }],
  aabneDage: [{ runde: 15, etiket: 'Semifinaler (fre 18/12)', dato: '2026-12-18', har: 0, forventet: 2 }],
  linjer: ['Semifinaler: 0 af 2 kampe er lagt ind.'],
};
const FORSLAG = [
  { dato: '2026-12-18', tid: '15:00', hjemme: 'Frankrig', ude: 'Sverige', kampId: 'r15-fra-swe', ehfId: '202612010101062', etiket: 'Semifinaler', tidMangler: false },
  { dato: '2026-12-18', tid: '18:00', hjemme: 'Norge', ude: 'Danmark', kampId: 'r15-nor-den', ehfId: '202612010101061', etiket: 'Semifinaler', tidMangler: false },
];
const HEM_PLAN = {
  ...PLAN,
  status: HEM_STATUS,
  aftryk: 'aftryk-hem',
  nye: [
    { id: 'r15-fra-swe', round: 15, etiket: 'Semifinaler', home: 'Frankrig', away: 'Sverige', kickoff: 1, tid: 'fre 18/12 kl. 15.00', odds: { 1: 1.4, X: 9.5, 2: 4.25 } },
    { id: 'r15-nor-den', round: 15, etiket: 'Semifinaler', home: 'Norge', away: 'Danmark', kickoff: 2, tid: 'fre 18/12 kl. 18.00', odds: { 1: 1.6, X: 9.0, 2: 3.1 } },
  ],
  advarsler: [],
};

async function aabnHem() {
  mockOpret.mockResolvedValue({ ok: true, data: { ...PLAN, status: HEM_STATUS, nye: [], advarsler: [] } });
  // Krydstjekket henter kamplisten — her uden hovedrundekampe (intet at sige).
  mockGetDocs.mockResolvedValue({ docs: [] });
  render(<FaseKampe game={HEM} />);
  fireEvent.click(screen.getByRole('button', { name: KNAP_TEKST }));
  await screen.findByText('Semifinaler: 0 af 2 kampe er lagt ind.');
}
const vaerdier = (i) => [
  screen.getByLabelText(`Dato, kamp ${i}`).value, screen.getByLabelText(`Tid (dansk tid), kamp ${i}`).value,
  screen.getByLabelText(`Hjemmehold, kamp ${i}`).value, screen.getByLabelText(`Udehold, kamp ${i}`).value,
];

describe('fletForslag — kildens rækker ind i formularen (ren)', () => {
  const r = (dato, tid, hjemme, ude) => ({ noegle: Math.random(), dato, tid, hjemme, ude });
  it('T-K1: en TOM række (kun den forudfyldte dato) erstattes', () => {
    const { raekker, tilfoejet } = fletForslag([r('2026-12-18', '', '', '')], FORSLAG, 'EHF');
    expect(tilfoejet).toBe(2);
    expect(raekker.map(({ dato, tid, hjemme, ude, kilde, tidMangler }) => ({ dato, tid, hjemme, ude, kilde, tidMangler }))).toEqual([
      { dato: '2026-12-18', tid: '15:00', hjemme: 'Frankrig', ude: 'Sverige', kilde: 'EHF', tidMangler: false },
      { dato: '2026-12-18', tid: '18:00', hjemme: 'Norge', ude: 'Danmark', kilde: 'EHF', tidMangler: false },
    ]);
    // Kun formularens felter — kildens id'er rejser ikke med.
    for (const x of raekker) {
      expect(x).not.toHaveProperty('ehfId');
      expect(x).not.toHaveProperty('kampId');
    }
  });
  it('T-K1: en tastet række bevares felt for felt; et forslag med samme dato og par i OMVENDT retning tilføjes ikke', () => {
    const tastet = r('2026-12-18', '18:30', 'Danmark', 'Norge');
    const halv = r('2026-12-18', '', 'Ungarn', '');
    const { raekker, tilfoejet } = fletForslag([tastet, halv], FORSLAG, 'EHF');
    expect(tilfoejet).toBe(1);
    expect(raekker[0]).toBe(tastet);
    expect(raekker[1]).toBe(halv);
    expect(raekker.slice(2).map((x) => `${x.hjemme}–${x.ude}`)).toEqual(['Frankrig–Sverige']);
  });
  it('intet nyt → rækkerne står urørt (samme liste), også den tomme', () => {
    const tom = [r('2026-12-18', '', '', '')];
    expect(fletForslag(tom, [], 'EHF')).toEqual({ raekker: tom, tilfoejet: 0 });
    expect(fletForslag(tom, [], 'EHF').raekker).toBe(tom);
    const fuld = [r('2026-12-18', '15:00', 'Sverige', 'Frankrig'), r('2026-12-18', '18:00', 'Danmark', 'Norge')];
    expect(fletForslag(fuld, FORSLAG, 'EHF').raekker).toBe(fuld);
  });
  it('fremmedeRaekker: kun håndtastede, hele rækker i en knockout-fase, hvor kilden HAR forslag, og som ikke er et af dem', () => {
    const fremmed = r('2026-12-18', '14:00', 'Rumænien', 'Tyskland');
    // VENDT BEVIDST (kampen om 5. pladsen kan nu lægges ind): teksten peger
    // ikke længere på 5.-pladsen som noget, der ikke kan lægges ind.
    const TEKST = 'Rækken Rumænien–Tyskland (fre 18/12) står i semifinalerne, men er ikke en af EHF\'s kampe dér. Fjern eller ret den, før du trykker «Vis hvad der oprettes».';
    expect(fremmedeRaekker(HEM, [fremmed], FORSLAG, 'EHF')).toEqual([TEKST]);
    // Samme par i omvendt retning er ikke fremmed; en halv række siges ikke.
    expect(fremmedeRaekker(HEM, [r('2026-12-18', '', 'Danmark', 'Norge'), r('2026-12-18', '', 'Rumænien', '')], FORSLAG, 'EHF')).toEqual([]);
    // En række med kildens mærke er kildens — den siges ikke.
    expect(fremmedeRaekker(HEM, [{ ...fremmed, kilde: 'EHF' }], FORSLAG, 'EHF')).toEqual([]);
    // Ingen forslag i fasen → intet at holde op imod (krydstjekket og serveren tager den).
    expect(fremmedeRaekker(HEM, [fremmed], [], 'EHF')).toEqual([]);
    expect(fremmedeRaekker(HEM, [fremmed], [{ ...FORSLAG[0], dato: '2026-12-20' }], 'EHF')).toEqual([]);
    // Ikke-knockout (hovedrunden) siges ikke.
    expect(fremmedeRaekker(HEM, [r('2026-12-16', '14:00', 'Rumænien', 'Tyskland')], [{ ...FORSLAG[0], dato: '2026-12-16' }], 'EHF')).toEqual([]);
  });
  it('en pladsholder-række bærer tidMangler og tom tid', () => {
    const { raekker } = fletForslag([], [{ ...FORSLAG[1], tid: '', tidMangler: true }], 'EHF');
    expect(raekker[0]).toMatchObject({ tid: '', tidMangler: true, kilde: 'EHF' });
  });
});

describe('📋 Hent fra EHF (dame-EM)', () => {
  it('T-K3: knappen hedder præcis «📋 Hent fra EHF»; et klik sender KUN gameId, udfylder rækkerne og opretter intet', async () => {
    await aabnHem();
    expect(hentKnapTekst('EHF')).toBe('📋 Hent fra EHF');
    const knap = screen.getByRole('button', { name: '📋 Hent fra EHF' });
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', faser: ['Semifinaler'], forslag: FORSLAG, meldinger: [] } });
    fireEvent.click(knap);
    expect(await screen.findByText('2 kampe udfyldt fra EHF — intet er oprettet. Tjek dem, og tryk «Vis hvad der oprettes».')).toBeInTheDocument();
    expect(udfyldtTekst(1, 'EHF')).toBe('1 kamp udfyldt fra EHF — intet er oprettet. Tjek dem, og tryk «Vis hvad der oprettes».');
    expect(mockHent).toHaveBeenCalledTimes(1);
    expect(mockHent.mock.calls[0]).toEqual([{ gameId: 'hem2026-damer' }]);
    expect(vaerdier(1)).toEqual(['2026-12-18', '15:00', 'Frankrig', 'Sverige']);
    expect(vaerdier(2)).toEqual(['2026-12-18', '18:00', 'Norge', 'Danmark']);
    expect(screen.queryByLabelText('Dato, kamp 3')).toBeNull();
    expect(screen.getByTestId('fra-kilde-1')).toHaveTextContent('fra EHF');
    expect(screen.getByTestId('fra-kilde-2')).toHaveTextContent('fra EHF');
    // Opret-kaldet er KUN statussens tør-kørsel — aldrig dryRun:false, og ingen opret-knap.
    expect(mockOpret.mock.calls).toEqual([[{ gameId: 'hem2026-damer', kampe: [], dryRun: true }]]);
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
    // Den tomme tilstand står IKKE, når der er forslag.
    expect(screen.queryByText(tomHentTekst('EHF'))).toBeNull();
  });

  it('T-K5: «Vis» efter Hent sender PRÆCIS de fire felter pr. række (ingen ehfId, kampId eller kilde)', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: FORSLAG, meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    await screen.findByTestId('fra-kilde-2');
    mockOpret.mockResolvedValueOnce({ ok: true, data: HEM_PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    await screen.findByRole('button', { name: 'Opret de 2 kampe' });
    expect(mockOpret).toHaveBeenLastCalledWith({
      gameId: 'hem2026-damer',
      kampe: [
        { dato: '2026-12-18', tid: '15:00', hjemme: 'Frankrig', ude: 'Sverige' },
        { dato: '2026-12-18', tid: '18:00', hjemme: 'Norge', ude: 'Danmark' },
      ],
      dryRun: true,
    });
    for (const k of mockOpret.mock.calls.at(-1)[0].kampe) expect(Object.keys(k)).toEqual(['dato', 'tid', 'hjemme', 'ude']);
  });

  it('T-K4: Hent efter en tør-kørsel fjerner «Opret de N kampe» — en gammel plan kan aldrig oprettes oven på nye rækker', async () => {
    await aabnHem();
    udfyld(1, { tid: '18:00', hjemme: 'Danmark', ude: 'Norge' });
    // Semifinalernes dag har en plads til kampen om 5. pladsen: vælgeren skal have et valg.
    fireEvent.change(screen.getByLabelText('Kampens art, kamp 1'), { target: { value: '0' } });
    mockOpret.mockResolvedValueOnce({ ok: true, data: HEM_PLAN });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    await screen.findByRole('button', { name: 'Opret de 2 kampe' });
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: FORSLAG, meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
    // Den tastede Danmark–Norge bevares; Norge–Danmark (samme par) tilføjes ikke.
    expect(await screen.findByText(udfyldtTekst(1, 'EHF'))).toBeInTheDocument();
    expect(vaerdier(1)).toEqual(['2026-12-18', '18:00', 'Danmark', 'Norge']);
    expect(vaerdier(2)).toEqual(['2026-12-18', '15:00', 'Frankrig', 'Sverige']);
    expect(screen.queryByTestId('fra-kilde-1')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Opret de/ })).toBeNull();
  });

  it('T-K6: meldingerne står ordret — og den tomme tilstand kun uden både forslag og meldinger', async () => {
    await aabnHem();
    const meldinger = ['Semifinalerne har endnu ikke hold hos EHF (2 kampe).', 'Kampen om 5. pladsen (fre 18/12) hentes ikke — den er ikke en semifinale. Tast den ikke ind som semifinale: så bliver 🏆 Semifinalisterne forkerte. Tal med udvikleren.'];
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [], meldinger } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const liste = await screen.findByRole('list', { name: 'Meldinger fra EHF' });
    expect(within(liste).getAllByRole('listitem').map((li) => li.textContent)).toEqual(meldinger);
    expect(screen.queryByText(tomHentTekst('EHF'))).toBeNull();
    expect(screen.queryByText(/udfyldt fra EHF/)).toBeNull();
    // Rækkerne står urørt: én række med den forudfyldte dato.
    expect(vaerdier(1)).toEqual(['2026-12-18', '', '', '']);
    // Intet at hente og intet at sige → den tomme tilstand.
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    expect(await screen.findByText('EHF har ingen kampe, der mangler at blive lagt ind.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Meldinger fra EHF' })).toBeNull();
  });

  it('T-K6: serverens fejl står i et rødt mærke, og rækkerne røres ikke', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: false, error: 'EHF svarede ikke (ehf: ticker svarede 503 for 202612010101061). Prøv igen om lidt — eller læg kampene ind i hånden.' });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const fejl = await screen.findByText(/^EHF svarede ikke/);
    expect(fejl).toHaveClass('badge--red');
    expect(fejl.textContent).toBe('EHF svarede ikke (ehf: ticker svarede 503 for 202612010101061). Prøv igen om lidt — eller læg kampene ind i hånden.');
    expect(vaerdier(1)).toEqual(['2026-12-18', '', '', '']);
    expect(screen.queryByRole('region', { name: 'Fra EHF' })).toBeNull();
  });

  it('mens den henter: «Henter fra EHF…», og Hent, Vis og Opret er slået fra', async () => {
    await aabnHem();
    let svar;
    mockHent.mockReturnValueOnce(new Promise((r) => { svar = r; }));
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const henter = await screen.findByRole('button', { name: 'Henter fra EHF…' });
    expect(henter).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Regner…' })).toBeDisabled();
    svar({ ok: true, data: { kilde: 'EHF', forslag: [], meldinger: [] } });
    expect(await screen.findByRole('button', { name: '📋 Hent fra EHF' })).toBeEnabled();
  });

  it('T-K6: «fra EHF» forsvinder, når DATO eller et HOLD rettes — mærket lyver aldrig om parret', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: FORSLAG, meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    await screen.findByTestId('fra-kilde-2');
    fireEvent.change(screen.getByLabelText('Hjemmehold, kamp 2'), { target: { value: 'Ungarn' } });
    expect(screen.queryByTestId('fra-kilde-2')).toBeNull();
    expect(screen.getByTestId('fra-kilde-1')).toHaveTextContent('fra EHF');
    fireEvent.change(screen.getByLabelText('Dato, kamp 1'), { target: { value: '2026-12-20' } });
    expect(screen.queryByTestId('fra-kilde-1')).toBeNull();
  });

  it('QC bør: en tastet TID bevarer «fra EHF» (datoen og parret er stadig kildens)', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: FORSLAG, meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    await screen.findByTestId('fra-kilde-2');
    fireEvent.change(screen.getByLabelText('Tid (dansk tid), kamp 2'), { target: { value: '18:15' } });
    expect(screen.getByTestId('fra-kilde-2')).toHaveTextContent('fra EHF');
    expect(vaerdier(2)).toEqual(['2026-12-18', '18:15', 'Norge', 'Danmark']);
  });

  it('QC bør: en HÅNDTASTET række i semifinalerne, der ikke er en af EHF\'s, siges ved Hent — først', async () => {
    await aabnHem();
    udfyld(1, { tid: '14:00', hjemme: 'Rumænien', ude: 'Tyskland' });
    const meldinger = ['Finaledagen: EHF har tiderne (søn 20/12 kl. 15.15 og søn 20/12 kl. 18.00), men endnu ikke holdene (2 kampe).'];
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: FORSLAG, meldinger } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const liste = await screen.findByRole('list', { name: 'Meldinger fra EHF' });
    expect(within(liste).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Rækken Rumænien–Tyskland (fre 18/12) står i semifinalerne, men er ikke en af EHF\'s kampe dér. Fjern eller ret den, før du trykker «Vis hvad der oprettes».',
      ...meldinger,
    ]);
    // Den tastede række står urørt — admin afgør; den fjernes ikke for ham.
    expect(vaerdier(1)).toEqual(['2026-12-18', '14:00', 'Rumænien', 'Tyskland']);
  });

  it('QC bør: en PLADSHOLDER-række har holdene og tom tid, mærket «tid mangler hos EHF», og «Vis» er slået fra med en forklaring', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({
      ok: true,
      data: { kilde: 'EHF', forslag: [{ ...FORSLAG[1], tid: '', tidMangler: true }], meldinger: ['EHF har holdene Norge–Danmark, men endnu ikke tiden — rækken er udfyldt uden tid. Tast den fra kampprogrammet.'] },
    });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    expect(await screen.findByTestId('tid-mangler-1')).toHaveTextContent('⚠ tid mangler hos EHF — tast den fra kampprogrammet');
    expect(tidManglerTekst('EHF')).toBe('tid mangler hos EHF — tast den fra kampprogrammet');
    expect(vaerdier(1)).toEqual(['2026-12-18', '', 'Norge', 'Danmark']);
    expect(screen.getByRole('button', { name: 'Vis hvad der oprettes' })).toBeDisabled();
    expect(screen.getByTestId('halve-raekker')).toHaveTextContent('Kamp 1 er ikke udfyldt — «Vis hvad der oprettes» kræver dato, tid og begge hold i hver række.');
    fireEvent.change(screen.getByLabelText('Tid (dansk tid), kamp 1'), { target: { value: '18:00' } });
    expect(screen.queryByTestId('tid-mangler-1')).toBeNull();
    // Tiden er tastet fra kampprogrammet; parret er stadig EHF's.
    expect(screen.getByTestId('fra-kilde-1')).toHaveTextContent('fra EHF');
    expect(screen.queryByTestId('halve-raekker')).toBeNull();
    expect(screen.getByRole('button', { name: 'Vis hvad der oprettes' })).toBeEnabled();
  });

  it('alle forslag står allerede i rækkerne → siges, og intet tilføjes', async () => {
    await aabnHem();
    udfyld(1, { tid: '15:00', hjemme: 'Sverige', ude: 'Frankrig' });
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [FORSLAG[0]], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    expect(await screen.findByText(alleredeIRaekkerneTekst('EHF'))).toBeInTheDocument();
    expect(alleredeIRaekkerneTekst('EHF')).toBe("EHF's kampe står allerede i rækkerne — intet er oprettet.");
    expect(screen.queryByLabelText('Dato, kamp 2')).toBeNull();
  });
});

// QC bør: kildens semifinaler holdt op mod 📊 Grupper — det eneste net under
// en forkert id-mapning, som hverken datoen eller serverens V9 kan se.
describe('krydstjek mod stillingen', () => {
  // Hovedrunden (EHF 10/12 2026) afgjort efter styrke: gruppe I
  // Norge > Danmark > Ungarn > Rumænien > Spanien > Montenegro, gruppe II
  // Frankrig > Holland > Sverige > Tyskland > Polen > Kroatien.
  const STYRKE = ['Norge', 'Danmark', 'Ungarn', 'Rumænien', 'Spanien', 'Montenegro', 'Frankrig', 'Holland', 'Sverige', 'Tyskland', 'Polen', 'Kroatien'];
  const N = Object.fromEntries(HAANDBOLD_EM2026_DAMER_HOLD.map((t) => [t.hbKode, t.name]));
  const PAR = [
    ['DEN', 'ROU', 8], ['HUN', 'ESP', 8], ['MNE', 'NOR', 8], ['DEN', 'NOR', 10], ['MNE', 'ESP', 10], ['HUN', 'ROU', 10],
    ['MNE', 'ROU', 12], ['HUN', 'DEN', 12], ['NOR', 'ESP', 12], ['MNE', 'DEN', 13], ['HUN', 'NOR', 13], ['ROU', 'ESP', 13],
    ['GER', 'POL', 9], ['CRO', 'SWE', 9], ['NED', 'FRA', 9], ['GER', 'FRA', 11], ['NED', 'SWE', 11], ['CRO', 'POL', 11],
    ['NED', 'POL', 13], ['CRO', 'GER', 13], ['FRA', 'SWE', 13], ['NED', 'GER', 14], ['CRO', 'FRA', 14], ['POL', 'SWE', 14],
  ];
  const KAMPE = PAR.map(([h, a, round]) => {
    const hv = STYRKE.indexOf(N[h]) < STYRKE.indexOf(N[a]);
    return { id: `r${round}-${h.toLowerCase()}-${a.toLowerCase()}`, round, home: N[h], away: N[a], homeGoals: hv ? 30 : 25, awayGoals: hv ? 25 : 30, result: hv ? '1' : '2' };
  });
  const raekke = (hjemme, ude, over = {}) => ({ dato: '2026-12-18', tid: '18:00', hjemme, ude, kilde: 'EHF', ...over });

  it('et hold under stregen i sin hovedrundegruppe giver en advarsel; et hold over giver ingen', () => {
    expect(krydsTjek(HEM, KAMPE, [raekke('Norge', 'Holland')])).toEqual([]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Norge', 'Rumænien')])).toEqual([
      'Ifølge stillingen er Rumænien nr. 4 i gruppe I — EHF siger Norge–Rumænien i semifinalerne.',
    ]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Ungarn', 'Sverige')])).toEqual([
      'Ifølge stillingen er Ungarn nr. 3 i gruppe I — EHF siger Ungarn–Sverige i semifinalerne.',
      'Ifølge stillingen er Sverige nr. 3 i gruppe II — EHF siger Ungarn–Sverige i semifinalerne.',
    ]);
  });
  // VENDT BEVIDST (QC B1a): på en dag med en placeringskamp tjekkes OGSÅ de
  // håndtastede rækker — før sprang krydstjekket alle rækker uden kilde over,
  // og et menneske, der forvekslede 5.-pladsen med en semi, fik intet net.
  it('kildens rækker — og på semifinalernes dag (plads til 5.-pladsen) også håndtastede; aldrig finaledagen', () => {
    expect(krydsTjek(HEM, KAMPE, [raekke('Norge', 'Rumænien', { kilde: undefined })])).toEqual([
      'Ifølge stillingen er Rumænien nr. 4 i gruppe I — rækken Norge–Rumænien står i semifinalerne.',
    ]);
    // Uden plads på dagen (nødudvejen placeringskampe: []) springes håndrækker over som før.
    expect(krydsTjek({ ...HEM, placeringskampe: [] }, KAMPE, [raekke('Norge', 'Rumænien', { kilde: undefined })])).toEqual([]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Norge', 'Rumænien', { dato: '2026-12-20' })])).toEqual([]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Island', 'Norge')])).toEqual([
      'Ifølge stillingen har Island ingen plads i hovedrunden — EHF siger Island–Norge i semifinalerne.',
    ]);
  });
  it('i panelet: et semifinaleforslag med en treer viser advarslen (kamplisten hentes først nu)', async () => {
    await aabnHem();
    mockGetDocs.mockResolvedValue({ docs: KAMPE.map(({ id, ...d }) => ({ id, data: () => d })) });
    expect(mockGetDocs).not.toHaveBeenCalled();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [{ ...FORSLAG[1], ude: 'Rumænien', kampId: 'r15-nor-rou' }], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const liste = await screen.findByRole('list', { name: 'Krydstjek mod stillingen' });
    expect(liste.textContent).toBe('⚠ Ifølge stillingen er Rumænien nr. 4 i gruppe I — EHF siger Norge–Rumænien i semifinalerne.');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });
  it('QC bør: krydstjekket BLIVER, når admin taster tiden i en pladsholder-række (den sandsynlige 16-17/12-tilstand)', async () => {
    await aabnHem();
    mockGetDocs.mockResolvedValue({ docs: KAMPE.map(({ id, ...d }) => ({ id, data: () => d })) });
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [{ ...FORSLAG[0], hjemme: 'Ungarn', ude: 'Sverige', tid: '', tidMangler: true }], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    const ADV = '⚠ Ifølge stillingen er Ungarn nr. 3 i gruppe I — EHF siger Ungarn–Sverige i semifinalerne.⚠ Ifølge stillingen er Sverige nr. 3 i gruppe II — EHF siger Ungarn–Sverige i semifinalerne.';
    expect((await screen.findByRole('list', { name: 'Krydstjek mod stillingen' })).textContent).toBe(ADV);
    fireEvent.change(screen.getByLabelText('Tid (dansk tid), kamp 1'), { target: { value: '15:00' } });
    expect(screen.getByRole('list', { name: 'Krydstjek mod stillingen' }).textContent).toBe(ADV);
    expect(screen.getByRole('button', { name: 'Vis hvad der oprettes' })).toBeEnabled();
  });

  it('i panelet: et forslag på finaledagen (fasen før er knockout) henter IKKE kamplisten — intet at krydstjekke', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [{ ...FORSLAG[1], dato: '2026-12-20', kampId: 'r16-nor-den' }], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    await screen.findByTestId('fra-kilde-1');
    expect(mockGetDocs).not.toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: 'Krydstjek mod stillingen' })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// KAMPEN OM 5. PLADSEN i semifinalernes runde (dame-EM, ejeren 3/12 2026).
// En vælger pr. række på en dag med en plads; mærket sendes som
// `placeringskamp`, og serveren (V13) afgør resten. QC B1: kildens mærke
// bevares og afvigelser siges; krydstjekket ser også håndrækker.
// ---------------------------------------------------------------------------
describe('kampen om 5. pladsen — vælgeren og mærket', () => {
  const FEMTE = {
    dato: '2026-12-18', tid: '15:00', hjemme: 'Ungarn', ude: 'Sverige', kampId: 'r15-hun-swe', ehfId: '202612010101063', etiket: 'Semifinaler', tidMangler: false, placeringskamp: 5,
  };
  const r = (dato, tid, hjemme, ude, placering = '') => ({ noegle: Math.random(), dato, tid, hjemme, ude, placering });

  it('vælgeren findes KUN på en dag med en plads — semifinalernes, ikke finaledagen, ikke VM 2027', () => {
    expect(pladserForDato(HEM, '2026-12-18')).toEqual([5]);
    expect(pladserForDato(HEM, '2026-12-20')).toEqual([]);
    expect(pladserForDato(HVM, '2027-01-29')).toEqual([]);
    expect(pladserForDato({ ...HEM, placeringskampe: [] }, '2026-12-18')).toEqual([]);
  });

  it('kampeTilServer: `placeringskamp` KUN på en række valgt som placeringskamp på en dag med en plads', () => {
    const rs = [
      r('2026-12-18', '15:00', 'Ungarn', 'Sverige', '5'),
      r('2026-12-18', '18:00', 'Norge', 'Danmark', '0'),
      r('2026-12-20', '18:00', 'Norge', 'Frankrig', '5'), // ingen plads på finaledagen → intet mærke
    ];
    expect(kampeTilServer(HEM, rs)).toEqual([
      { dato: '2026-12-18', tid: '15:00', hjemme: 'Ungarn', ude: 'Sverige', placeringskamp: 5 },
      { dato: '2026-12-18', tid: '18:00', hjemme: 'Norge', ude: 'Danmark' },
      { dato: '2026-12-20', tid: '18:00', hjemme: 'Norge', ude: 'Frankrig' },
    ]);
    // Kildens og vælgerens felter rejser aldrig med.
    expect(Object.keys(kampeTilServer(HEM, [{ ...rs[0], kilde: 'EHF', kildeMaerke: 5, noegle: 1 }])[0])).toEqual(['dato', 'tid', 'hjemme', 'ude', 'placeringskamp']);
  });

  it('i panelet: vælgeren starter UDEN valg, «Vis» venter på et — og mærket sendes', async () => {
    await aabnHem();
    const vaelger = screen.getByLabelText('Kampens art, kamp 1');
    expect(vaelger.value).toBe('');
    expect(within(vaelger).getAllByRole('option').map((o) => [o.value, o.textContent])).toEqual([
      ['', '– Vælg kampens art –'], ['0', 'En af semifinalerne'], ['5', 'Kampen om 5. pladsen'],
    ]);
    udfyld(1, { tid: '15:00', hjemme: 'Ungarn', ude: 'Sverige' });
    expect(screen.getByRole('button', { name: 'Vis hvad der oprettes' })).toBeDisabled();
    expect(screen.getByTestId('halve-raekker')).toHaveTextContent('Kamp 1 er ikke udfyldt — «Vis hvad der oprettes» kræver dato, tid og begge hold i hver række — og et valg i «Kampens art» på en dag med en placeringskamp.');
    fireEvent.change(vaelger, { target: { value: '5' } });
    expect(screen.queryByTestId('halve-raekker')).toBeNull();
    mockOpret.mockResolvedValueOnce({
      ok: true,
      data: { ...HEM_PLAN, nye: [{ id: 'r15-hun-swe', round: 15, etiket: 'Semifinaler', home: 'Ungarn', away: 'Sverige', kickoff: 1, tid: 'fre 18/12 kl. 15.00', odds: { 1: 2, X: 7, 2: 2 }, placeringskamp: 5, placering: 'kampen om 5. pladsen' }] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Vis hvad der oprettes' }));
    // Tør-kørslens tabel viser mærket ved kampen.
    expect(await screen.findByTestId('plan-placering-r15-hun-swe')).toHaveTextContent('Kampen om 5. pladsen');
    expect(mockOpret).toHaveBeenLastCalledWith({
      gameId: 'hem2026-damer', kampe: [{ dato: '2026-12-18', tid: '15:00', hjemme: 'Ungarn', ude: 'Sverige', placeringskamp: 5 }], dryRun: true,
    });
    // Og confirm navngiver mærket.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Opret de 1 kamp' }));
    expect(confirm.mock.calls[0][0]).toContain('Semifinaler: Ungarn – Sverige (kampen om 5. pladsen), fre 18/12 kl. 15.00');
    confirm.mockRestore();
  });

  it('fletForslag: kildens mærke sættes i vælgeren og huskes; samme par med ANDET mærke er ikke «det samme»', () => {
    const { raekker } = fletForslag([], [...FORSLAG, FEMTE], 'EHF');
    expect(raekker.map((x) => [x.hjemme, x.placering, x.kildeMaerke])).toEqual([
      ['Frankrig', '0', 0], ['Norge', '0', 0], ['Ungarn', '5', 5],
    ]);
    // En håndrække Ungarn–Sverige valgt som SEMI står ikke i stedet for kildens 5.-plads.
    const semiValgt = r('2026-12-18', '15:00', 'Ungarn', 'Sverige', '0');
    expect(fletForslag([semiValgt], [FEMTE], 'EHF').tilfoejet).toBe(1);
    // Samme mærke → den bevares, og forslaget tilføjes ikke.
    expect(fletForslag([r('2026-12-18', '15:00', 'Sverige', 'Ungarn', '5')], [FEMTE], 'EHF').tilfoejet).toBe(0);
  });

  it('fremmedeRaekker: samme par, men et andet valg end kildens, siges — med begge valg', () => {
    expect(fremmedeRaekker(HEM, [r('2026-12-18', '15:00', 'Ungarn', 'Sverige', '0')], [...FORSLAG, FEMTE], 'EHF')).toEqual([
      'Rækken Ungarn–Sverige (fre 18/12) er valgt som en af semifinalerne, men hos EHF er den kampen om 5. pladsen. Ret rækkens vælger, før du trykker «Vis hvad der oprettes».',
    ]);
    expect(fremmedeRaekker(HEM, [r('2026-12-18', '18:00', 'Norge', 'Danmark', '5')], [...FORSLAG, FEMTE], 'EHF')).toEqual([
      'Rækken Norge–Danmark (fre 18/12) er valgt som kampen om 5. pladsen, men hos EHF er den en af semifinalerne. Ret rækkens vælger, før du trykker «Vis hvad der oprettes».',
    ]);
    // Samme valg som kildens → intet.
    expect(fremmedeRaekker(HEM, [r('2026-12-18', '15:00', 'Ungarn', 'Sverige', '5')], [...FORSLAG, FEMTE], 'EHF')).toEqual([]);
  });

  it('QC B1b: vælgeren på en kilde-række BEVARER «fra EHF» — og en afvigelse fra kildens mærke siges ved rækken', async () => {
    await aabnHem();
    mockHent.mockResolvedValueOnce({ ok: true, data: { kilde: 'EHF', forslag: [FEMTE, FORSLAG[1]], meldinger: [] } });
    fireEvent.click(screen.getByRole('button', { name: '📋 Hent fra EHF' }));
    await screen.findByTestId('fra-kilde-2');
    expect(screen.getByLabelText('Kampens art, kamp 1').value).toBe('5');
    expect(screen.getByLabelText('Kampens art, kamp 2').value).toBe('0');
    expect(screen.queryByTestId('maerke-afvigelse-1')).toBeNull();
    fireEvent.change(screen.getByLabelText('Kampens art, kamp 1'), { target: { value: '0' } });
    expect(screen.getByTestId('fra-kilde-1')).toHaveTextContent('fra EHF');
    const adv = screen.getByTestId('maerke-afvigelse-1');
    expect(adv.textContent).toBe(`⚠ ${maerkeAfvigelseTekst('EHF', 'kampen om 5. pladsen', 'en af semifinalerne')}`);
    expect(adv.textContent).toBe('⚠ EHF siger, at kampen er kampen om 5. pladsen — du har valgt en af semifinalerne. Tjek kampprogrammet, før du trykker «Vis hvad der oprettes».');
    fireEvent.change(screen.getByLabelText('Kampens art, kamp 1'), { target: { value: '5' } });
    expect(screen.queryByTestId('maerke-afvigelse-1')).toBeNull();
  });
});

describe('krydstjek: kampen om 5. pladsen spilles af de to treere (QC B1a)', () => {
  // Samme stilling som ovenfor: I = Norge, Danmark, Ungarn (3), Rumænien …;
  // II = Frankrig, Holland, Sverige (3), Tyskland …
  const STYRKE = ['Norge', 'Danmark', 'Ungarn', 'Rumænien', 'Spanien', 'Montenegro', 'Frankrig', 'Holland', 'Sverige', 'Tyskland', 'Polen', 'Kroatien'];
  const N = Object.fromEntries(HAANDBOLD_EM2026_DAMER_HOLD.map((t) => [t.hbKode, t.name]));
  const PAR = [
    ['DEN', 'ROU', 8], ['HUN', 'ESP', 8], ['MNE', 'NOR', 8], ['DEN', 'NOR', 10], ['MNE', 'ESP', 10], ['HUN', 'ROU', 10],
    ['MNE', 'ROU', 12], ['HUN', 'DEN', 12], ['NOR', 'ESP', 12], ['MNE', 'DEN', 13], ['HUN', 'NOR', 13], ['ROU', 'ESP', 13],
    ['GER', 'POL', 9], ['CRO', 'SWE', 9], ['NED', 'FRA', 9], ['GER', 'FRA', 11], ['NED', 'SWE', 11], ['CRO', 'POL', 11],
    ['NED', 'POL', 13], ['CRO', 'GER', 13], ['FRA', 'SWE', 13], ['NED', 'GER', 14], ['CRO', 'FRA', 14], ['POL', 'SWE', 14],
  ];
  const KAMPE = PAR.map(([h, a, round]) => {
    const hv = STYRKE.indexOf(N[h]) < STYRKE.indexOf(N[a]);
    return { id: `r${round}-${h.toLowerCase()}-${a.toLowerCase()}`, round, home: N[h], away: N[a], homeGoals: hv ? 30 : 25, awayGoals: hv ? 25 : 30, result: hv ? '1' : '2' };
  });
  const raekke = (hjemme, ude, placering, over = {}) => ({ dato: '2026-12-18', tid: '15:00', hjemme, ude, placering, ...over });

  it('to treere som 5.-pladsen: intet at sige — og ingen falsk «nr. 3»-advarsel', () => {
    expect(krydsTjek(HEM, KAMPE, [raekke('Ungarn', 'Sverige', '5')])).toEqual([]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Ungarn', 'Sverige', '5', { kilde: 'EHF' })])).toEqual([]);
  });
  it('en toer som 5.-pladsen (forvekslet med en semi) siges ved navn — håndtastet og fra kilden', () => {
    expect(krydsTjek(HEM, KAMPE, [raekke('Danmark', 'Sverige', '5')])).toEqual([
      'Ifølge stillingen er Danmark nr. 2 i gruppe I — rækken har Danmark–Sverige som kampen om 5. pladsen, som spilles af nr. 3 fra hver gruppe.',
    ]);
    expect(krydsTjek(HEM, KAMPE, [raekke('Danmark', 'Sverige', '5', { kilde: 'EHF' })])).toEqual([
      'Ifølge stillingen er Danmark nr. 2 i gruppe I — EHF siger Danmark–Sverige som kampen om 5. pladsen, som spilles af nr. 3 fra hver gruppe.',
    ]);
    // Og en treer valgt som SEMI siges også (den håndtastede vej).
    expect(krydsTjek(HEM, KAMPE, [raekke('Norge', 'Ungarn', '0')])).toEqual([
      'Ifølge stillingen er Ungarn nr. 3 i gruppe I — rækken Norge–Ungarn står i semifinalerne.',
    ]);
  });
  // (p+1)/2 ANTAGER to grupper i fasen før (dame-EM). Med fire (VM-formatet
  // uden kvartfinaler) ville «nr. 3» være forkert — så tjekkes rækken ikke.
  it('fire grupper i fasen før: en placeringsrække tjekkes IKKE (antagelsen er to grupper)', () => {
    const faser = [
      ...HVM27G.faser.filter((f) => f.navn === 'Indledende runde' || f.navn === 'Hovedrunde'),
      { navn: 'Semifinaler', bestemt: 'Semifinalerne', fra: 14, til: 14, start: '2027-01-26', antalKampe: 2, knockout: true },
      { navn: 'Finaledag', bestemt: 'Finaledagen', fra: 15, til: 15, start: '2027-01-31', antalKampe: 2, knockout: true },
    ];
    const g = { ...HVM27G, faser, placeringskampe: [{ runde: 14, placering: 5 }] };
    const kampe = [...medFacit(HVM_INDLEDENDE, GRUPPE_A_KNAEK), ...hovedrundeKampe({ A: A_KNAEK_ORDEN.slice(0, 3) })];
    const r5 = { dato: '2027-01-26', tid: '15:00', hjemme: 'Tyskland', ude: 'Serbien', placering: '5' };
    expect(pladserForDato(g, '2027-01-26')).toEqual([5]);
    expect(krydsTjek(g, kampe, [r5])).toEqual([]);
    // Stillingen ER der (fire klare grupper med rækker) — ellers var [] gratis.
    const hr = grupperOversigt(g, kampe)[1].grupper;
    expect(hr.map((x) => [x.navn, Boolean(x.raekker)])).toEqual([['I', true], ['II', true], ['III', true], ['IV', true]]);
    const plads = (navn) => hr[0].raekker.findIndex((x) => x.teamName === navn) + 1;
    expect([plads('Tyskland'), plads('Serbien')]).not.toEqual([3, 3]);
  });
  it('en halv håndrække tjekkes ikke', () => {
    expect(krydsTjek(HEM, KAMPE, [raekke('Danmark', '', '5')])).toEqual([]);
  });
  it('i panelet: en HÅNDTASTET 5.-plads-række med en toer viser advarslen', async () => {
    await aabnHem();
    mockGetDocs.mockResolvedValue({ docs: KAMPE.map(({ id, ...d }) => ({ id, data: () => d })) });
    udfyld(1, { tid: '15:00', hjemme: 'Danmark', ude: 'Sverige' });
    fireEvent.change(screen.getByLabelText('Kampens art, kamp 1'), { target: { value: '5' } });
    const liste = await screen.findByRole('list', { name: 'Krydstjek mod stillingen' });
    expect(liste.textContent).toBe('⚠ Ifølge stillingen er Danmark nr. 2 i gruppe I — rækken har Danmark–Sverige som kampen om 5. pladsen, som spilles af nr. 3 fra hver gruppe.');
  });
});
