// ---------------------------------------------------------------------------
// LIGAEN FOR ALLE — hvert spil har games/{g}/leagues/alle, som alle nye
// deltagere meldes ind i automatisk. Alle beslutninger bor i
// gameLeagues.alleLigaPlan; her bindes de:
//
//   - nye = kandidater ∩ aktive ∖ afviste ∖ udmeldte ∖ medlemmer (forladte,
//     afviste og dem, der har forladt ligaen, meldes ALDRIG ind automatisk)
//   - dokumentet er ejerløst og kodeløst: ownerUid:null OG code:null står
//     EKSPLICIT i payloaden (ellers kan ingen forlade ligaen — Security)
//   - create() på det faste id er låsen; ALREADY_EXISTS ⇒ vores ⇒ arrayUnion,
//     ikke vores (strengt null) ⇒ konflikt, intet skrives
//   - triggeren: gate på harAlleLiga (spil-dokumentet, læst af triggeren);
//     et manglende eller afsluttet spil får ingen liga
//   - afgangen huskes kun for `alle` (huskAlleLigaAfgangCore) — og den, der er
//     gået, meldes ikke ind igen, heller ikke efter slet+genopret
//   - knappen: ÉN dryRun-vagt; tør = 0 skrivninger; svaret bærer aldrig code;
//     bidder; gentjek pr. bid; våd uden fejl lukker alarmerne — også med 0 nye
//   - liga-kopien kopierer ALDRIG forgængerens liga for alle
//
// Og spejlingen af alleLiga.js mod src/lib/alleLiga.js og firestore.rules.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const server = require('./alleLiga');
const {
  alleLigaPlan, udfoerAlleLigaPlan, meldAlleIndCore, alleLigaVedTilmeldingCore, huskAlleLigaAfgangCore,
  kopierLigaerCore, ligaKopiVedTilmeldingCore, ALLE_BID,
} = require('./gameLeagues');
const { membershipDelta } = require('./playerLeagues');

// ---------------------------------------------------------------------------
// Spejlingen
// ---------------------------------------------------------------------------
describe('alleLiga — spejling mod src/lib og firestore.rules', () => {
  const spil = [
    [{ status: 'open' }, true],
    [{ status: 'live' }, true],
    [{}, true],
    [{ status: 'finished' }, false],
    [null, false],
    [undefined, false],
    ['pl2627', false],
    [[], false],
  ];
  it('server og klient giver SAMME svar — og det håndskrevne', async () => {
    const src = await import('../src/lib/alleLiga.js');
    for (const [game, forventet] of spil) {
      expect(server.harAlleLiga(game), JSON.stringify(game)).toBe(forventet);
      expect(src.harAlleLiga(game), JSON.stringify(game)).toBe(forventet);
    }
    for (const [id, forventet] of [['alle', true], ['Alle', false], ['alle ', false], [null, false], ['xyz', false]]) {
      expect(server.erAlleLiga(id)).toBe(forventet);
      expect(src.erAlleLiga(id)).toBe(forventet);
    }
    expect(src.ALLE_LIGA_ID).toBe(server.ALLE_LIGA_ID);
    expect(src.ALLE_LIGA_NAVN).toBe(server.ALLE_LIGA_NAVN);
    expect(server.ALLE_LIGA_ID).toBe('alle');
    expect(server.ALLE_LIGA_NAVN).toBe('Alle i spillet');
  });

  it('firestore.rules bærer id\'et i ALLE fire grene: create-vagt, selv-indmelding, væg-vagt og beskedvagt', () => {
    const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
    const id = server.ALLE_LIGA_ID;
    // Create-vagten, væg-vagten og beskedvagten: «leagueId != 'alle'» tre steder.
    expect(rules.match(new RegExp(`leagueId != '${id}'`, 'g')) || []).toHaveLength(3);
    expect(rules).toMatch(new RegExp(`allow create: if isApproved\\(\\)\\s+&& leagueId != '${id}'\\s+&& erAktivDeltager\\(\\)`));
    expect(rules).toMatch(new RegExp(`allow create: if isApproved\\(\\)\\s+&& leagueId != '${id}'\\s+&& request\\.auth\\.uid in members\\(\\)`));
    // Selv-indmeldingen: «leagueId == 'alle'» med concat af præcis én uid.
    expect(rules).toMatch(new RegExp(`leagueId == '${id}'[\\s\\S]{0,400}memberUids\\.concat\\(\\[request\\.auth\\.uid\\]\\)`));
    // Beskedvagten i bothShareLeague: data.leagueId != 'alle' for spil-ligaer.
    expect(rules).toMatch(new RegExp(`data\\.leagueId != '${id}'`));
    // Intet andet id-bogstav har sneget sig ind (symmetrisk drift).
    const alleIds = [...rules.matchAll(/leagueId [!=]= '([^']+)'/g)].map((m) => m[1]);
    expect(new Set(alleIds)).toEqual(new Set([id]));
  });
});

