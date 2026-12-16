import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react';

export function FercoLogo({ size = 'md', showText = true, centered = false }) {
  const gradId = useId();
  const dims =
    size === 'lg' ? 'w-24 h-24' : size === 'sm' ? 'w-9 h-9' : 'w-11 h-11';

  return (
    <div
      className={`flex ${
        centered ? 'flex-col items-center text-center' : 'items-center'
      } gap-3`}
    >
      <div
        className={`${dims} relative rounded-2xl overflow-hidden shrink-0 border border-purple-500/30 shadow-lg shadow-purple-900/40 bg-[#0f1229] flex items-center justify-center`}
      >
        <svg
          viewBox="0 0 100 100"
          className="w-full h-full"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1e1b4b" />
              <stop offset="45%" stopColor="#7c3aed" />
              <stop offset="100%" stopColor="#f97316" />
            </linearGradient>
          </defs>
          <path
            d="M50 6 C72 6 88 14 90 28 C92 56 76 80 50 94 C24 80 8 56 10 28 C12 14 28 6 50 6 Z"
            fill={`url(#${gradId})`}
            stroke="#a855f7"
            strokeWidth="2.5"
          />
          <circle cx="26" cy="30" r="1.5" fill="#fff" opacity="0.85" />
          <circle cx="76" cy="26" r="1.2" fill="#fbbf24" opacity="0.9" />
          <circle cx="22" cy="54" r="1" fill="#e9d5ff" opacity="0.7" />
          <path
            d="M41 22 H59 V27 H56 V40 C65 44 70 53 68 63 C66 72 58 78 50 78 C42 78 34 72 32 63 C30 53 35 44 44 40 V27 H41 Z"
            fill="none"
            stroke="#ffffff"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path
            d="M38 59 C43 55 53 63 62 58 C61 67 56 72 50 72 C44 72 39 67 38 59 Z"
            fill="#ffffff"
          />
          <circle cx="48" cy="48" r="2.2" fill="#ffffff" />
          <circle cx="54" cy="43" r="1.5" fill="#ffffff" />
        </svg>
      </div>
      {showText && (
        <div>
          <h1
            className={`font-black tracking-wider text-white leading-none ${
              size === 'lg' ? 'text-2xl mt-1' : size === 'sm' ? 'text-sm' : 'text-base'
            }`}
          >
            FERCO{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-orange-400">
              FARMA
            </span>
          </h1>
          <p
            className={`text-slate-400 font-medium tracking-wide ${
              size === 'lg' ? 'text-xs mt-1.5' : 'text-[10px] mt-0.5'
            }`}
          >
            productos certificados por la NASA
          </p>
        </div>
      )}
    </div>
  );
}

export function Toast({ toast, onClose }) {
  if (!toast) return null;
  const bg =
    toast.type === 'error'
      ? 'bg-rose-600/95 border-rose-400/40'
      : toast.type === 'warning'
        ? 'bg-amber-600/95 border-amber-400/40'
        : 'bg-purple-600/95 border-purple-400/40';

  const content = (
    <div
      className="fixed top-4 left-4 right-4 sm:left-auto sm:right-4 z-[9999] sm:max-w-sm pointer-events-none"
      role="status"
      aria-live="polite"
    >
      <div
        className={`${bg} pointer-events-auto backdrop-blur-md border text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 text-sm font-medium`}
      >
        {toast.type === 'error' ? (
          <XCircle className="w-5 h-5 shrink-0" />
        ) : toast.type === 'warning' ? (
          <AlertTriangle className="w-5 h-5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-5 h-5 shrink-0" />
        )}
        <span className="flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar notificación"
          className="opacity-80 hover:opacity-100 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}

export function Modal({ isOpen, onClose, title, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`bg-[#0f1229] text-slate-100 rounded-2xl shadow-2xl shadow-purple-950/50 w-full ${maxWidth} overflow-hidden my-8 border border-purple-500/25`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-purple-500/20 bg-[#161a38]/80">
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-purple-500/20 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirmar',
  busy = false,
  danger = true
}) {
  return (
    <Modal isOpen={isOpen} onClose={busy ? undefined : onClose} title={title}>
      <p className="text-sm text-slate-300 mb-5 leading-relaxed">{message}</p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-300 bg-[#161a38] hover:bg-[#1e234a] disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`px-4 py-2 rounded-xl text-sm font-bold text-white disabled:opacity-50 ${
            danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-purple-600 hover:bg-purple-500'
          }`}
        >
          {busy ? 'Procesando...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function StatusBadge({ status }) {
  const styles = {
    Pendiente: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'En Ruta': 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    Entregado: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Anulado: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
  };
  return (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-700/40 text-slate-300 border-slate-600'
      }`}
    >
      {status}
    </span>
  );
}

export function KpiCard({ title, value, subtitle, icon: Icon, accent }) {
  const colors = {
    purple: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
    indigo: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
    orange: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
    emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    violet: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
    rose: 'bg-rose-500/20 text-rose-300 border-rose-500/30'
  };
  return (
    <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 hover:border-purple-500/40 transition shadow-lg shadow-black/20">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{title}</p>
          <p className="text-2xl font-black text-white mt-1 truncate">{value}</p>
        </div>
        <div className={`p-2.5 rounded-xl border shrink-0 ${colors[accent]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
      <p className="text-xs text-slate-400 mt-2.5 truncate">{subtitle}</p>
    </div>
  );
}

export class ViewErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado al cargar esta vista.'
    };
  }

  componentDidCatch(error, info) {
    console.error('Error en vista:', this.props.viewName || 'desconocida', error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-[#0f1229] border border-rose-500/35 rounded-2xl p-6 text-center space-y-3 max-w-lg mx-auto my-10 shadow-xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-extrabold text-white">
            No se pudo cargar {this.props.viewName || 'esta sección'}
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            {this.state.errorMessage || 'Ocurrió un problema temporal al renderizar la vista.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e234a] text-slate-200 border border-purple-500/25 text-xs font-semibold transition"
            >
              Recargar app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

