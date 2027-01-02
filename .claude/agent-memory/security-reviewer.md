# Security Reviewer — varig hukommelse

> **Loft: højst fem sag-afsnit.** Filen blev 2026-08-24 destilleret fra 18
> sag-afsnit (83 KB) ned til fem. Alt, der var værd at bære, ligger nu i de
> varige lister nedenfor — sag-afsnittene er kun til det, der stadig er ÅBENT
> eller bærer et PoC-mønster, der ikke kan koges ned til én linje.
> De tre lister `Angrebsveje der VIRKER`, `Angrebsveje der IKKE virker` og
> `Afprøvet og RENT` beskæres ALDRIG.

## PoC-opsætning der virker (genbrug den)

- **Repoets regeltests mod egen jar (2027-01-02):** `FIRESTORE_EMULATOR_HOST=127.0.0.1:8087
  RULES_FILE=<kopi> npx vitest run --config vitest.rules.config.js --silent` fra repo-roden — 321 på
  ~40 s; beviser at en foreslået regelrettelse ikke knækker suiten. Trigger uden functions-emulator:
  `fns.alleLigaVedTilmelding.run({params:{gameId,uid}, data:{data:()=>({uid})}})`.

- **Regel-plan-PoC med TO projekter (2027-01-02, liga for alle):** `@firebase/rules-unit-testing`
  via `createRequire('/home/user/tour/functions/package.json')`, ét script, kørt mod to jar'er
  (8085 = repoets regler, 8086 = python-patchet kopi med de foreslåede grene). Jar v1.19.8 ligger
  i ~/.cache/firebase/emulators. Start dem med `(java -jar … &)` i en FORGRUNDS-Bash (subshell),
  ikke run_in_background — ellers dør de, når baggrundsjobbet slutter. 41 checks på ~5 s.
  Script: scratchpad sec-alle/poc.mjs (seed pr. blok, `t(navn, forventet, fn)`).

- **Ægte Firestore-trigger uden functions-emulator (2026-12-27):** `const fns =
  require('/home/user/tour/functions-platform/index.js')` efter FIRESTORE_EMULATOR_HOST/GCLOUD_PROJECT,
  og `fns.syncPlayerLeagues.run({params:{gameId,leagueId}, data:{before:{data:()=>b}, after:{data:()=>a}}})`
  efter hver klientskrivning (læs before med Admin SDK før). Rørføringen i index.js køres så med.

- **Ægte callables + Admin SDK mod emulatoren HÆNGER IKKE med `NO_PROXY=127.0.0.1,localhost`**
  (2026-11-02): `cd functions-platform && FIRESTORE_EMULATOR_HOST=127.0.0.1:8085
  GCLOUD_PROJECT=demo-sec NO_PROXY=… node <scratchpad>.cjs`, scriptet bruger
  `createRequire('/home/user/tour/functions-platform/index.js')`, seeder med Admin SDK og kalder
  `fns.x.run({auth:{uid,token:{}},data,rawRequest:{}})`. 58 checks på <10 s.
- **Klientmoduler med extensionless imports køres med `npx vite-node <script>` fra repo-roden**
  (2026-10-22): scriptet i scratchpad importerer repo-filer med absolut sti, vite løser resten.
  Hurtigste typematrix-PoC for en `src/features/**`-funktion — ingen testfil i repoet.
  **Fælder kørt i samme gennemgang:** (a) `pkill -f 'port 8098'` (koordinatorens forslag)
  dræber DIN EGEN shell (exit 144) — brug `ps aux | grep '[j]ava -jar' | grep 8098 | awk …`.
  (b) En skrivning af SAMME værdi, som allerede står i feltet, giver ingen `affectedKeys` og
  lykkes — en PoC, der seeder og "angriber" med samme fixture, melder et falsk hul. Angrib
  altid med en ANDEN værdi. (c) Gift lagt i en runde FØR ligaens startrunde måles aldrig —
  læg giften i en TALT nøgle og kør en kontrol, der viser at samme gift før start ignoreres.

- **REST via `:commit` (2026-10-15, bedst):** `POST .../documents:commit` med
  `{writes:[{update:{name,fields}, updateMask?, currentDocument?, updateTransforms:[{fieldPath,
  setToServerValue:'REQUEST_TIME'}]}]}` giver ÆGTE `serverTimestamp()` (nødvendigt for regler
  med `== request.time`) og `deleteField` (felt i mask, ikke i fields). Harness med encoder,
  `t(navn, forvent, p)` og reset lå i scratchpad `sec-pr1/lib.mjs` — genskab den, den er 50
  linjer. Kør SAMME script mod tre emulatorer (ny / gammel / rettet kopi) — afvigelseslisten
  pr. emulator ER beviset. E2E-læsning med ægte SDK-deserialisering: `@firebase/rules-unit-testing`
  via `createRequire('/home/user/tour/functions/package.json')` fra scratchpad.
- **REST-harness uden npm (2026-10-15, virkede på første forsøg).** Seed med
  `Authorization: Bearer owner` (emulatoren omgår reglerne), og test som en uid med det
  usignerede JWT. Opdatering = `PATCH ?updateMask.fieldPaths=f&currentDocument.exists=true`,
  oprettelse = `?currentDocument.exists=false`, sæt = `PATCH` uden mask. Nulstil med
  `DELETE /emulator/v1/projects/P/databases/(default)/documents`. Port via env.
  **Rettelser bevises med TO emulatorer** (8085 = repoets regler, 8086 = rettet kopi) og
  SAMME script: huller åbne→lukkede, legitime klientstier grønne begge steder. Pas på:
  et hul, der LYKKES tidligt i scriptet, ændrer tilstanden (fx facit-map gør spørgsmålet
  'afgjort'), så senere legitime checks fejler af den grund på de urettede regler. Seed
  pr. check, eller læs fejlene i lyset af det.

- **Hurtigste regel-kontrol uden npm: REST + usigneret JWT** (2026-10-13).
  `tok(){ b64 '{"alg":"none"}' . b64 '{"sub":U,"user_id":U,"aud":"demo-x","iss":"https://securetoken.google.com/demo-x","iat":1,"exp":9999999999}' . }`
  og `curl -X PATCH -H "Authorization: Bearer $(tok u)" .../documents/<sti>?updateMask.fieldPaths=f`.
  Emulatoren evaluerer reglerne for den uid; 200/403 er svaret. Seed med Admin
  SDK (createRequire, se nedenfor) — `MetadataLookupWarning 502` er ufarlig.
  Ægte callables: `fns.x.run({auth:{uid,token:{}}, data, rawRequest:{}})` virkede
  også i dag; `Date.now` spoles før `require(index.js)`.

- **2026-10-13: jar'en kan hentes direkte** (136 MB, ~10 s gennem proxyen):
  `curl -sSf -o ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.22.0.jar`
  Admin-SDK-PoC fra scratchpad: `require('module').createRequire('/home/user/tour/functions-platform/index.js')`
  — et absolut sti-require af `node_modules/firebase-admin/app` fejler (exports-map).
  Stop emulatoren med `ps aux | grep '[j]ava -jar' | awk '{print $2}' | xargs -r kill`
  — `pkill -f cloud-firestore…` dræber din egen shell (exit 144).

- **Emulatoren startes UDEN firebase-CLI** (den er ikke installeret):
  `java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar --host=127.0.0.1 --port=8080 --rules=/home/user/tour/firestore.rules`
  Kør derefter repoets egen suite direkte mod den:
  `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run --config vitest.rules.config.js --silent`
  **Brug ALDRIG `firebase-tools@latest emulators:exec`** — den henter en nyere
  emulator med strammere null-semantik, og 35 af 227 regel-tests fejler FALSK
  med "Null value error" (også kontroltests). Mod jar v1.22.0: alt grønt.
- **`@firebase/rules-unit-testing` ER i `functions/node_modules`** (efterprøvet
  2026-09-03: `/home/user/tour/functions/node_modules/@firebase/rules-unit-testing`).
  En tidligere note her sagde det modsatte — den var forkert eller forældet;
  `find / -type d -name rules-unit-testing` er svaret, ikke hukommelsen.
  **2026-10-12 fandtes HVERKEN jar'en, firebase-CLI'en eller
  `functions/node_modules`** (find over hele / gav intet). Miljøet varierer pr.
  session — tjek først, og er en ren kerne det eneste, diffen rører, så er
  et før/efter-script over `git show <base>:fil` i scratchpad nok (se RENT,
  perRound-0-nøglen).
  Alternativ vej, hvis den mangler:
  `npm install --no-save --prefix <scratchpad>/poc @firebase/rules-unit-testing firebase`
  (~23 s gennem proxyen), `package.json` med `"type":"module"`, og kør PoC'en som
  et **almindeligt node-script** — `assertSucceeds/assertFails` behøver ikke
  vitest, en lille `t(navn, fn)`-wrapper med try/catch printer OK/FEJL pr. case.
  Fordelen: intet i repoet, `git status` er ren pr. konstruktion.
  **Port 8080 kan være optaget** af en anden agents emulator — brug 8085 og sæt
  `port:` i `initializeTestEnvironment` (ikke kun `FIRESTORE_EMULATOR_HOST`).
- **`assertFails` accepterer KUN permission-denied** (dist/index.cjs.js L578-595:
  `code`/`message` skal indeholde permission_denied / permission denied /
  unauthorized — alt andet re-kastes som "unexpected error"). Det gør den
  ret skarp. MEN en hjemmelavet `try { await assertSucceeds(p); return true }
  catch { return false }` har IKKE den vagt: den kalder ENHVER fejl for
  "afvist" — NOT_FOUND, en tastefejl i stien, en TypeError. Bruger en test
  et sådant boolsk prædikat på begge sider af en ⇔-invariant, skal mindst én
  case i SAMME løkke give `true`, ellers kan hele testen være grøn uden at
  reglerne nogensinde blev evalueret. Bemærk asymmetrien: `updateDoc` mod et
  IKKE-eksisterende dokument giver PERMISSION_DENIED (ikke NOT_FOUND), når
  reglen læser `resource.data` — så en `assertFails` kan bestå vakuøst, hvis
  seedet af dokumentet tavst er slået fejl.
- **Regel-PoC'er skal ligge i `functions/`** — `@firebase/rules-unit-testing`,
  `firebase` og `vitest` findes KUN i `functions/node_modules`. Lav
  `functions/__poc__/x.test.js` + en lille `vitest.poc.js` med
  `include: ['__poc__/*.test.js']`, og **slet mappen bagefter** (`git status`
  skal være ren, når du returnerer). Alternativt symlink `node_modules` i
  scratchpad — men i-repo-mappen er hurtigere og mindre skrøbelig.
- **Kerne-PoC med Admin SDK** (omgår rules — tester dét, callable'en gør):
  `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` + `node_modules/firebase-admin` som
  SYMLINK til `functions-platform/node_modules/firebase-admin` i scratchpad
  (ESM/CJS slår ikke op i repoets node_modules udefra), så `require()` kernen
  direkte med en absolut sti og kald den med `(db, FieldValue, {...})`.
- **Kør callable'en ÆGTE:** v2-`onCall` har `.run({auth:{uid}, data, rawRequest:{}})`,
  og `firebase-functions@7` sætter `func.run = handler` også på `onSchedule`
  (lib/v2/providers/scheduler.js L70) — så et helt minut-job kan drives
  ende-til-ende. Opskrift: `GCLOUD_PROJECT=demo-x`, `require('functions-platform/index.js')`
  FØR `admin.firestore()`, kald ALDRIG selv `initializeApp` ("app already exists"),
  kør fra `cd functions-platform`. Spol tiden med `Date.now = () => T0 + off`.
- **Instrumentér forbruget i samme proces:** monkey-patch
  `DocumentReference/CollectionReference/Query.prototype.get` og
  `set/update/create/delete` + `WriteBatch.prototype.commit` fra
  `functions-platform/node_modules/@google-cloud/firestore`, og
  `global.fetch = () => { kald++; throw }`. Det afgør, om en afvist kalder når
  det DYRE arbejde — svaret på "står autorisationen foran læsningerne?".
- **Admin SDK mod emulatoren HÆNGER i dette miljø** (metadata-opslag går i
  proxyen; en falsk service-account får `initializeApp` igennem, men første
  skrivning står stille til timeout). Skal en PoC bare bevise DATA-semantik
  (fx at et `id`-felt skygger i `{ id: d.id, ...d.data() }`), så brug
  `env.withSecurityRulesDisabled(c => c.firestore())` fra
  `@firebase/rules-unit-testing` i stedet — det er ægte Firestore-snapshots
  uden regler, altså samme udsigt som Admin SDK'en har.
- **Rene kerner kan PoC'es uden emulator** med en fake db:
  `{ collection: () => ({ doc: () => ({ collection: () => col }) }), batch: ... }`
  (kopiér `fakeDb` fra `functions-platform/syncProviders.test.js` L27-70).
  Providers testes med en `fetchFn`, der returnerer et FJENDTLIGT JSON-svar.
- **URL-vagter PoC'es med en fetch-SPION og altid med en muteret kopi.**
  Kopiér modulet + dets naboer til scratchpad, streng-erstat guarden med en
  svagere (`typeof v === 'string' && /re/` → `v != null`), og kør SAMME PoC mod
  begge. Uden mutationen ved du ikke, om spionen kan se en læk — og en
  URL-injektion ser ud som en tom `fetch`-liste, ikke som en fejl. Fjendtlige
  værdier, der har afsløret ægte forskelle: sti-traversal, `//vært/x`,
  `%2e%2e%2f`, CRLF (headerinjektion), ikke-ASCII-cifre, `{toString:()=>...}`.
- **Workflow-steps køres som bash:** kopiér `run:`-blokken ORDRET til en `.sh`
  og kør den mod et `process.argv`-dump. Quoting-fejl kan kun ses ved at køre dem.
  Falsk service-account laves med `openssl genrsa` — `cert()` validerer kun
  formatet, og `FIRESTORE_EMULATOR_HOST` omgår auth.
- **Læk-PoC:** kør funktionen mod fjendtlige dokumenter og kør
  `JSON.stringify(svar)` mod en liste forbudte regexer. **Kør ALTID samme PoC
  mod en MUTERET udgave bagefter** — ellers ved du ikke, om PoC'en kan se en læk.
  Husk at escaped tekst (`&lt;`, `&quot;`) er falsk positiv i XSS-PoC'er.
- **LIST-PoC mod en regel med wildcard-uid:** test ALTID fire former, ikke én —
  `getDocs(hele samlingen)`, `getCountFromServer`, `where(documentId(),'==',mig)`
  og `where('felt','==',mig)`. De giver FORSKELLIGE svar (målt på puljeBets), og
  en `getDoc`-test beviser intet om nogen af dem. Skalér til 60 dokumenter for
  at afgøre, om `get()`-budgettet i rules rammes.
- **Regel-rettelser efterprøves med RULES_FILE:** skriv den rettede regel til en
  kopi i scratchpad, kør PoC'en mod kopien, og kør derefter
  `RULES_FILE=<kopi> FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run
  --config vitest.rules.config.js --silent` for at bevise, at de 233
  eksisterende tests stadig er grønne. Er de grønne både FØR og EFTER, har du
  samtidig målt, at suiten ikke dækker hullet.
- **Fælder i mine egne PoC'er, der har kostet falske konklusioner:**
  - `kickoff` skal seedes som **Timestamp**, ikke som tal. `request.time < kickoff`
    med et tal giver "Unsupported operation: timestamp < int" → PERMISSION_DENIED
    af FORKERT grund, og et hul ser lukket ud.
  - `myLeagueIds()` (firestore.rules ~L596) læser
    `games/{gameId}/players/{uid}.leagueIds` — IKKE `leagues/{id}/members`. Uden
    `leagueIds` på player-dokumentet fejler ALLE læsninger af andres tips.
  - Tidsoffset skal nulstilles FØR seedning, ellers ligger kickoff et andet sted
    end tiltænkt, og en tidsgrænse nås aldrig.
  - En `catch` uden for `Promise.allSettled` fanger ikke en transaktion, der
    udløber senere — pak hver fjendtlig værdi ind hver for sig.
  - **Den værdi, en flade BYGGER, er ikke den værdi, basen FÅR.** Jeg meldte
    `puljeLockAt: null` og "et TAL" som admin-fladens skrivninger ud fra
    `byggSchedulePatch` — men patchen går gennem `setGameSchedule` →
    `toScheduleValue`, som laver tal om til `Timestamp` og null om til
    `deleteField()`. Spor ALTID kæden fra komponenten til det kald, der rører
    Firestore, før du kalder en type- eller null-vej "ét klik væk".

- **Et `scripts/*.mjs` bevises LÆS-ONLY med en resolve-hook, ikke med læsning.**
  `node --import ./register.mjs <script>`, hvor `register.mjs` kalder
  `module.register('./hooks.mjs', …)` og hooken omdirigerer ALT, der starter med
  `firebase-admin`, til en stub. Stubben er en `Proxy`, der logger hver
  property-adgang og returnerer en kastende funktion for
  `set/update/delete/create/add/commit/batch/runTransaction`. Kræver hverken
  emulator, netværk eller ægte service-account (en fake `sa.json` med
  `project_id` er nok, når `cert()` også er stubbet). Fixturen kommer ind via
  `POC_DATA` som JSON, så FJENDTLIGE dokumenter (navne med `\n`, ANSI,
  `::error::`) kan køres igennem den ÆGTE kode i samme greb. Ligger helt uden
  for repoet — `git status` er ren pr. konstruktion.
- **"Hvilken vært taler scriptet med?" måles med en SINK, ikke ved læsning.**
  En 10-liniers `http.createServer` på 127.0.0.1:9911, der logger `method+url`
  og svarer `200 {}`, plus `FIRESTORE_EMULATOR_HOST=127.0.0.1:9911` foran
  scriptet. Beviste på første forsøg, at `seed-e2e.mjs` sender BÅDE sine
  `DELETE /emulator/v1/...` og `POST .../accounts` (med adgangskoden i klartekst)
  til den vært, miljøvariablen peger på. Genbrug den, hver gang "kan ikke ramme
  produktion" hviler på en env-var.

- **Emulatoren startes i BAGGRUNDEN** (`run_in_background`) — `nohup ... & sleep`
  i forgrunden er blokeret i dette miljø og giver exit 1, MENS java'en faktisk
  når at binde porten. Tjek derfor med `curl -s -o /dev/null 127.0.0.1:8085`
  før du starter en ny; "Address already in use" er ofte din egen.
- **`getAuth().deleteUser(uid)` VALIDERER IKKE formen.** `isUid`
  (firebase-admin/lib/utils/validator.js L138) er kun `typeof string && 1..128
  tegn` — skråstreger slipper igennem og giver `auth/user-not-found` fra
  backenden, som callables typisk SLUGER. Et uid som `<offer>/detalje/opdeling`
  er samtidig en GYLDIG dokumentsti under `players` (målt: `doc()` kaster kun
  ved ULIGE segmentantal, fx `a/b`). Auth-kaldet er altså ikke en uid-validator.

- **Ægte index.js + egne Admin-skrivninger i SAMME proces (2026-12-03):** require
  `index.js` FØR alt andet og brug dens default-app (`getFirestore()` uden
  `initializeApp`) — ellers `app/invalid-app-options`. Jar'en startes direkte:
  `java -jar …v1.22.0.jar --host=127.0.0.1 --port=8097 --rules=…/firestore.rules`.
  Stub `globalThis.fetch` EFTER require for at tælle kilde-kald fra en callable.
  En kvote-/kald-tæller måler intet, hvis ingen kamp er "ventende" ved ÆGTE
  `Date.now()` — seed kickoff relativt til nu, og nulstil facit mellem kald.
  Script: scratchpad sec-hl/poc.cjs (48 checks, Highlightly).

## Bekræftede antagelser om reglerne (emulator-verificeret)

- **Firestore reserverer feltnavne `__.*__` — også som NØGLER i maps** (2026-10-22,
  emulator v1.22.0): `{opdelingPerRunde: {'__proto__': …}}` og `'__x__'` → 400
  `field name '__proto__' is reserved`, selv med owner-token. En `__proto__`-nøgle kan altså
  aldrig nå en læser via et dokument; `constructor`/`toString` kan (200).
- **Flere writes til SAMME dokument i én commit evalueres mod commit'ens SLUTtilstand**
  (2026-10-22): `{opdelingPerRunde: gift}` + `{opdelingPerRunde: gammel}` i samme commit → 200,
  men intet ændret (diff er tom). `favoriteTeam` + ny `opdelingPerRunde` i to writes → 403.
  Batch er ikke en omvej uden om `affectedKeys`.

- **`where(felt,'==',null)` rammer IKKE et dokument, hvor feltet MANGLER**
  (emulator v1.22.0, 2026-10-13). Et nyt "ikke-endnu"-felt (fx `mailetAt`) skal
  skrives eksplicit som `null` ved oprettelse, ellers er forespørgslen tom for
  altid — tavst. Eksisterende dokumenter uden feltet rammes heller aldrig.
- **E-mail bor i `userContacts/{uid}`, og brugeren skriver sin egen FRIT og
  uverificeret** (rules: kun `uid==auth.uid` + `data.uid==uid`). Auth-mailen
  ændres af `adminSetUserEmail` (owner-only, index.js ~L1662) — og (formodet,
  ikke kørt) af kontohaveren SELV via klient-SDK'ens `verifyBeforeUpdateEmail`,
  som kræver at den nye adresse bekræftes. Det flytter kun egen post, så Auth er
  stadig den rigtige kilde til en admin-modtagerliste. En
  modtagerliste bygget på userContacts kan altså omdirigeres af kontohaveren
  selv med én klient-skrivning — uden log.
- **Admin-gaten er IKKE kun `requireAdmin`** (2026-10-13: 22 forekomster af
  rolle-tjek i functions-platform/index.js). Inline-tjek: syncGameKickoffsNow,
  kvitterDriftAlarm, syncSuperligaResultsNow, syncGameKampdetaljerNu,
  adminSendPasswordReset (owner-only, RETURNERER reset-linket), og
  adminHent/SaetLigaMedlem + leagueQuestionRecapNow/Status gater i deres kerne.
  En wrapper/optælling "om requireAdmin" misser dem.

- **`games/{g}/players/{uid}` delete (~L817) er KUN `isSignedIn() && uid==uid &&
  totalPoints==0`.** Ingen vagt mod ejet liga, efterladt puljetip eller
  medlemskab — `forladSpil`-callablens vagter (`owns-league`, `status=='open'`)
  gælder KUN dens egen vej. Enhver server-oprydning, der antager "players-dok
  findes ⇔ hun er med i spillet", er derfor omgåelig med ét klient-delete.
- **`puljeBets` create/update kræver `erAktivDeltager()`, men `delete` er `false`.**
  Tippet kan altså fødes lovligt og derefter overleve, at players-dokumentet
  forsvinder — kun serveren kan rydde det.

- **Tip-vinduet er ÉN betingelse:** `request.time < matches/{matchId}.kickoff`
  (firestore.rules L820 create, L843 update). Der er INGEN "kampen er
  begyndt"-hukommelse. Flyttes `kickoff` frem i tiden, åbner vinduet igen — også
  for en spillet kamp. Læsning af andres tips er den omvendte betingelse (L799),
  så en fremflytning SKJULER samtidig sporet igen.
- **Rolle-eskalering er lukket.** Bruger kan kun oprette sig som
  `role:'player'/status:'pending'` (L99-104); `writingProtectedUserFields()`
  (L56) spærrer `role`/`status`/point-felter på egen profil; en globalAdmin kan
  ikke ændre roller (L116-119) — kun owner. Admin-porten i callables
  (`users/{uid}.role in {owner, globalAdmin}`) er derfor holdbar.
- **`isGlobalAdmin()` ser IKKE på `status`.** En globalAdmin med status
  `pending` kan læse alt admin-only og pause spil. Præeksisterende, konsistent
  med callables' rolle-kun-port.
- **`ProtectedRoute require="admin"`** (src/components/ProtectedRoute.jsx L13) er
  PRÆCIS samme prædikat som rules' `isGlobalAdmin()` (owner ∪ globalAdmin,
  AuthContext L47-49). Tjek det igen, hvis nogen indfører en tredje rolle.
- **`games/{gameId}` og `games/{gameId}/matches/{matchId}` har INGEN
  affectedKeys-liste** (L666 / L751): `allow create, update: if isGlobalAdmin()`
  (+ `gyldigtTeamStyles()`). ETHVERT nyt felt på spil- eller kamp-dokumentet er
  dermed admin-skrivbart uden regel-ændring — inkl. `kickoff`, `paused`,
  `puljeLockAt`, `round`. Det er i orden, mens skribent-kredsen er den samme som
  knap-kredsen, men skal spørges eksplicit, når et nyt felt STYRER maskineri.
- **`games/{gameId}/bets/{betId}`:** doc-id bundet til `uid_matchId` ved create;
  `uid` og `matchId` uforanderlige ved update; `points` spærret begge veje;
  `allow delete: if false`; `claimsOnlyOwnLeagues()` forhindrer at man skriver
  en fremmed ligas id på sit tip. Siden 2026-08-24 også de tre chance-felter
  (`writingChanceFields()` L88-106 + create-grenen L909-916 — 38 PoC-checks, alle
  skriveformer afvist, mutationstestet: hver vagt → `true` gør præcis én test rød). Der findes **intet rekursivt `{document=**}`-wildcard** i
  filen og ingen `isGlobalAdmin`-skrivegren på bets.
- **`driftlog/{id}` + `driftAlarmer/{id}`** (L383-390): `read: isGlobalAdmin()`,
  `write: false`. Verificeret for LIST/QUERY, ikke kun getDoc — reglen er
  dokument-uafhængig, så klientens `where('loestAt','==',null)` virker.
  Selv admin kan ikke skrive driftAlarmer; kun callablen.
- **`puljeBets` — TYPEMATRIX, målt punkt for punkt (2026-09-01, efter 5c4b9e0).**
  Læsegrenen for andres tip er `isApproved() && deltager() && afterDeadline()`,
  hvor `afterDeadline()` er `gameLock() != null && request.time >= gameLock()`;
  skrivegrenen bruger stadig `beforeDeadline()`. Kørt for 12 værdier af
  `puljeLockAt` (læs/skriv): **Timestamp i fortiden → læs JA, skriv nej;
  Timestamp i fremtiden → læs nej, skriv JA; eksplicit null, manglende felt,
  tal (fortid/fremtid/0), streng (ISO/tom), bool, map og liste → læs NEJ og
  skriv NEJ.** Der findes altså ingen værdi, der åbner begge, og ingen der
  åbner læsningen uden en gyldig, passeret Timestamp. Kontrol: findes
  spil-dokumentet slet ikke, afvises alt.
  `poolSize == 0` gør `size() == 0` uopfyldelig → intet kan gemmes.
  **DEN GAMLE TYPEFÆLDE ER LUKKET VED KILDEN — og påstanden om `null` var
  forkert.** `GameScheduleTab.byggSchedulePatch` (L70-71) sender ganske vist et
  TAL og et `null`, men det er ikke det, der skrives: `setGameSchedule` →
  `toScheduleValue` (gameActions.js L24-29, uændret siden 08223f9) gør tal/ISO
  til `Timestamp.fromMillis(...)` og `null`/`''`/uparselig til
  **`deleteField()`**. Målt i emulatoren: et tømt datofelt FJERNER feltet
  (`'puljeLockAt' in data === false`) — det er "manglende", ikke "null", og har
  altid fejlet lukket. Ingen skribent i repoet kan skrive eksplicit `null` eller
  et rå tal; kun Firebase-konsollen eller et ad hoc admin-SDK-script kan.
  Rette-kommentaren i firestore.rules (~L840) og i
  `scripts/audit-spiller-point.mjs` påstår begge det modsatte.
- **`puljeBets` LIST er emulator-kortlagt (2026-09-01, 29 PoC-checks).** `allow read`
  DÆKKER `list`: efter deadline lykkes `getDocs` på HELE samlingen for enhver
  `isApproved()` — også en der IKKE deltager i spillet, og også på et spil man
  ikke er med i. Ingen `get()`-budgetgrænse rammes: 60 dokumenter × 2 opslag
  (`users/{mig}`, `games/{g}`) gik igennem, fordi begge stier er KONSTANTE
  på tværs af dokumenterne — samme egenskab som `myLeagueIds()`-kommentaren
  bygger på. FØR deadline fejler hele listen (dokument-uafhængigt led falsk),
  MEN `where(documentId(),'==',mig)` lykkes (wildcard'et binder), mens
  `where('uid','==',mig)` FEJLER — reglen kan kun bevises via doc-id'et.
  `getCountFromServer` følger præcis samme regel som `getDocs`.
  **IDENTITETSKILDEN DIVERGERER MELLEM KLIENT OG SERVER.** Serveren bruger
  `d.id` (gameScoring.js L441-455, index.js L1330); `PuljeAfsloering.jsx` L74
  skriver `{ uid: d.id, ...d.data() }` — spreadet står SIDST, så `data().uid`
  VINDER over doc-id'et. Målt i emulatoren: et dokument med id `u3` og feltet
  `uid:'u2'` bliver til `uid:'u2'` i fladen. Ingen klient kan lave et sådant
  dokument (`request.resource.data.uid == uid` har stået der siden 9e90d70, og
  fremmed uid, tom uid, manglende uid, uid som liste og fremmed doc-id blev
  alle afvist — kontrol grøn), og `settlePuljeBets` rører aldrig `uid`. Kun
  Firebase-konsollen/et admin-SDK-script kan. Konsekvensen VILLE være, at
  fladen tilskriver en andens tip — inkl. "kun dig" på et hold, man ikke har
  valgt. Rettelsen er ét tegn-ombytning: `{ ...d.data(), uid: d.id }`, som
  binder klienten til samme identitet som serveren.
  `collectionGroup('puljeBets')` fejler (ingen collectionGroup-gren).
  **Skala målt igen efter deltager-gaten (2026-09-01): LIST på 200 dokumenter
  lykkes.** De tre opslag i læsegrenen (`users/{mig}`, `games/{g}`,
  `players/{mig}`) er alle KONSTANTE stier og koster tilsammen ét sæt, uanset
  antal dokumenter — der er intet get()-loft at ramme her.
  **Modprøve, der afgør spørgsmålet en gang for alle:** ændres `deltager()` til
  `exists(.../players/$(uid))` — altså en sti, der afhænger af dokumentet —
  så virker `getDoc` og `where(documentId(),'==',x)` STADIG, mens ENHVER
  fler-dokument-query afvises **allerede ved `limit(1)`**, selv når hvert
  dokument semantisk opfylder reglen. Et dokumentafhængigt opslag er altså
  ikke "dyrt indtil 10" i en query — det er forbudt. (Kommentaren ved
  `bets`/`detalje` om "ét opslag PR. DOKUMENT, sprænger loftet efter 10 kampe"
  beskriver derfor konsekvensen for mildt.)
  Kontroltests grønne: pending, anonym, bruger uden users-dok og globalAdmin
  (ingen admin-gren) afvises; skrivning efter deadline afvises; doc-id ≠ uid
  og andens uid afvises; `delete` afvises.
- **`bets` LIST kan kun bevises MED `where('matchId','==',…)` (målt 2026-09-03,
  identisk på 76c5e9b og 27cb861 — altså ikke en regression).** Læsegrenen slår
  kampens kickoff op via `resource.data.matchId`. Målt for fem former:
  `getDoc` på en andens tip OK; appens egen query
  (`matchId ==` + `leagueIds array-contains-any`, useMatchLeagueBets.js:74) OK;
  `where('uid','==',mig)` (useGameBets.js:29) OK; men **`leagueIds`-filteret
  ALENE og hele samlingen uden filter fejler begge** med
  `evaluation error … Property uid is undefined on object` — også når hvert
  dokument semantisk opfylder reglen. Kommentaren i reglen advarer kun om
  `leagueIds`; sandheden er, at BEGGE filtre skal med. Skriv aldrig en
  bets-PoC uden `matchId`-filteret, ellers måler du din egen query.
- **`questions`/`questionAnswers`:** `answerId == questionId + '_' + auth.uid`
  binder svaret til afsenderen. `botFacitAt`-vagterne holder i alle fire
  skriveformer (update, `= null`, fuld setDoc-overskrivning, `deleteField()` —
  `affectedKeys().hasAny` fanger også sletning).
- **`games/{gameId}/leagues/{leagueId}`: ingen admin-laesegren.** `allow read` (L952)
  er KUN `isApproved() && uid in memberUids` - modsat top-niveau `leagues` (L344).
  Emulator-bekraeftet: en globalAdmin naegtes. Derfor ER admin-callablen hele
  graensen. Skrivning: ejer-grenen (medlemmer/ownerUid/code uaendret) eller
  "fjern praecis mig selv"; begge kontroltestet som lukkede for at skrive en ny
  medlemsliste. `name`s TYPE valideres kun ved create - se aabne angrebsveje.
- **`users/{uid}` L136-139: en globalAdmin MAA saette `status`** (kun `role` og
  point-felterne er spaerret for hen; `role` kraever owner). En callable, der
  auto-godkender med Admin SDK, er derfor ikke rettighedseskalering - men den
  maa aldrig roere `role`. Verificeret maalt: `role` uaendret efter godkendelsen.
- **Et nyt liga-medlemskab afsloerer IKKE tips foer kickoff.** bets-read (L879-883)
  kraever BAADE `request.time >= kickoff` OG delt liga, saa en tredjepart, der
  aendrer medlemskab, kan ikke aabne kortene. Emulator-koert begge veje + kontrol
  efter udmeldelse (liga, stilling og begyndte kampes tips alle naegtet igen).
  Bemaerk til gengaeld, at den nyindmeldte straks kan laese hele liga-dokumentet
  INKLUSIVE `code` - at udelade koden fra et callable-svar er hygiejne, ikke en
  fortrolighedsgraense.
- **`messages` create** validerer BEGGE participants mod enten
  `games/{g}/leagues/{l}.memberUids` (gameId sat) eller top-niveau `leagues/{l}`
  (gameId fraværende) — `bothShareLeague`/`privateLeagueMembers`, L448-472.
  Grenforvirring er umulig: `gameId` sat TVINGER game-stien.
- **`users/{uid}` TYPE-tjekker nu `displayName` (RETTET 2026-09-18 — den gamle
  note her var forældet).** `displayNameGyldigt()` + `profilFelterGyldige()`
  (firestore.rules L56-72) står på BÅDE create (L145) og egen-update (L152):
  `displayName`, `avatarEmoji` og `favoriteTeam` skal være strenge (avatar/hold
  må dog være `null`). `42`, `{a:1}`, `['a']` og eksplicit `null` som navn er
  dermed lukket. **Men der er hverken længde- eller indholdsvagt:** vilkårlige
  strenge med NYLINJE, ANSI-escapes og GitHub-workflow-kommandoer er stadig
  tilladt — se log-injektionen under "Angrebsveje der VIRKER".

## Angrebsveje der VIRKER (åbne eller kun delvist afbødet)

- **[LUKKET i 3e44af3 — `affectedKeys().hasOnly(['memberUids'])` i (b) og (c); poc2.mjs mod den committede regelfil giver linje-for-linje samme 51 udfald som min beviste fixed.rules; klientens leaveLeague/meldMigInd skriver kun memberUids]** **Liga-opdaterings-grenene har ingen nøgle-hvidliste (BEKRÆFTET 45c21f0, 2027-01-02).** Forlad (b)
  og «liga for alle»-selv-indmelding (c) pinner kun ownerUid/code/name/startRound/memberUids/id —
  `createdAt` og VILKÅRLIGE nye felter går igennem (900 KB polstring tilladt). På `alle` kan enhver
  deltager gentage det (forlad/meld ind i løkke), ingen ejer rydder op, og alle N lyttere henter
  dokumentet ved hver ændring; tæt på 1 MiB fejler serverens arrayUnion → nye spillere kommer ikke ind.
  Rettelse (bevist, 321 regeltests stadig grønne): `diff(resource.data).affectedKeys().hasOnly(['memberUids'])`
  i (b) og (c). Script: scratchpad sec-alle/poc2.mjs + fixed.rules.
- **[LUKKET i 3e44af3 — status-gate i (c), emulator: N nægtet i afsluttet spil, legitim selv-ind i åbent spil tilladt]** **D5 omgås via selv-indmelding (BEKRÆFTET 45c21f0):** players-create har ingen status-gate, og gren
  (c) tjekker ikke spillets status → ny bruger tilmelder sig et AFSLUTTET spil direkte og melder sig ind
  i dets `alle` → hele historikken. Rettelse: `get(games/$(gameId)).data.get('status',null) != 'finished'`
  i (c) (bevist på fixed.rules).

- **[LUKKET i 45c21f0 — useGameStandings bygger nu af `me.leagueIds`, chunk à 30; emulator: [L1,alle] for B tilladt, [alle,L1] for A nægtet som forventet]** **Stillingens query bygger liga-id'er fra `leagues`-samlingen, reglen fra `players.leagueIds`
  (BEKRÆFTET 2027-01-02, emulator; MIDDEL-tilgængelighed).** useGameStandings.js:40-66
  tager `useGameLeagues` (memberUids) → `array-contains-any`; players-read (rules ~795) kræver
  `hasAny(myLeagueIds())` = eget players-dok. I sync-vinduet (memberUids opdateret, syncPlayerLeagues
  ikke færdig) afvises HELE queryen — også `[L1, ny]`, hvor L1 alene ville virke — og lytteren
  genstartes ikke (deps gameId/leagueKey) → «Kunne ikke hente stillingen» til reload. I dag rammer
  det den enkelte ved kode-indløsning/kopi-trigger; en bagfyldning af en liga for alle rammer HELE
  spillet i minutter. useMatchLeagueBets er ramt IKKE (FootballTip.jsx:1353 giver `me.leagueIds`).
  Rettelse: byg queryen af `me.leagueIds` (samme kilde som reglen), chunk à 30 i stedet for slice.
- **Liga-id `alle` (og ethvert fast id) kan kapres i dag (BEKRÆFTET 2027-01-02):** create-reglen
  (~1208) tillader vilkårligt id. Plan «liga for alle» lukker med `leagueId != 'alle'` (bevist på
  patchet kopi). En server-oprettet ejerløs liga på NUVÆRENDE regler har åben væg uden moderator
  (ownerUid null ⇒ ingen ejer-slet, ingen admin-gren) og åbner DM til hele spillet via
  bothShareLeague — begge BEKRÆFTET åbne på repoets regler, lukket på kopien. Rækkefølge: regler før
  første dokument.
- **players-create har ingen spil-/invitations-gate (BEKRÆFTET 2027-01-02):** en godkendt bruger kan
  oprette `games/<vilkårligt id>/players/{mig}`, også for et spil, der ikke findes. Hver
  onDocumentCreated-trigger på players skal derfor selv kræve, at spillet findes. Og «tilmeldt
  spillet» = «godkendt på platformen + ét klik» — en liga for alle gør det til synlighedsgrænsen.

- **[LUKKET i #268 (0172fae) — efterprøvet 2026-12-28 mod be88708: `kopiFindes` kræver
  `kopi.ownerUid === ejerUid`, og create-reglen L1208 kræver ownerUid == auth.uid, så B kan
  hverken genskabe id'et som sit eget (→ slettet-af-ejer) eller forfalske O som ejer (kontrol
  rød for B). Ejeren selv må genskabe — det er hans liga. Teksten herunder er historik.]**
  **Genskabt kopi-id efter ejerens sletning → kopi-maskineriet melder nye folk ind i ANGRIBERENS
  liga (BEKRÆFTET 2026-12-27 mod 8b3e70c, emulator + ægte syncPlayerLeagues.run; findes også i
  a644f84; LAV-MIDDEL).** Skridt: B er medlem af kopien og kender dens id → ejeren O sletter
  kopien → B `setDoc(games/foraar/leagues/<kopiId>, {ownerUid:'B', memberUids:['B'], …})` (reglerne
  tillader vilkårligt liga-id) → markøren peger stadig på id'et, så `ligaKopiPlan` siger «tilfoej»
  (gameLeagues.js ~511-516 tjekker IKKE kopiens ownerUid) → en ny kildeliga-spiller N, der tilmelder
  sig foråret, meldes af triggeren ind i B's liga (deler point-synlighed, arver den slettede kopis
  subcollections). udmeldte (8b3e70c) dækker de gamle medlemmer, ikke nye. Rettelse: kræv
  `kopi.ownerUid === ejerUid` i tilfoej-grenen (som kapløbsgrenen ~658 allerede gør), ellers
  «slettet-af-ejer». PoC: scratchpad sec-kopi3/poc3.cjs (sidste blok).

