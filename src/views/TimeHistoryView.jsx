import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Building2,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  History,
  MapPin,
  Navigation,
  RefreshCw,
  Search
} from 'lucide-react';
import {
  buildCsvContent,
  escapeHtml,
  formatDateTimeWithSeconds,
  formatDistanceMeters,
  isWithinPeriod
} from '../utils';
import { getDispatchCenter } from '../utils/activityLog';

const PAGE_SIZE = 50;

const ACTION_LABELS = {
  INICIO_TURNO: 'Inicio de Turno',
  FIN_TURNO: 'Fin de Turno',
  SALIR_A_RUTA: 'Salir a Ruta',
  ENTREGA_CONFIRMADA: 'Entrega Confirmada',
  DESPACHO_CREADO: 'Despacho Creado',
  DESPACHO_EDITADO: 'Entrega Editada',
  DESPACHO_ANULADO: 'Entrega Anulada',
  DESPACHO_ELIMINADO: 'Anulado Eliminado',
  SOPORTE_CARGADO: 'Soporte Cargado',
  AJUSTE_PEDIDO: 'Ajuste / Novedad',
  RUTA_REORDENADA: 'Ruta Reordenada',
  TURNO_MANUAL: 'Turno Manual',
  FIN_TURNO_ADMIN: 'Fin Turno (Admin)',
  TURNO_ELIMINADO: 'Turno Eliminado',
  DOMICILIO_EXCLUIDO: 'Domicilio Excluido',
  DOMICILIO_RESTAURADO: 'Domicilio Restaurado',
  LIQUIDACION_DOMI: 'Liquidación Pagada',
  LIQUIDACION_DOMICILIARIO: 'Liquidación Pagada',
  LIQUIDACION_DOMI_EXTRA: 'Liquidación Domis Extra',
  LIQUIDACION_DESPACHADOR: 'Liquidación Despachador',
  ADELANTO_NOMINA: 'Abono / Adelanto Nómina',
  ADELANTO_NOMINA_ELIMINADO: 'Adelanto Eliminado',
  GASTO_OPERATIVO: 'Gasto Operativo',
  GASTO_REGISTRADO: 'Gasto Operativo',
  ABONO_REGISTRADO: 'Abono Registrado',
  COMPRA_PROVEEDOR: 'Compra Proveedor',
  CRUCE_CUENTAS: 'Cruce de Cuentas',
  PRODUCTO_CREADO: 'Producto Creado',
  PRODUCTO_EDITADO: 'Producto Editado',
  PRODUCTO_ESTADO: 'Estado Producto',
  PRODUCTO_ELIMINADO: 'Producto Eliminado',
  CLIENTE_CREADO: 'Cliente Creado',
  CLIENTE_EDITADO: 'Cliente Editado',
  CLIENTE_ELIMINADO: 'Cliente Eliminado',
  PROVEEDOR_CREADO: 'Proveedor Creado',
  PROVEEDOR_EDITADO: 'Proveedor Editado',
  PROVEEDOR_ELIMINADO: 'Proveedor Eliminado',
  MAESTRO_ELIMINADO: 'Maestro Eliminado',
  CARGA_MASIVA: 'Carga Masiva',
  IMPORTACION_MASIVA: 'Carga Masiva',
  MALLA_ACTUALIZADA: 'Malla de Turnos',
  MALLA_TURNOS_ACTUALIZADA: 'Malla de Turnos',
  USUARIO_CREADO: 'Usuario Vinculado',
  USUARIO_EDITADO: 'Usuario Editado',
  USUARIO_ESTADO: 'Estado Usuario',
  USUARIO_ELIMINADO: 'Usuario Eliminado',
  CONFIG_ACTUALIZADA: 'Configuración Guardada',
  INICIO_SESION: 'Inicio de Sesión',
  CIERRE_SESION: 'Cierre de Sesión'
};

const GPS_ACTIONS = new Set(['INICIO_TURNO', 'SALIR_A_RUTA', 'FIN_TURNO', 'ENTREGA_CONFIRMADA']);

