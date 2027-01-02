// ---------------------------------------------------------------------------
// functions/rules.test.js — Tests for Firestore sikkerhedsregler.
//
// KRÆVER Firebase Emulator (firestore):
//   firebase emulators:start --only firestore,auth
//
// Kør med:
//   npm run test:rules
// eller:
//   FIRESTORE_EMULATOR_HOST=localhost:8080 vitest run --config ../vitest.rules.config.js
//
// Disse tests verificerer de kritiske sikkerhedsprincipper fra architecture.md.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
}                                  from '@firebase/rules-unit-testing';
import { readFileSync }            from 'fs';
import { fileURLToPath }           from 'url';
import { dirname, join }           from 'path';
import {
  setDoc, doc, updateDoc, getDoc, getDocs, deleteDoc, collection, collectionGroup, deleteField,
  query, where, orderBy, limit, Timestamp, serverTimestamp,
} from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
const rootDir    = join(__dirname, '..');

// Indlæs Firestore-reglerne.
//
// RULES_FILE peger normalt intetsteds hen. Den findes, så mutationstest kan
// køre mod en KOPI med én betingelse rullet tilbage: skriver man i selve
// firestore.rules, opdager emulatorens fil-vagt ændringen og genindlæser
// reglerne midt i kørslen.
const rules = readFileSync(process.env.RULES_FILE || join(rootDir, 'firestore.rules'), 'utf8');

let testEnv;

// ---------------------------------------------------------------------------
// Setup: initialiser test-environment med emulator
// ---------------------------------------------------------------------------
beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'tour-tip-test',
    firestore: {
      rules,
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || 'localhost',
      port: parseInt(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || '8080'),
    },
  });
});

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  // Ryd alle data mellem tests
  if (testEnv) await testEnv.clearFirestore();
});

// ---------------------------------------------------------------------------
// Hjælpefunktioner
// ---------------------------------------------------------------------------

/** Opret en godkendt bruger med given rolle via admin-context */
async function createUser(uid, role = 'player', status = 'approved') {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('users').doc(uid).set({
      displayName: `Testspiller ${uid}`,
      email:       `${uid}@test.dk`,
      role,
      status,
      totalPoints: 0,
      createdAt:   Timestamp.now(),
    });
  });
}

/** Opret et match via admin-context */
async function createMatch(matchId, kickoffDate) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('matches').doc(matchId).set({
      round:     'group',
      groupName: 'A',
      homeTeam:  'BRA',
      awayTeam:  'ARG',
      kickoff:   Timestamp.fromDate(kickoffDate),
      status:    'scheduled',
      result:    null,
    });
  });
}

/** Opret en etape via admin-context (til stageBets-regeltests) */
async function createStage(stageId, kickoffDate) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('stages').doc(stageId).set({
      season: 2026,
      number: 1,
      kickoff: Timestamp.fromDate(kickoffDate),
      status: 'scheduled',
      result: null,
    });
  });
}

/** Opret et bonusspørgsmål via admin-context */
async function createBonusQuestion(questionId, deadline) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('bonusQuestions').doc(questionId).set({
      type:      'groupWinner',
      label:     'Hvem vinder gruppe A?',
      groupName: 'A',
      deadline:  Timestamp.fromDate(deadline),
      facit:     null,
      options:   ['BRA', 'ARG', 'URU', 'COL'],
    });
  });
}

// ---------------------------------------------------------------------------
// TESTS: users-collection
// ---------------------------------------------------------------------------
describe('users/{uid} — sikkerhedsregler', () => {
  it('godkendt spiller KAN læse en anden spillers profil', async () => {
    await createUser('user1', 'player', 'approved');
    await createUser('user2', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('user1');
    await assertSucceeds(
      getDoc(doc(ctx.firestore(), 'users', 'user2'))
    );
  });

  it('en spiller KAN IKKE ændre sin egen role', async () => {
    await createUser('user1', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('user1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', 'user1'), {
        displayName: 'Nyt navn',
        role:        'owner', // forsøger at opgradere sig selv
      })
    );
  });

  it('en spiller KAN IKKE ændre sin egen status', async () => {
    await createUser('user1', 'player', 'pending');

    const ctx = testEnv.authenticatedContext('user1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', 'user1'), {
        status: 'approved', // forsøger at godkende sig selv
      })
    );
  });

  it('en spiller KAN IKKE ændre sit eget totalPoints (rangliste-snyd)', async () => {
    await createUser('user1', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('user1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', 'user1'), {
        totalPoints: 99999, // forsøger at pumpe sin egen placering
      })
    );
  });

  it('en spiller KAN IKKE oprette sin profil med point-felter', async () => {
    const ctx = testEnv.authenticatedContext('newUser');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'users', 'newUser'), {
        displayName: 'Snyder', email: 'x@test.dk', role: 'player', status: 'pending',
        totalPoints: 99999,
      })
    );
  });

  // Testen ovenfor sender OGSÅ en e-mail, som alene afviser den (creatingWithUserEmail) — den beviser
  // derfor intet om point-felterne: fjernes hele felt-vagten ved oprettelse, er den stadig grøn (Test
  // Manager: create-listen kunne skrumpe til ['uid','id'] med hele suiten grøn). Her er formen præcis
  // signup-formen, plus ÉT server-ejet felt ad gangen — så er det felt-vagten, og intet andet, der afviser.
  it.each([
    ['totalPoints', 99999],
    ['stagePoints', 500],
    ['bonusPoints', 500],
    ['seasons', { 2026: { totalPoints: 1 } }],
    ['previousRank', 1],
    ['points', 500],
  ])('en ny profil KAN IKKE oprettes med %s — ellers signup-formen, så kun felt-vagten afviser', async (felt, vaerdi) => {
    const ctx = testEnv.authenticatedContext('newUser');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'users', 'newUser'), {
        displayName: 'Snyder', role: 'player', status: 'pending', createdAt: Timestamp.now(), [felt]: vaerdi,
      })
    );
  });

  it('en ny bruger KAN oprette sin egen profil (signup-form: ingen e-mail/point)', async () => {
    const ctx = testEnv.authenticatedContext('newUser');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'users', 'newUser'), {
        displayName: 'Ny Spiller', role: 'player', status: 'pending',
        createdAt: Timestamp.now(),
      })
    );
  });

  it('en bruger KAN IKKE lægge sin e-mail på den OFFENTLIGE profil', async () => {
    const ctx = testEnv.authenticatedContext('newUser');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'users', 'newUser'), {
        displayName: 'Ny Spiller', role: 'player', status: 'pending',
        email: 'ny@test.dk',
      })
    );
  });

  it('en bruger KAN IKKE tilføje e-mail til sin profil bagefter', async () => {
    await createUser('user1', 'player', 'approved');
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('user1').firestore(), 'users', 'user1'),
        { email: 'mig@test.dk' })
    );
  });

  it('heller ikke ejeren kan lægge en e-mail på en offentlig profil', async () => {
    await createUser('boss', 'owner', 'approved');
    await createUser('user1', 'player', 'approved');
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('boss').firestore(), 'users', 'user1'),
        { email: 'nogen@test.dk' })
    );
  });

  it('en spiller KAN opdatere sit eget displayName', async () => {
    await createUser('user1', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('user1');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', 'user1'), {
        displayName: 'Nyt fantastisk navn',
      })
    );
  });

  it('displayName SKAL være en streng — et map som navn hvidner alle liga-fællers stilling', async () => {
    await createUser('user1', 'player', 'approved');
    const ctx = testEnv.authenticatedContext('user1');
    // `rankStandings` renderer navnet direkte; et objekt kaster i React, og
    // Stilling- og Pulje-fanen forsvinder for alle, der deler liga med
    // personen. Reglen er vagten, ikke klienten.
    await assertFails(updateDoc(doc(ctx.firestore(), 'users', 'user1'), { displayName: { a: 1 } }));
    await assertFails(updateDoc(doc(ctx.firestore(), 'users', 'user1'), { displayName: 42 }));
    await assertFails(updateDoc(doc(ctx.firestore(), 'users', 'user1'), { displayName: ['x'] }));
    // Kontrol: en streng går stadig igennem, og en opdatering UDEN
    // displayName rammes ikke af vagten.
    await assertSucceeds(updateDoc(doc(ctx.firestore(), 'users', 'user1'), { displayName: 'Anna' }));
    await assertSucceeds(updateDoc(doc(ctx.firestore(), 'users', 'user1'), { avatarEmoji: '🦊' }));
  });

  it('avatarEmoji og favoriteTeam SKAL være strenge eller null — de renderes hos alle liga-fæller', async () => {
    await createUser('user1', 'player', 'approved');
    const fs = testEnv.authenticatedContext('user1').firestore();
    await assertFails(updateDoc(doc(fs, 'users', 'user1'), { avatarEmoji: { a: 1 } }));
    await assertFails(updateDoc(doc(fs, 'users', 'user1'), { favoriteTeam: { toString: null } }));
    await assertFails(updateDoc(doc(fs, 'users', 'user1'), { favoriteTeam: 7 }));
    // null er "intet hold" (ProfilePage skriver team || null) — tilladt.
    await assertSucceeds(updateDoc(doc(fs, 'users', 'user1'), { avatarEmoji: '🦊', favoriteTeam: null }));
    await assertSucceeds(updateDoc(doc(fs, 'users', 'user1'), { favoriteTeam: 'FCK' }));
  });

  it('en profil kan heller ikke OPRETTES med et ikke-streng displayName', async () => {
    const ctx = testEnv.authenticatedContext('nyBruger');
    await assertFails(setDoc(doc(ctx.firestore(), 'users', 'nyBruger'), {
      role: 'player', status: 'pending', displayName: { a: 1 },
    }));
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'users', 'nyBruger'), {
      role: 'player', status: 'pending', displayName: 'Ny',
    }));
  });

  it('en almindelig spiller KAN IKKE godkende en anden bruger', async () => {
    await createUser('player1', 'player', 'approved');
    await createUser('user2', 'player',   'pending');

    const ctx = testEnv.authenticatedContext('player1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', 'user2'), {
        status: 'approved', // spiller har ikke lov
      })
    );
  });

  it('en global admin KAN godkende en anden bruger', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createUser('user2', 'player',       'pending');

    const ctx = testEnv.authenticatedContext('admin1');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', 'user2'), {
        status: 'approved',
      })
    );
  });

  it('en global admin KAN IKKE ændre en brugers rolle (kun ejeren udpeger admins)', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createUser('user2', 'player',       'approved');

    const ctx = testEnv.authenticatedContext('admin1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', 'user2'), {
        role: 'globalAdmin', // kun ejeren må udpege admins
      })
    );
  });

  it('owner KAN godkende en bruger', async () => {
    await createUser('owner1', 'owner',  'approved');
    await createUser('user2',  'player', 'pending');

    const ctx = testEnv.authenticatedContext('owner1');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', 'user2'), {
        status: 'approved',
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: userContacts-collection (privat e-mail)
// ---------------------------------------------------------------------------
describe('userContacts/{uid} — privat e-mail', () => {
  async function seedContact(uid, email) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('userContacts').doc(uid).set({ uid, email: email || `${uid}@test.dk` });
    });
  }

  it('brugeren KAN oprette sin egen kontaktpost', async () => {
    const ctx = testEnv.authenticatedContext('u1');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'userContacts', 'u1'), { uid: 'u1', email: 'u1@test.dk' })
    );
  });

  it('brugeren KAN IKKE oprette en ANDENS kontaktpost', async () => {
    const ctx = testEnv.authenticatedContext('u1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'userContacts', 'u2'), { uid: 'u2', email: 'x@test.dk' })
    );
  });

  it('brugeren KAN IKKE forfalske uid-feltet', async () => {
    const ctx = testEnv.authenticatedContext('u1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'userContacts', 'u1'), { uid: 'u2', email: 'x@test.dk' })
    );
  });

  it('brugeren KAN læse sin egen kontaktpost', async () => {
    await seedContact('u1');
    const ctx = testEnv.authenticatedContext('u1');
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'userContacts', 'u1')));
  });

  it('en anden godkendt spiller KAN IKKE læse ens kontaktpost', async () => {
    await seedContact('u1');
    await createUser('u2', 'player', 'approved');
    const ctx = testEnv.authenticatedContext('u2');
    await assertFails(getDoc(doc(ctx.firestore(), 'userContacts', 'u1')));
  });

  it('en global admin KAN læse kontaktposter', async () => {
    await seedContact('u1');
    await createUser('admin1', 'globalAdmin', 'approved');
    const ctx = testEnv.authenticatedContext('admin1');
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'userContacts', 'u1')));
  });

  it('ingen kan slette en kontaktpost fra klienten', async () => {
    await seedContact('u1');
    const ctx = testEnv.authenticatedContext('u1');
    await assertFails(deleteDoc(doc(ctx.firestore(), 'userContacts', 'u1')));
  });
});

