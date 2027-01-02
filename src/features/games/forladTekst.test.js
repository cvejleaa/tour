import { describe, it, expect } from 'vitest';
import { forladBekraeftelse, forladPointAdvarsel } from './forladTekst';
import { HAANDBOLD_SPIL } from '../../test/faseKalender';

const spil = { id: 'sl', name: 'Superligaen 2026/27' };

describe('forladBekraeftelse — første dialog', () => {
  it('nævner spillet og siger præcis hvad der sker: stilling, ligaer, kommende tips væk — spillede tips bliver', () => {
    const t = forladBekraeftelse(spil);
    expect(t).toContain('Forlad "Superligaen 2026/27"?');
    expect(t).toContain('forsvinder fra stillingen og dine ligaer');
    expect(t).toContain('tips på kommende kampe slettes');
    expect(t).toContain('allerede er spillet, bliver stående');
    // Må IKKE love en sletning, serveren ikke udfører (arkiv-modellen).
    expect(t).not.toMatch(/point.*slettes|slettes.*point/i);
  });
});

describe('forladPointAdvarsel — anden dialog, kun med point', () => {
  it('siger tallet med dansk komma, spillets navn, og at pointene arkiveres — ikke slettes', () => {
    const t = forladPointAdvarsel(spil, 12.5);
    expect(t).toContain('Du står med 12,5 point i Superligaen 2026/27.');
    expect(t).toContain('ingen nye point, mens du er ude');
    expect(t).toContain('kommer du tilbage i sæsonen, får du din stilling igen');
    expect(t).toContain('Vil du forlade spillet?');
    expect(t).not.toContain('12.5');
    expect(t).not.toMatch(/kan ikke tildeles igen/);
  });

  // En turnering har ingen sæson (QC-klient 2, del 3): løftet skal sige
  // turneringens ord — og Superligaens tekst ovenfor er uændret.
  it('i en turnering med fasekalender: «kommer du tilbage i turneringen»', () => {
    const t = forladPointAdvarsel(HAANDBOLD_SPIL, 12.5);
    expect(t).toContain('kommer du tilbage i turneringen, får du din stilling igen — men ikke tips, du er gået glip af imens.');
    expect(t).not.toMatch(/sæson/);
  });

  it('hele point skrives uden decimal', () => {
    expect(forladPointAdvarsel(spil, 7)).toContain('Du står med 7 point');
  });
});

// LIGAEN FOR ALLE: forladSpil melder én ud af den også, og en tilbagevenden
// melder IKKE ind af sig selv (D1). Sætningen står kun med evnen.
describe('forladBekraeftelse — ligaen for alle', () => {
  const SÆTNING = ' Det gælder også «Alle i spillet» — vender du tilbage, melder du dig selv ind igen på Ligaer-fanen.';
  it('med evnen: sætningen ordret, til sidst', () => {
    const t = forladBekraeftelse({ ...spil, status: 'live' });
    expect(t.endsWith(`bliver stående.${SÆTNING}`)).toBe(true);
    // Løfter aldrig automatisk genindmelding.
    expect(t).not.toMatch(/automatisk|af sig selv/);
  });
  it('afsluttet spil: ingen sætning', () => {
    const t = forladBekraeftelse({ ...spil, status: 'finished' });
    expect(t).not.toContain('Alle i spillet');
    expect(t.endsWith('bliver stående.')).toBe(true);
  });
});

