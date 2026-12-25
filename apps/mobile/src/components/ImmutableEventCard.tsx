import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SignatureInput } from '@geokontrol/core';
import type { LocalDeliveryEvent } from '../logic/capture';
import { colors, mono } from '../ui/theme';
import { SignaturePad } from './SignaturePad';

export type ImmutableEventStatus = 'pendiente' | 'sincronizado' | 'error';

export interface ImmutableEventView {
  event: LocalDeliveryEvent;
  erpFolio: string;
  signature?: Pick<SignatureInput, 'viewBoxWidth' | 'viewBoxHeight' | 'strokes'> | null;
  status: ImmutableEventStatus;
  errorMessage?: string | null;
}

function formatShortUuid(id: string): string {
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

export function ImmutableEventCard({
  view,
  onBack,
  onRetry,
}: {
  view: ImmutableEventView;
  onBack: () => void;
  onRetry?: () => void;
}) {
  const { event, erpFolio, status, signature, errorMessage } = view;
  const statusLabel =
    status === 'pendiente'
      ? 'pendiente'
      : status === 'sincronizado'
        ? 'sincronizado'
        : 'error';
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{`Evento de entrega · ${erpFolio}`}</Text>
      {signature ? (
        <SignaturePad
          strokes={signature.strokes}
          viewBoxWidth={signature.viewBoxWidth}
          viewBoxHeight={signature.viewBoxHeight}
          readOnly
          accessibilityLabel={`Firma de quien recibe de ${erpFolio}`}
        />
      ) : (
        <Text style={styles.note}>Firma guardada en este dispositivo.</Text>
      )}

      <View style={styles.rows}>
        <Row label="Nombre de quien recibe" value={event.recipientName} />
        <Row label="Rol o parentesco" value={event.recipientRole ?? 'sin dato'} />
        <Row label="Nota" value={event.recipientNote ?? 'sin dato'} />
        <Row
          label="Nota de faltantes"
          value={event.missingItemsNote ?? 'Sin nota de faltantes'}
        />
        <Row label="Hora de captura" value={event.occurredAt} />
        <Row label="Canal" value="campo" />
        <Row label="Tipo de evidencia" value="firma" />
        <Row label="UUIDv7" value={formatShortUuid(event.id)} mono />
      </View>

      <View style={styles.statusRow}>
        <Text
          style={[
            styles.pill,
            status === 'pendiente'
              ? styles.pillWarn
              : status === 'sincronizado'
                ? styles.pillOk
                : styles.pillDanger,
          ]}
        >
          {statusLabel}
        </Text>
        {status === 'error' && errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}
      </View>

      <Text style={styles.note}>
        Evento inmutable: una vez guardado no se edita ni se borra (INV-16).
      </Text>

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" style={styles.button} onPress={onBack}>
          <Text style={styles.buttonText}>Volver a la parada</Text>
        </Pressable>
        {status === 'error' && onRetry ? (
          <Pressable
            accessibilityRole="button"
            style={[styles.button, styles.retryButton]}
            onPress={onRetry}
          >
            <Text style={styles.buttonText}>Reintentar</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Row({ label, value, mono: isMono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, isMono ? styles.mono : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    padding: 12,
    gap: 10,
  },
  title: { fontSize: 16, fontWeight: '700', color: colors.ink },
  rows: { gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  label: { fontSize: 11.5, color: colors.inkMuted, flexShrink: 1 },
  value: { fontSize: 12.5, color: colors.ink, fontWeight: '600', flex: 1, textAlign: 'right' },
  mono: { fontFamily: mono },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  pillWarn: { backgroundColor: colors.warnBg, color: colors.warnFg },
  pillOk: { backgroundColor: colors.okBg, color: colors.okFg },
  pillDanger: { backgroundColor: colors.dangerBg, color: colors.dangerFg },
  errorText: { fontSize: 12, color: colors.dangerFg, fontWeight: '600', flex: 1 },
  note: { fontSize: 11.5, color: colors.inkMuted, lineHeight: 16 },
  actions: { gap: 8 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  retryButton: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  buttonText: { color: colors.ink, fontSize: 13, fontWeight: '700' },
});
