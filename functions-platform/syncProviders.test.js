// ---------------------------------------------------------------------------
// Tests for synk-provider-SNITTET: registret, den statiske spil-liste og
// dens paritet med scripts/games.mjs — samt flerspils-kørslen.
//
// Selve superliga-providerens parsing er dækket af superligaSync.test.js:
// kernerne kalder provideren som default, så alle 117 eksisterende tests
// løber igennem den. Her testes det, snittet TILFØJEDE.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'node:fs';
import { GAMES } from '../scripts/games.mjs';
import { RESULTAT_PROVIDERE, harResultatSynk, harKickoffSynk } from '../src/features/games/spilEvner.js';
import { SYNK_HULLER } from '../src/test/synkHuller.js';

const require = createRequire(import.meta.url);
const { PROVIDERS, SYNCED_GAMES, rundeTal, plKlokMinut, slKlokMinut } = require('./syncProviders');
const { runScheduledSyncAll, syncResultsCore, syncLiveCore, syncKickoffsCore, kickoffSynkDrift } = require('./superligaSync');
const { statusSamler } = require('./driftlog');
const { spilUdenSynk } = require('./facitVagt');
const { forventerFacit } = require('./facit');

const FieldValue = {
  serverTimestamp: () => ({ __ts: true }),
  delete: () => ({ __delete: true }),
};

/**
 * Mindste skrivbare db: games/{id}/matches med batch og spil-dokument.
 * Superliga-suitens fake er bundet til superliga2627 — denne er spil-agnostisk,
 * for pointen HERUNDER er netop et spil, der ikke er Superligaen.
 */
function fakeDb(matchDocs, gameInit = {}) {
  const docs = new Map(Object.entries(matchDocs));
  const spil = { ...gameInit };
  const metoder = []; // hvilken skrive-metode hver batch-operation brugte
  const matchesCol = {
    async get() { return { docs: [...docs.entries()].map(([id, data]) => ({ id, data: () => data })) }; },
    doc: (id) => ({ __id: id }),
  };
  return {
    _docs: docs,
    _spil: spil,
    _metoder: metoder,
    collection: () => ({
      doc: () => ({
        collection: () => matchesCol,
        async get() { return { exists: true, data: () => spil }; },
        async set(patch, opts) {
          if (opts?.merge !== true) throw new Error('set() uden merge');
          Object.assign(spil, patch);
        },
      }),
    }),
    batch() {
      return {
        _ops: [],
        set(ref, data, opts) {
          if (opts?.merge !== true) throw new Error('batch.set() uden merge');
          this._ops.push({ id: ref.__id, data, metode: 'set' });
        },
        update(ref, data) {
          // Som Firestore: update på et dokument, der ikke findes, fejler —
          // kickoff-synken må aldrig kunne OPRETTE kampe.
          if (!docs.has(ref.__id)) throw new Error(`update på ukendt dokument ${ref.__id}`);
          this._ops.push({ id: ref.__id, data, metode: 'update' });
        },
        async commit() {
          for (const op of this._ops) {
            metoder.push(op.metode);
            docs.set(op.id, { ...(docs.get(op.id) || {}), ...op.data });
          }
        },
      };
    },
    // Resultat-synken skriver facit i en transaktion, der læser mærket igen.
    async runTransaction(fn) {
      const ops = [];
      const ud = await fn({
        async getAll(...refs) { return refs.map((r) => ({ exists: docs.has(r.__id), data: () => docs.get(r.__id) })); },
        set(ref, data, opts) {
          if (opts?.merge !== true) throw new Error('tx.set() uden merge');
          ops.push({ id: ref.__id, data });
        },
      });
      for (const op of ops) {
        metoder.push('tx.set');
        docs.set(op.id, { ...(docs.get(op.id) || {}), ...op.data });
      }
      return ud;
    },
  };
}

// KONTRAKTENS BÆRENDE KLAUSUL: kernen SKAL bruge providerens resolveDocs.
// For Superligaen er sourceKey og dokument-id identiske, så oversættelsen er
// en identitet, alle superligaSync-tests løber usynligt igennem — mutationen
// "drop resolveDocs" overlevede hele suiten. Denne provider har med vilje
// sourceKey ≠ dokument-id (pl-N ↔ r1-N), så identiteten ikke kan snyde.
// fetchFn kaster på ethvert kald: bruges der en RIGTIG provider i stedet for
// den injicerede (providerAfOpts-mutationen), fejler testen allerede dér.
const fetchEksploderer = async () => { throw new Error('kernen må ikke selv hente — det gør provideren'); };
const oversaetter = {
  resolveDocs(sourceKeys, docIds) {
    const kendte = new Set(docIds);
    const map = new Map();
    for (const k of sourceKeys) {
      const id = `r1-${String(k).slice(3)}`;
      if (kendte.has(id)) map.set(k, id);
    }
    return map;
  },
};

describe('kernerne bruger providerens resolveDocs — sourceKey er ikke dokument-id', () => {
  it('facit lander på det OVERSATTE dokument-id', async () => {
    const db = fakeDb({ 'r1-101': { kickoff: new Date('2026-08-21T19:00:00Z') } });
    const provider = {
      ...oversaetter,
      async hentFaerdige() { return [{ sourceKey: 'pl-101', homeGoals: 2, awayGoals: 0 }]; },
    };
    const ud = await syncResultsCore(db, FieldValue, {
      gameId: 'pl-test', provider, sync: {}, fetchFn: fetchEksploderer,
    });
    expect(ud.updated).toBe(1);
    expect(ud.rettede).toEqual(['r1-101']);
    expect(db._docs.get('r1-101').result).toBe('1');
    expect(db._docs.get('r1-101').homeGoals).toBe(2);
  });

  it('live-skrivning OG slut-markering rammer de oversatte dokumenter', async () => {
    const toTimerSiden = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const iGang = { kickoff: toTimerSiden, live: { home: 0, away: 0, status: 'foerste', at: 1 } };
    const forsvundet = { kickoff: toTimerSiden, live: { home: 1, away: 1, status: 'anden', at: 1 } };
    const db = fakeDb({ 'r1-101': iGang, 'r1-102': forsvundet });
    const provider = {
      ...oversaetter,
      async hentLive() {
        return {
          events: [{ sourceKey: 'pl-101', home: 1, away: 0, status: 'anden', statusRaw: 'x' }],
          // pl-102 er væk fra kildens liste → r1-102 skal markeres 'slut'.
          // Sammenlignes der på RÅ sourceKeys i stedet for oversatte id'er,
          // markeres r1-101 OGSÅ slut — og det er præcis mutationen, der
          // overlevede uden denne test.
          stadigIGang: new Set(['pl-101']),
        };
      },
    };
    const ud = await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test',
      provider,
      sync: {},
      fetchFn: fetchEksploderer,
      nowMs: Date.now(),
      only: [
        { id: 'r1-101', data: iGang },
        { id: 'r1-102', data: forsvundet },
      ],
    });
    expect(ud.skrevet).toBe(1);
    expect(ud.sluttede).toEqual(['r1-102']);
    expect(db._docs.get('r1-101').live.status).toBe('anden'); // IKKE slut
    expect(db._docs.get('r1-102').live.status).toBe('slut');
  });

  // KAMPURET rejser med PULSEN (QC 3/12 2026): spil-dokumentet skrives
  // alligevel hvert minut, så minuttet koster ingen ekstra skrivning — og
  // det må ALDRIG ligge på kampdokumentet, hvor hver klient læser hver
  // skrivning. En LISTE, så en afsluttet kamp ikke bliver hængende.
  it('kampuret står på spil-dokumentet med pulsen — ikke i live, og uden ekstra kamp-skrivning', async () => {
    const lang = new Date(Date.now() - 30 * 60 * 1000);
    const uaendret = { kickoff: lang, live: { home: 0, away: 1, status: 'foerste', statusRaw: 'x', at: 1 } };
    const medFacit = { kickoff: lang, result: '1', live: { home: 1, away: 0, status: 'anden', at: 1 } };
    const db = fakeDb({ 'r1-101': uaendret, 'r1-103': medFacit });
    const provider = {
      ...oversaetter,
      liveUr: true,
      async hentLive() {
        return {
          events: [
            { sourceKey: 'pl-101', home: 0, away: 1, status: 'foerste', urMinut: 22, statusRaw: 'x' },
            // Facit slår live — heller intet ur for den kamp.
            { sourceKey: 'pl-103', home: 1, away: 0, status: 'anden', urMinut: 88, statusRaw: 'x' },
            // Ukendt kamp (intet dokument): ingen puls og intet ur fra den.
            { sourceKey: 'pl-999', home: 5, away: 5, status: 'anden', urMinut: 60, statusRaw: 'x' },
          ],
          stadigIGang: new Set(['pl-101', 'pl-103', 'pl-999']),
        };
      },
    };
    const NU = Date.now();
    const ud = await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test', provider, sync: {}, fetchFn: fetchEksploderer, nowMs: NU,
      only: [{ id: 'r1-101', data: uaendret }, { id: 'r1-103', data: medFacit }],
    });
    expect(ud.skrevet).toBe(0); // stillingen stod stille: ingen kamp-skrivning
    expect(db._spil.liveHeartbeatAt).toBe(NU);
    expect(db._spil.liveUr).toEqual([{ id: 'r1-101', minut: 22 }]);
    // Kampdokumentet får hverken EHF's `minut` eller fodboldens `urMinut`:
    // et minut hvert minut dér ville koste en læsning pr. klient pr. kamp.
    expect(db._docs.get('r1-101').live).not.toHaveProperty('minut');
    expect(db._docs.get('r1-101').live).not.toHaveProperty('urMinut');
  });

  it('kilde uden minut: listen er tom — aldrig et gammelt minut', async () => {
    const lang = new Date(Date.now() - 30 * 60 * 1000);
    const k = { kickoff: lang };
    const db = fakeDb({ 'r1-101': k });
    db._spil.liveUr = [{ id: 'r1-101', minut: 40 }]; // fra en tidligere kørsel
    const provider = {
      ...oversaetter,
      liveUr: true,
      async hentLive() {
        return { events: [{ sourceKey: 'pl-101', home: 0, away: 0, status: 'foerste', statusRaw: 'x' }], stadigIGang: new Set(['pl-101']) };
      },
    };
    await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test', provider, sync: {}, fetchFn: fetchEksploderer, nowMs: Date.now(), only: [{ id: 'r1-101', data: k }],
    });
    expect(db._spil.liveUr).toEqual([]);
  });

  it('minut: null fra provideren giver ingen post; en dublet giver kun ÉN; kørslens tid gives videre', async () => {
    const lang = new Date(Date.now() - 30 * 60 * 1000);
    const db = fakeDb({ 'r1-101': { kickoff: lang }, 'r1-102': { kickoff: lang } });
    let fikNu = null;
    const provider = {
      ...oversaetter,
      liveUr: true,
      async hentLive(sync, fetchFn, _kampe, nowMs) {
        fikNu = nowMs;
        return {
          events: [
            { sourceKey: 'pl-101', home: 0, away: 0, status: 'anden', urMinut: null, statusRaw: 'x' },
            { sourceKey: 'pl-102', home: 1, away: 0, status: 'anden', urMinut: 70, statusRaw: 'x' },
            { sourceKey: 'pl-102', home: 1, away: 0, status: 'anden', urMinut: 71, statusRaw: 'x' },
          ],
          stadigIGang: new Set(['pl-101', 'pl-102']),
        };
      },
    };
    const NU = Date.now();
    await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test', provider, sync: {}, fetchFn: fetchEksploderer, nowMs: NU,
      only: [{ id: 'r1-101', data: { kickoff: lang } }, { id: 'r1-102', data: { kickoff: lang } }],
    });
    expect(fikNu).toBe(NU);
    expect(db._spil.liveUr).toEqual([{ id: 'r1-102', minut: 70 }]);
  });
  // Markøren er serverens egen gate (QC): en kilde UDEN `liveUr: true`
  // (EHF — dens ur står på kampdokumentet) skriver kun pulsen, også selv om
  // et event skulle bære `urMinut`.
  it('provider uden markøren liveUr: kun pulsen — intet liveUr-felt', async () => {
    const lang = new Date(Date.now() - 30 * 60 * 1000);
    const db = fakeDb({ 'r1-101': { kickoff: lang } });
    const provider = {
      ...oversaetter,
      async hentLive() {
        return { events: [{ sourceKey: 'pl-101', home: 0, away: 0, status: 'foerste', urMinut: 12, statusRaw: 'x' }], stadigIGang: new Set(['pl-101']) };
      },
    };
    const NU = Date.now();
    await syncLiveCore(db, FieldValue, {
      gameId: 'ehf-test', provider, sync: {}, fetchFn: fetchEksploderer, nowMs: NU, only: [{ id: 'r1-101', data: { kickoff: lang } }],
    });
    expect(db._spil.liveHeartbeatAt).toBe(NU);
    expect(db._spil).not.toHaveProperty('liveUr');
  });
});

