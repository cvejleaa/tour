/**
 * FootballHelp — hjælp der hører til ÉT fodbold-spil (fx Superligaen). Vises som
 * en fane inde i spillet, så den generelle samleside-hjælp kan handle om
 * platformen. Tallene hentes fra scoring-libbet, så de altid stemmer.
 */
import { Link } from 'react-router-dom';
import GameTabLink from '../GameTabLink';
import {
  CHANCE, COMBI, eloExpectedHome, puljeKonfig, roundComboBonus, sportProfil, TRAEF_BONUS,
} from '../../../lib/superligaScoring';
import { puljeMaksStartRunde } from '../../../lib/ligaPoint';
import { rundePuljeTekster, antalOrd } from '../../../lib/puljeFacit';
import { fmtDec, fmtPoints, fmtSignedPoints } from '../../../lib/daNum';
// Rubrik-navnene HENTES og skrives ikke af. Ellers hedder de noget andet på
// hjælpesiden end på skærmen, næste gang et ord ændres — præcis den drift,
// denne fils formål er at undgå.
import { harXg, harKampdetaljer, harLiveStilling, harLiveKampur, harLiveUr } from '../spilEvner';
import { RUBRIKKER } from './PointOpdeling';
import { chanceDelTekst, indsatsTekst } from './TipsHistorik';
import { harLandeflag } from './teamInfo';
import { harGrupper } from '../../../lib/grupper';
import { harAlleLiga, ALLE_LIGA_NAVN } from '../../../lib/alleLiga';
import { ringOgTemaTekst } from './yndlingsholdTekst';
import {
  sportOrd, harHjemmebane, oddsLoft, outcomePoints, settleChance,
} from '../../../lib/superligaScoring';
import {
  harFaseKalender, harKnockout, rundeKort, rundeOrd, rundeOrdene, sidsteKalenderRunde, kortDato, fmtFaseStart,
  puljeTippetFoer,
} from '../../../lib/faser';
import { knockoutRegel, stillingTekst, AFGJORT_KORT, AFGJORT_NAVN } from '../../../lib/facit';
import { LOEB_MIN } from './footballRounds';


/**
 * EN TIPDAG OVER FLERE DATOER (`sidsteDato` i kalenderen, fx kvartfinalerne
 * tir 26/1 + ons 27/1). Sætningen AFLEDES af game.faser — ingen fasenavne
 * eller datoer er skrevet af her (CLAUDE.md: «Et spejl af levende data»).
 * Tom liste uden kalender eller uden en fase med feltet.
 *   «Kvartfinalerne er én tipdag over to aftener (tir 26/1 og ons 27/1) — din
 *    ⚡ Chance kan gemmes til onsdagens kampe.»
 */
function tipdageOverFlereDatoer(game) {
  if (!harFaseKalender(game)) return [];
  const ms = (dato) => Date.parse(`${dato}T12:00:00Z`);
  return game.faser.filter((f) => f.sidsteDato).map((f) => {
    const naeste = new Date(ms(f.start) + 86400000).toISOString().slice(0, 10);
    const spaend = naeste === f.sidsteDato
      ? `to aftener (${kortDato(ms(f.start))} og ${kortDato(ms(f.sidsteDato))})`
      : `flere dage (${kortDato(ms(f.start))}–${kortDato(ms(f.sidsteDato))})`;
    // fmtFaseStart: «onsdag 27. januar» → «onsdag» → «onsdagens».
    const sidsteUgedag = fmtFaseStart(f.sidsteDato).split(' ')[0];
    return `${f.bestemt || f.navn} er én tipdag over ${spaend} — din ⚡ Chance kan gemmes til ${sidsteUgedag}ens kampe.`;
  });
}

// Udbetalingstabellen REGNES af den rigtige formel, den skrives ikke af.
// En håndskrevet tabel er en anden udgave af reglen, og to udgaver driver fra
// hinanden ved næste ændring — så ville hjælpesiden love noget, serveren ikke
// udbetalte. `1` er et neutralt led i produktet: [p, 1] har produktet p og de
// to led, roundComboBonus kræver.
function bonusAfProdukt(produkt) {
  return roundComboBonus([produkt, 1], 2);
}

// Rækkerne i tabellen: fra "to sikre rammer" til over loftet.
const PRODUKTER = [4, 9, 16, 25, 50, 100, 156.25, 300];

// Eksemplet på historikkens chance-række (Mine tips): odds 2,1 og 8 i indsats.
// Tallene REGNES af de rigtige formler — de skrives ikke af. Tippets del er
// outcomePoints og Chancens del settleChance, som serveren afregner efter:
// 2,1 + round(8 × 1,1) = 2,1 + 9.
const EKS_ODDS = { 1: 2.1, X: 3.4, 2: 3.5 };
const EKS_INDSATS = 8;
const EKS_CHANCE = {
  odds: EKS_ODDS[1],
  indsats: EKS_INDSATS,
  tip: outcomePoints('1', '1', EKS_ODDS),
  chance: settleChance({ correct: true, stake: EKS_INDSATS, fairOdds: EKS_ODDS[1] }).delta,
};

function Section({ emoji, title, children }) {
  return (
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h3 className="card__title" style={{ marginTop: 0 }}>{emoji} {title}</h3>
      <div style={{ color: 'var(--c-text)', fontSize: '0.92rem', lineHeight: 1.7 }}>{children}</div>
    </div>
  );
}

// Fane-henvisning. Har den et fane-id, bliver mærkatet et rigtigt link — så
// guiden kan FØLGES i stedet for bare at anvise vejen. Uden id (fx faner der
// ikke findes i dette spil) står den som før.
function Tab({ children, fane }) {
  const style = { whiteSpace: 'nowrap', fontWeight: 600 };
  if (!fane) return <span className="badge badge--muted" style={style}>{children}</span>;
  // Den linkede variant SKAL se anderledes ud end den grå tekst, den erstattede.
  // Uden farve og understregning er mærkatet pixel-identisk med før, og så
  // findes funktionen aldrig — slet ikke på mobil, hvor der ingen hover er.
  return (
    <GameTabLink
      fane={fane}
      className="badge"
      style={{ ...style, color: 'var(--c-pitch)', textDecoration: 'underline' }}
    >
      {children}
    </GameTabLink>
  );
}

