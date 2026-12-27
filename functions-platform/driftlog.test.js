// Tests for driftlog — statusfladen må ALDRIG lyve:
// værste niveau vinder, manuelle kørsler rører ikke skemaets puls, og en
// alarm genåbner, når hændelsen ses igen.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { statusSamler, meldAlarm, loesDriftAlarmer, loesAlarmerAfType, kvitteringFor, vaerste, ALARM_TYPER, alarmTitel, alarmHast } = require('./driftlog');
import { readFileSync } from 'node:fs';

const FieldValue = { serverTimestamp: () => ({ __ts: true }) };

function fakeDb() {
  const docs = new Map();
  const key = (col, id) => `${col}/${id}`;
  const colObj = (col) => ({
    doc: (id) => ({
      __key: key(col, id),
      async get() {
        const d = docs.get(key(col, id));
        return { exists: d != null, data: () => d };
      },
      async set(data, opts) {
        if (opts?.merge !== true) throw new Error('set uden merge');
        docs.set(key(col, id), { ...(docs.get(key(col, id)) || {}), ...data });
      },
    }),
    where(felt, op, vaerdi) {
      const filtre = [[felt, vaerdi]];
      const self = {
        where(f2, o2, v2) { filtre.push([f2, v2]); return self; },
        async get() {
          const hits = [...docs.entries()]
            .filter(([k]) => k.startsWith(`${col}/`))
            .filter(([, d]) => filtre.every(([f, v]) => (d[f] ?? null) === v))
            .map(([k, d]) => ({ ref: colObj(col).doc(k.slice(col.length + 1)), data: () => d }));
          return { docs: hits };
        },
      };
      return self;
    },
  });
  return {
    _docs: docs,
    collection: colObj,
    batch() {
      const ops = [];
      return {
        set(ref, data, opts) {
          if (opts?.merge !== true) throw new Error('batch.set uden merge');
          ops.push({ ref, data });
        },
        async commit() { for (const o of ops) await o.ref.set(o.data, { merge: true }); },
      };
    },
  };
}

describe('statusSamler', () => {
  it('værste niveau vinder — en grøn tabel-synk må ikke overskrive en rød resultat-synk', async () => {
    const db = fakeDb();
    const st = statusSamler({ type: 'sweep', gameId: 'sl' });
    st.fejl('Resultat-synken fejlede: HTTP 500');
    st.ok('Tabellen: 12 hold, uændret.', { rows: 12 });
    await st.skriv(db, FieldValue, { nowMs: 1000, naesteForventetFoerMs: 5000 });
    const doc = db._docs.get('driftlog/sweep-sl');
    expect(doc.niveau).toBe('fejl');
    expect(doc.besked).toContain('Resultat-synken fejlede');
    expect(doc.besked).toContain('Tabellen');
    expect(doc.koertAt).toBe(1000);
    expect(doc.naesteForventetFoer).toBe(5000);
  });

  it('en MANUEL kørsel rører hverken koertAt eller naesteForventetFoer — et klik må ikke skjule et dødt skema', async () => {
    const db = fakeDb();
    const skema = statusSamler({ type: 'kickoff', gameId: 'pl' });
    skema.ok('0 rettet.');
    await skema.skriv(db, FieldValue, { nowMs: 1000, naesteForventetFoerMs: 9000 });
    const manuel = statusSamler({ type: 'kickoff', gameId: 'pl' });
    manuel.ok('Manuel tør-kørsel.');
    await manuel.skriv(db, FieldValue, { kilde: 'manuel', nowMs: 8000 });
    const doc = db._docs.get('driftlog/kickoff-pl');
    expect(doc.koertAt).toBe(1000); // skemaets puls står urørt
    expect(doc.naesteForventetFoer).toBe(9000);
    expect(doc.senesteKilde).toBe('manuel');
  });

  it('vaerste er en total orden', () => {
    expect(vaerste('ok', 'advarsel')).toBe('advarsel');
    expect(vaerste('fejl', 'advarsel')).toBe('fejl');
    expect(vaerste('ok', 'ok')).toBe('ok');
  });
});