// Spejlfils-pariteten. games.mjs er kilden til, hvad der SEEDES på
// spil-dokumenterne (klienten læser provider-navnet derfra til kildelinjen);
// SYNCED_GAMES er, hvad serveren faktisk SYNKER. Driver de to fra hinanden,
// synker serveren mod en anden konfiguration, end skærmen påstår.
describe('SYNCED_GAMES ⇄ scripts/games.mjs', () => {
  it('hver synket konfiguration står ordret i games.mjs', () => {
    for (const g of SYNCED_GAMES) {
      const game = GAMES.find((x) => x.id === g.gameId);
      expect(game, `${g.gameId} findes ikke i games.mjs`).toBeTruthy();
      expect(game.sync?.provider, `${g.gameId}: provider`).toBe(g.provider);
      for (const [k, v] of Object.entries(g.sync)) {
        expect(game.sync[k], `${g.gameId}: sync.${k}`).toBe(v);
      }
    }
  });

  // TRIPWIREN for næste delopgave: i samme øjeblik en provider implementeres
  // i PROVIDERS (fx pulselive), KRÆVER denne test, at spillene med den
  // provider også kommer med i SYNCED_GAMES. En implementeret kilde, ingen
  // synker fra, er præcis den slags halve tilstand, der ellers opdages ved,
  // at point aldrig afregnes.
  it('hvert games.mjs-spil med en IMPLEMENTERET provider er med i synken', () => {
    const burde = GAMES
      .filter((x) => x.sync && PROVIDERS[x.sync.provider])
      .map((x) => x.id)
      .sort();
    expect(SYNCED_GAMES.map((g) => g.gameId).sort()).toEqual(burde);
  });

  // PARITET MED KLIENTENS harResultatSynk (src/features/games/spilEvner.js).
  // Klienten kan ikke importere SYNCED_GAMES, så Drift-fanens sweep- og
  // facit-vagt-kort og Spil-tidsplanens ⬇️/↩️-knapper gater på helperen. Den
  // SKAL være samme sæt som serverens: ellers venter fladen på et sweep-kort,
  // serveren aldrig skriver, eller viser en knap, hvis kald kun kan fejle.
  it('klientens RESULTAT_PROVIDERE er præcis de implementerede providere', () => {
    expect([...RESULTAT_PROVIDERE].sort()).toEqual(Object.keys(PROVIDERS).sort());
  });

  it('for hvert games.mjs-kampspil: harResultatSynk ⇔ med i SYNCED_GAMES', () => {
    const synket = new Set(SYNCED_GAMES.map((g) => g.gameId));
    for (const g of GAMES.filter((x) => x.type === 'football')) {
      expect(harResultatSynk(g), g.id).toBe(synket.has(g.id));
    }
  });

  // Provider på dokumentet, men ikke implementeret ⇒ ikke synk — på BEGGE
  // sider. Spillet vogtes så af facit-vagten (facitVagt.spilUdenSynk), og
  // fladen skal vise dét kort, ikke vente på sweep'ets.
  it('en provider på dokumentet, serveren ikke har, er ikke synk nogen steder', () => {
    const g = { id: 'nyt-spil', type: 'football', sync: { provider: 'endnu-ikke-bygget' } };
    expect(Object.hasOwn(PROVIDERS, g.sync.provider)).toBe(false);
    expect(SYNCED_GAMES.some((x) => x.gameId === g.id)).toBe(false);
    expect(harResultatSynk(g)).toBe(false);
  });

  // Kampdetalje-kilden er ORTOGONAL på facit-provideren: den er den samme for
  // begge spil, uanset hvor facit kommer fra. Derfor er evnen nøglet på
  // SPILLET og ikke på provideren — en gate på {'pulselive','superliga'} ville
  // være en proxy for en korrelation, der kun tilfældigvis holder i dag
  // (puljeLockRound-fejlen). Testen fastholder BEGGE dele: at konfigurationen
  // er velformet, og at listen ikke stiltiende følger provider-listen.
  it('hvert spil med kampdetalje-synk har en velformet livescore-konfiguration', () => {
    for (const g of SYNCED_GAMES) {
      if (!g.livescore) continue;
      expect(typeof g.livescore.land, `${g.gameId}: land`).toBe('string');
      expect(typeof g.livescore.liga, `${g.gameId}: liga`).toBe('string');
      // Går i en URL. Et frit felt her ville være en sti-injektion.
      expect(g.livescore.land, `${g.gameId}: land`).toMatch(/^[a-z-]{2,30}$/);
      expect(g.livescore.liga, `${g.gameId}: liga`).toMatch(/^[a-z0-9-]{2,40}$/);
    }
  });

  it('livescore-konfigurationen står IKKE i sync — den seedes ikke ud', () => {
    // sync seedes ud på spil-dokumentet af games.mjs; livescore gør ikke, og
    // må ikke, for så ville en seedGames-kørsel i produktion være en
    // forudsætning for, at synken overhovedet virker.
    for (const g of SYNCED_GAMES) {
      expect(Object.hasOwn(g.sync, 'livescore'), `${g.gameId}`).toBe(false);
    }
  });

  // DET BEVIDSTE HUL (D6 → D8). Håndbold-VM 2027 seedes uden `sync`, fordi
  // provideren ikke er bygget. Det må ikke være en TAVS undtagelse: hvert
  // aktivt kampspil i games.mjs er enten synket ELLER navngivet i
  // src/test/synkHuller.js — og et navngivet hul vogtes af facit-vagten
  // (spilUdenSynk), så en glemt kamp stadig melder sig. Får spillet sin
  // provider, bliver den første test rød, til hullet er taget ud af listen.
  it('hvert aktivt kampspil er synket eller et navngivet hul — aldrig ingen af delene', () => {
    const synket = new Set(SYNCED_GAMES.map((g) => g.gameId));
    for (const g of GAMES.filter((x) => x.type === 'football' && x.status !== 'finished')) {
      expect(synket.has(g.id) !== Object.hasOwn(SYNK_HULLER, g.id), `${g.id}: synket XOR hul`).toBe(true);
    }
  });

  it('Håndbold-VM er hullet: ingen synk-evne nogen steder, men vogtet af facit-vagten', () => {
    expect(Object.keys(SYNK_HULLER)).toEqual(['hvm2027']);
    const { aktive } = spilUdenSynk(GAMES, SYNCED_GAMES.map((g) => g.gameId));
    expect(aktive.map((g) => g.id)).toEqual(['hvm2027']);
    const g = GAMES.find((x) => x.id === 'hvm2027');
    expect(g).not.toHaveProperty('sync');
    expect(SYNCED_GAMES.some((x) => x.gameId === 'hvm2027')).toBe(false);
    expect(harResultatSynk(g)).toBe(false);
    expect(harKickoffSynk(g)).toBe(false);
    // Facit forventes — og så er det facit-vagten, ikke sweep'et, der vogter.
    expect(forventerFacit(g)).toBe(true);
  });

  // VENDT BEVIDST (3/12 2026): dame-EM var et hul ved siden af VM 2027 og
  // asserterede FRAVÆR af synk. Nu har det Highlightly — og vagten skifter
  // hånd: sweep'ets strandet-alarm i stedet for facit-vagten, uden et hul.
  // VENDT BEVIDST IGEN (6/12 2026): Sverige–Slovakiet stod åben for tips under
  // kampen, fordi programmets tid var forkert. Ejerens beslutning: kamptiden
  // følger EHF — kickoff-evnen er med, og pulje-deadlinen er tryg (D1b).
  it('Dame-EM er synket med EHF: resultat-, live- og kickoff-evne, ingen kvote, sweep i stedet for facit-vagten', () => {
    const g = GAMES.find((x) => x.id === 'hem2026-damer');
    const s = SYNCED_GAMES.find((x) => x.gameId === 'hem2026-damer');
    // Kildeskiftet 3/12 2026: Highlightly → EHF's ticker. INGEN kvote-post —
    // fetchForSpil giver da almindelig fetch, og sweepKvote springer spillet over.
    expect(s).toEqual({ gameId: 'hem2026-damer', provider: 'ehf', sync: { knockoutFraRunde: 15 } });
    expect(g.sync).toEqual({ provider: 'ehf', knockoutFraRunde: 15 });
    expect(harResultatSynk(g)).toBe(true);
    // Live: providerens hentLive findes, og klientens evne følger med.
    expect(typeof PROVIDERS.ehf.hentLive).toBe('function');
    // Kickoff-synk: providerens hentKickoffs findes, og klientens evne følger med.
    expect(harKickoffSynk(g)).toBe(true);
    expect(typeof PROVIDERS.ehf.hentKickoffs).toBe('function');
    expect(forventerFacit(g)).toBe(true);
    const { aktive } = spilUdenSynk(GAMES, SYNCED_GAMES.map((x) => x.gameId));
    expect(aktive.map((x) => x.id)).not.toContain('hem2026-damer');
    expect(Object.hasOwn(SYNK_HULLER, 'hem2026-damer')).toBe(false);
    // Ingen livescore: ingen live-mål-job og intet kampdetalje-kort.
    expect(s).not.toHaveProperty('livescore');
  });

  it('hver post i SYNCED_GAMES peger på en provider, der findes', () => {
    for (const g of SYNCED_GAMES) {
      expect(PROVIDERS[g.provider], `${g.gameId}: "${g.provider}"`).toBeTruthy();
    }
  });
});

// --- pulselive (Premier League) — mod de RÅ fixtures fra probe-scriptet ----

const fxMatches = require('./testdata/pulselive-matches.json');
const fxStandings = require('./testdata/pulselive-standings.json');

/** fetch-fake, der svarer pr. URL-mønster og logger kaldene. */
function fetchRuter(ruter) {
  const kald = [];
  const fn = async (url, opt) => {
    kald.push({ url, opt });
    const match = ruter.find(([moenster]) => url.includes(moenster));
    if (!match) throw new Error(`uventet URL: ${url}`);
    return { ok: true, status: 200, json: async () => match[1](url) };
  };
  fn.kald = kald;
  return fn;
}

describe('pulselive-provideren', () => {
  const sync = { competitionId: 8, season: 2026 };
  const fuldtid = fxMatches.perPeriod.FullTime[0]; // ægte shape fra API'et
  const foerKamp = fxMatches.perPeriod.PreMatch[0];

  it('henter færdige kampe over ALLE sider og filtrerer ufærdige/ubrugelige fra', async () => {
    const udenScore = { ...fuldtid, matchId: '999', homeTeam: { ...fuldtid.homeTeam, score: null } };
    // DEN FARLIGE: en kamp I GANG har mål på tavlen (finite scorer), men
    // period ≠ FullTime. Blev den til facit, ville pointafregningen fyre midt
    // i kampen — score-filtret alene kan ikke skelne den fra en færdig kamp,
    // KUN period-grenen kan. Mutationen "fjern period-tjekket" overlevede
    // hele suiten, netop fordi ingen fixture-kamp havde den kombination.
    const iGangMedMaal = { ...fuldtid, matchId: '888', period: 'FirstHalf' };
    // Kun ANDEN bogstavering: facit-vagten deler normalisering med live-vejen
    // (plPeriodNorm), så en ren stavemåde-ændring fra kilden ikke kan gøre
    // kampen stum i begge ender på én gang.
    const stavemaade = { ...fuldtid, matchId: '666', period: 'FULLTIME' };
    const fetchFn = fetchRuter([
      ['_next=', () => ({ pagination: { _next: null }, data: [{ ...fuldtid, matchId: '777' }, udenScore, iGangMedMaal, stavemaade] })],
      ['/matches', () => ({ pagination: { _next: 'side2' }, data: [fuldtid, foerKamp] })],
    ]);
    const ud = await PROVIDERS.pulselive.hentFaerdige(sync, fetchFn);
    // Begge sider læst; PreMatch, null-score OG kampen i gang udeladt.
    expect(ud).toEqual([
      { sourceKey: String(fuldtid.matchId), homeGoals: fuldtid.homeTeam.score, awayGoals: fuldtid.awayTeam.score },
      { sourceKey: '777', homeGoals: fuldtid.homeTeam.score, awayGoals: fuldtid.awayTeam.score },
      { sourceKey: '666', homeGoals: fuldtid.homeTeam.score, awayGoals: fuldtid.awayTeam.score },
    ]);
    expect(ud.map((e) => e.sourceKey)).not.toContain('888');
    expect(fetchFn.kald.length).toBe(2);
    // Origin-headeren er adgangsbilletten — uden den svarer API'et 403.
    expect(fetchFn.kald[0].opt.headers.Origin).toBe('https://www.premierleague.com');
  });

  it('en cursor i ring afbrydes af side-loftet — aldrig et halvt facit-billede', async () => {
    const fetchFn = fetchRuter([
      ['/matches', () => ({ pagination: { _next: 'rundt-i-ring' }, data: [] })],
    ]);
    await expect(PROVIDERS.pulselive.hentFaerdige(sync, fetchFn)).rejects.toThrow(/10 sider/);
    expect(fetchFn.kald.length).toBe(10);
  });

  it('henter tabellen fra v5 (sitets eget endpoint) og normaliserer felterne', async () => {
    // Fixturets rækker er præ-sæson (lutter nuller) — dér er en ombytning af
    // won/lost eller en glemt Number() usynlig. Den syntetiske række har et
    // FORSKELLIGT, ikke-nul tal i hvert felt, så enhver forveksling bliver rød.
    const talrig = {
      overall: { position: 5, played: 6, won: 3, drawn: 2, lost: 1, goalsFor: 9, goalsAgainst: 4, points: 11 },
      team: { name: 'Testholdet', abbr: 'TST', id: '99' },
    };
    const fetchFn = fetchRuter([
      ['/standings', () => ({ matchweek: 1, tables: [{ entries: [...fxStandings.entries, talrig] }] })],
    ]);
    const rows = await PROVIDERS.pulselive.hentStandings(sync, fetchFn);
    expect(fetchFn.kald[0].url).toContain('/v5/competitions/8/seasons/2026/standings');
    expect(rows.find((r) => r.teamName === 'Testholdet')).toEqual({
      rank: 5, teamName: 'Testholdet', teamShortName: 'TST',
      points: 11, played: 6, won: 3, draw: 2, lost: 1, gf: 9, ga: 4, rankType: null,
    });
    expect(rows.length).toBe(fxStandings.entries.length + 1);
    // v5 leverer rækkerne USORTERET (fixturet er råt og beviser det) —
    // output SKAL være i rank-orden, ellers deler FootballTable forkert.
    expect(rows.map((r) => r.rank)).toEqual([...rows.map((r) => r.rank)].sort((a, b) => a - b));
    expect(rows.map((r) => r.rank)).not.toEqual(fxStandings.entries.map((e) => e.overall.position).concat(5));
  });

  it('hentLive: period afgør i-gang, oversættes til det lukkede sæt — og hviletilstande holdes helt ude', async () => {
    const iGangAf = (period, matchId, ekstra = {}) => ({
      ...fuldtid, matchId, period, ...ekstra,
    });
    const fetchFn = fetchRuter([
      ['/matches', () => ({
        pagination: { _next: null },
        data: [
          foerKamp, // PreMatch → hverken event eller stadigIGang
          fuldtid, // FullTime → samme (facit-vejen ejer den)
          iGangAf('FirstHalf', '801'),
          iGangAf('HalfTime', '802'),
          iGangAf('SecondHalf', '803'),
          // Ukendt token: SKAL regnes i gang ('ukendt' → blot "DIREKTE") —
          // et nyt ord fra kilden må aldrig kunne blive et falsk slutfløjt.
          // 'Constructor' rammer samtidig prototype-fælden fra superligaens
          // liveStatus: et alm. opslag gav en FUNKTION, ikke null.
          iGangAf('Constructor', '804'),
          // I gang, men uden brugbar stilling: UDE af events, MED i
          // stadigIGang — vores eget score-filter må ikke ligne slutfløjt.
          iGangAf('SecondHalf', '805', { homeTeam: { ...fuldtid.homeTeam, score: null } }),
          // NUMERISK matchId: kilden leverer strenge i praksis, men
          // String()-coercionen er selve garantien for, at Set-nøglen og
          // resolveDocs-opslaget aldrig kan skille ad på typen. Uden denne
          // kamp var mutationen "drop String()" grøn i hele suiten.
          iGangAf('FirstHalf', 806),
          // GIFTIG period: {toString: null} er JSON-nåbart og fik String()
          // til at KASTE — én skæv kamp væltede hele minuttets kørsel for
          // spillet (Security-fund). Skal regnes i gang (aldrig falsk Slut)
          // og vises som 'ukendt', mens de raske kampe kører videre.
          iGangAf({ toString: null }, '807'),
        ],
      })],
    ]);
    const ud = await PROVIDERS.pulselive.hentLive(sync, fetchFn);
    // minut: 97 er fixturets FullTime-clock, som de syntetiske kampe arver
    // via {...fuldtid}; kampuret testes for sig mod ægte captures nedenfor.
    expect(ud.events).toEqual([
      { sourceKey: '801', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'foerste', urMinut: 97, statusRaw: 'FirstHalf' },
      { sourceKey: '802', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'pause', urMinut: 97, statusRaw: 'HalfTime' },
      { sourceKey: '803', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'anden', urMinut: 97, statusRaw: 'SecondHalf' },
      { sourceKey: '804', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'ukendt', urMinut: 97, statusRaw: 'Constructor' },
      { sourceKey: '806', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'foerste', urMinut: 97, statusRaw: 'FirstHalf' },
      { sourceKey: '807', home: fuldtid.homeTeam.score, away: fuldtid.awayTeam.score, status: 'ukendt', urMinut: 97, statusRaw: 'ikke-streng' },
    ]);
    expect([...ud.stadigIGang].sort()).toEqual(['801', '802', '803', '804', '805', '806', '807']);
    expect(ud.stadigIGang.has(806)).toBe(false); // strengen, aldrig tallet
    expect(ud.stadigIGang.has(String(fuldtid.matchId))).toBe(false);
    expect(ud.stadigIGang.has(String(foerKamp.matchId))).toBe(false);
  });

  it('hentLive KASTER på et 200 uden data-liste — fravær er et skrive-signal, ikke "ingen kampe"', async () => {
    // `data.data || []` ville her betyde: hver spillende kamp markeres slut,
    // fordi et afkortet/ændret svar lignede en tom liste. Guarden i
    // plAlleKampe dækker også facit og kickoffs (halvt billede → rød log).
    const fetchFn = fetchRuter([['/matches', () => ({})]]);
    await expect(PROVIDERS.pulselive.hentLive(sync, fetchFn)).rejects.toThrow(/uden data-liste/);
    await expect(PROVIDERS.pulselive.hentFaerdige(sync, fetchFn)).rejects.toThrow(/uden data-liste/);
  });

  it('resolveDocs genfinder kilde-id som suffiks — og læser docIds som engangs-iterator', () => {
    // En generator kan kun løbes igennem ÉN gang — to gennemløb ville give
    // tom anden runde og et tavst tab af alle opslag (kontrakt-kravet).
    function* docIds() { yield 'r1-101'; yield 'r14-2645195'; }
    const map = PROVIDERS.pulselive.resolveDocs(['2645195', '101', '999'], docIds());
    expect([...map.entries()].sort()).toEqual([['101', 'r1-101'], ['2645195', 'r14-2645195']]);
  });
});

