// ---------------------------------------------------------------------------
// scripts/lib/haandboldProgram.mjs — VM 2027-programmet fra Wikipedia →
// kampe til seed-football + fasekalenderen (`game.faser`) + grupperne
// (`game.grupper`).
//
// Rene funktioner; scripts/haandbold-program.mjs henter siden og skriver
// filen. Testet i haandboldProgram.test.mjs mod en fixture af siden.
//
// EJERENS BESLUTNINGER (planen §11.4 og §12.10), som koden her bærer:
//   - Presidents Cup og placeringskampene (31.-25. plads, 5.-8. plads) er IKKE
//     med i programmet. Bronzekampen ER med (på finaledagen). Dame-EM's kamp
//     om 5. pladsen kommer IKKE herfra — den lægges ind i semifinalernes runde
//     med 📥/📋 og et mærke (src/lib/faser.js, PLACERINGSKAMPE).
//   - En runde er en SPILLEDAG MED MINDST ÉN KAMP, DER ER MED. En dag med kun
//     Presidents Cup eller placering er ikke en runde — ellers står der en tom
//     runde midt i kalenderen, og «Dag 7 af 16» passer ikke. Kalenderen
//     bygges derfor af det FILTREREDE program, aldrig af turneringens dagliste.
//   - UNDTAGEN efter hovedrunden: kvartfinalerne, semifinalerne og finaledagen
//     er hver ÉN runde (én tipdag), også når fasen spilles over flere datoer
//     (ejeren 5/11 2026: «1 tip dag … alle kvartfinalen, begge semifinaler og
//     finalen»). Kvartfinalerne 26/1 + 27/1 er derfor runde 14 med
//     `sidsteDato` 27/1, og turneringen har 16 runder. Valget står som
//     `enRunde` på fasen i VM_FASER — et eksplicit valg, ikke afledt af
//     `knockout` (CLAUDE.md: gate på evnen, ikke på en nabo-egenskab).
//   - Der oprettes aldrig en kamp uden kickoff (QC): kickoff ER tip-deadline,
//     og en kamp uden giver straks en strandede-alarm.
//
// SEKTIONERNE ER ET LUKKET SÆT. En ny overskrift på siden (fx en
// «Placement round») er en beslutning — med eller ej — ikke noget, koden må
// gætte. Ukendt sektion med kampe → kast med navnet.
// ---------------------------------------------------------------------------

import { findHandballboxe, findSportsTabeller, laesBox, sidensForskydning, utcIso } from './wikiHandball.mjs';
import { faseKalenderFejl } from '../../src/lib/faser.js';
import { HAANDBOLD_VM2027_HOLD, holdForKode } from '../../src/data/haandboldVm2027Hold.js';

// Faserne i kalenderens rækkefølge. `bestemt` er den bøjede form til
// sætninger («Hovedrunden lægges ind …», src/lib/faser.js).
// `enRunde`: hele fasen er ÉN runde (én tipdag), uanset hvor mange datoer den
// spilles over; ellers er hver spilledag sin egen runde. Et script-felt — det
// når ikke `game.faser` (dér står `sidsteDato`, når runden har flere datoer).
export const VM_FASER = [
  { noegle: 'indledende', navn: 'Indledende runde', bestemt: 'Den indledende runde', knockout: false, enRunde: false },
  { noegle: 'hoved', navn: 'Hovedrunde', bestemt: 'Hovedrunden', knockout: false, enRunde: false },
  { noegle: 'kvart', navn: 'Kvartfinaler', bestemt: 'Kvartfinalerne', knockout: true, enRunde: true },
  { noegle: 'semi', navn: 'Semifinaler', bestemt: 'Semifinalerne', knockout: true, enRunde: true },
  { noegle: 'finale', navn: 'Finaledag', bestemt: 'Finaledagen', knockout: true, enRunde: true },
];

