import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowLeftRight,
  Bell,
  CalendarDays,
  Coins,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  X
} from 'lucide-react';
import { auth, getColRef, getDocRef, isFirebaseConfigured } from './firebase';
import {
  APP_VERSION,
  buildCsvContent,
  compareByDateDesc,
  computeFinancialKpis,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  isWithinPeriod
} from './utils';
import {
  getNotificationStatus,
  notifyCourierOrderEvent,
  notifyNewOrderAssigned,
  notifyStaffOrderUpdate,
  registerServiceWorker,
  requestNotificationPermission
} from './utils/notifications';
import { useCourierShiftAndLocation } from './hooks/useCourierShiftAndLocation';
import { FercoLogo, Toast } from './components/ui';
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

const DashboardView = lazy(() => import('./views/DashboardView'));
const LiveMapView = lazy(() => import('./views/LiveMapView'));

const VALID_ROLES = ['Administrador', 'Despachador', 'Domiciliario'];

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const [ownProfile, setOwnProfile] = useState(null);
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState(null);

  const [config, setConfig] = useState({
    nombreBodega: 'FERCO FARMA',
    porcentajeOperativo: 60,
    porcentajeUtilidad: 40,
    tarifaTurnoNoche: 50000,
    tarifaTurnoMadrugada: 70000,
    nitBodega: '',
    telefonoBodega: '',
    direccionBodega: '',
    pieComprobante: ''
  });
  const [staffList, setStaffList] = useState([]);
  const [products, setProducts] = useState([]);
  const [clients, setClients] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [movements, setMovements] = useState([]);
  const [courierLocations, setCourierLocations] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [schedules, setSchedules] = useState([]);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [periodFilter, setPeriodFilter] = useState('MONTH');
  const [toast, setToast] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationState, setNotificationState] = useState(() => getNotificationStatus());
  const toastTimerRef = useRef(null);
  const knownCourierOrdersRef = useRef(null);
  const knownStaffOrdersRef = useRef(null);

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
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleRequestNotifications = useCallback(async () => {
    const result = await requestNotificationPermission();
    setNotificationState(result);
    if (result === 'granted') {
      showToast('Notificaciones push activadas');
    } else if (result === 'denied') {
      showToast('Permiso de notificaciones bloqueado en el navegador', 'warning');
    }
  }, [showToast]);

  // 1. Sesión de Firebase Authentication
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
      setStaffList([]);
      knownCourierOrdersRef.current = null;
      knownStaffOrdersRef.current = null;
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

  const activeOperator = useMemo(() => {
    if (!user || !profileReady || !ownProfile) return null;
    const isValidProfile =
      ownProfile.id === user.uid &&
      ownProfile.uid === user.uid &&
      ownProfile.activo !== false &&
      VALID_ROLES.includes(ownProfile.rol);
    return isValidProfile ? ownProfile : null;
  }, [user, profileReady, ownProfile]);

  const isAdmin = activeOperator?.rol === 'Administrador';
  const isDespachador = activeOperator?.rol === 'Despachador';
  const isDomiciliario = activeOperator?.rol === 'Domiciliario';

  // 3. Suscripciones en tiempo real según el rol autorizado en Firestore
  useEffect(() => {
    if (!user || !activeOperator || !isFirebaseConfigured) {
      setStaffList([]);
      setProducts([]);
      setClients([]);
      setSuppliers([]);
      setOrders([]);
      setMovements([]);
      setCourierLocations([]);
      setShifts([]);
      setSettlements([]);
      setSchedules([]);
      knownCourierOrdersRef.current = null;
      knownStaffOrdersRef.current = null;
      return undefined;
    }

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
            setConfig({
              nombreBodega: 'FERCO FARMA',
              porcentajeOperativo: 60,
              porcentajeUtilidad: 40,
              tarifaTurnoNoche: 50000,
              tarifaTurnoMadrugada: 70000,
              nitBodega: '',
              telefonoBodega: '',
              direccionBodega: '',
              pieComprobante: '',
              ...snap.data()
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
          (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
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
      knownCourierOrdersRef.current = null;
      unsubs.push(
        onSnapshot(
          query(getColRef('orders'), where('domiciliarioId', '==', user.uid)),
          (snap) => {
            const assigned = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);

            const prevMap = knownCourierOrdersRef.current;
            const nextMap = new Map();
            for (const order of assigned) {
              nextMap.set(order.id, {
                estado: order.estado,
                ordenRuta: Number(order.ordenRuta) || 0,
                soporteCargadoEnBodega: Boolean(order.soporteCargadoEnBodega)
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
            setOrders(assigned);
          },
          onErr('entregas asignadas')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('shifts'), where('domiciliarioId', '==', user.uid)),
          (snap) =>
            setShifts(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
            ),
          onErr('turnos')
        )
      );
      unsubs.push(
        onSnapshot(
          query(getColRef('schedules'), where('uid', '==', user.uid)),
          (snap) => setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('horario semanal')
        )
      );
    } else {
      knownStaffOrdersRef.current = null;
      unsubs.push(
        onSnapshot(
          getColRef('orders'),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);

            const prevMap = knownStaffOrdersRef.current;
            const nextMap = new Map();
            for (const order of list) {
              nextMap.set(order.id, {
                estado: order.estado,
                novedadPendiente: Boolean(order.novedadPendiente),
                excedenteSaldoAFavor: Number(order.excedenteSaldoAFavor) || 0
              });
              if (!prevMap) continue;
              const prev = prevMap.get(order.id);
              if (!prev || order.ultimoCambioPorId === user.uid) continue;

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
              } else if (order.estado !== prev.estado) {
                notifyStaffOrderUpdate(order, 'ESTADO');
                showToast(
                  `Pedido ${order.consecutivo} cambió a ${order.estado} (${order.domiciliario || 'Entrega'})`
                );
              }
            }
            knownStaffOrdersRef.current = nextMap;
            setOrders(list);
          },
          onErr('pedidos')
        )
      );
    }

    if (isDespachador) {
      unsubs.push(
        onSnapshot(
          query(getColRef('schedules'), where('uid', '==', user.uid)),
          (snap) => setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('horario semanal')
        )
      );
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
      unsubs.push(
        onSnapshot(
          getColRef('suppliers'),
          (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('proveedores')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('movements'),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort(compareByDateDesc);
            setMovements(list);
          },
          onErr('movimientos')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('courierLocations'),
          (snap) => setCourierLocations(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('ubicaciones GPS')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('shifts'),
          (snap) =>
            setShifts(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
            ),
          onErr('turnos')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('settlements'),
          (snap) =>
            setSettlements(
              snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(compareByDateDesc)
            ),
          onErr('liquidaciones')
        )
      );
      unsubs.push(
        onSnapshot(
          getColRef('schedules'),
          (snap) => setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          onErr('malla de turnos')
        )
      );
    } else {
      setSuppliers([]);
      setMovements([]);
      setCourierLocations([]);
      setSettlements([]);
      if (!isDomiciliario) setShifts([]);
    }

    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [user, activeOperator, isAdmin, isDespachador, isDomiciliario, showToast]);

  const shiftControls = useCourierShiftAndLocation({
    user,
    activeOperator,
    isDomiciliario,
    shifts,
    config,
    showToast
  });

  const handleLogin = useCallback(async (email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase no está configurado. Revisa src/firebase.js');
    }
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const handleResetPassword = useCallback(async (email) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase no está configurado.');
    }
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await shiftControls.stopGpsAndMarkInactive();
      await signOut(auth);
      setMobileMenuOpen(false);
      showToast('Sesión cerrada correctamente', 'warning');
    } catch (err) {
      console.error('Error cerrando sesión:', err);
      showToast('No fue posible cerrar la sesión', 'error');
    }
  }, [shiftControls, showToast]);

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
      URL.revokeObjectURL(url);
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
      { id: 'payroll', label: 'Liquidación Domis', icon: Coins, roles: ['Administrador'] },
      { id: 'finance', label: 'Caja y Gastos', icon: Wallet, roles: ['Administrador'] },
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
          profileError={profileError}
          onLogin={handleLogin}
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

        <div className="p-4 border-t border-purple-500/15 text-xs text-slate-400 flex items-center justify-between">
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
                  ? 'Activa las notificaciones push para enterarte al instante cuando te asignen pedidos o carguen soportes de pago.'
                  : 'Activa las notificaciones push para recibir alertas inmediatas cuando un pedido sea Entregado o reporte novedades.'}
            </span>
            {notificationState !== 'denied' && (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold shrink-0"
              >
                Activar Alertas
              </button>
            )}
          </div>
        )}

        {activeTab === 'dashboard' && isAdmin && (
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
              products={products}
              periodFilter={periodFilter}
              setPeriodFilter={setPeriodFilter}
              onExportCSV={handleExportCSV}
              config={config}
            />
          </Suspense>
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
            orders={orders}
            movements={movements}
            clients={clients}
            staff={effectiveStaff}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
            activeShift={shiftControls.activeShift}
            shiftControls={shiftControls}
            courierShifts={shifts}
          />
        )}

        {activeTab === 'livemap' && isAdmin && (
          <Suspense
            fallback={
              <div className="py-16 flex flex-col items-center justify-center text-slate-400">
                <RefreshCw className="w-7 h-7 text-purple-500 animate-spin mb-2" />
                <span className="text-sm">Cargando mapa en vivo...</span>
              </div>
            }
          >
            <LiveMapView
              courierLocations={courierLocations}
              staff={effectiveStaff}
              orders={orders}
              showToast={showToast}
            />
          </Suspense>
        )}

        {activeTab === 'payroll' && isAdmin && (
          <CourierPayrollView
            staff={effectiveStaff}
            shifts={shifts}
            orders={orders}
            settlements={settlements}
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
            showToast={showToast}
          />
        )}

        {activeTab === 'finance' && isAdmin && (
          <FinanceView
            kpis={kpis}
            config={config}
            movements={movements}
            periodFilter={periodFilter}
            setPeriodFilter={setPeriodFilter}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'credits' && (isAdmin || isDespachador) && (
          <CreditsAndCrossingsView
            clients={clients}
            suppliers={suppliers}
            products={products}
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
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'audit' && isAdmin && (
          <AuditLedgerView movements={movements} onExportCSV={handleExportCSV} />
        )}

        {activeTab === 'users' && isAdmin && (
          <UsersManagementView
            staff={effectiveStaff}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'settings' && isAdmin && (
          <SettingsView config={config} showToast={showToast} />
        )}
      </main>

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