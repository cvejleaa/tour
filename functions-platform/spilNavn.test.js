// Tests for spilNavn — navn og avatar PR. SPIL. Kernen i ejerens ønske om
// forskellige navne i hvert spil: normaliseringen, der afgør hvornår to navne
// er «det samme», hvidlisten, de reserverede navne, fallbacken til den fælles
// profil — og at hver eneste læser går gennem helperen.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, dirname, join, relative } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const HER = dirname(fileURLToPath(import.meta.url));
const {
  navneNoegle, kaldenavnFejl, normaliserKaldenavn, spilVisning, skelnDubletter, beggeNavne,
  erReserveret, faellesNavnAf, KALDENAVN_MAKS, RESERVEREDE,
} = require('./spilNavn.js');

describe('spilNavn — spejl-paritet med src/lib', () => {
  // De to filer SKAL være identiske pånær `export ` og export-linjen. Driver
  // de fra hinanden, kan fladen godkende et navn, serveren afviser — eller to
  // navne, fladen tror er forskellige, regnes for det samme af serveren.
  it('functions-platform/spilNavn.js er byte-identisk med src/lib pånær export', () => {
    const src = readFileSync(resolve(HER, '../src/lib/spilNavn.js'), 'utf8')
      .replace(/^export /gm, '')
      .trimEnd();
    const cjs = readFileSync(resolve(HER, 'spilNavn.js'), 'utf8')
      .replace(/\nmodule\.exports = \{[\s\S]*\};\s*$/, '')
      .trimEnd();
    expect(cjs).toBe(src);
  });

  it('module.exports eksporterer præcis det, src/lib eksporterer', () => {
    const src = readFileSync(resolve(HER, '../src/lib/spilNavn.js'), 'utf8');
    const navne = [...src.matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1]).sort();
    expect(Object.keys(require('./spilNavn.js')).sort()).toEqual(navne);
  });
});

describe('navneNoegle — hvornår er to navne det samme', () => {
  const ens = (a, b) => expect(navneNoegle(a), `${a} ~ ${b}`).toBe(navneNoegle(b));
  const forskellige = (a, b) => expect(navneNoegle(a), `${a} ≠ ${b}`).not.toBe(navneNoegle(b));

  it('store/små bogstaver, mellemrum og tegnsætning tæller ikke', () => {
    ens('Anders', ' anders ');
    ens('Anders', 'ANDERS');
    ens('Tip Kongen', 'tip-kongen');
    ens('Tip.Kongen', "tip'kongen");
    expect(navneNoegle('Tip Kongen')).toBe('tlpkongen');
  });

  it('usynlige tegn (ZWSP, retningsmarkør) fjernes — \\p{Cf}', () => {
    ens('Anders', 'And\u200Bers');
    ens('Anders', '\u202EAnders');
  });

  it('fuldbredde-tegn foldes af NFKC', () => {
    ens('Anders', 'Ａｎｄｅｒｓ');
  });

  it('accenter fjernes — «Andérs» er «Anders»', () => {
    ens('Anders', 'Andérs');
    ens('Anders', 'Ande\u0301rs'); // kombinerende accent (NFD-form)
    ens('Rene', 'René');
  });

  it('forvekslinger foldes: 0→o, 1/i/|→l', () => {
    ens('And0rs', 'AndOrs');
    ens('lb', 'Ib');
    ens('Mia', 'M1a');
    ens('Mia', 'M|a');
    ens('Mia', 'Mla');
  });

  it('æ, ø og å er SELVSTÆNDIGE bogstaver — foldes ikke (beslutning)', () => {
    forskellige('Åse', 'Ase');
    forskellige('Søren', 'Soren');
    forskellige('Mærsk', 'Marsk');
    // …men store og små å er stadig det samme, også i NFD-form.
    ens('Åse', 'åse');
    ens('Åse', 'A\u030Ase');
    // Et usynligt tegn MELLEM a og ringen må ikke gøre å til a: \p{Cf} fjernes
    // FØR accenterne, så ringen igen står op ad sit bogstav.
    ens('Åse', 'A\u200B\u030Ase');
    expect(navneNoegle('Åse')).toBe('åse');
  });

  it('kolliderer IKKE, hvor navnene er forskellige', () => {
    forskellige('Bo', 'Bob');
    forskellige('Anders', 'Andreas');
    forskellige('Tipkongen', 'Tipkongen2');
  });

  it('kyrillisk «А» er IKKE latinsk «A» i nøglen (formatet afviser det i stedet)', () => {
    forskellige('Anders', '\u0410nders');
  });

  it('ikke-strenge giver tom nøgle', () => {
    for (const v of [null, undefined, 42, {}, []]) expect(navneNoegle(v)).toBe('');
  });
});