describe('naesteKoerselFoerMs — kadencen, "forsinket"-dommen hviler på', () => {
  const { naesteKoerselFoerMs } = require('./driftlog');
  const SWEEP = [2, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
  const dk = (s) => Date.parse(s); // ISO med eksplicit offset

  it('almindelig eftermiddag: 13:30 DK → næste 14:25 + 45 min slæk = 15:10', () => {
    const ud = naesteKoerselFoerMs(dk('2026-08-14T13:30:00+02:00'), { timer: SWEEP });
    expect(Math.abs(ud - dk('2026-08-14T15:10:00+02:00'))).toBeLessThan(90 * 1000);
  });

  it('nathullet: 23:30 DK → næste er 02:25 NÆSTE dag (+45) — ikke en tærskel, der lyser rødt hele natten', () => {
    const ud = naesteKoerselFoerMs(dk('2026-08-14T23:30:00+02:00'), { timer: SWEEP });
    expect(Math.abs(ud - dk('2026-08-15T03:10:00+02:00'))).toBeLessThan(90 * 1000);
  });

  it('efterårs-tilbagefald (25/10-2026, 02 findes to gange): rammer den FØRSTE 02:25 — sommertidens', () => {
    // Fra 00:30 DK (sommertid, +02): første vægur-02:25 er 02:25 CEST = 00:25Z.
    const ud = naesteKoerselFoerMs(dk('2026-10-25T00:30:00+02:00'), { timer: SWEEP });
    expect(Math.abs(ud - (Date.parse('2026-10-25T00:25:00Z') + 45 * 60000))).toBeLessThan(90 * 1000);
  });

  it('forårs-spring (28/3-2027, 02 findes ikke): forventningen hopper til 13:25 — som cron også gør', () => {
    const ud = naesteKoerselFoerMs(dk('2027-03-28T00:30:00+01:00'), { timer: SWEEP });
    expect(Math.abs(ud - dk('2027-03-28T14:10:00+02:00'))).toBeLessThan(90 * 1000);
  });
});

describe('meldAlarm + loesDriftAlarmer', () => {
  it('samme hændelse bliver til ÉT dokument med antal — og genåbner efter løsning', async () => {
    const db = fakeDb();
    // daempMs: 0 her — dæmpningen har sin egen test nedenfor.
    const a = { type: 'strandet', gameId: 'pl', kampId: 'r1-101', besked: 'Kampen mangler facit.', daempMs: 0 };
    await meldAlarm(db, FieldValue, { ...a, nowMs: 1 });
    await meldAlarm(db, FieldValue, { ...a, nowMs: 2 });
    const id = 'pl_r1-101_strandet';
    expect(db._docs.get(`driftAlarmer/${id}`).antal).toBe(2);
    expect(db._docs.get(`driftAlarmer/${id}`).foersteSetAt).toBe(1);
    // Løses automatisk, når hændelsen ikke længere ses…
    await loesDriftAlarmer(db, FieldValue, { type: 'strandet', gameId: 'pl', aktuelleKampIds: [], nowMs: 3 });
    expect(db._docs.get(`driftAlarmer/${id}`).loestAt).toBe(3);
    // …og GENÅBNER, hvis den ses igen — en gammel kvittering må ikke dække en ny hændelse.
    await meldAlarm(db, FieldValue, { ...a, nowMs: 4 });
    expect(db._docs.get(`driftAlarmer/${id}`).loestAt).toBeNull();
    expect(db._docs.get(`driftAlarmer/${id}`).antal).toBe(3);
  });

  it('dæmper genskrivning af en NYLIGT set åben alarm — men aldrig en genåbning', async () => {
    const db = fakeDb();
    const a = { type: 'strandet', gameId: 'pl', kampId: 'r1-101', besked: 'x' };
    await meldAlarm(db, FieldValue, { ...a, nowMs: 0 });
    // Set igen efter 1 time (< 6t-dæmpningen): ingen skrivning, antal står.
    await meldAlarm(db, FieldValue, { ...a, nowMs: 3600 * 1000 });
    expect(db._docs.get('driftAlarmer/pl_r1-101_strandet').antal).toBe(1);
    // Løst — og set igen kort efter: genåbningen må ALDRIG dæmpes.
    await loesDriftAlarmer(db, FieldValue, { type: 'strandet', gameId: 'pl', aktuelleKampIds: [], nowMs: 2 * 3600 * 1000 });
    await meldAlarm(db, FieldValue, { ...a, nowMs: 3 * 3600 * 1000 });
    expect(db._docs.get('driftAlarmer/pl_r1-101_strandet').loestAt).toBeNull();
  });

  it('lukker IKKE en alarm, hvis hændelse stadig ses', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, { type: 'strandet', gameId: 'pl', kampId: 'r1-101', besked: 'x', nowMs: 1 });
    const { lukket } = await loesDriftAlarmer(db, FieldValue, {
      type: 'strandet', gameId: 'pl', aktuelleKampIds: ['r1-101'], nowMs: 2,
    });
    expect(lukket).toBe(0);
    expect(db._docs.get('driftAlarmer/pl_r1-101_strandet').loestAt).toBeNull();
  });
});

