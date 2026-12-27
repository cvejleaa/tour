import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import {
  KICKOFF_PROVIDERE, RESULTAT_PROVIDERE, XG_PROVIDERE, KAMPDETALJE_SPIL, LIVE_PROVIDERE, KVOTE_SPIL,
  KORT_FACIT_VINDUE_PROVIDERE, harKortFacitVindue, LIVE_KAMPUR_PROVIDERE, harLiveKampur,
  LIVEUR_PROVIDERE, harLiveUr, FASEKAMP_KILDE_SPIL, faseKampKilde,
  harKickoffSynk, harDagskvote, harXg, harResultatSynk, harKampdetaljer, harLiveStilling, forventerPaamindelser,
} from './spilEvner';
import { GAMES } from '../../../scripts/games.mjs';

// Kampdetalje-evnen spejles mod SERVERENS egen liste og ikke mod games.mjs.
// De andre evner kan nøjes med games.mjs, fordi de er egenskaber ved den
// provider, DER STÅR i sync-feltet. Kampdetalje-kilden står bevidst ikke i
// sync (den seedes ikke ud på dokumentet), så games.mjs ved intet om den —
// og en spejling mod en fil, der ikke kender evnen, ville være en tom vagt.
const require = createRequire(import.meta.url);
const { SYNCED_GAMES, PROVIDERS } = require('../../../functions-platform/syncProviders');

// LEVENDE STILLING: guidens løfte om et rødt DIREKTE. Spejles mod serverens
// PROVIDERS: kun en kilde, der HAR hentLive, må stå i sættet — og hver kilde
// med hentLive skal tages stilling til (en ny kilde, hvis hentLive bare
// svarer null, skal ikke have guidens løfte; så skal testen ændres med vilje).
// KAMPUR (kampuret og sidste målscorer på live-kortet): spejles mod serverens
// markør `kampur: true` på provideren — kun kilder, hvis hentLive sender
// `minut`/`sidsteMaal` (ehf.test.js beviser, at EHF gør).
describe('harLiveKampur', () => {
  it('sættet er præcis de kilder, serveren markerer med kampur', () => {
    const server = Object.entries(PROVIDERS).filter(([, p]) => p.kampur === true).map(([k]) => k).sort();
    expect([...LIVE_KAMPUR_PROVIDERE].sort()).toEqual(server);
    expect([...LIVE_KAMPUR_PROVIDERE]).toEqual(['ehf']);
  });
  it('kun en kilde med kampur OG levende stilling', () => {
    for (const p of LIVE_KAMPUR_PROVIDERE) expect(LIVE_PROVIDERE.has(p)).toBe(true);
    expect(harLiveKampur({ sync: { provider: 'ehf' } })).toBe(true);
    for (const p of ['superliga', 'pulselive', 'highlightly', 'ihf']) expect(harLiveKampur({ sync: { provider: p } })).toBe(false);
    expect(harLiveKampur({})).toBe(false);
    expect(harLiveKampur(null)).toBe(false);
    expect(GAMES.filter((g) => harLiveKampur(g)).map((g) => g.id)).toEqual(['hem2026-damer']);
  });
});

// LIVEUR (fodboldens kampur, game.liveUr): spejles mod serverens markør
// `liveUr: true`. Må ALDRIG overlappe kampur-sættet: en kilde på begge veje
// ville få minuttet skrevet to steder — og kortet læser kun det ene.
describe('harLiveUr', () => {
  it('sættet er præcis de kilder, serveren markerer med liveUr', () => {
    const server = Object.entries(PROVIDERS).filter(([, p]) => p.liveUr === true).map(([k]) => k).sort();
    expect([...LIVEUR_PROVIDERE].sort()).toEqual(server);
    expect([...LIVEUR_PROVIDERE].sort()).toEqual(['pulselive', 'superliga']);
  });
  it('ingen kilde på begge kampur-veje; kun kilder med levende stilling', () => {
    for (const p of LIVEUR_PROVIDERE) {
      expect(LIVE_KAMPUR_PROVIDERE.has(p)).toBe(false);
      expect(LIVE_PROVIDERE.has(p)).toBe(true);
    }
    expect(harLiveUr({ sync: { provider: 'pulselive' } })).toBe(true);
    expect(harLiveUr({ sync: { provider: 'superliga' } })).toBe(true);
    for (const p of ['ehf', 'highlightly', 'ihf']) expect(harLiveUr({ sync: { provider: p } })).toBe(false);
    expect(harLiveUr(null)).toBe(false);
  });
});