describe('syncLiveCore når kilden ikke kan levere live (stadigIGang null)', () => {
  // Kontraktens null-gren er stadig en gren, en fremtidig kilde kan bruge —
  // pulselive leverer nu selv, så grenen bevises med en fake-provider.
  it('markerer ALDRIG slut — en kamp uden livssignal beholder sin stilling', async () => {
    const toTimerSiden = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const kamp = { kickoff: toTimerSiden, live: { home: 1, away: 0, status: 'anden', at: 1 } };
    const db = fakeDb({ 'r1-101': kamp });
    const ud = await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: { ...oversaetter, async hentLive() { return { events: [], stadigIGang: null }; } },
      sync: {},
      fetchFn: async () => { throw new Error('må ikke hente'); },
      nowMs: Date.now(),
      only: [{ id: 'r1-101', data: kamp }],
    });
    expect(ud.sluttet).toBe(0);
    expect(db._docs.get('r1-101').live.status).toBe('anden'); // urørt
  });
});

describe('PL-live hele vejen igennem kernen — den ÆGTE provider, r{runde}-{matchId}-opløsning', () => {
  it('skriver live på det oversatte dokument og markerer den forsvundne kamp slut', async () => {
    const toTimerSiden = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const fuldtid = fxMatches.perPeriod.FullTime[0];
    const spiller = { kickoff: toTimerSiden };
    const forsvundet = { kickoff: toTimerSiden, live: { home: 1, away: 1, status: 'anden', at: 1 } };
    const db = fakeDb({ 'r1-901': spiller, 'r1-902': forsvundet });
    const fetchFn = fetchRuter([
      ['/matches', () => ({
        pagination: { _next: null },
        // 901 spiller (2-0 i første halvleg); 902 er VÆK fra kildens liste.
        data: [{ ...fuldtid, matchId: '901', period: 'FirstHalf', homeTeam: { ...fuldtid.homeTeam, score: 2 }, awayTeam: { ...fuldtid.awayTeam, score: 0 } }],
      })],
    ]);
    const ud = await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: PROVIDERS.pulselive,
      sync: { competitionId: 8, season: 2026 },
      fetchFn,
      nowMs: Date.now(),
      only: [{ id: 'r1-901', data: spiller }, { id: 'r1-902', data: forsvundet }],
    });
    expect(ud.skrevet).toBe(1);
    expect(ud.sluttede).toEqual(['r1-902']);
    expect(db._docs.get('r1-901').live).toMatchObject({ home: 2, away: 0, status: 'foerste' });
    expect(db._docs.get('r1-902').live.status).toBe('slut');
    // Skrivningen rører PRÆCIS live-feltet, og live-objektet har PRÆCIS de
    // fem kendte nøgler — et API-svar med result/homeGoals/status i sig må
    // aldrig kunne smugle andet ind (Security-PoC ophøjet til regression:
    // matchOutcome() udleder facit FRA MÅLENE, så en smuglet homeGoals
    // ville flytte Elo på en halvlegsstilling).
    expect(Object.keys(db._docs.get('r1-901')).sort()).toEqual(['kickoff', 'live']);
    expect(Object.keys(db._docs.get('r1-901').live).sort()).toEqual(['at', 'away', 'home', 'status', 'statusRaw']);
    // Pulsen slog: mindst én hændelse hørte til spillet.
    expect(db._spil.liveHeartbeatAt).toBeTypeOf('number');
  });

  it('en fremmed kamp (uden dokument i spillet) holder ALDRIG pulsen i live', async () => {
    // Kildens liste er hele ligaen. En kamp fra en anden rundes weekend må
    // ikke kunne holde liveHeartbeatAt falsk-frisk for DETTE spil — så slog
    // klientens "forældet"-dæmpning aldrig til på en strandet stilling.
    const fuldtid = fxMatches.perPeriod.FullTime[0];
    const omToTimer = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const ikkeStartet = { kickoff: omToTimer };
    const db = fakeDb({ 'r1-901': ikkeStartet });
    const fetchFn = fetchRuter([
      ['/matches', () => ({
        pagination: { _next: null },
        data: [{ ...fuldtid, matchId: '999999', period: 'SecondHalf' }], // findes ikke i spillet
      })],
    ]);
    const ud = await syncLiveCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: PROVIDERS.pulselive,
      sync: { competitionId: 8, season: 2026 },
      fetchFn,
      nowMs: Date.now(),
      only: [{ id: 'r1-901', data: ikkeStartet }],
    });
    expect(ud.live).toBe(1); // hændelsen SES…
    expect(ud.skrevet).toBe(0); // …men intet dokument rammes…
    expect(db._spil.liveHeartbeatAt).toBeUndefined(); // …og pulsen står stille
  });
});

describe('pulselive.hentKickoffs — den ÆGTE metode, mod de rå fixtures', () => {
  it('konverterer London-tid til UTC og lader manglende tid være null', async () => {
    const foerKamp = fxMatches.perPeriod.PreMatch[0]; // kickoff "2026-08-21 20:00:00" (BST)
    const udenTid = { ...foerKamp, matchId: '555', kickoff: null };
    const fetchFn = fetchRuter([
      ['/matches', () => ({ pagination: { _next: null }, data: [foerKamp, udenTid] })],
    ]);
    const ud = await PROVIDERS.pulselive.hentKickoffs({ competitionId: 8, season: 2026 }, fetchFn);
    expect(ud).toEqual([
      { sourceKey: String(foerKamp.matchId), kickoff: '2026-08-21T19:00:00.000Z' },
      { sourceKey: '555', kickoff: null },
    ]);
  });

  it('en uventet tidszone fra kilden KASTER — en times stille skred er værre end en rød log', async () => {
    const fremmed = { ...fxMatches.perPeriod.PreMatch[0], kickoffTimezoneString: 'America/New_York' };
    const fetchFn = fetchRuter([
      ['/matches', () => ({ pagination: { _next: null }, data: [fremmed] })],
    ]);
    await expect(PROVIDERS.pulselive.hentKickoffs({ competitionId: 8, season: 2026 }, fetchFn))
      .rejects.toThrow(/uventet tidszone/);
  });

  it('kampe uden for spillets runder droppes FØR tolkning — også når de er ulæselige', async () => {
    // En forårskamp (runde 19+) med skrald i tidsfeltet må ikke kunne vælte
    // efterårsspillets daglige kørsel — den er ikke vores at tolke.
    const vores = fxMatches.perPeriod.PreMatch[0]; // matchWeek 1
    const fremmedOgUlaeselig = {
      ...vores, matchId: '777', matchWeek: 19, kickoffTimezoneString: 'America/New_York', kickoff: 'skrald',
    };
    const fetchFn = fetchRuter([
      ['/matches', () => ({ pagination: { _next: null }, data: [vores, fremmedOgUlaeselig] })],
    ]);
    const ud = await PROVIDERS.pulselive.hentKickoffs({ competitionId: 8, season: 2026 }, fetchFn, new Set([1]));
    expect(ud.map((f) => f.sourceKey)).toEqual([String(vores.matchId)]);
  });
});

describe('superliga.hentKickoffs — den ÆGTE metode', () => {
  const sync = { seasonId: 35802 };
  const ev = (round, home, away, startDate) => ({ round, homeName: home, awayName: away, startDate });

  it('henter KUN notstarted og mapper startDate (allerede UTC) uden zone-omregning', async () => {
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [
        ev(5, 'AGF', 'OB', '2026-08-23T12:00:00.000Z'),
        ev(5, 'Viborg FF', 'F.C. København', '2026-08-23T16:00:00.000Z'),
      ] })],
    ]);
    const ud = await PROVIDERS.superliga.hentKickoffs(sync, fetchFn);
    // sourceKey ER dokument-id'et (r{runde}-{slug}-{slug}); startDate står uændret.
    expect(ud).toEqual([
      { sourceKey: 'r5-agf-ob', kickoff: '2026-08-23T12:00:00.000Z' },
      { sourceKey: 'r5-viborgff-fckobenhavn', kickoff: '2026-08-23T16:00:00.000Z' },
    ]);
    // Beviser at vi rammer notstarted-endpointet — ALDRIG finished, så et facit
    // aldrig kan blive flyttet af kickoff-synken.
    expect(fetchFn.kald[0].url).toContain('status=notstarted');
    expect(fetchFn.kald[0].url).not.toContain('status=finished');
  });

  it('manglende startDate giver kickoff:null (den delte kickoffPlan-vagt afgør resten)', async () => {
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [ev(5, 'AGF', 'OB', null)] })],
    ]);
    expect(await PROVIDERS.superliga.hentKickoffs(sync, fetchFn))
      .toEqual([{ sourceKey: 'r5-agf-ob', kickoff: null }]);
  });

  it('en UGYLDIG startDate KASTER med kampens id — en forkert deadline er værre end en rød log', async () => {
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [ev(5, 'AGF', 'OB', 'ikke-en-dato')] })],
    ]);
    await expect(PROVIDERS.superliga.hentKickoffs(sync, fetchFn))
      .rejects.toThrow(/ugyldig startDate.*r5-agf-ob/);
  });

  // EJERENS FUND 6/9 2026: den ægte kilde sender `round` som STRENG ("8"),
  // spillets runder er tal. Attrappen ovenfor gav tal, så suiten var grøn,
  // mens produktionen filtrerede ALT fra og meldte «0 kamptider rettet».
  // Kilde-formen her er kopieret fra et rigtigt svar (6/9 2026) — ikke opfundet.
  it('kildens round er TEKST — kampene i spillets runder (tal) beholdes alligevel, og sourceKey er r8-…', async () => {
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [
        { _id: 'x', eventId: 1, round: '8', startDate: '2026-09-13T12:00:00.000Z', statusType: 'notstarted', statusFull: 'Not started', homeName: 'Lyngby Boldklub', awayName: 'Sønderjyske Fodbold' },
        { _id: 'y', eventId: 2, round: '9', startDate: '2026-09-18T17:00:00.000Z', statusType: 'notstarted', statusFull: 'Not started', homeName: 'AGF', awayName: 'OB' },
        { _id: 'z', eventId: 3, round: 'finale', startDate: 'skrald', statusType: 'notstarted', statusFull: 'Not started', homeName: 'X', awayName: 'Y' },
      ] })],
    ]);
    const ud = await PROVIDERS.superliga.hentKickoffs(sync, fetchFn, new Set([7, 8]));
    expect(ud).toEqual([{ sourceKey: 'r8-lyngbyboldklub-sonderjyskefodbold', kickoff: '2026-09-13T12:00:00.000Z' }]);
    // Uden runde-filter: begge læsbare runder med — og 'finale' (ulæselig runde) falder fra.
    const alle = await PROVIDERS.superliga.hentKickoffs(sync, fetchFn);
    expect(alle.map((u) => u.sourceKey)).toEqual(['r8-lyngbyboldklub-sonderjyskefodbold', 'r9-agf-ob']);
  });

  it('sourceKey bygges af det NORMALISEREDE tal — "08" og " 8" giver r8-…, ikke r08-… (Test Managers mutation)', async () => {
    // matchDocId(e.round) ville tilfældigt give samme id for "8" som for 8 —
    // og glide tavst væk for "08". Bind koden til e.runde.
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [
        { round: '08', startDate: '2026-09-13T12:00:00.000Z', homeName: 'AGF', awayName: 'OB' },
        { round: ' 8', startDate: '2026-09-13T14:00:00.000Z', homeName: 'Randers FC', awayName: 'OB' },
      ] })],
    ]);
    const ud = await PROVIDERS.superliga.hentKickoffs(sync, fetchFn, new Set([8]));
    expect(ud.map((u) => u.sourceKey)).toEqual(['r8-agf-ob', 'r8-randersfc-ob']);
  });

  it('rundeTal: "8" → 8, 8 → 8, "", null og "finale" → NaN (matcher aldrig et spils runder)', () => {
    expect(rundeTal('8')).toBe(8);
    expect(rundeTal(8)).toBe(8);
    for (const x of ['', null, undefined, 'finale']) expect(Number.isNaN(rundeTal(x))).toBe(true);
  });

  it('kampe uden for spillets runder droppes FØR tolkning — også når tiden er ulæselig', async () => {
    // En kamp i en runde, spillet ikke har, med skrald i tidsfeltet må ikke
    // kunne vælte kørslen — den er ikke vores at tolke.
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [
        ev(5, 'AGF', 'OB', '2026-08-23T12:00:00.000Z'),
        ev(99, 'X', 'Y', 'skrald'),
      ] })],
    ]);
    const ud = await PROVIDERS.superliga.hentKickoffs(sync, fetchFn, new Set([5]));
    expect(ud.map((f) => f.sourceKey)).toEqual(['r5-agf-ob']);
  });

  it('HTTP-fejl KASTER (intet skrives)', async () => {
    const fetchFn = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(PROVIDERS.superliga.hentKickoffs(sync, fetchFn)).rejects.toThrow(/kickoffs HTTP 503/);
  });

  it('et 200 uden events-liste KASTER — {} må ikke tolkes som "nul kickoffs"', async () => {
    const fetchFn = fetchRuter([['status=notstarted', () => ({})]]);
    await expect(PROVIDERS.superliga.hentKickoffs(sync, fetchFn)).rejects.toThrow(/uden events-liste/);
  });
});

