const BUSINESS_TIME_ZONE = 'America/Bogota';
export const APP_VERSION = 'v2.8';
export const DEFAULT_INACTIVITY_MINUTES = 15;
export const DEFAULT_DISPATCH_CENTER = {
  direccion: 'Cl. 3 Oe. #27-45',
  lat: 3.4366288,
  lng: -76.5452908,
  radioMetros: 150
};

const COP_FORMATTER = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

const BOGOTA_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const BOGOTA_DATETIME_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit'
});

const BOGOTA_DATETIME_SECONDS_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

const BOGOTA_HOUR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TIME_ZONE,
  hour: '2-digit',
  hour12: false
});

const BOGOTA_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  weekday: 'long'
});

const BOGOTA_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

export const DEFAULT_DISPATCHER_HOURLY_RATE = 10000;
export const DISPATCHER_SHIFT_TYPE = 'DESPACHADOR_HORAS';

export const SHIFT_TYPES = {
  NOCHE_18_24: {
    id: 'NOCHE_18_24',
    label: 'Turno 18:00 - 23:59',
    shortLabel: '18:00 - 23:59',
    defaultRate: 50000
  },
  MADRUGADA_00_06: {
    id: 'MADRUGADA_00_06',
    label: 'Turno 00:00 - 06:00',
    shortLabel: '00:00 - 06:00',
    defaultRate: 70000
  }
};

export const WEEK_DAYS = [
  { key: 'miercoles', label: 'Miércoles', short: 'Mié', extendedOnly: false },
  { key: 'jueves', label: 'Jueves', short: 'Jue', extendedOnly: false },
  { key: 'viernes', label: 'Viernes', short: 'Vie', extendedOnly: false },
  { key: 'sabado', label: 'Sábado', short: 'Sáb', extendedOnly: false },
  { key: 'domingo', label: 'Domingo', short: 'Dom', extendedOnly: false },
  { key: 'lunes', label: 'Lunes', short: 'Lun', extendedOnly: true },
  { key: 'martes', label: 'Martes', short: 'Mar', extendedOnly: true }
];

export const getScheduleDays = (incluyeLunesFestivo = false) =>
  incluyeLunesFestivo ? WEEK_DAYS : WEEK_DAYS.filter((d) => !d.extendedOnly);

const datePartsInBogota = (date) => {
  const parts = BOGOTA_DATE_PARTS_FORMATTER.formatToParts(date);
  return Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value])
  );
};

export const formatCOP = (value) => {
  const parsed = Number(value);
  const amount = Number.isFinite(parsed) ? Math.round(parsed) : 0;
  return COP_FORMATTER.format(amount);
};

export const formatDateTime = (isoString) => {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return BOGOTA_DATETIME_FORMATTER.format(date);
};

export const formatDateTimeWithSeconds = (isoString) => {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return BOGOTA_DATETIME_SECONDS_FORMATTER.format(date);
};

export const formatShiftDateWithWeekday = (shiftOrIso) => {
  const fechaClave =
    shiftOrIso && typeof shiftOrIso === 'object' ? shiftOrIso.fechaClave : null;
  const isoSource =
    shiftOrIso && typeof shiftOrIso === 'object'
      ? shiftOrIso.inicioAt || shiftOrIso.fecha
      : shiftOrIso;

  let date = null;
  if (typeof fechaClave === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fechaClave)) {
    date = new Date(`${fechaClave}T12:00:00Z`);
  } else if (isoSource) {
    date = new Date(isoSource);
  }
  if (!date || Number.isNaN(date.getTime())) {
    return { weekday: '-', dateText: '-', label: '-' };
  }
  const rawWeekday = BOGOTA_WEEKDAY_FORMATTER.format(date);
  const weekday = rawWeekday
    ? rawWeekday.charAt(0).toLocaleUpperCase('es-CO') + rawWeekday.slice(1)
    : '-';
  const dateText = BOGOTA_SHORT_DATE_FORMATTER.format(date);
  return {
    weekday,
    dateText,
    label: `${weekday} · ${dateText}`
  };
};

export const calculateDistanceMeters = (lat1, lng1, lat2, lng2) => {
  if (![lat1, lng1, lat2, lng2].every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadiusMeters * c);
};

export const formatDistanceMeters = (meters) => {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '-';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
};

export const isWithinPeriod = (isoString, period, now = new Date()) => {
  if (period === 'ALL') return true;
  if (!isoString) return false;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime()) || Number.isNaN(now.getTime())) return false;
  if (period === 'TODAY') {
    const dateParts = datePartsInBogota(date);
    const nowParts = datePartsInBogota(now);
    return (
      dateParts.year === nowParts.year &&
      dateParts.month === nowParts.month &&
      dateParts.day === nowParts.day
    );
  }
  if (period === '7D') {
    const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    return date.getTime() >= sevenDaysAgo && date.getTime() <= now.getTime();
  }
  if (period === 'MONTH') {
    const dateParts = datePartsInBogota(date);
    const nowParts = datePartsInBogota(now);
    return dateParts.month === nowParts.month && dateParts.year === nowParts.year;
  }
  return true;
};

export const calcularRepartoFinanciero = (
  montoRecaudado,
  costoReposicionProporcional,
  pctOperativo
) => {
  const ingresoParsed = Number(montoRecaudado);
  const costoParsed = Number(costoReposicionProporcional);
  const pctParsed = Number(pctOperativo);
  const ingreso = Math.max(0, Math.round(Number.isFinite(ingresoParsed) ? ingresoParsed : 0));
  const reposicion = Math.min(
    ingreso,
    Math.max(0, Math.round(Number.isFinite(costoParsed) ? costoParsed : 0))
  );
  const margenBruto = ingreso - reposicion;
  const pct = Math.min(100, Math.max(0, Number.isFinite(pctParsed) ? pctParsed : 0));
  const montoOperativo = Math.round(margenBruto * (pct / 100));
  const montoUtilidad = margenBruto - montoOperativo;
  return { costoReposicion: reposicion, margenBruto, montoOperativo, montoUtilidad };
};

export const nextConsecutivo = (prefix) => {
  const cleanPrefix = String(prefix || 'DOC').toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'DOC';
  const stamp = new Date().toISOString().replaceAll(':', '').replaceAll('-', '').replace('T', '').slice(0, 14);
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
      : Math.random().toString(36).slice(2, 14).toUpperCase().padEnd(12, '0');
  return `${cleanPrefix}-${stamp}-${suffix}`;
};

export const compareByDateDesc = (a, b) => {
  const timeA = Date.parse(a?.fecha || a?.inicioAt || a?.createdAt) || 0;
  const timeB = Date.parse(b?.fecha || b?.inicioAt || b?.createdAt) || 0;
  return timeB - timeA;
};

export const compareProductsBySkuAsc = (a, b) => {
  const skuA = String(a?.sku ?? '').trim();
  const skuB = String(b?.sku ?? '').trim();
  if (skuA && !skuB) return -1;
  if (!skuA && skuB) return 1;
  if (skuA && skuB) {
    const skuCmp = skuA.localeCompare(skuB, 'es-CO', { numeric: true, sensitivity: 'base' });
    if (skuCmp !== 0) return skuCmp;
  }
  const nameA = String(a?.nombre ?? '').trim();
  const nameB = String(b?.nombre ?? '').trim();
  return nameA.localeCompare(nameB, 'es-CO', { numeric: true, sensitivity: 'base' });
};

const protectCsvText = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const text = String(value ?? '');
  return /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
};

const csvCell = (value) => `"${protectCsvText(value).replace(/"/g, '""')}"`;

export const buildCsvContent = (headers, rows) => {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(','))
  ];
  return `\uFEFF${lines.join('\r\n')}`;
};

const FIREBASE_ERROR_MESSAGES = {
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/wrong-password': 'Correo o contraseña incorrectos.',
  'auth/user-not-found': 'No existe una cuenta registrada con ese correo.',
  'auth/invalid-email': 'El correo electrónico no tiene un formato válido.',
  'auth/operation-not-allowed': 'El inicio de sesión con correo y contraseña no está habilitado en Firebase.',
  'auth/user-disabled': 'Esta cuenta fue deshabilitada en Firebase Authentication.',
  'auth/too-many-requests': 'Demasiados intentos fallidos. Espera unos minutos e intenta nuevamente.',
  'auth/network-request-failed': 'No hay conexión con Firebase. Verifica tu red.',
  'permission-denied': 'No tienes permisos en Firestore para realizar esta acción.',
  'resource-exhausted':
    'Se alcanzó el límite diario gratuito de Firebase Firestore (cuota agotada). La cuota se restablece a medianoche hora Pacífico o ampliando el proyecto al plan Blaze en Firebase Console.',
  'unavailable': 'Firestore no está disponible temporalmente. Intenta nuevamente.',
  'aborted': 'Conflicto por operación simultánea. Por favor reintenta.',
  'failed-precondition': 'Falta una condición requerida o un índice en Firestore.',
  'not-found': 'El documento solicitado no existe en Firestore.'
};

export const formatFirestoreError = (
  err,
  fallback = 'Ocurrió un error inesperado',
  context = ''
) => {
  if (!err) return fallback;
  if (err.savedToLocalCache) {
    const detail = err.backupSummary ? ` (${err.backupSummary})` : '';
    return `Cupo de escritura en Firestore agotado: se guardó copia de seguridad en caché local${detail}. Podrás sincronizarla desde "Respaldo caché".`;
  }
  const code = typeof err.code === 'string' ? err.code : '';
  if (code && FIREBASE_ERROR_MESSAGES[code]) {
    if (code === 'permission-denied') {
      return context
        ? `${FIREBASE_ERROR_MESSAGES[code]} (${context} · ${APP_VERSION})`
        : `${FIREBASE_ERROR_MESSAGES[code]} (${APP_VERSION})`;
    }
    return FIREBASE_ERROR_MESSAGES[code];
  }
  const rawMessage = typeof err.message === 'string' ? err.message : '';
  if (/quota\s*exceeded|resource[\s_-]*exhausted/i.test(rawMessage)) {
    return FIREBASE_ERROR_MESSAGES['resource-exhausted'];
  }
  if (rawMessage.includes('INTERNAL ASSERTION FAILED')) {
    return 'Error temporal de sincronización con Firestore. Recarga la página e intenta nuevamente.';
  }
  return rawMessage || fallback;
};

export const computeFinancialKpis = (movements = [], clients = [], suppliers = []) => {
  let ingresosRecaudados = 0;
  let fondoReposicion = 0;
  let bolsaOperativa = 0;
  let bolsaUtilidades = 0;
  let gastosOperativos = 0;
  let recaudoEfectivo = 0;
  let recaudoTransferencia = 0;
  let recaudoDatafono = 0;

  const hasExplicitDeltas = (m) =>
    m.deltaEfectivo !== undefined ||
    m.deltaTransferencia !== undefined ||
    m.deltaDatafono !== undefined;

  for (const m of movements) {
    const monto = Number(m.monto) || 0;
    const reposicion = Number(m.costoReposicion) || 0;
    const operativo = Number(m.montoOperativo) || 0;
    const utilidad = Number(m.montoUtilidad) || 0;

    if (m.tipo === 'VENTA' || m.tipo === 'ABONO_CLIENTE') {
      const isFavorTransfer = m.tipo === 'ABONO_CLIENTE' && m.medioPago === 'Saldo a Favor';
      if (!isFavorTransfer) {
        ingresosRecaudados += monto;
      }
      fondoReposicion += reposicion;
      bolsaOperativa += operativo;
      bolsaUtilidades += utilidad;
      if (!isFavorTransfer) {
        if (hasExplicitDeltas(m)) {
          recaudoEfectivo += Number(m.deltaEfectivo) || 0;
          recaudoTransferencia += Number(m.deltaTransferencia) || 0;
          recaudoDatafono += Number(m.deltaDatafono) || 0;
        } else {
          if (m.medioPago === 'Efectivo') recaudoEfectivo += monto;
          if (
            m.medioPago === 'Transferencia' ||
            m.medioPago === 'Nequi / Daviplata' ||
            m.medioPago === 'Otro medio digital'
          ) {
            recaudoTransferencia += monto;
          }
          if (m.medioPago === 'Datáfono') recaudoDatafono += monto;
        }
      }
    } else if (m.tipo === 'SALDO_A_FAVOR') {
      ingresosRecaudados += monto;
      if (hasExplicitDeltas(m)) {
        recaudoEfectivo += Number(m.deltaEfectivo) || 0;
        recaudoTransferencia += Number(m.deltaTransferencia) || 0;
        recaudoDatafono += Number(m.deltaDatafono) || 0;
      } else {
        if (m.medioPago === 'Efectivo') recaudoEfectivo += monto;
        if (m.medioPago === 'Transferencia') recaudoTransferencia += monto;
        if (m.medioPago === 'Datáfono') recaudoDatafono += monto;
      }
    } else if (m.tipo === 'AJUSTE_PEDIDO') {
      ingresosRecaudados += monto;
      fondoReposicion += reposicion;
      bolsaOperativa += operativo;
      bolsaUtilidades += utilidad;
      recaudoEfectivo += Number(m.deltaEfectivo) || 0;
      recaudoTransferencia += Number(m.deltaTransferencia) || 0;
      recaudoDatafono += Number(m.deltaDatafono) || 0;
    } else if (m.tipo === 'GASTO_OPERATIVO') {
      if (isReposicionExpense(m)) {
        fondoReposicion -= monto;
      } else {
        gastosOperativos += monto;
        bolsaOperativa -= monto;
      }
    } else if (m.tipo === 'COMPRA_PROVEEDOR' || m.tipo === 'ABONO_PROVEEDOR') {
      fondoReposicion -= monto;
    } else if (m.tipo === 'ANULACION') {
      ingresosRecaudados -= monto;
      fondoReposicion -= reposicion;
      bolsaOperativa -= operativo;
      bolsaUtilidades -= utilidad;
      if (hasExplicitDeltas(m)) {
        recaudoEfectivo -= Number(m.deltaEfectivo) || 0;
        recaudoTransferencia -= Number(m.deltaTransferencia) || 0;
        recaudoDatafono -= Number(m.deltaDatafono) || 0;
      } else {
        if (m.medioPago === 'Efectivo') recaudoEfectivo -= monto;
        if (m.medioPago === 'Transferencia') recaudoTransferencia -= monto;
        if (m.medioPago === 'Datáfono') recaudoDatafono -= monto;
      }
    }
  }

  const totalCxC = clients.reduce((acc, c) => acc + (Number(c.saldoCxC) || 0), 0);
  const totalCxP = suppliers.reduce((acc, s) => acc + (Number(s.saldoCxP) || 0), 0);
  const totalSaldoAFavor = clients.reduce((acc, c) => acc + (Number(c.saldoAFavor) || 0), 0);

  return {
    ingresosRecaudados,
    fondoReposicion,
    bolsaOperativa,
    bolsaUtilidades,
    gastosOperativos,
    recaudoEfectivo,
    recaudoTransferencia,
    recaudoDatafono,
    totalCxC,
    totalCxP,
    totalSaldoAFavor
  };
};

export const calculatePosTotals = ({
  cart = [],
  client = null,
  descuentoUnicoTipo = 'MONTO',
  descuentoUnicoValor = 0,
  domicilioCosto = 0,
  medioPago = 'Efectivo',
  abonoInicial = 0,
  mixtoSplit = null,
  usarSaldoAFavor = true,
  deliveryMode = 'INTERNO',
  deliveryAppPago = 'CLIENTE',
  cobrarDomicilioDeliveryApp = true
} = {}) => {
  const subtotal = Math.round(
    cart.reduce(
      (sum, item) => sum + (Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0),
      0
    )
  );
  const costoTotalMercancia = Math.round(
    cart.reduce(
      (sum, item) => sum + (Number(item.costoUnitario) || 0) * (Number(item.cantidad) || 0),
      0
    )
  );

  const descuentoTarifa =
    client && client.tarifaTipo === 'Especial' && Number(client.descuentoFijo) > 0
      ? Math.round(subtotal * (Math.min(100, Math.max(0, Number(client.descuentoFijo))) / 100))
      : 0;

  const baseTrasTarifa = Math.max(0, subtotal - descuentoTarifa);

  const rawDescValor = Number(descuentoUnicoValor);
  const safeDescValor = Number.isFinite(rawDescValor) ? Math.max(0, rawDescValor) : 0;
  const descuentoUnico =
    descuentoUnicoTipo === 'PCT'
      ? Math.round(baseTrasTarifa * (Math.min(100, safeDescValor) / 100))
      : Math.min(baseTrasTarifa, Math.round(safeDescValor));

  const rawDomicilio = Number(domicilioCosto);
  const enteredDomicilio = Number.isFinite(rawDomicilio)
    ? Math.max(0, Math.round(rawDomicilio))
    : 0;

  const safeDomicilio =
    deliveryMode === 'DELIVERY_APP'
      ? deliveryAppPago === 'DESPACHO' && cobrarDomicilioDeliveryApp
        ? enteredDomicilio
        : 0
      : enteredDomicilio;

  const costoDomicilioDespacho =
    deliveryMode === 'DELIVERY_APP' && deliveryAppPago === 'DESPACHO' ? enteredDomicilio : 0;

  const totalFinal = Math.max(0, baseTrasTarifa - descuentoUnico + safeDomicilio);

  const clientPendingCxC = client ? Math.max(0, Math.round(Number(client.saldoCxC) || 0)) : 0;
  const rawClientSaldoAFavor = client
    ? Math.max(0, Math.round(Number(client.saldoAFavor) || 0))
    : 0;
  const saldoAFavorBloqueadoPorCredito = rawClientSaldoAFavor > 0 && clientPendingCxC > 0;
  const saldoAFavorDisponible =
    usarSaldoAFavor && !saldoAFavorBloqueadoPorCredito && Number.isFinite(rawClientSaldoAFavor)
      ? rawClientSaldoAFavor
      : 0;
  const saldoAFavorAplicado = Math.min(totalFinal, saldoAFavorDisponible);
  const saldoAFavorRestante = Math.max(0, saldoAFavorDisponible - saldoAFavorAplicado);
  const totalACobrar = Math.max(0, totalFinal - saldoAFavorAplicado);

  const rawAbono = Number(abonoInicial);
  const safeAbono = Number.isFinite(rawAbono) ? Math.max(0, Math.round(rawAbono)) : 0;

  const mixEfectivo =
    mixtoSplit && Number.isFinite(Number(mixtoSplit.efectivo))
      ? Math.max(0, Math.round(Number(mixtoSplit.efectivo)))
      : 0;
  const mixTransferencia =
    mixtoSplit && Number.isFinite(Number(mixtoSplit.transferencia))
      ? Math.max(0, Math.round(Number(mixtoSplit.transferencia)))
      : 0;
  const mixDatafono =
    mixtoSplit && Number.isFinite(Number(mixtoSplit.datafono))
      ? Math.max(0, Math.round(Number(mixtoSplit.datafono)))
      : 0;
  const mixCreditoInput =
    mixtoSplit && Number.isFinite(Number(mixtoSplit.credito))
      ? Math.max(0, Math.round(Number(mixtoSplit.credito)))
      : 0;
  const mixPaidRaw = mixEfectivo + mixTransferencia + mixDatafono;
  const mixAssignedTotal = mixPaidRaw + mixCreditoInput;

  const isPaymentUnconfirmed = medioPago === 'Por Confirmar';

  const montoPagadoHoy =
    medioPago === 'Crédito' || isPaymentUnconfirmed
      ? 0
      : medioPago === 'Mixto'
        ? mixtoSplit
          ? Math.min(totalACobrar, mixPaidRaw)
          : Math.min(totalACobrar, safeAbono)
        : totalACobrar;

  const saldoCredito = isPaymentUnconfirmed
    ? 0
    : medioPago === 'Mixto' && mixtoSplit
      ? Math.min(Math.max(0, totalACobrar - montoPagadoHoy), mixCreditoInput)
      : Math.max(0, totalACobrar - montoPagadoHoy);

  return {
    subtotal,
    costoTotalMercancia,
    descuentoTarifa,
    baseTrasTarifa,
    descuentoUnico,
    domicilioCosto: safeDomicilio,
    domicilioCostoReferencia: enteredDomicilio,
    costoDomicilioDespacho,
    totalFinal,
    saldoAFavorDisponible,
    saldoAFavorAplicado,
    saldoAFavorRestante,
    saldoAFavorBloqueadoPorCredito,
    totalACobrar,
    montoPagadoHoy,
    saldoCredito,
    ...(mixtoSplit
      ? {
          mixEfectivo,
          mixTransferencia,
          mixDatafono,
          mixCreditoInput,
          mixAssignedTotal
        }
      : {})
  };
};

export const getOrderPaymentBreakdown = (order) => {
  if (!order) {
    return {
      efectivo: 0,
      transferencia: 0,
      datafono: 0,
      credito: 0,
      activeMethods: [],
      hasSplit: false
    };
  }
  const paidTotal = Math.max(0, Math.round(Number(order.montoPagado) || 0));
  const hasExplicitCash = typeof order.montoPagadoEfectivo === 'number';
  const hasExplicitTransfer = typeof order.montoPagadoTransferencia === 'number';
  const hasExplicitDatafono = typeof order.montoPagadoDatafono === 'number';

  let efectivo = hasExplicitCash
    ? Math.max(0, Math.round(order.montoPagadoEfectivo))
    : order.medioPago === 'Efectivo'
      ? paidTotal
      : 0;
  let transferencia = hasExplicitTransfer
    ? Math.max(0, Math.round(order.montoPagadoTransferencia))
    : order.medioPago === 'Transferencia'
      ? paidTotal
      : 0;
  let datafono = hasExplicitDatafono
    ? Math.max(0, Math.round(order.montoPagadoDatafono))
    : order.medioPago === 'Datáfono'
      ? paidTotal
      : 0;

  if (!hasExplicitCash && !hasExplicitTransfer && !hasExplicitDatafono) {
    const delCash = Math.max(0, Math.round(Number(order.recaudoEfectivoEntrega) || 0));
    const delTransfer = Math.max(
      0,
      Math.round(Number(order.montoRecibidoTransferenciaEntrega ?? order.recaudoTransferenciaEntrega) || 0)
    );
    const delDatafono = Math.max(0, Math.round(Number(order.montoRecibidoDatafonoEntrega) || 0));
    if (delCash + delTransfer + delDatafono > 0) {
      efectivo = delCash;
      transferencia = delTransfer;
      datafono = delDatafono;
    }
  }

  const credito = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
  const activeMethods = [];
  if (efectivo > 0) activeMethods.push({ key: 'Efectivo', label: 'Efectivo', amount: efectivo });
  if (transferencia > 0) {
    activeMethods.push({ key: 'Transferencia', label: 'Transferencia', amount: transferencia });
  }
  if (datafono > 0) activeMethods.push({ key: 'Datáfono', label: 'Datáfono', amount: datafono });
  if (credito > 0) activeMethods.push({ key: 'Crédito', label: 'Crédito', amount: credito });

  const paidMethodCount = [efectivo, transferencia, datafono].filter((v) => v > 0).length;
  return {
    efectivo,
    transferencia,
    datafono,
    credito,
    activeMethods,
    hasSplit: paidMethodCount > 1 || (paidMethodCount >= 1 && credito > 0)
  };
};

export const isActiveDeliveryOrder = (order) =>
  Boolean(order && (order.estado === 'Pendiente' || order.estado === 'En Ruta'));

export const compareOrdersForDeliveryRoute = (a, b) => {
  const activeA = isActiveDeliveryOrder(a);
  const activeB = isActiveDeliveryOrder(b);
  if (activeA !== activeB) return activeA ? -1 : 1;
  if (activeA && activeB) {
    const rawA = Number(a?.ordenRuta);
    const rawB = Number(b?.ordenRuta);
    const rankA = Number.isFinite(rawA) && rawA > 0 ? rawA : 999999;
    const rankB = Number.isFinite(rawB) && rawB > 0 ? rawB : 999999;
    if (rankA !== rankB) return rankA - rankB;
    const timeA = Date.parse(a?.fecha || a?.createdAt) || 0;
    const timeB = Date.parse(b?.fecha || b?.createdAt) || 0;
    return timeA - timeB;
  }
  return compareByDateDesc(a, b);
};

export const isOrderAssignedToCourier = (order, courierUid) => {
  if (!order || !courierUid) return false;
  if (String(order.domiciliarioId || '') !== String(courierUid)) return false;
  if (order.tipoEntrega === 'DELIVERY_APP' || order.tipoEntrega === 'RETIRO_BODEGA') return false;
  return true;
};

export const getBlockingCourierOrder = (
  targetOrder,
  orders = [],
  { localAcceptedOrderIds = {}, localWhatsappOrderIds = {} } = {}
) => {
  if (!targetOrder || !isActiveDeliveryOrder(targetOrder)) return null;
  if (!targetOrder.domiciliarioId || !isOrderAssignedToCourier(targetOrder, targetOrder.domiciliarioId)) {
    return null;
  }
  // An order already En Ruta must always be allowed to finish (avoids deadlocks on legacy concurrent orders).
  if (targetOrder.estado === 'En Ruta') return null;

  const courierActive = (orders || [])
    .filter(
      (o) =>
        isActiveDeliveryOrder(o) && isOrderAssignedToCourier(o, targetOrder.domiciliarioId)
    )
    .sort(compareOrdersForDeliveryRoute);

  if (courierActive.length === 0) return null;

  const inRouteOrder = courierActive.find(
    (o) => o.id !== targetOrder.id && o.estado === 'En Ruta'
  );
  if (inRouteOrder) {
    const code = inRouteOrder.consecutivo || inRouteOrder.id;
    const client = inRouteOrder.clienteNombre || 'Cliente';
    return {
      blockingOrder: inRouteOrder,
      reason: 'IN_ROUTE',
      message: `Debes terminar primero el pedido ${code} (${client}) que está En Ruta antes de iniciar otro.`
    };
  }

  const startedOrder = courierActive.find((o) =>
    Boolean(
      o.ordenAceptadaAt ||
        o.saludoWhatsappAt ||
        localAcceptedOrderIds?.[o.id] ||
        localWhatsappOrderIds?.[o.id]
    )
  );
  if (startedOrder) {
    if (startedOrder.id === targetOrder.id) return null;
    const code = startedOrder.consecutivo || startedOrder.id;
    const client = startedOrder.clienteNombre || 'Cliente';
    return {
      blockingOrder: startedOrder,
      reason: 'IN_PROGRESS',
      message: `Debes terminar primero el pedido ${code} (${client}) que ya fue iniciado antes de iniciar otro.`
    };
  }

  const firstActive = courierActive[0];
  if (firstActive && firstActive.id !== targetOrder.id) {
    const code = firstActive.consecutivo || firstActive.id;
    const client = firstActive.clienteNombre || 'Cliente';
    return {
      blockingOrder: firstActive,
      reason: 'PREVIOUS_STOP',
      message: `Debes terminar primero el pedido anterior ${code} (${client}) antes de iniciar este pedido.`
    };
  }

  return null;
};

export const resolveInitialDispatchStatus = () => 'Pendiente';

export const doesDeliveryConfirmationRequireProof = ({
  order = null,
  isDom = false,
  transferAmt = 0,
  finalMethod = ''
} = {}) => {
  const orderHasProof = Boolean(order?.tieneSoportePago);
  const transferNow = Math.max(0, Math.round(Number(transferAmt) || 0));
  const orderPaidTransfer = Math.max(
    0,
    Math.round(
      Number(
        order?.montoPagadoTransferencia ??
          (order?.medioPago === 'Transferencia' ? order?.montoPagado : 0)
      ) || 0
    )
  );
  if (transferNow > 0) {
    return !orderHasProof || Boolean(isDom);
  }
  const hasPendingBalance = Math.max(0, Math.round(Number(order?.saldoPendiente) || 0)) > 0;
  if (
    !orderHasProof &&
    orderPaidTransfer > 0 &&
    (finalMethod === 'Transferencia' || finalMethod === 'Mixto' || !finalMethod || hasPendingBalance)
  ) {
    return true;
  }
  return false;
};

