import React, { useEffect, useState } from 'react';
import { Check, Compass, MapPin, Navigation, RotateCcw } from 'lucide-react';
import { Modal } from './ui';
import {
  getAvailableNavigationApps,
  isShortenedOpaqueMapUrlWithoutAddress
} from '../utils';

const APP_BADGE_STYLES = {
  google_maps: {
    ring: 'border-emerald-400/70 bg-emerald-500/15',
    iconBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
  },
  waze: {
    ring: 'border-cyan-400/70 bg-cyan-500/15',
    iconBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40'
  },
  apple_maps: {
    ring: 'border-purple-400/70 bg-purple-500/15',
    iconBg: 'bg-purple-500/20 text-purple-200 border-purple-400/40'
  }
};

export default function NavigationAppPickerModal({
  isOpen,
  onClose,
  isAppleDevice = false,
  preferredApp = null,
  order = null,
  onSelectOnce,
  onSelectAlways,
  onClearPreference
}) {
  const availableApps = getAvailableNavigationApps(isAppleDevice);
  const [selectedApp, setSelectedApp] = useState(preferredApp || 'google_maps');

  useEffect(() => {
    if (!isOpen) return;
    const validIds = new Set(availableApps.map((a) => a.id));
    setSelectedApp(preferredApp && validIds.has(preferredApp) ? preferredApp : 'google_maps');
  }, [isOpen, preferredApp, isAppleDevice]);

  const isSettingsOnly = !order;
  const showOpaqueLinkNotice =
    Boolean(order) &&
    selectedApp !== 'google_maps' &&
    isShortenedOpaqueMapUrlWithoutAddress(order.ubicacionUrl, order.clienteDireccion);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isSettingsOnly ? 'App predeterminada para rutas' : '¿Con qué app deseas ir a la ruta?'}
    >
      <div className="space-y-4 text-xs">
        {order ? (
          <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-1">
            <p className="font-bold text-white flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="truncate">
                {order.consecutivo ? `${order.consecutivo} · ` : ''}
                {order.clienteNombre || 'Cliente'}
              </span>
            </p>
            {order.clienteDireccion && (
              <p className="text-[11px] text-slate-300 break-words">{order.clienteDireccion}</p>
            )}
          </div>
        ) : (
          <p className="text-slate-300 leading-relaxed">
            Elige la aplicación que prefieres usar al abrir rutas de entrega en este dispositivo.
            Puedes cambiarla o volver a preguntar en cada pedido cuando quieras.
          </p>
        )}

        <div className="space-y-2">
          {availableApps.map((app) => {
            const isSelected = selectedApp === app.id;
            const isSavedDefault = preferredApp === app.id;
            const style = APP_BADGE_STYLES[app.id] || APP_BADGE_STYLES.google_maps;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => setSelectedApp(app.id)}
                className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                  isSelected
                    ? `${style.ring} text-white shadow-md`
                    : 'bg-[#161a38] border-purple-500/20 text-slate-200 hover:border-purple-400/45'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${style.iconBg}`}
                  >
                    {app.id === 'waze' ? (
                      <Compass className="w-5 h-5" />
                    ) : app.id === 'apple_maps' ? (
                      <MapPin className="w-5 h-5" />
                    ) : (
                      <Navigation className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-white">{app.label}</span>
                      {isSavedDefault && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/25 text-purple-200 border border-purple-400/35">
                          Predeterminada
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300/85 mt-0.5">{app.description}</p>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-emerald-500 border-emerald-400 text-white'
                      : 'border-slate-500/60'
                  }`}
                >
                  {isSelected && <Check className="w-3.5 h-3.5" />}
                </div>
              </button>
            );
          })}
        </div>

        {showOpaqueLinkNotice && (
          <div className="bg-amber-500/10 border border-amber-400/35 rounded-xl p-2.5 text-[11px] text-amber-100 leading-snug">
            Este pedido solo tiene un enlace corto de Google Maps sin dirección escrita; al abrirlo se
            usará el enlace original guardado.
          </div>
        )}

        {isSettingsOnly ? (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectAlways?.(selectedApp)}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white text-sm font-black shadow-lg transition"
            >
              Usar siempre {availableApps.find((a) => a.id === selectedApp)?.label || 'Google Maps'}
            </button>
            <button
              type="button"
              onClick={() => onClearPreference?.()}
              className="w-full py-2.5 px-4 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/25 text-slate-200 font-bold inline-flex items-center justify-center gap-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Preguntar cada vez que abra una ruta
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSelectOnce?.(selectedApp)}
                className="py-3 px-3 rounded-xl bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/35 text-white font-bold text-xs transition"
              >
                Solo esta vez
              </button>
              <button
                type="button"
                onClick={() => onSelectAlways?.(selectedApp)}
                className="py-3 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white font-black text-xs shadow-lg transition"
              >
                Usar siempre
              </button>
            </div>
            {preferredApp && (
              <button
                type="button"
                onClick={() => onClearPreference?.()}
                className="w-full py-2 text-[11px] font-semibold text-slate-400 hover:text-slate-200 inline-flex items-center justify-center gap-1.5 transition"
              >
                <RotateCcw className="w-3 h-3" /> Quitar predeterminada (preguntar siempre)
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
