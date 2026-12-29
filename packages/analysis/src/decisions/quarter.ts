import { addMonthsToMonth, parseMonth } from '../monthly/calendar.js';

export function quarterOfMonth(month: string): { year: number; quarter: number } {
  const { year, month: monthNumber } = parseMonth(month);
  return { year, quarter: Math.floor((monthNumber - 1) / 3) + 1 };
}

export function quarterBounds(
  year: number,
  quarter: number,
): { startMonth: string; endMonthExclusive: string; period: string } {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new RangeError(`Año de trimestre inválido: ${year}`);
  }
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) {
    throw new RangeError(`Trimestre inválido: ${quarter}`);
  }
  const firstMonth = (quarter - 1) * 3 + 1;
  const startMonth = `${String(year).padStart(4, '0')}-${String(firstMonth).padStart(2, '0')}`;
  return {
    startMonth,
    endMonthExclusive: addMonthsToMonth(startMonth, 3),
    period: `${String(year).padStart(4, '0')}-Q${quarter}`,
  };
}
