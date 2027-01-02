# Quality Control — varig hukommelse

Kun MØNSTRE. Et afsnit navngivet efter en commit eller et PR-nummer hører i
PR-teksten, ikke her.
(Destilleret 1/9-2026 og igen 18/9-2026: 60 KB / 11 afsnit → dette.)

## Plan-gennemgange: de dyre fund er designfejl, ikke kodefejl

- **Modsiger tallet noget lige ved siden af?** Et kampkort viste "hvem er
  stærkest" af ren ratingforskel, mens odds lægger 60 point hjemmebanefordel
  oveni — pilen modsagde 1X2-knapperne under sig.
- **Lover teksten mere end handlingen giver?** "Åbn ligaen →" landede på en
  liste over ALLE ligaer, foldet sammen. Samme fælde i en bekræftelsesdialog:
  "Dine point, tips og liga-medlemskab slettes" er kun sandt, hvis koden
  faktisk sletter dem.
- **Et NYT tal, der duplikerer et tal fladen allerede viser fra en ANDEN
  kilde, er en modsigelse med forsinkelse.** Vis det nye KUN hvor det afviger
  fra det gamle, så det bærer information i stedet for støj.
- **Fladen har som regel allerede sagt det.** Optæl kortets eksisterende
  udsagn FØR nyt lægges på; nyt indhold skal fortrænge noget eller lægge sig
  som kvalifikator på et tal, der allerede står der.
- **En AFSLØRING skæres pr. LIGA, aldrig pr. union af mine ligaer.**
  `useGameStandings().standings` er unionen af mine ligaer — rigtig som
  læse-afgrænsning, forkert som RANGLISTE. Ved nul/én liga: enten "spring
  over" eller "bliv med i en liga" — en etrækkers rangliste er ingen af
  delene.
- **En gruppe, ALLE er med i (liga for alle), ændrer UNIONEN, ikke bare
  listen.** Hver flade, der regner på «mine ligaer samlet» eller på «eneste
  liga» (Stillingens default + enesteLiga-skala, Tip-fanens placering og
  delingstekst «nr. X af N», hvem-tippede-hvad, «kun X så det komme»), skifter
  tavst fra venner til hele feltet for alle med ÉN privat liga. Tæl union- og
  `leagues.length === 1`-forbrugerne, ikke liga-forbrugerne, og få valget
  (medtag/udelad i unionen) besluttet før koden skrives.
  Grep også de GAMLE sætninger, der lover fortrolighed («hvem i dine ligaer
  … de kan se dit», hjælpesiden), og tom-tekster, der nu modsiger
  Ligaer-fanen (Beskeder) — de står uden for diffen.
- **Et løfte på tilmeldings-kortet dækker kun de NYE.** De bagfyldte har aldrig
  set det: giv dem besked (deltagerne i ÉT spil er den rigtige modtagerkreds,
  ikke «alle»), og lad kortet sige hvorfor man er med, og hvordan man kommer ud
  og ind igen. Uden kode kan man ikke komme ind igen: «som enhver liga» kræver
  en vej tilbage.
- **En ny udfoldning skal måles mod at kunne læses højt, ikke mod
  bekvemmelighed.** Det interessante skal stå over listen som én sætning;
  fold kun det, ingen leder efter.
- **Et statusfelt, der overskrives, kan ikke bære en alarm.** Kræver en
  hændelse menneskelig handling, skal den persisteres og kvitteres — en alarm
  må aldrig kombinere `kraeverKvittering: true` med selv-lukning.
- **ALARM eller ADVARSEL?** Kan tilstanden være permanent og legitim, hører
  den i drift-kortets linje (et tal der skal mod nul), ikke i alarmen.
  Alarmen tager det SYSTEMISKE ("alle fejler", "tælleren står stille").
- **Flere skrivepunkter i ét dokument = sidste skriv vinder.** Saml status i
  hukommelsen, skriv ÉN gang med `niveau = værste(...)`.
- **Et dashboard, der kun tegner kort for dokumenter der FINDES, er blindt for
  den værste fejl.** Tegn kort pr. FORVENTET type + en fallback for uventede.
- **Et dashboard, der SKJULER noget (afsluttede spil), skal skjule i ÉN
  regel og kun det grønne:** «vis kun ved fejl/advarsel/forsinket». Spredes
  reglen over matrixen OG fallback-løkken, lyver matrixen om serveren (den
  kører stadig). Spørg også: kan en fallback-gruppes overskrift (serverens
  gameNavn = gameId som default) kollidere med et kendt spils navn? Og
  afhænger fladens synlige effekt af en admin-ejet status i produktion —
  så efterprøv den FØR landing, ellers ser ejeren «intet skete».
- **En flade, der joiner to live-kilder (status × spilliste), skal vente på
  BEGGE** — `useGames` starter som `[]` (og bliver `[]` ved læsefejl), så alt
  læses som «findes ikke», og en oprydningsanvisning («slet i konsollen») rammer
  levende data. Og «skrives ikke igen» efterprøves mod serverens skriveløkke:
  SYNCED_GAMES skriver kort, også når spillet ikke er seedet/er slettet.
- **Tør-kørsel må aldrig kvittere som en rigtig kørsel.**
- **Tærskler hører dér, hvor sandheden bor** — serveren skriver dem, klienten
  hardkoder ikke en cron.
- **En admin-flade over PRIVATE data: efterprøv LÆSE-vejen, ikke kun
  skrive-vejen.** Spørg: hvilken query fylder listen, og hvilken regel-gren
  tillader den?
- **En ny admin-fane/knap skal navne-tjekkes mod fladens EGEN fanerække** —
  og mod dens egne spejlede lister (fx en hardkodet kopi i et script, en
  anden kopi i en guide). To spejle af samme liste skal rettes i samme PR.
- **Interaktivitet gør en flades latente løgne synlige.** Et statisk element
  kan bære en tom/forkert kasse i årevis; i samme øjeblik man kan KLIKKE på
  den, forlanger den rigtigt indhold. Gennemgå datakilden FØR interaktionen.
- **En layoutfunktion, der placerer efter INDEX/GRAD i en liste, kan ikke
  bære en filtrering eller en positions-konvention på tværs af niveauer
  uden at blive efterprøvet dér.** Fokus/udfoldning skal MASKERE (behold
  positioner, sluk indhold), ikke omberegne — og en fast forklaringstekst
  ("nederst = fundament") kan være sand på ét niveau og falsk på et
  udfoldet under-niveau. En "fold ud"-visning måles i STREGER (nye kanter
  oveni), ikke i kasser — tæl også de kanter der bliver INDEN I den nye
  gruppe, ikke kun til den.
- **En NY genvej fra flade A til flade B skal efterprøves mod B's EGEN
  filtrering** (startrunde-gate, kampe uden runde, medlems-gate). Spørg:
  hvilke rækker på A kan B ikke vise — og er A's egen liste sand (viser den
  kun det, den selv hævder at vise)?
- **Retter du en manglende gate på ÉN flade, så tæl de øvrige FORBRUGERE af
  samme rå liste/data.** Grep gaten (fx `fraStartRunde`), ikke fladen — den
  ungatede indeholder pr. definition ikke gatens navn.
- **En ny sætning i en guide skal gates som sine NABOAFSNIT i samme fil** —
  ellers forklarer regelbogen et tal, spillet aldrig får.
- **En ny visuel markering skal tjekkes mod spillets/kortets eksisterende
  farvesprog** (en accent-farve, en donut-form) og mod modifikatorer der kan
  optræde SAMTIDIG (fx `opacity` der danner stacking context og dæmper børn
  mere end forælderen).
- **En effekt, der ruller eller fokuserer, må ikke hænge på et polling-ur** —
  den trækker brugeren tilbage hvert tick. Og en test på den skal stubbe den
  rigtige DOM-API og assertere PRÆCIS target, ikke kun at en funktion findes.
