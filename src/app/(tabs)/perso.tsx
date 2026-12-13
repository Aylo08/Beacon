// "Mon EDT": the user's default timetable (events_perso). Phones in portrait: one weekday,
// swipe left/right to change day (weekends are skipped: the university is closed). Wide screens and landscape:
// Monday–Friday week. In landscape the controls (date bar, timetable picker, status) move to a side rail so the grid
// keeps the window's height. The date bar's history button (next to reload) opens the timetable changes (/changes),
// with a dot while some are unread. Home widgets open it on a given day and class (`timetableLink` in homeLinks.ts).
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AgendaGrid } from '../../components/AgendaGrid';
import { DateBar } from '../../components/DateBar';
import { DayPager } from '../../components/DayPager';
import { EventSheet } from '../../components/EventSheet';
import { Icon } from '../../components/Icon';
import { OfflineNotice } from '../../components/OfflineNotice';
import { OptionSheet } from '../../components/OptionSheet';
import { SideRail, useSideLayout } from '../../components/SideRail';
import type { RoomEvent } from '../../lib/edt';
import { useChangeHistory } from '../../lib/edtHistory';
import { eventDay } from '../../lib/events';
import { parseTimetableLink } from '../../lib/homeLinks';
import { usePersonalData } from '../../lib/personalData';
import { makeStyles, useAppTheme } from '../../lib/theme';
import { addDays, addWeekdays, dayLabel, mondayOf, shortDayLabel, todayKey, weekdayOnOrAfter } from '../../lib/time';
import { t } from '../../lib/i18n';

const WIDE_BREAKPOINT = 768;

