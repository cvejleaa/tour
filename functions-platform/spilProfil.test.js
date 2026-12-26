// Tests for spilProfil — callablen, der ejer kaldenavnet (unikhed, doven
// frigivelse, navneskift til Runde-Botten, admins nulstilling) og serverens
// ene vej til viste navne (hentSpilVisning).
//
// Fake'en har ÆGTE optimistisk samtidighed: tx.get noterer dokumentets
// version, og ved commit med en ændret version køres fn igen — som Firestore.
// Uden det kunne et indeks-opslag uden for transaktionen ikke skelnes fra et
// indenfor, og to samtidige krav ville se ens ud.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const {
  SPILNAVN_ERR, NAVN_PAUSE_MS, spilNavnFejl, tilHttpsFejl, saetSpilNavnCore, nulstilSpilNavnCore,
  visningsKort, spillerKort, hentSpilVisning,
} = require('./spilProfil.js');
const { navneskiftFakta } = require('./gameRecap.js');
const { spilVisning } = require('./spilNavn.js');

const DELETE = { __delete: true };
const FieldValue = { delete: () => DELETE };
const NU = 1_800_000_000_000;

/** Lille Firestore: stier → {data, version}. Asynkron, så kald fletter. */
function fakeDb(start = {}) {
  const store = new Map();
  let version = 0;
  const saet = (sti, data) => { version += 1; store.set(sti, { data, version }); };
  for (const [sti, data] of Object.entries(start)) saet(sti, data);
  const log = { transaktionsForsoeg: 0 };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  const snap = (sti) => {
    const e = store.get(sti);
    const id = sti.split('/').pop();
    return { id, exists: !!e, data: () => (e ? { ...e.data } : undefined), _v: e ? e.version : 0 };
  };
  const ref = (sti) => ({
    id: sti.split('/').pop(),
    _sti: sti,
    collection: (sub) => col(`${sti}/${sub}`),
    get: async () => { await tick(); return snap(sti); },
  });
  const col = (sti) => ({
    doc: (id) => ref(`${sti}/${id}`),
    get: async () => {
      await tick();
      const dybde = sti.split('/').length + 1;
      const docs = [...store.keys()]
        .filter((k) => k.startsWith(`${sti}/`) && k.split('/').length === dybde)
        .map((k) => snap(k));
      return { docs, size: docs.length };
    },
  });
  const anvend = (sti, patch, merge) => {
    const gammel = merge ? (store.get(sti)?.data || {}) : {};
    const ny = { ...gammel };
    for (const [k, v] of Object.entries(patch)) {
      if (v === DELETE) delete ny[k]; else ny[k] = v;
    }
    saet(sti, ny);
  };

  return {
    _store: store,
    _log: log,
    _data: (sti) => store.get(sti)?.data,
    collection: (navn) => col(navn),
    getAll: async (...refs) => { await tick(); return refs.map((r) => snap(r._sti)); },
    async runTransaction(fn) {
      for (let forsoeg = 0; forsoeg < 5; forsoeg += 1) {
        log.transaktionsForsoeg += 1;
        const laest = new Map();
        const skrivninger = [];
        const tx = {
          get: async (r) => { await tick(); const s = snap(r._sti); laest.set(r._sti, s._v); return s; },
          set: (r, d) => skrivninger.push(['set', r._sti, d]),
          update: (r, d) => skrivninger.push(['update', r._sti, d]),
          delete: (r) => skrivninger.push(['delete', r._sti]),
        };
        const res = await fn(tx);
        await tick();
        const konflikt = [...laest].some(([sti, v]) => (store.get(sti)?.version || 0) !== v);
        if (konflikt) continue;
        for (const [art, sti, d] of skrivninger) {
          if (art === 'delete') store.delete(sti);
          else anvend(sti, d, art === 'update');
        }
        return res;
      }
      throw new Error('for mange forsøg');
    },
  };
}

