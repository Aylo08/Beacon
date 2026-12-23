// Side insets of the landscape grids (Mon EDT, Salles) without the dead space on the side away from the notch.
// In landscape iOS gives the same safe-area inset on the left and on the right, whichever side the notch (or Dynamic
// Island) is on, so the side rail and the grid each lost ~60 pt. The interface orientation says where the notch is:
// only that side keeps its inset, the other keeps a small margin for the
// rounded corners. Android already gives the cutout's side only, so its insets are used as they are.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';

const { Orientation } = ScreenOrientation;

/** Kept on the side away from the notch, so the screen's rounded corners don't cut text off (pt). */
export const CORNER_INSET = 12;

/**
 * `left` / `right` insets for an interface `orientation`. iOS landscape left = home button (bottom of the phone) on
 * the left, so the notch on the right; landscape right is the reverse. Anything else: the insets as they are.
 */
export function landscapeSideInsets(
  insets: { left: number; right: number },
  orientation: ScreenOrientation.Orientation,
  os: string = Platform.OS,
): { left: number; right: number } {
  if (os !== 'ios') return { left: insets.left, right: insets.right };
  if (orientation === Orientation.LANDSCAPE_LEFT) return { left: Math.min(CORNER_INSET, insets.left), right: insets.right };
  if (orientation === Orientation.LANDSCAPE_RIGHT) return { left: insets.left, right: Math.min(CORNER_INSET, insets.right) };
  return { left: insets.left, right: insets.right };
}

/** The current interface orientation (iOS only; `UNKNOWN` elsewhere, where it isn't needed). */
function useInterfaceOrientation(): ScreenOrientation.Orientation {
  const [orientation, setOrientation] = useState(Orientation.UNKNOWN);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let active = true;
    ScreenOrientation.getOrientationAsync()
      .then((o) => active && setOrientation(o))
      .catch(() => {});
    // Also fires on a 180° turn (landscape left ↔ right), which doesn't change the window's size.
    const sub = ScreenOrientation.addOrientationChangeListener((e) => setOrientation(e.orientationInfo.orientation));
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return orientation;
}

/** Left / right safe-area insets, keeping only the notch's side in landscape on iOS. */
export function useSideInsets(): { left: number; right: number } {
  const insets = useSafeAreaInsets();
  return landscapeSideInsets(insets, useInterfaceOrientation());
}
