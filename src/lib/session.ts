// Native token storage (iOS Keychain / Android Keystore).
// The token is readable after the first unlock since boot, so the background timetable check
// (edtBackground.ts) works while the phone is locked. The CAS password stays readable only while
// unlocked (credentials.ts).
import { getItem, removeItem, setItem } from './storage';

const KEY = 'edt_token';
const BG = { background: true };

export const setToken = (token: string) => setItem(KEY, token, BG);
export const clearToken = () => removeItem(KEY, BG);

// Tokens saved by older versions are "when unlocked": rewrite once per launch to update them.
let migrated = false;
export async function getToken(): Promise<string | null> {
  const token = await getItem(KEY, BG);
  if (token && !migrated) {
    migrated = true;
    await setToken(token);
  }
  return token;
}