export const computeCourierRouteMap = (orders = []) => {
  const grouped = new Map();
  for (const order of orders) {
    if (!order?.domiciliarioId || !isActiveDeliveryOrder(order)) continue;
    if (!isOrderAssignedToCourier(order, order.domiciliarioId)) continue;
    const list = grouped.get(order.domiciliarioId) || [];
    list.push(order);
    grouped.set(order.domiciliarioId, list);
  }
  const routeMap = new Map();
  for (const list of grouped.values()) {
    const sorted = [...list].sort(compareOrdersForDeliveryRoute);
    const totalStops = sorted.length;
    sorted.forEach((order, index) => {
      routeMap.set(order.id, { stopNumber: index + 1, totalStops });
    });
  }
  return routeMap;
};

export const getNextCourierRoutePosition = (courierId, orders = [], excludeOrderId = null) => {
  if (!courierId) return null;
  const activeOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) =>
      o &&
      o.id !== excludeOrderId &&
      isActiveDeliveryOrder(o) &&
      isOrderAssignedToCourier(o, courierId)
  );
  const maxPos = activeOrders.reduce((max, o) => {
    const pos = Number(o.ordenRuta);
    return Number.isFinite(pos) && pos > max ? pos : max;
  }, 0);
  return Math.max(activeOrders.length, maxPos) + 1;
};

export const buildOrderStatusTransitionPatch = ({
  liveOrder,
  newStatus,
  operator,
  nowIso,
  isDom = false,
  allowDeliveredRevert = false,
  orders = [],
  localAcceptedAt = null,
  localWhatsappAt = null
}) => {
  if (!liveOrder) throw new Error('El pedido ya no existe');
  const currentEstado = liveOrder.estado || 'Pendiente';

  if (newStatus === 'En Ruta') {
    if (currentEstado !== 'Pendiente') {
      throw new Error('El pedido ya cambió de estado');
    }
    if (liveOrder.tipoEntrega === 'RETIRO_BODEGA') {
      throw new Error('Un retiro en bodega no puede pasar a En Ruta');
    }
    const patch = {
      estado: 'En Ruta',
      ultimoCambioPor: operator?.nombre || '',
      ultimoCambioPorId: operator?.id || ''
    };
    if (!liveOrder.ordenAceptadaAt) {
      patch.ordenAceptadaAt = (isDom ? localAcceptedAt : null) || nowIso;
    }
    if (!liveOrder.saludoWhatsappAt) {
      patch.saludoWhatsappAt = (isDom ? localWhatsappAt : null) || nowIso;
    }
    return patch;
  }

  if (newStatus === 'Pendiente') {
    if (currentEstado === 'Entregado' && allowDeliveredRevert) {
      const assignedCourierId =
        liveOrder.tipoEntrega !== 'DELIVERY_APP' &&
        liveOrder.tipoEntrega !== 'RETIRO_BODEGA' &&
        liveOrder.domiciliarioId
          ? liveOrder.domiciliarioId
          : null;
      const nextOrdenRuta = assignedCourierId
        ? getNextCourierRoutePosition(assignedCourierId, orders, liveOrder.id)
        : null;
      return {
        estado: 'Pendiente',
        fechaEntrega: null,
        asignadoAt: nowIso,
        ordenRuta: nextOrdenRuta,
        ordenRutaActualizadoAt: nowIso,
        ordenAceptadaAt: null,
        saludoWhatsappAt: null,
        llegadaClienteAt: null,
        confirmacionValorCompleto: false,
        valorRecibidoEntrega: 0,
        montoRecibidoEfectivoEntrega: 0,
        montoRecibidoTransferenciaEntrega: 0,
        montoRecibidoDatafonoEntrega: 0,
        medioRecibidoEntrega: null,
        recaudoEfectivoEntrega: 0,
        novedadPendiente: false,
        novedadResumen: '',
        ultimoCambioPor: operator?.nombre || '',
        ultimoCambioPorId: operator?.id || ''
      };
    }

    const hasCourierProgress = Boolean(
      liveOrder.ordenAceptadaAt || liveOrder.saludoWhatsappAt || liveOrder.llegadaClienteAt
    );
    if (currentEstado !== 'En Ruta' && !(currentEstado === 'Pendiente' && hasCourierProgress)) {
      throw new Error(
        'Solo se puede devolver a Pendiente un pedido que esté En Ruta o ya iniciado por un domiciliario'
      );
    }
    return {
      estado: 'Pendiente',
      ordenAceptadaAt: null,
      saludoWhatsappAt: null,
      llegadaClienteAt: null,
      ultimoCambioPor: operator?.nombre || '',
      ultimoCambioPorId: operator?.id || ''
    };
  }

  throw new Error(`Transición de estado no permitida (${currentEstado} → ${newStatus})`);
};

export const computeReindexedCourierRouteUpdates = ({
  targetOrderId,
  targetCourierId,
  desiredPosition = null,
  activeOrders = []
} = {}) => {
  if (!targetCourierId) {
    return { finalOrderRoutePos: null, otherOrderUpdates: [] };
  }
  const otherActive = (activeOrders || [])
    .filter(
      (o) =>
        o &&
        o.id !== targetOrderId &&
        isActiveDeliveryOrder(o) &&
        isOrderAssignedToCourier(o, targetCourierId)
    )
    .sort(compareOrdersForDeliveryRoute);

  const maxPos = otherActive.length + 1;
  const parsedDesired = Number(desiredPosition);
  const clampedPos =
    Number.isFinite(parsedDesired) && parsedDesired >= 1
      ? Math.min(maxPos, Math.max(1, Math.round(parsedDesired)))
      : maxPos;

  const finalOrderRoutePos = clampedPos;
  const targetIdx = clampedPos - 1;
  const orderedIds = otherActive.map((o) => o.id);
  orderedIds.splice(targetIdx, 0, targetOrderId);

  const otherOrderUpdates = [];
  orderedIds.forEach((id, idx) => {
    if (id === targetOrderId) return;
    const nextPos = idx + 1;
    const existing = otherActive.find((o) => o.id === id);
    if (!existing || Number(existing.ordenRuta) !== nextPos) {
      otherOrderUpdates.push({ id, ordenRuta: nextPos });
    }
  });

  return { finalOrderRoutePos, otherOrderUpdates };
};

export const computeCompactedCourierRouteUpdates = ({
  courierId,
  excludeOrderId = null,
  activeOrders = []
} = {}) => {
  if (!courierId) return [];
  const remaining = (activeOrders || [])
    .filter(
      (o) =>
        o &&
        o.id !== excludeOrderId &&
        isActiveDeliveryOrder(o) &&
        isOrderAssignedToCourier(o, courierId)
    )
    .sort(compareOrdersForDeliveryRoute);

  const updates = [];
  remaining.forEach((o, idx) => {
    const nextPos = idx + 1;
    if (Number(o.ordenRuta) !== nextPos) {
      updates.push({ id: o.id, ordenRuta: nextPos });
    }
  });
  return updates;
};

export const buildOrderReassignmentPatch = ({
  liveOrder,
  nextCourier = null,
  isDeliveryApp = false,
  deliveryAppPago = 'CLIENTE',
  esDomiExtra = false,
  desiredRoutePosition = null,
  allowDeliveredReassign = false,
  orders = [],
  operator,
  nowIso
}) => {
  if (!liveOrder) throw new Error('El pedido ya no existe');
  const wasDelivered = liveOrder.estado === 'Entregado';
  if (!isActiveDeliveryOrder(liveOrder) && !(allowDeliveredReassign && wasDelivered)) {
    throw new Error('Solo se pueden reasignar pedidos activos (Pendiente o En Ruta)');
  }

  const prevCourierId = liveOrder.domiciliarioId || null;
  const nextCourierId = !isDeliveryApp && nextCourier?.id ? nextCourier.id : null;
  const prevTipo =
    liveOrder.tipoEntrega ||
    (liveOrder.domiciliario === 'Delivery App'
      ? 'DELIVERY_APP'
      : prevCourierId
        ? 'DOMICILIARIO'
        : 'RETIRO_BODEGA');
  const nextTipo = isDeliveryApp
    ? 'DELIVERY_APP'
    : nextCourierId
      ? 'DOMICILIARIO'
      : 'RETIRO_BODEGA';

  const courierChanged = prevCourierId !== nextCourierId;
  const modeChanged = prevTipo !== nextTipo;
  const assignmentChanged = courierChanged || modeChanged;
  const revertedFromDelivered = wasDelivered && (allowDeliveredReassign || assignmentChanged);

  const parsedDesiredPos = Number(desiredRoutePosition);
  const hasDesiredPos = Number.isFinite(parsedDesiredPos) && parsedDesiredPos >= 1;

  const nextOrdenRuta = !nextCourierId
    ? null
    : hasDesiredPos
      ? Math.max(1, Math.round(parsedDesiredPos))
      : assignmentChanged || revertedFromDelivered || !liveOrder.ordenRuta
        ? getNextCourierRoutePosition(nextCourierId, orders, liveOrder.id)
        : liveOrder.ordenRuta;

  const routePositionChanged =
    Boolean(nextCourierId) && Number(liveOrder.ordenRuta || 0) !== Number(nextOrdenRuta || 0);

  const nextEstado =
    assignmentChanged || revertedFromDelivered || !nextCourierId ? 'Pendiente' : liveOrder.estado;

  const patch = {
    tipoEntrega: nextTipo,
    deliveryAppPago: isDeliveryApp ? deliveryAppPago || liveOrder.deliveryAppPago || 'CLIENTE' : null,
    domiciliarioId: nextCourierId,
    domiciliario: isDeliveryApp
      ? 'Delivery App'
      : nextCourier
        ? nextCourier.nombre
        : 'Retiro en Bodega',
    esDomiExtra: Boolean(nextCourierId && esDomiExtra),
    ordenRuta: nextOrdenRuta,
    estado: nextEstado,
    ultimoCambioPor: operator?.nombre || '',
    ultimoCambioPorId: operator?.id || ''
  };

  if (assignmentChanged || revertedFromDelivered) {
    patch.asignadoAt = nowIso;
    patch.ordenRutaActualizadoAt = nowIso;
    patch.ordenAceptadaAt = null;
    patch.saludoWhatsappAt = null;
    patch.llegadaClienteAt = null;
    if (wasDelivered) {
      patch.fechaEntrega = null;
      patch.confirmacionValorCompleto = false;
      patch.valorRecibidoEntrega = 0;
      patch.montoRecibidoEfectivoEntrega = 0;
      patch.montoRecibidoTransferenciaEntrega = 0;
      patch.montoRecibidoDatafonoEntrega = 0;
      patch.medioRecibidoEntrega = null;
      patch.recaudoEfectivoEntrega = 0;
      patch.novedadPendiente = false;
      patch.novedadResumen = '';
    }
  } else if (routePositionChanged) {
    patch.ordenRutaActualizadoAt = nowIso;
  }

  return {
    patch,
    assignmentChanged,
    revertedFromDelivered,
    routePositionChanged,
    courierChanged,
    modeChanged,
    prevTipo,
    nextTipo
  };
};

export const getCourierDeliveryInstruction = (order) => {
  if (!order) {
    return {
      type: 'COBRAR_TOTAL',
      label: 'COBRAR EN ENTREGA',
      amount: 0,
      medioEsperado: 'Efectivo',
      description: ''
    };
  }

  const pending = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
  const paid = Math.max(0, Math.round(Number(order.montoPagado) || 0));
  const totalACobrar = Math.max(0, Math.round(Number(order.totalACobrar ?? order.total) || 0));
  const hasExplicitExpected =
    order.valorEsperadoEntrega !== null &&
    order.valorEsperadoEntrega !== undefined &&
    Number.isFinite(Number(order.valorEsperadoEntrega));
  const explicitExpected = hasExplicitExpected
    ? Math.max(0, Math.round(Number(order.valorEsperadoEntrega)))
    : null;
  const proofUploadedByBodega = Boolean(
    order.tieneSoportePago &&
      (order.soporteCargadoEnBodega === true ||
        order.soportePagoSubidoRol === 'Administrador' ||
        order.soportePagoSubidoRol === 'Despachador' ||
        (order.soporteCargadoEnBodega === undefined &&
          order.soportePagoSubidoRol !== 'Domiciliario' &&
          order.estado !== 'Entregado'))
  );
  const normalizedMedio =
    order.medioEsperadoEntrega && order.medioEsperadoEntrega !== 'Crédito'
      ? order.medioEsperadoEntrega
      : order.tipoPagoDetalle === 'Mixto' || proofUploadedByBodega
        ? 'Efectivo'
        : order.medioPago && order.medioPago !== 'Crédito'
          ? order.medioPago
          : 'Efectivo';

  if (proofUploadedByBodega) {
    if (pending > 0) {
      return {
        type: 'COBRAR_EXCEDENTE',
        label: 'COBRAR EXCEDENTE',
        amount: pending,
        medioEsperado: normalizedMedio,
        description: `Soporte parcial cargado en bodega. Debes cobrar el saldo excedente de ${formatCOP(pending)}.`
      };
    }
    return {
      type: 'SOLO_ENTREGAR',
      label: 'SOLO ENTREGAR',
      amount: 0,
      medioEsperado: 'Transferencia',
      description: 'Soporte de pago cargado en bodega. No debes cobrar dinero al cliente.'
    };
  }

  if (totalACobrar === 0 && pending === 0) {
    return {
      type: 'SOLO_ENTREGAR',
      label: 'SOLO ENTREGAR',
      amount: 0,
      medioEsperado: order.medioPago || 'Efectivo',
      description: 'Pedido cubierto 100% con saldo a favor. No debes cobrar dinero al cliente.'
    };
  }

  if (explicitExpected === 0 && pending === 0 && paid > 0) {
    return {
      type: 'SOLO_ENTREGAR',
      label: 'SOLO ENTREGAR',
      amount: 0,
      medioEsperado: order.medioEsperadoEntrega || order.medioPago || 'Transferencia',
      description: 'Pago ya confirmado en bodega. Solo entregar el pedido al cliente.'
    };
  }

  const isPagoPorConfirmar = Boolean(
    order.pagoPorConfirmar === true ||
      order.medioPago === 'Por Confirmar' ||
      order.medioEsperadoEntrega === 'Por Confirmar'
  );

  if (isPagoPorConfirmar && !proofUploadedByBodega && totalACobrar > 0 && pending === 0 && paid === 0) {
    const amount = explicitExpected !== null ? explicitExpected : totalACobrar;
    return {
      type: 'CONFIRMAR_PAGO',
      label: 'COBRAR · CONFIRMAR PAGO',
      amount,
      medioEsperado: 'Por Confirmar',
      description: `Cobrar ${formatCOP(amount)} y confirmar la forma de pago y valor recibido en el momento de la entrega.`
    };
  }

  if (
    pending > 0 &&
    paid === 0 &&
    (order.medioPago === 'Crédito' || order.tipoPagoDetalle === 'Crédito')
  ) {
    return {
      type: 'CREDITO',
      label: 'SOLO ENTREGAR (A CRÉDITO)',
      amount: 0,
      medioEsperado: 'Crédito',
      description: `Venta a crédito (${formatCOP(pending)} en cartera). No cobrar en la entrega.`
    };
  }

  if (pending > 0 && paid > 0) {
    return {
      type: 'COBRAR_EXCEDENTE',
      label: 'COBRAR EXCEDENTE',
      amount: pending,
      medioEsperado: normalizedMedio,
      description: `Cliente abonó ${formatCOP(paid)}. Cobrar saldo restante de ${formatCOP(pending)} en la entrega.`
    };
  }

  const amount = explicitExpected !== null ? explicitExpected : pending > 0 ? pending : totalACobrar;
  const rawMedio = order.medioEsperadoEntrega || order.medioPago || 'Efectivo';
  const medioEsperado = rawMedio === 'Mixto' ? 'Mixto' : rawMedio;
  return {
    type: 'COBRAR_TOTAL',
    label:
      medioEsperado === 'Transferencia'
        ? 'COBRAR TRANSFERENCIA'
        : medioEsperado === 'Datáfono'
          ? 'COBRAR DATÁFONO'
          : medioEsperado === 'Mixto'
            ? 'COBRAR PAGO MIXTO'
            : 'COBRAR EN ENTREGA',
    amount,
    medioEsperado,
    description:
      medioEsperado === 'Transferencia'
        ? `Cobrar ${formatCOP(amount)} por transferencia y adjuntar foto del soporte.`
        : medioEsperado === 'Datáfono'
          ? `Cobrar ${formatCOP(amount)} con datáfono al entregar.`
          : medioEsperado === 'Mixto'
            ? `Cobrar ${formatCOP(amount)} combinando los medios de pago acordados.`
            : `Cobrar ${formatCOP(amount)} (${medioEsperado}) al entregar.`
  };
};

export const getOrderExpectedDeliveryCollection = (order) => {
  if (!order) return { valorEsperado: 0, medioEsperado: 'Efectivo' };
  const instruction = getCourierDeliveryInstruction(order);
  return {
    valorEsperado: instruction.amount,
    medioEsperado: instruction.medioEsperado
  };
};

export const DELIVERY_PENDING_ALERT_INTERVAL_MINUTES = 15;

export const getDeliveryPendingAlertState = (
  order,
  nowMs = Date.now(),
  intervalMinutes = DELIVERY_PENDING_ALERT_INTERVAL_MINUTES
) => {
  const safeInterval = Math.max(1, Math.round(Number(intervalMinutes) || 15));
  if (!isActiveDeliveryOrder(order)) {
    return {
      active: false,
      assignedAtMs: null,
      elapsedMinutes: 0,
      milestone: 0,
      minutesUntilNext: safeInterval,
      isOverdue: false,
      severity: 'none'
    };
  }

  const refRaw = order.asignadoAt || order.fecha || order.createdAt || null;
  const assignedAtMs = refRaw ? Date.parse(refRaw) : NaN;
  if (!Number.isFinite(assignedAtMs)) {
    return {
      active: true,
      assignedAtMs: null,
      elapsedMinutes: 0,
      milestone: 0,
      minutesUntilNext: safeInterval,
      isOverdue: false,
      severity: 'normal'
    };
  }

  const elapsedMs = Math.max(0, Number(nowMs) - assignedAtMs);
  const elapsedMinutes = Math.floor(elapsedMs / 60000);
  const milestone = Math.floor(elapsedMinutes / safeInterval);
  const remainder = elapsedMinutes % safeInterval;
  const minutesUntilNext = safeInterval - remainder;
  const isOverdue = milestone >= 1;
  const severity = milestone >= 2 ? 'critical' : milestone === 1 ? 'warning' : 'normal';

  return {
    active: true,
    assignedAtMs,
    elapsedMinutes,
    milestone,
    minutesUntilNext,
    isOverdue,
    severity
  };
};

export const collectDueDeliveryPendingAlerts = (
  orders = [],
  {
    nowMs = Date.now(),
    notifiedMap = {},
    intervalMinutes = DELIVERY_PENDING_ALERT_INTERVAL_MINUTES,
    isDom = false,
    operatorId = ''
  } = {}
) => {
  const overdueOrders = [];
  const newlyDueAlerts = [];
  const activeIds = new Set();

  for (const order of orders || []) {
    if (!order || !order.id || !isActiveDeliveryOrder(order)) continue;
    if (isDom && !isOrderAssignedToCourier(order, operatorId)) continue;
    activeIds.add(order.id);

    const state = getDeliveryPendingAlertState(order, nowMs, intervalMinutes);
    if (!state.isOverdue) continue;

    overdueOrders.push({ order, ...state });
    const prevMilestone = Number(notifiedMap?.[order.id] || 0);
    if (state.milestone > prevMilestone) {
      newlyDueAlerts.push({ order, ...state });
    }
  }

  overdueOrders.sort((a, b) => b.elapsedMinutes - a.elapsedMinutes);
  newlyDueAlerts.sort((a, b) => b.elapsedMinutes - a.elapsedMinutes);

  return { overdueOrders, newlyDueAlerts, activeIds };
};

export const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export const sanitizeLocationUrl = (rawUrl) => {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.length > 500 || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
};

export const NAVIGATION_APP_PREF_KEY = 'ferco_preferred_nav_app';

export const isAppleMobileDevice = (
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0
) => {
  const ua = String(userAgent || '');
  const plat = String(platform || '');
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/MacIntel|Macintosh/i.test(plat || ua) && Number(maxTouchPoints) > 1) return true;
  return false;
};

export const getAvailableNavigationApps = (isAppleDevice = false) => {
  const apps = [
    {
      id: 'google_maps',
      label: 'Google Maps',
      description: 'Abrir ruta directa en Google Maps'
    },
    {
      id: 'waze',
      label: 'Waze',
      description: 'Navegar con alertas de tráfico en Waze'
    }
  ];
  if (isAppleDevice) {
    apps.push({
      id: 'apple_maps',
      label: 'Apple Maps',
      description: 'Abrir ruta en Mapas nativo de iPhone'
    });
  }
  return apps;
};

export const getNavigationAppLabel = (appId) => {
  if (appId === 'waze') return 'Waze';
  if (appId === 'apple_maps') return 'Apple Maps';
  return 'Google Maps';
};

export const normalizePreferredNavigationApp = (appId, isAppleDevice = false) => {
  const clean = String(appId || '').trim();
  if (clean === 'google_maps' || clean === 'waze') return clean;
  if (clean === 'apple_maps' && isAppleDevice) return clean;
  return null;
};

const parseLatLngPair = (value) => {
  const match = String(value || '')
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
};

export const buildMapsDirectionsUrl = (ubicacionUrl, direccion) => {
  const cleanUrl = sanitizeLocationUrl(ubicacionUrl);
  if (cleanUrl) return cleanUrl;
  const cleanAddress = String(direccion ?? '').trim();
  if (!cleanAddress || cleanAddress.toLowerCase() === 'retiro en bodega') return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanAddress)}`;
};

const extractDestinationFromMapsUrl = (cleanUrl) => {
  if (!cleanUrl) return null;
  try {
    const parsed = new URL(cleanUrl);
    const paramKeys = ['destination', 'daddr', 'q', 'query', 'll'];
    for (const key of paramKeys) {
      const val = parsed.searchParams.get(key);
      if (val && val.trim()) {
        return val.trim();
      }
    }
    const d3d4Match = cleanUrl.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (d3d4Match) {
      return `${d3d4Match[1]},${d3d4Match[2]}`;
    }
    const atMatch = parsed.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (atMatch) {
      return `${atMatch[1]},${atMatch[2]}`;
    }
    const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/);
    if (placeMatch && placeMatch[1]) {
      return decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    }
  } catch {
    return null;
  }
  return null;
};

export const hasResolvableNavigationDestination = (ubicacionUrl, direccion) => {
  const cleanUrl = sanitizeLocationUrl(ubicacionUrl);
  if (cleanUrl) return true;
  const cleanAddress = String(direccion ?? '').trim();
  return Boolean(cleanAddress && cleanAddress.toLowerCase() !== 'retiro en bodega');
};

export const buildMapsRouteFromOriginUrl = (ubicacionUrl, direccion, originCoords = null) => {
  const cleanUrl = sanitizeLocationUrl(ubicacionUrl);
  const cleanAddress = String(direccion ?? '').trim();
  const validAddress =
    cleanAddress && cleanAddress.toLowerCase() !== 'retiro en bodega' ? cleanAddress : '';

  const hasOrigin =
    originCoords &&
    typeof originCoords.lat === 'number' &&
    Number.isFinite(originCoords.lat) &&
    typeof originCoords.lng === 'number' &&
    Number.isFinite(originCoords.lng);
  const originParam = hasOrigin ? `&origin=${originCoords.lat},${originCoords.lng}` : '';

  const extractedDest = extractDestinationFromMapsUrl(cleanUrl);
  if (extractedDest) {
    return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(extractedDest)}&travelmode=driving`;
  }

  if (cleanUrl) {
    return cleanUrl;
  }

  if (validAddress) {
    return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(validAddress)}&travelmode=driving`;
  }

  return null;
};

export const buildNavigationAppUrl = ({
  appId = 'google_maps',
  ubicacionUrl = '',
  direccion = '',
  originCoords = null
} = {}) => {
  const cleanUrl = sanitizeLocationUrl(ubicacionUrl);
  const cleanAddress = String(direccion ?? '').trim();
  const validAddress =
    cleanAddress && cleanAddress.toLowerCase() !== 'retiro en bodega' ? cleanAddress : '';

  if (appId === 'google_maps') {
    return buildMapsRouteFromOriginUrl(cleanUrl, validAddress, originCoords);
  }

  const extractedDest = extractDestinationFromMapsUrl(cleanUrl);
  const coordsDest = parseLatLngPair(extractedDest);
  const textDest = extractedDest || validAddress;

  const hasOrigin =
    originCoords &&
    typeof originCoords.lat === 'number' &&
    Number.isFinite(originCoords.lat) &&
    typeof originCoords.lng === 'number' &&
    Number.isFinite(originCoords.lng);

  let parsedHostname = '';
  if (cleanUrl) {
    try {
      parsedHostname = new URL(cleanUrl).hostname.toLowerCase();
    } catch {
      parsedHostname = '';
    }
  }

  if (appId === 'waze') {
    if (coordsDest) {
      return `https://waze.com/ul?ll=${coordsDest.lat},${coordsDest.lng}&navigate=yes`;
    }
    if (cleanUrl && parsedHostname.includes('waze.com')) {
      return cleanUrl;
    }
    if (textDest) {
      return `https://waze.com/ul?q=${encodeURIComponent(textDest)}&navigate=yes`;
    }
    return cleanUrl || null;
  }

  if (appId === 'apple_maps') {
    const saddr = hasOrigin ? `saddr=${originCoords.lat},${originCoords.lng}&` : '';
    if (coordsDest) {
      return `https://maps.apple.com/?${saddr}daddr=${coordsDest.lat},${coordsDest.lng}&dirflg=d`;
    }
    if (cleanUrl && parsedHostname.includes('maps.apple.com')) {
      return cleanUrl;
    }
    if (textDest) {
      return `https://maps.apple.com/?${saddr}daddr=${encodeURIComponent(textDest)}&dirflg=d`;
    }
    return cleanUrl || null;
  }

  return buildMapsRouteFromOriginUrl(cleanUrl, validAddress, originCoords);
};

export const isShortenedOpaqueMapUrlWithoutAddress = (ubicacionUrl, direccion) => {
  const cleanUrl = sanitizeLocationUrl(ubicacionUrl);
  if (!cleanUrl) return false;
  const cleanAddress = String(direccion ?? '').trim();
  const validAddress =
    cleanAddress && cleanAddress.toLowerCase() !== 'retiro en bodega' ? cleanAddress : '';
  if (validAddress) return false;
  if (extractDestinationFromMapsUrl(cleanUrl)) return false;
  try {
    const host = new URL(cleanUrl).hostname.toLowerCase();
    return host.includes('goo.gl') || host.includes('google.');
  } catch {
    return false;
  }
};

