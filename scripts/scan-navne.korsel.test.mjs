// Beviset for SELVE scriptet (scan-navne.mjs) — ikke kun for den rene scanNavne.
//
// Samme greb som scan-liga-felter.korsel.test.mjs: scriptet køres i en rigtig node-proces, hvor en resolve-hook
// erstatter `firebase-admin/app` og `firebase-admin/firestore` med en stub. Stubben er en ALLOWLIST: db har kun
// collection(n).get() og collectionGroup(n).get(). Ethvert andet kald (set, update, delete, batch, doc(...),
// runTransaction) er en TypeError → scriptet dør med exit 1 og stderr → testen bliver rød. Netværk er lukket.
//
// Det binder det, den rene test ikke kan: hvilke samlinger der læses, at KUN games/{g}/players/{uid} og
// games/{g}/leagues/{l} tælles, at uid'et tages fra stien (også når dokumentet har et andet uid-felt), exit-koden
// (2 = forelæg ejeren → workflowet bliver rødt), at ingen e-mail og som standard intet navn når loggen, at
// --med-navne afvises i GitHub Actions, og at hele modulgrafen, inkl. src/lib/spilNavn.js, kan indlæses af RÅ node.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const her = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(her, 'scan-navne.mjs');
vi.setConfig({ testTimeout: 30000 });

const REGISTER = String.raw`import { register } from 'node:module';
globalThis.fetch = () => { throw new Error('fetch er forbudt i et læs-only script'); };
register('./hooks.mjs', import.meta.url);
`;
const HOOKS = String.raw`const STUBS = { 'firebase-admin/app': './app.mjs', 'firebase-admin/firestore': './firestore.mjs' };
const FORBUDT = /^(node:)?(https?|http2|net|tls|dgram|child_process|cluster|worker_threads)$/;
export async function resolve(specifier, context, nextResolve) {
  if (STUBS[specifier]) return { url: new URL(STUBS[specifier], import.meta.url).href, shortCircuit: true };
  if (/^(firebase|@google-cloud)/.test(specifier) || FORBUDT.test(specifier)) {
    throw new Error('et læs-only script har ikke brug for: ' + specifier);
  }
  return nextResolve(specifier, context);
}
`;
const APP = String.raw`export const cert = (sa) => ({ projectId: sa.project_id });
export const initializeApp = (opts) => {
  if (!opts || !opts.credential) throw new Error('initializeApp uden credential');
  return {};
};
`;
const FIRESTORE = String.raw`import { appendFileSync } from 'node:fs';
const fx = JSON.parse(process.env.SCAN_FIXTURE || '{}', (_n, v) => (v && typeof v === 'object' && '$ts' in v ? { toMillis: () => v.$ts } : v));
const log = (linje) => appendFileSync(process.env.SCAN_LOG, linje + '\n');
const snap = (docs = []) => ({ size: docs.length, docs: docs.map((d) => ({ ref: { path: d.path }, data: () => d.data })) });
export function getFirestore() {
  return {
    collection: (navn) => ({ get: async () => { log('collection:' + navn); return snap(fx.collection?.[navn]); } }),
    collectionGroup: (navn) => ({ get: async () => { log('collectionGroup:' + navn); return snap(fx.collectionGroup?.[navn]); } }),
  };
}
`;

let dir;
let taeller = 0;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'scan-navne-'));
  writeFileSync(join(dir, 'register.mjs'), REGISTER);
  writeFileSync(join(dir, 'hooks.mjs'), HOOKS);
  writeFileSync(join(dir, 'app.mjs'), APP);
  writeFileSync(join(dir, 'firestore.mjs'), FIRESTORE);
  writeFileSync(join(dir, 'sa.json'), JSON.stringify({ project_id: 'demo-scan' }));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function koer({ fixture = {}, sa = true, args = [], actions = false } = {}) {
  taeller += 1;
  const logFil = join(dir, `laest-${taeller}.log`);
  const env = { ...process.env, SCAN_FIXTURE: JSON.stringify(fixture), SCAN_LOG: logFil };
  if (sa) env.SA = join(dir, 'sa.json');
  else delete env.SA;
  delete env.NODE_V8_COVERAGE;
  // Testen kører selv i GitHub Actions (CI). Uden dette ville --med-navne-testene arve GITHUB_ACTIONS=true.
  if (actions) env.GITHUB_ACTIONS = 'true';
  else delete env.GITHUB_ACTIONS;
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(dir, 'register.mjs')).href, SCRIPT, ...args], {
    env, encoding: 'utf8', timeout: 30000,
  });
  return {
    kode: r.status,
    stdout: r.stdout || '',
    linjer: (r.stdout || '').split('\n'),
    stderr: r.stderr || '',
    laest: existsSync(logFil) ? readFileSync(logFil, 'utf8').split('\n').filter(Boolean) : [],
  };
}

