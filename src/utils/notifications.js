import { formatCOP } from '../utils';

export const registerServiceWorker = async () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch {
    return null;
  }
};

export const getNotificationStatus = () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
};

export const requestNotificationPermission = async () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
};

export const playOrderAlertSound = () => {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq, startOffset, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(880, 0, 0.16);
    playTone(1174.66, 0.17, 0.24);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
};

export const playUrgentAlertSound = () => {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq, startOffset, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(784, 0, 0.14);
    playTone(987.77, 0.15, 0.14);
    playTone(1318.5, 0.3, 0.24);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 750);
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
};

const showBrowserNotification = async (title, options) => {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const finalOptions = {
    icon: './favicon.svg',
    badge: './favicon.svg',
    timestamp: Date.now(),
    ...options
  };

  const dispatchFallbackClick = (notifData) => {
    if (typeof window === 'undefined') return;
    try {
      window.focus();
      window.dispatchEvent(
        new CustomEvent('ferco-open-order', {
          detail: notifData || { tab: 'deliveries', orderId: null }
        })
      );
    } catch {
      // Ignore focus/event errors
    }
  };

  const openWindowNotification = () => {
    const n = new Notification(title, finalOptions);
    n.onclick = () => {
      n.close();
      dispatchFallbackClick(finalOptions.data);
    };
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(null), 1500))
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, finalOptions);
        return;
      }
    }
    openWindowNotification();
  } catch {
    try {
      openWindowNotification();
    } catch {
      // Ignore notification display errors
    }
  }
};

export const sendTestPushNotification = async (role = 'Usuario') => {
  playOrderAlertSound();
  await showBrowserNotification('Notificaciones FERCO FARMA activas', {
    body: `Las alertas push en tiempo real están habilitadas para tu perfil (${role}).`,
    tag: 'ferco-push-test',
    renotify: true
  });
};

export const notifyNewOrderAssigned = async (order) => {
  if (!order) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([220, 100, 220]);
    } catch {
      // Ignore vibration failures
    }
  }

  playOrderAlertSound();

  const stopPrefix = Number(order.ordenRuta) > 0 ? `Parada #${order.ordenRuta} · ` : '';
  const title = `Nuevo pedido asignado: ${order.consecutivo || ''}`.trim();
  const body = `${stopPrefix}${order.clienteNombre || 'Cliente'} · Acepta la orden y envía el saludo por WhatsApp para ver la ubicación`;
  const orderId = order.id || null;
  await showBrowserNotification(title, {
    body,
    tag: `order-${order.id || order.consecutivo || 'new'}`,
    vibrate: [220, 100, 220],
    renotify: true,
    data: {
      tab: 'deliveries',
      orderId,
      url: orderId
        ? `./?tab=deliveries&orderId=${encodeURIComponent(orderId)}`
        : './?tab=deliveries'
    }
  });
};

export const notifyCourierOrderEvent = async (order, kind) => {
  if (!order) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([180, 90, 180]);
    } catch {
      // Ignore vibration failures
    }
  }

  playOrderAlertSound();

  let title = `Actualización de pedido: ${order.consecutivo || ''}`.trim();
  let body = `${order.clienteNombre || 'Cliente'}`;

  if (kind === 'ANULADO') {
    title = `Pedido anulado: ${order.consecutivo || ''}`.trim();
    body = `${order.clienteNombre || 'Cliente'} fue anulado desde bodega.`;
  } else if (kind === 'EDITADO') {
    title = `Pedido editado en bodega: ${order.consecutivo || ''}`.trim();
    body = `${order.clienteNombre || 'Cliente'} fue actualizado antes de entregar. Revisa el detalle.`;
  } else if (kind === 'PRIORIDAD_1') {
    title = 'Ruta actualizada · Parada #1';
    body = `Entregar primero: ${order.clienteNombre || 'Cliente'} (${order.consecutivo || ''}).`;
  } else if (kind === 'SOPORTE_BODEGA') {
    const pending = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
    if (pending > 0) {
      title = `Soporte parcial cargado: ${order.consecutivo || ''}`.trim();
      body = `COBRAR EXCEDENTE de ${formatCOP(pending)} · ${order.clienteNombre || 'Cliente'}`;
    } else {
      title = `Pago verificado en bodega: ${order.consecutivo || ''}`.trim();
      body = `SOLO ENTREGAR · ${order.clienteNombre || 'Cliente'} (no cobrar dinero)`;
    }
  }

  const orderId = order.id || null;
  await showBrowserNotification(title, {
    body,
    tag: `courier-event-${kind}-${order.id || order.consecutivo || 'upd'}`,
    vibrate: [180, 90, 180],
    renotify: true,
    data: {
      tab: 'deliveries',
      orderId,
      url: orderId
        ? `./?tab=deliveries&orderId=${encodeURIComponent(orderId)}`
        : './?tab=deliveries'
    }
  });
};

