import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  BULK_DISPATCH_TEMPLATE_HEADERS,
  CREDIT_ABONO_PAYMENT_METHODS,
  DAILY_SALES_GOAL_START_ISO,
  DEFAULT_DAILY_SALES_GOAL,
  DEFAULT_DISPATCH_CENTER,
  DEFAULT_DISPATCHER_HOURLY_RATE,
  DEFAULT_INACTIVITY_MINUTES,
  DELIVERY_PENDING_ALERT_INTERVAL_MINUTES,
  DISPATCHER_SHIFT_TYPE,
  STAFF_ROLES,
  SUPPLIER_EXPENSE_CATEGORY,
  addDaysToDateKey,
  allocateClientPaymentWithCreditPriority,
  allocateSurplusToClientAccounts,
  buildClientCreditStatement,
  buildClientWhatsAppChatUrl,
  buildCsvContent,
  buildDailyCashCloseTextSummary,
  buildEditedMovementPayload,
  buildMapsDirectionsUrl,
  buildMapsRouteFromOriginUrl,
  buildMergedClientProposal,
  buildNavigationAppUrl,
  buildOrderReassignmentPatch,
  buildOrderStatusTransitionPatch,
  buildPayrollAdvanceMovementPayload,
  buildSupplierSalesReport,
  buildWhatsAppAccountStatementText,
  buildWhatsAppReceiptText,
  buildWhatsAppUrl,
  calcularRepartoFinanciero,
  calculateCourierSettlement,
  calculateDispatcherSettlement,
  calculateDistanceMeters,
  calculatePosTotals,
  collectClientMergeReferences,
  collectDueDeliveryPendingAlerts,
  compareByDateDesc,
  compareClientsByNameDesc,
  compareOrdersForDeliveryRoute,
  compareProductsBySkuAsc,
  computeAdminStockDeduction,
  computeCompactedCourierRouteUpdates,
  computeCourierRouteMap,
  computeDailyCashCloseBreakdown,
  computeDailyGoalIncomeBreakdown,
  computeFinancialKpis,
  computeOrderCancelStockRestore,
  computeOrderEditStockDelta,
  computePayrollAdvanceDeduction,
  computeReindexedCourierRouteUpdates,
  computeStockReplenishment,
  convertQuickNotesToBulkRows,
  doesDeliveryConfirmationRequireProof,
  escapeHtml,
  evaluateDispatcherShift,
  evaluateEmployeeScheduleVsActual,
  filterClientSuggestions,
  findDuplicateClientGroups,
  findMatchingExistingClients,
  findScheduledShiftForDate,
  formatCOP,
  formatDateTime,
  formatDateTimeWithSeconds,
  formatDistanceMeters,
  formatFirestoreError,
  formatQuantity,
  formatScheduleWeekBanner,
  formatScheduleWeekOptionLabel,
  formatShiftDateWithWeekday,
  getAvailableNavigationApps,
  getBlockingCourierOrder,
  getBogotaDateRangeIso,
  getCourierDeliveryInstruction,
  getCourierOrderFlowState,
  getDailyGoalWindow,
  getDefaultShiftType,
  getDeliveryPendingAlertState,
  getMondayOfWeek,
  getMondayToTodayRange,
  getNavigationAppLabel,
  getNextCourierRoutePosition,
  getOrderExpectedDeliveryCollection,
  getOrderPaymentBreakdown,
  getPayrollAdvancePendingBalance,
  getPendingPayrollAdvances,
  getPreviousMondayWeekRange,
  getProductNetStock,
  getScheduleDays,
  getScheduleWeekStart,
  getUserAssignedRoles,
  isAppleMobileDevice,
  isDateKeyCoveredByRange,
  isDateKeyInRange,
  isDigitalPaymentMethod,
  isDomiExtraSettlement,
  isIsoInDateRange,
  isOrderAssignedToCourier,
  isPayrollAdvanceMovement,
  isReposicionExpense,
  isShiftPastAssignedSchedule,
  isShortenedOpaqueMapUrlWithoutAddress,
  isWithinPeriod,
  mergeDocsByIdDesc,
  nextConsecutivo,
  normalizePreferredNavigationApp,
  normalizeStaffRolesSelection,
  normalizeWhatsAppPhone,
  parseExpenseDescription,
  parseMultiWeekScheduleMatrix,
  parseQuantityInput,
  parseScheduleImportRows,
  parseScheduleTimeRange,
  pickRecommendedPrimaryClient,
  resolveInitialDispatchStatus,
  roundQuantity,
  sanitizeLocationUrl,
  staffHasRole,
  validateBulkDispatchRows,
  validateBulkImportRows
} from './utils';
import { buildActivityLogPayload, getDispatchCenter } from './utils/activityLog';
import { buildSafePngFilename } from './utils/exportPng';
import {
  MAX_PAYMENT_PROOFS_PER_ORDER,
  allocatePaymentProofDocIds,
  getOrderProofIds,
  isValidProofDataUrl
} from './utils/imageProof';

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
      domicilioCostoReferencia: 3000,
      costoDomicilioDespacho: 0,
      totalFinal: 23000,
      saldoAFavorDisponible: 0,
      saldoAFavorAplicado: 0,
      saldoAFavorRestante: 0,
      saldoAFavorBloqueadoPorCredito: false,
      totalACobrar: 23000,
      montoPagadoHoy: 10000,
      saldoCredito: 13000
    });
  });

  it('descuenta saldo a favor parcial y total en la siguiente compra solo cuando créditos (CxC) están en $0', () => {
    const partial = calculatePosTotals({
      cart: sampleCart,
      client: { tarifaTipo: 'Estándar', saldoCxC: 0, saldoAFavor: 7000 },
      medioPago: 'Efectivo'
    });
    expect(partial.totalFinal).toBe(25000);
    expect(partial.saldoAFavorAplicado).toBe(7000);
    expect(partial.saldoAFavorRestante).toBe(0);
    expect(partial.saldoAFavorBloqueadoPorCredito).toBe(false);
    expect(partial.totalACobrar).toBe(18000);
    expect(partial.montoPagadoHoy).toBe(18000);

    const fullCover = calculatePosTotals({
      cart: sampleCart,
      client: { tarifaTipo: 'Estándar', saldoCxC: 0, saldoAFavor: 40000 },
      medioPago: 'Efectivo'
    });
    expect(fullCover.saldoAFavorAplicado).toBe(25000);
    expect(fullCover.saldoAFavorRestante).toBe(15000);
    expect(fullCover.saldoAFavorBloqueadoPorCredito).toBe(false);
    expect(fullCover.totalACobrar).toBe(0);
    expect(fullCover.montoPagadoHoy).toBe(0);

    const skipped = calculatePosTotals({
      cart: sampleCart,
      client: { tarifaTipo: 'Estándar', saldoCxC: 0, saldoAFavor: 7000 },
      usarSaldoAFavor: false
    });
    expect(skipped.saldoAFavorAplicado).toBe(0);
    expect(skipped.saldoAFavorBloqueadoPorCredito).toBe(false);
    expect(skipped.totalACobrar).toBe(25000);

    // Regla estricta: si el cliente tiene deuda CxC pendiente, NO puede descontar saldo a favor en compras
    const blockedByDebt = calculatePosTotals({
      cart: sampleCart,
      client: { tarifaTipo: 'Estándar', saldoCxC: 15000, saldoAFavor: 20000 },
      usarSaldoAFavor: true,
      medioPago: 'Efectivo'
    });
    expect(blockedByDebt.saldoAFavorBloqueadoPorCredito).toBe(true);
    expect(blockedByDebt.saldoAFavorDisponible).toBe(0);
    expect(blockedByDebt.saldoAFavorAplicado).toBe(0);
    expect(blockedByDebt.totalACobrar).toBe(25000);
    expect(blockedByDebt.montoPagadoHoy).toBe(25000);
  });

  it('calcula correctamente Delivery App pagado por el cliente o desde despacho', () => {
    const clientPays = calculatePosTotals({
      cart: sampleCart,
      domicilioCosto: 8000,
      deliveryMode: 'DELIVERY_APP',
      deliveryAppPago: 'CLIENTE'
    });
    expect(clientPays.domicilioCosto).toBe(0);
    expect(clientPays.domicilioCostoReferencia).toBe(8000);
    expect(clientPays.costoDomicilioDespacho).toBe(0);
    expect(clientPays.totalFinal).toBe(25000);

    const officePaysCharged = calculatePosTotals({
      cart: sampleCart,
      domicilioCosto: 8000,
      deliveryMode: 'DELIVERY_APP',
      deliveryAppPago: 'DESPACHO',
      cobrarDomicilioDeliveryApp: true
    });
    expect(officePaysCharged.domicilioCosto).toBe(8000);
    expect(officePaysCharged.costoDomicilioDespacho).toBe(8000);
    expect(officePaysCharged.totalFinal).toBe(33000);

    const officePaysFree = calculatePosTotals({
      cart: sampleCart,
      domicilioCosto: 8000,
      deliveryMode: 'DELIVERY_APP',
      deliveryAppPago: 'DESPACHO',
      cobrarDomicilioDeliveryApp: false
    });
    expect(officePaysFree.domicilioCosto).toBe(0);
    expect(officePaysFree.costoDomicilioDespacho).toBe(8000);
    expect(officePaysFree.totalFinal).toBe(25000);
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
  it('agrega ingresos, gastos, compras, anulaciones y saldos CxC/CxP/a favor', () => {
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
      recaudoDatafono: 0,
      totalCxC: 45000,
      totalCxP: 45000,
      totalSaldoAFavor: 0
    });
  });

  it('refleja SALDO_A_FAVOR, AJUSTE_PEDIDO entre medios y su reversión al anular', () => {
    const movements = [
      {
        tipo: 'VENTA',
        monto: 40000,
        costoReposicion: 25000,
        montoOperativo: 9000,
        montoUtilidad: 6000,
        medioPago: 'Efectivo'
      },
      {
        tipo: 'SALDO_A_FAVOR',
        monto: 5000,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Efectivo'
      },
      {
        tipo: 'AJUSTE_PEDIDO',
        monto: 0,
        deltaEfectivo: -40000,
        deltaTransferencia: 40000,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Transferencia'
      }
    ];
    const clients = [{ saldoCxC: 0, saldoAFavor: 5000 }];
    const kpiAfterAdjust = computeFinancialKpis(movements, clients, []);
    expect(kpiAfterAdjust.ingresosRecaudados).toBe(45000);
    expect(kpiAfterAdjust.recaudoEfectivo).toBe(5000);
    expect(kpiAfterAdjust.recaudoTransferencia).toBe(40000);
    expect(kpiAfterAdjust.totalSaldoAFavor).toBe(5000);

    const kpiReversed = computeFinancialKpis(
      [
        ...movements,
        {
          tipo: 'ANULACION',
          monto: 40000,
          costoReposicion: 25000,
          montoOperativo: 9000,
          montoUtilidad: 6000,
          medioPago: 'Efectivo'
        },
        {
          tipo: 'ANULACION',
          monto: 0,
          deltaEfectivo: -40000,
          deltaTransferencia: 40000,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Transferencia'
        },
        {
          tipo: 'ANULACION',
          monto: 5000,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Efectivo'
        }
      ],
      [{ saldoCxC: 0, saldoAFavor: 0 }],
      []
    );
    expect(kpiReversed.ingresosRecaudados).toBe(0);
    expect(kpiReversed.recaudoEfectivo).toBe(0);
    expect(kpiReversed.recaudoTransferencia).toBe(0);
    expect(kpiReversed.fondoReposicion).toBe(0);
    expect(kpiReversed.bolsaOperativa).toBe(0);
    expect(kpiReversed.bolsaUtilidades).toBe(0);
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
    expect(
      formatFirestoreError({ code: 'permission-denied' }, 'Fallo', 'Confirmar entrega')
    ).toContain('Confirmar entrega');
    expect(
      formatFirestoreError({ code: 'permission-denied' }, 'Fallo', 'Confirmar entrega')
    ).toContain(APP_VERSION);
    expect(formatFirestoreError({ code: 'resource-exhausted' })).toContain('cuota agotada');
    expect(formatFirestoreError({ message: 'Quota exceeded.' })).toContain('plan Blaze');
    expect(formatFirestoreError({ message: 'Error personalizado' })).toBe('Error personalizado');
    expect(formatFirestoreError(null, 'Fallo genérico')).toBe('Fallo genérico');
  });
});

describe('URLs de ubicación, escape HTML y WhatsApp', () => {
  it('acepta URLs http/https y rechaza esquemas peligrosos', () => {
    expect(sanitizeLocationUrl('')).toBe('');
    expect(sanitizeLocationUrl('  https://maps.app.goo.gl/xyz  ')).toBe('https://maps.app.goo.gl/xyz');
    expect(sanitizeLocationUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeLocationUrl('not-a-url')).toBeNull();
  });

  it('construye enlace a Maps desde URL o dirección y omite Retiro en Bodega', () => {
    expect(buildMapsDirectionsUrl('https://waze.com/ul/abc', 'Calle 10')).toBe('https://waze.com/ul/abc');
    expect(buildMapsDirectionsUrl('', 'Calle 10 # 5-20, Cali')).toContain('google.com/maps/search');
    expect(buildMapsDirectionsUrl('', 'Retiro en Bodega')).toBeNull();
  });

  it('escapa caracteres HTML peligrosos', () => {
    expect(escapeHtml('<script>"test"</script>')).toBe('&lt;script&gt;&quot;test&quot;&lt;/script&gt;');
  });

  it('formatea comprobante y URL de WhatsApp agregando indicativo 57 en móviles colombianos', () => {
    const text = buildWhatsAppReceiptText(
      {
        consecutivo: 'DES-001',
        fecha: '2026-12-11T19:00:00-05:00',
        clienteNombre: 'Farmacia Central',
        items: [{ nombre: 'Acetaminofén', cantidad: 2, precioUnitario: 5000 }],
        subtotal: 10000,
        domicilioCosto: 3000,
        total: 13000,
        montoPagado: 13000,
        saldoPendiente: 0,
        medioPago: 'Efectivo',
        observaciones: 'Llamar en portería'
      },
      { nombreBodega: 'FERCO FARMA' }
    );
    expect(text).toContain('DES-001');
    expect(text).toContain('Llamar en portería');
    expect(buildWhatsAppUrl('3001234567', text)).toContain('https://wa.me/573001234567?text=');
  });
});

describe('turnos, fechas semanales y liquidación de domiciliarios', () => {
  it('calcula inicio de semana operativa desde miércoles (Mié–Dom / Mié–Mar) y lunes estándar', () => {
    expect(getMondayOfWeek(new Date('2026-12-11T12:00:00-05:00'))).toBe('2026-12-07');
    expect(getMondayOfWeek(new Date('2026-12-13T12:00:00-05:00'))).toBe('2026-12-07');
    expect(addDaysToDateKey('2026-12-07', 6)).toBe('2026-12-13');

    expect(getScheduleWeekStart(new Date('2026-12-09T12:00:00-05:00'))).toBe('2026-12-09');
    expect(getScheduleWeekStart(new Date('2026-12-11T12:00:00-05:00'))).toBe('2026-12-09');
    expect(getScheduleWeekStart(new Date('2026-12-13T12:00:00-05:00'))).toBe('2026-12-09');
    expect(getScheduleWeekStart(new Date('2026-12-14T12:00:00-05:00'))).toBe('2026-12-09');
    expect(getScheduleWeekStart(new Date('2026-12-15T12:00:00-05:00'))).toBe('2026-12-09');
    expect(getScheduleWeekStart(new Date('2026-12-16T12:00:00-05:00'))).toBe('2026-12-16');

    expect(getScheduleDays(false).map((d) => d.key)).toEqual([
      'miercoles',
      'jueves',
      'viernes',
      'sabado',
      'domingo'
    ]);
    expect(getScheduleDays(true).map((d) => d.key)).toEqual([
      'miercoles',
      'jueves',
      'viernes',
      'sabado',
      'domingo',
      'lunes',
      'martes'
    ]);
  });

  it('sugiere turno según la hora en Colombia', () => {
    expect(getDefaultShiftType(new Date('2026-12-11T20:00:00-05:00'))).toBe('NOCHE_18_24');
    expect(getDefaultShiftType(new Date('2026-12-11T02:30:00-05:00'))).toBe('MADRUGADA_00_06');
  });

  it('liquida turnos y todos los domicilios asignados excepto anulados, borrados por admin o ya liquidados', () => {
    const settlement = calculateCourierSettlement({
      courierId: 'dom1',
      shifts: [
        { id: 's1', domiciliarioId: 'dom1', tipoTurno: 'NOCHE_18_24', valorTurno: 50000, estado: 'FINALIZADO' },
        { id: 's2', domiciliarioId: 'dom1', tipoTurno: 'MADRUGADA_00_06', valorTurno: 70000, estado: 'ACTIVO' },
        { id: 's3', domiciliarioId: 'dom1', tipoTurno: 'NOCHE_18_24', valorTurno: 50000, estado: 'LIQUIDADO', liquidacionId: 'liq1' }
      ],
      orders: [
        { id: 'o1', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 5000, recaudoEfectivoEntrega: 30000 },
        { id: 'o2', domiciliarioId: 'dom1', estado: 'En Ruta', domicilioCosto: 6000 },
        { id: 'o3', domiciliarioId: 'dom1', estado: 'Anulado', domicilioCosto: 8000 },
        { id: 'o4', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 4000, liquidacionId: 'liq1' },
        { id: 'o5', domiciliarioId: 'dom1', estado: 'Pendiente', domicilioCosto: 4500 },
        { id: 'o6', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 7000, domicilioExcluido: true }
      ]
    });

    expect(settlement.nocheCount).toBe(1);
    expect(settlement.madrugadaCount).toBe(1);
    expect(settlement.totalTurnos).toBe(120000);
    expect(settlement.payableOrders.map((o) => o.id)).toEqual(['o1', 'o2', 'o5']);
    expect(settlement.deliveredOrders.map((o) => o.id)).toEqual(['o1']);
    expect(settlement.pendingOrders.map((o) => o.id)).toEqual(['o2', 'o5']);
    expect(settlement.excludedOrders.map((o) => o.id)).toEqual(['o6']);
    expect(settlement.totalDomicilios).toBe(15500);
    expect(settlement.totalPagar).toBe(135500);
    expect(settlement.efectivoRecaudadoReferencia).toBe(30000);
  });
});

