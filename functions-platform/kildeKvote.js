'use strict';
// ---------------------------------------------------------------------------
// functions-platform/kildeKvote.js — KVOTE-VAGTEN for kilder med et dagligt
// loft på antal opslag (i dag: Highlightly, 100 i døgnet på gratis-niveauet).
//
// Minut-jobbet kører hvert minut, mens en kamp venter på facit, og sweep'et
// og knappen kalder oveni. Uden en vagt ville én kampaften
// bruge hele døgnets kvote — og kilden svarer så ingenting «until quota
// resets», også for det facit, der var hele pointen. Derfor går hvert kald
// gennem lavKvoteFetch, som har to lag:
//
//   1. CACHE pr. URL i Firestore (kildeKvote/{kilde}.cache), TTL 5 min. Inden
//      for TTL serveres svaret derfra — minut-jobbet, sweep'et og knapperne
//      deler altså ét kald. Firestore og ikke modul-hukommelse: en kold
//      instans ville ellers give et kald i minuttet. En manuel knap springer
//      cachen over (start med vilje = frisk svar).
//   2. LOFT i samme dokument: vores egen tælling pr. UTC-døgn (`brugt`) og
//      kildens egen (`remaining` fra x-ratelimit-requests-remaining). Tællingen
//      øges i en transaktion FØR kaldet — fail-closed: et kald, der hænger
//      eller kaster, har stadig kostet kvote hos kilden.
//
// Afvisning er en KvoteFejl («KVOTE: …»). Den fejler aldrig tavst, men den
// giver ÉN alarm, ikke tre (QC S9): minut-kortet og sweep-kortet får en GUL
// linje (ikke rød — en rød kørsel bliver til endnu en alarm-mail), og
// sweep'et melder alarmen `kvote` ud fra afvistAt, som vagten gemmer her.
//
// Funktionen bærer mærket `kvoteVagt = true`. Provideren (highlightly.js)
// KASTER uden det — én vagt, ét sted, og et glemt led er en synlig fejl.
//
// Dokumentet er SERVER-ONLY: firestore.rules har ingen regel for
// kildeKvote, så klienter afvises; fladen ser kvoten på sweep-kortet.
// ---------------------------------------------------------------------------

const { createHash } = require('node:crypto');

/** Cachens levetid, når kalderen ikke selv angiver en (opt.kvoteTtlMs). */
const TTL_MS = 5 * 60 * 1000;
const CACHE_LEVETID_MS = 24 * 60 * 60 * 1000;
/**
 * Et FEJLSVAR (ikke-2xx) caches også — men højst 5 min. Uden det blev en
 * forkert nøgle (401) eller et nedbrud (5xx) slået op HVERT minut, så længe en
 * kamp er 85-150 min gammel: ~65 kald, næsten hele skemaloftet på én aften
 * (QC på koden). Fejlen er stadig synlig: kortet viser HTTP-status hvert minut.
 */
const FEJL_TTL_MS = 5 * 60 * 1000;
/**
 * Vores egen loft-tælling pr. UTC-døgn. Skemaet bruger højst 75. Prognosen
 * over den indledende runde (scripts/kvote-prognose-highlightly.mjs — de
 * tætteste dage, 6 kampe pr. dag) giver typisk højst 18 kald på et døgn (40,
 * hvis kilden er 2 t om at melde færdig) og i værste fald (kilden melder
 * aldrig færdig) 68. Lægges hovedrundens første dag oven i et sådant værste
 * fald, kan loftet nås — så stopper skemaet, og alarmen «kvote» melder det.
 * Knapperne må til 92, så der altid er opslag til at starte med vilje.
 */
const LOFT = Object.freeze({ skema: 75, manuel: 92 });
/** Kildens egen rest: under dette kaldes ikke (samme UTC-døgn som aflæsningen). */
const RESERVE = Object.freeze({ skema: 8, manuel: 2 });

/** Afvisning fra vagten. Beskeden starter med «KVOTE:», så kalderen kan kende den. */
class KvoteFejl extends Error {
  constructor(besked) { super(`KVOTE: ${besked}`); this.name = 'KvoteFejl'; }
}
const erKvoteFejl = (tekst) => /KVOTE:/.test(String(tekst ?? ''));

const utcDag = (ms) => new Date(ms).toISOString().slice(0, 10);
const urlNoegle = (url) => createHash('sha1').update(String(url)).digest('hex').slice(0, 16);

/** Et minimalt Response-lignende objekt for et svar fra cachen. */
function svar(status, body) {
  return { ok: status >= 200 && status < 300, status, fraCache: true, json: async () => body, headers: { get: () => null } };
}

/**
 * Er der plads til ét kald mere? Ren funktion over dokumentet — testbar.
 * @returns {string|null} dansk afvisningsgrund, eller null
 */