// ---------------------------------------------------------------------------
// TESTS: bets-collection
// ---------------------------------------------------------------------------
describe('bets/{betId} — sikkerhedsregler', () => {
  it('spiller KAN oprette et bet FØR kickoff', async () => {
    const uid      = 'betUser1';
    const matchId  = 'test_match_1';
    const futureKickoff = new Date(Date.now() + 60 * 60 * 1000); // 1 time frem

    await createUser(uid, 'player', 'approved');
    await createMatch(matchId, futureKickoff);

    const ctx   = testEnv.authenticatedContext(uid);
    const betId = `${uid}_${matchId}`;

    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'bets', betId), {
        uid,
        matchId,
        home:      2,
        away:      1,
        advance:   null,
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE oprette et bet EFTER kickoff', async () => {
    const uid      = 'betUser2';
    const matchId  = 'test_match_2';
    const pastKickoff = new Date(Date.now() - 60 * 60 * 1000); // 1 time tilbage

    await createUser(uid, 'player', 'approved');
    await createMatch(matchId, pastKickoff);

    const ctx   = testEnv.authenticatedContext(uid);
    const betId = `${uid}_${matchId}`;

    await assertFails(
      setDoc(doc(ctx.firestore(), 'bets', betId), {
        uid,
        matchId,
        home:      1,
        away:      0,
        advance:   null,
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE skrive points-feltet', async () => {
    const uid      = 'betUser3';
    const matchId  = 'test_match_3';
    const futureKickoff = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid, 'player', 'approved');
    await createMatch(matchId, futureKickoff);

    const ctx   = testEnv.authenticatedContext(uid);
    const betId = `${uid}_${matchId}`;

    await assertFails(
      setDoc(doc(ctx.firestore(), 'bets', betId), {
        uid,
        matchId,
        home:      2,
        away:      1,
        advance:   null,
        points:    5, // forsøger at sætte point manuelt
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE ændre points via update', async () => {
    const uid      = 'betUser4';
    const matchId  = 'test_match_4';
    const futureKickoff = new Date(Date.now() + 2 * 60 * 60 * 1000);

    await createUser(uid, 'player', 'approved');
    await createMatch(matchId, futureKickoff);

    // Opret bet via admin (uden points)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bets').doc(`${uid}_${matchId}`).set({
        uid,
        matchId,
        home:      1,
        away:      0,
        advance:   null,
        updatedAt: Timestamp.now(),
      });
    });

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'bets', `${uid}_${matchId}`), {
        points: 5, // forsøger at manipulere point
      })
    );
  });

  it('spiller KAN IKKE læse andres bets', async () => {
    const uid1     = 'betUser5';
    const uid2     = 'betUser6';
    const matchId  = 'test_match_5';
    const futureKickoff = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid1, 'player', 'approved');
    await createUser(uid2, 'player', 'approved');
    await createMatch(matchId, futureKickoff);

    // Opret bet for uid1 via admin
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bets').doc(`${uid1}_${matchId}`).set({
        uid: uid1, matchId, home: 2, away: 1,
      });
    });

    // uid2 forsøger at læse uid1's bet
    const ctx = testEnv.authenticatedContext(uid2);
    await assertFails(
      getDoc(doc(ctx.firestore(), 'bets', `${uid1}_${matchId}`))
    );
  });

  it('spiller KAN læse andres bets EFTER kickoff', async () => {
    const uid1    = 'betUser7';
    const uid2    = 'betUser8';
    const matchId = 'test_match_6';
    const pastKickoff = new Date(Date.now() - 60 * 60 * 1000);

    await createUser(uid1, 'player', 'approved');
    await createUser(uid2, 'player', 'approved');
    await createMatch(matchId, pastKickoff);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bets').doc(`${uid1}_${matchId}`).set({
        uid: uid1, matchId, home: 2, away: 1,
      });
    });

    // uid2 (godkendt) kan læse uid1's bet efter kickoff
    const ctx = testEnv.authenticatedContext(uid2);
    await assertSucceeds(
      getDoc(doc(ctx.firestore(), 'bets', `${uid1}_${matchId}`))
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: bonusBets-collection
// ---------------------------------------------------------------------------
describe('bonusBets/{betId} — sikkerhedsregler', () => {
  it('spiller KAN oprette bonusbet FØR deadline', async () => {
    const uid        = 'bonusUser1';
    const questionId = 'groupWinner_A';
    const futureDeadline = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid, 'player', 'approved');
    await createBonusQuestion(questionId, futureDeadline);

    const ctx = testEnv.authenticatedContext(uid);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'bonusBets', `${uid}_${questionId}`), {
        uid,
        questionId,
        answer:    'BRA',
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE oprette bonusbet EFTER deadline', async () => {
    const uid        = 'bonusUser2';
    const questionId = 'groupWinner_B';
    const pastDeadline = new Date(Date.now() - 60 * 60 * 1000);

    await createUser(uid, 'player', 'approved');
    await createBonusQuestion(questionId, pastDeadline);

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'bonusBets', `${uid}_${questionId}`), {
        uid,
        questionId,
        answer:    'ARG',
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE skrive points til bonusbet', async () => {
    const uid        = 'bonusUser3';
    const questionId = 'groupWinner_C';
    const futureDeadline = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid, 'player', 'approved');
    await createBonusQuestion(questionId, futureDeadline);

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'bonusBets', `${uid}_${questionId}`), {
        uid,
        questionId,
        answer:    'BRA',
        points:    10, // forsøger at sætte bonus-point
        updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE læse andres bonusbet FØR deadline', async () => {
    const uid1 = 'bonusReader1';
    const uid2 = 'bonusReader2';
    const questionId = 'groupWinner_open';
    const futureDeadline = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid1, 'player', 'approved');
    await createUser(uid2, 'player', 'approved');
    await createBonusQuestion(questionId, futureDeadline);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bonusBets').doc(`${uid1}_${questionId}`).set({
        uid: uid1, questionId, answer: 'BRA',
      });
    });

    const ctx = testEnv.authenticatedContext(uid2);
    await assertFails(
      getDoc(doc(ctx.firestore(), 'bonusBets', `${uid1}_${questionId}`))
    );
  });

  it('spiller KAN læse andres bonusbet EFTER deadline (låst)', async () => {
    const uid1 = 'bonusReader3';
    const uid2 = 'bonusReader4';
    const questionId = 'groupWinner_locked';
    const pastDeadline = new Date(Date.now() - 60 * 60 * 1000);

    await createUser(uid1, 'player', 'approved');
    await createUser(uid2, 'player', 'approved');
    await createBonusQuestion(questionId, pastDeadline);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bonusBets').doc(`${uid1}_${questionId}`).set({
        uid: uid1, questionId, answer: 'BRA',
      });
    });

    const ctx = testEnv.authenticatedContext(uid2);
    await assertSucceeds(
      getDoc(doc(ctx.firestore(), 'bonusBets', `${uid1}_${questionId}`))
    );
  });

  it('admin KAN læse andres bonusbet FØR deadline', async () => {
    const uid1 = 'bonusReader5';
    const adminUid = 'bonusAdmin1';
    const questionId = 'groupWinner_admin';
    const futureDeadline = new Date(Date.now() + 60 * 60 * 1000);

    await createUser(uid1, 'player', 'approved');
    await createUser(adminUid, 'globalAdmin', 'approved');
    await createBonusQuestion(questionId, futureDeadline);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bonusBets').doc(`${uid1}_${questionId}`).set({
        uid: uid1, questionId, answer: 'BRA',
      });
    });

    const ctx = testEnv.authenticatedContext(adminUid);
    await assertSucceeds(
      getDoc(doc(ctx.firestore(), 'bonusBets', `${uid1}_${questionId}`))
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: stageBets-collection (Tour) — id-binding + points-beskyttelse
// ---------------------------------------------------------------------------
describe('stageBets/{betId} — sikkerhedsregler', () => {
  it('spiller KAN oprette et etape-tip med korrekt id (uid_stageId) FØR start', async () => {
    const uid = 'sbUser1';
    const stageId = '2026-stage-1';
    await createUser(uid, 'player', 'approved');
    await createStage(stageId, new Date(Date.now() + 60 * 60 * 1000));

    const ctx = testEnv.authenticatedContext(uid);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'stageBets', `${uid}_${stageId}`), {
        uid, stageId, season: 2026, winnerTeam: 'UAE', updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE oprette et dublet-tip med et andet id (dublet-beskyttelse)', async () => {
    const uid = 'sbUser2';
    const stageId = '2026-stage-1';
    await createUser(uid, 'player', 'approved');
    await createStage(stageId, new Date(Date.now() + 60 * 60 * 1000));

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      // Rigtig uid + stageId, men doc-id følger ikke uid_stageId → afvises.
      setDoc(doc(ctx.firestore(), 'stageBets', `${uid}_${stageId}_dup`), {
        uid, stageId, season: 2026, winnerTeam: 'UAE', updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE oprette et etape-tip EFTER start', async () => {
    const uid = 'sbUser3';
    const stageId = '2026-stage-1';
    await createUser(uid, 'player', 'approved');
    await createStage(stageId, new Date(Date.now() - 60 * 60 * 1000));

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'stageBets', `${uid}_${stageId}`), {
        uid, stageId, season: 2026, winnerTeam: 'UAE', updatedAt: Timestamp.now(),
      })
    );
  });

  it('spiller KAN IKKE skrive points-feltet på et etape-tip', async () => {
    const uid = 'sbUser4';
    const stageId = '2026-stage-1';
    await createUser(uid, 'player', 'approved');
    await createStage(stageId, new Date(Date.now() + 60 * 60 * 1000));

    const ctx = testEnv.authenticatedContext(uid);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'stageBets', `${uid}_${stageId}`), {
        uid, stageId, season: 2026, winnerTeam: 'UAE', points: 15, updatedAt: Timestamp.now(),
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: matches-collection
// ---------------------------------------------------------------------------
describe('matches — sikkerhedsregler', () => {
  it('godkendt spiller KAN læse matches', async () => {
    await createUser('matchReader', 'player', 'approved');
    await createMatch('readable_match', new Date(Date.now() + 3600000));

    const ctx = testEnv.authenticatedContext('matchReader');
    await assertSucceeds(
      getDoc(doc(ctx.firestore(), 'matches', 'readable_match'))
    );
  });

  it('spiller KAN IKKE oprette matches', async () => {
    await createUser('matchCreator', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('matchCreator');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'matches', 'new_match'), {
        round:   'group',
        kickoff: Timestamp.now(),
        status:  'scheduled',
      })
    );
  });

  it('global admin KAN oprette matches', async () => {
    await createUser('adminUser', 'globalAdmin', 'approved');

    const ctx = testEnv.authenticatedContext('adminUser');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'matches', 'admin_created_match'), {
        round:           'group',
        groupName:       'A',
        homeTeam:        'BRA',
        awayTeam:        'ARG',
        kickoff:         Timestamp.fromDate(new Date(Date.now() + 86400000)),
        status:          'scheduled',
        result:          null,
        homePlaceholder: null,
        awayPlaceholder: null,
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: liga-admins (adminUids) — kun global ejer tildeler
// ---------------------------------------------------------------------------
describe('leagues (Tour) — id-felt og navnets type', () => {
  // Samme to huller som på spil-ligaerne, på den ældre collection. Serveren
  // spredte dokumentet oven på id'et i generateLeagueRecaps, så en ejer med
  // `id: '<fremmed>'` fik sin ligas morgenopslag postet på en fremmed ligas
  // væg (Security-fund, emulator-bekræftet).
  it('ejeren KAN IKKE skrive et id-felt eller et ikke-streng navn', async () => {
    await createUser('ejer', 'player', 'approved');
    await createUser('offer', 'player', 'approved');
    await createLeague('TA', 'ejer', ['ejer', 'offer']);
    const fs = testEnv.authenticatedContext('ejer').firestore();
    await assertFails(updateDoc(doc(fs, 'leagues', 'TA'), { id: 'TB' }));
    await assertFails(updateDoc(doc(fs, 'leagues', 'TA'), { name: { toString: null } }));
    await assertFails(updateDoc(doc(fs, 'leagues', 'TA'), { name: 42 }));
    await assertFails(updateDoc(doc(fs, 'leagues', 'TA'), { name: 'Ny', id: 'TB' }));
    // Kontrol: omdøbning går igennem.
    await assertSucceeds(updateDoc(doc(fs, 'leagues', 'TA'), { name: 'Nyt navn' }));
  });

  it('en liga-admin KAN omdøbe, men ikke til et ikke-streng navn', async () => {
    await createUser('ejer', 'player', 'approved');
    await createUser('ladmin', 'player', 'approved');
    await createLeague('TB', 'ejer', ['ejer', 'ladmin']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagues').doc('TB').update({ adminUids: ['ladmin'] });
    });
    const fs = testEnv.authenticatedContext('ladmin').firestore();
    await assertFails(updateDoc(doc(fs, 'leagues', 'TB'), { name: { a: 1 } }));
    await assertSucceeds(updateDoc(doc(fs, 'leagues', 'TB'), { name: 'Admin-navn' }));
  });

  it('en global admin er under samme vagter — den globale ejer er ikke (kan rydde op)', async () => {
    await createUser('ejer', 'player', 'approved');
    await createUser('gadmin', 'globalAdmin', 'approved');
    await createUser('boss', 'owner', 'approved');
    await createLeague('TD', 'ejer', ['ejer']);
    const admin = testEnv.authenticatedContext('gadmin').firestore();
    await assertFails(updateDoc(doc(admin, 'leagues', 'TD'), { id: 'TB' }));
    await assertFails(updateDoc(doc(admin, 'leagues', 'TD'), { name: { a: 1 } }));
    await assertSucceeds(updateDoc(doc(admin, 'leagues', 'TD'), { status: 'approved' }));
    // Ejeren af platformen må skrive, hvad der skal til for at fjerne et
    // allerede landet id-felt — også når dokumentet stadig bærer det.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagues').doc('TD').update({ id: 'gift' });
    });
    const ejer = testEnv.authenticatedContext('ejer').firestore();
    await assertFails(updateDoc(doc(ejer, 'leagues', 'TD'), { name: 'Nyt' }));   // låst, til giften er væk
    const boss = testEnv.authenticatedContext('boss').firestore();
    await assertSucceeds(updateDoc(doc(boss, 'leagues', 'TD'), { id: deleteField() }));
    await assertSucceeds(updateDoc(doc(ejer, 'leagues', 'TD'), { name: 'Nyt' }));  // fri igen
  });

  it('en liga kan ikke OPRETTES uden strengnavn eller med et id-felt', async () => {
    await createUser('ny', 'player', 'approved');
    const fs = testEnv.authenticatedContext('ny').firestore();
    const basis = { ownerUid: 'ny', memberUids: ['ny'], status: 'pending', joinCode: 'X' };
    await assertFails(setDoc(doc(fs, 'leagues', 'TC'), basis));                       // intet navn
    await assertFails(setDoc(doc(fs, 'leagues', 'TC'), { ...basis, name: { a: 1 } }));
    await assertFails(setDoc(doc(fs, 'leagues', 'TC'), { ...basis, name: 'Ok', id: 'TA' }));
    await assertSucceeds(setDoc(doc(fs, 'leagues', 'TC'), { ...basis, name: 'Ok' }));
  });
});

describe('leagues — liga-admins (adminUids)', () => {
  async function seedLeague(id, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagues').doc(id).set({
        name: 'Liga', joinCode: 'ABC123', status: 'approved',
        createdAt: Timestamp.now(), adminUids: [], ...data,
      });
    });
  }

  it('global ejer KAN tildele liga-admin', async () => {
    await createUser('owner1', 'owner', 'approved');
    await createUser('m2', 'player', 'approved');
    await seedLeague('lgA', { ownerUid: 'owner1', memberUids: ['owner1', 'm2'] });

    const ctx = testEnv.authenticatedContext('owner1');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgA'), { adminUids: ['m2'] })
    );
  });

  it('global admin (ikke ejer) KAN IKKE ændre adminUids', async () => {
    await createUser('ma', 'globalAdmin', 'approved');
    await createUser('m2', 'player', 'approved');
    await seedLeague('lgB', { ownerUid: 'someone', memberUids: ['someone', 'm2'] });

    const ctx = testEnv.authenticatedContext('ma');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgB'), { adminUids: ['m2'] })
    );
  });

  it('en liga-admin KAN tilføje medlemmer', async () => {
    await createUser('admin2', 'player', 'approved');
    await seedLeague('lgC', { ownerUid: 'owner9', memberUids: ['owner9', 'admin2'], adminUids: ['admin2'] });

    const ctx = testEnv.authenticatedContext('admin2');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgC'), { memberUids: ['owner9', 'admin2', 'newguy'] })
    );
  });

  it('en liga-admin KAN IKKE ændre status', async () => {
    await createUser('admin2', 'player', 'approved');
    await seedLeague('lgD', { ownerUid: 'owner9', memberUids: ['owner9', 'admin2'], adminUids: ['admin2'] });

    const ctx = testEnv.authenticatedContext('admin2');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgD'), { status: 'rejected' })
    );
  });

  it('en liga-admin KAN IKKE ændre format (kun ejer/global admin styrer scoring)', async () => {
    await createUser('admin2', 'player', 'approved');
    await seedLeague('lgF', { ownerUid: 'owner9', memberUids: ['owner9', 'admin2'], adminUids: ['admin2'], format: 'full' });

    const ctx = testEnv.authenticatedContext('admin2');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgF'), { format: 'bonusOnly' })
    );
  });

  it('et almindeligt medlem KAN IKKE tilføje andre medlemmer', async () => {
    await createUser('plain', 'player', 'approved');
    await seedLeague('lgE', { ownerUid: 'owner9', memberUids: ['owner9', 'plain'], adminUids: [] });

    const ctx = testEnv.authenticatedContext('plain');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgE'), { memberUids: ['owner9', 'plain', 'newguy'] })
    );
  });

  it('en liga-admin KAN IKKE ændre scoring (kun ejer/global admin)', async () => {
    await createUser('admin2', 'player', 'approved');
    await seedLeague('lgG', { ownerUid: 'owner9', memberUids: ['owner9', 'admin2'], adminUids: ['admin2'] });

    const ctx = testEnv.authenticatedContext('admin2');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgG'), { scoring: { group: true, knockout: false, bonus: true, leagueBonus: true, doubleKnockout: false } })
    );
  });

  it('liga-ejeren KAN ændre scoring', async () => {
    await createUser('owner9', 'player', 'approved');
    await seedLeague('lgH', { ownerUid: 'owner9', memberUids: ['owner9'], adminUids: [] });

    const ctx = testEnv.authenticatedContext('owner9');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgH'), { scoring: { group: true, knockout: false, bonus: true, leagueBonus: true, doubleKnockout: false } })
    );
  });

  it('en ikke-medlem KAN IKKE skrive sig ind i en liga (tilmelding sker server-side)', async () => {
    await createUser('joiner', 'player', 'approved');
    await seedLeague('lgJoin', { ownerUid: 'owner9', memberUids: ['owner9', 'other'] });

    const ctx = testEnv.authenticatedContext('joiner');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgJoin'), { memberUids: ['owner9', 'other', 'joiner'] })
    );
  });

  it('en ikke-medlem KAN IKKE læse en fremmed liga (join-kode + medlemsliste)', async () => {
    await createUser('outsider', 'player', 'approved');
    await seedLeague('lgSecret', { ownerUid: 'owner9', memberUids: ['owner9', 'other'] });

    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('outsider').firestore(), 'leagues', 'lgSecret'))
    );
  });

  it('et medlem KAN læse sin egen liga, og admin kan læse alle', async () => {
    await createUser('m9', 'player', 'approved');
    await createUser('adm9', 'globalAdmin', 'approved');
    await seedLeague('lgMine', { ownerUid: 'owner9', memberUids: ['owner9', 'm9'] });

    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('m9').firestore(), 'leagues', 'lgMine')));
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('adm9').firestore(), 'leagues', 'lgMine')));
  });

  it('et medlem KAN forlade ligaen (fjerner KUN sig selv)', async () => {
    await createUser('leaver', 'player', 'approved');
    await seedLeague('lgLeave', { ownerUid: 'owner9', memberUids: ['owner9', 'leaver', 'other'] });

    await assertSucceeds(
      updateDoc(doc(testEnv.authenticatedContext('leaver').firestore(), 'leagues', 'lgLeave'),
        { memberUids: ['owner9', 'other'] })
    );
  });

  it('et medlem KAN IKKE smide andre ud, mens det forlader ligaen', async () => {
    await createUser('attacker', 'player', 'approved');
    await seedLeague('lgWipe', { ownerUid: 'owner9', memberUids: ['owner9', 'attacker', 'other'] });

    const ctx = testEnv.authenticatedContext('attacker');
    // Fjerner sig selv OG 'other' i samme skriv → skal fejle.
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgWipe'), { memberUids: ['owner9'] })
    );
    // Sætter listen til kun sig selv (sletter alle andre) → skal fejle.
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagues', 'lgWipe'), { memberUids: ['attacker'] })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: leagueBonus + leagueBonusAnswers (individuelle liga-bonusspørgsmål)
// ---------------------------------------------------------------------------
describe('leagueBonus / leagueBonusAnswers — sikkerhedsregler', () => {
  async function seedLeague2(id, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagues').doc(id).set({
        name: 'Liga', joinCode: 'AAA111', status: 'approved', createdAt: Timestamp.now(),
        adminUids: [], ...data,
      });
    });
  }
  async function seedQuestion(qid, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueBonus').doc(qid).set({
        type: 'text', label: 'Spørgsmål', facit: null, createdAt: Timestamp.now(), ...data,
      });
    });
  }
  const future = () => Timestamp.fromDate(new Date(Date.now() + 3600000));
  const past = () => Timestamp.fromDate(new Date(Date.now() - 3600000));

  it('en liga-manager KAN oprette et bonusspørgsmål', async () => {
    await createUser('mgr', 'player', 'approved');
    await seedLeague2('lb1', { ownerUid: 'mgr', memberUids: ['mgr'] });
    const ctx = testEnv.authenticatedContext('mgr');
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueBonus', 'q1'), {
      leagueId: 'lb1', createdBy: 'mgr', type: 'text', label: 'Hvem?', facit: null,
      deadline: future(), createdAt: Timestamp.now(),
    }));
  });

  it('et almindeligt medlem KAN IKKE oprette et bonusspørgsmål', async () => {
    await createUser('mgr', 'player', 'approved');
    await createUser('m', 'player', 'approved');
    await seedLeague2('lb2', { ownerUid: 'mgr', memberUids: ['mgr', 'm'] });
    const ctx = testEnv.authenticatedContext('m');
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueBonus', 'q2'), {
      leagueId: 'lb2', createdBy: 'm', type: 'text', label: 'Snyd', facit: null,
      deadline: future(), createdAt: Timestamp.now(),
    }));
  });

  it('et medlem KAN gemme eget svar FØR deadline', async () => {
    await createUser('m', 'player', 'approved');
    await seedLeague2('lb3', { ownerUid: 'x', memberUids: ['x', 'm'] });
    await seedQuestion('q3', { leagueId: 'lb3', createdBy: 'x', deadline: future() });
    const ctx = testEnv.authenticatedContext('m');
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueBonusAnswers', 'q3_m'), {
      questionId: 'q3', leagueId: 'lb3', uid: 'm', answer: 'Messi',
    }));
  });

  it('et medlem KAN IKKE gemme svar EFTER deadline', async () => {
    await createUser('m', 'player', 'approved');
    await seedLeague2('lb4', { ownerUid: 'x', memberUids: ['x', 'm'] });
    await seedQuestion('q4', { leagueId: 'lb4', createdBy: 'x', deadline: past() });
    const ctx = testEnv.authenticatedContext('m');
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueBonusAnswers', 'q4_m'), {
      questionId: 'q4', leagueId: 'lb4', uid: 'm', answer: 'Messi',
    }));
  });

  it('en liga-manager KAN læse et medlems svar FØR deadline', async () => {
    await createUser('mgr', 'player', 'approved');
    await createUser('m', 'player', 'approved');
    await seedLeague2('lb5', { ownerUid: 'mgr', memberUids: ['mgr', 'm'] });
    await seedQuestion('q5', { leagueId: 'lb5', createdBy: 'mgr', deadline: future() });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueBonusAnswers').doc('q5_m').set({
        questionId: 'q5', leagueId: 'lb5', uid: 'm', answer: 'Messi',
      });
    });
    const ctx = testEnv.authenticatedContext('mgr');
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'leagueBonusAnswers', 'q5_m')));
  });

  it('et almindeligt medlem KAN IKKE læse andres svar FØR deadline', async () => {
    await createUser('m', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await seedLeague2('lb6', { ownerUid: 'x', memberUids: ['x', 'm', 'm2'] });
    await seedQuestion('q6', { leagueId: 'lb6', createdBy: 'x', deadline: future() });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueBonusAnswers').doc('q6_m').set({
        questionId: 'q6', leagueId: 'lb6', uid: 'm', answer: 'Messi',
      });
    });
    const ctx = testEnv.authenticatedContext('m2');
    await assertFails(getDoc(doc(ctx.firestore(), 'leagueBonusAnswers', 'q6_m')));
  });
});

// ---------------------------------------------------------------------------
// Hjælpefunktion: opret en liga via admin-context
// ---------------------------------------------------------------------------
async function createLeague(leagueId, ownerUid, memberUids, status = 'approved') {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('leagues').doc(leagueId).set({
      name:       `Liga ${leagueId}`,
      ownerUid,
      joinCode:   'ABC123',
      memberUids,
      status,
      createdAt:  Timestamp.now(),
    });
  });
}

// ---------------------------------------------------------------------------
// TESTS: leagueComments-collection (liga-væg)
// ---------------------------------------------------------------------------
describe('leagueComments/{id} — sikkerhedsregler', () => {
  it('et medlem KAN skrive på sin ligas væg', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('lg1', 'm1', ['m1']);

    const ctx = testEnv.authenticatedContext('m1');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'leagueComments', 'c1'), {
        leagueId: 'lg1', uid: 'm1', displayName: 'M1', text: 'Hej!', createdAt: serverTimestamp(),
      })
    );
  });

  it('et IKKE-medlem KAN IKKE skrive på væggen', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('outsider', 'player', 'approved');
    await createLeague('lg2', 'm1', ['m1']);

    const ctx = testEnv.authenticatedContext('outsider');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'leagueComments', 'c2'), {
        leagueId: 'lg2', uid: 'outsider', displayName: 'O', text: 'snyd', createdAt: serverTimestamp(),
      })
    );
  });

  it('man KAN IKKE skrive en kommentar i en andens navn', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await createLeague('lg3', 'm1', ['m1', 'm2']);

    const ctx = testEnv.authenticatedContext('m2');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'leagueComments', 'c3'), {
        leagueId: 'lg3', uid: 'm1', displayName: 'M1', text: 'falsk', createdAt: serverTimestamp(),
      })
    );
  });

  // Navnet caches på beskeden og renderes råt (LeagueWall) — så 'system' (Tour-
  // Bottens kendetegn, skrives kun af serveren) og typen på navn/emoji er
  // reglens sag. Samme hul som på spil-ligaernes væg (Security-fund).
  it('et medlem KAN IKKE udgive sig for Tour-Botten eller skrive et map som navn/emoji', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('lg3b', 'm1', ['m1']);
    const ctx = testEnv.authenticatedContext('m1');
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3b'), {
      leagueId: 'lg3b', uid: 'm1', displayName: 'Tour-Botten', avatarEmoji: '🤖', system: true,
      text: 'Falsk bot', createdAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3c'), {
      leagueId: 'lg3b', uid: 'm1', displayName: { a: 1 }, text: 'Gift', createdAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3d'), {
      leagueId: 'lg3b', uid: 'm1', displayName: 'M1', avatarEmoji: { a: 1 }, text: 'Gift', createdAt: serverTimestamp(),
    }));
    // Kontrol: klientens præcise form (commentActions) virker stadig.
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3e'), {
      leagueId: 'lg3b', uid: 'm1', displayName: 'M1', avatarEmoji: null, favoriteTeam: null,
      text: 'Hej!', createdAt: serverTimestamp(),
    }));
  });

  it('tekst og tidsstempel på Tour-væggen er typevagtet (map/for lang tekst, map/klient-ur som createdAt)', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('lg3c', 'm1', ['m1']);
    const ctx = testEnv.authenticatedContext('m1');
    const basis = { leagueId: 'lg3c', uid: 'm1', displayName: 'M1', avatarEmoji: null, favoriteTeam: null };
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3f'), { ...basis, text: { a: 1 }, createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3g'), { ...basis, text: 'x'.repeat(1001), createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3h'), { ...basis, text: 'Hej', createdAt: { seconds: { a: 1 } } }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3i'), { ...basis, text: 'Hej', createdAt: Timestamp.now() }));
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3j'), { ...basis, text: 'x'.repeat(1000), createdAt: serverTimestamp() })); // kontrol: loftet
  });

  // Test Manager: favoriteTeam-vagten og 'edited' havde hver ÉN linje i reglen og INGEN test — begge
  // kunne fjernes med hele suiten grøn. Hver assertion afviger fra klientens form i netop ét felt.
  it('et medlem KAN IKKE skrive et map som favoriteTeam eller oprette en besked, der allerede er «redigeret»', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('lg3d', 'm1', ['m1']);
    const ctx = testEnv.authenticatedContext('m1');
    // serverTimestamp(): createdAt SKAL være serverens ur (reglen), så formen er ellers gyldig.
    const form = { leagueId: 'lg3d', uid: 'm1', displayName: 'M1', text: 'Hej', createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3k'), { ...form, favoriteTeam: { a: 1 } }));
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3l'), { ...form, edited: true }));
    // Kontrol: samme form uden de to felter virker — så er det feltet, og intet andet, der afviser.
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3m'), form));
  });

  // Test Manager (d497f71): `text.size() > 0` og `<= 1000` blev tilføjet, men testen ovenfor binder kun toppen —
  // tom tekst (`> 0` → `>= 0`) og en besked på ÉT tegn («k», «👍»; `> 0` → `> 1`) kunne ændres med grøn suite.
  it('Tour-væggens tekst: tom afvises, og én tegn er lovligt', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('lg3e', 'm1', ['m1']);
    const ctx = testEnv.authenticatedContext('m1');
    const basis = {
      leagueId: 'lg3e', uid: 'm1', displayName: 'M1', avatarEmoji: null, favoriteTeam: null, createdAt: serverTimestamp(),
    };
    await assertFails(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3n'), { ...basis, text: '' }));
    await assertSucceeds(setDoc(doc(ctx.firestore(), 'leagueComments', 'c3o'), { ...basis, text: 'k' })); // kontrol: nedre grænse
  });

  it('et medlem KAN læse væggen, en udenforstående KAN IKKE', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await createUser('outsider', 'player', 'approved');
    await createLeague('lg4', 'm1', ['m1', 'm2']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueComments').doc('c4').set({
        leagueId: 'lg4', uid: 'm1', displayName: 'M1', text: 'hemmeligt', createdAt: Timestamp.now(),
      });
    });

    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('m2').firestore(), 'leagueComments', 'c4')));
    await assertFails(getDoc(doc(testEnv.authenticatedContext('outsider').firestore(), 'leagueComments', 'c4')));
  });

  it('forfatteren KAN slette egen kommentar; en anden kan ikke', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await createLeague('lg5', 'm1', ['m1', 'm2']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueComments').doc('c5').set({
        leagueId: 'lg5', uid: 'm2', displayName: 'M2', text: 'slet mig', createdAt: Timestamp.now(),
      });
    });

    // m1 er ikke forfatter, men er ligaens ejer → må slette
    await assertSucceeds(deleteDoc(doc(testEnv.authenticatedContext('m1').firestore(), 'leagueComments', 'c5')));
  });
});

// ---------------------------------------------------------------------------
// TESTS: messages-collection (private 1:1-beskeder)
// ---------------------------------------------------------------------------
describe('messages/{id} — sikkerhedsregler', () => {
  it('en bruger KAN sende en besked til en liga-fælle', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createLeague('lgm', 'a', ['a', 'b']);

    const ctx = testEnv.authenticatedContext('a');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'messages', 'msg1'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        leagueId: 'lgm', text: 'Hej B', createdAt: Timestamp.now(),
      })
    );
  });

  it('man KAN IKKE sende til en man ikke deler liga med', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createLeague('lgsolo', 'a', ['a']); // kun a er medlem

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'msgx'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        leagueId: 'lgsolo', text: 'Hej', createdAt: Timestamp.now(),
      })
    );
  });

  it('man KAN IKKE sende en besked i en andens navn', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'msg2'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'b', to: 'a',
        text: 'falsk', createdAt: Timestamp.now(),
      })
    );
  });

  it('en udenforstående KAN IKKE læse en samtale', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createUser('c', 'player', 'approved');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('messages').doc('msg3').set({
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        text: 'privat', createdAt: Timestamp.now(),
      });
    });

    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('b').firestore(), 'messages', 'msg3')));
    await assertFails(getDoc(doc(testEnv.authenticatedContext('c').firestore(), 'messages', 'msg3')));
  });

  it('afsenderen KAN slette egen besked; modtageren KAN IKKE', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('messages').doc('msg4').set({
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        text: 'slet', createdAt: Timestamp.now(),
      });
    });

    await assertFails(deleteDoc(doc(testEnv.authenticatedContext('b').firestore(), 'messages', 'msg4')));
    await assertSucceeds(deleteDoc(doc(testEnv.authenticatedContext('a').firestore(), 'messages', 'msg4')));
  });

  // -------------------------------------------------------------------------
  // Platformens mini-ligaer: beskeden bærer gameId, og medlemskabet måles på
  // games/{gameId}/leagues/{leagueId} — IKKE top-niveau leagues.
  // -------------------------------------------------------------------------
  async function createGameLeague(gameId, leagueId, memberUids) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc(gameId)
        .collection('leagues').doc(leagueId)
        .set({ name: 'Mini', code: 'KODE12', ownerUid: memberUids[0], memberUids, createdAt: Timestamp.now() });
    });
  }

  it('game-scoped: KAN sende til en mini-liga-fælle (gameId sat)', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createGameLeague('G', 'L', ['a', 'b']);

    const ctx = testEnv.authenticatedContext('a');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'messages', 'gmsg1'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        gameId: 'G', leagueId: 'L', text: 'Hej B', createdAt: Timestamp.now(),
      })
    );
  });

  it('game-scoped: KAN IKKE sende til en, der ikke er i mini-ligaen', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createGameLeague('G', 'Lsolo', ['a']); // kun a er medlem

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'gmsgx'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        gameId: 'G', leagueId: 'Lsolo', text: 'Hej', createdAt: Timestamp.now(),
      })
    );
  });

  it('game-scoped: self-som-to-hullet forbliver lukket (participants[1] ikke medlem)', async () => {
    // from=a, to=a (rammer én selv i de gamle from/to-tjek), men participants
    // rummer en fremmed, som IKKE er i mini-ligaen → skal afvises, ellers
    // kunne den fremmede læse beskeden via participants-læsereglen.
    await createUser('a', 'player', 'approved');
    await createUser('fremmed', 'player', 'approved');
    await createGameLeague('G', 'Lself', ['a']);

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'gself'), {
        participants: ['a', 'fremmed'], conversationId: 'a__fremmed', from: 'a', to: 'a',
        gameId: 'G', leagueId: 'Lself', text: 'snig', createdAt: Timestamp.now(),
      })
    );
  });

  it('game-scoped: gameId TVINGER game-league-grenen — et gyldigt top-niveau-leagueId redder ikke', async () => {
    // a og b deler en TOP-NIVEAU liga 'L', men beskeden sender gameId='G' +
    // leagueId='L', hvor games/G/leagues/L IKKE findes. Fordi gameId er sat,
    // konsulteres top-niveau ALDRIG → get() på det manglende game-league-dok
    // fejler → afvist. Beviser at man ikke kan "låne" et top-niveau-leagueId.
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createLeague('L', 'a', ['a', 'b']); // ægte top-niveau-fællesskab

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'gborrow'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        gameId: 'G', leagueId: 'L', text: 'lån', createdAt: Timestamp.now(),
      })
    );
  });

  it('game-scoped: manglende mini-liga-dokument fejler LUKKET', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    // Ingen createGameLeague — dokumentet findes ikke.

    const ctx = testEnv.authenticatedContext('a');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'messages', 'gmissing'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        gameId: 'Gx', leagueId: 'Lx', text: 'ingen liga', createdAt: Timestamp.now(),
      })
    );
  });

  it('eksplicit gameId=null rammer top-niveau-grenen (beviser != null-vagten)', async () => {
    // En besked, hvor gameId er sat EKSPLICIT til null, skal behandles som en
    // top-niveau-besked (legacy-grenen) — det er præcis, hvad `!= null`-vagten
    // sikrer. Fjernes vagten (bare `'gameId' in data`), ville null tvinge
    // game-league-grenen → get(games/null/leagues/…) → afvist, og denne
    // assertSucceeds ville blive RØD. Klienten skriver aldrig null, men en rå
    // SDK-skrivning kunne, og semantikken skal være bevist.
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createLeague('Ltop', 'a', ['a', 'b']);

    const ctx = testEnv.authenticatedContext('a');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'messages', 'gnull'), {
        participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b',
        gameId: null, leagueId: 'Ltop', text: 'null-gid', createdAt: Timestamp.now(),
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: tipParticipation-collection (skrivebeskyttet for klienter)
// ---------------------------------------------------------------------------
describe('tipParticipation/{matchId} — sikkerhedsregler', () => {
  it('godkendt bruger KAN læse deltagelse', async () => {
    await createUser('p1', 'player', 'approved');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('tipParticipation').doc('match_1').set({
        matchId: 'match_1', uids: ['p1', 'p2'],
      });
    });

    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'tipParticipation', 'match_1')));
  });

  it('en klient KAN IKKE skrive deltagelse (kun server)', async () => {
    await createUser('p1', 'player', 'approved');

    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'tipParticipation', 'match_2'), {
        matchId: 'match_2', uids: ['p1'],
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: reaktioner på liga-kommentarer
// ---------------------------------------------------------------------------
describe('leagueComments — reaktioner', () => {
  async function seedComment(authorUid) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueComments').doc('rc1').set({
        leagueId: 'rlg', uid: authorUid, displayName: 'X', text: 'hej', createdAt: Timestamp.now(),
      });
    });
  }

  it('et medlem KAN reagere (kun reactions-feltet)', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await createLeague('rlg', 'm1', ['m1', 'm2']);
    await seedComment('m1');

    const ctx = testEnv.authenticatedContext('m2');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'leagueComments', 'rc1'), { reactions: { '👍': ['m2'] } })
    );
  });

  it('et medlem KAN IKKE ændre teksten via reaktions-reglen', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('m2', 'player', 'approved');
    await createLeague('rlg', 'm1', ['m1', 'm2']);
    await seedComment('m1');

    const ctx = testEnv.authenticatedContext('m2');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagueComments', 'rc1'), { reactions: { '👍': ['m2'] }, text: 'hacket' })
    );
  });

  it('en udenforstående KAN IKKE reagere', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('outsider', 'player', 'approved');
    await createLeague('rlg', 'm1', ['m1']);
    await seedComment('m1');

    const ctx = testEnv.authenticatedContext('outsider');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'leagueComments', 'rc1'), { reactions: { '👍': ['outsider'] } })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: reaktioner på tips (bets) efter kickoff
