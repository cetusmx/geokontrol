import {
  AppError,
  ERROR_CODES,
  type CatalogUnit,
} from '@geokontrol/core';
import type { JourneyDb } from './compartido.js';

export interface UnitRow {
  id: string;
  code: string;
  plate: string | null;
  is_active: boolean;
}

export async function loadUnit(
  db: JourneyDb,
  unitId: string,
): Promise<CatalogUnit> {
  const unitRes = await db.query<UnitRow>(
    `SELECT id, code, plate, is_active
       FROM units
      WHERE id = $1`,
    [unitId],
  );
  const unitRow = unitRes.rows[0];
  // Una unidad dada de baja conserva su historia y la jornada se sigue sirviendo
  // (`E05-REQ-40`): el 404 es solo para la unidad que no existe, no para la que
  // ya no opera. El catálogo viaja con `isActive: false` y la pantalla lo dice.
  if (!unitRow) {
    throw new AppError(404, ERROR_CODES.TELEMETRY_UNIT_UNKNOWN, 'Unidad no encontrada.');
  }

  return {
    id: unitRow.id,
    code: unitRow.code,
    plate: unitRow.plate,
    isActive: unitRow.is_active,
  };
}
