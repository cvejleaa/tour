// ---------------------------------------------------------------------------
// scripts/quiz-tjek.mjs — PASSER LIGA-QUIZZENS SVAR MED DATAENE?
//
// LÆS-ONLY. Skriver ikke ét felt. Findes, fordi ejeren fandt to forkerte svar
// i 🧠 Liga-quiz (28/11): «top 5 i begge» manglede vinderen af begge spil, og
// «hvem fører Superligaen» var forkert. Begge kan kun afgøres af de rigtige
// data — derfor printer scriptet præcis det, quizzen bygger på:
//
//   1. legacyLeagueResults for ligaen (VM og Tour): top 5 med navne, som de
//      står i eksporten — og platformens navne på de samme mennesker, så en
//      navneforskel mellem de gamle apps kan ses.
//   2. For Superligaen og PL: ALLE ligaer med navnet, deres startrunde og
//      medlemmer, og ligaens stilling regnet med SAMME moduler som Stilling-
//      fanen (rankStandings → subsetRanking/ligaRanking).
//
// BRUG: SPIL_SA=/sti/til/sa.json node scripts/quiz-tjek.mjs --liga Dreamteam
// ---------------------------------------------------------------------------

import { readFileSync } from 'fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { rankStandings, ligaRanking } from '../src/features/games/gameStandings.js';
import { ligaPointFor, harRundeVektor, vektorStemmer } from '../src/lib/ligaPoint.js';

const arg = (navn, std) => {
  const i = process.argv.indexOf(`--${navn}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : std;
};
const LIGA = arg('liga', 'Dreamteam');
const norm = (s) => String(s || '').trim().toLocaleLowerCase('da');

const saPath = process.env.SPIL_SA;
if (!saPath) { console.error('Mangler SPIL_SA.'); process.exit(1); }
const sa = JSON.parse(readFileSync(saPath, 'utf8'));
initializeApp({ credential: cert(sa), projectId: sa.project_id });
const db = getFirestore();

async function brugere(uids) {
  const ud = {};
  for (let i = 0; i < uids.length; i += 100) {
    const refs = uids.slice(i, i + 100).map((u) => db.collection('users').doc(u));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    for (const s of snaps) if (s.exists) ud[s.id] = s.data();
  }
  return ud;
}

async function main() {
  console.log(`Læst: ${new Date().toISOString()}   Liga: «${LIGA}»`);

  // 1. De gamle spil.
  const legacy = await db.collection('legacyLeagueResults').get();
  console.log(`\n=== legacyLeagueResults (${legacy.size} dokumenter) ===`);
  for (const d of legacy.docs) {
    const r = d.data();
    if (!norm(r.name).includes(norm(LIGA).slice(0, 5))) continue;
    console.log(`\n— ${r.source} · «${r.name}» (doc ${d.id}, liga ${r.leagueId}) · ${r.memberCount} medlemmer`);
    for (const t of r.top || []) console.log(`   ${t.rank}. ${JSON.stringify(t.name)} — ${t.points}`);
  }

  // 2. Spillene.
  const games = await db.collection('games').get();
  console.log('\n=== Spil ===');
  for (const g of games.docs) console.log(`  ${g.id.padEnd(22)} status=${g.data().status}  type=${g.data().type}`);

  for (const g of games.docs) {
    const game = { ...g.data(), id: g.id };
    if (game.type !== 'football' || game.status === 'finished') continue;
    const ligaer = await db.collection('games').doc(g.id).collection('leagues').get();
    const mine = ligaer.docs.filter((l) => norm(l.data().name) === norm(LIGA));
    console.log(`\n=== ${g.id}: ${mine.length} liga(er) med navnet «${LIGA}» (af ${ligaer.size}) ===`);
    for (const l of mine) {
      const liga = { ...l.data(), id: l.id };
      const uids = liga.memberUids || [];
      console.log(`\n— liga ${l.id} · startRound=${liga.startRound ?? '–'} · ${uids.length} medlemmer · status=${liga.status ?? '–'}`);
      const refs = uids.map((u) => db.collection('games').doc(g.id).collection('players').doc(u));
      const snaps = refs.length ? await db.getAll(...refs) : [];
      const players = snaps.filter((s) => s.exists).map((s) => ({ ...s.data(), uid: s.id }));
      const users = await brugere(uids);
      const rows = rankStandings(players, users);
      const rang = ligaRanking(rows, liga, ligaPointFor(game), harRundeVektor, vektorStemmer);
      console.log('  rang  navn                      liga-total  spil-total  klar');
      for (const r of rang) {
        console.log(`  ${String(r.rank ?? '–').padStart(4)}  ${r.name.padEnd(24)}  ${String(r.totalPoints).padStart(10)}  ${String(r.spilTotal ?? r.totalPoints).padStart(10)}  ${r.klar ?? '(ingen startrunde)'}`);
      }
      const uden = uids.filter((u) => !players.some((p) => p.uid === u));
      if (uden.length) console.log(`  medlemmer UDEN players-dokument: ${uden.map((u) => users[u]?.displayName || u).join(', ')}`);
    }
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
