# Arkitekt — genbrugskatalog

Konsultér FØR du grep'er. Hver post: hvad den løser, sti, og hvad man ellers
ville have bygget forfra.

## Scoring / rene beregninger
- `outcomePoints(pick, result, odds)` — `src/lib/superligaScoring.js` ⇄
  `functions-platform/superligaScoring.js`. 1X2-point af odds. Brug den frem for
  at genberegne "hvad var tippet værd".
- `puljeScore(pick, facitSet)` + `PULJE {POOL_SIZE, PER_TEAM, PERFECT_BONUS}` +
  `leagueTable(matches)` + `championshipTeams(matches, poolSize)` —
  `src/lib/superligaScoring.js:445-507`. "Vælg N hold, tæl rigtige, point pr.
  hold + perfekt-bonus" ER allerede bygget. Al multi-valg hold-tipning bør
  generalisere DETTE, ikke starte forfra.
- `scoreLeagueQuestion / leagueQuestionPointsByUid / lqSettled / lqPoints /
  LQ_TYPES ('text','yesno','number','team')` —
  `src/features/games/leagueQuestionScoring.js`. KUN klient-side (august 2026);
  intet spejl i `functions-platform/` endnu.
- `ligaPoint(perRound, startRunde, puljeBonus)` + `puljenTaeller()` +
  `PULJE_MAKS_STARTRUNDE = 3` — `src/lib/ligaPoint.js` ⇄
  `functions-platform/ligaPoint.js`. Liga-total når ligaen starter senere.
  MAGISK TAL: 3 er bundet til Superligaens `puljeLockAt` — et andet spils pulje
  med senere deadline rammer forkert.
- `buildRoundContext / combiBonus` — `functions-platform/pointOpdeling.js`
  (kuponvindue, combi). `gatedeKampe / startRundeFor` — `startGate.js`.

## Server-mekanik (functions-platform)
- `runGameRoundRecap(db, FieldValue, anthropic, gameId, round, {dryRun})` —
  `gameRecap.js:264`. Runde-Botten: fakta → prompt → ét opslag PR. LIGA på
  `games/{g}/leagues/{l}/messages` (uid:'runde-bot', system:true, round, text).
  Idempotens: `game.recappedRounds` (arrayUnion) + `game.aiRecaps === false`
  slår botten fra. `sanitizeName()` værner mod prompt-injection.
  `generateRecapText()` = Claude-kald med retry på 429/500/503/529.
- Tre indgange til botten: trigger (`recomputeGameMatch`, index.js:84, kalder
  ved `roundCompleted`), callable `generateGameRecapNow` (index.js:122,
  dryRun default TRUE), admin-flade `src/features/admin/GameRecapBotTab.jsx`.
  Mønsteret "automatik + manuel knap + forhåndsvisning" er skabelonen for alt
  nyt bot-maskineri.
- `hentSpoergsmaalStatus / byggSpoergsmaalStatus / tjekSvarStatusAdgang /
  erAabent(q, nowMs)` — `functions-platform/gameLeagues.js:107-220`. Læser svar
  via DETERMINISTISKE id'er `${qId}_${uid}` for ligaens NUVÆRENDE medlemmer
  (`db.getAll(..., {fieldMask: []})` = eksistens uden data). Genbrug det greb,
  når noget skal opgøres pr. liga-medlem uden at kunne komme til at røre
  fremmede eller tidligere medlemmer.
- `settlePuljeBets` — `functions-platform/gameScoring.js:379`. Self-guardet
  (alle kampe skal have mål), idempotent, kræver `game.pulje`, skriver
  `bonusPoints` på spilleren og genberegner totaler. BUG: `expectedPlayed =
  matches.length / 6` antager 12 hold — for 20-holds-ligaer rammer den officielle
  stilling aldrig, og der falder tilbage på `championshipTeams(matches)`.
- Driftstatus: `statusSamler / meldAlarm / skrivDriftStatus` —
  `driftlog.js` + `index.js:42`. Svaret på "må ikke kunne fejle tavst".
  Nye typer dukker op af sig selv i Admin → Driftstatus (DriftTab.jsx:138).
- Skemalagte kørsler i dag: `syncSuperligaResults` (hvert min. 12-23),
  `syncSuperligaSweep` ('25 2,13-23'), `syncGameKickoffs` ('10 6'),
  `gameTipReminders` ('0 9'). Ingen af dem er en naturlig ophængning for
  spørgsmåls-deadlines (for grov kadence / forkert ansvar).

## Flader
- `PointOpdeling.jsx` (+ `RUBRIKKER`) — én opdeling, flere flader. Tallene
  kommer FÆRDIGE fra serveren (`players/{uid}.opdeling`).
- `BreakdownTable.jsx` (Tour) — point brudt op i kilder.
- `MyTips.jsx` — kampe med tip, facit og point, runde for runde.
- `LeagueQuestions.jsx` + `useLeagueQuestions.js` — liga-spørgsmål: svar-input,
  status, facit, vindere. Hooket viser mønsteret "regler er ikke filtre":
  ét abonnement på egne svar, ét pr. gruppe af LUKKEDE spørgsmål, med
  `CLOCK_SKEW_MS = 60s` mod urforskel.
- `PuljeTip.jsx` — vælg N hold-flade med badges, deadline-badge, facit-visning.
- `BroadcastTab.jsx` — Send mail. Har ALLEREDE spil-scopede modtagere
  ("🎯 Indsæt deltagerne i {spil}", `useGamePlayerUids`) + invitations-skabelon.
  En ny "puljen er åben"-mail kræver ingen kode.
- `GameLeagues.jsx` liga-væg: system-/bot-beskeder renderes generisk (bærer selv
  navn+emoji) → et nyt bot-opslag kræver INGEN klientændring.
- Faner gates af DATA, ikke flag: `GAME_TABS[].kraever` i `src/pages/GamePage.jsx:32`
  ('pulje', 'standings'). Skriv feltet på spillet → fanen dukker op.

## Data/konfiguration
- `scripts/games.mjs` — spillenes definition (sync-provider, `pulje: {poolSize}`).
  `scripts/seed-payload.mjs:19` `ADMIN_OWNED = ['status','joinable']` (kun de to
  er admin-ejede; alt andet overskrives af seed = produktions-skrivning).
