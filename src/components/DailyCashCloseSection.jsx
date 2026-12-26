import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calculator,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Landmark,
  RefreshCw,
  Truck,
  UserCheck
} from 'lucide-react';
import {
  addDaysToDateKey,
  buildCsvContent,
  buildDailyCashCloseTextSummary,
  computeDailyCashCloseBreakdown,
  formatCOP,
  getBogotaDateKey,
  isDateKeyCoveredByRange
} from '../utils';

export default function DailyCashCloseSection({
  movements = [],
  orders = [],
  config = {},
  historyScope = null,
  historyLoading = false,
  onLoadDateRange = null,
  showToast
}) {
  const todayKey = getBogotaDateKey();
  const yesterdayKey = addDaysToDateKey(todayKey, -1);

  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [countedTransferInput, setCountedTransferInput] = useState('');
  const [countedDatafonoInput, setCountedDatafonoInput] = useState('');
  const [copied, setCopied] = useState(false);

  const isDateLoaded = useMemo(
    () => isDateKeyCoveredByRange(selectedDateKey, historyScope),
    [selectedDateKey, historyScope]
  );

  const report = useMemo(
    () =>
      computeDailyCashCloseBreakdown({
        movements,
        orders,
        dateKey: selectedDateKey
      }),
    [movements, orders, selectedDateKey]
  );

  const parsedCountedCash =
    countedCashInput.trim() !== '' && Number.isFinite(Number(countedCashInput))
      ? Math.round(Number(countedCashInput))
      : null;
  const parsedCountedTransfer =
    countedTransferInput.trim() !== '' && Number.isFinite(Number(countedTransferInput))
      ? Math.round(Number(countedTransferInput))
      : null;
  const parsedCountedDatafono =
    countedDatafonoInput.trim() !== '' && Number.isFinite(Number(countedDatafonoInput))
      ? Math.round(Number(countedDatafonoInput))
      : null;

  const cashDiff = parsedCountedCash !== null ? parsedCountedCash - report.neto.efectivo : null;
  const transferDiff =
    parsedCountedTransfer !== null ? parsedCountedTransfer - report.neto.transferencia : null;
  const datafonoDiff =
    parsedCountedDatafono !== null ? parsedCountedDatafono - report.neto.datafono : null;

  const handleCopySummary = async () => {
    const text = buildDailyCashCloseTextSummary(report, {
      nombreBodega: config?.nombreBodega || 'FERCO FARMA',
      countedCash: parsedCountedCash,
      countedTransfer: parsedCountedTransfer,
      countedDatafono: parsedCountedDatafono
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast?.('Resumen del arqueo copiado para WhatsApp');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast?.('No se pudo copiar al portapapeles', 'warning');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Seccion',
      'Responsable / Medio',
      'Rol',
      'Ingresos Efectivo',
      'Ingresos Transferencia',
      'Ingresos Datafono',
      'Total Ingresos',
      'Egresos Efectivo',
      'Egresos Transferencia',
      'Egresos Datafono',
      'Total Egresos',
      'Neto',
      'Pedidos / Entregas'
    ];
    const rows = [
      [
        'MEDIO_PAGO',
        'Efectivo',
        'Sistema',
        report.ingresos.efectivo,
        0,
        0,
        report.ingresos.efectivo,
        report.egresos.efectivo,
        0,
        0,
        report.egresos.efectivo,
        report.neto.efectivo,
        report.totalOrdersDay
      ],
      [
        'MEDIO_PAGO',
        'Transferencia',
        'Sistema',
        0,
        report.ingresos.transferencia,
        0,
        report.ingresos.transferencia,
        0,
        report.egresos.transferencia,
        0,
        report.egresos.transferencia,
        report.neto.transferencia,
        report.totalOrdersDay
      ],
      [
        'MEDIO_PAGO',
        'Datáfono',
        'Sistema',
        0,
        0,
        report.ingresos.datafono,
        report.ingresos.datafono,
        0,
        0,
        report.egresos.datafono,
        report.egresos.datafono,
        report.neto.datafono,
        report.totalOrdersDay
      ],
      ...report.byCourier.map((c) => [
        'DOMICILIARIO',
        c.nombre,
        'Domiciliario',
        c.efectivo,
        c.transferencia,
        c.datafono,
        c.totalRecaudado,
        0,
        0,
        0,
        0,
        c.totalRecaudado,
        c.entregasConfirmadas
      ]),
      ...report.byDispatcher.map((d) => [
        'DESPACHADOR_BODEGA',
        d.nombre,
        d.rol,
        d.ingresosEfectivo,
        d.ingresosTransferencia,
        d.ingresosDatafono,
        d.totalIngresos,
        d.egresosEfectivo,
        d.egresosTransferencia,
        d.egresosDatafono,
        d.totalEgresos,
        d.netoTotal,
        d.despachosRegistrados
      ])
    ];

    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Arqueo_Caja_${selectedDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast?.(`Arqueo del ${selectedDateKey} exportado en CSV`);
  };

  const renderDiffBadge = (diff) => {
    if (diff === null) return null;
    if (diff === 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" /> Cuadrado ($0)
        </span>
      );
    }
    return (
      <span
        className={`text-[11px] font-extrabold ${
          diff > 0 ? 'text-cyan-300' : 'text-rose-300'
        }`}
      >
        {diff > 0 ? `Sobrante +${formatCOP(diff)}` : `Faltante ${formatCOP(diff)}`}
      </span>
    );
  };

  return (
    <section className="bg-[#0f1229] border border-purple-500/25 rounded-2xl p-5 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Calculator className="w-5 h-5 text-orange-400" />
            Cierre y Arqueo de Caja Diario
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Discriminado por medio de pago (Efectivo, Transferencia, Datáfono) y separado por
            Domiciliario y Despachador / Bodega · {report.dateLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#161a38] border border-purple-500/25 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedDateKey(todayKey)}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${
                selectedDateKey === todayKey
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setSelectedDateKey(yesterdayKey)}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${
                selectedDateKey === yesterdayKey
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Ayer
            </button>
            <input
              type="date"
              value={selectedDateKey}
              max={todayKey}
              onChange={(e) => {
                if (e.target.value) setSelectedDateKey(e.target.value);
              }}
              className="px-2 py-1 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white text-xs font-semibold"
            />
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-200 text-xs font-bold transition"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? 'Copiado' : 'Copiar Cierre'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/35 text-purple-200 text-xs font-bold transition"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {!isDateLoaded && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            La fecha <strong>{selectedDateKey}</strong> está fuera del rango cargado actualmente
            ({historyScope?.label || 'semana en curso'}). Cárgalo bajo demanda para ver el arqueo completo.
          </span>
          {typeof onLoadDateRange === 'function' && (
            <button
              type="button"
              disabled={historyLoading}
              onClick={() => onLoadDateRange(selectedDateKey, selectedDateKey)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs disabled:opacity-50"
            >
              {historyLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              Cargar {selectedDateKey} desde Firestore
            </button>
          )}
        </div>
      )}

      {/* 1. Resumen por Medio de Pago + Cuadre físico */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-[#161a38] border border-emerald-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5">
              <Banknote className="w-4 h-4" /> EFECTIVO
            </span>
            <span className="text-[11px] font-bold text-slate-400">Neto esperado</span>
          </div>
          <p className="text-2xl font-black text-white">{formatCOP(report.neto.efectivo)}</p>
          <div className="text-[11px] text-slate-300 flex justify-between border-t border-emerald-500/15 pt-2">
            <span>Ingresos: +{formatCOP(report.ingresos.efectivo)}</span>
            <span className="text-rose-300">Egresos: -{formatCOP(report.egresos.efectivo)}</span>
          </div>
          <div className="pt-1 space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Conteo físico efectivo ($)
            </label>
            <input
              type="number"
              value={countedCashInput}
              onChange={(e) => setCountedCashInput(e.target.value)}
              placeholder="Ej: 450000"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0f1229] border border-emerald-500/30 text-white text-xs font-bold"
            />
            {renderDiffBadge(cashDiff)}
          </div>
        </div>

        <div className="bg-[#161a38] border border-cyan-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-cyan-300 flex items-center gap-1.5">
              <Landmark className="w-4 h-4" /> TRANSFERENCIA
            </span>
            <span className="text-[11px] font-bold text-slate-400">Neto bancos</span>
          </div>
          <p className="text-2xl font-black text-white">{formatCOP(report.neto.transferencia)}</p>
          <div className="text-[11px] text-slate-300 flex justify-between border-t border-cyan-500/15 pt-2">
            <span>Ingresos: +{formatCOP(report.ingresos.transferencia)}</span>
            <span className="text-rose-300">Egresos: -{formatCOP(report.egresos.transferencia)}</span>
          </div>
          <div className="pt-1 space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Verificado en bancos ($)
            </label>
            <input
              type="number"
              value={countedTransferInput}
              onChange={(e) => setCountedTransferInput(e.target.value)}
              placeholder="Opcional"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0f1229] border border-cyan-500/30 text-white text-xs font-bold"
            />
            {renderDiffBadge(transferDiff)}
          </div>
        </div>

        <div className="bg-[#161a38] border border-purple-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-purple-300 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4" /> DATÁFONO
            </span>
            <span className="text-[11px] font-bold text-slate-400">Neto POS</span>
          </div>
          <p className="text-2xl font-black text-white">{formatCOP(report.neto.datafono)}</p>
          <div className="text-[11px] text-slate-300 flex justify-between border-t border-purple-500/15 pt-2">
            <span>Ingresos: +{formatCOP(report.ingresos.datafono)}</span>
            <span className="text-rose-300">Egresos: -{formatCOP(report.egresos.datafono)}</span>
          </div>
          <div className="pt-1 space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Cierre datáfono ($)
            </label>
            <input
              type="number"
              value={countedDatafonoInput}
              onChange={(e) => setCountedDatafonoInput(e.target.value)}
              placeholder="Opcional"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0f1229] border border-purple-500/30 text-white text-xs font-bold"
            />
            {renderDiffBadge(datafonoDiff)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-orange-500/15 to-purple-600/15 border border-orange-400/35 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-orange-300">BALANCE TOTAL DEL DÍA</span>
            <span className="text-[11px] font-bold text-slate-300">
              {report.totalOrdersDay} pedidos
            </span>
          </div>
          <p className="text-2xl font-black text-white">{formatCOP(report.neto.total)}</p>
          <div className="space-y-1 text-[11px] border-t border-orange-400/20 pt-2">
            <div className="flex justify-between text-emerald-300 font-semibold">
              <span>Total recaudado:</span>
              <span>+{formatCOP(report.ingresos.total)}</span>
            </div>
            <div className="flex justify-between text-rose-300 font-semibold">
              <span>Total egresos / gastos:</span>
              <span>-{formatCOP(report.egresos.total)}</span>
            </div>
            <div className="flex justify-between text-amber-200">
              <span>Crédito otorgado (CxC):</span>
              <span>{formatCOP(report.creditoOtorgado)}</span>
            </div>
            {report.saldoAFavorAplicado > 0 && (
              <div className="flex justify-between text-cyan-200">
                <span>Saldo a favor aplicado:</span>
                <span>{formatCOP(report.saldoAFavorAplicado)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-400 pt-0.5">
              <span>Entregados / Pendientes:</span>
              <span>
                {report.deliveredOrdersDay} / {report.pendingOrdersDay}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Discriminado por Domiciliario y por Despachador / Bodega */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Domiciliarios */}
        <div className="bg-[#161a38]/80 border border-purple-500/25 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-purple-500/20 flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Truck className="w-4 h-4 text-orange-400" />
              Recaudo por Domiciliario
            </h4>
            <span className="text-[11px] font-bold text-emerald-300">
              Efectivo domis:{' '}
              {formatCOP(report.byCourier.reduce((sum, c) => sum + c.efectivo, 0))}
            </span>
          </div>

          {report.byCourier.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">
              No hay entregas o recaudos de domiciliarios registrados el {selectedDateKey}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0f1229] text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Domiciliario</th>
                    <th className="px-3 py-2.5 text-right text-emerald-300">Efectivo</th>
                    <th className="px-3 py-2.5 text-right text-cyan-300">Transf.</th>
                    <th className="px-3 py-2.5 text-right text-purple-300">Datáf.</th>
                    <th className="px-3 py-2.5 text-right text-white">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-500/15">
                  {report.byCourier.map((c) => (
                    <tr key={c.key} className="hover:bg-purple-500/5">
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-white">{c.nombre}</p>
                        <p className="text-[10px] text-slate-400">
                          {c.entregasConfirmadas} entregadas
                          {c.entregasPendientes > 0 ? ` · ${c.entregasPendientes} pend.` : ''}
                          {c.credito > 0 ? ` · Créd ${formatCOP(c.credito)}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-emerald-300">
                        {formatCOP(c.efectivo)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-cyan-300">
                        {formatCOP(c.transferencia)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-purple-300">
                        {formatCOP(c.datafono)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-black text-white">
                        {formatCOP(c.totalRecaudado)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Despachadores / Bodega */}
        <div className="bg-[#161a38]/80 border border-purple-500/25 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-purple-500/20 flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-cyan-400" />
              Caja por Despachador / Bodega
            </h4>
            <span className="text-[11px] font-bold text-cyan-300">
              Neto bodega:{' '}
              {formatCOP(report.byDispatcher.reduce((sum, d) => sum + d.netoTotal, 0))}
            </span>
          </div>

          {report.byDispatcher.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">
              No hay ingresos ni gastos en bodega registrados el {selectedDateKey}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0f1229] text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Operador</th>
                    <th className="px-3 py-2.5 text-right text-emerald-300">Efectivo</th>
                    <th className="px-3 py-2.5 text-right text-cyan-300">Transf. / Dat.</th>
                    <th className="px-3 py-2.5 text-right text-rose-300">Egresos</th>
                    <th className="px-3 py-2.5 text-right text-white">Neto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-500/15">
                  {report.byDispatcher.map((d) => (
                    <tr key={d.key} className="hover:bg-purple-500/5">
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-white">{d.nombre}</p>
                        <p className="text-[10px] text-slate-400">
                          {d.rol}
                          {d.despachosRegistrados > 0
                            ? ` · ${d.despachosRegistrados} despachos`
                            : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-emerald-300">
                        {formatCOP(d.netoEfectivo)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-cyan-300">
                        {formatCOP(d.ingresosTransferencia + d.ingresosDatafono)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-rose-300">
                        {d.totalEgresos > 0 ? `-${formatCOP(d.totalEgresos)}` : '$ 0'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-black text-white">
                        {formatCOP(d.netoTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
