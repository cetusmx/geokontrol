import { useCallback, useEffect, useState } from 'react';
import { getTodayInTimezone, type UnitJourney } from '@geokontrol/core';
import { api, formatApiError } from '../../lib/api.js';
import { APP_TIMEZONE } from '../../lib/datetime.js';

export function useJornada({
  selectedUnit,
  onFitRequest,
}: {
  selectedUnit: { unitId: string; code: string } | null;
  onFitRequest: () => void;
}) {
  /**
   * El día consultado arranca en hoy, en la zona de la empresa. El mismo valor
   * acota el selector: una fecha futura no tiene jornada que leer. Se recalcula
   * al volver a la pestaña y al elegir fecha, para que una pantalla abierta toda
   * la noche pueda seleccionar el día que empieza.
   */
  const [todayDate, setTodayDate] = useState(() => getTodayInTimezone(APP_TIMEZONE));
  const refreshToday = useCallback(() => {
    const today = getTodayInTimezone(APP_TIMEZONE);
    setTodayDate((previous) => (previous === today ? previous : today));
  }, []);
  const [journeyDate, setJourneyDate] = useState(() => todayDate);
  const [journey, setJourney] = useState<UnitJourney | null>(null);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  /**
   * Se incrementa cuando el flujo cambia el estado de un viaje de la unidad
   * seleccionada: el estado no viaja en la jornada y, sin releerla, el panel
   * seguiría diciendo «en curso» después del cierre.
   */
  const [journeyVersion, setJourneyVersion] = useState(0);

  // Tras la medianoche la fecha de hoy cambia: al volver a la pestaña se
  // recalcula, así el selector puede ofrecer el día en curso.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => {
      if (!document.hidden) refreshToday();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [refreshToday]);

  useEffect(() => {
    if (!selectedUnit) {
      setJourney(null);
      setJourneyError(null);
      setJourneyLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    // La jornada anterior es de otra fecha u otra unidad: se deja de mostrar
    // mientras llega la nueva, en vez de rotularla con el día equivocado.
    setJourney(null);
    setJourneyLoading(true);
    setJourneyError(null);
    api
      .getUnitJourney(selectedUnit.unitId, { date: journeyDate }, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setJourney(result);
        setJourneyLoading(false);
        // El encuadre se pide cuando la trayectoria ya existe: pedirlo al
        // seleccionar, sin datos, dejaba fuera del marco a una unidad que no
        // tiene ruta planeada y solo aporta trazo.
        if (result.points.length > 1) onFitRequest();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setJourney(null);
        setJourneyError(formatApiError(error, 'No se pudo abrir la jornada de la unidad.'));
        setJourneyLoading(false);
      });
    return () => controller.abort();
  }, [selectedUnit, journeyDate, journeyVersion, onFitRequest]);

  const bumpJourneyVersion = useCallback(() => {
    setJourneyVersion((value) => value + 1);
  }, []);

  const changeJourneyDate = useCallback(
    (nextDate: string) => {
      // El día de hoy puede haber cambiado con la pantalla abierta: la
      // comparación usa el reloj del momento.
      const today = getTodayInTimezone(APP_TIMEZONE);
      refreshToday();
      // Un campo vacío o una fecha futura no son un día
      // consultable: se conserva la última fecha válida en vez
      // de pedir una jornada que no existe.
      if (nextDate === '' || nextDate > today) return;
      setJourneyDate(nextDate);
      onFitRequest();
    },
    [refreshToday, onFitRequest],
  );

  return {
    todayDate,
    journeyDate,
    journey,
    journeyLoading,
    journeyError,
    bumpJourneyVersion,
    changeJourneyDate,
  };
}
