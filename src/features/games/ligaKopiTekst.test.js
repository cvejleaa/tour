// Løftet om, at ligaerne følger med — kun med evnen (harLigaKopi), og præcist
// som maskineriet gør det (gameLeagues.ligaKopiPlan): kopien kommer, når
// EJEREN er med; medlemmet, når hun selv melder sig til. Samme navn og kode.
import { describe, it, expect } from 'vitest';
import { ligaKopiDeltagTekst, ligaKopiTomTekst } from './ligaKopiTekst';

const FORAAR = { id: 'pl2627-foraar', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };

describe('ligaKopiTekst', () => {
  // VENDT BEVIDST (28/12): admin VÆLGER ligaerne. «Dine ligaer … følger med»
  // var usandt for en fravalgt liga; teksten nævner nu den, der vælger.
  it('Deltag-kortet: ordret — med valget og ejer-betingelsen', () => {
    expect(ligaKopiDeltagTekst(FORAAR)).toBe('En administrator vælger, hvilke af ligaerne fra efteråret der følger med. Er din liga valgt, kommer du med i den her, når du melder dig til — så snart ligaens ejer også er med. Samme navn og samme kode.');
  });

  it('tom-tilstanden: ordret — rådet mod dubletter peger på ejeren OG en administrator', () => {
    expect(ligaKopiTomTekst(FORAAR)).toBe('En administrator vælger, hvilke af ligaerne fra efteråret der følger med. Er jeres liga valgt, dukker den op her, så snart ligaens ejer også er med — samme navn og samme kode. Mangler jeres, så spørg ligaens ejer eller en administrator, før I opretter en ny — ellers får I to.');
    // Ingen blindgyde: et forbud uden udvej ville lade spilleren vente forgæves.
    expect(ligaKopiTomTekst(FORAAR)).not.toMatch(/Opret derfor ikke/);
  });

  it('det UBETINGEDE løfte og «vent» står ikke længere — en fravalgt liga kommer aldrig', () => {
    for (const t of [ligaKopiDeltagTekst(FORAAR), ligaKopiTomTekst(FORAAR)]) {
      expect(t).not.toMatch(/Dine ligaer fra .* følger med/);
      expect(t).not.toMatch(/Vent derfor med at oprette|vent med/i);
      expect(t).toContain('En administrator vælger');
    }
    // «spørg ejeren» alene peger på en, der ikke kan se valget (QC).
    expect(ligaKopiTomTekst(FORAAR)).not.toMatch(/spørg ejeren,/);
  });

  it('uden evnen: ingen tekst — også når saesonDel er forår (gaten er forgaenger, ikke sæsonen)', () => {
    for (const g of [{ id: 'pl2627-efteraar', saesonDel: 'efteraar' }, { saesonDel: 'foraar' }, { forgaenger: '' }, null, undefined]) {
      expect(ligaKopiDeltagTekst(g), JSON.stringify(g)).toBeNull();
      expect(ligaKopiTomTekst(g), JSON.stringify(g)).toBeNull();
    }
  });

  it('et andet spil med forgænger siger ikke «efteråret»', () => {
    const t = ligaKopiDeltagTekst({ forgaenger: 'x' });
    expect(t).toContain('fra det forrige spil');
    expect(t).not.toContain('efteråret');
  });

  it('det, der IKKE må loves: ny kode, alle, automatisk tilmelding til spillet', () => {
    for (const t of [ligaKopiDeltagTekst(FORAAR), ligaKopiTomTekst(FORAAR)]) {
      expect(t).not.toMatch(/ny (invitations)?kode|alle dine ligaer|automatisk tilmeldt|meldt til spillet/i);
    }
  });
});
