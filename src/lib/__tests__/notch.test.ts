import { Orientation } from 'expo-screen-orientation';
import { CORNER_INSET, landscapeSideInsets } from '../notch';

jest.mock('expo-screen-orientation', () => ({
  Orientation: { UNKNOWN: 0, PORTRAIT_UP: 1, PORTRAIT_DOWN: 2, LANDSCAPE_LEFT: 3, LANDSCAPE_RIGHT: 4 },
  getOrientationAsync: jest.fn(async () => 0),
  addOrientationChangeListener: jest.fn(() => ({ remove: jest.fn() })),
}));

const both = { left: 59, right: 59 };

describe('landscapeSideInsets', () => {
  it('keeps the notch side on iOS, and a small margin on the other', () => {
    expect(landscapeSideInsets(both, Orientation.LANDSCAPE_LEFT, 'ios')).toEqual({ left: CORNER_INSET, right: 59 });
    expect(landscapeSideInsets(both, Orientation.LANDSCAPE_RIGHT, 'ios')).toEqual({ left: 59, right: CORNER_INSET });
  });

  it('never adds a margin where there was no inset', () => {
    expect(landscapeSideInsets({ left: 0, right: 0 }, Orientation.LANDSCAPE_LEFT, 'ios')).toEqual({ left: 0, right: 0 });
  });

  it('keeps both insets while the orientation is unknown or portrait', () => {
    expect(landscapeSideInsets(both, Orientation.UNKNOWN, 'ios')).toEqual(both);
    expect(landscapeSideInsets({ left: 0, right: 0 }, Orientation.PORTRAIT_UP, 'ios')).toEqual({ left: 0, right: 0 });
  });

  it('uses the insets as they are on Android (already the cutout side only)', () => {
    expect(landscapeSideInsets({ left: 32, right: 0 }, Orientation.LANDSCAPE_LEFT, 'android')).toEqual({ left: 32, right: 0 });
  });
});