- PL-spillet er `pl2627-efteraar` (pulselive, competitionId 8, season 2026),
  180 kampe, INTET pulje-felt. Superligaen er `superliga2627`.
- Test-attrap for Firestore i server-tests: `makeDb()` i
  `functions-platform/gameRecap.test.js:136` (rammer navne på subcollections og
  kræver `{merge:true}`). Nye testfiler SKAL med i `vitest.config.js`-include.
- Rules-tests: `functions/rules.test.js` (emulator).

## Fælder set i praksis
- Rules `puljeBets` (firestore.rules:773-791) kræver `puljeLockAt != null` for
  at kunne SKRIVE, men `PuljeTip.jsx:91` viser "🟢 Åbent" når feltet mangler →
  åben flade, afvist skrivning. Sæt `pulje` og `puljeLockAt` i SAMME skrivning.
- `questions`-reglen (firestore.rules:979) tillader kun én vej: facit må rettes,
  aldrig nulstilles; deadline må kun rykkes FREM og aldrig fjernes — fordi
  "kortene må ikke kunne lukkes igen".

## Drift-synlighed (fundet ved opgave #47/#48, aug 2026)
- `statusSamler({type,gameId}) → .ok/.advarsel/.fejl/.skriv()` + `meldAlarm` +
  `loesDriftAlarmer` + `naesteKoerselFoerMs(now,{timer,minut,slaekMin})` —
  `functions-platform/driftlog.js`. `skrivDriftStatus(st, db, opts)` i
  `index.js:45` er try/catch-wrapperen (naesteForventetFoerMs må være en
  FUNKTION, så en kastende kadence-beregning ikke vælter kørslen).
  `kilde:'manuel'` rører IKKE koertAt/naesteForventetFoer.
- **`AlarmKort` (DriftTab.jsx:66-95) er GENERISK** — den renderer kun `besked`,
  `antal`, tidsstempler og `kraeverKvittering`. En NY alarm-type kræver INGEN
  klientændring. (Samme mønster som bot-opslag i GameLeagues.jsx.)
  `StatusKort` derimod kræver et `TYPE_NAVN`-opslag (DriftTab.jsx:18) —
  ellers vises den rå type-streng.
- `StatusKort` behandler `naesteForventetFoer == null` som "ikke forsinket"
  (DriftTab.jsx:34) → dét er vejen til at LUKKE et forældet kort uden at
  slette dokumentet (driftlog.js har ingen delete).
- DriftTab.jsx:141 viser ALLE driftlog-docs uden forventet kort. Følge:
  et efterladt dokument for et spil, der ikke længere forventes, står RØDT
  for evigt, hvis naesteForventetFoer ikke nulstilles.
- `harKickoffSynk(game)` / `KICKOFF_PROVIDERE` —
  `src/features/games/kickoffSync.js`. Klient-spejl af serverens providere
  MED hentKickoffs. Brugt af BÅDE DriftTab (kort) og GameScheduleTab (knap).
  Skabelonen for enhver "har dette spil evne X"-gate.
- **`!!game.sync?.provider` ER en sound gate for "har resultat-synk"**:
  `syncProviders.test.js:165` er en TOVEJS-tripwire (hvert games.mjs-spil med
  implementeret provider SKAL være i SYNCED_GAMES og omvendt), og
  `hentFaerdige` er obligatorisk i provider-kontrakten.
- **`syncSuperligaResultsNow` (index.js:643) findes og er deployet, men har
  NUL klient-kaldere** — grep `adminActions.js`. En knap er ren klient-ændring.
  `syncResultsCore` har INGEN dryRun; returnerer `{checked, updated, rettede}`.
- `game.paused` læses ÉT sted: `index.js:1074` (kun tip-påmindelser). Den er
  IKKE beslægtet med Tour-appens globale `config/automation.paused`
  (SettingsTab.jsx:305).
- **`firestore.rules:666` er `allow create, update: if isGlobalAdmin() &&
  gyldigtTeamStyles()` — INGEN affectedKeys-allowliste på games/{gameId}.**
  Et nyt admin-felt på spillet kræver derfor INGEN regel-ændring.
- Tre uenige prædikater for "dette spil har påmindelser":
  jobbet `index.js:1071-1075` (type football + status open|live + !paused),
  `GameReminderTab.jsx:24` (football + status!==finished),
  ingen i DriftTab. Kandidat til ét delt `forventerPaamindelser(game)`.
- `functions-platform/` har INGEN `index.test.js` — index.js er utestet og
  kan ikke unit-testes (firebase-admin). Al beslutningslogik skal derfor ud i
  et modul på `vitest.config.js`-include-listen; index.js må kun være rørføring
  (mønstret er `skalAfsloere` i leagueQuestionRecap.js).
- FÆLDE: `DriftTab.test.jsx:44` asserterer `getAllByText('afventer første
  kørsel').length === 4`, og fixture-spillene har INTET `type`-felt. Et nyt
  kort gated på `type==='football'` giver 0 kort OG grøn suite.

## Test-/CI-infrastruktur (fundet ved opgave #50, aug 2026)
- `playwright.config.js` — testDir `./e2e`, baseURL `localhost:4173`,
  webServer = `npm run build && npm run preview` (linje 20-25). INGEN
  VITE_PLATFORM_MODE, INGEN VITE_USE_EMULATORS → E2E er Tour-build,
  uautentificeret. Eneste testfil: `e2e/smoke.spec.js` (4 tests: redirect til
  /login, login-faner, opret-validering, 404).
- `.github/workflows/ci.yml` har FIRE jobs: frontend (76-105 = e2e),
  functions, rules (57-74 — har ALLEREDE Java 21 + firebase-tools +
  `firebase emulators:exec --only firestore … --project demo-vm2026`), e2e.
  Rules-jobbet er skabelonen for enhver emulator-baseret kørsel.
- Emulator-porte i `firebase.json`: auth 9099, firestore 8080, functions 5001,
  ui 4000, `singleProjectMode: true` → emulator-projekt-id SKAL matche
  VITE_FIREBASE_PROJECT_ID i buildets .env.
