import type { IncomingHttpHeaders } from 'node:http';
import {
  AppError,
  ERROR_CODES,
  isMobileVersionBelowMinimum,
  MOBILE_HEADER_APP_BUILD,
  MOBILE_HEADER_APP_VERSION,
} from '@geokontrol/core';

export interface MobileAppHeaders {
  appVersion: string | null;
  appBuild: number | null;
}

export interface MobileVersionGate {
  minAppVersion: string;
  minBuild: number;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function readMobileAppHeaders(headers: IncomingHttpHeaders): MobileAppHeaders {
  const versionRaw = firstHeader(headers[MOBILE_HEADER_APP_VERSION])?.trim();
  const buildRaw = firstHeader(headers[MOBILE_HEADER_APP_BUILD])?.trim();
  const appVersion = versionRaw ? versionRaw : null;
  const parsedBuild = buildRaw !== undefined && buildRaw !== '' ? Number(buildRaw) : Number.NaN;
  const appBuild = Number.isInteger(parsedBuild) && parsedBuild >= 0 ? parsedBuild : null;
  return { appVersion, appBuild };
}

export function assertMobileVersion(
  headers: IncomingHttpHeaders,
  gate: MobileVersionGate,
): MobileAppHeaders {
  const parsed = readMobileAppHeaders(headers);
  if (
    parsed.appVersion === null ||
    parsed.appBuild === null ||
    isMobileVersionBelowMinimum(
      parsed.appVersion,
      parsed.appBuild,
      gate.minAppVersion,
      gate.minBuild,
    )
  ) {
    throw new AppError(
      426,
      ERROR_CODES.APP_UPDATE_REQUIRED,
      `Actualiza la app de campo a la versión mínima ${gate.minAppVersion} (build ${gate.minBuild}).`,
      { 'x-gk-app-version': [`Versión mínima requerida: ${gate.minAppVersion}.`] },
      { minVersion: gate.minAppVersion, minBuild: gate.minBuild },
    );
  }
  return parsed;
}