describe('harLiveStilling', () => {
  it('sættet er præcis de kilder, serveren har hentLive for', () => {
    const server = Object.entries(PROVIDERS).filter(([, p]) => typeof p.hentLive === 'function').map(([k]) => k).sort();
    expect([...LIVE_PROVIDERE].sort()).toEqual(server);
    // VENDT BEVIDST 3/12 2026: EHF's ticker giver dame-EM live.
    expect([...LIVE_PROVIDERE].sort()).toEqual(['ehf', 'pulselive', 'superliga']);
  });
  it('spil uden kilde eller med en ukendt kilde: nej', () => {
    expect(harLiveStilling({ sync: { provider: 'superliga' } })).toBe(true);
    expect(harLiveStilling({ sync: { provider: 'pulselive' } })).toBe(true);
    expect(harLiveStilling({ sync: { provider: 'ehf' } })).toBe(true);
    // Highlightly har INGEN hentLive — dens kadence kan ikke bære en levende stilling.
    expect(harLiveStilling({ sync: { provider: 'highlightly' } })).toBe(false);
    expect(harLiveStilling({})).toBe(false);
    expect(harLiveStilling({ sync: { provider: 'ihf' } })).toBe(false);
    expect(harLiveStilling(null)).toBe(false);
  });
  it('præcis Superligaen, PL og dame-EM i games.mjs', () => {
    // UDVIDET BEVIDST 27/12 2026: PL-foråret (samme pulselive-feed).
    expect(GAMES.filter((g) => harLiveStilling(g)).map((g) => g.id).sort()).toEqual(['hem2026-damer', 'pl2627-efteraar', 'pl2627-foraar', 'superliga2627']);
  });
});

// HENT NÆSTE FASES KAMPE (📥-panelets «📋 Hent fra …»). Nøglet på SPILLET
// (QC på planen, 10/12 2026): spejles mod serverens fase-katalog — de spil i
// SYNCED_GAMES, hvis provider har et katalog for netop deres id — og mod
// kildens navn på knappen.
describe('faseKampKilde', () => {
  it('mængden er præcis de spil, serveren har et fase-katalog for — med samme kildenavn', () => {
    const server = SYNCED_GAMES
      .filter((g) => typeof PROVIDERS[g.provider]?.hentFaseKampe === 'function' && PROVIDERS[g.provider].faseKatalog?.(g.gameId))
      .map((g) => [g.gameId, PROVIDERS[g.provider].faseKatalog(g.gameId).kilde]);
    expect([...FASEKAMP_KILDE_SPIL].sort()).toEqual(server.sort());
    expect([...FASEKAMP_KILDE_SPIL]).toEqual([['hem2026-damer', 'EHF']]);
  });
  it('gaten sidder på spillet, ikke på provideren — et andet EHF-spil får ingen knap', () => {
    expect(faseKampKilde({ id: 'hem2026-damer', sync: { provider: 'ehf' } })).toBe('EHF');
    expect(faseKampKilde({ id: 'hem2028-herrer', sync: { provider: 'ehf' } })).toBeNull();
    expect(faseKampKilde({ id: 'hvm2027' })).toBeNull();
    expect(faseKampKilde({})).toBeNull();
    expect(faseKampKilde(null)).toBeNull();
    expect(GAMES.filter((g) => faseKampKilde(g)).map((g) => g.id)).toEqual(['hem2026-damer']);
  });
});

