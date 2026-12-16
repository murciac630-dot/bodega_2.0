import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { getColRef, getDocRef } from '../firebase';
import {
  DEFAULT_DISPATCHER_HOURLY_RATE,
  DISPATCHER_SHIFT_TYPE,
  evaluateDispatcherShift,
  findScheduledShiftForDate,
  formatCOP,
  formatFirestoreError,
  getBogotaDateKey
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

export function useDispatcherShift({
  user,
  activeOperator,
  isDespachador,
  shifts = [],
  schedules = [],
  config,
  showToast
}) {
  const [shiftBusy, setShiftBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hourlyRate = useMemo(() => {
    const raw = Number(config?.tarifaHoraDespachador);
    return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_DISPATCHER_HOURLY_RATE;
  }, [config?.tarifaHoraDespachador]);

  const activeShift = useMemo(() => {
    if (!isDespachador || !activeOperator) return null;
    return (
      shifts.find(
        (s) =>
          s.domiciliarioId === activeOperator.id &&
          s.tipoTurno === DISPATCHER_SHIFT_TYPE &&
          s.estado === 'ACTIVO'
      ) || null
    );
  }, [shifts, isDespachador, activeOperator]);

  useEffect(() => {
    if (!isDespachador) return undefined;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, [isDespachador, activeShift?.id]);

  const todaySchedule = useMemo(() => {
    if (!isDespachador || !activeOperator) return null;
    return findScheduledShiftForDate({
      schedules,
      uid: activeOperator.id,
      inicioAt: new Date(nowMs).toISOString()
    });
  }, [isDespachador, activeOperator, schedules, nowMs]);

  const activeEvaluation = useMemo(() => {
    if (!activeShift) return null;
    return evaluateDispatcherShift({
      shift: activeShift,
      schedules,
      hourlyRate,
      nowDate: new Date(nowMs)
    });
  }, [activeShift, schedules, hourlyRate, nowMs]);

  const startShift = useCallback(async () => {
    if (!user?.uid || !activeOperator || !isDespachador) return false;
    if (activeShift) {
      showToast('Ya tienes un turno de despachador activo', 'warning');
      return false;
    }

    setShiftBusy(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const matchedSchedule = findScheduledShiftForDate({
        schedules,
        uid: user.uid,
        inicioAt: nowIso
      });
      const fechaClave = matchedSchedule?.fechaClave || getBogotaDateKey(now);
      const horarioProgramado = matchedSchedule?.rawValue || '';

      const shiftRef = doc(getColRef('shifts'));
      await setDoc(shiftRef, {
        domiciliarioId: user.uid,
        domiciliarioNombre: activeOperator.nombre,
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        valorTurno: 0,
        tarifaHora: hourlyRate,
        horarioProgramado,
        estado: 'ACTIVO',
        inicioAt: nowIso,
        finAt: null,
        liquidacionId: null,
        fechaClave
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'TURNO_INICIADO',
        categoria: 'TURNOS',
        descripcion: horarioProgramado
          ? `Inicio de turno despachador (Malla: ${horarioProgramado} · ${formatCOP(hourlyRate)}/h)`
          : `Inicio de turno despachador (Sin horario en malla · ${formatCOP(hourlyRate)}/h)`,
        referenciaId: shiftRef.id,
        config
      });

      if (matchedSchedule?.parsed) {
        showToast(`Turno iniciado · Horario programado: ${horarioProgramado}`);
      } else {
        showToast(
          'Turno iniciado. Aviso: hoy no tienes horario programado en la Malla de Turnos.',
          'warning'
        );
      }
      return true;
    } catch (err) {
      console.error('Error iniciando turno de despachador:', err);
      showToast(formatFirestoreError(err, 'No se pudo iniciar el turno'), 'error');
      return false;
    } finally {
      setShiftBusy(false);
    }
  }, [user, activeOperator, isDespachador, activeShift, schedules, hourlyRate, config, showToast]);

  const endShift = useCallback(async () => {
    if (!user?.uid || !activeOperator || !isDespachador || !activeShift) return false;

    setShiftBusy(true);
    try {
      const finIso = new Date().toISOString();
      await updateDoc(getDocRef('shifts', activeShift.id), {
        estado: 'FINALIZADO',
        finAt: finIso
      });

      const summary = evaluateDispatcherShift({
        shift: { ...activeShift, estado: 'FINALIZADO', finAt: finIso },
        schedules,
        hourlyRate
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'TURNO_FINALIZADO',
        categoria: 'TURNOS',
        descripcion: `Fin de turno despachador · ${summary.horasPagables.toFixed(2)}h pagables (${formatCOP(summary.valorCalculado)}) · ${summary.cumplimiento}`,
        referenciaId: activeShift.id,
        config
      });

      if (summary.cumplimiento === 'CUMPLIDO') {
        showToast(
          `Turno finalizado · Horario cumplido (${summary.horasPagables.toFixed(2)} h · ${formatCOP(summary.valorCalculado)})`
        );
      } else if (summary.cumplimiento === 'INCOMPLETO') {
        showToast(
          `Turno finalizado (${summary.horasPagables.toFixed(2)} h pagables de ${summary.horasProgramadas.toFixed(2)} h · ${formatCOP(summary.valorCalculado)})`,
          'warning'
        );
      } else {
        showToast(
          `Turno finalizado (${summary.horasTrabajadas.toFixed(2)} h registradas · Sin horario en malla)`,
          'warning'
        );
      }
      return true;
    } catch (err) {
      console.error('Error finalizando turno de despachador:', err);
      showToast(formatFirestoreError(err, 'No se pudo finalizar el turno'), 'error');
      return false;
    } finally {
      setShiftBusy(false);
    }
  }, [user, activeOperator, isDespachador, activeShift, schedules, hourlyRate, config, showToast]);

  return {
    activeShift,
    activeEvaluation,
    todaySchedule,
    hourlyRate,
    shiftBusy,
    nowMs,
    startShift,
    endShift
  };
}
