// ---------------------------------------------------------------------------
// Kvote-vagten (kildeKvote.js): cache pr. URL i Firestore, loft pr. UTC-døgn,
// afvisning gemt til sweep'ets ene alarm — og at den aldrig fejler tavst.
// ---------------------------------------------------------------------------
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  lavKvoteFetch, afvisning, kvoteStatus, kvoteLinje, sweepKvote, fetchForSpil, erKvoteFejl, LOFT, RESERVE, TTL_MS, FEJL_TTL_MS,
} = require('./kildeKvote');

const DEL = { __delete: true };
const FV = { delete: () => DEL, serverTimestamp: () => '__ts' };

/** Dyb merge som Firestore set({merge:true}) — inkl. FieldValue.delete i et map. */
function flet(maal, kilde) {
  for (const [k, v] of Object.entries(kilde)) {
    if (v === DEL) delete maal[k];
    else if (v && typeof v === 'object' && !Array.isArray(v)) maal[k] = flet({ ...(maal[k] || {}) }, v);
    else maal[k] = v;
  }
  return maal;
}

function fakeDb(start = {}) {
  let doc = structuredClone(start);
  let finnes = Object.keys(start).length > 0;
  const ref = {
    async get() { return { exists: finnes, data: () => structuredClone(doc) }; },
    async set(p, o) { expect(o?.merge).toBe(true); doc = flet(doc, p); finnes = true; },
  };
  return {
    doc: () => doc,
    collection: (navn) => { expect(navn).toBe('kildeKvote'); return { doc: () => ref }; },
    async runTransaction(fn) {
      const skriv = [];
      const ud = await fn({
        get: async () => ({ exists: finnes, data: () => structuredClone(doc) }),
        set: (r, p, o) => { expect(o?.merge).toBe(true); skriv.push(p); },
      });
      for (const p of skriv) { doc = flet(doc, p); finnes = true; }
      return ud;
    },
  };
}

const NU = Date.parse('2026-12-03T17:30:00Z');
function kilde({ status = 200, body = { data: [] }, remaining = '90', limit = '100' } = {}) {
  const fn = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => ({ 'x-ratelimit-requests-remaining': remaining, 'x-ratelimit-requests-limit': limit })[n] ?? null },
    json: async () => body,
  }));
  return fn;
}

