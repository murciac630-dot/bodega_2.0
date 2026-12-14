import React from 'react';
import { Banknote, CreditCard, Landmark, Smartphone } from 'lucide-react';
import { formatCOP } from '../utils';

const MIXTO_OPTIONS = [
  {
    key: 'efectivo',
    label: 'Efectivo',
    icon: Banknote,
    activeBorder: 'border-emerald-400/70 bg-emerald-500/10',
    activeText: 'text-emerald-300'
  },
  {
    key: 'transferencia',
    label: 'Transferencia',
    icon: Landmark,
    activeBorder: 'border-cyan-400/70 bg-cyan-500/10',
    activeText: 'text-cyan-300'
  },
  {
    key: 'credito',
    label: 'Crédito',
    icon: CreditCard,
    activeBorder: 'border-amber-400/70 bg-amber-500/10',
    activeText: 'text-amber-300'
  },
  {
    key: 'datafono',
    label: 'Datáfono',
    icon: Smartphone,
    activeBorder: 'border-purple-400/70 bg-purple-500/15',
    activeText: 'text-purple-200'
  }
];

export const EMPTY_MIXTO_SPLIT = {
  efectivo: '',
  transferencia: '',
  credito: '',
  datafono: ''
};

export const parseMixtoSplit = (split = {}) => {
  const efectivo = Math.max(0, Math.round(Number(split.efectivo) || 0));
  const transferencia = Math.max(0, Math.round(Number(split.transferencia) || 0));
  const credito = Math.max(0, Math.round(Number(split.credito) || 0));
  const datafono = Math.max(0, Math.round(Number(split.datafono) || 0));
  const paidNow = efectivo + transferencia + datafono;
  const totalAssigned = paidNow + credito;
  const activeCount = [efectivo, transferencia, credito, datafono].filter((v) => v > 0).length;
  const singleMethod =
    activeCount === 1
      ? efectivo > 0
        ? 'Efectivo'
        : transferencia > 0
          ? 'Transferencia'
          : datafono > 0
            ? 'Datáfono'
            : 'Crédito'
      : null;

  return {
    efectivo,
    transferencia,
    credito,
    datafono,
    paidNow,
    totalAssigned,
    activeCount,
    singleMethod
  };
};

export default function MixtoPaymentSelector({
  totalTarget = 0,
  split = EMPTY_MIXTO_SPLIT,
  onChange,
  hasClient = true,
  creditHint = 'Para asignar monto a Crédito debes seleccionar un cliente del catálogo.'
}) {
  const parsed = parseMixtoSplit(split);
  const safeTarget = Math.max(0, Math.round(Number(totalTarget) || 0));
  const remaining = safeTarget - parsed.totalAssigned;

  const handleFieldChange = (key, rawValue) => {
    onChange({
      ...split,
      [key]: rawValue
    });
  };

  const handleFillRemaining = (key) => {
    const currentVal = Math.max(0, Math.round(Number(split[key]) || 0));
    const othersSum = parsed.totalAssigned - currentVal;
    const nextVal = Math.max(0, safeTarget - othersSum);
    onChange({
      ...split,
      [key]: nextVal > 0 ? String(nextVal) : ''
    });
  };

  return (
    <div className="mt-2.5 space-y-2.5 bg-[#161a38]/75 border border-purple-500/25 rounded-xl p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wide text-purple-200">
          Distribución Pago Mixto
        </span>
        <span className="text-[11px] text-slate-400">
          Total: <strong className="text-white">{formatCOP(safeTarget)}</strong>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {MIXTO_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const numericVal = Math.max(0, Math.round(Number(split[opt.key]) || 0));
          const isActive = numericVal > 0;
          const otherSum = parsed.totalAssigned - numericVal;
          const canFill = safeTarget > 0 && Math.max(0, safeTarget - otherSum) !== numericVal;

          return (
            <div
              key={opt.key}
              className={`rounded-xl border p-2 space-y-1.5 transition ${
                isActive
                  ? opt.activeBorder
                  : 'border-purple-500/20 bg-[#0f1229]/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <label
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                    isActive ? opt.activeText : 'text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {opt.label}
                </label>
                {canFill && (
                  <button
                    type="button"
                    onClick={() => handleFillRemaining(opt.key)}
                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-600/25 hover:bg-purple-600/45 text-purple-200 border border-purple-400/30 transition"
                  >
                    Restante
                  </button>
                )}
              </div>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                placeholder="0"
                value={split[opt.key] ?? ''}
                onChange={(e) => handleFieldChange(opt.key, e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0a0c1d] border border-purple-500/25 rounded-lg text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
              />
            </div>
          );
        })}
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-bold border ${
          remaining === 0 && safeTarget > 0
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
            : remaining > 0
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
              : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
        }`}
      >
        <span>Asignado: {formatCOP(parsed.totalAssigned)}</span>
        <span>
          {remaining === 0
            ? 'Cuadrado exacto'
            : remaining > 0
              ? `Faltan ${formatCOP(remaining)}`
              : `Excede por ${formatCOP(Math.abs(remaining))}`}
        </span>
      </div>

      {parsed.credito > 0 && !hasClient && (
        <p className="text-[11px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
          {creditHint}
        </p>
      )}
    </div>
  );
}
