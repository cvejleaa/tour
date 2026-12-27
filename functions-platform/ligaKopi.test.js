// ---------------------------------------------------------------------------
// LIGA-KOPIEN (PL-foråret arver efterårets ligaer) — kernen, knappen og
// triggeren. Alle beslutninger bor i gameLeagues.ligaKopiPlan; her bindes de:
//
//   - medlemmer = kildens memberUids ∩ aktive spillere ∖ afviste (forladte og
//     afviste kommer aldrig med — medlemskab afgør, hvem der ser hvis tips)
//   - ejeren skal være aktiv, ellers «venter-paa-ejer»
//   - markøren er nøglen: en kopi, ejeren har slettet, genopstår ALDRIG
//   - kopiens id er TILFÆLDIGT og står i markøren — ingen kan plante under det
//   - markøren husker, hvem kopien har meldt ind (tilbudt): den, der har
//     forladt kopien eller er fjernet, meldes ALDRIG ind igen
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
  ligaKopiPlan, kopierLigaerCore, ligaKopiVedTilmeldingCore, udfoerLigaKopiPlan, KOPI_STATUS, LEAGUE_ERR, taelLigaKopiAlarmer,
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
/** En markør i planens form: kopiens (tilfældige) id og hvem kopien har meldt ind. */
const mk = (kopiId, tilbudt = []) => ({ kopiId, tilbudt: new Set(tilbudt) });
const grundlag = (o = {}) => ({
  kildeLigaer: [], markoerer: new Map(), kopier: new Map(), aktive: new Set(), afviste: new Set(), ...o,
});

describe('ligaKopiPlan — medlemmerne', () => {
  it('opret: kildens medlemmer ∩ aktive ∖ afviste — ejeren først; id\'et vælges først ved skrivningen', () => {
    const plan = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['m1', 'e', 'm2', 'm3', 'm4'])],
      aktive: new Set(['e', 'm1', 'm3', 'm4', 'fremmed']),
      afviste: new Set(['m4']),
    }));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ kildeId: 'A', kopiId: null, status: 'opret', ejerUid: 'e' });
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

  it('markør, ingen kopi: «slettet-af-ejer» — ALDRIG «opret» igen (også en markør uden kopiId)', () => {
    for (const m of [mk('X', ['e']), mk(null)]) {
      const p = ligaKopiPlan(grundlag({
        kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Map([['A', m]]),
      }))[0];
      expect(p.status).toBe('slettet-af-ejer');
      expect(p.medlemmer).toEqual([]);
      expect(p.tilfoej).toEqual([]);
    }
  });

  it('markør + kopi: kopien findes under MARKØRENS id; de manglende aktive tilføjes — og kun dem', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1', 'm2', 'm3'])],
      aktive: new Set(['e', 'm1', 'm2']),
      markoerer: new Map([['A', mk('X', ['e', 'm1'])]]),
      kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e', 'm1'] }]]),
    });
    expect(ligaKopiPlan(g)[0]).toMatchObject({ status: 'tilfoej', tilfoej: ['m2'], kopiId: 'X' });
    // Alle allerede med: uændret.
    g.kopier.set('X', { ownerUid: 'e', memberUids: ['e', 'm1', 'm2'] });
    expect(ligaKopiPlan(g)[0]).toMatchObject({ status: 'uaendret', tilfoej: [] });
  });

  it('forladte (ikke aktive) og afviste kommer heller ikke med i en tilføjelse', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'forladt', 'afvist', 'ny'])],
      aktive: new Set(['e', 'afvist', 'ny']),
      afviste: new Set(['afvist']),
      markoerer: new Map([['A', mk('X', ['e'])]]),
      kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e'] }]]),
    }))[0];
    expect(p.tilfoej).toEqual(['ny']);
  });

  it('TILBUDT: den, kopien allerede har meldt ind, og som siden har forladt den, meldes IKKE ind igen', () => {
    // b stod i kilden, blev meldt ind (tilbudt), forlod så kopien — aktiv i spillet.
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'b', 'c'])],
      aktive: new Set(['e', 'b', 'c']),
      markoerer: new Map([['A', mk('X', ['e', 'b'])]]),
      kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e'] }]]),
    }))[0];
    expect(p.tilfoej).toEqual(['c']);
    expect(p.status).toBe('tilfoej');
  });

  it('navnet: typevagt og loft på 80 — et objekt vælter ikke planen', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e'], { name: { toString: null } }), liga('B', 'e', ['e'], { name: 'x'.repeat(200) })],
      aktive: new Set(['e']),
    }));
    expect(p[0].navn).toBe('');
    expect(p[1].navn).toHaveLength(80);
  });

  it('statusserne er præcis de fem, fladen kender', () => {
    expect(KOPI_STATUS).toEqual(['opret', 'tilfoej', 'venter-paa-ejer', 'slettet-af-ejer', 'uaendret']);
  });
});