// ---------------------------------------------------------------------------
describe('bets — reaktioner efter kickoff', () => {
  async function seedBet(uid, matchId) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('bets').doc(`${uid}_${matchId}`).set({
        uid, matchId, home: 1, away: 0,
      });
    });
  }

  it('en anden bruger KAN reagere EFTER kickoff', async () => {
    await createUser('u1', 'player', 'approved');
    await createUser('u2', 'player', 'approved');
    await createMatch('rb_past', new Date(Date.now() - 3600000));
    await seedBet('u1', 'rb_past');

    const ctx = testEnv.authenticatedContext('u2');
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'bets', 'u1_rb_past'), { reactions: { '🔥': ['u2'] } })
    );
  });

  it('en anden bruger KAN IKKE reagere FØR kickoff', async () => {
    await createUser('u1', 'player', 'approved');
    await createUser('u2', 'player', 'approved');
    await createMatch('rb_future', new Date(Date.now() + 3600000));
    await seedBet('u1', 'rb_future');

    const ctx = testEnv.authenticatedContext('u2');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'bets', 'u1_rb_future'), { reactions: { '🔥': ['u2'] } })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: leagueActivity-collection
// ---------------------------------------------------------------------------
describe('leagueActivity/{id} — sikkerhedsregler', () => {
  it('et medlem KAN logge aktivitet som sig selv', async () => {
    await createUser('m1', 'player', 'approved');
    await createLeague('alg', 'm1', ['m1']);

    const ctx = testEnv.authenticatedContext('m1');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'leagueActivity', 'a1'), {
        leagueId: 'alg', type: 'comment', text: 'skrev noget', actorUid: 'm1', actorName: 'M1', createdAt: Timestamp.now(),
      })
    );
  });

  it('en udenforstående KAN IKKE logge aktivitet', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('outsider', 'player', 'approved');
    await createLeague('alg', 'm1', ['m1']);

    const ctx = testEnv.authenticatedContext('outsider');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'leagueActivity', 'a2'), {
        leagueId: 'alg', type: 'comment', text: 'snyd', actorUid: 'outsider', actorName: 'O', createdAt: Timestamp.now(),
      })
    );
  });

  it('et medlem KAN læse feedet, en udenforstående KAN IKKE', async () => {
    await createUser('m1', 'player', 'approved');
    await createUser('outsider', 'player', 'approved');
    await createLeague('alg', 'm1', ['m1']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('leagueActivity').doc('a3').set({
        leagueId: 'alg', type: 'join', text: 'kom med', actorUid: 'm1', actorName: 'M1', createdAt: Timestamp.now(),
      });
    });

    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('m1').firestore(), 'leagueActivity', 'a3')));
    await assertFails(getDoc(doc(testEnv.authenticatedContext('outsider').firestore(), 'leagueActivity', 'a3')));
  });
});

// ---------------------------------------------------------------------------
// TESTS: emailLog (kun admin-læsning, ingen klient-skrivning)
// ---------------------------------------------------------------------------
describe('emailLog — sikkerhedsregler', () => {
  async function seedLog() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('emailLog').doc('e1').set({
        to: 'a@b.dk', subject: 'Test', type: 'reminder', status: 'sent', createdAt: Timestamp.now(),
      });
    });
  }

  it('en global admin KAN læse mail-loggen', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await seedLog();
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('admin1').firestore(), 'emailLog', 'e1')));
  });

  it('en almindelig spiller KAN IKKE læse mail-loggen', async () => {
    await createUser('p1', 'player', 'approved');
    await seedLog();
    await assertFails(getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'emailLog', 'e1')));
  });

  // Fladen (useEmailLog) er en LIST med orderBy+limit — en getDoc-test kan
  // ikke se, om reglen stadig kan afgøres pr. dokument ("regler er ikke filtre").
  it('list-queryen fra Mail-log-fanen: admin kan, spiller kan ikke', async () => {
    await createUser('admin2', 'globalAdmin', 'approved');
    await createUser('p2', 'player', 'approved');
    await seedLog();
    const q = (fs) => query(collection(fs, 'emailLog'), orderBy('createdAt', 'desc'), limit(50));
    await assertSucceeds(getDocs(q(testEnv.authenticatedContext('admin2').firestore())));
    await assertFails(getDocs(q(testEnv.authenticatedContext('p2').firestore())));
  });

  it('selv en admin KAN IKKE skrive i mail-loggen fra klienten', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    const ctx = testEnv.authenticatedContext('admin1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'emailLog', 'e2'), {
        to: 'x@y.dk', subject: 'Snyd', type: 'reminder', status: 'sent', createdAt: Timestamp.now(),
      })
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: driftlog + driftAlarmer (emailLog-mønstret: kun admin-læsning, ingen
// klient-skrivning — kvittering går gennem callablen, aldrig en skrive-regel)
// ---------------------------------------------------------------------------
describe('driftlog + driftAlarmer — sikkerhedsregler', () => {
  async function seedDrift() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('driftlog').doc('sweep-sl').set({
        type: 'sweep', gameId: 'sl', niveau: 'ok', besked: 'x', koertAt: 1,
      });
      await ctx.firestore().collection('driftAlarmer').doc('a1').set({
        type: 'strandet', gameId: 'sl', kampId: 'r1-a-b', besked: 'x', loestAt: null,
      });
    });
  }

  it('en global admin KAN læse status og alarmer', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await seedDrift();
    const fs = testEnv.authenticatedContext('admin1').firestore();
    await assertSucceeds(getDoc(doc(fs, 'driftlog', 'sweep-sl')));
    await assertSucceeds(getDoc(doc(fs, 'driftAlarmer', 'a1')));
  });

  it('en almindelig spiller KAN IKKE læse nogen af delene', async () => {
    await createUser('p1', 'player', 'approved');
    await seedDrift();
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertFails(getDoc(doc(fs, 'driftlog', 'sweep-sl')));
    await assertFails(getDoc(doc(fs, 'driftAlarmer', 'a1')));
  });

  it('selv en admin KAN IKKE skrive — heller ikke kvittere — fra klienten', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await seedDrift();
    const fs = testEnv.authenticatedContext('admin1').firestore();
    await assertFails(setDoc(doc(fs, 'driftlog', 'sweep-sl'), { niveau: 'ok' }, { merge: true }));
    // Kvittering udenom callablen ville omgå "serveren er eneste autoritet".
    await assertFails(setDoc(doc(fs, 'driftAlarmer', 'a1'), { kvitteretAt: 1 }, { merge: true }));
  });

  // LIST-queries — dét, klienten faktisk gør (useDriftStatus lytter på hele
  // samlingen + en where-query). Skærpes reglen senere med et resource.data-
  // led, bliver getDoc-testene ved med at være grønne, mens fladen står tom —
  // "regler er ikke filtre"-fælden. Derfor testes queryen selv.
  it('list-queries: admin kan, spiller kan ikke — inkl. den præcise loestAt-query', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createUser('p1', 'player', 'approved');
    await seedDrift();
    const adminFs = testEnv.authenticatedContext('admin1').firestore();
    const spillerFs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(getDocs(collection(adminFs, 'driftlog')));
    await assertSucceeds(getDocs(query(collection(adminFs, 'driftAlarmer'), where('loestAt', '==', null))));
    await assertFails(getDocs(collection(spillerFs, 'driftlog')));
    await assertFails(getDocs(query(collection(spillerFs, 'driftAlarmer'), where('loestAt', '==', null))));
  });
});

// ---------------------------------------------------------------------------
// TESTS: games/{gameId} + games/{gameId}/players/{uid} (samlet platform)
// ---------------------------------------------------------------------------

/** Opret et spil via admin-context */
async function createGame(gameId, extra = {}) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('games').doc(gameId).set({
      name: 'Testspil', type: 'football', status: 'open', joinable: true,
      season: '2026', order: 1, createdAt: Timestamp.now(), ...extra,
    });
  });
}

/** Opret et players-medlemskab via admin-context (fx med point) */
async function seedMembership(gameId, uid, extra = {}) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('games').doc(gameId)
      .collection('players').doc(uid)
      .set({ uid, joinedAt: Timestamp.now(), ...extra });
  });
}

describe('games/{gameId} — sikkerhedsregler', () => {
  it('godkendt spiller KAN læse spiloversigten', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026')));
  });

  it('en spiller KAN IKKE oprette et spil', async () => {
    await createUser('p1', 'player', 'approved');
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'nyt'), {
        name: 'Snyd', type: 'football', status: 'open', joinable: true,
      })
    );
  });

  it('global admin KAN oprette et spil', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    const ctx = testEnv.authenticatedContext('admin1');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'games', 'superliga2627'), {
        name: 'Superligaen 2026/27', type: 'football', status: 'open', joinable: true,
        season: '2026-27', order: 3, createdAt: Timestamp.now(),
      })
    );
  });

  it('ingen KAN slette et spil fra klienten', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createGame('vm2026');
    await assertFails(deleteDoc(doc(testEnv.authenticatedContext('admin1').firestore(), 'games', 'vm2026')));
  });

  // Status afgør, om spillet står som afsluttet, om det kan tilmeldes, og om
  // der sendes påmindelser. Admin-fanen skriver feltet direkte fra klienten,
  // så det er reglen — ikke knappen — der skal holde spillerne ude.
  it('en spiller KAN IKKE ændre et spils status', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('tour2026', { status: 'live' });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'tour2026'), {
        status: 'finished',
      })
    );
  });

  it('global admin KAN sætte et spil til afsluttet', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createGame('tour2026', { status: 'live' });
    await assertSucceeds(
      setDoc(
        doc(testEnv.authenticatedContext('admin1').firestore(), 'games', 'tour2026'),
        { status: 'finished' },
        { merge: true },
      )
    );
  });

  it('en spiller KAN IKKE åbne et afsluttet spil igen', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026', { status: 'finished' });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026'), {
        status: 'open', joinable: true,
      })
    );
  });

  // paused (påmindelses-nødstoppet, 🔔 Påmindelser) skrives direkte fra
  // klienten. Games-reglen har ingen affectedKeys-liste — planen for
  // driftssynligheden HVILER på at globalAdmin allerede må skrive feltet, og
  // en påstand om rules skal have kode, ikke en læsning (QC-krav på planen).
  it('global admin KAN sætte påmindelser på pause (paused)', async () => {
    await createUser('admin1', 'globalAdmin', 'approved');
    await createGame('superliga2627', { status: 'live' });
    await assertSucceeds(
      setDoc(
        doc(testEnv.authenticatedContext('admin1').firestore(), 'games', 'superliga2627'),
        { paused: true },
        { merge: true },
      )
    );
  });

  it('en spiller KAN IKKE pause eller genoptage påmindelser', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('superliga2627', { status: 'live', paused: true });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'superliga2627'), {
        paused: false,
      })
    );
  });

  // -------------------------------------------------------------------------
  // teamStyles — admins hold-overrides (farve + visningsnavn pr. holdnavn).
  //
  // Feltet læses af ENHVER godkendt bruger, og klienten abonnerer på hele
  // games-kollektionen: et opblæst spil-dokument skubbes derfor til samtlige
  // brugere ved hvert snapshot. Admin-fladens `maxLength={40}` er
  // browservalidering og kan omgås — reglen er den eneste rigtige vagt.
  // -------------------------------------------------------------------------
  describe('teamStyles', () => {
    const somAdmin = async () => {
      await createUser('admin1', 'globalAdmin', 'approved');
      await createGame('sl2627');
      return doc(testEnv.authenticatedContext('admin1').firestore(), 'games', 'sl2627');
    };

    // KONTROLTESTEN. Uden den ville alle assertFails nedenfor også bestå, hvis
    // reglen afviste ALT — og så beviste de ingenting.
    it('global admin KAN gemme et almindeligt teamStyles', async () => {
      const ref = await somAdmin();
      await assertSucceeds(updateDoc(ref, {
        teamStyles: {
          'FC Nordsjælland': { visningsnavn: 'Nordsjælland', color: '#B80112' },
          'Brøndby IF': { color: '#003DA5' },
        },
      }));
    });

    it('global admin KAN gemme et tomt teamStyles — det er sådan man nulstiller', async () => {
      const ref = await somAdmin();
      await assertSucceeds(updateDoc(ref, { teamStyles: {} }));
    });

    // Skrivninger UDEN feltet må ikke rammes af den nye vagt. Uden den her
    // kunne betingelsen være vendt om og spærre for alt andet på dokumentet.
    it('en skrivning uden teamStyles er upåvirket', async () => {
      const ref = await somAdmin();
      await assertSucceeds(updateDoc(ref, { status: 'live' }));
    });

    it('teamStyles KAN IKKE være en streng i stedet for et map', async () => {
      const ref = await somAdmin();
      await assertFails(updateDoc(ref, { teamStyles: 'hejsa' }));
    });

    it('teamStyles KAN IKKE være en liste', async () => {
      const ref = await somAdmin();
      await assertFails(updateDoc(ref, { teamStyles: [{ visningsnavn: 'X' }] }));
    });

    // Grænsen er 64. To tests om den, så en mutation af selve TALLET bliver
    // rød — ikke kun en mutation, der fjerner tjekket.
    it('teamStyles KAN have 64 hold', async () => {
      const ref = await somAdmin();
      const stort = {};
      for (let i = 0; i < 64; i += 1) stort[`hold${i}`] = { color: '#123456' };
      await assertSucceeds(updateDoc(ref, { teamStyles: stort }));
    });

    it('teamStyles KAN IKKE have 65 hold', async () => {
      const ref = await somAdmin();
      const stort = {};
      for (let i = 0; i < 65; i += 1) stort[`hold${i}`] = { color: '#123456' };
      await assertFails(updateDoc(ref, { teamStyles: stort }));
    });

    // 3 000 ukendte nøgler var det, emulatoren accepterede før vagten — det er
    // vejen til at skubbe et megabyte-dokument ud til alle brugere.
    it('teamStyles KAN IKKE fyldes med tusindvis af ukendte holdnavne', async () => {
      const ref = await somAdmin();
      const stort = {};
      for (let i = 0; i < 3000; i += 1) stort[`spøgelse${i}`] = { color: '#123456' };
      await assertFails(updateDoc(ref, { teamStyles: stort }));
    });

    // Og en spiller kommer stadig ingen vegne — vagten er et TILLÆG til
    // admin-kravet, ikke en erstatning for det.
    it('en spiller KAN IKKE skrive teamStyles, heller ikke et gyldigt et', async () => {
      await createUser('p1', 'player', 'approved');
      await createGame('sl2627');
      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl2627'),
        { teamStyles: { 'Brøndby IF': { visningsnavn: 'Brøndby' } } },
      ));
    });
  });
});

