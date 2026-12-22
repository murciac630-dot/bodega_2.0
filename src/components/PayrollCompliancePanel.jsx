import React, { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Clock,
  Power
} from 'lucide-react';
import {
  addDaysToDateKey,
  evaluateEmployeeScheduleVsActual,
  formatCOP,
  getScheduleWeekStart
} from '../utils';

const STATUS_BADGE = {
  CUMPLIDO: {
    label: 'Cumplido',
    className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
  },
  INCOMPLETO: {
    label: 'Incompleto',
    className: 'bg-amber-500/20 text-amber-300 border-amber-500/35'
  },
  INASISTENCIA: {
    label: 'Inasistencia',
    className: 'bg-rose-500/20 text-rose-300 border-rose-500/35'
  },
  SIN_MALLA: {
    label: 'Sin malla',
    className: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/35'
  },
  EN_CURSO: {
    label: 'En curso',
    className: 'bg-purple-500/20 text-purple-200 border-purple-500/35'
  },
  PROGRAMADO: {
    label: 'Programado',
    className: 'bg-slate-700/60 text-slate-300 border-slate-600'
  }
};

const formatBogotaTime = (isoOrMs) => {
  if (!isoOrMs) return '—';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(d);
};

export default function PayrollCompliancePanel({
  role = 'DOMICILIARIO',
  employees = [],
  schedules = [],
  shifts = [],
  fromDate = '',
  toDate = '',
  config = {},
  onQuickCloseShiftToSchedule,
  busy = false
}) {
  const [expandedIds, setExpandedIds] = useState({});

  const effectiveRange = useMemo(() => {
    const defaultStart = getScheduleWeekStart(new Date());
    const defaultEnd = addDaysToDateKey(defaultStart, 6);
    const hasFrom = /^\d{4}-\d{2}-\d{2}$/.test(fromDate);
    const hasTo = /^\d{4}-\d{2}-\d{2}$/.test(toDate);
    if (hasFrom && hasTo && fromDate <= toDate) {
      return { from: fromDate, to: toDate, isDefaultWeek: false };
    }
    if (hasFrom && !hasTo) {
      return { from: fromDate, to: addDaysToDateKey(fromDate, 6), isDefaultWeek: false };
    }
    if (!hasFrom && hasTo) {
      return { from: addDaysToDateKey(toDate, -6), to: toDate, isDefaultWeek: false };
    }
    return { from: defaultStart, to: defaultEnd, isDefaultWeek: true };
  }, [fromDate, toDate]);

  const audits = useMemo(() => {
    return (Array.isArray(employees) ? employees : [])
      .map((employee) =>
        evaluateEmployeeScheduleVsActual({
          employee,
          role,
          schedules,
          shifts,
          fromDate: effectiveRange.from,
          toDate: effectiveRange.to,
          config
        })
      )
      .filter(Boolean);
  }, [employees, role, schedules, shifts, effectiveRange, config]);

  const summaryTotals = useMemo(() => {
    let estimadoMalla = 0;
    let estimadoReal = 0;
    let inasistencias = 0;
    let incompletos = 0;
    for (const a of audits) {
      estimadoMalla += a.estimadoMallaTotal;
      estimadoReal += a.estimadoRealTotal;
      inasistencias += a.inasistenciasCount;
      incompletos += a.incompletosCount;
    }
    return {
      estimadoMalla,
      estimadoReal,
      diferencia: estimadoReal - estimadoMalla,
      inasistencias,
      incompletos
    };
  }, [audits]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isDispatcher = role === 'DESPACHADOR';

  return (
    <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-white flex items-center gap-2">
            <CalendarCheck2 className="w-4 h-4 text-orange-400 shrink-0" />
            Estimado Malla vs. Cumplimiento Real · {isDispatcher ? 'Despachadores' : 'Domiciliarios'}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Período analizado:{' '}
            <strong className="text-purple-200">
              {effectiveRange.from} → {effectiveRange.to}
            </strong>
            {effectiveRange.isDefaultWeek && ' (semana operativa actual)'} · Compara el pago
            estimado según Malla contra el inicio y fin real de cada turno.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/25">
            <span className="text-slate-400">Estimado Malla: </span>
            <strong className="text-purple-200 tabular-nums">
              {formatCOP(summaryTotals.estimadoMalla)}
            </strong>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-[#161a38] border border-orange-500/30">
            <span className="text-slate-400">Estimado Real: </span>
            <strong className="text-orange-300 tabular-nums">
              {formatCOP(summaryTotals.estimadoReal)}
            </strong>
          </div>
          <div
            className={`px-3 py-1.5 rounded-xl border ${
              summaryTotals.diferencia < 0
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                : summaryTotals.diferencia > 0
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                  : 'bg-slate-800/70 border-slate-700 text-slate-300'
            }`}
          >
            <span>Dif: </span>
            <strong className="tabular-nums">
              {summaryTotals.diferencia > 0 ? '+' : ''}
              {formatCOP(summaryTotals.diferencia)}
            </strong>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#161a38] text-slate-400 uppercase border-b border-purple-500/20">
            <tr>
              <th className="p-3">Colaborador</th>
              <th className="p-3 text-right">Estimado Malla</th>
              <th className="p-3 text-right">Estimado Real</th>
              <th className="p-3 text-right">Diferencia</th>
              <th className="p-3 text-center">Cumplimiento</th>
              <th className="p-3">Resumen Turnos</th>
              <th className="p-3 text-right">Detalle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/15">
            {audits.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-500">
                  No hay colaboradores registrados para evaluar en este período.
                </td>
              </tr>
            ) : (
              audits.map((audit) => {
                const isOpen = Boolean(expandedIds[audit.employee.id]);
                const canQuickClose =
                  Boolean(audit.activeShiftAudit?.shift) &&
                  Boolean(audit.activeShiftAudit?.windowEndMs) &&
                  typeof onQuickCloseShiftToSchedule === 'function';

                return (
                  <React.Fragment key={audit.employee.id}>
                    <tr className="hover:bg-[#161a38]/50">
                      <td className="p-3">
                        <span className="font-bold text-white block">
                          {audit.employee.nombre}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {audit.horasPagablesTotal.toFixed(1)} h pagables /{' '}
                          {audit.horasProgramadasTotal.toFixed(1)} h malla
                        </span>
                      </td>
                      <td className="p-3 text-right font-bold text-purple-200 tabular-nums">
                        {formatCOP(audit.estimadoMallaTotal)}
                      </td>
                      <td className="p-3 text-right font-black text-orange-300 tabular-nums">
                        {formatCOP(audit.estimadoRealTotal)}
                      </td>
                      <td
                        className={`p-3 text-right font-bold tabular-nums ${
                          audit.diferenciaTotal < 0
                            ? 'text-rose-300'
                            : audit.diferenciaTotal > 0
                              ? 'text-emerald-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {audit.diferenciaTotal > 0 ? '+' : ''}
                        {formatCOP(audit.diferenciaTotal)}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-black border ${
                            audit.porcentajeCumplimiento >= 95
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                              : audit.porcentajeCumplimiento >= 70
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                                : 'bg-rose-500/20 text-rose-300 border-rose-500/35'
                          }`}
                        >
                          {audit.porcentajeCumplimiento}%
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                            {audit.cumplidosCount} OK
                          </span>
                          {audit.incompletosCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                              {audit.incompletosCount} Inc.
                            </span>
                          )}
                          {audit.inasistenciasCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300">
                              {audit.inasistenciasCount} Faltas
                            </span>
                          )}
                          {audit.sinMallaCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-200">
                              {audit.sinMallaCount} S/Malla
                            </span>
                          )}
                          {audit.enCursoCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200">
                              {audit.enCursoCount} Activo
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {canQuickClose && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onQuickCloseShiftToSchedule(
                                  audit.activeShiftAudit.shift,
                                  audit.activeShiftAudit.windowEndMs,
                                  audit.activeShiftAudit.horarioProgramado
                                )
                              }
                              title={`Cerrar turno abierto automáticamente a las ${formatBogotaTime(audit.activeShiftAudit.windowEndMs)} según malla`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/40 text-[10px] font-bold text-emerald-200 transition disabled:opacity-40"
                            >
                              <Power className="w-3 h-3" /> Cerrar s/malla
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleExpand(audit.employee.id)}
                            disabled={audit.days.length === 0}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#161a38] hover:bg-[#1f254f] border border-purple-500/25 text-[11px] font-semibold text-purple-200 disabled:opacity-40 transition"
                          >
                            {isOpen ? (
                              <>
                                Ocultar <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                Días ({audit.days.length}) <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isOpen && audit.days.length > 0 && (
                      <tr className="bg-[#0b0e21]">
                        <td colSpan={7} className="p-3">
                          <div className="rounded-xl border border-purple-500/20 overflow-hidden">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-[#141836] text-slate-400 uppercase">
                                <tr>
                                  <th className="p-2">Fecha</th>
                                  <th className="p-2">Malla</th>
                                  <th className="p-2">Inicio → Fin Real</th>
                                  <th className="p-2">Estado</th>
                                  <th className="p-2 text-right">Malla $</th>
                                  <th className="p-2 text-right">Real $</th>
                                  <th className="p-2">Novedad</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-purple-500/10">
                                {audit.days.map((d, idx) => {
                                  const badge = STATUS_BADGE[d.estado] || STATUS_BADGE.SIN_MALLA;
                                  return (
                                    <tr key={`${d.dateKey}-${idx}`} className="text-slate-300">
                                      <td className="p-2 font-mono font-semibold text-white">
                                        {d.dateKey}
                                      </td>
                                      <td className="p-2 text-purple-200">
                                        {d.horarioProgramado || '—'}
                                      </td>
                                      <td className="p-2 font-mono">
                                        {d.shift ? (
                                          <span className="inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 text-slate-400" />
                                            {formatBogotaTime(d.shift.inicioAt)} →{' '}
                                            {d.shift.estado === 'ACTIVO'
                                              ? 'Activo'
                                              : formatBogotaTime(d.shift.finAt)}
                                          </span>
                                        ) : (
                                          <span className="text-slate-500">Sin marcación</span>
                                        )}
                                      </td>
                                      <td className="p-2">
                                        <span
                                          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${badge.className}`}
                                        >
                                          {badge.label}
                                        </span>
                                      </td>
                                      <td className="p-2 text-right tabular-nums">
                                        {formatCOP(d.estimadoMalla)}
                                      </td>
                                      <td className="p-2 text-right font-bold text-orange-300 tabular-nums">
                                        {formatCOP(d.estimadoReal)}
                                      </td>
                                      <td className="p-2 text-amber-300">
                                        {d.minutosTarde > 1 && `+${d.minutosTarde}m tarde `}
                                        {d.minutosSalidaAnticipada > 1 &&
                                          `-${d.minutosSalidaAnticipada}m salida antes`}
                                        {d.estado === 'INASISTENCIA' && 'No inició turno programado'}
                                        {d.estado === 'CUMPLIDO' && (
                                          <span className="text-emerald-300">A cabalidad</span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
