import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  isPermanentQueueErrorCode,
  isTransientQueueErrorCode,
  PHONE_MAX_ACCURACY_M,
  type CloseSignalSyncResult,
} from '@geokontrol/core';
import type {
  DiscardAuditRow,
  QueueCounts,
  QueueItemRow,
  StorageUsage,
} from '../storage/localDb';
import type { SyncAckView } from '../logic/sync';
import { closeSignalReasonMessage } from '../logic/closeSignal';
import { colors, mono } from '../ui/theme';
import { ConnectivityBar } from './ConnectivityBar';

const KIND_LABELS: Record<QueueItemRow['kind'], string> = {
  delivery_event: 'Entrega',
  gps_point: 'Punto GPS',
  close_signal: 'Cierre sugerido',
};

type QueueFilter = 'todo' | 'delivery_event' | 'gps_point' | 'close_signal';

function shortUuid(id: string): string {
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

function timeOf(iso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match ? match[1]! : iso;
}

interface QueueDescription {
  title: string;
  detail: string | null;
  warning: string | null;
}

function describeQueueItem(
  item: QueueItemRow,
  orderFolios: Record<string, string>,
): QueueDescription {
  if (item.kind === 'delivery_event') {
    let orderId = '';
    let folio = '';
    try {
      const parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
      if (typeof parsed.orderId === 'string') orderId = parsed.orderId;
      if (typeof parsed.erpFolio === 'string') folio = parsed.erpFolio;
    } catch {
      // Un payload corrupto se muestra igual y el servidor/local lo marcarán error.
    }
    const label = folio || orderFolios[orderId] || (orderId ? `Pedido ${orderId.slice(0, 8)}` : 'sin referencia');
    return { title: `Entrega · ${label}`, detail: null, warning: null };
  }
  if (item.kind === 'gps_point') {
    let accuracyM: number | null = null;
    let hasFix: boolean | null = null;
    try {
      const parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
      if (typeof parsed.accuracyM === 'number') accuracyM = parsed.accuracyM;
      if (typeof parsed.hasFix === 'boolean') hasFix = parsed.hasFix;
    } catch {
      // Se conserva el elemento; el error de validación aparece al sincronizar.
    }
    const title = `Punto GPS ${timeOf(item.capturedAt)}`;
    const detail =
      accuracyM === null
        ? 'Precisión sin dato'
        : `Precisión ${accuracyM} m · ${hasFix === false ? 'sin fix' : 'fix válido'}`;
    const warning =
      accuracyM !== null && accuracyM > PHONE_MAX_ACCURACY_M
        ? `Precisión ${accuracyM} m · se marcará no válida (> ${PHONE_MAX_ACCURACY_M} m)`
        : null;
    return {
      title,
      detail: `${detail} · Se envía con fuente teléfono`,
      warning,
    };
  }
  return {
    title: 'Cierre sugerido',
    detail:
      item.status === 'error'
        ? 'error, reintentar'
        : 'en cola · se evaluará contra la telemetría de E05 al sincronizar.',
    warning: null,
  };
}

export function QueueScreen({
  online,
  counts,
  storage,
  items,
  onBack,
  onRetryAll,
  onRetryItem,
  syncing = false,
  acks = [],
  orderFolios = {},
  closeSignalResult = null,
  discardAudit = [],
}: {
  online: boolean;
  counts: QueueCounts;
  storage: StorageUsage;
  items: QueueItemRow[];
  onBack: () => void;
  onRetryAll?: () => void;
  onRetryItem?: (id: string) => void;
  syncing?: boolean;
  acks?: SyncAckView[];
  orderFolios?: Record<string, string>;
  closeSignalResult?: CloseSignalSyncResult | null;
  discardAudit?: DiscardAuditRow[];
}) {
  const [filter, setFilter] = useState<QueueFilter>('todo');
  const visibleItems =
    filter === 'todo' ? items : items.filter((item) => item.kind === filter);
  const visibleAcks =
    filter === 'todo' ? acks : acks.filter((ack) => ack.kind === filter);
  const filters: Array<{ id: QueueFilter; label: string }> = [
    { id: 'todo', label: `Todo (${counts.total})` },
    { id: 'delivery_event', label: `Entregas (${counts.byType.deliveries})` },
    { id: 'gps_point', label: `GPS (${counts.byType.points})` },
    { id: 'close_signal', label: `Cierre sugerido (${counts.byType.closeSignals})` },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Pressable accessibilityRole="button" style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>Atrás</Text>
        </Pressable>
        <Text style={styles.title}>Cola y sincronización</Text>
      </View>

      <ConnectivityBar online={online} counts={counts} syncing={syncing} />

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
        {filters.map((entry) => (
          <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === entry.id }}
            onPress={() => setFilter(entry.id)}
            style={[styles.countChip, filter === entry.id ? styles.countChipActive : null]}
          >
            <Text style={styles.countChipText}>{entry.label}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        style={[styles.retryAllButton, syncing || counts.total === 0 ? styles.disabled : null]}
        disabled={syncing || counts.total === 0}
        onPress={onRetryAll}
      >
        <Text style={styles.retryAllText}>
          {syncing ? 'Sincronizando…' : 'Reintentar sincronización'}
        </Text>
      </Pressable>
      {!online && (
        <Text style={styles.note}>
          Sin conexión: se reintentará automáticamente al recuperarla.
        </Text>
      )}

      {closeSignalResult && (filter === 'todo' || filter === 'close_signal') && (
        <View testID="cierre-sugerido-result" style={styles.itemCard}>
          <View style={styles.itemTop}>
            <Text style={styles.itemKind}>Cierre sugerido</Text>
            <Text
              style={
                closeSignalResult.status === 'aceptada' ? styles.pillOk : styles.pillWarn
              }
            >
              {closeSignalResult.status === 'aceptada' ? 'señal recibida' : 'no procede'}
            </Text>
          </View>
          {closeSignalResult.status === 'aceptada' ? (
            <Text style={styles.note}>
              señal recibida, el supervisor confirmará el cierre
            </Text>
          ) : (
            <>
              <Text style={styles.note}>no procede</Text>
              <Text style={styles.note}>
                {closeSignalReasonMessage(closeSignalResult.reasonCode)}
              </Text>
            </>
          )}
          {closeSignalResult.capturedAt && (
            <Text style={styles.note}>{`Capturada: ${closeSignalResult.capturedAt}`}</Text>
          )}
        </View>
      )}

      {visibleAcks.map((ack) => (
        <View key={`ack-${ack.id}`} style={styles.itemCard}>
          <View style={styles.itemTop}>
            <Text style={styles.itemKind}>{KIND_LABELS[ack.kind]}</Text>
            <Text style={styles.pillOk}>sincronizado</Text>
          </View>
          <Text style={styles.monoLine}>{shortUuid(ack.id)}</Text>
          <Text style={styles.note}>{`Sincronizado ${timeOf(ack.syncedAt)}`}</Text>
        </View>
      ))}

      {visibleItems.length === 0 &&
      visibleAcks.length === 0 &&
      !(closeSignalResult && (filter === 'todo' || filter === 'close_signal')) ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {counts.total === 0 ? 'Sin elementos en la cola.' : 'Sin elementos en este filtro.'}
          </Text>
          <Text style={styles.note}>
            {counts.total === 0
              ? 'Cola al día · sin pendientes. Las entregas, puntos GPS y la señal de cierre sugerido aparecerán aquí cuando no haya conexión.'
              : 'Cambia el filtro para ver los demás elementos de la cola.'}
          </Text>
        </View>
      ) : (
        visibleItems.map((item) => {
          const description = describeQueueItem(item, orderFolios);
          const permanent =
            item.status === 'error' &&
            (isPermanentQueueErrorCode(item.errorCode) || !isTransientQueueErrorCode(item.errorCode));
          const transient =
            item.status === 'pendiente' || isTransientQueueErrorCode(item.errorCode);
          return (
            <View key={item.id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <Text style={styles.itemKind}>{description.title}</Text>
                <Text style={item.status === 'error' ? styles.pillDanger : styles.pillWarn}>
                  {item.status !== 'error'
                    ? 'pendiente'
                    : permanent
                      ? 'error permanente'
                      : 'error transitorio'}
                </Text>
              </View>
              <Text style={styles.monoLine}>{shortUuid(item.id)}</Text>
              <Text style={styles.note}>{`Capturado: ${item.capturedAt}`}</Text>
              {description.detail && <Text style={styles.note}>{description.detail}</Text>}
              {description.warning && (
                <Text style={styles.warningText}>{description.warning}</Text>
              )}
              {item.status === 'error' && item.errorMessage ? (
                <Text style={styles.errorText}>{item.errorMessage}</Text>
              ) : transient ? (
                <Text style={styles.note}>
                  En cola · fallo transitorio; se reintenta automáticamente al recuperar conexión.
                </Text>
              ) : null}
              {item.status === 'error' && item.errorCode ? (
                <Text style={styles.note}>{`Motivo: ${item.errorCode}`}</Text>
              ) : null}
              {permanent ? (
                <Text style={styles.note}>
                  Error permanente: se conserva en cola hasta la instrucción explícita del supervisor
                  en Geokontrol. No se descarta automáticamente ni ofrece descarte en la app.
                </Text>
              ) : null}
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
          );
        })
      )}

      {discardAudit.length > 0 && (
        <View style={styles.itemCard}>
          <Text style={styles.itemKind}>Descartes explícitos del supervisor</Text>
          {discardAudit.map((entry) => (
            <View key={entry.instructionId} style={styles.auditRow}>
              <Text style={styles.monoLine}>{shortUuid(entry.instructionId)}</Text>
              <Text style={styles.note}>
                {`${entry.scope === 'elemento' ? 'Por elemento' : 'Por cantidad'} · ${
                  entry.scope === 'elemento' && entry.itemId
                    ? `${entry.itemKind ?? 'elemento'} ${shortUuid(entry.itemId)}`
                    : `${entry.appliedCount} aplicados`
                } · motivo: ${entry.reason ?? 'según instrucción del supervisor'}`}
              </Text>
              <Text style={styles.note}>
                {`Autor: ${entry.requestedByName ?? 'supervisor'} · ${entry.appliedAt}${
                  entry.appliedCount === 0 && entry.scope === 'elemento'
                    ? ' · aviso: el elemento identificado ya no estaba; no se borró otro'
                    : ''
                }`}
              </Text>
              {entry.replacementItemId ? (
                <Text style={styles.note}>
                  {`Reemplazo auditado con UUIDv7 nuevo: ${entry.replacementKind ?? entry.itemKind ?? 'elemento'} ${entry.replacementItemId}`}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      )}

      <Text style={styles.note}>
        Nada se descarta automáticamente. Los elementos pendientes o en error se conservan hasta
        sincronizar o hasta una instrucción explícita del supervisor en Geokontrol; el descarte por
        elemento solo retira el id y tipo exactos. Tras un descarte puede capturarse un reemplazo
        nuevo con UUIDv7 nuevo auditado.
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
    minHeight: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.card,
  },
  countChipActive: { borderColor: colors.primary, backgroundColor: colors.muted },
  countChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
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
  itemKind: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.ink },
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
  pillOk: {
    backgroundColor: colors.okBg,
    color: colors.okFg,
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
  warningText: { fontSize: 11.5, color: colors.warnFg, fontWeight: '600', lineHeight: 16 },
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
  auditRow: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 2,
  },
});