describe('lavKvoteFetch — cache og tælling', () => {
  it('bærer mærket kvoteVagt, tæller kaldet FØR det sendes og gemmer kildens rest', async () => {
    const db = fakeDb();
    const f = kilde();
    const vagt = lavKvoteFetch(db, FV, { kilde: 'highlightly', fetchFn: f, nowFn: () => NU });
    expect(vagt.kvoteVagt).toBe(true);
    const r = await vagt('https://x/matches?date=2026-12-03', { headers: { a: 1 }, kvoteTtlMs: 1000 });
    expect(await r.json()).toEqual({ data: [] });
    expect(db.doc()).toMatchObject({ kilde: 'highlightly', dag: '2026-12-03', brugt: 1, remaining: 90, limit: 100, remainingDag: '2026-12-03' });
    // kvoteTtlMs er vagtens — den sendes ALDRIG videre til kilden.
    expect(f.mock.calls[0][1]).toEqual({ headers: { a: 1 } });
  });

  it('serverer fra cachen inden for TTL — uden kald og uden tælling; efter TTL kaldes igen', async () => {
    const db = fakeDb();
    const f = kilde({ body: { data: [1] } });
    let t = NU;
    const ny = () => lavKvoteFetch(db, FV, { kilde: 'highlightly', fetchFn: f, nowFn: () => t });
    await ny()('u1');
    t = NU + TTL_MS - 1;
    const r = await ny()('u1');
    expect(r.fraCache).toBe(true);
    expect(await r.json()).toEqual({ data: [1] });
    expect(f).toHaveBeenCalledTimes(1);
    expect(db.doc().brugt).toBe(1);
    t = NU + TTL_MS;
    await ny()('u1');
    expect(f).toHaveBeenCalledTimes(2);
    expect(db.doc().brugt).toBe(2);
  });

  it('kalderens TTL (kvoteTtlMs) styrer levetiden', async () => {
    const db = fakeDb();
    const f = kilde();
    let t = NU;
    const ny = () => lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => t });
    await ny()('u', { kvoteTtlMs: 3 * 3600000 });
    t = NU + 2 * 3600000;
    await ny()('u', { kvoteTtlMs: 3 * 3600000 });
    expect(f).toHaveBeenCalledTimes(1);
    await ny()('u', { kvoteTtlMs: 60000 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('en cachepost uden læseligt `at` regnes for udløbet', async () => {
    const f = kilde();
    const db = fakeDb({ dag: '2026-12-03', brugt: 3 });
    const vagt = lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU });
    await vagt('u');
    const nøgle = Object.keys(db.doc().cache)[0];
    db.doc().cache[nøgle].at = 'skrald';
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU + 1000 })('u');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('cache-nøglen er hele URL\'en (to datoer = to poster) og sikker som feltnavn', async () => {
    const db = fakeDb();
    const vagt = lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: kilde(), nowFn: () => NU });
    await vagt('https://a.b/m?date=2026-12-03');
    await vagt('https://a.b/m?date=2026-12-04');
    const noegler = Object.keys(db.doc().cache);
    expect(noegler).toHaveLength(2);
    for (const k of noegler) expect(k).toMatch(/^[0-9a-f]{16}$/);
  });

  it('samme URL to gange i ÉN kørsel koster ét opslag (memo)', async () => {
    const db = fakeDb();
    const f = kilde();
    const vagt = lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU, manuel: true });
    await vagt('u'); await vagt('u');
    expect(f).toHaveBeenCalledTimes(1);
    expect(db.doc().brugt).toBe(1);
  });

  // Før blev et fejlsvar slet ikke cachet: en forkert nøgle (401) blev slået
  // op hvert minut, ~65 kald på én kampaften (QC på koden). Nu højst hvert
  // 5. minut — også når kalderens TTL er længere — og stadig som fejl.
  it('et fejlsvar caches i højst 5 min (ikke kalderens længere TTL) og serveres som fejl', async () => {
    const db = fakeDb();
    const f = kilde({ status: 401, body: { fejl: 'x' } });
    const kald = (t, ttl) => lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU + t })('u', { kvoteTtlMs: ttl });
    const r = await kald(0, 3 * 3600000);
    expect(r.ok).toBe(false);
    expect(Object.values(db.doc().cache)).toEqual([{ at: NU, status: 401, body: null }]);
    const igen = await kald(4 * 60000 + 59000, 3 * 3600000);
    expect(igen.ok).toBe(false);
    expect(igen.status).toBe(401);
    expect(f).toHaveBeenCalledTimes(1);
    expect(db.doc().brugt).toBe(1);
    await kald(5 * 60000, 3 * 3600000);
    expect(f).toHaveBeenCalledTimes(2);
    expect(FEJL_TTL_MS).toBe(5 * 60000);
  });

  it('et fejlsvar respekterer en KORTERE kalder-TTL', async () => {
    const db = fakeDb();
    const f = kilde({ status: 500 });
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU })('u', { kvoteTtlMs: 60000 });
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU + 61000 })('u', { kvoteTtlMs: 60000 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('knappen (manuel) spørger igen trods et cachet fejlsvar', async () => {
    const db = fakeDb();
    const f = kilde({ status: 503 });
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU })('u');
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU + 1000, manuel: true })('u');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('manuel springer cachen over (start med vilje = frisk svar)', async () => {
    const db = fakeDb();
    const f = kilde();
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU })('u');
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU + 1000, manuel: true })('u');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('rydder cacheposter ældre end et døgn, når den alligevel skriver', async () => {
    const db = fakeDb({ dag: '2026-12-02', brugt: 5, cache: { gammel: { at: NU - 25 * 3600000, status: 200, body: {} } } });
    await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: kilde(), nowFn: () => NU })('u');
    expect(db.doc().cache).not.toHaveProperty('gammel');
    // Nyt UTC-døgn: tællingen starter forfra.
    expect(db.doc().brugt).toBe(1);
  });
});