- **Liga-kode-kollision (formodet, LAV; ikke rettet i PL-forår PR2 a644f84).** Liga-create
  (firestore.rules ~1208) kræver kun `code is string`; `redeemLeagueCodeCore` tager
  `where(code==).limit(1)`. Et medlem, der kender kildeligaens kode, kan oprette en forårsliga
  med SAMME kode, så folk, der indløser den gamle kode, kan havne hos ham. Liga-kopien genbruger
  kildens kode og invitationen siger «samme kode» — det gør hullet mere attraktivt. Rettelse:
  afvis indløsning ved >1 match, eller kræv entydig kode server-side. Ikke kørt i emulator.

- **Fælles navn (users.displayName) er fri klient-skrivning → navne-omvending og
  homoglyf-forfalskning (ÅBENT pr. 7da8bfd / #264; plan-gennemgang 2026-12-26).**
  (1) displayName = andens kaldenavn → skelnDubletter sætter parentes på OFFERET.
  (2) BEKRÆFTET (node, rigtig spilNavn.js): displayName med kyrillisk і/о, prikløst ı
  eller U+3164 bagi giver ANDEN navneNoegle → ingen `dublet`, intet `skelt`, intet
  admin-badge: to identiske «Tipkongen». En visnings-rettelse (skelnDubletter) lukker
  derfor INTET, før rules forbyder klientskrivning af displayName; navne plantet før
  reglen bevares ("ingen bagfyldning") → scan efter reglen er påkrævet.
  (3) BEKRÆFTET (ægte saetSpilNavnCore mod emulator): kaldenavn-unikheden er
  SPIL-LOKAL (spilProfil.js:172-186) — Mallory tager kaldenavn = Sørens fælles navn i
  spil X, Søren er i Y; Søren joiner X senere. I DAG står Mallory skelt («Søren J.
  (Mallory)») = korrekt. En "K-rækken vinder"-regel i skelnDubletter VENDER det.
  Ingen fast vinder-regel er sikker uden global unikhed; mærk alle rækker i blandet gruppe.
  (4) BEKRÆFTET (emulator): globalAdmin- og owner-grenen må i dag omdøbe ANDRES
  displayName (200). Plan-PR-4 (displayName+faellesNavnSatAt i serverEjedeBrugerfelter
  + owner-diff) gav 403 for alle grene, create inkl.; kontroller grønne: legacy-navn
  kan rette avatarEmoji, merge med SAMME displayName, create uden navn, admin godkend,
  owner rollskift. Rules-kopi + REST-harness: scratchpad poc.mjs (genskab, 60 linjer).
  **Status PR-B (f52a37d, 2026-12-26, emulator):** saetFaellesNavn + saetSpilNavn
  håndhæver nu globalt navnerum (se RENT). Hullet (1)-(2) står ÅBENT til PR-D, fordi
  displayName stadig er fri klientskrivning. Nye rester fra PR-B:
  (5)-(7) **LUKKET i fa620b4 (2026-12-26, emulator, 50 checks + kontrol mod f52a37d-regler):**
  ø/å foldes i reserveretPrOrd (kun dér; navneNoegle urørt); tælleren står i
  `navneForsoeg/{uid}` (`if false`, 403 for ejer/globalAdmin/owner, også list); players
  kræver `joinedAt == request.time` ved create og ved enhver ændring (2001/2099/tal/slet/
  erstat → 403; joinGame-, gen-tilmeldings- og favorithold-stier 200). Se IKKE virker.
  Rest: users.avatarEmoji-hvidliste udskudt til PR-D (🤖 + bot-lookalike med andre ord).
  (8) Race: to brugere, samme nye navn samtidig → begge ok (F/F, umærket dublet). Lav.
  PoC: scratchpad sec-pb/poc.cjs + poc2.cjs (jar 1.19.8, port 8097, Admin SDK + REST).

- **IHF-parseren (PR #240) — a/b/c LUKKET i 205fa54 (se IKKE virker); TO rester ÅBNE
  til provideren (del 2), begge kræver en fjendtlig/ændret side fra ihf.info:**
  (d) **`IhfStrukturFejl.message` er ubegrænset.** Rå sidetekst citeres i fejlene for
  tid (`tider` L231), score (`stilling` L241, L356, L663), periode (L523) og
  `JSON.stringify(hold)` (L642). BEKRÆFTET: 2 MB i `time-local` eller `result-a-b` →
  besked på 2 000 097 tegn. driftlog.js afkorter IKKE (`linjer.push(besked)`, meldAlarm
  `besked`) → over 1 MiB fejler Firestore-skrivningen, og alarmen om skraber-fejlen
  bliver TAVS. Rettelse: afkort i `IhfStrukturFejl`-konstruktøren (fx 500 tegn) eller
  hvert citat (som `visKode` = 40). Kun `statusKode` og fejlside-citatet er afkortet.
  (e) Holdnavne er stadig fri tekst: U+3164/U+2800/U+115F (usynlige Lo/So), Zalgo
  (50 kombinerende), homoglyffer (kyrillisk а), `__proto__`, `<img onerror>` som tekst
  passerer `rens` (BEKRÆFTET). Kampsiden giver KUN navne, ingen hold-id. Se sag-afsnittet
  pkt. 3: bind IHF-hold-id → seedet hold, brug aldrig IHF-navnet som nøgle.

- **`meldAlarm`s dæmpning sluger FORSKELLIGE hændelser, der deler alarm-id**
  (driftlog.js L107-131, BEKRÆFTET i emulator 2026-10-13). Id =
  `[gameId,kampId,type].filter(Boolean)`: en alarm med `gameId:null,kampId:null`
  får id = type. Hændelse B inden for 6 t efter A: INTET skrives (besked står
  stadig på A, antal 1). Efter kvittering + 6 t: besked opdateres, men
  `loestAt` var aldrig sat → det er ikke en "genåbning". Ufarligt for de
  kilde-alarmer, der findes i dag (samme hændelse gentaget), men FARLIGT for
  hændelses-alarmer (rolle-ændring, test, fejlvagt): anden forfremmelse inden
  for 6 t er usynlig. Krav til enhver ny alarm-type: unikt id pr. hændelse
  ELLER `daempMs:0`, og "ny for et menneske" = loestAt ELLER kvitteretAt var sat.
  Rejst i MDR-plan-gennemgangen (alarm-mail/adminlog) — tjek koden, når den lander.
  **Status 48d5212 (postbud, PR 1/3) — delvist afbødet, BEKRÆFTET i emulator:**
  `mailetAt` nulstilles nu ved `!d || loestAt!=null || kvitteretAt!=null`, men
  dæmpnings-`return` står FORAN og ser ikke på `kvitteretAt`: en ny forekomst
  <6 t efter sidste `sidstSetAt` på en KVITTERET alarm skrives ikke → ingen mail
  før 6 t. Ikke nåeligt for dagens hændelses-typer (genaabning/kickoff48t meldes
  af den DAGLIGE kickoff-synk, altså >6 t imellem), og test-alarmen har
  `daempMs:0` + id `<uid>_test`. Lad være at "rette" det ved at springe
  dæmpningen over for kvitterede: så re-mailes en vedvarende `koersel` (meldes
  hvert kvarter) hvert kvarter. 6-t-kadencen efter kvittering ER påmindelsen.
  Krav til NY alarm-type med kadence <6 t, der melder menneske-hændelser: eget id
  pr. hændelse eller `daempMs:0`.

- **[ACCEPTERET i d0aa9df — efterprøvet 2026-10-15: postbud.js:427-434 vælger dubletten som fejlretning]** **To samtidige postbud-kørsler sender SAMME mail to gange (BEKRÆFTET, 48d5212).**
  `koerPostbud` er læs → send → `batch.set(mailetAt)` uden claim/transaktion.
  Skema (*/15) + «📨 Send alarm-mail nu», eller to admins samtidig: PoC med 300 ms
  SMTP → 2 mails til samme admin. "Idempotent" holder kun SEKVENTIELT (knappen er
  `disabled` under kaldet, så samme admins dobbeltklik er dækket). Lav risiko:
  én dublet. Fix hvis ønsket: claim i en transaktion (`mailetAt: 'sender'` +
  precondition) før afsendelse.
- **[LUKKET i d0aa9df — efterprøvet 2026-10-15: postbud.js:149-151/170, kerne kørt]** **Forældreløst driftlog-kort → evig `koersel`-alarm og mail hver 6. time
  (BEKRÆFTET, 48d5212).** Postbudet læser HELE `driftlog`; fladen viser kun
  `forventedeKoersler(games)`. Fjernes et spil fra `SYNCED_GAMES` (pl2627-efteraar
  → foraar!), står `sweep-<spil>`/`kickoff-<spil>` med passeret
  `naesteForventetFoer` for evigt. Målt: ukvitteret = 1 mail og en alarm, der
  aldrig lukker; kvitteret hver gang = 4 mails/døgn pr. admin (8 ved 2 admins),
  for evigt. Kun reminder-jobbet lukker sit kort (`naesteForventetFoer:null`).
  Fix: ignorér kort for spil uden for SYNCED_GAMES/uden `sync.provider`, eller
  luk kortet i samme PR som spillet fjernes.
- **[DELVIST LUKKET i d0aa9df — efterprøvet 2026-10-15: www.-domæner og listede TLD'er fanges nu (postbud.js:94); `evil.ru/login`, `evil.xyz`, `login-vejleaa.co` overlever stadig — kørt]** **`afkort` skrubber KUN `https?://` — bare domæner overlever (BEKRÆFTET).**
  `www.evil.dk/x` og `tip.vejleaa.dk.evil.com/admin` står ordret i mailen, og
  Gmail/Outlook/Apple Mail auto-linker `www.`-domæner også i HTML-mails. Vejene
  ind i dag er kun admin-skrevne: spilnavnet og test-alarmens
  «udløst af <displayName>» (den affyrende admins EGET, frie navn → de ANDRE
  admins' indbakke). Ingen eskalering (globalAdmin kan allerede broadcaste
  markdown-links til alle). MEN PR 2 lægger `err.message` i alarmer — Node's
  `JSON.parse`-fejl citerer kildens tekst — så fra dér er det kilde→ejer.

- **[LUKKET i c1ac932 — efterprøvet 2026-10-15: adminDeleteUser.js:79-87 + :111-113]** **`adminDeleteUserCore`s oprydning er KEYET PÅ players-dokumentet — og det kan
  spilleren selv slette (BEKRÆFTET 2026-09-04, #221).** `adminDeleteUser.js:69-77`
  gør `if (!p.exists) continue;`, så et helt spil springes over: owns-league-vagten,
  memberUids-oprydningen, bet-oprydningen OG (efter QC's rettelse) puljeBet-sletningen.
  Forudsætningen er klient-nåelig og emulator-kørt: `players`-delete
  (firestore.rules ~L817) kræver KUN `isSignedIn() && uid==uid && totalPoints==0` —
  ingen vagt mod at man ejer en liga eller har et puljetip. To kæder kørt:
  (a) opret liga → slet eget players-dok → ejeren sletter kontoen → sletningen
  LYKKES trods ejet liga (fake-db-PoC: `spil: []`, kun users+userContacts slettet),
  og ligaen står tilbage med `ownerUid` = en død uid, som ingen kan omdøbe eller
  slette (rules kræver `ownerUid == request.auth.uid`); hun bliver desuden stående
  i `memberUids`.
  (b) gem puljetip (`erAktivDeltager` er opfyldt her) → slet eget players-dok
  (`puljeBets` har `allow delete: if false`, så tippet kan ikke fjernes af hende)
  → kontoen slettes → puljetippet overlever → `settlePuljeBets`
  (gameScoring.js:455-456, `batch.set(playerRef,{bonusPoints},{merge:true})`)
  GENSKABER et navnløst players-dokument `{bonusPoints:9}` (emulator-målt) —
  uden `forladt`, så `aktiveSpillere` tæller det med i rang-snapshot, gameRecap
  og påmindelser. Præcis den genopstandelse, #221 blev skrevet for at lukke.
  Fix: kør løkken over ALLE spil; lad kun arkivér/slet-VALGET afhænge af `p.exists`.
- **[LUKKET i c1ac932 — efterprøvet 2026-10-15: emulator 403]** **`slettet` er et server-flag, klienten selv kan sætte (BEKRÆFTET, #221).**
  players-update-blacklisten (firestore.rules ~L812) har `forladt` (asymmetrisk)
  men IKKE `slettet`; emulator-målt: `updateDoc(players/mig,{slettet:true})`
  lykkes, `{forladt:true}` afvises. Inert i dag (INGEN læser feltet — grep'et),
  men det er samme klasse som `forladt`: får en serverløkke nogensinde et
  `slettet`-tjek, er det en selvbetjent usynlighedskappe.

- **[STADIG ÅBEN — genkørt 2026-10-15 mod finished/joinable:false; EJER-BESLUTNING. Bemærk gameActions.js:194-205 dokumenterer joinable som 'ikke annonceret', ikke adgang, og GamePage.jsx:123-144 viser Deltag-knappen uden status-/joinable-tjek]** **Deltager-gaten på `puljeBets` kan man SELV opfylde med ét dokument
  (BEKRÆFTET, 2026-09-01, efter 5c4b9e0).** Læsegrenen kræver nu
  `deltager()` = `exists(games/$(gameId)/players/$(request.auth.uid))`. Men
  `players`-create (firestore.rules ~L704) kræver KUN `isApproved()` +
  eget uid + ingen point-/liga-felter — der er INGEN betingelse på
  `game.joinable` eller `game.status`. Kæden er kørt i emulatoren mod et spil
  med `joinable:false, status:'finished'`: liste afvist → `setDoc(players/mig,
  {uid})` lykkes → hele `puljeBets` listes (alle tip + server-satte
  `points`/`correct`) → `deleteDoc(players/mig)` lykkes (delete er tilladt
  ved `totalPoints == 0`/fraværende) → læsningen er lukket igen. Gaten er
  altså en SCOPING-beslutning ("puljen er spillets"), ikke en
  fortrolighedsgrænse: prisen for en fremmed er én skrivning, og sporet kan
  fjernes igen. Vil man have grænsen, skal `players`-create bindes til
  spillets tilstand (`joinable == true && status != 'finished'`) — den
  betingelse findes i dag KUN i fladen.
- **`puljeBets` er IKKE liga-afgrænset — modsat `bets` og `players`.** Efter
  deadline kan enhver DELTAGER i spillet (efter 5c4b9e0; før: enhver
  `isApproved()`) læse ethvert pulje-tip inkl. server-satte `points`/`correct`,
  og `users/{uid}` (L114) giver uid→displayName. En "kun liga-fæller får
  navne"-visning er derfor ren pynt: devtools giver hele spillets
  navn→tip-tabel, og pulje-POINT er stadig en omvej uden om liga-gaten på
  `players/{uid}` (L697). EJERENS BEVIDSTE AFGRÆNSNING (5c4b9e0): puljen er
  åben for spillets deltagere — men se posten over: "deltager" er noget, man
  selv kan blive.
- **Genåbning af puljen = perfekt-information-kopiering (KÆDE KØRT).** Kæden
  målt ende-til-ende: deadline passeret → u2 `getDocs` alles tip → `users/u1`
  giver navnet → globalAdmin sætter `puljeLockAt` frem i tiden → u2 gemmer u1's
  tip som sit eget → læsningen er lukket igen, så kopieringen er usporlig.
  Genåbnings-forbuddet findes KUN i den runde-udledte sti (superligaSync.js
  L694-697) — altså PL. Superligaen har `pulje` men INGEN `puljeLockRound`
  (scripts/games.mjs L69-76), så dens deadline sættes i hånden via
  GameScheduleTab, hvor `byggSchedulePatch` har NUL vagt mod fortid→fremtid.
  Admin-only og præeksisterende, men først skadeligt når en klient VISER
  tippene. **Kæden er kørt igen mod den RETTEDE regel (2026-09-01): uændret.**
  EJEREN HAR AFVIST en vagt mod fortid→fremtid. Beslutningen betyder: for et
  spil uden `puljeLockRound` (Superligaen) kan en globalAdmin med to
  skrivninger genåbne puljen, efter afsløringen har vist alle tip — og der
  findes hverken alarm, driftlog eller felt-historik, der viser det bagefter,
  fordi læsningen lukker igen samtidig. Kredsen er ejeren + globalAdmins, og
  det er dét, der bærer beslutningen — ikke en teknisk grænse.

- **[LUKKET i db00422 — efterprøvet 2026-10-15: emulator 403]** **Liga-ejer: slet + genopret spørgsmålet med SAMME doc-id.** `questions` har
  `allow delete: if qOwner()` (firestore.rules L999), mens `questionAnswers` har
  `allow delete: if false` og doc-id `qid_uid`. Kæden (emulator-kørt, begge
  varianter): sæt facit → læs alles svar → slet spørgsmålet → opret samme id med
  `facit:null` → overskriv sit EGET svar → sæt facit = 100 point. Deadline-vejen
  virker tilsvarende. De DIREKTE veje (nulstil facit, rul deadline tilbage) er
  korrekt lukkede; omvejen er ikke. Samme omvej giver ubegrænsede AI-kald og
  "botten siger hvad ejeren vil" (det genoprettede spørgsmål har intet
  `botFacitAt`, så de GAMLE svar afsløres under en NY label og et NYT facit).
  Fix: `allow delete: if isApproved() && qOwner()==uid && resource.data.get('facit',null)==null && (resource.data.get('deadline',null)==null || request.time.toMillis() < resource.data.deadline)`.
- **[LUKKET i 1146d1e — efterprøvet 2026-10-15: point, type og første-deadline-i-fortid alle 403]** **Liga-ejer: point på et AFGJORT spørgsmål.** questions-update (L1017-1030)
  kræver kun `points 1-100` UBETINGET — ingen facit-/deadline-betingelse. Ejer
  hæver 5→100 med alle svar i hånden; stillingen beregnes LIVE på klienten af
  `q.points`. Dertil: **første-gangs deadline i FORTIDEN** er tilladt (grenen
  `old deadline == null`) → åbner alles svar for hele ligaen, og **`type`
  text→number EFTER deadline** er ikke begrænset → "nærmest vinder"-scoring
  aktiveres med svarene synlige. Alle tre BEKRÆFTET i emulator.
- **[DELVIST LUKKET — efterprøvet 2026-10-15: værts-spoof lukket (functions/index.js:1642 kræver `${APP_URL}/tilmeld?kode=`); rå `href="${cta}"` i functions/salesPitch.js:147 STADIG ÅBEN — kørt, attribut-breakout + fuld <a>-injektion passerer. Kun globalAdmin, ingen eskalering]** **Invitations-mailen: HTML-injektion i 300 mails.** `<a href="${cta}">`
  (inviteTemplate.js L189) flettes RÅT — `esc()` bruges kun til den synlige
  kopi (L192). `https://tip.vejleaa.dk/x" style="…` er attribut-breakout, og
  `…/"></a></td></tr></table><a href="https://phish/">…` er fuld injektion.
  Begge kørt. Og `joinLink.startsWith(APP_URL)` (index.js L664, APP_URL uden
  skråstreg) slipper `https://tip.vejleaa.dk.evil.dk/…` og
  `https://tip.vejleaa.dk@evil.dk/` igennem. Sammen: en globalAdmin (= en af
  vennerne) sender en officiel tip@vejleaa.dk-mail med en phishing-knap.
  Fix: `href="${esc(cta)}"` + `startsWith(APP_URL + '/')`.
- **[LUKKET for users i 7bf30ca — emulator 2026-10-15: `id`/`uid` 403 for pending, approved, create og globalAdmin; owner-grenen bevidst fri. Top-niveau leagues LUKKET i fb7c42b]** **`id`-FELTET SKYGGER FOR DOC-ID'ET — spil-ligaer LUKKET (74ff02d), men
  KLASSEN er kun lukket hos LÆSEREN andre steder.** Mønstret
  `{ id: d.id, ...d.data() }` lader et `id`-FELT i dataen vinde over
  dokument-id'et. Alle 70 forekomster er vendt til data-først, og
  `src/lib/dokumentId.test.js` holder dem der. Reglen forbyder nu feltet på
  `games/{g}/leagues/{l}` (create, ejer-update, forlad-gren). Men feltet er
  STADIG skrivbart to steder (emulator-målt 2026-09-02):
  `users/{uid}` (enhver, også `pending`, på egen profil) og top-niveau
  `leagues/{id}` (ejeren; ejer-grenen fryser kun `status`/`adminUids`).
  Tre BEKRÆFTEDE kæder, alle kørt ende-til-ende i emulatoren:
  (a) *Stillingen slukkes* — spil-liga-ejer skriver `id:'<fremmed liga>'` →
      offerets `useGameStandings`-query rammer en fremmed liga → hele
      stillingen forsvinder. LUKKET i både regel og læser.
  (b) *Administratorens klik omdirigeres* — en PENDING bruger skriver
      `users/mig.id = '<offer>'`; `useUsers.js` L29 gav så rækken "Angriber"
      id'et `offer`, og HVER handling i `UserRow.jsx` tager `user.id`:
      `setUserStatus` (L90), `setGlobalAdminRole` (L111), `callSetUserEmail`
      (L128), `callDeleteUser` (L141), `sendAdminPasswordReset` (L74) samt
      `approveUsers(u.id)` i UsersTab L52. Målt: ét klik "Afvis" på
      angriberens række satte `offer.status='rejected'`, mens angriberen
      blev stående `pending`. Adressen på en mail-ændring er en
      kontoovertagelse. Lukket hos læseren; reglen mangler stadig vagten.
  (c) *Bottens opslag lander på en FREMMED ligas væg* — `functions/index.js`
      L1872 (`runGenerateLeagueRecaps`) læste top-niveau-ligaen med den gamle
      rækkefølge, og L1897-1903 skriver med `league.id`. Målt mod ægte
      Firestore-data: opslaget "Stillingen i Min liga: offer 412 point …"
      landede med `leagueId='TB'` og blev læst af TB's medlem, og
      `lastRecapAt` blev sat på TB (som derved MISTER sit eget morgenopslag),
      mens den egne liga aldrig fik markøren. Det var altså et ægte
      server-hul — ikke kun en klient-detalje. Samme form i
      `runRegenerateRecaps` og `buildThankYouContext`. Lukket af sweep'et.
  Restrisiko: vagten er nu ÉN grep-test. Læg `!('id' in request.resource.data)`
  på `users` og på top-niveau `leagues` for at få den anden vagt tilbage.
- **Grep-vagten mod `{ id: d.id, ...x }` er nu BRED — og har falske positiver
  (målt 2026-09-02).** Regexen i `src/lib/dokumentId.test.js` er
  `/\{\s*u?id:\s*[A-Za-z_]+\.id\s*,[^}]*\.\.\./` — id-nøgle før ETHVERT spread
  i samme objekt. Den fanger nu også de tre variabel-former, der slap før
  (`useMyStageBets`, `useBonusData`, `fix-double-chance`). Men `[^}]*` kan ikke
  skelne et objekt-spread fra et array-spread eller en rest-parameter. Målt
  MATCH på fire LEGITIME former: `{ id: d.id, tags: [...arr] }`,
  `{ id: d.id, items: [...a, ...b] }`, `{ id: d.id, fn: (...args) => args }` og
  `{ id: d.id, ...KONSTANT }` (spread af noget der IKKE er dokumentdata).
  0 forekomster i repoet i dag, så prisen er en fremtidig falsk rød — billig at
  omgå (skriv id sidst) og langt billigere end en falsk grøn. Behold bredden;
  men hvis nogen fjerner en assertion her, så tjek at det ikke er vagten selv.
- **[LUKKET i fb7c42b — efterprøvet 2026-10-15: globalAdmin-grenen 403 på `id` og `name:{a:1}`; isOwner-grenen bevidst åben som oprydningsvej (firestore.rules:427-430)]** **Navne-/profilgiften er LUKKET, men vagten dækker kun 3 af 6 update-grene
  på top-niveau `leagues` (BEKRÆFTET 2026-09-02, 6d14243).** `navnGyldigt()` +
  `ingenIdNoegle()` står på create, ejer-update og (kun navn) liga-admin-update
  — men **IKKE** på forlad-grenen, `isGlobalAdmin()`-grenen eller
  `isOwner()`-grenen (firestore.rules ~L419-427). Emulator-målt: en globalAdmin
  må stadig skrive `id: 'TB'` OG `name: {a:1}` på enhver Tour-liga. Forlad-grenen
  er dækket indirekte af `hasOnly(['memberUids'])` (målt: DENIED). Skaden er i
  dag inert, fordi ALLE læsere er id-først og normaliserer navnet
  (`useLeagues`/`useAllLeagues` → `name: typeof … === 'string' ? … : ''`), og
  fordi `functions/index.js:1872` nu er `{ ...ld.data(), id: ld.id }`. Men
  kommentaren i reglen lover "samme to vagter" og leverer dem kun på ejer-grenen
  — modsat `games/{g}/leagues`, hvor der slet ikke FINDES en admin-skrivegren.
  Vil man have vagten hel, skal `navnGyldigt() && ingenIdNoegle()` også på de to
  admin-grene.
- **[LUKKET i 7bf30ca — emulator 2026-10-15: label/facit map/tal/for lang og acceptedAnswers ikke-liste/>20 → 403 i DIFF-form; ratchet-kontroller 200]** **`questions.label` er type-vagtet ved CREATE, men ikke ved UPDATE
  (BEKRÆFTET).** `firestore.rules` create kræver `label is string`, 3-120 tegn;
  update-grenen (L1164-1186) kræver kun `points`-båndet. Liga-ejeren kan
  bagefter skrive `label: {toString:null}` (og `facit` ligeså). Præcis den
  faldgrube, huset allerede har skrevet ned — og som `navnGyldigt()` lukkede
  for liganavnet i samme fil.
- **Liga-navnet ved UPDATE på SPIL-ligaer er LUKKET (74ff02d).** Historik:
  `name is string` stod kun ved create, så en spiller, der ejede en liga,
  kunne skrive `{toString:null}` og dermed dræbe `hentLigaMedlemmer`
  (gameLeagues.js L281) for HELE spillet plus `{league.name}` i
  GameLeagues.jsx L195. `navnGyldigt()` gælder nu create OG ejer-update
  (mutationstestet, se RENT-listen).
- **[LUKKET i fe2db59 — efterprøvet 2026-10-15: gameLeagues.js:355-367]** **Den afviste kan ikke meldes UD af en liga.** `saetLigaMedlemCore`
  (gameLeagues.js L340-341) tjekker `status === 'rejected'` FOER forgreningen paa
  `medlem` (L347), saa vagten mod "luk den bortviste ind ad bagdoeren" ogsaa
  spaerrer OPRYDNINGEN. Emulator-bekraeftet: admins "Meld ud" paa en rejected
  bruger -> `permission-denied` "Din adgang er afvist. Kontakt en
  administrator." (en besked om MAALETS status vist til ADMINISTRATOREN), og
  `memberUids` uaendret. Den afviste bliver dermed staaende i `memberUids`,
  beholder `leagueIds` paa players-dok og paa alle sine tips, taeller i ligaens
  stilling og serveres stadig af `leagueQuestionStatus`. Fix: flyt vagten ind i
  `if (medlem)`-grenen. Testen (ligaMedlem.test.js L147-152) daekker kun
  `medlem: true`, saa adfaerden er IKKE frosset fast.
- **[LUKKET i 2470aac — efterprøvet 2026-10-15: tjekSvarStatusAdgang gameLeagues.js:138-143, kaldt :208-213 FØR questions/svar læses]** **`leagueQuestionStatus`: intet `isApproved`-tjek.** Callablen kræver kun
  `request.auth` + medlemskab. Et medlem med `status:'rejected'` står stadig i
  `memberUids` — INTET fjerner dem — og får fuldt svar: liganavn, alle åbne
  spørgsmåls-labels, alle medlemsnavne, hvem der har svaret. Rules kræver
  `isApproved()` HVERT sted i leagues-træet, så callablen er strengt mere
  tilladende end klientvejen. Dertil: **læse-forstærkning før autorisation** —
  30 medl × 10 sp = 341 læsninger, 100×60 = 6161, også for en kalder der ender
  med `permission-denied`. Fix begge i ét greb: læs ligaen, tjek medlemskab,
  læs SÅ resten.
- **[LUKKET i 7bf30ca (answer/label/facit) + fb7c42b (profil) — emulator 2026-10-15]** **Griefing via `displayName`/`answer` (type ikke tjekket i rules).**
  `{toString: null}` er et lovligt Firestore-map → `String(...)` i
  `lqNorm`/`rensTekst` kaster `TypeError: Cannot convert object to primitive
  value` → triggeren fejler tavst, og ejerens knap svarer `internal` for altid.
  `a.navn.localeCompare` (gameLeagues.js L112) kaster tilsvarende → knappen er
  død for HELE ligaen. Samme gift rammer KLIENTEN hårdere: `scoreLeagueQuestion`
  kaldes i render, og et map som React-child → hvid side for alle medlemmer.
  Fix ét sted: `String()`-konverteringen i en try, eller filtrér ikke-strenge fra.
  **MÅLT IGEN 2026-09-01 på pulje-fanen (4ee45aa):** giften har ÉT
  fælles knudepunkt på klienten — `rankStandings` (gameStandings.js L17
  `name: u.displayName || 'Ukendt spiller'`, L37 `a.name.localeCompare`). Ingen
  typevagt. Typematrix målt: `42`/`{a:1}`/`['x']`/`true` overlever som streng,
  men `{toString:null, valueOf:null}` KASTER allerede i sorteringen, og et
  almindeligt map (`{a:1}`) kaster i React som child ("Objects are not valid as
  a React child") — begge bekræftet med render-PoC. Efter 4ee45aa kalder
  `PuljeTip` (L130) `useGameStandings` UBETINGET, så en forgiftet liga-fælle
  hvidner nu også pulje-fanen — og FØR deadline, hvor afsløringen slet ikke
  er monteret. Samme gift via liganavnet rammer to NYE render-steder:
  `PuljeAfsloering.jsx` L198 (`{valgtLiga.name || 'ligaens'}`) og L217
  (`<option>{l.name}`). Fix ÉT sted, der dækker alle forbrugere:
  `typeof u.displayName === 'string' ? u.displayName : 'Ukendt spiller'` i
  `rankStandings` — hver render-side hver for sig er en tabt kamp.
  **OPDATERET 2026-09-18:** TYPE-giften på `displayName`/`avatarEmoji`/
  `favoriteTeam` er lukket ved kilden (`profilFelterGyldige()`, se ovenfor), så
  `{toString:null}` kan ikke længere skrives af en klient. `answer`,
  `questions.label`/`facit` og liganavnet på de to admin-grene er IKKE dækket —
  de veje står stadig. Klient-siden mangler stadig sin egen typevagt, så et
  admin-SDK-/konsol-skrevet navn kan stadig hvidne fladen.
- **[LUKKET i 7bf30ca: `keys().hasOnly(['uid','text','createdAt'])` + klienten tager navn KUN ved `m.system === true` — men `createdAt` står åben, se posten 'Væggens createdAt' nederst]** **Bot-forfalskning på liga-væggen.** `messages`-reglen binder KUN `uid` — ikke
  `displayName`, `avatarEmoji`, `system` eller `questionId`. Et medlem kan gemme
  `{uid: sig selv, displayName:'Runde-Botten', avatarEmoji:'🤖', system:true}`.
  Fladen (GameLeagues.jsx L96) viser `byUid[m.uid] || {name: m.displayName, …}`,
  og `byUid` bygges af STILLINGEN. Forlader forfalskeren bagefter ligaen,
  forsvinder hen fra `byUid` → opslaget står som "Runde-Botten 🤖" for alle.
  Fix: rendér efter `m.system === true` + et fast bot-uid, eller kræv
  `!('system' in request.resource.data)` i reglen.
- **[LUKKET i db00422 — efterprøvet 2026-10-15: index.js:250-255 medlem/admin + 10 min cooldown leagueQuestionRecap.js:104/118-121]** **Ubegrænsede betalte AI-kald uden admin-port.** `leagueQuestionRecapNow` er
  den første AI-kaldende callable, en ikke-admin (liga-ejer) kan nå. `tvingNy:true`
  springer `botFacitAt` over — 3 opslag + 3 modelkald i træk, ingen cooldown,
  ingen `maxInstances`, ingen App Check. En ejer, der har FORLADT sin liga,
  beholder `ownerUid` og kan spamme en væg, hen ikke selv må læse.
- **[LUKKET i 5f76b71 — efterprøvet 2026-10-15: SWEEP_TIMEOUT_S 300 (index.js:584/598), xG (:704) efter strandet (:658)]** **xG-synken kan vælte sweep'et — altså facit-nettet selv (BEKRÆFTET, 58e6bc7).**
  `syncSuperligaSweep` (functions-platform/index.js L440) har INGEN
  `timeoutSeconds` og der er intet `setGlobalOptions` → GCF gen2-default 60 s
  (minut-synken har eksplicit 120 s, L380). xG-blokken (L482-508) er lagt FØR
  standings og strandet-alarmen og laver op til `XG_LOFT`=30 SEKVENTIELLE
  HTTP-kald pr. spil à `AbortSignal.timeout(10000)` (syncProviders.js L90) =
  300 s værste fald pr. spil × 2 spil. Målt sekventialitet: 30 kald à 30 ms =
  912 ms, intet samlet ur. Rammer funktionen sit budget, dør HELE løkken: spil
  nr. 2 i `SYNCED_GAMES` får hverken `syncResultsCore`, standings eller
  strandet-alarm, og `skrivDriftStatus` (L549) står SIDST i løkkekroppen, så
  kortet aldrig skrives → tavst. Præcis den fejlform, xG blev flyttet ud af
  minut-synken for at undgå. Fix: eksplicit `timeoutSeconds` på sweep'et, et
  wall-clock-budget ind i `hentXg`, og xG SIDST i løkkekroppen.
- **[LUKKET i 5f76b71 — efterprøvet 2026-10-15]** **XG_LOFT er et loft på ØNSKEDE KAMPE, ikke på KALD (BEKRÆFTET).**
  `superliga.hentXg` (syncProviders.js L186-205) løber kildens `data.events`
  igennem og fyrer ét `opta-stats`-kald pr. event, hvis nøgle står i `oenskede`
  — Set'et tømmes aldrig. PoC: 600 dubletter af SAMME event for ÉN ønsket kamp
  → **601 fetch-kald og 600 batch-ops** mod ét dokument. Firestores 500-grænse
  ville afvise commit'en (hele xG-skrivningen tabt), og driftlog-kortet melder
  `xG: 600 hentet, -599 mangler endnu` (`xgMangler: -599`). Testen
  (syncXg.test.js L340-349) måler kun hvor mange id'er KERNEN sender ind, aldrig
  hvor mange kald provideren laver → usynlig for suiten. Fix uden en anden vagt:
  `if (!oenskede.delete(key)) continue;`.
- **[LUKKET i 5f76b71 — efterprøvet 2026-10-15: xgTal]** **`Number(null) === 0` → xG 0,0 skrives og prøves ALDRIG igen (BEKRÆFTET).**
  Kontrakten (syncProviders.js L50) siger "aldrig 0 for ved-ikke", men
  `Number(xg.home)` (L215-216) og pulselives `tal()` (L467-469) gør `null`, `''`,
  `[]` og `false` til et FINITE 0, som `Number.isFinite`-vagten i
  syncXgCore (superligaSync.js L130) lukker igennem. Prøvefiltret er
  `!Number.isFinite(Number(m.data?.xgHome))` (L106), så 0 tæller som "har xG" →
  kampen genforsøges aldrig, og kortet melder GRØNT ("alle færdige kampe har
  tal") på forgiftede data. PoC bekræftet for BEGGE kilder. Fix: afvis
  `null/''/bool/array` før `Number()` (HAR-optagelsen viser, at PL leverer
  rigtige tal, så `typeof v === 'number'` er nok dér).
- **Fremmed kilde → deadline flyttet TIDLIGERE (by-design residual).**
  Genåbnings-forbuddet (superligaSync.js ~L653-659) lukker past→future for ALLE
  kampe — filteret ser på `fraMs`/`tilMs`, IKKE på `result` (rettet 2026-09-03;
  den gamle formulering her var forkert). Men fremtid→TIDLIGERE er TILLADT (legitime reschedules
  kræver det). Backstop er KUN <48t-alarmen; et move på >48t tidligere (7d→3d)
  skrives TAVST — en kompromitteret kilde kan lukke tips tidligt uden alarm.
- **[LUKKET i b778efa — efterprøvet 2026-10-15: runder sendes til hentKickoffs (superligaSync.js:634-635), filtreret syncProviders.js:354/548]** **Alarm-druknen.** `mangler` i syncKickoffsCore samler ALLE kilde-kampe uden
  dokument. Kilden leverer hele sæsonens 380 PL-kampe, mens `pl2627-efteraar`
  kun har 180 → 200 poster i alarmen hver dag. Seed-vejen har `--runder 1-18`;
  synk-vejen har intet filter, og `mangler` bygges UDEN for den spejlede
  `kickoffPlan`, så paritetstesten kan ikke fange det.
- **[LUKKET i 9b58d63 — efterprøvet 2026-10-15: kun env, fix-double-chance.yml:83-90]** **Argument-smugling gennem et tekst-input i et workflow.**
  `.github/workflows/fix-double-chance.yml` L67-72 bygger `args` og kalder
  `node script.mjs $args` UDEN anførselstegn. Med apply-fluebenet på **false**
  og spil-feltet sat til `" --apply"` blev argv `["--game=", "--apply"]` →
  apply=true OG kunSpil="" → skrev i **alle** spil (kørt mod emulator: en
  uvedkommende spillers point gik 99 → 3,3). Ikke RCE — `env:`-værdier
  ordsplittes men kommandosubstitueres ikke — men glob (`*`) ekspanderer.
  Fix: `${GAME:+--game="$GAME"}` eller send alt via env (mønstret i
  rescore-bets.mjs har slet ikke problemet). **Samme fælde er LUKKET i
  seedTeams-trinnet**, hvor `--game "$SPIL"` er i anførselstegn.
- **[LUKKET i c51d4c4 — efterprøvet 2026-10-15: index.js:1474-1481 forventerPaamindelser; `paused` er BEVIDST ikke en gate (paamindelsesGate.js:12-15)]** **`sendGameTipRemindersNow` har ingen server-pendant til fanens gates.**
  Hverken `forventerPaamindelser` eller `paused` tjekkes server-side — en admin
  kan mail-spamme et 'finished' spils deltagere med en håndlavet payload.
  Admin→deltagere, inden for admins autoritet, men den eneste kendte gate uden
  server-pendant.
- **15 %-bank-loftet på Chancen håndhæves INGEN steder server-side.**
  `gameScoring.js` L527/L650 kalder `scoreBet(bet, result, odds)` uden `bank`,
  og `clampStake(s, undefined)` klipper kun til MAX_ABS. Ejerens beslutning
  (2026-08-24) er, at loftet bliver en KLIENT-vejledning; `chanceMaxStake` og
  fladens "af maks N" er derfor ikke en regel. MAX_ABS = 8 er det eneste loft,
  og det håndhæves nu af `normaliserIndsats`.
- **[LUKKET i 9b58d63 — efterprøvet 2026-10-15: `dryRun: !apply` :197, én vagt]** **`fix-double-chance.mjs`: hårdkodet `{dryRun:false}` i tørkørslens egen sti.**
  To `if (apply)` om SAMME sikkerhedsregel (L118 bet-skrivningen, L128
  `rescoreAllBets({dryRun:false})`). Erstattes L128 med `if (true)`, SKRIVER en
  tør-kørsel i basen, mens den udskriver "der skrives intet" — og ingen test
  bliver rød (scriptet har ingen testfil; vite.config.js L56 kører kun
  `scripts/**/*.test.mjs`). Rettelsen er heller ikke atomar: nedbrud mellem L118
  og L128 efterlader `chanceStake:0` UDEN genscorede point, og en genkørsel melder
  grønt, mens spilleren beholder point. Intet `concurrency:`. Blast radius:
  `rescoreAllBets` omskriver `points` på HVERT bet + alle totaler i spillet.
  Fix: `{dryRun: !apply}`. Sammenlign med `rescore-bets.yml` (kræver
  `skriv == "SKRIV"`, backup som artefakt, GENDAN-vej) — samme primitiv, rigtig indpakning.
- **[LUKKET i 3a6ab52 — efterprøvet 2026-10-15: doubleChance.mjs:171, drift.md:733]** **Doku-drift, der afgør om et audit-fund kan bruges:** `docs/drift.md` ~L457-480
  og `scripts/lib/doubleChance.mjs` L171 påstår begge stadig, at firestore.rules
  ikke nævner chance, så spilleren selv kan skrive `chanceStake`/`chanceSatAt`.
  Falsk siden trin 3. En operatør, der læser det, tør ikke stole på sit eget audit.
- **[LUKKET i d412a15 — efterprøvet 2026-10-15: try pr. event kampDetaljer.js:482-491]** **Én giftig post i STAGE-LISTEN vælter hele kampdetalje-synken (BEKRÆFTET,
  trin 2).** `hentNoegler` (kampDetaljer.js L355-371) kalder `String(e?.Eid ?? '')`
  og `kampNoegle(e?.Esd, …)` UDEN for nogen try. PoC: ét event med
  `Eid: {"toString":null}` (eller samme i `Esd`) blandt 380 → `TypeError:
  Cannot convert object to primitive value` kastes ud af `syncKampDetaljerCore`
  → alle spillets kampe mister detaljer, hver kørsel, for evigt. Den indre
  try/catch (L476-480) dækker KUN `detaljerAf`, altså det ENE kampsvar — ikke
  kortlægningen. Samme gift i `m.data.kickoff` (`noegleAfKamp` L327,
  `new Date({toString:null})` kaster) rammer identisk, men er admin-only, fordi
  rules ikke type-tjekker `kickoff`. Fejler LUKKET og ses som `st.fejl` på
  Drift-kortet. Testfilen dækker `{toString:null}` KUN i `Pn` (L159-161).
  Fix: læg pr. event-kroppen i `hentNoegler` i en try/continue.
- **[LUKKET i d412a15 — efterprøvet 2026-10-15: `utilgaengelige` :150/:734]** **HTTP-udfald tælles som `uparsede` og udløser den FORKERTE alarm
  (BEKRÆFTET, trin 2).** `hentJson` returnerer `null` ved 5xx (kampDetaljer.js
  L351), og kaldstedet gør `if (!incidents) { ud.uparsede += 1; continue; }`
  (L471). PoC med HTTP 500: `forsoegt=1, skrevet=0, ukendte=0, uparsede=1` →
  sweep-grenen (index.js ~L613) fyrer `detaljerAfvist` med teksten "Kilden har
  sandsynligvis skiftet form — se kampDetaljer.js". En kildenedetid får altså
  en alarm med det forkerte remedie. Fix: eget felt `utilgaengelige`.
  (Samme sted: `batch.commit()` kaldes på en TOM batch, når alle afvisninger
  kom af 5xx — `if (ud.skrevet || ud.uenige || ud.uparsede)` L512.)
- **[TAVSHEDEN LUKKET i d0aa9df — efterprøvet 2026-10-15: kortet har naesteForventetFoer (index.js:835), postbudet melder `koersel` når fristen passeres. Rest: teksten siger 'skemaet holdt op', ikke 'timeout', og spil 2 mister kørslen]** **Drift-kortet skrives EFTER det dyreste led, så en platform-timeout er
  tavs.** `skrivDriftStatus` (index.js ~L668) står efter både xG- og
  detalje-blokken i løkkekroppen. Kommentaren over detalje-blokken påstår
  "hvad der ligger FØR den, er allerede gjort" — det gælder skrivningerne, men
  IKKE statuskortet. Dør invocation'en i detalje-synken, mister spillet sit
  kort OG hele det næste spil sin kørsel. Ny worst-case pr. spil: stage-kaldet
  (10 s, UDEN for budget-tjekket) + `DETALJE_BUDGET_MS` 25 s + ét kald-sæt over
  budgettet ≈ 45 s, oven i xG's 50 s, i et sweep på 300 s for to spil.
- *(delvist lukket 9d7c1fa-tid: xG-sweep-posten ovenfor har nu fået
  `SWEEP_TIMEOUT_S = 300` (index.js L443/L452) og et afledt `XG_BUDGET_MS`
  (L447). Verificér selv, om xG stadig ligger FØR standings/alarm i løkkekroppen
  — dét led er ikke efterprøvet.)*
- **Vagten kan FRYSE et allerede forgiftet liga-dokument (BEKRÆFTET
  2026-09-02, 6d14243).** `ingenIdNoegle()` på ejer-update er UBETINGET og ser
  på `request.resource.data` — altså HELE resultatdokumentet, ikke kun de
  ændrede felter. Har en Tour-liga allerede et `id`-felt (og det KUNNE den få,
  indtil 6d14243 — hullet var bekræftet åbent), er ejeren låst ude for evigt:
  emulator-målt `ejer-joinCode=DENIED, ejer-omdøb=DENIED`. Liga-admin kan
  stadig omdøbe (den gren har ikke `ingenIdNoegle()`), medlem kan stadig
  forlade, og globalAdmin kan alt — men INGEN flade fjerner selve `id`-feltet;
  det kræver Firebase-konsollen. Samme form, mildere: en liga UDEN `name` giver
  `ejer-joinCode=DENIED`, men `ejer-sæt-navn=OK`, og ejeren HAR omdøbnings-UI
  (`LeaguesPage.jsx:217`), så den helbreder sig selv med ét klik. **Lære:** en
  ubetinget felt-vagt på update er en RATCHET, ikke et filter — den rammer
  historiske dokumenter, ikke kun nye skrivninger. Spørg altid: "kan det
  dokument, vagten afviser, allerede findes — og kan nogen så rette det?"
- **Det frie `id`-felt: kortet pr. 2026-09-02 (emulator-målt med kontrol).**
  Reglen forbyder `id` KUN på `games/{g}/leagues` og top-niveau `leagues`
  (create + ejer-update). Feltet accepteres frit på: **`users/{uid}`** (enhver
  logget ind, også `pending`, på egen profil — LUKKET i 7bf30ca), **`games/{g}/players`**,
  **`games/{g}/bets`**, **`bonusBets`**, **`stageBets`**, **`messages`**,
  **`leagueComments`** og **`leagueActivity`**. Alle otte er inerte i dag, fordi
  hver læser er vendt til data-først og holdes der af `dokumentId.test.js` —
  men det er ÉN vagt, og den er en grep-test, ikke en regel.

- **[LUKKET i 795a9e3 — efterprøvet 2026-10-15: KildenLukkerOs → afbrudt kampDetaljer.js:895-896]** **Et 429 på STAGE-kaldet mister sin alarm, når kortlægningen fyrer først
  (BEKRÆFTET, f398627).** `kortlaegEids` (kampDetaljer.js L488-560) laver nu
  stage-kaldet FØR `syncKampDetaljerCore`, og index.js L681-687 RETHROWER
  `KildenLukkerOs` ud i det ydre catch (L768-776) → `st.fejl(...)`, men
  `meldAlarm({type:'detaljerLukket'})` fyrer ALDRIG, for den hænger på
  `d.afbrudt`, og kernen blev aldrig kaldt. PoC kørt: 429 på stage → kortlæg
  KASTER; samme 429 direkte mod kernen → `afbrudt:true` (alarmen fyrer).
  Vinduet er "mindst én kamp uden cachet Eid", altså hver sweep indtil cachen
  er varm og hver gang nye kampe seedes. Med VARM cache rammer 429'en
  incidents, og alarmen fyrer som før (kørt). Konsekvens: Drift-KORTET bliver
  rødt (overskrives næste kørsel), men det vedvarende, kvitterbare
  `driftAlarmer`-dokument med NAT-forklaringen udebliver. Samme klasse som
  5xx→uparset: rigtig farve, forkert remedie. Fix: fang `KildenLukkerOs` i det
  ydre catch og kald samme `meldAlarm` — én vagt, ét sted.
- **[LUKKET i 795a9e3 — efterprøvet 2026-10-15: liveMaal.js:54/111]** **`annullerede[]` i `liveMaalAf` har INTET loft (BEKRÆFTET, f398627).**
  `maal[]` er bundet af `kaedeOk` mod VORES stilling (målt: kan ikke sprænges),
  men annullerede mål tælles ikke mod noget: PoC med 20.000 IT-62-hændelser →
  `annullerede.length = 20001`, `JSON.stringify` = **1.580.450 bytes**, altså
  over Firestores 1 MiB pr. dokument. Ingen størrelsesgrænse på `res.json()` i
  `hentJson` heller. Skriver delopgave 5 listen råt i kampdokumentet, fejler
  hele batchen (INVALID_ARGUMENT) — og en batch dækker flere kampe.
  Fix hører i liveMaal.js, ikke i skrivestien: `.slice(0, 25)` efter sorteringen.

- **[LUKKET i 6ed49aa — genkørt, se RENT-listen]** ~~Live-mål-jobbet henter STAGE-LISTEN hvert minut, når én kamp i gang ikke
  kan kobles (BEKRÆFTET, f607272).~~ `syncLiveMaalCore` (liveMaal.js) gør
  `if (valgte.some((m) => !gyldigEid(m.data?.livescoreEid)))` → `hentNoegler`,
  og id'et gemmes FØRST efter et vellykket incidents-svar
  (`if (!cached) skriv.livescoreEid = eid;` står EFTER `if (!incidents) …
  continue`). PoC over 150 simulerede minutter (ét spil, én kamp i gang):
  (a) cachet id → 404 → **149 stage-kald + 150 incidents-kald**, id'et slettet
  ÉN gang og aldrig gencachet; (b) kampen findes slet ikke i stage-listen →
  **150 stage-kald**; (c) kontrol, varm cache + 200 → **0 stage-kald**.
  Stage-listen er 260 KB for PL, så ét ukobleligt levende kamp-dokument koster
  ~39 MB og 150 anmodninger pr. 2,5-timers vindue mod en kilde uden aftale —
  mod 12 kald i døgnet før. Kredsløbsafbryderen fanger det IKKE: 404/5xx er
  ikke 429/403. Det er præcis den adfærd, Eid-cachen blev bygget for at undgå
  (kampDetaljer.js L518-521 skriver det selv), og risikoen er delt NAT:
  bliver egress-IP'en spærret, rammer det api.superliga.dk og pulselive, som
  intet har med livescore at gøre. Fix (vælg én): gem id'et FØR incidents-
  kaldet, eller husk "ingen kobling" på dokumentet med et tidsstempel og slå
  kun op hvert N. minut, eller lad kortlægningen blive i sweep'et og tæl
  kampen `ukendt` i live-jobbet.
- **[LUKKET i 6ed49aa: `livescoreLukketTil`, 1 t pause]** ~~Kredsløbsafbryderen har ingen PERSISTENT nedkøling — og det betyder nu
  60× mere.~~ Et 429 giver `afbrudt` + alarm (dæmpet 6 t), men næste minut
  banker jobbet på igen. Før lå de dyre livescore-kald i sweep'et (12/døgn);
  nu kører de 720 gange i døgnet. Alarmen fortæller ejeren én gang; kaldene
  fortsætter. Overvej et felt (`livescoreLukketTil`) og et spring i toppen af
  jobbet.
- **[LUKKET i 6ed49aa — genmålt til 109,99 s]** ~~`syncGameKampdetaljerNu` kan overskride sin egen `timeoutSeconds`
  (BEKRÆFTET med simuleret ur, f607272).~~ De to kerner har hver sit budget —
  detaljer 90 s, live 20 s — men et budget-tjek i toppen af en løkke kan ikke
  afbryde et `await`, så loftet pr. kerne er `budget + ét kald-sæt` (kaldene
  har `AbortSignal.timeout(10000)`). Målt: detaljer **99,99 s**, live
  **29,997 s**, i alt **129,99 s** mod `timeoutSeconds: 120` (index.js
  L1020/L1041/L1048). Kommentaren fem linjer over callablen advarer selv mod
  netop dette ("brugeren ser en fejl, mens serveren skriver videre") — og
  detalje-batchen ER committet ved ~100 s, mens live-batchen tabes. Krav:
  `B_detaljer + B_live + 20 s ≤ 120 s`. Samme regnestykke rammer det
  SCHEDULEDE job: `LIVE_BUDGET_MS = (60 s × 2/3)/N`, men loftet er
  `40 s + 10 s × N` — 60 s ved to spil (præcis timeouten), **70 s ved tre**.
  En afledt konstant, hvis udledning glemmer overskridelsen, holder kun ved
  det antal spil, den blev skrevet ved.


- **[LUKKET i 27cb861 — genkørt, se RENT]** ~~`forladt`-flaget kunne SÆTTES af
  spilleren selv~~ (BEKRÆFTET åbent i 76c5e9b: players-update spærrede kun
  point-felterne). Skaden var rang-manipulation: serveren springer forladte
  over i `snapshotRoundRanks`/`runGameRoundRecap`, mens `leagueIds` var urørt,
  så klienten (`useGameStandings.js:63`) blev ved med at vise hende og regne
  `rank` selv — falsk rang-pil for hele ligaen, hendes egen pil frosset.
  Rettelsen er asymmetrisk og er den form, der skal genbruges:
  `!(request.resource.data.get('forladt', false) == true
     && resource.data.get('forladt', false) != true)` — klienten må FJERNE,
  aldrig SÆTTE — plus `forladt`/`forladtAt` på create-blacklisten.
- **[LUKKET i 27cb861]** ~~Ejer-vagten i `forladSpil` spurgte på MEDLEMSKAB~~
  (`array-contains memberUids` + filter på `ownerUid`), mens
  `firestore.rules:1113` lader ejeren fjerne sig selv fra `memberUids`.
  **Den regel-egenskab står STADIG** (genkørt mod 27cb861: ejeren kan forlade
  sin egen medlemsliste, kan så ikke LÆSE ligaen, men kan stadig sætte
  `startRound`, omdøbe og SLETTE den). Callablen spørger nu direkte med
  `where('ownerUid','==',uid)` — men enhver ANDEN vagt, der udleder ejerskab af
  medlemskab i spil-ligaer, har det samme hul.
- **[LUKKET i 27cb861]** ~~De to server-veje ind i et spil ryddede ikke
  arkiv-flaget~~ (`redeemLeagueCodeCore`, `saetLigaMedlemCore`), så en forladt
  spiller kunne komme "halvt tilbage": i `memberUids`+`leagueIds` og synlig i
  klientens stilling, mens serveren regnede hende for ude. Begge veje rydder nu
  `forladt`/`forladtAt` (+ `joinedAt`) på et eksisterende dokument, og
  `hentLigaMedlemmer` tilbyder ikke længere forladte som "deltagere".

- **[LUKKET i 742f53b — efterprøvet 2026-10-15: verificerTotaler.mjs:110-121]** **Enhver spiller kan INJICERE LINJER i en offentlig GitHub Actions-log via sit
  eget `displayName` (BEKRÆFTET 2026-09-18, #109).** `scripts/lib/verificerTotaler.mjs`
  `tabel()` skriver navnet råt: `b((navn.get(r.uid) || r.uid).slice(0, 25), 26)` —
  ingen fjernelse af styretegn. `displayName` skal være en streng (se ovenfor),
  men må indeholde `\n`, `\r` og ESC. PoC (stub-loader, se PoC-afsnittet) med
  navnene `"\n::error::ALT ER GALT"`, `"\n✓ Ingen fejl fundet."` og
  `"\n::stop-commands::AA"` gav præcis de linjer i scriptets stdout, hver med
  `::`/`✓` i kolonne 0 — altså (a) falske Actions-annoteringer på en grøn
  kontrol, (b) en FALSK «✓ Ingen fejl fundet.»-linje i en kørsel med tre fejl,
  (c) `::stop-commands::`/`::add-mask::`, der kan skjule resten af loggen.
  `.slice(0, 25)` er rigeligt: `\n::error::x` er 11 tegn. Samme rå streng går til
  et lokalt terminal-output (ANSI). **Repoet er PUBLIC** (målt:
  `api.github.com/repos/cvejleaa/tour` → `"private": false`), så loggen læses af
  hvem som helst. Fix ét sted: saniter i `tabel()`
  (`String(s).replace(/[\u0000-\u001f\u007f]/g, ' ')`) — ikke hos hver skriver.
- **En offentlig Actions-log er en visningsflade.** `verificer-totaler` printer
  navn + fuld point-opdeling for HVER spiller i spillet (uid, når navnet mangler)
  — mere end appen viser en enkelt spiller (`players/{uid}` er liga-gated,
  firestore.rules L697). Samme klasse data ligger ganske vist allerede committet i
  `docs/mail-combi-aendring.md` i det offentlige repo, så det er ikke en ny
  kategori — men enhver ny log-udskrift i et `workflow_dispatch`-job er
  offentliggørelse, ikke fejlsøgning. E-mails printes IKKE (kun `displayName`).

- **[LUKKET i 7bf30ca — PR 1 af security-oprydningen, emulator-kørt 2026-10-15: 117 checks, 46 lukkede mod d0aa9df, 0 legitime stier ændret]**
  B4 (svar/label/facit/acceptedAnswers som map → permanent hvid liga-fane), B3 (væggens
  displayName/avatarEmoji/questionId → udgiv dig for Runde-Botten), B2 (`users.id`/`uid`).
  Klientlaget (`tekst()`, `m.system === true`, `Array.isArray`) neutraliserer de dokumenter,
  der allerede ligger der. Serverspejlet `functions-platform/leagueQuestionScoring.js` fik
  `Array.isArray` i 1e8e136 (7bf30ca glemte det: legacy-streng → `.map` kastede i recap).
- **Væggens `createdAt` er klientstyret → PERMANENT hvid liga-fane (BEKRÆFTET 2026-10-15, 7bf30ca).**
  `hasOnly(['uid','text','createdAt'])` typer ikke `createdAt`. Medlem poster
  `createdAt: {seconds: {toString: null}}` (200). Map sorterer OVER alle timestamps i
  Firestores typeorden, så `orderBy('createdAt','desc').limit(50)` (useLeagueMessages.js:21)
  lægger opslaget ØVERST for altid. `relativeTime` → `toDate` (daDate.js:14) `d.seconds * 1000`
  → TypeError (KØRT med ægte JS-SDK-snapshot fra emulatoren). Kaldet sker i render
  (GameLeagues.jsx `{relativeTime(m.createdAt)}`), ingen ErrorBoundary → hvid fane for alle,
  også ejeren, hvis slet-knap sidder samme sted. Mildere: streng/år 9999 → klæber øverst
  ("nu"). Fix (kørt mod rettet kopi, kun de 4 hul-checks skifter, SDK-addDoc med
  `serverTimestamp()` 200, `Timestamp.now()` 403): `&& request.resource.data.createdAt == request.time`.
  Repoets positive vægtests bruger `Timestamp.now()` og skal over på `serverTimestamp()`.
  Valgfri klientvagt: `typeof d.seconds === 'number'` i toDate.
- **[LUKKET i d497f71] Væggens createdAt (begge vægge `== request.time`), Tour-tekst 1-1000, facit ikke tom.**
- **[LUKKET i 4b6cf1a — emulator 2026-10-18] questions CREATE: `type` in de fire typer, `deadline` null|number.**
  type map/'x'/null og deadline 'abc'/map/Timestamp/bool → 403; klientens createLeagueQuestion,
  number+tal, team+null, yesno+double, begge udeladt → 200. UPDATE: type-skift (text→number/map) og
  deadline→streng/map → 403 (uændret-vagten + `>=`-sammenligningen).
  **REST (ÅBEN, kun ÆLDRE dokumenter):** et spørgsmål med `deadline:'abc'`/map (kun skrivbart
  før 4b6cf1a) er MURET INDE: slet, points, deadline→tal/null og medlemssvar → 403 (evalueringsfejl
  i `request.time.toMillis() < resource.data.deadline`); KUN label-ret og setFacit → 200. Og
  fladen dør: `LeagueQuestions.jsx:199` `formatKickoff(Number(q.deadline))` → `Intl.format(Invalid
  Date)` → RangeError (node-kørt) → hvid liga-fane. Facit-formen (:386) er skjult (NaN → ikke
  locked). Fix: `toDate` returnerer null ved ugyldig dato (daDate.js) + facit-form også ved
  ikke-endelig deadline. Prod-scan efter ikke-tal-deadlines kræver ejerens ja.
  Bemærk: CREATE tillader deadline i FORTIDEN (200) — uskadeligt (ingen svar kan skrives).
- **Tour-væggen (`leagueComments`) efter 7bf30ca — kun Tour-projektet (afsluttet spil)
  (BEKRÆFTET i regel 2026-10-15).** `system` og typerne på navn/emoji/hold er lukket, men:
  (a) `text` er HELT uvagtet (map 200, 100 KB 200) → `{c.text}` LeagueWall.jsx kaster;
  (b) `createdAt` map 200 → `formatTimestamp` `new Date(map)` kaster; (c) ENHVER medlem kan
  sætte `reactions` på ANDRES besked til `{"👍": {a:1}}` eller en streng (200) →
  Reactions.jsx `(uids || []).filter` kaster; (d) `system`-forbuddet er pynt: Tour-klienten
  læser aldrig `system`, så `displayName:'Tour-Botten'`+🤖 (eller en medspillers navn) uden
  system → 200 og vises som botten. Fix (a)+(b) kørt: `text is string && 1..1000` +
  `createdAt == request.time`. (c) kræver klientvagt (`Array.isArray(uids)`); (d) kræver at
  væggen henter navnet fra profilen og kun låner dokumentets ved `c.system === true`.

- **haandbold-historik.mjs: erklæret-side-vagten matcher titlen BYTE-EKSAKT (BEKRÆFTET 6bd7380,
  2026-11-03, sec-d4c/poc.mjs).** `manglendeErklaerede` (haandboldHistorik.mjs:268) og
  `indsaetTransklusioner` sammenligner wikitekstens titel rå med `TURNERINGER[].transklusioner`.
  `{{#section:2026_European_Men's_Handball_Championship_final|Final}}` (underscore) eller et
  dobbelt mellemrum — på Wikipedia SAMME side — giver på API-vejen/uden fil: rc 0, 61 kampe
  skrevet, finalen kun som 'andenSide' uden ERKLÆRET-nægtelse. Med filen i mappen: højlydt
  (ubrugte-kastet). Kontrol: eksakt titel, `{{:Side}}`, `#section-h` → rc 1. Kun måledata,
  menneske+commit imellem → ære-neutralt. Fix: normalisér titler (`_`→mellemrum, kollaps
  whitespace, stort forbogstav) begge steder, eller nægt --skriv på ENHVER andenSide.
- **Odds-loftet bor KUN i prisningen, ikke i afregningen.** `scoreBet` bruger kampens frosne
  `odds` (lagret 400 + Chance 8 → 3592 point, kørt). Ufarligt så længe kun isGlobalAdmin
  skriver `games/{g}/matches` (rules L907-911) og intet hvm2027-spil er seedet før loftet
  (scripts/seed-filer.mjs har ingen post, 2026-11-03). Tjek ved seed-PR'en: ingen gamle odds.

- **[ÅBEN, lav — D9 P3, BEKRÆFTET ren funktion] Dubletter i `championship` forfalsker Runde-Bottens
  `favoritter`.** `gameRecap.js:420-430` tæller ét navn pr. FOREKOMST: Mallory med 4×'Norge' (reglen tillader
  det, se RENT om puljeScore) → `favoritter:[{hold:'Norge',tippetAf:4,af:4}]` — botten kan skrive, at hele
  ligaen troede på Norge, og hendes enegænger-historie forsvinder. Kontrol: ærligt tip → enegænger. Holdnavne
  i fakta er Set.has-filtreret (gift når ikke prompten). Fix: `new Set(bet.championship)` pr. tip (som
  puljeScore). Formen: HVER ny forbruger af championship skal deduplikere.

- **Node-fetch videresender custom headere (`x-rapidapi-key`) ved cross-origin
  redirect** (BEKRÆFTET 2026-12-03, node 22, to lokale porte: målet fik nøglen,
  UA `node`). Kun `Authorization` strippes. Highlightly-provideren
  (`highlightly.js:67`) sætter ingen `redirect:` → et 3xx fra kildens vært
  (eller https→http) sender nøglen videre. Kræver kontrol over kildens vært;
  lav. Rettelse: `redirect: 'error'` i `hentOpt`. Gælder ENHVER fremtidig
  provider med nøgle i en custom header. Desuden intet svar-størrelsesloft.

- **[SCAN-DELEN LUKKET i 1b90caa: scanNavne.mjs `somMs` afviser > MAKS_DATO_MS; rule-binding af createdAt stadig åben] [3bc1ac5 — BEKRÆFTET 2026-12-26] `users/{uid}.createdAt` er klientstyret og
  vilkårligt typet → enhver tilmeldt (også pending) kan BLINDE navne-scannen.**
  Emulator (jar 1.19.8, REST): create pending med `createdAt: 1e300` 200; update egen
  `createdAt: {seconds:1e300}` 200 (kontroller: status 403, create approved 403).
  `scripts/lib/scanNavne.mjs` `somIso` (L65-68) kalder `new Date(ms).toISOString()` uden
  grænse → RangeError → scriptet dør (exit 1) FØR rapporten printes, også (b')-fundene.
  Udløses i (f) (L325), når angriberens displayName = en gyldig kaldenavn-nøgle i et spil,
  hun ikke er med i (en 2.-konto med liga-fællens kaldenavn). 9e15 ms og
  `{_seconds:9e12}` rammer også. Fejler HØJLYDT (rødt), ikke tavst. Fix: returnér null,
  når `!Number.isFinite(new Date(ms).getTime())`. Samme klasse: hver `somMs`→Date på et
  klientfelt. Rule-fix (bind `createdAt == request.time` på users-create, frys på update)
  er den varige løsning.
- **Actions-loggen er OFFENTLIG (gentjekket 2026-12-26: `"visibility":"public"`).**
  scan-navne printer uid + displayName + status (inkl. `rejected`/`pending`) + createdAt
  for udenforstående. Kommentaren "ejerens egen drift-log" (scanNavne.mjs:11,
  scan-navne.mjs:15) er forkert. Afvist-status ved fulde navne er det nye.
- **userContacts.email er fri tekst → én deltager kan udvide en admin-udsendelse til
  vilkårlige adresser (BEKRÆFTET 2026-12-28, forårs-invitationen 20cda8b).** Rules
  (`firestore.rules:188-190`) kræver kun `uid==auth.uid`; `email:"mig@x.dk o1@y.dk, o2@z.dk;o3@w.dk"`
  → 200 (emulator). `godkendtMedMail` (broadcastUtils.js) tjekker kun `!!u.email`, kredsen
  `join('\n')`es i modtagerfeltet, `parseRecipients` splitter på `[\s,;]+`, og serveren
  validerer pr. element → hver offer-adresse får platformens mail (vite-node: 2 personer → 6
  modtagere). Samme vej i «Indsæt deltagerne» og «alle godkendte» (`approvedEmails`, eget filter).
  Afbødning i dag: kortet viser personantal `n`, mens «Udfyldt: N» og bekræftelsen viser det
  oppustede tal. Fix: `EMAIL_RE.test(u.email)` på HELE strengen i `godkendtMedMail` (og brug den
  i `approvedEmails`); varigt: regex + størrelse på `userContacts.email` i rules. FORMODET
  nabo: `emailByUidMap` sender råstrengen som `to:` i påmindelser — nodemailer splitter kommalister.
  **DELVIST LUKKET 3af89dc (klient):** `godkendtMedMail` = `typeof string && EMAIL_RE.test(hele)`,
  også for `approvedEmails`. Vite-node (sec-inv/pred.mjs, 15 former inkl. \t, NBSP, U+2028, BOM,
  ZWSP): maks ÉN gyldig adresse pr. kontakt efter split. Rest: EMAIL_RE tillader `,`/`;` i
  lokaldel/domæne, så `offer@y.dk;x.dk` → én ANDEN adresse — ingen forstærkning (svarer til at
  skrive offer@y.dk direkte). ÅBENT stadig: rules-validering + `emailByUidMap` (separat PR).

## Angrebsveje der IKKE virker (afprøvet, gentag ikke)

- **Ejerløs spil-liga (`ownerUid:null, code:null`, 2027-01-02, emulator):** omdøb, startRound, code,
  ownerUid=mig, slet, fjern andre, forlad+omdøb og liga-spørgsmål er alle NÆGTET for medlem; forlad
  virker. Mangler felterne i stedet for at være null, kan INGEN forlade (evaluation error) — serveren
  skal skrive null eksplicit. `redeemLeagueCodeCore` kan aldrig ramme `code:null` (normalizeCode +
  længde ≥ 4, gameLeagues.js:63-65). Selv-indmeldings-grenen (`concat([mig])` + erAktivDeltager):
  ikke-medlem KAN sende arrayUnion uden læseret (lykkes), men +anden uid, +smid ud, +omdøb, +owner,
  +code, forladt, afvist, uden players-dok og almindelig liga er alle NÆGTET. Et medlems no-op
  arrayUnion(mig) er NÆGTET (ingen gren passer) — klienten skal tåle det.
- **Kendt privat liga-id fra `players.leagueIds` giver intet:** læsning af ligaen nægtet (kun
  metadata: hvem er i liga sammen).

- **Liga-kopiens VALG (be88708, 2026-12-28, emulator + ægte kerner/callable, 56/56 grøn):**
  `games/{g}/ligaKopiValg/*` lukket for spiller, kilde-ejer, globalAdmin- og owner-klient
  (create/get/list/update/delete). `kopierLigaerCore` med valg afviser player, kilde-ejer,
  role 'admin', pending, rejected, ukendt uid FØR læsning (også via index.js-callablen).
  `valg`-nøgler skal være kildeligaer i forgaenger (server-afledt): forårsliga, fremmed spils liga,
  `__proto__`, `constructor`, «/», tom, ikke-boolean, array, null, 500 nøgler → bad-valg, 0
  skrivninger. Validering af formen sker før rolle-tjek — lækker intet. Tør med valg skriver 0;
  fravalg standser både knap (også uden valg-arg) og trigger, uden alarm; fravalg af en eksisterende
  kopi rører den ikke; markør uden valg-dok ⇒ valgt (legacy). Valget kan kun SNÆVRE ind, hvem der
  kopieres — indmeldingskredsen (aktiv i spillet ∩ kildemedlem ∖ afvist ∖ udmeldte, ejer aktiv)
  er uændret. Script: scratchpad sec-kopi4/poc4.cjs (jar v1.19.8, port 8097).
  **37c3296 (effektivtValg, 65/65):** «til» for markør-uden-dok skrives IKKE (valgGemt 0, intet
  dok) og ændrer intet: trigger melder stadig ind; fravalg af samme skrives (valgt:false) og
  standser trigger; ikke-admin/kilde-ejer/role 'admin' med GYLDIG nøgle → not-admin, 0 skrevet.
  Markører slettes aldrig i koden (grep `ligaKopier`) ⇒ «valgt via markør» kan ikke tavst falde
  bort. Script: sec-kopi5/poc5.cjs (port 8098, egen --config).

- **Liga-kopien efter 8b3e70c (udmeldte ved afgang, 2026-12-27, 29 checks + ægte
  syncPlayerLeagues.run):** ind via ligakode → Forlad → knap: IKKE ind igen; «Meld ind» → «Fjern» →
  knap+trigger: IKKE ind; «Meld ind» virker stadig. Ejerens sletning lægger alle i udmeldte.
  Markøren `ligaKopier/*` kan hverken læses, queries eller arrayUnion/arrayRemove'es af spiller,
  ejer, admin eller globalAdmin-klient. Et medlem kan ikke skubbe en anden ud (L1220) og dermed
  ikke plante andre i udmeldte. Ingen løkke: ingen trigger på ligaKopier, syncPlayerLeagues uden
  retry. Pris: +1 query pr. liga-skrivning MED afgang, 0 uden. Logs kun uids. Restrisiko (ikke
  angreb): trigger-latens-vindue mellem afgang og udmeldte-skrivning, hvor et samtidigt tryk kan
  genindmelde.

- **Liga-kopien efter a644f84 (2026-12-27, LUKKET, emulator + ægte kerner, 34/34 grøn; SAMME
  script mod 15fc82b giver 9 røde = kontrollen virker).** (1) Forhåndsplantning: kopien får nu
  `leagues.doc()` (20 tegn) gemt i markøren `ligaKopier/{kildeLigaId}.kopiId`; plantet
  questions/answers under `kopi_L1` arves ikke, kopien har tomme subcollections. Id'et kan ikke
  læres før oprettelse (markør lukket for klient og admin-klient; liga-read kræver medlemskab).
  GENERELT stadig gyldigt: ethvert server-skabt dokument med et id, en klient kan forudsige OG
  selv må oprette, arver klientens subcollections — kræv tilfældigt id eller server-only sti.
  (2) Genindmelding: markøren har `tilbudt[]` (arrayUnion i samme batch som memberUids, knap og
  trigger); B, der forlader kopien, kommer ikke ind igen via knap, via forladt→tilbage-trigger,
  eller via slet+genopret af eget players-dokument. Kontrol: en ny D (aldrig tilbudt) meldes
  stadig ind. Kapløb knap+knap+trigger samtidig → præcis én kopi, markøren peger på den.
  Script: scratchpad sec-kopi/poc2.cjs (gammel kode via `git worktree add` + symlinket
  node_modules). Fælde: liga-spørgsmålets label kræver ≥3 tegn — «Q1» giver en falsk-lukket PoC.

- **Liga-kopien (PR2 15fc82b, 2026-12-27, emulator + ægte kerner):** `ligaKopier/*` lukket for
  spiller OG admin-klient (læs+skriv); medlem kan ikke skrive fremmede ind i kopien; kan ikke
  genskabe en eksisterende `kopi_L`; `kopierLigaerCore` afviser player, liga-ejer, pending,
  rejected og ukendt uid (not-admin/not-approved) før kilde-læsning; afvist (R) i kilden kommer
  ikke med; triggeren for et almindeligt medlem opretter aldrig kopien (kun ejeren), opretter
  aldrig players-dokumenter, og spil uden `forgaenger` koster 1 læsning. Ingen løkke:
  playerLeagues.js gør kun `update` på players.

- **Navne-forsøgsloftet efter fa620b4 (2026-12-26, ægte callables + REST):** nulstilling
  via users-felt virker ikke længere (loftet holder efter klient-oprettet
  `users.navneForsoeg`); klient kan hverken læse/oprette/patche/slette `navneForsoeg/{uid}`;
  de to callables deler tælleren; saetSpilNavn tæller ikke doc-løs/pending (not-approved
  først). Parallelt: 100 samtidige mod EKSISTERENDE tæller → præcis 9 igennem. MOD MANGLENDE
  tæller taber emulatoren opdateringer (7 igennem, antal=1; 40 samtidige → 11 igennem) —
  `tx.set` på et ikke-eksisterende dok; kun første vindue pr. uid, resten lock-timeout →
  internal (lukker). Formodet ens i prod; rettelse `tx.create` når !exists. Lav.
- **joinedAt-forfalskning på games/*/players (fa620b4):** create/update/merge/slet/erstat
  med anden værdi end request.time → 403. Kontrol mod f52a37d-regler: samme script → 200.
  PoC: scratchpad sec-pb2/poc3.cjs (+ par.cjs/par2.cjs for kapløbet).

- **IHF-parseren efter omskrivningen (PR #240, 205fa54, 2026-11-01) — BEKRÆFTET lukket:**
  ReDoS: 40 fjendtlige sager × 100k/2M tegn i børneproces (timeout 15 s) — alle sticky
  mønstre, `rens` (`<`, `&`, `&#`+cifre), kanonisk `<link`+ws, kalender `href="`, `<br`+ws,
  divElement med uafsluttet `<!--`/`<script`, 100k kommentarer/scripts, `</script` uden
  åbner, dyb `<div>` (400k) balanceret og ubalanceret, `<div` uden `>` → max 87 ms ved 2 MB.
  Entiteter: `&#99999999;`, `&#x110000;`, 20 hex-F, 400 cifre, `&#0;` → U+FFFD, ingen
  RangeError; enlig/omvendt surrogat → U+FFFD; RLO/isolater/ALM/ZWSP/shy/BOM/tag-tegn
  fjernes; C0/C1/DEL/U+2028 → mellemrum; kun usynlige → «intet navn» (kast). (To
  surrogat-entiteter i træk danner et gyldigt par → emoji: harmløst.)
  Binding: nabo-widget med markør før/efter, markør i kommentar, markør-id ≠ kanonisk,
  kanonisk ≠ forventet, kanonisk med `?query`, `parseKampside` uden ihfId (TypeError),
  rå `</div>`/`<style></div>` (lukker kortet tidligt → kast), `<span title="<div">`
  (kortet strækkes → dubletanker → kast) — ALT fail-closed. Nabo uden markør med egen
  `result-a-b` før kortet ignoreres korrekt. Dublet-blok på dagsiden og ot2 efter ulige
  ot1 kaster nu (sag-afsnittets pkt. 4-5 lukket). PoC: scratchpad sec-r2/{redos,binding,
  entitet,paritet}.cjs. Ægte fixtures: gammel = ny (sorterede nøgler, score→slutScore).
- **Ukendt `game.sport` i Ompris-knappens fejlvej (205fa54):** 17 værdier inkl. HTML,
  1 MB streng, NaN, Timestamp, GeoPoint, Buffer, DocumentReference (toJSON → kun
  projectId), `__proto__`/`constructor`/`hasOwnProperty` → `visSport` kaster aldrig,
  knappen giver HttpsError('failed-precondition'), triggeren advarer og kører videre.
  Kun globalAdmin skriver games/{id} (firestore.rules), ingen kode skriver `sport`, og
  fladen viser beskeden som React-tekst (escaped). `requireAdmin` står før kaldet,
  uændret (index.js L349). Andre fejl end `kode:'failed-precondition'` slipper uændret
  igennem → klienten får stadig «INTERNAL», ingen lækage.

- **`game.sport` som våben (PR #240, 2026-11-01):** 19 værdier (`__proto__`,
  `toString`, `constructor`, `hasOwnProperty`, `valueOf`, tal, bool, `{}`, `[]`,
  `['fodbold']`, `{toString(){return 'fodbold'}}`, `new String('fodbold')`,
  'FODBOLD', ' fodbold', ukendt) + game = undefined/null/0/''/[]/Object.create(null)
  → ALLE fodbold-profilen, ingen kast, ingen NaN-odds. `Object.prototype.haandbold`
  forurenet → stadig fodbold (hasOwn). Profilen er dybfrosset (HFA=0 ignoreres).
  Spil-dokumentet kan kun skrives af `isGlobalAdmin()` (rules L768).

- **`players/{uid}.opdelingPerRunde` (D1 9a5a42e, 2026-10-22) — 16 skriveformer afvist i
  emulator, alle 200 mod mains regler (eef35b6):** hele feltet, nested sti
  `opdelingPerRunde.\`3\`.p1x2`, ny nested nøgle, merge-set, fuld overskrivning med alle
  felter, `deleteField`, `null`, streng, batch (favoriteTeam + felt), backtick-feltnavn i mask,
  create (precondition og uden), andens dokument (update + delete af feltet), globalAdmin-klient
  på andens dokument (players har ingen admin-skrivegren). Serveren: alle `players`-skrivere i
  functions-platform har LITERALE payloads (gameLeagues :83/:87/:376/:379, forladSpil :97,
  adminDeleteUser :122, gameScoring :272/:460) — ingen klient-payload kan nå feltet.
  `opdelPoint`s eneste klient-felter er `pick` (gennem `isOutcome`, superligaScoring.js:91)
  og `matchId` (kun opslag); nøglerne er `rundeNoegle` = `String(finite round)`|'uden'.

- **Mod 7bf30ca (2026-10-15, emulator, kontrol-par pr. case):** svar som map/`{toString:null}`/
  tal/liste/bool/null/''/manglende/201 tegn; `questionId` som tal (`42_m1`) eller map — doc-id-
  bindingen `answerId == questionId + '_' + uid` gør evalueringsfejl → 403, så questionId er
  de facto en streng; svar på ikke-eksisterende spørgsmål; væg-besked med displayName/
  avatarEmoji/questionId/round/system:false/system:true; `users` `id`/`uid` som pending,
  approved, ved create (også `uid` = egen) og fra globalAdmin; legacy-`id` flyttet eller fjernet
  af brugeren selv/globalAdmin; spørgsmål oprettet med facit eller ikke-liste acceptedAnswers;
  label/facit map/tal/kort/lang/fjernet ved update. Tour-væg: `system`, map som navn/emoji/hold.
- **`List.concat()` i rules EVALUERES (bevist 2026-10-15):** egen update `{displayName}` 200
  OG `{role}`/`{status}`/`{approvedAt}` 403 (kun i concat-halen) OG `{id}` 403 (kun i hovedet);
  admin-grenen `{status}` 200 og `{role}` 403. Fejlede concat, ville de legitime være 403.
- **Regel-`size()` på strenge tæller UTF-16-enheder ligesom JS `.length`** (emulator v1.22):
  100 × 😀 = 200 → 200 OK, 101 × 😀 → 403, 200 × æ → OK. Et JS-loft på `.length` og et
  regel-loft på `size()` med samme tal er altså i takt — klienten afviser aldrig noget, reglen
  tillader, og omvendt.

- **alarmId-fuzz mod `kvitterDriftAlarm`** (functions-platform/index.js L495-508).
  16 fjendtlige værdier mod ægte admin-SDK + emulator: `../users/p1`,
  `..%2Fusers%2Fp1`, backtick-varianter, NUL-byte, 1600 tegn, objekt/array/tal/
  bool, `__proto__`, `constructor`, `prototype`. **Ingen** forlader
  `driftAlarmer/`; kontrol-dokumentet `users/p1` var urørt. Prototype-tricks er
  umulige: værdien bliver aldrig en objektnøgle, kun `String()` → doc-id.
- **Sti-fuzz mod `adminHentLigaMedlemmer`/`adminSaetLigaMedlem`.** 23 fjendtlige
  vaerdier x 3 parametre (`maalUid`, `leagueId`, `gameId`): `../users/OFFER`,
  `users/OFFER`, `g1/leagues/L1`, `L1/x`, `L1/x/y`, `__proto__`, `__name__`,
  `constructor`, NUL-byte, 1600 tegn, tal/bool/objekt/array, `.`, `..`, `/`,
  `a//b`, trailing space. INTET forlader sin collection; kontroldokumentet
  `users/OFFER` stod uroert paa `status:'pending'` og `L1.memberUids` uaendret.
  Raa Firestore-fejl mappes til `internal` med fast dansk tekst - stien laekker
  ikke. `gameId` med skraastreger kan ramme et EKSISTERENDE dokument (fx
  `g1/leagues/L1`), men dets under-collections er tomme -> tomt svar.
- **IDOR mod chance-callable'en** (`setGameChance`/`setChanceCore`):
  `matchId` = `../m1`, `m1/x` → Firestore-argumentfejl (mappes til `internal`);
  `m1/sub/x` → `no-match`; `''` → `bad-input`; `__proto__` → INVALID_ARGUMENT.
  `gameId` = fremmed spil eller med skråstreg → `not-member` (players-opslaget
  er første vagt). Skrivninger rammer KUN `${uid}_${k.id}`, og `k.id` kommer fra
  serverens egen runde-forespørgsel, ikke fra klienten. Offerets bet urørt efter
  alle angreb.
- **Forfalskning af en ANDENS "har svaret"** er umulig: rules binder
  `answerId == questionId + '_' + auth.uid`, så doc-id'et ender ALTID på
  angriberens eget uid. Kollision med `Q_offer` kræver at offerets uid er
  suffiks af angriberens (samme længde, forskellige) → udelukket. 4 varianter
  kørt, alle nægtet, kontroltest (eget svar) grøn.
- **Skrive i en fremmeds indbakke (`messages`)**: afvist i alle former — liga
  hvor angriber ikke er med, liga kun angriber er med, top-liga uden angriber.
  Vagten er at BEGGE participants skal være i member-listen, og angriber ER
  altid participants[0] via `from`-tjekket. `privateLeagueMembers` kaldes to
  gange, men begge læser SAMME `request.resource.data` → ingen TOCTOU.
- **puljeBets-smugling.** Forkert antal top/bund, points/correct/nedPoints/
  nedCorrect i payloaden, SAMME hold i top OG bund, andens uid — alle afvist,
  også for globalAdmin (ingen isGlobalAdmin-gren). Uden `puljeLockAt` fejler
  BÅDE skrivning og andres-læsning lukket (åbner ikke alt).
- **Forfalskning af live-pulsen.** Spiller/pending/anon kan ikke sætte, flytte,
  fremdatere eller SLETTE `games/{id}.liveHeartbeatAt`, ikke skrive `live` på en
  kamp, ikke oprette et kamp-dok (så en fremmed kilde-event kunne resolve), og
  ikke skrive/læse `driftAlarmer`. 16/16 checks, kontroltest (admin KAN) grøn.
- **Lækage via driftlog-beskeder.** Provider-fejl formuleres som
  `HTTP ${res.status}` (syncProviders.js L137/154/186/250/302) — URL'en når
  ALDRIG en fejlbesked. Superliga-ACCESS_TOKEN (L55-56) er et OFFENTLIGT
  app-token, hardkodet med kommentar — ikke en secret.
- **XSS i alarm-/status-/mail-tekster.** React escaper; `whiteSpace:'pre-line'`
  er ren CSS; intet `dangerouslySetInnerHTML` i DriftTab. Intet SPILLER-skrevet
  indhold når driftlog: `gameNavn` kommer fra games-dokumentet (admin-skrevet),
  `kampId` fra provider-id/doc-id, `m.id` fra `games/{g}/matches` (admin-only).
  `broadcastHtml` (mailer.js L55-57) er sikker: auto-link-regexen kører EFTER
  `escapeHtml`. `mailMarkdown` er generate-safe (link/img kræver `https?://`, så
  `javascript:`/`data:` matcher aldrig).
- **Composite index til tre LIGHEDS-filtre er ikke nødvendigt** (zigzag merge
  join). Prior art: functions/index.js L771-772 kører i produktion uden
  index-def. Kun ulighed/orderBy/array-contains kombineret med andet kræver en.
- **Skrive-forstærkning til driftlog via callables findes ikke.** Alle
  driftlog-/driftAlarmer-skrivninger sker fra `onSchedule`. `kilde:'manuel'`
  (driftlog.js L84) kaldes ALDRIG fra produktionskode. Ingen bruger kan spamme
  ejerens statusflade.
- **Sti-/proto-injektion gennem provider-navne.** `matchDocId`
  (syncProviders.js L67-74) slugger med `.replace(/[^a-z0-9]/g,'')` →
  `../../../etc/passwd`→`etcpasswd`, `__proto__`→`proto`, intet `/` overlever.
  `resolveDocs` sætter kun `map[k]=k` for EKSISTERENDE doc-id'er → et fabrikeret
  id skriver INTET. Suffiks-forveksling findes ikke (eksakt `get()`, ikke
  `endsWith`). Prototype-fælden i `plLiveStatus` er lukket (alle giver `'ukendt'`).
- **Fjendtlige EKSTRA felter fra en kilde** (`result`, `homeGoals`, `points`,
  `kickoff`, `evil:<script>`) når ALDRIG et dokument: mapperne bygger objektet
  felt for felt, og skrivningerne er `batch.update` (kan ikke oprette).
- **Stored XSS via broadcast-billeder.** `uploadBroadcastImage` passerer SAMME
  `contentType` til validering og til `.save()`; kun 4 raster-typer kan gemmes →
  objektet kan aldrig serveres som text/html eller image/svg+xml. Stien er
  server-genereret (`Date.now()-randomBytes(6)`) + saniteret → ingen traversal.
- **Chancen: to samtidige kald i samme runde.** 15 par + 10 tripler kørt mod
  emulatoren: ALDRIG mere end én åben chance. Transaktionen i `setChanceCore`
  bærer dedup'en — den ene kalder retryer og ser den andens skrivning.

- **Et forgiftet `livescoreEid` på kampdokumentet i en URL.** 14 former mod
  `syncKampDetaljerCore` (f398627): `../../admin`, `1784451?x=1`,
  `1784451/../../v1/api/app/admin`, `//evil.example.com/x`, `%2e%2e%2fadmin`,
  ` 1784451`, 13 cifre, CRLF (`1784451\r\nX-Evil: 1`), arabisk-indiske cifre,
  tal i stedet for streng, `{toString:null}`, `{toString:()=>'../../admin'}`,
  array, tom streng. **INGEN** nåede `fetch`; alle faldt tilbage til
  nøgle-opslaget i stage-listen, og kampen blev skrevet korrekt.
  `gyldigEid` (L489) er vagten: `typeof v === 'string' && /^\d{1,12}$/`.
  MUTATIONSKONTROL kørt (guarden → `v != null && v !== ''`): så nåede
  sti-traversal, `//evil.example.com`, CRLF-header-injektion og
  `{toString:()=>'../../admin'}` ALLE frem i URL'en, og `{toString:null}`
  kastede ud af hele kernen. PoC'en KAN altså se en læk — den var ren.
- **Et forgiftet Eid fra stage-listen ind i `kortlaegEids`.** 12 former
  (`../../admin`, `1784451?x=1`, 13 cifre, ` 1784451`, `{toString:null}`,
  `{toString:()=>...}`, null/true/array/tal): kun cifre slipper igennem, fordi
  `hentNoegler` whiteliste'r (L520-521) FØR kortlægningen ser værdien.
  `kortlaegEids` omgår altså ikke filteret. Én giftig post blandt sunde vælter
  ikke længere kørslen (pr-post-try'et er landet).
- **En fjendtlig `noegler`-Map fra en fremtidig kalder.** `kortlaegEids`
  re-validerer IKKE map-værdien før den skrives, så `../../admin` KAN havne i
  `livescoreEid` — men `eidForKamp` validerer ved LÆSNING, så værdien aldrig
  når en URL (kørt: opslaget faldt tilbage til stage-listen og skrev kampen
  rigtigt). Fejler lukket. Kun kalderen i index.js findes i dag, og den giver
  hentNoegler-mappet videre.

- **Runde-løgn kan IKKE ramme en anden kamps deadline (SL kickoff-synk, 2026-09-06).**
  Kilden binder sin egen påstand: `sourceKey = matchDocId(runde, home, away)`, og
  `resolveDocs` kræver EKSAKT lighed med et eksisterende doc-id. Kørt mod de ægte
  132 fixtures + det ægte kilde-svar (93 events): kilden påstår runde 8 om et par,
  der i spillet er r7 → nøglen bliver `r8-viborgff-lyngbyboldklub`, som ikke findes →
  0 ændringer, posten havner i `mangler` (alarm). Runden er en DEL af nøglen, ikke
  et opslag ved siden af den. FORUDSÆTNING, der skal gentjekkes: de seedede runder
  1-22 har hvert ORDNET holdpar præcis én gang (målt: 132 fixtures → 132 unikke
  doc-id, 0 gentagne par). Seedes mesterskabsspillet (runde 23-32), hvor par mødes
  igen, KAN en runde-løgn pege på det andet møde — kør PoC'en om igen dér.
- **Alarm-postbudet (48d5212) — afprøvet mod emulator + ægte callables:**
  spiller/pending/ukendt/anon → `permission-denied`/`unauthenticated` på både
  `sendDriftAlarmMailNu` og `fyrTestAlarm` (requireAdmin er første linje).
  Spiller kan ikke blive modtager: `role`→globalAdmin på egen profil 403,
  oprette sig som owner/approved 403, globalAdmin sætter andens `role` 403
  (kontrol: eget displayName 200). `userContacts` med angriber-adresse på
  ejerens uid ignoreres — modtagere kommer KUN fra `auth.getUser(uid).email`
  for `role in [owner,globalAdmin] && status=='approved'`. Én mail pr. modtager
  (`to:` enkeltvis) → admins ser ikke hinandens adresser. Klient kan ikke skrive
  `mailetAt` eller oprette alarmer (owner/ga/p1 → 403; kontrol: admin-læs 200).
  10-min-grænsen på test-alarmen kan ikke omgås ved kvittering (kvittering sætter
  `loestAt`/`kvitteretAt`, aldrig `sidstSetAt`); 5 SAMTIDIGE kald lykkes alle
  (TOCTOU), men rammer ÉT dokument → én mail. Værste fald én admin i løkke
  (fyr → send nu → kvitter): 5 cyklusser/time = 10 mails ved 2 admins.
  `?fane=__proto__/constructor` → hvidliste mod `visibleTabs` med `===`, ingen
  objekt-opslag.
- **Ikke-kanoniske runde-former giver ikke nye mål.** `rundeTal` gør ' 8 ', '8e0',
  '0x8', '08', '8.0' ALLE til 8 → samme doc-id `r8-…` som '8'. Det UDVIDER ikke
  angrebsfladen (samme dokument som en ærlig '8'), det kanoniserer. `true`→1 (runde 1
  er spillet → `spillet`/`mangler`), '8.5'→`r8.5-…` og 1e21→`r1e+21-…` findes ikke.
  '', null, 'finale' → NaN → filtreret FØR tolkning.

## Afprøvet og RENT (gentag ikke arbejdet uden grund)

- **DriftTab gruppering pr. spil + skjul ok-kort for afsluttede spil (7ea0b3c, 2027-01-02, lokal-drift).**
  Ren klient-præsentation; ingen rules/functions/hooks rørt, læsningen (useDriftStatus,
  `driftlog`/`driftAlarmer` read: isGlobalAdmin) uændret. Alarmer tegnes uændret.
  `driftGrupper` er en fuldstændig partition: null/''/undefined → Platformen, id i games →
  spil-gruppen (delAfsluttede taber ingen spil; erAfsluttet = status==='finished' præcis,
  så en tastefejl i status fejler ÅBENT), resten → ukendt-gruppe (viser alt). Kun
  `niveau==='ok' && !forsinket` for et kendt finished spil skjules. erProblem (≠ok eller
  forsinket) er et SUPERSÆT af postbudets erRoedtKort (fejl eller forsinket) → hvert kort,
  der udløser en mail, står på siden. Status sættes kun af admin; selv en ondsindet
  «finished» kan ikke skjule et problem. Gentag ikke, medmindre erProblem/erRoedtKort ændres.

- **«Liga for alle» rettelser 3e44af3 (2027-01-02):** sec-alle/poc2.mjs mod `git show 3e44af3:firestore.rules`
  (port 8089) = identiske 51 udfald som fixed.rules; kontroller (legitim forlad/selv-ind, tips efter kickoff,
  stilling [L1,alle]) stadig tilladt. Server-diffen i 3e44af3 er kun kommentarer. Runbookens ja-punkt om
  synlig `leagueIds` står i docs/drift.md. Genkør ikke — kun ved ny ændring af liga-update-grenene.

- **«Liga for alle» kode 45c21f0 (2027-01-02, emulator 51 regel-checks + 28 ægte callable/trigger-checks):**
  ejerløs `alle` kan ikke omdøbes/kode/owner/startRound/slettes/id-felt; væg skrive/slet-bot nægtet (D2);
  DM via alle nægtet med og uden gameId (D3); kapring af id nægtet (findes/findes ikke); pending/afvist/
  forladt/+anden uid nægtet ved selv-ind; tips FØR kickoff lukket (getDoc+query); andet spils `alle`
  (samme id!) giver intet — myLeagueIds er sti-bundet, collectionGroup players/bets nægtet;
  alleLigaAfgang server-only. Callable `meldAlleIndIAlleLiga`: null/player/pending/afvist nægtet, tør er
  standard (også dryRun:'false'), uids i kaldet ignoreres, afsluttet/ukendt spil skriver intet. Trigger:
  ukendt/afsluttet spil, udmeldt, afvist, uid uden players-dok → ingen indmelding; kapret doc (owner sat
  ELLER code sat) → konflikt+alarm; afgang huskes kun for `alle`. Script: scratchpad sec-alle/srv.cjs.

- **Plan «liga for alle» (2027-01-02, emulator på repoets + patchede regler):** tips FØR kickoff
  forbliver lukkede ved delt liga (getDoc og query m. matchId+array-contains-any); ikke-medlem kan
  ikke læse players/ligaen; `tjekMedlemsstyringAdgang` = approved + owner/globalAdmin; e-mail bor i
  userContacts (ikke på players/users); liga-kopien kan ikke oprette en kopi af en ejerløs kilde
  (ejerUid null ⇒ venter-paa-ejer, gameLeagues.js:583-588) — filteret er støjdæmpning, ikke sikkerhed.
  Fund til planen: query-kilden (se VIRKER), D2/D3 SKAL i PR1, trigger-gate på spil findes,
  selv-indmelding gør admins «Meld ud» ikke-varig, join/forlad-loop = 1+B skrivninger pr. tur.

- **Liga-kopiens valg, læk (be88708):** logs `Liga-kopi: valg TIL/FRA spil= kilde=/id af=uid`
  — kun ids; `hentEjerensLigaer` logger kun fejlbesked. Tør-svaret har ingen `code` (regex på
  JSON). Nye felter (`ejerensLigaer` = navne på kilde-ejeres egne forårsligaer, `medIForaaret`,
  `kopiMedlemmer` = tal) går kun til approved owner/globalAdmin, der i forvejen ser ligaerne.
  37c3296: `advarDublet` sender FÆRRE ejer-liganavne (ikke ved slettet-af-ejer) — kun indsnævring.

- **LigaKopiKort også i Spil-tidsplan (fd2032f, 2026-12-28, kodesporet, ingen emulator nødvendig):**
  ren klient-flytning; ingen rules/functions i diffen. Spil-tidsplan og Liga-medlemmer står i SAMME
  `PLATFORM_MODE`-blok i AdminPage.jsx (~L74-85) uden ekstra rolle-gate, bag samme
  `ProtectedRoute require="admin"` (App.jsx L72) → ingen ny kreds ser knappen. Kortet sender kun
  `{gameId, dryRun}` (adminActions L925-928); kilden afledes server-side (`kildeFor` i
  kopierLigaerCore L730), `kildeNavn` er kun visning. Server-porten `tjekMedlemsstyringAdgang`
  (L726) står før al læsning. Mønster: genbrug af et admin-kort på en anden fane er kun en
  sikkerhedssag, hvis fanerne har forskellig synligheds-gate eller kortet sender klient-afledte id'er.

- **Liga-kopien, læk (PR2 15fc82b):** tør-svaret indeholder ikke `code` (regex på JSON);
  logs har kun ids (`maal=uid af=uid`) — kun alarm-teksten bærer liganavne, og postbud.js
  escaper `besked`. Invitationens `ligaTekst` er statisk HTML. Kilden læses af spil-dokumentet
  (`forgaenger`), aldrig af kaldet; ejeren kan ikke ændre kildens memberUids/ownerUid/code.

- **Reservation efter ø/å-fold (fa620b4):** afviser Runde-Bøtten/RUNDE-BØTTEN/Rundebøtten/
  Runde Bøt/Bøt/Bøtten/Rundens Bøtte/Ådmin/Ädmin/Runde-Bǿtten/Fælles-Navn/FÆLLES NAVN;
  tillader Søren/Bøgh/Bøtte/Åse/Rundetårn. Huller (lav, kendte former): «Bøtt3n» (3 foldes
  ikke), «Faelles navn» (æ≠ae — markør-lookalike i en K-parentes efter PR-D).
  saetFaellesNavn for doc-løs konto opretter users som pending/player+navn i SAMME tx
  (tx.create); rejected → permission-denied; eksisterende role/status urørt.

- **saetFaellesNavn/saetSpilNavn efter PR-B (f52a37d, ægte callables mod emulator):**
  afviser andens fælles navn (case/diakrit/punktum), andens spil-navn i fremmed spil
  (også 1/i-fold), pendings navn, ZWJ-/NBSP-/fuldbredde-kopier, apostrof-varianter
  (’ ʼ ＇ → samme nøgle), kyrillisk; slettet spiller og afvist bruger frigiver navnet;
  `leagues/x/players` ignoreres (SPILLER_STI); rejected → not-approved; role/status røres
  aldrig; 201 tegn, ikke-streng og 200×U+FDFA afvises før NFKC; emoji-legacy giver
  `uaendret`; tomt navn aldrig uændret; saetSpilNavn mod udenforståendes fælles navn →
  navn-optaget-faelles. Reservation holder for 0/ö/é/accent-, mellemrums- og
  punktum-varianter af Runde-Botten (nøglen indeholder «rundebot»). Hul: kun ø (se VIRKER).
  Spejlene er identiske (diff uden `export`).
- **Navne-hvidlisten (kaldenavnFejl) afviser homoglyffer (2026-12-26):** kyrillisk,
  prikløst ı, U+3164, U+2800 afvises; matematisk fed 𝐓 NFKC-foldes til samme nøgle.
  «(» er uden for hvidlisten → en markør med parentes kan ikke forfalskes af et
  valideret navn. Rest: rn/m, vv/w, cl/d foldes ikke (navneNoegle-ændring = migrering).
- **Auth-profilens displayName læses kun til egen visning** (GameProfile.jsx:68) og
  i nulstillings-mailen til brugeren selv (index.js:1602, escapeHtml). Ingen server-
  sti kopierer Auth-navnet til users-doc'et.

- **kildeKvote/{kilde} er server-only (BEKRÆFTET f3f0863, emulator):** GET, LIST,
  PATCH `brugt`/`cache`, CREATE og DELETE → 403 for pending, approved,
  globalAdmin OG owner (ingen regel, ingen wildcard i firestore.rules).
  Kontrol: approved læser config 200. Gentag ikke — medmindre der kommer en regel.
- **Highlightly-nøglen lækker ikke (BEKRÆFTET f3f0863):** URL'en bærer kun
  leagueId/date/timezone; nøglen kun i header; kvote-dok gemmer
  `{at,status,body}` for 2xx (ingen headere); en 401 med nøglen i body →
  fejltekst `highlightly HTTP 401 (dato)` og intet cachet; undici-fejl
  (`fetch failed`) bærer ikke headere. Kamp-dok får kun tal (regex 1-3 cifre),
  holdnavne fra kilden bruges aldrig (pinnet id-tabel, `hasOwnProperty`).
- **Highlightly gruppe-facit = current (BEKRÆFTET 3c38a36, node-fuzz):** `facitAfKamp`
  uden `knockout` giver kun `parseScore(current)` videre (regex 1-3 cifre → heltal);
  `1e3`, `-1`, `24.5`, 4 cifre, HTML-hale, objekt med toString, `__proto__`-current
  → null. Ingen nøgle/kvote/auth/regel rørt. Fixture 2026-12-03 kun offentlige
  kampdata (`plan.tier`, ingen headere/nøgle). Rest (formodet, ej sikkerhed):
  `erKnockout` er fail-OPEN — mangler `knockoutFraRunde` eller rammer kickoff ikke
  inden for MAKS-afstanden, behandles knockout som gruppe → «Finished» = current.
  PoC: scratchpad sec-hl2/poc.cjs. Gentag ikke.
- **`syncSuperligaResultsNow` + `manuel:true` (BEKRÆFTET f3f0863):** uauth,
  pending, approved, ukendt uid → afvist FØR kvote-vagten (0 kald, `brugt`
  uændret); gameId `__proto__`/`constructor`/`hasOwnProperty` → invalid-argument;
  owner åbner (1 kald, brugt+1); globalAdmin ved brugt=92 → resource-exhausted
  uden kald, ingen nøgle i teksten. Provideren kaster uden `kvoteVagt`-mærket
  (intet kald). Secret bundet kun på minut, sweep og knappen (index.js 455/668/1179).

- **Kvartfinaler som én runde over to datoer (`sidsteDato`, multi-game-player-collection 0a1f4aa,
  2026-11-05): RENT — 52 emulator-checks.** `retFaseKampKickoff` med ny `dato`: anonym/pending/spiller afvist
  (også tør); dato i hviledag/anden runde/andet år/ugyldig/objekt/liste/tal/bool/' 2027-…'/ISO-med-tid → invalid-
  argument; én-dato-runde kan ikke skifte dato; aftrykket binder `ny` (ms = dato+tid) — tør 27/1 genbrugt med
  26/1 eller uden dato afvist (det gamle ÅBNE 'aftryk binder ikke tiden' er LUKKET, faseKampe.js ~L774).
  Kampe i gang kan ikke flyttes. V7 lukker hele runden ved første kickoff (også 27/1-kampe); tom runde åben til
  midnat efter sidsteDato. Ugyldig `sidsteDato` (flere runder, overlap, objekt) → harFaseKalender false → D9
  lukket, intet kast. Gammel kode (afe4247) afviser nøglen ('ukendt nøgle') = fail-closed. Rules urørt; tips
  låses stadig pr. kamp, Chancen pr. runde (chanceVagt grupperer på round → én ⚡ over begge aftener).
  Bevidst rest (KAN): 'tidligere og passeret' kan nu flytte en 27/1-kamp til i går → andres tips på den kamp
  læsbare et døgn før kampen (låst, ingen point-gevinst). PoC: scratchpad sec-kvart/poc.cjs <udpakket src>.

- **📊 Grupper (hvm2027, 5247f15, 2026-11-03): ingen ny læsevej, ingen regel-/functions-ændring.**
  `useEgetPuljeBet` (src/features/games/football/useEgetPuljeBet.js) er PuljeTip's gamle lytter flyttet
  ordret: `doc(games/{g}/puljeBets/{user.uid})`, uid fra useAuth. Emulator (REST, 9 checks): eget før
  deadline 200, andens før deadline 403, LIST før 403, pending eget 200 (egen-grenen er kun isSignedIn —
  uændret), pending andens 403, anonym 403, kontrol efter deadline deltager 200, spiller-PATCH af
  `games/{g}.grupper` 403 (kun isGlobalAdmin skriver spil-dok). Fladen: ingen href/innerHTML af
  grupper-data; holdlink bygges af `teamInfo(...).short` fra game.teams, ikke fra grupper. puljeFacit.js
  begge sider: kun kommentarlinjer (diff filtreret for ikke-kommentar = tom, spejl identisk).

- **Fasekampe-callables (D9, haandbold-d9puls a273a56, 2026-11-03): RENT bortset fra aftryk-fundet — 84
  emulator-checks.** `opretFaseKampe`/`retFaseKampKickoff` (index.js ~L1214/L1241): `requireAdmin` første linje
  → anonym/pending/spiller/uden users-dok/`role:'Owner'` afvist, også TØR (ingen plan-læk). dryRun `'false'`,0,
  null,[false],{} → tør. Aftryk manglende/falsk/objekt/liste/genbrugt på anden plan → afvist. Holdnavne
  `__proto__`/`constructor`/`toString`/`<img>`/objekt/liste → "står ikke i holdlisten" (Map-opslag). Ekstra
  felter i kamp og kald (result, odds, points, round, id) kopieres ikke; skrevet dok har præcis 8 nøgler,
  kickoff som Timestamp, id `r8-den-nor` fra hbKode. Fortid, hviledag, sommertidshul, 49 kampe, SL/afsluttet,
  sti-trick i gameId/matchId afvist. Ret kickoff: gået i gang / facit → afvist. Bot: puljeBets læses kun når
  `nowMs >= puljeLockAt` (gameRecap.js:589), navne via sanitizeName. PoC: scratchpad sec-d9/callables.cjs
  (`node callables.cjs <udpakket src>`) + bot.cjs. Udpak branchen med `git archive <br> functions-platform |
  tar -x` og symlink node_modules — så rører PoC'en aldrig arbejdstræet.

- **Facit i hånden (D7, 680755b, 2026-11-02): RENT — 58 PoC-checks mod emulator, 0 fejl.**
  `saetFacitManuelt`/`frigivFacitTilSynk` (index.js ~L1141/L1170): `requireAdmin` er første
  linje → anonym/pending/spiller/uden users-dok afvist FØR læsninger. `dryRunFraKald` =
  `!== false` → `'false'`, 0, null, 'nej' og udeladt er alle tør. Skrivning kræver tør-kørslens
  `aftryk` (manglende/falsk/objekt/genbrugt efter skrivning → failed-precondition). Kickoff i
  fremtiden eller ulæseligt → afvist (lukker «tip efter facit» for hånd-vejen). Mål: '2', 2.5,
  -1, 100, {}, null, [2], true afvist (`Number.isInteger` 0..99). `slut` uden knockout, som
  streng/liste/false/0, afgjort `__proto__`/liste, færre mål, uafgjort slut, >99 afvist;
  ekstra nøgler i slut og i request (`resultatKilde`, `facitSatAf`, `ekstra`) kopieres IKKE —
  `facitSatAf` er altid `request.auth.uid`. gameId `g/matches/m` (gyldig dok-sti!) afvises kun
  fordi kamp-dokumentet ikke har `type:'football'` — admin-only, ufarligt. matchId
  `__proto__`/`constructor` → not-found (`docs.find(d.id===)`). Frigiv fjerner kun mærke+hvem/hvornår.
  Synk-kapløbet: `syncResultsCore` læser mærket igen i `runTransaction`; kamp gjort manuel
  MELLEM læsning og skrivning blev ikke overskrevet, kontrol-kamp blev skrevet, begge meldt uenige.
  Rules uændrede: spiller/pending kan ikke skrive/slette `resultatKilde`/`facitSatAf`/`result`
  (403), admin kan (200, bevidst). `facitSatAf` (admin-uid) læses af enhver `isApproved()` —
  uids er ikke hemmelige her. Strandet-besked med holdnavne når mail via `escapeHtml(afkort())`.
  PoC: scratchpad `sec-d7/{callables,ko-synk}.cjs` + `rules.sh`.
- **Fasekalender (D5, 2026-11-02): ingen ny angrebsflade.** `game.faser` er admin-seedet
  (games/{g} er isGlobalAdmin-skrivbart), ingen klient-query ændret, ingen regel ændret.
  Fase-navne i Runde-Bottens prompt er admin-data, ikke brugerdata. `recapSystem` kaster ved
  manglende ankertekst (højlydt, ikke tavst).
- **Sportsprofil (PR #240, 07ebcb6+a4ea5ff, 2026-11-01): RENT.** `sportprofil-golden.mjs`
  kørt på HEAD → byte-identisk med testdata/sportprofil-golden.json (at facit stammer fra
  62e20aa er efterprøvet af modstanderne, ikke af mig). Kaldesteder UDEN profil, alle
  fodbold-only og derfor korrekte på standardværdien: scripts/maal-*.mjs,
  compute-/calibrate-*-elo.mjs, src/test/scenarie/superliga.js:74,
  e2e/fixtures/seed-e2e.mjs:152. Ingen server-sti uden profil. `fairOdds(p, NaN)` → NaN og
  `(p, null)` → intet gulv, men `min` kommer kun fra det kode-ejede register.
- **scripts/probe-ihf.mjs: RENT.** Kun GET mod hardkodede URL'er (intet fra Firestore),
  ærlig User-Agent, skriver kun med `--gem` til testdata/ og tmpdir med faste filnavne,
  ingen hemmeligheder. Fixtures bærer kun Drupals anonyme `form_build_id` (offentlig).
- **IHF-tekst til mail er allerede afbødet:** postbud.js L263/L276 `escapeHtml(afkort(…))`,
  og `afkort` fjerner URL'er. `IhfStrukturFejl.message` bærer rå fremmed tekst
  (status-attribut ubegrænset, 80 tegn af fejlsiden) — sikker i dag, skal stadig
  afkortes ved Drift-kortet. `<script>`/`<img onerror>` via `&lt;` bliver TEKST (React escaper).
- **3 MB naturlig side** (ægte + 3 MB lukkede tags): dag 12 ms, kamp 8–16 ms, fejlside 57 ms.

- **«Opdeling pr. runde» (D1 9a5a42e + D3 d382b4e, 2026-10-22): RENT.** Rules-suiten 299/299
  grøn; mod mains regler præcis de 2 nye tests røde. Mutation: `opdelingPerRunde` fjernet KUN
  fra create-listen → kun «seede ved tilmelding» rød; KUN fra update-listen → kun «skrive sit
  eget» rød — hver placering har sin egen røde test. Kontroller 200 på et dokument, der BÆRER
  feltet (ingen ratchet): favoriteTeam update+merge, fjern `forladt`, ny tilmelding. Læsning:
  liga-fælle 200, ikke-fælle 403 — feltet ligger i samme dokument som perRound/opdeling, så
  ingen ny læsekreds. Klienten (`ligaOpdeling.js:1327-1338`) typematrix via vite-node:
  array/streng/tal/null som felt, runde som array/streng, værdi streng/map `{toString:null}`/
  Infinity/NaN/bool, manglende talt runde → `null` («–»), INTET kaster; -0 → 0; ekstra nøgler
  (`constructor`, `toString`) ignoreres. Eneste kuriosum: to endelige 1.7e308 summer til
  Infinity → vises «Infinity» + stjerne (kun konsol-nåeligt). Ny information: rubrikker pr.
  runde for liga-fæller, der i forvejen kan læse perRound, sæson-`opdeling` (live-diffbar) og
  tips efter kickoff — ingen ny kategori; maaVises-vinduet (se Åbne observationer) får én
  rubrik-split mere.

- **PR 1 (7bf30ca, 2026-10-15): alle klientens præcise payloads 200** — registrering
  (`useAuthActions.js:46/124`), `updateDisplayName`, `updateProfile`-patch, deleteField på
  egen profil, `setUserStatus`, `approveUsers` (batch.set merge), `setGlobalAdminRole` (owner),
  `postLeagueMessage` (også via ægte SDK `addDoc`+`serverTimestamp()`), `createLeagueQuestion`
  (facit:null og udeladt), `updateLeagueQuestion` (label+points[+deadline]),
  `setLeagueQuestionFacit`, ret facit på afgjort, `saveLeagueQuestionAnswer` (create + update),
  `postLeagueComment`. Ratchet-kontroller 200: legacy-`id` retter navn/profil, globalAdmin
  godkender legacy-dok, owner fjerner legacy-`id`; forgiftet/200-tegns label kan få facit og
  rettes; legacy facit-map og acceptedAnswers-streng kan rettes. Samme script mod d0aa9df:
  præcis de 46 hul-checks skifter, intet andet.
  Inert, men accepteret: `acceptedAnswers` med map-ELEMENTER (200) — `lqNorm` har try på
  begge sider, og ingen flade renderer listen (grep). Ekstra felter på `questionAnswers`
  (200, ingen hasOnly) — læsere bruger kun uid/answer. `facit: ''` på åbent spørgsmål (200)
  åbner læsning af svar og lukker skrivning — ejeren kan ikke udnytte det (kan ikke svare
  bagefter); hygiejne: `facit.size() > 0`.

- **Triage 2026-10-15 mod d0aa9df: kontroller kørt og LUKKET.** players `totalPoints`/`perRound`/
  `slettet`, egen `role`/`status`, andres tip før kickoff, `system:true` på væggen,
  globalAdmin `id`/`name`-map på top-niveau-liga, sletning af afgjort spørgsmål, point/type
  på afgjort, første deadline i fortiden, nulstil facit, svar efter facit, pending-players-
  create: alle 403. Positive kontroller med klientens præcise payloads: alle 200. Gentag
  ikke uden en regelændring i de blokke.

- **`alarmMail` (postbud.js, 48d5212) er HTML-ren — med mutationskontrol.**
  Fjendtlige felter i besked/titel/type/gameId/spilnavn/test-displayName
  (`<script>`, `<img onerror>`, `<svg/onload>`, `"><a href=//evil>`,
  `javascript:`, uid i URL): eneste `href` er `https://tip.vejleaa.dk/admin?fane=drift`,
  ingen uid, ingen `https?://`-URL. Kontrol: fjernes `escapeHtml` om besked +
  URL-regexen i `afkort`, melder samme PoC script/img/uid/URL-læk. Ingen
  spiller-tekst når driftAlarmer.besked eller driftlog.besked i dag (alle
  meldAlarm-kald: konstanter, gameId fra SYNCED_GAMES, kampId fra doc-id/
  saniteret kildenøgle, tal; kort: tal + `err.message`). PoC i scratchpad:
  `mail.cjs <sti-til-postbud>` — kør mod en sed-muteret kopi.

- **perRound-0-nøglen (45a1b37, 2026-10-12): `laegTil` skriver nøglen med 0,
  når `taeller(info)` er sand. RENT, ikke blokerende.** Før/efter-PoC (gammel
  fil via `git show d93f641:…` i scratchpad + `superligaScoring.js` ved siden
  af, samme input til begge): (a) uafgjort tip — kommende, i gang, med
  Chance, `result:''` — giver INGEN nøgle før og efter; (b) fjendtlige
  `points` (`'0'`, NaN, null, `'abc'`, `[]`, `{}`, −0) på et AFGJORT tip giver
  nu `{r:0}` — nøglen afgøres af kampens facit, ikke af bettet, og værdien er
  0 → `ligaPoint` uændret; Infinity gav `{r:0}`/total 0 også FØR (`round1`);
  (c) `matchId` `__proto__`/`constructor` rammer Object.prototype i `byMatch`,
  men intet har `.result` → ingen nøgle (og rules-create kræver at kampen
  findes); (d) `round:'11'` (streng) lander under `uden` — uændret adfærd.
  `rundeSejre` lader ALDRIG 0 vinde (`bedst <= 0 → continue`), gameRecap
  regner kun summer. Skrivestien (`recalcPlayerTotal`, mergeFields, skriver
  altid) og rules (players L774/L817 denylist inkl. perRound; testet i
  functions/rules.test.js ~L3599) er urørt. Restlæk: se Åbne observationer.

- **`scripts/verificer-totaler.mjs` SKRIVER ALDRIG (BEKRÆFTET 2026-09-18, #109).**
  Kørt ende-til-ende mod en stub af `firebase-admin`, der logger HVER
  property-adgang og kaster på `set/update/delete/create/add/commit/batch/
  runTransaction/bulkWriter`. Hele kaldsgrafen var: `initializeApp` →
  `collection(games).doc(GAME_ID)` → `.collection(players).get()` +
  `.collection(bets).get()` → `db.getAll(users/...)` → `console.log` →
  `process.exit(v.fejl?1:0)`. Nul skriveforsøg, ingen skrive-property overhovedet
  rørt.
- **`GAME_ID` fra `workflow_dispatch` giver ingen sti-flugt (målt 2026-09-18).**
  `db.collection('games').doc(GAME_ID)`: `..` er IKKE et specialsegment
  (`games/../users/x` er en LITERAL sti med segmentet `..`), lige segmentantal og
  tom streng KASTER, `//` kaster. Ulige antal segmenter (`x/players/u1`) peger på
  et andet dokument, men læsningen er altid `<ref>/players` og `<ref>/bets` —
  altså altid INDE i `games`. Ingen vej til `users`-listning eller en fremmed
  top-collection. `GAME_ID` sendes via `env:`, ikke interpoleret i shell.
- **`continue-on-error: ${{ steps.tilstand.outputs.dry == 'true' }}` kan ikke
  give «skrivning med kontrollen slået fra» (rescore-bets.yml L97).** Samme
  output styrer BÅDE `DRY_RUN` på skrivetrinnet og blødheden på kontrollen (én
  vagt), `dry` sættes af en literal `echo` (ingen GITHUB_OUTPUT-injektion fra
  `SKRIV`, der kun bruges i `[ "$SKRIV" = "SKRIV" ]`), og
  `rescore-bets.mjs:47` er `process.env.DRY_RUN !== 'false'` — fejler lukket.
  Mangler outputtet, bliver kontrollen BLOKERENDE (`'' == 'true'` → false), ikke
  blød. `if: ${{ !inputs.gendan }}` er korrekt tom-streng-semantik.

- **Liga-spørgsmålenes afsløring (destilleret fra eget sag-afsnit):** væggens
  læsekreds er en DELMÆNGDE af svarenes læsekreds efter facit — også for et
  medlem, der kommer til efter opslaget — og `sov`-listen kan ethvert medlem
  regne ud af `memberUids` selv. `skalAfsloere` er ufølsom: rettelse, bottens
  egen markør og sletning giver alle `false`.
- **Invitations-mailens ØVRIGE felter (destilleret fra eget sag-afsnit):**
  `esc()` på `shortName || name` virker (kontroltestet — PoC'en ville have set
  den rå værdi), admins fritekst `intro` escapes, resten er faste konstanter,
  `poolSize = Number(x) || 6` kan aldrig blive en streng, og spil-opslaget er
  admin→admin (`read: isApproved()`, `create,update: isGlobalAdmin()`).
  Kun `href="${cta}"` var hullet — se VIRKER.
- **Forlad-modellen er genkørt mod 27cb861: 20/20 grønne PoC-checks.** Lukket:
  flaget kan ikke sættes (update, merge-set og create alle DENIED), ejer uden
  medlemskab giver `owns-league` og skriver intet, og `laast` er nu det delte
  `erKampLaast` (målt for seks kamptyper: facit-med-fremtidig-kickoff,
  live-med-fremtidig-kickoff, uden kickoff, ukendt kamp og passeret kickoff
  BEHOLDES nu; kun ægte kommende tips slettes). Positive kontroller grønne, og
  de er dem, der gør fundet troværdigt: en forladt spiller kan stadig FJERNE
  flaget (vende tilbage) og opdatere `favoriteTeam` med flaget uændret, og en
  ny spiller kan tilmelde sig rent.
- **`erAktivDeltager()` (27cb861) åbner intet og bryder ingen query.** Alle fire
  brugssteder er SKRIVE-grene (puljeBets create/update, bets create, bets
  update, liga-create) — ingen `allow read`/list, så der er intet
  "regler er ikke filtre"-problem og ingen get()-budget pr. dokument i en
  forespørgsel. Målt: fire lovlige skrivninger fra en aktiv deltager lykkes
  (bets create + update, puljeBet, liga-oprettelse), tre fra en forladt
  afvises, og hun kan stadig læse sit eget arkiv.
- **Et ikke-boolsk `forladt` (`'ja'`, `1`) kan stadig skrives af klienten og er
  INERT.** Serveren (`erForladt`) og de tre klient-gates
  (`useGame.js:103`, `useGames.js:126/128`) bruger alle `=== true`/`!== true`.
  `GamePage.jsx:123/140` er truthy-tjek, men de sidder inde i `{!isMember ? …}`,
  og `isMember` er `!== true` — grenen er uopnåelig. Hygiejne, ikke et hul.
- **`forladSpil`-callablen selv er ren på identitet og rækkefølge (2026-09-03,
  76c5e9b).** `index.js:1097` tager KUN `gameId` fra `data`; uid kommer fra
  `request.auth?.uid`, og `forladSpilCore` kaster `unauthenticated` som
  ALLERFØRSTE linje — ingen læsning betales for en anonym kalder. Ingen sti i
  data kan overstyre uid. `gameId` er ikke whitelistet, men fejler lukket:
  ulige sti-segmenter → argumentfejl → `internal`; et lige antal (fx
  `g1/players/u1`) rammer et players-dokument uden `status` → `not-open`.
  Fejlteksten `owns-league` afslører kun ligaer, hun selv ejer og er medlem af.
- **Forlad + vend tilbage giver IKKE en ny Chance i samme runde.**
  `setChanceCore` (chanceVagt.js:280-291) tæller åbne chancer på BETS i runden,
  og `forladSpil` beholder netop de tips, hvis kickoff er passeret — altså den
  brugte chance. Divergensen ligger et andet sted, se faldgruben om
  `erKampLaast`.
- **`syncPlayerLeagues`/`applyMembershipDelta` knækker ikke på et forladt
  players-dokument** (playerLeagues.js:43-52): den gør `ref.update({leagueIds})`
  på et dokument, den lige har `get`'et; `forladt` er uden betydning.
  Rækkefølgen i kernen (slet tips → arrayRemove → sæt flag) betyder, at
  bet-sletningerne er FÆRDIGE, før triggeren fyrer, så `applyBetLeagueDelta`s
  `batch.update` ikke rammer et slettet dokument.
- **Regel-vagterne i 74ff02d er MÅLT, ikke læst (2026-09-02).** 250/250 grønne
  mod emulatoren, og SEKS mutationer mod `RULES_FILE`-kopier — alle dræbt:
  `ingenIdNoegle()→true` (3 røde), `navnGyldigt()→true` (1), `ingenIdNoegle`
  fjernet fra UPDATE men beholdt i create (2), `navnGyldigt` fjernet fra
  ejer-update-grenen alene (1), `displayNameGyldigt` fjernet fra egen-update
  (1) og fra create (1). Hver vagt har altså sin EGEN røde test — placeringen
  er dækket, ikke bare eksistensen. Kontroltests grønne: ejer omdøber, ejer
  sætter `startRound`, create uden `id`, medlem forlader rent, displayName som
  streng. 16 egne PoC-checks oveni.
- **To bivirkninger af `navnGyldigt()`/`ingenIdNoegle()` — begge målt, begge
  uden for rækkevidde i dag.** (a) En spil-liga UDEN `name`-felt kan slet ikke
  opdateres af ejeren mere (`navnGyldigt()` er ubetinget, modsat
  `startRoundGyldig()`/`displayNameGyldigt()`, der begge er
  `!('x' in …) || …`). Alle spil-ligaer skabes af `createLeague`
  (gameLeagueActions.js L57-64) med `name` som streng, og create-reglen har
  altid krævet det — så feltet kan kun mangle via konsollen/Admin SDK.
  (b) Et dokument, der ALLEREDE har et `id`-felt, er frosset: ejeren kan ikke
  omdøbe, og et medlem kan IKKE FORLADE ligaen (`ingenIdNoegle()` står foran
  begge grene). `updateDoc(ref, {id: deleteField()})` virker (målt), men der
  er ingen knap for den. Findes der forgiftede dokumenter i produktion, er
  deres medlemmer låst inde — et scan af `games/*/leagues/*` for nøglen `id`
  hører til i udrulningsplanen.

- **Rettelsen 5c4b9e0 (pulje-reglen) HOLDER — efterprøvet, ikke læst
  (2026-09-01).** 241/241 i `functions/rules.test.js` + 30 egne PoC-checks mod
  emulatoren. Mutationstestet på fire måder, alle røde og alle fanget af
  repoets EGNE nye tests: (a) `afterDeadline()` → `!beforeDeadline()` → rød på
  null-testen; (b) `deltager()` fjernet → rød på ikke-deltager-testen;
  (c) tidssammenligningen fjernet → 4 røde; (d) den forkerte rettelse inde i
  `beforeDeadline()` (`gameLock() == null || …`) → rød på
  "null-deadline lukker STADIG skrivningen". Læse- og skrivevinduet har altså
  hver sin vagt, og det er BEVIST, ikke skrevet. Ingen anden regel i filen
  bruger en negeret tidsvagt (grep: alle `request.time`-sammenligninger er
  positive; de resterende `!`-led står på `request.resource`-prædikater i
  skrivegrene, hvor en evalueringsfejl fejler lukket).
- **`PuljeAfsloering.jsx` — den FØRSTE klient på cross-user-vejen — passer
  reglen (2026-09-01, 23 PoC-checks + 244/244 i repoets suite).** Klientens
  form er `getDocs(collection(games/{g}/puljeBets))` UDEN `where`, og den er på
  den rigtige side af asymmetrien: efter deadline lykkes den for en deltager
  (målt også ved 60 og 250 dokumenter — de tre `get()` i læsegrenen er
  konstante stier), før deadline afvises den, og det gør ALLE former uden
  `where(documentId())`. Kontroller grønne: manglende/`null`/tal-`puljeLockAt`,
  ikke-deltager, `pending`, anonym → afvist; eget dokument læsbart før deadline;
  skrivning efter deadline, `delete` og `points`/`correct`/`nedPoints`/
  `nedCorrect` i payloaden afvist. Klientens ur er irrelevant: `locked`
  (PuljeTip.jsx L148, `Date.now()`) styrer kun MONTERINGEN — reglen bruger
  `request.time`, så et ur stillet frem giver `permission-denied`, og et ur
  stillet tilbage viser bare ingenting. Komponenten mounts kun bag
  `isMember`-gaten i GamePage.jsx L121, så kalderen har altid et players-dok.
- **En AFVIST `getDocs` er TAVS i browserkonsollen — modsat en afvist skrivning.**
  Målt: en nægtet `getDocs` gav NUL `console.*`-output og ingen
  unhandledRejection med `.then/.catch` (uden `await`), mens hver nægtet
  `setDoc` printer `GrpcConnection RPC 'Write' stream error … PERMISSION_DENIED`
  med regel-LINJENUMMER. Et "fejl stille"-design på en LÆSNING er derfor ægte
  tavst; på en SKRIVNING er det ikke. Ingen tip-data i støjen.
- **`championship`-ELEMENTERNE er ikke type-vagtet i rules** (kun `is list` +
  `.size() == poolSize()`). Målt: en spiller KAN gemme
  `[{toString:null}, {a:1}, 'A'.repeat(50000)]`. `puljeAfsloering.js` er immun,
  og det er efterprøvet, ikke læst: `holdTilslutning` nøgler outputtet på
  spillets `teams` (giften bliver aldrig en række), `puljeScore` bruger kun
  `Set.has` (ingen `String()`, ingen `localeCompare` på picks), og
  `erAfgjort`/`enegaengerTekst` rører kun tal og uid'er. Fire PoC-checks grønne.
  Husk formen ved NÆSTE forbruger af `championship` — den er den klassiske
  `{toString:null}`-gift, og reglen stopper den ikke.
- **Navne-grænsen i afsløringen holder.** `navnAf` slår op i `useGameStandings`,
  hvis players-query er `where('leagueIds','array-contains-any', mine ligaer)`
  — målt: en deltager i en ANDEN liga er ikke i svaret, så en enegænger uden
  for ligaen bliver `'kun én spiller'`, aldrig et navn. Aggregatet ("1 af 13")
  er spillets, navnene er ligaens, og fladen siger kredsen ærligt
  ("Efter deadline er puljen åben for alle i spillet", PuljeAfsloering.jsx L114
  + FootballHelp.jsx). Udledning fra fladen ALENE kan ikke navngive en
  ikke-liga-fælle: ranglisten viser `rigtige`, aldrig picks. Devtools kan
  stadig (uid → `users/{uid}.displayName`), men det er den kendte, accepterede
  åbning — fladen tilføjer intet.

- **Identitets-bindingen i afsløringen er RETTET og mutationstestet
  (2026-09-01, 4ee45aa).** `PuljeAfsloering.jsx` L95 er nu
  `{ ...d.data(), uid: d.id }` — doc-id'et vinder, som på serveren
  (`functions-platform/gameScoring.js` L453/455 bruger `d.id`). Render-PoC:
  et dokument med id `u3` og feltet `uid:'me'` giver "kun Carla", ikke
  "kun dig", og ranglisten får tre forskellige rækker. Mutationen tilbage til
  `{ uid: d.id, ...d.data() }` gør PRÆCIS angrebstesten rød og lader
  kontroltesten (ægte enegænger → "kun dig") være grøn — PoC'en måler altså
  rettelsen og ikke sig selv. Samme mønster i `useGameStandings` L66/L85 er
  dækket ved kilden: players-reglen binder `uid` BÅDE ved create (L706) og
  update (L735).
- **Spilleren kan IKKE skrive sine egne pulje-point (16 PoC-checks, emulator,
  2026-09-01).** `firestore.rules` L907
  `!request.resource.data.keys().hasAny(['points','correct','nedPoints','nedCorrect'])`
  gælder BEGGE skriveformer: hvert felt for sig og alle fire på én gang afvist,
  ved create og ved update — også `points: 0` (nøglen, ikke værdien). Efter
  deadline afvises update, championship-ændring og delete, mens `getDoc` stadig
  lykkes (kontrol: PoC'en kan skelne "lukket" fra "alt er lukket"). Derfor kan
  `erAfgjort` (som kun ser på `correct`) ikke tvinges, og `puljeVindere`, der
  nu kårer på POINT, kan ikke forfalskes. Kun `Points` med stort P slipper
  igennem — der findes ingen læser af den nøgle.
- **Dubletter i `championship` kan ikke inflatere score.** Reglen tjekker kun
  `size() == poolSize()`, så `['A','A','A','A']` GEMMES (emulator-målt) — men
  `puljeScore` (src/lib/superligaScoring.js L502) dedupliker med
  `[...new Set(picks)]`, og `perfect` kræver desuden `valgte.length === antal`.
  Serveren bruger SAMME funktion (functions-platform/gameScoring.js L443/448),
  så klient og server er enige. Målt: 4×'A' mod facit {A,B} → `{correct:1,
  points:5}`; kontrol med fire ægte → `{correct:4, points:30}`.
- **Fremmede holdnavne i `championship` kan hverken skabe en række eller
  injicere markup.** `holdTilslutning` (puljeAfsloering.js L64) nøgler
  outputtet på spillets `teams`, så `'FC Onde'` og
  `'<img src=x onerror=alert(1)>'` forsvinder sporløst (render-PoC: præcis
  `teams.length` rækker, intet `<img>`, intet `onerror` i markup'en;
  kontrol: et ægte holdnavn giver en række). Talnævneren `antalTip` er
  `bets.length` og kan ikke pilles ved.
- **Fejltilstanden i afsløringen er tavs.** `PuljeAfsloering.jsx` L96
  `.catch(() => setBets([]))` logger intet og viser intet; L128 gør "afvist",
  "tom" og "henter" til samme skærmbillede. `PuljeTip` destrukturerer kun
  `{ standings, leagues }` fra `useGameStandings` (L130) og viser ALDRIG
  hookens `error`. Den ENESTE nye støj på pulje-fanen er hookens egen
  `console.error('useGameStandings (deltagere) fejl:', err)` — en FirebaseError,
  ingen tip-data.
- **Ingen anden forbruger mistede adgang ved deltager-gaten.** De eneste
  læsere af `puljeBets` er `PuljeTip.jsx` (eget dokument — egen-grenen er
  urørt, målt også uden players-dokument) og den nye afsløring; serveren læser
  med Admin SDK (`gameScoring.js` L400, `index.js` L1309) og rammes ikke.
  BEMÆRK dog: der er ingen admin-gren, så en globalAdmin UDEN players-dokument
  afvises — bygges der nogensinde en admin-flade over pulje-tippene, skal den
  gå gennem en callable.

- **`syncGameKickoffsNow`** (functions-platform/index.js L371): auth → rolle →
  `SYNCED_GAMES.find` → `Object.hasOwn(PROVIDERS, …)`. Intet bruger-input når
  skrivningen. `dryRun` fejler lukket i begge ender (kernens er den bærende).
  Selv med `dryRun:false` kan callablen IKKE genåbne en pulje.
- **Målt adgangsmatrix for synk-callables:** anon → `unauthenticated`, 0
  læsninger. pending, approved player og bruger UDEN users-dok →
  `permission-denied` efter PRÆCIS 1 læsning, 0 skrivninger, 0 fetch.
  owner/globalAdmin (også pending) når netværket (kontroltest grøn).
  Ondt gameId `../users/ejer` → `invalid-argument` efter 1 læsning, 0 fetch.
  → **timeoutSeconds ændrer ikke angrebsfladen**: budgettet er kun nåbart efter
  rolle-porten. Generelt: et hævet timeout er kun farligt, hvis autorisationen
  står EFTER det dyre arbejde.
- **Adgangsmatrix for admin-liga-medlemsstyringen** (`tjekMedlemsstyringAdgang`,
  gameLeagues.js L149-152): 17 afviste kaldere mod BEGGE kerner - uden auth,
  ukendt uid, `pending`, manglende `status`, `rejected`, godkendt spiller,
  liga-EJER, og en `pending` globalAdmin. Alle afvist efter PRAECIS 1 laesning og
  0 skrivninger; `memberUids` og maalets `status` verificeret uaendret bagefter.
  Kontroltest groen: approved `globalAdmin` og `owner` kommer igennem. Vagten har
  den rigtige form (`status !== 'approved'`, ikke `=== 'rejected'`), saa et
  manglende brugerdokument fejler lukket, og den staar FORAN de dyre laesninger.
  Kryds-spil: `leagueId` fra et andet spil -> `no-league`, det andet spils
  `memberUids` uroert. Liga-EKSISTENSEN tjekkes foer auto-godkendelsen, saa et
  ugyldigt leagueId ikke kan godkende nogen (som `redeemLeagueCodeCore`).
  Svaret bygges felt for felt (intet `...data`): `code` og `startRound`
  verificeret fravaerende, `displayName` type-vagtet og klippet.
- **`hentTipStatus`** er stærk-ved-konstruktion: `betByUid` er
  `Map<uid, Set<matchId>>` (picket kommer aldrig ind i processen), og både
  output og `manglende` bygges felt-for-felt — INGEN `...m`/`...u`-spread.
  Intet pick, ingen points, ingen privat e-mail forlader svaret. Samme gælder
  AI-fakta i `leagueQuestionRecap`.
- **`fieldMask: []` er en ÆGTE, bærende vagt.** Målt på wire-niveau:
  `readOptions.fieldMask = []` er TRUTHY → `request.mask = {fieldPaths: []}` →
  backend returnerer `exists:true` og `data() === {}`. Det hemmelige felt findes
  ikke engang i det RÅ snapshot-objekt.
- **`requireAdmin` er FØRSTE linje** i `sendBroadcastEmail`,
  `uploadBroadcastImage` og `sendGameTipRemindersNow` — ingen pending/menig når
  hverken data, SMTP eller Storage.
- **`syncXgCore`s skrive-omfang er RENT (PoC, 58e6bc7).** Objektet bygges felt
  for felt (`xgHome`, `xgAway`, `xgSyncedAt` — målt: præcis de tre), så fjendtlige
  ekstrafelter fra kilden (`result`, `odds`, `locked`, `points`) når aldrig
  dokumentet. `gameId` kommer fra `SYNCED_GAMES`, aldrig fra en kalder — ingen
  callable, ingen klientvej. En fabrikeret `sourceKey` (`../../users/offer`)
  skriver INTET: begge `resolveDocs` binder mod de indsendte `docIds`.
  `recomputeGameMatch` (index.js L118 `if (prevResult === nextResult) return;`)
  returnerer FØR alt arbejde, så en xG-skrivning udløser hverken point, Elo
  eller Runde-Bot. Ingen nøgle/URL i fejltekster (`HTTP ${status}`, `continue`).
  ÉN hærdning tilbage: skrivningen er `set(..., {merge:true})` og kan derfor
  OPRETTE et kamp-dokument; `batch.update` er husets vane netop som den vagt.
- **`teamsVagt`** (src/lib/seedFootball.js L348-374) er en ægte backstop, ikke
  pynt: forkert spil-fil, subcollection-sti, `../users/offer`, smuglet elo og
  fjernet hold gav alle ⛔ + exit 1 med intet skrevet. Kontroltest grøn: legitim
  farverettelse skriver PRÆCIS `teams` + `updatedAt`.
- **`londonTilUtcMs`/`kickoffMs`-regexerne** er fuldt ankrede med faste
  kvantorer → lineære. Målt: 500 000 tegn på ~1 ms. Ingen ReDoS.
- **Zone-vagten i `pulselive.hentKickoffs`** kaster FØR planen bygges → ingen
  delvis skrivning. Fanges pr. spil; andre spil kører videre.
- **Ingen hemmeligheder i synk-koden** (pulselive kræver kun Origin/Referer).
  App Check håndhæves ingen steder i functions-platform (konsistent,
  præeksisterende).
- **NaN-hærdningen af puljeLock-genåbningen holder** (6/6 kanter):
  `game.puljeLockAt !== undefined && (!Number.isFinite(nuMs) || nuMs <= nowMs)`.
  Fraværende felt → skriver (første udledning); `null`, uparselig streng, `0`,
  Timestamp med `toMillis()=NaN` → alle AFVIST.
- **Loop'et i `gameTipReminders`** (index.js L1078-1113) kan ikke dræbes af ét
  spil: hver del fanger sin egen fejl, OG kadence-beregningen er givet som
  FUNKTION → evalueres inde i try'et. **Brug det som reference** — modsat
  `naesteSweepFoerMs(Date.now())` (index.js L394), hvor argumentet evalueres FØR
  kaldet og uden for try'et, så et kast dræber sweepet for de resterende spil.
- **`runGameTipReminders` returnerer kun TAL** — ingen modtager-identiteter.
  Adresser går kun til console.error.
- **`getDocs(games/{g}/matches)`** er tilladt for enhver `isApproved()`,
  dokument-uafhængigt → ingen "regler er ikke filtre"-fælde.
- **Data er adskilt pr. Firebase-projekt**, så den delte regelfil giver ingen
  krydskontaminering (top-niveau `leagues` er tom på platformen → Tour-grenen
  dér fejler bare lukket).
- **`setChanceCore` er BEKRÆFTET RENT.** approved slipper igennem; pending,
  rejected, manglende `status`, manglende users-dok og manglende players-dok
  afvises. `stake`-fuzz (20 værdier: 9, 1e21, MAX_SAFE_INTEGER, '4', true, [],
  {}, NaN, 1e-7, 4n, 0.5) → kun heltal 0 og 1..8. Alle låse-varianter holder
  (kickoff passeret, ETHVERT live-felt inkl. 'afbrudt', facit i begge former,
  manglende/uparseligt kickoff, manglende runde). Gentaget identisk kald →
  `uaendret: true`, ingen skrivning.
- **Livescore trin 1 (9d7c1fa) rører IKKE produktion.** `livescoreHold.js` er en
  ren tabel + to rene funktioner; grep over hele repoet: den `require`'es KUN af
  `livescoreHold.test.js`. Ingen Cloud Function, ingen callable, ingen klient
  importerer den. Eneste netværkskald ligger i testen og i
  `scripts/maal-livescore.mjs`. `kampNoegle` kaldes ingen steder i produktionskode.
- **`kampDetaljer.js` (livescore trin 2) er BEKRÆFTET RENT på skriveomfanget.**
  MUTATIONSTESTET, ikke bare læst: erstattes `for (const felt of
  SKRIVBARE_FELTER)` (L494-496) med `Object.assign(skriv, svar.felter)`, lander
  `result`/`homeGoals`/`kickoff` i skrivningen; med filteret gør de det ikke.
  Den frosne liste ER altså vagten, og der er ÉN af dem. Begge skrivninger er
  `batch.update` — intet `set(merge:true)`, så en fremmed post kan ikke OPRETTE
  et kampdokument. Doc-id'et er `m.id` fra `allMatches`, aldrig fra kilden.
  Fjendtlige ekstrafelter i BÅDE `incidents/` og `info/` (`result`, `homeGoals`,
  `awayGoals`, `kickoff`, `points`, `evil`) når aldrig dokumentet.
- **`maal[]` kan ikke sprænges af kilden.** `kaedeOk` kræver
  `maal.length === facit` OG numrene 1..facit, og `facit` er VORES egne
  `homeGoals`/`awayGoals`. PoC: 999 fabrikerede mål mod facit 2-1 → `uenig`,
  intet skrevet. Kun hvis vores EGET dokument sagde 999-0, blev listen 999 lang
  (79 KB, scorernavne klippet til 40 tegn) — altså langt under 1 MiB, og kun
  admin kan skrive `homeGoals`. `heltal` er `/^\d{1,3}$/`, `tilskuertal`
  `1..999999`.
- **Kredsløbsafbryderen på 429/403 virker.** PoC: 403 på stage-kaldet → 1 kald
  i alt, `afbrudt:true`, intet skrevet. 429 på `incidents` med 3 kampe i køen →
  3 kald i alt (parret `Promise.all` når at fyre begge), resten sprunget over,
  allerede validerede kampe i batchen bevaret. Ingen unhandled rejection.
  RESIDUAL: afbryderen er PR. SPIL og PR. KØRSEL — nabospillet i samme sweep
  laver stadig sit eget stage-kald (og rammer så selv 429), og der er ingen
  persistent nedkøling mellem kørsler.
- **`syncGameKampdetaljerNu` lækker intet.** Svaret er `syncKampDetaljerCore`s
  tælleobjekt: otte tal + en boolean, ingen identiteter, ingen URL'er, ingen
  kilde-fritekst. Rolleporten (`owner`/`globalAdmin`) står efter PRÆCIS 1
  læsning og før `allMatches` og alt netværk; `gameId` slås op i den STATISKE
  `SYNCED_GAMES`, så et frit id ikke kan ramme et vilkårligt spil.
- **Kilde-fritekst når ALDRIG AI-prompten.** `gameRecap.js` L192-207 bygger
  `matches`/`udsatte` felt for felt (`home`, `away`, `score`, `surprise`) — der
  er intet `...m`-spread. `maal`, `scorer` og `oplaeg` findes ikke i fakta.
  Målscorernavne bruges kun i `FootballTip.jsx` som React-børn (escapes).
- **`selvmaal` + `detaljerVersion` (584d845) er BEKRÆFTET RENT bortset fra ét
  kast.** PoC kørt uden emulator (fake db + fetchFn, se PoC-opsætningen):
  `selvmaal` er `h.IT === 39` og derefter `m.selvmaal === true` — typeof
  BOOLEAN for alle giftige `IT` jeg prøvede (`'39'`, `' 39'`, `{}`,
  `{toString:null}`, `[39]`, `true`, `null`, `undefined`) og immun over for
  `Object.prototype.selvmaal = true`. Skrivningen indeholder præcis
  `detaljerSyncedAt, detaljerVersion, halvleg*, tilskuere, maal` — en kilde,
  der returnerer `result/homeGoals/awayGoals/kickoff` i incidents- eller
  info-svaret, får dem IKKE med (kørt). Loft (8 af 20 kandidater = 17 fetch),
  wall-clock-budget og 429-kredsløbsafbryder virker uændret EFTER versions-
  bumpet. En genhentning, hvor kilden har mistet `Incs`, skriver kun
  `detaljerAfvistAt/Grund` — de gamle `maal` overlever (kørt).

- **Efter-facit-detaljer i minut-jobbet (61a6e71) er BEKRÆFTET RENT — PoC kørt
  uden emulator (fake db + fetchFn).** `efterFacitDetaljer` er kun en
  genlæsnings-indpakning om `syncKampDetaljerCore`; ingen ny skrivesti.
  Målt: (a) 12 kampe med facit i SAMME minut → `valgte=8`, **17 livescore-kald**
  (1 stage + 2×8), altså præcis sweep'ets eget pr.-spil-loft — ingen ny
  kvote-spids; (b) en kamp, der ALLEREDE har `detaljerSyncedAt` + version 2,
  giver **0 livescore-kald** (filteret ligger FØR stage-kaldet, L556), så et
  flappende facit kan ikke lave en kald-storm; (c) 429 på 3. kamp →
  `afbrudt=true`, 2 skrevet, ÉT commit, ingen kald efter; (d) en kilde, der
  lægger `result/homeGoals/awayGoals/kickoff` i incidents-svaret, får dem IKKE
  med; scorernavnet er `rensTekst`'et (`Ondt <script>Navn` → `Ondt scriptNavn`).
- **Kilden kan ikke styre HVILKE dokumenter der røres.** `syncResultsCore`
  (superligaSync.js L166) gør `provider.resolveDocs(sourceKeys, current.keys())`,
  og SL's implementation (syncProviders.js L348-353) er `new Set(docIds)` +
  `kendte.has(k)` — værdierne er altså ⊆ vores egne pending-dokument-id'er.
  `rettede` arver den binding. PoC: `rettede: ['../../users/offer','r1-a']` →
  kun `r1-a` skrives (det fremmede id koster ét spildt `doc().get()` og falder
  på `!d.result`). `pendingMatches` filtrerer `result == null`, så en kamp kan
  kun stå i `rettede` ÉN gang — ingen genkaldsløkke.
- **Detalje-skrivningen kan ikke gen-udløse en afregning.** `recomputeGameMatch`
  (index.js L120-122) returnerer på `prevResult === nextResult`, og
  forbudslisten holder `result` ude af skrivningen. Ingen skrivekonflikt med
  Elo-vejen heller: `recomputeSeasonElo` (gameScoring.js) springer spillede
  kampe over (`if (matchOutcome(m)) continue;`) og rører kun FREMTIDIGE kampes
  `odds`/`elo*` — den netop afgjorte kamp skrives aldrig af begge veje.
- **Et livescore-429 kan ikke ramme facit-synken.** Trinnet ligger efter HELE
  `runScheduledSyncAll` og efter driftlog + `tjekLivePuls` for alle spil
  (index.js L389-453), afbryderen er per-invocation uden delt tilstand, og de
  andre kilder er andre værter. `meldAlarm` dæmper 6 t på doc-id
  `{gameId}_detaljerLukket`, som minut- og sweep-grenen DELER — ingen spam,
  men den først fyrede besked vinder i 6 timer.

- **Eid-cachen + liveMaalAf (f398627, delopgave 2-4) er BEKRÆFTET RENT bortset
  fra de to poster i VIRKER-listen.** PoC uden emulator (fake db + fetch-spion,
  se PoC-opsætningen). Målt:
  (a) **Skriveomfang:** `kortlaegEids` skriver KUN `{livescoreEid}` — også når
  stage-svaret bærer `result/homeGoals/awayGoals/kickoff/points/maal/
  detaljerVersion/livescoreEid:'../../admin'` på både stage- og event-niveau.
  Doc-id'et er `m.id` fra vores egen liste, aldrig kildens. `batch.update`,
  ikke `set` — en fremmed nøgle kan ikke OPRETTE en kamp.
  (b) **`SKRIVBARE_FELTER.includes('livescoreEid')`-vagten i kortlaegEids er
  en ÆKVIVALENT mutation** (samme form som forbudslistens tautologi): fjernes
  `if`'et, sker der intet. Fjernes derimod feltet fra listen, bliver `skriv`
  tomt, og Admin SDK'ens `update({})` KASTER (verificeret mod
  @google-cloud/firestore) → fanget af index.js' warn-catch, fallback til
  gammel vej. Fejler lukket og støjende.
  (c) **Giftigt kickoff på VORES kampdokument** (admin-skrivbart, ingen
  feltliste i rules) → kampen tælles `ukendt`, kørslen fortsætter (try'et i
  `noegleAfKamp`).
  (d) **`liveMaalAf` er ren og kaster ikke** på 13 fjendtlige `Pn`
  (XSS, ANSI-escape, RTL-override, nulbredde, NUL-byte, prompt-injektion,
  500 tegn) eller 9 ikke-streng-typer (`{toString:null}`,
  `{toString:()=>{throw}}`, Symbol, Object.create(null), array, tal, bool).
  Alt går gennem `navn()` → `rensTekst` (max 40, `<>{}[]\`` og kontroltegn
  væk). RESTEN ER UÆNDRET: `"`, `&`, U+202E og nulbredde overlever — ufarligt
  i React, farligt i et HTML-attribut eller en mail.
  (e) **Fremmede koder fejler i den SIKRE retning:** `IT:'62'` (streng),
  `Nm:3`, `Min:-5`, `Min:'9999'` giver alle ingen annulleret post.
  Uenighed pr. SIDE afviser (kørt: 1-0 mod 0-1 = uenig).
  (f) **`liveMaal: FieldValue.delete()` i syncResultsCore (L203) tilføjer
  INGEN ny eksponering.** Feltet ryddes i NØJAGTIG samme `batch.set` som
  `result/homeGoals/awayGoals/status:'finished'` — en kilde, der kan lyve om
  `finished`, skriver allerede FACIT, hvilket er uendeligt værre end at rydde
  en live-liste. Den nye `cur.liveMaal == null`-vagt giver højst ÉN ekstra
  skrivning pr. kamp (`delete` gør feltet fraværende → næste kørsel springer
  over), og `recomputeGameMatch` returnerer på `prevResult === nextResult`.
  (g) **Kald-regnskabet (påstand efterprøvet, ikke antaget):** kold cache =
  1 stage + 8x2 = **17 kald** (uændret fra før); VARM cache = **16** (stage-
  kaldet forsvinder helt, `mangler.length===0` returnerer FØR `fetch` og før
  `gameRef.get()`). Efter-facit-vejen: 7 → **6** kald for 3 kampe. Ingen nye
  kald nogen steder; kortlægningen genbruger sweep'ets ene stage-kald og
  giver mappet videre, så det aldrig hentes to gange i samme kørsel.
  (h) **Første sweep efter udrulning skriver Eid på HELE sæsonen i ÉN batch**
  — 132 ops (SL) / 380 (PL). Under Firestores 500-grænse, men kun 120 docs'
  headroom, og klienten validerer ikke selv (målt: 600 ops accepteres lokalt,
  serveren afviser). Samme kørsel fyrer 132/380 `recomputeGameMatch`-triggere,
  der alle returnerer på `prevResult === nextResult`. Chunk batchen, hvis et
  spil nogensinde får >500 kampe.
  (i) **`live`-stillingen kan ikke forgiftes af kilden:** begge providere
  filtrerer på `Number.isFinite(score.home/away)` (syncProviders.js L274,
  L554) FØR `live` skrives. `liveMaalAf` KASTER ganske vist på
  `live:{home:{toString:null}}` (`heltal` → `String()` uden try) — men vejen
  dertil er admin/script, ikke kilden. Samme klasse som `detaljerVersion`.
  Delopgave 5 bør pakke kaldet pr. kamp i try/catch, så ét forgiftet dokument
  ikke dræber live-løkken for hele spillet.
  (j) **`livescoreEid` og `liveMaal` kræver INGEN regel-ændring og lækker
  intet:** `games/{g}/matches` er `read: isApproved()` / `create,update:
  isGlobalAdmin()` (firestore.rules L194-203, L862-866) — en spiller kan ikke
  skrive dem, og indholdet er offentlige kendsgerninger (et fremmed kamp-id,
  målscorere i en kamp, der spilles lige nu). Ingen ny læse-query, så
  "regler er ikke filtre" er ikke i spil.

- **Live-mål-synken (f607272, delopgave 5-7) er BEKRÆFTET RENT på alt andet
  end de tre poster ovenfor.** PoC uden emulator (fake db + fetch-spion,
  se PoC-opsætningen); alle tal målt, ikke læst:
  (a) **Skriveomfang:** giftig stage-liste (`result/homeGoals/points`,
  `__proto__`, `Eid: '../../x' | {toString:null} | '1784451?x=1'`) + giftige
  incidents (`result/homeGoals/awayGoals/kickoff/points/locked/
  detaljerVersion/livescoreEid:'../../admin'/evil`, `toString:null`,
  `__proto__:{liveMaal:'PWN'}`) → skrevne feltnøgler PRÆCIS
  `['liveMaal','livescoreEid']`, URL'en kun cifre, ingen
  prototype-forurening, scorernavn `rensTekst`'et.
  MUTATIONSKONTROL kørt: svækkes `hentNoegler`s `/^\d{1,12}$/` til
  `eid == null || eid === ''`, når `../../v1/api/app/admin` BÅDE i URL'en og
  i `livescoreEid` — PoC'en kan altså se en læk. Bemærk: `noegler.get(n)`
  re-valideres IKKE i live-løkken (og heller ikke i `eidForKamp`), så
  `hentNoegler` er ÉN vagt for begge stier. En `gyldigEid`-linje i
  `eidForKamp` ville give den anden.
  (b) **Dokumentstørrelse er bundet.** `heltal` er `/^\d{1,3}$/`, så
  `live.home/away` ≤ 999 og `maal.length` ≤ 1998; `annullerede` klippes til
  `ANNULLERET_LOFT = 25` (loftet fra sidste gennemgang er landet — kørt med
  20.000 IT-62-hændelser). Målt værste dokument: **195.826 bytes** (999-999,
  40-tegns navne), altså under 1 MiB; 10 sådanne kampe i ÉN batch = 1,87 MiB,
  under commit-grænsen. Normal kamp: 2,7 KB.
  (c) **Giftige dokumenter fejler pr. kamp, ikke pr. kørsel.**
  `live:{home:{toString:null}}` blandt tre → `uparsede:1`, de to andre
  skrevet, ét commit. Giftigt `kickoff` → `ukendte:1`. `liveMaal` på
  dokumentet som `'x'`, `[]`, `{maal:{toString:null}}` → ingen kast.
  Et 6,6 MiB incidents-svar × 10 kampe: 668 ms, +107 MiB heap, skrivning
  stadig 2 KB pr. dokument. 50.000 niveauers nesting → `uparsede:1`
  (RangeError fanges).
  (d) **`erIGang` kaster aldrig** (11 typer kørt), men er sand for `live:{}`
  og `live:[]` — kun admin/script kan skrive dem; provideren skriver kun
  finite tal.
  (e) **Kredsløbsafbryderen dækker BEGGE kald — sweep-fejlen er IKKE
  gentaget.** 429/403 på STAGE-kaldet giver `afbrudt:true` efter 1 kald
  (stage-kaldet ligger inde i samme try, der sætter flaget), så index.js'
  `meldAlarm({type:'detaljerLukket'})` fyrer — modsat `kortlaegEids`, hvor
  alarmen forsvandt. 429 på 3. incidents-kald: 3 kald i alt, de to første
  kampe bevaret i batchen, ét commit. Kontrol grøn.
  (f) **Ingen felt-kollision mellem de to jobs.** Minut-synken skriver
  `live` med `batch.set(..., {merge:true})` og en felt-for-felt-payload
  (superligaSync.js L188/L272/L342); live-jobbet `batch.update` med kun
  `liveMaal`/`livescoreEid`. Ingen af dem skriver hele dokumentet. Racen
  "facit rydder `liveMaal`, live-jobbet skriver det bagefter" er mulig, men
  usynlig (klientens gate er `liveScore`, der er null ved facit) og heles af
  sweep'et, der kalder `syncResultsCore` UDEN `only` og har
  `cur.liveMaal == null` i skip-vagten.
  (g) **Reglerne er uændrede og skal ikke ændres.** `games/{g}/matches` er
  `read: isApproved()` / `create,update: isGlobalAdmin()` (L194-203,
  L862-866); `liveMaal` er offentlige kendsgerninger, og der er ingen ny
  klient-query — "regler er ikke filtre" er ikke i spil.
  (h) **`lv.fejl` i GameScheduleTab kan bære ~10 tegn KILDE-tekst.**
  `hentJson` fanger ikke `res.json()`, og Node skriver et udsnit af kroppen
  i SyntaxError'en: målt `"Unexpected token '<', \"<h1>Fejl: \"... is not
  valid JSON"` (55 tegn). React escaper, admin-only, ingen URL og ingen
  identiteter — noteret, ikke et fund. `rensTekst` slipper stadig U+202E og
  nulbredde igennem til `MaalPost` og til `aria-label`, som før.
  (i) **Loftet virker:** 25 kampe i gang → 10 valgte, 10 kald. Udvælgelsen
  er `slice(0, loft)` på `pendingMatches`-rækkefølgen (kickoff), så kampe
  nr. 11+ sultes deterministisk. Ikke aktuelt (PL's samtidige slutrunde er
  præcis 10). Callable-stien giver `only: alle` (hele sæsonen, ikke
  vinduet), så en kamp, der står fast med `live` sat og uden facit, æder en
  plads i loftet for evigt dér.

- **Genkørsel mod 6ed49aa: begge blokerende fund og alle bør-punkter fra
  f607272 er LUKKET (samme PoC'er, samme tal).**
  (a) **Stage-løkken er væk ved KILDEN, ikke afbødet:** live-løkken importerer
  ikke længere `hentNoegler`/`noegleAfKamp` og rører aldrig `livescoreEid` —
  kortlægning og #82-sletning er sweep'ets alene. Samme 150-minutters PoC:
  A (cachet id → 404) **0 stage-kald** (var 149), B (ukobbelig kamp) **0 kald
  i alt** (var 150 stage), C (kontrol, varm cache) uændret 150 incidents.
  En kamp uden gyldigt id tælles `ukendte` og er synlig i driftlinjen.
  (b) **Budgetterne summer nu under timeouten MED overløb.** Målt med
  simuleret ur: callable 89,99 s + 19,998 s = **109,99 s** mod 120 (var
  129,99); jobbet, to spil = **39,996 s** mod 60. Formlen
  `(T − N·KALD_TIMEOUT_MS − 5 s)/N` giver samme loft (55 s) for N=1..4 —
  overløbet er indregnet, så et tredje spil ikke længere sprænger den.
  RESTKANT: ved N≥6 bliver budgettet NEGATIVT → løkken bryder straks, 0 kald,
  og `liveMaalNiveau` siger 'ok' (den kræver `forsoegt > 0` for at advare) →
  tavs nul-kørsel. Langt ude, men det er den eneste vej, jeg fandt, hvor
  jobbet gør intet og melder grønt. Sæt et gulv på budgettet.
  (c) **`eidForKamp` whitelister nu map-værdien** (10 fjendtlige værdier →
  `null`; kontrol `'9999999'` → igennem), så URL-vagten står ét sted for
  begge stier i stedet for kun i `hentNoegler`.
  (d) **Skriveomfanget er smallere:** `LIVE_SKRIVBARE = ['liveMaal']`.
  Giftige incidents (`result/homeGoals/kickoff/points/locked/livescoreEid/
  __proto__:{liveMaal:'PWN'}/toString:null`) → skrevne feltnøgler præcis
  `['liveMaal']`, ingen prototype-forurening. Giftig kamp blandt tre →
  `uparsede:1`, de to andre skrevet, ét commit (uændret med ÉN try).
  (e) **Mutationstestet (30 grønne i baseline, 4 mutationer, alle røde):**
  per-kamp-try'et fjernet → 2 røde, heraf den NYE "et svar, der ikke er JSON,
  koster én kamp" — netop den vagt, der før kunne fjernes med grøn suite;
  `LIVE_SKRIVBARE = []` → rød; nedkølings-tjekket ignoreret → rød; pausen
  skrives aldrig → rød. Plukket er STADIG en ækvivalent mutation
  (`{ ...skriv }` = grøn), men kommentaren siger det nu selv.
  (f) **Nyt felt `livescoreLukketTil` på `games/{g}`** — endnu et felt uden
  affectedKeys-liste, der STYRER maskineri. En admin kan pause live-målene
  vilkårligt langt; det ses som `advarsel` på Drift-kortet, men
  `klokkeslaet()` viser kun HH.MM, så en pause til år 2099 læses som "prøver
  igen kl. 14.32". `Number({toString:null})` KASTER → jobbet dør for DET spil
  og bliver synligt som `st.fejl`. Fejler lukket, admin/script-only.
  Platform-suiten i arbejdstræet efter rettelsen: **983/983 grønne**.

- **Håndbold-VM del 3 (bb9758a/f78ebca, 2026-11-02) — RENT, gentag ikke:**
  (a) `afregnPuljeNu` (functions-platform/index.js:324): anonym/pending/player/
  leagueAdmin/uden users-dok afvist; `dryRun` = undefined/null/"false"/0/""/[]/{} →
  tør og INTET skrevet (heller ingen driftAlarmer-dok); gameId ""/"   "/null →
  invalid-argument, 42/{}/ukendt/`hvm/matches/s0` → `{settled:0}`, `__proto__` → 400.
  Én vagt (gameScoring.js:537) foran alle skrivninger; planPuljeAfregning læser kun.
  Dublet-gift `['DK','DK','DK','DK']` → 1 rigtig (puljeScore deduplikerer; reglen binder
  `championship.size()==poolSize`). 26/26 emulator (sec-d3/afregn.mjs).
  (b) deploy-platform.yml nye inputs: `seedSpil` (streng) går KUN via `env: SPIL` og
  `"$SPIL"`; 13 fjendtlige værdier (newline/tab+flag, `$( )`, backticks, `*`, citater)
  = altid argc 3. Det ægte script afviser ALLE med rc=1 før Firestore: `--skriv` →
  "mangler en værdi", `__proto__`/`constructor`/`toString` → ingen post
  (`Object.hasOwn` i seed-filer.mjs), `""` → "Mangler argumenter". `seedKampeSkriv` er
  boolean → `&&`-formen sikker. Shim: sec-d3/bin/node + wf.sh.
  (c) puljeRykMail.js + inviteTemplate.js: gift i name/shortName/sport/faser.bestemt/
  pulje.labels → 0 rå tags; kontrol med identitets-escape → 3 rå (escaperen bærer
  arbejdet). Tal går gennem puljeKonfig.tal(), ord gennem faste tabeller. SL/PL byte-
  identiske før/efter (sec-d3/p1.mjs, p1b.mjs). AI-prompten får `afgjort` via
  `AFGJORT_NAVN[...]` efter `AFGJORT.includes` (lukket liste).
  (d) wikiHent.mjs: ≥1000 ms mellem kald (målt 1001-1002), 429 → kast, ingen retry,
  UA uden e-mail, titel URL-kodet (URLSearchParams), cachenavn saniteret, faste
  ud-stier, ingen workflow/server kalder den; holdkoder bindes til holdfilen (kast ved
  ukendt). Data når kun prod via commit + SEED_FILER-post + workflow-flueben.
  (e) firestore.rules uændret, ingen ny klientskrivning (kun et httpsCallable).
- **Håndbold odds-loft 25 (D4, 6bd7380, 2026-11-03) — RENT, gentag ikke:** 320.000 paritets-
  checks (sec-d4c/paritet.mjs: server ⇄ src efter, og fodbold før ⇄ efter i begge ender, 8
  game.sport-giftværdier) → 0 afvigelser; kun `{sport:'haandbold'}` giver loft (25/25), alt
  andet null. Golden (`npx vite-node scripts/sportprofil-golden.mjs`) = testdata-filen, og
  testdata-filen uændret mod main. Kaldesteder for prisning: kun superligaSeed.buildMatch og
  gameScoring.js:272, begge via oddsParametre. Invitationens loft-tekst er kode-tal gennem
  esc(). historik-scriptets filnavne kommer fra kode (gemteFiler-regex på readdir), wikitekstens
  afsnitsnavn går gennem escRe, `titler.includes` (ikke objektopslag) → ingen __proto__-vej;
  `--ud` er operatørens sti; intet workflow kalder scriptet; parseScriptArgs afviser ukendte flag.
- **Håndbold-VM D6 (fb7072f, 2026-11-03: hvm2027 skjult + seedGames-tør-kørsel) — RENT, gentag ikke:**
  (a) ÆGTE `scripts/seed-games.mjs` mod jar-emulatoren (sec-d6/prep.mjs seeder main's fire spil
  + admin-valg; snap.mjs sammenligner data OG updateTime): uden argument → DB byte-identisk;
  `--write`/`--skriv=true`/`--SKRIV`/`-skriv`/`--dry-run`/`--skriv x` → rc=1 før firebase-admin;
  `--skriv` → kun hvm2027 oprettet (joinable:false, status open, ingen sync/season/puljeLockAt),
  de fire andre identiske inkl. updateTime (uændret = skrives ikke). Spil-docs uden for listen
  røres ikke (ingen sletning). Workflow-blokken renderet med shim (sec-d3/bin/node): false → argc 1,
  true → `[--skriv]`; kun booleans i steppet, ingen streng-input → ingen injection-flade; eneste
  kalder af seed-games.mjs er deploy-platform.yml:198. (b) seed-football `--game hvm2027` tør →
  0 nye kampe, teams ikke skrevet. (c) Regler (firestore.rules uændret) mod skjult hvm2027,
  28/28 (sec-d6/rules.sh): pulje-tip UDEN puljeLockAt → 403 (fejler lukket — glemt deadline =
  pulje aldrig åben, ikke snyd); kontrol efter admin sætter deadline → 200; 3 hold/points/andens
  tip/efter deadline → 403; kamp-tip efter kickoff/forkert doc-id/andres før kickoff → 403;
  spiller sætter joinable/puljeLockAt/odds → 403; pending læser/tilmelder → 403. BEVIDST åbent:
  approved læser spil-dok + kampe + odds og kan tilmelde sig det skjulte spil (se VIRKER,
  deltager-gaten). Rest (ikke hul): ingen server-vagt binder admins håndsatte `puljeLockAt` ≤
  første kickoff for et spil uden kickoff-synk — admin-tillid, skal stå i Release-planen.

- **Combi-hullet (haandbold-combi cd84718+c4516a5, 3/11 2026) — RENT.** Ingen ny callable,
  ingen rules-/afhængighedsændring, rescore-bets.yml kun kommentarer. Triggeren læser nu bets på
  HELE rundens kampe (`in`, bidder af 30) og recalc'er alle deres uid'er, men genscorer kun
  `bet.matchId === matchId`. Ikke angriber-nåeligt: matches er admin-only, bets kræver
  `erAktivDeltager`+`uid_matchId`+kickoff-`get` (matchId SKAL være en ægte kamp), points
  urørligt. Recalc er deterministisk af server-skrevne `bets.points` → ingen ny pointvej.
  Genopstandelse af selv-slettet players-dok (VIRKER-listen, #221-klassen) sker nu blot TIDLIGERE
  i runden — samme spiller, egne bets, ingen ny klasse. verificerTotaler D0: rundenøgle +
  navn med `\n::error::`/`\n✓ Ingen fejl` i perRound/opdelingPerRunde/matches.round giver 0
  linjer i kolonne 0 (`rent()` står om noter, `runde ${rent()}` og navne). PoC:
  scratchpad/sec-combi/poc.mjs (importér lib direkte, ingen deps). Rest: `udenTip` tæller
  kuponkampe UDEN kickoff-filter → i en igangværende, afvigende runde afslører den offentlige
  Actions-log, om en spiller har tippet en FREMTIDIG kamp (antal, ikke valg). Bemærkning.

- **scan-navne (3bc1ac5, 2026-12-26) — læs-kun og log-injektion RENT.** Korsel-testens
  ALLOWLIST-stub (kun `collection().get()`/`collectionGroup().get()`) fanger skrivninger:
  mutanter med `.doc().set()` og `batch().commit()` → TypeError exit 1. Navne går gennem
  `JSON.stringify` (q) → `\n`/`\r`/ESC escapes; mutant uden q gav `::error::` i kol 0
  (kontrol). U+0085/U+2028/U+009B slipper igennem q (runneren splitter formodet kun på
  `\r`/`\n`). Workflow: `contents: read`, ingen inputs, secret via env+printf, `npm ci`
  FØR secret'en findes. PoC: scratchpad sec-navne/poc.mjs (genbruger korsel-stubben ved
  at regex-udtrække `String.raw`-blokkene fra testfilen + spejl-dir til mutanter).

- **PL-foråret PR1 (601d1e4, 27/12 2026: halvsæson-pulje afregnet af synken, elo-undtagelse i
  teamsVagt, !exists/finished-vagt i syncStandingsCore) — RENT, gentag ikke:** firestore.rules og
  .github uændret. (a) `afregnVedKomplet` (superligaSync.js:612) mod jar-emulator med ÆGTE
  settlePuljeBets, 14/14 (scratchpad sec-foraar/poc.mjs): played 37 / fremmed navn / dublet-række /
  delt rank 4 / 21 rækker → intet afregnet, intet stempel; komplet → afregnet + `puljeAfregnetAt`;
  3 SAMTIDIGE kørsler uden stempel → byte-identiske points/bonusPoints/totalPoints (settle skriver
  absolutte værdier: update points + set bonusPoints, så dobbelt-afregning er ufarlig); efter stempel
  + ændret tabel → ingen genafregning; status finished → frosset, intet skrevet; uden spil-dok →
  intet oprettet; SL-form og `officielKampe:"38"` → synken afregner ikke. Mutant (played-tjek +
  stempel-vagt fjernet i kopi) → 6 FEJL: PoC'en ser det. Afregning tjekker IKKE puljeLockAt —
  uopnåeligt (lock = R20, tabel komplet efter R38), admin-tillid. (b) Regler mod forårs-config,
  11/11 (sec-foraar/rules.mjs, REST+usigneret JWT): spiller skriver standings/puljeAfregnetAt/
  status/points/bonusPoints → 403, pending tilmelder → 403, tip efter/uden puljeLockAt → 403,
  kontrol-tip før deadline → 200. (c) `eloKanAendres` 16 fjendtlige kickoffs (NaN, Infinity,
  {seconds:NaN}, "garbage", null-element, homeGoals 0, kickoff==nu) → alle nej; tom liste → ja;
  elo+short → stadig afvist. Rest: en kamp med `live`-objekt men fremtidigt kickoff tæller som
  ikke-startet. Privilegie-note: elo kan nu ændres via seedTeams-WORKFLOWET (repo-write) før første
  kickoff — før krævede det lokalt --overskriv-hold. (d) Synk-config (competitionId/season) kommer
  fra SYNCED_GAMES i kode (index.js:702/991/1037/1198), ikke fra doc → ingen SSRF-flade.
  (e) Alarm-besked med kildens holdnavne går gennem escapeHtml i postbud.js:265.
  Rettelses-commit 0f1d29a: rører ingen rules/functions-kode/src/lib (kun test i functions-platform);
  workflow-ændringen er KUN input-description (YAML parser, ingen run:-blok) og bærer nu privilegie-
  noten + Ompris-kravet (også drift.md). UI-grene (PuljeTip foreloebigNed, PuljeAfsloering fraFacit)
  viser kun eget tip mod offentlig facit efter sæsonslut — ingen ny læsning. Kan-fund 1 (live-objekt
  i eloKanAendres) og 3/4 står uændret åbne som kan.
- **Forårs-invitationen (5a2deb9+20cda8b, 2026-12-28).** `sendBroadcastEmail`: `requireAdmin`
  stadig første linje; modtagere er admin-valgte (var de også før). `invitationsFejl` er en
  STRAMNING: 16 link-former kørt — `/spil/<andet>`, `?x=1`, `#@evil`, trailing `/`,
  `tip.vejleaa.dk.evil.com`, `tip.vejleaa.dk@evil.com`, `/tilmeld@evil`, `/tilmeldx`, `/admin`
  afvises; `/tilmeld/../../admin` accepteres (samme vært, admin-afsender, harmløst). `spilNavn`
  kommer fra spil-dokumentet og escapes (`<img onerror>` ude). Ingen nye læsestier: kun
  `players` + `users` + admin-læst `userContacts`; spiller kan ikke liste/læse andres
  userContacts (403), ikke sætte `forgaenger` på et spil (403), ikke oprette andres players-dok.
  `forgaenger`-id kommer fra admin-skrevet spil-dokument. Testfixtures bruger kun @x.dk.

### E2E mod emulatorer (destilleret sep 2026 fra to sag-afsnit)
- **Emulator-fixturen kan ikke nå produktion — målt, ikke læst.** `.env.e2e`
  gælder kun `--mode e2e`, og begge deploy-workflows kører `npm run build` uden
  mode og skriver deres egen `.env`; emulator-grenen (`src/firebase.js:40-43`)
  tree-shakes væk ved `VITE_USE_EMULATORS=false`. `dist-e2e-*/` og `e2e/.auth/`
  er gitignored. CI's e2e-job har NUL `secrets.`-referencer. App Check er
  dobbelt-gated (site-key OG ikke-emulator).
- **Gemte e2e-logins er værdiløse uden for emulatoren:** `{"alg":"none"}`,
  `aud`/`iss` = `demo-vm2026`, `apiKey: demo-key` — de ægte projekter er
  `tour-85928`/`spil-89af9`. De KAN lække via `playwright-report/`-traces i et
  PUBLIC repo; accepteret, fordi der ikke er prod-data i dem.
- **To varige lærdomme fra fixturen** (resten var engangs-fakta):
  EJEREN kan læse ALLE players-dokumenter (`allow read` starter med
  `isGlobalAdmin()`), så "ejeren mangler i stillingen" beviser INTET om en
  læseregel. Og en negativ assertion på en fixture uden ofre er tom:
  `stilling.spec` består stadig, hvis `where('leagueIds','array-contains-any')`
  fjernes fra `useGameStandings.js:63`, fordi begge dokumenter i fixturen
  opfylder reglen. En "regler er ikke filtre"-test SKAL have et dokument, som
  reglen ville afvise.
- **`page.route('**/forladSpil')` (#219, 1f19c9c) fejler LUKKET, også i et
  fejlkonfigureret byg.** Globbet matcher BÅDE emulatorens
  `localhost:5001/<projekt>/europe-west1/forladSpil` og produktionens
  `europe-west1-<projekt>.cloudfunctions.net/forladSpil` — men `route.fulfill`
  betyder, at requesten ALDRIG forlader browseren. Værste tilfælde er derfor en
  test, der lyver om hvor den kørte, ikke et prod-kald. Forlad-flowet har ingen
  anden udgående skrivning: `leaveGame` (gameActions.js:317-339) kalder KUN
  callable'en; klienten sletter intet selv. `vendtilbage.spec` derimod skriver
  ægte gennem reglerne (`joinGame`, gameActions.js:74:
  `{forladt: deleteField(), forladtAt: deleteField(), joinedAt}`) — den vej er
  IKKE opsnappet, men dobbelt spærret uden for emulatoren (byg-flag +
  `alg:none`-token for `demo-vm2026`), og skrivningen rammer kun ens eget
  players-dokument.
- **`erLokalVaert` + `GOOGLE_APPLICATION_CREDENTIALS`-nægtelsen i
  `seed-e2e.mjs:49-65` er nu ON — og vagten står FØR første `fetch`/`ventPaa`.**
  Regexen strippper kun `[v6]:port`; værter uden port, `127.0.0.1.evil.com:80`
  og versaler falder alle igennem til afvisning (fejler lukket). Det lukker den
  gamle sink-PoC-observation. Genlæs vagten, hver gang seedet ændres — den er
  det eneste, der skiller et E2E-seed fra en fremmed emulator.
- **KORREKTION til "e2e/** importeres af intet i src/":** det gælder ikke
  længere. `src/test/scenarie/superliga.js:28`, `GamesPage.scenarie.test.jsx:7`
  og `FootballTip.*.test.jsx` importerer `e2e/fixtures/konstanter.mjs` — som
  rummer dummy-ADGANGSKODER (`e2e-hemmelig-*`). Efterprøvet 2026-09-04: alle
  importører er `*.test.*` eller `src/test/`-scenariefiler, som selv kun
  importeres af tests, og `grep -rl "e2e-hemmelig" dist/assets` er TOM. Vagten
  at gentage ved næste ændring: bliver konstanterne importeret af en fil under
  `src/`, som app-koden kan nå, ryger adgangskoderne i bundtet.

- **Fladedækningen (PR #214, 487fe39) er ren — hele kæden efterprøvet.**
  `src/data/fladeDaekning.json` (116 KB, 438 elementer) indeholder KUN
  kildekode-afledt data: `fil:linje:kolonne`, tag/type, komponentnavn, statisk
  tekst (aria-label/title/placeholder/knaptekst/data-testid) og TESTFILNAVNE.
  Gennemsøgt: nul URL'er, nul hemmeligheder, ingen ægte mailadresser — de fem
  hits (`din@email.dk`, `mor@example.com` m.fl.) er placeholder-attributter,
  der allerede står i kildekoden. `flet()` skriver kun `post.testfil`, ikke
  `post.test`, så testNAVNE (som står i NDJSON-loggen) når ALDRIG filen.
  Marginal lækage mod status quo ≈ 0: `testReport.json` (669 KB, i produktion
  siden juni) rummer allerede alle 4169 testnavne og filstier, og AdminPage-
  chunken er alligevel hentbar af enhver med bundtet.
- **Tappen i `src/test/setup.js` når ikke produktion (BEKRÆFTET på et byg).**
  `VITE_PLATFORM_MODE=true vite build` → grep i `dist/assets`: `EVNE_LOG`,
  `kildeKaede`, `_debugSource`, `ndjson` findes IKKE i noget chunk (kun
  react-doms eget `__reactFiber`-navn). `setup.js` hænger alene i
  `vite.config.js:45` `test.setupFiles` og importeres af intet i `src/`.
  Kontroltest kørt begge veje: uden `EVNE_LOG` oprettes ingen `.evne-log`
  (tappen er inert), med `EVNE_LOG` skrives NDJSON'en — så grønt betyder
  noget her. `EVNE_LOG` sættes kun af `build-test-report.mjs`, og
  `fs.rmSync` dér rammer en FAST sti (`ROOT/.evne-log`), ikke env-værdien:
  ingen sti-flugt at hente. Loggen er gitignored og slettes efter kørslen.
- **`test-report.yml`s udvidelse til tre filer flytter ingen privilegie-grænse.**
  Triggere er stadig kun `workflow_dispatch` + `schedule` på `main` (ingen
  `pull_request_target`, ingen fork-vej til `contents: write`-tokenet),
  ingen `secrets.`-reference, og den nye vagt fejler LUKKET: tom log →
  `build-test-report.mjs` `process.exit(1)` FØR `git add`, og
  `totals.aktiverede === 0` fanges igen i workflow'ets eget node-tjek.
  `@babel/parser@7.29.7` er kun løftet fra transitiv til direkte devDep:
  ÉN lock-post, `dev: true`, samme version, ingen ny undertræ.
- **Fladevagten i CI (#215) flytter ingen privilegie-grænse — KØRT.**
  `scripts/flade-vagt.mjs` er ren læsning uden `--opdater`: kørt mod repoet med
  `EVNE_LOG` på en tom mappe gav exit 1 og md5 UÆNDRET på både
  `flade-basislinje.json` og `flade-undtagelser.json`. ci.yml:48 kalder den
  uden flag. Env-variablen bruges kun til at LÆSE (`readdirSync`); skrivestien
  er en fast konstant udledt af scriptets egen placering — ingen sti-flugt.
  `scanTrae` PARSER kilden (@babel/parser), importerer/eksekverer den ikke.
  Fejler LUKKET i alle prøvede retninger (PoC:
  `scratchpad/poc.mjs`-mønstret, `vagt()` kaldt direkte): tom log → rød,
  opdigtet nøgle i basislinjen → rød ("kan skrumpe"), `undtagelser` som objekt
  → TypeError → exit≠0, undtagelse uden `noegle` eller med tom/0-begrundelse
  → rød. `JSON.parse('{"__proto__":…}')` forurener ikke `Object.prototype`.
  Beskederne indeholder kun fil:linje, tag, komponent og JSX-tekst — repoet er
  PUBLIC (`api.github.com/repos/cvejleaa/tour` → `"private": false`), så CI-
  loggen afslører intet, kildekoden ikke allerede viser. `.evne-log/` er
  gitignored (`.gitignore:54`) og uploades ikke.
  **Den ene evasion, der virker (og er tilsigtet):** basislinjen tjekkes kun
  for at kunne SKRUMPE, aldrig for at VOKSE — skriver en PR-forfatter det nye
  urørte elements nøgle direkte ind i `flade-basislinje.json`, er vagten grøn
  UDEN begrundelse (undtagelseslisten kræver en). Kun review ser det, og der
  er ingen CODEOWNERS. Ufarligt i trusselsmodellen (kun ejeren merger), men
  hvis vagten skal kunne stå alene: gør en VOKSENDE basislinje rød.
- **E2E-tappen (#216, e851601) er ren — PoC kørt, med kontroltest begge veje.**
  `e2e/fixtures/evne.mjs:20-32` eksponerer `window.__evneLog` og injicerer
  `INIT_SCRIPT` fra `evneKaede.mjs` — men KUN når `EVNE_LOG` er sat, og den
  sættes kun i `ci.yml:46` (Vitest) og `build-test-report.mjs:43`. NUL deploy-
  workflow sætter den (grep hele `.github/`), og begge deploy-jobs kører `npm
  run build` uden mode/NODE_ENV, så dev-runtimen med `_debugSource` og
  absolutte build-stier kan ikke nå produktion. `e2e/**` importeres af intet
  i `src/`. Uden `EVNE_LOG` er fixturen ren gennemstilling — ingen binding,
  intet init-script, heller ikke i ci.yml's E2E-job.
  **Den generelle lærdom: et `exposeBinding` er en Node-funktion i hænderne på
  sidens JS — vurder det som en callable uden auth.** Denne er indesluttet i
  tre lag, alle PoC-bekræftede
  (`scratchpad/poc-evne.mjs`-mønstret, `tilPost` + `flet` kaldt direkte):
  (1) filstien er `path.join(EVNE_LOG, 'e2e-<workerIndex>.ndjson')` — env +
  et Playwright-heltal, INTET fra siden; (2) `JSON.stringify` escaper `\n`,
  så en fjendtlig `fileName` med linjeskift kan ikke injicere en ekstra
  NDJSON-linje; (3) `flet()` (`fladeDaekning.mjs:55`) kræver, at nøglen findes
  i det kilde-scannede inventar, så opdigtede filer/stier uden for roden
  (`/home/runner/.npm/...`) falder på gulvet, og kun `post.testfil` (relativ)
  skrives — testNAVNE og absolutte stier når ALDRIG `src/data/fladeDaekning.json`.
  Kontroltest: ægte post → `aktiverede=1`; samme post med `type:'submit'` mod
  et click-element → 0. Init-scriptet sender kun `{type, kilder}` — lytteren
  på `input`/`change` sender ALDRIG `value`, så e2e-adgangskoder lækker ikke.
  `addInitScript` gemmes ikke i `storageState`, så `e2e/.auth/*.json` er urørt.
  Rå-loggen `.evne-log-e2e/` er gitignored (`.gitignore:55`), slettes efter
  kørslen, og `test-report.yml` har NUL `upload-artifact`.
  Restrisiko (accepteret): et ubundet kald til `__evneLog` i en løkke kan
  OOM'e Node — DoS mod vores egen CI, ikke mod data.
- **Render-tappen (#222, c4688a5) er ren — PoC kørt.** MutationObserver i
  `src/test/setup.js` (inde i `if (process.env.EVNE_LOG)`) og i
  `evneKaede.mjs` INIT_SCRIPT. `src/data/fladeDaekning.json` fik kun to NYE
  felter: `renderAntal` (heltal 0-21, antal testFILER — ingen navne) og
  `status` ∈ {roert,vist,aldrig}. Kontroltest kørt (scratchpad/poc/flet.mjs):
  render-post med `test:'HEMMELIGT'` → navnet står IKKE i output;
  `/etc/passwd:1:1` og `../../x.jsx:1:1` krediterer 0 (inventar-match kræves
  også på render-grenen); `antalInteraktioner([kun render]) = 0`, så en død
  klik-tap kan ikke gemme sig bag en levende render-tap i tom-log-vagterne
  (build-test-report + flade-vagt bruger nu `antalInteraktioner`, ikke
  `poster.length`) — det er en HÆRDNING mod #215-udgaven.
  `grep dist/ renderNoegler|__evneLog|EVNE_LOG|_debugSource|ndjson` = TOM på
  et friskt byg af branchen; det ene `kildeKaede`-hit er et TESTNAVN i den
  præeksisterende `testReport.json`.
- **Render-tappens omkostning MÅLT (svar på "kan en stor DOM hænge CI?"):
  ~9 µs pr. DOM-node, LINEÆRT** (scratchpad/poc/perf.mjs, jsdom + fake
  fibers): 1.000→25 ms, 20.000→215 ms, 50.000→434 ms; 20 re-appends af et
  5.000-node undertræ = 580 ms. Ét React-undertræ giver ÉN addedNode
  (bekræftet), så `querySelectorAll('*')`-vandringen er nødvendig og ikke
  kvadratisk. Ingen hængning; matcher husets 142,5 s mod 139,1 s. Gentag ikke
  denne måling — genbrug PoC-mønstret, hvis vandringen ændrer FORM.
- **depGraph.json på FIL-niveau (c96d6cc, #223) er ren — inkl. de to
  functions-mapper.** JSON'en rummer KUN `{id,gruppe}` for 290 stier,
  `[i,j]`-indekspar for 855 kanter og faste gruppenavne; nul filindhold, nul
  absolutte stier, nul afvigende tegn (målt: alle 290 matcher
  `^(src|functions|functions-platform)/` og `[A-Za-z0-9_./-]` og alle 290 står
  i `git ls-files`). Repoet er bekræftet PUBLIC (`api.github.com/repos/
  cvejleaa/tour` → `"private": false`, anonymt kald), så fil-niveauet tilføjer
  intet ud over det, GitHub allerede viser. `.json`/`.env`/`serviceAccount*.json`
  kan aldrig komme med: walk filtrerer på `\.(jsx?|mjs)$`.
- **`opløs()` kan ikke pege uden for repoet (BEKRÆFTET med fixture-PoC).**
  `import '../../../udenfor/hemmelig.js'`, `require('../../../udenfor/hemmelig')`
  og `'../../../../../../etc/passwd'` gav NUL kanter og NUL noder — vagten er
  `kendte.has(rel(to))`, og `kendte` fyldes kun af `walk()`. Kontroltest grøn
  (en symlinket fil INDE i træet dukker op som node, og et markør-filnavn inde
  i træet ses i outputtet, så PoC'en kan se en læk). Symlinkede MAPPER
  traverseres ikke (`Dirent.isDirectory()` er false for en symlink), og en
  symlinket FIL bidrager kun med sit in-repo NAVN — indholdet læses, men kun
  imports udtrækkes.
- **JSON-skriverens `__K__`-trick tåler fjendtlige filnavne.** `.replace('"__K__"',…)`
  rammer kun den EKSAKTE token med anførselstegn; `src/lib/__K__.js` kolliderer
  ikke, `x").js` bliver escaped af JSON.stringify, og outputtet parser rent
  (målt på fixture). `</script>` er umuligt i et stinavn (skråstreg). DepGraph.jsx
  har ingen `dangerouslySetInnerHTML`/`innerHTML`/`eval`; alle data-værdier går i
  JSX-tekstbørn, `<title>`, `aria-label` og `data-id` — React escaper alle fire.
  `url(#dep-arrow*)` er statiske marker-id'er, ikke data.


- **Superligaens kickoff-synk — hele vagt-batteriet kørt mod ÆGTE data
  (2026-09-06, e864244).** Harness: den ægte `syncKickoffsCore` + `PROVIDERS.superliga`
  mod fake-db seedet fra `scripts/superliga-fixtures.json` og det ægte API-svar
  (93 notstarted-events, `round` som STRENG). Kontroltest FØRST: uændret kilde →
  0 ændringer / 0 mangler (bevis for at kortlægningen rammer 93/93), og legitim
  +2t-flytning → præcis 1 `update`. Derefter grønt hele vejen:
  genåbning (passeret → fremtid) afvist, 0 skrivninger; <48t → skrives MED alarm
  (negativ delta, altså fortid, er dækket af samme udtryk); kamp med `result` →
  `spillet`, urørt; manglende `startDate` på en kamp med gemt tid → KASTER, intet
  skrevet; opdigtet kamp → `mangler`, ingen create (`batch.update` + fake-db, der
  fejler som Firestore); `__proto__`/`constructor` i et event → output har KUN
  `sourceKey`+`kickoff`, `Object.prototype` uforgiftet.
  **Dublet-nøgler (samme kamp to gange i svaret) er fail-closed:** begge poster
  havner i `aendringer` og sidste skrivning vinder, MEN genåbnings-filteret er
  ID-baseret (`!genaabninger.includes(a.id)`), så er ÉN af dubletterne en genåbning,
  droppes BEGGE. Eneste rest er kosmetisk: tælleren "N kamptider rettet" tæller
  dubletten dobbelt. PoC: `scratchpad/poc/harness.cjs` + `angreb.cjs` (fake-db
  kopieret fra syncProviders.test.js; brug .cjs — poc/package.json er ESM).
- **Kickoff-synkens throw er IKKE tavs.** index.js L903-905 fanger pr. spil, skriver
  `st.fejl(...)` og `skrivDriftStatus` → drift-kortet bliver rødt, og de andre spil
  kører videre. En kilde, der sender én ulæselig/manglende tid, kan altså standse
  hele dagens SL-synk (tilgængelighed, by design), men ikke gøre det usynligt.
- **Alarm-druknen gælder IKKE Superligaen.** Modsat PL (hele sæsonens 380 kampe mod
  180 seedede → ~200 mangler-poster daglig) svarer SL-kilden kun med de KOMMENDE
  kampe i sæsonens runder — målt 93 events, alle inden for spillets runder 1-22,
  `mangler` = 0. Runde 23+ (mesterskabsspil) filtreres af `runder`-sættet.
- **Landeflag (haandbold-flag, f0242b1, 2026-11-03) — RENT.** Ingen regler/functions/
  workflows rørt; ren klient + én npm-pakke. `flag-icons@7.6.0` (exact pin): lockfile-
  integritet = registry = sha512 af hentet tarball, og den udpakkede mappe er `diff -r`-
  identisk med tarballen. Ingen install-scripts, ingen dependencies (kun css/flags/sass/
  country.json). De 32 importerede svg'er: 0 `<script`, 0 `on*=`, 0 foreignObject/`<image`/
  `<style`/`data:`; alle 50 referencer er interne (`xlink:href="#…"`, `url(#…)`). Det betyder
  noget, fordi en svg under /assets/ åbnet DIREKTE er et dokument på vores origin (Hosting
  har ingen CSP/nosniff) — `<img>` alene beskytter kun i siden. `flag` fra data når aldrig
  `<img src>`: medLandeflag sætter ALTID `flag` (null eller bundt-URL), `harFlagKode` er
  `Set.has` → constructor/__proto__/'DK'/' dk'/array/objekt = null; teamStyles kan ikke
  indføre flag; alle 9 `flag=`-kaldsteder læser teamsOf → teamInfo/badgeFor. PoC (vite-node
  importerer svg som URL): `scratchpad/sec-flag/poc/poc.mjs`, 22/22 inkl. kontrol.


- **EHF kampur/sidste mål (3524bf4) — type- og strukturgift** (sec-kampur/poc.cjs,
  26 checks, ehf.js + syncLiveCore mod emulator): navne er kun strenge
  (objekt/{toString:null}/array/tal → ''), klippes til 40 UTF-16-enheder,
  description-streng, athlete-objekt, competitor-streng/[null], events[0]=null,
  action-liste med null/tal/order 1e308, when/time {toString:null},
  organisation '__proto__' → INGEN kast, null-mål. 40k GOAL-hændelser (2 MB) =
  16 ms. live-feltet ≈ 200 B uanset kilde. Skrivning højst 1 pr. kamp pr.
  kørsel; samme svar → 0. matches skrives kun af globalAdmin (regel 907-911).

- **Spil-oversigtens sektioner (spilOrden.js, lokal-sortering 47f6dff/89a07a5,
  jan 2027) — ren visning, ingen ny synlighed.** `games` er læsbar for alle
  godkendte (`firestore.rules` games `allow read: if isApproved()`), så
  /spil-listerne er ALDRIG en adgangsgrænse — kun `joinable` ("Synligt")
  styrer "Åbne spil", og det filter er uændret. Property-test (20k tilfældige
  sæt): foreningen mine∪andre∪open∪afsluttede == gamle mine∪open∪external,
  ingen dubletter, intet afsluttet ikke-eksternt ikke-mit spil; kontrol med
  lækkende `afsluttede` gav 13152 fejl. Harness: vite-node-script der importerer
  `src/features/games/spilOrden.js` direkte (node ESM kan ikke — importer uden
  .js-endelse). Gentag kun hvis `games`-læsereglen strammes, så listen bliver
  en reel grænse.

- **Sweep'ets genlæsning efter facit (3d712fd, `medFriskeKampe`) er RENT —
  læst + 266 tests kørt, ingen emulator (ingen regler/callable/auth).** Ren
  læsning (`games/{g.gameId}/matches/{id}`, gameId er server-konstant fra
  SYNCED_GAMES), kun for `rettede` (transaktions-vundne, kapret manuel facit
  er trukket fra). Ingen ny skrivesti; xG/detaljer bruger uændrede kerner med
  eget loft (XG_LOFT 30, detaljer 1+2×8) og afbryder. Nettoeffekt på
  tredjepartskald: NUL — kampen hentes blot i denne kørsel i stedet for
  næste; transaktionen gør, at kun den synk, der skrev facit, får den i
  `rettede`, så minut-synk og sweep ikke begge henter den. Strandede-
  auto-luk er ækvivalent med det gamle `netopRettet`-fradrag (fejlet/slettet
  genlæsning → kampen ude af listen, som før). Gentag ikke.

## Åbne observationer (ikke sårbarheder, men kend tallene)

- **`verificerTotaler.mjs` (D1) printer perRound-NØGLER råt** i `RUNDE ${k} MANGLER` og
  `ulæselig rest i runde ${k}` — `rent()` står kun om navnet. Kørt: nøglen `'\n::error::FALSK'`
  giver en Actions-annotering i kolonne 0. IKKE klient-nåeligt (nøgler er `String(finite
  round)`|'uden', rules spærrer perRound/opdelingPerRunde), kun konsol/admin-SDK. Og
  `Number({toString:null})` i en rubrik eller perRound-værdi KASTER (som `totalPoints` altid
  har gjort) → scriptet dør højlydt (exit≠0), ikke tavst; i tørkørsel er trinnet dog
  `continue-on-error`. Hygiejne: `rent(k)` i begge noter.

- **`perRound`/`totalPoints` følger `taeller`, IKKE `maaVises` — bevidst.**
  En kamp med facit, men gemt kickoff i fremtiden (eller ulæseligt), skjuler
  rækken i `detalje/opdeling` og bets-reglen afviser læsning — men
  liga-kammerater (players L755-757) ser stadig ramt-værdien i `perRound` og
  totalen, og siden 45a1b37 også en 0-nøgle = «tippede og ramte forbi» (én
  bit mere, kun når det er spillerens FØRSTE afgjorte tip i runden). Ingen
  gevinst for angriberen: kampen er afgjort. Vinduet kan ikke opstå via
  synken (superligaSync.js:61-70 skriver kun facit for gemt kickoff ≤ nu) —
  kun ved manuelt facit eller et kickoff flyttet frem efter facit. BEMÆRK:
  bets-create/update (rules ~L1047/L1072) tjekker KUN gemt kickoff, ikke
  `result` — i samme vindue kan man altså tippe EFTER facit. Siden D7 (2026-11-02)
  kan facit-i-hånden-vejen IKKE skabe vinduet (BEKRÆFTET: kickoff > nu → afvist), og
  kickoff-synken nægter at flytte en passeret kickoff frem (superligaSync.js ~L714-723).
  Tilbage: kun konsol/seed-vejen.

- **Invitations-mailen falder TAVST tilbage til Superliga-profilen uden
  `gameId`** (`functions/index.js` ~L668, `if (gameId)`): en håndlavet payload
  med `template:'invitation'` og uden gameId sender SL-salgstalen om PL. Kræv
  `gameId` ved `'invitation'`. (`String(game.name)` kaster desuden TypeError på
  `{name:{toString:null}}` → `internal`.)

- **N+1 i `hentLigaMedlemmer`:** et sekventielt `users`-opslag pr. deltager.
  Maalt: 61 deltagere = 65 laesninger, 304 ms lokalt. Fanen genhenter efter HVERT
  klik (GameLeagueMembersTab.jsx L65) -> ~300 sekventielle round-trips pr. klik
  ved platformens brugertal. Bag admin-porten, saa ingen angriber kan forstaerke
  det; `db.getAll(...refs)` ville goere det til et RPC.
- **`medlem: medlem === true`** (index.js L743) goer enhver ikke-boolsk vaerdi til
  en FJERNELSE (maalt: `undefined`, `'true'`, `1`, `{}`, `[]`, `null` fjernede
  alle uden fejl). Fladen sender altid en boolean, saa det er ikke naabart i dag -
  men "destruktiv som standard" er den forkerte vej at fejle for et felt, der
  afgoer, hvem der ser hvis tips.
- `strandedMatches` (superligaSync.js L91-101) har INGEN nedre tidsgrænse. Ved
  længerevarende kildenedbrud vokser mængden til hele kampprogrammet;
  `meldAlarm` skriver ubetinget pr. alarm pr. kørsel × 12 sweeps/døgn →
  180 strandede kampe ≈ 2160 skrivninger dagligt (~11 % af gratiskvoten).
- **Én giftig post kan vælte hele partiet.** `{"period":{"toString":null}}` er
  JSON-nåbart og får `String(m.period)` til at kaste i `plIGang` → hele
  minuttets live-synk dør for spillet. Samme i `matchDocId` for et navn.
  Fejler lukket, men blast radius er hele listen, ikke posten.
- `hentFaerdige` matcher `m.period === 'FullTime'` CASE-FØLSOMT, mens
  `plIGang`/`plLiveStatus` lowercase-normaliserer. Ændrer kilden bogstavering,
  bliver kampen stille i BEGGE ender.
- **Dobbelt hentning:** `hentFaerdige` OG `hentLive` kalder hver sin
  `plAlleKampe` = 4+4 sider pr. minut. Værste tilfælde 100 s > `onSchedule`'s
  60 s default. Afbødning: memoiser pr. kørsel.
- **[STADIG ÅBEN — efterprøvet 2026-10-15, og BREDERE: samme mønster i gameScoring.js:560-568 om `snapshottedRounds`, og `snapshotRoundRanks` er IKKE idempotent (:353-354 previousRank=rank) → to samtidige triggere giver flade rang-pile for hele runden. Formodet, ikke kørt]** `runGameRoundRecap` (gameRecap.js L308-309/L439) er read-then-write om
  `game.recappedRounds` uden transaktion. To samtidige triggere for samme runde
  → dobbeltopslag på alle vægge + to betalte AI-kald. Kræver ingen angriber, kun
  timing. Hærdning: claim-then-post i en transaktion.
- **Eksistens-orakel** i liga-callables (`not-found` = 1 læsning vs
  `permission-denied` = 87) skelnes også på LATENS, så ens fejlkoder alene ville
  ikke lukke det — kun rækkefølge-fixet gør. Praktisk ufarligt: leagueId er et
  auto-id (~62^20).
- `navn`/`shortName` i invitations-mailen har intet længdeloft (modsat
  `leagueName`, der `.slice(0,60)`): 50 000 tegn → 111 KB HTML × 300 mails.
- storage.rules `allow read: if true` på `broadcast/{fil}` giver også LIST —
  kun enumeration af allerede-offentlige URL'er. Ingen sletning/cleanup.

- **`e2e/fixtures/seed-e2e.mjs:56-58 + 66-72` validerer ikke værten.** `||=`
  betyder, at en allerede sat `FIRESTORE_EMULATOR_HOST`/`FIREBASE_AUTH_EMULATOR_HOST`
  bestemmer, hvor `DELETE .../documents` og `DELETE .../accounts` lander
  (BEKRÆFTET med sink-PoC). Produktion er uden for rækkevidde — endpointet
  findes kun i emulatoren, og admin-SDK'en kører helt uden credentials — men en
  ANDEN emulator kan tømmes. Billig vagt: afvis værter, hvis hostname ikke er
  localhost/127.0.0.1/::1.
- **`.env` på arbejdsmaskinen blev overskrevet med `.env.e2e`** under E2E-arbejdet
  (identisk mtime, identisk header-kommentar). `.firebaserc` default =
  `tour-85928` (PRODUKTION), så et manuelt `npm run build && firebase deploy`
  fra sådan et arbejdstræ ville lægge en app med `VITE_USE_EMULATORS=true` på
  tour.vejleaa.dk. Gitignored, så det når aldrig en PR — men kopiér ALDRIG
  `.env.e2e` oven i `.env`; brug `--mode e2e`.

## Testhuller værd at huske

- **`functions/rules.scenarie.test.js` (invariant 4a, sep 2026) kan ikke skelne
  CREATE fra UPDATE.** `skrivTip` er `setDoc(..., {merge:true})`: rammer den et
  dokument, seedet tavst har undladt at skrive, bliver skrivningen en
  oprettelse — og create-reglen tillader den. Testen «ret et EKSISTERENDE tip»
  er derfor grøn, uanset om der stod et tip i forvejen, og ville i så fald måle
  create-reglen mens den påstår at måle update-reglen (uid/matchId-frysning,
  `writingChanceFields`). Samme vakuum rammer chance-testens
  `assertFails(updateDoc(bet, {chanceStake:3}))`. Billig binding: læs egen bet
  med `getDoc` og assertér `exists()` FØR skrivningen (egne tips må altid
  læses, firestore.rules L1004).
- **Positiv kontrol i ⇔-tests: kræv en succes i SAMME løkke.** Invariant 4a's
  `expect(svar.some((s) => s.fladen)).toBe(true)` + lighed pr. kamp tvinger
  mindst én GODKENDT skrivning igennem reglerne — det er dét, der gør en
  forkert sti/ødelagt seed rød. Mønsteret er værd at kopiere; en ren
  `assertFails`-blok har det ikke.
- `functions/rules.test.js` L3010-3053 (puljeBets-læsning) dækker `getDoc` på
  ÉT fremmed dokument og et spil UDEN `puljeLockAt` — men hverken `getDocs`
  (list) eller `puljeLockAt: null`. Hele suiten er GRØN både med og uden
  null-hullet ovenfor (kørt: 233/233 mod den rettede regelfil). Skal en klient
  liste samlingen, hører der en list-test til FØR og EFTER deadline plus en
  eksplicit null-test — ellers er "regler er ikke filtre" udækket her.
- **[LUKKET for driftAlarmer — efterprøvet 2026-10-15: rules.test.js:1572-1581 list med loestAt; emailLog stadig kun getDoc (:1495-1513)]** `functions/rules.test.js` L1320-1358 (driftlog/driftAlarmer) tester kun
  `getDoc`, mens klienten bruger en collection-listener med
  `where('loestAt','==',null)`. Skærper nogen reglen med et `resource.data`-led,
  bliver fladen tom UDEN at suiten bliver rød. Samme hul i emailLog-testene.
- `hentTipStatus` har NUL tests. Testen "grænsen står i selve datastrukturen"
  kalder `byggTipStatus`, hvis input pr. konstruktion er Sets — den kan ikke
  fejle. Mutation kørt: `add(b.matchId)` → `add(b)` + et `raaBets`-felt lækker
  alle spilleres 1X2-valg med **12/12 tests grønne**.
- **[LUKKET — efterprøvet 2026-10-15: driftlog.test.js:228-239]** `advarsel(besked, tal)`/`fejl(besked, tal)` i driftlog.js er UDÆKKET —
  fjernes `Object.assign(s.tal, tal||{})` begge steder, er alle 646
  platform-tests grønne.
- `scripts/fix-double-chance.mjs` har INGEN testfil (kun
  `scripts/lib/doubleChance.test.mjs`), og vite.config.js L56 kører kun
  `scripts/**/*.test.mjs`. En mutation af dens `if (apply)` bliver aldrig rød.
- `ADMIN_OWNED`-tripwiren i seed-payload.test.mjs tjekker kun retningen
  ADMIN_OWNED ⊆ games.mjs — intet bliver rødt, hvis nogen tilføjer `paused` til
  games.mjs uden at tilføje det til ADMIN_OWNED.

- **Forbudslisten i `kampDetaljer.js` er UDÆKKET — og dens test er en tautologi.**
  Mutation kørt (61a6e71): pluck-løkken `for (const felt of SKRIVBARE_FELTER)`
  → `Object.assign(skriv, svar.felter)` giver **95/95 grønne**, også den nye
  test "respekterer forbudslisten — facit rører den aldrig". Grunden er, at
  `detaljerAf` kun sætter LITERALE nøgler (`halvlegHome`, `halvlegAway`,
  `tilskuere`, `maal`) — ingen kilde-data bliver til et feltnavn, så pluck'et
  er en ÆKVIVALENT mutation i dag. Vagten er altså ægte forsvar i dybden mod en
  fremtidig ændring af `detaljerAf`, men INTET binder den. Vil man binde den,
  skal testen injicere et forbudt felt i `svar.felter` (spy/stub på
  `detaljerAf`), ikke i kilde-JSON'en. Generelt: **en test, der asserterer på
  fraværet af noget, produktionskoden strukturelt ikke kan producere, måler
  ingenting** — samme form som "et bånd, der rummer både før og efter".
  Kontrol kørt: `loft: Math.min(only.length, DETALJE_LOFT)` → `only.length`
  BLIVER rød (1 fejl), så loftet er bundet; at fjerne `loft` helt er derimod
  ækvivalent (kernen defaulter til samme 8).

- **Live-mål-kernens to try/catch er REDUNDANTE — hver især ubundet
  (mutationstestet, f607272).** `liveMaal.js`: den indre try om `liveMaalAf`
  og den ydre per-kamp-try om hele kroppen. Kørt mod `liveMaal.test.js`
  (27 grønne i baseline): den indre → `catch (e) { throw e; }` = **GRØN**;
  den ydre → `throw err` (uden `uparsede += 1`) = **GRØN**; BEGGE fjernet =
  rød ("ét giftigt dokument koster én kamp"). Testen bruger kun én giftform
  (`live.home = {toString:null}`), som den indre fanger. Det er husets
  "Én vagt pr. sikkerhedsregel" i live: den ydre er den eneste, der dækker
  kast fra `hentJson`/`res.json()` og `batch.update`, og den kan fjernes med
  grøn suite. Bind den med en kamp, hvis incidents-svar er UGYLDIG JSON.
- **`LIVE_SKRIVBARE`-plukket er en ÆKVIVALENT mutation.** Erstattes
  pluk-løkken med `const plukket = { ...skriv };` er suiten **grøn** — `skriv`
  får kun literale nøgler (`liveMaal`, `livescoreEid`), så intet fra kilden
  kan blive et feltnavn. Kommentaren "Bundet af en mutationstest" gælder
  listens INDHOLD (fjernes `livescoreEid`, bliver to tests røde), ikke
  plukket. Præcis samme form som forbudslisten i `kampDetaljer.js`: ægte
  forsvar i dybden, men intet binder det. Vil man binde det, skal testen
  injicere et forbudt felt i `skriv` (spy/stub), ikke i kilde-JSON'en.

## Faste faldgruber i dette repo (vedligeholdes her)

- **Et brugerskrevet felt, der flettes ind i en LISTE, skal valideres som ÉT element.**
  En e-mail med mellemrum/komma bliver til flere modtagere, når listen parses igen
  (userContacts → modtagerfelt → parseRecipients). Validér ved udvælgelsen, ikke kun pr. element bagefter.

- **Et deterministisk dokument-id, som klienter selv må oprette, er en plante-flade.** Firestore
  sletter ikke subcollections med forælderen. Spørg ved hvert `doc("prefix_" + x)`, der skabes af
  serveren: kan en klient oprette samme id FØR, plante børn og slette igen? (liga-kopien, PR2.)
  Et «ikke-eksisterende» forælder-dokument beviser intet om dets subcollections.

- **En validator, der TRIMMER, mens læseren sammenligner RÅT, er en evne-gate, der lyver.**
  grupperFejl trimmede `navn` (' A' godkendt), grupperOversigt slog op med `x.navn === b` → TypeError i
  render; harGrupper sagde ja. Ingen ErrorBoundary i src/ → hel hvid side. Fuzz evne-gates med
  `npx vite-node` (mutér én nøgle ad gangen, kør gate + alle læsere, fang kast) — 40 mutationer på <5 s.

- **En svg i bundtet er et same-origin-dokument.** `<img>` stopper script på SIDEN, men
  `/assets/x.svg` åbnet direkte kører sit eget script på vores origin (ingen CSP). Udvides
  et svg-sæt (flere lande, nye ikoner), så scan HVER fil: `<script|on[a-z]+=|foreignObject|
  <image|data:|href="[^#]`. Og en billed-URL må aldrig komme fra data — kun fra et bundt-opslag
  bag `Set.has` (ikke objekt-opslag: 'constructor').
- **En fejlbesked, der citerer fremmed input, skal have et loft.** Et citat uden loft
  gør skraberens fejl større end Firestores 1 MiB, og så fejler selve alarmen om fejlen
  tavst. Grep efter `«${` i kast-beskeder og mål med 2 MB fyld (ihfParse, 205fa54).
- **Tre kvantorer, der alle kan æde mellemrum, er kubiske.** `\s*([^<]*?)\s*X`
  backtracker O(n³) over en whitespace-run, når X ikke følger. Lineært: `([^<]*)X` og
  trim i JS. Målt på ihfParse (4000 mellemrum → 41 s). Grep efter `\s*(` + `*?)\s*`.
- **En scraper må ALDRIG forfalske en browser** (User-Agent, TLS-/header-fingerprint,
  headless Chrome) for at komme forbi en blokering. 403 fra ihf.info mod Node's fetch
  (curl fik 200 fra sandkassen) er værtens beslutning, ikke en fejl at omgå: det er et
  våbenkapløb, der en dag fejler TAVST midt i en turnering, og det bryder værtens vilkår.
  Svaret er ærlig UA med kontakt, prøv fra serveren, ellers en anden kilde / spørg IHF.
- **`String.fromCodePoint` på fremmed input kaster RangeError.** Afkod entiteter med
  et loft (≤0x10FFFF, ikke surrogater/0) → ellers U+FFFD, og læg rensTekst på grænsen.
- **En skraber skal binde id'et til det, den BAD om** — samme regel som doc-id'er.
  En side, der svarer med en andens id, er ikke "et resultat", det er en dublet.

- **`hasOnly([...,'createdAt'])` er en NØGLE-vagt, ikke en TYPE-vagt.** Et klientskrevet
  tidsstempel er et frit felt: map → kast i datoformatering, map/streng → klæber øverst i
  `orderBy desc` (typeorden: timestamp < string < map). Bind det: `createdAt == request.time`
  (klienten sender `serverTimestamp()`). Tjek HVER nøgle i en hasOnly-liste for type.

- **En alarm er en hændelse, ikke en tilstand, når den melder noget, et
  menneske GJORDE** (rolle, test-knap, uventet fejl). Kilde-alarmerne er
  tilstande (dæmpning er rigtig); hændelses-alarmer må ikke dæmpes på et fast id.
- **En server-forbruger af HELE samlingen ser de dokumenter, fladen filtrerer
  væk.** DriftTab viser kun forventede kort; postbudet læser alle driftlog-kort
  og alarmerer på forældreløse. Spørg ved enhver ny "læs alt"-løkke: hvilket
  filter har fladen, som serveren ikke har?
- **"Idempotent fordi vi kun tager de umarkerede" er sekventiel idempotens.**
  Læs → send → markér uden claim giver dobbelt-afsendelse ved to samtidige
  kørsler (skema + knap). Målt på postbudet.
- **Ny besked-kilde i en mail = ny injektionsflade.** I dag er INGEN
  spiller-tekst i driftAlarmer.besked. En fejlvagt med `err.message` eller en
  rolle-alarm med `displayName` ændrer det — og mailer.js auto-linker URL'er.
- **Offentligt repo:** denne fil serveres på github.com/cvejleaa/tour (HTTP 200,
  2026-10-13), inkl. trin-for-trin-kæder under "VIRKER". Flere poster dér er
  forældede (invite-href er nu `esc(cta)`, inviteTemplate.js L239; spørgsmåls-
  delete har nu betingelser ~rules L1171) uden at være markeret LUKKET — ikke
  genkørt. Ejeren er gjort opmærksom (MDR-gennemgangen).

- **En nøgles EKSISTENS er information.** En map-nøgle eller et flag, der
  skrives betinget, lækker betingelsen til alle, der må læse dokumentet.
  Spor betingelsen mod synligheds-gaten (kickoff/deadline): hvem læser
  dokumentet, og kan betingelsen blive sand, FØR de må se det, den afslører?

- **En oprydningsløkke, der er keyet på ÉT dokuments eksistens, rydder ikke
  det, der overlever dokumentet.** `if (!p.exists) continue` sprang både
  vagten og oprydningen over for hele spillet. Spørg ved enhver oprydning:
  hvilke andre dokumenter bærer brugerens uid, og kan de eksistere UDEN det
  dokument, løkken spørger på? (leagues.ownerUid, memberUids, puljeBets,
  questionAnswers, liga-væggens messages.)

- **Alt i `src/data/` er OFFENTLIGT.** Filen importeres statisk ind i et chunk,
  og Hosting serverer chunks til enhver — også dem bag `<ProtectedRoute
  require="admin">`, for ruten er en klient-gate, ikke en server-gate. Et nyt
  committet øjebliksbillede skal derfor tåle at blive læst af en fremmed:
  spørg, hvad GENERATOREN kan komme til at skrive ind i det (testnavne,
  brugerdata, stier uden for repoet), ikke kun hvad der står i det i dag.

- **Et arkiv-/skjul-flag, klienten kan SÆTTE, er en rangerings-knap.** Et felt,
  der får serverens læsere til at springe et dokument over, hører på
  server-only-listen i reglerne — ellers kan den enkelte spiller løfte alle
  andre en plads i den PERSISTEREDE `previousRank` og fryse sin egen pil.
  Spørg ved ethvert nyt boolsk felt på et dokument, klienten må opdatere:
  hvilken serverløkke ændrer adfærd af det? Formen, der virker, er ASYMMETRISK
  (fjerne ja, sætte nej) — en almindelig blacklist ville have spærret vejen
  tilbage: `!(ny.get(f,false) == true && gammel.get(f,false) != true)`.
- **Et privat låse-prædikat, der dubler et delt, fejler altid i den ene
  retning.** `forladSpil.js:104` (`kickoff != null && kickoff <= now`) mod
  `chanceVagt.erKampLaast` (facit ELLER live-status ELLER ulæseligt kickoff
  ELLER passeret kickoff): fire målte tilfælde, hvor det delte siger LÅST og
  det private SLETTER tippet — og et slettet tip er en frigivet Chance og et
  forsvundet minus-point ved næste `recalcPlayerTotal`. Genbrug prædikatet;
  skriv aldrig "kampen er låst" to gange.
- **En vagt på MEDLEMSKAB fanger ikke EJERSKAB.** `array-contains uid` finder
  ikke den liga, hvis ejer har meldt sig selv ud af sin egen medlemsliste — og
  rules tillader netop det. Ejerskab er et EGET felt; spørg på feltet.
- **En tilstand med to indgange skal ryddes i BEGGE.** Flaget sættes af
  serveren og fjernes kun af klientens joinGame; de to server-veje til
  medlemskab (kode-indløsning, admin melder ind) efterlod en halv tilstand.
  Optæl alle veje IND i tilstanden og alle veje ud, når du indfører et flag.
- **Et loft på én liste er ikke et loft på nabolisten.** `maal[]` er bundet af
  `kaedeOk` mod vores egen stilling og kan ikke sprænges — og netop derfor blev
  `annullerede[]` født uden loft i samme funktion: forsvaret var allerede
  "bevist" for det felt, læseren havde i hovedet. Returnerer en funktion FLERE
  lister fra samme fremmede svar, så spørg efter loftet på hver enkelt, og
  mål bytes med `JSON.stringify` mod Firestores 1 MiB.
- **`{ uid: d.id, ...d.data() }` giver dokumentet det SIDSTE ord.** Mønstret
  ser ud som "doc-id'et er identiteten", men spreadet overskriver det, hvis
  feltet findes. Skal doc-id'et bære identiteten — og det er hele pointen med
  `uid_matchId`- og `uid`-doc-id-bindingen — skal det stå SIDST. Grep efter
  `uid: d.id, ...` hver gang en ny cross-user-læser landes.

- **En grep-vagt fanger kun den STAVEMÅDE, den er skrevet for.**
  `dokumentId.test.js` kræver `{ id: X.id, ...X.data() }` med SAMME variabel;
  tre steder med `...b` / `...data` / `...m.data` gik fri. Skriv vagten mod
  FORMEN (id-nøgle før et spread af hvad som helst), eller accepter, at den
  kun er en tripwire mod copy-paste — og sig det i kommentaren.
- **En typevagt skal dække ALLE felter fra samme forgiftede kilde, ikke kun
  det, fundet handlede om.** `rankStandings` fik `displayName` vagtet og
  sendte `avatarEmoji`/`favoriteTeam` videre urørt fra præcis samme
  bruger-dokument. Når du hærder ét felt i et normaliserings-knudepunkt, så
  optæl HVER nøgle, funktionen udsender fra den kilde, og afgør hver enkelt.
- **En rettelse, der lukker et hul på ét datasæt, skal spørges om SØSKENDE-
  datasættet.** `games/{g}/leagues` fik både `id`- og navnevagt; top-niveau
  `leagues` (samme begreb, samme ejer-rolle, samme render-mønster) fik ingen
  af delene, og `useLeagues` fik ikke klientens normalisering. To ligabegreber
  i samme fil skal have samme vagter, eller forskellen skal stå skrevet.
- **En committet generator kender ikke `.gitignore`.** `build-dep-graph.mjs`
  walker filsystemet, ikke git-indekset: kører nogen `npm run test:report`
  LOKALT og committer, ryger navnet på enhver ikke-sporet `.js/.jsx/.mjs`-fil
  under `src/`, `functions/`, `functions-platform/` ind i et offentligt
  øjebliksbillede. Ufarligt i dag (CI kører på et rent checkout, og der findes
  p.t. nul ignorerede kildefiler under de tre rødder — målt med
  `git status --ignored`), men det er den vej, et generatoraftryk lækker.
  Samme spørgsmål gælder ethvert nyt øjebliksbillede: hvad ville generatoren
  skrive på en UDVIKLERS maskine?
- **Offentlighed er en FORUDSÆTNING, ikke en egenskab, for `src/data/`.**
  Hele argumentet for depGraph-fil-niveauet hviler på, at repoet er public.
  Blev repoet lukket, ville JSON'en være en komplet kildefil-fortegnelse
  serveret til enhver, der henter AdminPage-chunken (ruten er en klient-gate).
  Genoptag vurderingen, hvis synligheden ændrer sig.
- Regler er ikke filtre. En strammet læseregel uden matchende query = tom liste.
- Klient-validering er ikke håndhævelse.
- Doc-id'er skal bindes (`uid_matchId`) — ellers dublet-dokumenter.
- Callables kan kaldes af enhver, der er logget ind, også `pending`.
- Hemmeligheder i `defineSecret`, aldrig i kode/logs/`process.env`.
- **En nøgle i en custom header følger et redirect** (Node-fetch stripper kun
  `Authorization`). Hver provider med nøgle: `redirect: 'error'` + svar-loft.
- AI-prompter kan forgiftes af brugerskrevne navne — saniter.
- **En tidsværdi, der ER en deadline, må ikke kunne bevæge sig frit i begge
  retninger fra en fremmed kilde.** Spørg: hvad sker der, hvis den nye værdi
  flytter et LUKKET vindue tilbage til åbent?
- **Et loft, der tælles på ØNSKER, er ikke et loft på ARBEJDE.** `slice(0, LOFT)`
  i kernen begrænser hvor mange id'er der SENDES ind; hvor mange kald kilden får
  lov at udløse, afgøres af kildens eget svar. Tæl loftet dér, hvor kaldet sker,
  eller gør nøglerne engangs (`Set.delete`).
- **`Number(v)` er ikke en validering.** `null`, `''`, `[]` og `false` bliver
  alle til et FINITE `0`, og `Number.isFinite` lukker dem igennem. Er 0 en
  gyldig værdi i domænet, kan "ved ikke" ikke skelnes fra "nul" bagefter — og et
  filter, der bruger feltets tilstedeværelse som "klaret", genforsøger aldrig.
- **Et nyt led i et løkke-job arver ikke jobbets tidsbudget.** Læg altid det
  nye, netværkstunge led SIDST i løkkekroppen og efterprøv `timeoutSeconds`
  eksplicit: en hård timeout dræber hele løkken for de RESTERENDE spil, og en
  status, der skrives til sidst, bliver aldrig skrevet.
- **En selvhelende sletning uden hukommelse er en løkke.** "404 → slet det
  cachede id → slå op igen" heler kun, hvis opslaget kan give et ANDET svar.
  Giver kilden samme id (eller intet), betaler man opslaget igen hver eneste
  kørsel — og jo hyppigere jobbet kører, jo dyrere. Spørg ved enhver
  selvheling: hvad er tilstanden, hvis rettelsen ikke virker, og hvor mange
  gange prøver vi så? Cachen skal kunne huske et NEGATIVT svar.
- **Et budget pr. LED er ikke et budget for KALDET.** To kerner med 90 s og
  20 s budget under ét `timeoutSeconds: 120` løber til 130 s, fordi et
  budget-tjek i toppen af en løkke ikke kan afbryde et `await`: loftet pr.
  kerne er `budget + ét kald-sæt`. Regn altid
  `Σ(budget_i) + Σ(kald-timeout_i) ≤ timeout` — og gør det igen, når endnu et
  led lægges i samme funktion. En afledt konstant `(T·k)/N` skjuler
  problemet: loftet er `T·k + timeout_kald·N` og vokser med N. Den rigtige
  form er `(T − N·timeout_kald − slack)/N` (landet i liveMaal.js) — den
  holder loftet konstant for ethvert N, men bliver NEGATIV, når N vokser
  nok, og et negativt budget er en tavs nul-kørsel. Sæt et gulv.
- **En alarm, der altid råber, er ingen alarm.** Tæl posterne på en normal dag,
  før du godkender den som afbødning.
- **En alarm skal måle det SYMPTOM, brugeren ser — ikke en proxy for det.**
  `pending > 0` var proxy for "kampe i gang" og `out.live` for "kilden svarede";
  begge knækkede præcis i de to yderpunkter, alarmen fandtes for. Spørg: hvilken
  linje i KLIENTEN viser det, jeg alarmerer om — og læser serveren samme tilstand?
- **En regel-test på getDoc beviser ikke, at LISTEN virker.** Test
  `getDocs(collection(...))` og den PRÆCISE query — både at admin må, og at en
  menig nægtes.
- **Doc-id fra bruger-input skal whitelistes, ikke blacklistes.** Komplet form er
  `/^[A-Za-z0-9_-]{1,200}$/` **plus** `!/^__.*__$/` — regexen alene slipper
  `__proto__`/`__name__` igennem, og de er reserverede: `.doc('__proto__')` er OK
  ved KONSTRUKTION og kaster først ved `.get()` → ubehandlet `internal`.
- **Når vagten er kodens FORM og ikke en regel, skal testen angribe formen.**
  En test på det rene mellemled (hvis input pr. konstruktion er harmløst) kan
  ikke fejle. Muter LÆSEREN og se, om suiten bliver rød.
- **En fremmed kilde skal valideres pr. POST, ikke kun pr. felt** — én giftig
  post må ikke kunne vælte hele partiet. `String()` på et rå JSON-objekt kan
  kaste; læg konverteringen i en try eller filtrér posten fra.
- **Escaping, der bor hos PRODUCENTEN i stedet for hos forbrugeren, er en
  tidsindstillet bombe.** `ligaProfil` returnerer et færdig-escapet `navn`, mens
  `invitationsHtml` fletter det råt ind; kontrakten står kun i en kommentar.
  Escap ved indsættelsen, ikke ved dannelsen.
- **Rækkefølgen i en callable-port er selv en vagt:** `leagueQuestionRecapNow`
  tjekker `status === 'approved'` FØR den svarer `not-found`, så en pending
  ikke kan sondere liga-id'er. Brug den som reference-form; `leagueQuestionStatus`
  mangler den stadig (se VIRKER).
- **En callable, der bevidst er mere tilladende end reglerne, arver ikke
  reglernes forudsætninger.** Spørg: hvilke prædikater står FORAN denne data i
  firestore.rules, og har callablen dem alle? Admin SDK omgår rules helt, så
  `isApproved()` beskytter INTET inde i en callable — status-tjekket skal
  kopieres ind i hver enkelt, og det skal skrives `!== 'approved'` (ikke
  `=== 'rejected'`), for et MANGLENDE brugerdokument slipper ellers igennem.
- **Autorisationen skal stå FORAN de dyre læsninger** — ellers betaler projektet
  for en afvist kalder, og fejlkoderne bliver et eksistens-orakel.
- **En type-vagt, der kun staar ved CREATE, gaelder ikke ved UPDATE.** `name is
  string` ved create og intet ved update betyder, at feltet kan blive et map
  senere - og saa kaster `String()` hos hver eneste forbruger. Grep efter
  `is string`/`is int` i rules og hold hver enkelt op mod BEGGE skriveformer.
- **En vagt, der er skrevet for EN gren, skal staa i den gren.** Et
  `status === 'rejected'`-tjek foran forgreningen spaerrede baade "luk ind" (som
  det skulle) og "smid ud" (som det ikke skulle). Spoerg for hver forudsaetning:
  gaelder den ogsaa for den MODSATTE operation? Og: er den modsatte operation
  overhovedet daekket af en test?
- **En uforanderlighed, der bygger på et dokuments tilstand, holder kun hvis
  dokumentet ikke kan genopstå.** Er sletning tilladt, og overlever børnene
  forælderen på deterministiske id'er, så er "må ikke nulstilles" i praksis
  "må nulstilles i to skridt". Spørg: hvad sker der, hvis ejeren SLETTER
  dokumentet og opretter det igen med samme id?
- **En klient-gate, der "lukker" et QC-sikkerhedsfund, er teater**, hvis det, den
  beskytter, kan nås med rå `updateDoc`. Kun rules tæller mod devtools-angriberen.
- **En regel uden affectedKeys-liste gør hvert fremtidigt felt admin-skrivbart
  pr. automatik.** I orden, mens skribent-kredsen = knap-kredsen; men når et nyt
  felt STYRER maskineri (mails, point, synlighed), skal spørgsmålet stilles.
- **Et input i `env:` er sikkert mod kommando-injektion, men IKKE mod
  argument-injektion.** Uquoted `$args` er hullet. Gennemgå
  `workflow_dispatch`-workflows med en service-account som callables: eneste
  autorisation er "hvem har write-adgang til repoet", og shell er argument-parseren.
- **`kraeverKvittering: true` og `loesDriftAlarmer` er gensidigt udelukkende** —
  ellers forsvinder et selvhelbredende udfald efter ét grønt minut.
- **En URL-parameter er ikke en vagt mod en kompromitteret kilde**
  (`status=notstarted` styrer hele svaret). Den reelle vagt er downstream.
- **En feltbaseret regel er TYPE-streng, og en gruppenøgle er det også.**
  `request.time < kickoff` kræver Timestamp; `where('round','==',5)` matcher ikke
  `'5'`. Skriver to kodeveje samme felt i hver sin type, splittes en gruppe eller
  låses en regel — tavst. Emulator-bekræftet for både `puljeLockAt` og `round`.
- **`diff().affectedKeys()` er den rigtige form til et FELT-FRYS ved update, og
  `keys().hasAny()` til create.** `keys()` ved update ville afvise enhver
  opdatering af et dokument, der allerede HAR feltet. Diff sammenligner værdier,
  så uændret felt og fravær-i-begge-ender ikke er berørte nøgler — men
  **fravær → 0 ER en berørt nøgle**, og det er dét, der rammer en gammel fane.
- **Regler må ALDRIG deployes før den callable, de forudsætter.**
  `deploy-platform.yml` L121 ruller `ONLY="hosting,firestore:rules"` ud, mens
  functions kun deployes af L228-229 bag `inputs.deployFunctions`, der
  **defaulter til `false`** og kører BAGEFTER. Strammer man reglerne, så den
  direkte vej spærres, og den eneste tilladte vej er en funktion, der ikke er
  live, er featuren død for alle. Efterprøv ALTID, at callable'en svarer, før
  reglerne rulles ud.
- **En opslagstabel arver Object.prototype.** `TABEL[kode] || kode` returnerer en
  FUNKTION for `'constructor'`/`'toString'`/`'valueOf'`/`'hasOwnProperty'` og
  `Object.prototype` for `'__proto__'` — målt i `livescoreKode`. Værdien
  overlever `typeof x === 'string'`-vagter, den er jo aldrig lavet, og ender som
  `"function Object() { [native code] }"` i en template-streng. Skriv altid
  `Object.hasOwn(TABEL, k) ? TABEL[k] : k` — samme familie som
  `__proto__`/`__name__`-fælden i doc-id'er.
- **En sammensat nøgle skal have en tegnsæt-vagt på HVER del, ikke kun på én.**
  `${t}|${h}|${u}` er kollisions-fri kun hvis ingen del kan indeholde `|`.
  Målt: `noegle(t,'A|B','C') === noegle(t,'A','B|C')`. Valider hver del
  (`/^[A-Z0-9]{2,5}$/`), ikke bare den ene, der tilfældigvis blev mistænkt.
- **En URL-STI kan omdefinere betydningen af data uden at ligne en parameter.**
  Livescores `stage/soccer/england/premier-league/2`: det afsluttende `2` er
  UTC-OFFSET I TIMER og forskyder hvert `Esd`-felt i svaret. `/0` = ægte UTC,
  `/2.5` = +2:05, `/abc` fejler ÅBENT tilbage til 0. Et magisk stisegment uden
  kommentar er en semantisk landmine: samme kode i to miljøer kan få to
  forskellige tider. Skriv ALTID ud, hvad hvert segment i en fremmed URL betyder.
- **En test, der `return`'er ved fejl, er GRØN — ikke sprunget over.** Målt på
  `livescoreHold.test.js` mod en død vært: 6 netværkstests rapporteret
  `✓ passed`, `Tests 10 passed (10)`, `0 skipped`. `console.warn` er usynlig,
  fordi husets kommando kører `--silent` og husets regel er "læs aldrig et grønt
  testoutput". Brug `ctx.skip()`/`it.skipIf`, så et ikke-kørt tjek rapporteres
  som SKIPPED.
- **En paritetstest, der PARSER sin egen side, skal bevise at parsingen ramte.**
  `voresHold()`-regexen (`/name:\s*'…',\s*short:\s*'…'/`) giver en TOM Map, hvis
  datafilen skifter citationstegn eller feltrækkefølge — og så er
  `expect(mangler).toEqual([])` grøn med nul hold tjekket. Målt: 2 af 3 tests
  bliver fuldstændig vakuøse; kun `expect(uden.length).toBeGreaterThan(0)`
  fanger det. Læg det antal-tjek i HVER test, der parser.
- **Et loft, der tælles på VORES liste, ER et loft på kald** — modsat
  `XG_LOFT`, der talte kildens events. `valgte = mangler.slice(0, loft)` og
  derefter 2 kald pr. element er den rigtige form: kildens svar kan ikke
  multiplicere arbejdet. Spørg altid: løber løkken over VORES kø eller over
  KILDENS svar?
- **En budget-konstant, der PÅSTÅS afledt, skal være afledt.**
  `XG_BUDGET_MS = 300000/3/SYNCED_GAMES.length` skrumper af sig selv ved et
  spil mere; `DETALJE_BUDGET_MS = 25000` gør ikke, selv om kommentaren regner
  den ud af de samme 300 s. To spil i dag = 2×25 s; tre spil = 75 s uden at
  nogen har taget stilling. Et tal uden kode er en påstand — også når det
  ligger i en konstant.
- **En SELVVALIDERENDE udledning slår en kode-whitelist.** Jeg krævede en
  `IT`-whitelist (36/63/43); den blev målt til at ramme 14 af 20 kampe og
  fejle TAVST. Løsningen blev at udlede mål af stillingen `Sc[Nm-1]` og kræve
  den ubrudte kæde 1..`Tr_i` mod VORES facit. Accepteret som strengt bedre:
  en ukendt kode kan ikke blive til et mål, og et annulleret mål falder ud af
  sig selv. Krav en whitelist, når der ikke findes et invariant at måle mod —
  ikke når der gør.
- **En krydsvalidering mod vores EGNE tal er også et STØRRELSESLOFT.** Kravet
  `maal.length === homeGoals + awayGoals` gør en liste fra en fremmed kilde
  umulig at blæse op. Se efter den slags dobbeltvirkning, før du beder om en
  separat `MAX_LEN`.
- **Et delvist svar må ikke markeres som færdigt.** Fejler `info/` alene,
  skrives kampen alligevel med `detaljerSyncedAt`, og filteret er netop
  tilstedeværelsen af det felt → `tilskuere` kommer aldrig igen for den kamp.
  Skriv "færdig"-markøren først, når ALLE de kilder, markøren dækker, svarede.

- **En normalisering ved en grænse skal ske på BEGGE sider af sammenligningen.**
  `rundeTal()` normaliserer kildens `round` til tal, men `runder` bygges stadig råt af
  `m.data.round` (superligaSync.js ~L630). Kørt: får dokumenterne strenge runder,
  vender PRÆCIS den fejl tilbage, som fixet lukkede — 0 ændringer, 0 mangler,
  drift-kortet GRØNT med "0 kamptider rettet". Ufarligt i dag (seed-vejen skriver
  tal; superliga-fixtures.json er 100 % `number`, og matches er kun globalAdmin-
  skrivbar uden type-vagt), men billig hærdning: kør begge operander gennem samme
  helper. Generelt: en type-normalisering, der kun rører den ene operand, FLYTTER
  fejlen — den fjerner den ikke.
- **En vagt, der aldrig har haft data at se på, er utestet i praksis.** SL-synkens
  genåbnings-forbud, <48t-alarm og ryd-aldrig-en-tid stod i koden i månedsvis,
  mens filteret tømte planen — korrekte, men aldrig kørt mod produktion. Går en
  kodesti fra "skriver aldrig" til "skriver 93 dokumenter", er det en NY skrivekilde:
  kør hele vagt-batteriet, også når diffen kun er én linje. Spørg altid ved en
  filter-rettelse: *hvad var downstream dødt, mens filteret var for stramt?*

- **En opdagelses-cache, der husker et POSITIVT svar for evigt, heler ikke.**
  ehf.js `opdaget` (c492396): et id læst som par A-B læses aldrig igen i instansens levetid
  (`if (v?.par) continue`), og kendtId peger fortsat på det. Skifter kildens id hold
  (pladsholder → rigtige hold), hænger kampen til kold start — fail-closed, men tavst
  for facit. Spørg ved enhver id-opdagelse: hvad UGYLDIGGØR et positivt svar?
- **`String(x)` på et fremmed JSON-felt kaster** for `{"toString":1}` ("Cannot convert
  object to primitive value"). En "ren, kaster ikke"-parser skal tjekke `typeof === 'string'`.
  Målt i ehf.laesTicker: én giftig kamp væltede hele hentFaerdige-partiet.

---

- **Ensomt surrogat → commit kaster, men kun for KORTE strenge** (BEKRÆFTET i
  emulatoren 2026-12-03, sec-kampur/sur2.cjs). protobufjs koder strenge < ~40
  bytes med egen utf8-writer (ensomt surrogat → ugyldig UTF-8 → `2 UNKNOWN:
  Application error processing RPC`, HELE batchen falder) og længere med
  Buffer.write (→ U+FFFD, tavst skrevet). `JSON.parse('"\\ud800"')` giver et
  ensomt surrogat, og `slice(0,N)` på UTF-16 kan selv skabe et. Fremmed tekst,
  der skrives til Firestore: `.toWellFormed()` (Node 22) eller klip på kodepunkter.
  `rensTekst` dækker det IKKE (og heller ikke bidi/\p{Cf}).

- **Et `somMs`/`new Date(x).toISOString()` på et klientfelt er en DoS-knap.** Firestore
  tillader tal op til 1e308 og maps med `seconds`; `toISOString` kaster over 8.64e15 ms.
  Tjek hver dato-formatering i scripts/rapporter, ikke kun i UI.
- **Genbrug en eksisterende korsel-tests stub i en PoC** ved at udtrække dens
  `String.raw`-konstanter med regex — så tester du med PRÆCIS samme allowlist.

## Livescore.com som kilde (trin 1 + trin 2 — LUKKET, med tre rester)

Kildevalget (DIREKTE mod `prod-cdn-public-api.lsmedia1.com`, ikke via `proxy/`)
er efterprøvet og holder: proxyen bruger en ANDEN leverandør
(`proxy/flashscore_client.py:37-39` → livescore.in / 50.flashscore.ninja),
dækker kun Superligaen (`tdf_api.py:175-204`), og `functions-platform/` har nul
afhængighed af den. En proxy foran ville tilføje et led, ikke en grænse.

**Endpointet:** `stage/soccer/{land}/{liga}/{OFFSET}` (hele sæsonen, 260 KB PL),
`incidents/soccer/{Eid}` (1,3 KB: `Tr1`/`Tr2`, `Trh1`/`Trh2`, `Incs` nøglet på
halvleg), `info/soccer/{Eid}` (182 B: `Vsp` tilskuere, `Vnm` stadion,
`Refs[0].Nm` dommer). Kræver `Referer: https://www.livescore.com/`. Ingen nøgle,
ingen `defineSecret`, intet at lække: kaldene bærer hverken uid, e-mail, cookie
eller token — kun vores egress-IP og kadence.

**Det sidste stisegment er et UTC-OFFSET I TIMER, ikke en version** (`/0`→19:00,
`/2`→21:00, `/2.5`→21:05, `/abc`→0 — målt på Eid 1793530). Det var mit
blokerende fund i trin 1. Trin 2 henter med `/0`, `noegleAfKamp` formaterer
vores `kickoff` med `getUTC*`, og BEGGE dele er testet:
`kampDetaljer.test.js:376` asserterer den præcise URL, og
`livescoreHold.test.js:140-179` kører en SOMMER- og en VINTERKAMP mod den
levende kilde (med `ctx.skip()`, ikke `return`).

**Mine ti trin-2-krav: 1-4 og 6-9 opfyldt, 5 og 10 delvist.** De to rester og
sweep-timeout-resten står i `Angrebsveje der VIRKER` (giftig post i
stage-listen; 5xx tælles som `uparsede` og fyrer alarmen med det forkerte
remedie; Drift-kortet skrives efter det dyreste led). Krav 6 (`IT`-whitelist)
blev bevidst erstattet af den selvvaliderende `Sc`-udledning — accepteret, se
faldgruberne. Med `selvmaal` (218373b) læses `IT` igen semantisk, men i den
SIKRE retning: kun 39 → selvmål, ukendt kode → almindeligt mål, og flaget
rører hverken kæde-tjek, måltal eller point. En fjendtlig kilde kan sætte
"selvmål" på en ægte scorer — ære, ikke point, og samme tillid vi allerede
giver kildens scorernavne. Skriveomfang, `maal[]`-loft, kredsløbsafbryder, callable-adgang og
AI-prompten er BEKRÆFTET RENT (se dén liste).

**Genbrugelig PoC:** `kampDetaljer.js` kræver kun `rensTekst` + `livescoreHold`
og kan `require`'es direkte fra node uden emulator. Fake db =
`{collection:()=>({doc:()=>gameRef}), batch:()=>({update:(r,o)=>skriv.push(...),
commit:async()=>{}})}`, `FV = {serverTimestamp:()=>'<<ts>>', delete:()=>'<<del>>'}`,
og en `fetchFn`, der matcher på `stage/` / `incidents/` / `info/` i URL'en og kan
returnere et TAL som HTTP-status. Mutationstesten køres ved at kopiere filen,
strenge-erstatte vagten og køre samme harness mod begge kopier.

**`rensTekst` fjerner `<>{}[]\``, kontroltegn og klipper til 40 — men IKKE `"`,
`&`, U+202E (RTL-override) eller nulbredde-tegn.** Ufarligt i React (escapes),
men et navn herfra i et HTML-ATTRIBUT ville kunne bryde ud
(`x"onmouseover="…`). Escap ved indsættelsen, hvis navnene nogensinde skal i
en mail.

**`detaljerVersion` er et NYT FELT PÅ KAMPDOKUMENTET, DER STYRER MASKINERI** —
præcis det tilfælde, `games/{id}/matches` "ingen affectedKeys-liste"-noten siger
skal spørges eksplicit. Filteret er
`d.detaljerSyncedAt && Number(d.detaljerVersion) >= DETALJE_VERSION`
(kampDetaljer.js L513). Målt: `Number({toString:null})` KASTER, og kastet ryger
ud af hele `syncKampDetaljerCore` — ét forgiftet kampdokument dræber dermed
detalje-synken for HELE spillet i hver kørsel (kørt: 1 giftig blandt 20 sunde →
0 skrevet). Kun globalAdmin/owner (eller et script) kan skrive feltet, og
sweep'ets catch gør det synligt som et rødt Drift-kort, så det er robusthed,
ikke en spillervej. Samme klasse som `Eid: {toString:null}`. Et for HØJT tal
(`'999'`, `Infinity`) fryser kampen for evigt OG fjerner den fra `manglede`, så
Drift-kortet viser 0 og ser sundt ud. Ét-linjes hærdning:
`const ver = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);`.
`>=` frem for `===` er stadig det rigtige valg: `===` ville få et TILBAGERUL til
at genhente alt og skrive FÆRRE felter oven i nyere data.

**Versions-bumpet genåbner ALLEREDE SYNKEDE kampe — og det er dem, kilden
først taber.** Går incidents for gamle kampe tabt (sæsonskifte), tælles de som
`uparsede`; er alle 8 valgte i en kørsel af den slags, fyrer index.js'
`detaljerAfvist`-alarm "kilden har sandsynligvis skiftet form" på en kilde, der
ikke har skiftet form. Samme fejl-remedie-forveksling som 5xx→uparset-resten.
Målt 1/9-2026: alle 54 færdigspillede kampe svarer stadig, så risikoen er
sæsongrænse-bunden, ikke aktuel.

**Efter-facit-vejen (61a6e71) — tallene, så de ikke skal måles igen.** Minut-
jobbet (`syncSuperligaResults`, hvert minut 12-23) kalder `efterFacitDetaljer`
ALLERSIDST, kun for `out.rettede`. Loft pr. spil pr. kørsel: 1 stage + 2×8 = 17
kald (målt), altså identisk med sweep'ets. Frekvensen er bundet af, hvor mange
kampe der får facit, ikke af minutterne: `pendingMatches` filtrerer `result`
væk, så en kamp optræder én gang. Værste realistiske aften (PL's samtidige
sidste runde, 10 kampe i samme minut) = 17 kald for PL + 13 for SL i ÉN kørsel;
resten falder til sweep'et.

**Budget-kommentaren i index.js L457-463 er et TAL UDEN KODE BAG.** Den siger
"15 s pr. spil er … et loft". Målt med et simuleret ur (stage 10 s, hvert
kald-sæt 10 s): reelt forløbet vægur = **20.000 ms**, fordi stage-kaldet ligger
FØR den første løkke-kontrol og budget-tjekket sidder i toppen af løkken —
ceiling er stage-timeouten (10 s) + ét kald-sæt over budgettet (10 s), ikke 15.
For to spil er værste tilfælde altså ~40 s af minut-jobbets 120 s. Ikke
farligt i dag, men skriv 20 s i planen, ikke 15.


**Live-mål-jobbet (f607272) — tallene, så de ikke skal måles igen.**
`syncLiveMaal` er et EGET onSchedule (`* 12-23 * * *`, 720 kørsler/døgn,
`timeoutSeconds: 60`), som pr. spil kører `pendingMatches` → `erIGang` →
højst `LIVE_LOFT = 10` incidents-kald. Varm cache = N kald; kold/404/ukobbelig
cache = 1 stage-kald (260 KB PL) OVENI, hvert minut — se VIRKER-listen.
Kredsløbsafbryder og alarm (`detaljerLukket`, doc-id `{gameId}_detaljerLukket`,
6 t dæmpning) DELES nu af tre producenter — sweep, efter-facit og live-jobbet
— med hver sin remedie-tekst, og den først fyrede vinder i seks timer.
`erIGang` (superligaSync.js) er det delte prædikat mellem puls-alarmen og
live-jobbet; det kaster aldrig, men er sandt for `live: {}` og `live: []`.
Drift-kortet hedder `livemaal` og skrives KUN, når `iGang > 0` (bevidst: 720
stille minutter må ikke koste 720 skrivninger) — så et kort fra en tidligere
kampaften bliver stående på Drift-fladen imens.

**Homoglyf-fælden (fundet i `scripts/maal-livescore.mjs`, siden rettet):** en
identifikator med U+0430 CYRILLIC A virker og linter rent. Grep efter ikke-ASCII
i identifikatorer, når en fil er skrevet ud fra en HAR-fil eller en browser.
---

## Live-tavs-alarmen (5e51155 → d5cc5e4) — EN ALARM, DER SKAL KUNNE STOLES PÅ

Bevaret, fordi den er det stærkeste eksempel på, at **en alarm selv skal
efterprøves med de to yderpunkter, den findes for** — og fordi begge huller
fandtes med grøn suite.

- **HUL 1 (lukket):** alarmen fyrede IKKE ved det udfald, den er bygget til.
  `hentLive` KASTER ved HTTP-fejl → `live = null` → betingelsen
  `out.pending > 0 && out.live && !out.live.pulsSkrevet` er falsk i BEGGE grene.
  40 minutters HTTP 500 midt i en kamp: kortet frosset, `driftAlarmer` TOM,
  grønt igen ved genkomst → intet spor.
- **HUL 2 (lukket):** alarmen fyrede, når INTET var galt. `pending` = kampe i
  2,5t-vinduet uden facit, ikke kampe i gang → efter slutfløjt er pulsen tavs
  pr. definition → alarm hver kampaften, hvor facit er >5 min forsinket. Mens
  klienten i samme tilstand med vilje kalder "Opdatering afbrudt" en LØGN
  (FootballTip.jsx L535-538).
- **Rettelsen:** tæl `kampeMedLevendeStilling(venter)` (kampe med skrevet `live`,
  status hverken 'slut' eller 'afbrudt', uden facit), og læs pulsen som
  `!!(ud?.live && ud.live.pulsSkrevet)`. 11/11 PoC-checks efter.
- **Målt forbrug:** stille minut = 1 query, 0 læsninger, 0 skrivninger. Tavst
  minut med kampe = +2 læsninger. 149 minutters udfald → `antal=1`
  (6-timers dæmpningen holder). Flapping kan ikke koste mere end ~1 åbning/6 min.
- **ACCEPTERET RESIDUAL:** er kilden nede FØR kickoff, skrives `live` aldrig,
  `liveIGang` er 0, og der kommer ingen live-alarm. Backstop er strandet-alarmen
  i sweep'et (kickoff + 2,5 t, 12×/døgn).
- `liveHeartbeatAt` bumpes af `events.length > 0`, og PL's `hentLive` er ikke
  matchweek-filtreret → en kamp UDEN FOR spillets runder kan holde pulsen frisk
  for et spil, den ikke tilhører. Kun i overlappende runde-weekender.

---

## Workflows som privilegie-grænse (seedTeams ca47a20 + fix-double-chance)

**Et `workflow_dispatch`-workflow med en fuld Admin-SDK-service-account ER en
callable** — bare med "hvem har write-adgang til repoet" som eneste
autorisation og shell som argument-parser. Gennemgå dem som callables.

- **Quoting afgør alt, og kan kun ses ved at KØRE run:-blokken.** seedTeams er
  ren: `--game "$SPIL"` og hele `$( … )` i `--teams` står i anførselstegn, så
  hverken resultatet eller variablen ordsplittes. 16 fjendtlige `SPIL`-værdier
  (` --skriv`, `$(touch …)`, backticks, `*`, newline/tab + flag, `-o`,
  sti-flugt) blev til NUL ekstra argv-elementer. `SPIL="--skriv"` fejler LUKKET
  i parseArgs. fix-double-chance har samme form UDEN anførselstegn og er hullet
  (se Chancen-afsnittet).
- **`[ "$APPLY" = "true" ] && args=…` fejler ikke åbent** og vælter ikke steppet
  under `bash -e` (AND-listen er ikke sidste kommando). Non-boolean API-værdier
  fejler LUKKET. `${{ inputs.X && '--flag' || '' }}` er sikkert FORDI inputtet er
  `type: boolean` — var det en streng, ville enhver ikke-tom værdi være truthy.
- **Godt håndværk værd at kopiere:** secret'en sendes via `env: SA:` og skrives
  med `printf '%s' "$SA"` (fix + audit + seedTeams). De ældre workflows
  (backfill-player-leagues L41/44, strip-public-user-emails L36/39,
  migrate-users L45-52) interpolerer `'${{ secrets… }}'` direkte i shell — et
  apostrof i secret'en ville bryde ud af strengen. De tre mangler også
  `permissions:`-blokken.
- **`{merge:true}` på et ARRAY erstatter det helt:** et felt, der findes i prod
  men ikke i filen, blev SLETTET af kørslen (vist i tør-kørslen som `→ —`).
  Ufarligt i dag, fordi `teams` kun har to skrivere og admins farve-overrides
  bor i `games/{id}.teamStyles`.
- **`games/{gameId}` har INGEN Cloud-Function-trigger** (kun matches, leagues,
  questions), så en skrivning dér kan ikke forstærkes.
- **CI (`ci.yml`) har nu `permissions: contents: read`** på workflow-niveau
  (L11-12, bekræftet 3/9 2026 ved #215) — den mangel er lukket. Triggere er
  `push` på main/master + `pull_request` (IKKE `pull_request_target`), og der
  er stadig ingen `secrets.` i filen: en fork-PR kører sin egen kode med et
  læse-only token og uden hemmeligheder. Kun `e2e`-jobbet uploader et
  artefakt (`playwright-report/`); frontend-jobbet uploader intet.
  Uløst rest: `firebase-tools` installeres globalt og UPINNET i to jobs
  (rules + e2e) — og fra #216 i et TREDJE: `test-report.yml`, som er det ENESTE
  af de tre med `contents: write` og et afsluttende `git push origin HEAD:main`.
  `actions/checkout` har ingen `persist-credentials: false` nogen steder i
  repoet, så tokenet ligger i `.git/config` og er brugbart for enhver kode i
  jobbet. Det er ikke en ny KLASSE (`npm ci` kører allerede fremmed
  postinstall i samme job), men den nye INSTANS er den privilegerede.
  `git add` navngiver de tre JSON-filer, så en forgiftet build kan kun ramme
  dem — men tokenet kan pushe frit uden om `git add`. Billig afbødning:
  pin versionen, eller `persist-credentials: false` + eksplicit token i
  push-steppet alene.
- **`roller.mjs`s nye SIKKERHED-mønster `/^\.github\/workflows\//` er for snævert:**
  `.github/dependabot.yml` findes i repoet og styrer automatiske afhængigheds-PR'er,
  og `.github/CODEOWNERS` ville styre review-krav. Brug `/^\.github\//`. Samme
  familie: `.env*` matcher INTET mønster, selv om `.env.e2e` afgør, om App Check
  springes over.

---

## Håndbold-VM 2027 / IHF (PR #240 del 1 → provider i del 2) — ÅBENT

Del 1 skriver intet og kalder ikke ihf.info fra serveren. Gennemgået på 3b7499e og igen
på 205fa54 (parser omskrevet, ukendt sport afvist). Status før provideren (syncProviders.js):
1. ihfParse a/b/c: LUKKET 205fa54 (BEKRÆFTET, se IKKE virker). Ny rest (d): ubegrænsede
   fejlbeskeder (2 MB målt) → skal afkortes, før de når driftlog/meldAlarm (VIRKER).
2. Provideren: svar-loft (fx 2 MB via content-length + læst længde), AbortSignal-timeout,
   ingen redirect til fremmed vært, ærlig UA, og INGEN browser-forfalskning (faldgrube).
   Kald `parseKampside(html, { ihfId })` med det id, der blev BEDT om — ikke et id fra siden.
3. Holdnavne fra IHF må ikke blive til holdnavne hos os: bind IHF-hold-id → seedet hold
   (VIRKER e). `__proto__` som holdnavn: `eloCurrent[n] = …` (gameScoring.js) er en
   prototype-tildeling → holdet forsvinder TAVST; i et Firestore-map 400 (læst, ikke kørt).
4. `status:'ukendt'` må ALDRIG tolkes som slut; et vedvarende 'ukendt' er providerens alarm.
5. Påstandene i runde 2 efterprøvet: golden (`npx vite-node scripts/sportprofil-golden.mjs`)
   byte-identisk med testdata og med scratchpad/golden-gammel.json; ingen kode skriver
   `game.sport` (scripts/games.mjs har intet felt); fodbold-vejen gennem omprisFraKnap er
   samme kald + samme svar.
PoC'er: scratchpad poc/*.cjs (3b7499e) og sec-r2/*.cjs (205fa54).
Del 2 (D5+D7, 680755b, 2026-11-02): facit i hånden + fasekalender RENT (se RENT). Åbent
for provideren: punkt 1d-4 ovenfor gælder stadig; synken respekterer `resultatKilde:'manuel'`.
Del 3 (D3/D6/D10/D11-12, bb9758a, 2026-11-02): RENT (se RENT). Seed af hvm2027 og
`puljeLockRound:1`/`maksStartRunde:1` kommer i en senere PR — angrib dér: SEED_FILER-
posten, at runde-puljens `puljeLockAt` står FØR runde 1 kamp 1, og at facit-fasens
kampe kun kan skrives af admin. Firebase-CLI fandtes ikke i dag: brug jar'en direkte.
D6 (fb7072f, 2026-11-03): seed + skjult spil RENT (se RENT). Næste angrebsflade er D8
(provideren: punkt 1d-4 ovenfor) og D9 (senere faser oprettes på SERVEREN — hvem kan udløse det,
og kan holdnavne fra kilden blive nøgler?).
D9+puls (haandbold-d9puls, 2026-11-03): callables RENT, én lav åben (VIRKER: championship-dubletter i bottens
favoritter; ret-kickoff-aftrykket er LUKKET, bekræftet 0a1f4aa). Holdnavne bliver aldrig nøgler (Map + hbKode-regex). Næste: D8.
Kvart-tipdag (0a1f4aa, 2026-11-05): `dato` i ret-kickoff + sidsteDato RENT (se RENT).
Landeflag (haandbold-flag, 2026-11-03): RENT (se RENT). Rest: ingen test scanner svg-
indholdet, så et udvidet flagsæt skal scannes i hånden (faldgrube).

## EHF-ticker som kilde (c492396, 2026-12-03) — dame-EM facit+live

PoC: scratchpad sec-ehf/poc.cjs (20 checks, ren node mod ehf.js — intet Firestore).
RENT: retning() ved hvert svar (forkert par / kickoff >36 t / vendt → korrekt), knockout
(uafgjort uden slut → null; 74≠86 uden klassifikation → null; slut med færre mål afvises af
facitFelter), vores()/liveStatusAf mod __proto__/constructor, headers (kun content-type,
Node-UA, ingen Referer, ingen /umbraco/), fast URL, redirect:'error', caches bundet til
VORE id'er (≤80 nøgler).
ÅBNE (ikke-blokerende): (a) mål ikke bundet til 0..99 — -7/1e15 når facitFelter (lempelig
uden slut) og skrives; (b) String(f.name/phase/nationAbbreviation) kaster → én kamp vælter
partiet (højlydt via driftlog); (c) opdaget-cachen glemmer aldrig et par (faldgrube);
(d) res.text() før 5 MB-tjek = intet hukommelsesloft (samme som de andre providere);
(e) hængt ticker under opdagelse: 24 kald/kørsel (hentLive gentager hentFaerdiges fejlede
kandidater) ≈ 60 s + kampkald, ehf er SIDST i 120 s-minutjobbet — rapport-løkken for ALLE
spil ligger efter. Regnet, ikke kørt.

3524bf4 (kampur + sidste målscorer, live.minut/live.sidsteMaal): ÅBNE, ikke-blokerende
(kilden er EHF, ikke en deltager): (f) ensomt surrogat i et KORT scorernavn vælter
spillets live-batch hvert minut, til næste mål (BEKRÆFTET emulator, formodet prod);
(g) bidi/zero-width/kontroltegn (U+202E, U+200B, \n, \0) går uændret til kortet —
RLO uden <bdi> vender «(Holdnavn)» bagefter. Klientens sidsteMaal() trimmer kun.

f0a3a16 (løbet, live.sidsteMaal.loeb): RENT. PoC scratchpad sec-loeb/poc.cjs (28 checks, ren
node). JSON kan kun give Infinity (1e400), aldrig NaN; isInteger-filteret i rigtigeMaal tager
Infinity/float/streng/null. 1e308 og ±1e308 sorterer korrekt (diff = ±Infinity, fortegn holder);
>2^53 kollapser til lige order → null; -0/0 → null. Streng/float-score bryder kæden → null.
loeb ≤ 99 fordi sidste mål kræver erMaal (MAKS_MAAL 99) og hvert led er +1. __proto__/
constructor som nøgle/org: filtreret/afvist. Worst-case sort ~70k mål i 5 MB: ~40 ms/kamp.
t uden .maal kaster, men t kommer altid frisk fra laesTicker (cachen holder rå d) — urørbar.
Klient: footballRounds.sidsteMaal binder loeb til heltal 1..99; SidsteMaal får g via liveScore.
Testhul: isInteger→typeof 'number' i rigtigeMaal overlever ehf.test.js (135 grønne) — godartet,
kæde-tjekket fanger konsekvensen.