describe('importación masiva y malla de turnos', () => {
  it('valida importación de productos en modo reemplazar y sumar, respetando permisos de despachador', () => {
    const existingProducts = [
      { id: 'p1', sku: 'FER-001', nombre: 'Vitamina C', costo: 5000, precio: 10000, stock: 10, minStock: 3, activo: true }
    ];
    const rows = [
      { SKU: 'FER-001', Nombre: 'Vitamina C', Costo: 5500, Precio: 11000, Stock: 5, MinStock: 4 },
      { SKU: 'FER-002', Nombre: 'Zinc Plus', Costo: 4000, Precio: 9000, Stock: 12, MinStock: 5 },
      { SKU: 'FER-003', Nombre: '', Precio: 1000, Stock: 2 }
    ];

    const adminRes = validateBulkImportRows('products', rows, {
      existingProducts,
      isAdmin: true,
      stockMode: 'add'
    });
    expect(adminRes.toUpdate).toHaveLength(1);
    expect(adminRes.toUpdate[0].payload.stock).toBe(15);
    expect(adminRes.toCreate).toHaveLength(1);
    expect(adminRes.errors).toHaveLength(1);

    const dispatcherRes = validateBulkImportRows('products', rows, {
      existingProducts,
      isAdmin: false,
      stockMode: 'replace'
    });
    expect(dispatcherRes.toUpdate).toHaveLength(0);
    expect(dispatcherRes.toCreate).toHaveLength(1);
    expect(dispatcherRes.toCreate[0].costo).toBe(0);
    expect(dispatcherRes.errors).toHaveLength(2);
  });

  it('valida clientes con URL de ubicación y protege saldos en actualizaciones', () => {
    const res = validateBulkImportRows(
      'clients',
      [
        {
          Nombre: 'Droguería Sol',
          Teléfono: '3001112233',
          UbicacionUrl: 'https://maps.app.goo.gl/sol',
          TarifaTipo: 'Especial',
          DescuentoFijo: 10,
          LimiteCredito: 200000
        },
        {
          Nombre: 'Cliente Malo',
          UbicacionUrl: 'javascript:alert(1)'
        }
      ],
      { existingClients: [], isAdmin: true }
    );
    expect(res.toCreate).toHaveLength(1);
    expect(res.toCreate[0].saldoCxC).toBe(0);
    expect(res.errors).toHaveLength(1);
  });

  it('omite filas sin cambios reales en carga masiva para evitar escrituras innecesarias en Firestore', () => {
    const existingProducts = [
      {
        id: 'p1',
        sku: 'FER-001',
        nombre: 'Vitamina C',
        costo: 5000,
        precio: 10000,
        stock: 10,
        unidadesPendientesIngreso: 0,
        minStock: 5,
        activo: true
      }
    ];
    const res = validateBulkImportRows(
      'products',
      [
        { SKU: 'FER-001', Nombre: 'Vitamina C', Costo: 5000, Precio: 10000, Stock: 10, MinStock: 5 }
      ],
      { existingProducts, isAdmin: true, stockMode: 'replace' }
    );
    expect(res.toUpdate).toHaveLength(0);
    expect(res.unchangedCount).toBe(1);
    expect(res.errors).toHaveLength(0);
  });

  it('asocia filas de malla de turnos en modo regular (Mié–Dom) y festivo (Mié–Mar)', () => {
    const staff = [
      { uid: 'u1', nombre: 'Bodega Uno', rol: 'Despachador', activo: true },
      { uid: 'u2', nombre: 'Carlos Domi', rol: 'Domiciliario', activo: true },
      { uid: 'u0', nombre: 'Admin', rol: 'Administrador', activo: true }
    ];

    const regularRes = parseScheduleImportRows(
      [
        {
          Usuario: 'bodega uno',
          Miércoles: '18:00-23:59',
          Jueves: '18:00-23:59',
          Domingo: '00:00-06:00',
          Notas: 'Semana regular'
        }
      ],
      staff
    );
    expect(regularRes.hasExtendedDays).toBe(false);
    expect(regularRes.matched).toHaveLength(1);
    expect(regularRes.matched[0].dias.miercoles).toBe('18:00-23:59');
    expect(regularRes.matched[0].dias.domingo).toBe('00:00-06:00');
    expect(regularRes.matched[0].dias.lunes).toBe('');

    const holidayRes = parseScheduleImportRows(
      [
        {
          Usuario: 'bodega uno',
          Miércoles: '18:00-23:59',
          'Lunes (Festivo)': '18:00-00:00',
          Martes: 'Descanso',
          Notas: 'Turno A'
        },
        { UID: 'u2', Usuario: 'Otro', Viernes: '00:00-06:00' },
        { Usuario: 'Desconocido', Miércoles: '18:00-23:59' }
      ],
      staff
    );
    expect(holidayRes.hasExtendedDays).toBe(true);
    expect(holidayRes.matched).toHaveLength(2);
    expect(holidayRes.matched[0].uid).toBe('u1');
    expect(holidayRes.matched[0].dias.lunes).toBe('18:00-00:00');
    expect(holidayRes.matched[0].dias.martes).toBe('Descanso');
    expect(holidayRes.matched[1].uid).toBe('u2');
    expect(holidayRes.matched[1].dias.viernes).toBe('00:00-06:00');
    expect(holidayRes.unmatched).toHaveLength(1);
  });
});

describe('rutas de entrega, recaudo esperado y soportes de pago', () => {
  it('ordena pedidos activos por ordenRuta asignado y mantiene cerrados después', () => {
    const orders = [
      { id: 'closed', domiciliarioId: 'dom1', estado: 'Entregado', fecha: '2026-12-12T05:00:00Z' },
      { id: 'b', domiciliarioId: 'dom1', estado: 'Pendiente', ordenRuta: 2, fecha: '2026-12-12T01:00:00Z' },
      { id: 'a', domiciliarioId: 'dom1', estado: 'En Ruta', ordenRuta: 1, fecha: '2026-12-12T02:00:00Z' },
      { id: 'c', domiciliarioId: 'dom1', estado: 'Pendiente', ordenRuta: 3, fecha: '2026-12-12T00:30:00Z' },
      { id: 'other', domiciliarioId: 'dom2', estado: 'Pendiente', ordenRuta: 1, fecha: '2026-12-12T03:00:00Z' }
    ];
    const sortedIds = [...orders].sort(compareOrdersForDeliveryRoute).map((o) => o.id);
    expect(sortedIds.slice(0, 4)).toEqual(['a', 'other', 'b', 'c']);
    expect(sortedIds[4]).toBe('closed');

    const routeMap = computeCourierRouteMap(orders);
    expect(routeMap.get('a')).toEqual({ stopNumber: 1, totalStops: 3 });
    expect(routeMap.get('b')).toEqual({ stopNumber: 2, totalStops: 3 });
    expect(routeMap.get('c')).toEqual({ stopNumber: 3, totalStops: 3 });
    expect(routeMap.get('other')).toEqual({ stopNumber: 1, totalStops: 1 });
    expect(routeMap.has('closed')).toBe(false);
  });

  it('determina el valor esperado a recibir en entrega en Efectivo, Transferencia, Mixto y Crédito', () => {
    expect(
      getOrderExpectedDeliveryCollection({
        total: 45000,
        totalACobrar: 40000,
        saldoAFavorAplicado: 5000,
        montoPagado: 40000,
        saldoPendiente: 0,
        medioPago: 'Efectivo'
      })
    ).toEqual({ valorEsperado: 40000, medioEsperado: 'Efectivo' });

    expect(
      getOrderExpectedDeliveryCollection({
        total: 50000,
        montoPagado: 50000,
        saldoPendiente: 0,
        medioPago: 'Transferencia',
        valorEsperadoEntrega: 50000,
        medioEsperadoEntrega: 'Transferencia'
      })
    ).toEqual({ valorEsperado: 50000, medioEsperado: 'Transferencia' });

    expect(
      getOrderExpectedDeliveryCollection({
        total: 50000,
        montoPagado: 0,
        saldoPendiente: 50000,
        medioPago: 'Crédito'
      })
    ).toEqual({ valorEsperado: 0, medioEsperado: 'Crédito' });

    expect(
      getOrderExpectedDeliveryCollection({
        total: 50000,
        montoPagado: 20000,
        saldoPendiente: 30000,
        medioPago: 'Efectivo',
        valorEsperadoEntrega: 30000,
        medioEsperadoEntrega: 'Crédito'
      })
    ).toEqual({ valorEsperado: 30000, medioEsperado: 'Efectivo' });
  });

  it('muestra SOLO ENTREGAR o COBRAR EXCEDENTE según soporte cargado y saldo pendiente', () => {
    const soloEntregarBodega = getCourierDeliveryInstruction({
      total: 45000,
      montoPagado: 45000,
      saldoPendiente: 0,
      medioPago: 'Transferencia',
      tieneSoportePago: true,
      soporteCargadoEnBodega: true,
      soportePagoSubidoRol: 'Despachador',
      valorEsperadoEntrega: 0
    });
    expect(soloEntregarBodega.type).toBe('SOLO_ENTREGAR');
    expect(soloEntregarBodega.label).toBe('SOLO ENTREGAR');
    expect(soloEntregarBodega.amount).toBe(0);

    const cobrarExcedenteConSoporte = getCourierDeliveryInstruction({
      total: 50000,
      montoPagado: 20000,
      saldoPendiente: 30000,
      medioPago: 'Transferencia',
      tipoPagoDetalle: 'Mixto',
      tieneSoportePago: true,
      soporteCargadoEnBodega: true,
      soportePagoSubidoRol: 'Despachador',
      valorEsperadoEntrega: 30000
    });
    expect(cobrarExcedenteConSoporte.type).toBe('COBRAR_EXCEDENTE');
    expect(cobrarExcedenteConSoporte.label).toBe('COBRAR EXCEDENTE');
    expect(cobrarExcedenteConSoporte.amount).toBe(30000);
    expect(cobrarExcedenteConSoporte.medioEsperado).toBe('Efectivo');

    const soloEntregarSaldoFavor = getCourierDeliveryInstruction({
      total: 25000,
      saldoAFavorAplicado: 25000,
      totalACobrar: 0,
      montoPagado: 0,
      saldoPendiente: 0,
      medioPago: 'Efectivo'
    });
    expect(soloEntregarSaldoFavor.type).toBe('SOLO_ENTREGAR');
    expect(soloEntregarSaldoFavor.amount).toBe(0);

    const creditoPuro = getCourierDeliveryInstruction({
      total: 50000,
      montoPagado: 0,
      saldoPendiente: 50000,
      medioPago: 'Crédito'
    });
    expect(creditoPuro.type).toBe('CREDITO');
    expect(creditoPuro.amount).toBe(0);
    expect(creditoPuro.medioEsperado).toBe('Crédito');

    const cobrarSinSoporte = getCourierDeliveryInstruction({
      total: 50000,
      montoPagado: 50000,
      saldoPendiente: 0,
      medioPago: 'Transferencia',
      tieneSoportePago: false,
      valorEsperadoEntrega: 50000
    });
    expect(cobrarSinSoporte.type).toBe('COBRAR_TOTAL');
    expect(cobrarSinSoporte.amount).toBe(50000);
    expect(cobrarSinSoporte.medioEsperado).toBe('Transferencia');

    const mixtoHeredado = getCourierDeliveryInstruction({
      total: 44997,
      montoPagado: 44997,
      saldoPendiente: 0,
      medioPago: 'Mixto'
    });
    expect(mixtoHeredado.type).toBe('COBRAR_TOTAL');
    expect(mixtoHeredado.medioEsperado).toBe('Mixto');
  });

  it('valida data URLs de fotografías de soporte de transferencia y rechaza formatos inseguros', () => {
    expect(isValidProofDataUrl('data:image/jpeg;base64,' + 'A'.repeat(40))).toBe(true);
    expect(isValidProofDataUrl('data:image/png;base64,' + 'B'.repeat(40))).toBe(true);
    expect(isValidProofDataUrl('data:image/webp;base64,' + 'C'.repeat(40))).toBe(true);
    expect(isValidProofDataUrl('')).toBe(false);
    expect(isValidProofDataUrl('data:image/svg+xml;base64,' + 'D'.repeat(40))).toBe(false);
    expect(isValidProofDataUrl('javascript:alert(1)')).toBe(false);
    expect(isValidProofDataUrl('data:image/jpeg;base64,' + 'A'.repeat(460000))).toBe(false);
  });
});

