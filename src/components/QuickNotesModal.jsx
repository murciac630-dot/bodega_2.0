import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  RotateCcw,
  StickyNote,
  Trash2,
  Upload
} from 'lucide-react';
import { addDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { Modal } from './ui';
import { getColRef, getDocRef } from '../firebase';
import {
  BULK_DISPATCH_TEMPLATE_HEADERS,
  QUICK_NOTE_TYPES,
  convertQuickNotesToBulkRows,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  getBogotaDateKey,
  isIsoInDateRange,
  sanitizeLocationUrl,
  staffHasRole
} from '../utils';
import { downloadSpreadsheet } from '../utils/spreadsheet';

const TYPE_STYLES = {
  DESPACHO: 'bg-purple-500/20 text-purple-200 border-purple-500/40',
  INGRESO: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40',
  GASTO: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  COMPRA: 'bg-amber-500/20 text-amber-200 border-amber-500/40'
};

const MEDIOS_PAGO_QUICK = ['Efectivo', 'Transferencia', 'Datáfono', 'Crédito'];

const INITIAL_FORM = {
  tipo: 'DESPACHO',
  texto: '',
  cliente: '',
  telefono: '',
  direccion: '',
  ubicacionUrl: '',
  producto: '',
  cantidad: '1',
  precioUnitario: '',
  domiciliario: '',
  domicilioCosto: '',
  medioPago: 'Efectivo',
  estadoPedido: 'Pendiente',
  observaciones: ''
};

export default function QuickNotesModal({
  isOpen,
  onClose,
  notes = [],
  products = [],
  clients = [],
  staff = [],
  activeOperator,
  showToast,
  onSendToBulkImport,
  permissionDenied = false,
  onRetrySync
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';
  const canBulkImport =
    activeOperator?.rol === 'Administrador' || activeOperator?.rol === 'Despachador';

  const [form, setForm] = useState(INITIAL_FORM);
  const [showStructuredFields, setShowStructuredFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState('PENDIENTE');
  const [dateFilter, setDateFilter] = useState('');
  const [busyNoteId, setBusyNoteId] = useState(null);

  const activeCouriers = useMemo(
    () =>
      staff.filter((s) => s && s.activo !== false && staffHasRole(s, 'Domiciliario')),
    [staff]
  );

  const activeProducts = useMemo(
    () => products.filter((p) => p && p.activo !== false),
    [products]
  );

  const sortedNotes = useMemo(() => {
    return [...(Array.isArray(notes) ? notes : [])].sort(
      (a, b) => new Date(b?.fecha || 0) - new Date(a?.fecha || 0)
    );
  }, [notes]);

  const pendingNotes = useMemo(
    () => sortedNotes.filter((n) => n.estado !== 'PROCESADA'),
    [sortedNotes]
  );

  const filteredNotes = useMemo(() => {
    return sortedNotes.filter((n) => {
      if (statusFilter === 'PENDIENTE' && n.estado === 'PROCESADA') return false;
      if (statusFilter === 'PROCESADA' && n.estado !== 'PROCESADA') return false;
      if (dateFilter && !isIsoInDateRange(n.fecha, dateFilter, dateFilter)) return false;
      return true;
    });
  }, [sortedNotes, statusFilter, dateFilter]);

  const pendingDispatchNotes = useMemo(
    () =>
      filteredNotes.filter(
        (n) => n.estado !== 'PROCESADA' && (n.tipo === 'DESPACHO' || !n.tipo)
      ),
    [filteredNotes]
  );

  const handleSelectClientSuggestion = (value) => {
    const match = clients.find(
      (c) => String(c.nombre || '').trim().toLowerCase() === String(value || '').trim().toLowerCase()
    );
    if (match) {
      setForm((prev) => ({
        ...prev,
        cliente: match.nombre || value,
        telefono: prev.telefono || match.telefono || '',
        direccion: prev.direccion || match.direccion || '',
        ubicacionUrl: prev.ubicacionUrl || match.ubicacionUrl || ''
      }));
    } else {
      setForm((prev) => ({ ...prev, cliente: value }));
    }
  };

  const handleSaveNote = async (e) => {
    e.preventDefault();
    if (!activeOperator) return;
    const textoClean = String(form.texto || '').trim();
    if (!textoClean) {
      return showToast('Escribe al menos un resumen corto para guardar la nota rápida', 'warning');
    }

    const parsedQty =
      form.cantidad !== '' && Number.isFinite(Number(form.cantidad)) && Number(form.cantidad) >= 0
        ? Number(form.cantidad)
        : null;
    const parsedPrice =
      form.precioUnitario !== '' &&
      Number.isFinite(Number(form.precioUnitario)) &&
      Number(form.precioUnitario) >= 0
        ? Math.round(Number(form.precioUnitario))
        : null;
    const parsedDelivery =
      form.domicilioCosto !== '' &&
      Number.isFinite(Number(form.domicilioCosto)) &&
      Number(form.domicilioCosto) >= 0
        ? Math.round(Number(form.domicilioCosto))
        : null;

    setSaving(true);
    try {
      await addDoc(getColRef('quickNotes'), {
        tipo: form.tipo || 'DESPACHO',
        estado: 'PENDIENTE',
        texto: textoClean.slice(0, 1000),
        creadoPor: String(activeOperator.nombre || 'Operador').slice(0, 120),
        creadoPorId: activeOperator.id,
        rol: activeOperator.rol,
        fecha: new Date().toISOString(),
        cliente: String(form.cliente || '').trim().slice(0, 200),
        telefono: String(form.telefono || '').trim().slice(0, 40),
        direccion: String(form.direccion || '').trim().slice(0, 250),
        ubicacionUrl: (sanitizeLocationUrl(form.ubicacionUrl) || '').slice(0, 500),
        producto: String(form.producto || '').trim().slice(0, 200),
        cantidad: parsedQty,
        precioUnitario: parsedPrice,
        domiciliario: String(form.domiciliario || '').trim().slice(0, 120),
        domicilioCosto: parsedDelivery,
        medioPago: String(form.medioPago || 'Efectivo').trim().slice(0, 40),
        estadoPedido: String(form.estadoPedido || 'Pendiente').trim().slice(0, 30),
        observaciones: String(form.observaciones || '').trim().slice(0, 500)
      });

      if (permissionDenied && typeof onRetrySync === 'function') {
        onRetrySync();
      }
      setForm({
        ...INITIAL_FORM,
        tipo: form.tipo
      });
      setStatusFilter('PENDIENTE');
      showToast('Nota rápida guardada');
    } catch (err) {
      console.error('Error guardando nota rápida:', err);
      const isPerm = err?.code === 'permission-denied';
      showToast(
        isPerm
          ? 'Permiso denegado en Firestore: publica las reglas actualizadas de firestore.rules para habilitar Notas Rápidas.'
          : formatFirestoreError(err, 'No se pudo guardar la nota rápida'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProcessed = async (note) => {
    if (!note?.id || !activeOperator) return;
    const nextEstado = note.estado === 'PROCESADA' ? 'PENDIENTE' : 'PROCESADA';
    setBusyNoteId(note.id);
    try {
      await updateDoc(getDocRef('quickNotes', note.id), {
        estado: nextEstado,
        procesadaAt: nextEstado === 'PROCESADA' ? new Date().toISOString() : null,
        procesadaPor:
          nextEstado === 'PROCESADA'
            ? String(activeOperator.nombre || 'Operador').slice(0, 120)
            : null
      });
      showToast(
        nextEstado === 'PROCESADA'
          ? 'Nota marcada como procesada'
          : 'Nota devuelta a pendientes'
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No se pudo actualizar la nota'), 'error');
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleDeleteNote = async (note) => {
    if (!note?.id) return;
    setBusyNoteId(note.id);
    try {
      await deleteDoc(getDocRef('quickNotes', note.id));
      showToast('Nota rápida eliminada');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No se pudo eliminar la nota'), 'error');
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleExportBulk = async (format) => {
    const sourceNotes =
      statusFilter === 'PENDIENTE'
        ? filteredNotes
        : pendingNotes.length > 0
          ? pendingNotes
          : filteredNotes;

    if (sourceNotes.length === 0) {
      return showToast('No hay notas para exportar', 'warning');
    }

    try {
      const bulkRows = convertQuickNotesToBulkRows(sourceNotes);
      const matrix = bulkRows.map((row) =>
        BULK_DISPATCH_TEMPLATE_HEADERS.map((header) => row[header] ?? '')
      );
      await downloadSpreadsheet({
        filename: `Notas_Rapidas_CargaMasiva_${getBogotaDateKey()}`,
        sheetName: 'Despachos_Entregas',
        headers: BULK_DISPATCH_TEMPLATE_HEADERS,
        rows: matrix,
        format
      });
      showToast(
        `${sourceNotes.length} ${sourceNotes.length === 1 ? 'nota exportada' : 'notas exportadas'} en formato Carga Masiva (.${format})`
      );
    } catch (err) {
      console.error(err);
      showToast('No fue posible exportar las notas', 'error');
    }
  };

  const handleBridgeToBulkImport = () => {
    const targetNotes = pendingDispatchNotes.length > 0 ? pendingDispatchNotes : pendingNotes;
    if (targetNotes.length === 0) {
      return showToast('No hay notas pendientes para enviar a Carga Masiva', 'warning');
    }
    if (typeof onSendToBulkImport === 'function') {
      onSendToBulkImport(targetNotes);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Notas Rápidas de Operación"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3.5 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <StickyNote className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Anota despachos, entregas, ingresos o gastos en segundos cuando estés ocupado. Luego
              descárgalas en formato oficial o envíalas directo a{' '}
              <strong className="text-white">Carga Masiva</strong> sin perder ningún detalle.
            </p>
          </div>
          <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-200 font-bold">
            <Clock className="w-3.5 h-3.5" /> {pendingNotes.length} pendientes
          </span>
        </div>

        {permissionDenied && (
          <div className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-3.5 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-200">
                  Falta publicar las reglas actualizadas de Firestore para Notas Rápidas
                </p>
                <p className="text-amber-100/85 leading-relaxed">
                  Copia el archivo <code className="px-1 py-0.5 rounded bg-black/30">firestore.rules</code>{' '}
                  en Firebase Console (proyecto <strong>bodega-2-6e45e</strong> → Firestore Database
                  → Reglas → Publicar) y luego pulsa reintentar.
                </p>
              </div>
            </div>
            {typeof onRetrySync === 'function' && (
              <button
                type="button"
                onClick={onRetrySync}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-bold transition"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reintentar sincronización
              </button>
            )}
          </div>
        )}

        {/* Ultra-fast entry form */}
        <form
          onSubmit={handleSaveNote}
          className="bg-[#161a38] border border-purple-500/30 rounded-2xl p-4 space-y-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {QUICK_NOTE_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, tipo: t.id }))}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  form.tipo === t.id
                    ? TYPE_STYLES[t.id]
                    : 'bg-[#0f1229] border-purple-500/20 text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <textarea
              rows={2}
              value={form.texto}
              onChange={(e) => setForm((prev) => ({ ...prev, texto: e.target.value }))}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && form.texto.trim() && !saving) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                form.tipo === 'DESPACHO'
                  ? 'Ej: Juan Pérez 3001234567 - 2 cajas Acetaminofén - $24.000 efectivo - Calle 10 #5-20 - Domi Carlos'
                  : form.tipo === 'INGRESO'
                    ? 'Ej: Abono cliente María López $80.000 por transferencia Nequi'
                    : form.tipo === 'GASTO'
                      ? 'Ej: Pago gasolina moto $20.000 efectivo'
                      : 'Ej: Compra proveedor Drogas La Rebaja 10 cajas Ibuprofeno $120.000'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0f1229] border border-purple-500/30 focus:border-amber-400 text-sm text-white placeholder-slate-500 outline-none resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowStructuredFields((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-300 hover:text-purple-200 transition"
            >
              {showStructuredFields ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
              {showStructuredFields
                ? 'Ocultar campos estructurados (opcional)'
                : 'Agregar datos para Carga Masiva (cliente, producto, valor...)'}
            </button>

            <button
              type="submit"
              disabled={saving || !form.texto.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 text-white text-xs font-black transition shadow-lg shadow-orange-500/20"
            >
              <Plus className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar Nota Rápida'}
            </button>
          </div>

          {showStructuredFields && (
            <div className="pt-2 border-t border-purple-500/20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Cliente</label>
                <input
                  type="text"
                  list="qn-clients-list"
                  value={form.cliente}
                  onChange={(e) => handleSelectClientSuggestion(e.target.value)}
                  placeholder="Nombre del cliente"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
                <datalist id="qn-clients-list">
                  {clients.slice(0, 100).map((c) => (
                    <option key={c.id} value={c.nombre} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Teléfono</label>
                <input
                  type="text"
                  value={form.telefono}
                  onChange={(e) => setForm((prev) => ({ ...prev, telefono: e.target.value }))}
                  placeholder="300..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Dirección</label>
                <input
                  type="text"
                  value={form.direccion}
                  onChange={(e) => setForm((prev) => ({ ...prev, direccion: e.target.value }))}
                  placeholder="Dirección de entrega"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Producto / SKU</label>
                <input
                  type="text"
                  list="qn-products-list"
                  value={form.producto}
                  onChange={(e) => setForm((prev) => ({ ...prev, producto: e.target.value }))}
                  placeholder="SKU o nombre"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
                <datalist id="qn-products-list">
                  {activeProducts.slice(0, 150).map((p) => (
                    <option key={p.id} value={p.sku || p.nombre}>
                      {p.nombre}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Cantidad</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.cantidad}
                    onChange={(e) => setForm((prev) => ({ ...prev, cantidad: e.target.value }))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Precio Unit.</label>
                  <input
                    type="number"
                    min="0"
                    value={form.precioUnitario}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, precioUnitario: e.target.value }))
                    }
                    placeholder="Auto"
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Medio de Pago</label>
                  <select
                    value={form.medioPago}
                    onChange={(e) => setForm((prev) => ({ ...prev, medioPago: e.target.value }))}
                    className="w-full px-2 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                  >
                    {MEDIOS_PAGO_QUICK.map((mp) => (
                      <option key={mp} value={mp}>
                        {mp}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Estado</label>
                  <select
                    value={form.estadoPedido}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, estadoPedido: e.target.value }))
                    }
                    className="w-full px-2 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                  >
                    <option value="Pendiente">Pendiente</option>
                    <option value="Entregado">Entregado</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Domiciliario</label>
                <input
                  type="text"
                  list="qn-couriers-list"
                  value={form.domiciliario}
                  onChange={(e) => setForm((prev) => ({ ...prev, domiciliario: e.target.value }))}
                  placeholder="Nombre o vacío"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
                <datalist id="qn-couriers-list">
                  {activeCouriers.map((c) => (
                    <option key={c.id} value={c.nombre} />
                  ))}
                  <option value="Delivery App" />
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Domicilio ($)</label>
                <input
                  type="number"
                  min="0"
                  value={form.domicilioCosto}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, domicilioCosto: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Obs. adicionales</label>
                <input
                  type="text"
                  value={form.observaciones}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, observaciones: e.target.value }))
                  }
                  placeholder="Detalle extra"
                  className="w-full px-3 py-2 rounded-lg bg-[#0f1229] border border-purple-500/25 text-white outline-none"
                />
              </div>
            </div>
          )}
        </form>

        {/* Filters + Export / Direct Bulk Import Bridge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#121633] border border-purple-500/20 rounded-xl p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'PENDIENTE', label: `Pendientes (${pendingNotes.length})` },
              {
                id: 'PROCESADA',
                label: `Procesadas (${sortedNotes.length - pendingNotes.length})`
              },
              { id: 'TODAS', label: `Todas (${sortedNotes.length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  statusFilter === tab.id
                    ? 'bg-purple-600 text-white'
                    : 'bg-[#0f1229] text-slate-400 hover:text-white border border-purple-500/20'
                }`}
              >
                {tab.label}
              </button>
            ))}
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              title="Filtrar por fecha"
              className="px-2.5 py-1 rounded-lg bg-[#0f1229] border border-purple-500/25 text-xs text-slate-200 outline-none"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-[11px] text-slate-400 hover:text-white px-1.5"
              >
                Limpiar
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleExportBulk('xlsx')}
              disabled={filteredNotes.length === 0 && pendingNotes.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold disabled:opacity-40 transition"
              title="Descargar notas con columnas exactas de Carga Masiva"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleExportBulk('csv')}
              disabled={filteredNotes.length === 0 && pendingNotes.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 text-xs font-bold disabled:opacity-40 transition"
              title="Descargar CSV listo para Carga Masiva"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            {canBulkImport && typeof onSendToBulkImport === 'function' && (
              <button
                type="button"
                onClick={handleBridgeToBulkImport}
                disabled={pendingNotes.length === 0}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white text-xs font-black disabled:opacity-40 transition"
                title="Precargar notas pendientes directamente en Carga Masiva de Despachos"
              >
                <Upload className="w-3.5 h-3.5" /> Pasar a Carga Masiva
              </button>
            )}
          </div>
        </div>

        {/* Notes list */}
        <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
          {filteredNotes.length === 0 ? (
            <div className="text-center py-8 bg-[#121633]/60 border border-purple-500/15 rounded-xl text-xs text-slate-400">
              No hay notas rápidas en esta vista.
            </div>
          ) : (
            filteredNotes.map((note) => {
              const isProcessed = note.estado === 'PROCESADA';
              const canManage = isAdmin || canBulkImport || note.creadoPorId === activeOperator?.id;
              const canDelete = isAdmin || note.creadoPorId === activeOperator?.id;
              const isBusy = busyNoteId === note.id;

              return (
                <div
                  key={note.id}
                  className={`p-3 rounded-xl border transition ${
                    isProcessed
                      ? 'bg-[#111530]/60 border-emerald-500/20 opacity-75'
                      : 'bg-[#161a38] border-purple-500/25'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                            TYPE_STYLES[note.tipo] || TYPE_STYLES.DESPACHO
                          }`}
                        >
                          {note.tipo || 'DESPACHO'}
                        </span>
                        {isProcessed && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Procesada
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          {note.creadoPor} ({note.rol}) · {formatDateTime(note.fecha)}
                        </span>
                      </div>

                      <p className="text-sm text-white whitespace-pre-wrap break-words">
                        {note.texto}
                      </p>

                      {(note.cliente ||
                        note.producto ||
                        note.precioUnitario ||
                        note.domiciliario) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-300 pt-0.5">
                          {note.cliente && (
                            <span>
                              <strong className="text-purple-300">Cliente:</strong> {note.cliente}
                              {note.telefono ? ` (${note.telefono})` : ''}
                            </span>
                          )}
                          {note.producto && (
                            <span>
                              <strong className="text-purple-300">Prod:</strong>{' '}
                              {note.cantidad ? `${note.cantidad}x ` : ''}
                              {note.producto}
                            </span>
                          )}
                          {note.precioUnitario > 0 && (
                            <span className="text-orange-300 font-semibold">
                              {formatCOP(note.precioUnitario)}
                            </span>
                          )}
                          {note.medioPago && <span>Pago: {note.medioPago}</span>}
                          {note.domiciliario && <span>Domi: {note.domiciliario}</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canManage && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleProcessed(note)}
                          title={isProcessed ? 'Marcar pendiente' : 'Marcar como procesada'}
                          className={`p-1.5 rounded-lg border transition disabled:opacity-40 ${
                            isProcessed
                              ? 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                          }`}
                        >
                          {isProcessed ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteNote(note)}
                          title="Eliminar nota"
                          className="p-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 transition disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
