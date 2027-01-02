# Arkitektur & datamodel

Beskriver systemet **som det ser ud nu**. Ét repo bygger to apps (se README);
denne fil dækker begge, med vægt på platformen, der er den aktive.

## Overblik

```
React + Vite  ──VITE_PLATFORM_MODE──┬─ tip.vejleaa.dk   → projekt spil-89af9
                                    └─ tour.vejleaa.dk  → projekt tour-85928
   │  Firebase SDK (auth, firestore, functions)
   ▼
Firebase (region europe-west1)
   ├─ Authentication   e-mail/adgangskode + Google
   ├─ Cloud Firestore  data + firestore.rules (DELT af begge projekter)
   └─ Cloud Functions  to adskilte codebases:
        functions/           → tour-85928   (Tour-motoren)
        functions-platform/  → spil-89af9   (platformen)
```

De to functions-mapper kan ikke `require` hinanden — Firebase CLI'en validerer
en codebases secrets mod målprojektet. Fælles beregningslogik er derfor spejlet
mellem `src/lib/*.js` (ESM, browser) og `functions*/…js` (CommonJS, server).
**De skal holdes identiske.**

## Datamodel

### Globalt (deles af begge apps)

**`users/{uid}`** — den offentlige profil. Læsbar for alle godkendte brugere.
| Felt | Note |
|---|---|
| `displayName`, `avatarEmoji`, `favoriteTeam`, `teamTheme` | vises i lister |
| `role` | `owner` \| `globalAdmin` \| `player` — kun ejeren ændrer den |
| `status` | `pending` \| `approved` \| `rejected` |
| `emailOptOut` | fravalg af mails |
| `faellesNavnSatAt` | tidspunktet for sidste skift via callablen `saetFaellesNavn` (unikt fælles navn på hele platformen; endnu ikke kaldt af klienten, og reglerne låser først feltet, når klienten går gennem callablen) |

Ingen e-mail her. Reglerne afviser feltet.

**`userContacts/{uid}`** — `{ uid, email }`. Kun brugeren selv og admin kan
læse. Adskilt netop for at ingen kan trække alle deltageres adresser ud.

**`navneForsoeg/{uid}`** — `{ start, antal }`: forsøgsloftet for begge
navne-callables (`saetSpilNavn`, `saetFaellesNavn`; `functions-platform/spilProfil.js`).
Kun Cloud Functions — reglerne lukker samlingen for alle klienter (samme
mønster som `inviteAttempts/{uid}`), så brugeren ikke kan nulstille sin egen
tæller.

### Platformen: `games/{gameId}/…`

**`games/{gameId}`** — `name`, `type` (`football` \| `cycling`), `status`,
`season`, `order`, `startRound` (gaten — se invariant 1), `startAt` (kun
fald-tilbage for spil uden `startRound`), `puljeLockAt`, `standings` (officiel
tabel), `teamStyles`, `recappedRounds`, `snapshottedRounds`, `sidsteRecapAt`
(seneste opsamling — callablen `saetSpilNavn` læser den) og `navneskiftMeldt`
(ligaId → tidspunkt for ligaens seneste opslag; Runde-Botten melder et
navneskift i den liga, når det er sket efter dette).

| Subcollection | Doc-id | Indhold |
|---|---|---|
| `players/{uid}` | uid | deltagelse + point: `totalPoints`, `roundBonus`, `bonusPoints`, `rank`, `previousRank`, **`leagueIds`**. Navn pr. spil: `kaldenavn`, `forrigeKaldenavn`, `kaldenavnSatAt` (**kun serveren**, callablen `saetSpilNavn`) og `spilAvatar` (klienten, hvidlistet i reglen) — se `src/lib/spilNavn.js`. `joinedAt` er serverens ur (reglen kræver `request.time`), fordi admins dublet-tidslinje viser, hvem der kom først |
| `navne/{nøgle}` | navneNoegle(kaldenavn) | `{ uid, satAt }` — indekset, der gør spil-navne unikke. Ingen regel: kun serveren læser og skriver |
| `matches/{matchId}` | | `round`, `home`, `away`, `kickoff`, `odds`, `result`, `homeGoals`, `awayGoals` |
| `bets/{uid_matchId}` | **skal** være `uid_matchId` | `pick` (1/X/2), `chanceStake`, `points`, **`leagueIds`** |
| `puljeBets/{uid}` | uid | `championship` (6 hold), `correct`, `points` |
| `leagues/{leagueId}` | | `name`, `code`, `ownerUid`, `memberUids` |
| `leagues/…/messages` | | liga-væg (også Runde-Bottens opslag) |
| `leagues/…/questions` | | liga-ejerens egne spørgsmål + facit |
| `leagues/…/questionAnswers/{qId_uid}` | | medlemmernes svar |

