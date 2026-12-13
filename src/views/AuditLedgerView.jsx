import React, { useEffect, useMemo, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { formatCOP, formatDateTime } from '../utils';

const PAGE_SIZE = 50;

const EVENT_TYPE_OPTIONS = [
  { value: 'ALL', label: 'Todos los eventos' },
  { value: 'VENTA', label: 'Ventas' },
  { value: 'VENTA_CREDITO', label: 'Ventas a Crédito' },
  { value: 'ABONO_CLIENTE', label: 'Abonos de Clientes' },
  { value: 'ENTREGA_CONFIRMADA', label: 'Entregas Confirmadas' },
  { value: 'ANULACION', label: 'Anulaciones (Contra-asientos)' },
  { value: 'AJUSTE_PEDIDO', label: 'Ajustes de Pedidos (Novedades)' },
  { value: 'SALDO_A_FAVOR', label: 'Saldos a Favor de Clientes' },
  { value: 'ELIMINACION_PEDIDO_ANULADO', label: 'Eliminaciones de Pedidos Anulados' },
  { value: 'EDICION_PEDIDO_ANULADO', label: 'Ediciones de Pedidos Anulados' },
  { value: 'ELIMINACION_USUARIO', label: 'Eliminaciones de Usuarios' },
  { value: 'GASTO_OPERATIVO', label: 'Gastos Operativos' },
  { value: 'COMPRA_PROVEEDOR', label: 'Compras de Contado' },
  { value: 'COMPRA_CREDITO', label: 'Compras a Crédito' },
  { value: 'ABONO_PROVEEDOR', label: 'Abonos a Proveedores' },
  { value: 'CRUCE_PROVEEDOR', label: 'Cruces de Cuentas' },
  { value: 'INVENTARIO_ALTA', label: 'Altas de Inventario' },
  { value: 'AJUSTE_INVENTARIO', label: 'Ajustes de Inventario' },
  { value: 'PRODUCTO_ARCHIVADO', label: 'Productos Archivados' },
  { value: 'PRODUCTO_REACTIVADO', label: 'Productos Reactivados' },
  { value: 'ELIMINACION_MAESTRO', label: 'Eliminaciones de Maestros' }
];

export default function AuditLedgerView({ movements, onExportCSV }) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [search, typeFilter]);

  const filtered = useMemo(() => {
    const queryText = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'ALL' && m.tipo !== typeFilter) return false;
      if (!queryText) return true;
      return (
        (m.descripcion || '').toLowerCase().includes(queryText) ||
        (m.consecutivo || '').toLowerCase().includes(queryText) ||
        (m.usuario || '').toLowerCase().includes(queryText)
      );
    });
  }, [movements, search, typeFilter]);

  const visibleRows = useMemo(() => filtered.slice(0, visibleLimit), [filtered, visibleLimit]);
  const hasMore = filtered.length > visibleLimit;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-orange-400" /> Libro Inmutable de Auditoría
          </h2>
          <p className="text-sm text-slate-400">
            Registro cronológico de operaciones y repartos ({filtered.length} registros)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs text-white"
          >
            {EVENT_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Buscar usuario o detalle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white"
          />
          <button
            type="button"
            onClick={() => onExportCSV(filtered, 'Auditoria')}
            className="px-3.5 py-2 bg-[#161a38] border border-purple-500/25 hover:border-orange-400/50 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 transition"
          >
            <Download className="w-4 h-4 text-orange-400" /> CSV
          </button>
        </div>
      </div>

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-[#161a38] text-slate-400 text-xs uppercase border-b border-purple-500/20">
            <tr>
              <th className="p-3">Consecutivo / Fecha</th>
              <th className="p-3">Evento</th>
              <th className="p-3">Descripción</th>
              <th className="p-3">Monto</th>
              <th className="p-3">Reparto (Rep / Op / Util)</th>
              <th className="p-3">Usuario</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/10">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500 text-sm">
                  No hay movimientos que coincidan con el filtro.
                </td>
              </tr>
            ) : (
              visibleRows.map((m) => (
                <tr key={m.id} className="hover:bg-[#161a38]/50">
                  <td className="p-3 whitespace-nowrap">
                    <span className="font-mono font-bold text-purple-300 block">
                      {m.consecutivo || m.id}
                    </span>
                    <span className="text-[11px] text-slate-500">{formatDateTime(m.fecha)}</span>
                  </td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 font-bold text-[11px]">
                      {m.tipo}
                    </span>
                  </td>
                  <td className="p-3 max-w-xs text-slate-200">{m.descripcion}</td>
                  <td className="p-3 font-bold text-white whitespace-nowrap">
                    {m.monto ? formatCOP(m.monto) : '-'}
                  </td>
                  <td className="p-3 text-xs whitespace-nowrap text-slate-400">
                    {m.monto
                      ? `${formatCOP(m.costoReposicion)} / ${formatCOP(m.montoOperativo)} / `
                      : '-'}
                    {m.monto ? (
                      <strong className="text-emerald-400">{formatCOP(m.montoUtilidad)}</strong>
                    ) : null}
                  </td>
                  <td className="p-3 text-xs text-slate-300">{m.usuario}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            className="px-5 py-2.5 bg-[#161a38] hover:bg-[#1e234a] border border-purple-500/25 rounded-xl text-xs font-bold text-purple-200 transition"
          >
            Mostrar más ({filtered.length - visibleLimit} restantes)
          </button>
        </div>
      )}
    </div>
  );
}
