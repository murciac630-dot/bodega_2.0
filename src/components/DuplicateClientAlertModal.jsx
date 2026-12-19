import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  MapPin,
  Phone,
  UserCheck,
  UserPlus,
  X
} from 'lucide-react';
import { formatCOP } from '../utils';

export default function DuplicateClientAlertModal({
  isOpen,
  onClose,
  candidate,
  matches = [],
  onSelectExisting,
  onConfirmCreateNew,
  busy = false,
  existingActionLabel = 'Sí, es este mismo cliente'
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) {
        event.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, busy, onClose]);

  if (!isOpen || !matches.length) return null;

  const content = (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Posible cliente duplicado detectado"
    >
      <div className="bg-[#0f1229] text-slate-100 rounded-2xl shadow-2xl shadow-black/70 w-full max-w-xl overflow-hidden my-8 border border-amber-400/45">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-400/25 bg-amber-500/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-amber-100 leading-tight">
                Posible cliente ya registrado
              </h3>
              <p className="text-[11px] text-amber-200/80 mt-0.5">
                {matches.length === 1
                  ? 'Encontramos 1 contacto existente con datos coincidentes.'
                  : `Encontramos ${matches.length} contactos existentes con datos coincidentes.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Cerrar alerta"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-amber-500/20 disabled:opacity-50 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[78vh] overflow-y-auto space-y-4 text-xs">
          <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Datos que intentas registrar
            </p>
            <p className="text-sm font-bold text-white">{candidate?.nombre || 'Sin nombre'}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300">
              {candidate?.telefono && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-amber-300" />
                  {candidate.telefono}
                </span>
              )}
              {candidate?.direccion && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-purple-300" />
                  {candidate.direccion}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              {matches.length === 1
                ? 'Contacto ya existente en el sistema'
                : 'Contactos ya existentes en el sistema'}
            </p>

            {matches.map(({ client, reasons, matchedPhone }) => {
              const debt = Math.max(0, Math.round(Number(client.saldoCxC) || 0));
              const favor = Math.max(0, Math.round(Number(client.saldoAFavor) || 0));

              return (
                <div
                  key={client.id}
                  className="bg-[#141836] border border-amber-400/35 rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-white break-words">
                        {client.nombre}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {reasons.map((reason) => (
                          <span
                            key={reason}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              matchedPhone && reason.toLowerCase().includes('teléf')
                                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                                : 'bg-purple-500/20 text-purple-200 border-purple-400/40'
                            }`}
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSelectExisting?.(client)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition shrink-0"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {existingActionLabel}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      {client.telefono || 'Sin teléfono'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {client.direccion || 'Sin dirección'}
                    </span>
                  </div>

                  {(debt > 0 || favor > 0) && (
                    <div className="flex flex-wrap gap-2 pt-1 border-t border-purple-500/15">
                      {debt > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-200 font-semibold">
                          Saldo pendiente CxC: {formatCOP(debt)}
                        </span>
                      )}
                      {favor > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 font-semibold">
                          Saldo a favor: {formatCOP(favor)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="bg-[#161a38]/80 border border-purple-500/20 rounded-xl p-3 text-slate-300 leading-relaxed">
            Si corresponde al mismo contacto, elige{' '}
            <strong className="text-emerald-300">{existingActionLabel}</strong> para evitar
            duplicar su historial y saldos. Si realmente es otra persona o negocio distinto,
            confírmalo abajo para crearlo como nuevo cliente.
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-300 bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/20 disabled:opacity-50 transition"
            >
              Volver a editar datos
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirmCreateNew}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-50 transition"
            >
              <UserPlus className="w-4 h-4" />
              {busy ? 'Creando cliente...' : 'Es un cliente diferente — Crear nuevo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
