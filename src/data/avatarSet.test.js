/**
 * Paritet: spil-avataren (games/{g}/players/{uid}.spilAvatar) er HVIDLISTET i
 * firestore.rules til præcis NEUTRAL_AVATAR_SET. Reglen kan ikke importere
 * sættet, så listen står to steder — og driver de fra hinanden, kan fladen
 * tilbyde en emoji, som reglen afviser (en Gem-knap, der altid fejler), eller
 * reglen tillade en, fladen aldrig viser (fx 🤖, der ligner Runde-Botten).
 * Mønstret fra mailMarkdown: bind spejlet med en test, der læser modparten.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { NEUTRAL_AVATAR_SET } from './avatarSet';

const HER = dirname(fileURLToPath(import.meta.url));

function reglensListe() {
  const rules = readFileSync(resolve(HER, '../../firestore.rules'), 'utf8');
  const fn = rules.split('function spilAvatarGyldigt()')[1];
  expect(fn, 'spilAvatarGyldigt() findes ikke i firestore.rules').toBeTruthy();
  const liste = fn.split('spilAvatar in [')[1].split(']')[0];
  return [...liste.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('spilAvatar — reglens hvidliste følger NEUTRAL_AVATAR_SET', () => {
  it('samme emojis, i samme rækkefølge, byte for byte', () => {
    expect(reglensListe()).toEqual(NEUTRAL_AVATAR_SET);
  });

  it('robotten er IKKE i sættet — den er Runde-Bottens', () => {
    expect(NEUTRAL_AVATAR_SET).not.toContain('🤖');
    expect(reglensListe()).not.toContain('🤖');
  });
});
