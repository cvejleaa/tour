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
  navneNoegle, kaldenavnFejl, faellesNavnFejl, normaliserKaldenavn, spilVisning, skelnDubletter, beggeNavne, umaerketNavn,
  reserveretPrOrd, faellesNavnAf, KALDENAVN_MAKS, FAELLES_NAVN_MAKS, SKELT_FAELLES, RESERVEREDE,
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

  it('typografiske apostroffer (’ ‘ ʼ ＇) bliver til «\'» — iPhones smart punctuation (navne-scannen, §11)', () => {
    for (const a of ['\u2019', '\u2018', '\u02BC', '\uFF07']) {
      expect(normaliserKaldenavn(`Mads${a}`), a).toBe("Mads'");
      expect(kaldenavnFejl(`O${a}Neil`), a).toBeNull();
      expect(faellesNavnFejl(`Mads${a} Hansen`), a).toBeNull();
    }
    // Andre anførselstegn foldes IKKE — de står stadig uden for hvidlisten.
    expect(normaliserKaldenavn('Mads\u201D')).toBe('Mads\u201D');
    expect(kaldenavnFejl('Mads\u201D')).toMatch(/Brug kun bogstaverne/);
    // Nøglen er urørt (en ændring her ville være en migrering): ’ og ' fjernes begge.
    expect(navneNoegle('Mads\u2019')).toBe(navneNoegle("Mads'"));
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
    for (const n of ['Mıa', 'Mɩa', 'ʟars', 'ᴀnders', '\u0410nders', 'Ανδρέας', 'Tip|Kongen', 'Tip/Kongen', 'Tip<b>', 'Tip (x)']) {
      expect(kaldenavnFejl(n), n).toMatch(tegnFejl);
    }
  });

  it('emojis får en konkret tekst, der peger på avataren (navne-scannen fandt 🏅 og ⚽, §11)', () => {
    const emojiFejl = 'Emojis kan ikke bruges i navnet — vælg en avatar i stedet.';
    for (const n of ['Tip🦁', 'Mads 🏅', 'Mads \u26BD\uFE0F', 'Mads \u26BD', 'Bo 🇩🇰', 'Bo 👍🏽']) {
      expect(kaldenavnFejl(n), n).toBe(emojiFejl);
      expect(faellesNavnFejl(n), n).toBe(emojiFejl);
    }
    // Teksten siger IKKE «brug kun a-z» — det ville ikke sige, hvad der er galt.
    expect(kaldenavnFejl('Mads 🏅')).not.toMatch(/a-z/);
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

  it('reservation PR. ORD (ejerens svar S2, Spilførers fixtures): bot-ord og runde+bot afvises', () => {
    for (const n of ['RundeBot', 'Runde-Bot', 'Runde_Bot', 'RundeBotten2', 'Bot_Bo', 'Runde Bot', 'B0T', 'Søren Botten', 'XRundeBot', 'Runde Botilda',
      // «runde…»-ordet EFTER «bot…»-ordet, og ingen «rundebot»-nøgle eller
      // bot-ord at falde tilbage på: kun runde+bot-reglen fanger dem (Test
      // Manager — uden dem kunne linjen erstattes med `return false`).
      'Botilda fra Runden', 'Rundens Botilda']) {
      expect(kaldenavnFejl(n), n).toBe('Navnet er reserveret.');
      expect(faellesNavnFejl(n), n).toBe('Navnet er reserveret.');
      expect(reserveretPrOrd(n), n).toBe(true);
    }
  });

  it('VENDT (S2): «Bo Thomsen», «Bo T.», «Robotten», «Abbott», «Botilda» og «Rundetårn» er tilladt — den gamle delstrengs-regel afviste flere af dem', () => {
    // Før S2 krævede testen her, at «Robotten», «Rundens helt» og «Abbott» blev
    // afvist (nøglen indeholdt «bot»/«runde»). «Bo Thomsen» → «bothomsen».
    for (const n of ['Bo Thomsen', 'Bo T.', 'Robotten', 'Abbott', 'Botilda', 'Rundetårn', 'Rundens helt', 'Bo Tvede', 'Bob']) {
      expect(kaldenavnFejl(n), n).toBeNull();
      expect(faellesNavnFejl(n), n).toBeNull();
      expect(reserveretPrOrd(n), n).toBe(false);
    }
    expect(reserveretPrOrd('')).toBe(false);
    expect(reserveretPrOrd(42)).toBe(false);
  });

  it('ø og å foldes i reservationen: «Runde-Bøtten» er Runde-Botten og «Ådmin» er Admin for øjet (Security)', () => {
    // Før folden var de fire gyldige — navneNoegle bevarer ø («rundebøtten»).
    for (const n of ['Runde-Bøtten', 'Øst-Rundebøtten', 'Rundebøtten', 'Rundens Bøtte', 'Runde Bøt', 'Bøt', 'Bøtten', 'Ådmin']) {
      expect(kaldenavnFejl(n), n).toBe('Navnet er reserveret.');
      expect(faellesNavnFejl(n), n).toBe('Navnet er reserveret.');
    }
    // Kontrol: folden gælder KUN reservationen — ø og å er stadig egne
    // bogstaver i nøglen, og almindelige navne med ø/å er tilladt.
    expect(navneNoegle('Søren')).not.toBe(navneNoegle('Soren'));
    for (const n of ['Søren', 'Bøgh', 'Bøtte', 'Åse', 'Rundetårn']) expect(kaldenavnFejl(n), n).toBeNull();
  });

  it('«Fælles navn» er reserveret — det ville ligne dublet-markøren i en K-rækkes parentes (QC)', () => {
    for (const n of ['Fælles navn', 'fælles navn', 'FÆLLES NAVN', 'Fælles-navn']) {
      expect(faellesNavnFejl(n), n).toBe('Navnet er reserveret.');
      expect(kaldenavnFejl(n), n).toBe('Navnet er reserveret.');
    }
    expect(RESERVEREDE).toContain('Fælles navn');
  });

  it('ordene deles på ALLE ikke-bogstav/tal-tegn — ikke kun mellemrum', () => {
    // Uden split på . _ - ville de tre være ét ord («botbo» …) og slippe igennem.
    for (const n of ['Bot.Bo', 'Bot_Bo', 'Bot-Bo', "Bot'Bo"]) expect(reserveretPrOrd(n), n).toBe(true);
    // Kontrol: samme bogstaver uden skilletegn er ét ord og tilladt.
    expect(reserveretPrOrd('Botbo')).toBe(false);
  });
});

