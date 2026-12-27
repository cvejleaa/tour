// ---------------------------------------------------------------------------
// LIGA-KOPIEN (PL-foråret arver efterårets ligaer) — kernen, knappen og
// triggeren. Alle beslutninger bor i gameLeagues.ligaKopiPlan; her bindes de:
//
//   - medlemmer = kildens memberUids ∩ aktive spillere ∖ afviste (forladte og
//     afviste kommer aldrig med — medlemskab afgør, hvem der ser hvis tips)
//   - ejeren skal være aktiv, ellers «venter-paa-ejer»
//   - markøren er nøglen: en kopi, ejeren har slettet, genopstår ALDRIG
//   - en kopi uden markør eller med en anden ejer er «optaget» og røres ikke
//   - ÉN dryRun-vagt; anden kørsel = 0 skrivninger; svaret bærer ALDRIG code
//   - triggeren: gate på harLigaKopi, kun create, kun den nye spiller
//
// Og spejlingen af harLigaKopi mod src/lib/ligaKopi.js.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const server = require('./ligaKopi');
const {
  ligaKopiPlan, kopierLigaerCore, ligaKopiVedTilmeldingCore, udfoerLigaKopiPlan, kopiId, KOPI_STATUS, LEAGUE_ERR,
} = require('./gameLeagues');

// ---------------------------------------------------------------------------
// Spejlingen
// ---------------------------------------------------------------------------
describe('harLigaKopi — spejling mod src/lib', () => {
  const tilfaelde = [
    [{ forgaenger: 'pl2627-efteraar' }, true],
    [{ forgaenger: ' x ' }, true],
    [{ forgaenger: '' }, false],
    [{ forgaenger: '   ' }, false],
    [{ forgaenger: 7 }, false],
    [{ forgaenger: { toString: null } }, false],
    [{ forgaenger: null }, false],
    [{}, false],
    [null, false],
    [undefined, false],
  ];
  it('server og klient giver SAMME svar — og det håndskrevne (symmetrisk drift)', async () => {
    const src = await import('../src/lib/ligaKopi.js');
    for (const [game, forventet] of tilfaelde) {
      expect(server.harLigaKopi(game), JSON.stringify(game)).toBe(forventet);
      expect(src.harLigaKopi(game), JSON.stringify(game)).toBe(forventet);
    }
  });

  it('scripts/games.mjs: KUN PL-foråret har evnen, og den peger på efteråret', async () => {
    const { GAMES } = await import('../scripts/games.mjs');
    expect(GAMES.filter((g) => server.harLigaKopi(g)).map((g) => g.id)).toEqual(['pl2627-foraar']);
    expect(GAMES.find((g) => g.id === 'pl2627-foraar').forgaenger).toBe('pl2627-efteraar');
  });
});

// ---------------------------------------------------------------------------
// Den rene plan
// ---------------------------------------------------------------------------
const liga = (id, ownerUid, memberUids, extra = {}) => ({ id, data: { name: `Liga ${id}`, ownerUid, memberUids, code: `KODE${id}`, ...extra } });
const grundlag = (o = {}) => ({
  kildeLigaer: [], markoerer: new Set(), kopier: new Map(), aktive: new Set(), afviste: new Set(), ...o,
});

