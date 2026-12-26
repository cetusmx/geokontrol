import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CloseSignalSyncResult, TripStatus } from '@geokontrol/core';
import { closeSignalReasonMessage } from '../logic/closeSignal';
import { colors, mono } from '../ui/theme';

export interface CloseSignalPendingView {
  id: string;
  capturedAt: string;
  status: 'pendiente' | 'error';
  errorMessage?: string | null;
  errorCode?: string | null;
}

export interface CloseSignalPanelProps {
  tripStatus: TripStatus;
  canSignalClose: boolean;
  pending: CloseSignalPendingView | null;
  result: CloseSignalSyncResult | null;
  onSignal: () => Promise<{ saved: boolean; errorMessage?: string }>;
  onRetry: (id: string) => void | Promise<void>;
}

export function CloseSignalPanel({
  tripStatus,
  canSignalClose,
  pending,
  result,
  onSignal,
  onRetry,
}: CloseSignalPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const handleConfirm = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const outcome = await onSignal();
      if (outcome.saved) {
        setConfirming(false);
      } else {
        setSaveError(
          outcome.errorMessage ??
            'Sin espacio local para guardar la señal. Conserva la hoja y sincroniza o libera espacio antes de guardar.',
        );
      }
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la señal de cierre sugerido.',
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const showAction = tripStatus === 'en_curso' && canSignalClose && !pending;
  const unavailableReason =
    tripStatus === 'asignado'
      ? 'El viaje aún no está en curso.'
      : tripStatus === 'cerrado'
        ? 'El viaje ya está cerrado.'
        : tripStatus === 'cancelado'
          ? 'El viaje fue cancelado.'
          : null;

  if (!pending && !result && !showAction && unavailableReason === null) {
    return null;
  }

  return (
    <View style={styles.card} testID="cierre-sugerido-section">
      <Text style={styles.heading}>Cierre sugerido</Text>

      {pending && (
        <View
          testID="cierre-sugerido-result"
          style={[
            styles.statusBox,
            pending.status === 'error' ? styles.dangerBox : styles.warnBox,
          ]}
        >
          <Text style={styles.statusTitle}>
            {pending.status === 'error' ? 'error permanente · error, reintentar' : 'en cola'}
          </Text>
          {pending.status === 'error' ? (
            <>
              <Text style={styles.bodyText}>
                {pending.errorMessage ?? 'No se pudo enviar la señal de cierre sugerido.'}
              </Text>
              <Text style={styles.note}>
                Error permanente: se conserva hasta la instrucción explícita del supervisor en
                Geokontrol; el reintento manual con el mismo id/hora no lo resuelve y la app no
                ofrece descarte.
              </Text>
              {pending.errorCode ? (
                <Text style={styles.metaText}>{`Motivo: ${pending.errorCode}`}</Text>
              ) : null}
              <Text style={styles.monoLine}>{pending.id}</Text>
              <Pressable
                accessibilityRole="button"
                style={styles.secondaryButton}
                onPress={() => void onRetry(pending.id)}
              >
                <Text style={styles.secondaryButtonText}>Reintentar</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.bodyText}>
                Se evaluará contra la telemetría de E05 al sincronizar.
              </Text>
              <Text style={styles.metaText}>{`UUIDv7: ${pending.id}`}</Text>
              <Text style={styles.metaText}>{`Capturada: ${pending.capturedAt}`}</Text>
            </>
          )}
        </View>
      )}

      {!pending && result?.status === 'aceptada' && (
        <View testID="cierre-sugerido-result" style={[styles.statusBox, styles.okBox]}>
          <Text style={styles.statusTitle}>
            señal recibida, el supervisor confirmará el cierre
          </Text>
          <Text style={styles.bodyText}>
            La unidad está en el corralón antes de la compuerta; se abrió o mantuvo
            cierre_sugerido y el viaje sigue en curso. El supervisor confirmará el cierre en
            Geokontrol.
          </Text>
          {result.capturedAt && (
            <Text style={styles.metaText}>{`Capturada: ${result.capturedAt}`}</Text>
          )}
        </View>
      )}

      {!pending && result?.status === 'no_procede' && (
        <View testID="cierre-sugerido-result" style={[styles.statusBox, styles.warnBox]}>
          <Text style={styles.statusTitle}>no procede</Text>
          <Text style={styles.bodyText}>
            {closeSignalReasonMessage(result.reasonCode)}
          </Text>
          {result.capturedAt && (
            <Text style={styles.metaText}>{`Capturada: ${result.capturedAt}`}</Text>
          )}
        </View>
      )}

      {pending && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
            disabled
            style={[styles.actionButton, styles.disabled]}
          >
            <Text style={styles.actionButtonText}>Señal de cierre pendiente</Text>
          </Pressable>
          <Text style={styles.note}>
            Ya hay una señal de cierre sugerido en cola para este viaje.
          </Text>
        </>
      )}

      {showAction && !confirming && (
        <Pressable
          accessibilityRole="button"
          style={styles.actionButton}
          onPress={() => {
            setSaveError(null);
            setConfirming(true);
          }}
        >
          <Text style={styles.actionButtonText}>Señalar regreso al corralón</Text>
        </Pressable>
      )}

      {showAction && confirming && (
        <View style={styles.confirmBox} testID="cierre-sugerido-confirm">
          <Text style={styles.statusTitle}>Señalar regreso al corralón</Text>
          <Text style={styles.bodyText}>
            Envía una señal para que el supervisor revise el cierre del viaje. No cierra el viaje;
            el cierre lo confirma el supervisor en Geokontrol. Solo aplica con el viaje en curso y
            si la telemetría prueba que la unidad está en el corralón.
          </Text>
          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button"
              style={[styles.secondaryButton, styles.flexButton]}
              disabled={saving}
              onPress={() => {
                setConfirming(false);
                setSaveError(null);
              }}
            >
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={[styles.primaryButton, styles.flexButton, saving ? styles.disabled : null]}
              disabled={saving}
              onPress={() => void handleConfirm()}
            >
              <Text style={styles.primaryButtonText}>
                {saving ? 'Guardando señal…' : 'Señalar regreso'}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {saveError && (
        <View style={[styles.statusBox, styles.dangerBox]}>
          <Text style={styles.errorText}>{saveError}</Text>
        </View>
      )}

      {!showAction && !pending && unavailableReason && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
            disabled
            style={[styles.actionButton, styles.disabled]}
          >
            <Text style={styles.actionButtonText}>Señalar regreso al corralón</Text>
          </Pressable>
          <Text style={styles.note}>{unavailableReason}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  heading: { fontSize: 14, fontWeight: '700', color: colors.ink },
  statusBox: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 4 },
  okBox: { backgroundColor: colors.okBg, borderColor: colors.okFg },
  warnBox: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  dangerBox: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  confirmBox: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, gap: 6 },
  statusTitle: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  bodyText: { fontSize: 12, color: colors.ink, lineHeight: 17 },
  metaText: { fontSize: 11, color: colors.inkMuted },
  monoLine: { fontFamily: mono, fontSize: 11, color: colors.ink },
  errorText: { fontSize: 12, fontWeight: '600', color: colors.dangerFg },
  actionButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
  },
  actionButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryFg },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
  },
  primaryButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryFg },
  secondaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
  },
  secondaryButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  buttonRow: { flexDirection: 'row', gap: 8 },
  flexButton: { flex: 1 },
  disabled: { opacity: 0.5 },
  note: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
});