describe('games/{gameId}/players/{uid} — deltagelse', () => {
  it('godkendt bruger KAN tilmelde sig (oprette sit eget medlemskab)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('p1');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p1'), {
        uid: 'p1', joinedAt: serverTimestamp(),
      })
    );
  });

  it('en IKKE-godkendt (pending) bruger KAN IKKE tilmelde sig', async () => {
    await createUser('pend', 'player', 'pending');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('pend');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'pend'), {
        uid: 'pend', joinedAt: serverTimestamp(),
      })
    );
  });

  it('man KAN IKKE tilmelde en ANDEN bruger', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p2'), {
        uid: 'p2', joinedAt: serverTimestamp(),
      })
    );
  });

  it('man KAN IKKE seede sine egne point ved tilmelding', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p1'), {
        uid: 'p1', joinedAt: serverTimestamp(), totalPoints: 999,
      })
    );
  });

  it('man KAN IKKE seede sit liga-medlemskab ved tilmelding', async () => {
    // leagueIds afgør, hvem der ser hvis point i stillingen. Reglen afviste
    // feltet ved create, men suiten beviste det kun ved update — Security
    // fandt hullet, da E2E-fixturen seedede feltet med Admin SDK.
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p1'), {
        uid: 'p1', joinedAt: serverTimestamp(), leagueIds: ['fremmed-liga'],
      })
    );
  });

  it('man KAN IKKE opskrive sine point på et eksisterende medlemskab', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 5 });
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p1'), { totalPoints: 999 })
    );
  });

  it('godkendt spiller KAN læse en LIGAKAMMERATS medlemskab (til stilling)', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { totalPoints: 12, leagueIds: ['L1'] });
    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p2'))
    );
  });

  // --- players/{uid}/detalje/{docId} — spillerens rækker -------------------
  // Underdokumentet har INGEN kickoff-vagt, fordi serveren kun skriver kampe,
  // der er afgjort og begyndt. Adgangen er ren liga-afgrænsning, slået op på
  // players-dokumentet i stedet for en kopi af leagueIds.

  async function seedDetalje(gameId, uid, kampe = { m1: { pick: '1', points: 2.5 } }) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc(gameId)
        .collection('players').doc(uid)
        .collection('detalje').doc('opdeling')
        .set({ uid, kampe });
    });
  }

  it('man KAN læse sin EGEN detalje', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p1');
    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p1', 'detalje', 'opdeling'))
    );
  });

  // Liga-kammerater kan læse — spillerdetaljen findes nu, og adgangen er
  // nøjagtig den samme kreds, som stillingen i forvejen viser.
  it('man KAN læse en LIGAKAMMERATS detalje', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p2');
    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  it('man KAN IKKE læse detaljen for en man IKKE deler liga med', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { leagueIds: ['L2'] });
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  // myLeagueIds() rammer sin exists()-gren, når læseren slet ikke deltager i
  // spillet. Opfører sig korrekt i dag, men intet vogtede det.
  it('man KAN IKKE læse en andens detalje uden selv at deltage i spillet', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p2', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  it('en IKKE-godkendt bruger KAN IKKE læse en ligakammerats detalje', async () => {
    await createUser('pend', 'player', 'pending');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'pend', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('pend').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  // Standardværdien i `.get('leagueIds', [])` er den, der gør reglen lukket,
  // når feltet slet ikke findes — og et players-dokument UDEN leagueIds er
  // ikke hypotetisk: puljeafregningen skriver { bonusPoints } med merge på
  // spillere, der ikke har et dokument i forvejen. Sættes standarden til noget
  // sandt, åbner detaljen for enhver godkendt bruger, og hele den øvrige suite
  // bliver stående grøn.
  it('man KAN IKKE læse detaljen for en spiller UDEN leagueIds-felt', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2');
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  // Forlader man ligaen, ryger leagueIds af players-dokumentet, og adgangen
  // skal falde bort MED DET SAMME. `[].hasAny([...])` er den gren, der sikrer
  // det — og den var utestet, selv om reglens kommentar lover netop dette.
  it('man KAN IKKE læse detaljen for en, der har FORLADT ligaen', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { leagueIds: [] });
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  // Og forlader LÆSEREN sin sidste liga, mister han adgangen til alle andres.
  it('en uden ligaer KAN IKKE læse en andens detalje', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: [] });
    await seedMembership('vm2026', 'p2', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p2');
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p2', 'detalje', 'opdeling'))
    );
  });

  // Klienten må ALDRIG lave en collectionGroup-query over detalje: reglen
  // slår kampen op pr. dokument, og loftet på 10 opslag rammer efter få
  // dokumenter — hvorefter HELE forespørgslen afvises, ikke bare de
  // dokumenter man ikke må se. Kommentaren i useSpillerOpdeling bygger på, at
  // reglen afviser den; her er beviset.
  it('en collectionGroup-query over detalje afvises', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedDetalje('vm2026', 'p1');
    await assertFails(
      getDocs(collectionGroup(testEnv.authenticatedContext('p1').firestore(), 'detalje'))
    );
  });

  // Rækkerne er afledt af bets og facit. Kunne man skrive dem, kunne man vise
  // sig selv med point, man ikke har fået — også sine egne.
  it('INGEN klient kan skrive i detaljen — heller ikke sin egen', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await assertFails(
      setDoc(doc(testEnv.authenticatedContext('p1').firestore(),
        'games', 'vm2026', 'players', 'p1', 'detalje', 'opdeling'),
      { uid: 'p1', kampe: { m1: { pick: '1', points: 999 } } })
    );
  });

  it('man KAN IKKE seede sin egen opdeling ved tilmelding', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    const ctx = testEnv.authenticatedContext('p1');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'games', 'vm2026', 'players', 'p1'), {
        uid: 'p1', joinedAt: serverTimestamp(), opdeling: { p1x2: 999, chance: 0, combi: 0, pulje: 0 },
      })
    );
  });

  it('man KAN IKKE skrive opdeling på et eksisterende medlemskab', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 5 });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1'),
        { opdeling: { p1x2: 999, chance: 0, combi: 0, pulje: 0 } })
    );
  });

  it('godkendt spiller KAN IKKE læse point for en man IKKE deler liga med', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await seedMembership('vm2026', 'p2', { totalPoints: 12, leagueIds: ['L2'] });
    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p2'))
    );
  });

  it('uden liga kan man kun se sig selv', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1');
    await seedMembership('vm2026', 'p2', { totalPoints: 12 });
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(getDoc(doc(fs, 'games', 'vm2026', 'players', 'p1')));
    await assertFails(getDoc(doc(fs, 'games', 'vm2026', 'players', 'p2')));
  });

  it('admin KAN læse alle medlemskaber', async () => {
    await createUser('adm', 'globalAdmin', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p2', { totalPoints: 12, leagueIds: ['L2'] });
    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('adm').firestore(), 'games', 'vm2026', 'players', 'p2'))
    );
  });

  it('man KAN IKKE selv skrive leagueIds (serveren ejer feltet)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { leagueIds: ['L1'] });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1'),
        { leagueIds: ['L1', 'L2'] })
    );
  });

  it('man KAN forlade et spil uden point (slette eget friskt medlemskab)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1');
    await assertSucceeds(
      deleteDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1'))
    );
  });

  // Arkiv-modellen (forladSpil): serveren sætter `forladt: true`, og spilleren
  // fjerner det selv, når hun vender tilbage — uden at røre point-felterne.
  it('man KAN selv fjerne sit forladt-flag (vende tilbage) — pointene forbliver serverens', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 8, forladt: true });
    const ref = doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1');
    await assertSucceeds(updateDoc(ref, { forladt: deleteField(), forladtAt: deleteField(), joinedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { forladt: deleteField(), totalPoints: 0 }));
  });

  it('man KAN IKKE selv SÆTTE forladt — hverken med update, merge eller ved tilmelding', async () => {
    // Ellers kunne hun skjule sig for rang-snapshot og opsamling, mens hun
    // stadig stod i ligastillingen: alle andres rang-pile blev falske.
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 8 });
    const ref = doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1');
    await assertFails(updateDoc(ref, { forladt: true }));
    await assertFails(updateDoc(ref, { forladt: true, forladtAt: Timestamp.now() }));
    await assertFails(setDoc(ref, { forladt: true }, { merge: true }));
    // Positiv kontrol: en anden opdatering af eget dokument går stadig igennem.
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF' }));
    // Ved tilmelding: flaget må ikke fødes med.
    await createUser('p2', 'player', 'approved');
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p2').firestore(), 'games', 'vm2026', 'players', 'p2'),
      { uid: 'p2', joinedAt: serverTimestamp(), forladt: true }));
  });

  it('man KAN IKKE selv SÆTTE eller FJERNE slettet — adminDeleteUsers arkiv-mærke er serverens', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 8 });
    const ref = doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1');
    await assertFails(updateDoc(ref, { slettet: true }));
    await assertFails(setDoc(ref, { slettet: true }, { merge: true }));
    // Positiv kontrol: en anden opdatering af eget dokument går stadig igennem.
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF' }));
    // Er hun arkiveret som slettet, kan mærket ikke fjernes — heller ikke sammen
    // med forladt, som «vend tilbage» ellers må fjerne.
    await seedMembership('vm2026', 'p1', { totalPoints: 8, forladt: true, slettet: true });
    await assertFails(updateDoc(ref, { slettet: deleteField() }));
    await assertFails(updateDoc(ref, { forladt: deleteField(), forladtAt: deleteField(), slettet: deleteField() }));
    // Ved tilmelding: mærket må ikke fødes med.
    await createUser('p2', 'player', 'approved');
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p2').firestore(), 'games', 'vm2026', 'players', 'p2'),
      { uid: 'p2', joinedAt: serverTimestamp(), slettet: true }));
  });

  it('joinedAt er serverens ur — en spiller kan hverken tilmelde sig eller flytte sin dato bagud (Security)', async () => {
    // Admins dublet-tidslinje viser, hvem der kom først. Kunne spilleren selv
    // skrive datoen, kunne hun stå som den første og få offerets spil-navn
    // nulstillet. joinGame og indløsningen skriver serverTimestamp().
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    const fs1 = testEnv.authenticatedContext('p1').firestore();
    const tidlig = Timestamp.fromMillis(Date.UTC(2020, 0, 1));
    await assertFails(setDoc(doc(fs1, 'games', 'vm2026', 'players', 'p1'), { uid: 'p1', joinedAt: tidlig }));
    // Positiv kontrol: serverens ur går — og uden joinedAt går det også.
    await assertSucceeds(setDoc(doc(fs1, 'games', 'vm2026', 'players', 'p1'), { uid: 'p1', joinedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(testEnv.authenticatedContext('p2').firestore(), 'games', 'vm2026', 'players', 'p2'), { uid: 'p2' }));
    // Update: datoen kan ikke flyttes — hverken bagud eller fjernes — men
    // gen-tilmeldingen (joinGame) sætter den til NU, og andre felter må ændres.
    await seedMembership('vm2026', 'p1', { totalPoints: 0 });
    const ref = doc(fs1, 'games', 'vm2026', 'players', 'p1');
    await assertFails(updateDoc(ref, { joinedAt: tidlig }));
    await assertFails(updateDoc(ref, { joinedAt: deleteField() }));
    await assertFails(setDoc(ref, { joinedAt: tidlig }, { merge: true }));
    await assertSucceeds(updateDoc(ref, { joinedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF' }));
  });

  it('navneForsoeg/{uid} (forsøgsloftet for navne-callablerne) er lukket for alle klienter — også ens egen tæller', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('adm', 'globalAdmin', 'approved');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('navneForsoeg/p1').set({ start: 1, antal: 10 });
    });
    const fs1 = testEnv.authenticatedContext('p1').firestore();
    await assertFails(getDoc(doc(fs1, 'navneForsoeg', 'p1')));
    await assertFails(setDoc(doc(fs1, 'navneForsoeg', 'p1'), { start: 1, antal: 0 }));
    await assertFails(updateDoc(doc(fs1, 'navneForsoeg', 'p1'), { antal: 0 }));
    await assertFails(deleteDoc(doc(fs1, 'navneForsoeg', 'p1')));
    await assertFails(setDoc(doc(testEnv.authenticatedContext('ny').firestore(), 'navneForsoeg', 'ny'), { start: 1, antal: 0 }));
    await assertFails(getDoc(doc(testEnv.authenticatedContext('adm').firestore(), 'navneForsoeg', 'p1')));
  });

  it('man KAN IKKE røre en ANDENS forladt-flag', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p2', { forladt: true });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p2'), { forladt: deleteField() })
    );
  });

  it('man KAN IKKE forlade et spil hvor man HAR fået point (placering ville gå tabt)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('vm2026');
    await seedMembership('vm2026', 'p1', { totalPoints: 8 });
    await assertFails(
      deleteDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'vm2026', 'players', 'p1'))
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: games/{gameId}/matches + games/{gameId}/bets (Fase B — spil-scoped)
// ---------------------------------------------------------------------------

/** Opret en kamp i et spil via admin-context. */
async function createGameMatch(gameId, matchId, kickoffDate) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('games').doc(gameId)
      .collection('matches').doc(matchId)
      .set({ home: 'VIB', away: 'ODE', kickoff: Timestamp.fromDate(kickoffDate), status: 'scheduled', result: null });
  });
}

describe('games/{gameId}/matches — sikkerhedsregler', () => {
  it('godkendt spiller KAN læse kampe', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await createGameMatch('sl', 'm1', new Date(Date.now() + 3600e3));
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'matches', 'm1')));
  });
  it('en spiller KAN IKKE oprette en kamp', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'matches', 'm2'),
      { home: 'A', away: 'B', kickoff: Timestamp.fromDate(new Date(Date.now() + 3600e3)), status: 'scheduled' }));
  });
  it('global admin KAN oprette en kamp', async () => {
    await createUser('a1', 'globalAdmin', 'approved');
    await createGame('sl');
    await assertSucceeds(setDoc(doc(testEnv.authenticatedContext('a1').firestore(), 'games', 'sl', 'matches', 'm3'),
      { home: 'A', away: 'B', kickoff: Timestamp.fromDate(new Date(Date.now() + 3600e3)), status: 'scheduled', result: null }));
  });
});

describe('games/{gameId}/bets — sikkerhedsregler', () => {
  const future = () => new Date(Date.now() + 3600e3);
  const past = () => new Date(Date.now() - 3600e3);

  it('deltager KAN tippe før kickoff (eget uid, ingen points)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', future());
    await assertSucceeds(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', homeScore: 2, awayScore: 1 }));
  });
  it('en FORLADT deltager KAN IKKE tippe — dokumentet findes, men er et arkiv', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1', { forladt: true, totalPoints: 12 });
    await createGameMatch('sl', 'm1', future());
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', homeScore: 2, awayScore: 1 }));
  });
  it('en FORLADT deltager KAN IKKE ændre et tip, hun havde liggende', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'bets', 'p1_m1'), { uid: 'p1', matchId: 'm1', pick: '1' }));
    await seedMembership('sl', 'p1', { forladt: true });
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'bets', 'p1_m1'), { pick: 'X' }));
  });
  it('KAN IKKE lave et dublet-tip på samme kamp (doc-id skal være uid_matchId)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    // Det rigtige id går igennem...
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1' }));
    // ...men et ekstra dokument på SAMME kamp må ikke kunne oprettes; ellers
    // kunne man tippe 1, X og 2 og få point for dem alle.
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'bets', 'p1_m1_dup'),
      { uid: 'p1', matchId: 'm1', pick: 'X' }));
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'bets', 'vilkaarligt'),
      { uid: 'p1', matchId: 'm1', pick: '2' }));
  });

  // ── Hvem må se ANDRES tips? ────────────────────────────────────────────────
  // Efter kickoff, og kun hvis man deler mindst én liga. Afgrænsningen bygger
  // på leagueIds PÅ tippet — reglen skal kunne afgøres ud fra dokumentet alene.

  /** Læg et tip ind uden om reglerne (som en anden spiller ville have gjort). */
  async function seedBet(gameId, uid, matchId, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc(gameId)
        .collection('bets').doc(`${uid}_${matchId}`)
        .set({ uid, matchId, pick: '1', ...data });
    });
  }

  it('KAN læse en liga-kammerats tip EFTER kickoff', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-mate');
    await seedMembership('sl-mate', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-mate', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-mate', 'm1', past());
    await seedBet('sl-mate', 'p2', 'm1', { leagueIds: ['liga-a'] });
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-mate', 'bets', 'p2_m1')));
  });

  it('KAN IKKE læse en liga-kammerats tip FØR kickoff', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-pre');
    await seedMembership('sl-pre', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-pre', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-pre', 'm1', future());
    await seedBet('sl-pre', 'p2', 'm1', { leagueIds: ['liga-a'] });
    await assertFails(getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-pre', 'bets', 'p2_m1')));
  });

  it('KAN IKKE læse tip fra en UDEN FOR mine ligaer — heller ikke efter kickoff', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p3', 'player', 'approved');
    await createGame('sl-outside');
    await seedMembership('sl-outside', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-outside', 'p3', { leagueIds: ['liga-b'] });
    await createGameMatch('sl-outside', 'm1', past());
    await seedBet('sl-outside', 'p3', 'm1', { leagueIds: ['liga-b'] });
    await assertFails(getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-outside', 'bets', 'p3_m1')));
  });

  it('KAN IKKE læse tip uden leagueIds (fx skrevet før feltet fandtes)', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-nofield');
    await seedMembership('sl-nofield', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-nofield', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-nofield', 'm1', past());
    await seedBet('sl-nofield', 'p2', 'm1'); // ingen leagueIds
    await assertFails(getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-nofield', 'bets', 'p2_m1')));
  });

  it('KAN altid læse sit EGET tip — også før kickoff og uden ligaer', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl-own');
    await seedMembership('sl-own', 'p1');
    await createGameMatch('sl-own', 'm1', future());
    await seedBet('sl-own', 'p1', 'm1');
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-own', 'bets', 'p1_m1')));
  });

  it('KAN IKKE skrive en FREMMED ligas id på sit tip', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl-foreign');
    await seedMembership('sl-foreign', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-foreign', 'm1', future());
    // liga-b er ikke min — det ville invitere mig ind i deres visning.
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-foreign', 'bets', 'p1_m1'),
    { uid: 'p1', matchId: 'm1', pick: '1', leagueIds: ['liga-a', 'liga-b'] }));
    // Egne ligaer går igennem.
    await assertSucceeds(setDoc(doc(testEnv.authenticatedContext('p1').firestore(),
      'games', 'sl-foreign', 'bets', 'p1_m1'),
    { uid: 'p1', matchId: 'm1', pick: '1', leagueIds: ['liga-a'] }));
  });

  // ── Tippet må ikke kunne pege et andet sted hen ────────────────────────────
  // uid_matchId-bindingen håndhæves kun ved create. Uden uforanderlige uid og
  // matchId kunne man rette sit EGET tip om bagefter.

  it('KAN IKKE skifte uid på sit tip (opdigtet tip i en andens navn)', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-immuid');
    await seedMembership('sl-immuid', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-immuid', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-immuid', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-immuid', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', leagueIds: ['liga-a'] }));
    // Doc-id'et er stadig p1_m1, så p2's eget tip ville bestå — men serveren
    // summerer på uid, så forfalskningen ville tælle i p2's total.
    await assertFails(updateDoc(doc(fs, 'games', 'sl-immuid', 'bets', 'p1_m1'),
      { uid: 'p2', pick: '2' }));
  });

  it('KAN IKKE flytte sit tip til en anden kamp (tip efter kickoff + dublet)', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl-immmatch');
    await seedMembership('sl-immmatch', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-immmatch', 'senere', future());
    await createGameMatch('sl-immmatch', 'igang', past());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-immmatch', 'bets', 'p1_senere'),
      { uid: 'p1', matchId: 'senere', pick: '1', leagueIds: ['liga-a'] }));
    // Kickoff-tjekket slår op på det GAMLE matchId, så uden vagten ville dette
    // være et tip på en kamp, der allerede er i gang.
    await assertFails(updateDoc(doc(fs, 'games', 'sl-immmatch', 'bets', 'p1_senere'),
      { matchId: 'igang', pick: '2' }));
  });

  it('KAN stadig rette sit VALG før kickoff — med chancen uændret', async () => {
    // VENDT BEVIDST. Testen hed før "…og sin Chancen-indsats" og asserterede,
    // at en direkte 0 → 3 på chanceStake LYKKEDES. Den forsvarede dermed
    // præcis det hul, serveren nu lukker: reglen "én ⚡ pr. runde" er en
    // forespørgsel, som rules ikke kan køre, så feltet må ikke kunne skrives
    // herfra. Havde vi ikke vendt den bevidst, ville den være blevet rød ved
    // regelændringen — og den nemme "rettelse" ville have været at løsne
    // reglen igen.
    //
    // At rette sit 1X2-valg skal stadig kunne lade sig gøre, og det er ikke
    // en selvfølge: en keys()-baseret regel ville have afvist enhver
    // opdatering af et tip, der HAR en chance. Derfor diff.
    await createUser('p1', 'player', 'approved');
    await createGame('sl-edit');
    await seedMembership('sl-edit', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-edit', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-edit', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceStake: 0, leagueIds: ['liga-a'] }));
    // Klienten skriver med merge og sender uid/matchId med uændret — det skal
    // stadig gå igennem, så længe chancen ikke røres.
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-edit', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: 'X', chanceStake: 0, leagueIds: ['liga-a'] },
      { merge: true }));
    // OG uden at sende feltet med overhovedet — det er dét, den nye klient gør.
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-edit', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '2', leagueIds: ['liga-a'] }, { merge: true }));
  });

  it('AFVISER en direkte skrivning af hvert enkelt chance-felt', async () => {
    // Hvert felt for sig. En samlet assertion ville lade to af tre regler
    // være udækkede — samme fælde som i rolle-vagtens it.each.
    await createUser('p1', 'player', 'approved');
    await createGame('sl-chance');
    await seedMembership('sl-chance', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-chance', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-chance', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceStake: 0, leagueIds: ['liga-a'] }));

    for (const felt of [
      { chanceStake: 3 },
      { chanceSatAt: 1234567890 },
      { chanceFlytninger: 1 },
    ]) {
      await assertFails(updateDoc(doc(fs, 'games', 'sl-chance', 'bets', 'p1_m1'), felt));
    }
  });

  it('afviser et NYT tip, der fødes med en chance', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl-ny');
    await seedMembership('sl-ny', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-ny', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertFails(setDoc(doc(fs, 'games', 'sl-ny', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceStake: 3, leagueIds: ['liga-a'] }));
    // Revisionsfelterne skal være HELT fraværende ved oprettelsen: ved update
    // er de frosne, så en forfalskning her ville stå permanent.
    await assertFails(setDoc(doc(fs, 'games', 'sl-ny', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceSatAt: 1, leagueIds: ['liga-a'] }));
    await assertFails(setDoc(doc(fs, 'games', 'sl-ny', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceFlytninger: 9, leagueIds: ['liga-a'] }));
  });

  it('LADER en gammel fane afgive sit første tip med chanceStake: 0', async () => {
    // Faner overlever et deploy. En fane fra før denne regel sender
    // `chanceStake: 0` med hvert 1X2-valg. Krævede create fravær frem for
    // "fraværende eller 0", kunne den slet ikke tippe — og fejlbeskeden ville
    // sige "deadline passeret eller ingen adgang" på en åben kamp.
    await createUser('p1', 'player', 'approved');
    await createGame('sl-gammel');
    await seedMembership('sl-gammel', 'p1', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-gammel', 'm1', future());
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl-gammel', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', pick: '1', chanceStake: 0, leagueIds: ['liga-a'] }));
  });

  // ── Selve FORESPØRGSLEN, ikke bare enkeltdokumenter ────────────────────────
  // Alle øvrige regel-tests bruger getDoc. Men det er list-forespørgslen, der
  // afgør, om funktionen virker: kan reglen ikke afgøres for hvert dokument,
  // afvises HELE forespørgslen — ikke bare de dokumenter, man ikke må se.

  it('klientens forespørgsel (matchId + array-contains-any) lykkes', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-q-ok');
    await seedMembership('sl-q-ok', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-q-ok', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-q-ok', 'm1', past());
    await seedBet('sl-q-ok', 'p2', 'm1', { leagueIds: ['liga-a'] });
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(getDocs(query(
      collection(fs, 'games', 'sl-q-ok', 'bets'),
      where('matchId', '==', 'm1'),
      where('leagueIds', 'array-contains-any', ['liga-a']),
    )));
  });

  it('samme forespørgsel UDEN liga-filteret afvises helt', async () => {
    await createUser('p1', 'player', 'approved');
    await createUser('p2', 'player', 'approved');
    await createGame('sl-q-bred');
    await seedMembership('sl-q-bred', 'p1', { leagueIds: ['liga-a'] });
    await seedMembership('sl-q-bred', 'p2', { leagueIds: ['liga-a'] });
    await createGameMatch('sl-q-bred', 'm1', past());
    await seedBet('sl-q-bred', 'p2', 'm1', { leagueIds: ['liga-a'] });
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertFails(getDocs(query(
      collection(fs, 'games', 'sl-q-bred', 'bets'),
      where('matchId', '==', 'm1'),
    )));
  });

  it('MyTips-forespørgslen (mine egne tips) virker stadig efter stramningen', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl-q-mine');
    await seedMembership('sl-q-mine', 'p1');
    await createGameMatch('sl-q-mine', 'm1', future());
    await seedBet('sl-q-mine', 'p1', 'm1');
    const fs = testEnv.authenticatedContext('p1').firestore();
    await assertSucceeds(getDocs(query(
      collection(fs, 'games', 'sl-q-mine', 'bets'),
      where('uid', '==', 'p1'),
    )));
  });

  it('IKKE-deltager KAN IKKE tippe (mangler players-dok)', async () => {
    await createUser('p2', 'player', 'approved');
    await createGame('sl');
    await createGameMatch('sl', 'm1', future());
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p2').firestore(), 'games', 'sl', 'bets', 'p2_m1'),
      { uid: 'p2', matchId: 'm1', homeScore: 1, awayScore: 0 }));
  });
  it('KAN IKKE tippe efter kickoff', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', past());
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', homeScore: 2, awayScore: 1 }));
  });
  it('KAN IKKE seede points på sit tip', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', future());
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'bets', 'p1_m1'),
      { uid: 'p1', matchId: 'm1', homeScore: 2, awayScore: 1, points: 5 }));
  });
  it('KAN IKKE tippe i en andens navn', async () => {
    await createUser('p1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'p1');
    await createGameMatch('sl', 'm1', future());
    await assertFails(setDoc(doc(testEnv.authenticatedContext('p1').firestore(), 'games', 'sl', 'bets', 'p2_m1'),
      { uid: 'p2', matchId: 'm1', homeScore: 2, awayScore: 1 }));
  });
});

// ---------------------------------------------------------------------------
// TESTS: games/{gameId}/players — yndlingsholdets type
// ---------------------------------------------------------------------------
describe('games/{gameId}/players — favoriteTeam', () => {
  it('yndlingsholdet pr. spil SKAL være en streng eller null', async () => {
    await createUser('sp', 'player', 'approved');
    await createGame('sl');
    const fs = testEnv.authenticatedContext('sp').firestore();
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'players', 'sp'), { uid: 'sp', favoriteTeam: { toString: null } }));
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'players', 'sp'), { uid: 'sp', favoriteTeam: 'VFF' }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'players', 'sp'), { favoriteTeam: 7 }));
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'players', 'sp'), { favoriteTeam: null }));
  });
});

