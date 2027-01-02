# Admin-vejledning

Daglig drift. Fanerne skifter efter hvilken app du er logget ind på —
**platformen** (tip.vejleaa.dk) og **Tour** (tour.vejleaa.dk) har hver deres sæt.

## Roller
| Rolle | Udpege admins | Godkende brugere | Spil, resultater, mails | Tippe |
|---|:---:|:---:|:---:|:---:|
| **Ejer** (dig) | ✅ | ✅ | ✅ | ✅ |
| **Global admin** | ❌ | ✅ | ✅ | ✅ |
| **Liga-admin** (pr. liga) | ❌ | ❌ | kun ligaens egne spørgsmål, medlemmer og navn | ✅ |
| **Spiller** | ❌ | ❌ | ❌ | ✅ |

Udnævn globale admins under **Admin → Brugere → ↑ Til global admin** (kun ejer).
Liga-admin følger med at have oprettet ligaen.

## Faner

**Begge apps:** Brugere · Tests · ✉️ Mail-log · 📈 Aktivitet · 📣 Send mail (ejer)

**Kun platformen:** 🗓️ Spil-tidsplan · 🎨 Hold-farver og navne · 🔔 Påmindelser · 🤖 Runde-Botten · 🧑‍🤝‍🧑 Liga-medlemmer · 🧠 Liga-quiz · 🩺 Driftstatus

**Kun Tour:** 🚴 Tour · 🏷️ Ryttertyper · Bonus · Ligaer · 📋 Køreplan · ⚙️ Indstillinger

## Brugere

- **Godkend nye spillere:** nye brugere lander som *afventer*. **Godkend** eller
  **Afvis** i listen. Brug **Godkend alle**, når en invitationsrunde vælter ind.
- **Login-metode** vises pr. bruger: E-mail, Google eller ❔ Ukendt (ældre
  konti, hvor metoden ikke er registreret).
- **🔑 Nulstil kodeord** (ejer): sender et nulstillingslink via egen SMTP, som
  leverer mere pålideligt end Firebases egen mail. Linket vises også, så du kan
  sende det manuelt.
- **✏️ Skift e-mail** (ejer): ændrer Auth-kontoen og kontakt-mailen med det
  samme, uden bekræftelsesmail. En Google-konto logger dog stadig ind med sin
  Google-adresse.
- **🗑️ Slet** (ejer): fjerner login og profil fra **dette** projekt. I hvert
  spil, brugeren er med i, slettes tips på kommende kampe og medlemskab af
  ligaer; tips på spillede kampe og point bliver stående som arkiv i spillet
  (samme model som «Forlad spil»). Ligaerne mister brugeren også bagud: deres
  stilling og rundesejre regnes om uden hende. Har brugeren
  point, spørges der en ekstra gang; ejer brugeren en liga, afvises sletningen,
  til ligaen er slettet eller overdraget. Sletter man på platformen, rører det
  ikke tour-85928 eller vm2026-tip — de er adskilte Firebase-projekter med
  hver sine konti.

## Spil-tidsplan (platformen)

Spillene står med de **aktive øverst** (Åben og I gang) og de **afsluttede
nederst** under overskriften *Afsluttede spil* — begge nyeste først. Samme
rækkefølge som på 🎮 Spil. «Nyeste» er spillets `order` i `scripts/games.mjs`
(den rækkefølge, spillene blev oprettet i); Håndbold-VM 2027 har en lavere
order end Dame-EM 2026, selv om det starter senere — i dag står det over, fordi
Dame-EM er afsluttet, men når begge er afsluttet, står Håndbold-VM under Dame-EM.
Skifter du et spils status til eller fra Afsluttet og trykker Gem, flytter
rækken — siden ruller med, og kvitteringen ved «Gemt ✓» siger hvorhen.

- **Starttidspunkt** afgør, hvornår spillet tæller fra. Kampe før det vises
  ikke, giver ingen point og udløser ingen påmindelser — så en sæson kan starte
  midt i, fx fra runde 2.
- **Bonus-deadline** lukker pulje-tippet. Den behøver ikke ligge før runde 1;
  giv gerne tid til at få spillere med. **Men aldrig senere end puljegrænsen**
  (runde 3, medmindre spillet har sin egen — `pulje.maksStartRunde` i
  `scripts/games.mjs`): ligaer med senere startrunde tæller ikke puljebonussen
  med (den blev tippet før deres start), så en senere deadline ville tage
  bonuspoint fra ligaer, der ellers kunne have været med. I en turnering er en
  runde en **dag**, så standardgrænsen betyder dér, at en liga oprettet på
  turneringens 4. dag mister puljebonussen.

  Et spil kan i stedet få deadlinen **udledt af en runde** (`puljeLockRound` i
  `scripts/games.mjs` — sådan er Premier League sat op): har spillet en
  **kickoff-synk**, sættes bonus-deadlinen automatisk til det **tidligste
  kickoff i den runde**, og den følger med, hvis kampen flyttes — **indtil den
  er passeret**. Den udledes
  ved kickoff-synken, så efter en seed af et sådant spil skal du køre
  **🗓️ Synk kamptider nu** (eller vente på det daglige job), før deadlinen
  står — indtil da viser pulje-fanen "Endnu ikke åbnet". Knappen findes kun på
  et spil med kickoff-synk; uden den gælder afsnittet nedenfor. En **passeret**
  deadline flyttes aldrig igen — hverken ud i fremtiden (så puljen kan ikke
  genåbnes, efter alle har set hinandens tip) eller tilbage (synken omskriver
  ikke historikken). Står deadlinen tom (uden en gyldig tid), sætter synken den
  stadig til rundens tidligste kickoff, når det også er passeret. Tør-kørslen
  under **🗓️ Synk kamptider nu** siger, hvad der skete med den: sat, uændret,
  passeret og står fast, afvist, eller at runden endnu ingen kampe har.

  Har spillet `puljeLockRound`, men **ingen kickoff-synk** (Håndbold-VM 2027,
  hvis kilde ikke er i drift endnu), udleder intet
  deadlinen, og der er ingen **🗓️ Synk kamptider nu**. Så er feltet
  redigerbart, og der står hvorfor: sæt det til rundens første kickoff — aldrig
  en placeholder — og tryk **Gem**. Får spillet senere en kickoff-synk, flytter
  den deadlinen til rundens tidligste kickoff, så længe den ikke er passeret;
  er den passeret, før synken kommer, flyttes den ikke, så vent ikke på synken.
  Sådan gik det dame-EM 2026: deadlinen blev sat i hånden 3/12, kickoff-synken
  kom 6/12, og den håndsatte (passerede) deadline står fast.

  **Sæt deadlinen, FØR du viser spillet og sender invitationer.** Uden den er
  pulje-tippet lukket, og invitationen nævner ingen deadline. Mangler den på et
  spil, hvor den sættes i hånden, står der en rød advarsel over
  **👁️ Vis spillet**.