const dok = (path, data) => ({ path, data });
function fixture({ users = [], games = [{ id: 'g1', name: 'PL' }], players = [], leagues = [] } = {}) {
  return {
    collection: {
      users: users.map(([uid, data]) => dok(`users/${uid}`, data)),
      games: games.map((g) => dok(`games/${g.id}`, { name: g.name })),
    },
    collectionGroup: {
      players: players.map(([path, data]) => dok(path, data)),
      leagues: leagues.map(([path, data]) => dok(path, data)),
    },
  };
}
const SUND = {
  users: [
    ['u1', { displayName: 'Anna', status: 'approved', email: 'anna@eksempel.dk' }],
    ['u2', { displayName: 'Bo', status: 'approved', email: 'bo@eksempel.dk' }],
  ],
  players: [
    ['games/g1/players/u1', { kaldenavn: 'Tipkongen' }],
    ['games/g1/players/u2', {}],
  ],
};

describe('scan-navne.mjs — selve scriptet, kørt i en rigtig node-proces mod en stubbet firebase-admin', () => {
  it('et sundt datasæt: exit 0, kun de fire læsninger, og ingen e-mail i loggen', () => {
    const k = koer({ fixture: fixture(SUND) });
    expect(k.stderr).toBe('');
    expect(k.kode).toBe(0);
    expect([...k.laest].sort()).toEqual(['collection:games', 'collection:users', 'collectionGroup:leagues', 'collectionGroup:players']);
    expect(k.linjer).toContain('Navne-scan, projekt demo-scan (læs-kun)');
    expect(k.linjer).toContain('    g1 ("PL"): 2 players, 2 ikke-slettede, 1 med kaldenavn');
    expect(k.stdout).not.toMatch(/@/);
    expect(k.linjer).toContain('Exit 0: intet, der skal forelægges');
  });

  const FORUDTAGELSE = () => fixture({
    users: [...SUND.users, ['soeren', { displayName: 'Tipkongen', status: 'pending', email: 'soeren@eksempel.dk', createdAt: { $ts: Date.UTC(2026, 11, 1) } }]],
    players: [['games/g1/players/u1', { kaldenavn: 'Tipkongen', leagueIds: ['L1'] }], ['games/g1/players/u2', {}]],
    leagues: [['games/g1/leagues/L1', { name: 'Ligaen Pip' }], ['arkiv/g1/leagues/L1', { name: 'Forkert sti' }]],
  });

  it('en forudtagelse (f): exit 2, og fundet står med spil, begge uid\'er og ligaen — uden navne og uden e-mail', () => {
    const k = koer({ fixture: FORUDTAGELSE() });
    expect(k.stderr).toBe('');
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: 1');
    expect(k.linjer).toContain('    g1 ("PL"): kaldenavn hos u1 (approved, bruger siden ukendt, kaldenavnSatAt ukendt)');
    expect(k.linjer).toContain('      u1: ligaer: L1');
    expect(k.linjer).toContain('      = fælles navn hos soeren (pending, bruger siden 2026-12-01T00:00:00.000Z)');
    for (const navn of ['Tipkongen', 'Anna', 'Ligaen Pip', 'Forkert sti']) expect(k.stdout, navn).not.toContain(navn);
    expect(k.stdout).not.toMatch(/@/);
  });

  it('--med-navne lokalt: samme fund med navne og liga-navn (fra games/{g}/leagues/{l}, ikke fra en anden sti) — uden e-mail', () => {
    const k = koer({ fixture: FORUDTAGELSE(), args: ['--med-navne'] });
    expect(k.stderr).toBe('');
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('    g1 ("PL"): kaldenavn "Tipkongen" hos u1 "Anna" (approved, bruger siden ukendt, kaldenavnSatAt ukendt)');
    expect(k.linjer).toContain('      u1: ligaer: L1 "Ligaen Pip"');
    expect(k.linjer).toContain('      = fælles navn hos soeren "Tipkongen" (pending, bruger siden 2026-12-01T00:00:00.000Z)');
    expect(k.stdout).not.toContain('Forkert sti');
    expect(k.stdout).not.toMatch(/@/);
  });

  it('--med-navne i GitHub Actions: exit 1, besked på stderr, og intet læses eller printes', () => {
    const k = koer({ fixture: FORUDTAGELSE(), args: ['--med-navne'], actions: true });
    expect(k.kode).toBe(1);
    expect(k.stderr).toMatch(/--med-navne er afvist i GitHub Actions/);
    expect(k.laest).toEqual([]);
    expect(k.stdout).toBe('');
    // Uden flaget kører den i Actions som normalt.
    expect(koer({ fixture: FORUDTAGELSE(), actions: true }).kode).toBe(2);
  });

  it('et ukendt argument: exit 1, og intet læses', () => {
    const k = koer({ fixture: FORUDTAGELSE(), args: ['--med-navn'] });
    expect(k.kode).toBe(1);
    expect(k.stderr).toMatch(/Ukendt argument: --med-navn/);
    expect(k.laest).toEqual([]);
  });

  it('et fjendtligt createdAt (1e300) kan ikke slå scannen ihjel, før rapporten er printet', () => {
    const k = koer({ fixture: fixture({
      users: [...SUND.users, ['mallory', { displayName: 'Tipkongen', status: 'pending', createdAt: 1e300 }], ['eve', { displayName: 'Tipkongen', status: 'pending', createdAt: { seconds: 1e300 } }]],
      players: SUND.players,
    }) });
    expect(k.stderr).toBe('');
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('      = fælles navn hos mallory (pending, bruger siden ukendt)');
    expect(k.linjer).toContain('      = fælles navn hos eve (pending, bruger siden ukendt)');
  });

  it('uid\'et tages fra stien, også når users- og players-dokumentet har et andet uid-felt', () => {
    const k = koer({ fixture: fixture({
      users: [...SUND.users, ['soeren', { uid: 'falskU', displayName: 'Tipkongen', status: 'approved' }]],
      players: [['games/g1/players/u1', { uid: 'falskP', kaldenavn: 'Tipkongen' }], ['games/g1/players/u2', {}]],
    }) });
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('    g1 ("PL"): kaldenavn hos u1 (approved, bruger siden ukendt, kaldenavnSatAt ukendt)');
    expect(k.linjer).toContain('      = fælles navn hos soeren (approved, bruger siden ukendt)');
    expect(k.stdout).not.toMatch(/falsk/);
  });

  it('players i et spil uden games-dokument tælles stadig med — ellers tabes (e)/(f) tavst', () => {
    const k = koer({ fixture: fixture({
      users: [...SUND.users, ['soeren', { displayName: 'Tipkongen', status: 'approved' }]],
      games: [],
      players: SUND.players,
    }) });
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('    g1: 2 players, 2 ikke-slettede, 1 med kaldenavn');
    expect(k.linjer).toContain('    g1: kaldenavn hos u1 (approved, bruger siden ukendt, kaldenavnSatAt ukendt)');
  });

  it('players uden for games/{g}/players/{uid} tælles ikke', () => {
    const k = koer({ fixture: fixture({
      users: [...SUND.users, ['soeren', { displayName: 'Tipkongen', status: 'approved' }]],
      players: [
        ...SUND.players,
        // Ville gøre soeren til spiller i g1 (og fjerne f-fundet), hvis filteret manglede.
        ['arkiv/g1/players/soeren', {}],
        ['games/g1/players/soeren/historik/x', {}],
      ],
    }) });
    expect(k.kode).toBe(2);
    expect(k.linjer).toContain('    g1 ("PL"): 2 players, 2 ikke-slettede, 1 med kaldenavn');
    expect(k.linjer).toContain('(f) kaldenavn = fælles navn hos en, der IKKE er med i spillet: 1');
  });

  it('en dublet blandt aktive (d) giver exit 2; et afvist par alene giver exit 0', () => {
    const dublet = koer({ fixture: fixture({ users: [...SUND.users, ['u3', { displayName: 'ANNA', status: 'pending' }]], players: SUND.players }) });
    expect(dublet.kode).toBe(2);
    const afvist = koer({ fixture: fixture({ users: [...SUND.users, ['u3', { displayName: 'ANNA', status: 'rejected' }]], players: SUND.players }) });
    expect(afvist.stderr).toBe('');
    expect(afvist.kode).toBe(0);
  });

  it('advarer, når der er læst 0 users — og ellers ikke', () => {
    const t = koer({ fixture: fixture({ users: [], games: [], players: [] }) });
    expect(t.kode).toBe(0);
    expect(t.linjer.filter((l) => l.startsWith('::warning::'))).toHaveLength(1);
    expect(koer({ fixture: fixture(SUND) }).linjer.some((l) => l.startsWith('::warning::'))).toBe(false);
  });

  it('uden SA: exit 1, besked på stderr, og intet læses', () => {
    const k = koer({ sa: false });
    expect(k.kode).toBe(1);
    expect(k.stderr).toMatch(/Mangler SA/);
    expect(k.laest).toEqual([]);
  });
});