- FÆLDE: `scripts/seed-games.mjs:20` falder tilbage til projectId
  `'spil-89af9'`, når GCLOUD_PROJECT ikke er sat — selv i emulator-tilstand.
  Seeder man mod en emulator startet som `demo-vm2026`, lander data i et andet
  navnerum, og appen ser en TOM database uden fejl.
- `src/firebase.js:40-44` — `VITE_USE_EMULATORS==='true'` (BUILD-tid) forbinder
  auth/firestore/functions til localhost. Linje 24: App Check slås fra i samme
  tilstand. Der er ingen runtime-omskifter.
- Emulator-venlige seed-scripts, der kan GENBRUGES som de er:
  `seed-games.mjs`, `seed.mjs`, `seed-football.mjs`, `bootstrap-owner.mjs`
  (alle: `if (process.env.FIRESTORE_EMULATOR_HOST) …`). `buildMatches(fixtures,
  teams)` i `src/lib/superligaSeed.js:56` bygger kampe uden at skrive.
- `@playwright/test` 1.61.1 understøtter `storageState({ indexedDB: true })`
  (types.d.ts:9643-9649, dokumenteret netop til Firebase Auth) → én login i
  globalSetup kan genbruges. Uden flaget mistes sessionen: Firebase v10 gemmer
  i IndexedDB, ikke i localStorage/cookies.
- `npm run build` tager ~6-7 s (målt). Bygge-tid er IKKE argumentet mod E2E.
- `vite preview --outDir <dir>` findes → to builds (Tour/platform) kan serveres
  side om side på hver sin port fra hver sit outDir.
- 35 filer under `src/` logger `console.error` ved snapshot-fejl (fx
  `useGame.js`, `useStandings.js`) → en console-error-vagt i E2E kan gøre
  "tavs tom liste efter regel-afvisning" til en rød test.
- Gate-korrekthed ER allerede dækket i komponenttests:
  `GameScheduleTab.test.jsx:329-365` (synk-knap pr. provider),
  `MessagesPage.test.jsx:54-119` (platform-kontakter). E2E skal derfor dække
  NÅBARHED (kan fanen overhovedet nås, og er den ægte data-model i live),
  ikke gate-permutationer.

## Chancen ⚡ + skrivevejen for tips (fundet ved opgave #51, aug 2026)
- `CHANCE {MIN:1, MAX_ABS:8, CAP_FRACTION:0.15}` + `chanceMaxStake / canUseChance /
  isValidStake / settleChance` — `src/lib/superligaScoring.js:379-420` ⇄
  `functions-platform/superligaScoring.js:123-158` (+ `clampStake`, `scoreBet`).
  VIGTIGT: `scoreBet` kalder `clampStake(stake)` UDEN bank → 15 %-loftet er
  KUN klient-side. Kun MAX_ABS=8 håndhæves af serveren.
- `setBet()` i `src/features/games/betActions.js:44-73` er DEN ENESTE skriver af
  `chanceStake` (grep bekræftet). Doc-id = `uid_matchId` (`betId()`), og reglen
  binder id'et ved create (firestore.rules:876-882) — repoets faste idiom for
  "præcis én af slagsen": entydigt doc-id, ikke et tjek.
- Bets-reglen: firestore.rules:843-907 (read 862, create 876, update 899).
  Nævner IKKE chanceStake med ét ord. `writingPointsField()` (rules:83) er
  mønstret for "dette felt ejer serveren".
- Afregning: `recomputeGameMatchCore` (gameScoring.js:476) scorer ÉN kamps bets
  ad gangen → den kan ikke se spillerens andre bets i runden. Kun
  `recalcPlayerTotal` (gameScoring.js:246) og `opdelPoint`
  (pointOpdeling.js:299) ser hele bet-mængden. En dedup pr. runde i
  afregningen skal derfor ligge i opdelPoint — men den UDLEDER bevidst chance
  som (points − 1X2) og må ikke genberegne (pointOpdeling.js:288-292).
- `scripts/audit-double-chance.mjs` — LÆS-ONLY: finder dobbelt-Chancen pr.
  (uid, runde), viser hvornår hver blev skrevet ift. kickoff. Harnesset til
  ethvert "hvor tit sker det?"-spørgsmål om bets.
- `scripts/rescore-bets.mjs` — kører den ÆGTE `rescoreAllBets` med BACKUP +
  GENDAN + DRY_RUN. Enhver dataretning af bet-point skal gå denne vej.
  `rescoreGameBets`-callablen (index.js:299) har INGEN klient-kalder.
- **Mønsteret "rules kan ikke udtrykke det → serveren ejer skrivningen":**
  `redeemLeagueCodeCore(db, FieldValue, {...})` i `gameLeagues.js:43` +
  `LEAGUE_ERR`-tabellen (gameLeagues.js:25) + tynd `onCall` i index.js:687 +
  klient-wrapper `src/features/games/gameLeagueActions.js:81`. Eneste
  SPILLER-vendte callable i appen; alle andre httpsCallable er admin.
- Rules kan ikke query'e, men KAN `getAfter()` ét kendt dokument — vejen til at
  binde to dokumenter i én batch. Koster et opslag mod grænsen på 10 pr.
  enkeltdokument-skrivning; gets af SAMME sti tælles én gang (rules:741-747
  hviler allerede på den antagelse).
- FÆLDE: `createGameMatch` i `functions/rules.test.js:2002` sætter INTET
  `round`-felt. En regel med direkte `.data.round` fejler-lukket på alle
  eksisterende fixtures; `.get('round', null)` falder derimod ÅBEN.

## E2E mod emulatorer — efterprøvet (opgave #52, sep 2026)
Bekræfter og udvider afsnittet "Test-/CI-infrastruktur" ovenfor.
- `vite`s `loadEnv` (node_modules/vite/…/dep-BK3b2jBa.js:34922-34930): parsed
  `.env` skrives FØRST, derefter overskriver `process.env`-nøgler med samme
  prefix. → `VITE_USE_EMULATORS=true VITE_PLATFORM_MODE=true npx vite build
  --outDir dist-e2e` slår CI's `.env` (som sætter false). Bevist i praksis af
  ci.yml's `VITE_PLATFORM_MODE=true npm run build`.