Point skrives **kun** af serveren; reglerne afviser klienten. Det samme gælder
`leagueIds` på `players`. På **tippet** skriver klienten selv `leagueIds` — den
kan ikke slås op pr. dokument uden at sprænge Firestores grænse for opslag i én
forespørgsel — men reglen afviser ligaer, man ikke er med i (`hasOnly`), og
serveren retter feltet, når medlemskaber ændrer sig. `uid` og `matchId` er
uforanderlige efter oprettelsen.

### Tour (uændret siden 2026-spillet)
`stages`, `stageBets/{uid_stageId}`, `bonusQuestions`, `bonusBets`,
`leagues` + `leagueComments`/`leagueActivity`/`leagueBonus*`, `messages`,
`tipParticipation`, `riderProfiles`, `config`.

## To invarianter

**1. `game.startRound` gater alt.** Kampe i runder før spillets startrunde
vises ikke (`startGate.fraStartRunde`), giver ingen point
(`gameScoring.gatedIds`), udløser ingen påmindelser
(`reminders.upcomingMatches`) og nævnes ikke af Runde-Botten
(`gameRecap.runGameRoundRecap`). Så en sæson kan starte midt i. Efter et skift
i `startRound` skal totalerne genberegnes — knappen 🔄 **Genberegn point** i
Admin → Spil-tidsplan.

Beslutningen ligger ÉT sted: `src/lib/startGate.js`, spejlet til
`functions-platform/startGate.js`. Den lå før som en dato-sammenligning ni
steder, og en dato kan skære en runde midt over: Superligaens runde 3 spilles
7.-10. august bortset fra to kampe den 2.-3. september. Med en dato i det spænd
gav de to sene kampe point, mens de fire tidlige ikke gjorde — og combi-kuponen
blev bygget af de to, hvorefter runden talte som afgjort og Runde-Botten skrev
om den. Med runder kan det ikke ske: en runde er enten helt med eller helt ude.

`game.startAt` findes stadig som **fald-tilbage** for spil, der endnu ikke har
fået en `startRound`, og oversættes da med `rundeForTidspunkt` til den første
runde, der begynder på eller efter tidspunktet. Feltet forsvinder, når alle spil
har en startrunde.

