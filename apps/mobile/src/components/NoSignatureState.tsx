import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../ui/theme';

export function NoSignatureState({
  onContinue,
  onBack,
}: {
  onContinue: () => void;
  onBack?: () => void;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.pill}>Sin firma</Text>
      <Text style={styles.title}>El cliente no firmó este pedido</Text>
      <Text style={styles.body}>
        Sin firma no se guarda evento de entrega para este pedido.
      </Text>
      <Text style={styles.body}>
        No se crea nota de faltantes ni nota sustituta; el pedido conserva su estado de E01/E02.
        La devolución o incidencia se gestiona en despacho (E01/E02); E03 no inventa evento nuevo.
      </Text>
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        onPress={onContinue}
      >
        <Text style={styles.buttonText}>Continuar sin evento</Text>
      </Pressable>
      {onBack && (
        <Pressable
          accessibilityRole="button"
          style={styles.secondaryButton}
          onPress={onBack}
        >
          <Text style={styles.secondaryButtonText}>Volver a la captura</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    padding: 14,
    gap: 8,
  },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: colors.muted,
    color: colors.ink,
    overflow: 'hidden',
  },
  title: { fontSize: 16, fontWeight: '700', color: colors.ink },
  body: { fontSize: 12.5, color: colors.inkMuted, lineHeight: 18 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  buttonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
  secondaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
  },
  secondaryButtonText: { color: colors.ink, fontSize: 12.5, fontWeight: '700' },
});