function afvisning(doc, { nowMs, manuel }) {
  const dag = utcDag(nowMs);
  const sammeDag = doc?.dag === dag;
  const brugt = sammeDag ? Number(doc.brugt) || 0 : 0;
  const art = manuel ? 'manuel' : 'skema';
  if (brugt >= LOFT[art]) {
    return `kvoteloftet er nået: ${brugt} kald i dag (UTC) — loftet for ${manuel ? 'knapperne' : 'de skemalagte kørsler'} er ${LOFT[art]}.`;
  }
  const remaining = Number(doc?.remaining);
  if (doc?.remainingDag === dag && Number.isFinite(remaining) && remaining <= RESERVE[art]) {
    return `kilden melder kun ${remaining} opslag tilbage i dag — gemt til ${manuel ? 'nødstilfælde' : 'knapperne'}.`;
  }
  return null;
}

/**
 * @param {object} db
 * @param {object} FieldValue
 * @param {{kilde:string, manuel?:boolean, fetchFn?:Function, nowFn?:Function}} o
 * @returns {Function} fetch(url, opt) med kvoteVagt = true
 */
function lavKvoteFetch(db, FieldValue, { kilde, manuel = false, fetchFn = fetch, nowFn = Date.now } = {}) {
  if (!kilde) throw new Error('kildeKvote: kilde mangler');
  const ref = db.collection('kildeKvote').doc(kilde);
  const memo = new Map(); // inden for ÉN kørsel: samme URL koster ét opslag

  async function vagtFetch(url, opt) {
    if (memo.has(url)) return memo.get(url);
    const nowMs = nowFn();
    const k = urlNoegle(url);
    // kalderens TTL (fx kortere lige efter kampen, længere for en gammel dato)
    // — læses her og sendes ALDRIG videre til kilden.
    const { kvoteTtlMs, ...kildeOpt } = opt || {};
    const ttl = Number.isFinite(Number(kvoteTtlMs)) && Number(kvoteTtlMs) > 0 ? Number(kvoteTtlMs) : TTL_MS;
    const udfald = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const doc = snap.exists ? snap.data() : {};
      const c = doc.cache?.[k];
      // En post uden læseligt `at` er udløbet (NaN < ttl er falsk).
      if (!manuel && c) {
        const ok = c.status >= 200 && c.status < 300;
        if (nowMs - Number(c.at) < (ok ? ttl : Math.min(ttl, FEJL_TTL_MS))) return { cache: c };
      }
      const nej = afvisning(doc, { nowMs, manuel });
      if (nej) return { nej };
      const dag = utcDag(nowMs);
      const brugt = doc.dag === dag ? (Number(doc.brugt) || 0) : 0;
      // Gamle cacheposter ryddes her, hvor vi alligevel skriver.
      const ryd = {};
      for (const [nk, v] of Object.entries(doc.cache || {})) {
        if (nowMs - Number(v?.at) > CACHE_LEVETID_MS) ryd[nk] = FieldValue.delete();
      }
      tx.set(ref, {
        kilde, dag, brugt: brugt + 1, sidstKaldAt: nowMs,
        ...(Object.keys(ryd).length ? { cache: ryd } : {}),
      }, { merge: true });
      return { kald: true };
    });
    if (udfald.nej) {
      // Gemmes, så sweep'et kan melde den ENE alarm (`kvote`) — afvisningen
      // sker oftest i minut-jobbet, som ikke selv melder alarmer.
      try {
        await ref.set({ afvistAt: nowMs, afvistDag: utcDag(nowMs), afvistGrund: udfald.nej }, { merge: true });
      } catch (err) {
        console.warn(`kildeKvote ${kilde}: kunne ikke gemme afvisningen:`, err?.message || err);
      }
      throw new KvoteFejl(`${kilde}: ${udfald.nej}`);
    }
    if (udfald.cache) {
      const r = svar(udfald.cache.status, udfald.cache.body);
      memo.set(url, r);
      return r;
    }
    const res = await fetchFn(url, kildeOpt);
    const tal = (n) => {
      const v = res.headers?.get?.(n);
      return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    };
    const remaining = tal('x-ratelimit-requests-remaining');
    const limit = tal('x-ratelimit-requests-limit');
    let body = null;
    let laest = false;
    if (res.ok) {
      try { body = await res.json(); laest = true; } catch { laest = false; }
    }
    const opd = { sidstStatus: res.status };
    if (remaining != null) Object.assign(opd, { remaining, remainingDag: utcDag(nowMs), remainingAt: nowMs });
    if (limit != null) opd.limit = limit;
    if (laest) opd.cache = { [k]: { at: nowMs, status: res.status, body } };
    else if (!res.ok) opd.cache = { [k]: { at: nowMs, status: res.status, body: null } };
    try {
      await ref.set(opd, { merge: true });
    } catch (err) {
      // Svaret er hentet og betalt — en fejlet cache-skrivning må ikke koste det.
      console.warn(`kildeKvote ${kilde}: kunne ikke gemme svaret:`, err?.message || err);
    }
    const r = res.ok
      ? { ok: true, status: res.status, json: async () => { if (!laest) throw new Error('svaret kunne ikke læses som JSON'); return body; }, headers: res.headers }
      : res;
    memo.set(url, r);
    return r;
  }
  vagtFetch.kvoteVagt = true;
  return vagtFetch;
}

