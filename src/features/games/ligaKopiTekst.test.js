// Løftet om, at ligaerne følger med — kun med evnen (harLigaKopi), og præcist
// som maskineriet gør det (gameLeagues.ligaKopiPlan): kopien kommer, når
// EJEREN er med; medlemmet, når hun selv melder sig til. Samme navn og kode.
import { describe, it, expect } from 'vitest';
import { ligaKopiDeltagTekst, ligaKopiTomTekst } from './ligaKopiTekst';

const FORAAR = { id: 'pl2627-foraar', forgaenger: 'pl2627-efteraar', saesonDel: 'foraar' };

describe('ligaKopiTekst', () => {
  it('Deltag-kortet: ordret — med ejer-betingelsen', () => {
    expect(ligaKopiDeltagTekst(FORAAR)).toBe('Dine ligaer fra efteråret følger med: stod du i en liga dér, kommer du med i den her, når du melder dig til — så snart ligaens ejer også er med. Samme navn og samme kode.');
  });

  it('tom-tilstanden: ordret — og rådet mod dubletter', () => {
    expect(ligaKopiTomTekst(FORAAR)).toBe('Dine ligaer fra efteråret følger med: stod du i en liga dér, dukker den op her, så snart ligaens ejer også er med — samme navn og samme kode. Vent derfor med at oprette en ny liga med de samme venner, til I ved, om ejeren er med — ellers får I to. Er ejeren ikke med, eller har ejeren slettet ligaen, så opret en ny.');
    // Ingen blindgyde: et forbud uden udvej ville lade spilleren vente forgæves.
    expect(ligaKopiTomTekst(FORAAR)).not.toMatch(/Opret derfor ikke/);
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
