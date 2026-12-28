// ---------------------------------------------------------------------------
// «📨 Inviter deltagerne fra {forgænger} til {spil}» (Send mail, platform).
//
// Ejeren: «Jeg kan ikke se at der er en automatisk invitations mail. Lav den».
// Før skulle han vælge foråret (så skabelonen og linket pegede dér) — men så
// indsatte «Indsæt deltagerne» FORÅRETS deltagere, og skabelonen krævede en
// liga. Her bevises kredsen (forgænger minus spillets, minus forladte,
// afviste, uden mail og — som standard — fravalgte), gaten (evnen: forgaenger),
// linket uden liga, payloadens spil-id og bekræftelsens INDHOLD.
//
// Mocken af useGamePlayerUids SKELNER PÅ gameId (mønster fra
// BroadcastTabRegelbrev): de gamle mocks svarer det samme for alle spil, og
// så ville «forgænger minus spillets» altid være tom — og grøn.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

vi.mock('../../lib/platform', async (orig) => ({ ...(await orig()), PLATFORM_MODE: true }));
vi.mock('../../firebase', () => ({ db: {}, functions: {} }));

const mockSend = vi.fn();
vi.mock('./adminActions', () => ({
  callSendBroadcastEmail: (...a) => mockSend(...a),
  callUploadBroadcastImage: vi.fn(),
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'ejer', email: 'ejer@x.dk' } }) }));

const EFTERAAR = { id: 'pl2627-efteraar', name: 'Premier League 2026/27 — efterår', shortName: 'PL efterår', emoji: '⚽', status: 'open', saesonDel: 'efteraar', joinable: false };
const FORAAR = { id: 'pl2627-foraar', name: 'Premier League 2026/27 — forår', shortName: 'PL forår', emoji: '⚽', status: 'open', joinable: true, forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };
const SL = { id: 'superliga2627', name: 'Superligaen 2026/27', status: 'open', joinable: true };
let mockGames;
vi.mock('../games/useGames', () => ({ useGames: () => ({ games: mockGames, myGameIds: new Set(), loading: false }) }));
vi.mock('../games/useGameLeagues', () => ({
  useGameLeagues: (gameId) => ({
    leagues: gameId === 'pl2627-foraar' ? [{ id: 'fam', name: 'Familien', code: 'FAM123' }] : [],
    loading: false, error: null,
  }),
}));
vi.mock('../leagues/useAllLeagues', () => ({ useAllLeagues: () => ({ leagues: [], loading: false, error: '' }) }));
vi.mock('./legacyResults', () => ({ fetchLegacyResults: async () => ({ ok: false }), applyLegacyResult: (b) => b }));

// EFTERÅRET: a…h + m (m findes ikke som bruger). x har forladt efteråret og
// står derfor IKKE i uids (hookens filter). FORÅRET: b er med, c har forladt.
let mockPlayers;
const SPILLERE = () => ({
  'pl2627-efteraar': { uids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'm'], forladteUids: ['x'], loading: false, error: '' },
  'pl2627-foraar': { uids: ['b'], forladteUids: ['c'], loading: false, error: '' },
});
vi.mock('../games/useGamePlayerUids', () => ({
  useGamePlayerUids: (gameId) => mockPlayers[gameId] ?? { uids: [], forladteUids: [], loading: false, error: '' },
}));

const BRUGERE = [
  { id: 'a', displayName: 'Anna', status: 'approved', email: 'a@x.dk' },              // inviteres
  { id: 'b', displayName: 'Bo', status: 'approved', email: 'b@x.dk' },                // allerede med
  { id: 'c', displayName: 'Carl', status: 'approved', email: 'c@x.dk' },              // har forladt foråret
  { id: 'd', displayName: 'Dorte', status: 'approved', email: 'd@x.dk', emailOptOut: true }, // fravalgt
  { id: 'e', displayName: 'Eva', status: 'rejected', email: 'e@x.dk' },               // afvist
  { id: 'f', displayName: 'Finn', status: 'approved' },                               // uden mail
  { id: 'g', displayName: 'Gert', status: 'pending', email: 'g@x.dk' },               // ikke godkendt
  { id: 'h', displayName: 'Hans', status: 'approved', email: 'h@x.dk' },              // inviteres
  { id: 'x', displayName: 'Xenia', status: 'approved', email: 'x@x.dk' },             // forladt efteråret
  { id: 'z', displayName: 'Zack', status: 'approved', email: 'z@x.dk' },              // aldrig med i efteråret
];
let mockUsers;
vi.mock('./useUsers', () => ({ useUsers: () => mockUsers }));

