// ---------------------------------------------------------------------------
// LIGA-KOPIEN (PL-foråret arver efterårets ligaer) — kernen, knappen og
// triggeren. Alle beslutninger bor i gameLeagues.ligaKopiPlan; her bindes de:
//
//   - medlemmer = kildens memberUids ∩ aktive spillere ∖ afviste (forladte og
//     afviste kommer aldrig med — medlemskab afgør, hvem der ser hvis tips)
//   - ejeren skal være aktiv, ellers «venter-paa-ejer»
//   - markøren er nøglen: en kopi, ejeren har slettet, genopstår ALDRIG
//   - kopiens id er TILFÆLDIGT og står i markøren — ingen kan plante under det
//   - markøren husker AFGANGEN (udmeldte, skrevet af syncPlayerLeagues via
//     huskKopiAfgangCore): den, der har forladt kopien, er fjernet eller har
//     forladt spillet, meldes ALDRIG ind igen — uanset hvordan hun kom ind
//     (kopien, ligakoden, «Meld ind»)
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
  huskKopiAfgangCore, redeemLeagueCodeCore, saetLigaMedlemCore, valgFraKald,
} = require('./gameLeagues');
const { forladSpilCore } = require('./forladSpil');
const { membershipDelta } = require('./playerLeagues');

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
/** En markør i planens form: kopiens (tilfældige) id og hvem der har forladt kopien. */
const mk = (kopiId, udmeldte = []) => ({ kopiId, udmeldte: new Set(udmeldte) });
/**
 * FIXTUREN VÆLGER EKSPLICIT: uden andet angivet er hver kildeliga VALGT (et
 * valg-dokument med valgt:true) — så de gamle tests handler om resten af
 * planen. Standarden i ligaKopiPlan selv er «intet valg»; den bindes af
 * describe-blokken «valget» med `valg: new Map()`.
 */
const grundlag = (o = {}) => ({
  kildeLigaer: [], markoerer: new Map(), kopier: new Map(), aktive: new Set(), afviste: new Set(),
  valg: new Map((o.kildeLigaer || []).map((l) => [l.id, true])), ...o,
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
    for (const m of [mk('X'), mk('X', ['m1']), mk(null)]) {
      const p = ligaKopiPlan(grundlag({
        kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Map([['A', m]]),
      }))[0];
      expect(p.status).toBe('slettet-af-ejer');
      expect(p.medlemmer).toEqual([]);
      expect(p.tilfoej).toEqual([]);
    }
  });

  // Ejeren sletter kopien, et tidligere medlem opretter en liga under samme id
  // (reglerne tillader et vilkårligt liga-id). Uden ejer-tjekket meldte planen
  // nye spillere ind i HENDES liga — uden samtykke (Security på 8b3e70c).
  it('markør + liga under kopiens id med en ANDEN ejer: «slettet-af-ejer», ingen meldes ind', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1', 'n'])], aktive: new Set(['e', 'm1', 'n']),
      markoerer: new Map([['A', mk('X')]]),
      kopier: new Map([['X', { ownerUid: 'm1', memberUids: ['m1'] }]]),
    }))[0];
    expect(p.status).toBe('slettet-af-ejer');
    expect(p.tilfoej).toEqual([]);
    const kun = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1', 'n'])], aktive: new Set(['e', 'm1', 'n']),
      markoerer: new Map([['A', mk('X')]]),
      kopier: new Map([['X', { ownerUid: 'm1', memberUids: ['m1'] }]]), kunUid: 'n',
    }));
    expect(kun).toEqual([]);
  });

  it('markør + kopi: kopien findes under MARKØRENS id; de manglende aktive tilføjes — og kun dem', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1', 'm2', 'm3'])],
      aktive: new Set(['e', 'm1', 'm2']),
      markoerer: new Map([['A', mk('X')]]),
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
      markoerer: new Map([['A', mk('X')]]),
      kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e'] }]]),
    }))[0];
    expect(p.tilfoej).toEqual(['ny']);
  });

  it('UDMELDTE: den, der har forladt kopien, meldes IKKE ind igen — de andre manglende gør', () => {
    // b stod i kilden, var i kopien og forlod den (udmeldte) — aktiv i spillet.
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'b', 'c'])],
      aktive: new Set(['e', 'b', 'c']),
      markoerer: new Map([['A', mk('X', ['b'])]]),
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

  // VENDT BEVIDST (valget af ligaer, 28/12): her stod «præcis de fem». De to
  // nye er admins valg — fladen kender dem (KOPI_STATUS_TEKST, testet dér).
  it('statusserne er præcis de syv, fladen kender', () => {
    expect(KOPI_STATUS).toEqual(['opret', 'tilfoej', 'venter-paa-ejer', 'slettet-af-ejer', 'uaendret', 'ikke-valgt', 'fravalgt']);
  });
});