export const getBogotaDateKey = (date = new Date()) => {
  const parts = datePartsInBogota(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
};

export const getBogotaWeekdayKey = (date = new Date()) => {
  const dateKey = getBogotaDateKey(date);
  const day = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  const map = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  return map[day] || 'lunes';
};

export const addDaysToDateKey = (dateKey, days) => {
  const base = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return dateKey;
  base.setUTCDate(base.getUTCDate() + Number(days || 0));
  return base.toISOString().slice(0, 10);
};

export const getMondayOfWeek = (date = new Date()) => {
  const dateKey = getBogotaDateKey(date);
  const noonUtc = new Date(`${dateKey}T12:00:00Z`);
  const utcDay = noonUtc.getUTCDay();
  const offset = utcDay === 0 ? -6 : 1 - utcDay;
  return addDaysToDateKey(dateKey, offset);
};

export const getScheduleWeekStart = (date = new Date()) => {
  const dateKey = getBogotaDateKey(date);
  const noonUtc = new Date(`${dateKey}T12:00:00Z`);
  const utcDay = noonUtc.getUTCDay();
  const offsetFromWednesday = (utcDay - 3 + 7) % 7;
  return addDaysToDateKey(dateKey, -offsetFromWednesday);
};

export const getDefaultShiftType = (date = new Date()) => {
  const hour = Number(BOGOTA_HOUR_FORMATTER.format(date));
  if (Number.isFinite(hour) && hour >= 0 && hour < 6) {
    return 'MADRUGADA_00_06';
  }
  return 'NOCHE_18_24';
};

export const calculateCourierSettlement = ({ shifts = [], orders = [], courierId }) => {
  const unsettledShifts = shifts.filter(
    (s) =>
      s.domiciliarioId === courierId &&
      s.tipoTurno !== DISPATCHER_SHIFT_TYPE &&
      s.estado !== 'LIQUIDADO' &&
      !s.liquidacionId
  );
  const nocheCount = unsettledShifts.filter((s) => s.tipoTurno === 'NOCHE_18_24').length;
  const madrugadaCount = unsettledShifts.filter((s) => s.tipoTurno === 'MADRUGADA_00_06').length;
  const totalTurnos = unsettledShifts.reduce((sum, s) => sum + (Number(s.valorTurno) || 0), 0);

  const courierUnsettledOrders = orders.filter(
    (o) => o.domiciliarioId === courierId && !o.liquidacionId && o.estado !== 'Anulado'
  );
  const regularOrders = courierUnsettledOrders.filter((o) => o.esDomiExtra !== true);
  const extraOrders = courierUnsettledOrders.filter((o) => o.esDomiExtra === true);

  const excludedRegularOrders = regularOrders.filter((o) => o.domicilioExcluido === true);
  const payableRegularOrders = regularOrders.filter((o) => o.domicilioExcluido !== true);
  const deliveredRegularOrders = payableRegularOrders.filter((o) => o.estado === 'Entregado');
  const pendingRegularOrders = payableRegularOrders.filter(
    (o) => o.estado === 'Pendiente' || o.estado === 'En Ruta'
  );

  const excludedExtraOrders = extraOrders.filter((o) => o.domicilioExcluido === true);
  const payableExtraOrders = extraOrders.filter((o) => o.domicilioExcluido !== true);
  const deliveredExtraOrders = payableExtraOrders.filter((o) => o.estado === 'Entregado');
  const pendingExtraOrders = payableExtraOrders.filter(
    (o) => o.estado === 'Pendiente' || o.estado === 'En Ruta'
  );

  const excludedOrders = [...excludedRegularOrders, ...excludedExtraOrders];
  const payableOrders = [...payableRegularOrders, ...payableExtraOrders];
  const deliveredOrders = [...deliveredRegularOrders, ...deliveredExtraOrders];
  const pendingOrders = [...pendingRegularOrders, ...pendingExtraOrders];

  const totalDomiciliosRegulares = payableRegularOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.domicilioCosto) || 0),
    0
  );
  const totalDomisExtra = payableExtraOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.domicilioCosto) || 0),
    0
  );
  const totalDomicilios = totalDomiciliosRegulares + totalDomisExtra;
  const totalPagarSemana = totalTurnos + totalDomiciliosRegulares;
  const totalPagarDomisExtra = totalDomisExtra;
  const totalPagar = totalPagarSemana + totalPagarDomisExtra;

  const efectivoRecaudadoReferencia = deliveredOrders.reduce(
    (sum, o) => sum + Math.max(0, Number(o.recaudoEfectivoEntrega) || 0),
    0
  );

  return {
    unsettledShifts,
    nocheCount,
    madrugadaCount,
    totalTurnos,
    payableOrders,
    payableRegularOrders,
    payableExtraOrders,
    deliveredOrders,
    deliveredRegularOrders,
    deliveredExtraOrders,
    pendingOrders,
    pendingRegularOrders,
    pendingExtraOrders,
    excludedOrders,
    excludedRegularOrders,
    excludedExtraOrders,
    totalDomicilios,
    totalDomiciliosRegulares,
    totalDomisExtra,
    totalPagarSemana,
    totalPagarDomisExtra,
    totalPagar,
    efectivoRecaudadoReferencia
  };
};

const getBogotaDayStartMs = (dateKey) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return NaN;
  return new Date(`${dateKey}T00:00:00-05:00`).getTime();
};

const getWeekdayKeyForDateKey = (dateKey) => {
  const noonUtc = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(noonUtc.getTime())) return 'lunes';
  const map = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  return map[noonUtc.getUTCDay()] || 'lunes';
};

export const parseScheduleTimeRange = (rawValue) => {
  const raw = String(rawValue ?? '').trim();
  if (!raw || isRestOrEmptyScheduleValue(raw)) return null;
  const match = raw.match(/(\d{1,2}):(\d{2})\s*(?:[-–—]|a)\s*(\d{1,2}):(\d{2})/i);
  if (!match) return null;

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);

  if (
    !Number.isFinite(startH) ||
    !Number.isFinite(startM) ||
    !Number.isFinite(endH) ||
    !Number.isFinite(endM) ||
    startH < 0 ||
    startH > 23 ||
    startM < 0 ||
    startM > 59 ||
    endH < 0 ||
    endH > 24 ||
    endM < 0 ||
    endM > 59 ||
    (endH === 24 && endM > 0)
  ) {
    return null;
  }

  const startMinutes = startH * 60 + startM;
  // Treat e.g. 16:00 - 23:59 as 16:00 - 24:00 (8h) and 14:00 - 17:59 as 14:00 - 18:00 (4h)
  let endMinutes = endM === 59 && startM === 0 ? endH * 60 + 60 : endH * 60 + endM;
  let crossesMidnight = false;
  if (endMinutes <= startMinutes) {
    endMinutes += 1440;
    crossesMidnight = true;
  }
  const durationMinutes = endMinutes - startMinutes;
  if (durationMinutes <= 0) return null;

  return {
    startMinutes,
    endMinutes,
    durationMinutes,
    durationHours: durationMinutes / 60,
    crossesMidnight,
    rawLabel: raw
  };
};

const buildScheduleWindow = (dateKey, parsed) => {
  const dayStartMs = getBogotaDayStartMs(dateKey);
  if (!parsed || !Number.isFinite(dayStartMs)) {
    return { windowStartMs: null, windowEndMs: null };
  }
  return {
    windowStartMs: dayStartMs + parsed.startMinutes * 60000,
    windowEndMs: dayStartMs + parsed.endMinutes * 60000
  };
};

const lookupScheduleCell = (schedules, uid, dateKey) => {
  const noonDate = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(noonDate.getTime())) {
    return { weekStart: '', weekdayKey: '', fechaClave: dateKey, rawValue: '', parsed: null };
  }
  const weekStart = getScheduleWeekStart(noonDate);
  const weekdayKey = getWeekdayKeyForDateKey(dateKey);
  const doc = (Array.isArray(schedules) ? schedules : []).find(
    (s) => s?.uid === uid && s?.weekStart === weekStart
  );
  const rawValue = String(doc?.dias?.[weekdayKey] ?? '').trim();
  const parsed = parseScheduleTimeRange(rawValue);
  return {
    weekStart,
    weekdayKey,
    fechaClave: dateKey,
    rawValue,
    parsed,
    ...buildScheduleWindow(dateKey, parsed)
  };
};

export const findScheduledShiftForDate = ({ schedules = [], uid, fechaClave, inicioAt } = {}) => {
  const resolvedDateKey =
    fechaClave && /^\d{4}-\d{2}-\d{2}$/.test(String(fechaClave))
      ? String(fechaClave)
      : inicioAt
        ? getBogotaDateKey(new Date(inicioAt))
        : getBogotaDateKey(new Date());

  const inicioMs = inicioAt ? new Date(inicioAt).getTime() : NaN;

  // Check if an early-morning clock-in actually belongs to the previous day's overnight shift
  if (Number.isFinite(inicioMs)) {
    const prevDateKey = addDaysToDateKey(resolvedDateKey, -1);
    const prevCell = lookupScheduleCell(schedules, uid, prevDateKey);
    if (
      prevCell.parsed?.crossesMidnight &&
      Number.isFinite(prevCell.windowStartMs) &&
      Number.isFinite(prevCell.windowEndMs) &&
      inicioMs >= prevCell.windowStartMs &&
      inicioMs < prevCell.windowEndMs
    ) {
      return prevCell;
    }
  }

  return lookupScheduleCell(schedules, uid, resolvedDateKey);
};

export const evaluateDispatcherShift = ({
  shift,
  schedules = [],
  hourlyRate = DEFAULT_DISPATCHER_HOURLY_RATE,
  nowDate = new Date()
} = {}) => {
  const safeShift = shift || {};
  const effectiveRate =
    Number(safeShift.tarifaHora) > 0
      ? Number(safeShift.tarifaHora)
      : Number(hourlyRate) >= 0 && Number.isFinite(Number(hourlyRate))
        ? Number(hourlyRate)
        : DEFAULT_DISPATCHER_HOURLY_RATE;

  const inicioMs = safeShift.inicioAt ? new Date(safeShift.inicioAt).getTime() : NaN;
  const isActive = safeShift.estado === 'ACTIVO' || !safeShift.finAt;
  const finMs = isActive
    ? nowDate instanceof Date
      ? nowDate.getTime()
      : Date.now()
    : new Date(safeShift.finAt).getTime();

  const workedMs =
    Number.isFinite(inicioMs) && Number.isFinite(finMs) && finMs > inicioMs ? finMs - inicioMs : 0;
  const horasTrabajadas = workedMs / 3600000;

  let scheduleMatch = findScheduledShiftForDate({
    schedules,
    uid: safeShift.domiciliarioId,
    fechaClave: safeShift.fechaClave,
    inicioAt: safeShift.inicioAt
  });

  // Fallback to horarioProgramado captured on the shift if Malla cell is missing
  if (!scheduleMatch.parsed && safeShift.horarioProgramado) {
    const fallbackParsed = parseScheduleTimeRange(safeShift.horarioProgramado);
    if (fallbackParsed) {
      const dateKey =
        safeShift.fechaClave ||
        (safeShift.inicioAt ? getBogotaDateKey(new Date(safeShift.inicioAt)) : getBogotaDateKey(nowDate));
      scheduleMatch = {
        ...scheduleMatch,
        fechaClave: dateKey,
        rawValue: String(safeShift.horarioProgramado).trim(),
        parsed: fallbackParsed,
        ...buildScheduleWindow(dateKey, fallbackParsed)
      };
    }
  }

  const hasSchedule = Boolean(
    scheduleMatch.parsed &&
      Number.isFinite(scheduleMatch.windowStartMs) &&
      Number.isFinite(scheduleMatch.windowEndMs)
  );

  let horasProgramadas = 0;
  let horasPagables = 0;
  let minutosTarde = 0;
  let minutosSalidaAnticipada = 0;
  let minutosFueraHorario = 0;
  let cumplimiento = 'SIN_MALLA';

  if (hasSchedule) {
    horasProgramadas = scheduleMatch.parsed.durationHours;
    const overlapStart = Math.max(inicioMs, scheduleMatch.windowStartMs);
    const overlapEnd = Math.min(finMs, scheduleMatch.windowEndMs);
    const payableMs =
      Number.isFinite(overlapStart) && Number.isFinite(overlapEnd) && overlapEnd > overlapStart
        ? overlapEnd - overlapStart
        : 0;

    horasPagables = payableMs / 3600000;
    minutosTarde =
      Number.isFinite(inicioMs) && inicioMs > scheduleMatch.windowStartMs
        ? Math.round((inicioMs - scheduleMatch.windowStartMs) / 60000)
        : 0;
    minutosSalidaAnticipada =
      !isActive && Number.isFinite(finMs) && finMs < scheduleMatch.windowEndMs
        ? Math.round((scheduleMatch.windowEndMs - finMs) / 60000)
        : 0;
    minutosFueraHorario = Math.max(0, Math.round((workedMs - payableMs) / 60000));

    if (isActive) {
      cumplimiento = 'EN_CURSO';
    } else if (minutosTarde <= 1 && minutosSalidaAnticipada <= 1 && horasPagables >= horasProgramadas - 1 / 60) {
      cumplimiento = 'CUMPLIDO';
      // Snap to exact scheduled duration within 1-minute grace tolerance
      horasPagables = horasProgramadas;
    } else {
      cumplimiento = 'INCOMPLETO';
    }
  } else if (isActive) {
    cumplimiento = 'SIN_MALLA';
  }

  const valorCalculado = Math.round(horasPagables * effectiveRate);

  return {
    shift: safeShift,
    isActive,
    tarifaHora: effectiveRate,
    horarioProgramado: scheduleMatch.rawValue || '',
    fechaClave: scheduleMatch.fechaClave || safeShift.fechaClave || '',
    windowStartMs: scheduleMatch.windowStartMs ?? null,
    windowEndMs: scheduleMatch.windowEndMs ?? null,
    horasTrabajadas: Math.round(horasTrabajadas * 100) / 100,
    horasProgramadas: Math.round(horasProgramadas * 100) / 100,
    horasPagables: Math.round(horasPagables * 100) / 100,
    minutosTarde,
    minutosSalidaAnticipada,
    minutosFueraHorario,
    cumplimiento,
    valorCalculado
  };
};

export const calculateDispatcherSettlement = ({
  shifts = [],
  schedules = [],
  dispatcherId,
  hourlyRate = DEFAULT_DISPATCHER_HOURLY_RATE,
  nowDate = new Date()
} = {}) => {
  const unsettledShifts = (Array.isArray(shifts) ? shifts : [])
    .filter(
      (s) =>
        s.domiciliarioId === dispatcherId &&
        s.tipoTurno === DISPATCHER_SHIFT_TYPE &&
        s.estado !== 'LIQUIDADO' &&
        !s.liquidacionId
    )
    .sort((a, b) => new Date(b.inicioAt || 0) - new Date(a.inicioAt || 0));

  const evaluatedShifts = unsettledShifts.map((shift) =>
    evaluateDispatcherShift({ shift, schedules, hourlyRate, nowDate })
  );

  const activeShifts = evaluatedShifts.filter((item) => item.isActive);
  const settleableShifts = evaluatedShifts.filter((item) => !item.isActive);

  const totalHorasTrabajadas =
    Math.round(settleableShifts.reduce((sum, item) => sum + item.horasTrabajadas, 0) * 100) / 100;
  const totalHorasProgramadas =
    Math.round(settleableShifts.reduce((sum, item) => sum + item.horasProgramadas, 0) * 100) / 100;
  const totalHorasPagables =
    Math.round(settleableShifts.reduce((sum, item) => sum + item.horasPagables, 0) * 100) / 100;
  const totalPagar = settleableShifts.reduce((sum, item) => sum + item.valorCalculado, 0);

  const cumplidosCount = settleableShifts.filter((item) => item.cumplimiento === 'CUMPLIDO').length;
  const incompletosCount = settleableShifts.filter((item) => item.cumplimiento === 'INCOMPLETO').length;
  const sinMallaCount = settleableShifts.filter((item) => item.cumplimiento === 'SIN_MALLA').length;

  return {
    unsettledShifts,
    evaluatedShifts,
    activeShifts,
    settleableShifts,
    totalHorasTrabajadas,
    totalHorasProgramadas,
    totalHorasPagables,
    totalPagar,
    cumplidosCount,
    incompletosCount,
    sinMallaCount,
    enCursoCount: activeShifts.length
  };
};

export const buildWhatsAppReceiptText = (order, config = {}) => {
  if (!order) return '';
  const bodega = config.nombreBodega || 'FERCO FARMA';
  const lines = [
    `*${bodega}*`,
    `Comprobante: ${order.consecutivo || '-'}`,
    `Fecha: ${formatDateTime(order.fecha)}`,
    `Cliente: ${order.clienteNombre || 'Cliente Mostrador'}`
  ];
  if (order.clienteDireccion) lines.push(`Dirección: ${order.clienteDireccion}`);
  if (order.tipoEntrega === 'DELIVERY_APP') {
    lines.push(
      `Entrega: Delivery App (${order.deliveryAppPago === 'DESPACHO' ? 'Pagado desde despacho' : 'Pagado por el cliente'})`
    );
  }
  lines.push('', '*Detalle:*');
  for (const item of order.items || []) {
    const lineTotal = (Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0);
    lines.push(`• ${item.cantidad}x ${item.nombre}: ${formatCOP(lineTotal)}`);
  }
  lines.push('');
  lines.push(`Subtotal: ${formatCOP(order.subtotal)}`);
  if (Number(order.descuentoTarifa) > 0) {
    lines.push(`Tarifa Especial: -${formatCOP(order.descuentoTarifa)}`);
  }
  if (Number(order.descuentoUnico) > 0) {
    lines.push(`Descuento: -${formatCOP(order.descuentoUnico)}`);
  }
  if (Number(order.domicilioCosto) > 0) {
    lines.push(`Domicilio: ${formatCOP(order.domicilioCosto)}`);
  }
  if (Number(order.saldoAFavorAplicado) > 0) {
    lines.push(`Total Compra: ${formatCOP(order.total)}`);
    lines.push(`Saldo a Favor Aplicado: -${formatCOP(order.saldoAFavorAplicado)}`);
    lines.push(
      `*TOTAL A COBRAR: ${formatCOP(order.totalACobrar ?? Math.max(0, (Number(order.total) || 0) - (Number(order.saldoAFavorAplicado) || 0)))}*`
    );
  } else {
    lines.push(`*TOTAL: ${formatCOP(order.total)}*`);
  }
  lines.push(`Pagado: ${formatCOP(order.montoPagado)} (${order.medioPago || 'Efectivo'})`);
  const paymentBreakdown = getOrderPaymentBreakdown(order);
  if (paymentBreakdown.hasSplit) {
    if (paymentBreakdown.efectivo > 0) {
      lines.push(`  • Efectivo: ${formatCOP(paymentBreakdown.efectivo)}`);
    }
    if (paymentBreakdown.transferencia > 0) {
      lines.push(`  • Transferencia: ${formatCOP(paymentBreakdown.transferencia)}`);
    }
    if (paymentBreakdown.datafono > 0) {
      lines.push(`  • Datáfono: ${formatCOP(paymentBreakdown.datafono)}`);
    }
  }
  if (Number(order.saldoPendiente) > 0) {
    lines.push(`Saldo Pendiente (Crédito): ${formatCOP(order.saldoPendiente)}`);
  }
  if (order.observaciones) {
    lines.push(`Observaciones: ${order.observaciones}`);
  }
  return lines.join('\n');
};

export const normalizeWhatsAppPhone = (phone) => {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 9) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && (digits.startsWith('3') || digits.startsWith('60'))) {
    digits = `57${digits}`;
  }
  if (digits.length < 7 || digits.length > 15) return '';
  return digits;
};

export const buildClientWhatsAppChatUrl = (phone, text = '') => {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  const trimmedText = String(text ?? '').trim();
  return trimmedText
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(trimmedText)}`
    : `https://wa.me/${normalized}`;
};

export const buildWhatsAppUrl = (phone, text) => {
  const normalized = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(text || '');
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
};

const normalizeHeaderKey = (key) =>
  String(key ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const normalizeRowMap = (rawRow) => {
  const mapped = {};
  for (const [k, v] of Object.entries(rawRow || {})) {
    const nk = normalizeHeaderKey(k);
    if (nk) mapped[nk] = typeof v === 'string' ? v.trim() : v;
  }
  return mapped;
};

const pickField = (row, aliases) => {
  for (const alias of aliases) {
    if (alias in row && row[alias] !== undefined && row[alias] !== null && row[alias] !== '') {
      return row[alias];
    }
  }
  return '';
};

const normalizeTextKey = (value) =>
  String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-CO');

const parseOptionalQuantity = (raw, fallback = null) => {
  if (raw === '' || raw === null || raw === undefined) return fallback;
  const num = Number(String(raw).trim().replace(/,/g, '.'));
  if (!Number.isFinite(num) || num < 0) return NaN;
  return roundQuantity(num);
};

const parseOptionalMoney = (raw, fallback = null) => {
  if (raw === '' || raw === null || raw === undefined) return fallback;
  const num = Number(String(raw).replace(/,/g, '.'));
  if (!Number.isFinite(num) || num < 0) return NaN;
  return Math.round(num);
};

export const validateBulkImportRows = (
  type,
  rawRows = [],
  {
    existingProducts = [],
    existingClients = [],
    existingSuppliers = [],
    isAdmin = false,
    stockMode = 'replace',
    reconcileNegativeStock = true
  } = {}
) => {
  const toCreate = [];
  const toUpdate = [];
  const errors = [];
  let unchangedCount = 0;
  const negativeStockItems = [];
  const updatedProductIds = new Set();

  if (type === 'suppliers' && !isAdmin) {
    return {
      toCreate,
      toUpdate,
      unchangedCount,
      errors: [{ rowNumber: 0, message: 'Solo el Administrador puede importar proveedores.' }],
      negativeStockReconciliation: {
        items: [],
        totals: {
          productsCount: 0,
          totalPreviousNetStock: 0,
          totalPreviousPending: 0,
          totalUploadedStock: 0,
          totalDeductedUnits: 0,
          totalFinalStock: 0,
          totalRemainingPending: 0,
          totalFinalNetStock: 0
        },
        unmatchedNegativeCount: 0,
        unmatchedNegativeUnits: 0
      }
    };
  }

  const productBySku = new Map();
  const productByName = new Map();
  for (const p of existingProducts) {
    if (p.sku) productBySku.set(normalizeTextKey(p.sku), p);
    if (p.nombre) productByName.set(normalizeTextKey(p.nombre), p);
  }

  const clientByName = new Map(
    existingClients.filter((c) => c.nombre).map((c) => [normalizeTextKey(c.nombre), c])
  );
  const supplierByName = new Map(
    existingSuppliers.filter((s) => s.nombre).map((s) => [normalizeTextKey(s.nombre), s])
  );

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const row = normalizeRowMap(rawRow);
    if (Object.values(row).every((val) => val === '' || val === null || val === undefined)) {
      return;
    }

    if (type === 'products') {
      const sku = String(pickField(row, ['sku', 'codigo', 'cod'])).trim();
      const nombre = String(pickField(row, ['nombre', 'producto', 'descripcion'])).trim();
      if (!nombre) {
        errors.push({ rowNumber, message: 'Falta el nombre del producto.' });
        return;
      }

      const rawCosto = pickField(row, ['costo', 'costocompra', 'costounitario']);
      const rawPrecio = pickField(row, ['precio', 'precioventa', 'preciounitario', 'valor']);
      const rawStock = pickField(row, ['stock', 'existencias', 'cantidad']);
      const rawMinStock = pickField(row, ['minstock', 'stockminimo', 'minimo']);

      const existing =
        (sku ? productBySku.get(normalizeTextKey(sku)) : null) ||
        productByName.get(normalizeTextKey(nombre)) ||
        null;

      if (existing) {
        if (!isAdmin) {
          errors.push({
            rowNumber,
            message: `Solo el Administrador puede actualizar el producto existente "${existing.nombre}".`
          });
          return;
        }
        const costo = parseOptionalMoney(rawCosto, Number(existing.costo) || 0);
        const precio = parseOptionalMoney(rawPrecio, Number(existing.precio) || 0);
        const stockInput = parseOptionalQuantity(
          rawStock,
          stockMode === 'add' ? 0 : roundQuantity(existing.stock)
        );
        const minStock = parseOptionalQuantity(rawMinStock, roundQuantity(existing.minStock ?? 5));

        if ([costo, precio, stockInput, minStock].some(Number.isNaN)) {
          errors.push({
            rowNumber,
            message: `Valores numéricos inválidos para "${nombre}" (costo, precio, stock o minStock).`
          });
          return;
        }

        const currentStock = roundQuantity(existing.stock);
        const currentPending = roundQuantity(existing.unidadesPendientesIngreso || 0);
        const previousNetStock = roundQuantity(currentStock - currentPending);
        const replenish =
          stockMode === 'add'
            ? computeStockReplenishment({
                liveStock: currentStock,
                livePending: currentPending,
                addedQty: stockInput,
                coverPendingFirst: reconcileNegativeStock
              })
            : reconcileNegativeStock && currentPending > 0
              ? computeStockReplenishment({
                  liveStock: 0,
                  livePending: currentPending,
                  addedQty: stockInput,
                  coverPendingFirst: true
                })
              : {
                  nextStock: stockInput,
                  nextPending: currentPending,
                  pendingCovered: 0,
                  stockAdded: roundQuantity(stockInput - currentStock)
                };

        const finalNetStock = roundQuantity(replenish.nextStock - replenish.nextPending);
        if (existing.id) updatedProductIds.add(existing.id);

        if (currentPending > 0 || previousNetStock < 0) {
          negativeStockItems.push({
            id: existing.id,
            sku: sku || existing.sku || '',
            nombre,
            previousStock: currentStock,
            previousPending: currentPending,
            previousNetStock,
            uploadedStock: stockInput,
            deductedUnits: replenish.pendingCovered,
            finalStock: replenish.nextStock,
            finalPending: replenish.nextPending,
            finalNetStock
          });
        }

        const nextPayload = {
          sku: sku || existing.sku || '',
          nombre,
          costo,
          precio,
          stock: replenish.nextStock,
          unidadesPendientesIngreso: replenish.nextPending,
          minStock,
          activo: existing.activo !== false
        };

        const isUnchangedProduct =
          String(existing.sku || '') === nextPayload.sku &&
          String(existing.nombre || '') === nextPayload.nombre &&
          (Number(existing.costo) || 0) === nextPayload.costo &&
          (Number(existing.precio) || 0) === nextPayload.precio &&
          currentStock === nextPayload.stock &&
          currentPending === nextPayload.unidadesPendientesIngreso &&
          roundQuantity(existing.minStock ?? 5) === nextPayload.minStock &&
          (existing.activo !== false) === nextPayload.activo;

        if (isUnchangedProduct) {
          unchangedCount += 1;
          return;
        }

        toUpdate.push({
          id: existing.id,
          currentStock,
          currentPending,
          previousNetStock,
          uploadedStock: stockInput,
          pendingCovered: replenish.pendingCovered,
          finalNetStock,
          payload: nextPayload
        });
      } else {
        const costo = isAdmin ? parseOptionalMoney(rawCosto, 0) : 0;
        const precio = parseOptionalMoney(rawPrecio, 0);
        const stock = parseOptionalQuantity(rawStock, 0);
        const minStock = parseOptionalQuantity(rawMinStock, 5);

        if ([costo, precio, stock, minStock].some(Number.isNaN)) {
          errors.push({
            rowNumber,
            message: `Valores numéricos inválidos para el nuevo producto "${nombre}".`
          });
          return;
        }

        const newRecord = {
          sku,
          nombre,
          costo,
          precio,
          stock,
          minStock,
          activo: true
        };
        toCreate.push(newRecord);
        if (sku) productBySku.set(normalizeTextKey(sku), newRecord);
        productByName.set(normalizeTextKey(nombre), newRecord);
      }
      return;
    }

    if (type === 'clients') {
      const nombre = String(pickField(row, ['nombre', 'cliente', 'razonsocial'])).trim();
      if (!nombre) {
        errors.push({ rowNumber, message: 'Falta el nombre del cliente.' });
        return;
      }

      const telefono = String(pickField(row, ['telefono', 'celular', 'tel'])).trim();
      const direccion = String(pickField(row, ['direccion', 'dir'])).trim();
      const rawUrl = String(pickField(row, ['ubicacionurl', 'ubicacion', 'url', 'maps', 'link'])).trim();
      const cleanUrl = sanitizeLocationUrl(rawUrl);
      if (cleanUrl === null) {
        errors.push({
          rowNumber,
          message: `URL de ubicación inválida para "${nombre}" (debe iniciar con http:// o https://).`
        });
        return;
      }

      const rawTarifa = normalizeTextKey(pickField(row, ['tarifatipo', 'tarifa', 'tipotarifa']));
      const tarifaTipo = rawTarifa === 'especial' ? 'Especial' : 'Estándar';
      const rawDescuento = pickField(row, ['descuentofijo', 'descuento', 'pctdescuento']);
      const descuentoParsed =
        tarifaTipo === 'Especial' ? parseOptionalMoney(rawDescuento, 0) : 0;
      if (Number.isNaN(descuentoParsed) || descuentoParsed > 100) {
        errors.push({
          rowNumber,
          message: `Descuento fijo inválido (0-100) para "${nombre}".`
        });
        return;
      }

      const rawLimite = pickField(row, ['limitecredito', 'cupo', 'credito']);
      const limiteCredito = parseOptionalMoney(rawLimite, 500000);
      if (Number.isNaN(limiteCredito)) {
        errors.push({
          rowNumber,
          message: `Límite de crédito inválido para "${nombre}".`
        });
        return;
      }

      const existing = clientByName.get(normalizeTextKey(nombre)) || null;
      if (existing) {
        if (!isAdmin) {
          errors.push({
            rowNumber,
            message: `Solo el Administrador puede actualizar el cliente existente "${existing.nombre}".`
          });
          return;
        }
        const nextClientPayload = {
          nombre,
          telefono: telefono || existing.telefono || '',
          direccion: direccion || existing.direccion || '',
          ubicacionUrl: cleanUrl || existing.ubicacionUrl || '',
          tarifaTipo,
          descuentoFijo: descuentoParsed,
          limiteCredito
        };
        const isUnchangedClient =
          String(existing.nombre || '') === nextClientPayload.nombre &&
          String(existing.telefono || '') === nextClientPayload.telefono &&
          String(existing.direccion || '') === nextClientPayload.direccion &&
          String(existing.ubicacionUrl || '') === nextClientPayload.ubicacionUrl &&
          String(existing.tarifaTipo || 'Estándar') === nextClientPayload.tarifaTipo &&
          (Number(existing.descuentoFijo) || 0) === nextClientPayload.descuentoFijo &&
          (Number(existing.limiteCredito) || 0) === nextClientPayload.limiteCredito;
        if (isUnchangedClient) {
          unchangedCount += 1;
          return;
        }
        toUpdate.push({
          id: existing.id,
          payload: nextClientPayload
        });
      } else {
        const newClient = {
          nombre,
          telefono,
          direccion,
          ubicacionUrl: cleanUrl,
          tarifaTipo,
          descuentoFijo: descuentoParsed,
          limiteCredito,
          saldoCxC: 0,
          saldoAFavor: 0
        };
        toCreate.push(newClient);
        clientByName.set(normalizeTextKey(nombre), newClient);
      }
      return;
    }

    if (type === 'suppliers') {
      const nombre = String(pickField(row, ['nombre', 'proveedor', 'empresa'])).trim();
      if (!nombre) {
        errors.push({ rowNumber, message: 'Falta el nombre del proveedor.' });
        return;
      }
      const contacto = String(pickField(row, ['contacto', 'asesor', 'persona'])).trim();
      const telefono = String(pickField(row, ['telefono', 'celular', 'tel'])).trim();

      const existing = supplierByName.get(normalizeTextKey(nombre)) || null;
      if (existing) {
        const nextSupplierPayload = {
          nombre,
          contacto: contacto || existing.contacto || '',
          telefono: telefono || existing.telefono || ''
        };
        const isUnchangedSupplier =
          String(existing.nombre || '') === nextSupplierPayload.nombre &&
          String(existing.contacto || '') === nextSupplierPayload.contacto &&
          String(existing.telefono || '') === nextSupplierPayload.telefono;
        if (isUnchangedSupplier) {
          unchangedCount += 1;
          return;
        }
        toUpdate.push({
          id: existing.id,
          payload: nextSupplierPayload
        });
      } else {
        const newSupplier = { nombre, contacto, telefono, saldoCxP: 0 };
        toCreate.push(newSupplier);
        supplierByName.set(normalizeTextKey(nombre), newSupplier);
      }
    }
  });

  let unmatchedNegativeCount = 0;
  let unmatchedNegativeUnits = 0;
  if (type === 'products') {
    for (const p of existingProducts) {
      if (!p?.id || updatedProductIds.has(p.id)) continue;
      const pend = roundQuantity(Math.max(0, Number(p.unidadesPendientesIngreso) || 0));
      if (pend > 0) {
        unmatchedNegativeCount += 1;
        unmatchedNegativeUnits = roundQuantity(unmatchedNegativeUnits + pend);
      }
    }
  }

  const negTotals = negativeStockItems.reduce(
    (acc, item) => ({
      productsCount: acc.productsCount + 1,
      totalPreviousNetStock: roundQuantity(acc.totalPreviousNetStock + item.previousNetStock),
      totalPreviousPending: roundQuantity(acc.totalPreviousPending + item.previousPending),
      totalUploadedStock: roundQuantity(acc.totalUploadedStock + item.uploadedStock),
      totalDeductedUnits: roundQuantity(acc.totalDeductedUnits + item.deductedUnits),
      totalFinalStock: roundQuantity(acc.totalFinalStock + item.finalStock),
      totalRemainingPending: roundQuantity(acc.totalRemainingPending + item.finalPending),
      totalFinalNetStock: roundQuantity(acc.totalFinalNetStock + item.finalNetStock)
    }),
    {
      productsCount: 0,
      totalPreviousNetStock: 0,
      totalPreviousPending: 0,
      totalUploadedStock: 0,
      totalDeductedUnits: 0,
      totalFinalStock: 0,
      totalRemainingPending: 0,
      totalFinalNetStock: 0
    }
  );

  return {
    toCreate,
    toUpdate,
    unchangedCount,
    errors,
    negativeStockReconciliation: {
      items: negativeStockItems,
      totals: negTotals,
      unmatchedNegativeCount,
      unmatchedNegativeUnits
    }
  };
};

