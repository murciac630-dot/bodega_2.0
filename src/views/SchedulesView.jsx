import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  UserPlus,
  X
} from 'lucide-react';
import { deleteDoc, writeBatch } from 'firebase/firestore';
import { ConfirmModal } from '../components/ui';
import { db, getDocRef } from '../firebase';
import {
  WEEK_DAYS,
  addDaysToDateKey,
  formatFirestoreError,
  formatScheduleHeaderDate,
  formatScheduleWeekBanner,
  formatScheduleWeekOptionLabel,
  getBogotaWeekdayKey,
  getScheduleWeekStart,
  isRestOrEmptyScheduleValue,
  parseMultiWeekScheduleMatrix,
  staffHasRole
} from '../utils';
import {
  downloadMultiWeekScheduleSpreadsheet,
  parseSpreadsheetMatrix
} from '../utils/spreadsheet';
import { logSystemActivity } from '../utils/activityLog';

const buildEmptyRowForMember = (member) => {
  const dias = {};
  for (const day of WEEK_DAYS) {
    dias[day.key] = '';
  }
  return {
    uid: member.uid,
    nombre: member.nombre,
    rol: member.rol,
    dias,
    notas: ''
  };
};

const buildWeekRowsFromSaved = (operativeStaff, savedWeekSchedules = [], excludedSet = null) => {
  const byUid = new Map(savedWeekSchedules.map((s) => [s.uid, s]));
  const hasSavedDocs = savedWeekSchedules.length > 0;
  const rows = {};

  if (hasSavedDocs) {
    const staffByUid = new Map(operativeStaff.map((m) => [m.uid, m]));
    for (const saved of savedWeekSchedules) {
      if (!saved?.uid) continue;
      if (excludedSet?.has(saved.uid)) continue;
      const member = staffByUid.get(saved.uid);
      const dias = {};
      for (const day of WEEK_DAYS) {
        dias[day.key] = saved?.dias?.[day.key] ?? '';
      }
      rows[saved.uid] = {
        uid: saved.uid,
        nombre: member?.nombre || saved.nombre || 'Colaborador',
        rol: member?.rol || saved.rol || '',
        dias,
        notas: saved?.notas ?? ''
      };
    }
    return rows;
  }

  for (const member of operativeStaff) {
    if (excludedSet?.has(member.uid)) continue;
    const saved = byUid.get(member.uid);
    const dias = {};
    for (const day of WEEK_DAYS) {
      dias[day.key] = saved?.dias?.[day.key] ?? '';
    }
    rows[member.uid] = {
      uid: member.uid,
      nombre: member.nombre,
      rol: member.rol,
      dias,
      notas: saved?.notas ?? ''
    };
  }
  return rows;
};

const computeHasHolidayShift = (rowsMap = {}) =>
  Object.values(rowsMap).some(
    (entry) =>
      !isRestOrEmptyScheduleValue(entry?.dias?.lunes) ||
      !isRestOrEmptyScheduleValue(entry?.dias?.martes)
  );