describe('ligaKopiPlan — medlemmerne', () => {
  it('opret: kildens medlemmer ∩ aktive ∖ afviste — ejeren først', () => {
    const plan = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['m1', 'e', 'm2', 'm3', 'm4'])],
      aktive: new Set(['e', 'm1', 'm3', 'm4', 'fremmed']),
      afviste: new Set(['m4']),
    }));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ kildeId: 'A', kopiId: 'kopi_A', status: 'opret', ejerUid: 'e' });
    // m2 er ikke aktiv (ikke meldt til / forladt), m4 er afvist, «fremmed» stod
    // ikke i kildeligaen.
    expect(plan[0].medlemmer).toEqual(['e', 'm1', 'm3']);
    expect(plan[0].tilfoej).toEqual([]);
  });

  it('ejeren skal være aktiv: ellers «venter-paa-ejer» — også når han er afvist', () => {
    const base = { kildeLigaer: [liga('A', 'e', ['e', 'm1'])] };
    expect(ligaKopiPlan(grundlag({ ...base, aktive: new Set(['m1']) }))[0].status).toBe('venter-paa-ejer');
    expect(ligaKopiPlan(grundlag({ ...base, aktive: new Set(['e', 'm1']), afviste: new Set(['e']) }))[0].status).toBe('venter-paa-ejer');
    const p = ligaKopiPlan(grundlag({ ...base, aktive: new Set(['m1']) }))[0];
    expect(p.medlemmer).toEqual([]);
    expect(p.tilfoej).toEqual([]);
  });

  it('markør, ingen kopi: «slettet-af-ejer» — ALDRIG «opret» igen', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Set(['A']),
    }))[0];
    expect(p.status).toBe('slettet-af-ejer');
    expect(p.medlemmer).toEqual([]);
    expect(p.tilfoej).toEqual([]);
  });

  it('markør + kopi: de manglende aktive tilføjes — og kun dem', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1', 'm2', 'm3'])],
      aktive: new Set(['e', 'm1', 'm2']),
      markoerer: new Set(['A']),
      kopier: new Map([['kopi_A', { ownerUid: 'e', memberUids: ['e', 'm1'] }]]),
    });
    expect(ligaKopiPlan(g)[0]).toMatchObject({ status: 'tilfoej', tilfoej: ['m2'] });
    // Alle allerede med: uændret.
    g.kopier.set('kopi_A', { ownerUid: 'e', memberUids: ['e', 'm1', 'm2'] });
    expect(ligaKopiPlan(g)[0]).toMatchObject({ status: 'uaendret', tilfoej: [] });
  });

  it('forladte (ikke aktive) og afviste kommer heller ikke med i en tilføjelse', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'forladt', 'afvist', 'ny'])],
      aktive: new Set(['e', 'afvist', 'ny']),
      afviste: new Set(['afvist']),
      markoerer: new Set(['A']),
      kopier: new Map([['kopi_A', { ownerUid: 'e', memberUids: ['e'] }]]),
    }))[0];
    expect(p.tilfoej).toEqual(['ny']);
  });

  it('«optaget»: en kopi uden markør — eller med en anden ejer end kildens — røres ALDRIG', () => {
    const kilde = [liga('A', 'e', ['e', 'm1'])];
    const aktive = new Set(['e', 'm1', 'squat']);
    const squat = new Map([['kopi_A', { ownerUid: 'squat', memberUids: ['squat'] }]]);
    expect(ligaKopiPlan(grundlag({ kildeLigaer: kilde, aktive, kopier: squat }))[0].status).toBe('optaget');
    expect(ligaKopiPlan(grundlag({ kildeLigaer: kilde, aktive, kopier: squat, markoerer: new Set(['A']) }))[0].status).toBe('optaget');
    // Uden markør hjælper det ikke, at ejeren passer: id'et alene beviser intet.
    const egen = new Map([['kopi_A', { ownerUid: 'e', memberUids: ['e'] }]]);
    const p = ligaKopiPlan(grundlag({ kildeLigaer: kilde, aktive, kopier: egen }))[0];
    expect(p.status).toBe('optaget');
    expect(p.tilfoej).toEqual([]);
  });

  it('navnet: typevagt og loft på 80 — et objekt vælter ikke planen', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e'], { name: { toString: null } }), liga('B', 'e', ['e'], { name: 'x'.repeat(200) })],
      aktive: new Set(['e']),
    }));
    expect(p[0].navn).toBe('');
    expect(p[1].navn).toHaveLength(80);
  });

  it('statusserne er præcis de seks, fladen kender', () => {
    expect(KOPI_STATUS).toEqual(['opret', 'tilfoej', 'venter-paa-ejer', 'slettet-af-ejer', 'uaendret', 'optaget']);
  });
});