// ---------------------------------------------------------------------------
// Den rene plan
// ---------------------------------------------------------------------------
const VORES = (memberUids = []) => ({ name: 'Alle i spillet', ownerUid: null, code: null, memberUids });
const g = (o = {}) => ({
  liga: null, aktive: new Set(), afviste: new Set(), udmeldte: new Set(), ...o,
});

describe('alleLigaPlan — hvem meldes ind', () => {
  it('knappen: aktive ∖ afviste ∖ udmeldte ∖ medlemmer — og sprunget siger hvorfor', () => {
    const p = alleLigaPlan(g({
      liga: VORES(['med']),
      aktive: new Set(['ny1', 'med', 'afv', 'ud', 'ny2']),
      afviste: new Set(['afv']),
      udmeldte: new Set(['ud']),
    }));
    expect(p.status).toBe('tilfoej');
    expect(p.nye).toEqual(['ny1', 'ny2']);
    expect(p.forlodLigaen).toEqual(['ud']);
    expect(p.afviste).toBe(1);
    expect(p.medlemmer).toEqual(['med']);
  });

  it('en forladt spiller (ikke i aktive) kommer aldrig med — heller ikke som «sprunget»', () => {
    const p = alleLigaPlan(g({ liga: VORES([]), aktive: new Set(['a']), udmeldte: new Set(['fl']) }));
    expect(p.nye).toEqual(['a']);
    expect(p.forlodLigaen).toEqual([]);
    const t = alleLigaPlan(g({ liga: VORES([]), aktive: new Set(), kunUid: 'fl' }));
    expect(t.nye).toEqual([]);
    expect(t.status).toBe('uaendret');
  });

  it('en udmeldt, der OGSÅ er afvist, tæller som afvist — ikke to gange', () => {
    const p = alleLigaPlan(g({ liga: VORES([]), aktive: new Set(['x']), afviste: new Set(['x']), udmeldte: new Set(['x']) }));
    expect(p.forlodLigaen).toEqual([]);
    expect(p.afviste).toBe(1);
    expect(p.nye).toEqual([]);
  });

  it('ingen liga + nye → «opret»; ingen liga og ingen nye → «uaendret» (en tom liga oprettes aldrig)', () => {
    expect(alleLigaPlan(g({ aktive: new Set(['a']) })).status).toBe('opret');
    expect(alleLigaPlan(g({ aktive: new Set(['a']), udmeldte: new Set(['a']) })).status).toBe('uaendret');
    expect(alleLigaPlan(g({})).status).toBe('uaendret');
  });

  it('konflikt: et dokument under id\'et med ejer, med kode ELLER uden ownerUid-felt er ikke vores — nye er tom', () => {
    for (const liga of [
      { name: 'x', ownerUid: 'kapring', code: 'ABC123', memberUids: ['kapring'] },
      { name: 'x', ownerUid: null, code: 'ABC123', memberUids: [] },
      { name: 'x', code: null, memberUids: [] }, // ownerUid mangler: strengt null, ikke falsy
      { name: 'x', ownerUid: '', code: null, memberUids: [] },
    ]) {
      const p = alleLigaPlan(g({ liga, aktive: new Set(['a']) }));
      expect(p.status, JSON.stringify(liga)).toBe('konflikt');
      expect(p.nye).toEqual([]);
    }
  });

  it('kunUid (triggeren): kun den ene spiller — aldrig de andre manglende', () => {
    const p = alleLigaPlan(g({ liga: VORES([]), aktive: new Set(['a', 'b']), kunUid: 'b' }));
    expect(p.nye).toEqual(['b']);
  });
});