// ---------------------------------------------------------------------------
// VALGET (ejeren 28/12: «Til kopiering vil jeg kunne vælge hvilke ligaer der
// skal kopieres»). Fravalgt = «Aldrig kopieres» — også for automatikken.
// Intet valg = «Venter på dit valg». Markør uden valg-dokument = valgt.
// ---------------------------------------------------------------------------
describe('ligaKopiPlan — valget', () => {
  const A = liga('A', 'e', ['e', 'm1', 'm2']);
  it('INTET valg og ingen markør: «ikke-valgt» — også når ejeren er aktiv. Standarden er aldrig «valgt»', () => {
    const g = grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg: new Map() });
    const p = ligaKopiPlan(g)[0];
    expect(p).toMatchObject({ status: 'ikke-valgt', valgt: null, medlemmer: [], tilfoej: [], kopiFindes: false, kopiMedlemmer: 0 });
    // Uden valg-parameteren overhovedet: det samme.
    const { valg, ...udenValg } = g;
    expect(valg.size).toBe(0);
    expect(ligaKopiPlan(udenValg)[0].status).toBe('ikke-valgt');
  });

  it('markør + kopi UDEN valg-dokument (oprettet før valget fandtes): gælder som valgt — de manglende tilføjes', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: [A], aktive: new Set(['e', 'm1', 'm2']), valg: new Map(),
      markoerer: new Map([['A', mk('X')]]), kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e', 'm1'] }]]),
    }))[0];
    expect(p).toMatchObject({ status: 'tilfoej', valgt: true, tilfoej: ['m2'], kopiFindes: true, kopiMedlemmer: 2 });
  });

  it('FRAVALGT: ingen opret og ingen tilføjelse — en kopi, der findes, står som «fravalgt» med sit medlemstal', () => {
    const fra = new Map([['A', false]]);
    const uden = ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg: fra }))[0];
    expect(uden).toMatchObject({ status: 'fravalgt', valgt: false, medlemmer: [], tilfoej: [], kopiFindes: false });
    const med = ligaKopiPlan(grundlag({
      kildeLigaer: [A], aktive: new Set(['e', 'm1', 'm2']), valg: fra,
      markoerer: new Map([['A', mk('X')]]), kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e', 'm1', 'kode'] }]]),
    }))[0];
    expect(med).toMatchObject({ status: 'fravalgt', valgt: false, tilfoej: [], kopiFindes: true, kopiMedlemmer: 3 });
  });

  it('markør uden kopi: «slettet-af-ejer» har forrang — valgt, fravalgt eller intet valg', () => {
    for (const valg of [new Map([['A', true]]), new Map([['A', false]]), new Map()]) {
      const p = ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg, markoerer: new Map([['A', mk('X')]]) }))[0];
      expect(p.status).toBe('slettet-af-ejer');
      expect(p.kopiFindes).toBe(false);
    }
  });

  it('medIForaaret: kildens medlemmer, der er aktive og ikke afviste — et tal, uanset valget', () => {
    for (const valg of [new Map([['A', true]]), new Map([['A', false]]), new Map()]) {
      const p = ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1', 'm2', 'x']), afviste: new Set(['m2']), valg }))[0];
      expect(p.medIForaaret).toBe(2);
    }
  });

  it('triggeren (kunUid): ejer af en ikke-valgt eller fravalgt liga opretter intet; medlem af en fravalgt kopi meldes ikke ind', () => {
    for (const valg of [new Map(), new Map([['A', false]])]) {
      expect(ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg, kunUid: 'e' }))).toEqual([]);
    }
    const kopi = { markoerer: new Map([['A', mk('X')]]), kopier: new Map([['X', { ownerUid: 'e', memberUids: ['e'] }]]) };
    expect(ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg: new Map([['A', false]]), ...kopi, kunUid: 'm1' }))).toEqual([]);
    // Kontrol: samme kopi uden valg-dokument → valgt → m1 meldes ind.
    expect(ligaKopiPlan(grundlag({ kildeLigaer: [A], aktive: new Set(['e', 'm1']), valg: new Map(), ...kopi, kunUid: 'm1' }))
      .map((x) => [x.status, x.tilfoej])).toEqual([['tilfoej', ['m1']]]);
  });
});

