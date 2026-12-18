import crypto from 'node:crypto';
import {
  AppError,
  DEVICE_PHOTO_MAX_BYTES,
  DEVICE_PHOTO_MEDIA_TYPES,
  ERROR_CODES,
  type DevicePhotoMediaType,
} from '@geokontrol/core';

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

const SIGNATURES: Record<DevicePhotoMediaType, (buffer: Buffer) => boolean> = {
  'image/jpeg': isJpeg,
  'image/png': isPng,
  'image/webp': isWebp,
};

export function isDevicePhotoMediaType(value: string): value is DevicePhotoMediaType {
  return (DEVICE_PHOTO_MEDIA_TYPES as readonly string[]).includes(value);
}

export function devicePhotoInvalidError(): AppError {
  const message = 'El archivo no es una imagen válida.';
  return new AppError(400, ERROR_CODES.DEVICE_PHOTO_INVALID, message, { photo: [message] });
}

export function devicePhotoTooLargeError(): AppError {
  const message = 'La foto supera el máximo de 10 MiB.';
  return new AppError(413, ERROR_CODES.DEVICE_PHOTO_TOO_LARGE, message, { photo: [message] });
}

export function devicePhotoUnsupportedTypeError(): AppError {
  const message = 'Formato no admitido: usa JPEG, PNG o WebP.';
  return new AppError(415, ERROR_CODES.DEVICE_PHOTO_UNSUPPORTED_TYPE, message, {
    photo: [message],
  });
}

export function validateDevicePhoto(mediaType: string, content: Buffer): void {
  if (!isDevicePhotoMediaType(mediaType)) {
    throw devicePhotoUnsupportedTypeError();
  }
  if (content.length > DEVICE_PHOTO_MAX_BYTES) {
    throw devicePhotoTooLargeError();
  }
  if (content.length === 0 || !SIGNATURES[mediaType](content)) {
    throw devicePhotoInvalidError();
  }
}

export function devicePhotoDigest(content: Buffer): Buffer {
  return crypto.createHash('sha256').update(content).digest();
}