describe('v2.8 utilities: WhatsApp, GPS Geocerca, Timestamps y Productos Manuales', () => {
  it('mantiene APP_VERSION v2.8 y constantes por defecto de Centro de Despachos e inactividad', () => {
    expect(APP_VERSION).toBe('v2.8');
    expect(DEFAULT_DISPATCH_CENTER.direccion).toBe('Cl. 3 Oe. #27-45');
    expect(DEFAULT_DISPATCH_CENTER.lat).toBeCloseTo(3.4366288, 5);
    expect(DEFAULT_DISPATCH_CENTER.lng).toBeCloseTo(-76.5452908, 5);
    expect(DEFAULT_INACTIVITY_MINUTES).toBe(15);
  });

  it('normaliza números colombianos e internacionales y construye URL directa wa.me', () => {
    expect(normalizeWhatsAppPhone('3001234567')).toBe('573001234567');
    expect(normalizeWhatsAppPhone('310 555-1234')).toBe('573105551234');
    expect(normalizeWhatsAppPhone('+57 300 123 4567')).toBe('573001234567');
    expect(normalizeWhatsAppPhone('+1 305 555 0199')).toBe('13055550199');
    expect(normalizeWhatsAppPhone('123')).toBe('');
    expect(normalizeWhatsAppPhone('')).toBe('');

    expect(buildClientWhatsAppChatUrl('3001234567')).toBe('https://wa.me/573001234567');
    expect(buildClientWhatsAppChatUrl('300 123 4567', 'Hola cliente')).toBe(
      'https://wa.me/573001234567?text=Hola%20cliente'
    );
    expect(buildClientWhatsAppChatUrl('123', 'Hola')).toBeNull();
  });

  it('calcula distancias Haversine en metros y formatea metros/kilómetros', () => {
    expect(calculateDistanceMeters(3.4366288, -76.5452908, 3.4366288, -76.5452908)).toBe(0);
    const north111 = calculateDistanceMeters(3.4366288, -76.5452908, 3.4376288, -76.5452908);
    expect(north111).toBeGreaterThanOrEqual(105);
    expect(north111).toBeLessThanOrEqual(115);
    expect(calculateDistanceMeters('bad', -76, 3, -76)).toBeNull();

    expect(formatDistanceMeters(0)).toBe('0 m');
    expect(formatDistanceMeters(145)).toBe('145 m');
    expect(formatDistanceMeters(1500)).toBe('1.50 km');
    expect(formatDistanceMeters(null)).toBe('-');
  });

  it('formatea fecha y hora exacta con segundos', () => {
    const formatted = formatDateTimeWithSeconds('2026-12-12T19:05:09.000Z');
    expect(formatted).toContain('09');
    expect(formatted.split(':').length).toBeGreaterThanOrEqual(3);
    expect(formatDateTimeWithSeconds('')).toBe('-');
    expect(formatDateTimeWithSeconds('invalid')).toBe('-');
  });

  it('calcula totales POS mezclando productos de inventario y productos manuales', () => {
    const res = calculatePosTotals({
      cart: [
        { productId: 'p1', nombre: 'Prod Inventario', precioUnitario: 10000, costoUnitario: 6000, cantidad: 2 },
        { productId: 'manual_123', nombre: 'Insumo Manual', precioUnitario: 5000, costoUnitario: 2000, cantidad: 3, esManual: true }
      ],
      medioPago: 'Efectivo'
    });
    expect(res.subtotal).toBe(35000);
    expect(res.costoTotalMercancia).toBe(18000);
    expect(res.totalFinal).toBe(35000);
    expect(res.montoPagadoHoy).toBe(35000);
  });

  it('construye payload de activityLogs detectando geocerca del Centro de Despachos Cl. 3 Oe. #27-45', () => {
    const center = getDispatchCenter({});
    expect(center.direccion).toBe('Cl. 3 Oe. #27-45');

    const inside = buildActivityLogPayload({
      operator: { id: 'domi1', nombre: 'Domi 1', rol: 'Domiciliario' },
      accion: 'SALIR_A_RUTA',
      categoria: 'GPS_DOMICILIARIO',
      descripcion: 'Salió a ruta DES-1',
      coords: { lat: 3.4366288, lng: -76.5452908, accuracy: 12 },
      gpsEstado: 'OK',
      config: {}
    });
    expect(inside.distanciaCentroMetros).toBe(0);
    expect(inside.enCentroDespacho).toBe(true);
    expect(inside.detalleUbicacion).toContain('Cl. 3 Oe. #27-45');

    const outside = buildActivityLogPayload({
      operator: { id: 'domi1', nombre: 'Domi 1', rol: 'Domiciliario' },
      accion: 'INICIO_TURNO',
      categoria: 'GPS_DOMICILIARIO',
      descripcion: 'Inició turno',
      coords: { lat: 3.45, lng: -76.54, accuracy: 20 },
      gpsEstado: 'OK',
      config: {}
    });
    expect(outside.enCentroDespacho).toBe(false);
    expect(outside.distanciaCentroMetros).toBeGreaterThan(1000);
  });

  it('ordena productos por SKU de forma ascendente (natural) dejando sin SKU al final', () => {
    const unsorted = [
      { id: '1', sku: 'MED-10', nombre: 'Zeta' },
      { id: '2', sku: '', nombre: 'Beta Sin SKU' },
      { id: '3', sku: 'MED-2', nombre: 'Alfa' },
      { id: '4', sku: 'ALM-1', nombre: 'Omega' },
      { id: '5', sku: null, nombre: 'Alfa Sin SKU' },
      { id: '6', sku: 'MED-2', nombre: 'Aaa Duplicado' }
    ];
    const sorted = [...unsorted].sort(compareProductsBySkuAsc);
    expect(sorted.map((p) => p.id)).toEqual(['4', '6', '3', '1', '5', '2']);
  });

  it('separa Domis Extra de domicilios regulares en calculateCourierSettlement', () => {
    const res = calculateCourierSettlement({
      courierId: 'dom1',
      shifts: [
        { id: 's1', domiciliarioId: 'dom1', tipoTurno: 'NOCHE_18_24', valorTurno: 50000, estado: 'FINALIZADO' }
      ],
      orders: [
        { id: 'reg1', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 5000, esDomiExtra: false },
        { id: 'ext1', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 8000, esDomiExtra: true },
        { id: 'ext2', domiciliarioId: 'dom1', estado: 'En Ruta', domicilioCosto: 6000, esDomiExtra: true },
        { id: 'extExcl', domiciliarioId: 'dom1', estado: 'Entregado', domicilioCosto: 7000, esDomiExtra: true, domicilioExcluido: true }
      ]
    });

    expect(res.payableRegularOrders.map((o) => o.id)).toEqual(['reg1']);
    expect(res.payableExtraOrders.map((o) => o.id)).toEqual(['ext1', 'ext2']);
    expect(res.excludedExtraOrders.map((o) => o.id)).toEqual(['extExcl']);
    expect(res.totalDomiciliosRegulares).toBe(5000);
    expect(res.totalDomisExtra).toBe(14000);
    expect(res.totalPagarSemana).toBe(55000);
    expect(res.totalPagarDomisExtra).toBe(14000);
    expect(res.totalPagar).toBe(69000);
  });

  it('construye ruta de Google Maps en modo Cómo llegar desde posición actual del domiciliario', () => {
    const origin = { lat: 3.436628, lng: -76.54529 };
    const fromCoordsUrl = buildMapsRouteFromOriginUrl(
      'https://www.google.com/maps?q=3.4516,-76.5320',
      'Calle 5 # 10-20',
      origin
    );
    expect(fromCoordsUrl).toContain('https://www.google.com/maps/dir/?api=1');
    expect(fromCoordsUrl).toContain('origin=3.436628,-76.54529');
    expect(fromCoordsUrl).toContain('destination=3.4516%2C-76.5320');
    expect(fromCoordsUrl).toContain('travelmode=driving');

    const fromAddress = buildMapsRouteFromOriginUrl('', 'Calle 10 # 5-20, Cali', origin);
    expect(fromAddress).toContain('origin=3.436628,-76.54529');
    expect(fromAddress).toContain('destination=Calle%2010%20%23%205-20%2C%20Cali');

    const noDestination = buildMapsRouteFromOriginUrl('', 'Retiro en Bodega', origin);
    expect(noDestination).toBeNull();
  });

  it('formatea fecha de turno con día de la semana (fechaClave e ISO)', () => {
    const friday = formatShiftDateWithWeekday({ fechaClave: '2026-12-11' });
    expect(friday.weekday.toLowerCase()).toContain('viernes');
    expect(friday.label.toLowerCase()).toContain('viernes');
    expect(friday.dateText).toContain('2026');

    const sunday = formatShiftDateWithWeekday({ inicioAt: '2026-12-13T18:00:00-05:00' });
    expect(sunday.weekday.toLowerCase()).toContain('domingo');
    expect(sunday.label.toLowerCase()).toContain('domingo');
  });

  it('formatea encabezados SEMANA N y etiquetas del selector incluyendo cambio de año', () => {
    expect(formatScheduleWeekBanner(1, '2026-12-16')).toBe(
      'SEMANA 1 · 16 DIC 2026 — 22 DIC 2026'
    );
    expect(formatScheduleWeekBanner(3, '2026-12-30')).toBe(
      'SEMANA 3 · 30 DIC 2026 — 05 ENE 2027'
    );
    expect(formatScheduleWeekOptionLabel('2026-12-16')).toBe('16 Dic – 22 Dic 2026');
    expect(formatScheduleWeekOptionLabel('2026-12-30')).toBe('30 Dic 2026 – 05 Ene 2027');
  });

  it('importa plantilla apilada de múltiples semanas con fechas DD/MM, DAY OFF, guiones y banner omitido en Semana 1', () => {
    const staff = [
      { uid: 'L0lh8NVpdtfl85bPVV0SADrkLMl2', nombre: 'David L.', rol: 'Despachador', activo: true },
      { uid: 'rrhYkBx8sGYRwRTCeUwvXFpWduC2', nombre: 'Cesar', rol: 'Domiciliario', activo: true },
      { uid: 'zvl7P9SgC5Ml3A7Gw4Lnhu3RxnV2', nombre: 'David M.', rol: 'Domiciliario', activo: true }
    ];

    const matrix = [
      // Semana 1 sin fila SEMANA 1 (como en la plantilla adjunta)
      [
        'UID',
        'Usuario',
        'Rol',
        'Miércoles\n16/12',
        'Jueves\n17/12',
        'Viernes\n18/12',
        'Sábado\n19/12',
        'Domingo\n20/12',
        'Lunes\n21/12',
        'Martes\n22/12',
        'Notas'
      ],
      [
        'L0lh8NVpdtfl85bPVV0SADrkLMl2',
        'David L.',
        'Despachador',
        '22:00–06:00',
        '22:00–06:00',
        '22:00–06:00',
        '22:00–06:00',
        '16:00–23:59',
        'DAY OFF',
        'DAY OFF',
        'Domingo: 16:00–23:59'
      ],
      [
        'rrhYkBx8sGYRwRTCeUwvXFpWduC2',
        'Cesar',
        'Domiciliario',
        '—',
        '18:00–23:59',
        '—',
        '—',
        '—',
        'DAY OFF',
        'DAY OFF',
        ''
      ],
      [],
      ['SEMANA 2 · 23 DIC 2026 — 29 DIC 2026'],
      [
        'UID',
        'Usuario',
        'Rol',
        'Miércoles\n23/12',
        'Jueves\n24/12',
        'Viernes\n25/12',
        'Sábado\n26/12',
        'Domingo\n27/12',
        'Lunes\n28/12',
        'Martes\n29/12',
        'Notas'
      ],
      [
        'rrhYkBx8sGYRwRTCeUwvXFpWduC2',
        'Cesar',
        'Domiciliario',
        '18:00–23:59',
        '—',
        '—',
        '—',
        '18:00–23:59',
        'DAY OFF',
        'DAY OFF',
        ''
      ],
      [],
      ['SEMANA 3 · 30 DIC 2026 — 05 ENE 2027'],
      [
        'UID',
        'Usuario',
        'Rol',
        'Miércoles\n30/12',
        'Jueves\n31/12',
        'Viernes\n01/01',
        'Sábado\n02/01',
        'Domingo\n03/01',
        'Lunes\n04/01',
        'Martes\n05/01',
        'Notas'
      ],
      [
        'zvl7P9SgC5Ml3A7Gw4Lnhu3RxnV2',
        'David M.',
        'Domiciliario',
        '—',
        '18:00–23:59',
        '—',
        '—',
        '—',
        '18:00–23:59',
        'DAY OFF',
        'Lunes festivo trabajado'
      ]
    ];

    const parsed = parseMultiWeekScheduleMatrix(matrix, staff, '2026-12-09');
    expect(parsed.weeks).toHaveLength(3);
    expect(parsed.totalMatched).toBe(4);
    expect(parsed.totalUnmatched).toBe(0);

    expect(parsed.weeks[0].weekStart).toBe('2026-12-16');
    expect(parsed.weeks[0].weekEnd).toBe('2026-12-22');
    expect(parsed.weeks[0].incluyeLunesFestivo).toBe(false);
    expect(parsed.weeks[0].matched[1].dias.miercoles).toBe('');
    expect(parsed.weeks[0].matched[1].dias.jueves).toBe('18:00–23:59');
    expect(parsed.weeks[0].matched[1].dias.lunes).toBe('DAY OFF');

    expect(parsed.weeks[1].weekStart).toBe('2026-12-23');
    expect(parsed.weeks[1].weekEnd).toBe('2026-12-29');
    expect(parsed.weeks[1].incluyeLunesFestivo).toBe(false);

    expect(parsed.weeks[2].weekStart).toBe('2026-12-30');
    expect(parsed.weeks[2].weekEnd).toBe('2027-01-05');
    expect(parsed.weeks[2].incluyeLunesFestivo).toBe(true);
    expect(parsed.weeks[2].matched[0].dias.lunes).toBe('18:00–23:59');
  });

  it('detecta si un turno activo de domiciliario superó su horario asignado', () => {
    const nightShift = {
      estado: 'ACTIVO',
      tipoTurno: 'NOCHE_18_24',
      fechaClave: '2026-12-13',
      inicioAt: '2026-12-13T18:05:00-05:00'
    };
    expect(
      isShiftPastAssignedSchedule(nightShift, new Date('2026-12-13T22:30:00-05:00')).isOverdue
    ).toBe(false);
    const nightOverdue = isShiftPastAssignedSchedule(
      nightShift,
      new Date('2026-12-14T00:15:00-05:00')
    );
    expect(nightOverdue.isOverdue).toBe(true);
    expect(nightOverdue.expectedEndLabel).toBe('23:59');

    const earlyMadrugadaShift = {
      estado: 'ACTIVO',
      tipoTurno: 'MADRUGADA_00_06',
      fechaClave: '2026-12-13',
      inicioAt: '2026-12-13T23:50:00-05:00'
    };
    expect(
      isShiftPastAssignedSchedule(earlyMadrugadaShift, new Date('2026-12-14T02:00:00-05:00'))
        .isOverdue
    ).toBe(false);
    const madrugadaOverdue = isShiftPastAssignedSchedule(
      earlyMadrugadaShift,
      new Date('2026-12-14T06:20:00-05:00')
    );
    expect(madrugadaOverdue.isOverdue).toBe(true);
    expect(madrugadaOverdue.expectedEndLabel).toBe('06:00');

    expect(
      isShiftPastAssignedSchedule(
        { ...nightShift, estado: 'FINALIZADO' },
        new Date('2026-12-15T10:00:00-05:00')
      ).isOverdue
    ).toBe(false);
  });

  it('trunca notas de malla de turnos a máximo 500 caracteres para cumplir firestore.rules', () => {
    const longNote = 'A'.repeat(650);
    const staff = [{ uid: 'u1', nombre: 'David L.', rol: 'Despachador', activo: true }];
    const matrix = [
      [
        'UID',
        'Usuario',
        'Rol',
        'Miércoles\n16/12',
        'Jueves\n17/12',
        'Viernes\n18/12',
        'Sábado\n19/12',
        'Domingo\n20/12',
        'Notas'
      ],
      ['u1', 'David L.', 'Despachador', '22:00–06:00', '—', '—', '—', '—', longNote]
    ];
    const parsedMulti = parseMultiWeekScheduleMatrix(matrix, staff, '2026-12-16');
    expect(parsedMulti.weeks[0].matched[0].notas).toHaveLength(500);

    const parsedFlat = parseScheduleImportRows(
      [{ UID: 'u1', Usuario: 'David L.', Miércoles: '22:00-06:00', Notas: longNote }],
      staff
    );
    expect(parsedFlat.matched[0].notas).toHaveLength(500);
  });

  it('soporta pago Mixto con las 4 opciones (Efectivo, Transferencia, Crédito y Datáfono) en totales, KPIs y comprobante', () => {
    const posRes = calculatePosTotals({
      cart: [{ productId: 'p1', nombre: 'Prod 1', precioUnitario: 100000, costoUnitario: 60000, cantidad: 1 }],
      medioPago: 'Mixto',
      mixtoSplit: {
        efectivo: '20000',
        transferencia: '30000',
        datafono: '25000',
        credito: '25000'
      }
    });
    expect(posRes.totalACobrar).toBe(100000);
    expect(posRes.montoPagadoHoy).toBe(75000);
    expect(posRes.saldoCredito).toBe(25000);
    expect(posRes.mixAssignedTotal).toBe(100000);

    const kpiWithMixto = computeFinancialKpis([
      {
        tipo: 'VENTA',
        monto: 75000,
        deltaEfectivo: 20000,
        deltaTransferencia: 30000,
        deltaDatafono: 25000,
        costoReposicion: 45000,
        montoOperativo: 18000,
        montoUtilidad: 12000,
        medioPago: 'Mixto'
      },
      {
        tipo: 'ABONO_CLIENTE',
        monto: 10000,
        costoReposicion: 6000,
        montoOperativo: 2400,
        montoUtilidad: 1600,
        medioPago: 'Datáfono'
      }
    ]);
    expect(kpiWithMixto.ingresosRecaudados).toBe(85000);
    expect(kpiWithMixto.recaudoEfectivo).toBe(20000);
    expect(kpiWithMixto.recaudoTransferencia).toBe(30000);
    expect(kpiWithMixto.recaudoDatafono).toBe(35000);

    const kpiAfterAnnul = computeFinancialKpis([
      {
        tipo: 'VENTA',
        monto: 75000,
        deltaEfectivo: 20000,
        deltaTransferencia: 30000,
        deltaDatafono: 25000,
        costoReposicion: 45000,
        montoOperativo: 18000,
        montoUtilidad: 12000,
        medioPago: 'Mixto'
      },
      {
        tipo: 'ANULACION',
        monto: 75000,
        deltaEfectivo: 20000,
        deltaTransferencia: 30000,
        deltaDatafono: 25000,
        costoReposicion: 45000,
        montoOperativo: 18000,
        montoUtilidad: 12000,
        medioPago: 'Mixto'
      }
    ]);
    expect(kpiAfterAnnul.ingresosRecaudados).toBe(0);
    expect(kpiAfterAnnul.recaudoEfectivo).toBe(0);
    expect(kpiAfterAnnul.recaudoTransferencia).toBe(0);
    expect(kpiAfterAnnul.recaudoDatafono).toBe(0);

    const orderSample = {
      consecutivo: 'DES-MIX-1',
      fecha: '2026-12-13T18:00:00Z',
      clienteNombre: 'Cliente Mixto',
      items: [{ nombre: 'Prod 1', cantidad: 1, precioUnitario: 100000 }],
      subtotal: 100000,
      total: 100000,
      montoPagado: 75000,
      saldoPendiente: 25000,
      medioPago: 'Mixto',
      montoPagadoEfectivo: 20000,
      montoPagadoTransferencia: 30000,
      montoPagadoDatafono: 25000
    };
    const breakdown = getOrderPaymentBreakdown(orderSample);
    expect(breakdown.hasSplit).toBe(true);
    expect(breakdown.efectivo).toBe(20000);
    expect(breakdown.transferencia).toBe(30000);
    expect(breakdown.datafono).toBe(25000);
    expect(breakdown.credito).toBe(25000);

    const waText = buildWhatsAppReceiptText(orderSample);
    expect(waText).toContain('Efectivo');
    expect(waText).toContain('Transferencia');
    expect(waText).toContain('Datáfono');
    expect(waText).toContain('Saldo Pendiente (Crédito)');
  });
});

describe('getCourierOrderFlowState (flujo ideal con ubicación habilitada solo tras saludo WhatsApp)', () => {
  it('oculta la ubicación en RECIBIDA y ACEPTADA y la habilita únicamente al enviar el saludo por WhatsApp', () => {
    const recibida = getCourierOrderFlowState({ estado: 'Pendiente' });
    expect(recibida.stage).toBe('RECIBIDA');
    expect(recibida.isAccepted).toBe(false);
    expect(recibida.hasSentWhatsapp).toBe(false);
    expect(recibida.canViewLocation).toBe(false);
    expect(recibida.hasArrived).toBe(false);

    const aceptada = getCourierOrderFlowState({
      estado: 'Pendiente',
      ordenAceptadaAt: '2026-12-13T20:00:00.000Z'
    });
    expect(aceptada.stage).toBe('ACEPTADA');
    expect(aceptada.isAccepted).toBe(true);
    expect(aceptada.hasSentWhatsapp).toBe(false);
    expect(aceptada.canViewLocation).toBe(false);

    const saludoEnviado = getCourierOrderFlowState({
      estado: 'Pendiente',
      ordenAceptadaAt: '2026-12-13T20:00:00.000Z',
      saludoWhatsappAt: '2026-12-13T20:01:00.000Z'
    });
    expect(saludoEnviado.stage).toBe('UBICACION_HABILITADA');
    expect(saludoEnviado.isAccepted).toBe(true);
    expect(saludoEnviado.hasSentWhatsapp).toBe(true);
    expect(saludoEnviado.canViewLocation).toBe(true);
    expect(saludoEnviado.isInRoute).toBe(false);
  });

  it('progresa correctamente por En Ruta -> Llegada al cliente -> Entregado y mantiene compatibilidad con pedidos heredados', () => {
    const enRuta = getCourierOrderFlowState({
      estado: 'En Ruta',
      ordenAceptadaAt: '2026-12-13T20:00:00.000Z',
      saludoWhatsappAt: '2026-12-13T20:01:00.000Z'
    });
    expect(enRuta.stage).toBe('EN_RUTA');
    expect(enRuta.canViewLocation).toBe(true);
    expect(enRuta.hasArrived).toBe(false);

    const llego = getCourierOrderFlowState({
      estado: 'En Ruta',
      ordenAceptadaAt: '2026-12-13T20:00:00.000Z',
      saludoWhatsappAt: '2026-12-13T20:01:00.000Z',
      llegadaClienteAt: '2026-12-13T20:15:00.000Z'
    });
    expect(llego.stage).toBe('EN_UBICACION');
    expect(llego.canViewLocation).toBe(true);
    expect(llego.hasArrived).toBe(true);

    const legacyEnRuta = getCourierOrderFlowState({ estado: 'En Ruta' });
    expect(legacyEnRuta.isAccepted).toBe(true);
    expect(legacyEnRuta.hasSentWhatsapp).toBe(true);
    expect(legacyEnRuta.canViewLocation).toBe(true);
    expect(legacyEnRuta.hasArrived).toBe(false);
    expect(legacyEnRuta.stage).toBe('EN_RUTA');

    const entregado = getCourierOrderFlowState({ estado: 'Entregado' });
    expect(entregado.stage).toBe('ENTREGADO');
    expect(entregado.isDelivered).toBe(true);
    expect(entregado.canViewLocation).toBe(true);
    expect(entregado.hasArrived).toBe(true);

    const anulado = getCourierOrderFlowState({
      estado: 'Anulado',
      saludoWhatsappAt: '2026-12-13T20:01:00.000Z'
    });
    expect(anulado.stage).toBe('ANULADO');
    expect(anulado.canViewLocation).toBe(false);
  });
});

describe('buildClientCreditStatement & buildWhatsAppAccountStatementText (Estado de Cuenta CxC)', () => {
  it('concilia FIFO las entregas a crédito con abonos globales y excluye pedidos anulados', () => {
    const client = {
      id: 'cli1',
      nombre: 'Jorge Buitrago',
      telefono: '3004668231',
      limiteCredito: 2000000,
      saldoCxC: 550000,
      saldoAFavor: 0
    };
    const orders = [
      {
        id: 'ord1',
        consecutivo: 'DES-1',
        clienteId: 'cli1',
        fecha: '2026-12-10T10:00:00Z',
        estado: 'Entregado',
        medioPago: 'Crédito',
        total: 300000,
        montoPagado: 0,
        saldoPendiente: 300000,
        items: [{ nombre: 'G30', cantidad: 1, precioUnitario: 300000 }]
      },
      {
        id: 'ord2',
        consecutivo: 'DES-2',
        clienteId: 'cli1',
        fecha: '2026-12-11T10:00:00Z',
        estado: 'Entregado',
        medioPago: 'Mixto',
        total: 500000,
        montoPagado: 100000,
        saldoPendiente: 400000,
        items: [{ nombre: 'FIP', cantidad: 2, precioUnitario: 250000 }]
      },
      {
        id: 'ord3',
        consecutivo: 'DES-3',
        clienteId: 'cli1',
        fecha: '2026-12-12T10:00:00Z',
        estado: 'En Ruta',
        medioPago: 'Crédito',
        total: 350000,
        montoPagado: 0,
        saldoPendiente: 350000,
        items: [{ nombre: 'MP', cantidad: 5, precioUnitario: 70000 }]
      },
      {
        id: 'ordAnul',
        consecutivo: 'DES-ANUL',
        clienteId: 'cli1',
        fecha: '2026-12-12T12:00:00Z',
        estado: 'Anulado',
        medioPago: 'Crédito',
        total: 900000,
        montoPagado: 0,
        saldoPendiente: 900000,
        items: []
      }
    ];
    const movements = [
      {
        id: 'mov1',
        tipo: 'ABONO_CLIENTE',
        referenciaId: 'cli1',
        monto: 500000,
        medioPago: 'Transferencia',
        fecha: '2026-12-13T10:00:00Z'
      }
    ];

    const st = buildClientCreditStatement({ client, orders, movements });
    expect(st.currentCxC).toBe(550000);
    expect(st.cupoDisponible).toBe(1450000);
    expect(st.appliedPaymentsTotal).toBe(500000);
    expect(st.ajusteSaldoInicial).toBe(0);
    // ord1 ($300k) fully covered by FIFO; ord2 ($400k) has $200k covered -> $200k pending; ord3 ($350k) -> $350k pending
    expect(st.coveredOrders.map((e) => e.order.id)).toEqual(['ord1']);
    expect(st.contributingOrders.map((e) => e.order.id)).toEqual(['ord3', 'ord2']);
    expect(st.contributingOrders[0].saldoPendienteActual).toBe(350000);
    expect(st.contributingOrders[1].saldoPendienteActual).toBe(200000);
    expect(st.contributingOrders[1].abonoAplicado).toBe(200000);
    expect(st.accountPayments.length).toBe(1);

    const waText = buildWhatsAppAccountStatementText({
      client,
      statement: st,
      config: { nombreBodega: 'FERCO FARMA' },
      includeItems: true,
      includePayments: true
    });
    expect(waText).toContain('ESTADO DE CUENTA');
    expect(waText).toContain('Jorge Buitrago');
    expect(waText).toContain('DES-3');
    expect(waText).toContain('DES-2');
    expect(waText).not.toContain('DES-ANUL');
    expect(waText).toContain('SALDO TOTAL A PAGAR');
  });

  it('muestra ajuste de cartera cuando el saldoCxC excede los pedidos registrados', () => {
    const client = { id: 'cli2', nombre: 'Cliente Legacy', saldoCxC: 150000, limiteCredito: 500000 };
    const st = buildClientCreditStatement({ client, orders: [], movements: [] });
    expect(st.contributingOrders).toEqual([]);
    expect(st.ajusteSaldoInicial).toBe(150000);
    expect(st.currentCxC).toBe(150000);
  });
});