const DAY_HEADER_ALIASES = {
  miercoles: ['miercoles', 'mie'],
  jueves: ['jueves', 'jue'],
  viernes: ['viernes', 'vie'],
  sabado: ['sabado', 'sab'],
  domingo: ['domingo', 'dom'],
  lunes: ['lunes', 'lunesfestivo', 'lun', 'lunfestivo'],
  martes: ['martes', 'mar']
};

const SPANISH_MONTHS_UPPER = [
  'ENE',
  'FEB',
  'MAR',
  'ABR',
  'MAY',
  'JUN',
  'JUL',
  'AGO',
  'SEP',
  'OCT',
  'NOV',
  'DIC'
];

const SPANISH_MONTHS_TITLE = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic'
];

const SPANISH_MONTH_TO_INDEX = {
  ENE: 1,
  ENERO: 1,
  FEB: 2,
  FEBRERO: 2,
  MAR: 3,
  MARZO: 3,
  ABR: 4,
  ABRIL: 4,
  MAY: 5,
  MAYO: 5,
  JUN: 6,
  JUNIO: 6,
  JUL: 7,
  JULIO: 7,
  AGO: 8,
  AGOSTO: 8,
  SEP: 9,
  SEPT: 9,
  SEPTIEMBRE: 9,
  SETIEMBRE: 9,
  OCT: 10,
  OCTUBRE: 10,
  NOV: 11,
  NOVIEMBRE: 11,
  DIC: 12,
  DICIEMBRE: 12
};

const pad2 = (n) => String(n).padStart(2, '0');

export const formatScheduleHeaderDate = (dateKey) => {
  const [, month, day] = String(dateKey || '').split('-');
  return day && month ? `${day}/${month}` : String(dateKey || '');
};

export const formatScheduleWeekBanner = (weekIndex, weekStart) => {
  const weekEnd = addDaysToDateKey(weekStart, 6);
  const [y1, m1, d1] = String(weekStart || '').split('-').map(Number);
  const [y2, m2, d2] = String(weekEnd || '').split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) {
    return `SEMANA ${weekIndex} · ${weekStart}`;
  }
  const mon1 = SPANISH_MONTHS_UPPER[m1 - 1] || '';
  const mon2 = SPANISH_MONTHS_UPPER[m2 - 1] || '';
  return `SEMANA ${weekIndex} · ${pad2(d1)} ${mon1} ${y1} — ${pad2(d2)} ${mon2} ${y2}`;
};

export const formatScheduleWeekOptionLabel = (weekStart) => {
  const weekEnd = addDaysToDateKey(weekStart, 6);
  const [y1, m1, d1] = String(weekStart || '').split('-').map(Number);
  const [y2, m2, d2] = String(weekEnd || '').split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) {
    return String(weekStart || '');
  }
  const mon1 = SPANISH_MONTHS_TITLE[m1 - 1] || '';
  const mon2 = SPANISH_MONTHS_TITLE[m2 - 1] || '';
  if (y1 !== y2) {
    return `${pad2(d1)} ${mon1} ${y1} – ${pad2(d2)} ${mon2} ${y2}`;
  }
  return `${pad2(d1)} ${mon1} – ${pad2(d2)} ${mon2} ${y2}`;
};

export const isRestOrEmptyScheduleValue = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  if (/^[-–—]+$/.test(raw)) return true;
  const normalized = normalizeHeaderKey(raw);
  return (
    normalized === 'dayoff' ||
    normalized === 'descanso' ||
    normalized === 'libre' ||
    normalized === 'off' ||
    normalized === 'sinturno' ||
    normalized === 'na'
  );
};

const cleanImportedScheduleCell = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw || /^[-–—]+$/.test(raw)) return '';
  return raw;
};

const parseBannerDateToken = (dayStr, monthStr, yearStr) => {
  const day = Number(dayStr);
  const year = Number(yearStr);
  const monthKey = String(monthStr || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  const month = SPANISH_MONTH_TO_INDEX[monthKey];
  if (!day || !month || !year || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
};

export const parseScheduleWeekBanner = (cellValue) => {
  const text = String(cellValue ?? '').trim();
  if (!text) return null;
  const match = text.match(
    /(?:SEMANA\s*(\d+)\s*[·•:\-|]?\s*)?(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóú]+)\s+(\d{4})\s*[—–\-]+\s*(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóú]+)\s+(\d{4})/i
  );
  if (!match) return null;
  const weekStart = parseBannerDateToken(match[2], match[3], match[4]);
  const weekEnd = parseBannerDateToken(match[5], match[6], match[7]);
  if (!weekStart) return null;
  return {
    weekNumber: match[1] ? Number(match[1]) : null,
    weekStart,
    weekEnd: weekEnd || addDaysToDateKey(weekStart, 6)
  };
};

const detectDayKeyFromHeader = (headerText) => {
  const raw = String(headerText ?? '').trim();
  if (!raw) return null;
  // Strip trailing DD/MM or DD/MM/YYYY date line if present
  const withoutDates = raw.replace(/\d{1,2}\s*[/.\-]\s*\d{1,2}(?:\s*[/.\-]\s*\d{2,4})?/g, '');
  const key = normalizeHeaderKey(withoutDates);
  for (const [dayKey, aliases] of Object.entries(DAY_HEADER_ALIASES)) {
    if (aliases.includes(key)) {
      const dateMatch = raw.match(/(\d{1,2})\s*[/.\-]\s*(\d{1,2})(?:\s*[/.\-]\s*(\d{2,4}))?/);
      return {
        dayKey,
        dateHint: dateMatch
          ? {
              day: Number(dateMatch[1]),
              month: Number(dateMatch[2]),
              year: dateMatch[3]
                ? Number(dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3])
                : null
            }
          : null
      };
    }
  }
  return null;
};

const parseScheduleHeaderRow = (cells = []) => {
  const colMap = {
    uid: -1,
    usuario: -1,
    rol: -1,
    notas: -1,
    days: {},
    miercolesHint: null
  };

  cells.forEach((cell, idx) => {
    const raw = String(cell ?? '').trim();
    if (!raw) return;
    const norm = normalizeHeaderKey(raw);
    if (norm === 'uid' || norm === 'id') {
      if (colMap.uid === -1) colMap.uid = idx;
      return;
    }
    if (['usuario', 'nombre', 'empleado', 'colaborador'].includes(norm)) {
      if (colMap.usuario === -1) colMap.usuario = idx;
      return;
    }
    if (norm === 'rol' || norm === 'cargo') {
      if (colMap.rol === -1) colMap.rol = idx;
      return;
    }
    if (['notas', 'nota', 'observaciones', 'observacion'].includes(norm)) {
      if (colMap.notas === -1) colMap.notas = idx;
      return;
    }
    const dayInfo = detectDayKeyFromHeader(raw);
    if (dayInfo) {
      colMap.days[dayInfo.dayKey] = idx;
      if (dayInfo.dayKey === 'miercoles' && dayInfo.dateHint) {
        colMap.miercolesHint = dayInfo.dateHint;
      }
    }
  });

  const hasStaffCol = colMap.uid !== -1 || colMap.usuario !== -1;
  const dayCount = Object.keys(colMap.days).length;
  return hasStaffCol && dayCount >= 3 ? colMap : null;
};

const resolveDateFromDayMonthHint = (hint, anchorDateKey) => {
  if (!hint || !hint.day || !hint.month) return null;
  if (hint.year) {
    return `${hint.year}-${pad2(hint.month)}-${pad2(hint.day)}`;
  }
  const anchorMs = new Date(`${anchorDateKey}T12:00:00Z`).getTime();
  const anchorYear = Number(String(anchorDateKey || '').slice(0, 4)) || new Date().getUTCFullYear();
  let bestKey = null;
  let bestDiff = Infinity;
  for (const year of [anchorYear - 1, anchorYear, anchorYear + 1]) {
    const candidate = `${year}-${pad2(hint.month)}-${pad2(hint.day)}`;
    const ms = new Date(`${candidate}T12:00:00Z`).getTime();
    if (Number.isNaN(ms)) continue;
    const diff = Math.abs(ms - anchorMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestKey = candidate;
    }
  }
  return bestKey;
};

export const parseMultiWeekScheduleMatrix = (
  matrix = [],
  staffList = [],
  fallbackWeekStart = getScheduleWeekStart()
) => {
  const activeStaff = staffList.filter(
    (member) =>
      member.activo !== false &&
      (staffHasRole(member, 'Despachador') || staffHasRole(member, 'Domiciliario'))
  );
  const byUid = new Map(activeStaff.map((m) => [m.uid, m]));
  const byName = new Map(activeStaff.map((m) => [normalizeTextKey(m.nombre), m]));

  const rawBlocks = [];
  let pendingBanner = null;
  let currentBlock = null;

  matrix.forEach((rawRow, rowIdx) => {
    const cells = Array.isArray(rawRow) ? rawRow : [];
    const nonEmptyCells = cells.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmptyCells.length === 0) return;

    // Detect week banner row (typically merged in first non-empty cell)
    if (nonEmptyCells.length <= 2) {
      for (const c of nonEmptyCells) {
        const banner = parseScheduleWeekBanner(c);
        if (banner) {
          pendingBanner = banner;
          currentBlock = null;
          return;
        }
      }
    }

    // Detect column header row
    const headerMap = parseScheduleHeaderRow(cells);
    if (headerMap) {
      currentBlock = {
        banner: pendingBanner,
        headerMap,
        rows: []
      };
      pendingBanner = null;
      rawBlocks.push(currentBlock);
      return;
    }

    // Data row belonging to current block
    if (currentBlock) {
      currentBlock.rows.push({ rowNumber: rowIdx + 1, cells });
    }
  });

  // Resolve weekStart for every block (inferring omitted Week 1 banner from next banner / DD/MM header)
  const resolvedWeekStarts = rawBlocks.map((block) => block.banner?.weekStart || null);

  for (let i = 0; i < rawBlocks.length; i += 1) {
    if (resolvedWeekStarts[i]) continue;
    const hint = rawBlocks[i].headerMap.miercolesHint;
    let anchor = fallbackWeekStart;

    // Prefer nearest subsequent block with explicit banner date
    for (let j = i + 1; j < rawBlocks.length; j += 1) {
      if (resolvedWeekStarts[j]) {
        anchor = addDaysToDateKey(resolvedWeekStarts[j], -7 * (j - i));
        break;
      }
    }
    // Otherwise look backward to previous resolved block
    if (anchor === fallbackWeekStart && i > 0 && resolvedWeekStarts[i - 1]) {
      anchor = addDaysToDateKey(resolvedWeekStarts[i - 1], 7);
    }

    if (hint) {
      resolvedWeekStarts[i] = resolveDateFromDayMonthHint(hint, anchor) || anchor;
    } else {
      resolvedWeekStarts[i] = anchor;
    }
  }

  const weeksByStart = new Map();

  rawBlocks.forEach((block, blockIdx) => {
    const weekStart = resolvedWeekStarts[blockIdx] || fallbackWeekStart;
    const weekEnd = addDaysToDateKey(weekStart, 6);
    const matched = [];
    const unmatched = [];
    const { headerMap } = block;

    block.rows.forEach(({ rowNumber, cells }) => {
      const uidVal = headerMap.uid !== -1 ? String(cells[headerMap.uid] ?? '').trim() : '';
      const userVal =
        headerMap.usuario !== -1 ? String(cells[headerMap.usuario] ?? '').trim() : '';

      if (!uidVal && !userVal) return;

      const member =
        (uidVal ? byUid.get(uidVal) : null) ||
        (userVal ? byName.get(normalizeTextKey(userVal)) : null) ||
        null;

      if (!member) {
        unmatched.push({
          rowNumber,
          label: userVal || uidVal || '(fila sin usuario)'
        });
        return;
      }

      const dias = {};
      for (const day of WEEK_DAYS) {
        const colIdx = headerMap.days[day.key];
        dias[day.key] =
          colIdx !== undefined ? cleanImportedScheduleCell(cells[colIdx]) : '';
      }
      const notas =
        headerMap.notas !== -1
          ? String(cells[headerMap.notas] ?? '').trim().slice(0, 500)
          : '';

      matched.push({
        uid: member.uid,
        nombre: member.nombre,
        rol: member.rol,
        dias,
        notas
      });
    });

    if (matched.length === 0 && unmatched.length === 0) return;

    const existing = weeksByStart.get(weekStart);
    if (existing) {
      const byMemberUid = new Map(existing.matched.map((m) => [m.uid, m]));
      matched.forEach((m) => byMemberUid.set(m.uid, m));
      existing.matched = Array.from(byMemberUid.values());
      existing.unmatched.push(...unmatched);
      existing.incluyeLunesFestivo = existing.matched.some(
        (entry) =>
          !isRestOrEmptyScheduleValue(entry.dias.lunes) ||
          !isRestOrEmptyScheduleValue(entry.dias.martes)
      );
    } else {
      const incluyeLunesFestivo = matched.some(
        (entry) =>
          !isRestOrEmptyScheduleValue(entry.dias.lunes) ||
          !isRestOrEmptyScheduleValue(entry.dias.martes)
      );
      weeksByStart.set(weekStart, {
        weekStart,
        weekEnd,
        incluyeLunesFestivo,
        matched,
        unmatched
      });
    }
  });

  const weeks = Array.from(weeksByStart.values()).sort((a, b) =>
    a.weekStart.localeCompare(b.weekStart)
  );
  const totalMatched = weeks.reduce((sum, w) => sum + w.matched.length, 0);
  const totalUnmatched = weeks.reduce((sum, w) => sum + w.unmatched.length, 0);

  return { weeks, totalMatched, totalUnmatched };
};

export const isShiftPastAssignedSchedule = (shift, nowDate = new Date()) => {
  if (!shift || shift.estado !== 'ACTIVO') {
    return { isOverdue: false, expectedEndLabel: '', overdueMinutes: 0 };
  }
  const inicioDate = shift.inicioAt ? new Date(shift.inicioAt) : null;
  const inicioMs = inicioDate && !Number.isNaN(inicioDate.getTime()) ? inicioDate.getTime() : null;
  const baseDateKey =
    typeof shift.fechaClave === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(shift.fechaClave)
      ? shift.fechaClave
      : inicioDate && !Number.isNaN(inicioDate.getTime())
        ? getBogotaDateKey(inicioDate)
        : getBogotaDateKey(nowDate);

  const isMadrugada = shift.tipoTurno === 'MADRUGADA_00_06';
  const expectedEndLabel = isMadrugada ? '06:00' : '23:59';
  let endDateKey = baseDateKey;
  let expectedEndMs = new Date(
    `${endDateKey}T${isMadrugada ? '06:00:00' : '23:59:59'}-05:00`
  ).getTime();

  // If a courier clocked in before midnight for the 00:00-06:00 shift, expected end is 06:00 next day
  if (isMadrugada && inicioMs !== null && inicioMs > expectedEndMs) {
    endDateKey = addDaysToDateKey(baseDateKey, 1);
    expectedEndMs = new Date(`${endDateKey}T06:00:00-05:00`).getTime();
  }

  const nowMs = nowDate.getTime();
  const isOverdue = Number.isFinite(expectedEndMs) && nowMs > expectedEndMs;
  const overdueMinutes = isOverdue ? Math.max(1, Math.round((nowMs - expectedEndMs) / 60000)) : 0;

  return {
    isOverdue,
    expectedEndLabel,
    expectedEndDateKey: endDateKey,
    overdueMinutes
  };
};

export const parseScheduleImportRows = (rawRows = [], staffList = []) => {
  const activeStaff = staffList.filter(
    (member) =>
      member.activo !== false &&
      (staffHasRole(member, 'Despachador') || staffHasRole(member, 'Domiciliario'))
  );
  const byUid = new Map(activeStaff.map((m) => [m.uid, m]));
  const byName = new Map(activeStaff.map((m) => [normalizeTextKey(m.nombre), m]));

  const matched = [];
  const unmatched = [];

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const row = normalizeRowMap(rawRow);
    if (Object.values(row).every((val) => val === '' || val === null || val === undefined)) {
      return;
    }

    const uidVal = String(pickField(row, ['uid', 'id'])).trim();
    const userVal = String(pickField(row, ['usuario', 'nombre', 'empleado', 'colaborador'])).trim();

    const member =
      (uidVal ? byUid.get(uidVal) : null) ||
      (userVal ? byName.get(normalizeTextKey(userVal)) : null) ||
      null;

    if (!member) {
      unmatched.push({
        rowNumber,
        label: userVal || uidVal || '(fila sin usuario)'
      });
      return;
    }

    const dias = {};
    for (const day of WEEK_DAYS) {
      dias[day.key] = cleanImportedScheduleCell(
        pickField(row, DAY_HEADER_ALIASES[day.key] || [day.key])
      );
    }
    const notas = String(pickField(row, ['notas', 'nota', 'observaciones']))
      .trim()
      .slice(0, 500);

    matched.push({
      uid: member.uid,
      nombre: member.nombre,
      rol: member.rol,
      dias,
      notas
    });
  });

  const hasExtendedDays = matched.some(
    (entry) =>
      !isRestOrEmptyScheduleValue(entry.dias.lunes) ||
      !isRestOrEmptyScheduleValue(entry.dias.martes)
  );

  return { matched, unmatched, hasExtendedDays };
};

export const getCourierOrderFlowState = (
  order,
  { acceptedOverride = false, whatsappOverride = false, arrivedOverride = false } = {}
) => {
  if (!order) {
    return {
      isAccepted: false,
      hasSentWhatsapp: false,
      canViewLocation: false,
      isInRoute: false,
      hasArrived: false,
      isDelivered: false,
      stage: 'NONE',
      stepIndex: 0
    };
  }

  const estado = order.estado || 'Pendiente';
  const isDelivered = estado === 'Entregado';
  const isAnnulled = estado === 'Anulado';
  const isInRoute = estado === 'En Ruta';

  // Legacy orders already in route or delivered are treated as having already completed earlier steps.
  const hasSentWhatsapp =
    Boolean(order.saludoWhatsappAt) || whatsappOverride || isInRoute || isDelivered;
  const isAccepted =
    Boolean(order.ordenAceptadaAt) || acceptedOverride || hasSentWhatsapp || isInRoute || isDelivered;
  const hasArrived = Boolean(order.llegadaClienteAt) || arrivedOverride || isDelivered;
  const canViewLocation = hasSentWhatsapp && !isAnnulled;

  let stage = 'RECIBIDA';
  let stepIndex = 1;
  if (isAnnulled) {
    stage = 'ANULADO';
    stepIndex = 0;
  } else if (isDelivered) {
    stage = 'ENTREGADO';
    stepIndex = 6;
  } else if (isInRoute && hasArrived) {
    stage = 'EN_UBICACION';
    stepIndex = 5;
  } else if (isInRoute) {
    stage = 'EN_RUTA';
    stepIndex = 4;
  } else if (hasSentWhatsapp) {
    stage = 'UBICACION_HABILITADA';
    stepIndex = 3;
  } else if (isAccepted) {
    stage = 'ACEPTADA';
    stepIndex = 2;
  }

  return {
    isAccepted,
    hasSentWhatsapp,
    canViewLocation,
    isInRoute,
    hasArrived,
    isDelivered,
    stage,
    stepIndex
  };
};

export const buildClientCreditStatement = ({ client, orders = [], movements = [] } = {}) => {
  if (!client) {
    return {
      currentCxC: 0,
      saldoAFavor: 0,
      limiteCredito: 0,
      cupoDisponible: 0,
      totalCreditOrdersOriginal: 0,
      appliedPaymentsTotal: 0,
      ajusteSaldoInicial: 0,
      contributingOrders: [],
      coveredOrders: [],
      allCreditOrders: [],
      accountPayments: []
    };
  }

  const currentCxC = Math.max(0, Math.round(Number(client.saldoCxC) || 0));
  const saldoAFavor = Math.max(0, Math.round(Number(client.saldoAFavor) || 0));
  const limiteCredito = Math.max(0, Math.round(Number(client.limiteCredito) || 0));
  const cupoDisponible = Math.max(0, limiteCredito - currentCxC);

  const clientOrders = (Array.isArray(orders) ? orders : [])
    .filter(
      (o) =>
        o &&
        o.clienteId === client.id &&
        o.estado !== 'Anulado' &&
        Math.round(Number(o.saldoPendiente) || 0) > 0
    )
    .sort((a, b) => (Date.parse(a.fecha || '') || 0) - (Date.parse(b.fecha || '') || 0));

  const totalCreditOrdersOriginal = clientOrders.reduce(
    (sum, o) => sum + Math.max(0, Math.round(Number(o.saldoPendiente) || 0)),
    0
  );

  const appliedPaymentsTotal = Math.max(0, totalCreditOrdersOriginal - currentCxC);
  const ajusteSaldoInicial = Math.max(0, currentCxC - totalCreditOrdersOriginal);

  let remainingPayments = appliedPaymentsTotal;
  const annotatedAsc = clientOrders.map((order) => {
    const creditoOriginal = Math.max(0, Math.round(Number(order.saldoPendiente) || 0));
    const abonoAplicado = Math.min(creditoOriginal, remainingPayments);
    remainingPayments -= abonoAplicado;
    const saldoPendienteActual = Math.max(0, creditoOriginal - abonoAplicado);
    const estadoCredito =
      saldoPendienteActual === 0
        ? 'CUBIERTO'
        : abonoAplicado > 0
          ? 'PARCIAL'
          : 'PENDIENTE';
    return {
      order,
      creditoOriginal,
      abonoAplicado,
      saldoPendienteActual,
      estadoCredito
    };
  });

  const allCreditOrders = [...annotatedAsc].reverse();
  const contributingOrders = annotatedAsc
    .filter((entry) => entry.saldoPendienteActual > 0)
    .reverse();
  const coveredOrders = annotatedAsc
    .filter((entry) => entry.saldoPendienteActual === 0)
    .reverse();

  const accountPayments = (Array.isArray(movements) ? movements : [])
    .filter(
      (m) =>
        m &&
        ((m.tipo === 'ABONO_CLIENTE' && m.referenciaId === client.id) ||
          (m.tipo === 'CRUCE_PROVEEDOR' && m.clienteId === client.id))
    )
    .sort((a, b) => (Date.parse(b.fecha || '') || 0) - (Date.parse(a.fecha || '') || 0));

  return {
    currentCxC,
    saldoAFavor,
    limiteCredito,
    cupoDisponible,
    totalCreditOrdersOriginal,
    appliedPaymentsTotal,
    ajusteSaldoInicial,
    contributingOrders,
    coveredOrders,
    allCreditOrders,
    accountPayments
  };
};

