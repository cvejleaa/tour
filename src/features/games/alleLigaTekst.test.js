// Teksterne om ligaen for alle — ordret, og det der IKKE må stå. Løftet skal
// være præcis det, reglerne gør (Security/QC): tips ses efter kickoff, også de
// tidligere; at forlade ligaen kan ikke gøre set uset. ALDRIG «ingen kan se».
import { describe, it, expect } from 'vitest';
import {
  ALLE_LIGA_KNAP, alleLigaDeltagTekst, alleLigaForladtTekst, alleLigaTomTekst,
  alleLigaKortTekst, alleLigaForladTekst,
} from './alleLigaTekst';

const LIVE = { id: 'sl', status: 'live' };
const ALLE_TEKSTER = () => [
  alleLigaDeltagTekst(LIVE), alleLigaForladtTekst(LIVE), alleLigaTomTekst(LIVE),
  alleLigaKortTekst(), alleLigaForladTekst(), ALLE_LIGA_KNAP,
];

describe('alleLigaTekst', () => {
  it('knappen', () => {
    expect(ALLE_LIGA_KNAP).toBe('Meld mig ind i «Alle i spillet»');
  });

  it('deltag-løftet ordret: navn, point og tips på startede kampe — begge veje, og at man kan forlade', () => {
    expect(alleLigaDeltagTekst(LIVE)).toBe(
      'Du kommer automatisk med i «Alle i spillet», ligaen med alle i spillet. Alle dér kan se dit navn, dine point og dine tips på kampe, der er gået i gang — og du kan se deres. Du kan forlade ligaen, når du vil, og stadig være med i spillet og dine andre ligaer.',
    );
  });

  it('forladt- og tom-teksten ordret — begge peger på vejen ind igen', () => {
    expect(alleLigaForladtTekst(LIVE)).toBe('Det gælder også «Alle i spillet»: når du er tilbage, melder du dig ind igen med knappen på Ligaer-fanen.');
    expect(alleLigaTomTekst(LIVE)).toBe('Du er ikke med i «Alle i spillet», ligaen med alle i spillet. Meld dig ind med knappen, så ser du hele feltet — og de ser dig.');
  });

  it('forlad-dialogen siger, at det sete ikke kan gøres uset', () => {
    expect(alleLigaForladTekst()).toContain('Det, de andre allerede har set, kan ikke gøres uset.');
    expect(alleLigaForladTekst().startsWith('Forlad «Alle i spillet»?\n\n')).toBe(true);
  });

  it('INGEN tekst lover usynlighed, og ingen lover at tips FØR kickoff ses', () => {
    for (const t of ALLE_TEKSTER()) {
      expect(t).not.toMatch(/ingen kan se/i);
      expect(t).not.toMatch(/før kampen|inden kickoff|før kickoff/i);
    }
  });

  it('evne-teksterne er null uden evnen: afsluttet spil, intet spil, ikke et objekt', () => {
    for (const g of [{ id: 'x', status: 'finished' }, null, undefined, 'sl', []]) {
      expect(alleLigaDeltagTekst(g)).toBeNull();
      expect(alleLigaForladtTekst(g)).toBeNull();
      expect(alleLigaTomTekst(g)).toBeNull();
    }
    // Et kommende spil har evnen.
    expect(alleLigaDeltagTekst({ id: 'x', status: 'upcoming' })).not.toBeNull();
  });
});
