import type { MonthlyCoverage } from '@geokontrol/core';
import { roundSignedValue } from './decimal.js';

export function buildCoverage(options: {
  inPeriodTrips: readonly { comparable: boolean; reasonCode: string | null }[];
  outOfPeriodCount: number;
}): MonthlyCoverage {
  const totalTrips = options.inPeriodTrips.length;
  const comparableTrips = options.inPeriodTrips.filter((trip) => trip.comparable).length;
  const nonComparableTrips = totalTrips - comparableTrips;
  const byReason: Record<string, number> = {};
  for (const trip of options.inPeriodTrips) {
    if (trip.comparable || trip.reasonCode === null) continue;
    byReason[trip.reasonCode] = (byReason[trip.reasonCode] ?? 0) + 1;
  }
  if (options.outOfPeriodCount > 0) {
    byReason.fuera_de_periodo =
      (byReason.fuera_de_periodo ?? 0) + options.outOfPeriodCount;
  }
  const coverageRatio =
    totalTrips === 0
      ? null
      : roundSignedValue(comparableTrips / totalTrips, 4);
  return {
    totalTrips,
    comparableTrips,
    nonComparableTrips,
    coverageRatio,
    byReason,
    outOfPeriodCount: options.outOfPeriodCount,
  };
}
