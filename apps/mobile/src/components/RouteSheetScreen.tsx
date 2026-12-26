import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  formatTripFolio,
  type CloseSignalSyncResult,
  type MobileRouteSheet,
  type MobileStop,
  type MobileStopOrder,
} from '@geokontrol/core';
import type { QueueCounts, StorageUsage } from '../storage/localDb';
import type { GpsUiState } from '../logic/gps';
import { colors, mono } from '../ui/theme';
import { ConnectivityBar } from './ConnectivityBar';
import { CloseSignalPanel, type CloseSignalPendingView } from './CloseSignalPanel';
import { GpsStatusBlock } from './GpsStatus';
import { UpdateRequiredBanner } from './SessionBanners';

const STOP_TYPE_LABELS: Record<MobileStop['stopType'], string> = {
  entrega: 'Entrega',
  gasolinera: 'Gasolinera',
  comida: 'Comida',
  almacen: 'Almacén',
};

function stopTitle(stop: MobileStop): string {
  if (stop.label) return stop.label;
  if (stop.orders.length > 0) return stop.orders[0]!.customerNameSnapshot;
  if (stop.stopType === 'entrega') return 'Parada de entrega';
  return `Parada especial · ${STOP_TYPE_LABELS[stop.stopType]}`;
}

function tripNotice(sheet: MobileRouteSheet): string | null {
  if (sheet.trip.status === 'asignado') {
    return 'El viaje aún no está en curso: la captura de entregas y el GPS se habilitan cuando arranque.';
  }
  if (sheet.trip.status === 'cerrado') {
    return 'Viaje cerrado · hoja de ruta de solo lectura. No se capturan entregas nuevas, GPS ni cierre sugerido; los eventos pendientes se siguen sincronizando.';
  }
  if (sheet.trip.status === 'cancelado') {
    return 'Viaje cancelado · hoja de ruta de solo lectura.';
  }
  return null;
}

export interface OrderDeliveryEventStatus {
  status: 'pendiente' | 'sincronizado' | 'error';
  errorMessage?: string | null;
}

export interface RouteSheetScreenProps {
  routeSheet: MobileRouteSheet;
  sheetRevision: string | null;
  online: boolean;
  counts: QueueCounts;
  storage: StorageUsage;
  updateRequired: { minVersion: string; minBuild: number } | null;
  errorMessage?: string | null;
  syncErrorMessage?: string | null;
  storageErrorMessage?: string | null;
  onRetry?: () => void;
  onOpenQueue: () => void;
  deliveryEventsByOrder?: Record<string, OrderDeliveryEventStatus>;
  onCaptureOrder?: (stop: MobileStop, order: MobileStopOrder) => void;
  onViewEvent?: (orderId: string) => void;
  gpsState?: GpsUiState;
  gpsLastAccuracyM?: number | null;
  gpsLastHasFix?: boolean | null;
  gpsStorageBlocked?: boolean;
  onOpenGpsSettings?: () => void;
  closeSignalPending?: CloseSignalPendingView | null;
  closeSignalResult?: CloseSignalSyncResult | null;
  onSignalClose?: () => Promise<{ saved: boolean; errorMessage?: string }>;
  onRetryCloseSignal?: (id: string) => void | Promise<void>;
}