const GODKENDT = { status: 'approved' };
/** Standard: spillet «Superligaen», A (Anders J.), B (Bo), C (Carla). */
function standard(ekstra = {}) {
  return fakeDb({
    'users/a': { ...GODKENDT, displayName: 'Anders J.' },
    'users/b': { ...GODKENDT, displayName: 'Bo' },
    'users/c': { ...GODKENDT, displayName: 'Carla' },
    'users/adm': { ...GODKENDT, role: 'globalAdmin', displayName: 'Admin' },
    'games/g': { name: 'Superligaen' },
    'games/g/players/a': { uid: 'a' },
    'games/g/players/b': { uid: 'b' },
    'games/g/players/c': { uid: 'c' },
    ...ekstra,
  });
}

const saet = (db, uid, kaldenavn, ekstra = {}) =>
  saetSpilNavnCore(db, FieldValue, { uid, gameId: 'g', kaldenavn, nowMs: NU, ...ekstra });

async function fejlkode(p) {
  try { await p; } catch (e) { return e; }
  throw new Error('forventede en fejl, men kaldet lykkedes');
}

describe('saetSpilNavnCore — sæt og ryd', () => {
  it('sætter kaldenavnet (normaliseret), indekset og tidspunktet', async () => {
    const db = standard();
    const res = await saet(db, 'a', '  Tip   Kongen ');
    expect(res).toEqual({ ok: true, kaldenavn: 'Tip Kongen' });
    expect(db._data('games/g/players/a')).toMatchObject({ kaldenavn: 'Tip Kongen', kaldenavnSatAt: NU, forrigeKaldenavn: null });
    expect(db._data('games/g/navne/tlpkongen')).toEqual({ uid: 'a', satAt: NU });
  });

  it('tom streng rydder navnet og sletter MIT indeks', async () => {
    const db = standard();
    await saet(db, 'a', 'Tipkongen');
    const res = await saet(db, 'a', '', { nowMs: NU + NAVN_PAUSE_MS });
    expect(res).toEqual({ ok: true, kaldenavn: null });
    expect(db._data('games/g/players/a').kaldenavn).toBeUndefined();
    expect(db._data('games/g/navne/tlpkongen')).toBeUndefined();
  });

  it('rydning sletter IKKE en andens indeks — et forældet dokument, han har overtaget, er hans', async () => {
    const db = standard({
      'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen' },
      'games/g/navne/tlpkongen': { uid: 'b', satAt: 1 },
    });
    await saet(db, 'a', '');
    expect(db._data('games/g/navne/tlpkongen')).toEqual({ uid: 'b', satAt: 1 });
  });

  it('skift af navn flytter indekset', async () => {
    const db = standard();
    await saet(db, 'a', 'Tipkongen');
    await saet(db, 'a', 'Ydmyg', { nowMs: NU + NAVN_PAUSE_MS });
    expect(db._data('games/g/navne/tlpkongen')).toBeUndefined();
    expect(db._data('games/g/navne/ydmyg')).toEqual({ uid: 'a', satAt: NU + NAVN_PAUSE_MS });
  });

  it('samme navn igen er en no-op (ingen ny tidsstempel — botten melder ikke noget)', async () => {
    const db = standard({ 'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: 5 } });
    const res = await saet(db, 'a', 'Tipkongen');
    expect(res.uaendret).toBe(true);
    expect(db._data('games/g/players/a').kaldenavnSatAt).toBe(5);
  });

  it('store/små bogstaver i EGET navn kan rettes — indekset er mit, ikke optaget', async () => {
    const db = standard({
      'games/g/players/a': { uid: 'a', kaldenavn: 'tipkongen', kaldenavnSatAt: 5 },
      'games/g/navne/tlpkongen': { uid: 'a', satAt: 5 },
    });
    expect(await saet(db, 'a', 'TipKongen')).toEqual({ ok: true, kaldenavn: 'TipKongen' });
    expect(db._data('games/g/navne/tlpkongen').uid).toBe('a');
    expect(db._data('games/g/players/a').kaldenavn).toBe('TipKongen');
  });

  it('eget fælles navn er tilladt som kaldenavn', async () => {
    const db = standard();
    expect((await saet(db, 'a', 'anders j')).ok).toBe(true);
  });
});

describe('saetSpilNavnCore — unikhed (QC B1)', () => {
  it('afviser en ANDENS kaldenavn — også i forklædning', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Tipkongen' } });
    const e = await fejlkode(saet(db, 'a', 'TIP-K0NGEN'));
    expect(e.message).toBe('navn-optaget');
    expect(e.spil).toBe('Superligaen');
  });

  it('afviser en andens FÆLLES navn, selv når hun bærer et andet kaldenavn', async () => {
    // B hedder «Bo» overalt, men «Zed» i spillet. Uden B1-rettelsen kunne A
    // tage «Bo» — og B's rydning bagefter ville give to «Bo».
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Zed' } });
    expect((await fejlkode(saet(db, 'a', 'Bo'))).message).toBe('navn-optaget');
  });

  it('en spiller, der har FORLADT spillet, beholder sit navn', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Tipkongen', forladt: true } });
    expect((await fejlkode(saet(db, 'a', 'Tipkongen'))).message).toBe('navn-optaget');
  });

  it('en SLETTET konto frigiver navnet', async () => {
    const db = standard({
      'games/g/players/b': { uid: 'b', kaldenavn: 'Tipkongen', slettet: true },
      'games/g/navne/tlpkongen': { uid: 'b', satAt: 1 },
    });
    expect((await saet(db, 'a', 'Tipkongen')).ok).toBe(true);
    expect(db._data('games/g/navne/tlpkongen').uid).toBe('a');
  });

  it('kun spillerne i DETTE spil tæller', async () => {
    const db = standard({ 'games/andet/players/b': { uid: 'b', kaldenavn: 'Tipkongen' } });
    expect((await saet(db, 'a', 'Tipkongen')).ok).toBe(true);
  });

  it('reserverede og ugyldige navne afvises med fladens egen tekst', async () => {
    const db = standard();
    const r = await fejlkode(saet(db, 'a', 'Runde Bot'));
    expect(r.message).toBe('bad-name');
    expect(r.besked).toBe('Navnet er reserveret.');
    const t = await fejlkode(saet(db, 'a', '--'));
    expect(t.besked).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(db._store.has('games/g/navne/')).toBe(false);
    expect(db._data('games/g/players/a').kaldenavn).toBeUndefined();
  });
});