- **Runde-pulje (turnering):** en pulje med `facitKilde: 'runde'` og
  `facitFase: 'Semifinaler'` spørger "hvilke hold når semifinalerne?". Den
  afgøres, så snart **alle** fasens kampe (fasens `antalKampe`) er lagt ind med
  begge hold — ikke når kampene er spillet. Pointene skrives på stillingen ved
  den næste kamp, der får et facit, eller i samme øjeblik facit-fasen bliver
  hel med **📥 Læg næste fases kampe ind** — eller med vilje: **🎖️ Afregn puljen**
  her under Spil-tidsplan (kun for en runde-pulje) viser først i en tør-kørsel
  facit, antal tip og point, og først derefter kommer knappen, der afregner.
  Brug den, hvis fasen er rettet efter sidste kamp — så starter intet resultat
  afregningen. Kan puljen aldrig afgøres (fasen findes ikke i kalenderen,
  forkert antal hold, et bundspørgsmål …), står det med rødt øverst på spillet
  her — og så afregnes intet, heller ikke når fasens kampe er rigtige. Drift-
  alarmen **«Puljen kan ikke afgøres»** (under 🩺 Driftstatus og i
  alarm-mailen) tjekkes i hver Times-sweep (kl. 02:25 og hver time 13:25–23:25
  dansk tid, så længe spillet er Åbent eller I gang) og ved hvert nyt facit:
  - en konfigurationsfejl, for mange kampe i fasen eller et hold i to kampe
    melder den med det samme;
  - for få kampe eller et manglende hold melder den først fra dagen **efter**
    fasens startdag (dansk dato) — i praksis ved sweep'et kl. 02:25 natten
    efter. Det gælder også, når semifinalerne slet ikke er lagt ind.
    Læg dem ind med **📥 Læg næste fases kampe ind** (eller ret dem, der er
    lagt forkert ind, med en udvikler i konsollen), og tryk så
    **🎖️ Afregn puljen**, hvis den ikke allerede er afregnet.

  Alarmen lukker selv, når puljen kan afgøres — også selv om ingen har tippet.
  Den lukker **ikke**, blot fordi den forkerte kamp er slettet: står fasen
  derefter halvt lagt ind, er puljen stadig ikke afgjort.

  **«Stadig med».** Efter deadline står der på spillerens Pulje-fane, hvor
  mange af hans fire hold der stadig er med («Tre af dine fire er med i
  hovedrunden — Norge er ude»), og i afsløringens holdtabel er de udskilte
  hold streget over. Det følger kun HELE faser: et hold er ude, når næste
  fase er lagt helt ind uden det (alle 36 i hovedrunden, alle 4
  kvartfinaler). Det er ikke point. Runde-Botten fortæller det i det første
  dagsopslag, efter fasen er blevet hel. Står der et hold i en fase, som ikke
  var med i fasen før, eller står holdene ikke lige mange gange (en
  forbytning), slukker linjen, og Drift-kortet «Fasekampe-vagt» siger hvorfor.
- **🏁 Status** er spillets livscyklus og et bevidst valg — den følger *ikke*
  automatisk starttidspunktet eller sidste kamp:

  | Status | Betyder |
  |---|---|
  | **Åben** | Kan tilmeldes. Spillerne kan også forlade spillet igen, også med point: de forsvinder fra stillingen og deres ligaer, tips på kommende kampe slettes, men point og historik arkiveres (`forladt: true` på deltagelsen) — kommer de tilbage i sæsonen (eller turneringen), får de stillingen igen. Ejer spilleren en liga i spillet, skal ligaen slettes først. |
  | **I gang** | Forlad-knappen er væk. Påmindelser sendes — medmindre de er sat på pause under 🔔 Påmindelser. |
  | **Afsluttet** | Flytter ned under *Afsluttede spil* nederst på 🎮 Spil (for deltagerne — et afsluttet spil vises dér kun for dem, der var med, og for eksterne spil) og i Spil-tidsplan. Ude af "Åbne spil — deltag" og af 🔔 Påmindelser-fanen, og det daglige påmindelses-job springer spillet over. Stilling og historik kan stadig ses, og du kan stadig rette facit (✍️ Sæt eller ret facit i hånden) og genberegne. Strandet-alarmen vogter ikke længere et afsluttet spil uden synk. Den officielle tabel FRYSES (standings-synken springer spillet over) — sæt derfor **aldrig PL-foråret til Afsluttet, før 🏁 Sluttabellen er afregnet** (docs/drift.md, *PL-foråret*). Står det allerede som Afsluttet uden afregning, siger advarslen under vælgeren det: sæt det tilbage til **I gang**, så opdateres tabellen igen. |

  Et **eksternt** spil (fx Touren, der kører i sin egen app) bliver stående på
  oversigten som link-ud, også når det er afsluttet — bare med grå etiket,
  under *Afsluttede spil* (aktive eksterne spil står under *Andre spil*).
  Statussen findes kun på platformen; tour.vejleaa.dk ser uændret ud.
- **👁️ Vis spillet / 🙈 Skjul spillet** styrer, om spillet står under "Åbne
  spil — deltag". Knappen virker **med det samme** — Gem rører den ikke, og
  den ændrer ikke status. Den vises kun på spil, hvor synligheden betyder
  noget: et **eksternt** spil vises altid som link-ud, og et **afsluttet** spil
  er altid ude af oversigten, uanset hvad feltet står til.

  **Skjul et nyt spil, før det seedes.** Det gøres i `scripts/games.mjs` med
  `joinable: false` på spillets række — begge Premier League-spil (efterår og
  forår) er oprettet sådan. Feltet er admin-ejet, så listen bestemmer **kun** ved oprettelsen: har
  du først afsløret spillet, skjuler en senere seed-kørsel det ikke igen. Der
  er ingen automatik, der gør det for dig; opretter du et nyt spil uden
  `joinable: false`, ligger det på forsiden i samme sekund, det seedes.

  **Skjult betyder kun "ikke annonceret" — ikke hemmeligt.** Spillet ligger i
  enhver godkendt brugers spil-liste (appen henter hele listen), kampene kan
  læses af alle godkendte, og den der kender adressen kan **tilmelde sig**.
  `joinable` findes ikke i sikkerhedsreglerne og er ikke en spærring. Spillere,
  der allerede er tilmeldt, beholder desuden spillet under "Mine spil" — skjul
  fjerner det kun fra tilbuddet til dem, der ikke er med endnu.

  **Gennemgang kræver, at du tilmelder dig.** En ikke-tilmeldt ser kun et
  Deltag-kort på `/spil/{spil-id}` — alle faner (Tip, Tabel, Elo, Guide) ligger
  bag tilmeldingen. Meld dig selv til det skjulte spil, gennemgå kampene, og
  klik derefter **👁️ Vis spillet**.
- **🔄 Genberegn point efter start-ændring** — kør den, når du har flyttet
  starttidspunktet, så tidligere runders point forsvinder fra totalerne straks.
- **💰 Ompris kampene** — kør den, når **odds-modellen** er ændret (uafgjort,
  Elo, gulv/loft). Odds er frosne på hver kamp og skrives normalt kun om, når
  et resultat lander; uden knappen ligger en model-rettelse død, indtil en
  tilfældig kamp bliver afgjort. Den viser **altid en tør-kørsel først** med
  før/efter for hver kamp — skrive-knappen dukker først op, når du har set
  listen. Låste og spillede kampe røres ikke.
  **Vigtigt:** allerede afgivne tips på de omprisede kampe afregnes til de
  NYE odds, også Chancen. Ompriser du midt i en runde, så sig det til
  spillerne, mens de stadig kan nå at rette deres tip.
  Har spillet et `sport`-felt, platformen ikke kender (fx tastefejlen
  `handbold`), afviser knappen med en **rød besked** — også tør-kørslen, og
  før der er regnet noget. Står `sport` i `scripts/games.mjs`, så ret det
  dér og kør `seedGames` — først som tør-kørsel, så med `seedGamesSkriv`;
  skal feltet væk (fodbold), så fjern det i
  Firebase-konsollen — `seedGames` kan ikke fjerne et felt. Kør så igen.
