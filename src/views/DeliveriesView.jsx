import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Navigation,
  NotebookPen,
  Phone,
  Radio,
  ShieldCheck,
  Trash2,
  Truck,
  Wallet,
  X
} from 'lucide-react';
import { doc, increment, runTransaction, writeBatch } from 'firebase/firestore';
import EditOrderModal from '../components/EditOrderModal';
import PaymentProofModal from '../components/PaymentProofModal';
import ReceiptModal from '../components/ReceiptModal';
import { ConfirmModal, Modal, StatusBadge } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  SHIFT_TYPES,
  buildClientWhatsAppChatUrl,
  buildMapsDirectionsUrl,
  calcularRepartoFinanciero,
  calculateCourierSettlement,
  compareOrdersForDeliveryRoute,
  computeCourierRouteMap,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  getCourierDeliveryInstruction,
  getDefaultShiftType,
  getOrderExpectedDeliveryCollection,
  isActiveDeliveryOrder,
  isWithinPeriod,
  nextConsecutivo,
  sanitizeLocationUrl
} from '../utils';
import { buildActivityLogPayload, captureCurrentPosition } from '../utils/activityLog';
import { compressPaymentProofImage } from '../utils/imageProof';

export default function DeliveriesView({
  orders,
  movements,
  products = [],
  clients = [],
  staff = [],
  config,
  activeOperator,
  showToast,
  activeShift,
  shiftControls,
  courierShifts = []
}) {
  const isDom = activeOperator.rol === 'Domiciliario';
  const isDesp = activeOperator.rol === 'Despachador';
  const isAdmin = activeOperator.rol === 'Administrador';
  const canGenerateReceipt = isAdmin || isDesp;
  const canReorderRoutes = isAdmin || isDesp;
  const canResolveNovelties = isAdmin || isDesp;
  const canEditUndeliveredOrder = isAdmin || isDesp;
  const canOrderBeConfirmedByOperator = (o) =>
    isDom || isAdmin || (isDesp && (o.tipoEntrega === 'DELIVERY_APP' || o.tipoEntrega === 'RETIRO_BODEGA'));

  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterCourierId, setFilterCourierId] = useState('ALL');
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(null);
  const [confirmDeleteAnnulledOrder, setConfirmDeleteAnnulledOrder] = useState(null);
  const [editAnnulledOrder, setEditAnnulledOrder] = useState(null);
  const [editOrderTarget, setEditOrderTarget] = useState(null);
  const [annulledForm, setAnnulledForm] = useState({
    clienteId: '',
    clienteNombre: '',
    clienteDireccion: '',
    clienteTelefono: '',
    domiciliarioId: '',
    domicilioCosto: '0',
    ubicacionUrl: '',
    observaciones: '',
    notasEntrega: ''
  });

  const [deliverModalOrder, setDeliverModalOrder] = useState(null);
  const [confirmMode, setConfirmMode] = useState('COMPLETO');
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('Efectivo');
  const [receivedAmount, setReceivedAmount] = useState('0');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [compressingProof, setCompressingProof] = useState(false);

  const [supportModalOrder, setSupportModalOrder] = useState(null);
  const [supportProofDataUrl, setSupportProofDataUrl] = useState('');
  const [compressingSupportProof, setCompressingSupportProof] = useState(false);

  const [adjustModalOrder, setAdjustModalOrder] = useState(null);
  const [adjustClientId, setAdjustClientId] = useState('');
  const [adjustMethod, setAdjustMethod] = useState('Efectivo');
  const [adjustCollectedAmount, setAdjustCollectedAmount] = useState('0');
  const [adjustShortfallMode, setAdjustShortfallMode] = useState('CREDITO');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustProofDataUrl, setAdjustProofDataUrl] = useState('');
  const [compressingAdjustProof, setCompressingAdjustProof] = useState(false);

  const [receiptOrder, setReceiptOrder] = useState(null);
  const [proofViewOrder, setProofViewOrder] = useState(null);
  const [selectedShiftType, setSelectedShiftType] = useState(() => getDefaultShiftType());
  const [busyOrderId, setBusyOrderId] = useState(null);
  const [saving, setSaving] = useState(false);

  const couriersList = useMemo(
    () => staff.filter((m) => m.rol === 'Domiciliario' && m.uid === m.id),
    [staff]
  );

  const noveltiesOrders = useMemo(
    () => orders.filter((o) => o.novedadPendiente && o.estado !== 'Anulado'),
    [orders]
  );

  const routeMap = useMemo(() => computeCourierRouteMap(orders), [orders]);

  const visibleOrders = useMemo(() => {
    return orders
      .filter((o) => {
        if (isDom && o.domiciliarioId !== activeOperator.id) return false;
        if (!isDom && filterCourierId !== 'ALL') {
          if (filterCourierId === '__DELIVERY_APP__') {
            if (o.tipoEntrega !== 'DELIVERY_APP') return false;
          } else if (o.domiciliarioId !== filterCourierId) {
            return false;
          }
        }
        if (filterStatus === 'NOVEDADES') {
          return Boolean(o.novedadPendiente) && o.estado !== 'Anulado';
        }
        if (filterStatus !== 'ALL' && o.estado !== filterStatus) return false;
        return true;
      })
      .sort(compareOrdersForDeliveryRoute);
  }, [orders, isDom, activeOperator.id, filterCourierId, filterStatus]);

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

  const handleMoveRouteStop = async (order, direction) => {
    if (!canReorderRoutes || !order?.domiciliarioId) return;
    const courierOrders = orders
      .filter((o) => o.domiciliarioId === order.domiciliarioId && isActiveDeliveryOrder(o))
      .sort(compareOrdersForDeliveryRoute);

    const idx = courierOrders.findIndex((o) => o.id === order.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= courierOrders.length) return;

    const reordered = [...courierOrders];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    setBusyOrderId(order.id);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      reordered.forEach((item, posIdx) => {
        batch.update(getDocRef('orders', item.id), {
          ordenRuta: posIdx + 1,
          ordenRutaActualizadoAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });
      });
      batch.set(
        doc(getColRef('activityLogs')),
        buildActivityLogPayload({
          operator: activeOperator,
          accion: 'RUTA_REORDENADA',
          categoria: 'DESPACHOS',
          descripcion: `Ruta reordenada: ${order.consecutivo} movido a Parada #${targetIdx + 1}`,
          referenciaId: order.id,
          referenciaCodigo: order.consecutivo,
          config,
          fecha: nowIso
        })
      );
      await batch.commit();
      showToast(`Ruta actualizada: ${order.consecutivo} ahora es Parada #${targetIdx + 1}`);
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible reorganizar la ruta', 'Reordenar ruta'),
        'error'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const updateOrderStatus = async (order, newStatus) => {
    setBusyOrderId(order.id);
    try {
      const { coords, gpsEstado } =
        newStatus === 'En Ruta'
          ? await captureCurrentPosition({
              fallbackCoords: shiftControls?.getCachedCoords?.(),
              timeoutMs: 4000
            })
          : { coords: null, gpsEstado: null };
      const nowIso = new Date().toISOString();

      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', order.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        if (snap.data().estado !== 'Pendiente') throw new Error('El pedido ya cambió de estado');
        tx.update(ref, {
          estado: newStatus,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });
        tx.set(
          doc(getColRef('activityLogs')),
          buildActivityLogPayload({
            operator: activeOperator,
            accion: newStatus === 'En Ruta' ? 'SALIR_A_RUTA' : 'CAMBIO_ESTADO',
            categoria: newStatus === 'En Ruta' ? 'GPS_DOMICILIARIO' : 'DESPACHOS',
            descripcion: `Pedido ${order.consecutivo} (${order.clienteNombre || 'Cliente'}) marcado como ${newStatus} por ${activeOperator.nombre}`,
            referenciaId: order.id,
            referenciaCodigo: order.consecutivo,
            coords,
            gpsEstado,
            config,
            fecha: nowIso
          })
        );
      });
      showToast(`Pedido ${order.consecutivo} marcado como ${newStatus}`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error actualizando estado', 'Salir a ruta'), 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const openDeliverModal = (order) => {
    const { valorEsperado, medioEsperado } = getOrderExpectedDeliveryCollection(order);
    setDeliverModalOrder(order);
    setConfirmMode('COMPLETO');
    setDeliveryPaymentMethod(medioEsperado);
    setReceivedAmount(String(valorEsperado));
    setDeliveryNotes('');
    setProofDataUrl('');
    setCompressingProof(false);
  };

  const handleProofUpload = async (event, setter, setBusyFlag) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusyFlag(true);
    try {
      const { dataUrl } = await compressPaymentProofImage(file);
      setter(dataUrl);
      showToast('Soporte fotográfico cargado');
    } catch (err) {
      showToast(err?.message || 'Error al cargar la fotografía', 'warning');
    } finally {
      setBusyFlag(false);
    }
  };

  const deliverInstruction = useMemo(
    () => getCourierDeliveryInstruction(deliverModalOrder),
    [deliverModalOrder]
  );

  const deliverExpected = useMemo(
    () => getOrderExpectedDeliveryCollection(deliverModalOrder),
    [deliverModalOrder]
  );

  const deliverEffectiveMethod =
    confirmMode === 'COMPLETO' ? deliverExpected.medioEsperado : deliveryPaymentMethod;
  const deliverRawAmountNum = Number(receivedAmount);
  const deliverEffectiveAmount =
    deliverEffectiveMethod === 'Crédito'
      ? 0
      : Number.isFinite(deliverRawAmountNum)
        ? Math.max(0, Math.round(deliverRawAmountNum))
        : NaN;

  const openSupportModal = (order) => {
    setSupportModalOrder(order);
    setSupportProofDataUrl('');
    setCompressingSupportProof(false);
  };

  const handleAttachBodegaSupport = async (event) => {
    event.preventDefault();
    if (!supportModalOrder || !(isAdmin || isDesp)) return;
    if (!supportProofDataUrl) {
      return showToast('Debes seleccionar o tomar la fotografía del soporte de pago', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', supportModalOrder.id);
      const adjustMovRef = doc(getColRef('movements'));
      const logRef = doc(getColRef('activityLogs'));
      let resultPending = 0;

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado !== 'Pendiente' && liveOrder.estado !== 'En Ruta') {
          throw new Error('Solo se puede cargar soporte en bodega a pedidos activos');
        }

        const pendingBefore = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const paidBefore = Math.max(0, Math.round(Number(liveOrder.montoPagado) || 0));
        const cashBefore =
          Number(
            liveOrder.montoPagadoEfectivo ??
              (liveOrder.medioPago === 'Efectivo' ? paidBefore : 0)
          ) || 0;
        const transferBefore =
          Number(
            liveOrder.montoPagadoTransferencia ??
              (liveOrder.medioPago === 'Transferencia' ? paidBefore : 0)
          ) || 0;

        resultPending = pendingBefore;
        const deltaCashToTransfer = cashBefore > 0 ? cashBefore : 0;
        const nextCash = deltaCashToTransfer > 0 ? 0 : cashBefore;
        const nextTransfer = deltaCashToTransfer > 0 ? paidBefore : transferBefore;
        const nextMedioPago =
          pendingBefore === 0 || deltaCashToTransfer > 0 || transferBefore > 0
            ? 'Transferencia'
            : liveOrder.medioPago || 'Efectivo';
        const prevAdjustIds = Array.isArray(liveOrder.movimientosAjusteIds)
          ? liveOrder.movimientosAjusteIds
          : [];

        tx.set(getDocRef('paymentProofs', supportModalOrder.id), {
          orderId: supportModalOrder.id,
          dataUrl: supportProofDataUrl,
          mimeType: 'image/jpeg',
          subidoPor: activeOperator.nombre,
          subidoPorId: activeOperator.id,
          rol: activeOperator.rol,
          fecha: nowIso
        });

        tx.update(orderRef, {
          tieneSoportePago: true,
          soporteCargadoEnBodega: true,
          soportePagoSubidoAt: nowIso,
          soportePagoSubidoPor: activeOperator.nombre,
          soportePagoSubidoRol: activeOperator.rol,
          valorEsperadoEntrega: pendingBefore,
          medioEsperadoEntrega: pendingBefore === 0 ? 'Transferencia' : 'Efectivo',
          medioPago: nextMedioPago,
          montoPagadoEfectivo: nextCash,
          montoPagadoTransferencia: nextTransfer,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...(deltaCashToTransfer > 0
            ? { movimientosAjusteIds: [...prevAdjustIds, adjustMovRef.id] }
            : {})
        });

        if (deltaCashToTransfer > 0) {
          tx.set(adjustMovRef, {
            consecutivo: nextConsecutivo('AJU'),
            tipo: 'AJUSTE_PEDIDO',
            descripcion: `Soporte transferencia cargado en bodega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) · Reclasificado de Efectivo a Transferencia`,
            observaciones: '',
            monto: 0,
            deltaEfectivo: -deltaCashToTransfer,
            deltaTransferencia: deltaCashToTransfer,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: 'Transferencia',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: supportModalOrder.id
          });
        }

        tx.set(
          logRef,
          buildActivityLogPayload({
            operator: activeOperator,
            accion: 'SOPORTE_CARGADO',
            categoria: 'ENTREGAS',
            descripcion: `Soporte de pago cargado en bodega para ${liveOrder.consecutivo} (${liveOrder.clienteNombre})`,
            referenciaId: supportModalOrder.id,
            referenciaCodigo: liveOrder.consecutivo,
            config,
            fecha: nowIso
          })
        );
      });

      const targetOrderCode = supportModalOrder.consecutivo;
      setSupportModalOrder(null);
      setSupportProofDataUrl('');
      showToast(
        resultPending > 0
          ? `Soporte guardado para ${targetOrderCode}. El domiciliario verá: COBRAR EXCEDENTE (${formatCOP(resultPending)})`
          : `Soporte guardado para ${targetOrderCode}. El domiciliario verá: SOLO ENTREGAR`
      );
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible cargar el soporte de pago', 'Cargar soporte'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeliveryWithPayment = async () => {
    if (!deliverModalOrder) return;
    if (!canOrderBeConfirmedByOperator(deliverModalOrder)) {
      return showToast('No tienes permisos para confirmar este pedido', 'warning');
    }

    if (Number.isNaN(deliverEffectiveAmount) || deliverEffectiveAmount < 0) {
      return showToast('Ingresa un valor recibido válido mayor o igual a cero', 'warning');
    }

    const isShortfall = deliverEffectiveAmount < deliverExpected.valorEsperado;
    const isMethodChanged =
      deliverExpected.valorEsperado > 0 &&
      deliverEffectiveMethod !== deliverExpected.medioEsperado;
    const cleanNotes = deliveryNotes.trim().slice(0, 500);

    if (confirmMode === 'NOVEDAD' && (isShortfall || isMethodChanged) && !cleanNotes) {
      return showToast(
        'Por favor describe la novedad en el bloc de notas (por qué cambió el valor o medio de pago)',
        'warning'
      );
    }

    const needsNewTransferProof =
      deliverEffectiveMethod === 'Transferencia' &&
      deliverEffectiveAmount > 0 &&
      (!deliverModalOrder.tieneSoportePago ||
        !deliverModalOrder.soporteCargadoEnBodega ||
        deliverInstruction.type === 'COBRAR_EXCEDENTE' ||
        deliverInstruction.type === 'SOLO_ENTREGAR');

    if (needsNewTransferProof && !proofDataUrl) {
      return showToast(
        'Debes cargar la fotografía del soporte de transferencia para confirmar el pedido como entregado',
        'warning'
      );
    }

    setSaving(true);
    try {
      let gpsCapture = { coords: null, gpsEstado: null };
      if (isDom) {
        gpsCapture = await captureCurrentPosition({
          fallbackCoords: shiftControls?.getCachedCoords?.() || null,
          timeoutMs: 2500
        });
      }
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', deliverModalOrder.id);
      const movRef = doc(getColRef('movements'));
      const saldoMovRef = doc(getColRef('movements'));
      const logRef = doc(getColRef('activityLogs'));

      let toastMessage = '';
      let toastType = 'success';

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Entregado' || liveOrder.estado === 'Anulado') {
          throw new Error('El pedido ya fue cerrado');
        }

        const clientRef = liveOrder.clienteId ? getDocRef('clients', liveOrder.clienteId) : null;
        const liveClientSnap = !isDom && clientRef ? await tx.get(clientRef) : null;

        const { valorEsperado: liveExpected, medioEsperado: liveExpectedMethod } =
          getOrderExpectedDeliveryCollection(liveOrder);
        const pendingBefore = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const paidBefore = Math.max(0, Math.round(Number(liveOrder.montoPagado) || 0));
        const finalMethod =
          confirmMode === 'COMPLETO' ? liveExpectedMethod : deliveryPaymentMethod;
        const finalAmount =
          finalMethod === 'Crédito' ? 0 : Math.max(0, Math.round(deliverEffectiveAmount));

        let cashBefore =
          typeof liveOrder.montoPagadoEfectivo === 'number'
            ? liveOrder.montoPagadoEfectivo
            : liveOrder.medioPago === 'Efectivo'
              ? paidBefore
              : 0;
        const transferBefore =
          typeof liveOrder.montoPagadoTransferencia === 'number'
            ? liveOrder.montoPagadoTransferencia
            : liveOrder.medioPago === 'Transferencia'
              ? paidBefore
              : 0;
        if (Math.round(cashBefore + transferBefore) !== paidBefore) {
          cashBefore = Math.max(0, paidBefore - transferBefore);
        }

        let nextSaldoPendiente = pendingBefore;
        let nextMontoPagado = paidBefore;
        let nextCash = cashBefore;
        let nextTransfer = transferBefore;
        let nextMedioPago =
          liveOrder.medioPago && liveOrder.medioPago !== 'Mixto'
            ? liveOrder.medioPago
            : finalMethod;
        let nextRecaudoEfectivo = Number(liveOrder.recaudoEfectivoEntrega) || 0;
        let collectedForOrder = 0;
        let creditSurplus = 0;
        let flagNovelty = false;

        if (pendingBefore === 0) {
          if (finalMethod === 'Efectivo') {
            nextRecaudoEfectivo += finalAmount;
          }
          if (liveExpected === 0) {
            if (finalAmount === 0) {
              creditSurplus = 0;
            } else if (clientRef) {
              creditSurplus = finalAmount;
            } else {
              flagNovelty = true;
            }
          } else {
            const sameMethod = finalMethod === liveExpectedMethod;
            if (sameMethod && finalAmount >= liveExpected) {
              creditSurplus = Math.max(0, finalAmount - liveExpected);
              if (creditSurplus > 0 && !clientRef) {
                flagNovelty = true;
                creditSurplus = 0;
              }
            } else {
              flagNovelty = true;
            }
          }
        } else {
          if (finalMethod === 'Crédito') {
            collectedForOrder = 0;
            if (liveExpectedMethod !== 'Crédito' || cleanNotes) {
              flagNovelty = true;
            }
          } else {
            if (!clientRef) {
              throw new Error('El pedido con saldo pendiente debe tener un cliente vinculado');
            }
            collectedForOrder = Math.min(pendingBefore, finalAmount);
            creditSurplus = Math.max(0, finalAmount - pendingBefore);
            nextSaldoPendiente = pendingBefore - collectedForOrder;
            nextMontoPagado = paidBefore + collectedForOrder;
            if (finalMethod === 'Efectivo') {
              nextCash += collectedForOrder;
              nextRecaudoEfectivo += finalAmount;
            } else if (finalMethod === 'Transferencia') {
              nextTransfer += collectedForOrder;
            }
            nextMedioPago = finalMethod;
            if (finalAmount < liveExpected) {
              flagNovelty = true;
            }
          }
        }

        if (confirmMode === 'NOVEDAD' && cleanNotes && !flagNovelty && creditSurplus === 0) {
          flagNovelty =
            finalAmount !== liveExpected ||
            (liveExpected > 0 && finalMethod !== liveExpectedMethod);
        }

        const hasExactConfirmation =
          !flagNovelty &&
          finalAmount === liveExpected &&
          (liveExpected === 0 || finalMethod === liveExpectedMethod);

        const orderUpdatePatch = {
          estado: 'Entregado',
          ordenRuta: null,
          medioPago: nextMedioPago,
          montoPagado: nextMontoPagado,
          montoPagadoEfectivo: nextCash,
          montoPagadoTransferencia: nextTransfer,
          recaudoEfectivoEntrega: nextRecaudoEfectivo,
          saldoPendiente: nextSaldoPendiente,
          fechaEntrega: nowIso,
          movimientoEntregaId: movRef.id,
          confirmacionValorCompleto: hasExactConfirmation,
          valorRecibidoEntrega: finalAmount,
          medioRecibidoEntrega: finalMethod,
          notasEntrega: cleanNotes,
          novedadPendiente: flagNovelty,
          novedadResumen: flagNovelty ? `${formatCOP(finalAmount)} (${finalMethod})` : '',
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...(proofDataUrl
            ? {
                tieneSoportePago: true,
                soportePagoSubidoAt: nowIso,
                soportePagoSubidoPor: activeOperator.nombre,
                soportePagoSubidoRol: activeOperator.rol
              }
            : {}),
          ...(creditSurplus > 0
            ? {
                excedenteSaldoAFavor:
                  (Number(liveOrder.excedenteSaldoAFavor) || 0) + creditSurplus,
                movimientoSaldoAFavorId: saldoMovRef.id
              }
            : {}),
          ...(flagNovelty
            ? {
                novedadEntrega: {
                  pendienteRevision: true,
                  valorEsperado: liveExpected,
                  valorRecibido: finalAmount,
                  medioEsperado: liveExpectedMethod,
                  medioRecibido: finalMethod,
                  nota: cleanNotes || 'Diferencia reportada al entregar',
                  reportadoPor: activeOperator.nombre,
                  reportadoPorId: activeOperator.id,
                  fecha: nowIso
                }
              }
            : {})
        };

        tx.update(orderRef, orderUpdatePatch);

        // Actualización atómica sin lectura previa para domiciliarios (sin lectura PII sobre clientes).
        if (clientRef && (collectedForOrder > 0 || creditSurplus > 0)) {
          const clientPatch = { ultimoAbonoPedidoId: deliverModalOrder.id };
          if (collectedForOrder > 0) {
            if (!isDom && liveClientSnap?.exists()) {
              const liveCxC = Math.max(0, Math.round(Number(liveClientSnap.data()?.saldoCxC) || 0));
              const safeReduction = Math.min(liveCxC, collectedForOrder);
              if (safeReduction > 0) {
                clientPatch.saldoCxC = liveCxC - safeReduction;
              }
            } else {
              clientPatch.saldoCxC = increment(-collectedForOrder);
            }
          }
          if (creditSurplus > 0) clientPatch.saldoAFavor = increment(creditSurplus);
          tx.update(clientRef, clientPatch);
        }

        if (proofDataUrl) {
          tx.set(getDocRef('paymentProofs', deliverModalOrder.id), {
            orderId: deliverModalOrder.id,
            dataUrl: proofDataUrl,
            mimeType: 'image/jpeg',
            subidoPor: activeOperator.nombre,
            subidoPorId: activeOperator.id,
            rol: activeOperator.rol,
            fecha: nowIso
          });
        }

        const costPending =
          Number(liveOrder.total) > 0
            ? Math.round(
                (Number(liveOrder.costoTotalMercancia) || 0) *
                  (collectedForOrder / Number(liveOrder.total))
              )
            : 0;
        const split = calcularRepartoFinanciero(
          collectedForOrder,
          costPending,
          config.porcentajeOperativo
        );

        tx.set(movRef, {
          consecutivo: nextConsecutivo('ENT'),
          tipo: collectedForOrder > 0 ? 'ABONO_CLIENTE' : 'ENTREGA_CONFIRMADA',
          descripcion: `Entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) - Recibido: ${formatCOP(finalAmount)} (${finalMethod})${flagNovelty ? ' [CON NOVEDAD]' : ''}${cleanNotes ? ` | Nota: ${cleanNotes}` : ''}`,
          observaciones: cleanNotes,
          monto: collectedForOrder,
          costoReposicion: split.costoReposicion,
          montoOperativo: split.montoOperativo,
          montoUtilidad: split.montoUtilidad,
          medioPago: finalMethod,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: deliverModalOrder.id
        });

        if (creditSurplus > 0) {
          tx.set(saldoMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Excedente abonado a saldo a favor del cliente ${liveOrder.clienteNombre} (${liveOrder.consecutivo})`,
            observaciones: cleanNotes,
            monto: creditSurplus,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: finalMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: deliverModalOrder.id,
            clienteId: liveOrder.clienteId
          });
        }

        tx.set(
          logRef,
          buildActivityLogPayload({
            operator: activeOperator,
            accion: 'ENTREGA_CONFIRMADA',
            categoria: isDom ? 'GPS_DOMICILIARIO' : 'ENTREGAS',
            descripcion: `Entrega confirmada ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) · Recibido: ${formatCOP(finalAmount)} (${finalMethod})${flagNovelty ? ' [CON NOVEDAD]' : ''}`,
            referenciaId: deliverModalOrder.id,
            referenciaCodigo: liveOrder.consecutivo,
            coords: gpsCapture.coords,
            gpsEstado: gpsCapture.gpsEstado,
            config,
            fecha: nowIso
          })
        );

        if (flagNovelty) {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada con novedad reportada al despachador/administrador`;
          toastType = 'warning';
        } else if (creditSurplus > 0) {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada (+${formatCOP(creditSurplus)} abonado a saldo a favor del cliente)`;
        } else {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada (${finalMethod})`;
        }
      });

      setDeliverModalOrder(null);
      showToast(toastMessage, toastType);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error confirmando entrega', 'Confirmar entrega'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const openAdjustModal = (order) => {
    const { valorEsperado } = getOrderExpectedDeliveryCollection(order);
    const defaultCollected =
      order.novedadEntrega?.valorRecibido !== undefined
        ? Number(order.novedadEntrega.valorRecibido)
        : Number(order.montoPagado) || valorEsperado;
    const defaultMethod =
      order.novedadEntrega?.medioRecibido || order.medioPago || 'Efectivo';

    setAdjustModalOrder(order);
    setAdjustClientId(order.clienteId || '');
    setAdjustMethod(defaultMethod);
    setAdjustCollectedAmount(defaultMethod === 'Crédito' ? '0' : String(defaultCollected));
    setAdjustShortfallMode(order.clienteId ? 'CREDITO' : 'DESCUENTO');
    setAdjustNote('');
    setAdjustProofDataUrl('');
    setCompressingAdjustProof(false);
  };

  const handleResolveOrderAdjustment = async (event) => {
    event.preventDefault();
    if (!adjustModalOrder || !canResolveNovelties) return;

    const targetRaw =
      adjustMethod === 'Crédito' ? 0 : Math.round(Number(adjustCollectedAmount));
    if (!Number.isFinite(targetRaw) || targetRaw < 0) {
      return showToast('Ingresa un valor pagado válido', 'warning');
    }

    if (
      adjustMethod === 'Transferencia' &&
      targetRaw > 0 &&
      !adjustModalOrder.tieneSoportePago &&
      !adjustProofDataUrl
    ) {
      return showToast(
        'Carga el soporte fotográfico de la transferencia antes de aplicar este ajuste',
        'warning'
      );
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', adjustModalOrder.id);
      const adjustMovRef = doc(getColRef('movements'));
      const saldoMovRef = doc(getColRef('movements'));
      const logRef = doc(getColRef('activityLogs'));
      const selectedClientObj = adjustClientId
        ? clients.find((c) => c.id === adjustClientId) || null
        : null;

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Anulado') {
          throw new Error('No se puede ajustar un pedido anulado');
        }

        const prevClientId = liveOrder.clienteId || null;
        const nextClientId = adjustClientId || null;
        if (prevClientId && nextClientId !== prevClientId) {
          if ((Number(liveOrder.saldoPendiente) || 0) > 0 || (Number(liveOrder.excedenteSaldoAFavor) || 0) > 0) {
            throw new Error(
              'Este pedido ya tiene cartera o saldo a favor vinculado al cliente original; anúlalo para cambiar de cliente.'
            );
          }
        }

        const targetClientRef = nextClientId ? getDocRef('clients', nextClientId) : null;
        const targetClientSnap = targetClientRef ? await tx.get(targetClientRef) : null;
        if (targetClientRef && !targetClientSnap?.exists()) {
          throw new Error('El cliente seleccionado ya no existe');
        }

        const originalTotal = Math.max(0, Math.round(Number(liveOrder.total) || 0));
        const saldoAFavorAplicado = Math.max(
          0,
          Math.round(Number(liveOrder.saldoAFavorAplicado) || 0)
        );
        const totalACobrar = Math.max(0, originalTotal - saldoAFavorAplicado);

        let nextTotal = originalTotal;
        let nextTotalACobrar = totalACobrar;
        let nextDescuentoUnico = Math.max(0, Math.round(Number(liveOrder.descuentoUnico) || 0));
        let nextSaldoPendiente = 0;
        let targetPaidAppliedToOrder = Math.min(totalACobrar, targetRaw);
        const excedenteNew = Math.max(0, targetRaw - totalACobrar);

        if (targetRaw < totalACobrar) {
          const shortfall = totalACobrar - targetRaw;
          if (adjustShortfallMode === 'DESCUENTO') {
            nextDescuentoUnico += shortfall;
            nextTotal = Math.max(0, originalTotal - shortfall);
            nextTotalACobrar = targetRaw;
            nextSaldoPendiente = 0;
          } else {
            if (!targetClientRef) {
              throw new Error(
                'Selecciona un cliente para dejar el saldo pendiente a crédito (CxC), o elige "Ajustar como descuento".'
              );
            }
            nextSaldoPendiente = shortfall;
          }
        }

        if (excedenteNew > 0 && !targetClientRef) {
          throw new Error(
            'Selecciona o vincula el cliente del pedido para poder abonarle el excedente como Saldo a Favor.'
          );
        }

        const prevCash =
          Number(
            liveOrder.montoPagadoEfectivo ??
              (liveOrder.medioPago === 'Efectivo' ? liveOrder.montoPagado : 0)
          ) || 0;
        const prevTransfer =
          Number(
            liveOrder.montoPagadoTransferencia ??
              (liveOrder.medioPago === 'Transferencia' ? liveOrder.montoPagado : 0)
          ) || 0;
        const prevPaid = prevCash + prevTransfer;
        const prevSaldoPendiente = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const prevExcedente = Math.max(0, Math.round(Number(liveOrder.excedenteSaldoAFavor) || 0));

        const nextCash = adjustMethod === 'Efectivo' ? targetPaidAppliedToOrder : 0;
        const nextTransfer = adjustMethod === 'Transferencia' ? targetPaidAppliedToOrder : 0;
        const deltaMonto = targetPaidAppliedToOrder - prevPaid;
        const deltaEfectivo = nextCash - prevCash;
        const deltaTransferencia = nextTransfer - prevTransfer;
        const deltaCxC = nextSaldoPendiente - prevSaldoPendiente;
        const deltaAFavor = excedenteNew - prevExcedente;

        const nextCovered = targetPaidAppliedToOrder + saldoAFavorAplicado;
        const prop = nextTotal > 0 ? Math.min(1, nextCovered / nextTotal) : 0;
        const nextReparto = calcularRepartoFinanciero(
          nextCovered,
          Math.round((Number(liveOrder.costoTotalMercancia) || 0) * prop),
          config.porcentajeOperativo
        );

        let deltaReposicion = 0;
        let deltaOperativo = 0;
        let deltaUtilidad = 0;
        if (deltaMonto !== 0) {
          const absDelta = Math.abs(deltaMonto);
          const costRatio =
            nextTotal > 0 ? Math.min(1, (Number(liveOrder.costoTotalMercancia) || 0) / nextTotal) : 0;
          const deltaSplit = calcularRepartoFinanciero(
            absDelta,
            Math.round(absDelta * costRatio),
            config.porcentajeOperativo
          );
          const sign = deltaMonto > 0 ? 1 : -1;
          deltaReposicion = sign * deltaSplit.costoReposicion || 0;
          deltaOperativo = sign * deltaSplit.montoOperativo || 0;
          deltaUtilidad = sign * deltaSplit.montoUtilidad || 0;
        }

        if (targetClientRef) {
          const liveClient = targetClientSnap.data();
          const liveCxC = Math.max(0, Math.round(Number(liveClient.saldoCxC) || 0));
          const liveAFavor = Math.max(0, Math.round(Number(liveClient.saldoAFavor) || 0));
          const updatedCxC = liveCxC + deltaCxC;
          const updatedAFavor = liveAFavor + deltaAFavor;
          if (updatedCxC < 0 || updatedAFavor < 0) {
            throw new Error(
              'La cartera o el saldo a favor del cliente ya fue utilizado en otra operación.'
            );
          }
          tx.update(targetClientRef, {
            saldoCxC: updatedCxC,
            saldoAFavor: updatedAFavor,
            ultimoAjustePedidoId: adjustModalOrder.id
          });
        }

        const cleanAdjustNote = adjustNote.trim().slice(0, 500);
        const prevAdjustIds = Array.isArray(liveOrder.movimientosAjusteIds)
          ? liveOrder.movimientosAjusteIds
          : [];

        const shouldWriteAdjustMov =
          deltaMonto !== 0 ||
          deltaEfectivo !== 0 ||
          deltaTransferencia !== 0 ||
          deltaCxC !== 0 ||
          adjustMethod !== liveOrder.medioPago ||
          Boolean(cleanAdjustNote);

        tx.update(orderRef, {
          clienteId: nextClientId,
          clienteNombre:
            selectedClientObj?.nombre || liveOrder.clienteNombre || 'Cliente Mostrador',
          clienteTelefono: selectedClientObj?.telefono || liveOrder.clienteTelefono || '',
          clienteDireccion: selectedClientObj?.direccion || liveOrder.clienteDireccion || '',
          total: nextTotal,
          totalACobrar: nextTotalACobrar,
          descuentoUnico: nextDescuentoUnico,
          medioPago: adjustMethod,
          montoPagado: targetPaidAppliedToOrder,
          montoPagadoEfectivo: nextCash,
          montoPagadoTransferencia: nextTransfer,
          recaudoEfectivoEntrega: adjustMethod === 'Efectivo' ? targetRaw : 0,
          saldoPendiente: nextSaldoPendiente,
          excedenteSaldoAFavor: excedenteNew,
          reparto: nextReparto,
          novedadPendiente: false,
          novedadResumen: '',
          ultimoAjustePor: activeOperator.nombre,
          ultimoAjusteAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...(adjustProofDataUrl
            ? {
                tieneSoportePago: true,
                soportePagoSubidoAt: nowIso,
                soportePagoSubidoPor: activeOperator.nombre,
                soportePagoSubidoRol: activeOperator.rol
              }
            : {}),
          ...(deltaAFavor > 0 && !liveOrder.movimientoSaldoAFavorId
            ? { movimientoSaldoAFavorId: saldoMovRef.id }
            : {}),
          ...(shouldWriteAdjustMov
            ? { movimientosAjusteIds: [...prevAdjustIds, adjustMovRef.id] }
            : {}),
          ...(liveOrder.novedadEntrega
            ? {
                novedadEntrega: {
                  ...liveOrder.novedadEntrega,
                  pendienteRevision: false,
                  resueltaPor: activeOperator.nombre,
                  resueltaAt: nowIso,
                  notaResolucion: cleanAdjustNote || 'Ajuste aplicado al pedido'
                }
              }
            : {})
        });

        if (adjustProofDataUrl) {
          tx.set(getDocRef('paymentProofs', adjustModalOrder.id), {
            orderId: adjustModalOrder.id,
            dataUrl: adjustProofDataUrl,
            mimeType: 'image/jpeg',
            subidoPor: activeOperator.nombre,
            subidoPorId: activeOperator.id,
            rol: activeOperator.rol,
            fecha: nowIso
          });
        }

        if (shouldWriteAdjustMov) {
          tx.set(adjustMovRef, {
            consecutivo: nextConsecutivo('AJU'),
            tipo: 'AJUSTE_PEDIDO',
            descripcion: `Ajuste pedido ${liveOrder.consecutivo} (${selectedClientObj?.nombre || liveOrder.clienteNombre}) · Pagado: ${formatCOP(targetPaidAppliedToOrder)} (${adjustMethod})${nextSaldoPendiente > 0 ? ` · CxC: ${formatCOP(nextSaldoPendiente)}` : ''}${cleanAdjustNote ? ` | ${cleanAdjustNote}` : ''}`,
            observaciones: cleanAdjustNote,
            monto: deltaMonto,
            deltaEfectivo,
            deltaTransferencia,
            costoReposicion: deltaReposicion,
            montoOperativo: deltaOperativo,
            montoUtilidad: deltaUtilidad,
            medioPago: adjustMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: adjustModalOrder.id
          });
        }

        if (deltaAFavor !== 0) {
          tx.set(saldoMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Ajuste saldo a favor cliente (${liveOrder.consecutivo}) · ${deltaAFavor > 0 ? '+' : ''}${formatCOP(deltaAFavor)}`,
            observaciones: cleanAdjustNote,
            monto: deltaAFavor,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: adjustMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: adjustModalOrder.id,
            clienteId: nextClientId
          });
        }

        tx.set(
          logRef,
          buildActivityLogPayload({
            operator: activeOperator,
            accion: 'AJUSTE_PEDIDO',
            categoria: 'ENTREGAS',
            descripcion: `Ajuste / novedad resuelta ${liveOrder.consecutivo} (${selectedClientObj?.nombre || liveOrder.clienteNombre}) · Pagado: ${formatCOP(targetPaidAppliedToOrder)} (${adjustMethod})`,
            referenciaId: adjustModalOrder.id,
            referenciaCodigo: liveOrder.consecutivo,
            config,
            fecha: nowIso
          })
        );
      });

      setAdjustModalOrder(null);
      showToast(`Pedido ${adjustModalOrder.consecutivo} ajustado correctamente`);
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible aplicar el ajuste al pedido', 'Ajustar pedido'),
        'error'
      );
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
      const logRef = doc(getColRef('activityLogs'));

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Anulado') throw new Error('El pedido ya fue anulado');

        const linkedMovementIds = [
          liveOrder.movimientoId,
          liveOrder.movimientoEntregaId,
          ...(Array.isArray(liveOrder.movimientosAjusteIds) ? liveOrder.movimientosAjusteIds : [])
        ].filter(Boolean);
        const legacyMovementIds = movements
          .filter(
            (movement) =>
              movement.referenciaId === order.id &&
              ['VENTA', 'VENTA_CREDITO', 'ABONO_CLIENTE', 'ENTREGA_CONFIRMADA', 'AJUSTE_PEDIDO'].includes(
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

        const extraSaldoMovs = movements.filter(
          (m) => m.referenciaId === order.id && m.tipo === 'SALDO_A_FAVOR'
        );
        const saldoAFavorMovIds = [
          ...new Set(
            [liveOrder.movimientoSaldoAFavorId, ...extraSaldoMovs.map((m) => m.id)].filter(Boolean)
          )
        ];
        const saldoAFavorMovSnaps = [];
        for (const movId of saldoAFavorMovIds) {
          saldoAFavorMovSnaps.push(await tx.get(getDocRef('movements', movId)));
        }

        const productQtyMap = new Map();
        for (const item of liveOrder.items || []) {
          if (item.esManual === true || !item.productId || String(item.productId).startsWith('manual_')) {
            continue;
          }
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

        const pendingCxC = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const usedSaldoAFavor = Math.max(0, Math.round(Number(liveOrder.saldoAFavorAplicado) || 0));
        const earnedSaldoAFavor = Math.max(0, Math.round(Number(liveOrder.excedenteSaldoAFavor) || 0));
        const needsClientUpdate =
          Boolean(liveOrder.clienteId) &&
          (pendingCxC > 0 || usedSaldoAFavor > 0 || earnedSaldoAFavor > 0);
        const clientRef = needsClientUpdate ? getDocRef('clients', liveOrder.clienteId) : null;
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
              ['VENTA', 'ABONO_CLIENTE', 'AJUSTE_PEDIDO'].includes(movement.tipo) &&
              ((Number(movement.monto) || 0) !== 0 ||
                (Number(movement.deltaEfectivo) || 0) !== 0 ||
                (Number(movement.deltaTransferencia) || 0) !== 0)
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
        if (clientRef && (Number(clientSnap.data().saldoCxC) || 0) < pendingCxC) {
          throw new Error(
            'No se puede anular: la cartera del cliente es inferior al saldo pendiente del pedido. Solicita conciliación.'
          );
        }
        if (clientRef && (Number(clientSnap.data().saldoAFavor) || 0) < earnedSaldoAFavor) {
          throw new Error(
            'No se puede anular: el cliente ya consumió el saldo a favor generado por este pedido.'
          );
        }

        tx.update(orderRef, {
          estado: 'Anulado',
          ordenRuta: null,
          novedadPendiente: false,
          fechaAnulacion: nowIso,
          anuladoPor: activeOperator.nombre,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });

        productSnaps.forEach(({ ref, entry, snap }) => {
          tx.update(ref, {
            stock: (Number(snap.data().stock) || 0) + entry.cantidad
          });
        });

        if (clientRef) {
          const clientPatch = {};
          if (pendingCxC > 0) {
            clientPatch.saldoCxC = (Number(clientSnap.data().saldoCxC) || 0) - pendingCxC;
          }
          if (usedSaldoAFavor > 0 || earnedSaldoAFavor > 0) {
            clientPatch.saldoAFavor =
              Math.max(0, Math.round(Number(clientSnap.data().saldoAFavor) || 0)) -
              earnedSaldoAFavor +
              usedSaldoAFavor;
          }
          tx.update(clientRef, clientPatch);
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
            ...(payment.deltaEfectivo !== undefined
              ? { deltaEfectivo: Number(payment.deltaEfectivo) || 0 }
              : {}),
            ...(payment.deltaTransferencia !== undefined
              ? { deltaTransferencia: Number(payment.deltaTransferencia) || 0 }
              : {}),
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

        for (const snap of saldoAFavorMovSnaps) {
          if (!snap.exists()) continue;
          const m = snap.data();
          const mAmount = Number(m.monto) || 0;
          if (mAmount === 0) continue;
          const reversalRef = doc(getColRef('movements'));
          tx.set(reversalRef, {
            consecutivo: nextConsecutivo('ANU'),
            tipo: 'ANULACION',
            descripcion: `Reverso de saldo a favor por anulación de ${liveOrder.consecutivo} (${liveOrder.clienteNombre})`,
            monto: mAmount,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: m.medioPago || 'Efectivo',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id,
            movimientoRevertidoId: snap.id
          });
        }

        tx.set(
          logRef,
          buildActivityLogPayload({
            operator: activeOperator,
            accion: 'DESPACHO_ANULADO',
            categoria: 'DESPACHOS',
            descripcion: `Anulación de despacho ${liveOrder.consecutivo} (${liveOrder.clienteNombre})`,
            referenciaId: order.id,
            referenciaCodigo: liveOrder.consecutivo,
            config,
            fecha: nowIso
          })
        );
      });

      setConfirmCancelOrder(null);
      showToast(`Pedido ${order.consecutivo} anulado con contra-asiento`, 'warning');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al anular pedido', 'Anular despacho'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAnnulledOrder = async () => {
    if (!isAdmin || !confirmDeleteAnnulledOrder) return;
    const target = confirmDeleteAnnulledOrder;
    if (target.estado !== 'Anulado') {
      return showToast('Solo se pueden borrar despachos marcados como Anulado', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      batch.delete(getDocRef('orders', target.id));
      batch.delete(getDocRef('paymentProofs', target.id));
      batch.set(doc(getColRef('movements')), {
        consecutivo: nextConsecutivo('DEL'),
        tipo: 'ELIMINACION_PEDIDO_ANULADO',
        descripcion: `Borrado definitivo del despacho anulado ${target.consecutivo || target.id} (${target.clienteNombre || 'Cliente'})`,
        monto: 0,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Sistema',
        usuario: activeOperator.nombre,
        rol: 'Administrador',
        fecha: nowIso,
        referenciaId: target.id
      });
      batch.set(
        doc(getColRef('activityLogs')),
        buildActivityLogPayload({
          operator: activeOperator,
          accion: 'DESPACHO_ELIMINADO',
          categoria: 'DESPACHOS',
          descripcion: `Despacho anulado eliminado definitivamente ${target.consecutivo || target.id} (${target.clienteNombre || 'Cliente'})`,
          referenciaId: target.id,
          referenciaCodigo: target.consecutivo || null,
          config,
          fecha: nowIso
        })
      );
      await batch.commit();
      setConfirmDeleteAnnulledOrder(null);
      showToast(`Despacho anulado ${target.consecutivo} eliminado definitivamente`, 'warning');
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible eliminar el despacho anulado', 'Borrar anulado'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const openEditAnnulledModal = (order) => {
    if (!isAdmin || !order || order.estado !== 'Anulado') return;
    const courierKey =
      order.tipoEntrega === 'DELIVERY_APP'
        ? '__DELIVERY_APP__'
        : order.domiciliarioId || '';
    setEditAnnulledOrder(order);
    setAnnulledForm({
      clienteId: order.clienteId || '',
      clienteNombre: order.clienteNombre || 'Cliente Mostrador',
      clienteDireccion: order.clienteDireccion || '',
      clienteTelefono: order.clienteTelefono || '',
      domiciliarioId: courierKey,
      domicilioCosto: String(Math.max(0, Math.round(Number(order.domicilioCosto) || 0))),
      ubicacionUrl: order.ubicacionUrl || '',
      observaciones: order.observaciones || '',
      notasEntrega: order.notasEntrega || ''
    });
  };

  const handleUpdateAnnulledOrder = async (event) => {
    event.preventDefault();
    if (!isAdmin || !editAnnulledOrder) return;

    const cleanClientName = annulledForm.clienteNombre.trim();
    if (!cleanClientName) {
      return showToast('El nombre del cliente es obligatorio', 'warning');
    }
    const domCost = Math.round(Number(annulledForm.domicilioCosto) || 0);
    if (!Number.isFinite(domCost) || domCost < 0) {
      return showToast('El costo de domicilio debe ser mayor o igual a cero', 'warning');
    }
    const cleanUrl = sanitizeLocationUrl(annulledForm.ubicacionUrl);
    if (cleanUrl === null) {
      return showToast(
        'La URL de ubicación es inválida (debe iniciar con http:// o https://)',
        'warning'
      );
    }

    const isApp = annulledForm.domiciliarioId === '__DELIVERY_APP__';
    const assignedCourier =
      !isApp && annulledForm.domiciliarioId
        ? couriersList.find((c) => c.id === annulledForm.domiciliarioId) || null
        : null;
    if (annulledForm.domiciliarioId && !isApp && !assignedCourier) {
      return showToast('El domiciliario seleccionado no existe', 'warning');
    }

    const nextTipoEntrega = isApp
      ? 'DELIVERY_APP'
      : assignedCourier
        ? 'DOMICILIARIO'
        : 'RETIRO_BODEGA';
    const domiciliarioNombre = isApp
      ? 'Delivery App'
      : assignedCourier
        ? assignedCourier.nombre
        : 'Retiro en Bodega';
    const nextDomiciliarioId = assignedCourier ? assignedCourier.id : null;
    const cleanObs = annulledForm.observaciones.trim().slice(0, 500);
    const cleanNotasEntrega = annulledForm.notasEntrega.trim().slice(0, 500);

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', editAnnulledOrder.id);
      const auditRef = doc(getColRef('movements'));
      const logRef = doc(getColRef('activityLogs'));

      await runTransaction(db, async (tx) => {
        const liveSnap = await tx.get(orderRef);
        if (!liveSnap.exists()) throw new Error('El despacho ya no existe');
        const liveOrder = liveSnap.data();
        if (liveOrder.estado !== 'Anulado') {
          throw new Error('Solo se pueden editar entregas marcadas como Anulado');
        }

        tx.update(orderRef, {
          clienteId: annulledForm.clienteId || null,
          clienteNombre: cleanClientName.slice(0, 200),
          clienteDireccion: annulledForm.clienteDireccion.trim().slice(0, 250),
          clienteTelefono: annulledForm.clienteTelefono.trim().slice(0, 40),
          domiciliarioId: nextDomiciliarioId,
          domiciliario: domiciliarioNombre,
          tipoEntrega: nextTipoEntrega,
          domicilioCosto: domCost,
          ubicacionUrl: cleanUrl,
          observaciones: cleanObs,
          notasEntrega: cleanNotasEntrega,
          estado: 'Anulado',
          ordenRuta: null,
          novedadPendiente: false,
          ultimoAjustePor: activeOperator.nombre,
          ultimoAjusteAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });

        tx.set(auditRef, {
          consecutivo: nextConsecutivo('EDI'),
          tipo: 'EDICION_PEDIDO_ANULADO',
          descripcion: `Edición de despacho anulado ${liveOrder.consecutivo || editAnnulledOrder.id} (${cleanClientName})`,
          observaciones: cleanNotasEntrega,
          monto: 0,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Sistema',
          usuario: activeOperator.nombre,
          rol: 'Administrador',
          fecha: nowIso,
          referenciaId: orderRef.id
        });

        tx.set(
          logRef,
          buildActivityLogPayload({
            operator: activeOperator,
            accion: 'DESPACHO_EDITADO',
            categoria: 'DESPACHOS',
            descripcion: `Edición de despacho anulado ${liveOrder.consecutivo || editAnnulledOrder.id} (${cleanClientName})`,
            referenciaId: orderRef.id,
            referenciaCodigo: liveOrder.consecutivo || null,
            config,
            fecha: nowIso
          })
        );
      });

      const code = editAnnulledOrder.consecutivo || editAnnulledOrder.id;
      setEditAnnulledOrder(null);
      showToast(`Entrega anulada ${code} actualizada y auditada`);
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible editar la entrega anulada', 'Editar anulado'),
        'error'
      );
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

  const adjustBaseTotalACobrar = adjustModalOrder
    ? Math.max(
        0,
        Math.round(
          Number(
            adjustModalOrder.totalACobrar ??
              (Number(adjustModalOrder.total) || 0) -
                (Number(adjustModalOrder.saldoAFavorAplicado) || 0)
          ) || 0
        )
      )
    : 0;
  const adjustParsedCollected =
    adjustMethod === 'Crédito' ? 0 : Math.max(0, Math.round(Number(adjustCollectedAmount) || 0));
  const adjustShortfall = Math.max(0, adjustBaseTotalACobrar - adjustParsedCollected);
  const adjustSurplus = Math.max(0, adjustParsedCollected - adjustBaseTotalACobrar);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">
            {isDom ? `Mis Entregas (${activeOperator.nombre})` : 'Control de Entregas y Rutas'}
          </h2>
          <p className="text-sm text-slate-400">
            Orden de ruta asignado, soportes de transferencia, novedades y confirmación de recaudo
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isDom && (
            <select
              value={filterCourierId}
              onChange={(e) => setFilterCourierId(e.target.value)}
              className="px-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs font-semibold text-white"
            >
              <option value="ALL">Todos los repartidores</option>
              <option value="__DELIVERY_APP__">Solo Delivery App</option>
              {couriersList.map((c) => (
                <option key={c.id} value={c.id}>
                  Ruta: {c.nombre}
                </option>
              ))}
            </select>
          )}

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
            {!isDom && noveltiesOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setFilterStatus('NOVEDADES')}
                className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap ${
                  filterStatus === 'NOVEDADES'
                    ? 'bg-rose-600 text-white'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                Novedades ({noveltiesOrders.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {!isDom && noveltiesOrders.length > 0 && (
        <div className="bg-rose-500/15 border border-rose-500/40 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-rose-100 flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            Hay {noveltiesOrders.length}{' '}
            {noveltiesOrders.length === 1
              ? 'entrega con novedad reportada pendiente de revisión y ajuste.'
              : 'entregas con novedades reportadas pendientes de revisión y ajuste.'}
          </span>
          <button
            type="button"
            onClick={() => setFilterStatus('NOVEDADES')}
            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold"
          >
            Ver Novedades
          </button>
        </div>
      )}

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
                  Inicia tu turno para activar el seguimiento GPS en tiempo real cada segundo y registrar tu jornada.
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
            const whatsappChatUrl = buildClientWhatsAppChatUrl(
              o.clienteTelefono,
              `Hola ${o.clienteNombre || ''}, te escribe ${activeOperator?.nombre || 'tu domiciliario'} de ${config?.nombreBodega || 'FERCO FARMA'} por tu pedido ${o.consecutivo || ''}.`.trim()
            );
            const routeInfo = routeMap.get(o.id);
            const expectedInfo = getOrderExpectedDeliveryCollection(o);
            const deliveryInstruction = getCourierDeliveryInstruction(o);
            const isActiveOrder = isActiveDeliveryOrder(o);

            return (
              <div
                key={o.id}
                className={`bg-[#0f1229] rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                  o.novedadPendiente
                    ? 'border-rose-500/50 shadow-lg shadow-rose-950/20'
                    : routeInfo?.stopNumber === 1
                      ? 'border-orange-400/50'
                      : 'border-purple-500/20'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded-md">
                        {o.consecutivo}
                      </span>
                      {routeInfo && (
                        <span
                          className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${
                            routeInfo.stopNumber === 1
                              ? 'bg-orange-500/20 text-orange-300 border-orange-400/40'
                              : 'bg-purple-500/15 text-purple-200 border-purple-500/30'
                          }`}
                        >
                          Parada #{routeInfo.stopNumber} de {routeInfo.totalStops}
                        </span>
                      )}
                      {o.tipoEntrega === 'DELIVERY_APP' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          App · {o.deliveryAppPago === 'DESPACHO' ? 'Paga Despacho' : 'Paga Cliente'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {canReorderRoutes && routeInfo && routeInfo.totalStops > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy || routeInfo.stopNumber <= 1}
                            onClick={() => handleMoveRouteStop(o, -1)}
                            title="Subir prioridad en ruta"
                            className="p-1 rounded-md bg-[#161a38] border border-purple-500/25 text-slate-200 hover:border-orange-400/60 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || routeInfo.stopNumber >= routeInfo.totalStops}
                            onClick={() => handleMoveRouteStop(o, 1)}
                            title="Bajar prioridad en ruta"
                            className="p-1 rounded-md bg-[#161a38] border border-purple-500/25 text-slate-200 hover:border-orange-400/60 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <StatusBadge status={o.estado} />
                    </div>
                  </div>

                  {isActiveOrder && (
                    <div
                      className={`mt-2.5 rounded-xl px-3 py-2 border text-xs ${
                        deliveryInstruction.type === 'SOLO_ENTREGAR'
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                          : deliveryInstruction.type === 'COBRAR_EXCEDENTE'
                            ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                            : deliveryInstruction.type === 'CREDITO'
                              ? 'bg-purple-500/20 border-purple-400/50 text-purple-100'
                              : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black uppercase tracking-wide flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          {deliveryInstruction.label}
                        </span>
                        <span className="font-black">
                          {deliveryInstruction.amount > 0
                            ? formatCOP(deliveryInstruction.amount)
                            : '$0'}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        {deliveryInstruction.description}
                      </p>
                    </div>
                  )}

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
                    {whatsappChatUrl && (
                      <a
                        href={whatsappChatUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-white hover:bg-green-500 inline-flex items-center gap-1 bg-green-600 border border-green-400/40 px-2.5 py-1 rounded-lg shadow-sm"
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" /> WhatsApp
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
                    {o.tieneSoportePago && (
                      <button
                        type="button"
                        onClick={() => setProofViewOrder(o)}
                        className="text-xs font-bold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-1 rounded-lg"
                      >
                        <ImageIcon className="w-3.5 h-3.5" /> Ver Soporte
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">
                    {formatDateTime(o.fecha)} · Entrega:{' '}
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
                        <span className="inline-flex items-center gap-1.5 flex-wrap">
                          <span>
                            {it.cantidad}x {it.nombre}
                          </span>
                          {(it.esManual || String(it.productId || '').startsWith('manual_')) && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Manual
                            </span>
                          )}
                        </span>
                        <span className="font-semibold text-white">
                          {formatCOP(it.precioUnitario * it.cantidad)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {Number(o.saldoAFavorAplicado) > 0 && (
                    <div className="mt-2 text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                      <span>Saldo a favor descontado:</span>
                      <span>-{formatCOP(o.saldoAFavorAplicado)}</span>
                    </div>
                  )}

                  {Number(o.excedenteSaldoAFavor) > 0 && (
                    <div className="mt-2 text-[11px] font-semibold text-emerald-200 bg-emerald-500/15 border border-emerald-500/35 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Excedente → Saldo a favor:
                      </span>
                      <span>+{formatCOP(o.excedenteSaldoAFavor)}</span>
                    </div>
                  )}

                  {o.observaciones && (
                    <div className="mt-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-100 flex items-start gap-2">
                      <MessageSquareText className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <p className="break-words">{o.observaciones}</p>
                    </div>
                  )}

                  {o.notasEntrega && (
                    <div className="mt-2 bg-purple-500/10 border border-purple-500/30 rounded-xl p-2.5 text-xs text-purple-100 flex items-start gap-2">
                      <NotebookPen className="w-4 h-4 text-purple-300 shrink-0 mt-0.5" />
                      <p className="break-words">
                        <strong>Bloc de entrega:</strong> {o.notasEntrega}
                      </p>
                    </div>
                  )}

                  {o.novedadEntrega && (
                    <div
                      className={`mt-2 rounded-xl p-2.5 text-xs border space-y-1 ${
                        o.novedadPendiente
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-100'
                          : 'bg-slate-800/60 border-slate-600/40 text-slate-300'
                      }`}
                    >
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        {o.novedadPendiente
                          ? 'Novedad pendiente de ajuste'
                          : `Novedad ajustada (${o.novedadEntrega.resueltaPor || 'Oficina'})`}
                      </p>
                      <p>
                        Esperado: {formatCOP(o.novedadEntrega.valorEsperado)} ({o.novedadEntrega.medioEsperado}) ·
                        Recibido: <strong>{formatCOP(o.novedadEntrega.valorRecibido)}</strong> ({o.novedadEntrega.medioRecibido})
                      </p>
                      {o.novedadEntrega.nota && <p>Nota: {o.novedadEntrega.nota}</p>}
                      {o.novedadEntrega.notaResolucion && (
                        <p className="text-emerald-300">Resolución: {o.novedadEntrega.notaResolucion}</p>
                      )}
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
                            Total: {formatCOP(o.totalACobrar ?? o.total)} · Abonado: {formatCOP(o.montoPagado)}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-emerald-400 font-semibold">
                          {o.estado === 'Entregado'
                            ? `Recibido: ${formatCOP(o.valorRecibidoEntrega ?? expectedInfo.valorEsperado)} (${o.medioRecibidoEntrega || o.medioPago})`
                            : deliveryInstruction.type === 'SOLO_ENTREGAR'
                              ? 'SOLO ENTREGAR ($0 en entrega)'
                              : `Asignado: ${formatCOP(expectedInfo.valorEsperado)} (${o.medioPago})`}
                        </p>
                        <p className="font-black text-white text-lg">
                          {formatCOP(o.totalACobrar ?? o.total)}
                        </p>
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
                    {(isAdmin || isDesp) &&
                      isActiveOrder &&
                      (Number(o.montoPagado) > 0 ||
                        o.medioPago === 'Transferencia' ||
                        o.tieneSoportePago) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openSupportModal(o)}
                          className="px-3 py-2 bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                        >
                          <Camera className="w-3.5 h-3.5" />{' '}
                          {o.tieneSoportePago ? 'Actualizar Soporte' : 'Cargar Soporte'}
                        </button>
                      )}
                    {o.estado === 'Pendiente' && canOrderBeConfirmedByOperator(o) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateOrderStatus(o, 'En Ruta')}
                        className="px-3 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
                      >
                        {isBusy ? 'Actualizando...' : 'Salir a Ruta'}
                      </button>
                    )}
                    {canOrderBeConfirmedByOperator(o) &&
                      (o.estado === 'Pendiente' || o.estado === 'En Ruta') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openDeliverModal(o)}
                          className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
                        >
                          Confirmar Entrega
                        </button>
                      )}
                    {canEditUndeliveredOrder && isActiveOrder && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setEditOrderTarget(o)}
                        className="px-3 py-2 bg-indigo-600/25 hover:bg-indigo-600/35 border border-indigo-400/40 text-indigo-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Editar
                      </button>
                    )}
                    {canResolveNovelties && o.novedadPendiente && o.estado !== 'Anulado' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openAdjustModal(o)}
                        className="px-3 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1 bg-orange-600 hover:bg-orange-500 text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Ajuste / Novedad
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
                    {isAdmin && o.estado === 'Anulado' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditAnnulledModal(o)}
                          className="px-3 py-2 bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-purple-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteAnnulledOrder(o)}
                          className="px-3 py-2 bg-rose-600/20 text-rose-200 border border-rose-500/40 text-xs font-bold rounded-xl hover:bg-rose-600/35 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Borrar
                        </button>
                      </>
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
        {deliverModalOrder && (
          <div className="space-y-4">
            <div
              className={`rounded-xl p-3.5 border text-xs space-y-1 ${
                deliverInstruction.type === 'SOLO_ENTREGAR'
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                  : deliverInstruction.type === 'COBRAR_EXCEDENTE'
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                    : deliverInstruction.type === 'CREDITO'
                      ? 'bg-purple-500/20 border-purple-400/50 text-purple-100'
                      : 'bg-[#161a38] border-purple-500/25 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black tracking-wide uppercase">
                  {deliverInstruction.label}
                </span>
                <span className="font-black text-sm">
                  {deliverInstruction.amount > 0
                    ? formatCOP(deliverInstruction.amount)
                    : '$0'}
                </span>
              </div>
              <p className="opacity-90">{deliverInstruction.description}</p>
            </div>

            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 text-xs space-y-1">
              <p className="text-slate-300">
                Cliente: <strong className="text-white">{deliverModalOrder.clienteNombre}</strong>
              </p>
              <p className="text-slate-300">
                Valor esperado en entrega:{' '}
                <strong className="text-orange-400">
                  {formatCOP(deliverExpected.valorEsperado)}
                </strong>{' '}
                · Medio esperado: <strong className="text-white">{deliverExpected.medioEsperado}</strong>
              </p>
            </div>

            {(() => {
              const modalWhatsappUrl = buildClientWhatsAppChatUrl(
                deliverModalOrder.clienteTelefono,
                `Hola ${deliverModalOrder.clienteNombre || ''}, te escribe ${activeOperator?.nombre || 'tu domiciliario'} de ${config?.nombreBodega || 'FERCO FARMA'} por tu pedido ${deliverModalOrder.consecutivo || ''}.`.trim()
              );
              if (!modalMapsUrl && !modalWhatsappUrl) return null;
              return (
                <div className="flex flex-wrap items-center gap-2">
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
                  {modalWhatsappUrl && (
                    <a
                      href={modalWhatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-white hover:bg-green-500 bg-green-600 border border-green-400/40 px-3 py-1.5 rounded-lg shadow-sm"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" /> Chatear por WhatsApp
                    </a>
                  )}
                </div>
              );
            })()}

            {deliverModalOrder.observaciones && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-100 flex items-start gap-2">
                <MessageSquareText className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <p className="break-words">{deliverModalOrder.observaciones}</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setConfirmMode('COMPLETO');
                  setDeliveryPaymentMethod(deliverExpected.medioEsperado);
                  setReceivedAmount(String(deliverExpected.valorEsperado));
                }}
                className={`py-2.5 px-3 rounded-xl font-bold border inline-flex items-center justify-center gap-1.5 ${
                  confirmMode === 'COMPLETO'
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-[#161a38] text-slate-300 border-purple-500/25'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />{' '}
                {deliverInstruction.type === 'SOLO_ENTREGAR'
                  ? 'Solo Entregar ($0)'
                  : deliverInstruction.type === 'COBRAR_EXCEDENTE'
                    ? `Cobré excedente (${formatCOP(deliverExpected.valorEsperado)})`
                    : deliverInstruction.type === 'CREDITO'
                      ? 'Confirmar Crédito ($0)'
                      : 'Recibí valor completo'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmMode('NOVEDAD')}
                className={`py-2.5 px-3 rounded-xl font-bold border inline-flex items-center justify-center gap-1.5 ${
                  confirmMode === 'NOVEDAD'
                    ? 'bg-orange-600 text-white border-orange-400'
                    : 'bg-[#161a38] text-slate-300 border-purple-500/25'
                }`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" /> Hubo cambio / novedad
              </button>
            </div>

            {confirmMode === 'NOVEDAD' && (
              <div className="bg-[#161a38]/80 border border-orange-500/30 rounded-xl p-3 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1.5">
                    Medio de pago realmente recibido
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {['Efectivo', 'Transferencia', 'Crédito'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setDeliveryPaymentMethod(m);
                          if (m === 'Crédito') setReceivedAmount('0');
                        }}
                        className={`py-2 rounded-xl text-xs font-bold border ${
                          deliveryPaymentMethod === m
                            ? 'bg-purple-600 text-white border-purple-400'
                            : 'bg-[#0f1229] text-slate-300 border-purple-500/25'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {deliveryPaymentMethod !== 'Crédito' && (
                  <div>
                    <label className="text-xs font-semibold text-slate-400 block mb-1">
                      Valor recibido ($)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      value={receivedAmount}
                      onChange={(e) => setReceivedAmount(e.target.value)}
                      className="w-full p-2.5 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm font-bold text-white"
                    />
                  </div>
                )}

                {Number.isFinite(deliverEffectiveAmount) &&
                  deliverEffectiveAmount > deliverExpected.valorEsperado &&
                  deliverEffectiveMethod !== 'Crédito' && (
                    <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-lg p-2.5 text-xs text-emerald-200">
                      Excedente de{' '}
                      <strong>{formatCOP(deliverEffectiveAmount - deliverExpected.valorEsperado)}</strong>:{' '}
                      {deliverModalOrder.clienteId &&
                      (deliverExpected.valorEsperado === 0 ||
                        deliverEffectiveMethod === deliverExpected.medioEsperado ||
                        Number(deliverModalOrder.saldoPendiente) > 0)
                        ? 'se abonará automáticamente como Saldo a Favor del cliente para su próxima compra.'
                        : 'se reportará al despachador/administrador para aplicarlo correctamente al pedido.'}
                    </div>
                  )}

                {Number.isFinite(deliverEffectiveAmount) &&
                  (deliverEffectiveAmount < deliverExpected.valorEsperado ||
                    (deliverExpected.valorEsperado > 0 &&
                      deliverEffectiveMethod !== deliverExpected.medioEsperado)) && (
                    <div className="bg-amber-500/15 border border-amber-500/30 rounded-lg p-2.5 text-xs text-amber-200">
                      Esta diferencia se notificará automáticamente al despachador y administrador para ajustar el pedido.
                    </div>
                  )}
              </div>
            )}

            {deliverEffectiveMethod === 'Transferencia' &&
              (deliverEffectiveAmount > 0 || !deliverModalOrder.tieneSoportePago) && (
                <div className="bg-[#161a38] border border-purple-500/30 rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-purple-200 flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-orange-400" />
                      Soporte fotográfico de transferencia{' '}
                      {deliverEffectiveAmount > 0 ? '*' : '(Opcional)'}
                    </span>
                    {proofDataUrl && (
                      <button
                        type="button"
                        onClick={() => setProofDataUrl('')}
                        className="text-rose-300 hover:text-rose-200 inline-flex items-center gap-0.5 font-semibold"
                      >
                        <X className="w-3.5 h-3.5" /> Quitar
                      </button>
                    )}
                  </div>
                  {deliverInstruction.type === 'COBRAR_EXCEDENTE' && deliverEffectiveAmount > 0 && (
                    <p className="text-amber-300 font-semibold">
                      Adjunta el soporte del excedente cobrado por transferencia ({formatCOP(deliverEffectiveAmount)}).
                    </p>
                  )}
                  <label className="block w-full text-center py-2.5 px-3 rounded-lg bg-[#0f1229] hover:bg-purple-600/20 border border-dashed border-purple-500/40 text-purple-200 font-semibold cursor-pointer">
                    {compressingProof
                      ? 'Procesando fotografía...'
                      : proofDataUrl
                        ? 'Cambiar fotografía de soporte'
                        : 'Tomar o adjuntar fotografía del soporte'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleProofUpload(e, setProofDataUrl, setCompressingProof)}
                      disabled={compressingProof}
                      className="hidden"
                    />
                  </label>
                  {proofDataUrl && (
                    <img
                      src={proofDataUrl}
                      alt="Soporte de transferencia"
                      className="max-h-36 mx-auto rounded-lg border border-purple-500/25 object-contain"
                    />
                  )}
                </div>
              )}

            <div>
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <NotebookPen className="w-3.5 h-3.5 text-purple-300" />
                Bloc de notas / Novedades{' '}
                {confirmMode === 'NOVEDAD' &&
                Number.isFinite(deliverEffectiveAmount) &&
                (deliverEffectiveAmount < deliverExpected.valorEsperado ||
                  (deliverExpected.valorEsperado > 0 &&
                    deliverEffectiveMethod !== deliverExpected.medioEsperado))
                  ? '*'
                  : '(Opcional)'}
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
                placeholder="Anota si el cliente entregó más dinero, pagó por otro medio, hubo devolución o algún detalle..."
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500 resize-y"
              />
            </div>

            <button
              type="button"
              disabled={saving || compressingProof}
              onClick={handleConfirmDeliveryWithPayment}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl"
            >
              {saving ? 'Confirmando...' : 'Marcar como Entregado'}
            </button>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!supportModalOrder}
        onClose={() => !saving && setSupportModalOrder(null)}
        title={`Cargar Soporte desde Bodega · ${supportModalOrder?.consecutivo || ''}`}
      >
        {supportModalOrder && (
          <form onSubmit={handleAttachBodegaSupport} className="space-y-4 text-xs">
            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-1">
              <p className="text-slate-300">
                Cliente: <strong className="text-white">{supportModalOrder.clienteNombre}</strong>
              </p>
              <p className="text-slate-300">
                Total a cobrar:{' '}
                <strong className="text-white">
                  {formatCOP(supportModalOrder.totalACobrar ?? supportModalOrder.total)}
                </strong>{' '}
                · Saldo pendiente:{' '}
                <strong className="text-orange-400">
                  {formatCOP(supportModalOrder.saldoPendiente || 0)}
                </strong>
              </p>
            </div>

            <div
              className={`rounded-xl p-3 border font-semibold ${
                Number(supportModalOrder.saldoPendiente) > 0
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-100'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
              }`}
            >
              {Number(supportModalOrder.saldoPendiente) > 0
                ? `Al cargar este soporte parcial, al domiciliario le aparecerá el aviso: "COBRAR EXCEDENTE" (${formatCOP(supportModalOrder.saldoPendiente)}).`
                : 'Al cargar este soporte total, el pedido pasará a Transferencia y al domiciliario le aparecerá el aviso: "SOLO ENTREGAR" ($0 por cobrar).'}
            </div>

            <div className="bg-[#161a38] border border-purple-500/30 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-purple-200 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-orange-400" />
                  Fotografía del soporte de transferencia *
                </span>
                {supportProofDataUrl && (
                  <button
                    type="button"
                    onClick={() => setSupportProofDataUrl('')}
                    className="text-rose-300 hover:text-rose-200 inline-flex items-center gap-0.5 font-semibold"
                  >
                    <X className="w-3.5 h-3.5" /> Quitar
                  </button>
                )}
              </div>
              <label className="block w-full text-center py-2.5 px-3 rounded-lg bg-[#0f1229] hover:bg-purple-600/20 border border-dashed border-purple-500/40 text-purple-200 font-semibold cursor-pointer">
                {compressingSupportProof
                  ? 'Procesando fotografía...'
                  : supportProofDataUrl
                    ? 'Cambiar fotografía'
                    : 'Seleccionar o tomar fotografía del comprobante'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handleProofUpload(e, setSupportProofDataUrl, setCompressingSupportProof)
                  }
                  disabled={compressingSupportProof}
                  className="hidden"
                />
              </label>
              {supportProofDataUrl && (
                <img
                  src={supportProofDataUrl}
                  alt="Soporte cargado en bodega"
                  className="max-h-44 mx-auto rounded-lg border border-purple-500/25 object-contain"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={saving || compressingSupportProof || !supportProofDataUrl}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-emerald-600 hover:from-purple-500 hover:to-emerald-500 disabled:opacity-40 text-white font-bold rounded-xl"
            >
              {saving ? 'Guardando soporte...' : 'Guardar Soporte y Notificar al Domiciliario'}
            </button>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={!!adjustModalOrder}
        onClose={() => !saving && setAdjustModalOrder(null)}
        title={`Ajustar Pedido · ${adjustModalOrder?.consecutivo || ''}`}
      >
        {adjustModalOrder && (
          <form onSubmit={handleResolveOrderAdjustment} className="space-y-4">
            {adjustModalOrder.novedadEntrega && (
              <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3 text-xs text-amber-100 space-y-1">
                <p className="font-bold text-amber-300">Reporte del Domiciliario:</p>
                <p>
                  Recibió <strong>{formatCOP(adjustModalOrder.novedadEntrega.valorRecibido)}</strong> en{' '}
                  <strong>{adjustModalOrder.novedadEntrega.medioRecibido}</strong>
                </p>
                {adjustModalOrder.novedadEntrega.nota && (
                  <p>Nota: {adjustModalOrder.novedadEntrega.nota}</p>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Cliente vinculado al pedido
              </label>
              <select
                value={adjustClientId}
                onChange={(e) => setAdjustClientId(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
              >
                <option value="">Cliente Mostrador (sin cuenta CxC / Saldo a favor)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} (CxC: {formatCOP(c.saldoCxC)} · Favor: {formatCOP(c.saldoAFavor || 0)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Medio de pago final
                </label>
                <select
                  value={adjustMethod}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAdjustMethod(next);
                    if (next === 'Crédito') setAdjustCollectedAmount('0');
                  }}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Crédito">Crédito</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Valor recibido ($)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  disabled={adjustMethod === 'Crédito'}
                  value={adjustMethod === 'Crédito' ? '0' : adjustCollectedAmount}
                  onChange={(e) => setAdjustCollectedAmount(e.target.value)}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-bold text-white disabled:opacity-50"
                />
              </div>
            </div>

            {adjustShortfall > 0 && (
              <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 text-xs space-y-2">
                <p className="font-bold text-orange-300">
                  Diferencia faltante respecto a {formatCOP(adjustBaseTotalACobrar)}:{' '}
                  {formatCOP(adjustShortfall)}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustShortfallMode('CREDITO')}
                    className={`py-2 px-2.5 rounded-lg font-bold border ${
                      adjustShortfallMode === 'CREDITO'
                        ? 'bg-purple-600 text-white border-purple-400'
                        : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                    }`}
                  >
                    Dejar a Crédito (CxC)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustShortfallMode('DESCUENTO')}
                    className={`py-2 px-2.5 rounded-lg font-bold border ${
                      adjustShortfallMode === 'DESCUENTO'
                        ? 'bg-orange-500 text-white border-orange-400'
                        : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                    }`}
                  >
                    Ajustar como Descuento
                  </button>
                </div>
              </div>
            )}

            {adjustSurplus > 0 && (
              <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5 text-xs text-emerald-200">
                Excedente de <strong>{formatCOP(adjustSurplus)}</strong> se abonará al{' '}
                <strong>Saldo a Favor</strong> del cliente seleccionado.
              </div>
            )}

            {adjustMethod === 'Transferencia' &&
              adjustParsedCollected > 0 &&
              !adjustModalOrder.tieneSoportePago && (
                <div className="bg-[#161a38] border border-purple-500/30 rounded-xl p-3 space-y-2 text-xs">
                  <span className="font-bold text-purple-200 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-orange-400" />
                    Soporte fotográfico de transferencia *
                  </span>
                  <label className="block w-full text-center py-2 px-3 rounded-lg bg-[#0f1229] border border-dashed border-purple-500/40 text-purple-200 font-semibold cursor-pointer">
                    {compressingAdjustProof
                      ? 'Procesando fotografía...'
                      : adjustProofDataUrl
                        ? 'Cambiar fotografía'
                        : 'Adjuntar fotografía del comprobante'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        handleProofUpload(e, setAdjustProofDataUrl, setCompressingAdjustProof)
                      }
                      disabled={compressingAdjustProof}
                      className="hidden"
                    />
                  </label>
                  {adjustProofDataUrl && (
                    <img
                      src={adjustProofDataUrl}
                      alt="Soporte ajuste transferencia"
                      className="max-h-32 mx-auto rounded-lg object-contain"
                    />
                  )}
                </div>
              )}

            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Nota de resolución (Opcional)
              </label>
              <input
                type="text"
                maxLength={400}
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Ej: Validado cambio a Nequi / abonado a saldo a favor"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
              />
            </div>

            <button
              type="submit"
              disabled={saving || compressingAdjustProof}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl"
            >
              {saving ? 'Aplicando ajuste...' : 'Aplicar Ajuste y Cerrar Novedad'}
            </button>
          </form>
        )}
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

      <PaymentProofModal
        isOpen={!!proofViewOrder}
        onClose={() => setProofViewOrder(null)}
        order={proofViewOrder}
        showToast={showToast}
      />

      <ConfirmModal
        isOpen={!!confirmCancelOrder}
        onClose={() => setConfirmCancelOrder(null)}
        onConfirm={() => handleAnularOrder(confirmCancelOrder)}
        title="Anular Despacho (Contra-asiento)"
        message={`¿Confirmas anular el pedido ${confirmCancelOrder?.consecutivo || ''}? El stock regresará al inventario y se registrará un contra-asiento inmutable.`}
        confirmLabel="Sí, Anular"
        busy={saving}
      />

      {isAdmin && (
        <Modal
          isOpen={!!editAnnulledOrder}
          onClose={() => !saving && setEditAnnulledOrder(null)}
          title={`Editar Entrega Anulada · ${editAnnulledOrder?.consecutivo || ''}`}
        >
          {editAnnulledOrder && (
            <form onSubmit={handleUpdateAnnulledOrder} className="space-y-4">
              <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  El estado se mantiene en <strong>Anulado</strong> para proteger el stock y los contra-asientos contables.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = editAnnulledOrder;
                    setEditAnnulledOrder(null);
                    setConfirmDeleteAnnulledOrder(target);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/40 text-rose-200 font-bold whitespace-nowrap inline-flex items-center gap-1 self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar definitivo
                </button>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Vincular cliente del catálogo
                </label>
                <select
                  value={annulledForm.clienteId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const chosen = nextId ? clients.find((c) => c.id === nextId) : null;
                    setAnnulledForm((prev) => ({
                      ...prev,
                      clienteId: nextId,
                      clienteNombre: chosen ? chosen.nombre : prev.clienteNombre,
                      clienteTelefono: chosen ? chosen.telefono || '' : prev.clienteTelefono,
                      clienteDireccion: chosen ? chosen.direccion || '' : prev.clienteDireccion,
                      ubicacionUrl: chosen?.ubicacionUrl || prev.ubicacionUrl
                    }));
                  }}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                >
                  <option value="">Cliente Mostrador / Manual</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">
                    Nombre en el registro *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={annulledForm.clienteNombre}
                    onChange={(e) =>
                      setAnnulledForm((prev) => ({ ...prev, clienteNombre: e.target.value }))
                    }
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">
                    Teléfono
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={annulledForm.clienteTelefono}
                    onChange={(e) =>
                      setAnnulledForm((prev) => ({ ...prev, clienteTelefono: e.target.value }))
                    }
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Dirección
                </label>
                <input
                  type="text"
                  maxLength={250}
                  value={annulledForm.clienteDireccion}
                  onChange={(e) =>
                    setAnnulledForm((prev) => ({ ...prev, clienteDireccion: e.target.value }))
                  }
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">
                    Domiciliario / Tipo de entrega
                  </label>
                  <select
                    value={annulledForm.domiciliarioId}
                    onChange={(e) =>
                      setAnnulledForm((prev) => ({ ...prev, domiciliarioId: e.target.value }))
                    }
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                  >
                    <option value="">Retiro en Bodega</option>
                    <option value="__DELIVERY_APP__">Delivery App (Externo)</option>
                    {couriersList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">
                    Costo Domicilio ($)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={annulledForm.domicilioCosto}
                    onChange={(e) =>
                      setAnnulledForm((prev) => ({ ...prev, domicilioCosto: e.target.value }))
                    }
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  URL Ubicación (Maps / Waze)
                </label>
                <input
                  type="url"
                  maxLength={500}
                  value={annulledForm.ubicacionUrl}
                  onChange={(e) =>
                    setAnnulledForm((prev) => ({ ...prev, ubicacionUrl: e.target.value }))
                  }
                  placeholder="https://maps.app.goo.gl/... (opcional)"
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Observaciones del despacho
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={annulledForm.observaciones}
                  onChange={(e) =>
                    setAnnulledForm((prev) => ({ ...prev, observaciones: e.target.value }))
                  }
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white resize-y"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Motivo / Notas de anulación
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={annulledForm.notasEntrega}
                  onChange={(e) =>
                    setAnnulledForm((prev) => ({ ...prev, notasEntrega: e.target.value }))
                  }
                  placeholder="Anota el motivo de la anulación o aclaraciones..."
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl"
              >
                {saving ? 'Guardando cambios...' : 'Guardar Cambios'}
              </button>
            </form>
          )}
        </Modal>
      )}

      <ConfirmModal
        isOpen={!!confirmDeleteAnnulledOrder}
        onClose={() => setConfirmDeleteAnnulledOrder(null)}
        onConfirm={handleDeleteAnnulledOrder}
        title="Borrar Despacho Anulado"
        message={`¿Eliminar definitivamente el registro del despacho anulado ${confirmDeleteAnnulledOrder?.consecutivo || ''}? Los contra-asientos históricos permanecerán intactos en el Libro de Auditoría.`}
        confirmLabel="Sí, Borrar Definitivamente"
        busy={saving}
      />

      {canEditUndeliveredOrder && (
        <EditOrderModal
          isOpen={!!editOrderTarget}
          order={editOrderTarget}
          onClose={() => setEditOrderTarget(null)}
          products={products}
          clients={clients}
          staff={staff}
          orders={orders}
          config={config}
          activeOperator={activeOperator}
          showToast={showToast}
        />
      )}
    </div>
  );
}
