// Side column of controls next to a grid in landscape (Mon EDT, Salles): on a phone turned sideways, height is what
// is missing, so the date bar, the selectors and the status line move from below the grid to its left side. The
// rail's background runs to the screen edge, under the left safe-area inset (camera cutout / rounded corner), and
// its controls start after it.
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { makeStyles } from '../lib/theme';

/** Width of the rail's controls (dp), without the safe-area inset. */
export const RAIL_W = 200;

/** True when the window is wider than tall: the grids then show their controls in a `SideRail`. */
export function useSideLayout(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height;
}

type Props = {
  /** Left safe-area inset, covered by the rail's background. */
  insetLeft: number;
  children: ReactNode;
  /** Pinned at the bottom of the rail (status line). */
  footer?: ReactNode;
};

export function SideRail({ insetLeft, children, footer }: Props) {
  const styles = useStyles();
  return (
    <View style={[styles.rail, { width: RAIL_W + insetLeft, paddingLeft: insetLeft }]}>
      {/* Scrolls in very short windows (split screen) rather than cutting controls off. */}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
        {children}
      </ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  rail: {
    backgroundColor: c.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  content: { gap: 12, padding: 10 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
}));