// Alarm-teksten er fladens eneste vej fra "rød alarm" til "hvad gør jeg" —
// den navngiver en knap og en fane. Testen binder strengen: omdøbes knappen
// eller fanen, skal denne rettes I SAMME PR (ellers sender alarmen ejeren
// efter en flade, der ikke findes — fejlen fra 'Korrekt er ikke komplet').
describe('strandetBesked', () => {
  const { strandetBesked } = require('./driftlog');
  const KAMP = { round: 5, home: 'AGF', away: 'OB', kickoff: new Date('2026-09-01T17:00:00Z') };

  it('med synk: navngiver kampen, konsekvensen, synk-knappen og hånd-knappen', () => {
    const b = strandetBesked('r5-agf-ob');
    expect(b).toContain('r5-agf-ob');
    expect(b).toContain('point er ikke afregnet');
    expect(b).toContain('⬇️ Synk resultater nu');
    expect(b).toContain('🗓️ Spil-tidsplan');
    // Knappen finder som regel intet i netop alarm-scenariet (sweep'et har
    // selv skannet) — næste skridt SKAL stå der, ellers er alarmen en løkke.
    expect(b).toContain('✍️ Sæt eller ret facit i hånden');
    // Den gamle henvisning pegede på en vej, der kun gik gennem konsollen.
    expect(b).not.toContain('admin-guiden');
  });

  it('lover ikke, at synk-knappen løser det — kilden kan mangle facit', () => {
    expect(strandetBesked('x')).toMatch(/finder den intet/);
  });

  it('holdnavne og runde står i teksten, når kampen er med', () => {
    expect(strandetBesked('r5-agf-ob', { kamp: KAMP })).toContain('Kampen AGF – OB, runde 5 (r5-agf-ob) mangler facit');
  });

  // Et spil uden kilde har ingen "Synk resultater nu"-knap. At nævne den ville
  // sende ejeren efter en flade, der ikke findes for netop det spil.
  it('uden synk: nævner IKKE synk-knappen, men hånd-knappen og fanen', () => {
    const b = strandetBesked('r1-1', { harSynk: false, kamp: KAMP });
    expect(b).toContain('ingen resultat-synk');
    expect(b).toContain('✍️ Sæt eller ret facit i hånden');
    expect(b).toContain('🗓️ Spil-tidsplan');
    expect(b).not.toContain('Synk resultater nu');
    expect(b).not.toContain('admin-guiden');
  });

  // I PRODUKTION er kickoff et Firestore Timestamp, ikke en Date. new Date()
  // af et Timestamp giver NaN — uden toMillis-grenen ville HVER strandet kamp
  // i drift få teksten "intet læseligt kickoff" og sende ejeren efter et
  // kickoff, der er fint. Alle de andre tests bruger new Date, så denne er
  // den eneste, der bærer grenen (fundet ved mutation).
  it('et Firestore Timestamp (toMillis) er et læseligt kickoff', () => {
    const ts = { toMillis: () => Date.parse('2026-09-01T17:00:00Z') };
    for (const harSynk of [true, false]) {
      const b = strandetBesked('r5-agf-ob', { harSynk, kamp: { ...KAMP, kickoff: ts } });
      expect(b).toContain('Kampen AGF – OB, runde 5 (r5-agf-ob) mangler facit længe efter kickoff');
      expect(b).not.toMatch(/læseligt kickoff|Ret kickoff/);
    }
  });

  // QC-fundet (superligaSync.js: strandedMatches melder kickoff:null straks).
  // Facit i hånden afviser en sådan kamp, så teksten må ikke sende ejeren dertil.
  it('uden kickoff: remediet er kickoff — ikke facit, og ikke synk-knappen', () => {
    for (const harSynk of [true, false]) {
      const b = strandetBesked('r7-x', { harSynk, kamp: { round: 7, kickoff: null } });
      expect(b).toMatch(/intet læseligt kickoff/);
      expect(b).toContain('Synk kamptider nu');
      expect(b).not.toContain('Sæt eller ret facit');
      expect(b).not.toContain('Synk resultater nu');
    }
    expect(strandetBesked('r7-x', { kamp: { kickoff: 'skrald' } })).toMatch(/intet læseligt kickoff/);
  });
});

