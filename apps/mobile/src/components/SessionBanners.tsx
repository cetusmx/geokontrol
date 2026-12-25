import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../ui/theme';

export function RevokedBanner({
  pendingCount,
  onRelink,
}: {
  pendingCount: number;
  onRelink: () => void;
}) {
  return (
    <View style={[styles.banner, styles.danger]}>
      <Text style={styles.title}>Teléfono revocado</Text>
      <Text style={styles.body}>
        Teléfono revocado por el supervisor. La cola local se conserva: {pendingCount} pendientes
        no se borran.
      </Text>
      <Text style={styles.note}>
        Al re-vincular con un código válido se sincronizará lo pendiente que corresponda a viajes
        de la misma unidad; el resto se conserva para otra re-vinculación o descarte explícito del
        supervisor. Sin contacto no hay borrado remoto.
      </Text>
      <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={onRelink}>
        <Text style={styles.primaryButtonText}>Vincular con código nuevo</Text>
      </Pressable>
    </View>
  );
}

export function NoTripState({ onRelink }: { onRelink: () => void }) {
  return (
    <View style={[styles.banner, styles.warn]}>
      <Text style={styles.title}>Este teléfono no tiene un viaje publicado.</Text>
      <Text style={styles.body}>
        Pide al supervisor un código de emparejamiento para tu viaje.
      </Text>
      <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={onRelink}>
        <Text style={styles.primaryButtonText}>Vincular con código</Text>
      </Pressable>
    </View>
  );
}

export function UpdateRequiredBanner({
  minVersion,
  minBuild,
}: {
  minVersion: string;
  minBuild: number;
}) {
  return (
    <View role="alert" style={[styles.banner, styles.danger]}>
      <Text style={styles.title}>Actualización requerida</Text>
      <Text style={styles.body}>
        Actualiza la app de campo. Versión mínima {minVersion} (build {minBuild}). La cola local y
        la hoja descargada se conservan; las capturas nuevas quedan bloqueadas hasta actualizar.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  title: { fontSize: 14, fontWeight: '700', color: colors.ink },
  body: { fontSize: 13, color: colors.ink },
  note: { fontSize: 11.5, color: colors.inkMuted },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  primaryButtonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
});
