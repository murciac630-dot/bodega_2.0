import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Download, Plus, RotateCcw, Trash2, Truck, Wallet } from 'lucide-react';
import { addDoc, deleteDoc, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { ConfirmModal, KpiCard, Modal } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  SHIFT_TYPES,
  buildCsvContent,
  calculateCourierSettlement,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  getBogotaDateKey,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

export default function CourierPayrollView({
  staff,
  shifts,
  orders,
  settlements,
  config,
  activeOperator,
  showToast
}) {
  const [manualModalCourier, setManualModalCourier] = useState(null);
  const [manualShiftType, setManualShiftType] = useState('NOCHE_18_24');
  const [manualShiftDate, setManualShiftDate] = useState(() => getBogotaDateKey());
  const [manualShiftRate, setManualShiftRate] = useState(
    String(config?.tarifaTurnoNoche ?? 50000)
  );

  const [settleCourierId, setSettleCourierId] = useState(null);
  const [settleMethod, setSettleMethod] = useState('Efectivo');
  const [settleNotes, setSettleNotes] = useState('');
  const [confirmDeleteShift, setConfirmDeleteShift] = useState(null);
  const [confirmExcludeOrder, setConfirmExcludeOrder] = useState(null);
  const [busy, setBusy] = useState(false);

  const couriers = useMemo(
    () => staff.filter((member) => member.rol === 'Domiciliario' && member.uid === member.id),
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
    for (const item of courierSummaries) {
      totalPendientePagar += item.totalPagar;
      totalTurnosPendientes += item.totalTurnos;
      totalDomiciliosPendientes += item.totalDomicilios;
    }
    const totalLiquidadoHistorico = settlements.reduce(
      (sum, s) => sum + (Number(s.totalPagar) || 0),
      0
    );
    return {
      totalPendientePagar,
      totalTurnosPendientes,
      totalDomiciliosPendientes,
      totalLiquidadoHistorico
    };
  }, [courierSummaries, settlements]);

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

  const handleEndCourierShift = async (shift) => {
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(getDocRef('shifts', shift.id), {
        estado: 'FINALIZADO',
        finAt: nowIso
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'FIN_TURNO_ADMIN',
        categoria: 'NOMINA',
        descripcion: `Turno de ${shift.domiciliarioNombre} finalizado manualmente por administrador`,
        referenciaId: shift.id,
        config,
        fecha: nowIso
      });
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

  const openSettlementModal = (summary) => {
    setSettleCourierId(summary.courier.id);
    setSettleMethod('Efectivo');
    setSettleNotes('');
  };

  const handleConfirmSettlement = async () => {
    if (!settleCourierData) return;
    const {
      courier,
      unsettledShifts,
      nocheCount,
      madrugadaCount,
      totalTurnos,
      payableOrders,
      excludedOrders,
      totalDomicilios,
      totalPagar,
      efectivoRecaudadoReferencia
    } = settleCourierData;

    if (unsettledShifts.length === 0 && payableOrders.length === 0) {
      return showToast('No hay turnos ni domicilios pendientes por liquidar', 'warning');
    }

    const totalOps = 2 + unsettledShifts.length + payableOrders.length + excludedOrders.length;
    if (totalOps > 490) {
      return showToast(
        'Hay demasiados registros en una sola liquidación (>490). Contacta soporte para dividir el lote.',
        'error'
      );
    }

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const settlementRef = doc(getColRef('settlements'));
      const consecutivo = nextConsecutivo('LIQ');
      const movRef = totalPagar > 0 ? doc(getColRef('movements')) : null;
      const batch = writeBatch(db);

      batch.set(settlementRef, {
        consecutivo,
        domiciliarioId: courier.id,
        domiciliarioNombre: courier.nombre,
        shiftIds: unsettledShifts.map((s) => s.id),
        orderIds: payableOrders.map((o) => o.id),
        excludedOrderIds: excludedOrders.map((o) => o.id),
        nocheCount,
        madrugadaCount,
        totalTurnos,
        entregasCount: payableOrders.length,
        totalDomicilios,
        totalPagar,
        efectivoRecaudadoReferencia,
        medioPago: settleMethod,
        registradoEnCaja: Boolean(movRef),
        movimientoId: movRef?.id || null,
        notas: settleNotes.trim(),
        fecha: nowIso,
        liquidadoPor: activeOperator.nombre
      });

      for (const shift of unsettledShifts) {
        batch.update(getDocRef('shifts', shift.id), {
          estado: 'LIQUIDADO',
          liquidacionId: settlementRef.id,
          ...(shift.estado === 'ACTIVO' ? { finAt: nowIso } : {})
        });
      }

      for (const order of [...payableOrders, ...excludedOrders]) {
        batch.update(getDocRef('orders', order.id), {
          liquidacionId: settlementRef.id
        });
      }

      if (movRef) {
        batch.set(movRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'GASTO_OPERATIVO',
          descripcion: `[Nómina / Domiciliarios] Liquidación ${consecutivo} - ${courier.nombre} (${unsettledShifts.length} turnos + ${payableOrders.length} domicilios)`,
          observaciones: settleNotes.trim(),
          monto: totalPagar,
          costoReposicion: 0,
          montoOperativo: -totalPagar,
          montoUtilidad: 0,
          medioPago: settleMethod,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: settlementRef.id
        });
      }

      await batch.commit();
      logSystemActivity({
        operator: activeOperator,
        accion: 'LIQUIDACION_DOMICILIARIO',
        categoria: 'NOMINA',
        descripcion: `Liquidación ${consecutivo} aplicada a ${courier.nombre}: ${formatCOP(totalPagar)} (${unsettledShifts.length} turnos, ${payableOrders.length} domicilios)`,
        referenciaId: settlementRef.id,
        referenciaCodigo: consecutivo,
        config,
        fecha: nowIso
      });
      setSettleCourierId(null);
      showToast(`Liquidación ${consecutivo} aplicada para ${courier.nombre}`);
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
    const rows = settlements.map((s) => [
      s.consecutivo || s.id,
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
    URL.revokeObjectURL(url);
    showToast('Historial de liquidaciones descargado');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-white">Liquidación de Domiciliarios</h2>
        <p className="text-sm text-slate-400">
          Turnos 18:00–23:59 ({formatCOP(config?.tarifaTurnoNoche ?? 50000)}) · Turnos 00:00–06:00 (
          {formatCOP(config?.tarifaTurnoMadrugada ?? 70000)}) + domicilios asignados (se descuentan automáticamente como Gasto Operativo)
        </p>
      </div>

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
          value={formatCOP(totals.totalDomiciliosPendientes)}
          subtitle="Todos los asignados (salvo borrados o anulados)"
          icon={Truck}
          accent="indigo"
        />
        <KpiCard
          title="Total Liquidado Histórico"
          value={formatCOP(totals.totalLiquidadoHistorico)}
          subtitle={`${settlements.length} liquidaciones registradas`}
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
              payableOrders,
              pendingOrders,
              excludedOrders,
              totalDomicilios,
              totalPagar,
              efectivoRecaudadoReferencia
            } = summary;
            const hasAnythingToSettle = unsettledShifts.length > 0 || payableOrders.length > 0;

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
                      <div className="mt-1 flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                          ● Turno activo: {SHIFT_TYPES[activeShift.tipoTurno]?.shortLabel}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleEndCourierShift(activeShift)}
                          className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline"
                        >
                          Finalizar turno
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 mt-1">Sin turno activo actualmente</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-400 uppercase font-semibold">Total a Pagar</p>
                    <p className="text-2xl font-black text-orange-400">{formatCOP(totalPagar)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Turnos ({unsettledShifts.length})</p>
                    <p className="font-bold text-white mt-0.5">{formatCOP(totalTurnos)}</p>
                    <p className="text-[10px] text-slate-400">
                      {nocheCount} Noche · {madrugadaCount} Madrug.
                    </p>
                  </div>
                  <div className="bg-[#161a38] rounded-xl p-2.5 border border-purple-500/15">
                    <p className="text-slate-400">Domicilios ({payableOrders.length})</p>
                    <p className="font-bold text-purple-300 mt-0.5">{formatCOP(totalDomicilios)}</p>
                    {pendingOrders.length > 0 && (
                      <p className="text-[10px] text-amber-300">{pendingOrders.length} en curso</p>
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
                    {unsettledShifts.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 bg-[#161a38]/70 px-3 py-2 rounded-xl text-xs"
                      >
                        <div>
                          <span className="font-semibold text-white">
                            {SHIFT_TYPES[s.tipoTurno]?.shortLabel || s.tipoTurno}
                          </span>
                          <span className="text-slate-400 ml-2">{formatDateTime(s.inicioAt)}</span>
                          {s.manual && (
                            <span className="ml-1.5 text-[10px] text-purple-300">(Manual)</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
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
                    ))}
                  </div>
                )}

                {payableOrders.length > 0 && (
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase">
                      Domicilios por liquidar
                    </p>
                    {payableOrders.map((o) => (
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

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => openManualShiftModal(courier)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-xs font-bold text-purple-200 inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Turno Manual
                  </button>
                  <button
                    type="button"
                    disabled={!hasAnythingToSettle || busy}
                    onClick={() => openSettlementModal(summary)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-xs font-bold text-white"
                  >
                    Liquidar y Pagar
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white">Historial de Liquidaciones ({settlements.length})</h3>
          {settlements.length > 0 && (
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
              {settlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    Aún no hay liquidaciones registradas.
                  </td>
                </tr>
              ) : (
                settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-[#161a38]/50">
                    <td className="p-3 whitespace-nowrap">
                      <span className="font-mono font-bold text-purple-300 block">
                        {s.consecutivo || s.id}
                      </span>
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
        title={`Confirmar Liquidación · ${settleCourierData?.courier?.nombre || ''}`}
      >
        {settleCourierData && (
          <div className="space-y-4">
            <div className="bg-[#161a38] rounded-xl p-4 border border-purple-500/25 text-xs space-y-1.5">
              <div className="flex justify-between text-slate-300">
                <span>Turnos 18:00–23:59 ({settleCourierData.nocheCount}):</span>
                <span>{formatCOP(settleCourierData.unsettledShifts.filter((s) => s.tipoTurno === 'NOCHE_18_24').reduce((a, b) => a + (Number(b.valorTurno) || 0), 0))}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Turnos 00:00–06:00 ({settleCourierData.madrugadaCount}):</span>
                <span>{formatCOP(settleCourierData.unsettledShifts.filter((s) => s.tipoTurno === 'MADRUGADA_00_06').reduce((a, b) => a + (Number(b.valorTurno) || 0), 0))}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Domicilios incluidos ({settleCourierData.payableOrders.length}):</span>
                <span>{formatCOP(settleCourierData.totalDomicilios)}</span>
              </div>
              {settleCourierData.excludedOrders.length > 0 && (
                <div className="flex justify-between text-slate-400">
                  <span>Domicilios borrados por administrador (excluidos):</span>
                  <span>{settleCourierData.excludedOrders.length}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black text-orange-400 border-t border-purple-500/20 pt-2">
                <span>TOTAL A PAGAR:</span>
                <span>{formatCOP(settleCourierData.totalPagar)}</span>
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
              <strong>Gasto Operativo (Nómina / Domiciliarios)</strong>.
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Notas (Opcional)</label>
              <input
                type="text"
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                placeholder="Ej: Pago semana 1, ajuste caja..."
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmSettlement}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl"
            >
              {busy ? 'Liquidando...' : 'Confirmar Liquidación y Pago'}
            </button>
          </div>
        )}
      </Modal>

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
