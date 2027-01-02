import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import FootballHelp from './FootballHelp';
import TipsHistorik from './TipsHistorik';
import { buildTipsHistory } from './tipsHistory';
import { groupByRound, LOEB_MIN } from './footballRounds';
import { RUBRIKKER } from './PointOpdeling';
import { COMBI, ODDS, TRAEF_BONUS, SPORT_PROFILER } from '../../../lib/superligaScoring';
import { medProeveSport, PROEVE } from '../../../test/proeveSport';
import { createHash } from 'node:crypto';
import { GAMES } from '../../../../scripts/games.mjs';

// Guiden får SPILLET og må kun beskrive de faner, spillet har. Uden gaten
// forklarede den pulje-tippet og Superligaens tabel-deling i Premier
// League-spillet.
describe('FootballHelp følger spillet', () => {
  const medSpil = (game) => render(
    <MemoryRouter initialEntries={['/spil/x?fane=hjaelp']}>
      <Routes>
        <Route path="/spil/:gameId" element={<FootballHelp game={game} />} />
      </Routes>
    </MemoryRouter>,
  );

  // Afsnittet om kampdetaljer er gatet på EVNEN (harKampdetaljer), som er
  // nøglet på spil-id. Min første udgave af denne assertion lå i et test-spil
  // uden evnen, og den fejlede — hvilket er den rigtige måde at opdage, at en
  // gate virker.
  it('forklarer selvmåls-mærkatet i et spil MED kampdetaljer', () => {
    medSpil({ id: 'superliga2627', sync: { provider: 'superliga' } });
    expect(screen.getByRole('heading', { name: /Halvleg, målscorere og tilskuertal/ }))
      .toBeInTheDocument();
    // INDHOLDET: guiden skal sige HVORFOR mærkatet findes — at navnet i
    // parentes er det hold, der FIK målet. Uden den sætning tror læseren, at
    // spilleren hører til dér, og så forklarer guiden ingenting.
    expect(screen.getByText(/selvmål/i)).toBeInTheDocument();
    expect(screen.getByText(/det hold, spilleren/)).toBeInTheDocument();
    // …og den gamle, forkerte forklaring må ikke stå tilbage.
    expect(screen.queryByText(/der FIK målet/)).toBeNull();
  });

  it('nævner ikke selvmål i et spil UDEN kampdetaljer', () => {
    // Regelbogen må ikke forklare noget, spillet aldrig får.
    medSpil({ id: 'et-andet-spil', sync: { provider: 'superliga' } });
    expect(screen.queryByText(/selvmål/i)).toBeNull();
  });

  it('forklarer pulje-tippet og tabel-delingen i et spil MED pulje', () => {
    const { container } = medSpil({ pulje: { poolSize: 6 }, standings: [{ rank: 1 }] });
    expect(container.textContent).toContain('Bonus: pulje-tip');
    // Rundeforløbets pulje-linje skal OGSÅ bevises positivt — mutationen
    // "gaten altid false" overlevede, da kun den negative retning var dækket.
    expect(container.textContent).toContain('Afgiv dit');
    // Spilneutral: 'Superliga' er ude af delings-teksten (#8) — delingen og
    // tallene kommer fra konfigurationen.
    expect(container.textContent).toContain('officielle stilling');
    expect(container.textContent).toContain('mesterskabsspil (top 6)');
    expect(container.textContent).toContain('puljebonussen');
    expect(container.textContent).toContain('Følg den officielle');
  });

  // Kernen: guiden i et spil UDEN pulje og UDEN standings (PL i dag) må
  // hverken indeholde ét pulje-begreb eller beskrive/linke Tabel-fanen —
  // fanen er skjult (gated på standings), og "hentet direkte fra ligaen"
  // ville være usandt uden en synk. Positiv OG negativ assertion — kun den
  // nye tekst at tjekke fanger ikke en halv rettelse.
  it('nævner hverken pulje, Superliga-delingen eller Tabel-fanen i et spil uden begge', () => {
    const { container } = medSpil({});
    expect(container.textContent).toContain('Dyst i');
    expect(container.textContent).not.toContain('Bonus: pulje-tip');
    expect(container.textContent).not.toContain('Superliga-stilling');
    expect(container.textContent).not.toContain('mesterskabsspil (top 6)');
    expect(container.textContent).not.toContain('puljebonussen');
    expect(container.textContent).not.toContain('Pulje-tip');
    expect(container.textContent).not.toContain('⚽ Tabel');
    expect(container.textContent).not.toContain('hentet direkte fra ligaen');
  });

  // Fremtidens PL: standings uden pulje → Tabel-fanen findes, og guiden
  // beskriver den — men uden Superliga-delingen.
  it('beskriver Tabel-fanen uden Superliga-deling, når spillet har standings men ingen pulje', () => {
    const { container } = medSpil({ standings: [{ rank: 1 }] });
    expect(container.textContent).toContain('⚽ Tabel');
    expect(container.textContent).toContain('officielle stilling');
    expect(container.textContent).toContain('Følg den officielle');
    expect(container.textContent).not.toContain('Superliga-stilling');
    expect(container.textContent).not.toContain('mesterskabsspil (top 6)');
  });
});