// ---------------------------------------------------------------------------
// TESTS: navn og avatar PR. SPIL — kaldenavnet ejes af serveren, spil-avataren
// er hvidlistet, og navne-indekset er lukket for alle klienter.
// ---------------------------------------------------------------------------
describe('games/{gameId}/players — navn og avatar pr. spil', () => {
  async function seedSpiller(uid, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('players').doc(uid)
        .set({ uid, joinedAt: Timestamp.now(), ...data });
    });
  }

  it('en spiller KAN IKKE selv skrive kaldenavn eller navneskift-felterne — hverken ved create eller update', async () => {
    await createUser('kn', 'player', 'approved');
    await createGame('sl');
    const fs = testEnv.authenticatedContext('kn').firestore();
    const ref = doc(fs, 'games', 'sl', 'players', 'kn');
    // Create (Deltag) med et selvvalgt navn: afvist — callablen ejer unikheden.
    await assertFails(setDoc(ref, { uid: 'kn', kaldenavn: 'Runde-Botten' }));
    await assertFails(setDoc(ref, { uid: 'kn', forrigeKaldenavn: 'X' }));
    await assertFails(setDoc(ref, { uid: 'kn', kaldenavnSatAt: 1 }));
    // QC: create forbød ikke `name` før — nu gør det.
    await assertFails(setDoc(ref, { uid: 'kn', name: 'Ejeren' }));
    await assertSucceeds(setDoc(ref, { uid: 'kn' }));
    // Update: samme tre felter afvist, også sammen med et lovligt felt.
    await assertFails(updateDoc(ref, { kaldenavn: 'Tipkongen' }));
    await assertFails(updateDoc(ref, { favoriteTeam: 'AGF', kaldenavn: 'Tipkongen' }));
    await assertFails(updateDoc(ref, { forrigeKaldenavn: 'Tipkongen' }));
    await assertFails(updateDoc(ref, { kaldenavnSatAt: 999 }));
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF' }));
  });

  it('et SERVER-sat kaldenavn kan hverken ændres eller slettes af spilleren — men står ikke i vejen for holdet', async () => {
    await createUser('kn2', 'player', 'approved');
    await createGame('sl');
    await seedSpiller('kn2', { kaldenavn: 'Tipkongen', kaldenavnSatAt: 5, forrigeKaldenavn: null });
    const ref = doc(testEnv.authenticatedContext('kn2').firestore(), 'games', 'sl', 'players', 'kn2');
    await assertFails(updateDoc(ref, { kaldenavn: 'Andet' }));
    await assertFails(updateDoc(ref, { kaldenavn: deleteField() }));
    await assertFails(updateDoc(ref, { kaldenavnSatAt: 1 }));
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF', spilAvatar: '🦁' }));
  });

  it('spilAvatar: KUN det neutrale sæt eller null — ikke 🤖, tekst, tal eller map', async () => {
    await createUser('sa', 'player', 'approved');
    await createGame('sl');
    const fs = testEnv.authenticatedContext('sa').firestore();
    const ref = doc(fs, 'games', 'sl', 'players', 'sa');
    await assertFails(setDoc(ref, { uid: 'sa', spilAvatar: '🤖' }));
    await assertSucceeds(setDoc(ref, { uid: 'sa', spilAvatar: '🦁' }));
    for (const ond of ['🤖', 'Admin', 'x'.repeat(17), 7, { a: 1 }, '']) {
      await assertFails(updateDoc(ref, { spilAvatar: ond }));
    }
    // Varianter med variation selector skal matche sættet byte for byte.
    await assertSucceeds(updateDoc(ref, { spilAvatar: '🎖️' }));
    await assertSucceeds(updateDoc(ref, { spilAvatar: '❤️' }));
    await assertSucceeds(updateDoc(ref, { spilAvatar: null }));
    await assertSucceeds(updateDoc(ref, { spilAvatar: deleteField() }));
  });

  it('en gammel spilAvatar uden for sættet låser IKKE dokumentet — kun en ÆNDRING valideres (Security)', async () => {
    await createUser('lg', 'player', 'approved');
    await createGame('sl');
    // Skrevet før hvidlisten kom (produktionens gamle regler tillod det).
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('players').doc('lg')
        .set({ uid: 'lg', spilAvatar: '🤖' });
    });
    const fs = testEnv.authenticatedContext('lg').firestore();
    const ref = doc(fs, 'games', 'sl', 'players', 'lg');
    await assertSucceeds(updateDoc(ref, { favoriteTeam: 'AGF' }));
    // En NY ugyldig værdi afvises stadig; en gyldig rydder det gamle felt.
    await assertFails(updateDoc(ref, { spilAvatar: 'Admin' }));
    await assertSucceeds(updateDoc(ref, { spilAvatar: '🦁' }));
    await assertFails(updateDoc(ref, { spilAvatar: '🤖' }));
  });

  it('navne-indekset (games/{g}/navne/*) er lukket for spiller OG admin-klient', async () => {
    await createUser('ni', 'player', 'approved');
    await createUser('niAdm', 'globalAdmin', 'approved');
    await createGame('sl');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('navne').doc('tlpkongen')
        .set({ uid: 'ni', satAt: 1 });
    });
    for (const uid of ['ni', 'niAdm']) {
      const fs = testEnv.authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(fs, 'games', 'sl', 'navne', 'tlpkongen')));
      await assertFails(getDocs(collection(fs, 'games', 'sl', 'navne')));
      await assertFails(setDoc(doc(fs, 'games', 'sl', 'navne', 'ydmyg'), { uid, satAt: 2 }));
      await assertFails(updateDoc(doc(fs, 'games', 'sl', 'navne', 'tlpkongen'), { uid }));
      await assertFails(deleteDoc(doc(fs, 'games', 'sl', 'navne', 'tlpkongen')));
    }
  });

  // LIGA-KOPIENS MARKØR (gameLeagues.kopierLigaerCore): games/{g}/ligaKopier
  // er idempotens-nøglen — findes den, genskabes en kopi aldrig. Kunne en
  // klient slette den, genopstod en kopi, ejeren har slettet; kunne en klient
  // oprette den, kunne han spærre en liga fra at blive kopieret. Ingen regel
  // matcher den, så kun serveren (Admin SDK) når den — bevist her.
  it('liga-kopiens markør (games/{g}/ligaKopier/*) er lukket for spiller OG admin-klient', async () => {
    await createUser('lk', 'player', 'approved');
    await createUser('lkAdm', 'globalAdmin', 'approved');
    await createGame('pl2627-foraar');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('pl2627-foraar').collection('players').doc('lk')
        .set({ uid: 'lk', joinedAt: Timestamp.now() });
      await ctx.firestore().collection('games').doc('pl2627-foraar').collection('ligaKopier').doc('L1')
        .set({ kildeGameId: 'pl2627-efteraar', kildeLeagueId: 'L1', kopiId: 'kopi_L1' });
    });
    for (const uid of ['lk', 'lkAdm']) {
      const fs = testEnv.authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopier', 'L1')));
      await assertFails(getDocs(collection(fs, 'games', 'pl2627-foraar', 'ligaKopier')));
      await assertFails(setDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopier', 'L2'), { kildeLeagueId: 'L2' }));
      await assertFails(updateDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopier', 'L1'), { kopiId: 'x' }));
      await assertFails(deleteDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopier', 'L1')));
    }
  });

  // ADMINS VALG AF LIGAER (gameLeagues.kopierLigaerCore — fluebenene):
  // games/{g}/ligaKopiValg afgør, hvilke ligaer der kopieres, og dermed hvem
  // der ser hvis tips. Kunne en spiller skrive den, kunne han vælge sin egen
  // liga til eller en andens fra; kunne han læse den, ser han admins valg.
  // Kun serveren skriver den (under dryRun-vagten, efter tjekMedlemsstyring-
  // Adgang) — og en admin-KLIENT heller ikke: fluebenene går gennem callablen.
  it('admins valg af ligaer (games/{g}/ligaKopiValg/*) er lukket for spiller OG admin-klient', async () => {
    await createUser('lv', 'player', 'approved');
    await createUser('lvAdm', 'globalAdmin', 'approved');
    await createGame('pl2627-foraar');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('pl2627-foraar').collection('players').doc('lv')
        .set({ uid: 'lv', joinedAt: Timestamp.now() });
      await ctx.firestore().collection('games').doc('pl2627-foraar').collection('ligaKopiValg').doc('L1')
        .set({ valgt: false, af: 'lvAdm' });
    });
    for (const uid of ['lv', 'lvAdm']) {
      const fs = testEnv.authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopiValg', 'L1')));
      await assertFails(getDocs(collection(fs, 'games', 'pl2627-foraar', 'ligaKopiValg')));
      await assertFails(setDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopiValg', 'L2'), { valgt: true }));
      await assertFails(updateDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopiValg', 'L1'), { valgt: true }));
      await assertFails(deleteDoc(doc(fs, 'games', 'pl2627-foraar', 'ligaKopiValg', 'L1')));
    }
  });
});

// ---------------------------------------------------------------------------
// TESTS: games/{gameId}/leagues — private mini-ligaer + liga-spørgsmål
// ---------------------------------------------------------------------------
describe('games/{gameId}/leagues — sikkerhedsregler', () => {
  /** Opret en spil-liga via admin-context. */
  async function seedGameLeague(gameId, leagueId, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc(gameId)
        .collection('leagues').doc(leagueId)
        .set({ name: 'Ligaen', code: 'KODE12', createdAt: Timestamp.now(), ...data });
    });
  }
  /** Opret et liga-spørgsmål + et svar via admin-context. */
  async function seedQuestionAndAnswer(gameId, leagueId, qid, question, answers) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const lg = ctx.firestore().collection('games').doc(gameId).collection('leagues').doc(leagueId);
      await lg.collection('questions').doc(qid).set({
        label: 'Hvem bliver topscorer?', type: 'text', points: 5,
        facit: null, deadline: null, createdAt: Timestamp.now(), ...question,
      });
      for (const [uid, answer] of Object.entries(answers)) {
        await lg.collection('questionAnswers').doc(`${qid}_${uid}`).set({ uid, questionId: qid, answer });
      }
    });
  }

  // -------------------------------------------------------------------------
  // startRound — feltet, der afgør hvilke RUNDER der tæller i ligaens
  // stilling. Ejeren skriver det fra browseren, så valideringen SKAL stå i
  // reglen: uden den kunne en streng eller et decimaltal lande i basen og
  // aldrig matche `m.round` — gaten ville tavst holde op med at virke.
  // -------------------------------------------------------------------------
  it('ejeren KAN sætte en gyldig startrunde', async () => {
    await createUser('own', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgR1', { ownerUid: 'own', memberUids: ['own'] });
    const fs = testEnv.authenticatedContext('own').firestore();
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR1'), { startRound: 3 }));
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR1'), { startRound: null }));
  });

  it('ejeren KAN IKKE skrive en ugyldig startrunde', async () => {
    await createUser('own', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgR2', { ownerUid: 'own', memberUids: ['own'] });
    const fs = testEnv.authenticatedContext('own').firestore();
    // Streng, decimaltal, nul og negativ: de to første ville stå i basen og
    // aldrig matche kampens rundenummer; nul og negativ er meningsløse for en
    // liga — "ingen gate" udtrykkes med null, ikke 0.
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR2'), { startRound: '3' }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR2'), { startRound: 3.5 }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR2'), { startRound: 0 }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgR2'), { startRound: -1 }));
  });

  // -------------------------------------------------------------------------
  // `id`-feltet og navnets type — to felter, der ikke er ligaens, men som
  // ejeren kunne skrive fra browseren og dermed ramme ALLE liga-fæller.
  // -------------------------------------------------------------------------
  it('ejeren KAN IKKE skrive et id-felt på ligaen — det skyggede for dokument-id\'et', async () => {
    // Kæden, der virkede før: ejer af liga A (med offeret) og medlem af liga B
    // skriver `id: 'B'` på A → offerets ligaliste bærer id 'B' → stillingens
    // forespørgsel rammer en fremmed ligas players → afvist → hele stillingen
    // væk (Security-fund).
    await createUser('own', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgId1', { ownerUid: 'own', memberUids: ['own'] });
    const fs = testEnv.authenticatedContext('own').firestore();
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId1'), { id: 'fremmedLiga' }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId1'), { id: 'lgId1' }));   // heller ikke sit eget
    // Kontrol: at omdøbe går stadig igennem.
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId1'), { name: 'Nyt navn' }));
  });

  it('heller ikke et medlem, der forlader ligaen, kan lægge et id-felt på den', async () => {
    await createUser('own', 'player', 'approved');
    await createUser('medlem', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgId2', { ownerUid: 'own', memberUids: ['own', 'medlem'] });
    const fs = testEnv.authenticatedContext('medlem').firestore();
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId2'), { memberUids: ['own'], id: 'x' }));
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId2'), { memberUids: ['own'] }));
  });

  it('en liga kan ikke OPRETTES med et id-felt', async () => {
    await createUser('own3', 'player', 'approved');
    await createGame('sl');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('players').doc('own3').set({ uid: 'own3' });
    });
    const fs = testEnv.authenticatedContext('own3').firestore();
    const basis = { ownerUid: 'own3', memberUids: ['own3'], name: 'Min liga', code: 'ABC123' };
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId3'), { ...basis, id: 'lgId3' }));
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'leagues', 'lgId3'), basis));
  });

  it('en FORLADT deltager KAN IKKE oprette en liga i spillet — samme payload lykkes for en aktiv', async () => {
    await createUser('own4', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'own4');
    const fs = testEnv.authenticatedContext('own4').firestore();
    const basis = { ownerUid: 'own4', memberUids: ['own4'], name: 'Min liga', code: 'ABC124' };
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'leagues', 'lgAktiv'), basis));
    await seedMembership('sl', 'own4', { forladt: true });
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'leagues', 'lgForladt'), basis));
  });

  it('ejeren KAN IKKE omdøbe ligaen til noget, der ikke er en streng', async () => {
    // Ved create har reglen længe krævet en streng; ved update manglede
    // vagten, så et map som navn kunne lande og kaste i alle liga-fællers
    // Stilling- og Pulje-fane (Security-fund).
    await createUser('own', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgNavn', { ownerUid: 'own', memberUids: ['own'] });
    const fs = testEnv.authenticatedContext('own').firestore();
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgNavn'), { name: { a: 1 } }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgNavn'), { name: 7 }));
    await assertFails(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgNavn'), { name: null }));
    await assertSucceeds(updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lgNavn'), { name: 'Kontoret' }));
  });

  it('en liga kan ikke OPRETTES med en ugyldig startrunde', async () => {
    await createUser('own2', 'player', 'approved');
    await createGame('sl');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl')
        .collection('players').doc('own2').set({ uid: 'own2' });
    });
    const fs = testEnv.authenticatedContext('own2').firestore();
    const nyLiga = (id, ekstra) => setDoc(doc(fs, 'games', 'sl', 'leagues', id), {
      name: 'Ny liga', code: 'KODE99', ownerUid: 'own2', memberUids: ['own2'],
      createdAt: Timestamp.now(), ...ekstra,
    });
    await assertFails(nyLiga('lgC1', { startRound: '3' }));
    await assertFails(nyLiga('lgC2', { startRound: 0 }));
    // …og en gyldig går igennem — valideringen må ikke lukke oprettelsen.
    await assertSucceeds(nyLiga('lgC3', { startRound: 3 }));
    await assertSucceeds(nyLiga('lgC4', {}));
  });

  it('et MEDLEM kan ikke sætte startrunden', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgR3', { ownerUid: 'own', memberUids: ['own', 'vic'] });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('vic').firestore(), 'games', 'sl', 'leagues', 'lgR3'),
        { startRound: 3 })
    );
  });

  it('et medlem, der forlader, kan ikke SAMTIDIG flytte gaten', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lgR4', { ownerUid: 'own', memberUids: ['own', 'vic'], startRound: 2 });
    await assertFails(
      updateDoc(doc(testEnv.authenticatedContext('vic').firestore(), 'games', 'sl', 'leagues', 'lgR4'),
        { memberUids: ['own'], startRound: 9 })
    );
    // …men at forlade UDEN at røre gaten virker stadig.
    await assertSucceeds(
      updateDoc(doc(testEnv.authenticatedContext('vic').firestore(), 'games', 'sl', 'leagues', 'lgR4'),
        { memberUids: ['own'] })
    );
  });

  it('et medlem KAN forlade ligaen (fjerner KUN sig selv)', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own', 'vic', 'ven'] });

    await assertSucceeds(
      updateDoc(doc(testEnv.authenticatedContext('vic').firestore(), 'games', 'sl', 'leagues', 'lg1'),
        { memberUids: ['own', 'ven'] })
    );
  });

  it('et medlem KAN IKKE omskrive medlemslisten (smide ud / lukke fremmede ind)', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own', 'vic', 'ven'] });

    const fs = testEnv.authenticatedContext('vic').firestore();
    // Fjerner sig selv, men smider samtidig 'ven' ud og lukker 'mal' ind.
    await assertFails(
      updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lg1'), { memberUids: ['own', 'mal'] })
    );
    // Samme antal, men en fremmed byttet ind.
    await assertFails(
      updateDoc(doc(fs, 'games', 'sl', 'leagues', 'lg1'), { memberUids: ['own', 'mal', 'ven'] })
    );
  });

  it('en udenforstående KAN IKKE læse en privat spil-liga', async () => {
    await createUser('outsider', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own'] });

    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('outsider').firestore(), 'games', 'sl', 'leagues', 'lg1'))
    );
  });

  it('et medlem KAN IKKE se andres svar før spørgsmålet er lukket', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own', 'vic'] });
    await seedQuestionAndAnswer('sl', 'lg1', 'q1', {}, { own: 'Isaksen', vic: 'Cornelius' });

    const fs = testEnv.authenticatedContext('vic').firestore();
    // Eget svar må man altid se...
    await assertSucceeds(getDoc(doc(fs, 'games', 'sl', 'leagues', 'lg1', 'questionAnswers', 'q1_vic')));
    // ...men ikke de andres, så længe spørgsmålet er åbent.
    await assertFails(getDoc(doc(fs, 'games', 'sl', 'leagues', 'lg1', 'questionAnswers', 'q1_own')));
  });

  it('andres svar bliver læsbare når facit er sat', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own', 'vic'] });
    await seedQuestionAndAnswer('sl', 'lg1', 'q1', { facit: 'Isaksen' }, { own: 'Isaksen' });

    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('vic').firestore(),
        'games', 'sl', 'leagues', 'lg1', 'questionAnswers', 'q1_own'))
    );
  });

  it('andres svar bliver læsbare når deadline er passeret', async () => {
    await createUser('vic', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own', 'vic'] });
    await seedQuestionAndAnswer('sl', 'lg1', 'q1', { deadline: Date.now() - 3600e3 }, { own: 'Isaksen' });

    await assertSucceeds(
      getDoc(doc(testEnv.authenticatedContext('vic').firestore(),
        'games', 'sl', 'leagues', 'lg1', 'questionAnswers', 'q1_own'))
    );
  });

  it('en udenforstående KAN IKKE se svar overhovedet', async () => {
    await createUser('outsider', 'player', 'approved');
    await createGame('sl');
    await seedGameLeague('sl', 'lg1', { ownerUid: 'own', memberUids: ['own'] });
    await seedQuestionAndAnswer('sl', 'lg1', 'q1', { facit: 'Isaksen' }, { own: 'Isaksen' });

    await assertFails(
      getDoc(doc(testEnv.authenticatedContext('outsider').firestore(),
        'games', 'sl', 'leagues', 'lg1', 'questionAnswers', 'q1_own'))
    );
  });
});