describe('harKickoffSynk', () => {
  it('er sand for de kilder, der har en daglig kickoff-synk (pulselive, superliga)', () => {
    expect(harKickoffSynk({ sync: { provider: 'pulselive' } })).toBe(true);
    expect(harKickoffSynk({ sync: { provider: 'superliga' } })).toBe(true);
  });

  it('er falsk for et spil uden synk eller med en kilde uden kickoff-synk', () => {
    expect(harKickoffSynk({})).toBe(false);
    expect(harKickoffSynk({ sync: {} })).toBe(false);
    expect(harKickoffSynk({ sync: { provider: 'en-anden' } })).toBe(false);
    expect(harKickoffSynk(null)).toBe(false);
  });

  it('sættet er præcis de kilder, serveren har hentKickoffs for', () => {
    const server = Object.entries(PROVIDERS).filter(([, p]) => typeof p.hentKickoffs === 'function').map(([k]) => k).sort();
    expect([...KICKOFF_PROVIDERE].sort()).toEqual(server);
    // VENDT BEVIDST 6/12 2026: EHF har fået hentKickoffs (dame-EM, Sverige–
    // Slovakiet). Highlightly har stadig ingen (pulje-deadlinen, QC B1).
    expect([...KICKOFF_PROVIDERE].sort()).toEqual(['ehf', 'pulselive', 'superliga']);
    expect(KICKOFF_PROVIDERE.has('highlightly')).toBe(false);
  });
});

describe('harResultatSynk', () => {
  it('er sand for de implementerede kilder (pulselive, superliga)', () => {
    expect(harResultatSynk({ sync: { provider: 'pulselive' } })).toBe(true);
    expect(harResultatSynk({ sync: { provider: 'superliga' } })).toBe(true);
  });

  // ALLOWLISTE-BEVISET: et spil kan seedes med en provider, serveren endnu
  // ikke har implementeret (games.mjs tillader det udtrykkeligt). En gate på
  // `!!sync.provider` ville vise en knap, hvis kald kun kan fejle med
  // invalid-argument. Muteres allowlisten til en sandheds-gate, bliver
  // 'endnu-ikke-bygget'-linjen rød.
  it('er falsk for et spil uden synk eller med en endnu ikke implementeret provider', () => {
    expect(harResultatSynk({})).toBe(false);
    expect(harResultatSynk({ sync: {} })).toBe(false);
    expect(harResultatSynk({ sync: { provider: 'endnu-ikke-bygget' } })).toBe(false);
    expect(harResultatSynk(null)).toBe(false);
  });

  it('sættet er præcis de implementerede kilder (registret på serveren)', () => {
    expect([...RESULTAT_PROVIDERE].sort()).toEqual(Object.keys(PROVIDERS).sort());
    expect([...RESULTAT_PROVIDERE].sort()).toEqual(['ehf', 'highlightly', 'pulselive', 'superliga']);
  });
});

describe('XG_PROVIDERE', () => {
  it('indeholder præcis de kilder, serveren har hentXg for', () => {
    // Søskende-evnerne har den samme test. Uden den kunne en tredje kilde
    // føjes til sættet UDEN at serveren har hentXg — og så ville guiden
    // forklare et tal, spillet aldrig får. Sættet er kun korrekt i dag, fordi
    // begge nuværende providere tilfældigvis har metoden; intet binder dem.
    expect([...XG_PROVIDERE].sort()).toEqual(['pulselive', 'superliga']);
  });

  it('en ukendt kilde har ikke evnen', () => {
    expect(harXg({ sync: { provider: 'noget-andet' } })).toBe(false);
    expect(harXg({})).toBe(false);
    expect(harXg(null)).toBe(false);
  });
});

