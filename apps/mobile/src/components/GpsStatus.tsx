import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  PHONE_GPS_INTERVAL_MOVING_SECONDS,
  PHONE_GPS_INTERVAL_STOPPED_SECONDS,
  PHONE_MAX_ACCURACY_M,
} from '@geokontrol/core';
import type { GpsUiState } from '../logic/gps';
import { colors, mono } from '../ui/theme';

export function gpsChipText(state: GpsUiState, queuedPoints: number): string {
  if (state === 'activo') return `GPS activo · respaldo · ${queuedPoints} en cola`;
  if (state === 'sin_permiso') return 'GPS sin permiso';
  return 'GPS en pausa · solo con viaje en curso';
}

export function GpsStatusBlock({
  state,
  queuedPoints,
  lastAccuracyM,
  lastHasFix,
  storageBlocked = false,
  onOpenSettings,
}: {
  state: GpsUiState;
  queuedPoints: number;
  lastAccuracyM: number | null;
  lastHasFix: boolean | null;
  storageBlocked?: boolean;
  onOpenSettings?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const tone = state === 'activo' ? 'ok' : state === 'sin_permiso' ? 'danger' : 'warn';
  const highAccuracy = lastAccuracyM !== null && lastAccuracyM > PHONE_MAX_ACCURACY_M;
  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={[
          styles.chip,
          tone === 'ok' ? styles.ok : tone === 'danger' ? styles.danger : styles.warn,
        ]}
      >
        <Text style={styles.chipText}>{gpsChipText(state, queuedPoints)}</Text>
        <Text style={styles.detailHint}>{expanded ? 'Ocultar' : 'Ver más'}</Text>
      </Pressable>

      {state === 'sin_permiso' && (
        <View style={[styles.notice, styles.warn]}>
          <Text style={styles.noticeTitle}>Permiso de ubicación requerido</Text>
          <Text style={styles.note}>
            Sin permiso de ubicación no se capturan puntos GPS de respaldo. La captura de entregas
            sigue funcionando.
          </Text>
          {onOpenSettings && (
            <Pressable
              accessibilityRole="button"
              style={styles.settingsButton}
              onPress={onOpenSettings}
            >
              <Text style={styles.settingsButtonText}>Abrir ajustes</Text>
            </Pressable>
          )}
        </View>
      )}

      {expanded && (
        <View style={styles.detail}>
          <Text style={styles.detailLine}>
            {`Cadencia: ${PHONE_GPS_INTERVAL_MOVING_SECONDS} s en movimiento · ${PHONE_GPS_INTERVAL_STOPPED_SECONDS} s detenido`}
          </Text>
          <Text style={styles.detailLine}>
            {lastAccuracyM === null
              ? 'Última precisión: sin dato'
              : `Última precisión: ${lastAccuracyM} m · ${
                  lastHasFix === false ? 'sin fix válido' : 'fix válido'
                }`}
          </Text>
          {highAccuracy && (
            <Text style={styles.errorText}>
              Precisión &gt; 100 m: se guarda como no válida en el servidor y no mueve la posición
              viva ni las geocercas.
            </Text>
          )}
          <Text style={styles.detailLine}>{`Puntos en cola: ${queuedPoints}`}</Text>
          {storageBlocked && (
            <Text style={styles.errorText}>
              Sin espacio local para guardar el punto. No se descartó nada; sincroniza o libera
              espacio.
            </Text>
          )}
          <Text style={styles.note}>
            El GPS del teléfono es respaldo; nunca define presencia frente al localizador. Los
            puntos se envían al servidor con fuente teléfono; el cálculo de ETA y alertas vive en
            el backend.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  chip: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ok: { backgroundColor: colors.okBg, borderColor: colors.okFg },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  chipText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.ink },
  detailHint: { fontSize: 10.5, fontWeight: '700', color: colors.inkMuted },
  notice: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 6 },
  noticeTitle: { fontSize: 13, fontWeight: '700', color: colors.ink },
  note: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
  detail: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.card,
    padding: 10,
    gap: 5,
  },
  detailLine: { fontSize: 12, color: colors.ink },
  errorText: { fontSize: 11.5, fontWeight: '600', color: colors.dangerFg, lineHeight: 16 },
  settingsButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
  },
  settingsButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.ink, fontFamily: mono },
});