export function RouteSheetScreen({
  routeSheet,
  sheetRevision,
  online,
  counts,
  storage,
  updateRequired,
  errorMessage,
  syncErrorMessage,
  storageErrorMessage,
  onRetry,
  onOpenQueue,
  deliveryEventsByOrder = {},
  onCaptureOrder,
  onViewEvent,
  gpsState = 'en_pausa',
  gpsLastAccuracyM = null,
  gpsLastHasFix = null,
  gpsStorageBlocked = false,
  onOpenGpsSettings,
  closeSignalPending = null,
  closeSignalResult = null,
  onSignalClose,
  onRetryCloseSignal,
}: RouteSheetScreenProps) {
  const trip = routeSheet.trip;
  const notice = tripNotice(routeSheet);
  const fixedRevision = sheetRevision ? sheetRevision.slice(0, 8) : 'sin dato';
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {updateRequired && (
        <UpdateRequiredBanner
          minVersion={updateRequired.minVersion}
          minBuild={updateRequired.minBuild}
        />
      )}

      {errorMessage && (
        <View style={[styles.strip, styles.danger]}>
          <Text style={styles.stripText}>
            {`No se pudo actualizar la hoja: ${errorMessage}`}
          </Text>
          {onRetry && (
            <Pressable
              accessibilityRole="button"
              style={styles.queueButton}
              onPress={onRetry}
            >
              <Text style={styles.queueButtonText}>Reintentar</Text>
            </Pressable>
          )}
        </View>
      )}

      {syncErrorMessage && (
        <View style={[styles.strip, styles.danger]}>
          <Text style={styles.stripText}>
            {`No se pudo sincronizar la cola: ${syncErrorMessage}`}
          </Text>
          {onRetry && (
            <Pressable
              accessibilityRole="button"
              style={styles.queueButton}
              onPress={onRetry}
            >
              <Text style={styles.queueButtonText}>Reintentar</Text>
            </Pressable>
          )}
        </View>
      )}

      {storageErrorMessage && (
        <View style={[styles.strip, styles.danger]}>
          <Text style={styles.stripText}>{storageErrorMessage}</Text>
        </View>
      )}

      <View style={styles.headerCard}>
        <Text style={styles.title}>
          {`Hoja de ruta · ${formatTripFolio(trip.tripNumber)}`}
        </Text>
        <Text style={styles.monoLine}>
          {`${trip.unit.code}${trip.unit.plate ? ` · ${trip.unit.plate}` : ''}`}
        </Text>
        <Text style={styles.operatorLine}>
          {`Operador del viaje: ${trip.operator.fullName}${
            trip.assistants.length > 0
              ? ` · Ayudante${trip.assistants.length === 1 ? '' : 's'}: ${trip.assistants
                  .map((assistant) => assistant.fullName)
                  .join(', ')}`
              : ''
          }`}
        </Text>
        <View style={styles.pillsRow}>
          <Text
            style={[
              styles.pill,
              trip.status === 'en_curso'
                ? styles.pillOk
                : trip.status === 'cancelado'
                  ? styles.pillDanger
                  : styles.pillNeutral,
            ]}
          >
            {trip.status}
          </Text>
          <Text style={styles.pillNeutral}>Teléfono vinculado</Text>
        </View>
        <Text style={styles.note}>
          Solo este viaje está autorizado en este teléfono. La identidad del operador sale del viaje
          asignado, no del teléfono.
        </Text>
        <Text style={styles.note}>{`Revisión de hoja: ${fixedRevision}`}</Text>
      </View>

      {notice && (
        <View
          style={[
            styles.strip,
            trip.status === 'cancelado' ? styles.danger : styles.warn,
          ]}
        >
          <Text style={styles.stripText}>{notice}</Text>
        </View>
      )}

      <ConnectivityBar online={online} counts={counts} />

      <GpsStatusBlock
        state={gpsState}
        queuedPoints={counts.byType.points}
        lastAccuracyM={gpsLastAccuracyM}
        lastHasFix={gpsLastHasFix}
        storageBlocked={gpsStorageBlocked}
        onOpenSettings={onOpenGpsSettings}
      />

      {storage.percentage >= 80 && (
        <View style={[styles.strip, storage.blocked ? styles.danger : styles.warn]}>
          <Text style={styles.stripText}>
            {storage.blocked
              ? 'Sin espacio local para guardar. Conserva este borrador y sincroniza o libera espacio antes de guardar. No se descartó nada; la evidencia nunca se borra.'
              : 'Queda poco espacio en este teléfono para la cola local. Nada se borra automáticamente; sincroniza o libera espacio.'}
          </Text>
          <Text style={styles.storageText}>{`Almacenamiento de la cola: ${storage.percentage} % usado`}</Text>
        </View>
      )}

      {routeSheet.stops.map((stop) => (
        <View key={stop.id} style={styles.stopCard}>
          <View style={styles.stopHeader}>
            <View style={styles.stopNumber}>
              <Text style={styles.stopNumberText}>{stop.sequence}</Text>
            </View>
            <View style={styles.stopHeaderText}>
              <Text style={styles.stopTitle}>{stopTitle(stop)}</Text>
              <Text style={styles.stopSubtitle}>
                {stop.stopType === 'entrega'
                  ? `${stop.orders.length} pedido${stop.orders.length === 1 ? '' : 's'}`
                  : `Parada especial · ${STOP_TYPE_LABELS[stop.stopType]}`}
              </Text>
            </View>
          </View>
          <View style={styles.stopBody}>
            {stop.orders.map((order) => {
              const eventState = deliveryEventsByOrder[order.id];
              const eventLabel =
                eventState?.status === 'pendiente'
                  ? 'Evento guardado · pendiente'
                  : eventState?.status === 'sincronizado'
                    ? 'Evento guardado · sincronizado'
                    : eventState?.status === 'error'
                      ? 'Error de sincronización'
                      : 'Sin evento de entrega';
              const eventPillStyle =
                eventState?.status === 'pendiente'
                  ? styles.pillWarn
                  : eventState?.status === 'sincronizado'
                    ? styles.pillOk
                    : eventState?.status === 'error'
                      ? styles.pillDanger
                      : styles.pillNeutral;
              return (
                <View key={order.id} style={styles.orderCard}>
                  <View style={styles.orderTop}>
                    <Text style={styles.folio}>{order.erpFolio}</Text>
                    <Text style={eventPillStyle}>{eventLabel}</Text>
                  </View>
                  <Text style={styles.orderMeta}>{order.customerNameSnapshot}</Text>
                  <Text style={styles.orderMeta}>{order.deliveryAddressSnapshot}</Text>
                  {order.deliveryReferencesSnapshot ? (
                    <Text style={styles.orderMeta}>{order.deliveryReferencesSnapshot}</Text>
                  ) : null}
                  <Text style={styles.orderMeta}>
                    {`Teléfono: ${order.contactPhone} · Ventana: ${order.deliveryWindowText}`}
                  </Text>
                  <Text style={styles.orderStatus}>{`Estado del pedido: ${order.status}`}</Text>
                  {order.status === 'cancelado' && (
                    <Text style={styles.note}>
                      Pedido cancelado: no admite evento de entrega.
                    </Text>
                  )}
                  {eventState?.status === 'error' && eventState.errorMessage ? (
                    <Text style={styles.errorText}>{eventState.errorMessage}</Text>
                  ) : null}
                  {eventState && onViewEvent ? (
                    <Pressable
                      accessibilityRole="button"
                      style={styles.actionButton}
                      onPress={() => onViewEvent(order.id)}
                    >
                      <Text style={styles.actionButtonText}>Ver evento (solo lectura)</Text>
                    </Pressable>
                  ) : null}
                  {!eventState &&
                  order.status !== 'cancelado' &&
                  routeSheet.canCaptureDeliveries &&
                  stop.stopType === 'entrega' &&
                  onCaptureOrder ? (
                    <Pressable
                      accessibilityRole="button"
                      style={styles.actionPrimary}
                      onPress={() => onCaptureOrder(stop, order)}
                    >
                      <Text style={styles.actionPrimaryText}>Capturar entrega</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            {stop.orders.length === 0 && stop.stopType !== 'entrega' && (
              <Text style={styles.note}>Parada especial sin pedidos; no genera captura de entrega.</Text>
            )}
          </View>
        </View>
      ))}

      <Text style={styles.footerNote}>
        Solo los pedidos entregados tienen evento. Los pedidos no entregados o parciales conservan
        su estado de E01/E02; E03 no cambia estados.
      </Text>

      {onSignalClose && (
        <CloseSignalPanel
          tripStatus={trip.status}
          canSignalClose={routeSheet.canSignalClose}
          pending={closeSignalPending}
          result={closeSignalResult}
          onSignal={onSignalClose}
          onRetry={onRetryCloseSignal ?? (() => undefined)}
        />
      )}

      <Pressable
        accessibilityRole="button"
        style={styles.queueButton}
        onPress={onOpenQueue}
      >
        <Text style={styles.queueButtonText}>
          {`Cola y sincronización (${counts.total})`}
        </Text>
      </Pressable>

      {trip.status !== 'en_curso' && !onSignalClose && (
        <Text style={styles.footerNote}>
          El aviso de regreso al corralón se habilita con el viaje en curso.
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 14, gap: 10, paddingBottom: 28 },
  headerCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  title: { fontSize: 19, fontWeight: '700', color: colors.ink },
  monoLine: { fontFamily: mono, fontSize: 12.5, fontWeight: '600', color: colors.ink },
  operatorLine: { fontSize: 12.5, color: colors.ink },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  pillOk: { backgroundColor: colors.okBg, color: colors.okFg },
  pillNeutral: {
    backgroundColor: colors.muted,
    color: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  pillDanger: { backgroundColor: colors.dangerBg, color: colors.dangerFg },
  note: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
  strip: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 6 },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  stripText: { fontSize: 12.5, color: colors.ink },
  storageText: { fontSize: 11.5, fontWeight: '700', color: colors.ink },
  stopCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  stopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  stopNumber: {
    width: 24,
    height: 24,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNumberText: { color: colors.primaryFg, fontSize: 12, fontWeight: '800' },
  stopHeaderText: { flex: 1 },
  stopTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  stopSubtitle: { fontSize: 11.5, color: colors.inkMuted },
  stopBody: { padding: 10, gap: 8 },
  orderCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 8,
    gap: 3,
  },
  orderTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  folio: { fontFamily: mono, fontSize: 12.5, fontWeight: '700', color: colors.ink },
  orderMeta: { fontSize: 11.5, color: colors.inkMuted },
  orderStatus: { fontSize: 11.5, color: colors.ink, fontWeight: '600' },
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
  errorText: { fontSize: 11.5, color: colors.dangerFg, fontWeight: '600' },
  actionButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
    marginTop: 4,
  },
  actionButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  actionPrimary: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    marginTop: 4,
  },
  actionPrimaryText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryFg },
  footerNote: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
  queueButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
  },
  queueButtonText: { fontSize: 13, fontWeight: '700', color: colors.ink },
});
