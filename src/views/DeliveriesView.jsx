import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Navigation,
  NotebookPen,
  Phone,
  Radio,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Truck,
  Wallet,
  X
} from 'lucide-react';
import { doc, getDocs, increment, query, runTransaction, where, writeBatch } from 'firebase/firestore';
import BulkDispatchImportModal from '../components/BulkDispatchImportModal';
import ClientAutocomplete from '../components/ClientAutocomplete';
import EditOrderModal from '../components/EditOrderModal';
import MixtoPaymentSelector, {
  EMPTY_MIXTO_SPLIT,
  parseMixtoSplit
} from '../components/MixtoPaymentSelector';
import MultiPaymentProofPicker from '../components/MultiPaymentProofPicker';
import NavigationAppPickerModal from '../components/NavigationAppPickerModal';
import PaymentProofModal from '../components/PaymentProofModal';
import ReceiptModal from '../components/ReceiptModal';
import { ConfirmModal, Modal, StatusBadge } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  NAVIGATION_APP_PREF_KEY,
  SHIFT_TYPES,
  allocateClientPaymentWithCreditPriority,
  buildClientWhatsAppChatUrl,
  buildMapsDirectionsUrl,
  buildMapsRouteFromOriginUrl,
  buildNavigationAppUrl,
  buildOrderReassignmentPatch,
  buildOrderStatusTransitionPatch,
  calcularRepartoFinanciero,
  calculateCourierSettlement,
  compareOrdersForDeliveryRoute,
  computeCompactedCourierRouteUpdates,
  computeCourierRouteMap,
  computeOrderCancelStockRestore,
  computeReindexedCourierRouteUpdates,
  doesDeliveryConfirmationRequireProof,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatShiftDateWithWeekday,
  getBlockingCourierOrder,
  getCourierDeliveryInstruction,
  getCourierOrderFlowState,
  getDefaultShiftType,
  getDeliveryPendingAlertState,
  getNavigationAppLabel,
  getOrderExpectedDeliveryCollection,
  hasResolvableNavigationDestination,
  isActiveDeliveryOrder,
  isAppleMobileDevice,
  isOrderAssignedToCourier,
  isWithinPeriod,
  nextConsecutivo,
  normalizePreferredNavigationApp,
  roundQuantity,
  sanitizeLocationUrl,
  staffHasRole
} from '../utils';
import { captureCurrentPosition, logSystemActivity } from '../utils/activityLog';
import { allocatePaymentProofDocIds, getOrderProofIds } from '../utils/imageProof';

const COURIER_WHATSAPP_MESSAGE =
  'Hola!\nHablas con tu domi, ya tengo tu pedido, en cuanto este de camino a tu ubicacion te aviso para que puedas estar atento a mi llegada';