describe('saetSpilNavnCore — doven frigivelse af indekset', () => {
  // Holderen står kun i indekset; tjekket uden for transaktionen ser ham ikke
  // som optaget (hans dokument bærer ikke navnet). Indekset afgør.
  const medIndeks = (holderData) => standard({
    'games/g/navne/tlpkongen': { uid: 'b', satAt: 1 },
    ...(holderData === undefined ? {} : { 'games/g/players/b': holderData }),
  });

  it('holderens dokument mangler → ledigt', async () => {
    const db = standard({ 'games/g/navne/tlpkongen': { uid: 'zz', satAt: 1 } });
    expect((await saet(db, 'a', 'Tipkongen')).ok).toBe(true);
  });

  it('holderen er slettet → ledigt', async () => {
    expect((await saet(medIndeks({ uid: 'b', slettet: true }), 'a', 'Tipkongen')).ok).toBe(true);
  });

  it('holderen har skiftet navn → ledigt', async () => {
    expect((await saet(medIndeks({ uid: 'b', kaldenavn: 'Ydmyg' }), 'a', 'Tipkongen')).ok).toBe(true);
  });

  it('holderen bærer stadig navnet → optaget (indekset alene afgør, også uden for-tjekket)', async () => {
    // Fælles-navne-tjekket uden for tx ser ham (kaldenavn), så her bevises
    // indeks-grenen direkte: dokumentet skrives MELLEM for-tjekket og tx.
    const db = standard();
    const orig = db.runTransaction.bind(db);
    db.runTransaction = async (fn) => {
      db._store.set('games/g/players/b', { data: { uid: 'b', kaldenavn: 'Tipkongen' }, version: 999 });
      db._store.set('games/g/navne/tlpkongen', { data: { uid: 'b', satAt: 1 }, version: 1000 });
      return orig(fn);
    };
    expect((await fejlkode(saet(db, 'a', 'Tipkongen'))).message).toBe('navn-optaget');
  });
});