describe('syncKickoffsCore', () => {
  const NU = Date.parse('2026-08-01T12:00:00Z');
  const langtUde = '2026-08-21T19:00:00Z'; // 20 dage ude — ingen alarm
  const provider = (fixtures) => ({
    resolveDocs: PROVIDERS.pulselive.resolveDocs, // det ægte suffiks-opslag
    async hentKickoffs() { return fixtures; },
  });
  const kamp = (ms, result) => ({ kickoff: new Date(ms), ...(result ? { result } : {}) });

  it('retter KUN kickoff (+stempel) på ændrede, urørte kampe — aldrig round eller andet', async () => {
    const db = fakeDb({
      'r1-101': kamp(Date.parse('2026-08-21T18:00:00Z')), // flyttes
      'r1-102': kamp(Date.parse(langtUde)), // uændret
      'r1-103': kamp(Date.parse('2026-08-01T10:00:00Z'), '1'), // spillet
    });
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: provider([
        { sourceKey: '101', kickoff: langtUde },
        { sourceKey: '102', kickoff: langtUde },
        { sourceKey: '103', kickoff: '2026-08-01T11:00:00Z' },
        { sourceKey: '999', kickoff: langtUde }, // aldrig seedet → alarm
      ]),
      sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
    });
    expect(ud.aendringer.map((a) => a.id)).toEqual(['r1-101']);
    expect(ud.spillet).toBe(1);
    expect(ud.mangler).toEqual(['999']);
    expect(ud.snart).toEqual([]);
    // INVARIANTEN: skrivningen rører PRÆCIS kickoff + stempel — aldrig round.
    const skrevet = db._docs.get('r1-101');
    expect(skrevet.kickoff.getTime()).toBe(Date.parse(langtUde));
    expect(Object.keys(skrevet).sort()).toEqual(['kickoff', 'kickoffSyncedAt']);
    // …og med UPDATE, aldrig set: set kan oprette kampe, update kan ikke.
    // fakeDb'ens eksistens-vagt fanger det kun for MANGLENDE dokumenter —
    // metode-sporet fanger det også, når alle dokumenter findes.
    expect(db._metoder).toEqual(['update']);
    // Den spillede kamp står urørt.
    expect(db._docs.get('r1-103').kickoff.getTime()).toBe(Date.parse('2026-08-01T10:00:00Z'));
  });

  it('END-TO-END med den ÆGTE superliga-provider: en flyttet kamp skrives gennem kernen', async () => {
    // Beviser hele kæden — superliga.hentKickoffs → resolveDocs → kickoffPlan →
    // skrivning — med den RIGTIGE provider, ikke en fake. Fanger et fremtidigt
    // slug-mismatch mellem hentKickoffs og resolveDocs (begge bygger doc-id'et
    // via matchDocId; her køres de FOR FØRSTE GANG sammen).
    const gammel = Date.parse('2026-08-21T17:00:00Z'); // vores forkerte tid
    const rigtig = '2026-08-23T12:00:00.000Z';         // kildens rettede tid
    const db = fakeDb({ 'r5-agf-ob': { kickoff: new Date(gammel), round: 5 } });
    // Kildens ÆGTE form: round som STRENG. Med `round: 5` (tal) her var testen
    // grøn, mens produktionen filtrerede alt fra (ejerens fund 6/9 2026).
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [
        { round: '5', homeName: 'AGF', awayName: 'OB', startDate: rigtig, statusType: 'notstarted', statusFull: 'Not started' },
      ] })],
    ]);
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'superliga2627', provider: PROVIDERS.superliga,
      sync: { seasonId: 35802 }, fetchFn, nowMs: NU, dryRun: false,
    });
    expect(ud.aendringer.map((a) => a.id)).toEqual(['r5-agf-ob']);
    const skrevet = db._docs.get('r5-agf-ob');
    expect(skrevet.kickoff.getTime()).toBe(Date.parse(rigtig));
    // Kun kickoff + stempel — round og alt andet urørt (invarianten fra oven).
    expect(Object.keys(skrevet).sort()).toEqual(['kickoff', 'kickoffSyncedAt', 'round']);
    expect(db._metoder).toEqual(['update']);
  });

  it('spillets egen runde som STRENG i dokumentet knækker heller ikke filtret (Security: begge operander normaliseres)', async () => {
    const gammel = Date.parse('2026-08-21T17:00:00Z');
    const rigtig = '2026-08-23T12:00:00.000Z';
    const db = fakeDb({ 'r5-agf-ob': { kickoff: new Date(gammel), round: '5' } });
    const fetchFn = fetchRuter([
      ['status=notstarted', () => ({ events: [{ round: '5', homeName: 'AGF', awayName: 'OB', startDate: rigtig }] })],
    ]);
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'superliga2627', provider: PROVIDERS.superliga,
      sync: { seasonId: 35802 }, fetchFn, nowMs: NU, dryRun: false,
    });
    expect(ud.aendringer.map((a) => a.id)).toEqual(['r5-agf-ob']);
  });

  it('TØR-KØRSEL er default og fejler lukket: kun eksplicit false skriver', async () => {
    const foer = Date.parse('2026-08-21T18:00:00Z');
    const db = fakeDb({ 'r1-101': kamp(foer) });
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'pl-test', provider: provider([{ sourceKey: '101', kickoff: langtUde }]),
      sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: 'nej-tak', // tastefejl → tørkører
    });
    expect(ud.dryRun).toBe(true);
    expect(ud.aendringer.length).toBe(1); // planen VISES…
    expect(db._docs.get('r1-101').kickoff.getTime()).toBe(foer); // …men intet skrives
  });

  it('en ny tid under 48 timer ude udløser alarmen — ændringen gennemføres stadig', async () => {
    const omEtDoegn = '2026-08-02T12:00:00Z';
    const db = fakeDb({ 'r1-101': kamp(Date.parse('2026-08-03T12:00:00Z')) });
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'pl-test', provider: provider([{ sourceKey: '101', kickoff: omEtDoegn }]),
      sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
    });
    expect(ud.snart).toEqual(['r1-101']);
    expect(db._docs.get('r1-101').kickoff.getTime()).toBe(Date.parse(omEtDoegn));
  });

  it('GENÅBNER ALDRIG en lukket kamp: passeret kickoff → fremtid afvises og logges', async () => {
    // Security-fund bevist mod regel-emulatoren: request.time < kickoff ville
    // blive sand igen, og tips kunne OPRETTES på en kamp i gang — efter at
    // alles tips har været synlige. Rutinekørslen skal nægte.
    const passeret = Date.parse('2026-08-01T10:00:00Z'); // 2 timer FØR nowMs
    const db = fakeDb({
      'r1-101': kamp(passeret), // i gang, intet facit endnu
      'r1-102': kamp(Date.parse('2026-08-21T18:00:00Z')), // almindelig flytning
    });
    const ud = await syncKickoffsCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: provider([
        { sourceKey: '101', kickoff: '2026-08-12T19:00:00Z' }, // genåbning!
        { sourceKey: '102', kickoff: langtUde },
      ]),
      sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
    });
    expect(ud.genaabninger).toEqual(['r1-101']);
    expect(ud.aendringer.map((a) => a.id)).toEqual(['r1-102']); // den uskyldige skrives
    expect(db._docs.get('r1-101').kickoff.getTime()).toBe(passeret); // urørt
    expect(db._docs.get('r1-102').kickoff.getTime()).toBe(Date.parse(langtUde));
  });

  it('sender SPILLETS runder til provideren, så kilden filtreres før tolkning', async () => {
    // Uden filteret drukner mangler-alarmen i 200 forårskampe, spillet ikke
    // har — og den ene ægte manglende kamp bliver usynlig.
    let modtagetRunder = null;
    let modtagetKampe = null;
    let modtagetNu = null;
    const db = fakeDb({ 'r1-101': { kickoff: new Date(langtUde), round: 1 }, 'r2-102': { kickoff: new Date(langtUde), round: 2 } });
    await syncKickoffsCore(db, FieldValue, {
      gameId: 'pl-test',
      provider: {
        resolveDocs: PROVIDERS.pulselive.resolveDocs,
        async hentKickoffs(sync, fetchFn, runder, kampe, nowMs) {
          modtagetRunder = runder; modtagetKampe = kampe; modtagetNu = nowMs; return [];
        },
      },
      sync: {}, fetchFn: fetchEksploderer, nowMs: NU,
    });
    expect([...modtagetRunder].sort()).toEqual([1, 2]);
    // D1a (6/12 2026): kampene ([{id, data}]) og nowMs går med — EHF spørger
    // pr. dokument og har intet sæson-kald.
    expect(modtagetKampe.map((k) => k.id).sort()).toEqual(['r1-101', 'r2-102']);
    expect(modtagetKampe.find((k) => k.id === 'r2-102').data.round).toBe(2);
    expect(modtagetNu).toBe(NU);
  });

  it('en provider UDEN hentKickoffs springes over (understoettet:false, uden at hente)', async () => {
    // Superligaen HAR nu hentKickoffs (den synkes), så grenen bevises med en
    // provider uden metoden. fetchEksploderer beviser, at der ikke hentes.
    const udenKickoffs = { resolveDocs: PROVIDERS.superliga.resolveDocs };
    const ud = await syncKickoffsCore(fakeDb({}), FieldValue, {
      gameId: 'x', provider: udenKickoffs, sync: {}, fetchFn: fetchEksploderer,
    });
    expect(ud).toEqual({ understoettet: false });
  });

  // Pulje-deadline UDLEDT af en runde (#8): puljeLockAt = tidligste kickoff i
  // game.puljeLockRound, opdateret hver synk, så den følger kamptiderne.
  describe('runde-udledt pulje-deadline (puljeLockRound)', () => {
    const r3a = Date.parse('2026-09-12T18:30:00Z');
    const r3b = Date.parse('2026-09-11T16:00:00Z'); // TIDLIGST i runde 3

    it('sætter puljeLockAt = tidligste kickoff i runden (og kun for spil MED puljeLockRound)', async () => {
      const db = fakeDb({
        'r2-1': { kickoff: new Date(Date.parse('2026-09-05T18:00:00Z')), round: 2 },
        'r3-1': { kickoff: new Date(r3a), round: 3 },
        'r3-2': { kickoff: new Date(r3b), round: 3 }, // tidligst
        'r4-1': { kickoff: new Date(Date.parse('2026-09-20T18:00:00Z')), round: 4 },
      }, { puljeLockRound: 3 });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: Date.parse('2026-08-20T12:00:00Z'), dryRun: false,
      });
      expect(ud.puljeLock).toMatchObject({ tilMs: r3b, runde: 3 });
      expect(ud.puljeLockStatus).toBe('flyttet');
      expect(db._spil.puljeLockAt.getTime()).toBe(r3b); // runde 4 og 2 tæller ikke
    });

    it('følger en FLYTNING: rykkes runde 3-kampen, følger deadlinen med', async () => {
      const nyereR3b = Date.parse('2026-09-13T16:00:00Z'); // flyttet SENERE end r3a
      const db = fakeDb({
        'r3-1': { kickoff: new Date(r3a), round: 3 },
        'r3-2': { kickoff: new Date(r3b), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(r3b) });
      // Kilden flytter r3-2 (sourceKey 2) til efter r3a → r3a bliver tidligst.
      await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl',
        provider: provider([{ sourceKey: '2', kickoff: new Date(nyereR3b).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer,
        nowMs: Date.parse('2026-08-20T12:00:00Z'), dryRun: false,
      });
      expect(db._spil.puljeLockAt.getTime()).toBe(r3a); // nu tidligst
    });

    it('GENÅBNINGS-FORBUD: en passeret deadline skubbes ALDRIG ud i fremtiden', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z'); // efter r3b (11/9), før r3a (12/9 18:30)
      const db = fakeDb({
        'r3-2': { kickoff: new Date(r3b), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(r3b) }); // deadline PASSERET
      // Kilden flytter r3-2 frem til fremtiden → ville genåbne puljen.
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl',
        provider: provider([{ sourceKey: '2', kickoff: '2026-09-20T18:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLock).toBeNull(); // afvist
      expect(db._spil.puljeLockAt.getTime()).toBe(r3b); // urørt — puljen forbliver lukket
    });

    // TM-hul: testen ovenfor rammer det ÆLDRE kickoff-forbud (r3-2's egen
    // kickoff må ikke flyttes til fremtiden), så kampen aldrig når `skrives`
    // og nyMs === nuMs — puljeLock-vagten (!genaabner) blev aldrig DEN, der
    // afgjorde. Her flyttes INGEN kickoff (provider([])): puljeLockAt er en
    // FORÆLDET, passeret dato (fx efter admin har rykket puljeLockRound til en
    // ny runde), mens rundens kampe I FORVEJEN ligger i fremtiden. Fjernes
    // `!genaabner` fra skrivnings-if'et, skubbes deadlinen frem og puljen
    // genåbnes — denne test bliver rød af netop den mutation.
    it('GENÅBNINGS-FORBUD reelt øvet: en forældet passeret puljeLockAt afvises, selv når rundens kampe I FORVEJEN er fremtidige (ingen kickoff flyttes)', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const foraeldet = Date.parse('2026-09-01T00:00:00Z'); // PASSERET, ikke nogen kamps kickoff
      const r3fremtid = Date.parse('2026-09-19T16:00:00Z'); // rundens tidligste, i FREMTIDEN
      const db = fakeDb({
        'r3-1': { kickoff: new Date(Date.parse('2026-09-20T18:00:00Z')), round: 3 },
        'r3-2': { kickoff: new Date(r3fremtid), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(foraeldet) });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLock).toBeNull();
      expect(ud.puljeLockAfvist).toMatchObject({ fraMs: foraeldet, tilMs: r3fremtid, runde: 3 });
      expect(db._spil.puljeLockAt.getTime()).toBe(foraeldet); // urørt — forbliver eksponeret/lukket
    });

    // VENDT BEVIDST 6/12 2026 (D1b): før blev en forældet, PASSERET deadline
    // rettet til rundens (også passerede) tidligste kickoff — en uanmeldt
    // omskrivning af historikken, der brød løftet i admin-guide/drift.md/
    // Spil-tidsplan («flyttes ikke, når den er passeret»), og som ville have
    // ramt dame-EM's håndsatte deadline den første morgen. Nu FRYSES en sat og
    // passeret deadline. Testen dækker også det, den dækkede før (TM-mutation
    // 2: `nyMs > nowMs` fjernet fra genaabner): så ville denne LOVLIGE
    // tilstand blive meldt som afvist genåbning med kvittering hver morgen —
    // derfor puljeLockAfvist === null (QC bør 2).
    it('to PASSEREDE deadlines: en sat og passeret puljeLockAt FRYSES — hverken skrevet eller meldt som genåbning', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const foraeldet = Date.parse('2026-09-01T00:00:00Z'); // passeret
      const r3passeret = Date.parse('2026-09-05T16:00:00Z'); // rundens tidligste, OGSÅ passeret
      const db = fakeDb({
        'r3-1': { kickoff: new Date(r3passeret), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(foraeldet) });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLock).toBeNull();
      expect(ud.puljeLockAfvist).toBeNull();
      expect(ud.puljeLockStatus).toBe('frosset');
      expect(db._spil.puljeLockAt.getTime()).toBe(foraeldet); // urørt
    });

    // QC bør 3: en IKKE-ENDELIG værdi (null) er ikke en deadline, nogen kan
    // stå på — den heles stadig, når den nye værdi OGSÅ er passeret (så
    // eksponeres intet nyt). Uden det ville rykkeren (locked) og recap'en
    // aldrig læse puljetips. Fremtidig ny værdi afvises stadig (HÆRDNING nedenfor).
    it('null-deadline + passeret runde-tid: heles (skrives) — status flyttet', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const r3passeret = Date.parse('2026-09-05T16:00:00Z');
      const db = fakeDb({
        'r3-1': { kickoff: new Date(r3passeret), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: null });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLockStatus).toBe('flyttet');
      // eksponerer: false — en null-deadline var eksponeret i forvejen; helingen
      // viser intet nyt.
      expect(ud.puljeLock).toEqual({ fraMs: null, tilMs: r3passeret, runde: 3, eksponerer: false });
      expect(ud.puljeLockAfvist).toBeNull();
      expect(db._spil.puljeLockAt.getTime()).toBe(r3passeret);
    });

    // D1b's grænse: en passeret deadline fryses, også når en kamp i runden
    // FLYTTES (kickoff-synken ændrer en tid) — og en FREMTIDIG (ikke
    // eksponeret) deadline følger stadig med.
    it('puljeLockStatus: uaendret, ingenKampe og afvist siges eksplicit (fladen gætter ikke af et null)', async () => {
      const NU = Date.parse('2026-08-20T12:00:00Z');
      // uaendret: deadlinen står allerede på rundens tidligste.
      let db = fakeDb({ 'r3-2': { kickoff: new Date(r3b), round: 3 } }, { puljeLockRound: 3, puljeLockAt: new Date(r3b) });
      let ud = await syncKickoffsCore(db, FieldValue, { gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false });
      expect(ud.puljeLockStatus).toBe('uaendret');
      expect(ud.puljeLock).toBeNull();
      // ingenKampe: runden har ingen kampe med kickoff.
      db = fakeDb({ 'r2-1': { kickoff: new Date(r3b), round: 2 } }, { puljeLockRound: 3 });
      ud = await syncKickoffsCore(db, FieldValue, { gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false });
      expect(ud.puljeLockStatus).toBe('ingenKampe');
      expect(db._spil.puljeLockAt).toBeUndefined();
      // afvist: eksponeret deadline, fremtidig runde-tid.
      db = fakeDb({ 'r3-2': { kickoff: new Date(r3b), round: 3 } }, { puljeLockRound: 3, puljeLockAt: new Date(NU - 1000) });
      ud = await syncKickoffsCore(db, FieldValue, { gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false });
      expect(ud.puljeLockStatus).toBe('afvist');
      expect(ud.puljeLockAfvist).toMatchObject({ tilMs: r3b, runde: 3 });
      // Intet puljeLockRound: ingen status.
      db = fakeDb({ 'r3-2': { kickoff: new Date(r3b), round: 3 } }, {});
      ud = await syncKickoffsCore(db, FieldValue, { gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false });
      expect(ud.puljeLockStatus).toBeNull();
    });

    // TM-hul (mutation 3): grænsen skal være `<=`, ikke `<`. Præcis PÅ now er
    // tips netop blevet eksponeret (rules: request.time < puljeLockAt er falsk),
    // så at skubbe frem ville genåbne. `<` ville lade netop det sekund slippe.
    it('grænse: en deadline PRÆCIS på now regnes passeret (<=), så en fremtidig runde-tid afvises', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const r3fremtid = Date.parse('2026-09-19T16:00:00Z');
      const db = fakeDb({
        'r3-1': { kickoff: new Date(r3fremtid), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(NU) }); // deadline == now
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLock).toBeNull();
      expect(db._spil.puljeLockAt.getTime()).toBe(NU); // urørt
    });

    // TM: `nyMs > now` → `>=` overlevede. En ny runde-tid PRÆCIS på now er
    // passeret (rules: request.time < puljeLockAt er falsk) — den genåbner intet,
    // så en passeret deadline fryses, ikke afvises som genåbning.
    it('grænse: en ny runde-tid PRÆCIS på now genåbner ikke — passeret deadline fryses', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const db = fakeDb({
        'r3-1': { kickoff: new Date(NU), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: new Date(NU - 60 * 60 * 1000) });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLockStatus).toBe('frosset');
      expect(ud.puljeLockAfvist).toBeNull();
      expect(db._spil.puljeLockAt.getTime()).toBe(NU - 60 * 60 * 1000);
    });

    // Security «kan»: en FREMTIDIG deadline, der flyttes ind i fortiden, viser
    // alles pulje-tips straks — fladen skal kunne sige det (eksponerer).
    it('eksponerer: en fremtidig deadline flyttet til en passeret runde-tid siges; en fremtidig til fremtidig gør ikke', async () => {
      const NU = Date.parse('2026-09-12T12:00:00Z');
      const passeret = NU - 60 * 60 * 1000;
      const db = fakeDb({ 'r3-1': { kickoff: new Date(passeret), round: 3 } },
        { puljeLockRound: 3, puljeLockAt: new Date(NU + 24 * 60 * 60 * 1000) });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: true,
      });
      expect(ud.puljeLockStatus).toBe('flyttet');
      expect(ud.puljeLock).toMatchObject({ tilMs: passeret, eksponerer: true });
      const db2 = fakeDb({ 'r3-1': { kickoff: new Date(NU + 60 * 60 * 1000), round: 3 } },
        { puljeLockRound: 3, puljeLockAt: new Date(NU + 24 * 60 * 60 * 1000) });
      const ud2 = await syncKickoffsCore(db2, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: true,
      });
      expect(ud2.puljeLock).toMatchObject({ eksponerer: false });
    });

    // Security-hærdning: `nuMs != null` fangede IKKE NaN, så en puljeLockAt sat
    // til null (som rules eksponerer — `is undefined` er falsk for null) slap
    // forbi genaabner og kunne skubbes ud i fremtiden. Number.isFinite lukker
    // hullet. Rød mod den GAMLE `nuMs != null`, grøn mod den hærdede kode.
    it('HÆRDNING: en puljeLockAt sat til null (eksponeret) skubbes ikke ud i fremtiden', async () => {
      const NU = Date.parse('2026-09-12T00:00:00Z');
      const r3fremtid = Date.parse('2026-09-19T16:00:00Z');
      const db = fakeDb({
        'r3-1': { kickoff: new Date(r3fremtid), round: 3 },
      }, { puljeLockRound: 3, puljeLockAt: null });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: NU, dryRun: false,
      });
      expect(ud.puljeLock).toBeNull();         // afvist — ikke genåbnet
      expect(db._spil.puljeLockAt).toBeNull(); // urørt (stadig null)
    });

    it('et spil UDEN puljeLockRound (Superligaens faste dato) røres aldrig', async () => {
      const fast = new Date(Date.parse('2027-01-01T00:00:00Z'));
      const db = fakeDb({ 'r3-1': { kickoff: new Date(r3a), round: 3 } }, { puljeLockAt: fast });
      await syncKickoffsCore(db, FieldValue, {
        gameId: 'sl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: Date.parse('2026-08-20T12:00:00Z'), dryRun: false,
      });
      expect(db._spil.puljeLockAt.getTime()).toBe(fast.getTime()); // uændret
    });

    it('dryRun beregner men skriver ikke', async () => {
      const db = fakeDb({ 'r3-2': { kickoff: new Date(r3b), round: 3 } }, { puljeLockRound: 3 });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: provider([]), sync: {}, fetchFn: fetchEksploderer,
        nowMs: Date.parse('2026-08-20T12:00:00Z'), dryRun: true,
      });
      expect(ud.puljeLock).toMatchObject({ tilMs: r3b });
      expect(db._spil.puljeLockAt).toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------
