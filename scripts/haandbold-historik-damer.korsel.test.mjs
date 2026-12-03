// Beviset for SELVE scripterne med --damer — ikke kun for biblioteket:
// haandbold-historik.mjs --damer læser damernes turneringer (nøgle kvm2021),
// anvender de ordrette rettelser og skriver til damernes fil, og
// maal-haandbold-damer.mjs siger højt, når historikken er en delmåling.
// Køres i en rigtig node-proces mod temp-mapper; --filer sender intet kald,
// og --skriv går altid til en temp-fil (--ud).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const her = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(her, 'haandbold-historik.mjs');
const MAAL = resolve(her, 'maal-haandbold-damer.mjs');
vi.setConfig({ testTimeout: 30000 });

const RHF = "[[Russia women's national handball team|Russian Handball Federation]]";
const boks = (i, h, u) => `{{handballbox\n|date=${(i % 15) + 1} December 2021\n|time=18:00\n|team1=${h}\n|score=30–${20 + (i % 9)}\n|team2=${u}\n|HT=15–10\n}}\n`;
// Som den rigtige side: RHF som link 13 gange, kamptallet som {{#expr: 108 - 3}}.
const KVM2021 = '{{Infobox International Handball Competition\n| matches = {{#expr: 108 - 3}}<!-- 3 forfeit -->\n}}\n'
  + '== Preliminary round ==\nAll times are local (UTC+1).\n'
  + Array.from({ length: 105 }, (_, i) => (i < 13 ? boks(i, '{{hbw-rt|NOR}}', RHF) : boks(i, '{{hbw-rt|DEN}}', '{{hbw|NOR}}'))).join('');

let mappe;
let udDir;
beforeEach(() => {
  mappe = mkdtempSync(join(tmpdir(), 'hb-damer-'));
  udDir = mkdtempSync(join(tmpdir(), 'hb-damer-ud-'));
  writeFileSync(join(mappe, 'kvm2021.wikitext'), KVM2021);
});
afterEach(() => {
  rmSync(mappe, { recursive: true, force: true });
  rmSync(udDir, { recursive: true, force: true });
});
const env = { ...process.env, NODE_USE_ENV_PROXY: '' };
const koer = (...ekstra) => spawnSync(process.execPath, [SCRIPT, '--damer', '--filer', mappe, '--turneringer', 'kvm2021', ...ekstra], { encoding: 'utf8', env });

describe('scripts/haandbold-historik.mjs --damer', () => {
  it('læser kvm2021 med de ordrette rettelser: 105 kampe, RHF er RUS, regnskabet går op', () => {
    const UD = join(udDir, 'ud.json');
    const r = koer('--skriv', '--ud', UD);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('kvm2021: 105 spillede');
    expect(r.stdout).toContain('siden siger 105 kampe');
    expect(r.stdout).toContain(`↳ rettet ordret 13× «${RHF}» → «{{hbw|RUS}}»`);
    expect(r.stdout).toContain('↳ rettet ordret 1× «{{#expr: 108 - 3}}» → «105»');
    expect(r.stdout).not.toContain('AFVIST');
    const fil = JSON.parse(readFileSync(UD, 'utf8'));
    expect(fil.turneringer).toEqual(['kvm2021']);
    expect(fil._note).toContain('(damer: kem = kvinde-EM, kvm = kvinde-VM)');
    expect(fil._note).not.toContain('(herrer)');
    expect(fil.kampe.filter((k) => k.ude === 'RUS')).toHaveLength(13);
    expect(fil.kilder[0].rettet.map((x) => x.gange)).toEqual([13, 1]);
  });

  it('en rettelse, der ikke står det erklærede antal gange, stopper ALT — intet skrevet', () => {
    writeFileSync(join(mappe, 'kvm2021.wikitext'), KVM2021.replace(RHF, '{{hbw|RUS}}'));
    const UD = join(udDir, 'ud.json');
    const r = koer('--skriv', '--ud', UD);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('står 12 gang(e) på siden, ikke 13');
    expect(existsSync(UD)).toBe(false);
  });

  it('--skriv med --turneringer uden --ud nægter og nævner DAMERNES fil', () => {
    const r = koer('--skriv');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('overskrive scripts/haandbold-historik-damer.json med en delmængde');
    expect(r.stdout).toBe('');
  });

  it('uden --damer er kvm2021 en ukendt turnering (herrernes liste)', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--filer', mappe, '--turneringer', 'kvm2021'], { encoding: 'utf8', env });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('ukendte turneringer: kvm2021');
  });
});

describe('scripts/maal-haandbold-damer.mjs', () => {
  it('en delmåling siger det højt; vært +25; hold uden historik får nyStart', () => {
    writeFileSync(join(udDir, 'h.json'), JSON.stringify({
      turneringer: ['kem2018'],
      kampe: [{ turnering: 'kem2018', dato: '2018-12-01', tid: '18:00', sektion: 'G', hjemme: 'POL', ude: 'NOR', efter60: { h: 25, u: 25 } }],
    }));
    const r = spawnSync(process.execPath, [MAAL, '--historik', join(udDir, 'h.json')], { encoding: 'utf8', env });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('DELMÅLING — historikken mangler kvm2019, kem2020, kvm2021, kem2022, kvm2023, kem2024, kvm2025');
    // Uafgjort mellem to hold på 1500: begge står i 1500; Polen er vært → 1525.
    expect(r.stdout).toMatch(/E {3}POL {3}Polen +1500 +1525 +1 +kem2018 +vært \+25/);
    expect(r.stdout).toMatch(/B {3}NOR {3}Norge +1500 +1500 +1 +kem2018 *\n/);
    expect(r.stdout).toMatch(/C {3}GRE {3}Grækenland +— +1150 +0 +— +ingen historik → nyStart 1150/);
    expect(r.stdout).toContain('Parametre (HERRERNES, uændret — antagelse): K 120');
    expect(r.stdout.match(/^[A-F] {3}[A-Z]{3} /gm)).toHaveLength(24);
  });
});
