import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { getDocs, limit, onSnapshot, orderBy, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  BellOff,
  CalendarDays,
  Clock,
  Coins,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Play,
  RefreshCw,
  Settings,
  ShoppingCart,
  Square,
  StickyNote,
  Truck,
  Users,
  Wallet,
  X
} from 'lucide-react';
import { auth, db, ensureMemoryAuthPersistence, getColRef, getDocRef, isFirebaseConfigured } from './firebase';
import {
  APP_VERSION,
  DEFAULT_DAILY_SALES_GOAL,
  DEFAULT_DISPATCH_CENTER,
  DEFAULT_DISPATCHER_HOURLY_RATE,
  DEFAULT_INACTIVITY_MINUTES,
  DELIVERY_PENDING_ALERT_INTERVAL_MINUTES,
  buildCsvContent,
  collectDueDeliveryPendingAlerts,
  compareByDateDesc,
  compareProductsBySkuAsc,
  computeDailyGoalIncomeBreakdown,
  computeFinancialKpis,
  convertQuickNotesToBulkRows,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatShortBogotaDateKey,
  getBogotaDateRangeIso,
  getMondayToTodayRange,
  getPreviousMondayWeekRange,
  getUserAssignedRoles,
  isOrderAssignedToCourier,
  isWithinPeriod,
  mergeDocsByIdDesc
} from './utils';
import { captureCurrentPosition, logSystemActivity } from './utils/activityLog';
import {
  getNotificationStatus,
  notifyCourierOrderEvent,
  notifyCourierShiftEvent,
  notifyDailySalesGoalReached,
  notifyNewOrderAssigned,
  notifyPendingDeliveryReminder,
  notifyScheduleUpdated,
  notifyStaffOrderUpdate,
  registerServiceWorker,
  requestNotificationPermission,
  sendTestPushNotification
} from './utils/notifications';
import { useCourierShiftAndLocation } from './hooks/useCourierShiftAndLocation';
import { useDispatcherShift } from './hooks/useDispatcherShift';
import { useInactivityLogout } from './hooks/useInactivityLogout';
import { FercoLogo, Toast, ViewErrorBoundary } from './components/ui';
import QuickNotesModal from './components/QuickNotesModal';
import BulkDispatchImportModal from './components/BulkDispatchImportModal';
import HistoryScopeBar from './components/HistoryScopeBar';
import LoginScreen from './views/LoginScreen';
import DispatchPOSView from './views/DispatchPOSView';
import DeliveriesView from './views/DeliveriesView';
import FinanceView from './views/FinanceView';
import CreditsAndCrossingsView from './views/CreditsAndCrossingsView';
import MastersView from './views/MastersView';
import AuditLedgerView from './views/AuditLedgerView';
import UsersManagementView from './views/UsersManagementView';
import SettingsView from './views/SettingsView';
import CourierPayrollView from './views/CourierPayrollView';
import SchedulesView from './views/SchedulesView';
import LiveMapView from './views/LiveMapView';

const DashboardView = lazy(() => import('./views/DashboardView'));
const TimeHistoryView = lazy(() => import('./views/TimeHistoryView'));

