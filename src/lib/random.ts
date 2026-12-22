// Secrets and identifiers: random bytes from the OS (expo-crypto, SecRandomCopyBytes / SecureRandom).
// Hermes has no `crypto.getRandomValues` and `Math.random` is predictable: never use it for these.
import { getRandomValues } from 'expo-crypto';

/** `bytes` random bytes as lowercase hex (2 characters per byte). */
export function randomHex(bytes: number): string {
  return Array.from(getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}
