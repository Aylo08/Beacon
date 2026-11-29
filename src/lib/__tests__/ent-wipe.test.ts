import { __dirs as dirs, __files as disk } from 'expo-file-system';
import { __store as keychain } from 'expo-secure-store';
import { base64, headersOf, mockFetch } from '../../../tests/helpers';
import { ENT_SERVICE, fetchEntInfo } from '../ent';

jest.mock('../beaconApi', () => ({ beaconApiAvailable: true, beaconRequest: jest.fn(async () => 0) }));
const mockClearCookies = jest.fn((cb: (cleared: boolean) => void) => cb(true));
jest.mock('react-native/Libraries/Network/RCTNetworking', () => ({
  __esModule: true,
  default: { clearCookies: (cb: (c: boolean) => void) => mockClearCookies(cb) },
}));

const jwt = (sub: string) => `h.${base64(JSON.stringify({ sub })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.s`;

describe('fetchEntInfo', () => {
  function ent({ sub = 'jdupont', info = { uid: 'jdupont', nom: 'Dupont', prenom: 'Jean' } as object } = {}) {
    return mockFetch((url, init) => {
      if (url.startsWith('https://cas.univ-avignon.fr'))
        return init.method === 'POST'
          ? new Response(null, { status: 302, headers: { Location: `${ENT_SERVICE}?ticket=ST-1` } })
          : new Response('<input name="execution" value="e"/>');
      const path = new URL(url).pathname;
      const cookie = headersOf(init).cookie ?? '';
      if (path === '/uPortal/Login' && url.includes('ticket='))
        return new Response(null, {
          status: 302,
          headers: { Location: '/uPortal/api/cookiecheck', 'Set-Cookie': 'JSESSIONID=ent1; Path=/' },
        });
      if (path === '/uPortal/api/cookiecheck')
        return new Response(null, { status: 302, headers: { Location: '/uPortal/f/welcome/normal/render.uP' } });
      if (path === '/uPortal/api/v5-1/userinfo')
        return new Response(cookie.includes('JSESSIONID=ent1') ? jwt(sub) : jwt('guest'));
      if (path === '/EtiquetteUserUapv/getInfoUser') {
        expect(headersOf(init).authorization).toBe(jwt(sub));
        return new Response(JSON.stringify(info));
      }
      throw new Error(`unexpected ${url}`);
    });
  }

  it('signs in to the ENT and reads the user info, without loading the portal page', async () => {
    const fetch = ent();
    await expect(fetchEntInfo({ username: 'u', password: 'p' })).resolves.toMatchObject({ uid: 'jdupont', nom: 'Dupont' });
    expect(fetch.mock.calls.some(([url]) => String(url).includes('render.uP'))).toBe(false);
  });

  it('fails when the ENT session is a guest one, or the answer is unexpected', async () => {
    ent({ sub: 'guest' });
    await expect(fetchEntInfo({ username: 'u', password: 'p' })).rejects.toThrow('not signed in');
    ent({ info: { error: 'x' } });
    await expect(fetchEntInfo({ username: 'u', password: 'p' })).rejects.toThrow('unexpected response');
  });
});

test('wipeAllData empties the keychain and the app folders, keeping undeliverable server deletions', async () => {
  const { wipeAllData } = require('../../debug/wipe') as typeof import('../../debug/wipe');
  keychain.set('analytics_install_id', 'id-1');
  keychain.set('edt_token', 't');
  disk.set('file:///document/bus-timetable.json', new Uint8Array([1]));
  dirs.add('file:///cache/updates');
  disk.set('file:///cache/updates/x.apk', new Uint8Array([1]));
  await expect(wipeAllData()).resolves.toBe(1); // the (mocked) server could not be reached
  expect([...disk.keys()]).toEqual([]);
  expect([...dirs]).toEqual([]);
  expect(mockClearCookies).toHaveBeenCalled();
  expect([...keychain.entries()].filter(([k]) => k !== 'storage_index')).toEqual([['analytics_pending_delete', '["id-1"]']]);
});
