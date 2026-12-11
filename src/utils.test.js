import { describe, expect, it } from 'vitest';
import {
  buildCsvContent,
  calcularRepartoFinanciero,
  calculatePosTotals,
  compareByDateDesc,
  computeFinancialKpis,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  isWithinPeriod,
  nextConsecutivo
} from './utils';

describe('calcularRepartoFinanciero', () => {
  it('separa reposición, operación y utilidad y conserva el total', () => {
    const result = calcularRepartoFinanciero(216000, 144000, 60);
    expect(result).toEqual({
      costoReposicion: 144000,
      margenBruto: 72000,
      montoOperativo: 43200,
      montoUtilidad: 28800
    });
    expect(result.costoReposicion + result.montoOperativo + result.montoUtilidad).toBe(216000);
  });
  it('limita la reposición al ingreso recaudado', () => {
    expect(calcularRepartoFinanciero(100, 500, 60)).toEqual({
      costoReposicion: 100,
      margenBruto: 0,
      montoOperativo: 0,
      montoUtilidad: 0
    });
  });
  it('recorta valores negativos y porcentajes fuera de rango', () => {
    expect(calcularRepartoFinanciero(-10, -5, 130)).toEqual({
      costoReposicion: 0,
      margenBruto: 0,
      montoOperativo: 0,
      montoUtilidad: 0
    });
    expect(calcularRepartoFinanciero(100, 20, 150)).toEqual({
      costoReposicion: 20,
      margenBruto: 80,
      montoOperativo: 80,
      montoUtilidad: 0
    });
  });
  it('tolera entradas no numéricas', () => {
    expect(calcularRepartoFinanciero('x', undefined, NaN)).toEqual({
      costoReposicion: 0,
      margenBruto: 0,
      montoOperativo: 0,
      montoUtilidad: 0
    });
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
      costoReposicion: 0,
      margenBruto: 0,
      montoOperativo: 0,
      montoUtilidad: 0
    });
    expect(calcularRepartoFinanciero(1000, 200, 0)).toEqual({
      costoReposicion: 200,
      margenBruto: 800,
      montoOperativo: 0,
      montoUtilidad: 800
    });
    expect(calcularRepartoFinanciero(1000, 200, 100)).toEqual({
      costoReposicion: 200,
      margenBruto: 800,
      montoOperativo: 800,
      montoUtilidad: 0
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

describe('calculatePosTotals', () => {
  const sampleCart = [
    { precioUnitario: 10000, costoUnitario: 6000, cantidad: 2 },
    { precioUnitario: 5000, costoUnitario: 3000, cantidad: 1 }
  ];

  it('calcula tarifa especial, descuento único y costo de domicilio correctamente', () => {
    const res = calculatePosTotals({
      cart: sampleCart,
      client: { tarifaTipo: 'Especial', descuentoFijo: 10 },
      descuentoUnicoTipo: 'MONTO',
      descuentoUnicoValor: 2500,
      domicilioCosto: 3000,
      medioPago: 'Mixto',
      abonoInicial: 10000
    });
    expect(res).toEqual({
      subtotal: 25000,
      costoTotalMercancia: 15000,
      descuentoTarifa: 2500,
      baseTrasTarifa: 22500,
      descuentoUnico: 2500,
      domicilioCosto: 3000,
      totalFinal: 23000,
      montoPagadoHoy: 10000,
      saldoCredito: 13000
    });
  });

  it('recorta valores negativos de domicilio, descuento y abono inicial', () => {
    const res = calculatePosTotals({
      cart: sampleCart,
      descuentoUnicoTipo: 'PCT',
      descuentoUnicoValor: -50,
      domicilioCosto: -4000,
      medioPago: 'Mixto',
      abonoInicial: -1000
    });
    expect(res.descuentoUnico).toBe(0);
    expect(res.domicilioCosto).toBe(0);
    expect(res.totalFinal).toBe(25000);
    expect(res.montoPagadoHoy).toBe(0);
    expect(res.saldoCredito).toBe(25000);
  });

  it('asigna pago cero en crédito y total en contado', () => {
    const credito = calculatePosTotals({ cart: sampleCart, medioPago: 'Crédito', abonoInicial: 99999 });
    expect(credito.montoPagadoHoy).toBe(0);
    expect(credito.saldoCredito).toBe(25000);

    const efectivo = calculatePosTotals({ cart: sampleCart, medioPago: 'Efectivo' });
    expect(efectivo.montoPagadoHoy).toBe(25000);
    expect(efectivo.saldoCredito).toBe(0);
  });

  it('redondea precios fraccionarios a enteros exactos compatibles con calcularRepartoFinanciero', () => {
    const res = calculatePosTotals({
      cart: [{ precioUnitario: 100.4, costoUnitario: 50.6, cantidad: 3 }],
      medioPago: 'Efectivo'
    });
    expect(Number.isInteger(res.subtotal)).toBe(true);
    expect(Number.isInteger(res.costoTotalMercancia)).toBe(true);
    expect(Number.isInteger(res.totalFinal)).toBe(true);
    const split = calcularRepartoFinanciero(res.montoPagadoHoy, res.costoTotalMercancia, 60);
    expect(split.costoReposicion + split.montoOperativo + split.montoUtilidad).toBe(
      res.montoPagadoHoy
    );
  });
});

describe('computeFinancialKpis', () => {
  it('agrega ingresos, gastos, compras, anulaciones y saldos CxC/CxP', () => {
    const movements = [
      {
        tipo: 'VENTA',
        monto: 100000,
        costoReposicion: 60000,
        montoOperativo: 24000,
        montoUtilidad: 16000,
        medioPago: 'Efectivo'
      },
      {
        tipo: 'ABONO_CLIENTE',
        monto: 50000,
        costoReposicion: 35000,
        montoOperativo: 9000,
        montoUtilidad: 6000,
        medioPago: 'Transferencia'
      },
      { tipo: 'GASTO_OPERATIVO', monto: 10000 },
      { tipo: 'COMPRA_PROVEEDOR', monto: 20000 },
      {
        tipo: 'ANULACION',
        monto: 20000,
        costoReposicion: 12000,
        montoOperativo: 4800,
        montoUtilidad: 3200,
        medioPago: 'Efectivo'
      }
    ];
    const clients = [{ saldoCxC: 30000 }, { saldoCxC: 15000 }];
    const suppliers = [{ saldoCxP: 45000 }];

    expect(computeFinancialKpis(movements, clients, suppliers)).toEqual({
      ingresosRecaudados: 130000,
      fondoReposicion: 63000,
      bolsaOperativa: 18200,
      bolsaUtilidades: 18800,
      gastosOperativos: 10000,
      recaudoEfectivo: 80000,
      recaudoTransferencia: 50000,
      totalCxC: 45000,
      totalCxP: 45000
    });
  });
});

describe('buildCsvContent, compareByDateDesc, nextConsecutivo y formatFirestoreError', () => {
  it('genera CSV seguro con BOM, comillas escapadas y protección contra fórmulas', () => {
    const csv = buildCsvContent(['Nombre', 'Detalle', 'Monto'], [
      ['=CMD()', 'Nota "especial"', 15000],
      ['+SUM(A1)', 'Cliente normal', -500]
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"\'=CMD()"');
    expect(csv).toContain('"Nota ""especial"""');
    expect(csv).toContain('"\'+SUM(A1)"');
    expect(csv).toContain('"-500"');
  });

  it('ordena fechas de más reciente a más antigua tolerando fechas faltantes', () => {
    const items = [
      { id: 'old', fecha: '2026-01-01T10:00:00Z' },
      { id: 'missing' },
      { id: 'new', fecha: '2026-12-10T10:00:00Z' }
    ];
    expect(items.sort(compareByDateDesc).map((i) => i.id)).toEqual(['new', 'old', 'missing']);
  });

  it('genera consecutivos únicos con el prefijo esperado', () => {
    const a = nextConsecutivo('des');
    const b = nextConsecutivo('des');
    expect(a).toMatch(/^DES-\d{14}-[A-Z0-9]{12}$/);
    expect(a).not.toBe(b);
  });

  it('traduce códigos comunes de Firebase Auth y Firestore', () => {
    expect(formatFirestoreError({ code: 'auth/invalid-credential' })).toContain('Correo o contraseña');
    expect(formatFirestoreError({ code: 'permission-denied' })).toContain('permisos');
    expect(formatFirestoreError({ message: 'Error personalizado' })).toBe('Error personalizado');
    expect(formatFirestoreError(null, 'Fallo genérico')).toBe('Fallo genérico');
  });
});