- `vite.config.js:39` bruger `loadEnv(mode, cwd, '')` (TOM prefix) til
  branding-swappet — så også ikke-VITE-vars ses dér.
- Playwright 1.61.1: `storageState({ indexedDB: true })` bekræftet i
  `node_modules/playwright-core/types/types.d.ts:9643-9649`, med Firebase Auth
  nævnt eksplicit i doc-kommentaren.
- `scripts/lib/roller.mjs:27` — `{ m: /auth/i }` matcher ENHVER sti med "auth".
  En fil ved navn `e2e/…/auth.setup.js` udløser altså Security Reviewer af sig
  selv. MEN `.github/workflows/ci.yml` matcher INTET mønster i SIKKERHED —
  en CI-ændring, der håndterer hemmeligheder/emulatorer, slipper forbi vagten.
- Kæden for et autentificeret tip-flow (alle klient-skrivninger, INGEN
  callable → functions-emulator er unødvendig):
  signup `src/features/auth/useAuthActions.js:33-67` (skriver users/{uid} med
  status pending + userContacts/{uid}) → godkend `src/features/admin/UserRow.jsx:270-278`
  ("Godkend"-knap) → deltag `src/features/games/gameActions.js:62-73` (setDoc
  games/{id}/players/{uid}) → tip `src/features/games/betActions.js:57-73`
  (setDoc games/{id}/bets/{uid}_{matchId}).
- Render-betingelser værd at kende:
  `src/pages/GamePage.jsx:125` — `!isMember` viser "Deltag"-kortet i stedet for
  fanerne; `GAME_TABS` linje 35-54; `MyTips` renderes kun ved
  `tab==='mine' && game.type==='football'` (GamePage.jsx:161).
  `FootballTip.jsx:700` `const locked = isLocked(m, nowMs)`; knapperne
  `.pick` linje 1045-1058 med `disabled={locked || busy===m.id}` og labels
  1/X/2 (`OUTCOME_LABEL`, linje 43).
  `TipsHistorik.jsx:87` viser kun runder med `tippedCount > 0` → ét tip på en
  FREMTIDIG kamp er nok til at "Mine tips" viser runden.
  `GamesPage.jsx:65` `aria-label="Åbn spil: {navn}"`, `:116` "Deltag i {navn}".
  `LoginPage.jsx:113-114` h1 = "Vejleaa Tip" (platform) / "Tour de France Tip".
  Felter: `#login-email`, `#login-pw`, `#signup-name/-email/-pw`.
- Stilling KRÆVER en liga: `useGameStandings.js:61-63` spørger
  `where('leagueIds','array-contains-any', mine)` → uden liga-dokument og
  `leagueIds` på players er stillingen tom. Fixtures til stillings-E2E er
  derfor dyrere end til tip-E2E.
- `game.startRound`/`startAt` udeladt i en fixture ⇒ `startRundeFor`
  (src/lib/startGate.js:109-113) giver null ⇒ ingen gating. Sikkert i fixtures.
- `kickoff` SKAL være en Firestore `Timestamp` — reglen sammenligner
  `request.time < …data.kickoff` (firestore.rules:1012, 1050).

## Admin-gates, mail og logs (fundet ved MDR alarm-mail/adminlog, okt 2026)
- `requireAdmin(db, request)` — `functions-platform/index.js:1227`. KALDES 14
  gange (ikke 16): 158, 289, 297, 314, 342, 1245, 1326, 1373, 1440, 1462, 1494,
  1629, 1664, 1696. Returnerer kalderens users-data. Tjekker IKKE status.
  Admin-gates UDEN requireAdmin (inline rolle-tjek): syncGameKickoffsNow 919,
  kvitterDriftAlarm 949, syncSuperligaResultsNow 979, syncGameKampdetaljerNu
  1022; kun-owner inline: adminSendPasswordReset 1181; gate i kernen
  (gameLeagues.js:158 'not-admin'): adminHentLigaMedlemmer 1136,
  adminSaetLigaMedlem 1147. Liga-ejer-ELLER-admin: leagueQuestionRecapNow 210.
  → 21 admin-callables i alt. En "omkring alle requireAdmin"-plan glemmer 7.
- E-mails bor i `userContacts/{uid}.email`, ALDRIG på users (index.js:1685,
  rules userContacts). `emailByUidMap(db)` (mailer.js:68) læser HELE samlingen.
- `sendEmail(db, transporter, {to,subject,html,type})` (mailer.js:45) logger
  selv i `emailLog` → ny mail-type dukker op i Admin → Mail-log (EmailLogTab)
  uden klientændring. `broadcastHtml(body)` (mailer.js:61) = markdown + footer.
- `useEmailLog(max)` (src/features/admin/useEmailLog.js) = generisk "seneste N
  af en server-skrevet, admin-læst samling, orderBy createdAt desc". Skabelon
  for adminLog o.l. — navngiv tidsfeltet `createdAt`, så hooket kan deles.
- `firebase-functions` 7.3 har `onDocumentWrittenWithAuthContext`
  (event.authType/authId). AuthType i d.ts: service_account|api_key|system|
  unauthenticated|unknown — om en klient-skrivning giver authId=uid er
  UBEKRÆFTET; efterprøv før aktør vises.
- FÆLDE: `where('felt','==',null)` matcher IKKE dokumenter, hvor feltet
  mangler. Nyt null-felt på eksisterende docs → query på kendt felt + filtrér
  i kode (driftAlarmer: query loestAt==null, som fladen allerede gør).
- FÆLDE: en kvitteret alarm får ALDRIG loestAt — "genåbning" af en
  kvitteringsalarm sker via kvitteretAt→null (meldAlarm efter 6 t), ikke via
  loestAt. Al "ny igen?"-logik skal se på begge.
- Admin-klientskrivninger UDEN for callables (platform): users.status
  (adminActions.js:27,38), users.role (adminActions.js:230), spil-konfiguration
  i gameActions.js:92/130/171/215/244, kampfacit (rules:886 isGlobalAdmin).