describe('FootballHelp (spil-intern hjælp)', () => {
  it('viser Superliga-mekanikken inkl. hvordan combi-bonus beregnes', () => {
    render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /Sådan forløber en runde/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Point følger oddsene/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Combi-runde-bonus/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Chancen/ })).toBeInTheDocument();
    // Combi-beregningen forklares konkret (ganges sammen + eksempel).
    expect(screen.getByText(/Sådan beregnes den/)).toBeInTheDocument();
    expect(screen.getByText(/1,5 · 2,0 · 3,0/)).toBeInTheDocument();
    // Elo-beregningen forklares også — inkl. hvorfor holdene ikke starter ens
    // og et outsider-slår-favorit-eksempel.
    expect(screen.getByRole('heading', { name: /Elo-tabellen/ })).toBeInTheDocument();
    expect(screen.getByText(/Sådan beregnes Elo/)).toBeInTheDocument();
    expect(screen.getByText(/sidste 3 års resultater/)).toBeInTheDocument();
    expect(screen.getByText(/outsider slår favorit/i)).toBeInTheDocument();
  });

  // Guiden henviser til faner mange steder. Uden en Route ville GameTabLink
  // falde tilbage til ren tekst, og alle henvisningerne ville være grønne og
  // utestede.
  // Hjælpesiden skal blive ved med at passe på appen. Fjernes afsnittet, står
  // der intet sted, at stillingen kommer af sig selv — og så genindlæser folk
  // siden manuelt for at se, om der er sket noget.
  // Gatet på EVNEN harLiveStilling (kilden har hentLive): Superligaens og
  // Premier Leagues kilder har den. Et spil uden kilde får ingen løfte om et
  // DIREKTE, kortet aldrig viser.
  it('forklarer, at stillingen opdaterer sig selv under kampen', () => {
    render(<MemoryRouter><FootballHelp game={{ sync: { provider: 'superliga' } }} /></MemoryRouter>);
    expect(screen.getByText(/Mens kampen spilles/)).toBeInTheDocument();
    expect(screen.getByText(/opdaterer sig selv hvert minut/)).toBeInTheDocument();
    expect(screen.queryByTestId('hjaelp-uden-live')).toBeNull();
  });

  // KAMPURET (3/12 2026): begge ligaers kort viser minuttet (PL: kildens
  // clock; Superligaen: regnet af kildens halvlegs-stempler). Teksten under
  // tallet skal sige det, kortet viser — og ikke det gamle løfte.
  for (const provider of ['pulselive', 'superliga']) {
    it(`${provider}: under tallet står kampens minut — ikke klokkeslættet`, () => {
      render(<MemoryRouter><FootballHelp game={{ sync: { provider } }} /></MemoryRouter>);
      const li = screen.getByText(/Mens kampen spilles/).closest('li');
      expect(li.textContent).toContain('Under tallet står kampens minut, fx 22′ — i tillægstid 45+2′');
      expect(li.textContent).toContain('står klokkeslættet for den seneste i stedet');
      expect(li.textContent).toContain('og i pausen ved pausen');
      expect(li.textContent).toContain('kan halte et minut efter');
      expect(li.textContent).toContain('Har kilden intet brugbart minut, fx under straffesparkene, står klokkeslættet også.');
      expect(li.textContent).not.toMatch(/Under tallet står klokkeslættet/);
      // Fodboldens ur har ingen scorer-linje — dame-EM's tekst må ikke smitte.
      expect(li.textContent).not.toMatch(/kampuret|scoreren|i træk/);
    });
  }
  // Dame-EM fik live 3/12 2026 (EHF's ticker). Kilden er turneringens, ikke
  // en ligas — «ligaens eget system» var forkert for en turnering (QC på planen).
  it('dame-EM (EHF) lover levende stilling — og kalder kilden turneringens, ikke ligaens', () => {
    const em = GAMES.find((g) => g.id === 'hem2026-damer');
    const { container } = render(<MemoryRouter><FootballHelp game={em} /></MemoryRouter>);
    expect(screen.getByText(/Mens kampen spilles/)).toBeInTheDocument();
    expect(screen.queryByTestId('hjaelp-uden-live')).toBeNull();
    expect(container.textContent).toContain('Alt kommer fra turneringens officielle system, så der kan gå et minut eller to');
    expect(container.textContent).not.toContain('ligaens eget system');
  });
  // Kampuret afløser klokkeslættet på dame-EM's kort — guiden følger kortet,
  // og de to tekster må aldrig stå sammen (de ville modsige hinanden).
  it('dame-EM forklarer kampuret og sidste målscorer — ikke klokkeslættet', () => {
    const em = GAMES.find((g) => g.id === 'hem2026-damer');
    const { container } = render(<MemoryRouter><FootballHelp game={em} /></MemoryRouter>);
    const t = container.textContent;
    expect(t).toContain('Under tallet står kampuret: det minut, kampen var nået til ved seneste opdatering (det kan halte et minut efter).');
    expect(t).toContain('Står uret stille, er tiden stoppet, fx ved en timeout.');
    expect(t).toContain('I pausen står der ved pausen.');
    // Ikke et løfte om altid: linjen mangler ved 0–0, og når hændelserne halter (QC).
    // VENDT BEVIDST (løbet, 3/12 2026): sætningen fortsætter nu med løbet, og
    // tallet er kortets egen grænse (LOEB_MIN), ikke en kopi.
    expect(t).toContain(`Når tickeren har nået det seneste mål, står scoreren nedenunder — og har et hold scoret ${LOEB_MIN} eller flere i træk, står løbet der også.`);
    expect(LOEB_MIN).toBe(3);
    expect(t).not.toContain('Nedenunder står, hvem der scorede sidst');
    expect(t).toContain('Holder opdateringerne op med at komme, skifter uret til klokkeslættet for den sidste');
    expect(t).not.toContain('Under tallet står klokkeslættet for seneste opdatering');
  });
  // VENDT BEVIDST (PR #260, 3/12 2026): Superligaen beskrev klokkeslættet;
  // nu har den kampens minut (game.liveUr) — løkken ovenfor dækker teksten.
  // Tilbage står fraværet af dame-EM's scorer-tekst.
  it('Superligaen nævner ingen målscorer eller løb — det er dame-EM\'s kampur', () => {
    const { container } = render(<MemoryRouter><FootballHelp game={{ sync: { provider: 'superliga' } }} /></MemoryRouter>);
    expect(container.textContent).not.toMatch(/kampuret|scorede sidst|scoreren/);
  });
  it('Superligaen kalder stadig kilden ligaens eget system', () => {
    const { container } = render(<MemoryRouter><FootballHelp game={{ sync: { provider: 'superliga' } }} /></MemoryRouter>);
    expect(container.textContent).toContain('Alt kommer fra ligaens eget system, så der kan gå');
    expect(container.textContent).not.toContain('turneringens officielle system');
  });

  it('et spil uden levende stilling lover hverken DIREKTE eller «Slut · afventer facit»', () => {
    const { container } = render(<MemoryRouter><FootballHelp game={{ id: 'uden-kilde' }} /></MemoryRouter>);
    expect(screen.queryByText(/Mens kampen spilles/)).toBeNull();
    expect(container.textContent).not.toMatch(/DIREKTE|Slut · afventer facit|hvert minut/);
    expect(screen.getByTestId('hjaelp-uden-live').textContent)
      .toBe('Når kampen er slut: Stillingen vises ikke undervejs. Når slutresultatet lander på Tip, markeres det rigtige 1X2, og dine point afregnes i samme øjeblik.');
  });

  // Hjælpeteksten og kortet er drevet fra hinanden to gange på to dage: først
  // lovede den, at slutresultatet AFLØSER den levende stilling, og derefter at
  // kortet står uden tal. Begge dele var forkerte, og intet fangede det.
  it('lover det samme om slutfløjt, som kortet faktisk gør', () => {
    render(<MemoryRouter><FootballHelp game={{ sync: { provider: 'pulselive' } }} /></MemoryRouter>);
    expect(screen.getByText(/Slut · afventer facit/)).toBeInTheDocument();
    expect(screen.getByText(/tallet forsvinder ikke/)).toBeInTheDocument();
  });

  // To nye ting kan man ikke gætte sig til: at knappen findes, og at et navn
  // kan klikkes. Står de ikke i hjælpen, findes de i praksis ikke.
  it('fortæller om opdelingen og om at klikke på et navn', () => {
    render(<MemoryRouter><FootballHelp /></MemoryRouter>);
    expect(screen.getByText(/Hvor kommer pointene fra/)).toBeInTheDocument();
    expect(screen.getByText(/Klik på et navn/)).toBeInTheDocument();
  });

  // Regnskabet skiftede skala under et liga-filter med startrunde: det
  // regner nu SOM ligaen, og I alt er stillingens tal. Guiden er en spejlet
  // fil (CLAUDE.md) — og dens Chance-kongen-afsnit skal navngive, hvorfor
  // kortet og kolonnen kan vise to forskellige Chancen-tal.
  it('siger, at regnskabet regner som ligaen — og at Chance-kongen ikke gør', () => {
    const { container } = render(<MemoryRouter><FootballHelp /></MemoryRouter>);
    const tekst = container.textContent;
    expect(tekst).toContain('regner tabellen som ligaen: kun runderne fra startrunden tæller, '
      + 'og puljen kun når ligaen tæller den — så I alt er det samme tal som i stillingen');
    expect(tekst).toContain('Spillets samlede regnskab for en spiller ser du ved at klikke på navnet');
    expect(tekst).toContain('derfor kan tallet afvige fra Chancen-kolonnen i regnskabet, som tæller fra ligaens start');
    // Og den gamle, falske begrundelse må ikke komme tilbage.
    expect(tekst).not.toMatch(/Chancen gemmes ikke runde for runde/);
  });

  // Rubrik-navnene hentes fra RUBRIKKER. Skrives de af, hedder de noget andet
  // på hjælpesiden end på skærmen, næste gang et ord ændres.
  it('bruger de samme rubrik-navne som skærmen', () => {
    const { container } = render(<MemoryRouter><FootballHelp /></MemoryRouter>);
    for (const { navn } of RUBRIKKER) {
      expect(container.textContent).toContain(navn);
    }
  });

  // Man kan nu se en ligakammerats tips for HELE sæsonen i ét klik. Det skal
  // stå i hjælpen — begge veje.
  it('siger, at de andre kan se ens egne tips på samme måde', () => {
    render(<MemoryRouter><FootballHelp /></MemoryRouter>);
    expect(screen.getByText(/de kan se dine på samme måde/)).toBeInTheDocument();
  });

  // Udbetalingstabellen er hele pointen med "et link til en tabel": spilleren
  // skal kunne se, hvad en kupon giver, uden at regne kvadratrødder i hovedet.
  // Tallene REGNES af formlen — testen tjekker dem derfor mod formlen, ikke mod
  // en afskrift. Ændres faktoren, skal tabellen følge med af sig selv.
  it('viser en udbetalingstabel, der er regnet af den rigtige formel', () => {
    render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /Udbetalingstabel/ })).toBeInTheDocument();
    // Produkt 100 → 2 × √100 = 20,0. Produkt 300 er over loftet → 25.
    const raekke = (tekst) => screen.getByText(tekst).closest('tr');
    expect(raekke('100,0')).toHaveTextContent('+20,0');
    expect(raekke('300,0')).toHaveTextContent(`+${COMBI.LOFT}`);
    expect(raekke('300,0')).toHaveTextContent('loft');
    // Og et lille produkt må IKKE give loftet — ellers er tabellen bare pynt.
    expect(raekke('4,0')).toHaveTextContent('+4,0');
    expect(raekke('4,0')).not.toHaveTextContent('loft');
  });

  // Udsatte kampe er den ændring, spillerne bliver spurgt om. Kan hjælpesiden
  // ikke svare, ender spørgsmålet i chatten.
  it('forklarer, hvad der sker med en udsat kamp', () => {
    render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /Når en kamp bliver udsat/ })).toBeInTheDocument();
    expect(screen.getByText(/rundens kampe i samme uge/)).toBeInTheDocument();
    // Det vigtigste for spilleren: point går ikke tabt, kun combi'en venter ikke.
    expect(screen.getByText(/1X2-point præcis som altid/)).toBeInTheDocument();

    // VENDT BEVIDST. Her stod før "1X2-point og Chancen præcis som altid" —
    // testen asserterede altså LØGNEN ordret og ville have forsvaret den mod
    // enhver rettelse. Chancen følger RUNDEN (chanceGruppeKampe grupperer på
    // `round`), så en ⚡ brugt i weekenden er brugt, når rundens udsatte kamp
    // spilles en måned senere. Combi'en skæres pr. uge; Chancen gør ikke.
    //
    // Det var netop den slags, der før først blev opdaget, når en spiller
    // stod i situationen og troede, han havde en chance til gode.
    expect(screen.getByText(/Chancen følger RUNDEN, ikke kuponen/)).toBeInTheDocument();
    expect(screen.getByText(/Har du brugt din ⚡ i weekenden, er den brugt/)).toBeInTheDocument();
  });

  it('lover IKKE, at en udsat kamp giver en ny Chance', () => {
    // Fraværs-assertion på præcis den formulering, der var forkert. Uden den
    // kunne sætningen snige sig tilbage ved en senere omskrivning.
    const { container } = render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(container.textContent).not.toMatch(/Chancen præcis som altid/);
  });

  // Den gamle regel ("alle på nær én, ellers ingenting") stod fem steder. Står
  // den stadig ét sted, lover hjælpesiden noget, serveren ikke udbetaler.
  it('lover ikke længere den gamle 0-eller-1-fejl-regel', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(container.textContent).not.toMatch(/på nær én/);
    expect(container.textContent).not.toMatch(/To eller flere fejl/);
    expect(container.textContent).toMatch(/Hver ramt kamp tæller/);
  });

  it('gør fane-henvisningerne til rigtige links', () => {
    render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link', { name: '👥 Ligaer' })[0])
      .toHaveAttribute('href', '/spil/sl?fane=ligaer');
    expect(screen.getAllByRole('link', { name: '📈 Elo' })[0])
      .toHaveAttribute('href', '/spil/sl?fane=elo');
    // "Navn og hold" hedder profil som fane-nøgle — nem at ramme forkert.
    expect(screen.getAllByRole('link', { name: '🙂 Navn og hold' })[0])
      .toHaveAttribute('href', '/spil/sl?fane=profil');
  });

  // GUIDEN ER SPILLERNES REGELBOG, og den har nu tre gange på tre dage sagt
  // noget andet end koden. Eksempeltallene bindes derfor til FORMLEN, ikke til
  // en afskrift: hardkodes de tilbage til de gamle 2,3/5,5, skal denne test
  // falde. Og teksten må aldrig kunne skrive "plus 0 point", når skruen er nul.
  it('regner eksemplerne af træf-bonussen — og skriver aldrig "plus 0 point"', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/spil/sl?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp />} />
        </Routes>
      </MemoryRouter>,
    );
    const komma = (n) => n.toFixed(1).replace('.', ',');
    expect(container.textContent).toContain(`${komma(1.3 + TRAEF_BONUS)} point`);
    expect(container.textContent).toContain(`${komma(4.5 + TRAEF_BONUS)} point`);
    // Regex, ikke toContain: "plus 0 point" findes også inde i "plus 0,5 point".
    expect(container.textContent).not.toMatch(/plus 0 point/);
    // Loftet SKAL nævnes ved sit navn. Uden det lover teksten ren fairness
    // netop dér, hvor spillet betaler mindre end fair — på de mest
    // usandsynlige udfald. En løsere regex på "6,0" ville ramme et hvilket
    // som helst andet tal i teksten og lyse grønt uden at bevise noget.
    // Loftet er fjernet, så teksten skal sige DET — ikke et tal. Bindes til
    // konstanten: genindføres et loft, skal hjælpen skrives om igen.
    expect(ODDS.MAX).toBeUndefined();
    expect(container.textContent).toContain('ikke længere et loft over oddsene');
    // EN POSITIV ASSERTION ER IKKE NOK. Mutationstesten viste, at man kunne
    // ændre "og ellers uden loft" til "og højst 6,00" — teksten ville så
    // modsige sig selv i to nabosætninger, og alle tests blev grønne, fordi de
    // kun tjekkede, at ÉN sætning var til stede. Nu skal teksten heller ikke
    // sige det modsatte noget sted. (Undtagen om FORTIDEN: "alt over 6,00 blev
    // skåret ned" er hele forklaringen og skal stå.)
    expect(container.textContent).toMatch(/og ellers uden loft/);
    expect(container.textContent).not.toMatch(/og højst \d/);
    expect(container.textContent).not.toMatch(/loft over oddsene på \d/);
    // Combi-loftet er nu det eneste tilbage, og det skal siges — ellers tror
    // en spiller, at intet er begrænset længere.
    expect(container.textContent).toMatch(/eneste sted i spillet, der stadig har et loft/);
    // HVORNÅR oddsene låser er det, en spiller bliver overrasket over: man
    // låser IKKE en kurs ved at tippe tidligt. Uden den sætning fremgår det
    // ingen steder — hverken i guiden eller på tip-fladen.
    expect(container.textContent).toMatch(/låser ikke en kurs|låser altså ikke en kurs/);
    expect(container.textContent).toMatch(/ved kampstart, der gælder/);
  });
});