describe('normaliserKaldenavn — den form, navnet gemmes i', () => {
  it('NFKC, uden usynlige tegn, sammenklappede mellemrum, trimmet', () => {
    expect(normaliserKaldenavn('  Tip   Kongen \u200B ')).toBe('Tip Kongen');
    expect(normaliserKaldenavn('Ｔｉｐ')).toBe('Tip');
    expect(normaliserKaldenavn('Tip\tKongen')).toBe('Tip Kongen');
    expect(normaliserKaldenavn(42)).toBe('');
  });
});

describe('kaldenavnFejl — hvidliste, længde og reserverede', () => {
  it('gyldige navne giver null', () => {
    for (const n of ['Tipkongen', 'Bjørnen', 'Åse', 'Mærsk 2', "O'Neil", 'Super_Mand', 'Dr. Kaos', 'Ib', 'Andérs']) {
      expect(kaldenavnFejl(n), n).toBeNull();
    }
  });

  it('2-24 tegn efter normalisering', () => {
    expect(kaldenavnFejl('A')).toBe(`Navnet skal være 2-${KALDENAVN_MAKS} tegn.`);
    expect(kaldenavnFejl('  A  ')).toMatch(/2-24 tegn/);
    expect(kaldenavnFejl('a'.repeat(24))).toBeNull();
    expect(kaldenavnFejl('a'.repeat(25))).toMatch(/2-24 tegn/);
    expect(kaldenavnFejl('')).toMatch(/2-24 tegn/);
  });

  it('hvidlisten afviser forvekslinger, folden ikke fanger (QC)', () => {
    const tegnFejl = /Brug kun bogstaverne a-z, æ, ø og å/;
    for (const n of ['Mıa', 'Mɩa', 'ʟars', 'ᴀnders', '\u0410nders', 'Ανδρέας', 'Tip🦁', 'Tip|Kongen', 'Tip/Kongen', 'Tip<b>']) {
      expect(kaldenavnFejl(n), n).toMatch(tegnFejl);
    }
  });

  it('kræver mindst ét bogstav og en nøgle på mindst to tegn — ingen tom nøgle (QC)', () => {
    expect(kaldenavnFejl('--')).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(kaldenavnFejl('. .')).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(kaldenavnFejl("'_'")).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(kaldenavnFejl('10')).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(kaldenavnFejl('-a-')).toBe('Navnet skal have mindst to bogstaver eller tal.');
    expect(kaldenavnFejl('a1')).toBeNull();
  });

  it('løse kombinerende tegn afvises — homoglyf og zalgo (Security-fund)', () => {
    const tegnFejl = /Brug kun bogstaverne a-z, æ, ø og å/;
    // o + kombinerende skråstreg LIGNER ø, men nøglen er «soren» — ikke
    // «søren». Uden afvisningen kunne den stå som «Søren» ved siden af Søren.
    expect(navneNoegle('So\u0338ren')).not.toBe(navneNoegle('Søren'));
    expect(kaldenavnFejl('So\u0338ren')).toMatch(tegnFejl);
    expect(kaldenavnFejl(`Bo${'\u0336'.repeat(20)}`)).toMatch(tegnFejl);
    // De legitime accenter sammensættes af NFKC og består — også skrevet med
    // et kombinerende tegn (e + ´, a + ring).
    expect(kaldenavnFejl('Ande\u0301rs')).toBeNull();
    expect(kaldenavnFejl('A\u030Ase')).toBeNull();
    expect(kaldenavnFejl('José')).toBeNull();
  });

  it('reserverede navne afvises — eksakt og i forklædning', () => {
    for (const n of [...RESERVEREDE, 'runde botten', 'RUNDE-BOTTEN', 'Dlg', 'Admln', 'Spi11er']) {
      expect(kaldenavnFejl(n), n).toBe('Navnet er reserveret.');
    }
  });

  it('alt, hvis nøgle INDEHOLDER «bot» eller «runde», er reserveret (QC)', () => {
    for (const n of ['Runde Bot', 'RundeBotten2', 'B0T', 'Robotten', 'Rundens helt', 'Abbott']) {
      expect(kaldenavnFejl(n), n).toBe('Navnet er reserveret.');
    }
    expect(erReserveret(navneNoegle('Bob'))).toBe(false);
    expect(erReserveret('')).toBe(false);
  });
});