## Liga-skala, regnskab og bagfyldning (fundet ved "opdeling pr. runde", okt 2026)
- Regnskabet ("🧮 Hvor kommer pointene fra?") er `OpdelingsTabel` i
  `GameStandings.jsx:120` på STILLING-fanen (GamePage.jsx:166-168) — IKKE
  Ligaer-fanen. Ligaer-fanen har sin egen tabel (`leagueRankingWithQuestions`,
  GameLeagues.jsx:160) uden rubrikker.
- Felter fra players-dok plukkes i `rankStandings` (gameStandings.js:12-42),
  IKKE i useGameStandings (den spreder bare d.data()). Nyt server-felt, der
  skal i fladen = én linje dér, ellers tavst "–" overalt.
- `ligaRanking` (gameStandings.js:86) giver rækker `klar`, `totalPoints`
  (ligaens), `spilTotal` (spillets). `klar` = harRundeVektor && vektorStemmer —
  den ENE vagt for "vektoren duer"; byg ikke en til ved siden af.
- Mønster for klient-only helper ved siden af et SPEJLET modul: læg den uden
  for spejlet (`rundeSejre.js:1-13`) og bind den med en test mod spejlet
  (`rundeSejre.test.js:128` "samme afgrænsning som ligaPoint").
- Spejl-paritet for pointOpdeling: `functions-platform/pointOpdeling.test.js:594`
  — `toEqual` på HELE opdelPoint-returobjektet over 17 tilfælde → et nyt felt i
  returværdien er automatisk paritetsdækket (men ikke mod symmetrisk drift).
  ligaPoint-paritet: `functions-platform/ligaPoint.test.js:25` (pr. funktion).
- Fake-db i `functions-platform/gameScoring.test.js:104-120` håndhæver
  mergeFields; `:530-581` er skabelonen for "en forsvundet nøgle forsvinder".
- BAGFYLDNING af et nyt players-felt = Admin → Spil-tidsplan "🔄 Genberegn
  point efter start-ændring" (GameScheduleTab.jsx:597-600, gate isFootball) →
  `recomputeGameScores` (index.js:298) → `recomputeAllPlayerTotals`
  (gameScoring.js:586). Ren aggregering, ingen trigger på players. Ikke
  rescore-bets (den genscorer bets). Produktionsskrivning → ejerens ja.
- Uden bagfyldning får KUN spillere med bet på den afgjorte kamp nye felter
  (`berorteUids`, gameScoring.js:524) — frafaldne spillere aldrig. Enhver
  "alle rækker skal have feltet"-gate er derfor en evig fallback.
- Læs-only "hvem mangler feltet / stemmer det": `scripts/lib/verificerTotaler.mjs`,
  kører i `rescore-bets.yml:98-104` (informativt ved DRY_RUN). Udvid den frem
  for at skrive et nyt audit-script.
- `detalje/opdeling` læses af liga-fæller (rules:849-890), men rummer kun
  {pick,points,chanceStake} for afgjort+begyndt — kan IKKE bære ligaens
  rubrikker (mangler combi, pulje, ulæselige kickoffs, gulv).
- Afrunding: ligaPoint summerer round1(perRunde[r]); rubrikker afrundet pr.
  runde ophober ±0,1/runde → overstiger `TAERSKEL 0,25` (PointOpdeling.jsx:39)
  over en sæson. Løs ved kilden (rest i én rubrik), ikke med større slæk.
- Tekster, der påstår "Chancen findes ikke pr. runde": Pokaler.jsx:25-31,
  GameStandings.jsx:597-599, FootballHelp.jsx:307-308 — bliver falske, så snart
  der findes et pr.-runde-felt for chance.

## Ny sport / ny kilde (fundet ved håndbold-VM-planen, nov 2026)
- `GAME_TYPE.FOOTBALL` ER typen "kampspil" (constants.js:110-113), ikke sporten.
  14 type-gates (GamePage.jsx:59,173-207; GameStandings.jsx:362; GameScheduleTab.jsx:178;
  GameReminderTab.jsx:26; GameRecapBotTab.jsx:17; useKlubFarver.js:44;
  TroejeOversigt.jsx:106; useSpilTema.js:54; spilEvner.js:116 ⇄ paamindelsesGate.js:23;
  index.js:1687). firestore.rules nævner IKKE type. En ny sport → genbrug typen og læg det
  sport-specifikke på en `sport`-akse, ikke en ny type.
- `outcomeProbabilities/outcomeOdds/updateElo` TAGER allerede {hfa,drawBase,drawDecay,k}
  (superligaScoring.js:261, 367, 431). Kaldere uden profil: superligaSeed.js:42,
  gameScoring.js:125+177, holdStatistik.js:602, FootballHelp.jsx:472-489.
- `ODDS.MIN=1.1` binder KUN ikke, fordi DRAW_BASE 0,305 lægger loftet over p på 0,896
  (kommentar :335-341). En sport med få uafgjorte → gulvet binder → +EV på favoritter.
- Pulselive-skabelonen for et eksternt id: dokument-id `r{runde}-{id}`, `resolveDocs`
  på suffiks (syncProviders.js:625-638). Robust mod holdnavne og flyttede kampe.
- `hentStandings → []` er sikkert: syncStandingsCore skriver intet (superligaSync.js:383),
  og Tabel-fanen skjuler sig (kraever:'standings').
- FÆLDE: `settlePuljeBets` "complete = alle kampe har mål" (gameScoring.js:399-403) kaldes
  ved HVER afregning (:578). Ved fasevis seeding (kampe oprettes først, når holdene kendes)
  er hver fase "komplet" → puljen afregnes for tidligt.
- FÆLDE: deploy-platform.yml:209 vælger holdfil med `[ SPIL = pl2627-efteraar ] && PL ||
  superliga` → et nyt spil får Superligaens hold.
- Strandede-alarm løber KUN over SYNCED_GAMES (index.js:605-675) → et spil uden
  implementeret provider har INGEN alarm for manglende facit.
- INGEN manuel facit-flade på platformen. Rules tillader admin at skrive hele
  kamp-dokumentet (firestore.rules:907-911). admin-guide.md:249-251 og
  strandetBesked (driftlog.js:287) lover alligevel en hånd-vej. Guiden siger, at et
  fjernet facit ikke nulstiller point, og index.js:128-131 siger det modsatte.