describe('ligaKopiPlan — kunUid (triggeren)', () => {
  const kilde = [liga('A', 'e', ['e', 'm1', 'm2']), liga('B', 'm1', ['m1', 'e']), liga('C', 'x', ['x'])];
  it('tilføj: kun den nye spiller selv — aldrig de andre manglende', () => {
    const p = ligaKopiPlan(grundlag({
      kildeLigaer: kilde, aktive: new Set(['e', 'm1', 'm2']), markoerer: new Map([['A', mk('X')]]),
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

  it('slettet / venter / uændret / allerede udmeldt: intet for triggeren', () => {
    const g = grundlag({
      kildeLigaer: [liga('A', 'e', ['e', 'm1'])], aktive: new Set(['e', 'm1']), markoerer: new Map([['A', mk('X')]]), kunUid: 'm1',
    });
    expect(ligaKopiPlan(g)).toEqual([]); // slettet
    g.kopier.set('X', { ownerUid: 'e', memberUids: ['e', 'm1'] });
    expect(ligaKopiPlan(g)).toEqual([]); // uændret
    g.kopier.set('X', { ownerUid: 'e', memberUids: ['e'] });
    g.markoerer.set('A', mk('X', ['m1']));
    expect(ligaKopiPlan(g)).toEqual([]); // har forladt kopien
    expect(ligaKopiPlan({ ...g, markoerer: new Map(), kopier: new Map(), aktive: new Set(['m1']) })).toEqual([]); // venter
  });
});

// ---------------------------------------------------------------------------
// Firestore-attrap: stier → data. Tæller hver skrivning og læsning. create()
// i en batch fejler med ALREADY_EXISTS (kode 6), update() på et dokument, der
// ikke findes, med NOT_FOUND (kode 5) — atomisk, som Firestore. doc() uden id
// giver et auto-id (som Firestore: ingen kender det på forhånd). lyt() får
// hver skrivning med før/efter — så syncPlayerLeagues kan køres som i
// produktionen (medSync nedenfor).
// ---------------------------------------------------------------------------
const FieldValue = {
  arrayUnion: (...v) => ({ __union: v }),
  arrayRemove: (...v) => ({ __remove: v }),
  delete: () => ({ __delete: true }),
  serverTimestamp: () => '@ts',
};
function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const log = { skriv: [], laes: 0 };
  const lyttere = [];
  const foer = (path) => (data.has(path) ? structuredClone(data.get(path)) : null);
  const meld = async (path, f0) => { for (const fn of lyttere) await fn(path, f0, foer(path)); };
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
      else if (v && v.__remove) cur[k] = (Array.isArray(cur[k]) ? cur[k] : []).filter((x) => !v.__remove.includes(x));
      else if (v && v.__delete) delete cur[k];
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
        const f0 = foer(path);
        log.skriv.push({ op: 'update', path, f }); anvend(path, f);
        await meld(path, f0);
      },
      set: async (f) => { const f0 = foer(path); log.skriv.push({ op: 'set', path, f }); anvend(path, f); await meld(path, f0); },
      delete: async () => { const f0 = foer(path); data.delete(path); await meld(path, f0); },
      collection: (sub) => coll(`${path}/${sub}`),
    };
  }
  function coll(path) {
    const boern = () => [...data.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/')).sort();
    const forespoergsel = (filtre, loft = Infinity) => ({
      where: (felt, op, v) => forespoergsel([...filtre, [felt, op, v]], loft),
      limit: (n) => forespoergsel(filtre, n),
      get: async () => {
        log.laes += 1;
        const docs = boern().filter((k) => filtre.every(([felt, op, v]) => {
          const d = data.get(k);
          if (op === 'array-contains') return (d[felt] || []).includes(v);
          if (op === '==') return v === null ? d[felt] == null : d[felt] === v;
          if (op === 'in') return v.includes(d[felt]);
          throw new Error(`faken kender ikke ${op}`);
        })).slice(0, loft).map(snap);
        return { docs, empty: docs.length === 0, size: docs.length };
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
    lyt: (fn) => lyttere.push(fn),
    collection: (navn) => coll(navn),
    getAll: async (...refs) => { log.laes += refs.length; return refs.map((r) => snap(r.path)); },
    batch: () => {
      const ops = [];
      return {
        create: (r, f) => ops.push({ op: 'create', path: r.path, f }),
        update: (r, f) => ops.push({ op: 'update', path: r.path, f }),
        set: (r, f) => ops.push({ op: 'set', path: r.path, f }),
        commit: async () => {
          if (ops.some((o) => o.op === 'create' && data.has(o.path))) throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
          if (ops.some((o) => o.op === 'update' && !data.has(o.path))) throw Object.assign(new Error('5 NOT_FOUND: No document to update'), { code: 5 });
          const foerAlle = ops.map((o) => foer(o.path));
          for (const o of ops) {
            log.skriv.push({ op: o.op, path: o.path, f: o.f });
            if (o.op === 'create' || o.op === 'set') data.set(o.path, structuredClone(o.f)); else anvend(o.path, o.f);
          }
          for (let i = 0; i < ops.length; i += 1) await meld(ops[i].path, foerAlle[i]);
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
    // Admin har VALGT begge ligaer (valg-dokumenterne). Uden dem kopieres
    // intet — det bindes i «valget» nedenfor, der fjerner dem eksplicit.
    'games/foraar/ligaKopiValg/A': { valgt: true, af: 'adm' },
    'games/foraar/ligaKopiValg/B': { valgt: true, af: 'adm' },
    ...ekstra,
  };
}
const kald = (db, o = {}) => kopierLigaerCore(db, FieldValue, {
  uid: 'adm', gameId: 'foraar', loes: vi.fn(async () => ({ lukket: 0 })), taelAlarmer: vi.fn(async () => 0), ...o,
});
/** Kopiens (tilfældige) id — læst af markøren, det eneste sted, den står. */
const kopiAf = (db, kildeLigaId) => db._data.get(`games/foraar/ligaKopier/${kildeLigaId}`)?.kopiId;

/**
 * syncPlayerLeagues, som index.js kører den: hver skrivning på en liga giver
 * sin delta til afgangs-kernen. (leagueIds-delen er playerLeagues.test.js'.)
 * Uden denne ser testene aldrig afgangen — og «husk ved afgang» kan ikke
 * bevises ved at lade som om, en spiller er gået.
 */
function medSync(db) {
  db.lyt(async (path, f0, f1) => {
    const m = path.match(/^games\/([^/]+)\/leagues\/([^/]+)$/);
    if (!m) return;
    const delta = membershipDelta(f0, f1);
    if (!delta.added.length && !delta.removed.length) return;
    await huskKopiAfgangCore(db, FieldValue, { gameId: m[1], leagueId: m[2], removed: delta.removed });
  });
  return db;
}
const kopiRef = (db, id) => db.collection('games').doc('foraar').collection('leagues').doc(id);

describe('kopierLigaerCore — knappen', () => {
  it('tør-kørsel (dryRun:true): 0 skrivninger, statusserne pr. liga, NAVNENE på dem, der meldes ind — og ALDRIG koden', async () => {
    const db = fakeDb(verden());
    const loes = vi.fn(async () => ({ lukket: 0 }));
    const svar = await kald(db, { dryRun: true, loes, taelAlarmer: vi.fn(async () => 2) });
    expect(db.log.skriv).toEqual([]);
    expect(loes).not.toHaveBeenCalled();
    expect(svar.dryRun).toBe(true);
    expect(svar.kilde).toEqual({ id: 'efteraar', navn: 'PL efterår' });
    // medIForaaret: B = m1 (e2 er ikke med); A = e1 + m1 (m2 ikke med, afv
    // afvist, fl forladt).
    const fælles = { valgt: true, kopiFindes: false, kopiMedlemmer: 0, ejerensLigaer: [] };
    expect(svar.ligaer).toEqual([
      { kildeId: 'B', navn: 'Kollegerne', ejer: { uid: 'e2', navn: 'Ejer To' }, status: 'venter-paa-ejer', meldesInd: 0, nye: [], medIForaaret: 1, ...fælles },
      { kildeId: 'A', navn: 'Vennerne', ejer: { uid: 'e1', navn: 'Ejer Et' }, status: 'opret', meldesInd: 1, nye: ['Mads'], medIForaaret: 2, ...fælles },
    ]);
    expect(svar.opretter).toBe(1);
    expect(svar.melderInd).toBe(1);
    expect(svar.aabneAlarmer).toBe(2);
    // Intet valg sendt: valgBrugt er null (kontraktvagten), intet ændres.
    expect(svar.valgBrugt).toBeNull();
    expect(svar.venterPaaValg).toBe(0);
    expect(svar.valgAendres).toBe(0);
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
    expect(db._data.get('games/foraar/ligaKopier/A')).toEqual({
      kildeGameId: 'efteraar', kildeLeagueId: 'A', kopiId: id, af: 'adm', oprettetAt: '@ts',
    });
    // Knappen skriver ALDRIG udmeldte — kun afgangen gør (én vagt pr. regel).
    expect(db.log.skriv.some((w) => 'udmeldte' in (w.f || {}))).toBe(false);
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

  it('anden kørsel = 0 skrivninger; en senere tilmelding giver ÉN skrivning: arrayUnion på kopien — markøren røres ikke', async () => {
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
    ]);
  });

  // QC + SECURITY: knappen er alarmens anviste remedie og «kan trykkes igen
  // når som helst» — den må ikke melde den ind igen, der selv er gået, er
  // fjernet af admin, eller har forladt spillet og er kommet tilbage.
  it('den, KOPIEN meldte ind, og som forlader den («Forlad liga»), meldes IKKE ind igen ved et nyt tryk', async () => {
    const db = medSync(fakeDb(verden()));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    // m1 forlader kopien — klientens arrayRemove (reglerne tillader «fjern præcis mig selv»).
    await kopiRef(db, id).update({ memberUids: FieldValue.arrayRemove('m1') });
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toEqual(['m1']);
    const n = db.log.skriv.length;
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'uaendret', meldesInd: 0, nye: [] });
    expect(db.log.skriv.length).toBe(n);
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1']);
  });

  // QC + TM (blokerende, reproduceret): første udgave huskede kun dem, KOPIEN
  // havde meldt ind. Kom hun ind med ligakoden eller «Meld ind», blev hun
  // meldt ind igen af næste tryk, efter at hun var gået.
  it('ind via LIGAKODEN, forlad, tryk knappen: meldes IKKE ind igen', async () => {
    const db = medSync(fakeDb(verden()));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    // m2 (stod i efterårsligaen, ikke med i foråret) bruger kopiens kode —
    // kildens kode — og bliver spiller og medlem. Triggeren har intet at gøre.
    const r = await redeemLeagueCodeCore(db, FieldValue, { uid: 'm2', gameId: 'foraar', code: 'HEMMELIGA' });
    expect(r).toMatchObject({ leagueId: id, already: false });
    await ligaKopiVedTilmeldingCore(db, FieldValue, { gameId: 'foraar', uid: 'm2', meld: vi.fn() });
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1', 'm1', 'm2']);
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toBeUndefined(); // en tilgang er ingen afgang
    await kopiRef(db, id).update({ memberUids: FieldValue.arrayRemove('m2') });
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'uaendret', meldesInd: 0, nye: [] });
    await kald(db, { dryRun: false });
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1', 'm1']);
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toEqual(['m2']);
  });

  it('ind via admins «Meld ind», «Fjern», tryk knappen: meldes IKKE ind igen', async () => {
    const db = medSync(fakeDb(verden()));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    const saet = (medlem) => saetLigaMedlemCore(db, FieldValue, { uid: 'adm', gameId: 'foraar', leagueId: id, maalUid: 'm2', medlem });
    expect(await saet(true)).toEqual({ aendret: true, medlem: true });
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toContain('m2');
    expect(await saet(false)).toEqual({ aendret: true, medlem: false });
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'uaendret', meldesInd: 0, nye: [] });
    await kald(db, { dryRun: false });
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1', 'm1']);
    // «Meld ind» er stadig vejen tilbage — afgangen spærrer kun maskineriet.
    await saet(true);
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1', 'm1', 'm2']);
  });

  it('forlad SPILLET (forladSpil) og kom tilbage: hverken knappen eller triggeren melder hende ind igen', async () => {
    const db = medSync(fakeDb(verden({ 'games/foraar': { name: 'PL forår', forgaenger: 'efteraar', status: 'open' } })));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    const ud = await forladSpilCore(db, FieldValue, { uid: 'm1', gameId: 'foraar' });
    expect(ud.ligaer).toBe(1);
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1']);
    expect(db._data.get('games/foraar/players/m1').forladt).toBe(true);
    // Hun kommer tilbage med «Deltag» (forladt fjernes — en update).
    await db.collection('games').doc('foraar').collection('players').doc('m1')
      .update({ forladt: FieldValue.delete(), forladtAt: FieldValue.delete() });
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'uaendret', meldesInd: 0, nye: [] });
    await kald(db, { dryRun: false });
    // … og triggeren, hvis players-dokumentet var blevet slettet og oprettet igen.
    await ligaKopiVedTilmeldingCore(db, FieldValue, { gameId: 'foraar', uid: 'm1', meld: vi.fn() });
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
    // En fejlet tilføjelse er ingen afgang: m2 kan meldes ind ved næste tryk.
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toBeUndefined();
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

// ---------------------------------------------------------------------------
// Knappen med valget (fluebenene)
// ---------------------------------------------------------------------------
describe('kopierLigaerCore — valget', () => {
  /** Verden UDEN valg-dokumenter: ingen liga er valgt endnu. */
  const udenValg = (ekstra = {}) => {
    const v = verden(ekstra);
    delete v['games/foraar/ligaKopiValg/A'];
    delete v['games/foraar/ligaKopiValg/B'];
    return v;
  };
  const valgDok = (db, id) => db._data.get(`games/foraar/ligaKopiValg/${id}`);

  it('INTET valg: alt står som «ikke-valgt», intet oprettes — og en våd kørsel uden valg skriver 0 gange', async () => {
    const db = fakeDb(udenValg({ 'games/foraar/players/e2': { uid: 'e2' } }));
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.map((l) => [l.kildeId, l.status, l.valgt])).toEqual([['B', 'ikke-valgt', null], ['A', 'ikke-valgt', null]]);
    expect(toer.venterPaaValg).toBe(2);
    expect(toer.opretter + toer.melderInd).toBe(0);
    const vaad = await kald(db, { dryRun: false });
    expect(vaad.skrevet).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(vaad.valgGemt).toBe(0);
    expect(db.log.skriv).toEqual([]);
  });

  it('TØR med valg: planen regnes på valget (A → opret), svaret bærer valgBrugt — og INTET skrives', async () => {
    const db = fakeDb(udenValg());
    const svar = await kald(db, { dryRun: true, valg: { A: true } });
    expect(svar.ligaer.map((l) => [l.kildeId, l.status, l.valgt])).toEqual([['B', 'ikke-valgt', null], ['A', 'opret', true]]);
    expect(svar.valgBrugt).toEqual({ A: true });
    expect(svar.valgAendres).toBe(1);
    expect(svar.venterPaaValg).toBe(1);
    expect(db.log.skriv).toEqual([]);
    expect(valgDok(db, 'A')).toBeUndefined();
  });

  it('VÅD med valg: valget gemmes FØRST (set pr. ændret liga, med hvem), derefter kopien — kun af den valgte', async () => {
    const db = fakeDb(udenValg({ 'games/foraar/players/e2': { uid: 'e2' } }));
    const svar = await kald(db, { dryRun: false, valg: { A: true, B: false } });
    expect(svar.valgGemt).toBe(2);
    const id = kopiAf(db, 'A');
    expect(db.log.skriv.map((w) => `${w.op} ${w.path}`)).toEqual([
      'set games/foraar/ligaKopiValg/A',
      'set games/foraar/ligaKopiValg/B',
      'create games/foraar/ligaKopier/A',
      `create games/foraar/leagues/${id}`,
    ]);
    expect(valgDok(db, 'A')).toEqual({ valgt: true, af: 'adm', aendretAt: '@ts' });
    expect(valgDok(db, 'B')).toEqual({ valgt: false, af: 'adm', aendretAt: '@ts' });
    // B's ejer er med, men B er fravalgt: ingen kopi.
    expect(db._data.has('games/foraar/ligaKopier/B')).toBe(false);
    // Gentaget med samme valg: 0 skrivninger.
    const n = db.log.skriv.length;
    const igen = await kald(db, { dryRun: false, valg: { A: true, B: false } });
    expect(igen.valgAendres).toBe(0);
    expect(igen.valgGemt).toBe(0);
    expect(db.log.skriv.length).toBe(n);
  });

  it('FRAVALG af en kopi, der findes: præcis ÉN skrivning (valget) — kopien er uændret, og ingen meldes ind', async () => {
    const db = fakeDb(verden());
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    const kopiFoer = structuredClone(db._data.get(`games/foraar/leagues/${id}`));
    db._data.set('games/foraar/players/m2', { uid: 'm2' }); // ville ellers være «tilfoej»
    const n = db.log.skriv.length;
    const svar = await kald(db, { dryRun: false, valg: { A: false, B: true } });
    expect(db.log.skriv.slice(n)).toEqual([
      { op: 'set', path: 'games/foraar/ligaKopiValg/A', f: { valgt: false, af: 'adm', aendretAt: '@ts' } },
    ]);
    expect(db._data.get(`games/foraar/leagues/${id}`)).toEqual(kopiFoer);
    expect(svar.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({
      status: 'fravalgt', valgt: false, kopiFindes: true, kopiMedlemmer: 2, meldesInd: 0, nye: [],
    });
    // … heller ikke af triggeren, når m2 melder sig til.
    await ligaKopiVedTilmeldingCore(db, FieldValue, { gameId: 'foraar', uid: 'm2', meld: vi.fn() });
    expect(db._data.get(`games/foraar/leagues/${id}`)).toEqual(kopiFoer);
  });

  it('fravalg → tilvalg: tilføjelsen genoptages — og den, der har forladt kopien, meldes stadig ikke ind', async () => {
    const db = medSync(fakeDb(verden({ 'games/efteraar/leagues/A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1', 'm1', 'm2', 'b'], code: 'K' } })));
    db._data.set('games/foraar/players/b', { uid: 'b' });
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    await kopiRef(db, id).update({ memberUids: FieldValue.arrayRemove('b') }); // b forlader kopien
    await kald(db, { dryRun: false, valg: { A: false } });
    db._data.set('games/foraar/players/m2', { uid: 'm2' });
    expect((await kald(db, { dryRun: true })).ligaer.find((l) => l.kildeId === 'A').status).toBe('fravalgt');
    const til = await kald(db, { dryRun: false, valg: { A: true } });
    expect(til.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'tilfoej', nye: ['Mia'] });
    expect(db._data.get(`games/foraar/leagues/${id}`).memberUids).toEqual(['e1', 'm1', 'm2']);
  });

  // VENDT (QC på be88708): før skrev et «til» for en kopi uden valg-dokument
  // et dokument og talte som en ÆNDRING — så sagde fladen «Dit valg ændres for
  // N ligaer» og viste «Gem valget», selv om admin intet havde rørt. Kopien
  // ER valgt (markøren); et «til» er ingen ændring og skrives ikke.
  it('en kopi uden valg-dokument (oprettet af triggeren før valget) står som valgt; et «til» for den er INGEN ændring og skrives ikke', async () => {
    const db = fakeDb(udenValg({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
    }));
    const toer = await kald(db, { dryRun: true });
    expect(toer.ligaer.find((l) => l.kildeId === 'A')).toMatchObject({ status: 'tilfoej', valgt: true, nye: ['Mads'] });
    // Kun «til» for den kopierede: intet ændres (tør og våd).
    expect((await kald(db, { dryRun: true, valg: { A: true } })).valgAendres).toBe(0);
    const vaad = await kald(db, { dryRun: false, valg: { A: true, B: false } });
    expect(vaad.valgAendres).toBe(1);
    expect(vaad.valgGemt).toBe(1);
    expect(valgDok(db, 'A')).toBeUndefined();
    expect(valgDok(db, 'B')).toMatchObject({ valgt: false });
    expect(db._data.get('games/foraar/leagues/X').memberUids).toEqual(['e1', 'm1']);
    // Alt er kopieret, og intet er rørt: andet tryk har intet at gøre (QC-scenariet).
    const igen = await kald(db, { dryRun: true, valg: { A: true, B: false } });
    expect([igen.valgAendres, igen.opretter, igen.melderInd]).toEqual([0, 0, 0]);
    // Et FRAVALG af kopien er derimod en ændring og skrives.
    const fra = await kald(db, { dryRun: false, valg: { A: false, B: false } });
    expect([fra.valgAendres, fra.valgGemt]).toEqual([1, 1]);
    expect(valgDok(db, 'A')).toMatchObject({ valgt: false });
  });

  it('en slettet kopi har intet at vælge: valget gemmes ikke for den', async () => {
    const db = fakeDb(udenValg({ 'games/foraar/ligaKopier/A': { kopiId: 'X' } }));
    const svar = await kald(db, { dryRun: false, valg: { A: false, B: false } });
    expect(svar.ligaer.find((l) => l.kildeId === 'A').status).toBe('slettet-af-ejer');
    expect(svar.valgGemt).toBe(1);
    expect(valgDok(db, 'A')).toBeUndefined();
    expect(valgDok(db, 'B')).toMatchObject({ valgt: false });
  });

  it('et ugyldigt valg afvises med bad-valg — før noget skrives', async () => {
    const for_mange = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`L${i}`, true]));
    for (const valg of [null, [], ['A'], 'A', 7, { A: 'ja' }, { A: 1 }, { A: null }, { '': true }, { 'a/b': true },
      { ['x'.repeat(129)]: true }, for_mange, { Z: true }, { A: true, Z: false }]) {
      const db = fakeDb(udenValg());
      await expect(kald(db, { dryRun: false, valg }), JSON.stringify(valg)?.slice(0, 40)).rejects.toThrow('bad-valg');
      expect(db.log.skriv).toEqual([]);
    }
    expect(LEAGUE_ERR['bad-valg']).toEqual(['invalid-argument', 'Valget af ligaer er ugyldigt. Tryk «vis hvad der sker» igen.']);
    // Formen afvises i valgFraKald selv — ikke kun fordi nøglen ikke er en
    // kildeliga (det ville skjule et hul, den dag en liga-id indeholdt «/»).
    for (const raw of [{ 'a/b': true }, { ['x'.repeat(129)]: true }, for_mange, [], null, { A: 'ja' }]) {
      expect(() => valgFraKald(raw), JSON.stringify(raw)?.slice(0, 30)).toThrow('bad-valg');
    }
    // Grænserne selv er gyldige: 128 tegn og 400 ligaer (her kun A og B findes).
    expect(valgFraKald({ ['x'.repeat(128)]: true }).size).toBe(1);
    expect(valgFraKald(Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`L${i}`, false]))).size).toBe(400);
    expect(valgFraKald(undefined)).toBeNull();
  });

  // QC: ejeren af en liga, der venter på valg, kan have oprettet en ny liga i
  // mellemtiden — vælger admin den gamle, får gruppen to.
  it('ejerensLigaer: ligaer, kildens ejer selv har oprettet i spillet — ikke kopierne, og kun når kopien ikke findes', async () => {
    const db = fakeDb(udenValg({
      'games/foraar/players/e2': { uid: 'e2' },
      'games/foraar/leagues/egen': { name: 'Kollegerne 2', ownerUid: 'e2', memberUids: ['e2'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/leagues/egen1': { name: 'Andet', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
      // e1 ejer også C, der IKKE er kopieret — så e1 slås op.
      'games/efteraar/leagues/C': { name: 'Tredje', ownerUid: 'e1', memberUids: ['e1'] },
    }));
    const svar = await kald(db, { dryRun: true });
    expect(svar.ligaer.find((l) => l.kildeId === 'B').ejerensLigaer).toEqual(['Kollegerne 2']);
    // C: e1's egen liga — men IKKE kopien X (den er ikke en ny liga, ejeren oprettede).
    expect(svar.ligaer.find((l) => l.kildeId === 'C').ejerensLigaer).toEqual(['Andet']);
    // A er kopieret (X): ingen advarsel — heller ikke om e1's anden liga.
    expect(svar.ligaer.find((l) => l.kildeId === 'A').ejerensLigaer).toEqual([]);
    // Et fejlet opslag vælter ikke tør-kørslen.
    const fejl = vi.spyOn(console, 'error').mockImplementation(() => {});
    const leagues = db.collection('games').doc('foraar').collection('leagues');
    const orig = db.collection;
    db.collection = (n) => {
      const c = orig(n);
      if (n !== 'games') return c;
      return { ...c, doc: (id) => { const d = c.doc(id); return { ...d, collection: (sub) => (id === 'foraar' && sub === 'leagues' ? { ...leagues, where: () => ({ get: async () => { throw new Error('nede'); } }) } : d.collection(sub)) }; } };
    };
    const igen = await kald(db, { dryRun: true });
    expect(igen.ligaer.find((l) => l.kildeId === 'B').ejerensLigaer).toEqual([]);
    expect(fejl).toHaveBeenCalled();
    fejl.mockRestore();
  });

  // QC på be88708: på en række «Slettet af ejeren» er fluebenet låst — rådet
  // «vælges denne også» kan ikke følges. Ofte er det netop dén, hvor ejeren
  // har slettet kopien, fordi han selv har oprettet en ny.
  it('ejerensLigaer: INGEN advarsel på en kopi, ejeren har slettet — fluebenet er låst', async () => {
    const db = fakeDb(udenValg({
      'games/foraar/players/e2': { uid: 'e2' },
      'games/foraar/leagues/egen': { name: 'Kollegerne 2', ownerUid: 'e2', memberUids: ['e2'] },
      'games/foraar/ligaKopier/B': { kopiId: 'Y' }, // Y er slettet
      // e2 ejer også en IKKE-kopieret liga — så e2 slås op, og kun rækkens
      // egen gate kan holde advarslen væk fra B (ikke opslagets filter).
      'games/efteraar/leagues/C': { name: 'Tredje', ownerUid: 'e2', memberUids: ['e2'] },
    }));
    const svar = await kald(db, { dryRun: true });
    expect(svar.ligaer.find((l) => l.kildeId === 'C').ejerensLigaer).toEqual(['Kollegerne 2']);
    expect(svar.ligaer.find((l) => l.kildeId === 'B')).toMatchObject({ status: 'slettet-af-ejer', ejerensLigaer: [] });
    // Kontrol: uden markøren advares der om samme liga.
    db._data.delete('games/foraar/ligaKopier/B');
    expect((await kald(db, { dryRun: true })).ligaer.find((l) => l.kildeId === 'B').ejerensLigaer).toEqual(['Kollegerne 2']);
  });
});

