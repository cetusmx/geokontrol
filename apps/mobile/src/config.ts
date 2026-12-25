export const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://10.0.2.2:3000/api/v1';

export const APP_TIMEZONE =
  process.env.EXPO_PUBLIC_APP_TIMEZONE || 'America/Mexico_City';

export const MOBILE_APP_VERSION_FALLBACK = '1.0.0';
export const MOBILE_APP_BUILD_FALLBACK = 1;

export const QUEUE_DB_NAME = 'geokontrol-campo.db';