**Ligaer kan starte senere end spillet.** `games/{id}/leagues/{lid}.startRound`
(helt tal >= 1, valideret i firestore.rules; kun ejeren skriver) gør, at kun
runder fra den og frem tæller i ligaens stilling. Grundlaget er
`players/{uid}.perRound` — spillerens point pr. runde inkl. rundens combi,
skrevet af `recalcPlayerTotal` sammen med totalen; en runde står med, så snart
ét af spillerens tips i den er afgjort, også med 0, mens en runde uden afgjorte
tips har ingen nøgle — og summen lægges af
`ligaPoint` (spejlet src/lib ⇄ functions-platform). Ved siden af står
`players/{uid}.opdelingPerRunde` — rubrikkerne (1X2, Chancen, combi) pr. runde
med PRÆCIS samme nøgler, skrevet i samme transaktion, så ligaens regnskab kan
vises kolonne for kolonne fra startrunden (puljen er spil-niveau og lægges på
af fladen). Rubrikkerne summer præcis til rundens tal, hvor resten er ren
afrunding; en større rest (point fra en kamp, opdelingen ikke kan læse) står
åben. Fladen lægger sammen i `src/features/games/ligaOpdeling.js` (klient-only,
som rundeSejre) og stemmer summen mod ligaens total med samme
`opdelingsAfvigelse` som spillets regnskab: en åben rest giver en stjerne
(totalen er den rigtige), mens en spiller uden feltet — eller uden en talt
runde i det — får «–» og en henvisning til 🔄 Genberegn point. Puljebonussen tæller kun
for ligaer med startrunde <= spillets puljegrænse (`puljeMaksStartRunde(game)`:
`game.pulje.maksStartRunde`, ellers `PULJE_MAKS_STARTRUNDE` = 3): den tippes før
sæsonen, så senere medlemmer kunne ikke være med. En runde-pulje
(`facitKilde: 'runde'`, "hvem når semifinalerne?") afgøres af holdene i en fase
af kalenderen; HVORNÅR er ét prædikat for server og flade
(`src/lib/puljeFacit.js` ⇄ `functions-platform/puljeFacit.js`). Saldoen (banken for Chancen)
er ALTID spillets samlede — der er ét bet pr. kamp, delt af alle ligaer.
Runde-Botten springer runder før ligaens start over og skriver ligaens egne
totaler.

**En turnering har en fasekalender.** `games/{id}.faser`
(`[{navn, bestemt?, fra, til, start, sidsteDato?, knockout?, antalKampe?}]`, seedet fra
`scripts/games.mjs`) er den eneste kilde til, hvad en runde (= en tipdag)
hedder ("Indledende runde · dag 2"), hvor mange der er ("Dag 7 af 16"), om
en fase kommer, før dens kampe er oprettet, og om en runde er knockout. En kamp
har intet fase-felt — det udledes af `round`. Logikken bor i `faser.js`
(spejlet src/lib ⇄ functions-platform); fladerne og Runde-Botten gater på
evnen `harFaseKalender`, og uden kalender (Superligaen, Premier League) — eller
med en, der ikke består `faseKalenderFejl` — er hver tekst den gamle ("Runde N
af M"). Tilbagefaldet er ikke tavst: `faseKalenderAdvarsel` melder fejlene i
Runde-Bottens log og som rød linje under Admin → Spil-tidsplan (et spil uden
`faser`-felt advarer ikke). En runde er som udgangspunkt én spilledag, og
formkontrollen forudsætter højst én runde pr. dato: næste fase kan tidligst
starte forrige fases `start` + dens antal runder. Undtagelsen er `sidsteDato`:
en fase med ÉN runde (`fra` = `til`) kan spilles over flere datoer — én tipdag
over to aftener, som Håndbold-VM 2027's kvartfinaler (runde 14, tir 26/1 + ons
27/1; 16 runder i alt). Runden dækker `start..sidsteDato`, og næste fase kan
tidligst starte dagen efter `sidsteDato`. En fase med flere runder kan ikke
have feltet (datoer pr. runde i et gruppespil over flere dage er ikke
understøttet og afvises). Hvilke datoer en runde har, og hvilken runde en dato
hører til, svarer `rundeDatoer`/`rundeForDato` i `faser.js` på — ét sted for
D9, puljen og etiketterne. `scripts/lib/haandboldProgram.mjs` bygger feltet:
faser med `enRunde` i `VM_FASER` (kvart, semi, finale) bliver én runde.

**En turnering kan have grupper.** `games/{id}.grupper` (`{point, faser:
[{fase, videre, grupper: [{navn, hold} | {navn, fra}]}]}`, seedet fra
`scripts/games.mjs`, bygget af kampprogrammet) er et EGET felt — ikke en del
af `faser`, for `faseKalenderFejl` afviser ukendte nøgler, og en fejl i
grupperne må ikke vælte kalenderen eller D9. Kun de indledende gruppers hold
gemmes; hovedrundens hold udledes af de hovedrundekampe, ejeren lægger ind
(IHF afgør, hvem der gik videre — vi genudleder det ikke). Logikken bor i
`src/lib/grupper.js` (kun klienten; spejlet til functions-platform fødes den
dag, serveren skal bruge den). Stillingen regnes af kampenes facit efter IHF's
reglement (point → indbyrdes → målforskel → mål → delt plads). Fanen 📊 Grupper,
kampkortets «Gruppe A», guidens sætninger og ⚠️ i Spil-tidsplan gater alle på
evnen `harGrupper(game)`; `grupperAdvarsel` melder ugyldige grupper og
uenighed mellem stillingen og de indlagte hovedrundekampe.

