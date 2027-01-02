// ---------------------------------------------------------------------------
// DriftTab — statusfladen må ALDRIG lyve (TM-fund: klientlaget var utestet,
// ⚠-badget kunne fjernes med grøn suite):
//   - et forventet kort uden dokument er GRÅT ("afventer"), ikke et hul
//   - serverens naesteForventetFoer i fortiden = rødt "HAR IKKE KØRT"
//   - et status-dokument UDEN forventet kort vises alligevel (QC-fund:
//     divergens mellem klientens afledte liste og serverens SYNCED_GAMES)
//   - en læsefejl vises som fejl — aldrig som "ingen problemer"
//   - gruppens overskrift er spillets NAVN, også når dokumentet kun kender id'et
//   - kortene står pr. spil (aktive først, nyeste øverst); et AFSLUTTET spil
//     viser kun kort, der er et problem — et rødt/gult kort gemmer sig aldrig
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const mockDrift = vi.fn();
vi.mock('./useDriftStatus', async (orig) => ({
  ...(await orig()),
  useDriftStatus: () => mockDrift(),
}));
// mockEkstraSpil: en test kan lægge et spil OVEN I standardlisten (dame-EM
// nedenfor) uden at ændre de øvrige testes tal.
const mockEkstraSpil = [];
// mockErstatSpil: en test kan ERSTATTE hele listen (de ægte spil nedenfor).
const mockErstatSpil = [];
// mockSpilTilstand: en test kan lade spillisten være undervejs (loading) eller
// tom efter indlæsning (useGames sætter [] ved læsefejl — uden fejlfelt).
const mockSpilTilstand = { loading: false, tom: false };
vi.mock('../games/useGames', () => ({
  useGames: () => ({
    loading: mockSpilTilstand.loading,
    games: mockSpilTilstand.tom ? [] : mockErstatSpil.length ? [...mockErstatSpil] : [
      ...mockEkstraSpil,
      // type/status SKAL med i fixturen: reminder-kortets gate
      // (forventerPaamindelser) kræver football + open/live. Uden felterne
      // gav gaten 0 reminder-kort, og suiten stod grøn på en feature, der
      // ikke gjorde noget (arkitektens fælde-advarsel på planen).
      { id: 'sl', name: 'Superligaen', type: 'football', status: 'open', sync: { provider: 'superliga' } },
      { id: 'pl', name: 'Premier League', type: 'football', status: 'live', sync: { provider: 'pulselive' } },
      { id: 'tour', name: 'Touren', type: 'cycling', status: 'finished' }, // intet sync-felt → ingen kort
    ],
  }),
}));
vi.mock('../../firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));
// Postbudets to knapper går gennem adminActions — attrappen svarer det, en
// test sætter op, så fladen kan bevises på INDHOLDET af svaret.
const mockSendNu = vi.fn();
const mockTestAlarm = vi.fn();
vi.mock('./adminActions', () => ({
  callSendDriftAlarmMailNu: () => mockSendNu(),
  callFyrTestAlarm: () => mockTestAlarm(),
}));

import DriftTab, {
  forventedeKoersler, globaleKoersler, driftGrupper, erForsinket, erProblem,
} from './DriftTab';
import { HAANDBOLD_SPIL } from '../../test/faseKalender';

const basis = { status: [], alarmer: [], loading: false, error: '' };

describe('forventedeKoersler — matrixen maskineri × spil', () => {
  const SL = { id: 'superliga2627', name: 'Superligaen', type: 'football', status: 'open', sync: { provider: 'superliga' } };
  const typer = (g) => forventedeKoersler([g]).map((k) => k.type);

  it('et spil med livescore-kortlægning får et Live-mål-kort — jobbet har intet søskende-job', () => {
    expect(typer(SL)).toEqual(['sweep', 'kickoff', 'livemaal', 'reminder']);
  });

  it('SAMME provider, andet spil-id: intet Live-mål-kort (gaten er evnen, ikke provideren)', () => {
    expect(typer({ ...SL, id: 'sl2728' })).toEqual(['sweep', 'kickoff', 'reminder']);
  });

  // 6/12 2026: dame-EM fik kickoff-synk fra EHF — og dermed sit Drift-kort.
  // Bevist på PRÆCIS spillet, som seedGames skriver det (seedPayload), og
  // rendret: kortet skal VISES, ikke kun stå i listen.
  it('dame-EM (som seedGames skriver det) får et kickoff-kort — og det vises', async () => {
    const { GAMES } = await import('../../../scripts/games.mjs');
    const { seedPayload } = await import('../../../scripts/seed-payload.mjs');
    const { id, ...data } = GAMES.find((g) => g.id === 'hem2026-damer');
    const dok = seedPayload(data, { exists: false, now: null });
    const HEM = { id, ...dok };
    expect(typer(HEM)).toContain('kickoff');
    mockEkstraSpil.push(HEM);
    try {
      mockDrift.mockReturnValue(basis);
      render(<DriftTab />);
      // Titlen er nu kun kørslens navn — spillet står i gruppens overskrift.
      const hem = screen.getByRole('region', { name: 'Dame-EM i håndbold 2026' });
      expect(within(hem).getByText('Daglig kickoff-synk')).toBeInTheDocument();
      expect(screen.getAllByText(/Daglig kickoff-synk/).length).toBe(3);
    } finally {
      mockEkstraSpil.length = 0;
    }
    // Modstykket: samme spil sat til Afsluttet har ingen gruppe og intet kort
    // (matrixen selv er uændret — reglen står i driftGrupper).
    expect(driftGrupper([{ ...HEM, status: 'finished' }], [], 0).map((g) => g.key)).toEqual(['platform']);
  });

  it('et spil uden synk får ingen kørsels-kort', () => {
    expect(typer({ id: 'tour', name: 'Touren', type: 'cycling', status: 'finished' })).toEqual([]);
  });

  // Strandede-alarmen gælder nu ALLE aktive kampspil (facitVagt.js). Et
  // kampspil uden synk har intet sweep-kort — derfor sit eget facit-vagt-kort,
  // ellers var en vagt, der aldrig har kørt, usynlig.
  it('et aktivt kampspil UDEN synk får facit-vagt-kortet (og påmindelser) — intet sweep', () => {
    const HB = { id: 'hvm2027', name: 'Håndbold-VM 2027', type: 'football', status: 'open' };
    expect(typer(HB)).toEqual(['reminder', 'facitvagt']);
    expect(typer({ ...HB, status: 'finished' })).toEqual([]);
  });

  // Fraværs-modstykket: et SYNKET spil vogtes af sweep'et og må ikke få to
  // kort for samme vagt.
  it('et synket spil får IKKE facit-vagt-kortet — sweep-kortet er dets vagt', () => {
    expect(typer(SL)).not.toContain('facitvagt');
  });

  // Den VENDTE gate: før afgjorde !!sync.provider både sweep- og facit-vagt-
  // rækken. Et kampspil med en provider, serveren ikke har implementeret,
  // står ikke i SYNCED_GAMES — serveren skriver altså et facit-vagt-kort for
  // det og ALDRIG et sweep-kort. Fladen ventede på det forkerte kort.
  it('en endnu ikke implementeret provider: facit-vagt-kortet — intet sweep', () => {
    const NYT = { id: 'hvm2027', name: 'Håndbold-VM 2027', type: 'football', status: 'open', sync: { provider: 'endnu-ikke-bygget' } };
    expect(typer(NYT)).toEqual(['reminder', 'facitvagt']);
    expect(typer(NYT)).not.toContain('sweep');
  });

  // D9.4: næste fases kampe. Et spil MED gyldig fasekalender, der er åbent
  // eller i gang, får kortet `fasekampe` — med eller uden synk. Ligaerne har
  // ingen kalender og intet kort (fraværet er vagten mod en proxy-gate).
  it('et spil med fasekalender får fasekampe-kortet — ligaerne, et afsluttet spil og en ugyldig kalender gør ikke', () => {
    const HVM = { ...HAANDBOLD_SPIL, id: 'hvm2027', status: 'open' };
    expect(typer(HVM)).toEqual(['reminder', 'facitvagt', 'fasekampe']);
    expect(typer({ ...HVM, sync: { provider: 'superliga' } })).toContain('fasekampe');
    expect(typer({ ...HVM, status: 'finished' })).toEqual([]);
    expect(typer({ ...HVM, faser: [{ ...HVM.faser[0], fra: 2 }] })).not.toContain('fasekampe');
    expect(typer(SL)).not.toContain('fasekampe');
    expect(typer({ id: 'hvm2027', name: 'Håndbold-VM 2027', type: 'football', status: 'open' })).not.toContain('fasekampe');
  });

  it('tegner fasekampe-kortet med det danske navn', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{
        id: 'fasekampe-hvm2027', type: 'fasekampe', gameId: 'hvm2027', gameNavn: 'Håndbold-VM 2027',
        niveau: 'ok', besked: 'Hovedrunde: 0 af 36 kampe er lagt ind.', koertAt: Date.now(), naesteForventetFoer: Date.now() + 3600e3,
      }],
    });
    render(<DriftTab />);
    // hvm2027 står ikke i attrappens spilliste → sin egen «findes ikke»-gruppe.
    const hvm = screen.getByRole('region', { name: 'hvm2027 (findes ikke i spillisten)' });
    expect(within(hvm).getByText('Fasekampe-vagt (næste fases kampe)')).toBeInTheDocument();
    expect(screen.getByText('Hovedrunde: 0 af 36 kampe er lagt ind.')).toBeInTheDocument();
    expect(screen.queryByText(/^fasekampe/)).toBeNull();
  });

  it('tegner facit-vagt-kortet med det danske navn', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{
        id: 'facitvagt-hvm2027', type: 'facitvagt', gameId: 'hvm2027', gameNavn: 'Håndbold-VM 2027',
        niveau: 'fejl', besked: '✖ 1 kamp uden facit længe efter kickoff — point er ikke afregnet.', koertAt: Date.now(), naesteForventetFoer: null,
      }],
    });
    render(<DriftTab />);
    const hvm = screen.getByRole('region', { name: 'hvm2027 (findes ikke i spillisten)' });
    expect(within(hvm).getByText('Facit-vagt (spil uden synk)')).toBeInTheDocument();
    expect(screen.queryByText(/^facitvagt/)).toBeNull();
  });

  it('tegner Live-mål-kortet med det danske navn og kørslens linje', () => {
    // useGames-attrappen ovenfor kender kun 'sl'/'pl' — så kortet bevises via
    // status-dokumentet (orphan-grenen), som fladen viser med TYPE_NAVN. Dets
    // gameNavn «Superligaen» er det SAMME som attrappens 'sl' — overskriften
    // dannes derfor af id'et, ellers stod der to regioner med samme navn.
    mockDrift.mockReturnValue({
      ...basis,
      status: [{
        id: 'livemaal-superliga2627', type: 'livemaal', gameId: 'superliga2627', gameNavn: 'Superligaen',
        niveau: 'ok', besked: 'Live-mål: 1 kamp i gang, 1 liste skrevet.', koertAt: Date.now(), naesteForventetFoer: null,
      }],
    });
    render(<DriftTab />);
    const ukendt = screen.getByRole('region', { name: 'superliga2627 (findes ikke i spillisten)' });
    expect(within(ukendt).getByText('Live-mål (kampe i gang)')).toBeInTheDocument();
    expect(within(ukendt).getByText(/kan det slettes i Firestore-konsollen/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Superligaen' })).queryByText('Live-mål (kampe i gang)')).toBeNull();
    expect(screen.getByText(/1 liste skrevet/)).toBeInTheDocument();
    expect(screen.queryByText(/^livemaal/)).toBeNull();
  });
});

