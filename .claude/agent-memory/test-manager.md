# Test Manager — hukommelse

## Faldgruber fundet ved mutationstest

- **En "ens kickoff inden for en runde"-påstand kan overleve, når testen kun
  tjekker ANTAL og HVILKEN RUNDE, aldrig den enkelte kamps eget tidspunkt.**
  `e2e/fixtures/seed-e2e.mjs`s `kampPlan()` (commit 6b6c56b, PR #227) har i sin
  docstring en eksplicit designbeslutning: "ENS KICKOFF INDEN FOR EN RUNDE" —
  runde 20's to kampe fik begge `nu + 3 * TIME` i stedet for den gamle
  `+3h/+27h`. Mutation: sæt den ANDEN runde-20-kamp tilbage til `nu + 27 * TIME`
  (den gamle værdi) — `seed-e2e.test.mjs`s fejetest over alle 168×2 ugetimer
  forblev 100 % GRØN. Årsagen: testens `kortPaa()`-hjælper (og dermed
  `groupByRound`/`efterslaebPaaRunde`, som den bevidst bruger fra fladen) tester
  kun `egne.length` (stadig 2, uanset de to kampes indbyrdes afstand) og hvilke
  ANDRE runder der låner ind — aldrig de to søsterkampes egen indbyrdes
  kickoff-afstand. `FootballTip.jsx`s "Næste kamp låser om"-tæller
  (`round-head__deadline--soon`, linje ~543) bruger kun den TIDLIGSTE ulåste
  kamp, så heller ikke den fanger det — hverken enhedstests
  (`FootballTip.invarianter.test.jsx`) eller e2e (`laant.spec.js`) asserterer
  på den SENESTE kamps tidspunkt i en runde. De to andre grene af samme
  mutation (runde 19: nu−7d/nu−6d → nu−7d/nu−7d, runde 18: nu−14d/nu−13d →
  nu−14d/nu−14d) BLEV fanget, fordi de rykker en kamp over en UGE-grænse, hvad
  runde 20's `+3h` vs. `+27h` typisk ikke gør (begge ligger som regel i samme
  uge som den tredje "kommende" uge). Konklusion: "ens kickoff" er en
  ubevist kommentar-påstand i koden, ikke en testet invariant — den bryder ikke
  synligt for nogen assertion, medmindre en runde 20-kamp rykkes så langt at den
  krydser et ugeskel (og selv da rammer den næppe nogen eksisterende test, for
  ingen af dem kigger på "min egen søsterkamps tidspunkt"). Tjek næste gang en
  kommentar hævder "X og Y skal ligge ens/tæt": findes der en assertion, der
  sammenligner de to konkrete værdier direkte (fx begge kickoff-tal, eller en
  UI-tekst der nævner begges afstand) — ikke kun en optælling eller en
  MIN/MAX-aggregering, der er ligeglad med den ene af dem?

- **Et fixture, hvor ALLE synlige rækker allerede er i den tilstand, gaten
  tester, kan ikke fange en fjernet gate.** `FootballTip.jsx:1065`
  `{locked && <LeagueBets/>}` styrer, om "Se ligaens tips"-knappen vises —
  KUN for låste kampe. `e2e/platform/laas.spec.js` besøger udelukkende
  runde 19, hvor ALLE kampe er låste (seedet sådan med vilje). Mutation:
  `{locked &&` → `{true &&` (gaten fjernet helt) — hele suiten (alle 6
  platform-tests, inkl. `tip.spec.js` på den ÅBNE runde 20) forblev GRØN,
  fordi ingen test asserterer FRAVÆRET af knappen på en åben kamp. Testet
  2026-09-03 på branch `claude/multi-game-player-collection-21mc1w`. Mangler:
  en negativ assertion i `tip.spec.js` (runde 20) på
  `getByRole('button', {name:'Se ligaens tips'})` → `toHaveCount(0)`.
  Generelt mønster: når et fixture kun rummer ÉN tilstand af en betinget
  render (kun låste, kun åbne, kun godkendte), beviser ingen assertion i det
  fixture, at betingelsen faktisk styrer noget — kun at værdien, der plejer
  at følge med tilstanden, er der. Spørg altid: findes der et andet fixture
  i samme spec-fil (eller en søster-spec), hvor gaten ville give et ANDET
  udfald, og asserterer noget dér på fraværet?

- **En Firestore-collection-query er alt-eller-intet under security rules,
  ikke per-dokument.** Forventede at fjerne `hasAny(myLeagueIds())`-grenen i
  `firestore.rules` (players-read) ville give 1 række (spillerens eget
  dokument, som stadig er læsbart via `uid==auth.uid`) og 1 afvist
  (medspillerens). Faktisk observeret: en `array-contains-any`-query, hvor
  BARE ét af de matchende dokumenter fejler reglen, gør HELE queryen
  `permission-denied` — også ens eget dokument, der isoleret ville være
  tilladt. `useGameStandings.js` fanger det i onSnapshot-fejlhandleren
  (`console.error` + `setError`), så UI'et skifter til fejltilstand, og
  `raekker` bliver 0, ikke 1. Test dette empirisk næste gang i stedet for at
  antage delvis-læsning — Firestores regelmotor evaluerer QUERY-resultatet
  som helhed for `list`, ikke dokument for dokument sådan som en `get()`
  ville.

- **`fakeDb.set(ref, data, {merge:true})` skelner ikke create fra update.**
  I `functions-platform/syncProviders.test.js` kaster `batch.update()` på et
  ukendt dokument-id (rigtigt — spejler ægte Firestore), men `batch.set()`
  med `merge:true` gør IKKE — den skriver bare op'et uanset om id'et findes.
  En kildekode-mutation, der bytter `batch.update(...)` til
  `batch.set(..., {merge:true})`, overlever derfor suiten fuldstændig, selv
  om kommentaren og commit-beskeden eksplicit hævder "aldrig set (kan ikke
  oprette kampe)". Årsagen: alle testede write-mål findes allerede i fakeDb'et
  (resolved id'er kommer fra `alle.map(m => m.id)`, så de findes pr.
  definition), så create-vs-update-skellet aldrig bliver testet i praksis.
  Findes samme mønster igen (en `never set()`-påstand), tjek om fakeDb'ets
  `set()` reelt fejler på et ukendt id — ikke bare om testen "består".
  (Set ved: Kickoff-synk, commit ef65a8a, `functions-platform/superligaSync.js`.)

- **En "andet gennemløb fanger X"-kommentar kan være ubevist, selv med
  grønne grænsetests.** `londonTilUtcMs` i `functions-platform/seedFootball.js`
  itererer to gange for at ramme BST/GMT-skiftedøgnet korrekt. Testens fire
  skiftedøgn-punkter (00:59 og 02:00 på begge sider af springet) rammer
  IDENTISK resultat med kun ét gennemløb — fjern den anden iteration, og
  ALLE tests forbliver grønne. Den reelle forskel ligger kun i det
  ikke-eksisterende/tvetydige klokkeslæt under selve spring-forward
  (01:00-01:59 lokal tid, som slet ikke findes i London den dag) — et
  interval testen bevidst undgår. Konklusion: algoritmens ekstra
  robusthed er ikke fejlbevist for de faktisk anvendte input (kampe spiller
  aldrig i det tvetydige vindue), men selve KODEKOMMENTARENS påstand
  ("andet gennemløb fanger skiftedøgnet") er ikke mutationsbevist af
  testsuiten som den står. Tjek næste gang: findes der et input, hvor
  fjernelse af en "sikkerheds-iteration" rent faktisk ændrer et testet
  resultat — ikke kun et teoretisk resultat.

- **En stub-provider i core-tests kan skjule, at den RIGTIGE provider-metode
  aldrig køres.** `syncKickoffsCore`-testene i `syncProviders.test.js`
  bruger en hånd-rullet `provider(fixtures)`-hjælper med sin egen
  `async hentKickoffs() { return fixtures; }` — den kalder ALDRIG
  `PROVIDERS.pulselive.hentKickoffs`. Zone-vagten
  (`kickoffTimezoneString !== 'Europe/London'` → kast) og null-kickoff-vejen
  i den ægte pulselive-provider er derfor 100 % udækket: fjern hele
  guard-blokken i `syncProviders.js`, og samtlige 453 tests forbliver
  grønne. Testdata (`testdata/pulselive-matches.json`) har rigelig
  `kickoffTimezoneString: "Europe/London"` at teste imod, men ingen test
  bruger det. Tjek næste gang en provider får en ny metode: findes der en
  test, der kalder PROVIDERS.<navn>.<metode> direkte — ikke kun kernen med
  en stub der omgår den?