Sportens ord ("Dagens konge" i håndbold) står i `SPORT_ORD` ved siden
af sportsprofilen, ikke i den — også den ordinære spilletid ("60 min") og
sportens tegn. Sportens evner står i `SPORT_EVNER` (fx neutral bane), og
`harHjemmebane(game)` kræver ja fra BÅDE evnen og profilens HFA > 0; en test
over begge registre sikrer, at de ikke modsiger hinanden. Ordene for "runde" i
en sætning ("runden"/"dagen", "i runden"/"på dagen", "sæsonen"/"turneringen")
kommer fra `rundeOrdene(game)` i `faser.js`, og `harKnockout(game)` siger, om
kalenderen har knockout-faser (invitationen og guiden). En knockout-kamps
slutresultat efter forlængelse/straffekast (`slut`) vises med
`stillingTekst()`/`slutTekst()` fra `facit.js` («30-30 · 35-34 e.f.») — kun når
det hænger sammen med stillingen efter ordinær tid (data-gate) — og reglen ved
knapperne kommer fra `knockoutRegel(game)`, gatet på `erKnockout(game, round)`.
Guidens afsnit om den levende stilling gates på `harLiveStilling` (kilden har
`hentLive`, spilEvner.js).

**2. `leagueIds` styrer, hvem der ser hvad.** Både stillingen og andres tips er
jeres indbyrdes opgør: man ser kun spillere, man deler mindst én liga med.
Feltet står to steder, fordi reglen skal kunne afgøres ud fra dokumentet alene.
Kæden er:

```
leagues.memberUids  ──syncPlayerLeagues (trigger)──▶  players/{uid}.leagueIds
                                                 └──▶  bets/{uid_matchId}.leagueIds
                                                        │
firestore.rules: læs players kun hvis leagueIds overlapper mine
                 læs andres bets kun EFTER kickoff og med samme overlap
                                                        │
useGameStandings:     where('leagueIds','array-contains-any', mine)   ← «mine» = MIT players-dokuments
                                                                          leagueIds, i bidder à 30
useMatchLeagueBets:   where('matchId','==',…) + samme array-contains-any
```

`useGameStandings` bygger forespørgslen af **mit eget** `players/{uid}.leagueIds`
(samme kilde som reglens `myLeagueIds()`), ikke af ligaernes `memberUids`: i
vinduet, før `syncPlayerLeagues` har spejlet en ny liga, ville ét ukendt id
afvise hele forespørgslen.

**Ligaen for alle** (`games/{g}/leagues/alle`, «Alle i spillet») er en liga
som de andre i kæden ovenfor: `memberUids` spejles til `leagueIds`, så hele
feltet ser hinandens point og startede tips. Den har ingen ejer og ingen
kode, og den kan ikke oprettes, slettes eller omdøbes fra klienten
(`leagueId != 'alle'` i create). En aktiv deltager må selv melde sig ind,
med præcis `memberUids + [mig]`. Den giver ingen vægskrivning (kun botten)
og ingen adgang til private beskeder (`ikkeAlleLiga` i `bothShareLeague`).
Indmeldingen sker ved tilmelding (`alleLigaVedTilmelding`) og ved den
bagfyldende callable `meldAlleIndIAlleLiga`. Afgange huskes i
`games/{g}/alleLigaAfgang/udmeldte`. I fladerne er standardvisningen
**vennekredsen** (ens private ligaer; `src/features/games/ligaFelt.js`), og
hele feltet er et valg og en ekstra linje på facit-kortet.

