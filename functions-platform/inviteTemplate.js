'use strict';
// ---------------------------------------------------------------------------
// inviteTemplate.js — HTML-skabelon for spil-invitationen (Send mail).
// Spejler Tour-salgstalens design: grøn hero, hvide kort, skærmbilleder fra
// sitet (public/salgstale/*.png) og en gul tilmeldingsblok med ligaens
// ét-kliks-link. Admins egen tekst (inkl. tilbageblik/top 5) står øverst.
// Mailen skal præsentere HELE spillet: runde-tippet er hovedretten, mens
// bonusserne, puljen, ligaen og ranglisten står som sidestillede kapitler.
//
// SKABELONEN FØLGER SPILLET (aug. 2026): den første udgave var hardcodet til
// Superligaen, så PL-launch-mailen lovede et pulje-tip, spillet ikke har, og
// viste Brøndby-kampe under en Premier League-overskrift. ligaProfil() afleder
// alt af SPIL-DOKUMENTET (pulje er data, ikke en liga-liste) plus en lille
// provider-profil for navn/overskrift/billeder. Et billede fra den forkerte
// liga er værre end intet billede: stierne står KUN i profilen for de ligaer,
// hvis skærmbilleder faktisk ligger i public/salgstale/.
// Rene funktioner — testbare uden Firebase.
// ---------------------------------------------------------------------------

const FONT = "Arial,Helvetica,'Segoe UI',sans-serif";

const { sportOrd, harHjemmebane, oddsLoft } = require('./superligaScoring');
const { harLigaKopi } = require('./ligaKopi');
const { harFaseKalender, harKnockout, kbhDato, fmtFaseStart } = require('./faser');
const { knockoutRegel } = require('./facit');

// ---------------------------------------------------------------------------
// TEKSTERNE, DER SKIFTER MED SPILLETS FORM. LIGA_TEKST er de sætninger, mailen
// altid har haft — skåret ud af skabelonen byte for byte, så Superligaen og
// Premier League får præcis den mail, de altid har fået. En turnering med
// fasekalender (håndbold-VM) får turneringsTekst: «dag» for «runde»,
// «turneringen» for «sæsonen», sportens eget ord og tegn, ingen påstand om
// hjemmebane eller en officiel tabel, den ikke har — og knockout-reglen
// (ejerens beslutning §11.1: den skal stå i invitationen).
// Gaten er EVNERNE (harFaseKalender, harKnockout, harHjemmebane), aldrig
// sporten.
// ---------------------------------------------------------------------------
const LIGA_TEKST = Object.freeze({
  emoji: '&#9917;',
  hero: 'Runde for runde tipper du 1, X eller 2. Point f&oslash;lger oddsene, bonusserne bel&oslash;nner de modige, og mini-ligaen med vennerne holder gryden i kog hele s&aelig;sonen. Alle starter p&aring; nul, og det kr&aelig;ver nul fodboldforstand.',
  chip1: '&#9201; ~2 min pr. runde',
  kort1Titel: 'Tip rundens kampe &mdash; 1, X eller 2',
  kort1Tekst: 'Hver runde sætter du hjemmesejr, uafgjort eller udesejr p&aring; kampene. Du f&aring;r <b>point svarende til oddsene</b>: rammer du storfavoritten, giver det lidt &mdash; rammer du overraskelsen, giver det stort. Du kan rette frit, indtil den enkelte kamp starter, og du kan bladre frem og tilbage mellem alle sæsonens runder.',
  kort1Alt: 'Tip-fladen: rundens kampe med 1X2-knapper',
  bonus: 'Runde-bonus',
  puljeTitel: 's&aelig;sonens pulje',
  chanceTekst: 'Hvis du f&oslash;ler dig HELT sikker: s&aelig;t point p&aring; spil p&aring; &eacute;t af rundens tips. Rammer du, ganges indsatsen med oddsene &mdash; ellers mister du kun indsatsen. Du kan aldrig g&aring; i minus.',
  puljeStart: 'S&aelig;sonens store bonuspot',
  ligaIgennem: 'Intern stilling og en liga-v&aelig;g til drillerier &mdash; s&aelig;sonen igennem.',
  botTekst: 'Efter rundens sidste kamp skriver botten et resum&eacute; p&aring; jeres v&aelig;g &mdash; med k&aelig;rlige stikpiller til rundens bedste og v&aelig;rste.',
  facitTekst: 'Efter hver runde ser du dit facit, hvem du overhalede, din tr&aelig;fprocent under &quot;Mine tips&quot;, den officielle tabel og holdenes Elo-udvikling.',
});

/**
 * Teksterne for en TURNERING med fasekalender. Kun de nøgler, der skifter;
 * resten er ligaens. Ren funktion af spil-dokumentet.
 */
