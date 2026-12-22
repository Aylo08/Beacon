import { freshModule } from '../../../tests/helpers';

/** beaconApi.ts as built with EXPO_PUBLIC_BEACON_API_URL = `url` (read when the module loads). */
function load(url: string | undefined) {
  const saved = process.env.EXPO_PUBLIC_BEACON_API_URL;
  if (url === undefined) delete process.env.EXPO_PUBLIC_BEACON_API_URL;
  else process.env.EXPO_PUBLIC_BEACON_API_URL = url;
  try {
    return freshModule(() => require('../beaconApi') as typeof import('../beaconApi'));
  } finally {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_BEACON_API_URL;
    else process.env.EXPO_PUBLIC_BEACON_API_URL = saved;
  }
}

describe('isBeaconUrl', () => {
  it('accepts URLs on the Beacon server only', () => {
    const api = load('https://beacon.example.org/');
    expect(api.beaconApiAvailable).toBe(true);
    expect(api.isBeaconUrl('https://beacon.example.org/v1/content/files/a.json?v=1')).toBe(true);
    expect(api.isBeaconUrl('https://evil.example.com/v1/content/files/a.json')).toBe(false);
    expect(api.isBeaconUrl('https://beacon.example.org.evil.com/a.json')).toBe(false);
    expect(api.isBeaconUrl('https://evil.com@beacon.example.org.evil.com/')).toBe(false);
    expect(api.isBeaconUrl('http://beacon.example.org/a.json')).toBe(false); // other scheme, other origin
    expect(api.isBeaconUrl('https://beacon.example.org:8443/a.json')).toBe(false);
    expect(api.isBeaconUrl('/v1/content/files/a.json')).toBe(false);
    expect(api.isBeaconUrl('not a url')).toBe(false);
  });

  it('accepts nothing when the build has no Beacon server', () => {
    const api = load(undefined);
    expect(api.beaconApiAvailable).toBe(false);
    expect(api.isBeaconUrl('https://beacon.example.org/a.json')).toBe(false);
  });
});
