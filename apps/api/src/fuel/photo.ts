import crypto from 'node:crypto';
import { AppError, ERROR_CODES, type FuelPhotoMediaType } from '@geokontrol/core';

function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function isPng(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

function isWebp(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

const SIGNATURES: Record<FuelPhotoMediaType, (buffer: Buffer) => boolean> = {
  'image/jpeg': isJpeg,
  'image/png': isPng,
  'image/webp': isWebp,
};

export function photoInvalidError(): AppError {
  const message = 'El archivo no es una imagen válida.';
  return new AppError(400, ERROR_CODES.FUEL_PHOTO_INVALID, message, { photo: [message] });
}

export function photoTooLargeError(): AppError {
  const message = 'La foto supera el máximo de 5 MiB.';
  return new AppError(413, ERROR_CODES.FUEL_PHOTO_TOO_LARGE, message, { photo: [message] });
}

export function photoUnsupportedTypeError(): AppError {
  const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
  return new AppError(415, ERROR_CODES.FUEL_PHOTO_UNSUPPORTED_TYPE, message, {
    photo: [message],
  });
}

export function validatePhoto(mediaType: string, content: Buffer, maxBytes: number): void {
  if (mediaType !== 'image/jpeg' && mediaType !== 'image/png' && mediaType !== 'image/webp') {
    throw photoUnsupportedTypeError();
  }
  if (content.length > maxBytes) {
    throw photoTooLargeError();
  }
  if (content.length === 0 || !SIGNATURES[mediaType](content)) {
    throw photoInvalidError();
  }
}

export function sha256Hex(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}
