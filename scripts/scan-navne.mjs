// ---------------------------------------------------------------------------
// LÆS-ONLY: navnene i produktion, før det fælles navn låses til serveren.
//
// PR-0 i planen for det fælles navn (users/{uid}.displayName). Scriptet læser
// users og games/*/players, giver dem til den rene scanNavne
// (scripts/lib/scanNavne.mjs) og printer rapporten. Kategorierne og deres
// begrundelse står dér.
//
// Køres to gange: før PR-B udrulles (finder spil-navne, der er lig en
// udenforståendes fælles navn), og efter rules-låsen (finder homoglyffer).
// Fundene forelægges ejeren, som afgør dem enkeltvis (S3). En rettelse er en
// ny opgave med ejerens ja og en tør-kørsel — aldrig noget, dette script gør.
//
// INGEN SKRIVNING OG INGEN E-MAILS. Scriptet skriver ikke ét felt, og
// rapporten printer aldrig en e-mail — kun navne, uid'er, status og
// tidspunkter. Det er ejerens egen drift-log i GitHub Actions.
//
// Exit 2 = fund i (b'), (d), (e) eller (f) → workflowet bliver rødt.
// Exit 1 = scriptet døde (fx mangler SA).
//
// Lokalt: SA=/sti/til/sa.json node scripts/scan-navne.mjs
// Workflow: .github/workflows/scan-navne.yml (kun spil-89af9).
// ---------------------------------------------------------------------------
import { readFileSync } from 'fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { scanNavne, exitKode, formaterRapport } from './lib/scanNavne.mjs';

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

const users = usersSnap.docs.map((d) => ({ ...d.data(), uid: d.ref.path.split('/')[1] }));

// Kun games/{g}/players/{uid} — collectionGroup ser også andre samlinger, der hedder «players».
const spil = new Map(gamesSnap.docs.map((d) => {
  const g = d.ref.path.split('/')[1];
  const navn = d.data()?.name;
  return [g, { id: g, navn: typeof navn === 'string' ? navn : null, players: [] }];
}));
for (const d of playersSnap.docs) {
  const dele = d.ref.path.split('/');
  if (dele.length !== 4 || dele[0] !== 'games' || dele[2] !== 'players') continue;
  if (!spil.has(dele[1])) spil.set(dele[1], { id: dele[1], navn: null, players: [] });
  spil.get(dele[1]).players.push({ ...d.data(), uid: dele[3] });
}

const rapport = scanNavne({ users, spil: [...spil.values()] });
for (const linje of formaterRapport(rapport, sa.project_id)) console.log(linje);

// En forkert sti eller et forkert projekt giver ikke en fejl, men 0 users og exit 0 —
// en grøn kørsel, der intet så.
if (users.length === 0) {
  console.log(`::warning::Scanningen læste 0 users i ${sa.project_id} — forkert projekt? `
    + 'En grøn kørsel uden et eneste dokument har ikke kigget.');
}
process.exit(exitKode(rapport));
