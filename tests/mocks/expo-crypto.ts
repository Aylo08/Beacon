// expo-crypto, see jest.config.js: the random bytes the native module gives come from Node's Web Crypto here
// (read from node:crypto, so tests can hide `globalThis.crypto` to behave like Hermes, which has none).
// `getRandomValues` is a jest.fn so tests can check that secrets come from it (and not from Math.random).
type WebCrypto = { getRandomValues<T extends ArrayBufferView>(array: T): T };
const { webcrypto } = require('node:crypto') as { webcrypto: WebCrypto };

export const getRandomValues = jest.fn(<T extends ArrayBufferView>(array: T): T => webcrypto.getRandomValues(array));
