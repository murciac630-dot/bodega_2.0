const BUSINESS_TIME_ZONE = 'America/Bogota';

const datePartsInBogota = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
};

export const formatCOP = (value) => {
  const parsed = Number(value);
  const amount = Number.isFinite(parsed) ? Math.round(parsed) : 0;
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(amount);
};

export const formatDateTime = (isoString) => {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('es-CO', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
  });
};

export const isWithinPeriod = (isoString, period, now = new Date()) => {
  if (period === 'ALL') return true;
  if (!isoString) return false;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime()) || Number.isNaN(now.getTime())) return false;
  if (period === 'TODAY') {
    const dateParts = datePartsInBogota(date);
    const nowParts = datePartsInBogota(now);
    return dateParts.year === nowParts.year
      && dateParts.month === nowParts.month
      && dateParts.day === nowParts.day;
  }
  if (period === '7D') {
    const sevenDaysAgo = now.getTime() - (7 * 24 * 60 * 60 * 1000);
    return date.getTime() >= sevenDaysAgo && date.getTime() <= now.getTime();
  }
  if (period === 'MONTH') {
    const dateParts = datePartsInBogota(date);
    const nowParts = datePartsInBogota(now);
    return dateParts.month === nowParts.month && dateParts.year === nowParts.year;
  }
  return true;
};

export const calcularRepartoFinanciero = (montoRecaudado, costoReposicionProporcional, pctOperativo) => {
  const ingresoParsed = Number(montoRecaudado);
  const costoParsed = Number(costoReposicionProporcional);
  const pctParsed = Number(pctOperativo);
  const ingreso = Math.max(0, Math.round(Number.isFinite(ingresoParsed) ? ingresoParsed : 0));
  const reposicion = Math.min(ingreso, Math.max(0, Math.round(Number.isFinite(costoParsed) ? costoParsed : 0)));
  const margenBruto = ingreso - reposicion;
  const pct = Math.min(100, Math.max(0, Number.isFinite(pctParsed) ? pctParsed : 0));
  const montoOperativo = Math.round(margenBruto * (pct / 100));
  const montoUtilidad = margenBruto - montoOperativo;
  return { costoReposicion: reposicion, margenBruto, montoOperativo, montoUtilidad };
};