describe('DriftTab', () => {
  it('tegner GRÅT kort pr. forventet kørsel uden dokument — aldrig et hul i listen', () => {
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    // BÅDE SL og PL har kickoff-synk (begge providere har hentKickoffs), så:
    // SL: sweep + kickoff + reminder. PL: sweep + kickoff + reminder.
    // Touren (uden sync, cycling/finished): ingenting.
    // 4 → 6: SL og PL fik hver et påmindelses-kort (09-jobbet kunne før kun
    // fejle tavst — opgave #47). 6 → 7: alarm-postbudets globale kort
    // (vendt bevidst — et postbud, der aldrig har kørt, må ikke være usynligt).
    // Grupperingen pr. spil ændrer med vilje IKKE tallet: begge spil er aktive.
    expect(screen.getAllByText('afventer første kørsel').length).toBe(7);
    // Præcist TO kickoff-kort — ét for hvert synket spil, ikke kun PL. Ét af
    // dem SKAL være Superligaens (kortet står i gruppen «Superligaen»).
    expect(screen.getAllByText(/Daglig kickoff-synk/).length).toBe(2);
    expect(within(screen.getByRole('region', { name: 'Superligaen' })).getByText('Daglig kickoff-synk')).toBeInTheDocument();
    expect(screen.queryByText(/Touren/)).toBeNull();
  });

  // Matrixen maskineri × spil for påmindelses-kortet: præcis de spil, 09-
  // jobbet kører for, har et kort — med det DANSKE navn, aldrig den rå
  // 'reminder'-streng (den ville ellers stå der via orphan-grenen).
  it('påmindelses-kort for præcis de aktive fodbold-spil — på dansk', () => {
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    expect(screen.getAllByText(/Daglig tip-påmindelse/).length).toBe(2);
    expect(within(screen.getByRole('region', { name: 'Superligaen' })).getByText('Daglig tip-påmindelse')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Premier League' })).getByText('Daglig tip-påmindelse')).toBeInTheDocument();
    expect(screen.queryByText(/reminder/)).toBeNull();
    expect(screen.queryByText(/Touren/)).toBeNull();
  });

  // Afslutnings-status: når et spil sættes til finished, forsvinder dets
  // forventede kort, og serveren lukker dokumentet med naesteForventetFoer:
  // null. Et sådant dokument (vises via orphan-grenen) må ALDRIG stå som
  // "HAR IKKE KØRT til tiden" — det var den evigt-røde fælde fra planen.
  it('et lukket kort (naesteForventetFoer: null) står aldrig som "HAR IKKE KØRT"', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{
        id: 'reminder-gammel', type: 'reminder', gameId: 'gammel', gameNavn: 'Gammelt spil',
        niveau: 'ok', besked: 'Spillet er afsluttet — der sendes ikke flere påmindelser.',
        koertAt: 1, naesteForventetFoer: null,
      }],
    });
    render(<DriftTab />);
    expect(screen.getByText(/Spillet er afsluttet/)).toBeInTheDocument();
    expect(screen.queryByText('HAR IKKE KØRT til tiden')).toBeNull();
  });

  it('serverens naesteForventetFoer i fortiden gør kortet rødt "HAR IKKE KØRT til tiden"', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{ id: 'sweep-sl', type: 'sweep', gameId: 'sl', gameNavn: 'sl', niveau: 'ok', besked: 'Alt vel.', koertAt: 1, naesteForventetFoer: Date.now() - 60000 }],
    });
    render(<DriftTab />);
    expect(screen.getByText('HAR IKKE KØRT til tiden')).toBeInTheDocument();
  });

  it('et status-dokument UDEN forventet kort vises alligevel — et rødt dokument må ikke gemme sig i divergensen', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{ id: 'sweep-vaek', type: 'sweep', gameId: 'vaek', gameNavn: 'vaek', niveau: 'fejl', besked: 'Resultat-synken fejlede.', koertAt: 1, naesteForventetFoer: Date.now() + 3600000 }],
    });
    render(<DriftTab />);
    expect(screen.getByText(/Resultat-synken fejlede/)).toBeInTheDocument();
  });

  it('en læsefejl vises som fejl — aldrig som "ingen problemer"', () => {
    mockDrift.mockReturnValue({ ...basis, error: 'Kunne ikke hente driftstatus — det er i sig selv en driftfejl.' });
    render(<DriftTab />);
    expect(screen.getByText(/i sig selv en driftfejl/)).toBeInTheDocument();
    expect(screen.queryByText(/ingen åbne/)).toBeNull();
  });

  it('overskriften er spillets NAVN — også når serverens dokument kun kender det rå id', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{ id: 'sweep-sl', type: 'sweep', gameId: 'sl', gameNavn: 'sl', niveau: 'ok', besked: 'Alt vel.', koertAt: 1, naesteForventetFoer: Date.now() + 3600000 }],
    });
    render(<DriftTab />);
    const sl = screen.getByRole('region', { name: 'Superligaen' });
    expect(within(sl).getByText('Times-sweep (facit + tabel)')).toBeInTheDocument();
    expect(within(sl).getByText('Alt vel.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'sl' })).toBeNull();
    expect(screen.queryByRole('region', { name: /^sl/ })).toBeNull();
  });

  it('kvittér-knappen findes kun på ukvitterede alarmer, der kræver kvittering', () => {
    mockDrift.mockReturnValue({
      ...basis,
      alarmer: [
        { id: 'a1', besked: 'Genåbning afvist.', kraeverKvittering: true, kvitteretAt: null, loestAt: null, antal: 1, foersteSetAt: 1, sidstSetAt: 1 },
        { id: 'a2', besked: 'Strandet kamp.', kraeverKvittering: false, kvitteretAt: null, loestAt: null, antal: 1, foersteSetAt: 1, sidstSetAt: 1 },
      ],
    });
    render(<DriftTab />);
    expect(screen.getAllByRole('button', { name: /Kvittér/ }).length).toBe(1);
  });
});

