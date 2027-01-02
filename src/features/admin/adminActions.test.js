// Tests for adminActions — verificerer Firestore-kald med korrekte argumenter.
// Ingen netværk — Firebase mockes fuldstændigt.
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Mock Firebase ────────────────────────────────────────────────────────────
vi.mock('../../firebase', () => ({
  db: { _db: true },
  functions: { _functions: true },
}));

const mockUpdateDoc = vi.fn();
const mockDeleteDoc = vi.fn();
const mockAddDoc = vi.fn();
const mockDoc = vi.fn();
const mockCollection = vi.fn();
const mockServerTimestamp = vi.fn(() => ({ _serverTimestamp: true }));
const mockArrayUnion = vi.fn((v) => ({ _union: v }));
const mockArrayRemove = vi.fn((v) => ({ _remove: v }));

vi.mock('firebase/firestore', () => ({
  doc: (...args) => mockDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  deleteDoc: (...args) => mockDeleteDoc(...args),
  addDoc: (...args) => mockAddDoc(...args),
  collection: (...args) => mockCollection(...args),
  serverTimestamp: () => mockServerTimestamp(),
  arrayUnion: (...args) => mockArrayUnion(...args),
  arrayRemove: (...args) => mockArrayRemove(...args),
  Timestamp: {
    fromDate: vi.fn((d) => ({ _date: d, toDate: () => d })),
  },
}));

const mockHttpsCallable = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: (...args) => mockHttpsCallable(...args),
}));

import {
  setUserStatus,
  setGlobalAdminRole,
  sendAdminPasswordReset,
  callGenerateLeagueRecapNow,
  callRepriceGameOdds,
  callAfregnPuljeNu,
  callSyncGameResults,
  callSaetFacitManuelt,
  callOpretFaseKampe,
  callRetFaseKampKickoff,
  callHentFaseKampe,
  callNulstilSpilNavn,
  callFrigivFacitTilSynk,
  callSyncGameKampdetaljer,
  callSyncGameKickoffs,
  callGenerateStageTip,
  saveStageTip,
  callSendTipRemindersNow,
  callSendTestReminderToMe,
  callDeleteUser,
  callSendBroadcastEmail,
  createBonusQuestion,
  updateBonusQuestion,
  deleteBonusQuestion,
  saveBonusFacit,
  approveBonusAnswer,
  removeBonusAnswer,
  formatTimestamp,
  datetimeToTimestamp,
  callKopierLigaer,
  callMeldAlleInd,
} from './adminActions';

