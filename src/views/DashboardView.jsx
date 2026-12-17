import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Building2,
  CreditCard,
  DollarSign,
  Download,
  Package,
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
import { compareProductsBySkuAsc, formatCOP, isReposicionExpense, isWithinPeriod } from '../utils';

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