describe('ligaKopiPlan — kunUid (triggeren)', () => {
  const kilde = [liga('A', 'e', ['e', 'm1', 'm2']), liga('B', 'm1', ['m1', 'e']), liga('C', 'x', ['x'])];
  it('tilføj: kun den nye spiller selv — aldrig de andre manglende', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: kilde, aktive: new Set(['e', 'm1', 'm2']), markoerer: new Set(['A']),
      kopier: new Map([['kopi_A', { ownerUid: 'e', memberUids: ['e'] }]]), kunUid: 'm1',
    }));
    // A: tilføj kun m1 (m2 mangler også, men det er knappens). B: m1 er ejer
    // uden markør → opret. C: m1 stod ikke i den.
    expect(p.map((x) => [x.kildeId, x.status, x.tilfoej, x.medlemmer])).toEqual([
      ['A', 'tilfoej', ['m1'], []],
      ['B', 'opret', [], ['m1', 'e']],
    ]);
  });

  it('opret kun når den nye spiller ER ejeren — et medlem opretter ingen kopi', () => {
    const p = ligaKopiPlan(grundlag({ kildeLigaer: kilde, aktive: new Set(['e', 'm1', 'm2']), kunUid: 'm2' }));
    expect(p).toEqual([]);
  });

  it('slettet / venter / optaget / uændret: intet for triggeren', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Set(['A']), kunUid: 'm1',
    });
    expect(ligaKopiPlan(g)).toEqual([]); // slettet
    g.kopier.set('kopi_A', { ownerUid: 'e', memberUids: ['e', 'm1'] });
    expect(ligaKopiPlan(g)).toEqual([]); // uændret
    expect(ligaKopiPlan({ ...g, markoerer: new Set(), kopier: new Map(), aktive: new Set(['m1']) })).toEqual([]); // venter
  });
});

// ---------------------------------------------------------------------------
// Firestore-attrap: stier → data. Tæller hver skrivning. create() og en batch
// med create() fejler med ALREADY_EXISTS (kode 6) — atomisk, som Firestore.
// ---------------------------------------------------------------------------
const FieldValue = {
  arrayUnion: (...v) => ({ __union: v }),
  serverTimestamp: () => '@ts',
};
function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const log = { skriv: [], laes: 0 };
  // Øjebliksbillede, som Firestore: data() ser dokumentet, som det var ved læsningen.
  const snap = (path) => {
    const v = data.has(path) ? structuredClone(data.get(path)) : undefined;
    return { id: path.split('/').pop(), ref: ref(path), exists: v !== undefined, data: () => (v === undefined ? undefined : structuredClone(v)) };
  };
  const anvend = (path, f) => {
    const cur = data.get(path) || {};
    for (const [k, v] of Object.entries(f)) {
      if (v && v.__union) cur[k] = [...new Set([...(Array.isArray(cur[k]) ? cur[k] : []), ...v.__union])];
      else cur[k] = v;
    }
    data.set(path, cur);
  };
  function ref(path) {
    return {
      path,
      get: async () => { log.laes += 1; return snap(path); },
      update: async (f) => {
        if (!data.has(path)) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
        log.skriv.push({ op: 'update', path, f }); anvend(path, f);
      },
      set: async (f) => { log.skriv.push({ op: 'set', path, f }); anvend(path, f); },
      delete: async () => { data.delete(path); },
      collection: (sub) => coll(`${path}/${sub}`),
    };
  }
  function coll(path) {
    const boern = () => [...data.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/')).sort();
    return {
      doc: (id) => ref(`${path}/${id}`),
      get: async () => { log.laes += 1; return { docs: boern().map(snap), empty: boern().length === 0 }; },
      where: (felt, op, v) => ({
        get: async () => {
          log.laes += 1;
          if (op !== 'array-contains') throw new Error(`faken kender ikke ${op}`);
          const docs = boern().filter((k) => (data.get(k)[felt] || []).includes(v)).map(snap);
          return { docs, empty: docs.length === 0 };
        },
      }),
    };
  }
  return {
    log,
    _data: data,
    collection: (navn) => coll(navn),
    getAll: async (...refs) => { log.laes += refs.length; return refs.map((r) => snap(r.path)); },
    batch: () => {
      const ops = [];
      return {
        create: (r, f) => ops.push({ path: r.path, f }),
        commit: async () => {
          if (ops.some((o) => data.has(o.path))) throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
          for (const o of ops) { log.skriv.push({ op: 'create', path: o.path, f: o.f }); data.set(o.path, structuredClone(o.f)); }
        },
      };
    },
  };
}