// Holdsiden er en NY flade, og guiden er det eneste sted, den forklares. En
// test, der kun tjekker at afsnittet blev VIST, beviser ikke hvad der stod —
// derfor assertes der på indholdet OG på det, der ikke må stå.
describe('FootballHelp forklarer holdsiden', () => {
  // Afgrænset til HOLDSIDENS kort. Uden afgrænsningen målte testen hele
  // guiden, og "kampkort" (3 steder) og "dette spil" (4 steder) står også i
  // andre afsnit — så mutationer af netop denne tekst overlevede, fordi
  // ordene blev fundet et andet sted på siden.
  const vis = () => {
    render(
      <MemoryRouter initialEntries={['/spil/x?fane=hjaelp']}>
        <Routes>
          <Route path="/spil/:gameId" element={<FootballHelp game={{ standings: [{ rank: 1 }] }} />} />
        </Routes>
      </MemoryRouter>,
    );
    const overskrift = screen.getByText(/Holdsiden/);
    const kort = overskrift.closest('.card');
    expect(kort, 'Holdsidens afsnit mangler helt i guiden').not.toBeNull();
    return kort.textContent;
  };

  it('siger HVOR man klikker — ellers er fladen uopdagelig', () => {
    const tekst = vis();
    expect(tekst).toContain('Klik på et holdnavn');
    // Kamplisten nederst fører til kampens kort (6/9 2026) — guiden skal sige det.
    expect(tekst).toContain('klik på en række, og du lander på kampens kort på Tip-fanen');
    // Ingen opremsning af målscorere/målchancer her: de er gatede evner med
    // egne afsnit — sætningen må ikke love et tal, et spil aldrig får.
    expect(tekst).not.toMatch(/lander på kampens kort på Tip-fanen med/);
    // Alle fire indgange skal nævnes; en manglende indgang er en flade,
    // brugeren ikke finder.
    expect(tekst).toMatch(/Elo-tabellen/);
    expect(tekst).toMatch(/officielle tabel/);
    expect(tekst).toMatch(/trøjeoversigten/i);
    expect(tekst).toMatch(/kampkort/);
  });

  it('siger at forventningen er VORES model, ikke rigtige odds', () => {
    // Den vigtigste sætning på hele siden: uden den ville en bruger tro, at
    // tallet måler os mod en bookmaker.
    const tekst = vis();
    expect(tekst).toContain('vores egen model');
    expect(tekst).toContain('ikke rigtige');
    expect(tekst).toMatch(/bookmakerodds/);
  });

  it('forklarer HVORFOR et kort kan mangle — ikke bare at det kan', () => {
    const tekst = vis();
    expect(tekst).toMatch(/aldrig været favorit/);
    expect(tekst).toMatch(/nul i nævneren/);
  });

  it('siger DETTE SPIL og lover aldrig hele sæsonen', () => {
    const tekst = vis();
    // HELE sætningen, ikke bare ordene: "dette spil" står også i afsnittets
    // første linje, så en assertion på ordene alene overlevede at forbeholdet
    // blev vendt om til "Tallene gælder sæsonen".
    expect(tekst).toContain('Tallene gælder dette spil — ikke hele sæsonen');
    expect(tekst).toContain('forårets kampe ikke med');
    // Guiden må ikke love tal for en hel sæson: Premier League-spillet er
    // runde 1-18 af 38, og foråret bliver et andet spil.
    expect(tekst).not.toMatch(/hele sæsonen for holdet/);
  });
});

