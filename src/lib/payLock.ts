// "Confirm it's me before paying": Face ID / Touch ID / fingerprint / face unlock, or the device
// passcode as a fallback, before an Izly payment QR code is requested. On by default, switch in
// Réglages → Izly. Asked before the code is created, so a failed or cancelled attempt never
// generates one. Mainly protects against someone using the phone while it's unlocked, so turning the
// lock off asks for the same confirmation first (turning it on doesn't).
//
// A phone with no lock at all (no biometrics, no passcode) can't authenticate: the prompt is skipped
// so those users can still pay. That is decided before prompting (getEnrolledLevelAsync), never from
// a failed prompt: on a phone that has a lock, every failure (cancelled, refused, prompt that couldn't
// be shown, native error) refuses.
import { useEffect } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import { t } from './i18n';
import { getPref, setPref } from './prefs';
import { createStore } from './store';

const PREF_KEY = 'izly_pay_lock';

/** undefined until read from the prefs. Enabled by default. */
const store = createStore<{ enabled: boolean | undefined }>({ enabled: undefined });
let loaded: Promise<void> | null = null;
const load = () =>
  (loaded ??= getPref(PREF_KEY)
    .then((v) => store.set({ enabled: v !== '0' }))
    .catch(() => store.set({ enabled: true })));

export function usePayLockEnabled(): boolean | undefined {
  useEffect(() => {
    load();
  }, []);
  return store.use().enabled;
}

/**
 * Turns the lock on at once, or off once the user has authenticated (the switch stays on otherwise).
 * Resolves to whether the setting changed. Never throws.
 */
export async function setPayLockEnabled(enabled: boolean): Promise<boolean> {
  await load();
  if (!enabled && store.get().enabled !== false && !(await prompt(t('settings.payLockOffPrompt')))) return false;
  store.set({ enabled });
  await setPref(PREF_KEY, enabled ? '1' : '0').catch(() => {});
  return true;
}

/**
 * Resolves to true when the payment QR code may be shown: lock disabled, nothing to authenticate
 * with, or the user authenticated. Never throws.
 */
export async function confirmPayment(): Promise<boolean> {
  await load();
  return !store.get().enabled || prompt(t('pay.authPrompt'));
}

let pending: Promise<boolean> | null = null;

/** One prompt at a time: concurrent calls (double tap) share it. */
const prompt = (message: string) =>
  (pending ??= authenticate(message).finally(() => {
    pending = null;
  }));

async function authenticate(promptMessage: string): Promise<boolean> {
  let level: LocalAuthentication.SecurityLevel;
  try {
    level = await LocalAuthentication.getEnrolledLevelAsync();
  } catch {
    // The native module can't tell whether the phone has a lock: don't lock the user out of paying.
    return true;
  }
  if (level === LocalAuthentication.SecurityLevel.NONE) return true;
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: t('common.cancel'),
      // Device passcode allowed when biometrics fail, are locked out or aren't set up.
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false; // the phone has a lock but the prompt failed: tapping again retries
  }
}