describe('spilVisning — kaldenavn først, ellers den fælles profil', () => {
  const anders = { displayName: 'Anders J.', avatarEmoji: '🦁' };

  it('kaldenavn og spil-avatar går forud for profilen', () => {
    expect(spilVisning({ kaldenavn: 'Tipkongen', spilAvatar: '🐻' }, anders)).toEqual({
      navn: 'Tipkongen', emoji: '🐻', faellesNavn: 'Anders J.', harKaldenavn: true,
    });
  });

  it('uden kaldenavn og spil-avatar: den fælles profil', () => {
    expect(spilVisning({}, anders)).toEqual({
      navn: 'Anders J.', emoji: '🦁', faellesNavn: 'Anders J.', harKaldenavn: false,
    });
    expect(spilVisning(null, anders).navn).toBe('Anders J.');
    expect(spilVisning({ kaldenavn: '   ' }, anders).navn).toBe('Anders J.');
  });

  it('ikke-strenge falder tilbage — et objekt må aldrig nå React', () => {
    const v = spilVisning({ kaldenavn: { x: 1 }, spilAvatar: { y: 2 } }, { displayName: 42, avatarEmoji: [] });
    expect(v).toEqual({ navn: 'Ukendt spiller', emoji: null, faellesNavn: 'Ukendt spiller', harKaldenavn: false });
    expect(spilVisning({ spilAvatar: 7 }, anders).emoji).toBe('🦁');
    expect(spilVisning({ spilAvatar: '' }, anders).emoji).toBe('🦁');
  });

  it('fallback kan vælges (serveren siger «Spiller»)', () => {
    expect(spilVisning(null, null, { fallback: 'Spiller' }).navn).toBe('Spiller');
    expect(faellesNavnAf({ displayName: '  ' }, 'Spiller')).toBe('Spiller');
  });

  it('valideret ved LÆSNING: et navn eller en avatar, callablen/reglen ikke kunne godkende, vises ikke (Security-fund)', () => {
    // Skrevet med devtools FØR reglen lukkede felterne — ingen regel retter
    // et dokument, der allerede står der.
    for (const k of ['Runde-Botten', 'x'.repeat(500), 'Tip<b>', 'So\u0338ren', 'A']) {
      const v = spilVisning({ kaldenavn: k }, anders);
      expect(v.navn, k).toBe('Anders J.');
      expect(v.harKaldenavn, k).toBe(false);
    }
    for (const a of ['🤖', 'Runde-Botten', '❤', 'xx']) {
      expect(spilVisning({ spilAvatar: a }, anders).emoji, a).toBe('🦁');
    }
    // Kontrol: gyldige værdier vises stadig.
    expect(spilVisning({ kaldenavn: 'Tipkongen', spilAvatar: '❤️' }, anders))
      .toMatchObject({ navn: 'Tipkongen', emoji: '❤️', harKaldenavn: true });
  });

  it('displayName/avatarEmoji PÅ spiller-dokumentet læses aldrig', () => {
    const v = spilVisning({ displayName: 'Snyder', avatarEmoji: '🤖' }, anders);
    expect(v.navn).toBe('Anders J.');
    expect(v.emoji).toBe('🦁');
  });
});

describe('skelnDubletter — løftet om unikke navne holdes, hvor de vises (QC B2)', () => {
  const v = (navn, faellesNavn, harKaldenavn) => ({ navn, faellesNavn, harKaldenavn });

  it('kaldenavnet får det fælles navn i parentes, når to viste rækker deler nøgle', () => {
    const ud = skelnDubletter([v('Tipkongen', 'Anders J.', true), v('Tipkongen', 'Tipkongen', false), v('Carl', 'Carl', false)]);
    expect(ud.map((x) => x.navn)).toEqual(['Tipkongen (Anders J.)', 'Tipkongen', 'Carl']);
    expect(ud.map((x) => x.dublet)).toEqual([true, true, false]);
    expect(ud.map((x) => x.skelt)).toEqual([true, false, false]);
  });

  it('dubletten findes også i forklædning (samme nøgle)', () => {
    const ud = skelnDubletter([v('Tlpkongen', 'Anders J.', true), v('tip kongen', 'tip kongen', false)]);
    expect(ud[0].navn).toBe('Tlpkongen (Anders J.)');
  });

  it('ingen dublet: navnene er urørte', () => {
    const ud = skelnDubletter([v('Tipkongen', 'Anders J.', true), v('Bo', 'Bo', false)]);
    expect(ud.map((x) => x.navn)).toEqual(['Tipkongen', 'Bo']);
    expect(ud.every((x) => !x.dublet)).toBe(true);
  });

  it('beggeNavne: «Kaldenavn (Fælles)» — men aldrig to parenteser eller «X (X)»', () => {
    expect(beggeNavne({ navn: 'Tipkongen', faellesNavn: 'Anders J.', harKaldenavn: true })).toBe('Tipkongen (Anders J.)');
    expect(beggeNavne({ navn: 'Anders J.', faellesNavn: 'Anders J.', harKaldenavn: false })).toBe('Anders J.');
    expect(beggeNavne({ navn: 'anders j', faellesNavn: 'Anders J.', harKaldenavn: true })).toBe('anders j');
    expect(beggeNavne({ navn: 'Tipkongen (Anders J.)', faellesNavn: 'Anders J.', harKaldenavn: true, skelt: true }))
      .toBe('Tipkongen (Anders J.)');
    expect(beggeNavne(null)).toBe('');
  });
});