// Guiden forklarer de to markeringer: 🔥 i stillingslisten er FORELØBIG og
// flytter sig, mens runden spilles — pokalen 👑 Rundekongen er ENDELIG og
// tælles først, når runden er helt færdig. Tegnene er nu forskellige (de var
// begge 👑, hvilket Quality Control kaldte en designrisiko), men SELVE
// forskellen bæres stadig af teksten, og så skal teksten være dækket.
//
// Test Manager beviste hullet: hele afsnittet kunne slettes, OG teksten kunne
// byttes til den stik modsatte påstand ("kronen er endelig og flytter sig
// ikke"), uden at en eneste af guidens 19 tests blev røde. Der asserteres
// derfor på INDHOLDET, ikke på at der stod noget.
describe('guiden forklarer 🔥 mod 👑 — foreløbig mod endelig', () => {
  const guide = () => render(
    <MemoryRouter initialEntries={['/spil/x?fane=hjaelp']}>
      <Routes>
        <Route path="/spil/:gameId" element={<FootballHelp game={{ id: 'x', type: 'football' }} />} />
      </Routes>
    </MemoryRouter>,
  );

  it('siger at rundens point er LEVENDE og kan skifte, indtil runden er spillet', () => {
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/levende/i);
    expect(afsnit.textContent).toMatch(/kan skifte, indtil den sidste kamp er spillet/i);
  });

  it('siger at ilden i listen er FORELØBIG og kronen ENDELIG — de må ikke byttes om', () => {
    guide();
    const rundekongen = screen.getByText(/Rundekongen/).closest('li');
    expect(rundekongen.textContent).toMatch(/🔥 i listen: den er\s*foreløbig/i);
    expect(rundekongen.textContent).toMatch(/kronen her er\s*endelig/i);
    // Det, der IKKE må stå: at ilden ikke flytter sig, eller at den er endelig.
    expect(rundekongen.textContent).not.toMatch(/🔥 i listen: den er\s*endelig/i);
  });

  it('forklarer at uafgjort deles, og at ingen krone gives når hele feltet tabte', () => {
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/står to lige, brænder det hos dem begge/i);
    expect(afsnit.textContent).toMatch(/Har hele feltet tabt runden, er der ingen ild/i);
  });

  it('siger at PILEN måler samme runde som tallet', () => {
    // Uden den sætning står to tal side om side uden at nogen siger, at de
    // dækker samme periode — og det var netop dét, ejeren snublede over,
    // dengang pilen målte mod et flere runder gammelt øjebliksbillede.
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/Pilen.*i listen måler den samme\s*runde/is);
    expect(afsnit.textContent).toMatch(/hvad runden har gjort ved din placering/i);
    // Podiet viser ALDRIG pile. Uden den sætning lover teksten, at fravær af
    // pil betyder "du holdt din plads" — falsk for nr. 2 og 3, der bytter.
    expect(afsnit.textContent).toMatch(/De tre på podiet har ingen pil/i);
    // Og den må ikke love mere, end koden regner: point, der lander i en ANDEN
    // rundes nøgle (en udsat kamp fra en tidligere runde), sidder i begge
    // totaler og er usynlige for pilen. Derfor ikke "siden runden begyndte".
    expect(afsnit.textContent).not.toMatch(/siden runden begyndte/i);
  });

  it('fortæller om knappen Runde N — hvad den sorterer efter, og at den ikke viser tidligere runder', () => {
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/knappen Runde N over podiet/);
    expect(afsnit.textContent).toMatch(/sorteret efter rundens point/);
    expect(afsnit.textContent).toMatch(/placering og point fra Samlet/);
    expect(afsnit.textContent).toMatch(/hverken pil eller 🔥/);
    expect(afsnit.textContent).toMatch(/Samlet bringer dig tilbage/);
    // Den lover ikke mere, end knappen kan: kun den igangværende runde.
    expect(afsnit.textContent).not.toMatch(/tidligere runder|ældre runder|vælge en runde/i);
    // Tallet står UNDER totalen — ikke «ved siden af».
    expect(afsnit.textContent).toMatch(/tallet under totalen/);
    expect(afsnit.textContent).not.toMatch(/ved siden af totalen/);
    // Test Manager: første sætning sagde «den runde, der er i gang», mens
    // parentesen tre linjer senere sagde «den seneste runde med et afgjort
    // tip» — to nabosætninger, der modsagde hinanden (fredag før første
    // afgjorte kamp er N stadig sidste uges runde). Første sætning følger nu
    // parentesen, og den gamle formulering må ikke komme igen.
    expect(afsnit.textContent).toMatch(/hentet i den\s+seneste runde med et afgjort tip/);
    expect(afsnit.textContent).not.toMatch(/hentet i den\s+runde, der er i gang/);
  });

  it('knappen-sætningen binder N til den seneste runde med et afgjort tip, kalder rundevisningen foreløbig — og sætter pilen i Samlet', () => {
    // Test Manager: tre ord i sætningen kunne ændres uden at noget blev rødt
    // (mutationstestet). De er ikke pynt:
    //  - «N er den seneste runde med et afgjort tip» er det, der holder N fra
    //    at blive læst som en valgfri runde (testen ovenfor forbyder kun ordene
    //    «tidligere») — og fra at blive læst som «den runde, der er i gang»,
    //    for fredag før første afgjorte kamp er N stadig sidste uges runde;
    //  - «hvem der fører indtil videre» er hvad der gør rundevisningen foreløbig,
    //    ligesom 🔥 — «har vundet» ville modsige afsnittets egen «levende»;
    //  - «I Samlet: pilen» er det, der gør «hverken pil eller 🔥» to sætninger
    //    tidligere sand: uden scope står pilen som om den fandtes overalt.
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/\(N er den seneste runde med et\s+afgjort tip\)/);
    expect(afsnit.textContent).toMatch(/placeringen siger, hvem der fører indtil videre/);
    expect(afsnit.textContent).toMatch(/I Samlet: pilen ved din placering/);
    expect(afsnit.textContent).not.toMatch(/hvem der har vundet/);
  });

  it('siger hvad en streg betyder — og at et forbier står som 0', () => {
    // VENDT 12/10 2026. Før lovede guiden ALDRIG et nul, fordi serveren sprang
    // nul-værdier over, og den der ramte alt forbi, ikke kunne skelnes fra den
    // der ikke tippede. Nu skriver serveren 0 for et afgjort tip, og stregen
    // betyder kun «ingen afgjorte tips endnu». Den gamle påstand må ikke komme
    // igen, og stregen må aldrig kaldes «ikke tippet»: tips på uafgjorte kampe
    // giver heller ingen nøgle.
    guide();
    const afsnit = screen.getByText(/Rundens point/).closest('li');
    expect(afsnit.textContent).toMatch(/betyder,\s*at ingen af dine tips i runden er afgjort endnu/i);
    expect(afsnit.textContent).toMatch(/har du ramt forbi, står\s+der 0/i);
    // QC: «står der 0» er forkert for en tabt Chance — den står som minus.
    expect(afsnit.textContent).toMatch(/der 0 \(eller minus, hvis du tabte Chancen\)/);
    expect(afsnit.textContent).not.toMatch(/ikke har point i runden endnu/i);
    expect(afsnit.textContent).not.toMatch(/ikke tippet|deltog ikke|ingen point i runden/i);
  });
});