const { default: BroadcastTab } = await import('./BroadcastTab');

const LINK = 'https://tip.vejleaa.dk/spil/pl2627-foraar';
const kort = () => screen.queryByTestId('forgaenger-invitation-pl2627-foraar');
const forbered = () => fireEvent.click(screen.getByTestId('forgaenger-forbered'));

beforeEach(() => {
  vi.restoreAllMocks();
  mockGames = [EFTERAAR, FORAAR, SL];
  mockPlayers = SPILLERE();
  mockUsers = { users: BRUGERE, loading: false, error: '', contactsLoading: false, contactsError: '' };
  mockSend.mockReset();
  mockSend.mockResolvedValue({ ok: true, data: { success: true, sent: 2, failed: [], total: 2 } });
});

describe('gaten er EVNEN (forgaenger), ikke et spil-id eller saesonDel', () => {
  it('kortet står for foråret — og ikke for efteråret eller Superligaen', () => {
    render(<BroadcastTab />);
    expect(kort()).toBeInTheDocument();
    expect(kort().textContent).toContain('📨 Inviter deltagerne fra Premier League 2026/27 — efterår til Premier League 2026/27 — forår');
    expect(screen.queryByTestId('forgaenger-invitation-pl2627-efteraar')).toBeNull();
    expect(screen.queryByTestId('forgaenger-invitation-superliga2627')).toBeNull();
  });

  it('et spil med forgaenger men UDEN saesonDel får kortet (evnen, ikke sæsonen)', () => {
    const { saesonDel, ...udenSaeson } = FORAAR;
    expect(saesonDel).toBe('foraar');
    mockGames = [EFTERAAR, udenSaeson];
    render(<BroadcastTab />);
    expect(kort()).toBeInTheDocument();
  });

  it('intet kort uden forgænger, for et afsluttet spil eller når forgængeren ikke findes', () => {
    mockGames = [EFTERAAR, { ...FORAAR, forgaenger: '' }];
    const { unmount } = render(<BroadcastTab />);
    expect(kort()).toBeNull();
    unmount();
    mockGames = [EFTERAAR, { ...FORAAR, status: 'finished' }];
    const r2 = render(<BroadcastTab />);
    expect(kort()).toBeNull();
    r2.unmount();
    mockGames = [FORAAR];
    render(<BroadcastTab />);
    expect(kort()).toBeNull();
  });

  it('et SKJULT spil (joinable:false): kortet står, men knappen er låst — med begrundelsen', () => {
    mockGames = [EFTERAAR, { ...FORAAR, joinable: false }];
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-skjult').textContent)
      .toBe('Premier League 2026/27 — forår er skjult — tryk «Vis spillet» under 🗓️ Spil-tidsplan først. Ellers finder en modtager, der logger ind, ikke spillet under «Åbne spil».');
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });

  it('UDEN joinable på spil-dokumentet er knappen også låst (kun joinable:true åbner)', () => {
    const { joinable, ...udenJoinable } = FORAAR;
    expect(joinable).toBe(true);
    mockGames = [EFTERAAR, udenJoinable];
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-skjult')).toBeInTheDocument();
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });

  it('et synligt spil viser IKKE skjult-advarslen', () => {
    render(<BroadcastTab />);
    expect(screen.queryByTestId('forgaenger-skjult')).toBeNull();
    expect(screen.getByTestId('forgaenger-forbered')).not.toBeDisabled();
  });
});

