import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  GitMerge,
  Search,
  Users
} from 'lucide-react';
import { doc, runTransaction, writeBatch } from 'firebase/firestore';
import { Modal } from './ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  buildMergedClientProposal,
  calcularRepartoFinanciero,
  collectClientMergeReferences,
  compareClientsByNameDesc,
  formatCOP,
  formatFirestoreError,
  nextConsecutivo,
  pickRecommendedPrimaryClient,
  sanitizeLocationUrl
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const BATCH_OP_LIMIT = 350;

const commitChunkedOperations = async (operations) => {
  for (let i = 0; i < operations.length; i += BATCH_OP_LIMIT) {
    const slice = operations.slice(i, i + BATCH_OP_LIMIT);
    const batch = writeBatch(db);
    slice.forEach((apply) => apply(batch));
    await batch.commit();
  }
};

export default function MergeClientsModal({
  isOpen,
  onClose,
  clients = [],
  orders = [],
  movements = [],
  duplicateGroups = [],
  initialSelectedIds = [],
  activeOperator,
  config,
  showToast
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [primaryId, setPrimaryId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [mergedForm, setMergedForm] = useState({
    nombre: '',
    telefono: '',
    direccion: '',
    ubicacionUrl: '',
    tarifaTipo: 'Estándar',
    descuentoFijo: 0,
    limiteCredito: 0
  });
  const [merging, setMerging] = useState(false);

  const clientsById = useMemo(() => {
    const map = new Map();
    clients.forEach((c) => {
      if (c?.id) map.set(c.id, c);
    });
    return map;
  }, [clients]);

  const countsByClientId = useMemo(() => {
    const orderCounts = new Map();
    const movCounts = new Map();
    orders.forEach((o) => {
      if (o?.clienteId) {
        orderCounts.set(o.clienteId, (orderCounts.get(o.clienteId) || 0) + 1);
      }
    });
    movements.forEach((m) => {
      if (!m) return;
      const seen = new Set();
      if (m.clienteId) seen.add(m.clienteId);
      if (m.referenciaId && m.tipo !== 'ELIMINACION_MAESTRO') seen.add(m.referenciaId);
      seen.forEach((cid) => {
        if (clientsById.has(cid)) {
          movCounts.set(cid, (movCounts.get(cid) || 0) + 1);
        }
      });
    });
    return { orderCounts, movCounts };
  }, [orders, movements, clientsById]);

  const applySelectionGroup = (ids) => {
    const valid = [...new Set(ids)].filter((id) => clientsById.has(id));
    setSelectedIds(valid);
    const members = valid.map((id) => clientsById.get(id)).filter(Boolean);
    const best = pickRecommendedPrimaryClient(members, orders, movements);
    setPrimaryId(best?.id || valid[0] || '');
  };

  useEffect(() => {
    if (!isOpen) return;
    setSearchTerm('');
    if (Array.isArray(initialSelectedIds) && initialSelectedIds.length >= 2) {
      applySelectionGroup(initialSelectedIds);
    } else if (duplicateGroups.length > 0) {
      applySelectionGroup(duplicateGroups[0].clients.map((c) => c.id));
    } else {
      setSelectedIds([]);
      setPrimaryId('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialSelectedIds]);

  // Remove any IDs that disappeared due to live Firestore updates
  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => clientsById.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [isOpen, clientsById]);

  const selectedClients = useMemo(
    () => selectedIds.map((id) => clientsById.get(id)).filter(Boolean),
    [selectedIds, clientsById]
  );

  // Keep primaryId valid inside selectedClients
  useEffect(() => {
    if (selectedClients.length === 0) {
      if (primaryId) setPrimaryId('');
      return;
    }
    if (!selectedClients.some((c) => c.id === primaryId)) {
      const best = pickRecommendedPrimaryClient(selectedClients, orders, movements);
      setPrimaryId(best?.id || selectedClients[0].id);
    }
  }, [selectedClients, primaryId, orders, movements]);

  const primaryClient = useMemo(
    () => selectedClients.find((c) => c.id === primaryId) || null,
    [selectedClients, primaryId]
  );

  const duplicateClients = useMemo(
    () => selectedClients.filter((c) => c.id !== primaryId),
    [selectedClients, primaryId]
  );

  const proposal = useMemo(
    () => buildMergedClientProposal(primaryClient, duplicateClients),
    [primaryClient, duplicateClients]
  );

  // Re-hydrate editable merged form whenever primary or selected set changes
  useEffect(() => {
    if (!proposal) return;
    setMergedForm({
      nombre: proposal.nombre,
      telefono: proposal.telefono,
      direccion: proposal.direccion,
      ubicacionUrl: proposal.ubicacionUrl,
      tarifaTipo: proposal.tarifaTipo,
      descuentoFijo: proposal.descuentoFijo,
      limiteCredito: proposal.limiteCredito
    });
  }, [primaryId, selectedIds.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const mergeRefs = useMemo(
    () =>
      collectClientMergeReferences(
        primaryId,
        duplicateClients.map((c) => c.id),
        orders,
        movements
      ),
    [primaryId, duplicateClients, orders, movements]
  );

  const searchableClients = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...clients]
      .filter(
        (c) =>
          !q ||
          (c.nombre || '').toLowerCase().includes(q) ||
          (c.telefono || '').toLowerCase().includes(q) ||
          (c.direccion || '').toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aSel = selectedIds.includes(a.id) ? 1 : 0;
        const bSel = selectedIds.includes(b.id) ? 1 : 0;
        if (aSel !== bSel) return bSel - aSel;
        return compareClientsByNameDesc(a, b);
      });
  }, [clients, searchTerm, selectedIds]);

  const toggleClientSelection = (clientId) => {
    setSelectedIds((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]
    );
  };

  const handleConfirmMerge = async (event) => {
    event.preventDefault();
    if (!primaryClient || duplicateClients.length === 0) {
      return showToast('Selecciona al menos 2 registros de cliente para unificar', 'warning');
    }
    const cleanName = String(mergedForm.nombre || '').trim();
    if (!cleanName) {
      return showToast('El nombre final del cliente es obligatorio', 'warning');
    }
    const cleanUrl = sanitizeLocationUrl(mergedForm.ubicacionUrl);
    if (cleanUrl === null) {
      return showToast('La URL de ubicación debe iniciar con http:// o https://', 'warning');
    }
    const tarifaTipo = mergedForm.tarifaTipo === 'Especial' ? 'Especial' : 'Estándar';
    const descuentoFijo =
      tarifaTipo === 'Especial' ? Math.max(0, Math.min(100, Number(mergedForm.descuentoFijo) || 0)) : 0;
    const limiteCredito = Math.max(0, Math.round(Number(mergedForm.limiteCredito) || 0));

    const duplicateIds = duplicateClients.map((c) => c.id);
    const duplicateSummaryLabels = duplicateClients.map(
      (c) => `${c.nombre || 'Sin nombre'}${c.telefono ? ` (${c.telefono})` : ''}`
    );

    setMerging(true);
    try {
      const nowIso = new Date().toISOString();

      // 1. Reassign all linked orders & movements from duplicates -> primary (idempotent & chunked)
      const refOperations = [];
      mergeRefs.ordersToUpdate.forEach((order) => {
        refOperations.push((batch) => {
          batch.update(getDocRef('orders', order.id), {
            clienteId: primaryClient.id,
            clienteNombre: cleanName
          });
        });
      });
      mergeRefs.movementsToUpdate.forEach(({ movement, patch }) => {
        refOperations.push((batch) => {
          batch.update(getDocRef('movements', movement.id), patch);
        });
      });
      if (refOperations.length > 0) {
        await commitChunkedOperations(refOperations);
      }

      // 2. Atomically sum LIVE balances onto primary, update primary details, zero balances on duplicates,
      //    and immediately delete duplicates that already have zero balances in Firestore.
      let transferredCxC = 0;
      let transferredAFavor = 0;
      let liveMergedCxC = 0;
      let liveMergedAFavor = 0;
      let netFavorAppliedToCxC = 0;
      const duplicatesNeedingSecondDelete = [];

      await runTransaction(db, async (tx) => {
        const primaryRef = getDocRef('clients', primaryClient.id);
        const primarySnap = await tx.get(primaryRef);
        if (!primarySnap.exists()) {
          throw new Error('El cliente principal seleccionado ya no existe.');
        }

        const dupSnaps = [];
        for (const dupId of duplicateIds) {
          const dupRef = getDocRef('clients', dupId);
          const snap = await tx.get(dupRef);
          if (snap.exists()) {
            dupSnaps.push({ id: dupId, ref: dupRef, data: snap.data() });
          }
        }

        const primaryData = primarySnap.data();
        const baseCxC = Math.max(0, Math.round(Number(primaryData.saldoCxC) || 0));
        const baseAFavor = Math.max(0, Math.round(Number(primaryData.saldoAFavor) || 0));

        transferredCxC = 0;
        transferredAFavor = 0;
        duplicatesNeedingSecondDelete.length = 0;

        dupSnaps.forEach(({ id, ref, data }) => {
          const dCxC = Math.max(0, Math.round(Number(data.saldoCxC) || 0));
          const dAFavor = Math.max(0, Math.round(Number(data.saldoAFavor) || 0));
          transferredCxC += dCxC;
          transferredAFavor += dAFavor;
          if (dCxC === 0 && dAFavor === 0) {
            // Rules allow direct delete when stored resource.data already has 0 balances
            tx.delete(ref);
          } else {
            // Zero balances first so post-transaction delete satisfies firestore.rules
            tx.update(ref, { saldoCxC: 0, saldoAFavor: 0 });
            duplicatesNeedingSecondDelete.push(id);
          }
        });

        const rawMergedCxC = baseCxC + transferredCxC;
        const rawMergedAFavor = baseAFavor + transferredAFavor;
        netFavorAppliedToCxC = Math.min(rawMergedCxC, rawMergedAFavor);
        liveMergedCxC = rawMergedCxC - netFavorAppliedToCxC;
        liveMergedAFavor = rawMergedAFavor - netFavorAppliedToCxC;

        const netCrossMovRef = netFavorAppliedToCxC > 0 ? doc(getColRef('movements')) : null;

        tx.update(primaryRef, {
          nombre: cleanName,
          telefono: String(mergedForm.telefono || '').trim().slice(0, 40),
          direccion: String(mergedForm.direccion || '').trim().slice(0, 250),
          ubicacionUrl: cleanUrl,
          tarifaTipo,
          descuentoFijo,
          limiteCredito,
          saldoCxC: liveMergedCxC,
          saldoAFavor: liveMergedAFavor,
          ...(netCrossMovRef ? { ultimoAbonoMovimientoId: netCrossMovRef.id } : {})
        });

        if (netFavorAppliedToCxC > 0 && netCrossMovRef) {
          const split = calcularRepartoFinanciero(
            netFavorAppliedToCxC,
            Math.round(netFavorAppliedToCxC * 0.7),
            config?.porcentajeOperativo
          );
          tx.set(netCrossMovRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Cruce automático de Saldo a Favor contra crédito CxC al unificar cliente "${cleanName}"`,
            monto: netFavorAppliedToCxC,
            deltaEfectivo: 0,
            deltaTransferencia: 0,
            deltaDatafono: 0,
            costoReposicion: split.costoReposicion,
            montoOperativo: split.montoOperativo,
            montoUtilidad: split.montoUtilidad,
            medioPago: 'Saldo a Favor',
            usuario: activeOperator?.nombre || 'Administrador',
            rol: 'Administrador',
            fecha: nowIso,
            referenciaId: primaryClient.id
          });
        }
      });

      // 3. Delete any remaining duplicates whose balances were zeroed in Step 2 + write audit movement
      const finalBatch = writeBatch(db);
      duplicatesNeedingSecondDelete.forEach((dupId) => {
        finalBatch.delete(getDocRef('clients', dupId));
      });
      const auditRef = doc(getColRef('movements'));
      finalBatch.set(auditRef, {
        consecutivo: nextConsecutivo('MOV'),
        tipo: 'FUSION_CLIENTES',
        descripcion: `Unificación de ${duplicateIds.length + 1} registros en "${cleanName}". Eliminados: ${duplicateSummaryLabels.join(', ')}. Pedidos reasignados: ${mergeRefs.ordersToUpdate.length}, movimientos: ${mergeRefs.movementsToUpdate.length}, CxC transferida: ${formatCOP(transferredCxC)}, saldo a favor transferido: ${formatCOP(transferredAFavor)}${netFavorAppliedToCxC > 0 ? `, saldo a favor cruzado a CxC: ${formatCOP(netFavorAppliedToCxC)}` : ''}.`.slice(
          0,
          980
        ),
        referenciaId: primaryClient.id,
        clienteId: primaryClient.id,
        monto: 0,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Sistema',
        usuario: activeOperator?.nombre || 'Administrador',
        rol: 'Administrador',
        fecha: nowIso
      });
      await finalBatch.commit();

      logSystemActivity({
        operator: activeOperator,
        accion: 'CLIENTES_UNIFICADOS',
        categoria: 'MAESTROS',
        descripcion: `Unificados ${duplicateIds.length + 1} registros en cliente "${cleanName}" (${mergeRefs.ordersToUpdate.length} pedidos y ${mergeRefs.movementsToUpdate.length} movimientos reasignados)`,
        referenciaId: primaryClient.id,
        config,
        fecha: nowIso
      });

      showToast(
        `Clientes unificados en "${cleanName}" (${duplicateIds.length} duplicado${duplicateIds.length === 1 ? '' : 's'} eliminado${duplicateIds.length === 1 ? '' : 's'})`
      );

      // If more duplicate groups remain, advance to the next one automatically; otherwise close
      const remainingGroup = duplicateGroups.find(
        (g) => !g.clients.some((c) => c.id === primaryClient.id || duplicateIds.includes(c.id))
      );
      if (remainingGroup) {
        applySelectionGroup(remainingGroup.clients.map((c) => c.id));
      } else {
        onClose();
      }
    } catch (err) {
      console.error('Error unificando clientes:', err);
      showToast(
        formatFirestoreError(err, 'No fue posible unificar los clientes.', 'Unificar clientes'),
        'error'
      );
    } finally {
      setMerging(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !merging && onClose()}
      title="Unificar Clientes Duplicados"
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleConfirmMerge} className="space-y-4">
        <div className="rounded-xl bg-purple-500/10 border border-purple-500/25 p-3 text-xs text-purple-100 leading-relaxed">
          Une 2 o más registros del mismo cliente en uno solo. Todos sus <strong>pedidos</strong>,{' '}
          <strong>abonos/cruces</strong>, <strong>cartera CxC</strong> y{' '}
          <strong>saldos a favor</strong> se conservarán y sumarán automáticamente en el cliente
          principal.
        </div>

        {/* Detected duplicate groups quick switcher */}
        {duplicateGroups.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Duplicados detectados automáticamente ({duplicateGroups.length}{' '}
              {duplicateGroups.length === 1 ? 'grupo' : 'grupos'})
            </p>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              {duplicateGroups.map((group) => {
                const groupIds = group.clients.map((c) => c.id);
                const isActive =
                  groupIds.length === selectedIds.length &&
                  groupIds.every((id) => selectedIds.includes(id));
                return (
                  <button
                    key={group.key}
                    type="button"
                    disabled={merging}
                    onClick={() => applySelectionGroup(groupIds)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition text-left ${
                      isActive
                        ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                        : 'bg-[#161a38] border-purple-500/25 text-slate-300 hover:border-amber-400/50'
                    }`}
                  >
                    <span>{group.label}</span>{' '}
                    <span className="text-[10px] opacity-80">
                      ({group.clients.length} · {group.reason})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 1: Select clients to merge */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-white">
              1. Selecciona los registros a unir ({selectedClients.length} seleccionados)
            </p>
            <div className="relative sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente para agregar..."
                className="w-full pl-8 pr-3 py-1.5 bg-[#161a38] border border-purple-500/25 rounded-lg text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-purple-500/20 bg-[#0b0e20] divide-y divide-purple-500/10">
            {searchableClients.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">
                No se encontraron clientes con ese criterio.
              </p>
            ) : (
              searchableClients.map((c) => {
                const checked = selectedIds.includes(c.id);
                const orderCount = countsByClientId.orderCounts.get(c.id) || 0;
                const movCount = countsByClientId.movCounts.get(c.id) || 0;
                const hasUrl = Boolean(sanitizeLocationUrl(c.ubicacionUrl));
                return (
                  <label
                    key={c.id}
                    className={`flex items-start gap-2.5 p-2.5 cursor-pointer transition text-xs ${
                      checked ? 'bg-purple-600/15' : 'hover:bg-[#161a38]/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={merging}
                      onChange={() => toggleClientSelection(c.id)}
                      className="mt-0.5 accent-orange-500 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-bold text-white">{c.nombre}</span>
                        {hasUrl && (
                          <span className="text-[10px] font-semibold text-cyan-300 inline-flex items-center gap-0.5">
                            <ExternalLink className="w-2.5 h-2.5" /> Con ubicación
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">
                        {c.telefono || 'Sin teléfono'}
                        {c.direccion ? ` · ${c.direccion}` : ' · Sin dirección'}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Pedidos: <strong className="text-slate-200">{orderCount}</strong> ·
                        Movimientos: <strong className="text-slate-200">{movCount}</strong>
                        {Number(c.saldoCxC || 0) > 0 && (
                          <span className="text-amber-300 font-semibold">
                            {' '}
                            · CxC: {formatCOP(c.saldoCxC)}
                          </span>
                        )}
                        {Number(c.saldoAFavor || 0) > 0 && (
                          <span className="text-emerald-300 font-semibold">
                            {' '}
                            · A favor: {formatCOP(c.saldoAFavor)}
                          </span>
                        )}
                      </p>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Step 2: Choose primary record to keep */}
        {selectedClients.length >= 2 && (
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-white">
              2. Elige el registro principal (el que se conservará)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {selectedClients.map((c) => {
                const isPrimary = c.id === primaryId;
                const orderCount = countsByClientId.orderCounts.get(c.id) || 0;
                const movCount = countsByClientId.movCounts.get(c.id) || 0;
                const url = sanitizeLocationUrl(c.ubicacionUrl);
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={merging}
                    onClick={() => setPrimaryId(c.id)}
                    className={`text-left p-3 rounded-xl border transition space-y-1 ${
                      isPrimary
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-white'
                        : 'bg-[#161a38] border-purple-500/20 text-slate-300 hover:border-purple-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs truncate">{c.nombre}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          isPrimary
                            ? 'bg-emerald-500/30 text-emerald-200'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {isPrimary ? 'Principal (se conserva)' : 'Se unirá y eliminará'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 truncate">
                      {c.telefono || 'Sin teléfono'} {c.direccion ? `· ${c.direccion}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                      <span>{orderCount} pedidos</span>
                      <span>· {movCount} movs</span>
                      {url && <span className="text-cyan-300 font-semibold">· Ubicación Maps</span>}
                      {Number(c.saldoCxC || 0) > 0 && (
                        <span className="text-amber-300 font-semibold">
                          · CxC {formatCOP(c.saldoCxC)}
                        </span>
                      )}
                      {Number(c.saldoAFavor || 0) > 0 && (
                        <span className="text-emerald-300 font-semibold">
                          · Favor {formatCOP(c.saldoAFavor)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 3: Review & edit final consolidated profile */}
        {primaryClient && duplicateClients.length > 0 && proposal && (
          <div className="space-y-3 rounded-xl border border-purple-500/25 bg-[#121633] p-3.5">
            <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              3. Verifica los datos finales del cliente unificado
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nombre final *</label>
                <input
                  required
                  value={mergedForm.nombre}
                  onChange={(e) => setMergedForm({ ...mergedForm, nombre: e.target.value })}
                  className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Teléfono</label>
                <input
                  value={mergedForm.telefono}
                  onChange={(e) => setMergedForm({ ...mergedForm, telefono: e.target.value })}
                  className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Dirección de entrega</label>
                <input
                  value={mergedForm.direccion}
                  onChange={(e) => setMergedForm({ ...mergedForm, direccion: e.target.value })}
                  className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Enlace de ubicación (Maps / Waze)
                </label>
                <input
                  type="url"
                  placeholder="https://maps.app.goo.gl/..."
                  value={mergedForm.ubicacionUrl}
                  onChange={(e) => setMergedForm({ ...mergedForm, ubicacionUrl: e.target.value })}
                  className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Tarifa</label>
                  <select
                    value={mergedForm.tarifaTipo}
                    onChange={(e) => setMergedForm({ ...mergedForm, tarifaTipo: e.target.value })}
                    className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                  >
                    <option value="Estándar">Estándar</option>
                    <option value="Especial">Especial</option>
                  </select>
                </div>
                {mergedForm.tarifaTipo === 'Especial' && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">% Descuento</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={mergedForm.descuentoFijo}
                      onChange={(e) =>
                        setMergedForm({ ...mergedForm, descuentoFijo: e.target.value })
                      }
                      className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Límite de crédito ($)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={mergedForm.limiteCredito}
                  onChange={(e) => setMergedForm({ ...mergedForm, limiteCredito: e.target.value })}
                  className="w-full p-2 bg-[#0b0e20] border border-purple-500/25 rounded-lg text-xs text-white"
                />
              </div>
            </div>

            {/* Summary box */}
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs space-y-1.5">
              <p className="font-bold text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Resumen de la unificación (irreversible)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-200">
                <div>
                  <span className="text-slate-400 block">Duplicados a eliminar</span>
                  <strong className="text-rose-300">{duplicateClients.length}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Pedidos a reasignar</span>
                  <strong className="text-white">{mergeRefs.ordersToUpdate.length}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Movimientos a reasignar</span>
                  <strong className="text-white">{mergeRefs.movementsToUpdate.length}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">CxC total unificada</span>
                  <strong className="text-purple-300">{formatCOP(proposal.saldoCxC)}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Saldo a favor unificado</span>
                  <strong className="text-emerald-300">{formatCOP(proposal.saldoAFavor)}</strong>
                </div>
                {proposal.saldoAFavorCruzado > 0 && (
                  <div className="col-span-2 sm:col-span-3 text-[11px] text-indigo-200 bg-indigo-500/15 border border-indigo-400/35 rounded-lg px-2.5 py-1.5">
                    Cruce automático: se abonarán{' '}
                    <strong>{formatCOP(proposal.saldoAFavorCruzado)}</strong> del saldo a favor
                    directamente a la cartera CxC del cliente unificado.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={merging}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-[#161a38] hover:bg-[#1e234a] text-slate-300 text-xs font-bold"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={merging || !primaryClient || duplicateClients.length === 0}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md"
          >
            {merging ? (
              <>Unificando registros...</>
            ) : (
              <>
                <GitMerge className="w-4 h-4" />
                Unificar {selectedClients.length >= 2 ? `${selectedClients.length} registros` : 'clientes'}
                {selectedClients.length >= 2 && <Check className="w-3.5 h-3.5" />}
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
