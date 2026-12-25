import { MOBILE_APP_BUILD_FALLBACK, MOBILE_APP_VERSION_FALLBACK } from '../config';
import type { MobileApiError } from '../api/client';

export interface UpdateRequiredInfo {
  minVersion: string;
  minBuild: number;
}

export function updateRequiredFromError(error: MobileApiError): UpdateRequiredInfo {
  return {
    minVersion: error.minVersion ?? MOBILE_APP_VERSION_FALLBACK,
    minBuild: error.minBuild ?? MOBILE_APP_BUILD_FALLBACK,
  };
}

export function isStorageWarning(percentage: number): boolean {
  return percentage >= 80;
}

export function isStorageBlocked(percentage: number): boolean {
  return percentage >= 95;
}
