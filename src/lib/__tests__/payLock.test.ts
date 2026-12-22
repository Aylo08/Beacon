import { flush, freshModule } from '../../../tests/helpers';
import { t } from '../i18n';

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

type LA = { getEnrolledLevelAsync: jest.Mock; authenticateAsync: jest.Mock };
/** A fresh payLock (the saved setting, in the keychain mock, is kept) on a phone with lock `level`. */
function load(level: number | Error, result: object | Error = { success: true }) {
  return freshModule(() => {
    const la = require('expo-local-authentication') as LA;
    if (level instanceof Error) la.getEnrolledLevelAsync.mockRejectedValue(level);
    else la.getEnrolledLevelAsync.mockResolvedValue(level);
    if (result instanceof Error) la.authenticateAsync.mockRejectedValue(result);
    else la.authenticateAsync.mockResolvedValue(result);
    return { ...(require('../payLock') as typeof import('../payLock')), la };
  });
}

const prompts = (m: { la: LA }) => m.la.authenticateAsync.mock.calls.map(([o]) => (o as { promptMessage: string }).promptMessage);

describe('before paying', () => {
  test('asks for biometrics or the passcode', async () => {
    const m = load(3);
    await expect(m.confirmPayment()).resolves.toBe(true);
    expect(m.la.authenticateAsync).toHaveBeenCalledWith(expect.objectContaining({ disableDeviceFallback: false }));
    expect(prompts(m)).toEqual([t('pay.authPrompt')]);
  });

  test('a failed or cancelled prompt refuses the payment', async () => {
    await expect(load(3, { success: false, error: 'user_cancel' }).confirmPayment()).resolves.toBe(false);
    await expect(load(1, { success: false, error: 'authentication_failed' }).confirmPayment()).resolves.toBe(false);
  });

  test('lets the user pay on a phone without any lock', async () => {
    const m = load(0);
    await expect(m.confirmPayment()).resolves.toBe(true);
    expect(m.la.authenticateAsync).not.toHaveBeenCalled();
  });

  // A phone that has a lock never counts as "no lock" because a prompt failed.
  test.each(['not_enrolled', 'not_available', 'passcode_not_set', 'lockout', 'timeout', 'unknown'])(
    'refuses when the prompt fails with %s on a phone that has a lock',
    async (error) => {
      await expect(load(1, { success: false, error }).confirmPayment()).resolves.toBe(false);
      await expect(load(3, { success: false, error }).confirmPayment()).resolves.toBe(false);
    },
  );

  test('refuses when the prompt crashes on a phone that has a lock', async () => {
    await expect(load(3, new Error('native crash')).confirmPayment()).resolves.toBe(false);
  });

  test('does not lock the user out when the module cannot tell whether the phone has a lock', async () => {
    const m = load(new Error('native crash'));
    await expect(m.confirmPayment()).resolves.toBe(true);
    expect(m.la.authenticateAsync).not.toHaveBeenCalled();
  });

  test('a double tap shows one prompt', async () => {
    const m = load(3);
    const [a, b] = await Promise.all([m.confirmPayment(), m.confirmPayment()]);
    expect([a, b]).toEqual([true, true]);
    expect(m.la.authenticateAsync).toHaveBeenCalledTimes(1);
  });
});

describe('the Réglages switch', () => {
  test('turning the lock off asks for the same confirmation first', async () => {
    const m = load(3);
    await expect(m.setPayLockEnabled(false)).resolves.toBe(true);
    expect(prompts(m)).toEqual([t('settings.payLockOffPrompt')]);
    // Off: paying no longer prompts, also after a restart.
    await expect(m.confirmPayment()).resolves.toBe(true);
    expect(m.la.authenticateAsync).toHaveBeenCalledTimes(1);
    const restarted = load(3);
    await expect(restarted.confirmPayment()).resolves.toBe(true);
    expect(restarted.la.authenticateAsync).not.toHaveBeenCalled();
  });

  test.each([
    ['cancelled', { success: false, error: 'user_cancel' }],
    ['refused', { success: false, error: 'authentication_failed' }],
    ['unavailable', { success: false, error: 'not_available' }],
    ['crashed', new Error('native crash')],
  ])('a %s prompt keeps the lock on', async (_, result) => {
    const m = load(3, result);
    await expect(m.setPayLockEnabled(false)).resolves.toBe(false);
    // Still on: paying prompts, also after a restart.
    await expect(m.confirmPayment()).resolves.toBe(false);
    expect(prompts(m)).toEqual([t('settings.payLockOffPrompt'), t('pay.authPrompt')]);
    const restarted = load(3, { success: false, error: 'user_cancel' });
    await expect(restarted.confirmPayment()).resolves.toBe(false);
    expect(prompts(restarted)).toEqual([t('pay.authPrompt')]);
  });

  test('turning the lock on never prompts', async () => {
    const m = load(3);
    await m.setPayLockEnabled(false);
    m.la.authenticateAsync.mockClear();
    await expect(m.setPayLockEnabled(true)).resolves.toBe(true);
    expect(m.la.authenticateAsync).not.toHaveBeenCalled();
    await m.confirmPayment();
    expect(prompts(m)).toEqual([t('pay.authPrompt')]);
  });

  test('a phone without any lock turns it off without a prompt', async () => {
    const m = load(0);
    await expect(m.setPayLockEnabled(false)).resolves.toBe(true);
    expect(m.la.authenticateAsync).not.toHaveBeenCalled();
  });

  test('a double toggle shows one prompt', async () => {
    const m = load(3);
    await Promise.all([m.setPayLockEnabled(false), m.setPayLockEnabled(false)]);
    await flush();
    expect(m.la.authenticateAsync).toHaveBeenCalledTimes(1);
  });
});
