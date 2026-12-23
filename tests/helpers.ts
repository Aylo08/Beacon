// Test helpers shared by the test files.

const nodeCrypto: {
  createHash: (algo: string) => { update: (data: Uint8Array | string) => { digest: (enc: 'hex') => string } };
} = jest.requireActual('crypto');

/** Hex SHA-256 (what GitHub and the Beacon server publish). */
export const sha256Hex = (data: Uint8Array | string) => nodeCrypto.createHash('sha256').update(data).digest('hex');

/** Base64 of bytes or of a UTF-8 string. */
export const base64 = (data: Uint8Array | number[] | string) =>
  btoa(String.fromCharCode(...(typeof data === 'string' ? new TextEncoder().encode(data) : data)));

export const utf8 = (s: string) => new TextEncoder().encode(s);

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

/** Replaces the global fetch (and so `expo/fetch`) with `handler`; returns the jest mock to inspect calls. */
export function mockFetch(handler: Handler) {
  const fn = jest.fn((input: RequestInfo | URL, init: RequestInit = {}) => Promise.resolve(handler(String(input), init)));
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

export const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });

/** Headers of a fetch call as a plain object (whatever form the code passed them in). */
export const headersOf = (init: RequestInit | undefined) => Object.fromEntries(new Headers(init?.headers).entries());

/**
 * Midnight UTC of the next Sunday (never today), as a base for classes: days 1 to 5 after it are always the
 * coming Monday to Friday. Classes at "now + 2 days" fall on a weekend, which the app ignores, on some days.
 */
export function nextSunday(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7 - now.getUTCDay());
}

const realSetImmediate: (fn: () => void) => void = jest.requireActual('timers').setImmediate;

/**
 * Lets pending async work run: `times` turns of the event loop (real ones, also with fake timers), enough
 * for promise chains, keychain reads and Response bodies.
 */
export const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise<void>((resolve) => realSetImmediate(resolve));
};

/**
 * A fresh copy of a module (its in-memory caches reset). The keychain and file mocks are shared, but
 * loading Expo again replaces the global fetch: call mockFetch() after this.
 */
export function freshModule<T>(load: () => T, { platform }: { platform?: 'ios' | 'android' } = {}): T {
  // Keep one React (and React Native): hooks break when the renderer and the module use different copies.
  const react = require('react');
  const reactNative = require('react-native');
  // Platform.OS can't be redefined on React Native's own object: hand the module a proxy instead.
  const Platform = platform && {
    ...reactNative.Platform,
    OS: platform,
    select: (o: Record<string, unknown>) => o[platform] ?? o.default,
  };
  const rn = Platform
    ? new Proxy(reactNative, { get: (target, key) => (key === 'Platform' ? Platform : target[key]) })
    : reactNative;
  let mod!: T;
  jest.isolateModules(() => {
    jest.doMock('react', () => react);
    jest.doMock('react-native', () => rn);
    mod = load();
  });
  return mod;
}

/**
 * Like the app's runtime: Hermes has no `crypto.getRandomValues` (Jest runs on Node, which has one), and
 * Math.random must never be used for secrets, so it throws here.
 */
export function likeHermes(): () => void {
  const crypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
  jest.spyOn(Math, 'random').mockImplementation(() => {
    throw new Error('Math.random used for a secret');
  });
  return () => {
    if (crypto) Object.defineProperty(globalThis, 'crypto', crypto);
  };
}
