// Headless CAS login + ticket exchange with the saved credentials, shared by the session
// (sessionContext.tsx) and the background timetable check (edtBackground.ts).
import { casTicket, InvalidCredentialsError } from './casLogin';
import { clearCredentials, getCredentials } from './credentials';
import { CAS_SERVICE, edt } from './edt';

/**
 * 'invalid' = the user must sign in again (no saved credentials, or CAS rejected them; on a locked
 * iPhone the credentials can't be read either, which background callers treat as "try later");
 * 'unavailable' = try again later (network, CAS down).
 */
export async function renewToken(): Promise<{ token: string } | 'invalid' | 'unavailable'> {
  const creds = await getCredentials();
  if (!creds) return 'invalid';
  try {
    const ticket = await casTicket(CAS_SERVICE, creds.username, creds.password);
    return { token: (await edt.exchangeTicket(ticket)).token };
  } catch (e) {
    if (__DEV__) console.warn('[session] silent re-login failed:', e instanceof Error ? e.message : e);
    if (e instanceof InvalidCredentialsError) {
      await clearCredentials(); // password changed
      return 'invalid';
    }
    return 'unavailable';
  }
}
