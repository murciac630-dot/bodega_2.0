import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { getColRef, getDocRef } from '../firebase';
import {
  SHIFT_TYPES,
  calculateDistanceMeters,
  formatFirestoreError,
  getBogotaDateKey
} from '../utils';
import { captureCurrentPosition, logSystemActivity } from '../utils/activityLog';

const MIN_MOVING_WRITE_INTERVAL_MS = 60000;
const STATIONARY_HEARTBEAT_INTERVAL_MS = 240000;
const IDLE_MOVING_WRITE_INTERVAL_MS = 180000;
const IDLE_HEARTBEAT_INTERVAL_MS = 600000;
const MIN_MOVE_DISTANCE_METERS = 40;
const IDLE_MOVE_DISTANCE_METERS = 100;
const POLL_HEARTBEAT_MS = 180000;
const RESUME_REFRESH_MIN_AGE_MS = 90000;
const MIN_PUBLISH_DEDUPE_MS = 20000;
const QUOTA_BACKOFF_MS = 15 * 60 * 1000;
const CACHED_GPS_MAX_AGE_MS = 90000;

const isQuotaExceededError = (err) => {
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message : '';
  return code === 'resource-exhausted' || /quota\s*exceeded|resource[\s-]*exhausted/i.test(msg);
};

