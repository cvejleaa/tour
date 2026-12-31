// Ét opslag pr. spil: hvilke filer et spil seedes fra — og workflowet, der
// ikke længere må vælge dem selv.
//
// HVAD DER GIK GALT FØR. deploy-platform.yml valgte holdlisten med en
// shell-ternær (`pl2627-efteraar` → PL-listen, ALT ANDET → Superligaens), og
// kickoff-trinnet var låst til superliga2627. Et tredje spil kunne ikke seedes
// uden at redigere workflowet, og valgtes det i holdliste-trinnet, fik det
// tavst Superligaens holdliste. Testene her binder begge ender: opslaget skal
// pege på filer, der findes og passer sammen, og workflowets seed-trin må
// hverken nævne filstier eller (bortset fra seedSuperliga) spil-id'er.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { SEED_FILER, udfyldFraOpslag, opslagSlaaetFra, seedIntervalFejl } from './seed-filer.mjs';
import { OVERSKRIV_VEJ } from '../src/lib/seedFootball.js';
import { parseRunder, iInterval, ukendteHold, tjekDubletter } from '../src/lib/seedFootball.js';
import { GAMES } from './games.mjs';

// process.cwd() er projektroden i vitest (samme greb som games.test.mjs).
const ROD = process.cwd();
const fuld = (p) => resolve(ROD, p);

async function holdliste(sti) {
  const mod = await import(pathToFileURL(fuld(sti)).href);
  return Object.values(mod).find((v) => Array.isArray(v) && v.length && typeof v[0]?.name === 'string');
}
function kampprogram(sti) {
  const data = JSON.parse(readFileSync(fuld(sti), 'utf8'));
  const list = Array.isArray(data) ? data : data.fixtures;
  return list.filter((f) => f && f.home && f.away && f.round != null);
}

