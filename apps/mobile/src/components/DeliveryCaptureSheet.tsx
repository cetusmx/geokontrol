import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { MobileStop, MobileStopOrder } from '@geokontrol/core';
import {
  buildCapturedDelivery,
  createEmptyDraft,
  validateCaptureDraft,
  type CaptureDraft,
  type CapturedDeliveryBundle,
} from '../logic/capture';
import { generateUuidV7 } from '../logic/uuidv7';
import { colors, mono } from '../ui/theme';
import { NoSignatureState } from './NoSignatureState';
import { SignaturePad } from './SignaturePad';

export interface DeliveryCaptureSheetProps {
  tripId: string;
  stop: MobileStop;
  order: MobileStopOrder;
  existingEventOrderIds?: readonly string[];
  canCapture?: boolean;
  onSave: (
    bundle: CapturedDeliveryBundle,
    draft: CaptureDraft,
  ) => Promise<{ saved: boolean; errorMessage?: string } | void>;
  onCancel: () => void;
  now?: () => Date;
  generateId?: (now: Date) => Promise<string>;
}

export function DeliveryCaptureSheet({
  tripId,
  stop,
  order,
  existingEventOrderIds = [],
  canCapture = true,
  onSave,
  onCancel,
  now = () => new Date(),
  generateId = generateUuidV7,
}: DeliveryCaptureSheetProps) {
  const otherOrders = useMemo(
    () =>
      stop.orders
        .filter((candidate) => candidate.id !== order.id)
        .filter((candidate) => candidate.status !== 'cancelado')
        .filter((candidate) => !existingEventOrderIds.includes(candidate.id))
        .map((candidate) => ({ orderId: candidate.id, erpFolio: candidate.erpFolio })),
    [stop.orders, order.id, existingEventOrderIds],
  );
  const [draft, setDraft] = useState<CaptureDraft>(() => createEmptyDraft(otherOrders));
  const [showNoSignature, setShowNoSignature] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const validation = validateCaptureDraft(draft);
  const signatureCaptured = validation.hasSignature;

  if (showNoSignature) {
    return (
      <NoSignatureState
        onContinue={onCancel}
        onBack={() => setShowNoSignature(false)}
      />
    );
  }

  const updateShared = (
    orderId: string,
    patch: Partial<{ selected: boolean; missingItemsNote: string }>,
  ) => {
    setDraft((current) => ({
      ...current,
      sharedOrders: current.sharedOrders.map((shared) =>
        shared.orderId === orderId ? { ...shared, ...patch } : shared,
      ),
    }));
  };

  const handleSave = async () => {
    if (!validation.canSave || saving || !canCapture) return;
    setSaving(true);
    setSaveError(null);
    try {
      const bundle = await buildCapturedDelivery({
        tripId,
        primaryOrder: order,
        draft,
        now,
        generateId,
      });
      const outcome = await onSave(bundle, draft);
      if (outcome && !outcome.saved) {
        setSaveError(
          outcome.errorMessage ??
            'Sin espacio local para guardar. Conserva el borrador y sincroniza o libera espacio.',
        );
      }
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'No se pudo guardar la entrega.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>{`Entrega · ${order.erpFolio}`}</Text>
      <Text style={styles.note}>
        Un evento por pedido. Si el cliente firma por varios pedidos de esta parada, puedes
        compartir la misma firma.
      </Text>

      {!canCapture && (
        <View style={[styles.strip, styles.warn]}>
          <Text style={styles.stripText}>El viaje ya no admite capturas nuevas.</Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.label}>Firma del cliente *</Text>
        <SignaturePad
          strokes={draft.strokes}
          viewBoxWidth={draft.viewBoxWidth}
          viewBoxHeight={draft.viewBoxHeight}
          onChange={(strokes) => setDraft((current) => ({ ...current, strokes }))}
          accessibilityLabel={`Firma del cliente de ${order.erpFolio}`}
        />
        <View style={styles.signatureRow}>
          <Text style={signatureCaptured ? styles.okText : styles.note}>
            {signatureCaptured ? 'Firma capturada' : 'Firma vacía'}
          </Text>
          <Pressable
            accessibilityRole="button"
            testID="clear-signature"
            style={styles.secondaryButton}
            onPress={() => setDraft((current) => ({ ...current, strokes: [] }))}
          >
            <Text style={styles.secondaryButtonText}>Borrar firma</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Nombre de quien recibe *</Text>
        <TextInput
          testID="recipient-name-input"
          accessibilityLabel="Nombre de quien recibe"
          style={styles.input}
          value={draft.recipientName}
          onChangeText={(recipientName) =>
            setDraft((current) => ({ ...current, recipientName }))
          }
          placeholder="Nombre de quien recibe"
        />
        <Text style={styles.label}>Rol o parentesco (opcional)</Text>
        <TextInput
          testID="recipient-role-input"
          accessibilityLabel="Rol o parentesco"
          style={styles.input}
          value={draft.recipientRole}
          onChangeText={(recipientRole) =>
            setDraft((current) => ({ ...current, recipientRole }))
          }
          placeholder="Rol o parentesco (opcional)"
        />
        <Text style={styles.label}>Nota de recepción (opcional)</Text>
        <TextInput
          testID="recipient-note-input"
          accessibilityLabel="Nota de recepción"
          style={styles.input}
          value={draft.recipientNote}
          onChangeText={(recipientNote) =>
            setDraft((current) => ({ ...current, recipientNote }))
          }
          placeholder="Nota de recepción (opcional)"
        />
        <Text style={styles.label}>Nota de faltantes (opcional)</Text>
        <TextInput
          testID="missing-items-note-input"
          accessibilityLabel="Nota de faltantes"
          style={[styles.input, styles.textarea]}
          multiline
          value={draft.missingItemsNote}
          onChangeText={(missingItemsNote) =>
            setDraft((current) => ({ ...current, missingItemsNote }))
          }
          placeholder="Nota de faltantes (opcional)"
        />
        <Text style={styles.help}>
          Queda amarrada a la firma y al evento de entrega; no se guarda sin firma. Si no faltó
          mercancía, déjala vacía.
        </Text>
      </View>

      {otherOrders.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Firma compartida en la parada</Text>
          {draft.sharedOrders.map((shared) => (
            <View key={shared.orderId} style={styles.sharedBlock}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: shared.selected }}
                testID={`share-order-${shared.orderId}`}
                style={styles.checkRow}
                onPress={() =>
                  updateShared(shared.orderId, { selected: !shared.selected })
                }
              >
                <Text style={styles.checkbox}>{shared.selected ? '☑' : '☐'}</Text>
                <Text style={styles.checkLabel}>
                  {`Aplicar la misma firma y datos de recepción a ${shared.erpFolio}`}
                </Text>
              </Pressable>
              {shared.selected && (
                <TextInput
                  testID={`shared-missing-note-${shared.orderId}`}
                  accessibilityLabel={`Nota de faltantes para ${shared.erpFolio}`}
                  style={styles.input}
                  value={shared.missingItemsNote}
                  onChangeText={(missingItemsNote) =>
                    updateShared(shared.orderId, { missingItemsNote })
                  }
                  placeholder={`Nota de faltantes para ${shared.erpFolio} (opcional)`}
                />
              )}
            </View>
          ))}
          <Text style={styles.help}>
            Se guardará un evento por cada pedido seleccionado; cada pedido conserva su propio
            evento, UUIDv7 y hora de captura.
          </Text>
        </View>
      )}

      <View style={[styles.card, styles.warn]}>
        <Text style={styles.stripText}>
          Al guardar, la firma, el nombre, el rol o parentesco y la nota de faltantes quedan
          inmutables: no se podrán editar ni borrar (INV-16).
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        testID="no-signature-action"
        style={styles.secondaryButton}
        onPress={() => setShowNoSignature(true)}
      >
        <Text style={styles.secondaryButtonText}>El cliente no firma</Text>
      </Pressable>

      {!validation.canSave && validation.missingReason && (
        <Text role="alert" style={styles.errorText}>
          {validation.missingReason}
        </Text>
      )}
      {saveError && (
        <Text role="alert" style={styles.errorText}>
          {saveError}
        </Text>
      )}

      <Pressable
        accessibilityRole="button"
        testID="save-delivery-button"
        accessibilityState={{ disabled: !validation.canSave || saving || !canCapture }}
        disabled={!validation.canSave || saving || !canCapture}
        style={[
          styles.primaryButton,
          !validation.canSave || saving || !canCapture ? styles.disabledButton : null,
        ]}
        onPress={() => void handleSave()}
      >
        <Text style={styles.primaryButtonText}>
          {saving ? 'Guardando…' : 'Guardar entrega'}
        </Text>
      </Pressable>

      <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={onCancel}>
        <Text style={styles.secondaryButtonText}>Cancelar</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 14, gap: 10, paddingBottom: 28 },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, fontFamily: mono },
  note: { fontSize: 12, color: colors.inkMuted, lineHeight: 17 },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    padding: 12,
    gap: 8,
  },
  label: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  textarea: { minHeight: 72, textAlignVertical: 'top' },
  help: { fontSize: 11, color: colors.inkMuted, lineHeight: 15 },
  signatureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  okText: { fontSize: 12, color: colors.okFg, fontWeight: '700' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  sharedBlock: { gap: 6 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 40 },
  checkbox: { fontSize: 16, color: colors.ink },
  checkLabel: { flex: 1, fontSize: 12.5, color: colors.ink, lineHeight: 17 },
  strip: { borderWidth: 1, borderRadius: 8, padding: 10 },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  stripText: { fontSize: 12.5, color: colors.ink, lineHeight: 17 },
  errorText: { fontSize: 12.5, color: colors.dangerFg, fontWeight: '600' },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  primaryButtonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
  disabledButton: { opacity: 0.5 },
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