- `buildMatch` fryser odds af SEED-Elo, ikke eloCurrent → kampe seedet midt i en
  turnering skal omprises ("💰 Ompris kampene", GameScheduleTab.jsx:616).
- `seedPayload` skriver ALLE GAMES-felter ud på dokumentet (seed-payload.mjs:31) →
  script-only konfiguration må ikke stå på GAMES-posterne.
- VM-appen (/home/user/VM): knockout.js (bracket af stillinger), MatchResultForm.jsx
  (facit + advance), MATCH_STATUS.PENDING_TEAMS = pladsholder-model. Platformen har
  ingen pladsholder-model. Fasevis seeding kræver nul klientændring.
- Rolle-prognose pr. delopgave: importér `paakraevedeRoller` fra
  `scripts/lib/roller.mjs` og kald den på den FORVENTEDE filliste (ren funktion, intet
  I/O). Den melder IKKE Spilfører for et nyt modulnavn uden mønster (fx `faseKampe.js`).
  Følg listen, men sig det.
- `seed-football.mjs:315` skriver `teams` + `eloCurrent` ubetinget → seeding midt i en
  sæson nulstiller den levende Elo. Nyt maskineri, der opretter kampe, skal bruge
  `ref.create()` og må ikke røre spil-dokumentet.
- `FootballTip.jsx:513` tælleren er "Runde {idx} af {sidste OPRETTEDE runde}", og
  `gameRecap.js:342` nextRound kommer af eksisterende kampe → begge lyver, når kampe
  oprettes fasevis. En kalender på spillet (`game.faser`) er kilden.
- `PuljeTip.jsx:31-36` `alleSpillet` er klient-spejlet af serverens self-guard
  (gameScoring.js:399-403). En ændring skal ske i begge ender.

## Fasekalender og D9 (fundet ved "én tipdag pr. knockoutfase", nov 2026)
- `faseKalenderFejl` (src/lib/faser.js:72 ⇄ functions-platform/faser.js) er en NEDRE grænse
  (næste start ≥ forrige start + antal runder). En fase med én runde over flere datoer BESTÅR i dag.
  Det, der antager runde = dato, er D9: `dagDato`/`rundeForDato`/`dagAaben` (faseKampe.js:157-211).
- FASE_NOEGLER afviser ukendte nøgler → et NYT felt på `faser` seedet før klient OG server kender det
  slår hele kalenderen ihjel (harFaseKalender false, forventerFaseKampe false, Drift-kortet forsvinder).
  Kode før data, altid. deploy-platform.yml kører hosting → seedGames → functions (i den rækkefølge).
- `faseFor().dage` = antal RUNDER, ikke datoer. `rundePuljeDato` (puljeFacit.js:352) bruger den som
  proxy for "flere datoer".
- `slut` er optaget: slutresultatet efter forlængelse på en kamp (src/lib/facit.js:157). Brug ikke
  navnet til andet.
- Gruppernes slutdatoer + QF-par for VM 2027 står i scripts/testdata/wiki-vm2027.wikitext
  (Main round :1664, Quarterfinals :2592). `byggProgram --fil … --skriv` regenererer deterministisk.
- Produktions-bundne tests (GAMES/program.json): games.test.mjs:308-311, faseKampe.test.js (spil()),
  facitVagt.test.js:403+, src/test/hvm2027Faser.js. TEST_FASER (src/test/faseKalender.js) er en
  bevidst afvigende testkalender — rør den ikke ved data-ændringer.
- `paakraevedeRoller` melder ikke Spilfører for en ren data-ændring i games.mjs, der ændrer mekanik
  (antal runder → Chancen/combi/rundesejre).

## Liga-kopien PL-forår (fundet ved "vælg hvilke ligaer", dec 2026)
- `ligaKopiPlan` (gameLeagues.js:497) = ALLE beslutninger; triggeren
  `ligaKopiVedTilmeldingCore` (:808) har INGEN egen logik — `kunUid`-filteret
  (:529-536) lader kun `opret`/`tilfoej` passere. En ny status i planen styrer
  derfor triggeren gratis.
- MARKØREN `games/{g}/ligaKopier/{kildeId}` er LÅSEN (batch.create :640) og
  "eksistens ⇒ kopieret" (:510-516). Læg ALDRIG andet state på den — et dok
  oprettet før kopien vælter låsen (kapløbsgren :656-674). Valg/metadata hører
  i en søster-samling (plan: `ligaKopiValg/{kildeId}`).
- Server-only samling = bare ingen `match` i games-blokken (firestore.rules:726);
  bevis i functions/rules.test.js:2774-2796 (spiller + admin-klient assertFails).
- `LigaKopiKort` (GameLeagueMembersTab.jsx:82) bruges OGSÅ i GameScheduleTab.jsx:1092
  med `onSkrevet={async () => {}}` — uden prop kaster `await onSkrevet()` og
  busy hænger. Kontraktvagt-mønstret `r.data?.dryRun !== true` (:94/:123) er
  skabelonen for "klient først"-udrulning af ny callable-input.
- Spillerløfter om kopien: ligaKopiTekst.js:24/:34 (GamePage:157, GameLeagues:369)
  + inviteTemplate.js:286. Runde-Botten lover bevidst intet (gameRecap.js:255).
- GameScheduleTab har INGEN spil-vælger — én GameRow pr. spil (:1111-1113).
  "Spil-tidsplan, X valgt" i docs er forkert; sig "i X's række".

## Send mail / invitationer (fundet ved "forårs-invitation", dec 2026)
- `sendBroadcastEmail` (functions-platform/index.js:1721-1802) returnerer `{success,sent,failed}` —
  INGEN `total`, men BroadcastTab.jsx:292 viser `${d.sent}/${d.total}` → "34/undefined" i prod.
  BroadcastTab.test.jsx:6 mocker et `total`, serveren ikke sender (mock opfinder kontrakt).