- **Et nyt link, der omslutter en hel række, ændrer betydningen af det ord
  det omslutter** (nestede anchors findes ikke) — er husets mønster "et
  holdnavn linker til holdsiden", kan modstanderen i samme række ikke også
  være sit eget link. Skriv valget ind i den dispositionerede test-liste for
  emnet, og ret evt. hjælpetekst i samme PR.
- **En tæller/aggregat over en filtreret liste skal bruge SAMME kildeliste
  som `.map()`'et, der tegner kortene** — ikke en tidligere, snævrere
  variabel i samme funktion. Modstykket: ikke enhver brug af den snævre liste
  er en fejl, kun der hvor tælleren skal beskrive noget spilleren SER.
- **En visningsregel, der afgør HVEM der mærkes i en kollision, gør den
  UMÆRKEDE rolle til målet.** Spørg: hvordan bliver en angriber den umærkede
  part — fx ved at tage navnet FØR offeret er med (forudtagelse), når
  server-tjekket kun ser de nuværende deltagere? Vendes mærkningen, skal
  kredsen for tjekket udvides i SAMME eller en TIDLIGERE udrulning, aldrig en
  senere. Og en nøgle-baseret dublet-regel ser ikke homoglyffer i et felt,
  hvidlisten endnu ikke dækker.
- **En markør klistret på et VIST navn rejser videre som data.** Grep alle
  forbrugere af den delte visnings-helper: sammenligninger («har hun skiftet
  navn?» — markøren ≠ det rene navn giver et falsk skift), tiltale i mails
  («Hej X (…)»), og HVER bot-prompt (der er mere end én), ikke kun den planen
  nævner. Og en advarsel om markøren skal gates på, at den faktisk er sat, ikke
  på en nabo-egenskab (`harKaldenavn`).
- **Skifter en klient-gate til et NYT server-felt, så spørg hvad `undefined`
  viser** (hosting før functions, functions-flueben default fra): `!d.nytFelt`
  vælger tavst den MODSATTE tekst, ikke ingen tekst.
- **Ny "mangler X"-tilstand (navneløs profil): optæl ALLE auto-flader, der
  kører uden X** (PendingPage OG JoinPage indløser begge invitationer), og
  lad fejlteksten pege på et sted, brugerens STATUS kan nå (pending
  omdirigeres fra /profil til /afventer). Og en substring-reservation
  ('bot') skrevet til kaldenavne rammer rigtige navne («Bo Thomsen»), når
  den genbruges på et navnefelt.