// ---------------------------------------------------------------------------
// ALLE LÆSERE BRUGER HELPEREN. Et felt pr. spil, der går forud for profilens,
// er præcis det mønster, hvor én glemt læser viser det forkerte navn i ét
// hjørne af spillet. Ingen fil i spillets flader eller i serverens
// spil-læsere må selv læse `.displayName` — kun helperen (spilVisning) og en
// navngiven undtagelsesliste med begrundelse.
// ---------------------------------------------------------------------------
describe('alle læsere af et navn i spillet går gennem spilNavn', () => {
  const ROD = resolve(HER, '..');
  const filer = (dir) => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return filer(p);
    return /\.(js|jsx)$/.test(f) && !/\.test\.(js|jsx)$/.test(f) ? [p] : [];
  });
  const uden = (kilde) => kilde.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join('\n');

  // Undtagelser: [fil, begrundelse]. Hver skal stadig indeholde en læsning —
  // ellers er undtagelsen død og skal fjernes.
  const UNDTAGET = {
    // Liga-væggens SYSTEM-beskeder (Runde-Botten) bærer deres eget navn; en
    // spillers besked navngives fra stillingen (byUid), ikke herfra.
    'src/features/games/GameLeagues.jsx': 'system-beskedens eget navn',
  };

  it('ingen `.displayName` i src/features/games/** og spillets admin-faner', () => {
    const kandidater = [
      ...filer(join(ROD, 'src/features/games')),
      ...['GameLeagueMembersTab.jsx', 'GameReminderTab.jsx', 'QuizTab.jsx'].map((f) => join(ROD, 'src/features/admin', f)),
    ];
    const syndere = kandidater
      .map((p) => relative(ROD, p))
      .filter((r) => !UNDTAGET[r])
      .filter((r) => /\.displayName\b/.test(uden(readFileSync(join(ROD, r), 'utf8'))));
    expect(syndere).toEqual([]);
    for (const r of Object.keys(UNDTAGET)) {
      expect(readFileSync(join(ROD, r), 'utf8'), `${r} er ikke længere en undtagelse`).toMatch(/\.displayName\b/);
    }
  });

  it('ingen `.displayName` i serverens spil-læsere (botten, mails, ligaer, callablen)', () => {
    for (const f of ['gameRecap.js', 'reminders.js', 'leagueQuestionRecap.js', 'gameLeagues.js']) {
      expect(uden(readFileSync(resolve(HER, f), 'utf8')), f).not.toMatch(/\.displayName\b/);
    }
    // spilProfil.js MÅ læse det fælles navn — det er unikheds-tjekket (QC B1).
    expect(readFileSync(resolve(HER, 'spilProfil.js'), 'utf8')).toMatch(/\.displayName\b/);
  });

  it('puljens ryk-mail i index.js henter navnet fra helperen', () => {
    const kilde = uden(readFileSync(resolve(HER, 'index.js'), 'utf8'));
    const blok = kilde.split('exports.gamePuljeStatus')[1].split('exports.')[0];
    expect(blok).not.toMatch(/displayName/);
    expect(blok).toMatch(/puljeStatusRaekker\(/);
  });

  it('stillingen (rankStandings) bruger spilVisning', () => {
    const kilde = readFileSync(join(ROD, 'src/features/games/gameStandings.js'), 'utf8');
    expect(kilde).toMatch(/spilVisning\(p, u\)/);
  });
});