const ADMIN = { status: 'approved', role: 'globalAdmin', displayName: 'Admin' };
/** Efterår med to ligaer; foråret med forgænger. e1 ejer A, e2 ejer B. */
function verden(ekstra = {}) {
  return {
    'users/adm': ADMIN,
    'users/e1': { status: 'approved', displayName: 'Ejer Et' },
    'users/e2': { status: 'approved', displayName: 'Ejer To' },
    'users/m1': { status: 'approved', displayName: 'Mads' },
    'users/m2': { status: 'approved', displayName: 'Mia' },
    'users/afv': { status: 'rejected', displayName: 'Afvist' },
    'users/fl': { status: 'approved', displayName: 'Forladt' },
    'games/efteraar': { name: 'PL efterår' },
    'games/foraar': { name: 'PL forår', forgaenger: 'efteraar' },
    'games/efteraar/leagues/A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1', 'm1', 'm2', 'afv', 'fl'], code: 'HEMMELIGA', startRound: 5 },
    'games/efteraar/leagues/B': { name: 'Kollegerne', ownerUid: 'e2', memberUids: ['e2', 'm1'], code: 'HEMMELIGB' },
    'games/efteraar/players/e1': { uid: 'e1' },
    'games/efteraar/players/e2': { uid: 'e2' },
    // Foråret: e1, m1, afv og fl har meldt sig til; fl har forladt igen.
    'games/foraar/players/e1': { uid: 'e1' },
    'games/foraar/players/m1': { uid: 'm1' },
    'games/foraar/players/afv': { uid: 'afv' },
    'games/foraar/players/fl': { uid: 'fl', forladt: true },
    ...ekstra,
  };
}
const kald = (db, o = {}) => kopierLigaerCore(db, FieldValue, { uid: 'adm', gameId: 'foraar', loes: vi.fn(async () => {}), ...o });

