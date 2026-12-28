import { describe, it, expect } from 'vitest';
import {
  parseRecipients, godkendtMedMail, forgaengerModtagere, invitationsEmne, invitationsIntro,
} from './broadcastUtils';

describe('parseRecipients', () => {
  it('splitter på komma, semikolon, mellemrum og linjeskift', () => {
    const { valid } = parseRecipients('a@x.dk, b@x.dk; c@x.dk\nd@x.dk e@x.dk');
    expect(valid).toEqual(['a@x.dk', 'b@x.dk', 'c@x.dk', 'd@x.dk', 'e@x.dk']);
  });

  it('skiller gyldige fra ugyldige', () => {
    const { valid, invalid } = parseRecipients('ok@x.dk, ikke-en-mail, mangler@');
    expect(valid).toEqual(['ok@x.dk']);
    expect(invalid).toEqual(['ikke-en-mail', 'mangler@']);
  });

  it('dedupliker uafhængigt af store/små bogstaver', () => {
    const { valid } = parseRecipients('Mor@X.dk, mor@x.dk, MOR@x.DK');
    expect(valid).toEqual(['Mor@X.dk']);
  });

  it('tom/whitespace giver tomme lister', () => {
    expect(parseRecipients('   \n ')).toEqual({ valid: [], invalid: [] });
    expect(parseRecipients('')).toEqual({ valid: [], invalid: [] });
  });
});

// ---------------------------------------------------------------------------
// Invitationen til et spils forgængers deltagere (PL-foråret ← efteråret).
// ---------------------------------------------------------------------------

describe('godkendtMedMail — ét prædikat for begge deltager-knapper', () => {
  it('kun godkendt OG med adresse', () => {
    expect(godkendtMedMail({ status: 'approved', email: 'a@x.dk' })).toBe(true);
    expect(godkendtMedMail({ status: 'approved' })).toBe(false);
    expect(godkendtMedMail({ status: 'approved', email: '' })).toBe(false);
    expect(godkendtMedMail({ status: 'pending', email: 'a@x.dk' })).toBe(false);
    expect(godkendtMedMail({ status: 'rejected', email: 'a@x.dk' })).toBe(false);
    expect(godkendtMedMail(null)).toBe(false);
  });

  it('HELE feltet skal være ÉN gyldig adresse — en forgiftet kontakt bliver ikke til flere modtagere (Security)', () => {
    // userContacts-reglerne validerer ikke e-mailen: en spiller kan skrive
    // flere adresser i sit eget felt, og parseRecipients splitter dem igen.
    for (const gift of ['mig@x.dk offer1@y.dk', 'mig@x.dk,offer@y.dk', 'mig@x.dk;offer@y.dk', 'mig@x.dk\noffer@y.dk', 'ikke-en-adresse', ' a@x.dk']) {
      expect(godkendtMedMail({ status: 'approved', email: gift })).toBe(false);
    }
    expect(godkendtMedMail({ status: 'approved', email: { toString: () => 'a@x.dk' } })).toBe(false);
  });
});

describe('forgaengerModtagere', () => {
  const u = (id, extra = {}) => ({ id, displayName: id.toUpperCase(), status: 'approved', email: `${id}@x.dk`, ...extra });
  const base = {
    forgaengerUids: ['a', 'b', 'c', 'd', 'e', 'f', 'm', 'a'],
    spilUids: ['b', 'z'],
    spilForladteUids: ['c'],
    users: [u('a'), u('b'), u('c'), u('d', { emailOptOut: true }), u('e', { status: 'rejected' }), u('f', { email: undefined }), u('z')],
    klar: true,
  };

  it('forgænger MINUS spillets, forladte, ukendte, ikke-godkendte, uden mail og fravalgte — hver for sig', () => {
    const r = forgaengerModtagere(base);
    expect(r.emails).toEqual(['a@x.dk']);
    expect(r.modtagere).toEqual([{ uid: 'a', navn: 'A', email: 'a@x.dk' }]);
    expect(r.udeladt).toEqual({
      alleredeMed: [{ uid: 'b', navn: 'B' }],
      forladtSpillet: [{ uid: 'c', navn: 'C' }],
      ukendt: [{ uid: 'm', navn: 'm' }],
      ikkeGodkendt: [{ uid: 'e', navn: 'E' }],
      udenMail: [{ uid: 'f', navn: 'F' }],
      fravalgtMail: [{ uid: 'd', navn: 'D', email: 'd@x.dk' }],
    });
    // z er med i spillet, men var aldrig i forgængeren: står ingen steder.
    expect(JSON.stringify(r)).not.toContain('"z"');
  });

  it('medFravalgt tager dem med emailOptOut med', () => {
    const r = forgaengerModtagere({ ...base, medFravalgt: true });
    expect(r.emails).toEqual(['a@x.dk', 'd@x.dk']);
    expect(r.udeladt.fravalgtMail).toEqual([]);
  });

  it('emailOptOut skal være SAND for at udelade — et manglende flag er ikke et fravalg', () => {
    const r = forgaengerModtagere({ ...base, users: [...base.users.filter((x) => x.id !== 'd'), u('d', { emailOptOut: false })] });
    expect(r.emails).toEqual(['a@x.dk', 'd@x.dk']);
  });

  it('klar !== true → INGEN modtagere (et halvt billede gætter aldrig en kreds)', () => {
    for (const klar of [false, undefined, 'ja', 1]) {
      const r = forgaengerModtagere({ ...base, klar });
      expect(r.emails).toEqual([]);
      expect(r.udeladt.alleredeMed).toEqual([]);
    }
    expect(forgaengerModtagere().emails).toEqual([]);
  });

  it('navnet falder tilbage til mail og derefter uid — aldrig tomt', () => {
    const r = forgaengerModtagere({
      forgaengerUids: ['p', 'q'], spilUids: ['p', 'q'], klar: true,
      users: [{ id: 'p', status: 'approved', email: 'p@x.dk' }, { id: 'q', status: 'approved' }],
    });
    expect(r.udeladt.alleredeMed).toEqual([{ uid: 'p', navn: 'p@x.dk' }, { uid: 'q', navn: 'q' }]);
  });
});

describe('invitationsEmne/-Intro — standardteksterne (kun når felterne er tomme)', () => {
  const spil = { name: 'Premier League 2026/27 — forår', shortName: 'PL forår', emoji: '⚽' };
  const forg = { name: 'Premier League 2026/27 — efterår', shortName: 'PL efterår', status: 'open' };
  it('emne af spillet — ingen dato', () => {
    expect(invitationsEmne(spil)).toBe('⚽ PL forår er åbent — meld dig til igen');
    expect(invitationsEmne({ name: 'Foråret' })).toBe('Foråret er åbent — meld dig til igen');
  });
  it('intro: «snart» indtil forgængeren ER afsluttet; nyt spil, alle på 0, meld dig til igen', () => {
    expect(invitationsIntro(spil, forg))
      .toBe('PL efterår er snart spillet færdigt. PL forår er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.');
    expect(invitationsIntro(spil, { ...forg, status: 'finished' }))
      .toBe('PL efterår er spillet færdigt. PL forår er et nyt spil, hvor alle starter på 0, og du skal melde dig til igen for at være med.');
    // Det, der IKKE må stå: point fra forgængeren, sidstepladsen, en dato.
    expect(invitationsIntro(spil, forg)).not.toMatch(/point|sidst|januar|nytår/i);
  });
});