// Elo- og odds-tallene i guiden skal komme fra SPILLETS sportsprofil — det,
// spillets odds faktisk er regnet med. Kun en profil med andre tal end
// fodboldens kan vise det (src/test/proeveSport.js): med fodbold alene ville
// guiden se rigtig ud, også hvis den læste de globale konstanter.
describe('guidens Elo- og odds-tal kommer fra spillets sportsprofil', () => {
  medProeveSport();
  // Renderer guiden ÉN gang og giver et opslag af afsnittenes tekst.
  const vis = (game) => {
    render(
      <MemoryRouter initialEntries={['/spil/x?fane=hjaelp']}>
        <Routes><Route path="/spil/:gameId" element={<FootballHelp game={game} />} /></Routes>
      </MemoryRouter>,
    );
    return (titel) => screen.getByRole('heading', { name: titel }).closest('.card').textContent;
  };

  it('fodbold (spil uden sport): dagens tal, ordret', () => {
    const afsnit = vis({ id: 'sl' });
    const elo = afsnit(/Elo-tabellen/);
    expect(elo).toMatch(/Holdene starter ikke alle på 1500\./);
    expect(elo).toMatch(/hjemmebanefordel på ~60 point/);
    // Stod skrevet af som "59 %"; regnes nu af hjemmebanen.
    expect(elo).toMatch(/forventes at tage omkring 59 % takket være hjemmebanen/);
    expect(elo).toMatch(/gammel \+ 20 ×/);
    expect(elo).toMatch(/20 × \(1 − 0,5\) = \+10 point/);
    expect(elo).toMatch(/20 × \(1 − 0,2\) = \+16 point/);
    // Taberens minus står for sig — det er regnet af K for sig, ikke af plusset.
    expect(elo).toMatch(/og udeholdet −10\./);
    expect(elo).toMatch(/og favoritten −16 — et langt større udsving/);
    expect(afsnit(/Point følger oddsene/)).toMatch(/mindst 1,1, og ellers uden loft/);
  });

  // VENDT I D12. Prøvesporten har HFA 0 — en model uden hjemmebanefordel.
  // Før sagde guiden «hjemmebanefordel på ~0 point. To hold med samme rating
  // er altså ikke 50/50 — hjemmeholdet forventes at tage omkring 50 % takket
  // være hjemmebanen»: tre påstande, der modsagde tallet. Nu gater sætningen
  // på evnen harHjemmebane (sporten OG modellen), og her står fraværet.
  it('prøvesporten: prøvesportens tal — og INGEN hjemmebane-sætning', () => {
    const afsnit = vis({ id: 'x', sport: 'proeve' });
    const elo = afsnit(/Elo-tabellen/);
    expect(elo).toMatch(/Holdene starter ikke alle på 1000\./);
    // D4: «oven i den enkelte kamp» — og i en liga uden turnering ingen
    // værtssætning (en vært findes kun i en turnering, gaten er `kal`).
    expect(elo).toContain('der lægges ingen hjemmebanefordel oven i den enkelte kamp. To hold med samme rating står altså lige.');
    expect(elo).not.toMatch(/værtsfordel|værtsnation|uden slutrunder/);
    expect(elo).not.toMatch(/ikke 50\/50|takket være hjemmebanen|hjemmebanefordel på|~0 point|hjemmeholdet|udeholdet/);
    expect(elo).toMatch(/gammel \+ 40 ×/);
    expect(elo).toMatch(/40 × \(1 − 0,5\) = \+20 point/);
    expect(elo).toMatch(/40 × \(1 − 0,2\) = \+32 point/);
    expect(elo).toMatch(/og det andet −20\./);
    expect(elo).toMatch(/og favoritten −32 — et langt større udsving/);
    expect(elo).not.toMatch(/1500|~60|59 %|\+ 20 ×|−10\b|−16\b/);
    // Og Elo-på-kampkortet-afsnittet lover ikke, at hjemmebanen tæller med.
    expect(afsnit(/Elo på kampkortet/)).not.toMatch(/hjemmebanen/);
    // Gulvet med sine egne decimaler: 1,01 — ikke fmtDec's "1,0", som ville
    // sige, at et ramt tip kan betale mindre end indsatsen.
    const odds = afsnit(/Point følger oddsene/);
    // VENDT (odds-loftet): her stod «mindst 1,01, og ellers uden loft». Prøve-
    // sporten har loftet 20 — et andet tal end håndboldens 25, så et loft, der
    // er skrevet af i teksten, bliver rødt her. Gaten er profilværdien.
    expect(odds).toMatch(/mindst 1,01 og højst 20\. Under loftet/);
    expect(odds).toMatch(/Oddsene har et loft på 20\. Et udfald, modellen giver under 5 % chance, står til 20/);
    expect(odds).not.toMatch(/ellers uden loft|intet loft|ikke længere et loft|højst 25|eneste sted i spillet/);
    expect(odds).toMatch(/Den har sit eget loft — på/);
    expect(odds).not.toMatch(/mindst 1,1,|mindst 1,0,/);
    // Prøvesporten har INGEN kalender (loftHistorie er sand) men ET loft: den
    // historiske «loftet blev fjernet»-sætning må ikke stå (mutant: gaten
    // `loftHistorie && loft === null` → `loftHistorie` overlevede).
    const chancen = afsnit(/^⚡ ?Chancen/);
    expect(chancen).toMatch(/8 × \(20 − 1\) = 152 point oveni/);
    // Prisen, ikke kun opsiden (QC, D4): et klippet udfald gør Chancen til et tab.
    expect(chancen).toMatch(/på et udfald, der står til loftet, er Chancen et tab i det lange løb/);
    expect(chancen).not.toMatch(/ikke længere har et loft|Premier League kan en enkelt/);
  });

  // Et loft, der hverken går op i 100 eller er et helt tal: 14,5. Grænsen er
  // 100/14,5 = 6,90 % — «under 6 %» er sand, «under 7 %» (Math.round) ville
  // omfatte udfald på 6,95 %, der IKKE klippes. Og 14,5 skal stå med komma:
  // ved 25 og 20 er der intet punktum at erstatte, så `.replace` var ubevist.
  it('et loft på 14,5: nedrundet procent og komma i tallet', () => {
    SPORT_PROFILER.proeveLoft = { ...PROEVE, sport: 'proeveLoft', odds: { min: 1.01, max: 14.5 } };
    try {
      const afsnit = vis({ id: 'x', sport: 'proeveLoft' });
      const odds = afsnit(/Point følger oddsene/);
      expect(odds).toMatch(/mindst 1,01 og højst 14,5\. Under loftet/);
      expect(odds).toMatch(/Oddsene har et loft på 14,5\. Et udfald, modellen giver under 6 % chance, står til 14,5 —/);
      expect(odds).not.toMatch(/under 7 %|14\.5/);
      expect(afsnit(/^⚡ ?Chancen/)).toMatch(/8 × \(14,5 − 1\) = 108 point oveni/);
    } finally {
      delete SPORT_PROFILER.proeveLoft;
    }
  });
});