describe('ligaKopiPlan — kunUid (triggeren)', () => {
  const kilde = [liga('A', 'e', ['e', 'm1', 'm2']), liga('B', 'm1', ['m1', 'e']), liga('C', 'x', ['x'])];
  it('tilføj: kun den nye spiller selv — aldrig de andre manglende', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: kilde, aktive: new Set(['e', 'm1', 'm2']), markoerer: new Map([['A', mk('X', ['e'])]]),
      kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e'] }]]), kunUid: 'm1',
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

  it('slettet / venter / uændret / allerede tilbudt: intet for triggeren', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Map([['A', mk('X', ['e'])]]), kunUid: 'm1',
    });
    expect(ligaKopiPlan(g)).toEqual([]); // slettet
    g.kopier.set('X', { ownerUid: 'e', memberUids: ['e', 'm1'] });
    expect(ligaKopiPlan(g)).toEqual([]); // uændret
    g.kopier.set('X', { ownerUid: 'e', memberUids: ['e'] });
    g.markoerer.set('A', mk('X', ['e', 'm1']));
    expect(ligaKopiPlan(g)).toEqual([]); // har forladt kopien
    expect(ligaKopiPlan({ ...g, markoerer: new Map(), kopier: new Map(), aktive: new Set(['m1']) })).toEqual([]); // venter
  });
});