const VALID_ROLES = ['Administrador', 'Despachador', 'Domiciliario'];

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const [ownProfile, setOwnProfile] = useState(null);
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState(null);
  const [selectedSessionRole, setSelectedSessionRole] = useState(null);
  const [roleSwitchBusy, setRoleSwitchBusy] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');

  const [config, setConfig] = useState({
    nombreBodega: 'FERCO FARMA',
    porcentajeOperativo: 60,
    porcentajeUtilidad: 40,
    tarifaTurnoNoche: 50000,
    tarifaTurnoMadrugada: 70000,
    tarifaHoraDespachador: DEFAULT_DISPATCHER_HOURLY_RATE,
    metaVentasDiaria: DEFAULT_DAILY_SALES_GOAL,
    bodegaLat: DEFAULT_DISPATCH_CENTER.lat,
    bodegaLng: DEFAULT_DISPATCH_CENTER.lng,
    radioCentroDespachoMetros: DEFAULT_DISPATCH_CENTER.radioMetros,
    inactividadMinutos: DEFAULT_INACTIVITY_MINUTES,
    nitBodega: '',
    telefonoBodega: '',
    direccionBodega: DEFAULT_DISPATCH_CENTER.direccion,
    pieComprobante: ''
  });
  const [staffList, setStaffList] = useState([]);
  const [products, setProducts] = useState([]);
  const [clients, setClients] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [liveWeekOrders, setLiveWeekOrders] = useState([]);
  const [liveActiveOrders, setLiveActiveOrders] = useState([]);
  const [extraHistoricalOrders, setExtraHistoricalOrders] = useState([]);
  const [liveWeekMovements, setLiveWeekMovements] = useState([]);
  const [extraHistoricalMovements, setExtraHistoricalMovements] = useState([]);
  const [courierLocations, setCourierLocations] = useState([]);
  const [liveWeekShifts, setLiveWeekShifts] = useState([]);
  const [liveActiveShifts, setLiveActiveShifts] = useState([]);
  const [extraHistoricalShifts, setExtraHistoricalShifts] = useState([]);
  const [settlements, setSettlements] = useState([]);

  const initialWeekRange = useMemo(() => getMondayToTodayRange(), []);
  const [historyScope, setHistoryScope] = useState(() => ({
    mode: 'WEEK',
    ...initialWeekRange
  }));
  const [historyLoading, setHistoryLoading] = useState(false);

  const orders = useMemo(
    () => mergeDocsByIdDesc([...liveWeekOrders, ...liveActiveOrders], extraHistoricalOrders),
    [liveWeekOrders, liveActiveOrders, extraHistoricalOrders]
  );
  const movements = useMemo(
    () => mergeDocsByIdDesc(liveWeekMovements, extraHistoricalMovements),
    [liveWeekMovements, extraHistoricalMovements]
  );
  const shifts = useMemo(
    () => mergeDocsByIdDesc([...liveWeekShifts, ...liveActiveShifts], extraHistoricalShifts),
    [liveWeekShifts, liveActiveShifts, extraHistoricalShifts]
  );
  const [schedules, setSchedules] = useState([]);
  const [quickNotes, setQuickNotes] = useState([]);
  const [quickNotesOpen, setQuickNotesOpen] = useState(false);
  const [quickNotesPermissionDenied, setQuickNotesPermissionDenied] = useState(false);
  const [quickNotesRetryTick, setQuickNotesRetryTick] = useState(0);
  const [bulkBridgeState, setBulkBridgeState] = useState({
    isOpen: false,
    rows: [],
    sourceLabel: '',
    noteIds: []
  });
  const [goalClockTick, setGoalClockTick] = useState(() => Date.now());
  const [activityLogs, setActivityLogs] = useState([]);
  const [activityLogsPermissionDenied, setActivityLogsPermissionDenied] = useState(false);
  const [activityLogsRetryTick, setActivityLogsRetryTick] = useState(0);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [focusedOrderId, setFocusedOrderId] = useState(null);
  const [periodFilter, setPeriodFilter] = useState('MONTH');
  const [toast, setToast] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationState, setNotificationState] = useState(() => getNotificationStatus());
  const toastTimerRef = useRef(null);
  const knownCourierOrdersRef = useRef(null);
  const knownStaffOrdersRef = useRef(null);
  const knownSchedulesRef = useRef(null);
  const knownAdminShiftsRef = useRef(null);
  const loggedSessionUidRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3800);
  }, []);

  useEffect(() => {
    registerServiceWorker();

    const applyNotificationTarget = (target) => {
      if (!target) return;
      if (target.tab) {
        setActiveTab(target.tab);
      } else if (target.orderId) {
        setActiveTab('deliveries');
      }
      if (target.orderId) {
        setFocusedOrderId(target.orderId);
      }
      setMobileMenuOpen(false);
    };

    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const paramTab = params.get('tab');
        const paramOrderId = params.get('orderId');
        if (paramTab || paramOrderId) {
          applyNotificationTarget({ tab: paramTab, orderId: paramOrderId });
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch {
        // Ignore URL parsing errors
      }
    }

    const handleWindowOrderEvent = (event) => {
      applyNotificationTarget(event?.detail);
    };
    const handleSwMessage = (event) => {
      if (event?.data?.type === 'OPEN_NOTIFICATION_TARGET') {
        applyNotificationTarget(event.data);
      }
    };

    window.addEventListener('ferco-open-order', handleWindowOrderEvent);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      window.removeEventListener('ferco-open-order', handleWindowOrderEvent);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, []);

  const ownAssignedRoles = useMemo(() => {
    if (!user || !profileReady || !ownProfile) return [];
    if (ownProfile.id !== user.uid || ownProfile.uid !== user.uid || ownProfile.activo === false) {
      return [];
    }
    return getUserAssignedRoles(ownProfile);
  }, [user, profileReady, ownProfile]);

  const activeOperator = useMemo(() => {
    if (!user || !profileReady || !ownProfile || ownAssignedRoles.length === 0) return null;
    if (!selectedSessionRole || !ownAssignedRoles.includes(selectedSessionRole)) return null;
    if (!VALID_ROLES.includes(selectedSessionRole) || ownProfile.rol !== selectedSessionRole) {
      return null;
    }
    return { ...ownProfile, rol: selectedSessionRole, roles: ownAssignedRoles };
  }, [user, profileReady, ownProfile, ownAssignedRoles, selectedSessionRole]);

  // Ingreso directo para usuarios con 1 solo rol asignado (evita pantalla redundante de selección)
  useEffect(() => {
    if (
      user &&
      profileReady &&
      ownProfile &&
      !selectedSessionRole &&
      ownAssignedRoles.length === 1 &&
      ownProfile.rol === ownAssignedRoles[0]
    ) {
      setSelectedSessionRole(ownAssignedRoles[0]);
    }
  }, [user, profileReady, ownProfile, ownAssignedRoles, selectedSessionRole]);

  const userUid = user?.uid || null;
  const activeOperatorId = activeOperator?.id || null;
  const isAdmin = activeOperator?.rol === 'Administrador';
  const isDespachador = activeOperator?.rol === 'Despachador';
  const isDomiciliario = activeOperator?.rol === 'Domiciliario';

  const handleRequestNotifications = useCallback(async () => {
    const result = await requestNotificationPermission();
    setNotificationState(result);
    if (result === 'granted') {
      showToast('Notificaciones push activadas');
      await sendTestPushNotification(activeOperator?.rol || 'Usuario');
    } else if (result === 'denied') {
      showToast('Permiso de notificaciones bloqueado en el navegador', 'warning');
    }
  }, [activeOperator?.rol, showToast]);

  // 1. Sesión de Firebase Authentication (en memoria: cierra al refrescar o cerrar navegador)
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      setProfileReady(true);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setProfileReady(!currentUser);
      setOwnProfile(null);
      setProfileError(null);
      setSelectedSessionRole(null);
      setRoleSwitchBusy(false);
      setStaffList([]);
      knownCourierOrdersRef.current = null;
      knownStaffOrdersRef.current = null;
      knownSchedulesRef.current = null;
      knownAdminShiftsRef.current = null;
      if (!currentUser) {
        loggedSessionUidRef.current = null;
      }
    });
    return () => unsubscribe();
  }, []);

  // 2. Perfil RBAC propio desde Firestore (staff/{uid})
  useEffect(() => {
    if (!user || !isFirebaseConfigured) {
      setOwnProfile(null);
      setProfileError(null);
      setProfileReady(true);
      return undefined;
    }
    setProfileReady(false);
    setProfileError(null);
    const unsubscribe = onSnapshot(
      getDocRef('staff', user.uid),
      (snap) => {
        const data = snap.exists() ? snap.data() : null;
        setOwnProfile(data ? { id: snap.id, ...data } : null);
        setProfileError(null);
        setProfileReady(true);
      },
      (err) => {
        console.error('Error leyendo perfil de usuario:', err);
        setOwnProfile(null);
        setProfileError(err);
        setProfileReady(true);
      }
    );
    return () => unsubscribe();
  }, [user]);

  // Registrar entrada al sistema y ubicación inicial en el historial de tiempos una vez por sesión autenticada
  useEffect(() => {
    if (!activeOperator || !isFirebaseConfigured) {
      if (!activeOperator) loggedSessionUidRef.current = null;
      return undefined;
    }
    if (loggedSessionUidRef.current === activeOperator.id) return undefined;
    loggedSessionUidRef.current = activeOperator.id;
    let cancelled = false;
    const loginAt = new Date().toISOString();
    captureCurrentPosition({ timeoutMs: 4500 }).then(({ coords, gpsEstado }) => {
      if (cancelled) return;
      logSystemActivity({
        operator: activeOperator,
        accion: 'INICIO_SESION',
        categoria: 'SESION',
        descripcion: `Inicio de sesión en el sistema (${activeOperator.rol})`,
        coords,
        gpsEstado,
        config,
        fecha: loginAt
      });
    });
    return () => {
      cancelled = true;
    };
  }, [activeOperator, config]);

  // 3. Suscripciones en tiempo real acotadas desde el lunes de la semana en curso (ahorra cuota Firestore)
  useEffect(() => {
    if (!userUid || !activeOperatorId || !isFirebaseConfigured) {
      setStaffList([]);
      setProducts([]);
      setClients([]);
      setSuppliers([]);
      setLiveWeekOrders([]);
      setLiveActiveOrders([]);
      setExtraHistoricalOrders([]);
      setLiveWeekMovements([]);
      setExtraHistoricalMovements([]);
      setCourierLocations([]);
      setLiveWeekShifts([]);
      setLiveActiveShifts([]);
      setExtraHistoricalShifts([]);
      setSettlements([]);
      setSchedules([]);
      setHistoryScope({ mode: 'WEEK', ...getMondayToTodayRange() });
      knownCourierOrdersRef.current = null;
      knownStaffOrdersRef.current = null;
      knownSchedulesRef.current = null;
      knownAdminShiftsRef.current = null;
      return undefined;
    }

    const weekRange = getMondayToTodayRange();
    setExtraHistoricalOrders([]);
    setExtraHistoricalMovements([]);
    setExtraHistoricalShifts([]);
    setHistoryScope({ mode: 'WEEK', ...weekRange });

    const unsubs = [];
    const onErr = (name) => (err) => {
      console.error(`Error leyendo ${name}:`, err);
      showToast(`${formatFirestoreError(err, `Error sincronizando ${name}`)} (${name})`, 'error');
    };

    unsubs.push(
      onSnapshot(
        getDocRef('config', 'settings'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            setConfig({
              nombreBodega: 'FERCO FARMA',
              porcentajeOperativo: 60,
              porcentajeUtilidad: 40,
              tarifaTurnoNoche: 50000,
              tarifaTurnoMadrugada: 70000,
              tarifaHoraDespachador: DEFAULT_DISPATCHER_HOURLY_RATE,
              metaVentasDiaria: DEFAULT_DAILY_SALES_GOAL,
              bodegaLat: DEFAULT_DISPATCH_CENTER.lat,
              bodegaLng: DEFAULT_DISPATCH_CENTER.lng,
              radioCentroDespachoMetros: DEFAULT_DISPATCH_CENTER.radioMetros,
              inactividadMinutos: DEFAULT_INACTIVITY_MINUTES,
              nitBodega: '',
              telefonoBodega: '',
              pieComprobante: '',
              ...data,
              direccionBodega: data.direccionBodega || DEFAULT_DISPATCH_CENTER.direccion
            });
          }
        },
        onErr('configuración')
      )
    );

    if (!isDomiciliario) {
      unsubs.push(
        onSnapshot(
          getColRef('products'),
          (snap) =>
            setProducts(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareProductsBySkuAsc)
            ),
          onErr('productos')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('clients'),
          (snap) => setClients(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('clientes')
        )
      );
    } else {
      setProducts([]);
      setClients([]);
    }

    if (isDomiciliario) {
      setLiveWeekOrders([]);
      setLiveActiveOrders([]);
      setLiveActiveShifts([]);
      knownCourierOrdersRef.current = null;
      knownSchedulesRef.current = null;
      unsubs.push(
        onSnapshot(
          query(getColRef('orders'), where('domiciliarioId', '==', userUid)),
          (snap) => {
            const assigned = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .filter((order) => isOrderAssignedToCourier(order, userUid))
              .sort(compareByDateDesc);

            const prevMap = knownCourierOrdersRef.current;
            const nextMap = new Map();
            for (const order of assigned) {
              nextMap.set(order.id, {
                estado: order.estado,
                ordenRuta: Number(order.ordenRuta) || 0,
                soporteCargadoEnBodega: Boolean(order.soporteCargadoEnBodega),
                ultimaEdicionAt: order.ultimaEdicionAt || null
              });
              if (!prevMap) continue;
              const prev = prevMap.get(order.id);
              if (!prev) {
                if (order.estado === 'Pendiente' || order.estado === 'En Ruta') {
                  notifyNewOrderAssigned(order);
                  showToast(`Nuevo pedido asignado: ${order.consecutivo}`);
                }
              } else if (prev.estado !== 'Anulado' && order.estado === 'Anulado') {
                notifyCourierOrderEvent(order, 'ANULADO');
                showToast(`El pedido ${order.consecutivo} fue anulado`, 'warning');
              } else if (
                (order.estado === 'Pendiente' || order.estado === 'En Ruta') &&
                order.ultimaEdicionAt &&
                order.ultimaEdicionAt !== prev.ultimaEdicionAt
              ) {
                notifyCourierOrderEvent(order, 'EDITADO');
                showToast(`Pedido ${order.consecutivo} fue editado desde bodega. Revisa el detalle.`);
              } else if (
                (order.estado === 'Pendiente' || order.estado === 'En Ruta') &&
                order.soporteCargadoEnBodega &&
                !prev.soporteCargadoEnBodega
              ) {
                notifyCourierOrderEvent(order, 'SOPORTE_BODEGA');
                const pending = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
                showToast(
                  pending > 0
                    ? `Soporte parcial cargado (${order.consecutivo}): COBRAR EXCEDENTE de ${formatCOP(pending)}`
                    : `Pago verificado en bodega (${order.consecutivo}): SOLO ENTREGAR`
                );
              } else if (
                (order.estado === 'Pendiente' || order.estado === 'En Ruta') &&
                Number(order.ordenRuta) === 1 &&
                prev.ordenRuta !== 1
              ) {
                notifyCourierOrderEvent(order, 'PRIORIDAD_1');
                showToast(`Ruta actualizada: ${order.consecutivo} es ahora tu Parada #1`);
              }
            }
            knownCourierOrdersRef.current = nextMap;
            setLiveWeekOrders(assigned);
          },
          onErr('entregas asignadas')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('shifts'), where('domiciliarioId', '==', userUid)),
          (snap) =>
            setLiveWeekShifts(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
            ),
          onErr('turnos')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('schedules'), where('uid', '==', userUid)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            const prevMap = knownSchedulesRef.current;
            const nextMap = new Map();
            for (const sch of list) {
              nextMap.set(sch.id, sch.updatedAt || '');
              if (prevMap && prevMap.get(sch.id) !== (sch.updatedAt || '')) {
                notifyScheduleUpdated(sch);
                showToast(`Tu horario semanal (${sch.weekStart}) fue actualizado`);
              }
            }
            knownSchedulesRef.current = nextMap;
            setSchedules(list);
          },
          onErr('horario semanal')
        )
      );
    } else {
      knownStaffOrdersRef.current = null;
      let weekOrdersReady = false;
      let activeOrdersReady = false;
      let latestWeekOrders = [];
      let latestActiveOrders = [];

      const evaluateStaffOrderNotifications = () => {
        if (!weekOrdersReady || !activeOrdersReady) return;
        const list = mergeDocsByIdDesc(latestWeekOrders, latestActiveOrders);
        const prevMap = knownStaffOrdersRef.current;
        const nextMap = new Map();
        for (const order of list) {
          nextMap.set(order.id, {
            estado: order.estado,
            novedadPendiente: Boolean(order.novedadPendiente),
            excedenteSaldoAFavor: Number(order.excedenteSaldoAFavor) || 0,
            ultimaEdicionAt: order.ultimaEdicionAt || null,
            soporteCargadoEnBodega: Boolean(order.soporteCargadoEnBodega)
          });
          if (!prevMap) continue;
          const prev = prevMap.get(order.id);
          if (order.ultimoCambioPorId === userUid) continue;

          if (!prev) {
            if (order.despachadorId !== userUid) {
              notifyStaffOrderUpdate(order, 'NUEVO_DESPACHO');
              showToast(
                `📦 Nuevo despacho ${order.consecutivo} (${order.clienteNombre}) por ${order.despachador || 'Bodega'}`
              );
            }
            continue;
          }

          if (order.novedadPendiente && !prev.novedadPendiente) {
            notifyStaffOrderUpdate(order, 'NOVEDAD');
            showToast(
              `⚠️ Novedad en ${order.consecutivo} (${order.clienteNombre}). Revisa Entregas.`,
              'warning'
            );
          } else if (
            (Number(order.excedenteSaldoAFavor) || 0) > prev.excedenteSaldoAFavor &&
            order.estado === 'Entregado'
          ) {
            notifyStaffOrderUpdate(order, 'SALDO_A_FAVOR');
            showToast(
              `Entrega ${order.consecutivo}: +${formatCOP(order.excedenteSaldoAFavor)} en saldo a favor de ${order.clienteNombre}`
            );
          } else if (order.estado !== prev.estado && order.estado === 'Entregado') {
            notifyStaffOrderUpdate(order, 'ENTREGADO');
            showToast(
              `✅ Pedido Entregado: ${order.consecutivo} (${order.clienteNombre}) · ${order.domiciliario || 'Entrega'}`
            );
          } else if (order.estado !== prev.estado && order.estado === 'Anulado') {
            notifyStaffOrderUpdate(order, 'ANULADO');
            showToast(
              `⛔ Pedido ${order.consecutivo} anulado por ${order.anuladoPor || 'Administrador'}`,
              'warning'
            );
          } else if (order.soporteCargadoEnBodega && !prev.soporteCargadoEnBodega) {
            notifyStaffOrderUpdate(order, 'SOPORTE_BODEGA');
            showToast(`🧾 Soporte de transferencia cargado en ${order.consecutivo}`);
          } else if (order.ultimaEdicionAt && order.ultimaEdicionAt !== prev.ultimaEdicionAt) {
            notifyStaffOrderUpdate(order, 'EDITADO');
            showToast(`✏️ Despacho ${order.consecutivo} fue editado por ${order.ultimaEdicionPor || 'Bodega'}`);
          } else if (order.estado !== prev.estado) {
            notifyStaffOrderUpdate(order, 'ESTADO');
            showToast(
              `Pedido ${order.consecutivo} cambió a ${order.estado} (${order.domiciliario || 'Entrega'})`
            );
          }
        }
        knownStaffOrdersRef.current = nextMap;
      };

      // Listener 1: Pedidos acumulados desde el lunes de la semana en curso (índice simple automático en fecha)
      unsubs.push(
        onSnapshot(
          query(getColRef('orders'), where('fecha', '>=', weekRange.startIso)),
          (snap) => {
            latestWeekOrders = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            weekOrdersReady = true;
            setLiveWeekOrders(latestWeekOrders);
            evaluateStaffOrderNotifications();
          },
          onErr('pedidos semana en curso')
        )
      );

      // Listener 2: Pedidos activos arrastrados (Pendiente / En Ruta) de días previos para no perder entregas abiertas el lunes
      unsubs.push(
        onSnapshot(
          query(getColRef('orders'), where('estado', 'in', ['Pendiente', 'En Ruta'])),
          (snap) => {
            latestActiveOrders = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            activeOrdersReady = true;
            setLiveActiveOrders(latestActiveOrders);
            evaluateStaffOrderNotifications();
          },
          onErr('pedidos activos')
        )
      );
    }

    if (isDespachador) {
      knownSchedulesRef.current = null;
      unsubs.push(
        onSnapshot(
          query(getColRef('schedules'), where('uid', '==', userUid)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            const prevMap = knownSchedulesRef.current;
            const nextMap = new Map();
            for (const sch of list) {
              nextMap.set(sch.id, sch.updatedAt || '');
              if (prevMap && prevMap.get(sch.id) !== (sch.updatedAt || '')) {
                notifyScheduleUpdated(sch);
                showToast(`Tu horario semanal (${sch.weekStart}) fue actualizado`);
              }
            }
            knownSchedulesRef.current = nextMap;
            setSchedules(list);
          },
          onErr('horario semanal')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('movements'), where('tipo', '==', 'GASTO_OPERATIVO')),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            setLiveWeekMovements(list);
          },
          (err) => {
            if (err?.code === 'permission-denied') {
              setLiveWeekMovements([]);
              return;
            }
            onErr('gastos operativos')(err);
          }
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('shifts'), where('domiciliarioId', '==', userUid)),
          (snap) =>
            setLiveWeekShifts(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
            ),
          (err) => {
            if (err?.code === 'permission-denied') {
              setLiveWeekShifts([]);
              return;
            }
            onErr('mis turnos')(err);
          }
        )
      );
      setLiveActiveShifts([]);
    }

    if (isAdmin || isDespachador) {
      unsubs.push(
        onSnapshot(
          getColRef('staff'),
          (snap) =>
            setStaffList(
              snap.docs
                .map((d) => ({ id: d.id, ...d.data() }))
                .filter((member) => member.uid === member.id)
            ),
          onErr('personal')
        )
      );
    } else {
      setStaffList([]);
    }

    if (isAdmin) {
      knownAdminShiftsRef.current = null;
      let weekShiftsReady = false;
      let activeShiftsReady = false;
      let latestWeekShifts = [];
      let latestActiveShifts = [];

      const evaluateAdminShiftNotifications = () => {
        if (!weekShiftsReady || !activeShiftsReady) return;
        const list = mergeDocsByIdDesc(latestWeekShifts, latestActiveShifts);
        const prevMap = knownAdminShiftsRef.current;
        const nextMap = new Map();
        for (const sh of list) {
          nextMap.set(sh.id, sh.estado);
          if (!prevMap) continue;
          const prevStatus = prevMap.get(sh.id);
          if (!prevStatus && sh.estado === 'ACTIVO') {
            notifyCourierShiftEvent(sh, 'INICIO_TURNO');
            showToast(`🟢 ${sh.domiciliarioNombre} inició turno`);
          } else if (prevStatus === 'ACTIVO' && sh.estado === 'FINALIZADO') {
            notifyCourierShiftEvent(sh, 'FIN_TURNO');
            showToast(`🔴 ${sh.domiciliarioNombre} finalizó turno`);
          }
        }
        knownAdminShiftsRef.current = nextMap;
      };

      unsubs.push(
        onSnapshot(
          getColRef('suppliers'),
          (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('proveedores')
        )
      );
      // Movimientos acumulados desde el lunes de la semana en curso (índice simple en fecha)
      unsubs.push(
        onSnapshot(
          query(getColRef('movements'), where('fecha', '>=', weekRange.startIso)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            setLiveWeekMovements(list);
          },
          onErr('movimientos semana en curso')
        )
      );
      // Turnos desde el lunes + turnos actualmente activos arrastrados de la noche anterior
      unsubs.push(
        onSnapshot(
          query(getColRef('shifts'), where('inicioAt', '>=', weekRange.startIso)),
          (snap) => {
            latestWeekShifts = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            weekShiftsReady = true;
            setLiveWeekShifts(latestWeekShifts);
            evaluateAdminShiftNotifications();
          },
          onErr('turnos semana en curso')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('shifts'), where('estado', '==', 'ACTIVO')),
          (snap) => {
            latestActiveShifts = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            activeShiftsReady = true;
            setLiveActiveShifts(latestActiveShifts);
            evaluateAdminShiftNotifications();
          },
          onErr('turnos activos')
        )
      );
    } else {
      setSuppliers([]);
      if (!isDespachador) setLiveWeekMovements([]);
      setCourierLocations([]);
      setSettlements([]);
      if (!isDomiciliario && !isDespachador) {
        setLiveWeekShifts([]);
        setLiveActiveShifts([]);
      }
    }

    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [userUid, activeOperatorId, isAdmin, isDespachador, isDomiciliario, showToast]);

  // 3a-0. Consulta manual bajo demanda (una sola lectura getDocs, sin dejar listeners abiertos en semanas pasadas)
  const handleLoadCustomHistoryRange = useCallback(
    async (fromDateKey, toDateKey) => {
      if (!userUid || !activeOperatorId || (!isAdmin && !isDespachador) || !isFirebaseConfigured) {
        return;
      }
      const range = getBogotaDateRangeIso(fromDateKey, toDateKey);
      setHistoryLoading(true);
      try {
        const tasks = [
          getDocs(
            query(
              getColRef('orders'),
              where('fecha', '>=', range.startIso),
              where('fecha', '<=', range.endIso)
            )
          )
        ];
        if (isAdmin) {
          tasks.push(
            getDocs(
              query(
                getColRef('movements'),
                where('fecha', '>=', range.startIso),
                where('fecha', '<=', range.endIso)
              )
            )
          );
          tasks.push(
            getDocs(
              query(
                getColRef('shifts'),
                where('inicioAt', '>=', range.startIso),
                where('inicioAt', '<=', range.endIso)
              )
            )
          );
        }

        const results = await Promise.all(tasks);
        const fetchedOrders = results[0].docs.map((d) => ({ id: d.id, ...d.data() }));
        setExtraHistoricalOrders((prev) => mergeDocsByIdDesc(fetchedOrders, prev));

        let fetchedMovsCount = 0;
        if (isAdmin && results[1]) {
          const fetchedMovs = results[1].docs.map((d) => ({ id: d.id, ...d.data() }));
          fetchedMovsCount = fetchedMovs.length;
          setExtraHistoricalMovements((prev) => mergeDocsByIdDesc(fetchedMovs, prev));
        }
        if (isAdmin && results[2]) {
          const fetchedShifts = results[2].docs.map((d) => ({ id: d.id, ...d.data() }));
          setExtraHistoricalShifts((prev) => mergeDocsByIdDesc(fetchedShifts, prev));
        }

        setHistoryScope((prev) => {
          if (prev?.mode === 'ALL') return prev;
          const mergedStart =
            prev?.startDateKey && prev.startDateKey < range.startDateKey
              ? prev.startDateKey
              : range.startDateKey;
          const mergedEnd =
            prev?.endDateKey && prev.endDateKey > range.endDateKey
              ? prev.endDateKey
              : range.endDateKey;
          const label =
            mergedStart === mergedEnd
              ? formatShortBogotaDateKey(mergedStart)
              : `${formatShortBogotaDateKey(mergedStart)} → ${formatShortBogotaDateKey(mergedEnd)}`;
          return {
            mode: 'RANGE',
            ...getBogotaDateRangeIso(mergedStart, mergedEnd),
            label
          };
        });
        setPeriodFilter('ALL');
        showToast(
          isAdmin
            ? `Historial consultado (${range.startDateKey} a ${range.endDateKey}): ${fetchedOrders.length} pedidos y ${fetchedMovsCount} movimientos`
            : `Historial consultado (${range.startDateKey} a ${range.endDateKey}): ${fetchedOrders.length} pedidos`
        );
      } catch (err) {
        console.error('Error consultando historial bajo demanda:', err);
        showToast(formatFirestoreError(err, 'No fue posible consultar ese rango de fechas'), 'error');
      } finally {
        setHistoryLoading(false);
      }
    },
    [userUid, activeOperatorId, isAdmin, isDespachador, showToast]
  );

  const handleLoadPreviousWeek = useCallback(() => {
    const prevWeek = getPreviousMondayWeekRange(historyScope?.startDateKey);
    handleLoadCustomHistoryRange(prevWeek.startDateKey, prevWeek.endDateKey);
  }, [historyScope?.startDateKey, handleLoadCustomHistoryRange]);

  const handleLoadAllHistory = useCallback(async () => {
    if (!userUid || !activeOperatorId || !isAdmin || !isFirebaseConfigured) return;
    setHistoryLoading(true);
    try {
      const [ordersSnap, movsSnap, shiftsSnap] = await Promise.all([
        getDocs(getColRef('orders')),
        getDocs(getColRef('movements')),
        getDocs(getColRef('shifts'))
      ]);
      const allOrders = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const allMovs = movsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const allShifts = shiftsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      setExtraHistoricalOrders(allOrders);
      setExtraHistoricalMovements(allMovs);
      setExtraHistoricalShifts(allShifts);
      setHistoryScope({
        mode: 'ALL',
        startDateKey: null,
        endDateKey: getMondayToTodayRange().endDateKey,
        label: 'Historial completo acumulado'
      });
      setPeriodFilter('ALL');
      showToast(
        `Historial completo cargado: ${allOrders.length} pedidos y ${allMovs.length} movimientos`
      );
    } catch (err) {
      console.error('Error cargando historial completo:', err);
      showToast(formatFirestoreError(err, 'No fue posible cargar el historial completo'), 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [userUid, activeOperatorId, isAdmin, showToast]);

  const handleResetToCurrentWeek = useCallback(() => {
    const freshWeek = getMondayToTodayRange();
    setExtraHistoricalOrders([]);
    setExtraHistoricalMovements([]);
    setExtraHistoricalShifts([]);
    setHistoryScope({ mode: 'WEEK', ...freshWeek });
    setPeriodFilter('7D');
    showToast(`Vista restablecida a semana en curso (${freshWeek.label})`);
  }, [showToast]);

  // 3a. Suscripciones bajo demanda por pestaña para Administrador (ahorra cuota diaria de lecturas Firestore)
  useEffect(() => {
    if (!userUid || !activeOperatorId || !isAdmin || !isFirebaseConfigured) {
      setCourierLocations([]);
      return undefined;
    }
    if (activeTab !== 'livemap') return undefined;

    const unsubscribe = onSnapshot(
      getColRef('courierLocations'),
      (snap) => setCourierLocations(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        console.error('Error leyendo ubicaciones GPS:', err);
        showToast(
          `${formatFirestoreError(err, 'Error sincronizando ubicaciones GPS')} (ubicaciones GPS)`,
          'error'
        );
      }
    );

    return () => unsubscribe();
  }, [userUid, activeOperatorId, isAdmin, activeTab, showToast]);

  useEffect(() => {
    if (!userUid || !activeOperatorId || !isAdmin || !isFirebaseConfigured) {
      setSettlements([]);
      return undefined;
    }
    if (activeTab !== 'payroll') return undefined;

    const unsubscribe = onSnapshot(
      getColRef('settlements'),
      (snap) =>
        setSettlements(
          snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
        ),
      (err) => {
        console.error('Error leyendo liquidaciones:', err);
        showToast(
          `${formatFirestoreError(err, 'Error sincronizando liquidaciones')} (liquidaciones)`,
          'error'
        );
      }
    );

    return () => unsubscribe();
  }, [userUid, activeOperatorId, isAdmin, activeTab, showToast]);

  useEffect(() => {
    if (!userUid || !activeOperatorId || !isAdmin || !isFirebaseConfigured) {
      return undefined;
    }
    if (activeTab !== 'payroll' && activeTab !== 'schedules') return undefined;

    const unsubscribe = onSnapshot(
      getColRef('schedules'),
      (snap) => setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        console.error('Error leyendo malla de turnos:', err);
        showToast(
          `${formatFirestoreError(err, 'Error sincronizando malla de turnos')} (malla de turnos)`,
          'error'
        );
      }
    );

    return () => unsubscribe();
  }, [userUid, activeOperatorId, isAdmin, activeTab, showToast]);

  // 3b. Suscripción independiente y acotada para historial de tiempos (activityLogs) solo cuando se abre la vista
  useEffect(() => {
    if (!userUid || !activeOperatorId || !isAdmin || !isFirebaseConfigured) {
      setActivityLogs([]);
      setActivityLogsPermissionDenied(false);
      return undefined;
    }
    if (activeTab !== 'timehistory') return undefined;

    const unsubscribe = onSnapshot(
      query(getColRef('activityLogs'), orderBy('fecha', 'desc'), limit(400)),
      (snap) => {
        setActivityLogsPermissionDenied(false);
        setActivityLogs(
          snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
        );
      },
      (err) => {
        if (err?.code === 'permission-denied') {
          setActivityLogs([]);
          setActivityLogsPermissionDenied(true);
          return;
        }
        console.error('Error leyendo historial de tiempos:', err);
        showToast(
          `${formatFirestoreError(err, 'Error sincronizando historial de tiempos')} (historial de tiempos)`,
          'error'
        );
      }
    );

    return () => unsubscribe();
  }, [userUid, activeOperatorId, isAdmin, activeTab, activityLogsRetryTick, showToast]);

  // 3c. Suscripción independiente y acotada para Notas Rápidas de operación
  useEffect(() => {
    if (!userUid || !activeOperatorId || !isFirebaseConfigured) {
      setQuickNotes([]);
      setQuickNotesPermissionDenied(false);
      return undefined;
    }

    const qNotes = isDomiciliario
      ? query(getColRef('quickNotes'), where('creadoPorId', '==', userUid), limit(100))
      : query(getColRef('quickNotes'), orderBy('fecha', 'desc'), limit(200));

    const unsubscribe = onSnapshot(
      qNotes,
      (snap) => {
        setQuickNotesPermissionDenied(false);
        setQuickNotes(
          snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
        );
      },
      (err) => {
        if (err?.code === 'permission-denied') {
          setQuickNotes([]);
          setQuickNotesPermissionDenied(true);
          return;
        }
        console.error('Error leyendo notas rápidas:', err);
      }
    );

    return () => unsubscribe();
  }, [userUid, activeOperatorId, isDomiciliario, quickNotesRetryTick]);

  // 3d. Reloj + Notificación automática al Administrador cuando la jornada 24h (8:00 a.m.) supera la meta mínima diaria
  useEffect(() => {
    if (!isAdmin) return undefined;
    const id = setInterval(() => setGoalClockTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !activeOperator) return;
    const goalState = computeDailyGoalIncomeBreakdown({
      movements,
      orders,
      referenceDate: new Date(goalClockTick),
      goalAmount: config?.metaVentasDiaria ?? DEFAULT_DAILY_SALES_GOAL
    });
    if (!goalState.reachedGoal || !goalState.window?.windowKey) return;

    const STORAGE_KEY = 'ferco_daily_goal_notified_window';
    try {
      if (typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) === goalState.window.windowKey) {
        return;
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, goalState.window.windowKey);
      }
    } catch {
      // Ignore storage access restrictions
    }

    notifyDailySalesGoalReached({
      totalIngresos: goalState.totalIngresos,
      goalAmount: goalState.goalAmount,
      breakdown: goalState.breakdown,
      windowKey: goalState.window.windowKey
    });
    showToast(
      `🎯 ¡Meta diaria alcanzada! Ingresos jornada: ${formatCOP(goalState.totalIngresos)} (meta ${formatCOP(goalState.goalAmount)})`
    );
  }, [isAdmin, activeOperator, movements, orders, goalClockTick, config?.metaVentasDiaria, showToast]);

  // Alerta recurrente cada 15 min por cada entrega pendiente desde su asignación hasta confirmar entrega
  const DELIVERY_TIME_ALERTS_PREF_KEY = 'ferco_delivery_time_alerts_enabled_v1';
  const [deliveryTimeAlertsEnabled, setDeliveryTimeAlertsEnabled] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = window.localStorage.getItem(DELIVERY_TIME_ALERTS_PREF_KEY);
        if (saved === 'false') return false;
      }
    } catch {
      // Ignore storage access errors
    }
    return true;
  });
  const [deliveryAlertClockTick, setDeliveryAlertClockTick] = useState(0);
  const deliveryAlertNotifiedRef = useRef(null);

  const handleToggleDeliveryTimeAlerts = useCallback(() => {
    setDeliveryTimeAlertsEnabled((prev) => {
      const next = !prev;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(DELIVERY_TIME_ALERTS_PREF_KEY, String(next));
        }
      } catch {
        // Ignore storage restrictions
      }
      showToast(
        next
          ? 'Alertas de tiempo de entrega activadas (cada 15 min)'
          : 'Alertas de tiempo de entrega desactivadas',
        next ? 'success' : 'warning'
      );
      return next;
    });
  }, [showToast]);

  useEffect(() => {
    if (!activeOperator || !deliveryTimeAlertsEnabled) return undefined;
    const timer = setInterval(() => {
      setDeliveryAlertClockTick((t) => t + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, [activeOperator, deliveryTimeAlertsEnabled]);

  const overduePendingAlerts = useMemo(() => {
    if (!activeOperator || !deliveryTimeAlertsEnabled) return [];
    const { overdueOrders } = collectDueDeliveryPendingAlerts(orders, {
      nowMs: Date.now(),
      notifiedMap: {},
      intervalMinutes: DELIVERY_PENDING_ALERT_INTERVAL_MINUTES,
      isDom: isDomiciliario,
      operatorId: activeOperator.id
    });
    return overdueOrders;
  }, [activeOperator, deliveryTimeAlertsEnabled, orders, isDomiciliario, deliveryAlertClockTick]);

  useEffect(() => {
    if (!activeOperator || !deliveryTimeAlertsEnabled || orders.length === 0) return;
    const STORAGE_KEY = 'ferco_delivery_15m_alerts_v1';
    let notifiedMap = deliveryAlertNotifiedRef.current;
    if (!notifiedMap) {
      try {
        const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
        notifiedMap = raw ? JSON.parse(raw) : {};
      } catch {
        notifiedMap = {};
      }
      if (!notifiedMap || typeof notifiedMap !== 'object') notifiedMap = {};
      deliveryAlertNotifiedRef.current = notifiedMap;
    }

    const { newlyDueAlerts, activeIds } = collectDueDeliveryPendingAlerts(orders, {
      nowMs: Date.now(),
      notifiedMap,
      intervalMinutes: DELIVERY_PENDING_ALERT_INTERVAL_MINUTES,
      isDom: isDomiciliario,
      operatorId: activeOperator.id
    });

    // Limpiar del mapa pedidos ya entregados o anulados
    let mapChanged = false;
    Object.keys(notifiedMap).forEach((id) => {
      if (!activeIds.has(id)) {
        delete notifiedMap[id];
        mapChanged = true;
      }
    });

    if (newlyDueAlerts.length > 0) {
      newlyDueAlerts.forEach(({ order, elapsedMinutes, milestone }) => {
        notifiedMap[order.id] = milestone;
        mapChanged = true;
      });
      const top = newlyDueAlerts[0];
      notifyPendingDeliveryReminder(top.order, top.elapsedMinutes, top.milestone);
      if (newlyDueAlerts.length === 1) {
        showToast(
          `⏰ Alerta 15m: ${top.order.consecutivo || 'Pedido'} (${top.order.clienteNombre || 'Cliente'}) lleva ${top.elapsedMinutes} min pendiente`,
          'warning'
        );
      } else {
        showToast(
          `⏰ Alerta 15m: ${newlyDueAlerts.length} entregas llevan más de 15 min pendientes (${top.order.consecutivo}: ${top.elapsedMinutes} min)`,
          'warning'
        );
      }
    }

    if (mapChanged) {
      deliveryAlertNotifiedRef.current = { ...notifiedMap };
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(notifiedMap));
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }, [activeOperator, deliveryTimeAlertsEnabled, orders, isDomiciliario, deliveryAlertClockTick, showToast]);

  const pendingQuickNotesCount = useMemo(
    () => quickNotes.filter((n) => n.estado !== 'PROCESADA').length,
    [quickNotes]
  );

  const handleSendQuickNotesToBulk = useCallback((selectedNotes) => {
    const list = Array.isArray(selectedNotes) ? selectedNotes : [];
    if (list.length === 0) return;
    const rows = convertQuickNotesToBulkRows(list);
    setQuickNotesOpen(false);
    setBulkBridgeState({
      isOpen: true,
      rows,
      sourceLabel: `Notas Rápidas (${list.length} ${list.length === 1 ? 'registro' : 'registros'})`,
      noteIds: list.map((n) => n.id).filter(Boolean)
    });
  }, []);

  const handleBulkBridgeComplete = useCallback(async () => {
    const rawIds = bulkBridgeState.noteIds || [];
    if (!activeOperator || rawIds.length === 0) return;
    const pendingIdSet = new Set(
      quickNotes.filter((n) => n.estado !== 'PROCESADA').map((n) => n.id)
    );
    const ids = rawIds.filter((id) => pendingIdSet.has(id));
    if (ids.length === 0) return;
    const nowIso = new Date().toISOString();
    try {
      const batch = writeBatch(db);
      ids.forEach((id) => {
        batch.update(getDocRef('quickNotes', id), {
          estado: 'PROCESADA',
          procesadaAt: nowIso,
          procesadaPor: String(activeOperator.nombre || 'Operador').slice(0, 120)
        });
      });
      await batch.commit();
    } catch (err) {
      console.warn('No se pudieron marcar notas rápidas como procesadas:', err);
    }
  }, [bulkBridgeState.noteIds, activeOperator, quickNotes]);

  const shiftControls = useCourierShiftAndLocation({
    user,
    activeOperator,
    isDomiciliario,
    shifts,
    orders,
    config,
    showToast
  });

  const dispatcherShiftControls = useDispatcherShift({
    user,
    activeOperator,
    isDespachador,
    shifts,
    schedules,
    config,
    showToast
  });

  const handleLogin = useCallback(async (email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase no está configurado. Revisa src/firebase.js');
    }
    setSessionNotice('');
    await ensureMemoryAuthPersistence();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const handleResetPassword = useCallback(async (email) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase no está configurado.');
    }
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const handleSelectSessionRole = useCallback(
    async (chosenRole) => {
      if (!user || !ownProfile || !ownAssignedRoles.includes(chosenRole)) {
        showToast('El perfil seleccionado no está autorizado para tu cuenta', 'warning');
        return;
      }
      setRoleSwitchBusy(true);
      try {
        if (ownProfile.rol !== chosenRole) {
          await updateDoc(getDocRef('staff', user.uid), { rol: chosenRole });
        }
        setSelectedSessionRole(chosenRole);
      } catch (err) {
        console.error('Error activando perfil de sesión:', err);
        if (err?.code === 'permission-denied') {
          showToast(
            `Falta publicar las reglas actualizadas de Firestore (firestore.rules) en Firebase Console para permitir cambiar al perfil ${chosenRole}. Mientras tanto puedes ingresar como ${ownProfile.rol}.`,
            'error'
          );
        } else {
          showToast(
            formatFirestoreError(
              err,
              'No fue posible activar el perfil seleccionado.',
              'Activar perfil'
            ),
            'error'
          );
        }
      } finally {
        setRoleSwitchBusy(false);
      }
    },
    [user, ownProfile, ownAssignedRoles, showToast]
  );

  const handleLogout = useCallback(
    async (reasonOrEvent) => {
      const reasonNotice = typeof reasonOrEvent === 'string' ? reasonOrEvent : '';
      try {
        if (activeOperator) {
          await logSystemActivity({
            operator: activeOperator,
            accion: 'CIERRE_SESION',
            categoria: 'SESION',
            descripcion: reasonNotice
              ? `Cierre automático por inactividad (${activeOperator.rol})`
              : `Cierre manual de sesión (${activeOperator.rol})`,
            config
          });
        }
        await shiftControls.stopGpsAndMarkInactive();
        await signOut(auth);
        setSelectedSessionRole(null);
        setMobileMenuOpen(false);
        setSessionNotice(reasonNotice);
        showToast(reasonNotice || 'Sesión cerrada correctamente', 'warning');
      } catch (err) {
        console.error('Error cerrando sesión:', err);
        showToast('No fue posible cerrar la sesión', 'error');
      }
    },
    [activeOperator, config, shiftControls, showToast]
  );

  useInactivityLogout({
    enabled: Boolean(activeOperator),
    timeoutMinutes: config?.inactividadMinutos ?? DEFAULT_INACTIVITY_MINUTES,
    onWarn: (remainingSeconds) => {
      showToast(
        `Tu sesión se cerrará en ${remainingSeconds} s por inactividad. Toca la pantalla para continuar.`,
        'warning'
      );
    },
    onExpire: (mins) => {
      handleLogout(
        `Tu sesión se cerró automáticamente por inactividad (${mins} min). Ingresa nuevamente tus credenciales.`
      );
    }
  });

  const filteredMovements = useMemo(
    () => movements.filter((m) => isWithinPeriod(m.fecha, periodFilter)),
    [movements, periodFilter]
  );

  const filteredOrders = useMemo(
    () => orders.filter((o) => isWithinPeriod(o.fecha, periodFilter)),
    [orders, periodFilter]
  );

  const kpis = useMemo(
    () => computeFinancialKpis(filteredMovements, clients, suppliers),
    [filteredMovements, clients, suppliers]
  );

  const handleExportCSV = useCallback(
    (sourceMovements = filteredMovements, suffix = periodFilter) => {
      const headers = [
        'Consecutivo',
        'Fecha',
        'Tipo',
        'Descripcion',
        'Observaciones',
        'Medio Pago',
        'Monto Total',
        'Reposicion',
        'Costos Operativos',
        'Utilidades',
        'Responsable',
        'Rol'
      ];
      const rows = sourceMovements.map((m) => [
        m.consecutivo || m.id || '',
        formatDateTime(m.fecha),
        m.tipo || '',
        m.descripcion || '',
        m.observaciones || '',
        m.medioPago || '',
        Number(m.monto) || 0,
        Number(m.costoReposicion) || 0,
        Number(m.montoOperativo) || 0,
        Number(m.montoUtilidad) || 0,
        m.usuario || '',
        m.rol || ''
      ]);

      const csvContent = buildCsvContent(headers, rows);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `FERCO_FARMA_Reporte_${suffix}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Reporte CSV descargado');
    },
    [filteredMovements, periodFilter, showToast]
  );

  const pendingNoveltiesCount = useMemo(
    () => orders.filter((o) => o.novedadPendiente && o.estado !== 'Anulado').length,
    [orders]
  );

  const navItems = useMemo(() => {
    if (!activeOperator) return [];
    const all = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Administrador'] },
      { id: 'pos', label: 'Despachos', icon: ShoppingCart, roles: ['Administrador', 'Despachador'] },
      {
        id: 'deliveries',
        label: isDomiciliario ? 'Mis Entregas' : 'Entregas',
        icon: Truck,
        roles: ['Administrador', 'Despachador', 'Domiciliario'],
        badge: isAdmin || isDespachador ? pendingNoveltiesCount : 0
      },
      {
        id: 'schedules',
        label: isAdmin ? 'Malla de Turnos' : 'Mi Horario',
        icon: CalendarDays,
        roles: ['Administrador', 'Despachador', 'Domiciliario']
      },
      { id: 'livemap', label: 'Mapa en Vivo', icon: MapPin, roles: ['Administrador'] },
      { id: 'payroll', label: 'Liquidación Nómina', icon: Coins, roles: ['Administrador'] },
      {
        id: 'finance',
        label: isAdmin ? 'Caja y Gastos' : 'Gastos',
        icon: Wallet,
        roles: ['Administrador', 'Despachador']
      },
      {
        id: 'credits',
        label: isAdmin ? 'Créditos y Cruces' : 'Cobro Créditos',
        icon: ArrowLeftRight,
        roles: ['Administrador', 'Despachador']
      },
      {
        id: 'masters',
        label: isAdmin ? 'Inventario y Maestros' : 'Inventario y Clientes',
        icon: Package,
        roles: ['Administrador', 'Despachador']
      },
      { id: 'audit', label: 'Libro Auditoría', icon: FileText, roles: ['Administrador'] },
      { id: 'timehistory', label: 'Historial Tiempos', icon: History, roles: ['Administrador'] },
      { id: 'users', label: 'Usuarios y Roles', icon: Users, roles: ['Administrador'] },
      { id: 'settings', label: 'Configuración', icon: Settings, roles: ['Administrador'] }
    ];
    return all.filter((item) => item.roles.includes(activeOperator.rol));
  }, [activeOperator, isAdmin, isDespachador, isDomiciliario, pendingNoveltiesCount]);

  // Asegurar que la pestaña activa siempre corresponda al rol autenticado
  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((item) => item.id === activeTab)) {
      setActiveTab(navItems[0].id);
    }
  }, [navItems, activeTab]);

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen bg-[#070812] flex flex-col items-center justify-center p-4 text-slate-200">
        <RefreshCw className="w-10 h-10 text-purple-500 animate-spin mb-3" />
        <p className="font-semibold tracking-wide">Iniciando FERCO FARMA ERP...</p>
      </div>
    );
  }

  if (!activeOperator) {
    return (
      <>
        <Toast toast={toast} onClose={() => setToast(null)} />
        <LoginScreen
          user={user}
          ownProfile={ownProfile}
          assignedRoles={ownAssignedRoles}
          profileError={profileError}
          sessionNotice={sessionNotice}
          roleSwitchBusy={roleSwitchBusy}
          onLogin={handleLogin}
          onSelectRole={handleSelectSessionRole}
          onResetPassword={handleResetPassword}
          onLogout={handleLogout}
          showToast={showToast}
        />
      </>
    );
  }

  const effectiveStaff = staffList.length ? staffList : [activeOperator];

  return (
    <div className="min-h-screen bg-[#070812] text-slate-100 flex flex-col md:flex-row font-sans selection:bg-purple-600 selection:text-white">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <aside className="hidden md:flex md:w-64 lg:w-72 bg-[#0b0d21] border-r border-purple-500/20 flex-col shrink-0 sticky top-0 h-screen">
        <div className="p-5 border-b border-purple-500/15">
          <FercoLogo size="md" showText />
          <div className="mt-4 bg-[#161a38]/90 rounded-xl p-3 border border-purple-500/25 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{activeOperator.nombre}</p>
              <span className="inline-block mt-0.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-gradient-to-r from-purple-600/30 to-orange-500/30 text-orange-300 border border-orange-500/30">
                {activeOperator.rol}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Cerrar Sesión"
              aria-label="Cerrar Sesión"
              className="p-2 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 hover:text-rose-300 transition shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white shadow-lg shadow-purple-700/30 border border-purple-400/30'
                    : 'text-slate-400 hover:bg-[#161a38] hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-orange-300' : ''}`} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge > 0 && (
                  <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-rose-500 text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-purple-500/15 text-xs text-slate-400 space-y-2">
          <button
            type="button"
            onClick={() => setQuickNotesOpen(true)}
            className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-xs font-extrabold flex items-center justify-between gap-2 transition"
          >
            <span className="inline-flex items-center gap-1.5">
              <StickyNote className="w-4 h-4 text-amber-400 shrink-0" /> Notas Rápidas
            </span>
            {pendingQuickNotesCount > 0 && (
              <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-amber-500 text-slate-950">
                {pendingQuickNotesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleToggleDeliveryTimeAlerts}
            title={
              deliveryTimeAlertsEnabled
                ? 'Desactivar notificaciones de tiempo transcurrido en entregas (cada 15 min)'
                : 'Activar notificaciones de tiempo transcurrido en entregas (cada 15 min)'
            }
            className={`w-full py-1.5 px-2.5 rounded-lg border text-[11px] font-bold flex items-center justify-between gap-1.5 transition ${
              deliveryTimeAlertsEnabled
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/35 text-amber-200'
                : 'bg-slate-800/70 hover:bg-slate-800 border-slate-600/50 text-slate-400'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              {deliveryTimeAlertsEnabled ? (
                <Bell className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="truncate">Alertas tiempo (15m)</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                deliveryTimeAlertsEnabled
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-700 text-slate-300'
              }`}
            >
              {deliveryTimeAlertsEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
          {notificationState === 'granted' && (
            <button
              type="button"
              onClick={() => sendTestPushNotification(activeOperator.rol)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5"
            >
              <Bell className="w-3.5 h-3.5" /> Push activo · Probar alerta
            </button>
          )}
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              En línea · {config.nombreBodega || 'FERCO FARMA'} · {APP_VERSION}
            </span>
            {isAdmin && (
              <span className="text-orange-300/90 font-semibold">
                {config.porcentajeOperativo}/{config.porcentajeUtilidad}%
              </span>
            )}
          </div>
        </div>
      </aside>

      <header className="md:hidden bg-[#0b0d21]/95 backdrop-blur-md border-b border-purple-500/20 px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <FercoLogo size="sm" showText />
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
            {APP_VERSION}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickNotesOpen(true)}
            title="Notas Rápidas de Operación"
            aria-label="Notas Rápidas"
            className="relative p-2 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/35"
          >
            <StickyNote className="w-4 h-4" />
            {pendingQuickNotesCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black flex items-center justify-center">
                {pendingQuickNotesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleToggleDeliveryTimeAlerts}
            title={
              deliveryTimeAlertsEnabled
                ? 'Alertas de tiempo de entrega activas (toca para desactivar)'
                : 'Alertas de tiempo de entrega desactivadas (toca para activar)'
            }
            aria-label={
              deliveryTimeAlertsEnabled
                ? 'Desactivar alertas de tiempo de entrega'
                : 'Activar alertas de tiempo de entrega'
            }
            className={`p-2 rounded-lg border transition ${
              deliveryTimeAlertsEnabled
                ? 'bg-amber-500/15 text-amber-300 border-amber-400/35'
                : 'bg-slate-800/80 text-slate-400 border-slate-600/50'
            }`}
          >
            {deliveryTimeAlertsEnabled ? (
              <Clock className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4" />
            )}
          </button>
          {notificationState === 'granted' ? (
            <button
              type="button"
              onClick={() => sendTestPushNotification(activeOperator.rol)}
              title="Probar notificación push"
              aria-label="Probar notificación push"
              className="p-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
            >
              <Bell className="w-4 h-4" />
            </button>
          ) : (
            notificationState === 'default' && (
              <button
                type="button"
                onClick={handleRequestNotifications}
                title="Activar notificaciones push"
                aria-label="Activar notificaciones push"
                className="p-2 rounded-lg bg-purple-600/25 text-purple-200 border border-purple-500/35"
              >
                <Bell className="w-4 h-4" />
              </button>
            )
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Cerrar Sesión"
            aria-label="Cerrar Sesión"
            className="p-2 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/20"
          >
            <LogOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menú"
            className="p-2 rounded-lg bg-[#161a38] text-slate-200 border border-purple-500/25"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-black/75 backdrop-blur-sm flex justify-end"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 bg-[#0b0d21] border-l border-purple-500/25 text-white h-full p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <span className="font-bold text-base">Menú {config.nombreBodega || 'FERCO FARMA'}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="p-1.5 rounded-lg bg-[#161a38]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mb-4 bg-[#161a38] rounded-xl p-3 border border-purple-500/20">
              <p className="text-xs font-bold text-white">{activeOperator.nombre}</p>
              <p className="text-[11px] text-orange-300 font-semibold">{activeOperator.rol}</p>
            </div>
            <div className="space-y-1 flex-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold ${
                      activeTab === item.id
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-300 hover:bg-[#161a38]'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.badge > 0 && (
                      <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-rose-500 text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="pt-3 mt-3 border-t border-purple-500/15 space-y-2">
              <button
                type="button"
                onClick={handleToggleDeliveryTimeAlerts}
                className={`w-full py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition ${
                  deliveryTimeAlertsEnabled
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                    : 'bg-slate-800/80 border-slate-600/50 text-slate-300'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {deliveryTimeAlertsEnabled ? (
                    <Bell className="w-4 h-4 text-amber-300" />
                  ) : (
                    <BellOff className="w-4 h-4 text-slate-400" />
                  )}
                  Alertas tiempo (15m)
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                    deliveryTimeAlertsEnabled
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {deliveryTimeAlertsEnabled ? 'ACTIVO' : 'INACTIVO'}
                </span>
              </button>
              <p className="text-[11px] text-slate-400 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Versión instalada
                </span>
                <span className="font-bold text-emerald-300">{APP_VERSION}</span>
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2.5 bg-rose-500/15 text-rose-300 border border-rose-500/30 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" /> Cerrar Sesión
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 md:pb-8 max-w-7xl w-full mx-auto overflow-x-hidden">
        {notificationState && notificationState !== 'granted' && notificationState !== 'unsupported' && (
          <div className="mb-5 bg-purple-500/15 border border-purple-500/35 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-purple-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-orange-400 shrink-0" />
              {notificationState === 'denied'
                ? 'Las notificaciones del navegador están bloqueadas; habilítalas en el candado de la barra de dirección para recibir alertas en tiempo real.'
                : isDomiciliario
                  ? 'Activa las notificaciones push para enterarte al instante cuando te asignen pedidos, modifiquen tu entrega o actualicen tu horario.'
                  : isAdmin
                    ? 'Activa las notificaciones push para enterarte al instante de nuevos despachos, entregas, novedades e inicio/fin de turno de domiciliarios.'
                    : 'Activa las notificaciones push para recibir alertas inmediatas de entregas, novedades, cambios en pedidos y horarios.'}
            </span>
            {notificationState !== 'denied' && (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold shrink-0"
              >
                Activar Alertas Push
              </button>
            )}
          </div>
        )}

        {isDespachador && (
          <div className="mb-5 bg-[#0f1229] border border-purple-500/30 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-purple-300">
                  <Clock className="w-3.5 h-3.5 text-orange-400" />
                  Control de Turno · Despachador
                </span>
                {dispatcherShiftControls.activeShift ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    Turno activo
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-700/60 text-slate-300">
                    Sin turno activo
                  </span>
                )}
                <span className="text-[11px] font-semibold text-orange-300">
                  {formatCOP(dispatcherShiftControls.hourlyRate)}/h
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <span>
                  Malla hoy:{' '}
                  <strong className={dispatcherShiftControls.todaySchedule?.parsed ? 'text-white' : 'text-amber-300'}>
                    {dispatcherShiftControls.todaySchedule?.parsed
                      ? `${dispatcherShiftControls.todaySchedule.rawValue} (${dispatcherShiftControls.todaySchedule.parsed.durationHours.toFixed(1)} h)`
                      : 'Sin turno programado'}
                  </strong>
                </span>
                {dispatcherShiftControls.activeShift && dispatcherShiftControls.activeEvaluation && (
                  <>
                    <span>
                      Inicio:{' '}
                      <strong className="text-white">
                        {formatDateTime(dispatcherShiftControls.activeShift.inicioAt)}
                      </strong>
                    </span>
                    <span>
                      Transcurrido:{' '}
                      <strong className="text-emerald-300">
                        {dispatcherShiftControls.activeEvaluation.horasTrabajadas.toFixed(2)} h
                      </strong>
                    </span>
                    {dispatcherShiftControls.activeEvaluation.horasProgramadas > 0 && (
                      <span>
                        Dentro de horario:{' '}
                        <strong className="text-purple-200">
                          {dispatcherShiftControls.activeEvaluation.horasPagables.toFixed(2)} /{' '}
                          {dispatcherShiftControls.activeEvaluation.horasProgramadas.toFixed(2)} h
                        </strong>
                      </span>
                    )}
                    {dispatcherShiftControls.activeEvaluation.minutosTarde > 1 && (
                      <span className="text-amber-300 font-semibold">
                        Llegada +{dispatcherShiftControls.activeEvaluation.minutosTarde} min tarde
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {dispatcherShiftControls.activeShift ? (
                <button
                  type="button"
                  disabled={dispatcherShiftControls.shiftBusy}
                  onClick={dispatcherShiftControls.endShift}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg shadow-rose-900/30"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  {dispatcherShiftControls.shiftBusy ? 'Finalizando...' : 'Finalizar Turno'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={dispatcherShiftControls.shiftBusy}
                  onClick={dispatcherShiftControls.startShift}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg shadow-emerald-900/30"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {dispatcherShiftControls.shiftBusy ? 'Iniciando...' : 'Iniciar Turno'}
                </button>
              )}
            </div>
          </div>
        )}

        {overduePendingAlerts.length > 0 && (
          <div className="mb-4 rounded-2xl border border-amber-400/50 bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-amber-500/15 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg shadow-amber-950/30">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/25 border border-amber-400/40 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4 text-amber-300 animate-pulse" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-amber-200">
                  ⏰ {overduePendingAlerts.length}{' '}
                  {overduePendingAlerts.length === 1
                    ? 'entrega pendiente supera los 15 min'
                    : 'entregas pendientes superan los 15 min'}
                  <span className="ml-2 text-[10px] font-semibold text-amber-300/80">
                    (recordatorio automático cada 15 min hasta confirmar entrega)
                  </span>
                </p>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {overduePendingAlerts.slice(0, 4).map(({ order, elapsedMinutes, severity }) => (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => {
                        setActiveTab('deliveries');
                        setFocusedOrderId(order.id);
                      }}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-colors ${
                        severity === 'critical'
                          ? 'bg-rose-500/25 border-rose-400/50 text-rose-100 hover:bg-rose-500/35'
                          : 'bg-amber-500/20 border-amber-400/40 text-amber-100 hover:bg-amber-500/30'
                      }`}
                    >
                      {order.consecutivo || 'Pedido'} · {elapsedMinutes} min ·{' '}
                      {order.domiciliario || 'Sin asignar'}
                    </button>
                  ))}
                  {overduePendingAlerts.length > 4 && (
                    <span className="text-[11px] font-semibold text-amber-200/80 self-center">
                      +{overduePendingAlerts.length - 4} más
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={handleToggleDeliveryTimeAlerts}
                className="px-3 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-amber-400/35 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <BellOff className="w-3.5 h-3.5" /> Desactivar alertas
              </button>
              {activeTab !== 'deliveries' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('deliveries')}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black"
                >
                  Ver Entregas
                </button>
              )}
            </div>
          </div>
        )}

        {(isAdmin || isDespachador) && (
          <HistoryScopeBar
            historyScope={historyScope}
            historyLoading={historyLoading}
            isAdmin={isAdmin}
            ordersCount={orders.length}
            movementsCount={movements.length}
            onLoadPreviousWeek={handleLoadPreviousWeek}
            onLoadCustomRange={handleLoadCustomHistoryRange}
            onLoadAllHistory={handleLoadAllHistory}
            onResetToCurrentWeek={handleResetToCurrentWeek}
          />
        )}

        {activeTab === 'dashboard' && isAdmin && (
          <ViewErrorBoundary viewName="Dashboard">
            <Suspense
              fallback={
                <div className="py-16 flex flex-col items-center justify-center text-slate-400">
                  <RefreshCw className="w-7 h-7 text-purple-500 animate-spin mb-2" />
                  <span className="text-sm">Cargando gráficos financieros...</span>
                </div>
              }
            >
              <DashboardView
                kpis={kpis}
                orders={filteredOrders}
                allOrders={orders}
                products={products}
                suppliers={suppliers}
                movements={movements}
                periodFilter={periodFilter}
                setPeriodFilter={setPeriodFilter}
                onExportCSV={handleExportCSV}
                config={config}
                activeOperator={activeOperator}
                showToast={showToast}
              />
            </Suspense>
          </ViewErrorBoundary>
        )}

        {activeTab === 'pos' && (isAdmin || isDespachador) && (
          <DispatchPOSView
            products={products}
            clients={clients}
            staff={effectiveStaff}
            orders={orders}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'deliveries' && (
          <DeliveriesView
            orders={
              isDomiciliario
                ? orders.filter((o) => isOrderAssignedToCourier(o, activeOperator.id))
                : orders
            }
            movements={movements}
            products={products}
            clients={clients}
            staff={effectiveStaff}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
            activeShift={shiftControls.activeShift}
            shiftControls={shiftControls}
            courierShifts={shifts}
            focusedOrderId={focusedOrderId}
            onConsumeFocusedOrder={() => setFocusedOrderId(null)}
            deliveryTimeAlertsEnabled={deliveryTimeAlertsEnabled}
            onToggleDeliveryTimeAlerts={handleToggleDeliveryTimeAlerts}
          />
        )}

        {activeTab === 'livemap' && isAdmin && (
          <ViewErrorBoundary viewName="Mapa en Vivo">
            <LiveMapView
              courierLocations={courierLocations}
              staff={effectiveStaff}
              shifts={shifts}
              orders={orders}
              config={config}
              activeOperator={activeOperator}
              showToast={showToast}
            />
          </ViewErrorBoundary>
        )}

        {activeTab === 'payroll' && isAdmin && (
          <CourierPayrollView
            staff={effectiveStaff}
            shifts={shifts}
            orders={orders}
            settlements={settlements}
            movements={movements}
            schedules={schedules}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'schedules' && (
          <SchedulesView
            staff={effectiveStaff}
            schedules={schedules}
            activeOperator={activeOperator}
            isAdmin={isAdmin}
            config={config}
            showToast={showToast}
          />
        )}

        {activeTab === 'finance' && (isAdmin || isDespachador) && (
          <FinanceView
            kpis={kpis}
            config={config}
            movements={movements}
            orders={orders}
            suppliers={suppliers}
            periodFilter={periodFilter}
            setPeriodFilter={setPeriodFilter}
            activeOperator={activeOperator}
            historyScope={historyScope}
            historyLoading={historyLoading}
            onLoadDateRange={handleLoadCustomHistoryRange}
            onLoadAllHistory={handleLoadAllHistory}
            showToast={showToast}
          />
        )}

        {activeTab === 'credits' && (isAdmin || isDespachador) && (
          <CreditsAndCrossingsView
            clients={clients}
            suppliers={suppliers}
            products={products}
            orders={orders}
            movements={movements}
            config={config}
            activeOperator={activeOperator}
            isAdmin={isAdmin}
            showToast={showToast}
          />
        )}

        {activeTab === 'masters' && (isAdmin || isDespachador) && (
          <MastersView
            products={products}
            clients={clients}
            suppliers={suppliers}
            orders={orders}
            movements={movements}
            isAdmin={isAdmin}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'audit' && isAdmin && (
          <AuditLedgerView
            movements={movements}
            onExportCSV={handleExportCSV}
            config={config}
            activeOperator={activeOperator}
            isAdmin={isAdmin}
            showToast={showToast}
          />
        )}

        {activeTab === 'timehistory' && isAdmin && (
          <ViewErrorBoundary viewName="Historial de Tiempos">
            <Suspense
              fallback={
                <div className="py-16 flex flex-col items-center justify-center text-slate-400">
                  <RefreshCw className="w-7 h-7 text-purple-500 animate-spin mb-2" />
                  <span className="text-sm">Cargando historial de tiempos y mapa GPS...</span>
                </div>
              }
            >
              <TimeHistoryView
                activityLogs={activityLogs}
                staff={effectiveStaff}
                config={config}
                showToast={showToast}
                permissionDenied={activityLogsPermissionDenied}
                onRetrySync={() => setActivityLogsRetryTick((n) => n + 1)}
              />
            </Suspense>
          </ViewErrorBoundary>
        )}

        {activeTab === 'users' && isAdmin && (
          <UsersManagementView
            staff={effectiveStaff}
            activeOperator={activeOperator}
            config={config}
            showToast={showToast}
          />
        )}

        {activeTab === 'settings' && isAdmin && (
          <SettingsView config={config} activeOperator={activeOperator} showToast={showToast} />
        )}
      </main>

      <QuickNotesModal
        isOpen={quickNotesOpen}
        onClose={() => setQuickNotesOpen(false)}
        notes={quickNotes}
        products={products}
        clients={clients}
        staff={effectiveStaff}
        activeOperator={activeOperator}
        showToast={showToast}
        onSendToBulkImport={isAdmin || isDespachador ? handleSendQuickNotesToBulk : null}
        permissionDenied={quickNotesPermissionDenied}
        onRetrySync={() => setQuickNotesRetryTick((n) => n + 1)}
      />

      {(isAdmin || isDespachador) && (
        <BulkDispatchImportModal
          isOpen={bulkBridgeState.isOpen}
          onClose={() =>
            setBulkBridgeState({ isOpen: false, rows: [], sourceLabel: '', noteIds: [] })
          }
          products={products}
          clients={clients}
          staff={effectiveStaff}
          orders={orders}
          config={config}
          activeOperator={activeOperator}
          showToast={showToast}
          initialRawRows={bulkBridgeState.rows}
          initialSourceLabel={bulkBridgeState.sourceLabel}
          onImportComplete={handleBulkBridgeComplete}
        />
      )}

      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-[#0b0d21]/95 backdrop-blur-md border-t border-purple-500/20 px-2 py-1.5 flex justify-around items-center z-30">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center py-1 px-2 rounded-xl transition ${
                active ? 'text-orange-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5 truncate max-w-[64px]">
                {item.label}
              </span>
              {item.badge > 0 && (
                <span className="absolute -top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}