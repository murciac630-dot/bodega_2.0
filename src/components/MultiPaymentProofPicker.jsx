import React from 'react';
import { Camera, Plus, X } from 'lucide-react';
import {
  MAX_PAYMENT_PROOFS_PER_ORDER,
  compressPaymentProofImage
} from '../utils/imageProof';

export default function MultiPaymentProofPicker({
  proofUrls = [],
  onChange,
  compressing = false,
  onCompressingChange,
  existingCount = 0,
  maxTotal = MAX_PAYMENT_PROOFS_PER_ORDER,
  required = false,
  label = 'Soporte fotográfico de transferencia',
  helperText = '',
  accent = 'purple',
  showToast
}) {
  const safeUrls = Array.isArray(proofUrls) ? proofUrls : [];
  const remainingSlots = Math.max(0, maxTotal - existingCount - safeUrls.length);

  const handleFilesSelected = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    if (remainingSlots <= 0) {
      showToast?.(`Máximo ${maxTotal} soportes por pedido`, 'warning');
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      showToast?.(
        `Solo se agregaron ${remainingSlots} imagen(es) (máximo ${maxTotal} soportes por pedido)`,
        'warning'
      );
    }

    onCompressingChange?.(true);
    try {
      const compressed = [];
      let failedCount = 0;
      let lastError = '';
      for (const file of filesToProcess) {
        try {
          const { dataUrl } = await compressPaymentProofImage(file);
          compressed.push(dataUrl);
        } catch (err) {
          failedCount += 1;
          lastError = err?.message || 'Error procesando fotografía';
        }
      }

      if (compressed.length > 0) {
        onChange?.([...safeUrls, ...compressed]);
        showToast?.(
          compressed.length === 1
            ? 'Soporte fotográfico agregado'
            : `${compressed.length} soportes fotográficos agregados`
        );
      }
      if (failedCount > 0) {
        showToast?.(
          failedCount === 1
            ? lastError
            : `${failedCount} imagen(es) no se pudieron procesar: ${lastError}`,
          'warning'
        );
      }
    } finally {
      onCompressingChange?.(false);
    }
  };

  const handleRemoveAt = (idx) => {
    onChange?.(safeUrls.filter((_, i) => i !== idx));
  };

  const borderCls =
    accent === 'cyan'
      ? 'bg-[#0f1229] border-cyan-500/35'
      : 'bg-[#161a38] border-purple-500/30';
  const titleCls = accent === 'cyan' ? 'text-cyan-200' : 'text-purple-200';
  const dropzoneCls =
    accent === 'cyan'
      ? 'bg-[#161a38] hover:bg-purple-600/20 border-cyan-400/50 text-cyan-100'
      : 'bg-[#0f1229] hover:bg-purple-600/20 border-purple-500/40 text-purple-200';

  return (
    <div className={`border rounded-xl p-3 space-y-2.5 text-xs ${borderCls}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`font-bold flex items-center gap-1.5 ${titleCls}`}>
          <Camera className="w-4 h-4 text-orange-400 shrink-0" />
          <span>
            {label}{' '}
            {required ? (
              <span className="text-rose-400 font-black">*</span>
            ) : (
              <span className="text-slate-400 font-semibold">(Opcional)</span>
            )}
          </span>
        </span>
        {safeUrls.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {safeUrls.length} {safeUrls.length === 1 ? 'nuevo' : 'nuevos'}
            </span>
            <button
              type="button"
              onClick={() => onChange?.([])}
              className="text-rose-300 hover:text-rose-200 inline-flex items-center gap-0.5 font-semibold"
            >
              <X className="w-3.5 h-3.5" /> Limpiar
            </button>
          </div>
        )}
      </div>

      {existingCount > 0 && (
        <p className="text-[11px] text-cyan-200/90 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-2.5 py-1.5">
          Este pedido ya tiene <strong>{existingCount}</strong>{' '}
          {existingCount === 1 ? 'soporte cargado' : 'soportes cargados'}. Los que adjuntes ahora se agregarán sin borrar los anteriores.
        </p>
      )}

      {helperText && <p className="text-[11px] text-amber-200/90 font-medium">{helperText}</p>}

      {safeUrls.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {safeUrls.map((url, idx) => (
            <div
              key={`${idx}_${url.slice(0, 28)}`}
              className="relative group rounded-lg overflow-hidden border border-purple-500/30 bg-black/40 p-1 flex flex-col items-center"
            >
              <span className="absolute top-1.5 left-1.5 text-[10px] font-black px-1.5 py-0.5 rounded bg-black/75 text-white">
                #{existingCount + idx + 1}
              </span>
              <button
                type="button"
                onClick={() => handleRemoveAt(idx)}
                title="Quitar soporte"
                className="absolute top-1.5 right-1.5 p-1 rounded-md bg-rose-600/90 hover:bg-rose-500 text-white shadow"
              >
                <X className="w-3 h-3" />
              </button>
              <img
                src={url}
                alt={`Soporte de pago ${existingCount + idx + 1}`}
                className="h-24 w-full object-contain rounded"
              />
            </div>
          ))}
        </div>
      )}

      {remainingSlots > 0 ? (
        <label
          className={`flex items-center justify-center gap-1.5 w-full text-center py-2.5 px-3 rounded-lg border border-dashed font-semibold cursor-pointer transition ${dropzoneCls} ${
            compressing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>
            {compressing
              ? 'Procesando fotografía(s)...'
              : safeUrls.length > 0
                ? `Agregar otro soporte (puedes subir hasta ${remainingSlots} más)`
                : 'Adjuntar uno o más soportes de pago'}
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            disabled={compressing}
            className="hidden"
          />
        </label>
      ) : (
        <p className="text-[11px] text-slate-400 text-center">
          Límite máximo de {maxTotal} soportes alcanzado para este pedido.
        </p>
      )}
    </div>
  );
}