// ---------------------------------------------------------------------------
// Firestore-attrap: stier → data. Tæller hver skrivning og læsning. create()
// i en batch fejler med ALREADY_EXISTS (kode 6), update() på et dokument, der
// ikke findes, med NOT_FOUND (kode 5) — atomisk, som Firestore. doc() uden id
// giver et auto-id (som Firestore: ingen kender det på forhånd).
// ---------------------------------------------------------------------------
const FieldValue = {
  arrayUnion: (...v) => ({ __union: v }),
  serverTimestamp: () => '@ts',
};
function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const log = { skriv: [], laes: 0 };
  let auto = 0;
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
      id: path.split('/').pop(),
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
    const forespoergsel = (filtre) => ({
      where: (felt, op, v) => forespoergsel([...filtre, [felt, op, v]]),
      get: async () => {
        log.laes += 1;
        const docs = boern().filter((k) => filtre.every(([felt, op, v]) => {
          const d = data.get(k);
          if (op === 'array-contains') return (d[felt] || []).includes(v);
          if (op === '==') return v === null ? d[felt] == null : d[felt] === v;
          throw new Error(`faken kender ikke ${op}`);
        })).map(snap);
        return { docs, empty: docs.length === 0 };
      },
    });
    return {
      doc: (id) => ref(`${path}/${id ?? `auto${(auto += 1)}`}`),
      get: async () => { log.laes += 1; return { docs: boern().map(snap), empty: boern().length === 0 }; },
      where: (felt, op, v) => forespoergsel([[felt, op, v]]),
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
        create: (r, f) => ops.push({ op: 'create', path: r.path, f }),
        update: (r, f) => ops.push({ op: 'update', path: r.path, f }),
        commit: async () => {
          if (ops.some((o) => o.op === 'create' && data.has(o.path))) throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
          if (ops.some((o) => o.op === 'update' && !data.has(o.path))) throw Object.assign(new Error('5 NOT_FOUND: No document to update'), { code: 5 });
          for (const o of ops) {
            log.skriv.push({ op: o.op, path: o.path, f: o.f });
            if (o.op === 'create') data.set(o.path, structuredClone(o.f)); else anvend(o.path, o.f);
          }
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
const kald = (db, o = {}) => kopierLigaerCore(db, FieldValue, {
  uid: 'adm', gameId: 'foraar', loes: vi.fn(async () => ({ lukket: 0 })), taelAlarmer: vi.fn(async () => 0), ...o,
});
/** Kopiens (tilfældige) id — læst af markøren, det eneste sted, den står. */
const kopiAf = (db, kildeLigaId) => db._data.get(`games/foraar/ligaKopier/${kildeLigaId}`)?.kopiId;

describe('kopierLigaerCore — knappen', () => {
  it('tør-kørsel (dryRun:true): 0 skrivninger, statusserne pr. liga, NAVNENE på dem, der meldes ind — og ALDRIG koden', async () => {
    const db = fakeDb(verden());
    const loes = vi.fn(async () => ({ lukket: 0 }));
    const svar = await kald(db, { dryRun: true, loes, taelAlarmer: vi.fn(async () => 2) });
    expect(db.log.skriv).toEqual([]);
    expect(loes).not.toHaveBeenCalled();
    expect(svar.dryRun).toBe(true);
    expect(svar.kilde).toEqual({ id: 'efteraar', navn: 'PL efterår' });
    expect(svar.ligaer).toEqual([
      { kildeId: 'B', navn: 'Kollegerne', ejer: { uid: 'e2', navn: 'Ejer To' }, status: 'venter-paa-ejer', meldesInd: 0, nye: [] },
      { kildeId: 'A', navn: 'Vennerne', ejer: { uid: 'e1', navn: 'Ejer Et' }, status: 'opret', meldesInd: 1, nye: ['Mads'] },
    ]);
    expect(svar.opretter).toBe(1);
    expect(svar.melderInd).toBe(1);
    expect(svar.aabneAlarmer).toBe(2);
    const tekst = JSON.stringify(svar);
    expect(tekst).not.toContain('HEMMELIG');
    expect(tekst).not.toMatch(/"code"/);
  });

  it('våd kørsel: markør + kopi i ÉN batch under et TILFÆLDIGT id, kun hvidlistede felter, kildens kode, ingen startRound', async () => {
    const db = fakeDb(verden());
    const loes = vi.fn(async () => ({ lukket: 3 }));
    const svar = await kald(db, { dryRun: false, loes });
    expect(svar.dryRun).toBe(false);
    expect(svar.skrevet).toEqual({ oprettet: 1, meldtInd: 1, fejl: [] });
    expect(svar.lukkedeAlarmer).toBe(3);
    const id = kopiAf(db, 'A');
    expect(id).toMatch(/^auto\d+$/);
    expect(db.log.skriv.map((w) => `${w.op} ${w.path}`)).toEqual([
      'create games/foraar/ligaKopier/A',
      `create games/foraar/leagues/${id}`,
    ]);
    const kopi = db._data.get(`games/foraar/leagues/${id}`);
    expect(Object.keys(kopi).sort()).toEqual(['code', 'createdAt', 'memberUids', 'name', 'ownerUid']);
    expect(kopi).toEqual({ name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1', 'm1'], code: 'HEMMELIGA', createdAt: '@ts' });
    // Markøren husker, hvem kopien har meldt ind — ejeren med.
    expect(db._data.get('games/foraar/ligaKopier/A')).toMatchObject({
      kildeGameId: 'efteraar', kildeLeagueId: 'A', kopiId: id, tilbudt: ['e1', 'm1'], af: 'adm',
    });
    // leagueIds skrives ALDRIG her (syncPlayerLeagues' job).
    expect(db.log.skriv.some((w) => w.path.includes('/players/') || 'leagueIds' in (w.f || {}))).toBe(false);
    // Svaret — også det våde — bærer aldrig koden.
    expect(JSON.stringify(svar)).not.toContain('HEMMELIG');
    // Ingen fejl → triggerens alarmer for spillet lukkes.
    expect(loes).toHaveBeenCalledWith(db, FieldValue, expect.objectContaining({ type: 'ligaKopi', gameId: 'foraar', aktuelleKampIds: [] }));
  });

  // SECURITY (bekræftet i emulatoren): med det forudsigelige id kopi_{kilde}
  // kunne et medlem oprette ligaen først, plante afgjorte spørgsmål med egne
  // svar, slette den — og kopien blev oprettet oven på dem. Underkollektioner
  // overlever forælderens sletning, så de forældreløse dokumenter ligger her.
  it('PLANTEDE dokumenter under det gamle forudsigelige id arves IKKE: kopien får et andet id', async () => {
    const db = fakeDb(verden({
      'games/foraar/leagues/kopi_A/questions/q1': { tekst: 'Plantet', points: 100, facit: 'ja' },
      'games/foraar/leagues/kopi_A/questionAnswers/m1_q1': { svar: 'ja' },
    }));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    expect(id).toBeTruthy();
    expect(id).not.toBe('kopi_A');
    expect(db._data.has(`games/foraar/leagues/${id}`)).toBe(true);
    expect(db._data.has('games/foraar/leagues/kopi_A')).toBe(false);
    expect([...db._data.keys()].filter((k) => k.startsWith(`games/foraar/leagues/${id}/`))).toEqual([]);
  });

  it('anden kørsel = 0 skrivninger; en senere tilmelding giver ÉN batch: arrayUnion på kopien OG markørens tilbudt', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    const efterFoerste = db.log.skriv.length;
    const igen = await kald(db, { dryRun: false });
    expect(db.log.skriv.length).toBe(efterFoerste);
    expect(igen.ligaer.find((l) => l.kildeId === 'A').status).toBe('uaendret');
    expect(igen.skrevet).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    // m2 melder sig til → knappen melder kun hende ind.
    db._data.set('games/foraar/players/m2', { uid: 'm2' });
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'tilfoej', meldesInd: 1, nye: ['Mia'] });
    const tredje = await kald(db, { dryRun: false });
    expect(tredje.skrevet.meldtInd).toBe(1);
    expect(db.log.skriv.slice(efterFoerste)).toEqual([
      { op: 'update', path: `games/foraar/leagues/${id}`, f: { memberUids: { __union: ['m2'] } } },
      { op: 'update', path: 'games/foraar/ligaKopier/A', f: { tilbudt: { __union: ['m2'] } } },
    ]);
  });

  // QC + SECURITY: knappen er alarmens anviste remedie og «kan trykkes igen
  // når som helst» — den må ikke melde den ind igen, der selv er gået, er
  // fjernet af admin, eller har forladt spillet og er kommet tilbage.
  it('den, der har FORLADT kopien (eller er fjernet), meldes IKKE ind igen ved et nyt tryk', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    // m1 forlader kopien («Forlad liga» / admins «Fjern» — samme effekt).
    db._data.get(`games/foraar/leagues/${id}`).memberUids = ['e1'];
    // … forlader spillet og kommer tilbage (aktiv igen).
    db._data.set('games/foraar/players/m1', { uid: 'm1', forladt: true });
    db._data.set('games/foraar/players/m1', { uid: 'm1' });
    const n = db.log.skriv.length;
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'uaendret', meldesInd: 0, nye: [] });
    expect(db.log.skriv.length).toBe(n);
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1']);
  });

  it('en kopi, ejeren har slettet, GENOPSTÅR IKKE', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    db._data.delete(`games/foraar/leagues/${id}`);
    const n = db.log.skriv.length;
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A').status).toBe('slettet-af-ejer');
    expect(db.log.skriv.length).toBe(n);
    expect([...db._data.keys()].filter((k) => /^games\/foraar\/leagues\/[^/]+$/.test(k))).toEqual([]);
  });

  // TM-fund (blokerende): fejlgrenen var uprøvet — `if (!skrevet.fejl.length)`
  // kunne blive `if (true)`, og en mislykket reparation lukkede alarmen, der er
  // det eneste spor efter en tabt tilmelding.
  it('våd kørsel med en FEJLET liga: skrevet.fejl er udfyldt, og alarmerne lukkes IKKE', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    db._data.set('games/foraar/players/m2', { uid: 'm2' });
    // Kopien forsvinder mellem planen og skrivningen → update fejler.
    const getAll = db.getAll;
    db.getAll = async (...r) => {
      const ud = await getAll(...r);
      if (r.some((x) => x.path === `games/foraar/leagues/${id}`)) db._data.delete(`games/foraar/leagues/${id}`);
      return ud;
    };
    const loes = vi.fn(async () => ({ lukket: 1 }));
    const svar = await kald(db, { dryRun: false, loes });
    expect(svar.skrevet.fejl).toEqual([{ kildeId: 'A', navn: 'Vennerne', besked: expect.stringContaining('NOT_FOUND') }]);
    expect(svar.skrevet.meldtInd).toBe(0);
    expect(loes).not.toHaveBeenCalled();
    expect(svar.lukkedeAlarmer).toBe(0);
    // Markøren husker heller ikke m2 — hun kan meldes ind ved næste tryk.
    expect(db._data.get('games/foraar/ligaKopier/A').tilbudt).toEqual(['e1', 'm1']);
  });

  it('intet at gøre, men åbne alarmer: den våde kørsel skriver intet og LUKKER dem (ellers står de for evigt)', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const n = db.log.skriv.length;
    const loes = vi.fn(async () => ({ lukket: 1 }));
    const svar = await kald(db, { dryRun: false, loes });
    expect(svar.opretter + svar.melderInd).toBe(0);
    expect(db.log.skriv.length).toBe(n);
    expect(loes).toHaveBeenCalledTimes(1);
    expect(svar.lukkedeAlarmer).toBe(1);
  });

  it('kan alarmerne ikke lukkes eller tælles, kommer svaret alligevel', async () => {
    const db = fakeDb(verden());
    const svar = await kald(db, {
      dryRun: false,
      loes: async () => { throw new Error('nede'); },
      taelAlarmer: async () => { throw new Error('nede'); },
    });
    expect(svar.skrevet.oprettet).toBe(1);
    expect(svar.aabneAlarmer).toBeNull();
    expect(svar.lukkedeAlarmer).toBe(0);
  });

  it('taelLigaKopiAlarmer: kun ÅBNE ligaKopi-alarmer for DETTE spil', async () => {
    const db = fakeDb({
      'driftAlarmer/foraar_m1_ligaKopi': { gameId: 'foraar', type: 'ligaKopi', loestAt: null },
      'driftAlarmer/foraar_m2_ligaKopi': { gameId: 'foraar', type: 'ligaKopi', loestAt: null },
      'driftAlarmer/foraar_m3_ligaKopi': { gameId: 'foraar', type: 'ligaKopi', loestAt: 5 },
      'driftAlarmer/andet_m1_ligaKopi': { gameId: 'andet', type: 'ligaKopi', loestAt: null },
      'driftAlarmer/foraar_koersel': { gameId: 'foraar', type: 'koersel', loestAt: null },
    });
    expect(await taelLigaKopiAlarmer(db, 'foraar')).toBe(2);
  });

  it('ejeren slås op, også når han ikke står i kildens memberUids', async () => {
    const db = fakeDb(verden({
      'games/efteraar/leagues/A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['m1'], code: 'HEMMELIGA' },
    }));
    const svar = await kald(db, { dryRun: true });
    expect(svar.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'opret', nye: ['Mads'] });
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
});

