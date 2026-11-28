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
//   3. HELE QUIZZEN med svar, lavet af den SAMME rene funktion som fanen
//      (lavQuiz i src/features/admin/quiz.js) på de data — så hvert svar kan
//      holdes op mod tallene ovenfor.
//
// BRUG (vite-node, fordi quiz.js importerer uden filendelse som resten af src):
//   SPIL_SA=/sti/til/sa.json LIGA=Dreamteam npx vite-node scripts/quiz-tjek.mjs
// ---------------------------------------------------------------------------

import { readFileSync } from 'fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { rankStandings, ligaRanking } from '../src/features/games/gameStandings.js';
import { ligaPointFor, harRundeVektor, vektorStemmer } from '../src/lib/ligaPoint.js';
import { lavQuiz } from '../src/features/admin/quiz.js';

const arg = (navn, std) => {
  const i = process.argv.indexOf(`--${navn}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : std;
};
const LIGA = process.env.LIGA || arg('liga', 'Dreamteam');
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
  const gamle = {};
  for (const d of legacy.docs) {
    const r = d.data();
    if (norm(r.name) !== norm(LIGA)) continue;
    // Samme navne-opslag som QuizTab (medPlatformNavne): platformens navn,
    // når eksporten kender personens uid.
    const profiler = await brugere((r.top || []).map((t) => t.uid).filter(Boolean));
    const top = (r.top || []).map((t) => (profiler[t.uid]?.displayName ? { ...t, name: profiler[t.uid].displayName } : t));
    gamle[r.source] = { ...r, top };
    console.log(`\n— ${r.source} · «${r.name}» (doc ${d.id}, liga ${r.leagueId}) · ${r.memberCount} medlemmer`);
    for (const t of r.top || []) {
      console.log(`   ${t.rank}. ${JSON.stringify(t.name)} — ${t.points}   uid=${t.uid ?? '–'}  platform-navn=${JSON.stringify(profiler[t.uid]?.displayName ?? null)}`);
    }
  }
  const levende = {};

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

      // Tips og kampe, som QuizTab henter dem (ligamedlemmernes tips).
      const bets = [];
      for (let i = 0; i < uids.length; i += 30) {
        const snap = await db.collection('games').doc(g.id).collection('bets').where('uid', 'in', uids.slice(i, i + 30)).get();
        snap.forEach((b) => bets.push({ ...b.data(), id: b.id }));
      }
      const matches = (await db.collection('games').doc(g.id).collection('matches').get()).docs.map((m) => ({ ...m.data(), id: m.id }));
      console.log(`  tips: ${bets.length}   kampe: ${matches.length} (heraf med facit: ${matches.filter((m) => m.result).length})`);
      const slot = g.id.startsWith('superliga') ? 'sl' : g.id.startsWith('pl') ? 'pl' : null;
      if (slot && !levende[slot]) {
        levende[slot] = { rows: rang, bets, matches, startRound: Number.isFinite(liga.startRound) ? liga.startRound : null };
      }
    }
  }

  console.log(`\n${'='.repeat(66)}\nQUIZZEN, SOM FANEN LAVER DEN (lavQuiz)\n${'='.repeat(66)}`);
  const quiz = lavQuiz({ vm: gamle.vm || null, tour: gamle.tour || null, sl: levende.sl || null, pl: levende.pl || null });
  quiz.forEach((runde, ri) => {
    console.log(`\n${runde.titel}  (${runde.spoergsmaal.length} spørgsmål)`);
    runde.spoergsmaal.forEach((q, i) => {
      console.log(`\n  ${ri * 10 + i + 1}. [${q.spil} · ${q.type === 'valg' ? 'MC' : 'åben'}] ${q.tekst}`);
      if (q.valg) console.log(`     valg: ${q.valg.join(' | ')}`);
      console.log(`     SVAR: ${q.svar}`);
    });
  });
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