describe('SEED_FILER — opslaget', () => {
  // PINNET: præcis de filer, workflowet brugte før. Ændres en af dem, ændres
  // hvad seedSuperliga/seedTeams/seedKickoffs gør for SL og PL — og det skal
  // være et valg, ikke en bivirkning.
  it('Superligaen og PL seedes fra præcis de filer, workflowet brugte før', () => {
    expect(SEED_FILER.superliga2627).toEqual({
      teams: 'src/data/superligaTeams2026.js',
      fixtures: 'scripts/superliga-fixtures.json',
    });
    // Ingen runder på SL: det gamle seedSuperliga-trin seedede hele filen.
    expect(SEED_FILER.superliga2627).not.toHaveProperty('runder');
    expect(SEED_FILER['pl2627-efteraar']).toEqual({
      teams: 'src/data/premierLeagueTeams2026.js',
      fixtures: 'scripts/premier-league-fixtures-2627.json',
      // Efterårsspillet er runde 1-18 (drift.md, games.mjs). Uden intervallet
      // ville et fuldt seed lægge alle 38 runder ind i det.
      runder: '1-18',
    });
  });

  // PL-FORÅRET: samme kampprogram, runde 19-38, forårets holdliste.
  it('PL-foråret: forårets holdliste, samme program, runde 19-38 — 200 kampe', () => {
    expect(SEED_FILER['pl2627-foraar']).toEqual({
      teams: 'src/data/premierLeagueTeams2027Foraar.js',
      fixtures: 'scripts/premier-league-fixtures-2627.json',
      runder: '19-38',
    });
    const alle = kampprogram(SEED_FILER['pl2627-foraar'].fixtures);
    expect(iInterval(alle, parseRunder(SEED_FILER['pl2627-foraar'].runder))).toHaveLength(200);
    expect(iInterval(alle, parseRunder(SEED_FILER['pl2627-efteraar'].runder))).toHaveLength(180);
  });

  // DOBBELT-AFREGNINGS-VAGTEN (kortlægningens H1), del 1: to spil på SAMME
  // kampprogram må ikke dele en runde — og tilsammen skal de dække hele
  // programmet, så ingen kamp falder mellem to stole.
  it('spil på samme kampprogram har DISJUNKTE intervaller, der tilsammen dækker hele programmet', () => {
    const prFil = new Map();
    for (const [id, post] of Object.entries(SEED_FILER)) {
      if (!prFil.has(post.fixtures)) prFil.set(post.fixtures, []);
      prFil.get(post.fixtures).push([id, post]);
    }
    const delte = [...prFil.entries()].filter(([, poster]) => poster.length > 1);
    // Ikke tom: ellers beviste testen ingenting (PL-programmet ER delt).
    expect(delte.map(([fil]) => fil)).toEqual(['scripts/premier-league-fixtures-2627.json']);
    for (const [fil, poster] of delte) {
      const runder = [...new Set(kampprogram(fil).map((f) => f.round))].sort((a, b) => a - b);
      const ejer = new Map();
      for (const [id, post] of poster) {
        const iv = parseRunder(post.runder);
        expect(iv, `${id}: et delt program kræver et interval`).not.toBeNull();
        for (const r of runder.filter((x) => x >= iv.fra && x <= iv.til)) {
          expect(ejer.get(r), `runde ${r} står i både ${ejer.get(r)} og ${id}`).toBeUndefined();
          ejer.set(r, id);
        }
      }
      expect([...ejer.keys()].sort((a, b) => a - b), `${fil}: hver runde har præcis ét spil`).toEqual(runder);
      expect(runder[0]).toBe(1);
      expect(runder[runder.length - 1]).toBe(38);
    }
  });

  // H2: seed-football.mjs' loadTeams tager den FØRSTE eksporterede liste.
  // Forårsfilen må derfor eksportere PRÆCIS én — en gen-eksport af
  // efterårets liste kunne seede augusts Elo i foråret.
  it('forårets holdliste: præcis én eksport, efterårets hold og farver, Elo fra foraar-elo.mjs', async () => {
    const mod = await import(pathToFileURL(fuld(SEED_FILER['pl2627-foraar'].teams)).href);
    expect(Object.keys(mod)).toEqual(['PREMIER_LEAGUE_TEAMS_2027_FORAAR']);
    const efteraar = await holdliste(SEED_FILER['pl2627-efteraar'].teams);
    const foraar = mod.PREMIER_LEAGUE_TEAMS_2027_FORAAR;
    expect(foraar.map((t) => t.name)).toEqual(efteraar.map((t) => t.name));
    // Alt andet end elo er efterårets, felt for felt.
    const udenElo = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'elo'));
    expect(foraar.map(udenElo)).toEqual(efteraar.map(udenElo));
    // Elo er IKKE augusts (det ville være H2's tavse fejl) …
    expect(foraar.filter((t, i) => t.elo !== efteraar[i].elo).length).toBeGreaterThan(10);
    // … og filen siger selv, hvordan tallene blev regnet: kommando, dato og runde.
    const kilde = readFileSync(fuld(SEED_FILER['pl2627-foraar'].teams), 'utf8');
    // Efteråret er færdigspillet: tallene SKAL være efter runde 18 (alle 180
    // kampe). En tilbagerulning til fx runde 16-tallene bliver rød her (TM).
    expect(kilde).toMatch(/\/\/ GENERERET af: node scripts\/foraar-elo\.mjs --til-runde 18 --skriv/);
    expect(kilde).toMatch(/\/\/ Kørt 20\d\d-\d\d-\d\d \d\d:\d\d UTC: Elo efter runde 18 \(180 kampe\)/);
  });

  // Håndbold-VM seedes KUN med den indledende runde herfra: intervallet er
  // kalenderens første fase. Senere faser oprettes på serveren, når holdene
  // kendes (planens D9) — et gen-seed herfra må ikke blive vejen til dem.
  it('Håndbold-VM: holdlisten, programmet og den indledende runde som interval', () => {
    expect(SEED_FILER.hvm2027).toEqual({
      teams: 'src/data/haandboldVm2027Hold.js',
      fixtures: 'scripts/haandbold-vm2027-program.json',
      runder: '1-7',
    });
    const forste = GAMES.find((g) => g.id === 'hvm2027').faser[0];
    expect(SEED_FILER.hvm2027.runder).toBe(`${forste.fra}-${forste.til}`);
  });

  // Dame-EM 2026 (TM 3/12 2026: '1-6' og '1-8' var grønne): samme binding —
  // intervallet er kalenderens første fase, og det rummer HELE programfilen.
  it('Dame-EM: holdlisten, programmet og den indledende runde som interval — 36 kampe', () => {
    expect(SEED_FILER['hem2026-damer']).toEqual({
      teams: 'src/data/haandboldEm2026DamerHold.js',
      fixtures: 'scripts/haandbold-em2026-damer-program.json',
      runder: '1-7',
    });
    const forste = GAMES.find((g) => g.id === 'hem2026-damer').faser[0];
    expect(SEED_FILER['hem2026-damer'].runder).toBe(`${forste.fra}-${forste.til}`);
    const alle = kampprogram(SEED_FILER['hem2026-damer'].fixtures);
    const i = iInterval(alle, parseRunder(SEED_FILER['hem2026-damer'].runder));
    expect(i).toHaveLength(alle.length);
    expect(i).toHaveLength(36);
    expect(i).toHaveLength(forste.antalKampe);
  });

  // Intervallet må ikke TAVST tabe kampe: hver kamp i programfilen ligger i
  // det, og antallet er fasens. Og ingen kamp uden kickoff (QC: strandede-
  // alarmen melder kickoff:null med det samme, og kickoff ER deadlinen).
  it('Håndbold-VM: hele programfilen er den indledende runde — 48 kampe, alle med kickoff', () => {
    const forste = GAMES.find((g) => g.id === 'hvm2027').faser[0];
    const alle = kampprogram(SEED_FILER.hvm2027.fixtures);
    const i = iInterval(alle, parseRunder(SEED_FILER.hvm2027.runder));
    expect(i).toHaveLength(alle.length);
    expect(i).toHaveLength(forste.antalKampe);
    expect(forste.antalKampe).toBe(48);
    for (const f of i) expect(Number.isFinite(Date.parse(f.kickoff)), f.id).toBe(true);
  });

  // O11/O11b: begge frysnings-lag kunne fjernes med grøn suite. Opslaget er
  // det, et workflow-trin skriver i produktion ud fra — det må ikke kunne
  // ændres af en importør i samme proces.
  it('opslaget er frosset — både ydre objekt og hver post', () => {
    expect(Object.isFrozen(SEED_FILER)).toBe(true);
    for (const [id, post] of Object.entries(SEED_FILER)) expect(Object.isFrozen(post), id).toBe(true);
  });

  it('hver post peger på filer, der findes, med en læselig holdliste og et læseligt program', async () => {
    for (const [id, post] of Object.entries(SEED_FILER)) {
      expect(Object.keys(post).every((k) => ['teams', 'fixtures', 'runder'].includes(k)), id).toBe(true);
      expect(existsSync(fuld(post.teams)), `${id}: ${post.teams}`).toBe(true);
      expect(existsSync(fuld(post.fixtures)), `${id}: ${post.fixtures}`).toBe(true);
      const hold = await holdliste(post.teams);
      expect(hold?.length, `${id}: holdliste`).toBeGreaterThan(0);
      for (const t of hold) expect(Number.isFinite(t.elo), `${id}: ${t.name}.elo`).toBe(true);
      // Programmet i intervallet: ingen dubletter, og hvert holdnavn kendes af
      // holdlisten. Et ukendt navn får ellers neutral Elo uden et ord — og
      // med opslaget er det netop parret holdliste+program, der kan drive.
      const fx = iInterval(kampprogram(post.fixtures), parseRunder(post.runder));
      expect(fx.length, `${id}: kampe`).toBeGreaterThan(0);
      expect(() => tjekDubletter(fx), id).not.toThrow();
      expect(ukendteHold(fx, hold), id).toEqual([]);
    }
  });
});