// ── Alarm-postbudet: kortet, knapperne og titlerne ──────────────────────────
describe('DriftTab — alarm-postbudet', () => {
  // Attrapperne deles af hele filen, og vitest nulstiller dem ikke selv: uden
  // dette afhang «kaldt 1 gang» / «ikke kaldt» af testenes rækkefølge og blev
  // rødt under --sequence.shuffle (3 af 3 seeds).
  beforeEach(() => {
    mockSendNu.mockReset();
    mockTestAlarm.mockReset();
  });

  it('postbudet er et GLOBALT kort («Platformen») med dansk navn — og forventedeKoersler(games) er uændret', () => {
    expect(globaleKoersler()).toEqual([{ type: 'postbud', gameId: null, gameNavn: 'Platformen' }]);
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    // Platformen er den FØRSTE gruppe og bærer præcis ét kort: postbudet.
    const regioner = screen.getAllByRole('region');
    expect(regioner[0]).toHaveAccessibleName('Platformen');
    expect(within(regioner[0]).getAllByText(/./, { selector: 'strong' }).map((e) => e.textContent))
      .toEqual(['Alarm-mail (hvert 15. min)']);
    expect(screen.queryByText(/^postbud/)).toBeNull();
  });

  it('postbudets dokument (gameId null) lander på det globale kort — ét kort, ikke et ekstra orphan-kort', () => {
    mockDrift.mockReturnValue({
      ...basis,
      status: [{
        id: 'postbud', type: 'postbud', gameId: null, gameNavn: 'Platformen', niveau: 'ok',
        besked: 'Sendt til 2 modtagere (1 alarm).', koertAt: Date.now(), naesteForventetFoer: Date.now() + 1e6,
      }],
    });
    render(<DriftTab />);
    expect(screen.getAllByText(/Alarm-mail \(hvert 15\. min\)/).length).toBe(1);
    expect(screen.getByText('Sendt til 2 modtagere (1 alarm).')).toBeInTheDocument();
  });

  it('introen siger, at alarmer og fejlede kørsler MAILES inden for 15 min — pull blev push', () => {
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    expect(screen.getByText(/mailes til administratorerne inden for 15 min/)).toBeInTheDocument();
  });

  it('«Send alarm-mail nu» kalder postbudet og viser SERVERENS svar — ikke bare «ok»', async () => {
    mockSendNu.mockResolvedValue({ ok: true, data: { niveau: 'ok', besked: 'Sendt til 2 modtagere (3 alarmer).', sendt: 2 } });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    expect(await screen.findByText('Sendt til 2 modtagere (3 alarmer).')).toBeInTheDocument();
    expect(mockSendNu).toHaveBeenCalledTimes(1);
    expect(mockTestAlarm).not.toHaveBeenCalled();
  });

  it('«Send en test-alarm» kalder fyrTestAlarm og siger, hvad der sker nu — og at kvitteringen lukker den', async () => {
    mockTestAlarm.mockResolvedValue({ ok: true, data: { ok: true } });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '🧪 Send en test-alarm' }));
    const svar = await screen.findByText(/Test-alarmen er oprettet/);
    expect(svar.textContent).toMatch(/inden for 15 min/);
    expect(svar.textContent).toMatch(/Kvittér alarmen herunder bagefter; så forsvinder den\./);
    expect(mockTestAlarm).toHaveBeenCalledTimes(1);
  });

  it('serverens afvisning vises som fejl — et klik er aldrig tavst', async () => {
    mockTestAlarm.mockResolvedValue({ ok: false, error: 'Vent 10 minutter mellem test-alarmer.' });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '🧪 Send en test-alarm' }));
    expect(await screen.findByText('Vent 10 minutter mellem test-alarmer.')).toBeInTheDocument();
    expect(screen.queryByText(/Test-alarmen er oprettet/)).toBeNull();
  });

  it('AlarmKort viser serverens titel — og typen, når et gammelt dokument mangler feltet', () => {
    mockDrift.mockReturnValue({
      ...basis,
      alarmer: [
        { id: 'a1', type: 'kickoff48t', titel: 'Kamp flyttet til under 48 timer', besked: 'k1 er flyttet.', kraeverKvittering: true, kvitteretAt: null, loestAt: null, antal: 1, foersteSetAt: 1, sidstSetAt: 1 },
        { id: 'a2', type: 'strandet', besked: 'Strandet kamp.', kraeverKvittering: false, kvitteretAt: null, loestAt: null, antal: 1, foersteSetAt: 1, sidstSetAt: 1 },
      ],
    });
    render(<DriftTab />);
    expect(screen.getByText('Kamp flyttet til under 48 timer')).toBeInTheDocument();
    expect(screen.getByText('strandet')).toBeInTheDocument();
  });

  // Tillæg efter mutationstest: tre klik-veje overlevede med alt grønt.
  it('«Send alarm-mail nu» uden besked i svaret falder tilbage på «Postbudet kørte.» — et klik er aldrig tavst', async () => {
    mockSendNu.mockResolvedValue({ ok: true, data: {} });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    expect(await screen.findByText('Postbudet kørte.')).toBeInTheDocument();
  });

  it('serverens afvisning af «Send alarm-mail nu» vises som fejl-badge — og ikke som et svar', async () => {
    mockSendNu.mockResolvedValue({ ok: false, error: 'Kun owner/global admin har adgang.' });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    expect(await screen.findByText('Kun owner/global admin har adgang.')).toHaveClass('badge--red');
    expect(screen.queryByText('Postbudet kørte.')).toBeNull();
  });

  it('begge knapper er låst, mens et kald er i gang — et dobbeltklik koster ikke to kald', async () => {
    let frigiv;
    mockSendNu.mockReturnValue(new Promise((resolve) => { frigiv = resolve; }));
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    expect(screen.getByRole('button', { name: '📨 Send alarm-mail nu' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '🧪 Send en test-alarm' })).toBeDisabled();
    frigiv({ ok: true, data: { besked: 'Færdig.' } });
    expect(await screen.findByText('Færdig.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '📨 Send alarm-mail nu' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '🧪 Send en test-alarm' })).toBeEnabled();
    expect(mockSendNu).toHaveBeenCalledTimes(1);
  });
});