// Påmindelses-jobbets kadence ('0 9 * * *' + 45 min slæk — timer:[9]/minut:0
// SKAL følges ad med cron-udtrykket i index.js). Samme ±90s-vindue som
// sweep-testene: scanningen er minut-opløst, så et eksakt toBe ville binde
// testen til scanningens afrunding, ikke kadencen.
describe('naesteKoerselFoerMs — dagligt 09-job (påmindelser)', () => {
  const { naesteKoerselFoerMs } = require('./driftlog');
  const dk = (s) => Date.parse(s);
  const KADENCE = { timer: [9], minut: 0, slaekMin: 45 };

  it('kl. 10 DK → næste er 09:00 NÆSTE dag + 45 min slæk = 09:45 (≈23 t 45 min)', () => {
    const ud = naesteKoerselFoerMs(dk('2026-08-23T10:00:00+02:00'), KADENCE);
    expect(Math.abs(ud - dk('2026-08-24T09:45:00+02:00'))).toBeLessThan(90 * 1000);
  });

  it('kl. 08 DK → SAMME dags 09:45 — tærsklen må ikke springe en hel dag frem', () => {
    const ud = naesteKoerselFoerMs(dk('2026-08-23T08:00:00+02:00'), KADENCE);
    expect(Math.abs(ud - dk('2026-08-23T09:45:00+02:00'))).toBeLessThan(90 * 1000);
  });

  it('hen over efterårs-tilbagefaldet (25/10-2026): 09:45 i VINTERTID (+01), ikke 25 timer ude', () => {
    // Fra 24/10 kl. 12 CEST (+02) er næste 09:00 den 25/10 — som er CET (+01).
    const ud = naesteKoerselFoerMs(dk('2026-10-24T12:00:00+02:00'), KADENCE);
    expect(Math.abs(ud - dk('2026-10-25T09:45:00+01:00'))).toBeLessThan(90 * 1000);
  });
});

// tal på ADVARSEL og FEJL. Netop på nedbruds-linjen bærer den {sent, fejlede}
// — og dér blev de tavst tabt, fordi kun ok() tog imod dem. Fjernes
// Object.assign fra de to grene, bliver denne rød (TM-fund: den overlevede før).
describe('statusSamler — tal følger med på alle niveauer', () => {
  const { statusSamler } = require('./driftlog');
  const FieldValue = { serverTimestamp: () => '@ts' };
  const fake = () => {
    const docs = new Map();
    return {
      _docs: docs,
      collection: () => ({ doc: (id) => ({ set: async (d) => docs.set(id, d) }) }),
    };
  };

  it('skriver tal fra advarsel()', async () => {
    const db = fake();
    const st = statusSamler({ type: 'reminder', gameId: 'sl' });
    st.advarsel('delvist nedbrud', { sent: 3, fejlede: 2 });
    await st.skriv(db, FieldValue);
    expect(db._docs.get('reminder-sl').tal).toEqual({ sent: 3, fejlede: 2 });
  });

  it('skriver tal fra fejl()', async () => {
    const db = fake();
    const st = statusSamler({ type: 'reminder', gameId: 'pl' });
    st.fejl('totalt nedbrud', { sent: 0, fejlede: 5 });
    await st.skriv(db, FieldValue);
    expect(db._docs.get('reminder-pl').tal).toEqual({ sent: 0, fejlede: 5 });
    expect(db._docs.get('reminder-pl').niveau).toBe('fejl');
  });
});

