// A list of options, the selected one ticked: the content of `OptionSheet`, and shown as is in a `SideRail`
// (landscape) where there is room for the whole list instead of a button that opens a sheet. Scrolls when it is
// longer than its space.
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { makeStyles, useAppTheme } from '../lib/theme';
import { Icon } from './Icon';

export type Option = { value: string; label: string; detail?: string };

type Props = {
  options: Option[];
  value: string;
  onSelect: (value: string) => void;
  /** Smaller rows, for a side rail. */
  compact?: boolean;
  style?: ComponentProps<typeof ScrollView>['style'];
  /** Accessible name of the list. */
  label?: string;
};

export function OptionList({ options, value, onSelect, compact, style, label }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return (
    <ScrollView style={style} accessibilityLabel={label} keyboardShouldPersistTaps="handled">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onSelect(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.row,
              compact && styles.rowCompact,
              compact && selected && styles.rowSelected,
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[styles.label, compact && styles.labelCompact, selected && styles.selectedLabel]}
              numberOfLines={compact ? 2 : undefined}
            >
              {o.label}
            </Text>
            {o.detail && <Text style={[styles.detail, compact && styles.detailCompact]}>{o.detail}</Text>}
            {selected && <Icon name="check-line" size={compact ? 16 : 20} color={colors.primary} />}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 8 },
  rowCompact: { gap: 6, paddingVertical: 8 },
  rowSelected: { backgroundColor: c.bg },
  pressed: { backgroundColor: c.pressed },
  label: { flex: 1, fontSize: 15, color: c.text },
  labelCompact: { fontSize: 13 },
  selectedLabel: { fontWeight: '700', color: c.primary },
  detail: { fontSize: 13, color: c.textMuted },
  detailCompact: { fontSize: 12 },
}));
