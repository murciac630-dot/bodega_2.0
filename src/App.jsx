import React, { useState, useEffect, useMemo } from 'react';
import logoUrl from '../logo.jpg';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { collection, doc, addDoc, setDoc, updateDoc, onSnapshot, writeBatch, query, where, runTransaction, increment } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './firebase';
import {
  LayoutDashboard,
  ShoppingCart,
  Truck,
  Wallet,
  Users,
  Package,
  ArrowLeftRight,
  FileText,
  Settings,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Download,
  TrendingUp,
  DollarSign,
  CreditCard,
  Building2,
  Percent,
  Edit3,
  Menu,
  X,
  RefreshCw,
  ShieldCheck,
  Database,
  LogOut,
  Lock,
  KeyRound,
  ChevronDown,
  ChevronUp,
  MapPin,
  Phone,
  UserCheck,
  UserX,
  Delete,
  Sparkles
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';

// ============================================================================
// 1. RUTAS FIRESTORE (se conserva el espacio de nombres existente)
// ============================================================================
const appId = import.meta.env.VITE_FIRESTORE_APP_ID || 'fercofarma-erp-staging';
const getColRef = (colName) => collection(db, 'artifacts', appId, 'public', 'data', colName);
const getDocRef = (colName, docId) => doc(db, 'artifacts', appId, 'public', 'data', colName, docId);

// ============================================================================
// 2. UTILIDADES DE FORMATO Y CÁLCULO FINANCIERO
// ============================================================================
import { formatCOP, formatDateTime, isWithinPeriod, calcularRepartoFinanciero } from './utils';

// ============================================================================
// 3. IDENTIDAD VISUAL: LOGO FERCO FARMA (logo.jpg + FALLBACK SVG CÓSMICO)
// ============================================================================
const FercoLogo = ({ size = 'md', showText = true, centered = false }) => {
  const [imgError, setImgError] = useState(false);

  const dims =
    size === 'lg'
      ? 'w-24 h-24'
      : size === 'sm'
      ? 'w-9 h-9'
      : 'w-11 h-11';

  return (
    <div
      className={`flex ${
        centered ? 'flex-col items-center text-center' : 'items-center'
      } gap-3`}
    >
      <div
        className={`${dims} relative rounded-2xl overflow-hidden shrink-0 border border-purple-500/30 shadow-lg shadow-purple-900/40 bg-[#0f1229] flex items-center justify-center`}
      >
        {!imgError ? (
          <img
            src={logoUrl}
            alt="FERCO FARMA Logo"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <svg
            viewBox="0 0 100 100"
            className="w-full h-full"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="cosmicGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1e1b4b" />
                <stop offset="45%" stopColor="#7c3aed" />
                <stop offset="100%" stopColor="#f97316" />
              </linearGradient>
            </defs>
            <path
              d="M50 6 C72 6 88 14 90 28 C92 56 76 80 50 94 C24 80 8 56 10 28 C12 14 28 6 50 6 Z"
              fill="url(#cosmicGrad)"
              stroke="#a855f7"
              strokeWidth="2.5"
            />
            {/* Estrellas sutiles */}
            <circle cx="26" cy="30" r="1.5" fill="#fff" opacity="0.8" />
            <circle cx="76" cy="26" r="1.2" fill="#fbbf24" opacity="0.9" />
            <circle cx="22" cy="54" r="1" fill="#e9d5ff" opacity="0.7" />
            {/* Matraz blanco */}
            <path
              d="M41 22 H59 V27 H56 V40 C65 44 70 53 68 63 C66 72 58 78 50 78 C42 78 34 72 32 63 C30 53 35 44 44 40 V27 H41 Z"
              fill="none"
              stroke="#ffffff"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <path
              d="M38 59 C43 55 53 63 62 58 C61 67 56 72 50 72 C44 72 39 67 38 59 Z"
              fill="#ffffff"
            />
            <circle cx="48" cy="48" r="2.2" fill="#ffffff" />
            <circle cx="54" cy="43" r="1.5" fill="#ffffff" />
          </svg>
        )}
      </div>
      {showText && (
        <div>
          <h1
            className={`font-black tracking-wider text-white leading-none ${
              size === 'lg' ? 'text-2xl mt-1' : size === 'sm' ? 'text-sm' : 'text-base'
            }`}
          >
            FERCO <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-orange-400">FARMA</span>
          </h1>
          <p
            className={`text-slate-400 font-medium tracking-wide ${
              size === 'lg' ? 'text-xs mt-1.5' : 'text-[10px] mt-0.5'
            }`}
          >
            productos certificados por la NASA
          </p>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. COMPONENTES UI REUTILIZABLES (TOAST, MODAL, BADGES)
// ============================================================================
const Toast = ({ toast, onClose }) => {
  if (!toast) return null;
  const bg =
    toast.type === 'error'
      ? 'bg-rose-600/95 border-rose-400/40'
      : toast.type === 'warning'
      ? 'bg-amber-600/95 border-amber-400/40'
      : 'bg-purple-600/95 border-purple-400/40';
  return (
    <div className="fixed top-4 right-4 z-50 max-w-sm">
      <div
        className={`${bg} backdrop-blur-md border text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 text-sm font-medium`}
      >
        {toast.type === 'error' ? (
          <XCircle className="w-5 h-5 shrink-0" />
        ) : toast.type === 'warning' ? (
          <AlertTriangle className="w-5 h-5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-5 h-5 shrink-0" />
        )}
        <span className="flex-1">{toast.message}</span>
        <button onClick={onClose} className="opacity-80 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

const Modal = ({ isOpen, onClose, title, children, maxWidth = 'max-w-lg' }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div
        className={`bg-[#0f1229] text-slate-100 rounded-2xl shadow-2xl shadow-purple-950/50 w-full ${maxWidth} overflow-hidden my-8 border border-purple-500/25`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-purple-500/20 bg-[#161a38]/80">
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-purple-500/20 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

const StatusBadge = ({ status }) => {
  const styles = {
    Pendiente: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'En Ruta': 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    Entregado: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Anulado: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
  };
  return (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-700/40 text-slate-300 border-slate-600'
      }`}
    >
      {status}
    </span>
  );
};

// ============================================================================
// 5. COMPONENTE PRINCIPAL: App
// ============================================================================
export default function App() {
  // Autenticación Firebase
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  // Datos en tiempo real desde Firestore
  const [config, setConfig] = useState({
    nombreBodega: 'FERCO FARMA',
    porcentajeOperativo: 60,
    porcentajeUtilidad: 40
  });
  const [staff, setStaff] = useState([]);
  const [products, setProducts] = useState([]);
  const [clients, setClients] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [movements, setMovements] = useState([]);

  // Estado de Sesión RBAC (null = Pantalla de Login)
  const [profileReady, setProfileReady] = useState(false);

  // Estado de UI y navegación
  const [activeTab, setActiveTab] = useState('dashboard');
  const [periodFilter, setPeriodFilter] = useState('MONTH');
  const [toast, setToast] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3800);
  };

  // --------------------------------------------------------------------------
  // EFFECT 1: Firebase Authentication con correo y contraseña.
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      setProfileReady(true);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setProfileReady(!currentUser);
      setStaff([]);
    });
    return () => unsubscribe();
  }, []);

  // Perfil: el documento staff debe tener como ID el UID de Firebase Auth.
  // Esto evita confiar en un PIN o en un rol enviado por el navegador.
  useEffect(() => {
    if (!user || !isFirebaseConfigured) {
      setStaff([]);
      setProfileReady(true);
      return undefined;
    }
    setProfileReady(false);
    const unsubscribe = onSnapshot(
      getDocRef('staff', user.uid),
      (snap) => {
        const data = snap.exists() ? snap.data() : null;
        setStaff(data && data.uid === user.uid ? [{ id: snap.id, ...data }] : []);
        setProfileReady(true);
      },
      (err) => {
        console.error('Error leyendo perfil de usuario:', err);
        setStaff([]);
        setProfileReady(true);
      }
    );
    return () => unsubscribe();
  }, [user]);

  // Operador autenticado actual
  const activeOperator = useMemo(() => {
    if (!user || !profileReady) return null;
    const profile = staff.find((s) => s.id === user.uid && s.uid === user.uid) || null;
    return profile && profile.activo !== false && ['Administrador', 'Despachador', 'Domiciliario'].includes(profile.rol) ? profile : null;
  }, [staff, user, profileReady]);

  const isAdmin = activeOperator?.rol === 'Administrador';
  const isDespachador = activeOperator?.rol === 'Despachador';
  const isDomiciliario = activeOperator?.rol === 'Domiciliario';

  // Suscripciones según rol. El domiciliario solo consulta las órdenes asignadas a su UID;
  // el libro financiero y proveedores quedan reservados al administrador.
  useEffect(() => {
    if (!user || !activeOperator || !isFirebaseConfigured) {
      setProducts([]); setClients([]); setSuppliers([]); setOrders([]); setMovements([]);
      return undefined;
    }
    const unsubs = [];
    const onErr = (name) => (err) => console.error(`Error leyendo ${name}:`, err);
    unsubs.push(onSnapshot(getDocRef('config', 'settings'), (snap) => {
      if (snap.exists()) setConfig({ nombreBodega: 'FERCO FARMA', porcentajeOperativo: 60, porcentajeUtilidad: 40, ...snap.data() });
    }, onErr('config')));
    if (!isDomiciliario) {
      unsubs.push(onSnapshot(getColRef('products'), (snap) => {
        setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, onErr('products')));
      unsubs.push(onSnapshot(getColRef('clients'), (snap) => {
        setClients(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, onErr('clients')));
    } else { setProducts([]); setClients([]); }
    if (isDomiciliario) {
      // Las asignaciones se hacen exclusivamente por UID de Firebase Authentication.
      // No se utiliza el nombre como identidad para evitar colisiones entre empleados.
      unsubs.push(onSnapshot(query(getColRef('orders'), where('domiciliarioId', '==', user.uid)), (snap) => {
        const assigned = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
        setOrders(assigned);
      }, onErr('orders assigned by UID')));
    } else {
      unsubs.push(onSnapshot(getColRef('orders'), (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
        setOrders(list);
      }, onErr('orders')));
    }
    if (isAdmin || isDespachador) {
      unsubs.push(onSnapshot(getColRef('staff'), (snap) => {
        setStaff(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((member) => member.uid === member.id));
      }, onErr('staff')));
    }
    if (isAdmin) {
      unsubs.push(onSnapshot(getColRef('suppliers'), (snap) => {
        setSuppliers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, onErr('suppliers')));
      unsubs.push(onSnapshot(getColRef('movements'), (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
        setMovements(list);
      }, onErr('movements')));
    } else {
      setSuppliers([]); setMovements([]);
    }
    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [user, activeOperator?.id, activeOperator?.rol, isAdmin, isDespachador, isDomiciliario]);

  // Generar consecutivo único
  const nextConsecutivo = (prefix) => {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
    const suffix = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
      : Math.random().toString(36).slice(2, 14).toUpperCase();
    return `${prefix}-${stamp}-${suffix}`;
  };

  // --------------------------------------------------------------------------
  // LOGIN / LOGOUT: Firebase Auth; el rol se resuelve desde staff/{uid}.
  // --------------------------------------------------------------------------
  const handleLogin = async (email, password) => {
    if (!isFirebaseConfigured) throw new Error('Firebase no está configurado. Revisa las variables VITE_FIREBASE_*');
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setMobileMenuOpen(false);
      setToast({ message: 'Sesión cerrada correctamente', type: 'warning' });
    } catch (err) {
      console.error('Error cerrando sesión:', err);
      showToast('No fue posible cerrar la sesión', 'error');
    }
  };

  // --------------------------------------------------------------------------
  // CÁLCULO DE MÉTRICAS Y KPIs EN TIEMPO REAL
  // --------------------------------------------------------------------------
  const filteredMovements = useMemo(
    () => movements.filter((m) => isWithinPeriod(m.fecha, periodFilter)),
    [movements, periodFilter]
  );

  const filteredOrders = useMemo(
    () => orders.filter((o) => isWithinPeriod(o.fecha, periodFilter)),
    [orders, periodFilter]
  );

  const kpis = useMemo(() => {
    let ingresosRecaudados = 0;
    let fondoReposicion = 0;
    let bolsaOperativa = 0;
    let bolsaUtilidades = 0;
    let gastosOperativos = 0;
    let recaudoEfectivo = 0;
    let recaudoTransferencia = 0;

    filteredMovements.forEach((m) => {
      if (m.tipo === 'VENTA' || m.tipo === 'ABONO_CLIENTE') {
        ingresosRecaudados += m.monto || 0;
        fondoReposicion += m.costoReposicion || 0;
        bolsaOperativa += m.montoOperativo || 0;
        bolsaUtilidades += m.montoUtilidad || 0;
        if (m.medioPago === 'Efectivo') recaudoEfectivo += m.monto || 0;
        if (m.medioPago === 'Transferencia') recaudoTransferencia += m.monto || 0;
      } else if (m.tipo === 'GASTO_OPERATIVO') {
        gastosOperativos += m.monto || 0;
        bolsaOperativa -= m.monto || 0;
      } else if (m.tipo === 'COMPRA_PROVEEDOR' || m.tipo === 'ABONO_PROVEEDOR') {
        fondoReposicion -= m.monto || 0;
      } else if (m.tipo === 'ANULACION') {
        ingresosRecaudados -= m.monto || 0;
        fondoReposicion -= m.costoReposicion || 0;
        bolsaOperativa -= m.montoOperativo || 0;
        bolsaUtilidades -= m.montoUtilidad || 0;
        if (m.medioPago === 'Efectivo') recaudoEfectivo -= m.monto || 0;
        if (m.medioPago === 'Transferencia') recaudoTransferencia -= m.monto || 0;
      }
    });

    const totalCxC = clients.reduce((acc, c) => acc + (c.saldoCxC || 0), 0);
    const totalCxP = suppliers.reduce((acc, s) => acc + (s.saldoCxP || 0), 0);

    return {
      ingresosRecaudados,
      fondoReposicion,
      bolsaOperativa,
      bolsaUtilidades,
      gastosOperativos,
      recaudoEfectivo,
      recaudoTransferencia,
      totalCxC,
      totalCxP
    };
  }, [filteredMovements, clients, suppliers]);

  // --------------------------------------------------------------------------
  // EXPORTAR REPORTE CSV
  // --------------------------------------------------------------------------
  const handleExportCSV = () => {
    const headers = [
      'Consecutivo',
      'Fecha',
      'Tipo',
      'Descripcion',
      'Medio Pago',
      'Monto Total',
      'Reposicion',
      'Costos Operativos',
      'Utilidades',
      'Responsable',
      'Rol'
    ];
    const protectCsvText = (value) => { const text = String(value ?? ''); return /^[=+@\-\t\r]/.test(text) ? `'${text}` : text; };
    const csvCell = (value) => `\"${String(value ?? '').replace(/\"/g, '\"\"')}\"`;
    const rows = filteredMovements.map((m) => [
      protectCsvText(m.consecutivo || ''),
      protectCsvText(new Date(m.fecha).toLocaleString('es-CO')),
      protectCsvText(m.tipo || ''),
      protectCsvText(m.descripcion || ''),
      protectCsvText(m.medioPago || ''),
      m.monto || 0,
      m.costoReposicion || 0,
      m.montoOperativo || 0,
      m.montoUtilidad || 0,
      protectCsvText(m.usuario || ''),
      protectCsvText(m.rol || '')
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      encodeURIComponent([headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\n'));
    const encodedUri = csvContent;
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `FERCO_FARMA_Reporte_${periodFilter}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Reporte CSV descargado');
  };

  // Matriz estricta de navegación por rol (RBAC)
  const navItems = useMemo(() => {
    if (!activeOperator) return [];
    const all = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Administrador'] },
      { id: 'pos', label: 'Despachos', icon: ShoppingCart, roles: ['Administrador', 'Despachador'] },
      { id: 'deliveries', label: isDomiciliario ? 'Mis Entregas' : 'Entregas', icon: Truck, roles: ['Administrador', 'Despachador', 'Domiciliario'] },
      { id: 'finance', label: 'Caja y Gastos', icon: Wallet, roles: ['Administrador'] },
      { id: 'credits', label: isAdmin ? 'Créditos y Cruces' : 'Cobro Créditos', icon: ArrowLeftRight, roles: ['Administrador', 'Despachador'] },
      { id: 'masters', label: isAdmin ? 'Inventario y Maestros' : 'Inventario y Clientes', icon: Package, roles: ['Administrador', 'Despachador'] },
      { id: 'audit', label: 'Libro Auditoría', icon: FileText, roles: ['Administrador'] },
      { id: 'users', label: 'Usuarios y Roles', icon: Users, roles: ['Administrador'] },
      { id: 'settings', label: 'Configuración', icon: Settings, roles: ['Administrador'] }
    ];
    return all.filter((item) => item.roles.includes(activeOperator.rol));
  }, [activeOperator, isAdmin, isDomiciliario]);

  // Pantalla de carga inicial de Firebase
  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen bg-[#070812] flex flex-col items-center justify-center p-4 text-slate-200">
        <RefreshCw className="w-10 h-10 text-purple-500 animate-spin mb-3" />
        <p className="font-semibold tracking-wide">Iniciando FERCO FARMA ERP...</p>
      </div>
    );
  }

  // Pantalla de Inicio de Sesión (RBAC)
  if (!activeOperator) {
    return (
      <>
        <Toast toast={toast} onClose={() => setToast(null)} />
        <LoginScreen
          staff={staff}
          onLogin={handleLogin}
          onLogout={handleLogout}
          authenticatedUser={!!user}
          showToast={showToast}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#070812] text-slate-100 flex flex-col md:flex-row font-sans selection:bg-purple-600 selection:text-white">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* ====================================================================
          BARRA LATERAL DESKTOP (md+)
         ==================================================================== */}
      <aside className="hidden md:flex md:w-64 lg:w-72 bg-[#0b0d21] border-r border-purple-500/20 flex-col shrink-0 sticky top-0 h-screen">
        <div className="p-5 border-b border-purple-500/15">
          <FercoLogo size="md" showText={true} />

          {/* Tarjeta de Usuario Autenticado */}
          <div className="mt-4 bg-[#161a38]/90 rounded-xl p-3 border border-purple-500/25 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{activeOperator.nombre}</p>
              <span className="inline-block mt-0.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-gradient-to-r from-purple-600/30 to-orange-500/30 text-orange-300 border border-orange-500/30">
                {activeOperator.rol}
              </span>
            </div>
            <button
              onClick={handleLogout}
              title="Cerrar Sesión"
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
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white shadow-lg shadow-purple-700/30 border border-purple-400/30'
                    : 'text-slate-400 hover:bg-[#161a38] hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-orange-300' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-purple-500/15 text-xs text-slate-400 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            En línea
          </span>
          {isAdmin && (
            <span className="text-orange-300/90 font-semibold">
              {config.porcentajeOperativo}/{config.porcentajeUtilidad}%
            </span>
          )}
        </div>
      </aside>

      {/* ====================================================================
          HEADER MÓVIL (< md)
         ==================================================================== */}
      <header className="md:hidden bg-[#0b0d21]/95 backdrop-blur-md border-b border-purple-500/20 px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <FercoLogo size="sm" showText={true} />
        <div className="flex items-center gap-2">
          <button
            onClick={handleLogout}
            title="Cerrar Sesión"
            className="p-2 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/20"
          >
            <LogOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 rounded-lg bg-[#161a38] text-slate-200 border border-purple-500/25"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Drawer Móvil */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden bg-black/75 backdrop-blur-xs flex justify-end">
          <div className="w-72 bg-[#0b0d21] border-l border-purple-500/25 text-white h-full p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <span className="font-bold text-base">Menú FERCO FARMA</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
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
                    <Icon className="w-5 h-5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <button
              onClick={handleLogout}
              className="mt-4 w-full py-2.5 bg-rose-500/15 text-rose-300 border border-rose-500/30 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" /> Cerrar Sesión
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          ÁREA DE CONTENIDO PRINCIPAL
         ==================================================================== */}
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 md:pb-8 max-w-7xl w-full mx-auto overflow-x-hidden">
        {activeTab === 'dashboard' && isAdmin && (
          <DashboardView
            kpis={kpis}
            orders={filteredOrders}
            products={products}
            periodFilter={periodFilter}
            setPeriodFilter={setPeriodFilter}
            onExportCSV={handleExportCSV}
            config={config}
          />
        )}

        {activeTab === 'pos' && (isAdmin || isDespachador) && (
          <DispatchPOSView
            products={products}
            clients={clients}
            staff={staff}
            orders={orders}
            movements={movements}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
            nextConsecutivo={nextConsecutivo}
          />
        )}

        {activeTab === 'deliveries' && (
          <DeliveriesView
            orders={orders}
            products={products}
            clients={clients}
            movements={movements}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
            nextConsecutivo={nextConsecutivo}
          />
        )}

        {activeTab === 'finance' && isAdmin && (
          <FinanceView
            kpis={kpis}
            config={config}
            movements={movements}
            activeOperator={activeOperator}
            showToast={showToast}
            nextConsecutivo={nextConsecutivo}
          />
        )}

        {activeTab === 'credits' && (isAdmin || isDespachador) && (
          <CreditsAndCrossingsView
            clients={clients}
            suppliers={suppliers}
            products={products}
            movements={movements}
            config={config}
            activeOperator={activeOperator}
            isAdmin={isAdmin}
            showToast={showToast}
            nextConsecutivo={nextConsecutivo}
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
            staff={staff}
            activeOperator={activeOperator}
            showToast={showToast}
          />
        )}

        {activeTab === 'settings' && isAdmin && (
          <SettingsView
            config={config}
            showToast={showToast}
          />
        )}
      </main>

      {/* ====================================================================
          NAVEGACIÓN INFERIOR MÓVIL (< md)
         ==================================================================== */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-[#0b0d21]/95 backdrop-blur-md border-t border-purple-500/20 px-2 py-1.5 flex justify-around items-center z-30">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition ${
                active ? 'text-orange-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5 truncate max-w-[64px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

// ============================================================================
// PANTALLA DE INICIO DE SESIÓN (FIREBASE AUTHENTICATION)
// ============================================================================
function LoginScreen({ onLogin, onLogout, authenticatedUser, showToast }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const configured = isFirebaseConfigured;

  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) return showToast('Ingresa correo y contraseña', 'warning');
    setBusy(true);
    try {
      await onLogin(email, password);
      setPassword('');
    } catch (err) {
      console.error('Error de inicio de sesión:', err);
      const messages = {
        'auth/invalid-credential': 'Correo o contraseña incorrectos.',
        'auth/user-disabled': 'Esta cuenta está deshabilitada.',
        'auth/too-many-requests': 'Demasiados intentos. Intenta más tarde.',
        'auth/network-request-failed': 'No hay conexión con Firebase.'
      };
      showToast(messages[err.code] || err.message || 'No fue posible iniciar sesión', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070812] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="w-full max-w-md bg-[#0f1229]/95 border border-purple-500/25 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10">
        <FercoLogo size="lg" showText centered />
        {!configured ? (
          <div className="mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            Firebase no está configurado. Copia `.env.example` a `.env.local` y completa los valores de configuración web del proyecto.
          </div>
        ) : authenticatedUser ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-amber-200">La cuenta está autenticada, pero no tiene un perfil activo autorizado en Firestore (`staff/{'{uid}'}`). Solicita al administrador que registre tu UID y rol.</p>
            <button onClick={onLogout} className="w-full py-3 bg-rose-600 rounded-xl font-bold">Cerrar sesión</button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-7 space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Correo electrónico</label>
              <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full p-3 bg-[#161a38] border border-purple-500/30 rounded-xl text-white" placeholder="usuario@empresa.com" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Contraseña</label>
              <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full p-3 bg-[#161a38] border border-purple-500/30 rounded-xl text-white" placeholder="Contraseña" />
            </div>
            <button type="submit" disabled={busy} className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 disabled:opacity-60 text-white font-bold rounded-xl">{busy ? 'Validando...' : 'Ingresar al sistema'}</button>
            <p className="text-[11px] text-slate-500 text-center">Acceso individual protegido por Firebase Authentication y permisos de Firestore.</p>
          </form>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// MÓDULO 1: DASHBOARD DE TOTALES Y ESTADÍSTICAS (SOLO ADMINISTRADOR)
// ============================================================================
function DashboardView({
  kpis,
  orders,
  products,
  periodFilter,
  setPeriodFilter,
  onExportCSV,
  config
}) {
  const lowStockProducts = products.filter((p) => p.activo !== false && (p.stock || 0) <= (p.minStock || 5));

  const financePieData = [
    { name: 'Reposición', value: Math.max(0, kpis.fondoReposicion), color: '#8b5cf6' },
    { name: 'Costos Operativos', value: Math.max(0, kpis.bolsaOperativa), color: '#f97316' },
    { name: 'Utilidades Netas', value: Math.max(0, kpis.bolsaUtilidades), color: '#10b981' }
  ].filter((d) => d.value > 0);

  const deliveryStats = useMemo(() => {
    const map = {};
    orders
      .filter((o) => o.estado !== 'Anulado')
      .forEach((o) => {
        const dom = o.domiciliario || 'Retiro en Bodega';
        if (!map[dom]) map[dom] = { name: dom, entregas: 0, monto: 0 };
        map[dom].entregas += 1;
        map[dom].monto += o.total || 0;
      });
    return Object.values(map);
  }, [orders]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Panel de Control Financiero</h2>
          <p className="text-sm text-slate-400">
            Reparto automático: <span className="text-orange-300 font-semibold">{config.porcentajeOperativo}% Costos Operativos</span> /{' '}
            <span className="text-emerald-400 font-semibold">{config.porcentajeUtilidad}% Utilidades</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-[#0f1229] border border-purple-500/25 rounded-xl p-1 flex text-xs font-semibold">
            {[
              { id: 'TODAY', label: 'Hoy' },
              { id: '7D', label: '7 Días' },
              { id: 'MONTH', label: 'Este Mes' },
              { id: 'ALL', label: 'Todo' }
            ].map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriodFilter(p.id)}
                className={`px-3 py-1.5 rounded-lg transition ${
                  periodFilter === p.id
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            onClick={onExportCSV}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#161a38] border border-purple-500/25 hover:border-orange-400/50 text-slate-200 rounded-xl text-xs font-semibold transition"
          >
            <Download className="w-4 h-4 text-orange-400" /> Exportar CSV
          </button>
        </div>
      </div>

      {/* Tarjetas KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          title="Ingresos Recaudados"
          value={formatCOP(kpis.ingresosRecaudados)}
          subtitle={`Efectivo: ${formatCOP(kpis.recaudoEfectivo)} | Transf: ${formatCOP(kpis.recaudoTransferencia)}`}
          icon={DollarSign}
          accent="purple"
        />
        <KpiCard
          title="Fondo de Reposición"
          value={formatCOP(kpis.fondoReposicion)}
          subtitle="Capital protegido para inventario"
          icon={Package}
          accent="indigo"
        />
        <KpiCard
          title="Bolsa Costos Operativos"
          value={formatCOP(kpis.bolsaOperativa)}
          subtitle={`Gastos descontados: ${formatCOP(kpis.gastosOperativos)}`}
          icon={Wallet}
          accent="orange"
        />
        <KpiCard
          title="Bolsa Utilidades Netas"
          value={formatCOP(kpis.bolsaUtilidades)}
          subtitle="Ganancia libre acumulada"
          icon={TrendingUp}
          accent="emerald"
        />
        <KpiCard
          title="Cuentas por Cobrar (CxC)"
          value={formatCOP(kpis.totalCxC)}
          subtitle="Saldo total en créditos a clientes"
          icon={CreditCard}
          accent="violet"
        />
        <KpiCard
          title="Cuentas por Pagar (CxP)"
          value={formatCOP(kpis.totalCxP)}
          subtitle="Saldo pendiente con proveedores"
          icon={Building2}
          accent="rose"
        />
      </div>

      {/* Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-4">Distribución Financiera</h3>
          {financePieData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={financePieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={85}
                    paddingAngle={4}
                  >
                    {financePieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161a38',
                      borderColor: '#7c3aed',
                      borderRadius: '12px',
                      color: '#fff'
                    }}
                    formatter={(val) => formatCOP(val)}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-slate-500 text-sm">
              Registra ventas o abonos para ver la distribución.
            </div>
          )}
        </div>

        <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-4">Despachos por Domiciliario</h3>
          {deliveryStats.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deliveryStats}>
                  <XAxis dataKey="name" stroke="#94a3b8" tick={{ fontSize: 12 }} />
                  <YAxis stroke="#94a3b8" allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161a38',
                      borderColor: '#7c3aed',
                      borderRadius: '12px',
                      color: '#fff'
                    }}
                  />
                  <Bar dataKey="entregas" name="Pedidos" fill="#f97316" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-slate-500 text-sm">
              Aún no hay entregas registradas en este periodo.
            </div>
          )}
        </div>
      </div>

      {lowStockProducts.length > 0 && (
        <div className="bg-orange-500/10 border border-orange-500/30 rounded-2xl p-4">
          <h3 className="font-bold text-orange-300 text-sm flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-orange-400" /> Alertas de Inventario Bajo (
            {lowStockProducts.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {lowStockProducts.map((p) => (
              <span
                key={p.id}
                className="bg-[#0f1229] border border-orange-500/30 text-orange-200 text-xs font-medium px-3 py-1.5 rounded-lg"
              >
                {p.nombre}: <strong className="text-orange-400">{p.stock} uds</strong> (mín:{' '}
                {p.minStock})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({ title, value, subtitle, icon: Icon, accent }) {
  const colors = {
    purple: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
    indigo: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
    orange: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
    emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    violet: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
    rose: 'bg-rose-500/20 text-rose-300 border-rose-500/30'
  };
  return (
    <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 hover:border-purple-500/40 transition shadow-lg shadow-black/20">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{title}</p>
          <p className="text-2xl font-black text-white mt-1">{value}</p>
        </div>
        <div className={`p-2.5 rounded-xl border ${colors[accent]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
      <p className="text-xs text-slate-400 mt-2.5 truncate">{subtitle}</p>
    </div>
  );
}

// ============================================================================
// MÓDULO 2: DESPACHOS Y VENTAS (POS + TARIFAS ESPECIALES + DESCUENTO ÚNICO)
// ============================================================================
function DispatchPOSView({
  products,
  clients,
  staff,
  orders,
  movements,
  config,
  activeOperator,
  showToast,
  nextConsecutivo
}) {
  const [selectedClientId, setSelectedClientId] = useState('');
  const [cart, setCart] = useState([]);
  const [domiciliario, setDomiciliario] = useState('Retiro en Bodega');
  const [domicilioCosto, setDomicilioCosto] = useState(0);
  const [descuentoUnicoTipo, setDescuentoUnicoTipo] = useState('MONTO');
  const [descuentoUnicoValor, setDescuentoUnicoValor] = useState(0);
  const [motivoDescuento, setMotivoDescuento] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [abonoInicial, setAbonoInicial] = useState(0);
  const [searchProd, setSearchProd] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedClient = clients.find((c) => c.id === selectedClientId);
  const domiciliariosList = staff.filter((s) => s.rol === 'Domiciliario' && s.activo !== false && s.uid === s.id);

  const addToCart = (prod) => {
    if (prod.activo === false) return showToast('Producto archivado: no se puede vender', 'warning');
    if (prod.stock <= 0) return showToast('Producto sin stock disponible', 'warning');
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === prod.id);
      if (existing) {
        if (existing.cantidad + 1 > prod.stock) {
          showToast(`Stock máximo alcanzado (${prod.stock})`, 'warning');
          return prev;
        }
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, cantidad: i.cantidad + 1 } : i
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          nombre: prod.nombre,
          precioUnitario: prod.precio,
          costoUnitario: prod.costo,
          cantidad: 1,
          maxStock: prod.stock
        }
      ];
    });
  };

  const updateQty = (productId, delta) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const next = item.cantidad + delta;
          if (next > item.maxStock) {
            showToast(`Solo hay ${item.maxStock} disponibles`, 'warning');
            return item;
          }
          return { ...item, cantidad: next };
        })
        .filter((item) => item.cantidad > 0)
    );
  };

  const subtotal = cart.reduce((sum, i) => sum + i.precioUnitario * i.cantidad, 0);
  const costoTotalMercancia = cart.reduce((sum, i) => sum + i.costoUnitario * i.cantidad, 0);

  const descuentoTarifa =
    selectedClient && selectedClient.tarifaTipo === 'Especial' && selectedClient.descuentoFijo > 0
      ? Math.round(subtotal * (selectedClient.descuentoFijo / 100))
      : 0;

  const baseTrasTarifa = Math.max(0, subtotal - descuentoTarifa);

  const descuentoUnico =
    descuentoUnicoTipo === 'PCT'
      ? Math.round(baseTrasTarifa * (Math.min(100, Number(descuentoUnicoValor) || 0) / 100))
      : Math.min(baseTrasTarifa, Math.max(0, Number(descuentoUnicoValor) || 0));

  const totalFinal = Math.max(0, baseTrasTarifa - descuentoUnico + (Number(domicilioCosto) || 0));

  const montoPagadoHoy =
    medioPago === 'Crédito'
      ? 0
      : medioPago === 'Mixto'
      ? Math.min(totalFinal, Math.max(0, Number(abonoInicial) || 0))
      : totalFinal;
  const saldoCredito = Math.max(0, totalFinal - montoPagadoHoy);

  const handleConfirmOrder = async () => {
    if (cart.length === 0) return showToast('Agrega al menos un producto', 'warning');
    if ((medioPago === 'Crédito' || medioPago === 'Mixto') && !selectedClient) {
      return showToast('Selecciona un cliente para ventas a crédito o mixtas', 'warning');
    }
    if (saldoCredito > 0 && selectedClient && (Number(selectedClient.saldoCxC) || 0) + saldoCredito > (Number(selectedClient.limiteCredito) || 0)) {
      return showToast('La venta supera el cupo de crédito disponible del cliente', 'warning');
    }
    if (descuentoUnico > 0 && !motivoDescuento.trim()) {
      return showToast('Debes ingresar el motivo del descuento de única vez', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = doc(getColRef('orders'));
      const movRef = doc(getColRef('movements'));
      const orderConsecutivo = nextConsecutivo('DES', orders);
      const productRefs = cart.map((item) => ({ item, ref: getDocRef('products', item.productId) }));
      const clientRef = saldoCredito > 0 && selectedClient ? getDocRef('clients', selectedClient.id) : null;
      const proporcionPagada = totalFinal > 0 ? montoPagadoHoy / totalFinal : 0;
      const costoReposicionHoy = Math.round(costoTotalMercancia * proporcionPagada);
      const reparto = calcularRepartoFinanciero(montoPagadoHoy, costoReposicionHoy, config.porcentajeOperativo);
      const estadoInicial = domiciliario === 'Retiro en Bodega' ? 'Entregado' : 'Pendiente';
      const orderPayload = {
        consecutivo: orderConsecutivo,
        clienteId: selectedClient?.id || null,
        clienteNombre: selectedClient?.nombre || 'Cliente Mostrador',
        clienteDireccion: selectedClient?.direccion || 'Retiro en Bodega',
        clienteTelefono: selectedClient?.telefono || '',
        items: cart.map(({ maxStock, ...rest }) => rest),
        subtotal, descuentoTarifa, descuentoUnico, motivoDescuento: motivoDescuento.trim(),
        domicilioCosto: Number(domicilioCosto) || 0, total: totalFinal, costoTotalMercancia,
        montoPagado: montoPagadoHoy, saldoPendiente: saldoCredito,
        montoPagadoEfectivo: (medioPago === 'Efectivo' || medioPago === 'Mixto') ? montoPagadoHoy : 0,
        montoPagadoTransferencia: medioPago === 'Transferencia' ? montoPagadoHoy : 0,
        recaudoEfectivoEntrega: 0,
        medioPago: medioPago === 'Mixto' ? 'Efectivo' : medioPago,
        tipoPagoDetalle: medioPago, estado: estadoInicial, despachador: activeOperator.nombre,
        domiciliario,
        domiciliarioId: domiciliariosList.find((staffMember) => staffMember.nombre === domiciliario)?.id || null,
        despachadorId: activeOperator.id,
        movimientoId: movRef.id,
        productIds: cart.map((item) => item.productId),
        stockReductions: Object.fromEntries(cart.map((item) => [item.productId, item.cantidad])),
        fecha: nowIso, reparto
      };

      await runTransaction(db, async (tx) => {
        const productSnaps = [];
        for (const entry of productRefs) productSnaps.push(await tx.get(entry.ref));
        let currentClient = null;
        if (clientRef) currentClient = await tx.get(clientRef);
        productSnaps.forEach((snap, index) => {
          const item = productRefs[index].item;
          if (!snap.exists()) throw new Error(`El producto ${item.nombre} ya no existe`);
          const current = snap.data();
          if (current.activo === false) throw new Error(`El producto ${item.nombre} está archivado y no se puede vender`);
          if (Number(current.stock || 0) < item.cantidad) throw new Error(`Stock insuficiente para ${item.nombre}. Disponible: ${current.stock || 0}`);
          if (Number(current.precio) !== Number(item.precioUnitario) || Number(current.costo) !== Number(item.costoUnitario)) throw new Error(`El precio o costo de ${item.nombre} cambió. Actualiza el carrito.`);
        });
        if (clientRef) {
          if (!currentClient?.exists()) throw new Error('El cliente seleccionado ya no existe');
          const liveClient = currentClient.data();
          if ((Number(liveClient.saldoCxC) || 0) + saldoCredito > (Number(liveClient.limiteCredito) || 0)) throw new Error('La venta supera el cupo de crédito disponible del cliente');
        }
        tx.set(orderRef, orderPayload);
        productSnaps.forEach((snap, index) => {
          const { ref } = productRefs[index];
          tx.update(ref, {
            stock: Number(snap.data().stock || 0) - productRefs[index].item.cantidad,
            ultimoPedidoId: orderRef.id
          });
        });
        if (clientRef && saldoCredito > 0) tx.update(clientRef, {
          saldoCxC: (Number(currentClient.data().saldoCxC) || 0) + saldoCredito,
          ultimoCreditoPedidoId: orderRef.id
        });
        tx.set(movRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: montoPagadoHoy > 0 ? 'VENTA' : 'VENTA_CREDITO',
          descripcion: `Despacho ${orderConsecutivo} - ${selectedClient?.nombre || 'Mostrador'} (${medioPago})${descuentoUnico > 0 ? ` | Desc: ${motivoDescuento}` : ''}`,
          monto: montoPagadoHoy, costoReposicion: reparto.costoReposicion,
          montoOperativo: reparto.montoOperativo, montoUtilidad: reparto.montoUtilidad,
          medioPago: medioPago === 'Mixto' ? 'Efectivo' : medioPago,
          usuario: activeOperator.nombre, rol: activeOperator.rol, fecha: nowIso, referenciaId: orderRef.id
        });
      });
      setCart([]);
      setDescuentoUnicoValor(0);
      setMotivoDescuento('');
      setDomicilioCosto(0);
      setAbonoInicial(0);
      showToast(`Despacho ${orderConsecutivo} registrado con éxito`);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Error al registrar el despacho', 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredProducts = products.filter(
    (p) => p.activo !== false && (
      p.nombre.toLowerCase().includes(searchProd.toLowerCase()) ||
      (p.sku || '').toLowerCase().includes(searchProd.toLowerCase())
    )
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Catálogo de Productos */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-2xl font-extrabold text-white">Nuevo Despacho POS</h2>
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Buscar producto o SKU..."
              value={searchProd}
              onChange={(e) => setSearchProd(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredProducts.map((p) => (
            <button
              key={p.id}
              onClick={() => addToCart(p)}
              disabled={p.stock <= 0}
              className={`text-left p-4 rounded-2xl border transition flex flex-col justify-between ${
                p.stock <= 0
                  ? 'bg-[#0f1229]/40 border-slate-800 opacity-50 cursor-not-allowed'
                  : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/60 hover:bg-[#161a38] active:scale-[0.99]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-purple-300">{p.sku}</span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      p.stock <= (p.minStock || 5)
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    Stock: {p.stock}
                  </span>
                </div>
                <p className="font-bold text-white mt-1.5">{p.nombre}</p>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-lg font-black text-orange-400">
                  {formatCOP(p.precio)}
                </span>
                <span className="text-xs font-semibold text-purple-200 bg-purple-600/30 border border-purple-500/30 px-2.5 py-1 rounded-lg">
                  + Agregar
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Resumen del Pedido */}
      <div className="lg:col-span-5">
        <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 shadow-xl p-5 space-y-4 sticky top-6">
          <h3 className="font-bold text-lg text-white border-b border-purple-500/15 pb-3">
            Detalle del Despacho
          </h3>

          {/* Cliente */}
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Cliente</label>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Cliente Mostrador (Tarifa Estándar)</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.tarifaTipo === 'Especial' ? `★ (-${c.descuentoFijo}%)` : ''}
                </option>
              ))}
            </select>
            {selectedClient?.tarifaTipo === 'Especial' && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-500/15 text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                <Percent className="w-3.5 h-3.5" /> Tarifa Especial aplicada (-
                {selectedClient.descuentoFijo}%)
              </div>
            )}
          </div>

          {/* Carrito */}
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {cart.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-6 bg-[#161a38]/50 rounded-xl border border-dashed border-purple-500/20">
                Toca los productos para agregarlos al pedido
              </p>
            ) : (
              cart.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-2 bg-[#161a38] p-2.5 rounded-xl text-sm border border-purple-500/15"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white truncate">{item.nombre}</p>
                    <p className="text-xs text-slate-400">
                      {formatCOP(item.precioUnitario)} x {item.cantidad}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => updateQty(item.productId, -1)}
                      className="w-7 h-7 rounded-lg bg-[#0f1229] border border-purple-500/30 font-bold text-white hover:bg-purple-600/30"
                    >
                      -
                    </button>
                    <span className="w-6 text-center font-bold text-orange-300">
                      {item.cantidad}
                    </span>
                    <button
                      onClick={() => updateQty(item.productId, 1)}
                      className="w-7 h-7 rounded-lg bg-[#0f1229] border border-purple-500/30 font-bold text-white hover:bg-purple-600/30"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Descuento de Única Vez */}
          <div className="bg-orange-500/10 border border-orange-500/25 rounded-xl p-3 space-y-2">
            <label className="text-xs font-bold text-orange-300 block">
              Descuento de Única Vez (Opcional)
            </label>
            <div className="flex gap-2">
              <select
                value={descuentoUnicoTipo}
                onChange={(e) => setDescuentoUnicoTipo(e.target.value)}
                className="p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-xs font-semibold text-white"
              >
                <option value="MONTO">$ COP</option>
                <option value="PCT">% Porc.</option>
              </select>
              <input
                type="number"
                min="0"
                value={descuentoUnicoValor}
                onChange={(e) => setDescuentoUnicoValor(e.target.value)}
                placeholder="Valor"
                className="flex-1 p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-sm text-white"
              />
            </div>
            {descuentoUnico > 0 && (
              <input
                type="text"
                value={motivoDescuento}
                onChange={(e) => setMotivoDescuento(e.target.value)}
                placeholder="Motivo obligatorio (ej: Promo volumen, ajuste)"
                className="w-full p-2 bg-[#0f1229] border border-orange-400/50 rounded-lg text-xs text-white"
              />
            )}
          </div>

          {/* Logística */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Domiciliario
              </label>
              <select
                value={domiciliario}
                onChange={(e) => setDomiciliario(e.target.value)}
                className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-medium text-white"
              >
                <option value="Retiro en Bodega">Retiro en Bodega</option>
                {domiciliariosList.map((d) => (
                  <option key={d.id} value={d.nombre}>
                    {d.nombre}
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
                min="0"
                value={domicilioCosto}
                onChange={(e) => setDomicilioCosto(e.target.value)}
                className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
              />
            </div>
          </div>

          {/* Medio de Pago */}
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Medio de Pago
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {['Efectivo', 'Transferencia', 'Crédito', 'Mixto'].map((m) => (
                <button
                  key={m}
                  onClick={() => setMedioPago(m)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                    medioPago === m
                      ? 'bg-purple-600 text-white border-purple-400'
                      : 'bg-[#161a38] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            {medioPago === 'Mixto' && (
              <div className="mt-2">
                <label className="text-xs text-slate-400 block mb-1">
                  Abono inicial hoy (Efectivo):
                </label>
                <input
                  type="number"
                  min="0"
                  max={totalFinal}
                  value={abonoInicial}
                  onChange={(e) => setAbonoInicial(e.target.value)}
                  className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
            )}
          </div>

          {/* Totales */}
          <div className="border-t border-purple-500/15 pt-3 space-y-1 text-sm">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span>{formatCOP(subtotal)}</span>
            </div>
            {descuentoTarifa > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Tarifa Especial</span>
                <span>-{formatCOP(descuentoTarifa)}</span>
              </div>
            )}
            {descuentoUnico > 0 && (
              <div className="flex justify-between text-orange-400">
                <span>Descuento Único</span>
                <span>-{formatCOP(descuentoUnico)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-black text-white pt-1">
              <span>Total a Pagar</span>
              <span className="text-orange-400">{formatCOP(totalFinal)}</span>
            </div>
            {saldoCredito > 0 && (
              <div className="flex justify-between text-xs font-semibold text-purple-300">
                <span>Saldo a Crédito (CxC):</span>
                <span>{formatCOP(saldoCredito)}</span>
              </div>
            )}
          </div>

          <button
            onClick={handleConfirmOrder}
            disabled={saving || cart.length === 0}
            className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white font-bold rounded-xl shadow-lg shadow-purple-900/40 transition"
          >
            {saving ? 'Procesando...' : 'Confirmar Despacho'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MÓDULO 3: ENTREGAS Y VISTA DEDICADA PARA DOMICILIARIOS
// ============================================================================
function DeliveriesView({
  orders,
  products,
  clients,
  movements,
  config,
  activeOperator,
  showToast,
  nextConsecutivo
}) {
  const isDom = activeOperator.rol === 'Domiciliario';
  const canConfirmDelivery = isDom || activeOperator.rol === 'Administrador';
  const isAdmin = activeOperator.rol === 'Administrador';
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(null);
  const [deliverModalOrder, setDeliverModalOrder] = useState(null);
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('Efectivo');

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (isDom && o.domiciliarioId !== activeOperator.id) return false;
      if (filterStatus !== 'ALL' && o.estado !== filterStatus) return false;
      return true;
    });
  }, [orders, isDom, activeOperator, filterStatus]);

  const efectivoEnManoHoy = useMemo(() => {
    if (!isDom) return 0;
    return orders
      .filter((o) =>
        o.domiciliarioId === activeOperator.id &&
        o.estado === 'Entregado' &&
        isWithinPeriod(o.fechaEntrega || o.fecha, 'TODAY')
      )
      // Solo cuenta efectivo recibido al momento de entregar, no pagos cobrados previamente en bodega.
      .reduce((acc, o) => acc + (Number(o.recaudoEfectivoEntrega) || 0), 0);
  }, [orders, isDom, activeOperator]);

  const updateOrderStatus = async (order, newStatus) => {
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
      showToast(err.message || 'Error actualizando estado', 'error');
    }
  };

  // Confirmar entrega registrando cómo pagó el cliente
  const handleConfirmDeliveryWithPayment = async () => {
    if (!canConfirmDelivery) return showToast('Solo el administrador o el domiciliario asignado puede confirmar entregas', 'warning');
    if (!deliverModalOrder) return;
    try {
      const orderRef = getDocRef('orders', deliverModalOrder.id);
      const movRef = doc(getColRef('movements'));
      const clientRef = deliverModalOrder.clienteId ? getDocRef('clients', deliverModalOrder.clienteId) : null;
      let finalPaymentMethod = deliveryPaymentMethod;
      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Entregado' || liveOrder.estado === 'Anulado') throw new Error('El pedido ya fue cerrado');
        const pending = Math.max(0, Number(liveOrder.saldoPendiente) || 0);
        // Si el pedido ya estaba pagado, no permitir que el formulario cambie su medio de pago histórico.
        finalPaymentMethod = pending > 0 ? deliveryPaymentMethod : (liveOrder.medioPago || deliveryPaymentMethod);
        const collected = finalPaymentMethod === 'Crédito' ? 0 : pending;
        if (collected > 0 && !clientRef) throw new Error('El pedido con saldo pendiente debe tener un cliente vinculado');
        const cashBefore = Number(liveOrder.montoPagadoEfectivo ?? (liveOrder.medioPago === 'Efectivo' ? liveOrder.montoPagado : 0)) || 0;
        const transferBefore = Number(liveOrder.montoPagadoTransferencia ?? (liveOrder.medioPago === 'Transferencia' ? liveOrder.montoPagado : 0)) || 0;
        tx.update(orderRef, {
          estado: 'Entregado', medioPago: finalPaymentMethod,
          montoPagado: (Number(liveOrder.montoPagado) || 0) + collected,
          montoPagadoEfectivo: cashBefore + (finalPaymentMethod === 'Efectivo' ? collected : 0),
          montoPagadoTransferencia: transferBefore + (finalPaymentMethod === 'Transferencia' ? collected : 0),
          recaudoEfectivoEntrega: (Number(liveOrder.recaudoEfectivoEntrega) || 0) + (finalPaymentMethod === 'Efectivo' ? collected : 0),
          saldoPendiente: pending - collected, fechaEntrega: new Date().toISOString(),
          movimientoEntregaId: movRef.id
        });
        if (clientRef && collected > 0) {
          // El domiciliario no necesita leer el documento del cliente; Firestore Rules
          // validan el delta contra la orden y autorizan únicamente este decremento.
          tx.update(clientRef, {
            saldoCxC: increment(-collected),
            ultimoAbonoPedidoId: deliverModalOrder.id
          });
        }
        const costPending = liveOrder.total > 0
          ? Math.round((Number(liveOrder.costoTotalMercancia) || 0) * (pending / Number(liveOrder.total))) : 0;
        const split = calcularRepartoFinanciero(collected, costPending, config.porcentajeOperativo);
        tx.set(movRef, {
          consecutivo: nextConsecutivo('ENT', movements),
          tipo: collected > 0 ? 'ABONO_CLIENTE' : 'ENTREGA_CONFIRMADA',
          descripcion: `Entrega ${liveOrder.consecutivo} (${liveOrder.clienteNombre}) - Pago: ${finalPaymentMethod}`,
          monto: collected, costoReposicion: split.costoReposicion,
          montoOperativo: split.montoOperativo, montoUtilidad: split.montoUtilidad,
          medioPago: finalPaymentMethod, usuario: activeOperator.nombre,
          rol: activeOperator.rol, fecha: new Date().toISOString(), referenciaId: deliverModalOrder.id
        });
      });
      setDeliverModalOrder(null);
      showToast(`Entrega ${deliverModalOrder.consecutivo} confirmada (${finalPaymentMethod})`);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Error confirmando entrega', 'error');
    }
  };

  const handleAnularOrder = async (order) => {
    if (!isAdmin) return showToast('Solo el administrador puede anular despachos', 'warning');
    if (!order) return;
    try {
      const orderRef = getDocRef('orders', order.id);
      await runTransaction(db, async (tx) => {
        const liveOrderSnap = await tx.get(orderRef);
        if (!liveOrderSnap.exists()) throw new Error('El pedido ya no existe');
        const liveOrder = liveOrderSnap.data();
        if (liveOrder.estado === 'Anulado') throw new Error('El pedido ya fue anulado');
        const linkedMovementIds = [liveOrder.movimientoId, liveOrder.movimientoEntregaId].filter(Boolean);
        const legacyMovementIds = movements
          .filter((movement) => movement.referenciaId === order.id && ['VENTA', 'VENTA_CREDITO', 'ABONO_CLIENTE', 'ENTREGA_CONFIRMADA'].includes(movement.tipo))
          .map((movement) => movement.id);
        const paymentMovementIds = [...new Set(linkedMovementIds.length ? linkedMovementIds : legacyMovementIds)];
        if (Number(liveOrder.montoPagado) > 0 && paymentMovementIds.length === 0) {
          throw new Error('No se puede anular: el pedido no tiene movimientos de pago vinculados. Solicita conciliación.');
        }
        const paymentMovementSnaps = [];
        for (const movementId of paymentMovementIds) {
          paymentMovementSnaps.push(await tx.get(getDocRef('movements', movementId)));
        }
        const productEntries = (liveOrder.items || []).map((item) => ({ item, ref: getDocRef('products', item.productId) }));
        const productSnaps = [];
        for (const entry of productEntries) productSnaps.push(await tx.get(entry.ref));
        const clientRef = liveOrder.clienteId && Number(liveOrder.saldoPendiente) > 0
          ? getDocRef('clients', liveOrder.clienteId) : null;
        const clientSnap = clientRef ? await tx.get(clientRef) : null;
        if (clientRef && !clientSnap.exists()) throw new Error('No se puede anular: el cliente asociado ya no existe');
        if (clientRef && (Number(clientSnap.data().saldoCxC) || 0) < (Number(liveOrder.saldoPendiente) || 0)) {
          throw new Error('No se puede anular: la cartera del cliente es inferior al saldo pendiente del pedido. Solicita conciliación.');
        }
        tx.update(orderRef, { estado: 'Anulado', fechaAnulacion: new Date().toISOString(), anuladoPor: activeOperator.nombre });
        productSnaps.forEach((snap, index) => {
          if (!snap.exists()) throw new Error(`No se puede anular: falta el producto ${productEntries[index].item.nombre} en el inventario`);
          tx.update(productEntries[index].ref, {
            stock: (Number(snap.data().stock) || 0) + Number(productEntries[index].item.cantidad || 0)
          });
        });
        if (clientRef) tx.update(clientRef, {
          saldoCxC: (Number(clientSnap.data().saldoCxC) || 0) - (Number(liveOrder.saldoPendiente) || 0)
        });
        const paidMovements = paymentMovementSnaps
          .filter((snap) => snap.exists())
          .map((snap) => ({ id: snap.id, ...snap.data() }))
          .filter((movement) => Number(movement.monto) > 0 && ['VENTA', 'ABONO_CLIENTE'].includes(movement.tipo));
        if (paymentMovementSnaps.some((snap) => !snap.exists())) {
          throw new Error('No se puede anular: falta un movimiento de pago vinculado. Solicita conciliación.');
        }
        const reversedTotal = paidMovements.reduce((sum, movement) => sum + (Number(movement.monto) || 0), 0);
        if (Math.round(reversedTotal) !== Math.round(Number(liveOrder.montoPagado) || 0)) {
          throw new Error('No se puede anular: los movimientos vinculados no cuadran con el recaudo del pedido. Solicita conciliación.');
        }
        const reversals = paidMovements.length ? paidMovements : [{
          id: null, monto: 0, costoReposicion: 0, montoOperativo: 0,
          montoUtilidad: 0, medioPago: 'Sistema'
        }];
        for (const payment of reversals) {
          const reversalRef = doc(getColRef('movements'));
          tx.set(reversalRef, {
            consecutivo: nextConsecutivo('ANU'), tipo: 'ANULACION',
            descripcion: `Contra-asiento por anulación de ${liveOrder.consecutivo} (${liveOrder.clienteNombre})${payment.id ? ` · Reverso de ${payment.id}` : ''}`,
            monto: Number(payment.monto) || 0,
            costoReposicion: Number(payment.costoReposicion) || 0,
            montoOperativo: Number(payment.montoOperativo) || 0,
            montoUtilidad: Number(payment.montoUtilidad) || 0,
            medioPago: payment.medioPago || 'Sistema',
            usuario: activeOperator.nombre, rol: activeOperator.rol,
            fecha: new Date().toISOString(), referenciaId: order.id,
            movimientoRevertidoId: payment.id || null
          });
        }
      });
      setConfirmCancelOrder(null);
      showToast(`Pedido ${order.consecutivo} anulado con contra-asiento`, 'warning');
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Error al anular pedido', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">
            {isDom ? `Mis Entregas (${activeOperator.nombre})` : 'Control de Entregas y Rutas'}
          </h2>
          <p className="text-sm text-slate-400">
            Seguimiento logístico y confirmación de recaudo en ruta
          </p>
        </div>

        <div className="flex gap-1 bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-semibold overflow-x-auto">
          {['ALL', 'Pendiente', 'En Ruta', 'Entregado', 'Anulado'].map((st) => (
            <button
              key={st}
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

      {/* Tarjeta de Recaudo del Turno para el Domiciliario */}
      {isDom && (
        <div className="bg-gradient-to-r from-purple-700/90 to-orange-600/90 text-white p-5 rounded-2xl shadow-xl border border-orange-400/30 flex items-center justify-between">
          <div>
            <p className="text-orange-100 text-xs uppercase font-bold tracking-wider">
              Resumen de Recaudo del Turno (Efectivo a Caja)
            </p>
            <p className="text-3xl font-black mt-1">{formatCOP(efectivoEnManoHoy)}</p>
          </div>
          <Truck className="w-11 h-11 text-orange-200" />
        </div>
      )}

      {/* Lista de Pedidos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleOrders.length === 0 ? (
          <div className="md:col-span-2 bg-[#0f1229] p-10 rounded-2xl border border-purple-500/20 text-center text-slate-500">
            No hay entregas en esta vista.
          </div>
        ) : (
          visibleOrders.map((o) => (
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
                <p className="text-xs text-slate-400 mt-1">
                  {formatDateTime(o.fecha)} · Domiciliario:{' '}
                  <strong className="text-slate-200">{o.domiciliario}</strong>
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
              </div>

              <div className="border-t border-purple-500/15 pt-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-400">
                    Cobrar ({o.medioPago})
                  </p>
                  <p className="font-black text-orange-400 text-lg">{formatCOP(o.total)}</p>
                </div>

                <div className="flex gap-2">
                  {o.estado === 'Pendiente' && (
                    <button
                      onClick={() => updateOrderStatus(o, 'En Ruta')}
                      className="px-3 py-2 bg-purple-600 text-white text-xs font-bold rounded-xl hover:bg-purple-500"
                    >
                      Salir a Ruta
                    </button>
                  )}
                  {canConfirmDelivery && (o.estado === 'Pendiente' || o.estado === 'En Ruta') && (
                    <button
                      onClick={() => {
                        setDeliverModalOrder(o);
                        setDeliveryPaymentMethod(o.medioPago || 'Efectivo');
                      }}
                      className="px-3 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-500"
                    >
                      Confirmar Entrega
                    </button>
                  )}
                  {isAdmin && o.estado !== 'Anulado' && (
                    <button
                      onClick={() => setConfirmCancelOrder(o)}
                      className="px-3 py-2 bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-bold rounded-xl hover:bg-rose-500/25"
                    >
                      Anular
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal Confirmar Entrega + Método de Pago */}
      <Modal
        isOpen={!!deliverModalOrder}
        onClose={() => setDeliverModalOrder(null)}
        title={`Confirmar Entrega ${deliverModalOrder?.consecutivo || ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            Cliente: <strong className="text-white">{deliverModalOrder?.clienteNombre}</strong>
            <br />
            Saldo por cobrar: <strong className="text-orange-400">{formatCOP(deliverModalOrder?.saldoPendiente || 0)}</strong>
          </p>
          {(Number(deliverModalOrder?.saldoPendiente) || 0) > 0 ? <div>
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
          </div> : <p className="text-xs text-emerald-300">Este despacho no tiene saldo pendiente. Se conservará el medio de pago ya registrado.</p>}
          <button
            onClick={handleConfirmDeliveryWithPayment}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl"
          >
            Marcar como Entregado
          </button>
        </div>
      </Modal>

      {/* Modal Confirmación Anulación */}
      <Modal
        isOpen={!!confirmCancelOrder}
        onClose={() => setConfirmCancelOrder(null)}
        title="Anular Despacho (Contra-asiento)"
      >
        <p className="text-sm text-slate-300 mb-4">
          ¿Confirmas anular el pedido <strong>{confirmCancelOrder?.consecutivo}</strong>? El
          stock regresará al inventario y se registrará un contra-asiento inmutable.
        </p>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setConfirmCancelOrder(null)}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-300 bg-[#161a38]"
          >
            Cancelar
          </button>
          <button
            onClick={() => handleAnularOrder(confirmCancelOrder)}
            className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-500"
          >
            Sí, Anular
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ============================================================================
// MÓDULO 4: CAJA, REPARTO Y GASTOS OPERATIVOS (SOLO ADMINISTRADOR)
// ============================================================================
function FinanceView({ kpis, config, movements, activeOperator, showToast, nextConsecutivo }) {
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState('Nómina / Domiciliarios');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [saving, setSaving] = useState(false);

  const expenses = movements.filter((m) => m.tipo === 'GASTO_OPERATIVO');

  const handleAddExpense = async (e) => {
    e.preventDefault();
    const val = Math.round(Number(monto) || 0);
    if (!concepto.trim() || val <= 0) {
      return showToast('Ingresa concepto y monto válido', 'warning');
    }
    setSaving(true);
    try {
      await addDoc(getColRef('movements'), {
        consecutivo: nextConsecutivo('MOV', movements),
        tipo: 'GASTO_OPERATIVO',
        descripcion: `[${categoria}] ${concepto.trim()}`,
        monto: val,
        costoReposicion: 0,
        montoOperativo: -val,
        montoUtilidad: 0,
        medioPago,
        usuario: activeOperator.nombre,
        rol: activeOperator.rol,
        fecha: new Date().toISOString()
      });
      setConcepto('');
      setMonto('');
      showToast('Gasto operativo descontado de la bolsa operativa');
    } catch (err) {
      showToast('Error registrando gasto', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-white">Caja, Bolsas Financieras y Gastos</h2>
        <p className="text-sm text-slate-400">
          Los gastos descuentan de la Bolsa Operativa ({config.porcentajeOperativo}% del margen)
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard title="Fondo Reposición" value={formatCOP(kpis.fondoReposicion)} subtitle="Para compras a proveedores" icon={Package} accent="indigo" />
        <KpiCard title="Bolsa Costos Operativos" value={formatCOP(kpis.bolsaOperativa)} subtitle="Disponible tras gastos" icon={Wallet} accent="orange" />
        <KpiCard title="Bolsa Utilidades Netas" value={formatCOP(kpis.bolsaUtilidades)} subtitle="Ganancia neta protegida" icon={TrendingUp} accent="emerald" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddExpense}
          className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-4 h-fit"
        >
          <h3 className="font-bold text-white">Registrar Gasto Operativo</h3>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Categoría</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option>Nómina / Domiciliarios</option>
              <option>Arriendo Bodega</option>
              <option>Servicios Públicos</option>
              <option>Transporte / Combustible</option>
              <option>Caja Menor / Insumos</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Descripción</label>
            <input
              type="text"
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Ej: Pago quincena Mono, recibo energía..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Monto ($)</label>
              <input
                type="number"
                min="1"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                placeholder="50000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Medio</label>
              <select
                value={medioPago}
                onChange={(e) => setMedioPago(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option>Efectivo</option>
                <option>Transferencia</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 text-white font-bold rounded-xl shadow-md transition"
          >
            {saving ? 'Guardando...' : 'Registrar Gasto Operativo'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-3">Últimos Gastos Operativos</h3>
          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {expenses.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-8">
                No hay gastos operativos registrados.
              </p>
            ) : (
              expenses.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#161a38] border border-purple-500/15"
                >
                  <div>
                    <p className="font-semibold text-sm text-white">{g.descripcion}</p>
                    <p className="text-xs text-slate-400">
                      {formatDateTime(g.fecha)} · {g.medioPago} · {g.usuario}
                    </p>
                  </div>
                  <span className="font-extrabold text-rose-400 text-sm">
                    -{formatCOP(g.monto)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MÓDULO 5: CRÉDITOS CLIENTES (CxC), PROVEEDORES (CxP) Y CRUCES
// ============================================================================
function CreditsAndCrossingsView({
  clients,
  suppliers,
  products,
  movements,
  config,
  activeOperator,
  isAdmin,
  showToast,
  nextConsecutivo
}) {
  const [subTab, setSubTab] = useState('cxc');
  const [abonoModal, setAbonoModal] = useState(null);
  const [abonoMonto, setAbonoMonto] = useState('');
  const [abonoMedio, setAbonoMedio] = useState('Efectivo');

  const [buySupplierId, setBuySupplierId] = useState('');
  const [buyProductId, setBuyProductId] = useState('');
  const [buyQty, setBuyQty] = useState(1);
  const [buyTipo, setBuyTipo] = useState('Crédito');

  const [crossSupplierId, setCrossSupplierId] = useState('');
  const [crossClientId, setCrossClientId] = useState('');
  const [crossMonto, setCrossMonto] = useState('');
  const [crossNota, setCrossNota] = useState('');

  const handleAbono = async () => {
    const val = Math.round(Number(abonoMonto) || 0);
    if (val <= 0) return showToast('Monto inválido', 'warning');
    const entity = abonoModal?.entity;
    if (!entity) return;
    const isClient = abonoModal.type === 'client';
    const entityRef = getDocRef(isClient ? 'clients' : 'suppliers', entity.id);
    const movementRef = doc(getColRef('movements'));
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(entityRef);
        if (!snap.exists()) throw new Error('El registro ya no existe');
        const current = snap.data();
        const debt = Number(isClient ? current.saldoCxC : current.saldoCxP) || 0;
        if (val > debt) throw new Error('El abono supera el saldo pendiente actual');
        tx.update(entityRef, isClient
          ? { saldoCxC: debt - val, ultimoAbonoMovimientoId: movementRef.id }
          : { saldoCxP: debt - val });
        if (isClient) {
          // Regla de costo 70% heredada del sistema original; debe validarse con contabilidad.
          const split = calcularRepartoFinanciero(val, Math.round(val * 0.7), config.porcentajeOperativo);
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'), tipo: 'ABONO_CLIENTE',
            descripcion: `Abono a crédito de ${current.nombre}`, monto: val,
            costoReposicion: split.costoReposicion, montoOperativo: split.montoOperativo,
            montoUtilidad: split.montoUtilidad, medioPago: abonoMedio,
            usuario: activeOperator.nombre, rol: activeOperator.rol, fecha: new Date().toISOString(),
            referenciaId: entity.id
          });
        } else {
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'), tipo: 'ABONO_PROVEEDOR',
            descripcion: `Abono a deuda con proveedor ${current.nombre}`, monto: val,
            costoReposicion: -val, montoOperativo: 0, montoUtilidad: 0,
            medioPago: abonoMedio, usuario: activeOperator.nombre, rol: activeOperator.rol,
            fecha: new Date().toISOString(), referenciaProveedorId: entity.id, proveedorId: entity.id
          });
        }
      });
      setAbonoModal(null); setAbonoMonto('');
      showToast('Abono registrado correctamente');
    } catch (err) {
      showToast(err.message || 'Error al registrar abono', 'error');
    }
  };

  const handleRegisterPurchase = async (e) => {
    e.preventDefault();
    const qty = Number(buyQty);
    const sup = suppliers.find((s) => s.id === buySupplierId);
    const prod = products.find((p) => p.id === buyProductId);
    if (!Number.isInteger(qty) || qty <= 0) return showToast('La cantidad debe ser un entero mayor que cero', 'warning');
    if (!sup || !prod) return showToast('Selecciona proveedor y producto', 'warning');
    const supplierRef = getDocRef('suppliers', sup.id);
    const productRef = getDocRef('products', prod.id);
    const movementRef = doc(getColRef('movements'));
    try {
      await runTransaction(db, async (tx) => {
        const [supplierSnap, productSnap] = await Promise.all([tx.get(supplierRef), tx.get(productRef)]);
        if (!supplierSnap.exists() || !productSnap.exists()) throw new Error('Proveedor o producto ya no existe');
        const currentProduct = productSnap.data();
        const currentSupplier = supplierSnap.data();
        if (currentProduct.activo === false) throw new Error('No se puede ingresar mercancía a un producto archivado. Reactívalo primero.');
        const total = (Number(currentProduct.costo) || 0) * qty;
        tx.update(productRef, { stock: (Number(currentProduct.stock) || 0) + qty });
        if (buyTipo === 'Crédito') tx.update(supplierRef, { saldoCxP: (Number(currentSupplier.saldoCxP) || 0) + total });
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: buyTipo === 'Contado' ? 'COMPRA_PROVEEDOR' : 'COMPRA_CREDITO',
          descripcion: `Entrada ${qty}x ${currentProduct.nombre} de ${currentSupplier.nombre} (${buyTipo})`,
          monto: buyTipo === 'Contado' ? total : 0,
          costoReposicion: buyTipo === 'Contado' ? -total : 0,
          montoOperativo: 0, montoUtilidad: 0,
          medioPago: buyTipo === 'Contado' ? 'Efectivo' : 'Crédito',
          usuario: activeOperator.nombre, rol: activeOperator.rol,
          fecha: new Date().toISOString(), referenciaId: productRef.id,
          productoId: productRef.id, proveedorId: supplierRef.id, cantidad: qty
        });
      });
      setBuyQty(1); showToast('Entrada de mercancía registrada');
    } catch (err) {
      showToast(err.message || 'Error registrando compra', 'error');
    }
  };

  const handleCrossing = async (e) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === crossSupplierId);
    const cli = clients.find((c) => c.id === crossClientId);
    const val = Math.round(Number(crossMonto) || 0);
    if (!sup || !cli || val <= 0) return showToast('Selecciona proveedor, cliente y monto válido', 'warning');
    const supplierRef = getDocRef('suppliers', sup.id);
    const clientRef = getDocRef('clients', cli.id);
    const movementRef = doc(getColRef('movements'));
    try {
      await runTransaction(db, async (tx) => {
        const [supplierSnap, clientSnap] = await Promise.all([tx.get(supplierRef), tx.get(clientRef)]);
        if (!supplierSnap.exists() || !clientSnap.exists()) throw new Error('Cliente o proveedor ya no existe');
        const supplierDebt = Number(supplierSnap.data().saldoCxP) || 0;
        const clientDebt = Number(clientSnap.data().saldoCxC) || 0;
        if (val > supplierDebt || val > clientDebt) throw new Error('El cruce supera el saldo pendiente de alguna cuenta');
        tx.update(supplierRef, { saldoCxP: supplierDebt - val });
        tx.update(clientRef, { saldoCxC: clientDebt - val });
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'), tipo: 'CRUCE_PROVEEDOR',
          descripcion: `Cruce de cuentas: ${supplierSnap.data().nombre} (CxP) <-> ${clientSnap.data().nombre} (CxC) | ${crossNota || 'Compensación directa'}`,
          monto: val, costoReposicion: 0, montoOperativo: 0, montoUtilidad: 0,
          medioPago: 'Cruce (Sin Efectivo)', usuario: activeOperator.nombre,
          rol: activeOperator.rol, fecha: new Date().toISOString(),
          clienteId: clientRef.id, proveedorId: supplierRef.id
        });
      });
      setCrossMonto(''); setCrossNota('');
      showToast('Cruce de cuentas aplicado sin mover efectivo en caja');
    } catch (err) {
      showToast(err.message || 'Error al registrar cruce', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold text-white">
          {isAdmin ? 'Créditos y Cruces de Cuentas' : 'Cobro de Créditos a Clientes (CxC)'}
        </h2>
        {isAdmin && (
          <div className="flex bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold">
            <button
              onClick={() => setSubTab('cxc')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'cxc' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Clientes (CxC)
            </button>
            <button
              onClick={() => setSubTab('cxp')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'cxp' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Proveedores (CxP)
            </button>
            <button
              onClick={() => setSubTab('crossing')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'crossing' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Cruces Proveedor
            </button>
          </div>
        )}
      </div>

      {/* SUBTAB 1: CRÉDITOS A CLIENTES */}
      {subTab === 'cxc' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {clients.map((c) => (
            <div
              key={c.id}
              className="bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20 flex items-center justify-between"
            >
              <div>
                <h4 className="font-bold text-white">{c.nombre}</h4>
                <p className="text-xs text-slate-400">
                  Cupo: {formatCOP(c.limiteCredito)} · {c.telefono}
                </p>
                <p className="text-lg font-black text-purple-300 mt-1">
                  Debe: {formatCOP(c.saldoCxC || 0)}
                </p>
              </div>
              <button
                onClick={() => setAbonoModal({ type: 'client', entity: c })}
                disabled={(c.saldoCxC || 0) <= 0}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-xl"
              >
                Registrar Abono
              </button>
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 2: PROVEEDORES (SOLO ADMIN) */}
      {subTab === 'cxp' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRegisterPurchase}
            className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-3 h-fit"
          >
            <h3 className="font-bold text-white">Registrar Entrada de Mercancía</h3>
            <select
              value={buySupplierId}
              onChange={(e) => setBuySupplierId(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Seleccionar Proveedor...</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
            <select
              value={buyProductId}
              onChange={(e) => setBuyProductId(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Seleccionar Producto...</option>
              {products.filter((product) => product.activo !== false).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre} (Costo: {formatCOP(p.costo)})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min="1"
                value={buyQty}
                onChange={(e) => setBuyQty(e.target.value)}
                placeholder="Cantidad"
                className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <select
                value={buyTipo}
                onChange={(e) => setBuyTipo(e.target.value)}
                className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="Crédito">A Crédito (CxP)</option>
                <option value="Contado">De Contado</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl"
            >
              Registrar Entrada
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {suppliers.map((s) => (
              <div
                key={s.id}
                className="bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20 flex items-center justify-between"
              >
                <div>
                  <h4 className="font-bold text-white">{s.nombre}</h4>
                  <p className="text-xs text-slate-400">
                    Contacto: {s.contacto} · {s.telefono}
                  </p>
                  <p className="text-lg font-black text-rose-400 mt-1">
                    Debemos: {formatCOP(s.saldoCxP || 0)}
                  </p>
                </div>
                <button
                  onClick={() => setAbonoModal({ type: 'supplier', entity: s })}
                  disabled={(s.saldoCxP || 0) <= 0}
                  className="px-3.5 py-2 bg-purple-600 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-xl"
                >
                  Abonar Deuda
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 3: CRUCE DE CUENTAS (SOLO ADMIN) */}
      {subTab === 'crossing' && isAdmin && (
        <form
          onSubmit={handleCrossing}
          className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/20 max-w-2xl space-y-4"
        >
          <div className="flex items-start gap-3 bg-purple-500/15 border border-purple-500/30 p-3.5 rounded-xl text-xs text-purple-200">
            <ArrowLeftRight className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
            <p>
              <strong>Cruce de Cuentas (Compensación):</strong> Descuenta simultáneamente lo que
              debemos a un proveedor (CxP) contra lo que nos debe un cliente/aliado (CxC), sin
              mover efectivo falso en caja.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Proveedor (Descuenta CxP)
              </label>
              <select
                value={crossSupplierId}
                onChange={(e) => setCrossSupplierId(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="">Seleccionar...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} (CxP: {formatCOP(s.saldoCxP)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Cliente / Cuenta (Descuenta CxC)
              </label>
              <select
                value={crossClientId}
                onChange={(e) => setCrossClientId(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="">Seleccionar...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} (CxC: {formatCOP(c.saldoCxC)})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Monto a Cruzar ($)
              </label>
              <input
                type="number"
                min="1"
                value={crossMonto}
                onChange={(e) => setCrossMonto(e.target.value)}
                placeholder="150000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Soporte / Nota
              </label>
              <input
                type="text"
                value={crossNota}
                onChange={(e) => setCrossNota(e.target.value)}
                placeholder="Ej: Factura #402 cruzada"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-6 py-3 bg-gradient-to-r from-purple-600 to-orange-500 text-white font-bold rounded-xl"
          >
            Ejecutar Cruce de Cuentas
          </button>
        </form>
      )}

      {/* Modal de Abono */}
      <Modal
        isOpen={!!abonoModal}
        onClose={() => setAbonoModal(null)}
        title={
          abonoModal?.type === 'client'
            ? `Abono de ${abonoModal?.entity?.nombre}`
            : `Abono a ${abonoModal?.entity?.nombre}`
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            Saldo actual:{' '}
            <strong className="text-orange-400">
              {formatCOP(
                abonoModal?.type === 'client'
                  ? abonoModal?.entity?.saldoCxC
                  : abonoModal?.entity?.saldoCxP
              )}
            </strong>
          </p>
          <input
            type="number"
            value={abonoMonto}
            onChange={(e) => setAbonoMonto(e.target.value)}
            placeholder="Monto del abono ($)"
            className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
          <select
            value={abonoMedio}
            onChange={(e) => setAbonoMedio(e.target.value)}
            className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          >
            <option>Efectivo</option>
            <option>Transferencia</option>
          </select>
          <button
            onClick={handleAbono}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl"
          >
            Confirmar Abono
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ============================================================================
// MÓDULO 6: INVENTARIO, CLIENTES Y PROVEEDORES (DESPACHADOR NO VE COSTOS)
// ============================================================================
function MastersView({ products, clients, suppliers, orders, movements, isAdmin, activeOperator, showToast }) {
  const [tab, setTab] = useState('products');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({});

  const openNew = () => {
    if (tab === 'products')
      setForm({ sku: '', nombre: '', costo: 0, precio: 0, stock: 0, minStock: 5, activo: true });
    if (tab === 'clients')
      setForm({
        nombre: '',
        telefono: '',
        direccion: '',
        tarifaTipo: 'Estándar',
        descuentoFijo: 0,
        limiteCredito: 500000,
        saldoCxC: 0
      });
    if (tab === 'suppliers')
      setForm({ nombre: '', contacto: '', telefono: '', saldoCxP: 0 });
    setModalOpen(true);
  };

  const handleDelete = async (record) => {
    if (!isAdmin) return showToast('Solo el administrador puede eliminar registros', 'warning');
    if (tab === 'products' && Number(record.stock || 0) !== 0) return showToast('Ajusta primero el stock a cero; no se elimina un producto con existencias', 'warning');
    if (tab === 'products' && orders.some((order) => order.estado !== 'Anulado' && (order.items || []).some((item) => item.productId === record.id))) return showToast('No se puede eliminar: el producto está referenciado por pedidos. Consérvalo para proteger el historial y las anulaciones.', 'warning');
    if (tab === 'products' && movements.some((movement) => movement.referenciaId === record.id && ['INVENTARIO_ALTA', 'AJUSTE_INVENTARIO', 'COMPRA_PROVEEDOR', 'COMPRA_CREDITO'].includes(movement.tipo))) return showToast('No se puede eliminar: el producto tiene movimientos históricos de inventario o compras. Archívalo para conservar la trazabilidad.', 'warning');
    if (tab === 'clients' && Number(record.saldoCxC || 0) > 0) return showToast('No se puede eliminar un cliente con cartera pendiente', 'warning');
    if (tab === 'clients' && orders.some((order) => order.clienteId === record.id)) return showToast('No se puede eliminar: el cliente tiene historial de pedidos. Conserva el registro para proteger la trazabilidad.', 'warning');
    if (tab === 'clients' && movements.some((movement) => (movement.referenciaId === record.id && movement.tipo === 'ABONO_CLIENTE') || movement.clienteId === record.id)) return showToast('No se puede eliminar: el cliente tiene movimientos históricos de cartera o cruces. Conserva el registro para proteger la trazabilidad.', 'warning');
    if (tab === 'suppliers' && Number(record.saldoCxP || 0) > 0) return showToast('No se puede eliminar un proveedor con deuda pendiente', 'warning');
    if (tab === 'suppliers' && movements.some((movement) => movement.proveedorId === record.id || movement.referenciaProveedorId === record.id)) return showToast('No se puede eliminar: el proveedor tiene movimientos históricos. Conserva el registro para proteger la trazabilidad.', 'warning');
    if (!window.confirm(`¿Eliminar definitivamente ${record.nombre}? Los movimientos y pedidos históricos conservarán sus descripciones.`)) return;
    try {
      const batch = writeBatch(db);
      batch.delete(getDocRef(tab, record.id));
      const auditRef = doc(getColRef('movements'));
      batch.set(auditRef, {
        tipo: 'ELIMINACION_MAESTRO', descripcion: `Eliminación de ${tab}: ${record.nombre}`,
        referenciaId: record.id, monto: 0, costoReposicion: 0, montoOperativo: 0,
        montoUtilidad: 0, medioPago: 'Sistema', usuario: activeOperator?.nombre || 'Administrador',
        rol: 'Administrador', fecha: new Date().toISOString()
      });
      await batch.commit();
      showToast('Registro eliminado y acción auditada', 'warning');
    } catch (err) {
      console.error(err);
      showToast('Error eliminando registro. Verifica permisos de Firestore.', 'error');
    }
  };

  const handleToggleProductActive = async (product) => {
    if (!isAdmin) return showToast('Solo el administrador puede cambiar el estado de productos', 'warning');
    const nextActive = product.activo === false;
    try {
      const batch = writeBatch(db);
      batch.update(getDocRef('products', product.id), { activo: nextActive });
      const auditRef = doc(getColRef('movements'));
      batch.set(auditRef, {
        tipo: nextActive ? 'PRODUCTO_REACTIVADO' : 'PRODUCTO_ARCHIVADO',
        descripcion: `${nextActive ? 'Reactivación' : 'Archivado'} de producto: ${product.nombre}`,
        referenciaId: product.id, monto: 0, costoReposicion: 0, montoOperativo: 0,
        montoUtilidad: 0, medioPago: 'Sistema', usuario: activeOperator?.nombre || '',
        rol: 'Administrador', fecha: new Date().toISOString()
      });
      await batch.commit();
      showToast(nextActive ? 'Producto reactivado' : 'Producto archivado');
    } catch (err) {
      console.error(err);
      showToast('No fue posible cambiar el estado del producto', 'error');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.nombre?.trim()) return showToast('El nombre es obligatorio', 'warning');
    try {
      const payload = { ...form, nombre: form.nombre.trim() };
      if (tab === 'products') {
        payload.costo = Number(payload.costo);
        payload.precio = Number(payload.precio);
        payload.stock = Number(payload.stock);
        payload.minStock = Number(payload.minStock);
        payload.activo = payload.activo !== false;
        if (![payload.costo, payload.precio, payload.stock, payload.minStock].every(Number.isFinite) || payload.costo < 0 || payload.precio < 0 || payload.stock < 0 || payload.minStock < 0) return showToast('Costo, precio y existencias deben ser valores válidos no negativos', 'warning');
        if (!Number.isInteger(payload.stock) || !Number.isInteger(payload.minStock)) return showToast('Las existencias deben ser números enteros', 'warning');
      }
      if (tab === 'clients') {
        payload.descuentoFijo = Number(payload.descuentoFijo) || 0;
        payload.limiteCredito = Number(payload.limiteCredito) || 0;
        if (!form.id) payload.saldoCxC = 0; else delete payload.saldoCxC;
      }
      if (tab === 'suppliers') {
        payload.saldoCxP = Number(payload.saldoCxP) || 0;
      }

      if (tab === 'clients') {
        payload.descuentoFijo = Number(payload.descuentoFijo) || 0;
        payload.limiteCredito = Number(payload.limiteCredito) || 0;
        if (payload.descuentoFijo < 0 || payload.descuentoFijo > 100 || payload.limiteCredito < 0) return showToast('Descuento o cupo de crédito inválido', 'warning');
      }
      if (tab === 'suppliers') payload.saldoCxP = Number(payload.saldoCxP) || 0;

      if (form.id) {
        const { id, ...rest } = payload;
        if (tab === 'products') {
          const productRef = getDocRef('products', id);
          const auditRef = doc(getColRef('movements'));
          await runTransaction(db, async (tx) => {
            const currentSnap = await tx.get(productRef);
            if (!currentSnap.exists()) throw new Error('El producto ya no existe');
            const currentStock = Number(currentSnap.data().stock) || 0;
            tx.update(productRef, rest);
            if (payload.stock !== currentStock) {
              tx.set(auditRef, {
                tipo: 'AJUSTE_INVENTARIO', descripcion: `Ajuste manual de inventario: ${payload.nombre}`,
                referenciaId: id, productoId: id, stockAnterior: currentStock,
                stockNuevo: payload.stock, diferencia: payload.stock - currentStock,
                monto: 0, costoReposicion: 0, montoOperativo: 0, montoUtilidad: 0,
                medioPago: 'Sistema', usuario: activeOperator?.nombre || '',
                rol: activeOperator?.rol || '', fecha: new Date().toISOString()
              });
            }
          });
        } else {
          await updateDoc(getDocRef(tab, id), rest);
        }
      } else if (tab === 'products') {
        delete payload.id;
        const batch = writeBatch(db);
        const productRef = doc(getColRef('products'));
        batch.set(productRef, payload);
        if (payload.stock > 0) {
          const auditRef = doc(getColRef('movements'));
          batch.set(auditRef, { tipo: 'INVENTARIO_ALTA', descripcion: `Inventario inicial: ${payload.nombre}`, referenciaId: productRef.id, stockAnterior: 0, stockNuevo: payload.stock, diferencia: payload.stock, monto: 0, costoReposicion: 0, montoOperativo: 0, montoUtilidad: 0, medioPago: 'Sistema', usuario: activeOperator?.nombre || '', rol: activeOperator?.rol || '', fecha: new Date().toISOString() });
        }
        await batch.commit();
      } else {
        await addDoc(getColRef(tab), payload);
      }
      setModalOpen(false);
      showToast('Registro guardado');
    } catch (err) {
      showToast('Error guardando registro', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold">
          <button
            onClick={() => setTab('products')}
            className={`px-3 py-2 rounded-lg ${
              tab === 'products' ? 'bg-purple-600 text-white' : 'text-slate-400'
            }`}
          >
            Inventario ({products.length})
          </button>
          <button
            onClick={() => setTab('clients')}
            className={`px-3 py-2 rounded-lg ${
              tab === 'clients' ? 'bg-purple-600 text-white' : 'text-slate-400'
            }`}
          >
            Clientes ({clients.length})
          </button>
          {isAdmin && (
            <button
              onClick={() => setTab('suppliers')}
              className={`px-3 py-2 rounded-lg ${
                tab === 'suppliers' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Proveedores ({suppliers.length})
            </button>
          )}
        </div>
        {(isAdmin || tab === 'clients') && (
          <button
            onClick={openNew}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-purple-600 to-orange-500 text-white text-xs font-bold rounded-xl shadow-sm"
          >
            <Plus className="w-4 h-4" /> Nuevo Registro
          </button>
        )}
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#161a38] text-slate-400 text-xs uppercase border-b border-purple-500/20">
            {tab === 'products' && (
              <tr>
                <th className="p-3.5">Producto</th>
                {isAdmin && <th className="p-3.5">Costo Compra</th>}
                <th className="p-3.5">Precio Venta</th>
                <th className="p-3.5">Stock</th>
                {isAdmin && <th className="p-3.5"></th>}
              </tr>
            )}
            {tab === 'clients' && (
              <tr>
                <th className="p-3.5">Cliente</th>
                <th className="p-3.5">Tarifa</th>
                <th className="p-3.5">CxC Actual</th>
                <th className="p-3.5"></th>
              </tr>
            )}
            {tab === 'suppliers' && isAdmin && (
              <tr>
                <th className="p-3.5">Proveedor</th>
                <th className="p-3.5">Contacto</th>
                <th className="p-3.5">CxP Actual</th>
                <th className="p-3.5"></th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-purple-500/10">
            {tab === 'products' &&
              products.map((p) => (
                <tr key={p.id} className="hover:bg-[#161a38]/60">
                  <td className="p-3.5">
                    <p className="font-bold text-white">{p.nombre}</p>
                    <p className="text-xs text-purple-300 font-mono">{p.sku}</p>
                    {p.activo === false && <span className="inline-block mt-1 text-[10px] rounded bg-slate-700 px-2 py-0.5 text-slate-300">Archivado</span>}
                  </td>
                  {isAdmin && <td className="p-3.5 text-slate-300">{formatCOP(p.costo)}</td>}
                  <td className="p-3.5 font-bold text-orange-400">{formatCOP(p.precio)}</td>
                  <td className="p-3.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        p.stock <= (p.minStock || 5)
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {p.stock}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <button onClick={() => { setForm(p); setModalOpen(true); }} className="p-1.5 text-slate-400 hover:text-orange-400" title="Editar producto / inventario"><Edit3 className="w-4 h-4" /></button>
                      <button onClick={() => handleToggleProductActive(p)} className="p-1.5 text-amber-300 hover:text-amber-200" title={p.activo === false ? 'Reactivar producto' : 'Archivar producto'}>{p.activo === false ? <UserCheck className="w-4 h-4" /> : <UserX className="w-4 h-4" />}</button>
                      <button onClick={() => handleDelete(p)} className="p-1.5 text-rose-400 hover:text-rose-300" title="Eliminar producto"><Delete className="w-4 h-4" /></button>
                    </td>
                  )}
                </tr>
              ))}

            {tab === 'clients' &&
              clients.map((c) => (
                <tr key={c.id} className="hover:bg-[#161a38]/60">
                  <td className="p-3.5">
                    <p className="font-bold text-white">{c.nombre}</p>
                    <p className="text-xs text-slate-400">
                      {c.telefono} {c.direccion ? `· ${c.direccion}` : ''}
                    </p>
                  </td>
                  <td className="p-3.5">
                    {c.tarifaTipo === 'Especial' ? (
                      <span className="bg-emerald-500/20 text-emerald-300 text-xs font-bold px-2.5 py-0.5 rounded-full">
                        Especial (-{c.descuentoFijo}%)
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Estándar</span>
                    )}
                  </td>
                  <td className="p-3.5 font-bold text-purple-300">{formatCOP(c.saldoCxC)}</td>
                  <td className="p-3.5 text-right whitespace-nowrap">
                    {isAdmin && <button onClick={() => { setForm(c); setModalOpen(true); }} className="p-1.5 text-slate-400 hover:text-orange-400" title="Editar cliente"><Edit3 className="w-4 h-4" /></button>}
                    {isAdmin && <button onClick={() => handleDelete(c)} className="p-1.5 text-rose-400 hover:text-rose-300" title="Eliminar cliente"><Delete className="w-4 h-4" /></button>}
                  </td>
                </tr>
              ))}

            {tab === 'suppliers' &&
              isAdmin &&
              suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-[#161a38]/60">
                  <td className="p-3.5 font-bold text-white">{s.nombre}</td>
                  <td className="p-3.5 text-xs text-slate-400">
                    {s.contacto} · {s.telefono}
                  </td>
                  <td className="p-3.5 font-bold text-rose-400">{formatCOP(s.saldoCxP)}</td>
                  <td className="p-3.5 text-right whitespace-nowrap">
                    <button onClick={() => { setForm(s); setModalOpen(true); }} className="p-1.5 text-slate-400 hover:text-orange-400" title="Editar proveedor"><Edit3 className="w-4 h-4" /></button>
                    <button onClick={() => handleDelete(s)} className="p-1.5 text-rose-400 hover:text-rose-300" title="Eliminar proveedor"><Delete className="w-4 h-4" /></button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Modal CRUD */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Editar Registro' : 'Nuevo Registro'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          {tab === 'products' && isAdmin && (
            <>
              <input
                placeholder="SKU (ej: FER-006)"
                value={form.sku || ''}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Nombre del producto"
                value={form.nombre || ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Costo unitario ($)"
                  value={form.costo || ''}
                  onChange={(e) => setForm({ ...form, costo: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
                <input
                  type="number"
                  placeholder="Precio venta ($)"
                  value={form.precio || ''}
                  onChange={(e) => setForm({ ...form, precio: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Stock actual"
                  value={form.stock ?? ''}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
                <input
                  type="number"
                  placeholder="Stock mínimo"
                  value={form.minStock ?? ''}
                  onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
            </>
          )}

          {tab === 'clients' && (
            <>
              <input
                placeholder="Nombre del cliente / negocio"
                value={form.nombre || ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Teléfono"
                value={form.telefono || ''}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Dirección de entrega"
                value={form.direccion || ''}
                onChange={(e) => setForm({ ...form, direccion: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={form.tarifaTipo || 'Estándar'}
                  onChange={(e) => setForm({ ...form, tarifaTipo: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                >
                  <option value="Estándar">Tarifa Estándar</option>
                  <option value="Especial">Tarifa Especial</option>
                </select>
                {form.tarifaTipo === 'Especial' && (
                  <input
                    type="number"
                    placeholder="% Descuento fijo"
                    value={form.descuentoFijo || ''}
                    onChange={(e) => setForm({ ...form, descuentoFijo: e.target.value })}
                    className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                )}
              </div>
              <input
                type="number"
                placeholder="Límite de crédito ($)"
                value={form.limiteCredito || ''}
                onChange={(e) => setForm({ ...form, limiteCredito: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </>
          )}

          {tab === 'suppliers' && isAdmin && (
            <>
              <input
                placeholder="Nombre del proveedor"
                value={form.nombre || ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Persona de contacto"
                value={form.contacto || ''}
                onChange={(e) => setForm({ ...form, contacto: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Teléfono"
                value={form.telefono || ''}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </>
          )}

          <button
            type="submit"
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl"
          >
            Guardar
          </button>
        </form>
      </Modal>
    </div>
  );
}

// ============================================================================
// MÓDULO 7: LIBRO INMUTABLE DE AUDITORÍA (SOLO ADMINISTRADOR)
// ============================================================================
function AuditLedgerView({ movements, onExportCSV }) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');

  const filtered = movements.filter((m) => {
    if (typeFilter !== 'ALL' && m.tipo !== typeFilter) return false;
    return (
      (m.descripcion || '').toLowerCase().includes(search.toLowerCase()) ||
      (m.consecutivo || '').toLowerCase().includes(search.toLowerCase()) ||
      (m.usuario || '').toLowerCase().includes(search.toLowerCase())
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-orange-400" /> Libro Inmutable de Auditoría
          </h2>
          <p className="text-sm text-slate-400">
            Registro cronológico de operaciones, repartos y accesos al sistema
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs text-white"
          >
            <option value="ALL">Todos los eventos</option>
            <option value="VENTA">Ventas</option>
            <option value="ENTREGA_CONFIRMADA">Entregas</option>
            <option value="GASTO_OPERATIVO">Gastos</option>
            <option value="CRUCE_PROVEEDOR">Cruces</option>
            <option value="ACCESO_LOGIN">Inicios de Sesión</option>
            <option value="ACCESO_LOGOUT">Cierres de Sesión</option>
          </select>
          <input
            type="text"
            placeholder="Buscar usuario o detalle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white"
          />
          <button
            onClick={onExportCSV}
            className="px-3.5 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-bold text-white flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-orange-400" /> CSV
          </button>
        </div>
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-[#161a38] text-slate-400 text-xs uppercase border-b border-purple-500/20">
            <tr>
              <th className="p-3">Consecutivo / Fecha</th>
              <th className="p-3">Evento</th>
              <th className="p-3">Descripción</th>
              <th className="p-3">Monto</th>
              <th className="p-3">Reparto (Rep / Op / Util)</th>
              <th className="p-3">Usuario</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/10">
            {filtered.map((m) => (
              <tr key={m.id} className="hover:bg-[#161a38]/50">
                <td className="p-3 whitespace-nowrap">
                  <span className="font-mono font-bold text-purple-300 block">
                    {m.consecutivo}
                  </span>
                  <span className="text-[11px] text-slate-500">{formatDateTime(m.fecha)}</span>
                </td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 font-bold text-[11px]">
                    {m.tipo}
                  </span>
                </td>
                <td className="p-3 max-w-xs text-slate-200">{m.descripcion}</td>
                <td className="p-3 font-bold text-white whitespace-nowrap">
                  {m.monto ? formatCOP(m.monto) : '-'}
                </td>
                <td className="p-3 text-xs whitespace-nowrap text-slate-400">
                  {m.monto
                    ? `${formatCOP(m.costoReposicion)} / ${formatCOP(m.montoOperativo)} / `
                    : '-'}
                  {m.monto ? (
                    <strong className="text-emerald-400">{formatCOP(m.montoUtilidad)}</strong>
                  ) : null}
                </td>
                <td className="p-3 text-xs text-slate-300">{m.usuario}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// MÓDULO 8: GESTIÓN DE USUARIOS Y ROLES (NUEVO - SOLO ADMINISTRADOR)
// ============================================================================
function UsersManagementView({ staff, activeOperator, showToast }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ uid: '', nombre: '', rol: 'Domiciliario', activo: true });

  const openNew = () => {
    setForm({ uid: '', nombre: '', rol: 'Domiciliario', activo: true });
    setModalOpen(true);
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (!form.nombre.trim()) return showToast('Ingresa el nombre del usuario', 'warning');
    const normalizedName = form.nombre.trim().toLocaleLowerCase('es-CO');
    if (staff.some((member) => member.id !== form.id && (member.nombre || '').trim().toLocaleLowerCase('es-CO') === normalizedName)) return showToast('Ya existe un usuario con ese nombre. Usa un nombre identificable para asignar entregas.', 'warning');
    if (form.id === activeOperator.id && form.rol !== 'Administrador') return showToast('No puedes cambiar tu propio perfil de Administrador a otro rol.', 'warning');
    if (!form.id && !/^[A-Za-z0-9_-]{20,}$/.test(String(form.uid || '').trim())) return showToast('Ingresa un UID válido de Firebase Authentication', 'warning');
    try {
      const payload = {
        nombre: form.nombre.trim(),
        rol: form.rol,
        uid: form.id || String(form.uid).trim(),
        activo: form.activo !== false
      };
      if (form.id) {
        await updateDoc(getDocRef('staff', form.id), payload);
        showToast('Usuario actualizado');
      } else {
        await setDoc(getDocRef('staff', String(form.uid).trim()), payload);
        showToast('Perfil de usuario vinculado a Firebase Authentication');
      }
      setModalOpen(false);
    } catch (err) {
      showToast('Error guardando usuario', 'error');
    }
  };

  const toggleActive = async (member) => {
    if (member.id === activeOperator.id) {
      return showToast('No puedes desactivar tu propio usuario activo', 'warning');
    }
    try {
      await updateDoc(getDocRef('staff', member.id), { activo: member.activo === false });
      showToast(
        member.activo === false ? `${member.nombre} reactivado` : `${member.nombre} desactivado`
      );
    } catch (err) {
      showToast('Error cambiando estado', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Usuarios y Roles</h2>
          <p className="text-sm text-slate-400">
            Administra el acceso por rol (Administrador, Despachador y Domiciliario)
          </p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-purple-600 to-orange-500 text-white text-xs font-bold rounded-xl"
        >
          <Plus className="w-4 h-4" /> Crear Usuario
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {staff.map((s) => {
          const isActive = s.activo !== false;
          return (
            <div
              key={s.id}
              className={`bg-[#0f1229] p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                isActive ? 'border-purple-500/25' : 'border-rose-500/25 opacity-60'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-bold text-white">{s.nombre}</h4>
                  <span className="inline-block mt-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300">
                    {s.rol}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-500">UID: {s.id}</span>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-purple-500/15">
                <span
                  className={`text-xs font-semibold ${
                    isActive ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isActive ? '● Activo' : '● Desactivado'}
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setForm(s);
                      setModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#161a38] text-slate-300 hover:text-white text-xs font-semibold"
                  >
                    Editar
                  </button>
                  <button
                    onClick={() => toggleActive(s)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                      isActive
                        ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {isActive ? 'Desactivar' : 'Activar'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Editar Usuario' : 'Nuevo Usuario'}
      >
        <form onSubmit={handleSaveUser} className="space-y-3">
          <div>
            <label className="text-xs text-slate-400 block mb-1">Nombre</label>
            <input
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              placeholder="Ej: David, Sofía..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          {!form.id && <div>
            <label className="text-xs text-slate-400 block mb-1">UID de Firebase Authentication</label>
            <input value={form.uid || ''} onChange={(e) => setForm({ ...form, uid: e.target.value.trim() })} required placeholder="UID del usuario creado en Firebase" className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white font-mono" />
            <p className="text-[10px] text-slate-500 mt-1">Crea primero la cuenta en Firebase Console → Authentication → Users.</p>
          </div>}
          <div>
            <label className="text-xs text-slate-400 block mb-1">Rol</label>
            <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })} className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white">
              <option>Domiciliario</option><option>Despachador</option><option>Administrador</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl"
          >
            Guardar Usuario
          </button>
        </form>
      </Modal>
    </div>
  );
}

// ============================================================================
// MÓDULO 9: CONFIGURACIÓN (REPARTO FINANCIERO - SOLO ADMINISTRADOR)
// ============================================================================
function SettingsView({ config, showToast }) {
  const [nombreBodega, setNombreBodega] = useState(config.nombreBodega || 'FERCO FARMA');
  const [pctOp, setPctOp] = useState(config.porcentajeOperativo ?? 60);
  useEffect(() => { setNombreBodega(config.nombreBodega || 'FERCO FARMA'); setPctOp(config.porcentajeOperativo ?? 60); }, [config]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    const op = Math.min(100, Math.max(0, Number(pctOp) || 0));
    try {
      await setDoc(getDocRef('config', 'settings'), {
        nombreBodega,
        porcentajeOperativo: op,
        porcentajeUtilidad: 100 - op
      });
      showToast('Regla de reparto financiero actualizada');
    } catch (err) {
      showToast('Error guardando configuración', 'error');
    }
  };

  return (
    <div className="max-w-xl">
      <form
        onSubmit={handleSaveConfig}
        className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/25 space-y-5"
      >
        <h3 className="font-bold text-xl text-white">Configuración de Reparto Financiero</h3>
        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">
            Nombre de la Bodega
          </label>
          <input
            value={nombreBodega}
            onChange={(e) => setNombreBodega(e.target.value)}
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-2">
            Porcentaje del Margen para Costos Operativos:{' '}
            <strong className="text-orange-400">{pctOp}%</strong> — Utilidades:{' '}
            <strong className="text-emerald-400">{100 - pctOp}%</strong>
          </label>
          <input
            type="range"
            min="0"
            max="100"
            value={pctOp}
            onChange={(e) => setPctOp(Number(e.target.value))}
            className="w-full accent-orange-500"
          />
        </div>
        <button
          type="submit"
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 text-white font-bold rounded-xl"
        >
          Guardar Regla de Reparto
        </button>

      </form>
    </div>
  );
}