- **En ny SPORT/kilde på en eksisterende spiltype arver fladernes ORDFORRÅD
  og SKALA, ikke kun deres gates.** Spørg pr. ord: hvad betyder det i den nye
  sport? ("runde" er et FASE-ord i håndbold — "Runde 2" læses som hovedrunden;
  en konstant i runder, fx `PULJE_MAKS_STARTRUNDE`, var uger og bliver dage.)
  Grep emoji (⚽/&#9917;), "sæson", "hjemmebane", "den officielle tabel" i
  guide OG invitationsmail — mailen er den første flade, ejeren bruger.
- **Inkrementel seeding gør hvert "alle seedede X"-prædikat til en løgn:**
  `.every(` over kampe (puljeafregning, klient OG server), `rounds[length-1]`
  som nævner ("Runde 6 af 6"), `nextRound ?? null` ("sæsonen er slut"), og
  "ingen næste kamp" uden en tilstand, der siger "næste fase kommer". En
  glemt seed er TAVS — intet strander, intet påmindes. Kræv en kalender, der
  ved hvad der burde findes.
- **Et seed-script skriver mere, end dets navn siger** — læs skrive-stien
  (seed-football skriver `eloCurrent` ubetinget = nulstiller levende Elo
  midt i en turnering). En runbook med N manuelle trin under tidspres skal
  helst blive ÉT server-side create-only trin med tør-kørsel.
- **En nødbremse skal kunne RETTE, ikke kun udfylde** (en liste "uden facit"
  kan ikke redde et forkert facit), og dialogen skal nævne de IRREVERSIBLE
  følgevirkninger (Runde-Botten poster ved rundens sidste kamp; en lås mod
  synken gør tastefejl permanente).

- **Et ordforråds-sweep ("sæson") skal gå HELE vejen ud i flader, ingen
  diff rører:** forlad-dialogen (forladTekst.js), åbent-spil-kortet
  (GamePage), `Sæson {game.season}` i GameLayout, admin-hjælpetekster
  (STATUS_HELP, synk-confirm). Overlevede også en 3. gennemgang (forladTekst,
  GamePage "Deltag"-kortet, GameLayout) fordi ingen diff rører filerne: grep
  `sæson` over HELE src/, ikke over diffens filer. Server-siden er lettere at tømme (grep strenge,
  ikke kommentarer) — klienten har flest overlevende.
- **En kommentar, der begrunder en ændring med en virkning, koden ikke har:**
  "nye kampe prises af den levende Elo" — gen-seed prises af `teams[].elo`
  (start-Elo); først næste facit/💰 Ompris lægger levende Elo på. Læs hvilket
  felt prisen faktisk tages fra.

- **Slås to enheder sammen (to dage → én runde), flytter hver vagt, der var
  PR. DEL, sin frist.** Gå de tre igennem: lukkereglen (V7 «åben til første
  kickoff» lukker nu del 2 et døgn før), alarmens gate («første dag venter på
  forrige fases facit» gælder nu også del 2, der før alarmerede ugatet), og
  formularens forudfyldning (`aabneDage[0].dato` peger på del 1). Spørg også,
  hvad der kaskaderer: en manglende del blokerer næste fase (V9 tæller pr. fase).
  Og tekster med «dagen» om noget, der nu spænder over to datoer.

- **En evne, der gives til et spil, tænder også evnens BIVIRKNINGER på det
  spil** (kickoff-synk ⇒ puljeLockAt udledes af puljeLockRound OG feltet låses
  i fladen). Læs hver gren i kernen, der gates på evnen, mod spillets
  NUVÆRENDE produktionsdata — en værdi, admin satte i hånden, kan blive
  overskrevet. Og et forbud mod ÉN retning («genåbner aldrig») er ikke et
  forbud mod ændring: tjek, om teksten («flyttes ikke, når passeret») lover
  mere end betingelsen.
- **En kvote-prognose regnet på «slots» er en påstand.** Regn unionen af
  polling-intervaller pr. dato over det FAKTISKE program, i et script — et
  dameprogram havde 4-6 forskudte kickoffs pr. dag, ikke 3 slots. Og en
  ukendt repræsentation af en sjælden tilstand (forlænget spilletid) i en ny
  kilde skal ses på ét ægte eksempel, før reglen skrives — ellers hånd for
  netop de kampe.

- **Repoet er PUBLIC — en Actions-log er en offentliggørelse** (drift.md siger
  det selv). Spørg ved enhver ny workflow-rapport: hvilke navne, status og
  anklager («mulig forfalskning») kan fremmede læse? Og en rapport, ejeren skal
  dømme ud fra, skal bære det, han dømmer på: BEGGE parters navne (ikke uid),
  synlig forskel på homoglyffer (U+XXXX), og om rettelsesknappen findes for
  netop den række («Nulstil spil-navn» kræver liga-medlemskab).
  «Uden navne» skal efterprøves med et fjendtligt/fremmed eksempel: U+XXXX af
  ALLE fremmede tegn gengiver et ikke-latinsk navn, og klient-valgte dokument-
  id'er (liga-id ved create) er fri tekst i loggen, medmindre de escapes.

- **Tre tilstande i data bag en kontrol med to (flueben) er et uafklaret
  design.** Valgt/fravalgt/«ikke taget stilling»: sig i planen, hvad et GEM
  skriver for en række, der ikke er krydset af. Ellers kan «venter på dit valg»
  aldrig ryddes, eller også lyver bekræftelsen («uden valg kopieres aldrig»).
- **En kontraktvagt på et felt, som en TIDLIGERE delopgave allerede leverer,
  beskytter ikke mod serveren fra den mellemliggende delopgave.** Vagten skal
  sidde på noget, kun den nye kontrakt giver, fx et ekko af det input, der blev
  brugt. Ellers bliver adminens valg tavst ignoreret.
- **«Spørg X» i en tekst kræver, at X kan se svaret.** Ligaens ejer kan ikke
  se et server-only admin-valg. Peg på den, der træffer beslutningen.
- **En implicit default (intet dokument ⇒ valgt) gør første uændrede gem til en
  «ændring».** En tæller over skrivninger må ikke vises som «dit valg ændres» —
  tryk to gange uden at røre noget, og læs beskeden.
- **En advarsel, der forudsætter en handling («vælges denne også …»), skal gates
  på, at handlingen er mulig** — ellers står den på en række med låst flueben.
  Og nye kolonner i en admin-tabel: mål bredden med Playwright ved 390 px.
  `overflow-x:auto` alene er ikke nok: uden `min-width` klemmes tekstkolonnen
  til ~70 px og rækken bliver skærmhøj — mål også rækkehøjden.

- **En knap, der kun UDFYLDER en formular, må ikke bære send-knappens verbum**
  («📨 Inviter …», statuslinjen «34 inviteres»): ejeren tror, det er sendt.
  Navngiv den som forberedelse, eller læg send-trinnet i samme kort.
- **En NY mailtekst-variant, ingen flade kan forhåndsvise, ses første gang af
  modtagerne.** «Send en prøve til mig selv» er MVP, ikke valgfri — og en
  verifikation af den GAMLE variant beviser intet om den nye.
- **En plan til et tidskritisk udsendelse skal skrive fristen ind** (første
  kickoff) og regne udrulnings-cyklerne baglæns fra den; to sekventielle PR'er
  à fire roller er dage, ikke timer.

- **Et send-trin skal have en EFTER-tilstand.** «Intet er sendt endnu» +
  aktiv send-knap blev stående over «Sendt til N/N» (og over en timeout, hvor
  en del VAR sendt). Gå klikket helt igennem: succes, delvis fejl, timeout.
  `res.ok` er ikke «sendt» — serveren samler fejl pr. modtager i `failed`.
  Husk udfaldet på det, der FAKTISK blev sendt (payloadens template/modtagere),
  ikke på formularens udfyldning: et regelbrev fra samme formular meldte sig
  som «Invitationen er sendt». Og tjek den generiske send-knap ved siden af.
- **Sektioner/sortering afledt af et felt, fladen SELV kan ændre** (status-vælger →
  «Afsluttede» nederst): rækken springer væk fra admin ved Gem. Står sektionerne i
  hver sin container, REMOUNTES den (keys matcher kun søskende) — «Gemt ✓» og
  tør-kørselsplaner forsvinder. Kræv ét keyed array med overskriften som søskende.
  Og grep «samme liste som …»-påstande på andre flader: de lyver, når kilden får sektioner.
  Bevaret state er ikke nok: en kvittering INDE i den flyttede række er uden for
  skærmen (målt 390×750 i Chrome: flyt ned ⇒ scroll står stille, admin ser næste
  spils knapper). Kræv scrollIntoView på kvitteringen eller en besked uden for rækken.
- **En fast mailsætning om en modtagers liga skal være sand for den ALLEREDE
  kopierede liga** (ejerens egne er det fra gemmet), ikke kun den ventende.

## Gates, evner og proxier

- **Indføres en delt evne-helper for en ny variant, så grep den GAMLE
  betingelse** (`facitKilde === 'runde'`): søskende-grene (venter-på-
  afregning-tekst, fodnoter, 🏆-title) bruger den stadig og viser «0 rigtige»
  / «lige nu» om et kendt facit.
- **En ny bivirkning af en admin-status** (Afsluttet fryser tabellen) skal stå
  ved selve vælgeren (`statusHjaelp`), ikke kun i docs — og tjek, om alarmen
  for følgefejlen er gated på netop den status (så er den tavs).
- **Et `labels`-felt er et SÆTNINGSLED i flere skabeloner** (pulje-fane,
  hjælpeside, guide): indsæt værdien i hver og læs sætningen højt («hænger i
  de 3, der rykker ned»). Seedede ord er dyre at rette bagefter.
- **En proxy-gate findes ikke ved grep — den indeholder ikke evnens navn.**
  (`puljeLockRound` som proxy for "har kickoff-synk"; `exists()` som proxy
  for "er aktiv deltager", indtil et dokument kunne overleve medlemskabet.)
  Gate på en delt evne-funktion (`harX()`), aldrig på noget der blot plejer
  at følges med evnen — og gør en evne "kan forlades/deaktiveres uden
  sletning", skal HVER `exists()`-gate (rules, server, klient) erstattes af
  en delt "er AKTIV"-funktion.
- **Klient og server skal gates på SAMME nøgle**, og en evne hvis
  konfiguration er PR. SPIL må ikke gates på PROVIDER (en tredje kilde er
  ortogonal). Læser den ene game-doc'et og den anden en statisk liste, kan de
  divergere i begge retninger (knap uden server, eller server uden knap).
- **En gate, der er tjekket med en dialogs render-BETINGELSE ét sted, skal
  spejles ORD FOR ORD, aldrig strengere, hvor den bruges igen** (fx en
  Forlad-knap gatet på `status` i stedet for det faktiske sletbarheds-
  prædikat i rules — samme spiller mistede adgang, koden gav en generisk
  fejl frem for den handlings egen tekst).
- **En klient-sletning/oprydning kan ikke rydde op i alt — og en anden
  skrivevej kan genoplive det slettede.** Spørg ved enhver
  "fjern/forlad/slet"-flade: hvilke SAMLINGER nævner uid'et stadig bagefter,
  og findes der et job (typisk et `tx.set(..., {merge/mergeFields})` et
  andet sted), der skriver dokumentet tilbage ved næste afgjorte kamp/andet
  event? Rækkefølgen er ofte svaret: underliggende data først, ejer-
  dokumentet sidst, og kun fra serveren. Retter man ét hul i en DELT
  oprydnings-helper (rører fx to samlinger), så spørg om en TREDJE samling
  også kan skrive dokumentet tilbage.
- **En test kan fastfryse en fejl.** Søg `not.toBeInTheDocument`, `toBeNull`,
  `understoettet:false`, `toEqual([])` om netop det du udvider, og vend dem
  bevidst. Strukturelle "præcis ét element"-assertions er derimod nyttige
  tripwires, ikke fejl.
- **Et delt prædikat, kopieret ind i en test i stedet for importeret, er en
  umålt divergensrisiko** — særligt ironisk i en test der hedder "fladen
  tilbyder ⇔ reglerne tillader". Eksportér prædikatet, når en tredje
  forbruger dukker op.
- **En optimering/genvej sekventeret EFTER en skrivning, det gamle forbud
  beskyttede (fx "aldrig skriv facit fra synk X"), er en anden risikoklasse
  end en genvej PÅ selve facit-stien** — men et eksisterende sikkerhedsnet
  et andet sted (et sweep, der samler op en time senere) fritager IKKE for
  husets "kan ikke fejle tavst": fejler genvejen KONSEKVENT, kan ingen se
  forskel på "virker" og "altid død", bare langsommere. Kræv et letvægts-
  signal EFTER trinnet, aldrig før (det ville bryde den orden sikkerheden
  hviler på).
- **To skrivepunkter/læsesteder, der deler samme tæller/felt, skal give
  SAMME dom.** Rettes klientens tekst/alvorlighed for en tilstand, så find
  den ANDEN flade (typisk et automatisk sweep, der skriver samme felt til et
  drift-kort) og spørg, om DEN drager samme konklusion — dens
  advarselsbetingelse kan stadig tjekke en delmængde af de samme flag.
- **Et miljøflag navngivet efter én virkning kan slå ALLE virkninger til**
  (`NODE_ENV=development` for at bevare debug-source slog samtidig
  StrictMode til og dobbelt-kaldte mount-effekter). Spørg ved ethvert flag:
  hvad ELLERS læser det?
- **En ny undtagelseskonvention skal anvendes på sit eget motiverende
  eksempel** — en regel, der ikke gælder det første tilfælde den blev
  skrevet for, bliver aldrig fulgt.
- **Et delt handler mellem to konceptuelt forskellige knapper kan navigere
  væk, før en on-page-assertion ser sit vindue** — en implicit timing-
  antagelse (fx at en optimistisk lokal skrivning når at opdatere en
  listener FØR et await løses), ikke en garanti fra koden.

- **Samme evne gatet på TRE måder i én PR er en proxy-gate under udvikling**
  (facit-vagtens Drift-kort: klient `!sync?.provider`, server `SYNCED_GAMES`,
  knappen `harResultatSynk`). En paritets-tripwire, der kun binder ÉN retning
  (implementeret provider ⇒ i SYNCED_GAMES), dækker ikke "provider på dokumentet,
  intet på serveren". Kræv den delte helper overalt.
- **En ny flade i SAMME merge som et ordforrådsskifte arver det gamle ord**
  ("Rd 3", "rundens sidste kamp" i en admin-dialog, mens D5 lærer resten af
  appen "Dag 3"). Grep det nye filers runde-ord mod kalender-helperne.
- **"Vises separat" om et felt, ingen flade viser endnu** (`slut` før D11) er en
  løfte-tekst uden modtager: sig i udmeldingen, hvilken delopgave der indfrier
  den, og at den skal lande før første kamp, der bruger feltet.

- **En alarm, der kun regnes INDE i en hændelses-trigger, kan ikke se, at
  hændelsen UDEBLEV.** Runde-pulje-alarmen (`puljeFacit`) beregnes i
  settlePuljeBets, som kun kører ved et facit eller en knap — "fasen blev aldrig
  lagt ind" giver ingen hændelse, altså ingen alarm. Spørg ved enhver "kan ikke
  fejle tavst": hvilken hændelse regner den, og sker den i netop fejl-scenariet?
  Udeblivelse kræver en sweep eller en alarm hos den, der OPRETTER (D9).

- **En idempotent kopi/synk, der tilføjer «de manglende», kan ikke skelne
  «aldrig kommet med» fra «gået igen»** (forladt liga, fjernet af admin): næste
  tryk melder dem ind mod deres vilje — og knappen er ofte alarmens remedie.
  «Anden kørsel skriver 0» beviser det ikke. Spørg: hvad sker efter FORLAD/FJERN?
  Kræv en husket liste (markøren) over allerede indmeldte. Og en husket liste
  fyldt af KOPI-maskineriet alene dækker ikke dem, der kom ind ad en anden vej
  (ligakode, admin «Meld ind»): tæl HVER skrivevej ind — eller husk ved
  AFGANG (trigger på memberUids-delta). Test: ind via koden → forlad → tryk.
- **En alarm, der kun lukkes af en skriv-knap, som kun findes «når der er noget
  at gøre»,** kan blive ulukkelig (problemet løst ad anden vej, ingen kvittér).
- **«Tør-kørslen viser HVEM»** — tjek, at svaret bærer navne og ikke kun antal.

## Data, kilder og målinger

- **En parser, der KASTER på en ukendt statuskode, kaster også på LIVE** — og
  på en dagside med flere kampe forgifter ét ukendt kampblok hele dagen
  (tidligere afsluttede kampes facit bliver siddende, alarmen går hver
  turneringsdag). Spørg: hvad ser siden ud som MENS noget er i gang, og taber en
  fejl i én blok de andre? Returnér `ukendt` pr. kamp (aldrig tolket som slut),
  kast først ved strukturbrud. Tæl desuden fixtures mod de SIDEFORMER
  produktionen møder (hovedrunde manglede ved siden af gruppe/KO/finaledag).
- **En tavs default på en MANGLENDE konfig-nøgle er en fallback, der skjuler
  tastefejl** (`sport:'handbold'` → fodbold; `odds:{minimum}` → fodboldens
  gulv). Kræv en form-test over HELE registret (alle felter endelige tal) og at
  et skrivende script viser det RÅ felt, ikke den opløste profil.
- **Afvisning af en tastefejl i et felt skal pege på DET STED, der ikke
  overskrives.** Skal feltet bo i et seedet script (`games.mjs` + `seedGames`
  med merge), vinder scriptet over en konsol-rettelse ved næste seed, og merge
  kan ikke FJERNE et felt. Tjek guide, fejlbesked og script-besked mod hinanden
  (de pegede på tre forskellige steder) og mod planens fremtidige skrivevej,
  ikke kun mod i dag. Og en kommentar, der parkerer en alarm hos en fremtidig
  delopgave ("hører til D7"), skal efterprøves mod planen: ejer den delopgave
  faktisk DEN alarm, eller en anden?
- **Opslag i en objekt-literal på en FREMMED nøgle rammer Object.prototype**
  (`ENTITETER[navn] ?? hel` gav «function Object() {…}» for `&constructor;`).
  Samme familie som `sportProfil`s hasOwnProperty: `Object.hasOwn`/null-
  prototype, eller et Map. Test med `constructor`, `__proto__`, `toString`.
- **Gammel mod ny parser: kør begge over ALLE fixtures og diff feltvist**
  (`git show <sha>:fil > old.cjs`). Forskellen skal være præcis de omdøbte/
  tilføjede felter og intet andet — det er beviset for «samme data som før».
- **Et felt i en plan-tabel uden en målt kilde er en påstand.** Kræv
  fil:linje i måle-scriptet eller en committet payload — ikke en kolonne der
  blot NÆVNER et feltnavn.
- **Et citeret "målt i scripts/X" skal efterprøves ved at LÆSE scriptet, ikke
  ved at tro på filnavnet.** Et script kan hedde noget der lyder som en
  tidsmåling og indeholde nul kald til `Date.now`/`performance.now`.
- **En prøve på ÉN post beviser en kildes eksistens, ikke dens dækning.**
  En whitelist plus "ét brud → afvis hele posten" gør whitelisten til en
  DÆKNINGSGRAD — kræv afvisningsraten målt over en hel sæson, ellers ved
  ingen om fladen er tom for 2 % eller 40 % af kampene.
- **Klient-beregnet facit og server-skrevet facit er TO kilder til samme
  tal, og de skifter ikke samtidig.** Vælg ÉN kilde for et nyt pulje-/
  sæsonslut-tal; siger det noget andet end nabokortet, er det en modsigelse.
- **En krydscheck mellem to felter fra SAMME kilde forudsætter, at begge er
  friske.** Halter det ene (Highlightlys 2. halvleg), bliver vagten en
  blackout: intet facit, aldrig. Spørg ved enhver «A skal være lig B»: hvilket
  felt opdateres sidst hos kilden — og bruger en ANDEN gren stadig det haltende
  felt som tal (efter60 = h1+h2 ved «after extra time»)?
- **«Næste synk retter det» skal spores til filteret, der vælger hvad synken
  LÆSER IGEN** — ikke til kernens sammenligning. Minut-synken læser kun kampe
  UDEN facit (pendingMatches), og en dato-/kvotekilde spørger kun om datoer med
  en ventende kamp. Et forkert første facit er derfor kun rettbart, så længe en
  nabo-kamp samme dag venter; dagens sidste kamp aldrig.
- **Et "har-vi-det-allerede"-filter uden en AFVIST-markering er en
  giftpille** — en post der permanent fejler valideringen hentes igen for
  evigt og æder loftet. Skriv en `…AfvistAt`, så retryet backer af.
- **Skil FEJLARTERNE i en tæller.** "Vores facit ≠ deres facit" (datahændelse)
  og "vi kunne ikke parse deres data" (vores kode) er to forskellige
  incidents; ét fælles tal kan ikke fortælle hvilken.
- **Et tal uden kode er en påstand — også i et JSDoc eller en kode-kommentar,
  og også når det er PRÆCIST.** Et præcist tal ældes ("13 ud af 37"); brug
  den kvalitative form, med mindre tallet regenereres automatisk. En
  kommentar der PÅSTÅR en udledning (fx "halvdelen af X's budget") uden at
  koden faktisk regner den, er en skjult kobling der stille bliver forkert.
- **Et NYT statustal (dæknings-/kvalitetsmåling) skal have en
  SELV-CHECKENDE invariant** (fx "aktiveret ⇒ renderet"), ikke kun en
  "der er poster"-vagt — en vagt der blot tæller logposter kan være grøn,
  mens selve krediteringen falder på gulvet for en ny type. Tæl pr. TYPE,
  ikke pr. linje, når en delt log får en ny posttype. Og spørg altid: ville
  DETTE tal have fanget de sidste to ægte fejl der slap igennem? Et
  kvalitetsmål skal selv skrive, hvad det IKKE kan se (regler, server,
  tallenes rigtighed) — ellers sælger det ro, der ikke er dækning for.
- **Et filter på en MÅLING skal være en OVERMÆNGDE af det, der måles** —
  under-rapportering giver falsk alarm i den alvorlige kategori. Og en
  sti→gruppe-tabel uden fallback-gruppe taber elementer tavst; kræv en
  "Andet"-gruppe + en test på gruppesum == total (og at totalen vises). En
  'ukendt sti'-fallback kan i praksis skjule en RIGTIG mappe, der blot ikke
  stod på listen — spor den til dens faktiske forbrugere.
- **Et cachet id/felt, der springer et frisk opslag over ved blot
  formatgyldighed, mister en gratis selvhelbredelse** hvis kilden
  omdøber/genudsteder det — spørg hvilken fejlgren rammer et forældet men
  gyldigt-formateret id, og om DEN gren har en udgang/karantæne.
- **En test, der kun tjekker at noget blev VIST, beviser ikke hvad der
  stod** (CLAUDE.md) — men omvendt beviser et fil:linje-citat i en
  test-kommentar heller ikke noget, hvis det peger på en NABO-kode-sti med
  samme overskrift/navn frem for den kode, der faktisk implementerer
  påstanden. Og en invarianttest opkaldt efter en historisk bug skal
  reproducere den PRÆCISE handling buggen brugte (samme kald/felt/sti), ikke
  en beslægtet skrivning.
- **Et dokument kan modsige sig selv i to afsnit** — en kort "sådan gør du"
  et sted og et udførligt, opdateret afsnit et andet sted i SAMME fil. Tjek
  ALLE forekomster af en ændret kommando/sti/påstand i filen, ikke kun den
  diffen rørte.
- **Et allerede afsendt/postet dokument (mail, opslag) må ikke rettes i sin
  arkiverede form uden en RETTET-markør.** Husets eget precedent
  (Runde-Bottens `oprindeligTekst`/`rettetAt` i drift.md) er at bevare
  originalen ved siden af rettelsen. Redigeres en "skrevet til at sendes"-fil
  (fx `docs/mail-*.md`) måneder efter afsendelse — selv for at rette en reel
  unøjagtighed — uden en dateret markør, lyver arkivet om hvad modtageren
  faktisk fik at vide. Et rent internt referenceafsnit i samme fil (tydeligt
  mærket "ikke til mailen") kan til gengæld frit opdateres.

- **En beregnet afgørelse ved siden af den FAKTISKE skal vige, når den
  faktiske kendes** (vores tiebreak-streg «går videre» over hovedrunde-holdene,
  ejeren lagde ind). Uenigheden er en admin-advarsel. Den er samtidig det
  eneste net under en tastefejl, som en antals-vagt ikke kan se.
- **Et rækkefølge-felt i en ekstern kilde er LEVENDE** (Wikipedia `team_order`
  sorteres efter stillingen, pladsholdere A1/B1 erstattes). Format-fakta
  læst af et snapshot knækker ved næste kørsel. Læg dem som konstanter, der
  EFTERPRØVES mod kilden, og spørg: kører byggeren igen midt i turneringen?
- **En fase-egenskab vist pr. del-enhed er en påstand om delen**: hovedrundens
  start 20/1 gælder kun gruppe I og III. II og IV starter 21/1. Samme kilde har
  navnekollisioner på tværs af sektioner (Presidents Cup «Group I/II»).
  Klassificér på stien, aldrig på navnet.

- **En kvote-cache, der kun gemmer SUCCES-svar, er ingen backoff ved fejl:**
  et nedbrud/en forkert nøgle kaldes hvert minut og brænder loftet. Og en TTL
  længere end sweep'ets kadence gør «sikkerhedsnettet» til en cache-læser —
  en kilde, der er sen, giver facit næste nat. Spørg: hvad koster en FEJL pr.
  minut, og kalder nettet overhovedet kilden i det sene tilfælde?
- **Et fravalg midt i arbejdet (en evne skåret fra efter plan-review) efterlader
  planens gamle ordlyd** i kommentarer/seed-filer skrevet før beslutningen
  («facit og kamptider kommer fra X»), og en «ikke set på rigtige data»-
  kommentar lyver, så snart den ægte fixture lægges ind. Grep fravalgets ord.
- **En alarm-tekst, der peger på en knap, er kun sand, når knappens gate er
  opfyldt for DET spil** — gaten kan hænge på et seedet felt, serveren ikke
  behøver. Så er seedet en forudsætning for alarmens remedie: sig det til RM.

- **En PR.-KAMP-kilde i en kerne bygget til LISTE-kilder** arver listens
  signaler med en anden betydning: «fravær fra stadigIGang» (en fejlet
  enkelt-hentning må aldrig ligne slutfløjt), spillets ÉN puls (én frisk kamp
  holder en død nabo «Opdateret»), og «i gang ⇔ state===1» (håndboldens
  15-min-pause uden event → puls tavs > 5 min → live-tavs-alarm hver kampdag).
  Spørg: hvilken tilstand har kilden i PAUSEN, og hvad er granulariteten af
  pulsen? Og deler facit og live samme endpoint, dobbelt-hentes hver kamp.
- **Live i KNOCKOUT, når tippet afgøres efter 60 min:** den kumulative
  stilling i forlængelsen modsiger 1X2-knapperne lige under (28-28 = X, men
  «DIREKTE 31-30»). Kræv 60-min-stillingen med på kortet i forlængelse/straffe
  — og sportens ord i statusteksten (Straffespark ≠ straffekast).
- **En tekst-gate, der hænger to egenskaber sammen (kvote ⇒ «kun tre døgn,
  kun uden facit»), lyver, når den ene fjernes** — og fraværs-testen («spil
  uden kvote må ikke nævne tre døgn») FORSVARER løgnen. Split i to evner.
- **En alarmtekst, der lover «facit rammes ikke»,** forudsætter at live og
  facit har HVER SIN kilde/endpoint. Spor det pr. provider.
  Løftet bor også i DOKUMENTATIONEN (drift.md «Facit går ikke tabt uanset
  hvad», fejlsøgnings-tabellen, admin-guidens «facit og point kommer stadig»)
  — grep «facit» + «rammes/tabt/stadig» i docs/ ved et kildeskifte.
- **En pr.-instans-cache uden udsmidning er en lækage** (svar à 0,3-0,6 MB
  parset, nøglet pr. kamp-id, slettes kun ved FEJL; funktionen har default
  256 MiB). Kræv `delete` af udløbne poster ved hvert opslag. Og en
  opdagelse/hentning, der IKKE husker en FEJL, prøves igen i samme kørsel af
  søster-kaldet (facit + live) — fejl-backoff på minutter, ikke kun på «tom».
- **Worst-case-tid i et job med ÉN fælles timeout regnes pr. ALLE led i
  kørslen**, ikke pr. led: alarmer/driftkort skrives først EFTER løkken over
  alle spil, så en platform-timeout slukker alarmen for NABOSPILLENE også.
- **En tilstandsmaskine, hvis ene tilstand ikke er set (pausen), skal
  afgrænses af den ENTYDIGE slutmarkør alene** (fase 86), ikke af en
  eksklusion på en tilstandsværdi (`state===2`), der kan vise sig også at
  gælde pausen.

- **En hændelsesliste kan bære SKYGGE-hændelser med samme resultat-mærke**
  (EHF-tickerens `result:'GOAL'` findes også på en forløber-/dublet-hændelse,
  der ikke flytter stillingen — og forløberen kan have STØRST `order` et
  øjeblik). «N mål mangler felt X» kan betyde «N er dubletter»: tæl mod
  stillingen (antal distinkte stillinger = mål i alt). Et sum-tjek fanger
  ikke en forløber, der står på den GAMLE stilling — filtrér på den hændelse,
  der faktisk flytter tallet, og vælg navnet på ROLLEN (scorer), ikke `[0]`.
- **`set({map:{…}}, {merge:true})` DYB-fletter: et udeladt underfelt er ikke
  slettet.** «Udelad, når det er ukendt» efterlader den gamle værdi (frosset
  minut i forlængelsen, forrige scorer under ny stilling), og en sammenligning
  `undefined !== gammel` skriver hvert minut uden at hele. Kræv eksplicit
  null/delete og normaliseret ændringsdetektion.
- **En RELATIV/tilstands-værdi i en forældet tilstand siger intet om alderen**
  («sidst 25′» kan læses som «de sidste 25 minutter»): når pulsen er død, er
  vægurets tid den eneste ærlige note.
- **Et AFLEDT felt (løb, tæller) af en hændelsesliste skal bindes til SAMME
  objekt som det felt, det vises sammen med** (identitet `kæde[-1] === sidste`,
  samme organisation→side-regel som scoreren) — ellers kan linjen sige «Danmark
  har scoret 4 i træk · seneste [norsk spiller]». Kræv strengt stigende
  `order`, kæde fra 0-0, og `null` frem for gæt. En nøgle, der flettes, skrives
  ALTID (også null), og kernens `sammeMaal` skal dække den med en test, der
  holder ALLE andre felter ens (ellers redder minut-ændringen testen).

- **Et job med flere trin over ÉN forhånds-læst liste:** et trin, der skriver,
  gør listen forældet for de næste, og kortet melder «alle … har …» om det gamle
  billede. Spørg også: hvilke ANDRE veje sætter samme tilstand uden efter-
  trinnene (⬇️ Synk resultater nu, ✍️ facit i hånden henter hverken xG eller
  detaljer)? Fremrykkes et berigelses-kald til sekunder efter facit, arver det
  karantænen og «alt afvist»-alarmen ved ÉN kamp. Og en tæller over egne
  skrivninger tæller også dem, søsterjobbet nåede først (transaktionen tjekker
  kun manuel-mærket).

## Nye tal og ny skala på en eksisterende flade

- **Et nyt aggregat-tal skal komme af den samme KILDE som fladens
  eksisterende tal om samme ting** (fx "favorit" af odds, aldrig af rå
  ratingforskel — odds har hjemmebanefordel oveni). Aggregér ODDS-VÆRDIER
  aldrig over tid, hvis modellen kan ændre sig midt i sæsonen (kun ulåste
  kampe genprises) — tæl i stedet model-invariante ting (favorit-identitet).
- **Retrospektivt må aldrig klistres ind i det prospektive** — et nyt
  retrospektivt tal (halvleg, målscorere) hører i sin egen blok, gatet på
  facit + felternes eksistens, ikke sammenblandet med et "hvem vinder"-tal.
- **To gates om to spørgsmål:** et TAL pr. kamp gates på felterne (er de
  hentet endnu), en FORKLARING i guiden gates på EVNEN (har spillet den
  overhovedet) — en regelbog må ikke forklare et tal, spillet aldrig får.
- **Et tal uden fortegn måler ANSEELSE, ikke PRÆSTATION** ("mest overraskende"
  kan vise en positiv værdi for noget der faktisk var negativt, hvis vagten
  kun tjekker "forskellig fra bedst").
- **Procent-reglen:** om DIG SELV er ok, om NAVNGIVNE ANDRE er forbudt,
  kollektive tal skal være en brøk. Et tal om et HOLD (ikke en person) er
  uden for den regel.
- **En SKALA-forskel er en anden fælde end en TILGÆNGELIGHEDS-gate.** "Er der
  noget at vælge" (fx `antal <= 1`) kan være sandt om HVEM men falsk om
  hvilket REGNESTYKKE der gælder (spillets total vs. en ligas startRound-
  afgrænsede sum) — spørg altid: identiske i VÆRDI, eller kun i MÆNGDE? En
  forklaring, der er gatet på det SAMME som selve fænomenet, vises aldrig
  hvor den behøves — læs de to render-betingelser side om side. Rettes
  skalaen ét sted, tæl ALLE flader der viser samme spillers tal (typisk
  flere end man tror, og especially farlig er en visning der forlader appen
  — en delt tekst, et referat). En mocket hook (fx `leagues: []` overalt)
  kan skjule, at en hel skala-gren i testene aldrig faktisk kørte.
- **En sætning, der navngiver et objekt med `{navn}` foran et substantiv,
  skal bøjes (genitiv-s)** — ellers er den grammatisk forkert for netop de
  navne, der ikke tilfældigvis allerede ender rigtigt. Foretræk at UNDGÅ at
  navngive ("ligaens medlemmer" frem for "{liga.name}s medlemmer"), hvis
  fladen allerede har et mønster for det.
- **En tæller, der IKKE kan skelne "0 point" fra "deltog ikke"**, og et
  gulvet total-felt, betyder at `total − total_uden_X ≠ delta[X]` generelt.
  Spørg om en ny beregning implicit antager, den kan trække to gemte,
  gulvede/nullable tal fra hinanden. En "bevidst pris" ved at springe 0 over
  bliver en synlig fejl, i det øjeblik en flade RANGERER på feltet (0 havnede
  under −6,4). Gives 0 en nøgle, så lad grænsen følge det, der ALLEREDE er
  offentligt og som skrives ved samme hændelse (afgjort kamp) — "tippet
  overhovedet" ville både lække deltagelse før kickoff og få nøgler med
  tilfældig timing, fordi vektoren kun genskrives ved scoring.
- **Ændres BETYDNINGEN af et persisteret felt, der kun genskrives for
  "berørte", er feltet blandet, indtil en fuld genberegning har kørt** — og
  en ny forklaringstekst om den nye betydning lyver over de gamle rækker.
  Rækkefølge: server → genberegn (spørg ejeren) → tekst. Grep også testene
  for den GAMLE forklaring ordret (guide-sætninger som "(N er den seneste
  runde, nogen har point i)"), ikke kun fraværs-assertions.

- **Omdøber du en title/tekst, så grep testenes FRAVÆRS-regexer på den gamle
  ordlyd** (`queryByTitle(/Ingen point i runden/)).toBeNull()`): de bliver
  tavst døde, når teksten skifter — mutationstestet: vagten mod title på en
  `klar:false`-streg kunne fjernes med grøn suite. Samme sweep for kommentarer,
  der citerer den gamle regel ("serveren springer nul over", fil:linje).
- **En ny tekst om en samlet kreds ("hele feltet …") skal efterprøves mod
  kredsens RANDTILFÆLDE**: dem med "–" (intet tal endnu) er ikke ramt forbi.
  Skriv kredsen ind i sætningen ("alle med et afgjort tip …").
- **Deploy-workflowet rækkefølge er hosting+regler → functions (valgfrit
  flueben, default FRA) i ét job** — "server før tekst" kan ikke opnås inden for
  én kørsel, og den virkelige gap er til genberegn (knap pr. fodboldspil), ikke
  de få minutter mellem trinene. Sig det, og peg på flueben + genberegn pr. spil.

- **En markør, der fjernes "fordi rækkefølgen siger det", kan have båret en
  KVALIFIKATOR** (🔥 = "indtil videre"). Flyt kvalifikatoren til tekst, før
  markøren fjernes — ellers læses en levende førsteplads som endelig, lige
  under en pokal der først kårer, når runden er færdig. Og den regel, markøren
  havde ("nul fører ikke"), skal gælde det, der afløser den (et podie).
- **En omsortering af en delt liste: hvem ELLERS spiser listen?** Find de
  ordensfølsomme forbrugere (stabil sort ved uafgjort, Map-indsætningsorden
  ved "delt"-navne) og giv dem den uændrede liste — ellers skifter et
  pokalnavn, når man trykker på en knap, der ikke handler om pokalen.
- **Byttes et tal fra lille til stort (eller omvendt), følger dets
  særtilstande med** ("ikke klar"-badge, `totalPoints: 0` for klar:false).
  Ellers står nullet, koden ellers kæmper imod, i den nye plads.
- **"Samme regel som i dag" i en plan: læs dagens gren — den kan være død.**
  En sticky mig-række var uopnåelig (betingelsen ⇒ rækken står allerede i
  listen); en test bygget på den kan ikke blive grøn uden ny adfærd.

- **En ny rang/visning, der indfører en undtagelse ("klar:false er urangeret"),
  skal få ALLE eksisterende læsere af samme felt med** — ild, pokal og rang
  læste `perRound` hver for sig, så en afvist vektor kunne give 🔥 i Samlet og
  "–" i rundevisningen. Tæl læserne; enten én delt regel eller en bevidst note.
- **Samme tegn i to kolonner = to betydninger.** "–" som rang (ingen rang,
  selv med et tal) og som point (ingen point) skal forklares begge steder, ellers
  læses rangens streg som "ingen point" ved et minus-tal.
- **Briefingens HEAD kan være forældet** — tjek `git log` og vis kun diffen mod
  det, du faktisk gennemgår; en opfølgende test-commit kan være landet.

- **Skifter en tabel skala, skal HVER celle og tekst for samme tilstand følge
  med** — rang, I alt, badge, forklaringslinjer, kolonner (skjul en kolonne
  ALLE tre steder: overskrift, celler, forklaring), tællelinjer og de
  naboflader, der bevidst bliver på den gamle skala (panel, pokal) og skal SIGE
  det. Spor tilstanden gennem hver gren: spil-tilstand, liga uden startrunde,
  liga med, klar:false.
- **En rules-blacklist på et nyt server-ejet felt stopper kun FREMTIDIGE
  skrivninger.** Genberegn før fladen stoler på feltet, og kræv en optælling
  efter (verificerens tal → 0). Rækkefølgen rules → functions (flueben) →
  genberegn → hosting er et krav, ikke en anbefaling.
- **Permanent tilstand må ikke få en anvisning, der kun hjælper midlertidig.**
  En streg lover «Genberegn hjælper»; en åben rest fra en slettet kamp (nøglen
  'uden', alle ligaer) hjælper den ikke mod. Del tilstandene efter, om
  handlingen kan løse dem: MANGLER (streg + anvisning) vs. ÅBEN REST (tal +
  stjerne). Prisen ved at udelade en gate: en forældet-men-komplet kopi får
  stjerne med en forkert begrundelse indtil næste genberegn — acceptabelt, når
  totalen er den rigtige og teksten siger det.
- **Et afledt felt, der nu er forudsætning for en gammel flade, rammer også de
  rækker, der var rigtige før** (en liga uden egen startrunde-effekt, fx
  startrunde 1, viste før spillets tal korrekt; kræver nu det nye felt og
  viser streger indtil genberegn). Sig det til Release Manager som rækkefølge.

- **Et loft/gulv, der indføres som profilværdi, bryder den fair-pris-invariant,
  som andre flader hviler på.** Chancen er EV-neutral kun ved fair odds; ved et
  loft har et klippet udfald EV = indsats × (loft·p − 1) (håndbold 25: −0,03 til
  −7,6 pr. 8 point, målt med en engangsscript over de 11 klippede). Optæl hver
  flade/tekst der siger «fair», «lige gode», «EV» — og kræv at målingen
  (`maal-haandbold.mjs` 8c) viser Chancens pris, ikke kun tippets. En hjælpetekst
  der kun nævner loftets OPSIDE («højst 192») lover mere end den giver.
- **«Gatet på profilværdien» kan stadig ligge i en gren, der gates på en nabo:**
  invitationens loft-led bor i `turneringsTekst`, som nås via `harFaseKalender`.
  Spor hele vejen fra render-betingelsen, ikke kun den inderste ternary. Og en
  procent udledt af et loft (`round(100/loft)`) er kun en gyldig «under X %»-
  grænse, når loftet går op i 100 — brug floor.
- **Differentiel rendering er beviset for «SL/PL/VM byte-uændrede»:** worktrees
  af origin/main og HEAD (symlink node_modules), samme dump-test (FootballHelp +
  EloTable for SL/PL/BARE/VM + alle GAMES), plus et node-script der dumper
  outcomeOdds over et Elo-gitter fra klient OG server — diff JSON.

- **Skifter et skrivende script default fra SKRIV til TØR, ændrer hver
  anvisning «kør X» betydning.** Grep ALLE forekomster (server- og klient-
  fejltekster, guide, script-beskeder, kommentarer) — «ret det og kør seedGames»
  giver nu en tør-kørsel, der ser ud som en rettelse, men ikke skrev noget.
  Server-tekster kræver functions-deploy: sig det, i stedet for at lade dem stå.
- **Et manuelt trin i en runbook, hvis fejlmåde er «fail-closed» (pulje «ikke
  åbnet»), er sikkert men ikke opdageligt.** Rækkefølge (deadline → synlighed →
  invitation) skal stå i RM-planen, og fladen kan få en advarsel dér, hvor
  trinnet springes over (Vis spillet uden deadline).

## Alarmer, postbud og pull→push

- **Pull→push: optæl alle røde tilstande OG hvor de beregnes (klient/server).**
  Et nyt "rødt kort → alarm" lag dublerer de specifikke alarmer, der rejses ved
  SAMME tilstand (kort 'fejl' ⇐ strandet/mangler/detaljer*) — to linjer i mailen,
  og den generiske får forkert hast. Spørg: findes der allerede en alarm for
  dette? Og kan tilstanden blive stående uden ny kørsel (kort uden
  `naesteForventetFoer`, skrevet kun ved aktivitet)? Så er alarmen permanent.
- **`kraeverKvittering: true` + selvlukning + dæmpning = remail-løkke.** En
  kvitteret alarm, hvis tilstand består, genåbnes (kvitteretAt/mailetAt null)
  når dæmpningen udløber → badge + ny mail hvert 6. time, og kvittering kan ikke
  dæmpe den. Spørg ved enhver alarm der meldes igen af et job: hvad sker der
  EFTER kvittering mens tilstanden består?
- **Et "send igen"-flag skal nulstilles ved HVER overgang, der kræver
  opmærksomhed igen** (ny, genåbnet, ny efter kvittering); `== null` matcher
  ikke et manglende felt (testens fake må ikke lyve om det). Og en knap, der
  lover en mail, skal nulstille flaget selv — ellers lover teksten mere end
  handlingen giver, når forrige test ikke blev kvitteret.
- **Dæmpning uden mål i id'et sluger hændelse nummer to.** Mål/kamp i id'et.
- **En singular-gren i en emnelinje glemmer prioriteten** (HASTER sat kun ved
  flere). Tjek ALLE grene af en emne-/tekstbygger mod hver prioritet.
- **Et mail-link til en fane, der kun bor i `useState`**: ProtectedRoute taber
  målet ved login (`<Navigate to="/login" replace/>` → HOME) — teksten skal
  sige "log ind, og åbn linket igen". Test den ægte tilstand (PLATFORM_MODE
  true), ikke kun mekanismen på en anden fane.
- **En uafhængig vagt (Cloud Monitoring) fanger kun det, den kan se.** ERROR-
  alert ser en function der KASTER, ikke en der er HOLDT OP med at køre
  (kræver "manglende log-linje"-alert) og ikke et `fejl`-niveau der logges med
  console.log. Et remedie må ikke modsige modulets egen præmis ("kan ikke maile
  sin egen død" → kanalen skal være uafhængig af SMTP).
- **Server-regler i `index.js` kan ikke unit-testes**: rate-limit (10 min) og
  "test-kvittering sætter loestAt" overlever mutation med grøn suite — træk
  dem ud som rene funktioner. Nye manuelle callables: server `timeoutSeconds`
  = klientens timeout (brudt igen her: klient 120 s, server default 60 s).
- **En kørsel der kaster, må ikke vælte sin hovedopgave**: ny hjælpe-vagt FØR
  hovedopgaven (kørsels-vagt før mailen) skal i egen try/catch.
- **Et callable der kaster rå fejl viser "internal" til brugeren** — wrap i
  HttpsError med dansk tekst. Et svar med niveau fejl vist som neutral tekst
  ligner succes: farv efter niveau.
- **Mail-indhold: assertér det der IKKE må stå** (uid i test-alarmens kampId,
  '@', Firestore-stier) — strukturen forhindrer det, men ingen test vogter den.
- Samme-sted-fakta: `onDocumentWrittenWithAuthContext` kender aktøren;
  e-mailadresser bor i `userContacts` (Auth-kontoen er den brugeren ikke selv
  kan skrive); `.claude/agent-memory` er offentlig; en wrapper der afløser
  gate X rammer kun kaldere af X — optæl eksporterne.

## Tests, målinger og selectorer

- **En prøve-fixture kan fastfryse en tekst, der er forkert for netop prøven**
  (HFA 0 → «ikke 50/50 … omkring 50 % takket være hjemmebanen»): markér i testen,
  at den VENDES, når teksten gates på evnen — ellers læses den som facit.
- **En Playwright-selector skal verificeres mod den ÆGTE komponent**, ikke
  antages fra testens egen tekst — grep den i `src/`, og tjek at testens
  udnyttede render-BETINGELSE (ikke bare selectoren) rent faktisk styrer
  elementet.
- **En stabil nøgle i en flade-vagt er kun stabil mod redigeringer ANDRE
  steder** — en NY duplikat med samme (fil, komponent, tag, tekst) indsat
  FØR en kendt urørt makker forskyder hele nummerrækken: den nye, utestede
  knap arver den gamles "kendt"-nummer, og den gamle glider ud som "ny".
  Spørg ved en knap der deler tekst med en søster: kom den FØR søsteren i
  kildeteksten? Og læs en auto-opdaterings-diff linje for linje som en liste
  af ægte nye elementer, ikke kun et antal.
- **"Vist" i jsdom betyder kun "i DOM'en", ikke synligt** — et element i en
  lukket `<details>` tæller som vist, fordi jsdom ikke har layout. Navngiv
  målingen efter det den faktisk kan se, eller skriv begrænsningen ved
  tallet.
- **React committer et helt undertræ som ÉN MutationObserver-record** — en
  observer der ikke selv går børnene igennem ser kun det yderste element.
- **To afkrydsninger med INDLEJREDE prædikater (A ⊃ B) skal være
  radioknapper/en valgliste**, ikke to uafhængige checkbokse; og et nyt
  badge-ordforråd skal beholde det ord, et eksisterende filter allerede
  bruger.
- **Et nyt Vite-mode/`.env.<mode>` skal spores gennem `loadEnv`s fletning**
  (tom prefix = alle vars) og efterprøves for kollision med eksisterende
  build/deploy-trin — en dummy-outDir må aldrig kunne forveksles med den
  rigtige (`firebase.json` peger fortsat på den ægte `dist`).
- **En ny modifier-klasse på en række i en EKSISTERENDE tabel taber mod tabellens
  egne selektorer** (`.grupper__streg td` (0,1,1) mod `.sltab tbody td` (0,1,2)):
  stregen var i DOM og klassen var asserteret i jsdom, men computed border-bottom
  var 1px grå. jsdom har intet layout/cascade — mål `getComputedStyle` med
  Playwright på den ægte CSS, eller skriv selektoren med tabellens klasse foran.
- **Et script, der både henter tider (tip-deadlines) og præsentations-fakta
  (grupper), må ikke lade det sidste blokere det første** — spørg ved en ny
  `throw` i en bygger: kan en redaktørs ændring af et visuelt felt (Q-markør)
  forhindre en kickoff-opdatering midt i turneringen?
- **En bar `<table>` uden wrapper arver mobil-bredde-risiko**, fordi jsdom
  ikke ser ombrydning — og to identiske emoji med forskellig betydning på
  samme skærm løses ikke af en hjælpetekst; svaret er et andet symbol.

## Faste steder og konkrete tal (efterprøv, gæt ikke — ikke udtømmende)

- `MatchElo.jsx` bruger odds for favorit, aldrig rå ratingforskel.
  `outcomeOdds` er FAIR odds af egen Elo, uden vig — "markedets syn" findes
  ikke i dette repo.
- `firestore.rules` er ÉN fil for BEGGE projekter (tip + tour). En rules-test
  på `getDoc` beviser ikke en `getDocs`: en flade der henter en HEL samling
  er en `list`, og hele forespørgslen falder, hvis reglen afviser ét
  dokument i den.
- `kickoff`-feltet er selve tip-vinduet (`request.time < kickoff`) — ingen
  berigelses-kilde må skrive det.
- Sweep-/synk-budgetter er eksplicit afsatte tidsbudgetter pr. spil inden for
  en fælles function-timeout; nyt arbejde i et sweep skal have sit EGET
  budget skrevet ud af helheden og lægges SIDST i løkken, efter
  sikkerhedsnettene — en platform-timeout kan ikke fanges af try/catch, og
  rammer den, mister BÅDE dette og det næste spil i løkken deres alarm.
- Manuelle "kør nu"-callables skal have SAMME timeout i klient og server.
- Manuelle synk-knapper for kampdata bor samlet i spillets Spil-tidsplan-fane
  — det er dér en administrator leder efter dem.
- Liga-medlemskab er ÉN server-side skrivning, spejlet ud til flere felter
  (spillerens `leagueIds`, samme felt på ALLE spillerens bets) — en
  medlemskabsændring har derfor et asynkront vindue, hvor andre flader endnu
  viser den gamle tilstand.
- Global admin har klient-læse-bypass på de fleste samlinger, men ikke
  nødvendigvis alle — tjek den konkrete samling, antag det ikke.
- `strandedMatches` melder en kamp UDEN kickoff som strandet med det samme
  (bevidst) — seed aldrig kampe med `kickoff:null` i et spil med alarmen.

## Påstanden «X er uændret» og valideringsbadges

- **«SL/PL er byte-uændrede» efterprøves ved at RENDERE begge træer og diffe
  HTML**, ikke ved at læse diffen: `git worktree add <tmp> origin/main`, symlink
  `node_modules`, kopiér en midlertidig test ind i begge, skriv `innerHTML` for
  SL-/PL-/bare-fixture til JSON, diff med difflib. Fandt to bevidste sætnings-
  ændringer (rubrik-hjælp «sæsonens bonusspørgsmål», PL «den officielle tabel»)
  som påstanden ikke nævnte. Fjern worktree + testfil bagefter.
- **En klient-validerings-badge («kan IKKE afgøres … bliver aldrig afregnet») må
  kun love det, SERVEREN håndhæver.** `puljeKonfigFejl` blokerer kun, når
  fasen mangler; poolSize≠2·antalKampe og nedSize>0 lader serveren afregne
  alligevel, så rød badge og grøn tør-kørsel står på samme række. Spørg: bruger
  serverens gate SAMME validator som fladens advarsel?
- **En tør-kørsels-knap skal skelne «allerede afregnet» fra «ville blive afregnet»**
  (idempotent kørsel viser samme tekst begge gange), og skrive-svaret
  `{settled:0}` må ikke vises som «N afregnet».
- **Advarsel afledt af et stempel: tæl SKRIVERNE og TILSTANDENE.**
  `puljeAfregnetAt` sættes kun af tabel-synken, ikke af knappen/triggeren, så
  «IKKE afregnet» kan stå lige efter «N afregnet». Og en tekst skrevet til
  skiftet («afsluttes spillet nu …») vises også, når spillet ALLEREDE står dér
  (vælgeren starter på den gemte status) — dér skal den sige vejen tilbage.
- **«Inden for den næste time»:** synk-jobbene har nattehuller (cron i
  functions-platform/index.js) — slå skemaet op, før en ventetekst lover en tid.
