import {
  roundSignedMinutes,
  type AnalysisOrderRef,
  type AnalysisReason,
  type AnalysisSpecialStop,
  type AnalysisStop,
} from '@geokontrol/core';
import { analysisReason, isoOrNull, isoRequired, secondsBetween } from './reasons.js';

export interface StopOrderInput {
  orderId: string;
  erpFolio: string;
  status: AnalysisOrderRef['status'];
  deliveryEvent?: AnalysisOrderRef['deliveryEvent'];
  evidenceReference?: AnalysisOrderRef['evidenceReference'];
}

export interface DeliveryStopInput {
  tripStopId: string;
  sequence: number;
  label: string | null;
  lat: number;
  lng: number;
  etaAt: Date | string | null;
  arrivedAt: Date | string | null;
  orders: StopOrderInput[];
}

export interface SpecialStopInput {
  tripStopId: string;
  sequence: number;
  stopType: AnalysisSpecialStop['stopType'];
  label: string | null;
  lat: number | null;
  lng: number | null;
  arrivedAt: Date | string | null;
}

export interface CompareStopArrivalsInput {
  stops: DeliveryStopInput[];
  specialStops: SpecialStopInput[];
  verdictComparable: boolean;
}

function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function compareStopArrivals(input: CompareStopArrivalsInput): {
  stops: AnalysisStop[];
  specialStops: AnalysisSpecialStop[];
  reasons: AnalysisReason[];
} {
  const allReasons: AnalysisReason[] = [];

  const stops: AnalysisStop[] = input.stops
    .slice()
    .sort((a, b) => a.sequence - b.sequence)
    .map((stop) => {
      const etaAt = toDate(stop.etaAt);
      const arrivedAt = toDate(stop.arrivedAt);
      const hasEta = etaAt !== null;
      const hasArrival = arrivedAt !== null;
      const reasons: AnalysisReason[] = [];

      if (!hasArrival) {
        reasons.push(
          analysisReason('sin_arribo', 'parada', {
            tripStopId: stop.tripStopId,
            detail: 'Sin arribo por geocerca de parada',
          }),
        );
      }
      if (!hasEta) {
        reasons.push(
          analysisReason('sin_eta_planeado', 'parada', {
            tripStopId: stop.tripStopId,
            detail: 'Parada sin ETA planeado',
          }),
        );
      }

      const complete = hasEta && hasArrival;
      const comparable = complete && input.verdictComparable;
      const arrivalDiffSeconds =
        hasEta && hasArrival ? secondsBetween(etaAt!, arrivedAt!) : null;

      const orders: AnalysisOrderRef[] = stop.orders
        .slice()
        .sort((a, b) => a.erpFolio.localeCompare(b.erpFolio))
        .map((order) => {
          const ref: AnalysisOrderRef = {
            orderId: order.orderId,
            erpFolio: order.erpFolio,
            status: order.status,
            deliveryEvent: order.deliveryEvent ?? null,
            evidenceReference: order.evidenceReference ?? null,
          };
          if (!comparable) {
            reasons.push(
              analysisReason('pedido_incompleto', 'pedido', {
                orderId: order.orderId,
                tripStopId: stop.tripStopId,
                detail: 'Pedido con métrica incompleta',
              }),
            );
          }
          return ref;
        });

      allReasons.push(...reasons);
      return {
        tripStopId: stop.tripStopId,
        sequence: stop.sequence,
        stopType: 'entrega',
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        etaAt: isoOrNull(etaAt),
        arrivedAt: isoOrNull(arrivedAt),
        arrivalDiffSeconds,
        arrivalDiffMinutes: roundSignedMinutes(arrivalDiffSeconds),
        hasEta,
        hasArrival,
        complete,
        comparable,
        reasons,
        orders,
      };
    });

  const specialStops: AnalysisSpecialStop[] = input.specialStops
    .slice()
    .sort((a, b) => a.sequence - b.sequence)
    .map((stop) => {
      const arrivalEvaluated = stop.stopType !== 'comida';
      const arrivedAt = arrivalEvaluated ? toDate(stop.arrivedAt) : null;
      return {
        tripStopId: stop.tripStopId,
        sequence: stop.sequence,
        stopType: stop.stopType,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        arrivalEvaluated,
        arrivedAt: arrivedAt === null ? null : isoRequired(arrivedAt),
      };
    });

  return { stops, specialStops, reasons: allReasons };
}
