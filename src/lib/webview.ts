// Guards for the login WebViews (CAS, ENT, Izly). They run scripts that read
// credentials or account data, so they must only ever show the expected sites:
// other web links (help, password reset…) open in the system browser instead, links to
// other apps are never followed, and
// messages are only trusted when they come from the expected host *and* carry
// the WebView's nonce. The nonce matters on Android, where the message bridge is
// exposed to every frame (cross-origin iframes included) and the event's URL is
// the top page's: only our injected script (main frame only) knows the nonce.
import { Linking } from 'react-native';
import type { ShouldStartLoadRequest, WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';
import { hostOf } from './http';
import { isMockUrl } from './mockApi';
import { randomHex } from './random';

/**
 * `originWhitelist` of every guarded WebView: all URLs. react-native-webview's default (http and https only)
 * opens any other URL (another app's link: `otherapp://…`, `intent:`…) with Linking itself, before
 * `onShouldStartLoadWithRequest` runs; with this, every navigation goes through `allowOnly`.
 */
export const ORIGIN_WHITELIST: string[] = ['*'];

/** Pages a sub-frame may load (the page's own content: ads, consent, captcha…): web pages, nothing else. */
const FRAME_URL = /^https?:\/\//i;
/** Links the system may open when the page navigates to them: the browser, the mail app, the dialer. */
const EXTERNAL_URL = /^(https?:\/\/|mailto:|tel:)/i;

/**
 * `onShouldStartLoadWithRequest` helper (with `originWhitelist={ORIGIN_WHITELIST}`): true for https pages on
 * `hosts`, and for web pages in sub-frames, which the page itself controls. Other web, mail and phone links of
 * the page are handed to the system; anything else (other apps' schemes, file:, javascript:, and any
 * non-web URL in a sub-frame) is blocked and never opened. In development builds using the mock API
 * (mockApi.ts), the mock's pages are allowed too (http included).
 */
export function allowOnly(req: ShouldStartLoadRequest, hosts: readonly string[]): boolean {
  if (req.url === 'about:blank') return true;
  if (isMockUrl(req.url)) return true;
  if (req.isTopFrame === false) return FRAME_URL.test(req.url);
  const host = hostOf(req.url);
  if (req.url.startsWith('https://') && host && hosts.includes(host)) return true;
  if (EXTERNAL_URL.test(req.url)) Linking.openURL(req.url).catch(() => {});
  return false;
}

/** A random per-WebView secret for `postScript` / `trustedMessage` (keep it with `useState(newMessageNonce)`). */
export const newMessageNonce = (): string => randomHex(16);

/** Source of a JS function `(message) => void` posting `message` (an object) to the app, signed with `nonce`. */
export const postScript = (nonce: string) =>
  `function (m) { m.nonce = ${JSON.stringify(nonce)}; window.ReactNativeWebView.postMessage(JSON.stringify(m)); }`;

/**
 * The message's parsed JSON if it was posted by a page on `hosts` (or the mock API's pages, in development
 * builds using it) with `nonce` (see postScript), else null.
 */
export function trustedMessage<T>(e: WebViewMessageEvent, hosts: readonly string[], nonce: string): T | null {
  const host = hostOf(e.nativeEvent.url);
  if (!host || !(hosts.includes(host) || isMockUrl(e.nativeEvent.url))) return null;
  try {
    const data = JSON.parse(e.nativeEvent.data) as { nonce?: unknown } | null;
    return data && typeof data === 'object' && data.nonce === nonce ? (data as T) : null;
  } catch {
    return null;
  }
}