// VM 2027's FORMAT (32 hold, 8 grupper à 4 → 4 hovedrundegrupper à 6). Står
// siden med et andet antal, er formen ændret — eller siden halvt redigeret —
// og så hellere stop end en kalender med forkerte tal i «Dag 7 af 16».
export const VM2027_FORMAT = {
  antalHold: 32,
  grupper: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
  holdPrGruppe: 4,
  kampe: { indledende: 48, hoved: 36, kvart: 4, semi: 2, finale: 2 },
  // VÆRTENS TIDSZONE. Tyskland (og Danmark) er CET = UTC+1 i januar — ingen
  // sommertid. Siden SIGER, hvilken zone tiderne står i, men det er en påstand
  // om siden, og den efterprøves: står der noget andet end værtens zone på
  // kampdagene, flytter hver tip-deadline sig en time, og så stopper vi.
  tidszone: 'Europe/Berlin',
  // GRUPPERNE (game.grupper). KONSTANTER, som siden EFTERPRØVES mod — som
  // tidszonen — og aldrig læses ud af den: gruppetabellernes `team_order` er
  // et LEVENDE felt (redaktørerne sorterer det efter stillingen under
  // turneringen, og hovedrundens pladsholdere A1, B1 … erstattes af rigtige
  // koder). En kørsel midt i turneringen må ikke give et andet `grupper`.
  //   point        winpoints (og drawpoints/losspoints) på HVER tabel
  //   videre       resultN=Q på præcis de øverste N pladser i hver tabel
  //   hovedgrupper hovedrundegruppens team_order kommer fra præcis disse
  //                indledende grupper (pladsholderen A1 eller A-holdets kode)
  point: { sejr: 2, uafgjort: 1 },
  videre: { indledende: 3, hoved: 2 },
  hovedgrupper: { I: ['A', 'B'], II: ['C', 'D'], III: ['E', 'F'], IV: ['G', 'H'] },
  faser: VM_FASER,
  titel: 'Håndbold-VM 2027 (herrer)',
  holdFil: 'src/data/haandboldVm2027Hold.js',
};

// DAME-EM 2026 (24 hold, 6 grupper à 4 → 2 hovedrundegrupper à 6 → semi-
// finaler). Ingen kvartfinaler. Samme regler som VM 2027 ellers — det er
// samme maskineri, og hver konstant efterprøves mod siden på samme måde.
// Placeringskampen om 5. pladsen (18/12) er IKKE med i programmet — den
// findes først, når hovedrunden er spillet. Ejeren (3/12 2026): «lad den være
// med i den runde» — den lægges ind i SEMIFINALERNES runde (15) med 📥/📋 og
// mærket `placeringskamp: 5` (functions-platform/faseKampe.js V13; pladsen
// står i `placeringskampe` på spillet i scripts/games.mjs, ikke i faserne).
export const EM2026_DAMER_FASER = VM_FASER.filter((f) => f.noegle !== 'kvart');
export const EM2026_DAMER_FORMAT = {
  antalHold: 24,
  grupper: ['A', 'B', 'C', 'D', 'E', 'F'],
  holdPrGruppe: 4,
  kampe: { indledende: 36, hoved: 24, semi: 2, finale: 2 },
  // Siden: «All times are UTC+1» — Tjekkiet, Polen og Slovakiet er CET i
  // december. (Rumænien og Tyrkiet er det ikke, men siden skriver ALLE tider
  // i UTC+1; zonen her er sidens påstand, efterprøvet dag for dag.)
  tidszone: 'Europe/Berlin',
  point: { sejr: 2, uafgjort: 1 },
  videre: { indledende: 2, hoved: 2 },
  hovedgrupper: { I: ['A', 'B', 'C'], II: ['D', 'E', 'F'] },
  faser: EM2026_DAMER_FASER,
  titel: 'Håndbold-EM 2026 (damer)',
  holdFil: 'src/data/haandboldEm2026DamerHold.js',
  // RETTELSER: kickoff, hvor siden er FORKERT, og en anden kilde er bevist
  // rigtig. Navngivne og med kilde — aldrig en stille rettelse i programfilen
  // (den bygges af siden og ville drive fra snapshottet). byggProgram anvender
  // dem og melder en advarsel, når siden selv er rettet (så er rettelsen
  // overflødig og skal fjernes). Kun den indledende runde står i programmet.
  rettelser: {
    // 6/12 2026: siden siger 20:30 (UTC+1) = 19:30Z, men kampen blev spillet
    // kl. 15.30 dansk tid — som EHF's ticker sagde. Den stod åben for tips
    // under og efter kampen (hændelsen bag kickoff-synken for dame-EM).
    'r4-swe-svk': {
      kickoff: '2026-12-06T14:30:00Z',
      kilde: 'EHF-tickeren (kamp-id 202612010101033, lineup.venue.date.utc) 6/12 2026 — kampen blev spillet dér',
    },
  },
};

/**
 * En IANA-zones forskydning fra UTC i minutter på en dato (kl. 12 UTC, så
 * ingen skiftetime kan ramme). Fx ('Europe/Berlin', '2027-01-13') → 60.
 */