describe('DriftTab — postbudets svar farves efter serverens niveau', () => {
  it('et «fejl»-svar (SMTP mangler) står som rødt badge — ikke som neutral tekst, der ligner succes', async () => {
    mockSendNu.mockResolvedValue({ ok: true, data: { niveau: 'fejl', besked: 'SMTP_PASSWORD mangler — 2 alarmer kunne ikke mailes.', sendt: 0 } });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    const svar = await screen.findByText('SMTP_PASSWORD mangler — 2 alarmer kunne ikke mailes.');
    expect(svar.className).toMatch(/badge--red/);
  });

  it('et «ok»-svar står som almindelig tekst', async () => {
    mockSendNu.mockResolvedValue({ ok: true, data: { niveau: 'ok', besked: 'Sendt til 1 modtager (1 alarm).', sendt: 1 } });
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    fireEvent.click(screen.getByRole('button', { name: '📨 Send alarm-mail nu' }));
    const svar = await screen.findByText('Sendt til 1 modtager (1 alarm).');
    expect(svar.className).not.toMatch(/badge--red/);
  });
});

// ── Gruppering pr. spil og oprydning for afsluttede spil ─────────────────────
// Ejeren (2/1 2027): «Det skal ryddes op i drifts siden» — gruppér pr. spil,
// og fjern kort, der ikke giver mening længere. Reglen: et kendt, AFSLUTTET
// spil har ingen forventede kort og viser kun dokumenter, der er et problem.
describe('DriftTab — kørslerne grupperet pr. spil', () => {
  const NU = 1_800_000_000_000; // 15/1 2027 kl. 08:00 UTC
  const AFSLUTTEDE_2_1 = ['vm2026', 'tour2026', 'hem2026-damer', 'pl2627-efteraar'];

  // Uret fryses på NU for hele blokken: dok() sætter fristen til NU + 1 time,
  // og kortet tegnes med Date.now(). Med det ægte ur blev de afsluttede spils
  // ok-kort «forsinkede» efter 15/1 2027 kl. 09 UTC — og testen rød for alle
  // senere ændringer (TM-fund). Kun Date fakes; setTimeout er ægte.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NU);
  });
  afterEach(() => {
    vi.useRealTimers();
    mockSpilTilstand.loading = false;
    mockSpilTilstand.tom = false;
  });

  // De ÆGTE spil, som seedGames skriver dem — med produktionens status pr.
  // 2/1 2027 sat eksplicit: status er admin-ejet (seed-payload.mjs ADMIN_OWNED),
  // så games.mjs' 'open' er kun oprettelsesstatus.
  async function aegteSpil() {
    const { GAMES } = await import('../../../scripts/games.mjs');
    const { seedPayload } = await import('../../../scripts/seed-payload.mjs');
    return GAMES.map(({ id, ...data }) => ({
      id,
      ...seedPayload(data, { exists: false, now: null }),
      status: AFSLUTTEDE_2_1.includes(id) ? 'finished' : 'open',
    }));
  }
  const dok = (type, gameId, niveau, extra = {}) => ({
    id: `${type}-${gameId}`, type, gameId, gameNavn: gameId, niveau,
    besked: `${type} for ${gameId}: ${niveau}`, koertAt: NU - 1000, naesteForventetFoer: NU + 3600e3, ...extra,
  });
  const titler = (region) => within(region).queryAllByText(/./, { selector: 'strong' }).map((e) => e.textContent);
  const alleSweep = ['Times-sweep (facit + tabel)', 'Daglig kickoff-synk', 'Live-mål (kampe i gang)', 'Daglig tip-påmindelse'];

  function renderMed(games, status) {
    mockErstatSpil.length = 0;
    mockErstatSpil.push(...games);
    mockDrift.mockReturnValue({ ...basis, status });
    try {
      render(<DriftTab />);
    } finally {
      mockErstatSpil.length = 0;
    }
  }

  it('de ægte spil 2/1: Platformen, så de aktive nyeste først — de afsluttede spils ok-kort står der ikke', async () => {
    const games = await aegteSpil();
    // Præcis kortene fra ejerens skærmbillede for de afsluttede spil (alle ok),
    // plus de lukke-kort, serveren skriver ved afslutning (ok, frist null).
    const status = [
      dok('sweep', 'hem2026-damer', 'ok', { besked: '0 færdige kampe' }),
      dok('kickoff', 'hem2026-damer', 'ok', { besked: '0 tjekket' }),
      dok('reminder', 'hem2026-damer', 'ok', { besked: 'Spillet er afsluttet — der sendes ikke flere påmindelser.', naesteForventetFoer: null }),
      dok('fasekampe', 'hem2026-damer', 'ok', { naesteForventetFoer: null }),
      dok('sweep', 'pl2627-efteraar', 'ok'),
      dok('kickoff', 'pl2627-efteraar', 'ok'),
      dok('livemaal', 'pl2627-efteraar', 'ok', { naesteForventetFoer: null }),
      dok('minut', 'pl2627-efteraar', 'ok', { naesteForventetFoer: null }),
    ];
    renderMed(games, status);
    const regioner = screen.getAllByRole('region');
    expect(regioner.map((r) => within(r).getByRole('heading').textContent)).toEqual([
      'Platformen', 'Premier League 2026/27 — forår', 'Håndbold-VM 2027', 'Superligaen 2026/27',
    ]);
    expect(titler(regioner[0])).toEqual(['Alarm-mail (hvert 15. min)']);
    expect(titler(regioner[1])).toEqual(alleSweep);
    expect(titler(regioner[2])).toEqual(['Daglig tip-påmindelse', 'Facit-vagt (spil uden synk)', 'Fasekampe-vagt (næste fases kampe)']);
    expect(titler(regioner[3])).toEqual(alleSweep);
    // Ingen gruppe og intet spor af de afsluttede spil.
    for (const navn of ['VM 2026', 'Tour de France 2026', 'Dame-EM i håndbold 2026', 'Premier League 2026/27 — efterår']) {
      expect(screen.queryByRole('heading', { name: new RegExp(`^${navn}`) })).toBeNull();
    }
    expect(screen.queryByText('0 færdige kampe')).toBeNull();
    expect(screen.queryByText('0 tjekket')).toBeNull();
    expect(screen.queryByText(/Spillet er afsluttet/)).toBeNull();
    expect(screen.queryByText(/for pl2627-efteraar/)).toBeNull();
    // Spillet står i overskriften — aldrig i korttitlen.
    expect(screen.getAllByText(/./, { selector: 'strong' }).some((e) => e.textContent.includes(' · '))).toBe(false);
    // Slette-rådet hører KUN til ukendte spil-id'er — aldrig under Platformen
    // eller et aktivt spil (TM-fund: {gruppe.ukendt && …} → {true && …} var grøn).
    expect(screen.queryByText(/Firestore-konsollen/)).toBeNull();
    expect(screen.queryByText(/Spillisten er tom/)).toBeNull();
  });

  it('et afsluttet spil med en advarsel eller et forsinket kort VISES — under «· Afsluttet», efter de aktive', async () => {
    const games = await aegteSpil();
    renderMed(games, [
      dok('kickoff', 'hem2026-damer', 'advarsel', { besked: 'EHF svarede ikke.', naesteForventetFoer: NU + 3600e3 }),
      dok('sweep', 'pl2627-efteraar', 'ok', { besked: 'Alt vel.', naesteForventetFoer: NU - 60e3 }),
      dok('minut', 'hem2026-damer', 'ok', { naesteForventetFoer: null }),
    ]);
    const navne = screen.getAllByRole('region').map((r) => within(r).getByRole('heading').textContent);
    expect(navne).toEqual([
      'Platformen', 'Premier League 2026/27 — forår', 'Håndbold-VM 2027', 'Superligaen 2026/27',
      'Dame-EM i håndbold 2026 · Afsluttet', 'Premier League 2026/27 — efterår · Afsluttet',
    ]);
    const hem = screen.getByRole('region', { name: 'Dame-EM i håndbold 2026 · Afsluttet' });
    expect(titler(hem)).toEqual(['Daglig kickoff-synk']);
    expect(within(hem).getByText('EHF svarede ikke.')).toBeInTheDocument();
    expect(within(hem).getByText('advarsel')).toBeInTheDocument();
    const plE = screen.getByRole('region', { name: 'Premier League 2026/27 — efterår · Afsluttet' });
    expect(titler(plE)).toEqual(['Times-sweep (facit + tabel)']);
    expect(within(plE).getByText('HAR IKKE KØRT til tiden')).toBeInTheDocument();
    // Intet «afventer» for et afsluttet spil — det har ingen forventede kort.
    expect(within(hem).queryByText('afventer første kørsel')).toBeNull();
    expect(within(plE).queryByText('afventer første kørsel')).toBeNull();
    // Et afsluttet spil FINDES i listen — slette-rådet gælder det ikke.
    expect(screen.queryByText(/Firestore-konsollen/)).toBeNull();
  });

  it('et AKTIVT spils ok minut-dokument vises i spillets gruppe — efter de forventede kort', async () => {
    const games = await aegteSpil();
    renderMed(games, [dok('minut', 'pl2627-foraar', 'ok', { besked: 'Minut-synk: 2 kampe fulgt.', naesteForventetFoer: null })]);
    const plF = screen.getByRole('region', { name: 'Premier League 2026/27 — forår' });
    expect(titler(plF)).toEqual([...alleSweep, 'Minut-synk (kampdage)']);
    expect(within(plF).getByText('Minut-synk: 2 kampe fulgt.')).toBeInTheDocument();
  });

  it('introen siger, at kortene står pr. spil, og hvornår et afsluttet spil står her — ordret', () => {
    mockDrift.mockReturnValue(basis);
    render(<DriftTab />);
    const intro = screen.getByText(/Kører maskineriet/);
    expect(intro.textContent).toContain(
      'Kørslerne står under hvert sit spil, de aktive først og nyeste øverst. Sættes et spil '
      + 'til Afsluttet under 🗓️ Spil-tidsplan, forsvinder det herfra og kommer kun igen, hvis en af '
      + 'dets kørsler fejler, advarer eller ikke har kørt til tiden.',
    );
    expect(intro.textContent).not.toMatch(/skjul|fold/i);
  });

  // Garantien som invariant: hvert dokument, der er et problem, står i PRÆCIS
  // én gruppe — uanset type, spilstatus, og om spillet findes i listen. Kun et
  // ok, ikke-forsinket dokument for et kendt, afsluttet spil udelades.
  it('invariant: 8 typer × 7 ægte spil + et ukendt id + platformen × {ok, advarsel, fejl, ok+forsinket, uden niveau}', async () => {
    const games = await aegteSpil();
    const typer = ['sweep', 'minut', 'livemaal', 'kickoff', 'reminder', 'facitvagt', 'fasekampe', 'postbud'];
    // null og '' er begge «uden spil» (Platformen) — et tomt id må ikke falde
    // mellem to stole.
    const ids = [...games.map((g) => g.id), 'forsvundet2025', null, ''];
    const varianter = {
      ok: { niveau: 'ok' },
      advarsel: { niveau: 'advarsel' },
      fejl: { niveau: 'fejl' },
      forsinket: { niveau: 'ok', naesteForventetFoer: NU - 1 },
      udenNiveau: { niveau: undefined },
      // Et niveau, klienten ikke kender, er hellere vist end skjult.
      ukendtNiveau: { niveau: 'info' },
    };
    for (const [variant, felter] of Object.entries(varianter)) {
      const status = typer.flatMap((t) => ids.map((id) => dok(t, id, felter.niveau, felter)));
      const grupper = driftGrupper(games, status, NU);
      const vist = grupper.flatMap((g) => g.kort.map((k) => k.doc)).filter(Boolean);
      for (const d of status) {
        const gange = vist.filter((v) => v === d).length;
        const afsluttet = AFSLUTTEDE_2_1.includes(d.gameId);
        const forventet = variant === 'ok' && afsluttet ? 0 : 1;
        expect(gange, `${variant} ${d.type}-${d.gameId}`).toBe(forventet);
      }
      // Ingen dublerede nøgler — hverken grupper eller kort i en gruppe.
      expect(new Set(grupper.map((g) => g.key)).size).toBe(grupper.length);
      for (const g of grupper) {
        const n = g.kort.map((k) => `${k.forventet.type}-${k.forventet.gameId}`);
        expect(new Set(n).size, g.key).toBe(n.length);
      }
    }
  });

  it('erForsinket: fristen selv er IKKE forsinket, ét ms efter er — samme regel i kortet og i filteret', async () => {
    expect(erForsinket({ naesteForventetFoer: 1000 }, 1000)).toBe(false);
    expect(erForsinket({ naesteForventetFoer: 1000 }, 1001)).toBe(true);
    expect(erForsinket({ naesteForventetFoer: null }, 1e15)).toBe(false);
    expect(erForsinket(undefined, 1e15)).toBe(false);
    expect(erProblem({ niveau: 'ok', naesteForventetFoer: 1000 }, 1000)).toBe(false);
    expect(erProblem({ niveau: 'ok', naesteForventetFoer: 1000 }, 1001)).toBe(true);
    expect(erProblem({ niveau: undefined }, 0)).toBe(true);
    const games = await aegteSpil();
    const sweepE = dok('sweep', 'pl2627-efteraar', 'ok', { naesteForventetFoer: 1000 });
    expect(driftGrupper(games, [sweepE], 1000).some((g) => g.key === 'spil-pl2627-efteraar')).toBe(false);
    expect(driftGrupper(games, [sweepE], 1001).find((g) => g.key === 'spil-pl2627-efteraar').kort.map((k) => k.doc))
      .toEqual([sweepE]);
    // Kortet bruger samme regel på samme øjeblik (uret står på NU — beforeEach).
    renderMed(games, [dok('sweep', 'superliga2627', 'ok', { naesteForventetFoer: NU })]);
    const sl = screen.getByRole('region', { name: 'Superligaen 2026/27' });
    expect(within(sl).queryByText('HAR IKKE KØRT til tiden')).toBeNull();
    expect(within(sl).getByText('ok')).toBeInTheDocument();
  });

  it('ukendte spil-id\'er står efter de kendte, sorteret på id, med ALLE deres kort; øvrige kort i TYPE_NAVN-orden', async () => {
    const games = await aegteSpil();
    const status = [
      dok('sweep', 'zz-gammel', 'ok'),
      dok('reminder', 'aa-gammel', 'ok'),
      dok('minut', 'aa-gammel', 'ok'),
      dok('sweep', 'aa-gammel', 'ok'),
      dok('kickoff', 'mm-gammel', 'fejl'),
      dok('nytjob', null, 'ok'),
      dok('minut', null, 'ok'),
      dok('nytjob', 'pl2627-foraar', 'ok'),
      dok('minut', 'pl2627-foraar', 'ok'),
    ];
    const grupper = driftGrupper(games, status, NU);
    // Rækkefølgen i status-listen (zz, aa, mm) er med vilje hverken sorteret
    // eller omvendt sorteret — så både «ingen sortering» og «omvendt» bliver røde.
    expect(grupper.map((g) => g.key)).toEqual([
      'platform', 'spil-pl2627-foraar', 'spil-hvm2027', 'spil-superliga2627',
      'ukendt-aa-gammel', 'ukendt-mm-gammel', 'ukendt-zz-gammel',
    ]);
    // Øvrige kort efter de forventede, i TYPE_NAVN-orden; ukendte typer sidst.
    expect(grupper[0].kort.map((k) => k.forventet.type)).toEqual(['postbud', 'minut', 'nytjob']);
    expect(grupper[1].kort.map((k) => k.forventet.type))
      .toEqual(['sweep', 'kickoff', 'livemaal', 'reminder', 'minut', 'nytjob']);
    expect(grupper[4].titel).toBe('aa-gammel (findes ikke i spillisten)');
    expect(grupper[4].kort.map((k) => k.forventet.type)).toEqual(['sweep', 'minut', 'reminder']);
    expect(grupper.every((g) => !g.afsluttet)).toBe(true);
  });

  it('ukendt spil-id: slette-rådet står under gruppen og siger, at synken kan skrive kortet igen', async () => {
    const games = await aegteSpil();
    renderMed(games, [dok('sweep', 'forsvundet2025', 'ok')]);
    const r = screen.getByRole('region', { name: 'forsvundet2025 (findes ikke i spillisten)' });
    expect(within(r).getByText(/Firestore-konsollen/).textContent).toContain(
      'Står det stadig i synken, skrives kortet igen ved næste kørsel. Ellers kan det slettes i '
      + 'Firestore-konsollen (collection driftlog).',
    );
    // QC-fund: den gamle tekst lovede «Kortet skrives ikke igen» — forkert,
    // sweepet skriver for hvert SYNCED_GAMES-id, også et ikke-oprettet spil.
    expect(within(r).getByText(/Firestore-konsollen/).textContent).not.toMatch(/skrives ikke igen/);
  });

  // TM/QC-fund: useGames starter med games = [] og sætter [] ved læsefejl.
  // Uden vagt stod HVERT spils kort som «findes ikke i spillisten» med råd om
  // at slette det — et levende kort.
  it('mens spillisten hentes: «Henter spillene…», ingen kørsler og intet slette-råd — alarmerne står', async () => {
    mockSpilTilstand.loading = true;
    mockSpilTilstand.tom = true;
    mockDrift.mockReturnValue({ ...basis, status: [dok('sweep', 'superliga2627', 'fejl', { besked: 'HTTP 500' })] });
    render(<DriftTab />);
    expect(screen.getByText('Henter spillene…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Alarmer — ingen åbne/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '📨 Send alarm-mail nu' })).toBeInTheDocument();
    expect(screen.queryAllByRole('region')).toEqual([]);
    expect(screen.queryByText(/findes ikke i spillisten/)).toBeNull();
    expect(screen.queryByText(/Firestore-konsollen/)).toBeNull();
    expect(screen.queryByText(/Spillisten er tom/)).toBeNull();
  });

  it('tom spilliste efter indlæsning: rød besked, kortene under det rå id — intet skjult, intet slette-råd', async () => {
    mockSpilTilstand.tom = true;
    mockDrift.mockReturnValue({ ...basis, status: [
      dok('sweep', 'superliga2627', 'ok', { besked: 'Alt vel.' }),
      dok('kickoff', 'hem2026-damer', 'ok', { besked: '0 tjekket' }),
    ] });
    render(<DriftTab />);
    expect(screen.getByText(/Spillisten er tom/).textContent).toBe(
      'Spillisten er tom eller kunne ikke hentes. Kørslerne står derfor under spillets id, og '
      + 'der vises ingen forventede kort. Intet er skjult — genindlæs siden.',
    );
    expect(screen.queryByText('Henter spillene…')).toBeNull();
    expect(screen.getAllByRole('region').map((r) => within(r).getByRole('heading').textContent))
      .toEqual(['Platformen', 'hem2026-damer', 'superliga2627']);
    expect(screen.getByText('Alt vel.')).toBeInTheDocument();
    expect(screen.getByText('0 tjekket')).toBeInTheDocument();
    expect(screen.queryByText(/findes ikke i spillisten/)).toBeNull();
    expect(screen.queryByText(/Firestore-konsollen/)).toBeNull();
  });

  it('et spil uden status er AKTIVT (forventede kort); et afsluttet spils problemkort står i TYPE_NAVN-orden', async () => {
    const games = await aegteSpil();
    const udenStatus = games.map((g) => (g.id === 'superliga2627' ? { ...g, status: undefined } : g));
    const grupper = driftGrupper(udenStatus, [
      dok('reminder', 'pl2627-efteraar', 'fejl'),
      dok('minut', 'pl2627-efteraar', 'advarsel'),
      dok('sweep', 'pl2627-efteraar', 'fejl'),
    ], NU);
    const sl = grupper.find((g) => g.key === 'spil-superliga2627');
    expect(sl.afsluttet).toBe(false);
    // Påmindelser kræver open/live (forventerPaamindelser) — de tre synk-kort
    // har ingen status-gate. Regnet som afsluttet var listen tom.
    expect(sl.kort.map((k) => k.forventet.type)).toEqual(['sweep', 'kickoff', 'livemaal']);
    const plE = grupper.find((g) => g.key === 'spil-pl2627-efteraar');
    expect(plE.afsluttet).toBe(true);
    // Input i omvendt orden — «ingen sortering» giver reminder, minut, sweep.
    expect(plE.kort.map((k) => k.forventet.type)).toEqual(['sweep', 'minut', 'reminder']);
  });

  it('overskriftens id dannes af spil-id\'et, ikke navnet — to spil med samme navn kolliderer ikke; uden navn står id\'et', () => {
    const SL = { type: 'football', status: 'open', sync: { provider: 'superliga' } };
    renderMed([
      { ...SL, id: 'a1', name: 'Samme navn', order: 2 },
      { ...SL, id: 'a2', name: 'Samme navn', order: 1 },
      { ...SL, id: 'uden-navn', order: 3 },
    ], []);
    const regioner = screen.getAllByRole('region').slice(1);
    const hoveder = regioner.map((r) => within(r).getByRole('heading'));
    expect(hoveder.map((h) => h.textContent).sort()).toEqual(['Samme navn', 'Samme navn', 'uden-navn']);
    expect(new Set(hoveder.map((h) => h.id)).size).toBe(3);
    regioner.forEach((r, i) => expect(r.getAttribute('aria-labelledby')).toBe(hoveder[i].id));
  });
});