// Kickoff-synkens vagter fra 6/12 2026 (dame-EM fra EHF): fortid (QC B1),
// runde = dato (D1c), ikke tjekket (QC B2) og den testbare drift-melding.
// ---------------------------------------------------------------------------
describe('syncKickoffsCore — vagterne fra 6/12 2026', () => {
  // Identitets-opslag (sourceKey ER dokument-id'et), som EHF.
  const kilde = (fixtures) => ({
    resolveDocs: PROVIDERS.ehf.resolveDocs,
    async hentKickoffs() { return fixtures; },
  });
  const EM = GAMES.find((g) => g.id === 'hem2026-damer');
  const MIN = 60 * 1000;
  const TIME = 60 * MIN;

  describe('fortid (QC B1): den SKEMALAGTE kørsel flytter aldrig en fremtidig kamp ind i fortiden', () => {
    // 6/12 06:10 dansk tid. Kampen står til 20:30 dansk; kilden siger 05:30.
    const NU = Date.parse('2026-12-06T05:10:00Z');
    const fra = Date.parse('2026-12-06T19:30:00Z');

    it('afvist uden tilladFortid: står i fortid, ikke i aendringer/snart — dokumentet er urørt', async () => {
      const til = Date.parse('2026-12-06T04:30:00Z');
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: new Date(til).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.fortid).toEqual([{ id: 'r4-swe-svk', fraMs: fra, tilMs: til }]);
      expect(ud.aendringer).toEqual([]);
      expect(ud.snart).toEqual([]);
      expect(ud.genaabninger).toEqual([]);
      expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(fra);
    });

    it('den MANUELLE knap må flytte de id\'er, tør-kørslen viste — fortidTilladt, og i snart (48t-alarmen)', async () => {
      const til = Date.parse('2026-12-06T04:30:00Z');
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: new Date(til).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false, tilladFortid: ['r4-swe-svk'],
      });
      expect(ud.fortid).toEqual([]);
      expect(ud.fortidTilladt).toEqual([{ id: 'r4-swe-svk', fraMs: fra, tilMs: til }]);
      expect(ud.aendringer).toEqual([{ id: 'r4-swe-svk', fraMs: fra, tilMs: til }]);
      expect(ud.snart).toEqual(['r4-swe-svk']);
      expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(til);
    });

    // Security «bør» (6/12 2026): «Skriv» henter frisk. En kamp, kilden FØRST
    // flytter ind i fortiden efter tør-kørslen, har intet menneske set — den
    // afvises, mens den viste flyttes. Før åbnede et blankt `true` for begge.
    it('KUN de viste id\'er: en ny fortids-flytning ved «Skriv» afvises, den viste flyttes', async () => {
      const til = Date.parse('2026-12-06T04:30:00Z');
      const db = fakeDb({
        'r4-swe-svk': { kickoff: new Date(fra), round: 4 },
        'r4-den-esp': { kickoff: new Date(fra), round: 4 },
      });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em',
        provider: kilde([
          { sourceKey: 'r4-swe-svk', kickoff: new Date(til).toISOString() },
          { sourceKey: 'r4-den-esp', kickoff: new Date(til).toISOString() },
        ]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false, tilladFortid: ['r4-swe-svk'],
      });
      expect(ud.fortid.map((a) => a.id)).toEqual(['r4-den-esp']);
      expect(ud.fortidTilladt.map((a) => a.id)).toEqual(['r4-swe-svk']);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-swe-svk']);
      expect(db._docs.get('r4-den-esp').kickoff.getTime()).toBe(fra);
    });

    it('kun en LISTE af id\'er åbner: true, en streng, et objekt eller et ikke-streng-id gør ikke', async () => {
      for (const tilladFortid of [true, 'ja', 'r4-swe-svk', { 'r4-swe-svk': true }, [{ id: 'r4-swe-svk' }], [null]]) {
        const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } });
        const ud = await syncKickoffsCore(db, FieldValue, {
          gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-06T04:30:00Z' }]),
          sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false, tilladFortid,
        });
        expect(ud.fortid.map((a) => a.id)).toEqual(['r4-swe-svk']);
        expect(ud.fortidTilladt).toEqual([]);
        expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(fra);
      }
    });

    it(`margenen er bogstavelig: præcis nu + ${10} min afvises, ét ms mere er tilladt (med 48t-alarm)`, async () => {
      const db = fakeDb({
        'r4-a-b': { kickoff: new Date(fra), round: 4 },
        'r4-c-d': { kickoff: new Date(fra), round: 4 },
      });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em',
        provider: kilde([
          { sourceKey: 'r4-a-b', kickoff: new Date(NU + 10 * MIN).toISOString() },
          { sourceKey: 'r4-c-d', kickoff: new Date(NU + 10 * MIN + 1).toISOString() },
        ]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.fortid.map((a) => a.id)).toEqual(['r4-a-b']);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-c-d']);
      expect(ud.snart).toEqual(['r4-c-d']);
    });

    it('en kamp, der ALLEREDE er passeret (fortid → fortid), rettes stadig — den er lukket i forvejen', async () => {
      const passeret = NU - 2 * TIME;
      const til = NU - 1 * TIME;
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(passeret), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: new Date(til).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.fortid).toEqual([]);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-swe-svk']);
      expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(til);
    });

    it('en almindelig fremrykning langt ude er ikke fortid', async () => {
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-06T14:30:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.fortid).toEqual([]);
      expect(ud.aendringer.map((a) => a.tilMs)).toEqual([Date.parse('2026-12-06T14:30:00Z')]);
    });

    // TM: grenen `fraMs == null` var udækket — `(fraMs != null && fraMs > now)`
    // overlevede, og så kunne natjobbet give en kamp UDEN tid en passeret tid.
    it('et dokument UDEN kickoff får ikke en passeret tid i den skemalagte kørsel', async () => {
      const db = fakeDb({ 'r4-swe-svk': { kickoff: null, round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-06T04:30:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.fortid).toEqual([{ id: 'r4-swe-svk', fraMs: null, tilMs: Date.parse('2026-12-06T04:30:00Z') }]);
      expect(ud.aendringer).toEqual([]);
      expect(db._docs.get('r4-swe-svk').kickoff).toBeNull();
    });
  });

  // Security «kan» (6/12 2026): nowMs fastsættes, FØR kilden spørges, og en
  // EHF-kørsel kan vente op til 300 s. En kamp, der går i gang inden for
  // margenen, kan være passeret ved skrivningen — en udsættelse ville genåbne den.
  describe('genåbning med margen: en kamp under 10 min ude må ikke udsættes ad synken', () => {
    const NU = Date.parse('2026-12-06T13:00:00Z');
    it('fra nu + 10 min til senere → genåbning (afvist, også fra knappen); nu + 10 min + 1 ms → rettes', async () => {
      const db = fakeDb({
        'r4-a-b': { kickoff: new Date(NU + 10 * MIN), round: 4 },
        'r4-c-d': { kickoff: new Date(NU + 10 * MIN + 1), round: 4 },
      });
      const senere = new Date(NU + 3 * TIME).toISOString();
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em',
        provider: kilde([{ sourceKey: 'r4-a-b', kickoff: senere }, { sourceKey: 'r4-c-d', kickoff: senere }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false, tilladFortid: ['r4-a-b', 'r4-c-d'],
      });
      expect(ud.genaabninger).toEqual(['r4-a-b']);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-c-d']);
      expect(db._docs.get('r4-a-b').kickoff.getTime()).toBe(NU + 10 * MIN);
    });
    it('en kamp inden for margenen, der rykkes FREM, er ikke en genåbning — den er fortid', async () => {
      const db = fakeDb({ 'r4-a-b': { kickoff: new Date(NU + 5 * MIN), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-a-b', kickoff: new Date(NU + 2 * MIN).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.genaabninger).toEqual([]);
      expect(ud.fortid.map((a) => a.id)).toEqual(['r4-a-b']);
    });
  });

  describe('runde = dato (D1c): en kamp kan ikke skifte dag-runde ad synken — spejler retKickoffCore', () => {
    const NU = Date.parse('2026-12-05T05:10:00Z');
    const fra = Date.parse('2026-12-06T19:30:00Z'); // runde 4 = 6/12

    it('over midnat i DANSK tid (23:30Z = 7/12 00:30) → forkertRunde; dokumentet urørt', async () => {
      // 23:30Z er stadig 6/12 i UTC — en UTC-dato ville lade den slippe (M3b).
      const til = Date.parse('2026-12-06T23:30:00Z');
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } }, { ...EM });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: new Date(til).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.faseKalender).toBe(true);
      expect(ud.forkertRunde).toEqual([{
        id: 'r4-swe-svk', fraMs: fra, tilMs: til, runde: 4, nyRunde: 5,
        etiket: 'Indledende runde · dag 4', nyEtiket: 'Indledende runde · dag 5',
      }]);
      expect(ud.aendringer).toEqual([]);
      expect(ud.snart).toEqual([]);
      expect(db._docs.get('r4-swe-svk').kickoff.getTime()).toBe(fra);
    });

    it('en dato uden spilledag (hviledag 17/12) → forkertRunde med nyRunde null', async () => {
      const db = fakeDb({ 'r14-a-b': { kickoff: new Date(Date.parse('2026-12-16T19:30:00Z')), round: 14 } }, { ...EM });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r14-a-b', kickoff: '2026-12-17T17:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.forkertRunde).toMatchObject([{ id: 'r14-a-b', runde: 14, nyRunde: null, nyEtiket: null }]);
    });

    it('samme danske dato tjekkes IKKE — en kamp, der i forvejen står skævt, kan stadig få sin tid rettet', async () => {
      // Dokumentet står på 7/12 (runde 5's dato), men er en runde 4-kamp. Kilden
      // flytter den en time på SAMME dato: retKickoffCore ville tillade det.
      const skaev = Date.parse('2026-12-07T17:00:00Z');
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(skaev), round: 4 } }, { ...EM });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-07T18:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.forkertRunde).toEqual([]);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-swe-svk']);
    });

    // TM: datoskifte-vagten skal sammenligne DANSKE datoer. Fra 6/12 23:30Z
    // (= 7/12 00:30 dansk) til 7/12 10:00Z er SAMME danske dato — men to UTC-
    // datoer. En UTC-sammenligning ville tjekke runden og afvise en tidsrettelse,
    // retKickoffCore tillader (mutanten overlevede med hele suiten grøn).
    it('samme DANSKE dato, men to UTC-datoer: tjekkes ikke — tidsrettelsen går igennem', async () => {
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(Date.parse('2026-12-06T23:30:00Z')), round: 4 } }, { ...EM });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-07T10:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.forkertRunde).toEqual([]);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-swe-svk']);
    });

    // TM: en kamp UDEN nuværende kickoff har ingen dato at være «samme» som —
    // den tjekkes altid mod runden (`fraMs == null ||` overlevede).
    it('en kamp uden nuværende kickoff tjekkes mod runden', async () => {
      const db = fakeDb({ 'r4-swe-svk': { kickoff: null, round: 4 } }, { ...EM });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-07T17:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.forkertRunde).toMatchObject([{ id: 'r4-swe-svk', fraMs: null, runde: 4, nyRunde: 5 }]);
      expect(ud.aendringer).toEqual([]);
      expect(db._docs.get('r4-swe-svk').kickoff).toBeNull();
    });

    it('en ny dato i kampens EGEN runde er tilladt (runden har to datoer)', async () => {
      // Syntetisk kalender: runde 1 over 3/12-4/12 (sidsteDato).
      const game = { faser: [{ navn: 'Indledende runde', fra: 1, til: 1, start: '2026-12-03', sidsteDato: '2026-12-04', antalKampe: 2 }] };
      const db = fakeDb({ 'r1-a-b': { kickoff: new Date(Date.parse('2026-12-03T17:00:00Z')), round: 1 } }, game);
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'x', provider: kilde([{ sourceKey: 'r1-a-b', kickoff: '2026-12-04T17:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: Date.parse('2026-12-01T00:00:00Z'), dryRun: false,
      });
      expect(ud.faseKalender).toBe(true);
      expect(ud.forkertRunde).toEqual([]);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r1-a-b']);
    });

    it('et spil UDEN fasekalender (PL) flytter frit over midnat — gaten er evnen, ikke provideren', async () => {
      const db = fakeDb({ 'r4-swe-svk': { kickoff: new Date(fra), round: 4 } }, { puljeLockAt: new Date(0) });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: kilde([{ sourceKey: 'r4-swe-svk', kickoff: '2026-12-07T17:00:00Z' }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: false,
      });
      expect(ud.faseKalender).toBe(false);
      expect(ud.forkertRunde).toEqual([]);
      expect(ud.aendringer.map((a) => a.id)).toEqual(['r4-swe-svk']);
    });
  });

  describe('ikkeTjekket (QC B2): ufærdige kampe under 48 t ude, som kilden ikke gav en tid for', () => {
    const NU = Date.parse('2026-12-06T05:10:00Z');
    it('kun ufærdige, fremtidige kampe ≤ 48 t ude uden fixture — grænsen er bogstavelig', async () => {
      const db = fakeDb({
        'r4-a-b': { kickoff: new Date(NU + 10 * TIME), round: 4 }, // har fixture
        'r4-c-d': { kickoff: new Date(NU + 10 * TIME), round: 4 }, // IKKE tjekket
        'r5-e-f': { kickoff: new Date(NU + 48 * TIME), round: 5 }, // præcis 48 t: med
        'r5-g-h': { kickoff: new Date(NU + 48 * TIME + 1), round: 5 }, // over: ikke med
        'r4-i-j': { kickoff: new Date(NU - TIME), round: 4 }, // passeret: ikke med
        'r4-k-l': { kickoff: new Date(NU + 10 * TIME), round: 4, result: '1' }, // facit: ikke med
      });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'em', provider: kilde([{ sourceKey: 'r4-a-b', kickoff: new Date(NU + 10 * TIME).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: true,
      });
      expect(ud.ikkeTjekket.sort()).toEqual(['r4-c-d', 'r5-e-f']);
      expect(ud.tjekket).toBe(1);
    });
    it('en kilde, der leverer HELE runden (PL/SL), holder listen tom', async () => {
      const db = fakeDb({ 'r4-a-b': { kickoff: new Date(NU + TIME), round: 4 } });
      const ud = await syncKickoffsCore(db, FieldValue, {
        gameId: 'pl', provider: kilde([{ sourceKey: 'r4-a-b', kickoff: new Date(NU + TIME).toISOString() }]),
        sync: {}, fetchFn: fetchEksploderer, nowMs: NU, dryRun: true,
      });
      expect(ud.ikkeTjekket).toEqual([]);
    });
  });
});