// loesDriftAlarmer må kun lukke SIN egen type. Det er første gang to typer
// deler mekanismen for samme spil (strandet auto-lukker, livetavs må ALDRIG),
// og krydsisolationen var load-bearing uden at være bevist: fjernes
// .where('type','==',type), overlevede mutationen før (TM-fund).
describe('loesDriftAlarmer lukker kun sin egen type', () => {
  it('en åben livetavs-alarm røres ikke, når strandet-alarmer lukkes', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, {
      type: 'strandet', gameId: 'sl', kampId: 'r5-a-b', besked: 'strandet', nowMs: 1,
    });
    await meldAlarm(db, FieldValue, {
      type: 'livetavs', gameId: 'sl', kampId: null, besked: 'pulsen står stille',
      kraeverKvittering: true, nowMs: 1,
    });

    // Sweep'et melder, at ingen kampe strander længere.
    const { lukket } = await loesDriftAlarmer(db, FieldValue, {
      type: 'strandet', gameId: 'sl', aktuelleKampIds: [], nowMs: 2,
    });

    expect(lukket).toBe(1);
    expect(db._docs.get('driftAlarmer/sl_r5-a-b_strandet').loestAt).toBe(2);
    // Den, ejeren skal kvittere for, står stadig åben.
    expect(db._docs.get('driftAlarmer/sl_livetavs').loestAt).toBeNull();
  });
});

// ── mailetAt: postbudets «send igen»-flag ──────────────────────────────────
// Flaget skal nulstilles ved HVER overgang, der kræver opmærksomhed igen —
// ny alarm, genåbning efter løsning OG ny forekomst efter kvittering. Alarmer
// med kvitteringskrav får aldrig loestAt (QC/Security på planen), så «kun ved
// genåbning» ville gøre dem tavse for evigt efter første kvittering.
describe('meldAlarm — mailetAt og titel', () => {
  const T = 6 * 3600 * 1000;
  const a = (over = {}) => ({ type: 'kickoff48t', gameId: 'sl', kampId: 'k1', besked: 'x', kraeverKvittering: true, ...over });

  it('skriver mailetAt: null EKSPLICIT ved oprettelse — og en titel fra typen', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 }));
    const doc = db._docs.get('driftAlarmer/sl_k1_kickoff48t');
    expect(doc).toHaveProperty('mailetAt', null);
    expect(Object.keys(doc)).toContain('mailetAt');
    expect(doc.titel).toBe('Kamp flyttet til under 48 timer');
  });

  it('en KVITTERET alarm, der opstår igen efter dæmpningen, får mailetAt nulstillet (og kvitteretAt)', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 }));
    await db.collection('driftAlarmer').doc('sl_k1_kickoff48t').set({ mailetAt: 2000, kvitteretAt: 3000 }, { merge: true });
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 + T + 1 }));
    const doc = db._docs.get('driftAlarmer/sl_k1_kickoff48t');
    expect(doc.mailetAt).toBeNull();
    expect(doc.kvitteretAt).toBeNull();
    expect(doc.antal).toBe(2);
  });

  it('en genåbning efter LØSNING nulstiller mailetAt', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, a({ type: 'strandet', kraeverKvittering: false, nowMs: 1000 }));
    await db.collection('driftAlarmer').doc('sl_k1_strandet').set({ mailetAt: 2000, loestAt: 2500 }, { merge: true });
    await meldAlarm(db, FieldValue, a({ type: 'strandet', kraeverKvittering: false, nowMs: 3000 }));
    const doc = db._docs.get('driftAlarmer/sl_k1_strandet');
    expect(doc.mailetAt).toBeNull();
    expect(doc.loestAt).toBeNull();
  });

  it('en åben, UKVITTERET gentagelse (ikke dæmpet) beholder sit mailetAt — den er allerede mailet', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 }));
    await db.collection('driftAlarmer').doc('sl_k1_kickoff48t').set({ mailetAt: 2000 }, { merge: true });
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 + T + 1 }));
    expect(db._docs.get('driftAlarmer/sl_k1_kickoff48t').mailetAt).toBe(2000);
  });

  it('en DÆMPET genskrivning rører intet — hverken mailetAt eller antal', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 }));
    await db.collection('driftAlarmer').doc('sl_k1_kickoff48t').set({ mailetAt: 2000 }, { merge: true });
    await meldAlarm(db, FieldValue, a({ nowMs: 1000 + T - 1 }));
    const doc = db._docs.get('driftAlarmer/sl_k1_kickoff48t');
    expect(doc.mailetAt).toBe(2000);
    expect(doc.antal).toBe(1);
  });

  it('daempMs: 0 (test-alarmen) genskriver straks — men nulstiller kun mailetAt, hvis den forrige var kvitteret/løst', async () => {
    const db = fakeDb();
    const t = (nowMs) => meldAlarm(db, FieldValue, { type: 'test', gameId: null, kampId: 'u1', besked: 'x', kraeverKvittering: true, nowMs, daempMs: 0 });
    await t(1000);
    await db.collection('driftAlarmer').doc('u1_test').set({ mailetAt: 1500 }, { merge: true });
    await t(1600);
    expect(db._docs.get('driftAlarmer/u1_test').mailetAt).toBe(1500);
    await db.collection('driftAlarmer').doc('u1_test').set({ kvitteretAt: 1700, loestAt: 1700 }, { merge: true });
    await t(1800);
    const doc = db._docs.get('driftAlarmer/u1_test');
    expect(doc.mailetAt).toBeNull();
    expect(doc.antal).toBe(3);
  });
});

