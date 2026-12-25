import React, { useEffect, useMemo, useState } from 'react';
import { Percent, Plus, Trash2 } from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import { Modal } from './ui';
import ClientAutocomplete from './ClientAutocomplete';
import DecimalQtyInput from './DecimalQtyInput';
import MixtoPaymentSelector, {
  EMPTY_MIXTO_SPLIT,
  parseMixtoSplit
} from './MixtoPaymentSelector';
import { db, getColRef, getDocRef } from '../firebase';
import {
  calcularRepartoFinanciero,
  calculatePosTotals,
  compareOrdersForDeliveryRoute,
  compareProductsBySkuAsc,
  computeCompactedCourierRouteUpdates,
  computeOrderEditStockDelta,
  computeReindexedCourierRouteUpdates,
  formatCOP,
  formatFirestoreError,
  formatQuantity,
  getOrderPaymentBreakdown,
  isActiveDeliveryOrder,
  isOrderAssignedToCourier,
  nextConsecutivo,
  parseQuantityInput,
  roundQuantity,
  sanitizeLocationUrl,
  staffHasRole
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const isInventoryCartItem = (item) =>
  Boolean(item && !item.esManual && item.productId && !String(item.productId).startsWith('manual_'));

export default function EditOrderModal({
  isOpen,
  order,
  onClose,
  products = [],
  clients = [],
  staff = [],
  orders = [],
  config = {},
  activeOperator,
  showToast
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';

  const [selectedClientId, setSelectedClientId] = useState('');
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [clienteDireccion, setClienteDireccion] = useState('');
  const [ubicacionUrl, setUbicacionUrl] = useState('');
  const [cart, setCart] = useState([]);
  const [selectedProductToAdd, setSelectedProductToAdd] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [manualCost, setManualCost] = useState('0');
  const [manualQty, setManualQty] = useState('1');
  const [showManualForm, setShowManualForm] = useState(false);

  const [domiciliarioId, setDomiciliarioId] = useState('');
  const [posicionRuta, setPosicionRuta] = useState(1);
  const [devolverAPendiente, setDevolverAPendiente] = useState(false);
  const [domicilioCosto, setDomicilioCosto] = useState('0');
  const [esDomiExtra, setEsDomiExtra] = useState(false);
  const [deliveryAppPago, setDeliveryAppPago] = useState('CLIENTE');
  const [cobrarDomicilioDeliveryApp, setCobrarDomicilioDeliveryApp] = useState(true);
  const [deliveryAppMedioGasto, setDeliveryAppMedioGasto] = useState('Efectivo');

  const [descuentoUnicoTipo, setDescuentoUnicoTipo] = useState('MONTO');
  const [descuentoUnicoValor, setDescuentoUnicoValor] = useState('0');
  const [motivoDescuento, setMotivoDescuento] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [mixtoSplit, setMixtoSplit] = useState(EMPTY_MIXTO_SPLIT);
  const [usarSaldoAFavor, setUsarSaldoAFavor] = useState(true);
  const [observaciones, setObservaciones] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!order || !isOpen) return;
    setSelectedClientId(order.clienteId || '');
    setClienteNombre(order.clienteNombre || 'Cliente Mostrador');
    setClienteTelefono(order.clienteTelefono || '');
    setClienteDireccion(order.clienteDireccion || '');
    setUbicacionUrl(order.ubicacionUrl || '');
    setCart(
      (order.items || []).map((item) => ({
        ...item,
        esManual: Boolean(item.esManual) || String(item.productId || '').startsWith('manual_')
      }))
    );
    setSelectedProductToAdd('');
    setShowManualForm(false);
    setManualName('');
    setManualPrice('');
    setManualCost('0');
    setManualQty('1');

    const courierKey =
      order.tipoEntrega === 'DELIVERY_APP'
        ? '__DELIVERY_APP__'
        : order.domiciliarioId || '';
    setDomiciliarioId(courierKey);
    setDevolverAPendiente(false);
    if (courierKey && courierKey !== '__DELIVERY_APP__') {
      const courierRouteList = (orders || [])
        .filter((o) => isActiveDeliveryOrder(o) && isOrderAssignedToCourier(o, courierKey))
        .sort(compareOrdersForDeliveryRoute);
      const currentIdx = courierRouteList.findIndex((o) => o.id === order.id);
      setPosicionRuta(currentIdx >= 0 ? currentIdx + 1 : courierRouteList.length + 1);
    } else {
      setPosicionRuta(1);
    }
    setEsDomiExtra(Boolean(order.esDomiExtra && courierKey && courierKey !== '__DELIVERY_APP__'));
    const refDomCost =
      order.domicilioCostoReferencia !== undefined
        ? Number(order.domicilioCostoReferencia) || 0
        : Number(order.domicilioCosto) || 0;
    setDomicilioCosto(String(Math.max(0, Math.round(refDomCost))));
    setDeliveryAppPago(order.deliveryAppPago || 'CLIENTE');
    setCobrarDomicilioDeliveryApp(
      order.deliveryAppPago === 'DESPACHO' ? (Number(order.domicilioCosto) || 0) > 0 : true
    );
    setDeliveryAppMedioGasto('Efectivo');

    setDescuentoUnicoTipo('MONTO');
    setDescuentoUnicoValor(String(Math.max(0, Math.round(Number(order.descuentoUnico) || 0))));
    setMotivoDescuento(order.motivoDescuento || '');

    const breakdown = getOrderPaymentBreakdown(order);
    const rawDetailMethod = order.tipoPagoDetalle || order.medioPago || 'Efectivo';
    const isUnconfirmed = Boolean(
      order.pagoPorConfirmar === true ||
        order.medioPago === 'Por Confirmar' ||
        rawDetailMethod === 'Por Confirmar'
    );
    const isDeliveredFullyPaid =
      order.estado === 'Entregado' &&
      (Number(order.saldoPendiente) || 0) === 0 &&
      (Number(order.montoPagado) || 0) > 0;
    const shouldUseMixto =
      !isUnconfirmed &&
      (breakdown.hasSplit ||
        breakdown.datafono > 0 ||
        rawDetailMethod === 'Mixto' ||
        order.medioPago === 'Mixto' ||
        order.medioPago === 'Datáfono');
    const initialMethod =
      isUnconfirmed && order.estado !== 'Entregado'
        ? 'Por Confirmar'
        : shouldUseMixto
          ? 'Mixto'
          : isDeliveredFullyPaid && rawDetailMethod === 'Crédito'
            ? order.medioPago === 'Transferencia'
              ? 'Transferencia'
              : 'Efectivo'
            : rawDetailMethod;
    setMedioPago(initialMethod);
    setMixtoSplit({
      efectivo: breakdown.efectivo > 0 ? String(breakdown.efectivo) : '',
      transferencia: breakdown.transferencia > 0 ? String(breakdown.transferencia) : '',
      credito: breakdown.credito > 0 ? String(breakdown.credito) : '',
      datafono: breakdown.datafono > 0 ? String(breakdown.datafono) : ''
    });
    setUsarSaldoAFavor((Number(order.saldoAFavorAplicado) || 0) > 0);
    setObservaciones(order.observaciones || '');
  }, [order, isOpen]);

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products]
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.activo !== false).sort(compareProductsBySkuAsc),
    [products]
  );

  const couriersList = useMemo(
    () =>
      staff.filter(
        (s) => staffHasRole(s, 'Domiciliario') && s.activo !== false && s.uid === s.id
      ),
    [staff]
  );

  const prevQtyByProductId = useMemo(() => {
    const map = new Map();
    for (const item of order?.items || []) {
      if (!isInventoryCartItem(item)) continue;
      map.set(
        item.productId,
        roundQuantity((map.get(item.productId) || 0) + (Number(item.cantidad) || 0))
      );
    }
    return map;
  }, [order]);

  const selectedClientObj = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const restoredClientForTotals = useMemo(() => {
    if (!selectedClientObj || !order) return null;
    if (selectedClientObj.id === order.clienteId) {
      return {
        ...selectedClientObj,
        saldoCxC: Math.max(
          0,
          (Number(selectedClientObj.saldoCxC) || 0) - (Number(order.saldoPendiente) || 0)
        ),
        saldoAFavor:
          Math.max(0, Math.round(Number(selectedClientObj.saldoAFavor) || 0)) +
          Math.max(0, Math.round(Number(order.saldoAFavorAplicado) || 0))
      };
    }
    return selectedClientObj;
  }, [selectedClientObj, order]);

  const isDeliveryApp = domiciliarioId === '__DELIVERY_APP__';
  const assignedCourier =
    !isDeliveryApp && domiciliarioId
      ? couriersList.find((m) => m.id === domiciliarioId) || null
      : null;
  const deliveryMode = isDeliveryApp ? 'DELIVERY_APP' : assignedCourier ? 'INTERNO' : 'RETIRO';

  const activeCourierOtherOrders = useMemo(() => {
    if (!assignedCourier || !order) return [];
    return (orders || [])
      .filter(
        (o) =>
          o.id !== order.id &&
          isActiveDeliveryOrder(o) &&
          isOrderAssignedToCourier(o, assignedCourier.id)
      )
      .sort(compareOrdersForDeliveryRoute);
  }, [orders, assignedCourier, order]);

  const maxRoutePosition = activeCourierOtherOrders.length + 1;
  const effectiveRoutePosition = Math.min(
    Math.max(1, Number(posicionRuta) || 1),
    maxRoutePosition
  );

  const prevTipoEntregaPreview = order
    ? order.tipoEntrega ||
      (order.domiciliario === 'Delivery App'
        ? 'DELIVERY_APP'
        : order.domiciliarioId
          ? 'DOMICILIARIO'
          : 'RETIRO_BODEGA')
    : 'RETIRO_BODEGA';
  const nextTipoEntregaPreview = isDeliveryApp
    ? 'DELIVERY_APP'
    : assignedCourier
      ? 'DOMICILIARIO'
      : 'RETIRO_BODEGA';
  const assignmentChangedPreview = Boolean(
    order &&
      ((order.domiciliarioId || null) !== (assignedCourier?.id || null) ||
        prevTipoEntregaPreview !== nextTipoEntregaPreview)
  );
  const willRevertDeliveredToPending = Boolean(
    order && order.estado === 'Entregado' && isAdmin && (devolverAPendiente || assignmentChangedPreview)
  );
  const willBePending = Boolean(
    order && (order.estado !== 'Entregado' || willRevertDeliveredToPending)
  );

  const parsedMixto = useMemo(() => parseMixtoSplit(mixtoSplit), [mixtoSplit]);

  const totals = useMemo(
    () =>
      calculatePosTotals({
        cart,
        client: restoredClientForTotals,
        descuentoUnicoTipo,
        descuentoUnicoValor,
        domicilioCosto,
        medioPago,
        mixtoSplit: medioPago === 'Mixto' ? mixtoSplit : null,
        usarSaldoAFavor,
        deliveryMode,
        deliveryAppPago,
        cobrarDomicilioDeliveryApp
      }),
    [
      cart,
      restoredClientForTotals,
      descuentoUnicoTipo,
      descuentoUnicoValor,
      domicilioCosto,
      medioPago,
      mixtoSplit,
      usarSaldoAFavor,
      deliveryMode,
      deliveryAppPago,
      cobrarDomicilioDeliveryApp
    ]
  );

  if (!order) return null;

  const getAvailableLimitForProduct = (productId) => {
    const live = productsById.get(productId);
    const liveStock = roundQuantity(live?.stock);
    const prevHeld = roundQuantity(prevQtyByProductId.get(productId) || 0);
    return roundQuantity(liveStock + prevHeld);
  };

  const handleAddInventoryProduct = () => {
    if (!selectedProductToAdd) return;
    const prod = productsById.get(selectedProductToAdd);
    if (!prod || prod.activo === false) {
      return showToast('Producto no disponible para agregar', 'warning');
    }
    const maxAvail = getAvailableLimitForProduct(prod.id);
    if (!isAdmin && maxAvail <= 0) {
      return showToast('Producto sin stock disponible', 'warning');
    }
    const current = cart.find((item) => item.productId === prod.id);
    if (!isAdmin && current && current.cantidad >= maxAvail - 1e-6) {
      return showToast(`Stock insuficiente (máx disponible: ${formatQuantity(maxAvail)})`, 'warning');
    }

    setCart((prev) => {
      if (current) {
        const nextQty = isAdmin
          ? roundQuantity(current.cantidad + 1)
          : Math.min(maxAvail, roundQuantity(current.cantidad + 1));
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, cantidad: nextQty } : i
        );
      }
      const initialQty = isAdmin ? 1 : Math.min(1, maxAvail);
      return [
        ...prev,
        {
          productId: prod.id,
          nombre: prod.nombre,
          precioUnitario: Number(prod.precio) || 0,
          costoUnitario: Number(prod.costo) || 0,
          cantidad: initialQty,
          esManual: false
        }
      ];
    });
    setSelectedProductToAdd('');
  };

  const handleAddManualItem = () => {
    const cleanName = manualName.trim().slice(0, 200);
    const price = Math.round(Number(manualPrice));
    const cost = isAdmin ? Math.round(Number(manualCost) || 0) : 0;
    const qty = parseQuantityInput(manualQty);

    if (!cleanName) return showToast('Ingresa el nombre del producto manual', 'warning');
    if (!Number.isFinite(price) || price < 0) {
      return showToast('Ingresa un precio válido (>= 0)', 'warning');
    }
    if (!Number.isFinite(cost) || cost < 0) {
      return showToast('Ingresa un costo válido (>= 0)', 'warning');
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return showToast('La cantidad debe ser un número mayor que cero (acepta decimales)', 'warning');
    }

    const manualId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setCart((prev) => [
      ...prev,
      {
        productId: manualId,
        nombre: cleanName,
        precioUnitario: price,
        costoUnitario: cost,
        cantidad: qty,
        esManual: true
      }
    ]);
    setManualName('');
    setManualPrice('');
    setManualCost('0');
    setManualQty('1');
    setShowManualForm(false);
  };

  const handleSetQty = (productId, rawNextQty) => {
    const item = cart.find((i) => i.productId === productId);
    if (!item) return false;
    const nextQty = roundQuantity(rawNextQty);
    if (nextQty <= 0) {
      if (cart.length <= 1) {
        showToast('El despacho debe conservar al menos un producto', 'warning');
        return false;
      }
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      return true;
    }
    if (!item.esManual && !isAdmin) {
      const maxAvail = getAvailableLimitForProduct(productId);
      if (nextQty > maxAvail + 1e-6) {
        showToast(`Solo hay ${formatQuantity(maxAvail)} unidades disponibles`, 'warning');
        return false;
      }
    }
    setCart((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, cantidad: nextQty } : i))
    );
    return true;
  };

  const handleUpdateQty = (productId, delta) => {
    const item = cart.find((i) => i.productId === productId);
    if (!item) return;
    const nextQty = roundQuantity(item.cantidad + delta);
    handleSetQty(productId, nextQty);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (cart.length === 0) return showToast('El despacho debe tener al menos un producto', 'warning');
    const cleanClientName = clienteNombre.trim();
    if (!cleanClientName) return showToast('El nombre del cliente es obligatorio', 'warning');

    if (medioPago === 'Crédito' && totals.totalACobrar > 0 && !selectedClientObj) {
      return showToast('Selecciona un cliente del catálogo para pagos a crédito', 'warning');
    }
    if (medioPago === 'Mixto' && totals.totalACobrar > 0) {
      if (parsedMixto.totalAssigned !== totals.totalACobrar) {
        return showToast(
          `En pago Mixto la suma de Efectivo, Transferencia, Crédito y Datáfono debe ser exacta (${formatCOP(totals.totalACobrar)})`,
          'warning'
        );
      }
      if (parsedMixto.credito > 0 && !selectedClientObj) {
        return showToast(
          'Selecciona un cliente del catálogo para asignar saldo a Crédito en pago Mixto',
          'warning'
        );
      }
    }
    if (totals.descuentoUnico > 0 && !motivoDescuento.trim()) {
      return showToast('Ingresa el motivo del descuento de única vez', 'warning');
    }

    const cleanUbicacionUrl = sanitizeLocationUrl(ubicacionUrl);
    if (cleanUbicacionUrl === null) {
      return showToast(
        'La URL de ubicación es inválida (debe iniciar con http:// o https://)',
        'warning'
      );
    }

    if (domiciliarioId && !isDeliveryApp && !assignedCourier) {
      return showToast('El domiciliario seleccionado no está activo', 'warning');
    }

    const domiciliarioNombre = isDeliveryApp
      ? 'Delivery App'
      : assignedCourier
        ? assignedCourier.nombre
        : 'Retiro en Bodega';
    const resolvedMedioPago =
      medioPago === 'Mixto'
        ? parsedMixto.activeCount > 1
          ? 'Mixto'
          : parsedMixto.singleMethod || 'Mixto'
        : medioPago;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', order.id);
      const adjustMovRef = doc(getColRef('movements'));
      const gastoDeltaMovRef = doc(getColRef('movements'));
      let logMeta = null;

      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El despacho ya no existe');
        const liveOrder = liveOrderSnap.data();

        const isAlreadyDelivered = liveOrder.estado === 'Entregado';
        if (liveOrder.estado === 'Anulado') {
          throw new Error('Este pedido está Anulado; edítalo desde la opción de entregas anuladas.');
        }
        if (!isAdmin && liveOrder.estado !== 'Pendiente' && liveOrder.estado !== 'En Ruta') {
          throw new Error(
            'Este pedido ya fue marcado como Entregado y solo el Administrador puede editarlo.'
          );
        }

        // Recolectar mapa previo y nuevo de productos de inventario
        const livePrevQtyMap = new Map();
        for (const item of liveOrder.items || []) {
          if (!isInventoryCartItem(item)) continue;
          livePrevQtyMap.set(
            item.productId,
            roundQuantity((livePrevQtyMap.get(item.productId) || 0) + (Number(item.cantidad) || 0))
          );
        }
        const nextQtyMap = new Map();
        for (const item of cart) {
          if (!isInventoryCartItem(item)) continue;
          nextQtyMap.set(
            item.productId,
            roundQuantity((nextQtyMap.get(item.productId) || 0) + (Number(item.cantidad) || 0))
          );
        }

        const allProductIds = [...new Set([...livePrevQtyMap.keys(), ...nextQtyMap.keys()])];
        const productSnaps = new Map();
        for (const pid of allProductIds) {
          const prevQ = roundQuantity(livePrevQtyMap.get(pid) || 0);
          const nextQ = roundQuantity(nextQtyMap.get(pid) || 0);
          if (Math.abs(prevQ - nextQ) > 1e-6) {
            productSnaps.set(pid, await tx.get(getDocRef('products', pid)));
          }
        }

        const prevClientId = liveOrder.clienteId || null;
        const nextClientId = selectedClientObj?.id || null;
        const prevClientRef = prevClientId ? getDocRef('clients', prevClientId) : null;
        const nextClientRef = nextClientId ? getDocRef('clients', nextClientId) : null;

        const prevClientSnap = prevClientRef ? await tx.get(prevClientRef) : null;
        const nextClientSnap =
          nextClientRef && nextClientId !== prevClientId
            ? await tx.get(nextClientRef)
            : prevClientSnap;

        // Validar ruta y cambio de entrega si cambió de domiciliario, modalidad o posición de prioridad (solo en pedidos activos)
        const prevTipoEntrega =
          liveOrder.tipoEntrega ||
          (liveOrder.domiciliario === 'Delivery App'
            ? 'DELIVERY_APP'
            : liveOrder.domiciliarioId
              ? 'DOMICILIARIO'
              : 'RETIRO_BODEGA');
        const nextTipoEntrega = isDeliveryApp
          ? 'DELIVERY_APP'
          : assignedCourier
            ? 'DOMICILIARIO'
            : 'RETIRO_BODEGA';
        const prevCourierId = liveOrder.domiciliarioId || null;
        const nextCourierId = assignedCourier ? assignedCourier.id : null;
        const courierChanged = prevCourierId !== nextCourierId;
        const deliveryModeChanged = prevTipoEntrega !== nextTipoEntrega;
        const assignmentChanged = courierChanged || deliveryModeChanged;
        const revertDeliveredToPending =
          isAlreadyDelivered && isAdmin && (devolverAPendiente || assignmentChanged);
        const targetIsDelivered = isAlreadyDelivered && !revertDeliveredToPending;

        // Leer órdenes activas de ruta (domiciliario destino y domiciliario anterior) antes de cualquier escritura
        const routeOrderIdsToRead = new Set();
        if (!targetIsDelivered) {
          for (const o of orders || []) {
            if (!o?.id || o.id === order.id || !isActiveDeliveryOrder(o)) continue;
            if (
              (nextCourierId && isOrderAssignedToCourier(o, nextCourierId)) ||
              (courierChanged && prevCourierId && isOrderAssignedToCourier(o, prevCourierId))
            ) {
              routeOrderIdsToRead.add(o.id);
            }
          }
        }
        const liveRouteSiblingOrders = [];
        for (const siblingId of routeOrderIdsToRead) {
          const siblingSnap = await tx.get(getDocRef('orders', siblingId));
          if (siblingSnap.exists()) {
            liveRouteSiblingOrders.push({ id: siblingSnap.id, ...siblingSnap.data() });
          }
        }

        let nextOrderRoutePos = targetIsDelivered ? null : liveOrder.ordenRuta ?? null;
        let siblingRouteUpdates = [];
        if (!targetIsDelivered) {
          if (!nextCourierId) {
            nextOrderRoutePos = null;
          } else {
            const reindexed = computeReindexedCourierRouteUpdates({
              targetOrderId: order.id,
              targetCourierId: nextCourierId,
              desiredPosition: effectiveRoutePosition,
              activeOrders: liveRouteSiblingOrders
            });
            nextOrderRoutePos = reindexed.finalOrderRoutePos;
            siblingRouteUpdates.push(...reindexed.otherOrderUpdates);
          }
          if (courierChanged && prevCourierId) {
            const compactedPrev = computeCompactedCourierRouteUpdates({
              courierId: prevCourierId,
              excludeOrderId: order.id,
              activeOrders: liveRouteSiblingOrders
            });
            siblingRouteUpdates.push(...compactedPrev);
          }
        }
        const routePositionChanged =
          !targetIsDelivered &&
          Boolean(nextCourierId) &&
          Number(liveOrder.ordenRuta || 0) !== Number(nextOrderRoutePos || 0);

        // Validar stock y pendientes por cada producto modificado
        const stockPatches = [];
        const nextStockReductionsObj = {};
        const nextStockPendingAdditionsObj = {};
        for (const [pid, qty] of nextQtyMap.entries()) {
          const prevRed =
            liveOrder.stockReductions && pid in liveOrder.stockReductions
              ? roundQuantity(Number(liveOrder.stockReductions[pid]) || 0)
              : roundQuantity(livePrevQtyMap.get(pid) || 0);
          const prevPend = roundQuantity(Number(liveOrder.stockPendingAdditions?.[pid]) || 0);
          nextStockReductionsObj[pid] = prevRed;
          if (prevPend > 0) nextStockPendingAdditionsObj[pid] = prevPend;
        }

        for (const [pid, snap] of productSnaps.entries()) {
          if (!snap.exists()) {
            throw new Error(`Un producto del pedido ya no existe en el inventario`);
          }
          const currentProd = snap.data();
          const prevQ = roundQuantity(livePrevQtyMap.get(pid) || 0);
          const nextQ = roundQuantity(nextQtyMap.get(pid) || 0);
          const delta = roundQuantity(nextQ - prevQ);
          const liveStock = roundQuantity(currentProd.stock);
          const livePending = roundQuantity(currentProd.unidadesPendientesIngreso || 0);
          const prevStockReduction =
            liveOrder.stockReductions && pid in liveOrder.stockReductions
              ? roundQuantity(Number(liveOrder.stockReductions[pid]) || 0)
              : prevQ;
          const prevPendingAdded = roundQuantity(
            Number(liveOrder.stockPendingAdditions?.[pid]) || 0
          );

          if (delta > 0 && currentProd.activo === false) {
            throw new Error(`El producto ${currentProd.nombre} está archivado`);
          }

          const editStock = computeOrderEditStockDelta({
            liveStock,
            livePending,
            delta,
            prevStockReduction,
            prevPendingAdded,
            allowZeroStock: isAdmin
          });
          if (!editStock.allowed) {
            throw new Error(
              `Stock insuficiente para ${currentProd.nombre} (disponible: ${formatQuantity(liveStock)}, faltan: ${formatQuantity(delta)})`
            );
          }

          if (nextQ > 0) {
            nextStockReductionsObj[pid] = editStock.nextStockReduction;
            if (editStock.nextPendingAdded > 0) {
              nextStockPendingAdditionsObj[pid] = editStock.nextPendingAdded;
            } else {
              delete nextStockPendingAdditionsObj[pid];
            }
          } else {
            delete nextStockReductionsObj[pid];
            delete nextStockPendingAdditionsObj[pid];
          }

          if (!isAdmin && editStock.nextPending !== livePending) {
            throw new Error(
              `El producto ${currentProd.nombre} tiene unidades pendientes de ingresar en este pedido; solo el Administrador puede modificar su cantidad.`
            );
          }

          stockPatches.push({
            ref: snap.ref,
            nextStock: editStock.nextStock,
            nextPending: editStock.nextPending,
            updatePending: editStock.nextPending !== livePending
          });
        }

        // Validar y calcular saldos de clientes (CxC y Saldo a Favor)
        const prevPending = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const prevFavorApplied = Math.max(0, Math.round(Number(liveOrder.saldoAFavorAplicado) || 0));

        if (prevClientRef && !prevClientSnap?.exists()) {
          throw new Error('El cliente original del pedido ya no existe');
        }
        if (nextClientRef && !nextClientSnap?.exists()) {
          throw new Error('El cliente seleccionado ya no existe');
        }

        let liveTotals = totals;
        const clientUpdates = [];

        if (prevClientId === nextClientId) {
          if (nextClientRef) {
            const liveData = nextClientSnap.data();
            const liveCxC = Math.max(0, Math.round(Number(liveData.saldoCxC) || 0));
            const liveFavor = Math.max(0, Math.round(Number(liveData.saldoAFavor) || 0));
            if (liveCxC < prevPending) {
              throw new Error(
                'La cartera del cliente cambió (ya recibió abonos). Anula el pedido si necesitas cambiarlo.'
              );
            }
            const baseCxC = liveCxC - prevPending;
            const baseFavor = liveFavor + prevFavorApplied;
            liveTotals = calculatePosTotals({
              cart,
              client: { ...liveData, saldoCxC: baseCxC, saldoAFavor: baseFavor },
              descuentoUnicoTipo,
              descuentoUnicoValor,
              domicilioCosto,
              medioPago,
              mixtoSplit: medioPago === 'Mixto' ? mixtoSplit : null,
              usarSaldoAFavor,
              deliveryMode,
              deliveryAppPago,
              cobrarDomicilioDeliveryApp
            });
            if (
              liveTotals.saldoCredito > 0 &&
              baseCxC + liveTotals.saldoCredito > (Number(liveData.limiteCredito) || 0)
            ) {
              throw new Error('La edición supera el cupo de crédito disponible del cliente');
            }
            const finalCxC = baseCxC + liveTotals.saldoCredito;
            const finalFavor = baseFavor - liveTotals.saldoAFavorAplicado;
            if (finalCxC !== liveCxC || finalFavor !== liveFavor) {
              clientUpdates.push({
                ref: nextClientRef,
                patch: {
                  saldoCxC: finalCxC,
                  saldoAFavor: finalFavor,
                  ultimoAjustePedidoId: orderRef.id
                }
              });
            }
          }
        } else {
          if (prevClientRef) {
            const prevData = prevClientSnap.data();
            const livePrevCxC = Math.max(0, Math.round(Number(prevData.saldoCxC) || 0));
            const livePrevFavor = Math.max(0, Math.round(Number(prevData.saldoAFavor) || 0));
            if (livePrevCxC < prevPending) {
              throw new Error(
                'El cliente original ya tuvo abonos sobre este saldo pendiente y no se puede reasignar.'
              );
            }
            if (prevPending > 0 || prevFavorApplied > 0) {
              clientUpdates.push({
                ref: prevClientRef,
                patch: {
                  saldoCxC: livePrevCxC - prevPending,
                  saldoAFavor: livePrevFavor + prevFavorApplied,
                  ultimoAjustePedidoId: orderRef.id
                }
              });
            }
          }
          if (nextClientRef) {
            const nextData = nextClientSnap.data();
            const liveNextCxC = Math.max(0, Math.round(Number(nextData.saldoCxC) || 0));
            const liveNextFavor = Math.max(0, Math.round(Number(nextData.saldoAFavor) || 0));
            liveTotals = calculatePosTotals({
              cart,
              client: nextData,
              descuentoUnicoTipo,
              descuentoUnicoValor,
              domicilioCosto,
              medioPago,
              mixtoSplit: medioPago === 'Mixto' ? mixtoSplit : null,
              usarSaldoAFavor,
              deliveryMode,
              deliveryAppPago,
              cobrarDomicilioDeliveryApp
            });
            if (
              liveTotals.saldoCredito > 0 &&
              liveNextCxC + liveTotals.saldoCredito > (Number(nextData.limiteCredito) || 0)
            ) {
              throw new Error('La edición supera el cupo de crédito disponible del cliente');
            }
            if (liveTotals.saldoCredito > 0 || liveTotals.saldoAFavorAplicado > 0) {
              clientUpdates.push({
                ref: nextClientRef,
                patch: {
                  saldoCxC: liveNextCxC + liveTotals.saldoCredito,
                  saldoAFavor: liveNextFavor - liveTotals.saldoAFavorAplicado,
                  ultimoAjustePedidoId: orderRef.id
                }
              });
            }
          }
        }

        // Cálculo de deltas contables para cuadrar KPIs y contra-asientos futuros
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
        const prevDatafono =
          Number(
            liveOrder.montoPagadoDatafono ??
              (liveOrder.medioPago === 'Datáfono' ? liveOrder.montoPagado : 0)
          ) || 0;
        const prevPaid = Math.round(
          Number(liveOrder.montoPagado) || prevCash + prevTransfer + prevDatafono
        );

        const nextCash =
          medioPago === 'Mixto'
            ? parsedMixto.efectivo
            : medioPago === 'Efectivo'
              ? liveTotals.montoPagadoHoy
              : 0;
        const nextTransfer =
          medioPago === 'Mixto'
            ? parsedMixto.transferencia
            : medioPago === 'Transferencia'
              ? liveTotals.montoPagadoHoy
              : 0;
        const nextDatafono =
          medioPago === 'Mixto'
            ? parsedMixto.datafono
            : medioPago === 'Datáfono'
              ? liveTotals.montoPagadoHoy
              : 0;

        const deltaMonto = liveTotals.montoPagadoHoy - prevPaid;
        const deltaEfectivo = nextCash - prevCash;
        const deltaTransferencia = nextTransfer - prevTransfer;
        const deltaDatafono = nextDatafono - prevDatafono;

        const nextCovered = liveTotals.montoPagadoHoy + liveTotals.saldoAFavorAplicado;
        const prop = liveTotals.totalFinal > 0 ? Math.min(1, nextCovered / liveTotals.totalFinal) : 0;
        const nextReparto = calcularRepartoFinanciero(
          nextCovered,
          Math.round(liveTotals.costoTotalMercancia * prop),
          config.porcentajeOperativo
        );
        const prevCovered = prevPaid + prevFavorApplied;
        const prevTotalOrder = Number(liveOrder.total) || 0;
        const prevCostOrder = Number(liveOrder.costoTotalMercancia) || 0;
        const prevProp =
          prevTotalOrder > 0 ? Math.min(1, prevCovered / prevTotalOrder) : 0;
        const prevReparto = isAlreadyDelivered
          ? calcularRepartoFinanciero(
              prevCovered,
              Math.round(prevCostOrder * prevProp),
              config.porcentajeOperativo
            )
          : liveOrder.reparto || {};
        const deltaReposicion =
          nextReparto.costoReposicion - (Number(prevReparto.costoReposicion) || 0);
        const deltaOperativo = nextReparto.montoOperativo - (Number(prevReparto.montoOperativo) || 0);
        const deltaUtilidad = nextReparto.montoUtilidad - (Number(prevReparto.montoUtilidad) || 0);

        const prevCostoDespacho = Number(liveOrder.costoDomicilioDespacho) || 0;
        const deltaCostoDespacho = liveTotals.costoDomicilioDespacho - prevCostoDespacho;

        const isPagoPorConfirmar = !targetIsDelivered && medioPago === 'Por Confirmar';
        const hasProofStill = Boolean(liveOrder.tieneSoportePago && nextTransfer > 0);
        const valorEsperadoEntrega = isPagoPorConfirmar
          ? liveTotals.totalACobrar
          : resolvedMedioPago === 'Crédito'
            ? 0
            : medioPago === 'Mixto'
              ? liveTotals.saldoCredito > 0
                ? liveTotals.saldoCredito
                : hasProofStill
                  ? Math.max(0, liveTotals.montoPagadoHoy - nextTransfer)
                  : liveTotals.montoPagadoHoy
              : hasProofStill
                ? 0
                : liveTotals.montoPagadoHoy;
        const medioEsperadoEntrega = isPagoPorConfirmar
          ? 'Por Confirmar'
          : resolvedMedioPago === 'Crédito'
            ? 'Crédito'
            : medioPago === 'Mixto'
              ? liveTotals.saldoCredito > 0
                ? 'Efectivo'
                : hasProofStill && nextCash > 0 && nextDatafono === 0
                  ? 'Efectivo'
                  : hasProofStill && nextDatafono > 0 && nextCash === 0
                    ? 'Datáfono'
                    : resolvedMedioPago
              : resolvedMedioPago;

        const prevAdjustIds = Array.isArray(liveOrder.movimientosAjusteIds)
          ? liveOrder.movimientosAjusteIds
          : [];
        const needsAdjustMov =
          deltaMonto !== 0 ||
          deltaEfectivo !== 0 ||
          deltaTransferencia !== 0 ||
          deltaDatafono !== 0 ||
          deltaReposicion !== 0 ||
          deltaOperativo !== 0 ||
          deltaUtilidad !== 0;

        const nextEstado = targetIsDelivered
          ? 'Entregado'
          : assignmentChanged || revertDeliveredToPending || !assignedCourier
            ? 'Pendiente'
            : liveOrder.estado;

        const resetCourierFlowPatch =
          !targetIsDelivered && (assignmentChanged || revertDeliveredToPending)
            ? {
                asignadoAt: nowIso,
                ordenAceptadaAt: null,
                saludoWhatsappAt: null,
                llegadaClienteAt: null,
                ordenRutaActualizadoAt: nowIso,
                ...(revertDeliveredToPending
                  ? {
                      fechaEntrega: null,
                      confirmacionValorCompleto: false,
                      valorRecibidoEntrega: 0,
                      montoRecibidoEfectivoEntrega: 0,
                      montoRecibidoTransferenciaEntrega: 0,
                      montoRecibidoDatafonoEntrega: 0,
                      medioRecibidoEntrega: null,
                      recaudoEfectivoEntrega: 0,
                      novedadPendiente: false,
                      novedadResumen: ''
                    }
                  : {})
              }
            : routePositionChanged
              ? { ordenRutaActualizadoAt: nowIso }
              : {};

        const deliveredPaymentSyncPatch = targetIsDelivered
          ? {
              valorRecibidoEntrega: liveTotals.montoPagadoHoy,
              montoRecibidoEfectivoEntrega: nextCash,
              montoRecibidoTransferenciaEntrega: nextTransfer,
              montoRecibidoDatafonoEntrega: nextDatafono,
              medioRecibidoEntrega: resolvedMedioPago,
              recaudoEfectivoEntrega: assignedCourier ? nextCash : 0
            }
          : {};

        const cleanObs = observaciones.trim().slice(0, 500);

        // Escribir actualizaciones en orden limpio tras lecturas
        tx.update(orderRef, {
          clienteId: nextClientId,
          clienteNombre: cleanClientName.slice(0, 200),
          clienteDireccion: clienteDireccion.trim().slice(0, 250),
          clienteTelefono: clienteTelefono.trim().slice(0, 40),
          ubicacionUrl: cleanUbicacionUrl,
          items: cart,
          tieneProductosManuales: cart.some((item) => Boolean(item.esManual)),
          productIds: [...nextQtyMap.keys()],
          stockReductions: nextStockReductionsObj,
          stockPendingAdditions: nextStockPendingAdditionsObj,
          tieneStockPendienteIngreso: Object.keys(nextStockPendingAdditionsObj).length > 0,
          subtotal: liveTotals.subtotal,
          descuentoTarifa: liveTotals.descuentoTarifa,
          descuentoUnico: liveTotals.descuentoUnico,
          motivoDescuento: motivoDescuento.trim(),
          observaciones: cleanObs,
          domicilioCosto: liveTotals.domicilioCosto,
          domicilioCostoReferencia: liveTotals.domicilioCostoReferencia,
          costoDomicilioDespacho: liveTotals.costoDomicilioDespacho,
          tipoEntrega: isDeliveryApp
            ? 'DELIVERY_APP'
            : assignedCourier
              ? 'DOMICILIARIO'
              : 'RETIRO_BODEGA',
          deliveryAppPago: isDeliveryApp ? deliveryAppPago : null,
          domiciliarioId: assignedCourier ? assignedCourier.id : null,
          domiciliario: domiciliarioNombre,
          esDomiExtra: Boolean(assignedCourier && esDomiExtra),
          ordenRuta: nextOrderRoutePos,
          total: liveTotals.totalFinal,
          saldoAFavorAplicado: liveTotals.saldoAFavorAplicado,
          totalACobrar: liveTotals.totalACobrar,
          costoTotalMercancia: liveTotals.costoTotalMercancia,
          montoPagado: liveTotals.montoPagadoHoy,
          saldoPendiente: liveTotals.saldoCredito,
          montoPagadoEfectivo: nextCash,
          montoPagadoTransferencia: nextTransfer,
          montoPagadoDatafono: nextDatafono,
          valorEsperadoEntrega,
          medioEsperadoEntrega,
          pagoPorConfirmar: isPagoPorConfirmar,
          medioPago: resolvedMedioPago,
          tipoPagoDetalle: medioPago,
          soporteCargadoEnBodega: Boolean(liveOrder.soporteCargadoEnBodega && hasProofStill),
          estado: nextEstado,
          reparto: nextReparto,
          ultimaEdicionAt: nowIso,
          ultimaEdicionPor: activeOperator.nombre,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...resetCourierFlowPatch,
          ...deliveredPaymentSyncPatch,
          ...(needsAdjustMov
            ? { movimientosAjusteIds: [...prevAdjustIds, adjustMovRef.id] }
            : {})
        });

        for (const routeUpd of siblingRouteUpdates) {
          tx.update(getDocRef('orders', routeUpd.id), {
            ordenRuta: routeUpd.ordenRuta,
            ordenRutaActualizadoAt: nowIso,
            ultimoCambioPor: activeOperator.nombre,
            ultimoCambioPorId: activeOperator.id
          });
        }

        for (const sp of stockPatches) {
          const prodPatch = {
            stock: sp.nextStock,
            ultimoPedidoId: orderRef.id
          };
          if (sp.updatePending) {
            prodPatch.unidadesPendientesIngreso = sp.nextPending;
          }
          tx.update(sp.ref, prodPatch);
        }

        for (const cu of clientUpdates) {
          tx.update(cu.ref, cu.patch);
        }

        if (needsAdjustMov) {
          tx.set(adjustMovRef, {
            consecutivo: nextConsecutivo('AJU'),
            tipo: 'AJUSTE_PEDIDO',
            descripcion: `Edición despacho ${liveOrder.consecutivo} (${cleanClientName}) · Total: ${formatCOP(liveTotals.totalFinal)} (${resolvedMedioPago})`,
            observaciones: cleanObs,
            monto: deltaMonto,
            deltaEfectivo,
            deltaTransferencia,
            deltaDatafono,
            costoReposicion: deltaReposicion,
            montoOperativo: deltaOperativo,
            montoUtilidad: deltaUtilidad,
            medioPago: resolvedMedioPago,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: orderRef.id
          });
        }

        if (deltaCostoDespacho !== 0) {
          tx.set(gastoDeltaMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'GASTO_OPERATIVO',
            descripcion: `[Delivery App] Ajuste gasto despacho ${liveOrder.consecutivo}`,
            observaciones: cleanObs,
            monto: deltaCostoDespacho,
            costoReposicion: 0,
            montoOperativo: -deltaCostoDespacho,
            montoUtilidad: 0,
            medioPago: deliveryAppMedioGasto,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: orderRef.id
          });
        }

        logMeta = {
          consecutivo: liveOrder.consecutivo,
          totalFinal: liveTotals.totalFinal
        };
      });

      if (logMeta) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'DESPACHO_EDITADO',
          categoria: 'DESPACHOS',
          descripcion: `Edición de despacho ${logMeta.consecutivo} (${cleanClientName}) · Total: ${formatCOP(logMeta.totalFinal)}`,
          referenciaId: orderRef.id,
          referenciaCodigo: logMeta.consecutivo,
          config,
          fecha: nowIso
        });
      }

      showToast(`Entrega ${order.consecutivo} editada y actualizada`);
      onClose();
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible editar la entrega', 'Editar entrega'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !saving && onClose()}
      title={`Editar Entrega · ${order.consecutivo || ''}`}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl p-3 text-purple-100 space-y-1">
          {order.estado === 'Entregado' ? (
            <>
              <p>
                <strong className="text-orange-300">Modo Administrador · Entrega completada:</strong>{' '}
                Al guardar, el estado seguirá como <strong>Entregado</strong> y se ajustarán
                automáticamente el inventario, los saldos del cliente y la caja.
              </p>
              {order.liquidacionId && (
                <p className="text-[11px] text-amber-200">
                  Este pedido ya figura en una liquidación de nómina cerrada; cambiar el domiciliario
                  o costo de domicilio no modificará liquidaciones anteriores.
                </p>
              )}
            </>
          ) : (
            <p>
              Editable antes de la entrega (estado actual:{' '}
              <strong className="text-orange-300">{order.estado}</strong>). El inventario y los
              saldos se ajustan automáticamente.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Cliente del catálogo</label>
            <ClientAutocomplete
              clients={clients}
              selectedClientId={selectedClientId}
              onSelect={(nextId) => {
                setSelectedClientId(nextId);
                const c = clients.find((item) => item.id === nextId);
                if (c) {
                  setClienteNombre(c.nombre || '');
                  setClienteTelefono(c.telefono || '');
                  setClienteDireccion(c.direccion || '');
                  setUbicacionUrl(c.ubicacionUrl || '');
                }
              }}
              emptyLabel="Cliente Mostrador / Manual"
              placeholder="Escribe letras del nombre o teléfono..."
            />
          </div>
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Nombre en pedido *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={clienteNombre}
              onChange={(e) => setClienteNombre(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
            />
          </div>
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Teléfono WhatsApp</label>
            <input
              type="text"
              maxLength={40}
              value={clienteTelefono}
              onChange={(e) => setClienteTelefono(e.target.value)}
              placeholder="Ej: 3001234567"
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
            />
          </div>
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Dirección de entrega</label>
            <input
              type="text"
              maxLength={250}
              value={clienteDireccion}
              onChange={(e) => setClienteDireccion(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
            />
          </div>
        </div>

        <div>
          <label className="text-slate-400 font-semibold block mb-1">URL Ubicación (Maps / Waze)</label>
          <input
            type="url"
            maxLength={500}
            value={ubicacionUrl}
            onChange={(e) => setUbicacionUrl(e.target.value)}
            placeholder="https://maps.app.goo.gl/..."
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
          />
        </div>

        <div className="bg-[#161a38]/80 border border-purple-500/25 rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-white">Productos del Pedido ({cart.length})</span>
            <button
              type="button"
              onClick={() => setShowManualForm((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-orange-200 font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> Producto Manual
            </button>
          </div>

          {showManualForm && (
            <div className="bg-[#0f1229] border border-orange-500/35 rounded-xl p-3 space-y-2">
              <p className="font-bold text-orange-300">Agregar producto manual (no descontado de inventario)</p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Nombre producto *"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  className="sm:col-span-2 p-2 bg-[#161a38] border border-purple-500/25 rounded-lg text-white"
                />
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="Precio venta *"
                  value={manualPrice}
                  onChange={(e) => setManualPrice(e.target.value)}
                  className="p-2 bg-[#161a38] border border-purple-500/25 rounded-lg text-white"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Cant. (ej: 0.5)"
                  value={manualQty}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*[.,]?\d*$/.test(val)) {
                      setManualQty(val);
                    }
                  }}
                  className="p-2 bg-[#161a38] border border-purple-500/25 rounded-lg text-white"
                />
              </div>
              {isAdmin && (
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="Costo unitario opcional ($)"
                  value={manualCost}
                  onChange={(e) => setManualCost(e.target.value)}
                  className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-lg text-white"
                />
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-3 py-1.5 rounded-lg bg-[#161a38] text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleAddManualItem}
                  className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-bold"
                >
                  Agregar al pedido
                </button>
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <select
              value={selectedProductToAdd}
              onChange={(e) => setSelectedProductToAdd(e.target.value)}
              className="flex-1 p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-white"
            >
              <option value="">Agregar producto del inventario...</option>
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku ? `[${p.sku}] ` : ''}
                  {p.nombre} · {formatCOP(p.precio)} (Disp: {getAvailableLimitForProduct(p.id)})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedProductToAdd}
              onClick={handleAddInventoryProduct}
              className="px-3 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-bold"
            >
              + Agregar
            </button>
          </div>

          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {cart.map((item) => (
              <div
                key={item.productId}
                className="flex items-center justify-between gap-2 bg-[#0f1229] px-3 py-2 rounded-lg border border-purple-500/15"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white truncate flex items-center gap-1.5">
                    <span>{item.nombre}</span>
                    {item.esManual && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/30">
                        Manual
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatCOP(item.precioUnitario)} c/u · Subtotal:{' '}
                    <strong className="text-orange-300">
                      {formatCOP(
                        Math.round((Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0))
                      )}
                    </strong>
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleUpdateQty(item.productId, -1)}
                    className="w-7 h-7 rounded-lg bg-[#161a38] border border-purple-500/30 font-bold text-white"
                  >
                    {item.cantidad <= 1 ? (
                      <Trash2 className="w-3.5 h-3.5 mx-auto text-rose-300" />
                    ) : (
                      '-'
                    )}
                  </button>
                  <DecimalQtyInput
                    value={item.cantidad}
                    ariaLabel={`Cantidad de ${item.nombre}`}
                    onChange={(nextQty) => handleSetQty(item.productId, nextQty)}
                    onZeroOrEmpty={() => handleSetQty(item.productId, 0)}
                    className="w-14 sm:w-16 px-1.5 py-1 text-center font-bold text-white bg-[#161a38] border border-purple-500/30 focus:border-purple-400 focus:outline-none rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleUpdateQty(item.productId, 1)}
                    className="w-7 h-7 rounded-lg bg-[#161a38] border border-purple-500/30 font-bold text-white"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Domiciliario / Tipo entrega</label>
            <select
              value={domiciliarioId}
              onChange={(e) => {
                const nextId = e.target.value;
                setDomiciliarioId(nextId);
                if (!nextId || nextId === '__DELIVERY_APP__') {
                  setEsDomiExtra(false);
                  setPosicionRuta(1);
                } else {
                  const nextRouteList = (orders || [])
                    .filter(
                      (o) =>
                        o.id !== order.id &&
                        isActiveDeliveryOrder(o) &&
                        isOrderAssignedToCourier(o, nextId)
                    )
                    .sort(compareOrdersForDeliveryRoute);
                  if (nextId === order.domiciliarioId && order.ordenRuta) {
                    setPosicionRuta(
                      Math.min(Math.max(1, Number(order.ordenRuta) || 1), nextRouteList.length + 1)
                    );
                  } else {
                    setPosicionRuta(nextRouteList.length + 1);
                  }
                }
              }}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
            >
              <option value="">Retiro en Bodega</option>
              <option value="__DELIVERY_APP__">Delivery App (Externo)</option>
              {couriersList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Costo Domicilio ($)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={domicilioCosto}
              onChange={(e) => setDomicilioCosto(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white"
            />
          </div>
        </div>

        {order.estado === 'Entregado' && isAdmin && (
          <label className="flex items-start gap-2.5 bg-purple-500/15 border border-purple-400/40 rounded-xl p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={devolverAPendiente || assignmentChangedPreview}
              disabled={assignmentChangedPreview}
              onChange={(e) => setDevolverAPendiente(e.target.checked)}
              className="mt-0.5 accent-purple-500 w-4 h-4 shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block font-bold text-purple-100">
                Devolver entrega a estado Pendiente
              </span>
              <span className="block text-[11px] text-purple-200/85">
                {assignmentChangedPreview
                  ? 'Activado automáticamente porque cambiaste el domiciliario o el tipo de entrega. Al guardar volverá a Pendiente y podrás ajustar la posición de prioridad.'
                  : 'Actívalo si deseas reabrir esta entrega confirmada para que vuelva a aparecer en Pendientes.'}
              </span>
            </span>
          </label>
        )}

        {assignedCourier && willBePending && (
          <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-order-route-pos"
                className="font-bold text-cyan-200 text-xs"
              >
                Posición de prioridad de entrega ({assignedCourier.nombre})
              </label>
              <span className="text-[11px] font-bold text-cyan-300">
                {activeCourierOtherOrders.length}{' '}
                {activeCourierOtherOrders.length === 1 ? 'otra parada activa' : 'otras paradas activas'}
              </span>
            </div>
            <select
              id="edit-order-route-pos"
              value={effectiveRoutePosition}
              onChange={(e) => setPosicionRuta(Math.max(1, Number(e.target.value) || 1))}
              className="w-full p-2 bg-[#0f1229] border border-cyan-400/40 rounded-lg text-xs text-white font-semibold"
            >
              {Array.from({ length: maxRoutePosition }, (_, idx) => idx + 1).map((pos) => (
                <option key={pos} value={pos}>
                  Parada #{pos}{' '}
                  {pos === 1
                    ? '(Prioridad #1 · Entregar primero)'
                    : pos === maxRoutePosition
                      ? '(Al final de la ruta)'
                      : ''}
                </option>
              ))}
            </select>
            {activeCourierOtherOrders.length > 0 && (
              <div className="space-y-1 max-h-24 overflow-y-auto pt-1 border-t border-cyan-500/20">
                {activeCourierOtherOrders.map((o, idx) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between text-[11px] text-slate-300 bg-[#0f1229]/70 px-2 py-1 rounded"
                  >
                    <span className="truncate">
                      <strong className="text-cyan-300">#{idx + 1}</strong> {o.consecutivo} · {o.clienteNombre}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0 ml-2">{o.estado}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {assignedCourier && (
          <label className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-500/35 rounded-xl p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={esDomiExtra}
              onChange={(e) => setEsDomiExtra(e.target.checked)}
              className="mt-0.5 accent-amber-500 w-4 h-4 shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block font-bold text-amber-200">
                DOMI EXTRA (Fuera de turno)
              </span>
              <span className="block text-[11px] text-amber-100/80">
                Se liquidará de forma independiente en el pago diario de Domis Extra, sin mezclarse con los turnos ni domicilios de la semana.
              </span>
            </span>
          </label>
        )}

        {isDeliveryApp && (
          <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDeliveryAppPago('CLIENTE')}
                className={`py-2 rounded-lg font-bold border ${
                  deliveryAppPago === 'CLIENTE'
                    ? 'bg-orange-500 text-white border-orange-400'
                    : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                }`}
              >
                Pagado por el cliente
              </button>
              <button
                type="button"
                onClick={() => setDeliveryAppPago('DESPACHO')}
                className={`py-2 rounded-lg font-bold border ${
                  deliveryAppPago === 'DESPACHO'
                    ? 'bg-purple-600 text-white border-purple-400'
                    : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                }`}
              >
                Pagado desde despacho
              </button>
            </div>
            {deliveryAppPago === 'DESPACHO' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cobrarDomicilioDeliveryApp}
                    onChange={(e) => setCobrarDomicilioDeliveryApp(e.target.checked)}
                    className="accent-purple-500"
                  />
                  <span>Sumar domicilio al cobro del cliente</span>
                </label>
                <select
                  value={deliveryAppMedioGasto}
                  onChange={(e) => setDeliveryAppMedioGasto(e.target.value)}
                  className="p-1.5 bg-[#0f1229] border border-purple-500/25 rounded-lg text-white"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                </select>
              </div>
            )}
          </div>
        )}

        <div className="bg-orange-500/10 border border-orange-500/25 rounded-xl p-3 space-y-2">
          <span className="font-bold text-orange-300 block">Descuento Único (Opcional)</span>
          <div className="flex gap-2">
            <select
              value={descuentoUnicoTipo}
              onChange={(e) => setDescuentoUnicoTipo(e.target.value)}
              className="p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-white font-semibold"
            >
              <option value="MONTO">$ COP</option>
              <option value="PCT">% Porc.</option>
            </select>
            <input
              type="number"
              min="0"
              step="1"
              value={descuentoUnicoValor}
              onChange={(e) => setDescuentoUnicoValor(e.target.value)}
              className="flex-1 p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-white"
            />
          </div>
          {totals.descuentoUnico > 0 && (
            <input
              type="text"
              value={motivoDescuento}
              onChange={(e) => setMotivoDescuento(e.target.value)}
              placeholder="Motivo del descuento *"
              className="w-full p-2 bg-[#0f1229] border border-orange-400/50 rounded-lg text-white"
            />
          )}
        </div>

        <div>
          <label className="text-slate-400 font-semibold block mb-1">Medio de Pago</label>
          <div className="grid grid-cols-4 gap-1.5">
            {['Efectivo', 'Transferencia', 'Crédito', 'Mixto'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMedioPago(m)}
                className={`py-2 rounded-xl font-bold border ${
                  medioPago === m
                    ? 'bg-purple-600 text-white border-purple-400'
                    : 'bg-[#161a38] text-slate-300 border-purple-500/20'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          {willBePending && (
            <button
              type="button"
              onClick={() => {
                setMedioPago('Por Confirmar');
                setMixtoSplit(EMPTY_MIXTO_SPLIT);
              }}
              className={`mt-1.5 w-full py-2 px-3 rounded-xl text-xs font-extrabold border transition ${
                medioPago === 'Por Confirmar'
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'bg-amber-500/10 text-amber-200 border-amber-500/35 hover:bg-amber-500/20'
              }`}
            >
              Confirmar forma de pago {medioPago === 'Por Confirmar' ? '✓ (Por definir al cobrar)' : ''}
            </button>
          )}
          {medioPago === 'Mixto' && (
            <MixtoPaymentSelector
              totalTarget={totals.totalACobrar}
              split={mixtoSplit}
              onChange={setMixtoSplit}
              hasClient={Boolean(selectedClientObj)}
            />
          )}
        </div>

        {restoredClientForTotals?.tarifaTipo === 'Especial' && (
          <div className="inline-flex items-center gap-1.5 bg-emerald-500/15 text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/30 font-semibold">
            <Percent className="w-3.5 h-3.5" /> Tarifa Especial cliente (-{restoredClientForTotals.descuentoFijo}%)
          </div>
        )}

        {totals.saldoAFavorBloqueadoPorCredito && (
          <div className="bg-indigo-500/15 border border-indigo-400/40 rounded-xl p-2.5 text-xs text-indigo-100">
            Este cliente tiene saldo a favor ({formatCOP(restoredClientForTotals?.saldoAFavor || 0)}) pero registra créditos pendientes ({formatCOP(restoredClientForTotals?.saldoCxC || 0)}). El saldo a favor no se descuenta en compras hasta poner los créditos en $0.
          </div>
        )}

        <div>
          <label className="text-slate-400 font-semibold block mb-1">Observaciones</label>
          <textarea
            rows={2}
            maxLength={500}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-white resize-y"
          />
        </div>

        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-1">
          <div className="flex justify-between text-slate-300">
            <span>Subtotal ({cart.reduce((s, i) => s + i.cantidad, 0)} uds)</span>
            <span>{formatCOP(totals.subtotal)}</span>
          </div>
          {totals.descuentoTarifa + totals.descuentoUnico > 0 && (
            <div className="flex justify-between text-orange-300">
              <span>Descuentos</span>
              <span>-{formatCOP(totals.descuentoTarifa + totals.descuentoUnico)}</span>
            </div>
          )}
          {totals.domicilioCosto > 0 && (
            <div className="flex justify-between text-slate-300">
              <span>Domicilio</span>
              <span>{formatCOP(totals.domicilioCosto)}</span>
            </div>
          )}
          {totals.saldoAFavorAplicado > 0 && (
            <div className="flex justify-between text-emerald-300 font-semibold">
              <span>Saldo a Favor Aplicado</span>
              <span>-{formatCOP(totals.saldoAFavorAplicado)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-black text-white pt-1 border-t border-purple-500/20">
            <span>TOTAL A COBRAR</span>
            <span className="text-orange-400">{formatCOP(totals.totalACobrar)}</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl"
        >
          {saving ? 'Guardando cambios...' : 'Guardar Edición del Despacho'}
        </button>
      </form>
    </Modal>
  );
}
