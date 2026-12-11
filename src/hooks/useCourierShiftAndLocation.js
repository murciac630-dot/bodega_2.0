import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, setDoc, updateDoc } from 'firebase/firestore';
import { getColRef, getDocRef } from '../firebase';
import { SHIFT_TYPES, formatFirestoreError, getBogotaDateKey } from '../utils';

const MIN_WRITE_INTERVAL_MS = 15000;
const MIN_DISTANCE_METERS = 25;

const haversineMeters = (lat1, lng1, lat2, lng2) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const r = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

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
  const lastWriteRef = useRef({ at: 0, lat: null, lng: null });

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

    setGpsStatus('starting');

    if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
      navigator.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }

    const pushLocation = async (coords) => {
      const now = Date.now();
      const prev = lastWriteRef.current;
      const movedFar =
        prev.lat === null ||
        prev.lng === null ||
        haversineMeters(prev.lat, prev.lng, coords.latitude, coords.longitude) >=
          MIN_DISTANCE_METERS;

      if (now - prev.at < MIN_WRITE_INTERVAL_MS && !movedFar) return;

      lastWriteRef.current = { at: now, lat: coords.latitude, lng: coords.longitude };
      const nowIso = new Date(now).toISOString();
      setLastFixAt(nowIso);
      setAccuracy(Math.round(coords.accuracy || 0));

      try {
        await setDoc(
          getDocRef('courierLocations', user.uid),
          {
            uid: user.uid,
            nombre: activeOperator?.nombre || '',
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: Math.round(coords.accuracy || 0),
            speed: Number.isFinite(coords.speed) ? coords.speed : null,
            active: true,
            shiftId: activeShift.id,
            tipoTurno: activeShift.tipoTurno,
            updatedAt: nowIso
          },
          { merge: true }
        );
        setGpsStatus('active');
      } catch (err) {
        console.error('Error actualizando ubicación GPS:', err);
        setGpsStatus('error');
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
        maximumAge: 10000,
        timeout: 20000
      }
    );

    return () => {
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
          ? Number(config?.tarifaTurnoMadrugada ?? meta.defaultRate)
          : Number(config?.tarifaTurnoNoche ?? meta.defaultRate);

      setShiftBusy(true);
      try {
        const nowIso = new Date().toISOString();
        await addDoc(getColRef('shifts'), {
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
        showToast(`Turno ${meta.shortLabel} iniciado. GPS en vivo activado.`);
      } catch (err) {
        console.error(err);
        showToast(formatFirestoreError(err, 'No fue posible iniciar el turno'), 'error');
      } finally {
        setShiftBusy(false);
      }
    },
    [isDomiciliario, activeOperator, user?.uid, activeShift, config, showToast]
  );

  const endShift = useCallback(async () => {
    if (!activeShift) return;
    setShiftBusy(true);
    try {
      await updateDoc(getDocRef('shifts', activeShift.id), {
        estado: 'FINALIZADO',
        finAt: new Date().toISOString()
      });
      stopGpsWatch();
      await markLocationInactive();
      showToast('Turno finalizado correctamente');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible finalizar el turno'), 'error');
    } finally {
      setShiftBusy(false);
    }
  }, [activeShift, stopGpsWatch, markLocationInactive, showToast]);

  return {
    activeShift,
    gpsStatus,
    lastFixAt,
    accuracy,
    shiftBusy,
    startShift,
    endShift,
    stopGpsAndMarkInactive: async () => {
      stopGpsWatch();
      await markLocationInactive();
    }
  };
}