describe('parseExpenseDescription & buildEditedMovementPayload (edición de movimientos de caja)', () => {
  it('extrae categoría y concepto de un gasto operativo y recalcula montoOperativo negativo', () => {
    expect(parseExpenseDescription('[Transporte / Combustible] Pago combustible')).toEqual({
      categoria: 'Transporte / Combustible',
      concepto: 'Pago combustible'
    });
    expect(parseExpenseDescription('Gasto sin corchetes')).toEqual({
      categoria: 'Caja Menor / Insumos',
      concepto: 'Gasto sin corchetes'
    });

    const patch = buildEditedMovementPayload({
      movement: {
        id: 'm1',
        tipo: 'GASTO_OPERATIVO',
        descripcion: '[Transporte / Combustible] Pago combustible',
        monto: 140000,
        medioPago: 'Transferencia',
        fecha: '2026-12-14T10:00:00.000Z'
      },
      categoria: 'Caja Menor / Insumos',
      descripcion: 'Pago gasolina ajustado',
      monto: 120000,
      medioPago: 'Efectivo',
      operator: { nombre: 'Administrador' },
      nowIso: '2026-12-14T15:00:00.000Z'
    });

    expect(patch.descripcion).toBe('[Caja Menor / Insumos] Pago gasolina ajustado');
    expect(patch.monto).toBe(120000);
    expect(patch.costoReposicion).toBe(0);
    expect(patch.montoOperativo).toBe(-120000);
    expect(patch.montoUtilidad).toBe(0);
    expect(patch.medioPago).toBe('Efectivo');
    expect(patch.ultimaEdicionPor).toBe('Administrador');
  });

  it('sincroniza deltaEfectivo/deltaTransferencia/deltaDatafono al cambiar medio de pago en una venta', () => {
    const patch = buildEditedMovementPayload({
      movement: {
        id: 'm2',
        tipo: 'VENTA',
        descripcion: 'Venta DES-1',
        monto: 100000,
        medioPago: 'Mixto',
        deltaEfectivo: 40000,
        deltaTransferencia: 60000,
        deltaDatafono: 0,
        fecha: '2026-12-14T10:00:00.000Z'
      },
      descripcion: 'Venta DES-1 corregida',
      monto: 100000,
      medioPago: 'Transferencia',
      costoReposicion: 60000,
      montoOperativo: 24000,
      montoUtilidad: 16000,
      operator: { nombre: 'Administrador' }
    });

    expect(patch.deltaEfectivo).toBe(0);
    expect(patch.deltaTransferencia).toBe(100000);
    expect(patch.deltaDatafono).toBe(0);
    expect(patch.costoReposicion).toBe(60000);
    expect(patch.montoOperativo).toBe(24000);
    expect(patch.montoUtilidad).toBe(16000);
  });

  it('rechaza gastos con monto <= 0 o descripción vacía', () => {
    expect(() =>
      buildEditedMovementPayload({
        movement: { id: 'm3', tipo: 'GASTO_OPERATIVO', monto: 10000 },
        descripcion: 'Prueba',
        monto: 0
      })
    ).toThrow();
    expect(() =>
      buildEditedMovementPayload({
        movement: { id: 'm4', tipo: 'VENTA', monto: 10000 },
        descripcion: '   ',
        monto: 10000
      })
    ).toThrow();
  });
});

describe('compareClientsByNameDesc & filterClientSuggestions', () => {
  const sampleClients = [
    { id: 'c1', nombre: 'Andrés Núñez', telefono: '3135060265' },
    { id: 'c2', nombre: 'Zulema Díaz', telefono: '3001112233' },
    { id: 'c3', nombre: 'Jorge Buitrago', telefono: '3004668231' },
    { id: 'c4', nombre: 'Juan Jose', telefono: '3225132031' },
    { id: 'c5', nombre: 'María José', telefono: '3119998877' },
    { id: 'c6', nombre: 'Carlos Andrés', telefono: '3150001122' }
  ];

  it('ordena clientes descendente alfabéticamente (Z → A) ignorando tildes', () => {
    const sorted = [...sampleClients].sort(compareClientsByNameDesc).map((c) => c.nombre);
    expect(sorted).toEqual([
      'Zulema Díaz',
      'María José',
      'Juan Jose',
      'Jorge Buitrago',
      'Carlos Andrés',
      'Andrés Núñez'
    ]);
  });

  it('devuelve vacío cuando no hay texto y prioriza nombres que inician con las letras escritas', () => {
    expect(filterClientSuggestions(sampleClients, '   ')).toEqual([]);

    const byJ = filterClientSuggestions(sampleClients, 'j');
    // Starts with "j" (desc): Juan Jose, Jorge Buitrago -> then word starting with "j": María José
    expect(byJ.map((c) => c.nombre)).toEqual(['Juan Jose', 'Jorge Buitrago', 'María José']);

    const byAndres = filterClientSuggestions(sampleClients, 'andres');
    // Starts with "andres" (accent-insensitive): Andrés Núñez -> then word starting with "andres": Carlos Andrés
    expect(byAndres.map((c) => c.nombre)).toEqual(['Andrés Núñez', 'Carlos Andrés']);

    const byPhone = filterClientSuggestions(sampleClients, '300466');
    expect(byPhone.map((c) => c.nombre)).toEqual(['Jorge Buitrago']);
  });
});

describe('cantidades decimales (roundQuantity, parseQuantityInput, formatQuantity, POS y carga masiva)', () => {
  it('parsea y redondea cantidades decimales con punto o coma sin deriva flotante', () => {
    expect(parseQuantityInput('0.5')).toBe(0.5);
    expect(parseQuantityInput('1,25')).toBe(1.25);
    expect(parseQuantityInput('.75')).toBe(0.75);
    expect(parseQuantityInput('0')).toBeNaN();
    expect(parseQuantityInput('0', { allowZero: true })).toBe(0);
    expect(parseQuantityInput('-1.5')).toBeNaN();
    expect(parseQuantityInput('abc')).toBeNaN();

    expect(roundQuantity(1.0 - 0.7)).toBe(0.3);
    expect(roundQuantity(0.1 + 0.2)).toBe(0.3);
    expect(formatQuantity(10 - 0.3 - 0.2)).toBe('9.5');
    expect(formatQuantity(2.0)).toBe('2');
  });

  it('calcula totales de despacho exactos con cantidades decimales', () => {
    const totals = calculatePosTotals({
      cart: [
        { precioUnitario: 10000, costoUnitario: 6000, cantidad: 0.5 },
        { precioUnitario: 20000, costoUnitario: 12000, cantidad: 1.25 }
      ],
      medioPago: 'Efectivo'
    });
    expect(totals.subtotal).toBe(30000);
    expect(totals.costoTotalMercancia).toBe(18000);
    expect(totals.totalFinal).toBe(30000);
    expect(Number.isInteger(totals.totalFinal)).toBe(true);
  });

  it('acepta stock decimal en la importación masiva de productos', () => {
    const res = validateBulkImportRows(
      'products',
      [{ sku: 'DEC-1', nombre: 'A granel', costo: '5000', precio: '10000', stock: '12,5', minStock: '1.5' }],
      { isAdmin: true }
    );
    expect(res.errors).toEqual([]);
    expect(res.toCreate).toHaveLength(1);
    expect(res.toCreate[0].stock).toBe(12.5);
    expect(res.toCreate[0].minStock).toBe(1.5);
  });
});

describe('medios digitales en abonos, aplicación de saldo a favor a CxC e informe de ventas a proveedores', () => {
  it('identifica medios digitales que requieren soporte obligatorio de pago', () => {
    expect(CREDIT_ABONO_PAYMENT_METHODS).toContain('Efectivo');
    expect(CREDIT_ABONO_PAYMENT_METHODS).toContain('Transferencia');
    expect(CREDIT_ABONO_PAYMENT_METHODS).toContain('Nequi / Daviplata');
    expect(isDigitalPaymentMethod('Efectivo')).toBe(false);
    expect(isDigitalPaymentMethod('Saldo a Favor')).toBe(false);
    expect(isDigitalPaymentMethod('Crédito')).toBe(false);
    expect(isDigitalPaymentMethod('Transferencia')).toBe(true);
    expect(isDigitalPaymentMethod('Datáfono')).toBe(true);
    expect(isDigitalPaymentMethod('Nequi / Daviplata')).toBe(true);
    expect(isDigitalPaymentMethod('Otro medio digital')).toBe(true);
  });

  it('abona primero el excedente a CxC pendiente y deja solo el sobrante en saldo a favor', () => {
    expect(
      allocateSurplusToClientAccounts({ surplus: 20000, currentCxC: 50000, currentSaldoAFavor: 0 })
    ).toEqual({
      appliedToCxC: 20000,
      remainingToFavor: 0,
      nextCxC: 30000,
      nextSaldoAFavor: 0
    });

    expect(
      allocateSurplusToClientAccounts({ surplus: 65000, currentCxC: 50000, currentSaldoAFavor: 5000 })
    ).toEqual({
      appliedToCxC: 50000,
      remainingToFavor: 15000,
      nextCxC: 0,
      nextSaldoAFavor: 20000
    });

    expect(
      allocateSurplusToClientAccounts({ surplus: 12000, currentCxC: 0, currentSaldoAFavor: 3000 })
    ).toEqual({
      appliedToCxC: 0,
      remainingToFavor: 12000,
      nextCxC: 0,
      nextSaldoAFavor: 15000
    });
  });

  it('prioriza siempre créditos (CxC) cruzando saldo a favor previo y abonos antes de dejar saldo a favor', () => {
    // 1. Deuda 100k + saldo a favor previo 20k + abono 50k -> todo va a CxC, queda 30k deuda y 0 favor
    expect(
      allocateClientPaymentWithCreditPriority({
        paymentAmount: 50000,
        currentCxC: 100000,
        currentSaldoAFavor: 20000
      })
    ).toEqual({
      existingFavorAppliedToCxC: 20000,
      paymentAppliedToCxC: 50000,
      totalAppliedToCxC: 70000,
      surplusToFavor: 0,
      nextCxC: 30000,
      nextSaldoAFavor: 0
    });

    // 2. Deuda 60k + saldo a favor previo 20k + abono 50k -> CxC queda en 0 y solo el excedente (10k) pasa a favor
    expect(
      allocateClientPaymentWithCreditPriority({
        paymentAmount: 50000,
        currentCxC: 60000,
        currentSaldoAFavor: 20000
      })
    ).toEqual({
      existingFavorAppliedToCxC: 20000,
      paymentAppliedToCxC: 40000,
      totalAppliedToCxC: 60000,
      surplusToFavor: 10000,
      nextCxC: 0,
      nextSaldoAFavor: 10000
    });

    // 3. Deuda 40k + sin favor previo + pago mayor (55k) -> liquida 40k de CxC y deja 15k a favor
    expect(
      allocateClientPaymentWithCreditPriority({
        paymentAmount: 55000,
        currentCxC: 40000,
        currentSaldoAFavor: 0
      })
    ).toEqual({
      existingFavorAppliedToCxC: 0,
      paymentAppliedToCxC: 40000,
      totalAppliedToCxC: 40000,
      surplusToFavor: 15000,
      nextCxC: 0,
      nextSaldoAFavor: 15000
    });

    // 4. Créditos al día ($0) -> todo pasa a saldo a favor
    expect(
      allocateClientPaymentWithCreditPriority({
        paymentAmount: 10000,
        currentCxC: 0,
        currentSaldoAFavor: 5000
      })
    ).toEqual({
      existingFavorAppliedToCxC: 0,
      paymentAppliedToCxC: 0,
      totalAppliedToCxC: 0,
      surplusToFavor: 10000,
      nextCxC: 0,
      nextSaldoAFavor: 15000
    });

    // 5. Favor previo (30k) superior a deuda (15k) con pago 0 -> liquida deuda y deja 15k a favor
    expect(
      allocateClientPaymentWithCreditPriority({
        paymentAmount: 0,
        currentCxC: 15000,
        currentSaldoAFavor: 30000
      })
    ).toEqual({
      existingFavorAppliedToCxC: 15000,
      paymentAppliedToCxC: 0,
      totalAppliedToCxC: 15000,
      surplusToFavor: 0,
      nextCxC: 0,
      nextSaldoAFavor: 15000
    });
  });

  it('no duplica recaudo cuando ABONO_CLIENTE viene de Saldo a Favor y clasifica medios digitales', () => {
    const kpi = computeFinancialKpis(
      [
        {
          tipo: 'SALDO_A_FAVOR',
          monto: 20000,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Efectivo'
        },
        {
          tipo: 'ABONO_CLIENTE',
          monto: 20000,
          costoReposicion: 14000,
          montoOperativo: 3600,
          montoUtilidad: 2400,
          medioPago: 'Saldo a Favor'
        },
        {
          tipo: 'ABONO_CLIENTE',
          monto: 30000,
          costoReposicion: 21000,
          montoOperativo: 5400,
          montoUtilidad: 3600,
          medioPago: 'Nequi / Daviplata'
        }
      ],
      [],
      []
    );
    expect(kpi.ingresosRecaudados).toBe(50000);
    expect(kpi.recaudoEfectivo).toBe(20000);
    expect(kpi.recaudoTransferencia).toBe(30000);
    expect(kpi.fondoReposicion).toBe(35000);
    expect(kpi.bolsaOperativa).toBe(9000);
    expect(kpi.bolsaUtilidades).toBe(6000);
  });

  it('calcula costo x cantidad vendida con FIFO y descuenta abonos previos en informe a proveedores', () => {
    const suppliers = [{ id: 'sup1', nombre: 'Lab Norte', saldoCxP: 80000 }];
    const products = [
      { id: 'prod1', sku: 'MED-1', nombre: 'Vitamina D', costo: 10000, precio: 18000 }
    ];
    const movements = [
      {
        id: 'buy1',
        consecutivo: 'MOV-BUY1',
        tipo: 'COMPRA_CREDITO',
        fecha: '2026-12-01T10:00:00Z',
        proveedorId: 'sup1',
        productoId: 'prod1',
        cantidad: 5,
        valorTotalCompra: 50000,
        costoUnitarioCompra: 10000,
        saldoPendienteCompra: 30000,
        montoAbonadoCompra: 20000
      },
      {
        id: 'buy2',
        consecutivo: 'MOV-BUY2',
        tipo: 'COMPRA_CREDITO',
        fecha: '2026-12-05T10:00:00Z',
        proveedorId: 'sup1',
        productoId: 'prod1',
        cantidad: 5,
        valorTotalCompra: 50000,
        costoUnitarioCompra: 10000,
        saldoPendienteCompra: 50000,
        montoAbonadoCompra: 0
      },
      {
        id: 'abono1',
        tipo: 'ABONO_PROVEEDOR',
        fecha: '2026-12-03T10:00:00Z',
        proveedorId: 'sup1',
        compraReferenciaId: 'buy1',
        origenAbono: 'INFORME_VENTAS',
        monto: 20000
      }
    ];
    const orders = [
      // Venta antes de la compra -> no cuenta para la compra a crédito
      {
        id: 'ord0',
        estado: 'Entregado',
        fecha: '2026-11-30T10:00:00Z',
        items: [{ productId: 'prod1', nombre: 'Vitamina D', cantidad: 2, costoUnitario: 10000, precioUnitario: 18000 }]
      },
      // Venta de 6 unidades después de ambas compras (costo total vendido = 60.000)
      {
        id: 'ord1',
        estado: 'Entregado',
        fecha: '2026-12-06T12:00:00Z',
        items: [{ productId: 'prod1', nombre: 'Vitamina D', cantidad: 6, costoUnitario: 10000, precioUnitario: 18000 }]
      },
      // Pedido anulado -> se ignora
      {
        id: 'ord2',
        estado: 'Anulado',
        fecha: '2026-12-07T12:00:00Z',
        items: [{ productId: 'prod1', nombre: 'Vitamina D', cantidad: 4, costoUnitario: 10000, precioUnitario: 18000 }]
      }
    ];

    const report = buildSupplierSalesReport({
      suppliers,
      products,
      orders,
      movements,
      periodFilter: 'ALL'
    });

    expect(report.activeCreditPurchases).toHaveLength(2);
    const p1 = report.activeCreditPurchases.find((p) => p.id === 'buy1');
    const p2 = report.activeCreditPurchases.find((p) => p.id === 'buy2');

    // buy1: 50.000 de compra cubiertos por costo vendido (5 uds), ya se abonaron 20.000 -> quedan 30.000 disponibles
    expect(p1.costoVendidoDesdeCompra).toBe(50000);
    expect(p1.montoAbonadoCompra).toBe(20000);
    expect(p1.saldoEfectivoPendiente).toBe(30000);
    expect(p1.disponibleParaAbonar).toBe(30000);

    // buy2: recibe el excedente FIFO de 1 unidad (10.000 de costo vendido), 0 abonados -> 10.000 disponibles
    expect(p2.costoVendidoDesdeCompra).toBe(10000);
    expect(p2.saldoEfectivoPendiente).toBe(50000);
    expect(p2.disponibleParaAbonar).toBe(10000);
  });

  it('genera nombres de archivo PNG limpios y seguros para comprobantes y estados de cuenta', () => {
    expect(buildSafePngFilename('Comprobante', 'DES-20261215-ABC')).toBe(
      'Comprobante_DES-20261215-ABC.png'
    );
    expect(buildSafePngFilename('Estado de Cuenta', 'Andrés Núñez / #42')).toBe(
      'Estado_de_Cuenta_Andres_Nunez_42.png'
    );
    expect(buildSafePngFilename('', '')).toBe('Comprobante.png');
  });
});

describe('gestión de múltiples perfiles por usuario (STAFF_ROLES, getUserAssignedRoles, staffHasRole)', () => {
  it('normaliza listas de roles eliminando duplicados e inválidos y respetando el orden estándar', () => {
    expect(STAFF_ROLES).toEqual(['Administrador', 'Despachador', 'Domiciliario']);
    expect(
      normalizeStaffRolesSelection(['Domiciliario', 'Invalido', 'Administrador', 'Domiciliario'])
    ).toEqual(['Administrador', 'Domiciliario']);
    expect(normalizeStaffRolesSelection([], 'Despachador')).toEqual(['Despachador']);
    expect(normalizeStaffRolesSelection([])).toEqual([]);
  });

  it('mantiene compatibilidad con perfiles legados de un solo rol y soporta usuarios multi-perfil', () => {
    const legacyUser = { uid: 'u1', rol: 'Despachador', activo: true };
    expect(getUserAssignedRoles(legacyUser)).toEqual(['Despachador']);
    expect(staffHasRole(legacyUser, 'Despachador')).toBe(true);
    expect(staffHasRole(legacyUser, 'Domiciliario')).toBe(false);

    const multiRoleUser = {
      uid: 'u2',
      rol: 'Administrador',
      roles: ['Domiciliario', 'Administrador', 'Despachador'],
      activo: true
    };
    expect(getUserAssignedRoles(multiRoleUser)).toEqual([
      'Administrador',
      'Despachador',
      'Domiciliario'
    ]);
    expect(staffHasRole(multiRoleUser, 'Administrador')).toBe(true);
    expect(staffHasRole(multiRoleUser, 'Despachador')).toBe(true);
    expect(staffHasRole(multiRoleUser, 'Domiciliario')).toBe(true);

    const invalidRolesFallback = {
      uid: 'u3',
      rol: 'Despachador',
      roles: ['RolInvalido']
    };
    expect(getUserAssignedRoles(invalidRolesFallback)).toEqual(['Despachador']);
  });

  it('reconoce personal operativo multi-perfil al importar mallas de turnos', () => {
    const multiStaff = [
      {
        uid: 'u-multi',
        nombre: 'Camila R.',
        rol: 'Administrador',
        roles: ['Administrador', 'Domiciliario'],
        activo: true
      }
    ];
    const parsed = parseScheduleImportRows(
      [{ UID: 'u-multi', Usuario: 'Camila R.', Miércoles: '18:00-23:59' }],
      multiStaff
    );
    expect(parsed.matched).toHaveLength(1);
    expect(parsed.matched[0].uid).toBe('u-multi');
    expect(parsed.matched[0].dias.miercoles).toBe('18:00-23:59');
  });
});