describe('adminActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockReturnValue({ id: 'mock-doc-ref' });
    mockCollection.mockReturnValue({ id: 'mock-collection-ref' });
    mockUpdateDoc.mockResolvedValue(undefined);
    mockDeleteDoc.mockResolvedValue(undefined);
    mockAddDoc.mockResolvedValue({ id: 'new-doc-id' });
  });

  // ─── setUserStatus ────────────────────────────────────────────────────────

  describe('setUserStatus', () => {
    it('kalder updateDoc med approved status', async () => {
      await setUserStatus('uid-123', 'approved');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { status: 'approved' }
      );
    });

    it('kalder updateDoc med rejected status', async () => {
      await setUserStatus('uid-123', 'rejected');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { status: 'rejected' }
      );
    });

    it('kalder doc med korrekt collection og uid', async () => {
      const { db } = await import('../../firebase');
      await setUserStatus('uid-abc', 'approved');
      expect(mockDoc).toHaveBeenCalledWith(db, 'users', 'uid-abc');
    });
  });

  // ─── setGlobalAdminRole ───────────────────────────────────────────────────

  describe('setGlobalAdminRole', () => {
    it('skifter player til globalAdmin', async () => {
      await setGlobalAdminRole('uid-1', 'player');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { role: 'globalAdmin' }
      );
    });

    it('skifter globalAdmin til player', async () => {
      await setGlobalAdminRole('uid-1', 'globalAdmin');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { role: 'player' }
      );
    });

    it('kaster fejl ved forsøg på at ændre owner-rollen', async () => {
      await expect(setGlobalAdminRole('uid-1', 'owner')).rejects.toThrow(
        /owner-rollen/i
      );
    });

    it('kalder IKKE updateDoc ved owner-fejl', async () => {
      try {
        await setGlobalAdminRole('uid-1', 'owner');
      } catch { /* forventet fejl */ }
      expect(mockUpdateDoc).not.toHaveBeenCalled();
    });
  });

  describe('sendAdminPasswordReset', () => {
    it('kalder adminSendPasswordReset med uid og returnerer data', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { email: 'a@b.dk', sent: true, link: 'https://x/reset' } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await sendAdminPasswordReset('uid-9');
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'adminSendPasswordReset');
      expect(mockFn).toHaveBeenCalledWith({ uid: 'uid-9' });
      expect(res).toEqual({ email: 'a@b.dk', sent: true, link: 'https://x/reset' });
    });
  });

  describe('callGenerateLeagueRecapNow', () => {
    it('kalder generateLeagueRecapNow med leagueId og dryRun', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { leagues: 1, results: [{ text: 'God morgen!' }] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callGenerateLeagueRecapNow({ leagueId: 'lg1', dryRun: true });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'generateLeagueRecapNow');
      expect(mockFn).toHaveBeenCalledWith({ leagueId: 'lg1', dryRun: true });
      expect(res).toEqual({ ok: true, data: { leagues: 1, results: [{ text: 'God morgen!' }] } });
    });
  });

  // Den eneste callable, der skriver UIGENKALDELIGT i produktionsdata, var den
  // eneste uden test. GameScheduleTab-testen mocker hele modulet væk, så den
  // dækker det ikke: default'en `dryRun = true` kunne vendes til false, og
  // hele kroppen kunne udskiftes, uden at én test sagde fra.
  describe('callRepriceGameOdds', () => {
    it('kalder repriceGameOdds og sender dryRun med', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { updated: 3, dryRun: false, aendringer: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callRepriceGameOdds({ gameId: 'sl2627', dryRun: false });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'repriceGameOdds', expect.anything());
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'sl2627', dryRun: false });
      expect(res).toEqual({ ok: true, data: { updated: 3, dryRun: false, aendringer: [] } });
    });

    // Default'en er hele sikkerheden: et kald uden flag må ALDRIG skrive.
    it('tørkører som standard, når dryRun udelades', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { updated: 0, dryRun: true, aendringer: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callRepriceGameOdds({ gameId: 'sl2627' });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'sl2627', dryRun: true });
    });

    it('giver fejlen videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Du har ikke adgang.')));
      const res = await callRepriceGameOdds({ gameId: 'sl2627', dryRun: false });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/ikke adgang/);
    });
  });

  // Samme blinde vinkel for pulje-knappen: GameScheduleTab mocker modulet, så
  // navnet og standarden (tør-kørsel) bevises her.
  describe('callAfregnPuljeNu', () => {
    it('kalder afregnPuljeNu med spil og dryRun', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { settled: 2, dryRun: false } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callAfregnPuljeNu({ gameId: 'hvm2027', dryRun: false });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'afregnPuljeNu', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hvm2027', dryRun: false });
      expect(res).toEqual({ ok: true, data: { settled: 2, dryRun: false } });
    });

    it('tørkører som standard — og et sandhedsløst flag skriver ikke', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { settled: 0, dryRun: true } });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callAfregnPuljeNu({ gameId: 'hvm2027' });
      expect(mockFn).toHaveBeenLastCalledWith({ gameId: 'hvm2027', dryRun: true });
      // Kun et EKSPLICIT false skriver — null (fx et felt, der ikke blev sat)
      // tørkører.
      await callAfregnPuljeNu({ gameId: 'hvm2027', dryRun: null });
      expect(mockFn).toHaveBeenLastCalledWith({ gameId: 'hvm2027', dryRun: true });
    });

    it('giver fejlen videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Du har ikke adgang.')));
      const res = await callAfregnPuljeNu({ gameId: 'hvm2027', dryRun: false });
      expect(res).toEqual({ ok: false, error: 'Du har ikke adgang.' });
    });
  });

  // GameScheduleTab-testen mocker hele modulet væk, så callable-NAVNET er
  // ellers ubevogtet: 'syncSuperligaResultsNow' kunne staves om, og hele
  // suiten stod grøn, mens knappen ramte functions/not-found (TM-fund — samme
  // blinde vinkel som callRepriceGameOdds havde).
  describe('callSyncGameResults', () => {
    it('kalder syncSuperligaResultsNow med spillets id', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { gameId: 'superliga2627', checked: 12, updated: 0, rettede: [], standings: { rows: 12, changed: false } } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callSyncGameResults('superliga2627');
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'syncSuperligaResultsNow', { timeout: 300000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'superliga2627' });
      expect(res.ok).toBe(true);
      expect(res.data.checked).toBe(12);
    });

    it('giver fejlen videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Kun admin kan synke resultater.')));
      const res = await callSyncGameResults('superliga2627');
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Kun admin/);
    });
  });

  // Facit i hånden: navnet skal ramme serverens export (index.js), timeouten
  // skal matche dens timeoutSeconds: 120, og standarden er TØR-KØRSEL — et
  // kald uden dryRun må aldrig skrive i produktionsdata.
  describe('callSaetFacitManuelt og callFrigivFacitTilSynk', () => {
    it('kalder saetFacitManuelt med 120 s timeout og tørkører som standard', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { dryRun: true } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callSaetFacitManuelt({ gameId: 'g1', matchId: 'k1', homeGoals: 2, awayGoals: 1 });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'saetFacitManuelt', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'g1', matchId: 'k1', homeGoals: 2, awayGoals: 1, slut: null, aftryk: null, dryRun: true });
      expect(res).toEqual({ ok: true, data: { dryRun: true } });
    });

    it('sender slut, aftryk og dryRun:false videre, når de gives', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);
      const slut = { home: 35, away: 34, afgjort: 'forlaenget' };
      await callSaetFacitManuelt({ gameId: 'g1', matchId: 'k1', homeGoals: 30, awayGoals: 30, slut, aftryk: 'abc123', dryRun: false });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'g1', matchId: 'k1', homeGoals: 30, awayGoals: 30, slut, aftryk: 'abc123', dryRun: false });
    });

    it('kalder frigivFacitTilSynk og tørkører som standard', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { varManuel: true } });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callFrigivFacitTilSynk({ gameId: 'g1', matchId: 'k1' });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'frigivFacitTilSynk');
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'g1', matchId: 'k1', dryRun: true });
    });

    it('giver serverens fejl videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Kampen er ikke begyndt endnu')));
      expect(await callSaetFacitManuelt({ gameId: 'g1', matchId: 'k1', homeGoals: 1, awayGoals: 0 }))
        .toEqual({ ok: false, error: 'Kampen er ikke begyndt endnu' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('nej')));
      expect((await callFrigivFacitTilSynk({ gameId: 'g1', matchId: 'k1' })).error).toBe('nej');
    });

    // Navnene er bundet til serverens exports — en omdøbning dér uden her
    // ville give functions/not-found ved hvert klik med grøn suite.
    it('navnene findes som exports i functions-platform/index.js', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve, dirname } = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
      expect(kilde).toMatch(/^exports\.saetFacitManuelt = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/m);
      expect(kilde).toMatch(/^exports\.frigivFacitTilSynk = onCall\(/m);
    });
  });

  // 📥 Næste fases kampe (D9): navn = serverens export, timeout = dens
  // timeoutSeconds: 120 (QC B11), og standarden er TØR-KØRSEL.
  describe('callOpretFaseKampe og callRetFaseKampKickoff', () => {
    it('kalder opretFaseKampe med 120 s timeout og tørkører som standard', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { dryRun: true } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const kampe = [{ dato: '2027-01-20', tid: '18:00', hjemme: 'Danmark', ude: 'Norge' }];
      const res = await callOpretFaseKampe({ gameId: 'hvm2027', kampe });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'opretFaseKampe', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hvm2027', kampe, aftryk: null, dryRun: true });
      expect(res).toEqual({ ok: true, data: { dryRun: true } });
    });
    it('sender aftryk og dryRun:false videre', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callOpretFaseKampe({ gameId: 'hvm2027', kampe: [], aftryk: 'abc', dryRun: false });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hvm2027', kampe: [], aftryk: 'abc', dryRun: false });
    });
    it('kalder retFaseKampKickoff med 120 s timeout og tørkører som standard', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callRetFaseKampKickoff({ gameId: 'hvm2027', matchId: 'r8-den-nor', tid: '18:00' });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'retFaseKampKickoff', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hvm2027', matchId: 'r8-den-nor', tid: '18:00', aftryk: null, dryRun: true });
    });
    // QC B2: en ny dato (inden for en runde over flere datoer) sendes med —
    // og kun når den er valgt, så serveren ellers beholder kampens egen dato.
    it('sender dato med, når en er valgt', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callRetFaseKampKickoff({ gameId: 'hvm2027', matchId: 'r14-fra-swe', tid: '18:00', dato: '2027-01-27' });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hvm2027', matchId: 'r14-fra-swe', tid: '18:00', dato: '2027-01-27', aftryk: null, dryRun: true });
    });
    it('giver serverens fejl videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Noget er ændret')));
      expect(await callOpretFaseKampe({ gameId: 'g' })).toEqual({ ok: false, error: 'Noget er ændret' });
      expect((await callRetFaseKampKickoff({ gameId: 'g' })).error).toBe('Noget er ændret');
    });
    it('navnene og timeouten findes som exports i functions-platform/index.js', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve, dirname } = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
      expect(kilde).toMatch(/^exports\.opretFaseKampe = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/m);
      expect(kilde).toMatch(/^exports\.retFaseKampKickoff = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/m);
    });
  });

  // 📋 Hent fra EHF: navnet = serverens export, timeout = dens 120 s, og KUN
  // gameId sendes (serveren vælger selv kilde, faser og kamp-id'er).
  describe('callNulstilSpilNavn', () => {
    it('kalder adminNulstilSpilNavn med spil og spiller', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { ok: true, kaldenavn: null } });
      mockHttpsCallable.mockReturnValue(mockFn);
      expect(await callNulstilSpilNavn({ gameId: 'sl', maalUid: 'b' })).toEqual({ ok: true, data: { ok: true, kaldenavn: null } });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'adminNulstilSpilNavn', { timeout: 60000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'sl', maalUid: 'b' });
    });
    it('ikke udrullet ≠ spilleren findes ikke — begge er functions/not-found (TM-fund)', async () => {
      const udrul = Object.assign(new Error('not-found'), { code: 'functions/not-found' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(udrul));
      expect(await callNulstilSpilNavn({ gameId: 'sl', maalUid: 'b' }))
        .toEqual({ ok: false, error: 'Cloud Function "adminNulstilSpilNavn" er ikke udrullet endnu.' });
      const ingen = Object.assign(new Error('Spilleren findes ikke i spillet.'), { code: 'functions/not-found' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(ingen));
      expect(await callNulstilSpilNavn({ gameId: 'sl', maalUid: 'b' }))
        .toEqual({ ok: false, error: 'Spilleren findes ikke i spillet.' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue({}));
      expect((await callNulstilSpilNavn({ gameId: 'sl', maalUid: 'b' })).error).toBe('Kunne ikke nulstille navnet.');
    });
  });

  describe('callHentFaseKampe', () => {
    it('kalder hentFaseKampeFraKilde med 120 s timeout og kun gameId', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { forslag: [], meldinger: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callHentFaseKampe({ gameId: 'hem2026-damer', kampe: ['ignoreres'], dryRun: false });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'hentFaseKampeFraKilde', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hem2026-damer' });
      expect(res).toEqual({ ok: true, data: { forslag: [], meldinger: [] } });
    });
    it('giver serverens fejl videre — og siger det, hvis funktionen ikke er udrullet endnu', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('EHF svarede ikke')));
      expect(await callHentFaseKampe({ gameId: 'g' })).toEqual({ ok: false, error: 'EHF svarede ikke' });
      const nf = Object.assign(new Error('not-found'), { code: 'functions/not-found' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(nf));
      expect(await callHentFaseKampe({ gameId: 'g' })).toEqual({ ok: false, error: 'Cloud Function "hentFaseKampeFraKilde" er ikke udrullet endnu.' });
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue({}));
      expect((await callHentFaseKampe({ gameId: 'g' })).error).toBe('Kunne ikke hente fra kilden.');
    });
    it('navnet og timeouten findes som export i functions-platform/index.js', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve, dirname } = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
      expect(kilde).toMatch(/^exports\.hentFaseKampeFraKilde = onCall\(\{ region: REGION, timeoutSeconds: 120, memory: '512MiB' \}/m);
    });
  });

  // FUNKTIONSNAVNET er det, der rammer serveren. En tastefejl her giver
  // functions/not-found ved hvert klik, mens suiten står grøn — samme blinde
  // vinkel som callRepriceGameOdds og callSyncGameResults begge har haft.
  // TIMEOUTEN skal matche serverens timeoutSeconds: 120. Uenige timeouts er
  // fundet forkert to gange før — brugeren ser en fejl, mens serveren skriver
  // videre.
  // 🗓️ Synk kamptider nu: timeouten er 300 s på BEGGE sider (QC bør 7, 6/12
  // 2026 — en kold EHF-opdagelse kan alene tage ~110 s), og standarden er
  // TØR-KØRSEL. Serverens tal læses af kilden, så de to ikke kan drive.
  describe('callSyncGameKickoffs', () => {
    it('kalder syncGameKickoffsNow med 300 s timeout og tørkører som standard', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { dryRun: true } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callSyncGameKickoffs({ gameId: 'hem2026-damer' });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'syncGameKickoffsNow', { timeout: 300000 });
      // Ingen fortids-flytning er tilladt, medmindre kalderen sender id'erne.
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hem2026-damer', dryRun: true, tilladFortid: [] });
      expect(res).toEqual({ ok: true, data: { dryRun: true } });
    });
    it('videresender tilladFortid (tør-kørslens id\'er) uændret', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { dryRun: false } });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callSyncGameKickoffs({ gameId: 'hem2026-damer', dryRun: false, tilladFortid: ['r4-swe-svk'] });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'hem2026-damer', dryRun: false, tilladFortid: ['r4-swe-svk'] });
    });
    it('serverens callable har timeoutSeconds 300 — og det skemalagte job 300 s og 512 MiB', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve, dirname } = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
      expect(kilde).toMatch(/^exports\.syncGameKickoffsNow = onCall\(\{ region: REGION, timeoutSeconds: 300, memory: '512MiB' \}/m);
      expect(kilde).toMatch(/schedule: '10 6 \* \* \*', timeZone: TZ, region: REGION, timeoutSeconds: 300, memory: '512MiB',/);
    });
  });

  describe('callSyncGameKampdetaljer', () => {
    it('kalder syncGameKampdetaljerNu med spillets id og 120 s timeout', async () => {
      const mockFn = vi.fn().mockResolvedValue({
        data: { manglede: 4, valgte: 4, forsoegt: 4, skrevet: 4, uenige: 0, uparsede: 0, utilgaengelige: 0, ukendte: 0, afbrudt: false },
      });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callSyncGameKampdetaljer('pl2627-efteraar');
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'syncGameKampdetaljerNu', { timeout: 120000 });
      expect(mockFn).toHaveBeenCalledWith({ gameId: 'pl2627-efteraar' });
      expect(res.ok).toBe(true);
      expect(res.data.skrevet).toBe(4);
    });

    it('giver fejlen videre i stedet for at kaste', async () => {
      mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Kun admin kan synke kampdetaljer.')));
      const res = await callSyncGameKampdetaljer('superliga2627');
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Kun admin/);
    });
  });

  describe('callGenerateStageTip', () => {
    it('kalder generateStageTip for én etape (stageId)', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { results: [{ stageId: 's3', expertTip: 'Tip' }], errors: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callGenerateStageTip({ stageId: 's3' });
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'generateStageTip', expect.anything());
      expect(mockFn).toHaveBeenCalledWith({ stageId: 's3', all: false, force: false, season: undefined });
      expect(res).toEqual({ ok: true, data: { results: [{ stageId: 's3', expertTip: 'Tip' }], errors: [] } });
    });

    it('kalder generateStageTip med all + season', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { results: [], errors: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);
      await callGenerateStageTip({ all: true, season: 2026 });
      expect(mockFn).toHaveBeenCalledWith({ stageId: undefined, all: true, force: false, season: 2026 });
    });

    it('returnerer ok:false ved fejl', async () => {
      const mockFn = vi.fn().mockRejectedValue({ message: 'ANTHROPIC_API_KEY er ikke sat.' });
      mockHttpsCallable.mockReturnValue(mockFn);
      const res = await callGenerateStageTip({ stageId: 's1' });
      expect(res.ok).toBe(false);
      expect(res.error).toContain('ANTHROPIC_API_KEY');
    });
  });

  describe('saveStageTip', () => {
    it('kalder updateDoc med trimmet expertTip på etape-dokumentet', async () => {
      const { db } = await import('../../firebase');
      await saveStageTip('2026-stage-4', '  Manuel tekst.  ');
      expect(mockDoc).toHaveBeenCalledWith(db, 'stages', '2026-stage-4');
      expect(mockUpdateDoc).toHaveBeenCalledWith(expect.anything(), { expertTip: 'Manuel tekst.' });
    });
  });

  // ─── callSendTipRemindersNow ──────────────────────────────────────────────

  describe('callSendTipRemindersNow', () => {
    it('returnerer ok:true med antal sendte ved succes', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { success: true, sent: 3 } });
      mockHttpsCallable.mockReturnValue(mockFn);

      const result = await callSendTipRemindersNow();
      expect(result.ok).toBe(true);
      expect(result.data.sent).toBe(3);
    });

    it('returnerer ok:false ved fejl', async () => {
      const mockFn = vi.fn().mockRejectedValue({ message: 'SMTP_PASSWORD er ikke sat endnu.' });
      mockHttpsCallable.mockReturnValue(mockFn);

      const result = await callSendTipRemindersNow();
      expect(result.ok).toBe(false);
      expect(result.error).toContain('SMTP_PASSWORD');
    });

    it('kalder httpsCallable med sendTipRemindersNow', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);

      await callSendTipRemindersNow();
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'sendTipRemindersNow');
    });
  });

  // ─── callSendTestReminderToMe ─────────────────────────────────────────────

  describe('callSendTestReminderToMe', () => {
    it('returnerer ok:true med modtager og antal', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { success: true, sentTo: 'a@b.dk', days: 3, matches: 12 } });
      mockHttpsCallable.mockReturnValue(mockFn);

      const result = await callSendTestReminderToMe();
      expect(result.ok).toBe(true);
      expect(result.data.sentTo).toBe('a@b.dk');
      expect(result.data.matches).toBe(12);
    });

    it('kalder httpsCallable med sendTestReminderToMe', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: {} });
      mockHttpsCallable.mockReturnValue(mockFn);

      await callSendTestReminderToMe();
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'sendTestReminderToMe');
    });
  });

  // ─── callSendBroadcastEmail ───────────────────────────────────────────────

  describe('callSendBroadcastEmail', () => {
    it('kalder httpsCallable med sendBroadcastEmail og videresender payload', async () => {
      const mockFn = vi.fn().mockResolvedValue({ data: { sent: 2, total: 2, failed: [] } });
      mockHttpsCallable.mockReturnValue(mockFn);

      const payload = { subject: 'Hej', body: 'Tekst', recipients: ['a@b.dk', 'c@d.dk'] };
      const result = await callSendBroadcastEmail(payload);
      // 300 s som serverens timeoutSeconds: mailene sendes én ad gangen, og
      // en timeout midt i listen efterlader ingen sent/failed.
      expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'sendBroadcastEmail', { timeout: 300000 });
      expect(mockFn).toHaveBeenCalledWith(payload);
      expect(result.ok).toBe(true);
      expect(result.data.sent).toBe(2);
    });

    // index.js kan ikke unit-testes (ingen index.test.js) — derfor kilde-
    // vagter på de tre ledninger, invitationen til forgængerens deltagere
    // hviler på: timeouten (= klientens), total i svaret (ellers «Sendt til
    // 34/undefined») og spillets navn til den gule blok ved et spil-link.
    it('serverens sendBroadcastEmail: timeoutSeconds 300, total i svaret, spilNavn fra spil-dokumentet', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve, dirname } = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
      const start = kilde.indexOf('exports.sendBroadcastEmail = onCall(');
      const slut = kilde.indexOf('exports.', start + 10);
      const fn = kilde.slice(start, slut);
      expect(fn).toMatch(/^exports\.sendBroadcastEmail = onCall\(\n {2}\{ region: REGION, secrets: \[SMTP_PASSWORD\], timeoutSeconds: 300 \}/);
      expect(fn).toContain('return { success: true, sent, failed, total: valid.length };');
      expect(fn).toContain("spilNavn: typeof game?.name === 'string' ? game.name.slice(0, 60) : '',");
    });

    it('returnerer ok:false ved fejl', async () => {
      const mockFn = vi.fn().mockRejectedValue(new Error('boom'));
      mockHttpsCallable.mockReturnValue(mockFn);
      const result = await callSendBroadcastEmail({ subject: 's', body: 'b', recipients: [] });
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/boom/);
    });
  });

  // ─── createBonusQuestion ──────────────────────────────────────────────────

  describe('createBonusQuestion', () => {
    it('kalder addDoc med bonusQuestions collection', async () => {
      const { db } = await import('../../firebase');
      await createBonusQuestion({ text: 'Hvem vinder?', points: 5 });
      expect(mockCollection).toHaveBeenCalledWith(db, 'bonusQuestions');
      expect(mockAddDoc).toHaveBeenCalled();
    });

    it('gemmer text, points, facit:null og createdAt', async () => {
      await createBonusQuestion({ text: '  Hvem vinder?  ', points: '7' });
      const call = mockAddDoc.mock.calls[0][1];
      expect(call.text).toBe('Hvem vinder?');
      expect(call.points).toBe(7);
      expect(call.facit).toBeNull();
      expect(call.createdAt).toEqual({ _serverTimestamp: true });
    });

    it('udelader deadline når den ikke er sat', async () => {
      await createBonusQuestion({ text: 'x', points: 3 });
      const call = mockAddDoc.mock.calls[0][1];
      expect(call.deadline).toBeUndefined();
    });

    it('sætter deadline som Timestamp når angivet', async () => {
      await createBonusQuestion({ text: 'x', points: 3, deadline: '2026-07-01T12:00' });
      const call = mockAddDoc.mock.calls[0][1];
      expect(call.deadline).toBeDefined();
    });

    it('inkluderer trimmede options når angivet', async () => {
      await createBonusQuestion({ text: 'x', points: 3, options: [' A ', 'B', ''] });
      const call = mockAddDoc.mock.calls[0][1];
      expect(call.options).toEqual(['A', 'B']);
    });

    it('default-type er text når type ikke angives', async () => {
      await createBonusQuestion({ text: 'x', points: 3 });
      const call = mockAddDoc.mock.calls[0][1];
      expect(call.type).toBe('text');
    });

    it('gemmer en gyldig type', async () => {
      for (const t of ['team', 'teams', 'number', 'time', 'boolean']) {
        mockAddDoc.mockClear();
        await createBonusQuestion({ text: 'x', points: 3, type: t });
        expect(mockAddDoc.mock.calls[0][1].type).toBe(t);
      }
    });

    it('falder tilbage til text ved ukendt type', async () => {
      await createBonusQuestion({ text: 'x', points: 3, type: 'football' });
      expect(mockAddDoc.mock.calls[0][1].type).toBe('text');
    });

    it('gemmer facit som streng for skalar-typer', async () => {
      await createBonusQuestion({ text: 'x', points: 3, type: 'boolean', facit: 'ja' });
      expect(mockAddDoc.mock.calls[0][1].facit).toBe('ja');
    });

    it('gemmer facit som array for teams', async () => {
      await createBonusQuestion({ text: 'x', points: 3, type: 'teams', facit: ['UAD', 'TVL'] });
      expect(mockAddDoc.mock.calls[0][1].facit).toEqual(['UAD', 'TVL']);
    });

    it('facit defaulter til null når ikke angivet', async () => {
      await createBonusQuestion({ text: 'x', points: 3, type: 'number' });
      expect(mockAddDoc.mock.calls[0][1].facit).toBeNull();
    });
  });

  // ─── saveBonusFacit ───────────────────────────────────────────────────────

  describe('saveBonusFacit', () => {
    it('kalder updateDoc med facit-feltet', async () => {
      await saveBonusFacit('q-1', 'Haaland');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { facit: 'Haaland' }
      );
    });

    it('kalder doc med bonusQuestions collection og korrekt id', async () => {
      const { db } = await import('../../firebase');
      await saveBonusFacit('q-abc', 'Mbappe');
      expect(mockDoc).toHaveBeenCalledWith(db, 'bonusQuestions', 'q-abc');
    });
  });

  // ─── updateBonusQuestion ──────────────────────────────────────────────────

  describe('updateBonusQuestion', () => {
    it('kalder doc med bonusQuestions collection og korrekt id', async () => {
      const { db } = await import('../../firebase');
      await updateBonusQuestion('q-9', { text: 'x', points: 3, type: 'text' });
      expect(mockDoc).toHaveBeenCalledWith(db, 'bonusQuestions', 'q-9');
    });

    it('skriver text, points, type, facit og deadline', async () => {
      await updateBonusQuestion('q-9', { text: '  Hvem?  ', points: '7', type: 'boolean', facit: 'ja' });
      const call = mockUpdateDoc.mock.calls[0][1];
      expect(call.text).toBe('Hvem?');
      expect(call.points).toBe(7);
      expect(call.type).toBe('boolean');
      expect(call.facit).toBe('ja');
      expect(call.deadline).toBeNull();
    });

    it('skriver IKKE point på bonusBets — kun spørgsmåls-doc opdateres', async () => {
      await updateBonusQuestion('q-9', { text: 'x', points: 5 });
      // Kun ét updateDoc-kald, mod bonusQuestions-dokumentet.
      expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
      expect(mockDoc).toHaveBeenCalledWith(expect.anything(), 'bonusQuestions', 'q-9');
    });

    it('sætter deadline som Timestamp når angivet', async () => {
      await updateBonusQuestion('q-9', { text: 'x', points: 3, deadline: '2026-07-01T12:00' });
      const call = mockUpdateDoc.mock.calls[0][1];
      expect(call.deadline).toBeDefined();
      expect(call.deadline).not.toBeNull();
    });

    it('beholder facit som array for teams', async () => {
      await updateBonusQuestion('q-9', { text: 'x', points: 3, type: 'teams', facit: ['UAD', 'TVL'] });
      expect(mockUpdateDoc.mock.calls[0][1].facit).toEqual(['UAD', 'TVL']);
    });

    it('normaliserer tomt facit til null', async () => {
      await updateBonusQuestion('q-9', { text: 'x', points: 3, type: 'text', facit: '   ' });
      expect(mockUpdateDoc.mock.calls[0][1].facit).toBeNull();
    });

    it('falder tilbage til text ved ukendt type', async () => {
      await updateBonusQuestion('q-9', { text: 'x', points: 3, type: 'football' });
      expect(mockUpdateDoc.mock.calls[0][1].type).toBe('text');
    });

    it('kaster fejl ved tom tekst og kalder ikke updateDoc', async () => {
      await expect(updateBonusQuestion('q-9', { text: '   ', points: 3 })).rejects.toThrow(/tom/i);
      expect(mockUpdateDoc).not.toHaveBeenCalled();
    });

    it('kaster fejl ved ikke-positivt point og kalder ikke updateDoc', async () => {
      await expect(updateBonusQuestion('q-9', { text: 'x', points: 0 })).rejects.toThrow(/positivt tal/i);
      expect(mockUpdateDoc).not.toHaveBeenCalled();
    });
  });

  // ─── deleteBonusQuestion ──────────────────────────────────────────────────

  describe('deleteBonusQuestion', () => {
    it('kalder deleteDoc', async () => {
      await deleteBonusQuestion('q-del');
      expect(mockDeleteDoc).toHaveBeenCalledTimes(1);
    });

    it('kalder doc med bonusQuestions collection og korrekt id', async () => {
      const { db } = await import('../../firebase');
      await deleteBonusQuestion('q-del');
      expect(mockDoc).toHaveBeenCalledWith(db, 'bonusQuestions', 'q-del');
    });
  });

  // ─── approveBonusAnswer ───────────────────────────────────────────────────

  describe('approveBonusAnswer', () => {
    it('kalder updateDoc med arrayUnion', async () => {
      await approveBonusAnswer('q-1', 'Erling Haaland');
      expect(mockArrayUnion).toHaveBeenCalledWith('Erling Haaland');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { acceptedAnswers: { _union: 'Erling Haaland' } }
      );
    });

    it('kalder doc med bonusQuestions collection', async () => {
      const { db } = await import('../../firebase');
      await approveBonusAnswer('q-xyz', 'Test');
      expect(mockDoc).toHaveBeenCalledWith(db, 'bonusQuestions', 'q-xyz');
    });
  });

  // ─── removeBonusAnswer ────────────────────────────────────────────────────

  describe('removeBonusAnswer', () => {
    it('kalder updateDoc med arrayRemove', async () => {
      await removeBonusAnswer('q-1', 'Erling Haaland');
      expect(mockArrayRemove).toHaveBeenCalledWith('Erling Haaland');
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.anything(),
        { acceptedAnswers: { _remove: 'Erling Haaland' } }
      );
    });

    it('kalder doc med bonusQuestions collection', async () => {
      const { db } = await import('../../firebase');
      await removeBonusAnswer('q-xyz', 'Test');
      expect(mockDoc).toHaveBeenCalledWith(db, 'bonusQuestions', 'q-xyz');
    });
  });

  // ─── formatTimestamp ──────────────────────────────────────────────────────

  describe('formatTimestamp', () => {
    it('returnerer "–" for null', () => {
      expect(formatTimestamp(null)).toBe('–');
    });

    it('returnerer "–" for undefined', () => {
      expect(formatTimestamp(undefined)).toBe('–');
    });

    it('formaterer Firestore Timestamp med toDate()', () => {
      const ts = { toDate: () => new Date('2026-06-11T18:00:00') };
      const result = formatTimestamp(ts);
      expect(result).toContain('2026');
      expect(result).toContain('06');
    });

    it('formaterer plain Date-objekt', () => {
      const date = new Date('2026-06-11T18:00:00');
      const result = formatTimestamp(date);
      expect(result).toContain('2026');
    });
  });

  // ─── datetimeToTimestamp ──────────────────────────────────────────────────

  describe('datetimeToTimestamp', () => {
    it('konverterer ISO-streng til Timestamp', () => {
      const result = datetimeToTimestamp('2026-06-11T18:00');
      expect(result).toBeDefined();
    });
  });
});