- Ingen timeoutSeconds på sendBroadcastEmail (:1722) — sekventiel SMTP, max 300 modtagere (:1745).
- Skabelonens gule blok (inviteTemplate.js:436-437) lover "opretter dig, godkender dig og melder dig
  ind i {liga}" — falsk for alt andet end et /tilmeld?kode-link. `invitationsFejl` (:139) godkender
  ENHVER sti under domænet → en ny link-art kræver server FØR klient (gammel server fejler ikke lukket).
- Ingen forhåndsvisning af skabelon-mails: `richEnabled` (BroadcastTab.jsx:198) kun for ren tekst.
- Spil-link uden kode: `/tilmeld` uden kode fejler (JoinPage.jsx:40). `/spil/:gameId` (App.jsx:69)
  → GamePage.jsx:138-165 "Deltag"-kort + ligaKopiDeltagTekst. ProtectedRoute husker IKKE mål →
  efter login lander man på HOME_PATH '/spil' (LoginPage.jsx:31-39), hvor "Åbne spil" kræver
  `joinable && status!==finished` (useGames.js:40).
- `useGamePlayerUids` (src/features/games/useGamePlayerUids.js) filtrerer forladt fra (:38) og
  starter med loading=false (:27) → første render = "0 deltagere, færdig". Eneste ægte forbruger:
  BroadcastTab. Test-mocks returnerer samme liste for alle gameId (BroadcastTab.test.jsx:34) —
  brug gameId-skelnende mock (BroadcastTabRegelbrev.test.jsx:29) til to-spils-logik.
- `emailOptOut` (users) = eneste mail-fravalg; respekteres af reminders.js:112 og gamePuljeStatus
  (index.js:2003), IKKE af broadcast. Intet afmeldingslink i nogen platform-mail.
- `emailLog` (rules :444, admin-læst) er den eksisterende "hvem fik hvad"-hukommelse; `logEmail`
  spreder entry (mailer.js:35) → meta-felter kræver kun at `sendEmail` sender dem videre.
- deploy-platform.yml: hosting (:143) ALTID før functions (:275) → "server først" = separate PR'er.

## Spil-lister og sortering (fundet ved "afsluttede for sig selv", jan 2027)
- `splitGames` (useGames.js:28) har TRE forbrugere, der læser `mine` MED afsluttede spil:
  GamesPage.jsx:133, DineSpilNavne.jsx:23 (profil-navne), HelpPage.jsx:88. Skift aldrig
  `mine`s betydning — byg en ny sektions-funktion oven på den.
- `order`-sortering i tre kopier: useGames.js:30, HelpPage.jsx:89-90, quiz.js:252 (id-tie-break).
- `useGames` query `orderBy('order')` (useGames.js:76) ⇒ ethvert synligt spil HAR `order`.
- Ingen pålidelig startdato på game-dok: startAt = tip-gate under afløsning (startGate.js:101),
  faser[0].start kun turneringer, første kickoff kræver matches (VM/Tour har ingen).
  `order` = oprettelsesrækkefølge; HVM(5)/Dame-EM(6) er omvendt af start (games.mjs:369).
- `MyGameCard` viderestiller selv til `ExternalGameCard` ved externalUrl (GamesPage.jsx:58).
- GamePage.jsx:138-165 viser "Deltag"-kort for ikke-medlemmer, også på et AFSLUTTET spil.
- GameScheduleTab `kildeNavn` (:1113) slår op i HELE games-listen — må ikke flyttes til en
  sektionsliste (forårets forgænger er afsluttet).
- En lukket `<details>` monterer stadig børnene i React → sparer ingen hentninger.

## Liga-regler og ejerløse ligaer (fundet ved "liga for alle", jan 2027)
- Spil-liga-reglerne (firestore.rules:1175-1240) giver en EJERLØS liga (`ownerUid:null`, `code:null`)
  præcis "kan forlades, kan ikke omdøbes/slettes/få spørgsmål" UDEN regelændring — men leave-grenen
  (:1230-1236) sammenligner ownerUid/code/name uændret: felterne SKAL findes (null), et manglende felt
  er en evalueringsfejl ⇒ ingen kan forlade. Skriv dem altid eksplicit.
- HUL: en aktiv deltager kan oprette en spil-liga med VILKÅRLIGT id (rules:1208-1215). Et fast
  system-id kræver `leagueId != '<id>'` i create — eller et tilfældigt id (kopiens valg, gameLeagues.js:464).
- Væg-moderation findes IKKE: rules:1278 (egen besked eller ejer), ingen admin-gren, og LeagueWall
  (GameLeagues.jsx:65-141) har ingen slet-knap. En liga uden ejer har ingen moderator.
- `buildContactLeagues` (src/features/comments/contactLeagues.js:12-27): "første delte liga vinder" →
  en liga, reglen afviser til DM, skal filtreres FØR mappet bygges, ellers taber en gyldig privat liga.
- `BroadcastTab.jsx:175-178` leagueOptions tager ALLE spil-ligaer med, også uden kode →
  `gameJoinLinkFor(gameId, null)`. Gate på `typeof code === 'string'`.
- `useGameStandings.js:44` `slice(0, 30)` på ligaer sorteret efter navn (useGameLeagues.js:46-49) →
  en vigtig liga kan skæres fra hos en med >30 ligaer.
- `applyMembershipDelta` (playerLeagues.js:41-84) er SEKVENTIEL pr. uid og skriver ALLE spillerens
  bets. En arrayUnion med mange uid'er = én trigger med N×B skrivninger → del i bidder.
- `huskKopiAfgangCore`-mønstret (gameLeagues.js:1056-1074, kaldt i syncPlayerLeagues index.js:309-314)
  er DEN generelle vej til "husk hvem der forlod liga X" — afgangen ser alle veje ud.
- `forladSpilCore` skriver `forladt` SIDST (forladSpil.js:111-114) efter ligarydning → en
  liga-trigger kan ikke skelne "forlod ligaen" fra "forlod spillet" ud fra players-dok.
- Tilbagevenden til et spil er en UPDATE (gameActions.js:73-75) → onDocumentCreated-triggere på
  players fyrer IKKE. GamePage.jsx:144 lover allerede "dine ligaer skal du melde dig ind i igen".
- Rules deployes sammen med hosting FØR functions (deploy-platform.yml:147 → :286); Tour-deploy
  (deploy.yml:84) deployer samme regelfil til tour-85928.
