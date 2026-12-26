import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { doc, writeBatch } from 'firebase/firestore';
import { Modal } from './ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  formatFirestoreError,
  formatQuantity,
  nextConsecutivo,
  validateBulkImportRows
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import { downloadSpreadsheet, parseSpreadsheetFile } from '../utils/spreadsheet';

const BATCH_ITEM_LIMIT = 150;

export default function BulkImportModal({
  isOpen,
  onClose,
  tab,
  existingProducts,
  existingClients,
  existingSuppliers,
  isAdmin,
  activeOperator,
  config,
  showToast
}) {
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState([]);
  const [stockMode, setStockMode] = useState('replace');
  const [reconcileNegativeStock, setReconcileNegativeStock] = useState(true);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    setFileName('');
    setRawRows([]);
    setStockMode('replace');
    setReconcileNegativeStock(true);
  }, [tab, isOpen]);

  const templateConfig = useMemo(() => {
    if (tab === 'products') {
      return isAdmin
        ? {
            title: 'Productos / Inventario',
            filename: 'Plantilla_Productos_FERCO',
            headers: ['sku', 'nombre', 'costo', 'precio', 'stock', 'minStock'],
            sampleRows: [['FER-001', 'Ejemplo Producto 500mg', 12000, 18000, 25, 5]]
          }
        : {
            title: 'Productos Nuevos',
            filename: 'Plantilla_Productos_Despachador_FERCO',
            headers: ['sku', 'nombre', 'precio', 'stock', 'minStock'],
            sampleRows: [['FER-001', 'Ejemplo Producto 500mg', 18000, 25, 5]]
          };
    }
    if (tab === 'clients') {
      return {
        title: 'Clientes',
        filename: 'Plantilla_Clientes_FERCO',
        headers: [
          'nombre',
          'telefono',
          'direccion',
          'ubicacionUrl',
          'tarifaTipo',
          'descuentoFijo',
          'limiteCredito'
        ],
        sampleRows: [
          [
            'Farmacia Ejemplo',
            '3001234567',
            'Calle 10 # 5-20',
            'https://maps.app.goo.gl/ejemplo',
            'Estándar',
            0,
            500000
          ]
        ]
      };
    }
    return {
      title: 'Proveedores',
      filename: 'Plantilla_Proveedores_FERCO',
      headers: ['nombre', 'contacto', 'telefono'],
      sampleRows: [['Distribuidora Ejemplo S.A.S', 'Carlos Pérez', '3109876543']]
    };
  }, [tab, isAdmin]);

  const preview = useMemo(() => {
    if (rawRows.length === 0) {
      return {
        toCreate: [],
        toUpdate: [],
        unchangedCount: 0,
        errors: [],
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
    return validateBulkImportRows(tab, rawRows, {
      existingProducts,
      existingClients,
      existingSuppliers,
      isAdmin,
      stockMode,
      reconcileNegativeStock
    });
  }, [
    tab,
    rawRows,
    existingProducts,
    existingClients,
    existingSuppliers,
    isAdmin,
    stockMode,
    reconcileNegativeStock
  ]);

  const handleDownloadTemplate = async (format) => {
    try {
      await downloadSpreadsheet({
        filename: templateConfig.filename,
        sheetName: templateConfig.title,
        headers: templateConfig.headers,
        rows: templateConfig.sampleRows,
        format
      });
      showToast(`Plantilla ${format.toUpperCase()} descargada`);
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
    } catch (err) {
      console.error(err);
      showToast('No se pudo leer el archivo. Usa formato .xlsx o .csv válido.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    const operations = [
      ...preview.toCreate.map((payload) => ({ kind: 'create', payload })),
      ...preview.toUpdate.map((entry) => ({ kind: 'update', ...entry }))
    ];
    if (operations.length === 0) {
      return showToast(
        preview.unchangedCount > 0
          ? `Todas las filas (${preview.unchangedCount}) ya están actualizadas sin cambios (0 escrituras en Firestore)`
          : 'No hay filas válidas para importar',
        'warning'
      );
    }

    setImporting(true);
    try {
      const nowIso = new Date().toISOString();
      const effectiveBatchLimit = !isAdmin && tab === 'products' ? 4 : BATCH_ITEM_LIMIT;
      for (let i = 0; i < operations.length; i += effectiveBatchLimit) {
        const slice = operations.slice(i, i + effectiveBatchLimit);
        const batch = writeBatch(db);

        for (const op of slice) {
          if (tab === 'products') {
            if (op.kind === 'create') {
              const productRef = doc(getColRef('products'));
              const auditRef = op.payload.stock > 0 ? doc(getColRef('movements')) : null;
              batch.set(productRef, {
                ...op.payload,
                creadoPor: activeOperator?.nombre || '',
                creadoPorId: activeOperator?.id || '',
                ...(auditRef ? { ultimoMovimientoAltaId: auditRef.id } : {})
              });
              if (auditRef) {
                batch.set(auditRef, {
                  consecutivo: nextConsecutivo('MOV'),
                  tipo: 'INVENTARIO_ALTA',
                  descripcion: `Carga masiva inicial: ${op.payload.nombre}`,
                  referenciaId: productRef.id,
                  productoId: productRef.id,
                  stockAnterior: 0,
                  stockNuevo: op.payload.stock,
                  diferencia: op.payload.stock,
                  monto: 0,
                  costoReposicion: 0,
                  montoOperativo: 0,
                  montoUtilidad: 0,
                  medioPago: 'Sistema',
                  usuario: activeOperator?.nombre || '',
                  rol: activeOperator?.rol || '',
                  fecha: nowIso
                });
              }
            } else {
              const productRef = getDocRef('products', op.id);
              batch.update(productRef, op.payload);
              const pendingChanged =
                (Number(op.payload.unidadesPendientesIngreso) || 0) !== (Number(op.currentPending) || 0);
              if (op.payload.stock !== op.currentStock || pendingChanged) {
                const auditRef = doc(getColRef('movements'));
                batch.set(auditRef, {
                  consecutivo: nextConsecutivo('MOV'),
                  tipo: 'AJUSTE_INVENTARIO',
                  descripcion: `Carga masiva de stock: ${op.payload.nombre}${op.pendingCovered > 0 ? ` (cubre ${op.pendingCovered} u. pendientes de ingresar)` : ''}`,
                  referenciaId: op.id,
                  productoId: op.id,
                  stockAnterior: op.currentStock,
                  stockNuevo: op.payload.stock,
                  diferencia: op.payload.stock - op.currentStock,
                  pendientesAnterior: Number(op.currentPending) || 0,
                  pendientesNuevo: Number(op.payload.unidadesPendientesIngreso) || 0,
                  monto: 0,
                  costoReposicion: 0,
                  montoOperativo: 0,
                  montoUtilidad: 0,
                  medioPago: 'Sistema',
                  usuario: activeOperator?.nombre || '',
                  rol: activeOperator?.rol || '',
                  fecha: nowIso
                });
              }
            }
          } else {
            if (op.kind === 'create') {
              const ref = doc(getColRef(tab));
              batch.set(ref, op.payload);
            } else {
              batch.update(getDocRef(tab, op.id), op.payload);
            }
          }
        }

        await batch.commit();
      }

      const negTotals = preview.negativeStockReconciliation?.totals;
      const negNote =
        tab === 'products' && negTotals?.productsCount > 0 && negTotals?.totalDeductedUnits > 0
          ? ` · Cruce stock negativo: ${negTotals.productsCount} prod., -${formatQuantity(negTotals.totalDeductedUnits)} u. descontadas`
          : '';

      if (activeOperator) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'IMPORTACION_MASIVA',
          categoria: tab === 'products' ? 'INVENTARIO' : 'MAESTROS',
          descripcion: `Carga masiva (${tab}): ${preview.toCreate.length} creados, ${preview.toUpdate.length} actualizados${negNote}`,
          config,
          fecha: nowIso
        });
      }

      const skippedNote =
        preview.unchangedCount > 0 ? `, ${preview.unchangedCount} sin cambios omitidos` : '';
      showToast(
        `Importación completada: ${preview.toCreate.length} creados, ${preview.toUpdate.length} actualizados${skippedNote}${negNote}`
      );
      onClose();
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error durante la carga masiva'), 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !importing && onClose()}
      title={`Importar ${templateConfig.title}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-300">
            <FileSpreadsheet className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">1. Descarga la plantilla oficial</p>
              <p className="text-slate-400 mt-0.5">
                Columnas esperadas:{' '}
                <code className="font-mono text-purple-300">{templateConfig.headers.join(', ')}</code>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadTemplate('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold transition"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 text-xs font-bold transition"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla CSV (.csv)
            </button>
          </div>
        </div>

        {tab === 'products' && isAdmin && (
          <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3.5 space-y-2">
            <p className="text-xs font-bold text-white">
              Modo de stock para productos existentes:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStockMode('replace')}
                className={`p-2.5 rounded-xl border text-left text-xs transition ${
                  stockMode === 'replace'
                    ? 'bg-purple-600/30 border-purple-400 text-white'
                    : 'bg-[#0f1229] border-purple-500/20 text-slate-400'
                }`}
              >
                <span className="font-bold block">Reemplazar stock</span>
                <span className="text-[11px] opacity-80">El valor del archivo fija el stock exacto.</span>
              </button>
              <button
                type="button"
                onClick={() => setStockMode('add')}
                className={`p-2.5 rounded-xl border text-left text-xs transition ${
                  stockMode === 'add'
                    ? 'bg-purple-600/30 border-purple-400 text-white'
                    : 'bg-[#0f1229] border-purple-500/20 text-slate-400'
                }`}
              >
                <span className="font-bold block">Sumar al stock actual</span>
                <span className="text-[11px] opacity-80">Agrega las unidades al inventario existente.</span>
              </button>
            </div>
            <label className="flex items-start gap-2 pt-2 border-t border-purple-500/20 text-[11px] text-amber-100 cursor-pointer">
              <input
                type="checkbox"
                checked={reconcileNegativeStock}
                onChange={(e) => setReconcileNegativeStock(e.target.checked)}
                className="mt-0.5 accent-amber-500 w-4 h-4 shrink-0"
              />
              <span>
                <strong className="text-amber-200">
                  Comparar y restar automáticamente productos con stock negativo (-)
                </strong>
                <span className="block text-slate-300 mt-0.5">
                  Al cargar o actualizar el stock, se comparan y descuentan las unidades vendidas en
                  negativo para calcular y totalizar el stock neto real.
                </span>
              </span>
            </label>
          </div>
        )}

        <label className="block border-2 border-dashed border-purple-500/35 hover:border-orange-400/60 rounded-2xl p-5 text-center cursor-pointer bg-[#161a38]/50 transition">
          <Upload className="w-6 h-6 text-orange-400 mx-auto mb-1.5" />
          <p className="text-sm font-bold text-white">
            {fileName ? `Archivo cargado: ${fileName}` : '2. Selecciona tu archivo .xlsx o .csv'}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Verás la vista previa antes de aplicar los cambios en Firestore.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {rawRows.length > 0 && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-emerald-300">{preview.toCreate.length}</p>
                <p className="text-emerald-200">Nuevos</p>
              </div>
              <div className="bg-purple-500/15 border border-purple-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-purple-300">{preview.toUpdate.length}</p>
                <p className="text-purple-200">Actualizaciones</p>
              </div>
              <div className="bg-slate-500/15 border border-slate-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-slate-200">{preview.unchangedCount || 0}</p>
                <p className="text-slate-300">Sin cambios</p>
              </div>
              <div className="bg-amber-500/15 border border-amber-500/30 rounded-xl p-2.5">
                <p className="font-black text-lg text-amber-300">{preview.errors.length}</p>
                <p className="text-amber-200">Errores</p>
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

            {tab === 'products' && preview.negativeStockReconciliation?.items?.length > 0 && (
              <div className="bg-amber-500/10 border border-amber-400/45 rounded-xl p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                    Cruce y Totalización de Stock Negativo (
                    {preview.negativeStockReconciliation.totals.productsCount}{' '}
                    {preview.negativeStockReconciliation.totals.productsCount === 1
                      ? 'producto'
                      : 'productos'}
                    )
                  </p>
                  <span className="text-[11px] font-bold text-amber-100">
                    {reconcileNegativeStock ? 'Resta automática activa' : 'Sin restar negativos'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="bg-[#0f1229] border border-rose-500/35 rounded-lg p-2">
                    <p className="text-[10px] text-slate-400">Stock Negativo Previo</p>
                    <p className="font-black text-sm text-rose-300">
                      {formatQuantity(preview.negativeStockReconciliation.totals.totalPreviousNetStock)} u.
                    </p>
                  </div>
                  <div className="bg-[#0f1229] border border-cyan-500/35 rounded-lg p-2">
                    <p className="text-[10px] text-slate-400">Stock Cargado</p>
                    <p className="font-black text-sm text-cyan-300">
                      +{formatQuantity(preview.negativeStockReconciliation.totals.totalUploadedStock)} u.
                    </p>
                  </div>
                  <div className="bg-[#0f1229] border border-amber-500/35 rounded-lg p-2">
                    <p className="text-[10px] text-slate-400">Restado / Cruzado</p>
                    <p className="font-black text-sm text-amber-300">
                      -{formatQuantity(preview.negativeStockReconciliation.totals.totalDeductedUnits)} u.
                    </p>
                  </div>
                  <div className="bg-[#0f1229] border border-emerald-500/35 rounded-lg p-2">
                    <p className="text-[10px] text-slate-400">Stock Neto Final</p>
                    <p
                      className={`font-black text-sm ${
                        preview.negativeStockReconciliation.totals.totalFinalNetStock < 0
                          ? 'text-rose-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {formatQuantity(preview.negativeStockReconciliation.totals.totalFinalNetStock)} u.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-44 overflow-y-auto rounded-lg border border-amber-500/25 bg-[#0f1229]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#161a38] text-slate-300 uppercase sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Producto</th>
                        <th className="px-2 py-1.5 text-right">Negativo</th>
                        <th className="px-2 py-1.5 text-right">Cargado</th>
                        <th className="px-2 py-1.5 text-right">Resta</th>
                        <th className="px-2.5 py-1.5 text-right">Final</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-purple-500/15">
                      {preview.negativeStockReconciliation.items.map((item) => (
                        <tr key={item.id || item.nombre}>
                          <td className="px-2.5 py-1.5 text-white font-semibold truncate max-w-[180px]">
                            {item.sku ? `[${item.sku}] ` : ''}
                            {item.nombre}
                          </td>
                          <td className="px-2 py-1.5 text-right font-bold text-rose-300">
                            {formatQuantity(item.previousNetStock)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-bold text-cyan-300">
                            +{formatQuantity(item.uploadedStock)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-bold text-amber-300">
                            -{formatQuantity(item.deductedUnits)}
                          </td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-black ${
                              item.finalNetStock < 0 ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {formatQuantity(item.finalNetStock)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[#161a38] font-black border-t border-amber-500/35">
                      <tr>
                        <td className="px-2.5 py-1.5 text-amber-200">TOTALES</td>
                        <td className="px-2 py-1.5 text-right text-rose-300">
                          {formatQuantity(preview.negativeStockReconciliation.totals.totalPreviousNetStock)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-cyan-300">
                          +{formatQuantity(preview.negativeStockReconciliation.totals.totalUploadedStock)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-amber-300">
                          -{formatQuantity(preview.negativeStockReconciliation.totals.totalDeductedUnits)}
                        </td>
                        <td
                          className={`px-2.5 py-1.5 text-right ${
                            preview.negativeStockReconciliation.totals.totalFinalNetStock < 0
                              ? 'text-rose-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {formatQuantity(preview.negativeStockReconciliation.totals.totalFinalNetStock)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {preview.negativeStockReconciliation.unmatchedNegativeCount > 0 && (
                  <p className="text-[11px] text-amber-200/90">
                    Nota: existen otros{' '}
                    <strong>{preview.negativeStockReconciliation.unmatchedNegativeCount}</strong>{' '}
                    productos con stock negativo (
                    <strong>
                      -{formatQuantity(preview.negativeStockReconciliation.unmatchedNegativeUnits)} u.
                    </strong>
                    ) en inventario que no figuran en este archivo.
                  </p>
                )}
              </div>
            )}

            {(preview.toCreate.length > 0 || preview.toUpdate.length > 0) && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>
                  Listo para importar {preview.toCreate.length + preview.toUpdate.length} registros
                  válidos a Firestore.
                </span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleConfirmImport}
          disabled={
            importing || (preview.toCreate.length === 0 && preview.toUpdate.length === 0)
          }
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white font-bold rounded-xl transition"
        >
          {importing
            ? 'Importando registros...'
            : `Confirmar Importación (${preview.toCreate.length + preview.toUpdate.length})`}
        </button>
      </div>
    </Modal>
  );
}