export function zoneForskydning(zone, dato) {
  const del = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${dato}T12:00:00Z`))
    .find((d) => d.type === 'timeZoneName').value; // «GMT+01:00» / «GMT»
  const m = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(del);
  if (!m) throw new Error(`zoneForskydning: kan ikke læse «${del}» for ${zone}`);
  return m[1] ? (m[1] === '+' ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/**
 * Siger siden det samme som værtens zone på HVER kampdag? Ellers kast — der
 * gættes ikke om en tip-deadline.
 */
export function tjekTidszone(forskydning, datoer, zone) {
  if (!zone) throw new Error('Formatet har ingen tidszone (værtens IANA-zone) — siden kan ikke efterprøves, og der gættes ikke.');
  for (const dato of datoer) {
    const z = zoneForskydning(zone, dato);
    if (z !== forskydning) {
      throw new Error(`Siden siger, at tiderne er ${utcTekst(forskydning)}, men ${zone} er ${utcTekst(z)} den ${dato}. `
        + 'Hver tip-deadline ville flytte sig — ret siden/formatet, intet er skrevet.');
    }
  }
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/[’']/g, '').replace(/[–—-]/g, '-').replace(/\s+/g, ' ').trim();

/**
 * Hvor hører en kamp hjemme? Ud fra sektionsstien (['Main round', 'Group I']).
 * @returns {{fase: string, gruppe?: string} | {fra: 'presidents'|'placering'}}
 * @throws ved en sektion, der ikke står i det lukkede sæt
 */
export function klassificer(sektion) {
  const [s0, s1] = [norm(sektion?.[0]), norm(sektion?.[1])];
  const vis = (sektion || []).join(' › ') || '(ingen overskrift)';
  if (s0 === 'preliminary round') {
    const g = /^group ([a-h])$/.exec(s1);
    if (g) return { fase: 'indledende', gruppe: g[1].toUpperCase() };
  } else if (s0 === 'presidents cup') {
    return { fra: 'presidents' };
  } else if (s0 === 'main round') {
    if (/^group (i|ii|iii|iv)$/.test(s1)) return { fase: 'hoved', gruppe: s1.slice(6).toUpperCase() };
  } else if (s0 === 'final round' || s0 === 'knockout stage') {
    if (/^quarter-?finals$/.test(s1)) return { fase: 'kvart' };
    if (/^semi-?finals$/.test(s1)) return { fase: 'semi' };
    if (s1 === 'third place game' || s1 === 'bronze medal game') return { fase: 'finale' };
    if (s1 === 'final') return { fase: 'finale' };
    // Placering: «5-8th place semifinals», «Fifth place game», «Seventh place game».
    if (/^(5-8th place semifinals|fifth place game|seventh place game)$/.test(s1)) return { fra: 'placering' };
  }
  throw new Error(`Ukendt sektion «${vis}» på siden. Afgør, om dens kampe er med (ejerens beslutning, planen §11.4), `
    + 'og lær klassificer() i scripts/lib/haandboldProgram.mjs den — der gættes ikke.');
}

/**
 * Læs siden: hver kamp med sin klassifikation. En kamp i en sektion, der ER
 * med, og som ikke kan læses, vælter kaldet. En kamp, der IKKE er med (fx en
 * placeringskamp med en underlig tid), tælles som advarsel — den må ikke
 * blokere programmet, men den må heller ikke forsvinde i stilhed.
 *
 * UKENDTE FELTER. Parseren samler felter, den ikke kender, i `ukendte`. I en
 * medtaget kamp er det en FEJL: `|timezone=UTC+2` eller `|status=postponed`
 * ville ellers blive ignoreret, og kickoff — tip-deadline — stod uændret med
 * en grøn kørsel. VM 2027-siden har ingen ukendte felter (2/11 2026), så
 * reglen koster intet i dag. I en fravalgt kamp er det en advarsel.
 */
export function klassificeredeKampe(wikitekst) {
  const advarsler = [];
  const kampe = [];
  for (const b of findHandballboxe(wikitekst)) {
    const k = klassificer(b.sektion);
    const hvor = `Kamp nr. ${b.nr} (${b.sektion.join(' › ')})`;
    if (k.fra) {
      try { laesBox(b); } catch (e) { advarsler.push(`(fravalgt kamp) ${e.message}`); }
      if (b.ukendte.length) advarsler.push(`(fravalgt kamp) ${hvor} har felter, parseren ikke kender: ${b.ukendte.join(', ')}`);
      continue;
    }
    if (b.ukendte.length) {
      throw new Error(`${hvor} har felter, parseren ikke kender: ${b.ukendte.join(', ')}. Et ukendt felt kan flytte `
        + 'en tip-deadline (fx timezone= eller status=), så programmet bygges ikke. Læs formen på siden, og lær '
        + 'scripts/lib/wikiHandball.mjs feltet — der gættes ikke.');
    }
    const kamp = laesBox(b);
    if (!kamp.dato) throw new Error(`Kamp nr. ${b.nr} (${b.sektion.join(' › ')}) har ingen dato — kalenderen kan ikke bygges.`);
    // FODNOTER. Parseren fjerner {{refn|…}}/<ref> fra dato, tid og hold, så
    // historikken kan læse «20:54{{refn|…}}». I programmet er tiden en
    // tip-deadline, og noten kan sige netop det, der flytter den («flyttet
    // til 18:00», «afventer TV»). Så samme regel som for ukendte felter.
    if (kamp.fodnoter.length) {
      throw new Error(`${hvor} har en fodnote i ${kamp.fodnoter.join(', ')}. En note kan flytte en tip-deadline, så `
        + 'programmet bygges ikke. Læs noten på siden, og afgør tiden — der gættes ikke.');
    }
    kampe.push({ ...kamp, ...k });
  }
  return { kampe, advarsler };
}

/**
 * Fasekalenderen af de MEDTAGNE kampe: runde = spilledag — undtagen i en
 * `enRunde`-fase, hvor alle fasens datoer er én runde (og fasen får
 * `sidsteDato`, når der er mere end én).
 * @param {Array} kampe
 * @param {Array} [vmFaser] faserne (VM_FASER; en parameter, så testen kan vende valget)
 * @returns {{faser: Array, rundeForDato: Map<string, number>}}
 */
export function byggFaser(kampe, vmFaser = VM_FASER) {
  const datoer = [...new Set(kampe.map((k) => k.dato))].sort();
  // Én fase pr. dag. En dag med både hovedrunde og kvartfinale ville give en
  // runde, der både er og ikke er knockout.
  const faseForDato = new Map();
  for (const k of kampe) {
    const f = faseForDato.get(k.dato);
    if (f && f !== k.fase) throw new Error(`${k.dato} har kampe fra både «${f}» og «${k.fase}» — en runde kan kun høre til én fase.`);
    faseForDato.set(k.dato, k.fase);
  }
  // Rundenumrene i dato-rækkefølge: en ny runde pr. dato, undtagen når datoen
  // fortsætter samme `enRunde`-fase som dagen før.
  const enRunde = new Set(vmFaser.filter((f) => f.enRunde).map((f) => f.noegle));
  const rundeForDato = new Map();
  let runde = 0;
  datoer.forEach((d, i) => {
    const fase = faseForDato.get(d);
    if (!(i > 0 && enRunde.has(fase) && faseForDato.get(datoer[i - 1]) === fase)) runde += 1;
    rundeForDato.set(d, runde);
  });
  const faser = [];
  for (const f of vmFaser) {
    const dage = datoer.filter((d) => faseForDato.get(d) === f.noegle);
    if (!dage.length) throw new Error(`Siden har ingen kampe i fasen «${f.navn}» — formen er ændret, eller siden er ufuldstændig.`);
    const fra = rundeForDato.get(dage[0]);
    const til = rundeForDato.get(dage[dage.length - 1]);
    // En enRunde-fase, hvis datoer er afbrudt af en anden fase, ville få to
    // runder — den form kender kalenderen ikke, så hellere stop.
    if (f.enRunde && fra !== til) {
      throw new Error(`Fasen «${f.navn}» skal være én runde, men dens datoer (${dage.join(', ')}) er afbrudt af en anden fase.`);
    }
    const fase = {
      navn: f.navn,
      bestemt: f.bestemt,
      fra,
      til,
      start: dage[0],
    };
    if (f.enRunde && dage.length > 1) fase.sidsteDato = dage[dage.length - 1];
    fase.antalKampe = kampe.filter((k) => k.fase === f.noegle).length;
    if (f.knockout) fase.knockout = true;
    faser.push(fase);
  }
  const fejl = faseKalenderFejl(faser);
  if (fejl.length) throw new Error(`Fasekalenderen består ikke formkontrollen (src/lib/faser.js):\n  - ${fejl.join('\n  - ')}`);
  return { faser, rundeForDato };
}

// Sports table-modulets standard, når feltet ikke står på tabellen
// (Module:Sports table, style=WDL): 3 point for en sejr, 1 for uafgjort, 0
// for et nederlag. Derfor er en tabel UDEN winpoints en fodboldtabel, og den
// fejler mod formatets 2.
const TABEL_STANDARD = { winpoints: 3, drawpoints: 1, losspoints: 0 };

/**
 * Gruppetabellerne på siden, klassificeret på SEKTIONSSTIEN (klassificer) —
 * aldrig på gruppenavnet: Presidents Cup har også en «Group I» og «Group II»,
 * og deres team_order (A4, B4 …) er ikke hovedrundens.
 * @returns {{indledende: Map<string, object>, hoved: Map<string, object>}}
 *   gruppe → {gruppe, hvor, koder, videre, point:{sejr, uafgjort, tab}}
 */
export function gruppeTabeller(wikitekst) {
  const ud = { indledende: new Map(), hoved: new Map() };
  for (const t of findSportsTabeller(wikitekst)) {
    const k = klassificer(t.sektion);
    if (k.fra) continue; // Presidents Cup og placering er ikke med
    const hvor = `Gruppetabellen i «${t.sektion.join(' › ')}»`;
    if (!ud[k.fase] || !k.gruppe) {
      throw new Error(`${hvor}: fasen «${k.fase}» har ingen grupper i formatet. Afgør formen på siden — der gættes ikke.`);
    }
    if (ud[k.fase].has(k.gruppe)) throw new Error(`${hvor}: gruppe ${k.gruppe} har to tabeller på siden — der gættes ikke, hvilken der gælder.`);
    const f = t.felter;
    const koder = String(f.team_order ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!koder.length) throw new Error(`${hvor} har ingen team_order — siden er ufuldstændig eller ændret.`);
    // Hvor mange går videre: pladserne med resultN=Q. De skal være de
    // ØVERSTE — et Q på plads 4 uden et på plads 3 er en ny betydning.
    const q = Object.entries(f).filter(([n, v]) => /^result\d+$/.test(n) && v === 'Q').map(([n]) => Number(n.slice(6))).sort((a, b) => a - b);
    if (q.some((n, i) => n !== i + 1)) {
      throw new Error(`${hvor}: Q står på plads ${q.join(', ')} — ikke på de øverste pladser. Læs formen på siden — der gættes ikke.`);
    }
    const tal = (navn) => {
      if (f[navn] === undefined || f[navn] === '') return TABEL_STANDARD[navn];
      const n = Number(f[navn]);
      if (!Number.isInteger(n)) throw new Error(`${hvor}: ${navn}=«${f[navn]}» er ikke et helt tal.`);
      return n;
    };
    ud[k.fase].set(k.gruppe, {
      gruppe: k.gruppe,
      hvor,
      koder,
      videre: q.length,
      point: { sejr: tal('winpoints'), uafgjort: tal('drawpoints'), tab: tal('losspoints') },
    });
  }
  return ud;
}

/** Siger tabellen det samme som formatet om point og om, hvor mange der går videre? Ellers kast. */
function tjekTabel(t, videre, format) {
  const p = format.point;
  if (t.point.sejr !== p.sejr || t.point.uafgjort !== p.uafgjort || t.point.tab !== 0) {
    throw new Error(`${t.hvor}: siden giver ${t.point.sejr} point for en sejr, ${t.point.uafgjort} for uafgjort og ${t.point.tab} for et nederlag, `
      + `men formatet siger ${p.sejr}, ${p.uafgjort} og 0. Gruppestillingen ville tælle forkert — ret siden/formatet, intet er skrevet.`);
  }
  if (t.videre !== videre) {
    throw new Error(`${t.hvor}: siden siger, at de ${t.videre} øverste går videre (resultN=Q), men formatet siger ${videre}. `
      + 'Stregen i gruppetabellen ville stå forkert — ret siden/formatet, intet er skrevet.');
  }
}

/**
 * `game.grupper` (datakontrakten): formatets konstanter, efterprøvet mod
 * sidens tabeller, og medlemskabet af de indledende grupper fra kampene.
 *
 * MEDLEMSKAB kommer af handballboxenes gruppe (allerede valideret i
 * byggProgram: 8 × 4, 6 kampe, intet hold i to grupper). Tabellens team_order
 * er kun et krydstjek af MÆNGDEN.
 * RÆKKEFØLGEN inden for en gruppe er PROGRAMRÆKKEFØLGEN: holdenes første
 * optræden i det sorterede program (kickoff, id). Den er stabil, når
 * redaktørerne sorterer team_order efter stillingen, og den er ikke en
 * placering.
 * Hovedrundens HOLD gemmes ikke — de udledes af de kampe, ejeren lægger ind.
 * Her står kun, hvilke indledende grupper en hovedrundegruppe kommer FRA.
 *
 * @param {{tabeller: ReturnType<typeof gruppeTabeller>, fixtures: Array, hold: Array, format: object}} o
 *   fixtures SORTERET (kickoff, id), med `gruppe`
 */
export function byggGrupper({ tabeller, fixtures, hold, format }) {
  const navnFor = (noegle) => (format.faser || VM_FASER).find((f) => f.noegle === noegle).navn;
  const medlemmer = new Map(format.grupper.map((g) => [g, []]));
  const gruppeAf = new Map();
  for (const fx of fixtures) {
    for (const n of [fx.home, fx.away]) {
      if (gruppeAf.has(n)) continue;
      gruppeAf.set(n, fx.gruppe);
      medlemmer.get(fx.gruppe).push(n);
    }
  }

  const sammeNoegler = (m, forventet, fase) => {
    const fundet = [...m.keys()];
    if ([...fundet].sort().join() !== [...forventet].sort().join()) {
      throw new Error(`Gruppetabellerne i fasen «${navnFor(fase)}» er ${fundet.join(', ') || '(ingen)'}, men formatet siger ${forventet.join(', ')}. Intet er skrevet.`);
    }
  };

  // Den indledende runde: point, videre og MÆNGDEN af hold.
  sammeNoegler(tabeller.indledende, format.grupper, 'indledende');
  for (const g of format.grupper) {
    const t = tabeller.indledende.get(g);
    tjekTabel(t, format.videre.indledende, format);
    const paaSiden = t.koder.map((kode) => {
      const h = holdForKode(kode, hold);
      if (!h) throw new Error(`${t.hvor}: holdkoden «${kode}» i team_order findes ikke i ${format.holdFil} — ret holdfilen (hbKode/aliaser), der gættes ikke.`);
      return h.name;
    });
    const kampene = medlemmer.get(g);
    if ([...paaSiden].sort().join() !== [...kampene].sort().join()) {
      throw new Error(`${t.hvor}: tabellen har ${[...paaSiden].sort().join(', ')}, men kampene i gruppe ${g} har ${[...kampene].sort().join(', ')}. `
        + 'Siden modsiger sig selv — ret siden, intet er skrevet.');
    }
  }

  // Hovedrunden: point, videre og hvilke indledende grupper holdene kommer
  // fra — pladsholderen «A1» eller et rigtigt hold fra gruppe A.
  const hovedNavne = Object.keys(format.hovedgrupper);
  sammeNoegler(tabeller.hoved, hovedNavne, 'hoved');
  const n = format.videre.indledende;
  for (const navn of hovedNavne) {
    const t = tabeller.hoved.get(navn);
    tjekTabel(t, format.videre.hoved, format);
    const fra = format.hovedgrupper[navn];
    const bogstaver = t.koder.map((kode) => {
      const ph = /^([A-Z])(\d)$/.exec(kode);
      if (ph) {
        if (!format.grupper.includes(ph[1]) || Number(ph[2]) < 1 || Number(ph[2]) > n) {
          throw new Error(`${t.hvor}: pladsholderen «${kode}» i team_order er ikke et af de ${n} bedste hold fra en indledende gruppe. Intet er skrevet.`);
        }
        return ph[1];
      }
      const h = holdForKode(kode, hold);
      if (!h || !gruppeAf.has(h.name)) {
        throw new Error(`${t.hvor}: «${kode}» i team_order er hverken en pladsholder (A1) eller et hold fra den indledende runde. Intet er skrevet.`);
      }
      return gruppeAf.get(h.name);
    });
    const ok = bogstaver.length === n * fra.length
      && fra.every((b) => bogstaver.filter((x) => x === b).length === n);
    if (!ok) {
      throw new Error(`${t.hvor}: team_order (${t.koder.join(', ')}) kommer fra gruppe ${[...new Set(bogstaver)].sort().join(', ')}, `
        + `men formatet siger de ${n} bedste fra gruppe ${fra.join(' og ')}. Ret siden/formatet, intet er skrevet.`);
    }
  }

  return {
    point: { sejr: format.point.sejr, uafgjort: format.point.uafgjort },
    faser: [
      { fase: navnFor('indledende'), videre: format.videre.indledende, grupper: format.grupper.map((g) => ({ navn: g, hold: medlemmer.get(g) })) },
      { fase: navnFor('hoved'), videre: format.videre.hoved, grupper: hovedNavne.map((g) => ({ navn: g, fra: [...format.hovedgrupper[g]] })) },
    ],
  };
}

/** Holdet for en kode — eller kast. Aldrig en pladsholder i den indledende runde. */
function holdEllerKast(side, kamp, hold, holdFil = VM2027_FORMAT.holdFil) {
  const hvor = `Kamp nr. ${kamp.nr} (${kamp.sektion.join(' › ')})`;
  if (!side?.kode) throw new Error(`${hvor}: holdet er ${side?.pladsholder ? `pladsholderen «${side.pladsholder}»` : 'tomt'} — den indledende runde skal have rigtige hold.`);
  const t = holdForKode(side.kode, hold);
  if (!t) throw new Error(`${hvor}: holdkoden «${side.kode}» findes ikke i ${holdFil} — ret holdfilen (hbKode/aliaser), der gættes ikke.`);
  return t;
}

/**
 * Hele vejen: siden → {fixtures, faser, grupper, advarsler, usikreTider}.
 * @param {string} wikitekst
 * @param {{hold?: Array, format?: object}} [o]
 */
export function byggProgram(wikitekst, { hold = HAANDBOLD_VM2027_HOLD, format = VM2027_FORMAT } = {}) {
  const forskydning = sidensForskydning(wikitekst);
  const { kampe, advarsler } = klassificeredeKampe(wikitekst);
  tjekTidszone(forskydning, [...new Set(kampe.map((k) => k.dato))].sort(), format.tidszone);

  // Antal pr. fase — formatet er en påstand om siden, og den efterprøves.
  for (const [fase, n] of Object.entries(format.kampe)) {
    const fundet = kampe.filter((k) => k.fase === fase).length;
    if (fundet !== n) throw new Error(`Fasen «${fase}» har ${fundet} kampe på siden, men formatet siger ${n}. Intet er skrevet.`);
  }
  const { faser, rundeForDato } = byggFaser(kampe, format.faser || VM_FASER);

  const indledende = kampe.filter((k) => k.fase === 'indledende');
  const fixtures = [];
  const usikreTider = [];
  const pr = new Map(); // gruppe → {hold:Set, kampe:n, pr hold}
  for (const k of indledende) {
    const h = holdEllerKast(k.hjemme, k, hold, format.holdFil);
    const u = holdEllerKast(k.ude, k, hold, format.holdFil);
    if (h === u) throw new Error(`Kamp nr. ${k.nr}: ${h.name} møder sig selv.`);
    if (!k.tid) {
      throw new Error(`Kamp nr. ${k.nr} (${h.name}–${u.name}, ${k.dato}) har intet tidspunkt. `
        + 'En kamp uden kickoff oprettes aldrig (kickoff er tip-deadline) — vent på tiden, eller sæt den i hånden.');
    }
    const fx = {
      id: `r${rundeForDato.get(k.dato)}-${h.hbKode.toLowerCase()}-${u.hbKode.toLowerCase()}`,
      round: rundeForDato.get(k.dato),
      home: h.name,
      away: u.name,
      kickoff: utcIso(k.dato, k.tid, forskydning),
      gruppe: k.gruppe,
    };
    if (k.tidSenest) {
      // Et VINDUE («18:00/30»): den TIDLIGSTE tid er deadline. Så lukker
      // tippet aldrig efter kampstart; i værste fald 30 min for tidligt.
      // Rettes med seed-football --kickoffs-only, når tiden ligger fast.
      fx.kickoffSenest = utcIso(k.dato, k.tidSenest, forskydning);
      usikreTider.push(`${fx.id} ${h.name}–${u.name} ${k.dato}: siden siger «${k.tid}/${k.tidSenest}» — deadline sat til ${k.tid} (det tidligste)`);
    }
    fixtures.push(fx);
    const g = pr.get(k.gruppe) || { hold: new Map(), kampe: 0 };
    g.kampe += 1;
    for (const t of [h, u]) g.hold.set(t.name, (g.hold.get(t.name) || 0) + 1);
    pr.set(k.gruppe, g);
  }

  // Grupperne: præcis formatets bogstaver, 4 hold, 6 kampe, 3 pr. hold, og
  // ingen hold i to grupper.
  const set = new Set();
  if ([...pr.keys()].sort().join() !== format.grupper.join()) {
    throw new Error(`Grupperne på siden er ${[...pr.keys()].sort().join(', ')}, ikke ${format.grupper.join(', ')}.`);
  }
  for (const [navn, g] of pr) {
    const n = format.holdPrGruppe;
    if (g.hold.size !== n || g.kampe !== (n * (n - 1)) / 2 || [...g.hold.values()].some((x) => x !== n - 1)) {
      throw new Error(`Gruppe ${navn} har ${g.hold.size} hold og ${g.kampe} kampe — ikke ${n} hold, der møder hinanden én gang.`);
    }
    for (const t of g.hold.keys()) {
      if (set.has(t)) throw new Error(`${t} står i to grupper.`);
      set.add(t);
    }
  }
  if (set.size !== format.antalHold) throw new Error(`Programmet har ${set.size} hold, ikke ${format.antalHold}.`);
  if (hold.length !== format.antalHold) throw new Error(`Holdfilen har ${hold.length} hold, ikke ${format.antalHold}.`);

  const rettelser = anvendRettelser(fixtures, format, advarsler);

  fixtures.sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id));
  // Efter sorteringen: gruppernes rækkefølge er programrækkefølgen.
  const grupper = byggGrupper({ tabeller: gruppeTabeller(wikitekst), fixtures, hold, format });
  return { fixtures, faser, grupper, advarsler, usikreTider, rettelser, forskydningMin: forskydning };
}

/**
 * Formatets navngivne kickoff-rettelser (format.rettelser) lagt på kampene.
 * Kaster, hvis en rettelse rammer en kamp, siden ikke har, eller ikke er en
 * UTC-tid med kilde — der gættes ikke om en tip-deadline. Siger siden ALLEREDE
 * det samme, er rettelsen overflødig: advarsel, og intet ændres.
 * @returns {Array<{id:string, fra:string, til:string, kilde:string}>}
 */
export function anvendRettelser(fixtures, format, advarsler) {
  const ud = [];
  for (const [id, r] of Object.entries(format.rettelser || {})) {
    const fx = fixtures.find((f) => f.id === id);
    if (!fx) throw new Error(`Rettelsen for ${id} rammer ingen kamp i programmet — fjern den fra formatet (${format.titel}).`);
    if (typeof r?.kickoff !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.kickoff) || !Number.isFinite(Date.parse(r.kickoff))) {
      throw new Error(`Rettelsen for ${id} har intet gyldigt UTC-kickoff («${r?.kickoff}») — intet er skrevet.`);
    }
    if (typeof r.kilde !== 'string' || !r.kilde.trim()) throw new Error(`Rettelsen for ${id} har ingen kilde — en rettelse uden kilde er en påstand.`);
    if (fx.kickoff === r.kickoff) {
      advarsler.push(`(rettelse) ${id}: siden siger nu selv ${r.kickoff} — rettelsen er overflødig; fjern den fra formatet.`);
      continue;
    }
    ud.push({ id, fra: fx.kickoff, til: r.kickoff, kilde: r.kilde });
    fx.kickoff = r.kickoff;
  }
  return ud;
}

/** Minutter øst for UTC → «UTC+1», «UTC−3», «UTC+5:30». Til noten — tidszonen står i SIDEN, ikke her. */
export function utcTekst(min) {
  if (!Number.isInteger(min)) throw new Error(`utcTekst: forskydningen ${min} er ikke et helt antal minutter`);
  const a = Math.abs(min);
  const t = Math.floor(a / 60);
  const m = a % 60;
  return `UTC${min < 0 ? '−' : '+'}${t}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/** Wikipedias adresse for en side (til kildeangivelsen). */
export const wikiSideUrl = (titel) => `https://en.wikipedia.org/wiki/${encodeURIComponent(String(titel).replace(/ /g, '_')).replace(/%27/g, "'")}`;

// Noten nævner de faser, der er én runde — afledt af faserne, ikke skrevet.
const enRundeNavne = (faser = VM_FASER) => {
  const n = faser.filter((f) => f.enRunde).map((f) => f.bestemt.toLowerCase());
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} og ${n.at(-1)}` : n.join('');
};

/**
 * Filen, scriptet skriver (scripts/haandbold-vm2027-program.json). seed-football
 * læser `fixtures` og viser `_note`; `faser` og `grupper` kopieres ordret til
 * scripts/games.mjs (game.faser og game.grupper — games.test.mjs binder dem).
 */
export function programFil(p, { titel, revid = null, hentet = null, format = VM2027_FORMAT }) {
  const dato = hentet ? String(hentet).slice(0, 10) : 'ukendt dato';
  return {
    _note: `${format.titel}, den indledende runde: ${p.fixtures.length} kampe. Bygget af scripts/haandbold-program.mjs `
      + `fra Wikipedia («${titel}», revision ${revid ?? 'ukendt'}, hentet ${dato}); indholdet er CC BY-SA 4.0. `
      + `kickoff er UTC (siden angiver lokal tid ${utcTekst(p.forskydningMin)}). id = r{runde}-{hjemmekode}-{udekode}, runde = spilledag med mindst én medtaget kamp `
      + `(${enRundeNavne(format.faser)} er dog hver én runde, også over flere datoer: sidsteDato). `
      + 'kickoffSenest står kun, hvor siden har et tidsvindue — deadline er da det tidligste. '
      + 'kickoffSenest og gruppe når IKKE kampene i databasen (seed-football skriver kun round, home, away, kickoff, Elo og odds); vinduet huskes kun her, '
      + 'men gruppen når spillet via grupper. faser og grupper er game.faser og game.grupper (holdene i programrækkefølge) og kopieres ordret til scripts/games.mjs. '
      + 'RET ALDRIG I HÅNDEN: kør scriptet igen.'
      + (p.rettelser?.length
        ? ` RETTELSER: ${p.rettelser.length} kickoff afviger bevidst fra siden (formatets rettelser i scripts/lib/haandboldProgram.mjs) — `
          + 'før, efter og kilde står i rettelser.'
        : ''),
    kilde: { side: titel, url: wikiSideUrl(titel), revid, hentet, licens: 'CC BY-SA 4.0' },
    faser: p.faser,
    grupper: p.grupper,
    usikreTider: p.usikreTider,
    // Kun når der ER rettelser — et program uden (VM 2027) er uændret.
    ...(p.rettelser?.length ? { rettelser: p.rettelser } : {}),
    fixtures: p.fixtures,
  };
}