- **`String(m.matchId)` overlever, hvis alle fixtures allerede leverer
  matchId som streng.** `functions-platform/syncProviders.js`, pulselive
  `hentLive` (commit 690829a): både `sourceKey: String(m.matchId)` i
  events-mapningen OG `stadigIGang: new Set(iGang.map((m) => String(m.matchId)))`
  kan hver for sig droppes ned til `m.matchId` uden at en eneste test fejler
  — 470/470 grønne. Årsagen: `testdata/pulselive-matches.json` gemmer
  matchId som JSON-STRENG (`"matchId": "2645195"`), og alle håndskrevne
  test-fixtures (`iGangAf('FirstHalf', '801')`, `matchId: '901'`) følger
  samme vane. `String()` på en streng er en no-op, så coercion-formålet
  ("rå tal/objekt fra kilden må ikke blive en anden Set/Map-nøgle end den
  tilsvarende streng-baserede docId-opslagsnøgle") er reelt ubevist.
  `hentFaerdige` og `hentKickoffs` har samme mønster, samme ubeviste status.
  Tjek næste gang en `String(felt)`-coercion tilføjes: findes der ÉT fixture
  (rå JSON eller håndskrevet), hvor feltet rent faktisk IKKE allerede er en
  streng?

- **En "ombryd ved cursor"-test kan bevise INDHOLDET uden at bevise CURSOR-
  POSITIONEN.** `BroadcastTab.jsx`s `wrapSelection`/`insertBlock` flytter
  cursoren efter en programmatisk tekstændring via
  `requestAnimationFrame(() => { el.focus(); el.setSelectionRange(pos, pos); })`
  (samlet i `flytCursor(el, pos)` ved commit 935e32d). Den eneste test, der
  rører denne kode (`BroadcastTabPlatform.test.jsx`, "ombryder den markerede
  tekst ved cursor — ikke for enden"), asserterer kun `ta.value` lige efter
  `fireEvent.click` — ALDRIG `ta.selectionStart`/`selectionEnd` efter rAF er
  kørt. Mutationstestet: at gøre `flytCursor` til en total no-op (`return;`
  som første linje) OG at hardkode `setSelectionRange(0, 0)` uanset `pos`
  overlever BEGGE med alle 19 tests i BroadcastTab*.test.jsx grønne. Desuden
  klikker INGEN test nogensinde på "Overskrift"/"Punktliste"
  (`insertBlock`-vejen), så både dens kald til `flytCursor` og dens
  null-el-gren (`if (!el) return;`) er 100 % udækket. Gapet er ikke nyt (det
  gamle duplikerede kode havde samme mangel), men det gør en fremtidig
  cursor-position-regression usynlig for suiten. Tjek næste gang: findes der
  en test, der læser `el.selectionStart`/`selectionEnd` (evt. efter
  `await new Promise(requestAnimationFrame)` eller `vi.useFakeTimers` +
  `vi.advanceTimersToNextFrame`) — ikke kun værdien af feltet?

- **En fake-db, der aldrig kaster på `undefined`, beviser intet om "UDELAD
  frem for undefined".** `functions-platform/syncXg.test.js` (xG-sweep,
  commit 7a1f8b1) har en kommentar og en test ("UDELADER en kamp med
  ubrugelige tal") der eksplicit begrunder guarden med, at Admin SDK KASTER på
  `undefined` i en batch uden `ignoreUndefinedProperties`. Men `fakeDb().batch().set()`
  i samme fil gemmer bare objektet ukritisk — den kaster aldrig. Testen
  bestod kun, fordi guarden (`Number.isFinite(r.xgHome) || …`) også styrer
  HVILKE id'er der overhovedet skrives, så en fjernet guard viste sig som en
  ekstra id i `db.skrevet`, ikke som et kastet undefined. Bevist konkret ved
  mutation: hvis man i stedet lader guarden stå, men TILFØJER et nyt felt til
  `batch.set(...)`-objektet, der kan være `undefined` (fx et ekstra
  metadata-felt fra provideren) uden selv at være guardet, forbliver alle 8
  tests grønne — fake'en opdager det aldrig. Tjek næste gang en kommentar
  påstår "Admin SDK kaster på undefined": lad fake-db'ens `set()` rent
  faktisk kaste, hvis noget felt i det skrevne objekt er `undefined` — ellers
  er påstanden kun dokumentation, ikke bevist.

- **En kernefunktions try/catch-grænse kan være helt udenfor testsuiten,
  hvis dens WRAPPER (her `functions-platform/index.js`s `onSchedule`-handler)
  ikke har en testfil overhovedet.** For xG-sweepet (commit 7a1f8b1) er hele
  begrundelsen for at flytte xG-hentning ud af minut-synken, at "en fejl i
  xG-hentningen ikke må stoppe facit-synken" — men det er index.js's
  `try { … } catch { st.fejl(...) }` omkring `syncXgCore`-kaldet, der bærer
  det løfte, og index.js har INGEN testfil (`index*test*` findes slet ikke,
  og det gælder også de ældre blokke: resultat- og standings-synken i samme
  sweep er lige så udækkede). Mutationsbevist: at pakke `provider.hentXg(...)`
  ind i et internt `try/catch` i `syncXgCore` selv (så fejlen ALDRIG når
  index.js's catch, og driftlog-alarmen derfor aldrig udløses) lader alle 8
  tests i `syncXg.test.js` forblive grønne — fordi ingen test nogensinde
  lader `hentXg` kaste. Samme blinde vinkel gælder driftlog-linjens PRÆCISE
  tal og gren (`manglede`, `skrevet`, `manglede-skrevet`, de tre `st.ok`/
  `st.advarsel`-grene i index.js) — ingen test læser den streng eller det
  `{xgMangler:…}`-objekt. Tjek næste gang nyt maskineri lægges i en
  `onSchedule`-handler: findes der overhovedet en testfil for wrapperen, og
  hvis ikke — findes der i det mindste en test på core-niveau, hvor
  afhængigheden (her provideren) KASTER, så man beviser at fejlen propagerer
  ud i stedet for at blive slugt et sted på vejen?

- **En provider-implementations FELT-PARSING kan være 100 % udækket, selvom
  kernen der kalder den er grundigt testet.** `syncProviders.js`s nye
  `superliga.hentXg` og `pulselive.hentXg` (commit 7a1f8b1) har hver deres
  URL-opbygning, JSON-sti (`xg.home`/`xg.away` hhv.
  `stats.expectedGoals`) og side-matching (`x.side.toLowerCase() === 'home'`).
  `syncProviders.test.js` har INGEN `hentXg`-tests overhovedet —
  `syncXg.test.js` tester kun `syncXgCore` med hånd-rullede fake-providers,
  der aldrig kalder den rigtige implementation. Mutationsbevist: at ændre
  feltnavnet i begge providers (`xg.home` → `xg.homeXXX`,
  `stats.expectedGoals` → `stats.expectedGoalsXXX`) — hvilket i produktion
  ville betyde xG ALDRIG bliver hentet for nogen kamp nogensinde — lader hele
  `functions-platform`-suiten (199 relevante tests) forblive grøn. Tjek næste
  gang en provider får en ny metode: findes der en test, der kalder
  `PROVIDERS.<navn>.<metode>` direkte med en fetchFn-stub, der returnerer et
  fixture i kildens ægte form — ikke kun kernen med en fake, der omgår hele
  parsing-laget? (Samme mønster som "stub-provider i core-tests" ovenfor,
  men her mangler den ægte providers test FULDSTÆNDIGT, ikke kun delvist.)

- **Et loft (`XG_LOFT`), hvis test-fixture bruger konstanten selv til at
  udlede sin egen størrelse, tester kun MEKANISMEN "slice til N", aldrig at
  N ER 30.** `functions-platform/superligaSync.test.js` (nej,
  `syncXg.test.js`) bygger sit loft-fixture som
  `Array.from({length: XG_LOFT + 7}, …)` — muterer man `XG_LOFT` til 0,
  fejler suiten (mekanismen virker), men muterer man den til et vilkårligt
  STORT tal (999999), forbliver alle 8 tests grønne, fordi fixturet vokser
  med konstanten. Den forretningsmæssige begrundelse i kommentaren ("30 er
  valgt så en fuld sæsons efterslæb hentes på under et døgn") er derfor
  ubevist af suiten — kun selve loft-mekanismen er det. Tjek næste gang et
  loft/en grænseværdi testes med `KONSTANT + n`-fixtures: findes der ét
  hardkodet tal i testen (uafhængigt af selve konstanten), der ville
  fange, hvis nogen ændrede den forretningsmæssige værdi ved et uheld?

## Holdsidens kamphop til Tip-fanen (`?kamp=`, commit c986768, 6/9 2026)

- **Alle 11 planlagte mutationer på denne ændring blev fanget — første
  eksempel på en QC-forbedret plan, hvor selve mutationssvaret bagefter er
  100 % rødt.** Testmanager-listen (a–g, i–k) dræbte hver eneste gren:
  fjernet startrunde-gate i `HoldSide.jsx` (a), runde-0-linket åbnet (b),
  forkert runde i linket (c), fjernet ref-vagt i `FootballTip.jsx` (d),
  fremhæv-alle (e), rundeskift bevarer `kamp` (f), `scrollIntoView` aldrig
  kaldt (g), `gameTabPath` udelader `kamp` (i), og modstandernavnet fik sit
  eget `hold=`-link igen i `HoldSide.jsx` (k) — alle røde. Mønstret, der
  plejer at snyde (fixture med kun én tilstand af en gate) var IKKE til
  stede her, fordi planen selv havde skrevet et startRound-fixture og et
  runde-0-fixture ind i testen på forhånd (QC-fund fra selve planen, se
  `.claude/agent-memory/quality-control-manager.md`).
- **(h) `GamePage.setTab`'s `next.delete('kamp')` har INGEN dækkende test —
  bekræftet ved mutation, ikke kun ved fravær af søgeresultat.** Fjernet
  linjen i `GamePage.jsx:92`, kørt `GamePage.test.jsx` +
  `GamePageForladt.test.jsx`: 12/12 grønne. Ingen test i de to filer sætter
  `?kamp=` og skifter fane. `GameTabLink.test.jsx`s rørføringstest af selve
  `gameTabPath`/`GameTabLink`-komponenten dækker IKKE dette — den tester kun
  at parameteren kan BYGGES, ikke at `GamePage` FJERNER den ved faneskift.
  Mangler: en test i `GamePage.test.jsx`, der sætter URL til
  `?fane=tip&kamp=x`, klikker en anden fane-knap, og asserterer at
  `searchParams` (eller den fremviste URL) ikke længere indeholder `kamp=`
  — samme mønster som `hold`-testen, der allerede findes for netop denne
  komponent (`next.delete('hold')` to linjer over, som ligeledes bør
  tjekkes — hvis den findes, brug samme skabelon for `kamp`).
  Konsekvens i praksis, hvis regressionen sker: lavt — et forladt
  `?kamp=`-flag på en anden fane fremhæver intet (kampens id findes ikke i
  Elo/Stilling/etc.), men SKAL rettes for at lukke hullet permanent, ikke
  fordi det er farligt nu.

## `maalModXg`/xG på kampkort + holdside (commit 57a5221, aug. 2026)

- **`m.result &&` i kampkortets xG-vagt kan fjernes helt uden at én test
  fejler.** `FootballTip.jsx:692` gater xG-linjen på
  `m.result && typeof m.xgHome === 'number' && Number.isFinite(...)`. Ingen
  fixture i `tipPil.test.jsx` sætter `xgHome`/`xgAway` på en kamp UDEN
  `result` — så den branch, der forhindrer en xG-linje på en endnu ikke
  afgjort kamp (fx et facit, der er fortrudt/ryddet, mens xG-feltet stadig
  ligger tilbage — "hvad hvis handlingen fortrydes igen"), er 100 % udækket.
  Mutationsbevist ved at fjerne `m.result &&` — alle 11 tests forblev grønne.
- **`typeof m.xgHome === 'number'` er redundant ved siden af
  `Number.isFinite(m.xgHome)` — men det er IKKE symmetrisk med den anden
  vagt.** `Number.isFinite` afviser (per spec) alt, der ikke er af typen
  Number, FØR den tjekker finite — så `typeof === 'number' &&` bidrager intet
  ekstra, og fjernes det, forbliver alle tests grønne (bevist). Den vagt, der
  IKKE er redundant, er `Number.isFinite` selv: fjern DEN og behold kun
  `typeof`, og NaN/Infinity ville slippe igennem til `fmtDec`, hvor
  `Number(NaN) || 0` bliver til **"0,0"** — præcis den løgn, kode-kommentaren
  eksplicit forbyder ("aldrig 0,0 for et tal, vi mangler"). Ingen test sætter
  `xgHome: NaN`, så denne mutation overlever OGSÅ (bevist). To forskellige
  fund under samme linje: den ene halvdel er dødvægt, den anden er den reelle
  vagt og er udækket for sit eget canonical failure-case.
- **`XG_PROVIDERE` (`src/features/games/spilEvner.js:30`) har NUL direkte
  tests.** I modsætning til søskende-konstanterne `KICKOFF_PROVIDERE` og
  `RESULTAT_PROVIDERE` (som i `spilEvner.test.js` hver har en
  `[...SET].sort()).toEqual([...])`-test OG en games.mjs-spejlingstest),
  mangler `XG_PROVIDERE`/`harXg` helt i `spilEvner.test.js`. Den eneste
  dækning er indirekte via `FootballHelp`-guidens render-test i
  `xgFlade.test.jsx` (superliga→vist, 'ukendt'→skjult). Mutationsbevist:
  `XG_PROVIDERE = new Set(['pulselive','superliga','en-tredje-uden-hentXg'])`
  overlever HELE suiten (spilEvner.test.js + xgFlade.test.jsx +
  FootballHelp.test.jsx alle grønne) — den præcise "puljeLockRound"-fælde fra
  CLAUDE.md: en gate, der i dag tilfældigt matcher de rigtige providere (begge
  eksisterende har faktisk `hentXg` i `functions-platform/syncProviders.js`),
  men ingen paritetstest binder den dertil. `KICKOFF_PROVIDERE` har SAMME
  mangel på den ægte server-parity (ingen test i `functions-platform` binder
  den til `hentKickoffs`-tilstedeværelse) — det er altså et eksisterende,
  bredere hul, ikke noget denne ændring alene indførte, men `XG_PROVIDERE`
  mangler oveni den simple set-indholds-test, søskende-konstanterne HAR.
- **En betinget "mangler-data"-sætning i UI-teksten kan mangle sin negative
  gren.** `HoldSide.jsx:185-187`: `xgTal.kampe < xgTal.spillede ? "...holdet
  har spillet X kampe..." : '.'`. Ingen test bekræfter, at teksten IKKE viser
  "holdet har spillet X kampe"-sætningen, når `kampe === spillede` (intet
  data mangler). Mutationsbevist: hardkoder man betingelsen til `true` (så
  advarslen ALTID vises, også når intet mangler), forbliver alle 10 tests i
  `xgFlade.test.jsx` grønne.
- **To fraværs-tests for det forbudte ordforråd (`FORBUDTE`) er trivielt
  grønne, hvis HELE kortet forsvinder.** Både 'ingen dom om kampen'
  (`tipPil.test.jsx`) og 'fælder INGEN dom' (`xgFlade.test.jsx`) asserterer
  kun `not.toContain(ord)` på `document.body.textContent` — ingen positiv
  `toBeInTheDocument()` ved siden af. Mutationsbevist isoleret
  (`{false && xgTal && (...)`}`i HoldSide.jsx): kørt ALENE med `-t "fælder
  INGEN dom"` består testen trivielt (kortet renderes aldrig, så der er intet
  forbudt ord at finde). Kørt som HELE filen fanges mutationen dog af
  søskende-tests (4/10 fejler) — så det er ikke et blokerende hul i sig selv,
  men et skrøbeligt mønster: en fremtidig sletning af netop DENNE ene test
  (fx ved en "oprydning") ville ikke i sig selv gøre nogen anden test rød for
  akkurat dette scenarie. Tjek næste gang en forbudt-ordliste-test skrives:
  parr den altid med en positiv assertion i SAMME test, ikke kun i naboer.
- **De fire hjemme/ude-ombytninger i `maalModXg` (mål/imod/xg/xgImod) er
  ALLE fanget**, fordi testens fixture er bevidst asymmetrisk (AGF
  hjemme 2-0 / xG 1,4-0,7, AGF ude 1-3 / xG 0,9-2,2) — ingen af de fire felter
  har samme værdi hjemme og ude. God fixture-praksis, værd at genbruge:
  et symmetrisk fixture (fx samme scoreline hjemme og ude) ville have skjult
  alle fire.
- **Selve invarianten "begge kolonner samme kampe" ER mutationsbevist på
  rette lag.** At flytte `maal += …; imod += …;` til FØR xG-tjekket (så mål
  tælles for en kamp uden xG) fanges direkte af
  `holdStatistik.test.js`-testen "BEGGE tal dækker samme kampe" (6 mod
  forventet 2). Denne del af planens kernepåstand er altså bevist, i
  modsætning til de fund ovenfor.

## `livescoreHold.js` — kortlægning til livescore.com (commit 9d7c1fa, aug. 2026)

- **En 14-cifre-regex, der kun tester NEDRE grænse, lader ØVRE grænse
  overleve.** `kampNoegle`s `/^\d{14}$/`-vagt (`functions-platform/livescoreHold.js:81`)
  har et testbatteri (`livescoreHold.test.js` "afviser en tid, der ikke er 14
  cifre") med kun FOR KORTE/forkerte strenge (`''`, `null`, `undefined`,
  `'2026083119'` (10 cifre), `'20260831190000Z'`, `'abc'`) — ingen for LANG
  numerisk streng. Mutationsbevist: at bytte regex til `/^\d{14,30}$/` lader
  alle 10 tests i filen forblive grønne, fordi ingen fixture nogensinde giver
  en ren, udelukkende-cifret streng på 15+ tegn. Samme mønster som "et bånd,
  der rummer både før og efter" i CLAUDE.md, blot på strenglængde i stedet
  for et tal. Tjek næste gang en `{N}`-regex bruges som validering: findes
  der et REJECT-testtilfælde på begge sider af grænsen (for kort OG for
  langt), ikke kun den ene?
- **En redundant vagt, der er "dækket" af en senere falsy-check, kan fjernes
  ubemærket.** `livescoreKode`s guard `typeof kode !== 'string' || kode === ''`
  (linje 55) — fjern kun `|| kode === ''`, og funktionen returnerer `''`
  (fra `AFVIGER[''] || ''`) i stedet for `null` for tom streng. Alle 10 tests
  forbliver grønne, fordi INGEN test kalder `livescoreKode('')` direkte;
  den eneste vej er via `kampNoegle`, hvor `!h`/`!u` behandler `''` og `null`
  ens (begge falsy). Funktionens egen dokumenterede kontrakt
  (`@returns {string|null}`) er dermed ubevist for netop det tilfælde, JSDoc'en
  nævner. Tjek næste gang en hjælpefunktion har en direkte unit-kontrakt
  ("returnerer X for tomt/ugyldigt input"): er der en test, der kalder
  funktionen SELV med det input — ikke kun en wrapper, der tilfældigvis
  behandler resultatet ens uanset hvad?
- **"Denne test er den vigtigste, fordi den dækker fald-tilbagen" holdt IKKE
  ved mutation — tjek altid selv, hvilken test der rent faktisk dør.**
  Påstanden var, at "de hold, tabellen IKKE nævner, har SAMME kode begge
  steder" (test 2) er vigtigst, fordi test 1 "bruger netop fald-tilbagen til
  sit opslag" og derfor ikke kan afsløre en fejl i den. Mutationsbevist er
  det MODSATTE: test 2 kalder ALDRIG `livescoreKode()` — den genberegner
  fald-tilbagen manuelt (`kode in AFVIGER` / rå `deres.has(kode)`). Muterede
  jeg selve funktionen (`return AFVIGER[kode] || (kode + 'X')` — en reel
  fald-tilbage-fejl), fejlede test 1 for fire hold (AGF, FCN, OB, ACH), mens
  test 2 forblev 100 % GRØN, fordi den aldrig ser funktionens output. Test 1
  er altså den, der reelt beviser fald-tilbagen i PRODUKTIONSKODEN; test 2
  beviser kun en DATA-invariant (at livescores egne koder for de 24 hold
  matcher vores rå tabel), uafhængig af om `livescoreKode` selv er korrekt
  implementeret — og er for den invariant redundant med test 1 ved ægte
  drift (livescore omdøber et hold rammes lige hårdt af begge). Test 3
  ("stadig en afvigelse") har sin egen unikke fangst: en fejlagtig
  AFVIGER-post, der peger et allerede-matchende hold over på et ANDET gyldigt
  livescore-hold (fx `OB: 'AGF'`), slipper forbi BÅDE test 1 og test 2, men
  fanges af test 3's `deres.has(vor)`-check. Konklusion: ranger aldrig
  tests efter et ræsonnement om hvad de "burde" dække — kør mutationen og
  se hvilken der rent faktisk bliver rød.
- **`ctx.skip()` er en bekræftet bedre mekanisme end `console.warn` + tidligt
  `return` for en netværksafhængig test.** Testet direkte i vitest 1.6.1:
  kalder man `ctx.skip()` i test-body'en (test skal modtage `ctx` som
  parameter), viser reporteren "N skipped" adskilt fra "passed" i selve
  sammendraget (`Tests  1 skipped (1)`) — synligt i selv den korte
  CI-hale, uden at nogen behøver læse hele loggen. `console.warn` + `return`
  giver derimod stadig "passed", og beskeden drukner (og forsvinder helt med
  `--silent`, som er husets DOKUMENTEREDE kommando for netop denne mappe).
  Bemærk dog: CI's `ci.yml`-job (`functions`) kører `npm test` UDEN
  `--silent` for `functions-platform` — så selve advarslen ER synlig i rå
  CI-logs. Problemet er ikke `--silent` i CI, men husets egen regel om
  ALDRIG at læse et grønt testoutput: en grøn CI-tjekmærke skjuler et skip
  lige så effektivt som `--silent` ville, fordi ingen åbner loggen når den
  er grøn. `ctx.skip()` retter det ved at gøre skippet synligt i selve
  PASS/FAIL-optællingen, ikke kun i logteksten.

## Live-målscorere på kampkortet (opgave #78, delopgave 5–7, commit f607272, sept. 2026)

- **En duplikeret hjælpefunktion, der genberegner den SAMME hjemme/ude-
  selvmåls-logik som en allerede mutationstestet komponent, kan selv være
  100 % udækket for netop den gren.** `FootballTip.jsx`s `MaalPost` (kortets
  synlige tekst) og `liveMaalOplaesning` (dens `aria-label`) har HVER SIN
  kopi af `g.hold === 'home' ? (g.selvmaal ? a.navn : h.navn) : (g.selvmaal ?
  h.navn : a.navn)`. `MaalPost`s udgave er solidt dækket — de GAMLE
  selvmåls-tests fra før udtrækningen ("viser SCORERENS EGET hold ved et
  selvmål", "vender også den anden vej") binder stadig den udtrukne
  komponent (mutationsbevist: fjernes selvmåls-grenen i `MaalPost`, fejler
  2 tests præcist). Men INGEN fixture i hele live-mål-testblokken
  (`FootballTip.test.jsx` linje ~713+) sætter `selvmaal: true` på et
  `LIVE_MAAL.maal`-element — mutationsbevist: at fjerne selvmåls-grenen i
  `liveMaalOplaesning` ALENE (`g.hold === 'home' ? h.navn : a.navn`, ingen
  selvmåls-check) lader ALLE 138 tests i filen forblive grønne. Mønster at
  huske: når en visning UDTRÆKKES og en NY, parallel sti (her: oplæsningen)
  genimplementerer samme forgrening i stedet for at kalde den fælles logik,
  arver den nye sti IKKE den gamle dækning — den skal bevises for sig selv.
  Mangler: en test i "kampen er i gang"-blokken med
  `liveMaal: { maal: [{ hold:'home', selvmaal:true, ... }], ... }`, der
  asserterer at aria-label nævner det MODSATTE holds navn (spejler den
  eksisterende `MaalPost`-test), og gerne også `', selvmål'`-mærket i samme
  streng.
- **En test, der importerer den ægte `pendingMatches` (ikke en stub) via en
  generisk fake-Firestore `where`-kæde, ER et reelt bevis for tidsvinduet —
  bekræftet ved mutation, ikke antaget.** `liveMaal.test.js`s
  `syncLiveMaalForSpil`-test bruger `fakeDb()`s `collection().doc().collection()`
  med en ægte `.where(felt,op,v)`-kæde (`medFiltre`), og kalder den RIGTIGE
  `pendingMatches` fra `superligaSync.js` — ikke en hånd-rullet stub, der
  omgår filtreringen (modsat det tidligere fundne pulselive-kickoff-mønster).
  Mutationsbevist: at fjerne den øvre kickoff-grænse i `pendingMatches`
  (`superligaSync.js:65`, `<=` mod `nowMs`) gør testen rød (den "fremtidige"
  kamp bliver forkert talt med). God præcedens at genkende: en fake, der
  implementerer den generiske Firestore-forespørgselssemantik i stedet for
  at stubbe SVARET, beviser rent faktisk kalderens brug af den.
- **`ud.forsoegt`-tællingen og batch-commit-vagten (`if (iBatch > 0)`) i
  `syncLiveMaalCore` er begge mutationsbeviste isoleret** (flyt
  `forsoegt += 1` til FØR `ukendte`-tjekket → rød; fjern `iBatch > 0`-vagten
  → rød på "skriver IKKE, når listen er uændret"-testen, som forventer
  `db.commits === 0`). Samme for stage-listens `if (valgte.some(...))`-vagt
  (gjort ubetinget → 3 tests røde, inkl. "intet stage-kald"-påstanden) og
  `liveMaalNiveau`s `d.forsoegt > 0 &&`-klausul (fjernet → testen for
  "intet forsøgt, kun ukendte, stadig ok" bliver rød).
- **`LIVE_BUDGET_MS`s selvtest ligner en tautologi, men er det kun delvist.**
  `expect(LIVE_BUDGET_MS).toBe(Math.floor(((LIVE_TIMEOUT_S*1000)*2)/3/SYNCED_GAMES.length))`
  genskriver KILDENS formel med hardkodet `2` og `3` direkte i testen (ikke
  udledt af en importeret konstant), så en ændring af selve brøken i kilden
  (`liveMaal.js:254`, fx til `1/2`) FANGES (mutationsbevist: testen bliver
  rød). Det, testen IKKE binder, er om `2/3` selv er den rigtige brøk — den
  tredje assertion (`LIVE_BUDGET_MS * SYNCED_GAMES.length <
  LIVE_TIMEOUT_S*1000`) er sand for enhver brøk under 1, så den
  forretningsmæssige begrundelse ("to tredjedele") er en påstand i
  kommentaren, ikke i testen. Lavere risiko end en ægte tautologi (en
  glemt/forkert opdatering af brøken FANGES stadig), men værd at kende
  mønsteret: en formel duplikeret ordret ind i testen beviser kun "kilden og
  testen er enige", ikke "værdien er den rigtige".
- **Racen mellem minut-synken (skriver `live`) og live-mål-jobbet (læser
  `live` via `pendingMatches`, skriver `liveMaal`) er sporet og er
  BEVIDST tolereret, ikke en fejl.** To sekvenser afprøvet i koden (ikke i
  testsuiten — dette er en analyse, ikke en kørt mutation): (1) hvis
  minut-synken ruller `live` videre til et nyt mål EFTER live-mål-jobbets
  `pendingMatches`-læsning, men FØR dets `batch.commit()`, skrives en
  `liveMaal`-liste, der er ét mål "bagud" ift. den friskeste `live` —
  præcis den tilstand, `liveMaalTilstand`s `bagud`-felt er bygget til at
  detektere og dæmpe (`FootballTip.jsx`: `--doed`-klassen), og ER
  mutationsbevist (`stillingAfListe`/`liveMaalTilstand`-testene). (2) Værre
  race: facit-skrivningen (`syncResultsCore`) SLETTER `liveMaal` samtidig
  med at den sætter `result` — lander live-mål-jobbets batch, der blev
  forberedt FØR facit landede, EFTER facit-commit'et, kan `liveMaal`
  genopstå på en allerede afgjort kamp. Dette er eksplicit forudset og
  dækket: testen "viser PRÆCIS én liste på en afgjort kamp med et efterladt
  liveMaal" (`FootballTip.test.jsx`) beviser, at klienten aldrig viser
  live-listen, når `result` er sat, uanset hvad der ligger i `liveMaal`
  (gaten er `liveScore()`, som returnerer `null` på facit — ikke fraværet af
  feltet). Konklusion: racen kan skrive et "forkert" (forældet) `liveMaal`-
  felt, men aldrig et forkert SKÆRMBILLEDE — begge sider af racen er
  dækket af eksisterende, mutationsbeviste tests. Ingen ny test krævet, men
  værd at vide, hvis feltet nogensinde læses et andet sted end
  `liveMaalTilstand`+`liveScore`-parret.
- **`DriftTab.jsx`s `TYPE_NAVN`-opslag har en fallback (`|| forventet.type`),
  så en ny, utestet nøgle (`livemaal`) højst viser den rå type-streng i
  stedet for det pæne navn — aldrig en fejl eller et skjult kort.** Ingen
  test i `DriftTab.test.jsx` dækker `TYPE_NAVN` for NOGEN nøgle (heller ikke
  de eksisterende `sweep`/`minut`/`kickoff`), så hullet er systemisk og ikke
  nyt for denne PR. Vurderet IKKE-blokerende. Bekræftet også: `livemaal`
  optræder bevidst IKKE i `forventede`-listen (samme udeladelse som `minut`,
  med samme begrundelse i kommentaren — "et fraværende minut-dokument er
  normalt", og live-mål er kun forventet på kampdage).

## Pulje-overskrift + låst pokal (commit 2046eb6, PR #201, sept. 2026)

- **Ni "røde" mutationer i commit-beskeden var alle reelt røde — men OR'et
  imellem dem havde en tiende, udokumenteret gren, der IKKE var det.**
  `PuljeTip.jsx:176`: `const laast = ikkeAabnet || locked;`. Suiten har to
  fixtures for `--laast`-klassen ("låst gitter" og "ÅBENT gitter"), men BEGGE
  bruger kun `puljeLockAt` sat (fortid hhv. fremtid) — ingen bruger
  `puljeLockAt: undefined` (den tredje, reelle tilstand: `ikkeAabnet`).
  Mutationsbevist: `const laast = locked;` (dropper `ikkeAabnet ||` helt)
  lader alle 18 tests forblive grønne. Den omvendte mutation
  (`const laast = ikkeAabnet;`, dropper `locked`) DØR på "låst gitter
  mærkes"-testen — så kun den ene gren af OR'et er dækket, præcis
  CLAUDE.md's "to grene skal dræbes hver for sig"-fælde, denne gang på et
  boolesk OR i stedet for en tekst-ternary. Reelt lavrisiko (et spil uden
  deadline sat viser næppe pokaler at dæmpe), men suiten beviser det ikke.
- **En CSS-"kontrakt-test", der kun regex-matcher SELEKTOR-TEKSTEN, beviser
  ikke at reglen VINDER i cascaden.** `PuljeTip.test.jsx`s sidste describe
  ("et LÅST felt dæmpes slet ikke") tjekker kun at strengen
  `.pulje-team--laast:disabled > * { opacity: 1; }` findes i `theme.css` —
  ikke at den rent faktisk overskriver `.pulje-team:disabled > *:not(.pulje-team__actual) { opacity: 0.55; }`.
  Verificeret empirisk med en ægte Chromium-instans (Playwright,
  `getComputedStyle`): specificiteten for `.pulje-team:disabled > *:not(...)`
  er (0,3,0) — tre klasse-niveau-selektorer (`.pulje-team`, `:disabled`,
  `:not(.pulje-team__actual)` tæller som sit arguments klasse) — mod
  `.pulje-team--laast:disabled > *`s (0,2,0). Den MERE specifikke 0.55-regel
  VINDER over 1.0-reglen for alt andet end pokalen (som allerede er undtaget
  af `:not()` i den første regel, uanset låst-tilstand). Reelt resultat:
  holdnavn og ✓-mærke forbliver dæmpet til 0.55 på et låst felt, selvom
  commit-teksten eksplicit hævder "ER TIPPET LÅST, DÆMPES INTET" — kun
  pokalen (som allerede var reddet af den FØRSTE regel) er upåvirket af
  hele `--laast`-tilføjelsen. `--laast`-klassen er dermed reelt en no-op i
  browseren for alt undtagen det, der allerede var løst. Ikke fundet af
  suiten, fordi jsdom-baserede tekst-match-tests strukturelt IKKE kan se
  cascade-specificitet — kommentaren i testfilen advarer endda selv om
  præcis dette ("Jsdom anvender ingen CSS"), men løsningen (regex på
  selektor-tekst) løser ikke det problem, den selv navngiver. Tjek næste
  gang en CSS-"kontrakt-test" hævder at én regel overskriver en anden:
  regn specificiteten af begge selektorer i hånden (klasser/pseudoklasser/
  attributter vs. id vs. elementer), eller verificér med en ægte browser
  (Playwright `getComputedStyle`) — en regex-match på selektor-TEKSTEN
  beviser kun at reglen EKSISTERER, aldrig at den VINDER.

## Eftergennemgang af #192/#193/0cf45e6 (livescore-nøgle, efterslæbere, mållinjer — sept. 2026)

Landet uden rollegennemgang efter ejerens beslutning. Fem NYE huller fundet ved
egen mutationstest, oven i ejerens egne (som alle var døde og forblev det):

- **`isChance` skiftede fra runde-scopet til tip-scopet UDEN at nogen test
  binder forskellen.** `FootballTip.jsx:637` gik fra
  `m.id === chanceMatchId` til `Number(bet?.chanceStake) > 0` netop for at en
  ⚡ på en efterslæber (kamp fra en anden runde, vist på denne) ikke skulle
  forsvinde fra kortet — kommentaren siger det eksplicit. Mutationsbevist: at
  sætte den TILBAGE til `m.id === chanceMatchId` lader alle 122 tests i
  `FootballTip.test.jsx` forblive grønne, fordi INGEN test sætter
  `chanceStake > 0` på en efterslæber-kamp og tjekker `match-card--chance`.
  Dette er den samme klasse fejl som ejerens egen produktionsfund ("point
  flytter sig ikke") — bare på Chance-badget i stedet for pointudregningen.
- **`activeRound`s fallback-loop (footballRounds.js, "faldt ALT ud som
  efterslæb") er UDEN DÆKNING, fordi dens eget testnavn lyver om fixturet.**
  Testen "falder tilbage til den rå regel, hvis ALT er efterslæb" bruger to
  runder, hvor INGEN kampe rent faktisk er efterslæbere (`efterslaebere()`
  returnerer `[]` for begge — bekræftet ved direkte kald). Første loop finder
  derfor en `naeste` uden filtrering, og fallback-loopet nås aldrig.
  Mutationsbevist: sletter man HELE fallback-blokken (10 linjer), forbliver
  alle 52 tests i `footballRounds.test.js` grønne. Samme mønster som CLAUDE.md's
  "en test uden data beviser ingenting" — bare med et testnavn, der aktivt
  påstår det modsatte af, hvad fixturet gør.
- **Ental/flertal i `combi-efterslaeb`-teksten har kun sin ENTAL-gren
  dækket.** `FootballTip.jsx:614-618` har tre ternary-grene
  (`efterslaeb.length === 1 ? … : …`), men ALLE tests bruger et fixture med
  netop ÉN efterslæber (`UGE`-fixturet har kun `'udsat'`). Mutationsbevist:
  hardkoder man alle tre ternaries til deres ental-gren (fjerner flertals-
  grenen helt), forbliver alle 122 tests grønne. Præcis den faldgrube CLAUDE.md
  nævner eksplicit ("to grene skal dræbes hver for sig").
- **Badge-farven (`kind: 'err'`/`'ok'`) på "Synk kampdetaljer nu"-beskeden er
  UDEN DÆKKELSE — for HELE feltet, ikke kun den ændrede del.**
  `GameScheduleTab.jsx` linje ~400: `kind: (d.uparsede || d.ukendte) ? 'err' :
  'ok'`. Denne ændrede sig i #192 (`uenige` blev fjernet fra betingelsen — en
  ukoblet kamp skal stadig give rødt, en uenig ikke). INGEN test i
  `GameScheduleTab.test.jsx` læser `badge--red`/`badge--green` for
  kampdetalje-synken overhovedet. Mutationsbevist to gange: at fjerne
  `d.ukendte` fra betingelsen OG at hardkode `kind: 'ok'` uanset input
  overlever BEGGE alle 70 tests.
- **Mållistens DOM-STRUKTUR (0cf45e6) er delvist bundet — label-til-liste-
  forældreskabet er det ikke.** Commit-beskeden begrunder linjeskiftet med, at
  "Mål"-labelen skal stå INDE i samme `.match-card__maal-liste`-blok som
  posterne (ellers bliver den ikke venstrestillet på linje med dem — CSS,
  ikke testbart direkte). Men DOM-*strukturen* (er label et BARN af
  `.match-card__maal-liste`, eller en SØSKENDE uden for den?) ER testbar i
  jsdom og er det ikke: at flytte labelen til at være søskende af
  `.match-card__maal-liste` i stedet for dens første barn lader testen
  "viser stillingen EFTER hvert mål" (og alle andre) forblive grøn — kun
  antal `.match-card__maal-post` og fravær af "·" er bundet, ikke selve
  parent/child-forholdet, som er halvdelen af den visuelle påstand.

Alle fem blev rapporteret som ikke-blokerende observationer, IKKE fjernet
eller rettet af Test Manager selv (rollen retter ikke kode). Genkendelses-
mønster for #2: et testnavn, der beskriver et scenarie ("ALT er efterslæb"),
skal efterprøves ved at KALDE funktionen, funktionen selv afhænger af
(`efterslaebere()` her), ikke antages ud fra navnet.

## `kortlaegEids`/`liveMaalAf` — Eid på kampdokumentet + regnedelen til live-mål (delopgave 2-4, opgave #78, commit f398627, sept. 2026)

- **En guard, der har en NAVNESØSTER i naboFUNKTIONEN med sin egen test, er
  ikke selv testet, bare fordi navnet/formen går igen.** `kortlaegEids`s
  `if (noegler.size === 0) return ud;` (`kampDetaljer.js:542`) er en direkte
  kopi af samme linje i `syncKampDetaljerCore` (linje 677, DÉR dækket af
  "kilden svarede, men uden kampe"-testen). Ingen af `kortlaegEids`s syv egne
  tests lader `fetchFn`/stage-svaret give et TOMT `Events`-array — alle bruger
  enten `fakeFetch()` (ét event) eller en medgivet `noegler`-Map. Mutationsbevist:
  fjern linjen ALENE fra `kortlaegEids` → 950/950 stadig grønne. Tjek næste
  gang to funktioner deler en linje/vagt ved copy-paste: har BEGGE deres eget
  fixture, der rammer den — eller "arver" den ene bare naboens grønne test?
- **Et `.sort()` efter en løkke, der SAMLER hændelser i naturlig gennemløbs-
  rækkefølge, kan være udækket, selv når fixturet har flere elementer.**
  `liveMaal.js:74`, `annullerede.sort((a,b) => a.minut - b.minut)`. Den eneste
  test med TO annullerede mål ("en giftig post kaster ikke ud af regnedelen")
  bygger den anden ved `gift.Incs['1'].push(...)` — dvs. TILFØJER den efter
  den eksisterende i samme array, så `fladeHaendelser`s gennemløb (som
  bevarer indsætningsrækkefølgen) allerede leverer dem i stigende minuttal
  UDEN sortering. Mutationsbevist: fjern `.sort()`-linjen helt → 950/950
  grønne. Hullet er reelt (en kilde, der leverer et sent VAR-opslag FØR et
  tidligere i samme array, ville vise dem i forkert rækkefølge), men ingen
  test tvinger `unshift`/omvendt indsættelsesrækkefølge. Tjek næste gang en
  `.sort()` står efter en `push`-løkke: er der et fixture, hvor kilde-
  rækkefølgen allerede er "forkert" (sidste kommer først), ikke kun hvor der
  er flere end ét element?
- **En NY testfil, der genbruger et gammelt, committet fixture, lukker ikke
  automatisk gamle huller i den funktion, den kalder igennem.** `liveMaal.js`
  kalder `maalAf` (fra `kampDetaljer.js`, urørt af denne PR), og
  `liveMaal.test.js` bruger PRÆCIS samme `livescore-kampe.json`-fixture som
  `kampDetaljer.test.js` allerede gjorde. `maalAf`s dedup-linje
  (`kampDetaljer.js:315`: `if (!gl || (gl.scorer == null && kand.scorer !=
  null)) set.set(...)`) har en "erstat, hvis den gamle mangler scorer, men den
  nye har en"-gren, som INGEN test i nogen af filerne rammer — hverken den nye
  eller den gamle. Mutationsbevist: forenkl linjen til kun `if (!gl)
  set.set(...)` (dropper erstatnings-grenen helt) → 950/950 grønne,
  liveMaal.test.js's egne "container"/"annulleret"-tests inklusive. Ikke
  introduceret af denne PR (funktionen er urørt), men værd at kende: et nyt
  testfil, der arver et gammelt fixture, arver IKKE automatisk det gamle
  fixtures teoretiske dækning af en funktion længere nede i kaldekæden — kun
  det, testens EGNE assertions rent faktisk låser fast.
- **En "én vagt pr. skrivesti"-test på to literal-arrays kan være en ren
  tautologi, hvis den ene liste endnu ikke har en forbruger.**
  `liveMaal.test.js`s sidste describe ("LIVE_SKRIVBARE — én vagt pr.
  skrivesti") asserterer kun at to hardkodede arrays (`LIVE_SKRIVBARE` i
  `liveMaal.js` og `SKRIVBARE_FELTER` i `kampDetaljer.js`) ikke overlapper.
  Bekræftet ved grep: `LIVE_SKRIVBARE` bruges INGEN steder i ikke-test-kode —
  ingen funktion plukker felter af den til en `batch.update`, som
  `kampDetaljer.js`s egen "rører ALDRIG et forbudt felt"-test gør for
  `SKRIVBARE_FELTER` (den ægte vagt: læser `db.skrevet[].felter`-NØGLERNE og
  slår dem op i listen). Testen beviser derfor kun, at to strengarrays som
  skrevet i dag ikke deler et element — intet om at en fremtidig skriver
  rent faktisk vil overholde grænsen. Når skriveren (delopgaven, der bruger
  `LIVE_SKRIVBARE`) lander, skal den have SIN EGEN indholds-test, parallel til
  `kampDetaljer.test.js`s "rører ALDRIG et forbudt felt i en skrivning" — ikke
  antage at nærværende test allerede dækker den. Tjek næste gang en "frossen
  liste, der endnu ikke har en skriver" får sin egen indholds-test: grep om
  listen konsumeres af noget, der rent faktisk skriver til en `batch`/`set` —
  ellers er testen kun en fastfrysning af to litteraler, ikke et bevis om
  adfærd.
- **`eidForKamp`s `noegler.get(n) || null` overlever en `?? null`-mutation —
  men det er en ÆKVIVALENT mutation, ikke et hul.** `noegler` bygges udelukkende
  af `hentNoegler`, som kun gemmer id'er der bestod `/^\d{1,12}$/` (mindst ét
  ciffer) — en tom streng kan derfor aldrig ligge som værdi i Map'en, og
  `undefined` (manglende nøgle) opfører sig ens under begge operatorer. Modsat
  de øvrige fund her: ingen ny test bør kræves, fordi der ikke findes noget
  input i produktionens datavej, der kan skelne dem. Nævnt for kontrast til de
  andre fund i dette afsnit — ikke alle overlevende mutationer er huller.
- **Et cachet id, der er GYLDIGT FORMET men ikke længere findes hos KILDEN, har
  hverken test eller fallback — vurderet reelt, ikke blokerende.**
  `eidForKamp` (`kampDetaljer.js:498`) returnerer `data.livescoreEid`, så snart
  `gyldigEid()` er sand, uanset om id'et stadig er gyldigt hos livescore. Sker
  det (kilden reindekserer/fjerner en kamp), vil `hentJson('incidents/soccer/
  {gammelt-eid}')` få et ikke-ok svar, og koden tæller det som `utilgaengelige`
  — samme kategori som "kilden var nede" — der if. `detaljeNiveau`s kommentar
  "retter sig selv". Det gør den IKKE her: uden en fallback til nøgle-opslag
  ville kampen stå i den advarsels-kategori for evigt. Intet fixture i
  `kortlaegEids`- eller `syncKampDetaljerCore`-testene sætter et gyldigt-formet
  men opdigtet `livescoreEid` og lader `incidents`-kaldet fejle. Minimumstest,
  hvis det skal lukkes: `data:{livescoreEid:'999999999999'}` (12 ciffer,
  aldrig i fixturet) + `fetchFn`, der svarer `ok:false` KUN på det Eid → forvent
  enten `utilgaengelige` (dokumentér som bevidst) eller en ny fallback-gren.

## Flade-dækning: knapper/felter i tre tilstande — rørt/vist-men-ikke-rørt/aldrig vist (PR #222, branch `claude/multi-game-player-collection-21mc1w`)

10 mutationer kørt, 9 røde: flet-render-gren fjernet → rød (`fladeDaekning.test.mjs`,
4 tests); render kun nærmeste nøgle → rød; `renderBrud` uden `!renderMaalt`-vagt →
rød; `antalInteraktioner` tæller alt → rød (4); `statusAf` giver `'aldrig'` uden
`renderMaalt` → rød (2, `FladeDaekning.test.jsx`); aldrig-badge rød i stedet for
gul → rød (2); sortering uden RANG → rød; `tilPost` afviser `'render'` → rød
(`evneKaede.test.mjs`); FILTRE omdøbt → rød (labeltekst-assertionen fangede det
FØR paritetsvagten nåede at slå til).

- **CLI-entrypoint-blokke er usynlige for tests, der kun importerer modulet.**
  `scripts/flade-vagt.mjs`s `if (process.argv[1] && import.meta.url ===
  pathToFileURL(process.argv[1]).href)`-blok kaldte `antalInteraktioner(poster)`;
  muteret til `poster.length` overlevede HELE suiten, fordi ingen test
  nogensinde kører selve scriptet som proces — kun de eksporterede funktioner
  testes direkte. Samme blinde vinkel gælder `scripts/build-test-report.mjs`,
  som kun er dækket af CI's fail-loud kørsel. Lukket i en opfølgende commit på
  branchen: `scripts/flade-vagt.test.mjs` spawner scriptet (`spawnSync`) med et
  fixture-log af KUN render-poster og kræver præcis fejlteksten «Tappen loggede
  ingen interaktioner» + exit 1 + INGEN «Nyt urørt element» i output. Genkørt:
  mutationen ((`poster.length`) bliver rød under denne nye test (1 af 11
  assertions fanger den). Tjek næste gang et script har en CLI-entrypoint-blok:
  findes der en test, der `spawnSync`'er scriptet selv (ikke kun importerer dets
  eksporterede funktioner) — ellers er alt, hvad der ligger UNDER entrypoint-
  guarden, udækket uanset hvor grøn resten af suiten er.
- Ingen fastfrosne fraværs-assertions fundet i denne PR; de gamle to-tilstands-
  assertions (rørt/ikke-rørt) blev udvidet til tre og vendt bevidst med
  kommentar, ikke efterladt som en overset `not.toBeInTheDocument`.

## Mønster at genkende

Alle tre fund ovenfor deler samme form: en test, der ser ud til at dække en
invariant ("aldrig set", "andet gennemløb", "zone-vagt"), dækker i
virkeligheden kun DEN VEJ, testens fixtures rent faktisk rammer — ikke
invarianten selv. Spørg altid: hvilket konkret input ville denne kode-gren
faktisk blive nået af, og findes det input i noget fixture?

## `rundePile` (src/features/games/rundePoint.js) — pilen af samme vektor som rundetallet (aug. 2026)

- **En fjernet navne-tiebreak i sorteringen OVERLEVER.** `rundePile` sorterer
  `foer.sort((a, b) => (b.point - a.point) || a.navn.localeCompare(b.navn, 'da'))`.
  Fjernes `|| a.navn.localeCompare(...)` helt, forbliver ALLE 44 tests i
  `rundePoint.test.js` + `rundePointFlade.test.jsx` grønne — inkl. testen
  "uafgjort før runden giver SAMME previousRank til begge", som eksplicit
  handler om uafgjorte point. Årsagen: V8's `Array.prototype.sort` er stabil,
  og ingen fixture har to spillere med ens `point`, hvor INSERTIONS-
  rækkefølgen (som den stabile sort så falder tilbage på) afviger fra den
  alfabetiske. Testen beviser derfor kun, at ens point giver samme RANG-TAL
  (næste springer over) — ikke at rækkefølgen inden for et sådant tal er
  alfabetisk og ikke bare "den rækkefølge, arrayet kom ind i". De øvrige
  mutationer (fjern `udenRunde`, byt sorteringsretning, returnér `raekker`
  uændret, `previousRank: rank`, drop `startRunde`, `visRunde` hårdkodet
  false) blev alle dræbt af den samme suite. Tjek næste gang en
  rangerings-funktion har en eksplicit tiebreak "for stabil orden": byg et
  fixture med ens point OG insertions-rækkefølge, der er omvendt af
  tiebreak-feltets orden (fx sidste spiller i arrayet har det alfabetisk
  FØRSTE navn) — ellers er stabil sort en gratis (og usynlig) stand-in for
  tiebreaken.
- **Delta-vs-forfra-mutationen kræver et fixture, hvor de to metoder giver
  FORSKELLIG rangorden — og branchens eget fixture gør netop det korrekt.**
  `regn(perRound) − perRound[runde]` (den forbudte "delta"-genvej,
  kommenteret eksplicit i filen som forkert pga. 0-gulvet) blev testet med
  Anne `{5: -10, 6: 12}` / Bo `{5: -1, 6: 0.5}`: forfra giver begge 0 (delt
  1.-plads), delta giver Bo enegang på 1. pladsen. Mutationen dræbes
  præcis af denne test ("regner FORFRA af vektoren, ikke som total minus
  rundens point"), ikke ved en tilfældighed — bekræftet ved at genindføre
  delta-koden og se netop DENNE test fejle (og ellers ingen).
- **Pilens fravær (`toBeNull()`) i `rundePointFlade.test.jsx` er ikke
  vakuøs.** Alle `pil(navn)`-assertions med `toBeNull()` (Bibamus, Team
  Sharkey, Erik, Dorte) peger på spillere i LISTEN (rang 4+), aldrig på
  podiet (top 3, som aldrig viser pile) — efterprøvet ved at regne
  podiepladserne ud fra fixturets `totalPoints`/ligapoint. En fraværs-
  assertion på en podie-spiller ville have bestået uanset om `rundePile`
  virkede.

## `selvmaal` — IT=39 mærkes rødt på kampkortet (commit 218373b, sept. 2026)

- **En committet fixture kan allerede dække en NY gren, uden at nogen
  assertion bruger det.** `functions-platform/fixtures/livescore-kampe.json`
  (valgt på "kode-dækning", ifølge filens egen docstring) indeholder allerede
  et ægte IT=39-selvmål (Eid 1793566, CRY–MCI, minut 56, `Nm:1`, scorer
  Donnarumma) — det blev IKKE hentet til denne ændring, det lå der i forvejen
  (brugt af en helt anden test, om manglende tilskuertal). Kørt manuelt
  gennem `detaljerAf` giver det `selvmaal: true` korrekt, men INGEN testfil
  asserterer på det — hele selvmåls-dækningen i `kampDetaljer.test.js` bruger
  håndbyggede events. Når en fixture-fil hævder at være valgt på
  kode-dækning, så tjek ved hver ny gren om fixturen allerede INDEHOLDER et
  eksempel (grep/parse den rå JSON for hændelseskoden), før du konkluderer at
  den mangler — og læg en assertion på det ægte tilfælde, ikke kun det
  håndbyggede.
- **Mutationer, der DØDE (egen kørsel, bekræftet):** `selvmaal: h.IT === X`
  vendt til `!==`; `SELVMAAL_IT` ændret fra 39 til 36 (et almindeligt måls
  kode); skrivningen i `detaljerAf` ændret fra "altid sæt feltet" til "kun
  sæt ved true" (fanget af `Object.hasOwn`-testen); `{g.selvmaal && …}` i
  `FootballTip.jsx` vendt om til `{!g.selvmaal && …}`; ordet flyttet til FØR
  holdnavnet i DOM'en (fanget af `post.indexOf('selvmål') >
  post.indexOf(holdnavn)`); `detaljeNiveau`'s `ukendte`-led fjernet fra
  OR-kæden. Ingen mutation overlevede.
- **Farven (`var(--c-err)` vs. en ikke-eksisterende `--c-danger`) er reelt
  ubundet af nogen test.** `theme.test.js` binder kun accent-temaets EGNE
  variable (`TEMA_VARIABLE`), ikke en generel "findes hver `var(--c-x)` brugt
  i src/ i theme.css"-kontrol — den findes slet ikke i repoet. Lavrisiko (ville
  fejle synligt i browseren, ikke i testen), men værd at bygge en gang som en
  udvidelse af `theme.test.js`, der scanner alle `.jsx`-filer for
  `var(--c-[a-z-]+)` og krydstjekker navnet mod `:root`-blokken.

## Pulje-reglen: `puljeLockAt: null` + deltager-gate (commit 5c4b9e0, PR #202, sept. 2026)

- **`RULES_FILE` findes allerede i `functions/rules.test.js:39` — brug den.**
  Testen læser reglerne fra `process.env.RULES_FILE || <repo>/firestore.rules`,
  netop for at mutationstest kan køre mod en KOPI. Mutér ALDRIG `firestore.rules`
  selv: emulatorens fil-vagt genindlæser midt i kørslen, og en anden rolle kan
  have din fil under sig. Opskrift, der virkede:
  `cp firestore.rules /tmp/m.rules; sed -i … /tmp/m.rules;
   RULES_FILE=/tmp/m.rules firebase emulators:exec --only firestore "RULES_FILE=… npm run test:rules"`.
- **To Firestore-emulatorer i samme container destabiliserer suiten.** Security
  Reviewer kørte på 8080 mod hovedarbejdstræet, mens jeg kørte i egen worktree.
  Første kørsel døde med `Firestore Emulator has exited with code: 143`, den
  næste gav FIRE urelaterede røde ("KAN gemme sit hold (kontrol)", "en global
  admin KAN stadig godkende en bruger (kontrol)") — ren flake. Flyt egne porte i
  worktree'ens `firebase.json` (firestore/hub/logging/ui), og KØR ALTID EN REN
  BASELINE IGEN, før du melder en mutation for "overlevet"/"dræbt".
- **`request.time >= X` mod `>` kan ikke mutationstestes.** Grænsen "præcis PÅ
  deadline" kræver, at emulatorens serverur rammer millisekundet — der findes
  ingen vej til det fra en regel-test. Ækvivalent i praksis; skriv det som
  utestbart, ikke som et hul.
- **Tre vagter på samme regel gør to af dem u-mutérbare.** Pulje-reglen har nu
  (1) direkte opslag `…data.puljeLockAt` (evalueringsfejl ved manglende felt),
  (2) `gameLock() != null &&` i `beforeDeadline()` og (3) samme i
  `afterDeadline()`. Både at fjerne (3) og at bytte (1) til
  `.get('puljeLockAt', null)` OVERLEVER hele suiten (241 grønne), fordi
  `request.time >= null` selv er en evalueringsfejl → deny. Konsekvens: testen
  "MANGLENDE puljeLockAt afviser listen" kan ikke gøres rød af nogen
  ét-punkts-mutation — dens LÆSE-halvdel er overdetermineret. Kun dens
  SKRIVE-halvdel dør (og da sammen med naboen `:3013`). Husets regel "Én vagt
  pr. sikkerhedsregel" gælder også, når den redundante vagt er selve sprogets
  fejlsemantik.
- **En `isApproved()`-vagt ved siden af en `deltager()`-vagt er ubevist, indtil
  én test har en SUSPENDERET deltager.** `isApproved() && deltager() && …`:
  fjern `isApproved() &&`, og alle 241 tests bliver grønne — for i alle
  fixtures er "deltager" og "godkendt" samme personer. Hullet er reelt:
  en bruger, der har et `players`-dokument, men hvis `users/{uid}.status`
  senere sættes til `pending`/`rejected`, beholder dokumentet. Bevist med en
  fire-linjers probe (createUser(uid,'player','pending') + seedMembership +
  assertFails(liste)) — grøn på den rigtige regel, RØD på mutationen. Samme
  form som `puljeLockAt`-hullet selv: en gate, der i dag tilfældigvis følges
  ad med en anden. Tjek hver gang to gates står i AND: findes der ét fixture,
  hvor de er UENIGE?
- **En eksisterende assertFails kan blive overdetermineret af en ny gate.**
  `functions/rules.test.js:3013` ("uden deadline kan hverken skrives eller
  læses andres") lader pb2 læse pb1's tip UDEN at give pb2 et players-dokument.
  Efter `deltager()` er den assertion rød af to grunde, og deadline-grunden er
  ikke længere den, der bærer den. En ny gate svækker altså gamle
  fraværs-assertions tavst — søg efter dem, når en gate tilføjes, ikke kun
  efter fraværs-assertions der skal VENDES.
- **`expect(snap.size).toBe(2)` fortjener sin plads — men af en anden grund end
  kommentaren siger.** Kommentaren begrunder den med "en regel, der tavst
  filtrerede fremmede dokumenter væk". Det kan ikke ske i Firestore (regler er
  ikke filtre — en list fejler HELT). Beviste værdi: den er den ENESTE
  assertion, der fanger et TOMT/HALVT fixture. Mutation af selve fixturet
  (`for (const u of ['pb1','pb2'])` → `['pb2']`) gør præcis den ene test rød og
  ingen andre.
- **Mutationsmatrix (241 tests, én ad gangen, gendannet imellem):**
  DØDE — `deltager()` fjernet (1 rød), `afterDeadline()` → `!beforeDeadline()`
  (1 rød), hele læsegrenen → `false` (2 røde), tidssammenligningen ud af
  `afterDeadline` (2 røde), `gameLock() == null || …` i `beforeDeadline` (1 rød),
  samme spejlvending i `afterDeadline` (1 rød), egen-tip-grenen brudt (1 rød),
  gammel regel i sin helhed (præcis 2 røde — de to, commit-beskeden nævner).
  OVERLEVEDE — `>=` → `>`; `gameLock() != null &&` ud af `afterDeadline`;
  `.get('puljeLockAt', null)`; `isApproved() &&` ud af læsegrenen.

## `navnGyldigt()`/`ingenIdNoegle()` på top-niveau `leagues` + profilfelter (commit 6d14243, sept. 2026)

- **To vagter, der begge står i `hasOnly`-listen, er allerede "Én vagt pr.
  regel" — `ingenIdNoegle()` behøves IKKE tilføjes på en gren, hvis
  `affectedKeys().hasOnly([...])` allerede udelukker feltet.** Liga-admin-
  update-grenen (`firestore.rules` ~L402) har kun `navnGyldigt()`, ikke
  `ingenIdNoegle()`, fordi `hasOnly(['memberUids', 'name'])` allerede gør et
  `id`-felt umuligt at skrive dér. Mutationsbevist (egen kørsel): fjern
  `navnGyldigt()` ALENE fra netop DEN gren → "en liga-admin KAN omdøbe, men
  ikke til et ikke-streng navn" bliver rød, resten grøn (254/255) — dør
  korrekt, isoleret til sin egen gren. Samme mønster for ejer-update-grenen:
  fjern `ingenIdNoegle()` ALENE derfra (behold på create) → "ejeren KAN IKKE
  skrive et id-felt eller et ikke-streng navn" bliver rød, resten grøn
  (254/255) — også korrekt isoleret. Begge bekræfter: hver gren har sin egen,
  ikke-redundante vagt, og suiten fanger en gren-specifik regression uden at
  andre grene "låner" beskyttelse fra hinanden.
- **En regex, der blev udvidet efter et Test Manager-fund (bredere `[^}]*`
  mellem id-nøgle og spread), er selv mutationsbevist via sin egen
  selvtest.** `src/lib/dokumentId.test.js`s `GAMMEL`-konstant blev udvidet fra
  at kræve `...SAMME_VAR.data()` lige efter id-nøglen til `[^}]*\.\.\.` (vilkårligt
  indhold, vilkårlig spread-kilde). Indsnævres den tilbage til den gamle,
  snævre form (`,\s*\.\.\.` uden `[^}]*`), fejler selvtestens EGEN assertion
  (`'({ id: d.id, ref: d.ref, ...d.data() })'` skal matche `true`) — testen
  dør på sig selv, uden at røre nogen anden fil. Værd at bemærke: her ER
  selvtesten (assertions på literal-strenge) selve mutationsbeviset, fordi
  regexens "input" er hardkodet i testfilen, ikke i den skannede kildekode —
  en sjælden situation, hvor testens fixture OG det, den beviser, er samme
  linjer.
- **En `for (const hook of [...])`-løkke over to hooks med SAMME mockDocs
  dækker begge uafhængigt — bekræftet, ikke antaget.** `useLeagues.test.jsx`
  kører `useLeagues('me')` og `useAllLeagues(true)` i én `it`, samme fixture,
  med assertion INDE i løkken efter hver `renderHook`. Mutationsbevist to
  gange isoleret: (1) kun `useAllLeagues.js`s normalisering fjernet → testen
  fejler præcis på den forventede assertion (viser `TB`/rå objekt for det
  ikke-strengede navn i stedet for `TA`/`''`); (2) kun `useLeagues.js`s
  fjernet, `useAllLeagues.js` urørt → samme fejl, samme sted. Ingen af de to
  hooks "låner" den andens dækning — hver iterations assertion kører reelt.
  Generelt mønster værd at genkende: en løkke over flere implementeringer med
  fælles fixture er IKKE i sig selv mistænkelig, hvis assertionen ligger
  INDE i løkken (ikke akkumuleret og tjekket én gang efter) — men verificér
  det altid med en isoleret mutation af hver gren, for navnet "for-løkke med
  delt fixture" er præcis den form, CLAUDE.md advarer mod ved pulje-testen.
- **`league.name || 'Liga uden navn'`-fallback (4 nye steder: GameLeagues.jsx,
  LeaguesPage.jsx, LeaderboardPage.jsx, BroadcastTab.jsx) har INGEN
  render-test noget sted — heller ikke i de to eksisterende forekomster
  (PuljeAfsloering.jsx, GameStandings.jsx), som ikke blev rørt af denne
  ændring.** Vurderet IKKE-blokerende: det er en ren streng-fallback (ingen
  gren-logik ud over `||`), og de data, den beskytter mod, er allerede
  mutationsbevist ét lag nedenfor — `useLeagues.test.jsx`/`useAllLeagues`
  garanterer, at `name` er enten en ægte streng eller `''` (aldrig et objekt),
  så `||`-fallback'en har kun ÉT input, den reelt kan blive ramt af (tom
  streng), og det er den simpleste mulige gren. Konsistent med eksisterende
  konvention, ikke en ny, udækket risiko.

## `efterFacitDetaljer` — målscorere straks efter facit (commit 61a6e71, sept. 2026)

- **En påstået "ækvivalent mutation" kan efterprøves mod den ÆGTE SDK, ikke
  kun mod faken — og bør.** `kampDetaljer.js:715-725`s kommentar hævder
  eksplicit, at en `exists`-vagt på et Firestore-opslag er "en ækvivalent
  mutation væk" fra kernens `!d.result`-filter. Mutationsbevist i TO styrker:
  (1) kun `typeof snap?.data === 'function'`-tjekket fjernet — overlevede;
  (2) OGSÅ `|| {}`-fald-tilbagen fjernet (`data: snap.data()` råt) —
  overlevede OGSÅ, fordi `syncKampDetaljerCore`s egen `const d = m.data || {}`
  er et TREDJE, uafhængigt lag. Efterprøvede SELVE PÅSTANDEN (ikke kun
  fakeDb'en) ved at læse `node_modules/@google-cloud/firestore/types/firestore.d.ts`
  direkte: `data(): AppModelType | undefined` med kommentaren "Returns
  'undefined' if the document doesn't exist" — bekræfter, at fakeDb'ens
  `{exists:false, data: () => undefined}` er tro mod den ægte SDK (ikke en
  fake, der tilfældigvis er for venlig). Genkendelsesmønster: når en
  kode-kommentar hævder en SDK-kontrakt ("kaster aldrig", "returnerer X for
  manglende dokument"), så tjek typedefinitionen i node_modules i stedet for
  at stole på træningsviden ELLER på at faken "ser rigtig ud" — begge kan
  være forkerte på samme måde.
- **Et OR med to grene, der begge går gennem den SAMME nedstrøms
  dobbelt-vagt, kan stadig dø hver for sig — bekræft det, antag det ikke.**
  `if (!ids.length || !opts.livescore?.land) return null;`. Fjernes den ene
  klausul isoleret (behold den anden), dør BEGGE mutationer uafhængigt — men
  IKKE af den grund man ville tro: uden efterFacitDetaljers egen vagt falder
  kaldet igennem til `syncKampDetaljerCore`, som har SIN EGEN
  `!livescore?.land`-vagt og returnerer `tom`-objektet (ni felter, alle 0/false)
  i stedet for `null`. `expect(...).toBeNull()` fanger forskellen på
  objekt-identitet, ikke på at ydervagten faktisk forhindrede et kald. Værd at
  vide: en sådan test kan bestå "af den rigtige grund" (rigtig gren dræbt) men
  af en ANDEN mekanisme end kommentaren beskriver — kør mutationen, læs
  fejlbeskeden, tjek at forklaringen stemmer, konkludér ikke kun på grønt/rødt.
- **To input-valideringer uden egen test (`Array.isArray`-tjek og
  `.filter(Boolean)` på `opts.rettede`) overlevede begge — vurderet lavrisiko,
  IKKE rapporteret som blokerende.** Sporet til kilden: `rettede` bygges
  udelukkende af `syncResultsCore` (`superligaSync.js:198`, `rettede.push(id)`),
  hvor `id` allerede er guardet af `if (!cur) continue` nogle linjer over —
  kan aldrig være falsy eller ikke-en-streng ved den ENESTE kaldevej i
  produktion. Mønster: en overlevet mutation er kun et REELT hul, hvis der
  findes en sandsynlig kaldevej, den ikke fanger — spor altid kilden til
  inputtet, før du rapporterer et unit-niveau-hul som blokerende.
- **`index.js`s halvårs-gamle blinde vinkel (ingen testfil for
  `onSchedule`/`onCall`-håndteringer) gentog sig for en NY funktion, samme
  form som xG-sweep-fundet.** Den nye hale (linje 428-453 i
  `syncSuperligaResults`) er 100 % udækket: hverken "alarmen fyrer, når
  `d.afbrudt`" eller "et `out.gameId`, der ikke findes i `SYNCED_GAMES`, vælter
  ikke kørslen" er unit-bevist. Bekræftet SYSTEMISK, ikke nyt for denne PR:
  `SYNCED_GAMES.find((x) => x.gameId === …)` optræder 4 steder i index.js (ny
  linje 430 + tre eksisterende ved 835/897/940), alle lige udækkede. `meldAlarm`
  SELV er grundigt testet generisk i `driftlog.test.js` (dæmpning, dedup) —
  det er kun WIRING'EN ("kalder index.js den med de rette argumenter, når den
  skal") der mangler, ikke selve alarm-mekanismen. Vurderet IKKE-blokerende,
  konsistent med tidligere præcedens for samme fundklasse (se xG-sweep-notatet
  ovenfor) — men nævnt konkret med fil:linje og minimumstest, hvis den skal
  lukkes: udtræk halen til en ren funktion i kampDetaljer.js/superligaSync.js,
  injicér `efterFacitDetaljer`+`meldAlarm` som parametre, og skriv mindst:
  (a) tomt `rettede` → intet kaldes, (b) `gameId` uden for `SYNCED_GAMES` →
  ingen kast, (c) stub der resolver `{afbrudt:true}` → `meldAlarm` kaldt
  præcis én gang med `type:'detaljerLukket'`, (d) stub der REJECTER → loopet
  fortsætter til næste spil uden at vælte.
- **Et nyt `describe`-blok indsat MELLEM en eksisterende kommentar og dens
  oprindelige mål efterlader kommentaren foran den forkerte blok.**
  `kampDetaljer.test.js:829-841` ("detaljeNiveau — Drift-kortets dom …")
  stod oprindeligt lige over `describe('detaljeNiveau', …)`; den nye
  `describe('efterFacitDetaljer', …)` blev indsat IMELLEM dem, så kommentaren
  nu introducerer den forkerte blok. Ren læsbarheds-nit (ingen testeffekt),
  men værd at scanne efter ved enhver diff, der indsætter et nyt `describe`
  midt i en fil: står der en forklarende kommentar lige før indsætningspunktet,
  der egentlig hørte til blokken EFTER?

## `public/testsetup.html` — statisk rundvisningsside uden app-kode (commit 60396bc, sept. 2026)

- **En ren statisk HTML-side har intet at mutere — "mutationstest kernen" må
  erstattes af direkte tælling/verifikation af hver konkret talpåstand, ikke
  droppes.** Siden har ingen JS-logik; der findes ingen vagt at vende om.
  I stedet: kørte alle fire suiter og talte selv (frontend `npx vitest run`,
  `npm --prefix functions test`, `npm --prefix functions-platform test`,
  `grep -c "it(\|test(" functions/rules.test.js`, `find … -name "*.test.*"`),
  og verificerede CI-varighederne mod GitHub API
  (`curl https://api.github.com/repos/<org>/<repo>/commits/<sha>/check-runs`,
  `completed_at − started_at`), fordi siden navngiver en præcis commit-sha for
  dem. Alle FIRE hovedtal i "Kort sagt"-stripen (3.156 frontend, 1.187 Cloud
  Functions [204+983], 256 rules, 4 E2E) og alle FIRE CI-varigheder
  (2:48/2:28/1:59/0:25) var eksakt korrekte — inkl. varighederne, som matchede
  til sekundet.
- **MEN den detaljerede nedbrydningstabel (som ingen af hovedtallene fanger)
  havde to reelle talfejl, allerede den dag siden blev skrevet — ikke
  fremtidig drift, men forkert ved forfatterskabet.** "Scripts"-rækkens
  Testfiler stod som 10, reelt 13 (`find scripts -name "*.test.mjs"` —
  forfatteren talte kun `scripts/`-rodmappen og glemte `scripts/lib/*.test.mjs`
  — doubleChance, roller, teamsOnly — hvoraf `roller.test.mjs` endda er nævnt
  eksplicit længere nede på SAMME side som "Rolle-udvælgeren (testet)").
  "Cloud Functions"-rækkens Testfiler stod som 45, reelt 44 (18
  `functions/*.test.js` fra `vitest.config.js`s include-liste + 26
  `functions-platform/*.test.js` — rules.test.js er allerede talt for sig i
  Rules-rækken, så 45 kan ikke forklares ved at inkludere den). Lærdom: en
  side, der EKSPLICIT advarer mod netop "et hardkodet tal om noget levende er
  en løgn med forsinkelse" og peger på en levende kilde (Admin → Tests), kan
  stadig have forkerte tal i sit eget øjebliksbillede — dateringen beviser
  intet om at tallet blev talt korrekt DEN dag. Tæl altid selv, uanset om der
  står en dato ved siden af.
- **Ingen hemmeligheder fundet** ved `grep -inE` for e-mail-mønstre,
  API-nøgle-mønstre (`AIza…`), `firebaseapp.com`, lange hex-strenge, uid'er,
  `localhost`, tokens/secrets/passwords — siden nævner kun offentlige
  produkt-hostnames (tip.vejleaa.dk, tour.vejleaa.dk), som allerede er
  offentligt kendte.
- **`dist/testsetup.html` bekræftet til stede efter BEGGE builds** (`npx vite
  build --logLevel error` og `VITE_PLATFORM_MODE=true npx vite build
  --logLevel error`) — Vite kopierer `public/` uændret, ingen custom
  `publicDir`-konfiguration rørt af denne diff. Vurderet lavrisiko som
  fremtidig regressionstest (tautologi-fælde: en test, der kun tjekker at en
  committet fil findes, beviser intet nyt ud over hvad `git status` allerede
  garanterer) — IKKE anbefalet som blokerende krav.
- **E2E's 404-test (`e2e/smoke.spec.js`, "ukendt rute viser 404-siden") bruger
  `/findes-ikke-12345`** — ingen kollision med `/testsetup.html`. Testen
  forbliver meningsfuld: en statisk fil i `public/` rammes af Firebase
  Hosting FØR SPA-rewrite'en og påvirker aldrig React Router-fallbacket, som
  testen dækker.

## E2E mod Auth-/Firestore-emulatoren — platform (commit 41c6ecb, sep 2026)

- **Lokal kørsel kræver en ROD-`.env`, ellers "grøn" er en fejlfortolkning.**
  `e2e/tour/smoke.spec.js` forventer Tour-branding ("Tour de France Tip"), men
  uden `.env` i repo-roden falder Vite tilbage til en anden branding-gren, og
  alle fire tour-smoke-tests bliver røde — INTET med E2E-diffen selv at gøre.
  CI skriver `.env` eksplicit (`ci.yml` "Skriv dummy .env"-step); lokalt skal
  man gøre det samme FØR man konkluderer noget. Opdaget, fordi min første
  lokale kørsel viste 4 røde/4 grønne, og jeg nær havde tilskrevet det
  ændringen selv.
- **`page.locator(x).dispatchEvent('click')` på en DISABLED React-knap når
  ALDRIG frem til `onClick`** — bekræftet med en tæller (`window.__pickCalled`)
  i `pick()` (`FootballTip.jsx:315`): forblev `undefined` efter dispatchEvent.
  Men et ÆGTE Playwright `.click()` PÅ EN KNAP, HVOR `disabled`-PROP'EN ER
  FJERNET (mens `pick()`s egen `isLocked`-vagt stadig står), NÅR handleren og
  bliver korrekt blokeret af `pick()`s vagt — bekræftet ved kun at fjerne
  `disabled={locked || …}` og se testen forblive grøn på et ægte `.click()`.
  Konklusion: `laas.spec.js`s nuværende `dispatchEvent('click')`-assertion
  beviser KUN, at `disabled`-attributten findes i DOM'en — den beviser INTET
  om `pick()`s egen vagt (linje 315), som forblev 100 % udækket, selv efter
  at fjerne den HELT (hele suiten forblev grøn ved den mutation). For at
  teste selve vagten skal testen enten (a) fjerne `disabled`-attributten via
  `page.evaluate` FØR et ægte `.click()` (simulerer "hvad hvis en fremtidig
  regression glemmer at forbinde `locked` til `disabled`"), eller (b) et
  komponent-/enhedstest-niveau, der kalder `onClick`-funktionen direkte. Tjek
  næste gang en "disabled + klik ændrer intet"-E2E-test skrives: skeln
  eksplicit mellem "browseren blokerer klikket" og "min egen kode blokerer
  klikket" — de er IKKE samme bevis.
- **En fraværs-assertion, der står EFTER en anden assertion i samme
  kodesti, kan være uigenkaldeligt uopnåelig.** `tip.spec.js` (linje 17-20):
  `await expect(x).toHaveClass(/pick--selected/)` efterfulgt af
  `await expect(page.locator('.badge--red')).toHaveCount(0)`, med kommentaren
  "uden denne assertion ville permission-denied være en tavs timeout".
  Bevist forkert ved mutation: tvang en ægte regel-afvisning (tilføjede
  `points: 0` til skrivningen i `betActions.js` — rammer
  `firestore.rules:1008`s `!hasAny(['points'])`), og testen fejlede PRÆCIST
  på `toHaveClass`-linjen (med en klar "Received string: 'pick'"-diff, IKKE
  en tavs timeout — kommentaren overdriver dét punkt), FØR `badge--red`-
  linjen overhovedet blev nået. `badge--red`-assertionen kører derfor KUN i
  succes-sporet, hvor den trivielt er sand (ingen fejl opstod) — den
  tilføjer reelt ingen diagnostisk værdi i det afvisnings-spor, kommentaren
  hævder at dække. For at gøre det bevist skal rækkefølgen vendes (tjek
  badge--red FØR/uafhængigt af pick--selected). Mønster: en kommentar, der
  begrunder en assertion med "ellers ville X være en tavs timeout", skal
  selv mutationsbevises — ikke kun antages, fordi den lyder rigtigt.
- **`firestore.rules`-krav, som klienten selv opfylder korrekt (fx
  `betId == uid + '_' + matchId`, linje 1006), giver ALTID grøn E2E, hvis
  kravet fjernes** — mutationsbevist (fjernede linjen, suiten forblev 8/8
  grøn). Det er forventet og IKKE et hul: E2E (uden en ondsindet klient) kan
  kun bevise ACCEPT af en lovlig skrivning, aldrig AFVISNING af en ulovlig
  en — den slags hører til `functions/rules.test.js` mod emulatoren med en
  bevidst forkert klient-nyttelast (Security Reviewers bord).
- **`scripts/lib/roller.test.mjs`s nye `.github/workflows/ci.yml`-række er
  reelt mutationsbevist**: fjern `{ m: /^\.github\/workflows\// }` fra
  `SIKKERHED` i `roller.mjs`, og præcis den ene test
  ("kræves af .github/workflows/ci.yml") bliver rød — resten upåvirket.
  Et rent, isoleret gate-mønster; ingen skjult overlap med andre regler.
- **`players/{uid}`-udeladelse i seed OG manglende `indexedDB: true` i
  `auth.setup.js` giver begge korrekt røde platform-tests — men
  `spiloversigt.spec.js` fejler i BEGGE tilfælde på en 30 s TEST-TIMEOUT
  (`locator.click: Test timeout of 30000ms exceeded`), ikke på en hurtig,
  navngivet assertion.** Årsagen: testen bruger
  `.getByRole('link', {name: 'Åbn spil: …'}).click()` — når linket ikke
  findes (spilleren er enten slet ikke logget ind, eller mangler
  `players`-dokumentet og spillet derfor vises som "Deltag i …" i stedet for
  "Åbn spil: …", jf. `GamesPage.jsx:56-94`), venter `.click()`'s indbyggede
  actionability-polling hele test-timeout'et ud, FØR fejlen rapporteres.
  `laas.spec.js` og `tip.spec.js` fejler samme rod-årsag på 5,3-5,5 s (hurtig,
  fordi de bruger `expect(...).toHaveText(...)` med default 5 s
  assertion-timeout, ikke en bar `.click()`). Skriv næste gang en E2E-test,
  der klikker et element, som kan MANGLE: sæt en eksplicit, kort
  `await expect(link).toBeVisible({timeout: 5000})` FØR `.click()`, så
  fejlen kommer hurtigt og med en klar årsag — ikke som en 30 s
  "timeout uden forklaring", der ligner en hængende server.

## forladSpil (arkiv-model, branch claude/multi-game-player-collection-21mc1w)

- **`forladSpilCore` (`functions-platform/forladSpil.js`) er reelt godt mutationsbevist
  på kernen**: rækkefølge-mutation (flag FØR tips-sletning i stedet for sidst) dræbes
  af assertionen på `db.log[db.log.length - 1]` — den binder specifikt til "sidst",
  ikke bare "findes". `owns-league`-vagten og `erForladt`-tjekket i `not-member`
  (forhindrer dobbelt-forladelse) er hver især dræbt af egen test.
- **`aktiveSpillere`-filteret bruges TO steder i `gameRecap.js` (linje 317 `playerUids`
  og linje 329 `players`), men KUN ÉT af dem er reelt dækket.** Fjernes filteret på
  linje 317 alene, forbliver hele suiten grøn — `playerUids` bruges kun til en
  længde-tærskel og til at hente `users`-dokumenter til `nameOf`, og den forladte
  spiller ryger under alle omstændigheder ud igen via `players` (linje 329), som er
  det, testens `standings`-array rent faktisk bygges af. Mønster: når samme guard er
  duplikeret to steder "for en sikkerheds skyld", så mutér dem ÉN AD GANGEN — den ene
  kan vise sig at være complete slack, ikke reel dækning.
- **`reminders.js:305` (`hentTipStatus`, bruges af admin-dashboardets "hvem mangler
  at tippe"-kort via `byggTipStatus`) har INGEN test på sit `aktiveSpillere`-filter.**
  Filteret fjernet → suiten forblev 100% grøn. Kun søsterfunktionen
  `runGameTipReminders` (selve mail-udsendelsen, linje 76) har en forladt-test.
  `hentTipStatus`-testene (linje 185+, "picks findes i databasen, men aldrig i
  svaret") tester slet ikke `forladt`. Reel udækket læser — samme mønster som
  proxy-gates i CLAUDE.md: to søskende-funktioner med samme guard, kun den ene
  testet.
- **`useGame.js`s `isMember = me != null && me.forladt !== true` (linje 103) har
  ZERO dækning.** Fjernet mutation → hele frontend-suiten (3179 tests) forblev grøn.
  `GamePage.test.jsx` tester udelukkende de rene, eksporterede funktioner
  `faneVises`/`GAME_TABS` — filen renderer aldrig `<GamePage>`, så "Vend
  tilbage"-kortet (GamePage.jsx render-gren ved `me?.forladt`) er helt uprøvet.
  Mangler: en test der renderer `<GamePage>` med en mock af `useGame` (eller en
  fuld integrationstest), sætter `me.forladt = true`, og asserterer at "Vend
  tilbage"-knappen (ikke "Deltag") vises, og omvendt at fanerne (tip/stilling) IKKE
  vises for en forladt spiller.
- **Tautologi-mønsteret i CLAUDE.md ("assertér på indhold, ikke kun VIST") holder
  KUN, hvis testen af den forbrugende komponent bruger den ægte tekst-funktion.**
  Her: `GamesPage.test.jsx` importerer IKKE `forladTekst.js` — den render'er den
  ægte `GamesPage.jsx`, som selv kalder de ægte `forladBekraeftelse`/
  `forladPointAdvarsel`. Mutationsbevist: fjern én sætning i `forladTekst.js`, og
  BÅDE `forladTekst.test.js` og `GamesPage.test.jsx` bliver røde uafhængigt (to
  separate assertions på samme streng, ikke én der propagerer). Tjek altid dette
  ved "delt tekst mellem to testfiler": grep efter import af tekstmodulet i den
  forbrugende tests — mangler importen, og komponenten stadig kalder den ægte
  funktion, er det ikke en tautologi, selvom teksterne er identiske.
- **`gameActions.js` joinGame's tilbagevenden (`updateDoc` med `deleteField()` på
  `forladt`/`forladtAt`) er dræbt af en mutation til `setDoc` uden merge** —
  testen asserterer eksplicit `mockSetDoc.not.toHaveBeenCalled()` OG patch-indholdet.

### Delta efter Security/QC-rettelser (27cb861, samme branch)

- **`reminders.js:305` (`hentTipStatus`) er nu dræbt**: den manglende test blev
  tilføjet (`reminders.test.js:237-241`) og fanger filter-fjernelse korrekt.
  Bekræfter mønsteret fra runde 1: en manglende dækning på en navngiven
  fil:linje er nemt at lukke med én lille test, når den er fundet.
- **`useGame.js:103`s `isMember`-vagt er nu dækket af `useGameHook.test.js`**
  (dræbt), men **`GamePageForladt.test.jsx` fanger IKKE samme mutation** —
  bekræftet ved samme mutation kørt igen. Årsag: `GamePageForladt.test.jsx`
  mocker `useGame` helt selv med sin EGEN kopi af guard-udtrykket
  (`isMember: me != null && me.forladt !== true` indlejret i mock'en), så den
  render'er aldrig den ægte hook. **Dette er acceptabelt, IKKE et hul** — det
  er bevidst lagdeling: `useGameHook.test.js` beviser hookens egen beregning,
  `GamePageForladt.test.jsx` beviser komponentens reaktion på en given
  `isMember`-værdi. Tilsammen dækker de kæden, men KUN hvis noget uafhængigt
  garanterer, at `GamePage.jsx` rent faktisk importerer den ægte `useGame` (det
  gør den — importen er ikke mocket i produktionskoden). Mønster at kende:
  når en komponenttest mocker en hook med en HÅNDSKREVET kopi af hookens
  interne logik (i stedet for blot at levere rå fixture-data og lade den ægte
  hook køre), bliver mock'en selv en broget kilde til falsk tryghed, HVIS den
  ikke suppleres af en ren hook-test. Tjek altid: findes der en separat,
  ren test af selve hooken, når en komponenttest mocker den med logik (ikke
  bare data)?
- **`firestore.rules` `erAktivDeltager()` i bets create (linje ~1024) er
  dobbelt-dækket**: fjernes den, bliver BÅDE den nye "en FORLADT deltager KAN
  IKKE tippe"-test OG en ældre, allerede eksisterende "IKKE-deltager KAN IKKE
  tippe (mangler players-dok)"-test røde. Forventeligt: `erAktivDeltager()`
  erstattede et rent `exists()`-tjek, så den dækker begge sider (findes slet
  ikke / findes men er arkiveret) med samme prædikat.
- **`erAktivDeltager()`s andre tre brugssteder (pulje, chance-update, ny
  liga) blev IKKE selvstændigt mutationstestet i denne runde** — kun bets
  create blev muteret på koordinatorens anmodning. Alle fire steder deler
  samme funktion, så mutationsbeviset på ÉT sted beviser prædikatets EGEN
  logik korrekt (den er testet via bets), men beviser IKKE at hvert
  kaldested rent faktisk BRUGER funktionen (en kopi-indsat eller udeladt
  `erAktivDeltager()` ved et af de tre andre steder ville kræve sin egen
  mutation for at blive fanget). Rules-testsuiten HAR dog dedikerede
  positive/negative par for pulje og liga (jf. delta-diffen), så risikoen er
  lav, men ikke nul-bevist.
- **`firestore.rules` forladt-sæt-forbuddet (linje ~805,
  `!(request.resource.data.get('forladt', false) == true && resource.data...
  != true)`) er dræbt** af `rules.test.js:2117` ("man KAN IKKE selv SÆTTE
  forladt"), som eksplicit tester update, merge OG create-tidspunktet (seedet
  via `setDoc` med `forladt: true` i selve tilmeldingen) — tre angrebsflader,
  én test, alle dækket.
- **`forladSpil.js`s `erKampLaast`-integration (linje 104) er dræbt** ved at
  erstatte den med den GAMLE, rene kickoff-sammenligning: fejlen viser sig
  både på den samlede `res.toEqual` (5 slettet mod forventet 1) og ville
  vise sig på ID-niveau på `me_facitFrem`, `me_liveFrem`, `me_udenKickoff`
  og `me_ukendt` — de fire kampe, der er "låst" via facit/live-status/
  manglende-kickoff-behandles-som-låst, IKKE via et fremtidigt kickoff-
  tidspunkt. God demonstration af "et privat prædikat, der dubler et
  delt, fejler i den ene retning" (se security-reviewer.md) — testen fanger
  netop den retning.

## Admin → Tests → Knapper og felter (fladeDaekning, branch claude/multi-game-player-collection-21mc1w, PR #214)

- **"Nærmeste-forfader"-reglen i `flet()` (`scripts/lib/fladeDaekning.mjs:50`,
  `post.kaede.find(...)` → kun ÉT element krediteret) er IKKE mutationsbevist.**
  Muterede til "kreditér ALLE forfædre i kæden, der matcher hændelsestypen"
  (loop i stedet for `.find`, `haendelser`-tjekket bevaret) — hele
  `fladeDaekning.test.mjs` (9 tests) forblev grøn. Årsag: ingen fixture har to
  elementer i samme kæde, der BEGGE har den udløste hændelsestype i deres
  `haendelser` (fx en `<div onClick>`, der omslutter en `<button>` — begge
  ville acceptere 'click'). Testen "span inde i knappen krediterer knappen,
  ikke formen udenom" ser ud til at bevise nærmeste-reglen, men beviser reelt
  kun hændelsestype-filteret (FORM har kun 'submit', så den ville være
  udelukket under BEGGE regler). Mangler: en fixture med to indlejrede
  klikbare elementer (ydre `<div onClick>` + indre `<button>`), der viser, at
  KUN den inderste krediteres.
- **Komponent-stakkens `if (skubbet) stak.pop()` (`scripts/scan-flade.mjs:136`)
  er IKKE mutationsbevist.** Fjernet helt → `scan-flade.test.mjs` (7 tests)
  forblev grøn. Bekræftet med et selvstændigt repro (ikke i suiten): to
  SIDESTILLEDE top-niveau-funktioner i samme fil, `function Alpha() {...}`
  efterfulgt af `function beta() {...}` (beta med småt, altså ikke en
  komponent) — uden pop() arver `beta`s indhold fejlagtigt navnet "Alpha"
  (verificeret: med pop() → `['Alpha','beta']`, uden pop() → `['Alpha',
  'Alpha']`). Suitens eneste komponentnavns-test dækker NESTEDE
  pilefunktioner i samme scope (`Kort`/`klik`), som utilsigtet er immun over
  for denne mutation, fordi reverse-find altid rammer samme (seneste
  uppercase) navn uanset pop. Mangler: en test med to sideordnede
  top-niveau-deklarationer i samme fil, hvor den anden IKKE er en komponent,
  der beviser komponentnavnet nulstilles korrekt mellem dem.
- Øvrige syv påstande i samme PR var korrekt mutationsbeviste: tredje dato i
  `TestsTab.jsx` (datoer-arrayet), `+1`-konverteringen i `evneNoegle.mjs`,
  hændelsestype-tjekket i `flet()`, `e2eMedregnet`-flaget i
  `FladeDaekning.jsx` (to steder), og hele forklaringsteksten (CLAUDE.md's
  "OK?"-vagt). `build-test-report.mjs`s `process.exit(1)`-vagt ved 0
  logposter har INGEN unit-test (scriptet er ikke i nogen testfil) — kun
  CI-workflowets `aktiverede === 0`-tjek i `test-report.yml` er en selvstændig,
  parallel vagt (ikke en test af selve scriptet). Tappen i `src/test/setup.js`
  (selve `document.addEventListener`-lytteren, ikke `kildeKaede`, som ER
  testet via `fladeDaekning.mjs`) har heller ingen direkte test — den læser
  `process.env.EVNE_LOG` ved import, hvilket gør den svær at teste uden en
  separat vitest-proces. Begge er acceptable som "operationelt script uden
  unit-test, dækket af en fail-loud kørsel", samme mønster som
  `probe-kamp.mjs` — men bemærk det ved lignende scripts fremover.

## PR #221 — DELTA-gennemgang efter Security-fund (83910a0..04650ea, branch claude/multi-game-player-collection-21mc1w)

Alle 5 mutationer i `functions-platform/adminDeleteUser.js`, som denne
gennemgang skulle svare på, VAR dræbt af det udvidede testsæt:
1. Fjern `if (harDokument)` om players-delete (slet altid) → rød (2 tests:
   "flere spil" og "uden players-dokument").
2. Byt uid-regex til `/^.+$/` → rød ('a/b/c' skal afvises).
3. Fjern `p.exists &&` fra has-points-tjekket → rød, MEN interessant: fejler
   ikke som forventet fejlmeddelelse, men som `TypeError: Cannot read
   properties of null (reading 'totalPoints')`, fordi `p.data()` er `null`
   uden dokument i fake-db'en. Testen fanger mutationen, men via en anden
   fejltype end den, koden selv ville kaste i produktion — værd at bemærke
   ved lignende "gør et prædikat betingelsesløst"-mutationer: en TypeError
   tæller stadig som drab, men er ikke nødvendigvis den ÆGTE fejlvej.
4. Fjern rapporteringsfilteret (push alle spil ubetinget) → rød ("pl:ingen"
   dukker uventet op i svaret).
5. Byt `set(...,{merge:true})` til `update(...)` i arkiv-grenen → rød i BEGGE
   grene (med og uden dokument) — fake-db'ens `update`-log-linje mangler
   " merge"-suffikset, så begge assertions rammer.

Frontend-mutation (UserRow.jsx dialogtekst, «ligaerne mister brugeren» →
«ligaerne beholder brugeren») → rød (samme test-fil, samme mønster som i
runde 1: `toContain` på præcis den sætning, der blev vendt).

Rules-mutationerne (fjern `slettet` fra hhv. update- og create-blacklisten,
firestore.rules ~L775/~L817) blev IKKE kørt: en ANDEN agents Firestore-
emulator (java, port 8085, cwd `/tmp/.../scratchpad/sec221` — tydeligvis
Security Reviewer kørt parallelt) havde porten optaget, og ventede 20s uden
at den blev fri. **Lær heraf:** når flere roller kører parallelt på samme
PR (jf. CLAUDE.md's "commit først, kør Test Manager og Quality Control
parallelt — plus Security"), kan de kollidere på emulator-porten 8085. Tjek
`pgrep -c java` OG `curl 127.0.0.1:8085` FØR forsøg — er porten optaget af en
ANDEN agents proces (identificérbar på cwd i `ps aux`), så vent ikke
ubegrænset og forsøg ikke at dræbe den (det er ikke din proces at dræbe);
rapportér rules-mutationerne som ikke-efterprøvet og lad koordinator
beslutte, om de skal køres i en opfølgende, seriel tur.

Miljønoter: worktree'en havde intet `node_modules` for hverken roden eller
`functions-platform/` (kun 16 KB `.vite`-rester) — symlink til hovedtræets
`node_modules` løste det uden ny `npm install` (og blev fjernet igen ved
oprydning). Værd at tjekke FØR man antager en fejlende test skyldes selve
ændringen: `MODULE_NOT_FOUND` på `nodemailer` i `mailer.js` var et rent
miljøproblem, ikke et testfund.

## Afhængighedsdiagrammet interaktivt — DepGraph.jsx + build-dep-graph.mjs (commit c96d6cc, sep. 2026)

- **En layout-funktions EGEN filtrering kan være redundant, fordi en
  SEPARAT filtrering i samme komponent allerede skjuler resultatet.**
  `blokkeUdfoldet` (`src/features/admin/DepGraph.jsx`) beregner selv
  `naboer = graf.nodes.filter((n) => u.naboer.has(n.id))` til layoutet — men
  den kasse-liste, der rent faktisk RENDERES, filtreres SEPARAT i
  komponentens `useMemo` (`graf.nodes.filter((n) => u.naboer.has(n.id))`,
  samme betingelse, andet sted). Mutationsbevist: at ændre
  `blokkeUdfoldet`s egen `naboer`-linje til `graf.nodes.filter((n) => n.id
  !== gruppe)` (dvs. layoutet regner positioner for ALLE grupper, ikke kun
  naboer) lader alle 28 tests forblive grønne — for de ekstra positioner har
  ingen tilsvarende kasse i den rendrede liste, så de er usynlige `pos[id]`-
  indgange uden effekt på det, testene kan se (kasse-liste, panel-tekst,
  interne-kanter). Ingen test sammenligner faktiske x/y-koordinater for en
  synlig nabo før/efter denne mutation. IKKE blokerende i sig selv (ingen
  synlig fejl i produktion, siden dobbelt-filtreringen tilfældigvis er
  konsistent lige nu), men et skrøbeligt mønster: fjernes komponentens egen
  `u.naboer`-filter i stedet (en anden linje), ville layoutet OGSÅ vise
  falske naboer — men DEN mutation blev ikke testet isoleret her. Tjek næste
  gang to steder filtrerer på samme betingelse: findes der ÉT sted, testen
  reelt binder sig til (her: layout-positionerne selv, ikke kun kasse-listen)?
- **To uafhængige tastatur-håndteringer for samme tast (Escape) på
  forskellige DOM-niveauer kan skjule, at den inderste er tom.**
  `onKasseKey` (på hver `<g data-testid="dep-kasse">`) håndterer Escape, MEN
  det gør `<svg data-testid="dep-svg" onKeyDown>` også — og native
  keydown-events bobler, så React's event-system rammer begge. Mutationsbevist:
  at fjerne Escape-grenen fra `onKasseKey` HELT lader testen
  `fireEvent.keyDown(kasse('pages'), { key: 'Escape' })` forblive grøn (28/28),
  fordi eventet bobler op til SVG'ens handler, som selv kalder `visAlt()`.
  Modsat: Enter/Space i `onKasseKey` ER unikt dækket (ingen SVG-niveau
  fallback for dem) — fjern Space alene, og testen dør. Ikke en fejl (ingen
  af de to Escape-veje er forkerte — det er bevidst dobbelt-dækning, ikke
  "Én vagt pr. sikkerhedsregel"-brud, for det er ikke en sikkerheds-vagt),
  men selve `onKasseKey`s Escape-gren er reelt udækket som isoleret kode.
- **Positiv/negativ betydningsomvending i en genereret sætning FANGES,
  når testen binder sig til den fulde sætning via `toHaveTextContent` —
  modsat CLAUDE.md's advarselseksempel.** `Panel`s tekst
  `Ingen af filerne i ${gruppe} importerer hinanden` (ingen interne kanter)
  vs. `${n} interne forbindelser: filerne … importerer hinanden` (nogen).
  Mutationsbevist: at bytte den NEGATIVE sætning til en POSITIV (`Filerne i
  ${gruppe} importerer hinanden.`) gør testen rød — modsat "en test der kun
  tjekker at noget blev VIST" i CLAUDE.md, er dette et positivt eksempel:
  `toHaveTextContent('Ingen af filerne i pages importerer hinanden')` binder
  sig til NOK af sætningen (inkl. "Ingen"), at en betydnings-vending fanges.
  God praksis værd at genbruge: match ikke kun et nøgleord, men den del af
  sætningen, der bærer selve negationen/kvantoren.
- **Alt kerne-materiale i denne PR var mutationsbevist: fremhaevning (ud/ind),
  fokus-filtrering af kanter, kasseDaempet, fokus-layout-stabilitet (ingen
  omberegning), udfoldning.interne, filKanterFor-dedup, bygGraf's require-match
  og test-fil-udelukkelse, aggregerKanter's samme-gruppe-udelukkelse, og
  tilbage() vs. visAlt() var alle RØDE ved mutation.** Ingen overraskelser i
  selve kernepåstanden (fil-niveau → gruppe-niveau afledning, fokus/udfoldning-
  mekanikken) — kun de to randfund ovenfor (blokkeUdfoldet-layoutets egen
  filtrering og onKasseKey's Escape-gren) var reelt udækkede, og begge er
  lavrisiko (skjult af en ANDEN, korrekt fungerende vagt et andet sted).


## Superliga kickoff-synk: streng-runde normaliseret til tal (commit e864244, sep. 2026)

`rundeTal(round)` normaliserer kildens `round` ("8", streng) til tal FØR
`runder.has(...)`-filtret i `PROVIDERS.superliga.hentKickoffs`
(`functions-platform/syncProviders.js:112-115,342-364`). Mutationstestet:

- a) `runde: e.round` (ingen normalisering) → RØD (2 fejl: E2E-testen og
  "kildens round er TEKST"-testen).
- b) `Number.isFinite(e.runde) &&` fjernet fra filteret → RØD (den ulæselige
  `round: 'finale'`-kamp får ikke længere filtreret sin ugyldige `startDate`
  fra, og kernen kaster på "ugyldig startDate ... for rNaN-x-y").
- c) `rundeTal('')` → 0 i stedet for NaN (fjernet `round === ''`-grenen) →
  RØD, fanget direkte af den dedikerede `rundeTal`-unittest.
- d) **OVERLEVEDE.** `matchDocId(e.runde, ...)` → `matchDocId(e.round, ...)`
  (bruger kildens RÅ streng til id'et i stedet for den normaliserede
  `e.runde`) — hele suiten (69/69) forblev grøn. Årsag: for kildens ægte form
  ("8", "9", bare cifre uden mellemrum/foranstillede nuller) er
  `String('8') === String(8)`, så `r${round}-...` giver samme streng uanset
  hvilket felt der bruges. Ingen test i fixturet bruger en runde-streng, der
  ville stringify anderledes end sit tal (fx "08", " 8", "8.0") — kun sådan
  en variant ville afsløre mutationen. Reelt, ikke-hypotetisk fund: kilden
  kan i teorien ændre formatering uden varsel (samme klasse af risiko som
  selve fejlen, denne PR retter), og docId'et ville da glide væk fra
  spillets `matchDocId(8, ...)`-form uden nogen fejlmelding — en tavs
  matchings-fejl, ikke et kast. IKKE blokerende for landing (kildens format
  er bekræftet stabilt cifre-som-streng, og selve rettelsens kernepåstand —
  at filteret ikke længere tømmer planen — ER dækket), men bør noteres som
  et opfølgningspunkt: tilføj en test med `round: '08'` eller `round: ' 8'`,
  der forventer `sourceKey` bygget af `matchDocId(8, ...)` (dvs. 'r8-...'),
  for at binde koden til at bruge `e.runde`, ikke `e.round`, ved id-dannelsen.
- e) Grep af `round` i `functions-platform/syncProviders.js` og
  `superligaSync.js`: kun `superliga.hentKickoffs` bruger `runder.has(...)`
  til at filtrere på runde — `hentFaerdige`, `hentXg`, `hentLive` bruger
  `e.round` udelukkende til `matchDocId`, ALDRIG til sammenligning mod et
  tal-sæt, så samme fejlklasse lurer ikke dér. `superligaSync.js:630` bygger
  `runder`-sættet fra SPILLETS EGNE dokumenter (`m.data.round`, allerede
  tal), ikke fra kilden — heller ikke en risiko. Bekræfter ejerens antagelse:
  facit-synken (38 færdige kampe i produktion) filtrerer ikke på runde og var
  aldrig ramt.

Mønster værd at genbruge: når en kilde-værdi normaliseres (streng→tal) FØR
brug i et filter, så tjek separat, om den RÅ (unormaliserede) værdi stadig
bruges et andet sted i samme funktion (her: id-dannelsen) — normaliseringen
kan være "gjort" ét sted og "glemt" tre linjer nedenfor, og hvis kildens
nuværende data tilfældigvis stringifier ens i begge former, fanger ingen
test det.

## `scripts/lib/verificerTotaler.mjs` — læs-only totalkontrol efter genscoring (PR #109, branch `claude/multi-game-player-collection-21mc1w`, sept. 2026)

11 mutationer kørt (7 grene, hver med to varianter hvor relevant), 9 røde, 2
overlevede — begge på samme konstant, af to forskellige, sammenhængende
årsager:

- **`CHANCE_NEGATIV = -0.05` (linje 28) er IKKE bundet af noget testtilfælde
  mellem -0,05 og -3.** Mutationsbevist to gange: `-0.05 → 0` (dvs. tærsklen
  "< 0") OG `-0.05 → -0.5` (dvs. "< -0,5") lader BEGGE alle 18 tests forblive
  grønne. Årsag til den første: `chance`-værdien læses gennem `rubrik('chance')
  = r1(o.chance)`, som runder til nærmeste 0,1 FØR sammenligningen — så en rå
  værdi som -0,04 bliver til -0 (ikke -0,04) inden `chance < CHANCE_NEGATIV`
  overhovedet evalueres. Enhver tærskel i det halvåbne interval (-0,1, 0] er
  derfor ADFÆRDSMÆSSIGT IDENTISK for alle værdier, en rigtig kørsel kan
  producere (de er alle multipla af 0,1 efter r1). Årsag til den anden: det
  eneste testfixture for "negativ Chancen" (`tabt = { chance: -3 }`) ligger
  langt under -0,5, så testen skelner aldrig mellem "-0,05" og "-0,5" som
  tærskel — kun mellem "tæt på 0" og "langt fra 0". Reelt hul: en genscorings-
  fejl, der giver en Chance på fx -0,2 eller -0,3 for en spiller uden indsats
  (plausibelt — en delvis forkert regnesti, ikke en total udeladelse), ville
  IKKE blive fanget af nogen eksisterende test, og det er uklart fra suiten,
  om scriptet selv ville fange det i produktion (det ville: -0,2 < -0,05 er
  sandt i den faktiske kode — kun TESTEN beviser det ikke). Vurderet
  IKKE-blokerende for denne PR (scriptet er læs-only, diagnostisk, og SUM-
  kontrollen er den primære, solidt dækkede vagt), men værd at lukke: mangler
  et testtilfælde med `chance` i fx [-0.3, -0.1] uden indsats, der forventer
  fejlen, og et med `chance` i (-0.1, 0) der IKKE gør — det binder tærsklen
  til et konkret bånd i stedet for kun til dens yderpunkter.
- **Gulv-undtagelsen (linje 68, `!(total === 0 && sum < 0)`) har to
  mutationer, der overlever, men begge er reelt LAVRISIKO/ækvivalente, ikke
  et produktionshul:** `sum < 0 → sum <= 0` overlever, fordi ingen test rammer
  `sum === 0` PRÆCIS samtidig med `total === 0` OG en afvigelse over
  TOLERANCE — men den kombination er selvmodsigende (er sum og total begge 0,
  er `|sum-total|` også 0, langt under TOLERANCE, så grenen nås aldrig i
  praksis). `total === 0 → total <= 0` overlever, fordi `total` i den ægte
  kontrakt ALDRIG kan være negativ (`functions-platform/pointOpdeling.js:362`,
  `total: Math.max(0, round1(...))` — gulvet sker allerede opstrøms), så
  "total <= 0" og "total === 0" er adfærdsmæssigt identiske for al data,
  scriptet reelt vil se. FJERNES hele undtagelsen derimod, bliver testen
  "gulvet: total 0 med negativ sum er legitimt" RØD — så selve invarianten
  ("gulvet er en undtagelse, ikke standarden") ER mutationsbevist; det er kun
  de to yderkanter af selve OR-betingelsen, der er ubundne, og begge af
  grunde der gør dem lavrisiko snarere end skjulte fejl.
- **Alle øvrige grene ER mutationsbevist, hver for sig:** `TOLERANCE`
  (0,25→0,15, linje 25) rød — testen har endda en direkte assertion
  (`toBeGreaterThanOrEqual(0.2)`) OVENI det afledte scenarie, så den fanger
  selv en tærskel der ikke rammer nøjagtigt 0,15. `harIndsatsAf` (linje 42):
  både `&& b.uid` fjernet og `> 0 → >= 0` giver rød. `vurder`s sortering
  (linje 88-90, fjernet helt) og dens fejltælling (linje 91, "antal noter" →
  "antal rækker med noter") giver begge rød — sidstnævnte fanges specifikt af
  "begge fejl kan stå på samme spiller"-testen, som forventer 2, ikke 1.
  `tabel`s "ok"-fallback (linje 116, byttet til tom streng) og dens ✓/⚠️-bytte
  (linje 122) giver begge rød. At fjerne hele `if (!o || typeof o !== 'object')`-
  grenen (linje 63-68, så en spiller uden `opdeling` falder ned i SUM-
  sammenligningen i stedet) giver rød — fanget af den præcise fejlbesked-
  assertion ("INGEN OPDELING…", ikke "SUM …").
- **TestsTab.test.jsx's flyttede "friske tal"-test (commit 196aab6) er
  EMPIRISK bekræftet load-bearing, ikke kun en kosmetisk oprydning.** Testen
  blev flyttet ind i `describe('TestsTab — forældet-advarslen', …)` med
  `beforeEach(() => vi.setSystemTime(NU))` (NU = 2026-09-01). Simulerede den
  GAMLE placering (testen udenfor describe'en, uden fake timers) og kørte
  filen mod ægte systemtid 2026-09-18 (21 dage efter fixturets ældste dato
  27/8): testen fejlede FAKTISK ("⚠️ Tallene her er forældede… 21 dage
  gammelt"), præcis som commit-kommentaren hævder ("blev rød 18/9"). Med
  fixet på plads (fake timers, `NU` fastfrosset) er samme test grøn i dag.
  God bekræftelse af mønsteret "en Date.now()-baseret test uden fastfrysning
  er en tidsindstillet bombe" — her fanget FØR den sprang, ikke bagefter.
  Metode værd at genbruge: når en påstået tidsrelateret fejlrettelse skal
  efterprøves, og dagens dato faktisk ligger forbi den gamle fejlgrænse, kan
  man reproducere den gamle fejl direkte ved at simulere den gamle
  kodeplacering og køre mod ægte `Date.now()` — ingen grund til at vente på
  en fremtidig dato eller stole på kommentarens påstand.

Kørt: `npx vitest run scripts/lib/verificerTotaler.test.mjs --silent` (18/18
grøn efter hver retablering) + `npx vitest run --silent` for hele frontend-
suiten (236 filer, 3331 tests, grøn). `functions/` og `functions-platform/`
er urørt af denne PR (kun `scripts/`, `docs/`, `.github/workflows/` og
`src/features/admin/TestsTab.test.jsx`) — ikke kørt, ikke relevant.

## Stilling: knapperne Samlet / Runde N (PR #229, branch claude/multi-game-player-collection-21mc1w, HEAD 46633f8, 12/10 2026)

95 mutationer (rundePoint.js 23, GameStandings.jsx 57, guiden 12, stillingsbredde.mjs 3).
18 overlevede første gang: 13 reelle huller + 5 ækvivalente. Alle 13 reelle er nu
dræbt af 10 nye tests (rundePoint.test.js 3, rundePointFlade.test.jsx 5,
FootballHelp.test.jsx 1, `scripts/stillingsbredde.test.mjs` 1) + én rettet selector i
`ligaStartRunde.test.jsx`. Som COMMITTET var branchen RØD: 2 tests i en femte fil +
fladevagten (se 1 og 2).

1. **En ny aria-label kolliderer med en løs regex i en FJERN testfil.** Gruppen
   `aria-label="Visning"` gjorde `getByLabelText(/vis/i)` i
   `ligaStartRunde.test.jsx` tvetydig → 2 røde tests, uden at nogen adfærd var
   gået i stykker. De fire filer i briefingen var grønne; kun hele suiten viste det
   (briefingens egen coverage-log havde det, ingen læste den). Rettet: eksakt label
   `'Vis stilling for'`. Næste gang en ny knap/gruppe/label lander: grep
   `getByLabelText(/`, `getByRole(…name: /`, `getByText(/` i HELE `src/` på labelens
   delstreng, og lad aldrig "de relevante filer" være beviset.
2. **En to-tilstands-knap, hvor testene kun LÆSER den ene knaps `aria-pressed`, er
   urørt.** Samlet-knappens `onClick` kunne gøres tom med suiten grøn; fladevagten
   (`Nyt urørt element «Samlet»`) fandt det før mutationen. Tjek for hver `onClick` i
   diffen, at der findes et `fireEvent.click(<netop den knap>)` — en aria-assertion
   er ikke et klik. Gælder også "tilbage"-knappen i en vælger: den bevises kun ved
   at gå frem OG tilbage og sammenligne med udgangspunktet.
3. **"Pokalerne følger ikke knappen" (QC-krav) var ubevist** (`rows={viste}` overlevede).
   Pokaler tager rækkernes orden ved lige (stabil sort, første vinder `Bedst:`;
   `rundeSejre` skubber vindere i rækkefølge). Opdages kun med en UAFGJORT i pokalens
   mål mellem to spillere, hvis Samlet-orden ≠ rundevisningens (lige rundepoint
   sorteres alfabetisk): Mig (Samlet 5) og Erik (6) med lige rundepoint OG lige Chance.
   Samme opskrift gælder for alt, der skal "blive på den usorterede liste".
4. **Tiebreak-fixtures, hvor navn og uid ligger i samme orden, beviser intet** (igen —
   se `rundePile` ovenfor). `rundeRanking`s navne-tiebreak blev kun dræbt af ÉN test
   (omvendt input); en tiebreak på `uid` i stedet for `name` og `'da'`→`'en'`
   overlevede. Nu: `row('a','Zara')`/`row('z','Anne')` og Å/Ø/Z-navne.
5. **"Er DENNE runde færdig" testet med et fixture med kun den ene runde**
   (`faerdigeRunder(matches).length > 0` overlevede). I produktion er alle tidligere
   runder færdige — fixturet skal have en færdig runde 7 og en ufærdig runde 8.
6. **`klar:false`-tallet i `rundensBedste(medTal)` vs `(rows)`** overlevede: alle
   klar:false-tests havde en klar spiller med et POSITIVT tal ved siden af. Skal have
   en klar i MINUS, så "bedste" afgør, om nogen får rang.
7. **`meRow = viste.find` vs `raekker.find`** overlevede: den klæbende bundrække
   (`meInList`) er DØD kode i Samlet og nås kun i rundevisningen, når jeg selv tager
   runden men er nr. >3 samlet. Test: "jeg står på podiet og ikke også i listen".
8. **Harnessets håndskrevne spejl af Row (`stillingsbredde.mjs`: «nr. 13 samlet · 1.234,5»)
   havde ingen paritetsvagt** — Row's linje kunne gøres dobbelt så lang med suiten
   grøn. Bundet nu af en test, der læser begge kilder og sammenligner FORMEN
   (tal→#). Harnesset kan køres her: `E2E_CHROMIUM=/opt/pw-browsers/chromium-1194/chrome-linux/chrome node scripts/stillingsbredde.mjs`.
9. Samlet-grenens `<IkkeKlar/>` (refaktoreret ud af inline-JSX) blev ikke rørt af
   nogen render-test, hverken før eller efter — `formatPoints(totalPoints)` i stedet
   overlevede (og dermed et "0" til en spiller uden stemmende vektor). Title-teksten
   ("Genberegn point") var utestet i begge versioner.
10. Ækvivalente mutanter (jagt dem ikke igen): `rundeFoerende` med den gamle inline-
    logik (ren refaktor); `if (p == null) continue` i `rundensBedste` (dækket af den
    afsluttende `> 0`); `rundeRanking(standings)` vs `(raekker)` (kun `previousRank`
    forskellig, og den nulstilles); `aabenRow` fra `viste` (SpillerDetalje læser kun
    uid/name/opdeling/totalPoints); regnskabet fra `viste` (regnskab og rundevisning
    udelukker hinanden).
11. Ikke-test-fund videregivet: Samlet viser stadig `+9 🔥` fra en AFVIST vektor
    (RundeCelle/rundeFoerende læser `perRound` uanset `klar`) mens rundevisningen
    viser `–` for samme række; og "alle i minus" giver rang `–` på alle uden at nogen
    tekst forklarer hvorfor (forklaringen "– betyder ingen point" kræver en null).

Værktøj/miljø: worktree'en havde intet `node_modules` (`npm ci`, 13 s). Sandboxen
afviser heredocs og sammensatte kommandoer med `git` i teksten → opret filer med
Edit-værktøjet og kør simple kommandoer. En mutationsløber (`node mut.mjs spec.json`,
JSON-spec med old/new, gendanner fra gemt original, JSON-reporter) er hurtigere og
mere pålidelig end sed. `pkill -f` på løberen dræber også baggrundsshellen og
EFTERLADER en mutation i kildefilen — kør altid `git status` og gendan bagefter.
Fladevagt: `EVNE_LOG=<abs sti>/.evne-log npm run test:coverage` + `node scripts/flade-vagt.mjs`
(236 filer, 3373 tests, vagt grøn efter de nye klik).

## 0-nøglen i `perRound`: afgjort forbier = 0, ikke "intet" (commits 45a1b37 + 9e713df, 12/10 2026)

~60 mutationer (server 13, spejl 8, flade 21, guide 10, ledning 2, ekstra 6). 5 overlevede
og er nu dræbt af 5 nye tests (`/…/scratchpad/tm-nul2.patch`); resten var røde første gang.

1. **Et spejl uden klientforbruger er KUN bundet af paritetstabellen.** Hele frontend-suiten
   (3378 tests) er grøn, hvis `src/lib/pointOpdeling.js` ELLER begge spejle springer nul
   over igen — `opdelPoint().perRunde` læses aldrig i `src/` uden for `ligaPoint.test.js`
   (som kun summerer). Det er i orden, fordi `functions-platform/pointOpdeling.test.js`
   «spejling mod src/lib» bliver rød (3 grene) og kører i CI-jobbet «Functions» — men
   flytter nogen paritetstesten eller sletter tabellens nye rækker, er klient-spejlet ubevist.
   Tjek ved nye grene i opdelPoint: dræb dem i SPEJLET alene mod functions-platform-suiten.
2. **Ledningen mellem en ren funktion og dokumentet er et eget led.** `perRound: o.perRunde`
   (gameScoring.js, tx.set) kunne filtrere nuller fra med hele platform-suiten grøn, fordi
   alle opdelPoint-tests kalder funktionen direkte. Bundet nu af en `recomputeAllPlayerTotals`-
   test, der læser `db._players.A.perRound` (`toEqual({3: 0, 4: 2})`). Gælder ALLE
   "funktionen returnerer X"-ændringer: spørg hvilken test læser det, der faktisk GEMMES.
3. **Et nul-tal skal testes som +0, −0 og i HVER visning, tallet står.** `p === 0 ? '0' :
   fmtSignedPoints(p)` (GameStandings.rundeTal) stod tre steder; render-testen havde nullet
   på podiet, aldrig i LISTEN (Row), så Row kunne gå tilbage til «+0» — kun en
   kildetekst-test (`scripts/stillingsbredde.test.mjs`, regex på koden) så det. Og `Object.is(p,0)`
   overlevede, fordi ingen test brugte −0. −0 er ægte: `round1(−0,04)` er −0, Firestore Admin
   SDK gemmer negativt nul som double (`serializer.js:93-101`, `isNegativeZero`), og
   `fmtSignedPoints(−0)` = «+0» (`Number(-0) || 0` → 0). Kør MUTATIONERNE UDEN kildetekst-
   tests (`MED_SB`-flaget i spec'en) for at se, hvad render-suiten alene fanger.
4. **«Nyeste runde» uden et ikke-nul tal.** `sidsteRunde` kunne springe nul-nøgler over (gammel
   semantik) uden at nogen test blev rød: alle fixtures havde et ikke-nul tal i den seneste
   runde. Fixture skal have en runde, hvis EGET højeste tal er 0 (fredag efter første afgjorte
   kamp) — og så vise «Runde 9», ikke «Runde 8».
5. **En linjes andet led kan være ubevist.** `foerende.size === 0 && viste.some(rundePoint != null)`:
   det andet led overlevede, fordi den eneste vej til en rundevisning UDEN et eneste tal er
   «alle rækker klar:false» (sidsteRunde læser ikke `klar`). Fixture: alle rækker `klar:false`.
6. **Ækvivalente (jagt dem ikke igen):** `laegTil`s default `afgjort = false` → `true`
   (combiPerRunde skriver kun `if (b)`, så v er altid truthy); `+ v` → `+ (v || 0)`
   (v er altid et tal); `Number(v)` → `typeof v === 'number'` i rundensPoint (Firestore leverer
   tal; kun en `null`-værdi ville skille dem ad, og serveren skriver aldrig null).
7. **Guide-tekst:** alle 10 ord-mutationer røde (en enkelt test med `.not.toMatch` på de
   forbudte ord + positive regexes bærer det). MEN: afsnittets FØRSTE sætning siger stadig
   «hvad du har hentet i den runde, der er i gang» (FootballHelp.jsx:278-279) lige over
   «N er den seneste runde med et afgjort tip» — testens egen kommentar (linje ~440) kalder
   netop «den runde, der er i gang» en fejllæsning. Ikke asserteret af nogen. Meldt som fund.
8. **Docs-drift har ingen test:** hverken `docs/drift.md`-rækken eller `docs/architecture.md`-
   sætningen læses af en test (kun `roller.test.mjs` bruger stierne som input). Hvis koden igen
   sprang nul over, stod docs som de er. Information, ikke en mangel ved denne PR.

Værktøj denne gang: heredocs afvises FORETRUKKET når teksten indeholder visse ord/mønstre
(uforudsigeligt) — `cp` en eksisterende spec + Edit virker altid. `pkill -f "<sti>/mut.mjs"`
rammer også den shell, der kører pkill (exit 144) — dræb på PID eller vent. Løberen har et
exit/SIGTERM-net, men en mutation kan alligevel stå i træet, mens en baggrundskørsel
kører: `git status` først, rør ikke worktree'en (heller ikke testfiler) mens løberen kører.
Hele frontend-suiten tager ~135 s pr. kørsel — brug den kun til de mutationer, hvor
de nærmeste filer overlever.

## Alarm-postbudet (PR #231, a8e9d65) — 25 mutationer, 20 dræbt

- **En «hvilke»-liste i en samlet linje kan bære uid'er, når id'et er en person.**
  `postbud.js` `linjer()` viser `kampId` for >3 ens alarmer; for type `test` ER kampId
  uid'et. Mutation: fjern `a.type === 'test' ? [] :` → dræbt af «ingen uid i mailen».
  Spørg ved hver id-liste i en mail/UI: er id'et for NOGEN type en person?
- **En test, der selv kalder kernen med callablens argumenter, beviser ikke callablen.**
  «test-alarmens kæde» kalder `meldAlarm(... tvingMail: true)` selv — fjern
  `tvingMail: true` i `index.js` fyrTestAlarm: grønt. Tekst-blokken «ledningen mellem
  lagene» bandt 5 ledninger, men ikke tvingMail, `timeoutSeconds: 120` eller
  `console.error`-grenen i koerPostbudMedKort — og DEN bærer Cloud Monitorings
  `severity>=ERROR`-alert (docs/drift.md:169). Tæl ledningerne i index.js mod tekst-
  testene: hvert argument, kernen har en gren for, skal bindes ved kaldet.
- **Redundant alternations-gren overlever.** URL_MOENSTERs `www`-gren: testens eneste
  www-eksempel (`www.evil.dk/x`) fanges også af tre-leds-grenen. Kun `www.evil-tip` /
  `www.evil.dk?a=1` skiller dem. Spørg pr. gren: findes et input, KUN den gren fanger?
- **Ækvivalent:** «alarmerne læses FØR vagten» er ikke bærende — GENERISKE_TYPER
  filtrerer vagtens egne typer (genlæsning efter vagtens skrivninger overlever; tom
  GENERISKE_TYPER dræbes). Kommentaren tilskriver rækkefølgen det, filtret gør.
- Værktøj: heredoc til scratchpad blev afvist 3 gange, også uden ordet git i teksten.
  `echo PLACEHOLDER > fil` + Read + Edit virker. Løber gendanner med
  `fs.writeFileSync(orig)` i finally; ingen parenteser i mutations-id (shell-redirect).

## PR 1 regel-hærdning (7bf30ca, 15/10 2026) — 74 regel- og 41 klient-mutationer

Forfatterens påstande holdt (11 røde mod gamle regler; de 6 listede klientmutationer dræbt) — men
37 af de første 113 mutationer (74 regel + 39 klient) overlevede forfatterens suite: 15 regel,
22 klient, alle på vagter forfatteren IKKE havde muteret. 13 nye `it` i rules.test.js, ikke 14.
Efter patchen: alle 37 dræbt (de fleste af præcis én test; konstant-mutationerne af 3-5, UX1 af
seks — én pr. felt). Patch: 8 testfiler, ingen produktionskode.

- **En `assertFails` kan fejle af en ANDEN grund end vagten — tre former.**
  (a) To overtrædelser i samme dokument: «KAN IKKE oprette sin profil med point-felter» sender
  også `email` (afvist af `creatingWithUserEmail`). Fjern HELE felt-vagten (create-listen →
  `['uid','id']`): 283/283 grønne. Fix: `it.each` over de seks felter, signup-form + ÉT felt.
  (b) Størrelsesvagt skjuler typevagt: `label is string && size() >= 3 && <= 120` — `{a:1}`
  (size 1) afvises af `>= 3`, `42.size()` er en evalueringsfejl: fjern `is string` → grønt.
  Brug map med ≥ 3 nøgler og liste med ≥ 3 elementer. (For `answer`/`facit` er lower bound 0/1,
  så dér binder `{a:1}` typevagten korrekt.) (c) Grænser: `'x'.repeat(200)` binder øvre
  grænse; `> 0`→`> 1` (svar «7»), `>= 3`→`> 3`, `<= 20`→`< 20` kræver egne præcis-grænsen-
  assertions. Opdages ved: mutér hver klausul; tjek at fixturet kun har ÉN overtrædelse.
- **Delt liste i tre grene (`serverEjedeBrugerfelter().concat(..)`): mutér hver gren med en liste,
  der kun mangler de GAMLE felter** (UX1: create = `['uid','id']` overlevede). En test, der kun
  rammer de nye felter, bevarer ikke de gamle ved en omskrivning. `approvedViaInvite`/`approvedAt`
  i egen-update-listen var ubundne (flyttet med i omskrivningen). `.concat` ER evalueret i
  emulatoren (dropper man en af listerne, bliver præcis de forventede tests røde).
- **Forbyder reglen et felt, koden NATURLIGT kunne skrive?** `uid` på users — userContacts
  skriver `uid`, så det er det oplagte at kopiere ind i signup; mocket Firestore ser aldrig
  reglen, og HVER tilmelding ville fejle. Bind payloaden: `not.toHaveProperty('uid'|'id')`
  (useAuthActions.test.js); mutation = tilføj `uid: cred.user.uid`.
- **Mock, der udelader den positive sti.** `useGameStandings` → `standings: []` gør `byUid`
  altid tom: `(byUid[m.uid] || {})` → `({})` (ALLE navne «Tidligere medlem») overlevede.
  `Avatar` mocket som `<span/>` skjuler emojiens kilde — lad mocken udstille `data-emoji`.
- **Gift-fixture: `{a:1}` kaster kun som React-child; `{toString:null}` kaster ved enhver
  implicit streng-konvertering** (template literal, `TEAM_META[x]`). Tour-LeagueWalls
  `favoriteTeam`-vagt overlevede med `{c:3}`, blev dræbt med `{toString:null}`.
- **Resthuller i samme klasse som PR'en lukkede (emulator + render bevist, 15/10):** Tour
  `leagueComments` create tillader `text` som map/tal og `reactions` som streng, update tillader
  `reactions:{'👍':'x'}` → `LeagueWall` kaster (text, Reactions `.filter`). `questions` create
  tillader `deadline:'abc'` og `type:{toString:null}` → LeagueQuestions kaster; en streng-
  deadline gør spørgsmålet uslettebart (`now < 'abc'` = evalueringsfejl). Spørg ved hver
  «typevagt på X»-PR: hvilke ANDRE felter i samme dokument renderes råt?
- **K4-klientvagterne (svar/facit ≤ 200, ≤ 20 alternative) og K5 (Tour-væg) havde ingen
  test** — actions-modulet er kun mocket i komponenttesten. Bind konstanterne til reglen med en
  paritetstest, der læser `firestore.rules` (`gameLeagueActions.regler.test.js`, `RULES_FILE`
  som i rules.test.js) — tæl-vagtet `toEqual`, ellers giver en regex uden match en tom liste.
- **Miljø:** port 8085 var Security Reviewers; brug 8095+. To egne emulatorer (8095/8096) på 4
  kerner gik fint og halverede tiden (projekt-id `tour-tip-test` er pr. emulator). RØR IKKE
  `functions/rules.test.js` mens en batch kører — den læses ved hver mutationskørsel.
  Mutér rules via `RULES_FILE`-kopier (aldrig `firestore.rules`) og læs resultater fra
  `--reporter=json`. Heredoc-afvisningen var allerede noteret ovenfor; GREP hukommelsen efter
  «heredoc» FØR du skriver scripts (kostede ~15 afviste kald). Scripts lå i scratchpad
  (`tm-pr1/`): muts.mjs (linje-assertion pr. mutation), cmut-run.mjs (klient, gendanner i finally).
- **Grenen flyttede sig under gennemgangen (7bf30ca → d497f71, to opfølger-commits).** Tjek
  `git worktree list` (hovedtræets HEAD) FØR aflevering og læs `git diff <gennemgået>..HEAD` på
  testfiler og regler — min første patch ramte forfatterens egen omskrivning af samme mock-header
  (GameLeagues.test.jsx) og alle mine `Timestamp.now()`-kontroller var blevet vakuøse, for
  opfølgeren krævede `createdAt == request.time`. Når en NY regel gør en gammel fixture-værdi
  ulovlig, fejler hver `assertFails` i samme blok af den NYE grund: omskriv fixturet (serverTimestamp)
  og mutér igen. Aflever patch mod gennemgået commit OG mod HEAD, og anbefal HEAD-udgaven.
- **Nedre grænser på nye tekstvagte overlever igen:** Tour `text.size() > 0` → `>= 0`/`> 1` (d497f71)
  — samme mønster som label/answer. Nye `size()`-vagte: test altid tom streng OG ét tegn.
  Eget opslags «(dig)»-suffiks var ubundet (`{u.name && m.uid === meUid ? ' (dig)' : ''}`).

## Scan-scriptet `scripts/scan-liga-felter.mjs` + `scripts/lib/ligaFelter.mjs` (ba85775 → HEAD 179d091, 20/10 2026)

~350 mutationer (lib 69+84, regler 25+42, script 43+53). Forfatterens suite på HEAD: lib 57/84 røde,
paritet 14/39 (+2 FALSKE røde ved omordning), script 0/43 (ingen test kører det). Med patch: lib 83/84
(resten ækvivalent: `typeof v === 'object'` i erTimestamp), paritet 39/39, script 53/53. Patch mod HEAD:
2 testfiler, ingen produktionskode. Runner + specs lå i scratchpad `tm-scan/` (mut.mjs: old/new/nth/copy/file
pr. mutation, gendanner i exit/SIGINT, vitest `--reporter=json`).

- **Et `scripts/*.mjs` med top-level await + `process.exit` har ingen test, selv når `lib/` har én.**
  43/43 script-mutationer overlevede — også en ægte `doc().set()`, `ref.delete()`, `fetch POST` og
  `writeFileSync`. Workflowet kører med DEPLOY-servicekontoen, så «læs-only» hviler kun på disciplin. Bind det
  ved at KØRE scriptet i en rigtig node-proces (`scan-liga-felter.korsel.test.mjs`): `--import register.mjs` →
  `module.register(hooks)` omdirigerer `firebase-admin/app|firestore` til en stub med ALLOWLIST (db har kun
  `collection(n).get()`/`collectionGroup(n).get()`, alt andet er TypeError → exit 1 → rød), `fetch` kastet af,
  http/net/child_process afvist. Fixture via env-JSON (`{"$ts":ms}` → `{toMillis}`), læsninger logges til fil,
  stub-filerne skrives til `mkdtemp` (ingen hjælpefiler i repoet). Supplér med en statisk import-allowlist:
  stubben ser ikke `fs`-skrivninger. Opdages: grep efter en testfil, der KØRER scriptet — ikke kun importerer lib.
- **Plain-node-indlæsning er et eget led:** lib→`src/`-import (`LQ_TYPES`) uden `.js` virker i Vitest og dør i
  rå node. Kun subprocess-testen blev rød (11 tests); alle enhedstests grønne.
- **Paritetstest med `regler.match(re)` læser kun FØRSTE match.** Create og update har hver sin kopi (label ≥3/≤120,
  acceptedAnswers ≤20, points >0/≤100), og update-kopien er den, der fryser ældre dokumenter: ændring dér
  overlevede (R2/R4/R7, og hele points-paritetens 7 mutationer). `matchAll` + `toEqual([x, x])`, skær blokken
  mellem ankre, strip `//`-kommentarer, `RULES_FILE` (kontrolmutationer: kommentar med tal, omordnet liste = må
  IKKE give rød — forfatterens `toContain('hasOnly([…])')` gav falsk rød ved omordning).
- **`toContain('… <= 280')` / `'points <= 100'` er delstreng af `<= 2800` / `<= 1000`.** Udtræk hele tallet
  (`(\d+)`, `[\d.]+` ved decimaler). Reglens tekst er rå tekst i samme forstand som UI-tekst.
- **`<` → `<=` overlevede 4 af 6 grænser** (label min, facit max, alternativer max, besked max): testene havde
  grænse±1 kun på ÉN side. Pr. grænse: ét sundt tilfælde PRÆCIS på den + ét gift lige uden for.
- **Fejlmeddelelser pinnet med `toHaveLength` alene:** 14 af 16 feltnavne kunne omdøbes uden rød. Pin
  DIAGNOSEN (det foran « — ») eksakt og handlingsteksten løst, så rådgivningen kan omformuleres frit.
- **Null-vagten i en hjælper (`erTimestamp(null)`)** overlevede, fordi testen kun havde `{}`/map; fjernes den,
  dør HELE scanningen midt i en kørsel (`null.toMillis`). Test `createdAt: null`.
- **Undtagelse på flag + identitet (`system === true && uid === BOT_UID`) har TO halvdele:** forfalsker-testen
  (flag + medlems-uid) binder kun den ene. Test også bottens uid med `system: false/'true'/1` og uden flag.
- **`size()` i Firestore-regler tæller UTF-16-enheder** (som JS `.length`) — målt i emulator v1.22.0 (`java -jar`
  jar'en + `@firebase/rules-unit-testing` fra `functions/node_modules` + egne rules i scratchpad; «ab😀d» afvist af
  `size() <= 4`, «😀😀» accepteret af `>= 3`). Pinnet med en emoji-test.
- **Branchen flyttede sig midt i gennemgangen (66eeb36: bot-undtagelse indsnævret, createdBy, points 1-100).**
  `git worktree list` før aflevering → rebase testene, kør matricen igen mod HEAD, patch mod begge.
- Værktøj: `echo PLACEHOLDER > fil` + Edit (heredoc afvist); `git show <sha>:fil > fil` virker; `git add -N` +
  `git diff -- stier` giver patch med ny fil; sammensatte kommandoer med `git`/`.github` afvises — del dem op.
  Edit afviser stien i delt checkout (`/home/user/tour/…`) fra en worktree-agent: hukommelsen redigeres i
  worktree-kopien og afleveres som patch. Mutation, der skriver en fil (R9), efterlader den: ryd `/tmp` bagefter.

## Opdeling pr. runde — `opdelingPerRunde` (D1+D3, okt. 2026)

- **En test kan love "rød uden regel X" uden at fixturet nogensinde aktiverer X.**
  `rubrikkerPerRunde`s rest-regel (|rest| ≤ 0,2 foldes i p1x2) blev "bundet" af et
  30-runders-fixture (tip 5, odds 2,25) med kommentaren "Rød uden rest-reglen".
  Men `outcomePoints` afrunder allerede 2,25 til 2,3, så rubrikkerne summer til 5,0
  = rundens tal og resten er 0: `if (false)` på reglen overlevede det og
  src-spejlets `REST_AFRUNDING = 0.05` med. Fuzz (30.000 tilfælde, node + REST=−1)
  viste: med bet-point i tiendedele opstår en rest ALDRIG; først bet-point med
  hundredele (5,05, odds 4 → 5,1 mod 5,0) giver den. Kun det direkte
  syntetiske `rubrikkerPerRunde`-kald bar reglen. Opdages næste gang: sæt tærsklen
  til −1 (aldrig) i kilden og kør fuzz — er resten overhovedet nogensinde ≠ 0?
- **Paritetstest over `opdelPoint` binder ikke en hjælpers tærskel**, hvis ingen
  fixture rammer den (src `REST_AFRUNDING` kunne ændres frit). Bind den eksporterede
  hjælper + konstant direkte, server mod src, på en tabel der rammer begge sider.
- **`Math.abs(x) <= T` → `x <= T` overlever, når alle åbne rester i fixturerne har
  samme fortegn.** Test begge fortegn. Samme i verificerTotaler (`Math.abs(rs - v)`):
  én-sidet variant overlevede, og `combi` kunne droppes ud af rubrik-summen, fordi
  combi var 0 i alle fixtures.
- **`const mangler = liga ? … : 0` → `true ?` overlevede**: ingen test hævdede
  FRAVÆR af liga-tællelinjen i spil-tilstand (rækker uden `opdeling`). Fraværs-
  assertion tilføjet i "viser en streg, ikke nuller…".
- **Ækvivalente mutanter her** (skal ikke jagtes igen): `Number.isFinite` alene i
  stedet for `typeof==='number' && isFinite`; `RUNDE_TOLERANCE` 0 vs 0,05 (begge
  sider r1-afrundet); `ligaStart` som `valgt?.startRound ?? null` (rules tvinger
  int ≥ 1 eller null, så Number.isFinite-normaliseringen er uobserverbar);
  `|| 0` på fold-resultatet (−0 kan ikke opstå af to tiendedels-doubles).
- Rules-test via `RULES_FILE=<muteret kopi>` + emulator på port 8099 virker fint
  til blacklist-mutationer. **`pkill -f 'port 8099'` rammer sin egen shell** (kommandolinjen
  indeholder mønstret → exit 144): brug `pgrep -f cloud-firestore-emulator` og kill pid.
- Mutationsværktøj: `scratchpad/tm-op/mut.py NAVN FIL OLD NEW CMD` (en forekomst,
  gendanner selv; "MATCH COUNT 2" = vælg mere kontekst).

## Håndbold-VM del 1: sportsprofil + IHF-parser (PR #240, 1/11 2026)

- **Facit "genereret af den gamle kode" kan efterprøves, ikke bare tros.**
  `functions-platform/testdata/sportprofil-golden.json` blev genskabt byte-identisk
  ved `git archive 62e20aa` (før profilen) + kopi af `scripts/sportprofil-golden.mjs`
  og `scripts/lib/sportprofilGolden.mjs` ind + `npx vite-node` — `diff` tom. JSON'en
  er kun rørt i 07ebcb6 (aldrig regenereret siden). Gør det samme ved næste "golden".
- **En fjernet `min` på ÉT af tre `fairOdds`-kald overlevede (`DRAW`).** Gulvet binder
  aldrig på X (fair ≈ 3,3), så hverken prøvesport (gulv 1,01) eller ude-/hjemme-
  favorit-testene kunne se det. Kun et gulv OVER X's fair pris (oddsMin 5) viser det.
  Mønster: ét-kald-pr.-udfald kræver et input, hvor HVERT udfald rammer gulvet.
- **`elo: { ...ELO }` → `elo: ELO` overlevede**: profilen frøs så konstanten selv. Bind
  kopien (`not.toBe(ELO)`, `Object.isFrozen(ELO) === false`).
- **Refaktor-gren uden test: `game ? game.teams : null`** (spil-dokumentet findes ikke)
  overlevede — ingen test kaldte `recomputeSeasonElo` på et manglende dokument. Når en
  `x ? x.felt : null`-gren er ny, så kald funktionen med dokumentet væk.
- **Fraværs-assertion med fremtidigt produktnavn.** `{ sport: 'haandbold' }` blev brugt
  som "ukendt sport → fodbold" i fire testfiler; i delopgave 4 bliver navnet kendt, og
  fire steder går røde af en forkert grund. Brug et navn, der aldrig bliver en sport
  ('curling'). `Object.keys(SPORT_PROFILER) === ['fodbold']` er den ene, bevidste vender.
- **Script uden tests: bevogt LEDNINGEN som tekst.** `seed-football.mjs` kan ikke køres;
  `seedKampe` var testet, men ledningen ind i scriptet ikke (en direkte `buildMatches`
  overlevede). Tekst-vagt i `scripts/lib/seedKampe.test.mjs` (kommentarer filtreret fra).
  Brug `resolve(dirname(fileURLToPath(import.meta.url)), …)` — `new URL(…, import.meta.url)`
  er ikke en file-URL i jsdom-miljøet.
- **ihfParse: overlevere ved regex-løsning, ikke ved logik.** Tidsregex `2[0-4]` og
  `[0-5]\d?`, score `{1,5}` på én side, `<br/>`-variant, `&AMP;`, ukendt entitet slugt,
  `fromCodePoint`→`fromCharCode`, `.replace(/\s+/)` fjernet, score-felt uden id-binding,
  tom hal, `tjekEfter60` der ignorerer 1. forlængelse (`plus(efter60, p.ot2)`): alle
  overlevede 77 grønne tests og er dræbt af ni nye. Test hver SIDE af en to-sidet
  regex/sum for sig (h/u, ot1/ot2) og både grænse og én-over-grænsen.
- **Ækvivalente mutanter (jag dem ikke):** `tjekEfter60` 2. check uden `efter60` (efter
  første check er `efter60` lige, så den ændrer intet); `|| null` i `sted()` (efter
  `rens`/trim kan ' / ' hverken stå først eller sidst); `.slice(0,3)` på holdkortet;
  `/^\d{1,3}$/` på perioder (sum-vagten fanger NaN); `typeof html` i `kraevSide`.
- Kendt hul, ikke rettet: `fairOdds(p, null/NaN)` — `Math.max(null, x)` fjerner gulvet,
  `NaN` giver NaN-odds. Uopnåeligt før en profil med slåfejl i `odds.min` (delopgave 4);
  profilen bør valideres, når håndbold registreres.
- Mutationsværktøj: `scratchpad/tm-hb1/mut.py <specs.json>` (en forekomst pr. spec,
  gendanner selv, rapporterer DRAEBT/OVERLEVER; anker-antal ≠ 1 giver FEJL-anker).

### PR #240, runde 2 (205fa54): ~255 mutanter, 44 overlevede (heraf 5 fejlkørt mod forkert suite), 12 reelle — nu dræbt

- **En parameter, der kun er bevist som TEKST/gennemløb, men aldrig ændrer et testet svar, kan
  droppes.** `omprisFraKnap(…, nowMs, …)`: `nowMs` → `0` overlevede 238+146 tests, fordi
  `GOLDEN_NU_MS` ligger FØR første kickoff (ingen kamp er låst) og spillede kampe aldrig ompriser.
  Fixturets "nu" skal ligge MIDT i de ikke-spillede kampe (`ikkeSpillede[20].kickoff`), ellers
  er låse-vagten usynlig. Tjek ved enhver `nowMs`/`Date.now()`-gennemstilling: findes en låst
  kamp i fixturet, og er den fraværende i svaret?
- **Kørte index.js-mutanter mod FORKERT suite**: `cwd: '.'` + `vitest run gameScoring.test.js`
  kører ROD-vitest (49 tests, ikke functions-platform) og melder OVERLEVER. Sæt `cwd` til
  `functions-platform` for alt, der testes dér — og læs testantallet i resultatlinjen.
- **Fejlbeskeder pinnet med `toThrow(/ét-ord/)`**: sport og rå værdi kunne droppes ud af
  `oddsParametre`-fejlen i begge spejle. Pin hele strengen på mindst ét input pr. gren.
- **Rød/grøn-klasse pr. STI**: `kind:'err'` → `'ok'` overlevede på Ompris-SKRIVESTIEN, fordi
  rød-assertionen kun stod på tør-kørsels-stien (to `setPrisMsg(err)`-kald, to tests).
- **`indexOf(slut, start)` → `indexOf(slut)` i `indhold`** overlevede: ingen fixture har et
  `</p>`/`</div>` FØR ankeret. Kost: hal tavst null/null. Indsæt et lukke-tag før ankeret.
- **`if (x == null) fejl(…)` uden test af den gren = TypeError i stedet for IhfStrukturFejl.**
  Kræver et holdfelt uden `</div>` — men så skal kampblokken stadig lukke (sæt `</div></div>` ind
  andetsteds), ellers kastes "lukkes aldrig" først. Samme for `!lokal || !gmt`: test HVER side.
- **Default-parameter `= {}` + TypeError**: `toThrow(TypeError)` fanger også "Cannot destructure".
  Pin beskeden.
- **Ækvivalente (jag ikke):** `dybde += ±1` omvendt og `dybde <= 0` i divElement (symmetri);
  `j + 2` efter `-->`; `forbi` → `html.length` ved uafsluttet script; `toLowerCase()` på
  `<SCRIPT`; `.slice(0,3)` hold; `KORT_TEKST` y→g; `!m ||` i periode; split-regex→streng;
  `dryRun: dryRun === true` (boolean); `oddsMin: profil.odds.min` for `min`; `'fodbold'` for
  `profil.sport` i advarslen (profilen ER fodbold); `snap.exists ? snap.data() : null`.
- **Åbne (accept-mere/hård-retning, ikke rettet):** `/i` på canonical-regexerne, trailing `/` i
  `kampIdAf`, `\b` på `<script`/`</script`/`<div`/`datetime=`, `team-matches/` uden `/`.
  De gør parseren strengere eller giver en højlydt fejl, aldrig tavse data.
- Værktøj: `scratchpad/tm-hb1-r2/mut.py <specs.json>` (cwd er vigtig, se ovenfor).

## Håndbold-VM del 2: D5 fasekalender + D7 facit i hånden (680755b, nov. 2026)

Harness: 5 mutationssæt (ca. 270 mutanter) kørt med et lille python-script, der
erstatter en streng, kører vitest og gendanner med `git checkout -- fil`.
Server-suiten (`npx vitest run --silent` i functions-platform) tager 7 s, så
hundrede mutanter koster ca. 12 min; klient-suiten 135 s, så kør kun den berørte
testfil pr. mutant og genkør overlevere bredt. Næsten alt blev dræbt (bindingen,
faser, facit, synk, aftryk, flade); de overlevende er mønstre værd at kende:

- **Duplikeret `toMillis`-fallback i en NY helper arver ikke naboens dækning.**
  `driftlog.strandetBesked` kopierede `typeof k.toMillis === 'function' ? … : new Date(k)`
  fra `superligaSync.strandedMatches` (dér testet). Fjern toMillis-grenen i
  kopien: alt grønt, for alle tests bruger `new Date(...)`. En ægte Firestore
  Timestamp giver `new Date(ts).getTime() === NaN` (verificeret med
  firebase-admin) og alarmen ville påstå «intet læseligt kickoff» for HVER
  strandet kamp. Tjek: bruger fixturet et objekt med `toMillis()`, ikke kun Date?
- **`if (c1 === c0) continue;` i `pointPrognose` kan fjernes.** Intet fixture har
  en spiller uden tip på kampen, hvis combi IKKE flytter sig; uden vagten tælles
  han med i `senere.spillere`. Fixture med kun flyttende spillere måler ikke
  «kun dem der flytter».
- **`tilHttpsFejl`s KODER-sæt: `failed-precondition` kan fjernes.** Kun
  invalid-argument er testet gennem oversætteren; mister man den, bliver «Kampen
  er ændret siden tør-kørslen» til et blankt «internal» i fladen.
- **Ledningen i index.js er kun halvt bevogtet.** Tekst-tests dækker requireAdmin,
  dryRunFraKald, uid og placeringen af facit-vagten, men ikke `skriv:`-callbacken
  (`skrivDriftStatus`) og ikke `naesteForventetFoerMs` til facitVagtUdenSynk.
  Begge kan neutraliseres (`async () => {}` / `() => null`): vagten kører, men
  kortet skrives aldrig eller bliver aldrig rødt af stilhed. Regel «kan ikke
  fejle tavst» er dermed ubevist i selve rørføringen. Samme for `timeoutSeconds`
  (120 → 10) og for `alle.filter(!netopRettet)` i strandede-stien.
- **Klient: svar-grene med to betingelser testes kun med den ene.**
  `res.data?.dryRun === false && res.data?.skrevet === true`: begge halvdele kan
  droppes, for testen sender kun {dryRun:true, skrevet:false}. Mangler
  {dryRun:false, skrevet:false} → «Serveren skrev INTET».
- **Prop-ledning mellem forælder og barn testet kun i barnet.**
  `GameScheduleTab` sender `harSynk={harResultatSynk(game)}`; hardkodes den til
  true, er alt grønt, fordi ManuelFacit.test sætter propen selv. Resultat: spillet
  UDEN synk (håndbold) ville få knappen «Lad synken overtage igen».
- **Equivalente mutanter, ikke huller:** `snap.exists ? snap.data() : null`
  (erManuelFacit er null-sikker), `IN_MAKS` (runde har aldrig >30 kampe),
  `Math.min` vs `max` på rundens første kickoff (én runde = én dag), `aendredeTips`
  (feltet læses af ingen).
- **Binding D5×D7 holdt:** alle ca. 140 mutanter i erKnockout/faser/facit, server
  og spejl, blev røde; paritetsløkken i facit.test.js/faser.test.js dræber
  src-spejlmutanter alene.

### Opfølgning på del 2 (31935e5): 59 mutanter, alle forrige overlevere lukket

- Alle 12 overlevere fra 680755b er nu røde (toMillis i driftlog + strandedMatches,
  `continue`-vagten, KODER, index.js `skriv`/frist/timeout/netopRettet,
  `skrevet`-tjekket, `harSynk`-ledningen). Nye grene (harResultatSynk-gaten,
  ental, «Dag»/«dagens») dræbt pr. gren, inkl. ugyldig kalender (`Array.isArray(faser)`
  i stedet for `harFaseKalender`).
- Tilbageværende overlevere (mindre): `res.data?.dryRun === false` kan droppes fra
  skrevet-tjekket (ingen test sender {dryRun:true, skrevet:true}); `c1===c0 && c0===0`
  (ingen spiller med uændret IKKE-NUL combi); `superligaSync.kickoffMs`s toMillis-gren
  (linje 49, bruges af live-vindue/puljelås) er uden Timestamp-fixture.
- index.js-ledningen bevogtes kun af REGEX over kildeteksten: den fanger fjernelse/
  ændring af de nævnte tokens, ikke adfærd (sweep'ets netopRettet-fradrag køres aldrig).
  Det er husets accepterede niveau for index.js, men husk det ved næste ledningsmutant.
- Harness: `scratchpad/tm-del2/mut.py [id…]` (kører mod worktree, gendanner pr. mutant).

## Håndbold-VM del 3 / D12: tekster gatet på evner (bb9758a, nov. 2026)

270 mutationer (harness: scratchpad `tm-del3-D12/`), 260 dræbt, 47 overlevede, de fleste smånit. Mønstre:

- **En ordbogs-tabel (`ORDENE_LIGA`/`ORDENE_TURNERING`) er pinnet nøgle for nøgle af `faser.test.js`, men BRUGEN af hver nøgle i en komponent er det ikke.** Hardkodes `o.iRunden` til «i runden» i `GameStandings.jsx` (title, aria-label, «Stregen – …»-linjen), overlever det — fixturet har ingen række med `rundePoint == null`, og title/aria-label ligger ikke i `textContent`. Tjek næste gang en tekst gøres til en variabel: findes en assertion på ATTRIBUTTEN (title/aria-label), og et fixture der når grenen?
- **Kun den ene side af en gate pinnet.** `FootballTip.jsx` combi-kortets `harFaseKalender ? 'Dagens bonus' : 'Runde-bonus'`: turnering-siden har en test, Superligaens «Runde-bonus» har INGEN (mutation: altid «Dagens bonus» giver grøn suite). Samme for `ChancePanel` «Tip mindst én kamp {iRunden} først» (liga testet, turnering ikke) og `inviteTemplate.js` turneringstekster (`bonus`, `puljeTitel`, `puljeStart`, `facitTekst`, `kort1Alt`): testfixturet er en turnering UDEN pulje, så den mail, der rent faktisk skal sendes (turnering + pulje), er ikke pinnet.
- **Flere led i en sum, ét fixture med nuller.** `HoldSide.jsx` V-U-T (`hu.hjemme.v + hu.ude.v` osv.): alle tre led kan droppes ét ad gangen med grøn suite — testen bruger én kamp (0-1-0), så ingen af leddene har en værdi at miste.
- **Gate uden fraværs-assertion.** `FootballHelp.jsx` `{loftHistorie && …Premier League … 187}` kan sættes til `true` uden rød: forbudt-listen nævner andre PL-ord, ikke dette afsnits.
- **Fastfrosset fejl i samme PR som rettelsen.** bb9758a gatede «puljen tæller ikke» på `game.pulje` to steder, men `GameStandings.jsx:818` («…, uden puljen») er ugatet, og `GameStandings.test.jsx` (HB-fixturet uden pulje) asserterer eksplicit teksten. Søg efter ALLE steder med samme formulering, ikke kun dem, rettelsen kom forbi.
- **Callable-wiring uden test.** `functions-platform/index.js` har ingen testfil: `puljeRykMail({game, konfig, deadlineTxt, …})` kan miste `game` (så en turnering får «sæsonens») uden at noget bliver rødt. Udtræk til en ren funktion er kun halvdelen; kaldestedet er den anden.
- **Paritetsscript mod den gamle kode virker:** jeg kørte den gamle inline-mailskabelon (hentet fra base-commit) mod `puljeRykMail` — byte-identisk for SL/PL, med og uden deadline. Gør det for hver «uændret byte for byte»-påstand, hvor testens egen `gammel()` kunne være en kopi med samme fejl.

- **Highlightly/kvote-vagt (f3f0863, 2026-12-03): 27 af ~120 mutanter overlevede.** Mønstre: (1) et symmetrisk fixture skjuler byt-fejl — flip-testen brugte 30-30, så "mål ikke byttet i den vendte udsendelse" overlevede; brug ULIGE tal. (2) Kun én retning testet af en retningsbundet gate (kun r15-esp-den, aldrig den-esp). (3) Valgfri parameter (fetchForSpil {manuel}) sendt videre uden test af at flaget når vagten. (4) catch-and-warn rundt om skrivning ("svaret er betalt") uden test af at fejlen sluges. (5) Fraværs-assertion manglede for ikke-kvote-spil i "Intet manglede". (6) FieldValue.delete-gren i `...(cond ? {slut: delete} : {})` kan fjernes helt hvis fakeDb ikke assertér sentinel — fakeDb i highlightly.test.js giver "__del". Tip: mutationsharness med linjeformat (navn@@fil@@old@@new) — sandboxen afviser heredocs med apostrof/backtick/JSON-braces; brug placeholders SQ/BT/DL/NL.

- **Ny hjælper i en kerne (fx `sammeMaal`) kan have NUL direkte tests, mens
  hele ehf-suiten er grøn.** Kampur/sidste-mål (3524bf4): 9 mutanter af
  `sammeMaal` (hvert felt, null/undefined) overlevede, fordi kernetestene kun
  varierede ÉT felt (navn). Kør mutanterne mod ALLE test-filer, der rammer
  kernen (`superligaSync.test.js`, `highlightly.test.js`), ikke kun den nye —
  to "overlevere" var dræbt dér. Mønster: ændringsdetektion `a===b && c===d`
  skal have én test pr. led, hvor KUN det led afviger. Gate-note i klienten
  (`kampurNote`): test også kilden UDEN nøglen i pausen (SL) og status afbrudt.

- **Rapport-scripts: en test på overskriftens ANTAL beviser ikke, at fundene
  printes.** `formaterRapport` (scripts/lib/scanNavne.mjs, 3bc1ac5): alle
  detaljelinjer for b, b', c, d og e kunne fjernes med 34/34 grønne — ejeren
  ville se "(e): 1" uden at vide hvem. Samme sted: (f) over flere spil var
  utestet (kun `spil[0]` i fixtures), og (e) kun med byte-ens navne, så
  nøgle-sammenligningen var ubevist. Tjek næste gang: assertér på selve
  fundlinjen; fixtures med to spil og med navne, der kun er ens efter folden.
  Workflow-tests: tjek også secret-navn og `continue-on-error`/`|| true`.
- **Opfølgning 0d86713 (scan-navne):** alle forrige overlevere lukket (42/49 nye
  mutanter døde). Rest-mønster: vejledende linjer (handlingstekst pr. kategori)
  og negativ-siden af en betinget note asserteres sjældent; en markering
  (`HAR FORLADT`) testet på (f)-linjen, men ikke på (e)-linjen — samme tekst to
  steder kræver to assertions.

- **En OR-kæde af reservations-/afvisningsregler skjuler den sidste gren, når
  alle fixtures også rammes af en tidligere** (spilNavn.js `reserveretPrOrd`,
  PR-B f52a37d): hele linjen «ord runde… + ord bot…» kunne slettes (og
  `startsWith` → `===`) med 2258 + 2629 grønne, fordi «Runde Botilda»/«Runde-Bot»
  fanges af `hel.includes('rundebot')`. Næste gang: kræv pr. gren et fixture,
  KUN den gren rammer (her «Botilda fra Runden», «Rundens Botilda»).

- **Regex med `/g` i en fold/rens er ubevist, når alle fixtures har tegnet én
  gang** (PR-B fa620b4, `reserveretPrOrd` ø→o): `/ø/g` → `/ø/` overlevede.
  Fixture med to forekomster: «Øst-Rundebøtten». Kør også baseline for
  rules-emulatoren, før røde rules-mutanter tælles som dræbt.

- **Injicerbar afhængighed (`opts.afregn || (async () => …)`), hvor alle
  succes-tests injicerer.** Standard-vejen (den produktionen kører) var kun
  testet på FEJL (kaster/plan-nej): `return settlePuljeBets(...)` → `return plan`
  overlevede begge suiter — spillet stemples `puljeAfregnetAt` uden at nogen får
  point (PL-foråret PR1, `superligaSync.afregnVedKomplet`, 27/12 2026). Tjek:
  findes der en SUCCES-test uden injektion, der asserterer de skrevne point?
- **Tidsbomber:** kør suiten med forskudt `Date` (lille setupFile i egen
  worktree, fx +6 mdr.) når en ændring bærer datoer tæt på i dag.
- **Opfølgning 0f1d29a (PL-foråret):** standard-vejen fik en succes-test, men
  uden bets i fixturet: `matches = []` i `afregnVedKomplet` overlever, og så
  nulstilles combi-bonussen ved afregningen (0 i stedet for 4, bevist med
  midlertidig test). En test af en afregning skal have bets, så totalens ØVRIGE
  led (combi) har noget at miste — ikke kun pulje-pointene.

- **Et stempel/flag, der er gaten for genforsøg, skal have en test, hvor
  SKRIVNINGEN fejler** (PL-forår PR2, 15fc82b): `puljeAfregnetAt` kunne flyttes
  op foran `batch.commit()`/`recalcPlayerTotal` med grøn suite. "Fejl dér
  stempler intet" fejlede allerede i LÆSNINGEN, og "plan siger nej" rammer før
  begge. Fælde i egen mutation: flyttes stemplet ind i `if (tip.length)`, dræbes
  den af "uden tip"-testen, ikke af rækkefølgen. Flyt den UDEN for blokken.
- **Fejlgrenen i en admin-knap testes sjældent** (samme PR): `skrevet.fejl`
  ikke-tom blev aldrig kørt gennem `kopierLigaerCore` eller fladen, så alarmen
  kunne lukkes trods fejl, og delvis fejl kunne vises grønt. Muter altid
  `if (!fejl.length)` og `fejl.length ? 'err' : 'ok'`.

- **«Husker, hvem der er meldt ind» testet kun for den vej, maskineriet selv
  skriver** (PL-forår PR2, a644f84, `ligaKopier.tilbudt`): alle 'har forladt'-
  tests lod kopien melde hende ind først. Ind via LIGAKODEN (redeem) eller admins
  «Meld ind» skriver ikke `tilbudt` -> forlader hun, melder knappen hende ind
  igen (bevist med probe). Næste gang: ved en «aldrig igen»-hukommelse, prøv
  HVER indgangsvej til samme tilstand, ikke kun den, der skriver hukommelsen.

- **Kildetekst-test af trigger-rørføring i index.js** (PL-forår PR2, 8b3e70c):
  kaldet var bundet ordret, men den FORANSTÅENDE tidlige return
  (`added.length === 0 && removed.length === 0`) ikke — `added.length === 0`
  overlevede og slår hele «husk afgangen» (og leagueIds-oprydningen) ihjel. Et
  udkommenteret kald overlever også `toContain`. Næste gang: muter gaten FØR
  kaldet og prøv `//` foran linjen.

- **Delt kort sat ind på en NY flade** (LigaKopiKort i GameRow, fd2032f): kun
  tør-kørslen testet dér — fjernet `onSkrevet` overlevede (TypeError EFTER den
  våde skrivning, knappen hænger). Og testnavnet «i forårets række» bandt ikke
  til rækken: kortet flyttet under listen overlevede. Næste gang: kør våd vej
  pr. flade, og assertér med rækkens element, ikke `screen`.

- **To knapper bag samme vagt: testen rammer kun den ene.** `LigaKopiKort`
  (commit be88708): `somVist`/kontraktvagten er bevist for hovedknappen, men
  `kunAlarmer = !!plan && …` overlevede — alle «forældet plan»/«gammel
  server»-fixtures har `aabneAlarmer: 0`, så «Luk N alarmer» (samme våde
  kald, samme payload) kunne aldrig vises. Opdag: for hver gate på en
  skrivning, list ALLE knapper der kalder den, og kræv et fixture pr. knap,
  hvor den ville vises uden gaten.

## «A minus B»-modtagerkreds: fejl/indlæsning skal testes pr. kilde (20cda8b, 28/12)

- `ForgaengerInvitation.jsx`: `til.error` (spillets deltagere kan ikke læses) kunne
  fjernes af `fejl` med 163 grønne — så var B tom og ALLE i A blev inviteret.
  Kun A's fejl var testet, med `uids: []` (n=0 låser alligevel knappen: tom test).
  Samme for `fra.loading`. Næste gang: fejl/loading-test for HVER kilde, især den
  der TRÆKKES FRA, og med data i den anden, så knappen ellers ville være åben.
- Et ét-kliks «udfyld formularen» skal testes fra en SNAVSET formular:
  `setLeagueId('')` kunne fjernes grønt, fordi alle tests klikkede på en tom
  formular — med forvalgt liga ville mailen få liga-linket.

- **Liga for alle (commit 45c21f0, 2027-01): rørføringen i `index.js` og
  confirm-nej var udækket trods 39 byggermutationer.**
  `alleLigaVedTilmelding`-triggeren kunne kobles helt fra (`const out = null`),
  og callablens `dryRunFraKald` byttes til `=== true`, med functions-platform
  grøn. Ny trigger/callable: kræv en kilde-test i stil med `ligaKopi.test.js`
  («index.js — rørføringen»). Admin-kort med skriv-knap: mutér `if (!ok) return`
  — findes der en test med `confirm → false` for DET kort? Og en dobbelt vagt
  (plan + gentjek pr. bid) gør mutation af plan-grundlaget usynlig.

## Sweep'ets genlæsning efter facit (`medFriskeKampe`, commit 3d712fd, 2/1 2027)

- **Faken i `superligaSync.test.js` kaster på ethvert andet spil-id end
  `superliga2627`**, så ingen test dér kan bevise, at et `gameId` føres igennem
  for PL: `.doc(gameId || GAME_ID)` -> `.doc(GAME_ID)` overlevede 2444/2444.
  Ny funktion med `gameId`-argument: kræv ét kald med et ANDET spil-id.
- **Liste-argument testet med ét element**: kun-første (`.slice(0,1)`) overlevede.
- **Rækkefølge-pin på index.js binder ikke argumenterne**: `only: alle` ->
  `only: []` i xG- og detalje-kaldet overlevede, selv om pinnen nævner begge
  trin. Muter altid argumentet, ikke kun placeringen.

- **Fixture med fast «NU» i fremtiden + render med ægte ur = tidsindstillet test.**
  `DriftTab.test.jsx` (lokal-drift 7ea0b3c): `NU = 1_800_000_000_000` er 15/1 2027
  kl. 08 UTC; `dok()` satte frist NU+1 t, men `render()` bruger `Date.now()`.
  Grøn 2/1, rød 13 dage senere. Opdages: kør filen med
  `vi.spyOn(Date,'now').mockReturnValue(<en måned frem>)`. Regn altid et
  rundt epoch-tal om til en dato.
- **Ubetinget note på tværs af grupper overlever, når kun tilstedeværelsen
  asserteres** (samme fil: `{gruppe.ukendt && …}` → `{true && …}` grøn, selv
  om noten beder om at slette kort). Kræv fraværet i en kendt gruppe.