describe('loesAlarmerAfType — lukker på tværs af spil', () => {
  it('lukker alarmer af typen, hvis kampId ikke længere er aktuel — uanset gameId (også null)', async () => {
    const db = fakeDb();
    const m = (gameId, kampId, nowMs) => meldAlarm(db, FieldValue, { type: 'koersel', gameId, kampId, besked: 'x', nowMs });
    await m('sl', 'sweep-sl', 1000);
    await m(null, 'reminder-x', 1000);
    await m('pl', 'kickoff-pl', 1000);
    const { lukket } = await loesAlarmerAfType(db, FieldValue, { type: 'koersel', aktuelleKampIds: ['kickoff-pl'], nowMs: 5000 });
    expect(lukket).toBe(2);
    expect(db._docs.get('driftAlarmer/sl_sweep-sl_koersel').loestAt).toBe(5000);
    expect(db._docs.get('driftAlarmer/reminder-x_koersel').loestAt).toBe(5000);
    expect(db._docs.get('driftAlarmer/pl_kickoff-pl_koersel').loestAt).toBeNull();
  });

  it('rører ikke andre typer', async () => {
    const db = fakeDb();
    await meldAlarm(db, FieldValue, { type: 'strandet', gameId: 'sl', kampId: 'k9', besked: 'x', nowMs: 1000 });
    const { lukket } = await loesAlarmerAfType(db, FieldValue, { type: 'koersel', aktuelleKampIds: [], nowMs: 5000 });
    expect(lukket).toBe(0);
    expect(db._docs.get('driftAlarmer/sl_k9_strandet').loestAt).toBeNull();
  });
});

