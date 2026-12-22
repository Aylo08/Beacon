import { act, renderHook } from '@testing-library/react-native';
import { __store } from 'expo-secure-store';
import { flush, freshModule } from '../../../tests/helpers';
import { distanceM } from '../bus';

// The mock is shared by every fresh copy of the modules (a `mock…` variable, initialised before any require).
type Fix = { coords: { latitude: number; longitude: number; accuracy: number | null } };
const mockLocation = {
  Accuracy: { Balanced: 3, High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
};
jest.mock('expo-location', () => mockLocation);
const mockHomeCoords: { value: [number, number] | null } = { value: null };
jest.mock('../bus', () => ({
  ...jest.requireActual('../bus'),
  loadTimetable: async () => ({ stopCoords: mockHomeCoords.value ? { Home: mockHomeCoords.value } : {} }),
}));

type PlaceContext = typeof import('../placeContext');
const load = () => freshModule(() => require('../placeContext') as PlaceContext);

const CENTRE: [number, number] = [43.9492, 4.818];
const AGROPARC: [number, number] = [43.91, 4.8888];
/** `metres` north of `p`. */
const north = ([lat, lon]: [number, number], metres: number): [number, number] => [lat + metres / 111_195, lon];
const fix = ([latitude, longitude]: [number, number], accuracy: number | null = 20): Fix => ({
  coords: { latitude, longitude, accuracy },
});

let granted: boolean;
let grantOnRequest: boolean;
let current: Fix | Error;
beforeEach(() => {
  granted = true;
  grantOnRequest = true;
  current = fix(CENTRE);
  mockHomeCoords.value = null;
  mockLocation.getForegroundPermissionsAsync.mockImplementation(async () => ({ granted }));
  mockLocation.requestForegroundPermissionsAsync.mockImplementation(async () => {
    granted = grantOnRequest;
    return { granted };
  });
  mockLocation.getLastKnownPositionAsync.mockImplementation(async () => null);
  mockLocation.getCurrentPositionAsync.mockImplementation(async () => {
    if (current instanceof Error) throw current;
    return current;
  });
});

describe('classify', () => {
  const { classify, nearestSite, CAMPUS_ENTER_M, CAMPUS_LEAVE_M, HOME_ENTER_M, HOME_LEAVE_M, MAX_ACCURACY_M } = load();
  const place = (
    coords: [number, number],
    previous = null as ReturnType<typeof classify>,
    home: [number, number] | null = null,
  ) => classify({ coords, accuracy: 20 }, home, previous, 1000);

  it('tells which campus you are on, with each campus’s distance', () => {
    expect(place(CENTRE)).toMatchObject({ site: 'centre', nearHome: false, at: 1000, coords: CENTRE });
    expect(place(AGROPARC)?.site).toBe('agroparc');
    expect(place([43.9123, 4.8893])?.site).toBe('agroparc'); // Agrosciences
    const station = place([43.942, 4.805])!;
    expect(station.site).toBeNull();
    expect(station.distance.centre).toBeCloseTo(distanceM([43.942, 4.805], CENTRE), 0);
    expect(nearestSite(station)).toBe('centre');
    expect(nearestSite(place(north(AGROPARC, -2000))!)).toBe('agroparc');
  });

  it('is wider to leave a campus than to enter it', () => {
    const between = north(CENTRE, (CAMPUS_ENTER_M + CAMPUS_LEAVE_M) / 2);
    expect(place(between)?.site).toBeNull();
    expect(place(between, place(CENTRE))?.site).toBe('centre');
    expect(place(north(CENTRE, CAMPUS_LEAVE_M + 20), place(CENTRE))?.site).toBeNull();
  });

  it('near home: within 500 m of the home stop, until 600 m once there', () => {
    const home: [number, number] = [43.93, 4.85];
    expect(place(north(home, HOME_ENTER_M - 20), null, home)?.nearHome).toBe(true);
    const between = north(home, (HOME_ENTER_M + HOME_LEAVE_M) / 2);
    expect(place(between, null, home)?.nearHome).toBe(false);
    expect(place(between, place(home, null, home), home)?.nearHome).toBe(true);
    expect(place(home, null, null)?.nearHome).toBe(false); // no home stop
  });

  it('refuses imprecise fixes', () => {
    expect(classify({ coords: CENTRE, accuracy: MAX_ACCURACY_M + 1 }, null, null, 0)).toBeNull();
    expect(classify({ coords: CENTRE, accuracy: null }, null, null, 0)?.site).toBe('centre');
  });

  it('fakePlace (debug panel) gives the same shape', () => {
    const { fakePlace } = load();
    expect(fakePlace('agroparc', null, 5)).toMatchObject({ site: 'agroparc', at: 5 });
    expect(fakePlace('home', [43.93, 4.85], 5)).toMatchObject({ site: null, nearHome: true });
    expect(fakePlace('away', [43.93, 4.85], 5)).toMatchObject({ site: null, nearHome: false });
  });
});

describe('the preference', () => {
  it('is off by default, asks for the permission when turned on, and is kept', async () => {
    const pc = load();
    const { result } = await renderHook(() => pc.useLocationContextEnabled());
    await act(flush);
    expect(result.current).toBe(false);
    granted = false;
    await act(async () => {
      expect(await pc.setLocationContext(true)).toBe(true);
    });
    expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(true);
    expect([...__store.values()]).toContain('1');
    // Another launch reads it back.
    const again = load();
    const { result: next } = await renderHook(() => again.useLocationContextEnabled());
    await act(flush);
    expect(next.current).toBe(true);
  });

  it('stays off when the permission is refused', async () => {
    const pc = load();
    granted = false;
    grantOnRequest = false;
    expect(await pc.setLocationContext(true)).toBe(false);
    const { result } = await renderHook(() => pc.useLocationContextEnabled());
    await act(flush);
    expect(result.current).toBe(false);
  });
});

describe('reading the place', () => {
  async function enabled() {
    const pc = load();
    await pc.setLocationContext(true);
    return pc;
  }

  it('usePlace reads the position when shown and every minute, at Balanced accuracy, and nothing when off', async () => {
    jest.useFakeTimers();
    const pc = await enabled();
    const { result, rerender } = await renderHook(({ active }: { active: boolean }) => pc.usePlace(active, null), {
      initialProps: { active: true },
    });
    await act(flush);
    expect(result.current).toMatchObject({ site: 'centre' });
    expect(mockLocation.getCurrentPositionAsync).toHaveBeenLastCalledWith({ accuracy: mockLocation.Accuracy.Balanced });
    current = fix(AGROPARC);
    await act(async () => {
      jest.advanceTimersByTime(pc.READ_MS);
      await flush();
    });
    expect(result.current?.site).toBe('agroparc');
    expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
    // Not shown: no reads.
    await rerender({ active: false });
    await act(async () => {
      jest.advanceTimersByTime(5 * pc.READ_MS);
      await flush();
    });
    expect(mockLocation.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
    // Turned off: forgotten.
    await act(() => pc.setLocationContext(false));
    expect(result.current).toBeNull();
  });

  it('uses a fix from the last minute without asking for a new one', async () => {
    const pc = await enabled();
    mockLocation.getLastKnownPositionAsync.mockImplementation(async () => fix(AGROPARC));
    await pc.readPlace(null);
    const { result } = await renderHook(() => pc.usePlace(false, null));
    expect(result.current?.site).toBe('agroparc');
    expect(mockLocation.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 60_000, requiredAccuracy: 200 });
    expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('knows the home stop', async () => {
    mockHomeCoords.value = north(CENTRE, 2000);
    const pc = await enabled();
    current = fix(north(CENTRE, 2100));
    await pc.readPlace('Home');
    const { result } = await renderHook(() => pc.usePlace(false, 'Home'));
    expect(result.current).toMatchObject({ site: null, nearHome: true });
  });

  it('keeps the last place for a few minutes when a read fails or is imprecise, not when the permission is gone', async () => {
    jest.useFakeTimers();
    const pc = await enabled();
    await pc.readPlace(null);
    const { result } = await renderHook(() => pc.usePlace(false, null));
    expect(result.current?.site).toBe('centre');
    current = new Error('Location services are off');
    await act(() => pc.readPlace(null));
    expect(result.current?.site).toBe('centre');
    current = fix(AGROPARC, 2000);
    await act(() => pc.readPlace(null));
    expect(result.current?.site).toBe('centre');
    // Too old: unknown.
    jest.advanceTimersByTime(pc.PLACE_MAX_AGE_MS + 1);
    await act(() => pc.readPlace(null));
    expect(result.current).toBeNull();
    // Permission taken back: unknown at once.
    current = fix(CENTRE);
    await act(() => pc.readPlace(null));
    expect(result.current?.site).toBe('centre');
    granted = false;
    await act(() => pc.readPlace(null));
    expect(result.current).toBeNull();
  });

  it('usePlace hides a place that got old (back from the background)', async () => {
    jest.useFakeTimers();
    const pc = await enabled();
    await pc.readPlace(null);
    const { result, rerender } = await renderHook(({ active }: { active: boolean }) => pc.usePlace(active, null), {
      initialProps: { active: false },
    });
    expect(result.current?.site).toBe('centre');
    current = new Error('timeout');
    jest.advanceTimersByTime(pc.PLACE_MAX_AGE_MS + 1);
    await rerender({ active: true });
    await act(flush);
    expect(result.current).toBeNull();
  });
});