// ---------------------------------------------------------------------------
// LIGAENS GUIDE, BYTE FOR BYTE (P1: «Superligaen og PL er uændrede»).
//
// Gaterne og ordnøglerne er testet hver for sig, men de bogstavelige
// ligasætninger var det ikke (TM-D12: «daglige/ugentlige», «alle seks»,
// «storklub», udsat-afsnittet, «midt i sæsonen» … overlevede alle som
// mutanter). Her renderes guiden for de RIGTIGE spil-dokumenter fra
// scripts/games.mjs, og hele den renderede HTML hashes.
//
// Hashen er taget af udgaven FØR håndbold-VM del 3 (f34c4a9, main før del 3),
// renderet med samme harness. Testen ruller de to BEVIDSTE ændringer tilbage,
// før den hasher — så hashen beviser, at ALT andet er byte-uændret, og at de
// to ændringer er præcis dem, vi har valgt:
//   1. Pulje-rubrikken (bb9758a): «sæsonens bonusspørgsmål» →
//      «bonusspørgsmålet ved siden af kampene» — i både SL og PL.
//   2. Holdsiden (D12): «i den officielle tabel» står kun med `standings`
//      (samme gate som Tabel-fanen). PL har ingen standings og mister den.
// Superligaens dokument får `standings`, fordi synken skriver feltet i
// produktion (superligaSync.js) — games.mjs gør ikke. Uden ville guiden
// rendere en SL, der ikke findes.
//
// Rødt her betyder: en ligatekst har flyttet sig. Er det bevidst, så føj det
// til tilbagerulningen nedenfor med en linje om hvorfor — ret ikke hashen.
// ---------------------------------------------------------------------------
describe('ligaens guide er byte-uændret (Superligaen og Premier League)', () => {
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const html = (game) => render(
    <MemoryRouter initialEntries={[`/spil/${game.id}?fane=hjaelp`]}>
      <Routes><Route path="/spil/:gameId" element={<FootballHelp game={game} />} /></Routes>
    </MemoryRouter>,
  ).container.innerHTML;
  const spil = (id) => GAMES.find((g) => g.id === id);
  /** Ruller én bevidst ændring tilbage — og kræver, at den står præcis én gang. */
  const tilbage = (h, ny, gammel) => {
    expect(h.split(ny), ny).toHaveLength(2);
    return h.replace(ny, gammel);
  };
  const RUBRIK_NY = '(point fra pulje-tippet — bonusspørgsmålet ved siden af kampene)';
  const RUBRIK_GAMMEL = '(point fra pulje-tippet — sæsonens bonusspørgsmål)';
  //   3. Hvem tippede hvad (hvem-tippede): fold-knappen «Se ligaens tips» er
  //      væk — navnene står nu under hver 1/X/2-knap, og de rigtige med fed
  //      grøn efter kampen. Sætningen om det skulle derfor skrives om; den står
  //      i begge ligaer, så begge ruller den tilbage i to stykker (før og efter
  //      Tip-linket, som er uændret).
  const hvemTilbage = (h) => tilbage(
    tilbage(
      h,
      '</strong>, står det under hver 1/X/2-knap på ',
      '</strong>, kan du folde <em>Se ligaens tips</em> ud under kampen på ',
    ),
    ', hvem i dine ligaer der valgte hvad (du selv som <em>Dig</em>) — og de kan se dit. Efter kampen står de, der ramte, med fed grøn. Du kan også klikke på et navn i ',
    ' og se, hvad de andre i dine ligaer valgte — og de kan se dit. Du kan også klikke på et navn i ',
  );

  //   4. Chance-mærket (chance-maerke): ét nyt afsnit under Mine tips, der
  //      forklarer indsatsen «⚡ 8 sat på spil» og mærket «✓ +11,1 (heraf ⚡ +9)».
  //      Det står i begge ligaer og fjernes helt — præcis én gang. Hashen er
  //      derfor uændret, når afsnittets indhold ændres; indholdet bindes af
  //      testene i «guiden forklarer chance-mærket» nedenfor.
  const CHANCE_MAERKE = /<p style="[^"]*" data-testid="hjaelp-chance-maerke">.*?<\/p>/;
  const maerkeTilbage = (h) => {
    expect(h.match(new RegExp(CHANCE_MAERKE.source, 'g'))).toHaveLength(1);
    return h.replace(CHANCE_MAERKE, '');
  };

  //   5. Kampuret (3/12 2026): begge ligaer (harLiveUr) siger nu, at der under
  //      tallet står kampens minut. Den gamle sætning er facit for
  //      tilbageføringen.
  const KAMPUR_NY = 'Under tallet står kampens minut, fx <em>22′</em> — i tillægstid <em>45+2′</em>, og i '
    + 'pausen <em>ved pausen</em>. Minuttet er fra seneste opdatering og kan halte et minut efter. '
    + 'Holder opdateringerne op med at komme, står klokkeslættet for den seneste i stedet, og '
    + 'kortet siger det i stedet for at lade som ingenting. Har kilden intet brugbart minut, fx '
    + 'under straffesparkene, står klokkeslættet også.';
  const KAMPUR_GAMMEL = 'Under tallet står klokkeslættet for seneste opdatering; holder den op med at komme, siger '
    + 'kortet det i stedet for at lade som ingenting.';

  //   6. Navn pr. spil (26/12 2026): fanen hedder «🙂 Navn og hold» (tre
  //      henvisninger), Løbende-linjen siger «vælg dit navn og hold», og
  //      afsnittet «Dit navn og dit hold» har fået ét nyt stykke foran
  //      yndlingsholdet (data-testid hjaelp-spil-navn — dets indhold bindes af
  //      «guiden forklarer navn pr. spil» nedenfor). Det ruller vi tilbage.
  const SPIL_NAVN = /<span data-testid="hjaelp-spil-navn">(Under <a [^>]*>)🙂 Navn og hold<\/a>.*?<\/span> Samme sted vælger du dit/;
  const navnTilbage = (h0) => {
    expect(h0.match(new RegExp(SPIL_NAVN.source, 'g'))).toHaveLength(1);
    let h = h0.replace(SPIL_NAVN, (_, a) => `${a}🙂 Navn og hold</a> vælger du dit`);
    h = tilbage(h, '🙂 Dit navn og dit hold</h3>', '🙂 Dit hold</h3>');
    h = tilbage(h, ', og vælg dit navn og hold under ', ', og vælg dit hold under ');
    expect(h.split('🙂 Navn og hold</a>')).toHaveLength(4);
    return h.replaceAll('🙂 Navn og hold</a>', '🙂 Mit hold</a>');
  };

  //   7. Ligaen for alle (2/1 2027): ét nyt stykke under Stilling & tabel
  //      (data-testid hjaelp-alle-liga), gatet på harAlleLiga. Det fjernes helt
  //      — præcis én gang; indholdet bindes af «guiden forklarer ligaen for
  //      alle» nedenfor.
  const ALLE_LIGA = /<span data-testid="hjaelp-alle-liga">.*?<\/span>(?= En liga kan desuden have)/;
  const alleTilbage = (h) => {
    expect(h.match(new RegExp(ALLE_LIGA.source, 'g'))).toHaveLength(1);
    return h.replace(ALLE_LIGA, '');
  };

  //   8. Ligaen for alle — synligheden (QC på 45c21f0): to sætninger lovede
  //      «i dine ligaer … de kan se dit», men med ligaen for alle er det hele
  //      spillet. Begge er gatet på harAlleLiga (data-testid hjaelp-alle-hvem
  //      og hjaelp-alle-begge-veje) og rulles tilbage til den gamle ordlyd —
  //      præcis én gang hver; indholdet bindes af «guiden forklarer ligaen for
  //      alle» nedenfor. Skal køre FØR hvemTilbage (den ruller den gamle
  //      sætning videre tilbage).
  const ALLE_HVEM = /<span data-testid="hjaelp-alle-hvem">.*?<\/span>/;
  const ALLE_BEGGE = /<span data-testid="hjaelp-alle-begge-veje">.*?<\/span>/;
  const alleSynTilbage = (h0) => {
    expect(h0.match(new RegExp(ALLE_HVEM.source, 'g'))).toHaveLength(1);
    expect(h0.match(new RegExp(ALLE_BEGGE.source, 'g'))).toHaveLength(1);
    return h0
      .replace(ALLE_HVEM, 'hvem i dine ligaer der valgte hvad (du selv som <em>Dig</em>) — og de kan se dit.')
      .replace(ALLE_BEGGE, 'de andre i dine ligaer kan se dine på samme måde.');
  };

  it('Superligaen: kun pulje-rubrikken, hvem-tippede-sætningen, chance-mærket og kampuret er ændret', () => {
    let h = tilbage(html({ ...spil('superliga2627'), standings: { rows: [] } }), RUBRIK_NY, RUBRIK_GAMMEL);
    h = tilbage(h, KAMPUR_NY, KAMPUR_GAMMEL);
    h = alleSynTilbage(h);
    h = hvemTilbage(h);
    h = maerkeTilbage(h);
    h = navnTilbage(h);
    h = alleTilbage(h);
    expect(sha(h)).toBe('627bbe82c683e729b99fd6b9d2eb73509cb153937e012f2ca02d8de531047c96');
  });

  it('Premier League: pulje-rubrikken, «i den officielle tabel» (ingen standings), hvem-tippede-sætningen, chance-mærket og kampuret', () => {
    let h = tilbage(html(spil('pl2627-efteraar')), RUBRIK_NY, RUBRIK_GAMMEL);
    h = tilbage(h, KAMPUR_NY, KAMPUR_GAMMEL);
    h = tilbage(h, '— i Elo-tabellen, i trøjeoversigten under', '— i Elo-tabellen, i den officielle tabel, i trøjeoversigten under');
    // BEVIDST 27/12 2026 (PL-forårets tillæg): «tippet før» er afledt af
    // spillets deadline-runde (puljeLockRound 3), ikke altid «sæsonen».
    h = tilbage(h, 'den blev tippet før runde 3, så nye medlemmer', 'den blev tippet før sæsonen, så nye medlemmer');
    h = alleSynTilbage(h);
    h = hvemTilbage(h);
    h = maerkeTilbage(h);
    h = navnTilbage(h);
    h = alleTilbage(h);
    expect(sha(h)).toBe('d631d0f77d172840cd7e487a0d8357e84195cf2ca1ba5f135acc7c9f1d785585');
  });
});

