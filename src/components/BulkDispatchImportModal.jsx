import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Package,
  Truck,
  Upload
} from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import { Modal, StatusBadge } from './ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  calcularRepartoFinanciero,
  computeAdminStockDeduction,
  formatCOP,
  formatFirestoreError,
  formatQuantity,
  isActiveDeliveryOrder,
  nextConsecutivo,
  roundQuantity,
  staffHasRole,
  validateBulkDispatchRows
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import { downloadSpreadsheet, parseSpreadsheetFile } from '../utils/spreadsheet';

const TEMPLATE_HEADERS = [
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

export default function BulkDispatchImportModal({
  isOpen,
  onClose,
  products = [],
  clients = [],
  staff = [],
  orders = [],
  config = {},
  activeOperator,
  showToast,
  initialRawRows = null,
  initialSourceLabel = '',
  onImportComplete = null
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState([]);
  const [defaultStatusMode, setDefaultStatusMode] = useState('AUTO');
  const [usarSaldoAFavor, setUsarSaldoAFavor] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [importResult, setImportResult] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(initialRawRows) && initialRawRows.length > 0) {
      setFileName(initialSourceLabel || `Notas Rápidas (${initialRawRows.length} filas)`);
      setRawRows(initialRawRows);
    } else {
      setFileName('');
      setRawRows([]);
    }
    setDefaultStatusMode('AUTO');
    setUsarSaldoAFavor(false);
    setImporting(false);
    setProgress({ current: 0, total: 0 });
    setImportResult(null);
  }, [isOpen, initialRawRows, initialSourceLabel]);

  const sampleTemplateRows = useMemo(() => {
    const activeProds = products.filter((p) => p && p.activo !== false && (Number(p.stock) || 0) > 0);
    const prod1 = activeProds[0] || products.find((p) => p && p.activo !== false) || null;
    const prod2 = activeProds[1] || prod1;
    const sampleClient = clients[0] || null;
    const sampleCourier =
      staff.find((s) => staffHasRole(s, 'Domiciliario') && s.activo !== false && s.uid === s.id) ||
      null;
    const todayStr = new Date().toISOString().slice(0, 10);

    return [
      [
        '',
        sampleClient?.nombre || 'Cliente Ejemplo',
        sampleClient?.telefono || '3001234567',
        sampleClient?.direccion || 'Calle 10 # 5-20',
        sampleClient?.ubicacionUrl || '',
        prod1?.sku || prod1?.nombre || 'SKU-001',
        1,
        '',
        sampleCourier?.nombre || '',
        5000,
        'Efectivo',
        0,
        '',
        'Pendiente',
        todayStr,
        'Despacho individual de ejemplo'
      ],
      [
        'PED-1',
        'Cliente Varios Productos',
        '3109876543',
        'Carrera 15 # 20-30',
        '',
        prod1?.sku || prod1?.nombre || 'SKU-001',
        2,
        '',
        sampleCourier?.nombre || 'Delivery App',
        6000,
        'Transferencia',
        0,
        '',
        'Pendiente',
        todayStr,
        'Mismo grupo PED-1 agrupa 2 productos en 1 pedido'
      ],
      [
        'PED-1',
        'Cliente Varios Productos',
        '3109876543',
        'Carrera 15 # 20-30',
        '',
        prod2?.sku || prod2?.nombre || 'Producto Manual',
        1,
        prod2 ? '' : 25000,
        sampleCourier?.nombre || 'Delivery App',
        6000,
        'Transferencia',
        0,
        '',
        'Pendiente',
        todayStr,
        ''
      ],
      [
        '',
        'Cliente Entrega Completada',
        '3152223344',
        'Retiro en Bodega',
        '',
        prod1?.sku || prod1?.nombre || 'Producto Manual',
        1,
        prod1 ? '' : 18000,
        '',
        0,
        'Efectivo',
        0,
        '',
        'Entregado',
        todayStr,
        'Ejemplo de entrega ya realizada'
      ]
    ];
  }, [products, clients, staff]);

  const preview = useMemo(() => {
    if (rawRows.length === 0) {
      return {
        validOrders: [],
        errors: [],
        summary: {
          totalOrders: 0,
          totalItems: 0,
          totalAmount: 0,
          pendingCount: 0,
          deliveredCount: 0,
          manualItemsCount: 0
        }
      };
    }
    return validateBulkDispatchRows(rawRows, {
      existingProducts: products,
      existingClients: clients,
      staff,
      isAdmin,
      defaultStatusMode,
      usarSaldoAFavor
    });
  }, [rawRows, products, clients, staff, isAdmin, defaultStatusMode, usarSaldoAFavor]);

  const handleDownloadTemplate = async (format) => {
    try {
      await downloadSpreadsheet({
        filename: 'Plantilla_Despachos_Entregas_FERCO',
        sheetName: 'Despachos_Entregas',
        headers: TEMPLATE_HEADERS,
        rows: sampleTemplateRows,
        format
      });
      showToast(`Plantilla ${format.toUpperCase()} de despachos descargada`);
    } catch (err) {
      console.error(err);
      showToast('No fue posible generar la plantilla', 'error');
    }
  };

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.length === 0) {
        return showToast('El archivo no contiene filas con datos', 'warning');
      }
      setFileName(file.name);
      setRawRows(parsed);
      setImportResult(null);
    } catch (err) {
      console.error(err);
      showToast('No se pudo leer el archivo. Usa formato .xlsx o .csv válido.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    const toProcess = preview.validOrders;
    if (toProcess.length === 0) {
      return showToast('No hay despachos válidos para importar', 'warning');
    }

    setImporting(true);
    setImportResult(null);
    setProgress({ current: 0, total: toProcess.length });

    // Track next route stop per courier based on current active orders
    const nextRoutePosByCourier = new Map();
    for (const o of orders) {
      if (!o?.domiciliarioId || !isActiveDeliveryOrder(o)) continue;
      const cur = nextRoutePosByCourier.get(o.domiciliarioId) || 0;
      const pos = Number(o.ordenRuta) || cur + 1;
      nextRoutePosByCourier.set(o.domiciliarioId, Math.max(cur, pos));
    }

    let createdCount = 0;
    let totalImportedAmount = 0;
    const runtimeFailures = [];

    try {
      for (let i = 0; i < toProcess.length; i += 1) {
        const entry = toProcess[i];
        setProgress({ current: i + 1, total: toProcess.length });

        try {
          const nowIso = new Date().toISOString();
          const orderFechaIso = entry.fechaIso || nowIso;
          const orderRef = doc(getColRef('orders'));
          const movRef = doc(getColRef('movements'));
          const orderConsecutivo = nextConsecutivo('DES');

          const inventoryItems = entry.items.filter((item) => !item.esManual);
          const productRefs = inventoryItems.map((item) => ({
            item,
            ref: getDocRef('products', item.productId)
          }));
          const needsClientWrite = Boolean(
            entry.clienteId &&
              (entry.totals.saldoCredito > 0 || entry.totals.saldoAFavorAplicado > 0)
          );
          const clientRef = needsClientWrite ? getDocRef('clients', entry.clienteId) : null;

          const paidEfectivo =
            entry.medioPago === 'Efectivo' ? entry.totals.montoPagadoHoy : 0;
          const paidTransferencia =
            entry.medioPago === 'Transferencia' ? entry.totals.montoPagadoHoy : 0;
          const paidDatafono =
            entry.medioPago === 'Datáfono' ? entry.totals.montoPagadoHoy : 0;

          const montoCubiertoHoy =
            entry.totals.montoPagadoHoy + entry.totals.saldoAFavorAplicado;
          const proporcionCubierta =
            entry.totals.totalFinal > 0 ? montoCubiertoHoy / entry.totals.totalFinal : 0;
          const costoReposicionHoy = Math.round(
            entry.totals.costoTotalMercancia * proporcionCubierta
          );
          const reparto = calcularRepartoFinanciero(
            montoCubiertoHoy,
            costoReposicionHoy,
            config.porcentajeOperativo
          );

          const isDelivered = entry.estado === 'Entregado';
          const isInternalCourier = entry.deliveryMode === 'INTERNO' && entry.assignedCourier;
          let assignedRoutePos = null;
          if (isInternalCourier && !isDelivered) {
            const nextPos = (nextRoutePosByCourier.get(entry.assignedCourier.id) || 0) + 1;
            nextRoutePosByCourier.set(entry.assignedCourier.id, nextPos);
            assignedRoutePos = nextPos;
          }

          const valorEsperadoEntrega =
            entry.medioPago === 'Crédito' ? 0 : entry.totals.montoPagadoHoy;
          const medioEsperadoEntrega = entry.medioPago;
          const recaudoEfectivoEntrega =
            isDelivered && isInternalCourier ? paidEfectivo : 0;

          await runTransaction(db, async (tx) => {
            const productSnaps = [];
            for (const pEntry of productRefs) {
              productSnaps.push(await tx.get(pEntry.ref));
            }
            const currentClient = clientRef ? await tx.get(clientRef) : null;

            const stockDeductions = [];
            const stockReductionsObj = {};
            const stockPendingAdditionsObj = {};

            productSnaps.forEach((snap, index) => {
              const { ref, item } = productRefs[index];
              if (!snap.exists()) throw new Error(`El producto ${item.nombre} ya no existe`);
              const current = snap.data();
              if (current.activo === false) {
                throw new Error(`El producto ${item.nombre} está archivado`);
              }
              const liveStock = roundQuantity(current.stock);
              const livePending = roundQuantity(current.unidadesPendientesIngreso || 0);
              const ded = computeAdminStockDeduction({
                liveStock,
                livePending,
                qty: item.cantidad,
                allowZeroStock: isAdmin
              });
              if (!ded.allowed) {
                throw new Error(
                  `Stock insuficiente para ${item.nombre} (disponible: ${formatQuantity(liveStock)})`
                );
              }
              stockDeductions.push({ ref, item, ded });
              stockReductionsObj[item.productId] = ded.stockUsed;
              if (ded.pendingAdded > 0) {
                stockPendingAdditionsObj[item.productId] = ded.pendingAdded;
              }
            });

            let nextClientSaldoCxC = null;
            let nextClientSaldoAFavor = null;
            if (clientRef) {
              if (!currentClient?.exists()) {
                throw new Error(`El cliente ${entry.clienteNombre} ya no existe`);
              }
              const liveClient = currentClient.data();
              const liveCxC = Math.max(0, Math.round(Number(liveClient.saldoCxC) || 0));
              const liveAFavor = Math.max(0, Math.round(Number(liveClient.saldoAFavor) || 0));
              if (entry.totals.saldoAFavorAplicado > 0 && liveCxC > 0) {
                throw new Error(
                  `El cliente ${entry.clienteNombre} tiene deuda CxC; el saldo a favor debe aplicarse primero a créditos`
                );
              }
              if (entry.totals.saldoAFavorAplicado > liveAFavor) {
                throw new Error(`El saldo a favor de ${entry.clienteNombre} cambió`);
              }
              if (
                entry.totals.saldoCredito > 0 &&
                liveCxC + entry.totals.saldoCredito > (Number(liveClient.limiteCredito) || 0)
              ) {
                throw new Error(
                  `Supera el cupo de crédito disponible de ${entry.clienteNombre}`
                );
              }
              nextClientSaldoCxC = liveCxC + entry.totals.saldoCredito;
              nextClientSaldoAFavor = liveAFavor - entry.totals.saldoAFavorAplicado;
            }

            const orderPayload = {
              consecutivo: orderConsecutivo,
              clienteId: entry.clienteId,
              clienteNombre: entry.clienteNombre,
              clienteDireccion: entry.clienteDireccion,
              clienteTelefono: entry.clienteTelefono,
              ubicacionUrl: entry.ubicacionUrl,
              items: entry.items,
              tieneProductosManuales: entry.items.some((item) => Boolean(item.esManual)),
              subtotal: entry.totals.subtotal,
              descuentoTarifa: entry.totals.descuentoTarifa,
              descuentoUnico: entry.totals.descuentoUnico,
              motivoDescuento: entry.motivoDescuento,
              observaciones: entry.observaciones,
              domicilioCosto: entry.totals.domicilioCosto,
              domicilioCostoReferencia: entry.totals.domicilioCostoReferencia,
              costoDomicilioDespacho: 0,
              movimientoGastoDomicilioId: null,
              tipoEntrega:
                entry.deliveryMode === 'DELIVERY_APP'
                  ? 'DELIVERY_APP'
                  : isInternalCourier
                    ? 'DOMICILIARIO'
                    : 'RETIRO_BODEGA',
              deliveryAppPago: entry.deliveryMode === 'DELIVERY_APP' ? 'CLIENTE' : null,
              ordenRuta: assignedRoutePos,
              total: entry.totals.totalFinal,
              saldoAFavorAplicado: entry.totals.saldoAFavorAplicado,
              excedenteSaldoAFavor: 0,
              totalACobrar: entry.totals.totalACobrar,
              costoTotalMercancia: entry.totals.costoTotalMercancia,
              montoPagado: entry.totals.montoPagadoHoy,
              saldoPendiente: entry.totals.saldoCredito,
              montoPagadoEfectivo: paidEfectivo,
              montoPagadoTransferencia: paidTransferencia,
              montoPagadoDatafono: paidDatafono,
              recaudoEfectivoEntrega,
              valorEsperadoEntrega,
              medioEsperadoEntrega,
              medioPago: entry.medioPago,
              tipoPagoDetalle: entry.medioPago,
              estado: entry.estado,
              despachador: activeOperator.nombre,
              domiciliario: entry.domiciliarioNombre,
              domiciliarioId: isInternalCourier ? entry.assignedCourier.id : null,
              esDomiExtra: Boolean(entry.esDomiExtra),
              despachadorId: activeOperator.id,
              movimientoId: movRef.id,
              productIds: inventoryItems.map((item) => item.productId),
              stockReductions: stockReductionsObj,
              ...(Object.keys(stockPendingAdditionsObj).length > 0
                ? {
                    stockPendingAdditions: stockPendingAdditionsObj,
                    tieneStockPendienteIngreso: true
                  }
                : {}),
              tieneSoportePago: false,
              soportePagoIds: [],
              soportePagoCount: 0,
              soporteCargadoEnBodega: false,
              soportePagoSubidoAt: null,
              soportePagoSubidoPor: null,
              soportePagoSubidoRol: null,
              novedadPendiente: false,
              ultimoCambioPor: activeOperator.nombre,
              ultimoCambioPorId: activeOperator.id,
              fecha: orderFechaIso,
              ...(isDelivered
                ? {
                    fechaEntrega: orderFechaIso,
                    confirmacionValorCompleto: true,
                    valorRecibidoEntrega: entry.totals.montoPagadoHoy,
                    medioRecibidoEntrega: entry.medioPago
                  }
                : {}),
              reparto
            };

            tx.set(orderRef, orderPayload);

            stockDeductions.forEach(({ ref, ded }) => {
              const prodPatch = {
                stock: ded.nextStock,
                ultimoPedidoId: orderRef.id
              };
              if (ded.pendingAdded > 0) {
                prodPatch.unidadesPendientesIngreso = ded.nextPending;
              }
              tx.update(ref, prodPatch);
            });

            if (clientRef) {
              const clientPatch = { ultimoCreditoPedidoId: orderRef.id };
              if (entry.totals.saldoCredito > 0) clientPatch.saldoCxC = nextClientSaldoCxC;
              if (entry.totals.saldoAFavorAplicado > 0) {
                clientPatch.saldoAFavor = nextClientSaldoAFavor;
              }
              tx.update(clientRef, clientPatch);
            }

            tx.set(movRef, {
              consecutivo: nextConsecutivo('MOV'),
              tipo: montoCubiertoHoy > 0 ? 'VENTA' : 'VENTA_CREDITO',
              descripcion: `Carga masiva ${orderConsecutivo} - ${entry.clienteNombre} (${entry.medioPago})${entry.totals.saldoAFavorAplicado > 0 ? ` | Saldo favor: -${formatCOP(entry.totals.saldoAFavorAplicado)}` : ''}${entry.observaciones ? ` | Obs: ${entry.observaciones}` : ''}`,
              observaciones: entry.observaciones,
              monto: entry.totals.montoPagadoHoy,
              deltaEfectivo: paidEfectivo,
              deltaTransferencia: paidTransferencia,
              deltaDatafono: paidDatafono,
              saldoAFavorAplicado: entry.totals.saldoAFavorAplicado,
              costoReposicion: reparto.costoReposicion,
              montoOperativo: reparto.montoOperativo,
              montoUtilidad: reparto.montoUtilidad,
              medioPago: entry.medioPago,
              usuario: activeOperator.nombre,
              rol: activeOperator.rol,
              fecha: orderFechaIso,
              referenciaId: orderRef.id
            });
          });

          createdCount += 1;
          totalImportedAmount += entry.totals.totalFinal;
        } catch (orderErr) {
          console.error('Error importando despacho masivo:', entry.groupLabel, orderErr);
          runtimeFailures.push({
            label: entry.groupLabel,
            message: formatFirestoreError(orderErr, orderErr?.message || 'Error inesperado')
          });
        }
      }

      if (createdCount > 0 && activeOperator) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'IMPORTACION_MASIVA_DESPACHOS',
          categoria: 'DESPACHOS',
          descripcion: `Carga masiva de despachos/entregas: ${createdCount} registrados (${formatCOP(totalImportedAmount)})${runtimeFailures.length > 0 ? `, ${runtimeFailures.length} con error` : ''}`,
          config
        });
      }

      if (runtimeFailures.length === 0) {
        if (typeof onImportComplete === 'function' && createdCount > 0) {
          try {
            await onImportComplete({ createdCount, totalImportedAmount, runtimeFailures });
          } catch (cbErr) {
            console.error('Error en onImportComplete:', cbErr);
          }
        }
        showToast(
          `Carga masiva completada: ${createdCount} ${createdCount === 1 ? 'despacho registrado' : 'despachos registrados'} (${formatCOP(totalImportedAmount)})`
        );
        onClose();
      } else {
        setImportResult({ createdCount, totalImportedAmount, runtimeFailures });
        showToast(
          `${createdCount} despachos cargados y ${runtimeFailures.length} con error. Revisa el detalle.`,
          'warning'
        );
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !importing && onClose()}
      title="Carga Masiva de Despachos y Entregas"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-300">
            <FileSpreadsheet className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-white">1. Descarga la plantilla oficial</p>
              <p className="text-slate-400 leading-relaxed">
                Cada fila crea un despacho/entrega. Si un pedido lleva varios productos, repite el
                mismo código en la columna <code className="text-purple-300">grupo</code> (ej:{' '}
                <code className="text-orange-300">PED-1</code>). Para productos del inventario basta
                con el SKU o nombre; para productos manuales agrega{' '}
                <code className="text-purple-300">precioUnitario</code>.
              </p>
              <p className="text-[11px] text-slate-400">
                Columnas:{' '}
                <code className="font-mono text-purple-300 break-all">
                  {TEMPLATE_HEADERS.join(', ')}
                </code>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => handleDownloadTemplate('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold transition disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => handleDownloadTemplate('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 text-xs font-bold transition disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla CSV (.csv)
            </button>
          </div>
        </div>

        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3.5 space-y-2.5 text-xs">
          <p className="font-bold text-white">
            Estado por defecto cuando la columna &quot;estado&quot; venga vacía:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                id: 'AUTO',
                title: 'Automático',
                desc: 'Domiciliario = Pendiente · Retiro = Entregado'
              },
              {
                id: 'Pendiente',
                title: 'Todos Pendientes',
                desc: 'Listos para despacho y entrega en ruta'
              },
              {
                id: 'Entregado',
                title: 'Todos Entregados',
                desc: 'Carga histórica o entregas ya completadas'
              }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={importing}
                onClick={() => setDefaultStatusMode(opt.id)}
                className={`p-2.5 rounded-xl border text-left transition ${
                  defaultStatusMode === opt.id
                    ? 'bg-purple-600/30 border-purple-400 text-white'
                    : 'bg-[#0f1229] border-purple-500/20 text-slate-400 hover:border-purple-400/40'
                }`}
              >
                <span className="font-bold block">{opt.title}</span>
                <span className="text-[11px] opacity-80">{opt.desc}</span>
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 pt-1 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              disabled={importing}
              checked={usarSaldoAFavor}
              onChange={(e) => setUsarSaldoAFavor(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>
              Descontar automáticamente saldo a favor disponible en clientes con créditos al día
            </span>
          </label>
        </div>

        <label
          className={`block border-2 border-dashed border-purple-500/35 hover:border-orange-400/60 rounded-2xl p-5 text-center bg-[#161a38]/50 transition ${
            importing ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
          }`}
        >
          <Upload className="w-6 h-6 text-orange-400 mx-auto mb-1.5" />
          <p className="text-sm font-bold text-white">
            {fileName
              ? `Archivo cargado: ${fileName}`
              : '2. Selecciona tu archivo .xlsx o .csv de despachos / entregas'}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Verás la vista previa con validación de inventario, clientes y repartidores antes de
            guardar.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={importing}
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {rawRows.length > 0 && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-emerald-300">{preview.summary.totalOrders}</p>
                <p className="text-emerald-200">Pedidos válidos</p>
              </div>
              <div className="bg-purple-500/15 border border-purple-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-purple-300">
                  {preview.summary.pendingCount}
                </p>
                <p className="text-purple-200">Pendientes / Ruta</p>
              </div>
              <div className="bg-cyan-500/15 border border-cyan-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-cyan-300">
                  {preview.summary.deliveredCount}
                </p>
                <p className="text-cyan-200">Entregados</p>
              </div>
              <div className="bg-amber-500/15 border border-amber-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-amber-300">{preview.errors.length}</p>
                <p className="text-amber-200">Errores / Omitidos</p>
              </div>
            </div>

            {preview.errors.length > 0 && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 max-h-36 overflow-y-auto space-y-1 text-xs text-amber-100">
                <p className="font-bold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> Filas con advertencia o error:
                </p>
                {preview.errors.map((err, idx) => (
                  <p key={idx}>
                    {err.rowNumber ? `Fila ${err.rowNumber}: ` : ''}
                    {err.message}
                  </p>
                ))}
              </div>
            )}

            {preview.validOrders.length > 0 && (
              <div className="space-y-2">
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>
                      Listo para cargar <strong>{preview.summary.totalOrders}</strong>{' '}
                      {preview.summary.totalOrders === 1 ? 'despacho' : 'despachos'} (
                      {preview.summary.totalItems}{' '}
                      {preview.summary.totalItems === 1 ? 'ítem' : 'ítems'}
                      {preview.summary.manualItemsCount > 0
                        ? `, ${preview.summary.manualItemsCount} manuales`
                        : ''}
                      )
                    </span>
                  </span>
                  <span className="font-black text-orange-300 tabular-nums">
                    Total: {formatCOP(preview.summary.totalAmount)}
                  </span>
                </div>

                {isAdmin && (preview.summary.pendingStockUnitsTotal || 0) > 0 && (
                  <div className="bg-amber-500/15 border border-amber-500/40 rounded-xl p-3 text-xs text-amber-100 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <p>
                      <strong>Permiso de Administrador:</strong>{' '}
                      {preview.summary.ordersWithPendingStockCount}{' '}
                      {preview.summary.ordersWithPendingStockCount === 1 ? 'pedido' : 'pedidos'} suman{' '}
                      <strong>
                        {formatQuantity(preview.summary.pendingStockUnitsTotal)} unidades sin stock
                      </strong>{' '}
                      que quedarán resaltadas en Inventario como{' '}
                      <strong>&quot;unidades pendientes de ingresar&quot;</strong>.
                    </p>
                  </div>
                )}

                <div className="border border-purple-500/20 rounded-xl overflow-hidden bg-[#121633]">
                  <div className="max-h-56 overflow-y-auto divide-y divide-purple-500/15">
                    {preview.validOrders.map((ord, idx) => (
                      <div
                        key={`${ord.groupLabel}-${idx}`}
                        className={`p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          (ord.pendingStockUnits || 0) > 0 ? 'bg-amber-950/20' : ''
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-500/30">
                              {ord.groupLabel}
                            </span>
                            <span className="font-bold text-white truncate">
                              {ord.clienteNombre}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                ord.clienteRegistrado
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-700/60 text-slate-300'
                              }`}
                            >
                              {ord.clienteRegistrado ? 'Registrado' : 'Manual'}
                            </span>
                            <StatusBadge status={ord.estado} />
                            {(ord.pendingStockUnits || 0) > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40">
                                +{formatQuantity(ord.pendingStockUnits)} u. pend. ingresar
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300 truncate flex items-center gap-1.5">
                            <Package className="w-3 h-3 text-purple-300 shrink-0" />
                            <span>
                              {ord.items
                                .map((it) => `${formatQuantity(it.cantidad)}x ${it.nombre}`)
                                .join(' · ')}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Truck className="w-3 h-3 text-orange-300" />
                              {ord.domiciliarioNombre}
                            </span>
                            <span>Pago: {ord.medioPago}</span>
                            {ord.totals.domicilioCosto > 0 && (
                              <span>Domicilio: {formatCOP(ord.totals.domicilioCosto)}</span>
                            )}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-black text-orange-300 tabular-nums">
                            {formatCOP(ord.totals.totalFinal)}
                          </p>
                          {ord.totals.saldoCredito > 0 && (
                            <p className="text-[10px] text-purple-300 font-semibold">
                              Crédito: {formatCOP(ord.totals.saldoCredito)}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {importing && progress.total > 0 && (
          <div className="bg-purple-500/15 border border-purple-500/35 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between font-bold text-purple-100">
              <span>Registrando despachos en Firestore...</span>
              <span className="tabular-nums">
                {progress.current} / {progress.total}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#0f1229] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-500 to-orange-400 transition-all duration-200"
                style={{
                  width: `${Math.min(100, Math.round((progress.current / progress.total) * 100))}%`
                }}
              />
            </div>
          </div>
        )}

        {importResult && importResult.runtimeFailures.length > 0 && (
          <div className="bg-rose-500/15 border border-rose-500/40 rounded-xl p-3 space-y-1.5 text-xs text-rose-100">
            <p className="font-bold text-rose-200">
              Resultado parcial: {importResult.createdCount} cargados (
              {formatCOP(importResult.totalImportedAmount)}) ·{' '}
              {importResult.runtimeFailures.length} fallidos:
            </p>
            <div className="max-h-32 overflow-y-auto space-y-1">
              {importResult.runtimeFailures.map((fail, idx) => (
                <p key={idx}>
                  <strong>{fail.label}:</strong> {fail.message}
                </p>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleConfirmImport}
          disabled={importing || preview.validOrders.length === 0}
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white font-bold rounded-xl transition"
        >
          {importing
            ? `Importando (${progress.current}/${progress.total})...`
            : `Confirmar Carga Masiva (${preview.validOrders.length})`}
        </button>
      </div>
    </Modal>
  );
}