describe('callDeleteUser — broen mellem serverens kanForceres og «Slet alligevel?»', () => {
  beforeEach(() => vi.clearAllMocks());

  it('videregiver details.kanForceres fra en HttpsError — og kalder adminDeleteUser med uid og force', async () => {
    const err = Object.assign(new Error('Brugeren har point i "Superligaen". Bekræft med force for at slette alligevel.'), {
      code: 'functions/failed-precondition', details: { kanForceres: true },
    });
    const mockFn = vi.fn().mockRejectedValue(err);
    mockHttpsCallable.mockReturnValue(mockFn);
    const res = await callDeleteUser('x', false);
    expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'adminDeleteUser');
    expect(mockFn).toHaveBeenCalledWith({ uid: 'x', force: false });
    expect(res).toEqual({ ok: false, code: 'functions/failed-precondition', details: { kanForceres: true }, error: err.message });
  });

  it('uden details (liga-ejer) er details null — ikke undefined, så UI\'en kan skelne «ikke sendt» fra «kan ikke forceres»', async () => {
    const err = Object.assign(new Error('Brugeren ejer en liga i "VM". Slet eller overdrag ligaen først.'), { code: 'functions/failed-precondition' });
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(err));
    const res = await callDeleteUser('x', true);
    expect(res.ok).toBe(false);
    expect(res.details).toBeNull();
  });

  it('ved succes returneres serverens data', async () => {
    mockHttpsCallable.mockReturnValue(vi.fn().mockResolvedValue({ data: { ok: true, uid: 'x', spil: [] } }));
    expect(await callDeleteUser('x', true)).toEqual({ ok: true, data: { ok: true, uid: 'x', spil: [] } });
  });
});