const triggerExternalNavigation = (url) => {
  if (!url || typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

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
  courierShifts = [],
  focusedOrderId = null,
  onConsumeFocusedOrder = null
}) {
  const isDom = activeOperator.rol === 'Domiciliario';
  const isDesp = activeOperator.rol === 'Despachador';
  const isAdmin = activeOperator.rol === 'Administrador';
  const canGenerateReceipt = isAdmin || isDesp;
  const canReorderRoutes = isAdmin || isDesp;
  const canResolveNovelties = isAdmin || isDesp;
  const canEditUndeliveredOrder = isAdmin || isDesp;
  const canOrderBeConfirmedByOperator = () => isDom || isAdmin || isDesp;

  const [filterStatus, setFilterStatus] = useState(() => (isDom ? 'ACTIVOS' : 'ALL'));
  const [filterCourierId, setFilterCourierId] = useState('ALL');
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(null);
  const [confirmDeleteAnnulledOrder, setConfirmDeleteAnnulledOrder] = useState(null);
  const [editAnnulledOrder, setEditAnnulledOrder] = useState(null);
  const [editOrderTarget, setEditOrderTarget] = useState(null);
  const [reassignModalOrder, setReassignModalOrder] = useState(null);
  const [reassignCourierKey, setReassignCourierKey] = useState('');
  const [reassignRoutePosition, setReassignRoutePosition] = useState(1);
  const [reassignEsDomiExtra, setReassignEsDomiExtra] = useState(false);
  const [pendingTimerNowMs, setPendingTimerNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setPendingTimerNowMs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);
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
  const [deliverMixtoSplit, setDeliverMixtoSplit] = useState(EMPTY_MIXTO_SPLIT);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [proofDataUrls, setProofDataUrls] = useState([]);
  const [compressingProof, setCompressingProof] = useState(false);

  const [earningsModalOpen, setEarningsModalOpen] = useState(false);
  const [guidedOrderId, setGuidedOrderId] = useState(null);
  const [routeOriginCoords, setRouteOriginCoords] = useState(null);
  const [cobrarOpen, setCobrarOpen] = useState(false);
  const [cobrarValidated, setCobrarValidated] = useState(false);
  const [useCashPay, setUseCashPay] = useState(true);
  const [useTransferPay, setUseTransferPay] = useState(false);
  const [useDatafonoPay, setUseDatafonoPay] = useState(false);
  const [useCreditPay, setUseCreditPay] = useState(false);
  const [cashReceivedInput, setCashReceivedInput] = useState('0');
  const [transferReceivedInput, setTransferReceivedInput] = useState('0');
  const [datafonoReceivedInput, setDatafonoReceivedInput] = useState('0');
  const [creditPlannedInput, setCreditPlannedInput] = useState('0');
  const [guidedNotes, setGuidedNotes] = useState('');
  const [guidedProofDataUrls, setGuidedProofDataUrls] = useState([]);
  const [compressingGuidedProof, setCompressingGuidedProof] = useState(false);

  const [supportModalOrder, setSupportModalOrder] = useState(null);
  const [supportProofDataUrls, setSupportProofDataUrls] = useState([]);
  const [compressingSupportProof, setCompressingSupportProof] = useState(false);

  const [adjustModalOrder, setAdjustModalOrder] = useState(null);
  const [adjustClientId, setAdjustClientId] = useState('');
  const [adjustMethod, setAdjustMethod] = useState('Efectivo');
  const [adjustCollectedAmount, setAdjustCollectedAmount] = useState('0');
  const [adjustCashAmount, setAdjustCashAmount] = useState('0');
  const [adjustTransferAmount, setAdjustTransferAmount] = useState('0');
  const [adjustDatafonoAmount, setAdjustDatafonoAmount] = useState('0');
  const [adjustShortfallMode, setAdjustShortfallMode] = useState('CREDITO');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustProofDataUrls, setAdjustProofDataUrls] = useState([]);
  const [compressingAdjustProof, setCompressingAdjustProof] = useState(false);

  const [receiptOrder, setReceiptOrder] = useState(null);
  const [proofViewOrder, setProofViewOrder] = useState(null);
  const [selectedShiftType, setSelectedShiftType] = useState(() => getDefaultShiftType());
  const [busyOrderId, setBusyOrderId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [localAcceptedOrderIds, setLocalAcceptedOrderIds] = useState({});
  const [localWhatsappOrderIds, setLocalWhatsappOrderIds] = useState({});
  const [localArrivedOrderIds, setLocalArrivedOrderIds] = useState({});

  const isAppleDevice = useMemo(() => isAppleMobileDevice(), []);
  const [preferredNavApp, setPreferredNavApp] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      return normalizePreferredNavigationApp(
        window.localStorage.getItem(NAVIGATION_APP_PREF_KEY),
        isAppleMobileDevice()
      );
    } catch {
      return null;
    }
  });
  const [navPickerState, setNavPickerState] = useState(null);

  const savePreferredNavApp = (appId) => {
    const clean = normalizePreferredNavigationApp(appId, isAppleDevice);
    setPreferredNavApp(clean);
    if (typeof window === 'undefined') return;
    try {
      if (clean) {
        window.localStorage.setItem(NAVIGATION_APP_PREF_KEY, clean);
      } else {
        window.localStorage.removeItem(NAVIGATION_APP_PREF_KEY);
      }
    } catch {
      // Ignore storage access restrictions
    }
  };

  const launchNavigationWithApp = (appId, order, originCoords = null, toastPrefix = '') => {
    if (!order) return false;
    const url = buildNavigationAppUrl({
      appId,
      ubicacionUrl: order.ubicacionUrl,
      direccion: order.clienteDireccion,
      originCoords
    });
    if (!url) {
      showToast('Este pedido no tiene dirección ni enlace de ubicación', 'warning');
      return false;
    }
    triggerExternalNavigation(url);
    const appLabel = getNavigationAppLabel(appId);
    showToast(toastPrefix ? `${toastPrefix} · Abriendo ${appLabel}` : `Abriendo ${appLabel}`);
    return true;
  };

  const openOrderNavigation = (
    order,
    { originCoords = null, forcePicker = false, toastPrefix = '' } = {}
  ) => {
    if (!order || !hasResolvableNavigationDestination(order.ubicacionUrl, order.clienteDireccion)) {
      if (toastPrefix) showToast(toastPrefix);
      return;
    }
    const effectiveOrigin =
      originCoords || routeOriginCoords || shiftControls?.getCachedCoords?.() || null;
    if (!forcePicker && preferredNavApp) {
      launchNavigationWithApp(preferredNavApp, order, effectiveOrigin, toastPrefix);
      return;
    }
    if (toastPrefix) {
      showToast(`${toastPrefix} · Selecciona tu app de navegación`);
    }
    setNavPickerState({ order, originCoords: effectiveOrigin });
  };

  const getOrderFlow = (order) =>
    getCourierOrderFlowState(order, {
      acceptedOverride: Boolean(order?.id && localAcceptedOrderIds[order.id]),
      whatsappOverride: Boolean(order?.id && localWhatsappOrderIds[order.id]),
      arrivedOverride: Boolean(order?.id && localArrivedOrderIds[order.id])
    });

  const couriersList = useMemo(
    () => staff.filter((m) => staffHasRole(m, 'Domiciliario') && m.uid === m.id),
    [staff]
  );

  const scopedOrders = useMemo(
    () => (isDom ? orders.filter((o) => isOrderAssignedToCourier(o, activeOperator.id)) : orders),
    [orders, isDom, activeOperator.id]
  );

  useEffect(() => {
    setFilterStatus(isDom ? 'ACTIVOS' : 'ALL');
  }, [isDom]);

  const domCounts = useMemo(() => {
    let activos = 0;
    let pendiente = 0;
    let enRuta = 0;
    let entregado = 0;
    scopedOrders.forEach((o) => {
      if (o.estado === 'Pendiente') {
        pendiente += 1;
        activos += 1;
      } else if (o.estado === 'En Ruta') {
        enRuta += 1;
        activos += 1;
      } else if (o.estado === 'Entregado') {
        entregado += 1;
      }
    });
    return { activos, pendiente, enRuta, entregado };
  }, [scopedOrders]);

  const noveltiesOrders = useMemo(
    () => scopedOrders.filter((o) => o.novedadPendiente && o.estado !== 'Anulado'),
    [scopedOrders]
  );

  const routeMap = useMemo(() => computeCourierRouteMap(scopedOrders), [scopedOrders]);

  const visibleOrders = useMemo(() => {
    return scopedOrders
      .filter((o) => {
        if (isDom) {
          if (!isOrderAssignedToCourier(o, activeOperator.id)) return false;
          if (o.estado === 'Anulado') return false;
          if (filterStatus === 'ACTIVOS') {
            return o.estado === 'Pendiente' || o.estado === 'En Ruta';
          }
          if (filterStatus !== 'ALL' && o.estado !== filterStatus) return false;
          return true;
        }
        if (filterCourierId !== 'ALL') {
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
  }, [scopedOrders, isDom, activeOperator.id, filterCourierId, filterStatus]);

  const efectivoEnManoHoy = useMemo(() => {
    if (!isDom) return 0;
    return scopedOrders
      .filter(
        (o) =>
          o.estado === 'Entregado' &&
          isWithinPeriod(o.fechaEntrega || o.fecha, 'TODAY')
      )
      .reduce((acc, o) => acc + (Number(o.recaudoEfectivoEntrega) || 0), 0);
  }, [scopedOrders, isDom]);

  const courierSettlementPreview = useMemo(() => {
    if (!isDom) return null;
    return calculateCourierSettlement({
      shifts: courierShifts,
      orders: scopedOrders,
      courierId: activeOperator.id
    });
  }, [isDom, courierShifts, scopedOrders, activeOperator.id]);

  const guidedOrder = useMemo(
    () =>
      guidedOrderId
        ? scopedOrders.find((o) => o.id === guidedOrderId && (!isDom || o.estado !== 'Anulado')) || null
        : null,
    [guidedOrderId, scopedOrders, isDom]
  );

  useEffect(() => {
    if (!isDom) return;
    if (guidedOrderId && !scopedOrders.some((o) => o.id === guidedOrderId && o.estado !== 'Anulado')) {
      setGuidedOrderId(null);
      setCobrarOpen(false);
      setCobrarValidated(false);
      setGuidedProofDataUrls([]);
      showToast('La orden ya no está asignada a tu ruta (fue reasignada o anulada).', 'warning');
    }
    if (
      deliverModalOrder &&
      !scopedOrders.some(
        (o) => o.id === deliverModalOrder.id && (o.estado === 'Pendiente' || o.estado === 'En Ruta')
      )
    ) {
      setDeliverModalOrder(null);
    }
  }, [isDom, scopedOrders, guidedOrderId, deliverModalOrder, showToast]);

  // Reset payment step in guided courier modal if dispatch reverts order from En Ruta back to Pendiente
  useEffect(() => {
    if (!isDom || !guidedOrder) return;
    if (guidedOrder.estado !== 'En Ruta') {
      setCobrarOpen(false);
      setCobrarValidated(false);
      setGuidedProofDataUrls([]);
    }
  }, [isDom, guidedOrder?.id, guidedOrder?.estado]);

  // Keep optimistic courier step overrides synced when Firestore persists or remotely resets/reassigns orders
  useEffect(() => {
    const byId = new Map(scopedOrders.map((o) => [o.id, o]));
    const shouldDropLocal = (orderId, field) => {
      const live = byId.get(orderId);
      if (!live || !isActiveDeliveryOrder(live)) return true;
      if (live[field]) return true;
      if (
        live.estado === 'Pendiente' &&
        !live[field] &&
        live.ultimoCambioPorId &&
        live.ultimoCambioPorId !== activeOperator.id
      ) {
        return true;
      }
      if (field === 'llegadaClienteAt' && live.estado === 'Pendiente') {
        return true;
      }
      return false;
    };

    setLocalAcceptedOrderIds((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      keys.forEach((id) => {
        if (shouldDropLocal(id, 'ordenAceptadaAt')) {
          delete next[id];
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setLocalWhatsappOrderIds((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      keys.forEach((id) => {
        if (shouldDropLocal(id, 'saludoWhatsappAt')) {
          delete next[id];
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setLocalArrivedOrderIds((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      keys.forEach((id) => {
        if (shouldDropLocal(id, 'llegadaClienteAt')) {
          delete next[id];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [scopedOrders, activeOperator.id]);

  const guidedInstruction = useMemo(
    () => getCourierDeliveryInstruction(guidedOrder),
    [guidedOrder]
  );

  const guidedExpected = useMemo(
    () => getOrderExpectedDeliveryCollection(guidedOrder),
    [guidedOrder]
  );

  const openGuidedOrderModal = (order) => {
    if (!order) return;
    const expected = getOrderExpectedDeliveryCollection(order);
    setGuidedOrderId(order.id);
    setCobrarOpen(false);
    setCobrarValidated(false);
    const defaultIsUnconfirmed = expected.medioEsperado === 'Por Confirmar';
    const defaultIsTransfer = expected.medioEsperado === 'Transferencia';
    const defaultIsDatafono = expected.medioEsperado === 'Datáfono';
    const defaultIsMixto = expected.medioEsperado === 'Mixto';
    if (defaultIsUnconfirmed) {
      setUseCashPay(false);
      setUseTransferPay(false);
      setUseDatafonoPay(false);
      setUseCreditPay(false);
      setCashReceivedInput('0');
      setTransferReceivedInput('0');
      setDatafonoReceivedInput('0');
      setCreditPlannedInput('0');
    } else if (defaultIsMixto) {
      const ordCash = Math.max(0, Math.round(Number(order.montoPagadoEfectivo) || 0));
      const ordTransfer = Math.max(0, Math.round(Number(order.montoPagadoTransferencia) || 0));
      const ordDatafono = Math.max(0, Math.round(Number(order.montoPagadoDatafono) || 0));
      const ordCredit = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
      const hasAnyPre = ordCash + ordTransfer + ordDatafono + ordCredit > 0;
      setUseCashPay(hasAnyPre ? ordCash > 0 : true);
      setUseTransferPay(hasAnyPre ? ordTransfer > 0 : true);
      setUseDatafonoPay(hasAnyPre ? ordDatafono > 0 : true);
      setUseCreditPay(hasAnyPre ? ordCredit > 0 : true);
      setCashReceivedInput(String(hasAnyPre ? ordCash : expected.valorEsperado));
      setTransferReceivedInput(String(hasAnyPre ? ordTransfer : 0));
      setDatafonoReceivedInput(String(hasAnyPre ? ordDatafono : 0));
      setCreditPlannedInput(String(hasAnyPre ? ordCredit : 0));
    } else {
      setUseCashPay(!defaultIsTransfer && !defaultIsDatafono);
      setUseTransferPay(defaultIsTransfer);
      setUseDatafonoPay(defaultIsDatafono);
      setUseCreditPay(false);
      setCashReceivedInput(
        !defaultIsTransfer && !defaultIsDatafono ? String(expected.valorEsperado) : '0'
      );
      setTransferReceivedInput(defaultIsTransfer ? String(expected.valorEsperado) : '0');
      setDatafonoReceivedInput(defaultIsDatafono ? String(expected.valorEsperado) : '0');
      setCreditPlannedInput('0');
    }
    setGuidedNotes('');
    setGuidedProofDataUrls([]);
    setCompressingGuidedProof(false);
  };

  const getOrderBlockingInfo = (order) =>
    getBlockingCourierOrder(order, isDom ? scopedOrders : orders, {
      localAcceptedOrderIds,
      localWhatsappOrderIds
    });

  const verifyNoBlockingCourierOrder = async (order) => {
    const localBlock = getOrderBlockingInfo(order);
    if (localBlock) return localBlock;
    if (!order?.domiciliarioId || !isOrderAssignedToCourier(order, order.domiciliarioId)) {
      return null;
    }
    try {
      const snap = await getDocs(
        query(getColRef('orders'), where('domiciliarioId', '==', order.domiciliarioId))
      );
      const liveCourierOrders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const liveTarget = liveCourierOrders.find((o) => o.id === order.id) || order;
      return getBlockingCourierOrder(liveTarget, liveCourierOrders, {
        localAcceptedOrderIds,
        localWhatsappOrderIds
      });
    } catch (err) {
      console.error('Error verificando pedido anterior en Firestore:', err);
      return localBlock;
    }
  };

  useEffect(() => {
    if (!focusedOrderId || !scopedOrders.length) return;
    const match = scopedOrders.find((o) => o.id === focusedOrderId);
    if (match && isDom && isOrderAssignedToCourier(match, activeOperator.id) && match.estado !== 'Anulado') {
      const blocking = getBlockingCourierOrder(match, scopedOrders, {
        localAcceptedOrderIds,
        localWhatsappOrderIds
      });
      if (blocking?.blockingOrder) {
        showToast(blocking.message, 'warning');
        openGuidedOrderModal(blocking.blockingOrder);
      } else {
        openGuidedOrderModal(match);
      }
    } else if (!isDom && match) {
      if (match.novedadPendiente) {
        setFilterStatus('NOVEDADES');
      }
    }
    onConsumeFocusedOrder?.();
  }, [focusedOrderId, scopedOrders, isDom, activeOperator.id, onConsumeFocusedOrder]);

  const handleMoveRouteStop = async (order, direction) => {
    if (!canReorderRoutes || !order?.domiciliarioId) return;
    if (!isOrderAssignedToCourier(order, order.domiciliarioId)) return;
    const courierOrders = orders
      .filter((o) => isOrderAssignedToCourier(o, order.domiciliarioId) && isActiveDeliveryOrder(o))
      .sort(compareOrdersForDeliveryRoute);

    const idx = courierOrders.findIndex((o) => o.id === order.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= courierOrders.length) return;

    const isStartedOrder = (item) =>
      Boolean(
        item &&
          (item.estado === 'En Ruta' ||
            item.ordenAceptadaAt ||
            item.saludoWhatsappAt ||
            localAcceptedOrderIds[item.id] ||
            localWhatsappOrderIds[item.id])
      );
    const swapTarget = courierOrders[targetIdx];
    if (isStartedOrder(order) || isStartedOrder(swapTarget)) {
      const locked = isStartedOrder(order) ? order : swapTarget;
      showToast(
        `No puedes cambiar el orden de ${locked.consecutivo} porque ya fue iniciado o está En Ruta`,
        'warning'
      );
      return;
    }

    const reordered = [...courierOrders];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    setBusyOrderId(order.id);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      let updatedCount = 0;
      reordered.forEach((item, posIdx) => {
        const nextPos = posIdx + 1;
        if (Number(item.ordenRuta) === nextPos) return;
        updatedCount += 1;
        batch.update(getDocRef('orders', item.id), {
          ordenRuta: nextPos,
          ordenRutaActualizadoAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });
      });
      if (updatedCount > 0) {
        await batch.commit();
      }
      logSystemActivity({
        operator: activeOperator,
        accion: 'RUTA_REORDENADA',
        categoria: 'DESPACHOS',
        descripcion: `Ruta reordenada: ${order.consecutivo} movido a Parada #${targetIdx + 1}`,
        referenciaId: order.id,
        referenciaCodigo: order.consecutivo,
        config,
        fecha: nowIso
      });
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

  const handleCourierAcceptOrder = async (order, { openModal = true } = {}) => {
    if (!order) return;
    const localBlock = getOrderBlockingInfo(order);
    if (localBlock) {
      showToast(localBlock.message, 'warning');
      return;
    }

    if (order.ordenAceptadaAt || order.estado !== 'Pendiente') {
      if (openModal) openGuidedOrderModal(order);
      return;
    }

    const nowIso = new Date().toISOString();
    setBusyOrderId(order.id);
    try {
      const serverBlock = await verifyNoBlockingCourierOrder(order);
      if (serverBlock) {
        showToast(serverBlock.message, 'warning');
        return;
      }

      setLocalAcceptedOrderIds((prev) => ({ ...prev, [order.id]: nowIso }));
      if (openModal) {
        openGuidedOrderModal(order);
      }

      const gpsPromise = isDom
        ? captureCurrentPosition({
            fallbackCoords: shiftControls?.getCachedCoords?.(),
            timeoutMs: 3000
          })
        : Promise.resolve({ coords: null, gpsEstado: null });

      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', order.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        const live = snap.data();
        if (live.estado !== 'Pendiente' || live.ordenAceptadaAt) return;
        tx.update(ref, {
          ordenAceptadaAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });
      });

      gpsPromise.then(({ coords, gpsEstado }) => {
        if (isDom && coords) {
          shiftControls?.publishLocationCoords?.(coords, { active: true });
        }
        logSystemActivity({
          operator: activeOperator,
          accion: 'ORDEN_ACEPTADA',
          categoria: 'DESPACHOS',
          descripcion: `Domiciliario ${activeOperator.nombre} aceptó la orden ${order.consecutivo} (${order.clienteNombre || 'Cliente'})${order.esDomiExtra ? ' [DOMI EXTRA]' : ''}`,
          referenciaId: order.id,
          referenciaCodigo: order.consecutivo,
          coords,
          gpsEstado,
          config,
          fecha: nowIso
        });
      });
      showToast(`Orden ${order.consecutivo} aceptada · Envía el saludo por WhatsApp para ver la ubicación`);
    } catch (err) {
      console.error(err);
      setLocalAcceptedOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      showToast(formatFirestoreError(err, 'No fue posible aceptar la orden', 'Aceptar orden'), 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCourierWhatsappGreeting = async (order, { openWhatsapp = true } = {}) => {
    if (!order) return;
    const localBlock = getOrderBlockingInfo(order);
    if (localBlock) {
      showToast(localBlock.message, 'warning');
      return;
    }

    const whatsappUrl = buildClientWhatsAppChatUrl(order.clienteTelefono, COURIER_WHATSAPP_MESSAGE);
    if (order.saludoWhatsappAt || order.estado !== 'Pendiente') {
      if (openWhatsapp && whatsappUrl) {
        triggerExternalNavigation(whatsappUrl);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    setBusyOrderId(order.id);
    try {
      const serverBlock = await verifyNoBlockingCourierOrder(order);
      if (serverBlock) {
        showToast(serverBlock.message, 'warning');
        return;
      }

      if (openWhatsapp && whatsappUrl) {
        triggerExternalNavigation(whatsappUrl);
      }
      setLocalAcceptedOrderIds((prev) => ({ ...prev, [order.id]: prev[order.id] || nowIso }));
      setLocalWhatsappOrderIds((prev) => ({ ...prev, [order.id]: nowIso }));

      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', order.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        const live = snap.data();
        if (live.estado !== 'Pendiente' || live.saludoWhatsappAt) return;
        const patch = {
          saludoWhatsappAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        };
        if (!live.ordenAceptadaAt) {
          patch.ordenAceptadaAt = localAcceptedOrderIds[order.id] || nowIso;
        }
        tx.update(ref, patch);
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'SALUDO_WHATSAPP_ENVIADO',
        categoria: 'DESPACHOS',
        descripcion: `Domiciliario ${activeOperator.nombre} envió saludo al cliente (${order.clienteNombre || 'Cliente'}) en ${order.consecutivo} · Ubicación habilitada`,
        referenciaId: order.id,
        referenciaCodigo: order.consecutivo,
        config,
        fecha: nowIso
      });
      showToast('Saludo registrado · Ubicación del cliente habilitada');
    } catch (err) {
      console.error(err);
      setLocalWhatsappOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      showToast(
        formatFirestoreError(err, 'No fue posible registrar el saludo por WhatsApp', 'Saludo WhatsApp'),
        'error'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCourierMarkArrived = async (order) => {
    if (!order || order.estado !== 'En Ruta') return;
    const nowIso = new Date().toISOString();
    setBusyOrderId(order.id);
    try {
      const { coords, gpsEstado } = await captureCurrentPosition({
        fallbackCoords: shiftControls?.getCachedCoords?.(),
        timeoutMs: 4000
      });

      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', order.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        const live = snap.data();
        if (live.estado !== 'En Ruta') throw new Error('El pedido debe estar En Ruta para registrar llegada');
        if (live.llegadaClienteAt) return;
        tx.update(ref, {
          llegadaClienteAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id
        });
      });

      setLocalArrivedOrderIds((prev) => ({ ...prev, [order.id]: nowIso }));

      if (isDom && coords) {
        shiftControls?.publishLocationCoords?.(coords);
      }

      logSystemActivity({
        operator: activeOperator,
        accion: 'LLEGADA_CLIENTE',
        categoria: 'GPS_DOMICILIARIO',
        descripcion: `Domiciliario ${activeOperator.nombre} llegó a la ubicación de ${order.clienteNombre || 'Cliente'} (${order.consecutivo})`,
        referenciaId: order.id,
        referenciaCodigo: order.consecutivo,
        coords,
        gpsEstado,
        config,
        fecha: nowIso
      });
      showToast(`Llegada registrada · Ya puedes cobrar y entregar ${order.consecutivo}`);
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible registrar la llegada al cliente', 'Llegada cliente'),
        'error'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const updateOrderStatus = async (order, newStatus, { openMapsOnSuccess = false } = {}) => {
    if (!order) return;
    if (newStatus === 'Pendiente' && !isAdmin && !isDesp) {
      showToast('Solo Administrador o Despachador pueden devolver un pedido a Pendiente', 'warning');
      return;
    }
    if (newStatus === 'En Ruta') {
      if (order.tipoEntrega === 'RETIRO_BODEGA') {
        showToast('Un retiro en bodega no puede pasar a En Ruta', 'warning');
        return;
      }
      const localBlock = getOrderBlockingInfo(order);
      if (localBlock) {
        showToast(localBlock.message, 'warning');
        return;
      }
    }

    const flow = getOrderFlow(order);
    if (isDom && newStatus === 'En Ruta' && !flow.hasSentWhatsapp) {
      showToast(
        'Primero debes aceptar la orden y enviar el saludo por WhatsApp al cliente para habilitar la ubicación e iniciar ruta',
        'warning'
      );
      return;
    }

    setBusyOrderId(order.id);
    try {
      if (newStatus === 'En Ruta') {
        const serverBlock = await verifyNoBlockingCourierOrder(order);
        if (serverBlock) {
          showToast(serverBlock.message, 'warning');
          return;
        }
      }

      // Solo el Domiciliario captura GPS al iniciar ruta (evita esperar geolocalización en PC de Admin/Despachador)
      const { coords, gpsEstado } =
        isDom && newStatus === 'En Ruta'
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
        const live = snap.data();
        const patch = buildOrderStatusTransitionPatch({
          liveOrder: live,
          newStatus,
          operator: activeOperator,
          nowIso,
          isDom,
          allowDeliveredRevert: isAdmin,
          orders,
          localAcceptedAt: localAcceptedOrderIds[order.id] || null,
          localWhatsappAt: localWhatsappOrderIds[order.id] || null
        });
        tx.update(ref, patch);
      });

      if (coords) {
        setRouteOriginCoords(coords);
        if (isDom) {
          shiftControls?.publishLocationCoords?.(coords);
        }
      }

      logSystemActivity({
        operator: activeOperator,
        accion: isDom && newStatus === 'En Ruta' ? 'SALIR_A_RUTA' : 'CAMBIO_ESTADO',
        categoria: isDom && newStatus === 'En Ruta' ? 'GPS_DOMICILIARIO' : 'DESPACHOS',
        descripcion: `Pedido ${order.consecutivo} (${order.clienteNombre || 'Cliente'}) marcado como ${newStatus} por ${activeOperator.nombre}`,
        referenciaId: order.id,
        referenciaCodigo: order.consecutivo,
        coords,
        gpsEstado,
        config,
        fecha: nowIso
      });

      if (newStatus === 'En Ruta' && openMapsOnSuccess) {
        const liveOrigin = coords || shiftControls?.getCachedCoords?.() || null;
        if (hasResolvableNavigationDestination(order.ubicacionUrl, order.clienteDireccion)) {
          openOrderNavigation(order, {
            originCoords: liveOrigin,
            toastPrefix: `Pedido ${order.consecutivo} En Ruta`
          });
        } else {
          showToast(`Pedido ${order.consecutivo} marcado como En Ruta`);
        }
      } else {
        showToast(
          newStatus === 'Pendiente'
            ? `Pedido ${order.consecutivo} devuelto a Pendiente (progreso de entrega reiniciado)`
            : `Pedido ${order.consecutivo} marcado como ${newStatus}`
        );
      }
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(
          err,
          'Error actualizando estado',
          newStatus === 'En Ruta' ? 'Iniciar ruta' : 'Cambiar a Pendiente'
        ),
        'error'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const reassignTargetOtherOrders = useMemo(() => {
    if (!reassignModalOrder || !reassignCourierKey || reassignCourierKey === '__DELIVERY_APP__') {
      return [];
    }
    return (orders || [])
      .filter(
        (o) =>
          o.id !== reassignModalOrder.id &&
          isActiveDeliveryOrder(o) &&
          isOrderAssignedToCourier(o, reassignCourierKey)
      )
      .sort(compareOrdersForDeliveryRoute);
  }, [orders, reassignModalOrder, reassignCourierKey]);

  const reassignMaxRoutePosition = reassignTargetOtherOrders.length + 1;
  const effectiveReassignRoutePosition = Math.min(
    Math.max(1, Number(reassignRoutePosition) || 1),
    reassignMaxRoutePosition
  );

  const openReassignModal = (order) => {
    if (!order || (!isAdmin && !isDesp)) return;
    const key =
      order.tipoEntrega === 'DELIVERY_APP' || order.domiciliario === 'Delivery App'
        ? '__DELIVERY_APP__'
        : order.domiciliarioId || '';
    setReassignModalOrder(order);
    setReassignCourierKey(key);
    if (key && key !== '__DELIVERY_APP__') {
      const courierRouteList = (orders || [])
        .filter((o) => isActiveDeliveryOrder(o) && isOrderAssignedToCourier(o, key))
        .sort(compareOrdersForDeliveryRoute);
      const currentIdx = courierRouteList.findIndex((o) => o.id === order.id);
      setReassignRoutePosition(currentIdx >= 0 ? currentIdx + 1 : courierRouteList.length + 1);
    } else {
      setReassignRoutePosition(1);
    }
    setReassignEsDomiExtra(Boolean(order.esDomiExtra));
  };

  const handleConfirmReassignOrder = async (event) => {
    event.preventDefault();
    const target = reassignModalOrder;
    if (!target || (!isAdmin && !isDesp)) return;

    const isApp = reassignCourierKey === '__DELIVERY_APP__';
    const nextCourier =
      !isApp && reassignCourierKey
        ? couriersList.find((c) => c.id === reassignCourierKey) || null
        : null;
    if (reassignCourierKey && !isApp && !nextCourier) {
      return showToast('Selecciona un domiciliario válido de la lista', 'warning');
    }

    const wasAppWithOfficeExpense =
      target.tipoEntrega === 'DELIVERY_APP' && Number(target.costoDomicilioDespacho || 0) > 0;
    if (wasAppWithOfficeExpense && !isApp) {
      return showToast(
        'Este pedido tiene un gasto de Delivery App pagado desde despacho. Usa el botón "Editar" para cambiar de modalidad y ajustar el gasto.',
        'warning'
      );
    }

    setSaving(true);
    setBusyOrderId(target.id);
    try {
      const nowIso = new Date().toISOString();
      let summaryLabel = '';
      let didChangeAssignment = false;
      let didChangeRoutePos = false;
      let appliedRoutePos = null;

      await runTransaction(db, async (tx) => {
        const ref = getDocRef('orders', target.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = { id: snap.id, ...snap.data() };

        const prevCourierId = liveOrder.domiciliarioId || null;
        const nextCourierId = !isApp && nextCourier?.id ? nextCourier.id : null;
        const siblingIdsToRead = new Set();
        for (const o of orders || []) {
          if (!o?.id || o.id === target.id || !isActiveDeliveryOrder(o)) continue;
          if (
            (nextCourierId && isOrderAssignedToCourier(o, nextCourierId)) ||
            (prevCourierId && prevCourierId !== nextCourierId && isOrderAssignedToCourier(o, prevCourierId))
          ) {
            siblingIdsToRead.add(o.id);
          }
        }
        const liveSiblingOrders = [];
        for (const sid of siblingIdsToRead) {
          const siblingSnap = await tx.get(getDocRef('orders', sid));
          if (siblingSnap.exists()) {
            liveSiblingOrders.push({ id: siblingSnap.id, ...siblingSnap.data() });
          }
        }

        let desiredPos = null;
        const siblingRouteUpdates = [];
        if (nextCourierId) {
          const reindexed = computeReindexedCourierRouteUpdates({
            targetOrderId: target.id,
            targetCourierId: nextCourierId,
            desiredPosition: effectiveReassignRoutePosition,
            activeOrders: liveSiblingOrders
          });
          desiredPos = reindexed.finalOrderRoutePos;
          siblingRouteUpdates.push(...reindexed.otherOrderUpdates);
        }
        if (prevCourierId && prevCourierId !== nextCourierId) {
          const compacted = computeCompactedCourierRouteUpdates({
            courierId: prevCourierId,
            excludeOrderId: target.id,
            activeOrders: liveSiblingOrders
          });
          siblingRouteUpdates.push(...compacted);
        }

        const { patch, assignmentChanged, revertedFromDelivered, routePositionChanged } =
          buildOrderReassignmentPatch({
            liveOrder,
            nextCourier,
            isDeliveryApp: isApp,
            deliveryAppPago: liveOrder.deliveryAppPago || 'CLIENTE',
            esDomiExtra: reassignEsDomiExtra,
            desiredRoutePosition: desiredPos,
            allowDeliveredReassign: isAdmin,
            orders: liveSiblingOrders,
            operator: activeOperator,
            nowIso
          });
        didChangeAssignment = assignmentChanged || revertedFromDelivered;
        didChangeRoutePos = routePositionChanged;
        appliedRoutePos = patch.ordenRuta;
        summaryLabel = patch.domiciliario;
        tx.update(ref, patch);

        for (const upd of siblingRouteUpdates) {
          tx.update(getDocRef('orders', upd.id), {
            ordenRuta: upd.ordenRuta,
            ordenRutaActualizadoAt: nowIso,
            ultimoCambioPor: activeOperator.nombre,
            ultimoCambioPorId: activeOperator.id
          });
        }
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'PEDIDO_REASIGNADO',
        categoria: 'DESPACHOS',
        descripcion: `Pedido ${target.consecutivo} (${target.clienteNombre || 'Cliente'}) reasignado de ${target.domiciliario || 'Sin asignar'} a ${summaryLabel}${appliedRoutePos ? ` (Prioridad Parada #${appliedRoutePos})` : ''}${reassignEsDomiExtra && nextCourier ? ' [DOMI EXTRA]' : ''}`,
        referenciaId: target.id,
        referenciaCodigo: target.consecutivo,
        config,
        fecha: nowIso
      });

      setReassignModalOrder(null);
      showToast(
        didChangeAssignment
          ? `Pedido ${target.consecutivo} reasignado a ${summaryLabel}${appliedRoutePos ? ` · Parada #${appliedRoutePos}` : ''} (reiniciado en Pendiente)`
          : didChangeRoutePos && appliedRoutePos
            ? `Prioridad de ${target.consecutivo} actualizada a Parada #${appliedRoutePos} (${summaryLabel})`
            : `Asignación de ${target.consecutivo} actualizada (${summaryLabel})`
      );
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible reasignar la orden', 'Reasignar orden'),
        'error'
      );
    } finally {
      setSaving(false);
      setBusyOrderId(null);
    }
  };

  const openDeliverModal = (order) => {
    const { valorEsperado, medioEsperado } = getOrderExpectedDeliveryCollection(order);
    const isUnconfirmed = medioEsperado === 'Por Confirmar';
    setDeliverModalOrder(order);
    setConfirmMode(isUnconfirmed ? 'NOVEDAD' : 'COMPLETO');
    setDeliveryPaymentMethod(isUnconfirmed ? 'Efectivo' : medioEsperado);
    setReceivedAmount(String(valorEsperado));
    setDeliverMixtoSplit(
      isUnconfirmed
        ? {
            efectivo: valorEsperado > 0 ? String(valorEsperado) : '',
            transferencia: '',
            credito: '',
            datafono: ''
          }
        : {
            efectivo:
              Number(order.montoPagadoEfectivo) > 0
                ? String(Math.round(order.montoPagadoEfectivo))
                : '',
            transferencia:
              Number(order.montoPagadoTransferencia) > 0
                ? String(Math.round(order.montoPagadoTransferencia))
                : '',
            credito:
              Number(order.saldoPendiente) > 0 ? String(Math.round(order.saldoPendiente)) : '',
            datafono:
              Number(order.montoPagadoDatafono) > 0
                ? String(Math.round(order.montoPagadoDatafono))
                : ''
          }
    );
    setDeliveryNotes('');
    setProofDataUrls([]);
    setCompressingProof(false);
  };

  const deliverInstruction = useMemo(
    () => getCourierDeliveryInstruction(deliverModalOrder),
    [deliverModalOrder]
  );

  const deliverExpected = useMemo(
    () => getOrderExpectedDeliveryCollection(deliverModalOrder),
    [deliverModalOrder]
  );

  const parsedDeliverMixto = useMemo(() => parseMixtoSplit(deliverMixtoSplit), [deliverMixtoSplit]);
  const deliverEffectiveMethod =
    confirmMode === 'COMPLETO' ? deliverExpected.medioEsperado : deliveryPaymentMethod;
  const deliverRawAmountNum = Number(receivedAmount);
  const deliverEffectiveAmount =
    deliverEffectiveMethod === 'Crédito'
      ? 0
      : deliverEffectiveMethod === 'Mixto'
        ? parsedDeliverMixto.paidNow
        : Number.isFinite(deliverRawAmountNum)
          ? Math.max(0, Math.round(deliverRawAmountNum))
          : NaN;
  const deliverEffectiveTransfer =
    deliverEffectiveMethod === 'Transferencia'
      ? Number.isFinite(deliverEffectiveAmount)
        ? deliverEffectiveAmount
        : 0
      : deliverEffectiveMethod === 'Mixto'
        ? parsedDeliverMixto.transferencia
        : 0;
  const deliverRequiresProof = doesDeliveryConfirmationRequireProof({
    order: deliverModalOrder,
    isDom,
    transferAmt: deliverEffectiveTransfer,
    finalMethod: deliverEffectiveMethod
  });

  const openSupportModal = (order) => {
    setSupportModalOrder(order);
    setSupportProofDataUrls([]);
    setCompressingSupportProof(false);
  };

  const handleAttachBodegaSupport = async (event) => {
    event.preventDefault();
    if (!supportModalOrder || !(isAdmin || isDesp)) return;
    if (!supportProofDataUrls.length) {
      return showToast('Debes seleccionar o tomar al menos una fotografía del soporte de pago', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', supportModalOrder.id);
      const adjustMovRef = doc(getColRef('movements'));
      let resultPending = 0;
      let logMeta = null;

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
        const existingProofIds = getOrderProofIds({ id: supportModalOrder.id, ...liveOrder });
        const newProofIds = allocatePaymentProofDocIds(
          supportModalOrder.id,
          supportProofDataUrls.length,
          existingProofIds
        );
        const allProofIds = [...existingProofIds, ...newProofIds];

        newProofIds.forEach((proofDocId, idx) => {
          tx.set(getDocRef('paymentProofs', proofDocId), {
            orderId: proofDocId,
            dataUrl: supportProofDataUrls[idx],
            mimeType: 'image/jpeg',
            subidoPor: activeOperator.nombre,
            subidoPorId: activeOperator.id,
            rol: activeOperator.rol,
            fecha: nowIso
          });
        });

        tx.update(orderRef, {
          tieneSoportePago: true,
          soportePagoIds: allProofIds,
          soportePagoCount: allProofIds.length,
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

        logMeta = {
          consecutivo: liveOrder.consecutivo,
          clienteNombre: liveOrder.clienteNombre,
          addedCount: newProofIds.length
        };
      });

      if (logMeta) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'SOPORTE_CARGADO',
          categoria: 'ENTREGAS',
          descripcion: `${logMeta.addedCount > 1 ? `${logMeta.addedCount} soportes de pago cargados` : 'Soporte de pago cargado'} en bodega para ${logMeta.consecutivo} (${logMeta.clienteNombre})`,
          referenciaId: supportModalOrder.id,
          referenciaCodigo: logMeta.consecutivo,
          config,
          fecha: nowIso
        });
      }

      const targetOrderCode = supportModalOrder.consecutivo;
      const isRetiroOrder = supportModalOrder.tipoEntrega === 'RETIRO_BODEGA';
      setSupportModalOrder(null);
      setSupportProofDataUrls([]);
      showToast(
        isRetiroOrder
          ? `Soporte guardado para ${targetOrderCode}. Ya puedes confirmar la entrega.`
          : resultPending > 0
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

  const executeDeliveryConfirmation = async ({
    order,
    cashAmount = 0,
    transferAmount = 0,
    datafonoAmount = 0,
    creditReportedAmount = 0,
    notes = '',
    proofUrl = '',
    proofUrls = [],
    onSuccess = null
  }) => {
    if (!order) return;
    if (!canOrderBeConfirmedByOperator(order)) {
      return showToast('No tienes permisos para confirmar este pedido', 'warning');
    }

    const cashAmt = Math.max(0, Math.round(Number(cashAmount) || 0));
    const transferAmt = Math.max(0, Math.round(Number(transferAmount) || 0));
    const datafonoAmt = Math.max(0, Math.round(Number(datafonoAmount) || 0));
    const creditRepAmt = Math.max(0, Math.round(Number(creditReportedAmount) || 0));
    const totalReceived = cashAmt + transferAmt + datafonoAmt;
    const rawNotes = String(notes || '').trim();
    const creditNotePrefix =
      creditRepAmt > 0 ? `Saldo a Crédito reportado: ${formatCOP(creditRepAmt)}` : '';
    const cleanNotes = [creditNotePrefix, rawNotes].filter(Boolean).join(' | ').slice(0, 500);
    const normalizedProofUrls = (Array.isArray(proofUrls) && proofUrls.length > 0
      ? proofUrls
      : proofUrl
        ? [proofUrl]
        : []
    ).filter((u) => typeof u === 'string' && u.length > 0);
    const previewMethodsCount = [cashAmt, transferAmt, datafonoAmt].filter((v) => v > 0).length;
    const previewFinalMethod =
      previewMethodsCount > 1 || (previewMethodsCount >= 1 && creditRepAmt > 0)
        ? 'Mixto'
        : transferAmt > 0
          ? 'Transferencia'
          : datafonoAmt > 0
            ? 'Datáfono'
            : cashAmt > 0
              ? 'Efectivo'
              : order.medioPago || 'Crédito';

    if (
      doesDeliveryConfirmationRequireProof({
        order,
        isDom,
        transferAmt,
        finalMethod: previewFinalMethod
      }) &&
      normalizedProofUrls.length === 0
    ) {
      return showToast(
        'Debes adjuntar al menos un soporte fotográfico de transferencia antes de confirmar la entrega',
        'warning'
      );
    }

    setSaving(true);
    try {
      let gpsCapture = { coords: null, gpsEstado: null };
      if (isDom) {
        gpsCapture = await captureCurrentPosition({
          fallbackCoords: shiftControls?.getCachedCoords?.() || routeOriginCoords || null,
          timeoutMs: 2500
        });
        if (gpsCapture?.coords) {
          shiftControls?.publishLocationCoords?.(gpsCapture.coords);
        }
      }
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', order.id);
      let toastMessage = '';
      let toastType = 'success';
      let logMeta = null;
      let attemptedCourierCxCDecrement = false;

      const runConfirmationTx = async (skipClientCxCDecrement = false) => {
        const movRef = doc(getColRef('movements'));
        const adjustMovRef = doc(getColRef('movements'));
        const saldoCashMovRef = doc(getColRef('movements'));
        const saldoTransferMovRef = doc(getColRef('movements'));
        const saldoDatafonoMovRef = doc(getColRef('movements'));

        await runTransaction(db, async (tx) => {
          const liveOrderSnap = await tx.get(orderRef);
          if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
          const liveOrder = liveOrderSnap.data();
          if (liveOrder.estado === 'Entregado' || liveOrder.estado === 'Anulado') {
            throw new Error('El pedido ya fue cerrado');
          }
          if (isDom && liveOrder.estado !== 'En Ruta') {
            throw new Error('Debes pulsar "Salir a Ruta" antes de cobrar o entregar este pedido');
          }

        const clientRef = liveOrder.clienteId ? getDocRef('clients', liveOrder.clienteId) : null;
        const liveClientSnap = !isDom && clientRef ? await tx.get(clientRef) : null;

        const { valorEsperado: liveExpected, medioEsperado: liveExpectedMethod } =
          getOrderExpectedDeliveryCollection(liveOrder);
        const pendingBefore = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const paidBefore = Math.max(0, Math.round(Number(liveOrder.montoPagado) || 0));
        const liveTotal = Math.max(0, Math.round(Number(liveOrder.total) || 0));
        const liveCost = Math.max(0, Math.round(Number(liveOrder.costoTotalMercancia) || 0));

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
        const datafonoBefore =
          typeof liveOrder.montoPagadoDatafono === 'number'
            ? liveOrder.montoPagadoDatafono
            : liveOrder.medioPago === 'Datáfono'
              ? paidBefore
              : 0;
        if (Math.round(cashBefore + transferBefore + datafonoBefore) !== paidBefore) {
          cashBefore = Math.max(0, paidBefore - transferBefore - datafonoBefore);
        }

        const receivedMethodsCount = [cashAmt, transferAmt, datafonoAmt].filter((v) => v > 0).length;
        const finalMethod =
          receivedMethodsCount > 1 || (receivedMethodsCount >= 1 && creditRepAmt > 0)
            ? 'Mixto'
            : transferAmt > 0
              ? 'Transferencia'
              : datafonoAmt > 0
                ? 'Datáfono'
                : cashAmt > 0
                  ? 'Efectivo'
                  : liveExpected === 0
                    ? liveExpectedMethod
                    : 'Crédito';

        const isUnconfirmedExpected =
          liveExpectedMethod === 'Por Confirmar' || liveOrder.pagoPorConfirmar === true;
        const canApplyDirectUnconfirmedCredit =
          isUnconfirmedExpected &&
          !isDom &&
          pendingBefore === 0 &&
          Boolean(clientRef && liveClientSnap?.exists());
        const directUnconfirmedCreditAmt = canApplyDirectUnconfirmedCredit
          ? finalMethod === 'Crédito'
            ? Math.max(0, liveExpected - totalReceived)
            : Math.min(Math.max(0, liveExpected - totalReceived), creditRepAmt)
          : 0;

        const amountDiff = totalReceived + directUnconfirmedCreditAmt - liveExpected;
        const methodDiff =
          liveExpected > 0 &&
          (isUnconfirmedExpected
            ? !canApplyDirectUnconfirmedCredit && (creditRepAmt > 0 || finalMethod === 'Crédito')
            : (liveExpectedMethod !== 'Mixto' && finalMethod !== liveExpectedMethod) ||
              (liveExpectedMethod !== 'Mixto' && receivedMethodsCount > 1) ||
              creditRepAmt > 0);
        const flagNovelty = amountDiff !== 0 || methodDiff;

        let nextSaldoPendiente = pendingBefore + directUnconfirmedCreditAmt;
        let nextMontoPagado = paidBefore;
        let nextCash = cashBefore;
        let nextTransfer = transferBefore;
        let nextDatafono = datafonoBefore;
        let nextMedioPago =
          finalMethod === 'Mixto'
            ? 'Mixto'
            : finalMethod === 'Transferencia' ||
                finalMethod === 'Efectivo' ||
                finalMethod === 'Datáfono' ||
                (finalMethod === 'Crédito' && isUnconfirmedExpected)
              ? finalMethod
              : liveOrder.medioPago || finalMethod;
        const nextRecaudoEfectivo = (Number(liveOrder.recaudoEfectivoEntrega) || 0) + cashAmt;

        let collectedForOrder = 0;
        let cashForPending = 0;
        let transferForPending = 0;
        let datafonoForPending = 0;
        let surplusCash = 0;
        let surplusTransfer = 0;
        let surplusDatafono = 0;
        let creditSurplus = 0;

        let adjustPayload = null;
        const extraAdjustIds = [];

        if (pendingBefore === 0) {
          if (liveExpected === 0) {
            if (totalReceived > 0) {
              if (clientRef) {
                surplusCash = cashAmt;
                surplusTransfer = transferAmt;
                surplusDatafono = datafonoAmt;
                creditSurplus = totalReceived;
              } else {
                nextCash = cashBefore + cashAmt;
                nextTransfer = transferBefore + transferAmt;
                nextDatafono = datafonoBefore + datafonoAmt;
                nextMontoPagado = paidBefore + totalReceived;
                adjustPayload = {
                  monto: totalReceived,
                  deltaEfectivo: cashAmt,
                  deltaTransferencia: transferAmt,
                  deltaDatafono: datafonoAmt,
                  costoReposicion: 0,
                  montoOperativo: 0,
                  montoUtilidad: 0
                };
              }
            }
          } else {
            const cashApplied = Math.min(liveExpected, cashAmt);
            const remAfterCash = Math.max(0, liveExpected - cashApplied);
            const transferApplied = Math.min(remAfterCash, transferAmt);
            const remAfterTransfer = Math.max(0, remAfterCash - transferApplied);
            const datafonoApplied = Math.min(remAfterTransfer, datafonoAmt);

            const extraCash = cashAmt - cashApplied;
            const extraTransfer = transferAmt - transferApplied;
            const extraDatafono = datafonoAmt - datafonoApplied;
            const extraTotal = extraCash + extraTransfer + extraDatafono;

            const alreadyPaidOutsideExpected = Math.max(0, paidBefore - liveExpected);
            const baseTransferOutside = Math.min(transferBefore, alreadyPaidOutsideExpected);
            const remOutside1 = Math.max(0, alreadyPaidOutsideExpected - baseTransferOutside);
            const baseCashOutside = Math.min(cashBefore, remOutside1);
            const baseDatafonoOutside = Math.max(0, remOutside1 - baseCashOutside);

            if (extraTotal > 0 && clientRef) {
              nextCash = baseCashOutside + cashApplied;
              nextTransfer = baseTransferOutside + transferApplied;
              nextDatafono = baseDatafonoOutside + datafonoApplied;
              nextMontoPagado = nextCash + nextTransfer + nextDatafono;
              surplusCash = extraCash;
              surplusTransfer = extraTransfer;
              surplusDatafono = extraDatafono;
              creditSurplus = extraTotal;
            } else {
              nextCash = baseCashOutside + cashAmt;
              nextTransfer = baseTransferOutside + transferAmt;
              nextDatafono = baseDatafonoOutside + datafonoAmt;
              nextMontoPagado = nextCash + nextTransfer + nextDatafono;
            }

            const deltaMonto = nextMontoPagado - paidBefore;
            const deltaEfectivo = nextCash - cashBefore;
            const deltaTransferencia = nextTransfer - transferBefore;
            const deltaDatafono = nextDatafono - datafonoBefore;

            if (
              deltaMonto !== 0 ||
              deltaEfectivo !== 0 ||
              deltaTransferencia !== 0 ||
              deltaDatafono !== 0
            ) {
              let deltaReposicion = 0;
              let deltaOperativo = 0;
              let deltaUtilidad = 0;
              if (deltaMonto !== 0) {
                const absDelta = Math.abs(deltaMonto);
                const costRatio = liveTotal > 0 ? Math.min(1, liveCost / liveTotal) : 0;
                const dSplit = calcularRepartoFinanciero(
                  absDelta,
                  Math.round(absDelta * costRatio),
                  config.porcentajeOperativo
                );
                const sign = deltaMonto > 0 ? 1 : -1;
                deltaReposicion = sign * dSplit.costoReposicion;
                deltaOperativo = sign * dSplit.montoOperativo;
                deltaUtilidad = sign * dSplit.montoUtilidad;
              }
              adjustPayload = {
                monto: deltaMonto,
                deltaEfectivo,
                deltaTransferencia,
                deltaDatafono,
                costoReposicion: deltaReposicion,
                montoOperativo: deltaOperativo,
                montoUtilidad: deltaUtilidad
              };
            }
          }
        } else {
          cashForPending = Math.min(pendingBefore, cashAmt);
          const remAfterCash = Math.max(0, pendingBefore - cashForPending);
          transferForPending = Math.min(remAfterCash, transferAmt);
          const remAfterTransfer = Math.max(0, remAfterCash - transferForPending);
          datafonoForPending = Math.min(remAfterTransfer, datafonoAmt);
          collectedForOrder = cashForPending + transferForPending + datafonoForPending;

          const extraCash = cashAmt - cashForPending;
          const extraTransfer = transferAmt - transferForPending;
          const extraDatafono = datafonoAmt - datafonoForPending;
          const extraTotal = extraCash + extraTransfer + extraDatafono;

          nextSaldoPendiente = pendingBefore - collectedForOrder;
          nextMontoPagado = paidBefore + collectedForOrder;
          nextCash = cashBefore + cashForPending;
          nextTransfer = transferBefore + transferForPending;
          nextDatafono = datafonoBefore + datafonoForPending;

          if (extraTotal > 0) {
            if (clientRef) {
              surplusCash = extraCash;
              surplusTransfer = extraTransfer;
              surplusDatafono = extraDatafono;
              creditSurplus = extraTotal;
            } else {
              nextCash += extraCash;
              nextTransfer += extraTransfer;
              nextDatafono += extraDatafono;
              nextMontoPagado += extraTotal;
              adjustPayload = {
                monto: extraTotal,
                deltaEfectivo: extraCash,
                deltaTransferencia: extraTransfer,
                deltaDatafono: extraDatafono,
                costoReposicion: 0,
                montoOperativo: 0,
                montoUtilidad: 0
              };
            }
          }
        }

        const finalPaidMethodsCount = [nextCash, nextTransfer, nextDatafono].filter(
          (v) => v > 0
        ).length;
        if (finalPaidMethodsCount > 1 || (finalPaidMethodsCount >= 1 && nextSaldoPendiente > 0)) {
          nextMedioPago = 'Mixto';
        }

        const prevAdjustIds = Array.isArray(liveOrder.movimientosAjusteIds)
          ? liveOrder.movimientosAjusteIds
          : [];
        if (adjustPayload) {
          extraAdjustIds.push(adjustMovRef.id);
        }

        const paymentParts = [];
        if (cashAmt > 0) paymentParts.push(`Efec: ${formatCOP(cashAmt)}`);
        if (transferAmt > 0) paymentParts.push(`Transf: ${formatCOP(transferAmt)}`);
        if (datafonoAmt > 0) paymentParts.push(`Datáfono: ${formatCOP(datafonoAmt)}`);
        if (creditRepAmt > 0) paymentParts.push(`Crédito: ${formatCOP(creditRepAmt)}`);
        const breakdownLabel = paymentParts.length > 0 ? paymentParts.join(' + ') : '$0';
        const diffLabel =
          amountDiff > 0
            ? `Dif: +${formatCOP(amountDiff)}`
            : amountDiff < 0
              ? `Dif: -${formatCOP(Math.abs(amountDiff))}`
              : 'Cambio medio pago';

        const cxcReconcileNeeded = Boolean(skipClientCxCDecrement && clientRef && collectedForOrder > 0);
        const effectiveFlagNovelty = flagNovelty || cxcReconcileNeeded;
        const hasExactConfirmation = !effectiveFlagNovelty;

        // Si el cliente tiene deuda CxC pendiente (y el operador puede leer cartera),
        // tanto cualquier saldo a favor previo como el excedente se abonan primero a sus créditos
        // y solo el sobrante (cuando CxC === 0) pasa a Saldo a Favor.
        let existingFavorAppliedToCxC = 0;
        let surplusAppliedToCxC = 0;
        let surplusRemainingToFavor = creditSurplus;
        let surplusCxCCash = 0;
        let surplusCxCTransfer = 0;
        let surplusCxCDatafono = 0;
        let finalFavorCash = surplusCash;
        let finalFavorTransfer = surplusTransfer;
        let finalFavorDatafono = surplusDatafono;
        let computedNextClientCxC = null;
        let computedNextClientAFavor = null;
        let liveClientAFavorBefore = 0;

        if (!isDom && clientRef && liveClientSnap?.exists()) {
          const liveClientData = liveClientSnap.data() || {};
          const liveCxC = Math.max(0, Math.round(Number(liveClientData.saldoCxC) || 0));
          const liveAFavor = Math.max(0, Math.round(Number(liveClientData.saldoAFavor) || 0));
          liveClientAFavorBefore = liveAFavor;
          const safeOrderCxCReduction =
            !skipClientCxCDecrement && collectedForOrder > 0
              ? Math.min(liveCxC, collectedForOrder)
              : 0;
          const cxcAfterOrder = Math.max(0, liveCxC - safeOrderCxCReduction + directUnconfirmedCreditAmt);

          if (creditSurplus > 0 || (cxcAfterOrder > 0 && liveAFavor > 0)) {
            const alloc = allocateClientPaymentWithCreditPriority({
              paymentAmount: creditSurplus,
              currentCxC: cxcAfterOrder,
              currentSaldoAFavor: liveAFavor,
              applyExistingFavorFirst: true
            });
            existingFavorAppliedToCxC = alloc.existingFavorAppliedToCxC;
            surplusAppliedToCxC = alloc.paymentAppliedToCxC;
            surplusRemainingToFavor = alloc.surplusToFavor;
            computedNextClientCxC = alloc.nextCxC;
            computedNextClientAFavor = alloc.nextSaldoAFavor;

            if (surplusAppliedToCxC > 0) {
              surplusCxCCash = Math.min(surplusCash, surplusAppliedToCxC);
              const remCxC1 = Math.max(0, surplusAppliedToCxC - surplusCxCCash);
              surplusCxCTransfer = Math.min(surplusTransfer, remCxC1);
              const remCxC2 = Math.max(0, remCxC1 - surplusCxCTransfer);
              surplusCxCDatafono = Math.min(surplusDatafono, remCxC2);

              finalFavorCash = Math.max(0, surplusCash - surplusCxCCash);
              finalFavorTransfer = Math.max(0, surplusTransfer - surplusCxCTransfer);
              finalFavorDatafono = Math.max(0, surplusDatafono - surplusCxCDatafono);
            }
          } else if (safeOrderCxCReduction > 0 || directUnconfirmedCreditAmt > 0) {
            computedNextClientCxC = cxcAfterOrder;
          }
        }

        const existingFavorCxCMovRef =
          existingFavorAppliedToCxC > 0 ? doc(getColRef('movements')) : null;
        const surplusCxCMovRef = surplusAppliedToCxC > 0 ? doc(getColRef('movements')) : null;
        const surplusMovIds = [];
        if (finalFavorCash > 0) surplusMovIds.push(saldoCashMovRef.id);
        if (finalFavorTransfer > 0) surplusMovIds.push(saldoTransferMovRef.id);
        if (finalFavorDatafono > 0) surplusMovIds.push(saldoDatafonoMovRef.id);
        const prevSurplusIds = Array.isArray(liveOrder.movimientosSaldoAFavorIds)
          ? liveOrder.movimientosSaldoAFavorIds
          : liveOrder.movimientoSaldoAFavorId
            ? [liveOrder.movimientoSaldoAFavorId]
            : [];

        const courierSurplusReconcileNote =
          isDom && creditSurplus > 0
            ? 'Validar excedente contra créditos CxC del cliente antes de dejarlo como saldo a favor'
            : '';
        const cxcNoteSuffix = [
          cxcReconcileNeeded
            ? 'Conciliar saldo CxC del cliente en bodega (abono previo detectado)'
            : '',
          courierSurplusReconcileNote
        ]
          .filter(Boolean)
          .join(' · ');
        const effectiveNoveltySummary = effectiveFlagNovelty
          ? cxcReconcileNeeded && !flagNovelty
            ? `${breakdownLabel} (${cxcNoteSuffix})`
            : `${breakdownLabel} (${diffLabel}${cxcNoteSuffix ? ` · ${cxcNoteSuffix}` : ''})`
          : '';
        const effectiveDeliveryNotes = cxcNoteSuffix
          ? [cleanNotes, cxcNoteSuffix].filter(Boolean).join(' | ').slice(0, 500)
          : cleanNotes;

        if (
          doesDeliveryConfirmationRequireProof({
            order: liveOrder,
            isDom,
            transferAmt,
            finalMethod
          }) &&
          normalizedProofUrls.length === 0
        ) {
          throw new Error(
            'Debes adjuntar al menos un soporte fotográfico de transferencia antes de confirmar la entrega'
          );
        }

        const existingProofIds = getOrderProofIds({ id: order.id, ...liveOrder });
        const newProofIds =
          normalizedProofUrls.length > 0
            ? allocatePaymentProofDocIds(order.id, normalizedProofUrls.length, existingProofIds)
            : [];
        const mergedProofIds = [...existingProofIds, ...newProofIds];

        const orderUpdatePatch = {
          estado: 'Entregado',
          ordenRuta: null,
          pagoPorConfirmar: false,
          medioPago: nextMedioPago,
          montoPagado: nextMontoPagado,
          montoPagadoEfectivo: nextCash,
          montoPagadoTransferencia: nextTransfer,
          montoPagadoDatafono: nextDatafono,
          recaudoEfectivoEntrega: nextRecaudoEfectivo,
          saldoPendiente: nextSaldoPendiente,
          fechaEntrega: nowIso,
          movimientoEntregaId: movRef.id,
          confirmacionValorCompleto: hasExactConfirmation,
          valorRecibidoEntrega: totalReceived,
          montoRecibidoEfectivoEntrega: cashAmt,
          montoRecibidoTransferenciaEntrega: transferAmt,
          montoRecibidoDatafonoEntrega: datafonoAmt,
          medioRecibidoEntrega: finalMethod,
          notasEntrega: effectiveDeliveryNotes,
          novedadPendiente: effectiveFlagNovelty,
          novedadResumen: effectiveNoveltySummary,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...(extraAdjustIds.length > 0
            ? { movimientosAjusteIds: [...prevAdjustIds, ...extraAdjustIds] }
            : {}),
          ...(newProofIds.length > 0
            ? {
                tieneSoportePago: true,
                soportePagoIds: mergedProofIds,
                soportePagoCount: mergedProofIds.length,
                soportePagoSubidoAt: nowIso,
                soportePagoSubidoPor: activeOperator.nombre,
                soportePagoSubidoRol: activeOperator.rol
              }
            : {}),
          ...(surplusRemainingToFavor > 0
            ? {
                excedenteSaldoAFavor:
                  (Number(liveOrder.excedenteSaldoAFavor) || 0) + surplusRemainingToFavor,
                movimientoSaldoAFavorId: surplusMovIds[0] || null,
                movimientosSaldoAFavorIds: [...new Set([...prevSurplusIds, ...surplusMovIds])]
              }
            : {}),
          ...(surplusAppliedToCxC > 0
            ? {
                excedenteAplicadoACxC:
                  (Number(liveOrder.excedenteAplicadoACxC) || 0) + surplusAppliedToCxC
              }
            : {}),
          ...(effectiveFlagNovelty
            ? {
                novedadEntrega: {
                  pendienteRevision: true,
                  valorEsperado: liveExpected,
                  valorRecibido: totalReceived,
                  montoEfectivoRecibido: cashAmt,
                  montoTransferenciaRecibida: transferAmt,
                  montoDatafonoRecibido: datafonoAmt,
                  montoCreditoReportado: creditRepAmt,
                  diferencia: amountDiff,
                  medioEsperado: liveExpectedMethod,
                  medioRecibido: finalMethod,
                  nota: effectiveDeliveryNotes || effectiveNoveltySummary,
                  reportadoPor: activeOperator.nombre,
                  reportadoPorId: activeOperator.id,
                  fecha: nowIso
                }
              }
            : {})
        };

        tx.update(orderRef, orderUpdatePatch);

        if (
          clientRef &&
          ((!skipClientCxCDecrement && collectedForOrder > 0) ||
            directUnconfirmedCreditAmt > 0 ||
            creditSurplus > 0 ||
            existingFavorAppliedToCxC > 0)
        ) {
          const clientPatch = { ultimoAbonoPedidoId: order.id };
          if (!isDom && liveClientSnap?.exists()) {
            if (computedNextClientCxC !== null) {
              clientPatch.saldoCxC = computedNextClientCxC;
            }
            if (
              computedNextClientAFavor !== null &&
              (surplusRemainingToFavor > 0 || computedNextClientAFavor !== liveClientAFavorBefore)
            ) {
              clientPatch.saldoAFavor = computedNextClientAFavor;
            }
          } else {
            if (!skipClientCxCDecrement && collectedForOrder > 0) {
              attemptedCourierCxCDecrement = true;
              clientPatch.saldoCxC = increment(-collectedForOrder);
            }
            if (creditSurplus > 0) clientPatch.saldoAFavor = increment(creditSurplus);
          }
          if ('saldoCxC' in clientPatch || 'saldoAFavor' in clientPatch) {
            tx.update(clientRef, clientPatch);
          }
        }

        if (newProofIds.length > 0) {
          newProofIds.forEach((proofDocId, idx) => {
            tx.set(getDocRef('paymentProofs', proofDocId), {
              orderId: proofDocId,
              dataUrl: normalizedProofUrls[idx],
              mimeType: 'image/jpeg',
              subidoPor: activeOperator.nombre,
              subidoPorId: activeOperator.id,
              rol: activeOperator.rol,
              fecha: nowIso
            });
          });
        }

        if (collectedForOrder > 0) {
          const abonoMethodsCount = [
            cashForPending,
            transferForPending,
            datafonoForPending
          ].filter((v) => v > 0).length;
          const abonoMethod =
            abonoMethodsCount > 1
              ? 'Mixto'
              : cashForPending > 0
                ? 'Efectivo'
                : transferForPending > 0
                  ? 'Transferencia'
                  : 'Datáfono';
          const costCollected =
            liveTotal > 0 ? Math.round(liveCost * (collectedForOrder / liveTotal)) : 0;
          const abonoSplit = calcularRepartoFinanciero(
            collectedForOrder,
            costCollected,
            config.porcentajeOperativo
          );
          tx.set(movRef, {
            consecutivo: nextConsecutivo('ENT'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) - Recibido: ${breakdownLabel}${flagNovelty ? ' [CON NOVEDAD]' : ''}${cleanNotes ? ` | Nota: ${cleanNotes}` : ''}`,
            observaciones: cleanNotes,
            monto: collectedForOrder,
            deltaEfectivo: cashForPending,
            deltaTransferencia: transferForPending,
            deltaDatafono: datafonoForPending,
            costoReposicion: abonoSplit.costoReposicion,
            montoOperativo: abonoSplit.montoOperativo,
            montoUtilidad: abonoSplit.montoUtilidad,
            medioPago: abonoMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id
          });
        } else {
          tx.set(movRef, {
            consecutivo: nextConsecutivo('ENT'),
            tipo: 'ENTREGA_CONFIRMADA',
            descripcion: `Entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) - Recibido: ${breakdownLabel} (${finalMethod})${flagNovelty ? ' [CON NOVEDAD]' : ''}${cleanNotes ? ` | Nota: ${cleanNotes}` : ''}`,
            observaciones: cleanNotes,
            monto: 0,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: finalMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id
          });
        }

        if (adjustPayload) {
          tx.set(adjustMovRef, {
            consecutivo: nextConsecutivo('AJU'),
            tipo: 'AJUSTE_PEDIDO',
            descripcion: `Cobro en entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) · ${breakdownLabel} (${diffLabel})`,
            observaciones: cleanNotes,
            monto: adjustPayload.monto,
            deltaEfectivo: adjustPayload.deltaEfectivo,
            deltaTransferencia: adjustPayload.deltaTransferencia,
            deltaDatafono: adjustPayload.deltaDatafono || 0,
            costoReposicion: adjustPayload.costoReposicion,
            montoOperativo: adjustPayload.montoOperativo,
            montoUtilidad: adjustPayload.montoUtilidad,
            medioPago: finalMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id
          });
        }

        if (existingFavorAppliedToCxC > 0 && existingFavorCxCMovRef) {
          const favorCrossSplit = calcularRepartoFinanciero(
            existingFavorAppliedToCxC,
            Math.round(existingFavorAppliedToCxC * 0.7),
            config.porcentajeOperativo
          );
          tx.set(existingFavorCxCMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Saldo a favor previo aplicado automáticamente a crédito CxC de ${liveOrder.clienteNombre} (${liveOrder.consecutivo})`,
            observaciones: cleanNotes,
            monto: existingFavorAppliedToCxC,
            deltaEfectivo: 0,
            deltaTransferencia: 0,
            deltaDatafono: 0,
            costoReposicion: favorCrossSplit.costoReposicion,
            montoOperativo: favorCrossSplit.montoOperativo,
            montoUtilidad: favorCrossSplit.montoUtilidad,
            medioPago: 'Saldo a Favor',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: liveOrder.clienteId,
            pedidoReferenciaId: order.id
          });
        }

        if (surplusAppliedToCxC > 0 && surplusCxCMovRef) {
          const surplusCxCMethods = [
            surplusCxCCash > 0 ? 'Efectivo' : null,
            surplusCxCTransfer > 0 ? 'Transferencia' : null,
            surplusCxCDatafono > 0 ? 'Datáfono' : null
          ].filter(Boolean);
          const surplusCxCMethod =
            surplusCxCMethods.length > 1 ? 'Mixto' : surplusCxCMethods[0] || finalMethod;
          const surplusCxCSplit = calcularRepartoFinanciero(
            surplusAppliedToCxC,
            Math.round(surplusAppliedToCxC * 0.7),
            config.porcentajeOperativo
          );
          tx.set(surplusCxCMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Excedente de entrega ${liveOrder.consecutivo} aplicado automáticamente a crédito CxC de ${liveOrder.clienteNombre}`,
            observaciones: cleanNotes,
            monto: surplusAppliedToCxC,
            deltaEfectivo: surplusCxCCash,
            deltaTransferencia: surplusCxCTransfer,
            deltaDatafono: surplusCxCDatafono,
            costoReposicion: surplusCxCSplit.costoReposicion,
            montoOperativo: surplusCxCSplit.montoOperativo,
            montoUtilidad: surplusCxCSplit.montoUtilidad,
            medioPago: surplusCxCMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: liveOrder.clienteId,
            pedidoReferenciaId: order.id
          });
        }

        if (finalFavorCash > 0) {
          tx.set(saldoCashMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Excedente en efectivo abonado a saldo a favor de ${liveOrder.clienteNombre} (${liveOrder.consecutivo})`,
            observaciones: cleanNotes,
            monto: finalFavorCash,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: 'Efectivo',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id,
            clienteId: liveOrder.clienteId
          });
        }

        if (finalFavorTransfer > 0) {
          tx.set(saldoTransferMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Excedente en transferencia abonado a saldo a favor de ${liveOrder.clienteNombre} (${liveOrder.consecutivo})`,
            observaciones: cleanNotes,
            monto: finalFavorTransfer,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: 'Transferencia',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id,
            clienteId: liveOrder.clienteId
          });
        }

        if (finalFavorDatafono > 0) {
          tx.set(saldoDatafonoMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Excedente en datáfono abonado a saldo a favor de ${liveOrder.clienteNombre} (${liveOrder.consecutivo})`,
            observaciones: cleanNotes,
            monto: finalFavorDatafono,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: 'Datáfono',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: order.id,
            clienteId: liveOrder.clienteId
          });
        }

        logMeta = {
          consecutivo: liveOrder.consecutivo,
          clienteNombre: liveOrder.clienteNombre,
          finalAmount: totalReceived,
          finalMethod,
          breakdownLabel,
          flagNovelty: effectiveFlagNovelty
        };

        if (cxcReconcileNeeded) {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada · Se notificó a bodega para conciliar saldo CxC del cliente`;
          toastType = 'warning';
        } else if (flagNovelty) {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada (${breakdownLabel}) · Diferencia notificada a bodega/admin`;
          toastType = 'warning';
        } else {
          toastMessage = `Entrega ${liveOrder.consecutivo} confirmada correctamente`;
        }
        });
      };

      try {
        await runConfirmationTx(false);
      } catch (firstErr) {
        if (isDom && attemptedCourierCxCDecrement && firstErr?.code === 'permission-denied') {
          await runConfirmationTx(true);
        } else {
          throw firstErr;
        }
      }

      if (logMeta) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'ENTREGA_CONFIRMADA',
          categoria: isDom ? 'GPS_DOMICILIARIO' : 'ENTREGAS',
          descripcion: `Entrega confirmada ${logMeta.consecutivo} (${logMeta.clienteNombre}) · Recibido: ${logMeta.breakdownLabel} (${logMeta.finalMethod})${logMeta.flagNovelty ? ' [CON NOVEDAD]' : ''}`,
          referenciaId: order.id,
          referenciaCodigo: logMeta.consecutivo,
          coords: gpsCapture.coords,
          gpsEstado: gpsCapture.gpsEstado,
          config,
          fecha: nowIso
        });
      }

      if (onSuccess) onSuccess();
      showToast(toastMessage, toastType);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error confirmando entrega', 'Confirmar entrega'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeliveryWithPayment = async () => {
    if (!deliverModalOrder) return;
    if (Number.isNaN(deliverEffectiveAmount) || deliverEffectiveAmount < 0) {
      return showToast('Ingresa un valor recibido válido mayor o igual a cero', 'warning');
    }

    const isUnconfirmedMethod = deliverExpected.medioEsperado === 'Por Confirmar';
    const creditReportedAmount =
      deliverEffectiveMethod === 'Crédito'
        ? deliverExpected.valorEsperado
        : deliverEffectiveMethod === 'Mixto'
          ? parsedDeliverMixto.credito
          : 0;
    const isShortfall =
      isUnconfirmedMethod && !isDom && Boolean(deliverModalOrder.clienteId)
        ? deliverEffectiveAmount + creditReportedAmount < deliverExpected.valorEsperado
        : deliverEffectiveAmount < deliverExpected.valorEsperado;
    const isMethodChanged =
      !isUnconfirmedMethod &&
      deliverExpected.valorEsperado > 0 &&
      deliverEffectiveMethod !== deliverExpected.medioEsperado;
    const cleanNotes = deliveryNotes.trim().slice(0, 500);

    if (confirmMode === 'NOVEDAD' && (isShortfall || isMethodChanged) && !cleanNotes) {
      return showToast(
        'Por favor describe la novedad en el bloc de notas (por qué cambió el valor o medio de pago)',
        'warning'
      );
    }

    const cashAmount =
      deliverEffectiveMethod === 'Mixto'
        ? parsedDeliverMixto.efectivo
        : deliverEffectiveMethod === 'Efectivo'
          ? deliverEffectiveAmount
          : 0;
    const transferAmount =
      deliverEffectiveMethod === 'Mixto'
        ? parsedDeliverMixto.transferencia
        : deliverEffectiveMethod === 'Transferencia'
          ? deliverEffectiveAmount
          : 0;
    const datafonoAmount =
      deliverEffectiveMethod === 'Mixto'
        ? parsedDeliverMixto.datafono
        : deliverEffectiveMethod === 'Datáfono'
          ? deliverEffectiveAmount
          : 0;

    await executeDeliveryConfirmation({
      order: deliverModalOrder,
      cashAmount,
      transferAmount,
      datafonoAmount,
      creditReportedAmount,
      notes: cleanNotes,
      proofUrls: proofDataUrls,
      onSuccess: () => setDeliverModalOrder(null)
    });
  };

  const openAdjustModal = (order) => {
    const { valorEsperado } = getOrderExpectedDeliveryCollection(order);
    const cashReported =
      order.novedadEntrega?.montoEfectivoRecibido !== undefined
        ? Number(order.novedadEntrega.montoEfectivoRecibido) || 0
        : order.montoRecibidoEfectivoEntrega !== undefined
          ? Number(order.montoRecibidoEfectivoEntrega) || 0
          : typeof order.montoPagadoEfectivo === 'number'
            ? Number(order.montoPagadoEfectivo) || 0
            : null;
    const transferReported =
      order.novedadEntrega?.montoTransferenciaRecibida !== undefined
        ? Number(order.novedadEntrega.montoTransferenciaRecibida) || 0
        : order.montoRecibidoTransferenciaEntrega !== undefined
          ? Number(order.montoRecibidoTransferenciaEntrega) || 0
          : typeof order.montoPagadoTransferencia === 'number'
            ? Number(order.montoPagadoTransferencia) || 0
            : null;
    const datafonoReported =
      order.novedadEntrega?.montoDatafonoRecibido !== undefined
        ? Number(order.novedadEntrega.montoDatafonoRecibido) || 0
        : order.montoRecibidoDatafonoEntrega !== undefined
          ? Number(order.montoRecibidoDatafonoEntrega) || 0
          : typeof order.montoPagadoDatafono === 'number'
            ? Number(order.montoPagadoDatafono) || 0
            : null;

    const defaultCollected =
      order.novedadEntrega?.valorRecibido !== undefined
        ? Number(order.novedadEntrega.valorRecibido)
        : Number(order.montoPagado) || valorEsperado;
    const activeReportedCount = [
      cashReported || 0,
      transferReported || 0,
      datafonoReported || 0
    ].filter((v) => v > 0).length;
    const isSplitReported =
      activeReportedCount > 1 ||
      (activeReportedCount >= 1 &&
        ((Number(order.saldoPendiente) || 0) > 0 ||
          (Number(order.novedadEntrega?.montoCreditoReportado) || 0) > 0));
    const defaultMethod = isSplitReported
      ? 'Mixto'
      : order.novedadEntrega?.medioRecibido || order.medioPago || 'Efectivo';

    setAdjustModalOrder(order);
    setAdjustClientId(order.clienteId || '');
    setAdjustMethod(defaultMethod);
    setAdjustCollectedAmount(defaultMethod === 'Crédito' ? '0' : String(defaultCollected));
    setAdjustCashAmount(
      String(
        cashReported !== null
          ? cashReported
          : defaultMethod === 'Efectivo'
            ? defaultCollected
            : 0
      )
    );
    setAdjustTransferAmount(
      String(
        transferReported !== null
          ? transferReported
          : defaultMethod === 'Transferencia'
            ? defaultCollected
            : 0
      )
    );
    setAdjustDatafonoAmount(
      String(
        datafonoReported !== null
          ? datafonoReported
          : defaultMethod === 'Datáfono'
            ? defaultCollected
            : 0
      )
    );
    setAdjustShortfallMode(order.clienteId ? 'CREDITO' : 'DESCUENTO');
    setAdjustNote('');
    setAdjustProofDataUrls([]);
    setCompressingAdjustProof(false);
  };

  const handleResolveOrderAdjustment = async (event) => {
    event.preventDefault();
    if (!adjustModalOrder || !canResolveNovelties) return;

    const targetCashRaw =
      adjustMethod === 'Crédito'
        ? 0
        : adjustMethod === 'Efectivo'
          ? Math.round(Number(adjustCollectedAmount))
          : adjustMethod === 'Mixto'
            ? Math.round(Number(adjustCashAmount))
            : 0;
    const targetTransferRaw =
      adjustMethod === 'Crédito'
        ? 0
        : adjustMethod === 'Transferencia'
          ? Math.round(Number(adjustCollectedAmount))
          : adjustMethod === 'Mixto'
            ? Math.round(Number(adjustTransferAmount))
            : 0;
    const targetDatafonoRaw =
      adjustMethod === 'Crédito'
        ? 0
        : adjustMethod === 'Datáfono'
          ? Math.round(Number(adjustCollectedAmount))
          : adjustMethod === 'Mixto'
            ? Math.round(Number(adjustDatafonoAmount))
            : 0;
    const targetRaw = targetCashRaw + targetTransferRaw + targetDatafonoRaw;

    if (
      !Number.isFinite(targetCashRaw) ||
      targetCashRaw < 0 ||
      !Number.isFinite(targetTransferRaw) ||
      targetTransferRaw < 0 ||
      !Number.isFinite(targetDatafonoRaw) ||
      targetDatafonoRaw < 0
    ) {
      return showToast('Ingresa valores pagados válidos', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = getDocRef('orders', adjustModalOrder.id);
      const adjustMovRef = doc(getColRef('movements'));
      const saldoMovRef = doc(getColRef('movements'));
      let logMeta = null;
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
        const prevDatafono =
          Number(
            liveOrder.montoPagadoDatafono ??
              (liveOrder.medioPago === 'Datáfono' ? liveOrder.montoPagado : 0)
          ) || 0;
        const prevPaid = prevCash + prevTransfer + prevDatafono;
        const prevSaldoPendiente = Math.max(0, Math.round(Number(liveOrder.saldoPendiente) || 0));
        const prevExcedente = Math.max(0, Math.round(Number(liveOrder.excedenteSaldoAFavor) || 0));

        const nextCash = Math.min(targetPaidAppliedToOrder, targetCashRaw);
        const remAfterCash = Math.max(0, targetPaidAppliedToOrder - nextCash);
        const nextTransfer = Math.min(remAfterCash, targetTransferRaw);
        const remAfterTransfer = Math.max(0, remAfterCash - nextTransfer);
        const nextDatafono = Math.min(remAfterTransfer, targetDatafonoRaw);
        const deltaMonto = targetPaidAppliedToOrder - prevPaid;
        const deltaEfectivo = nextCash - prevCash;
        const deltaTransferencia = nextTransfer - prevTransfer;
        const deltaDatafono = nextDatafono - prevDatafono;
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

        let adjustSurplusAppliedToCxC = 0;
        let adjustExistingFavorCross = 0;
        let netDeltaAFavor = deltaAFavor;
        let finalExcedenteNew = excedenteNew;

        if (targetClientRef) {
          const liveClient = targetClientSnap.data();
          const liveCxC = Math.max(0, Math.round(Number(liveClient.saldoCxC) || 0));
          const liveAFavor = Math.max(0, Math.round(Number(liveClient.saldoAFavor) || 0));
          let updatedCxC = liveCxC + deltaCxC;
          let updatedAFavor = liveAFavor + deltaAFavor;
          if (updatedCxC < 0 || updatedAFavor < 0) {
            throw new Error(
              'La cartera o el saldo a favor del cliente ya fue utilizado en otra operación.'
            );
          }
          if (deltaAFavor > 0 && updatedCxC > 0) {
            adjustSurplusAppliedToCxC = Math.min(updatedCxC, deltaAFavor);
            updatedCxC -= adjustSurplusAppliedToCxC;
            updatedAFavor -= adjustSurplusAppliedToCxC;
            netDeltaAFavor = deltaAFavor - adjustSurplusAppliedToCxC;
            finalExcedenteNew = Math.max(0, excedenteNew - adjustSurplusAppliedToCxC);
          }
          if (updatedCxC > 0 && updatedAFavor > 0) {
            adjustExistingFavorCross = Math.min(updatedCxC, updatedAFavor);
            updatedCxC -= adjustExistingFavorCross;
            updatedAFavor -= adjustExistingFavorCross;
          }
          tx.update(targetClientRef, {
            saldoCxC: updatedCxC,
            saldoAFavor: updatedAFavor,
            ultimoAjustePedidoId: adjustModalOrder.id
          });
        }

        const adjustSurplusCxCMovRef =
          adjustSurplusAppliedToCxC > 0 ? doc(getColRef('movements')) : null;
        const adjustExistingFavorMovRef =
          adjustExistingFavorCross > 0 ? doc(getColRef('movements')) : null;
        const cleanAdjustNote = adjustNote.trim().slice(0, 500);
        const prevAdjustIds = Array.isArray(liveOrder.movimientosAjusteIds)
          ? liveOrder.movimientosAjusteIds
          : [];

        const shouldWriteAdjustMov =
          deltaMonto !== 0 ||
          deltaEfectivo !== 0 ||
          deltaTransferencia !== 0 ||
          deltaDatafono !== 0 ||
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
          montoPagadoDatafono: nextDatafono,
          recaudoEfectivoEntrega: targetCashRaw,
          montoRecibidoEfectivoEntrega: targetCashRaw,
          montoRecibidoTransferenciaEntrega: targetTransferRaw,
          montoRecibidoDatafonoEntrega: targetDatafonoRaw,
          saldoPendiente: nextSaldoPendiente,
          excedenteSaldoAFavor: finalExcedenteNew,
          ...(adjustSurplusAppliedToCxC > 0
            ? {
                excedenteAplicadoACxC:
                  (Number(liveOrder.excedenteAplicadoACxC) || 0) + adjustSurplusAppliedToCxC
              }
            : {}),
          reparto: nextReparto,
          novedadPendiente: false,
          novedadResumen: '',
          ultimoAjustePor: activeOperator.nombre,
          ultimoAjusteAt: nowIso,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          ...(adjustProofDataUrls.length > 0
            ? (() => {
                const existingIds = getOrderProofIds({ id: adjustModalOrder.id, ...liveOrder });
                const newIds = allocatePaymentProofDocIds(
                  adjustModalOrder.id,
                  adjustProofDataUrls.length,
                  existingIds
                );
                const allIds = [...existingIds, ...newIds];
                return {
                  tieneSoportePago: true,
                  soportePagoIds: allIds,
                  soportePagoCount: allIds.length,
                  soportePagoSubidoAt: nowIso,
                  soportePagoSubidoPor: activeOperator.nombre,
                  soportePagoSubidoRol: activeOperator.rol
                };
              })()
            : {}),
          ...(netDeltaAFavor > 0 && !liveOrder.movimientoSaldoAFavorId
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

        if (adjustProofDataUrls.length > 0) {
          const existingIds = getOrderProofIds({ id: adjustModalOrder.id, ...liveOrder });
          const newProofIds = allocatePaymentProofDocIds(
            adjustModalOrder.id,
            adjustProofDataUrls.length,
            existingIds
          );
          newProofIds.forEach((proofDocId, idx) => {
            tx.set(getDocRef('paymentProofs', proofDocId), {
              orderId: proofDocId,
              dataUrl: adjustProofDataUrls[idx],
              mimeType: 'image/jpeg',
              subidoPor: activeOperator.nombre,
              subidoPorId: activeOperator.id,
              rol: activeOperator.rol,
              fecha: nowIso
            });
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
            deltaDatafono,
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

        if (adjustSurplusAppliedToCxC > 0 && adjustSurplusCxCMovRef) {
          const splitCxC = calcularRepartoFinanciero(
            adjustSurplusAppliedToCxC,
            Math.round(adjustSurplusAppliedToCxC * 0.7),
            config.porcentajeOperativo
          );
          tx.set(adjustSurplusCxCMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Excedente de ajuste (${liveOrder.consecutivo}) aplicado automáticamente a crédito CxC de ${selectedClientObj?.nombre || liveOrder.clienteNombre}`,
            observaciones: cleanAdjustNote,
            monto: adjustSurplusAppliedToCxC,
            costoReposicion: splitCxC.costoReposicion,
            montoOperativo: splitCxC.montoOperativo,
            montoUtilidad: splitCxC.montoUtilidad,
            medioPago: adjustMethod,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: nextClientId,
            pedidoReferenciaId: adjustModalOrder.id
          });
        }

        if (adjustExistingFavorCross > 0 && adjustExistingFavorMovRef) {
          const crossSplit = calcularRepartoFinanciero(
            adjustExistingFavorCross,
            Math.round(adjustExistingFavorCross * 0.7),
            config.porcentajeOperativo
          );
          tx.set(adjustExistingFavorMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Saldo a favor cruzado automáticamente a crédito CxC tras ajuste de ${liveOrder.consecutivo} (${selectedClientObj?.nombre || liveOrder.clienteNombre})`,
            observaciones: cleanAdjustNote,
            monto: adjustExistingFavorCross,
            deltaEfectivo: 0,
            deltaTransferencia: 0,
            deltaDatafono: 0,
            costoReposicion: crossSplit.costoReposicion,
            montoOperativo: crossSplit.montoOperativo,
            montoUtilidad: crossSplit.montoUtilidad,
            medioPago: 'Saldo a Favor',
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: nextClientId,
            pedidoReferenciaId: adjustModalOrder.id
          });
        }

        if (netDeltaAFavor !== 0) {
          tx.set(saldoMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'SALDO_A_FAVOR',
            descripcion: `Ajuste saldo a favor cliente (${liveOrder.consecutivo}) · ${netDeltaAFavor > 0 ? '+' : ''}${formatCOP(netDeltaAFavor)}`,
            observaciones: cleanAdjustNote,
            monto: netDeltaAFavor,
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

        logMeta = {
          consecutivo: liveOrder.consecutivo,
          clienteNombre: selectedClientObj?.nombre || liveOrder.clienteNombre,
          targetPaidAppliedToOrder
        };
      });

      if (logMeta) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'AJUSTE_PEDIDO',
          categoria: 'ENTREGAS',
          descripcion: `Ajuste / novedad resuelta ${logMeta.consecutivo} (${logMeta.clienteNombre}) · Pagado: ${formatCOP(logMeta.targetPaidAppliedToOrder)} (${adjustMethod})`,
          referenciaId: adjustModalOrder.id,
          referenciaCodigo: logMeta.consecutivo,
          config,
          fecha: nowIso
        });
      }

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
      let logMeta = null;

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
            [
              liveOrder.movimientoSaldoAFavorId,
              ...(Array.isArray(liveOrder.movimientosSaldoAFavorIds)
                ? liveOrder.movimientosSaldoAFavorIds
                : []),
              ...extraSaldoMovs.map((m) => m.id)
            ].filter(Boolean)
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
            cantidad: roundQuantity(prev.cantidad + (Number(item.cantidad) || 0))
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
                (Number(movement.deltaTransferencia) || 0) !== 0 ||
                (Number(movement.deltaDatafono) || 0) !== 0)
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
          const liveProd = snap.data();
          const pid = ref.id;
          const prevStockReduction =
            liveOrder.stockReductions && pid in liveOrder.stockReductions
              ? Number(liveOrder.stockReductions[pid])
              : null;
          const prevPendingAddition = Number(liveOrder.stockPendingAdditions?.[pid]) || 0;
          const restore = computeOrderCancelStockRestore({
            liveStock: Number(liveProd.stock) || 0,
            livePending: Number(liveProd.unidadesPendientesIngreso) || 0,
            totalQty: entry.cantidad,
            stockReduction: prevStockReduction,
            stockPendingAddition: prevPendingAddition
          });
          const prodPatch = { stock: restore.nextStock };
          if (prevPendingAddition > 0 || restore.pendingReduced > 0) {
            prodPatch.unidadesPendientesIngreso = restore.nextPending;
          }
          tx.update(ref, prodPatch);
        });

        if (clientRef) {
          const liveCxC = Math.max(0, Math.round(Number(clientSnap.data().saldoCxC) || 0));
          const liveAFavor = Math.max(0, Math.round(Number(clientSnap.data().saldoAFavor) || 0));
          let nextCxC = Math.max(0, liveCxC - pendingCxC);
          let nextAFavor = Math.max(0, liveAFavor - earnedSaldoAFavor + usedSaldoAFavor);
          const cancelCross = Math.min(nextCxC, nextAFavor);
          if (cancelCross > 0) {
            nextCxC -= cancelCross;
            nextAFavor -= cancelCross;
          }
          const clientPatch = {};
          if (nextCxC !== liveCxC || pendingCxC > 0) {
            clientPatch.saldoCxC = nextCxC;
          }
          if (nextAFavor !== liveAFavor || usedSaldoAFavor > 0 || earnedSaldoAFavor > 0) {
            clientPatch.saldoAFavor = nextAFavor;
          }
          if (Object.keys(clientPatch).length > 0) {
            tx.update(clientRef, clientPatch);
          }
          if (cancelCross > 0) {
            const crossSplit = calcularRepartoFinanciero(
              cancelCross,
              Math.round(cancelCross * 0.7),
              config.porcentajeOperativo
            );
            tx.set(doc(getColRef('movements')), {
              consecutivo: nextConsecutivo('MOV'),
              tipo: 'ABONO_CLIENTE',
              descripcion: `Saldo a favor restituido aplicado automáticamente a crédito CxC tras anulación de ${liveOrder.consecutivo} (${liveOrder.clienteNombre})`,
              monto: cancelCross,
              deltaEfectivo: 0,
              deltaTransferencia: 0,
              deltaDatafono: 0,
              costoReposicion: crossSplit.costoReposicion,
              montoOperativo: crossSplit.montoOperativo,
              montoUtilidad: crossSplit.montoUtilidad,
              medioPago: 'Saldo a Favor',
              usuario: activeOperator.nombre,
              rol: activeOperator.rol,
              fecha: nowIso,
              referenciaId: liveOrder.clienteId,
              pedidoReferenciaId: order.id
            });
          }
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
            ...(payment.deltaDatafono !== undefined
              ? { deltaDatafono: Number(payment.deltaDatafono) || 0 }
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

        logMeta = {
          consecutivo: liveOrder.consecutivo,
          clienteNombre: liveOrder.clienteNombre
        };
      });

      if (logMeta) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'DESPACHO_ANULADO',
          categoria: 'DESPACHOS',
          descripcion: `Anulación de despacho ${logMeta.consecutivo} (${logMeta.clienteNombre})`,
          referenciaId: order.id,
          referenciaCodigo: logMeta.consecutivo,
          config,
          fecha: nowIso
        });
      }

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
      const proofIdsToDelete = [...new Set([target.id, ...getOrderProofIds(target)])];
      proofIdsToDelete.forEach((proofDocId) => {
        batch.delete(getDocRef('paymentProofs', proofDocId));
      });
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
      await batch.commit();
      logSystemActivity({
        operator: activeOperator,
        accion: 'DESPACHO_ELIMINADO',
        categoria: 'DESPACHOS',
        descripcion: `Despacho anulado eliminado definitivamente ${target.consecutivo || target.id} (${target.clienteNombre || 'Cliente'})`,
        referenciaId: target.id,
        referenciaCodigo: target.consecutivo || null,
        config,
        fecha: nowIso
      });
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
      let logConsecutivo = editAnnulledOrder.consecutivo || null;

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

        logConsecutivo = liveOrder.consecutivo || null;
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'DESPACHO_EDITADO',
        categoria: 'DESPACHOS',
        descripcion: `Edición de despacho anulado ${logConsecutivo || editAnnulledOrder.id} (${cleanClientName})`,
        referenciaId: orderRef.id,
        referenciaCodigo: logConsecutivo,
        config,
        fecha: nowIso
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
    adjustMethod === 'Crédito'
      ? 0
      : adjustMethod === 'Mixto'
        ? Math.max(0, Math.round(Number(adjustCashAmount) || 0)) +
          Math.max(0, Math.round(Number(adjustTransferAmount) || 0)) +
          Math.max(0, Math.round(Number(adjustDatafonoAmount) || 0))
        : Math.max(0, Math.round(Number(adjustCollectedAmount) || 0));
  const adjustParsedTransfer =
    adjustMethod === 'Transferencia'
      ? Math.max(0, Math.round(Number(adjustCollectedAmount) || 0))
      : adjustMethod === 'Mixto'
        ? Math.max(0, Math.round(Number(adjustTransferAmount) || 0))
        : 0;
  const adjustShortfall = Math.max(0, adjustBaseTotalACobrar - adjustParsedCollected);
  const adjustSurplus = Math.max(0, adjustParsedCollected - adjustBaseTotalACobrar);

  const guidedCashAmount = useCashPay ? Math.max(0, Math.round(Number(cashReceivedInput) || 0)) : 0;
  const guidedTransferAmount = useTransferPay
    ? Math.max(0, Math.round(Number(transferReceivedInput) || 0))
    : 0;
  const guidedDatafonoAmount = useDatafonoPay
    ? Math.max(0, Math.round(Number(datafonoReceivedInput) || 0))
    : 0;
  const guidedCreditAmount = useCreditPay
    ? Math.max(0, Math.round(Number(creditPlannedInput) || 0))
    : 0;
  const guidedTotalReceived = guidedCashAmount + guidedTransferAmount + guidedDatafonoAmount;
  const guidedAmountDiff = guidedTotalReceived - guidedExpected.valorEsperado;
  const guidedFlow = getOrderFlow(guidedOrder);
  const guidedBlocking = guidedOrder ? getOrderBlockingInfo(guidedOrder) : null;
  const guidedMapsRouteUrl =
    guidedOrder && guidedFlow.canViewLocation && !guidedBlocking
      ? buildMapsRouteFromOriginUrl(
          guidedOrder.ubicacionUrl,
          guidedOrder.clienteDireccion,
          routeOriginCoords || shiftControls?.getCachedCoords?.() || null
        )
      : null;
  const guidedWhatsappUrl = guidedOrder
    ? buildClientWhatsAppChatUrl(guidedOrder.clienteTelefono, COURIER_WHATSAPP_MESSAGE)
    : null;
  const guidedIsPrepaidSingleStep = Boolean(
    guidedOrder &&
      (guidedInstruction.type === 'SOLO_ENTREGAR' || guidedInstruction.type === 'CREDITO') &&
      guidedExpected.valorEsperado === 0
  );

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
          {isDom && (
            <button
              type="button"
              onClick={() => setNavPickerState({ order: null, originCoords: null })}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0f1229] hover:bg-[#161a38] border border-cyan-500/35 rounded-xl text-xs font-bold text-cyan-200 transition"
            >
              <Navigation className="w-3.5 h-3.5 text-cyan-400" />
              App GPS: {preferredNavApp ? getNavigationAppLabel(preferredNavApp) : 'Preguntar'}
            </button>
          )}
          {!isDom && (
            <>
              <button
                type="button"
                onClick={() => setBulkImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 rounded-xl text-xs font-bold text-emerald-200 whitespace-nowrap transition"
              >
                <FileSpreadsheet className="w-4 h-4" /> Carga Masiva
              </button>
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
            </>
          )}

          <div className="flex gap-1 bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-semibold overflow-x-auto">
            {isDom
              ? [
                  { id: 'ACTIVOS', label: `Activos (${domCounts.activos})` },
                  { id: 'Pendiente', label: `Pendiente (${domCounts.pendiente})` },
                  { id: 'En Ruta', label: `En Ruta (${domCounts.enRuta})` },
                  { id: 'Entregado', label: `Entregados (${domCounts.entregado})` }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterStatus(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap ${
                      filterStatus === tab.id ? 'bg-purple-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))
              : ['ALL', 'Pendiente', 'En Ruta', 'Entregado', 'Anulado'].map((st) => (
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
                {(activeShift || shiftControls?.isTrackingGps) && renderGpsStatusBadge()}
              </div>
              {activeShift ? (
                <p className="text-xs text-slate-300">
                  En curso: <strong className="text-white">{SHIFT_TYPES[activeShift.tipoTurno]?.label}</strong> ·{' '}
                  Base <strong className="text-orange-300">{formatCOP(activeShift.valorTurno)}</strong> ·{' '}
                  Inicio {formatDateTime(activeShift.inicioAt)}
                </p>
              ) : (
                <p className="text-xs text-slate-400">
                  {shiftControls?.isTrackingGps
                    ? 'GPS en vivo activo desde inicio de sesión (visible en panel GPS para turno o domi extra). Inicia tu turno solo si deseas registrar jornada con base.'
                    : 'Inicia sesión con permisos de ubicación para mantener el seguimiento GPS en tiempo real.'}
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
              <button
                type="button"
                onClick={() => setEarningsModalOpen(true)}
                className="w-full text-left bg-[#0f1229] hover:bg-[#141836] p-5 rounded-2xl border border-purple-500/30 hover:border-emerald-400/50 transition flex items-center justify-between gap-3 group"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-purple-300 text-xs uppercase font-bold tracking-wider">
                      Acumulado Pendiente por Liquidar
                    </p>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Ver detalle de pago
                    </span>
                  </div>
                  <p className="text-3xl font-black text-emerald-400 mt-1">
                    {formatCOP(courierSettlementPreview.totalPagar)}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Turnos: {formatCOP(courierSettlementPreview.totalTurnos)} · Domis turno:{' '}
                    {formatCOP(courierSettlementPreview.totalDomiciliosRegulares)} ·{' '}
                    <span className="text-amber-300 font-semibold">
                      Domis Extra: {formatCOP(courierSettlementPreview.totalDomisExtra)}
                    </span>
                  </p>
                </div>
                <div className="shrink-0 w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 group-hover:translate-x-0.5 transition">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleOrders.length === 0 ? (
          <div className="md:col-span-2 bg-[#0f1229] p-10 rounded-2xl border border-purple-500/20 text-center text-slate-500">
            {isDom
              ? filterStatus === 'Entregado'
                ? 'Aún no tienes entregas completadas.'
                : 'No tienes entregas activas asignadas en este momento.'
              : 'No hay entregas en esta vista.'}
          </div>
        ) : (
          visibleOrders.map((o) => {
            const pendingAmount = Math.max(0, Number(o.saldoPendiente) || 0);
            const isBusy = busyOrderId === o.id;
            const mapsUrl = buildMapsDirectionsUrl(o.ubicacionUrl, o.clienteDireccion);
            const whatsappChatUrl = buildClientWhatsAppChatUrl(
              o.clienteTelefono,
              COURIER_WHATSAPP_MESSAGE
            );
            const routeInfo = routeMap.get(o.id);
            const expectedInfo = getOrderExpectedDeliveryCollection(o);
            const deliveryInstruction = getCourierDeliveryInstruction(o);
            const isActiveOrder = isActiveDeliveryOrder(o);

            const blockingInfo = getOrderBlockingInfo(o);

            if (isDom) {
              const orderFlow = getOrderFlow(o);
              const isLockedByPrevious = Boolean(blockingInfo);
              const flowBadge = isLockedByPrevious
                ? {
                    text: `En espera · Termina ${blockingInfo.blockingOrder.consecutivo}`,
                    cls: 'bg-slate-700/60 text-slate-200 border-slate-500/40'
                  }
                : orderFlow.stage === 'RECIBIDA'
                  ? {
                      text: 'Por aceptar',
                      cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    }
                  : orderFlow.stage === 'ACEPTADA'
                    ? {
                        text: 'Saludar por WhatsApp',
                        cls: 'bg-green-500/20 text-green-200 border-green-400/40'
                      }
                    : orderFlow.stage === 'UBICACION_HABILITADA'
                      ? {
                          text: 'Ubicación lista · Iniciar ruta',
                          cls: 'bg-purple-500/20 text-purple-200 border-purple-400/40'
                        }
                      : orderFlow.stage === 'EN_RUTA'
                        ? {
                            text: 'En camino · Marcar llegada',
                            cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                          }
                        : orderFlow.stage === 'EN_UBICACION'
                          ? {
                              text: 'En ubicación · Cobrar / Entregar',
                              cls: 'bg-orange-500/20 text-orange-200 border-orange-400/40'
                            }
                          : null;

              return (
                <div
                  key={o.id}
                  className={`bg-[#0f1229] rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                    isLockedByPrevious
                      ? 'border-slate-700/60 opacity-85'
                      : o.estado === 'En Ruta'
                        ? 'border-emerald-400/50 shadow-lg shadow-emerald-950/20'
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
                        {o.esDomiExtra && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/40">
                            DOMI EXTRA
                          </span>
                        )}
                        {flowBadge && (
                          <span
                            className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${flowBadge.cls}`}
                          >
                            {flowBadge.text}
                          </span>
                        )}
                        {isActiveOrder && (() => {
                          const timer = getDeliveryPendingAlertState(o, pendingTimerNowMs);
                          if (!timer.active) return null;
                          return (
                            <span
                              title="Alerta automática cada 15 minutos hasta confirmar la entrega"
                              className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${
                                timer.severity === 'critical'
                                  ? 'bg-rose-500/25 text-rose-100 border-rose-400/60 animate-pulse'
                                  : timer.severity === 'warning'
                                    ? 'bg-amber-500/25 text-amber-100 border-amber-400/55'
                                    : 'bg-indigo-500/15 text-indigo-200 border-indigo-400/35'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              {timer.isOverdue
                                ? `${timer.elapsedMinutes} min pendiente · Alerta ${timer.milestone * 15}m`
                                : `${timer.elapsedMinutes} min · alerta en ${timer.minutesUntilNext}m`}
                            </span>
                          );
                        })()}
                      </div>
                      <StatusBadge status={o.estado} />
                    </div>

                    {isLockedByPrevious && (
                      <div className="mt-2.5 rounded-xl px-3 py-2 border border-amber-500/35 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2">
                        <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          Bloqueado hasta terminar{' '}
                          <strong className="text-white">
                            {blockingInfo.blockingOrder.consecutivo}
                          </strong>{' '}
                          ({blockingInfo.blockingOrder.clienteNombre || 'Cliente'}).
                        </span>
                      </div>
                    )}

                    {isActiveOrder && (
                      <div
                        className={`mt-2.5 rounded-xl px-3 py-2 border text-xs flex items-center justify-between gap-2 ${
                          deliveryInstruction.type === 'SOLO_ENTREGAR'
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                            : deliveryInstruction.type === 'COBRAR_EXCEDENTE' ||
                                deliveryInstruction.type === 'CONFIRMAR_PAGO'
                              ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                              : deliveryInstruction.type === 'CREDITO'
                                ? 'bg-purple-500/20 border-purple-400/50 text-purple-100'
                                : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-100'
                        }`}
                      >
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
                    )}

                    <h4 className="font-bold text-white text-base mt-2.5">{o.clienteNombre}</h4>
                    {!isLockedByPrevious && orderFlow.canViewLocation ? (
                      o.clienteDireccion && (
                        <p className="text-xs text-slate-300 flex items-center gap-1.5 mt-1">
                          <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                          <span>{o.clienteDireccion}</span>
                        </p>
                      )
                    ) : isActiveOrder ? (
                      <p className="text-xs text-amber-300/90 flex items-center gap-1.5 mt-1">
                        <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>
                          {isLockedByPrevious
                            ? `Disponible al finalizar ${blockingInfo.blockingOrder.consecutivo}`
                            : orderFlow.isAccepted
                              ? 'Ubicación bloqueada · Envía el saludo por WhatsApp para verla'
                              : 'Ubicación oculta · Acepta la orden y saluda por WhatsApp para verla'}
                        </span>
                      </p>
                    ) : null}
                    <p className="text-xs text-slate-400 mt-1.5">
                      {formatDateTime(o.fecha)}
                      {Number(o.domicilioCosto) > 0 && (
                        <span className="text-emerald-300 font-semibold">
                          {' '}
                          · Tu domicilio: {formatCOP(o.domicilioCosto)}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="border-t border-purple-500/15 pt-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] text-slate-400 font-semibold">
                        {o.estado === 'Entregado'
                          ? `Recibido (${o.medioRecibidoEntrega || o.medioPago})`
                          : expectedInfo.valorEsperado > 0
                            ? `Por cobrar (${expectedInfo.medioEsperado})`
                            : 'Sin cobro en entrega'}
                      </p>
                      <p className="font-black text-white text-lg">
                        {o.estado === 'Entregado'
                          ? formatCOP(o.valorRecibidoEntrega ?? expectedInfo.valorEsperado)
                          : formatCOP(expectedInfo.valorEsperado)}
                      </p>
                    </div>
                    {isLockedByPrevious ? (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 bg-[#161a38] border border-slate-600/40 text-slate-400 cursor-not-allowed">
                          <Lock className="w-3.5 h-3.5" /> Bloqueado
                        </span>
                        <button
                          type="button"
                          onClick={() => openGuidedOrderModal(blockingInfo.blockingOrder)}
                          className="px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 bg-purple-600/30 hover:bg-purple-600/45 border border-purple-400/40 text-purple-100 transition"
                        >
                          Ir a {blockingInfo.blockingOrder.consecutivo}
                        </button>
                      </div>
                    ) : o.estado === 'Pendiente' && !orderFlow.isAccepted ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCourierAcceptOrder(o, { openModal: true })}
                        className="px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg transition bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Aceptar Orden
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openGuidedOrderModal(o)}
                        className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg transition ${
                          isActiveOrder
                            ? o.estado === 'En Ruta'
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : orderFlow.hasSentWhatsapp
                                ? 'bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white'
                                : 'bg-green-600 hover:bg-green-500 text-white'
                            : 'bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-purple-200'
                        }`}
                      >
                        <Eye className="w-4 h-4" /> Ver Orden
                      </button>
                    )}
                  </div>
                </div>
              );
            }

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
                      {o.esDomiExtra && (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          DOMI EXTRA
                        </span>
                      )}
                      {o.tipoEntrega === 'DELIVERY_APP' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          App · {o.deliveryAppPago === 'DESPACHO' ? 'Paga Despacho' : 'Paga Cliente'}
                        </span>
                      )}
                      {o.tipoEntrega === 'RETIRO_BODEGA' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 border border-purple-400/35">
                          Retiro en Bodega
                        </span>
                      )}
                      {isActiveOrder &&
                        !o.tieneSoportePago &&
                        (o.medioPago === 'Transferencia' || Number(o.montoPagadoTransferencia) > 0) && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-400/45">
                            Falta soporte de pago
                          </span>
                        )}
                      {isActiveOrder && deliveryInstruction.type === 'CONFIRMAR_PAGO' && (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-400/50">
                          Pago por confirmar
                        </span>
                      )}
                      {isActiveOrder && (() => {
                        const timer = getDeliveryPendingAlertState(o, pendingTimerNowMs);
                        if (!timer.active) return null;
                        return (
                          <span
                            title="Alerta automática cada 15 minutos hasta confirmar la entrega"
                            className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${
                              timer.severity === 'critical'
                                ? 'bg-rose-500/25 text-rose-100 border-rose-400/60 animate-pulse'
                                : timer.severity === 'warning'
                                  ? 'bg-amber-500/25 text-amber-100 border-amber-400/55'
                                  : 'bg-indigo-500/15 text-indigo-200 border-indigo-400/35'
                            }`}
                          >
                            <Clock className="w-3 h-3 shrink-0" />
                            {timer.isOverdue
                              ? `${timer.elapsedMinutes} min pendiente · Alerta ${timer.milestone * 15}m`
                              : `${timer.elapsedMinutes} min · alerta en ${timer.minutesUntilNext}m`}
                          </span>
                        );
                      })()}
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
                          : deliveryInstruction.type === 'COBRAR_EXCEDENTE' ||
                              deliveryInstruction.type === 'CONFIRMAR_PAGO'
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
                      <button
                        type="button"
                        onClick={() => openOrderNavigation(o)}
                        className="text-xs font-bold text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" /> Abrir ruta
                        {preferredNavApp ? ` (${getNavigationAppLabel(preferredNavApp)})` : ''}{' '}
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                    {o.tieneSoportePago && (() => {
                      const count = getOrderProofIds(o).length;
                      return (
                        <button
                          type="button"
                          onClick={() => setProofViewOrder(o)}
                          className="text-xs font-bold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-1 rounded-lg"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />{' '}
                          {count > 1 ? `Ver Soportes (${count})` : 'Ver Soporte'}
                        </button>
                      );
                    })()}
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
                      {(Number(o.novedadEntrega.montoEfectivoRecibido) > 0 ||
                        Number(o.novedadEntrega.montoTransferenciaRecibida) > 0) && (
                        <p className="text-[11px] opacity-90">
                          Desglose: Efectivo {formatCOP(o.novedadEntrega.montoEfectivoRecibido || 0)} ·
                          Transferencia {formatCOP(o.novedadEntrega.montoTransferenciaRecibida || 0)}
                        </p>
                      )}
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
                          {o.tieneSoportePago ? 'Agregar Soportes' : 'Cargar Soporte'}
                        </button>
                      )}
                    {o.estado === 'Pendiente' &&
                      o.tipoEntrega !== 'RETIRO_BODEGA' &&
                      canOrderBeConfirmedByOperator(o) && (
                      <button
                        type="button"
                        disabled={isBusy || Boolean(blockingInfo)}
                        title={blockingInfo ? blockingInfo.message : undefined}
                        onClick={() => updateOrderStatus(o, 'En Ruta')}
                        className={`px-3 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1 ${
                          blockingInfo
                            ? 'bg-[#161a38] border border-slate-600/40 text-slate-400 cursor-not-allowed'
                            : 'bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white'
                        }`}
                      >
                        {blockingInfo && <Lock className="w-3.5 h-3.5" />}
                        {isBusy
                          ? 'Actualizando...'
                          : blockingInfo
                            ? `Esperando ${blockingInfo.blockingOrder.consecutivo}`
                            : 'Iniciar Ruta'}
                      </button>
                    )}
                    {((isAdmin || isDesp) &&
                      (o.estado === 'En Ruta' ||
                        (o.estado === 'Pendiente' &&
                          Boolean(o.ordenAceptadaAt || o.saludoWhatsappAt || o.llegadaClienteAt)))) ||
                    (isAdmin && o.estado === 'Entregado') ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateOrderStatus(o, 'Pendiente')}
                        title={
                          o.estado === 'Entregado'
                            ? 'Devolver entrega confirmada a estado Pendiente'
                            : o.estado === 'En Ruta'
                              ? 'Devolver a Pendiente y reiniciar el progreso de entrega'
                              : 'Reiniciar progreso de aceptación/saludo del domiciliario'
                        }
                        className="px-3 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 disabled:opacity-50 text-amber-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />{' '}
                        {o.estado === 'Entregado'
                          ? 'Devolver a Pendiente'
                          : o.estado === 'En Ruta'
                            ? 'Pendiente'
                            : 'Reiniciar'}
                      </button>
                    ) : null}
                    {(((isAdmin || isDesp) && isActiveOrder) ||
                      (isAdmin && o.estado === 'Entregado')) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openReassignModal(o)}
                        title="Reasignar domiciliario, modalidad o posición de prioridad de entrega"
                        className="px-3 py-2 bg-sky-600/20 hover:bg-sky-600/30 border border-sky-400/40 disabled:opacity-50 text-sky-200 text-xs font-bold rounded-xl inline-flex items-center gap-1"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" /> Reasignar
                      </button>
                    )}
                    {canOrderBeConfirmedByOperator(o) &&
                      (o.estado === 'Pendiente' || o.estado === 'En Ruta') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openDeliverModal(o)}
                          className={`px-3 py-2 disabled:opacity-50 text-white text-xs font-bold rounded-xl ${
                            deliveryInstruction.type === 'CONFIRMAR_PAGO'
                              ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-extrabold'
                              : 'bg-emerald-600 hover:bg-emerald-500'
                          }`}
                        >
                          {deliveryInstruction.type === 'CONFIRMAR_PAGO'
                            ? 'Cobrar / Confirmar Entrega'
                            : 'Confirmar Entrega'}
                        </button>
                      )}
                    {((canEditUndeliveredOrder && isActiveOrder) ||
                      (isAdmin && o.estado === 'Entregado')) && (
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
                COURIER_WHATSAPP_MESSAGE
              );
              if (!modalMapsUrl && !modalWhatsappUrl) return null;
              return (
                <div className="flex flex-wrap items-center gap-2">
                  {modalMapsUrl && (
                    <button
                      type="button"
                      onClick={() => openOrderNavigation(deliverModalOrder)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-lg"
                    >
                      <Navigation className="w-3.5 h-3.5" /> Abrir ruta
                      {preferredNavApp ? ` (${getNavigationAppLabel(preferredNavApp)})` : ''}{' '}
                      <ExternalLink className="w-3 h-3" />
                    </button>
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

            {deliverInstruction.type === 'CONFIRMAR_PAGO' ? (
              <div className="bg-amber-500/15 border border-amber-400/50 rounded-xl p-3 text-xs text-amber-100 space-y-1">
                <p className="font-extrabold text-amber-200 flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 shrink-0" /> Forma de pago por confirmar
                </p>
                <p>
                  Escoge el medio de pago (o <strong>Mixto</strong> para combinar varios) e indica el valor exacto pagado por cada uno para confirmar el cobro y la entrega.
                </p>
              </div>
            ) : (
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
                  <AlertTriangle className="w-4 h-4 shrink-0" /> Cambiar forma de pago / valor
                </button>
              </div>
            )}

            {(confirmMode === 'NOVEDAD' || deliverInstruction.type === 'CONFIRMAR_PAGO') && (
              <div className="bg-[#161a38]/80 border border-orange-500/30 rounded-xl p-3 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1.5">
                    {deliverInstruction.type === 'CONFIRMAR_PAGO'
                      ? 'Selecciona la forma de pago recibida'
                      : 'Medio de pago realmente recibido'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {['Efectivo', 'Transferencia', 'Datáfono', 'Crédito', 'Mixto'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setDeliveryPaymentMethod(m);
                          if (m === 'Crédito') {
                            setReceivedAmount('0');
                          } else if (m !== 'Mixto' && Number(receivedAmount) === 0 && deliverExpected.valorEsperado > 0) {
                            setReceivedAmount(String(deliverExpected.valorEsperado));
                          }
                        }}
                        className={`py-2 px-1.5 rounded-xl text-xs font-bold border ${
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

                {deliveryPaymentMethod === 'Mixto' ? (
                  <MixtoPaymentSelector
                    totalTarget={deliverExpected.valorEsperado}
                    split={deliverMixtoSplit}
                    onChange={setDeliverMixtoSplit}
                    hasClient={Boolean(deliverModalOrder.clienteId)}
                    creditHint={
                      deliverInstruction.type === 'CONFIRMAR_PAGO' && !isDom && deliverModalOrder.clienteId
                        ? 'El monto en Crédito se cargará directamente a la cuenta por cobrar (CxC) del cliente.'
                        : 'El monto marcado a Crédito se notificará a bodega/admin para cuadrar la cartera del cliente.'
                    }
                  />
                ) : (
                  deliveryPaymentMethod !== 'Crédito' && (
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
                  )
                )}

                {Number.isFinite(deliverEffectiveAmount) &&
                  deliverEffectiveAmount > deliverExpected.valorEsperado &&
                  deliverEffectiveMethod !== 'Crédito' && (() => {
                    const excessVal = deliverEffectiveAmount - deliverExpected.valorEsperado;
                    const canApplyToClient =
                      deliverModalOrder.clienteId &&
                      (deliverExpected.valorEsperado === 0 ||
                        deliverExpected.medioEsperado === 'Por Confirmar' ||
                        deliverEffectiveMethod === deliverExpected.medioEsperado ||
                        Number(deliverModalOrder.saldoPendiente) > 0);
                    const matchedClient =
                      !isDom && deliverModalOrder.clienteId
                        ? clients.find((c) => c.id === deliverModalOrder.clienteId) || null
                        : null;
                    const orderPendingReduction = Math.min(
                      Math.max(0, Math.round(Number(deliverModalOrder.saldoPendiente) || 0)),
                      Math.max(0, Math.round(Number(deliverExpected.valorEsperado) || 0))
                    );
                    const estRemainingCxC = matchedClient
                      ? Math.max(
                          0,
                          Math.round(Number(matchedClient.saldoCxC) || 0) - orderPendingReduction
                        )
                      : 0;
                    const estAlloc = matchedClient
                      ? allocateClientPaymentWithCreditPriority({
                          paymentAmount: excessVal,
                          currentCxC: estRemainingCxC,
                          currentSaldoAFavor: Math.max(
                            0,
                            Math.round(Number(matchedClient.saldoAFavor) || 0)
                          ),
                          applyExistingFavorFirst: true
                        })
                      : null;

                    return (
                      <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-lg p-2.5 text-xs text-emerald-200">
                        Excedente de <strong>{formatCOP(excessVal)}</strong>:{' '}
                        {!canApplyToClient
                          ? 'se reportará al despachador/administrador para aplicarlo correctamente al pedido.'
                          : isDom
                            ? 'se registrará para validación en bodega (si el cliente tiene créditos pendientes se abonará primero a su deuda antes de dejar saldo a favor).'
                            : estAlloc && estAlloc.paymentAppliedToCxC > 0
                              ? estAlloc.surplusToFavor > 0
                                ? `se abonarán ${formatCOP(estAlloc.paymentAppliedToCxC)} directamente a sus créditos pendientes (queda en $0) y solo el sobrante de ${formatCOP(estAlloc.surplusToFavor)} pasará a Saldo a Favor.`
                                : `se abonará completo (${formatCOP(estAlloc.paymentAppliedToCxC)}) directamente a sus créditos pendientes (CxC).`
                              : 'el cliente tiene créditos al día ($0), por lo que pasará a Saldo a Favor para una futura compra.'}
                      </div>
                    );
                  })()}

                {Number.isFinite(deliverEffectiveAmount) &&
                  deliverInstruction.type !== 'CONFIRMAR_PAGO' &&
                  (deliverEffectiveAmount < deliverExpected.valorEsperado ||
                    (deliverExpected.valorEsperado > 0 &&
                      deliverEffectiveMethod !== deliverExpected.medioEsperado)) && (
                    <div className="bg-amber-500/15 border border-amber-500/30 rounded-lg p-2.5 text-xs text-amber-200">
                      Esta diferencia se notificará automáticamente al despachador y administrador para ajustar el pedido.
                    </div>
                  )}
              </div>
            )}

            {(deliverEffectiveTransfer > 0 ||
              deliverRequiresProof ||
              deliverEffectiveMethod === 'Transferencia' ||
              Number(deliverModalOrder.montoPagadoTransferencia) > 0 ||
              deliverModalOrder.tieneSoportePago) && (
              <div className="space-y-2">
                <MultiPaymentProofPicker
                  proofUrls={proofDataUrls}
                  onChange={setProofDataUrls}
                  compressing={compressingProof}
                  onCompressingChange={setCompressingProof}
                  existingCount={getOrderProofIds(deliverModalOrder).length}
                  required={deliverRequiresProof}
                  label="Soportes fotográficos de transferencia (1 o más)"
                  helperText={
                    deliverInstruction.type === 'COBRAR_EXCEDENTE' && deliverEffectiveTransfer > 0
                      ? `Adjunta el soporte del excedente cobrado por transferencia (${formatCOP(deliverEffectiveTransfer)}).`
                      : deliverRequiresProof && proofDataUrls.length === 0
                        ? 'Obligatorio: adjunta al menos un soporte de transferencia para poder confirmar la entrega.'
                        : ''
                  }
                  showToast={showToast}
                />
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <NotebookPen className="w-3.5 h-3.5 text-purple-300" />
                Bloc de notas / Novedades{' '}
                {confirmMode === 'NOVEDAD' &&
                deliverInstruction.type !== 'CONFIRMAR_PAGO' &&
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
              disabled={
                saving ||
                compressingProof ||
                (deliverRequiresProof && proofDataUrls.length === 0)
              }
              onClick={handleConfirmDeliveryWithPayment}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl"
            >
              {saving
                ? 'Confirmando...'
                : deliverRequiresProof && proofDataUrls.length === 0
                  ? 'Adjunta soporte de transferencia para confirmar'
                  : 'Marcar como Entregado'}
            </button>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!supportModalOrder}
        onClose={() => !saving && setSupportModalOrder(null)}
        title={`Cargar Soportes desde Bodega · ${supportModalOrder?.consecutivo || ''}`}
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
              {supportModalOrder.tipoEntrega === 'RETIRO_BODEGA'
                ? 'Al guardar el soporte, el retiro en bodega quedará listo para confirmar su entrega.'
                : Number(supportModalOrder.saldoPendiente) > 0
                  ? `Al cargar este soporte parcial, al domiciliario le aparecerá el aviso: "COBRAR EXCEDENTE" (${formatCOP(supportModalOrder.saldoPendiente)}).`
                  : 'Al cargar este soporte total, el pedido pasará a Transferencia y al domiciliario le aparecerá el aviso: "SOLO ENTREGAR" ($0 por cobrar).'}
            </div>

            <MultiPaymentProofPicker
              proofUrls={supportProofDataUrls}
              onChange={setSupportProofDataUrls}
              compressing={compressingSupportProof}
              onCompressingChange={setCompressingSupportProof}
              existingCount={getOrderProofIds(supportModalOrder).length}
              required
              label="Fotografías de soporte de transferencia (1 o más)"
              showToast={showToast}
            />

            <button
              type="submit"
              disabled={saving || compressingSupportProof || supportProofDataUrls.length === 0}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-emerald-600 hover:from-purple-500 hover:to-emerald-500 disabled:opacity-40 text-white font-bold rounded-xl"
            >
              {saving
                ? 'Guardando soporte(s)...'
                : supportModalOrder.tipoEntrega === 'RETIRO_BODEGA'
                  ? `Guardar ${supportProofDataUrls.length > 1 ? `${supportProofDataUrls.length} Soportes` : 'Soporte'}`
                  : `Guardar ${supportProofDataUrls.length > 1 ? `${supportProofDataUrls.length} Soportes` : 'Soporte'} y Notificar al Domiciliario`}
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
                {(Number(adjustModalOrder.novedadEntrega.montoEfectivoRecibido) > 0 ||
                  Number(adjustModalOrder.novedadEntrega.montoTransferenciaRecibida) > 0) && (
                  <p className="text-[11px] text-amber-200">
                    Efectivo: {formatCOP(adjustModalOrder.novedadEntrega.montoEfectivoRecibido || 0)} ·
                    Transferencia: {formatCOP(adjustModalOrder.novedadEntrega.montoTransferenciaRecibida || 0)}
                  </p>
                )}
                {adjustModalOrder.novedadEntrega.nota && (
                  <p>Nota: {adjustModalOrder.novedadEntrega.nota}</p>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Cliente vinculado al pedido
              </label>
              <ClientAutocomplete
                clients={clients}
                selectedClientId={adjustClientId}
                onSelect={setAdjustClientId}
                emptyLabel="Cliente Mostrador (sin cuenta CxC / Saldo a favor)"
                placeholder="Escribe letras del nombre o teléfono..."
                showBalances
                showSpecialBadge={false}
                compact
              />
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
                    if (next === 'Crédito') {
                      setAdjustCollectedAmount('0');
                      setAdjustCashAmount('0');
                      setAdjustTransferAmount('0');
                      setAdjustDatafonoAmount('0');
                    } else if (next === 'Mixto') {
                      const prevVal = Math.max(0, Math.round(Number(adjustCollectedAmount) || 0));
                      if (
                        Math.round(Number(adjustCashAmount) || 0) === 0 &&
                        Math.round(Number(adjustTransferAmount) || 0) === 0 &&
                        Math.round(Number(adjustDatafonoAmount) || 0) === 0 &&
                        prevVal > 0
                      ) {
                        setAdjustCashAmount(String(prevVal));
                        setAdjustTransferAmount('0');
                        setAdjustDatafonoAmount('0');
                      }
                    }
                  }}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Datáfono">Datáfono</option>
                  <option value="Mixto">Mixto (Efectivo / Transf. / Datáfono / Crédito)</option>
                  <option value="Crédito">Crédito</option>
                </select>
              </div>
              {adjustMethod !== 'Mixto' ? (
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
              ) : (
                <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-2.5 text-xs flex flex-col justify-center">
                  <span className="text-slate-400">Total pagado (sin crédito)</span>
                  <span className="font-black text-emerald-400 text-sm">
                    {formatCOP(adjustParsedCollected)}
                  </span>
                </div>
              )}
            </div>

            {adjustMethod === 'Mixto' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-emerald-300 block mb-1">
                    Efectivo recibido ($)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={adjustCashAmount}
                    onChange={(e) => setAdjustCashAmount(e.target.value)}
                    className="w-full p-2.5 bg-[#161a38] border border-emerald-500/30 rounded-xl text-xs font-bold text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-cyan-300 block mb-1">
                    Transferencia recibida ($)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={adjustTransferAmount}
                    onChange={(e) => setAdjustTransferAmount(e.target.value)}
                    className="w-full p-2.5 bg-[#161a38] border border-cyan-500/30 rounded-xl text-xs font-bold text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-purple-300 block mb-1">
                    Datáfono recibido ($)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={adjustDatafonoAmount}
                    onChange={(e) => setAdjustDatafonoAmount(e.target.value)}
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/30 rounded-xl text-xs font-bold text-white"
                  />
                </div>
                <div className="bg-[#161a38] border border-amber-500/30 rounded-xl p-2.5 flex flex-col justify-center">
                  <span className="text-[11px] font-semibold text-amber-300">
                    Crédito / Saldo faltante ($)
                  </span>
                  <span className="text-sm font-black text-amber-200 tabular-nums">
                    {formatCOP(adjustShortfall)}
                  </span>
                </div>
              </div>
            )}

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

            {adjustParsedTransfer > 0 && (
              <MultiPaymentProofPicker
                proofUrls={adjustProofDataUrls}
                onChange={setAdjustProofDataUrls}
                compressing={compressingAdjustProof}
                onCompressingChange={setCompressingAdjustProof}
                existingCount={getOrderProofIds(adjustModalOrder).length}
                required={false}
                label="Soportes fotográficos de transferencia (1 o más)"
                showToast={showToast}
              />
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
                <ClientAutocomplete
                  clients={clients}
                  selectedClientId={annulledForm.clienteId}
                  onSelect={(nextId) => {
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
                  emptyLabel="Cliente Mostrador / Manual"
                  placeholder="Escribe letras del nombre o teléfono..."
                  compact
                />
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

      {isDom && courierSettlementPreview && (
        <Modal
          isOpen={earningsModalOpen}
          onClose={() => setEarningsModalOpen(false)}
          title="Detalle de Pago Pendiente por Liquidar"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3">
                <p className="text-[11px] uppercase font-bold text-purple-300">
                  Liquidación Semanal (Turnos + Domis)
                </p>
                <p className="text-xl font-black text-emerald-400 mt-0.5">
                  {formatCOP(courierSettlementPreview.totalPagarSemana)}
                </p>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3">
                <p className="text-[11px] uppercase font-bold text-amber-300">
                  Domis Extra (Pago del día aparte)
                </p>
                <p className="text-xl font-black text-amber-300 mt-0.5">
                  {formatCOP(courierSettlementPreview.totalPagarDomisExtra)}
                </p>
              </div>
            </div>

            <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between border-b border-purple-500/15 pb-2">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-purple-300" /> Turnos por liquidar (
                  {(courierSettlementPreview.unsettledShifts || []).length})
                </span>
                <span className="font-black text-purple-200">
                  {formatCOP(courierSettlementPreview.totalTurnos)}
                </span>
              </div>
              {(courierSettlementPreview.unsettledShifts || []).length === 0 ? (
                <p className="text-slate-500 italic">No tienes turnos pendientes por liquidar.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {(courierSettlementPreview.unsettledShifts || []).map((sh) => (
                    <div
                      key={sh.id}
                      className="flex items-center justify-between gap-2 bg-[#0f1229] border border-purple-500/15 rounded-lg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white capitalize">
                          {formatShiftDateWithWeekday(sh).label}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {SHIFT_TYPES[sh.tipoTurno]?.label || sh.tipoTurno}
                          {sh.estado === 'ACTIVO' ? ' · En curso' : ''}
                        </p>
                      </div>
                      <span className="font-extrabold text-emerald-300 shrink-0">
                        {formatCOP(sh.valorTurno)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between border-b border-purple-500/15 pb-2">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-orange-400" /> Domicilios de turno · Semanal (
                  {courierSettlementPreview.payableRegularOrders.length})
                </span>
                <span className="font-black text-orange-300">
                  {formatCOP(courierSettlementPreview.totalDomiciliosRegulares)}
                </span>
              </div>
              {courierSettlementPreview.payableRegularOrders.length === 0 ? (
                <p className="text-slate-500 italic">
                  No tienes domicilios de turno pendientes por liquidar.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {courierSettlementPreview.payableRegularOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex items-center justify-between gap-2 bg-[#0f1229] border border-purple-500/15 rounded-lg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{ord.clienteNombre}</p>
                        <p className="text-[11px] text-slate-400">
                          {ord.consecutivo} · {ord.estado}
                        </p>
                      </div>
                      <span className="font-extrabold text-orange-300 shrink-0">
                        {formatCOP(ord.domicilioCosto)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
                <span className="font-bold text-amber-200 flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-300" /> Domis Extra · Pago diario aparte (
                  {courierSettlementPreview.payableExtraOrders.length})
                </span>
                <span className="font-black text-amber-300">
                  {formatCOP(courierSettlementPreview.totalDomisExtra)}
                </span>
              </div>
              {courierSettlementPreview.payableExtraOrders.length === 0 ? (
                <p className="text-amber-200/60 italic">
                  No tienes Domis Extra pendientes por liquidar hoy.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {courierSettlementPreview.payableExtraOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex items-center justify-between gap-2 bg-[#0f1229] border border-amber-500/25 rounded-lg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{ord.clienteNombre}</p>
                        <p className="text-[11px] text-amber-200/80">
                          {ord.consecutivo} · {ord.estado}
                        </p>
                      </div>
                      <span className="font-extrabold text-amber-300 shrink-0">
                        {formatCOP(ord.domicilioCosto)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between bg-[#0b0d21] border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
              <span className="font-bold text-slate-300 uppercase">Total General Acumulado</span>
              <span className="text-lg font-black text-emerald-400">
                {formatCOP(courierSettlementPreview.totalPagar)}
              </span>
            </div>
          </div>
        </Modal>
      )}

      {isDom && (
        <Modal
          isOpen={!!guidedOrder}
          onClose={() => !saving && busyOrderId !== guidedOrder?.id && setGuidedOrderId(null)}
          title={`Orden ${guidedOrder?.consecutivo || ''}`}
        >
          {guidedOrder && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={guidedOrder.estado} />
                  {guidedOrder.esDomiExtra && (
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/40">
                      DOMI EXTRA
                    </span>
                  )}
                  {Number(guidedOrder.domicilioCosto) > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Domi: {formatCOP(guidedOrder.domicilioCosto)}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400">
                  {formatDateTime(guidedOrder.fecha)}
                </span>
              </div>

              {(guidedOrder.estado === 'Pendiente' || guidedOrder.estado === 'En Ruta') && (
                <div className="grid grid-cols-5 gap-1 text-[10px] font-bold">
                  <div
                    className={`rounded-lg px-1.5 py-1.5 border text-center leading-tight ${
                      !guidedFlow.isAccepted
                        ? 'bg-amber-500/25 border-amber-400 text-white'
                        : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    }`}
                  >
                    1. Aceptar
                  </div>
                  <div
                    className={`rounded-lg px-1.5 py-1.5 border text-center leading-tight ${
                      guidedFlow.isAccepted && !guidedFlow.hasSentWhatsapp
                        ? 'bg-green-600/30 border-green-400 text-white'
                        : guidedFlow.hasSentWhatsapp
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-[#161a38] border-purple-500/20 text-slate-500'
                    }`}
                  >
                    2. Saludo
                  </div>
                  <div
                    className={`rounded-lg px-1.5 py-1.5 border text-center leading-tight ${
                      guidedFlow.hasSentWhatsapp && guidedOrder.estado === 'Pendiente'
                        ? 'bg-purple-600/30 border-purple-400 text-white'
                        : guidedFlow.isInRoute
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-[#161a38] border-purple-500/20 text-slate-500'
                    }`}
                  >
                    3. Ruta
                  </div>
                  <div
                    className={`rounded-lg px-1.5 py-1.5 border text-center leading-tight ${
                      guidedFlow.isInRoute && !guidedFlow.hasArrived
                        ? 'bg-cyan-600/30 border-cyan-400 text-white'
                        : guidedFlow.hasArrived
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-[#161a38] border-purple-500/20 text-slate-500'
                    }`}
                  >
                    4. Llegada
                  </div>
                  <div
                    className={`rounded-lg px-1.5 py-1.5 border text-center leading-tight ${
                      guidedFlow.isInRoute && guidedFlow.hasArrived
                        ? cobrarValidated
                          ? 'bg-emerald-600/30 border-emerald-400 text-white'
                          : 'bg-orange-500/25 border-orange-400 text-white'
                        : 'bg-[#161a38] border-purple-500/20 text-slate-500'
                    }`}
                  >
                    {guidedIsPrepaidSingleStep ? '5. Entregar' : '5. Cobro'}
                  </div>
                </div>
              )}

              <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-2">
                <div>
                  <p className="text-sm font-extrabold text-white">{guidedOrder.clienteNombre}</p>
                  {!guidedBlocking && guidedFlow.canViewLocation ? (
                    <div className="mt-1.5 space-y-1">
                      {guidedOrder.clienteDireccion ? (
                        <p className="text-slate-200 flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
                          <span>{guidedOrder.clienteDireccion}</span>
                        </p>
                      ) : (
                        <p className="text-slate-400 text-[11px]">
                          Sin dirección escrita registrada (usa el botón de Google Maps si aplica).
                        </p>
                      )}
                      {guidedOrder.estado !== 'Entregado' && (
                        <p className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Ubicación del cliente habilitada tras saludo por WhatsApp
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 text-amber-200 flex items-start gap-2">
                      <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-amber-100">
                          {guidedBlocking
                            ? 'Pedido bloqueado hasta terminar el anterior'
                            : 'Ubicación del cliente bloqueada'}
                        </p>
                        <p className="text-[11px] text-amber-200/85 mt-0.5">
                          {guidedBlocking
                            ? guidedBlocking.message
                            : guidedFlow.isAccepted
                              ? 'Envía el saludo por WhatsApp al cliente para habilitar su dirección y la ruta en Google Maps.'
                              : 'Primero acepta la orden y luego envía el saludo por WhatsApp al cliente para habilitar su ubicación.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {!guidedBlocking && (guidedFlow.isAccepted || guidedOrder.estado === 'Entregado') && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {guidedWhatsappUrl && guidedFlow.hasSentWhatsapp && (
                      <a
                        href={guidedWhatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[140px] justify-center py-2.5 px-3 rounded-xl bg-green-600/85 hover:bg-green-500 text-white font-extrabold inline-flex items-center gap-1.5 border border-green-400/40 shadow-sm"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" /> WhatsApp Cliente
                      </a>
                    )}
                    {guidedOrder.clienteTelefono && (
                      <a
                        href={`tel:${guidedOrder.clienteTelefono}`}
                        className="py-2.5 px-3 rounded-xl bg-[#0f1229] hover:bg-purple-600/20 text-purple-200 font-bold inline-flex items-center gap-1.5 border border-purple-500/30"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" /> {guidedOrder.clienteTelefono}
                      </a>
                    )}
                    {guidedOrder.tieneSoportePago && (() => {
                      const guidedProofCount = getOrderProofIds(guidedOrder).length;
                      return (
                        <button
                          type="button"
                          onClick={() => setProofViewOrder(guidedOrder)}
                          className="py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 font-bold inline-flex items-center gap-1.5 border border-cyan-500/35"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />{' '}
                          {guidedProofCount > 1 ? `Ver Soportes (${guidedProofCount})` : 'Ver Soporte'}
                        </button>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div
                className={`rounded-xl px-3.5 py-2.5 border ${
                  guidedInstruction.type === 'SOLO_ENTREGAR'
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                    : guidedInstruction.type === 'COBRAR_EXCEDENTE'
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                      : guidedInstruction.type === 'CREDITO'
                        ? 'bg-purple-500/20 border-purple-400/50 text-purple-100'
                        : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    {guidedInstruction.label}
                  </span>
                  <span className="font-black text-sm">
                    {guidedInstruction.amount > 0
                      ? formatCOP(guidedInstruction.amount)
                      : '$0'}
                  </span>
                </div>
                <p className="text-[11px] opacity-90 mt-0.5">{guidedInstruction.description}</p>
              </div>

              <div className="bg-[#161a38] rounded-xl p-2.5 space-y-1 border border-purple-500/15">
                <p className="text-[11px] font-bold text-slate-400 uppercase mb-1">
                  Productos del pedido
                </p>
                {(guidedOrder.items || []).map((it, idx) => (
                  <div key={idx} className="flex justify-between text-slate-200">
                    <span>
                      {it.cantidad}x {it.nombre}
                    </span>
                    <span className="font-semibold text-white">
                      {formatCOP(it.precioUnitario * it.cantidad)}
                    </span>
                  </div>
                ))}
              </div>

              {guidedOrder.observaciones && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-amber-100 flex items-start gap-2">
                  <MessageSquareText className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <p className="break-words">{guidedOrder.observaciones}</p>
                </div>
              )}

              {guidedOrder.estado === 'Pendiente' && guidedBlocking && (
                <div className="space-y-2.5 pt-1">
                  <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3 text-amber-100 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <p className="text-xs leading-relaxed">{guidedBlocking.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openGuidedOrderModal(guidedBlocking.blockingOrder)}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                  >
                    Ir al pedido actual ({guidedBlocking.blockingOrder.consecutivo})
                  </button>
                </div>
              )}

              {guidedOrder.estado === 'Pendiente' && !guidedBlocking && !guidedFlow.isAccepted && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[11px] text-slate-300 text-center">
                    Paso 1: acepta la orden para revisarla y escribirle el saludo al cliente por WhatsApp.
                  </p>
                  <button
                    type="button"
                    disabled={busyOrderId === guidedOrder.id}
                    onClick={() => handleCourierAcceptOrder(guidedOrder, { openModal: false })}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {busyOrderId === guidedOrder.id ? 'Aceptando orden...' : 'Aceptar Orden'}
                  </button>
                </div>
              )}

              {guidedOrder.estado === 'Pendiente' &&
                !guidedBlocking &&
                guidedFlow.isAccepted &&
                !guidedFlow.hasSentWhatsapp && (
                  <div className="space-y-2.5 pt-1">
                    <p className="text-[11px] text-slate-300 text-center">
                      Paso 2: envía el saludo por WhatsApp al cliente. Al enviarlo se habilitará su dirección y podrás iniciar la ruta en Google Maps.
                    </p>
                    {guidedWhatsappUrl ? (
                      <button
                        type="button"
                        disabled={busyOrderId === guidedOrder.id}
                        onClick={() =>
                          handleCourierWhatsappGreeting(guidedOrder, { openWhatsapp: true })
                        }
                        className="w-full py-3.5 px-4 rounded-xl bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg border border-green-400/40"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {busyOrderId === guidedOrder.id
                          ? 'Habilitando ubicación...'
                          : 'Enviar Saludo por WhatsApp'}
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] text-amber-300 text-center">
                          Este cliente no tiene un número de teléfono válido registrado para WhatsApp.
                        </p>
                        <button
                          type="button"
                          disabled={busyOrderId === guidedOrder.id}
                          onClick={() =>
                            handleCourierWhatsappGreeting(guidedOrder, { openWhatsapp: false })
                          }
                          className="w-full py-3 px-4 rounded-xl bg-green-600/80 hover:bg-green-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center justify-center gap-2 border border-green-400/40"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Confirmar contacto (sin teléfono) y habilitar ubicación
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-xl bg-[#161a38] border border-purple-500/20 text-slate-500 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed"
                    >
                      <Lock className="w-3.5 h-3.5" /> Iniciar Ruta (se habilita al enviar saludo)
                    </button>
                  </div>
                )}

              {guidedOrder.estado === 'Pendiente' && !guidedBlocking && guidedFlow.hasSentWhatsapp && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[11px] text-slate-300 text-center">
                    Paso 3: ubicación habilitada. Pulsa <strong>Iniciar Ruta</strong> para registrar tu GPS y abrir la ruta en tu app preferida.
                  </p>
                  {guidedMapsRouteUrl && (
                    <button
                      type="button"
                      onClick={() => openOrderNavigation(guidedOrder)}
                      className="w-full py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-bold inline-flex items-center justify-center gap-2"
                    >
                      <MapPin className="w-4 h-4" /> Ver ubicación
                      {preferredNavApp ? ` (${getNavigationAppLabel(preferredNavApp)})` : ''}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyOrderId === guidedOrder.id}
                    onClick={() =>
                      updateOrderStatus(guidedOrder, 'En Ruta', { openMapsOnSuccess: true })
                    }
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                  >
                    <Navigation className="w-4 h-4" />
                    {busyOrderId === guidedOrder.id
                      ? 'Registrando GPS y abriendo ruta...'
                      : preferredNavApp
                        ? `Iniciar Ruta (Abrir ${getNavigationAppLabel(preferredNavApp)})`
                        : 'Iniciar Ruta (Elegir app GPS)'}
                  </button>
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => openOrderNavigation(guidedOrder, { forcePicker: true })}
                      className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 underline"
                    >
                      {preferredNavApp
                        ? `App predeterminada: ${getNavigationAppLabel(preferredNavApp)} · Cambiar`
                        : 'Configurar app de rutas predeterminada'}
                    </button>
                  </div>
                </div>
              )}

              {guidedOrder.estado === 'En Ruta' && (
                <div className="space-y-3 pt-1">
                  {guidedMapsRouteUrl && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => openOrderNavigation(guidedOrder)}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-bold inline-flex items-center justify-center gap-2"
                      >
                        <Navigation className="w-4 h-4" /> Abrir Ruta
                        {preferredNavApp ? ` en ${getNavigationAppLabel(preferredNavApp)}` : ''}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => openOrderNavigation(guidedOrder, { forcePicker: true })}
                          className="text-[11px] font-semibold text-slate-400 hover:text-cyan-200 underline"
                        >
                          {preferredNavApp
                            ? `Usando ${getNavigationAppLabel(preferredNavApp)} · Cambiar app GPS`
                            : 'Elegir otra app o guardar predeterminada'}
                        </button>
                      </div>
                    </div>
                  )}

                  {!guidedFlow.hasArrived ? (
                    <div className="space-y-2.5 bg-cyan-500/10 border border-cyan-500/35 rounded-xl p-3">
                      <p className="text-[11px] text-cyan-100 text-center">
                        Paso 4: cuando llegues a la dirección del cliente, marca tu llegada para habilitar el cobro y la entrega del pedido.
                      </p>
                      <button
                        type="button"
                        disabled={busyOrderId === guidedOrder.id}
                        onClick={() => handleCourierMarkArrived(guidedOrder)}
                        className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                      >
                        <MapPin className="w-4 h-4" />
                        {busyOrderId === guidedOrder.id
                          ? 'Registrando llegada...'
                          : 'Llegué a la ubicación del cliente'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-emerald-200 font-bold flex items-center gap-2 text-[11px]">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Llegada registrada en la ubicación del cliente</span>
                      </div>

                      {guidedIsPrepaidSingleStep ? (
                        <div className="space-y-3 bg-emerald-500/10 border border-emerald-500/35 rounded-xl p-3">
                          <p className="text-emerald-200 font-semibold">
                            Pedido sin cobro pendiente en entrega. Entrega los productos al cliente y confirma la entrega.
                          </p>
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={guidedNotes}
                            onChange={(e) => setGuidedNotes(e.target.value)}
                            placeholder="Nota de entrega (opcional)..."
                            className="w-full p-2.5 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500 resize-y"
                          />
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              executeDeliveryConfirmation({
                                order: guidedOrder,
                                cashAmount: 0,
                                transferAmount: 0,
                                notes: guidedNotes,
                                proofUrl: '',
                                onSuccess: () => setGuidedOrderId(null)
                              })
                            }
                            className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {saving ? 'Finalizando entrega...' : 'Confirmar Entrega'}
                          </button>
                        </div>
                      ) : !cobrarOpen && !cobrarValidated ? (
                        <button
                          type="button"
                          onClick={() => setCobrarOpen(true)}
                          className="w-full py-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                        >
                          <Wallet className="w-4 h-4" /> Cobrar ({formatCOP(guidedExpected.valorEsperado)})
                        </button>
                      ) : cobrarOpen && !cobrarValidated ? (
                    <div className="bg-[#161a38] border border-orange-400/40 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-purple-500/20 pb-2">
                        <div>
                          <p className="text-[11px] uppercase font-bold text-slate-400">
                            Valor esperado a cobrar
                          </p>
                          <p className="text-lg font-black text-orange-400">
                            {formatCOP(guidedExpected.valorEsperado)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] uppercase font-bold text-slate-400">
                            Medio esperado
                          </p>
                          <p className="font-bold text-white">{guidedExpected.medioEsperado}</p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {guidedExpected.medioEsperado === 'Por Confirmar' && (
                          <div className="rounded-lg bg-amber-500/15 border border-amber-400/45 px-2.5 py-2 text-[11px] text-amber-100 font-semibold">
                            Forma de pago por confirmar: elige uno o varios medios de pago e ingresa el valor pagado en cada uno.
                          </div>
                        )}
                        <p className="text-[11px] font-semibold text-slate-300">
                          Selecciona uno o varios medios de pago:
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const next = !useCashPay;
                              setUseCashPay(next);
                              if (!next) {
                                setCashReceivedInput('0');
                              } else if (guidedCashAmount === 0) {
                                const rem = Math.max(
                                  0,
                                  guidedExpected.valorEsperado - guidedTotalReceived - guidedCreditAmount
                                );
                                if (rem > 0) setCashReceivedInput(String(rem));
                              }
                            }}
                            className={`py-2 px-2.5 rounded-xl font-bold border ${
                              useCashPay
                                ? 'bg-emerald-600/30 border-emerald-400 text-white'
                                : 'bg-[#0f1229] border-purple-500/25 text-slate-400'
                            }`}
                          >
                            Efectivo {useCashPay ? '✓' : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !useTransferPay;
                              setUseTransferPay(next);
                              if (!next) {
                                setTransferReceivedInput('0');
                                setGuidedProofDataUrls([]);
                              } else if (guidedTransferAmount === 0) {
                                const rem = Math.max(
                                  0,
                                  guidedExpected.valorEsperado - guidedTotalReceived - guidedCreditAmount
                                );
                                if (rem > 0) setTransferReceivedInput(String(rem));
                              }
                            }}
                            className={`py-2 px-2.5 rounded-xl font-bold border ${
                              useTransferPay
                                ? 'bg-cyan-600/30 border-cyan-400 text-white'
                                : 'bg-[#0f1229] border-purple-500/25 text-slate-400'
                            }`}
                          >
                            Transferencia {useTransferPay ? '✓' : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !useCreditPay;
                              setUseCreditPay(next);
                              if (!next) {
                                setCreditPlannedInput('0');
                              } else {
                                const rem = Math.max(
                                  0,
                                  guidedExpected.valorEsperado - guidedTotalReceived
                                );
                                if (rem > 0) setCreditPlannedInput(String(rem));
                              }
                            }}
                            className={`py-2 px-2.5 rounded-xl font-bold border ${
                              useCreditPay
                                ? 'bg-amber-600/30 border-amber-400 text-white'
                                : 'bg-[#0f1229] border-purple-500/25 text-slate-400'
                            }`}
                          >
                            Crédito {useCreditPay ? '✓' : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !useDatafonoPay;
                              setUseDatafonoPay(next);
                              if (!next) {
                                setDatafonoReceivedInput('0');
                              } else if (guidedDatafonoAmount === 0) {
                                const rem = Math.max(
                                  0,
                                  guidedExpected.valorEsperado - guidedTotalReceived - guidedCreditAmount
                                );
                                if (rem > 0) setDatafonoReceivedInput(String(rem));
                              }
                            }}
                            className={`py-2 px-2.5 rounded-xl font-bold border ${
                              useDatafonoPay
                                ? 'bg-purple-600/35 border-purple-400 text-white'
                                : 'bg-[#0f1229] border-purple-500/25 text-slate-400'
                            }`}
                          >
                            Datáfono {useDatafonoPay ? '✓' : ''}
                          </button>
                        </div>
                        <div className="flex gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setUseCashPay(true);
                              setUseTransferPay(true);
                              setUseCreditPay(true);
                              setUseDatafonoPay(true);
                              if (
                                guidedCashAmount === 0 &&
                                guidedTransferAmount === 0 &&
                                guidedDatafonoAmount === 0 &&
                                guidedCreditAmount === 0
                              ) {
                                setCashReceivedInput(String(guidedExpected.valorEsperado));
                                setTransferReceivedInput('0');
                                setDatafonoReceivedInput('0');
                                setCreditPlannedInput('0');
                              }
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/35 text-[11px] font-bold text-purple-200"
                          >
                            Pago Mixto (Todos los medios)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setUseCashPay(false);
                              setUseTransferPay(false);
                              setUseDatafonoPay(false);
                              setUseCreditPay(true);
                              setCashReceivedInput('0');
                              setTransferReceivedInput('0');
                              setDatafonoReceivedInput('0');
                              setCreditPlannedInput(String(guidedExpected.valorEsperado));
                              setGuidedProofDataUrls([]);
                            }}
                            className="py-1.5 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] font-bold text-rose-200"
                          >
                            No pagó ($0)
                          </button>
                        </div>
                      </div>

                      {useCashPay && (
                        <div>
                          <label className="text-[11px] font-semibold text-emerald-300 block mb-1">
                            Valor recibido en Efectivo ($)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            value={cashReceivedInput}
                            onChange={(e) => setCashReceivedInput(e.target.value)}
                            className="w-full p-2.5 bg-[#0f1229] border border-emerald-500/35 rounded-xl text-sm font-black text-white"
                          />
                        </div>
                      )}

                      {useTransferPay && (
                        <div>
                          <label className="text-[11px] font-semibold text-cyan-300 block mb-1">
                            Valor recibido por Transferencia ($)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            value={transferReceivedInput}
                            onChange={(e) => setTransferReceivedInput(e.target.value)}
                            className="w-full p-2.5 bg-[#0f1229] border border-cyan-500/35 rounded-xl text-sm font-black text-white"
                          />
                        </div>
                      )}

                      {useDatafonoPay && (
                        <div>
                          <label className="text-[11px] font-semibold text-purple-300 block mb-1">
                            Valor recibido por Datáfono ($)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            value={datafonoReceivedInput}
                            onChange={(e) => setDatafonoReceivedInput(e.target.value)}
                            className="w-full p-2.5 bg-[#0f1229] border border-purple-500/35 rounded-xl text-sm font-black text-white"
                          />
                        </div>
                      )}

                      {useCreditPay && (
                        <div>
                          <label className="text-[11px] font-semibold text-amber-300 block mb-1">
                            Valor dejado a Crédito / Pendiente ($)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            value={creditPlannedInput}
                            onChange={(e) => setCreditPlannedInput(e.target.value)}
                            className="w-full p-2.5 bg-[#0f1229] border border-amber-500/35 rounded-xl text-sm font-black text-white"
                          />
                        </div>
                      )}

                      <div className="bg-[#0f1229] border border-purple-500/25 rounded-xl p-2.5 space-y-1">
                        <div className="flex justify-between font-bold">
                          <span className="text-slate-400">Total recibido ahora:</span>
                          <span className="text-white text-sm">
                            {formatCOP(guidedTotalReceived)}
                          </span>
                        </div>
                        {guidedAmountDiff === 0 && (
                          <p className="text-[11px] text-emerald-300 font-semibold">
                            Valor exacto al esperado ({formatCOP(guidedExpected.valorEsperado)}).
                          </p>
                        )}
                        {guidedAmountDiff > 0 && (
                          <p className="text-[11px] text-emerald-200 font-semibold">
                            Excedente de +{formatCOP(guidedAmountDiff)}: se registrará en caja real y se notificará automáticamente al despachador/administrador para cuadrar saldos del cliente.
                          </p>
                        )}
                        {guidedAmountDiff < 0 && (
                          <p className="text-[11px] text-amber-200 font-semibold">
                            Diferencia faltante de {formatCOP(Math.abs(guidedAmountDiff))}: se registrará el valor real recibido y se notificará automáticamente al despachador/administrador para cuadrar la cartera.
                          </p>
                        )}
                      </div>

                      {guidedTransferAmount > 0 && (
                        <MultiPaymentProofPicker
                          proofUrls={guidedProofDataUrls}
                          onChange={setGuidedProofDataUrls}
                          compressing={compressingGuidedProof}
                          onCompressingChange={setCompressingGuidedProof}
                          existingCount={getOrderProofIds(guidedOrder).length}
                          required
                          accent="cyan"
                          label={`Soportes de transferencia (${formatCOP(guidedTransferAmount)})`}
                          showToast={showToast}
                        />
                      )}

                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                          Nota / Observación del cobro (Opcional)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={guidedNotes}
                          onChange={(e) => setGuidedNotes(e.target.value)}
                          placeholder="Ej: Pagó parte en efectivo y parte Nequi / abonó saldo anterior..."
                          className="w-full p-2.5 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500 resize-y"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={compressingGuidedProof}
                        onClick={() => {
                          if (
                            guidedExpected.medioEsperado === 'Por Confirmar' &&
                            !useCashPay &&
                            !useTransferPay &&
                            !useDatafonoPay &&
                            !useCreditPay
                          ) {
                            showToast(
                              'Selecciona al menos una forma de pago antes de validar el cobro',
                              'warning'
                            );
                            return;
                          }
                          if (guidedTransferAmount > 0 && guidedProofDataUrls.length === 0) {
                            showToast(
                              'Adjunta al menos una foto del soporte de transferencia antes de validar el cobro',
                              'warning'
                            );
                            return;
                          }
                          setCobrarValidated(true);
                          setCobrarOpen(false);
                        }}
                        className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-sm font-black"
                      >
                        Validar Cobro y Continuar
                      </button>
                    </div>
                  ) : (
                    <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-emerald-300 uppercase flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" /> Cobro Validado
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCobrarValidated(false);
                            setCobrarOpen(true);
                          }}
                          className="text-purple-300 hover:text-white underline font-bold"
                        >
                          Editar cobro
                        </button>
                      </div>
                      <div className="bg-[#0f1229] rounded-xl p-2.5 space-y-1 border border-purple-500/20">
                        {guidedCashAmount > 0 && (
                          <div className="flex justify-between text-slate-200">
                            <span>Efectivo recibido:</span>
                            <strong className="text-emerald-300">
                              {formatCOP(guidedCashAmount)}
                            </strong>
                          </div>
                        )}
                        {guidedTransferAmount > 0 && (
                          <div className="flex justify-between text-slate-200">
                            <span>Transferencia recibida:</span>
                            <strong className="text-cyan-300">
                              {formatCOP(guidedTransferAmount)}
                            </strong>
                          </div>
                        )}
                        {guidedDatafonoAmount > 0 && (
                          <div className="flex justify-between text-slate-200">
                            <span>Datáfono recibido:</span>
                            <strong className="text-purple-300">
                              {formatCOP(guidedDatafonoAmount)}
                            </strong>
                          </div>
                        )}
                        {guidedCreditAmount > 0 && (
                          <div className="flex justify-between text-slate-200">
                            <span>Crédito / Saldo pendiente:</span>
                            <strong className="text-amber-300">
                              {formatCOP(guidedCreditAmount)}
                            </strong>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-purple-500/15 pt-1 font-black text-white">
                          <span>Total recibido:</span>
                          <span>{formatCOP(guidedTotalReceived)}</span>
                        </div>
                        {guidedAmountDiff !== 0 && (
                          <p className="text-[11px] text-amber-300 pt-1">
                            Diferencia de{' '}
                            {guidedAmountDiff > 0
                              ? `+${formatCOP(guidedAmountDiff)}`
                              : `-${formatCOP(Math.abs(guidedAmountDiff))}`}{' '}
                            será notificada automáticamente al Despachador y Administrador.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          executeDeliveryConfirmation({
                            order: guidedOrder,
                            cashAmount: guidedCashAmount,
                            transferAmount: guidedTransferAmount,
                            datafonoAmount: guidedDatafonoAmount,
                            creditReportedAmount: guidedCreditAmount,
                            notes: guidedNotes,
                            proofUrls: guidedTransferAmount > 0 ? guidedProofDataUrls : [],
                            onSuccess: () => setGuidedOrderId(null)
                          })
                        }
                        className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-lg"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {saving ? 'Confirmando entrega...' : 'Confirmar Entrega'}
                      </button>
                    </div>
                  )}
                    </>
                  )}
                </div>
              )}

              {guidedOrder.estado === 'Entregado' && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 space-y-1 text-emerald-100">
                  <p className="font-bold text-emerald-300">Pedido entregado</p>
                  <p>
                    Recibido:{' '}
                    <strong>
                      {formatCOP(
                        guidedOrder.valorRecibidoEntrega ?? guidedExpected.valorEsperado
                      )}
                    </strong>{' '}
                    ({guidedOrder.medioRecibidoEntrega || guidedOrder.medioPago})
                  </p>
                  {(Number(guidedOrder.montoRecibidoEfectivoEntrega) > 0 ||
                    Number(guidedOrder.montoRecibidoTransferenciaEntrega) > 0 ||
                    Number(guidedOrder.montoRecibidoDatafonoEntrega) > 0) && (
                    <p className="text-[11px] text-emerald-200/80">
                      Efectivo: {formatCOP(guidedOrder.montoRecibidoEfectivoEntrega || 0)} ·
                      Transferencia: {formatCOP(guidedOrder.montoRecibidoTransferenciaEntrega || 0)}
                      {Number(guidedOrder.montoRecibidoDatafonoEntrega) > 0 &&
                        ` · Datáfono: ${formatCOP(guidedOrder.montoRecibidoDatafonoEntrega)}`}
                    </p>
                  )}
                  {guidedOrder.notasEntrega && <p>Nota: {guidedOrder.notasEntrega}</p>}
                </div>
              )}
            </div>
          )}
        </Modal>
      )}

      {(isAdmin || isDesp) && (
        <Modal
          isOpen={!!reassignModalOrder}
          onClose={() => !saving && setReassignModalOrder(null)}
          title={`Reasignar Orden · ${reassignModalOrder?.consecutivo || ''}`}
        >
          {reassignModalOrder && (
            <form onSubmit={handleConfirmReassignOrder} className="space-y-4 text-xs">
              <div className="rounded-xl bg-[#161a38] border border-purple-500/25 p-3 space-y-1">
                <p className="font-bold text-white">{reassignModalOrder.clienteNombre}</p>
                <p className="text-slate-400">
                  Asignación actual:{' '}
                  <strong className="text-purple-200">
                    {reassignModalOrder.domiciliario || 'Sin asignar'}
                  </strong>{' '}
                  · Estado:{' '}
                  <strong className="text-amber-300">{reassignModalOrder.estado}</strong>
                </p>
              </div>

              {(reassignModalOrder.estado === 'Entregado' ||
                reassignModalOrder.estado === 'En Ruta' ||
                reassignModalOrder.ordenAceptadaAt ||
                reassignModalOrder.saludoWhatsappAt) && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-amber-100 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {reassignModalOrder.estado === 'Entregado'
                      ? 'Esta entrega ya estaba confirmada como Entregado. Al guardar la reasignación volverá automáticamente a estado Pendiente y se ubicará en la posición de prioridad seleccionada.'
                      : 'Al cambiar de domiciliario o modalidad, la orden volverá automáticamente a Pendiente y se reiniciará su progreso (aceptación, saludo y llegada) para no bloquear ni interferir con la ruta del nuevo domiciliario.'}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-slate-300 font-bold mb-1.5">
                  Nuevo domiciliario o modalidad de entrega
                </label>
                <select
                  value={reassignCourierKey}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    setReassignCourierKey(nextKey);
                    if (!nextKey || nextKey === '__DELIVERY_APP__') {
                      setReassignEsDomiExtra(false);
                      setReassignRoutePosition(1);
                    } else {
                      const nextList = (orders || [])
                        .filter(
                          (ord) =>
                            ord.id !== reassignModalOrder.id &&
                            isActiveDeliveryOrder(ord) &&
                            isOrderAssignedToCourier(ord, nextKey)
                        )
                        .sort(compareOrdersForDeliveryRoute);
                      if (nextKey === reassignModalOrder.domiciliarioId && reassignModalOrder.ordenRuta) {
                        setReassignRoutePosition(
                          Math.min(
                            Math.max(1, Number(reassignModalOrder.ordenRuta) || 1),
                            nextList.length + 1
                          )
                        );
                      } else {
                        setReassignRoutePosition(nextList.length + 1);
                      }
                    }
                  }}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/30 rounded-xl text-white text-sm"
                >
                  <option value="">Retiro en Bodega</option>
                  <option value="__DELIVERY_APP__">Delivery App (Externo)</option>
                  {couriersList.map((c) => {
                    const activeCount = orders.filter(
                      (ord) =>
                        ord.id !== reassignModalOrder.id &&
                        isActiveDeliveryOrder(ord) &&
                        isOrderAssignedToCourier(ord, c.id)
                    ).length;
                    return (
                      <option key={c.id} value={c.id}>
                        {c.nombre} ({activeCount} activas)
                      </option>
                    );
                  })}
                </select>
              </div>

              {reassignCourierKey && reassignCourierKey !== '__DELIVERY_APP__' && (
                <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="reassign-route-pos"
                      className="font-bold text-cyan-200 text-xs"
                    >
                      Posición de prioridad de entrega
                    </label>
                    <span className="text-[11px] font-bold text-cyan-300">
                      {reassignTargetOtherOrders.length}{' '}
                      {reassignTargetOtherOrders.length === 1
                        ? 'otra parada activa'
                        : 'otras paradas activas'}
                    </span>
                  </div>
                  <select
                    id="reassign-route-pos"
                    value={effectiveReassignRoutePosition}
                    onChange={(e) => setReassignRoutePosition(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full p-2 bg-[#0f1229] border border-cyan-400/40 rounded-lg text-xs text-white font-semibold"
                  >
                    {Array.from({ length: reassignMaxRoutePosition }, (_, idx) => idx + 1).map(
                      (pos) => (
                        <option key={pos} value={pos}>
                          Parada #{pos}{' '}
                          {pos === 1
                            ? '(Prioridad #1 · Entregar primero)'
                            : pos === reassignMaxRoutePosition
                              ? '(Al final de la ruta)'
                              : ''}
                        </option>
                      )
                    )}
                  </select>
                  {reassignTargetOtherOrders.length > 0 && (
                    <div className="space-y-1 max-h-24 overflow-y-auto pt-1 border-t border-cyan-500/20">
                      {reassignTargetOtherOrders.map((o, idx) => (
                        <div
                          key={o.id}
                          className="flex items-center justify-between text-[11px] text-slate-300 bg-[#0f1229]/70 px-2 py-1 rounded"
                        >
                          <span className="truncate">
                            <strong className="text-cyan-300">#{idx + 1}</strong> {o.consecutivo} ·{' '}
                            {o.clienteNombre}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0 ml-2">{o.estado}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {reassignCourierKey && reassignCourierKey !== '__DELIVERY_APP__' && (
                <label className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reassignEsDomiExtra}
                    onChange={(e) => setReassignEsDomiExtra(e.target.checked)}
                    className="mt-0.5 accent-amber-500 w-4 h-4 shrink-0"
                  />
                  <span>
                    <span className="block font-bold text-amber-200">
                      DOMI EXTRA (Fuera de turno)
                    </span>
                    <span className="block text-[11px] text-amber-100/80">
                      Se liquida en el pago independiente de Domis Extra.
                    </span>
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setReassignModalOrder(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#161a38] hover:bg-[#1e234a] text-slate-300 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-purple-600 hover:from-sky-500 hover:to-purple-500 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-1.5"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  {saving ? 'Reasignando...' : 'Guardar Reasignación'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      <NavigationAppPickerModal
        isOpen={Boolean(navPickerState)}
        onClose={() => setNavPickerState(null)}
        isAppleDevice={isAppleDevice}
        preferredApp={preferredNavApp}
        order={navPickerState?.order || null}
        onSelectOnce={(appId) => {
          const targetOrder = navPickerState?.order;
          const targetOrigin = navPickerState?.originCoords || null;
          setNavPickerState(null);
          if (targetOrder) {
            launchNavigationWithApp(appId, targetOrder, targetOrigin);
          }
        }}
        onSelectAlways={(appId) => {
          const targetOrder = navPickerState?.order;
          const targetOrigin = navPickerState?.originCoords || null;
          savePreferredNavApp(appId);
          setNavPickerState(null);
          if (targetOrder) {
            launchNavigationWithApp(appId, targetOrder, targetOrigin);
          } else {
            showToast(`${getNavigationAppLabel(appId)} guardada como app predeterminada de rutas`);
          }
        }}
        onClearPreference={() => {
          savePreferredNavApp(null);
          setNavPickerState(null);
          showToast('Preferencia reiniciada: el sistema preguntará la app de rutas en cada pedido');
        }}
      />

      {!isDom && (
        <BulkDispatchImportModal
          isOpen={bulkImportOpen}
          onClose={() => setBulkImportOpen(false)}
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