describe('modtagerkredsen: forgængerens deltagere minus spillets — med navne', () => {
  it('ét klik udfylder PRÆCIS kredsen — og intet er sendt', () => {
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered').textContent)
      .toBe('📝 Gør invitationen klar: deltagerne fra Premier League 2026/27 — efterår → Premier League 2026/27 — forår (2)');
    forbered();
    expect(screen.getByTestId('broadcast-recipients').value).toBe('a@x.dk\nh@x.dk');
    for (const ikke of ['b@x.dk', 'c@x.dk', 'd@x.dk', 'e@x.dk', 'g@x.dk', 'x@x.dk', 'z@x.dk', 'ejer@x.dk']) {
      expect(screen.getByTestId('broadcast-recipients').value).not.toContain(ikke);
    }
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Udfyldt: 2 modtagere. Intet er sendt endnu.');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('udeladelserne står med TAL og NAVNE', () => {
    render(<BroadcastTab />);
    const k = screen.getByTestId('forgaenger-kreds');
    expect(k.textContent).toMatch(/^2 inviteres · /);
    const navne = (key) => screen.getByTestId(`forgaenger-udeladt-${key}`).textContent;
    expect(navne('alleredeMed')).toBe('1 er allerede med i Premier League 2026/27 — forår: Bo');
    expect(navne('forladtSpillet')).toBe('1 har forladt Premier League 2026/27 — forår: Carl');
    expect(navne('fravalgtMail')).toBe('1 har frabedt sig påmindelser: Dorte');
    expect(navne('ikkeGodkendt')).toBe('2 er ikke godkendt: Eva, Gert');
    expect(navne('udenMail')).toBe('1 har ingen gyldig e-mail: Finn');
    expect(navne('ukendt')).toBe('1 findes ikke som bruger: m');
    // Navnene foldes ud med et klik på tællingen.
    const detaljer = screen.getByTestId('forgaenger-udeladt-ikkeGodkendt');
    expect(detaljer.open).toBe(false);
    fireEvent.click(within(detaljer).getByText('2 er ikke godkendt'));
    expect(detaljer.open).toBe(true);
    // Den, der har forladt EFTERÅRET, og den, der aldrig var med, står ingen steder.
    expect(k.textContent).not.toContain('Xenia');
    expect(k.textContent).not.toContain('Zack');
  });

  it('«Tag dem med alligevel» tager dem med emailOptOut med — også i et allerede udfyldt felt', () => {
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-tag-fravalgte'));
    expect(screen.getByTestId('broadcast-recipients').value).toBe('a@x.dk\nd@x.dk\nh@x.dk');
    expect(screen.queryByTestId('forgaenger-tag-fravalgte')).toBeNull();
  });

  it('«Tag dem med alligevel» FØR klikket udfylder intet — kun tællingen følger med', () => {
    render(<BroadcastTab />);
    fireEvent.click(screen.getByTestId('forgaenger-tag-fravalgte'));
    expect(screen.getByTestId('broadcast-recipients').value).toBe('');
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
    expect(screen.getByTestId('forgaenger-forbered').textContent).toMatch(/\(3\)$/);
  });

  it('en kontakt med FLERE adresser i ét felt inviteres ikke — og bliver ikke til flere modtagere (Security)', () => {
    mockUsers = {
      ...mockUsers,
      users: BRUGERE.map((u) => (u.id === 'a' ? { ...u, email: 'a@x.dk offer1@y.dk, offer2@z.dk;offer3@w.dk' } : u)),
    };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-udeladt-udenMail').textContent).toBe('2 har ingen gyldig e-mail: Anna, Finn');
    forbered();
    const felt = screen.getByTestId('broadcast-recipients').value;
    expect(felt).toBe('h@x.dk');
    for (const offer of ['offer1@y.dk', 'offer2@z.dk', 'offer3@w.dk']) expect(felt).not.toContain(offer);
    // «➕ Indsæt ALLE godkendte» deler prædikatet.
    fireEvent.click(screen.getByTestId('broadcast-add-approved'));
    expect(screen.getByTestId('broadcast-recipients').value).not.toContain('offer');
  });

  it('udfylder skabelonen for SPILLET med et link uden liga', () => {
    render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('broadcast-game').value).toBe('pl2627-foraar');
    expect(screen.getByTestId('broadcast-template').checked).toBe(true);
    expect(screen.getByTestId('broadcast-join-link').textContent).toBe(`Linket der flettes ind: ${LINK}`);
    expect(screen.getByTestId('broadcast-league').options[0].textContent).toBe('Ingen liga — linket åbner Premier League 2026/27 — forår');
    // Modstykket til «blokerer … uden liga» (BroadcastTab.test.jsx): i
    // spil-tilstand kræves INGEN liga.
    expect(screen.queryByTestId('broadcast-needs-league')).toBeNull();
    expect(screen.getByTestId('broadcast-subject').value).toBe('⚽ PL forår er åbent — meld dig til igen');
    expect(screen.getByTestId('broadcast-body').value)
      .toBe('PL efterår er snart spillet færdigt. PL forår er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.');
  });

  it('emne og intro, admin selv har skrevet, overskrives ikke', () => {
    render(<BroadcastTab />);
    fireEvent.change(screen.getByTestId('broadcast-subject'), { target: { value: 'Mit emne' } });
    fireEvent.change(screen.getByTestId('broadcast-body'), { target: { value: 'Min hilsen' } });
    forbered();
    expect(screen.getByTestId('broadcast-subject').value).toBe('Mit emne');
    expect(screen.getByTestId('broadcast-body').value).toBe('Min hilsen');
  });
});