- **✍️ Sæt eller ret facit i hånden** — på hvert kampspil, lige under
  **⬇️ Synk resultater nu**. Nødbremsen til en kamp, kilden ikke leverer, eller
  et forkert facit; tør-kørsel først. Se *Facit i hånden* under Resultater.
- **📥 Læg næste fases kampe ind** — på en turnering med fasekalender (i dag
  Håndbold-VM 2027 og dame-EM 2026), så længe den er Åben eller I gang, lige efter ✍️.
  Hovedrundens og knockout-fasernes kampe findes først, når holdene kendes, og
  de lægges ind her. For dame-EM kan rækkerne **udfyldes fra EHF** med
  **📋 Hent fra EHF** inde i panelet — den opretter intet selv. Se *Næste
  fases kampe* under Resultater.
- **🔐 Genopbyg liga-adgang til stillingen** — kun nødvendig, hvis stillingen
  står tom. Se [drift.md](drift.md).
- **🔁 Ligaerne fra …** — kun i rækken for et spil med et forrige spil (i dag
  PL-foråret), nederst. Her **vælger du, hvilke af efterårets ligaer der
  kopieres** (flueben), og kopierer dem. Det er det samme kort som under
  🧑‍🤝‍🧑 Liga-medlemmer — se *🔁 Kopiér ligaerne* dér.

## Påmindelser (platformen)

- **🔔 Send påmindelser nu** mailer de spillere, der mangler at tippe på kampe
  i det næste døgn. Kampe før spillets start tælles ikke med. Sender du, mens
  SMTP er nede, får du besked om **hvor mange** der slog fejl — ikke et grønt
  "Sendte 0".
- **⏸ Sæt påmindelser på pause** er et **nødstop pr. spil**: den standser KUN
  det daglige 09.00-job for netop dét spil. Resultat-synk, pointafregning og
  Runde-Botten kører videre, og *Send påmindelser nu* virker stadig i hånden.
  Brug den ved fx en dobbeltsending eller et testspil — ikke som sæsonværktøj:
  spillerne får ingen besked om, at mailen udebliver, så en glemt pause koster
  dem en deadline. Derfor står pausen på **Admin → 🩺 Driftstatus**, og kortet
  bliver **rødt**, hvis der er kampe inden for det næste døgn, mens pausen er
  slået til. Knapperne er slået fra for spil, jobbet alligevel springer over
  (kræver status Åbent eller I gang).
- **Liga-spørgsmålene** har deres egen svar-status: knappen **🔎 Hvem mangler
  at svare?** bor på ligaens kort under spillets 👥 Ligaer-fane (alle
  medlemmer kan se den — ikke kun her i admin), for spørgsmålene ejes af
  liga-ejeren, ikke af platformen.
- **🎯 Hvem mangler at tippe?** viser pr. runde hver deltagers dækning (fx
  4/6) og hvilke kampe der mangler — men aldrig *hvad* der er tippet: du
  spiller selv med, så 1X2-valg er skjult, til kampen er gået i gang. Kortet
  siger også, hvor mange *Send påmindelser nu* rammer lige nu (knappen rykker
  kun for kampe i det næste døgn, ikke for hele runden). En manglende kamp
  med passeret kickoff står som "nåede det ikke" — der er ingen at rykke.
- **🎖️ Pulje-status** viser, hvem der mangler at afgive pulje-tip, og
  **📣 Ryk dem der mangler** sender en mail til netop dem. Knappen forsvinder,
  når puljen er låst.
## Runde-Botten (platformen)

Botten skriver et opslag på hver **ligavæg**, når rundens sidste kamp er
afregnet — resultater, stillingen og Chancens gevinster og tab (den driller
kærligt, men må aldrig håne en lille indsats eller hænge nogen ud for et tab). Den lå før under Påmindelser, men en påmindelse tikker ind til dig,
mens botten skriver et sted, alle kan læse — derfor sin egen fane.

- **🧪 Forhåndsvis runde-opslag** genererer teksten uden at poste. Du får ét
  kort **pr. liga**: hver liga hører kun om sine egne medlemmer.
- **Post runde-opslag nu** lægger den på alle liga-vægge — kun én gang pr.
  runde. Normalt kører den selv efter rundens sidste kamp.
- **Navneskift**: har en spiller skiftet sit navn i spillet siden ligaens
  sidste opslag, siger botten det med begge navne («Anders hedder nu
  Tipkongen»), så ligaen ved, hvem der er hvem. En liga, der blev sprunget over
  (fx før sin startrunde), får skiftet at vide i sit næste opslag. Admins
  «Nulstil spil-navn» meldes ikke.
- **Liga-spørgsmålene afslører botten også**: når liga-ejeren sætter facit,
  poster den svar, vindere og point på **den** ligas væg — én gang pr.
  spørgsmål, og kun ved mindst 2 svar. Mangler opslaget, har liga-ejeren
  🤖-knapperne (Forhåndsvis/Post) på selve spørgsmålet under spillets
  👥 Ligaer-fane. De bor dér og ikke her, fordi forhåndsvisningen viser
  svarene — og dem må kun ligaens medlemmer se.

De allerførste opslag blev bygget af hele spillets felt og nævnte derfor
spillere fra andre ligaer. De blev taget ned den 5. august 2026 med et
engangs-panel, der er fjernet igen. De ramte beskeder bærer stadig felterne
`oprindeligTekst` og `rettetAt` — se [drift.md](drift.md), hvis en af dem
skal gendannes.

## Liga-quiz (platformen)

**🧠 Liga-quiz** laver en quiz på 2 × 10 spørgsmål (multiple choice og åbne)
om, hvordan det går og er gået for én liga — som standard **Dreamteam**. Skriv
ligaens navn og tryk **Lav quizzen**.

- **Runde 1 · Sommerens spil**: VM 2026 og Tour de France. De to spil kørte i
  hver sin gamle app, så der kendes kun ligaens **top 5 og antal deltagere**
  (`legacyLeagueResults`, eksporteret af *Eksportér gamle liga-slutstillinger*).
  Er ligaen ikke eksporteret, springes spillet over.
- **Samme person under to navne.** De gamle apps kaldte ofte samme person noget
  forskelligt (fx «Nr. 1» i Touren og «No1.» til VM). Eksporten kobler hver
  top 5-plads til personens **platformskonto over e-mailen**, og quizzen viser
  så platformens nuværende navn begge steder (kun for godkendte profiler).
  Findes personen ikke på platformen, står det gamle navn, og samme navn i
  begge spil regnes som samme person. Koblingen kommer først med, når
  eksporten er kørt igen efter 28/11 2026.
- **Runde 2 · Sæsonen lige nu**: Superligaen og Premier League, regnet af
  ligaens stilling (samme tal som Stilling-fanen), ligamedlemmernes tips og
  kampene — hver gang du trykker, så quizzen altid er dagsaktuel.
- Ligaen findes blandt de ligaer, **du selv er med i** (reglerne lader kun
  medlemmer læse en liga). Står der «du er ikke med i ligaen her», er du ikke
  medlem af den i det spil.
- Et spørgsmål med et delt svar (fx to på førstepladsen) springes over og
  erstattes af et reservespørgsmål. Er der ikke data nok, siger runden det.
- **Vis svar** pr. spørgsmål, **Vis alle svar**, og **🖨️ Udskriv** (knapperne
  og svar-knapperne kommer ikke med på papiret; slå svarene til før udskrift,
  hvis du vil have et facitark).

