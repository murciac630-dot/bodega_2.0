import React, { useEffect, useState } from 'react';
import { setDoc } from 'firebase/firestore';
import { getDocRef } from '../firebase';
import { formatFirestoreError } from '../utils';

export default function SettingsView({ config, showToast }) {
  const [nombreBodega, setNombreBodega] = useState(config.nombreBodega || 'FERCO FARMA');
  const [pctOp, setPctOp] = useState(config.porcentajeOperativo ?? 60);
  const [tarifaTurnoNoche, setTarifaTurnoNoche] = useState(config.tarifaTurnoNoche ?? 50000);
  const [tarifaTurnoMadrugada, setTarifaTurnoMadrugada] = useState(
    config.tarifaTurnoMadrugada ?? 70000
  );
  const [nitBodega, setNitBodega] = useState(config.nitBodega || '');
  const [telefonoBodega, setTelefonoBodega] = useState(config.telefonoBodega || '');
  const [direccionBodega, setDireccionBodega] = useState(config.direccionBodega || '');
  const [pieComprobante, setPieComprobante] = useState(config.pieComprobante || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombreBodega(config.nombreBodega || 'FERCO FARMA');
    setPctOp(config.porcentajeOperativo ?? 60);
    setTarifaTurnoNoche(config.tarifaTurnoNoche ?? 50000);
    setTarifaTurnoMadrugada(config.tarifaTurnoMadrugada ?? 70000);
    setNitBodega(config.nitBodega || '');
    setTelefonoBodega(config.telefonoBodega || '');
    setDireccionBodega(config.direccionBodega || '');
    setPieComprobante(config.pieComprobante || '');
  }, [config]);

  const handleSaveConfig = async (event) => {
    event.preventDefault();
    const cleanName = nombreBodega.trim();
    if (!cleanName) {
      return showToast('El nombre de la bodega es obligatorio', 'warning');
    }
    const op = Math.round(Math.min(100, Math.max(0, Number(pctOp) || 0)));
    const noche = Math.max(0, Math.round(Number(tarifaTurnoNoche) || 0));
    const madrugada = Math.max(0, Math.round(Number(tarifaTurnoMadrugada) || 0));

    setSaving(true);
    try {
      await setDoc(
        getDocRef('config', 'settings'),
        {
          nombreBodega: cleanName,
          porcentajeOperativo: op,
          porcentajeUtilidad: 100 - op,
          tarifaTurnoNoche: noche,
          tarifaTurnoMadrugada: madrugada,
          nitBodega: nitBodega.trim(),
          telefonoBodega: telefonoBodega.trim(),
          direccionBodega: direccionBodega.trim(),
          pieComprobante: pieComprobante.trim()
        },
        { merge: true }
      );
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
        </div>

        <div className="space-y-3 border-t border-purple-500/15 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-orange-300">
            Tarifas Base por Turno de Domiciliario (COP)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Turno 18:00 a 23:59 ($)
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
                Turno 00:00 a 06:00 ($)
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
          </div>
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
            <label className="text-xs font-semibold text-slate-400 block mb-1">Dirección</label>
            <input
              value={direccionBodega}
              onChange={(e) => setDireccionBodega(e.target.value)}
              placeholder="Ej: Calle 10 # 5-20"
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