// ---------------------------------------------------------------------------
// TESTS: hullerne fundet ved sæsoneftersynet (august 2026).
//
// Fælles mønster for de fleste: et felt er BUNDET ved create (via doc-id eller
// et eksplicit tjek), men frit ved update — og selve autorisationen længere
// nede læser det GAMLE felt. Derfor er den negative test her altid en update
// på et dokument, der ER oprettet lovligt.
//
// Hver test bruger sine EGNE id'er. Med genbrugte id'er kan klientens cache
// svare på en læsning, og så beviser en grøn test ingenting.
// ---------------------------------------------------------------------------
describe('sæsoneftersyn — uforanderlige felter og lukkede bagdøre', () => {
  const iMorgen = () => new Date(Date.now() + 3600e3);
  const iGaar = () => new Date(Date.now() - 3600e3);

  /** Læg et lovligt oprettet dokument ind udenom reglerne. */
  async function seed(path, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(path).set(data);
    });
  }

  // --- 1) stageBets: uid og stageId er uforanderlige ------------------------
  describe('stageBets/{id} — update', () => {
    it('KAN rette sit eget etape-tip (kontrol: reglen spærrer ikke normal brug)', async () => {
      await createUser('se1a', 'player', 'approved');
      await createStage('se-st-a', iMorgen());
      await seed('stageBets/se1a_se-st-a', { uid: 'se1a', stageId: 'se-st-a', winnerTeam: 'UAE' });

      await assertSucceeds(updateDoc(
        doc(testEnv.authenticatedContext('se1a').firestore(), 'stageBets', 'se1a_se-st-a'),
        { winnerTeam: 'VIS' },
      ));
    });

    it('KAN IKKE skrive sit eget tip om til en andens navn', async () => {
      await createUser('se1b', 'player', 'approved');
      await createStage('se-st-b', iMorgen());
      await seed('stageBets/se1b_se-st-b', { uid: 'se1b', stageId: 'se-st-b', winnerTeam: 'UAE' });

      // Dagsstillingen grupperer på uid-FELTET, ikke på doc-id'et.
      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se1b').firestore(), 'stageBets', 'se1b_se-st-b'),
        { uid: 'offer' },
      ));
    });

    it('KAN IKKE pege tippet over på en etape, der allerede er kørt', async () => {
      await createUser('se1c', 'player', 'approved');
      await createStage('se-st-c', iMorgen());   // åben — kickoff-tjekket læser DENNE
      await createStage('se-st-c2', iGaar());    // kørt
      await seed('stageBets/se1c_se-st-c', { uid: 'se1c', stageId: 'se-st-c', winnerTeam: 'UAE' });

      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se1c').firestore(), 'stageBets', 'se1c_se-st-c'),
        { stageId: 'se-st-c2', winnerTeam: 'POG' },
      ));
    });
  });

  // --- 2) bonusBets: uid og questionId er uforanderlige ---------------------
  describe('bonusBets/{id} — update', () => {
    it('KAN rette sit eget bonussvar (kontrol)', async () => {
      await createUser('se2a', 'player', 'approved');
      await createBonusQuestion('se-bq-a', iMorgen());
      await seed('bonusBets/se2a_se-bq-a', { uid: 'se2a', questionId: 'se-bq-a', answer: 'BRA' });

      await assertSucceeds(updateDoc(
        doc(testEnv.authenticatedContext('se2a').firestore(), 'bonusBets', 'se2a_se-bq-a'),
        { answer: 'ARG' },
      ));
    });

    it('KAN IKKE skrive sit eget bonussvar om til en andens navn', async () => {
      await createUser('se2b', 'player', 'approved');
      await createBonusQuestion('se-bq-b', iMorgen());
      await seed('bonusBets/se2b_se-bq-b', { uid: 'se2b', questionId: 'se-bq-b', answer: 'BRA' });

      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se2b').firestore(), 'bonusBets', 'se2b_se-bq-b'),
        { uid: 'offer' },
      ));
    });

    it('KAN IKKE flytte svaret over på et LUKKET spørgsmål (facit i hånden)', async () => {
      await createUser('se2c', 'player', 'approved');
      await createBonusQuestion('se-bq-c', iMorgen());   // åbent — deadline-tjekket læser DENNE
      await createBonusQuestion('se-bq-c2', iGaar());    // lukket
      await seed('bonusBets/se2c_se-bq-c', { uid: 'se2c', questionId: 'se-bq-c', answer: 'BRA' });

      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se2c').firestore(), 'bonusBets', 'se2c_se-bq-c'),
        { questionId: 'se-bq-c2', answer: 'URU' },
      ));
    });
  });

  // --- 3) leagueBonus: leagueId er uforanderligt ---------------------------
  describe('leagueBonus/{qid} — update', () => {
    async function toLigaer() {
      await createUser('se3', 'player', 'approved');
      await createLeague('se-egen', 'se3', ['se3']);     // min egen liga — jeg er manager
      await createLeague('se-fremmed', 'anden', ['anden']);
    }

    it('en manager KAN rette sit eget spørgsmål (kontrol)', async () => {
      await toLigaer();
      await seed('leagueBonus/se-q3a', {
        leagueId: 'se-egen', createdBy: 'se3', type: 'text', label: 'Hvem?',
        facit: null, deadline: Timestamp.fromDate(iMorgen()),
      });

      await assertSucceeds(updateDoc(
        doc(testEnv.authenticatedContext('se3').firestore(), 'leagueBonus', 'se-q3a'),
        { label: 'Hvem vinder?' },
      ));
    });

    it('KAN IKKE flytte sit spørgsmål ind i en FREMMED ligas stilling', async () => {
      await toLigaer();
      await seed('leagueBonus/se-q3b', {
        leagueId: 'se-egen', createdBy: 'se3', type: 'text', label: 'Hvem?',
        facit: null, deadline: Timestamp.fromDate(iMorgen()),
      });

      // Autorisationen læser det GAMLE leagueId, hvor jeg ER manager.
      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se3').firestore(), 'leagueBonus', 'se-q3b'),
        { leagueId: 'se-fremmed' },
      ));
    });
  });

  // --- 4) leagueBonusAnswers: medlemskab måles på SPØRGSMÅLETS liga --------
  describe('leagueBonusAnswers/{id} — create', () => {
    async function toLigaerOgEtSpoergsmaal(qid) {
      await createUser('se4', 'player', 'approved');
      await createLeague('se4-egen', 'se4', ['se4']);
      await createLeague('se4-fremmed', 'vaert', ['vaert']);
      await seed(`leagueBonus/${qid}`, {
        leagueId: 'se4-fremmed', createdBy: 'vaert', type: 'text', label: 'Hvem?',
        facit: null, deadline: Timestamp.fromDate(iMorgen()),
      });
    }

    it('et medlem KAN svare på sin EGEN ligas spørgsmål (kontrol)', async () => {
      await createUser('se4b', 'player', 'approved');
      await createLeague('se4b-liga', 'vaert', ['vaert', 'se4b']);
      await seed('leagueBonus/se-q4b', {
        leagueId: 'se4b-liga', createdBy: 'vaert', type: 'text', label: 'Hvem?',
        facit: null, deadline: Timestamp.fromDate(iMorgen()),
      });

      await assertSucceeds(setDoc(
        doc(testEnv.authenticatedContext('se4b').firestore(), 'leagueBonusAnswers', 'se-q4b_se4b'),
        { questionId: 'se-q4b', leagueId: 'se4b-liga', uid: 'se4b', answer: 'Messi' },
      ));
    });

    it('en udenforstående KAN IKKE svare ved at sætte sin EGEN ligas id på svaret', async () => {
      await toLigaerOgEtSpoergsmaal('se-q4a');

      // Scoringen henter svar med where('questionId','==',…) UDEN liga-filter,
      // så et svar med forkert leagueId ville tælle med i den fremmede liga.
      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se4').firestore(), 'leagueBonusAnswers', 'se-q4a_se4'),
        { questionId: 'se-q4a', leagueId: 'se4-egen', uid: 'se4', answer: 'Messi' },
      ));
    });

    it('en udenforstående KAN IKKE svare med det RIGTIGE leagueId heller', async () => {
      await toLigaerOgEtSpoergsmaal('se-q4c');

      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se4').firestore(), 'leagueBonusAnswers', 'se-q4c_se4'),
        { questionId: 'se-q4c', leagueId: 'se4-fremmed', uid: 'se4', answer: 'Messi' },
      ));
    });
  });

  // --- 5+9) games/…/questions: point-loft, deadline kun fremad, facit ------
  describe('games/{g}/leagues/{l}/questions/{q} — update', () => {
    /** Liga med ejer 'se5' + ét spørgsmål. */
    async function seedSpoergsmaal(leagueId, qid, q = {}) {
      await createUser('se5', 'player', 'approved');
      await createGame('se-spil');
      await seed(`games/se-spil/leagues/${leagueId}`, {
        name: 'Ligaen', code: 'SE5KOD', ownerUid: 'se5', memberUids: ['se5', 'ven'],
        createdAt: Timestamp.now(),
      });
      await seed(`games/se-spil/leagues/${leagueId}/questions/${qid}`, {
        label: 'Hvem bliver topscorer?', type: 'text', points: 5,
        facit: null, deadline: null, createdBy: 'se5', createdAt: Timestamp.now(), ...q,
      });
    }
    const qDoc = (leagueId, qid) => doc(
      testEnv.authenticatedContext('se5').firestore(),
      'games', 'se-spil', 'leagues', leagueId, 'questions', qid,
    );

    it('ejeren KAN rette teksten på sit spørgsmål (kontrol)', async () => {
      await seedSpoergsmaal('se5-l1', 'se-q5a');
      await assertSucceeds(updateDoc(qDoc('se5-l1', 'se-q5a'), { label: 'Hvem scorer flest?' }));
    });

    it('ejeren KAN IKKE hæve pointene over loftet bagefter', async () => {
      await seedSpoergsmaal('se5-l2', 'se-q5b');
      // Loftet på 100 gjaldt kun ved oprettelse.
      await assertFails(updateDoc(qDoc('se5-l2', 'se-q5b'), { points: 100000 }));
    });

    it('ejeren KAN IKKE sætte pointene til nul eller negativt', async () => {
      await seedSpoergsmaal('se5-l3', 'se-q5c');
      await assertFails(updateDoc(qDoc('se5-l3', 'se-q5c'), { points: 0 }));
    });

    it('ejeren KAN rykke deadline FREMAD (kontrol)', async () => {
      await seedSpoergsmaal('se5-l4', 'se-q5d', { deadline: Date.now() + 3600e3 });
      await assertSucceeds(updateDoc(qDoc('se5-l4', 'se-q5d'), { deadline: Date.now() + 7200e3 }));
    });

    it('ejeren KAN IKKE rulle deadline TILBAGE (åbne kortene og lukke dem igen)', async () => {
      await seedSpoergsmaal('se5-l5', 'se-q5e', { deadline: Date.now() + 7200e3 });
      // Rullet tilbage bliver alles svar læsbare — og bagefter kan den rulles frem igen.
      await assertFails(updateDoc(qDoc('se5-l5', 'se-q5e'), { deadline: Date.now() - 3600e3 }));
    });

    it('ejeren KAN rette et forkert facit (kontrol)', async () => {
      await seedSpoergsmaal('se5-l6', 'se-q5f', { facit: 'Isaksen' });
      await assertSucceeds(updateDoc(qDoc('se5-l6', 'se-q5f'), { facit: 'Cornelius' }));
    });

    it('ejeren KAN IKKE fjerne facit igen (samme kig-i-kortene ad bagvejen)', async () => {
      await seedSpoergsmaal('se5-l7', 'se-q5g', { facit: 'Isaksen' });
      // Sat facit → alles svar er læsbare. Fjernet igen → man må svare igen.
      await assertFails(updateDoc(qDoc('se5-l7', 'se-q5g'), { facit: null }));
    });

    it('ejeren KAN IKKE fjerne deadline, efter den er passeret', async () => {
      await seedSpoergsmaal('se5-l8', 'se-q5h', { deadline: Date.now() - 3600e3 });
      // Passeret deadline → alles svar er læsbare. Fjernet → man må svare igen,
      // for svar-reglen åbner ved deadline == null.
      await assertFails(updateDoc(qDoc('se5-l8', 'se-q5h'), { deadline: null }));
    });

    it('ejeren KAN IKKE fjerne en ÅBEN deadline', async () => {
      await seedSpoergsmaal('se5-l15', 'se-q5o', { deadline: Date.now() + 3600e3 });
      // Ingen har kigget endnu, så der er intet at vinde her og nu — men et
      // spørgsmål uden deadline kan aldrig lukke af sig selv igen.
      await assertFails(updateDoc(qDoc('se5-l15', 'se-q5o'), { deadline: null }));
    });

    it('ejeren KAN IKKE rykke en PASSERET deadline frem igen', async () => {
      await seedSpoergsmaal('se5-l9', 'se-q5i', { deadline: Date.now() - 3600e3 });
      // Fremad er kun harmløst, så længe kortene endnu er lukkede.
      await assertFails(updateDoc(qDoc('se5-l9', 'se-q5i'), { deadline: Date.now() + 3600e3 }));
    });

    it('ejeren KAN sætte en deadline første gang (kontrol)', async () => {
      await seedSpoergsmaal('se5-l10', 'se-q5j');   // deadline: null
      await assertSucceeds(updateDoc(qDoc('se5-l10', 'se-q5j'), { deadline: Date.now() + 3600e3 }));
    });

    // TYPEVAGTER ved update (Security-fund, emulator-kørt): label og facit
    // renderes råt hos alle medlemmer, og et map dér gav hvid side for hele
    // ligaen — permanent, fordi et afgjort spørgsmål ikke kan slettes. Typen
    // var kun vagtet ved create.
    it('ejeren KAN IKKE skrive et map, et tal, en for kort eller en for lang tekst som label', async () => {
      await seedSpoergsmaal('se5-l20', 'se-q5t');
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: { a: 1 } }));
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: 42 }));
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: 'x'.repeat(121) }));
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: 'ab' }));
      // Test Manager: map-et ovenfor har ÉN nøgle (size 1) og afvises af `size() >= 3` ALENE — `is string`
      // kunne fjernes med hele suiten grøn, og tallet 42 afvises af en evalueringsfejl (`42.size()`). Et map
      // med ≥ 3 nøgler og en liste med ≥ 3 elementer har size() ≥ 3 og slipper forbi størrelsen: kun
      // typevagten holder dem ude.
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: { a: 1, b: 2, c: 3 } }));
      await assertFails(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: ['abc', 'def', 'ghi'] }));
      // Kontrol: præcis grænserne 3 og 120 virker — ellers kunne `>= 3` / `<= 120` blive `>` / `<` ubemærket.
      await assertSucceeds(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: 'abc' }));
      await assertSucceeds(updateDoc(qDoc('se5-l20', 'se-q5t'), { label: 'x'.repeat(120) }));
    });

    it('ejeren KAN IKKE skrive et map, et tal eller en for lang tekst som facit', async () => {
      await seedSpoergsmaal('se5-l21', 'se-q5u');
      await assertFails(updateDoc(qDoc('se5-l21', 'se-q5u'), { facit: { a: 1 } }));
      await assertFails(updateDoc(qDoc('se5-l21', 'se-q5u'), { facit: 42 }));
      await assertFails(updateDoc(qDoc('se5-l21', 'se-q5u'), { facit: 'x'.repeat(201) }));
      await assertFails(updateDoc(qDoc('se5-l21', 'se-q5u'), { facit: '' })); // tom streng ville åbne svarene uden et facit
      await assertSucceeds(updateDoc(qDoc('se5-l21', 'se-q5u'), { facit: 'x'.repeat(200) })); // kontrol: præcis loftet
    });

    it('acceptedAnswers skal være en liste på højst 20', async () => {
      await seedSpoergsmaal('se5-l22', 'se-q5v');
      await assertFails(updateDoc(qDoc('se5-l22', 'se-q5v'), { facit: 'Isaksen', acceptedAnswers: 'Isaksen, Isak' }));
      await assertFails(updateDoc(qDoc('se5-l22', 'se-q5v'), { facit: 'Isaksen', acceptedAnswers: { a: 1 } }));
      await assertFails(updateDoc(qDoc('se5-l22', 'se-q5v'), { facit: 'Isaksen', acceptedAnswers: Array(21).fill('x') }));
      await assertSucceeds(updateDoc(qDoc('se5-l22', 'se-q5v'), { facit: 'Isaksen', acceptedAnswers: ['Isak', 'isaksen'] }));
      // Kontrol: præcis loftet på 20 (ellers kunne `<= 20` blive `< 20` ubemærket).
      await assertSucceeds(updateDoc(qDoc('se5-l22', 'se-q5v'), { facit: 'Isaksen', acceptedAnswers: Array(20).fill('x') }));
    });

    it('vagterne er i DIFF-form: et ældre spørgsmål med forgiftet eller for lang label kan stadig få facit — og label kan rettes', async () => {
      // Ingen ratchet: setLeagueQuestionFacit skriver kun facit/acceptedAnswers,
      // så en ubetinget label-vagt ville fryse facit på et forgiftet eller for
      // langt spørgsmål — og ejeren skal kunne rydde op fra fladen.
      await seedSpoergsmaal('se5-l23', 'se-q5w', { label: { a: 1 } });
      await assertSucceeds(updateDoc(qDoc('se5-l23', 'se-q5w'), { facit: 'Isaksen', acceptedAnswers: [] }));
      await assertSucceeds(updateDoc(qDoc('se5-l23', 'se-q5w'), { label: 'Rettet spørgsmål' }));
      await seedSpoergsmaal('se5-l24', 'se-q5x', { label: 'x'.repeat(200) });
      await assertSucceeds(updateDoc(qDoc('se5-l24', 'se-q5x'), { facit: 'Isaksen' }));
    });

    // Test Manager: ovenstående bandt kun DIFF-formen på label. Facit-vagten kunne gøres ubetinget (en
    // ratchet: et forgiftet facit blokerer enhver anden rettelse) uden at nogen test blev rød, og
    // acceptedAnswers-vagtens diff-form bandt kun «feltet mangler» (evalueringsfejl), ikke «feltet er
    // forgiftet, men uberørt».
    it('ingen ratchet på facit og acceptedAnswers: et forgiftet, uberørt felt blokerer ikke en label-rettelse', async () => {
      await seedSpoergsmaal('se5-l27', 'se-q5aa', { facit: { a: 1 } });
      await assertSucceeds(updateDoc(qDoc('se5-l27', 'se-q5aa'), { label: 'Rettet spørgsmål' }));
      await seedSpoergsmaal('se5-l28', 'se-q5ab', { acceptedAnswers: 'Isak, Isaksen' });
      await assertSucceeds(updateDoc(qDoc('se5-l28', 'se-q5ab'), { label: 'Rettet spørgsmål' }));
    });

    // «facit: null | streng ≤ 200» — null-grenen er tilsigtet, men kan kun afgøre noget på et dokument UDEN
    // facit-nøgle (et uberørt null er ingen berørt nøgle, og at nulstille et sat facit afvises af en ældre
    // regel). Uden denne test kunne grenen fjernes ubemærket.
    it('ejeren KAN rette et spørgsmål uden facit-nøgle ved at skrive facit: null', async () => {
      await seedSpoergsmaal('se5-l29', 'se-q5ac');
      await seed('games/se-spil/leagues/se5-l29/questions/se-q5ac', {
        label: 'Hvem bliver topscorer?', type: 'text', points: 5, deadline: null,
        createdBy: 'se5', createdAt: Timestamp.now(), // ← INGEN facit-nøgle
      });
      await assertSucceeds(updateDoc(qDoc('se5-l29', 'se-q5ac'), { facit: null }));
    });

    // Klientens ENESTE update-vej (setLeagueQuestionFacit), og den bruges typisk
    // EFTER deadline. Uden denne kontrol kunne deadline-betingelsen strammes til
    // noget, der spærrer selve produktionsstien, uden at nogen test blev rød.
    it('ejeren KAN sætte facit EFTER deadline (kontrol — produktionsstien)', async () => {
      await seedSpoergsmaal('se5-l11', 'se-q5k', { deadline: Date.now() - 3600e3 });
      await assertSucceeds(updateDoc(qDoc('se5-l11', 'se-q5k'),
        { facit: 'Isaksen', acceptedAnswers: [] }));
    });

    it('præcis 100 point er tilladt ved update (grænsen)', async () => {
      await seedSpoergsmaal('se5-l12', 'se-q5l', { points: 100 });
      await assertSucceeds(updateDoc(qDoc('se5-l12', 'se-q5l'), { label: 'Hvem scorer flest?' }));
    });

    it('point som TEKST afvises (loftet kan ellers omgås med en streng)', async () => {
      await seedSpoergsmaal('se5-l13', 'se-q5m');
      await assertFails(updateDoc(qDoc('se5-l13', 'se-q5m'), { points: '9999' }));
    });

    it('flere felter på én gang redder ikke en ulovlig deadline', async () => {
      await seedSpoergsmaal('se5-l14', 'se-q5n', { deadline: Date.now() + 7200e3 });
      await assertFails(updateDoc(qDoc('se5-l14', 'se-q5n'),
        { label: 'Nyt spørgsmål', points: 10, deadline: Date.now() - 3600e3 }));
    });

    // botFacitAt er SERVERENS markør for "Runde-Botten har postet afsløringen"
    // (opgave #39). Kunne ejeren sætte den selv, kunne hen lydløst aflyse
    // afsløringen af sit eget spørgsmål — begge skriveveje skal være lukket.
    it('ejeren KAN IKKE sætte bottens markør ved UPDATE', async () => {
      await seedSpoergsmaal('se5-l16', 'se-q5p', { facit: 'Isaksen' });
      await assertFails(updateDoc(qDoc('se5-l16', 'se-q5p'), { botFacitAt: Timestamp.now() }));
    });

    it('ejeren KAN IKKE smugle markøren med i en ellers lovlig update', async () => {
      await seedSpoergsmaal('se5-l17', 'se-q5q');
      await assertFails(updateDoc(qDoc('se5-l17', 'se-q5q'),
        { label: 'Nyt spørgsmål', botFacitAt: Timestamp.now() }));
    });

    // #40: ejeren fik en ✏️-flade. Klienten kan omgås, så tre grænser skal
    // håndhæves i rules, ikke kun i JS (Security/QC-fund, emulator-bekræftet).
    it('ejeren KAN IKKE hæve point på et AFGJORT spørgsmål (svarene er set)', async () => {
      await seedSpoergsmaal('se5-p1', 'se-q6a', { facit: 'Isaksen', points: 5 });
      await assertFails(updateDoc(qDoc('se5-p1', 'se-q6a'), { points: 100 }));
    });

    it('ejeren KAN IKKE hæve point efter PASSERET deadline (svarene er læsbare)', async () => {
      await seedSpoergsmaal('se5-p2', 'se-q6b', { deadline: Date.now() - 3600e3, points: 5 });
      await assertFails(updateDoc(qDoc('se5-p2', 'se-q6b'), { points: 100 }));
    });

    it('ejeren KAN rette point mens spørgsmålet er ÅBENT (kontrol)', async () => {
      await seedSpoergsmaal('se5-p3', 'se-q6c', { deadline: Date.now() + 3600e3, points: 5 });
      await assertSucceeds(updateDoc(qDoc('se5-p3', 'se-q6c'), { points: 10 }));
    });

    it('ejeren KAN rette TEKSTEN på et afgjort spørgsmål — bare ikke pointene (kontrol)', async () => {
      await seedSpoergsmaal('se5-p4', 'se-q6d', { facit: 'Isaksen', points: 5 });
      await assertSucceeds(updateDoc(qDoc('se5-p4', 'se-q6d'), { label: 'Rettet stavefejl' }));
    });

    it('ejeren KAN IKKE ændre TYPEN (text→number ville tænde nærmest-vinder med svarene i hånden)', async () => {
      await seedSpoergsmaal('se5-p5', 'se-q6e', { type: 'text', deadline: Date.now() - 3600e3 });
      await assertFails(updateDoc(qDoc('se5-p5', 'se-q6e'), { type: 'number' }));
    });

    it('ejeren KAN IKKE sætte en FØRSTE-gangs-deadline i fortiden (åbner alles svar uigenkaldeligt)', async () => {
      await seedSpoergsmaal('se5-p6', 'se-q6f'); // deadline: null
      await assertFails(updateDoc(qDoc('se5-p6', 'se-q6f'), { deadline: Date.now() - 3600e3 }));
    });

    it('ejeren KAN sætte en første-gangs-deadline i FREMTIDEN (kontrol)', async () => {
      await seedSpoergsmaal('se5-p7', 'se-q6g'); // deadline: null
      await assertSucceeds(updateDoc(qDoc('se5-p7', 'se-q6g'), { deadline: Date.now() + 3600e3 }));
    });

    it('ejeren KAN IKKE oprette spørgsmålet med markøren allerede sat (create-vejen)', async () => {
      await seedSpoergsmaal('se5-l18', 'se-q5r'); // opretter liga + bruger
      await assertFails(setDoc(qDoc('se5-l18', 'se-q5r-ny'), {
        label: 'Hvem bliver topscorer?', type: 'text', points: 5,
        facit: null, deadline: null, createdBy: 'se5', createdAt: Timestamp.now(),
        botFacitAt: Timestamp.now(),
      }));
    });

    // Et spørgsmål fødes UDEN facit (facit != null åbner alles svar), og
    // acceptedAnswers er en liste — begge typevagter gælder også create-vejen.
    it('ejeren KAN IKKE oprette spørgsmålet med facit allerede sat eller med acceptedAnswers som streng', async () => {
      await seedSpoergsmaal('se5-l26', 'se-q5z');
      const basis = {
        label: 'Hvem bliver topscorer?', type: 'text', points: 5,
        deadline: null, createdBy: 'se5', createdAt: Timestamp.now(),
      };
      await assertFails(setDoc(qDoc('se5-l26', 'se-q5z-a'), { ...basis, facit: 'Isaksen' }));
      await assertFails(setDoc(qDoc('se5-l26', 'se-q5z-b'), { ...basis, facit: null, acceptedAnswers: 'Isak' }));
      await assertSucceeds(setDoc(qDoc('se5-l26', 'se-q5z-c'), { ...basis, facit: null, acceptedAnswers: [] })); // kontrol
      // Test Manager: loftet på 20 gælder OGSÅ create — det stod kun på update-testen, så create-vagtens
      // `<= 20` kunne blive `<= 2000` med grøn suite.
      await assertFails(setDoc(qDoc('se5-l26', 'se-q5z-d'), { ...basis, facit: null, acceptedAnswers: Array(21).fill('x') }));
      await assertSucceeds(setDoc(qDoc('se5-l26', 'se-q5z-e'), { ...basis, facit: null, acceptedAnswers: Array(20).fill('x') })); // kontrol: præcis loftet
    });

    // SVAR: typevagt + loft. Et map som svar var en PERMANENT hvid side for
    // hele ligaen — svar kan hverken slettes eller rettes efter låsen
    // (Security-fund, emulator-kørt). Klienten sender altid en trimmet streng.
    it('et svar skal være en ikke-tom streng på højst 200 tegn', async () => {
      await seedSpoergsmaal('se5-l25', 'se-q5y');
      const aDoc = (id) => doc(testEnv.authenticatedContext('se5').firestore(),
        'games', 'se-spil', 'leagues', 'se5-l25', 'questionAnswers', id);
      const svar = (answer) => ({ questionId: 'se-q5y', uid: 'se5', answer });
      await assertFails(setDoc(aDoc('se-q5y_se5'), svar({ a: 1 })));
      await assertFails(setDoc(aDoc('se-q5y_se5'), svar(42)));
      await assertFails(setDoc(aDoc('se-q5y_se5'), svar('')));
      await assertFails(setDoc(aDoc('se-q5y_se5'), svar('x'.repeat(201))));
      await assertSucceeds(setDoc(aDoc('se-q5y_se5'), svar('x'.repeat(200)))); // kontrol: præcis loftet
      await assertSucceeds(setDoc(aDoc('se-q5y_se5'), svar('Isaksen')));        // kontrol: klientens form, også som update
      // Test Manager: et svar på ÉT tegn er det mest almindelige for en tal- eller ja/nej-type («7», «x»).
      // `size() > 0` kunne blive `> 1` — og afvise dem alle — uden at nogen test blev rød.
      await assertSucceeds(setDoc(aDoc('se-q5y_se5'), svar('7')));
      // Tegn, ikke bytes: reglens size() og klientens .length (loftet i saveLeagueQuestionAnswer) tæller begge
      // «æ» som ÉT. Talte reglen bytes, ville et dansk svar på 200 tegn afvises her, mens klienten lod det
      // gå — og fejlen blev vist som «Deadline er passeret».
      await assertSucceeds(setDoc(aDoc('se-q5y_se5'), svar('æ'.repeat(200))));
      await assertFails(setDoc(aDoc('se-q5y_se5'), svar('æ'.repeat(201))));
    });

    // Test Manager-fund: type og deadline var utypede ved create. deadline:'abc'
    // gjorde `now < deadline` til en evalueringsfejl — spørgsmålet kunne hverken
    // rettes eller slettes — og type som map kastede i fladen.
    it('ejeren KAN IKKE oprette spørgsmålet med en ukendt type eller en deadline, der ikke er et tal', async () => {
      await seedSpoergsmaal('se5-l27', 'se-q5aa');
      const basis = {
        label: 'Hvem bliver topscorer?', points: 5, facit: null, createdBy: 'se5', createdAt: Timestamp.now(),
      };
      await assertFails(setDoc(qDoc('se5-l27', 'se-q5aa-a'), { ...basis, type: { a: 1 }, deadline: null }));
      await assertFails(setDoc(qDoc('se5-l27', 'se-q5aa-b'), { ...basis, type: 'x', deadline: null }));
      await assertFails(setDoc(qDoc('se5-l27', 'se-q5aa-c'), { ...basis, type: 'text', deadline: 'abc' }));
      await assertFails(setDoc(qDoc('se5-l27', 'se-q5aa-d'), { ...basis, type: 'text', deadline: { a: 1 } }));
      await assertSucceeds(setDoc(qDoc('se5-l27', 'se-q5aa-e'), { ...basis, type: 'number', deadline: Date.now() + 3600e3 })); // kontrol
      await assertSucceeds(setDoc(qDoc('se5-l27', 'se-q5aa-f'), { ...basis, type: 'team', deadline: null }));                 // kontrol
    });

    it('oprettelse UDEN markør virker stadig (kontrol af create-vagten)', async () => {
      await seedSpoergsmaal('se5-l19', 'se-q5s');
      await assertSucceeds(setDoc(qDoc('se5-l19', 'se-q5s-ny'), {
        label: 'Hvem bliver topscorer?', type: 'text', points: 5,
        facit: null, deadline: null, createdBy: 'se5', createdAt: Timestamp.now(),
      }));
    });

    // Slet-og-genopret med samme doc-id var en omvej uden om HELE
    // "kortene kan ikke lukkes igen"-garantien: svar kan aldrig slettes og
    // har deterministiske id'er, så et genoprettet spørgsmål arver alles
    // svar — sæt facit → læs svar → slet → genopret → ret eget svar → facit
    // (Security-fund, begge veje). Kun et U-ÅBNET spørgsmål må slettes.
    it('ejeren KAN IKKE slette et spørgsmål med facit sat', async () => {
      await seedSpoergsmaal('se5-l20', 'se-q5t', { facit: 'Isaksen' });
      await assertFails(deleteDoc(qDoc('se5-l20', 'se-q5t')));
    });

    it('ejeren KAN IKKE slette et spørgsmål med passeret deadline (kortene er åbne)', async () => {
      await seedSpoergsmaal('se5-l21', 'se-q5u', { deadline: Date.now() - 3600e3 });
      await assertFails(deleteDoc(qDoc('se5-l21', 'se-q5u')));
    });

    it('ejeren KAN stadig slette et U-ÅBNET spørgsmål (kontrol)', async () => {
      await seedSpoergsmaal('se5-l22', 'se-q5v', { deadline: Date.now() + 3600e3 });
      await assertSucceeds(deleteDoc(qDoc('se5-l22', 'se-q5v')));
    });
  });

  // --- spil-liga-væggen: 'system' er bottens kendetegn -----------------------
  // Runde-Botten skriver med Admin SDK (uid 'runde-bot', system:true). uid er
  // bundet af reglen, men uden system-vagten kunne et medlem gemme
  // displayName 'Runde-Botten' + system:true, forlade ligaen — og opslaget
  // ville stå som bottens for alle (Security-fund, #39).
  describe('games/{g}/leagues/{l}/messages — bot-forfalskning', () => {
    async function seedVaeg(leagueId) {
      await createUser('se6', 'player', 'approved');
      await createGame('se-spil');
      await seed(`games/se-spil/leagues/${leagueId}`, {
        name: 'Ligaen', code: 'SE6KOD', ownerUid: 'se6', memberUids: ['se6', 'ven'],
        createdAt: Timestamp.now(),
      });
    }
    const mDoc = (leagueId, id) => doc(
      testEnv.authenticatedContext('se6').firestore(),
      'games', 'se-spil', 'leagues', leagueId, 'messages', id,
    );

    it("et medlem KAN IKKE skrive en besked med 'system'-feltet — uanset værdi", async () => {
      await seedVaeg('se6-l1');
      await assertFails(setDoc(mDoc('se6-l1', 'm1'), {
        uid: 'se6', displayName: 'Runde-Botten', avatarEmoji: '🤖', system: true,
        text: 'Falsk bot-opslag', createdAt: serverTimestamp(),
      }));
      await assertFails(setDoc(mDoc('se6-l1', 'm2'), {
        uid: 'se6', system: false, text: 'Også med false', createdAt: serverTimestamp(),
      }));
    });

    it('en almindelig besked uden system-feltet virker stadig (kontrol)', async () => {
      await seedVaeg('se6-l2');
      await assertSucceeds(setDoc(mDoc('se6-l2', 'm1'), {
        uid: 'se6', text: 'Hej liga!', createdAt: serverTimestamp(),
      }));
    });

    // Et forbud mod 'system' alene lukkede ikke kæden: væggen faldt tilbage til
    // dokumentets displayName for enhver uid uden for stillingen — så et medlem
    // kunne poste som "Runde-Botten 🤖" UDEN system-feltet, forlade ligaen og
    // stå som botten for alle; og et map som navn hvidnede fanen for alle
    // (Security-fund, emulator-kørt). Klienten skriver præcis {uid, text,
    // createdAt}; alt andet er serverens.
    it("et medlem KAN IKKE gemme displayName, avatarEmoji eller questionId på en besked — heller ikke uden 'system'", async () => {
      await seedVaeg('se6-l3');
      await assertFails(setDoc(mDoc('se6-l3', 'm1'), {
        uid: 'se6', displayName: 'Runde-Botten', avatarEmoji: '🤖',
        text: 'Falsk bot uden system', createdAt: serverTimestamp(),
      }));
      await assertFails(setDoc(mDoc('se6-l3', 'm2'), {
        uid: 'se6', displayName: { a: 1 }, text: 'Gift som navn', createdAt: serverTimestamp(),
      }));
      await assertFails(setDoc(mDoc('se6-l3', 'm3'), {
        uid: 'se6', questionId: 'q1', text: 'Bottens spørgsmålsmarkør', createdAt: serverTimestamp(),
      }));
      // Test Manager: m1 ovenfor bærer displayName OG avatarEmoji — displayName afviser den alene, så
      // avatarEmoji (og `round`, som kommentaren i reglen lover at dække) kunne tilføjes til hasOnly-listen
      // med grøn suite. Hver af dem alene:
      await assertFails(setDoc(mDoc('se6-l3', 'm4'), {
        uid: 'se6', avatarEmoji: '🤖', text: 'Kun en emoji', createdAt: serverTimestamp(),
      }));
      await assertFails(setDoc(mDoc('se6-l3', 'm5'), {
        uid: 'se6', round: 3, text: 'Bottens rundemarkør', createdAt: serverTimestamp(),
      }));
      // Kontrol i SAMME liga: de tre tilladte felter virker — så er det de ekstra felter, der afviser.
      await assertSucceeds(setDoc(mDoc('se6-l3', 'm6'), {
        uid: 'se6', text: 'Almindelig besked', createdAt: serverTimestamp(),
      }));
    });

    // hasOnly er en NØGLE-vagt: createdAt som map sorterer over alle
    // tidsstempler, lå øverst for evigt og fik relativeTime til at kaste —
    // samme hvide fane ad en anden vej (Security-fund, emulator-kørt).
    // Klienten skriver serverTimestamp(); et klient-ur afvises også.
    it('createdAt skal være serverens ur — hverken et map eller klientens Timestamp.now()', async () => {
      await seedVaeg('se6-l4');
      await assertFails(setDoc(mDoc('se6-l4', 'm1'), {
        uid: 'se6', text: 'Klæber øverst', createdAt: { seconds: { a: 1 } },
      }));
      await assertFails(setDoc(mDoc('se6-l4', 'm2'), {
        uid: 'se6', text: 'Klient-ur', createdAt: Timestamp.now(),
      }));
      await assertFails(setDoc(mDoc('se6-l4', 'm3'), {
        uid: 'se6', text: 'Uden tidsstempel',
      }));
      await assertSucceeds(setDoc(mDoc('se6-l4', 'm4'), {
        uid: 'se6', text: 'Serverens ur', createdAt: serverTimestamp(),
      }));
    });
  });

  // --- puljeBets: antal hold styres af spillets pulje-konfiguration (#8) ----
  // Superligaens LITERALE dokument er {poolSize: 6} — den form SKAL blive ved
  // med at betyde "6 hold, intet bundspørgsmål". PL: {poolSize:4, nedSize:3}
  // kræver BEGGE lister i samme skrivning, uden overlap.
  describe('games/{g}/puljeBets/{uid} — konfigurationsstyret form', () => {
    const OM_EN_TIME = Timestamp.fromMillis(Date.now() + 3600e3);
    async function seedPuljeSpil(gameId, pulje) {
      await createUser('pb1', 'player', 'approved');
      await createGame(gameId, { pulje, puljeLockAt: OM_EN_TIME });
      await seedMembership(gameId, 'pb1');
    }
    const pDoc = (gameId) => doc(
      testEnv.authenticatedContext('pb1').firestore(),
      'games', gameId, 'puljeBets', 'pb1',
    );
    const HOLD = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

    it('en FORLADT deltager KAN IKKE skrive puljetip — samme payload lykkes for en aktiv', async () => {
      await seedPuljeSpil('pb-forladt', { poolSize: 6 });
      await assertSucceeds(setDoc(pDoc('pb-forladt'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      await seedMembership('pb-forladt', 'pb1', { forladt: true });
      await assertFails(setDoc(pDoc('pb-forladt'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
    });

    it('SL-formen {poolSize:6}: præcis 6 hold, og relegation AFVISES', async () => {
      await seedPuljeSpil('pb-sl', { poolSize: 6 });
      await assertSucceeds(setDoc(pDoc('pb-sl'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      await assertFails(setDoc(pDoc('pb-sl'), { uid: 'pb1', championship: HOLD.slice(0, 4) }));
      await assertFails(setDoc(pDoc('pb-sl'), {
        uid: 'pb1', championship: HOLD.slice(0, 6), relegation: ['X', 'Y', 'Z'],
      }));
    });

    it('PL-formen {poolSize:4, nedSize:3}: 4+3 accepteres — 6, halvt svar og overlap afvises', async () => {
      await seedPuljeSpil('pb-pl', { poolSize: 4, nedSize: 3, perTeam: 4, perfectBonus: 10, facitKilde: 'egneKampe', tabelDeling: false });
      await assertSucceeds(setDoc(pDoc('pb-pl'), {
        uid: 'pb1', championship: HOLD.slice(0, 4), relegation: ['X', 'Y', 'Z'],
      }));
      await assertFails(setDoc(pDoc('pb-pl'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      // Halvt svar: kun toppen — QC-fund: admin-status ville kalde det "færdigt".
      await assertFails(setDoc(pDoc('pb-pl'), { uid: 'pb1', championship: HOLD.slice(0, 4) }));
      // Overlap: et hold kan ikke stå i top 4 OG bund 3.
      await assertFails(setDoc(pDoc('pb-pl'), {
        uid: 'pb1', championship: HOLD.slice(0, 4), relegation: ['A', 'Y', 'Z'],
      }));
    });

    it('server-felterne kan ikke smugles med — HVERT felt for sig (TM-fund)', async () => {
      await seedPuljeSpil('pb-sv', { poolSize: 4, nedSize: 3 });
      const gyldig = { uid: 'pb1', championship: HOLD.slice(0, 4), relegation: ['X', 'Y', 'Z'] };
      for (const felt of ['points', 'correct', 'nedPoints', 'nedCorrect']) {
        await assertFails(setDoc(pDoc('pb-sv'), { ...gyldig, [felt]: 99 }));
      }
      // Kontrol: uden nogen af dem går det igennem.
      await assertSucceeds(setDoc(pDoc('pb-sv'), gyldig));
    });

    it('en relegation-liste med FORKERT størrelse afvises (TM-fund: kun manglende var dækket)', async () => {
      await seedPuljeSpil('pb-sz', { poolSize: 4, nedSize: 3 });
      await assertFails(setDoc(pDoc('pb-sz'), {
        uid: 'pb1', championship: HOLD.slice(0, 4), relegation: ['X', 'Y'], // 2, skal være 3
      }));
      await assertFails(setDoc(pDoc('pb-sz'), {
        uid: 'pb1', championship: HOLD.slice(0, 4), relegation: ['X', 'Y', 'Z', 'H1'], // 4
      }));
    });

    it('spil UDEN pulje-konfiguration afviser tip, selv med deadline sat', async () => {
      // Fælden fra settlePuljeBets-kommentaren: puljeLockAt på et spil uden
      // pulje. poolSize() falder til 0, og size()==0 kan aldrig opfyldes.
      await createUser('pb1', 'player', 'approved');
      await createGame('pb-tom', { puljeLockAt: OM_EN_TIME });
      await seedMembership('pb-tom', 'pb1');
      await assertFails(setDoc(pDoc('pb-tom'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      await assertFails(setDoc(pDoc('pb-tom'), { uid: 'pb1', championship: [] }));
    });

    it('uden deadline kan hverken skrives eller læses andres (fejler lukket)', async () => {
      await createUser('pb1', 'player', 'approved');
      await createUser('pb2', 'player', 'approved');
      await createGame('pb-nolock', { pulje: { poolSize: 6 } });
      await seedMembership('pb-nolock', 'pb1');
      // pb2 SKAL være deltager, ellers er assertFails nedenfor rød af
      // deltager-gaten, og testen beviser ikke længere det, dens navn siger
      // (TM-fund efter deltager-gaten kom til).
      await seedMembership('pb-nolock', 'pb2');
      await assertFails(setDoc(pDoc('pb-nolock'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      // Andres tip: pb2 prøver at læse pb1's dokument — manglende puljeLockAt
      // skal fejle LUKKET, ikke åbne læsningen (evalueringsfejl, ikke null).
      await assertFails(getDoc(doc(
        testEnv.authenticatedContext('pb2').firestore(),
        'games', 'pb-nolock', 'puljeBets', 'pb1',
      )));
    });

    // Den load-bearing egenskab BAG genåbnings-forbuddet i kickoff-synken: EFTER
    // deadline afvises eget tip, OG andres tip bliver læsbart. Security
    // efterprøvede den i emulatoren; her ligger den permanent i suiten. Uden
    // den ville reglen kunne slækkes (fx `now < deadline` → `true`), og
    // genåbnings-forbuddet på serversiden ville beskytte noget, reglen ikke
    // længere håndhævede.
    it('EFTER deadline: eget tip afvises, men andres BLIVER læsbart (det genåbning ville misbruge)', async () => {
      const FOR_EN_TIME = Timestamp.fromMillis(Date.now() - 3600e3);
      await createUser('pb1', 'player', 'approved');
      await createUser('pb2', 'player', 'approved');
      await createGame('pb-forbi', { pulje: { poolSize: 6 }, puljeLockAt: FOR_EN_TIME });
      await seedMembership('pb-forbi', 'pb1');
      await seedMembership('pb-forbi', 'pb2');
      // pb1's tip lægges udenom reglerne (deadline er passeret, så en regel-
      // skrivning ville selv fejle) — vi tester LÆSNINGEN af det.
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'games', 'pb-forbi', 'puljeBets', 'pb1'),
          { uid: 'pb1', championship: HOLD.slice(0, 6) });
      });
      // Eget tip kan ikke længere skrives/ændres — puljen er lukket.
      await assertFails(setDoc(pDoc('pb-forbi'), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      // MEN pb2 (medlem) kan nu læse pb1's tip — puljen er afsløret. Det er
      // netop synligheden, en genåbning ville lade nogen tippe VIDERE ud fra.
      await assertSucceeds(getDoc(doc(
        testEnv.authenticatedContext('pb2').firestore(),
        'games', 'pb-forbi', 'puljeBets', 'pb1',
      )));
    });

    // --- LÆSEVEJEN SOM KLIENTEN VIL BRUGE DEN: en LIST, ikke et GET --------
    //
    // Testene ovenfor beviser `getDoc` på ÉT fremmed dokument. Afsløringen på
    // pulje-fanen skal hente HELE samlingen, og dér falder forespørgslen, hvis
    // bare ét dokument fejler evalueringen — "regler er ikke filtre". Hele
    // suiten var grøn både med og uden null-hullet nedenfor; det var udækket.
    describe('LIST på hele samlingen — afsløringen efter deadline', () => {
      const FOR_EN_TIME = Timestamp.fromMillis(Date.now() - 3600e3);
      const liste = (uid, gameId) => getDocs(collection(
        testEnv.authenticatedContext(uid).firestore(), 'games', gameId, 'puljeBets',
      ));
      async function seedToTip(gameId, lockAt) {
        await createUser('pb1', 'player', 'approved');
        await createUser('pb2', 'player', 'approved');
        await createGame(gameId, { pulje: { poolSize: 6 }, ...(lockAt !== undefined ? { puljeLockAt: lockAt } : {}) });
        await seedMembership(gameId, 'pb1');
        await seedMembership(gameId, 'pb2');
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
          for (const u of ['pb1', 'pb2']) {
            await setDoc(doc(ctx.firestore(), 'games', gameId, 'puljeBets', u),
              { uid: u, championship: HOLD.slice(0, 6) });
          }
        });
      }

      it('EFTER deadline kan en deltager liste ALLE tip — og få dem alle', async () => {
        await seedToTip('pb-list-efter', FOR_EN_TIME);
        const snap = await assertSucceeds(liste('pb2', 'pb-list-efter'));
        // Ikke bare "lykkedes": ANTALLET. Begrundelsen var først, at en regel
        // kunne filtrere fremmede dokumenter tavst væk — det kan Firestore
        // ikke, en list fejler HELT eller lykkes helt (TM-fund). Den værdi,
        // assertionen faktisk har, er husets egen "en test uden data beviser
        // ingenting": muteres fixturet til kun at seede ét tip, bliver præcis
        // denne test rød.
        expect(snap.size).toBe(2);
      });

      it('FØR deadline afvises listen — uden den beviser testen ovenfor intet', async () => {
        await seedToTip('pb-list-foer', OM_EN_TIME);
        await assertFails(liste('pb2', 'pb-list-foer'));
      });

      it('puljeLockAt: NULL åbnede alles tip midt i tipperioden', async () => {
        // RØD PÅ DEN GAMLE REGEL. `!beforeDeadline()` var sand ved en
        // eksplicit null: gameLock() er null, beforeDeadline() bliver false.
        // Kommentaren lovede, at reglen fejlede lukket "uden puljeLockAt" —
        // og det passede kun for et MANGLENDE felt. Admin-fladen skriver
        // netop null, når datofeltet tømmes (GameScheduleTab.jsx:70-71).
        await seedToTip('pb-list-null', null);
        await assertFails(liste('pb2', 'pb-list-null'));
      });

      it('null-deadline lukker STADIG skrivningen — vagterne er hver sin', async () => {
        // Fanger den forkerte rettelse: laver man vagten om inde i
        // `beforeDeadline()` (gameLock() == null || …), lukker læsningen,
        // men skrivningen står åben på ubestemt tid.
        await seedToTip('pb-null-skriv', null);
        await assertFails(setDoc(doc(
          testEnv.authenticatedContext('pb1').firestore(),
          'games', 'pb-null-skriv', 'puljeBets', 'pb1',
        ), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      });

      it('MANGLENDE puljeLockAt afviser både list og skrivning (uændret)', async () => {
        await seedToTip('pb-list-mangler', undefined);
        await assertFails(liste('pb2', 'pb-list-mangler'));
        await assertFails(setDoc(doc(
          testEnv.authenticatedContext('pb1').firestore(),
          'games', 'pb-list-mangler', 'puljeBets', 'pb1',
        ), { uid: 'pb1', championship: HOLD.slice(0, 6) }));
      });

      it('puljeLockAt som TAL afviser listen — typekravet fryses', async () => {
        // Admin-fladen skriver `new Date(x).getTime()`, altså et tal
        // (GameScheduleTab.jsx:71). Med et tal er `request.time >= <int>` en
        // evalueringsfejl, mens klientens toMillis() glad accepterer tallet og
        // tror, puljen er låst. Uden denne test ville afsløringen stå
        // permanent tom for sådan et spil, uden en eneste fejlbesked.
        await seedToTip('pb-list-tal', Date.now() - 3600e3);
        await assertFails(liste('pb2', 'pb-list-tal'));
      });

      it('en godkendt IKKE-deltager afvises — puljen er spillets, ikke platformens', async () => {
        // VENDT MED VILJE. På den gamle regel lykkedes dette: isApproved() er
        // en platform-tærskel, så enhver godkendt bruger kunne liste alles tip
        // i et spil, han ikke deltager i — og users/{uid} giver navnet.
        await seedToTip('pb-list-fremmed', FOR_EN_TIME);
        await createUser('pb-udenfor', 'player', 'approved');
        await assertFails(liste('pb-udenfor', 'pb-list-fremmed'));
      });

      it('en SUSPENDERET deltager afvises — players-dokumentet overlever en status-ændring', async () => {
        // TM-FUND: mutationen "fjern `isApproved() &&` fra læsegrenen" overlevede
        // alle 241 tests, fordi "deltager" og "godkendt" var samme personer i
        // HVERT eneste fixture. To gates i AND kræver ét fixture, hvor de er
        // UENIGE. Hullet er reelt: et players-dokument overlever, at
        // users/{uid}.status sættes til pending eller rejected, så en
        // suspenderet bruger ville kunne liste alles pulje-tip.
        await seedToTip('pb-suspenderet', FOR_EN_TIME);
        await createUser('pb3', 'player', 'pending');
        await seedMembership('pb-suspenderet', 'pb3');
        await assertFails(liste('pb3', 'pb-suspenderet'));
      });

      it('en AFVIST deltager afvises også', async () => {
        await seedToTip('pb-afvist', FOR_EN_TIME);
        await createUser('pb4', 'player', 'rejected');
        await seedMembership('pb-afvist', 'pb4');
        await assertFails(liste('pb4', 'pb-afvist'));
      });

      it('en globalAdmin UDEN players-dokument afvises — puljen er spillets', async () => {
        // BESLUTNINGEN FRYSES HER, ikke når fladen står tom. Læsegrenen har
        // bevidst ingen isGlobalAdmin()-gren: puljen er spillets deltageres.
        // En ejer, der kigger på et spil, han ikke er med i, får derfor
        // ingen liste — og afsløringen skal tie, ikke vise en tom tabel.
        // Skal der nogensinde bygges en admin-flade over pulje-tippene, går
        // den gennem en callable med Admin SDK, ikke gennem denne regel.
        await seedToTip('pb-admin', FOR_EN_TIME);
        await createUser('pb-ejer', 'globalAdmin', 'approved');
        await assertFails(liste('pb-ejer', 'pb-admin'));
      });

      it('eget tip kan stadig læses FØR deadline — den gren er urørt', async () => {
        await seedToTip('pb-eget-foer', OM_EN_TIME);
        await assertSucceeds(getDoc(doc(
          testEnv.authenticatedContext('pb1').firestore(),
          'games', 'pb-eget-foer', 'puljeBets', 'pb1',
        )));
      });
    });
  });

  // --- 6) messages: BEGGE deltagere skal være medlemmer --------------------
  describe('messages/{id} — create', () => {
    it('KAN IKKE lukke en fremmed ind i samtalen ved at sætte to = sig selv', async () => {
      await createUser('se6', 'player', 'approved');
      await createUser('se6frem', 'player', 'approved');
      await createLeague('se6-liga', 'se6', ['se6']);

      // De gamle tjek så på afsenderen og 'to' — begge mig selv. 'se6frem'
      // stod kun i participants, som er dét, LÆSEREGLEN bruger.
      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se6').firestore(), 'messages', 'se-m6'),
        {
          participants: ['se6', 'se6frem'], conversationId: 'se6__se6frem',
          from: 'se6', to: 'se6', leagueId: 'se6-liga', text: 'Hej',
          createdAt: Timestamp.now(),
        },
      ));
    });

    // Samme angreb spejlvendt. Uden denne er kun det ene af de to
    // participants-tjek bevist — og et af dem kunne fjernes ubemærket.
    it('KAN IKKE lukke en fremmed ind, når den fremmede står FØRST', async () => {
      await createUser('se6b', 'player', 'approved');
      await createUser('aafrem', 'player', 'approved');   // sorterer før 'se6b'
      await createLeague('se6b-liga', 'se6b', ['se6b']);

      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se6b').firestore(), 'messages', 'se-m6b'),
        {
          participants: ['aafrem', 'se6b'], conversationId: 'aafrem__se6b',
          from: 'se6b', to: 'se6b', leagueId: 'se6b-liga', text: 'Hej',
          createdAt: Timestamp.now(),
        },
      ));
    });
  });

  // --- 7) users: heller ikke en admin skriver point ------------------------
  describe('users/{uid} — global admin', () => {
    it('en global admin KAN stadig godkende en bruger (kontrol)', async () => {
      await createUser('se7adm', 'globalAdmin', 'approved');
      await createUser('se7ny', 'player', 'pending');

      await assertSucceeds(updateDoc(
        doc(testEnv.authenticatedContext('se7adm').firestore(), 'users', 'se7ny'),
        { status: 'approved' },
      ));
    });

    it('en global admin KAN IKKE skrive point på nogen — heller ikke sig selv', async () => {
      await createUser('se7b', 'globalAdmin', 'approved');
      await createUser('se7off', 'player', 'approved');

      const fs = testEnv.authenticatedContext('se7b').firestore();
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { totalPoints: 99999 }));
      // Bemærk: reglen måler på ÆNDRINGEN. At skrive den værdi, der allerede
      // står (0), er ikke en ændring og slipper igennem — derfor 1234 her.
      await assertFails(updateDoc(doc(fs, 'users', 'se7off'), { totalPoints: 1234 }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { stagePoints: 500 }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { bonusPoints: 500 }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { previousRank: 1 }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { seasons: { 2026: { totalPoints: 9999 } } }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7b'), { points: 500 }));
    });

    it('en global admin KAN IKKE skrive id eller uid på en andens profil — men kan stadig godkende', async () => {
      await createUser('se7c', 'globalAdmin', 'approved');
      await createUser('se7maal', 'player', 'pending');
      const fs = testEnv.authenticatedContext('se7c').firestore();
      // Samme liste som create og egen-update: de tre grene var før uenige om uid.
      await assertFails(updateDoc(doc(fs, 'users', 'se7maal'), { id: 'offer' }));
      await assertFails(updateDoc(doc(fs, 'users', 'se7maal'), { uid: 'offer' }));
      await assertSucceeds(updateDoc(doc(fs, 'users', 'se7maal'), { status: 'approved' })); // kontrol
    });
  });

  // --- Fund fra rollernes gennemgang: samme fejltype, andre steder ---------
  describe('users/{uid} — egen profil', () => {
    it('KAN rette sit visningsnavn (kontrol)', async () => {
      await createUser('se8', 'player', 'approved');
      await assertSucceeds(updateDoc(
        doc(testEnv.authenticatedContext('se8').firestore(), 'users', 'se8'),
        { displayName: 'Nyt navn' },
      ));
    });

    it('KAN IKKE skrive en andens uid på sin egen profil', async () => {
      await createUser('se8b', 'player', 'approved');
      // Ranglisten spreder dokumentet EFTER doc-id'et ({ uid: d.id, ...data }),
      // så feltet vinder over id'et.
      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se8b').firestore(), 'users', 'se8b'),
        { uid: 'offer' },
      ));
    });

    it('KAN IKKE skrive points på sin egen profil', async () => {
      await createUser('se8c', 'player', 'approved');
      // create-reglen og admin-reglen blokerede begge 'points'; egen-profil-reglen gjorde ikke.
      await assertFails(updateDoc(
        doc(testEnv.authenticatedContext('se8c').firestore(), 'users', 'se8c'),
        { points: 9999 },
      ));
    });

    // id-FELTET skygger for doc-id'et i admin-fladen (useUsers: hver handling
    // tager user.id): en PENDING bruger skrev id:'<offer>', og ét "Afvis" på
    // angriberens række satte offerets status (Security-fund, emulator-målt).
    // Læserne er siden vendt til data-først — reglen er den anden vagt.
    it('KAN IKKE skrive et id-felt på sin egen profil — heller ikke som pending', async () => {
      await createUser('se8d', 'player', 'pending');
      const fs = testEnv.authenticatedContext('se8d').firestore();
      await assertFails(updateDoc(doc(fs, 'users', 'se8d'), { id: 'offer' }));
      await assertFails(updateDoc(doc(fs, 'users', 'se8d'), { displayName: 'Nyt navn', id: 'offer' }));
      // Kontrol: en pending bruger KAN ellers rette sit navn — så er det id-feltet, og intet andet, der afviser.
      await assertSucceeds(updateDoc(doc(fs, 'users', 'se8d'), { displayName: 'Nyt navn' }));
    });

    // approvedViaInvite/approvedAt er serverens godkendelses-markører (approveUserAndJoin). De stod i den
    // gamle liste og blev flyttet med i PR 1's omskrivning (`.concat([...])`) — men ingen test bandt dem:
    // begge kunne tabes ved omskrivningen uden at nogen test blev rød.
    it('KAN IKKE skrive approvedViaInvite eller approvedAt på sin egen profil', async () => {
      await createUser('se8g', 'player', 'pending');
      const fs = testEnv.authenticatedContext('se8g').firestore();
      await assertFails(updateDoc(doc(fs, 'users', 'se8g'), { approvedViaInvite: true }));
      await assertFails(updateDoc(doc(fs, 'users', 'se8g'), { approvedAt: Timestamp.now() }));
      await assertSucceeds(updateDoc(doc(fs, 'users', 'se8g'), { displayName: 'Stadig fri' })); // kontrol
    });

    it('KAN IKKE oprette sin profil med id- eller uid-felt', async () => {
      const fs = testEnv.authenticatedContext('se8e').firestore();
      await assertFails(setDoc(doc(fs, 'users', 'se8e'), {
        displayName: 'Ny', role: 'player', status: 'pending', createdAt: Timestamp.now(), id: 'offer',
      }));
      await assertFails(setDoc(doc(fs, 'users', 'se8e'), {
        displayName: 'Ny', role: 'player', status: 'pending', createdAt: Timestamp.now(), uid: 'offer',
      }));
      // Kontrol: SAMME form uden de to felter virker — så er det id/uid, og intet andet, der afviser.
      await assertSucceeds(setDoc(doc(fs, 'users', 'se8e'), {
        displayName: 'Ny', role: 'player', status: 'pending', createdAt: Timestamp.now(),
      }));
    });

    it('et ældre dokument, der ALLEREDE bærer et id-felt, kan stadig rette navn (ingen ratchet)', async () => {
      await createUser('se8f', 'player', 'approved');
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().collection('users').doc('se8f').update({ id: 'gift' });
      });
      const fs = testEnv.authenticatedContext('se8f').firestore();
      // Vagten måler på ÆNDRINGEN: et uændret id-felt er ikke en berørt nøgle...
      await assertSucceeds(updateDoc(doc(fs, 'users', 'se8f'), { displayName: 'Rettet' }));
      // ...men det kan ikke flyttes til et andet offer.
      await assertFails(updateDoc(doc(fs, 'users', 'se8f'), { id: 'andet-offer' }));
    });
  });

  describe('games/{g}/players/{uid} — update', () => {
    async function seedDeltager(uid, data) {
      await createUser(uid, 'player', 'approved');
      await createGame('se9-spil');
      await seed(`games/se9-spil/players/${uid}`, data);
    }
    const pDoc = (uid) => doc(
      testEnv.authenticatedContext(uid).firestore(), 'games', 'se9-spil', 'players', uid,
    );

    it('KAN gemme sit hold (kontrol)', async () => {
      await seedDeltager('se9', { uid: 'se9', joinedAt: Timestamp.now() });
      await assertSucceeds(updateDoc(pDoc('se9'), { favoriteTeam: 'AGF' }));
    });

    it('KAN IKKE skrive en andens uid på sit eget deltager-dokument', async () => {
      await seedDeltager('se9b', { uid: 'se9b', joinedAt: Timestamp.now() });
      // Stillingen, runde-placeringerne og opsamlingen læser alle uid-FELTET.
      await assertFails(updateDoc(pDoc('se9b'), { uid: 'offer' }));
    });

    it('KAN IKKE give sig selv et navn på deltager-dokumentet', async () => {
      await seedDeltager('se9c', { uid: 'se9c', joinedAt: Timestamp.now() });
      // Navnet slås op i users-profilen; her ville det vinde over opslaget.
      await assertFails(updateDoc(pDoc('se9c'), { name: 'Ejeren' }));
    });

    // Tvilling til ovenstående for NAVN PR. SPIL: kaldenavnet står på
    // deltager-dokumentet, men KUN serveren skriver det (saetSpilNavn).
    it('KAN IKKE give sig selv et kaldenavn på deltager-dokumentet', async () => {
      await seedDeltager('se9k', { uid: 'se9k', joinedAt: Timestamp.now() });
      await assertFails(updateDoc(pDoc('se9k'), { kaldenavn: 'Ejeren' }));
    });

    // FUNDET AF SECURITY REVIEWER: `perRound` er grundlaget for LIGAENS
    // stilling (fladen OG Runde-Botten regner af den), og feltet manglede på
    // denylisten. Et medlem kunne skrive { perRound: { '20': 1000000 } } og
    // toppe enhver liga med en startrunde — mens spil-stillingen så normal ud,
    // fordi totalPoints var urørt. Og fordi serveren merger perRound, ville en
    // bogus rundenøgle OVERLEVE næste genberegning.
    it('KAN IKKE skrive sit eget perRound (ligaens grundlag)', async () => {
      await seedDeltager('se9e', { uid: 'se9e', joinedAt: Timestamp.now() });
      await assertFails(updateDoc(pDoc('se9e'), { perRound: { 20: 1000000 } }));
      // …heller ikke sammen med en lovlig skrivning.
      await assertFails(updateDoc(pDoc('se9e'), { favoriteTeam: 'AGF', perRound: { 1: 5 } }));
    });

    it('KAN IKKE seede perRound ved tilmelding', async () => {
      await createUser('se9f', 'player', 'approved');
      await createGame('se9-spil');
      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se9f').firestore(), 'games', 'se9-spil', 'players', 'se9f'),
        { uid: 'se9f', joinedAt: Timestamp.now(), perRound: { 1: 999 } },
      ));
    });

    // Samme hul som perRound, ét felt senere: opdelingPerRunde er grundlaget for
    // ligaens REGNSKAB (rubrikkerne fra startrunden). Kunne et medlem skrive det
    // selv, kunne han vise 1000 i 1X2-kolonnen i enhver liga — mens stillingen
    // stod uændret (den regnes af perRound), og mergeFields på serveren
    // overskriver det først ved næste genberegning.
    it('KAN IKKE skrive sit eget opdelingPerRunde (ligaens regnskab)', async () => {
      await seedDeltager('se9g', { uid: 'se9g', joinedAt: Timestamp.now() });
      await assertFails(updateDoc(pDoc('se9g'), { opdelingPerRunde: { 20: { p1x2: 1000, chance: 0, combi: 0 } } }));
      await assertFails(updateDoc(pDoc('se9g'), { favoriteTeam: 'AGF', opdelingPerRunde: { 1: { p1x2: 5, chance: 0, combi: 0 } } }));
    });

    it('KAN IKKE seede opdelingPerRunde ved tilmelding', async () => {
      await createUser('se9h', 'player', 'approved');
      await createGame('se9-spil');
      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se9h').firestore(), 'games', 'se9-spil', 'players', 'se9h'),
        { uid: 'se9h', joinedAt: Timestamp.now(), opdelingPerRunde: { 1: { p1x2: 999, chance: 0, combi: 0 } } },
      ));
    });

    it('et deltager-dokument UDEN uid-felt kan stadig opdateres', async () => {
      // Pulje-afregningen kan danne { bonusPoints } med merge på en spiller
      // uden players-dokument. Krævede reglen feltet, kunne den spiller aldrig
      // gemme sit hold igen — og knappen ville bare holde op med at virke.
      await seedDeltager('se9d', { bonusPoints: 12 });
      await assertSucceeds(updateDoc(pDoc('se9d'), { favoriteTeam: 'AGF' }));
    });
  });

  describe('leagueBonusAnswers/{id} — leagueId bundet til spørgsmålet', () => {
    it('et medlem KAN IKKE sætte en FREMMED ligas id på sit eget svar', async () => {
      await createUser('se10', 'player', 'approved');
      await createLeague('se10-min', 'vaert', ['vaert', 'se10']);
      await createLeague('se10-anden', 'fremmed', ['fremmed']);
      await seed('leagueBonus/se-q10', {
        leagueId: 'se10-min', createdBy: 'vaert', type: 'text', label: 'Hvem?',
        facit: null, deadline: Timestamp.fromDate(iMorgen()),
      });

      // Læsereglen giver leagueId'ets manager adgang — et fremmed id inviterer
      // altså en fremmed manager ind i sit eget svar.
      await assertFails(setDoc(
        doc(testEnv.authenticatedContext('se10').firestore(), 'leagueBonusAnswers', 'se-q10_se10'),
        { questionId: 'se-q10', leagueId: 'se10-anden', uid: 'se10', answer: 'Messi' },
      ));
    });
  });
});

// ---------------------------------------------------------------------------
// TESTS: LIGAEN FOR ALLE — games/{g}/leagues/alle (functions-platform/alleLiga.js)
//
// Ejerløs (ownerUid: null) og kodeløs (code: null), oprettet af serveren. De
// eksisterende grene gør den umulig at omdøbe, slette og indløse; fire nye
// vagter lukker resten: id'et kan ikke oprettes af en klient, væggen er kun
// bottens, den giver ingen privatbeskeder — og en aktiv deltager kan melde
// SIG SELV ind igen (præcis «tilføj mig»).
// ---------------------------------------------------------------------------
describe('games/{g}/leagues/alle — ligaen for alle', () => {
  const ALLE = (memberUids) => ({
    name: 'Alle i spillet', ownerUid: null, code: null, memberUids, createdAt: Timestamp.now(),
  });
  async function seedAlle(memberUids, data = ALLE(memberUids)) {
    await createGame('sl');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('leagues').doc('alle').set(data);
    });
  }
  const ligaDoc = (uid, id = 'alle') => doc(testEnv.authenticatedContext(uid).firestore(), 'games', 'sl', 'leagues', id);

  it('en aktiv deltager KAN IKKE oprette en liga under id\'et `alle` — samme payload lykkes under et andet id', async () => {
    await createUser('k1', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'k1');
    const basis = { ownerUid: 'k1', memberUids: ['k1'], name: 'Alle i spillet', code: 'KAPR12' };
    await assertFails(setDoc(ligaDoc('k1', 'alle'), basis));
    await assertSucceeds(setDoc(ligaDoc('k1', 'lgAktiv2'), basis));
  });

  it('et medlem KAN forlade ligaen (null-felterne er uændrede) — og ingen kan omdøbe, sætte startrunde, kode, ejer eller slette', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await seedAlle(['a', 'b']);
    await seedMembership('sl', 'a');
    await seedMembership('sl', 'b');
    await assertFails(updateDoc(ligaDoc('a'), { name: 'Mine venner' }));
    await assertFails(updateDoc(ligaDoc('a'), { startRound: 5 }));
    await assertFails(updateDoc(ligaDoc('a'), { code: 'MIN123' }));
    await assertFails(updateDoc(ligaDoc('a'), { ownerUid: 'a' }));
    await assertFails(deleteDoc(ligaDoc('a')));
    // Forlad og omdøb i SAMME skrivning afvises; forlad alene lykkes.
    await assertFails(updateDoc(ligaDoc('a'), { memberUids: ['b'], name: 'x' }));
    await assertFails(updateDoc(ligaDoc('a'), { memberUids: [] })); // smide andre ud
    await assertSucceeds(updateDoc(ligaDoc('a'), { memberUids: ['b'] }));
  });

  it('en admin (globalAdmin) KAN HELLER IKKE slette eller omdøbe ligaen fra browseren', async () => {
    await createUser('adm', 'globalAdmin', 'approved');
    await seedAlle(['adm']);
    await seedMembership('sl', 'adm');
    await assertFails(deleteDoc(ligaDoc('adm')));
    await assertFails(updateDoc(ligaDoc('adm'), { name: 'Admins liga' }));
  });

  it('MANGLER null-felterne, kan ingen forlade ligaen (evalueringsfejl) — derfor skriver serveren dem eksplicit', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await seedAlle(['a', 'b'], { name: 'Alle i spillet', memberUids: ['a', 'b'], createdAt: Timestamp.now() });
    await seedMembership('sl', 'a');
    await assertFails(updateDoc(ligaDoc('a'), { memberUids: ['b'] }));
  });

  it('SELV-INDMELDING: en aktiv deltager KAN melde præcis sig selv ind (arrayUnion) — uden at kunne læse ligaen først', async () => {
    await createUser('ny', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'ny');
    await assertFails(getDoc(ligaDoc('ny')));
    const { arrayUnion } = await import('firebase/firestore');
    await assertSucceeds(updateDoc(ligaDoc('ny'), { memberUids: arrayUnion('ny') }));
    // Nu medlem: kan læse — og et nyt «tilføj mig» (no-op) afvises.
    await assertSucceeds(getDoc(ligaDoc('ny')));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny', 'ny'] }));
  });

  it('SELV-INDMELDING afvises for: en anden uid, mig + en anden, mig + at smide nogen ud, mig + omdøb/kode/ejer', async () => {
    await createUser('ny', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'ny');
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'fremmed'] }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny', 'fremmed'] }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['ny'] }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'], name: 'Min' }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'], code: 'MIN123' }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'], ownerUid: 'ny' }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'], startRound: 3 }));
    // Kontrol: præcis «tilføj mig» lykkes.
    await assertSucceeds(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'] }));
  });

  it('SELV-INDMELDING afvises for en FORLADT spiller, en afvist bruger og en uden players-dokument', async () => {
    await createUser('fl', 'player', 'approved');
    await createUser('afv', 'player', 'rejected');
    await createUser('ude', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'fl', { forladt: true });
    await seedMembership('sl', 'afv');
    await assertFails(updateDoc(ligaDoc('fl'), { memberUids: ['a', 'fl'] }));
    await assertFails(updateDoc(ligaDoc('afv'), { memberUids: ['a', 'afv'] }));
    await assertFails(updateDoc(ligaDoc('ude'), { memberUids: ['a', 'ude'] }));
    // Kontrol: samme spiller, aktiv igen, lykkes.
    await seedMembership('sl', 'fl');
    await assertSucceeds(updateDoc(ligaDoc('fl'), { memberUids: ['a', 'fl'] }));
  });

  it('SELV-INDMELDING gælder KUN `alle` — ikke en almindelig liga, og ikke et kapret dokument under id\'et', async () => {
    await createUser('ny', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'ny');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const lg = ctx.firestore().collection('games').doc('sl').collection('leagues');
      await lg.doc('privat').set({ name: 'Privat', ownerUid: 'a', code: 'PRIV12', memberUids: ['a'], createdAt: Timestamp.now() });
    });
    await assertFails(updateDoc(ligaDoc('ny', 'privat'), { memberUids: ['a', 'ny'] }));
    // Et dokument under id'et med en ejer (kapret før create-vagten) er ikke ligaen for alle.
    await seedAlle(['a'], { name: 'Kapret', ownerUid: 'a', code: 'KAPR12', memberUids: ['a'], createdAt: Timestamp.now() });
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'] }));
  });

  it('SELV-INDMELDING gælder kun id\'et `alle` — en ejerløs, kodeløs liga under et ANDET id afvises (R6)', async () => {
    await createUser('ny', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'ny');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const lg = ctx.firestore().collection('games').doc('sl').collection('leagues');
      await lg.doc('ejerloes').set(ALLE(['a']));
    });
    await assertFails(updateDoc(ligaDoc('ny', 'ejerloes'), { memberUids: ['a', 'ny'] }));
    // Kontrol: samme dokument under `alle` lykkes.
    await seedAlle(['a']);
    await assertSucceeds(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'] }));
  });

  it('KUN memberUids må ændres: polstring og createdAt afvises ved både selv-indmelding og forlad (Security på 45c21f0)', async () => {
    await createUser('ny', 'player', 'approved');
    await createUser('a', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'ny');
    await seedMembership('sl', 'a');
    const { arrayUnion, arrayRemove } = await import('firebase/firestore');
    // Selv-indmelding med ekstra felt / ny createdAt.
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: arrayUnion('ny'), pad: 'x'.repeat(1000) }));
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: arrayUnion('ny'), createdAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(ligaDoc('ny'), { memberUids: arrayUnion('ny') }));
    // Forlad med ekstra felt / ny createdAt.
    await assertFails(updateDoc(ligaDoc('a'), { memberUids: arrayRemove('a'), pad: 'x'.repeat(1000) }));
    await assertFails(updateDoc(ligaDoc('a'), { memberUids: arrayRemove('a'), createdAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(ligaDoc('a'), { memberUids: arrayRemove('a') }));
  });

  it('forlad en PRIVAT liga med et ekstra felt afvises — forlad alene lykkes (gren b har samme hvidliste)', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createGame('sl');
    await seedMembership('sl', 'b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('leagues').doc('privat')
        .set({ name: 'Privat', ownerUid: 'a', code: 'PRIV12', memberUids: ['a', 'b'], createdAt: Timestamp.now() });
    });
    const { arrayRemove } = await import('firebase/firestore');
    await assertFails(updateDoc(ligaDoc('b', 'privat'), { memberUids: arrayRemove('b'), pad: 'x' }));
    await assertSucceeds(updateDoc(ligaDoc('b', 'privat'), { memberUids: arrayRemove('b') }));
  });

  it('SELV-INDMELDING i et AFSLUTTET spil afvises (D5) — samme kald i et åbent spil lykkes', async () => {
    await createUser('ny', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'ny');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').set({ status: 'finished' }, { merge: true });
    });
    await assertFails(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'] }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').set({ status: 'live' }, { merge: true });
    });
    await assertSucceeds(updateDoc(ligaDoc('ny'), { memberUids: ['a', 'ny'] }));
  });

  it('ingen kan oprette liga-spørgsmål i ligaen for alle — den har ingen ejer', async () => {
    await createUser('a', 'player', 'approved');
    await seedAlle(['a']);
    await seedMembership('sl', 'a');
    const fs = testEnv.authenticatedContext('a').firestore();
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'leagues', 'alle', 'questions', 'q1'), {
      label: 'Hvem vinder?', type: 'text', points: 5, facit: null, deadline: null,
      createdBy: 'a', createdAt: serverTimestamp(),
    }));
  });

  it('VÆGGEN er kun bottens: et medlem KAN læse, men IKKE skrive i `alle` — samme besked lykkes i en privat liga', async () => {
    await createUser('a', 'player', 'approved');
    await seedAlle(['a']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const lg = ctx.firestore().collection('games').doc('sl').collection('leagues');
      await lg.doc('privat').set({ name: 'Privat', ownerUid: 'a', code: 'PRIV12', memberUids: ['a'], createdAt: Timestamp.now() });
      await lg.doc('alle').collection('messages').doc('bot1').set({ uid: 'bot', system: true, text: 'Runde 5', createdAt: Timestamp.now() });
    });
    const fs = testEnv.authenticatedContext('a').firestore();
    await assertSucceeds(getDocs(collection(fs, 'games', 'sl', 'leagues', 'alle', 'messages')));
    const besked = { uid: 'a', text: 'Hej alle!', createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(fs, 'games', 'sl', 'leagues', 'alle', 'messages', 'm1'), besked));
    await assertSucceeds(setDoc(doc(fs, 'games', 'sl', 'leagues', 'privat', 'messages', 'm1'), besked));
  });

  it('PRIVATBESKEDER: ligaen for alle giver ingen kontakt — samme besked via en fælles privat liga lykkes; Tour-ligaen `alle` rammes ikke', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await seedAlle(['a', 'b']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('games').doc('sl').collection('leagues').doc('privat')
        .set({ name: 'Privat', ownerUid: 'a', code: 'PRIV12', memberUids: ['a', 'b'], createdAt: Timestamp.now() });
      // Tour (intet gameId): en top-niveau-liga, der tilfældigvis hedder `alle`.
      await ctx.firestore().collection('leagues').doc('alle')
        .set({ name: 'Tour', ownerUid: 'a', memberUids: ['a', 'b'], joinCode: 'T', createdAt: Timestamp.now() });
    });
    const fs = testEnv.authenticatedContext('a').firestore();
    const msg = (id, ekstra) => setDoc(doc(fs, 'messages', id), {
      participants: ['a', 'b'], conversationId: 'a__b', from: 'a', to: 'b', text: 'Hej', createdAt: Timestamp.now(), ...ekstra,
    });
    await assertFails(msg('m1', { gameId: 'sl', leagueId: 'alle' }));
    await assertSucceeds(msg('m2', { gameId: 'sl', leagueId: 'privat' }));
    await assertSucceeds(msg('m3', { leagueId: 'alle' }));
  });

  it('STILLINGEN: medlemmer af `alle` kan læse hinandens players-dokument via leagueIds — en ikke-medlem kan ikke', async () => {
    await createUser('a', 'player', 'approved');
    await createUser('b', 'player', 'approved');
    await createUser('c', 'player', 'approved');
    await seedAlle(['a', 'b']);
    await seedMembership('sl', 'a', { leagueIds: ['alle'] });
    await seedMembership('sl', 'b', { leagueIds: ['alle', 'privat'] });
    await seedMembership('sl', 'c', { leagueIds: [] });
    const fa = testEnv.authenticatedContext('a').firestore();
    await assertSucceeds(getDocs(query(collection(fa, 'games', 'sl', 'players'), where('leagueIds', 'array-contains-any', ['alle']))));
    await assertSucceeds(getDoc(doc(fa, 'games', 'sl', 'players', 'b')));
    const fc = testEnv.authenticatedContext('c').firestore();
    await assertFails(getDoc(doc(fc, 'games', 'sl', 'players', 'b')));
    // Security-fundet: forespørgslen må kun bygges af MINE leagueIds. Et id fra
    // memberUids, synken endnu ikke har skrevet i mit dokument, afviser HELE
    // forespørgslen — også de ligaer, jeg faktisk har adgang til.
    await assertFails(getDocs(query(collection(fc, 'games', 'sl', 'players'), where('leagueIds', 'array-contains-any', ['alle']))));
  });
});