describe('kopierLigaerCore — knappen', () => {
  it('tør-kørsel (dryRun:true): 0 skrivninger, statusserne pr. liga, og ALDRIG koden', async () => {
    const db = fakeDb(verden());
    const loes = vi.fn(async () => {});
    const svar = await kald(db, { dryRun: true, loes });
    expect(db.log.skriv).toEqual([]);
    expect(loes).not.toHaveBeenCalled();
    expect(svar.dryRun).toBe(true);
    expect(svar.kilde).toEqual({ id: 'efteraar', navn: 'PL efterår' });
    expect(svar.ligaer).toEqual([
      { kildeId: 'B', navn: 'Kollegerne', ejer: { uid: 'e2', navn: 'Ejer To' }, status: 'venter-paa-ejer', meldesInd: 0 },
      { kildeId: 'A', navn: 'Vennerne', ejer: { uid: 'e1', navn: 'Ejer Et' }, status: 'opret', meldesInd: 1 },
    ]);
    expect(svar.opretter).toBe(1);
    expect(svar.melderInd).toBe(1);
    const tekst = JSON.stringify(svar);
    expect(tekst).not.toContain('HEMMELIG');
    expect(tekst).not.toMatch(/"code"/);
  });

  it('våd kørsel: markør + kopi i ÉN batch, kun hvidlistede felter, kildens kode, ingen startRound', async () => {
    const db = fakeDb(verden());
    const loes = vi.fn(async () => {});
    const svar = await kald(db, { dryRun: false, loes });
    expect(svar.dryRun).toBe(false);
    expect(svar.skrevet).toEqual({ oprettet: 1, meldtInd: 1, fejl: [] });
    expect(db.log.skriv.map((w) => `${w.op} ${w.path}`)).toEqual([
      'create games/foraar/ligaKopier/A',
      'create games/foraar/leagues/kopi_A',
    ]);
    const kopi = db._data.get('games/foraar/leagues/kopi_A');
    expect(Object.keys(kopi).sort()).toEqual(['code', 'createdAt', 'memberUids', 'name', 'ownerUid']);
    expect(kopi).toEqual({ name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1', 'm1'], code: 'HEMMELIGA', createdAt: '@ts' });
    expect(db._data.get('games/foraar/ligaKopier/A')).toMatchObject({ kildeGameId: 'efteraar', kildeLeagueId: 'A', kopiId: 'kopi_A', af: 'adm' });
    // leagueIds skrives ALDRIG her (syncPlayerLeagues' job).
    expect(db.log.skriv.some((w) => w.path.includes('/players/') || 'leagueIds' in (w.f || {}))).toBe(false);
    // Svaret — også det våde — bærer aldrig koden.
    expect(JSON.stringify(svar)).not.toContain('HEMMELIG');
    // Ingen fejl → triggerens alarmer for spillet lukkes.
    expect(loes).toHaveBeenCalledWith(db, FieldValue, expect.objectContaining({ type: 'ligaKopi', gameId: 'foraar', aktuelleKampIds: [] }));
  });

  it('anden kørsel = 0 skrivninger; en senere tilmelding giver én arrayUnion', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const efterFoerste = db.log.skriv.length;
    const igen = await kald(db, { dryRun: false });
    expect(db.log.skriv.length).toBe(efterFoerste);
    expect(igen.ligaer.find((l) => l.kildeId === 'A').status).toBe('uaendret');
    expect(igen.skrevet).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    // m2 melder sig til → knappen melder kun hende ind.
    db._data.set('games/foraar/players/m2', { uid: 'm2' });
    const tredje = await kald(db, { dryRun: false });
    expect(tredje.skrevet.meldtInd).toBe(1);
    const sidste = db.log.skriv.at(-1);
    expect(sidste).toEqual({ op: 'update', path: 'games/foraar/leagues/kopi_A', f: { memberUids: { __union: ['m2'] } } });
  });

  it('en kopi, ejeren har slettet, GENOPSTÅR IKKE', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    db._data.delete('games/foraar/leagues/kopi_A');
    const n = db.log.skriv.length;
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A').status).toBe('slettet-af-ejer');
    expect(db.log.skriv.length).toBe(n);
    expect(db._data.has('games/foraar/leagues/kopi_A')).toBe(false);
  });

  it('en «optaget» kopi (oprettet af en anden spiller med kopiens id) røres ikke', async () => {
    const db = fakeDb(verden({ 'games/foraar/leagues/kopi_A': { name: 'Min', ownerUid: 'm1', memberUids: ['m1'], code: 'X' } }));
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A').status).toBe('optaget');
    expect(db.log.skriv).toEqual([]);
    expect(db._data.get('games/foraar/leagues/kopi_A').memberUids).toEqual(['m1']);
  });

  it('gaten: kun godkendt owner/globalAdmin; spillet skal have en forgænger, der findes', async () => {
    await expect(kald(fakeDb(verden({ 'users/adm': { status: 'approved', role: 'user' } })), { dryRun: true })).rejects.toThrow('not-admin');
    await expect(kald(fakeDb(verden({ 'users/adm': { status: 'pending', role: 'owner' } })), { dryRun: true })).rejects.toThrow('not-approved');
    await expect(kald(fakeDb(verden()), { uid: null, dryRun: true })).rejects.toThrow('unauthenticated');
    await expect(kald(fakeDb(verden()), { gameId: 'findesikke', dryRun: true })).rejects.toThrow('no-game');
    await expect(kald(fakeDb(verden({ 'games/foraar': { name: 'x' } })), { dryRun: true })).rejects.toThrow('no-source');
    await expect(kald(fakeDb(verden({ 'games/foraar': { name: 'x', forgaenger: 'foraar' } })), { dryRun: true })).rejects.toThrow('no-source');
    await expect(kald(fakeDb(verden({ 'games/foraar': { name: 'x', forgaenger: 'vaek' } })), { dryRun: true })).rejects.toThrow('no-source');
    expect(LEAGUE_ERR['no-source'][0]).toBe('failed-precondition');
  });

  it('kopiens id er deterministisk', () => {
    expect(kopiId('abc')).toBe('kopi_abc');
  });
});