// «🔁 Kopiér ligaerne» (PL-foråret): navn = serverens export, timeout = dens
// timeoutSeconds: 120, og standarden er TØR-KØRSEL.
describe('callKopierLigaer', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('kalder kopierLigaerFraForgaenger med 120 s timeout og tørkører som standard', async () => {
    const fn = vi.fn().mockResolvedValue({ data: { dryRun: true, ligaer: [] } });
    mockHttpsCallable.mockReturnValue(fn);
    expect(await callKopierLigaer({ gameId: 'pl2627-foraar' })).toEqual({ ok: true, data: { dryRun: true, ligaer: [] } });
    expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'kopierLigaerFraForgaenger', { timeout: 120000 });
    expect(fn).toHaveBeenCalledWith({ gameId: 'pl2627-foraar', dryRun: true });
    // Kun et eksplicit false skriver — alt andet tørkører.
    await callKopierLigaer({ gameId: 'g', dryRun: undefined });
    expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: true });
    // null/0/'false' er ikke et eksplicit false — klienten sender altid en boolean.
    for (const v of [null, 0, 'false']) {
      await callKopierLigaer({ gameId: 'g', dryRun: v });
      expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: true });
    }
    await callKopierLigaer({ gameId: 'g', dryRun: false });
    expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: false });
  });
  it('fluebenene (valg) sendes uændret med, når kortet har dem — og udelades ellers', async () => {
    const fn = vi.fn().mockResolvedValue({ data: {} });
    mockHttpsCallable.mockReturnValue(fn);
    await callKopierLigaer({ gameId: 'g', dryRun: false, valg: { A: true, B: false } });
    expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: false, valg: { A: true, B: false } });
    await callKopierLigaer({ gameId: 'g', dryRun: true });
    expect(fn.mock.calls.at(-1)[0]).not.toHaveProperty('valg');
  });
  it('fejl: serverens besked — og «ikke udrullet» kun for SDK\'ets egen not-found', async () => {
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(new Error('Spillet har intet forrige spil at kopiere ligaer fra.')));
    expect(await callKopierLigaer({ gameId: 'g' })).toEqual({ ok: false, error: 'Spillet har intet forrige spil at kopiere ligaer fra.' });
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(Object.assign(new Error('not-found'), { code: 'functions/not-found' })));
    expect((await callKopierLigaer({ gameId: 'g' })).error).toBe('Cloud Function "kopierLigaerFraForgaenger" er ikke udrullet endnu.');
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(Object.assign(new Error('Spillet findes ikke.'), { code: 'functions/not-found' })));
    expect((await callKopierLigaer({ gameId: 'g' })).error).toBe('Spillet findes ikke.');
  });
  it('navnet og timeouten findes som export i functions-platform/index.js', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../functions-platform/index.js'), 'utf8');
    expect(kilde).toMatch(/^exports\.kopierLigaerFraForgaenger = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/m);
  });
});