// LIGAEN FOR ALLE i guiden: indholdet (hashen ovenfor fjerner stykket helt) —
// og at det KUN står med evnen.
describe('guiden forklarer ligaen for alle', () => {
  const vis = (game) => render(
    <MemoryRouter initialEntries={['/spil/x?fane=hjaelp']}>
      <Routes><Route path="/spil/:gameId" element={<FootballHelp game={game} />} /></Routes>
    </MemoryRouter>,
  );
  it('med evnen: automatisk med, egne ligaer først, hele feltet er et valg, vejen ud og ind, bot-væggen', () => {
    vis({ id: 'x', status: 'live' });
    expect(screen.getByTestId('hjaelp-alle-liga').textContent.replace(/\s+/g, ' ')).toBe(
      ' Alle i spillet er desuden med i ligaen «Alle i spillet» — du kommer med automatisk, når du tilmelder dig. Så længe du er med i den, kan alle i spillet se dit navn, dine point og — efter kampstart — dine tips. I sætningerne om «én liga» og «flere ligaer» ovenfor tæller den ikke med: stillingen viser stadig dine egne ligaer først, og hele feltet vælger du øverst. Vil du ikke være med, forlader du den under 👥 Ligaer og kan melde dig ind igen samme sted. Dens væg er Runde-Bottens — dér skriver kun botten.',
    );
    expect(screen.getByTestId('hjaelp-alle-liga').textContent).not.toMatch(/ingen kan se/i);
    // QC på 45c21f0: «tæller ikke med, når der står … dine ligaer» gjaldt også
    // synligheden — og den er netop hele spillet.
    expect(screen.getByTestId('hjaelp-alle-liga').textContent).not.toMatch(/dine ligaer»/);
  });
  it('med evnen: hvem-tippede-sætningen og «begge veje» siger HELE SPILLET — ikke «i dine ligaer … de kan se dit» (QC)', () => {
    const { container } = vis({ id: 'x', status: 'live' });
    const flad = (el) => el.textContent.replace(/\s+/g, ' ');
    expect(flad(screen.getByTestId('hjaelp-alle-hvem'))).toBe(
      'hvem der valgte hvad — dine egne ligakammerater først (du selv som Dig). Er du med i «Alle i spillet», er det hele spillet: alle i spillet kan se dit, og du kan se deres.',
    );
    expect(flad(screen.getByTestId('hjaelp-alle-begge-veje'))).toBe(
      'alle, du deler en liga med, kan se dine på samme måde — er du med i «Alle i spillet», er det hele spillet.',
    );
    const alt = flad(container);
    expect(alt).not.toContain('hvem i dine ligaer der valgte hvad');
    expect(alt).not.toContain('de andre i dine ligaer kan se dine på samme måde');
    expect(alt).not.toMatch(/ingen kan se/i);
  });
  it('afsluttet spil: intet stykke — og de to sætninger står i den gamle ordlyd', () => {
    const { container } = vis({ id: 'x', status: 'finished' });
    expect(screen.queryByTestId('hjaelp-alle-liga')).toBeNull();
    expect(screen.queryByTestId('hjaelp-alle-hvem')).toBeNull();
    expect(screen.queryByTestId('hjaelp-alle-begge-veje')).toBeNull();
    const alt = container.textContent.replace(/\s+/g, ' ');
    expect(alt).toContain('hvem i dine ligaer der valgte hvad (du selv som Dig) — og de kan se dit.');
    expect(alt).toContain('de andre i dine ligaer kan se dine på samme måde.');
    expect(alt).not.toContain('Alle i spillet');
  });
});

