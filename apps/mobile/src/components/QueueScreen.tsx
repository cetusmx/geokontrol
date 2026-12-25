import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { QueueCounts, QueueItemRow, StorageUsage } from '../storage/localDb';
import { colors, mono } from '../ui/theme';
import { ConnectivityBar } from './ConnectivityBar';

const KIND_LABELS: Record<QueueItemRow['kind'], string> = {
  delivery_event: 'Entrega',
  gps_point: 'Punto GPS',
  close_signal: 'Cierre sugerido',
};

export function QueueScreen({
  online,
  counts,
  storage,
  items,
  onBack,
  onRetryAll,
  onRetryItem,
  syncing = false,
}: {
  online: boolean;
  counts: QueueCounts;
  storage: StorageUsage;
  items: QueueItemRow[];
  onBack: () => void;
  onRetryAll?: () => void;
  onRetryItem?: (id: string) => void;
  syncing?: boolean;
}) {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Pressable accessibilityRole="button" style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>Atrás</Text>
        </Pressable>
        <Text style={styles.title}>Cola y sincronización</Text>
      </View>

      <ConnectivityBar online={online} counts={counts} />

      <View style={styles.storageCard}>
        <Text style={styles.storageLabel}>
          {`Almacenamiento de la cola: ${storage.percentage} % usado`}
        </Text>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${Math.min(100, storage.percentage)}%` },
              storage.blocked ? styles.progressDanger : null,
            ]}
          />
        </View>
        {storage.percentage >= 80 && (
          <View style={[styles.strip, storage.blocked ? styles.danger : styles.warn]}>
            <Text style={styles.stripText}>
              {storage.blocked
                ? 'Sin espacio local para guardar. Conserva este borrador y sincroniza o libera espacio antes de guardar. No se descartó nada; la evidencia nunca se borra.'
                : 'Queda poco espacio en este teléfono para la cola local. Nada se borra automáticamente; sincroniza o libera espacio.'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.countsRow}>
        <Text style={styles.countChip}>{`Todo (${counts.total})`}</Text>
        <Text style={styles.countChip}>{`Entregas (${counts.byType.deliveries})`}</Text>
        <Text style={styles.countChip}>{`GPS (${counts.byType.points})`}</Text>
        <Text style={styles.countChip}>{`Cierre sugerido (${counts.byType.closeSignals})`}</Text>
      </View>

      {onRetryAll && counts.total > 0 && (
        <Pressable
          accessibilityRole="button"
          style={[styles.retryAllButton, syncing ? styles.disabled : null]}
          disabled={syncing}
          onPress={onRetryAll}
        >
          <Text style={styles.retryAllText}>
            {syncing ? 'Sincronizando…' : 'Reintentar sincronización'}
          </Text>
        </Pressable>
      )}

      {items.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Sin elementos en la cola.</Text>
          <Text style={styles.note}>
            Las entregas, puntos GPS y la señal de cierre sugerido aparecerán aquí cuando no haya
            conexión.
          </Text>
        </View>
      ) : (
        items.map((item) => (
          <View key={item.id} style={styles.itemCard}>
            <View style={styles.itemTop}>
              <Text style={styles.itemKind}>{KIND_LABELS[item.kind]}</Text>
              <Text style={item.status === 'error' ? styles.pillDanger : styles.pillWarn}>
                {item.status}
              </Text>
            </View>
            <Text style={styles.monoLine}>{`${item.id.slice(0, 8)}…${item.id.slice(-4)}`}</Text>
            <Text style={styles.note}>{`Capturado: ${item.capturedAt}`}</Text>
            {item.status === 'error' && item.errorMessage ? (
              <Text style={styles.errorText}>{item.errorMessage}</Text>
            ) : (
              <Text style={styles.note}>En cola · se reintenta al recuperar conexión.</Text>
            )}
            {item.status === 'error' && onRetryItem ? (
              <Pressable
                accessibilityRole="button"
                style={styles.itemRetryButton}
                onPress={() => onRetryItem(item.id)}
              >
                <Text style={styles.itemRetryText}>Reintentar</Text>
              </Pressable>
            ) : null}
          </View>
        ))
      )}

      <Text style={styles.note}>
        Nada se descarta automáticamente. Los pendientes se conservan hasta sincronizar o hasta el
        descarte explícito del supervisor en Geokontrol, que se registra como instrucción y se
        aplica al re-vincular.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 14, gap: 10, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
  },
  backButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink },
  storageCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  storageLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: colors.muted,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: colors.warnFg, borderRadius: 999 },
  progressDanger: { backgroundColor: colors.dangerFg },
  countsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  countChip: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.card,
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
    overflow: 'hidden',
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  itemCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  itemKind: { fontSize: 13, fontWeight: '700', color: colors.ink },
  monoLine: { fontFamily: mono, fontSize: 11.5, color: colors.inkMuted },
  pillWarn: {
    backgroundColor: colors.warnBg,
    color: colors.warnFg,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  pillDanger: {
    backgroundColor: colors.dangerBg,
    color: colors.dangerFg,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  note: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
  errorText: { fontSize: 12, color: colors.dangerFg, fontWeight: '600' },
  strip: { borderWidth: 1, borderRadius: 8, padding: 8 },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  stripText: { fontSize: 12, color: colors.ink },
  retryAllButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  retryAllText: { fontSize: 13, fontWeight: '700', color: colors.primaryFg },
  disabled: { opacity: 0.5 },
  itemRetryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginTop: 4,
  },
  itemRetryText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
});
