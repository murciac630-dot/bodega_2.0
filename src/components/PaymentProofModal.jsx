import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { getDoc } from 'firebase/firestore';
import { getDocRef } from '../firebase';
import { formatDateTime, formatFirestoreError } from '../utils';
import { getOrderProofIds, isValidProofDataUrl } from '../utils/imageProof';
import { Modal } from './ui';

export default function PaymentProofModal({
  isOpen,
  onClose,
  order,
  entityLabel = 'Cliente',
  showToast
}) {
  const [proofs, setProofs] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const orderIdsKey = (() => {
    if (!order) return '';
    const ids = getOrderProofIds(order);
    const list = ids.length > 0 ? ids : order.id ? [order.id] : [];
    return list.join('|');
  })();

  useEffect(() => {
    if (!isOpen || !orderIdsKey) {
      setProofs([]);
      setActiveIndex(0);
      setErrorMsg('');
      setLoading(false);
      return undefined;
    }

    const targetIds = orderIdsKey.split('|').filter(Boolean);
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    setProofs([]);
    setActiveIndex(0);

    Promise.all(
      targetIds.map((proofId) =>
        getDoc(getDocRef('paymentProofs', proofId))
          .then((snap) => ({ proofId, snap, err: null }))
          .catch((err) => ({ proofId, snap: null, err }))
      )
    ).then((results) => {
      if (cancelled) return;
      const valid = [];
      let firstErr = null;
      for (const item of results) {
        if (item.err) {
          if (!firstErr) firstErr = item.err;
          continue;
        }
        if (item.snap?.exists()) {
          const data = item.snap.data();
          if (isValidProofDataUrl(data?.dataUrl)) {
            valid.push({ id: item.snap.id, ...data });
          }
        }
      }

      if (valid.length === 0) {
        if (firstErr) {
          const msg = formatFirestoreError(firstErr, 'No fue posible cargar el soporte de pago');
          setErrorMsg(msg);
          showToast?.(msg, 'error');
        } else {
          setErrorMsg('No se encontró soporte fotográfico válido registrado para este registro.');
        }
      } else {
        setProofs(valid);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, orderIdsKey, showToast]);

  if (!order) return null;

  const safeIndex = proofs.length > 0 ? Math.min(activeIndex, proofs.length - 1) : 0;
  const activeProof = proofs[safeIndex] || null;
  const hasMultiple = proofs.length > 1;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${hasMultiple ? 'Soportes de Pago' : 'Soporte de Pago'} · ${order.consecutivo || ''}`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 text-xs text-slate-300 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p>
              <strong className="text-white">{order.entityLabel || entityLabel}:</strong>{' '}
              {order.clienteNombre || 'Mostrador'}
            </p>
            {proofs.length > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 border border-purple-500/30 shrink-0">
                {proofs.length} {proofs.length === 1 ? 'soporte' : 'soportes'}
              </span>
            )}
          </div>
          {order.medioPago && (
            <p>
              <strong className="text-white">Medio de pago:</strong> {order.medioPago}
            </p>
          )}
          {activeProof && (
            <p>
              <strong className="text-white">
                {hasMultiple ? `Soporte #${safeIndex + 1} subido por:` : 'Subido por:'}
              </strong>{' '}
              {activeProof.subidoPor || '-'} · {formatDateTime(activeProof.fecha)}
            </p>
          )}
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
            <RefreshCw className="w-6 h-6 text-purple-400 animate-spin" />
            <span>Cargando fotografía(s) de soporte...</span>
          </div>
        ) : errorMsg ? (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-6 text-center text-xs text-rose-200 space-y-2">
            <ImageIcon className="w-7 h-7 text-rose-300 mx-auto" />
            <p>{errorMsg}</p>
          </div>
        ) : activeProof ? (
          <div className="space-y-3">
            <div className="relative bg-black/40 border border-purple-500/25 rounded-2xl p-2 flex justify-center items-center">
              {hasMultiple && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => (prev - 1 + proofs.length) % proofs.length)
                  }
                  aria-label="Soporte anterior"
                  className="absolute left-2 z-10 p-2 rounded-full bg-black/70 hover:bg-purple-600/80 text-white border border-purple-400/40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
              <img
                src={activeProof.dataUrl}
                alt={`Soporte de transferencia ${safeIndex + 1} · ${order.consecutivo || ''}`}
                className="max-h-[56vh] w-auto rounded-xl object-contain"
              />
              {hasMultiple && (
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % proofs.length)}
                  aria-label="Siguiente soporte"
                  className="absolute right-2 z-10 p-2 rounded-full bg-black/70 hover:bg-purple-600/80 text-white border border-purple-400/40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>

            {hasMultiple && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {proofs.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`relative shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 bg-black/40 p-0.5 transition ${
                      idx === safeIndex
                        ? 'border-orange-400 ring-2 ring-orange-400/40'
                        : 'border-purple-500/25 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={item.dataUrl}
                      alt={`Miniatura soporte ${idx + 1}`}
                      className="w-full h-full object-cover rounded-lg"
                    />
                    <span className="absolute bottom-0.5 right-0.5 text-[10px] font-black px-1 rounded bg-black/75 text-white">
                      #{idx + 1}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              {hasMultiple ? (
                <span className="text-xs font-semibold text-slate-400">
                  Viendo soporte {safeIndex + 1} de {proofs.length}
                </span>
              ) : (
                <span />
              )}
              <a
                href={activeProof.dataUrl}
                download={`Soporte_${order.consecutivo || order.id}${hasMultiple ? `_p${safeIndex + 1}` : ''}.jpg`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold"
              >
                <Download className="w-4 h-4" />{' '}
                {hasMultiple ? `Descargar soporte #${safeIndex + 1}` : 'Descargar soporte'}
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