describe('saetSpilNavnCore — samtidige krav', () => {
  it('to krav på samme navn, flettet sammen: præcis ét lykkes, det andet er optaget', async () => {
    const db = standard();
    const res = await Promise.allSettled([saet(db, 'a', 'Tipkongen'), saet(db, 'c', 'tipkongen')]);
    const ok = res.filter((r) => r.status === 'fulfilled');
    const nej = res.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(nej).toHaveLength(1);
    expect(nej[0].reason.message).toBe('navn-optaget');
    // Kun ÉN spiller bærer navnet, og indekset peger på hende.
    const baerere = ['a', 'c'].filter((u) => db._data(`games/g/players/${u}`).kaldenavn);
    expect(baerere).toHaveLength(1);
    expect(db._data('games/g/navne/tlpkongen').uid).toBe(baerere[0]);
    // Den tabende transaktion tog om — det er sådan, den så navnet som taget.
    expect(db._log.transaktionsForsoeg).toBeGreaterThan(2);
  });
});

describe('saetSpilNavnCore — adgang', () => {
  it('kræver login, godkendt bruger, et spil og en aktiv deltager', async () => {
    const db = standard({
      'users/p': { status: 'pending', displayName: 'P' },
      'users/u': { ...GODKENDT, displayName: 'U' },
      'games/g/players/f': { uid: 'f', forladt: true },
      'users/f': { ...GODKENDT, displayName: 'F' },
      'games/g/players/s': { uid: 's', slettet: true },
      'users/s': { ...GODKENDT, displayName: 'S' },
    });
    expect((await fejlkode(saetSpilNavnCore(db, FieldValue, { uid: null, gameId: 'g', kaldenavn: 'X1' }))).message).toBe('unauthenticated');
    expect((await fejlkode(saetSpilNavnCore(db, FieldValue, { uid: 'a', gameId: '', kaldenavn: 'X1' }))).message).toBe('bad-input');
    expect((await fejlkode(saet(db, 'p', 'Pelle'))).message).toBe('not-approved');
    expect((await fejlkode(saet(db, 'nyt', 'Pelle'))).message).toBe('not-approved');
    expect((await fejlkode(saet(db, 'u', 'Pelle'))).message).toBe('not-player');
    expect((await fejlkode(saet(db, 'f', 'Pelle'))).message).toBe('not-player');
    expect((await fejlkode(saet(db, 's', 'Pelle'))).message).toBe('not-player');
    expect((await fejlkode(saetSpilNavnCore(db, FieldValue, { uid: 'a', gameId: 'intet', kaldenavn: 'X1' }))).message).toBe('no-game');
  });

  it('et spil-id med «/» afvises som bad-input — ikke som en sti dybere nede (Security)', async () => {
    // 'g/players/b' ville ellers pege games/g/players/b ud som «spillet»: et
    // dokument, der FINDES. Kun vagten holder det ude.
    const db = standard({ 'games/g/players/b/players/a': { uid: 'a' } });
    for (const gameId of ['g/navne/x', 'g/players/b']) {
      expect((await fejlkode(saetSpilNavnCore(db, FieldValue, { uid: 'a', gameId, kaldenavn: 'X1', nowMs: NU }))).message, gameId).toBe('bad-input');
    }
  });
});

