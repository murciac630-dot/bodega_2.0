import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  Package,
  TrendingUp,
  X
} from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import { Modal } from './ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  CREDIT_ABONO_PAYMENT_METHODS,
  buildSupplierSalesReport,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatQuantity,
  isDigitalPaymentMethod,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import { compressPaymentProofImage } from '../utils/imageProof';

const PERIOD_OPTIONS = [
  { id: 'TODAY', label: 'Hoy' },
  { id: '7D', label: '7 Días' },
  { id: 'MONTH', label: 'Este Mes' },
  { id: 'ALL', label: 'Todo' }
];

export default function SupplierSalesReportSection({
  suppliers = [],
  products = [],
  orders = [],
  movements = [],
  config = {},
  activeOperator,
  showToast,
  periodFilter: controlledPeriod = null,
  onPeriodChange = null
}) {
  const [localPeriod, setLocalPeriod] = useState('MONTH');
  const activePeriod = controlledPeriod ?? localPeriod;
  const setActivePeriod = onPeriodChange ?? setLocalPeriod;

  const [payTarget, setPayTarget] = useState(null);
  const [payMonto, setPayMonto] = useState('');
  const [payMedio, setPayMedio] = useState('Transferencia');
  const [payNota, setPayNota] = useState('');
  const [payProofDataUrl, setPayProofDataUrl] = useState('');
  const [compressingProof, setCompressingProof] = useState(false);
  const [saving, setSaving] = useState(false);

  const report = useMemo(
    () =>
      buildSupplierSalesReport({
        suppliers,
        products,
        orders,
        movements,
        periodFilter: activePeriod
      }),
    [suppliers, products, orders, movements, activePeriod]
  );

  const summary = useMemo(() => {
    const totalVentasPeriodo = report.allProductSales.reduce((s, r) => s + r.ventaTotal, 0);
    const totalCostoVendidoPeriodo = report.allProductSales.reduce((s, r) => s + r.costoVendido, 0);
    const totalSaldoComprasCredito = report.activeCreditPurchases.reduce(
      (s, p) => s + p.saldoEfectivoPendiente,
      0
    );
    const totalDisponibleAbonar = report.activeCreditPurchases.reduce(
      (s, p) => s + p.disponibleParaAbonar,
      0
    );
    return {
      totalVentasPeriodo,
      totalCostoVendidoPeriodo,
      totalSaldoComprasCredito,
      totalDisponibleAbonar
    };
  }, [report]);

  const openPayModal = (purchase) => {
    const suggested =
      purchase.disponibleParaAbonar > 0
        ? purchase.disponibleParaAbonar
        : purchase.saldoEfectivoPendiente;
    setPayTarget(purchase);
    setPayMonto(String(suggested || ''));
    setPayMedio('Transferencia');
    setPayNota('');
    setPayProofDataUrl('');
  };

  const handleProofFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setCompressingProof(true);
    try {
      const { dataUrl } = await compressPaymentProofImage(file);
      setPayProofDataUrl(dataUrl);
      showToast?.('Soporte de pago cargado');
    } catch (err) {
      showToast?.(err?.message || 'Error procesando soporte fotográfico', 'warning');
    } finally {
      setCompressingProof(false);
    }
  };

  const handleConfirmSupplierAbono = async () => {
    if (!payTarget || !activeOperator) return;
    const val = Math.round(Number(payMonto) || 0);
    if (val <= 0) {
      return showToast?.('Ingresa un monto válido mayor a cero', 'warning');
    }
    const needsProof = isDigitalPaymentMethod(payMedio);
    if (needsProof && !payProofDataUrl) {
      return showToast?.(
        `Debes adjuntar el soporte fotográfico para pagos por ${payMedio}`,
        'warning'
      );
    }

    const supplierRef = getDocRef('suppliers', payTarget.proveedorId);
    const purchaseRef = getDocRef('movements', payTarget.id);
    const abonoMovRef = doc(getColRef('movements'));
    const nowIso = new Date().toISOString();
    const cleanNote = payNota.trim().slice(0, 500);

    setSaving(true);
    try {
      await runTransaction(db, async (tx) => {
        const [supSnap, purSnap] = await Promise.all([tx.get(supplierRef), tx.get(purchaseRef)]);
        if (!supSnap.exists()) throw new Error('El proveedor ya no existe');
        const supData = supSnap.data();
        const liveCxP = Math.max(0, Math.round(Number(supData.saldoCxP) || 0));
        if (val > liveCxP) {
          throw new Error(
            `El abono (${formatCOP(val)}) supera la deuda actual del proveedor (${formatCOP(liveCxP)})`
          );
        }

        if (purSnap.exists()) {
          const purData = purSnap.data();
          const baseTotal =
            Math.round(Number(purData.valorTotalCompra) || 0) || payTarget.valorTotalCompra;
          const prevPaid = Math.max(0, Math.round(Number(purData.montoAbonadoCompra) || 0));
          const prevSalesPaid = Math.max(
            0,
            Math.round(Number(purData.montoAbonadoDesdeVentas) || 0)
          );
          const prevPending =
            typeof purData.saldoPendienteCompra === 'number'
              ? Math.max(0, Math.round(purData.saldoPendienteCompra))
              : Math.max(0, baseTotal - prevPaid);
          if (val > prevPending) {
            throw new Error(
              `El abono (${formatCOP(val)}) supera el saldo pendiente de esta compra (${formatCOP(prevPending)})`
            );
          }

          tx.update(purchaseRef, {
            valorTotalCompra: baseTotal,
            montoAbonadoCompra: prevPaid + val,
            montoAbonadoDesdeVentas: prevSalesPaid + val,
            saldoPendienteCompra: Math.max(0, prevPending - val),
            ultimoAbonoProveedorAt: nowIso
          });
        }

        tx.update(supplierRef, {
          saldoCxP: Math.max(0, liveCxP - val)
        });

        tx.set(abonoMovRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'ABONO_PROVEEDOR',
          descripcion: `Abono por ventas de ${payTarget.productoNombre} a ${supData.nombre} (${payMedio})${cleanNote ? ` | ${cleanNote}` : ''}`,
          observaciones: cleanNote,
          monto: val,
          costoReposicion: -val,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: payMedio,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaProveedorId: supplierRef.id,
          proveedorId: supplierRef.id,
          productoId: payTarget.productoId,
          productoNombre: payTarget.productoNombre,
          compraReferenciaId: payTarget.id,
          origenAbono: 'INFORME_VENTAS',
          tieneSoportePago: Boolean(payProofDataUrl),
          soportePagoId: payProofDataUrl ? abonoMovRef.id : null
        });

        if (payProofDataUrl) {
          tx.set(getDocRef('paymentProofs', abonoMovRef.id), {
            orderId: abonoMovRef.id,
            dataUrl: payProofDataUrl,
            mimeType: 'image/jpeg',
            subidoPor: activeOperator.nombre,
            subidoPorId: activeOperator.id,
            rol: activeOperator.rol,
            fecha: nowIso
          });
        }
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'ABONO_PROVEEDOR_VENTAS',
        categoria: 'CARTERA',
        descripcion: `Abono a proveedor ${payTarget.proveedorNombre} desde informe de ventas (${payTarget.productoNombre}): ${formatCOP(val)} (${payMedio})`,
        referenciaId: payTarget.proveedorId,
        config,
        fecha: nowIso
      });

      setPayTarget(null);
      setPayMonto('');
      setPayNota('');
      setPayProofDataUrl('');
      showToast?.('Abono a proveedor registrado desde el informe de ventas');
    } catch (err) {
      console.error(err);
      showToast?.(formatFirestoreError(err, 'Error al registrar abono al proveedor'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-white text-base sm:text-lg flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-orange-400" />
            Informe de Ventas por Producto · Abonos a Proveedores
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Calculado sobre <strong>costo del producto × cantidad vendida</strong> para abonar
            directamente a las compras a crédito de cada proveedor.
          </p>
        </div>
        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-1 flex text-xs font-semibold self-start">
          {PERIOD_OPTIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActivePeriod(p.id)}
              className={`px-2.5 py-1.5 rounded-lg transition ${
                activePeriod === p.id
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3">
          <p className="text-slate-400">Ventas del periodo</p>
          <p className="text-base font-black text-white mt-0.5">
            {formatCOP(summary.totalVentasPeriodo)}
          </p>
        </div>
        <div className="bg-[#161a38] border border-indigo-500/25 rounded-xl p-3">
          <p className="text-slate-400">Costo vendido (costo × cant.)</p>
          <p className="text-base font-black text-indigo-300 mt-0.5">
            {formatCOP(summary.totalCostoVendidoPeriodo)}
          </p>
        </div>
        <div className="bg-[#161a38] border border-rose-500/25 rounded-xl p-3">
          <p className="text-slate-400">Saldo compras a crédito</p>
          <p className="text-base font-black text-rose-300 mt-0.5">
            {formatCOP(summary.totalSaldoComprasCredito)}
          </p>
        </div>
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
          <p className="text-emerald-200/80">Sugerido para abonar</p>
          <p className="text-base font-black text-emerald-300 mt-0.5">
            {formatCOP(summary.totalDisponibleAbonar)}
          </p>
        </div>
      </div>

      {report.activeCreditPurchases.length > 0 && (
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-orange-400" /> Compras a Crédito Activas por
            Producto ({report.activeCreditPurchases.length})
          </h4>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {report.activeCreditPurchases.map((p) => (
              <div
                key={p.id}
                className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-white text-sm truncate">
                      {p.productoSku ? (
                        <span className="font-mono text-purple-300 mr-1.5">[{p.productoSku}]</span>
                      ) : null}
                      {p.productoNombre}
                    </p>
                    <p className="text-xs text-slate-400">
                      Proveedor: <strong className="text-slate-200">{p.proveedorNombre}</strong> ·{' '}
                      {formatQuantity(p.cantidad)} uds · {formatDateTime(p.fecha)}
                    </p>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Saldo: {formatCOP(p.saldoEfectivoPendiente)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#0f1229] rounded-lg p-2.5 border border-purple-500/15">
                  <div>
                    <span className="text-slate-400 block">Valor compra</span>
                    <strong className="text-white">{formatCOP(p.valorTotalCompra)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">
                      Costo vendido ({formatQuantity(p.cantidadVendidaDesdeCompra)} u.)
                    </span>
                    <strong className="text-indigo-300">
                      {formatCOP(p.costoVendidoDesdeCompra)}
                    </strong>
                    {p.porcentajeCostoSobreVenta > 0 && (
                      <span className="text-slate-500 ml-1">({p.porcentajeCostoSobreVenta}%)</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400 block">Abonado / Sugerido</span>
                    <strong className="text-emerald-400">
                      {formatCOP(p.disponibleParaAbonar)}
                    </strong>
                    {p.montoAbonadoCompra > 0 && (
                      <span className="text-slate-500 block">
                        Pagado: {formatCOP(p.montoAbonadoCompra)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-slate-400">
                    Costo unit. ref.: {formatCOP(p.costoUnitarioCompra)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openPayModal(p)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                      p.disponibleParaAbonar > 0
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-purple-600/80 hover:bg-purple-500 text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {p.disponibleParaAbonar > 0
                      ? `Abonar ${formatCOP(p.disponibleParaAbonar)}`
                      : 'Abonar Proveedor'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <Package className="w-3.5 h-3.5 text-purple-400" /> Ventas por Producto en el Periodo (
          {report.allProductSales.length})
        </h4>
        {report.allProductSales.length === 0 ? (
          <p className="text-xs text-slate-500 bg-[#161a38]/50 border border-dashed border-purple-500/20 rounded-xl p-5 text-center">
            No se registran ventas de productos en el periodo seleccionado.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-purple-500/20">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#161a38] text-slate-300 border-b border-purple-500/20">
                <tr>
                  <th className="p-2.5">Producto</th>
                  <th className="p-2.5 text-right">Cant.</th>
                  <th className="p-2.5 text-right">Venta Total</th>
                  <th className="p-2.5 text-right">Costo × Cant.</th>
                  <th className="p-2.5">Crédito Proveedor</th>
                  <th className="p-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/10">
                {report.allProductSales.map((row) => (
                  <tr key={row.productId} className="hover:bg-[#161a38]/50">
                    <td className="p-2.5 font-semibold text-white">
                      {row.sku ? (
                        <span className="font-mono text-purple-300 mr-1.5">[{row.sku}]</span>
                      ) : null}
                      {row.nombre}
                    </td>
                    <td className="p-2.5 text-right text-slate-200 font-medium">
                      {formatQuantity(row.cantidadVendida)}
                    </td>
                    <td className="p-2.5 text-right text-slate-200">{formatCOP(row.ventaTotal)}</td>
                    <td className="p-2.5 text-right font-bold text-indigo-300">
                      {formatCOP(row.costoVendido)}
                      {row.porcentajeCostoSobreVenta > 0 && (
                        <span className="block text-[10px] text-slate-400 font-normal">
                          {row.porcentajeCostoSobreVenta}% de venta
                        </span>
                      )}
                    </td>
                    <td className="p-2.5">
                      {row.primaryCredit ? (
                        <div>
                          <span className="text-rose-300 font-semibold block">
                            {row.primaryCredit.proveedorNombre}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Pendiente: {formatCOP(row.primaryCredit.saldoEfectivoPendiente)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">Sin crédito pendiente</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap">
                      {row.primaryCredit ? (
                        <button
                          type="button"
                          onClick={() => openPayModal(row.primaryCredit)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition"
                        >
                          Abonar Proveedor
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={Boolean(payTarget)}
        onClose={() => !saving && setPayTarget(null)}
        title={`Abonar a Proveedor · ${payTarget?.proveedorNombre || ''}`}
      >
        {payTarget && (
          <div className="space-y-4 text-xs">
            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-1">
              <p className="text-slate-300">
                Producto: <strong className="text-white">{payTarget.productoNombre}</strong>
              </p>
              <p className="text-slate-300">
                Valor total compra:{' '}
                <strong className="text-white">{formatCOP(payTarget.valorTotalCompra)}</strong> ·
                Saldo pendiente compra:{' '}
                <strong className="text-rose-300">
                  {formatCOP(payTarget.saldoEfectivoPendiente)}
                </strong>
              </p>
              <p className="text-slate-300">
                Costo vendido desde compra ({formatQuantity(payTarget.cantidadVendidaDesdeCompra)}{' '}
                uds):{' '}
                <strong className="text-indigo-300">
                  {formatCOP(payTarget.costoVendidoDesdeCompra)}
                </strong>{' '}
                · Sugerido a abonar:{' '}
                <strong className="text-emerald-400">
                  {formatCOP(payTarget.disponibleParaAbonar)}
                </strong>
              </p>
            </div>

            <div>
              <label className="text-slate-400 font-semibold block mb-1">Monto a abonar ($) *</label>
              <input
                type="number"
                min="1"
                max={payTarget.saldoEfectivoPendiente}
                step="1"
                value={payMonto}
                onChange={(e) => setPayMonto(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>

            <div>
              <label className="text-slate-400 font-semibold block mb-1">Medio de pago *</label>
              <select
                value={payMedio}
                onChange={(e) => setPayMedio(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                {CREDIT_ABONO_PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>

            {isDigitalPaymentMethod(payMedio) && (
              <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xl p-3 space-y-2">
                <p className="font-bold text-cyan-200 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-cyan-300" />
                  Soporte de pago ({payMedio}) *Obligatorio
                </p>
                {payProofDataUrl ? (
                  <div className="space-y-2">
                    <div className="relative inline-block">
                      <img
                        src={payProofDataUrl}
                        alt="Soporte de abono"
                        className="max-h-36 rounded-lg border border-cyan-400/40 object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setPayProofDataUrl('')}
                        className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow"
                        title="Quitar soporte"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#0f1229] hover:bg-[#1a1f47] border border-dashed border-cyan-400/50 text-cyan-200 font-semibold cursor-pointer transition">
                    <Camera className="w-4 h-4" />
                    <span>{compressingProof ? 'Comprimiendo imagen...' : 'Adjuntar comprobante de pago'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={compressingProof}
                      onChange={handleProofFileChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            )}

            <div>
              <label className="text-slate-400 font-semibold block mb-1">
                Nota / Referencia (Opcional)
              </label>
              <input
                type="text"
                maxLength={500}
                value={payNota}
                onChange={(e) => setPayNota(e.target.value)}
                placeholder="Ej: Pago liquidación ventas semana"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>

            <button
              type="button"
              disabled={saving || compressingProof}
              onClick={handleConfirmSupplierAbono}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm transition"
            >
              {saving ? 'Registrando abono...' : 'Confirmar Abono al Proveedor'}
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