export const buildWhatsAppAccountStatementText = ({
  client,
  statement,
  config = {},
  includeItems = true,
  includePayments = false,
  generatedAt = new Date().toISOString()
} = {}) => {
  if (!client || !statement) return '';
  const bodega = config.nombreBodega || 'FERCO FARMA';
  const lines = [
    `*${bodega} · ESTADO DE CUENTA*`,
    `Corte: ${formatDateTime(generatedAt)}`,
    `Cliente: ${client.nombre || 'Cliente'}`,
    `Estado: ${statement.currentCxC > 0 ? 'SALDO PENDIENTE' : 'AL DÍA'}`
  ];

  if (statement.contributingOrders.length > 0) {
    lines.push('', `*Entregas pendientes (${statement.contributingOrders.length}):*`);
    statement.contributingOrders.forEach((entry, idx) => {
      const { order, creditoOriginal, abonoAplicado, saldoPendienteActual } = entry;
      lines.push(
        `${idx + 1}. ${formatDateTime(order.fecha)} · ${order.consecutivo || 'Entrega'} (${order.estado || 'Pendiente'})`
      );
      if (includeItems && Array.isArray(order.items) && order.items.length > 0) {
        order.items.forEach((it) => {
          const lineTotal = (Number(it.precioUnitario) || 0) * (Number(it.cantidad) || 0);
          lines.push(`   • ${it.cantidad}x ${it.nombre}: ${formatCOP(lineTotal)}`);
        });
      }
      if (Number(order.domicilioCosto) > 0) {
        lines.push(`   • Domicilio: ${formatCOP(order.domicilioCosto)}`);
      }
      const orderPaid = Math.max(0, Math.round(Number(order.montoPagado) || 0));
      const detailParts = [`Total: ${formatCOP(order.total)}`];
      if (orderPaid > 0) detailParts.push(`Pagado: ${formatCOP(orderPaid)}`);
      if (abonoAplicado > 0) {
        detailParts.push(`Crédito: ${formatCOP(creditoOriginal)}`);
        detailParts.push(`Abonado: -${formatCOP(abonoAplicado)}`);
      }
      detailParts.push(`*Saldo: ${formatCOP(saldoPendienteActual)}*`);
      lines.push(`   ${detailParts.join(' | ')}`);
    });
  }

  if (statement.ajusteSaldoInicial > 0) {
    lines.push(
      '',
      `• Saldo anterior / ajuste de cartera: ${formatCOP(statement.ajusteSaldoInicial)}`
    );
  }

  if (includePayments && statement.accountPayments.length > 0) {
    lines.push('', '*Últimos abonos / cruces aplicados:*');
    statement.accountPayments.slice(0, 8).forEach((m) => {
      const kind = m.tipo === 'CRUCE_PROVEEDOR' ? 'Cruce' : `Abono (${m.medioPago || 'Efectivo'})`;
      lines.push(`• ${formatDateTime(m.fecha)} · ${kind}: -${formatCOP(m.monto)}`);
    });
  }

  lines.push('');
  lines.push(`*SALDO TOTAL A PAGAR: ${formatCOP(statement.currentCxC)}*`);
  if (statement.saldoAFavor > 0) {
    lines.push(`Saldo a favor disponible: ${formatCOP(statement.saldoAFavor)}`);
  }
  lines.push('', '¡Gracias por tu confianza!');
  return lines.join('\n');
};

export const SUPPLIER_EXPENSE_CATEGORY = 'Pago a Proveedor (Fondo Reposición)';

export const EXPENSE_CATEGORIES = [
  'Nómina / Domiciliarios',
  SUPPLIER_EXPENSE_CATEGORY,
  'Arriendo Bodega',
  'Servicios Públicos',
  'Transporte / Combustible',
  'Caja Menor / Insumos',
  'Delivery App',
  'Otros Gastos'
];

export const parseExpenseDescription = (descripcion = '') => {
  const raw = String(descripcion || '').trim();
  const match = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (match) {
    return {
      categoria: match[1].trim(),
      concepto: match[2].trim()
    };
  }
  return {
    categoria: 'Caja Menor / Insumos',
    concepto: raw
  };
};

export const isReposicionExpense = (movement) => {
  if (!movement) return false;
  if (movement.tipo === 'COMPRA_PROVEEDOR' || movement.tipo === 'ABONO_PROVEEDOR') return true;
  if (movement.tipo !== 'GASTO_OPERATIVO') return false;
  if (movement.bolsaOrigen === 'REPOSICION') return true;
  if (movement.bolsaOrigen === 'OPERATIVA') return false;
  const rep = Number(movement.costoReposicion) || 0;
  const op = Number(movement.montoOperativo) || 0;
  if (rep < 0 && op === 0) return true;
  return parseExpenseDescription(movement.descripcion).categoria === SUPPLIER_EXPENSE_CATEGORY;
};

export const buildEditedMovementPayload = ({
  movement,
  descripcion,
  categoria,
  monto,
  medioPago,
  fecha,
  observaciones,
  costoReposicion,
  montoOperativo,
  montoUtilidad,
  deltaEfectivo,
  deltaTransferencia,
  deltaDatafono,
  operator,
  nowIso = new Date().toISOString()
}) => {
  if (!movement) throw new Error('Movimiento inválido');
  const tipo = movement.tipo || '';
  const allowNegativeMonto = tipo === 'AJUSTE_PEDIDO';
  const rawMonto = Math.round(Number(monto) || 0);
  if (!allowNegativeMonto && rawMonto < 0) {
    throw new Error('El monto no puede ser negativo para este tipo de movimiento');
  }
  if (tipo === 'GASTO_OPERATIVO' && rawMonto <= 0) {
    throw new Error('El monto del gasto debe ser mayor a cero');
  }

  let cleanDesc = String(descripcion ?? '').trim();
  if (tipo === 'GASTO_OPERATIVO' && categoria) {
    const cleanCat = String(categoria).trim();
    if (cleanCat) {
      cleanDesc = `[${cleanCat}] ${cleanDesc}`.trim();
    }
  }
  cleanDesc = cleanDesc.slice(0, 1000);
  if (!cleanDesc) {
    throw new Error('La descripción no puede estar vacía');
  }

  const parsedDateMs = fecha ? Date.parse(fecha) : NaN;
  const finalFecha = Number.isFinite(parsedDateMs)
    ? new Date(parsedDateMs).toISOString()
    : movement.fecha || nowIso;

  const finalMedioPago = String(medioPago || movement.medioPago || 'Efectivo').trim();
  const cleanObs =
    observaciones !== undefined ? String(observaciones || '').trim().slice(0, 500) : undefined;

  const patch = {
    descripcion: cleanDesc,
    monto: rawMonto,
    medioPago: finalMedioPago,
    fecha: finalFecha,
    ultimaEdicionAt: nowIso,
    ultimaEdicionPor: operator?.nombre || 'Administrador'
  };

  if (cleanObs !== undefined) {
    patch.observaciones = cleanObs;
  }

  if (tipo === 'GASTO_OPERATIVO') {
    const isAdvance = movement.subtipo === PAYROLL_ADVANCE_SUBTYPE;
    const isFromReposicion =
      !isAdvance &&
      (categoria !== undefined
        ? String(categoria).trim() === SUPPLIER_EXPENSE_CATEGORY
        : isReposicionExpense(movement));
    if (isFromReposicion) {
      patch.costoReposicion = -rawMonto;
      patch.montoOperativo = 0;
      patch.montoUtilidad = 0;
      patch.bolsaOrigen = 'REPOSICION';
    } else {
      patch.costoReposicion = 0;
      patch.montoOperativo = -rawMonto;
      patch.montoUtilidad = 0;
      patch.bolsaOrigen = 'OPERATIVA';
    }
    if (isAdvance) {
      const applied = Math.max(0, Math.round(Number(movement.montoAplicado) || 0));
      if (rawMonto < applied) {
        throw new Error(
          `El monto no puede ser menor a lo ya descontado en liquidación (${formatCOP(applied)})`
        );
      }
      const nextPending = Math.max(0, rawMonto - applied);
      patch.saldoPendienteAdelanto = nextPending;
      if (nextPending > 0 && movement.liquidacionId) {
        patch.liquidacionId = null;
      }
    }
  } else if (tipo === 'COMPRA_PROVEEDOR' || tipo === 'ABONO_PROVEEDOR') {
    patch.costoReposicion = -rawMonto;
    patch.montoOperativo = 0;
    patch.montoUtilidad = 0;
  } else {
    if (costoReposicion !== undefined && costoReposicion !== '') {
      patch.costoReposicion = Math.round(Number(costoReposicion) || 0);
    }
    if (montoOperativo !== undefined && montoOperativo !== '') {
      patch.montoOperativo = Math.round(Number(montoOperativo) || 0);
    }
    if (montoUtilidad !== undefined && montoUtilidad !== '') {
      patch.montoUtilidad = Math.round(Number(montoUtilidad) || 0);
    }

    const usesPaymentDeltas = [
      'VENTA',
      'ABONO_CLIENTE',
      'SALDO_A_FAVOR',
      'AJUSTE_PEDIDO',
      'ANULACION'
    ].includes(tipo);

    if (usesPaymentDeltas) {
      const hasExistingDeltas =
        movement.deltaEfectivo !== undefined ||
        movement.deltaTransferencia !== undefined ||
        movement.deltaDatafono !== undefined;

      if (finalMedioPago === 'Mixto' || tipo === 'AJUSTE_PEDIDO') {
        patch.deltaEfectivo = Math.round(Number(deltaEfectivo) || 0);
        patch.deltaTransferencia = Math.round(Number(deltaTransferencia) || 0);
        patch.deltaDatafono = Math.round(Number(deltaDatafono) || 0);
      } else if (hasExistingDeltas || deltaEfectivo !== undefined) {
        patch.deltaEfectivo = finalMedioPago === 'Efectivo' ? rawMonto : 0;
        patch.deltaTransferencia = finalMedioPago === 'Transferencia' ? rawMonto : 0;
        patch.deltaDatafono = finalMedioPago === 'Datáfono' ? rawMonto : 0;
      }
    }
  }

  return patch;
};

export const normalizeSearchText = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const compareClientsByNameDesc = (a, b) => {
  const nameA = String(a?.nombre || '').trim();
  const nameB = String(b?.nombre || '').trim();
  const cmp = nameB.localeCompare(nameA, 'es', { sensitivity: 'base', numeric: true });
  if (cmp !== 0) return cmp;
  return String(b?.id || '').localeCompare(String(a?.id || ''));
};

export const filterClientSuggestions = (clients = [], query = '', { limit = 10 } = {}) => {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return [];
  const digitsQuery = normQuery.replace(/\D/g, '');

  const startsWithName = [];
  const startsWithWord = [];
  const containsOther = [];

  for (const client of clients) {
    if (!client) continue;
    const normName = normalizeSearchText(client.nombre);
    const normPhone = normalizeSearchText(client.telefono);
    const phoneDigits = String(client.telefono || '').replace(/\D/g, '');

    if (normName.startsWith(normQuery)) {
      startsWithName.push(client);
    } else if (normName.split(/\s+/).some((word) => word.startsWith(normQuery))) {
      startsWithWord.push(client);
    } else if (
      normName.includes(normQuery) ||
      normPhone.includes(normQuery) ||
      (digitsQuery.length >= 2 && phoneDigits.includes(digitsQuery))
    ) {
      containsOther.push(client);
    }
  }

  startsWithName.sort(compareClientsByNameDesc);
  startsWithWord.sort(compareClientsByNameDesc);
  containsOther.sort(compareClientsByNameDesc);

  const combined = [...startsWithName, ...startsWithWord, ...containsOther];
  return Number.isFinite(limit) && limit > 0 ? combined.slice(0, limit) : combined;
};

