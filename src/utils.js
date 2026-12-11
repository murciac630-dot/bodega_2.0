const BUSINESS_TIME_ZONE = 'America/Bogota';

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
  const timeA = Date.parse(a?.fecha) || 0;
  const timeB = Date.parse(b?.fecha) || 0;
  return timeB - timeA;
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

export const formatFirestoreError = (err, fallback = 'Ocurrió un error inesperado') => {
  if (!err) return fallback;
  const code = typeof err.code === 'string' ? err.code : '';
  if (code && FIREBASE_ERROR_MESSAGES[code]) {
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
      if (m.medioPago === 'Efectivo') recaudoEfectivo -= monto;
      if (m.medioPago === 'Transferencia') recaudoTransferencia -= monto;
    }
  }

  const totalCxC = clients.reduce((acc, c) => acc + (Number(c.saldoCxC) || 0), 0);
  const totalCxP = suppliers.reduce((acc, s) => acc + (Number(s.saldoCxP) || 0), 0);

  return {
    ingresosRecaudados,
    fondoReposicion,
    bolsaOperativa,
    bolsaUtilidades,
    gastosOperativos,
    recaudoEfectivo,
    recaudoTransferencia,
    totalCxC,
    totalCxP
  };
};

export const calculatePosTotals = ({
  cart = [],
  client = null,
  descuentoUnicoTipo = 'MONTO',
  descuentoUnicoValor = 0,
  domicilioCosto = 0,
  medioPago = 'Efectivo',
  abonoInicial = 0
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
  const safeDomicilio = Number.isFinite(rawDomicilio) ? Math.max(0, Math.round(rawDomicilio)) : 0;

  const totalFinal = Math.max(0, baseTrasTarifa - descuentoUnico + safeDomicilio);

  const rawAbono = Number(abonoInicial);
  const safeAbono = Number.isFinite(rawAbono) ? Math.max(0, Math.round(rawAbono)) : 0;

  const montoPagadoHoy =
    medioPago === 'Crédito'
      ? 0
      : medioPago === 'Mixto'
        ? Math.min(totalFinal, safeAbono)
        : totalFinal;

  const saldoCredito = Math.max(0, totalFinal - montoPagadoHoy);

  return {
    subtotal,
    costoTotalMercancia,
    descuentoTarifa,
    baseTrasTarifa,
    descuentoUnico,
    domicilioCosto: safeDomicilio,
    totalFinal,
    montoPagadoHoy,
    saldoCredito
  };
};
