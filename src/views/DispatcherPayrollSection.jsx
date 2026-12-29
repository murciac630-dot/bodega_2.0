import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  HandCoins,
  Plus,
  Power,
  ShieldAlert,
  Trash2,
  Wallet
} from 'lucide-react';
import { doc } from 'firebase/firestore';
import PayrollCompliancePanel from '../components/PayrollCompliancePanel';
import { ConfirmModal, KpiCard, Modal } from '../components/ui';
import { addDoc, db, deleteDoc, getColRef, getDocRef, runTransaction, updateDoc } from '../firebase';
import {
  DEFAULT_DISPATCHER_HOURLY_RATE,
  DISPATCHER_SHIFT_TYPE,
  addDaysToDateKey,
  buildCsvContent,
  calculateDispatcherSettlement,
  computePayrollAdvanceDeduction,
  evaluateDispatcherShift,
  findScheduledShiftForDate,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatShiftDateWithWeekday,
  getBogotaDateKey,
  getPayrollAdvancePendingBalance,
  getPendingPayrollAdvances,
  isIsoInDateRange,
  nextConsecutivo,
  staffHasRole
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const formatTimeOnlyBogota = (isoString) => {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(d);
};

const minutesToTimeInput = (totalMinutes) => {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const buildManualShiftTimestamps = (dateKey, startTime, endTime) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return null;
  if (!/^\d{2}:\d{2}$/.test(String(startTime || '')) || !/^\d{2}:\d{2}$/.test(String(endTime || ''))) {
    return null;
  }
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  const endDateKey = endMin <= startMin ? addDaysToDateKey(dateKey, 1) : dateKey;
  const inicioDate = new Date(`${dateKey}T${startTime}:00-05:00`);
  const finDate = new Date(`${endDateKey}T${endTime}:00-05:00`);
  if (Number.isNaN(inicioDate.getTime()) || Number.isNaN(finDate.getTime()) || finDate <= inicioDate) {
    return null;
  }
  return {
    inicioAt: inicioDate.toISOString(),
    finAt: finDate.toISOString()
  };
};

const COMPLIANCE_META = {
  CUMPLIDO: {
    label: 'Cumplido',
    className: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
  },
  INCOMPLETO: {
    label: 'Incompleto',
    className: 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
  },
  SIN_MALLA: {
    label: 'Sin malla',
    className: 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
  },
  EN_CURSO: {
    label: 'En curso',
    className: 'bg-purple-500/20 text-purple-200 border border-purple-500/35'
  }
};

export default function DispatcherPayrollSection({
  staff = [],
  shifts = [],
  settlements = [],
  movements = [],
  schedules = [],
  config,
  activeOperator,
  showToast,
  onOpenAdvanceModal,
  onRequestDeleteAdvance,
  fromDate = '',
  toDate = '',
  filterEmployeeId = '',
  onQuickCloseShiftToSchedule
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [manualModalDispatcher, setManualModalDispatcher] = useState(null);
  const [manualDate, setManualDate] = useState(() => getBogotaDateKey());
  const [manualStartTime, setManualStartTime] = useState('22:00');
  const [manualEndTime, setManualEndTime] = useState('06:00');
  const [manualHourlyRate, setManualHourlyRate] = useState('');

  const [settleDispatcherId, setSettleDispatcherId] = useState(null);
  const [settleMethod, setSettleMethod] = useState('Efectivo');
  const [settleNotes, setSettleNotes] = useState('');
  const [applyAdvances, setApplyAdvances] = useState(true);
  const [confirmEndShift, setConfirmEndShift] = useState(null);
  const [confirmDeleteShift, setConfirmDeleteShift] = useState(null);
  const [busy, setBusy] = useState(false);

  const hourlyRate = useMemo(() => {
    const raw = Number(config?.tarifaHoraDespachador);
    return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_DISPATCHER_HOURLY_RATE;
  }, [config?.tarifaHoraDespachador]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const dispatchers = useMemo(
    () =>
      staff
        .filter((member) => staffHasRole(member, 'Despachador') && member.uid === member.id)
        .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')),
    [staff]
  );

  const visibleDispatchers = useMemo(
    () => (filterEmployeeId ? dispatchers.filter((d) => d.id === filterEmployeeId) : dispatchers),
    [dispatchers, filterEmployeeId]
  );

  const hasDateFilter = Boolean(fromDate || toDate);

  const dispatcherSettlements = useMemo(
    () => settlements.filter((s) => s.tipoLiquidacion === 'DESPACHADOR'),
    [settlements]
  );

  const filteredDispatcherSettlements = useMemo(
    () =>
      dispatcherSettlements.filter((s) => {
        if (filterEmployeeId && s.domiciliarioId !== filterEmployeeId) return false;
        if (!isIsoInDateRange(s.fecha, fromDate, toDate)) return false;
        return true;
      }),
    [dispatcherSettlements, filterEmployeeId, fromDate, toDate]
  );

  const dispatcherSummaries = useMemo(() => {
    const nowDate = new Date(nowMs);
    return dispatchers.map((dispatcher) => {
      const calc = calculateDispatcherSettlement({
        shifts,
        schedules,
        dispatcherId: dispatcher.id,
        hourlyRate,
        nowDate
      });
      const pendingAdvances = getPendingPayrollAdvances({
        movements,
        employeeId: dispatcher.id,
        rolNomina: 'DESPACHADOR'
      });
      const advanceCalc = computePayrollAdvanceDeduction({
        grossAmount: calc.totalPagar,
        pendingAdvances
      });
      return {
        dispatcher,
        activeEval: calc.activeShifts[0] || null,
        pendingAdvances,
        totalAdelantosPendientes: advanceCalc.totalPendingAdvances,
        adelantosAplicables: advanceCalc.appliedTotal,
        netoPagar: advanceCalc.netToPay,
        saldoAdelantoRestante: advanceCalc.remainingCarryOver,
        ...calc
      };
    });
  }, [dispatchers, shifts, schedules, movements, hourlyRate, nowMs]);

  const settleDispatcherData = useMemo(
    () => dispatcherSummaries.find((s) => s.dispatcher.id === settleDispatcherId) || null,
    [dispatcherSummaries, settleDispatcherId]
  );

  const totals = useMemo(() => {
    let totalPendientePagar = 0;
    let totalBrutoPendiente = 0;
    let totalAdelantosPendientes = 0;
    let totalHorasPagables = 0;
    let totalHorasProgramadas = 0;
    let totalHorasTrabajadas = 0;
    let totalCumplidos = 0;
    let totalIncompletos = 0;
    let totalSinMalla = 0;
    let totalEnCurso = 0;
    for (const item of dispatcherSummaries) {
      totalBrutoPendiente += item.totalPagar;
      totalAdelantosPendientes += item.totalAdelantosPendientes;
      totalPendientePagar += item.netoPagar;
      totalHorasPagables += item.totalHorasPagables;
      totalHorasProgramadas += item.totalHorasProgramadas;
      totalHorasTrabajadas += item.totalHorasTrabajadas;
      totalCumplidos += item.cumplidosCount;
      totalIncompletos += item.incompletosCount;
      totalSinMalla += item.sinMallaCount;
      totalEnCurso += item.enCursoCount;
    }
    const totalLiquidadoHistorico = filteredDispatcherSettlements.reduce(
      (sum, s) => sum + (Number(s.totalPagar) || 0) + (Number(s.totalAdelantos) || 0),
      0
    );
    return {
      totalPendientePagar,
      totalBrutoPendiente,
      totalAdelantosPendientes,
      totalHorasPagables: Math.round(totalHorasPagables * 100) / 100,
      totalHorasProgramadas: Math.round(totalHorasProgramadas * 100) / 100,
      totalHorasTrabajadas: Math.round(totalHorasTrabajadas * 100) / 100,
      totalCumplidos,
      totalIncompletos,
      totalSinMalla,
      totalEnCurso,
      totalLiquidadoHistorico
    };
  }, [dispatcherSummaries, filteredDispatcherSettlements]);

  const visibleDispatcherSummaries = useMemo(
    () =>
      filterEmployeeId
        ? dispatcherSummaries.filter((s) => s.dispatcher.id === filterEmployeeId)
        : dispatcherSummaries,
    [dispatcherSummaries, filterEmployeeId]
  );

  const applyScheduleDefaultsForManual = (dispatcher, dateKey) => {
    const match = findScheduledShiftForDate({
      schedules,
      uid: dispatcher.id,
      fechaClave: dateKey
    });
    if (match?.parsed) {
      setManualStartTime(minutesToTimeInput(match.parsed.startMinutes));
      setManualEndTime(minutesToTimeInput(match.parsed.endMinutes));
    } else {
      setManualStartTime('22:00');
      setManualEndTime('06:00');
    }
  };

  const openManualShiftModal = (dispatcher) => {
    const today = getBogotaDateKey();
    setManualModalDispatcher(dispatcher);
    setManualDate(today);
    setManualHourlyRate(String(hourlyRate));
    applyScheduleDefaultsForManual(dispatcher, today);
  };

  const handleManualDateChange = (nextDate) => {
    setManualDate(nextDate);
    if (manualModalDispatcher && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      applyScheduleDefaultsForManual(manualModalDispatcher, nextDate);
    }
  };

  const manualPreview = useMemo(() => {
    if (!manualModalDispatcher) return null;
    const range = buildManualShiftTimestamps(manualDate, manualStartTime, manualEndTime);
    if (!range) return null;
    const rate = Math.max(0, Math.round(Number(manualHourlyRate) || 0));
    return evaluateDispatcherShift({
      shift: {
        domiciliarioId: manualModalDispatcher.id,
        domiciliarioNombre: manualModalDispatcher.nombre,
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: rate,
        inicioAt: range.inicioAt,
        finAt: range.finAt,
        fechaClave: manualDate
      },
      schedules,
      hourlyRate: rate
    });
  }, [manualModalDispatcher, manualDate, manualStartTime, manualEndTime, manualHourlyRate, schedules]);

  const handleCreateManualShift = async (event) => {
    event.preventDefault();
    if (!manualModalDispatcher) return;
    const range = buildManualShiftTimestamps(manualDate, manualStartTime, manualEndTime);
    if (!range) {
      return showToast('Revisa la fecha y las horas de inicio y fin del turno', 'warning');
    }
    const rate = Math.max(0, Math.round(Number(manualHourlyRate) || 0));
    const evalResult = evaluateDispatcherShift({
      shift: {
        domiciliarioId: manualModalDispatcher.id,
        domiciliarioNombre: manualModalDispatcher.nombre,
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: rate,
        inicioAt: range.inicioAt,
        finAt: range.finAt,
        fechaClave: manualDate
      },
      schedules,
      hourlyRate: rate
    });

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const shiftRef = await addDoc(getColRef('shifts'), {
        domiciliarioId: manualModalDispatcher.id,
        domiciliarioNombre: manualModalDispatcher.nombre,
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        valorTurno: evalResult.valorCalculado,
        tarifaHora: rate,
        horarioProgramado: evalResult.horarioProgramado,
        estado: 'FINALIZADO',
        inicioAt: range.inicioAt,
        finAt: range.finAt,
        fechaClave: manualDate,
        liquidacionId: null,
        manual: true,
        registradoPor: activeOperator.nombre
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'TURNO_MANUAL',
        categoria: 'NOMINA',
        descripcion: `Turno despachador manual para ${manualModalDispatcher.nombre} (${manualDate} · ${manualStartTime}-${manualEndTime} · ${evalResult.horasPagables.toFixed(2)}h · ${formatCOP(evalResult.valorCalculado)})`,
        referenciaId: shiftRef.id,
        config,
        fecha: nowIso
      });
      setManualModalDispatcher(null);
      showToast(`Turno de despachador registrado para ${manualModalDispatcher.nombre}`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible registrar el turno'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEndDispatcherShift = async () => {
    if (!confirmEndShift) return;
    const shift = confirmEndShift;
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(getDocRef('shifts', shift.id), {
        estado: 'FINALIZADO',
        finAt: nowIso,
        finalizadoPorAdmin: true,
        finalizadoPor: activeOperator.nombre
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'FIN_TURNO_ADMIN',
        categoria: 'NOMINA',
        descripcion: `Turno de despachador ${shift.domiciliarioNombre} finalizado manualmente por administrador`,
        referenciaId: shift.id,
        config,
        fecha: nowIso
      });
      setConfirmEndShift(null);
      showToast(`Turno de ${shift.domiciliarioNombre} finalizado`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible finalizar el turno'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteShift = async () => {
    if (!confirmDeleteShift) return;
    const targetShift = confirmDeleteShift;
    setBusy(true);
    try {
      await deleteDoc(getDocRef('shifts', targetShift.id));
      logSystemActivity({
        operator: activeOperator,
        accion: 'TURNO_ELIMINADO',
        categoria: 'NOMINA',
        descripcion: `Turno de despachador eliminado de ${targetShift.domiciliarioNombre || ''} (${targetShift.fechaClave || ''})`,
        referenciaId: targetShift.id,
        config
      });
      setConfirmDeleteShift(null);
      showToast('Turno eliminado', 'warning');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible eliminar el turno'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openSettlementModal = (summary) => {
    setSettleDispatcherId(summary.dispatcher.id);
    setSettleMethod('Efectivo');
    setSettleNotes('');
    setApplyAdvances(true);
  };

  const handleConfirmSettlement = async () => {
    if (!settleDispatcherData) return;
    const {
      dispatcher,
      settleableShifts,
      pendingAdvances = [],
      totalHorasTrabajadas,
      totalHorasProgramadas,
      totalHorasPagables,
      totalPagar: grossTotalPagar,
      cumplidosCount,
      incompletosCount,
      sinMallaCount
    } = settleDispatcherData;

    if (settleableShifts.length === 0) {
      return showToast('No hay turnos finalizados pendientes por liquidar', 'warning');
    }

    const advancesToCheck = applyAdvances ? pendingAdvances : [];
    if (2 + settleableShifts.length + advancesToCheck.length > 490) {
      return showToast(
        'Hay demasiados registros en una sola liquidación (>490).',
        'error'
      );
    }

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const cleanNotes = settleNotes.trim().slice(0, 500);
      const settlementRef = doc(getColRef('settlements'));
      const consecutivo = nextConsecutivo('DSP');
      let finalAppliedAdvances = 0;
      let finalNetToPay = grossTotalPagar;

      await runTransaction(db, async (tx) => {
        const shiftSnaps = [];
        for (const item of settleableShifts) {
          const ref = getDocRef('shifts', item.shift.id);
          shiftSnaps.push({ item, ref, snap: await tx.get(ref) });
        }

        const advanceSnaps = [];
        for (const adv of advancesToCheck) {
          const ref = getDocRef('movements', adv.id);
          advanceSnaps.push({ adv, ref, snap: await tx.get(ref) });
        }

        for (const { snap } of shiftSnaps) {
          if (!snap.exists()) {
            throw new Error('Uno de los turnos ya no existe. Recarga e intenta de nuevo.');
          }
          const liveShift = snap.data();
          if (liveShift.estado === 'LIQUIDADO' || liveShift.liquidacionId) {
            throw new Error(
              'Uno o más turnos ya fueron liquidados por otro administrador.'
            );
          }
          if (liveShift.estado === 'ACTIVO') {
            throw new Error('Hay un turno aún activo; finalízalo antes de liquidarlo.');
          }
        }

        const liveAdvances = [];
        const advRefById = new Map();
        for (const { adv, ref, snap } of advanceSnaps) {
          if (!snap.exists()) continue;
          const liveData = { id: adv.id, ...snap.data() };
          if (getPayrollAdvancePendingBalance(liveData) > 0) {
            liveAdvances.push(liveData);
            advRefById.set(adv.id, ref);
          }
        }

        const liveDeduction = computePayrollAdvanceDeduction({
          grossAmount: grossTotalPagar,
          pendingAdvances: liveAdvances
        });
        finalAppliedAdvances = liveDeduction.appliedTotal;
        finalNetToPay = liveDeduction.netToPay;

        const movRef = finalNetToPay > 0 ? doc(getColRef('movements')) : null;

        tx.set(settlementRef, {
          consecutivo,
          tipoLiquidacion: 'DESPACHADOR',
          domiciliarioId: dispatcher.id,
          domiciliarioNombre: dispatcher.nombre,
          shiftIds: settleableShifts.map((item) => item.shift.id),
          orderIds: [],
          excludedOrderIds: [],
          turnosCount: settleableShifts.length,
          cumplidosCount,
          incompletosCount,
          sinMallaCount,
          horasTrabajadas: totalHorasTrabajadas,
          horasProgramadas: totalHorasProgramadas,
          horasPagables: totalHorasPagables,
          tarifaHora: hourlyRate,
          totalTurnos: grossTotalPagar,
          entregasCount: 0,
          totalDomicilios: 0,
          totalAdelantos: finalAppliedAdvances,
          adelantoIds: liveDeduction.updates.map((u) => u.advance.id),
          totalPagar: finalNetToPay,
          medioPago: settleMethod,
          registradoEnCaja: Boolean(movRef),
          movimientoId: movRef?.id || null,
          notas: cleanNotes,
          fecha: nowIso,
          liquidadoPor: activeOperator.nombre
        });

        for (const { item, ref } of shiftSnaps) {
          tx.update(ref, {
            estado: 'LIQUIDADO',
            liquidacionId: settlementRef.id,
            valorTurno: item.valorCalculado,
            horasPagables: item.horasPagables,
            horasTrabajadas: item.horasTrabajadas,
            cumplimiento: item.cumplimiento
          });
        }

        for (const upd of liveDeduction.updates) {
          const advRef = advRefById.get(upd.advance.id);
          if (!advRef) continue;
          tx.update(advRef, {
            montoAplicado: upd.nextMontoAplicado,
            saldoPendienteAdelanto: upd.nextSaldoPendiente,
            ultimaLiquidacionId: settlementRef.id,
            ...(upd.fullySettled ? { liquidacionId: settlementRef.id } : {})
          });
        }

        if (movRef) {
          tx.set(movRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'GASTO_OPERATIVO',
            descripcion:
              finalAppliedAdvances > 0
                ? `[Nómina / Despachadores] Liquidación ${consecutivo} - ${dispatcher.nombre} (${totalHorasPagables.toFixed(2)} h · Bruto ${formatCOP(grossTotalPagar)} - Adelantos ${formatCOP(finalAppliedAdvances)})`
                : `[Nómina / Despachadores] Liquidación ${consecutivo} - ${dispatcher.nombre} (${totalHorasPagables.toFixed(2)} h · ${settleableShifts.length} turnos)`,
            observaciones: cleanNotes,
            monto: finalNetToPay,
            costoReposicion: 0,
            montoOperativo: -finalNetToPay,
            montoUtilidad: 0,
            medioPago: settleMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: settlementRef.id
          });
        }
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'LIQUIDACION_DESPACHADOR',
        categoria: 'NOMINA',
        descripcion:
          finalAppliedAdvances > 0
            ? `Liquidación despachador ${consecutivo} aplicada a ${dispatcher.nombre}: Neto ${formatCOP(finalNetToPay)} (Bruto ${formatCOP(grossTotalPagar)} - Adelantos ${formatCOP(finalAppliedAdvances)} · ${totalHorasPagables.toFixed(2)} h)`
            : `Liquidación despachador ${consecutivo} aplicada a ${dispatcher.nombre}: ${formatCOP(finalNetToPay)} (${totalHorasPagables.toFixed(2)} h pagables · ${settleableShifts.length} turnos)`,
        referenciaId: settlementRef.id,
        referenciaCodigo: consecutivo,
        config,
        fecha: nowIso
      });
      setSettleDispatcherId(null);
      showToast(
        finalAppliedAdvances > 0
          ? `Liquidación ${consecutivo} aplicada (${formatCOP(finalAppliedAdvances)} descontados en adelantos · Neto ${formatCOP(finalNetToPay)})`
          : `Liquidación ${consecutivo} aplicada a ${dispatcher.nombre}`
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al liquidar despachador'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Consecutivo',
      'Fecha',
      'Despachador',
      'Turnos',
      'Cumplidos',
      'Incompletos',
      'Sin Malla',
      'Horas Trabajadas',
      'Horas Programadas',
      'Horas Pagables',
      'Tarifa Hora',
      'Subtotal Bruto',
      'Adelantos Descontados',
      'Neto Pagado',
      'Medio Pago',
      'Notas',
      'Liquidado Por'
    ];
    const rows = filteredDispatcherSettlements.map((s) => [
      s.consecutivo || s.id,
      formatDateTime(s.fecha),
      s.domiciliarioNombre || '',
      s.turnosCount || (s.shiftIds || []).length || 0,
      s.cumplidosCount || 0,
      s.incompletosCount || 0,
      s.sinMallaCount || 0,
      s.horasTrabajadas ?? 0,
      s.horasProgramadas ?? 0,
      s.horasPagables ?? 0,
      s.tarifaHora ?? hourlyRate,
      s.totalTurnos ?? s.totalPagar ?? 0,
      s.totalAdelantos || 0,
      s.totalPagar || 0,
      s.medioPago || '',
      s.notas || '',
      s.liquidadoPor || ''
    ]);
    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'FERCO_FARMA_Liquidaciones_Despachadores.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Historial de despachadores descargado');
  };

  return (
    <div className="space-y-6">
      <div className="bg-purple-500/10 border border-purple-500/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-purple-100">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-orange-400 shrink-0" />
          <span>
            Valor hora vigente: <strong className="text-orange-300">{formatCOP(hourlyRate)}/h</strong> · Solo se liquidan las horas trabajadas <strong>dentro del horario programado en la Malla de Turnos</strong> (desde inicio hasta fin de turno).
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Neto Pendiente por Pagar"
          value={formatCOP(totals.totalPendientePagar)}
          subtitle={
            totals.totalAdelantosPendientes > 0
              ? `Bruto ${formatCOP(totals.totalBrutoPendiente)} · Adelantos -${formatCOP(totals.totalAdelantosPendientes)}`
              : `${totals.totalHorasPagables.toFixed(2)} h pagables · ${formatCOP(hourlyRate)}/h`
          }
          icon={Wallet}
          accent="orange"
        />
        <KpiCard
          title="Horas Pagables"
          value={`${totals.totalHorasPagables.toFixed(2)} h`}
          subtitle={`Programadas: ${totals.totalHorasProgramadas.toFixed(2)} h · Reales: ${totals.totalHorasTrabajadas.toFixed(2)} h`}
          icon={Clock}
          accent="purple"
        />
        <KpiCard
          title="Cumplimiento Malla"
          value={`${totals.totalCumplidos} cumplidos`}
          subtitle={`${totals.totalIncompletos} incompletos · ${totals.totalSinMalla} sin malla${totals.totalEnCurso > 0 ? ` · ${totals.totalEnCurso} en curso` : ''}`}
          icon={ShieldAlert}
          accent="indigo"
        />
        <KpiCard
          title={hasDateFilter ? 'Liquidado en Período' : 'Total Liquidado Histórico'}
          value={formatCOP(totals.totalLiquidadoHistorico)}
          subtitle={`${filteredDispatcherSettlements.length} liquidaciones${hasDateFilter ? ' en rango' : ' registradas'}`}
          icon={CheckCircle2}
          accent="emerald"
        />
      </div>

      <PayrollCompliancePanel
        role="DESPACHADOR"
        employees={visibleDispatchers}
        schedules={schedules}
        shifts={shifts}
        fromDate={fromDate}
        toDate={toDate}
        config={config}
        onQuickCloseShiftToSchedule={onQuickCloseShiftToSchedule}
        busy={busy}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {visibleDispatcherSummaries.length === 0 ? (
          <div className="lg:col-span-2 bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-400">
            No hay usuarios con rol Despachador para este filtro.
          </div>
        ) : (
          visibleDispatcherSummaries.map((summary) => {
            const {
              dispatcher,
              activeEval,
              pendingAdvances,
              totalAdelantosPendientes,
              netoPagar,
              saldoAdelantoRestante,
              evaluatedShifts,
              settleableShifts,
              totalHorasTrabajadas,
              totalHorasProgramadas,
              totalHorasPagables,
              totalPagar,
              cumplidosCount,
              incompletosCount,
              sinMallaCount
            } = summary;

            return (
              <div
                key={dispatcher.id}
                className="bg-[#0f1229] rounded-2xl border border-purple-500/25 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-purple-500/15 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-extrabold text-white">{dispatcher.nombre}</h3>
                      {dispatcher.activo === false && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          Desactivado
                        </span>
                      )}
                    </div>
                    {activeEval ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          Turno activo · {activeEval.horasTrabajadas.toFixed(2)} h
                          {activeEval.horarioProgramado ? ` (Malla: ${activeEval.horarioProgramado})` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmEndShift(activeEval.shift)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 transition"
                        >
                          <Power className="w-3 h-3" /> Finalizar turno
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 mt-1">Sin turno activo actualmente</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-400 uppercase font-semibold">
                      {totalAdelantosPendientes > 0 ? 'Neto a Liquidar' : 'Total a Liquidar'}
                    </p>
                    <p className="text-2xl font-black text-orange-400">
                      {formatCOP(totalAdelantosPendientes > 0 ? netoPagar : totalPagar)}
                    </p>
                    {totalAdelantosPendientes > 0 && (
                      <p className="text-[11px] text-emerald-300 font-semibold">
                        Bruto {formatCOP(totalPagar)} · Adelantos -{formatCOP(totalAdelantosPendientes)}
                      </p>
                    )}
                    {saldoAdelantoRestante > 0 && (
                      <p className="text-[10px] text-amber-300 font-bold">
                        Saldo adelanto a descontar: {formatCOP(saldoAdelantoRestante)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Turnos cerrados</p>
                    <p className="font-bold text-white mt-0.5">{settleableShifts.length}</p>
                    <p className="text-[10px] text-emerald-300">{cumplidosCount} cumplidos</p>
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Horas pagables</p>
                    <p className="font-bold text-purple-300 mt-0.5">{totalHorasPagables.toFixed(2)} h</p>
                    <p className="text-[10px] text-slate-500">de {totalHorasProgramadas.toFixed(2)} h malla</p>
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Horas reales</p>
                    <p className="font-bold text-white mt-0.5">{totalHorasTrabajadas.toFixed(2)} h</p>
                    <p className="text-[10px] text-slate-500">Inicio → Fin</p>
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Novedades</p>
                    <p className="font-bold text-amber-300 mt-0.5">
                      {incompletosCount + sinMallaCount}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {incompletosCount} inc. · {sinMallaCount} s/malla
                    </p>
                  </div>
                </div>

                {evaluatedShifts.length > 0 ? (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase">
                      Turnos registrados sin liquidar ({evaluatedShifts.length})
                    </p>
                    {evaluatedShifts.map((item) => {
                      const { shift } = item;
                      const dateInfo = formatShiftDateWithWeekday(shift);
                      const badge = COMPLIANCE_META[item.cumplimiento] || COMPLIANCE_META.SIN_MALLA;
                      return (
                        <div
                          key={shift.id}
                          className="bg-[#161a38]/75 border border-purple-500/15 px-3 py-2.5 rounded-xl text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="font-bold text-white">{dateInfo.label}</span>
                              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${badge.className}`}>
                                {badge.label}
                              </span>
                              {shift.manual && (
                                <span className="text-[10px] text-purple-300">(Manual)</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-extrabold text-orange-300">
                                {item.isActive ? 'En curso' : formatCOP(item.valorCalculado)}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteShift(shift)}
                                title="Eliminar turno"
                                className="text-rose-400 hover:text-rose-300 disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300">
                            <span>
                              Malla:{' '}
                              <strong className={item.horarioProgramado ? 'text-purple-200' : 'text-rose-300'}>
                                {item.horarioProgramado || 'Sin turno programado'}
                              </strong>
                            </span>
                            <span>
                              Real:{' '}
                              <strong className="text-white">
                                {formatTimeOnlyBogota(shift.inicioAt)} →{' '}
                                {item.isActive ? 'Activo' : formatTimeOnlyBogota(shift.finAt)}
                              </strong>
                            </span>
                            <span>
                              Pagables:{' '}
                              <strong className="text-emerald-300">
                                {item.horasPagables.toFixed(2)} h
                              </strong>
                              {item.horasProgramadas > 0 && (
                                <span className="text-slate-400"> / {item.horasProgramadas.toFixed(2)} h</span>
                              )}
                            </span>
                            <span className="text-slate-400">({formatCOP(item.tarifaHora)}/h)</span>
                          </div>
                          {(item.minutosTarde > 1 || item.minutosSalidaAnticipada > 1 || item.minutosFueraHorario > 1) && (
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-amber-300">
                              {item.minutosTarde > 1 && <span>• Llegada +{item.minutosTarde} min tarde</span>}
                              {item.minutosSalidaAnticipada > 1 && (
                                <span>• Salida {item.minutosSalidaAnticipada} min antes</span>
                              )}
                              {item.minutosFueraHorario > 1 && (
                                <span className="text-slate-400">
                                  • {item.minutosFueraHorario} min fuera de franja (no pagables)
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 bg-[#161a38]/40 rounded-xl p-3 text-center">
                    Sin turnos de despachador pendientes por liquidar.
                  </p>
                )}

                {pendingAdvances.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1 bg-emerald-500/5 border border-emerald-500/25 rounded-xl p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold text-emerald-300 uppercase">
                        Abonos / Adelantos sin descontar ({pendingAdvances.length})
                      </p>
                      <span className="text-[11px] font-black text-emerald-300">
                        -{formatCOP(totalAdelantosPendientes)}
                      </span>
                    </div>
                    {pendingAdvances.map((adv) => {
                      const pendingVal = getPayrollAdvancePendingBalance(adv);
                      const appliedVal = Math.max(0, Math.round(Number(adv.montoAplicado) || 0));
                      return (
                        <div
                          key={adv.id}
                          className="flex items-center justify-between gap-2 bg-[#161a38]/70 px-3 py-1.5 rounded-lg text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-emerald-300 font-bold">
                                {adv.consecutivo || 'ADN'}
                              </span>
                              <span className="text-slate-300">{formatDateTime(adv.fecha)}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300">
                                {adv.medioPago || 'Efectivo'}
                              </span>
                            </div>
                            {adv.observaciones && (
                              <p className="text-[11px] text-slate-400 truncate">{adv.observaciones}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <span className="font-bold text-emerald-300">
                                -{formatCOP(pendingVal)}
                              </span>
                              {appliedVal > 0 && (
                                <p className="text-[10px] text-slate-400">
                                  de {formatCOP(adv.monto)}
                                </p>
                              )}
                            </div>
                            {appliedVal === 0 && onRequestDeleteAdvance && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onRequestDeleteAdvance(adv)}
                                title="Eliminar abono / adelanto"
                                className="text-rose-400 hover:text-rose-300 disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={settleableShifts.length === 0 || busy}
                    onClick={() => openSettlementModal(summary)}
                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-xs font-bold text-white transition"
                  >
                    {totalAdelantosPendientes > 0
                      ? `Liquidar Despachador (${totalHorasPagables.toFixed(2)} h · Neto ${formatCOP(netoPagar)})`
                      : `Liquidar Despachador (${totalHorasPagables.toFixed(2)} h · ${formatCOP(totalPagar)})`}
                  </button>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onOpenAdvanceModal?.(dispatcher.id, 'DESPACHADOR')}
                      className="py-2 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <HandCoins className="w-4 h-4" /> Abono / Adelanto
                    </button>
                    <button
                      type="button"
                      onClick={() => openManualShiftModal(dispatcher)}
                      className="py-2 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-xs font-bold text-purple-200 inline-flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" /> Registrar Turno Manual
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white">
            Historial de Liquidaciones · Despachadores ({filteredDispatcherSettlements.length}
            {hasDateFilter || filterEmployeeId ? ` de ${dispatcherSettlements.length}` : ''})
          </h3>
          {filteredDispatcherSettlements.length > 0 && (
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/25 text-xs font-bold text-white hover:border-orange-400/50"
            >
              <Download className="w-3.5 h-3.5 text-orange-400" /> Exportar CSV
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#161a38] text-slate-400 uppercase border-b border-purple-500/20">
              <tr>
                <th className="p-3">Consecutivo / Fecha</th>
                <th className="p-3">Despachador</th>
                <th className="p-3">Turnos / Cumplimiento</th>
                <th className="p-3">Horas Pagables</th>
                <th className="p-3">Total Pagado</th>
                <th className="p-3">Medio / Caja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-500/10">
              {filteredDispatcherSettlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    {hasDateFilter || filterEmployeeId
                      ? 'No hay liquidaciones para el filtro seleccionado.'
                      : 'Aún no hay liquidaciones de despachadores registradas.'}
                  </td>
                </tr>
              ) : (
                filteredDispatcherSettlements.map((s) => (
                  <tr key={s.id} className="hover:bg-[#161a38]/50">
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-purple-300">
                          {s.consecutivo || s.id}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-500/30">
                          Por horas
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">{formatDateTime(s.fecha)}</span>
                    </td>
                    <td className="p-3 font-bold text-white">{s.domiciliarioNombre}</td>
                    <td className="p-3 text-slate-300">
                      {s.turnosCount || (s.shiftIds || []).length || 0} turnos{' '}
                      <span className="text-[11px] text-slate-400">
                        ({s.cumplidosCount || 0} OK · {s.incompletosCount || 0} inc.)
                      </span>
                    </td>
                    <td className="p-3 text-slate-200">
                      <span className="font-bold text-emerald-300">
                        {Number(s.horasPagables || 0).toFixed(2)} h
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {' '}
                        / {Number(s.horasProgramadas || 0).toFixed(2)} h · {formatCOP(s.tarifaHora || hourlyRate)}/h
                      </span>
                    </td>
                    <td className="p-3 font-black text-orange-400">
                      <div>{formatCOP(s.totalPagar)}</div>
                      {Number(s.totalAdelantos) > 0 && (
                        <span className="text-[10px] font-semibold text-emerald-300">
                          Adelantos: -{formatCOP(s.totalAdelantos)}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-slate-300">
                      {s.medioPago} · {s.registradoEnCaja ? 'En Caja' : Number(s.totalAdelantos) > 0 ? 'Cubierto con adelantos' : 'Solo registro'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={!!manualModalDispatcher}
        onClose={() => !busy && setManualModalDispatcher(null)}
        title={`Turno Manual Despachador · ${manualModalDispatcher?.nombre || ''}`}
      >
        <form onSubmit={handleCreateManualShift} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Fecha del Turno</label>
              <input
                type="date"
                value={manualDate}
                onChange={(e) => handleManualDateChange(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Valor Hora ($/h)</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="100"
                value={manualHourlyRate}
                onChange={(e) => setManualHourlyRate(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Hora Inicio</label>
              <input
                type="time"
                value={manualStartTime}
                onChange={(e) => setManualStartTime(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Hora Fin</label>
              <input
                type="time"
                value={manualEndTime}
                onChange={(e) => setManualEndTime(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>

          {manualPreview && (
            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Horario en Malla:</span>
                <strong className={manualPreview.horarioProgramado ? 'text-purple-200' : 'text-rose-300'}>
                  {manualPreview.horarioProgramado || 'Sin turno programado ese día'}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Horas trabajadas / pagables:</span>
                <strong className="text-white">
                  {manualPreview.horasTrabajadas.toFixed(2)} h →{' '}
                  <span className="text-emerald-300">{manualPreview.horasPagables.toFixed(2)} h</span>
                </strong>
              </div>
              <div className="flex items-center justify-between border-t border-purple-500/15 pt-1.5">
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded ${(COMPLIANCE_META[manualPreview.cumplimiento] || COMPLIANCE_META.SIN_MALLA).className}`}
                >
                  {(COMPLIANCE_META[manualPreview.cumplimiento] || COMPLIANCE_META.SIN_MALLA).label}
                </span>
                <span className="text-sm font-black text-orange-400">
                  {formatCOP(manualPreview.valorCalculado)}
                </span>
              </div>
              {manualPreview.cumplimiento === 'SIN_MALLA' && (
                <p className="text-[11px] text-rose-300 flex items-center gap-1 pt-0.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Sin horario en Malla de Turnos para esta fecha: el valor pagable será $0 hasta programarlo.
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {busy ? 'Guardando...' : 'Guardar Turno Despachador'}
          </button>
        </form>
      </Modal>

      <Modal
        isOpen={!!settleDispatcherData}
        onClose={() => !busy && setSettleDispatcherId(null)}
        title={`Liquidar Despachador · ${settleDispatcherData?.dispatcher?.nombre || ''}`}
      >
        {settleDispatcherData && (() => {
          const modalDeduction = applyAdvances
            ? computePayrollAdvanceDeduction({
                grossAmount: settleDispatcherData.totalPagar,
                pendingAdvances: settleDispatcherData.pendingAdvances
              })
            : {
                grossAmount: settleDispatcherData.totalPagar,
                totalPendingAdvances: settleDispatcherData.totalAdelantosPendientes,
                appliedTotal: 0,
                netToPay: settleDispatcherData.totalPagar,
                remainingCarryOver: settleDispatcherData.totalAdelantosPendientes
              };

          return (
            <div className="space-y-4">
              <div className="bg-[#161a38] rounded-xl p-4 border border-purple-500/25 text-xs space-y-1.5">
                <div className="flex justify-between text-slate-300">
                  <span>Turnos finalizados incluidos:</span>
                  <strong className="text-white">{settleDispatcherData.settleableShifts.length}</strong>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Cumplimiento malla:</span>
                  <span>
                    <strong className="text-emerald-300">{settleDispatcherData.cumplidosCount} cumplidos</strong>
                    {settleDispatcherData.incompletosCount > 0 && (
                      <span className="text-amber-300"> · {settleDispatcherData.incompletosCount} incompletos</span>
                    )}
                    {settleDispatcherData.sinMallaCount > 0 && (
                      <span className="text-rose-300"> · {settleDispatcherData.sinMallaCount} sin malla</span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Horas pagables (dentro de malla):</span>
                  <strong className="text-purple-200">
                    {settleDispatcherData.totalHorasPagables.toFixed(2)} h /{' '}
                    {settleDispatcherData.totalHorasProgramadas.toFixed(2)} h prog.
                  </strong>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Horas reales trabajadas:</span>
                  <span>{settleDispatcherData.totalHorasTrabajadas.toFixed(2)} h</span>
                </div>
                {settleDispatcherData.totalAdelantosPendientes > 0 && (
                  <>
                    <div className="flex justify-between text-slate-300 border-t border-purple-500/15 pt-1.5">
                      <span>Subtotal bruto:</span>
                      <strong className="text-white">{formatCOP(settleDispatcherData.totalPagar)}</strong>
                    </div>
                    <div className="flex justify-between text-emerald-300">
                      <span>Adelantos / abonos aplicados:</span>
                      <strong>-{formatCOP(modalDeduction.appliedTotal)}</strong>
                    </div>
                  </>
                )}
                {settleDispatcherData.activeShifts.length > 0 && (
                  <p className="text-[11px] text-amber-300 pt-1">
                    Nota: Tiene un turno en curso actualmente; ese turno no se incluye hasta ser finalizado.
                  </p>
                )}
                <div className="flex justify-between text-base font-black text-orange-400 border-t border-purple-500/20 pt-2">
                  <span>{modalDeduction.appliedTotal > 0 ? 'NETO A PAGAR HOY:' : 'TOTAL A PAGAR:'}</span>
                  <span>{formatCOP(modalDeduction.netToPay)}</span>
                </div>
                {modalDeduction.remainingCarryOver > 0 && (
                  <p className="text-[11px] text-amber-300 pt-0.5">
                    Quedará un saldo de adelanto pendiente de {formatCOP(modalDeduction.remainingCarryOver)} para próximas liquidaciones.
                  </p>
                )}
              </div>

              {settleDispatcherData.pendingAdvances.length > 0 && (
                <label className="flex items-start gap-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyAdvances}
                    onChange={(e) => setApplyAdvances(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-400 bg-[#0f1229] text-emerald-500"
                  />
                  <span>
                    <strong>Descontar adelantos pendientes</strong> ({formatCOP(settleDispatcherData.totalAdelantosPendientes)} disponibles en {settleDispatcherData.pendingAdvances.length} abono(s)) de esta liquidación.
                  </span>
                </label>
              )}

              <div>
                <label className="text-xs text-slate-400 block mb-1">Medio de Pago</label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value)}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                </select>
              </div>

              <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl p-3 text-xs text-slate-200">
                {modalDeduction.netToPay > 0 ? (
                  <>
                    Al confirmar, el saldo neto ({formatCOP(modalDeduction.netToPay)}) se descontará automáticamente de la <strong>Bolsa Operativa</strong> como{' '}
                    <strong>Gasto Operativo (Nómina Despachadores)</strong>.
                  </>
                ) : (
                  <>
                    El valor de esta liquidación queda cubierto al 100% con los <strong>adelantos ya descontados previamente de caja</strong>; no se generará un nuevo egreso hoy.
                  </>
                )}
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Notas (Opcional)</label>
                <input
                  type="text"
                  maxLength={500}
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="Ej: Liquidación semana 1, novedades de horario..."
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmSettlement}
                className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl"
              >
                {busy
                  ? 'Liquidando...'
                  : modalDeduction.appliedTotal > 0
                    ? `Confirmar Liquidación (Neto ${formatCOP(modalDeduction.netToPay)})`
                    : 'Confirmar Liquidación Despachador'}
              </button>
            </div>
          );
        })()}
      </Modal>

      <ConfirmModal
        isOpen={!!confirmEndShift}
        onClose={() => setConfirmEndShift(null)}
        onConfirm={handleEndDispatcherShift}
        title="Finalizar turno de despachador"
        message={
          confirmEndShift
            ? `¿Finalizar el turno activo de ${confirmEndShift.domiciliarioNombre} (iniciado ${formatDateTime(confirmEndShift.inicioAt)})? Quedará listo para validar contra la Malla de Turnos y liquidar.`
            : ''
        }
        confirmLabel="Sí, finalizar turno"
        busy={busy}
      />

      <ConfirmModal
        isOpen={!!confirmDeleteShift}
        onClose={() => setConfirmDeleteShift(null)}
        onConfirm={handleDeleteShift}
        title="Eliminar turno de despachador"
        message={`¿Eliminar este turno de ${confirmDeleteShift?.domiciliarioNombre || ''}? Solo debe eliminarse si fue duplicado o erróneo.`}
        confirmLabel="Sí, eliminar"
        busy={busy}
      />
    </div>
  );
}
