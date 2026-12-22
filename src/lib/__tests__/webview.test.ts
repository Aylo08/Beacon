import { Linking } from 'react-native';
import type {
  ShouldStartLoadRequest,
  ShouldStartLoadRequestEvent,
  WebViewMessageEvent,
} from 'react-native-webview/lib/WebViewTypes';
import { createOnShouldStartLoadWithRequest, defaultOriginWhitelist } from 'react-native-webview/lib/WebViewShared';
import { getRandomValues } from 'expo-crypto';
import { flush, likeHermes } from '../../../tests/helpers';
import { allowOnly, newMessageNonce, ORIGIN_WHITELIST, postScript, trustedMessage } from '../webview';

const HOSTS = ['cas.univ-avignon.fr'];
const req = (url: string, isTopFrame?: boolean) => ({ url, isTopFrame }) as ShouldStartLoadRequest;
const msg = (url: string, data: string) => ({ nativeEvent: { url, data } }) as WebViewMessageEvent;

describe('allowOnly', () => {
  let openURL: jest.SpyInstance;
  beforeEach(() => {
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  it('allows https pages on the expected hosts, sub-frames and about:blank', () => {
    expect(allowOnly(req('https://cas.univ-avignon.fr/cas/login'), HOSTS)).toBe(true);
    expect(allowOnly(req('https://ads.example.com/frame', false), HOSTS)).toBe(true);
    expect(allowOnly(req('about:blank'), HOSTS)).toBe(true);
    expect(openURL).not.toHaveBeenCalled();
  });

  it('opens other web links in the browser instead', () => {
    expect(allowOnly(req('https://www.univ-avignon.fr/aide'), HOSTS)).toBe(false);
    expect(allowOnly(req('http://cas.univ-avignon.fr/cas/login'), HOSTS)).toBe(false); // not https
    expect(openURL.mock.calls).toEqual([['https://www.univ-avignon.fr/aide'], ['http://cas.univ-avignon.fr/cas/login']]);
  });

  it('blocks other schemes without opening them', () => {
    expect(allowOnly(req('javascript:alert(1)'), HOSTS)).toBe(false);
    expect(allowOnly(req('intent://scan#Intent;end'), HOSTS)).toBe(false);
    expect(allowOnly(req('file:///etc/passwd'), HOSTS)).toBe(false);
    expect(allowOnly(req('otherapp://pay?amount=10'), HOSTS)).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
  });

  it('hands mail and phone links to the system', () => {
    expect(allowOnly(req('mailto:support@univ-avignon.fr'), HOSTS)).toBe(false);
    expect(allowOnly(req('tel:+33490000000'), HOSTS)).toBe(false);
    expect(openURL.mock.calls).toEqual([['mailto:support@univ-avignon.fr'], ['tel:+33490000000']]);
  });

  it('only lets sub-frames load web pages, and never opens what they navigate to', () => {
    expect(allowOnly(req('http://tracker.example.com/pixel', false), HOSTS)).toBe(true);
    expect(allowOnly(req('otherapp://pay?amount=10', false), HOSTS)).toBe(false);
    expect(allowOnly(req('intent://scan#Intent;end', false), HOSTS)).toBe(false);
    expect(allowOnly(req('mailto:a@b.fr', false), HOSTS)).toBe(false);
    expect(allowOnly(req('javascript:alert(1)', false), HOSTS)).toBe(false);
    expect(allowOnly(req('data:text/html,<script>1</script>', false), HOSTS)).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
  });

  it('with ORIGIN_WHITELIST, react-native-webview leaves every URL to allowOnly instead of opening it', async () => {
    const canOpenURL = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    const load = jest.fn();
    const handler = (whitelist: readonly string[]) =>
      createOnShouldStartLoadWithRequest(load, whitelist, (r) => allowOnly(r, HOSTS));
    const event = (url: string, lockIdentifier: number, isTopFrame = true) =>
      ({ nativeEvent: { url, lockIdentifier, isTopFrame } }) as unknown as ShouldStartLoadRequestEvent;

    handler(ORIGIN_WHITELIST)(event('otherapp://pay?amount=10', 1));
    handler(ORIGIN_WHITELIST)(event('otherapp://pay?amount=10', 2, false));
    handler(ORIGIN_WHITELIST)(event('https://cas.univ-avignon.fr/cas/login', 3));
    await flush();
    expect(load.mock.calls).toEqual([
      [false, 'otherapp://pay?amount=10', 1],
      [false, 'otherapp://pay?amount=10', 2],
      [true, 'https://cas.univ-avignon.fr/cas/login', 3],
    ]);
    expect(canOpenURL).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();

    // What it prevents: with the library's default list, the link is opened before allowOnly is asked.
    handler(defaultOriginWhitelist)(event('otherapp://pay?amount=10', 4, false));
    await flush();
    expect(openURL).toHaveBeenCalledWith('otherapp://pay?amount=10');
  });

  it('every WebView of the app sets ORIGIN_WHITELIST and goes through allowOnly', () => {
    const fs = require('node:fs') as {
      readdirSync(dir: string, o: { recursive: true }): string[];
      readFileSync(path: string, encoding: 'utf8'): string;
    };
    // src/, from this file's path (the tests have no Node types, so no __dirname).
    const root = (expect.getState().testPath ?? '').replace(/[\\/]lib[\\/]__tests__[\\/][^\\/]+$/, '');
    const files = fs
      .readdirSync(root, { recursive: true })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .map((f) => ({ f, src: fs.readFileSync(`${root}/${f}`, 'utf8') }))
      .filter(({ src }) => src.includes('<WebView'));
    expect(files.map(({ f }) => f.replace(/\\/g, '/')).sort()).toEqual([
      'app/izly-login.tsx',
      'app/login.tsx',
      'components/CardLogin.tsx',
    ]);
    for (const { f, src } of files) {
      const views = src.split('<WebView').length - 1;
      expect([f, src.split('originWhitelist={ORIGIN_WHITELIST}').length - 1]).toEqual([f, views]);
      expect([f, src.includes('allowOnly(req')]).toEqual([f, true]);
    }
  });

  it('does not accept a look-alike host', () => {
    expect(allowOnly(req('https://cas.univ-avignon.fr.evil.com/'), HOSTS)).toBe(false);
  });
});

describe('message nonce', () => {
  it('makes a fresh 128-bit hex nonce each time', () => {
    const a = newMessageNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newMessageNonce()).not.toBe(a);
  });

  it('comes from the OS random source, also where crypto.getRandomValues is missing (Hermes)', () => {
    const restore = likeHermes();
    try {
      expect(newMessageNonce()).toMatch(/^[0-9a-f]{32}$/);
      expect(getRandomValues).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it('postScript signs messages with the nonce', () => {
    const posted: string[] = [];
    const window = { ReactNativeWebView: { postMessage: (s: string) => posted.push(s) } };
    new Function('window', `(${postScript('n"1')})({ a: 1 })`)(window);
    expect(JSON.parse(posted[0])).toEqual({ a: 1, nonce: 'n"1' });
  });

  it('trustedMessage needs the expected host and nonce', () => {
    const data = JSON.stringify({ nonce: 'abc', user: 'x' });
    expect(trustedMessage(msg('https://cas.univ-avignon.fr/x', data), HOSTS, 'abc')).toEqual({ nonce: 'abc', user: 'x' });
    expect(trustedMessage(msg('https://evil.com/', data), HOSTS, 'abc')).toBeNull();
    expect(trustedMessage(msg('https://cas.univ-avignon.fr/x', data), HOSTS, 'other')).toBeNull();
    expect(trustedMessage(msg('https://cas.univ-avignon.fr/x', 'not json'), HOSTS, 'abc')).toBeNull();
    expect(trustedMessage(msg('https://cas.univ-avignon.fr/x', 'null'), HOSTS, 'abc')).toBeNull();
  });
});