function turneringsTekst(game) {
  const ord = sportOrd(game);
  const hjemme = harHjemmebane(game);
  const ko = harKnockout(game) ? ` <b>${esc(knockoutRegel(game))}</b>` : '';
  const udfald = hjemme ? 'hjemmesejr, uafgjort eller udesejr' : '1, X eller 2';
  // Odds-loftet (håndbold: 25) — gaten er profilværdien via den delte helper,
  // ikke fasekalenderen. Uden loft (fodbold) står sætningen, som den altid har.
  const loft = oddsLoft(game);
  const loftTekst = loft === null ? '' : ` (h&oslash;jst ${esc(String(loft).replace('.', ','))})`;
  return {
    emoji: esc(ord.emoji),
    hero: `Dag for dag tipper du 1, X eller 2. Point f&oslash;lger oddsene, bonusserne bel&oslash;nner de modige, og mini-ligaen med vennerne holder gryden i kog hele turneringen. Alle starter p&aring; nul, og det kr&aelig;ver nul ${esc(ord.sport)}forstand.`,
    chip1: '&#9201; ~2 min pr. dag',
    kort1Titel: 'Tip dagens kampe &mdash; 1, X eller 2',
    kort1Tekst: `Hver dag sætter du ${udfald} p&aring; kampene. Du f&aring;r <b>point svarende til oddsene</b>${loftTekst}: rammer du storfavoritten, giver det lidt &mdash; rammer du overraskelsen, giver det stort. Du kan rette frit, indtil den enkelte kamp starter, og du kan bladre frem og tilbage mellem alle turneringens dage.${ko}`,
    kort1Alt: 'Tip-fladen: dagens kampe med 1X2-knapper',
    bonus: 'Dagens bonus',
    puljeTitel: 'turneringens pulje',
    chanceTekst: 'Hvis du f&oslash;ler dig HELT sikker: s&aelig;t point p&aring; spil p&aring; &eacute;t af dagens tips. Rammer du, ganges indsatsen med oddsene &mdash; ellers mister du kun indsatsen. Du kan aldrig g&aring; i minus.',
    puljeStart: 'Turneringens store bonuspot',
    ligaIgennem: 'Intern stilling og en liga-v&aelig;g til drillerier &mdash; turneringen igennem.',
    botTekst: 'Efter dagens sidste kamp skriver botten et resum&eacute; p&aring; jeres v&aelig;g &mdash; med k&aelig;rlige stikpiller til dagens bedste og v&aelig;rste.',
    // «den officielle tabel» kun, hvis spillet HAR en (game.standings) — samme
    // gate som fanen selv.
    facitTekst: `Efter hver dag ser du dit facit, hvem du overhalede, din tr&aelig;fprocent under &quot;Mine tips&quot;${game && game.standings ? ', den officielle tabel' : ''} og holdenes Elo-udvikling.`,
  };
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function featureRow({ n, title, text, last }) {
  return `
  <tr><td style="padding:10px 0 ${last ? 0 : 10}px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
      <td width="34" valign="top">
        <div style="font-family:${FONT};width:26px;height:26px;line-height:26px;text-align:center;background:#0b6e4f;color:#ffffff;font-weight:bold;border-radius:50%;font-size:14px;">${n}</div>
      </td>
      <td style="font-family:${FONT};font-size:14px;line-height:21px;color:#28362f;">
        <b style="color:#12211b;">${title}</b><br>${text}
      </td>
    </tr></table>
  </td></tr>`;
}

/** Hvidt kort: overskrift, brødtekst/punkter og (valgfrit) et skærmbillede nederst. */
function card({ kicker, title, body, rows, img, imgAlt, imgWidth = 430 }) {
  return `
  <tr><td style="padding:0 0 22px 0;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:600px;background:#ffffff;border:1px solid #e3ece8;">
      <tr><td style="padding:22px 26px ${img ? 8 : 18}px 26px;font-family:${FONT};">
        <div style="font-family:${FONT};font-size:12px;font-weight:bold;color:#0b6e4f;letter-spacing:1px;text-transform:uppercase;">${kicker}</div>
        <div style="font-family:${FONT};font-size:22px;font-weight:bold;color:#12211b;padding:6px 0 4px 0;">${title}</div>
        ${body ? `<div style="font-family:${FONT};font-size:15px;line-height:22px;color:#28362f;padding:0 0 ${rows ? 4 : 10}px 0;">${body}</div>` : ''}
        ${rows ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows}</table>` : ''}
      </td></tr>
      ${img ? `<tr><td style="padding:0;border-top:1px solid #e3ece8;" bgcolor="#fbfdfc" align="center">
        <img src="${img}" alt="${imgAlt}" width="${imgWidth}" style="width:${imgWidth}px;max-width:100%;display:block;border:0;margin:0 auto;" />
      </td></tr>` : ''}
    </table>
  </td></tr>`;
}

/**
 * Er invitations-kaldet gyldigt? Returnerer en dansk fejltekst eller null.
 *
 * REN funktion, så vagterne kan mutationstestes — i index.js var de kun
 * ledning, og en ledningsvagt kan fjernes med grøn suite (Security-fund):
 * - joinLink SKAL ligge under vores eget domæne. startsWith(APP_URL) alene
 *   slap 'https://tip.vejleaa.dk.evil.dk/…' og '…dk@evil.dk' igennem
 *   (bekræftet PoC) — kravet er domænet MED skråstreg.
 * - 'invitation' KRÆVER gameId (ellers faldt den tavst tilbage til
 *   Superligaens mail — om et hvilket som helst spil). 'superliga' er den
 *   bagudkompatible vej uden gameId (gamle, åbne klienter).
 * - gameId skal ligne et dokument-id: 'a/b/c' rammer en subcollection, og
 *   '.'/'..' vælter Firestore-SDK'et med en ubehandlet fejl.
 */
const GAME_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
function invitationsFejl({ template, joinLink, gameId, appUrl = 'https://tip.vejleaa.dk' } = {}) {
  const link = String(joinLink || '');
  if (!link.startsWith(`${appUrl}/`)) {
    return 'Skabelonen kræver et tilmeldingslink på tip.vejleaa.dk.';
  }
  // Teksten i den gule blok følger LINKET (tilmeldingsArt). Et link, der
  // hverken er en liga-tilmelding eller et spil, har ingen sand tekst — så
  // det afvises her i stedet for at få liga-løftet som standard.
  const art = tilmeldingsArt(link, appUrl);
  if (art === null) {
    return 'Linket skal være en liga-tilmelding (/tilmeld) eller et spil (/spil/…).';
  }
  if (template === 'invitation' && !gameId) {
    return 'Invitationen kræver et valgt spil (gameId).';
  }
  if (gameId && !GAME_ID_RE.test(String(gameId))) {
    return 'Ugyldigt spil-id til invitationen.';
  }
  // Et SPIL-link er bundet til invitationens spil: en mail om PL-foråret
  // (profil, første kamp, liga-løfte) må ikke have en knap, der åbner et
  // andet spil. Gælder også den gamle 'superliga'-vej uden gameId — dér er
  // der intet spil at binde til, så linket afvises.
  if (art === 'spil') {
    if (!gameId) return 'Et spil-link kræver et valgt spil (gameId).';
    if (link !== `${appUrl}/spil/${encodeURIComponent(String(gameId))}`) {
      return 'Linket peger på et andet spil end invitationen.';
    }
  }
  return null;
}

/**
 * HVAD GØR KNAPPEN? Afgøres af LINKET selv — ikke af et flag ved siden af —
 * så den gule bloks tekst og knappens mål ikke kan skilles ad:
 *  - 'liga': /tilmeld… (liga-tilmeldingen: opretter, godkender, melder ind)
 *  - 'spil': /spil/{id} (åbner spillet; modtageren trykker selv Deltag)
 *  - null:   alt andet (afvises af invitationsFejl)
 * REN funktion.
 */
function tilmeldingsArt(joinLink, appUrl = 'https://tip.vejleaa.dk') {
  const link = String(joinLink || '');
  if (link.startsWith(`${appUrl}/spil/`)) return 'spil';
  const rest = link.startsWith(`${appUrl}/tilmeld`) ? link.slice(`${appUrl}/tilmeld`.length) : null;
  if (rest !== null && (rest === '' || /^[/?#]/.test(rest))) return 'liga';
  return null;
}

/**
 * "fredag 29. januar" for en runde-puljes facit-fase, ellers null. SAMME
 * funktion som pulje-fanens tekst (puljeFacit.rundePuljeDato) — ikke en kopi.
 */
function puljeFaseDato(game, pulje) {
  return require('./puljeFacit').rundePuljeDato(game, pulje);
}

const DAGE_ORD = ['', 'én', 'to', 'tre', 'fire', 'fem', 'seks', 'syv', 'otte', 'ni', 'ti'];

/**
 * Hvor længe FØR turneringens slutning en runde-pulje afgøres — afledt af
 * KALENDEREN, aldrig skrevet ind: dagene fra facit-fasens start til den sidste
 * fases start. "to dage før finalen" (sidste fase er knockout), "dagen før
 * turneringens sidste dag" uden knockout. null, når fasen mangler, eller når
 * puljen afgøres på sidste dag eller senere — så lover mailen intet forspring.
 */
function puljeFoerSlut(game, pulje) {
  if (pulje?.facitKilde !== 'runde' || !harFaseKalender(game)) return null;
  const fase = require('./puljeFacit').facitFase(game, pulje.facitFase);
  const sidste = game.faser[game.faser.length - 1];
  const dagMs = (s) => Date.UTC(...s.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)));
  if (!fase || !sidste) return null;
  const dage = Math.round((dagMs(sidste.start) - dagMs(fase.start)) / 86400000);
  if (!(dage > 0)) return null;
  const slut = sidste.knockout === true ? 'finalen' : 'turneringens sidste dag';
  return dage === 1 ? `dagen f&oslash;r ${slut}` : `${DAGE_ORD[dage] || dage} dage f&oslash;r ${slut}`;
}

/** Firestore-Timestamp, Date, ms eller ISO-streng → ms; ellers NaN. */
function tidMs(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return typeof v === 'string' ? Date.parse(v) : NaN;
}

/**
 * HVORNÅR PULJEN LUKKER, af game.puljeLockAt (Spilfører, del 3): med grænsen
 * ved dag 1 er invitationen det eneste sted, folk når at reagere. "onsdag 13.
 * januar kl. 18.00" i dansk tid. null uden deadline — eller når den er
 * passeret: en mail må aldrig sende nogen efter et tip, der er lukket.
 * Aldrig hardkodet, aldrig gættet ud fra en runde.
 */
function puljeLukker(game, nowMs) {
  const ms = tidMs(game?.puljeLockAt);
  if (!Number.isFinite(ms) || !(ms > nowMs)) return null;
  const [t, m] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(ms)).split(':');
  return `${fmtFaseStart(kbhDato(ms))} kl. ${t}.${m}`;
}

/**
 * Sluttabellens pulje-sætning (PL-foråret): «tip top 4 og de 3, der rykker
 * ned» — antal og point af konfigurationen, ikke skrevet ind. Uden et
 * bundspørgsmål kun toppen.
 */
function sluttabelTekst(pulje) {
  const ned = pulje.nedSize > 0 ? ` og de <b>${pulje.nedSize}</b>, der rykker ned` : '';
  const runder = pulje.officielKampe ? ` efter alle ${pulje.officielKampe} runder` : '';
  return `Tip <b>top ${pulje.poolSize}</b>${ned}, n&aring;r s&aelig;sonen slutter &mdash; afgjort p&aring; den officielle tabel${runder}. `
    + `<b>+${pulje.perTeam} point</b> pr. hold, der st&aring;r rigtigt`
    + `${pulje.perfectBonus > 0 ? `, og <b>+${pulje.perfectBonus} bonus</b> for en perfekt r&aelig;kke` : ''}.`;
}

/**
 * «nytårsdag kl. 21.00» / «lørdag 2. januar kl. 13.30» — første kamp i dansk
 * tid, af kickoffet. null uden kickoff eller når den er passeret: en mail må
 * ikke love en første kamp, der er spillet.
 */
function foersteKampTekst(ms, nowMs) {
  if (!Number.isFinite(ms) || !(ms > nowMs)) return null;
  const [t, m] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(ms)).split(':');
  const dato = kbhDato(ms);
  // Rå tekst — invitationsHtml escaper ved indsættelsen (som puljeLukker).
  const dag = dato.slice(5) === '01-01' ? 'nytårsdag' : fmtFaseStart(dato);
  return `${dag} kl. ${t}.${m}`;
}

/**
 * Afled invitations-profilen af et SPIL-dokument. null/udeladt → Superligaens
 * profil (bagudkompatibelt: gamle klienter sender intet gameId).
 *
 * Pulje-kapitlet følger game.pulje (data), aldrig provideren: den dag et spil
 * uden pulje får én, følger mailen med af sig selv. Billedstier står kun for
 * ligaer med committede skærmbilleder i public/salgstale/ — en død <img> i en
 * mail er værre end et kort uden billede.
 */
function ligaProfil(game, nowMs = Date.now(), { foersteKickoffMs = null } = {}) {
  // Hele den normaliserede konfiguration med — kortteksten skal kunne sige
  // top/bund/point rigtigt for BÅDE SL (6, mesterskabsspillet) og PL (4+3,
  // Juletabellen). Uden spil-dokument (bagudkompatibel superliga-gren)
  // antages SL-standard.
  const pulje = require('./superligaScoring').puljeKonfig(game)
    || (game ? null : require('./superligaScoring').puljeKonfig({ pulje: { poolSize: 6 } }));
  const harPulje = !!pulje;
  const poolSize = pulje ? pulje.poolSize : 6;
  // typeof-vagter, ikke String(...): et lovligt Firestore-map {toString:null}
  // ville få String() til at kaste (Security-PoC). Loftet spejler leagueName.
  const spilNavn = typeof game?.name === 'string' ? game.name.slice(0, 60) : '';
  if (game?.sync?.provider === 'pulselive') {
    // HVILKEN HALVDEL AF SÆSONEN — fra spil-dokumentets `saesonDel` (data),
    // aldrig fra navnet: her stod en regex på «efterår», og en proxy-gate på
    // et navn kan ikke findes med grep, den dag navnet ændres (CLAUDE.md).
    // Efterårs-spillet er 18 runder — sig det som en FORDEL (lavt commitment,
    // afgjort til jul), ikke som et forbehold. Spilfører-råd på planen.
    const efteraar = game.saesonDel === 'efteraar';
    // FORÅRET er en FORTSÆTTELSE (Spilfører på planen, 27/12): ikke «blanke
    // tavler» — anden halvleg, hvor alle starter på 0 igen. Nævner intet om
    // efterårets point, Juletabellen eller «18 runder».
    // LIGAERNE KAN FØLGE MED — men KUN når spillet har evnen (harLigaKopi,
    // den delte helper: forgaenger på spil-dokumentet), samme gate som
    // serveren (gameLeagues.ligaKopiVedTilmeldingCore). Løftet er præcist
    // det, maskineriet gør: en administrator VÆLGER, hvilke ligaer der
    // følger med (en liga, der ikke er valgt, kopieres ikke); en valgt liga
    // kommer, når ligaens ejer er med; medlemmet, når hun selv melder sig
    // til. Samme navn og samme kode. Ingen ubetinget «dine ligaer følger med»:
    // det var usandt, den dag admin fravalgte en liga (QC + Spilfører).
    if (game.saesonDel === 'foraar') {
      return {
        navn: 'Premier League',
        overskrift: 'Anden halvleg &mdash; alle starter p&aring; 0',
        periode: 'hele for&aring;ret',
        chip3: '&#128197; 20 runder &mdash; afgjort sidste spilledag',
        harPulje,
        poolSize,
        pulje,
        // Puljens sætning for Sluttabellen — tallene af konfigurationen.
        puljeTekst: harPulje ? sluttabelTekst(pulje) : null,
        puljeLukker: harPulje ? puljeLukker(game, nowMs) : null,
        // «nytårsdag kl. 21.00» — af FØRSTE KICKOFF (index.js henter den),
        // aldrig hardkodet. Uden kickoff (eller passeret) står linjen ikke.
        foersteKamp: foersteKampTekst(foersteKickoffMs, nowMs),
        ligaTekst: harLigaKopi(game)
          ? '<b>Ligaerne fra efter&aring;ret kan f&oslash;lge med</b>: en administrator v&aelig;lger, hvilke der f&oslash;lger med. Er din liga valgt, kommer du med i for&aring;rets udgave af den, n&aring;r du melder dig til &mdash; s&aring; snart ligaens ejer ogs&aring; er med. Samme navn og samme kode. '
          : null,
        rundeImg: 'salgstale/runde-pl-kampkort.png',
        puljeImg: null,
      };
    }
    return {
      navn: 'Premier League',
      overskrift: 'Ny liga, blanke tavler',
      periode: efteraar ? 'hele efter&aring;ret' : 'hele s&aelig;sonen',
      chip3: efteraar ? '&#128197; 18 runder &mdash; afgjort til jul' : '&#127942; Kun &aelig;re p&aring; spil',
      harPulje,
      poolSize,
      pulje,
      // Ægte PL-screenshot (ejerens, runde 1, beskåret til kun de to
      // kampkort) — committet i public/salgstale/, ellers måtte stien ikke
      // stå her. NYT filnavn ved hver ny udgave: Gmails billed-proxy cacher
      // pr. URL, så en overskrevet fil bliver ved med at vise den gamle
      // udgave i alle allerede sendte OG nye mails.
      rundeImg: 'salgstale/runde-pl-kampkort.png',
      puljeImg: null,
    };
  }
  if (game && game?.sync?.provider !== 'superliga') {
    // Ukendt/fremtidig liga: neutral profil uden SL-påstande og uden billeder.
    // En turnering med fasekalender (fx håndbold-VM, der endnu ikke har en
    // kilde) får turneringens tekster og periode.
    const turnering = harFaseKalender(game);
    return {
      // RÅT navn — invitationsHtml escaper ved indsættelsen. Escapede vi
      // her, ville næste gren, nogen glemmer, være en injektion med grøn
      // suite (Security-designnote: escap dér hvor der flettes).
      navn: (typeof game.shortName === 'string' && game.shortName.slice(0, 60)) || spilNavn || 'ligaen',
      overskrift: 'Klar til kamp?',
      periode: turnering ? 'hele turneringen' : 'hele s&aelig;sonen',
      chip3: '&#127942; Kun &aelig;re p&aring; spil',
      harPulje,
      poolSize,
      pulje,
      // En runde-pulje ("hvem når semifinalerne?") afgøres af en fase — og
      // HVORNÅR står i kalenderen, ikke i en kopi her (spejl af levende data).
      puljeDato: puljeFaseDato(game, pulje),
      // Hvor længe før slutningen den afgøres, og hvornår den lukker — begge
      // af spil-dokumentet. KUN i denne gren: Superligaens og Premier
      // Leagues mail er byte for byte den, de altid har fået (P1).
      puljeFoerSlut: puljeFoerSlut(game, pulje),
      puljeLukker: harPulje ? puljeLukker(game, nowMs) : null,
      rundeImg: null,
      puljeImg: null,
      ...(turnering ? { tekst: turneringsTekst(game) } : {}),
    };
  }
  return {
    navn: 'Superligaen',
    overskrift: 'Klar til revanche?',
    periode: 'hele s&aelig;sonen',
    chip3: '&#127942; Kun &aelig;re p&aring; spil',
    harPulje: game ? harPulje : true,
    poolSize,
    pulje,
    rundeImg: 'salgstale/runde.png',
    puljeImg: 'salgstale/pulje.png',
  };
}

/**
 * Den gule blok, når knappen er et SPIL-link. Modtageren har allerede en
 * bruger (hun var med i det forrige spil), men er IKKE med i det nye af sig
 * selv: liga-kopien melder ingen ind i spillet. Derfor siger teksten det
 * direkte, og hvad hun skal gøre — «tryk Deltag ved {spil}» er sandt ad
 * begge veje: Deltag-kortet på spillets side, og spiloversigten efter login.
 * Intet «ét klik», intet «opretter dig», ingen liga (QC + Spilfører 28/12).
 * Med liga-kopien (ligaTekst) en sand, betinget opfordring. Den er sand for
 * BEGGE slags valgte ligaer: én, hvis kopi allerede findes (ejeren er med —
 * så kommer hun med ved tilmeldingen), og én, hvis ejer endnu mangler (så
 * dukker den ikke op). Før stod der «venter kun på ejeren», hvilket bad
 * modtagerne rykke en ejer, der allerede var med (QC på 5a2deb9).
 */
function gulSpilTekst({ emoji, spilNavn, ligaTekst }) {
  const rusk = ligaTekst
    ? ' Er din liga fra efter&aring;ret valgt, kommer du med i den, n&aring;r du melder dig til. Dukker den ikke op, mangler ligaens ejer endnu &mdash; s&aring; rusk i ejeren.'
    : '';
  return `<div style="font-family:${FONT};font-size:22px;font-weight:bold;color:#12211b;">Din plads venter &mdash; tryk Deltag ${emoji}</div>
    <div style="font-family:${FONT};font-size:15px;line-height:22px;color:#3a3200;font-weight:bold;padding:8px 0 18px 0;">Det er et nyt spil, s&aring; du er f&oslash;rst med, n&aring;r du selv melder dig til. Knappen &aring;bner tip.vejleaa.dk: log ind, hvis du bliver bedt om det, og tryk <b>Deltag</b> ved <b>${esc(spilNavn)}</b>. Har du glemt din adgangskode, kan du f&aring; en ny p&aring; login-siden.${rusk}</div>`;
}

/**
 * Byg hele invitationen for et spil.
 * @param {object} opts
 * @param {object} [opts.liga]     Profil fra ligaProfil() — udeladt = Superligaen
 * @param {string} opts.intro      Admins egen tekst (ren tekst; escapes — typisk med tilbageblik/top 5)
 * @param {string} opts.joinLink   Ligaens /tilmeld-link ELLER spillets /spil/{id}-link — linket afgør den gule bloks tekst (tilmeldingsArt)
 * @param {string} [opts.leagueName]  Ligaens navn (nævnes i den gule blok; ignoreres ved et spil-link)
 * @param {string} [opts.spilNavn] Spillets navn (nævnes i den gule blok ved et spil-link; ellers profilens navn)
 * @param {string} [opts.appUrl]   Basis-URL (default tip.vejleaa.dk) — også til skærmbillederne
 * @returns {string} komplet HTML-dokument til e-mail
 */
function invitationsHtml({ liga, intro, joinLink, leagueName, spilNavn, appUrl = 'https://tip.vejleaa.dk' } = {}) {
  const l = liga || ligaProfil(null);
  // Ligaens tekster, med turneringens oveni, hvor profilen har dem.
  const t = { ...LIGA_TEKST, ...(l.tekst || {}) };
  const cta = joinLink || appUrl;
  // Et SPIL-link (/spil/{id}) åbner spillet — det opretter, godkender og
  // melder ingen ind. Så må den gule blok heller ikke sige det, og liganavnet
  // (klientens fallback var «Liga uden navn») bruges slet ikke.
  const spilLink = tilmeldingsArt(cta, appUrl) === 'spil';
  const league = leagueName ? esc(leagueName) : 'vores liga';
  const introHtml = esc(intro || '').replace(/\r\n|\r|\n/g, '<br>');
  // En RUNDE-pulje ("hvem når semifinalerne?"): et hold NÅR semifinalerne,
  // det «står» ikke i dem — samme ord som pulje-fanen og guiden.
  const runde = l.pulje?.facitKilde === 'runde';

  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(l.navn)} skal tippes</title></head>
<body style="margin:0;padding:0;background:#f4f7f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f7f5" style="background:#f4f7f5;">
<tr><td align="center" style="padding:0 10px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">

  <tr><td bgcolor="#0b6e4f" style="background:#0b6e4f;padding:34px 30px 30px 30px;">
    <div style="font-family:${FONT};font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#f7d417;">${t.emoji} ${esc(l.navn)} skal tippes &middot; ${l.periode}</div>
    <div style="font-family:${FONT};font-size:30px;line-height:34px;font-weight:bold;color:#ffffff;padding:10px 0 8px 0;">${l.overskrift}</div>
    <div style="font-family:${FONT};font-size:16px;line-height:23px;color:#eaf5ef;">${t.hero}</div>${l.foersteKamp ? `
    <div style="font-family:${FONT};font-size:15px;line-height:22px;font-weight:bold;color:#f7d417;padding:8px 0 0 0;">F&oslash;rste kamp: ${esc(l.foersteKamp)}</div>` : ''}
    <div style="font-family:${FONT};font-size:13px;font-weight:bold;color:#0b3f2c;padding:10px 0 0 0;">
      <span style="display:inline-block;white-space:nowrap;background:#ffffff;padding:6px 12px;border-radius:20px;margin:6px 6px 0 0;">${t.chip1}</span>
      <span style="display:inline-block;white-space:nowrap;background:#ffffff;padding:6px 12px;border-radius:20px;margin:6px 6px 0 0;">&#129504; Ren mavefornemmelse</span>
      <span style="display:inline-block;white-space:nowrap;background:#f7d417;padding:6px 12px;border-radius:20px;margin:6px 0 0 0;">${l.chip3}</span>
    </div>
  </td></tr>

  ${introHtml ? `<tr><td style="padding:22px 4px 4px 4px;font-family:${FONT};font-size:16px;line-height:23px;color:#22302a;">${introHtml}</td></tr>
  <tr><td style="height:16px;line-height:16px;font-size:0;">&nbsp;</td></tr>` : ''}

  ${card({
    kicker: `${t.emoji} Spillets hjerte`,
    title: t.kort1Titel,
    body: t.kort1Tekst,
    img: l.rundeImg ? `${appUrl}/${l.rundeImg}` : null,
    imgAlt: t.kort1Alt,
  })}

  ${card({
    kicker: '&#127919; Flere veje til point',
    title: l.harPulje ? `${t.bonus}, Chancen og ${t.puljeTitel}` : `${t.bonus}, Chancen og liga-sp&oslash;rgsm&aring;l`,
    rows: [
      featureRow({ n: 1, title: `${t.bonus} &#127920;`, text: 'Oddsene p&aring; de kampe, du rammer, ganges sammen, og du f&aring;r 2 &times; kvadratroden af produktet i bonus &mdash; h&oslash;jst 25 point. Det t&aelig;ller fra to rigtige og opefter, og en glemt kamp koster dig ikke bonussen.' }),
      featureRow({ n: 2, title: 'Chancen &#9889;', text: t.chanceTekst }),
      l.harPulje && l.puljeTekst
        ? featureRow({ n: 3, title: esc(l.pulje.labels.overskrift), text: `${l.puljeTekst}${l.puljeLukker ? ` <b>Puljen lukker ${esc(l.puljeLukker)}.</b>` : ''}`, last: true })
        : l.harPulje
        ? featureRow({ n: 3, title: 'Pulje-tippet &#127942;', text: `${t.puljeStart}: udpeg de <b>${l.pulje.poolSize} hold</b>, du tror ${runde ? 'n&aring;r' : 'st&aring;r i'} ${esc(l.pulje.labels.top)}${l.pulje.nedSize > 0 ? ` &mdash; og de <b>${l.pulje.nedSize}</b>, du tror h&aelig;nger i ${esc(l.pulje.labels.ned)}` : ''}. <b>+${l.pulje.perTeam} point</b> pr. hold, ${runde ? 'du rammer' : 'der st&aring;r rigtigt'}${l.pulje.perfectBonus > 0 ? `, og <b>+${l.pulje.perfectBonus} bonus</b> for en perfekt r&aelig;kke` : ''} &mdash; ${runde ? `afgjort, s&aring; snart ${esc(l.pulje.labels.top)} er lagt ind${l.puljeDato ? ` (de spilles ${esc(l.puljeDato)})` : ''}${l.puljeFoerSlut ? `, ${l.puljeFoerSlut} &mdash; s&aring; den kan stadig vende stillingen` : ' &mdash; s&aring; den kan vende stillingen'}` : 'afgjort til allersidst, s&aring; det kan vende hele stillingen'}.${l.puljeLukker ? ` <b>Puljen lukker ${esc(l.puljeLukker)}.</b>` : ''}`, last: true })
        : featureRow({ n: 3, title: 'Liga-sp&oslash;rgsm&aring;l &#127942;', text: 'Ligaens egen joker: liga-admin stiller sp&oslash;rgsm&aring;l (&quot;hvem bliver topscorer?&quot;), I svarer f&oslash;r deadline &mdash; og pointene falder, n&aring;r facit kendes, s&aring; de kan vende stillingen sent.', last: true }),
    ].join(''),
    img: l.harPulje && l.puljeImg ? `${appUrl}/${l.puljeImg}` : null,
    imgAlt: 'Pulje-tippet: v&aelig;lg mesterskabsholdene',
    imgWidth: 340,
  })}

  ${card({
    kicker: '&#128101; Og s&aring; er der de andre',
    title: 'Din liga, ranglisten og Runde-Botten',
    rows: [
      featureRow({ n: 1, title: 'Jeres egen mini-liga', text: (l.ligaTekst || '') + (l.harPulje
        ? 'Intern stilling, en liga-v&aelig;g til drillerier &mdash; og liga-sp&oslash;rgsm&aring;l, som liga-admin selv finder p&aring; (&quot;hvem bliver topscorer?&quot;) og giver point for.'
        : t.ligaIgennem) }),
      featureRow({ n: 2, title: 'Runde-Botten &#129302;', text: t.botTekst }),
      featureRow({ n: 3, title: 'Facit, rangliste og statistik', text: t.facitTekst, last: true }),
    ].join(''),
  })}

  <tr><td bgcolor="#f7d417" style="background:#f7d417;padding:28px 26px;text-align:center;">
    ${spilLink ? gulSpilTekst({ emoji: t.emoji, spilNavn: spilNavn || l.navn, ligaTekst: !!l.ligaTekst }) : `<div style="font-family:${FONT};font-size:22px;font-weight:bold;color:#12211b;">&Eacute;t klik &mdash; s&aring; er du med ${t.emoji}</div>
    <div style="font-family:${FONT};font-size:15px;line-height:22px;color:#3a3200;font-weight:bold;padding:8px 0 18px 0;">Knappen opretter dig, godkender dig og melder dig ind i <b>${league}</b> automatisk. Intet at taste, ingen ventetid.</div>`}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>
      <td bgcolor="#0b6e4f" style="background:#0b6e4f;border-radius:10px;">
        <a href="${esc(cta)}" style="font-family:${FONT};display:inline-block;padding:14px 30px;color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;">${spilLink ? '&Aring;bn spillet' : 'V&aelig;r med nu'} &rarr;</a>
      </td>
    </tr></table>
    <div style="font-family:${FONT};font-size:12px;color:#5a4b00;padding:12px 0 0 0;word-break:break-all;">Virker knappen ikke? Kopi&eacute;r linket: ${esc(cta)}</div>
  </td></tr>

  <tr><td style="padding:22px 10px 30px 10px;text-align:center;font-family:${FONT};font-size:13px;color:#5b6b63;">
    Vind eller tab &mdash; men <b style="color:#0b6e4f;">v&aelig;r med</b>. Vi ses p&aring; ranglisten. ${t.emoji}<br>
    <span style="font-size:12px;color:#8a958f;">Sendt fra Vejleaa Tip &middot; <a href="${appUrl}" style="color:#0b6e4f;">${appUrl.replace('https://', '')}</a></span>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
}

module.exports = { invitationsHtml, ligaProfil, invitationsFejl, tilmeldingsArt, LIGA_TEKST, turneringsTekst };