export function useCourierShiftAndLocation({
  user,
  activeOperator,
  isDomiciliario,
  shifts = [],
  orders = [],
  config,
  showToast
}) {
  const [gpsStatus, setGpsStatus] = useState('idle');
  const [lastFixAt, setLastFixAt] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [shiftBusy, setShiftBusy] = useState(false);

  const watchIdRef = useRef(null);
  const wakeLockRef = useRef(null);
  const heartbeatIdRef = useRef(null);
  const flushTimerRef = useRef(null);
  const inFlightRef = useRef(false);
  const pendingCoordsRef = useRef(null);
  const lastFixMsRef = useRef(0);
  const lastWriteRef = useRef({ at: 0, lat: null, lng: null, active: null, shiftId: null });
  const lastKnownCoordsRef = useRef(null);
  const wasTrackingRef = useRef(false);
  const seenOrderKeysRef = useRef(new Set());
  const quotaBackoffUntilRef = useRef(0);

  const getCachedCoords = useCallback(() => {
    const cached = lastKnownCoordsRef.current;
    if (!cached) return null;
    if (Date.now() - cached.at > CACHED_GPS_MAX_AGE_MS) return null;
    return cached;
  }, []);

  const activeShift = useMemo(() => {
    if (!isDomiciliario || !activeOperator) return null;
    return (
      shifts.find(
        (s) =>
          s.domiciliarioId === activeOperator.id &&
          s.tipoTurno !== 'DESPACHADOR_HORAS' &&
          s.estado === 'ACTIVO'
      ) || null
    );
  }, [shifts, isDomiciliario, activeOperator]);

  const operatorNameRef = useRef(activeOperator?.nombre || '');
  operatorNameRef.current = activeOperator?.nombre || '';

  const activeShiftRef = useRef(activeShift);
  activeShiftRef.current = activeShift;

  const activeCourierOrders = useMemo(() => {
    if (!isDomiciliario || !activeOperator) return [];
    return orders.filter(
      (o) =>
        o.domiciliarioId === activeOperator.id &&
        (o.estado === 'Pendiente' || o.estado === 'En Ruta')
    );
  }, [orders, isDomiciliario, activeOperator]);

  const hasActiveOrder = activeCourierOrders.length > 0;

  const isOnDutyOrDeliveringRef = useRef(false);
  isOnDutyOrDeliveringRef.current = Boolean(activeShift || hasActiveOrder);

  const activeOrdersSignature = useMemo(
    () =>
      activeCourierOrders
        .map((o) => `${o.id}:${o.esDomiExtra ? '1' : '0'}`)
        .sort()
        .join('|'),
    [activeCourierOrders]
  );

  // Registrar y actualizar GPS en vivo desde que el domiciliario inicia sesión hasta que cierra sesión
  const userUid = user?.uid || null;
  const shouldTrackGps = Boolean(isDomiciliario && userUid && activeOperator?.id);

  const markLocationInactive = useCallback(async () => {
    if (!userUid || !isDomiciliario) return;
    if (Date.now() < quotaBackoffUntilRef.current) return;
    try {
      await setDoc(
        getDocRef('courierLocations', userUid),
        {
          uid: userUid,
          nombre: operatorNameRef.current || '',
          active: false,
          shiftId: null,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
      lastWriteRef.current = { ...lastWriteRef.current, at: Date.now(), active: false, shiftId: null };
    } catch (err) {
      if (isQuotaExceededError(err)) {
        quotaBackoffUntilRef.current = Date.now() + QUOTA_BACKOFF_MS;
      }
    }
  }, [userUid, isDomiciliario]);

  const publishLocationCoords = useCallback(
    async (rawCoords, { shiftOverride, active = true, force = false } = {}) => {
      if (!userUid || !isDomiciliario || !rawCoords) return;
      const now = Date.now();
      if (!force && now < quotaBackoffUntilRef.current) return;
      const lat = Number(rawCoords.latitude ?? rawCoords.lat);
      const lng = Number(rawCoords.longitude ?? rawCoords.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return;
      }

      const nowIso = new Date(now).toISOString();
      const roundedAccuracy = Number.isFinite(Number(rawCoords.accuracy))
        ? Math.round(Number(rawCoords.accuracy))
        : 0;
      const speedVal = Number(rawCoords.speed);
      const headingVal = Number(rawCoords.heading);
      const shiftMeta = shiftOverride !== undefined ? shiftOverride : activeShiftRef.current || null;
      const nextShiftId = shiftMeta?.id || null;
      const nextActive = Boolean(active);

      lastFixMsRef.current = now;
      lastKnownCoordsRef.current = { lat, lng, accuracy: roundedAccuracy, at: now };
      setLastFixAt(nowIso);
      setAccuracy(roundedAccuracy);

      // Evitar escrituras duplicadas consecutivas si no cambió estado/turno y no se movió
      const prev = lastWriteRef.current;
      if (
        !force &&
        shiftOverride === undefined &&
        prev.at > 0 &&
        now - prev.at < MIN_PUBLISH_DEDUPE_MS &&
        prev.active === nextActive &&
        prev.shiftId === nextShiftId &&
        Number.isFinite(prev.lat) &&
        Number.isFinite(prev.lng)
      ) {
        const moved = calculateDistanceMeters(prev.lat, prev.lng, lat, lng);
        if (moved < MIN_MOVE_DISTANCE_METERS) {
          if (nextActive) setGpsStatus('active');
          return;
        }
      }

      lastWriteRef.current = { at: now, lat, lng, active: nextActive, shiftId: nextShiftId };

      try {
        await setDoc(
          getDocRef('courierLocations', userUid),
          {
            uid: userUid,
            nombre: operatorNameRef.current || '',
            lat,
            lng,
            accuracy: roundedAccuracy,
            speed: Number.isFinite(speedVal) ? speedVal : null,
            heading: Number.isFinite(headingVal) ? headingVal : null,
            active: nextActive,
            shiftId: nextShiftId,
            tipoTurno: shiftMeta?.tipoTurno || null,
            updatedAt: nowIso
          },
          { merge: true }
        );
        quotaBackoffUntilRef.current = 0;
        if (nextActive) setGpsStatus('active');
      } catch (err) {
        if (isQuotaExceededError(err)) {
          quotaBackoffUntilRef.current = Date.now() + QUOTA_BACKOFF_MS;
        }
        console.error('Error publicando ubicación GPS:', err);
        setGpsStatus('error');
      }
    },
    [userUid, isDomiciliario]
  );

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (heartbeatIdRef.current !== null) {
      clearInterval(heartbeatIdRef.current);
      heartbeatIdRef.current = null;
    }
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pendingCoordsRef.current = null;
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!shouldTrackGps) {
      stopGpsWatch();
      setGpsStatus('idle');
      seenOrderKeysRef.current = new Set();
      if (wasTrackingRef.current) {
        wasTrackingRef.current = false;
        markLocationInactive();
      }
      return undefined;
    }

    wasTrackingRef.current = true;

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unsupported');
      return undefined;
    }

    let cancelled = false;
    setGpsStatus('starting');

    const requestWakeLock = () => {
      if (
        cancelled ||
        wakeLockRef.current ||
        !navigator.wakeLock ||
        typeof navigator.wakeLock.request !== 'function'
      ) {
        return;
      }
      navigator.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (cancelled) {
            sentinel.release().catch(() => {});
            return;
          }
          wakeLockRef.current = sentinel;
          if (typeof sentinel.addEventListener === 'function') {
            sentinel.addEventListener('release', () => {
              if (wakeLockRef.current === sentinel) {
                wakeLockRef.current = null;
              }
            });
          }
        })
        .catch(() => {});
    };

    const pushLocation = async (coords) => {
      if (cancelled || !coords) return;
      const now = Date.now();
      lastFixMsRef.current = now;
      const roundedAccuracy = Math.round(coords.accuracy || 0);
      lastKnownCoordsRef.current = {
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: roundedAccuracy,
        at: now
      };
      setLastFixAt(new Date(now).toISOString());
      setAccuracy(roundedAccuracy);

      if (now < quotaBackoffUntilRef.current) return;

      const lastWrite = lastWriteRef.current;
      const elapsed = now - lastWrite.at;
      const hasPrevWrite =
        lastWrite.at > 0 &&
        Number.isFinite(lastWrite.lat) &&
        Number.isFinite(lastWrite.lng);
      const movedMeters = hasPrevWrite
        ? calculateDistanceMeters(lastWrite.lat, lastWrite.lng, coords.latitude, coords.longitude)
        : Infinity;

      const onDutyOrDelivering = isOnDutyOrDeliveringRef.current;
      const moveThreshold = onDutyOrDelivering
        ? MIN_MOVE_DISTANCE_METERS
        : IDLE_MOVE_DISTANCE_METERS;
      const movingInterval = onDutyOrDelivering
        ? MIN_MOVING_WRITE_INTERVAL_MS
        : IDLE_MOVING_WRITE_INTERVAL_MS;
      const stationaryInterval = onDutyOrDelivering
        ? STATIONARY_HEARTBEAT_INTERVAL_MS
        : IDLE_HEARTBEAT_INTERVAL_MS;

      const requiredInterval =
        !hasPrevWrite || movedMeters >= moveThreshold ? movingInterval : stationaryInterval;

      if (inFlightRef.current || (hasPrevWrite && elapsed < requiredInterval)) {
        pendingCoordsRef.current = coords;
        if (!flushTimerRef.current) {
          const waitMs = Math.max(2000, requiredInterval - elapsed);
          flushTimerRef.current = setTimeout(() => {
            flushTimerRef.current = null;
            const queued = pendingCoordsRef.current;
            pendingCoordsRef.current = null;
            if (queued && !cancelled) {
              pushLocation(queued);
            }
          }, waitMs);
        }
        return;
      }

      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      pendingCoordsRef.current = null;
      inFlightRef.current = true;
      const shiftMeta = activeShiftRef.current || null;
      const nextShiftId = shiftMeta?.id || null;
      lastWriteRef.current = {
        at: now,
        lat: coords.latitude,
        lng: coords.longitude,
        active: true,
        shiftId: nextShiftId
      };
      const nowIso = new Date(now).toISOString();

      try {
        await setDoc(
          getDocRef('courierLocations', userUid),
          {
            uid: userUid,
            nombre: operatorNameRef.current || '',
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: roundedAccuracy,
            speed: Number.isFinite(coords.speed) ? coords.speed : null,
            heading: Number.isFinite(coords.heading) ? coords.heading : null,
            active: true,
            shiftId: nextShiftId,
            tipoTurno: shiftMeta?.tipoTurno || null,
            updatedAt: nowIso
          },
          { merge: true }
        );
        quotaBackoffUntilRef.current = 0;
        if (!cancelled) setGpsStatus('active');
      } catch (err) {
        if (isQuotaExceededError(err)) {
          quotaBackoffUntilRef.current = Date.now() + QUOTA_BACKOFF_MS;
        }
        console.error('Error actualizando ubicación GPS:', err);
        if (!cancelled) setGpsStatus('error');
      } finally {
        inFlightRef.current = false;
        if (
          pendingCoordsRef.current &&
          !flushTimerRef.current &&
          !cancelled &&
          Date.now() >= quotaBackoffUntilRef.current
        ) {
          const queued = pendingCoordsRef.current;
          pendingCoordsRef.current = null;
          flushTimerRef.current = setTimeout(() => {
            flushTimerRef.current = null;
            if (!cancelled) pushLocation(queued);
          }, MIN_MOVING_WRITE_INTERVAL_MS);
        }
      }
    };

    const requestImmediateFix = () => {
      if (cancelled || !navigator.geolocation) return;
      if (Date.now() < quotaBackoffUntilRef.current) return;
      navigator.geolocation.getCurrentPosition(
        (position) => pushLocation(position.coords),
        (err) => {
          if (cancelled) return;
          if (err?.code === 1) {
            setGpsStatus('denied');
            return;
          }
          // Fallback a ubicación por red/Wi-Fi si alta precisión tarda o falla en interiores
          navigator.geolocation.getCurrentPosition(
            (position) => pushLocation(position.coords),
            (fallbackErr) => {
              if (cancelled) return;
              if (fallbackErr?.code === 1) setGpsStatus('denied');
              else if (Date.now() - lastFixMsRef.current > 90000) setGpsStatus('error');
            },
            {
              enableHighAccuracy: false,
              maximumAge: 60000,
              timeout: 10000
            }
          );
        },
        {
          enableHighAccuracy: true,
          maximumAge: 30000,
          timeout: 10000
        }
      );
    };

    const startGeolocationWatch = () => {
      if (cancelled || !navigator.geolocation) return;
      if (watchIdRef.current !== null) {
        try {
          navigator.geolocation.clearWatch(watchIdRef.current);
        } catch {
          // Ignore clearWatch errors
        }
        watchIdRef.current = null;
      }
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          pushLocation(position.coords);
        },
        (err) => {
          if (cancelled) return;
          if (err.code === 1) {
            setGpsStatus('denied');
          } else {
            // Intentar lectura de respaldo por red antes de marcar error
            requestImmediateFix();
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 30000,
          timeout: 15000
        }
      );
    };

    const rearmGpsAfterResume = () => {
      if (cancelled) return;
      requestWakeLock();
      if (Date.now() - lastFixMsRef.current < RESUME_REFRESH_MIN_AGE_MS) return;
      startGeolocationWatch();
      requestImmediateFix();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        rearmGpsAfterResume();
      }
    };

    const handleOnline = () => {
      rearmGpsAfterResume();
    };

    requestWakeLock();
    startGeolocationWatch();
    requestImmediateFix();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    heartbeatIdRef.current = setInterval(() => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const targetHeartbeat = isOnDutyOrDeliveringRef.current
        ? STATIONARY_HEARTBEAT_INTERVAL_MS
        : IDLE_HEARTBEAT_INTERVAL_MS;
      if (Date.now() - lastWriteRef.current.at < targetHeartbeat) return;
      requestImmediateFix();
    }, POLL_HEARTBEAT_MS);

    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
      stopGpsWatch();
    };
  }, [shouldTrackGps, userUid, stopGpsWatch, markLocationInactive]);

  // Refrescar una sola vez la ubicación activa únicamente cuando llega un pedido nuevo (incluyendo Domi Extra)
  useEffect(() => {
    if (!shouldTrackGps || !activeOrdersSignature) return undefined;
    const currentKeys = activeOrdersSignature.split('|').filter(Boolean);
    const hasNewlyAssignedOrder = currentKeys.some((k) => !seenOrderKeysRef.current.has(k));
    seenOrderKeysRef.current = new Set(currentKeys);
    if (!hasNewlyAssignedOrder) return undefined;
    if (Date.now() - lastWriteRef.current.at < MIN_PUBLISH_DEDUPE_MS) return undefined;

    let cancelled = false;
    const cached = getCachedCoords();
    captureCurrentPosition({ fallbackCoords: cached, timeoutMs: 4000 }).then(({ coords }) => {
      if (!cancelled && coords) {
        publishLocationCoords(coords, { active: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shouldTrackGps, activeOrdersSignature, getCachedCoords, publishLocationCoords]);

  const startShift = useCallback(
    async (tipoTurno) => {
      if (!isDomiciliario || !activeOperator || !user?.uid) return;
      if (activeShift) {
        return showToast('Ya tienes un turno activo en curso', 'warning');
      }
      const meta = SHIFT_TYPES[tipoTurno];
      if (!meta) return showToast('Tipo de turno inválido', 'warning');

      const valorTurno =
        tipoTurno === 'MADRUGADA_00_06'
          ? typeof config?.tarifaTurnoMadrugada === 'number'
            ? config.tarifaTurnoMadrugada
            : meta.defaultRate
          : typeof config?.tarifaTurnoNoche === 'number'
            ? config.tarifaTurnoNoche
            : meta.defaultRate;

      setShiftBusy(true);
      try {
        const { coords, gpsEstado } = await captureCurrentPosition({
          fallbackCoords: getCachedCoords(),
          timeoutMs: 4500
        });
        if (coords) {
          lastKnownCoordsRef.current = { ...coords, at: Date.now() };
        }
        const nowIso = new Date().toISOString();
        const shiftRef = doc(getColRef('shifts'));

        await setDoc(shiftRef, {
          domiciliarioId: user.uid,
          domiciliarioNombre: activeOperator.nombre,
          tipoTurno,
          valorTurno,
          estado: 'ACTIVO',
          inicioAt: nowIso,
          finAt: null,
          liquidacionId: null,
          fechaClave: getBogotaDateKey()
        });

        if (coords) {
          publishLocationCoords(coords, {
            shiftOverride: { id: shiftRef.id, tipoTurno },
            active: true
          });
        }

        logSystemActivity({
          operator: activeOperator,
          accion: 'INICIO_TURNO',
          categoria: 'GPS_DOMICILIARIO',
          descripcion: `Inicio de turno ${meta.shortLabel} registrado por ${activeOperator.nombre}`,
          referenciaId: shiftRef.id,
          referenciaCodigo: meta.shortLabel,
          coords,
          gpsEstado,
          config,
          fecha: nowIso
        });
        showToast(
          coords
            ? `Turno ${meta.shortLabel} iniciado. Ubicación y GPS en vivo activados.`
            : `Turno ${meta.shortLabel} iniciado (sin señal GPS inicial).`
        );
      } catch (err) {
        console.error(err);
        showToast(formatFirestoreError(err, 'No fue posible iniciar el turno', 'Iniciar turno'), 'error');
      } finally {
        setShiftBusy(false);
      }
    },
    [
      isDomiciliario,
      activeOperator,
      user?.uid,
      activeShift,
      config,
      getCachedCoords,
      publishLocationCoords,
      showToast
    ]
  );

  const endShift = useCallback(async () => {
    if (!activeShift) return;
    setShiftBusy(true);
    try {
      const { coords, gpsEstado } = await captureCurrentPosition({
        fallbackCoords: getCachedCoords(),
        timeoutMs: 3500
      });
      const nowIso = new Date().toISOString();
      const shiftLabel = SHIFT_TYPES[activeShift.tipoTurno]?.shortLabel || activeShift.tipoTurno;

      await updateDoc(getDocRef('shifts', activeShift.id), {
        estado: 'FINALIZADO',
        finAt: nowIso
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'FIN_TURNO',
        categoria: 'GPS_DOMICILIARIO',
        descripcion: `Fin de turno ${shiftLabel} registrado por ${activeOperator?.nombre || ''}`,
        referenciaId: activeShift.id,
        referenciaCodigo: shiftLabel,
        coords,
        gpsEstado,
        config,
        fecha: nowIso
      });

      const latestCoords = coords || getCachedCoords();
      if (latestCoords) {
        await publishLocationCoords(latestCoords, {
          shiftOverride: null,
          active: true
        });
      }
      showToast('Turno finalizado correctamente (tu GPS sigue activo mientras mantengas sesión iniciada)');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible finalizar el turno', 'Finalizar turno'), 'error');
    } finally {
      setShiftBusy(false);
    }
  }, [
    activeShift,
    activeOperator,
    config,
    getCachedCoords,
    publishLocationCoords,
    showToast
  ]);

  return {
    activeShift,
    hasActiveOrder,
    isTrackingGps: shouldTrackGps,
    gpsStatus,
    lastFixAt,
    accuracy,
    shiftBusy,
    getCachedCoords,
    publishLocationCoords,
    startShift,
    endShift,
    stopGpsAndMarkInactive: async () => {
      stopGpsWatch();
      await markLocationInactive();
    }
  };
}