export default function PersonalScreen() {
  const { width } = useWindowDimensions();
  const side = useSideLayout();
  const week = side || width >= WIDE_BREAKPOINT;
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { favoris, selected: favori, selectFavori, events, error, reload, refreshing } = usePersonalData();
  const [pickerOpen, setPickerOpen] = useState(false);
  const { unread } = useChangeHistory();
  const focused = useIsFocused();

  // Always a weekday (a weekend day → the next Monday).
  const [day, setDayRaw] = useState(() => weekdayOnOrAfter(todayKey()));
  const setDay = useCallback((d: string) => setDayRaw(weekdayOnOrAfter(d)), []);
  const [recenter, setRecenter] = useState(0);
  const [selected, setSelected] = useState<RoomEvent | null>(null);
  // Time to centre on a day, set by a home widget's link (else the current time / first class).
  const [focus, setFocus] = useState<{ day: string; minutes: number } | null>(null);

  // A link from a home widget: go to its day (once per link; the tab stays mounted between links).
  const link = parseTimetableLink(useLocalSearchParams());
  const [linkOpened, setLinkOpened] = useState<string | null>(null);
  if (link && link.open !== linkOpened) {
    setLinkOpened(link.open);
    setDay(link.day);
    setFocus(link.minutes !== undefined ? { day: link.day, minutes: link.minutes } : null);
    setRecenter((n) => n + 1);
  }

  // Week view: Mon–Fri of the selected day's week.
  const weekDays = useMemo(() => {
    const monday = mondayOf(day);
    return Array.from({ length: 5 }, (_, i) => addDays(monday, i));
  }, [day]);
  const shownDays = week ? weekDays : [day];

  // On a weekend, "now" is the next Monday.
  const today = weekdayOnOrAfter(todayKey());
  const live = week ? mondayOf(day) === mondayOf(today) : day === today;
  const goLive = useCallback(() => {
    setFocus(null);
    setDay(todayKey());
    setRecenter((n) => n + 1);
  }, [setDay]);

  const count = events ? events.filter((e) => e.type !== 'Annulation' && shownDays.includes(eventDay(e))).length : 0;

  const grid = error ? (
    <View style={styles.center}>
      <Text style={styles.error}>{error}</Text>
    </View>
  ) : !events ? (
    <View style={styles.center}>
      <ActivityIndicator color={colors.textMuted} />
    </View>
  ) : week ? (
    <AgendaGrid
      active={focused}
      days={weekDays}
      events={events}
      onSelect={setSelected}
      recenter={recenter}
      focus={focus && weekDays.includes(focus.day) ? focus.minutes : undefined}
      insetRight={side ? insets.right : 0}
    />
  ) : (
    <DayPager
      day={day}
      onDayChange={setDay}
      move={addWeekdays}
      renderDay={(d) => (
        <View style={styles.flex}>
          <Text style={styles.dayTitle}>{dayLabel(d)}</Text>
          <AgendaGrid
            active={focused}
            days={[d]}
            events={events}
            onSelect={setSelected}
            recenter={recenter}
            focus={focus?.day === d ? focus.minutes : undefined}
          />
        </View>
      )}
    />
  );

  const dateBar = (
    <DateBar
      vertical={side}
      day={day}
      onDayChange={setDay}
      step={week ? 7 : 1}
      move={week ? addDays : addWeekdays}
      dateLabel={week ? t('perso.weekOf', { day: shortDayLabel(mondayOf(day)) }) : shortDayLabel(day)}
      dateA11yLabel={week ? t('perso.weekOf', { day: dayLabel(mondayOf(day)) }) : dayLabel(day)}
      live={live}
      onLive={goLive}
      onRefresh={reload}
      refreshing={refreshing}
      actions={
        <Pressable
          onPress={() => router.push('/changes')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={unread ? t('perso.changesUnread') : t('nav.changes')}
          style={({ pressed }) => [styles.historyButton, pressed && styles.pressed]}
        >
          <Icon name="history-line" size={22} color={colors.text} />
          {unread && <View style={[styles.dot, { backgroundColor: colors.danger, borderColor: colors.bg }]} />}
        </Pressable>
      }
    />
  );

  const multiple = !!favoris && favoris.length > 1;
  const favoriButton = (
    <Pressable
      onPress={() => setPickerOpen(true)}
      disabled={!multiple}
      accessibilityRole="button"
      accessibilityLabel={`${t('perso.pickerA11y', { name: favori?.name ?? t('perso.personal') })}${multiple ? t('perso.change') : ''}`}
      style={side ? styles.favoriButtonSide : styles.favoriButton}
    >
      <Icon name="calendar-2-line" size={14} color={colors.textSecondary} />
      <Text style={styles.favoriText} numberOfLines={side ? 2 : 1}>
        {favori ? favori.name : t('perso.timetable')}
      </Text>
      {multiple && <Icon name="arrow-down-s-line" size={16} color={colors.textMuted} />}
    </Pressable>
  );

  const status = (
    <>
      <Text style={styles.muted} numberOfLines={1}>
        {events ? t(week ? 'perso.countWeek' : 'perso.countDay', { count }) : t('perso.loading')}
      </Text>
      <OfflineNotice variant="inline" />
    </>
  );

  const sheets = (
    <>
      <OptionSheet
        visible={pickerOpen}
        title={t('perso.timetable')}
        options={(favoris ?? []).map((f) => ({
          value: String(f.id),
          label: f.name,
          detail: f.defaut ? t('perso.default') : undefined,
        }))}
        value={favori ? String(favori.id) : ''}
        onClose={() => setPickerOpen(false)}
        onSelect={(id) => {
          selectFavori(Number(id));
          setPickerOpen(false);
        }}
      />

      <EventSheet event={selected} onClose={() => setSelected(null)} />
    </>
  );

  if (side) {
    // Landscape: controls on the left, the week grid on the whole height. Backgrounds run under the side insets.
    return (
      <View style={[styles.flex, styles.row, { paddingTop: insets.top }]}>
        <SideRail insetLeft={insets.left} footer={status}>
          {dateBar}
          {favoriButton}
        </SideRail>
        <View style={styles.flex}>{grid}</View>
        {sheets}
      </View>
    );
  }

  return (
    <View style={[styles.flex, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.flex}>{grid}</View>

      {dateBar}

      <View style={styles.statusBar}>
        {favoriButton}
        <View style={styles.statusRight}>{status}</View>
      </View>

      {sheets}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  flex: { flex: 1, backgroundColor: c.bg },
  row: { flexDirection: 'row' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: c.bg },
  dayTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: c.text,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    backgroundColor: c.surfaceAlt,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: c.surfaceAlt,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  muted: { color: c.textMuted, fontSize: 12, flexShrink: 1 },
  statusRight: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  historyButton: { padding: 4 },
  dot: { position: 'absolute', top: 2, right: 1, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  pressed: { opacity: 0.6 },
  favoriButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginLeft: -8,
    borderRadius: 999,
  },
  favoriButtonSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.bg,
  },
  favoriText: { fontSize: 12, fontWeight: '600', color: c.textSecondary, flexShrink: 1 },
  error: { color: c.danger, textAlign: 'center' },
}));
