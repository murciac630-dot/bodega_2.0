import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Camera,
  FileSpreadsheet,
  FileText,
  MapPin,
  Percent,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Wallet,
  X
} from 'lucide-react';
import { addDoc, doc, runTransaction } from 'firebase/firestore';
import BulkDispatchImportModal from '../components/BulkDispatchImportModal';
import ClientAutocomplete from '../components/ClientAutocomplete';
import DecimalQtyInput from '../components/DecimalQtyInput';
import DuplicateClientAlertModal from '../components/DuplicateClientAlertModal';
import MultiPaymentProofPicker from '../components/MultiPaymentProofPicker';
import ReceiptModal from '../components/ReceiptModal';
import MixtoPaymentSelector, {
  EMPTY_MIXTO_SPLIT,
  parseMixtoSplit
} from '../components/MixtoPaymentSelector';
import { Modal } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  calcularRepartoFinanciero,
  calculatePosTotals,
  compareOrdersForDeliveryRoute,
  compareProductsBySkuAsc,
  computeAdminStockDeduction,
  findMatchingExistingClients,
  formatCOP,
  formatFirestoreError,
  formatQuantity,
  isActiveDeliveryOrder,
  nextConsecutivo,
  parseQuantityInput,
  resolveInitialDispatchStatus,
  roundQuantity,
  sanitizeLocationUrl,
  staffHasRole
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import { allocatePaymentProofDocIds } from '../utils/imageProof';

