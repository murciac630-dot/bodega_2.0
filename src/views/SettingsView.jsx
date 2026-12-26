import React, { useEffect, useState } from 'react';
import { Clock, Crosshair, MapPin, ShieldCheck } from 'lucide-react';
import { setDoc } from 'firebase/firestore';
import { getDocRef } from '../firebase';
import {
  DEFAULT_DAILY_SALES_GOAL,
  DEFAULT_DISPATCH_CENTER,
  DEFAULT_DISPATCHER_HOURLY_RATE,
  DEFAULT_INACTIVITY_MINUTES,
  formatFirestoreError
} from '../utils';
import {
  captureCurrentPosition,
  getDispatchCenter,
  logSystemActivity
} from '../utils/activityLog';

export default function SettingsView({ config, activeOperator, showToast }) {
  const initialCenter = getDispatchCenter(config);
  const [nombreBodega, setNombreBodega] = useState(config.nombreBodega || 'FERCO FARMA');
  const [pctOp, setPctOp] = useState(config.porcentajeOperativo ?? 60);
  const [tarifaTurnoNoche, setTarifaTurnoNoche] = useState(config.tarifaTurnoNoche ?? 50000);
  const [tarifaTurnoMadrugada, setTarifaTurnoMadrugada] = useState(
    config.tarifaTurnoMadrugada ?? 70000
  );
  const [tarifaHoraDespachador, setTarifaHoraDespachador] = useState(
    config.tarifaHoraDespachador ?? DEFAULT_DISPATCHER_HOURLY_RATE
  );
  const [metaVentasDiaria, setMetaVentasDiaria] = useState(
    config.metaVentasDiaria ?? DEFAULT_DAILY_SALES_GOAL
  );
  const [nitBodega, setNitBodega] = useState(config.nitBodega || '');
  const [telefonoBodega, setTelefonoBodega] = useState(config.telefonoBodega || '');
  const [direccionBodega, setDireccionBodega] = useState(
    config.direccionBodega || DEFAULT_DISPATCH_CENTER.direccion
  );
  const [pieComprobante, setPieComprobante] = useState(config.pieComprobante || '');
  const [bodegaLat, setBodegaLat] = useState(String(initialCenter.lat));
  const [bodegaLng, setBodegaLng] = useState(String(initialCenter.lng));
  const [radioCentroDespachoMetros, setRadioCentroDespachoMetros] = useState(
    String(initialCenter.radioMetros)
  );
  const [inactividadMinutos, setInactividadMinutos] = useState(
    String(config.inactividadMinutos ?? DEFAULT_INACTIVITY_MINUTES)
  );
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const center = getDispatchCenter(config);
    setNombreBodega(config.nombreBodega || 'FERCO FARMA');
    setPctOp(config.porcentajeOperativo ?? 60);
    setTarifaTurnoNoche(config.tarifaTurnoNoche ?? 50000);
    setTarifaTurnoMadrugada(config.tarifaTurnoMadrugada ?? 70000);
    setTarifaHoraDespachador(config.tarifaHoraDespachador ?? DEFAULT_DISPATCHER_HOURLY_RATE);
    setMetaVentasDiaria(config.metaVentasDiaria ?? DEFAULT_DAILY_SALES_GOAL);
    setNitBodega(config.nitBodega || '');
    setTelefonoBodega(config.telefonoBodega || '');
    setDireccionBodega(config.direccionBodega || DEFAULT_DISPATCH_CENTER.direccion);
    setPieComprobante(config.pieComprobante || '');
    setBodegaLat(String(center.lat));
    setBodegaLng(String(center.lng));
    setRadioCentroDespachoMetros(String(center.radioMetros));
    setInactividadMinutos(String(config.inactividadMinutos ?? DEFAULT_INACTIVITY_MINUTES));
  }, [config]);

  const handleUseCurrentGps = async () => {
    setLocating(true);
    try {
      const res = await captureCurrentPosition({ timeoutMs: 8000 });
      if (!res.coords) {
        return showToast(
          'No se pudo obtener el GPS actual. Verifica permisos de ubicación del navegador.',
          'warning'
        );
      }
      setBodegaLat(String(Number(res.coords.lat.toFixed(7))));
      setBodegaLng(String(Number(res.coords.lng.toFixed(7))));
      showToast('Coordenadas GPS del Centro de Despachos actualizadas');
    } finally {
      setLocating(false);
    }
  };

  const handleSaveConfig = async (event) => {
    event.preventDefault();
    const cleanName = nombreBodega.trim();
    if (!cleanName) {
      return showToast('El nombre de la bodega es obligatorio', 'warning');
    }
    const parsedLat = Number(bodegaLat);
    const parsedLng = Number(bodegaLng);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      return showToast('La latitud debe estar entre -90 y 90', 'warning');
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      return showToast('La longitud debe estar entre -180 y 180', 'warning');
    }

    const op = Math.round(Math.min(100, Math.max(0, Number(pctOp) || 0)));
    const noche = Math.max(0, Math.round(Number(tarifaTurnoNoche) || 0));
    const madrugada = Math.max(0, Math.round(Number(tarifaTurnoMadrugada) || 0));
    const horaDespachador = Math.max(0, Math.round(Number(tarifaHoraDespachador) || 0));
    const metaDiaria = Math.max(
      0,
      Math.round(Number(metaVentasDiaria) || DEFAULT_DAILY_SALES_GOAL)
    );
    const radio = Math.round(
      Math.min(5000, Math.max(20, Number(radioCentroDespachoMetros) || DEFAULT_DISPATCH_CENTER.radioMetros))
    );
    const inact = Math.round(
      Math.min(240, Math.max(1, Number(inactividadMinutos) || DEFAULT_INACTIVITY_MINUTES))
    );
    const cleanDir = direccionBodega.trim() || DEFAULT_DISPATCH_CENTER.direccion;

    setSaving(true);
    try {
      const nextPatch = {
        nombreBodega: cleanName,
        porcentajeOperativo: op,
        porcentajeUtilidad: 100 - op,
        tarifaTurnoNoche: noche,
        tarifaTurnoMadrugada: madrugada,
        tarifaHoraDespachador: horaDespachador,
        metaVentasDiaria: metaDiaria,
        nitBodega: nitBodega.trim(),
        telefonoBodega: telefonoBodega.trim(),
        direccionBodega: cleanDir,
        pieComprobante: pieComprobante.trim(),
        bodegaLat: Number(parsedLat.toFixed(7)),
        bodegaLng: Number(parsedLng.toFixed(7)),
        radioCentroDespachoMetros: radio,
        inactividadMinutos: inact
      };
      const hasSettingsChanges = Object.entries(nextPatch).some(
        ([key, val]) => (config?.[key] ?? '') !== val
      );
      if (!hasSettingsChanges) {
        showToast('No se detectaron cambios en la configuración', 'warning');
        setSaving(false);
        return;
      }
      await setDoc(getDocRef('config', 'settings'), nextPatch, { merge: true });
      if (activeOperator) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'CONFIG_ACTUALIZADA',
          categoria: 'CONFIGURACION',
          descripcion: `Configuración actualizada · Centro: ${cleanDir} (${radio} m) · Inactividad: ${inact} min`,
          referenciaId: 'settings',
          config: nextPatch
        });
      }
      showToast('Configuración general actualizada');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error guardando configuración'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <form
        onSubmit={handleSaveConfig}
        className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/25 space-y-6"
      >
        <div>
          <h3 className="font-bold text-xl text-white">Configuración General del ERP</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Reparto financiero, tarifas de turnos de domiciliarios y datos del comprobante de compra.
          </p>
        </div>

        <div className="space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-purple-300">
            Reparto Financiero
          </h4>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Nombre de la Bodega
            </label>
            <input
              value={nombreBodega}
              onChange={(e) => setNombreBodega(e.target.value)}
              required
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-2">
              Porcentaje del Margen para Costos Operativos:{' '}
              <strong className="text-orange-400">{pctOp}%</strong> — Utilidades:{' '}
              <strong className="text-emerald-400">{100 - pctOp}%</strong>
            </label>
            <input
              type="range"
              min="0"
              max="100"
              value={pctOp}
              onChange={(e) => setPctOp(Number(e.target.value))}
              className="w-full accent-orange-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-emerald-300 block mb-1">
              Meta mínima diaria de ventas / ingresos (COP · jornada 24 h desde 8:00 a. m.)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              step="10000"
              value={metaVentasDiaria}
              onChange={(e) => setMetaVentasDiaria(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-emerald-500/35 rounded-xl text-sm text-white"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Activa desde el 22/12/2026 a las 8:00 a. m. Al superar este valor en una jornada de 24 horas (sumando todos los medios de pago), se notifica al Administrador.
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-purple-500/15 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-orange-300">
            Tarifas Base de Nómina (COP)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Domi · 18:00 a 23:59 ($)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={tarifaTurnoNoche}
                onChange={(e) => setTarifaTurnoNoche(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Domi · 00:00 a 06:00 ($)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={tarifaTurnoMadrugada}
                onChange={(e) => setTarifaTurnoMadrugada(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-purple-300 block mb-1">
                Despachador · Valor Hora ($/h)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="100"
                value={tarifaHoraDespachador}
                onChange={(e) => setTarifaHoraDespachador(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/35 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            El pago al despachador se calcula por hora trabajada dentro de su horario programado en la Malla de Turnos (defecto: $10.000/h).
          </p>
        </div>

        <div className="space-y-3 border-t border-purple-500/15 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
            Encabezado y Pie de Comprobante (Opcional)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">NIT / Documento</label>
              <input
                value={nitBodega}
                onChange={(e) => setNitBodega(e.target.value)}
                placeholder="Ej: 900123456-7"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Teléfono</label>
              <input
                value={telefonoBodega}
                onChange={(e) => setTelefonoBodega(e.target.value)}
                placeholder="Ej: 300 123 4567"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Dirección del Centro de Despachos
            </label>
            <input
              value={direccionBodega}
              onChange={(e) => setDireccionBodega(e.target.value)}
              placeholder="Cl. 3 Oe. #27-45"
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Nota al pie del comprobante
            </label>
            <input
              value={pieComprobante}
              onChange={(e) => setPieComprobante(e.target.value)}
              placeholder="Documento informativo de entrega / comprobante de compra."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
        </div>

        <div className="space-y-3 border-t border-purple-500/15 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" /> Centro de Despachos (Referencia GPS)
            </h4>
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locating || saving}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {locating ? 'Obteniendo GPS...' : 'Usar mi GPS actual'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Referencia geográfica para validar la distancia del domiciliario cuando inicia turno o sale a ruta desde{' '}
            <strong className="text-slate-200">{direccionBodega || DEFAULT_DISPATCH_CENTER.direccion}</strong>.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Latitud</label>
              <input
                type="number"
                step="any"
                value={bodegaLat}
                onChange={(e) => setBodegaLat(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Longitud</label>
              <input
                type="number"
                step="any"
                value={bodegaLng}
                onChange={(e) => setBodegaLng(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Radio Geocerca (metros)
              </label>
              <input
                type="number"
                min="20"
                max="5000"
                step="10"
                value={radioCentroDespachoMetros}
                onChange={(e) => setRadioCentroDespachoMetros(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-purple-500/15 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Seguridad y Cierre de Sesión
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <div>
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1 mb-1">
                <Clock className="w-3.5 h-3.5 text-amber-300" /> Tiempo límite de inactividad (minutos)
              </label>
              <input
                type="number"
                min="1"
                max="240"
                step="1"
                value={inactividadMinutos}
                onChange={(e) => setInactividadMinutos(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <p className="text-[11px] text-slate-500 mt-1">Rango permitido: 1 a 240 minutos (defecto: 15 min).</p>
            </div>
            <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 text-xs text-slate-300 space-y-1">
              <p className="font-bold text-white">Cierre estricto activado</p>
              <p className="text-[11px] text-slate-400">
                Todas las sesiones se almacenan únicamente en memoria: se cierran automáticamente al refrescar la página, cerrar el navegador o superar el límite de inactividad.
              </p>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl transition"
        >
          {saving ? 'Guardando...' : 'Guardar Configuración'}
        </button>
      </form>
    </div>
  );
}