// NAVN PR. SPIL i guiden: indholdet af det nye stykke (hashen ovenfor fjerner
// det helt). Husets regel: assertér på indholdet — og på det, der IKKE må stå.
describe('guiden forklarer navn pr. spil', () => {
  it('lover præcis det, fladen og serveren holder', () => {
    render(
      <MemoryRouter initialEntries={['/spil/superliga2627?fane=hjaelp']}>
        <Routes><Route path="/spil/:gameId" element={<FootballHelp game={{ ...GAMES.find((g) => g.id === 'superliga2627'), id: 'superliga2627' }} />} /></Routes>
      </MemoryRouter>,
    );
    const t = screen.getByTestId('hjaelp-spil-navn').textContent.replace(/\s+/g, ' ');
    expect(t).toContain('andet navn og en anden emoji i dette spil');
    // Løftet er det, serveren HOLDER (QC): ingen kan VÆLGE navnet — men en
    // tilmelding kan give en dublet, og så får BEGGE rækker en parentes
    // (symmetrisk skel). VENDT: før stod kun «vises dit fælles navn i parentes».
    expect(t).toContain('Ingen andre her kan vælge det som spil-navn. Har to spillere samme navn, får spil-navnet det fælles navn i parentes, og den anden står som «Navn (fælles navn)».');
    expect(t).not.toContain('vises dit fælles navn i parentes');
    expect(t).not.toContain('hedder en anden det samme i forvejen');
    expect(t).not.toContain('kan hedde det samme');
    expect(t).toContain('Vælger du intet, bruges navnet og avataren fra din profil');
    expect(t).toContain('dit fælles navn med småt under dit spil-navn');
    expect(t).toContain('Runde-Botten fortæller ligaen det i næste opsamling');
    expect(t).toContain('Bottens gamle opslag beholder det navn');
    // Fanen henvises med sit NYE navn — og det gamle står ingen steder.
    expect(screen.getAllByRole('link', { name: '🙂 Navn og hold' }).length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toMatch(/Mit hold/);
  });
});

// «STADIG MED»-PULSEN (P2) og Runde-Bottens fortælling (P3) i guiden: kun for
// en runde-pulje, med fasens ord fra kalenderen — og IKKE for ligaerne (deres
// guide er byte-uændret, se hashen ovenfor).
describe('guiden forklarer «stadig med» — kun for runde-puljen', () => {
  const vis = (game) => render(
    <MemoryRouter initialEntries={[`/spil/${game.id}?fane=hjaelp`]}>
      <Routes><Route path="/spil/:gameId" element={<FootballHelp game={game} />} /></Routes>
    </MemoryRouter>,
  );
  it('Håndbold-VM: sætningen står med «hovedrunden» fra kalenderen og siger, at det ikke er point', () => {
    vis({ ...GAMES.find((g) => g.id === 'hvm2027'), id: 'hvm2027' });
    expect(screen.getByTestId('hjaelp-stadig-med').textContent.trim().replace(/\s+/g, ' ')).toBe(
      'Undervejs står der på fanen, hvor mange af dine fire hold der stadig er med: et hold står som ude (og streget over i holdtabellen), når hovedrunden er lagt ind uden det — og igen ved hver fase derefter. Det er ikke point; dem giver kun semifinalerne.',
    );
    // QC på d9puls, Bør 3: overstregningen findes KUN i holdtabellen — guiden
    // må ikke love, at holdet streges over i spillerens eget tip.
    expect(screen.getByTestId('hjaelp-stadig-med').textContent).not.toMatch(/et hold streges over/);
    // Og et hold, der røg ud i hovedrunden, NÅEDE hovedrunden: botten
    // fortæller om næste fase, fra kalenderen og før facit-fasen.
    const bot = screen.getByTestId('hjaelp-bot-puls').textContent.replace(/\s+/g, ' ');
    expect(bot).toContain('ikke nåede næste fase (først hovedrunden, siden kvartfinalerne) — men kun i ligaer');
    expect(bot).not.toMatch(/eller en senere fase|semifinalerne/);
  });
  // Gaten er runde-puljen, ikke kalenderen: et turneringsspil UDEN pulje har
  // ingen puls at forklare — heller ikke i Runde-Bottens afsnit.
  it('en turnering med kalender, men uden pulje: ingen af sætningerne', () => {
    const { pulje, ...uden } = GAMES.find((g) => g.id === 'hvm2027');
    expect(pulje).toBeTruthy();
    vis({ ...uden, id: 'hvm-uden' });
    expect(screen.queryByTestId('hjaelp-stadig-med')).toBeNull();
    expect(screen.queryByTestId('hjaelp-bot-puls')).toBeNull();
  });

  it('Superligaen og Premier League: ingen af sætningerne', () => {
    for (const id of ['superliga2627', 'pl2627-efteraar', 'pl2627-foraar']) {
      const { unmount } = vis({ ...GAMES.find((g) => g.id === id), id });
      expect(screen.queryByTestId('hjaelp-stadig-med')).toBeNull();
      expect(screen.queryByTestId('hjaelp-bot-puls')).toBeNull();
      expect(document.body.textContent).not.toMatch(/stadig er med|streges over/);
      unmount();
    }
  });
});

// CHANCE-MÆRKET I HISTORIKKEN. «✓ +11,1 (heraf ⚡ +9)» betyder "heraf", men
// kampkortet viser de samme to tal som mærker, der LÆGGES sammen («Ramt +2,1»
// og «⚡ +9»). Uden en forklaring kan man regne det til 20.
describe('guiden forklarer chance-mærket i Mine tips', () => {
  const visHjaelp = () => render(
    <MemoryRouter initialEntries={['/spil/pl2627-efteraar?fane=hjaelp']}>
      <Routes><Route path="/spil/:gameId" element={<FootballHelp game={GAMES.find((g) => g.id === 'pl2627-efteraar')} />} /></Routes>
    </MemoryRouter>,
  );

  // INDSATS OG GEVINST (28/11). Rækken har nu to ⚡-tal: «⚡ 8 sat på spil» og
  // «(heraf ⚡ +9)». Uden sætningen om, at de 9 ER gevinsten på de 8, kan man
  // regne 8 + 9 — ligesom man før kunne regne 11,1 + 9.
  it('siger at parentesen er en del af totalen, og at indsatsen ikke lægges til', () => {
    visHjaelp();
    const p = screen.getByTestId('hjaelp-chance-maerke');
    expect(p.textContent.replace(/\u00a0/g, ' ')).toBe(
      'Har du brugt ⚡ på en kamp, står din indsats under kampen: ⚡ 8 sat på spil. '
      + 'Ramte du, står Chancens del i parentes: '
      + '✓ +11,1 (heraf ⚡ +9) betyder 11,1 point for kampen i alt — heraf 9 fra Chancen og 2,1 for tippet. '
      + 'De 9 er gevinsten på de 8 til odds 2,1; indsatsen selv lægges ikke til. '
      + 'Ramte du forkert, mister du indsatsen: ✗ −8.',
    );
    // Hverken et tillæg eller summerne af en forkert læsning (11,1 + 9 og 8 + 9).
    expect(p.textContent).not.toMatch(/oveni|oven i|20|17/);
    // Indsatsen står ALDRIG med fortegn — fortegnet er deltaets.
    expect(p.textContent).not.toMatch(/[+−-]\s?8 sat/);
  });

  // PARITET: eksemplerne skal være SAMME tekst, som rækken viser for præcis den
  // afregning (odds 2,1, indsats 8: 2,1 + round(8 × 1,1)) — og det tabte mærke
  // for samme indsats. En kopi i guiden, der ikke er bundet, er den næste
  // tekst, der driver fra fladen.
  it('eksemplerne er dem, historikken faktisk tegner', () => {
    const m = [{ id: 'k', round: 1, home: 'A', away: 'B', kickoff: new Date('2026-08-01T17:00:00Z'), result: '1', odds: { 1: 2.1, X: 3.4, 2: 3.5 } }];
    const tegn = (bet) => {
      const { container, unmount } = render(
        <TipsHistorik history={buildTipsHistory(groupByRound(m), { k: bet })} total={11.1} />,
      );
      const ud = {
        indsats: container.querySelector('.mytips__indsats').textContent,
        maerke: container.querySelector('.mytips__res .badge').textContent,
      };
      unmount();
      return ud;
    };
    const ramt = tegn({ pick: '1', points: 11.1, chanceStake: 8 });
    const tabt = tegn({ pick: '2', points: -8, chanceStake: 8 });
    visHjaelp();
    const fede = [...screen.getByTestId('hjaelp-chance-maerke').querySelectorAll('strong')].map((e) => e.textContent);
    expect(fede).toEqual([ramt.indsats, ramt.maerke, 'heraf', tabt.maerke]);
  });
});

// ---------------------------------------------------------------------------
// PL-FORÅRET i guiden (saesonDel 'foraar'): Elo fortsætter fra efterårets
// slutrating, «tippet før runde 20», 🏁 Sluttabellen med top OG bund — og
// efterårets sætninger står IKKE. Fixturen er spillets egen post.
// ---------------------------------------------------------------------------
describe('guiden for PL-foråret', () => {
  const foraar = GAMES.find((g) => g.id === 'pl2627-foraar');
  const efteraar = GAMES.find((g) => g.id === 'pl2627-efteraar');
  const vis = (game) => render(
    <MemoryRouter initialEntries={[`/spil/${game.id}?fane=hjaelp`]}>
      <Routes><Route path="/spil/:gameId" element={<FootballHelp game={game} />} /></Routes>
    </MemoryRouter>,
  );
  const tekst = () => document.body.textContent.replace(/\s+/g, ' ');

  it('Elo: starter på efterårets slutrating — ikke «sidste 3 års resultater»', () => {
    vis(foraar);
    const li = screen.getByTestId('hjaelp-foraar-elo').textContent.replace(/\s+/g, ' ');
    expect(li).toContain('hvert hold starter på sin slutrating fra efteråret');
    expect(li).toContain('dine point starter på 0');
    expect(tekst()).not.toContain('sidste 3 års resultater');
  });

  it('formen: den spejlede forårs-sætning — og ikke efterårets', () => {
    vis(foraar);
    const t = tekst();
    expect(t).toContain('Efterårets kampe tæller ikke i forårets point, men Elo starter fra efterårets slutrating.');
    expect(t).not.toContain('Er spillet kun et efterår, tæller forårets kampe ikke med.');
  });

  it('puljen: «🏁 Sluttabellen»-ordene, top 4 OG de 3 i bunden, afgjort på den officielle tabel efter 38 runder', () => {
    vis(foraar);
    const t = tekst();
    expect(t).toContain('forudsiger du de 4 hold, der står i top 4, når sæsonen slutter');
    expect(t).toContain('og de 3, der hænger i nedrykningszonen, når sæsonen slutter');
    // QC: den første etiket gav «hænger i de 3, der rykker ned» — knækket dansk.
    expect(t).not.toContain('hænger i de 3');
    expect(t).toContain('Afgøres på den officielle Premier League-tabel efter alle 38 runder — efterårets kampe tæller med');
    expect(t).not.toContain('Juletabellen');
  });

  it('ligaens startrunde: «tippet før runde 20», ikke «før sæsonen»', () => {
    vis(foraar);
    const t = tekst();
    expect(t).toContain('Starter ligaen efter runde 20, tæller puljebonussen ikke med — den blev tippet før runde 20');
    expect(t).not.toContain('tippet før sæsonen');
  });

  it('efteråret: ingen af forårets sætninger', () => {
    vis(efteraar);
    const t = tekst();
    expect(screen.queryByTestId('hjaelp-foraar-elo')).toBeNull();
    expect(t).not.toContain('slutrating fra efteråret');
    expect(t).toContain('Er spillet kun et efterår, tæller forårets kampe ikke med.');
  });
});
