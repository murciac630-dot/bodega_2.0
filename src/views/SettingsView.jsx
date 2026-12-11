import React, { useEffect, useState } from 'react';
import { setDoc } from 'firebase/firestore';
import { getDocRef } from '../firebase';
import { formatFirestoreError } from '../utils';

export default function SettingsView({ config, showToast }) {
  const [nombreBodega, setNombreBodega] = useState(config.nombreBodega || 'FERCO FARMA');
  const [pctOp, setPctOp] = useState(config.porcentajeOperativo ?? 60);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNombreBodega(config.nombreBodega || 'FERCO FARMA');
    setPctOp(config.porcentajeOperativo ?? 60);
  }, [config]);

  const handleSaveConfig = async (event) => {
    event.preventDefault();
    const cleanName = nombreBodega.trim();
    if (!cleanName) {
      return showToast('El nombre de la bodega es obligatorio', 'warning');
    }
    const op = Math.round(Math.min(100, Math.max(0, Number(pctOp) || 0)));
    setSaving(true);
    try {
      await setDoc(getDocRef('config', 'settings'), {
        nombreBodega: cleanName,
        porcentajeOperativo: op,
        porcentajeUtilidad: 100 - op
      });
      showToast('Regla de reparto financiero actualizada');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error guardando configuración'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl">
      <form
        onSubmit={handleSaveConfig}
        className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/25 space-y-5"
      >
        <h3 className="font-bold text-xl text-white">Configuración de Reparto Financiero</h3>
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
        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white font-bold rounded-xl transition"
        >
          {saving ? 'Guardando...' : 'Guardar Regla de Reparto'}
        </button>
      </form>
    </div>
  );
}