const GPS_PIN_COLORS = {
  INICIO_TURNO: '#10b981',
  SALIR_A_RUTA: '#f97316',
  FIN_TURNO: '#f43f5e',
  ENTREGA_CONFIRMADA: '#06b6d4'
};

const CATEGORIES = [
  { value: 'ALL', label: 'Todas las categorías' },
  { value: 'GPS_DOMICILIARIO', label: 'GPS Turnos y Rutas' },
  { value: 'DESPACHOS', label: 'Despachos' },
  { value: 'ENTREGAS', label: 'Entregas y Novedades' },
  { value: 'NOMINA', label: 'Turnos y Liquidaciones' },
  { value: 'INVENTARIO', label: 'Inventario' },
  { value: 'MAESTROS', label: 'Clientes y Proveedores' },
  { value: 'CARTERA', label: 'Cartera, Abonos y Cruces' },
  { value: 'FINANZAS', label: 'Caja y Gastos' },
  { value: 'HORARIOS', label: 'Malla de Turnos' },
  { value: 'USUARIOS', label: 'Usuarios y Roles' },
  { value: 'CONFIGURACION', label: 'Configuración' },
  { value: 'SESION', label: 'Sesiones' }
];

const ACTIVITY_LOGS_RULE_SNIPPET = `    match /activityLogs/{logId} {
      function isValidActivityLog(expectedRole) {
        let d = request.resource.data;
        return d.keys().size() <= 20
          && validStringLength(d.get('accion', ''), 1, 60)
          && validStringLength(d.get('categoria', ''), 1, 40)
          && validStringLength(d.get('descripcion', ''), 1, 500)
          && d.get('usuarioId', '') == request.auth.uid
          && validStringLength(d.get('usuarioNombre', ''), 1, 120)
          && d.get('rol', '') == expectedRole
          && validStringLength(d.get('fecha', ''), 10, 40)
          && isValidOptionalString(d.get('referenciaId', null), 128)
          && isValidOptionalString(d.get('referenciaCodigo', null), 80)
          && isValidOptionalString(d.get('gpsEstado', null), 30)
          && isValidOptionalString(d.get('detalleUbicacion', null), 200)
          && (!('lat' in d) || d.lat == null || (d.lat is number && d.lat >= -90 && d.lat <= 90))
          && (!('lng' in d) || d.lng == null || (d.lng is number && d.lng >= -180 && d.lng <= 180))
          && (!('accuracy' in d) || d.accuracy == null || (d.accuracy is number && d.accuracy >= 0))
          && (!('distanciaCentroMetros' in d) || d.distanciaCentroMetros == null || (d.distanciaCentroMetros is number && d.distanciaCentroMetros >= 0))
          && (!('enCentroDespacho' in d) || d.enCentroDespacho == null || d.enCentroDespacho is bool);
      }

      function canCreateActivityLog() {
        let role = callerRole();
        return role in ['Administrador', 'Despachador', 'Domiciliario']
          && isValidActivityLog(role);
      }

      allow read: if callerRole() == 'Administrador';
      allow create: if canCreateActivityLog();
      allow update, delete: if false;
    }`;