export default function DispatchPOSView({
  products,
  clients,
  staff,
  orders = [],
  config,
  activeOperator,
  showToast
}) {
  const isAdmin = activeOperator?.rol === 'Administrador';
  const [selectedClientId, setSelectedClientId] = useState('');
  const [manualClientNombre, setManualClientNombre] = useState('');
  const [manualClientTelefono, setManualClientTelefono] = useState('');
  const [manualClientDireccion, setManualClientDireccion] = useState('');
  const [cart, setCart] = useState([]);
  const [manualProdModalOpen, setManualProdModalOpen] = useState(false);
  const [manualProdNombre, setManualProdNombre] = useState('');
  const [manualProdPrecio, setManualProdPrecio] = useState('');
  const [manualProdCosto, setManualProdCosto] = useState('0');
  const [manualProdQty, setManualProdQty] = useState('1');
  const [domiciliarioId, setDomiciliarioId] = useState('');
  const [domicilioCosto, setDomicilioCosto] = useState(0);
  const [esDomiExtra, setEsDomiExtra] = useState(false);
  const [deliveryAppPago, setDeliveryAppPago] = useState('CLIENTE');
  const [cobrarDomicilioDeliveryApp, setCobrarDomicilioDeliveryApp] = useState(true);
  const [deliveryAppMedioGasto, setDeliveryAppMedioGasto] = useState('Efectivo');
  const [posicionRuta, setPosicionRuta] = useState(1);
  const [ubicacionUrl, setUbicacionUrl] = useState('');
  const [descuentoUnicoTipo, setDescuentoUnicoTipo] = useState('MONTO');
  const [descuentoUnicoValor, setDescuentoUnicoValor] = useState(0);
  const [motivoDescuento, setMotivoDescuento] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [mixtoSplit, setMixtoSplit] = useState(EMPTY_MIXTO_SPLIT);
  const [usarSaldoAFavor, setUsarSaldoAFavor] = useState(true);
  const [transferProofDataUrls, setTransferProofDataUrls] = useState([]);
  const [compressingProof, setCompressingProof] = useState(false);
  const [observaciones, setObservaciones] = useState('');
  const [searchProd, setSearchProd] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingManualClient, setSavingManualClient] = useState(false);
  const [duplicateClientPrompt, setDuplicateClientPrompt] = useState(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [applyingFavorToCxC, setApplyingFavorToCxC] = useState(false);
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

  const lastClientOrder = useMemo(() => {
    if (!selectedClient?.id) return null;
    const clientOrders = (Array.isArray(orders) ? orders : [])
      .filter(
        (o) =>
          o &&
          o.clienteId === selectedClient.id &&
          o.estado !== 'Anulado' &&
          Array.isArray(o.items) &&
          o.items.length > 0
      )
      .sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
    return clientOrders[0] || null;
  }, [selectedClient, orders]);

  const handleRepeatLastOrder = () => {
    if (!lastClientOrder || !Array.isArray(lastClientOrder.items)) return;
    const loadedItems = [];
    const skippedNames = [];
    const adjustedNames = [];

    for (const oldItem of lastClientOrder.items) {
      if (!oldItem) continue;
      const desiredQty = roundQuantity(Number(oldItem.cantidad) || 0);
      if (desiredQty <= 0) continue;

      if (oldItem.esManual) {
        loadedItems.push({
          productId: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          sku: 'MANUAL',
          nombre: oldItem.nombre || 'Producto manual',
          precioUnitario: Math.max(
            0,
            Math.round(Number(oldItem.precioUnitario ?? oldItem.precio) || 0)
          ),
          costoUnitario: Math.max(
            0,
            Math.round(Number(oldItem.costoUnitario ?? oldItem.costo) || 0)
          ),
          cantidad: desiredQty,
          esManual: true
        });
        continue;
      }

      const liveProd = productsById.get(oldItem.productId);
      if (!liveProd || liveProd.activo === false) {
        skippedNames.push(oldItem.nombre || oldItem.sku || 'Producto');
        continue;
      }
      const liveStock = roundQuantity(Number(liveProd.stock) || 0);
      if (!isAdmin && liveStock <= 0) {
        skippedNames.push(`${liveProd.nombre} (sin stock)`);
        continue;
      }
      const qtyToUse = isAdmin ? desiredQty : Math.min(desiredQty, liveStock);
      if (!isAdmin && qtyToUse < desiredQty) {
        adjustedNames.push(`${liveProd.nombre} (${formatQuantity(qtyToUse)}/${formatQuantity(desiredQty)})`);
      }
      loadedItems.push({
        productId: liveProd.id,
        sku: liveProd.sku || '',
        nombre: liveProd.nombre,
        precioUnitario: Number(liveProd.precio) || 0,
        costoUnitario: Number(liveProd.costo) || 0,
        cantidad: qtyToUse,
        esManual: false
      });
    }

    if (loadedItems.length === 0) {
      return showToast(
        'Ningún producto del último pedido tiene stock disponible actualmente.',
        'warning'
      );
    }

    setCart(loadedItems);
    if (Number(lastClientOrder.domicilioCosto) > 0 && Number(domicilioCosto) === 0) {
      setDomicilioCosto(Number(lastClientOrder.domicilioCosto));
    }

    const notes = [];
    if (adjustedNames.length > 0) notes.push(`ajustados por stock: ${adjustedNames.join(', ')}`);
    if (skippedNames.length > 0) notes.push(`omitidos: ${skippedNames.join(', ')}`);
    showToast(
      notes.length > 0
        ? `Pedido ${lastClientOrder.consecutivo} cargado (${notes.join(' · ')})`
        : `Último pedido ${lastClientOrder.consecutivo} cargado (${loadedItems.length} ${loadedItems.length === 1 ? 'ítem' : 'ítems'})`,
      notes.length > 0 ? 'warning' : 'success'
    );
  };

  const domiciliariosList = useMemo(
    () =>
      staff.filter(
        (s) => staffHasRole(s, 'Domiciliario') && s.activo !== false && s.uid === s.id
      ),
    [staff]
  );

  const isDeliveryApp = domiciliarioId === '__DELIVERY_APP__';
  const assignedCourier = useMemo(
    () =>
      !isDeliveryApp && domiciliarioId
        ? domiciliariosList.find((member) => member.id === domiciliarioId) || null
        : null,
    [isDeliveryApp, domiciliarioId, domiciliariosList]
  );
  const deliveryMode = isDeliveryApp ? 'DELIVERY_APP' : assignedCourier ? 'INTERNO' : 'RETIRO';

  const activeCourierOrders = useMemo(() => {
    if (!assignedCourier) return [];
    return orders
      .filter((o) => o.domiciliarioId === assignedCourier.id && isActiveDeliveryOrder(o))
      .sort(compareOrdersForDeliveryRoute);
  }, [orders, assignedCourier]);

  const maxRoutePosition = activeCourierOrders.length + 1;
  const clampedPos = Math.min(Math.max(1, Number(posicionRuta) || maxRoutePosition), maxRoutePosition);

  const filteredProducts = useMemo(() => {
    const queryText = searchProd.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          p.activo !== false &&
          (!queryText ||
            p.nombre.toLowerCase().includes(queryText) ||
            (p.sku || '').toLowerCase().includes(queryText))
      )
      .sort(compareProductsBySkuAsc);
  }, [products, searchProd]);

  const parsedMixto = useMemo(() => parseMixtoSplit(mixtoSplit), [mixtoSplit]);

  const totals = useMemo(
    () =>
      calculatePosTotals({
        cart,
        client: selectedClient,
        descuentoUnicoTipo,
        descuentoUnicoValor,
        domicilioCosto,
        medioPago,
        mixtoSplit: medioPago === 'Mixto' ? mixtoSplit : null,
        usarSaldoAFavor,
        deliveryMode,
        deliveryAppPago,
        cobrarDomicilioDeliveryApp
      }),
    [
      cart,
      selectedClient,
      descuentoUnicoTipo,
      descuentoUnicoValor,
      domicilioCosto,
      medioPago,
      mixtoSplit,
      usarSaldoAFavor,
      deliveryMode,
      deliveryAppPago,
      cobrarDomicilioDeliveryApp
    ]
  );

  const handleClientChange = (nextId) => {
    setSelectedClientId(nextId);
    const client = clients.find((c) => c.id === nextId);
    setUbicacionUrl(client?.ubicacionUrl || '');
    setUsarSaldoAFavor(true);
    if (client) {
      setManualClientNombre('');
      setManualClientTelefono('');
      setManualClientDireccion('');
      const pendingDebt = Math.max(0, Math.round(Number(client.saldoCxC) || 0));
      if (pendingDebt > 0) {
        showToast(
          `⚠️ ${client.nombre} tiene un saldo pendiente de ${formatCOP(pendingDebt)}`,
          'warning'
        );
      }
    }
  };

  const manualClientMatches = useMemo(() => {
    if (selectedClient) return [];
    return findMatchingExistingClients(
      {
        nombre: manualClientNombre,
        telefono: manualClientTelefono,
        direccion: manualClientDireccion
      },
      clients
    );
  }, [selectedClient, manualClientNombre, manualClientTelefono, manualClientDireccion, clients]);

  const handleSelectExistingMatchedClient = (existingClient) => {
    if (!existingClient?.id) return;
    const preservedLocation = existingClient.ubicacionUrl || ubicacionUrl;
    setSelectedClientId(existingClient.id);
    setUbicacionUrl(preservedLocation);
    setUsarSaldoAFavor(true);
    setManualClientNombre('');
    setManualClientTelefono('');
    setManualClientDireccion('');
    setDuplicateClientPrompt(null);
    const pendingDebt = Math.max(0, Math.round(Number(existingClient.saldoCxC) || 0));
    if (pendingDebt > 0) {
      showToast(
        `Cliente "${existingClient.nombre}" seleccionado. ⚠️ Tiene un saldo pendiente de ${formatCOP(pendingDebt)}`,
        'warning'
      );
    } else {
      showToast(`Cliente existente "${existingClient.nombre}" seleccionado`);
    }
  };

  const persistManualClient = async (payload) => {
    setSavingManualClient(true);
    try {
      const createdRef = await addDoc(getColRef('clients'), payload);
      logSystemActivity({
        operator: activeOperator,
        accion: 'CLIENTE_CREADO',
        categoria: 'MAESTROS',
        descripcion: `Cliente "${payload.nombre}" registrado desde Despachos`,
        referenciaId: createdRef.id,
        config
      });
      setSelectedClientId(createdRef.id);
      setManualClientNombre('');
      setManualClientTelefono('');
      setManualClientDireccion('');
      setUbicacionUrl(payload.ubicacionUrl || '');
      setUsarSaldoAFavor(true);
      setDuplicateClientPrompt(null);
      showToast(`Cliente "${payload.nombre}" guardado y seleccionado`);
    } catch (err) {
      showToast(formatFirestoreError(err), 'error');
    } finally {
      setSavingManualClient(false);
    }
  };

  const handleSaveManualClient = async () => {
    const cleanName = manualClientNombre.trim().slice(0, 200);
    if (!cleanName) {
      return showToast('Ingresa al menos el nombre del cliente para guardarlo', 'warning');
    }

    const rawLoc = ubicacionUrl.trim();
    const cleanLocationUrl = sanitizeLocationUrl(rawLoc);
    if (rawLoc && !cleanLocationUrl) {
      return showToast('El link de ubicación no es válido (usa una URL https:// válida)', 'warning');
    }

    const payload = {
      nombre: cleanName,
      telefono: manualClientTelefono.trim().slice(0, 40),
      direccion: manualClientDireccion.trim().slice(0, 250),
      ubicacionUrl: cleanLocationUrl,
      tarifaTipo: 'Estándar',
      descuentoFijo: 0,
      limiteCredito: 0,
      saldoCxC: 0,
      saldoAFavor: 0
    };

    const matches = findMatchingExistingClients(payload, clients);
    if (matches.length > 0) {
      setDuplicateClientPrompt({ payload, matches });
      return;
    }

    await persistManualClient(payload);
  };

  const handleCourierSelectChange = (nextId) => {
    setDomiciliarioId(nextId);
    if (nextId && nextId !== '__DELIVERY_APP__') {
      const count = orders.filter(
        (o) => o.domiciliarioId === nextId && isActiveDeliveryOrder(o)
      ).length;
      setPosicionRuta(count + 1);
    } else {
      setPosicionRuta(1);
      setEsDomiExtra(false);
    }
  };

  const currentPaidTransfer =
    medioPago === 'Mixto'
      ? parsedMixto.transferencia
      : medioPago === 'Transferencia'
        ? totals.montoPagadoHoy
        : 0;
  const isRetiroPendingTransferProof =
    deliveryMode === 'RETIRO' && currentPaidTransfer > 0 && transferProofDataUrls.length === 0;

  const openManualProductModal = (prefillName = '') => {
    setManualProdNombre(prefillName);
    setManualProdPrecio('');
    setManualProdCosto('0');
    setManualProdQty('1');
    setManualProdModalOpen(true);
  };

  const handleAddManualProduct = (event) => {
    event.preventDefault();
    const cleanName = manualProdNombre.trim().slice(0, 200);
    const price = Math.round(Number(manualProdPrecio));
    const cost = isAdmin ? Math.round(Number(manualProdCosto) || 0) : 0;
    const qty = parseQuantityInput(manualProdQty);

    if (!cleanName) {
      return showToast('Ingresa el nombre del producto manual', 'warning');
    }
    if (!Number.isFinite(price) || price < 0) {
      return showToast('Ingresa un precio de venta válido (>= 0)', 'warning');
    }
    if (!Number.isFinite(cost) || cost < 0) {
      return showToast('Ingresa un costo válido (>= 0)', 'warning');
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return showToast('La cantidad debe ser un número mayor que cero (acepta decimales)', 'warning');
    }

    const manualId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setCart((prev) => [
      ...prev,
      {
        productId: manualId,
        nombre: cleanName,
        precioUnitario: price,
        costoUnitario: cost,
        cantidad: qty,
        esManual: true
      }
    ]);
    setManualProdModalOpen(false);
    showToast(`Producto manual "${cleanName}" agregado al despacho`);
  };

  const cartPendingSummary = useMemo(() => {
    if (!isAdmin) return { totalPendingUnits: 0, itemsCount: 0 };
    let totalPendingUnits = 0;
    let itemsCount = 0;
    for (const item of cart) {
      if (item.esManual) continue;
      const liveProd = productsById.get(item.productId);
      const liveStock = roundQuantity(Number(liveProd?.stock) || 0);
      const deficit = roundQuantity(Math.max(0, (Number(item.cantidad) || 0) - liveStock));
      if (deficit > 0) {
        totalPendingUnits = roundQuantity(totalPendingUnits + deficit);
        itemsCount += 1;
      }
    }
    return { totalPendingUnits, itemsCount };
  }, [cart, productsById, isAdmin]);

  const addToCart = (prod) => {
    if (prod.activo === false) {
      return showToast('Producto archivado: no se puede vender', 'warning');
    }
    const liveStock = roundQuantity(prod.stock);
    if (!isAdmin && liveStock <= 0) {
      return showToast('Producto sin stock disponible', 'warning');
    }

    const existing = cart.find((item) => item.productId === prod.id);
    if (!isAdmin && existing && existing.cantidad >= liveStock - 1e-6) {
      return showToast(`Stock máximo alcanzado (${formatQuantity(liveStock)})`, 'warning');
    }

    setCart((prev) => {
      const current = prev.find((i) => i.productId === prod.id);
      if (current) {
        const nextQty = isAdmin
          ? roundQuantity(current.cantidad + 1)
          : Math.min(liveStock, roundQuantity(current.cantidad + 1));
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, cantidad: nextQty } : i
        );
      }
      const initialQty = isAdmin ? 1 : Math.min(1, liveStock);
      return [
        ...prev,
        {
          productId: prod.id,
          nombre: prod.nombre,
          precioUnitario: Number(prod.precio) || 0,
          costoUnitario: Number(prod.costo) || 0,
          cantidad: initialQty,
          esManual: false
        }
      ];
    });
  };

  const setItemQty = (productId, rawNextQty) => {
    const currentItem = cart.find((item) => item.productId === productId);
    if (!currentItem) return false;

    const nextQty = roundQuantity(rawNextQty);
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return true;
    }

    if (!currentItem.esManual && !isAdmin) {
      const liveProduct = productsById.get(productId);
      const liveStock = roundQuantity(liveProduct?.stock);
      if (nextQty > liveStock + 1e-6) {
        showToast(`Solo hay ${formatQuantity(liveStock)} disponibles`, 'warning');
        return false;
      }
    }

    setCart((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, cantidad: nextQty } : item))
    );
    return true;
  };

  const updateQty = (productId, delta) => {
    const currentItem = cart.find((item) => item.productId === productId);
    if (!currentItem) return;
    const nextQty = roundQuantity(currentItem.cantidad + delta);
    setItemQty(productId, nextQty);
  };

  const handleApplySaldoAFavorToCxC = async () => {
    if (!selectedClient) return;
    const estFavor = Math.max(0, Math.round(Number(selectedClient.saldoAFavor) || 0));
    const estCxC = Math.max(0, Math.round(Number(selectedClient.saldoCxC) || 0));
    if (estFavor <= 0 || estCxC <= 0) {
      return showToast(
        'Este cliente no tiene saldo a favor y crédito pendiente al tiempo',
        'warning'
      );
    }

    const clientRef = getDocRef('clients', selectedClient.id);
    const movementRef = doc(getColRef('movements'));
    setApplyingFavorToCxC(true);
    try {
      const nowIso = new Date().toISOString();
      let appliedAmount = 0;
      let remainingCxC = 0;
      let remainingFavor = 0;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(clientRef);
        if (!snap.exists()) throw new Error('El cliente ya no existe');
        const current = snap.data();
        const liveCxC = Math.max(0, Math.round(Number(current.saldoCxC) || 0));
        const liveFavor = Math.max(0, Math.round(Number(current.saldoAFavor) || 0));
        appliedAmount = Math.min(liveCxC, liveFavor);
        if (appliedAmount <= 0) {
          throw new Error('No hay saldo a favor o deuda CxC disponible para cruzar');
        }
        remainingCxC = liveCxC - appliedAmount;
        remainingFavor = liveFavor - appliedAmount;

        tx.update(clientRef, {
          saldoCxC: remainingCxC,
          saldoAFavor: remainingFavor,
          ultimoAbonoMovimientoId: movementRef.id
        });

        const split = calcularRepartoFinanciero(
          appliedAmount,
          Math.round(appliedAmount * 0.7),
          config.porcentajeOperativo
        );
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: 'ABONO_CLIENTE',
          descripcion: `Abono a crédito desde Saldo a Favor de ${current.nombre} (POS)`,
          monto: appliedAmount,
          costoReposicion: split.costoReposicion,
          montoOperativo: split.montoOperativo,
          montoUtilidad: split.montoUtilidad,
          medioPago: 'Saldo a Favor',
          deltaEfectivo: 0,
          deltaTransferencia: 0,
          deltaDatafono: 0,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: selectedClient.id
        });
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'SALDO_A_FAVOR_APLICADO_CXC',
        categoria: 'CARTERA',
        descripcion: `Saldo a favor de ${selectedClient.nombre} aplicado a crédito CxC por ${formatCOP(appliedAmount)} desde POS`,
        referenciaId: selectedClient.id,
        config,
        fecha: nowIso
      });
      if (remainingCxC === 0 && remainingFavor > 0) {
        setUsarSaldoAFavor(true);
        showToast(
          `Se abonaron ${formatCOP(appliedAmount)} a créditos (quedó en $0). Sobrante de ${formatCOP(remainingFavor)} habilitado para esta compra.`
        );
      } else {
        showToast(
          `Se abonaron ${formatCOP(appliedAmount)} desde saldo a favor a los créditos de ${selectedClient.nombre}.`
        );
      }
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error aplicando saldo a favor a créditos'), 'error');
    } finally {
      setApplyingFavorToCxC(false);
    }
  };

  const handleConfirmOrder = async () => {
    if (cart.length === 0) return showToast('Agrega al menos un producto', 'warning');

    if (
      medioPago === 'Crédito' &&
      totals.totalACobrar > 0 &&
      !selectedClient
    ) {
      return showToast('Selecciona un cliente para ventas a crédito', 'warning');
    }

    if (medioPago === 'Mixto' && totals.totalACobrar > 0) {
      if (parsedMixto.totalAssigned !== totals.totalACobrar) {
        return showToast(
          `En pago Mixto la suma de Efectivo, Transferencia, Crédito y Datáfono debe ser exacta (${formatCOP(totals.totalACobrar)})`,
          'warning'
        );
      }
      if (parsedMixto.credito > 0 && !selectedClient) {
        return showToast(
          'Selecciona un cliente del catálogo para asignar saldo a Crédito en pago Mixto',
          'warning'
        );
      }
    }

    if (
      totals.saldoCredito > 0 &&
      selectedClient &&
      (Number(selectedClient.saldoAFavor) || 0) > 0
    ) {
      if (totals.saldoAFavorBloqueadoPorCredito) {
        return showToast(
          'El cliente tiene saldo a favor y deuda pendiente. Aplica primero el saldo a favor a sus créditos antes de generar más crédito.',
          'warning'
        );
      }
      if (!usarSaldoAFavor) {
        return showToast(
          'Activa el descuento de Saldo a Favor antes de enviar saldo a Crédito.',
          'warning'
        );
      }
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

    if (domiciliarioId && !isDeliveryApp && !assignedCourier) {
      return showToast('El domiciliario seleccionado ya no está activo', 'warning');
    }

    const domiciliarioNombre = isDeliveryApp
      ? 'Delivery App'
      : assignedCourier
        ? assignedCourier.nombre
        : 'Retiro en Bodega';

    const paidEfectivo =
      medioPago === 'Mixto'
        ? parsedMixto.efectivo
        : medioPago === 'Efectivo'
          ? totals.montoPagadoHoy
          : 0;
    const paidTransferencia =
      medioPago === 'Mixto'
        ? parsedMixto.transferencia
        : medioPago === 'Transferencia'
          ? totals.montoPagadoHoy
          : 0;
    const paidDatafono =
      medioPago === 'Mixto'
        ? parsedMixto.datafono
        : medioPago === 'Datáfono'
          ? totals.montoPagadoHoy
          : 0;
    const resolvedMedioPago =
      medioPago === 'Mixto'
        ? parsedMixto.activeCount > 1
          ? 'Mixto'
          : parsedMixto.singleMethod || 'Mixto'
        : medioPago;

    const activeProofUrls = paidTransferencia > 0 ? transferProofDataUrls : [];
    const hasBodegaProof = activeProofUrls.length > 0;
    const estadoInicial = resolveInitialDispatchStatus({
      deliveryMode,
      paidTransferencia,
      hasTransferProof: hasBodegaProof
    });

    const finalClientName = selectedClient?.nombre || manualClientNombre.trim() || 'Cliente Mostrador';
    const finalClientAddress =
      selectedClient?.direccion ||
      manualClientDireccion.trim() ||
      (deliveryMode === 'RETIRO' ? 'Retiro en Bodega' : '');
    const finalClientPhone = selectedClient?.telefono || manualClientTelefono.trim();
    const inventoryItems = cart.filter((item) => !item.esManual);

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const orderRef = doc(getColRef('orders'));
      const movRef = doc(getColRef('movements'));
      const gastoDomiRef =
        isDeliveryApp && deliveryAppPago === 'DESPACHO' && totals.costoDomicilioDespacho > 0
          ? doc(getColRef('movements'))
          : null;
      const orderConsecutivo = nextConsecutivo('DES');
      const productRefs = inventoryItems.map((item) => ({
        item,
        ref: getDocRef('products', item.productId)
      }));
      const clientRef =
        selectedClient && (totals.saldoCredito > 0 || totals.saldoAFavorAplicado > 0)
          ? getDocRef('clients', selectedClient.id)
          : null;
      const routeOrderRefs = assignedCourier
        ? activeCourierOrders.map((o) => ({ ref: getDocRef('orders', o.id) }))
        : [];

      const montoCubiertoHoy = totals.montoPagadoHoy + totals.saldoAFavorAplicado;
      const proporcionCubierta = totals.totalFinal > 0 ? montoCubiertoHoy / totals.totalFinal : 0;
      const costoReposicionHoy = Math.round(totals.costoTotalMercancia * proporcionCubierta);
      const reparto = calcularRepartoFinanciero(
        montoCubiertoHoy,
        costoReposicionHoy,
        config.porcentajeOperativo
      );
      const cleanObservaciones = observaciones.trim().slice(0, 500);
      const isPagoPorConfirmar = medioPago === 'Por Confirmar';
      const valorEsperadoEntrega = isPagoPorConfirmar
        ? totals.totalACobrar
        : resolvedMedioPago === 'Crédito'
          ? 0
          : medioPago === 'Mixto'
            ? totals.saldoCredito > 0
              ? totals.saldoCredito
              : hasBodegaProof
                ? Math.max(0, totals.montoPagadoHoy - paidTransferencia)
                : totals.montoPagadoHoy
            : hasBodegaProof
              ? 0
              : totals.montoPagadoHoy;
      const medioEsperadoEntrega = isPagoPorConfirmar
        ? 'Por Confirmar'
        : resolvedMedioPago === 'Crédito'
          ? 'Crédito'
          : medioPago === 'Mixto'
            ? totals.saldoCredito > 0
              ? 'Efectivo'
              : hasBodegaProof && paidEfectivo > 0 && paidDatafono === 0
                ? 'Efectivo'
                : hasBodegaProof && paidDatafono > 0 && paidEfectivo === 0
                  ? 'Datáfono'
                  : resolvedMedioPago
            : resolvedMedioPago;

      const mixtoParts = [];
      if (paidEfectivo > 0) mixtoParts.push(`Efec ${formatCOP(paidEfectivo)}`);
      if (paidTransferencia > 0) mixtoParts.push(`Transf ${formatCOP(paidTransferencia)}`);
      if (paidDatafono > 0) mixtoParts.push(`Datáfono ${formatCOP(paidDatafono)}`);
      if (totals.saldoCredito > 0) mixtoParts.push(`Crédito ${formatCOP(totals.saldoCredito)}`);
      const paymentDescLabel =
        medioPago === 'Mixto' && mixtoParts.length > 0
          ? `Mixto: ${mixtoParts.join(' + ')}`
          : resolvedMedioPago;

      let createdOrderPayload = null;

      await runTransaction(db, async (tx) => {
        const productSnaps = [];
        for (const entry of productRefs) {
          productSnaps.push(await tx.get(entry.ref));
        }
        const currentClient = clientRef ? await tx.get(clientRef) : null;
        const routeOrderSnaps = [];
        for (const entry of routeOrderRefs) {
          routeOrderSnaps.push(await tx.get(entry.ref));
        }

        const stockDeductions = [];
        const stockReductionsObj = {};
        const stockPendingAdditionsObj = {};

        productSnaps.forEach((snap, index) => {
          const { ref, item } = productRefs[index];
          if (!snap.exists()) throw new Error(`El producto ${item.nombre} ya no existe`);
          const current = snap.data();
          if (current.activo === false) {
            throw new Error(`El producto ${item.nombre} está archivado y no se puede vender`);
          }
          const liveStock = roundQuantity(current.stock);
          const livePending = roundQuantity(current.unidadesPendientesIngreso || 0);
          const ded = computeAdminStockDeduction({
            liveStock,
            livePending,
            qty: item.cantidad,
            allowZeroStock: isAdmin
          });
          if (!ded.allowed) {
            throw new Error(
              `Stock insuficiente para ${item.nombre}. Disponible: ${formatQuantity(liveStock)}`
            );
          }
          if (
            Number(current.precio) !== Number(item.precioUnitario) ||
            Number(current.costo) !== Number(item.costoUnitario)
          ) {
            throw new Error(`El precio o costo de ${item.nombre} cambió. Actualiza el carrito.`);
          }
          stockDeductions.push({ ref, item, ded });
          stockReductionsObj[item.productId] = ded.stockUsed;
          if (ded.pendingAdded > 0) {
            stockPendingAdditionsObj[item.productId] = ded.pendingAdded;
          }
        });

        let nextClientSaldoCxC = null;
        let nextClientSaldoAFavor = null;
        if (clientRef) {
          if (!currentClient?.exists()) throw new Error('El cliente seleccionado ya no existe');
          const liveClient = currentClient.data();
          const liveCxC = Math.max(0, Math.round(Number(liveClient.saldoCxC) || 0));
          const liveAFavor = Math.max(0, Math.round(Number(liveClient.saldoAFavor) || 0));
          if (totals.saldoAFavorAplicado > 0 && liveCxC > 0) {
            throw new Error(
              'El cliente tiene créditos pendientes (CxC). El saldo a favor debe abonarse primero a sus créditos antes de descontarse en compras.'
            );
          }
          if (totals.saldoAFavorAplicado > liveAFavor) {
            throw new Error('El saldo a favor del cliente cambió. Revisa el detalle e intenta de nuevo.');
          }
          if (totals.saldoCredito > 0 && liveAFavor - totals.saldoAFavorAplicado > 0) {
            throw new Error(
              'El cliente tiene saldo a favor disponible. Aplícalo primero antes de generar un nuevo crédito.'
            );
          }
          if (
            totals.saldoCredito > 0 &&
            liveCxC + totals.saldoCredito > (Number(liveClient.limiteCredito) || 0)
          ) {
            throw new Error('La venta supera el cupo de crédito disponible del cliente');
          }
          nextClientSaldoCxC = liveCxC + totals.saldoCredito;
          nextClientSaldoAFavor = liveAFavor - totals.saldoAFavorAplicado;
        }

        let finalOrderRoutePos = null;
        const routeUpdates = [];
        if (assignedCourier) {
          const liveActiveRoute = routeOrderSnaps
            .filter((snap) => snap.exists())
            .map((snap) => ({ id: snap.id, ref: snap.ref, ...snap.data() }))
            .filter(
              (o) => o.domiciliarioId === assignedCourier.id && isActiveDeliveryOrder(o)
            )
            .sort(compareOrdersForDeliveryRoute);

          const insertIndex = Math.min(Math.max(0, clampedPos - 1), liveActiveRoute.length);
          const combinedRoute = [
            ...liveActiveRoute.slice(0, insertIndex),
            { id: orderRef.id, isNew: true },
            ...liveActiveRoute.slice(insertIndex)
          ];
          combinedRoute.forEach((entry, idx) => {
            const pos = idx + 1;
            if (entry.isNew) {
              finalOrderRoutePos = pos;
            } else if (Number(entry.ordenRuta) !== pos) {
              routeUpdates.push({ ref: entry.ref, pos });
            }
          });
        }

        const allocatedProofIds = hasBodegaProof
          ? allocatePaymentProofDocIds(orderRef.id, activeProofUrls.length)
          : [];

        const orderPayload = {
          consecutivo: orderConsecutivo,
          clienteId: selectedClient?.id || null,
          clienteNombre: finalClientName.slice(0, 200),
          clienteDireccion: finalClientAddress.slice(0, 250),
          clienteTelefono: finalClientPhone.slice(0, 40),
          ubicacionUrl: cleanUbicacionUrl,
          items: cart,
          tieneProductosManuales: cart.some((item) => Boolean(item.esManual)),
          subtotal: totals.subtotal,
          descuentoTarifa: totals.descuentoTarifa,
          descuentoUnico: totals.descuentoUnico,
          motivoDescuento: motivoDescuento.trim(),
          observaciones: cleanObservaciones,
          domicilioCosto: totals.domicilioCosto,
          domicilioCostoReferencia: totals.domicilioCostoReferencia,
          costoDomicilioDespacho: totals.costoDomicilioDespacho,
          movimientoGastoDomicilioId: gastoDomiRef ? gastoDomiRef.id : null,
          tipoEntrega: isDeliveryApp
            ? 'DELIVERY_APP'
            : assignedCourier
              ? 'DOMICILIARIO'
              : 'RETIRO_BODEGA',
          deliveryAppPago: isDeliveryApp ? deliveryAppPago : null,
          ordenRuta: finalOrderRoutePos,
          total: totals.totalFinal,
          saldoAFavorAplicado: totals.saldoAFavorAplicado,
          excedenteSaldoAFavor: 0,
          totalACobrar: totals.totalACobrar,
          costoTotalMercancia: totals.costoTotalMercancia,
          montoPagado: totals.montoPagadoHoy,
          saldoPendiente: totals.saldoCredito,
          montoPagadoEfectivo: paidEfectivo,
          montoPagadoTransferencia: paidTransferencia,
          montoPagadoDatafono: paidDatafono,
          recaudoEfectivoEntrega: 0,
          valorEsperadoEntrega,
          medioEsperadoEntrega,
          pagoPorConfirmar: isPagoPorConfirmar,
          medioPago: resolvedMedioPago,
          tipoPagoDetalle: medioPago,
          estado: estadoInicial,
          despachador: activeOperator.nombre,
          domiciliario: domiciliarioNombre,
          domiciliarioId: assignedCourier ? assignedCourier.id : null,
          esDomiExtra: Boolean(assignedCourier && esDomiExtra),
          despachadorId: activeOperator.id,
          movimientoId: movRef.id,
          productIds: inventoryItems.map((item) => item.productId),
          stockReductions: stockReductionsObj,
          ...(Object.keys(stockPendingAdditionsObj).length > 0
            ? {
                stockPendingAdditions: stockPendingAdditionsObj,
                tieneStockPendienteIngreso: true
              }
            : {}),
          tieneSoportePago: hasBodegaProof,
          soportePagoIds: allocatedProofIds,
          soportePagoCount: allocatedProofIds.length,
          soporteCargadoEnBodega: hasBodegaProof,
          soportePagoSubidoAt: hasBodegaProof ? nowIso : null,
          soportePagoSubidoPor: hasBodegaProof ? activeOperator.nombre : null,
          soportePagoSubidoRol: hasBodegaProof ? activeOperator.rol : null,
          novedadPendiente: false,
          ultimoCambioPor: activeOperator.nombre,
          ultimoCambioPorId: activeOperator.id,
          asignadoAt: nowIso,
          fecha: nowIso,
          reparto
        };
        createdOrderPayload = orderPayload;

        tx.set(orderRef, orderPayload);
        for (const upd of routeUpdates) {
          tx.update(upd.ref, {
            ordenRuta: upd.pos,
            ordenRutaActualizadoAt: nowIso,
            ultimoCambioPor: activeOperator.nombre,
            ultimoCambioPorId: activeOperator.id
          });
        }

        stockDeductions.forEach(({ ref, ded }) => {
          const prodPatch = {
            stock: ded.nextStock,
            ultimoPedidoId: orderRef.id
          };
          if (ded.pendingAdded > 0) {
            prodPatch.unidadesPendientesIngreso = ded.nextPending;
          }
          tx.update(ref, prodPatch);
        });

        if (clientRef) {
          const clientPatch = { ultimoCreditoPedidoId: orderRef.id };
          if (totals.saldoCredito > 0) clientPatch.saldoCxC = nextClientSaldoCxC;
          if (totals.saldoAFavorAplicado > 0) clientPatch.saldoAFavor = nextClientSaldoAFavor;
          tx.update(clientRef, clientPatch);
        }

        if (hasBodegaProof) {
          allocatedProofIds.forEach((proofDocId, idx) => {
            tx.set(getDocRef('paymentProofs', proofDocId), {
              orderId: proofDocId,
              dataUrl: activeProofUrls[idx],
              mimeType: 'image/jpeg',
              subidoPor: activeOperator.nombre,
              subidoPorId: activeOperator.id,
              rol: activeOperator.rol,
              fecha: nowIso
            });
          });
        }

        tx.set(movRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: montoCubiertoHoy > 0 ? 'VENTA' : 'VENTA_CREDITO',
          descripcion: `Despacho ${orderConsecutivo} - ${finalClientName} (${paymentDescLabel})${totals.saldoAFavorAplicado > 0 ? ` | Saldo favor: -${formatCOP(totals.saldoAFavorAplicado)}` : ''}${totals.descuentoUnico > 0 ? ` | Desc: ${motivoDescuento.trim()}` : ''}${cleanObservaciones ? ` | Obs: ${cleanObservaciones}` : ''}`,
          observaciones: cleanObservaciones,
          monto: totals.montoPagadoHoy,
          deltaEfectivo: paidEfectivo,
          deltaTransferencia: paidTransferencia,
          deltaDatafono: paidDatafono,
          saldoAFavorAplicado: totals.saldoAFavorAplicado,
          costoReposicion: reparto.costoReposicion,
          montoOperativo: reparto.montoOperativo,
          montoUtilidad: reparto.montoUtilidad,
          medioPago: resolvedMedioPago,
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: orderRef.id
        });

        if (gastoDomiRef) {
          tx.set(gastoDomiRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'GASTO_OPERATIVO',
            descripcion: `[Delivery App] Despacho ${orderConsecutivo} - Pagado desde despacho`,
            observaciones: cleanObservaciones,
            monto: totals.costoDomicilioDespacho,
            costoReposicion: 0,
            montoOperativo: -totals.costoDomicilioDespacho,
            montoUtilidad: 0,
            medioPago: deliveryAppMedioGasto,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaId: orderRef.id
          });
        }

      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'DESPACHO_CREADO',
        categoria: 'DESPACHOS',
        descripcion: `Despacho ${orderConsecutivo} registrado para ${finalClientName} (${formatCOP(totals.totalFinal)}) · ${domiciliarioNombre}`,
        referenciaId: orderRef.id,
        referenciaCodigo: orderConsecutivo,
        config,
        fecha: nowIso
      });

      const createdOrder = { id: orderRef.id, ...createdOrderPayload };
      setLastCreatedOrder(createdOrder);
      setCart([]);
      setSelectedClientId('');
      setManualClientNombre('');
      setManualClientTelefono('');
      setManualClientDireccion('');
      setDomiciliarioId('');
      setEsDomiExtra(false);
      setDeliveryAppPago('CLIENTE');
      setCobrarDomicilioDeliveryApp(true);
      setPosicionRuta(1);
      setUbicacionUrl('');
      setDescuentoUnicoValor(0);
      setMotivoDescuento('');
      setObservaciones('');
      setDomicilioCosto(0);
      setMixtoSplit(EMPTY_MIXTO_SPLIT);
      setUsarSaldoAFavor(true);
      setTransferProofDataUrls([]);
      if (isPagoPorConfirmar) {
        showToast(
          `Despacho ${orderConsecutivo} guardado en Pendientes · Forma de pago por confirmar al cobrar`
        );
      } else if (deliveryMode === 'RETIRO' && paidTransferencia > 0 && !hasBodegaProof) {
        showToast(
          `Despacho ${orderConsecutivo} guardado en Pendientes (adjunta soporte de transferencia al confirmar entrega)`,
          'warning'
        );
      } else {
        showToast(`Despacho ${orderConsecutivo} registrado en Pendientes hasta confirmar entrega`);
      }
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error al registrar el despacho'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalUnitsInCart = roundQuantity(
    cart.reduce((sum, item) => sum + (Number(item.cantidad) || 0), 0)
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div id="catalogo-productos" className="order-2 lg:order-1 lg:col-span-7 space-y-4 scroll-mt-20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="hidden lg:block text-2xl font-extrabold text-white">Nuevo Despacho POS</h2>
            <h3 className="lg:hidden text-lg font-extrabold text-white">Lista de Productos</h3>
            <p className="text-[11px] text-slate-400">Ordenados por SKU (ascendente)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-1 sm:justify-end">
            <div className="relative flex-1 sm:max-w-xs min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Buscar producto o SKU..."
                value={searchProd}
                onChange={(e) => setSearchProd(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#0f1229] border border-purple-500/25 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
              />
            </div>
            <button
              type="button"
              onClick={() => openManualProductModal(searchProd.trim())}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-200 text-xs font-bold whitespace-nowrap transition"
            >
              <Plus className="w-4 h-4" /> Producto Manual
            </button>
            <button
              type="button"
              onClick={() => setBulkImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold whitespace-nowrap transition"
            >
              <FileSpreadsheet className="w-4 h-4" /> Carga Masiva
            </button>
          </div>
        </div>

        {lastCreatedOrder && (
          <div className="hidden lg:flex bg-emerald-500/15 border border-emerald-500/35 rounded-2xl p-3.5 flex-wrap items-center justify-between gap-3 text-xs">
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
            <span className="text-orange-300">Ir a confirmar ({formatCOP(totals.totalACobrar)}) ↑</span>
          </a>
        )}

        <div className="space-y-2">
          {filteredProducts.length === 0 ? (
            <div className="bg-[#0f1229] border border-purple-500/20 rounded-2xl p-8 text-center text-sm text-slate-400 space-y-3">
              <p>No hay productos activos en inventario que coincidan con tu búsqueda.</p>
              <button
                type="button"
                onClick={() => openManualProductModal(searchProd.trim())}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold"
              >
                <Plus className="w-4 h-4" /> Ingresar &quot;{searchProd.trim() || 'Producto'}&quot; manualmente
              </button>
            </div>
          ) : (
            filteredProducts.map((p) => {
              const pendingUnits = roundQuantity(Number(p.unidadesPendientesIngreso) || 0);
              const isOutOfStock = p.stock <= 0;
              const isBlocked = !isAdmin && isOutOfStock;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  disabled={isBlocked}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                    isBlocked
                      ? 'bg-[#0f1229]/40 border-slate-800 opacity-50 cursor-not-allowed'
                      : isOutOfStock && isAdmin
                        ? 'bg-amber-950/20 border-amber-500/40 hover:border-amber-400/70 hover:bg-amber-950/35 active:scale-[0.99]'
                        : 'bg-[#0f1229] border-purple-500/20 hover:border-purple-400/60 hover:bg-[#161a38] active:scale-[0.99]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono font-bold text-purple-300 bg-purple-500/15 border border-purple-500/25 px-2 py-0.5 rounded-md shrink-0">
                        {p.sku || 'SIN-SKU'}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          p.stock <= (p.minStock || 5)
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        Stock: {formatQuantity(p.stock)}
                      </span>
                      {isAdmin && isOutOfStock && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/35 shrink-0">
                          Permitido Admin · Pendiente de ingresar
                        </span>
                      )}
                      {pendingUnits > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/40 shrink-0">
                          {formatQuantity(pendingUnits)} pend. ingresar
                        </span>
                      )}
                    </div>
                    <p className="font-bold text-sm text-white mt-1 truncate">{p.nombre}</p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-3 shrink-0">
                    <span className="text-base font-black text-orange-400 whitespace-nowrap">
                      {formatCOP(p.precio)}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-lg whitespace-nowrap border ${
                        isOutOfStock && isAdmin
                          ? 'text-amber-200 bg-amber-600/25 border-amber-500/40'
                          : 'text-purple-200 bg-purple-600/30 border-purple-500/30'
                      }`}
                    >
                      + Agregar
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div id="detalle-despacho" className="order-1 lg:order-2 lg:col-span-5 scroll-mt-20 space-y-4">
        <div className="lg:hidden space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-2xl font-extrabold text-white">Nuevo Despacho POS</h2>
            <button
              type="button"
              onClick={() => setBulkImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold whitespace-nowrap transition shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" /> Carga Masiva
            </button>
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
        </div>

        <div className="bg-[#0f1229] rounded-2xl border border-purple-500/25 shadow-xl p-5 space-y-4 lg:sticky lg:top-6">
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
            <ClientAutocomplete
              clients={clients}
              selectedClientId={selectedClientId}
              onSelect={handleClientChange}
              emptyLabel="Cliente Mostrador / Datos Manuales"
              placeholder="Escribe letras del nombre o teléfono..."
            />
            {!selectedClient && (
              <div className="mt-2 space-y-2 bg-[#161a38]/60 border border-purple-500/20 rounded-xl p-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    maxLength={200}
                    value={manualClientNombre}
                    onChange={(e) => setManualClientNombre(e.target.value)}
                    placeholder="Nombre cliente (opcional)"
                    className="p-2 bg-[#0f1229] border border-purple-500/20 rounded-lg text-xs text-white placeholder-slate-500"
                  />
                  <input
                    type="text"
                    maxLength={40}
                    value={manualClientTelefono}
                    onChange={(e) => setManualClientTelefono(e.target.value)}
                    placeholder="WhatsApp / Teléfono"
                    className="p-2 bg-[#0f1229] border border-purple-500/20 rounded-lg text-xs text-white placeholder-slate-500"
                  />
                  <input
                    type="text"
                    maxLength={250}
                    value={manualClientDireccion}
                    onChange={(e) => setManualClientDireccion(e.target.value)}
                    placeholder="Dirección entrega (opcional)"
                    className="sm:col-span-2 p-2 bg-[#0f1229] border border-purple-500/20 rounded-lg text-xs text-white placeholder-slate-500"
                  />
                </div>
                {manualClientMatches.length > 0 && (
                  <div
                    role="alert"
                    className="bg-amber-500/15 border border-amber-400/45 rounded-lg p-2.5 text-[11px] space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-amber-200 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Posible cliente ya registrado ({manualClientMatches[0].reasons[0]})
                        </p>
                        <p className="text-amber-100/90 mt-0.5 truncate">
                          <strong>{manualClientMatches[0].client.nombre}</strong>
                          {manualClientMatches[0].client.telefono
                            ? ` · ${manualClientMatches[0].client.telefono}`
                            : ''}
                          {manualClientMatches.length > 1
                            ? ` (+${manualClientMatches.length - 1} más)`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectExistingMatchedClient(manualClientMatches[0].client)
                        }
                        className="shrink-0 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition"
                      >
                        Usar existente
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-purple-500/15">
                  <span className="text-[11px] text-slate-400">
                    ¿Cliente nuevo? Guárdalo en el directorio sin salir.
                  </span>
                  <button
                    type="button"
                    disabled={savingManualClient || !manualClientNombre.trim()}
                    onClick={handleSaveManualClient}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-xs font-bold transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {savingManualClient ? 'Guardando...' : 'Guardar cliente'}
                  </button>
                </div>
              </div>
            )}
            {selectedClient && lastClientOrder && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 bg-purple-500/10 border border-purple-500/30 rounded-xl px-3 py-2 text-xs">
                <span className="text-purple-100 truncate">
                  Último pedido:{' '}
                  <strong className="font-mono text-purple-300">
                    {lastClientOrder.consecutivo}
                  </strong>{' '}
                  ({lastClientOrder.items.length}{' '}
                  {lastClientOrder.items.length === 1 ? 'producto' : 'productos'} ·{' '}
                  {formatCOP(lastClientOrder.total)})
                </span>
                <button
                  type="button"
                  onClick={handleRepeatLastOrder}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Repetir último pedido
                </button>
              </div>
            )}
            {selectedClient && (Number(selectedClient.saldoCxC) || 0) > 0 && (() => {
              const debt = Math.max(0, Math.round(Number(selectedClient.saldoCxC) || 0));
              const limit = Math.max(0, Math.round(Number(selectedClient.limiteCredito) || 0));
              const available = Math.max(0, limit - debt);
              return (
                <div
                  role="alert"
                  className="mt-2 bg-amber-500/15 border-2 border-amber-400/60 rounded-xl p-3 text-xs space-y-1 shadow-md"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-extrabold text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      Cliente con saldo pendiente
                    </span>
                    <span className="text-sm font-black text-rose-300 tabular-nums shrink-0">
                      {formatCOP(debt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-100/90 leading-snug">
                    {limit > 0
                      ? `Cupo de crédito: ${formatCOP(limit)} · Disponible: ${formatCOP(available)}${debt >= limit ? ' (Cupo agotado)' : ''}`
                      : 'Este cliente registra cartera pendiente (CxC) por cobrar.'}
                  </p>
                </div>
              );
            })()}
            {selectedClient?.tarifaTipo === 'Especial' && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-500/15 text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                <Percent className="w-3.5 h-3.5" /> Tarifa Especial aplicada (-
                {selectedClient.descuentoFijo}%)
              </div>
            )}
            {selectedClient && (Number(selectedClient.saldoAFavor) || 0) > 0 && (() => {
              const liveDebt = Math.max(0, Math.round(Number(selectedClient.saldoCxC) || 0));
              const liveFavor = Math.max(0, Math.round(Number(selectedClient.saldoAFavor) || 0));
              const crossAmount = Math.min(liveDebt, liveFavor);
              const excessAfterCross = Math.max(0, liveFavor - liveDebt);

              if (liveDebt > 0) {
                return (
                  <div className="mt-2 bg-indigo-500/15 border border-indigo-400/45 rounded-xl p-2.5 text-xs space-y-2">
                    <div className="flex items-center justify-between text-indigo-100 font-bold">
                      <span className="flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-indigo-300" /> Saldo a favor retenido por crédito:
                      </span>
                      <span className="tabular-nums">{formatCOP(liveFavor)}</span>
                    </div>
                    <p className="text-[11px] text-indigo-100/85 leading-snug">
                      No se descuenta en esta compra porque el cliente tiene créditos pendientes por{' '}
                      <strong>{formatCOP(liveDebt)}</strong>. Primero debe abonarse a su crédito
                      {excessAfterCross > 0
                        ? ` (quedarán ${formatCOP(excessAfterCross)} libres para descontar en esta compra).`
                        : '.'}
                    </p>
                    <button
                      type="button"
                      disabled={applyingFavorToCxC || saving}
                      onClick={handleApplySaldoAFavorToCxC}
                      className="w-full py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs transition"
                    >
                      {applyingFavorToCxC
                        ? 'Abonando a créditos...'
                        : `Abonar ${formatCOP(crossAmount)} a Créditos ahora`}
                    </button>
                  </div>
                );
              }

              return (
                <div className="mt-2 bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between text-emerald-200 font-bold">
                    <span className="flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Saldo a favor disponible:
                    </span>
                    <span className="tabular-nums">{formatCOP(liveFavor)}</span>
                  </div>
                  <label className="flex items-center gap-2 text-emerald-100/90 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={usarSaldoAFavor}
                      onChange={(e) => setUsarSaldoAFavor(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>Descontar automáticamente en esta compra (créditos al día)</span>
                  </label>
                </div>
              );
            })()}
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {cart.length === 0 ? (
              <p className="text-center text-slate-500 text-sm py-6 bg-[#161a38]/50 rounded-xl border border-dashed border-purple-500/20">
                Toca los productos para agregarlos al pedido o usa &quot;Producto Manual&quot;
              </p>
            ) : (
              cart.map((item) => {
                const liveProd = !item.esManual ? productsById.get(item.productId) : null;
                const liveStock = liveProd ? roundQuantity(Number(liveProd.stock) || 0) : 0;
                const itemPendingDeficit =
                  isAdmin && !item.esManual
                    ? roundQuantity(Math.max(0, (Number(item.cantidad) || 0) - liveStock))
                    : 0;
                return (
                  <div
                    key={item.productId}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl text-sm border ${
                      itemPendingDeficit > 0
                        ? 'bg-amber-950/25 border-amber-500/40'
                        : 'bg-[#161a38] border-purple-500/15'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-white truncate flex items-center gap-1.5 flex-wrap">
                        <span className="truncate">{item.nombre}</span>
                        {item.esManual && (
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/30">
                            Manual
                          </span>
                        )}
                        {itemPendingDeficit > 0 && (
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/45">
                            +{formatQuantity(itemPendingDeficit)} pend. ingresar
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-400">
                        {formatCOP(item.precioUnitario)} x {formatQuantity(item.cantidad)} ·{' '}
                        <span className="text-slate-200 font-semibold">
                          {formatCOP(Math.round((Number(item.precioUnitario) || 0) * (Number(item.cantidad) || 0)))}
                        </span>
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
                      <DecimalQtyInput
                        value={item.cantidad}
                        ariaLabel={`Cantidad de ${item.nombre}`}
                        onChange={(nextQty) => setItemQty(item.productId, nextQty)}
                        onZeroOrEmpty={() => setItemQty(item.productId, 0)}
                        className="w-14 sm:w-16 px-1.5 py-1 text-center font-bold text-orange-300 bg-[#0f1229] border border-purple-500/30 focus:border-purple-400 focus:outline-none rounded-lg text-xs sm:text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => updateQty(item.productId, 1)}
                        className="w-7 h-7 rounded-lg bg-[#0f1229] border border-purple-500/30 font-bold text-white hover:bg-purple-600/30"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <a
            href="#catalogo-productos"
            className="lg:hidden flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#161a38] hover:bg-[#1d2247] border border-purple-500/30 text-xs font-bold text-purple-200 transition"
          >
            <span>
              {cart.length > 0
                ? `${totalUnitsInCart} ${totalUnitsInCart === 1 ? 'unidad' : 'unidades'} agregadas · Agregar más`
                : 'Seleccionar productos del inventario'}
            </span>
            <span className="text-orange-300">Ver lista ↓</span>
          </a>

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
                onChange={(e) => handleCourierSelectChange(e.target.value)}
                className="w-full p-2 bg-[#161a38] border border-purple-500/25 rounded-xl text-xs font-medium text-white"
              >
                <option value="">Retiro en Bodega</option>
                <option value="__DELIVERY_APP__">Delivery App (Externo)</option>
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

          {isDeliveryApp && (
            <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl p-3 space-y-2.5 text-xs">
              <p className="font-bold text-purple-200">Pago del servicio Delivery App</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryAppPago('CLIENTE')}
                  className={`py-2 px-2.5 rounded-lg font-bold border transition ${
                    deliveryAppPago === 'CLIENTE'
                      ? 'bg-orange-500 text-white border-orange-400'
                      : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                  }`}
                >
                  Pagado por el cliente
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryAppPago('DESPACHO')}
                  className={`py-2 px-2.5 rounded-lg font-bold border transition ${
                    deliveryAppPago === 'DESPACHO'
                      ? 'bg-purple-600 text-white border-purple-400'
                      : 'bg-[#0f1229] text-slate-300 border-purple-500/20'
                  }`}
                >
                  Pagado desde despacho
                </button>
              </div>
              {deliveryAppPago === 'CLIENTE' ? (
                <p className="text-[11px] text-slate-400">
                  El cliente paga el domicilio directamente al repartidor de la app (no suma al cobro de bodega).
                </p>
              ) : (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cobrarDomicilioDeliveryApp}
                      onChange={(e) => setCobrarDomicilioDeliveryApp(e.target.checked)}
                      className="accent-purple-500"
                    />
                    <span>Sumar este costo de domicilio al total a cobrar al cliente</span>
                  </label>
                  {totals.costoDomicilioDespacho > 0 && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-slate-300">Sale de caja (Gasto Operativo):</span>
                      <select
                        value={deliveryAppMedioGasto}
                        onChange={(e) => setDeliveryAppMedioGasto(e.target.value)}
                        className="p-1.5 bg-[#0f1229] border border-purple-500/30 rounded-lg text-xs text-white"
                      >
                        <option value="Efectivo">Efectivo</option>
                        <option value="Transferencia">Transferencia</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {assignedCourier && (
            <div className="bg-[#161a38]/90 border border-orange-500/30 rounded-xl p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-orden-ruta"
                  className="font-bold text-orange-300 flex items-center gap-1.5"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" /> Orden de Ruta · {assignedCourier.nombre}
                </label>
                <span className="text-[11px] text-slate-400">
                  {activeCourierOrders.length} en ruta
                </span>
              </div>
              <select
                id="pos-orden-ruta"
                value={clampedPos}
                onChange={(e) => setPosicionRuta(Number(e.target.value))}
                className="w-full p-2 bg-[#0f1229] border border-orange-500/30 rounded-lg text-xs font-semibold text-white"
              >
                {Array.from({ length: maxRoutePosition }, (_, idx) => {
                  const pos = idx + 1;
                  const label =
                    pos === 1
                      ? 'Parada #1 (Entregar primero)'
                      : pos === maxRoutePosition
                        ? `Parada #${pos} (Al final de la ruta)`
                        : `Parada #${pos}`;
                  return (
                    <option key={pos} value={pos}>
                      {label}
                    </option>
                  );
                })}
              </select>
              {activeCourierOrders.length > 0 && (
                <div className="space-y-1 max-h-24 overflow-y-auto pt-1">
                  {[
                    ...activeCourierOrders.slice(0, clampedPos - 1).map((o) => ({
                      id: o.id,
                      label: `${o.consecutivo} · ${o.clienteNombre}`,
                      isNew: false
                    })),
                    {
                      id: 'new',
                      label: `Nuevo despacho · ${selectedClient?.nombre || 'Cliente Mostrador'}`,
                      isNew: true
                    },
                    ...activeCourierOrders.slice(clampedPos - 1).map((o) => ({
                      id: o.id,
                      label: `${o.consecutivo} · ${o.clienteNombre}`,
                      isNew: false
                    }))
                  ].map((item, idx) => (
                    <div
                      key={item.id}
                      className={`px-2 py-1 rounded-lg truncate ${
                        item.isNew
                          ? 'bg-orange-500/20 text-orange-200 border border-orange-500/40 font-bold'
                          : 'bg-[#0f1229] text-slate-400'
                      }`}
                    >
                      #{idx + 1} · {item.label}
                    </div>
                  ))}
                </div>
              )}

              <label className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-500/35 rounded-xl p-2.5 cursor-pointer mt-2">
                <input
                  type="checkbox"
                  checked={esDomiExtra}
                  onChange={(e) => setEsDomiExtra(e.target.checked)}
                  className="mt-0.5 accent-amber-500 w-4 h-4 shrink-0"
                />
                <span className="space-y-0.5">
                  <span className="block font-bold text-amber-200">
                    DOMI EXTRA (Fuera de turno)
                  </span>
                  <span className="block text-[11px] text-amber-100/80">
                    Se liquida aparte en el pago diario de Domis Extra, sin mezclarse con turnos ni domicilios de la semana.
                  </span>
                </span>
              </label>
            </div>
          )}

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
                  onClick={() => {
                    setMedioPago(m);
                    if (m !== 'Mixto') setMixtoSplit(EMPTY_MIXTO_SPLIT);
                    if (m !== 'Transferencia' && m !== 'Mixto') setTransferProofDataUrls([]);
                  }}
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
            <button
              type="button"
              onClick={() => {
                setMedioPago('Por Confirmar');
                setMixtoSplit(EMPTY_MIXTO_SPLIT);
                setTransferProofDataUrls([]);
              }}
              className={`mt-1.5 w-full py-2 px-3 rounded-xl text-xs font-extrabold border transition flex items-center justify-center gap-1.5 ${
                medioPago === 'Por Confirmar'
                  ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-lg shadow-amber-900/30'
                  : 'bg-amber-500/10 text-amber-200 border-amber-500/35 hover:bg-amber-500/20'
              }`}
            >
              Confirmar forma de pago {medioPago === 'Por Confirmar' ? '✓ (Seleccionado)' : '(Por definir al cobrar)'}
            </button>
            {medioPago === 'Por Confirmar' && (
              <p className="mt-1.5 text-[11px] font-semibold px-2.5 py-2 rounded-lg border bg-amber-500/15 border-amber-500/40 text-amber-100">
                El despacho quedará en <strong>Pendiente</strong> sin medio de pago asignado. Al marcar <strong>Cobrar</strong> en Entregas podrás escoger el o los medios de pago y el valor exacto pagado por cada uno.
              </p>
            )}
            {medioPago === 'Mixto' && (
              <MixtoPaymentSelector
                totalTarget={totals.totalACobrar}
                split={mixtoSplit}
                onChange={(nextSplit) => {
                  setMixtoSplit(nextSplit);
                  if (Number(nextSplit.transferencia || 0) <= 0) {
                    setTransferProofDataUrls([]);
                  }
                }}
                hasClient={Boolean(selectedClient)}
              />
            )}
            {((medioPago === 'Transferencia' && totals.montoPagadoHoy > 0) ||
              (medioPago === 'Mixto' && parsedMixto.transferencia > 0)) && (
                <div className="mt-2.5 space-y-2">
                  <MultiPaymentProofPicker
                    proofUrls={transferProofDataUrls}
                    onChange={setTransferProofDataUrls}
                    compressing={compressingProof}
                    onCompressingChange={setCompressingProof}
                    required={false}
                    label="Soportes fotográficos de transferencia (1 o más)"
                    showToast={showToast}
                  />
                  {deliveryMode === 'RETIRO' ? (
                    transferProofDataUrls.length === 0 ? (
                      <p className="text-[11px] font-bold px-2.5 py-2 rounded-lg border bg-amber-500/15 border-amber-500/40 text-amber-200">
                        Sin soporte adjunto: el pedido se guardará en <strong>Pendientes</strong> y al confirmar la entrega deberás adjuntar el soporte de transferencia.
                      </p>
                    ) : (
                      <p className="text-[11px] font-bold px-2.5 py-2 rounded-lg border bg-emerald-500/15 border-emerald-500/35 text-emerald-200">
                        {transferProofDataUrls.length}{' '}
                        {transferProofDataUrls.length === 1 ? 'soporte cargado' : 'soportes cargados'}: el despacho quedará en <strong>Pendientes</strong> hasta confirmar la entrega.
                      </p>
                    )
                  ) : transferProofDataUrls.length > 0 ? (
                    <p
                      className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border ${
                        totals.saldoCredito > 0
                          ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                          : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                      }`}
                    >
                      {totals.saldoCredito > 0
                        ? `El domiciliario verá: COBRAR EXCEDENTE (${formatCOP(totals.saldoCredito)})`
                        : 'El domiciliario verá: SOLO ENTREGAR ($0 por cobrar)'}
                    </p>
                  ) : null}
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
            {isDeliveryApp &&
              deliveryAppPago === 'CLIENTE' &&
              totals.domicilioCostoReferencia > 0 && (
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Domicilio App (paga cliente)</span>
                  <span>{formatCOP(totals.domicilioCostoReferencia)}</span>
                </div>
              )}
            <div className="flex justify-between text-base font-bold text-white pt-1">
              <span>{totals.saldoAFavorAplicado > 0 ? 'Total Compra' : 'Total a Pagar'}</span>
              <span className={totals.saldoAFavorAplicado > 0 ? 'text-white' : 'text-orange-400 font-black text-lg'}>
                {formatCOP(totals.totalFinal)}
              </span>
            </div>
            {totals.saldoAFavorAplicado > 0 && (
              <>
                <div className="flex justify-between text-xs font-bold text-emerald-400">
                  <span>Saldo a Favor Descontado</span>
                  <span>-{formatCOP(totals.saldoAFavorAplicado)}</span>
                </div>
                <div className="flex justify-between text-lg font-black text-white pt-0.5">
                  <span>Valor a Cobrar</span>
                  <span className="text-orange-400">{formatCOP(totals.totalACobrar)}</span>
                </div>
              </>
            )}
            {totals.saldoCredito > 0 && (
              <div className="flex justify-between text-xs font-semibold text-purple-300">
                <span>Saldo a Crédito (CxC):</span>
                <span>{formatCOP(totals.saldoCredito)}</span>
              </div>
            )}
          </div>

          {isAdmin && cartPendingSummary.totalPendingUnits > 0 && (
            <div className="bg-amber-500/15 border border-amber-500/45 rounded-xl p-3 text-xs text-amber-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-200">
                  Despacho con stock en 0 o insuficiente ({formatQuantity(cartPendingSummary.totalPendingUnits)}{' '}
                  {cartPendingSummary.totalPendingUnits === 1 ? 'unidad' : 'unidades'})
                </p>
                <p className="text-[11px] text-amber-100/85 mt-0.5">
                  Como Administrador puedes registrar esta entrega. El faltante quedará resaltado en
                  Inventario como <strong>&quot;unidades pendientes de ingresar&quot;</strong> hasta que
                  se reponga mercancía.
                </p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleConfirmOrder}
            disabled={saving || compressingProof || cart.length === 0}
            className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-40 text-white font-bold rounded-xl shadow-lg shadow-purple-900/40 transition"
          >
            {saving
              ? 'Procesando...'
              : medioPago === 'Por Confirmar'
                ? 'Registrar en Pendientes (Pago por Confirmar)'
                : isRetiroPendingTransferProof
                  ? 'Guardar en Pendientes (Sin Soporte)'
                  : 'Registrar Despacho (Pendiente)'}
          </button>
        </div>
      </div>

      <Modal
        isOpen={manualProdModalOpen}
        onClose={() => setManualProdModalOpen(false)}
        title="Agregar Producto Manual al Despacho"
      >
        <form onSubmit={handleAddManualProduct} className="space-y-3 text-xs">
          <div className="bg-orange-500/10 border border-orange-500/30 rounded-xl p-3 text-orange-100">
            Úsalo cuando el producto aún no esté creado en el inventario. No descontará existencias del catálogo.
          </div>
          <div>
            <label className="text-slate-400 font-semibold block mb-1">Nombre del producto *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={manualProdNombre}
              onChange={(e) => setManualProdNombre(e.target.value)}
              placeholder="Ej: Producto especial / genérico"
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 font-semibold block mb-1">Precio venta unitario ($) *</label>
              <input
                type="number"
                inputMode="numeric"
                required
                min="0"
                step="1"
                value={manualProdPrecio}
                onChange={(e) => setManualProdPrecio(e.target.value)}
                placeholder="15000"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 font-semibold block mb-1">Cantidad *</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={manualProdQty}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '' || /^\d*[.,]?\d*$/.test(val)) {
                    setManualProdQty(val);
                  }
                }}
                placeholder="Ej: 1, 0.5, 2.5"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          </div>
          {isAdmin && (
            <div>
              <label className="text-slate-400 font-semibold block mb-1">Costo unitario ($) (Opcional)</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={manualProdCosto}
                onChange={(e) => setManualProdCosto(e.target.value)}
                placeholder="0"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
              />
            </div>
          )}
          <button
            type="submit"
            className="w-full py-3 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white font-bold rounded-xl"
          >
            Agregar al Despacho
          </button>
        </form>
      </Modal>

      <ReceiptModal
        isOpen={!!receiptOrder}
        onClose={() => setReceiptOrder(null)}
        order={receiptOrder}
        config={config}
        showToast={showToast}
      />

      <DuplicateClientAlertModal
        isOpen={!!duplicateClientPrompt}
        onClose={() => setDuplicateClientPrompt(null)}
        candidate={duplicateClientPrompt?.payload}
        matches={duplicateClientPrompt?.matches || []}
        onSelectExisting={handleSelectExistingMatchedClient}
        onConfirmCreateNew={() => {
          if (duplicateClientPrompt?.payload) {
            persistManualClient(duplicateClientPrompt.payload);
          }
        }}
        busy={savingManualClient}
        existingActionLabel="Sí, usar este cliente"
      />

      <BulkDispatchImportModal
        isOpen={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        products={products}
        clients={clients}
        staff={staff}
        orders={orders}
        config={config}
        activeOperator={activeOperator}
        showToast={showToast}
      />
    </div>
  );
}
