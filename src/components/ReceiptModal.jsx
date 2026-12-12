import React from 'react';
import { Copy, MessageCircle, Printer } from 'lucide-react';
import { Modal } from './ui';
import {
  buildWhatsAppReceiptText,
  buildWhatsAppUrl,
  escapeHtml,
  formatCOP,
  formatDateTime
} from '../utils';

export default function ReceiptModal({ order, config, isOpen, onClose, showToast }) {
  if (!order) return null;

  const bodegaName = config?.nombreBodega || 'FERCO FARMA';
  const footerNote =
    config?.pieComprobante ||
    'Documento informativo de entrega / comprobante de compra. No sustituye factura electrónica de venta DIAN.';

  const handlePrint = () => {
    const itemsHtml = (order.items || [])
      .map((item) => {
        const qty = Number(item.cantidad) || 0;
        const unit = Number(item.precioUnitario) || 0;
        return `
          <tr>
            <td style="padding:6px 4px;border-bottom:1px solid #e2e8f0;">${escapeHtml(item.nombre)}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #e2e8f0;text-align:center;">${qty}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(formatCOP(unit))}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">${escapeHtml(formatCOP(unit * qty))}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>Comprobante ${escapeHtml(order.consecutivo || '')}</title>
    <style>
      @page { margin: 12mm; }
      body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 16px; font-size: 12px; }
      .wrap { max-width: 680px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #4c1d95; padding-bottom: 12px; margin-bottom: 14px; }
      .brand { font-size: 20px; font-weight: 800; color: #4c1d95; margin: 0; }
      .meta { text-align: right; font-size: 11px; color: #334155; }
      .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
      th { background: #f1f5f9; color: #334155; font-size: 11px; text-transform: uppercase; padding: 7px 4px; text-align: left; }
      .totals { max-width: 280px; margin-left: auto; font-size: 12px; }
      .totals-row { display: flex; justify-content: space-between; padding: 3px 0; }
      .total-final { font-size: 16px; font-weight: 800; border-top: 2px solid #0f172a; padding-top: 6px; margin-top: 4px; }
      .note { margin-top: 12px; padding: 8px 10px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; font-size: 11px; }
      .footer { margin-top: 18px; text-align: center; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="header">
        <div>
          <h1 class="brand">${escapeHtml(bodegaName)}</h1>
          ${config?.nitBodega ? `<div>NIT: ${escapeHtml(config.nitBodega)}</div>` : ''}
          ${config?.telefonoBodega ? `<div>Tel: ${escapeHtml(config.telefonoBodega)}</div>` : ''}
          ${config?.direccionBodega ? `<div>${escapeHtml(config.direccionBodega)}</div>` : ''}
        </div>
        <div class="meta">
          <div style="font-weight:800;color:#0f172a;">COMPROBANTE DE COMPRA</div>
          <div><strong>No:</strong> ${escapeHtml(order.consecutivo || '-')}</div>
          <div><strong>Fecha:</strong> ${escapeHtml(formatDateTime(order.fecha))}</div>
          <div><strong>Estado:</strong> ${escapeHtml(order.estado || '-')}</div>
        </div>
      </div>

      <div class="box">
        <div><strong>Cliente:</strong> ${escapeHtml(order.clienteNombre || 'Cliente Mostrador')}</div>
        ${order.clienteTelefono ? `<div><strong>Teléfono:</strong> ${escapeHtml(order.clienteTelefono)}</div>` : ''}
        ${order.clienteDireccion ? `<div><strong>Dirección:</strong> ${escapeHtml(order.clienteDireccion)}</div>` : ''}
        <div><strong>Despachador:</strong> ${escapeHtml(order.despachador || '-')} &middot; <strong>Entrega:</strong> ${escapeHtml(order.domiciliario || 'Retiro en Bodega')}${order.tipoEntrega === 'DELIVERY_APP' ? ` (${escapeHtml(order.deliveryAppPago === 'DESPACHO' ? 'Pagado desde despacho' : 'Pagado por el cliente')})` : ''}</div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Producto</th>
            <th style="text-align:center;">Cant.</th>
            <th style="text-align:right;">V. Unit</th>
            <th style="text-align:right;">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml}
        </tbody>
      </table>

      <div class="totals">
        <div class="totals-row"><span>Subtotal:</span><span>${escapeHtml(formatCOP(order.subtotal))}</span></div>
        ${Number(order.descuentoTarifa) > 0 ? `<div class="totals-row"><span>Tarifa Especial:</span><span>-${escapeHtml(formatCOP(order.descuentoTarifa))}</span></div>` : ''}
        ${Number(order.descuentoUnico) > 0 ? `<div class="totals-row"><span>Descuento:</span><span>-${escapeHtml(formatCOP(order.descuentoUnico))}</span></div>` : ''}
        ${Number(order.domicilioCosto) > 0 ? `<div class="totals-row"><span>Domicilio:</span><span>${escapeHtml(formatCOP(order.domicilioCosto))}</span></div>` : ''}
        ${order.tipoEntrega === 'DELIVERY_APP' && order.deliveryAppPago === 'CLIENTE' && Number(order.domicilioCostoReferencia) > 0 ? `<div class="totals-row"><span>Domicilio App (paga cliente):</span><span>${escapeHtml(formatCOP(order.domicilioCostoReferencia))}</span></div>` : ''}
        <div class="totals-row total-final"><span>TOTAL COMPRA:</span><span>${escapeHtml(formatCOP(order.total))}</span></div>
        ${Number(order.saldoAFavorAplicado) > 0 ? `<div class="totals-row" style="font-weight:700;color:#047857;"><span>Saldo a Favor Aplicado:</span><span>-${escapeHtml(formatCOP(order.saldoAFavorAplicado))}</span></div><div class="totals-row" style="font-weight:800;"><span>TOTAL A COBRAR:</span><span>${escapeHtml(formatCOP(order.totalACobrar ?? Math.max(0, (Number(order.total) || 0) - (Number(order.saldoAFavorAplicado) || 0))))}</span></div>` : ''}
        <div class="totals-row"><span>Pagado (${escapeHtml(order.medioPago || 'Efectivo')}):</span><span>${escapeHtml(formatCOP(order.montoPagado))}</span></div>
        ${Number(order.saldoPendiente) > 0 ? `<div class="totals-row" style="font-weight:700;color:#b45309;"><span>Saldo Pendiente:</span><span>${escapeHtml(formatCOP(order.saldoPendiente))}</span></div>` : ''}
      </div>

      ${order.observaciones ? `<div class="note"><strong>Observaciones:</strong> ${escapeHtml(order.observaciones)}</div>` : ''}
      <div class="footer">${escapeHtml(footerNote)}</div>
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

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 800);
    };

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      cleanup();
      return showToast('No fue posible abrir la vista de impresión', 'error');
    }

    doc.open();
    doc.write(html);
    doc.close();
    iframe.contentWindow.focus();
    setTimeout(() => {
      try {
        iframe.contentWindow.print();
      } finally {
        cleanup();
      }
    }, 120);
  };

  const handleShareWhatsApp = () => {
    const text = buildWhatsAppReceiptText(order, config);
    const url = buildWhatsAppUrl(order.clienteTelefono, text);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildWhatsAppReceiptText(order, config));
      showToast('Resumen del comprobante copiado');
    } catch {
      showToast('No fue posible copiar al portapapeles', 'warning');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Comprobante de Compra" maxWidth="max-w-xl">
      <div className="space-y-4">
        <div className="bg-white text-slate-900 rounded-2xl p-5 shadow-inner space-y-4 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b-2 border-purple-800 pb-3">
            <div>
              <h4 className="text-lg font-black text-purple-900">{bodegaName}</h4>
              {config?.nitBodega && <p className="text-xs text-slate-600">NIT: {config.nitBodega}</p>}
              {config?.telefonoBodega && (
                <p className="text-xs text-slate-600">Tel: {config.telefonoBodega}</p>
              )}
              {config?.direccionBodega && (
                <p className="text-xs text-slate-600">{config.direccionBodega}</p>
              )}
            </div>
            <div className="sm:text-right text-xs text-slate-700">
              <p className="font-extrabold text-slate-900 uppercase">Comprobante de Compra</p>
              <p className="font-mono font-bold text-purple-800">{order.consecutivo}</p>
              <p>{formatDateTime(order.fecha)}</p>
              <p>Estado: {order.estado}</p>
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-700 space-y-0.5 border border-slate-200">
            <p>
              <strong>Cliente:</strong> {order.clienteNombre || 'Cliente Mostrador'}
            </p>
            {order.clienteTelefono && (
              <p>
                <strong>Teléfono:</strong> {order.clienteTelefono}
              </p>
            )}
            {order.clienteDireccion && (
              <p>
                <strong>Dirección:</strong> {order.clienteDireccion}
              </p>
            )}
            <p>
              <strong>Despachador:</strong> {order.despachador || '-'} ·{' '}
              <strong>Entrega:</strong> {order.domiciliario || 'Retiro en Bodega'}
              {order.tipoEntrega === 'DELIVERY_APP' && (
                <span>
                  {' '}
                  ({order.deliveryAppPago === 'DESPACHO' ? 'Pagado desde despacho' : 'Pagado por el cliente'})
                </span>
              )}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 uppercase">
                <tr>
                  <th className="p-2">Producto</th>
                  <th className="p-2 text-center">Cant.</th>
                  <th className="p-2 text-right">V. Unit</th>
                  <th className="p-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(order.items || []).map((item, idx) => (
                  <tr key={idx}>
                    <td className="p-2 font-medium text-slate-800">{item.nombre}</td>
                    <td className="p-2 text-center">{item.cantidad}</td>
                    <td className="p-2 text-right">{formatCOP(item.precioUnitario)}</td>
                    <td className="p-2 text-right font-bold">
                      {formatCOP((Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="max-w-xs ml-auto text-xs space-y-1">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatCOP(order.subtotal)}</span>
            </div>
            {Number(order.descuentoTarifa) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Tarifa Especial</span>
                <span>-{formatCOP(order.descuentoTarifa)}</span>
              </div>
            )}
            {Number(order.descuentoUnico) > 0 && (
              <div className="flex justify-between text-orange-700">
                <span>Descuento</span>
                <span>-{formatCOP(order.descuentoUnico)}</span>
              </div>
            )}
            {Number(order.domicilioCosto) > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Domicilio</span>
                <span>{formatCOP(order.domicilioCosto)}</span>
              </div>
            )}
            {order.tipoEntrega === 'DELIVERY_APP' &&
              order.deliveryAppPago === 'CLIENTE' &&
              Number(order.domicilioCostoReferencia) > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Domicilio App (paga cliente)</span>
                  <span>{formatCOP(order.domicilioCostoReferencia)}</span>
                </div>
              )}
            <div className="flex justify-between text-base font-black text-slate-900 border-t-2 border-slate-900 pt-1">
              <span>TOTAL COMPRA</span>
              <span>{formatCOP(order.total)}</span>
            </div>
            {Number(order.saldoAFavorAplicado) > 0 && (
              <>
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>Saldo a Favor Aplicado</span>
                  <span>-{formatCOP(order.saldoAFavorAplicado)}</span>
                </div>
                <div className="flex justify-between text-sm font-black text-slate-900">
                  <span>TOTAL A COBRAR</span>
                  <span>
                    {formatCOP(
                      order.totalACobrar ??
                        Math.max(
                          0,
                          (Number(order.total) || 0) - (Number(order.saldoAFavorAplicado) || 0)
                        )
                    )}
                  </span>
                </div>
              </>
            )}
            <div className="flex justify-between text-slate-700">
              <span>Pagado ({order.medioPago})</span>
              <span>{formatCOP(order.montoPagado)}</span>
            </div>
            {Number(order.saldoPendiente) > 0 && (
              <div className="flex justify-between font-bold text-amber-700">
                <span>Saldo Pendiente</span>
                <span>{formatCOP(order.saldoPendiente)}</span>
              </div>
            )}
          </div>

          {order.observaciones && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-900">
              <strong>Observaciones:</strong> {order.observaciones}
            </div>
          )}

          <p className="text-[10px] text-center text-slate-500 border-t border-dashed border-slate-300 pt-2">
            {footerNote}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition"
          >
            <Printer className="w-4 h-4" /> Imprimir / PDF
          </button>
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            <MessageCircle className="w-4 h-4" /> WhatsApp
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-slate-200 text-xs font-bold transition"
          >
            <Copy className="w-4 h-4" /> Copiar texto
          </button>
        </div>
      </div>
    </Modal>
  );
}
