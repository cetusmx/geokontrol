import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { StrokePoint, Strokes } from '../logic/capture';

interface TouchLikeEvent {
  nativeEvent?: {
    locationX?: number;
    locationY?: number;
    touches?: ReadonlyArray<{ locationX?: number; locationY?: number }>;
  };
}

type ScheduledFlush =
  | { kind: 'raf'; id: number }
  | { kind: 'timeout'; id: ReturnType<typeof setTimeout> };

function rawPointFromEvent(event: TouchLikeEvent): [number, number] | null {
  const native = event?.nativeEvent;
  const touch = native?.touches?.[0];
  const x = touch?.locationX ?? native?.locationX;
  const y = touch?.locationY ?? native?.locationY;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return [x, y];
}

function buildPath(stroke: StrokePoint[]): string {
  if (stroke.length === 0) return '';
  const [first, ...rest] = stroke;
  const head = `M ${first![0]} ${first![1]}`;
  if (rest.length === 0) return head;
  return `${head} ${rest.map((point) => `L ${point[0]} ${point[1]}`).join(' ')}`;
}

export interface SignaturePadProps {
  strokes: Strokes;
  viewBoxWidth: number;
  viewBoxHeight: number;
  onChange?: (strokes: Strokes) => void;
  readOnly?: boolean;
  height?: number;
  accessibilityLabel?: string;
}

/**
 * Almohadilla de firma táctil con trazo vectorial en un viewBox propio de
 * 100..10000 (E03-S2). Coordenadas acotadas al viewBox, 1..8 trazos y hasta
 * 2000 puntos. El trazo es editable mientras la captura no se guarda.
 * Los movimientos táctiles se agrupan por cuadro para reducir re-renderizados;
 * soltar/terminar/desmontar vacía lo pendiente sin perder puntos finales.
 */
export function SignaturePad({
  strokes,
  viewBoxWidth,
  viewBoxHeight,
  onChange,
  readOnly = false,
  height = 160,
  accessibilityLabel = 'Firma del cliente',
}: SignaturePadProps) {
  const strokesRef = useRef<Strokes>(strokes);
  const onChangeRef = useRef(onChange);
  const layoutRef = useRef<{ width: number; height: number } | null>(null);
  const drawingRef = useRef(false);
  const pendingPointsRef = useRef<StrokePoint[]>([]);
  const scheduledFlushRef = useRef<ScheduledFlush | null>(null);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  onChangeRef.current = onChange;

  const apply = (next: Strokes) => {
    strokesRef.current = next;
    onChangeRef.current?.(next);
  };

  const normalizePoint = (event: TouchLikeEvent): StrokePoint | null => {
    const raw = rawPointFromEvent(event);
    if (!raw) return null;
    const layout = layoutRef.current;
    const x = layout && layout.width > 0 ? (raw[0] / layout.width) * viewBoxWidth : raw[0];
    const y = layout && layout.height > 0 ? (raw[1] / layout.height) * viewBoxHeight : raw[1];
    const clampedX = Math.min(viewBoxWidth, Math.max(0, Math.round(x * 100) / 100));
    const clampedY = Math.min(viewBoxHeight, Math.max(0, Math.round(y * 100) / 100));
    return [clampedX, clampedY];
  };

  const totalPoints = (value: Strokes) =>
    value.reduce((sum, stroke) => sum + stroke.length, 0);

  const cancelScheduledFlush = () => {
    const scheduled = scheduledFlushRef.current;
    if (scheduled === null) return;
    scheduledFlushRef.current = null;
    if (scheduled.kind === 'raf') {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(scheduled.id);
      }
    } else {
      clearTimeout(scheduled.id);
    }
  };

  const appendPointsToCurrent = (
    current: Strokes,
    points: StrokePoint[],
  ): { next: Strokes; total: number; changed: boolean } => {
    if (points.length === 0 || current.length === 0) {
      return { next: current, total: totalPoints(current), changed: false };
    }
    let next = current;
    let total = totalPoints(next);
    for (const point of points) {
      if (next.length === 0 || total >= 2000) break;
      const lastIndex = next.length - 1;
      const lastStroke = next[lastIndex]!;
      const previous = lastStroke[lastStroke.length - 1];
      if (previous && previous[0] === point[0] && previous[1] === point[1]) continue;
      const updated = [...lastStroke, point];
      next = next.map((stroke, index) =>
        index === lastIndex ? updated : stroke,
      );
      total += 1;
    }
    return { next, total, changed: next !== current };
  };

  const flushPendingPoints = () => {
    const pending = pendingPointsRef.current;
    if (pending.length === 0) return;
    pendingPointsRef.current = [];
    const appended = appendPointsToCurrent(strokesRef.current, pending);
    if (appended.changed) apply(appended.next);
  };

  const scheduleFlush = () => {
    if (scheduledFlushRef.current !== null) return;
    const run = () => {
      scheduledFlushRef.current = null;
      flushPendingPoints();
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      const id = globalThis.requestAnimationFrame(run);
      scheduledFlushRef.current = { kind: 'raf', id };
    } else {
      const id = setTimeout(run, 0);
      scheduledFlushRef.current = { kind: 'timeout', id };
    }
  };

  useEffect(
    () => () => {
      cancelScheduledFlush();
      flushPendingPoints();
    },
    // Solo al desmontar: vacía lo pendiente sin perder puntos finales.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (!readOnly) return;
    drawingRef.current = false;
    pendingPointsRef.current = [];
    cancelScheduledFlush();
  }, [readOnly]);

  const handleGrant = (event: TouchLikeEvent) => {
    if (readOnly) return;
    const point = normalizePoint(event);
    if (!point) return;
    const current = strokesRef.current;
    if (current.length >= 8 || totalPoints(current) >= 2000) return;
    drawingRef.current = true;
    apply([...current, [point]]);
  };

  const handleMove = (event: TouchLikeEvent) => {
    if (readOnly || !drawingRef.current) return;
    const point = normalizePoint(event);
    if (!point) return;
    pendingPointsRef.current.push(point);
    scheduleFlush();
  };

  const handleRelease = (event: TouchLikeEvent) => {
    if (readOnly) return;
    if (!drawingRef.current) return;
    drawingRef.current = false;
    cancelScheduledFlush();
    const point = normalizePoint(event);
    const pending = pendingPointsRef.current;
    pendingPointsRef.current = [];
    const current = strokesRef.current;
    if (current.length === 0) return;
    const appended = appendPointsToCurrent(current, point ? [...pending, point] : pending);
    let next = appended.next;
    const lastStroke = next[next.length - 1]!;
    if (lastStroke.length < 2 && totalPoints(next) < 2) {
      next = next.slice(0, -1);
    }
    apply(next);
  };

  const responderProps = readOnly
    ? {}
    : {
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderGrant: handleGrant,
        onResponderMove: handleMove,
        onResponderRelease: handleRelease,
        onResponderTerminate: handleRelease,
      };

  return (
    <View
      testID="signature-pad"
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="image"
      onLayout={(event: { nativeEvent?: { layout?: { width?: number; height?: number } } }) => {
        const width = event?.nativeEvent?.layout?.width;
        const layoutHeight = event?.nativeEvent?.layout?.height;
        if (typeof width === 'number' && typeof layoutHeight === 'number') {
          layoutRef.current = { width, height: layoutHeight };
        }
      }}
      style={[styles.pad, { height }]}
      {...responderProps}
    >
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
      >
        {strokes.map((stroke, index) => (
          <Path
            key={`stroke-${index}`}
            d={buildPath(stroke)}
            fill="none"
            stroke="#111827"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#9CA3AF',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
});