describe('saetSpilNavnCore — pause mellem skift (Security: prisen pr. kald)', () => {
  it('et nyt skift inden for pausen afvises; lige efter pausen går det igennem', async () => {
    const db = standard({ 'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU } });
    const e = await fejlkode(saet(db, 'a', 'Ydmyg', { nowMs: NU + NAVN_PAUSE_MS - 1 }));
    expect(e.message).toBe('for-hurtigt');
    expect(db._data('games/g/players/a').kaldenavn).toBe('Tipkongen');
    expect((await saet(db, 'a', 'Ydmyg', { nowMs: NU + NAVN_PAUSE_MS })).kaldenavn).toBe('Ydmyg');
    expect(NAVN_PAUSE_MS).toBe(10_000);
  });

  it('«Gem» med SAMME navn (fx for at skifte hold) bremses ikke', async () => {
    const db = standard({ 'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU } });
    expect(await saet(db, 'a', 'Tipkongen', { nowMs: NU + 1 })).toMatchObject({ ok: true, uaendret: true });
  });

  it('et tidspunkt i FREMTIDEN (klient-skrevet før reglen) låser ikke for altid', async () => {
    const db = standard({ 'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: 9e15 } });
    expect((await saet(db, 'a', 'Ydmyg')).kaldenavn).toBe('Ydmyg');
  });

  it('admins nulstilling bremses ikke — nødbremsen virker straks', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Grimt', kaldenavnSatAt: NU } });
    expect((await saet(db, 'adm', '', { maalUid: 'b', nowMs: NU + 1 })).ok).toBe(true);
  });

  it('fejlkoden har en dansk besked', () => {
    expect(spilNavnFejl(new Error('for-hurtigt'))).toEqual(['resource-exhausted', 'Vent et øjeblik, før du skifter navn igen.']);
  });
});

describe('saetSpilNavnCore — sletning mellem for-læsningen og transaktionen', () => {
  it('en spiller, der slettes undervejs, får ikke et navn skrevet', async () => {
    const db = standard();
    const getAll = db.getAll;
    // getAll kaldes i for-tjekket (de andres users-dokumenter) — EFTER
    // for-læsningen af spilleren, FØR transaktionen. Slet her.
    db.getAll = async (...refs) => {
      db._store.set('games/g/players/a', { data: { uid: 'a', slettet: true }, version: 999 });
      return getAll(...refs);
    };
    expect((await fejlkode(saet(db, 'a', 'Tipkongen'))).message).toBe('not-player');
    expect(db._data('games/g/players/a').kaldenavn).toBeUndefined();
    expect(db._data('games/g/navne/tlpkongen')).toBeUndefined();
  });
});

describe('saetSpilNavnCore — admins «Nulstil spil-navn»', () => {
  it('admin nulstiller en andens navn: spilleren vender tilbage til sit fælles navn', async () => {
    const db = standard({
      'games/g/players/b': { uid: 'b', kaldenavn: 'Grimt', kaldenavnSatAt: 1 },
      'games/g/navne/grlmt': { uid: 'b', satAt: 1 },
    });
    const res = await saet(db, 'adm', '', { maalUid: 'b' });
    expect(res).toEqual({ ok: true, kaldenavn: null });
    expect(db._data('games/g/players/b').kaldenavn).toBeUndefined();
    expect(db._data('games/g/navne/grlmt')).toBeUndefined();
  });

  it('nulstillingen meldes IKKE — Runde-Botten må ikke gentage det fjernede navn (QC, blokerende)', async () => {
    // Botten har kørt EFTER navnevalget (satAt <= sidsteRecapAt): uden
    // rettelsen blev forrigeKaldenavn = 'Grimtnavn', og næste opsamling sagde
    // «Grimtnavn hedder nu Anders J.» på hver af spillerens ligavægge.
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 50_000 },
      'games/g/players/a': { uid: 'a', kaldenavn: 'Grimtnavn', kaldenavnSatAt: NU - 100_000, forrigeKaldenavn: 'Tipkongen' },
      'games/g/navne/grlmtnavn': { uid: 'a', satAt: NU - 100_000 },
    });
    await saet(db, 'adm', '', { maalUid: 'a' });
    const p = db._data('games/g/players/a');
    expect(p).not.toHaveProperty('kaldenavn');
    expect(p).not.toHaveProperty('forrigeKaldenavn');
    expect(p).not.toHaveProperty('kaldenavnSatAt');
    // Det, botten ville få: intet navneskift — og intet sted det gamle navn.
    const vis = new Map([['a', spilVisning(p, { displayName: 'Anders J.' })]]);
    const fakta = navneskiftFakta([{ uid: 'a', ...p }], vis, NU - 50_000, NU + 1);
    expect(fakta).toEqual([]);
    expect(JSON.stringify(fakta)).not.toContain('Grimtnavn');
  });

  it('et senere skift fra spilleren selv regnes fra det fælles navn — ikke fra det fjernede', async () => {
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 50_000 },
      'games/g/players/a': { uid: 'a', kaldenavn: 'Grimtnavn', kaldenavnSatAt: NU - 100_000 },
    });
    await saet(db, 'adm', '', { maalUid: 'a' });
    await saet(db, 'a', 'Ydmyg', { nowMs: NU + 1 });
    expect(db._data('games/g/players/a')).toMatchObject({ kaldenavn: 'Ydmyg', forrigeKaldenavn: null });
  });

  it('spilleren har selv ryddet navnet efter bottens opslag: admins nulstilling rydder ALLIGEVEL forrige navn (QC)', async () => {
    // Uden !admin i den tidlige retur svarede kernen uaendret:true, og
    // forrigeKaldenavn 'Grimtnavn' stod tilbage til næste opsamling.
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 50_000 },
      'games/g/players/a': { uid: 'a', kaldenavnSatAt: NU - 10_000, forrigeKaldenavn: 'Grimtnavn' },
    });
    const res = await saet(db, 'adm', '', { maalUid: 'a' });
    expect(res).toEqual({ ok: true, kaldenavn: null });
    const p = db._data('games/g/players/a');
    expect(p).not.toHaveProperty('forrigeKaldenavn');
    expect(p).not.toHaveProperty('kaldenavnSatAt');
    const vis = new Map([['a', spilVisning(p, { displayName: 'Anders J.' })]]);
    expect(JSON.stringify(navneskiftFakta([{ uid: 'a', ...p }], vis, NU - 50_000, NU + 1))).not.toContain('Grimtnavn');
  });

  it('nulstilSpilNavnCore kræver en spiller — et tomt maalUid nulstiller IKKE adminens eget navn', async () => {
    const db = standard({ 'games/g/players/adm': { uid: 'adm', kaldenavn: 'Chefen' } });
    for (const maalUid of [undefined, '', '   ', { x: 1 }]) {
      const e = await fejlkode(nulstilSpilNavnCore(db, FieldValue, { uid: 'adm', gameId: 'g', maalUid, nowMs: NU }));
      expect(e.message).toBe('no-maal');
    }
    expect(db._data('games/g/players/adm').kaldenavn).toBe('Chefen');
    expect(spilNavnFejl(new Error('no-maal'))).toEqual(['invalid-argument', 'Mangler spilleren.']);
  });

  it('nulstilSpilNavnCore sender maalUid (trimmet) og et TOMT navn til kernen', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Grimt' } });
    expect(await nulstilSpilNavnCore(db, FieldValue, { uid: 'adm', gameId: 'g', maalUid: ' b ', nowMs: NU }))
      .toEqual({ ok: true, kaldenavn: null });
    expect(db._data('games/g/players/b').kaldenavn).toBeUndefined();
    // En menig spiller afvises stadig af kernens ene vagt.
    expect((await fejlkode(nulstilSpilNavnCore(db, FieldValue, { uid: 'a', gameId: 'g', maalUid: 'c', nowMs: NU }))).message).toBe('not-admin');
  });

  it('virker også på en, der har forladt spillet', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Grimt', forladt: true } });
    expect((await saet(db, 'adm', '', { maalUid: 'b' })).ok).toBe(true);
  });

  it('en menig spiller kan IKKE nulstille en andens navn', async () => {
    const db = standard({ 'games/g/players/b': { uid: 'b', kaldenavn: 'Tipkongen' } });
    expect((await fejlkode(saet(db, 'a', '', { maalUid: 'b' }))).message).toBe('not-admin');
    expect(db._data('games/g/players/b').kaldenavn).toBe('Tipkongen');
  });

  it('admin kan IKKE sætte et navn på en anden — kun nulstille', async () => {
    const db = standard();
    expect((await fejlkode(saet(db, 'adm', 'Øgenavn', { maalUid: 'b' }))).message).toBe('not-admin');
    expect(db._data('games/g/players/b').kaldenavn).toBeUndefined();
  });

  it('owner er også admin; en spiller uden dokument giver no-target', async () => {
    const db = standard({ 'users/ejer': { ...GODKENDT, role: 'owner' } });
    expect((await saet(db, 'ejer', '', { maalUid: 'b' })).ok).toBe(true);
    expect((await fejlkode(saet(db, 'ejer', '', { maalUid: 'ingen' }))).message).toBe('no-target');
  });
});

