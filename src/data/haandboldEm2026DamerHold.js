// ---------------------------------------------------------------------------
// Håndbold-EM 2026 (damer) — de 24 hold.
//
// SAMME FORM SOM HERRE-VM 2027 (src/data/haandboldVm2027Hold.js — læs
// kommentaren dér om hvert felt). Kort:
//   name     det danske navn — NØGLEN i spillet (kampe, Elo, odds, holdsider).
//   short    kortkoden på kampkortet (EHF/IOC-koden).
//   hbKode   koden i Wikipedias {{hbw|…}}-skabelon — KILDENS nøgle.
//   ihfNavn  holdets navn, som EHF/IHF skriver det (nødvejen med gemte sider).
//   aliaser  andre kildekoder for samme hold (tom i dag).
//   elo      STARTSTYRKEN, MÅLT af scripts/maal-haandbold-damer.mjs på
//            scripts/haandbold-historik-damer.json med HERRERNES kalibrerede
//            parametre (K og startmetode) — en bevidst antagelse (3/12 2026:
//            turneringen startede samme dag, og en kalibrering for damer var
//            der ikke tid til). Værterne (Tjekkiet, Polen, Rumænien,
//            Slovakiet, Tyrkiet) har +25 lagt oveni, som Tyskland for
//            herrerne (ejeren 3/12 2026). Grækenland har ingen historik →
//            nyStart 1150.
//            ⚠️ DELMÅLING: 7 af 8 turneringer (kvinde-EM 2018-2024, kvinde-VM
//            2019-2023; 519 kampe). Kvinde-VM 2025 mangler — Wikipedia svarede
//            429. Måles færdig ad nødvejen (gemt side, docs/drift.md) og
//            rettes med «Ret holdlisten» (seedTeams). Den levende Elo
//            (recomputeSeasonElo) følger resultaterne fra første kamp.
//   iso2     landeflaget (flag-icons' filnavn) — VISNINGENS nøgle.
//   color, awayColor
//            ring og tema — farver FRA HOLDETS EGET FLAG (testen læser svg'en).
//
// MED VILJE UDELADT: venue, thirdColor, troejer (se herrefilen).
// ---------------------------------------------------------------------------