describe('ALARM_TYPER — titel og hast ét sted', () => {
  it('kendt type: dansk titel og hast; ukendt type: typen selv og «andet» — den forsvinder ikke', () => {
    expect(alarmTitel('strandet')).toBe('Kamp mangler facit');
    expect(alarmHast('kickoff48t')).toBe('haster');
    expect(alarmHast('detaljerLukket')).toBe('udvikler');
    expect(alarmTitel('nytMaskineri')).toBe('nytMaskineri');
    expect(alarmHast('nytMaskineri')).toBe('andet');
    expect(alarmHast('test')).toBe('test');
    // D9.4 (ejerens valg 3/11): en dag uden kampe kan ikke tippes — det haster.
    expect(alarmTitel('faseKampe')).toBe('Kampe mangler i næste fase');
    expect(alarmHast('faseKampe')).toBe('haster');
  });

  it('DÆKKER hver alarm-type, serveren faktisk melder — og melder ikke typer, der ikke findes (tripwire begge veje)', () => {
    // index.js kan ikke importeres i en test — så læs kilden. Samme mønster som
    // strandetBesked-vagten: koden er sandheden, ikke en håndskrevet liste.
    const kilder = ['./index.js', './superligaSync.js', './postbud.js', './facitVagt.js', './gameScoring.js', './kildeKvote.js', './gameLeagues.js']
      .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
    // `meld(` er den injicerede meldAlarm i superligaSync.tjekLivePuls.
    const alarmTyper = new Set([...kilder.matchAll(/\b(?:meldAlarm|meld)\([^)]*?type: '([A-Za-z0-9]+)'/gs)].map((m) => m[1]));
    // Regex'en kan ikke miste typer tavst: den skal finde PRÆCIS de typer,
    // tabellen kender (QC: «>= 8» lod fire typer forsvinde med grøn test).
    expect([...alarmTyper].sort()).toEqual(Object.keys(ALARM_TYPER).sort());
  });

  it('kvitteringFor: en TEST-alarm lukkes også (loestAt) — ægte alarmer får kun kvitteretAt', () => {
    expect(kvitteringFor('test', 'u1', 5000)).toEqual({ kvitteretAt: 5000, kvitteretAf: 'u1', loestAt: 5000 });
    expect(kvitteringFor('kickoff48t', 'u1', 5000)).toEqual({ kvitteretAt: 5000, kvitteretAf: 'u1' });
    expect(kvitteringFor(undefined, 'u1', 5000)).not.toHaveProperty('loestAt');
  });

  it('tvingMail nulstiller mailetAt, SELV om den forrige hverken var kvitteret eller løst (test-alarmen)', async () => {
    const db = fakeDb();
    const t = (over) => meldAlarm(db, FieldValue, { type: 'test', gameId: null, kampId: 'u1', besked: 'x', kraeverKvittering: true, daempMs: 0, ...over });
    await t({ nowMs: 1000 });
    await db.collection('driftAlarmer').doc('u1_test').set({ mailetAt: 1500 }, { merge: true });
    await t({ nowMs: 1600 });
    expect(db._docs.get('driftAlarmer/u1_test').mailetAt).toBe(1500);
    await t({ nowMs: 1700, tvingMail: true });
    expect(db._docs.get('driftAlarmer/u1_test').mailetAt).toBeNull();
  });

  // Tillæg efter mutationstest (TM): de nye typers hast og titel overlevede
  // at blive vendt med alt grønt. Hast afgør ordet forrest i emnet og
  // rækkefølgen i mailen. postbud HASTER (en mail, der ikke kan sendes, skal
  // ses først); koersel/koerselFejl er «i dag» (Spilfører: en enkelt natlig
  // forsinkelse må ikke lære ejeren at ignorere ordet «haster»).
  it('postbud HASTER; koersel og koerselFejl er «i dag»; test er «test» — og titlerne er dem, mailen og kortet viser', () => {
    expect(alarmHast('koersel')).toBe('idag');
    expect(alarmHast('koerselFejl')).toBe('idag');
    expect(alarmHast('postbud')).toBe('haster');
    expect(alarmHast('test')).toBe('test');
    expect(alarmTitel('koersel')).toBe('En kørsel er forsinket');
    expect(alarmTitel('koerselFejl')).toBe('En kørsel fejlede');
    expect(alarmTitel('postbud')).toBe('Alarm-mailen kunne ikke sendes');
    expect(alarmTitel('test')).toBe('Test-alarm');
  });

  it('hver type har en titel og en hast, mailen kender — en tastefejl i hast ville smide alarmen ud af mailen', () => {
    for (const [type, v] of Object.entries(ALARM_TYPER)) {
      expect(v.titel, type).toBeTruthy();
      expect(['haster', 'idag', 'udvikler', 'test'], type).toContain(v.hast);
    }
  });
});
