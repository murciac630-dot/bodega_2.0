import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { db, getColRef, getDocRef } from '../firebase';
import { SHIFT_TYPES, formatFirestoreError, getBogotaDateKey } from '../utils';
import { buildActivityLogPayload, captureCurrentPosition } from '../utils/activityLog';

const MIN_WRITE_INTERVAL_MS = 1000;
const POLL_HEARTBEAT_MS = 2000;
const CACHED_GPS_MAX_AGE_MS = 90000;

export function useCourierShiftAndLocation({
  user,
  activeOperator,
  isDomiciliario,
  shifts,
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

  const getCachedCoords = useCallback(() => {
    const cached = lastKnownCoordsRef.current;
    if (!cached) return null;
    if (Date.now() - cached.at > CACHED_GPS_MAX_AGE_MS) return null;
    return cached;
  }, []);

  const activeShift = useMemo(() => {
    if (!isDomiciliario || !activeOperator) return null;
    return (
      shifts.find((s) => s.domiciliarioId === activeOperator.id && s.estado === 'ACTIVO') || null
    );
  }, [shifts, isDomiciliario, activeOperator]);

  const markLocationInactive = useCallback(async () => {
    if (!user?.uid || !isDomiciliario) return;
    try {
      await setDoc(
        getDocRef('courierLocations', user.uid),
        {
          uid: user.uid,
          nombre: activeOperator?.nombre || '',
          active: false,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    } catch {
      // Ignore cleanup errors during signOut/unmount
    }
  }, [user?.uid, isDomiciliario, activeOperator?.nombre]);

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
    if (!isDomiciliario || !user?.uid || !activeShift) {
      stopGpsWatch();
      setGpsStatus('idle');
      return undefined;
    }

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

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };

    requestWakeLock();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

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
            shiftId: activeShift.id,
            tipoTurno: activeShift.tipoTurno,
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

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        pushLocation(position.coords);
      },
      (err) => {
        if (err.code === 1) {
          setGpsStatus('denied');
        } else {
          setGpsStatus('error');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 8000
      }
    );

    heartbeatIdRef.current = setInterval(() => {
      if (cancelled || Date.now() - lastFixMsRef.current < POLL_HEARTBEAT_MS) return;
      navigator.geolocation.getCurrentPosition(
        (position) => pushLocation(position.coords),
        () => {},
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 5000
        }
      );
    }, POLL_HEARTBEAT_MS);

    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      stopGpsWatch();
    };
  }, [isDomiciliario, user?.uid, activeOperator?.nombre, activeShift, stopGpsWatch]);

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
        const logRef = doc(getColRef('activityLogs'));
        const batch = writeBatch(db);

        batch.set(shiftRef, {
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

        batch.set(
          logRef,
          buildActivityLogPayload({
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
          })
        );

        await batch.commit();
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
    [isDomiciliario, activeOperator, user?.uid, activeShift, config, getCachedCoords, showToast]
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
      const batch = writeBatch(db);

      batch.update(getDocRef('shifts', activeShift.id), {
        estado: 'FINALIZADO',
        finAt: nowIso
      });
      batch.set(
        doc(getColRef('activityLogs')),
        buildActivityLogPayload({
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
        })
      );
      await batch.commit();

      stopGpsWatch();
      await markLocationInactive();
      showToast('Turno finalizado correctamente');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible finalizar el turno', 'Finalizar turno'), 'error');
    } finally {
      setShiftBusy(false);
    }
  }, [activeShift, activeOperator, config, getCachedCoords, stopGpsWatch, markLocationInactive, showToast]);

  return {
    activeShift,
    gpsStatus,
    lastFixAt,
    accuracy,
    shiftBusy,
    getCachedCoords,
    startShift,
    endShift,
    stopGpsAndMarkInactive: async () => {
      stopGpsWatch();
      await markLocationInactive();
    }
  };
}
