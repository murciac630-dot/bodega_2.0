import React, { useMemo, useState } from 'react';
import { Building2, Database, Edit3, Package, RefreshCw, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { addDoc, deleteDoc, doc, runTransaction } from 'firebase/firestore';
import DailyCashCloseSection from '../components/DailyCashCloseSection';
import EditMovementModal from '../components/EditMovementModal';
import { ConfirmModal, KpiCard } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  EXPENSE_CATEGORIES,
  SUPPLIER_EXPENSE_CATEGORY,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  isReposicionExpense,
  isWithinPeriod,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const OUTFLOW_TYPES = new Set(['GASTO_OPERATIVO', 'COMPRA_PROVEEDOR', 'ABONO_PROVEEDOR', 'ANULACION']);

export default function FinanceView({
  kpis,
  config,
  movements,
  orders = [],
  suppliers = [],
  periodFilter,
  setPeriodFilter,
  activeOperator,
  historyScope = null,
  historyLoading = false,
  onLoadDateRange = null,
  onLoadAllHistory = null,
  showToast
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';
  const [formMode, setFormMode] = useState('expense');
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState('Nómina / Domiciliarios');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');

  const [supplierId, setSupplierId] = useState('');
  const [supplierConcepto, setSupplierConcepto] = useState('');
  const [supplierMonto, setSupplierMonto] = useState('');
  const [supplierMedio, setSupplierMedio] = useState('Efectivo');
  const [deductCxP, setDeductCxP] = useState(true);

  const [saving, setSaving] = useState(false);

  const [listMode, setListMode] = useState('expenses');
  const [sessionExpenses, setSessionExpenses] = useState([]);
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const effectiveListMode = isAdmin ? listMode : 'expenses';
  const effectiveFormMode = isAdmin ? formMode : 'expense';

  const sortedSuppliers = useMemo(
    () =>
      [...suppliers].sort((a, b) => {
        const diff = (Number(b.saldoCxP) || 0) - (Number(a.saldoCxP) || 0);
        if (diff !== 0) return diff;
        return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
      }),
    [suppliers]
  );

  const selectedSupplier = useMemo(
    () => sortedSuppliers.find((s) => s.id === supplierId) || null,
    [sortedSuppliers, supplierId]
  );
  const selectedSupplierDebt = Math.max(0, Math.round(Number(selectedSupplier?.saldoCxP) || 0));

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

  const supplierPayments = useMemo(
    () => periodMovements.filter((m) => isReposicionExpense(m)),
    [periodMovements]
  );

  const totalReposicionOutflows = useMemo(
    () => supplierPayments.reduce((sum, m) => sum + Math.max(0, Number(m.monto) || 0), 0),
    [supplierPayments]
  );

  const displayedItems =
    effectiveListMode === 'expenses'
      ? expenses
      : effectiveListMode === 'suppliers'
        ? supplierPayments
        : periodMovements;

  const isSupplierCategorySelected = categoria === SUPPLIER_EXPENSE_CATEGORY;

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
      const fromReposicion = categoria === SUPPLIER_EXPENSE_CATEGORY;
      const payload = {
        consecutivo: nextConsecutivo('MOV'),
        tipo: 'GASTO_OPERATIVO',
        descripcion: `[${categoria}] ${cleanConcepto}`,
        monto: val,
        costoReposicion: fromReposicion ? -val : 0,
        montoOperativo: fromReposicion ? 0 : -val,
        montoUtilidad: 0,
        bolsaOrigen: fromReposicion ? 'REPOSICION' : 'OPERATIVA',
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
        descripcion: `${fromReposicion ? 'Pago a proveedor (Fondo Reposición)' : 'Gasto operativo'} registrado [${categoria}]: ${cleanConcepto} (${formatCOP(val)} · ${medioPago})`,
        referenciaId: movRef.id,
        config,
        fecha: nowIso
      });
      setConcepto('');
      setMonto('');
      showToast(
        fromReposicion
          ? 'Pago a proveedor descontado del Fondo de Reposición'
          : isAdmin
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

  const handleAddSupplierPayment = async (event) => {
    event.preventDefault();
    if (!isAdmin) return;
    const val = Math.round(Number(supplierMonto) || 0);
    const cleanNote = supplierConcepto.trim();
    if (val <= 0) {
      return showToast('Ingresa un monto válido mayor a cero', 'warning');
    }
    if (!selectedSupplier && !cleanNote) {
      return showToast('Selecciona un proveedor o ingresa una descripción del pago', 'warning');
    }

    const shouldDeductCxP = Boolean(selectedSupplier && deductCxP && selectedSupplierDebt > 0);
    if (shouldDeductCxP && val > selectedSupplierDebt) {
      return showToast(
        `El monto supera la deuda CxP actual de ${selectedSupplier.nombre} (${formatCOP(selectedSupplierDebt)}). Desmarca "Descontar de CxP" si es un pago directo de contado.`,
        'warning'
      );
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const descBase = selectedSupplier
        ? cleanNote
          ? `Pago a proveedor ${selectedSupplier.nombre}: ${cleanNote}`
          : `Pago a proveedor ${selectedSupplier.nombre}`
        : `Pago a proveedor: ${cleanNote}`;

      let createdMovId = null;

      if (shouldDeductCxP) {
        const supplierRef = getDocRef('suppliers', selectedSupplier.id);
        const movementRef = doc(getColRef('movements'));
        createdMovId = movementRef.id;

        await runTransaction(db, async (tx) => {
          const snap = await tx.get(supplierRef);
          if (!snap.exists()) throw new Error('El proveedor seleccionado ya no existe');
          const liveDebt = Math.max(0, Math.round(Number(snap.data().saldoCxP) || 0));
          if (val > liveDebt) {
            throw new Error(
              `El monto supera el saldo pendiente actual (${formatCOP(liveDebt)})`
            );
          }
          tx.update(supplierRef, { saldoCxP: liveDebt - val });
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_PROVEEDOR',
            descripcion: descBase,
            monto: val,
            costoReposicion: -val,
            montoOperativo: 0,
            montoUtilidad: 0,
            bolsaOrigen: 'REPOSICION',
            medioPago: supplierMedio,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaProveedorId: selectedSupplier.id,
            proveedorId: selectedSupplier.id
          });
        });
      } else {
        const movRef = await addDoc(getColRef('movements'), {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'ABONO_PROVEEDOR',
          descripcion: descBase,
          monto: val,
          costoReposicion: -val,
          montoOperativo: 0,
          montoUtilidad: 0,
          bolsaOrigen: 'REPOSICION',
          medioPago: supplierMedio,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          ...(selectedSupplier
            ? {
                referenciaProveedorId: selectedSupplier.id,
                proveedorId: selectedSupplier.id
              }
            : {})
        });
        createdMovId = movRef.id;
      }

      logSystemActivity({
        operator: activeOperator,
        accion: 'ABONO_REGISTRADO',
        categoria: 'FINANZAS',
        descripcion: `${descBase} (${formatCOP(val)} · ${supplierMedio} · Fondo de Reposición${shouldDeductCxP ? ' · Descontado de CxP' : ''})`,
        referenciaId: selectedSupplier?.id || createdMovId,
        config,
        fecha: nowIso
      });

      setSupplierConcepto('');
      setSupplierMonto('');
      showToast(
        shouldDeductCxP
          ? `Pago a ${selectedSupplier.nombre} descontado del Fondo de Reposición y CxP`
          : 'Pago a proveedor descontado del Fondo de Reposición'
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error registrando pago a proveedor'), 'error');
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
              ? `Gastos operativos descuentan de Bolsa Operativa (${config.porcentajeOperativo}% margen) · Pagos a proveedores descuentan del Fondo de Reposición`
              : 'Registra gastos operativos del turno; si eliges Pago a Proveedor se descontará del Fondo de Reposición.'}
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
        <div className="space-y-3">
          {historyScope && historyScope.mode !== 'ALL' && typeof onLoadAllHistory === 'function' && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-indigo-200">
                Las <strong>Bolsas Financieras</strong> muestran el periodo cargado ({historyScope.label}).
                Si necesitas los saldos acumulados históricos desde el inicio, cárgalo bajo demanda.
              </span>
              <button
                type="button"
                disabled={historyLoading}
                onClick={onLoadAllHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-[11px] transition shrink-0"
              >
                {historyLoading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                Cargar acumulado total
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KpiCard
              title="Fondo Reposición"
              value={formatCOP(kpis.fondoReposicion)}
              subtitle={`Pagos proveedores descontados: ${formatCOP(totalReposicionOutflows)}`}
              icon={Package}
              accent="indigo"
            />
            <KpiCard
              title="Bolsa Costos Operativos"
              value={formatCOP(kpis.bolsaOperativa)}
              subtitle={`Gastos descontados: ${formatCOP(kpis.gastosOperativos)}`}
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
        </div>
      )}

      {isAdmin && (
        <DailyCashCloseSection
          movements={movements}
          orders={orders}
          config={config}
          historyScope={historyScope}
          historyLoading={historyLoading}
          onLoadDateRange={onLoadDateRange}
          showToast={showToast}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-4 h-fit">
          {isAdmin && (
            <div className="grid grid-cols-2 gap-1.5 bg-[#161a38] p-1 rounded-xl border border-purple-500/25 text-xs font-bold">
              <button
                type="button"
                onClick={() => setFormMode('expense')}
                className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  effectiveFormMode === 'expense'
                    ? 'bg-orange-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" /> Gasto Operativo
              </button>
              <button
                type="button"
                onClick={() => setFormMode('supplier')}
                className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  effectiveFormMode === 'supplier'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Pago Proveedor
              </button>
            </div>
          )}

          {effectiveFormMode === 'expense' ? (
            <form onSubmit={handleAddExpense} className="space-y-4">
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
                {isSupplierCategorySelected && (
                  <p className="mt-1.5 text-[11px] text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 rounded-lg px-2.5 py-1.5">
                    Este egreso se restará automáticamente del <strong>Fondo de Reposición</strong> (no de la Bolsa Operativa).
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">Descripción</label>
                <input
                  type="text"
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                  placeholder={
                    isSupplierCategorySelected
                      ? 'Ej: Pago factura distribuidora, reposición mercancía...'
                      : 'Ej: Pago quincena, recibo energía...'
                  }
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
                className={`w-full py-3 disabled:opacity-50 text-white font-bold rounded-xl shadow-md transition ${
                  isSupplierCategorySelected
                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500'
                    : 'bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400'
                }`}
              >
                {saving
                  ? 'Guardando...'
                  : isSupplierCategorySelected
                    ? 'Registrar Pago (Fondo Reposición)'
                    : 'Registrar Gasto Operativo'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAddSupplierPayment} className="space-y-4">
              <div>
                <h3 className="font-bold text-white">Registrar Pago a Proveedor</h3>
                <p className="text-[11px] text-indigo-300 mt-0.5">
                  Se descuenta directamente del <strong>Fondo de Reposición</strong>.
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">Proveedor</label>
                <select
                  value={supplierId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSupplierId(nextId);
                    const found = sortedSuppliers.find((s) => s.id === nextId);
                    setDeductCxP((Number(found?.saldoCxP) || 0) > 0);
                  }}
                  className="w-full p-2.5 bg-[#161a38] border border-indigo-500/30 rounded-xl text-sm text-white"
                >
                  <option value="">Pago directo (sin proveedor registrado)</option>
                  {sortedSuppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.nombre}
                      {(Number(sup.saldoCxP) || 0) > 0
                        ? ` · CxP: ${formatCOP(sup.saldoCxP)}`
                        : ' · Al día'}
                    </option>
                  ))}
                </select>
              </div>

              {selectedSupplier && selectedSupplierDebt > 0 && (
                <label className="flex items-start gap-2.5 bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-3 text-xs text-indigo-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deductCxP}
                    onChange={(e) => setDeductCxP(e.target.checked)}
                    className="mt-0.5 accent-indigo-500"
                  />
                  <span>
                    Descontar también de la deuda CxP de <strong>{selectedSupplier.nombre}</strong>{' '}
                    (saldo actual: <strong>{formatCOP(selectedSupplierDebt)}</strong>)
                  </span>
                </label>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Concepto / Factura {selectedSupplier ? '(Opcional)' : ''}
                </label>
                <input
                  type="text"
                  value={supplierConcepto}
                  onChange={(e) => setSupplierConcepto(e.target.value)}
                  placeholder="Ej: Factura #458, reposición mercancía..."
                  className="w-full p-2.5 bg-[#161a38] border border-indigo-500/30 rounded-xl text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">Monto ($)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={supplierMonto}
                    onChange={(e) => setSupplierMonto(e.target.value)}
                    placeholder="250000"
                    className="w-full p-2.5 bg-[#161a38] border border-indigo-500/30 rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 block mb-1">Medio</label>
                  <select
                    value={supplierMedio}
                    onChange={(e) => setSupplierMedio(e.target.value)}
                    className="w-full p-2.5 bg-[#161a38] border border-indigo-500/30 rounded-xl text-sm text-white"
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
                className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 text-white font-bold rounded-xl shadow-md transition"
              >
                {saving ? 'Guardando...' : 'Registrar Pago a Proveedor'}
              </button>
            </form>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-bold text-white">
              {effectiveListMode === 'expenses'
                ? `Gastos Registrados (${expenses.length})`
                : effectiveListMode === 'suppliers'
                  ? `Pagos a Proveedores · Fondo Reposición (${supplierPayments.length})`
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
                  onClick={() => setListMode('suppliers')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    effectiveListMode === 'suppliers'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Proveedores ({supplierPayments.length})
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
                  ? 'No hay gastos registrados en este periodo.'
                  : effectiveListMode === 'suppliers'
                    ? 'No hay pagos a proveedores descontados del Fondo de Reposición en este periodo.'
                    : 'No hay movimientos de caja registrados en este periodo.'}
              </p>
            ) : (
              displayedItems.map((m) => {
                const isOutflow = OUTFLOW_TYPES.has(m.tipo) || (Number(m.monto) || 0) < 0;
                const fromReposicion = isReposicionExpense(m);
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
                        {fromReposicion ? (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-bold text-[10px]">
                            Fondo Reposición
                          </span>
                        ) : (
                          m.tipo === 'GASTO_OPERATIVO' && (
                            <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/25 font-bold text-[10px]">
                              Bolsa Operativa
                            </span>
                          )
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