## Liga-medlemmer (platformen)

Meld en spiller ind i eller ud af en liga i et spil, både de private og
«Alle i spillet». Vælg først spillet.

### 👥 Alle i spillet (hvert spil)

Hvert spil har ligaen **«Alle i spillet»**. Nye deltagere meldes ind af sig
selv, når de tilmelder sig. Kortet **👥 Alle i spillet** står øverst for
ethvert spil:

- **👥 Meld alle ind — vis hvad der sker** er en tør-kørsel og skriver intet.
  Den viser navnene på dem, der meldes ind, og dem, der springes over, fordi
  de selv har forladt ligaen (eller er afvist).
- **Meld N spillere ind** er en produktionsskrivning. Bekræftelsen siger, at
  de nye medlemmer kan se hele feltets point og startede tips (hele spillets
  historik, begge veje), og at der ikke sendes mails. **Skriv til spillets
  deltagere under 📣 Send mail først**, hvis de ikke har fået det at vide.
- Står der en alarm **«En ny spiller kom ikke med i «Alle i spillet»»** i 🩺
  Driftstatus, så tryk her. Mangler der ingen, hedder knappen **Luk N
  alarmer — ingen mangler**.
- Er spillet afsluttet, eller står der et fremmed dokument under ligaens id
  (konflikt), er der ingen skriv-knap. Beskeden siger hvorfor.
- **«Meld ud» af «Alle i spillet» er ikke en udelukkelse.** Spilleren kan
  selv melde sig ind igen med knappen på Ligaer-fanen. Den automatiske
  indmelding og «👥 Meld alle ind» melder ham ikke ind igen.
- Ligaen har ingen ejer og ingen kode. Den kan hverken slettes eller
  omdøbes, og dens væg er Runde-Bottens alene.

