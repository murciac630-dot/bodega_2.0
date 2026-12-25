import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  MapPin,
  Navigation,
  Power,
  Radio
} from 'lucide-react';
import { updateDoc } from 'firebase/firestore';
import { ConfirmModal } from '../components/ui';
import { getDocRef } from '../firebase';
import {
  DEFAULT_DISPATCH_CENTER,
  SHIFT_TYPES,
  compareOrdersForDeliveryRoute,
  escapeHtml,
  formatDateTime,
  formatFirestoreError,
  isShiftPastAssignedSchedule
} from '../utils';
import { getDispatchCenter, logSystemActivity } from '../utils/activityLog';

const toTimestampMs = (value) => {
  if (!value) return NaN;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date ? d.getTime() : NaN;
  }
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
};

const toIsoOrEmpty = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  const ts = toTimestampMs(value);
  return Number.isFinite(ts) ? new Date(ts).toISOString() : '';
};

const parseValidCoord = (rawLat, rawLng) => {
  if (rawLat === null || rawLat === undefined || rawLat === '') return null;
  if (rawLng === null || rawLng === undefined || rawLng === '') return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
};

const formatElapsed = (value, nowMs) => {
  const ts = toTimestampMs(value);
  if (!Number.isFinite(ts)) return 'Sin reporte';
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSec < 60) return `Hace ${diffSec} s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `Hace ${hrs} h`;
};

export default function LiveMapView({
  courierLocations = [],
  staff = [],
  shifts = [],
  orders = [],
  config,
  activeOperator,
  showToast
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const centerLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const markerByCourierRef = useRef(new Map());
  const hasAutoFittedRef = useRef(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedCourierId, setSelectedCourierId] = useState(null);
  const [confirmEndShift, setConfirmEndShift] = useState(null);
  const [endingShift, setEndingShift] = useState(false);
  const [mapError, setMapError] = useState('');

  const dispatchCenter = useMemo(() => {
    const raw = getDispatchCenter(config);
    const valid = parseValidCoord(raw?.lat, raw?.lng);
    return {
      direccion: raw?.direccion || DEFAULT_DISPATCH_CENTER.direccion,
      lat: valid ? valid.lat : DEFAULT_DISPATCH_CENTER.lat,
      lng: valid ? valid.lng : DEFAULT_DISPATCH_CENTER.lng,
      radioMetros:
        Number.isFinite(Number(raw?.radioMetros)) && Number(raw.radioMetros) >= 20
          ? Number(raw.radioMetros)
          : DEFAULT_DISPATCH_CENTER.radioMetros
    };
  }, [config]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);

  const staffById = useMemo(
    () => new Map((Array.isArray(staff) ? staff : []).map((member) => [member.id, member])),
    [staff]
  );

  const activeShiftByCourier = useMemo(() => {
    const map = new Map();
    for (const shift of Array.isArray(shifts) ? shifts : []) {
      if (
        shift?.estado === 'ACTIVO' &&
        shift.tipoTurno !== 'DESPACHADOR_HORAS' &&
        shift.domiciliarioId &&
        !map.has(shift.domiciliarioId)
      ) {
        map.set(shift.domiciliarioId, shift);
      }
    }
    return map;
  }, [shifts]);

  const activeOrdersByCourier = useMemo(() => {
    const map = new Map();
    for (const order of Array.isArray(orders) ? orders : []) {
      if (!order?.domiciliarioId) continue;
      if (order.estado !== 'Pendiente' && order.estado !== 'En Ruta') continue;
      const list = map.get(order.domiciliarioId) || [];
      list.push(order);
      map.set(order.domiciliarioId, list);
    }
    for (const [uid, list] of map.entries()) {
      map.set(uid, [...list].sort(compareOrdersForDeliveryRoute));
    }
    return map;
  }, [orders]);

  const trackedCouriers = useMemo(() => {
    const nowDate = new Date(nowMs);
    const byId = new Map();

    for (const loc of Array.isArray(courierLocations) ? courierLocations : []) {
      const id = loc?.uid || loc?.id;
      if (!id) continue;
      const validCoord = parseValidCoord(loc.lat, loc.lng);
      const hasCoords = Boolean(validCoord);
      const profile = staffById.get(id);
      const activeShift = activeShiftByCourier.get(id) || null;
      const updatedMs = toTimestampMs(loc.updatedAt);
      const ageSec = Number.isFinite(updatedMs)
        ? Math.max(0, (nowMs - updatedMs) / 1000)
        : 99999;
      const assignedOrders = activeOrdersByCourier.get(id) || [];
      const extraOrdersCount = assignedOrders.filter((o) => o.esDomiExtra === true).length;
      const hasExtraOrder = extraOrdersCount > 0;
      const isShiftOpen =
        Boolean(activeShift) ||
        assignedOrders.length > 0 ||
        (Boolean(loc.active) && ageSec <= 1800);
      const isLive = hasCoords && isShiftOpen && ageSec <= 300;
      const isStale = hasCoords && isShiftOpen && ageSec > 300;
      const scheduleStatus = activeShift
        ? isShiftPastAssignedSchedule(activeShift, nowDate)
        : { isOverdue: false, expectedEndLabel: '' };

      if (!hasCoords && !activeShift && assignedOrders.length === 0) continue;

      byId.set(id, {
        ...loc,
        id,
        lat: validCoord ? validCoord.lat : null,
        lng: validCoord ? validCoord.lng : null,
        hasCoords,
        nombre: profile?.nombre || activeShift?.domiciliarioNombre || loc.nombre || 'Domiciliario',
        tipoTurno: activeShift?.tipoTurno || loc.tipoTurno || null,
        activeShift,
        isShiftOpen,
        isOverdue: scheduleStatus.isOverdue,
        expectedEndLabel: scheduleStatus.expectedEndLabel,
        assignedOrders,
        hasExtraOrder,
        extraOrdersCount,
        isLive,
        isStale,
        updatedAtIso: toIsoOrEmpty(loc.updatedAt),
        updatedMs: Number.isFinite(updatedMs) ? updatedMs : 0
      });
    }

    // Ensure couriers with an ACTIVO shift appear even if they have no GPS record yet
    for (const [courierId, shift] of activeShiftByCourier.entries()) {
      if (byId.has(courierId)) continue;
      const profile = staffById.get(courierId);
      const scheduleStatus = isShiftPastAssignedSchedule(shift, nowDate);
      const updatedMs = toTimestampMs(shift.inicioAt);
      const assignedOrders = activeOrdersByCourier.get(courierId) || [];
      const extraOrdersCount = assignedOrders.filter((o) => o.esDomiExtra === true).length;
      byId.set(courierId, {
        id: courierId,
        uid: courierId,
        lat: null,
        lng: null,
        hasCoords: false,
        active: false,
        nombre: profile?.nombre || shift.domiciliarioNombre || 'Domiciliario',
        tipoTurno: shift.tipoTurno,
        activeShift: shift,
        isShiftOpen: true,
        isOverdue: scheduleStatus.isOverdue,
        expectedEndLabel: scheduleStatus.expectedEndLabel,
        assignedOrders,
        hasExtraOrder: extraOrdersCount > 0,
        extraOrdersCount,
        isLive: false,
        isStale: false,
        updatedAt: shift.inicioAt,
        updatedAtIso: toIsoOrEmpty(shift.inicioAt),
        updatedMs: Number.isFinite(updatedMs) ? updatedMs : 0
      });
    }

    // Ensure couriers with active orders (including DOMI EXTRA) appear active even before first GPS fix
    for (const [courierId, assignedOrders] of activeOrdersByCourier.entries()) {
      if (byId.has(courierId) || assignedOrders.length === 0) continue;
      const profile = staffById.get(courierId);
      const latestOrder = assignedOrders[0];
      const updatedAtSource = latestOrder?.asignadoAt || latestOrder?.fecha || '';
      const updatedMs = toTimestampMs(updatedAtSource);
      const extraOrdersCount = assignedOrders.filter((o) => o.esDomiExtra === true).length;
      byId.set(courierId, {
        id: courierId,
        uid: courierId,
        lat: null,
        lng: null,
        hasCoords: false,
        active: true,
        nombre: profile?.nombre || latestOrder?.domiciliario || 'Domiciliario',
        tipoTurno: null,
        activeShift: null,
        isShiftOpen: true,
        isOverdue: false,
        expectedEndLabel: '',
        assignedOrders,
        hasExtraOrder: extraOrdersCount > 0,
        extraOrdersCount,
        isLive: false,
        isStale: false,
        updatedAt: updatedAtSource,
        updatedAtIso: toIsoOrEmpty(updatedAtSource),
        updatedMs: Number.isFinite(updatedMs) ? updatedMs : 0
      });
    }

    return Array.from(byId.values()).sort(
      (a, b) =>
        Number(b.isOverdue) - Number(a.isOverdue) ||
        Number(b.isShiftOpen) - Number(a.isShiftOpen) ||
        (b.updatedMs || 0) - (a.updatedMs || 0)
    );
  }, [courierLocations, staffById, activeShiftByCourier, activeOrdersByCourier, nowMs]);

  const overdueCouriers = useMemo(
    () => trackedCouriers.filter((c) => c.activeShift && c.isOverdue),
    [trackedCouriers]
  );

  const handleConfirmEndShift = async () => {
    if (!confirmEndShift) return;
    const shift = confirmEndShift;
    setEndingShift(true);
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(getDocRef('shifts', shift.id), {
        estado: 'FINALIZADO',
        finAt: nowIso,
        finalizadoPorAdmin: true,
        finalizadoPor: activeOperator?.nombre || 'Administrador'
      });
      const hasActiveAssignedOrders =
        (activeOrdersByCourier.get(shift.domiciliarioId) || []).length > 0;
      if (shift.domiciliarioId && !hasActiveAssignedOrders) {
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
      if (activeOperator) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'FIN_TURNO_ADMIN',
          categoria: 'NOMINA',
          descripcion: `Turno de ${shift.domiciliarioNombre} (${SHIFT_TYPES[shift.tipoTurno]?.shortLabel || shift.tipoTurno}) finalizado manualmente por administrador desde Mapa en Vivo`,
          referenciaId: shift.id,
          config,
          fecha: nowIso
        });
      }
      setConfirmEndShift(null);
      showToast?.(`Turno de ${shift.domiciliarioNombre} finalizado`);
    } catch (err) {
      console.error(err);
      showToast?.(formatFirestoreError(err, 'No fue posible finalizar el turno'), 'error');
    } finally {
      setEndingShift(false);
    }
  };

  // Initialize Leaflet map safely with invalidateSize and ResizeObserver
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return undefined;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
      centerLayerRef.current = null;
      markersLayerRef.current = null;
      markerByCourierRef.current.clear();
    }

    // Clear any stale Leaflet instance marker left on the DOM node
    if (container._leaflet_id) {
      delete container._leaflet_id;
    }

    let map = null;
    let resizeObserver = null;
    let t1 = null;
    let t2 = null;

    try {
      setMapError('');
      map = L.map(container, {
        center: [dispatchCenter.lat, dispatchCenter.lng],
        zoom: 14,
        zoomControl: true
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(map);

      centerLayerRef.current = L.layerGroup().addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      hasAutoFittedRef.current = false;

      // Ensure tiles and bounds compute properly once layout finishes painting
      t1 = window.setTimeout(() => map?.invalidateSize(), 120);
      t2 = window.setTimeout(() => map?.invalidateSize(), 450);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          map?.invalidateSize();
        });
        resizeObserver.observe(container);
      }
    } catch (err) {
      console.error('Error inicializando mapa Leaflet:', err);
      setMapError(err?.message || 'No fue posible inicializar el mapa interactivo.');
    }

    return () => {
      if (t1) window.clearTimeout(t1);
      if (t2) window.clearTimeout(t2);
      if (resizeObserver) resizeObserver.disconnect();
      if (map) {
        map.remove();
      }
      mapRef.current = null;
      centerLayerRef.current = null;
      markersLayerRef.current = null;
      markerByCourierRef.current.clear();
      hasAutoFittedRef.current = false;
    };
  }, [dispatchCenter.lat, dispatchCenter.lng]);

  // Draw dispatch center circle & pin independently so courier updates never redraw it
  useEffect(() => {
    const centerLayer = centerLayerRef.current;
    if (!centerLayer) return;

    centerLayer.clearLayers();
    L.circle([dispatchCenter.lat, dispatchCenter.lng], {
      radius: dispatchCenter.radioMetros,
      color: '#a855f7',
      fillColor: '#a855f7',
      fillOpacity: 0.1,
      weight: 2,
      dashArray: '5 5'
    }).addTo(centerLayer);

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
        `<div style="font-family:sans-serif;color:#0f172a;font-size:12px;">
          <strong>Centro de Despachos FERCO FARMA</strong><br/>
          <span>${escapeHtml(dispatchCenter.direccion)}</span>
        </div>`
      )
      .addTo(centerLayer);
  }, [dispatchCenter]);

  // Update courier markers IN PLACE so open popups never close or flicker when coordinates update
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    const visibleCouriers = trackedCouriers.filter(
      (c) => c.hasCoords && (c.isShiftOpen || c.id === selectedCourierId)
    );
    const visibleIds = new Set(visibleCouriers.map((c) => c.id));

    for (const [existingId, marker] of markerByCourierRef.current.entries()) {
      if (!visibleIds.has(existingId)) {
        layer.removeLayer(marker);
        markerByCourierRef.current.delete(existingId);
      }
    }

    const activeCoords = [];

    for (const courier of visibleCouriers) {
      const coords = [courier.lat, courier.lng];
      if (courier.isShiftOpen) {
        activeCoords.push(coords);
      }

      const dotColor = !courier.isShiftOpen
        ? '#64748b'
        : courier.isOverdue
          ? '#f43f5e'
          : courier.isLive
            ? '#10b981'
            : '#f59e0b';

      const icon = L.divIcon({
        className: 'ferco-courier-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#0f1229;color:#fff;border:2px solid ${dotColor};padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);display:flex;align-items:center;gap:5px;${!courier.isShiftOpen ? 'opacity:0.85;' : ''}">
            <span style="width:8px;height:8px;border-radius:50%;background:${dotColor};display:inline-block;"></span>
            ${escapeHtml(courier.nombre)}
          </div>
          <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${dotColor};"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        popupAnchor: [0, -34]
      });

      const shiftLabel = courier.activeShift
        ? `${SHIFT_TYPES[courier.tipoTurno]?.shortLabel || 'En turno'}${courier.hasExtraOrder ? ' · Con Domi Extra' : ''}`
        : courier.hasExtraOrder
          ? 'Domi Extra activo'
          : courier.assignedOrders.length > 0
            ? 'En entrega activa'
            : courier.isShiftOpen
              ? 'Sesión activa (GPS en vivo)'
              : 'Fuera de turno (última ubicación)';
      const nextOrder = courier.assignedOrders[0] || null;
      const mapsLink = `https://www.google.com/maps?q=${courier.lat},${courier.lng}`;
      const popupHtml = `
        <div style="min-width:190px;font-family:sans-serif;color:#0f172a;font-size:12px;">
          <strong style="font-size:13px;">${escapeHtml(courier.nombre)}</strong><br/>
          <span>${escapeHtml(shiftLabel)}${courier.isOverdue ? ' (Horario vencido)' : ''}</span><br/>
          <span>Actualizado: ${escapeHtml(formatElapsed(courier.updatedAtIso, nowMs))}</span><br/>
          <span>Pedidos activos: <strong>${courier.assignedOrders.length}</strong></span><br/>
          ${nextOrder ? `<span>Pr&oacute;xima entrega (#1): <strong>${escapeHtml(nextOrder.clienteNombre)}</strong> (${escapeHtml(nextOrder.consecutivo)})</span><br/>` : ''}
          <a href="${mapsLink}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;display:inline-block;margin-top:4px;">Abrir en Google Maps &rarr;</a>
        </div>
      `;

      const existingMarker = markerByCourierRef.current.get(courier.id);
      if (existingMarker) {
        existingMarker.setLatLng(coords);
        existingMarker.setIcon(icon);
        existingMarker.setPopupContent(popupHtml);
      } else {
        const marker = L.marker(coords, { icon }).bindPopup(popupHtml);
        marker.addTo(layer);
        markerByCourierRef.current.set(courier.id, marker);
      }
    }

    if (activeCoords.length === 0) {
      hasAutoFittedRef.current = false;
    } else if (!selectedCourierId && !hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true;
      try {
        if (activeCoords.length === 1) {
          map.fitBounds([[dispatchCenter.lat, dispatchCenter.lng], activeCoords[0]], {
            padding: [40, 40],
            maxZoom: 16
          });
        } else {
          map.fitBounds(activeCoords, { padding: [40, 40], maxZoom: 16 });
        }
      } catch (fitErr) {
        console.warn('No se pudo auto-ajustar vista del mapa:', fitErr);
      }
    }
  }, [trackedCouriers, dispatchCenter, selectedCourierId, nowMs]);

  const focusCourier = (courier) => {
    setSelectedCourierId(courier.id);
    if (mapRef.current && courier.hasCoords) {
      mapRef.current.flyTo([courier.lat, courier.lng], 16, { duration: 0.6 });
      window.setTimeout(() => {
        const marker = markerByCourierRef.current.get(courier.id);
        if (marker) {
          marker.openPopup();
        }
      }, 60);
    }
  };

  const centerOnDispatch = () => {
    setSelectedCourierId(null);
    if (mapRef.current) {
      mapRef.current.flyTo([dispatchCenter.lat, dispatchCenter.lng], 14, { duration: 0.5 });
      mapRef.current.invalidateSize();
    }
  };

  const activeCount = trackedCouriers.filter((c) => c.isShiftOpen).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <Radio className="w-6 h-6 text-emerald-400" /> Ubicación de Domiciliarios en Vivo
          </h2>
          <p className="text-sm text-slate-400">
            Actualización GPS en tiempo real desde inicio de sesión, turno activo o domi extra ({activeCount} activos)
          </p>
        </div>
        <button
          type="button"
          onClick={centerOnDispatch}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-xs font-bold text-purple-200 transition"
        >
          <Crosshair className="w-4 h-4 text-orange-400" /> Centrar en Bodega
        </button>
      </div>

      {overdueCouriers.length > 0 && (
        <div className="bg-rose-500/10 border border-rose-500/40 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-rose-200 uppercase tracking-wide">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            Turnos activos fuera de horario asignado ({overdueCouriers.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {overdueCouriers.map((courier) => (
              <div
                key={courier.id}
                className="flex items-center gap-3 bg-[#0f1229] border border-rose-500/35 rounded-xl px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-bold text-white">{courier.nombre}</p>
                  <p className="text-[11px] text-rose-300">
                    {SHIFT_TYPES[courier.tipoTurno]?.shortLabel} · Fin esperado:{' '}
                    {courier.expectedEndLabel}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={endingShift}
                  onClick={() => setConfirmEndShift(courier.activeShift)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition"
                >
                  <Power className="w-3.5 h-3.5" /> Finalizar turno
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 relative isolate z-0 bg-[#0f1229] rounded-2xl border border-purple-500/25 overflow-hidden shadow-xl">
          {mapError ? (
            <div className="w-full h-[380px] sm:h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-amber-400" />
              <p className="text-sm font-bold text-white">No se pudo inicializar el mapa</p>
              <p className="text-xs text-slate-400 max-w-md">{mapError}</p>
            </div>
          ) : (
            <div
              ref={mapContainerRef}
              className="w-full h-[380px] sm:h-[480px] min-h-[380px] bg-[#131735]"
            />
          )}
        </div>

        <div className="lg:col-span-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
            Repartidores ({trackedCouriers.length})
          </h3>
          {trackedCouriers.length === 0 ? (
            <div className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/20 text-center text-xs text-slate-400">
              Ningún domiciliario tiene sesión GPS, turno o entrega activa todavía.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[450px] overflow-y-auto pr-1">
              {trackedCouriers.map((courier) => (
                <div
                  key={courier.id}
                  onClick={() => focusCourier(courier)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                    courier.isOverdue
                      ? 'bg-[#1a1026] border-rose-500/50'
                      : selectedCourierId === courier.id
                        ? 'bg-[#161a38] border-orange-400/60'
                        : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white text-sm flex items-center gap-1.5 flex-wrap">
                      <span>{courier.nombre}</span>
                      {courier.hasExtraOrder && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          DOMI EXTRA
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        courier.isOverdue
                          ? 'bg-rose-500/20 text-rose-300'
                          : courier.isLive
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : courier.isStale
                              ? 'bg-amber-500/20 text-amber-300'
                              : courier.hasExtraOrder
                                ? 'bg-amber-500/20 text-amber-200'
                                : courier.activeShift || courier.assignedOrders.length > 0
                                  ? 'bg-purple-500/20 text-purple-200'
                                  : 'bg-slate-700/60 text-slate-400'
                      }`}
                    >
                      {courier.isOverdue
                        ? 'Horario vencido'
                        : courier.isLive
                          ? courier.hasExtraOrder && !courier.activeShift
                            ? 'Domi Extra · En vivo'
                            : 'En vivo'
                          : courier.isStale
                            ? 'Señal demorada'
                            : courier.activeShift
                              ? 'En turno (sin GPS)'
                              : courier.hasExtraOrder
                                ? 'Domi Extra (sin GPS)'
                                : courier.assignedOrders.length > 0
                                  ? 'En entrega (sin GPS)'
                                  : 'Fuera de turno'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                    <Navigation className="w-3.5 h-3.5 text-purple-300" />
                    {courier.activeShift
                      ? SHIFT_TYPES[courier.tipoTurno]?.shortLabel || 'En turno'
                      : courier.hasExtraOrder
                        ? 'Domi extra activo'
                        : courier.assignedOrders.length > 0
                          ? 'En entrega (sin turno)'
                          : courier.isShiftOpen
                            ? 'Sesión activa (sin turno)'
                            : 'Sin turno'}{' '}
                    · {formatElapsed(courier.updatedAtIso, nowMs)}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Pedidos activos:{' '}
                    <strong className="text-orange-300">{courier.assignedOrders.length}</strong>
                    {courier.hasCoords && (
                      <>
                        {' '}
                        · Precisión: ±{courier.accuracy ?? '-'} m ·{' '}
                        {formatDateTime(courier.updatedAtIso)}
                      </>
                    )}
                  </p>
                  {courier.assignedOrders[0] && (
                    <p className="text-[11px] text-emerald-300/90 mt-0.5 truncate">
                      Parada #1: {courier.assignedOrders[0].clienteNombre} (
                      {courier.assignedOrders[0].consecutivo})
                    </p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {courier.hasCoords && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              focusCourier(courier);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-white"
                          >
                            <MapPin className="w-3.5 h-3.5" /> Centrar
                          </button>
                          <a
                            href={`https://www.google.com/maps?q=${courier.lat},${courier.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-orange-300 hover:text-orange-200"
                          >
                            Google Maps <ExternalLink className="w-3 h-3" />
                          </a>
                        </>
                      )}
                    </div>

                    {courier.activeShift && (
                      <button
                        type="button"
                        disabled={endingShift}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmEndShift(courier.activeShift);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          courier.isOverdue
                            ? 'bg-rose-600 hover:bg-rose-500 border-rose-400/50 text-white'
                            : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-200'
                        }`}
                      >
                        <Power className="w-3 h-3" /> Finalizar turno
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={!!confirmEndShift}
        onClose={() => setConfirmEndShift(null)}
        onConfirm={handleConfirmEndShift}
        title="Finalizar turno de domiciliario"
        message={
          confirmEndShift
            ? `¿Finalizar el turno activo de ${confirmEndShift.domiciliarioNombre} (${SHIFT_TYPES[confirmEndShift.tipoTurno]?.shortLabel || confirmEndShift.tipoTurno}, iniciado ${formatDateTime(confirmEndShift.inicioAt)})? Esto cerrará su turno y desactivará su rastreo GPS en vivo.`
            : ''
        }
        confirmLabel="Sí, finalizar turno"
        busy={endingShift}
      />
    </div>
  );
}