- `paakraevedeRoller` melder IKKE Spilfører for en server-diff, der ændrer synlighed (auto-indmelding
  i en liga i gameLeagues.js/index.js) — kun Security.
- `scripts/scan-liga-felter.mjs` + `scripts/lib/ligaFelter.mjs` = læs-only liga-scanner i begge
  projekter; udvid den til forudtjek før en regelændring på leagues.

## Sweep-løkken og kamplisten (fundet ved "ingen målscorere på Brighton 4-2", jan 2027)
- Sweep-løkken: functions-platform/index.js:710-968. `alle = allMatches()` (:725) læses FØR
  `syncResultsCore(only: alle)` (:728); efterfølgende læsere af `alle`: meldStrandede (:781,
  reddet via `netopRettet`-fradrag), syncXgCore (:834), sweepKampDetaljer (:876). Tabel (:749)
  og kvote (:799) læser IKKE `alle`. Kilde-fejl i syncResultsCore ⇒ intet skrevet ⇒ gammel liste
  er korrekt; derfor må allMatches IKKE flyttes ind i en helper, der kaster samlet.
- syncResultsCore skriver med FieldValue-sentinels (serverTimestamp, delete ×2-3,
  superligaSync.js:258-276) → en in-memory-fletning af "dokumentet efter facit" er en kopi af
  Firestore-merge-semantik. Genlæs i stedet (præcedens: efterFacitDetaljer, kampDetaljer.js:849-864).
- detaljerAf krydsvaliderer mod homeGoals/awayGoals (kampDetaljer.js:379ff) → en delvis
  facit-fletning giver 'uenig' ⇒ detaljerAfvistAt ⇒ 7 døgns karantæne (AFVIST_KARANTAENE_MS :210).
- Kilde-pins af sweep-kroppen: manuelFacit.test.js:622-660 (`krop('syncSuperligaSweep')`) —
  index.js' onSchedule-krop kan kun testes sådan. makeDb i superligaSync.test.js:17 har
  `doc(id)` UDEN get(); kampDetaljer.test.js:426 har get().
- FÆLDE: driftlog `skriv` bruger set(merge:true) med `tal` som map (driftlog.js:156-170) →
  Firestore DYB-fletter `tal`; nøgler fra tidligere kørsler (efterFacit/efterFacitAf) bliver
  stående. Læs aldrig et tal-felt som "fra denne kørsel".

## Facit-synk: minut vs. sweep (fundet ved "Brighton 4-2 uden detaljer", jan 2027)
- Minut-synk og sweep har IDENTISK facit-vej: begge `syncResultsCore` (superligaSync.js:167) →
  samme `provider.hentFaerdige`. Pulselive: filter `period==='fulltime'` + endelige scores
  (syncProviders.js:587-600). Eneste forskel er `only` (vindue vs. alle) og tidspunktet.
- pulselive v2/matches ligger bag CloudFront `max-age=5, stale-while-revalidate=120`
  (docs/PL_*.har; "age 9 | Hit" set) → første kald efter udløb får en FORÆLDET kopi.
  Minut-jobbet (ét kald/min) er typisk "første efter udløb"; sweep'et få sek. senere får den friske.
- Sweep-løkken (index.js:710-) kører HELE kroppen (facit, tabel, strandede, xG, detaljer) pr. spil
  før næste spil → PL-forår (3. i SYNCED_GAMES) rammes ~6 s efter minut-jobbet ved :25.
- Kickoff HH:30 London slutter ≈ HH+1:55 = :25 København = sweep-minuttet. Kapløbet er strukturelt.
- Sweep-advarslen "N facit, som minut-synken ikke nåede" (index.js:730-732) fyrer på ENHVER
  updated>0 — ingen skelnen mellem kapløb og død minut-synk. Advarsel mailes ikke (postbud.js:126,177).
- Vinder sweep'et, kører minut-jobbets efterFacitDetaljer (index.js:523-563) ALDRIG (næste minut er
  pending=0). `efterFacitDetaljer` (kampDetaljer.js:849) genlæser docs friskt — genbrugsgreb.
- FÆLDE: driftlog `tal` deep-merges (driftlog.js:170 set merge:true) → nøgler fra tidligere kørsler
  overlever (minut-kort med updated:0 OG efterFacitAf:1). DriftTab viser ikke tal, men probes lyver.
- Game-dok `liveHeartbeatAt` + `liveUr[{id,minut}]` (superligaSync.js:526-537) = sidste minut-kørsel,
  der så en kamp I GANG. Læs-only bevis for hvad minut-jobbet så.

## Drift-fladen og afsluttede spil (fundet ved "ryd op i Drift", jan 2027)
- Serveren kører sweep/kickoff/livemaal/minut for HELE SYNCED_GAMES uden statusgate
  (index.js:602, :710, :996). Kun reminder/facitvagt/fasekampe har statusgate, og de LUKKER
  deres kort med ok + naesteForventetFoer null (index.js:2129-2144, facitVagt.js:284-315),
  hvorefter fallback-løkken (DriftTab.jsx:268) viser lukke-kortet for evigt.
- minut/livemaal skrives kun ved aktivitet (index.js:487, :612). Et afsluttet spils SIDSTE
  dokument bliver aldrig overskrevet, så en gammel advarsel der bliver aldrig rask.
- "Forsinket" står inline i StatusKort (DriftTab.jsx:43) og er spejlet i postbud.js:121-131.
  Postbudet mailer fra driftlog direkte, så fladens filtre påvirker IKKE alarm-mailen.
- TYPE_NAVN-blokkens FORM er bundet af en regex i postbud.test.js:505. Ændr ikke formen.
- Læs driftlog i produktion uden at skrive: .github/workflows/probe-kamp.yml
  (scripts/probe-kamp.mjs:113) pr. spil-id.
- games.mjs `status` er kun oprettelsesstatus (ADMIN_OWNED, seed-payload.mjs:25). Produktionsstatus
  kan ikke læses af repoet, kun via probe eller ejeren.
- Grupperingsmønster aktive→afsluttede: GameScheduleTab.jsx:1135 (delAfsluttede, ét array).
