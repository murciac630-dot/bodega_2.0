import { describe, expect, it } from 'vitest';
import { calcularRepartoFinanciero, formatCOP, formatDateTime, isWithinPeriod } from './utils';

describe('calcularRepartoFinanciero', () => {
  it('separa reposición, operación y utilidad y conserva el total', () => {
    const result = calcularRepartoFinanciero(216000, 144000, 60);
    expect(result).toEqual({ costoReposicion: 144000, margenBruto: 72000, montoOperativo: 43200, montoUtilidad: 28800 });
    expect(result.costoReposicion + result.montoOperativo + result.montoUtilidad).toBe(216000);
  });
  it('limita la reposición al ingreso recaudado', () => {
    expect(calcularRepartoFinanciero(100, 500, 60)).toEqual({ costoReposicion: 100, margenBruto: 0, montoOperativo: 0, montoUtilidad: 0 });
  });
  it('recorta valores negativos y porcentajes fuera de rango', () => {
    expect(calcularRepartoFinanciero(-10, -5, 130)).toEqual({ costoReposicion: 0, margenBruto: 0, montoOperativo: 0, montoUtilidad: 0 });
    expect(calcularRepartoFinanciero(100, 20, 150)).toEqual({ costoReposicion: 20, margenBruto: 80, montoOperativo: 80, montoUtilidad: 0 });
  });
  it('tolera entradas no numéricas', () => {
    expect(calcularRepartoFinanciero('x', undefined, NaN)).toEqual({ costoReposicion: 0, margenBruto: 0, montoOperativo: 0, montoUtilidad: 0 });
  });
});

describe('isWithinPeriod', () => {
  const now = new Date('2026-12-10T12:00:00-05:00');
  it('acepta el día actual y rechaza un día anterior', () => {
    expect(isWithinPeriod('2026-12-10T08:00:00-05:00', 'TODAY', now)).toBe(true);
    expect(isWithinPeriod('2026-12-09T23:59:00-05:00', 'TODAY', now)).toBe(false);
  });
  it('incluye el límite de 7 días y excluye fechas futuras', () => {
    expect(isWithinPeriod('2026-12-03T12:00:00-05:00', '7D', now)).toBe(true);
    expect(isWithinPeriod('2026-12-11T12:00:00-05:00', '7D', now)).toBe(false);
  });
  it('filtra por mes y rechaza fechas inválidas', () => {
    expect(isWithinPeriod('2026-12-01T00:00:00-05:00', 'MONTH', now)).toBe(true);
    expect(isWithinPeriod('not-a-date', 'MONTH', now)).toBe(false);
  });
  it('el periodo ALL incluye registros históricos sin fecha', () => {
    expect(isWithinPeriod(null, 'ALL', now)).toBe(true);
  });
});

describe('formatters', () => {
  it('formatea COP sin decimales y tolera valores inválidos', () => {
    expect(formatCOP(12500)).toContain('12.500');
    expect(formatCOP('bad')).toContain('0');
  });
  it('devuelve guion para fecha ausente o inválida', () => {
    expect(formatDateTime('')).toBe('-');
    expect(formatDateTime('bad-date')).toBe('-');
  });
});

describe('casos límite y regresiones de fecha / reparto', () => {
  it('mantiene el reparto cuando el margen es cero y acepta porcentajes extremos', () => {
    expect(calcularRepartoFinanciero(0, 0, 0)).toEqual({
      costoReposicion: 0, margenBruto: 0, montoOperativo: 0, montoUtilidad: 0
    });
    expect(calcularRepartoFinanciero(1000, 200, 0)).toEqual({
      costoReposicion: 200, margenBruto: 800, montoOperativo: 0, montoUtilidad: 800
    });
    expect(calcularRepartoFinanciero(1000, 200, 100)).toEqual({
      costoReposicion: 200, margenBruto: 800, montoOperativo: 800, montoUtilidad: 0
    });
  });

  it('redondea valores fraccionarios sin perder la igualdad del reparto', () => {
    const result = calcularRepartoFinanciero(100.6, 20.4, 33.33);
    expect(result.costoReposicion + result.montoOperativo + result.montoUtilidad).toBe(101);
  });

  it('calcula HOY en America/Bogota y no confunde el cambio de día UTC', () => {
    const now = new Date('2026-12-10T00:30:00-05:00');
    expect(isWithinPeriod('2026-12-10T00:05:00-05:00', 'TODAY', now)).toBe(true);
    expect(isWithinPeriod('2026-12-09T23:59:00-05:00', 'TODAY', now)).toBe(false);
  });

  it('incluye exactamente el límite de siete días y excluye un milisegundo anterior', () => {
    const now = new Date('2026-12-10T12:00:00-05:00');
    const boundary = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    expect(isWithinPeriod(boundary.toISOString(), '7D', now)).toBe(true);
    expect(isWithinPeriod(new Date(boundary.getTime() - 1).toISOString(), '7D', now)).toBe(false);
  });

  it('filtra correctamente el cambio de año en el período mensual', () => {
    const now = new Date('2027-01-01T00:15:00-05:00');
    expect(isWithinPeriod('2027-01-31T23:59:59-05:00', 'MONTH', now)).toBe(true);
    expect(isWithinPeriod('2026-12-31T23:59:59-05:00', 'MONTH', now)).toBe(false);
  });
});