// SPEJLINGS-TRIPWIRE mod den levende spilliste: serverens synk (og dermed
// knappernes berettigelse) afgøres af games.mjs' sync-felt. Får et spil en
// provider — eller mister et den — skal dette billede ændre sig, og testen
// tvinger allowlisterne til at blive taget stilling til i samme PR (spejler
// syncProviders.test.js' games.mjs⇄SYNCED_GAMES-tripwire på klientsiden).
describe('harKampdetaljer', () => {
  it('er sand for spillene med livescore-kortlægning', () => {
    expect(harKampdetaljer({ id: 'superliga2627' })).toBe(true);
    expect(harKampdetaljer({ id: 'pl2627-efteraar' })).toBe(true);
    // UDVIDET BEVIDST 27/12 2026: PL-foråret har livescore-kortlægningen
    // (SYNCED_GAMES) — samme feed som efteråret.
    expect(harKampdetaljer({ id: 'pl2627-foraar' })).toBe(true);
  });

  it('gates på SPILLET, ikke på provideren', () => {
    // Dét, testen findes for. Et fremtidigt spil med samme facit-kilde, men
    // uden livescore-kortlægning, må IKKE arve knap og hjælpetekst — det er
    // puljeLockRound-fejlen, hvor en gate testede en nabo-egenskab.
    expect(harKampdetaljer({ id: 'pl2728-foraar', sync: { provider: 'pulselive' } })).toBe(false);
    expect(harKampdetaljer({ id: 'sl2728', sync: { provider: 'superliga' } })).toBe(false);
  });

  it('er falsk uden id', () => {
    expect(harKampdetaljer({})).toBe(false);
    expect(harKampdetaljer(null)).toBe(false);
    expect(harKampdetaljer(undefined)).toBe(false);
  });
});

// SPEJLINGS-TRIPWIRE mod serverens SYNCED_GAMES. Får et spil
// livescore-kortlægning — eller mister et den — skal begge sider ændres i
// SAMME PR, ellers får fladen en knap, hvis kald kun kan fejle, eller
// serveren en synk, ingen kan starte og ingen kan se fejle.
describe('spejling mod functions-platform/syncProviders.js', () => {
  it('KAMPDETALJE_SPIL er præcis de spil, serveren har en livescore-konfiguration for', () => {
    const server = SYNCED_GAMES.filter((g) => g.livescore).map((g) => g.gameId).sort();
    expect([...KAMPDETALJE_SPIL].sort()).toEqual(server);
  });

  // VENDT BEVIDST 3/12 2026: dame-EM skiftede til EHF, som ingen kvote har.
  it('KVOTE_SPIL er præcis de spil, serveren kvote-vagter (SYNCED_GAMES[].kvote) — i dag ingen', () => {
    const server = SYNCED_GAMES.filter((g) => g.kvote).map((g) => g.gameId).sort();
    expect([...KVOTE_SPIL].sort()).toEqual(server);
    expect(server).toEqual([]);
    expect(harDagskvote({ id: 'hem2026-damer' })).toBe(false);
    // Ligaerne har ingen kvote — deres ⬇️-tekst må ikke tale om opslag.
    expect(harDagskvote({ id: 'superliga2627', sync: { provider: 'superliga' } })).toBe(false);
    expect(harDagskvote(null)).toBe(false);
  });

  it('hvert spil i KAMPDETALJE_SPIL findes overhovedet i games.mjs', () => {
    // Ellers gater fladen på et id, der ikke er noget spil — evnen ville være
    // usynlig uden at nogen test blev rød.
    for (const id of KAMPDETALJE_SPIL) {
      expect(GAMES.some((g) => g.id === id), id).toBe(true);
    }
  });
});

describe('harKortFacitVindue', () => {
  it('præcis håndboldkilderne, hvis synk kun kigger tre døgn tilbage — og kun kilder med resultat-synk', () => {
    expect([...KORT_FACIT_VINDUE_PROVIDERE].sort()).toEqual(['ehf', 'highlightly']);
    for (const p of KORT_FACIT_VINDUE_PROVIDERE) expect(RESULTAT_PROVIDERE.has(p), p).toBe(true);
    // Ligaerne gennemgår hele sæsonen hver time — deres ⬇️-tekst må ikke sige «tre døgn».
    expect(harKortFacitVindue({ sync: { provider: 'superliga' } })).toBe(false);
    expect(harKortFacitVindue({ sync: { provider: 'pulselive' } })).toBe(false);
    expect(harKortFacitVindue(null)).toBe(false);
  });
});