Firestore-regler er **ikke filtre**: kan reglen ikke afgøres for hvert dokument
i en forespørgsel, afvises hele forespørgslen. Derfor skal klientens query
matche reglen præcist. Brister ét led i kæden, ser brugerne en tom stilling
eller ingen tips fra ligaen — uden fejlbesked. Kør backfill, se
[drift.md](drift.md).

Samme mønster gælder liga-spørgsmålenes svar: andres svar er først læsbare, når
spørgsmålet er lukket, og `useLeagueQuestions` forespørger tilsvarende.

## Scoring

| Spil | Klient | Server | Regler |
|---|---|---|---|
| Superligaen | `src/lib/superligaScoring.js` | `functions-platform/superligaScoring.js` | 1X2-point = kampens odds, frosset ved kickoff (træf-bonussen er 0; gulv og loft er pr. sportsprofil, `SPORT_PROFILER[sport].odds`: fodbold har GULV 1,10 og **intet loft** (`max: null`), håndbold gulv 1,01 og loft 25 — se [spilbalance.md](spilbalance.md)); combi-runde-bonus (2·√produkt af ramte odds, loft 25, kuponen er rundens kampe i samme uge); Chancen (indsats × odds−1, loft 8 og 15 % af saldo); pulje-tip (6 hold × 4 point + 10 i bonus); Elo-lite driver oddsene |
| Tour | `src/lib/tourScoring.js` | `functions/tourScoring.js` | etape-tips + klassementer |

Afregningen sker i `functions-platform/gameScoring.js`: når en kamps `result`
sættes, scores alle bets på kampen, og totalen genberegnes for **alle med tip i
kampens runde** — ikke kun dem med tip på kampen — i en transaktion pr. spiller
(rå bet-point + combi-bonus + pulje-bonus, gulvet ved 0). Runden og ikke kun
kampen, fordi combi-bonussen ikke kræver, at man har tippet hele kuponen: en
kamps facit kan gøre kuponen komplet (eller ufuldstændig igen) for en spiller,
der ikke har tippet netop den kamp. Udvælgelsen er ÉN funktion,
`kampeTriggerenLaeser`, delt med facit-prognosen (`manuelFacit.pointPrognose`).

**Serveren er eneste autoritet.** Klientens validering (fx Chancens loft) kan
omgås, så den skal altid have en pendant på serveren.

## Baggrundsjobs (platformen)

| Funktion | Udløses af |
|---|---|
| `recomputeGameMatch` | skrivning til `games/{g}/matches/{m}` med nyt `result` → afregning + levende Elo + Runde-Botten |
| `syncPlayerLeagues` | skrivning til `games/{g}/leagues/{l}` → opdaterer `leagueIds`; forlader nogen en liga-kopi, huskes det i markørens `udmeldte` (`games/{g}/ligaKopier`), så «🔁 Kopiér ligaerne» aldrig melder dem ind igen |
| `ligaKopiVedTilmelding` | oprettelse af `games/{g}/players/{uid}` i et spil med `forgaenger` → melder den nye spiller ind i kopierne af de ligaer fra forgængeren, admin har **valgt** (`games/{g}/ligaKopiValg`, server-only; en kopi uden valg-dokument gælder som valgt), og opretter kopien, når hun er ejer. En liga, der ikke er valgt eller er fravalgt, røres ikke og giver ingen alarm. En fejl melder alarmen `ligaKopi` |
| `syncSuperligaResults` | tidsplan `* 12-23` → henter facit for alle spil i `SYNCED_GAMES` via deres synk-provider (`syncProviders.js`) |
| `gameTipReminders` | daglig tidsplan → mailer dem, der mangler at tippe |

Runde-Botten (`gameRecap.js`) kalder Claude, når rundens sidste kamp er afregnet,
og poster et resumé på liga-væggene. Den er idempotent via `game.recappedRounds`,
og et AI-udfald må aldrig vælte selve afregningen — fejl logges kun.
