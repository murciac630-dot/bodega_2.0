import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, ImageDown, MessageCircle, Printer } from 'lucide-react';
import { Modal } from './ui';
import {
  buildWhatsAppAccountStatementText,
  buildWhatsAppUrl,
  escapeHtml,
  formatCOP,
  formatDateTime
} from '../utils';
import { buildSafePngFilename, downloadElementAsPng } from '../utils/exportPng';

const LOGO_RELATIVE_PATH = `${import.meta.env.BASE_URL || './'}assets/aistudio/logo_ferco_nobg.png`;

export default function AccountStatementModal({
  client,
  statement,
  config,
  isOpen,
  onClose,
  showToast
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [includeItems, setIncludeItems] = useState(true);
  const [includePayments, setIncludePayments] = useState(false);
  const [generatedAt, setGeneratedAt] = useState(() => new Date().toISOString());
  const [downloadingPng, setDownloadingPng] = useState(false);
  const sheetRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setLogoFailed(false);
      setGeneratedAt(new Date().toISOString());
      setIncludeItems(true);
      setIncludePayments(false);
      setDownloadingPng(false);
    }
  }, [client?.id, isOpen]);

  const whatsappText = useMemo(() => {
    if (!client || !statement) return '';
    return buildWhatsAppAccountStatementText({
      client,
      statement,
      config,
      includeItems,
      includePayments,
      generatedAt
    });
  }, [client, statement, config, includeItems, includePayments, generatedAt]);

  if (!client || !statement) return null;

  const statusLabel = statement.currentCxC > 0 ? 'Saldo Pendiente' : 'Al Día';
  const whatsappUrl = buildWhatsAppUrl(client.telefono, whatsappText);

  const totalBilledPending = statement.contributingOrders.reduce(
    (sum, entry) => sum + (Number(entry.order?.total) || 0),
    0
  );
  const totalPaidOnPending = statement.contributingOrders.reduce(
    (sum, entry) =>
      sum +
      Math.max(0, Math.round(Number(entry.order?.montoPagado) || 0)) +
      (Number(entry.abonoAplicado) || 0),
    0
  );

  const handlePrint = () => {
    const absoluteLogoUrl = new URL(LOGO_RELATIVE_PATH, window.location.href).href;

    const rowsHtml = statement.contributingOrders
      .map((entry) => {
        const { order, abonoAplicado, saldoPendienteActual } = entry;
        const orderPaid = Math.max(0, Math.round(Number(order.montoPagado) || 0)) + abonoAplicado;
        const itemsListHtml =
          includeItems && Array.isArray(order.items) && order.items.length > 0
            ? `<div style="margin-top:4px;font-size:10.5px;color:#334155;line-height:1.4;">
                ${order.items
                  .map((it) => {
                    const lt = (Number(it.precioUnitario) || 0) * (Number(it.cantidad) || 0);
                    return `<div>&bull; ${Number(it.cantidad) || 0}x ${escapeHtml(it.nombre)} (${escapeHtml(formatCOP(lt))})</div>`;
                  })
                  .join('')}
                ${Number(order.domicilioCosto) > 0 ? `<div>&bull; Domicilio (${escapeHtml(formatCOP(order.domicilioCosto))})</div>` : ''}
              </div>`
            : '';

        return `
          <tr>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;color:#000000;vertical-align:top;white-space:nowrap;font-variant-numeric:tabular-nums;">
              ${escapeHtml(formatDateTime(order.fecha))}
            </td>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;color:#000000;vertical-align:top;">
              <div style="font-weight:700;">${escapeHtml(order.consecutivo || 'Entrega')} <span style="font-weight:500;font-size:10px;color:#334155;">(${escapeHtml(order.estado || 'Pendiente')})</span></div>
              ${itemsListHtml}
            </td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:right;color:#000000;vertical-align:top;font-variant-numeric:tabular-nums;">
              ${escapeHtml(formatCOP(order.total))}
            </td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:right;color:#000000;vertical-align:top;font-variant-numeric:tabular-nums;">
              ${orderPaid > 0 ? escapeHtml(formatCOP(orderPaid)) : '$ 0'}
            </td>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;text-align:right;font-weight:800;color:#000000;vertical-align:top;font-variant-numeric:tabular-nums;">
              ${escapeHtml(formatCOP(saldoPendienteActual))}
            </td>
          </tr>
        `;
      })
      .join('');

    const adjustmentRowHtml =
      statement.ajusteSaldoInicial > 0
        ? `
          <tr>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;color:#000000;">—</td>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;color:#000000;font-weight:600;">Saldo anterior / ajuste de cartera</td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:right;color:#000000;font-variant-numeric:tabular-nums;">${escapeHtml(formatCOP(statement.ajusteSaldoInicial))}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #cbd5e1;text-align:right;color:#000000;font-variant-numeric:tabular-nums;">$ 0</td>
            <td style="padding:8px 8px;border-bottom:1px solid #cbd5e1;text-align:right;font-weight:800;color:#000000;font-variant-numeric:tabular-nums;">${escapeHtml(formatCOP(statement.ajusteSaldoInicial))}</td>
          </tr>
        `
        : '';

    const paymentsHtml =
      includePayments && statement.accountPayments.length > 0
        ? `
          <div style="margin-top:14px;">
            <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#000000;margin-bottom:6px;">
              Últimos Abonos / Cruces Aplicados
            </div>
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Concepto</th>
                  <th style="text-align:right;width:120px;">Monto</th>
                </tr>
              </thead>
              <tbody>
                ${statement.accountPayments
                  .slice(0, 10)
                  .map((m) => {
                    const label =
                      m.tipo === 'CRUCE_PROVEEDOR'
                        ? 'Cruce de cuentas'
                        : `Abono a crédito (${m.medioPago || 'Efectivo'})`;
                    return `
                      <tr>
                        <td style="padding:6px;border-bottom:1px solid #cbd5e1;font-variant-numeric:tabular-nums;">${escapeHtml(formatDateTime(m.fecha))}</td>
                        <td style="padding:6px;border-bottom:1px solid #cbd5e1;">${escapeHtml(label)}</td>
                        <td style="padding:6px;border-bottom:1px solid #cbd5e1;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;">-${escapeHtml(formatCOP(m.monto))}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        : '';

    const emptyRowHtml =
      statement.contributingOrders.length === 0 && statement.ajusteSaldoInicial === 0
        ? `<tr><td colspan="5" style="padding:14px;text-align:center;color:#334155;border-bottom:1px solid #cbd5e1;">No registra entregas con saldo pendiente a la fecha.</td></tr>`
        : '';

    const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>Estado de Cuenta - ${escapeHtml(client.nombre || 'Cliente')}</title>
    <style>
      @page { margin: 10mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #000000; margin: 0; padding: 12px; font-size: 11.5px; background: #ffffff; }
      .sheet { max-width: 740px; margin: 0 auto; border: 1.5px solid #000000; border-radius: 10px; padding: 20px 22px; background: #ffffff; }
      .header { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 2px solid #000000; padding-bottom: 14px; margin-bottom: 16px; }
      .doc-title { font-size: 16px; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase; color: #000000; margin: 0 0 4px 0; }
      .doc-date { font-size: 11.5px; color: #1e293b; margin-bottom: 6px; font-variant-numeric: tabular-nums; }
      .status-tag { display: inline-block; padding: 2px 10px; border-radius: 4px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #000000; border: 1.5px solid #000000; background: #f1f5f9; }
      .logo { height: 74px; width: auto; max-width: 150px; object-fit: contain; display: block; filter: grayscale(100%) contrast(1.15); }
      .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
      .info-card { border: 1px solid #94a3b8; border-radius: 8px; padding: 10px 12px; background: #ffffff; }
      .info-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.07em; color: #334155; margin-bottom: 4px; }
      .info-line { font-size: 12px; color: #000000; line-height: 1.5; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
      th { background: #f1f5f9; color: #000000; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 8px 6px; text-align: left; border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; }
      .summary-row { display: flex; justify-content: flex-end; margin-top: 8px; }
      .totals-box { width: 310px; }
      .tot-line { display: flex; justify-content: space-between; padding: 4px 2px; font-size: 12px; color: #000000; font-variant-numeric: tabular-nums; }
      .tot-grand { display: flex; justify-content: space-between; align-items: center; border-top: 2px solid #000000; border-bottom: 2px solid #000000; background: #f1f5f9; color: #000000; padding: 9px 10px; margin: 7px 0; font-size: 15px; font-weight: 900; font-variant-numeric: tabular-nums; }
      .footer { margin-top: 18px; padding-top: 12px; border-top: 1px dashed #64748b; text-align: center; font-size: 12px; font-weight: 700; color: #000000; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div>
          <h1 class="doc-title">Estado de Cuenta</h1>
          <div class="doc-date">Corte: ${escapeHtml(formatDateTime(generatedAt))}</div>
          <span class="status-tag">${escapeHtml(statusLabel)}</span>
        </div>
        <div>
          <img id="statement-logo" class="logo" src="${escapeHtml(absoluteLogoUrl)}" alt="Logo" onerror="this.style.display='none'" />
        </div>
      </div>

      <div class="info-grid">
        <div class="info-card">
          <div class="info-title">Datos del Cliente</div>
          <div class="info-line"><strong>${escapeHtml(client.nombre || 'Cliente')}</strong></div>
          ${client.telefono ? `<div class="info-line">Tel: ${escapeHtml(client.telefono)}</div>` : ''}
        </div>
        <div class="info-card">
          <div class="info-title">Resumen de Cartera (CxC)</div>
          <div class="info-line"><strong>Entregas pendientes:</strong> ${statement.contributingOrders.length}</div>
          <div class="info-line"><strong>Saldo pendiente:</strong> ${escapeHtml(formatCOP(statement.currentCxC))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:118px;">Fecha</th>
            <th>Entrega / Detalle</th>
            <th style="text-align:right;width:92px;">Total</th>
            <th style="text-align:right;width:92px;">Abonado</th>
            <th style="text-align:right;width:98px;">Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          ${adjustmentRowHtml}
          ${emptyRowHtml}
        </tbody>
      </table>

      ${paymentsHtml}

      <div class="summary-row">
        <div class="totals-box">
          ${statement.contributingOrders.length > 0 ? `<div class="tot-line"><span>Total facturado pendiente</span><span>${escapeHtml(formatCOP(totalBilledPending + statement.ajusteSaldoInicial))}</span></div>` : ''}
          ${totalPaidOnPending > 0 ? `<div class="tot-line"><span>Pagos / abonos aplicados</span><span>-${escapeHtml(formatCOP(totalPaidOnPending))}</span></div>` : ''}
          <div class="tot-grand">
            <span>SALDO TOTAL</span>
            <span>${escapeHtml(formatCOP(statement.currentCxC))}</span>
          </div>
          ${statement.saldoAFavor > 0 ? `<div class="tot-line" style="font-weight:700;"><span>Saldo a favor disponible</span><span>${escapeHtml(formatCOP(statement.saldoAFavor))}</span></div>` : ''}
        </div>
      </div>

      <div class="footer">¡Gracias por tu confianza!</div>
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
      return showToast?.('No fue posible abrir la vista de impresión', 'error');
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

    const logoEl = doc.getElementById('statement-logo');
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
      const filename = buildSafePngFilename(
        'Estado_de_Cuenta',
        client.nombre || client.id
      );
      await downloadElementAsPng(sheetRef.current, filename, { minWidth: 740 });
      showToast?.('Estado de cuenta descargado en formato PNG');
    } catch (err) {
      console.error('Error exportando estado de cuenta PNG:', err);
      showToast?.('No fue posible generar la imagen PNG del estado de cuenta', 'error');
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      showToast?.('Estado de cuenta copiado al portapapeles');
    } catch {
      showToast?.('No fue posible copiar al portapapeles', 'warning');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Estado de Cuenta · ${client.nombre}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeItems}
              onChange={(e) => setIncludeItems(e.target.checked)}
              className="accent-purple-500 rounded"
            />
            Incluir productos por entrega
          </label>
          {statement.accountPayments.length > 0 && (
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includePayments}
                onChange={(e) => setIncludePayments(e.target.checked)}
                className="accent-purple-500 rounded"
              />
              Incluir últimos abonos / cruces ({statement.accountPayments.length})
            </label>
          )}
        </div>

        <div
          ref={sheetRef}
          className="bg-white text-black rounded-2xl p-5 shadow-lg border-2 border-slate-900 space-y-4"
        >
          <div className="flex flex-row items-center justify-between gap-3 border-b-2 border-slate-900 pb-4">
            <div className="text-left space-y-1 min-w-0">
              <h4 className="text-base font-black uppercase tracking-wide text-black leading-tight">
                Estado de Cuenta
              </h4>
              <p className="text-xs text-slate-800 tabular-nums">
                Corte: {formatDateTime(generatedAt)}
              </p>
              <span className="inline-block text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded border-2 border-slate-900 bg-slate-100 text-black">
                {statusLabel}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl p-3 border border-slate-400 space-y-0.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Datos del Cliente
              </p>
              <p className="text-xs font-bold text-black">{client.nombre}</p>
              {client.telefono && (
                <p className="text-xs text-slate-800">Tel: {client.telefono}</p>
              )}
            </div>

            <div className="bg-white rounded-xl p-3 border border-slate-400 space-y-0.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Resumen de Cartera (CxC)
              </p>
              <p className="text-xs text-slate-900">
                <strong className="text-black">Entregas pendientes:</strong>{' '}
                {statement.contributingOrders.length}
              </p>
              <p className="text-xs text-slate-900 tabular-nums">
                <strong className="text-black">Saldo pendiente:</strong>{' '}
                {formatCOP(statement.currentCxC)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 text-black text-[10px] uppercase tracking-wider border-y-2 border-slate-900">
                <tr>
                  <th className="py-2 px-2">Fecha</th>
                  <th className="py-2 px-2">Entrega / Detalle</th>
                  <th className="py-2 px-2 text-right">Total</th>
                  <th className="py-2 px-2 text-right">Abonado</th>
                  <th className="py-2 px-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {statement.contributingOrders.map((entry) => {
                  const { order, abonoAplicado, saldoPendienteActual } = entry;
                  const orderPaid =
                    Math.max(0, Math.round(Number(order.montoPagado) || 0)) + abonoAplicado;
                  return (
                    <tr key={order.id}>
                      <td className="py-2 px-2 align-top whitespace-nowrap text-black tabular-nums">
                        {formatDateTime(order.fecha)}
                      </td>
                      <td className="py-2 px-2 align-top">
                        <p className="font-bold text-black">
                          {order.consecutivo || 'Entrega'}{' '}
                          <span className="font-normal text-[10px] text-slate-600">
                            ({order.estado || 'Pendiente'})
                          </span>
                        </p>
                        {includeItems && Array.isArray(order.items) && order.items.length > 0 && (
                          <div className="mt-1 space-y-0.5 text-[11px] text-slate-700">
                            {order.items.map((it, idx) => (
                              <p key={idx}>
                                • {it.cantidad}x {it.nombre} (
                                {formatCOP((Number(it.precioUnitario) || 0) * (Number(it.cantidad) || 0))}
                                )
                              </p>
                            ))}
                            {Number(order.domicilioCosto) > 0 && (
                              <p>• Domicilio ({formatCOP(order.domicilioCosto)})</p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 align-top text-right text-black tabular-nums">
                        {formatCOP(order.total)}
                      </td>
                      <td className="py-2 px-2 align-top text-right text-slate-800 tabular-nums">
                        {formatCOP(orderPaid)}
                      </td>
                      <td className="py-2 px-2 align-top text-right font-extrabold text-black tabular-nums">
                        {formatCOP(saldoPendienteActual)}
                      </td>
                    </tr>
                  );
                })}
                {statement.ajusteSaldoInicial > 0 && (
                  <tr>
                    <td className="py-2 px-2 text-slate-700">—</td>
                    <td className="py-2 px-2 font-semibold text-black">
                      Saldo anterior / ajuste de cartera
                    </td>
                    <td className="py-2 px-2 text-right text-black tabular-nums">
                      {formatCOP(statement.ajusteSaldoInicial)}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-800 tabular-nums">$ 0</td>
                    <td className="py-2 px-2 text-right font-extrabold text-black tabular-nums">
                      {formatCOP(statement.ajusteSaldoInicial)}
                    </td>
                  </tr>
                )}
                {statement.contributingOrders.length === 0 && statement.ajusteSaldoInicial === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-slate-600">
                      No registra entregas con saldo pendiente a la fecha.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {includePayments && statement.accountPayments.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700">
                Últimos Abonos / Cruces Aplicados
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-100 text-black text-[10px] uppercase tracking-wider border-y border-slate-900">
                    <tr>
                      <th className="py-1.5 px-2">Fecha</th>
                      <th className="py-1.5 px-2">Concepto</th>
                      <th className="py-1.5 px-2 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {statement.accountPayments.slice(0, 10).map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 px-2 whitespace-nowrap tabular-nums">
                          {formatDateTime(m.fecha)}
                        </td>
                        <td className="py-1.5 px-2">
                          {m.tipo === 'CRUCE_PROVEEDOR'
                            ? 'Cruce de cuentas'
                            : `Abono a crédito (${m.medioPago || 'Efectivo'})`}
                        </td>
                        <td className="py-1.5 px-2 text-right font-bold tabular-nums">
                          -{formatCOP(m.monto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <div className="w-full sm:w-80 space-y-1.5 text-xs">
              {statement.contributingOrders.length > 0 && (
                <div className="flex justify-between text-slate-800 px-1 tabular-nums">
                  <span>Total facturado pendiente</span>
                  <span>{formatCOP(totalBilledPending + statement.ajusteSaldoInicial)}</span>
                </div>
              )}
              {totalPaidOnPending > 0 && (
                <div className="flex justify-between text-slate-900 px-1 tabular-nums">
                  <span>Pagos / abonos aplicados</span>
                  <span>-{formatCOP(totalPaidOnPending)}</span>
                </div>
              )}
              <div className="flex justify-between items-center border-y-2 border-slate-900 bg-slate-100 text-black px-2.5 py-2 text-sm font-black tabular-nums">
                <span>SALDO TOTAL</span>
                <span className="text-base">{formatCOP(statement.currentCxC)}</span>
              </div>
              {statement.saldoAFavor > 0 && (
                <div className="flex justify-between font-bold text-black px-1 tabular-nums">
                  <span>Saldo a favor disponible</span>
                  <span>{formatCOP(statement.saldoAFavor)}</span>
                </div>
              )}
            </div>
          </div>

          <div className="text-center border-t border-dashed border-slate-400 pt-3">
            <p className="text-xs font-bold text-black">¡Gracias por tu confianza!</p>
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
