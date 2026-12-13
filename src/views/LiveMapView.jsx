import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, MapPin, Navigation, Radio } from 'lucide-react';
import { SHIFT_TYPES, compareOrdersForDeliveryRoute, escapeHtml, formatDateTime } from '../utils';
import { getDispatchCenter } from '../utils/activityLog';

const formatElapsed = (isoString, nowMs) => {
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return 'Sin reporte';
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSec < 60) return `Hace ${diffSec} s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `Hace ${hrs} h`;
};

export default function LiveMapView({ courierLocations, staff, orders, config }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const hasAutoFittedRef = useRef(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedCourierId, setSelectedCourierId] = useState(null);
  const dispatchCenter = useMemo(() => getDispatchCenter(config), [config]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const staffById = useMemo(
    () => new Map(staff.map((member) => [member.id, member])),
    [staff]
  );

  const activeOrdersByCourier = useMemo(() => {
    const map = new Map();
    for (const order of orders) {
      if (!order.domiciliarioId) continue;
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
    return courierLocations
      .filter((loc) => Number.isFinite(loc.lat) && Number.isFinite(loc.lng))
      .map((loc) => {
        const profile = staffById.get(loc.uid || loc.id);
        const ageSec = loc.updatedAt ? Math.max(0, (nowMs - Date.parse(loc.updatedAt)) / 1000) : 99999;
        const isLive = Boolean(loc.active) && ageSec <= 120;
        const isStale = Boolean(loc.active) && ageSec > 120;
        return {
          ...loc,
          id: loc.uid || loc.id,
          nombre: profile?.nombre || loc.nombre || 'Domiciliario',
          assignedOrders: activeOrdersByCourier.get(loc.uid || loc.id) || [],
          isLive,
          isStale
        };
      })
      .sort((a, b) => Number(b.active) - Number(a.active) || Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
  }, [courierLocations, staffById, activeOrdersByCourier, nowMs]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return undefined;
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
    hasAutoFittedRef.current = false;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      hasAutoFittedRef.current = false;
    };
  }, [dispatchCenter.lat, dispatchCenter.lng]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    L.circle([dispatchCenter.lat, dispatchCenter.lng], {
      radius: dispatchCenter.radioMetros,
      color: '#a855f7',
      fillColor: '#a855f7',
      fillOpacity: 0.1,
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
      iconAnchor: [0, 0]
    });

    L.marker([dispatchCenter.lat, dispatchCenter.lng], { icon: centerIcon })
      .bindPopup(
        `<div style="font-family:sans-serif;color:#0f172a;font-size:12px;">
          <strong>Centro de Despachos FERCO FARMA</strong><br/>
          <span>${escapeHtml(dispatchCenter.direccion)}</span>
        </div>`
      )
      .addTo(layer);

    const visibleCoords = [];

    for (const courier of trackedCouriers) {
      if (!courier.active) continue;
      const coords = [courier.lat, courier.lng];
      visibleCoords.push(coords);

      const dotColor = courier.isLive ? '#10b981' : '#f59e0b';
      const icon = L.divIcon({
        className: 'ferco-courier-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#0f1229;color:#fff;border:2px solid ${dotColor};padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);display:flex;align-items:center;gap:5px;">
            <span style="width:8px;height:8px;border-radius:50%;background:${dotColor};display:inline-block;"></span>
            ${escapeHtml(courier.nombre)}
          </div>
          <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${dotColor};"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      });

      const shiftLabel = SHIFT_TYPES[courier.tipoTurno]?.shortLabel || 'En turno';
      const nextOrder = courier.assignedOrders[0] || null;
      const mapsLink = `https://www.google.com/maps?q=${courier.lat},${courier.lng}`;
      const popupHtml = `
        <div style="min-width:190px;font-family:sans-serif;color:#0f172a;font-size:12px;">
          <strong style="font-size:13px;">${escapeHtml(courier.nombre)}</strong><br/>
          <span>${escapeHtml(shiftLabel)}</span><br/>
          <span>Actualizado: ${escapeHtml(formatElapsed(courier.updatedAt, nowMs))}</span><br/>
          <span>Pedidos activos: <strong>${courier.assignedOrders.length}</strong></span><br/>
          ${nextOrder ? `<span>Pr&oacute;xima entrega (#1): <strong>${escapeHtml(nextOrder.clienteNombre)}</strong> (${escapeHtml(nextOrder.consecutivo)})</span><br/>` : ''}
          <a href="${mapsLink}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;display:inline-block;margin-top:4px;">Abrir en Google Maps &rarr;</a>
        </div>
      `;

      const marker = L.marker(coords, { icon }).bindPopup(popupHtml);
      marker.addTo(layer);
      if (selectedCourierId === courier.id) {
        marker.openPopup();
      }
    }

    if (visibleCoords.length === 0) {
      hasAutoFittedRef.current = false;
    } else if (!selectedCourierId && !hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true;
      if (visibleCoords.length === 1) {
        map.fitBounds([[dispatchCenter.lat, dispatchCenter.lng], visibleCoords[0]], {
          padding: [40, 40],
          maxZoom: 16
        });
      } else {
        map.fitBounds(visibleCoords, { padding: [40, 40], maxZoom: 16 });
      }
    }
  }, [trackedCouriers, selectedCourierId, nowMs, dispatchCenter]);

  const focusCourier = (courier) => {
    setSelectedCourierId(courier.id);
    if (mapRef.current && Number.isFinite(courier.lat) && Number.isFinite(courier.lng)) {
      mapRef.current.flyTo([courier.lat, courier.lng], 16, { duration: 0.6 });
    }
  };

  const activeCount = trackedCouriers.filter((c) => c.active).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <Radio className="w-6 h-6 text-emerald-400" /> Ubicación de Domiciliarios en Vivo
          </h2>
          <p className="text-sm text-slate-400">
            Actualización GPS en tiempo real cada segundo mientras mantienen turno activo ({activeCount} en línea)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-[#0f1229] rounded-2xl border border-purple-500/25 overflow-hidden shadow-xl">
          <div ref={mapContainerRef} className="w-full h-[380px] sm:h-[480px] z-10" />
        </div>

        <div className="lg:col-span-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
            Repartidores ({trackedCouriers.length})
          </h3>
          {trackedCouriers.length === 0 ? (
            <div className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/20 text-center text-xs text-slate-400">
              Ningún domiciliario ha iniciado turno con GPS todavía.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[450px] overflow-y-auto pr-1">
              {trackedCouriers.map((courier) => (
                <div
                  key={courier.id}
                  onClick={() => focusCourier(courier)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                    selectedCourierId === courier.id
                      ? 'bg-[#161a38] border-orange-400/60'
                      : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white text-sm">{courier.nombre}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        courier.isLive
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : courier.isStale
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-700/60 text-slate-400'
                      }`}
                    >
                      {courier.isLive ? '● En vivo' : courier.isStale ? '● Señal demorada' : '● Fuera de turno'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                    <Navigation className="w-3.5 h-3.5 text-purple-300" />
                    {SHIFT_TYPES[courier.tipoTurno]?.shortLabel || 'Sin turno'} ·{' '}
                    {formatElapsed(courier.updatedAt, nowMs)}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Pedidos activos: <strong className="text-orange-300">{courier.assignedOrders.length}</strong> ·{' '}
                    Precisión: ±{courier.accuracy ?? '-'} m · {formatDateTime(courier.updatedAt)}
                  </p>
                  {courier.assignedOrders[0] && (
                    <p className="text-[11px] text-emerald-300/90 mt-0.5 truncate">
                      Parada #1: {courier.assignedOrders[0].clienteNombre} ({courier.assignedOrders[0].consecutivo})
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between">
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
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
