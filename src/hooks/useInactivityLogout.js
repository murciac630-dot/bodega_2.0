import { useEffect, useRef } from 'react';

const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'keydown',
  'touchstart',
  'pointerdown',
  'scroll',
  'click'
];

export function useInactivityLogout({
  enabled = false,
  timeoutMinutes = 15,
  onWarn,
  onExpire
}) {
  const safeMinutes = Math.min(240, Math.max(1, Number(timeoutMinutes) || 15));
  const timeoutMs = safeMinutes * 60 * 1000;

  const lastActivityRef = useRef(Date.now());
  const warnedRef = useRef(false);
  const expiredRef = useRef(false);
  const onWarnRef = useRef(onWarn);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onWarnRef.current = onWarn;
  }, [onWarn]);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      warnedRef.current = false;
      expiredRef.current = false;
      return undefined;
    }

    lastActivityRef.current = Date.now();
    warnedRef.current = false;
    expiredRef.current = false;

    const triggerExpire = () => {
      if (expiredRef.current) return;
      expiredRef.current = true;
      onExpireRef.current?.(safeMinutes);
    };

    const checkTimeout = () => {
      if (expiredRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= timeoutMs) {
        triggerExpire();
        return;
      }
      const remaining = timeoutMs - elapsed;
      if (timeoutMs >= 120000 && remaining <= 60000 && !warnedRef.current) {
        warnedRef.current = true;
        onWarnRef.current?.(Math.max(1, Math.ceil(remaining / 1000)));
      }
    };

    const recordActivity = () => {
      if (expiredRef.current) return;
      const now = Date.now();
      if (now - lastActivityRef.current >= timeoutMs) {
        triggerExpire();
        return;
      }
      if (now - lastActivityRef.current >= 1000) {
        lastActivityRef.current = now;
        warnedRef.current = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkTimeout();
      }
    };

    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }
    window.addEventListener('focus', handleVisibilityOrFocus);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    const intervalId = window.setInterval(checkTimeout, 5000);

    return () => {
      window.clearInterval(intervalId);
      for (const evt of ACTIVITY_EVENTS) {
        window.removeEventListener(evt, recordActivity);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
    };
  }, [enabled, safeMinutes, timeoutMs]);
}
