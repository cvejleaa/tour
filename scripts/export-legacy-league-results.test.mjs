import { describe, it, expect } from 'vitest';
import { topRows, koblPlatformUid, rankRows } from './export-legacy-league-results.mjs';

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
