import React, { useMemo, useState } from 'react';
import { Package, TrendingUp, Wallet } from 'lucide-react';
import { addDoc } from 'firebase/firestore';
import { KpiCard } from '../components/ui';
import { getColRef } from '../firebase';
import {
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  isWithinPeriod,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

export default function FinanceView({
  kpis,
  config,
  movements,
  periodFilter,
  setPeriodFilter,
  activeOperator,
  showToast
}) {
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState('Nómina / Domiciliarios');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [saving, setSaving] = useState(false);

  const expenses = useMemo(
    () =>
      movements.filter(
        (m) => m.tipo === 'GASTO_OPERATIVO' && isWithinPeriod(m.fecha, periodFilter)
      ),
    [movements, periodFilter]
  );

  const handleAddExpense = async (event) => {
    event.preventDefault();
    const val = Math.round(Number(monto) || 0);
    if (!concepto.trim() || val <= 0) {
      return showToast('Ingresa concepto y monto válido', 'warning');
    }
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const cleanConcepto = concepto.trim();
      const movRef = await addDoc(getColRef('movements'), {
        consecutivo: nextConsecutivo('MOV'),
        tipo: 'GASTO_OPERATIVO',
        descripcion: `[${categoria}] ${cleanConcepto}`,
        monto: val,
        costoReposicion: 0,
        montoOperativo: -val,
        montoUtilidad: 0,
        medioPago,
        usuario: activeOperator.nombre,
        rol: activeOperator.rol,
        fecha: nowIso
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'GASTO_REGISTRADO',
        categoria: 'FINANZAS',
        descripcion: `Gasto operativo registrado [${categoria}]: ${cleanConcepto} (${formatCOP(val)} · ${medioPago})`,
        referenciaId: movRef.id,
        config,
        fecha: nowIso
      });
      setConcepto('');
      setMonto('');
      showToast('Gasto operativo descontado de la bolsa operativa');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error registrando gasto'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Caja, Bolsas Financieras y Gastos</h2>
          <p className="text-sm text-slate-400">
            Los gastos descuentan de la Bolsa Operativa ({config.porcentajeOperativo}% del margen)
          </p>
        </div>
        <div className="bg-[#0f1229] border border-purple-500/25 rounded-xl p-1 flex text-xs font-semibold w-fit">
          {[
            { id: 'TODAY', label: 'Hoy' },
            { id: '7D', label: '7 Días' },
            { id: 'MONTH', label: 'Este Mes' },
            { id: 'ALL', label: 'Todo' }
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodFilter(p.id)}
              className={`px-3 py-1.5 rounded-lg transition ${
                periodFilter === p.id
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          title="Fondo Reposición"
          value={formatCOP(kpis.fondoReposicion)}
          subtitle="Para compras a proveedores"
          icon={Package}
          accent="indigo"
        />
        <KpiCard
          title="Bolsa Costos Operativos"
          value={formatCOP(kpis.bolsaOperativa)}
          subtitle="Disponible tras gastos"
          icon={Wallet}
          accent="orange"
        />
        <KpiCard
          title="Bolsa Utilidades Netas"
          value={formatCOP(kpis.bolsaUtilidades)}
          subtitle="Ganancia neta protegida"
          icon={TrendingUp}
          accent="emerald"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddExpense}
          className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-4 h-fit"
        >
          <h3 className="font-bold text-white">Registrar Gasto Operativo</h3>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Categoría</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option>Nómina / Domiciliarios</option>
              <option>Arriendo Bodega</option>
              <option>Servicios Públicos</option>
              <option>Transporte / Combustible</option>
              <option>Caja Menor / Insumos</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Descripción</label>
            <input
              type="text"
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Ej: Pago quincena, recibo energía..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Monto ($)</label>
              <input
                type="number"
                min="1"
                step="1"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                placeholder="50000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Medio</label>
              <select
                value={medioPago}
                onChange={(e) => setMedioPago(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option>Efectivo</option>
                <option>Transferencia</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 disabled:opacity-50 text-white font-bold rounded-xl shadow-md transition"
          >
            {saving ? 'Guardando...' : 'Registrar Gasto Operativo'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-3">
            Gastos Operativos del Periodo ({expenses.length})
          </h3>
          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {expenses.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-8">
                No hay gastos operativos registrados en este periodo.
              </p>
            ) : (
              expenses.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#161a38] border border-purple-500/15"
                >
                  <div>
                    <p className="font-semibold text-sm text-white">{g.descripcion}</p>
                    <p className="text-xs text-slate-400">
                      {formatDateTime(g.fecha)} · {g.medioPago} · {g.usuario}
                    </p>
                  </div>
                  <span className="font-extrabold text-rose-400 text-sm">
                    -{formatCOP(g.monto)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
