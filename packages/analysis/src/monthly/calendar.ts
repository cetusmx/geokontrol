import {
  ANALYSIS_MONTHLY_RETENTION_MIN_MONTHS,
  computeAnalysisRetention,
  dayRangeInTimezone,
  getTodayInTimezone,
} from '@geokontrol/core';

export const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidMonth(month: string | null | undefined): month is string {
  return typeof month === 'string' && MONTH_PATTERN.test(month);
}

export function parseMonth(month: string): { year: number; month: number } {
  const match = MONTH_PATTERN.exec(month);
  if (!match) {
    throw new RangeError(`El mes debe tener formato YYYY-MM: ${month}`);
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function periodMonthDate(month: string): string {
  parseMonth(month);
  return `${month}-01`;
}

export function lastDayOfMonth(month: string): string {
  const { year, month: monthNumber } = parseMonth(month);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function addMonthsToMonth(month: string, delta: number): string {
  const { year, month: monthNumber } = parseMonth(month);
  const zeroBased = year * 12 + (monthNumber - 1) + delta;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = ((zeroBased % 12) + 12) % 12 + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

export function previousMonth(month: string): string {
  return addMonthsToMonth(month, -1);
}

export function nextMonth(month: string): string {
  return addMonthsToMonth(month, 1);
}

export function sameMonthLastYear(month: string): string {
  return addMonthsToMonth(month, -12);
}

export function currentMonthLocal(now: Date = new Date(), timezone = 'America/Mexico_City'): string {
  return getTodayInTimezone(timezone, now).slice(0, 7);
}

export function retentionStartMonth(
  now: Date = new Date(),
  timezone = 'America/Mexico_City',
  env: Record<string, string | undefined> = {},
): string {
  return computeAnalysisRetention(now, timezone, env).startDate.slice(0, 7);
}

export interface MonthlyBounds {
  month: string;
  periodStartDate: string;
  periodEndDate: string;
  nextPeriodStartDate: string;
  /** Instante UTC de la medianoche local del primer día del mes. */
  monthStartUtc: Date;
  /** Instante UTC de la medianoche local del primer día del mes siguiente. */
  nextMonthStartUtc: Date;
  /** Deadline de reconciliación: fin del mes local + horas configuradas. */
  closeDeadlineAt: Date;
}

export function monthBoundsLocal(
  month: string,
  timezone = 'America/Mexico_City',
  reconciliationHours = 72,
): MonthlyBounds {
  parseMonth(month);
  const periodStartDate = periodMonthDate(month);
  const nextMonth = addMonthsToMonth(month, 1);
  const nextPeriodStartDate = periodMonthDate(nextMonth);
  const monthStartUtc = new Date(dayRangeInTimezone(timezone, periodStartDate).from);
  const nextMonthStartUtc = new Date(dayRangeInTimezone(timezone, nextPeriodStartDate).from);
  return {
    month,
    periodStartDate,
    periodEndDate: lastDayOfMonth(month),
    nextPeriodStartDate,
    monthStartUtc,
    nextMonthStartUtc,
    closeDeadlineAt: new Date(
      nextMonthStartUtc.getTime() + reconciliationHours * 3_600_000,
    ),
  };
}

export function deadlineForMonth(
  month: string,
  reconciliationHours: number,
  timezone = 'America/Mexico_City',
): Date {
  return monthBoundsLocal(month, timezone, reconciliationHours).closeDeadlineAt;
}

/** Lista de meses (YYYY-MM) desde `fromMonth` hasta `toMonth`, ambos inclusive. */
export function enumerateMonths(fromMonth: string, toMonth: string): string[] {
  parseMonth(fromMonth);
  parseMonth(toMonth);
  const result: string[] = [];
  let cursor = fromMonth;
  let guard = 0;
  while (cursor <= toMonth && guard < 1200) {
    result.push(cursor);
    cursor = addMonthsToMonth(cursor, 1);
    guard += 1;
  }
  return result;
}

export function retentionMonths(env: Record<string, string | undefined> = {}): number {
  return computeAnalysisRetention(new Date(), 'America/Mexico_City', env).months ||
    ANALYSIS_MONTHLY_RETENTION_MIN_MONTHS;
}
