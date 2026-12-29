import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Filter,
  HandCoins,
  Plus,
  Power,
  RotateCcw,
  Trash2,
  Truck,
  Wallet
} from 'lucide-react';
import { doc } from 'firebase/firestore';
import PayrollAdvanceModal from '../components/PayrollAdvanceModal';
import PayrollCompliancePanel from '../components/PayrollCompliancePanel';
import { ConfirmModal, KpiCard, Modal } from '../components/ui';
import { addDoc, db, deleteDoc, getColRef, getDocRef, runTransaction, updateDoc } from '../firebase';
import {
  DEFAULT_DISPATCHER_HOURLY_RATE,
  SHIFT_TYPES,
  addDaysToDateKey,
  buildCsvContent,
  calculateCourierSettlement,
  calculateDispatcherSettlement,
  computePayrollAdvanceDeduction,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatShiftDateWithWeekday,
  getBogotaDateKey,
  getPayrollAdvancePendingBalance,
  getPendingPayrollAdvances,
  getScheduleWeekStart,
  isDomiExtraSettlement,
  isIsoInDateRange,
  isPayrollAdvanceMovement,
  isShiftPastAssignedSchedule,
  nextConsecutivo,
  staffHasRole
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import DispatcherPayrollSection from './DispatcherPayrollSection';

export default function CourierPayrollView({
  staff,
  shifts,
  orders,
  settlements,
  movements = [],
  schedules = [],
  config,
  activeOperator,
  showToast
}) {
  const [payrollTab, setPayrollTab] = useState('domiciliarios');
  const [manualModalCourier, setManualModalCourier] = useState(null);
  const [manualShiftType, setManualShiftType] = useState('NOCHE_18_24');
  const [manualShiftDate, setManualShiftDate] = useState(() => getBogotaDateKey());
  const [manualShiftRate, setManualShiftRate] = useState(
    String(config?.tarifaTurnoNoche ?? 50000)
  );

  const [settleCourierId, setSettleCourierId] = useState(null);
  const [settleScope, setSettleScope] = useState('SEMANAL');
  const [settleMethod, setSettleMethod] = useState('Efectivo');
  const [settleNotes, setSettleNotes] = useState('');
  const [applyAdvances, setApplyAdvances] = useState(true);
  const [advanceModalState, setAdvanceModalState] = useState({
    isOpen: false,
    employeeId: '',
    rolNomina: 'DOMICILIARIO'
  });
  const [confirmDeleteAdvance, setConfirmDeleteAdvance] = useState(null);
  const [confirmEndShift, setConfirmEndShift] = useState(null);
  const [confirmDeleteShift, setConfirmDeleteShift] = useState(null);
  const [confirmExcludeOrder, setConfirmExcludeOrder] = useState(null);
  const [busy, setBusy] = useState(false);

  // Unified Date Range & Employee History Filter
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [filterEmployeeId, setFilterEmployeeId] = useState('');

  const applyDatePreset = (preset) => {
    const today = getBogotaDateKey();
    if (preset === 'HOY') {
      setFilterFromDate(today);
      setFilterToDate(today);
    } else if (preset === 'SEMANA') {
      const start = getScheduleWeekStart(new Date());
      setFilterFromDate(start);
      setFilterToDate(addDaysToDateKey(start, 6));
    } else if (preset === '15D') {
      setFilterFromDate(addDaysToDateKey(today, -14));
      setFilterToDate(today);
    } else if (preset === 'MES') {
      setFilterFromDate(`${today.slice(0, 7)}-01`);
      setFilterToDate(today);
    } else {
      setFilterFromDate('');
      setFilterToDate('');
    }
  };

  const hasDateFilter = Boolean(filterFromDate || filterToDate);

  const courierSettlements = useMemo(
    () => settlements.filter((s) => s.tipoLiquidacion !== 'DESPACHADOR'),
    [settlements]
  );

  const filteredCourierSettlements = useMemo(
    () =>
      courierSettlements.filter((s) => {
        if (filterEmployeeId && s.domiciliarioId !== filterEmployeeId) return false;
        if (!isIsoInDateRange(s.fecha, filterFromDate, filterToDate)) return false;
        return true;
      }),
    [courierSettlements, filterEmployeeId, filterFromDate, filterToDate]
  );

  const payrollAdvances = useMemo(
    () =>
      (Array.isArray(movements) ? movements : [])
        .filter((m) => isPayrollAdvanceMovement(m))
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))),
    [movements]
  );

  const filteredPayrollAdvances = useMemo(
    () =>
      payrollAdvances.filter((adv) => {
        if (filterEmployeeId && adv.empleadoId !== filterEmployeeId) return false;
        if (!isIsoInDateRange(adv.fecha, filterFromDate, filterToDate)) return false;
        return true;
      }),
    [payrollAdvances, filterEmployeeId, filterFromDate, filterToDate]
  );

  const allPayrollEmployees = useMemo(
    () =>
      staff
        .filter(
          (m) =>
            m.uid === m.id &&
            (staffHasRole(m, 'Domiciliario') || staffHasRole(m, 'Despachador'))
        )
        .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')),
    [staff]
  );

  const couriers = useMemo(
    () => staff.filter((member) => staffHasRole(member, 'Domiciliario') && member.uid === member.id),
    [staff]
  );

  const visibleCouriers = useMemo(
    () => (filterEmployeeId ? couriers.filter((c) => c.id === filterEmployeeId) : couriers),
    [couriers, filterEmployeeId]
  );

  const courierSummaries = useMemo(() => {
    return couriers.map((courier) => {
      const calc = calculateCourierSettlement({
        shifts,
        orders,
        courierId: courier.id
      });
      const activeShift =
        calc.unsettledShifts.find((s) => s.estado === 'ACTIVO') || null;
      const pendingAdvances = getPendingPayrollAdvances({
        movements,
        employeeId: courier.id,
        rolNomina: 'DOMICILIARIO'
      });
      const weeklyAdvanceCalc = computePayrollAdvanceDeduction({
        grossAmount: calc.totalPagarSemana,
        pendingAdvances
      });
      const totalNetoAcumulado =
        weeklyAdvanceCalc.netToPay + calc.totalPagarDomisExtra;
      return {
        courier,
        activeShift,
        pendingAdvances,
        totalAdelantosPendientes: weeklyAdvanceCalc.totalPendingAdvances,
        netoPagarSemana: weeklyAdvanceCalc.netToPay,
        saldoAdelantoRestanteSemana: weeklyAdvanceCalc.remainingCarryOver,
        totalNetoAcumulado,
        ...calc
      };
    });
  }, [couriers, shifts, orders, movements]);

  const accruedByKey = useMemo(() => {
    const map = {};
    for (const item of courierSummaries) {
      map[`${item.courier.id}:DOMICILIARIO`] = item.totalPagarSemana;
    }
    const hourlyRate = Number.isFinite(Number(config?.tarifaHoraDespachador))
      ? Number(config.tarifaHoraDespachador)
      : DEFAULT_DISPATCHER_HOURLY_RATE;
    const dispatchers = staff.filter(
      (member) => staffHasRole(member, 'Despachador') && member.uid === member.id
    );
    for (const dispatcher of dispatchers) {
      const dispCalc = calculateDispatcherSettlement({
        shifts,
        schedules,
        dispatcherId: dispatcher.id,
        hourlyRate
      });
      map[`${dispatcher.id}:DESPACHADOR`] = dispCalc.totalPagar;
    }
    return map;
  }, [courierSummaries, staff, shifts, schedules, config?.tarifaHoraDespachador]);

  const settleCourierData = useMemo(
    () => courierSummaries.find((s) => s.courier.id === settleCourierId) || null,
    [courierSummaries, settleCourierId]
  );

  const totals = useMemo(() => {
    let totalPendientePagar = 0;
    let totalBrutoPendiente = 0;
    let totalAdelantosPendientes = 0;
    let totalTurnosPendientes = 0;
    let totalDomiciliosPendientes = 0;
    let totalDomisExtraPendientes = 0;
    for (const item of courierSummaries) {
      totalBrutoPendiente += item.totalPagar;
      totalAdelantosPendientes += item.totalAdelantosPendientes;
      totalPendientePagar += item.totalNetoAcumulado;
      totalTurnosPendientes += item.totalTurnos;
      totalDomiciliosPendientes += item.totalDomiciliosRegulares;
      totalDomisExtraPendientes += item.totalDomisExtra;
    }
    const totalLiquidadoHistorico = filteredCourierSettlements.reduce(
      (sum, s) => sum + (Number(s.totalPagar) || 0) + (Number(s.totalAdelantos) || 0),
      0
    );
    return {
      totalPendientePagar,
      totalBrutoPendiente,
      totalAdelantosPendientes,
      totalTurnosPendientes,
      totalDomiciliosPendientes,
      totalDomisExtraPendientes,
      totalLiquidadoHistorico
    };
  }, [courierSummaries, filteredCourierSettlements]);

  const visibleCourierSummaries = useMemo(
    () =>
      filterEmployeeId
        ? courierSummaries.filter((s) => s.courier.id === filterEmployeeId)
        : courierSummaries,
    [courierSummaries, filterEmployeeId]
  );

  const handleQuickCloseShiftToSchedule = async (shift, windowEndMs, horarioProgramado) => {
    if (!shift?.id || !windowEndMs) return;
    setBusy(true);
    try {
      const endIso = new Date(windowEndMs).toISOString();
      await updateDoc(getDocRef('shifts', shift.id), {
        estado: 'FINALIZADO',
        finAt: endIso,
        finalizadoPorAdmin: true,
        finalizadoPor: activeOperator.nombre
      });
      const hasActiveCourierOrders = orders.some(
        (o) =>
          o.domiciliarioId === shift.domiciliarioId &&
          (o.estado === 'Pendiente' || o.estado === 'En Ruta')
      );
      if (shift.domiciliarioId && shift.tipoTurno !== 'DESPACHADOR_HORAS' && !hasActiveCourierOrders) {
        try {
          await updateDoc(getDocRef('courierLocations', shift.domiciliarioId), {
            active: false,
            shiftId: null,
            updatedAt: new Date().toISOString()
          });
        } catch (locErr) {
          if (locErr?.code !== 'not-found') {
            console.warn('No se pudo desactivar GPS tras cerrar turno según malla:', locErr);
          }
        }
      }
      logSystemActivity({
        operator: activeOperator,
        accion: 'FIN_TURNO_ADMIN',
        categoria: 'NOMINA',
        descripcion: `Turno de ${shift.domiciliarioNombre} cerrado según malla (${horarioProgramado || formatDateTime(endIso)})`,
        referenciaId: shift.id,
        config
      });
      showToast(`Turno de ${shift.domiciliarioNombre} cerrado según fin de malla`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible cerrar el turno según malla'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openAdvanceModal = (employeeId = '', rolNomina = '') => {
    const defaultRole =
      rolNomina || (payrollTab === 'despachadores' ? 'DESPACHADOR' : 'DOMICILIARIO');
    setAdvanceModalState({
      isOpen: true,
      employeeId,
      rolNomina: defaultRole
    });
  };

  const handleDeleteAdvance = async () => {
    if (!confirmDeleteAdvance) return;
    const target = confirmDeleteAdvance;
    if ((Number(target.montoAplicado) || 0) > 0) {
      setConfirmDeleteAdvance(null);
      return showToast(
        'Este adelanto ya fue descontado parcial o totalmente en una liquidación y no se puede eliminar.',
        'warning'
      );
    }
    setBusy(true);
    try {
      await deleteDoc(getDocRef('movements', target.id));
      logSystemActivity({
        operator: activeOperator,
        accion: 'ADELANTO_NOMINA_ELIMINADO',
        categoria: 'NOMINA',
        descripcion: `Adelanto ${target.consecutivo || target.id} de ${target.empleadoNombre || 'empleado'} (${formatCOP(target.monto)}) eliminado antes de liquidación`,
        referenciaId: target.id,
        referenciaCodigo: target.consecutivo || null,
        config
      });
      setConfirmDeleteAdvance(null);
      showToast('Abono / adelanto eliminado de nómina y caja', 'warning');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible eliminar el abono'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openManualShiftModal = (courier) => {
    setManualModalCourier(courier);
    setManualShiftType('NOCHE_18_24');
    setManualShiftDate(getBogotaDateKey());
    setManualShiftRate(String(config?.tarifaTurnoNoche ?? 50000));
  };

  const handleManualShiftTypeChange = (nextType) => {
    setManualShiftType(nextType);
    const defaultVal =
      nextType === 'MADRUGADA_00_06'
        ? Number(config?.tarifaTurnoMadrugada ?? 70000)
        : Number(config?.tarifaTurnoNoche ?? 50000);
    setManualShiftRate(String(defaultVal));
  };

  const handleCreateManualShift = async (event) => {
    event.preventDefault();
    if (!manualModalCourier) return;
    const rate = Math.round(Number(manualShiftRate) || 0);
    if (rate < 0) return showToast('El valor del turno debe ser mayor o igual a cero', 'warning');

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const shiftStartIso = `${manualShiftDate}T${manualShiftType === 'MADRUGADA_00_06' ? '00:00:00' : '18:00:00'}-05:00`;
      const shiftEndIso = `${manualShiftDate}T${manualShiftType === 'MADRUGADA_00_06' ? '06:00:00' : '23:59:00'}-05:00`;
      const shiftRef = await addDoc(getColRef('shifts'), {
        domiciliarioId: manualModalCourier.id,
        domiciliarioNombre: manualModalCourier.nombre,
        tipoTurno: manualShiftType,
        valorTurno: rate,
        estado: 'FINALIZADO',
        inicioAt: shiftStartIso,
        finAt: shiftEndIso,
        fechaClave: manualShiftDate,
        liquidacionId: null,
        manual: true,
        registradoPor: activeOperator.nombre
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'TURNO_MANUAL',
        categoria: 'NOMINA',
        descripcion: `Turno manual registrado para ${manualModalCourier.nombre} (${manualShiftType} · ${formatCOP(rate)})`,
        referenciaId: shiftRef.id,
        config,
        fecha: nowIso
      });
      setManualModalCourier(null);
      showToast(`Turno registrado para ${manualModalCourier.nombre}`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible registrar el turno manual'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEndCourierShift = async () => {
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
      const hasActiveCourierOrders = orders.some(
        (o) =>
          o.domiciliarioId === shift.domiciliarioId &&
          (o.estado === 'Pendiente' || o.estado === 'En Ruta')
      );
      if (shift.domiciliarioId && !hasActiveCourierOrders) {
        try {
          await updateDoc(getDocRef('courierLocations', shift.domiciliarioId), {
            active: false,
            shiftId: null,
            updatedAt: nowIso
          });
        } catch (locErr) {
          if (locErr?.code !== 'not-found') {
            console.warn('No se pudo desactivar ubicación GPS del domiciliario:', locErr);
          }
        }
      }
      logSystemActivity({
        operator: activeOperator,
        accion: 'FIN_TURNO_ADMIN',
        categoria: 'NOMINA',
        descripcion: `Turno de ${shift.domiciliarioNombre} (${SHIFT_TYPES[shift.tipoTurno]?.shortLabel || shift.tipoTurno}) finalizado manualmente por administrador`,
        referenciaId: shift.id,
        config,
        fecha: nowIso
      });
      setConfirmEndShift(null);
      showToast(`Turno de ${shift.domiciliarioNombre} finalizado por administrador`);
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
        descripcion: `Turno eliminado de ${targetShift.domiciliarioNombre || 'Domiciliario'} (${targetShift.fechaClave || ''})`,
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

  const handleExcludeOrder = async () => {
    if (!confirmExcludeOrder) return;
    const targetOrder = confirmExcludeOrder;
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(getDocRef('orders', targetOrder.id), {
        domicilioExcluido: true,
        domicilioExcluidoPor: activeOperator.nombre,
        domicilioExcluidoAt: nowIso
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'DOMICILIO_EXCLUIDO',
        categoria: 'NOMINA',
        descripcion: `Domicilio ${targetOrder.consecutivo || targetOrder.id} borrado de liquidación (${targetOrder.domiciliario || ''})`,
        referenciaId: targetOrder.id,
        referenciaCodigo: targetOrder.consecutivo || null,
        config,
        fecha: nowIso
      });
      setConfirmExcludeOrder(null);
      showToast('Domicilio borrado de la liquidación del domiciliario', 'warning');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible borrar el domicilio'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreOrder = async (order) => {
    setBusy(true);
    try {
      await updateDoc(getDocRef('orders', order.id), {
        domicilioExcluido: false,
        domicilioExcluidoPor: null,
        domicilioExcluidoAt: null
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'DOMICILIO_RESTAURADO',
        categoria: 'NOMINA',
        descripcion: `Domicilio ${order.consecutivo || order.id} restaurado en liquidación`,
        referenciaId: order.id,
        referenciaCodigo: order.consecutivo || null,
        config
      });
      showToast('Domicilio restaurado en la liquidación');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible restaurar el domicilio'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openSettlementModal = (summary, scope = 'SEMANAL') => {
    setSettleCourierId(summary.courier.id);
    setSettleScope(scope);
    setSettleMethod('Efectivo');
    setSettleNotes('');
    setApplyAdvances(scope !== 'DOMI_EXTRA');
  };

  const handleConfirmSettlement = async () => {
    if (!settleCourierData) return;
    const isDomiExtraScope = settleScope === 'DOMI_EXTRA';
    const {
      courier,
      pendingAdvances = [],
      unsettledShifts,
      nocheCount,
      madrugadaCount,
      totalTurnos,
      payableRegularOrders,
      excludedRegularOrders,
      totalDomiciliosRegulares,
      totalPagarSemana,
      payableExtraOrders,
      excludedExtraOrders,
      totalDomisExtra,
      totalPagarDomisExtra,
      deliveredRegularOrders,
      deliveredExtraOrders
    } = settleCourierData;

    const targetShifts = isDomiExtraScope ? [] : unsettledShifts;
    const targetPayableOrders = isDomiExtraScope ? payableExtraOrders : payableRegularOrders;
    const targetExcludedOrders = isDomiExtraScope ? excludedExtraOrders : excludedRegularOrders;
    const targetNocheCount = isDomiExtraScope ? 0 : nocheCount;
    const targetMadrugadaCount = isDomiExtraScope ? 0 : madrugadaCount;
    const targetTotalTurnos = isDomiExtraScope ? 0 : totalTurnos;
    const targetTotalDomicilios = isDomiExtraScope ? totalDomisExtra : totalDomiciliosRegulares;
    const targetGrossTotal = isDomiExtraScope ? totalPagarDomisExtra : totalPagarSemana;
    const targetDelivered = isDomiExtraScope ? deliveredExtraOrders : deliveredRegularOrders;
    const targetEfectivoRef = targetDelivered.reduce(
      (sum, o) => sum + Math.max(0, Number(o.recaudoEfectivoEntrega) || 0),
      0
    );

    if (
      targetShifts.length === 0 &&
      targetPayableOrders.length === 0 &&
      targetExcludedOrders.length === 0
    ) {
      return showToast(
        isDomiExtraScope
          ? 'No hay Domis Extra pendientes por liquidar'
          : 'No hay turnos ni domicilios regulares pendientes por liquidar',
        'warning'
      );
    }

    const advancesToCheck = applyAdvances ? pendingAdvances : [];
    const totalOps =
      2 +
      targetShifts.length +
      targetPayableOrders.length +
      targetExcludedOrders.length +
      advancesToCheck.length;
    if (totalOps > 490) {
      return showToast(
        'Hay demasiados registros en una sola liquidación (>490). Contacta soporte para dividir el lote.',
        'error'
      );
    }

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const cleanSettleNotes = settleNotes.trim().slice(0, 500);
      const settlementRef = doc(getColRef('settlements'));
      const consecutivo = nextConsecutivo(isDomiExtraScope ? 'EXT' : 'LIQ');
      const allTargetOrders = [...targetPayableOrders, ...targetExcludedOrders];
      let finalAppliedAdvances = 0;
      let finalNetToPay = targetGrossTotal;
      let maxOrderKeyCount = 0;

      const executeSettlementTransaction = async ({ legacyDomiExtraCompat = false } = {}) => {
        await runTransaction(db, async (tx) => {
          const shiftSnaps = [];
          for (const shift of targetShifts) {
            const ref = getDocRef('shifts', shift.id);
            shiftSnaps.push({ shift, ref, snap: await tx.get(ref) });
          }

          const orderSnaps = [];
          for (const order of allTargetOrders) {
            const ref = getDocRef('orders', order.id);
            orderSnaps.push({ order, ref, snap: await tx.get(ref) });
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
                'Uno o más turnos ya fueron liquidados por otro administrador. Se actualizó la vista.'
              );
            }
          }

          for (const { snap } of orderSnaps) {
            if (!snap.exists()) {
              throw new Error('Uno de los pedidos ya no existe. Recarga e intenta de nuevo.');
            }
            const liveOrder = snap.data();
            const keyLen = Object.keys(liveOrder || {}).length;
            if (keyLen > maxOrderKeyCount) maxOrderKeyCount = keyLen;
            if (liveOrder.liquidacionId) {
              throw new Error(
                'Uno o más pedidos ya fueron liquidados por otro administrador. Se actualizó la vista.'
              );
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
            grossAmount: targetGrossTotal,
            pendingAdvances: liveAdvances
          });
          finalAppliedAdvances = liveDeduction.appliedTotal;
          finalNetToPay = liveDeduction.netToPay;

          const movRef = finalNetToPay > 0 ? doc(getColRef('movements')) : null;

          const settlementPayload = {
            consecutivo,
            ...(legacyDomiExtraCompat
              ? { esDomiExtra: true }
              : { tipoLiquidacion: isDomiExtraScope ? 'DOMI_EXTRA' : 'SEMANAL' }),
            domiciliarioId: courier.id,
            domiciliarioNombre: courier.nombre,
            ...(targetShifts.length > 0 ? { shiftIds: targetShifts.map((s) => s.id) } : {}),
            ...(targetPayableOrders.length > 0
              ? { orderIds: targetPayableOrders.map((o) => o.id) }
              : {}),
            ...(targetExcludedOrders.length > 0
              ? { excludedOrderIds: targetExcludedOrders.map((o) => o.id) }
              : {}),
            ...(targetNocheCount > 0 ? { nocheCount: targetNocheCount } : {}),
            ...(targetMadrugadaCount > 0 ? { madrugadaCount: targetMadrugadaCount } : {}),
            totalTurnos: targetTotalTurnos,
            entregasCount: targetPayableOrders.length,
            totalDomicilios: targetTotalDomicilios,
            ...(finalAppliedAdvances > 0 ? { totalAdelantos: finalAppliedAdvances } : {}),
            ...(liveDeduction.updates.length > 0
              ? { adelantoIds: liveDeduction.updates.map((u) => u.advance.id) }
              : {}),
            totalPagar: finalNetToPay,
            efectivoRecaudadoReferencia: targetEfectivoRef,
            medioPago: settleMethod,
            registradoEnCaja: Boolean(movRef),
            movimientoId: movRef?.id || null,
            notas: cleanSettleNotes,
            fecha: nowIso,
            liquidadoPor: activeOperator.nombre
          };

          tx.set(settlementRef, settlementPayload);

          for (const { shift, ref } of shiftSnaps) {
            tx.update(ref, {
              estado: 'LIQUIDADO',
              liquidacionId: settlementRef.id,
              ...(shift.estado === 'ACTIVO' ? { finAt: nowIso } : {})
            });
          }

          for (const { ref } of orderSnaps) {
            tx.update(ref, {
              liquidacionId: settlementRef.id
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
              descripcion: isDomiExtraScope
                ? finalAppliedAdvances > 0
                  ? `[Nómina / Domis Extra] Pago del día ${consecutivo} - ${courier.nombre} (Bruto ${formatCOP(targetGrossTotal)} - Adelantos ${formatCOP(finalAppliedAdvances)})`
                  : `[Nómina / Domis Extra] Pago del día ${consecutivo} - ${courier.nombre} (${targetPayableOrders.length} domis extra)`
                : finalAppliedAdvances > 0
                  ? `[Nómina / Domiciliarios] Liquidación semanal ${consecutivo} - ${courier.nombre} (Bruto ${formatCOP(targetGrossTotal)} - Adelantos ${formatCOP(finalAppliedAdvances)})`
                  : `[Nómina / Domiciliarios] Liquidación semanal ${consecutivo} - ${courier.nombre} (${targetShifts.length} turnos + ${targetPayableOrders.length} domicilios)`,
              observaciones: cleanSettleNotes,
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
      };

      try {
        await executeSettlementTransaction({ legacyDomiExtraCompat: false });
      } catch (txErr) {
        if (isDomiExtraScope && txErr?.code === 'permission-denied') {
          await executeSettlementTransaction({ legacyDomiExtraCompat: true });
        } else {
          throw txErr;
        }
      }
      const hasActiveCourierOrders = orders.some(
        (o) =>
          o.domiciliarioId === courier.id &&
          (o.estado === 'Pendiente' || o.estado === 'En Ruta')
      );
      if (targetShifts.some((s) => s.estado === 'ACTIVO') && !hasActiveCourierOrders) {
        try {
          await updateDoc(getDocRef('courierLocations', courier.id), {
            active: false,
            shiftId: null,
            updatedAt: nowIso
          });
        } catch (locErr) {
          if (locErr?.code !== 'not-found') {
            console.warn('No se pudo desactivar ubicación GPS tras liquidar:', locErr);
          }
        }
      }
      logSystemActivity({
        operator: activeOperator,
        accion: isDomiExtraScope ? 'LIQUIDACION_DOMI_EXTRA' : 'LIQUIDACION_DOMICILIARIO',
        categoria: 'NOMINA',
        descripcion: isDomiExtraScope
          ? finalAppliedAdvances > 0
            ? `Liquidación Domis Extra ${consecutivo} aplicada a ${courier.nombre}: Neto ${formatCOP(finalNetToPay)} (Bruto ${formatCOP(targetGrossTotal)} - Adelantos ${formatCOP(finalAppliedAdvances)})`
            : `Liquidación Domis Extra ${consecutivo} aplicada a ${courier.nombre}: ${formatCOP(finalNetToPay)} (${targetPayableOrders.length} domis extra)`
          : finalAppliedAdvances > 0
            ? `Liquidación semanal ${consecutivo} aplicada a ${courier.nombre}: Neto ${formatCOP(finalNetToPay)} (Bruto ${formatCOP(targetGrossTotal)} - Adelantos ${formatCOP(finalAppliedAdvances)})`
            : `Liquidación semanal ${consecutivo} aplicada a ${courier.nombre}: ${formatCOP(finalNetToPay)} (${targetShifts.length} turnos, ${targetPayableOrders.length} domicilios)`,
        referenciaId: settlementRef.id,
        referenciaCodigo: consecutivo,
        config,
        fecha: nowIso
      });
      setSettleCourierId(null);
      showToast(
        finalAppliedAdvances > 0
          ? `${isDomiExtraScope ? 'Pago Domis Extra' : 'Liquidación semanal'} ${consecutivo} aplicada (${formatCOP(finalAppliedAdvances)} descontados en adelantos · Neto ${formatCOP(finalNetToPay)})`
          : isDomiExtraScope
            ? `Pago diario Domis Extra ${consecutivo} aplicado a ${courier.nombre}`
            : `Liquidación semanal ${consecutivo} aplicada a ${courier.nombre}`
      );
    } catch (err) {
      console.error('Error liquidando nómina:', err, { maxOrderKeyCount, settleScope });
      if (err?.code === 'permission-denied') {
        showToast(
          'Firestore bloqueó la liquidación por reglas desactualizadas (publica firestore.rules actualizado en Firebase Console).',
          'error'
        );
      } else {
        showToast(formatFirestoreError(err, 'Error al liquidar domiciliario'), 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExportSettlementsCSV = () => {
    const headers = [
      'Consecutivo',
      'Tipo',
      'Fecha',
      'Domiciliario',
      'Turnos 18-24',
      'Turnos 00-06',
      'Valor Turnos',
      'Entregas',
      'Valor Domicilios',
      'Adelantos Descontados',
      'Neto Pagado',
      'Medio Pago',
      'Notas',
      'Liquidado Por'
    ];
    const rows = filteredCourierSettlements.map((s) => [
      s.consecutivo || s.id,
      isDomiExtraSettlement(s) ? 'Domi Extra (Diario)' : 'Semanal (Turnos + Domis)',
      formatDateTime(s.fecha),
      s.domiciliarioNombre || '',
      s.nocheCount || 0,
      s.madrugadaCount || 0,
      s.totalTurnos || 0,
      s.entregasCount || 0,
      s.totalDomicilios || 0,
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
    link.download = 'FERCO_FARMA_Liquidaciones_Domiciliarios.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Historial de liquidaciones descargado');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Liquidación de Nómina</h2>
          <p className="text-sm text-slate-400">
            {payrollTab === 'despachadores'
              ? `Despachadores por hora (${formatCOP(config?.tarifaHoraDespachador ?? DEFAULT_DISPATCHER_HOURLY_RATE)}/h) validados contra la Malla de Turnos`
              : `Turnos 18:00–23:59 (${formatCOP(config?.tarifaTurnoNoche ?? 50000)}) · Turnos 00:00–06:00 (${formatCOP(config?.tarifaTurnoMadrugada ?? 70000)}) + domicilios asignados`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          <button
            type="button"
            disabled={busy}
            onClick={() => openAdvanceModal()}
            className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-xs font-extrabold text-white inline-flex items-center gap-2 shadow-lg shadow-emerald-950/40 transition"
          >
            <HandCoins className="w-4 h-4" /> Registrar Abono / Adelanto
          </button>

          <div className="inline-flex bg-[#0f1229] border border-purple-500/25 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setPayrollTab('domiciliarios')}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                payrollTab === 'domiciliarios'
                  ? 'bg-gradient-to-r from-purple-600 to-orange-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Truck className="w-3.5 h-3.5" /> Domiciliarios
            </button>
            <button
              type="button"
              onClick={() => setPayrollTab('despachadores')}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                payrollTab === 'despachadores'
                  ? 'bg-gradient-to-r from-purple-600 to-orange-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" /> Despachadores ($/hora)
            </button>
          </div>
        </div>
      </div>

      {/* Unified Date Range & Employee Filter Bar */}
      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-purple-200">
            <Filter className="w-4 h-4 text-orange-400 shrink-0" />
            <span>Filtro de Fechas y Colaborador (Historial, Abonos y Auditoría Malla)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'HOY', label: 'Hoy' },
              { id: 'SEMANA', label: 'Esta semana' },
              { id: '15D', label: 'Últimos 15 días' },
              { id: 'MES', label: 'Este mes' },
              { id: 'TODO', label: 'Todo' }
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyDatePreset(p.id)}
                className="px-2.5 py-1 rounded-lg bg-[#161a38] hover:bg-purple-600/30 border border-purple-500/25 text-[11px] font-bold text-slate-200 transition"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Desde
            </label>
            <input
              type="date"
              value={filterFromDate}
              onChange={(e) => setFilterFromDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#161a38] border border-purple-500/25 text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Hasta
            </label>
            <input
              type="date"
              value={filterToDate}
              onChange={(e) => setFilterToDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#161a38] border border-purple-500/25 text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Colaborador</label>
            <select
              value={filterEmployeeId}
              onChange={(e) => setFilterEmployeeId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#161a38] border border-purple-500/25 text-white outline-none"
            >
              <option value="">Todos los colaboradores</option>
              {allPayrollEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {payrollTab === 'despachadores' ? (
        <DispatcherPayrollSection
          staff={staff}
          shifts={shifts}
          settlements={settlements}
          movements={movements}
          schedules={schedules}
          config={config}
          activeOperator={activeOperator}
          showToast={showToast}
          onOpenAdvanceModal={openAdvanceModal}
          onRequestDeleteAdvance={setConfirmDeleteAdvance}
          fromDate={filterFromDate}
          toDate={filterToDate}
          filterEmployeeId={filterEmployeeId}
          onQuickCloseShiftToSchedule={handleQuickCloseShiftToSchedule}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Neto Pendiente por Pagar"
              value={formatCOP(totals.totalPendientePagar)}
              subtitle={
                totals.totalAdelantosPendientes > 0
                  ? `Bruto ${formatCOP(totals.totalBrutoPendiente)} · Adelantos -${formatCOP(totals.totalAdelantosPendientes)}`
                  : 'Turnos + domicilios sin liquidar'
              }
              icon={Wallet}
              accent="orange"
            />
            <KpiCard
              title="Turnos Pendientes"
              value={formatCOP(totals.totalTurnosPendientes)}
              subtitle="Base acumulada de turnos"
              icon={Clock}
              accent="purple"
            />
            <KpiCard
              title="Domicilios Pendientes"
              value={formatCOP(totals.totalDomiciliosPendientes + totals.totalDomisExtraPendientes)}
              subtitle={`Turno: ${formatCOP(totals.totalDomiciliosPendientes)} · Extra: ${formatCOP(totals.totalDomisExtraPendientes)}`}
              icon={Truck}
              accent="indigo"
            />
            <KpiCard
              title={hasDateFilter ? 'Liquidado en Período' : 'Total Liquidado Histórico'}
              value={formatCOP(totals.totalLiquidadoHistorico)}
              subtitle={`${filteredCourierSettlements.length} liquidaciones${hasDateFilter ? ' en rango' : ' registradas'}`}
              icon={CheckCircle2}
              accent="emerald"
            />
          </div>

          <PayrollCompliancePanel
            role="DOMICILIARIO"
            employees={visibleCouriers}
            schedules={schedules}
            shifts={shifts}
            fromDate={filterFromDate}
            toDate={filterToDate}
            config={config}
            onQuickCloseShiftToSchedule={handleQuickCloseShiftToSchedule}
            busy={busy}
          />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {visibleCourierSummaries.length === 0 ? (
          <div className="lg:col-span-2 bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-400">
            No hay usuarios con rol Domiciliario para este filtro.
          </div>
        ) : (
          visibleCourierSummaries.map((summary) => {
            const {
              courier,
              activeShift,
              pendingAdvances,
              totalAdelantosPendientes,
              netoPagarSemana,
              saldoAdelantoRestanteSemana,
              totalNetoAcumulado,
              unsettledShifts,
              nocheCount,
              madrugadaCount,
              totalTurnos,
              payableRegularOrders,
              payableExtraOrders,
              pendingRegularOrders,
              pendingExtraOrders,
              excludedOrders,
              excludedRegularOrders,
              excludedExtraOrders,
              totalDomiciliosRegulares,
              totalDomisExtra,
              totalPagarSemana,
              totalPagarDomisExtra,
              totalPagar,
              efectivoRecaudadoReferencia
            } = summary;
            const hasWeeklyToSettle =
              unsettledShifts.length > 0 ||
              payableRegularOrders.length > 0 ||
              excludedRegularOrders.length > 0;
            const hasExtraToSettle =
              payableExtraOrders.length > 0 || excludedExtraOrders.length > 0;

            return (
              <div
                key={courier.id}
                className="bg-[#0f1229] rounded-2xl border border-purple-500/25 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-purple-500/15 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-extrabold text-white">{courier.nombre}</h3>
                      {courier.activo === false && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          Desactivado
                        </span>
                      )}
                    </div>
                    {activeShift ? (
                      (() => {
                        const scheduleStatus = isShiftPastAssignedSchedule(activeShift);
                        return (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                                scheduleStatus.isOverdue
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                  : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              }`}
                            >
                              {scheduleStatus.isOverdue && (
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                              )}
                              {scheduleStatus.isOverdue
                                ? `Horario vencido (fin ${scheduleStatus.expectedEndLabel})`
                                : `Turno activo: ${SHIFT_TYPES[activeShift.tipoTurno]?.shortLabel}`}
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmEndShift(activeShift)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                scheduleStatus.isOverdue
                                  ? 'bg-rose-600 hover:bg-rose-500 border-rose-400/50 text-white'
                                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-200'
                              }`}
                            >
                              <Power className="w-3 h-3" /> Finalizar turno
                            </button>
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-xs text-slate-500 mt-1">Sin turno activo actualmente</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-400 uppercase font-semibold">
                      {totalAdelantosPendientes > 0 ? 'Neto Acumulado' : 'Total Acumulado'}
                    </p>
                    <p className="text-2xl font-black text-orange-400">
                      {formatCOP(totalAdelantosPendientes > 0 ? totalNetoAcumulado : totalPagar)}
                    </p>
                    {totalAdelantosPendientes > 0 && (
                      <p className="text-[11px] text-emerald-300 font-semibold">
                        Bruto {formatCOP(totalPagar)} · Adelantos -{formatCOP(totalAdelantosPendientes)}
                      </p>
                    )}
                    {saldoAdelantoRestanteSemana > 0 && (
                      <p className="text-[10px] text-amber-300 font-bold">
                        Saldo adelanto a descontar: {formatCOP(saldoAdelantoRestanteSemana)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Turnos ({unsettledShifts.length})</p>
                    <p className="font-bold text-white mt-0.5">{formatCOP(totalTurnos)}</p>
                    <p className="text-[10px] text-slate-400">
                      {nocheCount} Noche · {madrugadaCount} Madrug.
                    </p>
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Domis Turno ({payableRegularOrders.length})</p>
                    <p className="font-bold text-purple-300 mt-0.5">
                      {formatCOP(totalDomiciliosRegulares)}
                    </p>
                    {pendingRegularOrders.length > 0 ? (
                      <p className="text-[10px] text-amber-300">
                        {pendingRegularOrders.length} en curso
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-500">Semanal</p>
                    )}
                  </div>
                  <div className="bg-amber-500/10 rounded-xl p-2.5 border border-amber-500/30">
                    <p className="text-amber-200 font-semibold">
                      Domis Extra ({payableExtraOrders.length})
                    </p>
                    <p className="font-bold text-amber-300 mt-0.5">
                      {formatCOP(totalDomisExtra)}
                    </p>
                    {pendingExtraOrders.length > 0 ? (
                      <p className="text-[10px] text-amber-200">
                        {pendingExtraOrders.length} en curso
                      </p>
                    ) : (
                      <p className="text-[10px] text-amber-200/70">Pago del día</p>
                    )}
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Efectivo ruta</p>
                    <p className="font-bold text-emerald-300 mt-0.5">
                      {formatCOP(efectivoRecaudadoReferencia)}
                    </p>
                    <p className="text-[10px] text-slate-500">Referencia caja</p>
                  </div>
                </div>

                {unsettledShifts.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase">Turnos por liquidar</p>
                    {unsettledShifts.map((s) => {
                      const dateInfo = formatShiftDateWithWeekday(s);
                      return (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 bg-[#161a38]/70 px-3 py-2 rounded-xl text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-white">
                              {dateInfo.label}
                            </span>
                            <span className="text-purple-300 ml-2 font-medium">
                              {SHIFT_TYPES[s.tipoTurno]?.shortLabel || s.tipoTurno}
                            </span>
                            {s.manual && (
                              <span className="ml-1.5 text-[10px] text-purple-300">(Manual)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-orange-300">{formatCOP(s.valorTurno)}</span>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteShift(s)}
                              title="Eliminar turno"
                              className="text-rose-400 hover:text-rose-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {payableRegularOrders.length > 0 && (
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase">
                      Domicilios de turno (Liquidación semanal)
                    </p>
                    {payableRegularOrders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between gap-2 bg-[#161a38]/50 px-3 py-1.5 rounded-lg text-xs"
                      >
                        <span className="text-slate-300 truncate flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-purple-300 shrink-0">{o.consecutivo}</span>
                          <span className="truncate">· {o.clienteNombre}</span>
                          {o.estado !== 'Entregado' && (
                            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                              {o.estado}
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-white">
                            {formatCOP(o.domicilioCosto || 0)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmExcludeOrder(o)}
                            title="Borrar domicilio del pago"
                            className="text-rose-400 hover:text-rose-300 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {payableExtraOrders.length > 0 && (
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1 bg-amber-500/5 border border-amber-500/25 rounded-xl p-2.5">
                    <p className="text-[11px] font-bold text-amber-300 uppercase">
                      Domis Extra (Liquidación diaria aparte)
                    </p>
                    {payableExtraOrders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between gap-2 bg-[#161a38]/60 px-3 py-1.5 rounded-lg text-xs"
                      >
                        <span className="text-amber-100 truncate flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-300 border border-amber-400/35 shrink-0">
                            EXTRA
                          </span>
                          <span className="font-mono text-purple-300 shrink-0">{o.consecutivo}</span>
                          <span className="truncate">· {o.clienteNombre}</span>
                          {o.estado !== 'Entregado' && (
                            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                              {o.estado}
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-amber-300">
                            {formatCOP(o.domicilioCosto || 0)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmExcludeOrder(o)}
                            title="Borrar domicilio del pago"
                            className="text-rose-400 hover:text-rose-300 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {excludedOrders.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                    <p className="text-[11px] font-bold text-slate-500 uppercase">
                      Domicilios borrados (no se pagan)
                    </p>
                    {excludedOrders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between gap-2 bg-[#161a38]/30 border border-rose-500/15 px-3 py-1.5 rounded-lg text-xs text-slate-500"
                      >
                        <span className="truncate line-through">
                          {o.esDomiExtra ? '[EXTRA] ' : ''}
                          {o.consecutivo} · {o.clienteNombre} ({formatCOP(o.domicilioCosto || 0)})
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRestoreOrder(o)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300 hover:text-purple-200 shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" /> Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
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
                              <p className="text-[11px] text-slate-400 truncate">
                                {adv.observaciones}
                              </p>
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
                            {appliedVal === 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteAdvance(adv)}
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

                <div className="space-y-2 pt-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!hasExtraToSettle || busy}
                      onClick={() => openSettlementModal(summary, 'DOMI_EXTRA')}
                      className="py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-xs font-bold text-white transition"
                    >
                      Liquidar Domis Extra (Pago del día · {formatCOP(totalPagarDomisExtra)})
                    </button>
                    <button
                      type="button"
                      disabled={!hasWeeklyToSettle || busy}
                      onClick={() => openSettlementModal(summary, 'SEMANAL')}
                      className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-xs font-bold text-white transition"
                    >
                      {totalAdelantosPendientes > 0
                        ? `Liquidar Semana (Neto · ${formatCOP(netoPagarSemana)})`
                        : `Liquidar Semana (Turnos + Domis · ${formatCOP(totalPagarSemana)})`}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openAdvanceModal(courier.id, 'DOMICILIARIO')}
                      className="py-2 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <HandCoins className="w-4 h-4" /> Abono / Adelanto
                    </button>
                    <button
                      type="button"
                      onClick={() => openManualShiftModal(courier)}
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
            Historial de Liquidaciones · Domiciliarios ({filteredCourierSettlements.length}
            {hasDateFilter || filterEmployeeId ? ` de ${courierSettlements.length}` : ''})
          </h3>
          {filteredCourierSettlements.length > 0 && (
            <button
              type="button"
              onClick={handleExportSettlementsCSV}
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
                <th className="p-3">Domiciliario</th>
                <th className="p-3">Turnos</th>
                <th className="p-3">Domicilios</th>
                <th className="p-3">Total Pagado</th>
                <th className="p-3">Medio / Caja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-500/10">
              {filteredCourierSettlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    {hasDateFilter || filterEmployeeId
                      ? 'No hay liquidaciones para el filtro seleccionado.'
                      : 'Aún no hay liquidaciones registradas.'}
                  </td>
                </tr>
              ) : (
                filteredCourierSettlements.map((s) => (
                  <tr key={s.id} className="hover:bg-[#161a38]/50">
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-purple-300">
                          {s.consecutivo || s.id}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            isDomiExtraSettlement(s)
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-purple-500/20 text-purple-200 border border-purple-500/30'
                          }`}
                        >
                          {isDomiExtraSettlement(s) ? 'Domi Extra' : 'Semanal'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">{formatDateTime(s.fecha)}</span>
                    </td>
                    <td className="p-3 font-bold text-white">{s.domiciliarioNombre}</td>
                    <td className="p-3 text-slate-300">
                      {formatCOP(s.totalTurnos)} ({(s.nocheCount || 0) + (s.madrugadaCount || 0)})
                    </td>
                    <td className="p-3 text-slate-300">
                      {formatCOP(s.totalDomicilios)} ({s.entregasCount || 0})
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
                      {s.medioPago} ·{' '}
                      {s.registradoEnCaja
                        ? 'En Caja'
                        : Number(s.totalAdelantos) > 0
                          ? 'Cubierto con adelantos'
                          : 'Solo registro'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      <div className="bg-[#0f1229] rounded-2xl border border-emerald-500/25 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-white flex items-center gap-2">
              <HandCoins className="w-4 h-4 text-emerald-400" />
              Abonos y Adelantos de Nómina ({filteredPayrollAdvances.length}
              {hasDateFilter || filterEmployeeId ? ` de ${payrollAdvances.length}` : ''})
            </h3>
            <p className="text-xs text-slate-400">
              Todos los abonos o adelantos entregados a empleados (se descuentan automáticamente en su liquidación).
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => openAdvanceModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 transition"
          >
            <Plus className="w-3.5 h-3.5" /> Nuevo Abono / Adelanto
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#161a38] text-slate-400 uppercase border-b border-purple-500/20">
              <tr>
                <th className="p-3">Consecutivo / Fecha</th>
                <th className="p-3">Empleado / Nómina</th>
                <th className="p-3">Monto Abono</th>
                <th className="p-3">Saldo Pendiente</th>
                <th className="p-3">Estado</th>
                <th className="p-3">Medio / Notas</th>
                <th className="p-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-500/10">
              {filteredPayrollAdvances.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    {hasDateFilter || filterEmployeeId
                      ? 'No hay abonos ni adelantos para el filtro seleccionado.'
                      : 'Aún no hay abonos ni adelantos de nómina registrados.'}
                  </td>
                </tr>
              ) : (
                filteredPayrollAdvances.map((adv) => {
                  const pendingVal = getPayrollAdvancePendingBalance(adv);
                  const originalVal = Math.max(0, Math.round(Number(adv.monto) || 0));
                  const appliedVal = Math.max(0, originalVal - pendingVal);
                  const status =
                    pendingVal === 0
                      ? 'DESCONTADO'
                      : appliedVal > 0
                        ? 'PARCIAL'
                        : 'PENDIENTE';
                  const roleLabel =
                    adv.rolNomina === 'DESPACHADOR'
                      ? 'Despachador'
                      : adv.rolNomina === 'DOMICILIARIO'
                        ? 'Domiciliario'
                        : 'General';
                  return (
                    <tr key={adv.id} className="hover:bg-[#161a38]/50">
                      <td className="p-3 whitespace-nowrap">
                        <span className="font-mono font-bold text-emerald-300 block">
                          {adv.consecutivo || adv.id}
                        </span>
                        <span className="text-[11px] text-slate-500">{formatDateTime(adv.fecha)}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-white block">
                          {adv.empleadoNombre || 'Empleado'}
                        </span>
                        <span className="text-[10px] text-purple-300 font-semibold">{roleLabel}</span>
                      </td>
                      <td className="p-3 font-bold text-white">{formatCOP(originalVal)}</td>
                      <td className="p-3 font-black text-emerald-300">
                        {pendingVal > 0 ? formatCOP(pendingVal) : '—'}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            status === 'DESCONTADO'
                              ? 'bg-slate-700/60 text-slate-300 border-slate-600'
                              : status === 'PARCIAL'
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                          }`}
                        >
                          {status === 'DESCONTADO'
                            ? 'Descontado'
                            : status === 'PARCIAL'
                              ? 'Parcial'
                              : 'Pendiente'}
                        </span>
                      </td>
                      <td className="p-3 text-slate-300 max-w-xs">
                        <span className="font-semibold text-white">{adv.medioPago || 'Efectivo'}</span>
                        {adv.observaciones ? (
                          <p className="text-[11px] text-slate-400 truncate">{adv.observaciones}</p>
                        ) : (
                          <p className="text-[11px] text-slate-500">Por {adv.usuario || 'Admin'}</p>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        {appliedVal === 0 ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteAdvance(adv)}
                            title="Eliminar abono"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[11px] font-bold text-rose-300 disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" /> Eliminar
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">Aplicado</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={!!manualModalCourier}
        onClose={() => !busy && setManualModalCourier(null)}
        title={`Turno Manual · ${manualModalCourier?.nombre || ''}`}
      >
        <form onSubmit={handleCreateManualShift} className="space-y-3">
          <div>
            <label className="text-xs text-slate-400 block mb-1">Franja de Turno</label>
            <select
              value={manualShiftType}
              onChange={(e) => handleManualShiftTypeChange(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="NOCHE_18_24">18:00 a 23:59</option>
              <option value="MADRUGADA_00_06">00:00 a 06:00</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Fecha</label>
              <input
                type="date"
                value={manualShiftDate}
                onChange={(e) => setManualShiftDate(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Valor del Turno ($)</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={manualShiftRate}
                onChange={(e) => setManualShiftRate(e.target.value)}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {busy ? 'Guardando...' : 'Guardar Turno'}
          </button>
        </form>
      </Modal>

      <Modal
        isOpen={!!settleCourierData}
        onClose={() => !busy && setSettleCourierId(null)}
        title={
          settleScope === 'DOMI_EXTRA'
            ? `Liquidar Domis Extra (Día) · ${settleCourierData?.courier?.nombre || ''}`
            : `Liquidar Semana (Turnos + Domis) · ${settleCourierData?.courier?.nombre || ''}`
        }
      >
        {settleCourierData && (() => {
          const isExtra = settleScope === 'DOMI_EXTRA';
          const targetGross = isExtra
            ? settleCourierData.totalPagarDomisExtra
            : settleCourierData.totalPagarSemana;
          const targetExcluded = isExtra
            ? settleCourierData.excludedExtraOrders
            : settleCourierData.excludedRegularOrders;
          const modalDeduction = applyAdvances
            ? computePayrollAdvanceDeduction({
                grossAmount: targetGross,
                pendingAdvances: settleCourierData.pendingAdvances
              })
            : {
                grossAmount: targetGross,
                totalPendingAdvances: settleCourierData.totalAdelantosPendientes,
                appliedTotal: 0,
                netToPay: targetGross,
                remainingCarryOver: settleCourierData.totalAdelantosPendientes
              };

          return (
            <div className="space-y-4">
              <div
                className={`rounded-xl p-4 border text-xs space-y-1.5 ${
                  isExtra
                    ? 'bg-amber-500/10 border-amber-500/35'
                    : 'bg-[#161a38] border-purple-500/25'
                }`}
              >
                {isExtra ? (
                  <>
                    <div className="flex justify-between text-amber-100">
                      <span>
                        Domis Extra incluidos ({settleCourierData.payableExtraOrders.length}):
                      </span>
                      <span className="font-bold">
                        {formatCOP(settleCourierData.totalDomisExtra)}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-200/80 pt-1">
                      Los turnos y domicilios regulares de la semana permanecen intactos para su liquidación semanal.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between text-slate-300">
                      <span>Turnos 18:00–23:59 ({settleCourierData.nocheCount}):</span>
                      <span>
                        {formatCOP(
                          settleCourierData.unsettledShifts
                            .filter((s) => s.tipoTurno === 'NOCHE_18_24')
                            .reduce((a, b) => a + (Number(b.valorTurno) || 0), 0)
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Turnos 00:00–06:00 ({settleCourierData.madrugadaCount}):</span>
                      <span>
                        {formatCOP(
                          settleCourierData.unsettledShifts
                            .filter((s) => s.tipoTurno === 'MADRUGADA_00_06')
                            .reduce((a, b) => a + (Number(b.valorTurno) || 0), 0)
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>
                        Domicilios de turno ({settleCourierData.payableRegularOrders.length}):
                      </span>
                      <span>{formatCOP(settleCourierData.totalDomiciliosRegulares)}</span>
                    </div>
                    {settleCourierData.payableExtraOrders.length > 0 && (
                      <p className="text-[11px] text-amber-300 pt-1">
                        Nota: {settleCourierData.payableExtraOrders.length} Domi(s) Extra (
                        {formatCOP(settleCourierData.totalDomisExtra)}) no se mezclan aquí y siguen aparte.
                      </p>
                    )}
                  </>
                )}
                {targetExcluded.length > 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>Domicilios borrados por administrador (excluidos):</span>
                    <span>{targetExcluded.length}</span>
                  </div>
                )}
                {settleCourierData.totalAdelantosPendientes > 0 && (
                  <>
                    <div className="flex justify-between text-slate-300 border-t border-purple-500/15 pt-1.5">
                      <span>Subtotal bruto:</span>
                      <strong className="text-white">{formatCOP(targetGross)}</strong>
                    </div>
                    <div className="flex justify-between text-emerald-300">
                      <span>Adelantos / abonos aplicados:</span>
                      <strong>-{formatCOP(modalDeduction.appliedTotal)}</strong>
                    </div>
                  </>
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

              {settleCourierData.pendingAdvances.length > 0 && (
                <label className="flex items-start gap-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyAdvances}
                    onChange={(e) => setApplyAdvances(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-400 bg-[#0f1229] text-emerald-500"
                  />
                  <span>
                    <strong>Descontar adelantos pendientes</strong> (
                    {formatCOP(settleCourierData.totalAdelantosPendientes)} disponibles en{' '}
                    {settleCourierData.pendingAdvances.length} abono(s)) en este pago.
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
                    <strong>
                      {isExtra ? 'Gasto Operativo (Domis Extra del día)' : 'Gasto Operativo (Nómina Semanal)'}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    El valor de esta liquidación queda cubierto al 100% con los{' '}
                    <strong>adelantos ya descontados previamente de caja</strong>; no se generará un nuevo egreso hoy.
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
                  placeholder={isExtra ? 'Ej: Pago domis extra del día...' : 'Ej: Pago semana 1, ajuste caja...'}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmSettlement}
                className={`w-full py-3 disabled:opacity-50 text-white font-bold rounded-xl ${
                  isExtra
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400'
                }`}
              >
                {busy
                  ? 'Liquidando...'
                  : modalDeduction.appliedTotal > 0
                    ? `Confirmar Liquidación (Neto ${formatCOP(modalDeduction.netToPay)})`
                    : isExtra
                      ? 'Confirmar Pago Domis Extra'
                      : 'Confirmar Liquidación Semanal'}
              </button>
            </div>
          );
        })()}
      </Modal>

      <ConfirmModal
        isOpen={!!confirmEndShift}
        onClose={() => setConfirmEndShift(null)}
        onConfirm={handleEndCourierShift}
        title="Finalizar turno de domiciliario"
        message={
          confirmEndShift
            ? `¿Finalizar el turno activo de ${confirmEndShift.domiciliarioNombre} (${SHIFT_TYPES[confirmEndShift.tipoTurno]?.shortLabel || confirmEndShift.tipoTurno}, iniciado ${formatDateTime(confirmEndShift.inicioAt)})? Esto cerrará su turno y desactivará su rastreo GPS en vivo.`
            : ''
        }
        confirmLabel="Sí, finalizar turno"
        busy={busy}
      />

      <ConfirmModal
        isOpen={!!confirmDeleteShift}
        onClose={() => setConfirmDeleteShift(null)}
        onConfirm={handleDeleteShift}
        title="Eliminar turno"
        message={`¿Eliminar este turno de ${confirmDeleteShift?.domiciliarioNombre || ''}? Solo debe eliminarse si fue un registro duplicado o erróneo.`}
        confirmLabel="Sí, eliminar"
        busy={busy}
      />

      <ConfirmModal
        isOpen={!!confirmExcludeOrder}
        onClose={() => setConfirmExcludeOrder(null)}
        onConfirm={handleExcludeOrder}
        title="Borrar domicilio del pago"
        message={`¿Confirmas borrar el domicilio del pedido ${confirmExcludeOrder?.consecutivo || ''} (${confirmExcludeOrder?.clienteNombre || ''} · ${formatCOP(confirmExcludeOrder?.domicilioCosto || 0)}) del pago del domiciliario? No se pagará en la liquidación (la venta original no se anula).`}
        confirmLabel="Sí, borrar domicilio"
        busy={busy}
      />

      <ConfirmModal
        isOpen={!!confirmDeleteAdvance}
        onClose={() => setConfirmDeleteAdvance(null)}
        onConfirm={handleDeleteAdvance}
        title="Eliminar abono / adelanto de nómina"
        message={
          confirmDeleteAdvance
            ? `¿Eliminar el abono ${confirmDeleteAdvance.consecutivo || ''} de ${confirmDeleteAdvance.empleadoNombre || 'empleado'} por ${formatCOP(confirmDeleteAdvance.monto)}? Esto revertirá el egreso en la Bolsa Operativa y ya no se descontará en su próxima liquidación.`
            : ''
        }
        confirmLabel="Sí, eliminar abono"
        busy={busy}
      />

      <PayrollAdvanceModal
        isOpen={advanceModalState.isOpen}
        onClose={() => setAdvanceModalState((prev) => ({ ...prev, isOpen: false }))}
        staff={staff}
        movements={movements}
        initialEmployeeId={advanceModalState.employeeId}
        initialRolNomina={advanceModalState.rolNomina}
        accruedByKey={accruedByKey}
        config={config}
        activeOperator={activeOperator}
        showToast={showToast}
      />
    </div>
  );
}