describe('Liquidación por horas de Despachador y cumplimiento de Malla de Turnos', () => {
  const schedules = [
    {
      uid: 'disp1',
      weekStart: '2026-12-16',
      dias: {
        miercoles: '22:00 - 06:00',
        jueves: '22:00 - 06:00',
        viernes: '22:00 - 06:00',
        sabado: '22:00 - 06:00',
        domingo: '16:00 - 23:59',
        lunes: 'DAY OFF',
        martes: 'DAY OFF'
      }
    }
  ];

  it('interpreta rangos horarios diurnos, nocturnos que cruzan medianoche y días de descanso', () => {
    const overnight = parseScheduleTimeRange('22:00 - 06:00');
    expect(overnight.durationHours).toBe(8);
    expect(overnight.crossesMidnight).toBe(true);

    const sunday = parseScheduleTimeRange('16:00 - 23:59');
    expect(sunday.durationHours).toBe(8);
    expect(sunday.crossesMidnight).toBe(false);

    const evening = parseScheduleTimeRange('18:00–23:59');
    expect(evening.durationHours).toBe(6);

    expect(parseScheduleTimeRange('DAY OFF')).toBeNull();
    expect(parseScheduleTimeRange('—')).toBeNull();
    expect(parseScheduleTimeRange('')).toBeNull();
  });

  it('liquida exactamente a $10.000/h cuando cumple el horario programado en la malla', () => {
    expect(DEFAULT_DISPATCHER_HOURLY_RATE).toBe(10000);

    const result = evaluateDispatcherShift({
      shift: {
        id: 'sh1',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: 10000,
        fechaClave: '2026-12-16',
        inicioAt: '2026-12-16T22:00:00-05:00',
        finAt: '2026-12-17T06:00:00-05:00'
      },
      schedules,
      hourlyRate: 10000
    });

    expect(result.cumplimiento).toBe('CUMPLIDO');
    expect(result.horasProgramadas).toBe(8);
    expect(result.horasPagables).toBe(8);
    expect(result.minutosTarde).toBe(0);
    expect(result.minutosSalidaAnticipada).toBe(0);
    expect(result.valorCalculado).toBe(80000);
  });

  it('descuenta llegadas tarde y salidas anticipadas y marca el turno como INCOMPLETO', () => {
    const result = evaluateDispatcherShift({
      shift: {
        id: 'sh2',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: 10000,
        fechaClave: '2026-12-16',
        inicioAt: '2026-12-16T22:30:00-05:00',
        finAt: '2026-12-17T05:30:00-05:00'
      },
      schedules,
      hourlyRate: 10000
    });

    expect(result.cumplimiento).toBe('INCOMPLETO');
    expect(result.horasTrabajadas).toBe(7);
    expect(result.horasPagables).toBe(7);
    expect(result.minutosTarde).toBe(30);
    expect(result.minutosSalidaAnticipada).toBe(30);
    expect(result.valorCalculado).toBe(70000);
  });

  it('limita el pago estrictamente a las horas dentro de la franja programada aunque marque antes o después', () => {
    const result = evaluateDispatcherShift({
      shift: {
        id: 'sh3',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: 10000,
        fechaClave: '2026-12-20',
        inicioAt: '2026-12-20T15:00:00-05:00',
        finAt: '2026-12-21T01:00:00-05:00'
      },
      schedules,
      hourlyRate: 10000
    });

    expect(result.cumplimiento).toBe('CUMPLIDO');
    expect(result.horasTrabajadas).toBe(10);
    expect(result.horasProgramadas).toBe(8);
    expect(result.horasPagables).toBe(8);
    expect(result.minutosFueraHorario).toBe(120);
    expect(result.valorCalculado).toBe(80000);
  });

  it('detecta días sin turno en la malla (DAY OFF) con 0 horas pagables y asocia ingresos pasada medianoche al turno nocturno previo', () => {
    const dayOff = evaluateDispatcherShift({
      shift: {
        id: 'sh4',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: 10000,
        fechaClave: '2026-12-21',
        inicioAt: '2026-12-21T18:00:00-05:00',
        finAt: '2026-12-21T22:00:00-05:00'
      },
      schedules,
      hourlyRate: 10000
    });
    expect(dayOff.cumplimiento).toBe('SIN_MALLA');
    expect(dayOff.horasPagables).toBe(0);
    expect(dayOff.valorCalculado).toBe(0);

    const lateOvernightMatch = findScheduledShiftForDate({
      schedules,
      uid: 'disp1',
      fechaClave: '2026-12-17',
      inicioAt: '2026-12-17T00:15:00-05:00'
    });
    expect(lateOvernightMatch.fechaClave).toBe('2026-12-16');
    expect(lateOvernightMatch.rawValue).toBe('22:00 - 06:00');
  });

  it('consolida turnos finalizados del despachador y no mezcla turnos DESPACHADOR_HORAS en liquidación de domiciliarios', () => {
    const allShifts = [
      {
        id: 'd1',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'FINALIZADO',
        tarifaHora: 10000,
        fechaClave: '2026-12-16',
        inicioAt: '2026-12-16T22:00:00-05:00',
        finAt: '2026-12-17T06:00:00-05:00'
      },
      {
        id: 'd2',
        domiciliarioId: 'disp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        estado: 'ACTIVO',
        tarifaHora: 10000,
        fechaClave: '2026-12-17',
        inicioAt: '2026-12-17T22:00:00-05:00',
        finAt: null
      },
      {
        id: 'c1',
        domiciliarioId: 'disp1',
        tipoTurno: 'NOCHE_18_24',
        valorTurno: 50000,
        estado: 'FINALIZADO'
      }
    ];

    const dispSummary = calculateDispatcherSettlement({
      shifts: allShifts,
      schedules,
      dispatcherId: 'disp1',
      hourlyRate: 10000,
      nowDate: new Date('2026-12-18T00:00:00-05:00')
    });
    expect(dispSummary.settleableShifts).toHaveLength(1);
    expect(dispSummary.activeShifts).toHaveLength(1);
    expect(dispSummary.totalHorasPagables).toBe(8);
    expect(dispSummary.totalPagar).toBe(80000);
    expect(dispSummary.cumplidosCount).toBe(1);

    const courierSummary = calculateCourierSettlement({
      shifts: allShifts,
      orders: [],
      courierId: 'disp1'
    });
    expect(courierSummary.unsettledShifts.map((s) => s.id)).toEqual(['c1']);
    expect(courierSummary.totalTurnos).toBe(50000);
  });

  it('descuenta pagos a proveedor del Fondo de Reposición y permite reclasificar un GASTO_OPERATIVO al editarlo', () => {
    const baseMov = {
      id: 'm1',
      tipo: 'GASTO_OPERATIVO',
      descripcion: '[Otros Gastos] Pago factura lab',
      monto: 40000,
      costoReposicion: 0,
      montoOperativo: -40000,
      montoUtilidad: 0,
      medioPago: 'Transferencia',
      fecha: '2026-12-16T10:00:00-05:00'
    };

    const editedToSupplier = buildEditedMovementPayload({
      movement: baseMov,
      descripcion: 'Pago factura lab',
      categoria: SUPPLIER_EXPENSE_CATEGORY,
      monto: 40000,
      medioPago: 'Transferencia',
      operator: { nombre: 'Admin' }
    });
    expect(editedToSupplier.costoReposicion).toBe(-40000);
    expect(editedToSupplier.montoOperativo).toBe(0);
    expect(editedToSupplier.bolsaOrigen).toBe('REPOSICION');

    const reclassifiedMov = { ...baseMov, ...editedToSupplier };
    expect(isReposicionExpense(reclassifiedMov)).toBe(true);

    const kpi = computeFinancialKpis([
      {
        tipo: 'VENTA',
        monto: 200000,
        costoReposicion: 140000,
        montoOperativo: 36000,
        montoUtilidad: 24000,
        medioPago: 'Efectivo'
      },
      reclassifiedMov,
      { tipo: 'ABONO_PROVEEDOR', monto: 25000 }
    ]);

    expect(kpi.fondoReposicion).toBe(75000);
    expect(kpi.bolsaOperativa).toBe(36000);
    expect(kpi.gastosOperativos).toBe(0);

    const revertedToOp = buildEditedMovementPayload({
      movement: reclassifiedMov,
      descripcion: 'Pago servicios',
      categoria: 'Servicios Públicos',
      monto: 40000,
      medioPago: 'Transferencia',
      operator: { nombre: 'Admin' }
    });
    expect(revertedToOp.costoReposicion).toBe(0);
    expect(revertedToOp.montoOperativo).toBe(-40000);
    expect(revertedToOp.bolsaOrigen).toBe('OPERATIVA');
    expect(isReposicionExpense({ ...reclassifiedMov, ...revertedToOp })).toBe(false);
  });

  it('filtra estrictamente pedidos asignados al domiciliario y excluye otros repartidores, Delivery App o retiros', () => {
    const uid = 'domi-1';
    expect(
      isOrderAssignedToCourier({ id: 'o1', domiciliarioId: 'domi-1', tipoEntrega: 'INTERNO' }, uid)
    ).toBe(true);
    expect(
      isOrderAssignedToCourier({ id: 'o2', domiciliarioId: 'domi-1' }, uid)
    ).toBe(true);
    expect(
      isOrderAssignedToCourier({ id: 'o3', domiciliarioId: 'domi-2', tipoEntrega: 'INTERNO' }, uid)
    ).toBe(false);
    expect(
      isOrderAssignedToCourier({ id: 'o4', domiciliarioId: null, tipoEntrega: 'INTERNO' }, uid)
    ).toBe(false);
    expect(
      isOrderAssignedToCourier({ id: 'o5', domiciliarioId: 'domi-1', tipoEntrega: 'DELIVERY_APP' }, uid)
    ).toBe(false);
    expect(
      isOrderAssignedToCourier({ id: 'o6', domiciliarioId: 'domi-1', tipoEntrega: 'RETIRO_BODEGA' }, uid)
    ).toBe(false);
    expect(isOrderAssignedToCourier({ id: 'o7', domiciliarioId: 'domi-1' }, '')).toBe(false);
  });

  it('impide iniciar un pedido mientras exista uno anterior sin terminar o uno ya en curso para el mismo domiciliario', () => {
    const o1 = {
      id: 'o1',
      consecutivo: 'PED-001',
      clienteNombre: 'Ana',
      domiciliarioId: 'dom1',
      estado: 'Pendiente',
      ordenRuta: 1,
      fecha: '2026-12-16T01:00:00Z'
    };
    const o2 = {
      id: 'o2',
      consecutivo: 'PED-002',
      clienteNombre: 'Luis',
      domiciliarioId: 'dom1',
      estado: 'Pendiente',
      ordenRuta: 2,
      fecha: '2026-12-16T01:10:00Z'
    };
    const o3 = {
      id: 'o3',
      consecutivo: 'PED-003',
      clienteNombre: 'Marta',
      domiciliarioId: 'dom2',
      estado: 'Pendiente',
      ordenRuta: 1,
      fecha: '2026-12-16T01:15:00Z'
    };
    const appOrder = {
      id: 'app1',
      consecutivo: 'PED-004',
      domiciliarioId: '',
      tipoEntrega: 'DELIVERY_APP',
      estado: 'Pendiente',
      fecha: '2026-12-16T01:20:00Z'
    };

    const all = [o1, o2, o3, appOrder];

    // Parada #1 is unlocked; Parada #2 is blocked by Parada #1; another courier & Delivery App are unaffected
    expect(getBlockingCourierOrder(o1, all)).toBeNull();
    const blockByPrev = getBlockingCourierOrder(o2, all);
    expect(blockByPrev?.reason).toBe('PREVIOUS_STOP');
    expect(blockByPrev?.blockingOrder.id).toBe('o1');
    expect(getBlockingCourierOrder(o3, all)).toBeNull();
    expect(getBlockingCourierOrder(appOrder, all)).toBeNull();

    // Once o1 is accepted, o1 remains unlocked and o2 is blocked with IN_PROGRESS
    const o1Accepted = { ...o1, ordenAceptadaAt: '2026-12-16T01:05:00Z' };
    expect(getBlockingCourierOrder(o1Accepted, [o1Accepted, o2])).toBeNull();
    expect(getBlockingCourierOrder(o2, [o1Accepted, o2])?.reason).toBe('IN_PROGRESS');

    // Once o1 is En Ruta (even if o2 had a lower ordenRuta), o2 is blocked by IN_ROUTE and o1 can finish
    const o1InRoute = { ...o1Accepted, estado: 'En Ruta', ordenRuta: 2 };
    const o2Bumped = { ...o2, ordenRuta: 1 };
    expect(getBlockingCourierOrder(o1InRoute, [o1InRoute, o2Bumped])).toBeNull();
    expect(getBlockingCourierOrder(o2Bumped, [o1InRoute, o2Bumped])?.reason).toBe('IN_ROUTE');

    // Legacy safety: if two orders are already En Ruta, neither deadlocks the other, while a 3rd Pending stays blocked
    const o2InRoute = { ...o2, estado: 'En Ruta' };
    const o4Pending = { ...o2, id: 'o4', consecutivo: 'PED-005', estado: 'Pendiente', ordenRuta: 3 };
    expect(getBlockingCourierOrder(o1InRoute, [o1InRoute, o2InRoute, o4Pending])).toBeNull();
    expect(getBlockingCourierOrder(o2InRoute, [o1InRoute, o2InRoute, o4Pending])).toBeNull();
    expect(getBlockingCourierOrder(o4Pending, [o1InRoute, o2InRoute, o4Pending])?.reason).toBe('IN_ROUTE');

    // When o1 is delivered (or annulled), o2 unlocks immediately
    const o1Delivered = { ...o1InRoute, estado: 'Entregado' };
    expect(getBlockingCourierOrder(o2, [o1Delivered, o2])).toBeNull();
    const o1Annulled = { ...o1, estado: 'Anulado' };
    expect(getBlockingCourierOrder(o2, [o1Annulled, o2])).toBeNull();
  });

  it('mantiene todo despacho nuevo en estado Pendiente hasta confirmar la entrega (incluso Retiro en Bodega)', () => {
    expect(
      resolveInitialDispatchStatus({
        deliveryMode: 'RETIRO',
        paidTransferencia: 50000,
        hasTransferProof: false
      })
    ).toBe('Pendiente');

    expect(
      resolveInitialDispatchStatus({
        deliveryMode: 'RETIRO',
        paidTransferencia: 50000,
        hasTransferProof: true
      })
    ).toBe('Pendiente');

    expect(
      resolveInitialDispatchStatus({
        deliveryMode: 'RETIRO',
        paidTransferencia: 0,
        hasTransferProof: false
      })
    ).toBe('Pendiente');

    expect(
      resolveInitialDispatchStatus({
        deliveryMode: 'DOMICILIO',
        paidTransferencia: 50000,
        hasTransferProof: true
      })
    ).toBe('Pendiente');
    expect(
      resolveInitialDispatchStatus({
        deliveryMode: 'DELIVERY_APP',
        paidTransferencia: 50000,
        hasTransferProof: true
      })
    ).toBe('Pendiente');
  });

  it('exige soporte fotográfico al confirmar entrega con transferencia para todos los roles (incluyendo Administrador)', () => {
    const orderPendingTransferNoProof = {
      id: 'ord-1',
      medioPago: 'Transferencia',
      montoPagadoTransferencia: 45000,
      tieneSoportePago: false
    };

    // Administrador confirmando sin soporte (aunque transferAmt en el modal sea 0 por abono previo en bodega)
    expect(
      doesDeliveryConfirmationRequireProof({
        order: orderPendingTransferNoProof,
        isDom: false,
        transferAmt: 0,
        finalMethod: 'Transferencia'
      })
    ).toBe(true);

    // Administrador confirmando pago en transferencia registrado al entregar sin soporte previo
    expect(
      doesDeliveryConfirmationRequireProof({
        order: { id: 'ord-2', medioPago: 'Efectivo', tieneSoportePago: false },
        isDom: false,
        transferAmt: 30000,
        finalMethod: 'Transferencia'
      })
    ).toBe(true);

    // Administrador confirmando pedido mixto con componente transferencia sin soporte previo
    expect(
      doesDeliveryConfirmationRequireProof({
        order: {
          id: 'ord-3',
          medioPago: 'Mixto',
          montoPagadoEfectivo: 20000,
          montoPagadoTransferencia: 15000,
          tieneSoportePago: false
        },
        isDom: false,
        transferAmt: 0,
        finalMethod: 'Mixto'
      })
    ).toBe(true);

    // Si el pedido ya tiene soporte cargado y no hay nueva transferencia del domiciliario, permite confirmar
    expect(
      doesDeliveryConfirmationRequireProof({
        order: { ...orderPendingTransferNoProof, tieneSoportePago: true },
        isDom: false,
        transferAmt: 0,
        finalMethod: 'Transferencia'
      })
    ).toBe(false);

    // Si el domiciliario recibe un pago adicional en transferencia en la entrega, exige soporte de esa transferencia
    expect(
      doesDeliveryConfirmationRequireProof({
        order: { ...orderPendingTransferNoProof, tieneSoportePago: true },
        isDom: true,
        transferAmt: 20000,
        finalMethod: 'Transferencia'
      })
    ).toBe(true);

    // Efectivo puro sin transferencia no exige soporte
    expect(
      doesDeliveryConfirmationRequireProof({
        order: { id: 'ord-4', medioPago: 'Efectivo', tieneSoportePago: false },
        isDom: false,
        transferAmt: 0,
        finalMethod: 'Efectivo'
      })
    ).toBe(false);
  });

  it('soporta múltiples soportes de pago por pedido sin sobrescribir los previos', () => {
    expect(MAX_PAYMENT_PROOFS_PER_ORDER).toBeGreaterThanOrEqual(4);

    // Pedido legado con un solo soporte
    expect(getOrderProofIds({ id: 'ord1', tieneSoportePago: true })).toEqual(['ord1']);
    expect(getOrderProofIds({ id: 'ord1', tieneSoportePago: false })).toEqual([]);

    // Primera carga de 2 soportes: primary = ord1, extra = ord1__p2
    const firstBatch = allocatePaymentProofDocIds('ord1', 2, []);
    expect(firstBatch).toEqual(['ord1', 'ord1__p2']);

    // Segunda carga de 2 soportes adicionales sobre pedido que ya tenía ord1 y ord1__p2
    const secondBatch = allocatePaymentProofDocIds('ord1', 2, firstBatch);
    expect(secondBatch).toEqual(['ord1__p3', 'ord1__p4']);

    // Deduplicación y lectura desde soportePagoIds
    expect(
      getOrderProofIds({
        id: 'ord1',
        tieneSoportePago: true,
        soportePagoIds: ['ord1', 'ord1__p2', 'ord1__p2', 'ord1__p3']
      })
    ).toEqual(['ord1', 'ord1__p2', 'ord1__p3']);
  });

  it('detecta grupos de clientes duplicados por nombre o teléfono y prepara la unificación sin perder saldos ni historial', () => {
    const clients = [
      {
        id: 'c1',
        nombre: 'Mateo Castilla',
        telefono: '+57 316 2270432',
        direccion: 'Violeta del castillo',
        ubicacionUrl: 'https://maps.app.goo.gl/abc',
        tarifaTipo: 'Estándar',
        descuentoFijo: 0,
        limiteCredito: 300000,
        saldoCxC: 40000,
        saldoAFavor: 5000
      },
      {
        id: 'c2',
        nombre: 'Mateo Castilla',
        telefono: '3162270432',
        direccion: 'Violetas del',
        ubicacionUrl: '',
        tarifaTipo: 'Especial',
        descuentoFijo: 10,
        limiteCredito: 500000,
        saldoCxC: 25000,
        saldoAFavor: 10000
      },
      {
        id: 'c3',
        nombre: 'mateo castílla',
        telefono: '+57 316-227-0432',
        direccion: 'Violetas del',
        ubicacionUrl: '',
        tarifaTipo: 'Estándar',
        descuentoFijo: 0,
        limiteCredito: 200000,
        saldoCxC: 0,
        saldoAFavor: 0
      },
      {
        id: 'c4',
        nombre: 'Ana Único',
        telefono: '3001112233',
        direccion: 'Calle 10'
      }
    ];

    const groups = findDuplicateClientGroups(clients);
    expect(groups).toHaveLength(1);
    expect(groups[0].clients[0].id).toBe('c1');
    expect(groups[0].clients.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
    expect(groups[0].reason).toBe('Nombre y teléfono');

    const orders = [
      { id: 'o1', clienteId: 'c1' },
      { id: 'o2', clienteId: 'c2' },
      { id: 'o3', clienteId: 'c3' },
      { id: 'o4', clienteId: 'c4' }
    ];
    const movements = [
      { id: 'm1', tipo: 'ABONO_CLIENTE', referenciaId: 'c2' },
      { id: 'm2', tipo: 'SALDO_A_FAVOR', referenciaId: 'o2', clienteId: 'c2' },
      { id: 'm3', tipo: 'CRUCE_PROVEEDOR', clienteId: 'c3' },
      { id: 'm4', tipo: 'ELIMINACION_MAESTRO', referenciaId: 'c3' }
    ];

    const primary = pickRecommendedPrimaryClient(groups[0].clients, orders, movements);
    expect(primary.id).toBe('c1');

    const proposal = buildMergedClientProposal(primary, [clients[1], clients[2]]);
    expect(proposal).toEqual({
      nombre: 'Mateo Castilla',
      telefono: '+57 316 2270432',
      direccion: 'Violeta del castillo',
      ubicacionUrl: 'https://maps.app.goo.gl/abc',
      tarifaTipo: 'Especial',
      descuentoFijo: 10,
      limiteCredito: 500000,
      saldoCxC: 50000,
      saldoAFavor: 0,
      saldoAFavorCruzado: 15000
    });

    const refs = collectClientMergeReferences('c1', ['c2', 'c3'], orders, movements);
    expect(refs.ordersToUpdate.map((o) => o.id)).toEqual(['o2', 'o3']);
    expect(refs.movementsToUpdate.map((item) => ({ id: item.movement.id, patch: item.patch }))).toEqual([
      { id: 'm1', patch: { referenciaId: 'c1' } },
      { id: 'm2', patch: { clienteId: 'c1' } },
      { id: 'm3', patch: { clienteId: 'c1' } }
    ]);
  });

  it('valida cambios de estado de pedido por Admin/Despachador y garantiza que la interfaz del domiciliario no quede bloqueada ni inconsistente', () => {
    const admin = { id: 'adm1', nombre: 'Admin' };
    const nowIso = '2026-12-17T18:00:00Z';

    // 1. Pendiente -> En Ruta: completa ordenAceptadaAt y saludoWhatsappAt para que el domiciliario entre directo a Paso 4 (En Ruta)
    const toRoutePatch = buildOrderStatusTransitionPatch({
      liveOrder: { id: 'o1', estado: 'Pendiente', tipoEntrega: 'DOMICILIARIO' },
      newStatus: 'En Ruta',
      operator: admin,
      nowIso
    });
    expect(toRoutePatch).toMatchObject({
      estado: 'En Ruta',
      ordenAceptadaAt: nowIso,
      saludoWhatsappAt: nowIso,
      ultimoCambioPorId: 'adm1'
    });
    const flowInRoute = getCourierOrderFlowState({ id: 'o1', ...toRoutePatch });
    expect(flowInRoute.stage).toBe('EN_RUTA');
    expect(flowInRoute.canViewLocation).toBe(true);

    // 2. En Ruta -> Pendiente: limpia ordenAceptadaAt, saludoWhatsappAt y llegadaClienteAt para desbloquear reordenamiento y otros pedidos
    const backToPendingPatch = buildOrderStatusTransitionPatch({
      liveOrder: {
        id: 'o1',
        estado: 'En Ruta',
        ordenAceptadaAt: '2026-12-17T17:00:00Z',
        saludoWhatsappAt: '2026-12-17T17:01:00Z',
        llegadaClienteAt: '2026-12-17T17:10:00Z'
      },
      newStatus: 'Pendiente',
      operator: admin,
      nowIso
    });
    expect(backToPendingPatch).toMatchObject({
      estado: 'Pendiente',
      ordenAceptadaAt: null,
      saludoWhatsappAt: null,
      llegadaClienteAt: null
    });
    const flowReset = getCourierOrderFlowState({ id: 'o1', ...backToPendingPatch });
    expect(flowReset.stage).toBe('RECIBIDA');
    expect(flowReset.isAccepted).toBe(false);
    expect(flowReset.canViewLocation).toBe(false);

    // 3. También permite reiniciar a Pendiente limpio un pedido Pendiente que el domiciliario ya había aceptado por error
    const resetStartedPending = buildOrderStatusTransitionPatch({
      liveOrder: {
        id: 'o1',
        estado: 'Pendiente',
        ordenAceptadaAt: '2026-12-17T17:00:00Z'
      },
      newStatus: 'Pendiente',
      operator: admin,
      nowIso
    });
    expect(resetStartedPending.ordenAceptadaAt).toBeNull();
    expect(resetStartedPending.saludoWhatsappAt).toBeNull();

    // 4. Bloquea pasar Retiro en Bodega a En Ruta y transiciones sobre Entregado/Anulado
    expect(() =>
      buildOrderStatusTransitionPatch({
        liveOrder: { id: 'o2', estado: 'Pendiente', tipoEntrega: 'RETIRO_BODEGA' },
        newStatus: 'En Ruta',
        operator: admin,
        nowIso
      })
    ).toThrow();
    expect(() =>
      buildOrderStatusTransitionPatch({
        liveOrder: { id: 'o3', estado: 'Entregado' },
        newStatus: 'Pendiente',
        operator: admin,
        nowIso
      })
    ).toThrow();
  });

  it('reasigna pedidos sin heredar progreso del domiciliario anterior ni colisionar ordenRuta ni bloquear paradas previas del nuevo domiciliario', () => {
    const desp = { id: 'desp1', nombre: 'Despachador 1' };
    const nowIso = '2026-12-17T18:30:00Z';

    // Domiciliario B ya tiene una orden activa con ordenRuta: 2 (porque la #1 ya se entregó)
    const courierBOrder = {
      id: 'b1',
      consecutivo: 'PED-200',
      clienteNombre: 'Cliente B1',
      domiciliarioId: 'domB',
      tipoEntrega: 'DOMICILIARIO',
      estado: 'Pendiente',
      ordenRuta: 2,
      fecha: '2026-12-17T18:10:00Z'
    };
    // Pedido de Domiciliario A (más antiguo, ya estaba En Ruta con aceptación/WhatsApp/llegada)
    const courierAOrder = {
      id: 'a1',
      consecutivo: 'PED-100',
      clienteNombre: 'Cliente A1',
      domiciliarioId: 'domA',
      domiciliario: 'Domi A',
      tipoEntrega: 'DOMICILIARIO',
      estado: 'En Ruta',
      ordenRuta: 1,
      ordenAceptadaAt: '2026-12-17T17:00:00Z',
      saludoWhatsappAt: '2026-12-17T17:02:00Z',
      llegadaClienteAt: '2026-12-17T17:15:00Z',
      fecha: '2026-12-17T16:50:00Z'
    };

    // getNextCourierRoutePosition devuelve 3 (strictly > maxPos 2) evitando colisión con ordenRuta: 2
    expect(getNextCourierRoutePosition('domB', [courierBOrder, courierAOrder], 'a1')).toBe(3);

    const { patch, assignmentChanged } = buildOrderReassignmentPatch({
      liveOrder: courierAOrder,
      nextCourier: { id: 'domB', nombre: 'Domi B' },
      orders: [courierBOrder, courierAOrder],
      operator: desp,
      nowIso
    });
    expect(assignmentChanged).toBe(true);
    expect(patch).toMatchObject({
      tipoEntrega: 'DOMICILIARIO',
      domiciliarioId: 'domB',
      domiciliario: 'Domi B',
      estado: 'Pendiente',
      ordenRuta: 3,
      ordenAceptadaAt: null,
      saludoWhatsappAt: null,
      llegadaClienteAt: null,
      ultimoCambioPorId: 'desp1'
    });

    // Verificar impacto real en la interfaz del Domiciliario B:
    const reassignedOrder = { ...courierAOrder, ...patch };
    const updatedList = [courierBOrder, reassignedOrder];
    const routeMap = computeCourierRouteMap(updatedList);
    expect(routeMap.get('b1')).toEqual({ stopNumber: 1, totalStops: 2 });
    expect(routeMap.get('a1')).toEqual({ stopNumber: 2, totalStops: 2 });

    // La orden previa de Domi B (b1) SIGUE desbloqueada como Parada #1 y la reasignada (a1) espera su turno como Parada #2
    expect(getBlockingCourierOrder(courierBOrder, updatedList)).toBeNull();
    expect(getBlockingCourierOrder(reassignedOrder, updatedList)?.blockingOrder.id).toBe('b1');

    // Reasignar a Retiro en Bodega limpia domiciliarioId, ordenRuta y progreso del domiciliario
    const toPickup = buildOrderReassignmentPatch({
      liveOrder: courierAOrder,
      nextCourier: null,
      isDeliveryApp: false,
      orders: [courierAOrder],
      operator: desp,
      nowIso
    });
    expect(toPickup.patch).toMatchObject({
      tipoEntrega: 'RETIRO_BODEGA',
      domiciliarioId: null,
      domiciliario: 'Retiro en Bodega',
      ordenRuta: null,
      estado: 'Pendiente',
      ordenAceptadaAt: null,
      saludoWhatsappAt: null,
      llegadaClienteAt: null
    });
  });

  it('registra abonos/adelantos de nómina, aísla por rol y descuenta FIFO con arrastre de saldo sin duplicar egresos', () => {
    const admin = { id: 'adm1', nombre: 'Admin', rol: 'Administrador' };
    const emp = { id: 'emp1', nombre: 'David L.' };

    const adv1 = {
      id: 'm_adv1',
      ...buildPayrollAdvanceMovementPayload({
        employee: emp,
        rolNomina: 'DOMICILIARIO',
        monto: 60000,
        medioPago: 'Efectivo',
        notas: 'Adelanto miércoles',
        operator: admin,
        nowIso: '2026-12-16T15:00:00Z',
        consecutivo: 'ADN-001'
      })
    };
    const adv2 = {
      id: 'm_adv2',
      ...buildPayrollAdvanceMovementPayload({
        employee: emp,
        rolNomina: 'DOMICILIARIO',
        monto: 40000,
        medioPago: 'Transferencia',
        notas: 'Adelanto viernes',
        operator: admin,
        nowIso: '2026-12-18T15:00:00Z',
        consecutivo: 'ADN-002'
      })
    };
    const advDesp = {
      id: 'm_adv3',
      ...buildPayrollAdvanceMovementPayload({
        employee: emp,
        rolNomina: 'DESPACHADOR',
        monto: 30000,
        medioPago: 'Efectivo',
        operator: admin,
        nowIso: '2026-12-17T15:00:00Z',
        consecutivo: 'ADN-003'
      })
    };

    // Compatible con reglas de Firestore (<=25 campos) y descuenta de Bolsa Operativa
    expect(Object.keys(adv1).length).toBeLessThanOrEqual(25);
    expect(isPayrollAdvanceMovement(adv1)).toBe(true);
    expect(adv1.tipo).toBe('GASTO_OPERATIVO');
    expect(adv1.montoOperativo).toBe(-60000);
    expect(adv1.bolsaOrigen).toBe('OPERATIVA');
    expect(getPayrollAdvancePendingBalance(adv1)).toBe(60000);

    // Validación de monto > 0
    expect(() =>
      buildPayrollAdvanceMovementPayload({ employee: emp, monto: 0, operator: admin })
    ).toThrow();

    // Aislamiento por rolNomina para empleados con doble rol
    const domPending = getPendingPayrollAdvances({
      movements: [adv2, advDesp, adv1],
      employeeId: 'emp1',
      rolNomina: 'DOMICILIARIO'
    });
    expect(domPending.map((a) => a.id)).toEqual(['m_adv1', 'm_adv2']);

    const despPending = getPendingPayrollAdvances({
      movements: [adv2, advDesp, adv1],
      employeeId: 'emp1',
      rolNomina: 'DESPACHADOR'
    });
    expect(despPending.map((a) => a.id)).toEqual(['m_adv3']);

    // Deducción FIFO cuando adelantos ($100,000) > bruto semanal ($70,000): neto $0 y arrastre de $30,000
    const firstSettlement = computePayrollAdvanceDeduction({
      grossAmount: 70000,
      pendingAdvances: domPending
    });
    expect(firstSettlement.totalPendingAdvances).toBe(100000);
    expect(firstSettlement.appliedTotal).toBe(70000);
    expect(firstSettlement.netToPay).toBe(0);
    expect(firstSettlement.remainingCarryOver).toBe(30000);
    expect(firstSettlement.updates).toHaveLength(2);
    expect(firstSettlement.updates[0]).toMatchObject({
      appliedNow: 60000,
      nextMontoAplicado: 60000,
      nextSaldoPendiente: 0,
      fullySettled: true
    });
    expect(firstSettlement.updates[1]).toMatchObject({
      appliedNow: 10000,
      nextMontoAplicado: 10000,
      nextSaldoPendiente: 30000,
      fullySettled: false
    });

    // Semana siguiente: el saldo restante ($30,000) de adv2 se descuenta de un bruto de $150,000 -> neto $120,000
    const updatedAdv1 = {
      ...adv1,
      montoAplicado: 60000,
      saldoPendienteAdelanto: 0,
      liquidacionId: 'liq1'
    };
    const updatedAdv2 = {
      ...adv2,
      montoAplicado: 10000,
      saldoPendienteAdelanto: 30000,
      liquidacionId: null
    };
    const nextWeekPending = getPendingPayrollAdvances({
      movements: [updatedAdv1, updatedAdv2],
      employeeId: 'emp1',
      rolNomina: 'DOMICILIARIO'
    });
    expect(nextWeekPending.map((a) => a.id)).toEqual(['m_adv2']);

    const secondSettlement = computePayrollAdvanceDeduction({
      grossAmount: 150000,
      pendingAdvances: nextWeekPending
    });
    expect(secondSettlement.appliedTotal).toBe(30000);
    expect(secondSettlement.netToPay).toBe(120000);
    expect(secondSettlement.remainingCarryOver).toBe(0);
    expect(secondSettlement.updates[0].fullySettled).toBe(true);

    // Editar adelanto en Caja y Gastos recalcula saldoPendienteAdelanto y bloquea bajar por debajo de lo aplicado
    const editedPatch = buildEditedMovementPayload({
      movement: updatedAdv2,
      descripcion: 'Adelanto ajustado',
      categoria: 'Nómina / Adelanto',
      monto: 50000,
      medioPago: 'Transferencia',
      operator: admin
    });
    expect(editedPatch.saldoPendienteAdelanto).toBe(40000);
    expect(editedPatch.montoOperativo).toBe(-50000);

    expect(() =>
      buildEditedMovementPayload({
        movement: updatedAdv2,
        descripcion: 'Adelanto inválido',
        categoria: 'Nómina / Adelanto',
        monto: 5000,
        medioPago: 'Transferencia',
        operator: admin
      })
    ).toThrow();
  });

  it('filtra apps de navegación según iOS vs Android y construye enlaces válidos para Google Maps, Waze y Apple Maps', () => {
    expect(isAppleMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', 'iPhone', 5)).toBe(true);
    expect(isAppleMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true);
    expect(isAppleMobileDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5)).toBe(false);
    expect(isAppleMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0)).toBe(false);

    expect(getAvailableNavigationApps(false).map((a) => a.id)).toEqual(['google_maps', 'waze']);
    expect(getAvailableNavigationApps(true).map((a) => a.id)).toEqual([
      'google_maps',
      'waze',
      'apple_maps'
    ]);

    expect(normalizePreferredNavigationApp('waze', false)).toBe('waze');
    expect(normalizePreferredNavigationApp('apple_maps', false)).toBeNull();
    expect(normalizePreferredNavigationApp('apple_maps', true)).toBe('apple_maps');
    expect(getNavigationAppLabel('waze')).toBe('Waze');
    expect(getNavigationAppLabel('apple_maps')).toBe('Apple Maps');
    expect(getNavigationAppLabel('google_maps')).toBe('Google Maps');

    const mapsPinUrl = 'https://www.google.com/maps/@4.6512,-74.0835,17z';
    const origin = { lat: 4.61, lng: -74.07 };

    expect(
      buildNavigationAppUrl({
        appId: 'waze',
        ubicacionUrl: mapsPinUrl,
        direccion: 'Calle 50 # 10-20',
        originCoords: origin
      })
    ).toBe('https://waze.com/ul?ll=4.6512,-74.0835&navigate=yes');

    expect(
      buildNavigationAppUrl({
        appId: 'apple_maps',
        ubicacionUrl: mapsPinUrl,
        direccion: 'Calle 50 # 10-20',
        originCoords: origin
      })
    ).toBe('https://maps.apple.com/?saddr=4.61,-74.07&daddr=4.6512,-74.0835&dirflg=d');

    const shortUrl = 'https://maps.app.goo.gl/abc123XYZ';
    expect(
      buildNavigationAppUrl({
        appId: 'waze',
        ubicacionUrl: shortUrl,
        direccion: 'Cra 15 # 85-10, Bogotá'
      })
    ).toBe('https://waze.com/ul?q=Cra%2015%20%23%2085-10%2C%20Bogot%C3%A1&navigate=yes');

    expect(
      buildNavigationAppUrl({
        appId: 'apple_maps',
        ubicacionUrl: shortUrl,
        direccion: 'Cra 15 # 85-10, Bogotá'
      })
    ).toBe('https://maps.apple.com/?daddr=Cra%2015%20%23%2085-10%2C%20Bogot%C3%A1&dirflg=d');

    expect(isShortenedOpaqueMapUrlWithoutAddress(shortUrl, 'Cra 15 # 85-10')).toBe(false);
    expect(isShortenedOpaqueMapUrlWithoutAddress(shortUrl, '')).toBe(true);

    expect(
      buildNavigationAppUrl({
        appId: 'waze',
        ubicacionUrl: shortUrl,
        direccion: ''
      })
    ).toBe(shortUrl);
  });
});