/** Kvoten, som den står nu — til Drift-kortets linje. */
async function kvoteStatus(db, kilde, nowMs = Date.now()) {
  const snap = await db.collection('kildeKvote').doc(kilde).get();
  const d = snap.exists ? snap.data() : {};
  const dag = utcDag(nowMs);
  return {
    brugt: d.dag === dag ? Number(d.brugt) || 0 : 0,
    remaining: d.remainingDag === dag && Number.isFinite(Number(d.remaining)) ? Number(d.remaining) : null,
    limit: Number.isFinite(Number(d.limit)) ? Number(d.limit) : null,
    // Er de skemalagte kald spærret NU — eller blev et afvist tidligere i dag
    // (typisk i minut-jobbet)? Samme regel som vagten.
    afvist: afvisning(d, { nowMs, manuel: false })
      || (d.afvistDag === dag && d.afvistGrund ? `tidligere i dag: ${d.afvistGrund}` : null),
  };
}

/**
 * Sweep'ets kvote-led for ét spil med kvote: linjen på kortet, og alarmen
 * `kvote`, når de skemalagte kald er spærret (lukkes af sig selv, når der er
 * plads igen — typisk ved næste UTC-døgn). Bor her, fordi index.js ikke kan
 * unit-testes.
 */
async function sweepKvote(db, FieldValue, { g, st, meld, loes, nowMs = Date.now() }) {
  const k = await kvoteStatus(db, g.kvote.kilde, nowMs);
  const { tekst, niveau } = kvoteLinje(k);
  if (k.afvist) {
    // Gul, ikke rød: alarmen `kvote` er den ene melding (en rød kørsel blev
    // til en alarm-mail mere om samme årsag).
    st.advarsel(`${tekst} Skemaet er SPÆRRET: ${k.afvist}`, { kvoteBrugt: k.brugt, kvoteTilbage: k.remaining });
    await meld(db, FieldValue, {
      type: 'kvote', gameId: g.gameId,
      besked: `Synken for ${g.gameId} er stoppet af kvote-vagten: ${k.afvist} Facit kan sættes i hånden (✍️ under Spil-tidsplan); `
        + 'vagten åbner selv igen ved næste døgn.',
    });
  } else {
    st[niveau === 'advarsel' ? 'advarsel' : 'ok'](tekst, { kvoteBrugt: k.brugt, kvoteTilbage: k.remaining });
    await loes(db, FieldValue, { type: 'kvote', gameId: g.gameId, aktuelleKampIds: [] });
  }
  return k;
}

/** Linjen og dens niveau for Drift-kortet (sweep). */
function kvoteLinje({ brugt, remaining, limit }, navn = 'Highlightly') {
  const rest = remaining == null ? 'ingen opslag i dag endnu' : `${remaining} af ${limit ?? '?'} opslag tilbage`;
  const tekst = `${navn}-kvote: ${rest} (vores kald i dag: ${brugt}; loft ${LOFT.skema} for skemaet, `
    + `${LOFT.manuel} med knapperne; døgnet regnes fra kl. 01 dansk tid).`;
  const niveau = (remaining != null && remaining <= 20) || brugt >= LOFT.skema - 10 ? 'advarsel' : 'ok';
  return { tekst, niveau };
}

/**
 * Den fetch, et synket spil skal bruge. Spil med `kvote` får vagten; alle
 * andre den globale fetch (Superligaen og PL har intet loft).
 */
function fetchForSpil(db, FieldValue, g, { manuel = false } = {}) {
  if (g && g.kvote && g.kvote.kilde) return lavKvoteFetch(db, FieldValue, { kilde: g.kvote.kilde, manuel });
  return undefined; // kernen falder tilbage på global fetch
}

module.exports = {
  lavKvoteFetch, kvoteStatus, kvoteLinje, fetchForSpil, sweepKvote, afvisning, KvoteFejl, erKvoteFejl,
  LOFT, RESERVE, TTL_MS, FEJL_TTL_MS, utcDag,
};
