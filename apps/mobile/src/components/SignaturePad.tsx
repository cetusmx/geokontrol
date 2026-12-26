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
  const layoutRef = useRef<{ width: number; height: number } | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  const apply = (next: Strokes) => {
    strokesRef.current = next;
    onChange?.(next);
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
    const current = strokesRef.current;
    if (current.length === 0 || totalPoints(current) >= 2000) return;
    const lastIndex = current.length - 1;
    const lastStroke = current[lastIndex]!;
    const previous = lastStroke[lastStroke.length - 1];
    if (previous && previous[0] === point[0] && previous[1] === point[1]) return;
    const next = current.map((stroke, index) =>
      index === lastIndex ? [...stroke, point] : stroke,
    );
    apply(next);
  };

  const handleRelease = (event: TouchLikeEvent) => {
    if (readOnly) return;
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const point = normalizePoint(event);
    const current = strokesRef.current;
    if (current.length === 0) return;
    let next = current;
    if (point && totalPoints(current) < 2000) {
      const lastIndex = current.length - 1;
      const lastStroke = current[lastIndex]!;
      const previous = lastStroke[lastStroke.length - 1];
      if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) {
        next = current.map((stroke, index) =>
          index === lastIndex ? [...stroke, point] : stroke,
        );
      }
    }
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