export const notifyStaffOrderUpdate = async (order, kind = 'ESTADO') => {
  if (!order) return;
  const isNovelty = kind === 'NOVEDAD';
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(isNovelty ? [300, 120, 300, 120, 300] : [180, 80, 180]);
    } catch {
      // Ignore vibration failures
    }
  }

  if (isNovelty) {
    playUrgentAlertSound();
  } else {
    playOrderAlertSound();
  }

  let title = `Pedido ${order.consecutivo || ''}: ${order.estado || ''}`.trim();
  let body = `${order.domiciliario || 'Entrega'} actualizó a ${order.estado || ''} (${order.clienteNombre || 'Cliente'})`;

  if (kind === 'NUEVO_DESPACHO') {
    title = `📦 Nuevo despacho: ${order.consecutivo || ''}`.trim();
    body = `${order.despachador || 'Bodega'} registró pedido para ${order.clienteNombre || 'Cliente'} (${formatCOP(order.total ?? 0)}) · ${order.domiciliario || 'Retiro'}`;
  } else if (kind === 'EDITADO') {
    title = `✏️ Entrega editada: ${order.consecutivo || ''}`.trim();
    body = `${order.ultimaEdicionPor || order.ultimoCambioPor || 'Bodega'} modificó el pedido de ${order.clienteNombre || 'Cliente'} (${formatCOP(order.total ?? 0)})`;
  } else if (kind === 'ANULADO') {
    title = `⛔ Despacho anulado: ${order.consecutivo || ''}`.trim();
    body = `${order.anuladoPor || 'Administrador'} anuló ${order.consecutivo || ''} (${order.clienteNombre || 'Cliente'})`;
  } else if (kind === 'SOPORTE_BODEGA') {
    title = `🧾 Soporte de pago cargado: ${order.consecutivo || ''}`.trim();
    body = `${order.soportePagoSubidoPor || 'Bodega'} adjuntó comprobante para ${order.clienteNombre || 'Cliente'}`;
  } else if (kind === 'NOVEDAD') {
    title = `⚠️ Novedad en entrega: ${order.consecutivo || ''}`.trim();
    body = `${order.domiciliario || 'Domiciliario'}: recibió ${order.novedadResumen || 'valor/medio distinto'} · ${order.clienteNombre || 'Cliente'}`;
  } else if (kind === 'SALDO_A_FAVOR') {
    title = `Entrega con Saldo a Favor: ${order.consecutivo || ''}`.trim();
    body = `${order.clienteNombre || 'Cliente'} · Excedente abonado a saldo a favor`;
  } else if (kind === 'ENTREGADO') {
    title = `✅ Pedido Entregado: ${order.consecutivo || ''}`.trim();
    body = `${order.domiciliario || 'Domiciliario'} entregó a ${order.clienteNombre || 'Cliente'} · Recibido: ${formatCOP(order.valorRecibidoEntrega ?? 0)} (${order.medioRecibidoEntrega || order.medioPago || 'Efectivo'})`;
  }

  const orderId = order.id || null;
  await showBrowserNotification(title, {
    body,
    tag: `staff-${kind}-${order.id || order.consecutivo || 'upd'}`,
    vibrate: isNovelty ? [300, 120, 300, 120, 300] : [180, 80, 180],
    renotify: true,
    data: {
      tab: 'deliveries',
      orderId,
      url: orderId
        ? `./?tab=deliveries&orderId=${encodeURIComponent(orderId)}`
        : './?tab=deliveries'
    }
  });
};