describe('saetSpilNavnCore — navneskift til Runde-Botten', () => {
  it('første skift: forrige er null (det fælles navn)', async () => {
    const db = standard();
    await saet(db, 'a', 'Tipkongen');
    expect(db._data('games/g/players/a').forrigeKaldenavn).toBeNull();
  });

  it('skift EFTER botten har meldt det forrige: forrige er det meldte navn', async () => {
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 50_000 },
      'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU - 100_000, forrigeKaldenavn: null },
    });
    await saet(db, 'a', 'Ydmyg');
    expect(db._data('games/g/players/a')).toMatchObject({ kaldenavn: 'Ydmyg', forrigeKaldenavn: 'Tipkongen', kaldenavnSatAt: NU });
  });

  it('to skift mellem to opslag: forrige forbliver det navn, ligaen sidst KENDTE', async () => {
    // Ligaen så aldrig «Tipkongen» — botten skal melde «Anders → Ydmyg».
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 100_000 },
      'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU - 50_000, forrigeKaldenavn: null },
    });
    await saet(db, 'a', 'Ydmyg');
    expect(db._data('games/g/players/a')).toMatchObject({ kaldenavn: 'Ydmyg', forrigeKaldenavn: null });
  });

  it('uden nogen opsamling endnu bevares forrige også', async () => {
    const db = standard({
      'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU - 50_000, forrigeKaldenavn: 'Ur-navn' },
    });
    await saet(db, 'a', 'Ydmyg');
    expect(db._data('games/g/players/a').forrigeKaldenavn).toBe('Ur-navn');
  });

  it('rydning noterer det meldte navn som forrige', async () => {
    const db = standard({
      'games/g': { name: 'Superligaen', sidsteRecapAt: NU - 50_000 },
      'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen', kaldenavnSatAt: NU - 100_000 },
    });
    await saet(db, 'a', '');
    expect(db._data('games/g/players/a')).toMatchObject({ forrigeKaldenavn: 'Tipkongen', kaldenavnSatAt: NU });
  });
});

