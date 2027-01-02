/**
 * AlleLigaKnap — «Meld mig ind i «Alle i spillet»». Vises af kalderen KUN med
 * evnen (harAlleLiga), for en aktiv deltager, der ikke er medlem af ligaen
 * for alle — i Stillingens og Ligaer-fanens tom-tilstand og over liga-listen.
 * Teksten, der forklarer knappen, står hos kalderen (alleLigaTomTekst).
 */
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { meldMigIndIAlleLiga } from './gameLeagueActions';
import { ALLE_LIGA_KNAP } from './alleLigaTekst';

export default function AlleLigaKnap({ gameId }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);

  async function meldInd() {
    setBusy(true); setErr('');
    const res = await meldMigIndIAlleLiga({ uid: user?.uid, gameId });
    if (res.ok) setOk(true);
    else setErr(res.error);
    setBusy(false);
  }

  if (ok) {
    return <p className="badge" role="status">Du er meldt ind — stillingen opdateres om et øjeblik.</p>;
  }
  return (
    <>
      <button type="button" className="btn btn--sm" disabled={busy || !user?.uid} onClick={meldInd}>
        {busy ? 'Melder ind…' : `👥 ${ALLE_LIGA_KNAP}`}
      </button>
      {err && <p className="badge badge--red" style={{ marginTop: '0.4rem' }}>{err}</p>}
    </>
  );
}
