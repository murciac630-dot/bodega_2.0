import React, { useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  ExternalLink,
  FileText,
  MapPin,
  MessageSquareText,
  Navigation,
  Phone,
  Radio,
  Truck
} from 'lucide-react';
import { doc, increment, runTransaction } from 'firebase/firestore';
import ReceiptModal from '../components/ReceiptModal';
import { ConfirmModal, Modal, StatusBadge } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  SHIFT_TYPES,
  buildMapsDirectionsUrl,
  calcularRepartoFinanciero,
  calculateCourierSettlement,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  getDefaultShiftType,
  isWithinPeriod,
  nextConsecutivo
} from '../utils';

export default function DeliveriesView({
  orders,
  movements,
  config,
  activeOperator,
  showToast,
  activeShift,
  shiftControls,
  courierShifts = [],
  notificationState,
  onRequestNotifications
}) {
  const isDom = activeOperator.rol === 'Domiciliario';
  const canConfirmDelivery = isDom || activeOperator.rol === 'Administrador';
  const isAdmin = activeOperator.rol === 'Administrador';
  const canGenerateReceipt =
    activeOperator.rol === 'Administrador' || activeOperator.rol === 'Despachador';

  const [filterStatus, setFilterStatus] = useState('ALL');
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(null);
  const [deliverModalOrder, setDeliverModalOrder] = useState(null);
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('Efectivo');
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [selectedShiftType, setSelectedShiftType] = useState(() => getDefaultShiftType());
  const [busyOrderId, setBusyOrderId] = useState(null);
  const [saving, setSaving] = useState(false);

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (isDom && o.domiciliarioId !== activeOperator.id) return false;
      if (filterStatus !== 'ALL' && o.estado !== filterStatus) return false;
      return true;
    });
  }, [orders, isDom, activeOperator.id, filterStatus]);

  const efectivoEnManoHoy = useMemo(() => {
    if (!isDom) return 0;
    return orders
      .filter(
        (o) =>
          o.domiciliarioId === activeOperator.id &&
          o.estado === 'Entregado' &&
          isWithinPeriod(o.fechaEntrega || o.fecha, 'TODAY')
      )
      .reduce((acc, o) => acc + (Number(o.recaudoEfectivoEntrega) || 0), 0);
  }, [orders, isDom, activeOperator.id]);

  const courierSettlementPreview = useMemo(() => {
    if (!isDom) return null;
    return calculateCourierSettlement({
      shifts: courierShifts,
      orders,
      courierId: activeOperator.id
    });
  }, [isDom, courierShifts, orders, activeOperator.id]);

  const updateOrderStatus = async (order, newStatus) => {
    setBusyOrderId(order.id);
    try {
      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', order.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        if (snap.data().estado !== 'Pendiente') throw new Error('El pedido ya cambió de estado');
        tx.update(ref, { estado: newStatus });
      });
      showToast(`Pedido ${order.consecutivo} marcado como ${newStatus}`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error actualizando estado'), 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleConfirmDeliveryWithPayment = async () => {
    if (!canConfirmDelivery) {
      return showToast(
        'Solo el administrador o el domiciliario asignado puede confirmar entregas',
        'warning'
      );
    }
    if (!deliverModalOrder) return;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', deliverModalOrder.id);
      const movRef = doc(getColRef('movements'));
      const clientRef = deliverModalOrder.clienteId
        ? getDocRef('clients', deliverModalOrder.clienteId)
        : null;
      let finalPaymentMethod = deliveryPaymentMethod;

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Entregado' || liveOrder.estado === 'Anulado') {
          throw new Error('El pedido ya fue cerrado');
        }

        const pending = Math.max(0, Number(liveOrder.saldoPendiente) || 0);
        finalPaymentMethod =
          pending > 0 ? deliveryPaymentMethod : liveOrder.medioPago || deliveryPaymentMethod;
        const collected = finalPaymentMethod === 'Crédito' ? 0 : pending;

        if (collected > 0 && !clientRef) {
          throw new Error('El pedido con saldo pendiente debe tener un cliente vinculado');
        }

        const cashBefore =
          Number(
            liveOrder.montoPagadoEfectivo ??
              (liveOrder.medioPago === 'Efectivo' ? liveOrder.montoPagado : 0)
          ) || 0;
        const transferBefore =
          Number(
            liveOrder.montoPagadoTransferencia ??
              (liveOrder.medioPago === 'Transferencia' ? liveOrder.montoPagado : 0)
          ) || 0;

        tx.update(orderRef, {
          estado: 'Entregado',
          medioPago: finalPaymentMethod,
          montoPagado: (Number(liveOrder.montoPagado) || 0) + collected,
          montoPagadoEfectivo: cashBefore + (finalPaymentMethod === 'Efectivo' ? collected : 0),
          montoPagadoTransferencia:
            transferBefore + (finalPaymentMethod === 'Transferencia' ? collected : 0),
          recaudoEfectivoEntrega:
            (Number(liveOrder.recaudoEfectivoEntrega) || 0) +
            (finalPaymentMethod === 'Efectivo' ? collected : 0),
          saldoPendiente: pending - collected,
          fechaEntrega: nowIso,
          movimientoEntregaId: movRef.id
        });

        if (clientRef && collected > 0) {
          tx.update(clientRef, {
            saldoCxC: increment(-collected),
            ultimoAbonoPedidoId: deliverModalOrder.id
          });
        }

        const costPending =
          Number(liveOrder.total) > 0
            ? Math.round(
                (Number(liveOrder.costoTotalMercancia) || 0) * (pending / Number(liveOrder.total))
              )
            : 0;
        const split = calcularRepartoFinanciero(collected, costPending, config.porcentajeOperativo);

        tx.set(movRef, {
          consecutivo: nextConsecutivo('ENT'),
          tipo: collected > 0 ? 'ABONO_CLIENTE' : 'ENTREGA_CONFIRMADA',
          descripcion: `Entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) - Pago: ${finalPaymentMethod}`,
          monto: collected,
          costoReposicion: split.costoReposicion,
          montoOperativo: split.montoOperativo,
          montoUtilidad: split.montoUtilidad,
          medioPago: finalPaymentMethod,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: deliverModalOrder.id
        });
      });

      const orderConsecutivo = deliverModalOrder.consecutivo;
      setDeliverModalOrder(null);
      showToast(`Entrega ${orderConsecutivo} confirmada (${finalPaymentMethod})`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error confirmando entrega'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAnularOrder = async (order) => {
    if (!isAdmin) return showToast('Solo el administrador puede anular despachos', 'warning');
    if (!order) return;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', order.id);

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Anulado') throw new Error('El pedido ya fue anulado');

        const linkedMovementIds = [liveOrder.movimientoId, liveOrder.movimientoEntregaId].filter(
          Boolean
        );
        const legacyMovementIds = movements
          .filter(
            (movement) =>
              movement.referenciaId === order.id &&
              ['VENTA', 'VENTA_CREDITO', 'ABONO_CLIENTE', 'ENTREGA_CONFIRMADA'].includes(
                movement.tipo
              )
          )
          .map((movement) => movement.id);
        const paymentMovementIds = [
          ...new Set(linkedMovementIds.length ? linkedMovementIds : legacyMovementIds)
        ];

        if (Number(liveOrder.montoPagado) > 0 && paymentMovementIds.length === 0) {
          throw new Error(
            'No se puede anular: el pedido no tiene movimientos de pago vinculados. Solicita conciliación.'
          );
        }

        const paymentMovementSnaps = [];
        for (const movementId of paymentMovementIds) {
          paymentMovementSnaps.push(await tx.get(getDocRef('movements', movementId)));
        }

        const productQtyMap = new Map();
        for (const item of liveOrder.items || []) {
          const prev = productQtyMap.get(item.productId) || {
            nombre: item.nombre,
            cantidad: 0
          };
          productQtyMap.set(item.productId, {
            nombre: item.nombre || prev.nombre,
            cantidad: prev.cantidad + (Number(item.cantidad) || 0)
          });
        }

        const productSnaps = [];
        for (const [productId, entry] of productQtyMap.entries()) {
          const ref = getDocRef('products', productId);
          productSnaps.push({ ref, entry, snap: await tx.get(ref) });
        }

        const clientRef =
          liveOrder.clienteId && Number(liveOrder.saldoPendiente) > 0
            ? getDocRef('clients', liveOrder.clienteId)
            : null;
        const clientSnap = clientRef ? await tx.get(clientRef) : null;

        if (paymentMovementSnaps.some((snap) => !snap.exists())) {
          throw new Error(
            'No se puede anular: falta un movimiento de pago vinculado. Solicita conciliación.'
          );
        }

        const paidMovements = paymentMovementSnaps
          .map((snap) => ({ id: snap.id, ...snap.data() }))
          .filter(
            (movement) =>
              Number(movement.monto) > 0 && ['VENTA', 'ABONO_CLIENTE'].includes(movement.tipo)
          );

        const reversedTotal = paidMovements.reduce(
          (sum, movement) => sum + (Number(movement.monto) || 0),
          0
        );
        if (Math.round(reversedTotal) !== Math.round(Number(liveOrder.montoPagado) || 0)) {
          throw new Error(
            'No se puede anular: los movimientos vinculados no cuadran con el recaudo del pedido. Solicita conciliación.'
          );
        }

        productSnaps.forEach(({ snap, entry }) => {
          if (!snap.exists()) {
            throw new Error(
              `No se puede anular: falta el producto ${entry.nombre} en el inventario`
            );
          }
        });

        if (clientRef && !clientSnap.exists()) {
          throw new Error('No se puede anular: el cliente asociado ya no existe');
        }
        if (
          clientRef &&
          (Number(clientSnap.data().saldoCxC) || 0) < (Number(liveOrder.saldoPendiente) || 0)
        ) {
          throw new Error(
            'No se puede anular: la cartera del cliente es inferior al saldo pendiente del pedido. Solicita conciliación.'
          );
        }

        tx.update(orderRef, {
          estado: 'Anulado',
          fechaAnulacion: nowIso,
          anuladoPor: activeOperator.nombre
        });

        productSnaps.forEach(({ ref, entry, snap }) => {
          tx.update(ref, {
            stock: (Number(snap.data().stock) || 0) + entry.cantidad
          });
        });

        if (clientRef) {
          tx.update(clientRef, {
            saldoCxC:
              (Number(clientSnap.data().saldoCxC) || 0) - (Number(liveOrder.saldoPendiente) || 0)
          });
        }

        const reversals = paidMovements.length
          ? paidMovements
          : [
              {
                id: null,
                monto: 0,
                costoReposicion: 0,
                montoOperativo: 0,
                montoUtilidad: 0,
                medioPago: 'Sistema'
              }
            ];

        for (const payment of reversals) {
          const reversalRef = doc(getColRef('movements'));
          tx.set(reversalRef, {
            consecutivo: nextConsecutivo('ANU'),
            tipo: 'ANULACION',
            descripcion: `Contra-asiento por anulación de ${liveOrder.consecutivo} (${liveOrder.clienteNombre})${payment.id ? ` · Reverso de ${payment.id}` : ''}`,
            monto: Number(payment.monto) || 0,
            costoReposicion: Number(payment.costoReposicion) || 0,
            montoOperativo: Number(payment.montoOperativo) || 0,
            montoUtilidad: Number(payment.montoUtilidad) || 0,
            medioPago: payment.medioPago || 'Sistema',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id,
            movimientoRevertidoId: payment.id || null
          });
        }
      });

      setConfirmCancelOrder(null);
      showToast(`Pedido ${order.consecutivo} anulado con contra-asiento`, 'warning');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al anular pedido'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const renderGpsStatusBadge = () => {
    const status = shiftControls?.gpsStatus || 'idle';
    if (status === 'active') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
          <Radio className="w-3.5 h-3.5 animate-pulse" /> GPS en vivo (±{shiftControls?.accuracy ?? 0} m)
        </span>
      );
    }
    if (status === 'starting') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300">
          Conectando GPS...
        </span>
      );
    }
    if (status === 'denied') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300">
          Permiso GPS denegado en el navegador
        </span>
      );
    }
    if (status === 'unsupported' || status === 'error') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300">
          GPS sin señal temporal
        </span>
      );
    }
    return null;
  };

  const modalMapsUrl = deliverModalOrder
    ? buildMapsDirectionsUrl(deliverModalOrder.ubicacionUrl, deliverModalOrder.clienteDireccion)
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">
            {isDom ? `Mis Entregas (${activeOperator.nombre})` : 'Control de Entregas y Rutas'}
          </h2>
          <p className="text-sm text-slate-400">
            Seguimiento logístico, rutas en Maps y confirmación de recaudo
          </p>
        </div>

        <div className="flex gap-1 bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-semibold overflow-x-auto">
          {['ALL', 'Pendiente', 'En Ruta', 'Entregado', 'Anulado'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap ${
                filterStatus === st ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              {st === 'ALL' ? 'Todos' : st}
            </button>
          ))}
        </div>
      </div>

      {isDom && (
        <div className="space-y-3">
          <div className="bg-[#0f1229] border border-purple-500/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-orange-400" /> Control de Turno y GPS
                </span>
                {activeShift && renderGpsStatusBadge()}
              </div>
              {activeShift ? (
                <p className="text-xs text-slate-300">
                  En curso: <strong className="text-white">{SHIFT_TYPES[activeShift.tipoTurno]?.label}</strong> ·{' '}
                  Base <strong className="text-orange-300">{formatCOP(activeShift.valorTurno)}</strong> ·{' '}
                  Inicio {formatDateTime(activeShift.inicioAt)}
                </p>
              ) : (
                <p className="text-xs text-slate-400">
                  Inicia tu turno para activar el seguimiento GPS en mapa y registrar tu jornada.
                </p>
              )}
            </div>

            {activeShift ? (
              <button
                type="button"
                disabled={shiftControls?.shiftBusy}
                onClick={() => shiftControls?.endShift()}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold shrink-0"
              >
                {shiftControls?.shiftBusy ? 'Cerrando...' : 'Finalizar Turno'}
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedShiftType}
                  onChange={(e) => setSelectedShiftType(e.target.value)}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-semibold text-white"
                >
                  <option value="NOCHE_18_24">
                    18:00 - 23:59 ({formatCOP(config?.tarifaTurnoNoche ?? 50000)})
                  </option>
                  <option value="MADRUGADA_00_06">
                    00:00 - 06:00 ({formatCOP(config?.tarifaTurnoMadrugada ?? 70000)})
                  </option>
                </select>
                <button
                  type="button"
                  disabled={shiftControls?.shiftBusy}
                  onClick={() => shiftControls?.startShift(selectedShiftType)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold"
                >
                  {shiftControls?.shiftBusy ? 'Iniciando...' : 'Iniciar Turno'}
                </button>
              </div>
            )}
          </div>

          {notificationState && notificationState !== 'granted' && notificationState !== 'unsupported' && (
            <div className="bg-purple-500/15 border border-purple-500/35 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-purple-100 flex items-center gap-2">
                <Bell className="w-4 h-4 text-orange-400 shrink-0" />
                {notificationState === 'denied'
                  ? 'Las notificaciones del navegador están bloqueadas; habilítalas en el candado de la barra de dirección para recibir alertas.'
                  : 'Activa las notificaciones push para enterarte al instante cuando te asignen un pedido.'}
              </span>
              {notificationState !== 'denied' && (
                <button
                  type="button"
                  onClick={onRequestNotifications}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold"
                >
                  Activar Alertas
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-gradient-to-r from-purple-700/90 to-orange-600/90 text-white p-5 rounded-2xl shadow-xl border border-orange-400/30 flex items-center justify-between">
              <div>
                <p className="text-orange-100 text-xs uppercase font-bold tracking-wider">
                  Recaudo Hoy (Efectivo a Caja)
                </p>
                <p className="text-3xl font-black mt-1">{formatCOP(efectivoEnManoHoy)}</p>
              </div>
              <Truck className="w-11 h-11 text-orange-200" />
            </div>

            {courierSettlementPreview && (
              <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/25 flex items-center justify-between">
                <div>
                  <p className="text-purple-300 text-xs uppercase font-bold tracking-wider">
                    Acumulado Pendiente por Liquidar
                  </p>
                  <p className="text-3xl font-black text-emerald-400 mt-1">
                    {formatCOP(courierSettlementPreview.totalPagar)}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Turnos: {formatCOP(courierSettlementPreview.totalTurnos)} · Domicilios:{' '}
                    {formatCOP(courierSettlementPreview.totalDomicilios)} (
                    {courierSettlementPreview.payableOrders.length} domicilios)
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleOrders.length === 0 ? (
          <div className="md:col-span-2 bg-[#0f1229] p-10 rounded-2xl border border-purple-500/20 text-center text-slate-500">
            No hay entregas en esta vista.
          </div>
        ) : (
          visibleOrders.map((o) => {
            const pendingAmount = Math.max(0, Number(o.saldoPendiente) || 0);
            const isBusy = busyOrderId === o.id;
            const mapsUrl = buildMapsDirectionsUrl(o.ubicacionUrl, o.clienteDireccion);
            return (
              <div
                key={o.id}
                className="bg-[#0f1229] rounded-2xl border border-purple-500/20 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded-md">
                      {o.consecutivo}
                    </span>
                    <StatusBadge status={o.estado} />
                  </div>
                  <h4 className="font-bold text-white mt-2">{o.clienteNombre}</h4>
                  {o.clienteDireccion && (
                    <p className="text-xs text-slate-300 flex items-center gap-1 mt-1">
                      <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" /> {o.clienteDireccion}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 mt-1.5">
                    {o.clienteTelefono && (
                      <a
                        href={`tel:${o.clienteTelefono}`}
                        className="text-xs text-purple-300 hover:text-orange-300 inline-flex items-center gap-1"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" /> {o.clienteTelefono}
                      </a>
                    )}
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" /> Abrir ruta en Maps{' '}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">
                    {formatDateTime(o.fecha)} · Domiciliario:{' '}
                    <strong className="text-slate-200">{o.domiciliario}</strong>
                    {Number(o.domicilioCosto) > 0 && (
                      <span className="text-purple-300">
                        {' '}
                        · Domi: {formatCOP(o.domicilioCosto)}
                      </span>
                    )}
                  </p>

                  <div className="mt-2.5 bg-[#161a38] rounded-xl p-2.5 text-xs space-y-1 border border-purple-500/15">
                    {(o.items || []).map((it, idx) => (
                      <div key={idx} className="flex justify-between text-slate-300">
                        <span>
                          {it.cantidad}x {it.nombre}
                        </span>
                        <span className="font-semibold text-white">
                          {formatCOP(it.precioUnitario * it.cantidad)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {o.observaciones && (
                    <div className="mt-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-100 flex items-start gap-2">
                      <MessageSquareText className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <p className="break-words">{o.observaciones}</p>
                    </div>
                  )}
                </div>

                <div className="border-t border-purple-500/15 pt-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {pendingAmount > 0 ? (
                      <>
                        <p className="text-xs text-amber-300 font-semibold">
                          Por cobrar ({o.medioPago})
                        </p>
                        <p className="font-black text-orange-400 text-lg">
                          {formatCOP(pendingAmount)}
                        </p>
                        {Number(o.montoPagado) > 0 && (
                          <p className="text-[11px] text-slate-400">
                            Total: {formatCOP(o.total)} · Abonado: {formatCOP(o.montoPagado)}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-emerald-400 font-semibold">
                          Pagado ({o.medioPago})
                        </p>
                        <p className="font-black text-white text-lg">{formatCOP(o.total)}</p>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canGenerateReceipt && (
                      <button
                        type="button"
                        onClick={() => setReceiptOrder(o)}
                        className="px-3 py-2 bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-purple-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" /> Comprobante
                      </button>
                    )}
                    {o.estado === 'Pendiente' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateOrderStatus(o, 'En Ruta')}
                        className="px-3 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
                      >
                        {isBusy ? 'Actualizando...' : 'Salir a Ruta'}
                      </button>
                    )}
                    {canConfirmDelivery && (o.estado === 'Pendiente' || o.estado === 'En Ruta') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setDeliverModalOrder(o);
                          setDeliveryPaymentMethod(o.medioPago || 'Efectivo');
                        }}
                        className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
                      >
                        Confirmar Entrega
                      </button>
                    )}
                    {isAdmin && o.estado !== 'Anulado' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmCancelOrder(o)}
                        className="px-3 py-2 bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-bold rounded-xl hover:bg-rose-500/25"
                      >
                        Anular
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <Modal
        isOpen={!!deliverModalOrder}
        onClose={() => !saving && setDeliverModalOrder(null)}
        title={`Confirmar Entrega ${deliverModalOrder?.consecutivo || ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            Cliente: <strong className="text-white">{deliverModalOrder?.clienteNombre}</strong>
            <br />
            Saldo por cobrar:{' '}
            <strong className="text-orange-400">
              {formatCOP(deliverModalOrder?.saldoPendiente || 0)}
            </strong>
          </p>
          {modalMapsUrl && (
            <a
              href={modalMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-lg"
            >
              <Navigation className="w-3.5 h-3.5" /> Abrir ruta en Maps{' '}
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {deliverModalOrder?.observaciones && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-100 flex items-start gap-2">
              <MessageSquareText className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <p className="break-words">{deliverModalOrder.observaciones}</p>
            </div>
          )}
          {(Number(deliverModalOrder?.saldoPendiente) || 0) > 0 ? (
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-2">
                ¿Cómo paga el saldo pendiente?
              </label>
              <div className="grid grid-cols-3 gap-2">
                {['Efectivo', 'Transferencia', 'Crédito'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDeliveryPaymentMethod(m)}
                    className={`py-2.5 rounded-xl text-xs font-bold border ${
                      deliveryPaymentMethod === m
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-[#161a38] text-slate-300 border-purple-500/25'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-emerald-300">
              Este despacho no tiene saldo pendiente. Se conservará el medio de pago ya registrado.
            </p>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleConfirmDeliveryWithPayment}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Confirmando...' : 'Marcar como Entregado'}
          </button>
        </div>
      </Modal>

      {canGenerateReceipt && (
        <ReceiptModal
          isOpen={!!receiptOrder}
          onClose={() => setReceiptOrder(null)}
          order={receiptOrder}
          config={config}
          showToast={showToast}
        />
      )}

      <ConfirmModal
        isOpen={!!confirmCancelOrder}
        onClose={() => setConfirmCancelOrder(null)}
        onConfirm={() => handleAnularOrder(confirmCancelOrder)}
        title="Anular Despacho (Contra-asiento)"
        message={`¿Confirmas anular el pedido ${confirmCancelOrder?.consecutivo || ''}? El stock regresará al inventario y se registrará un contra-asiento inmutable.`}
        confirmLabel="Sí, Anular"
        busy={saving}
      />
    </div>
  );
}
