import { StyleSheet, Text, View } from 'react-native';
import type { QueueCounts } from '../storage/localDb';
import { colors } from '../ui/theme';

export function connectivityText(
  online: boolean,
  counts: QueueCounts,
  syncing = false,
  syncingCount?: number,
): string {
  const total = counts.total;
  if (syncing) {
    return syncingCount !== undefined && syncingCount > 0
      ? `Sincronizando ${syncingCount} elemento${syncingCount === 1 ? '' : 's'}…`
      : 'Sincronizando…';
  }
  if (online) {
    if (counts.error > 0) return `Conectado · ${counts.error} errores en cola`;
    if (total === 0) return 'Conectado · cola al día';
    return `Conectado · ${total} pendientes`;
  }
  if (counts.error > 0) {
    return `Sin señal · ${counts.pending} en cola · ${counts.error} errores`;
  }
  return `Sin señal · ${total} pendientes`;
}

export function ConnectivityBar({
  online,
  counts,
  syncing = false,
  syncingCount,
}: {
  online: boolean;
  counts: QueueCounts;
  syncing?: boolean;
  syncingCount?: number;
}) {
  const tone =
    counts.error > 0 ? 'danger' : online && counts.total === 0 && !syncing ? 'ok' : 'warn';
  return (
    <View
      accessibilityRole="text"
      role="status"
      accessibilityLiveRegion={counts.error > 0 ? 'assertive' : 'polite'}
      style={[
        styles.bar,
        tone === 'ok' ? styles.ok : tone === 'danger' ? styles.danger : styles.warn,
      ]}
    >
      <Text style={styles.tag}>{online ? 'En línea' : 'Sin señal'}</Text>
      <Text style={styles.text}>{connectivityText(online, counts, syncing, syncingCount)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  ok: { backgroundColor: colors.okBg, borderColor: colors.okFg },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  tag: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  text: { flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.ink },
});