export default function TimeHistoryView({
  activityLogs = [],
  staff = [],
  config = {},
  showToast,
  permissionDenied = false,
  onRetrySync
}) {
  const [subTab, setSubTab] = useState('ALL');
  const [periodFilter, setPeriodFilter] = useState('7D');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [gpsActionFilter, setGpsActionFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [selectedGpsLogId, setSelectedGpsLogId] = useState(null);
  const [copiedRule, setCopiedRule] = useState(false);

  const handleCopyRule = async () => {
    try {
      await navigator.clipboard.writeText(ACTIVITY_LOGS_RULE_SNIPPET);
      setCopiedRule(true);
      showToast?.('Regla de activityLogs copiada al portapapeles');
      setTimeout(() => setCopiedRule(false), 2500);
    } catch {
      showToast?.('Copia la regla desde el archivo firestore.rules del proyecto', 'warning');
    }
  };

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);

  const dispatchCenter = useMemo(() => getDispatchCenter(config), [config]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [periodFilter, roleFilter, userFilter, categoryFilter, search, subTab]);

  const userOptions = useMemo(() => {
    const names = new Set();
    for (const s of staff) {
      if (s?.nombre) names.add(s.nombre);
    }
    for (const l of activityLogs) {
      if (l?.usuarioNombre) names.add(l.usuarioNombre);
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'es-CO'));
  }, [staff, activityLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activityLogs.filter((log) => {
      if (!isWithinPeriod(log.fecha, periodFilter)) return false;
      if (roleFilter !== 'ALL' && log.rol !== roleFilter) return false;
      if (userFilter !== 'ALL' && log.usuarioNombre !== userFilter) return false;
      if (categoryFilter !== 'ALL' && log.categoria !== categoryFilter) return false;
      if (!q) return true;
      return (
        (log.descripcion || '').toLowerCase().includes(q) ||
        (log.usuarioNombre || '').toLowerCase().includes(q) ||
        (log.referenciaCodigo || '').toLowerCase().includes(q) ||
        (ACTION_LABELS[log.accion] || log.accion || '').toLowerCase().includes(q)
      );
    });
  }, [activityLogs, periodFilter, roleFilter, userFilter, categoryFilter, search]);

  const gpsLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activityLogs.filter((log) => {
      const isGpsEvent =
        GPS_ACTIONS.has(log.accion) || log.categoria === 'GPS_DOMICILIARIO';
      if (!isGpsEvent) return false;
      if (!isWithinPeriod(log.fecha, periodFilter)) return false;
      if (userFilter !== 'ALL' && log.usuarioNombre !== userFilter) return false;
      if (gpsActionFilter !== 'ALL' && log.accion !== gpsActionFilter) return false;
      if (!q) return true;
      return (
        (log.descripcion || '').toLowerCase().includes(q) ||
        (log.usuarioNombre || '').toLowerCase().includes(q) ||
        (log.referenciaCodigo || '').toLowerCase().includes(q) ||
        (log.detalleUbicacion || '').toLowerCase().includes(q)
      );
    });
  }, [activityLogs, periodFilter, userFilter, gpsActionFilter, search]);

  const visibleRows = useMemo(
    () => filteredLogs.slice(0, visibleLimit),
    [filteredLogs, visibleLimit]
  );

  // Inicializar y destruir mapa Leaflet exclusivamente en la pestaña GPS
  useEffect(() => {
    if (subTab !== 'GPS' || !mapContainerRef.current) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markersLayerRef.current = null;
      }
      return undefined;
    }

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [dispatchCenter.lat, dispatchCenter.lng],
        zoom: 14,
        zoomControl: true
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 150);
    }

    return undefined;
  }, [subTab, dispatchCenter.lat, dispatchCenter.lng]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markersLayerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (subTab !== 'GPS') return;
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    // Pin permanente del Centro de Despachos
    L.circle([dispatchCenter.lat, dispatchCenter.lng], {
      radius: dispatchCenter.radioMetros,
      color: '#a855f7',
      fillColor: '#a855f7',
      fillOpacity: 0.12,
      weight: 2,
      dashArray: '5 5'
    }).addTo(layer);

    const centerIcon = L.divIcon({
      className: 'ferco-center-marker',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:#3b0764;color:#fde68a;border:2px solid #f97316;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:800;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);">
          ★ Centro de Despachos
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #f97316;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      popupAnchor: [0, -34]
    });

    L.marker([dispatchCenter.lat, dispatchCenter.lng], { icon: centerIcon })
      .bindPopup(
        `<div style="font-family:sans-serif;font-size:12px;color:#0f172a;">
          <strong>Centro de Despachos FERCO FARMA</strong><br/>
          <span>${escapeHtml(dispatchCenter.direccion)}</span><br/>
          <span>Radio geocerca: ${dispatchCenter.radioMetros} m</span>
        </div>`
      )
      .addTo(layer);

    const gpsPoints = [];
    for (const log of gpsLogs) {
      if (typeof log.lat !== 'number' || typeof log.lng !== 'number') continue;
      gpsPoints.push([log.lat, log.lng]);
      const pinColor = GPS_PIN_COLORS[log.accion] || '#8b5cf6';
      const labelText = ACTION_LABELS[log.accion] || log.accion;
      const isSelected = selectedGpsLogId === log.id;

      const icon = L.divIcon({
        className: 'ferco-gps-history-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#0f1229;color:#fff;border:2px solid ${pinColor};padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.45);">
            ${escapeHtml(log.usuarioNombre)} · ${escapeHtml(labelText)}
          </div>
          <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${pinColor};"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        popupAnchor: [0, -34]
      });

      const mapsUrl = `https://www.google.com/maps?q=${log.lat},${log.lng}`;
      const marker = L.marker([log.lat, log.lng], { icon }).bindPopup(
        `<div style="min-width:190px;font-family:sans-serif;font-size:12px;color:#0f172a;">
          <strong>${escapeHtml(log.usuarioNombre)}</strong> · <span>${escapeHtml(labelText)}</span><br/>
          <span>Hora: <strong>${escapeHtml(formatDateTimeWithSeconds(log.fecha))}</strong></span><br/>
          ${log.referenciaCodigo ? `<span>Ref: <strong>${escapeHtml(log.referenciaCodigo)}</strong></span><br/>` : ''}
          <span>${escapeHtml(log.detalleUbicacion || '')}</span><br/>
          <a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;display:inline-block;margin-top:4px;">Abrir en Google Maps &rarr;</a>
        </div>`
      );
      marker.addTo(layer);
      if (isSelected) {
        marker.openPopup();
      }
    }

    if (!selectedGpsLogId) {
      if (gpsPoints.length > 0) {
        map.fitBounds([[dispatchCenter.lat, dispatchCenter.lng], ...gpsPoints], {
          padding: [40, 40],
          maxZoom: 16
        });
      } else {
        map.setView([dispatchCenter.lat, dispatchCenter.lng], 15);
      }
    }
  }, [subTab, gpsLogs, dispatchCenter, selectedGpsLogId]);

  const focusGpsLog = (log) => {
    setSelectedGpsLogId(log.id);
    if (mapRef.current && typeof log.lat === 'number' && typeof log.lng === 'number') {
      mapRef.current.flyTo([log.lat, log.lng], 16, { duration: 0.5 });
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Fecha y Hora Exacta',
      'Rol',
      'Usuario',
      'Categoria',
      'Accion',
      'Referencia',
      'Descripcion',
      'Estado GPS',
      'Ubicacion vs Centro',
      'Distancia (m)',
      'Latitud',
      'Longitud'
    ];
    const source = subTab === 'GPS' ? gpsLogs : filteredLogs;
    const rows = source.map((l) => [
      formatDateTimeWithSeconds(l.fecha),
      l.rol || '',
      l.usuarioNombre || '',
      l.categoria || '',
      ACTION_LABELS[l.accion] || l.accion || '',
      l.referenciaCodigo || '',
      l.descripcion || '',
      l.gpsEstado || '',
      l.detalleUbicacion || '',
      typeof l.distanciaCentroMetros === 'number' ? l.distanciaCentroMetros : '',
      typeof l.lat === 'number' ? l.lat : '',
      typeof l.lng === 'number' ? l.lng : ''
    ]);
    const csvContent = buildCsvContent(headers, rows);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FERCO_FARMA_Historial_Tiempos_${subTab}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast?.('Historial de tiempos descargado en CSV');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <History className="w-6 h-6 text-orange-400" /> Historial de Tiempos y Ubicaciones
          </h2>
          <p className="text-sm text-slate-400">
            Registro cronológico exacto por usuario y rol + verificación GPS respecto al Centro de Despachos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSubTab('ALL')}
              className={`px-3 py-2 rounded-lg transition ${
                subTab === 'ALL' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Todas las Acciones ({filteredLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('GPS')}
              className={`px-3 py-2 rounded-lg transition ${
                subTab === 'GPS' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Ubicaciones GPS ({gpsLogs.length})
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3.5 py-2 bg-[#161a38] border border-purple-500/25 hover:border-orange-400/50 rounded-xl text-xs font-bold text-white flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-orange-400" /> CSV
          </button>
        </div>
      </div>

      {permissionDenied && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-amber-200">
                Permisos de Firestore pendientes para <span className="font-mono">activityLogs</span>
              </p>
              <p className="text-amber-100/80">
                Las reglas publicadas en Firebase Console aún no incluyen la colección{' '}
                <span className="font-mono font-semibold">activityLogs</span>. Publica el archivo{' '}
                <span className="font-mono font-semibold">firestore.rules</span> en{' '}
                <strong>Firestore Database → Rules</strong> (o ejecuta{' '}
                <span className="font-mono">firebase deploy --only firestore:rules</span>) para habilitar
                el historial de tiempos. Las demás operaciones del ERP siguen funcionando con normalidad.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyRule}
              className="px-3 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-amber-400/35 text-amber-200 font-bold inline-flex items-center gap-1.5"
            >
              {copiedRule ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedRule ? 'Regla copiada' : 'Copiar regla'}
            </button>
            {onRetrySync && (
              <button
                type="button"
                onClick={onRetrySync}
                className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reintentar
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-[#0f1229] border border-purple-500/25 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-purple-600/25 border border-purple-500/40 text-orange-300">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <p className="font-bold text-white">
              Centro de Despachos: <span className="text-orange-300">{dispatchCenter.direccion}</span>
            </p>
            <p className="text-slate-400">
              Coordenadas: {dispatchCenter.lat.toFixed(6)}, {dispatchCenter.lng.toFixed(6)} · Radio geocerca:{' '}
              {dispatchCenter.radioMetros} m
            </p>
          </div>
        </div>
        <a
          href={`https://www.google.com/maps?q=${dispatchCenter.lat},${dispatchCenter.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/30 text-purple-200 hover:text-white font-bold"
        >
          <MapPin className="w-3.5 h-3.5 text-orange-400" /> Ver Centro en Maps
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      <div className="bg-[#0f1229] border border-purple-500/20 rounded-2xl p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="flex bg-[#161a38] p-1 rounded-xl border border-purple-500/20">
          {[
            { id: 'TODAY', label: 'Hoy' },
            { id: '7D', label: '7 Días' },
            { id: 'MONTH', label: 'Mes' },
            { id: 'ALL', label: 'Todo' }
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodFilter(p.id)}
              className={`px-2.5 py-1.5 rounded-lg font-bold ${
                periodFilter === p.id ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {subTab === 'ALL' && (
          <>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-white font-semibold"
            >
              <option value="ALL">Todos los roles</option>
              <option value="Administrador">Administrador</option>
              <option value="Despachador">Despachador</option>
              <option value="Domiciliario">Domiciliario</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-white font-semibold"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </>
        )}

        {subTab === 'GPS' && (
          <select
            value={gpsActionFilter}
            onChange={(e) => setGpsActionFilter(e.target.value)}
            className="px-3 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-white font-semibold"
          >
            <option value="ALL">Todos los eventos GPS</option>
            <option value="INICIO_TURNO">Inicio de Turno</option>
            <option value="SALIR_A_RUTA">Salir a Ruta</option>
            <option value="FIN_TURNO">Fin de Turno</option>
            <option value="ENTREGA_CONFIRMADA">Entrega Confirmada</option>
          </select>
        )}

        <select
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="px-3 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-white font-semibold"
        >
          <option value="ALL">Todos los usuarios</option>
          {userOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar acción, consecutivo o detalle..."
            className="w-full pl-8 pr-3 py-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-white placeholder-slate-500"
          />
        </div>
      </div>

      {subTab === 'ALL' ? (
        <div className="space-y-4">
          <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#161a38] text-slate-400 uppercase border-b border-purple-500/20">
                <tr>
                  <th className="p-3">Fecha y Hora Exacta</th>
                  <th className="p-3">Usuario / Rol</th>
                  <th className="p-3">Acción</th>
                  <th className="p-3">Detalle / Referencia</th>
                  <th className="p-3">Ubicación GPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/10">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500 text-sm">
                      No hay acciones registradas para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((log) => (
                    <tr key={log.id} className="hover:bg-[#161a38]/50">
                      <td className="p-3 whitespace-nowrap font-mono text-slate-200">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-purple-300" />
                          {formatDateTimeWithSeconds(log.fecha)}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <p className="font-bold text-white">{log.usuarioNombre}</p>
                        <span
                          className={`inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            log.rol === 'Administrador'
                              ? 'bg-orange-500/20 text-orange-300'
                              : log.rol === 'Despachador'
                                ? 'bg-purple-500/20 text-purple-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {log.rol}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-[#161a38] border border-purple-500/30 text-purple-200 font-bold">
                          {ACTION_LABELS[log.accion] || log.accion}
                        </span>
                      </td>
                      <td className="p-3 max-w-sm text-slate-200">
                        <p>{log.descripcion}</p>
                        {log.referenciaCodigo && (
                          <span className="inline-block mt-0.5 font-mono text-[10px] text-orange-300 bg-orange-500/10 px-1.5 py-0.5 rounded">
                            {log.referenciaCodigo}
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {typeof log.lat === 'number' && typeof log.lng === 'number' ? (
                          <div className="space-y-1">
                            <span
                              className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                log.enCentroDespacho
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {log.enCentroDespacho
                                ? `En Centro (${formatDistanceMeters(log.distanciaCentroMetros)})`
                                : `A ${formatDistanceMeters(log.distanciaCentroMetros)} del Centro`}
                            </span>
                            <div>
                              <a
                                href={`https://www.google.com/maps?q=${log.lat},${log.lng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                              >
                                Ver mapa <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        ) : log.detalleUbicacion ? (
                          <span className="text-[11px] text-amber-300/80">{log.detalleUbicacion}</span>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredLogs.length > visibleLimit && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="px-5 py-2.5 bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/25 rounded-xl text-xs font-bold text-purple-200"
              >
                Mostrar más ({filteredLogs.length - visibleLimit} restantes)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-[#0f1229] rounded-2xl border border-purple-500/25 overflow-hidden shadow-xl">
            <div ref={mapContainerRef} className="w-full h-[380px] sm:h-[480px] z-10" />
          </div>

          <div className="lg:col-span-4 space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
            {gpsLogs.length === 0 ? (
              <div className="bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-xs text-slate-400">
                No hay registros GPS de inicio de turno o salida a ruta en este periodo.
              </div>
            ) : (
              gpsLogs.map((log) => {
                const hasCoords = typeof log.lat === 'number' && typeof log.lng === 'number';
                return (
                  <div
                    key={log.id}
                    onClick={() => hasCoords && focusGpsLog(log)}
                    className={`p-3.5 rounded-2xl border transition ${
                      hasCoords ? 'cursor-pointer' : ''
                    } ${
                      selectedGpsLogId === log.id
                        ? 'bg-[#161a38] border-orange-400/60'
                        : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white text-xs">{log.usuarioNombre}</span>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: GPS_PIN_COLORS[log.accion] || '#7c3aed' }}
                      >
                        {ACTION_LABELS[log.accion] || log.accion}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-purple-300 mt-1 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {formatDateTimeWithSeconds(log.fecha)}
                      {log.referenciaCodigo ? ` · ${log.referenciaCodigo}` : ''}
                    </p>
                    <p className="text-xs text-slate-300 mt-1">{log.descripcion}</p>
                    {hasCoords ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-bold px-2 py-0.5 rounded-md ${
                            log.enCentroDespacho
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {log.enCentroDespacho
                            ? `En Centro (${formatDistanceMeters(log.distanciaCentroMetros)})`
                            : `A ${formatDistanceMeters(log.distanciaCentroMetros)} del Centro`}
                          {typeof log.accuracy === 'number' ? ` · ±${log.accuracy}m` : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              focusGpsLog(log);
                            }}
                            className="text-purple-300 hover:text-white font-semibold inline-flex items-center gap-1"
                          >
                            <Navigation className="w-3 h-3" /> Ver pin
                          </button>
                          <a
                            href={`https://www.google.com/maps?q=${log.lat},${log.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-orange-300 hover:text-orange-200 font-semibold inline-flex items-center gap-1"
                          >
                            Maps <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-300/90 mt-1.5">
                        {log.detalleUbicacion || 'GPS no disponible al ejecutar la acción'}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
