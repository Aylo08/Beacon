// Home alert "Your timetable changed": one banner summing up the changes since the last visit
// (src/lib/edtChanges.ts), e.g. "2 classes moved, 1 cancelled", with the first change shown. "Show
// details" lists them all, grouped by day; "Open Mon EDT" goes to the timetable. Dismissing it marks
// the timetable as seen. Part of the home alert stack (`AlertStack`), in the info colours.
import { useState } from 'react';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Banner, BannerText } from './Banner';
import { changeDay, describeChange, summarizeChanges, type TimetableChange } from '../lib/edtDiff';
import { markTimetableSeen, useTimetableChanges } from '../lib/edtChanges';
import { t } from '../lib/i18n';
import { makeStyles, useAppTheme } from '../lib/theme';
import { shortDayLabel } from '../lib/time';

export function TimetableChangesBanner({ badge }: { badge?: string }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const changes = useTimetableChanges();
  const [open, setOpen] = useState(false);
  if (!changes.length) return null;
  const tint = { bg: colors.infoBg, border: colors.infoBorder, text: colors.infoText };
  // Folded under other alerts (badge shown): a tap expands the stack, so no buttons of our own.
  const interactive = badge === undefined;

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((o) => !o);
  };

  return (
    <Banner colors={tint} icon="calendar-2-line" title={t('edtChanges.title')} badge={badge} onDismiss={markTimetableSeen}>
      <BannerText color={tint.text}>{summarizeChanges(changes)}</BannerText>
      {open && interactive ? (
        <View style={styles.list}>
          {groupByDay(changes).map(([day, items]) => (
            <View key={day} style={styles.day}>
              <Text style={styles.dayLabel}>{shortDayLabel(day)}</Text>
              {items.map((c, i) => (
                <BannerText key={i} color={tint.text}>
                  {describeChange(c)}
                </BannerText>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <BannerText color={tint.text}>
          {shortDayLabel(changeDay(changes[0]))} · {describeChange(changes[0])}
        </BannerText>
      )}
      {interactive && (
        <View style={styles.actions}>
          {changes.length > 1 && (
            <Pressable
              onPress={toggle}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              style={({ pressed }) => [styles.button, styles.secondary, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryText}>{t(open ? 'edtChanges.hideDetails' : 'edtChanges.showDetails')}</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => router.push('/perso')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed]}
          >
            <Text style={styles.primaryText}>{t('edtChanges.open', { tab: t('tabs.timetable') })}</Text>
          </Pressable>
        </View>
      )}
    </Banner>
  );
}

function groupByDay(changes: TimetableChange[]): [string, TimetableChange[]][] {
  const days = new Map<string, TimetableChange[]>();
  for (const c of changes) {
    const day = changeDay(c);
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  return [...days];
}

const useStyles = makeStyles((c) => ({
  list: { gap: 8 },
  day: { gap: 2 },
  dayLabel: { fontSize: 13, fontWeight: '700', color: c.infoText },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  button: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999 },
  secondary: { borderWidth: 1, borderColor: c.infoBorder },
  secondaryText: { fontSize: 14, fontWeight: '600', color: c.infoText },
  primary: { backgroundColor: c.infoButton },
  primaryText: { fontSize: 14, fontWeight: '700', color: c.onInfoButton },
  pressed: { opacity: 0.7 },
}));