Se også [drift.md — Ligaen for alle](drift.md#ligaen-for-alle-alle-i-spillet).

**Læs dette, før du melder nogen IND.** En tilmelding afslører **hele spillets
tip-historik begge veje** — ikke kun kommende kampe. Den, du melder ind, kan se
alt, hvad ligaen tidligere har tippet, og ligaen kan se alt, hvad han har
tippet. Det gælder med tilbagevirkende kraft, fordi medlemskabet spejles ned på
hvert enkelt tip. Dialogen siger det, men beslutningen er truffet, før du
klikker.

Spilleren behøver ikke være med i spillet i forvejen — han bliver tilmeldt og
godkendt automatisk, præcis som når nogen indløser en liga-kode. En
liga-invitation ER en invitation til spillet.

**Når du melder nogen UD:**

- Han mister adgangen til ligaens tips og til ligavæggen.
- Er det hans eneste liga i spillet, ser han en **tom stilling uden
  fejlbesked** — sig til ham, at han skal med i en anden liga.
- Hans egne opslag på ligavæggen **bliver stående** — med «Tidligere medlem»
  som afsender, når han ikke længere står i spillets stilling.
- **Ingen point går tabt.** Han kan meldes ind igen, og alt er som før.

**Ligaens ejer kan ikke fjernes.** Skal ligaen væk, sletter ejeren den selv —
en ejerløs liga er en tilstand, ingen flade kan rette.

En **afvist** bruger kan ikke meldes ind, men kan godt meldes ud. Det er med
vilje: afvisningen skal kunne følges op af en oprydning.

### 🔁 Kopiér ligaerne (kun spil med et forrige spil — PL-foråret)

Vælger du **PL-foråret**, står kortet **🔁 Ligaerne fra Premier League
2026/27 — efterår** øverst. Samme kort står også nederst i forårets række
under **🗓️ Spil-tidsplan**, ved siden af de andre sæsonstart-knapper — det er
det samme kort, så brug det sted, du står. Det vises kun for et spil, der har et forrige spil
(`forgaenger` i spillets opsætning) — for alle andre spil er det der ikke.

- **Du vælger, hvilke ligaer der kopieres.** En liga kopieres kun, når den
  har flueben. Uden flueben kopieres den ikke, og ingen meldes ind i den af
  sig selv — heller ikke når ejeren eller medlemmerne melder sig til foråret.
  Der er tre tilstande:
  - **Valgt** (flueben): kopieres, som beskrevet nedenfor.
  - **Fravalgt** (gemt uden flueben): kopieres aldrig. Du kan sætte fluebenet
    igen senere.
  - **Ikke valgt** (en liga, du endnu ikke har taget stilling til, fx en, der
    er oprettet i efteråret efter dit sidste gem): venter på dit valg og
    kopieres ikke imens.
  En liga, der **allerede er kopieret**, står som valgt, også selv om den blev
  kopieret, før valget fandtes. Fravælger du den, **slettes kopien ikke**: den
  lever videre med sine medlemmer og sin kode, men ingen flere meldes ind af
  sig selv. Ligakoden og «Meld ind» virker stadig. Vil du have kopien væk,
  skal ligaens ejer slette den. Du kan ikke slette den herfra.
- **🔁 Kopiér ligaerne — vis hvad der sker** er en tør-kørsel. Den skriver
  intet og viser en tabel med hver efterårsliga:
  - et **flueben** (Kopiér);
  - **Fra ligaen, tilmeldt foråret**: hvor mange af ligaens medlemmer der selv
    har meldt sig til foråret. Det er IKKE kopiens medlemstal. Er tallet 0, er
    ligaen sandsynligvis død;
  - ligaens ejer;
  - hvad der vil ske (Oprettes · Nye medlemmer · Venter på ejeren · Slettet af
    ejeren — genskabes ikke · Allerede kopieret · Ikke valgt · Fravalgt);
  - **hvem** der meldes ind (navnene).

  Har ejeren allerede selv oprettet en liga i foråret, står det i rækken
  («Ejeren har allerede oprettet «X» …»). Vælger du så også den gamle, kan
  gruppen få to ligaer. Advarslen står ikke på en kopi, ejeren har slettet —
  den kan alligevel ikke vælges.
- Tabellen er bred; på en telefon ruller den vandret inde i kortet.
- **Ændrer du et flueben**, forsvinder skrive-knappen, til du har trykket
  **vis hvad der sker** igen. Tabellen viser så, hvad netop dit valg gør. Du
  kan aldrig gemme et valg, du ikke har set konsekvensen af. Første gang står
  alle ligaer som **Ikke valgt**: sæt flueben ved dem, der skal med, og tryk
  igen.
- Er der noget at gøre, kommer knappen **Gem valget, opret N og meld M ind**.
  Er der kun et ændret valg, hedder den **Gem valget**, og er valget uændret,
  hedder den **Opret N og meld M ind**. Et gem afgør alle de viste ligaer:
  dem med flueben bliver valgt, resten fravalgt. Dialogen siger præcist, hvad
  der sker:
  - hvor mange ligaer der kopieres, og hvor mange der ikke gør;
  - at en fravalgt kopi, der findes, ikke slettes;
  - at ligaerne får samme navn, ejer og invitationskode som i efteråret;
  - at kun spillere, der **selv** har meldt sig til foråret og stod i
    efterårsligaen, kommer med.
  De nye medlemmer kan se alle ligaens tips i foråret, og ligaen kan se
  deres. Ingen meldes ind i selve spillet, og der sendes ingen mails.
- En valgt liga kopieres først, når **ejeren** er med i foråret. En kopi, ejeren
  har slettet, genskabes ikke.
- **Det sker også af sig selv, for de valgte ligaer:** melder en spiller sig
  til foråret, kommer hun med i kopierne af sine **valgte** efterårsligaer.
  Knappen er til dem, der meldte sig til, før ligaen blev valgt. Den bruges
  også til at reparere: står alarmen **«En ny spiller kom ikke med i sine
  ligaer»** på 🩺 Driftstatus, så tryk knappen. En våd kørsel uden fejl
  lukker alarmen. Mangler der intet længere (fx fordi du har brugt «Meld
  ind»), viser tør-kørslen knappen **Luk N alarmer — intet mangler** i
  stedet — men først når ingen liga står som **Ikke valgt**: tag stilling,
  tryk igen, og gem. Et gem lukker også alarmerne. En liga, der ikke er valgt eller er fravalgt, giver ingen alarm.
  Det er en beslutning, ikke en fejl.
- **Den, der er gået, meldes ikke ind igen.** Kopien husker, hvem der har
  forladt den eller er fjernet fra den. Det gælder, uanset om hun kom ind med
  kopien, ligakoden eller «Meld ind», og også når hun har forladt hele
  foråret (så forlader hun også dets ligaer). Hun meldes ikke ind igen,
  hverken af sig selv eller af knappen. Brug «Meld ind» ovenfor, hvis hun
  beder om det.
- Melder du med «Meld ind» en spiller ind i en forårsliga, og hun aldrig har
  været med i foråret, bliver hun samtidig spiller i foråret. Så kommer hun
  også med i kopierne af de **valgte** ligaer, hun stod i i efteråret.

Runbook (hvornår knappen trykkes): docs/drift.md, *PL-foråret*, trin 7.

### Navne pr. spil — og «Nulstil spil-navn»

En spiller kan have et **eget navn og en egen emoji i hvert spil** (fanen
🙂 Navn og hold inde i spillet). Ingen andre kan vælge et spil-navn, der er
taget i spillet, og ingen kan vælge et spil-navn, der er en andens **fælles
navn** — heller ikke en, der ikke er med i spillet (en afvist brugers navn er
ledigt). Det fælles navn selv (Min profil) går endnu ikke gennem serveren, så
to kan stadig have samme fælles navn — se «dublet» nedenfor. Navnet vises
overalt i spillet: stilling, ligaer, ligavæg, «hvem tippede hvad»,
Runde-Botten og mails om spillet. Her på fanen står **begge navne** —
«Tipkongen (Anders J.)».

- **Nulstil spil-navn** (ud for en spiller med et spil-navn) fjerner navnet.
  Spilleren vises igen med sit fælles navn. Runde-Botten melder det **ikke** —
  et navneskift ville gentage det fjernede navn på spillerens ligavægge. Brug
  knappen til et krænkende navn. Spilleren kan selv vælge et nyt bagefter;
  knappen sætter aldrig et navn på nogen.
- **«dublet»** ud for to spillere betyder, at de vises med samme navn. Det
  kan ske, fordi tilmelding og det fælles navn (Min profil) endnu ikke går
  gennem serveren. To slags:
  - **Den ene har et spil-navn** (fx en ny spiller hedder det samme som en
    andens spil-navn): spillet skelner dem selv. Har to spillere samme navn,
    får spil-navnet det fælles navn i parentes, og den anden står som
    «Navn (fælles navn)» — ingen af dem står «ren», så ingen af dem ligner
    originalen. Vil du rydde op, er der to veje: nulstil spil-navnet (knappen
    ud for spilleren med spil-navn), eller bed spilleren uden spil-navn
    skifte sit fælles navn under Profil. Advarslen øverst på fanen viser,
    hvornår hver af dem kom med i spillet, og hvornår spil-navnet blev
    valgt — så du kan se, hvem der kom først. Begge datoer sættes af
    serveren; en spiller kan ikke skrive sin egen.
  - **Begge bruger deres fælles navn** (fx to, der hedder «Martin»): der er
    intet spil-navn at nulstille, og stillingen kan ikke skelne dem. Bed en af
    dem vælge et spil-navn under 🙂 Navn og hold.
- Bottens **gamle opslag beholder det gamle navn** — de er skrevet, før navnet
  skiftede.
- Knappen findes kun ud for liga-medlemmer: en spiller uden liga ses ikke af
  andre. Uden for fanen kan navnet fjernes i konsollen ved at slette felterne
  `kaldenavn`, `forrigeKaldenavn` og `kaldenavnSatAt` på
  `games/{spil}/players/{uid}` — alle tre, ellers kan Runde-Botten melde et
  navneskift. Navne-indekset (`navne/…`) rydder sig selv op ved næste krav.
- Spil-navnene står ikke i den globale brugerliste (Brugere), kun i spillets
  egne faner.

## Send mail (ejer)

- **📨 Inviter deltagerne fra {forgænger} til {spil}** står øverst for et spil
  med en forgænger (PL-foråret ← efteråret). **📝 Gør invitationen klar**
  udfylder alt: spillet, invitations-skabelonen, et link til spillet (ingen
  liga — ligaerne følger med via liga-kopien) og modtagerne: forgængerens
  deltagere, der ikke allerede er med. Udeladt — med navn: dem, der allerede
  er med, har forladt spillet, ikke er godkendt, ikke har en gyldig e-mail, og (som
  standard) dem med **Påmindelser: Fra** — **Tag dem med alligevel** tager
  dem med. Intet sendes, før du trykker: **✉️ Send en prøve til mig**, læs
  den, og så **📨 Send invitationen til N**. Bagefter siger kortet
  «Invitationen er sendt til N/M», og send-knappen er væk. Er spillet skjult, er knappen
  låst, indtil du trykker **Vis spillet** under 🗓️ Spil-tidsplan. Se
  [drift.md](drift.md) (PL-foråret, trin 8).
- Ellers: vælg spil og liga → tilmeldingslinket hentes automatisk.
- **🏁 Tilbageblik** henter slutstillingen fra en gammel liga i Tour eller VM;
  **Indsæt top 5** skriver den ind i teksten. Kræver, at eksport-workflowet er
  kørt, se [drift.md](drift.md).
- **📸 Brug invitations-skabelonen** pakker teksten ind i et layout med
  skærmbilleder og en ét-kliks-tilmeldingsknap. Er linket et link til spillet
  (invitationen ovenfor), siger den gule blok i stedet «tryk Deltag» og nævner
  ingen liga.
- Svaret efter afsendelse viser «Sendt til N/M» og de fejlede adresser —
  ✓ kun, når alle gik igennem.
- **Formatering og billeder i den rene mail:** når skabelonen er slået FRA
  (den rene tekstmail), står der en værktøjslinje over beskeden: **F** (fed),
  **K** (kursiv), **🔗 Link**, **H** (overskrift), **• Liste**, **🖼️ Billed-URL**
  og **📷 Upload billede**. Teksten skrives som let Markdown (`**fed**`,
  `*kursiv*`, `[tekst](https://…)`, `- punkt`, `## overskrift`,
  `![](https://…)`), og en **forhåndsvisning** under feltet viser præcis, hvad
  modtageren får, når billederne er hentet. Billeder skal være **https**;
  uploadede billeder gemmes med et unikt navn (ellers ville Gmails billed-cache
  vise et gammelt billede i en ny mail). Værktøjerne vises IKKE på
  invitations-/salgstale-skabelonens intro — den er bevidst ren tekst, så din
  personlige hilsen ikke bliver til endnu et reklamebrev oven på skabelonen.
- Mails logges under **✉️ Mail-log** med tidspunkt, type, modtager og status.

## Resultater

Resultater hentes automatisk for **både Superligaen** (`api.superliga.dk`) og
**Premier League** (ligaens eget API): et minut-job følger kampene i
kampvinduet, og et times-sweep samler op bagefter. Kamptiderne rettes dagligt
kl. 6.10 fra samme kilder (og for dame-EM fra EHF's ticker — se nedenfor). Når et facit sættes, sker der tre ting af sig selv:
alle tips på kampen scores, holdenes Elo og fremtidige odds opdateres, og —
hvis det var rundens sidste kamp — poster Runde-Botten et resumé på
liga-væggene. Kører en synk skævt, står det på **Admin → 🩺 Driftstatus** —
du skal ikke sætte PL-facit i hånden. Kørslerne står dér under hvert sit spil,
de aktive først; et spil, du har sat til Afsluttet, står der kun, hvis en af
dets kørsler fejler, advarer eller ikke har kørt til tiden. Du behøver heller ikke kigge selv:
nye alarmer og kørsler, der fejler eller udebliver, **mailes** til ejer og
globale administratorer inden for et kvarter (knapperne **📨 Send alarm-mail
nu** og **🧪 Send en test-alarm** på Driftstatus starter det med vilje).

**Dame-EM 2026** får facit OG levende stilling fra EHF's officielle ticker på
samme måde: kortet viser DIREKTE, halvlegen, kampuret og sidste målscorer, og facit lander minutter efter
slutfløjt. **Kamptiderne** rettes også derfra, dagligt kl. 6.10 (fra 6/12
2026 — Sverige–Slovakiet stod i programmet til 20.30, men blev spillet kl.
15.30, som tickeren sagde, og stod åben for tips under kampen). Ingen tabel.
Den daglige kørsel flytter aldrig en kamp ind i fortiden og aldrig til en dag i
en anden runde — begge dele bliver en alarm i stedet (se **Kamptider** i
`docs/drift.md`). En kamp under 48 timer ude, som tickeren ikke svarede for,
gør Drift-kortet gult. Er kampen faktisk gået i gang, kan **🗓️ Synk kamptider
nu** flytte den: tør-kørslen viser den, og **Skriv** beder om en bekræftelse,
fordi alles tips på kampen bliver synlige med det samme. Skriv flytter kun de
kampe, tør-kørslen viste.
En knockoutkamp afgjort i forlænget spilletid eller på straffekast får facit af
sig selv, hvis tickeren viser, hvordan den blev afgjort — ellers sættes den
med ✍️ (strandet-alarmen siger til).

Vil du ikke vente på næste automatiske kørsel (fx efter en strandet-alarm,
eller om natten og formiddagen, hvor times-sweep'et holder pause), findes
**⬇️ Synk resultater nu** under **Admin → 🗓️ Spil-tidsplan** på hvert synket
spil. Den
gør præcis det samme som automatikken — hele sæsonen tjekkes (dame-EM: kampe
fra de seneste tre døgn, der mangler facit), og nye facit afregner point og
kan få Runde-Botten til at poste **med det samme**. Melder den "intet manglede", har
kilden ikke facit endnu (dame-EM: eller kampen er over tre døgn gammel, eller
det er en knockoutkamp, kilden ikke har afgjort): så er **✍️ Sæt eller ret
facit i hånden** lige nedenfor svaret (se *Facit i hånden* herunder).

Står kampkortene med **⏸ Opdatering afbrudt**, mens en kamp kører, er det
kun den *levende* stilling, der er gået i stå — facit og point går ikke tabt.
(På dame-EM kommer facit og live fra samme kilde, EHF's ticker: er den nede,
venter facit også, til den svarer igen — strandet-alarmen siger til.)
Kig på **Admin → 🩺 Driftstatus**: er der en alarm om, at live-pulsen står
stille, er det serveren, og fejlen står på minut-kortet. Er der ingen alarm,
er pulsen frisk, og det er din egen forbindelse — genindlæs siden. Alarmen
bliver stående, til du kvitterer — også når udfaldet for længst er ovre, for
ellers ville et udfald, der helede sig selv, slette sit eget spor.

### Facit i hånden — nødbremsen

**✍️ Sæt eller ret facit i hånden** står under **Admin → 🗓️ Spil-tidsplan**
på **hvert kampspil** — også et spil uden resultat-synk, hvor det er den eneste
vej til et facit. Den er til en strandet kamp, kilden aldrig leverer, og til
at rette et forkert facit.

1. Vælg kampen. Listen viser kun kampe, der er begyndt (et facit før kickoff
   ville afregne tips, mens andre stadig kunne afgive deres), med dem uden
   facit øverst.
2. Tast **målene efter ordinær tid** — det er dem, der tippes på. Er kampen en
   **knockout-kamp** (spillets fasekalender siger det — er kalenderen ugyldig,
   står det med rødt under Spil-tidsplan, og så kender dialogen ingen
   knockout-kampe, før kalenderen er rettet), og står den lige efter
   ordinær tid, skal du også taste **slutresultatet efter forlængelse/straffekast**
   og hvordan kampen blev afgjort. Det vises separat og flytter ingen point;
   X er et gyldigt facit i knockout. Spillerne ser begge stillinger —
   «30-30 · 35-34 e.f.» eller «28-28 · 33-31 e.str.» — på kampkortet, i Mine
   tips, i spillerdetaljen, under Jer to imellem og på holdsiden, og
   Runde-Botten får begge med. Reglen («Knockout: vi tipper stillingen efter
   60 min. Uafgjort er X, også når nogen vinder i forlængelsen.») står ved
   1X2-knapperne på hver knockout-kamp, i guiden og i invitationen.
3. **Vis hvad der ændrer sig** er en tør-kørsel: 1/X/2 før → efter, hvor mange
   tips og spillere der får ændret point, hvor mange point der flytter sig i
   alt (inkl. combi), og om det er rundens sidste kamp. Først derefter dukker
   **Skriv facit** op — og den skriver præcis det, tør-kørslen viste. Ændrer
   du et felt eller vælger en anden kamp, forsvinder knappen, til du har kørt
   tør-kørslen igen. Er kampen ændret i mellemtiden (fx af synken), afviser
   serveren skrivningen: "Kampen er ændret siden tør-kørslen — kør
   tør-kørslen igen."

   Tallet for spillere og point gælder **alle med tip i runden** (i håndbold:
   dagen), hvis point flytter sig — ikke kun dem, der har tippet kampen.
   Combi kræver ikke, at man har tippet hele kuponen, så rundens sidste facit
   kan give (eller tage) combi også til den, der glemte netop den kamp — og
   serveren genberegner dem alle med det samme. Derfor kan der stå flere
   spillere end tips på kampen; linjen siger det, når der er combi med.

Når du skriver, sker det samme som ved en synk: tippene scores, Elo og odds på
kommende kampe regnes om, og er det rundens sidste kamp, skriver Runde-Botten
**straks** på alle ligavægge — det kan ikke trækkes tilbage. Rettes kun målene
(2-1 → 3-1, samme 1X2), flytter intet point.

**Synken overskriver ikke en kamp, du har sat i hånden** — heller ikke hvis
kilden siger noget andet. En tastefejl rettes derfor kun her. **⬇️ Synk
resultater nu** fortæller, hvor mange kampe der står i hånden, og hvilke kilden
er uenig om (med holdnavne og begge stillinger). Er kilden uenig, står det
også som en advarsel på spillets **Times-sweep**-kort under **🩺 Driftstatus**,
så længe uenigheden står. Skal kilden bestemme igen, så vælg kampen og tryk
**↩️ Lad synken overtage igen** (kun på spil med synk); facit bliver stående,
til synken skriver kildens. Det gælder også, hvis du sætter facit i hånden,
mens synken er midt i en kørsel: synken læser mærket igen, lige før den
skriver, og springer kampen over.

Kan facit **fjernes** igen? Ikke fra fladen. Fjerner man `result`,
`homeGoals` og `awayGoals` i Firebase-konsollen, rulles pointene for kampen
tilbage af sig selv (tippene scores til 0, og totalerne regnes om). Begge mål
skal væk: står de, udleder afregningen stadig et udfald af dem. Var facit sat
i hånden, så fjern også **`resultatKilde`** (og `facitSatAf`/`facitSatAt`) —
eller tryk **↩️ Lad synken overtage igen** først. Står mærket, springer synken
kampen over for altid, og strandet-alarmen peger så på en synk, der ikke kan
hjælpe. En kamp uden facit længe efter kickoff melder sig som strandet igen.

En kamp **uden kickoff** kan hverken tippes eller få facit; strandet-alarmen
siger da "ret kickoff" i stedet.

### Næste fases kampe — 📥 Læg næste fases kampe ind

En turnering kender kun sin første fase, når den oprettes. Hovedrundens og
knockout-fasernes kampe lægges ind her, når holdene kendes — for Håndbold-VM
2027 taster du det, kampprogrammet og TV viser; for **dame-EM** kan rækkerne
udfyldes fra EHF (trin 1b). Den står under **Admin → 🗓️ Spil-tidsplan**, lige
efter ✍️, på en turnering med fasekalender, så længe den er **Åben** eller
**I gang**. Superligaen og Premier League har den ikke.

1. Åbn panelet. Øverst står serverens status: hvor mange af fasens kampe der
   er lagt ind, og hvilke dage der mangler kampe og stadig kan få dem.
1b. **Kun dame-EM: 📋 Hent fra EHF** udfylder rækkerne fra EHF's ticker —
   dato, tid i dansk tid og de to hold, med EHF's hjemmehold først. **Den
   opretter intet**: der står «N kampe udfyldt fra EHF — intet er oprettet», og
   du skal stadig trykke **Vis hvad der oprettes** og **Opret** (trin 3-4) med
   alle serverens kontroller. Den henter kun faser med dage, der mangler kampe
   og stadig er åbne. Tomme rækker erstattes; rækker, du selv har tastet i,
   står urørt. En række fra EHF har mærket **fra EHF**, til du retter datoen
   eller et hold — en tid, du taster (fx fra kampprogrammet), bevarer mærket
   og advarslen mod stillingen nedenfor.
   Hvor EHF ikke kan bruges, står en **melding** i stedet for en række:
   - «Semifinalerne har endnu ikke hold hos EHF» — prøv igen, når holdene er
     kendt (EHF skriver dem først efter hovedrunden);
   - «EHF har holdene X–Y, men endnu ikke tiden» — rækken er udfyldt **uden
     tid** og mærket «tid mangler hos EHF»; tast tiden fra kampprogrammet
     (den daglige kickoff-synk retter den bagefter, hvis EHF siger andet);
   - en kode, en dato eller en EHF-fase, der ikke passer, eller en dag, der er
     gået i gang;
   - «Semifinalerne indeholder allerede X–Y, som ikke er en af EHF's kampe …» —
     så foreslås **ingen** kampe i fasen. Tal med udvikleren;
   - «Rækken X–Y (fre 18/12) står i semifinalerne, men er ikke en af EHF's
     kampe dér …» — en række, du selv har tastet, men endnu ikke oprettet.
     Fjern eller ret den, før du trykker Vis. «… er valgt som en af
     semifinalerne, men hos EHF er den kampen om 5. pladsen» betyder, at
     vælgeren står forkert — ret den. (Serveren ser kun oprettede kampe; her
     er panelet det eneste, der siger det.)
   **Kampen om 5. pladsen (fre 18/12)** hører til semifinalernes dag og
   hentes MED: rækken står med **Kampens art: Kampen om 5. pladsen**. På den
   dag har hver række en vælger, **Kampens art** («En af semifinalerne» /
   «Kampen om 5. pladsen»); den starter uden valg, og **Vis** venter, til
   den har et. Serveren kræver, at **begge semifinaler og kampen om 5.
   pladsen lægges ind i samme omgang** — ellers kunne en 5.-plads-kamp, der
   blev lagt ind som semifinale, gøre 🏆 Semifinalisterne forkerte. Ændrer du
   vælgeren på en række fra EHF, står der «EHF siger, at kampen er …». Har EHF
   ikke holdene til kampen om 5. pladsen endnu, så tast den selv i en ny række
   og vælg «Kampen om 5. pladsen». Står et hold på semifinalernes dag forkert
   ifølge 📊 Grupper — en semifinalist, der er nr. 3 eller lavere, eller en
   5.-plads-kamp med andre end de to treere — står det som en advarsel under
   rækkerne («Ifølge stillingen er X nr. 2 i gruppe I — …»), også for rækker,
   du selv har tastet; tjek det, før du trykker Vis. Tør-kørslen nævner til
   sidst holdene: «🏆 Semifinalisterne bliver A, B, C, D; kampen om 5. pladsen:
   E–F» — dét er facit, der skrives på stillingen, når du opretter.
2. Tast hver kamp: **dato**, **tid i dansk tid** og de to hold fra spillets
   holdliste. **＋ Tilføj kamp** giver en række til (med samme dato). I en
   runde over flere datoer (kvartfinalerne: tir 26/1 og ons 27/1) står datoen
   tom, så du selv vælger den rigtige for hver kamp — og ＋ arver ikke en
   kvartfinaledato.
3. **Vis hvad der oprettes** er en tør-kørsel. Tabellen viser dag, kamp,
   ugedag, dato og klokkeslæt i dansk tid — tjek dem; det er den eneste
   kontrol af det, du har tastet — og de odds, kampen får (den levende Elo
   med sportens loft). Fejl står pr. kamp, og så kommer der ingen
   opret-knap. Serveren afviser bl.a.:
   - en dato, der ikke er en spilledag i kalenderen;
   - et hold, der ikke står i holdlisten, eller som allerede spiller den dag;
   - en tid, der er passeret;
   - en runde, hvis første kamp er gået i gang (så kan Runde-Botten aldrig
     gøre en halv runde op). For kvartfinalerne betyder det: **alle 4
     kvartfinaler skal lægges ind før den første kamp tirsdag 26/1 — også
     onsdagens**;
   - flere kampe end fasen skal have;
   - et hold uden en kamp i fasen før — og i knockout: et hold, der tabte
     (semifinalerne kan kun bestå af kvartfinalernes vindere; kun
     finaledagen har plads til taberne, til bronzekampen). En knockout-fase
     kan først lægges ind, når hele fasen før har facit — står en kamp lige
     efter 60 min., skal slutresultatet efter forlængelse sættes under ✍️.
   Advarslerne siger, hvis kampene ikke når **påmindelsen kl. 9** (send den så
   fra 🔔 Påmindelser), hvis en dag kun er halvt lagt ind, og hvis de nye
   kampe afgør puljen — så skrives bonussen på stillingen med det samme.
4. **Opret de N kampe** opretter præcis det, tør-kørslen viste. Er noget
   ændret imens (et facit sat, så Elo og odds er andre; en kamp lagt ind af en
   anden), afviser serveren: «Noget er ændret siden tør-kørslen — vis igen.»

**Det kan ikke fortrydes i appen.** En oprettet kamp kan hverken slettes eller
flyttes til en anden runde (runden står i kampens id). Kun kickoff kan rettes:
**🕒 Ret kickoff på en kamp** i samme panel (for et spil **med kickoff-synk**,
som dame-EM, overskriver den daglige synk en tid, du retter her, hvis kilden
næste morgen siger noget andet — panelet siger det), så længe kampen ikke har facit og
ikke er gået i gang, og inden for kampens egen runde — i en runde over to
datoer (kvartfinalerne) kan du også vælge den anden dato, fx flytte en kamp,
der er tastet som tirsdag, til onsdag. Et senere kickoff kræver en tid, der
kan tippes; et tidligere er altid tilladt (det kan kun lukke for tips) — er
det passeret, lukker tippet med det samme, og tips afgivet efter den rigtige
kampstart står stadig. Alt andet er konsollen med en udvikler.

**Læg en hel dag ind ad gangen — og hele hovedrunden, så snart den kendes.**
Tip-siden ser færdig ud med en halv dag, og «stadig med»-linjen i puljen og
Runde-Bottens fortælling om udskilte pulje-hold tænder først, når hele fasen
(alle 36 i hovedrunden) er lagt ind.

**Kvartfinalerne er én tipdag over to aftener** (runde 14: tir 26/1 og ons
27/1), så de fire kampe skal ind før tirsdagens første kamp — onsdagens kan
ikke lægges ind bagefter, og mangler de, kan semifinalerne heller ikke lægges
ind. Du må lægge dem ind i to omgange: de to tirsdagskampe, så snart gruppe I
og III er færdige (søndag 24/1), og **de to onsdagskampe mandag 25/1 om
aftenen**, når gruppe II og IV er færdige. Tør-kørslen siger, hvor mange af de
4 der er lagt ind, og minder om fristen.

**Glemmer du en dag**, melder Drift-alarmen **«Kampe mangler i næste fase»**
(hast: haster) sig fra kl. 12 dagen før — i praksis ved Times-sweep'et kl.
13:25 — én alarm pr. dag, med næste skridt. En fases **første** dag (hovedrunden
20/1, kvartfinalerne 26/1, …) alarmerer dog først, når fasen før har facit
på alle sine kampe: før det kendes holdene ikke, og så står det som en linje
på kortet i stedet. For kvartfinalerne (én runde over to datoer, én alarm for
alle 4) gælder ventetiden kun til en hård frist: alarmen går senest **tirsdag
26/1 kl. 12**, også hvis hovedrundens facit mangler — og den siger, at alle 4
skal ind før tirsdagens første kamp. Alarmen står kun, mens dagen stadig kan få kampe; er
dagen gået i gang med for få kampe, bliver den en advarsel på Drift-kortet
**«Fasekampe-vagt»** (en aflyst kamp er i orden). Kortet viser også, hvornår
næste alarm går.

**Tastefejl, der ikke kan slettes, afvises før oprettelsen:** et hold to
gange i samme knockout-fase (også på hver sin dag), og en fase, der bliver
hel med en skæv fordeling (fx et hold fire gange og et andet to i
hovedrunden).

**Hovedrundens grupper fylder sig selv.** Under **📊 Grupper** (fanen i
spillet, på håndboldturneringerne) står hovedrundens grupper som «Gruppe I · de
tre bedste fra gruppe A og B» (herre-VM: fire grupper) eller «Gruppe I · de to
bedste fra gruppe A, B og C» (dame-EM 2026: to grupper), indtil gruppens kampe er lagt ind her — så
bliver de til tabeller med de medførte resultater fra den indledende runde.
Du taster ingen grupper: et hold er i gruppe I, fordi det har en hovedrunde-
kamp og kom fra gruppe A eller B. Lægger du dag 8 ind, er gruppe I og III
klar; II og IV følger med dag 9. Samtidig får de hold, der faktisk er lagt
ind, et ✓ i den indledende tabel — det er IHF, der afgør, hvem der gik
videre, ikke vores stilling.

**Et hold i den forkerte kamp står forkert under 📊 Grupper** — serveren
tjekker ikke grupperne, kun at holdet var med i fasen før. I stedet siger en
rød **⚠️ 📊 Grupper**-linje i 🗓️ Spil-tidsplan det ved navn: en kamp mellem
to hovedrundegrupper eller mellem to hold fra samme indledende gruppe, for
mange hold fra én gruppe, og når stillingen og de indlagte hold er uenige
(«Gruppe A: stillingen siger Tunesien som nr. 3, men Uruguay er lagt ind i
hovedrunden. Tjek facit eller hovedrundens kampe.»). Linjen regnes af
kampene, som de var, da fanen blev åbnet — hent siden igen efter **Opret**.
Den afgør ingenting; den peger. Er det facit, der er forkert, så ret det
under ✍️. Er det kampen, kan den ikke slettes i appen (se ovenfor).
Er selve grupperne ugyldige (`grupper` i `scripts/games.mjs`), står det også
som en rød linje — så er fanen og kortenes «Gruppe A» væk, til det er rettet
med `seedGames`.

### Halvleg, målscorere og tilskuertal

Under slutresultatet på kampkortet står **stillingen ved pausen**, og under
kortet står **hvem der scorede** og **hvor mange der var på stadion**. De tal
kommer fra en helt anden kilde end resultaterne og hentes, så snart facit er
landet, når det er en af de automatiske synke, der henter facit: minut-synken
eller times-sweep'et henter også detaljerne i samme kørsel, og times-sweep'et
samler resten op — derfor kan et kort i et par minutter have facit uden endnu
at have detaljerne.

Kommer facit fra **⬇️ Synk resultater nu** eller fra **✍️ facit i hånden**,
hentes detaljerne IKKE med. Så venter målscorere, halvleg, tilskuertal og xG
til næste times-sweep (kl. 13.25–23.25 hver time og 02.25 dansk tid — om
natten altså op til elleve timer). Vil du ikke vente, så tryk
**⚽ Synk kampdetaljer nu** (se nedenfor): den henter målscorere, halvleg og
tilskuertal med det samme. xG har ingen knap og kommer med næste sweep.

**De kan ikke ændre point.** Synken har ikke lov til at røre facit, målene
eller kickoff-tiden; den skriver kun de nye felter. Du behøver altså ikke
tænke over, hvornår du trykker.

Mangler de på en kamp, der ellers er afgjort, er der to muligheder: enten er
de ikke nået frem endnu, eller også er de to kilder **uenige om, hvordan
kampen endte** — og så viser vi hellere ingenting end noget forkert. Det sker
typisk ved afbrudte kampe med et tildelt resultat. Vil du ikke vente, findes
**⚽ Synk kampdetaljer nu** samme sted som ⬇️ Synk resultater nu. Den siger
selv, hvor mange der blev hentet, og hvor mange kilden var uenig om.

**Mens kampen spilles** står målscorerne også under den levende stilling på
kampkortet ("Mål indtil videre") — de kommer normalt inden for et par minutter efter målet, og
et mål, VAR annullerer, bliver stående overstreget. Listen dæmpes, hvis den
halter efter stillingen, og forsvinder, når facit lander (så står den
endelige liste der i stedet). Knappen ovenfor tager også kampe i gang med.

## Hvis noget ser forkert ud

Se fejlsøgningstabellen i [drift.md](drift.md) — den dækker tom stilling,
manglende runder, manglende point og udeblevne mails.
