// ---------------------------------------------------------------------------
// inviteTemplate.test.js — invitations-skabelonen. SKAL følge spillet:
// den første udgave var hardcodet til Superligaen, så PL-launch-mailen
// lovede et pulje-tip, spillet ikke har. Testene her assertérer BÅDE hvad
// PL-mailen siger, og hvad den IKKE må sige (CLAUDE.md: en test, der kun
// tjekker at noget blev vist, beviser ikke hvad der stod).
// ---------------------------------------------------------------------------
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { HAANDBOLD_SPIL, TEST_FASER } from '../src/test/faseKalender.js';

const require = createRequire(import.meta.url);
const { invitationsHtml, ligaProfil, invitationsFejl, tilmeldingsArt } = require('./inviteTemplate.js');

// Bagudkompatibilitet: uden liga-profil er mailen Superligaens (gamle
// klienter sender intet gameId).
const superligaInviteHtml = (opts) => invitationsHtml(opts);

describe('invitationsHtml — Superligaen (default, bagudkompatibel)', () => {
  const base = {
    intro: 'Hej alle\nSidste år vandt Anders.',
    joinLink: 'https://tip.vejleaa.dk/tilmeld/superliga-2026/ABC123',
    leagueName: 'Kontorligaen',
  };

  it('bygger et komplet HTML-dokument med hero og CTA', () => {
    const html = superligaInviteHtml(base);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('Klar til revanche?');
    expect(html).toContain(base.joinLink);
    expect(html).toContain('Kontorligaen');
  });

  it('viser skærmbilleder af både runde-tip og pulje', () => {
    const html = superligaInviteHtml(base);
    expect(html).toContain('https://tip.vejleaa.dk/salgstale/runde.png');
    expect(html).toContain('https://tip.vejleaa.dk/salgstale/pulje.png');
  });

  it('præsenterer hele spillet, ikke kun puljen', () => {
    const html = superligaInviteHtml(base);
    for (const s of ['1, X eller 2', 'Runde-bonus', 'Chancen', 'Pulje-tippet', 'mini-liga', 'Runde-Botten', 'Elo']) {
      expect(html).toContain(s);
    }
    // Runde-tippet skal stå før puljen i mailen.
    expect(html.indexOf('salgstale/runde.png')).toBeLessThan(html.indexOf('salgstale/pulje.png'));
  });

  it('bevarer linjeskift i admins tekst', () => {
    const html = superligaInviteHtml(base);
    expect(html).toContain('Hej alle<br>Sidste &aring;r vandt Anders.'.replace('&aring;', 'å'));
  });

  it('escaper HTML i admins tekst og ligenavn', () => {
    const html = superligaInviteHtml({
      ...base,
      intro: '<script>alert(1)</script>',
      leagueName: 'A & B <b>',
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('A &amp; B &lt;b&gt;');
  });

  it('falder tilbage til app-url og standardnavn uden link/liga', () => {
    const html = superligaInviteHtml({ intro: 'Hej' });
    expect(html).toContain('vores liga');
    expect(html).toContain('href="https://tip.vejleaa.dk"');
  });

  it('kan kaldes helt uden argumenter', () => {
    expect(() => superligaInviteHtml()).not.toThrow();
  });
});

describe('ligaProfil — profilen afledes af SPIL-DOKUMENTET', () => {
  const plSpil = { name: 'Premier League 2026/27 — efterår', saesonDel: 'efteraar', sync: { provider: 'pulselive', competitionId: 8, season: 2026 } };
  const slSpil = { name: 'Superligaen 2026/27', sync: { provider: 'superliga' }, pulje: { poolSize: 6 } };

  it('null → Superligaens fulde profil (gamle klienter sender intet gameId)', () => {
    const l = ligaProfil(null);
    expect(l.navn).toBe('Superligaen');
    expect(l.harPulje).toBe(true);
    expect(l.rundeImg).toBe('salgstale/runde.png');
    expect(l.puljeImg).toBe('salgstale/pulje.png');
  });

  it('PL efterår: navn, "hele efteråret", 18-runder-chippen, INGEN pulje og INGEN billeder', () => {
    const l = ligaProfil(plSpil);
    expect(l.navn).toBe('Premier League');
    expect(l.overskrift).toBe('Ny liga, blanke tavler');
    expect(l.periode).toContain('efter');   // "hele efteråret" (entity-kodet å)
    expect(l.periode).not.toContain('s&aelig;son');
    expect(l.chip3).toContain('18 runder');
    expect(l.harPulje).toBe(false);
    expect(l.rundeImg).toBe('salgstale/runde-pl-kampkort.png'); // PL's EGET screenshot
    expect(l.puljeImg).toBeNull();
  });

  it('halvdelen er DATA (saesonDel), ikke navnet: «efterår» i navnet alene giver ikke efterårs-teksten', () => {
    // Før stod en regex på navnet. Uden feltet er spillet en hel sæson.
    const l = ligaProfil({ ...plSpil, saesonDel: undefined });
    expect(l.periode).toBe('hele s&aelig;sonen');
    expect(l.chip3).not.toContain('18 runder');
    // …og omvendt: feltet virker uden ordet i navnet.
    expect(ligaProfil({ ...plSpil, name: 'PL 26/27' }).chip3).toContain('18 runder');
  });

  it('pulje er DATA, ikke en liga-liste: et pulselive-spil MED pulje får pulje-kapitlet', () => {
    const l = ligaProfil({ ...plSpil, pulje: { poolSize: 4 } });
    expect(l.harPulje).toBe(true);
    expect(l.poolSize).toBe(4);
    expect(l.puljeImg).toBeNull(); // men aldrig Superligaens billede
  });

  it('Superliga-spillet matcher default-profilen', () => {
    expect(ligaProfil(slSpil)).toEqual(ligaProfil(null));
  });

  it('ukendt provider: neutral profil uden SL-påstande og uden billeder', () => {
    const l = ligaProfil({ name: 'La Liga 2027', shortName: 'La Liga', sync: { provider: 'laliga-api' } });
    expect(l.navn).toBe('La Liga');
    expect(l.rundeImg).toBeNull();
    expect(l.puljeImg).toBeNull();
    expect(l.harPulje).toBe(false);
  });
});

describe('invitationsHtml — Premier League-invitationen', () => {
  const html = invitationsHtml({
    liga: ligaProfil({ name: 'Premier League 2026/27 — efterår', saesonDel: 'efteraar', sync: { provider: 'pulselive' } }),
    intro: 'Er du klar?',
    joinLink: 'https://tip.vejleaa.dk/tilmeld?spil=pl2627-efteraar&kode=4GGR99',
    leagueName: 'Buddy ligaen',
  });

  it('hero og titel taler om Premier League og efteråret', () => {
    expect(html).toContain('Premier League skal tippes');
    expect(html).toContain('hele efter');
    expect(html).toContain('Ny liga, blanke tavler');
    expect(html).toContain('18 runder');
  });

  it('siger ALDRIG Superligaen — og viser KUN PL-spillets eget skærmbillede', () => {
    expect(html).not.toContain('Superliga');
    expect(html).toContain('salgstale/runde-pl-kampkort.png');
    expect(html).not.toContain('salgstale/runde.png');  // SL-billedet
    expect(html).not.toContain('salgstale/pulje.png');  // SL-puljen
    expect(html).not.toContain('mesterskabsspillet');
  });

  it('lover INTET pulje-tip — liga-spørgsmålene står som den sene joker i stedet', () => {
    expect(html).not.toContain('Pulje-tippet');
    expect(html).toContain('Liga-sp&oslash;rgsm&aring;l');
    expect(html).toContain('vende stillingen');
    // ...og de gentages ikke i mini-liga-rækken (dobbelt løfte læses som fyld).
    expect(html.split('liga-admin').length).toBe(2); // nævnes præcis én gang
  });

  it('bonussen omtales under ÉT navn og kun én gang — og Chancen starter med ejerens ordlyd', () => {
    // Testmail-fund (ejeren): 'Runde-bonus' i billedet og 'Combi-bonus' i
    // teksten var to navne for samme regel — og den var omtalt to gange.
    expect(html).not.toContain('Combi-bonus');
    // Kort-overskriften opremser + rækken forklarer = to navne-forekomster,
    // men FORKLARINGEN (kvadratrods-reglen) må kun stå én gang.
    expect(html.split('Runde-bonus').length).toBe(3);
    expect(html.split('kvadratroden').length).toBe(2);
    expect(html).toContain('Hvis du f&oslash;ler dig HELT sikker');
    expect(html).not.toContain('N&aring;r du er HELT sikker');
  });

  it('hero-chips ombrydes som hele piller — aldrig midt i teksten', () => {
    // Overløbet i testmailen: chip-teksten knækkede midt i pillen.
    const chips = html.match(/<span style="[^"]*border-radius:20px[^"]*"/g) || [];
    expect(chips.length).toBe(3);
    for (const c of chips) expect(c).toContain('white-space:nowrap');
  });

  it('kernen består: 1X2, combi, chancen, Runde-Botten og den gule CTA', () => {
    for (const t of ['1, X eller 2', 'Runde-bonus', 'Chancen', 'Runde-Botten', 'Buddy ligaen', 'kode=4GGR99']) {
      expect(html).toContain(t);
    }
  });
});

describe('invitationsFejl — vagten er én ren funktion (Security-fund F1+F3)', () => {
  const ok = { template: 'invitation', joinLink: 'https://tip.vejleaa.dk/tilmeld?spil=pl&kode=X', gameId: 'pl2627-efteraar' };

  it('godkender det ægte kald — og kræver domænet MED skråstreg', () => {
    expect(invitationsFejl(ok)).toBeNull();
    // Bekræftede omgåelser af startsWith(APP_URL) uden skråstreg:
    expect(invitationsFejl({ ...ok, joinLink: 'https://tip.vejleaa.dk.evil.dk/tilmeld/X' })).toMatch(/tilmeldingslink/);
    expect(invitationsFejl({ ...ok, joinLink: 'https://tip.vejleaa.dk@evil.dk/tilmeld' })).toMatch(/tilmeldingslink/);
    expect(invitationsFejl({ ...ok, joinLink: '' })).toMatch(/tilmeldingslink/);
  });

  it("'invitation' KRÆVER gameId — tavs Superliga-mail om et andet spil var fejlen", () => {
    expect(invitationsFejl({ ...ok, gameId: '' })).toMatch(/valgt spil/);
    // ...men 'superliga' er den bagudkompatible vej UDEN gameId.
    expect(invitationsFejl({ template: 'superliga', joinLink: ok.joinLink, gameId: '' })).toBeNull();
  });

  it('gameId skal ligne et dokument-id — stier og punktummer afvises', () => {
    for (const slem of ['a/b/c', '.', '..', 'x'.repeat(201)]) {
      expect(invitationsFejl({ ...ok, gameId: slem })).toMatch(/spil-id/);
    }
  });
});

describe('invitationsHtml — linket escapes i href (Security-fund F2)', () => {
  it('et fjendtligt joinLink kan hverken bryde ud af attributten eller plante et fremmed link', () => {
    const html = invitationsHtml({
      intro: 'x',
      joinLink: 'https://tip.vejleaa.dk/"><a href="https://evil.dk/phish">Log ind',
    });
    expect(html).not.toContain('href="https://evil.dk');
    expect(html).toContain('href="https://tip.vejleaa.dk/&quot;&gt;');
  });

  it('ligaProfil leverer RÅT navn — og hero escaper det ved indsættelsen', () => {
    // Escap ved flet, ikke ved dannelse: en ny profil-gren uden esc() må
    // ikke kunne blive en injektion med grøn suite (Security-designnote).
    const l = ligaProfil({ name: 'X', shortName: '<b>Liga</b>', sync: { provider: 'ukendt' } });
    expect(l.navn).toBe('<b>Liga</b>'); // råt i profilen…
    const html = invitationsHtml({ liga: l, intro: 'x', joinLink: 'https://tip.vejleaa.dk/t' });
    expect(html).not.toContain('<b>Liga</b> skal tippes'); // …aldrig råt i HTML
    expect(html).toContain('&lt;b&gt;Liga&lt;/b&gt; skal tippes');
  });

  it('et giftigt navnefelt ({toString:null}) vælter ikke profilen', () => {
    expect(() => ligaProfil({ name: { toString: null }, sync: { provider: 'pulselive' } })).not.toThrow();
  });

  it('…og heller ikke et giftigt shortName — den gren har sin EGEN vagt', () => {
    // TM-fund: name-vagten var bevist, shortName-vagten kunne fjernes med
    // grøn suite. Ukendt-provider-grenen er den eneste, der læser shortName.
    expect(() => ligaProfil({ shortName: { toString: null }, sync: { provider: 'ukendt' } })).not.toThrow();
    const l = ligaProfil({ shortName: { toString: null }, name: 'Ligaen X', sync: { provider: 'ukendt' } });
    expect(l.navn).toBe('Ligaen X'); // falder til name, ikke til et objekt
  });
});

// Runde-puljen (semifinalisterne): afgøres, når en fase er lagt ind — ikke
// "til allersidst". Datoen kommer af kalenderen.
describe('invitationsHtml — en turnering med runde-pulje', () => {
  const FASER = [
    { navn: 'Kvartfinaler', bestemt: 'Kvartfinalerne', fra: 1, til: 2, start: '2027-01-27', knockout: true, antalKampe: 4 },
    { navn: 'Semifinaler', bestemt: 'Semifinalerne', fra: 3, til: 3, start: '2027-01-29', knockout: true, antalKampe: 2 },
  ];
  const spil = {
    name: 'Håndbold-VM 2027', shortName: 'VM', faser: FASER,
    pulje: { poolSize: 4, facitKilde: 'runde', facitFase: 'Semifinaler' },
  };
  const html = invitationsHtml({ liga: ligaProfil(spil), intro: 'Klar?', joinLink: 'https://tip.vejleaa.dk/x' });

  it('siger, hvornår puljen afgøres — med kalenderens dato', () => {
    expect(ligaProfil(spil).puljeDato).toBe('fredag 29. januar');
    // VENDT (fix D, Spilfører a): «så den kan vende stillingen» var faldet ud
    // for runde-puljen. Her er semifinalerne kalenderens SIDSTE fase, så der
    // er intet forspring at love — kun at den kan vende stillingen.
    expect(html).toContain('afgjort, s&aring; snart semifinalerne er lagt ind (de spilles fredag 29. januar) &mdash; s&aring; den kan vende stillingen.');
    expect(html).not.toContain('f&oslash;r finalen');
    // «når», ikke «står i» — samme ord som pulje-fanen og guiden.
    expect(html).toContain('du tror n&aring;r semifinalerne');
    expect(html).toContain('pr. hold, du rammer');
    expect(html).not.toContain('st&aring;r i semifinalerne');
    expect(html).not.toContain('der st&aring;r rigtigt');
    expect(html).not.toContain('afgjort til allersidst');
    expect(html).not.toContain('mesterskabsspillet');
  });

  // M25: «fra» ved en fase over flere dage — og datoen er pulje-fanens egen
  // funktion, ikke en kopi.
  it('en fase over flere dage: «fra» og samme dato som pulje-fanen', () => {
    const lang = { ...spil, faser: [FASER[0], { ...FASER[1], til: 4 }] };
    expect(ligaProfil(lang).puljeDato).toBe('fra fredag 29. januar');
    const { rundePuljeDato } = require('./puljeFacit');
    const { puljeKonfig } = require('./superligaScoring');
    expect(ligaProfil(lang).puljeDato).toBe(rundePuljeDato(lang, puljeKonfig(lang)));
    expect(ligaProfil(spil).puljeDato).toBe(rundePuljeDato(spil, puljeKonfig(spil)));
  });

  it('uden fasen i kalenderen: ingen dato, men stadig ikke "til allersidst"', () => {
    const udenSpil = { ...spil, faser: undefined };
    const uden = invitationsHtml({ liga: ligaProfil(udenSpil), intro: 'x', joinLink: 'https://tip.vejleaa.dk/x' });
    expect(ligaProfil(udenSpil).puljeDato).toBeNull();
    expect(uden).toContain('afgjort, s&aring; snart semifinaler er lagt ind &mdash; s&aring; den kan vende stillingen.');
    expect(uden).not.toContain('f&oslash;r finalen');
    expect(uden).not.toContain('afgjort til allersidst');
  });

  // UDEN deadline: ingen lukke-sætning — aldrig en hardkodet dato.
  it('uden puljeLockAt: mailen siger intet om, hvornår puljen lukker', () => {
    expect(ligaProfil(spil).puljeLukker).toBeNull();
    expect(html).not.toContain('Puljen lukker');
  });

  it('liga-puljerne lover stadig "til allersidst"', () => {
    const sl = invitationsHtml({ liga: ligaProfil(null), intro: 'x', joinLink: 'https://tip.vejleaa.dk/x' });
    expect(sl).toContain('afgjort til allersidst');
    expect(sl).toContain('du tror st&aring;r i mesterskabsspillet');
    expect(sl).toContain('pr. hold, der st&aring;r rigtigt');
    expect(sl).not.toContain('pr. hold, du rammer');
    expect(ligaProfil(null).puljeDato).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// TURNERINGENS INVITATION (håndbold-VM). Teksterne skifter med EVNERNE —
// fasekalender, knockout-faser, hjemmebane — og ejerens 60-min-regel (§11.1)
// skal stå i mailen. Superligaens og Premier Leagues mail er byte for byte
// den, de altid har fået (hashen nedenfor er taget af udgaven FØR teksterne
// blev gjort skiftende; ændres de med vilje, skal hashen opdateres med vilje).
// ---------------------------------------------------------------------------
describe('invitationsHtml — en turnering med fasekalender', () => {
  const opts = { joinLink: 'https://tip.vejleaa.dk/tilmeld/x', leagueName: 'Familien' };
  const html = invitationsHtml({ ...opts, liga: ligaProfil(HAANDBOLD_SPIL) });

  it('dag for dag, turneringen, håndbold — og 60-min-reglen ved kampene', () => {
    expect(html).toContain('Dag for dag tipper du 1, X eller 2.');
    expect(html).toContain('hele turneringen');
    expect(html).toContain('nul håndboldforstand');
    expect(html).toContain('~2 min pr. dag');
    expect(html).toContain('Tip dagens kampe');
    expect(html).toContain('<b>Knockout: vi tipper stillingen efter 60 min. Uafgjort er X, også når nogen vinder i forlængelsen.</b>');
    expect(html).toContain('Efter dagens sidste kamp');
    expect(html).toContain('🤾');
    // Odds-loftet 25 (ejerens valg) står ved pointene — gatet på profilværdien.
    expect(html).toContain('Du f&aring;r <b>point svarende til oddsene</b> (h&oslash;jst 25): rammer du storfavoritten');
  });

  it('og INTET af ligaens: runde, sæson, fodbold, hjemmebane, en tabel spillet ikke har — eller ⚽', () => {
    for (const t of ['Runde for runde', 'pr. runde', 'rundens', 's&aelig;sonen', 'sæsonens', 'fodbold',
      'hjemmesejr', 'udesejr', 'den officielle tabel', '&#9917;', '90 min']) {
      expect(html, t).not.toContain(t);
    }
  });

  it('uden knockout-faser: ingen regel — og en officiel tabel kun med standings', () => {
    const udenKo = invitationsHtml({ ...opts, liga: ligaProfil({ ...HAANDBOLD_SPIL, faser: TEST_FASER.slice(0, 2) }) });
    expect(udenKo).not.toContain('Knockout:');
    expect(udenKo).toContain('Dag for dag');
    const medTabel = invitationsHtml({ ...opts, liga: ligaProfil({ ...HAANDBOLD_SPIL, standings: true }) });
    expect(medTabel).toContain(', den officielle tabel og holdenes Elo-udvikling');
  });

  it('et fodboldspil MED kalender, men med hjemmebane: 1/X/2 forklares som hjemme/ude', () => {
    const fodboldTurnering = invitationsHtml({ ...opts, liga: ligaProfil({ ...HAANDBOLD_SPIL, sport: undefined }) });
    expect(fodboldTurnering).toContain('Hver dag sætter du hjemmesejr, uafgjort eller udesejr');
    expect(fodboldTurnering).toContain('nul fodboldforstand');
    expect(fodboldTurnering).toContain('stillingen efter 90 min');
    // Fodbold har intet loft: ingen «højst» — samme kalender, anden sport.
    expect(fodboldTurnering).toContain('Du f&aring;r <b>point svarende til oddsene</b>: rammer du storfavoritten');
    expect(fodboldTurnering).not.toContain('oddsene</b> (h&oslash;jst');
  });

  it('Superligaen og Premier League: byte for byte den mail, de altid har fået', () => {
    const h = (s) => createHash('sha256').update(s).digest('hex');
    const sl = invitationsHtml({ ...opts, intro: 'Hej\nmed', liga: ligaProfil({ name: 'Superligaen 2026/27', sync: { provider: 'superliga' }, pulje: { poolSize: 6 } }) });
    const pl = invitationsHtml({ ...opts, intro: 'Hej\nmed', liga: ligaProfil({ name: 'Premier League 2026/27 — efterår', saesonDel: 'efteraar', sync: { provider: 'pulselive', competitionId: 8, season: 2026 } }) });
    const ukendt = invitationsHtml({ ...opts, intro: 'Hej\nmed', liga: ligaProfil({ name: 'La Liga 2027', shortName: 'La Liga', sync: { provider: 'laliga-api' } }) });
    expect(h(sl)).toBe('2549416cf8688576940ba16e238bb04a78b44138c4ffc74c6bcbb609b4f1e876');
    expect(h(pl)).toBe('95a7600473e121268d336a6de0cc4f052cdf2cd78f662b700f7e15e6e9f056f4');
    expect(h(ukendt)).toBe('0b66615ae9a80b845e645bf970bc4b19600208012b236505747bea773061eabd');
    expect(h(invitationsHtml())).toBe('84016c7b16ebbb4740e4544b233d5bc50296fcb525c3cd02f40d7dcec0f0d9cc');
  });
});

// ---------------------------------------------------------------------------
// TURNERING + RUNDE-PULJE — den mail, hvm2027 faktisk skal have (TM-D12: med
// HAANDBOLD_SPIL uden pulje kunne bonus, puljeTitel, puljeStart og facitTekst
// alle sættes til ligaens ord med grøn suite). Og Spilfører (a): mailen siger,
// hvornår puljen LUKKER (af puljeLockAt), og at den afgøres to dage før
// finalen — så den stadig kan vende stillingen. Begge afledt af
// spil-dokumentet; testkalenderen har semifinaler 29/1 og finaledag 31/1.
// ---------------------------------------------------------------------------
describe('invitationsHtml — turnering med runde-pulje og deadline', () => {
  const opts = { joinLink: 'https://tip.vejleaa.dk/tilmeld/x', leagueName: 'Familien' };
  const NU = Date.parse('2027-01-02T10:00:00Z');
  // 13/1 kl. 18.00 dansk tid (17.00 UTC i januar).
  const LOCK = Date.parse('2027-01-13T17:00:00Z');
  const spil = {
    ...HAANDBOLD_SPIL,
    pulje: { poolSize: 4, perTeam: 4, perfectBonus: 10, facitKilde: 'runde', facitFase: 'Semifinaler', maksStartRunde: 1 },
    puljeLockAt: LOCK,
  };
  const html = invitationsHtml({ ...opts, liga: ligaProfil(spil, NU) });

  it('turneringens ord i bonus-kortet, puljen og facit-linjen', () => {
    expect(html).toContain('Dagens bonus, Chancen og turneringens pulje');
    expect(html).toContain('Turneringens store bonuspot: udpeg de <b>4 hold</b>, du tror n&aring;r semifinalerne.');
    expect(html).toContain('Efter hver dag ser du dit facit');
    // (kort1Alt er billedets alt-tekst — en turnering har intet billede, så
    // den står slet ikke i mailen: ækvivalent mutant, ikke et hul.)
    for (const t of ['Runde-bonus', 's&aelig;sonens pulje', 'S&aelig;sonens store bonuspot', 'Efter hver runde',
      'afgjort til allersidst', 'mesterskabsspillet']) {
      expect(html, t).not.toContain(t);
    }
  });

  it('afgøres to dage før finalen — så den kan stadig vende stillingen', () => {
    expect(ligaProfil(spil, NU).puljeFoerSlut).toBe('to dage f&oslash;r finalen');
    expect(html).toContain('afgjort, s&aring; snart semifinalerne er lagt ind (de spilles fredag 29. januar), '
      + 'to dage f&oslash;r finalen &mdash; s&aring; den kan stadig vende stillingen.');
  });

  it('dagen før — og uden knockout: «turneringens sidste dag»', () => {
    const tæt = { ...spil, faser: spil.faser.map((f) => (f.navn === 'Finaledag' ? { ...f, start: '2027-01-30' } : f)) };
    expect(ligaProfil(tæt, NU).puljeFoerSlut).toBe('dagen f&oslash;r finalen');
    const udenKo = { ...spil, faser: spil.faser.map((f) => ({ ...f, knockout: false })) };
    expect(ligaProfil(udenKo, NU).puljeFoerSlut).toBe('to dage f&oslash;r turneringens sidste dag');
  });

  it('siger, hvornår puljen LUKKER — af puljeLockAt, i dansk tid', () => {
    expect(ligaProfil(spil, NU).puljeLukker).toBe('onsdag 13. januar kl. 18.00');
    expect(html).toContain('<b>Puljen lukker onsdag 13. januar kl. 18.00.</b>');
    // Samme deadline som Firestore-Timestamp og ISO-streng.
    expect(ligaProfil({ ...spil, puljeLockAt: { toMillis: () => LOCK } }, NU).puljeLukker).toBe('onsdag 13. januar kl. 18.00');
    expect(ligaProfil({ ...spil, puljeLockAt: new Date(LOCK).toISOString() }, NU).puljeLukker).toBe('onsdag 13. januar kl. 18.00');
    expect(ligaProfil({ ...spil, puljeLockAt: new Date(LOCK) }, NU).puljeLukker).toBe('onsdag 13. januar kl. 18.00');
  });

  it('en passeret deadline nævnes ikke — mailen sender ingen efter et lukket tip', () => {
    const efter = invitationsHtml({ ...opts, liga: ligaProfil(spil, LOCK + 1) });
    expect(efter).not.toContain('Puljen lukker');
    expect(ligaProfil(spil, LOCK).puljeLukker).toBeNull();
    // Uden nowMs (sådan kalder index.js) er det URET, der afgør: en deadline
    // i 2020 er passeret, også når ingen giver et tidspunkt med.
    expect(ligaProfil({ ...spil, puljeLockAt: Date.parse('2020-01-01T12:00:00Z') }).puljeLukker).toBeNull();
  });

  it('uden pulje: ingen lukke-sætning, heller ikke med en løs puljeLockAt', () => {
    const l = ligaProfil({ ...HAANDBOLD_SPIL, puljeLockAt: LOCK }, NU);
    expect(l.puljeLukker).toBeNull();
    expect(invitationsHtml({ ...opts, liga: l })).not.toContain('Puljen lukker');
  });

  it('Superligaen og Premier League med puljeLockAt: mailen er stadig byte for byte den gamle', () => {
    // Hashen fra «byte for byte»-testen ovenfor — men nu MED en deadline i
    // fremtiden. Lukke-sætningen hører kun til den neutrale gren (P1).
    const h = (s) => createHash('sha256').update(s).digest('hex');
    const o = { ...opts, intro: 'Hej\nmed' };
    const sl = invitationsHtml({ ...o, liga: ligaProfil({ name: 'Superligaen 2026/27', sync: { provider: 'superliga' }, pulje: { poolSize: 6 }, puljeLockAt: LOCK }, NU) });
    const pl = invitationsHtml({ ...o, liga: ligaProfil({ name: 'Premier League 2026/27 — efterår', saesonDel: 'efteraar', sync: { provider: 'pulselive', competitionId: 8, season: 2026 }, puljeLockAt: LOCK }, NU) });
    expect(h(sl)).toBe('2549416cf8688576940ba16e238bb04a78b44138c4ffc74c6bcbb609b4f1e876');
    expect(h(pl)).toBe('95a7600473e121268d336a6de0cc4f052cdf2cd78f662b700f7e15e6e9f056f4');
  });
});

// ---------------------------------------------------------------------------
// PL-FORÅRET (saesonDel 'foraar'). Spillet er en FORTSÆTTELSE: anden halvleg,
// alle starter på 0. Fixturen er spillets EGEN post i scripts/games.mjs — en
// håndskrevet kopi kunne drive fra spillet, mailen beskriver.
// ---------------------------------------------------------------------------
describe('invitationen — PL-foråret (saesonDel)', async () => {
  const { GAMES } = await import('../scripts/games.mjs');
  const opts = { joinLink: 'https://tip.vejleaa.dk/tilmeld/x', leagueName: 'Familien' };
  const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
  // 1/1 2027 20:00Z = 21.00 dansk tid; deadline (puljeLockAt) senere.
  const KICKOFF = Date.UTC(2027, 0, 1, 20, 0);
  const NU = Date.UTC(2026, 11, 28, 12, 0);
  const LOCK = { toMillis: () => Date.UTC(2027, 2, 14, 13, 30) };
  const spil = { ...foraar, puljeLockAt: LOCK };
  const l = ligaProfil(spil, NU, { foersteKickoffMs: KICKOFF });
  const html = invitationsHtml({ ...opts, liga: l });

  it('overskrift, periode og chip er forårets — af saesonDel', () => {
    expect(foraar.saesonDel).toBe('foraar');
    expect(l.overskrift).toBe('Anden halvleg &mdash; alle starter p&aring; 0');
    expect(l.periode).toBe('hele for&aring;ret');
    expect(l.chip3).toBe('&#128197; 20 runder &mdash; afgjort sidste spilledag');
    expect(html).toContain('Anden halvleg &mdash; alle starter p&aring; 0');
    expect(html).toContain('hele for&aring;ret');
    expect(html).toContain('20 runder &mdash; afgjort sidste spilledag');
  });

  it('Sluttabellen: «tip top 4 og de 3, der rykker ned» + deadline — tallene af konfigurationen', () => {
    expect(html).toContain('🏁 Sluttabellen');
    expect(html).toContain('Tip <b>top 4</b> og de <b>3</b>, der rykker ned');
    expect(html).toContain('efter alle 38 runder');
    expect(html).toContain('<b>+4 point</b> pr. hold');
    expect(html).toContain('<b>+10 bonus</b>');
    expect(html).toContain('Puljen lukker søndag 14. marts kl. 14.30.');
  });

  it('første kamp «nytårsdag kl. 21.00» — AF KICKOFFET, ikke hardkodet', () => {
    expect(l.foersteKamp).toBe('nytårsdag kl. 21.00');
    expect(html).toContain('F&oslash;rste kamp: nytårsdag kl. 21.00');
    // En anden første kamp giver en anden tekst …
    const senere = ligaProfil(spil, NU, { foersteKickoffMs: Date.UTC(2027, 0, 2, 12, 30) });
    expect(senere.foersteKamp).toBe('lørdag 2. januar kl. 13.30');
    // … uden kickoff, eller når den er spillet, står linjen ikke.
    expect(ligaProfil(spil, NU).foersteKamp).toBeNull();
    expect(ligaProfil(spil, KICKOFF + 1, { foersteKickoffMs: KICKOFF }).foersteKamp).toBeNull();
    expect(invitationsHtml({ ...opts, liga: ligaProfil(spil, NU) })).not.toContain('F&oslash;rste kamp');
  });

  it('det, der IKKE må stå: efterårets ord, Juletabellen, efterårets point', () => {
    expect(html).not.toContain('18 runder');
    expect(html).not.toContain('afgjort til jul');
    expect(html).not.toContain('Juletabellen');
    expect(html).not.toContain('efter&aring;rets point');
    expect(html).not.toContain('efterårets point');
    expect(html).not.toContain('blanke tavler');
    expect(html).not.toContain('Pulje-tippet &#127942;');
  });

  // VENDT BEVIDST (PR2): før lovede forårsmailen IKKE, at ligaerne følger
  // med — liga-kopien var ikke live. Nu er den (knappen + triggeren), og
  // løftet står — gated på evnen (harLigaKopi: forgaenger), ikke på saesonDel.
  // Løftet er præcist det, maskineriet gør: en ADMINISTRATOR vælger ligaerne
  // (VENDT IGEN 28/12: det ubetingede «Dine ligaer … følger med» var usandt,
  // den dag en liga blev fravalgt), og kopien kommer, når EJEREN er med.
  it('LOVER, at de VALGTE ligaer følger med — præcist som maskineriet gør det', () => {
    expect(l.ligaTekst).toBe('<b>Ligaerne fra efter&aring;ret kan f&oslash;lge med</b>: en administrator v&aelig;lger, hvilke der f&oslash;lger med. Er din liga valgt, kommer du med i for&aring;rets udgave af den, n&aring;r du melder dig til &mdash; s&aring; snart ligaens ejer ogs&aring; er med. Samme navn og samme kode. ');
    expect(html).toContain('<b>Ligaerne fra efter&aring;ret kan f&oslash;lge med</b>');
    // Står i «Jeres egen mini-liga», før den almindelige liga-tekst.
    expect(html).toMatch(/Jeres egen mini-liga[\s\S]{0,400}Ligaerne fra efter&aring;ret kan[\s\S]{0,400}Intern stilling, en liga-v&aelig;g/);
    // Det ubetingede løfte må ikke stå igen.
    expect(html).not.toMatch(/Dine ligaer fra efter&aring;ret f&oslash;lger med/);
    // Det, der IKKE må loves: ny kode, automatisk tilmelding til SPILLET, alle.
    expect(html).not.toMatch(/ny (invitations)?kode/i);
    expect(html).not.toMatch(/meldes automatisk til (for&aring;ret|spillet)/i);
    expect(html).not.toMatch(/alle (dine )?ligaer/i);
  });

  it('uden evnen (ingen forgaenger) — og i efteråret — står løftet IKKE', () => {
    const { forgaenger, ...udenForgaenger } = spil;
    expect(forgaenger).toBe('pl2627-efteraar');
    const uden = invitationsHtml({ ...opts, liga: ligaProfil(udenForgaenger, NU, { foersteKickoffMs: KICKOFF }) });
    expect(uden).toContain('Anden halvleg'); // stadig forårets mail …
    expect(uden).not.toMatch(/f&oslash;lger med|følger med/); // … men uden løftet
    const efteraar = invitationsHtml({ ...opts, liga: ligaProfil(GAMES.find((g) => g.id === 'pl2627-efteraar'), NU) });
    expect(efteraar).not.toMatch(/f&oslash;lger med|følger med/);
    expect(ligaProfil(GAMES.find((g) => g.id === 'pl2627-efteraar'), NU).ligaTekst).toBeUndefined();
  });

  it('efteråret er uberørt af forårs-grenen (samme hash som før)', () => {
    const h = (s) => createHash('sha256').update(s).digest('hex');
    const efteraar = GAMES.find((g) => g.id === 'pl2627-efteraar');
    expect(efteraar.saesonDel).toBe('efteraar');
    expect(ligaProfil(efteraar).overskrift).toBe('Ny liga, blanke tavler');
    expect(h(html)).not.toBe('95a7600473e121268d336a6de0cc4f052cdf2cd78f662b700f7e15e6e9f056f4');
  });
});

// ---------------------------------------------------------------------------
// SPIL-LINKET (28/12): «Inviter deltagerne fra efteråret til foråret» sender
// et link til SPILLET (/spil/{id}), ikke til en liga. Den gule blok sagde
// «Knappen opretter dig, godkender dig og melder dig ind i {liga}
// automatisk» — falsk for et spil-link, og klienten sendte «Liga uden navn»
// som fallback. TEKSTEN FØLGER LINKET (tilmeldingsArt), så de ikke kan
// skilles ad, og linket er bundet til invitationens spil (invitationsFejl).
// ---------------------------------------------------------------------------
describe('tilmeldingsArt — linket afgør, hvad knappen gør', () => {
  const A = 'https://tip.vejleaa.dk';
  it('spil-link, liga-link eller ingen af delene', () => {
    expect(tilmeldingsArt(`${A}/spil/pl2627-foraar`, A)).toBe('spil');
    expect(tilmeldingsArt(`${A}/tilmeld?spil=pl2627-foraar&kode=ABC123`, A)).toBe('liga');
    expect(tilmeldingsArt(`${A}/tilmeld/superliga-2026/ABC123`, A)).toBe('liga');
    expect(tilmeldingsArt(`${A}/tilmeld`, A)).toBe('liga');
    // Hverken-eller: ingen sand tekst at vise → null (afvises af vagten).
    for (const x of [`${A}/spil`, `${A}/spil?x=1`, `${A}/tilmeldx`, `${A}/admin`, `${A}/`, '', null, `${A}.evil.dk/spil/x`]) {
      expect(tilmeldingsArt(x, A)).toBeNull();
    }
  });
});

describe('invitationsHtml — SPIL-link: den gule blok lover kun, hvad linket gør', async () => {
  const { GAMES } = await import('../scripts/games.mjs');
  const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
  const NU = Date.UTC(2026, 11, 28, 12, 0);
  const KICKOFF = Date.UTC(2027, 0, 1, 20, 0);
  const l = ligaProfil(foraar, NU, { foersteKickoffMs: KICKOFF });
  const SPIL_LINK = 'https://tip.vejleaa.dk/spil/pl2627-foraar';
  // leagueName 'Liga uden navn' sendes med VED VILJE: det var klientens
  // fallback, og det må ikke slippe ud i en spil-invitation.
  const html = invitationsHtml({ liga: l, intro: 'Hej', joinLink: SPIL_LINK, leagueName: 'Liga uden navn', spilNavn: 'Premier League 2026/27 — forår' });
  const gul = html.slice(html.indexOf('<tr><td bgcolor="#f7d417"'), html.indexOf('</td></tr>', html.indexOf('<tr><td bgcolor="#f7d417"')));

  it('siger direkte, at modtageren IKKE er med af sig selv — og hvad hun skal gøre', () => {
    expect(gul).toContain('>Din plads venter &mdash; tryk Deltag &#9917;</div>');
    expect(gul).toContain('>Det er et nyt spil, s&aring; du er f&oslash;rst med, n&aring;r du selv melder dig til. Knappen &aring;bner tip.vejleaa.dk: log ind, hvis du bliver bedt om det, og tryk <b>Deltag</b> ved <b>Premier League 2026/27 — forår</b>. Har du glemt din adgangskode, kan du f&aring; en ny p&aring; login-siden. Er din liga fra efter&aring;ret valgt, kommer du med i den, n&aring;r du melder dig til. Dukker den ikke op, mangler ligaens ejer endnu &mdash; s&aring; rusk i ejeren.</div>');
    expect(gul).toContain(`href="${SPIL_LINK}"`);
    expect(gul).toContain('>&Aring;bn spillet &rarr;</a>');
    expect(gul).toContain(`Kopi&eacute;r linket: ${SPIL_LINK}`);
  });

  it('det, der IKKE må stå: ét klik, opretter/godkender/melder ind, liganavnet', () => {
    for (const ikke of ['&Eacute;t klik', 'opretter dig', 'godkender dig', 'melder dig ind i', 'Liga uden navn', 'vores liga', 'V&aelig;r med nu', 'automatisk', 'venter den kun']) {
      expect(gul).not.toContain(ikke);
    }
    expect(html).not.toContain('Liga uden navn');
  });

  it('uden liga-kopien (ingen forgaenger) står opfordringen om ligaen IKKE', () => {
    const { forgaenger, ...uden } = foraar;
    expect(forgaenger).toBe('pl2627-efteraar');
    const h = invitationsHtml({ liga: ligaProfil(uden, NU), intro: 'x', joinLink: SPIL_LINK, spilNavn: 'PL forår' });
    expect(h).toContain('tryk <b>Deltag</b> ved <b>PL forår</b>. Har du glemt din adgangskode, kan du f&aring; en ny p&aring; login-siden.</div>');
    expect(h).not.toContain('rusk');
  });

  it('spillets navn escapes — og mangler det, står profilens navn', () => {
    const slem = invitationsHtml({ liga: l, intro: 'x', joinLink: SPIL_LINK, spilNavn: '<img src=x>' });
    expect(slem).toContain('ved <b>&lt;img src=x&gt;</b>');
    expect(slem).not.toContain('<img src=x>');
    const udenNavn = invitationsHtml({ liga: l, intro: 'x', joinLink: SPIL_LINK });
    expect(udenNavn).toContain('ved <b>Premier League</b>.');
  });

  // LIGA-linket er uændret byte for byte — også med spilNavn sendt med, og
  // også for foråret. Den gule blok står ordret; Superligaens hele mail som
  // hash (beregnet på koden FØR ændringen, 72e2a09).
  it('liga-linket: den gule blok er byte for byte den gamle', () => {
    const liga = invitationsHtml({ liga: l, intro: 'x', joinLink: 'https://tip.vejleaa.dk/tilmeld?spil=pl2627-foraar&kode=ABC123', leagueName: 'Familien', spilNavn: 'PL forår' });
    const g = liga.slice(liga.indexOf('<tr><td bgcolor="#f7d417"'), liga.indexOf('</td></tr>', liga.indexOf('<tr><td bgcolor="#f7d417"')));
    expect(g).toBe(`<tr><td bgcolor="#f7d417" style="background:#f7d417;padding:28px 26px;text-align:center;">
    <div style="font-family:Arial,Helvetica,'Segoe UI',sans-serif;font-size:22px;font-weight:bold;color:#12211b;">&Eacute;t klik &mdash; s&aring; er du med &#9917;</div>
    <div style="font-family:Arial,Helvetica,'Segoe UI',sans-serif;font-size:15px;line-height:22px;color:#3a3200;font-weight:bold;padding:8px 0 18px 0;">Knappen opretter dig, godkender dig og melder dig ind i <b>Familien</b> automatisk. Intet at taste, ingen ventetid.</div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>
      <td bgcolor="#0b6e4f" style="background:#0b6e4f;border-radius:10px;">
        <a href="https://tip.vejleaa.dk/tilmeld?spil=pl2627-foraar&amp;kode=ABC123" style="font-family:Arial,Helvetica,'Segoe UI',sans-serif;display:inline-block;padding:14px 30px;color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;">V&aelig;r med nu &rarr;</a>
      </td>
    </tr></table>
    <div style="font-family:Arial,Helvetica,'Segoe UI',sans-serif;font-size:12px;color:#5a4b00;padding:12px 0 0 0;word-break:break-all;">Virker knappen ikke? Kopi&eacute;r linket: https://tip.vejleaa.dk/tilmeld?spil=pl2627-foraar&amp;kode=ABC123</div>
  `);
    const h = (x) => createHash('sha256').update(x).digest('hex');
    expect(h(invitationsHtml({ intro: 'Hej\nalle', joinLink: 'https://tip.vejleaa.dk/tilmeld/superliga-2026/ABC123', leagueName: 'Kontorligaen' })))
      .toBe('e593f507f2c9a423efbf597e760739c52087029205485c22318b58a4c6a22801');
  });
});

describe('invitationsFejl — et spil-link er bundet til invitationens spil', () => {
  const A = 'https://tip.vejleaa.dk';
  const ok = { template: 'invitation', joinLink: `${A}/spil/pl2627-foraar`, gameId: 'pl2627-foraar' };

  it('godkender præcis spillets eget link', () => {
    expect(invitationsFejl(ok)).toBeNull();
  });

  it('afviser et link til et ANDET spil, et tomt spil og en sti-omvej', () => {
    expect(invitationsFejl({ ...ok, joinLink: `${A}/spil/superliga2627` })).toBe('Linket peger på et andet spil end invitationen.');
    expect(invitationsFejl({ ...ok, joinLink: `${A}/spil/` })).toBe('Linket peger på et andet spil end invitationen.');
    expect(invitationsFejl({ ...ok, joinLink: `${A}/spil/pl2627-foraar/../x` })).toBe('Linket peger på et andet spil end invitationen.');
    expect(invitationsFejl({ ...ok, joinLink: `${A}/spil/pl2627-foraar/` })).toBe('Linket peger på et andet spil end invitationen.');
    expect(invitationsFejl({ ...ok, joinLink: `${A}/spil/pl2627-foraar?x=1` })).toBe('Linket peger på et andet spil end invitationen.');
  });

  // En gammel klient kan sende 'superliga' UDEN gameId — så må spil-
  // bindingen ikke springes over, fordi gameId mangler (QC bør).
  it("'superliga' uden gameId + spil-link → fejl (bindingen springes ikke over)", () => {
    expect(invitationsFejl({ template: 'superliga', joinLink: `${A}/spil/superliga2627`, gameId: '' })).toBe('Et spil-link kræver et valgt spil (gameId).');
    // … men den gamle vej med et liga-link virker som før.
    expect(invitationsFejl({ template: 'superliga', joinLink: `${A}/tilmeld/superliga-2026/ABC123`, gameId: '' })).toBeNull();
  });

  it('et link, der hverken er liga-tilmelding eller spil, afvises (ingen sand tekst at vise)', () => {
    for (const x of [`${A}/spil`, `${A}/admin`, `${A}/tilmeldx`, `${A}/`]) {
      expect(invitationsFejl({ ...ok, joinLink: x })).toBe('Linket skal være en liga-tilmelding (/tilmeld) eller et spil (/spil/…).');
    }
    // De liga-links, gamle og nye klienter sender, går igennem som før.
    expect(invitationsFejl({ ...ok, joinLink: `${A}/tilmeld?spil=pl2627-foraar&kode=ABC123` })).toBeNull();
  });
});