// ---------------------------------------------------------------------------
// In-memory Firestore (samme form som ligaKopi.test.js) — med create() på et
// enkelt dokument og set(…, {merge:true}). lyt() får hver skrivning med
// før/efter, så syncPlayerLeagues' afgangs-del kan køres som i produktionen.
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
      create: async (f) => {
        if (data.has(path)) throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
        log.skriv.push({ op: 'create', path, f });
        data.set(path, structuredClone(f));
        await meld(path, null);
      },
      update: async (f) => {
        if (!data.has(path)) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
        const f0 = foer(path);
        log.skriv.push({ op: 'update', path, f }); anvend(path, f);
        await meld(path, f0);
      },
      set: async (f, opt) => { const f0 = foer(path); log.skriv.push({ op: 'set', path, f, opt }); anvend(path, f); await meld(path, f0); },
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
      doc: (id) => ref(`${path}/${id}`),
      get: async () => { log.laes += 1; return { docs: boern().map(snap), empty: boern().length === 0, size: boern().length }; },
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
          if (ops.some((o) => o.op === 'create' && data.has(o.path))) throw Object.assign(new Error('6 ALREADY_EXISTS'), { code: 6 });
          for (const o of ops) {
            log.skriv.push({ op: o.op, path: o.path, f: o.f });
            if (o.op === 'create' || o.op === 'set') data.set(o.path, structuredClone(o.f)); else anvend(o.path, o.f);
          }
        },
      };
    },
  };
}

/** syncPlayerLeagues' afgangs-del, som i produktionen (index.js). */
function medAfgang(db) {
  db.lyt(async (path, f0, f1) => {
    const m = path.match(/^games\/([^/]+)\/leagues\/([^/]+)$/);
    if (!m) return;
    const delta = membershipDelta(f0, f1);
    if (!delta.removed.length) return;
    await huskAlleLigaAfgangCore(db, FieldValue, { gameId: m[1], leagueId: m[2], removed: delta.removed });
  });
  return db;
}

const ADMIN = { status: 'approved', role: 'globalAdmin', displayName: 'Admin' };
function verden(ekstra = {}) {
  return {
    'users/adm': ADMIN,
    'users/a': { status: 'approved', displayName: 'Anna' },
    'users/b': { status: 'approved', displayName: 'Bo' },
    'users/c': { status: 'approved', displayName: 'Cecilie' },
    'users/afv': { status: 'rejected', displayName: 'Afvist' },
    'users/fl': { status: 'approved', displayName: 'Forladt' },
    'games/sl': { name: 'Superligaen', status: 'live' },
    'games/sl/players/a': { uid: 'a' },
    'games/sl/players/b': { uid: 'b' },
    'games/sl/players/c': { uid: 'c' },
    'games/sl/players/afv': { uid: 'afv' },
    'games/sl/players/fl': { uid: 'fl', forladt: true },
    ...ekstra,
  };
}
const LIGA = 'games/sl/leagues/alle';
const AFGANG = 'games/sl/alleLigaAfgang/udmeldte';
const tilmeld = (db, uid, o = {}) => alleLigaVedTilmeldingCore(db, FieldValue, {
  gameId: 'sl', uid, meld: vi.fn(async () => {}), ...o,
});
const knap = (db, o = {}) => meldAlleIndCore(db, FieldValue, {
  uid: 'adm', gameId: 'sl', dryRun: true, loes: vi.fn(async () => ({ lukket: 0 })), taelAlarmer: vi.fn(async () => 0), ...o,
});