// index.js kan ikke importeres i en test — så læs kilden (mønstret fra
// driftlog.test.js). Fortids-reglen har ÉN vagt (kernen); kalderne vælger kun,
// hvem de er. Byttes de om, flytter natjobbet kampe ind i fortiden — eller
// knappen kan ikke rette en kamp, der er gået i gang.
describe('index.js: hvem må flytte ind i fortiden (QC B1)', () => {
  const kilde = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const blok = (start) => {
    const i = kilde.indexOf(start);
    const j = kilde.indexOf('\nexports.', i + start.length);
    return kilde.slice(i, j === -1 ? undefined : j);
  };
  it('den MANUELLE callable videresender kalderens id-liste (kernen er vagten); det SKEMALAGTE job sender ingen — og melder gennem kickoffSynkDrift', () => {
    const nu = blok('exports.syncGameKickoffsNow = onCall(');
    const skema = blok('exports.syncGameKickoffs = onSchedule(');
    expect(nu).toMatch(/syncKickoffsCore\(db, FieldValue, \{[^}]*tilladFortid: request\.data\?\.tilladFortid,/);
    expect(nu).not.toMatch(/tilladFortid: true/);
    expect(skema).toContain('syncKickoffsCore(db, FieldValue, {');
    expect(skema.replace(/\/\/.*$/gm, '')).not.toContain('tilladFortid');
    expect(skema).toContain('await kickoffSynkDrift(db, FieldValue, { gameId: g.gameId, ud, st });');
  });
});

describe('kickoffSynkDrift — Drift-kortet og alarmerne for én kørsel', () => {
  const tomtUd = (over = {}) => ({
    aendringer: [], spillet: 0, mangler: [], snart: [], genaabninger: [], fortid: [], forkertRunde: [],
    ikkeTjekket: [], puljeLock: null, puljeLockAfvist: null, faseKalender: false, ...over,
  });
  const koer = async (ud) => {
    const st = statusSamler({ type: 'kickoff', gameId: 'em' });
    const meldt = [];
    const loest = [];
    const skrevet = [];
    const statusDb = { collection: () => ({ doc: () => ({ set: async (d) => { skrevet.push(d); } }) }) };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await kickoffSynkDrift({}, FieldValue, {
      gameId: 'em', ud, st,
      meld: async (db, fv, a) => { meldt.push(a); },
      loes: async (db, fv, a) => { loest.push(a); },
    });
    log.mockRestore();
    await st.skriv(statusDb, FieldValue, { nowMs: 1 });
    return { meldt, loest, kort: skrevet[0] };
  };

  it('intet at melde: kortet er grønt, ingen alarmer, mangler-alarmer lukkes', async () => {
    const { meldt, loest, kort } = await koer(tomtUd());
    expect(kort.niveau).toBe('ok');
    expect(kort.besked).toBe('0 kamptider rettet.');
    expect(meldt).toEqual([]);
    expect(loest).toEqual([{ type: 'mangler', gameId: 'em', aktuelleKampIds: [] }]);
  });

  // QC «kan»: for EHF er `spillet` altid 0, så «0 spillede urørt» sagde intet.
  // Antallet, kilden faktisk svarede for, skiller en levende kilde fra en tavs.
  it('kortet siger, hvor mange kampe kilden tjekkede — og «spillede urørt» kun når der er nogen', async () => {
    const a = await koer(tomtUd({ aendringer: [{ id: 'x' }], tjekket: 7 }));
    expect(a.kort.besked).toBe('1 kamptider rettet af 7 tjekket hos kilden.');
    expect(a.kort.besked).not.toContain('spillede');
    expect(a.kort.tal).toMatchObject({ rettet: 1, tjekket: 7 });
    const b = await koer(tomtUd({ tjekket: 380, spillet: 40 }));
    expect(b.kort.besked).toBe('0 kamptider rettet af 380 tjekket hos kilden, 40 spillede urørt.');
  });

  it('ikke tjekkede kampe gør kortet GULT (advarsel) med kampene nævnt — ingen alarm', async () => {
    const { meldt, kort } = await koer(tomtUd({ ikkeTjekket: ['r8-den-nor', 'r8-swe-hun'] }));
    expect(kort.niveau).toBe('advarsel');
    expect(kort.besked).toContain('2 kampe under 48 timer ude fik IKKE tjekket sin kamptid');
    expect(kort.besked).toContain('r8-den-nor, r8-swe-hun');
    expect(kort.tal.ikkeTjekket).toBe(2);
    expect(meldt).toEqual([]);
  });

  it('fortid: alarm med kvittering og kampId — peger på den manuelle knap, siger hvorfor', async () => {
    const { meldt, kort } = await koer(tomtUd({
      fortid: [{ id: 'r4-swe-svk', fraMs: Date.parse('2026-12-06T19:30:00Z'), tilMs: Date.parse('2026-12-06T04:30:00Z') }],
    }));
    expect(kort.niveau).toBe('ok');
    expect(meldt).toHaveLength(1);
    expect(meldt[0]).toMatchObject({ type: 'kickoffFortid', gameId: 'em', kampId: 'r4-swe-svk', kraeverKvittering: true });
    expect(meldt[0].besked).toContain('🗓️ Synk kamptider nu');
    expect(meldt[0].besked).toContain('alles tips ville blive synlige');
    // Dansk tid i teksten: 05.30 og 20.30 — aldrig UTC-strenge.
    expect(meldt[0].besked).toMatch(/05[.:]30/);
    expect(meldt[0].besked).toMatch(/20[.:]30/);
    expect(meldt[0].besked).not.toContain('T04:30');
    // QC «kan»: kvitteringen dæmper kun i 6 t, og synken kører hver morgen —
    // ejeren skal vide, at alarmen kommer igen.
    expect(meldt[0].besked).toContain('Alarmen meldes igen hver morgen');
  });

  it('forkertRunde: alarm med kvittering, kampId og begge etiketter — peger på Firebase-konsollen, ikke seed-vejen', async () => {
    const { meldt } = await koer(tomtUd({
      faseKalender: true,
      forkertRunde: [{
        id: 'r4-swe-svk', fraMs: Date.parse('2026-12-06T19:30:00Z'), tilMs: Date.parse('2026-12-06T23:30:00Z'),
        runde: 4, nyRunde: 5, etiket: 'Indledende runde · dag 4', nyEtiket: 'Indledende runde · dag 5',
      }],
    }));
    expect(meldt[0]).toMatchObject({ type: 'kickoffRunde', kampId: 'r4-swe-svk', kraeverKvittering: true });
    expect(meldt[0].besked).toContain('til Indledende runde · dag 5');
    expect(meldt[0].besked).toContain('kampen hører til Indledende runde · dag 4');
    expect(meldt[0].besked).toContain('Firebase-konsollen');
    expect(meldt[0].besked).not.toContain('seed-vejen');
  });

  it('forkertRunde til en dato uden spilledag siger det — ikke «runde null»', async () => {
    const { meldt } = await koer(tomtUd({
      faseKalender: true,
      forkertRunde: [{ id: 'r14-a-b', fraMs: 1, tilMs: Date.parse('2026-12-17T17:00:00Z'), runde: 14, nyRunde: null, etiket: 'Hovedrunde · dag 5', nyEtiket: null }],
    }));
    expect(meldt[0].besked).toContain('ikke til nogen spilledag');
    expect(meldt[0].besked).not.toContain('null');
  });

  it('genåbning: et fasekalender-spil peger på Firebase-konsollen; en liga kun på seed-vejen (QC bør 6)', async () => {
    const em = (await koer(tomtUd({ faseKalender: true, genaabninger: ['r8-den-nor'] }))).meldt[0];
    expect(em).toMatchObject({ type: 'genaabning', kampId: 'r8-den-nor', kraeverKvittering: true });
    expect(em.besked).toContain('Firebase-konsollen');
    expect(em.besked).toContain('Alarmen meldes igen hver morgen');
    const pl = (await koer(tomtUd({ faseKalender: false, genaabninger: ['r1-101'] }))).meldt[0];
    expect(pl.besked).toContain('seed-vejen (drift.md)');
    expect(pl.besked).not.toContain('Firebase-konsollen');
  });

  it('mangler gør kortet RØDT og meldes (og lukkes ikke for de aktuelle)', async () => {
    const { meldt, loest, kort } = await koer(tomtUd({ mangler: ['999'] }));
    expect(kort.niveau).toBe('fejl');
    expect(meldt.map((a) => a.type)).toEqual(['mangler']);
    expect(loest[0].aktuelleKampIds).toEqual(['999']);
  });
});

describe('provider-kontrakten (superliga)', () => {
  it('resolveDocs udelader nøgler uden dokument — kernen skal kunne springe dem over', () => {
    const map = PROVIDERS.superliga.resolveDocs(['r1-a-b', 'r1-x-y'], ['r1-a-b', 'r1-c-d']);
    expect([...map.entries()]).toEqual([['r1-a-b', 'r1-a-b']]);
  });
});

describe('runScheduledSyncAll', () => {
  // Mindste db, pendingMatches kan løbe tør på: range-forespørgslen svarer tomt.
  const tomDb = {
    collection: () => ({
      doc: () => ({
        collection: () => ({
          where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }) }),
        }),
      }),
    }),
  };

  it('kører hvert spil i listen og mærker resultatet med gameId', async () => {
    const ud = await runScheduledSyncAll(tomDb, {}, Date.now());
    expect(ud.map((o) => o.gameId)).toEqual(SYNCED_GAMES.map((g) => g.gameId));
    for (const o of ud) {
      expect(o.pending).toBe(0);
      expect(o.fejl).toBeNull();
    }
  });

  it('kører ALLE spil i listen — ikke kun det første', async () => {
    const ud = await runScheduledSyncAll(tomDb, {}, Date.now(), {
      games: [
        { gameId: 'spil-a', provider: 'superliga', sync: {} },
        { gameId: 'spil-b', provider: 'superliga', sync: {} },
      ],
    });
    expect(ud.map((o) => o.gameId)).toEqual(['spil-a', 'spil-b']);
  });

  it('en ukendt provider springes over — og vælter ikke de andre spil', async () => {
    const ud = await runScheduledSyncAll(tomDb, {}, Date.now(), {
      games: [
        { gameId: 'fremmed', provider: 'findes-ikke', sync: {} },
        { gameId: 'superliga2627', provider: 'superliga', sync: {} },
      ],
    });
    expect(ud.map((o) => o.gameId)).toEqual(['superliga2627']);
  });
});