export const notifyCourierShiftEvent = async (shift, kind = 'INICIO_TURNO') => {
  if (!shift) return;
  playOrderAlertSound();
  const started = kind === 'INICIO_TURNO';
  const isDispatcher = shift.tipoTurno === 'DESPACHADOR_HORAS';
  const roleLabel = isDispatcher ? 'Despachador' : 'Domiciliario';
  const title = started
    ? `🟢 ${roleLabel} inició turno: ${shift.domiciliarioNombre || roleLabel}`
    : `🔴 ${roleLabel} finalizó turno: ${shift.domiciliarioNombre || roleLabel}`;
  const body = isDispatcher
    ? `Horario malla: ${shift.horarioProgramado || 'Sin horario programado'}`
    : `Franja: ${shift.tipoTurno === 'MADRUGADA_00_06' ? '00:00 - 06:00' : '18:00 - 23:59'}`;
  await showBrowserNotification(title, {
    body,
    tag: `shift-${kind}-${shift.id || 'upd'}`,
    renotify: true
  });
};

export const notifyScheduleUpdated = async (schedule) => {
  if (!schedule) return;
  playOrderAlertSound();
  await showBrowserNotification('📅 Horario semanal actualizado', {
    body: `Se publicó o actualizó tu malla de turnos de la semana ${schedule.weekStart || ''}.`,
    tag: `schedule-${schedule.weekStart || 'upd'}`,
    renotify: true
  });
};

export const notifyDailySalesGoalReached = async ({
  totalIngresos = 0,
  goalAmount = 1000000,
  breakdown = {},
  windowKey = ''
} = {}) => {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([220, 100, 220, 100, 260]);
    } catch {
      // Ignore vibration failures
    }
  }
  playUrgentAlertSound();
  const parts = [];
  if (Number(breakdown.efectivo) > 0) parts.push(`Efec ${formatCOP(breakdown.efectivo)}`);
  if (Number(breakdown.transferencia) > 0) parts.push(`Transf ${formatCOP(breakdown.transferencia)}`);
  if (Number(breakdown.datafono) > 0) parts.push(`Datáfono ${formatCOP(breakdown.datafono)}`);
  if (Number(breakdown.credito) > 0) parts.push(`Crédito ${formatCOP(breakdown.credito)}`);
  const detail = parts.length > 0 ? ` (${parts.join(' · ')})` : '';

  await showBrowserNotification('🎯 Meta mínima diaria alcanzada', {
    body: `Superaste ${formatCOP(goalAmount)} en la jornada actual de 24 h. Total acumulado: ${formatCOP(totalIngresos)}${detail}.`,
    tag: `daily-goal-${windowKey || 'today'}`,
    vibrate: [220, 100, 220, 100, 260],
    renotify: true,
    data: {
      tab: 'dashboard',
      url: './?tab=dashboard'
    }
  });
};

export const notifyPendingDeliveryReminder = async (order, elapsedMinutes = 15, milestone = 1) => {
  if (!order) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([260, 110, 260, 110, 260]);
    } catch {
      // Ignore vibration failures
    }
  }
  playUrgentAlertSound();

  const orderId = order.id || null;
  const mins = Math.max(15, Math.round(Number(elapsedMinutes) || 15));
  const title = `⏰ Entrega pendiente (${mins} min): ${order.consecutivo || 'Pedido'}`;
  const assignee = order.domiciliario || 'Sin asignar';
  const body = `${order.clienteNombre || 'Cliente'} · ${assignee} · Estado: ${order.estado || 'Pendiente'} (${formatCOP(order.total ?? 0)})`;

  await showBrowserNotification(title, {
    body,
    tag: `pending-delivery-${orderId || order.consecutivo || 'ord'}-m${milestone}`,
    vibrate: [260, 110, 260, 110, 260],
    renotify: true,
    requireInteraction: true,
    data: {
      tab: 'deliveries',
      orderId,
      url: orderId
        ? `./?tab=deliveries&orderId=${encodeURIComponent(orderId)}`
        : './?tab=deliveries'
    }
  });
};