// ---------------------------------------------------------------------------
// Triggeren
// ---------------------------------------------------------------------------
describe('alleLigaVedTilmeldingCore — triggeren', () => {
  it('første tilmelding OPRETTER ligaen med præcis de hvidlistede felter — ownerUid og code står som null', async () => {
    const db = fakeDb(verden());
    const res = await tilmeld(db, 'a');
    expect(res).toMatchObject({ oprettet: true, meldtInd: 1, fejl: [] });
    const w = db.log.skriv.filter((s) => s.path === LIGA);
    expect(w).toHaveLength(1);
    expect(w[0].op).toBe('create');
    expect(w[0].f).toEqual({ name: 'Alle i spillet', ownerUid: null, code: null, memberUids: ['a'], createdAt: '@ts' });
    // Nøglerne FINDES — et manglende felt ville låse forlad-grenen (Security).
    expect(Object.keys(w[0].f)).toEqual(expect.arrayContaining(['ownerUid', 'code']));
    expect(w[0].f).not.toHaveProperty('startRound');
  });

  it('næste tilmelding: arrayUnion af KUN den nye spiller — ingen ny create', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES(['a']) }));
    await tilmeld(db, 'b');
    const w = db.log.skriv.filter((s) => s.path === LIGA);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ op: 'update', f: { memberUids: { __union: ['b'] } } });
    expect(db._data.get(LIGA).memberUids).toEqual(['a', 'b']);
  });

  it('den, der har FORLADT ligaen (udmeldte), meldes ikke ind — uden alarm', async () => {
    const meld = vi.fn(async () => {});
    const db = fakeDb(verden({ [LIGA]: VORES(['a']), [AFGANG]: { udmeldte: ['b'] } }));
    const res = await tilmeld(db, 'b', { meld });
    expect(res.meldtInd).toBe(0);
    expect(db.log.skriv).toEqual([]);
    expect(meld).not.toHaveBeenCalled();
  });

  it('en afvist bruger meldes ikke ind', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES(['a']) }));
    await tilmeld(db, 'afv');
    expect(db.log.skriv).toEqual([]);
  });

  it('et spil, der IKKE FINDES, får ingen liga (players-create har ingen spil-gate — Security)', async () => {
    const db = fakeDb({ 'users/a': { status: 'approved' }, 'games/junk/players/a': { uid: 'a' } });
    const res = await alleLigaVedTilmeldingCore(db, FieldValue, { gameId: 'junk', uid: 'a', meld: vi.fn() });
    expect(res).toEqual({ sprunget: 'ingen-alleliga' });
    expect(db.log.skriv).toEqual([]);
  });

  it('et AFSLUTTET spil får ingen liga (D5)', async () => {
    const db = fakeDb(verden({ 'games/sl': { name: 'Superligaen', status: 'finished' } }));
    expect(await tilmeld(db, 'a')).toEqual({ sprunget: 'ingen-alleliga' });
    expect(db.log.skriv).toEqual([]);
  });

  it('konflikt: et fremmed dokument under id\'et — intet skrives, og alarmen `alleLiga` meldes med navn og næste skridt', async () => {
    const meld = vi.fn(async () => {});
    const db = fakeDb(verden({ [LIGA]: { name: 'Kapret', ownerUid: 'b', code: 'KODE12', memberUids: ['b'] } }));
    const res = await tilmeld(db, 'a', { meld });
    expect(res.fejl).toHaveLength(1);
    expect(db.log.skriv).toEqual([]);
    expect(meld).toHaveBeenCalledTimes(1);
    const arg = meld.mock.calls[0][2];
    expect(arg).toMatchObject({ type: 'alleLiga', gameId: 'sl', kampId: 'a' });
    expect(arg.besked).toContain('«Anna»');
    expect(arg.besked).toContain('«Alle i spillet»');
    expect(arg.besked).toContain('Admin → 🧑‍🤝‍🧑 Liga-medlemmer');
    expect(arg.besked).toContain('👥 Meld alle ind');
  });

  it('kaster aldrig: en fejlet skrivning bliver til en alarm', async () => {
    const meld = vi.fn(async () => {});
    const db = fakeDb(verden());
    const ægte = db.collection;
    db.collection = (n) => {
      const c = ægte(n);
      if (n !== 'games') return c;
      return { ...c, doc: (id) => { const r = c.doc(id); return { ...r, collection: (sub) => { const cc = r.collection(sub); return sub === 'leagues' ? { ...cc, doc: (lid) => ({ ...cc.doc(lid), create: async () => { throw new Error('netværket faldt'); } }) } : cc; } }; } };
    };
    const res = await tilmeld(db, 'a', { meld });
    expect(res.fejl[0]).toContain('netværket faldt');
    expect(meld).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Afgangen
// ---------------------------------------------------------------------------
describe('huskAlleLigaAfgangCore — afgangen huskes kun for `alle`', () => {
  it('`alle`: de udmeldte lægges i afgangs-dokumentet med arrayUnion + merge', async () => {
    const db = fakeDb({});
    const r = await huskAlleLigaAfgangCore(db, FieldValue, { gameId: 'sl', leagueId: 'alle', removed: ['a', 7, ''] });
    expect(r).toEqual({ husket: 1 });
    expect(db.log.skriv).toEqual([{ op: 'set', path: AFGANG, f: { udmeldte: { __union: ['a'] } }, opt: { merge: true } }]);
  });

  it('en anden liga: ingen læsning, ingen skrivning', async () => {
    const db = fakeDb({});
    expect(await huskAlleLigaAfgangCore(db, FieldValue, { gameId: 'sl', leagueId: 'venner', removed: ['a'] })).toEqual({ husket: 0 });
    expect(db.log).toEqual({ skriv: [], laes: 0 });
  });

  it('HELE KÆDEN: forlad → husket → slet og genopret players-dokumentet → triggeren melder IKKE ind igen', async () => {
    const db = medAfgang(fakeDb(verden({ [LIGA]: VORES(['a', 'b']) })));
    // «Forlad» (klientens arrayRemove).
    await db.collection('games').doc('sl').collection('leagues').doc('alle').update({ memberUids: FieldValue.arrayRemove('b') });
    expect(db._data.get(AFGANG).udmeldte).toEqual(['b']);
    // Players-dokumentet slettes og oprettes igen → create-triggeren.
    db._data.delete('games/sl/players/b');
    db._data.set('games/sl/players/b', { uid: 'b' });
    await tilmeld(db, 'b');
    expect(db._data.get(LIGA).memberUids).toEqual(['a']);
  });
});

// ---------------------------------------------------------------------------
// Knappen
// ---------------------------------------------------------------------------
describe('meldAlleIndCore — knappen «👥 Meld alle ind»', () => {
  it('tør-kørsel: 0 skrivninger, navnene på de nye, hvem der springes over og hvorfor — og ALDRIG code', async () => {
    const db = fakeDb(verden({
      [LIGA]: VORES(['a']), [AFGANG]: { udmeldte: ['c'] },
      'games/sl/players/a': { uid: 'a', leagueIds: ['alle'] },
    }));
    const svar = await knap(db);
    expect(db.log.skriv).toEqual([]);
    expect(svar).toMatchObject({
      dryRun: true, lukket: false, ligaFindes: true, konflikt: false, status: 'tilfoej',
      medlemmer: 1, aktive: 4, melderInd: 1, nye: ['Bo'],
      sprunget: { forlodLigaen: ['Cecilie'], afviste: 1 }, spejlMangler: 0, aabneAlarmer: 0,
      spil: { id: 'sl', navn: 'Superligaen', status: 'live' },
    });
    expect(JSON.stringify(svar)).not.toMatch(/"code"/);
  });

  it('spejlMangler: medlemmer, hvis players-dokument ikke bærer `alle` i leagueIds', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES(['a', 'b']), 'games/sl/players/a': { uid: 'a', leagueIds: ['alle'] } }));
    expect((await knap(db)).spejlMangler).toBe(1);
  });

  it('våd kørsel: opretter ligaen og melder ind; anden tør-kørsel viser 0 nye — og alarmerne lukkes', async () => {
    const loes = vi.fn(async () => ({ lukket: 2 }));
    const db = fakeDb(verden());
    const res = await knap(db, { dryRun: false, loes });
    expect(res.skrevet).toMatchObject({ oprettet: true, meldtInd: 3, fejl: [] });
    expect(db._data.get(LIGA)).toMatchObject({ ownerUid: null, code: null, memberUids: ['a', 'b', 'c'] });
    expect(loes).toHaveBeenCalledWith(db, FieldValue, expect.objectContaining({ type: 'alleLiga', gameId: 'sl' }));
    expect(res.lukkedeAlarmer).toBe(2);
    const igen = await knap(db);
    expect(igen.melderInd).toBe(0);
  });

  it('en våd kørsel med 0 nye skriver intet i ligaen — men lukker stadig alarmerne (QC)', async () => {
    const loes = vi.fn(async () => ({ lukket: 1 }));
    const db = fakeDb(verden({ [LIGA]: VORES(['a', 'b', 'c']) }));
    const res = await knap(db, { dryRun: false, loes });
    expect(db.log.skriv).toEqual([]);
    expect(loes).toHaveBeenCalledTimes(1);
    expect(res.lukkedeAlarmer).toBe(1);
  });

  it('bidder à ALLE_BID: 23 nye giver én create + to arrayUnion', async () => {
    const ekstra = {};
    for (let i = 0; i < 23; i += 1) {
      ekstra[`users/p${i}`] = { status: 'approved' };
      ekstra[`games/t/players/p${i}`] = { uid: `p${i}` };
    }
    const db = fakeDb({ 'users/adm': ADMIN, 'games/t': { name: 'T', status: 'open' }, ...ekstra });
    const res = await meldAlleIndCore(db, FieldValue, { uid: 'adm', gameId: 't', dryRun: false, loes: vi.fn(), taelAlarmer: vi.fn(async () => 0) });
    expect(ALLE_BID).toBe(10);
    const w = db.log.skriv.filter((s) => s.path === 'games/t/leagues/alle');
    expect(w.map((x) => x.op)).toEqual(['create', 'update', 'update']);
    expect(w[0].f.memberUids).toHaveLength(10);
    expect(w[2].f.memberUids.__union).toHaveLength(3);
    expect(res.skrevet.meldtInd).toBe(23);
  });

  it('gentjek pr. bid: den, der er forladt eller udmeldt SIDEN planen, meldes ikke ind', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES([]), 'games/sl/players/b': { uid: 'b', forladt: true }, [AFGANG]: { udmeldte: ['c'] } }));
    const plan = { status: 'tilfoej', nye: ['a', 'b', 'c'] };
    const res = await udfoerAlleLigaPlan(db, FieldValue, { gameId: 'sl', plan, af: 'adm' });
    expect(res).toMatchObject({ meldtInd: 1, sprunget: 2, fejl: [] });
    expect(db._data.get(LIGA).memberUids).toEqual(['a']);
  });

  it('kapløbet: «opret», men ligaen findes allerede (vores) → arrayUnion; ikke vores → fejl og intet skrevet', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES(['a']) }));
    const res = await udfoerAlleLigaPlan(db, FieldValue, { gameId: 'sl', plan: { status: 'opret', nye: ['a', 'b'] }, af: 'x' });
    expect(res).toMatchObject({ oprettet: false, meldtInd: 1, fejl: [] });
    expect(db._data.get(LIGA).memberUids).toEqual(['a', 'b']);

    const db2 = fakeDb(verden({ [LIGA]: { name: 'Kapret', ownerUid: 'c', code: 'KODE12', memberUids: ['c'] } }));
    const r2 = await udfoerAlleLigaPlan(db2, FieldValue, { gameId: 'sl', plan: { status: 'opret', nye: ['a'] }, af: 'x' });
    expect(r2.fejl).toHaveLength(1);
    expect(db2.log.skriv).toEqual([]);
  });

  it('konflikt: våd kørsel skriver intet og lukker IKKE alarmerne', async () => {
    const loes = vi.fn();
    const db = fakeDb(verden({ [LIGA]: { name: 'Kapret', ownerUid: 'c', code: 'KODE12', memberUids: ['c'] } }));
    const res = await knap(db, { dryRun: false, loes });
    expect(res.konflikt).toBe(true);
    expect(res.melderInd).toBe(0);
    expect(db.log.skriv).toEqual([]);
    expect(loes).not.toHaveBeenCalled();
  });

  it('et afsluttet spil bagfyldes ikke (D5): lukket:true, 0 nye, våd kørsel skriver intet', async () => {
    const loes = vi.fn();
    const db = fakeDb(verden({ 'games/sl': { name: 'Superligaen', status: 'finished' } }));
    const res = await knap(db, { dryRun: false, loes });
    expect(res).toMatchObject({ lukket: true, melderInd: 0, nye: [] });
    expect(db.log.skriv).toEqual([]);
    expect(loes).not.toHaveBeenCalled();
  });

  it('gaten: kun godkendt owner/globalAdmin — og spillet skal findes', async () => {
    const db = fakeDb(verden({ 'users/mod': { status: 'approved', role: 'gameAdmin' }, 'users/ven': { status: 'pending', role: 'owner' } }));
    await expect(knap(db, { uid: 'mod' })).rejects.toThrow('not-admin');
    await expect(knap(db, { uid: 'ven' })).rejects.toThrow('not-approved');
    await expect(knap(db, { uid: null })).rejects.toThrow('unauthenticated');
    await expect(knap(db, { gameId: 'findesikke' })).rejects.toThrow('no-game');
  });
});