describe('udfoerLigaKopiPlan — kapløb (markøren er låsen: ALREADY_EXISTS)', () => {
  const plan = [{ kildeId: 'A', kopiId: null, navn: 'Vennerne', ejerUid: 'e1', status: 'opret', medlemmer: ['e1', 'm1', 'm2', 'b'], tilfoej: [] }];
  const kilde = [{ id: 'A', data: { code: 'K' } }];
  const koer = (db) => udfoerLigaKopiPlan(db, FieldValue, { gameId: 'foraar', kildeId: 'efteraar', plan, kildeLigaer: kilde, af: 'adm' });

  it('den anden kørsel nåede først: de manglende — som DENS kopi aldrig har meldt ind — meldes ind i den', async () => {
    const db = fakeDb({
      // b blev meldt ind af den anden kørsel og har allerede forladt kopien.
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1', 'm1', 'b'] },
      'games/foraar/leagues/X': { ownerUid: 'e1', memberUids: ['e1', 'm1'] },
    });
    const r = await koer(db);
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    expect(db.log.skriv).toEqual([
      { op: 'update', path: 'games/foraar/leagues/X', f: { memberUids: { __union: ['m2'] } } },
      { op: 'update', path: 'games/foraar/ligaKopier/A', f: { tilbudt: { __union: ['m2'] } } },
    ]);
    // Ingen anden kopi blev oprettet ved siden af.
    expect([...db._data.keys()].filter((k) => k.startsWith('games/foraar/leagues/'))).toEqual(['games/foraar/leagues/X']);
  });

  it('markøren findes, men kopien har en ANDEN ejer end kildens: 0 skrivninger og en fejl', async () => {
    const db = fakeDb({
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['m9'] },
      'games/foraar/leagues/X': { ownerUid: 'm9', memberUids: ['m9'] },
    });
    const r = await koer(db);
    expect(r.oprettet).toBe(0);
    expect(r.meldtInd).toBe(0);
    expect(r.fejl).toHaveLength(1);
    expect(db.log.skriv).toEqual([]);
    expect(db._data.get('games/foraar/leagues/X').memberUids).toEqual(['m9']);
  });

  it('markøren findes, men kopien er væk: 0 skrivninger og en fejl', async () => {
    const db = fakeDb({ 'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1'] } });
    const r = await koer(db);
    expect(r.fejl).toHaveLength(1);
    expect(db.log.skriv).toEqual([]);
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

  it('nyt medlem, kopien findes: KUN hun meldes ind — og markøren husker hende', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'], code: 'HEMMELIGA' },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    const r = await trig(db, 'm2');
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    // m1 er også aktiv og mangler — men det er knappens, ikke triggerens.
    expect(db.log.skriv).toEqual([
      { op: 'update', path: 'games/foraar/leagues/X', f: { memberUids: { __union: ['m2'] } } },
      { op: 'update', path: 'games/foraar/ligaKopier/A', f: { tilbudt: { __union: ['m2'] } } },
    ]);
  });

  it('har hun forladt kopien før (sletter og genopretter sit players-dokument): meldes IKKE ind igen', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1', 'm2'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    expect(await trig(db, 'm2')).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
  });

  it('en AFVIST bruger kommer ikke med — heller ikke som ejer', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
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

  it('den nye spiller ER ejeren, ingen markør: kopien oprettes (tilfældigt id) med alle aktive medlemmer', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' } }));
    const r = await trig(db, 'e2');
    expect(r).toEqual({ oprettet: 1, meldtInd: 1, fejl: [] });
    const id = kopiAf(db, 'B');
    expect(id).toMatch(/^auto\d+$/);
    expect(db._data.get(`games/foraar/leagues/${id}`)).toEqual({
      name: 'Kollegerne', ownerUid: 'e2', memberUids: ['e2', 'm1'], code: 'HEMMELIGB', createdAt: '@ts',
    });
    expect(db._data.get('games/foraar/ligaKopier/B')).toMatchObject({ af: 'tilmelding:e2', tilbudt: ['e2', 'm1'] });
    // A (ejer e1) røres ikke af e2's tilmelding, selv om den mangler.
    expect(db._data.has('games/foraar/ligaKopier/A')).toBe(false);
  });

  it('ejeren har slettet kopien: hans egen tilmelding genskaber den ikke', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' }, 'games/foraar/ligaKopier/B': { kopiId: 'Y', tilbudt: ['e2'] } }));
    await trig(db, 'e2');
    expect(db.log.skriv).toEqual([]);
  });

  it('en fejl er IKKE tavs: alarmen ligaKopi meldes med spillerens navn og næste skridt — og triggeren kaster ikke', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X', tilbudt: ['e1'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    // Kopien forsvinder mellem planen og skrivningen → update fejler.
    const getAll = db.getAll;
    const forsvind = async (...r) => {
      const ud = await getAll(...r);
      if (r.some((x) => x.path === 'games/foraar/leagues/X')) db._data.delete('games/foraar/leagues/X');
      return ud;
    };
    db.getAll = forsvind;
    const meld = vi.fn(async () => {});
    const r = await trig(db, 'm2', { meld, nowMs: 42 });
    expect(r.fejl).toHaveLength(1);
    expect(meld).toHaveBeenCalledTimes(1);
    const a = meld.mock.calls[0][2];
    expect(a).toMatchObject({ type: 'ligaKopi', gameId: 'foraar', kampId: 'm2', nowMs: 42 });
    expect(a.besked).toMatch(/^«Mia» meldte sig til «PL forår», men kom ikke med i sine ligaer fra det forrige spil: /);
    expect(a.besked).toContain('Vælg spillet under Admin → 🧑‍🤝‍🧑 Liga-medlemmer og tryk «🔁 Kopiér ligaerne — vis hvad der sker».');
    expect(a.besked).toContain('Tør-kørslen viser, hvem der mangler i hvilke ligaer');
    expect(a.besked).toContain('lukker alarmen — også når intet mangler længere.');
    // En alarm, der ikke kan skrives, vælter heller ikke triggeren.
    db._data.set('games/foraar/leagues/X', { ownerUid: 'e1', memberUids: ['e1'] });
    await expect(trig(db, 'm2', { meld: async () => { throw new Error('nede'); } })).resolves.toMatchObject({ fejl: [expect.any(String)] });
  });

  it('kan navnet ikke slås op, meldes alarmen alligevel — som «En ny spiller»', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/m2': { uid: 'm2' } }));
    // Grundlaget fejler (første getAll), og navneopslaget (næste) fejler også.
    db.getAll = async () => { throw new Error('læsning nede'); };
    const meld = vi.fn(async () => {});
    const r = await trig(db, 'm2', { meld });
    expect(r).toEqual({ fejl: ['læsning nede'] });
    expect(meld.mock.calls[0][2].besked).toMatch(/^En ny spiller meldte sig til «PL forår», men kom ikke med i sine ligaer fra det forrige spil: læsning nede\. /);
  });
});

