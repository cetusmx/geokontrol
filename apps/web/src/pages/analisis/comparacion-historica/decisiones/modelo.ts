import {
  DECISION_METRICS,
  DECISION_SCOPES,
  isValidDecisionPeriod,
  type DecisionMetric,
  type DecisionScope,
  type FuelUnitOption,
} from '@geokontrol/core';

export interface FormFields {
  title: string;
  metric: string;
  scope: string;
  unitId: string;
  effectPeriod: string;
}

export const EMPTY_FIELDS: FormFields = {
  title: '',
  metric: '',
  scope: '',
  unitId: '',
  effectPeriod: '',
};

export function unitLabel(unit: FuelUnitOption): string {
  return `${unit.code}${unit.plate ? ` · ${unit.plate}` : ''}${unit.isActive ? '' : ' · inactiva'}`;
}

export function validateForm(fields: FormFields): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!fields.title.trim()) {
    errors.title = 'Captura el título o descripción de la decisión.';
  } else if (fields.title.trim().length > 500) {
    errors.title = 'El título no puede exceder 500 caracteres.';
  }
  if (!DECISION_METRICS.includes(fields.metric as DecisionMetric)) {
    errors.metric = 'Selecciona una métrica de la matriz.';
  }
  if (!DECISION_SCOPES.includes(fields.scope as DecisionScope)) {
    errors.scope = 'Selecciona el alcance de la decisión.';
  }
  if (fields.scope === 'unidad' && !fields.unitId) {
    errors.unitId = 'Selecciona la unidad del alcance.';
  }
  if (!fields.effectPeriod.trim()) {
    errors.effectPeriod = 'Indica el periodo de efecto.';
  } else if (!isValidDecisionPeriod(fields.effectPeriod.trim())) {
    errors.effectPeriod = 'El periodo de efecto no es válido.';
  }
  return errors;
}
