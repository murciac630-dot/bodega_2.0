import { addDoc } from 'firebase/firestore';
import { getColRef } from '../firebase';
import {
  DEFAULT_DISPATCH_CENTER,
  calculateDistanceMeters,
  formatDistanceMeters
} from '../utils';

export const getDispatchCenter = (config = {}) => {
  const lat = Number(config?.bodegaLat);
  const lng = Number(config?.bodegaLng);
  const radio = Number(config?.radioCentroDespachoMetros);
  const hasCustomCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);

  return {
    direccion: config?.direccionBodega?.trim() || DEFAULT_DISPATCH_CENTER.direccion,
    lat: hasCustomCoords ? lat : DEFAULT_DISPATCH_CENTER.lat,
    lng: hasCustomCoords ? lng : DEFAULT_DISPATCH_CENTER.lng,
    radioMetros:
      Number.isFinite(radio) && radio >= 20 && radio <= 5000
        ? Math.round(radio)
        : DEFAULT_DISPATCH_CENTER.radioMetros
  };
};

export const captureCurrentPosition = ({
  fallbackCoords = null,
  timeoutMs = 4500,
  enableHighAccuracy = true
} = {}) =>
  new Promise((resolve) => {
    const validFallback =
      fallbackCoords &&
      Number.isFinite(fallbackCoords.lat) &&
      Number.isFinite(fallbackCoords.lng)
        ? {
            coords: {
              lat: fallbackCoords.lat,
              lng: fallbackCoords.lng,
              accuracy: Number.isFinite(fallbackCoords.accuracy)
                ? Math.round(fallbackCoords.accuracy)
                : null
            },
            gpsEstado: 'CACHED'
          }
        : null;

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      resolve(validFallback || { coords: null, gpsEstado: 'UNSUPPORTED' });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const guardTimer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            finish(validFallback || { coords: null, gpsEstado: 'TIMEOUT' });
          }, timeoutMs + 500)
        : null;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (guardTimer) window.clearTimeout(guardTimer);
        finish({
          coords: {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: Number.isFinite(position.coords.accuracy)
              ? Math.round(position.coords.accuracy)
              : null
          },
          gpsEstado: 'OK'
        });
      },
      (err) => {
        if (guardTimer) window.clearTimeout(guardTimer);
        if (validFallback) {
          finish(validFallback);
          return;
        }
        const status =
          err?.code === 1 ? 'DENIED' : err?.code === 3 ? 'TIMEOUT' : 'UNAVAILABLE';
        finish({ coords: null, gpsEstado: status });
      },
      {
        enableHighAccuracy,
        maximumAge: 15000,
        timeout: timeoutMs
      }
    );
  });

export const buildActivityLogPayload = ({
  operator,
  accion,
  categoria,
  descripcion,
  referenciaId = null,
  referenciaCodigo = null,
  coords = null,
  gpsEstado = null,
  config = null,
  fecha = new Date().toISOString()
}) => {
  const center = getDispatchCenter(config);
  const hasCoords =
    coords &&
    typeof coords.lat === 'number' &&
    Number.isFinite(coords.lat) &&
    typeof coords.lng === 'number' &&
    Number.isFinite(coords.lng);

  let distanciaCentroMetros = null;
  let enCentroDespacho = null;
  let detalleUbicacion = null;

  if (hasCoords) {
    distanciaCentroMetros = calculateDistanceMeters(
      coords.lat,
      coords.lng,
      center.lat,
      center.lng
    );
    enCentroDespacho =
      distanciaCentroMetros !== null && distanciaCentroMetros <= center.radioMetros;
    if (distanciaCentroMetros !== null) {
      detalleUbicacion = enCentroDespacho
        ? `En Centro de Despachos · ${center.direccion} (${formatDistanceMeters(distanciaCentroMetros)})`
        : `A ${formatDistanceMeters(distanciaCentroMetros)} de ${center.direccion}`;
    }
  } else if (gpsEstado === 'DENIED') {
    detalleUbicacion = 'GPS bloqueado por el navegador';
  } else if (gpsEstado === 'TIMEOUT' || gpsEstado === 'UNAVAILABLE') {
    detalleUbicacion = 'Sin señal GPS al registrar acción';
  } else if (gpsEstado === 'UNSUPPORTED') {
    detalleUbicacion = 'Dispositivo sin soporte GPS';
  }

  return {
    accion: String(accion || 'ACCION').slice(0, 60),
    categoria: String(categoria || 'SISTEMA').slice(0, 40),
    descripcion: String(descripcion || '').slice(0, 500),
    usuarioId: String(operator?.id || operator?.uid || ''),
    usuarioNombre: String(operator?.nombre || 'Sistema').slice(0, 120),
    rol: String(operator?.rol || 'Sistema'),
    fecha: String(fecha),
    referenciaId: referenciaId ? String(referenciaId).slice(0, 128) : null,
    referenciaCodigo: referenciaCodigo ? String(referenciaCodigo).slice(0, 80) : null,
    gpsEstado: gpsEstado ? String(gpsEstado).slice(0, 30) : null,
    lat: hasCoords ? Number(coords.lat) : null,
    lng: hasCoords ? Number(coords.lng) : null,
    accuracy:
      hasCoords && Number.isFinite(Number(coords.accuracy))
        ? Math.max(0, Math.round(Number(coords.accuracy)))
        : null,
    distanciaCentroMetros,
    enCentroDespacho,
    detalleUbicacion: detalleUbicacion ? detalleUbicacion.slice(0, 200) : null
  };
};