describe('scan-navne.mjs er LÆS-ONLY', () => {
  it('importerer kun fs (readFileSync), firebase-admin/app, firebase-admin/firestore (getFirestore) og den rene scan — ingen dynamisk import', () => {
    const kilde = readFileSync(SCRIPT, 'utf8');
    const importer = Object.fromEntries(
      [...kilde.matchAll(/^import\s+\{([^}]*)\}\s+from\s+'([^']+)';/gm)].map((m) => [m[2], m[1].split(',').map((s) => s.trim())]),
    );
    expect(Object.keys(importer)).toEqual(['fs', 'firebase-admin/app', 'firebase-admin/firestore', './lib/scanNavne.mjs']);
    expect(importer.fs).toEqual(['readFileSync']);
    expect(importer['firebase-admin/firestore']).toEqual(['getFirestore']);
    expect(kilde.match(/^import\b/gm)).toHaveLength(4);
    expect(kilde).not.toMatch(/\bimport\(|\brequire\(/);
  });

  it('workflowet kører kun spil-89af9 med dens egen secret, contents: read, firebase-admin fra lockfilen (npm ci), uden navne, og exit 2 bliver rød', () => {
    const wf = readFileSync(resolve(her, '../.github/workflows/scan-navne.yml'), 'utf8');
    expect(wf).toMatch(/^on:\n {2}workflow_dispatch:\n\n/m);
    expect(wf).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(wf.match(/- projekt: /g)).toHaveLength(1);
    expect(wf).toContain('- projekt: spil-89af9');
    expect(wf).not.toContain('tour-85928');
    expect(wf).toContain('run: npm ci');
    expect(wf).not.toMatch(/npm (i|install)\b/);
    // Hele run-linjen: intet «|| true», intet --med-navne (navne i en offentlig log).
    expect(wf.match(/^ +run: node scripts\/scan-navne\.mjs$/gm)).toHaveLength(1);
    const kode = wf.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'); // kommentarerne må gerne nævne flaget
    expect(kode).not.toMatch(/\|\| *true|--med-navne/);
    // Exit 2 skal gøre kørslen rød.
    expect(kode).not.toMatch(/continue-on-error/);
    // Præcis platformens secret — ikke Tour-projektets FIREBASE_SERVICE_ACCOUNT.
    expect(wf.match(/^ +secret: FIREBASE_SERVICE_ACCOUNT_SPIL$/gm)).toHaveLength(1);
    expect(wf.match(/^ +secret: /gm)).toHaveLength(1);
  });
});
