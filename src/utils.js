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
  const code = typeof err.code === 'string' ? err.code : '';
  if (code && FIREBASE_ERROR_MESSAGES[code]) {
    if (code === 'permission-denied') {
      return context
        ? `${FIREBASE_ERROR_MESSAGES[code]} (${context} · ${APP_VERSION})`
        : `${FIREBASE_ERROR_MESSAGES[code]} (${APP_VERSION})`;
    }
    return FIREBASE_ERROR_MESSAGES[code];
  }
  return err.message || fallback;
};

export const computeFinancialKpis = (movements = [], clients = [], suppliers = []) => {
  let ingresosRecaudados = 0;
  let fondoReposicion = 0;
  let bolsaOperativa = 0;
  let bolsaUtilidades = 0;
  let gastosOperativos = 0;
  let recaudoEfectivo = 0;
  let recaudoTransferencia = 0;

  for (const m of movements) {
    const monto = Number(m.monto) || 0;
    const reposicion = Number(m.costoReposicion) || 0;
    const operativo = Number(m.montoOperativo) || 0;
    const utilidad = Number(m.montoUtilidad) || 0;

    if (m.tipo === 'VENTA' || m.tipo === 'ABONO_CLIENTE') {
      ingresosRecaudados += monto;
      fondoReposicion += reposicion;
      bolsaOperativa += operativo;
      bolsaUtilidades += utilidad;
      if (m.medioPago === 'Efectivo') recaudoEfectivo += monto;
      if (m.medioPago === 'Transferencia') recaudoTransferencia += monto;
    } else if (m.tipo === 'SALDO_A_FAVOR') {
      ingresosRecaudados += monto;
      if (m.medioPago === 'Efectivo') recaudoEfectivo += monto;
      if (m.medioPago === 'Transferencia') recaudoTransferencia += monto;
    } else if (m.tipo === 'AJUSTE_PEDIDO') {
      ingresosRecaudados += monto;
      fondoReposicion += reposicion;
      bolsaOperativa += operativo;
      bolsaUtilidades += utilidad;
      recaudoEfectivo += Number(m.deltaEfectivo) || 0;
      recaudoTransferencia += Number(m.deltaTransferencia) || 0;
    } else if (m.tipo === 'GASTO_OPERATIVO') {
      gastosOperativos += monto;
      bolsaOperativa -= monto;
    } else if (m.tipo === 'COMPRA_PROVEEDOR' || m.tipo === 'ABONO_PROVEEDOR') {
      fondoReposicion -= monto;
    } else if (m.tipo === 'ANULACION') {
      ingresosRecaudados -= monto;
      fondoReposicion -= reposicion;
      bolsaOperativa -= operativo;
      bolsaUtilidades -= utilidad;
      if (m.deltaEfectivo !== undefined || m.deltaTransferencia !== undefined) {
        recaudoEfectivo -= Number(m.deltaEfectivo) || 0;
        recaudoTransferencia -= Number(m.deltaTransferencia) || 0;
      } else {
        if (m.medioPago === 'Efectivo') recaudoEfectivo -= monto;
        if (m.medioPago === 'Transferencia') recaudoTransferencia -= monto;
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

  const rawSaldoAFavor =
    usarSaldoAFavor && client ? Math.max(0, Math.round(Number(client.saldoAFavor) || 0)) : 0;
  const saldoAFavorDisponible = Number.isFinite(rawSaldoAFavor) ? rawSaldoAFavor : 0;
  const saldoAFavorAplicado = Math.min(totalFinal, saldoAFavorDisponible);
  const saldoAFavorRestante = Math.max(0, saldoAFavorDisponible - saldoAFavorAplicado);
  const totalACobrar = Math.max(0, totalFinal - saldoAFavorAplicado);

  const rawAbono = Number(abonoInicial);
  const safeAbono = Number.isFinite(rawAbono) ? Math.max(0, Math.round(rawAbono)) : 0;

  const montoPagadoHoy =
    medioPago === 'Crédito'
      ? 0
      : medioPago === 'Mixto'
        ? Math.min(totalACobrar, safeAbono)
        : totalACobrar;

  const saldoCredito = Math.max(0, totalACobrar - montoPagadoHoy);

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
    totalACobrar,
    montoPagadoHoy,
    saldoCredito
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

export const computeCourierRouteMap = (orders = []) => {
  const grouped = new Map();
  for (const order of orders) {
    if (!order?.domiciliarioId || !isActiveDeliveryOrder(order)) continue;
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
  const medioEsperado = rawMedio === 'Mixto' ? 'Efectivo' : rawMedio;
  return {
    type: 'COBRAR_TOTAL',
    label: medioEsperado === 'Transferencia' ? 'COBRAR TRANSFERENCIA' : 'COBRAR EN ENTREGA',
    amount,
    medioEsperado,
    description:
      medioEsperado === 'Transferencia'
        ? `Cobrar ${formatCOP(amount)} por transferencia y adjuntar foto del soporte.`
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
    (s) => s.domiciliarioId === courierId && s.estado !== 'LIQUIDADO' && !s.liquidacionId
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
  if (Number(order.saldoPendiente) > 0) {
    lines.push(`Saldo Pendiente: ${formatCOP(order.saldoPendiente)}`);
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

const parseOptionalInt = (raw, fallback = null) => {
  if (raw === '' || raw === null || raw === undefined) return fallback;
  const num = Number(String(raw).replace(/,/g, '.'));
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) return NaN;
  return num;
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
    stockMode = 'replace'
  } = {}
) => {
  const toCreate = [];
  const toUpdate = [];
  const errors = [];

  if (type === 'suppliers' && !isAdmin) {
    return {
      toCreate,
      toUpdate,
      errors: [{ rowNumber: 0, message: 'Solo el Administrador puede importar proveedores.' }]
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
        const stockInput = parseOptionalInt(rawStock, stockMode === 'add' ? 0 : Number(existing.stock) || 0);
        const minStock = parseOptionalInt(rawMinStock, Number(existing.minStock) || 5);

        if ([costo, precio, stockInput, minStock].some(Number.isNaN)) {
          errors.push({
            rowNumber,
            message: `Valores numéricos inválidos para "${nombre}" (costo, precio, stock o minStock).`
          });
          return;
        }

        const currentStock = Number(existing.stock) || 0;
        const nextStock = stockMode === 'add' ? currentStock + stockInput : stockInput;

        toUpdate.push({
          id: existing.id,
          currentStock,
          payload: {
            sku: sku || existing.sku || '',
            nombre,
            costo,
            precio,
            stock: nextStock,
            minStock,
            activo: existing.activo !== false
          }
        });
      } else {
        const costo = isAdmin ? parseOptionalMoney(rawCosto, 0) : 0;
        const precio = parseOptionalMoney(rawPrecio, 0);
        const stock = parseOptionalInt(rawStock, 0);
        const minStock = parseOptionalInt(rawMinStock, 5);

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
        toUpdate.push({
          id: existing.id,
          payload: {
            nombre,
            telefono: telefono || existing.telefono || '',
            direccion: direccion || existing.direccion || '',
            ubicacionUrl: cleanUrl || existing.ubicacionUrl || '',
            tarifaTipo,
            descuentoFijo: descuentoParsed,
            limiteCredito
          }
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
        toUpdate.push({
          id: existing.id,
          payload: {
            nombre,
            contacto: contacto || existing.contacto || '',
            telefono: telefono || existing.telefono || ''
          }
        });
      } else {
        const newSupplier = { nombre, contacto, telefono, saldoCxP: 0 };
        toCreate.push(newSupplier);
        supplierByName.set(normalizeTextKey(nombre), newSupplier);
      }
    }
  });

  return { toCreate, toUpdate, errors };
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

export const parseScheduleImportRows = (rawRows = [], staffList = []) => {
  const activeStaff = staffList.filter(
    (member) =>
      member.activo !== false &&
      (member.rol === 'Despachador' || member.rol === 'Domiciliario')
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
      dias[day.key] = String(
        pickField(row, DAY_HEADER_ALIASES[day.key] || [day.key])
      ).trim();
    }
    const notas = String(pickField(row, ['notas', 'nota', 'observaciones'])).trim();

    matched.push({
      uid: member.uid,
      nombre: member.nombre,
      rol: member.rol,
      dias,
      notas
    });
  });

  const hasExtendedDays = matched.some(
    (entry) => Boolean(entry.dias.lunes) || Boolean(entry.dias.martes)
  );

  return { matched, unmatched, hasExtendedDays };
};
