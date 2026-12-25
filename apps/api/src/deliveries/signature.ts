import crypto from 'node:crypto';
import {
  AppError,
  ERROR_CODES,
  SIGNATURE_MAX_BYTES,
  SignatureInputSchema,
  type SignatureInput,
} from '@geokontrol/core';

export interface CanonicalSignature {
  input: SignatureInput;
  canonicalJson: string;
  strokes: Array<Array<[number, number]>>;
  strokeCount: number;
  pointCount: number;
  sha256: Buffer;
  byteSize: number;
}

export function signatureInvalidError(message = 'La firma no es válida.'): AppError {
  return new AppError(400, ERROR_CODES.SIGNATURE_INVALID, message, { signature: [message] });
}

/**
 * Valida la firma vectorial y calcula su representación canónica estable:
 * el SHA-256 cubre `viewBoxWidth`, `viewBoxHeight` y `strokes` (no la hora),
 * de modo que el reintento con el mismo id reutiliza la misma firma.
 */
export function canonicalizeSignature(raw: unknown): CanonicalSignature {
  const parsed = SignatureInputSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'La firma no es válida.';
    throw signatureInvalidError(message);
  }
  const input = parsed.data;
  const strokes = input.strokes.map((stroke) =>
    stroke.map((point) => [point[0], point[1]] as [number, number]),
  );
  const pointCount = strokes.reduce((sum, stroke) => sum + stroke.length, 0);
  const canonicalJson = JSON.stringify({
    viewBoxWidth: input.viewBoxWidth,
    viewBoxHeight: input.viewBoxHeight,
    strokes,
  });
  const byteSize = Buffer.byteLength(canonicalJson, 'utf8');
  if (byteSize > SIGNATURE_MAX_BYTES) {
    throw signatureInvalidError('La firma supera el tamaño máximo permitido.');
  }
  const sha256 = crypto.createHash('sha256').update(canonicalJson, 'utf8').digest();
  return {
    input,
    canonicalJson,
    strokes,
    strokeCount: strokes.length,
    pointCount,
    sha256,
    byteSize,
  };
}

function formatCoordinate(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/** SVG generado desde trazos ya validados; nunca se ejecuta contenido del cliente. */
export function buildSignatureSvg(
  viewBoxWidth: number,
  viewBoxHeight: number,
  strokes: unknown,
): string {
  const safeStrokes = Array.isArray(strokes) ? strokes : [];
  const paths: string[] = [];
  for (const rawStroke of safeStrokes) {
    if (!Array.isArray(rawStroke)) continue;
    const points: string[] = [];
    for (const rawPoint of rawStroke) {
      if (!Array.isArray(rawPoint) || rawPoint.length < 2) continue;
      const x = Number(rawPoint[0]);
      const y = Number(rawPoint[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push(`${formatCoordinate(x)} ${formatCoordinate(y)}`);
    }
    if (points.length > 0) {
      paths.push(
        `<path d="M ${points[0]}${points.length > 1 ? ` L ${points.slice(1).join(' L ')}` : ''}" />`,
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Number(viewBoxWidth)} ${Number(viewBoxHeight)}" width="${Number(viewBoxWidth)}" height="${Number(viewBoxHeight)}"><g fill="none" stroke="#111827" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</g></svg>`;
}
