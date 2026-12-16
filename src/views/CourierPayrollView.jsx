import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Plus,
  Power,
  RotateCcw,
  Trash2,
  Truck,
  Wallet
} from 'lucide-react';
import { addDoc, deleteDoc, doc, runTransaction, updateDoc } from 'firebase/firestore';
import { ConfirmModal, KpiCard, Modal } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  DEFAULT_DISPATCHER_HOURLY_RATE,
  SHIFT_TYPES,
  buildCsvContent,
  calculateCourierSettlement,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatShiftDateWithWeekday,
  getBogotaDateKey,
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
  const [confirmEndShift, setConfirmEndShift] = useState(null);
  const [confirmDeleteShift, setConfirmDeleteShift] = useState(null);
  const [confirmExcludeOrder, setConfirmExcludeOrder] = useState(null);
  const [busy, setBusy] = useState(false);

  const courierSettlements = useMemo(
    () => settlements.filter((s) => s.tipoLiquidacion !== 'DESPACHADOR'),
    [settlements]
  );

  const couriers = useMemo(
    () => staff.filter((member) => staffHasRole(member, 'Domiciliario') && member.uid === member.id),
    [staff]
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
      return {
        courier,
        activeShift,
        ...calc
      };
    });
  }, [couriers, shifts, orders]);

  const settleCourierData = useMemo(
    () => courierSummaries.find((s) => s.courier.id === settleCourierId) || null,
    [courierSummaries, settleCourierId]
  );

  const totals = useMemo(() => {
    let totalPendientePagar = 0;
    let totalTurnosPendientes = 0;
    let totalDomiciliosPendientes = 0;
    let totalDomisExtraPendientes = 0;
    for (const item of courierSummaries) {
      totalPendientePagar += item.totalPagar;
      totalTurnosPendientes += item.totalTurnos;
      totalDomiciliosPendientes += item.totalDomiciliosRegulares;
      totalDomisExtraPendientes += item.totalDomisExtra;
    }
    const totalLiquidadoHistorico = courierSettlements.reduce(
      (sum, s) => sum + (Number(s.totalPagar) || 0),
      0
    );
    return {
      totalPendientePagar,
      totalTurnosPendientes,
      totalDomiciliosPendientes,
      totalDomisExtraPendientes,
      totalLiquidadoHistorico
    };
  }, [courierSummaries, courierSettlements]);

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
      const shiftRef = await addDoc(getColRef('shifts'), {
        domiciliarioId: manualModalCourier.id,
        domiciliarioNombre: manualModalCourier.nombre,
        tipoTurno: manualShiftType,
        valorTurno: rate,
        estado: 'FINALIZADO',
        inicioAt: `${manualShiftDate}T${manualShiftType === 'MADRUGADA_00_06' ? '00:00:00' : '18:00:00'}-05:00`,
        finAt: nowIso,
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
      if (shift.domiciliarioId) {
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
  };

  const handleConfirmSettlement = async () => {
    if (!settleCourierData) return;
    const isDomiExtraScope = settleScope === 'DOMI_EXTRA';
    const {
      courier,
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
    const targetTotalPagar = isDomiExtraScope ? totalPagarDomisExtra : totalPagarSemana;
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

    const totalOps =
      2 + targetShifts.length + targetPayableOrders.length + targetExcludedOrders.length;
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
      const movRef = targetTotalPagar > 0 ? doc(getColRef('movements')) : null;
      const allTargetOrders = [...targetPayableOrders, ...targetExcludedOrders];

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
          if (liveOrder.liquidacionId) {
            throw new Error(
              'Uno o más pedidos ya fueron liquidados por otro administrador. Se actualizó la vista.'
            );
          }
        }

        tx.set(settlementRef, {
          consecutivo,
          tipoLiquidacion: isDomiExtraScope ? 'DOMI_EXTRA' : 'SEMANAL',
          domiciliarioId: courier.id,
          domiciliarioNombre: courier.nombre,
          shiftIds: targetShifts.map((s) => s.id),
          orderIds: targetPayableOrders.map((o) => o.id),
          excludedOrderIds: targetExcludedOrders.map((o) => o.id),
          nocheCount: targetNocheCount,
          madrugadaCount: targetMadrugadaCount,
          totalTurnos: targetTotalTurnos,
          entregasCount: targetPayableOrders.length,
          totalDomicilios: targetTotalDomicilios,
          totalPagar: targetTotalPagar,
          efectivoRecaudadoReferencia: targetEfectivoRef,
          medioPago: settleMethod,
          registradoEnCaja: Boolean(movRef),
          movimientoId: movRef?.id || null,
          notas: cleanSettleNotes,
          fecha: nowIso,
          liquidadoPor: activeOperator.nombre
        });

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

        if (movRef) {
          tx.set(movRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'GASTO_OPERATIVO',
            descripcion: isDomiExtraScope
              ? `[Nómina / Domis Extra] Pago del día ${consecutivo} - ${courier.nombre} (${targetPayableOrders.length} domis extra)`
              : `[Nómina / Domiciliarios] Liquidación semanal ${consecutivo} - ${courier.nombre} (${targetShifts.length} turnos + ${targetPayableOrders.length} domicilios)`,
            observaciones: cleanSettleNotes,
            monto: targetTotalPagar,
            costoReposicion: 0,
            montoOperativo: -targetTotalPagar,
            montoUtilidad: 0,
            medioPago: settleMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: settlementRef.id
          });
        }
      });
      if (targetShifts.some((s) => s.estado === 'ACTIVO')) {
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
          ? `Liquidación Domis Extra ${consecutivo} aplicada a ${courier.nombre}: ${formatCOP(targetTotalPagar)} (${targetPayableOrders.length} domis extra)`
          : `Liquidación semanal ${consecutivo} aplicada a ${courier.nombre}: ${formatCOP(targetTotalPagar)} (${targetShifts.length} turnos, ${targetPayableOrders.length} domicilios)`,
        referenciaId: settlementRef.id,
        referenciaCodigo: consecutivo,
        config,
        fecha: nowIso
      });
      setSettleCourierId(null);
      showToast(
        isDomiExtraScope
          ? `Pago diario Domis Extra ${consecutivo} aplicado a ${courier.nombre}`
          : `Liquidación semanal ${consecutivo} aplicada a ${courier.nombre}`
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al liquidar domiciliario'), 'error');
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
      'Total Pagado',
      'Medio Pago',
      'Notas',
      'Liquidado Por'
    ];
    const rows = courierSettlements.map((s) => [
      s.consecutivo || s.id,
      s.tipoLiquidacion === 'DOMI_EXTRA' ? 'Domi Extra (Diario)' : 'Semanal (Turnos + Domis)',
      formatDateTime(s.fecha),
      s.domiciliarioNombre || '',
      s.nocheCount || 0,
      s.madrugadaCount || 0,
      s.totalTurnos || 0,
      s.entregasCount || 0,
      s.totalDomicilios || 0,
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

        <div className="inline-flex bg-[#0f1229] border border-purple-500/25 rounded-2xl p-1 self-start">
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

      {payrollTab === 'despachadores' ? (
        <DispatcherPayrollSection
          staff={staff}
          shifts={shifts}
          settlements={settlements}
          schedules={schedules}
          config={config}
          activeOperator={activeOperator}
          showToast={showToast}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Pendiente por Pagar"
              value={formatCOP(totals.totalPendientePagar)}
              subtitle="Turnos + domicilios sin liquidar"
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
              title="Total Liquidado Histórico"
              value={formatCOP(totals.totalLiquidadoHistorico)}
              subtitle={`${courierSettlements.length} liquidaciones registradas`}
              icon={CheckCircle2}
              accent="emerald"
            />
          </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {courierSummaries.length === 0 ? (
          <div className="lg:col-span-2 bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-400">
            No hay usuarios con rol Domiciliario registrados.
          </div>
        ) : (
          courierSummaries.map((summary) => {
            const {
              courier,
              activeShift,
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
                    <p className="text-[11px] text-slate-400 uppercase font-semibold">Total Acumulado</p>
                    <p className="text-2xl font-black text-orange-400">{formatCOP(totalPagar)}</p>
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
                      Liquidar Semana (Turnos + Domis · {formatCOP(totalPagarSemana)})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => openManualShiftModal(courier)}
                    className="w-full py-2 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-xs font-bold text-purple-200 inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Registrar Turno Manual
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white">
            Historial de Liquidaciones · Domiciliarios ({courierSettlements.length})
          </h3>
          {courierSettlements.length > 0 && (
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
              {courierSettlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    Aún no hay liquidaciones registradas.
                  </td>
                </tr>
              ) : (
                courierSettlements.map((s) => (
                  <tr key={s.id} className="hover:bg-[#161a38]/50">
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-purple-300">
                          {s.consecutivo || s.id}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            s.tipoLiquidacion === 'DOMI_EXTRA'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-purple-500/20 text-purple-200 border border-purple-500/30'
                          }`}
                        >
                          {s.tipoLiquidacion === 'DOMI_EXTRA' ? 'Domi Extra' : 'Semanal'}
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
                    <td className="p-3 font-black text-orange-400">{formatCOP(s.totalPagar)}</td>
                    <td className="p-3 text-slate-300">
                      {s.medioPago} · {s.registradoEnCaja ? 'En Caja' : 'Solo registro'}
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
          const targetTotal = isExtra
            ? settleCourierData.totalPagarDomisExtra
            : settleCourierData.totalPagarSemana;
          const targetExcluded = isExtra
            ? settleCourierData.excludedExtraOrders
            : settleCourierData.excludedRegularOrders;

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
                <div className="flex justify-between text-base font-black text-orange-400 border-t border-purple-500/20 pt-2">
                  <span>TOTAL A PAGAR:</span>
                  <span>{formatCOP(targetTotal)}</span>
                </div>
              </div>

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
                Al confirmar, este pago se descontará automáticamente de la <strong>Bolsa Operativa</strong> como{' '}
                <strong>
                  {isExtra ? 'Gasto Operativo (Domis Extra del día)' : 'Gasto Operativo (Nómina Semanal)'}
                </strong>
                .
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
    </div>
  );
}
