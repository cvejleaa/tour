// ---------------------------------------------------------------------------
// «📨 Inviter deltagerne fra {forgænger} til {spil}» — kortet øverst i Send
// mail for et spil MED en forgænger (PL-foråret ← efteråret).
//
// HVORFOR DET FINDES. Før kunne invitationen kun bygges i hånden: vælg
// foråret (så skabelonen og linket peger dér) — men så indsatte «🎯 Indsæt
// deltagerne» FORÅRETS deltagere, ikke efterårets; og skabelonen krævede en
// liga, selv om ligaerne følger med via kopien. Ejeren: «Jeg kan ikke se at
// der er en automatisk invitations mail. Lav den».
//
// «AUTOMATISK» ER ÉT KLIK, IKKE INGEN KLIK: mail i produktion kræver ejerens
// ja. Kortet udfylder alt (spil, skabelon, link til SPILLET uden liga,
// modtagere, emne/intro hvis tomme) og har SIT EGET afslutningstrin: prøve
// til mig selv → «Send til N» (samme handleSend og samme bekræftelse som
// formularen). Knappen hedder «Gør … klar», og kortet siger «Intet er sendt
// endnu», så ingen tror, at et udfyldt felt er en afsendt mail (QC-fund) — og
// EFTER afsendelsen siger det udfaldet og har ingen send-knap (udfald).
//
// GATEN ER EVNEN: harLigaKopi (forgaenger på spil-dokumentet — den delte
// helper), aldrig et spil-id eller saesonDel (CLAUDE.md: en gate skal teste
// evnen). Kredsen regnes af den rene forgaengerModtagere.
// ---------------------------------------------------------------------------
import { useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useGamePlayerUids } from '../games/useGamePlayerUids';
import { forgaengerModtagere } from './broadcastUtils';

const boks = {
  border: '2px solid var(--c-pitch)', borderRadius: 10, padding: '0.8rem 0.9rem',
  background: 'var(--c-bg)', display: 'grid', gap: '0.5rem',
};
const lille = { fontSize: '0.82rem', color: 'var(--c-muted)', lineHeight: 1.45 };

const UDELADT_TEKST = [
  ['alleredeMed', (n, spil) => `${n} er allerede med i ${spil}`],
  ['forladtSpillet', (n, spil) => `${n} har forladt ${spil}`],
  ['fravalgtMail', (n) => `${n} har frabedt sig påmindelser`],
  ['ikkeGodkendt', (n) => `${n} er ikke godkendt`],
  ['udenMail', (n) => `${n} har ingen gyldig e-mail`],
  ['ukendt', (n) => `${n} findes ikke som bruger`],
];

/**
 * @param {object} p
 * @param {object} p.spil         spillet, der inviteres til (harLigaKopi)
 * @param {object} p.forgaenger   forgængerens spil-dokument
 * @param {Array}  p.users        useUsers().users
 * @param {boolean} p.brugereKlar  brugere OG kontakter er hentet uden fejl
 * @param {string} p.brugereFejl  fejl fra useUsers (brugere eller kontakter)
 * @param {boolean} p.aktiv       formularen er udfyldt af DETTE kort (spil-link + skabelon)
 * @param {{art:'sendt'|'fejl', sendt?:number, total?:number, fejlede?:number}|null} p.udfald
 *                                 afsendelsens udfald for kortets udfyldning (null = ikke sendt)
 * @param {number} p.antal        gyldige modtagere i formularen (valid.length)
 * @param {boolean} p.kanSende    formularens canSend
 * @param {boolean} p.kanProeve   emne+intro+link er udfyldt, og der sendes ikke
 * @param {boolean} p.busy
 * @param {string} p.msg
 * @param {(x:{spil:object, forgaenger:object, kreds:object}) => void} p.onForbered
 * @param {() => void} p.onSend
 * @param {(email:string) => void} p.onSendProeve
 */
