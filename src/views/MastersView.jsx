import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Delete,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  GitMerge,
  PackagePlus,
  Plus,
  Search,
  UserCheck,
  UserX
} from 'lucide-react';
import { doc } from 'firebase/firestore';
import BulkImportModal from '../components/BulkImportModal';
import DuplicateClientAlertModal from '../components/DuplicateClientAlertModal';
import MergeClientsModal from '../components/MergeClientsModal';
import { ConfirmModal, Modal } from '../components/ui';
import { addDoc, db, getColRef, getDocRef, runTransaction, updateDoc, writeBatch } from '../firebase';
import {
  compareClientsByNameDesc,
  compareProductsBySkuAsc,
  computeStockReplenishment,
  findDuplicateClientGroups,
  findMatchingExistingClients,
  formatCOP,
  formatFirestoreError,
  formatQuantity,
  nextConsecutivo,
  parseQuantityInput,
  roundQuantity,
  sanitizeLocationUrl
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

export default function MastersView({
  products,
  clients,
  suppliers,
  orders,
  movements,
  isAdmin,
  config,
  activeOperator,
  showToast
}) {
  const [tab, setTab] = useState('products');
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState(null);
  const [duplicateClientPrompt, setDuplicateClientPrompt] = useState(null);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeInitialIds, setMergeInitialIds] = useState([]);
  const [onlyPendingIngress, setOnlyPendingIngress] = useState(false);
  const [ingressModalProduct, setIngressModalProduct] = useState(null);
  const [ingressQty, setIngressQty] = useState('');
  const [ingressNote, setIngressNote] = useState('');
  const [coverPendingOnEdit, setCoverPendingOnEdit] = useState(true);

  const queryText = searchTerm.trim().toLowerCase();

  const pendingIngressSummary = useMemo(() => {
    let count = 0;
    let totalUnits = 0;
    for (const p of products) {
      const pending = roundQuantity(Number(p.unidadesPendientesIngreso) || 0);
      if (pending > 0) {
        count += 1;
        totalUnits = roundQuantity(totalUnits + pending);
      }
    }
    return { count, totalUnits };
  }, [products]);

  const clientFormMatches = useMemo(() => {
    if (!modalOpen || tab !== 'clients') return [];
    return findMatchingExistingClients(form, clients, {
      excludeClientId: form.id || null
    });
  }, [modalOpen, tab, form, clients]);

  const duplicateClientGroups = useMemo(() => findDuplicateClientGroups(clients), [clients]);
  const duplicateGroupByClientId = useMemo(() => {
    const map = new Map();
    duplicateClientGroups.forEach((group) => {
      group.clients.forEach((c) => {
        map.set(c.id, group);
      });
    });
    return map;
  }, [duplicateClientGroups]);

  const openMergeModal = (clientIds = []) => {
    setMergeInitialIds(Array.isArray(clientIds) ? clientIds : []);
    setMergeModalOpen(true);
  };

  const openIngressModal = (product) => {
    const pending = roundQuantity(Number(product?.unidadesPendientesIngreso) || 0);
    setIngressModalProduct(product);
    setIngressQty(pending > 0 ? String(pending) : '1');
    setIngressNote('');
  };

  const filteredProducts = useMemo(
    () =>
      products
        .filter((p) => {
          if (onlyPendingIngress && roundQuantity(Number(p.unidadesPendientesIngreso) || 0) <= 0) {
            return false;
          }
          return (
            !queryText ||
            (p.nombre || '').toLowerCase().includes(queryText) ||
            (p.sku || '').toLowerCase().includes(queryText)
          );
        })
        .sort(compareProductsBySkuAsc),
    [products, queryText, onlyPendingIngress]
  );

  const filteredClients = useMemo(
    () =>
      clients
        .filter(
          (c) =>
            !queryText ||
            (c.nombre || '').toLowerCase().includes(queryText) ||
            (c.telefono || '').toLowerCase().includes(queryText) ||
            (c.direccion || '').toLowerCase().includes(queryText)
        )
        .sort(compareClientsByNameDesc),
    [clients, queryText]
  );

  const filteredSuppliers = useMemo(
    () =>
      suppliers.filter(
        (s) =>
          !queryText ||
          (s.nombre || '').toLowerCase().includes(queryText) ||
          (s.contacto || '').toLowerCase().includes(queryText) ||
          (s.telefono || '').toLowerCase().includes(queryText)
      ),
    [suppliers, queryText]
  );

  const openNew = () => {
    if (tab === 'products') {
      setForm({ sku: '', nombre: '', costo: 0, precio: 0, stock: 0, minStock: 5, activo: true });
    } else if (tab === 'clients') {
      setForm({
        nombre: '',
        telefono: '',
        direccion: '',
        ubicacionUrl: '',
        tarifaTipo: 'Estándar',
        descuentoFijo: 0,
        limiteCredito: 500000,
        saldoCxC: 0,
        saldoAFavor: 0
      });
    } else if (tab === 'suppliers') {
      setForm({ nombre: '', contacto: '', telefono: '', saldoCxP: 0 });
    }
    setModalOpen(true);
  };

  const requestDelete = (record) => {
    if (!isAdmin) return showToast('Solo el administrador puede eliminar registros', 'warning');

    if (tab === 'products') {
      if (Number(record.stock || 0) !== 0) {
        return showToast(
          'Ajusta primero el stock a cero; no se elimina un producto con existencias',
          'warning'
        );
      }
      if (Number(record.unidadesPendientesIngreso || 0) > 0) {
        return showToast(
          'Este producto tiene unidades pendientes de ingresar. Registra primero su ingreso antes de eliminarlo.',
          'warning'
        );
      }
      if (orders.some((order) => (order.items || []).some((item) => item.productId === record.id))) {
        return showToast(
          'No se puede eliminar: el producto está referenciado por pedidos. Archívalo para proteger el historial.',
          'warning'
        );
      }
      if (
        movements.some(
          (movement) =>
            movement.referenciaId === record.id &&
            ['INVENTARIO_ALTA', 'AJUSTE_INVENTARIO', 'COMPRA_PROVEEDOR', 'COMPRA_CREDITO'].includes(
              movement.tipo
            )
        )
      ) {
        return showToast(
          'No se puede eliminar: el producto tiene movimientos históricos. Archívalo para conservar la trazabilidad.',
          'warning'
        );
      }
    }

    if (tab === 'clients') {
      if (Number(record.saldoCxC || 0) > 0) {
        return showToast('No se puede eliminar un cliente con cartera pendiente', 'warning');
      }
      if (Number(record.saldoAFavor || 0) > 0) {
        return showToast('No se puede eliminar un cliente con saldo a favor vigente', 'warning');
      }
      if (orders.some((order) => order.clienteId === record.id)) {
        return showToast(
          'No se puede eliminar: el cliente tiene historial de pedidos. Conserva el registro para proteger la trazabilidad.',
          'warning'
        );
      }
      if (
        movements.some(
          (movement) =>
            (movement.referenciaId === record.id && movement.tipo === 'ABONO_CLIENTE') ||
            movement.clienteId === record.id
        )
      ) {
        return showToast(
          'No se puede eliminar: el cliente tiene movimientos históricos de cartera o cruces.',
          'warning'
        );
      }
    }

    if (tab === 'suppliers') {
      if (Number(record.saldoCxP || 0) > 0) {
        return showToast('No se puede eliminar un proveedor con deuda pendiente', 'warning');
      }
      if (
        movements.some(
          (movement) =>
            movement.proveedorId === record.id || movement.referenciaProveedorId === record.id
        )
      ) {
        return showToast(
          'No se puede eliminar: el proveedor tiene movimientos históricos. Conserva el registro para proteger la trazabilidad.',
          'warning'
        );
      }
    }

    setConfirmDeleteRecord(record);
  };

  const confirmDelete = async () => {
    const record = confirmDeleteRecord;
    if (!record) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.delete(getDocRef(tab, record.id));
      const auditRef = doc(getColRef('movements'));
      batch.set(auditRef, {
        consecutivo: nextConsecutivo('MOV'),
        tipo: 'ELIMINACION_MAESTRO',
        descripcion: `Eliminación de ${tab}: ${record.nombre}`,
        referenciaId: record.id,
        monto: 0,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Sistema',
        usuario: activeOperator?.nombre || 'Administrador',
        rol: 'Administrador',
        fecha: new Date().toISOString()
      });
      await batch.commit();
      logSystemActivity({
        operator: activeOperator,
        accion: 'MAESTRO_ELIMINADO',
        categoria: tab === 'products' ? 'INVENTARIO' : 'MAESTROS',
        descripcion: `Eliminación de ${tab}: ${record.nombre}`,
        referenciaId: record.id,
        config
      });
      setConfirmDeleteRecord(null);
      showToast('Registro eliminado y acción auditada', 'warning');
    } catch (err) {
      console.error(err);
      showToast(
        formatFirestoreError(err, 'Error eliminando registro. Verifica permisos de Firestore.'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProductActive = async (product) => {
    if (!isAdmin) {
      return showToast('Solo el administrador puede cambiar el estado de productos', 'warning');
    }
    const nextActive = product.activo === false;
    setBusyId(product.id);
    try {
      const batch = writeBatch(db);
      batch.update(getDocRef('products', product.id), { activo: nextActive });
      const auditRef = doc(getColRef('movements'));
      batch.set(auditRef, {
        consecutivo: nextConsecutivo('MOV'),
        tipo: nextActive ? 'PRODUCTO_REACTIVADO' : 'PRODUCTO_ARCHIVADO',
        descripcion: `${nextActive ? 'Reactivación' : 'Archivado'} de producto: ${product.nombre}`,
        referenciaId: product.id,
        monto: 0,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Sistema',
        usuario: activeOperator?.nombre || '',
        rol: 'Administrador',
        fecha: new Date().toISOString()
      });
      await batch.commit();
      logSystemActivity({
        operator: activeOperator,
        accion: 'PRODUCTO_ESTADO',
        categoria: 'INVENTARIO',
        descripcion: `Producto ${nextActive ? 'reactivado' : 'archivado'}: ${product.nombre}`,
        referenciaId: product.id,
        config
      });
      showToast(nextActive ? 'Producto reactivado' : 'Producto archivado');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible cambiar el estado del producto'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmIngress = async (event) => {
    event.preventDefault();
    if (!isAdmin || !ingressModalProduct) return;
    const qty = parseQuantityInput(ingressQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return showToast('Ingresa una cantidad válida mayor a cero', 'warning');
    }

    const productRef = getDocRef('products', ingressModalProduct.id);
    const auditRef = doc(getColRef('movements'));
    const cleanNote = ingressNote.trim().slice(0, 200);
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let summaryResult = null;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(productRef);
        if (!snap.exists()) throw new Error('El producto ya no existe');
        const live = snap.data();
        const liveStock = roundQuantity(Number(live.stock) || 0);
        const livePending = roundQuantity(Number(live.unidadesPendientesIngreso) || 0);
        const rep = computeStockReplenishment({
          liveStock,
          livePending,
          addedQty: qty,
          coverPendingFirst: true
        });
        tx.update(productRef, {
          stock: rep.nextStock,
          unidadesPendientesIngreso: rep.nextPending
        });
        tx.set(auditRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'AJUSTE_INVENTARIO',
          descripcion: `Ingreso unidades pendientes (${live.nombre}): +${formatQuantity(qty)} u. (cubre ${formatQuantity(rep.pendingCovered)} pend.${rep.stockAdded > 0 ? `, +${formatQuantity(rep.stockAdded)} a stock` : ''})${cleanNote ? ` · ${cleanNote}` : ''}`,
          referenciaId: productRef.id,
          productoId: productRef.id,
          stockAnterior: liveStock,
          stockNuevo: rep.nextStock,
          diferencia: rep.stockAdded,
          pendientesAnterior: livePending,
          pendientesNuevo: rep.nextPending,
          pendientesCubiertas: rep.pendingCovered,
          monto: 0,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Sistema',
          usuario: activeOperator?.nombre || 'Administrador',
          rol: activeOperator?.rol || 'Administrador',
          fecha: nowIso
        });
        summaryResult = { nombre: live.nombre, ...rep };
      });

      if (summaryResult) {
        logSystemActivity({
          operator: activeOperator,
          accion: 'INGRESO_PENDIENTES_INVENTARIO',
          categoria: 'INVENTARIO',
          descripcion: `Ingreso de ${formatQuantity(qty)} u. a ${summaryResult.nombre} (cubiertas: ${formatQuantity(summaryResult.pendingCovered)}, stock final: ${formatQuantity(summaryResult.nextStock)}, pendientes restantes: ${formatQuantity(summaryResult.nextPending)})`,
          referenciaId: ingressModalProduct.id,
          config
        });
        showToast(
          summaryResult.nextPending === 0
            ? `Unidades ingresadas: pendientes de "${summaryResult.nombre}" saldadas${summaryResult.stockAdded > 0 ? ` (+${formatQuantity(summaryResult.stockAdded)} a stock)` : ''}.`
            : `Ingreso registrado: quedan ${formatQuantity(summaryResult.nextPending)} unidades pendientes de ingresar.`
        );
      }
      setIngressModalProduct(null);
      setIngressQty('');
      setIngressNote('');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error registrando ingreso de unidades'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const persistRecord = async (payload) => {
    setSaving(true);
    try {
      if (form.id) {
        const { id, ...rest } = payload;
        const currentList = tab === 'products' ? products : tab === 'clients' ? clients : suppliers;
        const existingRec = currentList.find((item) => item.id === id);
        if (existingRec) {
          const hasChanges = Object.entries(rest).some(([k, v]) => {
            const cur = existingRec[k];
            if (typeof v === 'number') return Number(cur ?? 0) !== v;
            if (typeof v === 'boolean') return Boolean(cur) !== v;
            return String(cur ?? '') !== String(v ?? '');
          });
          if (!hasChanges) {
            showToast('No se detectaron cambios para guardar', 'warning');
            setModalOpen(false);
            return;
          }
        }
        if (tab === 'products') {
          const productRef = getDocRef('products', id);
          const auditRef = doc(getColRef('movements'));
          await runTransaction(db, async (tx) => {
            const currentSnap = await tx.get(productRef);
            if (!currentSnap.exists()) throw new Error('El producto ya no existe');
            const liveData = currentSnap.data();
            const currentStock = roundQuantity(Number(liveData.stock) || 0);
            const currentPending = roundQuantity(Number(liveData.unidadesPendientesIngreso) || 0);

            let finalStock = roundQuantity(rest.stock);
            let finalPending =
              rest.unidadesPendientesIngreso !== undefined
                ? roundQuantity(rest.unidadesPendientesIngreso)
                : currentPending;
            let pendingCovered = 0;

            if (coverPendingOnEdit && currentPending > 0 && finalStock > currentStock) {
              const addedDelta = roundQuantity(finalStock - currentStock);
              const rep = computeStockReplenishment({
                liveStock: currentStock,
                livePending: currentPending,
                addedQty: addedDelta,
                coverPendingFirst: true
              });
              finalStock = rep.nextStock;
              finalPending = rep.nextPending;
              pendingCovered = rep.pendingCovered;
            }

            tx.update(productRef, {
              ...rest,
              stock: finalStock,
              unidadesPendientesIngreso: finalPending
            });
            if (finalStock !== currentStock || finalPending !== currentPending) {
              tx.set(auditRef, {
                consecutivo: nextConsecutivo('MOV'),
                tipo: 'AJUSTE_INVENTARIO',
                descripcion: `Ajuste manual de inventario: ${payload.nombre}${pendingCovered > 0 ? ` (cubre ${formatQuantity(pendingCovered)} u. pendientes de ingresar)` : ''}`,
                referenciaId: id,
                productoId: id,
                stockAnterior: currentStock,
                stockNuevo: finalStock,
                diferencia: roundQuantity(finalStock - currentStock),
                pendientesAnterior: currentPending,
                pendientesNuevo: finalPending,
                monto: 0,
                costoReposicion: 0,
                montoOperativo: 0,
                montoUtilidad: 0,
                medioPago: 'Sistema',
                usuario: activeOperator?.nombre || '',
                rol: activeOperator?.rol || '',
                fecha: new Date().toISOString()
              });
            }
          });
        } else {
          await updateDoc(getDocRef(tab, id), rest);
        }
      } else if (tab === 'products') {
        delete payload.id;
        const batch = writeBatch(db);
        const productRef = doc(getColRef('products'));
        const auditRef = payload.stock > 0 ? doc(getColRef('movements')) : null;
        batch.set(productRef, {
          ...payload,
          creadoPor: activeOperator?.nombre || '',
          creadoPorId: activeOperator?.id || '',
          ...(auditRef ? { ultimoMovimientoAltaId: auditRef.id } : {})
        });
        if (auditRef) {
          batch.set(auditRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'INVENTARIO_ALTA',
            descripcion: `Inventario inicial: ${payload.nombre}`,
            referenciaId: productRef.id,
            productoId: productRef.id,
            stockAnterior: 0,
            stockNuevo: payload.stock,
            diferencia: payload.stock,
            monto: 0,
            costoReposicion: 0,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: 'Sistema',
            usuario: activeOperator?.nombre || '',
            rol: activeOperator?.rol || '',
            fecha: new Date().toISOString()
          });
        }
        await batch.commit();
      } else {
        delete payload.id;
        await addDoc(getColRef(tab), payload);
      }

      logSystemActivity({
        operator: activeOperator,
        accion:
          tab === 'products'
            ? form.id
              ? 'PRODUCTO_EDITADO'
              : 'PRODUCTO_CREADO'
            : tab === 'clients'
              ? form.id
                ? 'CLIENTE_EDITADO'
                : 'CLIENTE_CREADO'
              : form.id
                ? 'PROVEEDOR_EDITADO'
                : 'PROVEEDOR_CREADO',
        categoria: tab === 'products' ? 'INVENTARIO' : 'MAESTROS',
        descripcion: `${form.id ? 'Actualización' : 'Creación'} de ${
          tab === 'products' ? 'producto' : tab === 'clients' ? 'cliente' : 'proveedor'
        }: ${payload.nombre}`,
        referenciaId: form.id || null,
        config
      });

      setDuplicateClientPrompt(null);
      setModalOpen(false);
      showToast('Registro guardado');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error guardando registro'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (form.id && !isAdmin) {
      return showToast('Solo el administrador puede editar registros existentes', 'warning');
    }
    if (!form.nombre?.trim()) return showToast('El nombre es obligatorio', 'warning');

    const payload = { ...form, nombre: form.nombre.trim() };
    if (tab === 'products') {
      payload.sku = (payload.sku || '').trim();
      payload.costo = isAdmin ? Math.round(Number(payload.costo)) : 0;
      payload.precio = Math.round(Number(payload.precio));
      payload.stock = parseQuantityInput(payload.stock, { allowZero: true });
      payload.minStock = parseQuantityInput(payload.minStock, { allowZero: true });
      payload.activo = isAdmin ? payload.activo !== false : true;
      if (form.id && isAdmin && payload.unidadesPendientesIngreso !== undefined) {
        const parsedPending = parseQuantityInput(payload.unidadesPendientesIngreso, { allowZero: true });
        if (!Number.isFinite(parsedPending) || parsedPending < 0) {
          return showToast('Las unidades pendientes de ingresar deben ser un número válido >= 0', 'warning');
        }
        payload.unidadesPendientesIngreso = parsedPending;
      } else if (!form.id) {
        payload.unidadesPendientesIngreso = 0;
      }
      if (
        ![payload.costo, payload.precio, payload.stock, payload.minStock].every(Number.isFinite) ||
        payload.costo < 0 ||
        payload.precio < 0 ||
        payload.stock < 0 ||
        payload.minStock < 0
      ) {
        return showToast('Costo, precio y existencias deben ser valores válidos no negativos', 'warning');
      }
    }

    if (tab === 'clients') {
      const cleanUrl = sanitizeLocationUrl(form.ubicacionUrl);
      if (cleanUrl === null) {
        return showToast('La URL de ubicación debe iniciar con http:// o https://', 'warning');
      }
      payload.ubicacionUrl = cleanUrl;
      payload.tarifaTipo = payload.tarifaTipo === 'Especial' ? 'Especial' : 'Estándar';
      payload.descuentoFijo =
        payload.tarifaTipo === 'Especial' ? Number(payload.descuentoFijo) || 0 : 0;
      payload.limiteCredito = Number(payload.limiteCredito) || 0;
      if (payload.descuentoFijo < 0 || payload.descuentoFijo > 100 || payload.limiteCredito < 0) {
        return showToast('Descuento o cupo de crédito inválido', 'warning');
      }
      if (!form.id) {
        payload.saldoCxC = 0;
        payload.saldoAFavor = 0;
      } else {
        delete payload.saldoCxC;
        delete payload.saldoAFavor;
      }

      if (!form.id) {
        const matches = findMatchingExistingClients(payload, clients);
        if (matches.length > 0) {
          setDuplicateClientPrompt({ payload, matches });
          return;
        }
      }
    }

    if (tab === 'suppliers') {
      if (!form.id) payload.saldoCxP = 0;
      else delete payload.saldoCxP;
    }

    await persistRecord(payload);
  };

  const newButtonLabel =
    tab === 'products'
      ? 'Nuevo Producto'
      : tab === 'clients'
        ? 'Nuevo Cliente'
        : 'Nuevo Proveedor';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold w-fit">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`px-3 py-2 rounded-lg inline-flex items-center gap-1.5 ${
              tab === 'products' ? 'bg-purple-600 text-white' : 'text-slate-400'
            }`}
          >
            <span>Inventario ({products.length})</span>
            {pendingIngressSummary.count > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0f1229] text-[10px] font-black leading-none"
                title={`${pendingIngressSummary.count} productos con unidades pendientes de ingresar`}
              >
                {pendingIngressSummary.count}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('clients')}
            className={`px-3 py-2 rounded-lg ${
              tab === 'clients' ? 'bg-purple-600 text-white' : 'text-slate-400'
            }`}
          >
            Clientes ({clients.length})
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className={`px-3 py-2 rounded-lg ${
                tab === 'suppliers' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Proveedores ({suppliers.length})
            </button>
          )}
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar en la lista..."
              className="w-full sm:w-auto pl-9 pr-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500"
            />
          </div>
          {(isAdmin || tab === 'products' || tab === 'clients') && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              {isAdmin && tab === 'clients' && (
                <button
                  type="button"
                  onClick={() => openMergeModal()}
                  className={`w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2.5 border text-xs font-bold rounded-xl transition-colors ${
                    duplicateClientGroups.length > 0
                      ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200'
                      : 'bg-purple-500/15 hover:bg-purple-500/25 border-purple-500/35 text-purple-200'
                  }`}
                >
                  <GitMerge className="w-4 h-4" />
                  Unificar Clientes
                  {duplicateClientGroups.length > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0f1229] text-[10px] font-black leading-none">
                      {duplicateClientGroups.length}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold rounded-xl transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" /> Importar / Plantillas
              </button>
              <button
                type="button"
                onClick={openNew}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-purple-600 to-orange-500 text-white text-xs font-bold rounded-xl shadow-sm"
              >
                <Plus className="w-4 h-4" /> {newButtonLabel}
              </button>
            </div>
          )}
        </div>
      </div>

      {!isAdmin && tab === 'products' && (
        <div className="bg-purple-500/10 border border-purple-500/25 rounded-xl px-4 py-2.5 text-xs text-purple-200">
          Como Despachador puedes consultar existencias y crear nuevos productos. Solo el Administrador puede modificar costos, precios o archivar productos.
        </div>
      )}

      {tab === 'products' && pendingIngressSummary.count > 0 && (
        <div className="bg-amber-500/15 border border-amber-400/45 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-amber-200">
                {pendingIngressSummary.count}{' '}
                {pendingIngressSummary.count === 1 ? 'producto con stock negativo' : 'productos con stock negativo'}{' '}
                <span className="underline decoration-rose-400/80 text-rose-200 font-black">
                  (-{formatQuantity(pendingIngressSummary.totalUnits)}{' '}
                  {pendingIngressSummary.totalUnits === 1
                    ? 'unidad pendiente de cruce'
                    : 'unidades pendientes de cruce'}
                  )
                </span>
              </p>
              <p className="text-[11px] text-amber-100/85 mt-0.5">
                Corresponden a ventas registradas con stock sin actualizar. Al cargar o actualizar
                inventario (manual, masivo o compra), se compararán, restarán y totalizarán
                automáticamente.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingIngress((prev) => !prev)}
            className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition ${
              onlyPendingIngress
                ? 'bg-amber-400 text-[#0f1229] hover:bg-amber-300'
                : 'bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/50 text-amber-100'
            }`}
          >
            {onlyPendingIngress
              ? 'Ver todo el inventario'
              : `Solo stock negativo (${pendingIngressSummary.count})`}
          </button>
        </div>
      )}

      {isAdmin && tab === 'clients' && duplicateClientGroups.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-amber-200">
                Se detectaron {duplicateClientGroups.length}{' '}
                {duplicateClientGroups.length === 1
                  ? 'grupo de clientes duplicados'
                  : 'grupos de clientes duplicados'}
              </p>
              <p className="text-[11px] text-amber-100/80">
                Unifica los registros repetidos conservando todos sus pedidos, cartera CxC y saldos a favor.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openMergeModal(duplicateClientGroups[0].clients.map((c) => c.id))}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0f1229] text-xs font-extrabold transition"
          >
            <GitMerge className="w-3.5 h-3.5" /> Revisar y Unificar
          </button>
        </div>
      )}

      <div className="bg-[#0f1229] rounded-2xl border border-purple-500/20 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#161a38] text-slate-400 text-xs uppercase border-b border-purple-500/20">
            {tab === 'products' && (
              <tr>
                <th className="p-3.5">Producto</th>
                {isAdmin && <th className="p-3.5">Costo Compra</th>}
                <th className="p-3.5">Precio Venta</th>
                <th className="p-3.5">Stock</th>
                {isAdmin && <th className="p-3.5"></th>}
              </tr>
            )}
            {tab === 'clients' && (
              <tr>
                <th className="p-3.5">Cliente</th>
                <th className="p-3.5">Tarifa</th>
                <th className="p-3.5">CxC Actual</th>
                <th className="p-3.5"></th>
              </tr>
            )}
            {tab === 'suppliers' && isAdmin && (
              <tr>
                <th className="p-3.5">Proveedor</th>
                <th className="p-3.5">Contacto</th>
                <th className="p-3.5">CxP Actual</th>
                <th className="p-3.5"></th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-purple-500/10">
            {tab === 'products' &&
              (filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 5 : 3} className="p-8 text-center text-slate-500 text-sm">
                    No hay productos registrados.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const pendingUnits = roundQuantity(Number(p.unidadesPendientesIngreso) || 0);
                  const netStock = roundQuantity((Number(p.stock) || 0) - pendingUnits);
                  const hasPending = pendingUnits > 0;
                  return (
                    <tr
                      key={p.id}
                      className={
                        hasPending
                          ? 'bg-amber-500/10 hover:bg-amber-500/15 border-l-4 border-l-amber-400'
                          : 'hover:bg-[#161a38]/60'
                      }
                    >
                      <td className="p-3.5">
                        <p className="font-bold text-white">{p.nombre}</p>
                        <p className="text-xs text-purple-300 font-mono">{p.sku}</p>
                        {p.activo === false && (
                          <span className="inline-block mt-1 text-[10px] rounded bg-slate-700 px-2 py-0.5 text-slate-300">
                            Archivado
                          </span>
                        )}
                      </td>
                      {isAdmin && <td className="p-3.5 text-slate-300">{formatCOP(p.costo)}</td>}
                      <td className="p-3.5 font-bold text-orange-400">{formatCOP(p.precio)}</td>
                      <td className="p-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-extrabold ${
                              netStock < 0
                                ? 'bg-rose-500/25 border border-rose-400/60 text-rose-200'
                                : netStock <= (p.minStock || 5)
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {formatQuantity(netStock)}
                          </span>
                          {hasPending && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/25 border border-amber-400/50 text-[11px] font-extrabold text-amber-200">
                              <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                              Stock negativo · {formatQuantity(pendingUnits)}{' '}
                              {pendingUnits === 1
                                ? 'unidad pendiente de ingresar'
                                : 'unidades pendientes de ingresar'}
                            </span>
                          )}
                        </div>
                      </td>
                      {isAdmin && (
                        <td className="p-3.5 text-right whitespace-nowrap">
                          {hasPending && (
                            <button
                              type="button"
                              onClick={() => openIngressModal(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 mr-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0f1229] text-[11px] font-extrabold transition align-middle"
                              title="Ingresar unidades pendientes a inventario"
                            >
                              <PackagePlus className="w-3.5 h-3.5" /> Ingresar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCoverPendingOnEdit(true);
                              setForm(p);
                              setModalOpen(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-orange-400 align-middle"
                            title="Editar producto / inventario"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleToggleProductActive(p)}
                            className="p-1.5 text-amber-300 hover:text-amber-200 disabled:opacity-40 align-middle"
                            title={p.activo === false ? 'Reactivar producto' : 'Archivar producto'}
                          >
                            {p.activo === false ? (
                              <UserCheck className="w-4 h-4" />
                            ) : (
                              <UserX className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(p)}
                            className="p-1.5 text-rose-400 hover:text-rose-300 align-middle"
                            title="Eliminar producto"
                          >
                            <Delete className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              ))}

            {tab === 'clients' &&
              (filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-slate-500 text-sm">
                    No hay clientes registrados.
                  </td>
                </tr>
              ) : (
                filteredClients.map((c) => {
                  const dupGroup = duplicateGroupByClientId.get(c.id);
                  return (
                    <tr key={c.id} className="hover:bg-[#161a38]/60">
                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-white">{c.nombre}</p>
                          {isAdmin && dupGroup && (
                            <button
                              type="button"
                              onClick={() => openMergeModal(dupGroup.clients.map((item) => item.id))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[10px] font-bold text-amber-200 transition"
                              title={`Posible duplicado (${dupGroup.clients.length} registros · ${dupGroup.reason}). Haz clic para unificar.`}
                            >
                              <GitMerge className="w-2.5 h-2.5" /> Duplicado ({dupGroup.clients.length})
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          {c.telefono} {c.direccion ? `· ${c.direccion}` : ''}
                        </p>
                        {sanitizeLocationUrl(c.ubicacionUrl) && (
                          <a
                            href={sanitizeLocationUrl(c.ubicacionUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 mt-1 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
                          >
                            <ExternalLink className="w-3 h-3" /> Ver ubicación
                          </a>
                        )}
                      </td>
                      <td className="p-3.5">
                        {c.tarifaTipo === 'Especial' ? (
                          <span className="bg-emerald-500/20 text-emerald-300 text-xs font-bold px-2.5 py-0.5 rounded-full">
                            Especial (-{c.descuentoFijo}%)
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Estándar</span>
                        )}
                      </td>
                      <td className="p-3.5 font-bold text-purple-300">
                        {formatCOP(c.saldoCxC)}
                        {Number(c.saldoAFavor) > 0 && (
                          <span className="block text-[11px] text-emerald-400 font-semibold">
                            A favor: {formatCOP(c.saldoAFavor)}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        {isAdmin && dupGroup && (
                          <button
                            type="button"
                            onClick={() => openMergeModal(dupGroup.clients.map((item) => item.id))}
                            className="p-1.5 text-amber-300 hover:text-amber-200"
                            title="Unificar este cliente con sus duplicados"
                          >
                            <GitMerge className="w-4 h-4" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setForm(c);
                              setModalOpen(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-orange-400"
                            title="Editar cliente"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => requestDelete(c)}
                            className="p-1.5 text-rose-400 hover:text-rose-300"
                            title="Eliminar cliente"
                          >
                            <Delete className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              ))}

            {tab === 'suppliers' &&
              isAdmin &&
              (filteredSuppliers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-slate-500 text-sm">
                    No hay proveedores registrados.
                  </td>
                </tr>
              ) : (
                filteredSuppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-[#161a38]/60">
                    <td className="p-3.5 font-bold text-white">{s.nombre}</td>
                    <td className="p-3.5 text-xs text-slate-400">
                      {s.contacto} · {s.telefono}
                    </td>
                    <td className="p-3.5 font-bold text-rose-400">{formatCOP(s.saldoCxP)}</td>
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setForm(s);
                          setModalOpen(true);
                        }}
                        className="p-1.5 text-slate-400 hover:text-orange-400"
                        title="Editar proveedor"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDelete(s)}
                        className="p-1.5 text-rose-400 hover:text-rose-300"
                        title="Eliminar proveedor"
                      >
                        <Delete className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              ))}
          </tbody>
        </table>
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={form.id ? 'Editar Registro' : 'Nuevo Registro'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          {tab === 'products' && (isAdmin || !form.id) && (
            <>
              <input
                placeholder="SKU (ej: FER-006)"
                value={form.sku ?? ''}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Nombre del producto"
                value={form.nombre ?? ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <div className={`grid ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                {isAdmin && (
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Costo unitario ($)</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      placeholder="Costo"
                      value={form.costo ?? ''}
                      onChange={(e) => setForm({ ...form, costo: e.target.value })}
                      className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Precio venta ($)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    placeholder="Precio"
                    value={form.precio ?? ''}
                    onChange={(e) => setForm({ ...form, precio: e.target.value })}
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                </div>
              </div>
              {!isAdmin && (
                <p className="text-[11px] text-slate-400">
                  El costo de compra inicia en $0; el Administrador podrá actualizarlo después.
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">
                    {form.id ? 'Stock actual' : 'Stock inicial'}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Stock"
                    value={form.stock ?? ''}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Stock mínimo</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Mínimo"
                    value={form.minStock ?? ''}
                    onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                </div>
              </div>
              {form.id && isAdmin && roundQuantity(Number(form.unidadesPendientesIngreso) || 0) > 0 && (() => {
                const liveProd = products.find((item) => item.id === form.id);
                const liveStockPrev = roundQuantity(Number(liveProd?.stock) || 0);
                const livePendPrev = roundQuantity(Number(liveProd?.unidadesPendientesIngreso) || 0);
                const enteredStock = parseQuantityInput(form.stock, { allowZero: true });
                const addedDelta = Number.isFinite(enteredStock)
                  ? roundQuantity(Math.max(0, enteredStock - liveStockPrev))
                  : 0;
                const previewRep =
                  coverPendingOnEdit && addedDelta > 0
                    ? computeStockReplenishment({
                        liveStock: liveStockPrev,
                        livePending: livePendPrev,
                        addedQty: addedDelta,
                        coverPendingFirst: true
                      })
                    : null;
                const previewFinalNet = previewRep
                  ? roundQuantity(previewRep.nextStock - previewRep.nextPending)
                  : roundQuantity(liveStockPrev - livePendPrev);
                return (
                  <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                        Stock negativo / Pendientes de ingresar
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={form.unidadesPendientesIngreso ?? 0}
                        onChange={(e) =>
                          setForm({ ...form, unidadesPendientesIngreso: e.target.value })
                        }
                        className="w-24 p-1.5 bg-[#0f1229] border border-amber-400/40 rounded-lg text-xs font-bold text-amber-200 text-right"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-[11px] text-amber-100/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={coverPendingOnEdit}
                        onChange={(e) => setCoverPendingOnEdit(e.target.checked)}
                        className="mt-0.5 rounded border-amber-400/50 bg-[#0f1229] text-amber-500"
                      />
                      <span>
                        Al aumentar el stock aquí, comparar y restar primero este saldo negativo (-
                        {formatQuantity(livePendPrev)} u.).
                      </span>
                    </label>
                    {previewRep && (
                      <div className="grid grid-cols-4 gap-1.5 bg-[#0f1229] border border-amber-400/30 rounded-lg p-2 text-center text-[11px]">
                        <div>
                          <span className="block text-[10px] text-slate-400">Negativo</span>
                          <strong className="text-rose-300">
                            {formatQuantity(roundQuantity(liveStockPrev - livePendPrev))}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400">Cargado</span>
                          <strong className="text-cyan-300">+{formatQuantity(addedDelta)}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400">Resta</span>
                          <strong className="text-amber-300">
                            -{formatQuantity(previewRep.pendingCovered)}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400">Final</span>
                          <strong
                            className={previewFinalNet < 0 ? 'text-rose-300' : 'text-emerald-300'}
                          >
                            {formatQuantity(previewFinalNet)}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}

          {tab === 'clients' && (
            <>
              {clientFormMatches.length > 0 && (
                <div
                  role="alert"
                  className="bg-amber-500/15 border border-amber-400/45 rounded-xl p-3 text-xs space-y-1"
                >
                  <p className="font-bold text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Coincidencia detectada con cliente existente
                  </p>
                  <p className="text-amber-100/90">
                    <strong>{clientFormMatches[0].client.nombre}</strong>
                    {clientFormMatches[0].client.telefono
                      ? ` · ${clientFormMatches[0].client.telefono}`
                      : ''}{' '}
                    ({clientFormMatches[0].reasons.join(', ')})
                    {clientFormMatches.length > 1
                      ? ` y ${clientFormMatches.length - 1} más`
                      : ''}
                  </p>
                </div>
              )}
              <input
                placeholder="Nombre del cliente / negocio"
                value={form.nombre ?? ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Teléfono"
                value={form.telefono ?? ''}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Dirección de entrega"
                value={form.direccion ?? ''}
                onChange={(e) => setForm({ ...form, direccion: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                  Enlace de ubicación (Google Maps / Waze, opcional)
                </label>
                <input
                  type="url"
                  placeholder="https://maps.app.goo.gl/..."
                  value={form.ubicacionUrl ?? ''}
                  onChange={(e) => setForm({ ...form, ubicacionUrl: e.target.value })}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={form.tarifaTipo || 'Estándar'}
                  onChange={(e) => setForm({ ...form, tarifaTipo: e.target.value })}
                  className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                >
                  <option value="Estándar">Tarifa Estándar</option>
                  <option value="Especial">Tarifa Especial</option>
                </select>
                {form.tarifaTipo === 'Especial' && (
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="100"
                    step="1"
                    placeholder="% Descuento fijo"
                    value={form.descuentoFijo ?? ''}
                    onChange={(e) => setForm({ ...form, descuentoFijo: e.target.value })}
                    className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                )}
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Límite de crédito ($)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  placeholder="Límite de crédito"
                  value={form.limiteCredito ?? ''}
                  onChange={(e) => setForm({ ...form, limiteCredito: e.target.value })}
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
            </>
          )}

          {tab === 'suppliers' && isAdmin && (
            <>
              <input
                placeholder="Nombre del proveedor"
                value={form.nombre ?? ''}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                required
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Persona de contacto"
                value={form.contacto ?? ''}
                onChange={(e) => setForm({ ...form, contacto: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <input
                placeholder="Teléfono"
                value={form.telefono ?? ''}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </form>
      </Modal>

      <Modal
        isOpen={!!ingressModalProduct}
        onClose={() => !saving && setIngressModalProduct(null)}
        title="Ingresar Unidades Pendientes"
      >
        {ingressModalProduct && (
          <form onSubmit={handleConfirmIngress} className="space-y-3 text-sm">
            <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl p-3 text-xs text-amber-100 space-y-1">
              <p className="font-bold text-white text-sm">{ingressModalProduct.nombre}</p>
              <p className="text-amber-200 font-semibold">
                Stock neto actual:{' '}
                <strong className="text-rose-300">
                  {formatQuantity(
                    roundQuantity(
                      (Number(ingressModalProduct.stock) || 0) -
                        (Number(ingressModalProduct.unidadesPendientesIngreso) || 0)
                    )
                  )}
                </strong>{' '}
                · Pendientes de cruce:{' '}
                {formatQuantity(ingressModalProduct.unidadesPendientesIngreso || 0)}
              </p>
              <p className="text-[11px] text-amber-100/80">
                Las unidades ingresadas se comparan y restan primero del saldo negativo y el
                excedente queda como stock positivo disponible.
              </p>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Cantidad que ingresa a bodega
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                required
                value={ingressQty}
                onChange={(e) => setIngressQty(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-amber-400/40 rounded-xl text-sm font-bold text-white"
              />
            </div>
            {(() => {
              const parsedIn = parseQuantityInput(ingressQty, { allowZero: true });
              if (!Number.isFinite(parsedIn) || parsedIn <= 0) return null;
              const liveS = roundQuantity(Number(ingressModalProduct.stock) || 0);
              const liveP = roundQuantity(Number(ingressModalProduct.unidadesPendientesIngreso) || 0);
              const rep = computeStockReplenishment({
                liveStock: liveS,
                livePending: liveP,
                addedQty: parsedIn,
                coverPendingFirst: true
              });
              const netAfter = roundQuantity(rep.nextStock - rep.nextPending);
              return (
                <div className="grid grid-cols-4 gap-1.5 bg-[#0f1229] border border-amber-400/35 rounded-xl p-2.5 text-center text-xs">
                  <div>
                    <span className="block text-[10px] text-slate-400">Negativo</span>
                    <strong className="text-rose-300">
                      {formatQuantity(roundQuantity(liveS - liveP))}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">Ingresa</span>
                    <strong className="text-cyan-300">+{formatQuantity(parsedIn)}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">Resta</span>
                    <strong className="text-amber-300">-{formatQuantity(rep.pendingCovered)}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">Final</span>
                    <strong className={netAfter < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                      {formatQuantity(netAfter)}
                    </strong>
                  </div>
                </div>
              );
            })()}
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Nota / Referencia (opcional)
              </label>
              <input
                type="text"
                maxLength={200}
                placeholder="Ej: Factura proveedor, conteo físico..."
                value={ingressNote}
                onChange={(e) => setIngressNote(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0f1229] font-extrabold rounded-xl transition"
            >
              {saving ? 'Registrando ingreso...' : 'Confirmar ingreso de unidades'}
            </button>
          </form>
        )}
      </Modal>

      <ConfirmModal
        isOpen={!!confirmDeleteRecord}
        onClose={() => setConfirmDeleteRecord(null)}
        onConfirm={confirmDelete}
        title="Eliminar registro"
        message={`¿Eliminar definitivamente "${confirmDeleteRecord?.nombre || ''}"? Esta acción quedará registrada en el libro de auditoría.`}
        confirmLabel="Sí, eliminar"
        busy={saving}
      />
      <BulkImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        tab={tab}
        existingProducts={products}
        existingClients={clients}
        existingSuppliers={suppliers}
        isAdmin={isAdmin}
        activeOperator={activeOperator}
        config={config}
        showToast={showToast}
      />
      <MergeClientsModal
        isOpen={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        clients={clients}
        orders={orders}
        movements={movements}
        duplicateGroups={duplicateClientGroups}
        initialSelectedIds={mergeInitialIds}
        activeOperator={activeOperator}
        config={config}
        showToast={showToast}
      />
      <DuplicateClientAlertModal
        isOpen={!!duplicateClientPrompt}
        onClose={() => setDuplicateClientPrompt(null)}
        candidate={duplicateClientPrompt?.payload}
        matches={duplicateClientPrompt?.matches || []}
        onSelectExisting={(existingClient) => {
          setDuplicateClientPrompt(null);
          setModalOpen(false);
          setSearchTerm(existingClient?.nombre || existingClient?.telefono || '');
          showToast(
            `Registro evitado: "${existingClient?.nombre || 'Cliente'}" ya existe en el directorio.`
          );
        }}
        onConfirmCreateNew={() => {
          if (duplicateClientPrompt?.payload) {
            persistRecord(duplicateClientPrompt.payload);
          }
        }}
        busy={saving}
        existingActionLabel="Sí, es el mismo (no duplicar)"
      />
    </div>
  );
}