describe('SPILNAVN_ERR — hver kastet kode har en dansk besked', () => {
  it('alle fejl, filen kaster, findes i tabellen (og omvendt)', () => {
    const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'spilProfil.js'), 'utf8');
    const kastet = new Set([...kilde.matchAll(/fejl\('([\w-]+)'/g)].map((m) => m[1]));
    for (const m of kilde.matchAll(/fejl\(admin \? '([\w-]+)' : '([\w-]+)'\)/g)) { kastet.add(m[1]); kastet.add(m[2]); }
    expect([...kastet].sort()).toEqual(Object.keys(SPILNAVN_ERR).sort());
  });

  it('«{spil}» udfyldes, og formatfejlen bærer kaldenavnFejls tekst', () => {
    const optaget = spilNavnFejl(Object.assign(new Error('navn-optaget'), { spil: 'Premier League' }));
    expect(optaget).toEqual(['already-exists', 'En anden spiller i Premier League bruger eller har brugt navnet — vælg et andet.']);
    expect(spilNavnFejl(Object.assign(new Error('bad-name'), { besked: 'Navnet er reserveret.' })))
      .toEqual(['invalid-argument', 'Navnet er reserveret.']);
    expect(spilNavnFejl(new Error('noget-andet'))).toEqual(['internal', 'Kunne ikke gemme navnet.']);
  });
});

