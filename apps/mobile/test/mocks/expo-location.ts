export enum Accuracy {
  Lowest = 1,
  Low = 2,
  Balanced = 3,
  High = 4,
  Highest = 5,
  BestForNavigation = 6,
}

export async function getForegroundPermissionsAsync() {
  return { status: 'denied', granted: false, canAskAgain: false };
}

export async function requestForegroundPermissionsAsync() {
  return { status: 'denied', granted: false, canAskAgain: false };
}

export async function startLocationUpdatesAsync(): Promise<void> {}

export async function stopLocationUpdatesAsync(): Promise<void> {}

export async function hasStartedLocationUpdatesAsync(): Promise<boolean> {
  return false;
}

export async function getCurrentPositionAsync(): Promise<never> {
  throw new Error('sin ubicación en pruebas');
}

export async function getLastKnownPositionAsync(): Promise<null> {
  return null;
}