describe('findMatchingExistingClients (detección de clientes duplicados al registrar)', () => {
  const existingClients = [
    {
      id: 'c1',
      nombre: 'María José Ramírez',
      telefono: '+57 316 227-0432',
      direccion: 'Calle 15 # 4-20, Granada'
    },
    {
      id: 'c2',
      nombre: 'Mateo Castilla López',
      telefono: '3005551234',
      direccion: 'Carrera 8 # 12-45'
    },
    {
      id: 'c3',
      nombre: 'Droguería Central',
      telefono: '3119998877',
      direccion: 'Av. Roosevelt # 25-10'
    }
  ];

  it('detecta coincidencia exacta de teléfono sin importar formato ni prefijo +57', () => {
    const matches = findMatchingExistingClients(
      { nombre: 'Otro Nombre', telefono: '3162270432', direccion: '' },
      existingClients
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].client.id).toBe('c1');
    expect(matches[0].matchedPhone).toBe(true);
    expect(matches[0].reasons).toContain('Mismo número telefónico');
  });

  it('detecta nombre exacto ignorando mayúsculas/tildes y prioriza coincidencia de teléfono sobre nombre', () => {
    const matches = findMatchingExistingClients(
      { nombre: 'maria jose ramirez', telefono: '300 555 1234', direccion: '' },
      existingClients
    );
    expect(matches).toHaveLength(2);
    expect(matches[0].client.id).toBe('c2');
    expect(matches[0].matchedPhone).toBe(true);
    expect(matches[1].client.id).toBe('c1');
    expect(matches[1].matchedName).toBe(true);
  });

  it('detecta nombres muy similares por tokens y dirección exacta normalizada', () => {
    const bySimilarName = findMatchingExistingClients(
      { nombre: 'Mateo Castilla', telefono: '', direccion: '' },
      existingClients
    );
    expect(bySimilarName).toHaveLength(1);
    expect(bySimilarName[0].client.id).toBe('c2');
    expect(bySimilarName[0].matchedSimilarName).toBe(true);

    const byAddress = findMatchingExistingClients(
      { nombre: 'Nuevo Contacto', telefono: '', direccion: 'Av Roosevelt 25-10' },
      existingClients
    );
    expect(byAddress).toHaveLength(1);
    expect(byAddress[0].client.id).toBe('c3');
    expect(byAddress[0].matchedAddress).toBe(true);
  });

  it('no genera falsos positivos con teléfonos muy cortos, direcciones cortas ni clientes distintos y respeta excludeClientId', () => {
    expect(
      findMatchingExistingClients(
        { nombre: 'Ana Pérez', telefono: '123', direccion: 'Cali' },
        existingClients
      )
    ).toEqual([]);

    expect(
      findMatchingExistingClients(
        { nombre: 'María José Ramírez', telefono: '3162270432', direccion: 'Calle 15 # 4-20, Granada' },
        existingClients,
        { excludeClientId: 'c1' }
      )
    ).toEqual([]);
  });
});