export const roundQuantity = (value, decimals = 3) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round((num + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const parseQuantityInput = (raw, { allowZero = false, decimals = 3 } = {}) => {
  if (raw === '' || raw === null || raw === undefined) return NaN;
  const normalized = String(raw).trim().replace(/,/g, '.');
  if (!normalized || !/^\d*\.?\d+$/.test(normalized)) return NaN;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return NaN;
  const rounded = roundQuantity(num, decimals);
  if (allowZero ? rounded < 0 : rounded <= 0) return NaN;
  return rounded;
};

export const formatQuantity = (value, decimals = 3) => {
  const rounded = roundQuantity(value, decimals);
  return String(rounded);
};

export const CREDIT_ABONO_PAYMENT_METHODS = [
  'Efectivo',
  'Transferencia',
  'Datáfono',
  'Nequi / Daviplata',
  'Otro medio digital'
];

export const isDigitalPaymentMethod = (method) => {
  const clean = String(method || '').trim();
  return Boolean(clean && clean !== 'Efectivo' && clean !== 'Saldo a Favor' && clean !== 'Crédito');
};

export const allocateSurplusToClientAccounts = ({
  surplus = 0,
  currentCxC = 0,
  currentSaldoAFavor = 0
} = {}) => {
  const cleanSurplus = Math.max(0, Math.round(Number(surplus) || 0));
  const cleanCxC = Math.max(0, Math.round(Number(currentCxC) || 0));
  const cleanFavor = Math.max(0, Math.round(Number(currentSaldoAFavor) || 0));
  const appliedToCxC = Math.min(cleanCxC, cleanSurplus);
  const remainingToFavor = cleanSurplus - appliedToCxC;
  return {
    appliedToCxC,
    remainingToFavor,
    nextCxC: cleanCxC - appliedToCxC,
    nextSaldoAFavor: cleanFavor + remainingToFavor
  };
};

export const allocateClientPaymentWithCreditPriority = ({
  paymentAmount = 0,
  currentCxC = 0,
  currentSaldoAFavor = 0,
  applyExistingFavorFirst = true
} = {}) => {
  const cleanPayment = Math.max(0, Math.round(Number(paymentAmount) || 0));
  const cleanCxC = Math.max(0, Math.round(Number(currentCxC) || 0));
  const cleanFavor = Math.max(0, Math.round(Number(currentSaldoAFavor) || 0));

  const existingFavorAppliedToCxC = applyExistingFavorFirst
    ? Math.min(cleanCxC, cleanFavor)
    : 0;
  const cxcAfterExistingFavor = cleanCxC - existingFavorAppliedToCxC;
  const favorAfterExistingCross = cleanFavor - existingFavorAppliedToCxC;

  const paymentAppliedToCxC = Math.min(cxcAfterExistingFavor, cleanPayment);
  const surplusToFavor = cleanPayment - paymentAppliedToCxC;

  const nextCxC = cxcAfterExistingFavor - paymentAppliedToCxC;
  const nextSaldoAFavor = favorAfterExistingCross + surplusToFavor;

  return {
    existingFavorAppliedToCxC,
    paymentAppliedToCxC,
    totalAppliedToCxC: existingFavorAppliedToCxC + paymentAppliedToCxC,
    surplusToFavor,
    nextCxC,
    nextSaldoAFavor
  };
};

export const buildSupplierSalesReport = ({
  suppliers = [],
  products = [],
  orders = [],
  movements = [],
  periodFilter = 'ALL'
} = {}) => {
  const suppliersById = new Map(suppliers.map((s) => [s.id, s]));
  const productsById = new Map(products.map((p) => [p.id, p]));

  // Map linked abonos by purchase movement ID
  const salesAbonosByPurchaseId = new Map();
  const totalAbonosByPurchaseId = new Map();
  for (const m of movements) {
    if (m.tipo !== 'ABONO_PROVEEDOR') continue;
    const purchaseId = m.compraReferenciaId || null;
    if (!purchaseId) continue;
    const amt = Math.max(0, Math.round(Number(m.monto) || 0));
    totalAbonosByPurchaseId.set(purchaseId, (totalAbonosByPurchaseId.get(purchaseId) || 0) + amt);
    if (m.origenAbono === 'INFORME_VENTAS') {
      salesAbonosByPurchaseId.set(purchaseId, (salesAbonosByPurchaseId.get(purchaseId) || 0) + amt);
    }
  }

  // Extract supplier purchases (both Crédito and Contado) sorted chronologically (oldest first for FIFO)
  const rawPurchases = movements
    .filter((m) => m.tipo === 'COMPRA_CREDITO' || m.tipo === 'COMPRA_PROVEEDOR')
    .sort((a, b) => new Date(a.fecha || 0).getTime() - new Date(b.fecha || 0).getTime());

  const purchases = rawPurchases.map((m) => {
    const product = productsById.get(m.productoId) || null;
    const supplier = suppliersById.get(m.proveedorId) || null;
    const qty = roundQuantity(m.cantidad || 0);
    const inferredCost =
      Math.round(Number(m.valorTotalCompra) || 0) ||
      Math.round(Number(m.monto) || 0) ||
      Math.round((Number(m.costoUnitarioCompra ?? product?.costo) || 0) * qty);
    const valorTotalCompra = Math.max(0, inferredCost);
    const isCredit = m.tipo === 'COMPRA_CREDITO';
    const linkedPaid = totalAbonosByPurchaseId.get(m.id) || 0;
    const storedPaid = Math.max(0, Math.round(Number(m.montoAbonadoCompra) || 0));
    const montoAbonadoCompra = isCredit
      ? Math.min(valorTotalCompra, Math.max(storedPaid, linkedPaid))
      : valorTotalCompra;
    const storedPending =
      typeof m.saldoPendienteCompra === 'number'
        ? Math.max(0, Math.round(m.saldoPendienteCompra))
        : Math.max(0, valorTotalCompra - montoAbonadoCompra);
    const saldoPendienteCompra = isCredit
      ? Math.min(storedPending, Math.max(0, valorTotalCompra - montoAbonadoCompra))
      : 0;
    const costoUnitarioCompra =
      Number(m.costoUnitarioCompra) > 0
        ? Math.round(Number(m.costoUnitarioCompra))
        : qty > 0
          ? Math.round(valorTotalCompra / qty)
          : Math.round(Number(product?.costo) || 0);

    return {
      id: m.id,
      consecutivo: m.consecutivo || m.id,
      fecha: m.fecha || '',
      tipo: m.tipo,
      esCredito: isCredit,
      proveedorId: m.proveedorId || '',
      proveedorNombre: supplier?.nombre || m.proveedorNombre || 'Proveedor',
      supplierCxP: Math.max(0, Math.round(Number(supplier?.saldoCxP) || 0)),
      productoId: m.productoId || '',
      productoNombre: product?.nombre || m.productoNombre || 'Producto',
      productoSku: product?.sku || '',
      cantidad: qty,
      costoUnitarioCompra,
      valorTotalCompra,
      montoAbonadoCompra,
      montoAbonadoDesdeVentas: Math.max(
        Math.round(Number(m.montoAbonadoDesdeVentas) || 0),
        salesAbonosByPurchaseId.get(m.id) || 0
      ),
      saldoPendienteCompra
    };
  });

  // Collect all valid non-annulled sales sorted chronologically
  const validOrders = orders
    .filter((o) => o && o.estado !== 'Anulado')
    .sort((a, b) => new Date(a.fecha || 0).getTime() - new Date(b.fecha || 0).getTime());

  // Period sales aggregated by productId (for the full sales report table)
  const periodProductSalesMap = new Map();
  for (const order of validOrders) {
    if (periodFilter && periodFilter !== 'ALL' && !isWithinPeriod(order.fecha, periodFilter)) {
      continue;
    }
    for (const item of order.items || []) {
      if (!item || !item.productId) continue;
      const qty = roundQuantity(item.cantidad || 0);
      if (qty <= 0) continue;
      const product = productsById.get(item.productId) || null;
      const unitPrice = Number(item.precioUnitario) || 0;
      const unitCost =
        Number(item.costoUnitario) > 0 ? Number(item.costoUnitario) : Number(product?.costo) || 0;
      const ventaLine = Math.round(unitPrice * qty);
      const costoLine = Math.round(unitCost * qty);
      const prev = periodProductSalesMap.get(item.productId) || {
        productId: item.productId,
        nombre: product?.nombre || item.nombre || 'Producto',
        sku: product?.sku || '',
        esManual: Boolean(item.esManual),
        cantidadVendida: 0,
        ventaTotal: 0,
        costoVendido: 0
      };
      periodProductSalesMap.set(item.productId, {
        ...prev,
        cantidadVendida: roundQuantity(prev.cantidadVendida + qty),
        ventaTotal: prev.ventaTotal + ventaLine,
        costoVendido: prev.costoVendido + costoLine
      });
    }
  }

  // FIFO allocation of post-purchase sales cost to credit purchases of the same product
  const creditPurchasesByProduct = new Map();
  for (const p of purchases) {
    if (!p.esCredito || !p.productoId) continue;
    const list = creditPurchasesByProduct.get(p.productoId) || [];
    list.push({
      ...p,
      cantidadVendidaDesdeCompra: 0,
      ventaTotalDesdeCompra: 0,
      costoVendidoDesdeCompra: 0,
      disponibleParaAbonar: 0
    });
    creditPurchasesByProduct.set(p.productoId, list);
  }

  for (const [productId, prodPurchases] of creditPurchasesByProduct.entries()) {
    const product = productsById.get(productId) || null;
    // Track remaining sales capacity per purchase (up to purchase valorTotalCompra)
    const remainingCapacity = prodPurchases.map((p) => p.valorTotalCompra);

    for (const order of validOrders) {
      const orderTs = new Date(order.fecha || 0).getTime();
      for (const item of order.items || []) {
        if (!item || item.productId !== productId) continue;
        const qty = roundQuantity(item.cantidad || 0);
        if (qty <= 0) continue;
        const unitCost =
          Number(item.costoUnitario) > 0 ? Number(item.costoUnitario) : Number(product?.costo) || 0;
        const unitPrice = Number(item.precioUnitario) || 0;
        let remainingCost = Math.round(unitCost * qty);
        let remainingQty = qty;
        let remainingSale = Math.round(unitPrice * qty);

        for (let i = 0; i < prodPurchases.length && remainingCost > 0; i += 1) {
          const purchase = prodPurchases[i];
          const purchaseTs = new Date(purchase.fecha || 0).getTime();
          if (orderTs < purchaseTs) continue;
          const cap = remainingCapacity[i];
          if (cap <= 0) continue;
          const allocCost = Math.min(cap, remainingCost);
          const ratio = remainingCost > 0 ? allocCost / remainingCost : 0;
          const allocQty = roundQuantity(remainingQty * ratio);
          const allocSale = Math.round(remainingSale * ratio);

          purchase.costoVendidoDesdeCompra += allocCost;
          purchase.cantidadVendidaDesdeCompra = roundQuantity(
            purchase.cantidadVendidaDesdeCompra + allocQty
          );
          purchase.ventaTotalDesdeCompra += allocSale;
          remainingCapacity[i] -= allocCost;
          remainingCost -= allocCost;
          remainingQty = roundQuantity(remainingQty - allocQty);
          remainingSale -= allocSale;
        }
      }
    }

    for (const purchase of prodPurchases) {
      const periodStats = periodProductSalesMap.get(productId);
      purchase.cantidadVendidaPeriodo = periodStats?.cantidadVendida || 0;
      purchase.ventaTotalPeriodo = periodStats?.ventaTotal || 0;
      purchase.costoVendidoPeriodo = periodStats?.costoVendido || 0;

      const earnedUnpaid = Math.max(
        0,
        purchase.costoVendidoDesdeCompra - purchase.montoAbonadoCompra
      );
      const effectivePending = Math.min(purchase.saldoPendienteCompra, purchase.supplierCxP);
      purchase.saldoEfectivoPendiente = effectivePending;
      purchase.disponibleParaAbonar = Math.min(effectivePending, earnedUnpaid);
      purchase.porcentajeCostoSobreVenta =
        purchase.ventaTotalDesdeCompra > 0
          ? Math.round((purchase.costoVendidoDesdeCompra / purchase.ventaTotalDesdeCompra) * 1000) /
            10
          : 0;
    }
  }

  const activeCreditPurchases = [...creditPurchasesByProduct.values()]
    .flat()
    .filter((p) => p.saldoEfectivoPendiente > 0)
    .sort((a, b) => b.disponibleParaAbonar - a.disponibleParaAbonar || b.saldoEfectivoPendiente - a.saldoEfectivoPendiente);

  const allProductSales = [...periodProductSalesMap.values()]
    .map((row) => {
      const linkedPurchases = (creditPurchasesByProduct.get(row.productId) || []).filter(
        (p) => p.saldoEfectivoPendiente > 0
      );
      const primaryCredit =
        linkedPurchases.find((p) => p.disponibleParaAbonar > 0) || linkedPurchases[0] || null;
      return {
        ...row,
        porcentajeCostoSobreVenta:
          row.ventaTotal > 0 ? Math.round((row.costoVendido / row.ventaTotal) * 1000) / 10 : 0,
        creditPurchasesCount: linkedPurchases.length,
        primaryCredit
      };
    })
    .sort((a, b) => b.costoVendido - a.costoVendido || b.ventaTotal - a.ventaTotal);

  return {
    purchases: [...purchases].reverse(),
    activeCreditPurchases,
    allProductSales
  };
};

export const STAFF_ROLES = ['Administrador', 'Despachador', 'Domiciliario'];

export const normalizeStaffRolesSelection = (selectedRoles = [], fallbackRole = null) => {
  const input = Array.isArray(selectedRoles) ? selectedRoles : [];
  const validSet = new Set(input.filter((role) => STAFF_ROLES.includes(role)));
  if (validSet.size === 0 && fallbackRole && STAFF_ROLES.includes(fallbackRole)) {
    validSet.add(fallbackRole);
  }
  return STAFF_ROLES.filter((role) => validSet.has(role));
};

export const getUserAssignedRoles = (profile) => {
  if (!profile) return [];
  if (Array.isArray(profile.roles) && profile.roles.length > 0) {
    const normalized = normalizeStaffRolesSelection(profile.roles);
    if (normalized.length > 0) return normalized;
  }
  if (STAFF_ROLES.includes(profile.rol)) {
    return [profile.rol];
  }
  return [];
};

export const staffHasRole = (member, role) => {
  if (!member || !role) return false;
  return getUserAssignedRoles(member).includes(role);
};

export const normalizeClientMatchName = (name) =>
  String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeClientMatchPhone = (phone) => {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.length < 7) return '';
  // Normalize Colombian numbers like +57 316 2270432 and 3162270432 to the same 10-digit key.
  if (digits.length === 12 && digits.startsWith('57')) {
    return digits.slice(2);
  }
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const normalizeClientMatchAddress = (address) =>
  String(address || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractClientNameTokens = (normalizedName) =>
  normalizedName.split(' ').filter((token) => token.length >= 3);

/**
 * Checks whether a candidate client (being created or entered manually) matches
 * one or more existing clients in the directory by phone number, exact/similar
 * name, or address.
 *
 * Returns an array of `{ client, reasons, matchedPhone, matchedName, matchedSimilarName, matchedAddress, priority }`
 * ordered from strongest match to weakest.
 */
export const findMatchingExistingClients = (
  candidate = {},
  clients = [],
  { excludeClientId = null } = {}
) => {
  const list = Array.isArray(clients) ? clients : [];
  if (list.length === 0) return [];

  const candidatePhone = normalizeClientMatchPhone(candidate?.telefono);
  const candidateName = normalizeClientMatchName(candidate?.nombre);
  const candidateTokens = extractClientNameTokens(candidateName);
  const candidateAddr = normalizeClientMatchAddress(candidate?.direccion);

  if (!candidatePhone && candidateName.length < 2 && candidateAddr.length < 8) {
    return [];
  }

  const matches = [];

  for (const client of list) {
    if (!client || !client.id) continue;
    if (excludeClientId && client.id === excludeClientId) continue;

    const reasons = [];
    let priority = 0;

    const clientPhone = normalizeClientMatchPhone(client.telefono);
    const matchedPhone = Boolean(candidatePhone && clientPhone && candidatePhone === clientPhone);
    if (matchedPhone) {
      reasons.push('Mismo número telefónico');
      priority += 100;
    }

    const clientName = normalizeClientMatchName(client.nombre);
    const matchedName = Boolean(
      candidateName.length >= 2 && clientName.length >= 2 && clientName === candidateName
    );
    let matchedSimilarName = false;
    if (matchedName) {
      reasons.push('Mismo nombre registrado');
      priority += 60;
    } else if (candidateTokens.length >= 2) {
      const clientTokens = extractClientNameTokens(clientName);
      if (clientTokens.length >= 2) {
        const candidateSet = new Set(candidateTokens);
        const clientSet = new Set(clientTokens);
        const allCandidateInClient = candidateTokens.every((t) => clientSet.has(t));
        const allClientInCandidate = clientTokens.every((t) => candidateSet.has(t));
        if (allCandidateInClient || allClientInCandidate) {
          matchedSimilarName = true;
          reasons.push('Nombre muy similar');
          priority += 30;
        }
      }
    }

    const clientAddr = normalizeClientMatchAddress(client.direccion);
    const matchedAddress = Boolean(
      candidateAddr.length >= 8 && clientAddr.length >= 8 && clientAddr === candidateAddr
    );
    if (matchedAddress) {
      reasons.push('Misma dirección registrada');
      priority += 25;
    }

    if (reasons.length > 0) {
      matches.push({
        client,
        reasons,
        matchedPhone,
        matchedName,
        matchedSimilarName,
        matchedAddress,
        priority
      });
    }
  }

  return matches.sort(
    (a, b) =>
      b.priority - a.priority ||
      String(a.client?.nombre || '').localeCompare(String(b.client?.nombre || ''), 'es', {
        sensitivity: 'base'
      })
  );
};

export const findDuplicateClientGroups = (clients = []) => {
  const validClients = (Array.isArray(clients) ? clients : []).filter((c) => c && c.id);
  if (validClients.length < 2) return [];

  const parent = new Map();
  const find = (id) => {
    let cur = id;
    while (parent.get(cur) !== cur) {
      cur = parent.get(cur);
    }
    let node = id;
    while (parent.get(node) !== cur) {
      const next = parent.get(node);
      parent.set(node, cur);
      node = next;
    }
    return cur;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  validClients.forEach((c) => parent.set(c.id, c.id));

  const byName = new Map();
  const byPhone = new Map();

  for (const c of validClients) {
    const normName = normalizeClientMatchName(c.nombre);
    if (normName.length >= 2) {
      if (byName.has(normName)) {
        union(byName.get(normName), c.id);
      } else {
        byName.set(normName, c.id);
      }
    }
    const normPhone = normalizeClientMatchPhone(c.telefono);
    if (normPhone) {
      if (byPhone.has(normPhone)) {
        union(byPhone.get(normPhone), c.id);
      } else {
        byPhone.set(normPhone, c.id);
      }
    }
  }

  const buckets = new Map();
  for (const c of validClients) {
    const root = find(c.id);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(c);
  }

  const groups = [];
  for (const [rootId, members] of buckets.entries()) {
    if (members.length < 2) continue;
    const nameCounts = new Map();
    const phoneCounts = new Map();
    members.forEach((m) => {
      const n = normalizeClientMatchName(m.nombre);
      if (n.length >= 2) nameCounts.set(n, (nameCounts.get(n) || 0) + 1);
      const p = normalizeClientMatchPhone(m.telefono);
      if (p) phoneCounts.set(p, (phoneCounts.get(p) || 0) + 1);
    });
    const matchedByName = [...nameCounts.values()].some((count) => count >= 2);
    const matchedByPhone = [...phoneCounts.values()].some((count) => count >= 2);
    const reason =
      matchedByName && matchedByPhone
        ? 'Nombre y teléfono'
        : matchedByPhone
          ? 'Mismo teléfono'
          : 'Mismo nombre';

    const sortedMembers = [...members].sort(
      (a, b) =>
        (sanitizeLocationUrl(b.ubicacionUrl) ? 1 : 0) -
          (sanitizeLocationUrl(a.ubicacionUrl) ? 1 : 0) ||
        String(b.direccion || '').trim().length - String(a.direccion || '').trim().length ||
        String(b.telefono || '').trim().length - String(a.telefono || '').trim().length
    );

    groups.push({
      key: rootId,
      label: sortedMembers[0]?.nombre || 'Cliente duplicado',
      reason,
      clients: sortedMembers
    });
  }

  return groups.sort(
    (a, b) =>
      b.clients.length - a.clients.length ||
      String(a.label || '').localeCompare(String(b.label || ''), 'es', { sensitivity: 'base' })
  );
};

export const pickRecommendedPrimaryClient = (selectedClients = [], orders = [], movements = []) => {
  const list = (Array.isArray(selectedClients) ? selectedClients : []).filter((c) => c && c.id);
  if (list.length === 0) return null;
  const safeOrders = Array.isArray(orders) ? orders : [];
  const safeMovements = Array.isArray(movements) ? movements : [];

  const score = (c) => {
    let pts = 0;
    if (sanitizeLocationUrl(c.ubicacionUrl)) pts += 40;
    if (String(c.direccion || '').trim()) pts += Math.min(25, String(c.direccion).trim().length);
    if (String(c.telefono || '').trim()) pts += 15;
    if (c.tarifaTipo === 'Especial') pts += 10;
    if (Number(c.saldoCxC || 0) > 0) pts += 20;
    if (Number(c.saldoAFavor || 0) > 0) pts += 15;
    const orderCount = safeOrders.filter((o) => o && o.clienteId === c.id).length;
    const movCount = safeMovements.filter(
      (m) => m && (m.clienteId === c.id || (m.referenciaId === c.id && m.tipo === 'ABONO_CLIENTE'))
    ).length;
    pts += orderCount * 12 + movCount * 8;
    return pts;
  };

  return [...list].sort((a, b) => score(b) - score(a))[0];
};

export const buildMergedClientProposal = (primaryClient, duplicateClients = []) => {
  if (!primaryClient) return null;
  const all = [
    primaryClient,
    ...(Array.isArray(duplicateClients) ? duplicateClients : []).filter(
      (c) => c && c.id && c.id !== primaryClient.id
    )
  ];

  const pickBestText = (primaryVal, getter) => {
    const cleanPrimary = String(primaryVal || '').trim();
    if (cleanPrimary) return cleanPrimary;
    const candidates = all
      .map((c) => String(getter(c) || '').trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    return candidates[0] || '';
  };

  const primaryUrl = sanitizeLocationUrl(primaryClient.ubicacionUrl) || '';
  const bestUrl =
    primaryUrl ||
    all.map((c) => sanitizeLocationUrl(c.ubicacionUrl) || '').find(Boolean) ||
    '';

  const hasEspecial = all.some((c) => c.tarifaTipo === 'Especial');
  const maxDiscount = hasEspecial
    ? Math.min(
        100,
        Math.max(
          0,
          ...all.map((c) => (c.tarifaTipo === 'Especial' ? Number(c.descuentoFijo) || 0 : 0))
        )
      )
    : 0;
  const maxCreditLimit = Math.max(0, ...all.map((c) => Math.round(Number(c.limiteCredito) || 0)));
  const totalCxC = all.reduce((sum, c) => sum + Math.max(0, Math.round(Number(c.saldoCxC) || 0)), 0);
  const totalAFavor = all.reduce(
    (sum, c) => sum + Math.max(0, Math.round(Number(c.saldoAFavor) || 0)),
    0
  );
  const saldoAFavorCruzado = Math.min(totalCxC, totalAFavor);

  return {
    nombre: pickBestText(primaryClient.nombre, (c) => c.nombre),
    telefono: pickBestText(primaryClient.telefono, (c) => c.telefono),
    direccion: pickBestText(primaryClient.direccion, (c) => c.direccion),
    ubicacionUrl: bestUrl,
    tarifaTipo: hasEspecial ? 'Especial' : 'Estándar',
    descuentoFijo: maxDiscount,
    limiteCredito: maxCreditLimit,
    saldoCxC: totalCxC - saldoAFavorCruzado,
    saldoAFavor: totalAFavor - saldoAFavorCruzado,
    saldoAFavorCruzado
  };
};

export const collectClientMergeReferences = (
  primaryId,
  duplicateIds = [],
  orders = [],
  movements = []
) => {
  const dupSet = new Set(
    (Array.isArray(duplicateIds) ? duplicateIds : []).filter((id) => id && id !== primaryId)
  );
  if (!primaryId || dupSet.size === 0) {
    return { ordersToUpdate: [], movementsToUpdate: [] };
  }

  const ordersToUpdate = (Array.isArray(orders) ? orders : []).filter(
    (o) => o && o.id && dupSet.has(o.clienteId)
  );

  const movementsToUpdate = [];
  for (const m of Array.isArray(movements) ? movements : []) {
    if (!m || !m.id) continue;
    const patch = {};
    if (dupSet.has(m.clienteId)) {
      patch.clienteId = primaryId;
    }
    if (dupSet.has(m.referenciaId) && m.tipo !== 'ELIMINACION_MAESTRO') {
      patch.referenciaId = primaryId;
    }
    if (Object.keys(patch).length > 0) {
      movementsToUpdate.push({ movement: m, patch });
    }
  }

  return { ordersToUpdate, movementsToUpdate };
};

export const PAYROLL_ADVANCE_SUBTYPE = 'ADELANTO_NOMINA';
export const PAYROLL_ADVANCE_CATEGORY = 'Nómina / Adelanto';

export const isPayrollAdvanceMovement = (movement) =>
  Boolean(
    movement &&
      movement.tipo === 'GASTO_OPERATIVO' &&
      movement.subtipo === PAYROLL_ADVANCE_SUBTYPE
  );

export const getPayrollAdvancePendingBalance = (movement) => {
  if (!isPayrollAdvanceMovement(movement)) return 0;
  const original = Math.max(0, Math.round(Number(movement.monto) || 0));
  if (original <= 0) return 0;
  if (movement.saldoPendienteAdelanto !== undefined && movement.saldoPendienteAdelanto !== null) {
    return Math.min(original, Math.max(0, Math.round(Number(movement.saldoPendienteAdelanto) || 0)));
  }
  if (movement.liquidacionId) return 0;
  const applied = Math.max(0, Math.round(Number(movement.montoAplicado) || 0));
  return Math.max(0, original - applied);
};

export const getPendingPayrollAdvances = ({ movements = [], employeeId, rolNomina = null } = {}) => {
  if (!employeeId) return [];
  const normalizedTargetRole = rolNomina ? String(rolNomina).toUpperCase() : null;
  return (Array.isArray(movements) ? movements : [])
    .filter((m) => {
      if (!isPayrollAdvanceMovement(m)) return false;
      if (m.empleadoId !== employeeId) return false;
      if (getPayrollAdvancePendingBalance(m) <= 0) return false;
      if (!normalizedTargetRole) return true;
      const advRole = String(m.rolNomina || '').toUpperCase();
      if (!advRole || advRole === 'GENERAL') {
        return normalizedTargetRole === 'DOMICILIARIO';
      }
      return advRole === normalizedTargetRole;
    })
    .sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
};

export const computePayrollAdvanceDeduction = ({ grossAmount = 0, pendingAdvances = [] } = {}) => {
  const safeGross = Math.max(0, Math.round(Number(grossAmount) || 0));
  const sorted = [...(Array.isArray(pendingAdvances) ? pendingAdvances : [])].sort((a, b) =>
    String(a?.fecha || '').localeCompare(String(b?.fecha || ''))
  );

  let totalPendingAdvances = 0;
  let remainingGross = safeGross;
  let appliedTotal = 0;
  const updates = [];

  for (const advance of sorted) {
    const pending = getPayrollAdvancePendingBalance(advance);
    if (pending <= 0) continue;
    totalPendingAdvances += pending;

    if (remainingGross <= 0) continue;
    const appliedNow = Math.min(remainingGross, pending);
    if (appliedNow <= 0) continue;

    const original = Math.max(0, Math.round(Number(advance.monto) || 0));
    const prevApplied = Math.max(0, original - pending);
    const nextMontoAplicado = prevApplied + appliedNow;
    const nextSaldoPendiente = Math.max(0, original - nextMontoAplicado);

    remainingGross -= appliedNow;
    appliedTotal += appliedNow;
    updates.push({
      advance,
      appliedNow,
      nextMontoAplicado,
      nextSaldoPendiente,
      fullySettled: nextSaldoPendiente === 0
    });
  }

  return {
    grossAmount: safeGross,
    totalPendingAdvances,
    appliedTotal,
    netToPay: Math.max(0, safeGross - appliedTotal),
    remainingCarryOver: Math.max(0, totalPendingAdvances - appliedTotal),
    updates
  };
};

export const buildPayrollAdvanceMovementPayload = ({
  employee,
  rolNomina = 'GENERAL',
  monto,
  medioPago = 'Efectivo',
  notas = '',
  operator,
  nowIso = new Date().toISOString(),
  consecutivo = nextConsecutivo('ADN')
} = {}) => {
  if (!employee?.id || !String(employee?.nombre || '').trim()) {
    throw new Error('Selecciona un empleado válido para registrar el abono o adelanto');
  }
  const val = Math.round(Number(monto) || 0);
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error('El monto del abono o adelanto debe ser mayor a cero');
  }

  const normalizedRole = ['DOMICILIARIO', 'DESPACHADOR', 'GENERAL'].includes(
    String(rolNomina || '').toUpperCase()
  )
    ? String(rolNomina).toUpperCase()
    : 'GENERAL';

  const roleLabel =
    normalizedRole === 'DOMICILIARIO'
      ? 'Domiciliario'
      : normalizedRole === 'DESPACHADOR'
        ? 'Despachador'
        : 'Empleado';

  const cleanNotes = String(notas || '').trim().slice(0, 500);
  const cleanName = String(employee.nombre).trim().slice(0, 120);
  const cleanMethod = String(medioPago || 'Efectivo').trim() || 'Efectivo';

  const descripcion = cleanNotes
    ? `[${PAYROLL_ADVANCE_CATEGORY}] Abono a ${cleanName} (${roleLabel}) · ${cleanNotes}`
    : `[${PAYROLL_ADVANCE_CATEGORY}] Abono / adelanto de nómina a ${cleanName} (${roleLabel})`;

  return {
    consecutivo,
    tipo: 'GASTO_OPERATIVO',
    subtipo: PAYROLL_ADVANCE_SUBTYPE,
    empleadoId: employee.id,
    empleadoNombre: cleanName,
    rolNomina: normalizedRole,
    descripcion: descripcion.slice(0, 1000),
    observaciones: cleanNotes,
    monto: val,
    montoAplicado: 0,
    saldoPendienteAdelanto: val,
    costoReposicion: 0,
    montoOperativo: -val,
    montoUtilidad: 0,
    bolsaOrigen: 'OPERATIVA',
    medioPago: cleanMethod,
    usuario: operator?.nombre || 'Administrador',
    rol: operator?.rol || 'Administrador',
    fecha: nowIso,
    liquidacionId: null
  };
};

const parseBulkDispatchMoney = (raw, fallback = 0) => {
  if (raw === '' || raw === null || raw === undefined) return fallback;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return NaN;
    return Math.round(raw);
  }
  const cleaned = String(raw).trim().replace(/[$\s]/g, '');
  if (!cleaned) return fallback;
  const normalized = /^\d{1,3}(\.\d{3})+$/.test(cleaned)
    ? cleaned.replace(/\./g, '')
    : /^\d{1,3}(,\d{3})+$/.test(cleaned)
      ? cleaned.replace(/,/g, '')
      : cleaned.replace(/,/g, '.');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return NaN;
  return Math.round(num);
};

const parseBulkDispatchBoolean = (raw) => {
  if (typeof raw === 'boolean') return raw;
  const key = normalizeTextKey(raw);
  return ['si', 'yes', 'true', '1', 'x'].includes(key);
};

const parseBulkDispatchDate = (raw) => {
  if (raw === '' || raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const dt = new Date(Math.round((raw - 25569) * 86400 * 1000));
    return Number.isNaN(dt.getTime()) ? 'INVALID' : dt.toISOString();
  }
  const str = String(raw).trim();
  if (!str) return null;

  const isoDateOnly = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    const dt = new Date(
      Number(isoDateOnly[1]),
      Number(isoDateOnly[2]) - 1,
      Number(isoDateOnly[3]),
      12,
      0,
      0
    );
    return Number.isNaN(dt.getTime()) ? 'INVALID' : dt.toISOString();
  }

  const dmyMatch = str.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (dmyMatch) {
    const dt = new Date(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]) - 1,
      Number(dmyMatch[1]),
      dmyMatch[4] !== undefined ? Number(dmyMatch[4]) : 12,
      dmyMatch[5] !== undefined ? Number(dmyMatch[5]) : 0,
      dmyMatch[6] !== undefined ? Number(dmyMatch[6]) : 0
    );
    return Number.isNaN(dt.getTime()) ? 'INVALID' : dt.toISOString();
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? 'INVALID' : parsed.toISOString();
};

const normalizeBulkDispatchPaymentMethod = (raw) => {
  const key = normalizeTextKey(raw);
  if (!key || key === 'efectivo' || key === 'efec' || key === 'cash') return 'Efectivo';
  if (
    key === 'transferencia' ||
    key === 'transf' ||
    key === 'nequi' ||
    key === 'daviplata' ||
    key === 'bancolombia'
  ) {
    return 'Transferencia';
  }
  if (key === 'credito' || key === 'fiado' || key === 'cxc') return 'Crédito';
  if (key === 'datafono' || key === 'tarjeta') return 'Datáfono';
  return null;
};

const normalizeBulkDispatchStatus = (raw, { isAdmin = false } = {}) => {
  const key = normalizeTextKey(raw);
  if (!key) return { status: null, error: null };
  if (key === 'pendiente') return { status: 'Pendiente', error: null };
  if (key === 'entregado' || key === 'entregada' || key === 'completado' || key === 'completada') {
    return { status: 'Entregado', error: null };
  }
  if (key === 'en ruta' || key === 'enruta') {
    if (!isAdmin) {
      return {
        status: null,
        error: 'El despachador solo puede cargar estados "Pendiente" o "Entregado".'
      };
    }
    return { status: 'En Ruta', error: null };
  }
  return {
    status: null,
    error: `Estado "${String(raw).trim()}" no reconocido (usa Pendiente o Entregado).`
  };
};

/**
 * Validates and groups raw Excel/CSV rows for bulk uploading dispatches and/or
 * deliveries. Rows sharing the same non-empty `grupo` value are merged into a
 * single multi-item order; rows with an empty `grupo` become individual orders.
 */
export const validateBulkDispatchRows = (
  rawRows = [],
  {
    existingProducts = [],
    existingClients = [],
    staff = [],
    isAdmin = false,
    defaultStatusMode = 'AUTO',
    usarSaldoAFavor = false,
    allowNegativeStock = true
  } = {}
) => {
  const errors = [];
  const validOrders = [];

  const productBySku = new Map();
  const productByName = new Map();
  for (const p of Array.isArray(existingProducts) ? existingProducts : []) {
    if (!p?.id) continue;
    if (p.sku) productBySku.set(normalizeTextKey(p.sku), p);
    if (p.nombre) productByName.set(normalizeTextKey(p.nombre), p);
  }

  const clientByName = new Map();
  const clientByPhone = new Map();
  for (const c of Array.isArray(existingClients) ? existingClients : []) {
    if (!c?.id) continue;
    if (c.nombre) clientByName.set(normalizeClientMatchName(c.nombre), c);
    const normPhone = normalizeClientMatchPhone(c.telefono);
    if (normPhone && !clientByPhone.has(normPhone)) {
      clientByPhone.set(normPhone, c);
    }
  }

  const activeCouriers = (Array.isArray(staff) ? staff : []).filter(
    (s) => s && staffHasRole(s, 'Domiciliario') && s.activo !== false && s.uid === s.id
  );
  const courierByName = new Map(
    activeCouriers.map((c) => [normalizeTextKey(c.nombre), c])
  );

  const groupedDrafts = [];
  const draftByGroupKey = new Map();

  (Array.isArray(rawRows) ? rawRows : []).forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const row = normalizeRowMap(rawRow);
    if (Object.values(row).every((val) => val === '' || val === null || val === undefined)) {
      return;
    }

    const rawGroup = String(
      pickField(row, ['grupo', 'pedido', 'lote', 'orden', 'referencia'])
    ).trim();
    const rawProduct = String(
      pickField(row, ['producto', 'sku', 'codigo', 'item', 'articulo'])
    ).trim();
    const rawQty = pickField(row, ['cantidad', 'qty', 'cant', 'unidades']);
    const rawUnitPrice = pickField(row, [
      'preciounitario',
      'precio',
      'valorunitario',
      'valor'
    ]);

    if (!rawProduct) {
      errors.push({ rowNumber, message: 'Falta el SKU o nombre del producto.' });
      return;
    }

    const qty = parseOptionalQuantity(rawQty, 1);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors.push({ rowNumber, message: `Cantidad inválida ("${rawQty}"). Debe ser mayor a 0.` });
      return;
    }

    const prodKey = normalizeTextKey(rawProduct);
    const matchedProduct = productBySku.get(prodKey) || productByName.get(prodKey) || null;
    let itemEntry = null;

    if (matchedProduct) {
      if (matchedProduct.activo === false) {
        errors.push({
          rowNumber,
          message: `El producto "${matchedProduct.nombre}" está archivado y no se puede despachar.`
        });
        return;
      }
      itemEntry = {
        productId: matchedProduct.id,
        sku: matchedProduct.sku || '',
        nombre: matchedProduct.nombre,
        precioUnitario: Number(matchedProduct.precio) || 0,
        costoUnitario: Number(matchedProduct.costo) || 0,
        cantidad: qty,
        esManual: false
      };
    } else {
      const parsedPrice = parseBulkDispatchMoney(rawUnitPrice, NaN);
      if (!Number.isFinite(parsedPrice)) {
        errors.push({
          rowNumber,
          message: `Producto "${rawProduct}" no existe en inventario. Indica "precioUnitario" para cargarlo como producto manual.`
        });
        return;
      }
      itemEntry = {
        productId: `manual-bulk-${rowNumber}-${normalizeTextKey(rawProduct).slice(0, 18) || 'item'}`,
        sku: 'MANUAL',
        nombre: rawProduct.slice(0, 200),
        precioUnitario: parsedPrice,
        costoUnitario: 0,
        cantidad: qty,
        esManual: true
      };
    }

    const groupKey = rawGroup ? `grp:${normalizeTextKey(rawGroup)}` : `row:${rowNumber}`;
    let draft = draftByGroupKey.get(groupKey);
    if (!draft) {
      draft = {
        groupLabel: rawGroup || `Fila ${rowNumber}`,
        rowNumbers: [],
        items: [],
        rawCliente: '',
        rawTelefono: '',
        rawDireccion: '',
        rawUbicacionUrl: '',
        rawDomiciliario: '',
        rawDomicilioCosto: '',
        rawEsDomiExtra: '',
        rawMedioPago: '',
        rawDescuento: '',
        rawMotivoDescuento: '',
        rawEstado: '',
        rawFecha: '',
        rawObservaciones: ''
      };
      draftByGroupKey.set(groupKey, draft);
      groupedDrafts.push(draft);
    }

    draft.rowNumbers.push(rowNumber);
    draft.items.push(itemEntry);

    const fillIfBlank = (field, aliases) => {
      if (draft[field] === '' || draft[field] === null || draft[field] === undefined) {
        const val = pickField(row, aliases);
        if (val !== '' && val !== null && val !== undefined) draft[field] = val;
      }
    };

    fillIfBlank('rawCliente', ['cliente', 'clientenombre', 'nombrecliente', 'nombre']);
    fillIfBlank('rawTelefono', ['telefono', 'whatsapp', 'celular', 'tel']);
    fillIfBlank('rawDireccion', ['direccion', 'direccionentrega', 'dir']);
    fillIfBlank('rawUbicacionUrl', ['ubicacionurl', 'ubicacion', 'mapa', 'linkubicacion']);
    fillIfBlank('rawDomiciliario', ['domiciliario', 'repartidor', 'mensajero', 'entrega']);
    fillIfBlank('rawDomicilioCosto', ['domiciliocosto', 'domicilio', 'envio', 'flete']);
    fillIfBlank('rawEsDomiExtra', ['esdomiextra', 'domiextra', 'extra']);
    fillIfBlank('rawMedioPago', ['mediopago', 'pago', 'formapago', 'metodo']);
    fillIfBlank('rawDescuento', ['descuento', 'descuentounico', 'desc']);
    fillIfBlank('rawMotivoDescuento', ['motivodescuento', 'motivo']);
    fillIfBlank('rawEstado', ['estado', 'status']);
    fillIfBlank('rawFecha', ['fecha', 'fechadespacho', 'fechaentrega']);
    fillIfBlank('rawObservaciones', ['observaciones', 'notas', 'comentario']);
  });

  const remainingStockByProductId = new Map();
  for (const p of Array.isArray(existingProducts) ? existingProducts : []) {
    if (p?.id) remainingStockByProductId.set(p.id, roundQuantity(p.stock));
  }

  const runningClientBalances = new Map();
  for (const c of Array.isArray(existingClients) ? existingClients : []) {
    if (c?.id) {
      runningClientBalances.set(c.id, {
        saldoCxC: Math.max(0, Math.round(Number(c.saldoCxC) || 0)),
        saldoAFavor: Math.max(0, Math.round(Number(c.saldoAFavor) || 0)),
        limiteCredito: Math.max(0, Math.round(Number(c.limiteCredito) || 0))
      });
    }
  }

  for (const draft of groupedDrafts) {
    const firstRow = draft.rowNumbers[0];
    const rowTag =
      draft.rowNumbers.length > 1
        ? `Grupo "${draft.groupLabel}" (filas ${draft.rowNumbers.join(', ')})`
        : `Fila ${firstRow}`;

    if (draft.items.length > 100) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: supera el máximo de 100 ítems por despacho.`
      });
      continue;
    }

    const mergedItems = [];
    const catalogIdxById = new Map();
    for (const item of draft.items) {
      if (!item.esManual && catalogIdxById.has(item.productId)) {
        const existingItem = mergedItems[catalogIdxById.get(item.productId)];
        existingItem.cantidad = roundQuantity(existingItem.cantidad + item.cantidad);
      } else {
        if (!item.esManual) catalogIdxById.set(item.productId, mergedItems.length);
        mergedItems.push({ ...item });
      }
    }

    const rawClienteStr = String(draft.rawCliente || '').trim();
    const rawTelefonoStr = String(draft.rawTelefono || '').trim();
    const rawDireccionStr = String(draft.rawDireccion || '').trim();
    const normClientName = normalizeClientMatchName(rawClienteStr);
    const normClientPhone =
      normalizeClientMatchPhone(rawTelefonoStr) || normalizeClientMatchPhone(rawClienteStr);
    const matchedClient =
      (normClientName.length >= 2 ? clientByName.get(normClientName) : null) ||
      (normClientPhone ? clientByPhone.get(normClientPhone) : null) ||
      null;

    const rawLoc = String(draft.rawUbicacionUrl || '').trim();
    const cleanUbicacionUrl = rawLoc
      ? sanitizeLocationUrl(rawLoc)
      : sanitizeLocationUrl(matchedClient?.ubicacionUrl || '') || '';
    if (rawLoc && cleanUbicacionUrl === null) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: la URL de ubicación es inválida (debe iniciar con http:// o https://).`
      });
      continue;
    }

    const rawCourierStr = String(draft.rawDomiciliario || '').trim();
    const courierKey = normalizeTextKey(rawCourierStr);
    let deliveryMode = 'RETIRO';
    let assignedCourier = null;
    if (
      !courierKey ||
      courierKey === 'retiro' ||
      courierKey === 'retiro en bodega' ||
      courierKey === 'bodega' ||
      courierKey === 'mostrador'
    ) {
      deliveryMode = 'RETIRO';
    } else if (
      courierKey === 'delivery app' ||
      courierKey === 'deliveryapp' ||
      courierKey === 'app' ||
      courierKey === 'externo' ||
      courierKey === 'rappi' ||
      courierKey === 'indriver' ||
      courierKey === 'uber'
    ) {
      deliveryMode = 'DELIVERY_APP';
    } else {
      let foundCourier = courierByName.get(courierKey) || null;
      if (!foundCourier) {
        const partialMatches = activeCouriers.filter((c) =>
          normalizeTextKey(c.nombre).includes(courierKey)
        );
        if (partialMatches.length === 1) foundCourier = partialMatches[0];
      }
      if (!foundCourier) {
        const availableNames = activeCouriers.map((c) => c.nombre).join(', ') || 'ninguno activo';
        errors.push({
          rowNumber: firstRow,
          message: `${rowTag}: domiciliario "${rawCourierStr}" no encontrado (disponibles: ${availableNames}, "Delivery App" o vacío para Retiro en Bodega).`
        });
        continue;
      }
      deliveryMode = 'INTERNO';
      assignedCourier = foundCourier;
    }

    const domicilioCosto = parseBulkDispatchMoney(draft.rawDomicilioCosto, 0);
    if (!Number.isFinite(domicilioCosto)) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: costo de domicilio inválido ("${draft.rawDomicilioCosto}").`
      });
      continue;
    }

    const descuentoUnico = parseBulkDispatchMoney(draft.rawDescuento, 0);
    if (!Number.isFinite(descuentoUnico)) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: descuento inválido ("${draft.rawDescuento}").`
      });
      continue;
    }

    const medioPago = normalizeBulkDispatchPaymentMethod(draft.rawMedioPago);
    if (!medioPago) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: medio de pago "${draft.rawMedioPago}" no válido (usa Efectivo, Transferencia, Crédito o Datáfono).`
      });
      continue;
    }

    const parsedDate = parseBulkDispatchDate(draft.rawFecha);
    if (parsedDate === 'INVALID') {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: fecha inválida ("${draft.rawFecha}"). Usa formato YYYY-MM-DD o DD/MM/YYYY.`
      });
      continue;
    }

    const statusCheck = normalizeBulkDispatchStatus(draft.rawEstado, { isAdmin });
    if (statusCheck.error) {
      errors.push({ rowNumber: firstRow, message: `${rowTag}: ${statusCheck.error}` });
      continue;
    }

    let stockError = null;
    const orderPendingItems = [];
    for (const item of mergedItems) {
      if (item.esManual) continue;
      const avail = remainingStockByProductId.get(item.productId) ?? 0;
      if (avail + 1e-6 < item.cantidad) {
        if (!allowNegativeStock) {
          stockError = `${rowTag}: stock acumulado insuficiente para "${item.nombre}" (disponible: ${formatQuantity(avail)}, requerido: ${formatQuantity(item.cantidad)}).`;
          break;
        }
        const pendingAdded = roundQuantity(Math.max(0, item.cantidad - avail));
        if (pendingAdded > 0) {
          orderPendingItems.push({
            productId: item.productId,
            nombre: item.nombre,
            cantidadPendiente: pendingAdded
          });
        }
      }
    }
    if (stockError) {
      errors.push({ rowNumber: firstRow, message: stockError });
      continue;
    }

    const liveBalance = matchedClient ? runningClientBalances.get(matchedClient.id) : null;
    const effectiveClient = matchedClient
      ? {
          ...matchedClient,
          saldoCxC: liveBalance?.saldoCxC ?? (Number(matchedClient.saldoCxC) || 0),
          saldoAFavor: liveBalance?.saldoAFavor ?? (Number(matchedClient.saldoAFavor) || 0),
          limiteCredito: liveBalance?.limiteCredito ?? (Number(matchedClient.limiteCredito) || 0)
        }
      : null;

    const totals = calculatePosTotals({
      cart: mergedItems,
      client: effectiveClient,
      descuentoUnicoTipo: 'MONTO',
      descuentoUnicoValor: descuentoUnico,
      domicilioCosto,
      medioPago,
      usarSaldoAFavor,
      deliveryMode,
      deliveryAppPago: 'CLIENTE',
      cobrarDomicilioDeliveryApp: false
    });

    if (medioPago === 'Crédito' && totals.totalACobrar > 0 && !effectiveClient) {
      errors.push({
        rowNumber: firstRow,
        message: `${rowTag}: las ventas a Crédito requieren un cliente registrado en el catálogo.`
      });
      continue;
    }

    if (totals.saldoCredito > 0 && effectiveClient) {
      if (effectiveClient.saldoAFavor > 0 && totals.saldoAFavorBloqueadoPorCredito) {
        errors.push({
          rowNumber: firstRow,
          message: `${rowTag}: "${effectiveClient.nombre}" tiene saldo a favor retenido y deuda pendiente; aplica primero su saldo a favor antes de cargar más crédito.`
        });
        continue;
      }
      if (effectiveClient.saldoAFavor - totals.saldoAFavorAplicado > 0) {
        errors.push({
          rowNumber: firstRow,
          message: `${rowTag}: "${effectiveClient.nombre}" tiene saldo a favor disponible; activa "Descontar saldo a favor" antes de cargar un pedido a Crédito.`
        });
        continue;
      }
      if (effectiveClient.saldoCxC + totals.saldoCredito > effectiveClient.limiteCredito) {
        errors.push({
          rowNumber: firstRow,
          message: `${rowTag}: supera el cupo de crédito disponible de "${effectiveClient.nombre}" (${formatCOP(Math.max(0, effectiveClient.limiteCredito - effectiveClient.saldoCxC))} disponible).`
        });
        continue;
      }
    }

    const paidTransferencia = medioPago === 'Transferencia' ? totals.montoPagadoHoy : 0;
    const autoStatus = resolveInitialDispatchStatus({
      deliveryMode,
      paidTransferencia,
      hasTransferProof: false
    });
    const resolvedStatus =
      statusCheck.status ||
      (defaultStatusMode === 'Pendiente'
        ? 'Pendiente'
        : defaultStatusMode === 'Entregado'
          ? 'Entregado'
          : autoStatus);

    for (const item of mergedItems) {
      if (item.esManual) continue;
      const avail = remainingStockByProductId.get(item.productId) ?? 0;
      remainingStockByProductId.set(
        item.productId,
        roundQuantity(Math.max(0, avail - item.cantidad))
      );
    }
    if (effectiveClient && liveBalance) {
      liveBalance.saldoCxC += totals.saldoCredito;
      liveBalance.saldoAFavor = Math.max(0, liveBalance.saldoAFavor - totals.saldoAFavorAplicado);
    }

    const clienteNombre = (
      matchedClient?.nombre ||
      rawClienteStr ||
      'Cliente Mostrador'
    ).slice(0, 200);
    const clienteTelefono = (rawTelefonoStr || matchedClient?.telefono || '').slice(0, 40);
    const clienteDireccion = (
      rawDireccionStr ||
      matchedClient?.direccion ||
      (deliveryMode === 'RETIRO' ? 'Retiro en Bodega' : '')
    ).slice(0, 250);
    const observaciones = String(draft.rawObservaciones || '').trim().slice(0, 500);
    const motivoDescuento =
      totals.descuentoUnico > 0
        ? (String(draft.rawMotivoDescuento || '').trim() || 'Carga masiva').slice(0, 200)
        : '';

    validOrders.push({
      groupLabel: draft.groupLabel,
      rowNumbers: draft.rowNumbers,
      clienteId: matchedClient?.id || null,
      clienteRegistrado: Boolean(matchedClient),
      clienteNombre,
      clienteTelefono,
      clienteDireccion,
      ubicacionUrl: cleanUbicacionUrl || '',
      items: mergedItems,
      deliveryMode,
      assignedCourier,
      domiciliarioNombre:
        deliveryMode === 'DELIVERY_APP'
          ? 'Delivery App'
          : assignedCourier
            ? assignedCourier.nombre
            : 'Retiro en Bodega',
      esDomiExtra: Boolean(assignedCourier && parseBulkDispatchBoolean(draft.rawEsDomiExtra)),
      medioPago,
      motivoDescuento,
      estado: resolvedStatus,
      fechaIso: parsedDate,
      observaciones,
      totals,
      pendingStockItems: orderPendingItems,
      pendingStockUnits: roundQuantity(
        orderPendingItems.reduce((acc, p) => acc + (p.cantidadPendiente || 0), 0)
      )
    });
  }

  const summary = {
    totalOrders: validOrders.length,
    totalItems: validOrders.reduce((acc, o) => acc + o.items.length, 0),
    totalAmount: validOrders.reduce((acc, o) => acc + (o.totals.totalFinal || 0), 0),
    pendingCount: validOrders.filter((o) => o.estado === 'Pendiente' || o.estado === 'En Ruta')
      .length,
    deliveredCount: validOrders.filter((o) => o.estado === 'Entregado').length,
    manualItemsCount: validOrders.reduce(
      (acc, o) => acc + o.items.filter((it) => it.esManual).length,
      0
    ),
    ordersWithPendingStockCount: validOrders.filter((o) => (o.pendingStockUnits || 0) > 0).length,
    pendingStockUnitsTotal: roundQuantity(
      validOrders.reduce((acc, o) => acc + (o.pendingStockUnits || 0), 0)
    )
  };

  return { validOrders, errors, summary };
};