// ---------------------------------------------------------------------------
// ÆGTE LIVE-CAPTURE (fixtures/pl-live-runde1.json) — PL runde 1, 23/8-2026 kl.
// ~16.30 dansk tid, hentet fra premierleague.com mens to kampe kørte.
//
// Hvorfor den findes: PL_PERIOD_STATUS blev bygget på kamp-niveauets period
// OBSERVERET kun i hvile (PreMatch/FullTime) — live-værdierne var GÆTTET ud
// fra hændelses-niveauet, og drift.md bad om at tjekke loggen for ukendte
// tokens efter første kampaften.
//
// PRÆCIST hvad capturen lukker: 'SecondHalf' er nu set på KAMP-niveau, og der
// var INGEN ukendte tokens. 'FirstHalf' er den IKKE bevis for — begge kampe
// var forbi pausen, da den blev taget. Det lukker den næste capture
// (fixtures/pl-live-foerste-halvleg.json, 3/12 2026: FirstHalf og clock "22"
// på kamp-niveau). Den skelnen skal stå, ellers påstår testen mere end den
// måler.
// ---------------------------------------------------------------------------
describe('pulselive mod ægte live-capture (PL runde 1)', () => {
  const side = JSON.parse(
    readFileSync(new URL('./fixtures/pl-live-runde1.json', import.meta.url), 'utf8'),
  );
  // Én side, ingen _next — capturen er ét kald mod kildens kampliste.
  const fetchFn = async () => ({ ok: true, status: 200, json: async () => side });
  const sync = { competitionId: 8, season: 2026 };

  it('læser præcis de 6 færdige kampe som facit — med kildens cifre', async () => {
    const f = await PROVIDERS.pulselive.hentFaerdige(sync, fetchFn);
    expect(f.map((x) => `${x.sourceKey}=${x.homeGoals}-${x.awayGoals}`)).toEqual([
      '2645195=3-0', '2645198=2-0', '2645197=2-0', '2645199=2-1', '2645200=0-1', '2645196=3-0',
    ]);
  });

  // KERNEN i capturen: to kampe stod i SecondHalf med rigtige cifre. Muteres
  // PL_PERIOD_STATUS.secondhalf væk (eller til noget andet), bliver status
  // 'ukendt', og kortet ville sige blot "DIREKTE" midt i 2. halvleg.
  it('læser de to kampe i gang som "anden" (2. halvleg) med stillingen', async () => {
    const { events, stadigIGang } = await PROVIDERS.pulselive.hentLive(sync, fetchFn);
    expect(events).toEqual([
      { sourceKey: '2645201', home: 4, away: 0, status: 'anden', urMinut: 72, statusRaw: 'SecondHalf' },
      { sourceKey: '2645202', home: 0, away: 1, status: 'anden', urMinut: 72, statusRaw: 'SecondHalf' },
    ]);
    // Kun de to spillende kampe — de færdige og de ikke-startede må ALDRIG
    // med, ellers holder de sig selv kunstigt "i gang".
    expect([...stadigIGang]).toEqual(['2645201', '2645202']);
  });

  // Capturen rummer en PreMatch-kamp med score 0-0 i felterne (2645203) —
  // altså en kamp, der IKKE er begyndt, men bærer cifre. Den må hverken læses
  // som et 0-0-facit eller som en kamp i gang. Uden plIGang/period-vagten
  // ville netop den kamp få et falsk uafgjort og afregne point.
  it('en PreMatch-kamp med 0-0 i felterne bliver hverken facit eller live', async () => {
    const f = await PROVIDERS.pulselive.hentFaerdige(sync, fetchFn);
    const live = await PROVIDERS.pulselive.hentLive(sync, fetchFn);
    expect(f.map((x) => x.sourceKey)).not.toContain('2645203');
    expect(live.events.map((e) => e.sourceKey)).not.toContain('2645203');
    expect([...live.stadigIGang]).not.toContain('2645203');
  });

  it('capturen indeholder INGEN period-tokens, vi ikke kender', async () => {
    const ukendte = side.data
      .map((m) => String(m.period || '').toLowerCase())
      .filter((p) => p && !['prematch', 'fulltime', 'firsthalf', 'secondhalf', 'halftime'].includes(p));
    expect(ukendte).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ÆGTE LIVE-CAPTURE (fixtures/pl-live-foerste-halvleg.json) — Tottenham–Fulham
// 3/12 2026 kl. ~21.22 dansk tid. Lukker FirstHalf på kamp-niveau og viser
// KAMPURET (`clock`), som ejeren ville have under stillingen i stedet for
// klokkeslættet.
// ---------------------------------------------------------------------------
describe('pulselive mod ægte live-capture (første halvleg, kampuret)', () => {
  const side = JSON.parse(
    readFileSync(new URL('./fixtures/pl-live-foerste-halvleg.json', import.meta.url), 'utf8'),
  );
  const fetchFn = async () => ({ ok: true, status: 200, json: async () => side });
  const sync = { competitionId: 8, season: 2026 };

  it('en kamp i gang UDEN clock får minut null — aldrig «0′» (TM)', async () => {
    const udenUr = { ...side, data: side.data.map((m) => ({ ...m, clock: '' })) };
    const { events } = await PROVIDERS.pulselive.hentLive(sync, async () => ({ ok: true, status: 200, json: async () => udenUr }));
    expect(events[0].urMinut).toBeNull();
  });

  it('FirstHalf er "foerste", og kildens clock "22" bliver minut 22', async () => {
    const { events, stadigIGang } = await PROVIDERS.pulselive.hentLive(sync, fetchFn);
    expect(events).toEqual([
      { sourceKey: '2645324', home: 0, away: 1, status: 'foerste', urMinut: 22, statusRaw: 'FirstHalf' },
    ]);
    expect([...stadigIGang]).toEqual(['2645324']);
  });
});

describe('slKlokMinut — Superligaens kampur af kildens halvlegs-stempler', () => {
  const e = (statusFull, props) => ({ statusFull, properties: props });
  const START = '2026-08-23T14:00:31.000Z';
  const ANDEN = '2026-08-23T15:06:52.000Z';
  const ms = (iso) => Date.parse(iso);
  it('første halvleg tæller fra kampstart, anden fra genstarten (+45)', () => {
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T14:00:40Z'))).toBe(0);
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T14:22:40Z'))).toBe(22);
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T14:47:40Z'))).toBe(47); // 45+2
    expect(slKlokMinut(e('2nd half', { gameStarted: START, secondHalfStarted: ANDEN }), ms('2026-08-23T15:07:00Z'))).toBe(45);
    expect(slKlokMinut(e('2nd half', { secondHalfStarted: ANDEN }), ms('2026-08-23T15:55:00Z'))).toBe(93);
    // Rundet NED (som et kampur): 22,65 min → 22, ikke 23 (TM: round overlevede).
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T14:23:10Z'))).toBe(22);
  });
  it('pause, forlænget, manglende/ulæseligt stempel, fremtid og over 75 min → null', () => {
    const nu = ms('2026-08-23T15:30:00Z');
    expect(slKlokMinut(e('halftime', { gameStarted: START }), nu)).toBeNull();
    expect(slKlokMinut(e('extra time', { gameStarted: START }), nu)).toBeNull();
    expect(slKlokMinut(e('2nd half', { gameStarted: START }), nu)).toBeNull(); // genstart mangler
    expect(slKlokMinut(e('1st half', { gameStarted: 'i går' }), nu)).toBeNull();
    expect(slKlokMinut(e('1st half', { gameStarted: 12345 }), nu)).toBeNull();
    expect(slKlokMinut(e('1st half', { gameStarted: '2026-08-23T16:00:00Z' }), nu)).toBeNull();
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T15:16:00Z'))).toBe(75); // grænsen
    expect(slKlokMinut(e('1st half', { gameStarted: START }), ms('2026-08-23T15:17:00Z'))).toBeNull(); // 76 min
    expect(slKlokMinut(e('1st half', undefined), nu)).toBeNull();
    expect(slKlokMinut(null, nu)).toBeNull();
  });
});

describe('plKlokMinut — kildens clock som et helt minut, ellers null', () => {
  it('rene minutter, og «45+2» som summen', () => {
    expect(plKlokMinut('22')).toBe(22);
    expect(plKlokMinut(' 72 ')).toBe(72);
    expect(plKlokMinut('0')).toBe(0);
    expect(plKlokMinut('45+2')).toBe(47);
    expect(plKlokMinut('90+12')).toBe(102);
  });
  it('alt andet giver null — kortet viser så klokkeslættet, aldrig et gæt', () => {
    for (const v of [undefined, null, '', 'HT', '22\'', '1e3', '-5', '200', 22, {}, '45+', '+2']) {
      expect(plKlokMinut(v), JSON.stringify(v)).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// ÆGTE LIVE-CAPTURE (fixtures/sl-live-runde5.json) — Superligaen runde 5,
// 23/8-2026, AC Horsens–Lyngby hentet mens kampen kørte.
//
// Samme ærinde som PL-capturen: LIVE_STATUS oversætter API'ets engelske
// fritekst, og '2nd half' var indtil nu kun en rimelig antagelse. Her er den
// set. Capturen pinner desuden to ting, syntetiske fixtures ikke kan:
//   - `id` er NULL på live-kampen, så nøglen MÅ bygges af runde + holdnavne
//     (matchDocId). Skiftede vi til et id-opslag, ville live-vejen dø tavst.
//   - en kamp i gang bærer statusType 'inprogress' — det er dét, hentLive
//     filtrerer på, og dét, 'afbrudt' deler med den (se LIVE_STATUS-noten).
// ---------------------------------------------------------------------------
describe('superliga mod ægte live-capture (runde 5)', () => {
  const superliga = PROVIDERS.superliga;
  const svar = JSON.parse(
    readFileSync(new URL('./fixtures/sl-live-runde5.json', import.meta.url), 'utf8'),
  );
  const fetchFn = async () => ({ ok: true, status: 200, json: async () => svar });

  // Kampuret af kildens egne stempler: anden halvleg genstartede
  // 15:06:52Z, så kl. 15:30:00Z er det 45 + 23 = 68.
  const KL_1530 = Date.parse('2026-08-23T15:30:00Z');
  it('læser den levende kamp med dansk halvleg, korrekt nøgle og kampuret', async () => {
    const { events, stadigIGang } = await superliga.hentLive({ seasonId: 35802 }, fetchFn, undefined, KL_1530);
    expect(events).toEqual([{
      sourceKey: 'r5-achorsens-lyngbyboldklub',
      home: 1,
      away: 0,
      status: 'anden',
      urMinut: 68,
      statusRaw: '2nd half',
    }]);
    expect([...stadigIGang]).toEqual(['r5-achorsens-lyngbyboldklub']);
  });

  // Muteres LIVE_STATUS['2nd half'] (fx til 'foerste' eller væk), bliver denne
  // rød — det er hele pointen med at have ægte kildedata i suiten.
  it('oversætter kildens engelske fritekst — der slipper aldrig engelsk ud', async () => {
    const { events } = await superliga.hentLive({ seasonId: 35802 }, fetchFn);
    expect(events[0].status).toBe('anden');
    expect(events[0].status).not.toBe(events[0].statusRaw);
  });

  it('capturen bærer ingen ukendte statusFull-tokens', async () => {
    const kendte = new Set(['1st half', 'halftime', 'half time', 'ht', '2nd half',
      'extra time', '1st extra', '2nd extra', 'awaiting extra time',
      'penalties', 'penalty shootout', 'interrupted', 'abandoned', 'postponed']);
    for (const e of svar.events) {
      expect(kendte.has(String(e.statusFull).toLowerCase()), e.statusFull).toBe(true);
    }
  });

  // En kamp i gang har INTET facit endnu — hentFaerdige må ikke opfinde et
  // 1-0 ud af den levende stilling (den filtrerer på statusType 'finished').
  it('en kamp i gang giver INTET facit', async () => {
    const f = await superliga.hentFaerdige({ seasonId: 35802 }, fetchFn);
    expect(f).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// hentXg på de ÆGTE providers.
//
// Findes, fordi de ikke var dækket: begge implementationers feltnavne kunne
// omdøbes (`xg.home` → `xg.homeXXX`, `stats.expectedGoals` →
// `stats.expectedGoalsXXX`) med hele suiten grøn. I produktion ville xG så
// aldrig blive hentet for nogen kamp, fra nogen kilde. Kernetestene i
// syncXg.test.js kan ikke se det: de kalder hjemmelavede attrap-providers.
// ---------------------------------------------------------------------------
describe('superliga.hentXg — den ÆGTE metode', () => {
  const sync = { seasonId: 35802 };
  const ev = (round, home, away, eventId) => ({ round, homeName: home, awayName: away, eventId });
  // Kildens ægte form: listen oversætter vores nøgle til et eventId, og
  // opta-stats svarer med expectedGoals pr. side.
  const ruter = (events, statsPrEvent) => fetchRuter([
    ['/opta-stats/events/', (url) => statsPrEvent(url.match(/events\/(\d+)\//)[1])],
    ['status=finished', () => ({ events })],
  ]);

  it('henter xG for de ØNSKEDE kampe og binder tallene til de rigtige felter', async () => {
    const fetchFn = ruter(
      [ev(5, 'AGF', 'OB', 111), ev(5, 'Viborg FF', 'F.C. København', 222)],
      (id) => ({ expectedGoals: id === '111' ? { home: 1.42, away: 0.37 } : { home: 2.1, away: 1.9 } }),
    );
    const ud = await PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob']);
    // Kun den ønskede kamp — og tallene i den rigtige rækkefølge. Bytter man
    // home og away om i implementationen, bliver denne rød.
    expect(ud).toEqual([{ sourceKey: 'r5-agf-ob', xgHome: 1.42, xgAway: 0.37 }]);
  });

  it('samme kamp listet mange gange giver ÉT kald — loftet gælder kald, ikke ønsker', async () => {
    // Uden engangs-nøglen (Set.delete frem for Set.has) ganger en kilde med
    // dubletter både kald og batch-ops op: 600 dubletter af én kamp gav 600
    // skrivninger, over Firestores grænse på 500, så HELE xG-skrivningen
    // gik tabt hver kørsel.
    const events = Array.from({ length: 40 }, () => ev(5, 'AGF', 'OB', 111));
    const fetchFn = ruter(events, () => ({ expectedGoals: { home: 1.0, away: 0.5 } }));
    const ud = await PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob']);
    expect(ud).toHaveLength(1);
    // 1 listekald + præcis 1 statistikkald, ikke 40.
    expect(fetchFn.kald.filter((k) => k.url.includes('/opta-stats/'))).toHaveLength(1);
  });

  it('null, tom streng og bool bliver UDELADT — aldrig skrevet som 0,0', async () => {
    // Number(null) === 0 er et finite tal og ville slippe forbi
    // Number.isFinite-vagten. Et falsk 0 er værre end et manglende tal:
    // prøvefiltret regner 0 som "har xG", så kampen prøves aldrig igen.
    for (const skidt of [{ home: null, away: null }, { home: '', away: [] },
      { home: false, away: true }, { home: {}, away: 1 }]) {
      const fetchFn = ruter([ev(5, 'AGF', 'OB', 111)], () => ({ expectedGoals: skidt }));
      expect(await PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob'])).toEqual([]);
    }
  });

  it('et ægte 0 fra kilden SKRIVES — det er ikke det samme som "ved ikke"', async () => {
    const fetchFn = ruter([ev(5, 'AGF', 'OB', 111)], () => ({ expectedGoals: { home: 0, away: 0.4 } }));
    expect(await PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob']))
      .toEqual([{ sourceKey: 'r5-agf-ob', xgHome: 0, xgAway: 0.4 }]);
  });

  it('en overskredet frist stopper løkken — en langsom kilde må ikke æde jobbets budget', async () => {
    const events = Array.from({ length: 10 }, (_, i) => ev(5, `H${i}`, `U${i}`, 100 + i));
    const fetchFn = ruter(events, () => ({ expectedGoals: { home: 1, away: 1 } }));
    const ud = await PROVIDERS.superliga.hentXg(
      sync, fetchFn, events.map((e, i) => `r5-h${i}-u${i}`), Date.now() - 1,
    );
    expect(ud).toEqual([]);
    expect(fetchFn.kald.filter((k) => k.url.includes('/opta-stats/'))).toHaveLength(0);
  });

  it('uden frist hentes alle — fristen er valgfri, ikke en tavs bremse', async () => {
    const events = Array.from({ length: 3 }, (_, i) => ev(5, `H${i}`, `U${i}`, 100 + i));
    const fetchFn = ruter(events, () => ({ expectedGoals: { home: 1, away: 1 } }));
    const ud = await PROVIDERS.superliga.hentXg(sync, fetchFn, events.map((e, i) => `r5-h${i}-u${i}`));
    expect(ud).toHaveLength(3);
  });

  it('en enkelt kamp uden statistik vælter ikke kørslen', async () => {
    const kald = [];
    const fetchFn = async (url) => {
      kald.push(url);
      if (url.includes('status=finished')) {
        return { ok: true, status: 200, json: async () => ({ events: [ev(5, 'AGF', 'OB', 111), ev(5, 'OB', 'AGF', 222)] }) };
      }
      if (url.includes('/events/111/')) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ expectedGoals: { home: 3, away: 1 } }) };
    };
    expect(await PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob', 'r5-ob-agf']))
      .toEqual([{ sourceKey: 'r5-ob-agf', xgHome: 3, xgAway: 1 }]);
  });

  it('HTTP-fejl på LISTEN kaster — det er ikke "nul kampe med xG"', async () => {
    const fetchFn = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(PROVIDERS.superliga.hentXg(sync, fetchFn, ['r5-agf-ob']))
      .rejects.toThrow(/HTTP 503/);
  });

  it('tom id-liste henter INTET — heller ikke listekaldet', async () => {
    const fetchFn = fetchRuter([['status=finished', () => ({ events: [] })]]);
    expect(await PROVIDERS.superliga.hentXg(sync, fetchFn, [])).toEqual([]);
    expect(fetchFn.kald).toHaveLength(0);
  });
});

describe('pulselive.hentXg — den ÆGTE metode', () => {
  const sync = { competitionId: 8, season: 2026 };
  // Kildens ægte form: et array med én post pr. side.
  const stats = (h, a) => [
    { side: 'home', stats: { expectedGoals: h } },
    { side: 'away', stats: { expectedGoals: a } },
  ];

  it('udleder kildens nøgle af r{runde}-{matchId} og binder siderne rigtigt', async () => {
    const fetchFn = fetchRuter([['/stats', () => stats(1.7, 0.4)]]);
    expect(await PROVIDERS.pulselive.hentXg(sync, fetchFn, ['r12-2645195']))
      .toEqual([{ sourceKey: '2645195', xgHome: 1.7, xgAway: 0.4 }]);
    // Halen efter SIDSTE bindestreg — ikke hele dokument-id'et.
    expect(fetchFn.kald[0].url).toContain('/matches/2645195/stats');
  });

  it('null og tom streng bliver UDELADT — aldrig 0,0', async () => {
    for (const [h, a] of [[null, null], ['', ''], [false, 1], [[], 2]]) {
      const fetchFn = fetchRuter([['/stats', () => stats(h, a)]]);
      expect(await PROVIDERS.pulselive.hentXg(sync, fetchFn, ['r12-2645195'])).toEqual([]);
    }
  });

  it('en overskredet frist stopper løkken før første kald', async () => {
    const fetchFn = fetchRuter([['/stats', () => stats(1, 1)]]);
    expect(await PROVIDERS.pulselive.hentXg(sync, fetchFn, ['r12-1', 'r12-2'], Date.now() - 1))
      .toEqual([]);
    expect(fetchFn.kald).toHaveLength(0);
  });

  it('samme id to gange giver ét kald', async () => {
    const fetchFn = fetchRuter([['/stats', () => stats(1, 1)]]);
    await PROVIDERS.pulselive.hentXg(sync, fetchFn, ['r12-77', 'r12-77']);
    expect(fetchFn.kald).toHaveLength(1);
  });

  it('en kamp uden statistik springes over uden at vælte resten', async () => {
    const fetchFn = async (url) => (url.includes('/matches/1/')
      ? { ok: false, status: 404, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => stats(2.2, 0.1) });
    expect(await PROVIDERS.pulselive.hentXg(sync, fetchFn, ['r12-1', 'r12-2']))
      .toEqual([{ sourceKey: '2', xgHome: 2.2, xgAway: 0.1 }]);
  });
});
