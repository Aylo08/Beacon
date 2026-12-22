import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { flush, freshModule } from '../../../tests/helpers';

const mockLocation = {
  Accuracy: { Balanced: 3, High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
};
jest.mock('expo-location', () => mockLocation);

let granted: boolean;
let grantOnRequest: boolean;
beforeEach(() => {
  granted = false;
  grantOnRequest = true;
  mockLocation.getForegroundPermissionsAsync.mockImplementation(async () => ({ granted }));
  mockLocation.requestForegroundPermissionsAsync.mockImplementation(async () => {
    granted = grantOnRequest;
    return { granted };
  });
});

// A fresh copy each time (the preference lives in a module-level store), with its own strings.
let t: typeof import('../../lib/i18n').t;
function load() {
  const mod = freshModule(() => ({
    ...(require('../LocationContextSettings') as typeof import('../LocationContextSettings')),
    i18n: require('../../lib/i18n') as typeof import('../../lib/i18n'),
  }));
  t = mod.i18n.t;
  return mod.LocationContextSettings;
}

const toggle = () => screen.getByRole('switch', { name: t('settings.locationContext', { name: 'Dynamic Location Context' }) });

test('turning it on asks for the location permission', async () => {
  const LocationContextSettings = load();
  const onPermission = jest.fn();
  await render(<LocationContextSettings onPermission={onPermission} />);
  await act(flush);
  expect(toggle()).toHaveProp('value', false);
  await fireEvent(toggle(), 'valueChange', true);
  await act(flush);
  expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(onPermission).toHaveBeenCalledWith(true);
  expect(toggle()).toHaveProp('value', true);
  expect(screen.queryByText(t('settings.locationContextDenied'))).toBeNull();
});

test('stays off with a note when the permission is refused (no note in the onboarding)', async () => {
  grantOnRequest = false;
  const LocationContextSettings = load();
  const onPermission = jest.fn();
  const { rerender } = await render(<LocationContextSettings onPermission={onPermission} />);
  await act(flush);
  await fireEvent(toggle(), 'valueChange', true);
  await act(flush);
  expect(onPermission).toHaveBeenCalledWith(false);
  expect(toggle()).toHaveProp('value', false);
  expect(screen.getByText(t('settings.locationContextDenied'))).toBeOnTheScreen();
  await rerender(<LocationContextSettings deniedNote={false} />);
  expect(screen.queryByText(t('settings.locationContextDenied'))).toBeNull();
});

test('says when it is on but the permission was taken back', async () => {
  granted = true;
  const LocationContextSettings = load();
  await render(<LocationContextSettings />);
  await act(flush);
  await fireEvent(toggle(), 'valueChange', true);
  await act(flush);
  expect(screen.queryByText(t('settings.locationContextDenied'))).toBeNull();
  // Taken back in the phone settings, then the screen is opened again.
  granted = false;
  const Again = load();
  await render(<Again />);
  await act(flush);
  expect(screen.getAllByText(t('settings.locationContextDenied')).length).toBeGreaterThan(0);
});