describe('tilHttpsFejl — kastet fejl bliver til callablens HttpsError', () => {
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  it('kode og dansk besked følger SPILNAVN_ERR — også «{spil}» og formatfejlens tekst', () => {
    const e = tilHttpsFejl(Object.assign(new Error('navn-optaget'), { spil: 'Superligaen' }), HttpsError, 'test');
    expect(e).toBeInstanceOf(HttpsError);
    expect(e.code).toBe('already-exists');
    expect(e.message).toBe('En anden spiller i Superligaen bruger eller har brugt navnet — vælg et andet.');
    const f = tilHttpsFejl(Object.assign(new Error('bad-name'), { besked: 'Navnet er reserveret.' }), HttpsError, 'test');
    expect([f.code, f.message]).toEqual(['invalid-argument', 'Navnet er reserveret.']);
  });

  it('en ukendt fejl bliver internal og logges', () => {
    const fejlLog = [];
    const orig = console.error;
    console.error = (...a) => fejlLog.push(a);
    try {
      const e = tilHttpsFejl(new Error('kaboom'), HttpsError, 'saetSpilNavn');
      expect([e.code, e.message]).toEqual(['internal', 'Kunne ikke gemme navnet.']);
    } finally { console.error = orig; }
    expect(fejlLog).toHaveLength(1);
    expect(fejlLog[0][0]).toBe('saetSpilNavn fejlede:');
  });
});

describe('index.js — de tynde callables bruger kernen', () => {
  const kilde = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'index.js'), 'utf8');
  it('saetSpilNavn kalder saetSpilNavnCore; adminNulstilSpilNavn kalder nulstilSpilNavnCore', () => {
    const saetBlok = kilde.split('exports.saetSpilNavn =')[1].split('exports.')[0];
    expect(saetBlok).toMatch(/saetSpilNavnCore\(getFirestore\(\), FieldValue, \{ uid, gameId, kaldenavn \}\)/);
    expect(saetBlok).toMatch(/throw tilHttpsFejl\(err, HttpsError, 'saetSpilNavn'\);/);
    const nulBlok = kilde.split('exports.adminNulstilSpilNavn =')[1].split('exports.')[0];
    expect(nulBlok).toMatch(/nulstilSpilNavnCore\(getFirestore\(\), FieldValue, \{ uid, gameId, maalUid \}\)/);
    expect(nulBlok).toMatch(/throw tilHttpsFejl\(err, HttpsError, 'adminNulstilSpilNavn'\);/);
    // Kaldet med maalUid går KUN gennem nulstil-kernen (med dens vagt).
    expect(nulBlok).not.toMatch(/saetSpilNavnCore\(/);
  });
});

describe('visningsKort / hentSpilVisning', () => {
  it('kaldenavn først, dubletter skelnes med det fælles navn', () => {
    const kort = visningsKort(
      ['a', 'b', 'c'],
      new Map([['a', { kaldenavn: 'Bo' }]]),
      new Map([['a', { displayName: 'Anders J.' }], ['b', { displayName: 'Bo' }], ['c', { displayName: 42 }]]),
    );
    expect(kort.get('a').navn).toBe('Bo (Anders J.)');
    expect(kort.get('b').navn).toBe('Bo');
    expect(kort.get('c').navn).toBe('Spiller');
  });

  it('spillerKort tåler dokumenter uden data', () => {
    expect([...spillerKort([{ id: 'x' }, { id: 'y', data: () => ({ kaldenavn: 'K' }) }])])
      .toEqual([['x', {}], ['y', { kaldenavn: 'K' }]]);
  });

  it('hentSpilVisning læser players OG users for præcis de spurgte, i ét getAll', async () => {
    const db = standard({ 'games/g/players/a': { uid: 'a', kaldenavn: 'Tipkongen' } });
    let kald = 0;
    const getAll = db.getAll;
    db.getAll = async (...refs) => { kald += 1; return getAll(...refs); };
    const kort = await hentSpilVisning(db, 'g', ['a', 'b', 'a']);
    expect(kald).toBe(1);
    expect([...kort.keys()]).toEqual(['a', 'b']);
    expect(kort.get('a')).toMatchObject({ navn: 'Tipkongen', faellesNavn: 'Anders J.', harKaldenavn: true });
    expect(kort.get('b').navn).toBe('Bo');
    expect((await hentSpilVisning(db, 'g', [])).size).toBe(0);
  });
});
