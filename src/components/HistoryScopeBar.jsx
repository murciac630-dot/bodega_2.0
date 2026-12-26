import React, { useState } from 'react';
import { CalendarDays, ChevronLeft, Database, History, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { getBogotaDateKey, getPreviousMondayWeekRange } from '../utils';

export default function HistoryScopeBar({
  historyScope,
  historyLoading = false,
  isAdmin = false,
  ordersCount = 0,
  movementsCount = 0,
  onLoadPreviousWeek,
  onLoadCustomRange,
  onLoadAllHistory,
  onResetToCurrentWeek
}) {
  const [rangePickerOpen, setRangePickerOpen] = useState(false);
  const [fromDate, setFromDate] = useState(() => {
    const prev = getPreviousMondayWeekRange(historyScope?.startDateKey);
    return prev.startDateKey;
  });
  const [toDate, setToDate] = useState(() => getBogotaDateKey());

  const isExpanded = historyScope?.mode !== 'WEEK';

  const handleApplyRange = (event) => {
    event.preventDefault();
    if (!fromDate || !toDate) return;
    onLoadCustomRange?.(fromDate, toDate);
    setRangePickerOpen(false);
  };

  return (
    <div className="mb-4 rounded-2xl border border-purple-500/25 bg-[#0f1229]/90 px-3.5 py-2.5 space-y-2.5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-bold ${
              historyScope?.mode === 'ALL'
                ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                : isExpanded
                  ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                  : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5 shrink-0" />
            {historyScope?.mode === 'ALL'
              ? 'Historial completo acumulado'
              : historyScope?.mode === 'WEEK'
                ? `Semana en curso: ${historyScope.label}`
                : `Rango consultado: ${historyScope?.label || ''}`}
          </span>
          <span className="text-[11px] text-slate-400">
            {historyScope?.mode === 'WEEK'
              ? `Carga optimizada desde el lunes (${ordersCount} pedidos${isAdmin ? ` · ${movementsCount} mov.` : ''})`
              : `${ordersCount} pedidos${isAdmin ? ` · ${movementsCount} mov.` : ''} cargados`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={historyLoading}
            onClick={onLoadPreviousWeek}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#161a38] hover:bg-purple-600/25 border border-purple-500/30 text-purple-100 text-[11px] font-bold disabled:opacity-50 transition"
          >
            {historyLoading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5" />
            )}
            Semana anterior
          </button>

          <button
            type="button"
            disabled={historyLoading}
            onClick={() => setRangePickerOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold disabled:opacity-50 transition ${
              rangePickerOpen
                ? 'bg-cyan-600/30 border-cyan-400/50 text-cyan-100'
                : 'bg-[#161a38] hover:bg-cyan-500/20 border-cyan-500/30 text-cyan-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Consultar fechas
          </button>

          {isAdmin && historyScope?.mode !== 'ALL' && (
            <button
              type="button"
              disabled={historyLoading}
              onClick={onLoadAllHistory}
              title="Carga todo el historial acumulado para ver saldos históricos completos de bolsas financieras"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 text-indigo-200 text-[11px] font-bold disabled:opacity-50 transition"
            >
              <Database className="w-3.5 h-3.5" />
              Acumulado total
            </button>
          )}

          {isExpanded && (
            <button
              type="button"
              disabled={historyLoading}
              onClick={onResetToCurrentWeek}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold disabled:opacity-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Solo semana actual
            </button>
          )}
        </div>
      </div>

      {rangePickerOpen && (
        <form
          onSubmit={handleApplyRange}
          className="pt-2.5 border-t border-purple-500/20 flex flex-wrap items-end gap-2.5 text-xs"
        >
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Desde
            </label>
            <input
              type="date"
              value={fromDate}
              max={getBogotaDateKey()}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/30 text-white text-xs"
              required
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Hasta
            </label>
            <input
              type="date"
              value={toDate}
              max={getBogotaDateKey()}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/30 text-white text-xs"
              required
            />
          </div>
          <button
            type="submit"
            disabled={historyLoading || !fromDate || !toDate}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs transition"
          >
            <Search className="w-3.5 h-3.5" />
            {historyLoading ? 'Consultando...' : 'Cargar rango'}
          </button>
          <button
            type="button"
            onClick={() => setRangePickerOpen(false)}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs"
          >
            Cancelar
          </button>
        </form>
      )}
    </div>
  );
}
