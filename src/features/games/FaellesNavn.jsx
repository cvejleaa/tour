/**
 * NavnMedFaellesNavn — et spil-navn med spillerens FÆLLES navn som lille grå
 * undertekst (ejerens beslutning 4b: «hvem er hvem»). Bruges i stillingen og
 * liga-tabellen, hvor vennerne skal kunne se, at «Tipkongen» er Anders.
 *
 * Underteksten vises KUN, når rækken har et kaldenavn, der ikke allerede er
 * det fælles navn — og ikke når dublet-skellet (skelnDubletter) har sat en
 * parentes (`skelt`); så stod det fælles navn der to gange. En række UDEN
 * spil-navn (markøren «X (fælles navn)») får aldrig undertekst.
 */
import { navneNoegle } from '../../lib/spilNavn';

/** Skal rækken have det fælles navn som undertekst? */
export function visFaellesNavn(r) {
  return !!r?.harKaldenavn && !r.skelt
    && typeof r.faellesNavn === 'string'
    && navneNoegle(r.faellesNavn) !== navneNoegle(r.name);
}

export default function NavnMedFaellesNavn({ r, children }) {
  if (!visFaellesNavn(r)) return children;
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', lineHeight: 1.15 }}>
      {children}
      <small
        data-testid="faelles-navn"
        style={{ color: 'var(--c-muted)', fontSize: '0.72rem', fontWeight: 400 }}
      >
        {r.faellesNavn}
      </small>
    </span>
  );
}
