// useUsers: e-mailene (userContacts) har deres EGET indlæsnings- og fejlflag.
// En fejl dér var tavs («ikke-fatal»), og en forbruger, der vælger modtagere
// ud fra u.email, ville se HELE kredsen som «uden mail» — og invitere ingen,
// uden at noget fejlede (QC på planen for forgænger-invitationen).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {} }));
const lyttere = {};
vi.mock('firebase/firestore', () => ({
  collection: (_db, navn) => navn,
  query: (navn) => navn,
  orderBy: () => null,
  onSnapshot: (ref, ok, fejl) => { lyttere[ref] = { ok, fejl }; return () => {}; },
}));

const { useUsers } = await import('./useUsers');
const doc = (id, data) => ({ id, data: () => data });

describe('useUsers — kontakt-flagene', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('contactsLoading er sand, indtil e-mailene er hentet — så flettes de ind', () => {
    const { result } = renderHook(() => useUsers());
    expect(result.current.contactsLoading).toBe(true);
    expect(result.current.contactsError).toBe('');
    act(() => lyttere.users.ok({ docs: [doc('a', { status: 'approved' })] }));
    expect(result.current.contactsLoading).toBe(true);
    expect(result.current.users[0].email).toBeUndefined();
    act(() => lyttere.userContacts.ok({ docs: [doc('a', { email: 'a@x.dk' })] }));
    expect(result.current.contactsLoading).toBe(false);
    expect(result.current.users[0].email).toBe('a@x.dk');
  });

  it('en fejl på kontakterne er ikke længere tavs', () => {
    const { result } = renderHook(() => useUsers());
    act(() => lyttere.userContacts.fejl(new Error('permission-denied')));
    expect(result.current.contactsError).toBe('Kunne ikke hente brugernes e-mails.');
    expect(result.current.contactsLoading).toBe(false);
    // Brugerlisten selv er uberørt (fejlen er stadig ikke-fatal for den).
    expect(result.current.error).toBe('');
  });
});