describe('spejling mod scripts/games.mjs', () => {
  // VENDT BEVIDST 3/12 2026: dame-EM har fået Highlightly.
  it('Superligaen, PL og dame-EM har resultat-synk (og dermed ⬇️-knappen)', () => {
    const med = GAMES.filter((g) => harResultatSynk(g)).map((g) => g.id).sort();
    // UDVIDET BEVIDST 27/12 2026: PL-foråret.
    expect(med).toEqual(['hem2026-damer', 'pl2627-efteraar', 'pl2627-foraar', 'superliga2627']);
  });

  // VENDT BEVIDST 6/12 2026: dame-EM har fået kickoff-synk fra EHF.
  it('Superligaen, PL og dame-EM har kickoff-synk (og dermed 🗓️-knappen + Drift-kort)', () => {
    const med = GAMES.filter((g) => harKickoffSynk(g)).map((g) => g.id).sort();
    // UDVIDET BEVIDST 27/12 2026: PL-foråret — 🗓️-knappen er SELVE vejen til
    // forårets kamptider (seedKickoffs må ikke bruges, docs/drift.md).
    expect(med).toEqual(['hem2026-damer', 'pl2627-efteraar', 'pl2627-foraar', 'superliga2627']);
  });

  // ...men INGEN af de øvrige kilde-evner: EHF-provideren har ingen xG, og
  // håndbold har ingen livescore-kortlægning.
  // VENDT BEVIDST 3/12 2026: live er med (EHF's ticker).
  // VENDT BEVIDST 6/12 2026: kickoff-synk er med (EHF's ticker).
  it('dame-EM har resultat-synk, live, kickoff-synk og det korte facit-vindue — ikke xG eller kampdetaljer', () => {
    const em = GAMES.find((g) => g.id === 'hem2026-damer');
    expect(harResultatSynk(em)).toBe(true);
    expect(harLiveStilling(em)).toBe(true);
    expect(harKortFacitVindue(em)).toBe(true);
    expect(harKickoffSynk(em)).toBe(true);
    for (const evne of [harXg, harKampdetaljer]) {
      expect(evne(em), evne.name).toBe(false);
    }
  });

  it('præcis Superligaen og PL har xG (og dermed guidens målchance-afsnit)', () => {
    // Uden denne kunne en fremtidig kilde med resultat-synk, men UDEN hentXg,
    // få en guide-sektion, ingen kamp nogensinde udfylder — en regelbog om et
    // tal, spillet aldrig får. hentXg er VALGFRI i provider-kontrakten, modsat
    // hentFaerdige, så de tre allowlister kan lovligt divergere. Netop derfor
    // skal hver af dem tages stilling til i den PR, der ændrer dem.
    const med = GAMES.filter((g) => harXg(g)).map((g) => g.id).sort();
    // UDVIDET BEVIDST 27/12 2026: PL-foråret.
    expect(med).toEqual(['pl2627-efteraar', 'pl2627-foraar', 'superliga2627']);
  });

  // FRAVÆRS-ASSERTION MED VILJE (D6). Håndbold-VM har endnu ingen kilde
  // (planens D8): ingen af kilde-evnerne, og dermed hverken ⬇️-, 🗓️- eller
  // ⚽-knap, kildens Drift-kort eller guidens xG-/DIREKTE-afsnit. Når D8 giver
  // spillet `sync`, SKAL denne vendes — evnerne følger provideren, ikke sporten.
  // Påmindelser afhænger ikke af en kilde: dem forventer spillet allerede.
  it('Håndbold-VM har ingen kilde-evner endnu — men forventer påmindelser', () => {
    const hvm = GAMES.find((g) => g.id === 'hvm2027');
    expect(hvm).toBeTruthy();
    for (const evne of [harResultatSynk, harKickoffSynk, harXg, harLiveStilling, harKampdetaljer]) {
      expect(evne(hvm), evne.name).toBe(false);
    }
    // Heller ingen «📋 Hent fra …» i 📥-panelet: kampene tastes i hånden.
    expect(faseKampKilde(hvm)).toBeNull();
    expect(forventerPaamindelser(hvm)).toBe(true);
  });
});
