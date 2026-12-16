import React, { useEffect, useState } from 'react';
import { Download, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { getDoc } from 'firebase/firestore';
import { getDocRef } from '../firebase';
import { formatDateTime, formatFirestoreError } from '../utils';
import { isValidProofDataUrl } from '../utils/imageProof';
import { Modal } from './ui';

export default function PaymentProofModal({
  isOpen,
  onClose,
  order,
  entityLabel = 'Cliente',
  showToast
}) {
  const [proof, setProof] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !order?.id) {
      setProof(null);
      setErrorMsg('');
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    setProof(null);

    getDoc(getDocRef('paymentProofs', order.id))
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setErrorMsg('No se encontró soporte fotográfico registrado para este registro.');
          setLoading(false);
          return;
        }
        const data = snap.data();
        if (!isValidProofDataUrl(data?.dataUrl)) {
          setErrorMsg('El soporte almacenado no tiene un formato de imagen válido.');
          setLoading(false);
          return;
        }
        setProof({ id: snap.id, ...data });
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = formatFirestoreError(err, 'No fue posible cargar el soporte de pago');
        setErrorMsg(msg);
        setLoading(false);
        showToast?.(msg, 'error');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, order?.id, showToast]);

  if (!order) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Soporte de Pago · ${order.consecutivo || ''}`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 text-xs text-slate-300 space-y-1">
          <p>
            <strong className="text-white">{order.entityLabel || entityLabel}:</strong>{' '}
            {order.clienteNombre || 'Mostrador'}
          </p>
          {order.medioPago && (
            <p>
              <strong className="text-white">Medio de pago:</strong> {order.medioPago}
            </p>
          )}
          {proof && (
            <p>
              <strong className="text-white">Subido por:</strong> {proof.subidoPor || '-'} ·{' '}
              {formatDateTime(proof.fecha)}
            </p>
          )}
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
            <RefreshCw className="w-6 h-6 text-purple-400 animate-spin" />
            <span>Cargando fotografía de soporte...</span>
          </div>
        ) : errorMsg ? (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-6 text-center text-xs text-rose-200 space-y-2">
            <ImageIcon className="w-7 h-7 text-rose-300 mx-auto" />
            <p>{errorMsg}</p>
          </div>
        ) : proof ? (
          <div className="space-y-3">
            <div className="bg-black/40 border border-purple-500/25 rounded-2xl p-2 flex justify-center">
              <img
                src={proof.dataUrl}
                alt={`Soporte de transferencia ${order.consecutivo || ''}`}
                className="max-h-[60vh] w-auto rounded-xl object-contain"
              />
            </div>
            <div className="flex justify-end">
              <a
                href={proof.dataUrl}
                download={`Soporte_${order.consecutivo || order.id}.jpg`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold"
              >
                <Download className="w-4 h-4" /> Descargar soporte
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