describe('loftet — fail-closed og synligt', () => {
  it('afvisning: skemaets loft, knappernes loft og kildens rest (samme UTC-døgn)', () => {
    const dag = '2026-12-03';
    expect(LOFT).toEqual({ skema: 75, manuel: 92 });
    expect(RESERVE).toEqual({ skema: 8, manuel: 2 });
    expect(afvisning({ dag, brugt: 74 }, { nowMs: NU, manuel: false })).toBeNull();
    expect(afvisning({ dag, brugt: 75 }, { nowMs: NU, manuel: false })).toMatch(/kvoteloftet er nået: 75/);
    expect(afvisning({ dag, brugt: 75 }, { nowMs: NU, manuel: true })).toBeNull();
    expect(afvisning({ dag, brugt: 92 }, { nowMs: NU, manuel: true })).toMatch(/loftet for knapperne er 92/);
    // Gårsdagens tælling gælder ikke.
    expect(afvisning({ dag: '2026-12-02', brugt: 99 }, { nowMs: NU, manuel: false })).toBeNull();
    expect(afvisning({ dag, brugt: 1, remaining: 9, remainingDag: dag }, { nowMs: NU, manuel: false })).toBeNull();
    expect(afvisning({ dag, brugt: 1, remaining: 8, remainingDag: dag }, { nowMs: NU, manuel: false })).toMatch(/kun 8 opslag tilbage/);
    expect(afvisning({ dag, brugt: 1, remaining: 8, remainingDag: dag }, { nowMs: NU, manuel: true })).toBeNull();
    expect(afvisning({ dag, brugt: 1, remaining: 0, remainingDag: '2026-12-02' }, { nowMs: NU, manuel: false })).toBeNull();
  });

  it('en afvist kørsel kalder IKKE kilden, kaster «KVOTE:» og gemmer afvisningen til sweep\'et', async () => {
    const db = fakeDb({ dag: '2026-12-03', brugt: 75 });
    const f = kilde();
    const vagt = lavKvoteFetch(db, FV, { kilde: 'highlightly', fetchFn: f, nowFn: () => NU });
    let fejl;
    try { await vagt('u'); } catch (e) { fejl = e; }
    expect(erKvoteFejl(fejl.message)).toBe(true);
    expect(fejl.message).toMatch(/^KVOTE: highlightly: kvoteloftet/);
    expect(f).not.toHaveBeenCalled();
    expect(db.doc()).toMatchObject({ brugt: 75, afvistDag: '2026-12-03', afvistAt: NU });
    expect(erKvoteFejl('resultater: HTTP 500')).toBe(false);
  });

  it('et kald, der kaster, har stadig kostet kvote (tælling før kaldet)', async () => {
    const db = fakeDb();
    const f = vi.fn(async () => { throw new Error('timeout'); });
    await expect(lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => NU })('u')).rejects.toThrow('timeout');
    expect(db.doc().brugt).toBe(1);
  });
});

