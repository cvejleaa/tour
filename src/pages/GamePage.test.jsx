// Hvilke faner et spil har.
//
// FANEN VAR DEN FORKERTE PÅSTAND. `pulje`-feltet blev lagt på spil-dokumentet
// med kommentaren "mangler feltet, har spillet ingen pulje-fane" — men ingen
// kode læste feltet. Fanen blev valgt på spiltype alene, så et Premier
// League-spil fik en pulje-fane med tolv DANSKE hold og en Gem-knap, der altid
// fejlede: firestore.rules kræver en puljeLockAt, som aldrig sættes på et spil
// uden pulje.
//
// Testen her findes for, at feltet bærer sin egen begrundelse.
import { describe, it, expect } from 'vitest';
import { faneVises, GAME_TABS } from './GamePage.jsx';
import { harGrupper } from '../lib/grupper';
import { GAMES } from '../../scripts/games.mjs';
import { HVM27G, GRUPPER } from '../test/hvm2027Grupper';

const FODBOLD_MED_PULJE = { type: 'football', pulje: { poolSize: 6 } };
const FODBOLD_UDEN_PULJE = { type: 'football' };
const CYKEL = { type: 'cycling' };

const pulje = { key: 'pulje', football: true, kraever: 'pulje' };
const tabel = { key: 'tabel', football: true };
const tip = { key: 'tip' };

describe('faneVises', () => {
  it('viser pulje-fanen på et spil MED pulje', () => {
    expect(faneVises(pulje, FODBOLD_MED_PULJE)).toBe(true);
  });

  // Kernen. Uden denne gate ser en Premier League-spiller danske hold.
  it('skjuler pulje-fanen på et fodboldspil UDEN pulje', () => {
    expect(faneVises(pulje, FODBOLD_UDEN_PULJE)).toBe(false);
  });

  it('skjuler fodbold-faner på et cykelspil', () => {
    expect(faneVises(pulje, CYKEL)).toBe(false);
    expect(faneVises(tabel, CYKEL)).toBe(false);
  });

  // PL-FORÅRET: 🏁 Sluttabellen er en pulje — fanen skal vises (med den
  // RIGTIGE fane-definition fra GAME_TABS, ikke testens kopi), og ⚽ Tabel,
  // når standings er skrevet.
  it('PL-foråret: pulje-fanen vises, og Tabel-fanen, når stillingen findes', () => {
    const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
    const rigtigPulje = GAME_TABS.find((t) => t.key === 'pulje');
    expect(faneVises(rigtigPulje, foraar)).toBe(true);
    const rigtigTabel = GAME_TABS.find((t) => t.key === 'tabel');
    expect(faneVises(rigtigTabel, { ...foraar, standings: [{ rank: 1, teamName: 'Arsenal', played: 19 }] })).toBe(true);
  });

  it('viser faner uden krav på alle spil', () => {
    for (const g of [FODBOLD_MED_PULJE, FODBOLD_UDEN_PULJE, CYKEL]) {
      expect(faneVises(tip, g)).toBe(true);
    }
  });

  // `kraever` peger på et felts TILSTEDEVÆRELSE, ikke på en boolean. En tom
  // blok er stadig en pulje; et manglende felt er ikke.
  it('læser tilstedeværelse, ikke sandhedsværdi', () => {
    expect(faneVises(pulje, { type: 'football', pulje: {} })).toBe(true);
    expect(faneVises(pulje, { type: 'football', pulje: null })).toBe(false);
  });

  // Et spil, der endnu ikke er indlæst, må ikke få faner tilbudt — så ville
  // fanerækken hoppe, når dokumentet lander.
  it('viser ingen spil-specifik fane uden et spil', () => {
    expect(faneVises(pulje, null)).toBe(false);
    expect(faneVises(tabel, undefined)).toBe(false);
  });

  // Tabel-fanen kræver, at serveren HAR skrevet en stilling. Uden gaten viste
  // Premier League-spillet (ingen synk endnu) en fane, der lovede en tabel og
  // leverede en tom side. Testes mod de RIGTIGE fane-definitioner — en lokal
  // kopi ville forblive grøn, hvis `kraever: 'standings'` blev fjernet.
  describe('tabel-fanen gates på standings', () => {
    const rigtigTabel = GAME_TABS.find((t) => t.key === 'tabel');

    it('skjules i et fodboldspil uden standings', () => {
      expect(faneVises(rigtigTabel, { type: 'football' })).toBe(false);
    });

    it('vises, når serveren har skrevet standings', () => {
      expect(faneVises(rigtigTabel, { type: 'football', standings: [{ rank: 1 }] })).toBe(true);
    });

    // Og pulje-gaten skal stå i den RIGTIGE konfiguration, ikke kun i denne
    // fils lokale kopi.
    it('pulje-fanens kraever står i konfigurationen', () => {
      expect(GAME_TABS.find((t) => t.key === 'pulje')?.kraever).toBe('pulje');
    });
  });

  // 📊 Grupper gates på EVNEN harGrupper — ikke på feltet. Testes mod den
  // RIGTIGE post i GAME_TABS, så en fjernet `evne` bliver rød her.
  describe('grupper-fanen gates på evnen harGrupper', () => {
    const rigtig = GAME_TABS.find((t) => t.key === 'grupper');

    it('etiketten er præcis «📊 Grupper» og evnen er harGrupper', () => {
      expect(rigtig.label).toBe('📊 Grupper');
      expect(rigtig.label).not.toMatch(/⚽|pulje/i);
      expect(rigtig.evne).toBe(harGrupper);
      expect(rigtig.football).toBe(true);
    });

    it('vises for håndbold-VM med gyldige grupper', () => {
      expect(faneVises(rigtig, HVM27G)).toBe(true);
    });

    it('skjules uden grupper, med ugyldige grupper og i Superligaen/PL', () => {
      const uden = { ...HVM27G, grupper: undefined };
      expect(faneVises(rigtig, uden)).toBe(false);
      // Forkert fasenavn: feltet FINDES, men er ugyldigt — et `kraever` ville vise fanen.
      const forkert = { ...HVM27G, grupper: { ...GRUPPER, faser: [GRUPPER.faser[0], { ...GRUPPER.faser[1], fase: 'Hovedrunden' }] } };
      expect(forkert.grupper).toBeTruthy();
      expect(faneVises(rigtig, forkert)).toBe(false);
      for (const id of ['superliga2627', 'pl2627-efteraar', 'pl2627-foraar']) {
        expect(faneVises(rigtig, GAMES.find((g) => g.id === id)), id).toBe(false);
      }
    });

    it('står lige efter ⚽ Tabel', () => {
      const i = GAME_TABS.findIndex((t) => t.key === 'tabel');
      expect(GAME_TABS[i + 1].key).toBe('grupper');
    });
  });
});

