// Réglages → Localisation and the onboarding: the switch of Dynamic Location Context, the now bar's location context
// (src/lib/placeContext.ts, off by default). Turning it on asks for the location permission; it stays off when refused. A note says when
// it is on but the permission was taken back in the phone settings (the now bar then follows the timetable).
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { Icon } from './Icon';
import { LOCATION_CONTEXT_NAME, setLocationContext, useLocationContextEnabled } from '../lib/placeContext';
import { t } from '../lib/i18n';
import { makeStyles, useAppTheme } from '../lib/theme';

/**
 * `onPermission`: told whether the permission was granted after the switch asked for it. `deniedNote`: say when
 * the permission is missing (the onboarding has its own).
 */
export function LocationContextSettings({
  onPermission,
  deniedNote = true,
}: {
  onPermission?: (granted: boolean) => void;
  deniedNote?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const enabled = useLocationContextEnabled();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);

  // On, but without the permission (taken back in the phone settings).
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Location.getForegroundPermissionsAsync()
      .then((p) => !cancelled && setDenied(!p.granted))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const granted = await setLocationContext(on);
      setDenied(!granted);
      if (on) onPermission?.(granted);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.row}>
        <Icon name="focus-3-line" size={18} color={colors.primary} />
        <View style={styles.flex1}>
          <Text style={styles.label}>{t('settings.locationContext', { name: LOCATION_CONTEXT_NAME })}</Text>
          <Text style={styles.hint}>{t('settings.locationContextHint')}</Text>
        </View>
        <Switch
          value={!!enabled}
          disabled={enabled === undefined || busy}
          onValueChange={toggle}
          accessibilityLabel={t('settings.locationContext', { name: LOCATION_CONTEXT_NAME })}
        />
      </View>
      {denied && deniedNote && <Text style={styles.warning}>{t('settings.locationContextDenied')}</Text>}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  flex1: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { fontSize: 14, fontWeight: '600', color: c.text },
  hint: { fontSize: 12, color: c.textMuted },
  warning: { fontSize: 12, color: c.textSecondary },
}));
