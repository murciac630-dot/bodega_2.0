import React, { useEffect, useState } from 'react';
import { Calculator, Save } from 'lucide-react';
import { updateDoc } from 'firebase/firestore';
import { Modal } from './ui';
import { getDocRef } from '../firebase';
import {
  EXPENSE_CATEGORIES,
  SUPPLIER_EXPENSE_CATEGORY,
  buildEditedMovementPayload,
  calcularRepartoFinanciero,
  formatCOP,
  formatFirestoreError,
  parseExpenseDescription
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const toLocalDatetimeInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const PAYMENT_OPTIONS = ['Efectivo', 'Transferencia', 'Datáfono', 'Crédito', 'Mixto'];

export default function EditMovementModal({
  movement,
  isOpen,
  onClose,
  config,
  activeOperator,
  showToast
}) {
  const [categoria, setCategoria] = useState('Caja Menor / Insumos');
  const [descripcion, setDescripcion] = useState('');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [fechaInput, setFechaInput] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [costoReposicion, setCostoReposicion] = useState('0');
  const [montoOperativo, setMontoOperativo] = useState('0');
  const [montoUtilidad, setMontoUtilidad] = useState('0');
  const [deltaEfectivo, setDeltaEfectivo] = useState('0');
  const [deltaTransferencia, setDeltaTransferencia] = useState('0');
  const [deltaDatafono, setDeltaDatafono] = useState('0');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!movement || !isOpen) return;
    if (movement.tipo === 'GASTO_OPERATIVO') {
      const parsed = parseExpenseDescription(movement.descripcion);
      setCategoria(parsed.categoria);
      setDescripcion(parsed.concepto);
    } else {
      setCategoria('Caja Menor / Insumos');
      setDescripcion(movement.descripcion || '');
    }
    setMonto(String(Math.round(Number(movement.monto) || 0)));
    setMedioPago(movement.medioPago || 'Efectivo');
    setFechaInput(toLocalDatetimeInput(movement.fecha));
    setObservaciones(movement.observaciones || '');
    setCostoReposicion(String(Math.round(Number(movement.costoReposicion) || 0)));
    setMontoOperativo(String(Math.round(Number(movement.montoOperativo) || 0)));
    setMontoUtilidad(String(Math.round(Number(movement.montoUtilidad) || 0)));

    const hasExplicitDeltas =
      movement.deltaEfectivo !== undefined ||
      movement.deltaTransferencia !== undefined ||
      movement.deltaDatafono !== undefined;
    const mVal = Math.round(Number(movement.monto) || 0);
    setDeltaEfectivo(
      String(
        hasExplicitDeltas
          ? Math.round(Number(movement.deltaEfectivo) || 0)
          : movement.medioPago === 'Efectivo'
            ? mVal
            : 0
      )
    );
    setDeltaTransferencia(
      String(
        hasExplicitDeltas
          ? Math.round(Number(movement.deltaTransferencia) || 0)
          : movement.medioPago === 'Transferencia'
            ? mVal
            : 0
      )
    );
    setDeltaDatafono(
      String(
        hasExplicitDeltas
          ? Math.round(Number(movement.deltaDatafono) || 0)
          : movement.medioPago === 'Datáfono'
            ? mVal
            : 0
      )
    );
  }, [movement, isOpen]);

  if (!movement) return null;

  const isExpense = movement.tipo === 'GASTO_OPERATIVO';
  const isSupplierCash =
    movement.tipo === 'COMPRA_PROVEEDOR' || movement.tipo === 'ABONO_PROVEEDOR';
  const supportsSplit = ['VENTA', 'ABONO_CLIENTE', 'ANULACION', 'AJUSTE_PEDIDO'].includes(
    movement.tipo
  );
  const showChannelDeltas =
    ['VENTA', 'ABONO_CLIENTE', 'SALDO_A_FAVOR', 'AJUSTE_PEDIDO', 'ANULACION'].includes(
      movement.tipo
    ) &&
    (medioPago === 'Mixto' || movement.tipo === 'AJUSTE_PEDIDO');

  const categoryChoices = EXPENSE_CATEGORIES.includes(categoria)
    ? EXPENSE_CATEGORIES
    : [categoria, ...EXPENSE_CATEGORIES];

  const paymentChoices = PAYMENT_OPTIONS.includes(medioPago)
    ? PAYMENT_OPTIONS
    : [medioPago, ...PAYMENT_OPTIONS];

  const handleRecalculateSplit = () => {
    const nextMonto = Math.round(Number(monto) || 0);
    const oldMonto = Math.round(Number(movement.monto) || 0);
    const oldRep = Math.round(Number(movement.costoReposicion) || 0);
    const ratio = oldMonto > 0 ? oldRep / oldMonto : 0.7;
    const nextRep = Math.round(nextMonto * ratio);
    const split = calcularRepartoFinanciero(
      nextMonto,
      nextRep,
      Number(config?.porcentajeOperativo) || 60
    );
    setCostoReposicion(String(split.costoReposicion));
    setMontoOperativo(String(split.montoOperativo));
    setMontoUtilidad(String(split.montoUtilidad));
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const patch = buildEditedMovementPayload({
        movement,
        descripcion,
        categoria: isExpense ? categoria : undefined,
        monto,
        medioPago,
        fecha: fechaInput ? new Date(fechaInput).toISOString() : movement.fecha,
        observaciones: observaciones.trim() ? observaciones : movement.observaciones !== undefined ? '' : undefined,
        costoReposicion: supportsSplit ? costoReposicion : undefined,
        montoOperativo: supportsSplit ? montoOperativo : undefined,
        montoUtilidad: supportsSplit ? montoUtilidad : undefined,
        deltaEfectivo: showChannelDeltas ? deltaEfectivo : undefined,
        deltaTransferencia: showChannelDeltas ? deltaTransferencia : undefined,
        deltaDatafono: showChannelDeltas ? deltaDatafono : undefined,
        operator: activeOperator,
        nowIso
      });

      await updateDoc(getDocRef('movements', movement.id), patch);

      logSystemActivity({
        operator: activeOperator,
        accion: 'MOVIMIENTO_EDITADO',
        categoria: 'FINANZAS',
        descripcion: `Movimiento ${movement.consecutivo || movement.id} (${movement.tipo}) editado por ${activeOperator?.nombre || 'Administrador'}: ${formatCOP(movement.monto)} → ${formatCOP(patch.monto)} · ${patch.descripcion}`,
        referenciaId: movement.id,
        referenciaCodigo: movement.consecutivo || movement.id,
        config,
        fecha: nowIso
      });

      showToast?.('Movimiento actualizado correctamente');
      onClose?.();
    } catch (err) {
      console.error(err);
      showToast?.(
        formatFirestoreError(err, 'No fue posible actualizar el movimiento', 'Editar movimiento'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !saving && onClose?.()}
      title={`Editar Movimiento · ${movement.consecutivo || movement.tipo}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSave} className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161a38] border border-purple-500/25 rounded-xl px-3 py-2">
          <span className="font-mono font-bold text-purple-200">
            {movement.consecutivo || movement.id}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 font-bold text-[11px]">
            {movement.tipo}
          </span>
        </div>

        {isExpense && (
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Categoría</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              {categoryChoices.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {categoria === SUPPLIER_EXPENSE_CATEGORY ? (
              <p className="mt-1.5 text-[11px] text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 rounded-lg px-2.5 py-1.5">
                Se descontará del <strong>Fondo de Reposición</strong> (no de la Bolsa Operativa).
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-400">
                Descuenta de la <strong>Bolsa de Costos Operativos</strong>.
              </p>
            )}
          </div>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">Descripción</label>
          <input
            type="text"
            maxLength={900}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            required
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Monto ($)</label>
            <input
              type="number"
              step="1"
              min={movement.tipo === 'AJUSTE_PEDIDO' ? undefined : isExpense ? '1' : '0'}
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              required
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm font-bold text-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Medio de Pago</label>
            <select
              value={medioPago}
              onChange={(e) => setMedioPago(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              {paymentChoices.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">Fecha y Hora</label>
          <input
            type="datetime-local"
            value={fechaInput}
            onChange={(e) => setFechaInput(e.target.value)}
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
        </div>

        {showChannelDeltas && (
          <div className="bg-[#161a38] border border-cyan-500/30 rounded-xl p-3 space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-200">
              Distribución por Canal de Recaudo
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-emerald-300 block mb-1">Efectivo</label>
                <input
                  type="number"
                  step="1"
                  value={deltaEfectivo}
                  onChange={(e) => setDeltaEfectivo(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-cyan-300 block mb-1">Transferencia</label>
                <input
                  type="number"
                  step="1"
                  value={deltaTransferencia}
                  onChange={(e) => setDeltaTransferencia(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-purple-300 block mb-1">Datáfono</label>
                <input
                  type="number"
                  step="1"
                  value={deltaDatafono}
                  onChange={(e) => setDeltaDatafono(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
            </div>
          </div>
        )}

        {supportsSplit && (
          <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Reparto de Bolsas (Rep / Op / Util)
              </p>
              <button
                type="button"
                onClick={handleRecalculateSplit}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/35 text-[11px] font-bold text-purple-200 transition"
              >
                <Calculator className="w-3 h-3" /> Recalcular
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Reposición</label>
                <input
                  type="number"
                  step="1"
                  value={costoReposicion}
                  onChange={(e) => setCostoReposicion(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Operativo</label>
                <input
                  type="number"
                  step="1"
                  value={montoOperativo}
                  onChange={(e) => setMontoOperativo(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-emerald-300 block mb-1">Utilidad</label>
                <input
                  type="number"
                  step="1"
                  value={montoUtilidad}
                  onChange={(e) => setMontoUtilidad(e.target.value)}
                  className="w-full p-2 bg-[#0f1229] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
            </div>
          </div>
        )}

        {isSupplierCash && (
          <p className="text-[11px] text-slate-400">
            El descuento del Fondo de Reposición se ajustará automáticamente al nuevo monto (
            {formatCOP(Math.round(Number(monto) || 0))}).
          </p>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">
            Observaciones / Motivo del ajuste (Opcional)
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Ej: Corrección de monto o medio de pago..."
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500 resize-y"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-purple-500/20">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/30 text-slate-300 font-bold transition"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-1.5 shadow-md transition"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
