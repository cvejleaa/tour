#!/usr/bin/env node
// ---------------------------------------------------------------------------
// scripts/kvote-prognose-highlightly.mjs — hvor mange Highlightly-opslag
// bruger den skemalagte synk pr. døgn over dame-EM's FAKTISKE program?
//
// Et tal uden kode er en påstand (CLAUDE.md). Loftet i
// functions-platform/kildeKvote.js (75 for skemaet, gratis-niveauet giver 100)
// begrundes af dette script — ikke af et regnestykke på «slots». Det bruger
// providerens EGNE regler (facitDatoer + datoTtlMs fra highlightly.js), så en
// ændret backoff ændrer prognosen med det samme.
//
// Model: minut-jobbet kører hvert minut (værste fald for kald; et svar i
// cachen koster intet). For hver dato, facitDatoer returnerer, koster det ét
// kald, når datoens cache er ældre end dens TTL. Et kald giver facit til alle
// dagens kampe, der på det tidspunkt er færdige hos kilden.
//
//   typisk: kilden melder «Finished» FAERDIG_MIN efter kickoff.
//   værst:  kilden melder ALDRIG færdig — hver kampdag slås op, til den er
//           tre døgn gammel. Det er scenariet, loftet skal holde for.
//
// Programmet er den indledende runde (36 kampe, 6 pr. dag — turneringens
// tætteste dage). Hovedrunden (24 kampe på 6 dage) og knockout (2 pr. dag)
// har færre og ikke mere spredte kickoffs pr. dag, så deres døgn ligger under.
//
//   node scripts/kvote-prognose-highlightly.mjs
//   node scripts/kvote-prognose-highlightly.mjs --faerdig 110   # sen kilde
// ---------------------------------------------------------------------------
import { createRequire } from 'module';
import { readFileSync } from 'fs';

const require = createRequire(import.meta.url);
const { facitDatoer } = require('../functions-platform/highlightly.js');
const { LOFT } = require('../functions-platform/kildeKvote.js');

const program = JSON.parse(readFileSync(new URL('./haandbold-em2026-damer-program.json', import.meta.url)));
const arg = process.argv.indexOf('--faerdig');
const FAERDIG_MIN = arg > 0 ? Number(process.argv[arg + 1]) : 95;

/** Simulér minut for minut; returnér kald pr. UTC-døgn. */
export function simuler(fixtures, { faerdigMin }) {
  const kampe = fixtures.map((f) => ({ id: f.id, ms: Date.parse(f.kickoff), data: { kickoff: f.kickoff, result: null } }));
  const start = Math.min(...kampe.map((k) => k.ms));
  const slut = Math.max(...kampe.map((k) => k.ms)) + 4 * 86400000;
  const cache = new Map(); // dato → hentet-ms
  const kald = new Map(); // UTC-dag → antal
  for (let t = start; t <= slut; t += 60000) {
    for (const { dato, ttlMs } of facitDatoer(kampe, t)) {
      const hentet = cache.get(dato);
      if (hentet != null && t - hentet < ttlMs) continue;
      cache.set(dato, t);
      const dag = new Date(t).toISOString().slice(0, 10);
      kald.set(dag, (kald.get(dag) ?? 0) + 1);
      // Svaret giver facit til dagens kampe, der er færdige hos kilden nu.
      if (faerdigMin == null) continue;
      for (const k of kampe) {
        const kDato = new Date(k.ms + 3600000).toISOString().slice(0, 10); // dansk dato (december: UTC+1)
        if (kDato === dato && t - k.ms >= faerdigMin * 60000) k.data.result = 'X';
      }
    }
  }
  return kald;
}

function vis(navn, kald) {
  const tal = [...kald.values()];
  const maks = Math.max(...tal);
  const sum = tal.reduce((a, b) => a + b, 0);
  console.log(`${navn}: højst ${maks} kald på et døgn, i alt ${sum} over ${tal.length} døgn`);
  console.log(`  ${[...kald.entries()].map(([d, n]) => `${d.slice(5)}:${n}`).join('  ')}`);
  return maks;
}

const typisk = vis(`typisk (facit ${FAERDIG_MIN} min efter kickoff)`, simuler(program.fixtures, { faerdigMin: FAERDIG_MIN }));
const vaerst = vis('værst (kilden melder aldrig færdig)', simuler(program.fixtures, { faerdigMin: null }));
console.log(`\nLoft for skemaet: ${LOFT.skema}. Værste døgn bruger ${vaerst} — ${vaerst < LOFT.skema ? 'UNDER' : 'OVER'} loftet; typisk ${typisk}.`);
