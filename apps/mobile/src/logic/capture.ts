import type { MobileStopOrder, SignatureInput } from '@geokontrol/core';

export type StrokePoint = [number, number];
export type Strokes = StrokePoint[][];

export const CAPTURE_VIEWBOX_WIDTH = 1000;
export const CAPTURE_VIEWBOX_HEIGHT = 400;

export interface SharedOrderSelection {
  orderId: string;
  erpFolio: string;
  selected: boolean;
  missingItemsNote: string;
}

export interface CaptureDraft {
  viewBoxWidth: number;
  viewBoxHeight: number;
  strokes: Strokes;
  recipientName: string;
  recipientRole: string;
  recipientNote: string;
  missingItemsNote: string;
  sharedOrders: SharedOrderSelection[];
}

export interface CaptureValidation {
  hasSignature: boolean;
  hasRecipientName: boolean;
  missingReason: string | null;
  canSave: boolean;
}

export interface LocalDeliveryEvent {
  id: string;
  orderId: string;
  tripId: string;
  signatureId: string;
  occurredAt: string;
  channel: 'campo';
  evidenceType: 'firma';
  recipientName: string;
  recipientRole: string | null;
  recipientNote: string | null;
  missingItemsNote: string | null;
}

export interface LocalSignaturePayload {
  viewBoxWidth: number;
  viewBoxHeight: number;
  strokes: Strokes;
}

export interface CapturedOrder {
  order: MobileStopOrder;
  event: LocalDeliveryEvent;
}

export interface CapturedDeliveryBundle {
  signatureId: string;
  signature: SignatureInput;
  signaturePayload: LocalSignaturePayload;
  events: LocalDeliveryEvent[];
}

export function createEmptyDraft(sharedOrders: Array<{ orderId: string; erpFolio: string }>): CaptureDraft {
  return {
    viewBoxWidth: CAPTURE_VIEWBOX_WIDTH,
    viewBoxHeight: CAPTURE_VIEWBOX_HEIGHT,
    strokes: [],
    recipientName: '',
    recipientRole: '',
    recipientNote: '',
    missingItemsNote: '',
    sharedOrders: sharedOrders.map((order) => ({
      ...order,
      selected: false,
      missingItemsNote: '',
    })),
  };
}

export function countStrokePoints(strokes: Strokes): number {
  return strokes.reduce((sum, stroke) => sum + stroke.length, 0);
}

export function hasSignatureTrace(strokes: Strokes): boolean {
  const points = countStrokePoints(strokes);
  const hasMovement = strokes.some((stroke) =>
    stroke.some((point, index) => {
      if (index === 0) return false;
      const previous = stroke[index - 1]!;
      return previous[0] !== point[0] || previous[1] !== point[1];
    }),
  );
  return (
    strokes.length >= 1 &&
    strokes.length <= 8 &&
    strokes.every((stroke) => stroke.length >= 1) &&
    points >= 2 &&
    points <= 2000 &&
    hasMovement
  );
}

export function validateCaptureDraft(draft: CaptureDraft): CaptureValidation {
  const hasSignature = hasSignatureTrace(draft.strokes);
  const hasRecipientName = draft.recipientName.trim().length > 0;
  let missingReason: string | null = null;
  if (!hasSignature && !hasRecipientName) {
    missingReason = 'Falta la firma del cliente y el nombre de quien recibe.';
  } else if (!hasSignature) {
    missingReason = 'Falta la firma del cliente.';
  } else if (!hasRecipientName) {
    missingReason = 'Falta el nombre de quien recibe.';
  }
  return {
    hasSignature,
    hasRecipientName,
    missingReason,
    canSave: hasSignature && hasRecipientName,
  };
}

function normalizeOptional(value: string, max: number): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, max);
}

export function roundStrokes(strokes: Strokes): Strokes {
  return strokes.map((stroke) =>
    stroke.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as StrokePoint),
  );
}

export interface BuildCaptureOptions {
  tripId: string;
  primaryOrder: MobileStopOrder;
  draft: CaptureDraft;
  now: () => Date;
  generateId: (now: Date) => Promise<string>;
}

/**
 * Construye la firma compartida y un evento por pedido seleccionado. Cada
 * evento conserva su propio UUIDv7 y `occurredAt` crudo del dispositivo; los
 * pedidos no seleccionados no reciben evento.
 */
export async function buildCapturedDelivery(
  options: BuildCaptureOptions,
): Promise<CapturedDeliveryBundle> {
  const { draft, now, generateId } = options;
  const signatureAt = now();
  const signatureId = await generateId(signatureAt);
  const rounded = roundStrokes(draft.strokes);
  const signaturePayload: LocalSignaturePayload = {
    viewBoxWidth: draft.viewBoxWidth,
    viewBoxHeight: draft.viewBoxHeight,
    strokes: rounded,
  };
  const signature: SignatureInput = {
    id: signatureId,
    capturedAt: signatureAt.toISOString(),
    viewBoxWidth: draft.viewBoxWidth,
    viewBoxHeight: draft.viewBoxHeight,
    strokes: rounded,
  };
  const recipientName = draft.recipientName.trim().slice(0, 120);
  const recipientRole = normalizeOptional(draft.recipientRole, 80);
  const recipientNote = normalizeOptional(draft.recipientNote, 300);

  const targets: Array<{ order: MobileStopOrder; missingItemsNote: string | null }> = [
    {
      order: options.primaryOrder,
      missingItemsNote: normalizeOptional(draft.missingItemsNote, 500),
    },
  ];
  for (const shared of draft.sharedOrders) {
    if (shared.selected) {
      targets.push({
        order: {
          id: shared.orderId,
          erpFolio: shared.erpFolio,
          customerNameSnapshot: '',
          deliveryAddressSnapshot: '',
          deliveryReferencesSnapshot: null,
          contactPhone: '',
          deliveryWindowText: '',
          status: 'asignado',
        },
        missingItemsNote: normalizeOptional(shared.missingItemsNote, 500),
      });
    }
  }

  const events: LocalDeliveryEvent[] = [];
  for (const target of targets) {
    const eventAt = now();
    const id = await generateId(eventAt);
    events.push({
      id,
      orderId: target.order.id,
      tripId: options.tripId,
      signatureId,
      occurredAt: eventAt.toISOString(),
      channel: 'campo',
      evidenceType: 'firma',
      recipientName,
      recipientRole,
      recipientNote,
      missingItemsNote: target.missingItemsNote,
    });
  }
  return { signatureId, signature, signaturePayload, events };
}
