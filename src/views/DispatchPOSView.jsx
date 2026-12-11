import React, { useMemo, useState } from 'react';
import { FileText, MapPin, Percent, Search, Trash2 } from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import ReceiptModal from '../components/ReceiptModal';
import { db, getColRef, getDocRef } from '../firebase';
import {
  calcularRepartoFinanciero,
  calculatePosTotals,
  formatCOP,
  formatFirestoreError,
  nextConsecutivo,
  sanitizeLocationUrl
} from '../utils';

export default function DispatchPOSView({
  products,
  clients,
  staff,
  config,
  activeOperator,
  showToast
}) {
  const [selectedClientId, setSelectedClientId] = useState('');
  const [cart, setCart] = useState([]);
  const [domiciliarioId, setDomiciliarioId] = useState('');
  const [domicilioCosto, setDomicilioCosto] = useState(0);
  const [ubicacionUrl, setUbicacionUrl] = useState('');
  const [descuentoUnicoTipo, setDescuentoUnicoTipo] = useState('MONTO');
  const [descuentoUnicoValor, setDescuentoUnicoValor] = useState(0);
  const [motivoDescuento, setMotivoDescuento] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [abonoInicial, setAbonoInicial] = useState(0);
  const [observaciones, setObservaciones] = useState('');
  const [searchProd, setSearchProd] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastCreatedOrder, setLastCreatedOrder] = useState(null);
  const [receiptOrder, setReceiptOrder] = useState(null);

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products]
  );

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const domiciliariosList = useMemo(
    () => staff.filter((s) => s.rol === 'Domiciliario' && s.activo !== false && s.uid === s.id),
    [staff]
  );

  const filteredProducts = useMemo(() => {
    const queryText = searchProd.trim().toLowerCase();
    return products.filter(
      (p) =>
        p.activo !== false &&
        (!queryText ||
          p.nombre.toLowerCase().includes(queryText) ||
          (p.sku || '').toLowerCase().includes(queryText))
    );
  }, [products, searchProd]);

  const totals = useMemo(
    () =>
      calculatePosTotals({
        cart,
        client: selectedClient,
        descuentoUnicoTipo,
        descuentoUnicoValor,
        domicilioCosto,
        medioPago,
        abonoInicial
      }),
    [
      cart,
      selectedClient,
      descuentoUnicoTipo,
      descuentoUnicoValor,
      domicilioCosto,
      medioPago,
      abonoInicial
    ]
  );

  const handleClientChange = (nextId) => {
    setSelectedClientId(nextId);
    const client = clients.find((c) => c.id === nextId);
    setUbicacionUrl(client?.ubicacionUrl || '');
  };

  const addToCart = (prod) => {
    if (prod.activo === false) {
      return showToast('Producto archivado: no se puede vender', 'warning');
    }
    const liveStock = Number(prod.stock) || 0;
    if (liveStock <= 0) {
      return showToast('Producto sin stock disponible', 'warning');
    }

    const existing = cart.find((item) => item.productId === prod.id);
    if (existing && existing.cantidad + 1 > liveStock) {
      return showToast(`Stock máximo alcanzado (${liveStock})`, 'warning');
    }

    setCart((prev) => {
      const current = prev.find((i) => i.productId === prod.id);
      if (current) {
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, cantidad: i.cantidad + 1 } : i
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          nombre: prod.nombre,
          precioUnitario: Number(prod.precio) || 0,
          costoUnitario: Number(prod.costo) || 0,
          cantidad: 1
        }
      ];
    });
  };

  const updateQty = (productId, delta) => {
    const liveProduct = productsById.get(productId);
    const liveStock = Number(liveProduct?.stock) || 0;
    const currentItem = cart.find((item) => item.productId === productId);
    if (!currentItem) return;

    const nextQty = currentItem.cantidad + delta;
    if (delta > 0 && nextQty > liveStock) {
      return showToast(`Solo hay ${liveStock} disponibles`, 'warning');
    }

    setCart((prev) =>
      prev
        .map((item) => (item.productId === productId ? { ...item, cantidad: nextQty } : item))
        .filter((item) => item.cantidad > 0)
    );
  };

  const handleConfirmOrder = async () => {
    if (cart.length === 0) return showToast('Agrega al menos un producto', 'warning');

    if ((medioPago === 'Crédito' || medioPago === 'Mixto') && !selectedClient) {
      return showToast('Selecciona un cliente para ventas a crédito o mixtas', 'warning');
    }

    if (
      medioPago === 'Mixto' &&
      totals.totalFinal > 0 &&
      (totals.montoPagadoHoy <= 0 || totals.montoPagadoHoy >= totals.totalFinal)
    ) {
      return showToast(
        'En pago Mixto ingresa un abono mayor a 0 y menor al total (usa Crédito o Efectivo si es total)',
        'warning'
      );
    }

    if (
      totals.saldoCredito > 0 &&
      selectedClient &&
      (Number(selectedClient.saldoCxC) || 0) + totals.saldoCredito >
        (Number(selectedClient.limiteCredito) || 0)
    ) {
      return showToast('La venta supera el cupo de crédito disponible del cliente', 'warning');
    }

    if (totals.descuentoUnico > 0 && !motivoDescuento.trim()) {
      return showToast('Debes ingresar el motivo del descuento de única vez', 'warning');
    }

    const cleanUbicacionUrl = sanitizeLocationUrl(ubicacionUrl);
    if (cleanUbicacionUrl === null) {
      return showToast(
        'La URL de ubicación es inválida (debe iniciar con http:// o https://)',
        'warning'
      );
    }

    const assignedCourier = domiciliarioId
      ? domiciliariosList.find((member) => member.id === domiciliarioId) || null
      : null;
    if (domiciliarioId && !assignedCourier) {
      return showToast('El domiciliario seleccionado ya no está activo', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = doc(getColRef('orders'));
      const movRef = doc(getColRef('movements'));
      const orderConsecutivo = nextConsecutivo('DES');
      const productRefs = cart.map((item) => ({ item, ref: getDocRef('products', item.productId) }));
      const clientRef =
        totals.saldoCredito > 0 && selectedClient
          ? getDocRef('clients', selectedClient.id)
          : null;

      const proporcionPagada =
        totals.totalFinal > 0 ? totals.montoPagadoHoy / totals.totalFinal : 0;
      const costoReposicionHoy = Math.round(totals.costoTotalMercancia * proporcionPagada);
      const reparto = calcularRepartoFinanciero(
        totals.montoPagadoHoy,
        costoReposicionHoy,
        config.porcentajeOperativo
      );
      const domiciliarioNombre = assignedCourier ? assignedCourier.nombre : 'Retiro en Bodega';
      const estadoInicial = assignedCourier ? 'Pendiente' : 'Entregado';
      const cleanObservaciones = observaciones.trim().slice(0, 500);

      const orderPayload = {
        consecutivo: orderConsecutivo,
        clienteId: selectedClient?.id || null,
        clienteNombre: selectedClient?.nombre || 'Cliente Mostrador',
        clienteDireccion: selectedClient?.direccion || 'Retiro en Bodega',
        clienteTelefono: selectedClient?.telefono || '',
        ubicacionUrl: cleanUbicacionUrl,
        items: cart,
        subtotal: totals.subtotal,
        descuentoTarifa: totals.descuentoTarifa,
        descuentoUnico: totals.descuentoUnico,
        motivoDescuento: motivoDescuento.trim(),
        observaciones: cleanObservaciones,
        domicilioCosto: totals.domicilioCosto,
        total: totals.totalFinal,
        costoTotalMercancia: totals.costoTotalMercancia,
        montoPagado: totals.montoPagadoHoy,
        saldoPendiente: totals.saldoCredito,
        montoPagadoEfectivo:
          medioPago === 'Efectivo' || medioPago === 'Mixto' ? totals.montoPagadoHoy : 0,
        montoPagadoTransferencia: medioPago === 'Transferencia' ? totals.montoPagadoHoy : 0,
        recaudoEfectivoEntrega: 0,
        medioPago: medioPago === 'Mixto' ? 'Efectivo' : medioPago,
        tipoPagoDetalle: medioPago,
        estado: estadoInicial,
        despachador: activeOperator.nombre,
        domiciliario: domiciliarioNombre,
        domiciliarioId: assignedCourier ? assignedCourier.id : null,
        despachadorId: activeOperator.id,
        movimientoId: movRef.id,
        productIds: cart.map((item) => item.productId),
        stockReductions: Object.fromEntries(cart.map((item) => [item.productId, item.cantidad])),
        fecha: nowIso,
        ...(estadoInicial === 'Entregado' ? { fechaEntrega: nowIso } : {}),
        reparto
      };

      await runTransaction(db, async (tx) => {
        const productSnaps = [];
        for (const entry of productRefs) {
          productSnaps.push(await tx.get(entry.ref));
        }
        const currentClient = clientRef ? await tx.get(clientRef) : null;

        productSnaps.forEach((snap, index) => {
          const item = productRefs[index].item;
          if (!snap.exists()) throw new Error(`El producto ${item.nombre} ya no existe`);
          const current = snap.data();
          if (current.activo === false) {
            throw new Error(`El producto ${item.nombre} está archivado y no se puede vender`);
          }
          if (Number(current.stock || 0) < item.cantidad) {
            throw new Error(
              `Stock insuficiente para ${item.nombre}. Disponible: ${current.stock || 0}`
            );
          }
          if (
            Number(current.precio) !== Number(item.precioUnitario) ||
            Number(current.costo) !== Number(item.costoUnitario)
          ) {
            throw new Error(`El precio o costo de ${item.nombre} cambió. Actualiza el carrito.`);
          }
        });

        if (clientRef) {
          if (!currentClient?.exists()) throw new Error('El cliente seleccionado ya no existe');
          const liveClient = currentClient.data();
          if (
            (Number(liveClient.saldoCxC) || 0) + totals.saldoCredito >
            (Number(liveClient.limiteCredito) || 0)
          ) {
            throw new Error('La venta supera el cupo de crédito disponible del cliente');
          }
        }

        tx.set(orderRef, orderPayload);
        productSnaps.forEach((snap, index) => {
          const { ref, item } = productRefs[index];
          tx.update(ref, {
            stock: Number(snap.data().stock || 0) - item.cantidad,
            ultimoPedidoId: orderRef.id
          });
        });

        if (clientRef && totals.saldoCredito > 0) {
          tx.update(clientRef, {
            saldoCxC: (Number(currentClient.data().saldoCxC) || 0) + totals.saldoCredito,
            ultimoCreditoPedidoId: orderRef.id
          });
        }

        tx.set(movRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: totals.montoPagadoHoy > 0 ? 'VENTA' : 'VENTA_CREDITO',
          descripcion: `Despacho ${orderConsecutivo} - ${selectedClient?.nombre || 'Mostrador'} (${medioPago})${totals.descuentoUnico > 0 ? ` | Desc: ${motivoDescuento.trim()}` : ''}${cleanObservaciones ? ` | Obs: ${cleanObservaciones}` : ''}`,
          observaciones: cleanObservaciones,
          monto: totals.montoPagadoHoy,
          costoReposicion: reparto.costoReposicion,
          montoOperativo: reparto.montoOperativo,
          montoUtilidad: reparto.montoUtilidad,
          medioPago: medioPago === 'Mixto' ? 'Efectivo' : medioPago,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: orderRef.id
        });
      });

      const createdOrder = { id: orderRef.id, ...orderPayload };
      setLastCreatedOrder(createdOrder);
      setCart([]);
      setSelectedClientId('');
      setDomiciliarioId('');
      setUbicacionUrl('');
      setDescuentoUnicoValor(0);
      setMotivoDescuento('');
      setObservaciones('');
      setDomicilioCosto(0);
      setAbonoInicial(0);
      showToast(`Despacho ${orderConsecutivo} registrado con éxito`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al registrar el despacho'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalUnitsInCart = cart.reduce((sum, item) => sum + item.cantidad, 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-2xl font-extrabold text-white">Nuevo Despacho POS</h2>
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Buscar producto o SKU..."
              value={searchProd}
              onChange={(e) => setSearchProd(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
            />
          </div>
        </div>

        {lastCreatedOrder && (
          <div className="bg-emerald-500/15 border border-emerald-500/35 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-emerald-300">
                Despacho registrado: <span className="font-mono">{lastCreatedOrder.consecutivo}</span>
              </p>
              <p className="text-emerald-100/80">
                {lastCreatedOrder.clienteNombre} · {formatCOP(lastCreatedOrder.total)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReceiptOrder(lastCreatedOrder)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition"
            >
              <FileText className="w-3.5 h-3.5" /> Comprobante / Factura
            </button>
          </div>
        )}

        {cart.length > 0 && (
          <a
            href="#detalle-despacho"
            className="lg:hidden flex items-center justify-between px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600/30 to-orange-500/25 border border-purple-400/40 text-xs font-bold text-white"
          >
            <span>
              {totalUnitsInCart} {totalUnitsInCart === 1 ? 'unidad' : 'unidades'} en despacho
            </span>
            <span className="text-orange-300">Ir a confirmar ({formatCOP(totals.totalFinal)}) ↓</span>
          </a>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredProducts.length === 0 ? (
            <div className="sm:col-span-2 bg-[#0f1229] border border-purple-500/20 rounded-2xl p-8 text-center text-sm text-slate-500">
              No hay productos activos que coincidan con tu búsqueda.
            </div>
          ) : (
            filteredProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p)}
                disabled={p.stock <= 0}
                className={`text-left p-4 rounded-2xl border transition flex flex-col justify-between ${
                  p.stock <= 0
                    ? 'bg-[#0f1229]/40 border-slate-800 opacity-50 cursor-not-allowed'
                    : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/60 hover:bg-[#161a38] active:scale-[0.99]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-purple-300">{p.sku || 'SIN-SKU'}</span>
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        p.stock <= (p.minStock || 5)
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      Stock: {p.stock}
                    </span>
                  </div>
                  <p className="font-bold text-white mt-1.5">{p.nombre}</p>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-lg font-black text-orange-400">{formatCOP(p.precio)}</span>
                  <span className="text-xs font-semibold text-purple-200 bg-purple-600/30 border border-purple-500/30 px-2.5 py-1 rounded-lg">
                    + Agregar
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div id="detalle-despacho" className="lg:col-span-5 scroll-mt-20">
        <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 shadow-xl p-5 space-y-4 sticky top-6">
          <div className="flex items-center justify-between border-b border-purple-500/15 pb-3">
            <h3 className="font-bold text-lg text-white">Detalle del Despacho</h3>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
              >
                <Trash2 className="w-3.5 h-3.5" /> Vaciar
              </button>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Cliente</label>
            <select
              value={selectedClientId}
              onChange={(e) => handleClientChange(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="">Cliente Mostrador (Tarifa Estándar)</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.tarifaTipo === 'Especial' ? `★ (-${c.descuentoFijo}%)` : ''}
                </option>
              ))}
            </select>
            {selectedClient?.tarifaTipo === 'Especial' && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-500/15 text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                <Percent className="w-3.5 h-3.5" /> Tarifa Especial aplicada (-
                {selectedClient.descuentoFijo}%)
              </div>
            )}
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {cart.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-6 bg-[#161a38]/50 rounded-xl border border-dashed border-purple-500/20">
                Toca los productos para agregarlos al pedido
              </p>
            ) : (
              cart.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-2 bg-[#161a38] p-2.5 rounded-xl text-sm border border-purple-500/15"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white truncate">{item.nombre}</p>
                    <p className="text-xs text-slate-400">
                      {formatCOP(item.precioUnitario)} x {item.cantidad}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateQty(item.productId, -1)}
                      className="w-7 h-7 rounded-lg bg-[#0f1229] border border-purple-500/30 font-bold text-white hover:bg-purple-600/30"
                    >
                      -
                    </button>
                    <span className="w-6 text-center font-bold text-orange-300">
                      {item.cantidad}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(item.productId, 1)}
                      className="w-7 h-7 rounded-lg bg-[#0f1229] border border-purple-500/30 font-bold text-white hover:bg-purple-600/30"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-orange-500/10 border border-orange-500/25 rounded-xl p-3 space-y-2">
            <label className="text-xs font-bold text-orange-300 block">
              Descuento de Única Vez (Opcional)
            </label>
            <div className="flex gap-2">
              <select
                value={descuentoUnicoTipo}
                onChange={(e) => setDescuentoUnicoTipo(e.target.value)}
                className="p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-xs font-semibold text-white"
              >
                <option value="MONTO">$ COP</option>
                <option value="PCT">% Porc.</option>
              </select>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={descuentoUnicoValor}
                onChange={(e) => setDescuentoUnicoValor(e.target.value)}
                placeholder="Valor"
                className="flex-1 p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-sm text-white"
              />
            </div>
            {totals.descuentoUnico > 0 && (
              <input
                type="text"
                value={motivoDescuento}
                onChange={(e) => setMotivoDescuento(e.target.value)}
                placeholder="Motivo obligatorio (ej: Promo volumen, ajuste)"
                className="w-full p-2 bg-[#0f1229] border border-orange-400/50 rounded-lg text-xs text-white"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Domiciliario
              </label>
              <select
                value={domiciliarioId}
                onChange={(e) => setDomiciliarioId(e.target.value)}
                className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-medium text-white"
              >
                <option value="">Retiro en Bodega</option>
                {domiciliariosList.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Costo Domicilio ($)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={domicilioCosto}
                onChange={(e) => setDomicilioCosto(e.target.value)}
                className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="pos-ubicacion-url"
              className="text-xs font-semibold text-slate-400 flex items-center gap-1 mb-1"
            >
              <MapPin className="w-3.5 h-3.5 text-orange-400" /> URL Ubicación Cliente (Maps / Waze)
            </label>
            <input
              id="pos-ubicacion-url"
              type="url"
              value={ubicacionUrl}
              onChange={(e) => setUbicacionUrl(e.target.value)}
              placeholder="https://maps.app.goo.gl/... (opcional)"
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Medio de Pago
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {['Efectivo', 'Transferencia', 'Crédito', 'Mixto'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMedioPago(m)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                    medioPago === m
                      ? 'bg-purple-600 text-white border-purple-400'
                      : 'bg-[#161a38] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            {medioPago === 'Mixto' && (
              <div className="mt-2">
                <label className="text-xs text-slate-400 block mb-1">
                  Abono inicial hoy (Efectivo):
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={totals.totalFinal}
                  step="1"
                  value={abonoInicial}
                  onChange={(e) => setAbonoInicial(e.target.value)}
                  className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                />
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="pos-observaciones"
              className="text-xs font-semibold text-slate-400 block mb-1"
            >
              Observaciones (Opcional)
            </label>
            <textarea
              id="pos-observaciones"
              rows={2}
              maxLength={500}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej: Entregar en portería, llamar al llegar, indicaciones especiales..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs text-white placeholder-slate-500 resize-y focus:outline-none focus:border-purple-400"
            />
          </div>

          <div className="border-t border-purple-500/15 pt-3 space-y-1 text-sm">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span>{formatCOP(totals.subtotal)}</span>
            </div>
            {totals.descuentoTarifa > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Tarifa Especial</span>
                <span>-{formatCOP(totals.descuentoTarifa)}</span>
              </div>
            )}
            {totals.descuentoUnico > 0 && (
              <div className="flex justify-between text-orange-400">
                <span>Descuento Único</span>
                <span>-{formatCOP(totals.descuentoUnico)}</span>
              </div>
            )}
            {totals.domicilioCosto > 0 && (
              <div className="flex justify-between text-slate-400">
                <span>Domicilio</span>
                <span>{formatCOP(totals.domicilioCosto)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-black text-white pt-1">
              <span>Total a Pagar</span>
              <span className="text-orange-400">{formatCOP(totals.totalFinal)}</span>
            </div>
            {totals.saldoCredito > 0 && (
              <div className="flex justify-between text-xs font-semibold text-purple-300">
                <span>Saldo a Crédito (CxC):</span>
                <span>{formatCOP(totals.saldoCredito)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleConfirmOrder}
            disabled={saving || cart.length === 0}
            className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white font-bold rounded-xl shadow-lg shadow-purple-900/40 transition"
          >
            {saving ? 'Procesando...' : 'Confirmar Despacho'}
          </button>
        </div>
      </div>

      <ReceiptModal
        isOpen={!!receiptOrder}
        onClose={() => setReceiptOrder(null)}
        order={receiptOrder}
        config={config}
        showToast={showToast}
      />
    </div>
  );
}