describe('udfoerLigaKopiPlan — kapløb (ALREADY_EXISTS)', () => {
  const plan = [{ kildeId: 'A', kopiId: 'kopi_A', navn: 'Vennerne', ejerUid: 'e1', status: 'opret', medlemmer: ['e1', 'm1', 'm2'], tilfoej: [] }];
  const kilde = [{ id: 'A', data: { code: 'K' } }];

  it('den anden kørsel nåede først (markør + kopi med kildens ejer): de manglende meldes ind med arrayUnion', async () => {
    const db = fakeDb({
      'games/foraar/ligaKopier/A': { kopiId: 'kopi_A' },
      'games/foraar/leagues/kopi_A': { ownerUid: 'e1', memberUids: ['e1', 'm1'] },
    });
    const r = await udfoerLigaKopiPlan(db, FieldValue, { gameId: 'foraar', kildeId: 'efteraar', plan, kildeLigaer: kilde, af: 'adm' });
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    expect(db.log.skriv).toEqual([{ op: 'update', path: 'games/foraar/leagues/kopi_A', f: { memberUids: { __union: ['m2'] } } }]);
  });

  it('id\'et er taget UDEN markør: ingen skrivning — en fejl', async () => {
    const db = fakeDb({ 'games/foraar/leagues/kopi_A': { ownerUid: 'e1', memberUids: ['e1'] } });
    const r = await udfoerLigaKopiPlan(db, FieldValue, { gameId: 'foraar', kildeId: 'efteraar', plan, kildeLigaer: kilde, af: 'adm' });
    expect(r.oprettet).toBe(0);
    expect(r.fejl).toHaveLength(1);
    expect(db.log.skriv).toEqual([]);
    expect(db._data.has('games/foraar/ligaKopier/A')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Triggeren
// ---------------------------------------------------------------------------
describe('ligaKopiVedTilmeldingCore — triggeren', () => {
  const trig = (db, uid, o = {}) => ligaKopiVedTilmeldingCore(db, FieldValue, { gameId: 'foraar', uid, meld: vi.fn(async () => {}), ...o });

  it('spil UDEN evnen: intet læses ud over spillet, intet skrives', async () => {
    const db = fakeDb(verden({ 'games/foraar': { name: 'PL forår' } }));
    expect(await trig(db, 'm1')).toEqual({ sprunget: 'ingen-ligakopi' });
    expect(db.log.laes).toBe(1);
    expect(db.log.skriv).toEqual([]);
  });

  it('nyt medlem, kopien findes: KUN hun meldes ind', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'kopi_A' },
      'games/foraar/leagues/kopi_A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'], code: 'HEMMELIGA' },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    const r = await trig(db, 'm2');
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    // m1 er også aktiv og mangler — men det er knappens, ikke triggerens.
    expect(db.log.skriv).toEqual([{ op: 'update', path: 'games/foraar/leagues/kopi_A', f: { memberUids: { __union: ['m2'] } } }]);
  });

  it('en AFVIST bruger kommer ikke med — heller ikke som ejer', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'kopi_A' },
      'games/foraar/leagues/kopi_A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/efteraar/leagues/C': { name: 'Afvistes', ownerUid: 'afv', memberUids: ['afv', 'm1'], code: 'C' },
    }));
    const r = await trig(db, 'afv');
    expect(r).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
  });

  it('nyt medlem, kopien findes ikke (ejeren aktiv): triggeren opretter IKKE', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/m2': { uid: 'm2' } }));
    await trig(db, 'm2');
    expect(db.log.skriv).toEqual([]);
  });

  it('den nye spiller ER ejeren, ingen markør: kopien oprettes med alle aktive medlemmer', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' } }));
    const r = await trig(db, 'e2');
    expect(r).toEqual({ oprettet: 1, meldtInd: 1, fejl: [] });
    expect(db._data.get('games/foraar/leagues/kopi_B')).toEqual({
      name: 'Kollegerne', ownerUid: 'e2', memberUids: ['e2', 'm1'], code: 'HEMMELIGB', createdAt: '@ts',
    });
    expect(db._data.get('games/foraar/ligaKopier/B').af).toBe('tilmelding:e2');
    // A (ejer e1) røres ikke af e2's tilmelding, selv om den mangler.
    expect(db._data.has('games/foraar/leagues/kopi_A')).toBe(false);
  });

  it('ejeren har slettet kopien: hans egen tilmelding genskaber den ikke', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' }, 'games/foraar/ligaKopier/B': { kopiId: 'kopi_B' } }));
    await trig(db, 'e2');
    expect(db.log.skriv).toEqual([]);
  });

  it('en fejl er IKKE tavs: alarmen ligaKopi meldes med næste skridt — og triggeren kaster ikke', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'kopi_A' },
      'games/foraar/leagues/kopi_A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    // Kopien forsvinder mellem planen og skrivningen → update fejler.
    const getAll = db.getAll;
    db.getAll = async (...r) => { const ud = await getAll(...r); db._data.delete('games/foraar/leagues/kopi_A'); return ud; };
    const meld = vi.fn(async () => {});
    const r = await trig(db, 'm2', { meld, nowMs: 42 });
    expect(r.fejl).toHaveLength(1);
    expect(meld).toHaveBeenCalledTimes(1);
    const a = meld.mock.calls[0][2];
    expect(a).toMatchObject({ type: 'ligaKopi', gameId: 'foraar', kampId: 'm2', nowMs: 42 });
    expect(a.besked).toContain('«PL forår»');
    expect(a.besked).toContain('🔁 Kopiér ligaerne — vis hvad der sker');
    expect(a.besked).toContain('Admin → 🧑‍🤝‍🧑 Liga-medlemmer');
    // En alarm, der ikke kan skrives, vælter heller ikke triggeren.
    db.getAll = async (...x) => { const ud = await getAll(...x); db._data.delete('games/foraar/leagues/kopi_A'); return ud; };
    db._data.set('games/foraar/leagues/kopi_A', { ownerUid: 'e1', memberUids: ['e1'] });
    await expect(trig(db, 'm2', { meld: async () => { throw new Error('nede'); } })).resolves.toMatchObject({ fejl: [expect.any(String)] });
  });
});

