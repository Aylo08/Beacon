// Side column of controls next to a grid in landscape (Mon EDT, Salles): on a phone turned sideways, height is what
// is missing, so the date bar, the selectors and the status line move from below the grid to its left side: the
// selector's whole list on top (scrolling when it's long), the date bar and the status line at the bottom. The
// rail's background runs to the screen edge, under the left safe-area inset (camera cutout / rounded corner), and
// its controls start after it.
import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
  /** Top of the rail, takes the room left by the bottom controls: a list there scrolls on its own (`flexShrink`). */
  children: ReactNode;
  /** Controls pinned above the footer (date bar), within thumb's reach. */
  bottom?: ReactNode;
  /** Pinned at the very bottom of the rail (status line). */
  footer?: ReactNode;
};

export function SideRail({ insetLeft, children, bottom, footer }: Props) {
  const styles = useStyles();
  return (
    <View style={[styles.rail, { width: RAIL_W + insetLeft, paddingLeft: insetLeft }]}>
      <View style={styles.content}>{children}</View>
      {bottom && <View style={styles.bottom}>{bottom}</View>}
      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  );
}

/** Small heading above a list in the rail. */
export function RailTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
      {children}
    </Text>
  );
}

const useStyles = makeStyles((c) => ({
  rail: {
    backgroundColor: c.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  content: { flex: 1, minHeight: 0, gap: 8, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 },
  bottom: { paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  title: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: c.textMuted,
    paddingHorizontal: 8,
  },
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