export const HAANDBOLD_EM2026_DAMER_HOLD = [
  // Gruppe A
  { name: 'Slovenien',      short: 'SLO', hbKode: 'SLO', ihfNavn: 'Slovenia',        aliaser: [], elo: 1448, iso2: 'si', color: '#0000BF', awayColor: '#D50000' },
  { name: 'Island',         short: 'ISL', hbKode: 'ISL', ihfNavn: 'Iceland',         aliaser: [], elo: 1275, iso2: 'is', color: '#003897', awayColor: '#D72828' },
  { name: 'Ungarn',         short: 'HUN', hbKode: 'HUN', ihfNavn: 'Hungary',         aliaser: [], elo: 1768, iso2: 'hu', color: '#D43516', awayColor: '#388D00' },
  { name: 'Montenegro',     short: 'MNE', hbKode: 'MNE', ihfNavn: 'Montenegro',      aliaser: [], elo: 1502, iso2: 'me', color: '#C40308', awayColor: '#D4AF3A' },
  // Gruppe B
  { name: 'Schweiz',        short: 'SUI', hbKode: 'SUI', ihfNavn: 'Switzerland',     aliaser: [], elo: 1226, iso2: 'ch', color: '#FF0000', awayColor: '#FFFFFF' },
  { name: 'Nordmakedonien', short: 'MKD', hbKode: 'MKD', ihfNavn: 'North Macedonia', aliaser: [], elo: 1093, iso2: 'mk', color: '#D20000', awayColor: '#FFE600' },
  { name: 'Norge',          short: 'NOR', hbKode: 'NOR', ihfNavn: 'Norway',          aliaser: [], elo: 2073, iso2: 'no', color: '#ED2939', awayColor: '#002664' },
  { name: 'Rumænien',       short: 'ROU', hbKode: 'ROU', ihfNavn: 'Romania',         aliaser: [], elo: 1467, iso2: 'ro', color: '#00319C', awayColor: '#FFDE00' }, // 1442 + 25 værtsfordel
  // Gruppe C
  { name: 'Tyrkiet',        short: 'TUR', hbKode: 'TUR', ihfNavn: 'Türkiye',         aliaser: [], elo: 1146, iso2: 'tr', color: '#E30A17', awayColor: '#FFFFFF' }, // 1121 + 25 værtsfordel
  { name: 'Grækenland',     short: 'GRE', hbKode: 'GRE', ihfNavn: 'Greece',          aliaser: [], elo: 1150, iso2: 'gr', color: '#0D5EAF', awayColor: '#FFFFFF' }, // ingen historik → nyStart
  { name: 'Danmark',        short: 'DEN', hbKode: 'DEN', ihfNavn: 'Denmark',         aliaser: [], elo: 1939, iso2: 'dk', color: '#C8102E', awayColor: '#FFFFFF' },
  { name: 'Spanien',        short: 'ESP', hbKode: 'ESP', ihfNavn: 'Spain',           aliaser: [], elo: 1360, iso2: 'es', color: '#AA151B', awayColor: '#F1BF00' },
  // Gruppe D
  { name: 'Østrig',         short: 'AUT', hbKode: 'AUT', ihfNavn: 'Austria',         aliaser: [], elo: 1216, iso2: 'at', color: '#C8102E', awayColor: '#FFFFFF' },
  { name: 'Kroatien',       short: 'CRO', hbKode: 'CRO', ihfNavn: 'Croatia',         aliaser: [], elo: 1228, iso2: 'hr', color: '#FF0000', awayColor: '#171796' },
  { name: 'Holland',        short: 'NED', hbKode: 'NED', ihfNavn: 'Netherlands',     aliaser: [], elo: 1635, iso2: 'nl', color: '#21468B', awayColor: '#AE1C28' },
  { name: 'Tjekkiet',       short: 'CZE', hbKode: 'CZE', ihfNavn: 'Czechia',         aliaser: [], elo: 1310, iso2: 'cz', color: '#11457E', awayColor: '#D7141A' }, // 1285 + 25 værtsfordel
  // Gruppe E
  { name: 'Frankrig',       short: 'FRA', hbKode: 'FRA', ihfNavn: 'France',          aliaser: [], elo: 1891, iso2: 'fr', color: '#000091', awayColor: '#E1000F' },
  { name: 'Polen',          short: 'POL', hbKode: 'POL', ihfNavn: 'Poland',          aliaser: [], elo: 1478, iso2: 'pl', color: '#DC143C', awayColor: '#FFFFFF' }, // 1453 + 25 værtsfordel
  { name: 'Færøerne',       short: 'FRO', hbKode: 'FRO', ihfNavn: 'Faroe Islands',   aliaser: [], elo: 1132, iso2: 'fo', color: '#D72828', awayColor: '#003897' },
  { name: 'Ukraine',        short: 'UKR', hbKode: 'UKR', ihfNavn: 'Ukraine',         aliaser: [], elo: 1018, iso2: 'ua', color: '#0057B8', awayColor: '#FFD700' },
  // Gruppe F
  { name: 'Sverige',        short: 'SWE', hbKode: 'SWE', ihfNavn: 'Sweden',          aliaser: [], elo: 1694, iso2: 'se', color: '#FECB00', awayColor: '#005293' },
  { name: 'Tyskland',       short: 'GER', hbKode: 'GER', ihfNavn: 'Germany',         aliaser: [], elo: 1595, iso2: 'de', color: '#FF0000', awayColor: '#FFCC00' },
  { name: 'Slovakiet',      short: 'SVK', hbKode: 'SVK', ihfNavn: 'Slovakia',        aliaser: [], elo: 1109, iso2: 'sk', color: '#0B4EA2', awayColor: '#EE1C25' }, // 1084 + 25 værtsfordel
  { name: 'Serbien',        short: 'SRB', hbKode: 'SRB', ihfNavn: 'Serbia',          aliaser: [], elo: 1140, iso2: 'rs', color: '#C6363C', awayColor: '#0C4076' },
];