describe('afsendelse: samme handleSend, bekræftelsen siger hvad der sendes', () => {
  it('«Send invitationen» sender spil-id, spil-link og PRÆCIS kredsen — uden liganavn', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('forgaenger-send').textContent).toBe('📨 Send invitationen til 2');
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toBe(
      'Send invitationen til Premier League 2026/27 — forår til 2 modtagere?\n\n'
      + `Knappen i mailen åbner ${LINK}.\n`
      + '1 er allerede med i Premier League 2026/27 — forår og får ingen mail.\n'
      + 'En mail kan ikke kaldes tilbage.',
    );
    expect(mockSend.mock.calls[0][0]).toEqual({
      subject: '⚽ PL forår er åbent — meld dig til igen',
      body: 'PL efterår er snart spillet færdigt. PL forår er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.',
      recipients: ['a@x.dk', 'h@x.dk'],
      template: 'invitation',
      gameId: 'pl2627-foraar',
      joinLink: LINK,
    });
    expect(await screen.findByTestId('forgaenger-msg')).toHaveTextContent('✓ Sendt til 2/2.');
    // Kortet siger udfaldet — ikke «Intet er sendt endnu» — og send-knappen er væk (QC).
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Invitationen er sendt til 2/2.');
    expect(screen.getByTestId('forgaenger-status').textContent).not.toContain('Intet er sendt');
    expect(screen.queryByTestId('forgaenger-send')).toBeNull();
    expect(screen.queryByTestId('forgaenger-proeve')).toBeNull();
  });

  it('nej i bekræftelsen sender intet', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('svaret viser de FEJLEDE adresser — og aldrig «undefined» fra en gammel server uden total', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockSend.mockResolvedValue({ ok: true, data: { success: true, sent: 1, failed: ['h@x.dk'] } });
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    const msg = await screen.findByTestId('forgaenger-msg');
    // ⚠, ikke ✓: ikke alle gik igennem.
    expect(msg.textContent).toBe('⚠ Sendt til 1/2 · 1 fejlede: h@x.dk.');
    expect(msg.textContent).not.toContain('undefined');
    expect(screen.getByTestId('forgaenger-status').textContent)
      .toBe('Invitationen er sendt til 1/2. 1 fejlede — adresserne står nedenfor og i ✉️ Mail-log.');
  });

  it('0 sendt (SMTP afviste alle) er en FEJL — aldrig «✓ Sendt til 0/2»', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockSend.mockResolvedValue({ ok: true, data: { success: true, sent: 0, failed: ['a@x.dk', 'h@x.dk'], total: 2 } });
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    const msg = await screen.findByTestId('forgaenger-msg');
    expect(msg.textContent).toBe('Fejl: Sendt til 0/2 · 2 fejlede: a@x.dk, h@x.dk.');
    expect(msg.textContent).not.toContain('✓');
    expect(screen.getByTestId('forgaenger-status').textContent)
      .toBe('Afsendelsen gik ikke igennem — men nogle kan have fået mailen alligevel. Se ✉️ Mail-log, før du sender igen.');
    expect(screen.queryByTestId('forgaenger-send')).toBeNull();
  });

  it('fejler selve kaldet (fx timeout), siger kortet, at nogle KAN have fået mailen — og send-knappen er væk', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockSend.mockResolvedValue({ ok: false, error: 'deadline-exceeded' });
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    expect((await screen.findByTestId('forgaenger-msg')).textContent).toBe('Fejl: deadline-exceeded');
    expect(screen.getByTestId('forgaenger-status').textContent)
      .toBe('Afsendelsen gik ikke igennem — men nogle kan have fået mailen alligevel. Se ✉️ Mail-log, før du sender igen.');
    expect(screen.queryByTestId('forgaenger-send')).toBeNull();
    expect(screen.queryByTestId('forgaenger-proeve')).toBeNull();
  });

  it('et nyt «Gør klar» efter afsendelsen spørger først — nej rører intet', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    await screen.findByTestId('forgaenger-msg');
    confirm.mockReset().mockReturnValue(false);
    forbered();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toBe(
      'Invitationen til Premier League 2026/27 — forår er allerede sendt herfra. '
      + 'De, der ikke har meldt sig til endnu, får den igen. Se ✉️ Mail-log først. Gør den klar igen?',
    );
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Invitationen er sendt til 2/2.');
    // Ja nulstiller udfaldet: et nyt, bevidst forsøg.
    confirm.mockReset().mockReturnValue(true);
    forbered();
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Udfyldt: 2 modtagere. Intet er sendt endnu.');
    expect(screen.getByTestId('forgaenger-send')).toBeInTheDocument();
  });

  it('udfaldet overlever et spilskift: tilbage og «Gør klar» spørger stadig (TM på 3af89dc)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    await screen.findByTestId('forgaenger-msg');
    fireEvent.change(screen.getByTestId('broadcast-game'), { target: { value: 'superliga2627' } });
    // Kortet står stadig med udfaldet — også mens et andet spil er valgt —
    // men formularens besked om spilskiftet hører ikke til i kortet.
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Invitationen er sendt til 2/2.');
    expect(screen.queryByTestId('forgaenger-msg')).toBeNull();
    confirm.mockReset().mockReturnValue(false);
    forbered();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain('er allerede sendt herfra');
    // Nej rørte intet: spillet er stadig Superligaen.
    expect(screen.getByTestId('broadcast-game').value).toBe('superliga2627');
  });

  it('et regelbrev sendt til kredsen er IKKE en afsendt invitation (QC på 3af89dc)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('broadcast-template'));
    fireEvent.click(screen.getByTestId('broadcast-send'));
    await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
    expect(mockSend.mock.calls[0][0].template).toBeUndefined();
    await screen.findByText('✓ Sendt til 2/2.');
    fireEvent.click(screen.getByTestId('broadcast-template'));
    expect(screen.getByTestId('forgaenger-status').textContent).not.toContain('Invitationen er sendt');
    expect(screen.getByTestId('forgaenger-send')).toBeInTheDocument();
    confirm.mockClear();
    forbered();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('formularens egen send-knap efter kortets afsendelse siger, at invitationen allerede er sendt (QC på 3af89dc)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-send'));
    await screen.findByTestId('forgaenger-msg');
    confirm.mockReset().mockReturnValue(false);
    fireEvent.click(screen.getByTestId('broadcast-send'));
    expect(confirm.mock.calls[0][0]).toMatch(
      /^Invitationen til Premier League 2026\/27 — forår er allerede sendt herfra — se ✉️ Mail-log\.\n\nSend invitationen til/,
    );
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('uden afsendelse spørger «Gør klar» IKKE (kun efter et udfald)', () => {
    const confirm = vi.spyOn(window, 'confirm');
    render(<BroadcastTab />);
    forbered();
    forbered();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('«Send en prøve til mig» sender SAMME mail til kun min adresse — uden bekræftelse', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    mockSend.mockResolvedValue({ ok: true, data: { success: true, sent: 1, failed: [], total: 1 } });
    render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('forgaenger-proeve').textContent).toBe('✉️ Send en prøve til mig (ejer@x.dk)');
    fireEvent.click(screen.getByTestId('forgaenger-proeve'));
    await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
    expect(confirm).not.toHaveBeenCalled();
    expect(mockSend.mock.calls[0][0]).toEqual({
      subject: '[Prøve] ⚽ PL forår er åbent — meld dig til igen',
      body: 'PL efterår er snart spillet færdigt. PL forår er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.',
      recipients: ['ejer@x.dk'],
      template: 'invitation',
      gameId: 'pl2627-foraar',
      joinLink: LINK,
    });
    expect((await screen.findByTestId('forgaenger-msg')).textContent)
      .toBe('✓ Prøven er sendt til ejer@x.dk. Læs den, før du sender til 2.');
    // En prøve er ikke afsendelsen: kortet står stadig på «Intet er sendt».
    expect(screen.getByTestId('forgaenger-status').textContent).toBe('Udfyldt: 2 modtagere. Intet er sendt endnu.');
    expect(screen.getByTestId('forgaenger-send')).toBeInTheDocument();
  });

  it('afviser SMTP prøven (success, sent:0), står der Fejl — ikke ✓ (QC)', async () => {
    mockSend.mockResolvedValue({ ok: true, data: { success: true, sent: 0, failed: ['ejer@x.dk'], total: 1 } });
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-proeve'));
    const msg = await screen.findByTestId('forgaenger-msg');
    expect(msg.textContent).toBe('Fejl: Prøven kunne ikke sendes til ejer@x.dk. Se ✉️ Mail-log og serverens log.');
    expect(msg.textContent).not.toContain('✓');
  });

  it('fejler prøvens kald, står fejlen', async () => {
    mockSend.mockResolvedValue({ ok: false, error: 'internal' });
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('forgaenger-proeve'));
    expect((await screen.findByTestId('forgaenger-msg')).textContent).toBe('Fejl: internal');
  });

  it('er admin selv med i spillet, siger kortet, at hans prøve åbner spillet — ellers ikke', () => {
    const { unmount } = render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('forgaenger-afslut').textContent).not.toContain('Du er selv med');
    unmount();
    mockPlayers['pl2627-foraar'] = { uids: ['b', 'ejer'], forladteUids: ['c'], loading: false, error: '' };
    render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('forgaenger-afslut').textContent)
      .toContain('Du er selv med i Premier League 2026/27 — forår, så knappen i din prøve åbner spillet — modtagerne ser «Deltag».');
  });

  it('slås skabelonen FRA efter klikket, forsvinder kortets send-trin (ellers en ren tekstmail uden link)', () => {
    render(<BroadcastTab />);
    forbered();
    expect(screen.getByTestId('forgaenger-afslut')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('broadcast-template'));
    expect(screen.getByTestId('broadcast-template').checked).toBe(false);
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
    expect(screen.queryByTestId('forgaenger-send')).toBeNull();
  });

  it('«Indsæt regelbrevet» efter klikket fjerner også kortets send-trin', () => {
    render(<BroadcastTab />);
    forbered();
    fireEvent.click(screen.getByTestId('broadcast-regelbrev'));
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
  });

  it('etiketten over ligavælgeren siger i spil-tilstand, at knappen åbner spillet — ikke en liga-tilmelding', () => {
    render(<BroadcastTab />);
    const etiket = () => screen.getByTestId('broadcast-league').parentElement.firstChild.textContent;
    expect(etiket()).toBe('Invitér til liga ([LINK] i teksten bliver til ligaens tilmeldingslink)');
    forbered();
    expect(etiket()).toBe('Invitér til liga — ingen valgt: den gule knap i mailen åbner spillet (vælg en liga for et liga-link)');
    expect(etiket()).not.toContain('bliver ligaens tilmeldingslink');
  });

  it('vælger admin alligevel en liga, går linket tilbage til liga-tilmeldingen (med liganavn)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    forbered();
    fireEvent.change(screen.getByTestId('broadcast-league'), { target: { value: 'fam' } });
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
    fireEvent.click(screen.getByTestId('broadcast-send'));
    await waitFor(() => expect(mockSend).toHaveBeenCalled());
    expect(mockSend.mock.calls[0][0].joinLink).toBe('https://tip.vejleaa.dk/tilmeld?spil=pl2627-foraar&kode=FAM123');
    expect(mockSend.mock.calls[0][0].leagueName).toBe('Familien');
  });
});