describe('udfoerLigaKopiPlan — kapløb (markøren er låsen: ALREADY_EXISTS)', () => {
  const plan = [{ kildeId: 'A', kopiId: null, navn: 'Vennerne', ejerUid: 'e1', status: 'opret', medlemmer: ['e1', 'm1', 'm2', 'b'], tilfoej: [] }];
  const kilde = [{ id: 'A', data: { code: 'K' } }];
  const koer = (db) => udfoerLigaKopiPlan(db, FieldValue, { gameId: 'foraar', kildeId: 'efteraar', plan, kildeLigaer: kilde, af: 'adm' });

  it('den anden kørsel nåede først: de manglende — som ikke har forladt DENS kopi — meldes ind i den', async () => {
    const db = fakeDb({
      // b blev meldt ind af den anden kørsel og har allerede forladt kopien.
      'games/foraar/ligaKopier/A': { kopiId: 'X', udmeldte: ['b'] },
      'games/foraar/leagues/X': { ownerUid: 'e1', memberUids: ['e1', 'm1'] },
    });
    const r = await koer(db);
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    expect(db.log.skriv).toEqual([
      { op: 'update', path: 'games/foraar/leagues/X', f: { memberUids: { __union: ['m2'] } } },
    ]);
    // Ingen anden kopi blev oprettet ved siden af.
    expect([...db._data.keys()].filter((k) => k.startsWith('games/foraar/leagues/'))).toEqual(['games/foraar/leagues/X']);
  });

  it('markøren findes, men kopien har en ANDEN ejer end kildens: 0 skrivninger og en fejl', async () => {
    const db = fakeDb({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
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
    const db = fakeDb({ 'games/foraar/ligaKopier/A': { kopiId: 'X' } });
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

  it('nyt medlem, kopien findes: KUN hun meldes ind — markøren røres ikke', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'], code: 'HEMMELIGA' },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    const r = await trig(db, 'm2');
    expect(r).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    // m1 er også aktiv og mangler — men det er knappens, ikke triggerens.
    expect(db.log.skriv).toEqual([
      { op: 'update', path: 'games/foraar/leagues/X', f: { memberUids: { __union: ['m2'] } } },
    ]);
  });

  it('har hun forladt kopien før (sletter og genopretter sit players-dokument): meldes IKKE ind igen', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X', udmeldte: ['m2'] },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    expect(await trig(db, 'm2')).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
  });

  it('en AFVIST bruger kommer ikke med — heller ikke som ejer', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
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
    expect(db._data.get('games/foraar/ligaKopier/B')).toMatchObject({ af: 'tilmelding:e2', kopiId: id });
    expect(db._data.get('games/foraar/ligaKopier/B')).not.toHaveProperty('udmeldte');
    // A (ejer e1) røres ikke af e2's tilmelding, selv om den mangler.
    expect(db._data.has('games/foraar/ligaKopier/A')).toBe(false);
  });

  it('ejeren har slettet kopien: hans egen tilmelding genskaber den ikke', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' }, 'games/foraar/ligaKopier/B': { kopiId: 'Y' } }));
    await trig(db, 'e2');
    expect(db.log.skriv).toEqual([]);
  });

  it('en fejl er IKKE tavs: alarmen ligaKopi meldes med spillerens navn og næste skridt — og triggeren kaster ikke', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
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

  it('VALGET: ejeren af en IKKE-VALGT liga melder sig til — 0 skrivninger og ingen alarm', async () => {
    const v = verden({ 'games/foraar/players/e2': { uid: 'e2' } });
    delete v['games/foraar/ligaKopiValg/B'];
    const db = fakeDb(v);
    const meld = vi.fn(async () => {});
    expect(await trig(db, 'e2', { meld })).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
    expect(meld).not.toHaveBeenCalled();
  });

  it('VALGET: ejeren af en FRAVALGT liga melder sig til — 0 skrivninger og ingen alarm', async () => {
    const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' }, 'games/foraar/ligaKopiValg/B': { valgt: false } }));
    const meld = vi.fn(async () => {});
    expect(await trig(db, 'e2', { meld })).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
    expect(meld).not.toHaveBeenCalled();
  });

  it('VALGET: et ugyldigt valg-dokument (valgt:\'ja\'/1/\'true\') er INTET valg — ejerens tilmelding opretter ingen kopi', async () => {
    for (const valgt of ['ja', 1, 'true']) {
      const db = fakeDb(verden({ 'games/foraar/players/e2': { uid: 'e2' }, 'games/foraar/ligaKopiValg/B': { valgt } }));
      expect(await trig(db, 'e2'), String(valgt)).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
      expect(db.log.skriv).toEqual([]);
    }
  });

  it('VALGET: et medlem af en FRAVALGT kopi melder sig til — 0 skrivninger', async () => {
    const db = fakeDb(verden({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
      'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
      'games/foraar/ligaKopiValg/A': { valgt: false },
      'games/foraar/players/m2': { uid: 'm2' },
    }));
    expect(await trig(db, 'm2')).toEqual({ oprettet: 0, meldtInd: 0, fejl: [] });
    expect(db.log.skriv).toEqual([]);
  });

  it('VALGET: et medlem af en kopi UDEN valg-dokument (fra før valget) meldes ind — et ugyldigt valg tæller som fravær', async () => {
    for (const valgDok of [undefined, { valgt: 'ja' }]) {
      const v = verden({
        'games/foraar/ligaKopier/A': { kopiId: 'X' },
        'games/foraar/leagues/X': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1'] },
        'games/foraar/players/m2': { uid: 'm2' },
      });
      if (valgDok) v['games/foraar/ligaKopiValg/A'] = valgDok; else delete v['games/foraar/ligaKopiValg/A'];
      const db = fakeDb(v);
      expect(await trig(db, 'm2')).toEqual({ oprettet: 0, meldtInd: 1, fejl: [] });
    }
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
// Afgangen (syncPlayerLeagues → huskKopiAfgangCore)
// ---------------------------------------------------------------------------
describe('huskKopiAfgangCore — afgangen huskes', () => {
  const husk = (db, leagueId, removed) => huskKopiAfgangCore(db, FieldValue, { gameId: 'foraar', leagueId, removed });

  it('en kopi: de udmeldte lægges i SIN markør (arrayUnion) — én skrivning, intet andet', async () => {
    const db = fakeDb({
      'games/foraar/ligaKopier/A': { kopiId: 'X', udmeldte: ['b'] },
      'games/foraar/ligaKopier/B': { kopiId: 'Y' },
    });
    expect(await husk(db, 'Y', ['m1', 'm2'])).toEqual({ husket: 2, kildeId: 'B' });
    expect(db.log.skriv).toEqual([
      { op: 'update', path: 'games/foraar/ligaKopier/B', f: { udmeldte: { __union: ['m1', 'm2'] } } },
    ]);
    expect(await husk(db, 'X', ['m1'])).toEqual({ husket: 1, kildeId: 'A' });
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toEqual(['b', 'm1']);
  });

  it('en liga, der IKKE er en kopi, rører ingen markør — heller ikke gennem syncPlayerLeagues', async () => {
    const db = medSync(fakeDb({
      'games/foraar/ligaKopier/A': { kopiId: 'X' },
      'games/foraar/leagues/X': { ownerUid: 'e1', memberUids: ['e1', 'm1'] },
      'games/foraar/leagues/L': { ownerUid: 'e1', memberUids: ['e1', 'm1'] },
    }));
    expect(await husk(db, 'L', ['m1'])).toEqual({ husket: 0 });
    await kopiRef(db, 'L').update({ memberUids: FieldValue.arrayRemove('m1') });
    await kopiRef(db, 'L').delete();
    expect(db.log.skriv.filter((w) => w.path.includes('/ligaKopier/'))).toEqual([]);
    expect(db._data.get('games/foraar/ligaKopier/A')).toEqual({ kopiId: 'X' });
  });

  it('uden afgang læses intet (triggeren kører ved hver liga-skrivning) — ugyldige uids tæller ikke', async () => {
    const db = fakeDb({ 'games/foraar/ligaKopier/A': { kopiId: 'X' } });
    for (const removed of [[], undefined, [null, '', 7]]) {
      expect(await husk(db, 'X', removed)).toEqual({ husket: 0 });
    }
    expect(await huskKopiAfgangCore(db, FieldValue, { gameId: '', leagueId: 'X', removed: ['m1'] })).toEqual({ husket: 0 });
    expect(await huskKopiAfgangCore(db, FieldValue, { gameId: 'foraar', leagueId: '', removed: ['m1'] })).toEqual({ husket: 0 });
    expect(db.log.laes).toBe(0);
    expect(db.log.skriv).toEqual([]);
  });

  it('ejeren sletter kopien: alle huskes — og kopien genopstår ikke ved næste tryk', async () => {
    const db = medSync(fakeDb(verden()));
    await kald(db, { dryRun: false });
    const id = kopiAf(db, 'A');
    await kopiRef(db, id).delete();
    expect(db._data.get('games/foraar/ligaKopier/A').udmeldte).toEqual(['e1', 'm1']);
    const svar = await kald(db, { dryRun: false });
    expect(svar.ligaer.find((l) => l.kildeId === 'A').status).toBe('slettet-af-ejer');
  });

  it('en fejl er IKKE tavs: logges med spil, liga og hvem — og kastes videre', async () => {
    // Markøren findes, men skrivningen i den fejler (fx slettet imellem).
    const db = fakeDb({ 'games/foraar/ligaKopier/A': { kopiId: 'X' } });
    const ref = db.collection('games').doc('foraar').collection('ligaKopier').doc('A');
    const doed = { ...ref, update: async () => { throw new Error('nede'); } };
    db.collection = () => ({ doc: () => ({ collection: () => ({
      where: () => ({ limit: () => ({ get: async () => ({ empty: false, docs: [{ id: 'A', ref: doed }] }) }) }),
    }) }) });
    const fejl = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(husk(db, 'X', ['m1', 'm2'])).rejects.toThrow('nede');
    expect(fejl).toHaveBeenCalledTimes(1);
    expect(fejl.mock.calls[0][0]).toContain('afgang IKKE husket spil=foraar liga=X uids=m1,m2');
    expect(fejl.mock.calls[0][0]).toContain('«🔁 Kopiér ligaerne» kan melde dem ind igen');
    fejl.mockRestore();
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

  it('syncPlayerLeagues (onDocumentWritten på leagues — også sletninger) husker afgangen ved siden af leagueIds, uafhængigt', () => {
    // Importlinjen fik en linje mere med ligaen for alle (2/1 2027) — det, der
    // bindes, er stadig, at kopi-kernerne hentes fra gameLeagues.
    expect(kilde).toMatch(/kopierLigaerCore, ligaKopiVedTilmeldingCore, huskKopiAfgangCore,\n(?:\s*[\w, ]+,\n)?\} = require\('\.\/gameLeagues'\);/);
    expect(kilde).toMatch(/exports\.syncPlayerLeagues = onDocumentWritten\(\s*\{ document: 'games\/\{gameId\}\/leagues\/\{leagueId\}'/);
    // Kommentarlinjer fjernes: ellers består toContain også for en
    // udkommenteret linje (Test Manager på 8b3e70c).
    const udsnit = kilde.split('exports.syncPlayerLeagues')[1].split('exports.')[0]
      .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    expect(udsnit).toContain('const { gameId, leagueId } = event.params;');
    // Den tidlige return skal kræve, at BÅDE tilgang og afgang er tomme — ellers
    // huskes en ren afgang aldrig.
    expect(udsnit).toContain('if (delta.added.length === 0 && delta.removed.length === 0) return;');
    expect(udsnit).toContain('const delta = membershipDelta(event.data?.before?.data() || null, event.data?.after?.data() || null);');
    expect(udsnit).toContain('await Promise.allSettled([');
    expect(udsnit).toContain('applyMembershipDelta(db, FieldValue, gameId, leagueId, delta),');
    expect(udsnit).toContain('huskKopiAfgangCore(db, FieldValue, { gameId, leagueId, removed: delta.removed }),');
    // ALLE fejl kastes videre — ellers står en tabt afgang som et grønt kald.
    // VENDT BEVIDST (2/1 2027): ligaen for alle husker sin afgang som tredje
    // led (huskAlleLigaAfgangCore), og dens fejl skal også kastes.
    expect(udsnit).toContain('const [sync, afgang, alleAfgang] = await Promise.allSettled([');
    expect(udsnit).toContain('huskAlleLigaAfgangCore(db, FieldValue, { gameId, leagueId, removed: delta.removed }),');
    expect(udsnit).toContain("for (const r of [sync, afgang, alleAfgang]) if (r.status === 'rejected') throw r.reason;");
    expect(udsnit).not.toContain("for (const r of [sync, afgang]) if");
    expect(udsnit.match(/\bgameId\s*=/g)).toBeNull();
    expect(udsnit.match(/\bleagueId\s*=/g)).toBeNull();
    expect(udsnit.match(/\bdelta\s*=/g)).toHaveLength(1);
  });

  // VENDT BEVIDST: her stod `{ uid, gameId, dryRun }` — uden valget. Et
  // glemt `valg` ville tavst kopiere efter det GEMTE valg, ikke det viste.
  it('callablen tørkører som standard og sender dryRun OG valget videre til kernen', () => {
    const udsnit = kilde.split('exports.kopierLigaerFraForgaenger')[1].split('exports.')[0];
    expect(udsnit).toMatch(/^ = onCall\(\{ region: REGION, timeoutSeconds: 120 \}/);
    expect(udsnit).toContain('const dryRun = dryRunFraKald(request.data);');
    expect(udsnit).toContain('kopierLigaerCore(getFirestore(), FieldValue, { uid, gameId, dryRun, valg: request.data?.valg })');
    expect(udsnit).toContain('LEAGUE_ERR[err.message]');
  });
});