// DOBBELT-AFREGNINGS-VAGTEN, del 2: kampe uden for spillets interval afvises
// — også når --teams/--fixtures/--runder slog opslaget fra.
describe('seedIntervalFejl', () => {
  const kampe = (...runder) => runder.map((round) => ({ id: `r${round}-x`, round }));
  it('kampe inden for intervallet: null', () => {
    expect(seedIntervalFejl('pl2627-foraar', kampe(19, 20, 38))).toBeNull();
    expect(seedIntervalFejl('pl2627-efteraar', kampe(1, 18))).toBeNull();
  });
  it('én kamp uden for: en sætning med antal, interval og runderne — begge grænser', () => {
    expect(seedIntervalFejl('pl2627-foraar', kampe(18, 19, 18, 39))).toBe(
      '3 kampe ligger uden for pl2627-foraars runder 19-38 (runde 18, 39). '
      + 'De ville også stå i nabospillet og blive afregnet to gange. Giv --runder inden for intervallet '
      + '(eller udelad --teams/--fixtures/--runder, så opslaget bruges).',
    );
    expect(seedIntervalFejl('pl2627-efteraar', kampe(19))).toMatch(/^1 kampe ligger uden for pl2627-efteraars runder 1-18 \(runde 19\)/);
  });
  it('spil uden interval (Superligaen) eller uden post: ingen vagt', () => {
    expect(seedIntervalFejl('superliga2627', kampe(1, 33))).toBeNull();
    expect(seedIntervalFejl('em2028', kampe(1))).toBeNull();
    expect(seedIntervalFejl('toString', kampe(1))).toBeNull();
  });
  it('en kamp uden runde er uden for', () => {
    expect(seedIntervalFejl('pl2627-foraar', [{ id: 'x' }])).toMatch(/^1 kampe ligger uden for/);
  });
  it('et ulæseligt interval i opslaget siges højt', () => {
    expect(seedIntervalFejl('g', kampe(1), { g: { runder: 'forår' } })).toBe('scripts/seed-filer.mjs: g har et ulæseligt interval "forår"');
  });
  it('seed-football.mjs spørger vagten og AFVISER ved --skriv (ét sted, ikke i to grene)', () => {
    const kilde = readFileSync(fuld('scripts/seed-football.mjs'), 'utf8')
      .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    expect(kilde.match(/seedIntervalFejl\(GAME_ID, fixtures\)/g)).toHaveLength(1);
    expect(kilde).toContain('if (SKRIV) throw new Error(`${intervalFejl} Der er IKKE skrevet noget.`);');
    // Vagten står EFTER iInterval (den ser de kampe, der faktisk seedes) og
    // FØR kickoffs-only-grenen, så begge forløb er dækket.
    const iv = kilde.indexOf('fixtures = iInterval(fixtures, interval);');
    const vagt = kilde.indexOf('seedIntervalFejl(GAME_ID, fixtures)');
    expect(iv).toBeGreaterThan(-1);
    expect(vagt).toBeGreaterThan(iv);
    const kickoffs = kilde.indexOf('if (KICKOFFS_ONLY) return kickoffsOnly(');
    expect(kickoffs).toBeGreaterThan(vagt);
  });
});

