// ---------------------------------------------------------------------------
// LÆS-ONLY: navnene i produktion, før det fælles navn låses til serveren.
//
// PR-0 i planen for det fælles navn (users/{uid}.displayName). Scriptet læser
// users, games/*/players og games/*/leagues, giver dem til den rene scanNavne
// (scripts/lib/scanNavne.mjs) og printer rapporten. Kategorierne og deres
// begrundelse står dér.
//
// Køres to gange: før PR-B udrulles (finder spil-navne, der er lig en
// udenforståendes fælles navn), og efter rules-låsen (finder homoglyffer).
// Fundene forelægges ejeren, som afgør dem enkeltvis (S3). En rettelse er en
// ny opgave med ejerens ja og en tør-kørsel — aldrig noget, dette script gør.
//
// INGEN SKRIVNING OG INGEN E-MAILS. Scriptet skriver ikke ét felt, og
// rapporten printer aldrig en e-mail.
//
// INGEN NAVNE I ACTIONS. Repoet er public, så en run-log kan læses af enhver
// med en GitHub-konto — det er IKKE en privat drift-log. Uden flag printes
// derfor kun uid'er, status, grunde og tidspunkter. `--med-navne` giver den
// fulde rapport med navne og afvises, når scriptet kører i GitHub Actions
// (GITHUB_ACTIONS=true). Det er den ene vagt; formaterRapport er uden navne
// som standard.
//
// Exit 2 = fund i (b'), (d), (e) eller (f) → workflowet bliver rødt.
// Exit 1 = scriptet døde (fx mangler SA, eller --med-navne i Actions).
//
// Lokalt: SA=/sti/til/sa.json node scripts/scan-navne.mjs [--med-navne]
// Workflow: .github/workflows/scan-navne.yml (kun spil-89af9, uden navne).
// ---------------------------------------------------------------------------
import { readFileSync } from 'fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { scanNavne, exitKode, formaterRapport } from './lib/scanNavne.mjs';

const args = process.argv.slice(2);
const ukendte = args.filter((a) => a !== '--med-navne');
if (ukendte.length) {
  console.error(`Ukendt argument: ${ukendte.join(' ')} (kun --med-navne).`);
  process.exit(1);
}
const medNavne = args.includes('--med-navne');
if (medNavne && process.env.GITHUB_ACTIONS === 'true') {
  console.error('--med-navne er afvist i GitHub Actions: run-loggen er offentlig. Kør lokalt.');
  process.exit(1);
}

const saPath = process.env.SA;
if (!saPath) {
  console.error('Mangler SA (sti til service-account).');
  process.exit(1);
}
const sa = JSON.parse(readFileSync(saPath, 'utf8'));
initializeApp({ credential: cert(sa), projectId: sa.project_id });
const db = getFirestore();

const usersSnap = await db.collection('users').get();
const gamesSnap = await db.collection('games').get();
const playersSnap = await db.collectionGroup('players').get();
const leaguesSnap = await db.collectionGroup('leagues').get();

// uid'et tages ALTID fra stien — et uid-felt i dokumentet kan være skrevet af klienten.
const users = usersSnap.docs.map((d) => ({ ...d.data(), uid: d.ref.path.split('/')[1] }));

// Kun games/{g}/<samling>/{id} — collectionGroup ser også andre samlinger med samme navn.
const underSpil = (d, samling) => {
  const dele = d.ref.path.split('/');
  return dele.length === 4 && dele[0] === 'games' && dele[2] === samling ? dele : null;
};
const spil = new Map(gamesSnap.docs.map((d) => {
  const g = d.ref.path.split('/')[1];
  const navn = d.data()?.name;
  return [g, { id: g, navn: typeof navn === 'string' ? navn : null, players: [], ligaer: [] }];
}));
// Et players-dokument i et spil uden games-dokument tæller stadig — ellers tabes (e)/(f) tavst.
const spilFor = (g) => {
  if (!spil.has(g)) spil.set(g, { id: g, navn: null, players: [], ligaer: [] });
  return spil.get(g);
};
for (const d of playersSnap.docs) {
  const dele = underSpil(d, 'players');
  if (dele) spilFor(dele[1]).players.push({ ...d.data(), uid: dele[3] });
}
for (const d of leaguesSnap.docs) {
  const dele = underSpil(d, 'leagues');
  const navn = d.data()?.name;
  if (dele && spil.has(dele[1])) spil.get(dele[1]).ligaer.push({ id: dele[3], navn: typeof navn === 'string' ? navn : null });
}

const rapport = scanNavne({ users, spil: [...spil.values()] });
for (const linje of formaterRapport(rapport, sa.project_id, { medNavne })) console.log(linje);

// En forkert sti eller et forkert projekt giver ikke en fejl, men 0 users og exit 0 —
// en grøn kørsel, der intet så.
if (users.length === 0) {
  console.log(`::warning::Scanningen læste 0 users i ${sa.project_id} — forkert projekt? `
    + 'En grøn kørsel uden et eneste dokument har ikke kigget.');
}
process.exit(exitKode(rapport));
