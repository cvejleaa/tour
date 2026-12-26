// ---------------------------------------------------------------------------
// functions-platform/vitest.config.js — tests for platform-codebasens rene
// scoring-logik. Kører UDEN emulator (ingen Firebase-afhængigheder).
// ---------------------------------------------------------------------------

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'gameScoring.test.js',
      'pointOpdeling.test.js',
      'superligaScoring.test.js',
      'superligaSync.test.js',
      'syncProviders.test.js',
      'syncXg.test.js',
      'seedFootball.test.js',
      'driftlog.test.js',
      'postbud.test.js',
      'gameLeagues.test.js',
      'ligaMedlem.test.js',
      'gameRecap.test.js',
      'livescoreHold.test.js',
      'kampDetaljer.test.js',
      'liveMaal.test.js',
      'leagueQuestionScoring.test.js',
      'leagueQuestionRecap.test.js',
      'inviteTemplate.test.js',
      'mailMarkdown.test.js',
      'mailer.test.js',
      'broadcastImage.test.js',
      'reminders.test.js',
      'paamindelsesGate.test.js',
      'playerLeagues.test.js',
      'startGate.test.js',
      'ligaPoint.test.js',
      'chanceVagt.test.js',
      'forladSpil.test.js',
      'adminDeleteUser.test.js',
      'ihfParse.test.js',
      'faser.test.js',
      'facit.test.js',
      'manuelFacit.test.js',
      'facitVagt.test.js',
      'puljeFacit.test.js',
      'puljeRykMail.test.js',
      'faseKampe.test.js',
      'faseForslag.test.js',
      'placeringskamp.test.js',
      'highlightly.test.js',
      'ehf.test.js',
      'kildeKvote.test.js',
      'spilNavn.test.js',
      'spilProfil.test.js',
    ],
    exclude: ['node_modules/**'],
    testTimeout: 10000,
  },
});