export default function SchedulesView({
  staff,
  schedules,
  activeOperator,
  isAdmin,
  config,
  showToast
}) {
  const currentWeekStart = useMemo(() => getScheduleWeekStart(), []);
  const todayWeekday = useMemo(() => getBogotaWeekdayKey(), []);
  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [templateWeeksCount, setTemplateWeeksCount] = useState(2);
  // pendingWeeksMap stores unsaved edits or imported multi-week drafts keyed by weekStart
  const [pendingWeeksMap, setPendingWeeksMap] = useState({});
  // Tracks collaborators explicitly removed from an unsaved/emptied week during this session
  const [excludedUidsByWeek, setExcludedUidsByWeek] = useState({});
  const [filterCollaboratorUid, setFilterCollaboratorUid] = useState('ALL');
  const [filterDayKey, setFilterDayKey] = useState('ALL');
  const [onlyAssignedForDay, setOnlyAssignedForDay] = useState(false);
  const [addMemberUid, setAddMemberUid] = useState('');
  const [confirmRemoveMember, setConfirmRemoveMember] = useState(null);
  const [removingMember, setRemovingMember] = useState(false);
  const [saving, setSaving] = useState(false);

  const operativeStaff = useMemo(
    () =>
      staff
        .filter(
          (m) =>
            m.activo !== false &&
            (staffHasRole(m, 'Despachador') || staffHasRole(m, 'Domiciliario'))
        )
        .sort(
          (a, b) =>
            (a.rol || '').localeCompare(b.rol || '') ||
            (a.nombre || '').localeCompare(b.nombre || '')
        ),
    [staff]
  );

  // Group persisted Firestore schedules by weekStart
  const schedulesByWeek = useMemo(() => {
    const map = new Map();
    for (const s of schedules) {
      if (!s?.weekStart) continue;
      if (!isAdmin && s.uid !== activeOperator.id) continue;
      if (!map.has(s.weekStart)) map.set(s.weekStart, []);
      map.get(s.weekStart).push(s);
    }
    return map;
  }, [schedules, isAdmin, activeOperator.id]);

  // All selectable weeks: persisted weeks + pending draft weeks + current week + active selection
  const availableWeeks = useMemo(() => {
    const set = new Set([currentWeekStart, weekStart]);
    for (const key of schedulesByWeek.keys()) set.add(key);
    if (isAdmin) {
      for (const key of Object.keys(pendingWeeksMap)) set.add(key);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [currentWeekStart, weekStart, schedulesByWeek, pendingWeeksMap, isAdmin]);

  const programmedWeekCount = useMemo(() => {
    const set = new Set();
    for (const key of schedulesByWeek.keys()) set.add(key);
    if (isAdmin) {
      for (const key of Object.keys(pendingWeeksMap)) set.add(key);
    }
    return set.size;
  }, [schedulesByWeek, pendingWeeksMap, isAdmin]);

  const savedWeekSchedules = useMemo(
    () => schedulesByWeek.get(weekStart) || [],
    [schedulesByWeek, weekStart]
  );

  const currentExcludedSet = useMemo(
    () => new Set(excludedUidsByWeek[weekStart] || []),
    [excludedUidsByWeek, weekStart]
  );

  const currentDraft = pendingWeeksMap[weekStart] || null;

  const activeRows = useMemo(() => {
    if (!isAdmin) return {};
    if (currentDraft) return currentDraft.rows;
    return buildWeekRowsFromSaved(operativeStaff, savedWeekSchedules, currentExcludedSet);
  }, [isAdmin, currentDraft, operativeStaff, savedWeekSchedules, currentExcludedSet]);

  const activeMembersInWeek = useMemo(() => {
    const entries = Object.values(activeRows || {});
    return entries.sort(
      (a, b) =>
        (a.rol || '').localeCompare(b.rol || '') ||
        (a.nombre || '').localeCompare(b.nombre || '')
    );
  }, [activeRows]);

  const missingOperativeMembers = useMemo(() => {
    const presentUids = new Set(Object.keys(activeRows || {}));
    return operativeStaff.filter((member) => !presentUids.has(member.uid));
  }, [operativeStaff, activeRows]);

  const visibleDays = useMemo(() => {
    if (filterDayKey === 'ALL') return WEEK_DAYS.map((d, idx) => ({ ...d, dayIndex: idx }));
    const idx = WEEK_DAYS.findIndex((d) => d.key === filterDayKey);
    if (idx === -1) return WEEK_DAYS.map((d, i) => ({ ...d, dayIndex: i }));
    return [{ ...WEEK_DAYS[idx], dayIndex: idx }];
  }, [filterDayKey]);

  const effectiveFilterCollaboratorUid = useMemo(() => {
    if (filterCollaboratorUid === 'ALL') return 'ALL';
    return activeMembersInWeek.some((m) => m.uid === filterCollaboratorUid)
      ? filterCollaboratorUid
      : 'ALL';
  }, [filterCollaboratorUid, activeMembersInWeek]);

  const filteredMembersInWeek = useMemo(() => {
    return activeMembersInWeek.filter((row) => {
      if (effectiveFilterCollaboratorUid !== 'ALL' && row.uid !== effectiveFilterCollaboratorUid) {
        return false;
      }
      if (filterDayKey !== 'ALL' && onlyAssignedForDay) {
        const dayVal = row.dias?.[filterDayKey] ?? '';
        if (isRestOrEmptyScheduleValue(dayVal)) return false;
      }
      return true;
    });
  }, [activeMembersInWeek, effectiveFilterCollaboratorUid, filterDayKey, onlyAssignedForDay]);

  const hasActiveFilters =
    effectiveFilterCollaboratorUid !== 'ALL' || filterDayKey !== 'ALL' || onlyAssignedForDay;

  const mySchedule = useMemo(
    () => savedWeekSchedules.find((s) => s.uid === activeOperator.id) || null,
    [savedWeekSchedules, activeOperator.id]
  );

  const effectiveHolidayWeek = useMemo(() => {
    if (isAdmin) {
      if (currentDraft) return Boolean(currentDraft.incluyeLunesFestivo);
      return (
        savedWeekSchedules.some((s) => s.incluyeLunesFestivo) ||
        computeHasHolidayShift(activeRows)
      );
    }
    if (!mySchedule) return false;
    return Boolean(
      mySchedule.incluyeLunesFestivo ||
        !isRestOrEmptyScheduleValue(mySchedule.dias?.lunes) ||
        !isRestOrEmptyScheduleValue(mySchedule.dias?.martes)
    );
  }, [isAdmin, currentDraft, savedWeekSchedules, activeRows, mySchedule]);

  const weekEnd = addDaysToDateKey(weekStart, 6);
  const pendingWeekKeys = Object.keys(pendingWeeksMap).sort((a, b) => a.localeCompare(b));
  const hasPendingChanges = pendingWeekKeys.length > 0;

  const updateCurrentWeekDraft = (updater) => {
    setPendingWeeksMap((prev) => {
      const baseRows = buildWeekRowsFromSaved(
        operativeStaff,
        savedWeekSchedules,
        currentExcludedSet
      );
      const base = prev[weekStart] || {
        weekStart,
        weekEnd: addDaysToDateKey(weekStart, 6),
        incluyeLunesFestivo:
          savedWeekSchedules.some((s) => s.incluyeLunesFestivo) ||
          computeHasHolidayShift(baseRows),
        rows: baseRows
      };
      const updated = updater(base);
      return { ...prev, [weekStart]: updated };
    });
  };

  const handleCellChange = (uid, field, value, isDay = true) => {
    updateCurrentWeekDraft((draft) => {
      const member = operativeStaff.find((m) => m.uid === uid);
      const currentRow = draft.rows[uid] || {
        uid,
        nombre: member?.nombre || '',
        rol: member?.rol || '',
        dias: {},
        notas: ''
      };
      const nextRow = isDay
        ? { ...currentRow, dias: { ...currentRow.dias, [field]: value } }
        : { ...currentRow, [field]: value };
      const nextRows = { ...draft.rows, [uid]: nextRow };
      return {
        ...draft,
        rows: nextRows,
        incluyeLunesFestivo: draft.incluyeLunesFestivo || computeHasHolidayShift(nextRows)
      };
    });
  };

  const handleToggleHolidayWeek = (checked) => {
    updateCurrentWeekDraft((draft) => {
      const nextRows = { ...draft.rows };
      if (!checked) {
        for (const uid of Object.keys(nextRows)) {
          nextRows[uid] = {
            ...nextRows[uid],
            dias: {
              ...nextRows[uid].dias,
              lunes: 'DAY OFF',
              martes: 'DAY OFF'
            }
          };
        }
      }
      return {
        ...draft,
        incluyeLunesFestivo: checked,
        rows: nextRows
      };
    });
  };

  const handleAddMemberToWeek = () => {
    if (!addMemberUid) return;
    const member = operativeStaff.find((m) => m.uid === addMemberUid);
    if (!member) return;

    setExcludedUidsByWeek((prev) => {
      const list = (prev[weekStart] || []).filter((id) => id !== member.uid);
      return { ...prev, [weekStart]: list };
    });

    updateCurrentWeekDraft((draft) => {
      if (draft.rows[member.uid]) return draft;
      return {
        ...draft,
        rows: {
          ...draft.rows,
          [member.uid]: buildEmptyRowForMember(member)
        }
      };
    });

    setAddMemberUid('');
    showToast(`${member.nombre} agregado a la malla de esta semana. Recuerda guardar los cambios.`);
  };

  const handleConfirmRemoveCollaborator = async () => {
    if (!confirmRemoveMember) return;
    const target = confirmRemoveMember;
    const savedDoc = savedWeekSchedules.find((s) => s.uid === target.uid);

    setRemovingMember(true);
    try {
      if (savedDoc) {
        await deleteDoc(getDocRef('schedules', savedDoc.id || `${weekStart}_${target.uid}`));
        logSystemActivity({
          operator: activeOperator,
          accion: 'MALLA_COLABORADOR_ELIMINADO',
          categoria: 'HORARIOS',
          descripcion: `Colaborador ${target.nombre} eliminado de la malla de turnos (semana ${weekStart})`,
          referenciaId: `${weekStart}_${target.uid}`,
          config
        });
      }

      setExcludedUidsByWeek((prev) => {
        const set = new Set(prev[weekStart] || []);
        set.add(target.uid);
        return { ...prev, [weekStart]: Array.from(set) };
      });

      setPendingWeeksMap((prev) => {
        if (!prev[weekStart]) return prev;
        const nextRows = { ...(prev[weekStart].rows || {}) };
        delete nextRows[target.uid];
        return {
          ...prev,
          [weekStart]: {
            ...prev[weekStart],
            rows: nextRows
          }
        };
      });

      if (filterCollaboratorUid === target.uid) {
        setFilterCollaboratorUid('ALL');
      }

      setConfirmRemoveMember(null);
      showToast(
        savedDoc
          ? `${target.nombre} fue eliminado de la malla de esta semana`
          : `${target.nombre} fue quitado de esta semana`
      );
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible eliminar al colaborador de la malla'),
        'error'
      );
    } finally {
      setRemovingMember(false);
    }
  };

  const handleDownloadTemplate = async (format) => {
    const count = Math.max(1, Math.min(8, Number(templateWeeksCount) || 1));
    const weekBlocks = [];

    for (let i = 0; i < count; i += 1) {
      const blockWeekStart = addDaysToDateKey(weekStart, i * 7);
      const pendingBlock = pendingWeeksMap[blockWeekStart];
      const savedBlock = schedulesByWeek.get(blockWeekStart) || [];
      const excludedBlock = new Set(excludedUidsByWeek[blockWeekStart] || []);
      const blockRowsMap = pendingBlock
        ? pendingBlock.rows
        : buildWeekRowsFromSaved(operativeStaff, savedBlock, excludedBlock);
      const blockMembers = Object.values(blockRowsMap).sort(
        (a, b) =>
          (a.rol || '').localeCompare(b.rol || '') ||
          (a.nombre || '').localeCompare(b.nombre || '')
      );

      const headers = [
        'UID',
        'Usuario',
        'Rol',
        ...WEEK_DAYS.map(
          (d, idx) => `${d.label}\n${formatScheduleHeaderDate(addDaysToDateKey(blockWeekStart, idx))}`
        ),
        'Notas'
      ];

      const rows = blockMembers.map((row) => [
        row.uid,
        row.nombre,
        row.rol,
        ...WEEK_DAYS.map((d) => {
          const existing = String(row?.dias?.[d.key] ?? '').trim();
          if (existing) return existing;
          return d.extendedOnly ? 'DAY OFF' : '—';
        }),
        row?.notas || ''
      ]);

      weekBlocks.push({
        bannerTitle: formatScheduleWeekBanner(i + 1, blockWeekStart),
        headers,
        rows
      });
    }

    try {
      const suffix = count > 1 ? `${count}_Semanas` : '1_Semana';
      await downloadMultiWeekScheduleSpreadsheet({
        filename: `Malla_Turnos_${weekStart}_${suffix}`,
        sheetName: 'Malla_Turnos',
        weekBlocks,
        format
      });
      showToast(
        `Plantilla ${format.toUpperCase()} generada (${count} ${count === 1 ? 'semana' : 'semanas'})`
      );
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
      const matrix = await parseSpreadsheetMatrix(file);
      if (matrix.length === 0) {
        return showToast('El archivo no tiene filas con horarios', 'warning');
      }

      const { weeks, totalMatched, totalUnmatched } = parseMultiWeekScheduleMatrix(
        matrix,
        operativeStaff,
        weekStart
      );

      if (weeks.length === 0 || totalMatched === 0) {
        return showToast(
          'No se detectaron semanas ni usuarios válidos en la plantilla',
          'warning'
        );
      }

      setPendingWeeksMap((prev) => {
        const next = { ...prev };
        for (const importedWeek of weeks) {
          const baseRows = buildWeekRowsFromSaved(
            operativeStaff,
            schedulesByWeek.get(importedWeek.weekStart) || []
          );
          for (const row of importedWeek.matched) {
            baseRows[row.uid] = row;
          }
          next[importedWeek.weekStart] = {
            weekStart: importedWeek.weekStart,
            weekEnd: importedWeek.weekEnd,
            incluyeLunesFestivo: importedWeek.incluyeLunesFestivo,
            rows: baseRows
          };
        }
        return next;
      });

      // Jump to the first imported week so the user inspects one week at a time
      setWeekStart(weeks[0].weekStart);

      const weeksLabel =
        weeks.length === 1
          ? `1 semana (${formatScheduleWeekOptionLabel(weeks[0].weekStart)})`
          : `${weeks.length} semanas (${formatScheduleWeekOptionLabel(weeks[0].weekStart)} en adelante)`;

      if (totalUnmatched > 0) {
        showToast(
          `Cargadas ${weeksLabel} · ${totalMatched} registros (${totalUnmatched} sin coincidencia). Revisa con el selector de semana y pulsa Guardar.`,
          'warning'
        );
      } else {
        showToast(
          `Cargadas ${weeksLabel} · ${totalMatched} horarios listos. Usa el selector de semana para revisar y pulsa "Guardar Malla".`
        );
      }
    } catch (err) {
      console.error(err);
      showToast('No se pudo leer el archivo (.xlsx o .csv)', 'error');
    }
  };

  const handleSaveSchedules = async () => {
    const weeksToSave = hasPendingChanges
      ? pendingWeekKeys.map((key) => pendingWeeksMap[key])
      : [
          {
            weekStart,
            weekEnd,
            incluyeLunesFestivo: effectiveHolidayWeek,
            rows: activeRows
          }
        ];

    if (weeksToSave.length === 0) return;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const operations = [];

      const existingByDocId = new Map();
      for (const sch of schedules) {
        if (!sch) continue;
        const key = sch.id || (sch.weekStart && sch.uid ? `${sch.weekStart}_${sch.uid}` : '');
        if (key) existingByDocId.set(key, sch);
      }

      let skippedUnchanged = 0;

      for (const weekDraft of weeksToSave) {
        const weekEndKey = addDaysToDateKey(weekDraft.weekStart, 6);
        for (const row of Object.values(weekDraft.rows || {})) {
          const cleanDias = {};
          for (const d of WEEK_DAYS) {
            cleanDias[d.key] = String(row.dias?.[d.key] ?? '').trim();
          }
          const holidayFlag =
            Boolean(weekDraft.incluyeLunesFestivo) ||
            !isRestOrEmptyScheduleValue(cleanDias.lunes) ||
            !isRestOrEmptyScheduleValue(cleanDias.martes);
          const cleanNotas = String(row.notas || '').trim().slice(0, 500);
          const docId = `${weekDraft.weekStart}_${row.uid}`;
          const existing = existingByDocId.get(docId);

          if (existing) {
            const sameDias = WEEK_DAYS.every(
              (d) => String(existing.dias?.[d.key] ?? '').trim() === cleanDias[d.key]
            );
            const sameRow =
              sameDias &&
              Boolean(existing.incluyeLunesFestivo) === holidayFlag &&
              String(existing.notas || '').trim() === cleanNotas &&
              String(existing.nombre || '') === String(row.nombre || '') &&
              String(existing.rol || '') === String(row.rol || '');
            if (sameRow) {
              skippedUnchanged += 1;
              continue;
            }
          }

          operations.push({
            docId,
            payload: {
              weekStart: weekDraft.weekStart,
              weekEnd: weekEndKey,
              incluyeLunesFestivo: holidayFlag,
              uid: row.uid,
              nombre: row.nombre,
              rol: row.rol,
              dias: cleanDias,
              notas: cleanNotas,
              updatedAt: nowIso,
              updatedBy: activeOperator.nombre
            }
          });
        }
      }

      if (operations.length === 0) {
        setPendingWeeksMap({});
        showToast(
          skippedUnchanged > 0
            ? 'No hubo cambios nuevos en la malla (0 escrituras en Firestore)'
            : 'No hay colaboradores en esta semana para guardar',
          'warning'
        );
        setSaving(false);
        return;
      }

      // Commit in chunks under Firestore's 500-operation batch limit
      const CHUNK_SIZE = 400;
      for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
        const chunk = operations.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const op of chunk) {
          batch.set(getDocRef('schedules', op.docId), op.payload, { merge: true });
        }
        await batch.commit();
      }

      logSystemActivity({
        operator: activeOperator,
        accion: 'MALLA_TURNOS_ACTUALIZADA',
        categoria: 'HORARIOS',
        descripcion:
          weeksToSave.length === 1
            ? `Malla de turnos actualizada (semana ${weeksToSave[0].weekStart}, ${operations.length} registros modificados)`
            : `Malla de turnos actualizada (${weeksToSave.length} semanas desde ${weeksToSave[0].weekStart}, ${operations.length} registros modificados)`,
        referenciaId: weeksToSave[0].weekStart,
        config,
        fecha: nowIso
      });

      setPendingWeeksMap({});
      showToast(
        weeksToSave.length === 1
          ? `Malla de turnos (${formatScheduleWeekOptionLabel(weeksToSave[0].weekStart)}) publicada (${operations.length} ${operations.length === 1 ? 'cambio' : 'cambios'})`
          : `${weeksToSave.length} semanas de turnos publicadas (${operations.length} cambios)`
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible guardar la malla de turnos'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardDrafts = () => {
    setPendingWeeksMap({});
    setExcludedUidsByWeek({});
    showToast('Cambios sin guardar descartados', 'info');
  };

  const clearTableFilters = () => {
    setFilterCollaboratorUid('ALL');
    setFilterDayKey('ALL');
    setOnlyAssignedForDay(false);
  };

  const currentWeekIdx = availableWeeks.indexOf(weekStart);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-orange-400" />
            {isAdmin ? 'Malla de Turnos Semanal' : 'Mi Horario Semanal'}
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Semana del{' '}
            <strong className="text-white tabular-nums">
              {formatScheduleWeekOptionLabel(weekStart)}
            </strong>
            {effectiveHolidayWeek ? ' · Con lunes festivo' : ''}
            {programmedWeekCount > 1 && (
              <span className="text-purple-300">
                {' '}
                · {programmedWeekCount} semanas programadas
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-[#0f1229] p-1.5 rounded-xl border border-purple-500/25 text-xs font-bold">
          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, -7))}
            className="p-2 rounded-lg text-slate-300 hover:bg-[#161a38] hover:text-white transition-colors"
            title="Semana anterior"
            aria-label="Semana anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            value={weekStart}
            onChange={(e) => setWeekStart(e.target.value)}
            aria-label="Seleccionar semana a visualizar"
            className="bg-[#161a38] border border-purple-500/30 rounded-lg px-3 py-1.5 text-xs font-bold text-white outline-none focus:border-orange-400 min-w-[210px] tabular-nums"
          >
            {availableWeeks.map((wk, idx) => {
              const isCurrent = wk === currentWeekStart;
              const isDraft = Boolean(pendingWeeksMap[wk]);
              const isSaved = schedulesByWeek.has(wk);
              const tags = [];
              if (isCurrent) tags.push('Actual');
              if (isDraft) tags.push('Sin guardar');
              else if (isSaved && !isCurrent) tags.push('Programada');
              const suffix = tags.length > 0 ? ` (${tags.join(' · ')})` : '';
              return (
                <option key={wk} value={wk}>
                  Sem {idx + 1}: {formatScheduleWeekOptionLabel(wk)}
                  {suffix}
                </option>
              );
            })}
          </select>

          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, 7))}
            className="p-2 rounded-lg text-slate-300 hover:bg-[#161a38] hover:text-white transition-colors"
            title="Semana siguiente"
            aria-label="Semana siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {weekStart !== currentWeekStart && (
            <button
              type="button"
              onClick={() => setWeekStart(currentWeekStart)}
              className="px-2.5 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 transition-colors"
            >
              Semana actual
            </button>
          )}
        </div>
      </div>

      {isAdmin ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20">
            <div className="inline-flex items-center gap-1.5 bg-[#161a38] border border-purple-500/25 rounded-xl px-2.5 py-1.5 text-xs text-slate-300">
              <span className="font-semibold text-slate-400">Plantilla:</span>
              <select
                value={templateWeeksCount}
                onChange={(e) => setTemplateWeeksCount(Number(e.target.value))}
                aria-label="Cantidad de semanas en la plantilla"
                className="bg-transparent text-white font-bold outline-none cursor-pointer"
              >
                <option value={1} className="bg-[#0f1229]">
                  1 semana
                </option>
                <option value={2} className="bg-[#0f1229]">
                  2 semanas
                </option>
                <option value={3} className="bg-[#0f1229]">
                  3 semanas
                </option>
                <option value={4} className="bg-[#0f1229]">
                  4 semanas
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleDownloadTemplate('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Descargar Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Descargar CSV
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-orange-500/35 text-orange-200 text-xs font-bold cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" /> Subir Plantilla (.xlsx / .csv)
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportSchedule}
                className="hidden"
              />
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#161a38] border border-purple-500/25 text-xs font-bold text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveHolidayWeek}
                onChange={(e) => handleToggleHolidayWeek(e.target.checked)}
                className="accent-orange-500"
              />
              <span>Lunes festivo</span>
            </label>

            <div className="sm:ml-auto flex items-center gap-2">
              {hasPendingChanges && (
                <button
                  type="button"
                  onClick={handleDiscardDrafts}
                  disabled={saving}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#161a38] hover:bg-rose-950/50 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-200 text-xs font-bold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Descartar
                </button>
              )}
              <button
                type="button"
                disabled={saving || activeMembersInWeek.length === 0}
                onClick={handleSaveSchedules}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white text-xs font-bold transition-colors"
              >
                <Save className="w-4 h-4" />
                {saving
                  ? 'Guardando...'
                  : pendingWeekKeys.length > 1
                    ? `Guardar ${pendingWeekKeys.length} semanas`
                    : hasPendingChanges
                      ? 'Guardar Malla (Cambios pendientes)'
                      : 'Guardar Malla'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 bg-[#0f1229] px-4 py-3 rounded-2xl border border-purple-500/20 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-purple-200">
              <Filter className="w-3.5 h-3.5 text-orange-400" /> Filtros:
            </span>

            <select
              value={effectiveFilterCollaboratorUid}
              onChange={(e) => setFilterCollaboratorUid(e.target.value)}
              aria-label="Filtrar tabla por colaborador"
              className="bg-[#161a38] border border-purple-500/30 rounded-xl px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-orange-400 min-w-[190px]"
            >
              <option value="ALL">Todos los colaboradores ({activeMembersInWeek.length})</option>
              {activeMembersInWeek.map((member) => (
                <option key={member.uid} value={member.uid}>
                  {member.nombre} ({member.rol})
                </option>
              ))}
            </select>

            <select
              value={filterDayKey}
              onChange={(e) => {
                const nextDay = e.target.value;
                setFilterDayKey(nextDay);
                if (nextDay === 'ALL') setOnlyAssignedForDay(false);
              }}
              aria-label="Filtrar tabla por día"
              className="bg-[#161a38] border border-purple-500/30 rounded-xl px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-orange-400 min-w-[180px]"
            >
              <option value="ALL">Todos los días (Mié - Mar)</option>
              {WEEK_DAYS.map((d, idx) => (
                <option key={d.key} value={d.key}>
                  {d.label} ({formatScheduleHeaderDate(addDaysToDateKey(weekStart, idx))})
                </option>
              ))}
            </select>

            {filterDayKey !== 'ALL' && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#161a38] border border-purple-500/25 text-slate-200 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyAssignedForDay}
                  onChange={(e) => setOnlyAssignedForDay(e.target.checked)}
                  className="accent-orange-500"
                />
                <span>Solo con turno ese día</span>
              </label>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearTableFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
              >
                <X className="w-3.5 h-3.5" /> Limpiar filtros
              </button>
            )}

            {missingOperativeMembers.length > 0 && (
              <div className="sm:ml-auto flex items-center gap-1.5">
                <select
                  value={addMemberUid}
                  onChange={(e) => setAddMemberUid(e.target.value)}
                  aria-label="Seleccionar colaborador para agregar a esta semana"
                  className="bg-[#161a38] border border-emerald-500/35 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-emerald-400"
                >
                  <option value="">+ Agregar colaborador...</option>
                  {missingOperativeMembers.map((member) => (
                    <option key={member.uid} value={member.uid}>
                      {member.nombre} ({member.rol})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!addMemberUid}
                  onClick={handleAddMemberToWeek}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 disabled:opacity-40 border border-emerald-500/40 text-emerald-200 font-bold transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Agregar
                </button>
              </div>
            )}
          </div>

          {pendingWeekKeys.length > 1 && (
            <div className="bg-orange-500/10 border border-orange-500/30 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-orange-100">
              <span>
                Se cargaron <strong>{pendingWeekKeys.length} semanas</strong> en borrador. Estás
                viendo{' '}
                <strong>
                  Semana {currentWeekIdx + 1}: {formatScheduleWeekOptionLabel(weekStart)}
                </strong>
                . Cambia de semana en el selector superior para revisarlas todas antes de guardar.
              </span>
            </div>
          )}

          <p className="text-xs text-slate-400 px-1">
            La plantilla admite una o varias semanas apiladas con encabezado{' '}
            <span className="text-slate-200 font-mono">SEMANA N · DD MMM YYYY — DD MMM YYYY</span>{' '}
            y columnas <span className="text-slate-200">Miércoles a Martes</span> con fecha{' '}
            <span className="text-slate-200 font-mono">DD/MM</span>. Usa{' '}
            <span className="text-slate-200 font-mono">—</span> para días sin turno y{' '}
            <span className="text-slate-200 font-mono">DAY OFF</span> para días de descanso.
          </p>

          <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
            <div className="px-4 py-2.5 bg-[#141836] border-b border-purple-500/20 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold tracking-wide text-purple-200 uppercase">
                {formatScheduleWeekBanner(Math.max(1, currentWeekIdx + 1), weekStart)}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400">
                  Mostrando <strong className="text-white">{filteredMembersInWeek.length}</strong> de{' '}
                  <strong className="text-white">{activeMembersInWeek.length}</strong> colaboradores
                </span>
                {currentDraft && (
                  <span className="text-[11px] font-bold text-orange-300">
                    Borrador sin guardar
                  </span>
                )}
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-[#161a38] text-slate-300 uppercase border-b border-purple-500/20">
                <tr>
                  <th className="p-3 min-w-[160px]">Colaborador</th>
                  {visibleDays.map((d) => (
                    <th key={d.key} className="p-3 min-w-[115px] text-center">
                      <span className="block">{d.label}</span>
                      <span className="text-[10px] text-slate-400 font-mono font-normal">
                        {formatScheduleHeaderDate(addDaysToDateKey(weekStart, d.dayIndex))}
                      </span>
                    </th>
                  ))}
                  <th className="p-3 min-w-[175px]">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/10">
                {filteredMembersInWeek.length === 0 ? (
                  <tr>
                    <td colSpan={visibleDays.length + 2} className="p-8 text-center text-slate-500">
                      {activeMembersInWeek.length === 0
                        ? 'No hay colaboradores asignados en esta semana. Puedes agregarlos desde el selector superior.'
                        : 'Ningún colaborador coincide con los filtros seleccionados.'}
                    </td>
                  </tr>
                ) : (
                  filteredMembersInWeek.map((member) => {
                    const row = activeRows[member.uid] || { dias: {}, notas: '' };
                    return (
                      <tr key={member.uid} className="hover:bg-[#161a38]/40">
                        <td className="p-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">{member.nombre}</p>
                              <p className="text-[10px] text-orange-300 uppercase">{member.rol}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveMember(member)}
                              disabled={removingMember || saving}
                              title={`Borrar a ${member.nombre} de esta semana`}
                              aria-label={`Borrar a ${member.nombre} de la malla de esta semana`}
                              className="shrink-0 inline-flex items-center justify-center p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/25 text-rose-300 hover:text-rose-200 disabled:opacity-40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        {visibleDays.map((d) => {
                          const val = row.dias?.[d.key] ?? '';
                          const isRest = isRestOrEmptyScheduleValue(val);
                          return (
                            <td key={d.key} className="p-2">
                              <input
                                type="text"
                                value={val}
                                onChange={(e) =>
                                  handleCellChange(member.uid, d.key, e.target.value, true)
                                }
                                placeholder={d.extendedOnly ? 'DAY OFF' : '—'}
                                className={`w-full px-2 py-1.5 bg-[#161a38] border rounded-lg text-xs text-center tabular-nums placeholder-slate-600 ${
                                  isRest
                                    ? 'border-purple-500/15 text-slate-400'
                                    : 'border-purple-500/35 text-white font-semibold'
                                }`}
                              />
                            </td>
                          );
                        })}
                        <td className="p-2">
                          <input
                            type="text"
                            maxLength={500}
                            value={row.notas ?? ''}
                            onChange={(e) =>
                              handleCellChange(member.uid, 'notas', e.target.value, false)
                            }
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
              <p className="text-2xl font-black mt-1 tabular-nums">
                {(() => {
                  const todayVal = mySchedule?.dias?.[todayWeekday] || '';
                  if (!todayVal) {
                    return todayWeekday === 'lunes' || todayWeekday === 'martes'
                      ? 'DAY OFF / Descanso'
                      : 'Sin turno asignado';
                  }
                  return todayVal;
                })()}
              </p>
            </div>
          )}

          {!mySchedule ? (
            <div className="bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-400">
              El administrador aún no ha publicado tu malla de turnos para la semana del{' '}
              <strong className="text-white">{formatScheduleWeekOptionLabel(weekStart)}</strong>.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {WEEK_DAYS.map((d, idx) => {
                  const isToday = weekStart === currentWeekStart && d.key === todayWeekday;
                  const rawShift = String(mySchedule.dias?.[d.key] ?? '').trim();
                  const isRest = isRestOrEmptyScheduleValue(rawShift);
                  const displayValue =
                    rawShift || (d.extendedOnly ? 'DAY OFF' : 'Sin turno');

                  return (
                    <div
                      key={d.key}
                      className={`p-4 rounded-2xl border ${
                        isToday
                          ? 'bg-[#161a38] border-orange-400/60'
                          : 'bg-[#0f1229] border-purple-500/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white text-sm">{d.label}</span>
                        <span className="text-xs text-purple-300 font-mono">
                          {formatScheduleHeaderDate(addDaysToDateKey(weekStart, idx))}
                        </span>
                      </div>
                      <p
                        className={`mt-2 text-base font-extrabold tabular-nums ${
                          isRest ? 'text-slate-500' : 'text-orange-300'
                        }`}
                      >
                        {displayValue}
                      </p>
                    </div>
                  );
                })}
              </div>
              {mySchedule.notas && (
                <div className="bg-[#0f1229] border border-purple-500/25 rounded-2xl p-4 text-xs text-slate-200">
                  <strong className="text-purple-300">Notas del administrador:</strong>{' '}
                  {mySchedule.notas}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmRemoveMember)}
        onClose={() => setConfirmRemoveMember(null)}
        onConfirm={handleConfirmRemoveCollaborator}
        title="Borrar colaborador de la malla"
        message={
          confirmRemoveMember
            ? `¿Borrar a "${confirmRemoveMember.nombre}" (${confirmRemoveMember.rol}) de la malla de turnos de la semana ${formatScheduleWeekOptionLabel(weekStart)}? Si ya tenía horario publicado para esta semana, se eliminará de su vista y podrás volver a agregarlo cuando lo necesites.`
            : ''
        }
        confirmLabel="Sí, borrar de la malla"
        busy={removingMember}
        danger
      />
    </div>
  );
}