// ---------------------------------------------------------------------------
// Liga-kopien kopierer aldrig forgængerens liga for alle
// ---------------------------------------------------------------------------
describe('liga-kopien springer forgængerens liga for alle over', () => {
  const kopiVerden = () => ({
    'users/adm': ADMIN,
    'users/e1': { status: 'approved', displayName: 'Ejer' },
    'users/m1': { status: 'approved', displayName: 'Mads' },
    'games/efteraar': { name: 'PL efterår' },
    'games/foraar': { name: 'PL forår', forgaenger: 'efteraar' },
    'games/efteraar/leagues/A': { name: 'Vennerne', ownerUid: 'e1', memberUids: ['e1', 'm1'], code: 'HEMMELIGA' },
    'games/efteraar/leagues/alle': VORES(['e1', 'm1']),
    'games/foraar/players/e1': { uid: 'e1' },
    'games/foraar/players/m1': { uid: 'm1' },
    'games/foraar/ligaKopiValg/A': { valgt: true },
  });

  it('knappen: tør-kørslen lister KUN de private ligaer — og et valg på `alle` er ugyldigt', async () => {
    const db = fakeDb(kopiVerden());
    const svar = await kopierLigaerCore(db, FieldValue, { uid: 'adm', gameId: 'foraar', dryRun: true, loes: vi.fn(), taelAlarmer: vi.fn(async () => 0) });
    expect(svar.ligaer.map((l) => l.kildeId)).toEqual(['A']);
    await expect(kopierLigaerCore(db, FieldValue, { uid: 'adm', gameId: 'foraar', dryRun: true, valg: { alle: true }, loes: vi.fn(), taelAlarmer: vi.fn(async () => 0) }))
      .rejects.toThrow('bad-valg');
  });

  it('triggeren: en ny spiller fra forgængerens liga for alle får ingen kopi af den', async () => {
    const db = fakeDb({ ...kopiVerden(), 'games/foraar/ligaKopiValg/alle': { valgt: true } });
    await ligaKopiVedTilmeldingCore(db, FieldValue, { gameId: 'foraar', uid: 'e1', meld: vi.fn() });
    const nyeLigaer = db.log.skriv.filter((s) => /^games\/foraar\/(leagues|ligaKopier)\//.test(s.path));
    expect(nyeLigaer.some((s) => s.path.endsWith('/alle'))).toBe(false);
    expect(nyeLigaer.every((s) => s.f?.name !== 'Alle i spillet')).toBe(true);
    // Vennerne kopieres (ejeren meldte sig til) — filteret tager kun `alle`.
    expect(nyeLigaer.some((s) => s.f?.name === 'Vennerne')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Rettelser efter rollernes gennemgang (Test Manager på 45c21f0)
// ---------------------------------------------------------------------------
/**
 * Lad liga-dokumentets create/update kaste. `gange` pr. operation: hvor mange
 * kald der kaster, før det virker (Infinity = altid).
 */
function medFejlendeLiga(db, { create = 0, update = 0 } = {}) {
  const tilbage = { create, update };
  const ægte = db.collection;
  db.collection = (n) => {
    const c = ægte(n);
    if (n !== 'games') return c;
    return {
      ...c,
      doc: (id) => {
        const r = c.doc(id);
        return {
          ...r,
          collection: (sub) => {
            const cc = r.collection(sub);
            if (sub !== 'leagues') return cc;
            return {
              ...cc,
              doc: (lid) => {
                const lr = cc.doc(lid);
                const fejl = (op) => async (...a) => {
                  if (tilbage[op] > 0) { tilbage[op] -= 1; throw new Error(`${op} faldt`); }
                  return lr[op](...a);
                };
                return { ...lr, create: fejl('create'), update: fejl('update') };
              },
            };
          },
        };
      },
    };
  };
  return db;
}

describe('index.js — rørføringen for ligaen for alle', () => {
  const kilde = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const udsnitAf = (navn) => kilde.split(`exports.${navn}`)[1].split('exports.')[0]
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  it('alleLigaVedTilmelding er en create-trigger på games/{gameId}/players/{uid} og kalder alleLigaVedTilmeldingCore med gameId og uid', () => {
    // TM-fund S13/S14: `const out = null` og onDocumentWritten gav begge grøn
    // suite. onWritten ville melde tilbagevendende spillere ind igen (bryder D1).
    expect(kilde).toMatch(/exports\.alleLigaVedTilmelding = onDocumentCreated\(\s*\{ document: 'games\/\{gameId\}\/players\/\{uid\}'/);
    const udsnit = udsnitAf('alleLigaVedTilmelding');
    expect(udsnit).not.toContain('onDocumentWritten');
    expect(udsnit).not.toContain('onDocumentUpdated');
    expect(udsnit).toContain('const { gameId, uid } = event.params;');
    expect(udsnit).toContain('const out = await alleLigaVedTilmeldingCore(getFirestore(), FieldValue, { gameId, uid });');
    expect(udsnit.match(/\buid\s*=/g)).toBeNull();
    expect(udsnit.match(/\bgameId\s*=/g)).toBeNull();
    expect(udsnit.match(/\bout\s*=/g)).toHaveLength(1);
    expect(kilde).toMatch(/meldAlleIndCore, alleLigaVedTilmeldingCore, huskAlleLigaAfgangCore,[\s\S]*?\} = require\('\.\/gameLeagues'\);/);
  });

  it('meldAlleIndIAlleLiga går gennem dryRunFraKald og giver kun gameId, uid og dryRun videre til meldAlleIndCore', () => {
    // TM-fund S12: `request.data?.dryRun === true` ville skrive ved et kald
    // uden dryRun — med grøn suite.
    expect(kilde).toMatch(/exports\.meldAlleIndIAlleLiga = onCall\(\{ region: REGION, timeoutSeconds: 300 \}/);
    const udsnit = udsnitAf('meldAlleIndIAlleLiga');
    expect(udsnit).toContain('const dryRun = dryRunFraKald(request.data);');
    expect(udsnit.match(/\bdryRun\s*=/g)).toHaveLength(1);
    expect(udsnit).toContain('const uid = request.auth?.uid;');
    expect(udsnit).toContain("const gameId = String(request.data?.gameId || '').trim();");
    expect(udsnit).toContain('return await meldAlleIndCore(getFirestore(), FieldValue, { uid, gameId, dryRun });');
    // Kaldet tager KUN gameId og dryRun — ingen uid-liste fra klienten.
    expect([...udsnit.matchAll(/request\.data\?\.(\w+)/g)].map((m) => m[1])).toEqual(['gameId']);
  });
});

describe('meldAlleIndCore — fejl lukker aldrig alarmen', () => {
  it('våd kørsel med en fejlet skrivning lukker IKKE alarmerne (update kaster)', async () => {
    const loes = vi.fn(async () => ({ lukket: 3 }));
    const db = medFejlendeLiga(fakeDb(verden({ [LIGA]: VORES(['a']) })), { update: Infinity });
    const res = await knap(db, { dryRun: false, loes });
    expect(res.skrevet.fejl).toHaveLength(1);
    expect(res.skrevet.meldtInd).toBe(0);
    expect(loes).not.toHaveBeenCalled();
    expect(res.lukkedeAlarmer).toBe(0);
  });

  it('våd kørsel med en fejlet oprettelse lukker IKKE alarmerne (create kaster)', async () => {
    const loes = vi.fn(async () => ({ lukket: 3 }));
    const db = medFejlendeLiga(fakeDb(verden()), { create: Infinity });
    const res = await knap(db, { dryRun: false, loes });
    expect(res.skrevet.fejl.length).toBeGreaterThan(0);
    expect(db._data.has(LIGA)).toBe(false);
    expect(loes).not.toHaveBeenCalled();
    expect(res.lukkedeAlarmer).toBe(0);
  });
});

describe('udfoerAlleLigaPlan — gentjek og gen-forsøg', () => {
  it('gentjek: en uid UDEN players-dokument (slettet siden planen) meldes ikke ind', async () => {
    const db = fakeDb(verden({ [LIGA]: VORES([]) }));
    db._data.delete('games/sl/players/b');
    const res = await udfoerAlleLigaPlan(db, FieldValue, { gameId: 'sl', plan: { status: 'tilfoej', nye: ['a', 'b', 'spøgelse'] }, af: 'adm' });
    expect(res).toMatchObject({ meldtInd: 1, sprunget: 2, fejl: [] });
    expect(db._data.get(LIGA).memberUids).toEqual(['a']);
  });

  it('«opret», hvor første bids create fejler: næste bid prøver create IGEN — ingen update på et dokument, der ikke findes', async () => {
    const ekstra = {};
    for (let i = 0; i < 13; i += 1) {
      ekstra[`users/p${i}`] = { status: 'approved' };
      ekstra[`games/t/players/p${i}`] = { uid: `p${i}` };
    }
    const db = medFejlendeLiga(fakeDb({ 'games/t': { name: 'T', status: 'open' }, ...ekstra }), { create: 1 });
    const nye = Array.from({ length: 13 }, (_, i) => `p${i}`);
    const res = await udfoerAlleLigaPlan(db, FieldValue, { gameId: 't', plan: { status: 'opret', nye }, af: 'adm' });
    expect(res.fejl).toEqual(['create faldt']);
    expect(res.oprettet).toBe(true);
    expect(res.meldtInd).toBe(3);
    const w = db.log.skriv.filter((s) => s.path === 'games/t/leagues/alle');
    expect(w.map((x) => x.op)).toEqual(['create']);
    expect(w[0].f).toMatchObject({ ownerUid: null, code: null, memberUids: ['p10', 'p11', 'p12'] });
  });
});

describe('huskAlleLigaAfgangCore — fejl kastes videre', () => {
  it('en fejlet skrivning af afgangen kaster — så syncPlayerLeagues står som fejlet', async () => {
    const db = fakeDb({});
    const ægte = db.collection;
    db.collection = (n) => {
      const c = ægte(n);
      if (n !== 'games') return c;
      return { ...c, doc: (id) => ({ ...c.doc(id), collection: (sub) => { const cc = c.doc(id).collection(sub); return sub === 'alleLigaAfgang' ? { ...cc, doc: (d) => ({ ...cc.doc(d), set: async () => { throw new Error('afgang faldt'); } }) } : cc; } }) };
    };
    const fejl = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(huskAlleLigaAfgangCore(db, FieldValue, { gameId: 'sl', leagueId: 'alle', removed: ['a'] })).rejects.toThrow('afgang faldt');
    expect(fejl.mock.calls.some((c) => String(c[0]).includes('afgang IKKE husket'))).toBe(true);
    fejl.mockRestore();
  });
});