describe('validateBulkDispatchRows (carga masiva de despachos y entregas)', () => {
  const products = [
    { id: 'p1', sku: 'FER-001', nombre: 'Vitamina C', precio: 20000, costo: 12000, stock: 5, activo: true },
    { id: 'p2', sku: 'FER-002', nombre: 'Colágeno', precio: 50000, costo: 30000, stock: 3, activo: true }
  ];
  const clients = [
    {
      id: 'c1',
      nombre: 'Farmacia Norte',
      telefono: '3162270432',
      direccion: 'Calle 10 # 5-20',
      ubicacionUrl: 'https://maps.app.goo.gl/norte',
      tarifaTipo: 'Especial',
      descuentoFijo: 10,
      limiteCredito: 100000,
      saldoCxC: 20000,
      saldoAFavor: 0
    }
  ];
  const staff = [
    { id: 'dom1', uid: 'dom1', nombre: 'Jhon F.', rol: 'Domiciliario', activo: true }
  ];

  it('agrupa filas con el mismo grupo en un solo pedido, aplica tarifa especial y permite productos manuales', () => {
    const res = validateBulkDispatchRows(
      [
        {
          grupo: 'PED-1',
          cliente: 'Farmacia Norte',
          producto: 'FER-001',
          cantidad: 2,
          domiciliario: 'Jhon',
          domicilioCosto: 5000,
          medioPago: 'Efectivo',
          estado: 'Pendiente',
          fecha: '2026-12-20'
        },
        {
          grupo: 'PED-1',
          producto: 'Producto Especial Manual',
          cantidad: 1,
          precioUnitario: '$15.000'
        },
        {
          cliente: 'Cliente Walk-in',
          producto: 'FER-002',
          cantidad: 1,
          medioPago: 'Efectivo',
          estado: 'Entregado'
        }
      ],
      { existingProducts: products, existingClients: clients, staff, isAdmin: false }
    );

    expect(res.errors).toEqual([]);
    expect(res.validOrders).toHaveLength(2);

    const grouped = res.validOrders[0];
    expect(grouped.clienteId).toBe('c1');
    expect(grouped.items).toHaveLength(2);
    expect(grouped.items[1].esManual).toBe(true);
    expect(grouped.items[1].precioUnitario).toBe(15000);
    expect(grouped.assignedCourier?.id).toBe('dom1');
    // Subtotal: 2*20000 + 15000 = 55000; 10% tarifa especial = 5500; + 5000 domi = 54500
    expect(grouped.totals.totalFinal).toBe(54500);
    expect(grouped.estado).toBe('Pendiente');

    const delivered = res.validOrders[1];
    expect(delivered.clienteRegistrado).toBe(false);
    expect(delivered.domiciliarioNombre).toBe('Retiro en Bodega');
    expect(delivered.estado).toBe('Entregado');
    expect(res.summary.deliveredCount).toBe(1);
    expect(res.summary.pendingCount).toBe(1);
    expect(res.summary.manualItemsCount).toBe(1);
  });

  it('valida stock acumulado entre filas, cupo de crédito acumulado y bloquea estado En Ruta para despachador', () => {
    const res = validateBulkDispatchRows(
      [
        {
          cliente: '3162270432',
          producto: 'FER-001',
          cantidad: 4,
          medioPago: 'Crédito'
        },
        {
          cliente: 'Farmacia Norte',
          producto: 'FER-001',
          cantidad: 2,
          medioPago: 'Efectivo'
        },
        {
          cliente: 'Cliente Desconocido',
          producto: 'FER-002',
          cantidad: 1,
          medioPago: 'Crédito'
        },
        {
          cliente: 'Cliente Normal',
          producto: 'FER-002',
          cantidad: 1,
          domiciliario: 'Jhon F.',
          estado: 'En Ruta'
        }
      ],
      { existingProducts: products, existingClients: clients, staff, isAdmin: false, allowNegativeStock: false }
    );

    // Row 1 succeeds: 4*20000 = 80000 - 10% = 72000 <= 80000 available credit (100000 - 20000); leaves 1 stock
    expect(res.validOrders).toHaveLength(1);
    expect(res.validOrders[0].clienteId).toBe('c1');
    expect(res.validOrders[0].totals.saldoCredito).toBe(72000);

    // Row 2 fails cumulative stock when allowNegativeStock is explicitly false (only 1 remaining, requested 2)
    // Row 3 fails credit without registered client
    // Row 4 fails En Ruta for Despachador
    expect(res.errors).toHaveLength(3);
    expect(res.errors[0].message).toContain('stock acumulado insuficiente');
    expect(res.errors[1].message).toContain('requieren un cliente registrado');
    expect(res.errors[2].message).toContain('solo puede cargar estados');
  });
});

describe('Meta mínima diaria 24h (desde 22/12/2026 08:00 a.m.) y discriminación por medio de pago', () => {
  it('calcula correctamente la ventana 24h antes, durante el día 1 y en el corte de las 8:00 a.m. del día siguiente', () => {
    const beforeStart = getDailyGoalWindow(new Date('2026-12-22T07:59:00-05:00'));
    expect(beforeStart.active).toBe(false);
    expect(beforeStart.windowKey).toBeNull();

    const day1 = getDailyGoalWindow(new Date('2026-12-22T20:30:00-05:00'));
    expect(day1.active).toBe(true);
    expect(day1.windowKey).toBe('2026-12-22_0800');
    expect(day1.cycleIndex).toBe(0);

    // 7:59 a.m. del 23 de dic todavía pertenece a la jornada del 22
    const stillDay1 = getDailyGoalWindow(new Date('2026-12-23T07:59:59-05:00'));
    expect(stillDay1.windowKey).toBe('2026-12-22_0800');

    // 8:00 a.m. del 23 de dic reinicia automáticamente a la jornada del 23
    const day2 = getDailyGoalWindow(new Date('2026-12-23T08:00:00-05:00'));
    expect(day2.windowKey).toBe('2026-12-23_0800');
    expect(day2.cycleIndex).toBe(1);
  });

  it('suma todos los ingresos independientemente del medio de pago, discrimina por medio y dispara meta >= $1.000.000', () => {
    const refDate = new Date('2026-12-22T21:00:00-05:00');
    const movements = [
      // Fuera de ventana (antes de 8am) -> no cuenta
      { tipo: 'VENTA', monto: 500000, medioPago: 'Efectivo', fecha: '2026-12-22T07:30:00-05:00' },
      // Venta Mixta dentro de ventana
      {
        tipo: 'VENTA',
        monto: 450000,
        deltaEfectivo: 300000,
        deltaTransferencia: 150000,
        deltaDatafono: 0,
        medioPago: 'Mixto',
        fecha: '2026-12-22T10:00:00-05:00'
      },
      // Abono cliente por Datáfono
      {
        tipo: 'ABONO_CLIENTE',
        monto: 250000,
        medioPago: 'Datáfono',
        fecha: '2026-12-22T14:00:00-05:00'
      },
      // Cruce interno de Saldo a Favor -> no debe duplicar ingreso
      {
        tipo: 'ABONO_CLIENTE',
        monto: 80000,
        medioPago: 'Saldo a Favor',
        fecha: '2026-12-22T15:00:00-05:00'
      },
      // Anulación parcial en efectivo
      {
        tipo: 'ANULACION',
        monto: 50000,
        deltaEfectivo: 50000,
        deltaTransferencia: 0,
        deltaDatafono: 0,
        medioPago: 'Efectivo',
        fecha: '2026-12-22T16:00:00-05:00'
      },
      // Gasto operativo -> no es ingreso
      {
        tipo: 'GASTO_OPERATIVO',
        monto: 100000,
        medioPago: 'Efectivo',
        fecha: '2026-12-22T17:00:00-05:00'
      }
    ];
    const orders = [
      // Pedido con saldo a crédito vigente dentro de la jornada
      {
        id: 'o1',
        estado: 'Entregado',
        saldoPendiente: 400000,
        saldoAFavorAplicado: 50000,
        fecha: '2026-12-22T18:00:00-05:00'
      },
      // Pedido anulado -> no cuenta
      {
        id: 'o2',
        estado: 'Anulado',
        saldoPendiente: 900000,
        fecha: '2026-12-22T19:00:00-05:00'
      }
    ];

    const res = computeDailyGoalIncomeBreakdown({
      movements,
      orders,
      referenceDate: refDate,
      goalAmount: DEFAULT_DAILY_SALES_GOAL,
      startIso: DAILY_SALES_GOAL_START_ISO
    });

    expect(res.window.active).toBe(true);
    expect(res.breakdown.efectivo).toBe(250000); // 300k - 50k anulación
    expect(res.breakdown.transferencia).toBe(150000);
    expect(res.breakdown.datafono).toBe(250000);
    expect(res.breakdown.credito).toBe(400000);
    expect(res.breakdown.saldoAFavorAplicado).toBe(50000);
    expect(res.totalRecaudadoCaja).toBe(650000);
    expect(res.totalIngresos).toBe(1050000);
    expect(res.reachedGoal).toBe(true);
    expect(res.excessAmount).toBe(50000);
    expect(res.progressPct).toBe(100);
  });
});

describe('Auditoría Nómina (Malla vs. Real), filtro de fechas y Notas Rápidas -> Carga Masiva', () => {
  it('compara Estimado Malla vs Estimado Real por colaborador (Domiciliario y Despachador) detectando cumplidos, incompletos e inasistencias', () => {
    const schedules = [
      {
        id: 'sch-dom',
        uid: 'dom1',
        weekStart: '2026-12-16',
        dias: {
          miercoles: '18:00 - 23:59',
          jueves: '18:00 - 23:59',
          viernes: '00:00 - 06:00'
        }
      },
      {
        id: 'sch-desp',
        uid: 'desp1',
        weekStart: '2026-12-16',
        dias: {
          miercoles: '14:00 - 22:00'
        }
      }
    ];

    const shifts = [
      // Miércoles cumplido al 100% (Domi noche = $50.000)
      {
        id: 'sh1',
        domiciliarioId: 'dom1',
        tipoTurno: 'NOCHE_18_24',
        valorTurno: 50000,
        estado: 'FINALIZADO',
        fechaClave: '2026-12-16',
        inicioAt: '2026-12-16T18:00:00-05:00',
        finAt: '2026-12-16T23:59:00-05:00'
      },
      // Jueves incompleto (solo trabajó 3 horas de ~6h -> ~50%)
      {
        id: 'sh2',
        domiciliarioId: 'dom1',
        tipoTurno: 'NOCHE_18_24',
        valorTurno: 50000,
        estado: 'FINALIZADO',
        fechaClave: '2026-12-17',
        inicioAt: '2026-12-17T19:00:00-05:00',
        finAt: '2026-12-17T22:00:00-05:00'
      },
      // Viernes: sin shift -> INASISTENCIA (malla $70.000, real $0)
      // Despachador miércoles: 8h programadas ($80.000), llegó 1h tarde (7h pagables = $70.000)
      {
        id: 'sh3',
        domiciliarioId: 'desp1',
        tipoTurno: DISPATCHER_SHIFT_TYPE,
        tarifaHora: 10000,
        valorTurno: 0,
        estado: 'FINALIZADO',
        fechaClave: '2026-12-16',
        inicioAt: '2026-12-16T15:00:00-05:00',
        finAt: '2026-12-16T22:00:00-05:00'
      }
    ];

    const config = {
      tarifaTurnoNoche: 50000,
      tarifaTurnoMadrugada: 70000,
      tarifaHoraDespachador: 10000
    };
    const nowDate = new Date('2026-12-20T12:00:00-05:00');

    const domAudit = evaluateEmployeeScheduleVsActual({
      employee: { id: 'dom1', nombre: 'Carlos Domi' },
      role: 'DOMICILIARIO',
      schedules,
      shifts,
      fromDate: '2026-12-16',
      toDate: '2026-12-18',
      config,
      nowDate
    });

    expect(domAudit.estimadoMallaTotal).toBe(170000); // 50k + 50k + 70k
    expect(domAudit.cumplidosCount).toBe(1);
    expect(domAudit.incompletosCount).toBe(1);
    expect(domAudit.inasistenciasCount).toBe(1);
    expect(domAudit.estimadoRealTotal).toBeGreaterThan(70000);
    expect(domAudit.estimadoRealTotal).toBeLessThan(80000);
    expect(domAudit.diferenciaTotal).toBeLessThan(0);

    const despAudit = evaluateEmployeeScheduleVsActual({
      employee: { id: 'desp1', nombre: 'Laura Desp' },
      role: 'DESPACHADOR',
      schedules,
      shifts,
      fromDate: '2026-12-16',
      toDate: '2026-12-16',
      config,
      nowDate
    });

    expect(despAudit.estimadoMallaTotal).toBe(80000);
    expect(despAudit.estimadoRealTotal).toBe(70000);
    expect(despAudit.diferenciaTotal).toBe(-10000);
    expect(despAudit.incompletosCount).toBe(1);

    // Date range helpers
    expect(isDateKeyInRange('2026-12-17', '2026-12-16', '2026-12-18')).toBe(true);
    expect(isDateKeyInRange('2026-12-15', '2026-12-16', '2026-12-18')).toBe(false);
    expect(isIsoInDateRange('2026-12-17T23:30:00-05:00', '2026-12-17', '2026-12-17')).toBe(true);
  });

  it('convierte Notas Rápidas en filas con las 16 columnas oficiales listas para Carga Masiva', () => {
    const rows = convertQuickNotesToBulkRows([
      {
        tipo: 'DESPACHO',
        texto: 'Entregar rápido en portería',
        cliente: 'Farmacia Norte',
        telefono: '3162270432',
        direccion: 'Calle 10 # 5-20',
        producto: 'FER-001',
        cantidad: 2,
        precioUnitario: 20000,
        domiciliario: 'Jhon F.',
        domicilioCosto: 5000,
        medioPago: 'Transferencia',
        estadoPedido: 'Pendiente',
        creadoPor: 'Laura',
        fecha: '2026-12-22T14:00:00-05:00'
      }
    ]);

    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0])).toEqual(BULK_DISPATCH_TEMPLATE_HEADERS);
    expect(rows[0]).toMatchObject({
      cliente: 'Farmacia Norte',
      producto: 'FER-001',
      cantidad: 2,
      precioUnitario: 20000,
      domiciliario: 'Jhon F.',
      domicilioCosto: 5000,
      medioPago: 'Transferencia',
      estado: 'Pendiente',
      fecha: '2026-12-22'
    });
    expect(rows[0].observaciones).toContain('Entregar rápido en portería');
    expect(rows[0].observaciones).toContain('Nota de Laura');
  });
});