describe('aldrig et gæt: kredsen venter på alle kilder', () => {
  it('mens SPILLETS deltagere hentes, er knappen låst (ellers ville alle — også de med — blive inviteret)', () => {
    mockPlayers['pl2627-foraar'] = { uids: [], forladteUids: [], loading: true, error: '' };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
    expect(screen.getByTestId('forgaenger-henter')).toBeInTheDocument();
    expect(screen.queryByTestId('forgaenger-kreds')).toBeNull();
  });

  it('mens FORGÆNGERENS deltagere hentes, er knappen låst — også med data i hånden', () => {
    // Med data: ellers ville n=0 låse knappen uanset loading (TM).
    mockPlayers['pl2627-efteraar'] = { ...mockPlayers['pl2627-efteraar'], loading: true };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
    expect(screen.getByTestId('forgaenger-henter')).toBeInTheDocument();
  });

  it('mens BRUGERNE hentes, er knappen låst', () => {
    mockUsers = { ...mockUsers, loading: true };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
    expect(screen.getByTestId('forgaenger-henter')).toBeInTheDocument();
  });

  it('kan BRUGERNE ikke læses, står fejlen, og knappen er låst', () => {
    mockUsers = { ...mockUsers, error: 'Kunne ikke hente brugerne.' };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-fejl').textContent)
      .toBe('Kunne ikke hente brugerne. Modtagerne kan ikke regnes ud, før det er løst.');
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });

  it('en fejl på SPILLETS deltagere låser knappen (ellers inviteres alle, også dem der er med)', () => {
    mockPlayers['pl2627-foraar'] = { uids: [], forladteUids: [], loading: false, error: 'Kunne ikke hente.' };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
    expect(screen.getByTestId('forgaenger-fejl').textContent)
      .toBe('Kunne ikke hente. Modtagerne kan ikke regnes ud, før det er løst.');
    expect(screen.queryByTestId('forgaenger-kreds')).toBeNull();
  });

  it('mens e-mailene (userContacts) hentes, er knappen låst', () => {
    mockUsers = { ...mockUsers, contactsLoading: true };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });

  it('kan e-mailene IKKE læses, står fejlen — ingen tavs «uden mail» for hele kredsen', () => {
    mockUsers = { ...mockUsers, contactsError: 'Kunne ikke hente brugernes e-mails.' };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-fejl').textContent)
      .toBe('Kunne ikke hente brugernes e-mails. Modtagerne kan ikke regnes ud, før det er løst.');
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });

  it('en fejl fra deltager-hooken står i kortet', () => {
    mockPlayers['pl2627-efteraar'] = { uids: [], forladteUids: [], loading: false, error: 'Kunne ikke hente spillets deltagere. Kræver global admin.' };
    render(<BroadcastTab />);
    expect(screen.getByTestId('forgaenger-fejl').textContent).toContain('Kunne ikke hente spillets deltagere.');
    expect(screen.getByTestId('forgaenger-forbered')).toBeDisabled();
  });
});

