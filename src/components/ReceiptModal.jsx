import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Edit3, ImageDown, MessageCircle, Printer, RotateCcw } from 'lucide-react';
import { Modal } from './ui';
import {
  buildWhatsAppReceiptText,
  buildWhatsAppUrl,
  escapeHtml,
  formatCOP,
  formatDateTime,
  getOrderPaymentBreakdown
} from '../utils';
import { buildSafePngFilename, downloadElementAsPng } from '../utils/exportPng';

const LOGO_RELATIVE_PATH = `${import.meta.env.BASE_URL || './'}assets/aistudio/logo_ferco_nobg.png`;

const getPaymentStatusLabel = (order, saldoPendiente) => {
  if (order.estado === 'Anulado') return 'Anulado';
  if (saldoPendiente > 0) return 'Pago Pendiente';
  return 'Pagado';
};

export default function ReceiptModal({ order, config, isOpen, onClose, showToast }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [editingNames, setEditingNames] = useState(false);
  const [customNames, setCustomNames] = useState({});
  const [downloadingPng, setDownloadingPng] = useState(false);
  const sheetRef = useRef(null);

  useEffect(() => {
    setEditingNames(false);
    setCustomNames({});
    setLogoFailed(false);
    setDownloadingPng(false);
  }, [order?.id, isOpen]);

  const rawItems = order?.items || [];

  const effectiveItems = useMemo(
    () =>
      rawItems.map((item, idx) => {
        const override = customNames[idx];
        const finalName =
          override !== undefined && override.trim() !== '' ? override.trim() : item.nombre;
        return { ...item, nombre: finalName };
      }),
    [rawItems, customNames]
  );

  const effectiveOrder = useMemo(
    () => (order ? { ...order, items: effectiveItems } : null),
    [order, effectiveItems]
  );

  if (!order || !effectiveOrder) return null;

  const hasCustomNames = Object.entries(customNames).some(([idx, val]) => {
    const orig = rawItems[Number(idx)]?.nombre || '';
    return typeof val === 'string' && val.trim() !== '' && val.trim() !== orig;
  });

  const totalUnits = effectiveItems.reduce(
    (sum, item) => sum + (Number(item.cantidad) || 0),
    0
  );
  const paymentBreakdown = getOrderPaymentBreakdown(order);
  const saldoPendiente = Math.max(0, Number(order.saldoPendiente) || 0);
  const saldoAFavorAplicado = Math.max(0, Number(order.saldoAFavorAplicado) || 0);
  const totalACobrar =
    order.totalACobrar ??
    Math.max(0, (Number(order.total) || 0) - saldoAFavorAplicado);
  const paymentStatusLabel = getPaymentStatusLabel(order, saldoPendiente);

  const deliveryLabel =
    order.tipoEntrega === 'DELIVERY_APP'
      ? `${order.domiciliario || 'Delivery Externo'} (${
          order.deliveryAppPago === 'DESPACHO'
            ? 'Pagado desde despacho'
            : 'Pagado por el cliente'
        })`
      : order.domiciliario || 'Retiro en Bodega';

  const whatsappUrl = buildWhatsAppUrl(
    order.clienteTelefono,
    buildWhatsAppReceiptText(effectiveOrder, config)
  );

  const handlePrint = () => {
    const absoluteLogoUrl = new URL(LOGO_RELATIVE_PATH, window.location.href).href;

    const itemsHtml = effectiveItems
      .map((item) => {
        const qty = Number(item.cantidad) || 0;
        const unit = Number(item.precioUnitario) || 0;
        return `
          <tr>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;color:#000000;font-weight:600;">
              <div>${escapeHtml(item.nombre)}</div>
              ${item.sku ? `<div style="font-size:10px;color:#475569;font-weight:400;margin-top:2px;">SKU: ${escapeHtml(item.sku)}</div>` : ''}
            </td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:center;color:#000000;font-variant-numeric:tabular-nums;">${qty}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:right;color:#000000;font-variant-numeric:tabular-nums;">${escapeHtml(formatCOP(unit))}</td>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;text-align:right;font-weight:700;color:#000000;font-variant-numeric:tabular-nums;">${escapeHtml(formatCOP(unit * qty))}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>Comprobante de Compra</title>
    <style>
      @page { margin: 10mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #000000; margin: 0; padding: 12px; font-size: 12px; background: #ffffff; }
      .sheet { max-width: 700px; margin: 0 auto; border: 1.5px solid #000000; border-radius: 10px; padding: 20px 22px; background: #ffffff; }
      .header { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 2px solid #000000; padding-bottom: 14px; margin-bottom: 16px; }
      .header-left { text-align: left; }
      .doc-title { font-size: 16px; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase; color: #000000; margin: 0 0 4px 0; }
      .doc-date { font-size: 11.5px; color: #1e293b; margin-bottom: 6px; font-variant-numeric: tabular-nums; }
      .status-tag { display: inline-block; padding: 2px 10px; border-radius: 4px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #000000; border: 1.5px solid #000000; background: #f1f5f9; }
      .logo { height: 74px; width: auto; max-width: 150px; object-fit: contain; display: block; filter: grayscale(100%) contrast(1.15); }
      .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
      .info-card { border: 1px solid #94a3b8; border-radius: 8px; padding: 10px 12px; background: #ffffff; }
      .info-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.07em; color: #334155; margin-bottom: 5px; }
      .info-line { font-size: 12px; color: #000000; line-height: 1.5; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
      th { background: #f1f5f9; color: #000000; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 8px; text-align: left; border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; }
      .summary-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
      .summary-left { flex: 1; font-size: 11.5px; color: #1e293b; }
      .totals-box { width: 290px; }
      .tot-line { display: flex; justify-content: space-between; padding: 4px 2px; font-size: 12px; color: #000000; font-variant-numeric: tabular-nums; }
      .tot-grand { display: flex; justify-content: space-between; align-items: center; border-top: 2px solid #000000; border-bottom: 2px solid #000000; background: #f1f5f9; color: #000000; padding: 9px 10px; margin: 7px 0; font-size: 15px; font-weight: 900; font-variant-numeric: tabular-nums; }
      .pay-box { border: 1px solid #94a3b8; border-radius: 8px; padding: 8px 10px; margin-top: 6px; font-size: 11.5px; background: #ffffff; }
      .note { margin-top: 10px; padding: 8px 10px; border: 1px dashed #475569; border-radius: 6px; font-size: 11px; color: #000000; }
      .footer { margin-top: 18px; padding-top: 12px; border-top: 1px dashed #64748b; text-align: center; font-size: 12px; font-weight: 700; color: #000000; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div class="header-left">
          <h1 class="doc-title">Comprobante de Compra</h1>
          <div class="doc-date">${escapeHtml(formatDateTime(order.fecha))}</div>
          <span class="status-tag">${escapeHtml(paymentStatusLabel)}</span>
        </div>
        <div>
          <img id="receipt-logo" class="logo" src="${escapeHtml(absoluteLogoUrl)}" alt="Logo" onerror="this.style.display='none'" />
        </div>
      </div>

      <div class="info-grid">
        <div class="info-card">
          <div class="info-title">Datos del Cliente</div>
          <div class="info-line"><strong>${escapeHtml(order.clienteNombre || 'Cliente Mostrador')}</strong></div>
        </div>
        <div class="info-card">
          <div class="info-title">Despacho y Pago</div>
          <div class="info-line"><strong>Entrega:</strong> ${escapeHtml(deliveryLabel)}</div>
          <div class="info-line"><strong>Medio de pago:</strong> ${escapeHtml(order.medioPago || 'Efectivo')}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Producto</th>
            <th style="text-align:center;width:62px;">Cant.</th>
            <th style="text-align:right;width:110px;">V. Unit</th>
            <th style="text-align:right;width:115px;">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml}
        </tbody>
      </table>

      <div class="summary-row">
        <div class="summary-left">
          <div><strong>Artículos:</strong> ${effectiveItems.length} (${totalUnits} ${totalUnits === 1 ? 'unidad' : 'unidades'})</div>
          ${order.observaciones ? `<div class="note"><strong>Observaciones:</strong> ${escapeHtml(order.observaciones)}</div>` : ''}
        </div>
        <div class="totals-box">
          <div class="tot-line"><span>Subtotal</span><span>${escapeHtml(formatCOP(order.subtotal))}</span></div>
          ${Number(order.descuentoTarifa) > 0 ? `<div class="tot-line"><span>Tarifa Especial</span><span>-${escapeHtml(formatCOP(order.descuentoTarifa))}</span></div>` : ''}
          ${Number(order.descuentoUnico) > 0 ? `<div class="tot-line"><span>Descuento</span><span>-${escapeHtml(formatCOP(order.descuentoUnico))}</span></div>` : ''}
          ${Number(order.domicilioCosto) > 0 ? `<div class="tot-line"><span>Domicilio</span><span>${escapeHtml(formatCOP(order.domicilioCosto))}</span></div>` : ''}
          ${order.tipoEntrega === 'DELIVERY_APP' && order.deliveryAppPago === 'CLIENTE' && Number(order.domicilioCostoReferencia) > 0 ? `<div class="tot-line"><span>Domicilio App (paga cliente)</span><span>${escapeHtml(formatCOP(order.domicilioCostoReferencia))}</span></div>` : ''}

          <div class="tot-grand">
            <span>TOTAL COMPRA</span>
            <span>${escapeHtml(formatCOP(order.total))}</span>
          </div>

          <div class="pay-box">
            ${saldoAFavorAplicado > 0 ? `<div class="tot-line" style="font-weight:700;"><span>Saldo a Favor Aplicado</span><span>-${escapeHtml(formatCOP(saldoAFavorAplicado))}</span></div><div class="tot-line" style="font-weight:800;"><span>Total a Cobrar</span><span>${escapeHtml(formatCOP(totalACobrar))}</span></div>` : ''}
            <div class="tot-line" style="font-weight:600;"><span>Pagado (${escapeHtml(order.medioPago || 'Efectivo')})</span><span>${escapeHtml(formatCOP(order.montoPagado))}</span></div>
            ${
              paymentBreakdown.hasSplit
                ? `${paymentBreakdown.efectivo > 0 ? `<div class="tot-line" style="font-size:11px;padding-left:8px;"><span>· Efectivo</span><span>${escapeHtml(formatCOP(paymentBreakdown.efectivo))}</span></div>` : ''}${paymentBreakdown.transferencia > 0 ? `<div class="tot-line" style="font-size:11px;padding-left:8px;"><span>· Transferencia</span><span>${escapeHtml(formatCOP(paymentBreakdown.transferencia))}</span></div>` : ''}${paymentBreakdown.datafono > 0 ? `<div class="tot-line" style="font-size:11px;padding-left:8px;"><span>· Datáfono</span><span>${escapeHtml(formatCOP(paymentBreakdown.datafono))}</span></div>` : ''}`
                : ''
            }
            ${saldoPendiente > 0 ? `<div class="tot-line" style="font-weight:800;border-top:1px solid #94a3b8;margin-top:4px;padding-top:5px;"><span>Saldo Pendiente (Crédito)</span><span>${escapeHtml(formatCOP(saldoPendiente))}</span></div>` : order.estado !== 'Anulado' ? `<div class="tot-line" style="font-weight:700;border-top:1px solid #94a3b8;margin-top:4px;padding-top:5px;"><span>Estado de pago</span><span>Pagado</span></div>` : ''}
          </div>
        </div>
      </div>

      <div class="footer">¡Gracias por tu compra!</div>
    </div>
  </body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    let removed = false;
    let fallbackCleanupTimer = null;
    const removeIframe = () => {
      if (removed) return;
      removed = true;
      if (fallbackCleanupTimer) window.clearTimeout(fallbackCleanupTimer);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };

    const scheduleCleanup = () => {
      try {
        iframe.contentWindow?.addEventListener('afterprint', removeIframe, { once: true });
      } catch {
        // Ignore if afterprint is unsupported
      }
      fallbackCleanupTimer = window.setTimeout(removeIframe, 60000);
    };

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      removeIframe();
      return showToast('No fue posible abrir la vista de impresión', 'error');
    }

    doc.open();
    doc.write(html);
    doc.close();

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      scheduleCleanup();
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        removeIframe();
      }
    };

    const logoEl = doc.getElementById('receipt-logo');
    if (logoEl && !logoEl.complete) {
      logoEl.addEventListener('load', () => setTimeout(triggerPrint, 80), { once: true });
      logoEl.addEventListener(
        'error',
        () => {
          logoEl.style.display = 'none';
          setTimeout(triggerPrint, 80);
        },
        { once: true }
      );
      setTimeout(triggerPrint, 900);
    } else {
      if (logoEl && logoEl.naturalWidth === 0) {
        logoEl.style.display = 'none';
      }
      setTimeout(triggerPrint, 120);
    }
  };

  const handleDownloadPng = async () => {
    if (downloadingPng) return;
    setDownloadingPng(true);
    try {
      if (editingNames) {
        setEditingNames(false);
        await new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
        );
      }
      const filename = buildSafePngFilename(
        'Comprobante',
        order.consecutivo || order.clienteNombre || order.id
      );
      await downloadElementAsPng(sheetRef.current, filename);
      showToast?.('Comprobante descargado en formato PNG');
    } catch (err) {
      console.error('Error exportando comprobante PNG:', err);
      showToast?.('No fue posible generar la imagen PNG del comprobante', 'error');
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildWhatsAppReceiptText(effectiveOrder, config));
      showToast('Resumen del comprobante copiado');
    } catch {
      showToast('No fue posible copiar al portapapeles', 'warning');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Comprobante de Compra" maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setEditingNames((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              editingNames
                ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50 text-white'
                : 'bg-[#161a38] hover:bg-[#1e234a] border-orange-500/40 text-orange-200'
            }`}
          >
            {editingNames ? (
              <>
                <Check className="w-3.5 h-3.5" /> Listo (Aplicar nombres)
              </>
            ) : (
              <>
                <Edit3 className="w-3.5 h-3.5" /> Modificar nombre de productos
              </>
            )}
          </button>

          {hasCustomNames && (
            <button
              type="button"
              onClick={() => {
                setCustomNames({});
                showToast('Nombres originales restaurados', 'info');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-slate-300 text-xs font-semibold transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restaurar nombres
            </button>
          )}
        </div>

        <div
          ref={sheetRef}
          className="bg-white text-black rounded-2xl p-5 shadow-lg border-2 border-slate-900 space-y-4"
        >
          {/* Header: Title, Date/Time & Payment Status on Left + Transparent Logo right beside it */}
          <div className="flex flex-row items-center justify-between gap-3 border-b-2 border-slate-900 pb-4">
            <div className="text-left space-y-1 min-w-0">
              <h4 className="text-base font-black uppercase tracking-wide text-black leading-tight">
                Comprobante de Compra
              </h4>
              <p className="text-xs text-slate-800 tabular-nums">
                {formatDateTime(order.fecha)}
              </p>
              <span className="inline-block text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded border-2 border-slate-900 bg-slate-100 text-black">
                {paymentStatusLabel}
              </span>
            </div>

            {!logoFailed && (
              <div className="shrink-0 flex items-center justify-end">
                <img
                  src={LOGO_RELATIVE_PATH}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-16 sm:h-20 w-auto max-w-[135px] sm:max-w-[160px] object-contain grayscale contrast-125"
                />
              </div>
            )}
          </div>

          {/* 2-Column Structured Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl p-3 border border-slate-400 space-y-0.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Datos del Cliente
              </p>
              <p className="text-xs font-bold text-black">
                {order.clienteNombre || 'Cliente Mostrador'}
              </p>
            </div>

            <div className="bg-white rounded-xl p-3 border border-slate-400 space-y-0.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Despacho y Pago
              </p>
              <p className="text-xs text-slate-900">
                <strong className="text-black">Entrega:</strong> {deliveryLabel}
              </p>
              <p className="text-xs text-slate-900">
                <strong className="text-black">Medio de pago:</strong>{' '}
                {order.medioPago || 'Efectivo'}
              </p>
            </div>
          </div>

          {/* Itemized Table (B&W friendly) */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 text-black text-[10px] uppercase tracking-wider border-y-2 border-slate-900">
                <tr>
                  <th className="py-2.5 px-2.5">Producto</th>
                  <th className="py-2.5 px-2 text-center w-14">Cant.</th>
                  <th className="py-2.5 px-2 text-right w-24">V. Unit</th>
                  <th className="py-2.5 px-2.5 text-right w-24">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {effectiveItems.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-2.5">
                      {editingNames ? (
                        <input
                          type="text"
                          value={
                            customNames[idx] !== undefined ? customNames[idx] : item.nombre || ''
                          }
                          onChange={(e) =>
                            setCustomNames((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          placeholder={rawItems[idx]?.nombre || 'Nombre del producto'}
                          aria-label={`Nombre para producto ${idx + 1}`}
                          className="w-full px-2 py-1 rounded border border-slate-900 bg-amber-50 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-purple-600"
                        />
                      ) : (
                        <p className="font-semibold text-black">{item.nombre}</p>
                      )}
                      {item.sku && (
                        <p className="text-[10px] text-slate-600 font-mono mt-0.5">
                          SKU: {item.sku}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center text-black tabular-nums">
                      {item.cantidad}
                    </td>
                    <td className="py-2.5 px-2 text-right text-black tabular-nums">
                      {formatCOP(item.precioUnitario)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-bold text-black tabular-nums">
                      {formatCOP(
                        (Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals & Payment Summary */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex-1 space-y-2 text-xs text-slate-800">
              <p>
                <strong className="text-black">Artículos:</strong> {effectiveItems.length} (
                {totalUnits} {totalUnits === 1 ? 'unidad' : 'unidades'})
              </p>
              {order.observaciones && (
                <div className="border border-dashed border-slate-500 rounded-lg p-2.5 text-xs text-black">
                  <strong>Observaciones:</strong> {order.observaciones}
                </div>
              )}
            </div>

            <div className="w-full sm:w-72 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-800 px-1 tabular-nums">
                <span>Subtotal</span>
                <span>{formatCOP(order.subtotal)}</span>
              </div>
              {Number(order.descuentoTarifa) > 0 && (
                <div className="flex justify-between text-slate-900 px-1 tabular-nums">
                  <span>Tarifa Especial</span>
                  <span>-{formatCOP(order.descuentoTarifa)}</span>
                </div>
              )}
              {Number(order.descuentoUnico) > 0 && (
                <div className="flex justify-between text-slate-900 px-1 tabular-nums">
                  <span>Descuento</span>
                  <span>-{formatCOP(order.descuentoUnico)}</span>
                </div>
              )}
              {Number(order.domicilioCosto) > 0 && (
                <div className="flex justify-between text-slate-800 px-1 tabular-nums">
                  <span>Domicilio</span>
                  <span>{formatCOP(order.domicilioCosto)}</span>
                </div>
              )}
              {order.tipoEntrega === 'DELIVERY_APP' &&
                order.deliveryAppPago === 'CLIENTE' &&
                Number(order.domicilioCostoReferencia) > 0 && (
                  <div className="flex justify-between text-slate-700 px-1 tabular-nums">
                    <span>Domicilio App (paga cliente)</span>
                    <span>{formatCOP(order.domicilioCostoReferencia)}</span>
                  </div>
                )}

              <div className="flex justify-between items-center border-y-2 border-slate-900 bg-slate-100 text-black px-2.5 py-2 text-sm font-black tabular-nums">
                <span>TOTAL COMPRA</span>
                <span className="text-base">{formatCOP(order.total)}</span>
              </div>

              <div className="bg-white border border-slate-400 rounded-lg p-2.5 space-y-1 tabular-nums">
                {saldoAFavorAplicado > 0 && (
                  <>
                    <div className="flex justify-between font-bold text-black">
                      <span>Saldo a Favor Aplicado</span>
                      <span>-{formatCOP(saldoAFavorAplicado)}</span>
                    </div>
                    <div className="flex justify-between font-black text-black">
                      <span>Total a Cobrar</span>
                      <span>{formatCOP(totalACobrar)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-black font-semibold">
                  <span>Pagado ({order.medioPago || 'Efectivo'})</span>
                  <span>{formatCOP(order.montoPagado)}</span>
                </div>
                {paymentBreakdown.hasSplit && (
                  <div className="pl-2 space-y-0.5 text-[11px] text-slate-800">
                    {paymentBreakdown.efectivo > 0 && (
                      <div className="flex justify-between">
                        <span>· Efectivo</span>
                        <span>{formatCOP(paymentBreakdown.efectivo)}</span>
                      </div>
                    )}
                    {paymentBreakdown.transferencia > 0 && (
                      <div className="flex justify-between">
                        <span>· Transferencia</span>
                        <span>{formatCOP(paymentBreakdown.transferencia)}</span>
                      </div>
                    )}
                    {paymentBreakdown.datafono > 0 && (
                      <div className="flex justify-between">
                        <span>· Datáfono</span>
                        <span>{formatCOP(paymentBreakdown.datafono)}</span>
                      </div>
                    )}
                  </div>
                )}
                {saldoPendiente > 0 ? (
                  <div className="flex justify-between font-extrabold text-black border-t border-slate-300 pt-1 mt-1">
                    <span>Saldo Pendiente (Crédito)</span>
                    <span>{formatCOP(saldoPendiente)}</span>
                  </div>
                ) : (
                  order.estado !== 'Anulado' && (
                    <div className="flex justify-between font-bold text-black border-t border-slate-300 pt-1 mt-1">
                      <span>Estado de pago</span>
                      <span>Pagado</span>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>

          <div className="text-center border-t border-dashed border-slate-400 pt-3">
            <p className="text-xs font-bold text-black">¡Gracias por tu compra!</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            disabled={downloadingPng}
            onClick={handleDownloadPng}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white text-xs font-extrabold transition shadow-md"
          >
            <ImageDown className="w-4 h-4 shrink-0" />{' '}
            {downloadingPng ? 'Generando...' : 'Descargar PNG'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-purple-600/80 hover:bg-purple-600 text-white text-xs font-bold transition"
          >
            <Printer className="w-4 h-4 shrink-0" /> Imprimir / PDF
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            <MessageCircle className="w-4 h-4 shrink-0" /> WhatsApp
          </a>
          <button
            type="button"
            onClick={handleCopyText}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-slate-200 text-xs font-bold transition"
          >
            <Copy className="w-4 h-4 shrink-0" /> Copiar texto
          </button>
        </div>
      </div>
    </Modal>
  );
}