// Guiden får SPILLET, så den kun beskriver de faner, spillet har. Uden gaten
// forklarede den pulje-tippet og Superligaens tabel-deling i Premier
// League-spillet — en regelbog for et andet spil, to klik fra fanerne.
export default function FootballHelp({ game }) {
  // Pulje-tal og -ord kommer fra spillets konfiguration — SL siger
  // 'mesterskabsspillet', PL 'Juletabellen'; hardkodede 6-taller ville lyve
  // i det ene af spillene (QC-fund på planen).
  const pulje = puljeKonfig(game);
  // En RUNDE-pulje ("hvem når semifinalerne?") afgøres af en fase, ikke af en
  // slutstilling — og dens tekst og dato kommer af kalenderen. null for SL/PL.
  const rundePulje = rundePuljeTekster(game, pulje);
  // «STADIG MED»-pulsen tænder, når fasen EFTER den første er hel. Ordet
  // («hovedrunden») kommer af kalenderen (QC på pulsen, Bør 3) — og uden en
  // anden fase er der ingen puls at forklare.
  const pulsFase = rundePulje && Array.isArray(game?.faser) && game.faser[1]
    ? (game.faser[1].bestemt || game.faser[1].navn) : null;
  const smaa = (t) => `${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  const pulsOrd = pulsFase ? smaa(pulsFase) : null;
  // De faser, Runde-Botten fortæller om: fra den anden og FØR facit-fasen
  // (gameRecap.puljeUdeOvergang). «ikke nåede hovedrunden eller en senere
  // fase» var logisk forkert fra kvartfinalerne (QC på d9puls, Bør 3): et
  // hold, der røg ud i hovedrunden, NÅEDE hovedrunden.
  const facitFra = pulsOrd ? game.faser.find((f) => f.navn === pulje.facitFase)?.fra : null;
  const botFaser = pulsOrd
    ? game.faser.slice(1).filter((f) => facitFra == null || f.fra < facitFra).map((f) => smaa(f.bestemt || f.navn))
    : [];
  const botFaserTekst = botFaser.length > 1
    ? `først ${botFaser[0]}, siden ${botFaser.slice(1).join(', ')}`
    : botFaser[0];
  // Elo- og odds-tallene kommer fra SPILLETS sportsprofil, ikke fra de globale
  // konstanter — så guiden siger det, spillets odds faktisk er regnet med.
  const profil = sportProfil(game);
  const { START, HFA, K } = profil.elo;
  // "omkring 59 %" stod skrevet af. Det er forventningen for to lige hold med
  // hjemmebanen oveni — og den regnes nu af samme formel som oddsene.
  const hjemmeLige = Math.round(eloExpectedHome(START, START, HFA) * 100);
  // Gulvet med de decimaler, det HAR — ikke fmtDec's faste ene: et gulv på
  // 1,01 ville ellers stå som "1,0", altså under indsatsen. Fodboldens 1,1
  // står som altid.
  const oddsGulv = String(profil.odds.min).replace('.', ',');
  // LOFTET er profilens værdi gennem den delte helper (oddsLoft) — ikke en
  // nabo-egenskab. `loftHistorie` (= ingen fasekalender) styrer KUN den
  // historiske sætning om loftet, der blev fjernet; om der ER et loft, står
  // her. null = intet loft (fodbold).
  const loft = oddsLoft(game);
  const loftTekst = loft === null ? null : String(loft).replace('.', ',');
  // Under denne sandsynlighed står et udfald til loftet (1/loft). NEDrundet
  // til hele procent, så sætningen altid er sand: ved loft 15 er grænsen
  // 6,67 %, og «under 7 %» ville omfatte udfald (6,8 %), der IKKE klippes.
  const loftPct = loft === null ? null : Math.floor(100 / loft);
  // Sportens ord ("Dagens konge" i håndbold) — fra registret, ikke en if.
  const ord = sportOrd(game);
  // EVNERNE, guiden gater på. Uden fasekalender, med hjemmebane, med
  // live-stilling og uden knockout — Superligaen og Premier League — står
  // hver sætning præcis som før.
  //   kal     turnering med faser: «dag» for «runde», «turneringen» for
  //           «sæsonen», og ingen liga-begreber (udsatte kampe over flere
  //           uger, start midt i sæsonen, storklub/oprykker).
  //   hjemme  hjemmebane i sporten OG modellen (harHjemmebane).
  //   live    kilden leverer en levende stilling (DIREKTE).
  //   ko      kalenderen har knockout-faser.
  const kal = harFaseKalender(game);
  // PL-FORÅRET (saesonDel 'foraar'): Elo fortsætter fra efterårets slutrating.
  const foraar = game?.saesonDel === 'foraar';
  const tipdage = tipdageOverFlereDatoer(game);
  const o = rundeOrdene(game);
  const hjemme = harHjemmebane(game);
  // Landeflag i stedet for trøjer: trøjeoversigten under Mit hold findes ikke
  // (TroejeOversigt gater på samme evne), og ringen er landets farve.
  const flag = harLandeflag(game);
  // 📊 Grupper: samme evne som fanen (GamePage), så guiden aldrig beskriver
  // eller linker en fane, spilleren ikke har.
  const grupper = harGrupper(game);
  const gp = grupper ? game.grupper : null;
  const faseBestemt = (navn) => ((game.faser || []).find((f) => f.navn === navn)?.bestemt || navn).toLowerCase();
  const live = harLiveStilling(game);
  const kampur = harLiveKampur(game);
  const liveUr = harLiveUr(game);
  const ko = harKnockout(game);
  const startOrd = kal ? 'startdag' : 'startrunde';
  const startOrdet = kal ? 'startdagen' : 'startrunden';
  // Loftets historie er en LIGA-historie (Superligaen og Premier League
  // havde loftet); en turnering har aldrig haft det.
  const loftHistorie = !kal;
  // Eksemplerne på knockout-stillingen BYGGES af samme funktion som kortet,
  // så forkortelserne her ikke kan drive fra dem på kampkortet.
  const koEf = stillingTekst({ homeGoals: 30, awayGoals: 30, slut: { home: 35, away: 34, afgjort: 'forlaenget' } });
  const koStr = stillingTekst({ homeGoals: 28, awayGoals: 28, slut: { home: 33, away: 31, afgjort: 'straffe' } });
  return (
    <div>
      <p style={{ color: 'var(--c-muted)', margin: '0 0 1rem', fontSize: '0.95rem' }}>
        Alt om at tippe her — fra dit {kal ? 'daglige' : 'ugentlige'} flow til point, bonus, Elo og mini-ligaer.
      </p>

      {/* Det daglige/ugentlige flow først — så resten er detaljerne. */}
      <Section emoji="🗓️" title={`Sådan forløber en ${o.runde}`}>
        <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Før kampene:</strong> På <Tab fane="tip">Tip</Tab> sætter du 1X2 på {o.rundens} kampe — du kan rette
            frit indtil hver kampstart. Jo flere kampe du tipper, jo større kan combi-bonussen blive. Brug evt.
            {' '}<strong>Chancen</strong> på den kamp, du har bedst fornemmelse for.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Mens der spilles:</strong> Følg {game?.standings ? (
              <>den officielle <Tab fane="tabel">⚽ Tabel</Tab> og jeres indbyrdes</>
            ) : grupper ? (
              <>grupperne under <Tab fane="grupper">📊 Grupper</Tab> og jeres indbyrdes</>
            ) : (
              <>jeres indbyrdes</>
            )}
            {' '}<Tab fane="stilling">🏆 Stilling</Tab>. Når en kamp er <strong>gået i gang</strong>, står det
            {' '}under hver 1/X/2-knap på <Tab fane="tip">Tip</Tab>, {/* Ligaen for alle (QC på 45c21f0):
                «i dine ligaer … de kan se dit» lovede mere fortrolighed, end
                reglerne giver — med ligaen for alle er det HELE spillet. */}
            {harAlleLiga(game) ? (
              <span data-testid="hjaelp-alle-hvem">hvem der valgte hvad — dine egne ligakammerater først
                {' '}(du selv som <em>Dig</em>). Er du med i «{ALLE_LIGA_NAVN}», er det hele spillet: alle i
                {' '}spillet kan se dit, og du kan se deres.</span>
            ) : (
              <>hvem i dine ligaer der valgte hvad (du selv som <em>Dig</em>) — og de kan se dit.</>
            )} Efter kampen står de, der ramte, med fed grøn. Du kan også
            {' '}klikke på et navn i
            {' '}<Tab fane="stilling">🏆 Stilling</Tab> og se den spillers tip på <strong>alle</strong> afgjorte
            kampe — og de kan se dine på samme måde. Før kampstart er alles tips skjult, så ingen kan
            kigge efter.
          </li>
          {/* KUN MED LEVENDE STILLING. Uden den lovede guiden et rødt
              DIREKTE, kortet aldrig viser. */}
          {live && (
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Mens kampen spilles:</strong> Stillingen står mellem holdnavnene med et rødt
            {' '}<em>DIREKTE</em> og halvlegen, og den opdaterer sig selv hvert minut — du behøver ikke
            hente siden igen.
            {/* Kampur-kilder (dame-EM) viser kampuret og sidste målscorer i
                stedet for klokkeslættet — guiden følger kortet. Fodboldens ur
                (game.liveUr, begge ligaer i dag) har ingen scorer-linje. */}
            {kampur ? (
              <>
                {' '}Under tallet står kampuret: det minut, kampen var nået til ved seneste opdatering (det
                kan halte et minut efter). Står uret stille, er tiden stoppet, fx ved en timeout. I pausen
                står der <em>ved pausen</em>. Når tickeren har nået det seneste mål, står scoreren nedenunder — og har et hold scoret
                {' '}{LOEB_MIN} eller flere i træk, står løbet der også. Holder opdateringerne
                op med at komme, skifter uret til klokkeslættet for den sidste, og kortet siger det i stedet
                for at lade som ingenting.
              </>
            ) : liveUr ? (
              <>
                {' '}Under tallet står kampens minut, fx <em>22′</em> — i tillægstid <em>45+2′</em>, og i
                pausen <em>ved pausen</em>. Minuttet er fra seneste opdatering og kan halte et minut efter.
                Holder opdateringerne op med at komme, står klokkeslættet for den seneste i stedet, og
                kortet siger det i stedet for at lade som ingenting. Har kilden intet brugbart minut, fx
                under straffesparkene, står klokkeslættet også.
              </>
            ) : (
              <>
                {' '}Under tallet står klokkeslættet for seneste opdatering; holder den op med at
                komme, siger kortet det i stedet for at lade som ingenting.
              </>
            )}
          </li>
          )}
          {live ? (
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Når kampen er slut:</strong> Ved slutfløjt bliver stillingen stående, og kortet
            skifter til <em>Slut · afventer facit</em> — tallet forsvinder ikke. Så lander slutresultatet,
            det rigtige 1X2 markeres, og dine point afregnes i samme øjeblik. Alt kommer fra
            {' '}{kal ? 'turneringens officielle system' : 'ligaens eget system'}, så der kan gå et minut eller to, hvor kampen er slut, uden at resultatet er nået frem.
          </li>
          ) : (
          <li style={{ marginBottom: '0.4rem' }} data-testid="hjaelp-uden-live">
            <strong>Når kampen er slut:</strong> Stillingen vises ikke undervejs. Når slutresultatet
            lander på <Tab fane="tip">Tip</Tab>, markeres det rigtige 1X2, og dine point afregnes i samme
            øjeblik.
          </li>
          )}
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Efter {o.runden}:</strong> Se dit facit og din træfprocent under <Tab fane="mine">📋 Mine tips</Tab>, og
            hvordan holdenes rating flyttede sig under <Tab fane="elo">📈 Elo</Tab>.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Hvilken {o.runde} lander du på?</strong> <Tab fane="tip">Tip</Tab> bliver stående på den {o.runde}, der
            har en kamp <strong>i gang</strong> — så forsvinder kampen, du sidder og ser, ikke fra skærmen. Ellers
            viser den {o.runden} med den <strong>næste kamp</strong>. Vil du videre før tid, bruger du
            {' '}<strong>{rundeKort(game, 'X')} →</strong> øverst; du kan tippe frit {o.i} enhver {o.runde}, der ikke er begyndt.
          </li>
          {/* TURNERINGENS FASER — kun med en fasekalender, og navnene LÆSES
              af kalenderen (ikke en hardkodet liste, der kan blive en
              "lige nu"-løgn). Uden kalender: intet nyt i guiden. */}
          {/* «hver dag har sin egen kupon» er usandt, når en tipdag går over
              to aftener — så siger sætningen TIPDAG, og en linje pr. sådan
              fase forklarer, at runden (og ⚡) dækker begge aftener. */}
          {harFaseKalender(game) && (
            <li style={{ marginBottom: '0.4rem' }} data-testid="hjaelp-faser">
              <strong>Turneringen har faser:</strong> {game.faser.map((f) => f.navn).join(', ')}.
              {' '}{tipdage.length
                ? 'Pointene gøres op pr. tipdag: hver tipdag har sin egen kupon og sin egen combi, og'
                : 'Pointene gøres op pr. spilledag: hver dag har sin egen kupon og sin egen combi, og'}
              {' '}tælleren på <Tab fane="tip">Tip</Tab> siger fx <strong>Dag 1 af {sidsteKalenderRunde(game)}</strong>. En ny fases kampe lægges ind, så snart
              holdene kendes — indtil da står der på <Tab fane="tip">Tip</Tab>, hvornår dens første kamp er.
              {tipdage.map((t) => <span key={t} data-testid="hjaelp-tipdag-flere-datoer">{' '}{t}</span>)}
            </li>
          )}
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>Løbende:</strong> {game?.pulje
              ? <>Afgiv dit <Tab fane="pulje">🎖️ Pulje</Tab>-tip før deadline (én gang), dyst i</>
              : <>Dyst i</>}
            {' '}<Tab fane="ligaer">👥 Ligaer</Tab> med vennerne, og vælg dit navn og hold under <Tab fane="profil">🙂 Navn og hold</Tab>.
          </li>
          {/* En LIGA-regel: en sæson kan være i gang, når spillet åbner. En
              turnering med fasekalender begynder på dag 1 (formkontrollen
              kræver det), så punktet ville forklare noget, der ikke sker. */}
          {!kal && (
          <li>
            <strong>Spillet kan starte midt i sæsonen.</strong> Runder <em>før</em> spillets startrunde
            vises ikke og giver ingen point — så alle er med fra samme runde. Derfor kan runde 1 mangle,
            hvis spillet først begynder ved runde 2. Det er hele runder, aldrig halve: en runde kan ligge
            spredt over flere uger, hvis en kamp er udsat, og de udsatte kampe følger stadig deres runde,
            når spillet afgør, hvad der tæller med.
          </li>
          )}
        </ul>
      </Section>

      <Section emoji={ord.emoji} title="Tip kampene (1X2)">
        {/* Uden hjemmebane er «hjemmesejr» et ord uden indhold: 1 er bare
            det hold, der står først på kampkortet. */}
        På <Tab fane="tip">Tip</Tab> gætter du udfaldet af hver kamp {o.iRunden}: {hjemme ? (
          <><strong>1</strong> (hjemmesejr),
          {' '}<strong>X</strong> (uafgjort) eller <strong>2</strong> (udesejr).</>
        ) : (
          <><strong>1</strong> (det første hold på kampkortet vinder),
          {' '}<strong>X</strong> (uafgjort) eller <strong>2</strong> (det andet hold vinder).</>
        )} Du kan rette dit tip helt
        indtil <strong>kampstart</strong> — derefter låses netop den kamp. Du behøver ikke tippe hele
        {' '}{o.runden}, og en glemt kamp koster dig ikke combi-bonussen — men hver kamp, du rammer, ganger den op.
        {/* KNOCKOUT-REGLEN (ejerens beslutning §11.1). Gaten er kalenderens
            knockout-faser — aldrig sporten. Eksemplerne bygges af samme
            funktion som kampkortet. */}
        {ko && (
          <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-knockout">
            <strong>{knockoutRegel(game)}</strong> Står den lige efter {ord.ordinaerTid}, er
            {' '}<strong>X</strong> det rigtige tip — også når kampen afgøres i forlængelsen eller på
            straffekast. Kampkortet viser begge stillinger: <strong>{koEf}</strong> ({AFGJORT_KORT.forlaenget}
            {' '}= {AFGJORT_NAVN.forlaenget}) eller <strong>{koStr}</strong> ({AFGJORT_KORT.straffe}
            {' '}= {AFGJORT_NAVN.straffe}). Den første stilling er den, der giver point.
          </p>
        )}
      </Section>

      <Section emoji="🎯" title="Point følger oddsene">
        Du får point <strong>svarende til oddsene</strong> på det udfald, du rammer — afrundet til én
        decimal{TRAEF_BONUS > 0 ? <> — <strong>plus {TRAEF_BONUS} point for at have ramt</strong></> : null}.
        Rammer du en storfavorit til odds 1,3, giver det{' '}
        <strong>{(1.3 + TRAEF_BONUS).toFixed(1).replace('.', ',')} point</strong>; rammer du en
        overraskelse til odds 4,5, giver det{' '}
        <strong>{(4.5 + TRAEF_BONUS).toFixed(1).replace('.', ',')} point</strong>. Forkert tip giver 0.
        {loft === null ? (
        <p style={{ margin: '0.5rem 0 0' }}>
          Oddsene er <strong>1 delt med sandsynligheden</strong> — mindst{' '}
          <strong>{oddsGulv}</strong>, og ellers uden loft. Det betyder, at ethvert
          enkelt tip er lige meget værd i det lange løb: en sikker favorit giver få point ofte, en
          overraskelse giver mange point sjældent. På den <em>enkelte</em> kamp er de tre valg altså
          lige gode.
        </p>
        ) : (
        <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-odds-fair-under-loft">
          Oddsene er <strong>1 delt med sandsynligheden</strong> — mindst{' '}
          <strong>{oddsGulv}</strong> og højst <strong>{loftTekst}</strong>. Under loftet betyder det,
          at ethvert enkelt tip er lige meget værd i det lange løb: en sikker favorit giver få point
          ofte, en overraskelse giver mange point sjældent. På den <em>enkelte</em> kamp er de tre
          valg altså lige gode — medmindre et af dem står til loftet.
        </p>
        )}
        {loft !== null ? (
        <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-odds-loft">
          <strong>Oddsene har et loft på {loftTekst}.</strong> Et udfald, modellen giver under{' '}
          {loftPct} % chance, står til {loftTekst} — mindre end det er værd. Det rammer kun de
          skæveste kampe, og det er med vilje: uden loftet kunne ét ramt langskud afgøre hele
          konkurrencen. Til gengæld er et tip til loftet et dårligere valg end favoritten i samme kamp.
        </p>
        ) : loftHistorie ? (
        <p style={{ margin: '0.5rem 0 0' }}>
          <strong>Der er ikke længere et loft over oddsene.</strong> Tidligere blev alt over 6,00
          skåret ned til 6,00, og det gjorde tre ting: de vildeste langskud var underbetalte, to
          vidt forskellige udfald kunne stå til nøjagtig samme pris, og en Chance på høje odds var
          i praksis et tab. Nu betaler et udfald altid, hvad det er værd — i Superligaen op til
          omkring 8, i Premier League helt op til 24.
        </p>
        ) : (
        <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-intet-loft">
          <strong>Der er intet loft over oddsene.</strong> Et udfald betaler altid, hvad det er
          værd — også det vildeste langskud.
        </p>
        )}
        <p style={{ margin: '0.5rem 0 0' }}>
          <strong>Oddsene kan nå at flytte sig, indtil kampen går i gang.</strong> Efter hvert
          resultat opdateres holdenes styrke, og så friskes oddsene på alle kampe, der ikke er
          begyndt endnu. Ved kampstart låser de. Du <em>låser altså ikke en kurs</em> ved at tippe
          tidligt: det er kampens odds ved kampstart, der gælder — de samme for alle, uanset hvornår
          man har tippet. Så ingen kan hente en fordel ved at komme først.
        </p>
        <p style={{ margin: '0.5rem 0 0' }}>
          <strong>Combi-bonussen</strong> ganger de <strong>rene odds</strong> sammen: rammer du
          to overraskelser til odds 4,5, giver den{' '}
          <strong>{fmtDec(roundComboBonus([4.5, 4.5], 2))}</strong>; rammer du fem favoritter til odds 1,6,
          giver den <strong>{fmtDec(roundComboBonus([1.6, 1.6, 1.6, 1.6, 1.6], 5))}</strong>.
          {/* «nu … stadig» henviser til loftets historie — uden den
              (en turnering) er det bare et loft. */}
          {/* Med et odds-loft er combi IKKE det eneste loft — så siges det ikke. */}
          {loft !== null
            ? <> Den har sit eget loft — på{' '}</>
            : loftHistorie
              ? <> Den er nu det eneste sted i spillet, der stadig har et loft — på{' '}</>
              : <> Den er det eneste sted i spillet, der har et loft — på{' '}</>}
          <strong>{COMBI.LOFT}</strong>.
        </p>
      </Section>

      <Section emoji="⚡" title="Chancen">
        På én kamp pr. {o.runde} kan du bruge <strong>Chancen</strong>: sæt et lille antal point i spil på dit
        1X2-valg. Rammer du, vinder du <strong>indsats × (odds − 1)</strong> oveni; rammer du forkert,
        mister du kun indsatsen. Indsatsen er mellem <strong>{CHANCE.MIN}</strong> og{' '}
        <strong>{CHANCE.MAX_ABS}</strong> point og kan aldrig være mere end{' '}
        {Math.round(CHANCE.CAP_FRACTION * 100)} % af din saldo — så du kan aldrig gå i minus. Indsatsen
        tages fra dine <strong>optjente point</strong>, så du kan først bruge Chancen, når du har samlet
        nogle point.
        {loft !== null && (
        <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-chance-loft">
          Chancen bruger de samme odds, så loftet gælder også her: fuld indsats kan højst give{' '}
          <strong>{CHANCE.MAX_ABS} × ({loftTekst} − 1) = {String(Math.round(CHANCE.MAX_ABS * (loft - 1) * 100) / 100).replace('.', ',')} point</strong> oveni.
          {/* Prisen, ikke kun opsiden (QC, D4): Chancen er kun neutral ved fair
              odds. På et klippet udfald er forventningen indsats × (loft·p − 1)
              — målt i scripts/maal-haandbold.mjs afsnit 8d: −0,03 til −7,57
              pr. Chance på 8, de to skæveste over 90 % af indsatsen. */}
          {' '}Ved fair odds er en Chance hverken et godt eller et dårligt køb i det lange løb. Men på
          et udfald, der står til loftet, er <strong>Chancen et tab i det lange løb</strong> — på
          de skæveste kampe næsten hele indsatsen.
        </p>
        )}
        {loftHistorie && loft === null && (
        <p style={{ margin: '0.5rem 0 0' }}>
          Fordi oddsene ikke længere har et loft, er det her, ændringen mærkes mest. Fuld indsats
          på et udfald til odds 8 giver <strong>56 point</strong>; i Premier League kan en enkelt
          Chance til odds 24 give <strong>187</strong>. Det sker sjældent — og de gange du ikke
          rammer, koster det stadig kun indsatsen.
        </p>
        )}
      </Section>

      <Section emoji="🎰" title={kal ? 'Combi-bonus pr. dag' : 'Combi-runde-bonus'}>
        Oveni pointene pr. kamp får du en <strong>combi-bonus</strong> — som en tæmmet
        bookmaker-kupon. <strong>Sådan beregnes den:</strong> de odds, du <strong>rammer</strong>, ganges
        sammen, og bonussen er <strong>{COMBI.FAKTOR} × kvadratroden</strong> af det produkt, med et loft
        på <strong>{COMBI.LOFT}</strong> point.
        <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.2rem' }}>
          <li><strong>Hver ramt kamp tæller — fra to rigtige og opefter.</strong> Du behøver ikke ramme dem alle. Rammer du kun én, er der ingen kupon at gange; den kamp har allerede fået sine point.</li>
          <li><strong>Du behøver ikke tippe hele {o.runden}.</strong> Har du glemt en kamp, tæller den bare ikke med — den koster dig ikke bonussen. Men hver kamp, du tipper og rammer, ganger den op.</li>
          <li><strong>De forkerte tæller ikke med</strong> i produktet — de trækker heller ikke fra.</li>
        </ul>
        <p style={{ margin: '0.5rem 0 0' }}>
          <em>Eksempel:</em> rammer du odds 1,5 · 2,0 · 3,0, er produktet 9,0, og combi’en giver
          {' '}{COMBI.FAKTOR} × √9,0 = <strong>{fmtDec(bonusAfProdukt(9))} point</strong> oveni.
        </p>
        <p style={{ margin: '0.5rem 0 0' }}>
          Kvadratroden er ikke pynt. Uden den var bonussen så stor, at én heldig {o.runde} afgjorde
          {' '}{o.saesonen} — og så lidt værd ved 4-5 rigtige, at det bedste træk var at tippe favoritter og håbe
          på en perfekt {o.runde}. Nu vokser den <em>jævnt</em>: det kan betale sig at turde en outsider,
          også når man ved, at man ikke rammer {kal ? 'dem alle' : 'alle seks'}.
        </p>

        <h4 style={{ margin: '0.9rem 0 0.3rem', fontSize: '0.92rem' }}>Udbetalingstabel</h4>
        <p style={{ margin: '0 0 0.4rem', color: 'var(--c-muted)', fontSize: '0.86rem' }}>
          Tallene her er <strong>regnet ud af selve formlen</strong>, ikke skrevet af — de kan derfor
          ikke komme til at sige noget andet end det, serveren gør.
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ fontSize: '0.88rem' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Produkt af de ramte odds</th>
                <th style={{ textAlign: 'right' }}>Bonus</th>
              </tr>
            </thead>
            <tbody>
              {PRODUKTER.map((p) => (
                <tr key={p}>
                  <td>{fmtDec(p)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>
                    +{fmtDec(bonusAfProdukt(p))}{bonusAfProdukt(p) >= COMBI.LOFT ? ' (loft)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* EN LIGA-REGEL. En liga-runde kan sprede sig over uger, når en kamp
          bliver udsat; en tipdag i en turnering er én dag — eller to aftener
          i træk (kvartfinalerne), stadig i samme kupon-uge. Kortets
          «🕒 Uden for kuponen» forklarer sig selv, hvis det alligevel sker. */}
      {!kal && (
      <Section emoji="🕒" title="Når en kamp bliver udsat">
        En runde kan blive splittet: fire kampe spilles i weekenden, to bliver rykket en måned. Så ville
        rundens bonus først falde, længe efter alle havde glemt runden.
        <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.2rem' }}>
          <li><strong>Kuponen er rundens kampe i samme uge</strong> — ugen fra tirsdag til mandag, hvor de fleste af rundens kampe ligger.</li>
          <li><strong>De udsatte kampe står uden for kuponen.</strong> De giver 1X2-point præcis som altid, men tæller hverken med i combi’en her eller i en senere runde.</li>
          <li><strong>Chancen følger RUNDEN, ikke kuponen.</strong> Har du brugt din ⚡ i weekenden, er den brugt — også når rundens udsatte kamp spilles en måned senere. Der er én Chance pr. runde, og en splittet runde er stadig én runde.</li>
          <li><strong>Du kan se det på kampen.</strong> Er runden splittet, står der <em>🎯 På kuponen</em> eller <em>🕒 Uden for kuponen</em> på hvert kort, og øverst på <Tab fane="tip">Tip</Tab> står hvilke kampe der er rykket hvorhen.</li>
          <li><strong>Kuponen bliver mindre — men du mister ingenting.</strong> Formlen er den samme, og de udsatte kampe giver stadig deres egne point, når de spilles.</li>
        </ul>
      </Section>
      )}

      <Section emoji="📋" title="Mine tips">
        <Tab fane="mine">📋 Mine tips</Tab> samler alle dine tips {o.runde} for {o.runde} med facit, point pr. kamp og din
        combi-bonus — plus din træfprocent og øverst en opdeling af, hvor pointene kommer fra:
        {' '}{RUBRIKKER.map(({ ikon, navn }, i) => (
          <span key={navn}>
            {i > 0 && ' · '}<strong>{ikon} {navn}</strong>
          </span>
        ))} og i alt. Det er de <strong>samme fire tal</strong> som i stillingen — de kommer fra
        serveren, ikke fra to forskellige regnestykker.
        {/* Rækken med Chancen. To ⚡-tal står på samme række: indsatsen (et
            beløb, uden fortegn) og Chancens del af pointene (en ændring, med
            fortegn). Parentesen er "heraf", ikke et tillæg — kampkortet viser
            de samme to tal som mærker, der LÆGGES sammen, så uden denne
            sætning kan man regne 11,1 + 9 til 20. Og man kan regne 8 + 9, hvis
            ikke det står, at de 9 ER gevinsten på de 8.
            Eksemplet er bygget af samme funktioner som rækken. */}
        <p style={{ margin: '0.5rem 0 0' }} data-testid="hjaelp-chance-maerke">
          Har du brugt ⚡ på en kamp, står din indsats under kampen:{' '}
          <strong>{indsatsTekst(EKS_CHANCE.indsats)}</strong>. Ramte du, står Chancens del i parentes:{' '}
          <strong>✓ {fmtSignedPoints(EKS_CHANCE.tip + EKS_CHANCE.chance)} {chanceDelTekst(EKS_CHANCE.chance)}</strong>
          {' '}betyder {fmtPoints(EKS_CHANCE.tip + EKS_CHANCE.chance)} point for kampen i alt —{' '}
          <strong>heraf</strong> {fmtPoints(EKS_CHANCE.chance)} fra Chancen og {fmtPoints(EKS_CHANCE.tip)} for tippet.
          {' '}De {fmtPoints(EKS_CHANCE.chance)} er gevinsten på de {EKS_CHANCE.indsats} til odds {fmtDec(EKS_CHANCE.odds)};
          {' '}indsatsen selv lægges ikke til. Ramte du forkert, mister du indsatsen:{' '}
          <strong>✗ {fmtSignedPoints(-EKS_CHANCE.indsats)}</strong>.
        </p>
      </Section>

      <Section emoji="🏆" title="Stilling & tabel">
        <Tab fane="stilling">🏆 Stilling</Tab> viser jeres indbyrdes kamp — de samlede point for de spillere, du
        {' '}<strong>deler liga med</strong>. Er du ikke med i en liga endnu, er der ingen at måle dig
        mod: opret eller tilmeld dig én under <Tab fane="ligaer">👥 Ligaer</Tab>. Er du med i <strong>flere
        ligaer</strong>, kan du vælge én ad gangen øverst — så tælles placeringerne forfra inden
        for den liga; uden et valg vises alle dine ligakammerater på spillets egen skala. Er du
        kun med i <strong>én</strong> liga, er stillingen altid dén ligas.
        {/* Ligaen for alle — KUN med evnen (harAlleLiga, samme gate som
            tilmeldings-triggeren). Teksten siger, at standarden er ens EGNE
            ligaer (ligaFelt.js), og at hele feltet er et valg. */}
        {harAlleLiga(game) && (
          <span data-testid="hjaelp-alle-liga">
            {' '}Alle i spillet er desuden med i ligaen <strong>«{ALLE_LIGA_NAVN}»</strong> — du kommer med
            {' '}automatisk, når du tilmelder dig. Så længe du er med i den, kan <strong>alle i spillet</strong>
            {' '}se dit navn, dine point og — efter kampstart — dine tips. I sætningerne om «én liga» og «flere
            {' '}ligaer» ovenfor tæller den ikke med: stillingen viser stadig dine egne ligaer først, og hele
            {' '}feltet vælger du øverst. Vil du ikke
            {' '}være med, forlader du den under <Tab fane="ligaer">👥 Ligaer</Tab> og kan melde dig ind igen
            {' '}samme sted. Dens væg er Runde-Bottens — dér skriver kun botten.
          </span>
        )}
        {' '}En liga kan desuden have
        sin egen <strong>{startOrd}</strong>: så tæller kun
        {' '}{o.runder} fra den og frem i ligaens stilling — hele {o.runder}, aldrig halve, så en udsat kamp
        følger sin {o.runde}. Ligaens ejer sætter den under <Tab fane="ligaer">👥 Ligaer</Tab>, og den
        står på liga-kortet.{game?.pulje && <>{' '}Starter ligaen efter {rundeOrd(game, puljeMaksStartRunde(game))}, tæller
        puljebonussen ikke med — den blev tippet før {puljeTippetFoer(game)}, så nye medlemmer kunne ikke være med.</>}
        {' '}Din <strong>saldo</strong> øverst er altid spillets samlede — det er den, Chancen må satse af.
        <ul style={{ margin: '0.5rem 0', paddingLeft: '1.2rem' }}>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>{o.Rundens} point</strong> — tallet under totalen er, hvad du har hentet {o.i} den
            seneste {o.runde} med et afgjort tip — som regel den, der er i gang. Det er
            {' '}<strong>levende</strong>: det vokser, efterhånden som kampene
            afgøres, så føringen {o.iRunden} kan skifte, indtil den sidste kamp er spillet. Et
            {' '}<strong>🔥</strong> brænder hos den, der har flest indtil videre — står to lige, brænder
            det hos dem begge. Har hele feltet tabt {o.runden}, er der ingen ild. En <strong>–</strong>
            {' '}betyder, at ingen af dine tips {o.iRunden} er afgjort endnu — har du ramt forbi, står
            der 0 (eller minus, hvis du tabte Chancen).
            {' '}Med knappen <strong>{rundeKort(game, 'N')}</strong> over podiet (N er den seneste {o.runde} med et
            afgjort tip) ser
            du {o.runden} alene: sorteret efter {o.rundens} point, og placering og point fra Samlet står med
            småt under. Dér er der hverken pil eller 🔥 — placeringen siger, hvem der fører indtil
            videre — og <strong>Samlet</strong> bringer dig tilbage.
            {' '}I Samlet: <strong>pilen</strong> ved din placering i listen måler den <strong>samme
            {' '}{o.runde}</strong>: den viser, hvad {o.runden} har gjort ved din placering. Står der ingen pil,
            har du holdt din plads — også selv om du har hentet mange point, for det kan alle andre
            have gjort. De tre på podiet har ingen pil; dér vises kun medalje, point og {o.rundens} tal.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>👑 {ord.rundeKonge}</strong> — hvem har vundet flest <strong>hele</strong> {o.runder}? En {o.runde}
            {' '}tæller først, når hver eneste af dens kampe har facit, så en udsat kamp udskyder kåringen.
            Står to lige, deler de sejren. Det er en anden pokal end tabellen: man kan vinde fire {o.runder}
            {' '}og alligevel ligge midt i feltet. Bemærk forskellen på 🔥 i listen: den er
            <strong> foreløbig</strong> og flytter sig, mens {o.runden} spilles — kronen her er
            <strong> endelig</strong> og tælles først, når {o.runden} er helt færdig. Derfor to
            forskellige tegn.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>⚡ Chance-kongen</strong> — hvem står bedst? Er nogen i minus, står den modigste af dem også. Kortet viser altid
            <strong> hele {o.saesonen}</strong>, også når du kigger på en liga med {startOrd} — derfor kan tallet
            afvige fra Chancen-kolonnen i regnskabet, som tæller fra ligaens start, og derfor står der
            &quot;hele {o.saesonen}&quot; på kortet.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>⚔️ Jer to imellem</strong> — klik på et navn i stillingen og fold den ud: de kampe,
            hvor I to valgte <strong>forskelligt</strong>, og hvem der fik ret. De kampe, I var enige om,
            er ét tal — dér stod I side om side.
          </li>
          <li style={{ marginBottom: '0.4rem' }}>
            <strong>🧮 Hvor kommer pointene fra?</strong> — knappen bytter listen ud med et regnskab, hvor
            hver spillers point er delt i {RUBRIKKER.map(({ ikon, navn, hjaelp }, i) => (
              <span key={navn}>
                {i > 0 && (i === RUBRIKKER.length - 1 ? ' og ' : ', ')}
                <strong>{ikon} {navn}</strong> ({hjaelp.replace(/\.$/, '').toLowerCase()})
              </span>
            ))}. Summen kan afvige lidt fra totalen — så står forklaringen under tabellen, og totalen
            er den rigtige. Kigger du på en liga med {startOrd}, regner tabellen som ligaen: kun
            {' '}{o.runderne} fra {startOrdet} tæller, og puljen kun når ligaen tæller den — så I alt er det
            samme tal som i stillingen. Spillets samlede regnskab for en spiller ser du ved at klikke
            på navnet.
          </li>
          <li>
            <strong>Klik på et navn</strong> — så folder du den spillers tips ud {o.runde} for {o.runde}, med facit
            og udbytte, for alle kampe der er <strong>afgjort og gået i gang</strong>. Det virker begge
            veje: {harAlleLiga(game) ? (
              <span data-testid="hjaelp-alle-begge-veje">alle, du deler en liga med, kan se dine på samme
                {' '}måde — er du med i «{ALLE_LIGA_NAVN}», er det hele spillet.</span>
            ) : (
              <>de andre i dine ligaer kan se dine på samme måde.</>
            )}
          </li>
        </ul>
        {/* SÆTNINGEN BAR TO PÅSTANDE, og kun den ene var stadig sand.
            "Stillingen viser spillets point" holdt, da fanen altid regnede fra
            runde 1 — nu følger den ligaens startrunde, når man er i én liga.
            Liga-spørgsmåls-forbeholdet er derimod uændret rigtigt, så
            sætningen er skrevet om, ikke slettet. */}
        Bemærk, at eventuelle <strong>liga-spørgsmål</strong> ikke tælles med i stillingen —
        de lægges kun oveni på ligaens egen side under
        {' '}<Tab fane="ligaer">👥 Ligaer</Tab>, så rækkefølgen dér kan være en anden.
        {/* Samme gate som selve fanen (standings, ikke pulje): guiden må ikke
            beskrive og linke en fane, spilleren ikke har — "hentet direkte fra
            ligaen" ville være usandt i et spil uden synk. */}
        {game?.standings && (
          <>
            {' '}<Tab fane="tabel">⚽ Tabel</Tab>
            {pulje?.tabelDeling ? (
              <>
                {' '}viser den <strong>officielle stilling</strong> (hentet direkte fra ligaen), delt op i
                mesterskabsspil (top {pulje.poolSize}) og nedrykningsspil (bund {pulje.poolSize}). Det er den,
                pulje-tippet afgøres på.
              </>
            ) : (
              <>
                {' '}viser ligaens <strong>officielle stilling</strong> (hentet direkte fra ligaen).
              </>
            )}
          </>
        )}
        {/* GRUPPERNE (samme evne som fanen). Q13: pointtallet står der, for
            spillerne kender 3 for en sejr fra fodbold, og P-kolonnen ville
            ellers se forkert ud. Tallene kommer fra game.grupper.point. */}
        {grupper && (
          <>
            {' '}<Tab fane="grupper">📊 Grupper</Tab> viser gruppetabellerne, regnet af kampenes resultater her i
            {' '}spillet: <strong>{gp.point.sejr} point for en sejr, {gp.point.uafgjort} for uafgjort</strong>. Står
            {' '}holdene lige på point, tæller de indbyrdes kampe først og derefter målforskellen.
            {gp.faser[1] && (
              <>
                {' '}I {faseBestemt(gp.faser[1].fase)} tæller resultaterne fra {faseBestemt(gp.faser[0].fase)} mod de
                {' '}andre hold fra samme gruppe, der også gik videre, med. {faseBestemt(gp.faser[1].fase).replace(/^./, (c) => c.toUpperCase())}s
                {' '}grupper fylder sig selv, når kampene er lagt ind — indtil da står der, hvilke grupper de kommer fra.
              </>
            )}
          </>
        )}
      </Section>

      {/* Kun spil, hvis KILDE kan levere målchancer. Gaten er spil-bred og
          ikke pr. kamp: guiden er en regelbog for ét spil, og den må ikke
          forklare et tal, spillet aldrig får. Selve tallet på kampkortet
          gates derimod pr. kamp — en netop afsluttet kamp mangler det, til
          sweep'et har kørt. To gates om to forskellige spørgsmål. */}
      {/* Gaten er EVNEN og ikke felterne — samme skel som xG's to gates: en
          regelbog må ikke forklare noget, spillet aldrig får, mens selve
          tallene på kampkortet gates pr. kamp, fordi en netop afsluttet kamp
          mangler dem, til sweep'et har kørt. */}
      {harKampdetaljer(game) && (
        <Section emoji="⚽" title="Halvleg, målscorere og tilskuertal">
          Når en kamp er afgjort, står der tre ting mere på
          {' '}<Tab fane="tip">Tip</Tab>: <strong>stillingen ved pausen</strong> under
          slutresultatet, <strong>hvem der scorede</strong> og i hvilket minut, og
          {' '}<strong>hvor mange der var på stadion</strong>.
          <p style={{ margin: '0.5rem 0 0' }}>
            Halvlegsstillingen er den sjoveste af dem, fordi spillet er 1X2: står der
            {' '}<strong>2-1 (1-1)</strong>, havde alle, der tippede X, ret i 45 minutter.
            Vi har målt det på spillenes egne kampe — udfaldet ved pausen var et andet end
            ved slutfløjt i <strong>næsten hver anden kamp</strong>.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            <strong>Mens kampen spilles</strong>, står målene også under den levende
            stilling — normalt inden for et par minutter efter, at bolden er inde. Et mål, VAR tager
            tilbage, forsvinder ikke: det bliver stående, overstreget og mærket
            {' '}<em>annulleret (VAR)</em>. Halter listen efter stillingen, dæmpes den,
            til den er indhentet.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            Et <strong>selvmål</strong> er mærket med rødt, og navnet i parentes er
            det hold, spilleren <strong>selv</strong> spiller for. Hvem målet gavnede,
            står allerede i stillingen til venstre — så der ville parentesen bare
            gentage sig selv.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            <strong>Det ændrer ingenting.</strong> Point følger slutresultatet og kun det.
            Halvlegen er en sjov detalje at drille hinanden med, ikke et regnskab —
            der findes ingen point for at have ført ved pausen, og der kommer ikke nogen.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            Tallene kommer fra en anden kilde end resultaterne og hentes, så snart
            resultatet er landet — normalt inden for et par minutter efter slutfløjt.
            Mangler de på et kampkort, er de ikke nået frem endnu — eller de to
            kilder er uenige om, hvordan kampen endte, og så viser vi hellere ingenting
            end noget forkert.
          </p>
        </Section>
      )}

      {harXg(game) && (
        <Section emoji="🎯" title="Målchancer (xG)">
          Efter en kamp står der <strong>xG (målchancer)</strong> under scoren på
          {' '}<Tab fane="tip">Tip</Tab>. Tallet siger, hvor gode chancer hvert hold skabte —
          en tam afslutning fra kanten tæller lidt, en fri chance foran mål tæller meget.
          Et hold kan altså vinde 1-0 og have de dårligste chancer, eller tabe efter at
          have spillet sig til mest.
          <p style={{ margin: '0.5rem 0 0' }}>
            Det er <strong>en beskrivelse af, hvad der skete</strong> — ikke et bud på, hvem der
            burde have vundet. Vi har målt det på spillenes egne kampe: chancerne pegede på det
            modsatte hold i <strong>mere end hver tredje</strong> afgjorte kamp (målt 30. august
            2026 på 37 kampe — tallet flytter sig, som sæsonen skrider frem). Noget, der rammer
            forbi så ofte, kan fortælle en historie om en kamp, men det kan ikke afgøre den.
            Kampens facit er facit, og dine point følger facit.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            Står der ingen målchancer, har kilden dem ikke endnu. De hentes nogle timer efter
            kampen, og natten over kan der gå længere. Der står aldrig 0,0 for et tal, vi mangler.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            {/* IKKE "over sæsonen": Premier League-spillet dækker runde 1-18 af
                38, så ordet var usandt for halvdelen af spillerne. Samme regel
                som i hold-listen selv. */}
            På holdsiden står holdets mål og målchancer i dette spil — begge tal over
            <strong> de samme kampe</strong>, så de kan sammenlignes. Under Elo-tabellen på
            {' '}<Tab fane="elo">Elo</Tab> står alle holdene i samme opgørelse, sorteret efter
            forskellen <strong>pr. kamp</strong>: holdene har spillet forskelligt mange kampe,
            så en sammenlagt forskel ville sætte holdet med mindst data yderst. Listen dukker
            først op, når mindst fire hold har tre kampe med målchancer.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}>
            Var en kamp i runden særligt skæv, står den som <strong>🎲 Rundens vildeste</strong> på
            {' '}<Tab fane="tip">Tip</Tab>. Den dukker kun op, når forskellen er stor — cirka
            hver anden runde. Der står ingen dom om, hvem der blev snydt; kun hvad der skete.
          </p>
        </Section>
      )}

      <Section emoji="📈" title="Elo på kampkortet">
        På <Tab fane="tip">Tip</Tab> står begge holds <strong>styrke-rating</strong> under kampen sammen med de
        seneste op til fem {kal ? 'dages' : 'runders'} udvikling (▲/▼ pr. {o.runde} — samme betydning som i Elo-tabellen).
        Ratingen er holdets styrke <strong>efter seneste hele {o.runde}</strong> — den er ikke et bud på
        netop denne kamp. Hvem der er favorit, kan du læse direkte på 1X2-knapperne: der står, hvor
        mange point hvert udfald giver.{hjemme && <> De tal er ikke bare forskellen i rating — hjemmebanen tæller
        også med.</>}
      </Section>

      <Section emoji="📈" title="Elo-tabellen">
        På <Tab fane="elo">📈 Elo</Tab> kan du følge holdenes <strong>styrke-rating</strong> hele {o.saesonen}. Efter hver
        færdigspillet {o.runde} kommer der en ny kolonne forrest med den nye rating og en pil, der viser
        udviklingen. Elo-ratingen er også det, <strong>oddsene bygger på</strong>.
        <p style={{ margin: '0.5rem 0 0' }}><strong>Sådan beregnes Elo:</strong></p>
        <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.2rem' }}>
          {/* «Storklub» og «oprykker» er LIGA-ord; en turnering har hverken
              det ene eller det andet. */}
          {kal ? (
          <li><strong>Holdene starter ikke alle på {START}.</strong> {START} er blot det neutrale
            nulpunkt. Hvert hold får en <strong>start-rating</strong>, vi har beregnet ud fra holdets
            resultater ved de seneste slutrunder — så en favorit starter <em>over</em> {START} og en
            outsider <em>under</em>. Derfor er favoritter og outsidere forskellige allerede fra første kamp.
            {/* To undtagelser fra «beregnet ud fra resultaterne» (D4, holdfilen):
                et hold uden slutrunder bag sig og værtens fordel. Teksten siger
                «kan», fordi den gælder enhver turnering — om der er et nyt hold
                eller en vært, står i holdenes data, ikke her. */}
            {' '}<span data-testid="hjaelp-start-undtagelser">Et hold <strong>uden slutrunder</strong> bag sig
            får en fast start-rating under {START}, for nye hold klarer sig typisk dårligere end nulpunktet.
            Og spiller en <strong>værtsnation</strong> hjemme, kan der være lagt en værtsfordel ind i
            dens start-rating.</span></li>
          ) : foraar ? (
          // FORÅRET FORTSÆTTER fra efterårets slutrating (ejerens beslutning
          // 27/12) — samme ord som Elo-fanen og hjælpesiden.
          <li data-testid="hjaelp-foraar-elo"><strong>Holdene starter ikke alle på {START}.</strong> {START} er blot
            det neutrale nulpunkt. Foråret er sæsonens anden halvdel, så hvert hold starter på sin
            {' '}<strong>slutrating fra efteråret</strong> — regnet af efterårets kampe på præcis samme måde
            som nedenfor. Holdenes point i tabellen fortsætter også; <em>dine</em> point starter på 0.</li>
          ) : (
          <li><strong>Holdene starter ikke alle på {START}.</strong> {START} er blot det neutrale
            nulpunkt. Hvert hold får en <strong>start-rating</strong>, vi har beregnet ud fra de
            <strong> sidste 3 års resultater</strong> plus en vurdering af holdets aktuelle styrke — så en
            storklub starter <em>over</em> {START} og et oprykker-/svagt hold <em>under</em>. Derfor
            er favoritter og outsidere forskellige allerede fra første kamp.</li>
          )}
          {/* HJEMMEBANEN KUN, HVOR DEN FINDES (evnen harHjemmebane). Uden den
              sagde guiden «hjemmebanefordel på ~0 point … ikke 50/50 …
              takket være hjemmebanen» — tre påstande, der modsagde tallet. */}
          {hjemme ? (
          <li>Før en kamp regnes en <strong>forventning</strong> til hjemmeholdet ud fra forskellen i rating
            {' '}plus en <strong>hjemmebanefordel på ~{HFA}</strong> point. To hold med samme rating er altså
            ikke 50/50 — hjemmeholdet forventes at tage omkring {hjemmeLige} % takket være hjemmebanen.</li>
          ) : (
          <li data-testid="hjaelp-neutral-bane">Før en kamp regnes en <strong>forventning</strong> ud fra
            forskellen i rating — og kun den: der lægges ingen hjemmebanefordel oven i den enkelte
            kamp. To hold med samme rating står altså lige.{/* En vært findes kun i en
            turnering (samme gate som start-rating-teksten ovenfor). */}{kal && <> En eventuel værtsfordel ligger allerede i
            værtens start-rating og regnes ikke med igen.</>}</li>
          )}
          <li>Efter kampen flyttes rating mod resultatet: <em>ny rating = gammel + {K} ×
            (resultat − forventning)</em>, hvor resultat er 1 (sejr), ½ (uafgjort) eller 0 (nederlag).
            Vinderens point lægges til, taberens trækkes fra — lige meget begge veje.</li>
          <li>Jo mere <strong>overraskende</strong> resultatet er, jo større er udsvinget (slår en outsider
            en favorit, rykker det meget; vinder favoritten som ventet, rykker det lidt).</li>
        </ul>
        <p style={{ margin: '0.5rem 0 0' }}>
          <em>Eksempel 1 — jævnbyrdige:</em> to lige stærke hold (forventning 50 %). Vinder {hjemme ? 'hjemmeholdet' : 'det ene hold'},
          får det {K} × (1 − 0,5) = <strong>+{Math.round(K * 0.5)}</strong> point, og {hjemme ? 'udeholdet' : 'det andet'}
          {' '}−{Math.round(K * 0.5)}.
        </p>
        <p style={{ margin: '0.35rem 0 0' }}>
          <em>Eksempel 2 — outsider slår favorit:</em> favoritten er ventet til at vinde med 80 %, outsideren
          har altså kun 20 % forventning. Vinder outsideren alligevel, får den {K} × (1 − 0,2) =
          {' '}<strong>+{Math.round(K * 0.8)}</strong> point, og favoritten
          {' '}<strong>−{Math.round(K * 0.8)}</strong> — et langt større udsving end mellem jævnbyrdige
          hold, netop fordi resultatet var overraskende.
        </p>
      </Section>

      <Section emoji="🏟️" title="Holdsiden">
        {/* «den officielle tabel» kun, hvor fanen findes (samme gate som
            Tabel-fanen og guidens øvrige henvisninger til den). */}
        {/* Trøjeoversigten nævnes kun, hvor den findes: et flag-spil har den
            ikke (samme evne som TroejeOversigt). */}
        <strong>Klik på et holdnavn</strong> — {flag ? (
          <>i Elo-tabellen{game?.standings ? ', i den officielle tabel' : ''}{grupper ? ', i grupperne' : ''} eller på et kampkort</>
        ) : (
          <>i Elo-tabellen,{game?.standings ? ' i den officielle tabel,' : ''}{grupper ? ' i grupperne,' : ''} i
            trøjeoversigten under <Tab fane="profil">🙂 Navn og hold</Tab> eller på et kampkort</>
        )} — så får du
        holdets egne tal i dette spil: form, {hjemme ? 'hjemme og ude, ' : ''}mål, og hvor stort holdet vinder,
        når det vinder. Nederst står holdets kampe i dette spil — klik på en række, og du lander
        på kampens kort på Tip-fanen.
        <p style={{ margin: '0.5rem 0 0' }}>Nogle af tallene er værd at forklare:</p>
        <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.2rem' }}>
          <li><strong>Mod oddsenes favorit.</strong> Hvor ofte holdet var favorit og holdt, og hvor
            ofte det vandt som udfordrer. Favoritten er den, der havde lavest odds i kampen.
            Har holdet aldrig været favorit, står der ingenting — en brøk med nul i nævneren er
            ikke et resultat.</li>
          {/* Kortet findes kun med målchancer (HoldSide: xgTal) — samme
              evne som guidens xG-afsnit. */}
          {harXg(game) && (
          <li><strong>Mål og målchancer (xG).</strong> Hvad holdet scorede og lukkede ind, ved
            siden af hvor gode chancer der var i begge ender. Begge kolonner dækker de samme
            kampe — ellers ville en manglende måling ligne en overpræstation. Der står ingen dom
            om, hvorvidt holdet har været heldigt; to rækker tal, og så dømmer du selv.</li>
          )}
          <li><strong>Mod modellens forventning.</strong> Holdets point målt mod det, styrketallene
            ventede. Står der <em>+4 point efter 12 kampe</em>, har holdet hentet fire point mere,
            end modellen regnede med. Det er <strong>vores egen model</strong>, ikke rigtige
            bookmakerodds.</li>
        </ul>
        <p style={{ margin: '0.5rem 0 0', color: 'var(--c-muted)' }}>
          {/* Spejlet for foråret (gate: saesonDel, data — ikke navnet). */}
          Tallene gælder <strong>dette spil</strong>{kal ? '.' : foraar ? <> — ikke hele sæsonen. Efterårets
          kampe tæller ikke i forårets point, men Elo starter fra efterårets slutrating.</> : <> — ikke hele sæsonen. Er spillet kun et
          efterår, tæller forårets kampe ikke med.</>} Og tidligt i et spil er tallene tynde: derfor
          står der altid, hvor mange kampe de bygger på, og nogle af kortene dukker først op,
          når der er nok at regne på.
        </p>
      </Section>

      {/* Kun spil MED pulje (samme gate som selve fanen i GamePage). En guide,
          der forklarer en fane, spillet ikke har, er en forkert regelbog. */}
      {pulje && (
        <Section emoji="🎖️" title="Bonus: pulje-tip">
          {/* MELLEMRUMMET FØR GRENEN ER EKSPLICIT. JSX fjerner et linjeskift
              mellem tekst og {…}, så «.» + linjeskift + {grenen} gav
              «mesterskabsspillet.Afgøres på» for Superligaen (modstander-fund
              R1). En runde-pulje NÅR semifinalerne; den «står» ikke i dem. */}
          På <Tab fane="pulje">🎖️ Pulje</Tab> forudsiger du de <strong>{pulje.poolSize} hold</strong>, der {rundePulje ? 'når' : 'står i'}
          <strong> {pulje.labels.top}</strong>
          {pulje.nedSize > 0 && <> — og de <strong>{pulje.nedSize}</strong>, der hænger i <strong>{pulje.labels.ned}</strong></>}.
          {' '}{rundePulje
            ? <>{rundePulje.afgoeres} Hvert hold, du rammer, giver</>
            : <>Afgøres på {pulje.labels.facit}: hvert hold, der står rigtigt, giver</>}
          {' '}<strong>+{pulje.perTeam} point</strong>
          {pulje.perfectBonus > 0 && <>, og en perfekt række giver <strong>+{pulje.perfectBonus}</strong> i bonus</>}.
          Deadline sættes af arrangøren og vises på fanen.
          {/* SYNLIGHEDSREGLEN SKAL STÅ HER, ligesom liga-spørgsmålene har
              deres ("Andres svar er skjult, indtil spørgsmålet lukker").
              Puljen fik en ny synlighedsregel med afsløringen, og den skal
              kunne læses i regelbogen — ikke opdages på fanen. Kredsen er
              SPILLET, ikke ligaen: det er reglens grænse, og fladen må ikke
              love mere fortrolighed, end reglen bærer. */}
          {' '}Indtil deadline er dit tip skjult for alle andre. Efter deadline kan alle i spillet
          se hinandens pulje-tip på fanen — hvilke hold flest tror på, hvem der står alene med
          et hold, og {rundePulje
            ? <>når {pulje.labels.top} er lagt ind, hvordan det gik i din liga</>
            : <>hvordan puljen står lige nu i din liga</>}.
          {/* Kun for en runde-pulje med en anden fase. Ikke point — og
              sætningen siger det, for netop dér kunne den misforstås. */}
          {pulsOrd && (
            <span data-testid="hjaelp-stadig-med">
              {' '}Undervejs står der på fanen, hvor mange af dine {antalOrd(pulje.poolSize)} hold der
              stadig er med: et hold står som ude (og streget over i holdtabellen), når {pulsOrd} er lagt
              ind uden det — og igen ved hver fase derefter. Det er ikke point; dem giver kun {pulje.labels.top}.
            </span>
          )}
        </Section>
      )}

      <Section emoji="👥" title="Mini-ligaer">
        På <Tab fane="ligaer">👥 Ligaer</Tab> kan du oprette en privat liga (du får en <strong>invitationskode</strong>)
        eller deltage med en kode fra en ven. I ligaen dyster I på jeres egen stilling, og hver liga har en
        {' '}<strong>væg</strong>, hvor I kan skrive sammen undervejs.
        <p style={{ margin: '0.5rem 0 0' }}>
          <strong>Liga-spørgsmål:</strong> den, der oprettede ligaen, kan stille jeres egne spørgsmål
          (&quot;hvem bliver topscorer?&quot;) med deadline og pointværdi. Andres svar er skjult, indtil
          spørgsmålet lukker — så ingen kan skrive af. Point fra spørgsmål tæller <em>kun</em> i den liga og
          vises som <strong>(+X❓)</strong> i liga-stillingen.
        </p>
        <p style={{ margin: '0.5rem 0 0' }}>
          <strong>Runde-Botten 🤖:</strong> efter {o.rundens} sidste kamp skriver en bot et kort resumé på jeres
          væg — hvem der løb med {o.runden}, hvem der brændte den, hvem der turde bruge Chancen, og hvordan stillingen ser ud.
          Når et liga-spørgsmål får facit, poster den også <strong>afsløringen</strong>: hvem svarede hvad,
          hvem ramte — og hvem der aldrig fik svaret.
          {pulsOrd && (
            <span data-testid="hjaelp-bot-puls">
              {' '}I puljen fortæller den også, når et hold, nogen i ligaen har tippet, ikke nåede næste fase
              {' '}({botFaserTekst}) — men kun i ligaer, hvor puljen tæller, og først efter deadline.
            </span>
          )}
        </p>
      </Section>

      <Section emoji="🙂" title="Dit navn og dit hold">
        {/* NAVN OG AVATAR PR. SPIL. Samme løfter som fladen (GameProfile) og
            serveren (spilProfil.js) holder: ingen kan VÆLGE et taget navn
            (heller ikke nogens fælles navn), en dublet fra en tilmelding får
            parentes på BEGGE rækker (symmetrisk — skelnDubletter), fælles navn
            som fallback og undertekst, botten melder spillerens eget skift.
            Parentes-sætningen er Spilførers ene linje. */}
        <span data-testid="hjaelp-spil-navn">
          Under <Tab fane="profil">🙂 Navn og hold</Tab> kan du give dig selv et <strong>andet navn og en anden
          emoji i dette spil</strong> — fx «Tipkongen» her og dit eget navn i de andre spil. Ingen andre her kan
          vælge det som spil-navn. Har to spillere samme navn, får spil-navnet det fælles navn i parentes, og den anden står som «Navn (fælles navn)». Vælger du intet, bruges navnet og avataren fra din
          profil. Så alle kan se hvem der er hvem, står dit fælles navn med småt under dit spil-navn i
          stillingen og ligaerne, og Runde-Botten fortæller ligaen det i næste opsamling, når du skifter navn.
          Bottens gamle opslag beholder det navn, du havde, da de blev skrevet.
        </span>
        {' '}
        {/* SAMME ORDLYD SOM GameProfile. De to tekster beskriver den samme
            funktion, og stod der forskelligt, ville den ene være forkert —
            præcis den fælde, CLAUDE.md navngiver. Begge sagde "holdets farve",
            mens yndlingsholdet slet ikke rørte avataren; da GameProfile blev
            rettet, blev den her stående og sagde så noget andet. Sætningen
            om ring og tema kommer derfor nu fra ÉN funktion til begge
            (yndlingsholdTekst.js), med en ordlyd for flag-spil. */}
        Samme sted vælger du dit <strong>yndlingshold i dette spil</strong>.
        {' '}{ringOgTemaTekst(flag)} Holdet gælder kun her — andre spil har deres egne hold, og resten af
        appen bliver grøn.
        {/* EN HENVISNING, IKKE EN KOPI. Reglen for tredjetrøjen er formuleret ÉT sted
            (trøjeoversigten nederst på fanen). Skrev vi den af her, ville de to kunne
            drive fra hinanden — nøjagtig det, kommentaren ovenfor handler om. */}
        {/* …og kun hvor oversigten findes — et flag-spil tegner ingen trøjer. */}
        {!flag && <>{' '}Nederst på fanen står alle holdenes tre trøjer, og hvordan kampkortet vælger
        {' '}mellem dem.</>}
      </Section>

      <p style={{ color: 'var(--c-muted)', fontSize: '0.88rem', marginTop: '1rem' }}>
        Vil du vide, hvordan hele platformen hænger sammen — og hvilke andre spil du kan være med i med den
        samme bruger? Se den generelle <Link to="/hjaelp">hjælp</Link>.
      </p>
    </div>
  );
}
