import type { MobileRouteSheet } from '@geokontrol/core';
import type { CaptureDraft, CapturedDeliveryBundle } from '../../logic/capture';
import { DeliveryCaptureSheet } from '../DeliveryCaptureSheet';
import type { CaptureTarget } from './state';

export function MobileCaptureView({
  routeSheet,
  captureTarget,
  existingEventOrderIds,
  now,
  onSave,
  onCancel,
}: {
  routeSheet: MobileRouteSheet;
  captureTarget: CaptureTarget;
  existingEventOrderIds: string[];
  now?: () => Date;
  onSave: (
    bundle: CapturedDeliveryBundle,
    draft: CaptureDraft,
  ) => Promise<{ saved: boolean; errorMessage?: string }>;
  onCancel: () => void;
}) {
  return (
    <DeliveryCaptureSheet
      tripId={routeSheet.trip.id}
      stop={captureTarget.stop}
      order={captureTarget.order}
      existingEventOrderIds={existingEventOrderIds}
      canCapture={routeSheet.canCaptureDeliveries}
      now={now}
      onSave={onSave}
      onCancel={onCancel}
    />
  );
}