export const DEFAULT_DAILY_SALES_GOAL = 1000000;
export const DAILY_SALES_GOAL_START_ISO = '2026-12-22T08:00:00-05:00';
const DAY_MS = 24 * 60 * 60 * 1000;

export const getDailyGoalWindow = (
  referenceDate = new Date(),
  { startIso = DAILY_SALES_GOAL_START_ISO } = {}
) => {
  const refMs =
    referenceDate instanceof Date
      ? referenceDate.getTime()
      : new Date(referenceDate || Date.now()).getTime();
  const anchorMs = new Date(startIso || DAILY_SALES_GOAL_START_ISO).getTime();
  const safeRefMs = Number.isFinite(refMs) ? refMs : Date.now();
  const safeAnchorMs = Number.isFinite(anchorMs)
    ? anchorMs
    : new Date(DAILY_SALES_GOAL_START_ISO).getTime();

  if (safeRefMs < safeAnchorMs) {
    return {
      active: false,
      windowKey: null,
      windowStartMs: safeAnchorMs,
      windowEndMs: safeAnchorMs + DAY_MS,
      windowStartIso: new Date(safeAnchorMs).toISOString(),
      windowEndIso: new Date(safeAnchorMs + DAY_MS).toISOString(),
      cycleIndex: -1
    };
  }

  const cycleIndex = Math.floor((safeRefMs - safeAnchorMs) / DAY_MS);
  const windowStartMs = safeAnchorMs + cycleIndex * DAY_MS;
  const windowEndMs = windowStartMs + DAY_MS;
  const startDateKey = getBogotaDateKey(new Date(windowStartMs));

  return {
    active: true,
    windowKey: `${startDateKey}_0800`,
    windowStartMs,
    windowEndMs,
    windowStartIso: new Date(windowStartMs).toISOString(),
    windowEndIso: new Date(windowEndMs).toISOString(),
    cycleIndex
  };
};

export const computeDailyGoalIncomeBreakdown = ({
  movements = [],
  orders = [],
  referenceDate = new Date(),
  goalAmount = DEFAULT_DAILY_SALES_GOAL,
  startIso = DAILY_SALES_GOAL_START_ISO
} = {}) => {
  const safeGoal =
    Number.isFinite(Number(goalAmount)) && Number(goalAmount) > 0
      ? Math.round(Number(goalAmount))
      : DEFAULT_DAILY_SALES_GOAL;
  const window = getDailyGoalWindow(referenceDate, { startIso });

  let efectivo = 0;
  let transferencia = 0;
  let datafono = 0;
  let otros = 0;
  let credito = 0;
  let saldoAFavorAplicado = 0;
  let movementsCount = 0;
  let ordersCount = 0;

  if (window.active) {
    const hasExplicitDeltas = (m) =>
      Number.isFinite(Number(m?.deltaEfectivo)) ||
      Number.isFinite(Number(m?.deltaTransferencia)) ||
      Number.isFinite(Number(m?.deltaDatafono));

    const applyMovementAmount = (m, sign) => {
      const monto = Math.round(Number(m?.monto) || 0);
      if (hasExplicitDeltas(m)) {
        const dEf = Math.round(Number(m.deltaEfectivo) || 0);
        const dTr = Math.round(Number(m.deltaTransferencia) || 0);
        const dDa = Math.round(Number(m.deltaDatafono) || 0);
        const sumD = dEf + dTr + dDa;
        efectivo += sign * dEf;
        transferencia += sign * dTr;
        datafono += sign * dDa;
        if (Math.abs(monto - sumD) > 0) {
          otros += sign * (monto - sumD);
        }
        return;
      }

      const method = String(m?.medioPago || '').trim();
      if (method === 'Efectivo') {
        efectivo += sign * monto;
      } else if (
        method === 'Transferencia' ||
        method === 'Nequi / Daviplata' ||
        method === 'Otro medio digital'
      ) {
        transferencia += sign * monto;
      } else if (method === 'Datáfono') {
        datafono += sign * monto;
      } else if (monto !== 0) {
        otros += sign * monto;
      }
    };

    for (const m of Array.isArray(movements) ? movements : []) {
      if (!m?.fecha) continue;
      const ms = new Date(m.fecha).getTime();
      if (!Number.isFinite(ms) || ms < window.windowStartMs || ms >= window.windowEndMs) {
        continue;
      }

      if (m.tipo === 'VENTA' || m.tipo === 'ABONO_CLIENTE') {
        const isFavorTransfer = m.tipo === 'ABONO_CLIENTE' && m.medioPago === 'Saldo a Favor';
        if (!isFavorTransfer) {
          applyMovementAmount(m, 1);
          movementsCount += 1;
        }
      } else if (m.tipo === 'SALDO_A_FAVOR' || m.tipo === 'AJUSTE_PEDIDO') {
        applyMovementAmount(m, 1);
        movementsCount += 1;
      } else if (m.tipo === 'ANULACION') {
        applyMovementAmount(m, -1);
      }
    }

    for (const o of Array.isArray(orders) ? orders : []) {
      if (!o?.fecha || o.estado === 'Anulado') continue;
      const ms = new Date(o.fecha).getTime();
      if (!Number.isFinite(ms) || ms < window.windowStartMs || ms >= window.windowEndMs) {
        continue;
      }
      ordersCount += 1;
      const pendingCredit = Math.max(0, Math.round(Number(o.saldoPendiente) || 0));
      const appliedFavor = Math.max(0, Math.round(Number(o.saldoAFavorAplicado) || 0));
      credito += pendingCredit;
      saldoAFavorAplicado += appliedFavor;
    }
  }

  const totalRecaudadoCaja = Math.max(0, efectivo + transferencia + datafono + otros);
  const totalIngresos = Math.max(0, totalRecaudadoCaja + credito);
  const reachedGoal = window.active && totalIngresos >= safeGoal;
  const progressPct =
    safeGoal > 0 ? Math.min(100, Math.round((totalIngresos / safeGoal) * 100)) : 0;

  return {
    window,
    goalAmount: safeGoal,
    totalIngresos,
    totalRecaudadoCaja,
    reachedGoal,
    progressPct,
    remainingAmount: Math.max(0, safeGoal - totalIngresos),
    excessAmount: Math.max(0, totalIngresos - safeGoal),
    breakdown: {
      efectivo,
      transferencia,
      datafono,
      credito,
      otros,
      saldoAFavorAplicado
    },
    ordersCount,
    movementsCount
  };
};

export const isDateKeyInRange = (dateKey, fromDate = '', toDate = '') => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate) && dateKey < fromDate) return false;
  if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate) && dateKey > toDate) return false;
  return true;
};

export const isIsoInDateRange = (isoString, fromDate = '', toDate = '') => {
  if (!fromDate && !toDate) return true;
  if (!isoString) return false;
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return false;
  return isDateKeyInRange(getBogotaDateKey(dt), fromDate, toDate);
};

const enumerateDateKeysBetween = (fromDate, toDate, maxDays = 93) => {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(String(fromDate || '')) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(String(toDate || '')) ||
    fromDate > toDate
  ) {
    return [];
  }
  const keys = [];
  let cur = fromDate;
  while (cur <= toDate && keys.length < maxDays) {
    keys.push(cur);
    cur = addDaysToDateKey(cur, 1);
  }
  return keys;
};

export const resolveCourierRateFromSchedule = (parsedSchedule, config = {}) => {
  const nightRate = Math.max(0, Math.round(Number(config?.tarifaTurnoNoche ?? 50000) || 0));
  const dawnRate = Math.max(0, Math.round(Number(config?.tarifaTurnoMadrugada ?? 70000) || 0));
  if (!parsedSchedule) return nightRate;
  const startMinutes = Number(parsedSchedule.startMinutes) || 0;
  if (startMinutes >= 0 && startMinutes < 360) {
    return dawnRate;
  }
  return nightRate;
};

/**
 * Compares scheduled shifts in `schedules` against actual started/ended shifts
 * in `shifts` for a single collaborator (Domiciliario or Despachador) across a
 * date range `[fromDate, toDate]`, returning estimated scheduled pay vs actual
 * compliant pay and day-by-day audit entries.
 */
export const evaluateEmployeeScheduleVsActual = ({
  employee,
  role = 'DOMICILIARIO',
  schedules = [],
  shifts = [],
  fromDate = '',
  toDate = '',
  config = {},
  nowDate = new Date()
} = {}) => {
  if (!employee?.id) return null;
  const nowMs = nowDate instanceof Date ? nowDate.getTime() : Date.now();
  const todayKey = getBogotaDateKey(new Date(nowMs));
  const defaultWeekStart = getScheduleWeekStart(new Date(nowMs));
  const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : defaultWeekStart;
  const effectiveTo = /^\d{4}-\d{2}-\d{2}$/.test(toDate)
    ? toDate
    : addDaysToDateKey(defaultWeekStart, 6);

  const isDispatcher = role === 'DESPACHADOR';
  const hourlyRate = Number.isFinite(Number(config?.tarifaHoraDespachador))
    ? Number(config.tarifaHoraDespachador)
    : DEFAULT_DISPATCHER_HOURLY_RATE;

  const employeeShifts = (Array.isArray(shifts) ? shifts : []).filter((s) => {
    if (!s || s.domiciliarioId !== employee.id) return false;
    if (isDispatcher) return s.tipoTurno === DISPATCHER_SHIFT_TYPE;
    return s.tipoTurno !== DISPATCHER_SHIFT_TYPE;
  });

  const shiftsByDateKey = new Map();
  for (const s of employeeShifts) {
    const dk =
      s.fechaClave ||
      (s.inicioAt ? getBogotaDateKey(new Date(s.inicioAt)) : '');
    if (!dk) continue;
    if (!isDateKeyInRange(dk, effectiveFrom, effectiveTo)) continue;
    if (!shiftsByDateKey.has(dk)) shiftsByDateKey.set(dk, []);
    shiftsByDateKey.get(dk).push(s);
  }

  const dateKeys = enumerateDateKeysBetween(effectiveFrom, effectiveTo);
  const days = [];

  let estimadoMallaTotal = 0;
  let estimadoRealTotal = 0;
  let horasProgramadasTotal = 0;
  let horasPagablesTotal = 0;
  let horasTrabajadasTotal = 0;
  let diasProgramados = 0;
  let cumplidosCount = 0;
  let incompletosCount = 0;
  let inasistenciasCount = 0;
  let sinMallaCount = 0;
  let enCursoCount = 0;
  let activeShiftAudit = null;

  for (const dateKey of dateKeys) {
    const scheduleCell = findScheduledShiftForDate({
      schedules,
      uid: employee.id,
      fechaClave: dateKey
    });
    const hasSchedule = Boolean(scheduleCell?.parsed);
    const dayShifts = (shiftsByDateKey.get(dateKey) || []).sort(
      (a, b) => new Date(a.inicioAt || 0) - new Date(b.inicioAt || 0)
    );

    if (!hasSchedule && dayShifts.length === 0) continue;

    const scheduledHours = hasSchedule ? scheduleCell.parsed.durationHours : 0;
    const scheduledPay = hasSchedule
      ? isDispatcher
        ? Math.round(scheduledHours * hourlyRate)
        : resolveCourierRateFromSchedule(scheduleCell.parsed, config)
      : 0;

    if (hasSchedule) {
      diasProgramados += 1;
      estimadoMallaTotal += scheduledPay;
      horasProgramadasTotal += scheduledHours;
    }

    if (dayShifts.length === 0) {
      const isFuture = dateKey > todayKey || (scheduleCell.windowStartMs && nowMs < scheduleCell.windowStartMs);
      const status = isFuture ? 'PROGRAMADO' : 'INASISTENCIA';
      if (!isFuture) inasistenciasCount += 1;
      days.push({
        dateKey,
        horarioProgramado: scheduleCell.rawValue || '',
        windowStartMs: scheduleCell.windowStartMs ?? null,
        windowEndMs: scheduleCell.windowEndMs ?? null,
        shift: null,
        estimadoMalla: scheduledPay,
        estimadoReal: 0,
        horasProgramadas: Math.round(scheduledHours * 100) / 100,
        horasTrabajadas: 0,
        horasPagables: 0,
        minutosTarde: 0,
        minutosSalidaAnticipada: 0,
        estado: status
      });
      continue;
    }

    for (const shift of dayShifts) {
      if (isDispatcher) {
        const evalRes = evaluateDispatcherShift({
          shift,
          schedules,
          hourlyRate,
          nowDate
        });
        const realVal = evalRes.valorCalculado;
        estimadoRealTotal += realVal;
        horasTrabajadasTotal += evalRes.horasTrabajadas;
        horasPagablesTotal += evalRes.horasPagables;

        if (evalRes.cumplimiento === 'CUMPLIDO') cumplidosCount += 1;
        else if (evalRes.cumplimiento === 'INCOMPLETO') incompletosCount += 1;
        else if (evalRes.cumplimiento === 'EN_CURSO') {
          enCursoCount += 1;
          activeShiftAudit = {
            shift,
            windowEndMs: evalRes.windowEndMs,
            horarioProgramado: evalRes.horarioProgramado
          };
        } else {
          sinMallaCount += 1;
        }

        days.push({
          dateKey,
          horarioProgramado: evalRes.horarioProgramado || scheduleCell.rawValue || '',
          windowStartMs: evalRes.windowStartMs ?? scheduleCell.windowStartMs ?? null,
          windowEndMs: evalRes.windowEndMs ?? scheduleCell.windowEndMs ?? null,
          shift,
          estimadoMalla: hasSchedule ? scheduledPay : 0,
          estimadoReal: realVal,
          horasProgramadas: evalRes.horasProgramadas,
          horasTrabajadas: evalRes.horasTrabajadas,
          horasPagables: evalRes.horasPagables,
          minutosTarde: evalRes.minutosTarde,
          minutosSalidaAnticipada: evalRes.minutosSalidaAnticipada,
          estado: evalRes.cumplimiento
        });
      } else {
        const inicioMs = shift.inicioAt ? new Date(shift.inicioAt).getTime() : NaN;
        const isActive = shift.estado === 'ACTIVO' || !shift.finAt;
        const finMs = isActive ? nowMs : new Date(shift.finAt).getTime();
        const workedMs =
          Number.isFinite(inicioMs) && Number.isFinite(finMs) && finMs > inicioMs
            ? finMs - inicioMs
            : 0;
        const horasTrabajadas = workedMs / 3600000;
        const baseRate = Math.max(
          0,
          Math.round(Number(shift.valorTurno) || scheduledPay || 0)
        );

        let horasPagables = horasTrabajadas;
        let minutosTarde = 0;
        let minutosSalidaAnticipada = 0;
        let estado = 'SIN_MALLA';
        let estimadoReal = baseRate;

        if (hasSchedule && scheduleCell.windowStartMs && scheduleCell.windowEndMs) {
          const schedMs = Math.max(1, scheduleCell.windowEndMs - scheduleCell.windowStartMs);
          const overlapStart = Math.max(inicioMs, scheduleCell.windowStartMs);
          const overlapEnd = Math.min(finMs, scheduleCell.windowEndMs);
          const overlapMs =
            Number.isFinite(overlapStart) && Number.isFinite(overlapEnd) && overlapEnd > overlapStart
              ? overlapEnd - overlapStart
              : 0;
          horasPagables = overlapMs / 3600000;
          minutosTarde =
            Number.isFinite(inicioMs) && inicioMs > scheduleCell.windowStartMs
              ? Math.round((inicioMs - scheduleCell.windowStartMs) / 60000)
              : 0;
          minutosSalidaAnticipada =
            !isActive && Number.isFinite(finMs) && finMs < scheduleCell.windowEndMs
              ? Math.round((scheduleCell.windowEndMs - finMs) / 60000)
              : 0;

          if (isActive) {
            estado = 'EN_CURSO';
            enCursoCount += 1;
            estimadoReal = Math.round(baseRate * Math.min(1, overlapMs / schedMs));
            activeShiftAudit = {
              shift,
              windowEndMs: scheduleCell.windowEndMs,
              horarioProgramado: scheduleCell.rawValue || ''
            };
          } else if (minutosTarde <= 5 && minutosSalidaAnticipada <= 5 && overlapMs / schedMs >= 0.97) {
            estado = 'CUMPLIDO';
            cumplidosCount += 1;
            horasPagables = scheduledHours;
            estimadoReal = baseRate;
          } else {
            estado = 'INCOMPLETO';
            incompletosCount += 1;
            estimadoReal = Math.round(baseRate * Math.min(1, overlapMs / schedMs));
          }
        } else if (isActive) {
          estado = 'EN_CURSO';
          enCursoCount += 1;
          activeShiftAudit = {
            shift,
            windowEndMs: null,
            horarioProgramado: ''
          };
        } else {
          sinMallaCount += 1;
        }

        estimadoRealTotal += estimadoReal;
        horasTrabajadasTotal += horasTrabajadas;
        horasPagablesTotal += horasPagables;

        days.push({
          dateKey,
          horarioProgramado: scheduleCell.rawValue || '',
          windowStartMs: scheduleCell.windowStartMs ?? null,
          windowEndMs: scheduleCell.windowEndMs ?? null,
          shift,
          estimadoMalla: hasSchedule ? scheduledPay : 0,
          estimadoReal,
          horasProgramadas: Math.round(scheduledHours * 100) / 100,
          horasTrabajadas: Math.round(horasTrabajadas * 100) / 100,
          horasPagables: Math.round(horasPagables * 100) / 100,
          minutosTarde,
          minutosSalidaAnticipada,
          estado
        });
      }
    }
  }

  const porcentajeCumplimiento =
    estimadoMallaTotal > 0
      ? Math.min(100, Math.round((estimadoRealTotal / estimadoMallaTotal) * 100))
      : days.length > 0
        ? 100
        : 0;

  return {
    employee,
    role,
    fromDate: effectiveFrom,
    toDate: effectiveTo,
    estimadoMallaTotal,
    estimadoRealTotal,
    diferenciaTotal: estimadoRealTotal - estimadoMallaTotal,
    porcentajeCumplimiento,
    horasProgramadasTotal: Math.round(horasProgramadasTotal * 100) / 100,
    horasPagablesTotal: Math.round(horasPagablesTotal * 100) / 100,
    horasTrabajadasTotal: Math.round(horasTrabajadasTotal * 100) / 100,
    diasProgramados,
    cumplidosCount,
    incompletosCount,
    inasistenciasCount,
    sinMallaCount,
    enCursoCount,
    activeShiftAudit,
    days
  };
};

export const QUICK_NOTE_TYPES = [
  { id: 'DESPACHO', label: 'Despacho / Entrega' },
  { id: 'INGRESO', label: 'Ingreso / Abono' },
  { id: 'GASTO', label: 'Gasto / Salida' },
  { id: 'COMPRA', label: 'Compra / Inventario' }
];