describe('modtagerfeltet: erstattes, men aldrig tavst over admins egen liste', () => {
  it('står der en egen liste, spørges der først — nej bevarer den', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<BroadcastTab />);
    fireEvent.change(screen.getByTestId('broadcast-recipients'), { target: { value: 'mor@x.dk' } });
    forbered();
    expect(confirm.mock.calls[0][0]).toBe(
      'Modtagerfeltet har allerede 1 adresse. Erstat dem med de 2 fra Premier League 2026/27 — efterår, der ikke er med i Premier League 2026/27 — forår?',
    );
    expect(screen.getByTestId('broadcast-recipients').value).toBe('mor@x.dk');
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
  });

  it('ja ERSTATTER (fletter ikke) — og kortets egen liste erstattes uden at spørge', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BroadcastTab />);
    fireEvent.change(screen.getByTestId('broadcast-recipients'), { target: { value: 'mor@x.dk' } });
    forbered();
    expect(screen.getByTestId('broadcast-recipients').value).toBe('a@x.dk\nh@x.dk');
    expect(confirm).toHaveBeenCalledTimes(1);
    forbered();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('en forudvalgt liga ryddes af klikket — linket bliver spil-linket', () => {
    render(<BroadcastTab />);
    fireEvent.change(screen.getByTestId('broadcast-game'), { target: { value: 'pl2627-foraar' } });
    fireEvent.change(screen.getByTestId('broadcast-league'), { target: { value: 'fam' } });
    expect(screen.getByTestId('broadcast-join-link').textContent)
      .toBe('Linket der flettes ind: https://tip.vejleaa.dk/tilmeld?spil=pl2627-foraar&kode=FAM123');
    forbered();
    expect(screen.getByTestId('broadcast-league').value).toBe('');
    expect(screen.getByTestId('broadcast-join-link').textContent).toBe(`Linket der flettes ind: ${LINK}`);
    expect(screen.getByTestId('forgaenger-afslut')).toBeInTheDocument();
  });

  it('en håndrettet liste bevares ved spilskift', () => {
    render(<BroadcastTab />);
    forbered();
    fireEvent.change(screen.getByTestId('broadcast-recipients'), { target: { value: 'a@x.dk\nmor@x.dk' } });
    fireEvent.change(screen.getByTestId('broadcast-game'), { target: { value: 'superliga2627' } });
    expect(screen.getByTestId('broadcast-recipients').value).toBe('a@x.dk\nmor@x.dk');
    expect(screen.queryByText(/er fjernet, fordi spillet blev skiftet/)).toBeNull();
  });

  it('skiftes spillet bagefter, fjernes forgængerkredsen fra feltet', () => {
    render(<BroadcastTab />);
    forbered();
    fireEvent.change(screen.getByTestId('broadcast-game'), { target: { value: 'superliga2627' } });
    expect(screen.getByTestId('broadcast-recipients').value).toBe('');
    expect(screen.getByText('Modtagerne fra invitationen til Premier League 2026/27 — forår er fjernet, fordi spillet blev skiftet.')).toBeInTheDocument();
    expect(screen.queryByTestId('forgaenger-afslut')).toBeNull();
    // Tilbage i liga-tilstand: skabelonen kræver igen en liga.
    expect(screen.getByTestId('broadcast-needs-league')).toBeInTheDocument();
  });
});

describe('«Indsæt deltagerne» deler prædikatet', () => {
  it('knappen for spillets deltagere tager kun godkendte med mail (samme godkendtMedMail)', () => {
    mockPlayers['pl2627-foraar'] = { uids: ['b', 'e', 'f'], forladteUids: [], loading: false, error: '' };
    render(<BroadcastTab />);
    fireEvent.change(screen.getByTestId('broadcast-game'), { target: { value: 'pl2627-foraar' } });
    const knap = screen.getByTestId('broadcast-add-game-players');
    expect(within(knap).getByText(/\(1\)$/)).toBeInTheDocument();
    fireEvent.click(knap);
    expect(screen.getByTestId('broadcast-recipients').value).toBe('b@x.dk');
  });
});
