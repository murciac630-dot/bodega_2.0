import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  Package,
  Target,
  TrendingUp,
  Wallet
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import SupplierSalesReportSection from '../components/SupplierSalesReportSection';
import { KpiCard } from '../components/ui';
import {
  DEFAULT_DAILY_SALES_GOAL,
  compareProductsBySkuAsc,
  computeDailyGoalIncomeBreakdown,
  formatCOP,
  formatDateTime,
  isReposicionExpense,
  isWithinPeriod
} from '../utils';

export default function DashboardView({
  kpis,
  orders,
  allOrders,
  products,
  suppliers = [],
  movements = [],
  periodFilter,
  setPeriodFilter,
  onExportCSV,
  config,
  activeOperator,
  showToast
}) {
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setClockTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const dailyGoal = useMemo(
    () =>
      computeDailyGoalIncomeBreakdown({
        movements,
        orders: allOrders || orders,
        referenceDate: new Date(clockTick),
        goalAmount: config?.metaVentasDiaria ?? DEFAULT_DAILY_SALES_GOAL
      }),
    [movements, allOrders, orders, clockTick, config?.metaVentasDiaria]
  );

  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.activo !== false && (Number(p.stock) || 0) <= (Number(p.minStock) || 5))
        .sort(compareProductsBySkuAsc),
    [products]
  );

  const financePieData = useMemo(
    () =>
      [
        { name: 'Reposición', value: Math.max(0, kpis.fondoReposicion), color: '#8b5cf6' },
        { name: 'Costos Operativos', value: Math.max(0, kpis.bolsaOperativa), color: '#f97316' },
        { name: 'Utilidades Netas', value: Math.max(0, kpis.bolsaUtilidades), color: '#10b981' }
      ].filter((d) => d.value > 0),
    [kpis.fondoReposicion, kpis.bolsaOperativa, kpis.bolsaUtilidades]
  );

  const supplierOutflowsPeriod = useMemo(
    () =>
      movements
        .filter((m) => isWithinPeriod(m.fecha, periodFilter) && isReposicionExpense(m))
        .reduce((sum, m) => sum + Math.max(0, Number(m.monto) || 0), 0),
    [movements, periodFilter]
  );

  const deliveryStats = useMemo(() => {
    const map = {};
    orders
      .filter((o) => o.estado !== 'Anulado')
      .forEach((o) => {
        const dom = o.domiciliario || 'Retiro en Bodega';
        if (!map[dom]) map[dom] = { name: dom, entregas: 0, monto: 0 };
        map[dom].entregas += 1;
        map[dom].monto += Number(o.total) || 0;
      });
    return Object.values(map);
  }, [orders]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Panel de Control Financiero</h2>
          <p className="text-sm text-slate-400">
            Reparto automático:{' '}
            <span className="text-orange-300 font-semibold">
              {config.porcentajeOperativo}% Costos Operativos
            </span>{' '}
            /{' '}
            <span className="text-emerald-400 font-semibold">
              {config.porcentajeUtilidad}% Utilidades
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-[#0f1229] border border-purple-500/25 rounded-xl p-1 flex text-xs font-semibold">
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
          <button
            type="button"
            onClick={() => onExportCSV()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#161a38] border border-purple-500/25 hover:border-orange-400/50 text-slate-200 rounded-xl text-xs font-semibold transition"
          >
            <Download className="w-4 h-4 text-orange-400" /> Exportar CSV
          </button>
        </div>
      </div>

      {/* Daily Minimum Sales Goal Card (24h window from 8:00 a.m. Bogotá, starting 22/12/2026) */}
      <div
        className={`rounded-2xl border p-5 space-y-4 ${
          dailyGoal.reachedGoal
            ? 'bg-emerald-500/10 border-emerald-500/40'
            : 'bg-[#0f1229] border-purple-500/25'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Target
                className={`w-5 h-5 shrink-0 ${
                  dailyGoal.reachedGoal ? 'text-emerald-400' : 'text-orange-400'
                }`}
              />
              <h3 className="font-extrabold text-white text-base">
                Meta Mínima Diaria de Ingresos (24 h · 8:00 a. m. → 8:00 a. m.)
              </h3>
              {dailyGoal.reachedGoal ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-500/25 text-emerald-200 border border-emerald-400/40">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Meta cumplida
                </span>
              ) : dailyGoal.window.active ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/35">
                  Faltan {formatCOP(dailyGoal.remainingAmount)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/20 text-purple-200 border border-purple-400/35">
                  <Clock className="w-3 h-3" /> Inicia 22/12/2026 · 08:00 a. m.
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Ventana vigente:{' '}
              <strong className="text-slate-200">
                {formatDateTime(dailyGoal.window.windowStartIso)}
              </strong>{' '}
              →{' '}
              <strong className="text-slate-200">
                {formatDateTime(dailyGoal.window.windowEndIso)}
              </strong>{' '}
              · {dailyGoal.ordersCount} pedidos · {dailyGoal.movementsCount} movimientos de ingreso
            </p>
          </div>

          <div className="text-left lg:text-right shrink-0">
            <p className="text-[11px] text-slate-400 uppercase font-semibold">
              Total Ingresos Jornada / Meta
            </p>
            <p className="text-2xl font-black text-white tabular-nums">
              <span className={dailyGoal.reachedGoal ? 'text-emerald-300' : 'text-orange-400'}>
                {formatCOP(dailyGoal.totalIngresos)}
              </span>{' '}
              <span className="text-sm font-semibold text-slate-400">
                / {formatCOP(dailyGoal.goalAmount)}
              </span>
            </p>
            {dailyGoal.excessAmount > 0 && (
              <p className="text-[11px] text-emerald-300 font-bold">
                Superávit sobre meta: +{formatCOP(dailyGoal.excessAmount)}
              </p>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="w-full h-3 rounded-full bg-[#161a38] border border-purple-500/20 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                dailyGoal.reachedGoal
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                  : 'bg-gradient-to-r from-purple-600 via-orange-500 to-amber-400'
              }`}
              style={{ width: `${dailyGoal.progressPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-slate-400 font-semibold">
            <span>{dailyGoal.progressPct}% de la meta diaria</span>
            <span>
              Recaudado en caja: {formatCOP(dailyGoal.totalRecaudadoCaja)} · En crédito:{' '}
              {formatCOP(dailyGoal.breakdown.credito)}
            </span>
          </div>
        </div>

        {/* Discrimination by Payment Method */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
            Discriminación de Ingresos por Medio de Pago (Jornada Actual)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
            <div className="bg-[#161a38] border border-emerald-500/25 rounded-xl p-3">
              <p className="text-slate-400 text-[11px]">Efectivo</p>
              <p className="font-black text-emerald-300 text-base mt-0.5 tabular-nums">
                {formatCOP(dailyGoal.breakdown.efectivo)}
              </p>
            </div>
            <div className="bg-[#161a38] border border-cyan-500/25 rounded-xl p-3">
              <p className="text-slate-400 text-[11px]">Transferencia</p>
              <p className="font-black text-cyan-300 text-base mt-0.5 tabular-nums">
                {formatCOP(dailyGoal.breakdown.transferencia)}
              </p>
            </div>
            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3">
              <p className="text-slate-400 text-[11px]">Datáfono</p>
              <p className="font-black text-purple-300 text-base mt-0.5 tabular-nums">
                {formatCOP(dailyGoal.breakdown.datafono)}
              </p>
            </div>
            <div className="bg-[#161a38] border border-amber-500/25 rounded-xl p-3">
              <p className="text-slate-400 text-[11px]">Crédito (CxC)</p>
              <p className="font-black text-amber-300 text-base mt-0.5 tabular-nums">
                {formatCOP(dailyGoal.breakdown.credito)}
              </p>
            </div>
            <div className="bg-[#161a38] border border-slate-600/40 rounded-xl p-3">
              <p className="text-slate-400 text-[11px]">
                {dailyGoal.breakdown.otros > 0 ? 'Otros Medios' : 'Saldo a Favor (Ref.)'}
              </p>
              <p className="font-black text-slate-200 text-base mt-0.5 tabular-nums">
                {formatCOP(
                  dailyGoal.breakdown.otros > 0
                    ? dailyGoal.breakdown.otros
                    : dailyGoal.breakdown.saldoAFavorAplicado
                )}
              </p>
            </div>
          </div>
          {dailyGoal.breakdown.otros > 0 && dailyGoal.breakdown.saldoAFavorAplicado > 0 && (
            <p className="text-[11px] text-slate-400">
              Nota: además se aplicaron{' '}
              <strong className="text-slate-200">
                {formatCOP(dailyGoal.breakdown.saldoAFavorAplicado)}
              </strong>{' '}
              de saldo a favor previo de clientes (ya contado al momento del anticipo).
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          title="Ingresos Recaudados"
          value={formatCOP(kpis.ingresosRecaudados)}
          subtitle={`Efec: ${formatCOP(kpis.recaudoEfectivo)} | Transf: ${formatCOP(kpis.recaudoTransferencia)} | Datáfono: ${formatCOP(kpis.recaudoDatafono || 0)}`}
          icon={DollarSign}
          accent="purple"
        />
        <KpiCard
          title="Fondo de Reposición"
          value={formatCOP(kpis.fondoReposicion)}
          subtitle={`Pagos proveedores descontados: ${formatCOP(supplierOutflowsPeriod)}`}
          icon={Package}
          accent="indigo"
        />
        <KpiCard
          title="Bolsa Costos Operativos"
          value={formatCOP(kpis.bolsaOperativa)}
          subtitle={`Gastos descontados: ${formatCOP(kpis.gastosOperativos)}`}
          icon={Wallet}
          accent="orange"
        />
        <KpiCard
          title="Bolsa Utilidades Netas"
          value={formatCOP(kpis.bolsaUtilidades)}
          subtitle="Ganancia libre acumulada"
          icon={TrendingUp}
          accent="emerald"
        />
        <KpiCard
          title="Cuentas por Cobrar (CxC)"
          value={formatCOP(kpis.totalCxC)}
          subtitle="Saldo total en créditos a clientes"
          icon={CreditCard}
          accent="violet"
        />
        <KpiCard
          title="Cuentas por Pagar (CxP)"
          value={formatCOP(kpis.totalCxP)}
          subtitle="Saldo pendiente con proveedores"
          icon={Building2}
          accent="rose"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-4">Distribución Financiera</h3>
          {financePieData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={financePieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={85}
                    paddingAngle={4}
                  >
                    {financePieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161a38',
                      borderColor: '#7c3aed',
                      borderRadius: '12px',
                      color: '#fff'
                    }}
                    formatter={(val) => formatCOP(val)}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-slate-500 text-sm">
              Registra ventas o abonos para ver la distribución.
            </div>
          )}
        </div>

        <div className="bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20">
          <h3 className="font-bold text-white mb-4">Despachos por Domiciliario</h3>
          {deliveryStats.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deliveryStats}>
                  <XAxis dataKey="name" stroke="#94a3b8" tick={{ fontSize: 12 }} />
                  <YAxis stroke="#94a3b8" allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161a38',
                      borderColor: '#7c3aed',
                      borderRadius: '12px',
                      color: '#fff'
                    }}
                  />
                  <Bar dataKey="entregas" name="Pedidos" fill="#f97316" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-slate-500 text-sm">
              Aún no hay entregas registradas en este periodo.
            </div>
          )}
        </div>
      </div>

      <SupplierSalesReportSection
        suppliers={suppliers}
        products={products}
        orders={allOrders || orders}
        movements={movements}
        config={config}
        activeOperator={activeOperator}
        showToast={showToast}
        periodFilter={periodFilter}
        onPeriodChange={setPeriodFilter}
      />

      {lowStockProducts.length > 0 && (
        <div className="bg-orange-500/10 border border-orange-500/30 rounded-2xl p-4">
          <h3 className="font-bold text-orange-300 text-sm flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-orange-400" /> Alertas de Inventario Bajo (
            {lowStockProducts.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {lowStockProducts.map((p) => (
              <span
                key={p.id}
                className="bg-[#0f1229] border border-orange-500/30 text-orange-200 text-xs font-medium px-3 py-1.5 rounded-lg"
              >
                {p.sku ? <span className="font-mono text-purple-300 mr-1.5">{p.sku}</span> : null}
                {p.nombre}: <strong className="text-orange-400">{p.stock} uds</strong> (mín:{' '}
                {p.minStock ?? 5})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