export const BULK_DISPATCH_TEMPLATE_HEADERS = [
  'grupo',
  'cliente',
  'telefono',
  'direccion',
  'ubicacionUrl',
  'producto',
  'cantidad',
  'precioUnitario',
  'domiciliario',
  'domicilioCosto',
  'medioPago',
  'descuento',
  'motivoDescuento',
  'estado',
  'fecha',
  'observaciones'
];

/**
 * Converts Quick Notes into objects matching `BULK_DISPATCH_TEMPLATE_HEADERS`,
 * ready both for downloading as Excel/CSV and for direct preloading inside
 * BulkDispatchImportModal.
 */
export const convertQuickNotesToBulkRows = (notes = []) => {
  return (Array.isArray(notes) ? notes : [])
    .filter((n) => n && typeof n === 'object')
    .map((n) => {
      const dateKey = n.fecha ? getBogotaDateKey(new Date(n.fecha)) : getBogotaDateKey();
      const typeTag = n.tipo && n.tipo !== 'DESPACHO' ? `[${n.tipo}] ` : '';
      const obsParts = [
        typeTag ? `${typeTag}${n.texto || ''}`.trim() : String(n.texto || '').trim(),
        n.observaciones ? String(n.observaciones).trim() : '',
        n.creadoPor ? `Nota de ${n.creadoPor}` : ''
      ].filter(Boolean);

      return {
        grupo: '',
        cliente: String(n.cliente || '').trim(),
        telefono: String(n.telefono || '').trim(),
        direccion: String(n.direccion || '').trim(),
        ubicacionUrl: String(n.ubicacionUrl || '').trim(),
        producto: String(n.producto || '').trim(),
        cantidad: n.cantidad !== undefined && n.cantidad !== null && n.cantidad !== '' ? n.cantidad : 1,
        precioUnitario:
          n.precioUnitario !== undefined && n.precioUnitario !== null && n.precioUnitario !== ''
            ? n.precioUnitario
            : '',
        domiciliario: String(n.domiciliario || '').trim(),
        domicilioCosto:
          n.domicilioCosto !== undefined && n.domicilioCosto !== null && n.domicilioCosto !== ''
            ? n.domicilioCosto
            : 0,
        medioPago: String(n.medioPago || 'Efectivo').trim() || 'Efectivo',
        descuento: 0,
        motivoDescuento: '',
        estado: String(n.estadoPedido || 'Pendiente').trim() || 'Pendiente',
        fecha: dateKey,
        observaciones: obsParts.join(' · ').slice(0, 500)
      };
    });
};

/**
 * Pure inventory conservation helpers for Admin zero-stock / deficit dispatches
 * ("unidades pendientes de ingresar"). Keeps `stock >= 0` at all times while
 * recording any deficit in `unidadesPendientesIngreso >= 0`.
 */
export const getProductNetStock = (product) => {
  const stock = roundQuantity(Number(product?.stock) || 0);
  const pending = roundQuantity(Math.max(0, Number(product?.unidadesPendientesIngreso) || 0));
  return roundQuantity(stock - pending);
};

export const computeAdminStockDeduction = ({
  liveStock = 0,
  livePending = 0,
  qty = 0,
  allowZeroStock = false
} = {}) => {
  const safeStock = roundQuantity(Math.max(0, Number(liveStock) || 0));
  const safePending = roundQuantity(Math.max(0, Number(livePending) || 0));
  const safeQty = roundQuantity(Math.max(0, Number(qty) || 0));

  if (!allowZeroStock && safeStock + 1e-6 < safeQty) {
    return {
      allowed: false,
      stockUsed: 0,
      pendingAdded: 0,
      nextStock: safeStock,
      nextPending: safePending
    };
  }

  const stockUsed = roundQuantity(Math.min(safeStock, safeQty));
  const pendingAdded = roundQuantity(Math.max(0, safeQty - stockUsed));
  const nextStock = roundQuantity(Math.max(0, safeStock - stockUsed));
  const nextPending = roundQuantity(safePending + pendingAdded);

  return {
    allowed: true,
    stockUsed,
    pendingAdded,
    nextStock,
    nextPending
  };
};

export const computeStockReplenishment = ({
  liveStock = 0,
  livePending = 0,
  addedQty = 0,
  coverPendingFirst = true
} = {}) => {
  const safeStock = roundQuantity(Math.max(0, Number(liveStock) || 0));
  const safePending = roundQuantity(Math.max(0, Number(livePending) || 0));
  const safeAdded = roundQuantity(Math.max(0, Number(addedQty) || 0));

  const pendingCovered = coverPendingFirst
    ? roundQuantity(Math.min(safePending, safeAdded))
    : 0;
  const stockAdded = roundQuantity(Math.max(0, safeAdded - pendingCovered));
  const nextPending = roundQuantity(Math.max(0, safePending - pendingCovered));
  const nextStock = roundQuantity(safeStock + stockAdded);

  return {
    pendingCovered,
    stockAdded,
    nextStock,
    nextPending
  };
};

export const computeOrderCancelStockRestore = ({
  liveStock = 0,
  livePending = 0,
  totalQty = 0,
  stockReduction = null,
  stockPendingAddition = 0
} = {}) => {
  const safeStock = roundQuantity(Math.max(0, Number(liveStock) || 0));
  const safePending = roundQuantity(Math.max(0, Number(livePending) || 0));
  const safeTotalQty = roundQuantity(Math.max(0, Number(totalQty) || 0));
  const safePendingAdded = roundQuantity(Math.max(0, Number(stockPendingAddition) || 0));

  if (safePendingAdded <= 0) {
    return {
      pendingReduced: 0,
      stockRestored: safeTotalQty,
      nextStock: roundQuantity(safeStock + safeTotalQty),
      nextPending: safePending
    };
  }

  const safeStockUsed =
    stockReduction !== null && stockReduction !== undefined
      ? roundQuantity(Math.max(0, Number(stockReduction) || 0))
      : roundQuantity(Math.max(0, safeTotalQty - safePendingAdded));

  const pendingReduced = roundQuantity(Math.min(safePending, safePendingAdded));
  const alreadyCoveredPending = roundQuantity(Math.max(0, safePendingAdded - pendingReduced));
  const stockRestored = roundQuantity(safeStockUsed + alreadyCoveredPending);

  return {
    pendingReduced,
    stockRestored,
    nextStock: roundQuantity(safeStock + stockRestored),
    nextPending: roundQuantity(Math.max(0, safePending - pendingReduced))
  };
};

export const computeOrderEditStockDelta = ({
  liveStock = 0,
  livePending = 0,
  delta = 0,
  prevStockReduction = 0,
  prevPendingAdded = 0,
  allowZeroStock = false
} = {}) => {
  const safeStock = roundQuantity(Math.max(0, Number(liveStock) || 0));
  const safePending = roundQuantity(Math.max(0, Number(livePending) || 0));
  const safeDelta = roundQuantity(Number(delta) || 0);
  const safePrevReduction = roundQuantity(Math.max(0, Number(prevStockReduction) || 0));
  const safePrevPending = roundQuantity(Math.max(0, Number(prevPendingAdded) || 0));

  if (safeDelta === 0) {
    return {
      allowed: true,
      nextStock: safeStock,
      nextPending: safePending,
      nextStockReduction: safePrevReduction,
      nextPendingAdded: safePrevPending
    };
  }

  if (safeDelta > 0) {
    const ded = computeAdminStockDeduction({
      liveStock: safeStock,
      livePending: safePending,
      qty: safeDelta,
      allowZeroStock
    });
    if (!ded.allowed) {
      return {
        allowed: false,
        nextStock: safeStock,
        nextPending: safePending,
        nextStockReduction: safePrevReduction,
        nextPendingAdded: safePrevPending
      };
    }
    return {
      allowed: true,
      nextStock: ded.nextStock,
      nextPending: ded.nextPending,
      nextStockReduction: roundQuantity(safePrevReduction + ded.stockUsed),
      nextPendingAdded: roundQuantity(safePrevPending + ded.pendingAdded)
    };
  }

  const returnQty = roundQuantity(-safeDelta);
  const pendingToClear = roundQuantity(Math.min(returnQty, safePrevPending));
  const pendingReduced = roundQuantity(Math.min(safePending, pendingToClear));
  const alreadyCoveredPending = roundQuantity(Math.max(0, pendingToClear - pendingReduced));
  const directStockReturn = roundQuantity(Math.max(0, returnQty - pendingToClear));
  const stockRestored = roundQuantity(directStockReturn + alreadyCoveredPending);

  return {
    allowed: true,
    nextStock: roundQuantity(safeStock + stockRestored),
    nextPending: roundQuantity(Math.max(0, safePending - pendingReduced)),
    nextStockReduction: roundQuantity(Math.max(0, safePrevReduction - directStockReturn)),
    nextPendingAdded: roundQuantity(Math.max(0, safePrevPending - pendingToClear))
  };
};

// =========================================================================
// Rango semanal acumulado (Lunes -> Hoy en hora Bogotá UTC-5) para ahorro de cuota Firestore
// =========================================================================
const SHORT_WEEKDAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const SHORT_MONTH_LABELS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export const formatShortBogotaDateKey = (dateKey) => {
  if (!dateKey || typeof dateKey !== 'string') return '';
  const dt = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  const wd = SHORT_WEEKDAY_LABELS[dt.getUTCDay()] || '';
  const day = dt.getUTCDate();
  const mon = SHORT_MONTH_LABELS[dt.getUTCMonth()] || '';
  return `${wd} ${day} ${mon}`;
};

export const getBogotaDateRangeIso = (startDateKey, endDateKey) => {
  const safeStart = String(startDateKey || getBogotaDateKey()).slice(0, 10);
  const safeEnd = String(endDateKey || safeStart).slice(0, 10);
  const orderedStart = safeStart <= safeEnd ? safeStart : safeEnd;
  const orderedEnd = safeStart <= safeEnd ? safeEnd : safeStart;
  const startDt = new Date(`${orderedStart}T00:00:00.000-05:00`);
  const endDt = new Date(`${orderedEnd}T23:59:59.999-05:00`);
  return {
    startDateKey: orderedStart,
    endDateKey: orderedEnd,
    startIso: Number.isNaN(startDt.getTime()) ? new Date().toISOString() : startDt.toISOString(),
    endIso: Number.isNaN(endDt.getTime()) ? new Date().toISOString() : endDt.toISOString()
  };
};

export const getMondayToTodayRange = (referenceDate = new Date()) => {
  const startDateKey = getMondayOfWeek(referenceDate);
  const endDateKey = getBogotaDateKey(referenceDate);
  const iso = getBogotaDateRangeIso(startDateKey, endDateKey);
  const startNoon = new Date(`${startDateKey}T12:00:00Z`).getTime();
  const endNoon = new Date(`${endDateKey}T12:00:00Z`).getTime();
  const dayCount =
    Number.isFinite(startNoon) && Number.isFinite(endNoon)
      ? Math.max(1, Math.round((endNoon - startNoon) / 86400000) + 1)
      : 1;

  return {
    ...iso,
    dayCount,
    label:
      startDateKey === endDateKey
        ? `${formatShortBogotaDateKey(startDateKey)} (Hoy)`
        : `${formatShortBogotaDateKey(startDateKey)} → ${formatShortBogotaDateKey(endDateKey)}`
  };
};

export const getPreviousMondayWeekRange = (anchorStartDateKey) => {
  const baseMonday = anchorStartDateKey || getMondayOfWeek(new Date());
  const prevMonday = addDaysToDateKey(baseMonday, -7);
  const prevSunday = addDaysToDateKey(baseMonday, -1);
  const iso = getBogotaDateRangeIso(prevMonday, prevSunday);
  return {
    ...iso,
    dayCount: 7,
    label: `${formatShortBogotaDateKey(prevMonday)} → ${formatShortBogotaDateKey(prevSunday)}`
  };
};

export const isDateKeyCoveredByRange = (dateKey, loadedRange) => {
  if (!loadedRange || loadedRange.mode === 'ALL') return true;
  if (!dateKey || !loadedRange.startDateKey || !loadedRange.endDateKey) return false;
  return dateKey >= loadedRange.startDateKey && dateKey <= loadedRange.endDateKey;
};

export const mergeDocsByIdDesc = (primaryDocs = [], extraDocs = []) => {
  const map = new Map();
  for (const docItem of Array.isArray(extraDocs) ? extraDocs : []) {
    if (docItem?.id) map.set(docItem.id, docItem);
  }
  for (const docItem of Array.isArray(primaryDocs) ? primaryDocs : []) {
    if (docItem?.id) map.set(docItem.id, docItem);
  }
  return Array.from(map.values()).sort(compareByDateDesc);
};

// =========================================================================
// Cierre y Arqueo de Caja Diario (por Medio de Pago + por Domiciliario y Despachador)
// =========================================================================
const isExplicitFiniteNumber = (val) =>
  val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val));

const extractCashChannelSplit = (movement) => {
  const monto = Math.round(Number(movement?.monto) || 0);
  const hasExplicitDeltas =
    isExplicitFiniteNumber(movement?.deltaEfectivo) ||
    isExplicitFiniteNumber(movement?.deltaTransferencia) ||
    isExplicitFiniteNumber(movement?.deltaDatafono);

  if (hasExplicitDeltas) {
    const efectivo = Math.round(Number(movement.deltaEfectivo) || 0);
    const transferencia = Math.round(Number(movement.deltaTransferencia) || 0);
    const datafono = Math.round(Number(movement.deltaDatafono) || 0);
    const sumD = efectivo + transferencia + datafono;
    if (sumD !== 0 || monto === 0) {
      const otros = Math.abs(monto - sumD) > 0 ? monto - sumD : 0;
      return { efectivo, transferencia, datafono, otros, total: efectivo + transferencia + datafono + otros };
    }
  }

  const method = String(movement?.medioPago || '').trim();
  if (method === 'Efectivo') {
    return { efectivo: monto, transferencia: 0, datafono: 0, otros: 0, total: monto };
  }
  if (
    method === 'Transferencia' ||
    method === 'Nequi / Daviplata' ||
    method === 'Otro medio digital'
  ) {
    return { efectivo: 0, transferencia: monto, datafono: 0, otros: 0, total: monto };
  }
  if (method === 'Datáfono') {
    return { efectivo: 0, transferencia: 0, datafono: monto, otros: 0, total: monto };
  }
  return { efectivo: 0, transferencia: 0, datafono: 0, otros: monto, total: monto };
};

export const computeDailyCashCloseBreakdown = ({
  movements = [],
  orders = [],
  dateKey = getBogotaDateKey()
} = {}) => {
  const targetKey = String(dateKey || getBogotaDateKey()).slice(0, 10);
  const ordersById = new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    if (o?.id) ordersById.set(o.id, o);
  }

  const ingresos = { efectivo: 0, transferencia: 0, datafono: 0, otros: 0, total: 0 };
  const egresos = { efectivo: 0, transferencia: 0, datafono: 0, otros: 0, total: 0 };
  const anulaciones = { efectivo: 0, transferencia: 0, datafono: 0, otros: 0, total: 0 };

  let creditoOtorgado = 0;
  let saldoAFavorAplicado = 0;
  let totalOrdersDay = 0;
  let deliveredOrdersDay = 0;
  let pendingOrdersDay = 0;
  let movementsCount = 0;

  const courierMap = new Map();
  const dispatcherMap = new Map();

  const ensureCourierRow = (key, nombre) => {
    const cleanKey = key || `name:${nombre || 'Sin asignar'}`;
    if (!courierMap.has(cleanKey)) {
      courierMap.set(cleanKey, {
        key: cleanKey,
        nombre: nombre || 'Domiciliario',
        efectivo: 0,
        transferencia: 0,
        datafono: 0,
        otros: 0,
        totalRecaudado: 0,
        credito: 0,
        entregasConfirmadas: 0,
        entregasPendientes: 0,
        valorPedidos: 0,
        movimientosCount: 0
      });
    }
    return courierMap.get(cleanKey);
  };

  const ensureDispatcherRow = (nombre, rol) => {
    const cleanName = String(nombre || 'Bodega').trim() || 'Bodega';
    const cleanRole = String(rol || 'Despachador').trim() || 'Despachador';
    const key = cleanName.toLowerCase();
    if (!dispatcherMap.has(key)) {
      dispatcherMap.set(key, {
        key,
        nombre: cleanName,
        rol: cleanRole,
        ingresosEfectivo: 0,
        ingresosTransferencia: 0,
        ingresosDatafono: 0,
        ingresosOtros: 0,
        totalIngresos: 0,
        egresosEfectivo: 0,
        egresosTransferencia: 0,
        egresosDatafono: 0,
        egresosOtros: 0,
        totalEgresos: 0,
        netoEfectivo: 0,
        netoTotal: 0,
        despachosRegistrados: 0,
        movimientosCount: 0
      });
    } else if (cleanRole === 'Administrador') {
      dispatcherMap.get(key).rol = 'Administrador';
    }
    return dispatcherMap.get(key);
  };

  const addSplit = (target, split, sign = 1) => {
    target.efectivo += sign * split.efectivo;
    target.transferencia += sign * split.transferencia;
    target.datafono += sign * split.datafono;
    target.otros += sign * split.otros;
    target.total += sign * split.total;
  };

  for (const m of Array.isArray(movements) ? movements : []) {
    if (!m?.fecha) continue;
    const mDateKey = getBogotaDateKey(new Date(m.fecha));
    if (mDateKey !== targetKey) continue;

    const tipo = String(m.tipo || '');
    const isInflow =
      tipo === 'VENTA' ||
      (tipo === 'ABONO_CLIENTE' && m.medioPago !== 'Saldo a Favor') ||
      tipo === 'SALDO_A_FAVOR' ||
      tipo === 'AJUSTE_PEDIDO';
    const isOutflow =
      tipo === 'GASTO_OPERATIVO' || tipo === 'COMPRA_PROVEEDOR' || tipo === 'ABONO_PROVEEDOR';
    const isAnnulment = tipo === 'ANULACION';

    if (!isInflow && !isOutflow && !isAnnulment) continue;
    movementsCount += 1;

    const rawSplit = extractCashChannelSplit(m);

    if (isOutflow) {
      const absSplit = {
        efectivo: Math.abs(rawSplit.efectivo),
        transferencia: Math.abs(rawSplit.transferencia),
        datafono: Math.abs(rawSplit.datafono),
        otros: Math.abs(rawSplit.otros),
        total: Math.abs(rawSplit.total)
      };
      addSplit(egresos, absSplit, 1);
      const disp = ensureDispatcherRow(m.usuario, m.rol || 'Administrador');
      disp.egresosEfectivo += absSplit.efectivo;
      disp.egresosTransferencia += absSplit.transferencia;
      disp.egresosDatafono += absSplit.datafono;
      disp.egresosOtros += absSplit.otros;
      disp.totalEgresos += absSplit.total;
      disp.movimientosCount += 1;
      continue;
    }

    const sign = isAnnulment ? -1 : 1;
    if (isAnnulment) {
      addSplit(anulaciones, rawSplit, 1);
    }
    addSplit(ingresos, rawSplit, sign);

    const linkedOrder = m.referenciaId ? ordersById.get(m.referenciaId) : null;
    const isCourierCollection =
      m.rol === 'Domiciliario' ||
      Boolean(
        linkedOrder &&
          linkedOrder.tipoEntrega === 'DOMICILIARIO' &&
          linkedOrder.domiciliario &&
          m.id !== linkedOrder.movimientoId &&
          (tipo === 'VENTA' || tipo === 'SALDO_A_FAVOR' || tipo === 'AJUSTE_PEDIDO')
      );

    if (isCourierCollection) {
      const courierId = linkedOrder?.domiciliarioId || `name:${m.usuario || 'Domiciliario'}`;
      const courierName =
        m.rol === 'Domiciliario'
          ? m.usuario || linkedOrder?.domiciliario || 'Domiciliario'
          : linkedOrder?.domiciliario || m.usuario || 'Domiciliario';
      const cRow = ensureCourierRow(courierId, courierName);
      cRow.efectivo += sign * rawSplit.efectivo;
      cRow.transferencia += sign * rawSplit.transferencia;
      cRow.datafono += sign * rawSplit.datafono;
      cRow.otros += sign * rawSplit.otros;
      cRow.totalRecaudado += sign * rawSplit.total;
      cRow.movimientosCount += 1;
    } else {
      const disp = ensureDispatcherRow(m.usuario, m.rol || 'Despachador');
      disp.ingresosEfectivo += sign * rawSplit.efectivo;
      disp.ingresosTransferencia += sign * rawSplit.transferencia;
      disp.ingresosDatafono += sign * rawSplit.datafono;
      disp.ingresosOtros += sign * rawSplit.otros;
      disp.totalIngresos += sign * rawSplit.total;
      disp.movimientosCount += 1;
    }
  }

  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o || o.estado === 'Anulado') continue;
    const createdKey = o.fecha ? getBogotaDateKey(new Date(o.fecha)) : '';
    const deliveredKey = o.fechaEntrega ? getBogotaDateKey(new Date(o.fechaEntrega)) : '';

    if (createdKey === targetKey) {
      totalOrdersDay += 1;
      const pendingCredit = Math.max(0, Math.round(Number(o.saldoPendiente) || 0));
      const appliedFavor = Math.max(0, Math.round(Number(o.saldoAFavorAplicado) || 0));
      creditoOtorgado += pendingCredit;
      saldoAFavorAplicado += appliedFavor;

      if (o.despachador) {
        const disp = ensureDispatcherRow(o.despachador, 'Despachador');
        disp.despachosRegistrados += 1;
      }

      if (o.estado === 'Pendiente' || o.estado === 'En Ruta') {
        pendingOrdersDay += 1;
        if (o.tipoEntrega === 'DOMICILIARIO' && (o.domiciliarioId || o.domiciliario)) {
          const cRow = ensureCourierRow(o.domiciliarioId || `name:${o.domiciliario}`, o.domiciliario);
          cRow.entregasPendientes += 1;
        }
      }
    }

    if (o.estado === 'Entregado' && (deliveredKey === targetKey || (!deliveredKey && createdKey === targetKey))) {
      deliveredOrdersDay += 1;
      if (o.tipoEntrega === 'DOMICILIARIO' && (o.domiciliarioId || o.domiciliario)) {
        const cRow = ensureCourierRow(o.domiciliarioId || `name:${o.domiciliario}`, o.domiciliario);
        cRow.entregasConfirmadas += 1;
        cRow.valorPedidos += Math.round(Number(o.total) || 0);
        cRow.credito += Math.max(0, Math.round(Number(o.saldoPendiente) || 0));
      }
    }
  }

  const neto = {
    efectivo: ingresos.efectivo - egresos.efectivo,
    transferencia: ingresos.transferencia - egresos.transferencia,
    datafono: ingresos.datafono - egresos.datafono,
    otros: ingresos.otros - egresos.otros,
    total: ingresos.total - egresos.total
  };

  const byCourier = Array.from(courierMap.values()).sort(
    (a, b) => b.efectivo - a.efectivo || b.totalRecaudado - a.totalRecaudado
  );

  const byDispatcher = Array.from(dispatcherMap.values())
    .map((row) => ({
      ...row,
      netoEfectivo: row.ingresosEfectivo - row.egresosEfectivo,
      netoTotal: row.totalIngresos - row.totalEgresos
    }))
    .sort((a, b) => b.totalIngresos - a.totalIngresos || b.totalEgresos - a.totalEgresos);

  return {
    dateKey: targetKey,
    dateLabel: formatShortBogotaDateKey(targetKey),
    ingresos,
    egresos,
    anulaciones,
    neto,
    creditoOtorgado,
    saldoAFavorAplicado,
    totalOrdersDay,
    deliveredOrdersDay,
    pendingOrdersDay,
    movementsCount,
    byCourier,
    byDispatcher
  };
};

export const buildDailyCashCloseTextSummary = (
  report,
  {
    nombreBodega = 'FERCO FARMA',
    countedCash = null,
    countedTransfer = null,
    countedDatafono = null
  } = {}
) => {
  if (!report) return '';
  const lines = [
    `*CIERRE Y ARQUEO DE CAJA · ${nombreBodega}*`,
    `Fecha: ${report.dateLabel} (${report.dateKey})`,
    `Pedidos del día: ${report.totalOrdersDay} (${report.deliveredOrdersDay} entregados, ${report.pendingOrdersDay} pendientes)`,
    '',
    '*1. RESUMEN POR MEDIO DE PAGO*',
    `• Efectivo: Ingresos ${formatCOP(report.ingresos.efectivo)} | Egresos -${formatCOP(report.egresos.efectivo)} | Neto ${formatCOP(report.neto.efectivo)}`,
    `• Transferencia: Ingresos ${formatCOP(report.ingresos.transferencia)} | Egresos -${formatCOP(report.egresos.transferencia)} | Neto ${formatCOP(report.neto.transferencia)}`,
    `• Datáfono: Ingresos ${formatCOP(report.ingresos.datafono)} | Egresos -${formatCOP(report.egresos.datafono)} | Neto ${formatCOP(report.neto.datafono)}`,
    `• TOTAL RECAUDADO: ${formatCOP(report.ingresos.total)} | EGRESOS: -${formatCOP(report.egresos.total)} | NETO CAJA: ${formatCOP(report.neto.total)}`
  ];

  if (report.creditoOtorgado > 0 || report.saldoAFavorAplicado > 0) {
    lines.push(
      `• Informativo: Crédito otorgado ${formatCOP(report.creditoOtorgado)} | Saldo a favor aplicado ${formatCOP(report.saldoAFavorAplicado)}`
    );
  }

  const hasCount =
    countedCash !== null || countedTransfer !== null || countedDatafono !== null;
  if (hasCount) {
    lines.push('', '*2. ARQUEO FÍSICO VS SISTEMA*');
    if (countedCash !== null) {
      const diff = Math.round(countedCash) - report.neto.efectivo;
      lines.push(
        `• Efectivo contado: ${formatCOP(countedCash)} (Dif: ${diff >= 0 ? '+' : ''}${formatCOP(diff)})`
      );
    }
    if (countedTransfer !== null) {
      const diff = Math.round(countedTransfer) - report.neto.transferencia;
      lines.push(
        `• Transferencia verificada: ${formatCOP(countedTransfer)} (Dif: ${diff >= 0 ? '+' : ''}${formatCOP(diff)})`
      );
    }
    if (countedDatafono !== null) {
      const diff = Math.round(countedDatafono) - report.neto.datafono;
      lines.push(
        `• Datáfono verificado: ${formatCOP(countedDatafono)} (Dif: ${diff >= 0 ? '+' : ''}${formatCOP(diff)})`
      );
    }
  }

  if (report.byCourier.length > 0) {
    lines.push('', '*3. RECAUDO POR DOMICILIARIO*');
    report.byCourier.forEach((c) => {
      lines.push(
        `• ${c.nombre}: Efec ${formatCOP(c.efectivo)} | Transf ${formatCOP(c.transferencia)} | Datáf ${formatCOP(c.datafono)} | Total ${formatCOP(c.totalRecaudado)} (${c.entregasConfirmadas} ent.)`
      );
    });
  }

  if (report.byDispatcher.length > 0) {
    lines.push('', '*4. MOVIMIENTO POR DESPACHADOR / BODEGA*');
    report.byDispatcher.forEach((d) => {
      lines.push(
        `• ${d.nombre} (${d.rol}): Ing ${formatCOP(d.totalIngresos)} (Efec ${formatCOP(d.ingresosEfectivo)}) | Egr -${formatCOP(d.totalEgresos)} | Neto ${formatCOP(d.netoTotal)}`
      );
    });
  }

  return lines.join('\n');
};

export const isDomiExtraSettlement = (settlement) =>
  Boolean(
    settlement &&
      (settlement.tipoLiquidacion === 'DOMI_EXTRA' ||
        settlement.esDomiExtra === true ||
        String(settlement.consecutivo || '').startsWith('EXT-'))
  );






