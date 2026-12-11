import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Save, Upload } from 'lucide-react';
import { writeBatch } from 'firebase/firestore';
import { db, getDocRef } from '../firebase';
import {
  WEEK_DAYS,
  addDaysToDateKey,
  formatFirestoreError,
  getBogotaWeekdayKey,
  getMondayOfWeek,
  parseScheduleImportRows
} from '../utils';
import { downloadSpreadsheet, parseSpreadsheetFile } from '../utils/spreadsheet';

const formatDayLabel = (dateKey) => {
  const [, month, day] = String(dateKey || '').split('-');
  return day && month ? `${day}/${month}` : dateKey;
};

export default function SchedulesView({
  staff,
  schedules,
  activeOperator,
  isAdmin,
  showToast
}) {
  const currentWeekStart = useMemo(() => getMondayOfWeek(), []);
  const todayWeekday = useMemo(() => getBogotaWeekdayKey(), []);
  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [draftRows, setDraftRows] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const operativeStaff = useMemo(
    () =>
      staff
        .filter(
          (m) =>
            m.activo !== false && (m.rol === 'Despachador' || m.rol === 'Domiciliario')
        )
        .sort((a, b) => (a.rol || '').localeCompare(b.rol || '') || (a.nombre || '').localeCompare(b.nombre || '')),
    [staff]
  );

  const weekSchedules = useMemo(
    () => schedules.filter((s) => s.weekStart === weekStart),
    [schedules, weekStart]
  );

  useEffect(() => {
    setDirty(false);
  }, [weekStart]);

  useEffect(() => {
    if (!isAdmin || dirty) return;
    const byUid = new Map(weekSchedules.map((s) => [s.uid, s]));
    const next = {};
    for (const member of operativeStaff) {
      const saved = byUid.get(member.uid);
      const dias = {};
      for (const day of WEEK_DAYS) {
        dias[day.key] = saved?.dias?.[day.key] ?? '';
      }
      next[member.uid] = {
        uid: member.uid,
        nombre: member.nombre,
        rol: member.rol,
        dias,
        notas: saved?.notas ?? ''
      };
    }
    setDraftRows(next);
  }, [isAdmin, dirty, weekSchedules, operativeStaff]);

  const weekEnd = addDaysToDateKey(weekStart, 6);

  const handleCellChange = (uid, field, value, isDay = true) => {
    setDirty(true);
    setDraftRows((prev) => {
      const current = prev[uid];
      if (!current) return prev;
      if (isDay) {
        return {
          ...prev,
          [uid]: {
            ...current,
            dias: { ...current.dias, [field]: value }
          }
        };
      }
      return {
        ...prev,
        [uid]: {
          ...current,
          [field]: value
        }
      };
    });
  };

  const handleDownloadTemplate = async (format) => {
    const headers = [
      'uid',
      'usuario',
      'rol',
      ...WEEK_DAYS.map((d) => d.key),
      'notas'
    ];
    const rows = operativeStaff.map((member) => {
      const row = draftRows[member.uid];
      return [
        member.uid,
        member.nombre,
        member.rol,
        ...WEEK_DAYS.map((d) => row?.dias?.[d.key] || '18:00 - 23:59'),
        row?.notas || ''
      ];
    });
    try {
      await downloadSpreadsheet({
        filename: `Malla_Turnos_${weekStart}`,
        sheetName: `Semana_${weekStart}`,
        headers,
        rows,
        format
      });
      showToast(`Plantilla de malla ${format.toUpperCase()} descargada`);
    } catch (err) {
      console.error(err);
      showToast('Error generando la plantilla de malla', 'error');
    }
  };

  const handleImportSchedule = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const rawRows = await parseSpreadsheetFile(file);
      if (rawRows.length === 0) {
        return showToast('El archivo no tiene filas con horarios', 'warning');
      }
      const { matched, unmatched } = parseScheduleImportRows(rawRows, operativeStaff);
      if (matched.length === 0) {
        return showToast('No se pudo asociar ningún usuario de la plantilla', 'warning');
      }
      setDraftRows((prev) => {
        const next = { ...prev };
        for (const row of matched) {
          next[row.uid] = row;
        }
        return next;
      });
      setDirty(true);
      if (unmatched.length > 0) {
        showToast(
          `Cargados ${matched.length} horarios (${unmatched.length} filas sin coincidencia). Revisa y pulsa Guardar.`,
          'warning'
        );
      } else {
        showToast(`Cargados ${matched.length} horarios. Pulsa "Guardar Malla" para publicar.`);
      }
    } catch (err) {
      console.error(err);
      showToast('No se pudo leer el archivo (.xlsx o .csv)', 'error');
    }
  };

  const handleSaveSchedules = async () => {
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      for (const row of Object.values(draftRows)) {
        const docId = `${weekStart}_${row.uid}`;
        batch.set(
          getDocRef('schedules', docId),
          {
            weekStart,
            weekEnd,
            uid: row.uid,
            nombre: row.nombre,
            rol: row.rol,
            dias: row.dias,
            notas: row.notas || '',
            updatedAt: nowIso,
            updatedBy: activeOperator.nombre
          },
          { merge: true }
        );
      }
      await batch.commit();
      setDirty(false);
      showToast(`Malla de turnos de la semana ${formatDayLabel(weekStart)} publicada`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible guardar la malla de turnos'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const mySchedule = useMemo(
    () => weekSchedules.find((s) => s.uid === activeOperator.id) || null,
    [weekSchedules, activeOperator.id]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-orange-400" />
            {isAdmin ? 'Malla de Turnos Semanal' : 'Mi Horario Semanal'}
          </h2>
          <p className="text-sm text-slate-400">
            Semana del <strong className="text-white">{formatDayLabel(weekStart)}</strong> al{' '}
            <strong className="text-white">{formatDayLabel(weekEnd)}</strong>
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold w-fit">
          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, -7))}
            className="p-2 rounded-lg text-slate-300 hover:bg-[#161a38]"
            title="Semana anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(currentWeekStart)}
            className={`px-3 py-1.5 rounded-lg ${
              weekStart === currentWeekStart ? 'bg-purple-600 text-white' : 'text-slate-300'
            }`}
          >
            Semana actual
          </button>
          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, 7))}
            className="p-2 rounded-lg text-slate-300 hover:bg-[#161a38]"
            title="Semana siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isAdmin ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20">
            <button
              type="button"
              onClick={() => handleDownloadTemplate('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla CSV
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-orange-500/35 text-orange-200 text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Cargar Archivo (.xlsx / .csv)
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportSchedule}
                className="hidden"
              />
            </label>
            <button
              type="button"
              disabled={saving || Object.keys(draftRows).length === 0}
              onClick={handleSaveSchedules}
              className="sm:ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white text-xs font-bold"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : dirty ? 'Guardar Malla (Cambios pendientes)' : 'Guardar Malla'}
            </button>
          </div>

          <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#161a38] text-slate-300 uppercase border-b border-purple-500/20">
                <tr>
                  <th className="p-3 min-w-[150px]">Colaborador</th>
                  {WEEK_DAYS.map((d, idx) => (
                    <th key={d.key} className="p-3 min-w-[115px]">
                      <span className="block">{d.short}</span>
                      <span className="text-[10px] text-slate-400 font-normal">
                        {formatDayLabel(addDaysToDateKey(weekStart, idx))}
                      </span>
                    </th>
                  ))}
                  <th className="p-3 min-w-[150px]">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/10">
                {operativeStaff.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-500">
                      No hay despachadores ni domiciliarios activos.
                    </td>
                  </tr>
                ) : (
                  operativeStaff.map((member) => {
                    const row = draftRows[member.uid] || { dias: {}, notas: '' };
                    return (
                      <tr key={member.uid} className="hover:bg-[#161a38]/40">
                        <td className="p-3">
                          <p className="font-bold text-white">{member.nombre}</p>
                          <p className="text-[10px] text-orange-300 uppercase">{member.rol}</p>
                        </td>
                        {WEEK_DAYS.map((d) => (
                          <td key={d.key} className="p-2">
                            <input
                              type="text"
                              value={row.dias?.[d.key] ?? ''}
                              onChange={(e) => handleCellChange(member.uid, d.key, e.target.value, true)}
                              placeholder="Ej: 18:00-23:59"
                              className="w-full px-2 py-1.5 bg-[#161a38] border border-purple-500/20 rounded-lg text-xs text-white placeholder-slate-600"
                            />
                          </td>
                        ))}
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.notas ?? ''}
                            onChange={(e) => handleCellChange(member.uid, 'notas', e.target.value, false)}
                            placeholder="Observación"
                            className="w-full px-2 py-1.5 bg-[#161a38] border border-purple-500/20 rounded-lg text-xs text-white placeholder-slate-600"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {weekStart === currentWeekStart && (
            <div className="bg-gradient-to-r from-purple-700/80 to-orange-600/80 border border-orange-400/40 rounded-2xl p-4 text-white">
              <p className="text-xs uppercase font-bold text-orange-100">
                Tu turno asignado para hoy ({WEEK_DAYS.find((d) => d.key === todayWeekday)?.label})
              </p>
              <p className="text-2xl font-black mt-1">
                {mySchedule?.dias?.[todayWeekday] || 'Sin turno asignado'}
              </p>
            </div>
          )}

          {!mySchedule ? (
            <div className="bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-400">
              El administrador aún no ha publicado tu malla de turnos para esta semana.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {WEEK_DAYS.map((d, idx) => {
                  const isToday = weekStart === currentWeekStart && d.key === todayWeekday;
                  const shiftText = mySchedule.dias?.[d.key] || '';
                  return (
                    <div
                      key={d.key}
                      className={`p-4 rounded-2xl border ${
                        isToday
                          ? 'bg-[#161a38] border-orange-400/60'
                          : 'bg-[#0f1229] border-purple-500/20'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-sm">{d.label}</span>
                        <span className="text-xs text-purple-300 font-mono">
                          {formatDayLabel(addDaysToDateKey(weekStart, idx))}
                        </span>
                      </div>
                      <p
                        className={`mt-2 text-base font-extrabold ${
                          shiftText ? 'text-orange-300' : 'text-slate-500'
                        }`}
                      >
                        {shiftText || 'Libre / Sin asignar'}
                      </p>
                    </div>
                  );
                })}
              </div>
              {mySchedule.notas && (
                <div className="bg-[#0f1229] border border-purple-500/25 rounded-2xl p-4 text-xs text-slate-200">
                  <strong className="text-purple-300">Notas del administrador:</strong> {mySchedule.notas}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
