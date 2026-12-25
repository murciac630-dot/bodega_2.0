import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { getColRef, getDocRef } from '../firebase';
import { SHIFT_TYPES, formatFirestoreError, getBogotaDateKey } from '../utils';
import { captureCurrentPosition, logSystemActivity } from '../utils/activityLog';

const MIN_WRITE_INTERVAL_MS = 10000;
const POLL_HEARTBEAT_MS = 15000;
const CACHED_GPS_MAX_AGE_MS = 90000;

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
  const lastWriteRef = useRef({ at: 0, lat: null, lng: null });
  const lastKnownCoordsRef = useRef(null);
  const wasTrackingRef = useRef(false);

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

  const activeCourierOrders = useMemo(() => {
    if (!isDomiciliario || !activeOperator) return [];
    return orders.filter(
      (o) =>
        o.domiciliarioId === activeOperator.id &&
        (o.estado === 'Pendiente' || o.estado === 'En Ruta')
    );
  }, [orders, isDomiciliario, activeOperator]);

  const hasActiveOrder = activeCourierOrders.length > 0;

  const activeOrdersSignature = useMemo(
    () =>
      activeCourierOrders
        .map((o) => `${o.id}:${o.estado}:${o.esDomiExtra ? '1' : '0'}`)
        .sort()
        .join('|'),
    [activeCourierOrders]
  );

  // Registrar y actualizar GPS en vivo desde que el domiciliario inicia sesión hasta que cierra sesión
  const shouldTrackGps = Boolean(isDomiciliario && user?.uid && activeOperator);

  const markLocationInactive = useCallback(async () => {
    if (!user?.uid || !isDomiciliario) return;
    try {
      await setDoc(
        getDocRef('courierLocations', user.uid),
        {
          uid: user.uid,
          nombre: activeOperator?.nombre || '',
          active: false,
          shiftId: null,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    } catch {
      // Ignore cleanup errors during signOut/unmount
    }
  }, [user?.uid, isDomiciliario, activeOperator?.nombre]);

  const publishLocationCoords = useCallback(
    async (rawCoords, { shiftOverride, active = true } = {}) => {
      if (!user?.uid || !isDomiciliario || !rawCoords) return;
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

      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const roundedAccuracy = Number.isFinite(Number(rawCoords.accuracy))
        ? Math.round(Number(rawCoords.accuracy))
        : 0;
      const speedVal = Number(rawCoords.speed);
      const headingVal = Number(rawCoords.heading);
      const shiftMeta = shiftOverride !== undefined ? shiftOverride : activeShift || null;

      lastFixMsRef.current = now;
      lastKnownCoordsRef.current = { lat, lng, accuracy: roundedAccuracy, at: now };
      lastWriteRef.current = { at: now, lat, lng };
      setLastFixAt(nowIso);
      setAccuracy(roundedAccuracy);

      try {
        await setDoc(
          getDocRef('courierLocations', user.uid),
          {
            uid: user.uid,
            nombre: activeOperator?.nombre || '',
            lat,
            lng,
            accuracy: roundedAccuracy,
            speed: Number.isFinite(speedVal) ? speedVal : null,
            heading: Number.isFinite(headingVal) ? headingVal : null,
            active: Boolean(active),
            shiftId: shiftMeta?.id || null,
            tipoTurno: shiftMeta?.tipoTurno || null,
            updatedAt: nowIso
          },
          { merge: true }
        );
        if (active) setGpsStatus('active');
      } catch (err) {
        console.error('Error publicando ubicación GPS:', err);
        setGpsStatus('error');
      }
    },
    [user?.uid, isDomiciliario, activeOperator?.nombre, activeShift]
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

      const elapsed = now - lastWriteRef.current.at;
      if (inFlightRef.current || elapsed < MIN_WRITE_INTERVAL_MS) {
        pendingCoordsRef.current = coords;
        if (!flushTimerRef.current) {
          const waitMs = Math.max(50, MIN_WRITE_INTERVAL_MS - elapsed);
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
      lastWriteRef.current = { at: now, lat: coords.latitude, lng: coords.longitude };
      const nowIso = new Date(now).toISOString();

      try {
        await setDoc(
          getDocRef('courierLocations', user.uid),
          {
            uid: user.uid,
            nombre: activeOperator?.nombre || '',
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: roundedAccuracy,
            speed: Number.isFinite(coords.speed) ? coords.speed : null,
            heading: Number.isFinite(coords.heading) ? coords.heading : null,
            active: true,
            shiftId: activeShift?.id || null,
            tipoTurno: activeShift?.tipoTurno || null,
            updatedAt: nowIso
          },
          { merge: true }
        );
        if (!cancelled) setGpsStatus('active');
      } catch (err) {
        console.error('Error actualizando ubicación GPS:', err);
        if (!cancelled) setGpsStatus('error');
      } finally {
        inFlightRef.current = false;
        if (pendingCoordsRef.current && !flushTimerRef.current && !cancelled) {
          const queued = pendingCoordsRef.current;
          pendingCoordsRef.current = null;
          flushTimerRef.current = setTimeout(() => {
            flushTimerRef.current = null;
            if (!cancelled) pushLocation(queued);
          }, MIN_WRITE_INTERVAL_MS);
        }
      }
    };

    const requestImmediateFix = () => {
      if (cancelled || !navigator.geolocation) return;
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
              else if (Date.now() - lastFixMsRef.current > 30000) setGpsStatus('error');
            },
            {
              enableHighAccuracy: false,
              maximumAge: 30000,
              timeout: 10000
            }
          );
        },
        {
          enableHighAccuracy: true,
          maximumAge: 10000,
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
          maximumAge: 10000,
          timeout: 15000
        }
      );
    };

    const rearmGpsAfterResume = () => {
      if (cancelled) return;
      requestWakeLock();
      startGeolocationWatch();
      requestImmediateFix();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        rearmGpsAfterResume();
      }
    };

    const handleWindowFocusOrShow = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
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
      window.addEventListener('focus', handleWindowFocusOrShow);
      window.addEventListener('pageshow', handleWindowFocusOrShow);
    }

    heartbeatIdRef.current = setInterval(() => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (Date.now() - lastFixMsRef.current < POLL_HEARTBEAT_MS) return;
      requestImmediateFix();
    }, POLL_HEARTBEAT_MS);

    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('focus', handleWindowFocusOrShow);
        window.removeEventListener('pageshow', handleWindowFocusOrShow);
      }
      stopGpsWatch();
    };
  }, [
    shouldTrackGps,
    user?.uid,
    activeOperator?.nombre,
    activeShift?.id,
    activeShift?.tipoTurno,
    stopGpsWatch,
    markLocationInactive
  ]);

  // Refrescar de inmediato la ubicación activa cuando toma o le asignan un domicilio (incluyendo Domi Extra)
  useEffect(() => {
    if (!shouldTrackGps || !activeOrdersSignature) return undefined;
    let cancelled = false;
    const cached = getCachedCoords();
    if (cached) {
      publishLocationCoords(cached, { active: true });
    }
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