// ---------------------------------------------------------------------------
// Rørføringen i index.js (kan ikke importeres uden firebase-functions).
// ---------------------------------------------------------------------------
describe('index.js — rørføringen', () => {
  const kilde = readFileSync(new URL('./index.js', import.meta.url), 'utf8');

  it('triggeren er onDocumentCreated på players — IKKE onDocumentWritten (en tilbagevenden fra forladt er en update)', () => {
    expect(kilde).toMatch(/exports\.ligaKopiVedTilmelding = onDocumentCreated\(\s*\{ document: 'games\/\{gameId\}\/players\/\{uid\}'/);
    const udsnit = kilde.split('exports.ligaKopiVedTilmelding')[1].split('exports.')[0];
    expect(udsnit).not.toContain('onDocumentWritten');
    expect(udsnit).toContain('ligaKopiVedTilmeldingCore(');
  });

  it('callablen tørkører som standard og sender dryRun videre til kernen', () => {
    const udsnit = kilde.split('exports.kopierLigaerFraForgaenger')[1].split('exports.')[0];
    expect(udsnit).toMatch(/^ = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/);
    expect(udsnit).toContain('const dryRun = dryRunFraKald(request.data);');
    expect(udsnit).toContain('kopierLigaerCore(getFirestore(), FieldValue, { uid, gameId, dryRun })');
    expect(udsnit).toContain('LEAGUE_ERR[err.message]');
  });
});
