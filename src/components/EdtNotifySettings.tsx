// Réglages → Notifications: how timetable changes are announced (src/lib/edtBackground.ts: off = in the app
// only, periodic = background check + local notification) and which timetable is watched (src/lib/edtWatch.ts:
// one of the favoris, or the one shown in Mon EDT).
import { useState } from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { Icon } from './Icon';
import { OptionSheet } from './OptionSheet';
import { setEdtNotifyMode, useEdtNotifyMode, type NotifyMode } from '../lib/edtBackground';
import { setWatchedTimetable, useWatchState } from '../lib/edtWatch';
import { t } from '../lib/i18n';
import { makeStyles, useAppTheme } from '../lib/theme';

const MODES: NotifyMode[] = ['off', 'periodic'];
const modeLabel = (mode: NotifyMode) => t(`settings.edtNotifyMode.${mode}`);
const modeHint = (mode: NotifyMode) =>
  mode === 'periodic' && Platform.OS === 'ios' ? t('settings.edtNotifyHint.periodicIos') : t(`settings.edtNotifyHint.${mode}`);

/** Value of the "follow Mon EDT" option in the picker. */
const SHOWN = 'shown';

export function EdtNotifySettings() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { mode, restricted } = useEdtNotifyMode();
  const { pref, favoris } = useWatchState();
  const [denied, setDenied] = useState(false);
  const [sheet, setSheet] = useState<'mode' | 'watch' | null>(null);

  const watched = pref === null || pref === undefined ? null : (favoris?.find((f) => f.id === pref) ?? null);
  // Only worth a choice with several timetables (without favoris, events_perso is the only one).
  const canPick = !!favoris && favoris.length > 1;

  return (
    <>
      <Pressable
        onPress={() => setSheet('mode')}
        disabled={mode === undefined}
        accessibilityRole="button"
        accessibilityLabel={`${t('settings.edtNotify')}, ${mode ? modeLabel(mode) : ''}`}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Icon name="calendar-2-line" size={18} color={colors.primary} />
        <Text style={[styles.label, styles.flex1]}>{t('settings.edtNotify')}</Text>
        {mode && <Text style={styles.value}>{modeLabel(mode)}</Text>}
        <Icon name="arrow-right-s-line" size={20} color={colors.textMuted} />
      </Pressable>
      {mode && <Text style={styles.hint}>{modeHint(mode)}</Text>}
      {denied && <Text style={styles.hint}>{t('settings.edtNotifyDenied')}</Text>}
      {mode === 'periodic' && restricted && <Text style={styles.hint}>{t('settings.edtNotifyRestricted')}</Text>}

      {canPick && (
        <Pressable
          onPress={() => setSheet('watch')}
          accessibilityRole="button"
          accessibilityLabel={`${t('settings.edtWatch')}, ${watched?.name ?? t('settings.edtWatchShown', { tab: t('tabs.timetable') })}`}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Icon name="focus-3-line" size={18} color={colors.primary} />
          <Text style={[styles.label, styles.flex1]}>{t('settings.edtWatch')}</Text>
          <Text style={styles.value} numberOfLines={1}>
            {watched?.name ?? t('settings.edtWatchShown', { tab: t('tabs.timetable') })}
          </Text>
          <Icon name="arrow-right-s-line" size={20} color={colors.textMuted} />
        </Pressable>
      )}

      <OptionSheet
        visible={sheet === 'mode'}
        title={t('settings.edtNotify')}
        options={MODES.map((m) => ({ value: m, label: modeLabel(m) }))}
        value={mode ?? 'off'}
        onClose={() => setSheet(null)}
        onSelect={async (value) => {
          setSheet(null);
          const ok = await setEdtNotifyMode(value as NotifyMode).catch(() => false);
          setDenied(!ok);
        }}
      />
      <OptionSheet
        visible={sheet === 'watch'}
        title={t('settings.edtWatch')}
        options={[
          { value: SHOWN, label: t('settings.edtWatchShown', { tab: t('tabs.timetable') }) },
          ...(favoris ?? []).map((f) => ({ value: String(f.id), label: f.name })),
        ]}
        value={watched ? String(watched.id) : SHOWN}
        onClose={() => setSheet(null)}
        onSelect={(value) => {
          setSheet(null);
          setWatchedTimetable(value === SHOWN ? null : Number(value));
        }}
      />
    </>
  );
}

const useStyles = makeStyles((c) => ({
  flex1: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { fontSize: 14, fontWeight: '600', color: c.text },
  value: { fontSize: 14, color: c.textSecondary, maxWidth: 160 },
  hint: { fontSize: 12, color: c.textMuted },
  pressed: { opacity: 0.6 },
}));