let activityLogPermissionWarned = false;
let activityLogQuotaBackoffUntil = 0;
const recentActivityLogKeys = new Map();
const ACTIVITY_LOG_DEDUPE_WINDOW_MS = 30000;
const ACTIVITY_LOG_QUOTA_BACKOFF_MS = 15 * 60 * 1000;

// Acciones de micro-paso o que ya generan documento propio con fecha/usuario en orders, movements o maestros
const REDUNDANT_ACTIVITY_ACTIONS = new Set([
  'ORDEN_ACEPTADA',
  'SALUDO_WHATSAPP_ENVIADO',
  'RUTA_REORDENADA',
  'CAMBIO_ESTADO',
  'SOPORTE_CARGADO',
  'GASTO_OPERATIVO',
  'GASTO_REGISTRADO',
  'ABONO_REGISTRADO',
  'COMPRA_PROVEEDOR',
  'CRUCE_CUENTAS',
  'ADELANTO_NOMINA',
  'MOVIMIENTO_EDITADO',
  'PRODUCTO_CREADO',
  'PRODUCTO_EDITADO',
  'PRODUCTO_ESTADO',
  'CLIENTE_CREADO',
  'CLIENTE_EDITADO',
  'PROVEEDOR_CREADO',
  'PROVEEDOR_EDITADO'
]);

export const logSystemActivity = async (params) => {
  if (!params?.operator?.id && !params?.operator?.uid) return null;
  const accionKey = String(params.accion || 'ACCION').slice(0, 60);
  if (REDUNDANT_ACTIVITY_ACTIONS.has(accionKey)) return null;

  const now = Date.now();
  if (now < activityLogQuotaBackoffUntil) return null;

  const dedupeKey = `${accionKey}|${params.operator?.id || params.operator?.uid || ''}|${params.referenciaId || ''}`;
  const lastLoggedAt = recentActivityLogKeys.get(dedupeKey) || 0;
  if (now - lastLoggedAt < ACTIVITY_LOG_DEDUPE_WINDOW_MS) return null;
  recentActivityLogKeys.set(dedupeKey, now);
  if (recentActivityLogKeys.size > 100) {
    for (const [k, ts] of recentActivityLogKeys.entries()) {
      if (now - ts >= ACTIVITY_LOG_DEDUPE_WINDOW_MS) recentActivityLogKeys.delete(k);
    }
  }

  try {
    const payload = buildActivityLogPayload(params);
    await addDoc(getColRef('activityLogs'), payload);
    activityLogPermissionWarned = false;
    activityLogQuotaBackoffUntil = 0;
    return payload;
  } catch (err) {
    if (err?.code === 'permission-denied') {
      if (!activityLogPermissionWarned) {
        activityLogPermissionWarned = true;
        console.warn(
          'Historial de tiempos (activityLogs) pendiente de permisos en Firestore Rules. Publica firestore.rules en Firebase Console.'
        );
      }
      return null;
    }
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (err?.code === 'resource-exhausted' || /quota\s*exceeded/i.test(msg)) {
      activityLogQuotaBackoffUntil = Date.now() + ACTIVITY_LOG_QUOTA_BACKOFF_MS;
      return null;
    }
    console.warn('No fue posible registrar historial de tiempos:', err?.message || err);
    return null;
  }
};
