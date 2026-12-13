import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Search } from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import { Modal } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  calcularRepartoFinanciero,
  compareProductsBySkuAsc,
  formatCOP,
  formatFirestoreError,
  nextConsecutivo
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

export default function CreditsAndCrossingsView({
  clients,
  suppliers,
  products,
  config,
  activeOperator,
  isAdmin,
  showToast
}) {
  const [subTab, setSubTab] = useState('cxc');
  const [cxcSearch, setCxcSearch] = useState('');
  const [onlyDebtors, setOnlyDebtors] = useState(false);

  const [abonoModal, setAbonoModal] = useState(null);
  const [abonoMonto, setAbonoMonto] = useState('');
  const [abonoMedio, setAbonoMedio] = useState('Efectivo');

  const [buySupplierId, setBuySupplierId] = useState('');
  const [buyProductId, setBuyProductId] = useState('');
  const [buyQty, setBuyQty] = useState(1);
  const [buyTipo, setBuyTipo] = useState('Crédito');

  const [crossSupplierId, setCrossSupplierId] = useState('');
  const [crossClientId, setCrossClientId] = useState('');
  const [crossMonto, setCrossMonto] = useState('');
  const [crossNota, setCrossNota] = useState('');

  const [saving, setSaving] = useState(false);

  const visibleClients = useMemo(() => {
    const term = cxcSearch.trim().toLowerCase();
    return [...clients]
      .filter((c) => {
        if (onlyDebtors && (Number(c.saldoCxC) || 0) <= 0) return false;
        if (!term) return true;
        return (
          (c.nombre || '').toLowerCase().includes(term) ||
          (c.telefono || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => (Number(b.saldoCxC) || 0) - (Number(a.saldoCxC) || 0));
  }, [clients, cxcSearch, onlyDebtors]);

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => (Number(b.saldoCxP) || 0) - (Number(a.saldoCxP) || 0)),
    [suppliers]
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.activo !== false).sort(compareProductsBySkuAsc),
    [products]
  );

  const openAbonoModal = (type, entity) => {
    setAbonoMonto('');
    setAbonoMedio('Efectivo');
    setAbonoModal({ type, entity });
  };

  const handleAbono = async () => {
    const val = Math.round(Number(abonoMonto) || 0);
    if (val <= 0) return showToast('Monto inválido', 'warning');
    const entity = abonoModal?.entity;
    if (!entity) return;

    const isClient = abonoModal.type === 'client';
    if (!isClient && !isAdmin) {
      return showToast('Solo el administrador puede registrar abonos a proveedores', 'warning');
    }
    const entityRef = getDocRef(isClient ? 'clients' : 'suppliers', entity.id);
    const movementRef = doc(getColRef('movements'));

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(entityRef);
        if (!snap.exists()) throw new Error('El registro ya no existe');
        const current = snap.data();
        const debt = Number(isClient ? current.saldoCxC : current.saldoCxP) || 0;
        if (val > debt) throw new Error('El abono supera el saldo pendiente actual');

        tx.update(
          entityRef,
          isClient
            ? { saldoCxC: debt - val, ultimoAbonoMovimientoId: movementRef.id }
            : { saldoCxP: debt - val }
        );

        if (isClient) {
          const split = calcularRepartoFinanciero(
            val,
            Math.round(val * 0.7),
            config.porcentajeOperativo
          );
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_CLIENTE',
            descripcion: `Abono a crédito de ${current.nombre}`,
            monto: val,
            costoReposicion: split.costoReposicion,
            montoOperativo: split.montoOperativo,
            montoUtilidad: split.montoUtilidad,
            medioPago: abonoMedio,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: entity.id
          });
        } else {
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_PROVEEDOR',
            descripcion: `Abono a deuda con proveedor ${current.nombre}`,
            monto: val,
            costoReposicion: -val,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: abonoMedio,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaProveedorId: entity.id,
            proveedorId: entity.id
          });
        }
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'ABONO_REGISTRADO',
        categoria: 'CARTERA',
        descripcion: `Abono a ${isClient ? 'cliente (CxC)' : 'proveedor (CxP)'} ${entity.nombre}: ${formatCOP(val)} (${abonoMedio})`,
        referenciaId: entity.id,
        config,
        fecha: nowIso
      });
      setAbonoModal(null);
      setAbonoMonto('');
      showToast('Abono registrado correctamente');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al registrar abono'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterPurchase = async (event) => {
    event.preventDefault();
    if (!isAdmin) {
      return showToast('Solo el administrador puede registrar compras a proveedores', 'warning');
    }
    const qty = Number(buyQty);
    const sup = suppliers.find((s) => s.id === buySupplierId);
    const prod = products.find((p) => p.id === buyProductId);
    if (!Number.isInteger(qty) || qty <= 0) {
      return showToast('La cantidad debe ser un entero mayor que cero', 'warning');
    }
    if (!sup || !prod) return showToast('Selecciona proveedor y producto', 'warning');

    const supplierRef = getDocRef('suppliers', sup.id);
    const productRef = getDocRef('products', prod.id);
    const movementRef = doc(getColRef('movements'));

    setSaving(true);
    try {
      await runTransaction(db, async (tx) => {
        const [supplierSnap, productSnap] = await Promise.all([
          tx.get(supplierRef),
          tx.get(productRef)
        ]);
        if (!supplierSnap.exists() || !productSnap.exists()) {
          throw new Error('Proveedor o producto ya no existe');
        }
        const currentProduct = productSnap.data();
        const currentSupplier = supplierSnap.data();
        if (currentProduct.activo === false) {
          throw new Error('No se puede ingresar mercancía a un producto archivado. Reactívalo primero.');
        }

        const total = (Number(currentProduct.costo) || 0) * qty;
        tx.update(productRef, { stock: (Number(currentProduct.stock) || 0) + qty });
        if (buyTipo === 'Crédito') {
          tx.update(supplierRef, { saldoCxP: (Number(currentSupplier.saldoCxP) || 0) + total });
        }
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: buyTipo === 'Contado' ? 'COMPRA_PROVEEDOR' : 'COMPRA_CREDITO',
          descripcion: `Entrada ${qty}x ${currentProduct.nombre} de ${currentSupplier.nombre} (${buyTipo})`,
          monto: buyTipo === 'Contado' ? total : 0,
          costoReposicion: buyTipo === 'Contado' ? -total : 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: buyTipo === 'Contado' ? 'Efectivo' : 'Crédito',
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: new Date().toISOString(),
          referenciaId: productRef.id,
          productoId: productRef.id,
          proveedorId: supplierRef.id,
          cantidad: qty
        });
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'COMPRA_PROVEEDOR',
        categoria: 'CARTERA',
        descripcion: `Compra a ${sup.nombre}: ${qty}x ${prod.nombre} (${buyTipo})`,
        referenciaId: productRef.id,
        config
      });
      setBuyQty(1);
      showToast('Entrada de mercancía registrada');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error registrando compra'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCrossing = async (event) => {
    event.preventDefault();
    if (!isAdmin) {
      return showToast('Solo el administrador puede ejecutar cruces de cuentas', 'warning');
    }
    const sup = suppliers.find((s) => s.id === crossSupplierId);
    const cli = clients.find((c) => c.id === crossClientId);
    const val = Math.round(Number(crossMonto) || 0);
    if (!sup || !cli || val <= 0) {
      return showToast('Selecciona proveedor, cliente y monto válido', 'warning');
    }

    const supplierRef = getDocRef('suppliers', sup.id);
    const clientRef = getDocRef('clients', cli.id);
    const movementRef = doc(getColRef('movements'));

    setSaving(true);
    try {
      await runTransaction(db, async (tx) => {
        const [supplierSnap, clientSnap] = await Promise.all([
          tx.get(supplierRef),
          tx.get(clientRef)
        ]);
        if (!supplierSnap.exists() || !clientSnap.exists()) {
          throw new Error('Cliente o proveedor ya no existe');
        }
        const supplierDebt = Number(supplierSnap.data().saldoCxP) || 0;
        const clientDebt = Number(clientSnap.data().saldoCxC) || 0;
        if (val > supplierDebt || val > clientDebt) {
          throw new Error('El cruce supera el saldo pendiente de alguna cuenta');
        }

        tx.update(supplierRef, { saldoCxP: supplierDebt - val });
        tx.update(clientRef, { saldoCxC: clientDebt - val });
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'CRUCE_PROVEEDOR',
          descripcion: `Cruce de cuentas: ${supplierSnap.data().nombre} (CxP) <-> ${clientSnap.data().nombre} (CxC) | ${crossNota.trim() || 'Compensación directa'}`,
          monto: val,
          costoReposicion: 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: 'Cruce (Sin Efectivo)',
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: new Date().toISOString(),
          clienteId: clientRef.id,
          proveedorId: supplierRef.id
        });
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'CRUCE_CUENTAS',
        categoria: 'CARTERA',
        descripcion: `Cruce de cuentas ${sup.nombre} (CxP) <-> ${cli.nombre} (CxC) por ${formatCOP(val)}`,
        referenciaId: clientRef.id,
        config
      });
      setCrossMonto('');
      setCrossNota('');
      showToast('Cruce de cuentas aplicado sin mover efectivo en caja');
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al registrar cruce'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const modalCurrentDebt =
    abonoModal?.type === 'client'
      ? Number(abonoModal?.entity?.saldoCxC) || 0
      : Number(abonoModal?.entity?.saldoCxP) || 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold text-white">
          {isAdmin ? 'Créditos y Cruces de Cuentas' : 'Cobro de Créditos a Clientes (CxC)'}
        </h2>
        {isAdmin && (
          <div className="flex bg-[#0f1229] p-1 rounded-xl border border-purple-500/25 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSubTab('cxc')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'cxc' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Clientes (CxC)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('cxp')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'cxp' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Proveedores (CxP)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('crossing')}
              className={`px-3 py-2 rounded-lg ${
                subTab === 'crossing' ? 'bg-purple-600 text-white' : 'text-slate-400'
              }`}
            >
              Cruces Proveedor
            </button>
          </div>
        )}
      </div>

      {subTab === 'cxc' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={cxcSearch}
                onChange={(e) => setCxcSearch(e.target.value)}
                placeholder="Buscar cliente o teléfono..."
                className="w-full pl-9 pr-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white placeholder-slate-500"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyDebtors}
                onChange={(e) => setOnlyDebtors(e.target.checked)}
                className="accent-purple-500 rounded"
              />
              Mostrar solo clientes con saldo pendiente
            </label>
          </div>

          {visibleClients.length === 0 ? (
            <div className="bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-500">
              No hay clientes que coincidan con el filtro.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleClients.map((c) => (
                <div
                  key={c.id}
                  className="bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h4 className="font-bold text-white truncate">{c.nombre}</h4>
                    <p className="text-xs text-slate-400 truncate">
                      Cupo: {formatCOP(c.limiteCredito)} {c.telefono ? `· ${c.telefono}` : ''}
                    </p>
                    <p className="text-lg font-black text-purple-300 mt-1">
                      Debe: {formatCOP(c.saldoCxC || 0)}
                    </p>
                    {Number(c.saldoAFavor) > 0 && (
                      <p className="text-xs font-bold text-emerald-400 mt-0.5">
                        Saldo a favor: {formatCOP(c.saldoAFavor)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openAbonoModal('client', c)}
                    disabled={(c.saldoCxC || 0) <= 0}
                    className="shrink-0 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-xl"
                  >
                    Registrar Abono
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'cxp' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRegisterPurchase}
            className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-3 h-fit"
          >
            <h3 className="font-bold text-white">Registrar Entrada de Mercancía</h3>
            <select
              value={buySupplierId}
              onChange={(e) => setBuySupplierId(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Seleccionar Proveedor...</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
            <select
              value={buyProductId}
              onChange={(e) => setBuyProductId(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Seleccionar Producto...</option>
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku ? `[${p.sku}] ` : ''}
                  {p.nombre} (Costo: {formatCOP(p.costo)})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min="1"
                step="1"
                value={buyQty}
                onChange={(e) => setBuyQty(e.target.value)}
                placeholder="Cantidad"
                className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
              <select
                value={buyTipo}
                onChange={(e) => setBuyTipo(e.target.value)}
                className="p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="Crédito">A Crédito (CxP)</option>
                <option value="Contado">De Contado</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded-xl"
            >
              {saving ? 'Registrando...' : 'Registrar Entrada'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {sortedSuppliers.length === 0 ? (
              <div className="bg-[#0f1229] p-8 rounded-2xl border border-purple-500/20 text-center text-sm text-slate-500">
                No hay proveedores registrados todavía.
              </div>
            ) : (
              sortedSuppliers.map((s) => (
                <div
                  key={s.id}
                  className="bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h4 className="font-bold text-white truncate">{s.nombre}</h4>
                    <p className="text-xs text-slate-400 truncate">
                      Contacto: {s.contacto || '-'} · {s.telefono || '-'}
                    </p>
                    <p className="text-lg font-black text-rose-400 mt-1">
                      Debemos: {formatCOP(s.saldoCxP || 0)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAbonoModal('supplier', s)}
                    disabled={(s.saldoCxP || 0) <= 0}
                    className="shrink-0 px-3.5 py-2 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-xl"
                  >
                    Abonar Deuda
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'crossing' && isAdmin && (
        <form
          onSubmit={handleCrossing}
          className="bg-[#0f1229] p-6 rounded-2xl border border-purple-500/20 max-w-2xl space-y-4"
        >
          <div className="flex items-start gap-3 bg-purple-500/15 border border-purple-500/30 p-3.5 rounded-xl text-xs text-purple-200">
            <ArrowLeftRight className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
            <p>
              <strong>Cruce de Cuentas (Compensación):</strong> Descuenta simultáneamente lo que
              debemos a un proveedor (CxP) contra lo que nos debe un cliente/aliado (CxC), sin mover
              efectivo falso en caja.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Proveedor (Descuenta CxP)
              </label>
              <select
                value={crossSupplierId}
                onChange={(e) => setCrossSupplierId(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="">Seleccionar...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} (CxP: {formatCOP(s.saldoCxP)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Cliente / Cuenta (Descuenta CxC)
              </label>
              <select
                value={crossClientId}
                onChange={(e) => setCrossClientId(e.target.value)}
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              >
                <option value="">Seleccionar...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} (CxC: {formatCOP(c.saldoCxC)})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Monto a Cruzar ($)
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={crossMonto}
                onChange={(e) => setCrossMonto(e.target.value)}
                placeholder="150000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Soporte / Nota
              </label>
              <input
                type="text"
                value={crossNota}
                onChange={(e) => setCrossNota(e.target.value)}
                placeholder="Ej: Factura #402 cruzada"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-3 bg-gradient-to-r from-purple-600 to-orange-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Procesando...' : 'Ejecutar Cruce de Cuentas'}
          </button>
        </form>
      )}

      <Modal
        isOpen={!!abonoModal}
        onClose={() => !saving && setAbonoModal(null)}
        title={
          abonoModal?.type === 'client'
            ? `Abono de ${abonoModal?.entity?.nombre}`
            : `Abono a ${abonoModal?.entity?.nombre}`
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-sm text-slate-300">
            <span>
              Saldo actual:{' '}
              <strong className="text-orange-400">{formatCOP(modalCurrentDebt)}</strong>
            </span>
            {modalCurrentDebt > 0 && (
              <button
                type="button"
                onClick={() => setAbonoMonto(String(Math.round(modalCurrentDebt)))}
                className="text-xs font-semibold text-purple-300 hover:text-orange-300 underline"
              >
                Pagar saldo total
              </button>
            )}
          </div>
          <input
            type="number"
            min="1"
            step="1"
            max={modalCurrentDebt}
            value={abonoMonto}
            onChange={(e) => setAbonoMonto(e.target.value)}
            placeholder="Monto del abono ($)"
            className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
          <select
            value={abonoMedio}
            onChange={(e) => setAbonoMedio(e.target.value)}
            className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          >
            <option>Efectivo</option>
            <option>Transferencia</option>
          </select>
          <button
            type="button"
            disabled={saving}
            onClick={handleAbono}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Registrando...' : 'Confirmar Abono'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