describe('udfyldFraOpslag', () => {
  it('kun --game → filerne slås op', () => {
    expect(udfyldFraOpslag({ game: 'pl2627-efteraar', flags: new Set() })).toMatchObject({
      game: 'pl2627-efteraar',
      teams: 'src/data/premierLeagueTeams2026.js',
      fixtures: 'scripts/premier-league-fixtures-2627.json',
      runder: '1-18',
      kilde: 'seed-filer',
    });
    const sl = udfyldFraOpslag({ game: 'superliga2627' });
    expect(sl.kilde).toBe('seed-filer');
    expect(sl).not.toHaveProperty('runder');
  });

  it('er BLOT ÉT af --teams/--fixtures/--runder givet, bruges opslaget slet ikke', () => {
    for (const egne of [{ teams: 'a.js' }, { fixtures: 'b.json' }, { runder: '19-38' }]) {
      const ud = udfyldFraOpslag({ game: 'pl2627-efteraar', ...egne });
      expect(ud.kilde, JSON.stringify(egne)).toBe('argumenter');
      // Intet blandes ind: en egen --fixtures må ikke få opslagets --runder.
      for (const k of ['teams', 'fixtures', 'runder']) expect(ud[k], k).toBe(egne[k]);
    }
  });

  it('et spil uden post afvises med listen over kendte — intet tavst valg af et andet spils filer', () => {
    expect(() => udfyldFraOpslag({ game: 'em2028' }))
      .toThrow(/"em2028" har ingen post i scripts\/seed-filer\.mjs\. Kendte: superliga2627, pl2627-efteraar, pl2627-foraar, hvm2027, hem2026-damer\./);
    // Navne, der findes på ethvert objekt, er ikke spil.
    for (const game of ['__proto__', 'toString', 'constructor', 'hasOwnProperty']) {
      expect(() => udfyldFraOpslag({ game }), game).toThrow(/har ingen post/);
    }
  });

  it('uden --game rører den ingenting (scriptets egen "Mangler argumenter" svarer)', () => {
    expect(udfyldFraOpslag({ flags: new Set() })).toEqual({ flags: new Set(), kilde: 'argumenter' });
  });
});

