import { describe, it, expect } from 'vitest';
import { topRows, koblPlatformUid, rankRows, emailsFor, platformUids } from './export-legacy-league-results.mjs';

describe('topRows', () => {
  it('bærer det gamle uid med til koblingen — og intet andet end rang, navn og point', () => {
    const rows = rankRows([
      { uid: 'g1', name: 'Nr. 1', points: 103.04, ekstra: 'x' },
      { uid: 'g2', name: 'Bibamus', points: 100 },
    ]);
    expect(topRows(rows)).toEqual([
      { rank: 1, name: 'Nr. 1', legacyUid: 'g1', points: 103 },
      { rank: 2, name: 'Bibamus', legacyUid: 'g2', points: 100 },
    ]);
  });
});

describe('koblPlatformUid', () => {
  // Hændelsen 28/11: Tour-vinderen hed «Nr. 1», VM-vinderen «No1.» — samme
  // person, to apps, to uid'er. Kun e-mailen binder dem sammen.
  const tourMails = new Map([['t-nr1', 'Vinder@Eks.dk'], ['t-bib', 'bib@eks.dk']]);
  const vmMails = new Map([['v-no1', 'vinder@eks.dk ']]);
  const platform = new Map([['vinder@eks.dk', 'P1'], ['bib@eks.dk', 'P2']]);

  it('samme person i begge apps får SAMME platform-uid, uanset navn og store bogstaver', () => {
    const tour = koblPlatformUid([{ rank: 1, name: 'Nr. 1', legacyUid: 't-nr1', points: 103 }], tourMails, platform);
    const vm = koblPlatformUid([{ rank: 1, name: 'No1.', legacyUid: 'v-no1', points: 342 }], vmMails, platform);
    expect(tour[0].uid).toBe('P1');
    expect(vm[0].uid).toBe('P1');
  });

  it('skriver aldrig e-mailen eller det gamle uid — kun platformens uid', () => {
    const [r] = koblPlatformUid([{ rank: 2, name: 'Bibamus', legacyUid: 't-bib', points: 100 }], tourMails, platform);
    expect(r).toEqual({ rank: 2, name: 'Bibamus', points: 100, uid: 'P2' });
    expect(JSON.stringify(r)).not.toMatch(/@|t-bib/);
  });

  it('ukendt på platformen, uden e-mail eller uden gammelt uid → uid null (navnet står tilbage)', () => {
    const ud = koblPlatformUid([
      { rank: 1, name: 'A', legacyUid: 'ukendt', points: 1 },
      { rank: 2, name: 'B', legacyUid: null, points: 1 },
      { rank: 3, name: 'C', legacyUid: 't-x', points: 1 },
    ], new Map([['t-x', 'ingen@eks.dk']]), platform);
    expect(ud.map((r) => r.uid)).toEqual([null, null, null]);
    expect(ud.map((r) => r.name)).toEqual(['A', 'B', 'C']);
  });
});

// Falsk Auth: getUsers tager højst 100 identifikatorer (som firebase-admin) og
// svarer med dem, den kender. Kaldene gemmes, så bidderne kan efterprøves.
function falskAuth(brugere) {
  const kald = [];
  return {
    kald,
    async getUsers(ids) {
      if (ids.length > 100) throw new Error('over 100 identifikatorer');
      kald.push(ids.length);
      const users = ids.flatMap((id) => brugere.filter((b) => (id.uid ? b.uid === id.uid
        : String(b.email || '').toLowerCase() === id.email)));
      return { users, notFound: [] };
    },
  };
}

describe('emailsFor / platformUids (opslagene bag koblingen)', () => {
  it('150 uid\'er slås op i bidder af højst 100; brugere uden e-mail udelades', async () => {
    const brugere = Array.from({ length: 150 }, (_, i) => ({ uid: `u${i}`, email: i === 7 ? undefined : `p${i}@eks.dk` }));
    const auth = falskAuth(brugere);
    const ud = await emailsFor(auth, [...brugere.map((b) => b.uid), 'u1', null]);
    expect(auth.kald).toEqual([100, 50]);
    expect(ud.size).toBe(149);
    expect(ud.has('u7')).toBe(false);
  });

  it('platformens e-mail med store bogstaver kobles stadig — nøglen er små bogstaver', async () => {
    const auth = falskAuth([{ uid: 'P1', email: 'Vinder@Eks.DK' }]);
    const ud = await platformUids(auth, [' vinder@eks.dk ', 'VINDER@eks.dk']);
    expect(auth.kald).toEqual([1]); // samme adresse slås kun op én gang
    expect([...ud.entries()]).toEqual([['vinder@eks.dk', 'P1']]);
    // Og hele vejen: koblingen finder P1 for en gammel række med en tredje stavemåde.
    const [r] = koblPlatformUid([{ rank: 1, name: 'Nr. 1', legacyUid: 'g', points: 1 }], new Map([['g', 'VINDER@EKS.dk']]), ud);
    expect(r.uid).toBe('P1');
  });
});