describe('callMeldAlleInd', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('kalder meldAlleIndIAlleLiga med 300 s timeout, KUN gameId og dryRun — og tørkører som standard', async () => {
    const fn = vi.fn().mockResolvedValue({ data: { dryRun: true, nye: [] } });
    mockHttpsCallable.mockReturnValue(fn);
    expect(await callMeldAlleInd({ gameId: 'sl' })).toEqual({ ok: true, data: { dryRun: true, nye: [] } });
    expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'meldAlleIndIAlleLiga', { timeout: 300000 });
    expect(fn).toHaveBeenCalledWith({ gameId: 'sl', dryRun: true });
    for (const v of [undefined, null, 0, 'false']) {
      await callMeldAlleInd({ gameId: 'g', dryRun: v });
      expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: true });
    }
    await callMeldAlleInd({ gameId: 'g', dryRun: false });
    expect(fn).toHaveBeenLastCalledWith({ gameId: 'g', dryRun: false });
  });
  it('en ikke-udrullet funktion siger det ved navn; andre fejl giver serverens besked', async () => {
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(Object.assign(new Error('not-found'), { code: 'functions/not-found' })));
    expect(await callMeldAlleInd({ gameId: 'g' })).toEqual({ ok: false, error: 'Cloud Function "meldAlleIndIAlleLiga" er ikke udrullet endnu.' });
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(Object.assign(new Error('Kun en administrator kan ændre liga-medlemmer.'), { code: 'functions/permission-denied' })));
    expect(await callMeldAlleInd({ gameId: 'g' })).toEqual({ ok: false, error: 'Kun en administrator kan ændre liga-medlemmer.' });
  });
});