// ---------------------------------------------------------------------------
// Rørføringen i index.js (kan ikke importeres uden firebase-functions).
// ---------------------------------------------------------------------------
describe('index.js — rørføringen', () => {
  const kilde = readFileSync(new URL('./index.js', import.meta.url), 'utf8');

  it('triggeren er onDocumentCreated på players — IKKE onDocumentWritten — og giver event-parametrene ordret videre', () => {
    expect(kilde).toMatch(/exports\.ligaKopiVedTilmelding = onDocumentCreated\(\s*\{ document: 'games\/\{gameId\}\/players\/\{uid\}'/);
    const udsnit = kilde.split('exports.ligaKopiVedTilmelding')[1].split('exports.')[0];
    expect(udsnit).not.toContain('onDocumentWritten');
    // TM-fund: `const uid = 'x'` gav grøn suite — og ingen blev meldt ind, uden alarm.
    expect(udsnit).toContain('const { gameId, uid } = event.params;');
    expect(udsnit).toContain('ligaKopiVedTilmeldingCore(getFirestore(), FieldValue, { gameId, uid })');
    expect(udsnit.match(/\buid\s*=/g)).toBeNull();
    expect(udsnit.match(/\bgameId\s*=/g)).toBeNull();
  });

  it('callablen tørkører som standard og sender dryRun videre til kernen', () => {
    const udsnit = kilde.split('exports.kopierLigaerFraForgaenger')[1].split('exports.')[0];
    expect(udsnit).toMatch(/^ = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/);
    expect(udsnit).toContain('const dryRun = dryRunFraKald(request.data);');
    expect(udsnit).toContain('kopierLigaerCore(getFirestore(), FieldValue, { uid, gameId, dryRun })');
    expect(udsnit).toContain('LEAGUE_ERR[err.message]');
  });
});