export default function ForgaengerInvitation({
  spil, forgaenger, users, brugereKlar, brugereFejl, aktiv, udfald = null, antal, kanSende, kanProeve, busy, msg,
  onForbered, onSend, onSendProeve,
}) {
  const { user } = useAuth();
  const fra = useGamePlayerUids(forgaenger.id);
  const til = useGamePlayerUids(spil.id);
  const [medFravalgt, setMedFravalgt] = useState(false);

  const fejl = fra.error || til.error || brugereFejl || '';
  const klar = brugereKlar && !fra.loading && !til.loading && !fejl;
  const kreds = useMemo(() => forgaengerModtagere({
    forgaengerUids: fra.uids,
    spilUids: til.uids,
    spilForladteUids: til.forladteUids,
    users,
    klar,
    medFravalgt,
  }), [fra.uids, til.uids, til.forladteUids, users, klar, medFravalgt]);

  const synlig = spil.joinable === true;
  const n = kreds.emails.length;
  const fravalgte = kreds.udeladt.fravalgtMail;
  const minEmail = user?.email || '';
  // Prøven går til admin selv — er han allerede med i spillet, viser knappen i
  // mailen spillet og ikke «Deltag». Det er rigtigt, ikke en fejl (QC).
  const jegErMed = !!user?.uid && til.uids.includes(user.uid);

  function forbered(med = medFravalgt) {
    const k = med === medFravalgt ? kreds : forgaengerModtagere({
      forgaengerUids: fra.uids, spilUids: til.uids, spilForladteUids: til.forladteUids, users, klar, medFravalgt: med,
    });
    onForbered({ spil, forgaenger, kreds: k });
  }

  function tagFravalgteMed() {
    setMedFravalgt(true);
    // Er formularen allerede udfyldt herfra, følger modtagerne med.
    if (aktiv) forbered(true);
  }

  return (
    <section style={boks} data-testid={`forgaenger-invitation-${spil.id}`}>
      <div style={{ fontWeight: 700, color: 'var(--c-pitch)' }}>
        📨 Inviter deltagerne fra {forgaenger.name} til {spil.name}
      </div>
      <div style={lille}>
        Ét klik udfylder alt nedenfor: invitations-skabelonen for {spil.name}, et link til
        spillet (ingen liga — ligaerne følger med via liga-kopien) og modtagerne:
        deltagerne fra {forgaenger.name}, der ikke allerede er med. Du ser en prøve og
        trykker selv send.
      </div>

      {fejl && (
        <div className="badge badge--red" data-testid="forgaenger-fejl">
          {fejl} Modtagerne kan ikke regnes ud, før det er løst.
        </div>
      )}
      {!fejl && !klar && (
        <div style={lille} data-testid="forgaenger-henter">Henter deltagerne og deres e-mails …</div>
      )}

      {klar && (
        <div style={lille} data-testid="forgaenger-kreds">
          <b>{n} inviteres</b>
          {UDELADT_TEKST.map(([key, tekst]) => {
            const liste = kreds.udeladt[key];
            if (!liste.length) return null;
            return (
              <span key={key}>
                {' · '}
                <details style={{ display: 'inline' }} data-testid={`forgaenger-udeladt-${key}`}>
                  <summary style={{ display: 'inline', cursor: 'pointer' }}>
                    {tekst(liste.length, key === 'forladtSpillet' || key === 'alleredeMed' ? spil.name : '')}
                  </summary>
                  {': '}{liste.map((p) => p.navn).join(', ')}
                </details>
              </span>
            );
          })}
        </div>
      )}

      {/* emailOptOut: flaget hedder «Påmindelser: Fra» og handler på profilen
          om påmindelser — ikke om invitationer. Derfor er de UDE som standard,
          men med NAVN og ét klik for at tage dem med (QC + Spilfører): ejeren
          afgør det, ikke koden. */}
      {klar && fravalgte.length > 0 && !medFravalgt && (
        <div style={lille}>
          Har frabedt sig påmindelser (er ikke med): {fravalgte.map((p) => p.navn).join(', ')}.{' '}
          <button type="button" className="btn btn--ghost btn--sm" onClick={tagFravalgteMed} data-testid="forgaenger-tag-fravalgte">
            Tag dem med alligevel ({fravalgte.length})
          </button>
        </div>
      )}

      {!synlig && (
        <div style={{ ...lille, color: 'var(--c-warn)' }} data-testid="forgaenger-skjult">
          {spil.name} er skjult — tryk «Vis spillet» under 🗓️ Spil-tidsplan først. Ellers
          finder en modtager, der logger ind, ikke spillet under «Åbne spil».
        </div>
      )}

      <div>
        <button
          type="button" className="btn btn--sm"
          disabled={!klar || !synlig || n === 0 || busy}
          onClick={() => forbered()}
          data-testid="forgaenger-forbered"
        >
          📝 Gør invitationen klar: deltagerne fra {forgaenger.name} → {spil.name} ({klar ? n : '…'})
        </button>
      </div>

      {/* Et udfald vises, også når formularen er skiftet til et andet spil:
          kortet må ikke ligne «ikke sendt» efter et spilskift (TM på 3af89dc). */}
      {(aktiv || udfald) && (
        <div
          style={{ borderTop: '1px solid var(--c-border)', paddingTop: '0.5rem', display: 'grid', gap: '0.45rem' }}
          data-testid="forgaenger-afslut"
        >
          {/* STATUSLINJEN FØLGER UDFALDET (QC på 20cda8b): efter afsendelsen
              stod «Intet er sendt endnu» over «✓ Sendt til 2/2», og send-
              knappen var stadig aktiv — en invitation til dobbeltafsendelse.
              Efter ethvert udfald er kortets send- og prøveknap væk; et nyt
              forsøg går over «Gør invitationen klar» (der spørger først). */}
          <div style={{ fontSize: '0.88rem', fontWeight: 600 }} data-testid="forgaenger-status">
            {!udfald && `Udfyldt: ${antal} modtager${antal === 1 ? '' : 'e'}. Intet er sendt endnu.`}
            {udfald?.art === 'sendt' && (
              `Invitationen er sendt til ${udfald.sendt}/${udfald.total}.`
              + (udfald.fejlede ? ` ${udfald.fejlede} fejlede — adresserne står nedenfor og i ✉️ Mail-log.` : '')
            )}
            {udfald?.art === 'fejl' && (
              'Afsendelsen gik ikke igennem — men nogle kan have fået mailen alligevel. '
              + 'Se ✉️ Mail-log, før du sender igen.'
            )}
          </div>
          {!udfald && (
            <>
              <div style={lille}>
                Emne, intro og modtagere står i formularen nedenfor og kan rettes. Send en prøve
                til dig selv og læs den — en mail kan ikke kaldes tilbage.
                {jegErMed && ` Du er selv med i ${spil.name}, så knappen i din prøve åbner spillet — modtagerne ser «Deltag».`}
              </div>
              <div className="flex" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button" className="btn btn--ghost btn--sm"
                  disabled={!kanProeve || !minEmail}
                  onClick={() => onSendProeve(minEmail)}
                  data-testid="forgaenger-proeve"
                >
                  ✉️ Send en prøve til mig ({minEmail || 'ingen e-mail på din bruger'})
                </button>
                <button
                  type="button" className="btn btn--sm"
                  disabled={!kanSende}
                  onClick={onSend}
                  data-testid="forgaenger-send"
                >
                  {busy ? 'Sender…' : `📨 Send invitationen til ${antal}`}
                </button>
              </div>
            </>
          )}
          {aktiv && msg && (
            <div
              style={{ fontSize: '0.88rem', color: msg.startsWith('Fejl') ? 'var(--c-err)' : msg.startsWith('⚠') ? 'var(--c-warn)' : 'var(--c-ok)' }}
              data-testid="forgaenger-msg"
            >
              {msg}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