// «Mangler argumenter» stod lige over hjælpetekstens «er --game nok» — uden at
// sige, at det var den egne --fixtures, der slog opslaget fra.
describe('opslagSlaaetFra', () => {
  const som = (a) => opslagSlaaetFra(udfyldFraOpslag(a));
  it('nævner præcis de egne filer, der slog opslaget fra', () => {
    expect(som({ game: 'superliga2627', fixtures: 'b.json' })).toBe(
      'Opslaget i scripts/seed-filer.mjs for superliga2627 blev IKKE brugt, fordi --fixtures er givet '
      + 'på kommandolinjen — så skal den bære alle filerne selv. Udelad dem for at bruge opslaget.',
    );
    expect(som({ game: 'pl2627-efteraar', teams: 'a.js', runder: '19-38' }))
      .toMatch(/for pl2627-efteraar blev IKKE brugt, fordi --teams og --runder er givet/);
  });

  it('er tavs, når opslaget ikke er grunden', () => {
    expect(som({ game: 'superliga2627' })).toBeNull();          // opslaget blev brugt
    expect(som({ flags: new Set() })).toBeNull();                // intet spil
    expect(som({ game: 'egen-test', teams: 'a.js' })).toBeNull(); // spil uden post
    expect(opslagSlaaetFra(undefined)).toBeNull();
    // Kaldt direkte uden egne filer: ingen halv sætning («fordi  er givet»).
    expect(opslagSlaaetFra({ game: 'superliga2627', kilde: 'argumenter' })).toBeNull();
  });
});

// Fejlbeskederne (teamsVagt, fuldtSeed) sender operatøren til drift.md for
// --overskriv-hold. Står vejen ikke dér, er henvisningen en blindgyde.
describe('docs/drift.md bærer den vej, fejlbeskederne peger på', () => {
  const DRIFT = readFileSync(fuld('docs/drift.md'), 'utf8');
  it('afsnittet findes og siger, at --overskriv-hold køres lokalt med produktionsnøglen', () => {
    const navn = /«([^»]+)»/.exec(OVERSKRIV_VEJ)?.[1];
    expect(navn).toBe('Seed et nyt fodbold-spil');
    const afsnit = new RegExp(`^## ${navn}\\n([\\s\\S]*?)^## `, 'm').exec(DRIFT)?.[1] ?? '';
    expect(afsnit).toMatch(/`--overskriv-hold` \*\*lokalt\*\*, med produktionsnøglen i\n`GOOGLE_APPLICATION_CREDENTIALS`/);
    expect(afsnit).toMatch(/intet\nworkflow-input til det/);
  });

  // QC-fund: D6 blev begrundet med, at nye kampe prises af den levende Elo.
  // Seedet priser af start-Elo i teams[].elo — og drift.md skal sige det, for
  // det er nødvejen «seed næste fase i hånden», operatøren står i.
  it('seed-afsnittet siger, at nye kampe prises af start-Elo, og hvordan de får levende odds', () => {
    const afsnit = /^## Seed et nyt fodbold-spil\n([\s\S]*?)^## /m.exec(DRIFT)?.[1] ?? '';
    expect(afsnit).toContain(
      '**Nye kampe prises af start-Elo, ikke af den levende Elo.** Seedet bruger\n'
      + '`teams[].elo` (startværdierne), aldrig `eloCurrent`.',
    );
    expect(afsnit).toMatch(/De får levende odds ved næste facit — eller tryk \*\*💰 Ompris\*\*\n\(Admin → 🗓️ Spil-tidsplan\) og skriv ændringerne\./);
    expect(DRIFT).not.toMatch(/prises af (den levende Elo|eloCurrent)/);
  });
});

// ---------------------------------------------------------------------------
// WORKFLOWET. Læses som tekst — der er ingen YAML-parser blandt repoets
// afhængigheder, og formen er fast: trin starter med "      - name:".
// ---------------------------------------------------------------------------
const YML = readFileSync(fuld('.github/workflows/deploy-platform.yml'), 'utf8');