describe('faellesNavnFejl — samme regler som spil-navnet, loft 40', () => {
  it('2-40 tegn — et rigtigt navn på 25-40 tegn er gyldigt som fælles navn, ikke som spil-navn', () => {
    expect(FAELLES_NAVN_MAKS).toBe(40);
    expect(faellesNavnFejl('a'.repeat(40))).toBeNull();
    expect(faellesNavnFejl('a'.repeat(41))).toBe('Navnet skal være 2-40 tegn.');
    expect(faellesNavnFejl('A')).toBe('Navnet skal være 2-40 tegn.');
    expect(faellesNavnFejl('Søren Østergaard Andersen')).toBeNull();
    expect(kaldenavnFejl('Søren Østergaard Andersen')).toBe('Navnet skal være 2-24 tegn.');
  });

  it('hvidliste, bogstav, nøgle og reservation er de samme', () => {
    expect(faellesNavnFejl('\u0410nders')).toMatch(/Brug kun bogstaverne/);
    expect(faellesNavnFejl('Anna (admin)')).toMatch(/Brug kun bogstaverne/);
    expect(faellesNavnFejl('--')).toBe('Navnet skal indeholde mindst ét bogstav.');
    expect(faellesNavnFejl('-a-')).toBe('Navnet skal have mindst to bogstaver eller tal.');
    for (const n of RESERVEREDE) expect(faellesNavnFejl(n), n).toBe('Navnet er reserveret.');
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

  it('VENDT (symmetrisk C): i en blandet gruppe står INGEN række ren — K får det fælles navn, F får markøren', () => {
    // Før: F-rækken («Tipkongen» uden spil-navn) stod ren, og den, der tog
    // navnet først, vandt «originalen».
    const ud = skelnDubletter([v('Tipkongen', 'Anders J.', true), v('Tipkongen', 'Tipkongen', false), v('Carl', 'Carl', false)]);
    expect(ud.map((x) => x.navn)).toEqual(['Tipkongen (Anders J.)', 'Tipkongen (fælles navn)', 'Carl']);
    expect(ud.map((x) => x.dublet)).toEqual([true, true, false]);
    expect(ud.map((x) => x.skelt)).toEqual([true, true, false]);
    expect(SKELT_FAELLES).toBe('fælles navn');
  });

  it('den oprindelige omvending: angriberen uden spil-navn får markøren, offeret beholder sin parentes', () => {
    const ud = skelnDubletter([v('Tipkongen', 'Søren', true), v('Tipkongen', 'Tipkongen', false)]);
    expect(ud.map((x) => x.navn)).toEqual(['Tipkongen (Søren)', 'Tipkongen (fælles navn)']);
  });

  it('forudtagelsen: spil-navnet taget før personen kom, står med tagerens navn — personen med en SAND markør', () => {
    const ud = skelnDubletter([v('Søren J.', 'Mallory', true), v('Søren J.', 'Søren J.', false)]);
    expect(ud.map((x) => x.navn)).toEqual(['Søren J. (Mallory)', 'Søren J. (fælles navn)']);
  });

  it('en blandet gruppe har ingen række uden «(» — uanset rækkefølge', () => {
    const raekker = [v('Tipkongen', 'Tipkongen', false), v('tip kongen', 'Anna', true), v('TIPKONGEN', 'TIPKONGEN', false)];
    for (const orden of [raekker, [...raekker].reverse()]) {
      const ud = skelnDubletter(orden);
      expect(ud.filter((x) => !x.navn.includes('(')), JSON.stringify(ud)).toEqual([]);
      expect(ud.every((x) => x.skelt && x.dublet)).toBe(true);
    }
  });

  it('K=2, F=0 bevarer parentesen; K=0, F=2 forbliver umærket, men står som dublet', () => {
    expect(skelnDubletter([v('X1', 'Anna', true), v('x1', 'Bo', true)]).map((x) => x.navn)).toEqual(['X1 (Anna)', 'x1 (Bo)']);
    const ff = skelnDubletter([v('Bo', 'Bo', false), v('BO', 'BO', false)]);
    expect(ff.map((x) => [x.navn, x.dublet, x.skelt])).toEqual([['Bo', true, false], ['BO', true, false]]);
    expect(ff.some((x) => x.navn.includes(SKELT_FAELLES))).toBe(false);
  });

  it('grænsetilfældet: et spil-navn med samme nøgle som rækkens EGET fælles navn tæller som F og får markøren', () => {
    const ud = skelnDubletter([v('Anna', 'Anna J.', true), v('ANNA', 'anna', true)]);
    expect(ud.map((x) => x.navn)).toEqual(['Anna (Anna J.)', 'ANNA (fælles navn)']);
    // Og ikke «ANNA (anna)»: en parentes med samme navn siger intet.
    expect(ud[1].navn).not.toBe('ANNA (anna)');
  });

  it('beggeNavne på en skelt F-række: navnet uændret — ingen dobbelt parentes', () => {
    const [, f] = skelnDubletter([v('Tipkongen', 'Søren', true), v('Tipkongen', 'Tipkongen', false)]);
    expect(beggeNavne(f)).toBe('Tipkongen (fælles navn)');
    const [, g] = skelnDubletter([v('Anna', 'Anna J.', true), v('ANNA', 'anna', true)]);
    expect(beggeNavne(g)).toBe('ANNA (fælles navn)');
  });

  it('umaerketNavn: navnet uden skelnDubletters parentes — K-, F- og grænserækken', () => {
    const [k, f] = skelnDubletter([v('Tipkongen', 'Søren', true), v('Tipkongen', 'Tipkongen', false)]);
    expect([k.navn, f.navn]).toEqual(['Tipkongen (Søren)', 'Tipkongen (fælles navn)']);
    expect(umaerketNavn(k)).toBe('Tipkongen');
    expect(umaerketNavn(f)).toBe('Tipkongen');
    const [, g] = skelnDubletter([v('Anna', 'Anna J.', true), v('ANNA', 'anna', true)]);
    expect(umaerketNavn(g)).toBe('ANNA');
    // Uden skel er navnet urørt — også et, der tilfældigt slutter på en
    // parentes-lignende hale (kan ikke valideres, men læseren skal tåle det).
    expect(umaerketNavn({ navn: 'Bo', faellesNavn: 'Bo', skelt: false })).toBe('Bo');
    expect(umaerketNavn({ navn: 'Bo (Bo)', faellesNavn: 'Bo' })).toBe('Bo (Bo)');
    expect(umaerketNavn(null)).toBe('');
    expect(umaerketNavn(undefined)).toBe('');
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
