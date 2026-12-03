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
//            kvinde-VM 2019-2025 og kvinde-EM 2018-2024 med HERRERNES
//            kalibrerede parametre (K og startmetode) — en bevidst antagelse
//            (3/12 2026: turneringen startede samme dag, og en kalibrering
//            for damer var der ikke tid til). Værterne (Tjekkiet, Polen,
//            Rumænien, Slovakiet, Tyrkiet) har +25 lagt oveni, som Tyskland
//            for herrerne (ejeren 3/12 2026).
//   iso2     landeflaget (flag-icons' filnavn) — VISNINGENS nøgle.
//   color, awayColor
//            ring og tema — farver FRA HOLDETS EGET FLAG (testen læser svg'en).
//
// MED VILJE UDELADT: venue, thirdColor, troejer (se herrefilen).
// ---------------------------------------------------------------------------

export const HAANDBOLD_EM2026_DAMER_HOLD = [
  // Gruppe A
  { name: 'Slovenien',      short: 'SLO', hbKode: 'SLO', ihfNavn: 'Slovenia',        aliaser: [], elo: 0, iso2: 'si', color: '#0000BF', awayColor: '#D50000' },
  { name: 'Island',         short: 'ISL', hbKode: 'ISL', ihfNavn: 'Iceland',         aliaser: [], elo: 0, iso2: 'is', color: '#003897', awayColor: '#D72828' },
  { name: 'Ungarn',         short: 'HUN', hbKode: 'HUN', ihfNavn: 'Hungary',         aliaser: [], elo: 0, iso2: 'hu', color: '#D43516', awayColor: '#388D00' },
  { name: 'Montenegro',     short: 'MNE', hbKode: 'MNE', ihfNavn: 'Montenegro',      aliaser: [], elo: 0, iso2: 'me', color: '#C40308', awayColor: '#D4AF3A' },
  // Gruppe B
  { name: 'Schweiz',        short: 'SUI', hbKode: 'SUI', ihfNavn: 'Switzerland',     aliaser: [], elo: 0, iso2: 'ch', color: '#FF0000', awayColor: '#FFFFFF' },
  { name: 'Nordmakedonien', short: 'MKD', hbKode: 'MKD', ihfNavn: 'North Macedonia', aliaser: [], elo: 0, iso2: 'mk', color: '#D20000', awayColor: '#FFE600' },
  { name: 'Norge',          short: 'NOR', hbKode: 'NOR', ihfNavn: 'Norway',          aliaser: [], elo: 0, iso2: 'no', color: '#ED2939', awayColor: '#002664' },
  { name: 'Rumænien',       short: 'ROU', hbKode: 'ROU', ihfNavn: 'Romania',         aliaser: [], elo: 0, iso2: 'ro', color: '#00319C', awayColor: '#FFDE00' },
  // Gruppe C
  { name: 'Tyrkiet',        short: 'TUR', hbKode: 'TUR', ihfNavn: 'Türkiye',         aliaser: [], elo: 0, iso2: 'tr', color: '#E30A17', awayColor: '#FFFFFF' },
  { name: 'Grækenland',     short: 'GRE', hbKode: 'GRE', ihfNavn: 'Greece',          aliaser: [], elo: 0, iso2: 'gr', color: '#0D5EAF', awayColor: '#FFFFFF' },
  { name: 'Danmark',        short: 'DEN', hbKode: 'DEN', ihfNavn: 'Denmark',         aliaser: [], elo: 0, iso2: 'dk', color: '#C8102E', awayColor: '#FFFFFF' },
  { name: 'Spanien',        short: 'ESP', hbKode: 'ESP', ihfNavn: 'Spain',           aliaser: [], elo: 0, iso2: 'es', color: '#AA151B', awayColor: '#F1BF00' },
  // Gruppe D
  { name: 'Østrig',         short: 'AUT', hbKode: 'AUT', ihfNavn: 'Austria',         aliaser: [], elo: 0, iso2: 'at', color: '#C8102E', awayColor: '#FFFFFF' },
  { name: 'Kroatien',       short: 'CRO', hbKode: 'CRO', ihfNavn: 'Croatia',         aliaser: [], elo: 0, iso2: 'hr', color: '#FF0000', awayColor: '#171796' },
  { name: 'Holland',        short: 'NED', hbKode: 'NED', ihfNavn: 'Netherlands',     aliaser: [], elo: 0, iso2: 'nl', color: '#21468B', awayColor: '#AE1C28' },
  { name: 'Tjekkiet',       short: 'CZE', hbKode: 'CZE', ihfNavn: 'Czechia',         aliaser: [], elo: 0, iso2: 'cz', color: '#11457E', awayColor: '#D7141A' },
  // Gruppe E
  { name: 'Frankrig',       short: 'FRA', hbKode: 'FRA', ihfNavn: 'France',          aliaser: [], elo: 0, iso2: 'fr', color: '#000091', awayColor: '#E1000F' },
  { name: 'Polen',          short: 'POL', hbKode: 'POL', ihfNavn: 'Poland',          aliaser: [], elo: 0, iso2: 'pl', color: '#DC143C', awayColor: '#FFFFFF' },
  { name: 'Færøerne',       short: 'FRO', hbKode: 'FRO', ihfNavn: 'Faroe Islands',   aliaser: [], elo: 0, iso2: 'fo', color: '#D72828', awayColor: '#003897' },
  { name: 'Ukraine',        short: 'UKR', hbKode: 'UKR', ihfNavn: 'Ukraine',         aliaser: [], elo: 0, iso2: 'ua', color: '#0057B8', awayColor: '#FFD700' },
  // Gruppe F
  { name: 'Sverige',        short: 'SWE', hbKode: 'SWE', ihfNavn: 'Sweden',          aliaser: [], elo: 0, iso2: 'se', color: '#FECB00', awayColor: '#005293' },
  { name: 'Tyskland',       short: 'GER', hbKode: 'GER', ihfNavn: 'Germany',         aliaser: [], elo: 0, iso2: 'de', color: '#FF0000', awayColor: '#FFCC00' },
  { name: 'Slovakiet',      short: 'SVK', hbKode: 'SVK', ihfNavn: 'Slovakia',        aliaser: [], elo: 0, iso2: 'sk', color: '#0B4EA2', awayColor: '#EE1C25' },
  { name: 'Serbien',        short: 'SRB', hbKode: 'SRB', ihfNavn: 'Serbia',          aliaser: [], elo: 0, iso2: 'rs', color: '#C6363C', awayColor: '#0C4076' },
];