function trin(yml) {
  const ud = [];
  let cur = null;
  for (const linje of yml.split('\n')) {
    const m = /^ {6}- name: (.*)$/.exec(linje);
    if (m) { cur = { navn: m[1], linjer: [] }; ud.push(cur); continue; }
    if (cur) cur.linjer.push(linje);
  }
  return ud.map((t) => {
    const tekst = t.linjer.join('\n');
    const kode = t.linjer.filter((l) => !l.trim().startsWith('#')).join('\n');
    const runIdx = t.linjer.findIndex((l) => /^ {8}run: \|/.test(l));
    const run = runIdx < 0 ? '' : t.linjer.slice(runIdx + 1).filter((l) => /^ {10}/.test(l)).join('\n');
    const hvis = /^ {8}if: (.*)$/m.exec(tekst)?.[1] ?? null;
    return { navn: t.navn, tekst, kode, run, hvis };
  });
}
const TRIN = trin(YML);
const seedTrin = TRIN.filter((t) => /seed-football\.mjs/.test(t.run));
const efterHvis = (input) => {
  const t = TRIN.find((x) => x.hvis === `\${{ inputs.${input} }}`);
  expect(t, `trin med if: inputs.${input}`).toBeTruthy();
  return t;
};

describe('deploy-platform.yml — seed-trinnene slår op, de vælger ikke selv', () => {
  it('finder de fire seed-football-trin (ellers tester resten ingenting)', () => {
    expect(seedTrin.map((t) => t.hvis).sort()).toEqual([
      '${{ inputs.seedKampe }}', '${{ inputs.seedKickoffs }}',
      '${{ inputs.seedSuperliga }}', '${{ inputs.seedTeams }}',
    ].sort());
  });

  it('intet seed-trin nævner en holdliste, et kampprogram eller et runde-interval', () => {
    for (const t of seedTrin) {
      expect(t.run, t.navn).not.toMatch(/--teams\b(?!-)/);
      expect(t.run, t.navn).not.toMatch(/--fixtures\b/);
      expect(t.run, t.navn).not.toMatch(/--runder\b/);
      expect(t.run, t.navn).not.toMatch(/src\/data\/|\.json\b/);
      // Shell-ternæren, der gav alle andre spil Superligaens holdliste.
      expect(t.run, t.navn).not.toMatch(/\$\(\[/);
    }
  });

  it('seedKampe, seedKickoffs og seedTeams tager spillet fra seedSpil via miljøet — aldrig et hårdkodet id', () => {
    for (const input of ['seedKampe', 'seedKickoffs', 'seedTeams']) {
      const t = efterHvis(input);
      expect(t.kode, input).toMatch(/^ {10}SPIL: \$\{\{ inputs\.seedSpil \}\}$/m);
      expect(t.run, input).toMatch(/--game "\$SPIL"/);
      // Ikke interpoleret ind i argumentstrengen (ordsplitning = smuglede flag).
      expect(t.run, input).not.toMatch(/inputs\.seedSpil/);
      for (const id of Object.keys(SEED_FILER)) expect(t.run, `${input}: ${id}`).not.toContain(id);
    }
  });

  it('seedSuperliga er uændret i adfærd: Superligaen, altid --skriv, filerne fra opslaget', () => {
    const t = efterHvis('seedSuperliga');
    expect(t.run).toMatch(/--game superliga2627\b/);
    expect(t.run).toMatch(/--skriv\b/);
    expect(t.run).not.toMatch(/--overskriv-hold/);
  });

  // Y1-Y3/Y3b: `default: true` på et skriv-flueben (eller et seed-trin)
  // overlevede med hele suiten grøn — testen herunder læser kun `run:`. Men
  // defaulten ER vagten: det er den, operatøren får uden at tage stilling, og
  // den eneste ting mellem første klik og skrevne tip-deadlines og odds.
  it('alle skriv-flueben og seed-trin er boolean med default false', () => {
    const blok = /^ {4}inputs:\n((?: {6,}.*\n|\n)+)/m.exec(YML)?.[1] ?? '';
    const inputs = new Map(
      [...blok.matchAll(/^ {6}([A-Za-z]+):\n((?: {8}.*\n)+)/gm)].map((m) => [m[1], m[2]]),
    );
    const skriv = [...inputs.keys()].filter((n) => /Skriv$/.test(n)).sort();
    // Listen er FAST: et nyt skriv-flueben skal med her, ikke slippe udenom.
    expect(skriv).toEqual(['seedGamesSkriv', 'seedKampeSkriv', 'seedKickoffsSkriv', 'seedTeamsSkriv']);
    for (const navn of [...skriv, 'seedKampe', 'seedKickoffs', 'seedTeams', 'seedSuperliga', 'seedGames']) {
      const felter = (inputs.get(navn) ?? '').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
      expect(felter, navn).toMatch(/^ {8}type: boolean$/m);
      expect(felter, navn).toMatch(/^ {8}default: false$/m);
      expect(felter, navn).not.toMatch(/^ {8}default: (?!false$)/m);
    }
  });

  it('hvert trin tørkører, indtil SIT EGET skriv-flueben er sat', () => {
    for (const [input, skriv] of [['seedKampe', 'seedKampeSkriv'], ['seedKickoffs', 'seedKickoffsSkriv'], ['seedTeams', 'seedTeamsSkriv']]) {
      const t = efterHvis(input);
      expect(t.run, input).toContain(`\${{ inputs.${skriv} && '--skriv' || '' }}`);
      // Et ubetinget --skriv ved siden af ville gøre fluebenet dekorativt.
      expect(t.run.replace(`\${{ inputs.${skriv} && '--skriv' || '' }}`, ''), input).not.toMatch(/--skriv\b/);
    }
    expect(efterHvis('seedTeams').run).toMatch(/--teams-only\b/);
    expect(efterHvis('seedKickoffs').run).toMatch(/--kickoffs-only\b/);
    // seedGames: samme mønster, og trinnet kører kun seed-games.mjs.
    const games = efterHvis('seedGames');
    expect(games.run).toContain("${{ inputs.seedGamesSkriv && '--skriv' || '' }}");
    expect(games.run.replace("${{ inputs.seedGamesSkriv && '--skriv' || '' }}", '')).not.toMatch(/--skriv\b/);
    expect(games.run).toMatch(/^ {10}node scripts\/seed-games\.mjs \\$/m);
    expect(games.kode).toMatch(/^ {10}GOOGLE_APPLICATION_CREDENTIALS: \$\{\{ runner\.temp \}\}\/sa\.json$/m);
    const kampe = efterHvis('seedKampe').run;
    expect(kampe).not.toMatch(/--(teams|kickoffs)-only|--overskriv-hold/);
    // Y9b: --overskriv-hold har med vilje intet workflow-input — heller ikke
    // på et af de andre trin (drift.md: det køres lokalt).
    for (const t of seedTrin) expect(t.run, t.navn).not.toMatch(/--overskriv-hold/);
  });

  // Rækkefølgen bærer en regel: kampene prises af spillets sport, som står på
  // spil-dokumentet, så seedGames skal køre FØR seedKampe i samme kørsel.
  it('seedGames-trinnet står før seedKampe-trinnet', () => {
    const navne = TRIN.map((t) => t.hvis);
    expect(navne.indexOf('${{ inputs.seedGames }}')).toBeGreaterThan(-1);
    expect(navne.indexOf('${{ inputs.seedGames }}')).toBeLessThan(navne.indexOf('${{ inputs.seedKampe }}'));
  });

  it('seedSpil er en STRENG med Superligaen som default — ikke en fast liste, der skal spejle games.mjs', () => {
    const blok = /^ {6}seedSpil:\n((?: {8}.*\n)+)/m.exec(YML)?.[1] ?? '';
    expect(blok).toMatch(/^ {8}type: string$/m);
    expect(blok).toMatch(/^ {8}default: superliga2627$/m);
    expect(blok).not.toMatch(/options:/);
    // Det gamle input må ikke stå tilbage og vælge noget, intet trin læser.
    expect(YML).not.toMatch(/seedTeamsSpil/);
  });

  // M35: et trin uden nøglen fejler først inde i Firebase-SDK'et. Højlydt,
  // men i trinnet, der skulle skrive — ikke i et tjek.
  it('hvert seed-football-trin får service-account-nøglen', () => {
    for (const t of seedTrin) {
      expect(t.kode, t.navn).toMatch(/^ {10}GOOGLE_APPLICATION_CREDENTIALS: \$\{\{ runner\.temp \}\}\/sa\.json$/m);
    }
  });

  // seedSpil er ÉT felt for tre trin. Kørt sammen rammer de samme spil —
  // det skal stå i labelen, for den er det eneste, operatøren ser.
  it('seedSpils label siger, at feltet gælder alle tre trin i samme kørsel', () => {
    const label = /^ {6}seedSpil:\n(?: {8}#.*\n)*\s{8}description: '([^']*)'/m.exec(YML)?.[1] ?? '';
    expect(label).toMatch(/Gælder ALLE tre trin i samme kørsel — skal de ramme hver sit spil, så kør dem i hver sin kørsel\./);
  });

  // --teams-only AFVISER en ændret kortkode (teamsVagt). Labels, der lover at
  // seedTeams retter kortkoder, sender operatøren ind i en afvisning.
  it('ingen label lover, at seedTeams retter kortkoder', () => {
    const labels = [...YML.matchAll(/^ {8}description: '([^']*)'/gm)].map((m) => m[1]);
    for (const l of labels) expect(l).not.toMatch(/kortkoder/);
    const teams = /^ {6}seedTeams:\n(?: {8}#.*\n)*\s{8}description: '([^']*)'/m.exec(YML)?.[1] ?? '';
    // Landekoder og landefarver (håndbold-VM'ets flag) skrives af samme trin —
    // labelen er det eneste, ejeren ser, når F3 startes, så den skal sige det.
    expect(teams).toMatch(/\(trøjefarver, landekoder og landefarver, stadion\)/);
    expect(teams).toMatch(/afviser ændret kortkode eller antal hold/);
    // ELO: afvist — UNDTAGEN før spillets første kickoff (eloKanAendres, til
    // PL-forårets slut-Elo). Labelen skal sige begge dele og kræve Ompris;
    // sagde den bare «afviser ændret elo», ville ejeren aldrig prøve den vej,
    // runbooken (docs/drift.md, PL-foråret) beder om (QC).
    expect(teams).toMatch(/Ændret elo afvises også — undtagen før spillets første kickoff \(tryk så 💰 Ompris bagefter\)/);
  });

  // Y19/Y21: labelen er det ENESTE, operatøren ser i klik-øjeblikket, og de to
  // labels kunne skrives om til noget forkert med grøn suite.
  it('seedKampes og seedKickoffs labels siger, hvad trinnet rører — og hvad det lader være', () => {
    const label = (navn) => new RegExp(`^ {6}${navn}:\\n(?: {8}#.*\\n)*\\s{8}description: '([^']*)'`, 'm').exec(YML)?.[1] ?? '';
    expect(label('seedKampe')).toBe(
      'Seed kampprogrammet for spillet i seedSpil (kampe, der allerede har odds, springes over). '
      + 'Holdliste og eloCurrent skrives kun, hvis spillet ikke har dem.',
    );
    expect(label('seedKickoffs')).toBe(
      'Ret KUN kickoff-tider fra kampprogram-filen for spillet i seedSpil (rører hverken odds, Elo eller resultater)?',
    );
    // Før var kickoff-trinnet låst til Superligaen; labelen må ikke sige det.
    for (const n of ['seedKampe', 'seedKickoffs']) expect(label(n), n).not.toMatch(/[Ss]uperliga/);
  });

  it('holder sig under GitHubs loft på 25 inputs', () => {
    const blok = /^ {4}inputs:\n((?: {6,}.*\n|\n)+)/m.exec(YML)?.[1] ?? '';
    const navne = [...blok.matchAll(/^ {6}([A-Za-z]+):$/gm)].map((m) => m[1]);
    expect(navne).toContain('seedSpil');
    expect(navne.length).toBeLessThanOrEqual(25);
  });

  // Labelen er det ENESTE, operatøren ser i klik-øjeblikket. Den sagde
  // "skriver ALTID teams og eloCurrent" — efter rettelsen ville den lyve.
  it('seedSuperligas label lover ikke længere, at teams og eloCurrent altid skrives', () => {
    const label = /^ {6}seedSuperliga:\n(?: {8}#.*\n)*\s{8}description: '([^']*)'/m.exec(YML)?.[1] ?? '';
    expect(label).toMatch(/holdliste og eloCurrent skrives kun, hvis spillet ikke har dem/);
    expect(label).not.toMatch(/ALTID teams og eloCurrent/);
    expect(YML).not.toMatch(/skrives ubetinget/);
  });
});