describe('Admin zero-stock dispatches & unidades pendientes de ingresar', () => {
  it('permite al Admin despachar con stock 0 o parcial manteniendo stock >= 0 y registrando pendientes', () => {
    expect(
      computeAdminStockDeduction({ liveStock: 0, livePending: 0, qty: 3, allowZeroStock: true })
    ).toEqual({
      allowed: true,
      stockUsed: 0,
      pendingAdded: 3,
      nextStock: 0,
      nextPending: 3
    });

    expect(
      computeAdminStockDeduction({ liveStock: 2, livePending: 1, qty: 5, allowZeroStock: true })
    ).toEqual({
      allowed: true,
      stockUsed: 2,
      pendingAdded: 3,
      nextStock: 0,
      nextPending: 4
    });

    expect(
      computeAdminStockDeduction({ liveStock: 0, livePending: 0, qty: 1, allowZeroStock: false })
    ).toEqual({
      allowed: false,
      stockUsed: 0,
      pendingAdded: 0,
      nextStock: 0,
      nextPending: 0
    });
  });

  it('cubre primero unidades pendientes de ingresar al reponer inventario y suma el excedente a stock', () => {
    expect(
      computeStockReplenishment({ liveStock: 0, livePending: 5, addedQty: 2, coverPendingFirst: true })
    ).toEqual({
      pendingCovered: 2,
      stockAdded: 0,
      nextStock: 0,
      nextPending: 3
    });

    expect(
      computeStockReplenishment({ liveStock: 0, livePending: 5, addedQty: 8, coverPendingFirst: true })
    ).toEqual({
      pendingCovered: 5,
      stockAdded: 3,
      nextStock: 3,
      nextPending: 0
    });
  });

  it('conserva el inventario exacto al anular pedidos con stock parcial/pendiente (antes o después de reponer)', () => {
    expect(
      computeOrderCancelStockRestore({
        liveStock: 0,
        livePending: 3,
        totalQty: 5,
        stockReduction: 2,
        stockPendingAddition: 3
      })
    ).toEqual({
      pendingReduced: 3,
      stockRestored: 2,
      nextStock: 2,
      nextPending: 0
    });

    expect(
      computeOrderCancelStockRestore({
        liveStock: 0,
        livePending: 1,
        totalQty: 5,
        stockReduction: 2,
        stockPendingAddition: 3
      })
    ).toEqual({
      pendingReduced: 1,
      stockRestored: 4,
      nextStock: 4,
      nextPending: 0
    });
  });

  it('ajusta stock y pendientes al editar cantidades de un pedido', () => {
    expect(
      computeOrderEditStockDelta({
        liveStock: 0,
        livePending: 3,
        delta: 2,
        prevStockReduction: 0,
        prevPendingAdded: 3,
        allowZeroStock: true
      })
    ).toEqual({
      allowed: true,
      nextStock: 0,
      nextPending: 5,
      nextStockReduction: 0,
      nextPendingAdded: 5
    });

    expect(
      computeOrderEditStockDelta({
        liveStock: 0,
        livePending: 5,
        delta: -4,
        prevStockReduction: 0,
        prevPendingAdded: 5,
        allowZeroStock: true
      })
    ).toEqual({
      allowed: true,
      nextStock: 0,
      nextPending: 1,
      nextStockReduction: 0,
      nextPendingAdded: 1
    });
  });

  it('permite carga masiva de despachos con stock sin actualizar (stock negativo) para Admin y Despachador', () => {
    const products = [
      { id: 'p1', sku: 'FER-001', nombre: 'Producto Sin Stock', precio: 25000, costo: 15000, stock: 0, activo: true }
    ];
    const rows = [
      {
        cliente: 'Cliente Prueba',
        producto: 'FER-001',
        cantidad: 2,
        medioPago: 'Efectivo',
        estado: 'Pendiente'
      }
    ];

    const adminRes = validateBulkDispatchRows(rows, {
      existingProducts: products,
      existingClients: [],
      staff: [],
      isAdmin: true
    });
    expect(adminRes.errors).toEqual([]);
    expect(adminRes.validOrders).toHaveLength(1);
    expect(adminRes.validOrders[0].pendingStockUnits).toBe(2);
    expect(adminRes.summary.ordersWithPendingStockCount).toBe(1);
    expect(adminRes.summary.pendingStockUnitsTotal).toBe(2);

    const dispatcherRes = validateBulkDispatchRows(rows, {
      existingProducts: products,
      existingClients: [],
      staff: [],
      isAdmin: false
    });
    expect(dispatcherRes.errors).toEqual([]);
    expect(dispatcherRes.validOrders).toHaveLength(1);
    expect(dispatcherRes.validOrders[0].pendingStockUnits).toBe(2);
  });

  it('compara, resta y totaliza productos con stock negativo al cargar stock (modos replace y add)', () => {
    const existingProducts = [
      {
        id: 'p1',
        sku: 'FER-001',
        nombre: 'Producto A',
        costo: 10000,
        precio: 20000,
        stock: 0,
        unidadesPendientesIngreso: 4,
        minStock: 2,
        activo: true
      },
      {
        id: 'p2',
        sku: 'FER-002',
        nombre: 'Producto B',
        costo: 5000,
        precio: 12000,
        stock: 0,
        unidadesPendientesIngreso: 5,
        minStock: 2,
        activo: true
      },
      {
        id: 'p3',
        sku: 'FER-003',
        nombre: 'Producto C No En Archivo',
        costo: 4000,
        precio: 9000,
        stock: 0,
        unidadesPendientesIngreso: 3,
        minStock: 2,
        activo: true
      }
    ];

    expect(getProductNetStock(existingProducts[0])).toBe(-4);
    expect(getProductNetStock({ stock: 10, unidadesPendientesIngreso: 0 })).toBe(10);

    // Modo replace: carga 10 para A (-4 => 6) y 2 para B (-5 => -3)
    const replaceRes = validateBulkImportRows(
      'products',
      [
        { sku: 'FER-001', nombre: 'Producto A', stock: '10' },
        { sku: 'FER-002', nombre: 'Producto B', stock: '2' }
      ],
      {
        existingProducts,
        isAdmin: true,
        stockMode: 'replace',
        reconcileNegativeStock: true
      }
    );
    expect(replaceRes.errors).toEqual([]);
    expect(replaceRes.toUpdate).toHaveLength(2);
    expect(replaceRes.toUpdate[0].pendingCovered).toBe(4);
    expect(replaceRes.toUpdate[0].payload.stock).toBe(6);
    expect(replaceRes.toUpdate[0].payload.unidadesPendientesIngreso).toBe(0);
    expect(replaceRes.toUpdate[1].pendingCovered).toBe(2);
    expect(replaceRes.toUpdate[1].payload.stock).toBe(0);
    expect(replaceRes.toUpdate[1].payload.unidadesPendientesIngreso).toBe(3);

    expect(replaceRes.negativeStockReconciliation.items).toHaveLength(2);
    expect(replaceRes.negativeStockReconciliation.totals).toEqual({
      productsCount: 2,
      totalPreviousNetStock: -9,
      totalPreviousPending: 9,
      totalUploadedStock: 12,
      totalDeductedUnits: 6,
      totalFinalStock: 6,
      totalRemainingPending: 3,
      totalFinalNetStock: 3
    });
    expect(replaceRes.negativeStockReconciliation.unmatchedNegativeCount).toBe(1);
    expect(replaceRes.negativeStockReconciliation.unmatchedNegativeUnits).toBe(3);

    // Modo add: suma 7 a Producto A (-4 => 3)
    const addRes = validateBulkImportRows(
      'products',
      [{ sku: 'FER-001', nombre: 'Producto A', stock: '7' }],
      {
        existingProducts: [existingProducts[0]],
        isAdmin: true,
        stockMode: 'add'
      }
    );
    expect(addRes.errors).toEqual([]);
    expect(addRes.toUpdate[0].pendingCovered).toBe(4);
    expect(addRes.toUpdate[0].payload.unidadesPendientesIngreso).toBe(0);
    expect(addRes.toUpdate[0].payload.stock).toBe(3);
  });

  it('soporta forma de pago Por Confirmar sin generar cobro ni crédito hasta confirmar la entrega', () => {
    const totals = calculatePosTotals({
      cart: [{ costoUnitario: 10000, precioUnitario: 25000, cantidad: 2 }],
      domicilioCosto: 5000,
      medioPago: 'Por Confirmar'
    });
    expect(totals.totalACobrar).toBe(55000);
    expect(totals.montoPagadoHoy).toBe(0);
    expect(totals.saldoCredito).toBe(0);

    const instruction = getCourierDeliveryInstruction({
      total: 55000,
      totalACobrar: 55000,
      montoPagado: 0,
      saldoPendiente: 0,
      medioPago: 'Por Confirmar',
      medioEsperadoEntrega: 'Por Confirmar',
      pagoPorConfirmar: true,
      valorEsperadoEntrega: 55000
    });
    expect(instruction.type).toBe('CONFIRMAR_PAGO');
    expect(instruction.amount).toBe(55000);
    expect(instruction.medioEsperado).toBe('Por Confirmar');
  });

  it('dispara alertas cada 15 minutos desde la asignación hasta que la entrega sea confirmada', () => {
    expect(DELIVERY_PENDING_ALERT_INTERVAL_MINUTES).toBe(15);
    const assignedAt = '2026-12-25T14:00:00.000Z';
    const order = {
      id: 'ord-alert-1',
      consecutivo: 'PED-900',
      estado: 'Pendiente',
      domiciliarioId: 'dom-1',
      domiciliario: 'Carlos',
      asignadoAt: assignedAt,
      fecha: '2026-12-25T13:50:00.000Z'
    };

    const at14Min = getDeliveryPendingAlertState(order, Date.parse('2026-12-25T14:14:00.000Z'));
    expect(at14Min.isOverdue).toBe(false);
    expect(at14Min.milestone).toBe(0);
    expect(at14Min.minutesUntilNext).toBe(1);

    const at15Min = getDeliveryPendingAlertState(order, Date.parse('2026-12-25T14:15:00.000Z'));
    expect(at15Min.isOverdue).toBe(true);
    expect(at15Min.milestone).toBe(1);
    expect(at15Min.severity).toBe('warning');

    const at31Min = getDeliveryPendingAlertState(order, Date.parse('2026-12-25T14:31:00.000Z'));
    expect(at31Min.milestone).toBe(2);
    expect(at31Min.severity).toBe('critical');

    const delivered = getDeliveryPendingAlertState(
      { ...order, estado: 'Entregado' },
      Date.parse('2026-12-25T14:45:00.000Z')
    );
    expect(delivered.active).toBe(false);
    expect(delivered.isOverdue).toBe(false);

    const due1 = collectDueDeliveryPendingAlerts([order], {
      nowMs: Date.parse('2026-12-25T14:16:00.000Z'),
      notifiedMap: {}
    });
    expect(due1.overdueOrders).toHaveLength(1);
    expect(due1.newlyDueAlerts).toHaveLength(1);

    const dueSameMilestone = collectDueDeliveryPendingAlerts([order], {
      nowMs: Date.parse('2026-12-25T14:29:00.000Z'),
      notifiedMap: { 'ord-alert-1': 1 }
    });
    expect(dueSameMilestone.overdueOrders).toHaveLength(1);
    expect(dueSameMilestone.newlyDueAlerts).toHaveLength(0);

    const dueSecondMilestone = collectDueDeliveryPendingAlerts([order], {
      nowMs: Date.parse('2026-12-25T14:30:00.000Z'),
      notifiedMap: { 'ord-alert-1': 1 }
    });
    expect(dueSecondMilestone.newlyDueAlerts).toHaveLength(1);
    expect(dueSecondMilestone.newlyDueAlerts[0].milestone).toBe(2);
  });

  it('permite reasignar tipo de entrega y reindexar la posición de prioridad de ruta sin colisiones', () => {
    const activeOrders = [
      { id: 'o1', estado: 'Pendiente', domiciliarioId: 'domB', tipoEntrega: 'DOMICILIARIO', ordenRuta: 1 },
      { id: 'o2', estado: 'Pendiente', domiciliarioId: 'domB', tipoEntrega: 'DOMICILIARIO', ordenRuta: 2 },
      { id: 'o3', estado: 'En Ruta', domiciliarioId: 'domA', tipoEntrega: 'DOMICILIARIO', ordenRuta: 1 },
      { id: 'o4', estado: 'Pendiente', domiciliarioId: 'domA', tipoEntrega: 'DOMICILIARIO', ordenRuta: 2 }
    ];

    const reindex = computeReindexedCourierRouteUpdates({
      targetOrderId: 'o3',
      targetCourierId: 'domB',
      desiredPosition: 1,
      activeOrders
    });
    expect(reindex.finalOrderRoutePos).toBe(1);
    expect(reindex.otherOrderUpdates).toEqual([
      { id: 'o1', ordenRuta: 2 },
      { id: 'o2', ordenRuta: 3 }
    ]);

    const compactedOld = computeCompactedCourierRouteUpdates({
      courierId: 'domA',
      excludeOrderId: 'o3',
      activeOrders
    });
    expect(compactedOld).toEqual([{ id: 'o4', ordenRuta: 1 }]);

    const { patch, routePositionChanged, assignmentChanged } = buildOrderReassignmentPatch({
      liveOrder: activeOrders[2],
      nextCourier: { id: 'domB', nombre: 'Domi B' },
      desiredRoutePosition: reindex.finalOrderRoutePos,
      orders: activeOrders,
      operator: { id: 'adm1', nombre: 'Admin' },
      nowIso: '2026-12-25T15:00:00.000Z'
    });
    expect(assignmentChanged).toBe(true);
    expect(routePositionChanged).toBe(false);
    expect(patch.ordenRuta).toBe(1);
    expect(patch.asignadoAt).toBe('2026-12-25T15:00:00.000Z');
  });

  it('permite al Administrador devolver una entrega confirmada a Pendiente y reasignarla automáticamente a Pendiente con prioridad', () => {
    const admin = { id: 'adm1', nombre: 'Admin', rol: 'Administrador' };
    const nowIso = '2026-12-25T16:00:00.000Z';
    const deliveredOrder = {
      id: 'ord-ent-1',
      estado: 'Entregado',
      tipoEntrega: 'RETIRO_BODEGA',
      domiciliarioId: null,
      domiciliario: 'Retiro en Bodega',
      fechaEntrega: '2026-12-25T15:30:00.000Z',
      valorRecibidoEntrega: 110000,
      recaudoEfectivoEntrega: 100000
    };

    const revertPatch = buildOrderStatusTransitionPatch({
      liveOrder: deliveredOrder,
      newStatus: 'Pendiente',
      operator: admin,
      nowIso,
      allowDeliveredRevert: true,
      orders: []
    });
    expect(revertPatch).toMatchObject({
      estado: 'Pendiente',
      fechaEntrega: null,
      asignadoAt: nowIso,
      valorRecibidoEntrega: 0,
      recaudoEfectivoEntrega: 0,
      confirmacionValorCompleto: false
    });

    const { patch: reassignPatch, revertedFromDelivered } = buildOrderReassignmentPatch({
      liveOrder: deliveredOrder,
      nextCourier: { id: 'domJhon', nombre: 'Jhon F.' },
      esDomiExtra: true,
      desiredRoutePosition: 1,
      allowDeliveredReassign: true,
      orders: [],
      operator: admin,
      nowIso
    });
    expect(revertedFromDelivered).toBe(true);
    expect(reassignPatch).toMatchObject({
      estado: 'Pendiente',
      tipoEntrega: 'DOMICILIARIO',
      domiciliarioId: 'domJhon',
      domiciliario: 'Jhon F.',
      esDomiExtra: true,
      ordenRuta: 1,
      fechaEntrega: null,
      asignadoAt: nowIso,
      valorRecibidoEntrega: 0,
      recaudoEfectivoEntrega: 0
    });
  });
});

describe('Carga semanal acumulada desde Lunes (ahorro cuota Firestore) y Arqueo de Caja Diario', () => {
  it('calcula el rango acumulado desde el lunes según el día de la semana en hora Bogotá', () => {
    // Lunes 2026-12-21 -> solo lunes (1 día)
    const mon = getMondayToTodayRange(new Date('2026-12-21T15:00:00.000Z'));
    expect(mon.startDateKey).toBe('2026-12-21');
    expect(mon.endDateKey).toBe('2026-12-21');
    expect(mon.dayCount).toBe(1);
    expect(mon.startIso).toBe('2026-12-21T05:00:00.000Z');

    // Martes 2026-12-22 -> Lunes y Martes (2 días)
    const tue = getMondayToTodayRange(new Date('2026-12-22T15:00:00.000Z'));
    expect(tue.startDateKey).toBe('2026-12-21');
    expect(tue.endDateKey).toBe('2026-12-22');
    expect(tue.dayCount).toBe(2);

    // Jueves 2026-12-24 -> Lun, Mar, Mié, Jue (4 días)
    const thu = getMondayToTodayRange(new Date('2026-12-24T18:00:00.000Z'));
    expect(thu.startDateKey).toBe('2026-12-21');
    expect(thu.endDateKey).toBe('2026-12-24');
    expect(thu.dayCount).toBe(4);

    // Domingo 2026-12-27 -> semana completa Lun a Dom (7 días)
    const sun = getMondayToTodayRange(new Date('2026-12-27T20:00:00.000Z'));
    expect(sun.startDateKey).toBe('2026-12-21');
    expect(sun.endDateKey).toBe('2026-12-27');
    expect(sun.dayCount).toBe(7);

    // Semana anterior desde el lunes actual
    const prev = getPreviousMondayWeekRange(thu.startDateKey);
    expect(prev.startDateKey).toBe('2026-12-14');
    expect(prev.endDateKey).toBe('2026-12-20');
    expect(prev.dayCount).toBe(7);

    // Cobertura de fechas y fusión de documentos en vivo + históricos
    const rangeScope = { mode: 'WEEK', ...thu };
    expect(isDateKeyCoveredByRange('2026-12-22', rangeScope)).toBe(true);
    expect(isDateKeyCoveredByRange('2026-12-19', rangeScope)).toBe(false);
    expect(isDateKeyCoveredByRange('2026-10-01', { mode: 'ALL' })).toBe(true);

    // getBogotaDateRangeIso ordena si vienen invertidas
    const swapped = getBogotaDateRangeIso('2026-12-20', '2026-12-15');
    expect(swapped.startDateKey).toBe('2026-12-15');
    expect(swapped.endDateKey).toBe('2026-12-20');

    const merged = mergeDocsByIdDesc(
      [{ id: 'a', fecha: '2026-12-24T15:00:00Z', estado: 'Entregado' }],
      [
        { id: 'a', fecha: '2026-12-24T15:00:00Z', estado: 'Pendiente' },
        { id: 'b', fecha: '2026-12-18T12:00:00Z', estado: 'Entregado' }
      ]
    );
    expect(merged.map((d) => `${d.id}:${d.estado}`)).toEqual(['a:Entregado', 'b:Entregado']);
  });

  it('discrimina el cierre y arqueo de caja diario por medio de pago, domiciliario y despachador sin duplicar ingresos', () => {
    const dateKey = '2026-12-24';
    const orders = [
      {
        id: 'ord-domi-1',
        fecha: '2026-12-24T15:00:00.000Z',
        fechaEntrega: '2026-12-24T16:00:00.000Z',
        estado: 'Entregado',
        tipoEntrega: 'DOMICILIARIO',
        domiciliarioId: 'dom1',
        domiciliario: 'Carlos Domi',
        despachador: 'Laura Desp',
        total: 100000,
        saldoPendiente: 0,
        movimientoId: 'mov-dispatch-none'
      },
      {
        id: 'ord-retiro-1',
        fecha: '2026-12-24T17:00:00.000Z',
        fechaEntrega: '2026-12-24T17:05:00.000Z',
        estado: 'Entregado',
        tipoEntrega: 'RETIRO_BODEGA',
        despachador: 'Laura Desp',
        total: 80000,
        saldoPendiente: 20000,
        saldoAFavorAplicado: 10000,
        movimientoId: 'mov-retiro-1'
      },
      {
        id: 'ord-pend-1',
        fecha: '2026-12-24T18:00:00.000Z',
        estado: 'Pendiente',
        tipoEntrega: 'DOMICILIARIO',
        domiciliarioId: 'dom1',
        domiciliario: 'Carlos Domi',
        despachador: 'Admin Jefe',
        total: 60000,
        saldoPendiente: 60000
      }
    ];

    const movements = [
      // Domiciliario cobra Mixto: $60k efectivo + $40k transferencia
      {
        id: 'mov-domi-pay',
        tipo: 'VENTA',
        referenciaId: 'ord-domi-1',
        fecha: '2026-12-24T16:00:00.000Z',
        monto: 100000,
        medioPago: 'Mixto',
        deltaEfectivo: 60000,
        deltaTransferencia: 40000,
        deltaDatafono: 0,
        usuario: 'Carlos Domi',
        rol: 'Domiciliario'
      },
      // Despachadora cobra retiro en bodega por Datáfono $50k
      {
        id: 'mov-retiro-1',
        tipo: 'VENTA',
        referenciaId: 'ord-retiro-1',
        fecha: '2026-12-24T17:00:00.000Z',
        monto: 50000,
        medioPago: 'Datáfono',
        deltaEfectivo: 0,
        deltaTransferencia: 0,
        deltaDatafono: 50000,
        usuario: 'Laura Desp',
        rol: 'Despachador'
      },
      // Abono cliente en efectivo recibido por Admin en bodega
      {
        id: 'mov-abono-1',
        tipo: 'ABONO_CLIENTE',
        fecha: '2026-12-24T18:10:00.000Z',
        monto: 30000,
        medioPago: 'Efectivo',
        usuario: 'Admin Jefe',
        rol: 'Administrador'
      },
      // Abono cliente desde Saldo a Favor -> no duplica caja
      {
        id: 'mov-abono-favor',
        tipo: 'ABONO_CLIENTE',
        fecha: '2026-12-24T18:15:00.000Z',
        monto: 10000,
        medioPago: 'Saldo a Favor',
        usuario: 'Admin Jefe',
        rol: 'Administrador'
      },
      // Gasto operativo en efectivo por Laura Desp
      {
        id: 'mov-gasto-1',
        tipo: 'GASTO_OPERATIVO',
        fecha: '2026-12-24T19:00:00.000Z',
        monto: 20000,
        medioPago: 'Efectivo',
        usuario: 'Laura Desp',
        rol: 'Despachador'
      },
      // Movimiento de otro día -> debe excluirse
      {
        id: 'mov-prev-day',
        tipo: 'VENTA',
        fecha: '2026-12-23T19:00:00.000Z',
        monto: 500000,
        medioPago: 'Efectivo',
        usuario: 'Laura Desp',
        rol: 'Despachador'
      }
    ];

    const report = computeDailyCashCloseBreakdown({ movements, orders, dateKey });

    expect(report.dateKey).toBe('2026-12-24');
    expect(report.ingresos).toEqual({
      efectivo: 90000,
      transferencia: 40000,
      datafono: 50000,
      otros: 0,
      total: 180000
    });
    expect(report.egresos).toEqual({
      efectivo: 20000,
      transferencia: 0,
      datafono: 0,
      otros: 0,
      total: 20000
    });
    expect(report.neto).toEqual({
      efectivo: 70000,
      transferencia: 40000,
      datafono: 50000,
      otros: 0,
      total: 160000
    });
    expect(report.creditoOtorgado).toBe(80000);
    expect(report.saldoAFavorAplicado).toBe(10000);
    expect(report.totalOrdersDay).toBe(3);
    expect(report.deliveredOrdersDay).toBe(2);
    expect(report.pendingOrdersDay).toBe(1);

    // Discriminado por Domiciliario
    expect(report.byCourier).toHaveLength(1);
    expect(report.byCourier[0]).toMatchObject({
      nombre: 'Carlos Domi',
      efectivo: 60000,
      transferencia: 40000,
      datafono: 0,
      totalRecaudado: 100000,
      entregasConfirmadas: 1,
      entregasPendientes: 1
    });

    // Discriminado por Despachador / Bodega (sin duplicar ingresos del domiciliario ni duplicar fila de Admin Jefe)
    expect(report.byDispatcher).toHaveLength(2);
    const laura = report.byDispatcher.find((d) => d.nombre === 'Laura Desp');
    const admin = report.byDispatcher.find((d) => d.nombre === 'Admin Jefe');
    expect(laura).toMatchObject({
      ingresosDatafono: 50000,
      totalIngresos: 50000,
      egresosEfectivo: 20000,
      totalEgresos: 20000,
      netoEfectivo: -20000,
      netoTotal: 30000,
      despachosRegistrados: 2
    });
    expect(admin).toMatchObject({
      rol: 'Administrador',
      ingresosEfectivo: 30000,
      totalIngresos: 30000,
      netoTotal: 30000,
      despachosRegistrados: 1
    });

    // Suma exacta sin doble conteo
    const totalByActors =
      report.byCourier.reduce((s, c) => s + c.totalRecaudado, 0) +
      report.byDispatcher.reduce((s, d) => s + d.totalIngresos, 0);
    expect(totalByActors).toBe(report.ingresos.total);

    // Texto resumen WhatsApp con conteo físico
    const summaryText = buildDailyCashCloseTextSummary(report, {
      nombreBodega: 'FERCO FARMA',
      countedCash: 70000
    });
    expect(summaryText).toContain('CIERRE Y ARQUEO DE CAJA');
    expect(summaryText).toContain('RESUMEN POR MEDIO DE PAGO');
    expect(summaryText).toContain('ARQUEO FÍSICO VS SISTEMA');
    expect(summaryText).toContain('Carlos Domi');
    expect(summaryText).toContain('Laura Desp');
  });

  it('reconoce liquidaciones de Domis Extra por tipoLiquidacion, bandera esDomiExtra o prefijo EXT-', () => {
    expect(isDomiExtraSettlement({ tipoLiquidacion: 'DOMI_EXTRA' })).toBe(true);
    expect(isDomiExtraSettlement({ esDomiExtra: true })).toBe(true);
    expect(isDomiExtraSettlement({ consecutivo: 'EXT-20261226-ABC' })).toBe(true);
    expect(isDomiExtraSettlement({ tipoLiquidacion: 'SEMANAL', consecutivo: 'LIQ-20261226-ABC' })).toBe(false);
    expect(isDomiExtraSettlement(null)).toBe(false);
  });
});