describe('Drift: linjen og den ene alarm', () => {
  it('kvoteLinje: rest, egne kald og niveau', () => {
    expect(kvoteLinje({ brugt: 0, remaining: null, limit: null }).tekst).toMatch(/ingen opslag i dag endnu/);
    expect(kvoteLinje({ brugt: 12, remaining: 81, limit: 100 })).toEqual({
      tekst: expect.stringMatching(/^Highlightly-kvote: 81 af 100 opslag tilbage \(vores kald i dag: 12;/), niveau: 'ok',
    });
    expect(kvoteLinje({ brugt: 12, remaining: 20, limit: 100 }).niveau).toBe('advarsel');
    expect(kvoteLinje({ brugt: 65, remaining: 30, limit: 100 }).niveau).toBe('advarsel');
  });

  function samler() {
    const linjer = [];
    return {
      linjer,
      ok: (t) => linjer.push(['ok', t]),
      advarsel: (t) => linjer.push(['advarsel', t]),
      fejl: (t) => linjer.push(['fejl', t]),
    };
  }
  const g = { gameId: 'hem2026-damer', kvote: { kilde: 'highlightly' } };

  it('en afvisning tidligere i dag (minut-jobbet) → gul linje + alarmen kvote; ellers lukkes alarmen', async () => {
    const meld = vi.fn(async () => {});
    const loes = vi.fn(async () => {});
    const st = samler();
    const db = fakeDb({ dag: '2026-12-03', brugt: 40, afvistDag: '2026-12-03', afvistGrund: 'kilden melder kun 3 opslag tilbage' });
    const k = await sweepKvote(db, FV, { g, st, meld, loes, nowMs: NU });
    expect(k.afvist).toMatch(/tidligere i dag/);
    expect(st.linjer[0][0]).toBe('advarsel');
    expect(st.linjer[0][1]).toMatch(/SPÆRRET/);
    expect(meld).toHaveBeenCalledWith(db, FV, expect.objectContaining({ type: 'kvote', gameId: 'hem2026-damer' }));
    expect(meld.mock.calls[0][2].besked).toMatch(/✍️/);
    expect(loes).not.toHaveBeenCalled();

    const st2 = samler();
    await sweepKvote(fakeDb({ dag: '2026-12-03', brugt: 4, remaining: 96, remainingDag: '2026-12-03', limit: 100 }),
      FV, { g, st: st2, meld, loes, nowMs: NU });
    expect(st2.linjer).toEqual([['ok', expect.stringMatching(/96 af 100/)]]);
    expect(loes).toHaveBeenCalledWith(expect.anything(), FV, { type: 'kvote', gameId: 'hem2026-damer', aktuelleKampIds: [] });
  });

  it('kvoteStatus: gårsdagens afvisning og tal tæller ikke', async () => {
    const k = await kvoteStatus(fakeDb({ dag: '2026-12-02', brugt: 80, afvistDag: '2026-12-02', afvistGrund: 'x', remaining: 1, remainingDag: '2026-12-02' }), 'h', NU);
    expect(k).toEqual({ brugt: 0, remaining: null, limit: null, afvist: null });
  });

  it('fetchForSpil: vagten kun for spil med kvote', () => {
    const db = fakeDb();
    expect(fetchForSpil(db, FV, g).kvoteVagt).toBe(true);
    expect(fetchForSpil(db, FV, { gameId: 'superliga2627' })).toBeUndefined();
  });
});

describe('MUTATIONSHULLER — knapperne, cache-fejl, standardlevetid og advarselsgrænse', () => {
  it('fetchForSpil med {manuel:true}: knappen må til 92, skemaet stoppes ved 75 (samme døgn, samme dokument)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NU);
    vi.stubGlobal('fetch', kilde());
    try {
      const g = { gameId: 'hem2026-damer', kvote: { kilde: 'highlightly' } };
      const db = fakeDb({ dag: '2026-12-03', brugt: 80 });
      await expect(fetchForSpil(db, FV, g)('https://x/a')).rejects.toThrow(/KVOTE:/);
      await expect(fetchForSpil(db, FV, g, { manuel: true })('https://x/a')).resolves.toMatchObject({ ok: true });
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });

  it('en fejlet cache-skrivning koster IKKE det betalte svar (vagten kaster ikke, svaret leveres)', async () => {
    const db = fakeDb();
    const basis = db.collection;
    db.collection = (n) => {
      const c = basis(n);
      const ref = c.doc();
      return { doc: () => ({ ...ref, set: async () => { throw new Error('skriv fejlede'); } }) };
    };
    const advarsel = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const r = await lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: kilde({ body: { data: [1] } }), nowFn: () => NU })('u');
      expect(await r.json()).toEqual({ data: [1] });
      expect(advarsel).toHaveBeenCalled();
    } finally { advarsel.mockRestore(); }
  });

  it('standardlevetiden er 5 min: et kald uden kvoteTtlMs serveres fra cache ved +4:59, men ikke ved +5:00', async () => {
    expect(TTL_MS).toBe(5 * 60 * 1000);
    const f = kilde();
    const db = fakeDb();
    const ny = (t) => lavKvoteFetch(db, FV, { kilde: 'h', fetchFn: f, nowFn: () => t });
    await ny(NU)('u');
    await ny(NU + 299000)('u');
    expect(f).toHaveBeenCalledTimes(1);
    await ny(NU + 300000)('u');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('kvoteLinje: gul advarsel fra 65 kald (loft − 10), ikke ved 64', () => {
    expect(kvoteLinje({ brugt: LOFT.skema - 11, remaining: null, limit: null }).niveau).toBe('ok');
    expect(kvoteLinje({ brugt: LOFT.skema - 10, remaining: null, limit: null }).niveau).toBe('advarsel');
  });
});
