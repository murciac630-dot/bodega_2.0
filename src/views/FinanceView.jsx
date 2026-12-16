import React, { useMemo, useState } from 'react';
import { Edit3, Package, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { addDoc, deleteDoc } from 'firebase/firestore';
import EditMovementModal from '../components/EditMovementModal';
import { ConfirmModal, KpiCard } from '../components/ui';
import { getColRef, getDocRef } from '../firebase';
import {
  EXPENSE_CATEGORIES,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  isWithinPeriod,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const OUTFLOW_TYPES = new Set(['GASTO_OPERATIVO', 'COMPRA_PROVEEDOR', 'ABONO_PROVEEDOR', 'ANULACION']);

export default function FinanceView({
  kpis,
  config,
  movements,
  periodFilter,
  setPeriodFilter,
  activeOperator,
  showToast
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState('Nómina / Domiciliarios');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [saving, setSaving] = useState(false);

  const [listMode, setListMode] = useState('expenses');
  const [sessionExpenses, setSessionExpenses] = useState([]);
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const effectiveListMode = isAdmin ? listMode : 'expenses';

  const expenses = useMemo(() => {
    const byId = new Map();
    for (const m of movements) {
      if (m.tipo === 'GASTO_OPERATIVO' && isWithinPeriod(m.fecha, periodFilter)) {
        byId.set(m.id, m);
      }
    }
    for (const m of sessionExpenses) {
      if (!byId.has(m.id) && isWithinPeriod(m.fecha, periodFilter)) {
        byId.set(m.id, m);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(b.fecha || '').localeCompare(String(a.fecha || ''))
    );
  }, [movements, sessionExpenses, periodFilter]);

  const periodMovements = useMemo(
    () => (isAdmin ? movements.filter((m) => isWithinPeriod(m.fecha, periodFilter)) : expenses),
    [isAdmin, movements, expenses, periodFilter]
  );

  const displayedItems = effectiveListMode === 'expenses' ? expenses : periodMovements;

  const handleAddExpense = async (event) => {
    event.preventDefault();
    const val = Math.round(Number(monto) || 0);
    if (!concepto.trim() || val <= 0) {
      return showToast('Ingresa concepto y monto válido', 'warning');
    }
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const cleanConcepto = concepto.trim();
      const payload = {
        consecutivo: nextConsecutivo('MOV'),
        tipo: 'GASTO_OPERATIVO',
        descripcion: `[${categoria}] ${cleanConcepto}`,
        monto: val,
        costoReposicion: 0,
        montoOperativo: -val,
        montoUtilidad: 0,
        medioPago,
        usuario: activeOperator.nombre,
        rol: activeOperator.rol,
        fecha: nowIso
      };
      const movRef = await addDoc(getColRef('movements'), payload);
      setSessionExpenses((prev) => [{ id: movRef.id, ...payload }, ...prev]);
      logSystemActivity({
        operator: activeOperator,
        accion: 'GASTO_REGISTRADO',
        categoria: 'FINANZAS',
        descripcion: `Gasto operativo registrado [${categoria}]: ${cleanConcepto} (${formatCOP(val)} · ${medioPago})`,
        referenciaId: movRef.id,
        config,
        fecha: nowIso
      });
      setConcepto('');
      setMonto('');
      showToast(
        isAdmin
          ? 'Gasto operativo descontado de la bolsa operativa'
          : 'Gasto operativo registrado correctamente'
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error registrando gasto'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isAdmin) return;
    setDeleting(true);
    try {
      const nowIso = new Date().toISOString();
      await deleteDoc(getDocRef('movements', deleteTarget.id));
      logSystemActivity({
        operator: activeOperator,
        accion: 'MOVIMIENTO_ELIMINADO',
        categoria: 'FINANZAS',
        descripcion: `Movimiento ${deleteTarget.consecutivo || deleteTarget.id} (${deleteTarget.tipo}) eliminado por ${activeOperator.nombre}: ${formatCOP(deleteTarget.monto)} · ${deleteTarget.descripcion}`,
        referenciaId: deleteTarget.id,
        referenciaCodigo: deleteTarget.consecutivo || deleteTarget.id,
        config,
        fecha: nowIso
      });
      setDeleteTarget(null);
      showToast('Movimiento eliminado correctamente');
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'No fue posible eliminar el movimiento', 'Eliminar movimiento'),
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">
            {isAdmin ? 'Caja, Bolsas Financieras y Gastos' : 'Registro de Gastos Operativos'}
          </h2>
          <p className="text-sm text-slate-400">
            {isAdmin
              ? `Los gastos descuentan de la Bolsa Operativa (${config.porcentajeOperativo}% del margen)`
              : 'Registra gastos operativos del turno; quedarán reflejados automáticamente en la caja del administrador.'}
          </p>
        </div>
        <div className="bg-[#0f1229] border border-purple-500/25 rounded-xl p-1 flex text-xs font-semibold w-fit">
          {[
            { id: 'TODAY', label: 'Hoy' },
            { id: '7D', label: '7 Días' },
            { id: 'MONTH', label: 'Este Mes' },
            { id: 'ALL', label: 'Todo' }
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodFilter(p.id)}
              className={`px-3 py-1.5 rounded-lg transition ${
                periodFilter === p.id
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <KpiCard
            title="Fondo Reposición"
            value={formatCOP(kpis.fondoReposicion)}
            subtitle="Para compras a proveedores"
            icon={Package}
            accent="indigo"
          />
          <KpiCard
            title="Bolsa Costos Operativos"
            value={formatCOP(kpis.bolsaOperativa)}
            subtitle="Disponible tras gastos"
            icon={Wallet}
            accent="orange"
          />
          <KpiCard
            title="Bolsa Utilidades Netas"
            value={formatCOP(kpis.bolsaUtilidades)}
            subtitle="Ganancia neta protegida"
            icon={TrendingUp}
            accent="emerald"
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddExpense}
          className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-4 h-fit"
        >
          <h3 className="font-bold text-white">Registrar Gasto Operativo</h3>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Categoría</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Descripción</label>
            <input
              type="text"
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Ej: Pago quincena, recibo energía..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Monto ($)</label>
              <input
                type="number"
                min="1"
                step="1"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                placeholder="50000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Medio</label>
              <select
                value={medioPago}
                onChange={(e) => setMedioPago(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option>Efectivo</option>
                <option>Transferencia</option>
                <option>Datáfono</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 disabled:opacity-50 text-white font-bold rounded-xl shadow-md transition"
          >
            {saving ? 'Guardando...' : 'Registrar Gasto Operativo'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-bold text-white">
              {effectiveListMode === 'expenses'
                ? `Gastos Operativos del Periodo (${expenses.length})`
                : `Movimientos de Caja del Periodo (${periodMovements.length})`}
            </h3>
            {isAdmin && (
              <div className="flex bg-[#161a38] p-1 rounded-xl border border-purple-500/25 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setListMode('expenses')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    effectiveListMode === 'expenses'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Gastos ({expenses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListMode('all')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    effectiveListMode === 'all'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Todos ({periodMovements.length})
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {displayedItems.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-8">
                {effectiveListMode === 'expenses'
                  ? 'No hay gastos operativos registrados en este periodo.'
                  : 'No hay movimientos de caja registrados en este periodo.'}
              </p>
            ) : (
              displayedItems.map((m) => {
                const isOutflow = OUTFLOW_TYPES.has(m.tipo) || (Number(m.monto) || 0) < 0;
                const displayAmt = Math.abs(Number(m.monto) || 0);
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#161a38] border border-purple-500/15"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {effectiveListMode === 'all' && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 font-bold text-[10px]">
                            {m.tipo}
                          </span>
                        )}
                        <p className="font-semibold text-sm text-white break-words">
                          {m.descripcion}
                        </p>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {formatDateTime(m.fecha)} · {m.medioPago || 'Sin medio'} · {m.usuario}
                        {m.ultimaEdicionAt && (
                          <span className="text-amber-300/90"> · Editado</span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-extrabold text-sm tabular-nums ${
                          displayAmt === 0
                            ? 'text-slate-400'
                            : isOutflow
                              ? 'text-rose-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {displayAmt === 0
                          ? '$ 0'
                          : isOutflow
                            ? `-${formatCOP(displayAmt)}`
                            : `+${formatCOP(displayAmt)}`}
                      </span>
                      {isAdmin && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditTarget(m)}
                            title="Editar movimiento"
                            aria-label={`Editar movimiento ${m.consecutivo || m.descripcion}`}
                            className="p-1.5 rounded-lg bg-[#0f1229] hover:bg-purple-600/30 border border-purple-500/30 text-purple-200 hover:text-white transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
                            title="Eliminar movimiento"
                            aria-label={`Eliminar movimiento ${m.consecutivo || m.descripcion}`}
                            className="p-1.5 rounded-lg bg-[#0f1229] hover:bg-rose-600/30 border border-rose-500/30 text-rose-300 hover:text-white transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <EditMovementModal
        movement={editTarget}
        isOpen={!!editTarget}
        onClose={() => setEditTarget(null)}
        config={config}
        activeOperator={activeOperator}
        showToast={showToast}
      />

      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Eliminar movimiento de caja"
        message={
          deleteTarget
            ? `¿Eliminar permanentemente el movimiento "${deleteTarget.descripcion}" (${formatCOP(deleteTarget.monto)})? Las bolsas financieras y totales de caja se recalcularán de inmediato.`
            : ''
        }
        confirmLabel="Sí, eliminar"
        busy={deleting}
      />
    </div>
  );
}
