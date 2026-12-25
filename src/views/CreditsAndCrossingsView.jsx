import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Receipt,
  Search,
  Sparkles,
  Wallet,
  X
} from 'lucide-react';
import { doc, runTransaction } from 'firebase/firestore';
import AccountStatementModal from '../components/AccountStatementModal';
import ClientAutocomplete from '../components/ClientAutocomplete';
import PaymentProofModal from '../components/PaymentProofModal';
import ReceiptModal from '../components/ReceiptModal';
import SupplierSalesReportSection from '../components/SupplierSalesReportSection';
import { Modal, StatusBadge } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import {
  CREDIT_ABONO_PAYMENT_METHODS,
  allocateClientPaymentWithCreditPriority,
  buildClientCreditStatement,
  buildSupplierSalesReport,
  calcularRepartoFinanciero,
  compareClientsByNameDesc,
  compareProductsBySkuAsc,
  computeStockReplenishment,
  formatCOP,
  formatDateTime,
  formatFirestoreError,
  formatQuantity,
  isDigitalPaymentMethod,
  nextConsecutivo,
  parseQuantityInput,
  roundQuantity
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';
import { compressPaymentProofImage } from '../utils/imageProof';

export default function CreditsAndCrossingsView({
  clients,
  suppliers,
  products,
  orders = [],
  movements = [],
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
  const [abonoProofDataUrl, setAbonoProofDataUrl] = useState('');
  const [compressingAbonoProof, setCompressingAbonoProof] = useState(false);

  const [buySupplierId, setBuySupplierId] = useState('');
  const [buyProductId, setBuyProductId] = useState('');
  const [buyQty, setBuyQty] = useState('1');
  const [buyTipo, setBuyTipo] = useState('Crédito');
  const [buyTotalValor, setBuyTotalValor] = useState('');

  const [crossSupplierId, setCrossSupplierId] = useState('');
  const [crossClientId, setCrossClientId] = useState('');
  const [crossMonto, setCrossMonto] = useState('');
  const [crossNota, setCrossNota] = useState('');

  const [saving, setSaving] = useState(false);
  const [detailClientId, setDetailClientId] = useState(null);
  const [statementClientId, setStatementClientId] = useState(null);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [proofViewerRecord, setProofViewerRecord] = useState(null);
  const [showCoveredHistory, setShowCoveredHistory] = useState(false);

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
      .sort((a, b) => {
        const diff = (Number(b.saldoCxC) || 0) - (Number(a.saldoCxC) || 0);
        if (diff !== 0) return diff;
        return compareClientsByNameDesc(a, b);
      });
  }, [clients, cxcSearch, onlyDebtors]);

  const statementsByClientId = useMemo(() => {
    const map = new Map();
    for (const c of clients) {
      map.set(c.id, buildClientCreditStatement({ client: c, orders, movements }));
    }
    return map;
  }, [clients, orders, movements]);

  const detailClient = useMemo(
    () => (detailClientId ? clients.find((c) => c.id === detailClientId) || null : null),
    [clients, detailClientId]
  );

  const detailStatement = useMemo(
    () => (detailClient ? statementsByClientId.get(detailClient.id) || null : null),
    [detailClient, statementsByClientId]
  );

  const statementClient = useMemo(
    () => (statementClientId ? clients.find((c) => c.id === statementClientId) || null : null),
    [clients, statementClientId]
  );

  const statementData = useMemo(
    () => (statementClient ? statementsByClientId.get(statementClient.id) || null : null),
    [statementClient, statementsByClientId]
  );

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => (Number(b.saldoCxP) || 0) - (Number(a.saldoCxP) || 0)),
    [suppliers]
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.activo !== false).sort(compareProductsBySkuAsc),
    [products]
  );

  const selectedBuyProduct = useMemo(
    () => products.find((p) => p.id === buyProductId) || null,
    [products, buyProductId]
  );

  useEffect(() => {
    const qty = parseQuantityInput(buyQty);
    if (!selectedBuyProduct || !Number.isFinite(qty) || qty <= 0) {
      setBuyTotalValor('');
      return;
    }
    const autoTotal = Math.round((Number(selectedBuyProduct.costo) || 0) * qty);
    setBuyTotalValor(autoTotal > 0 ? String(autoTotal) : '');
  }, [selectedBuyProduct, buyQty]);

  const supplierReportSummary = useMemo(
    () =>
      buildSupplierSalesReport({
        suppliers,
        products,
        orders,
        movements,
        periodFilter: 'ALL'
      }),
    [suppliers, products, orders, movements]
  );

  const activeCreditPurchasesBySupplier = useMemo(() => {
    const map = new Map();
    for (const purchase of supplierReportSummary.activeCreditPurchases) {
      const list = map.get(purchase.proveedorId) || [];
      list.push(purchase);
      map.set(purchase.proveedorId, list);
    }
    return map;
  }, [supplierReportSummary]);

  const supplierAbonosById = useMemo(() => {
    const map = new Map();
    for (const m of movements) {
      if (m.tipo !== 'ABONO_PROVEEDOR') continue;
      const supId = m.proveedorId || m.referenciaProveedorId;
      if (!supId) continue;
      const list = map.get(supId) || [];
      list.push(m);
      map.set(supId, list);
    }
    return map;
  }, [movements]);

  const openClientDetail = (client) => {
    setShowCoveredHistory(false);
    setDetailClientId(client.id);
  };

  const openAbonoModal = (type, entity) => {
    setAbonoMonto('');
    setAbonoMedio('Efectivo');
    setAbonoProofDataUrl('');
    setAbonoModal({ type, entity });
  };

  const handleAbonoProofFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setCompressingAbonoProof(true);
    try {
      const { dataUrl } = await compressPaymentProofImage(file);
      setAbonoProofDataUrl(dataUrl);
      showToast('Soporte de pago adjuntado');
    } catch (err) {
      showToast(err?.message || 'No se pudo procesar la imagen del soporte', 'warning');
    } finally {
      setCompressingAbonoProof(false);
    }
  };

  const handleApplySaldoAFavorToCxC = async (client) => {
    if (!client) return;
    const estFavor = Math.max(0, Math.round(Number(client.saldoAFavor) || 0));
    const estCxC = Math.max(0, Math.round(Number(client.saldoCxC) || 0));
    if (estFavor <= 0 || estCxC <= 0) {
      return showToast('Este cliente no tiene saldo a favor y crédito pendiente al tiempo', 'warning');
    }

    const clientRef = getDocRef('clients', client.id);
    const movementRef = doc(getColRef('movements'));
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let appliedAmount = 0;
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

        tx.update(clientRef, {
          saldoCxC: liveCxC - appliedAmount,
          saldoAFavor: liveFavor - appliedAmount,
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
          descripcion: `Abono automático a crédito desde Saldo a Favor de ${current.nombre}`,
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
          referenciaId: client.id
        });
      });

      logSystemActivity({
        operator: activeOperator,
        accion: 'SALDO_A_FAVOR_APLICADO_CXC',
        categoria: 'CARTERA',
        descripcion: `Saldo a favor de ${client.nombre} aplicado a crédito CxC por ${formatCOP(appliedAmount)}`,
        referenciaId: client.id,
        config,
        fecha: nowIso
      });
      showToast(`Se abonaron ${formatCOP(appliedAmount)} desde saldo a favor a la deuda CxC`);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error aplicando saldo a favor a CxC'), 'error');
    } finally {
      setSaving(false);
    }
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
    const requiresProof = isDigitalPaymentMethod(abonoMedio);
    if (requiresProof && !abonoProofDataUrl) {
      return showToast(
        `Debes adjuntar el soporte de pago para abonos por ${abonoMedio}`,
        'warning'
      );
    }

    const entityRef = getDocRef(isClient ? 'clients' : 'suppliers', entity.id);
    const movementRef = doc(getColRef('movements'));
    const favorCrossMovRef = isClient ? doc(getColRef('movements')) : null;
    const surplusFavorMovRef = isClient ? doc(getColRef('movements')) : null;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let clientAllocSummary = null;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(entityRef);
        if (!snap.exists()) throw new Error('El registro ya no existe');
        const current = snap.data();
        const hasProof = Boolean(abonoProofDataUrl);

        if (isClient) {
          const liveCxC = Math.max(0, Math.round(Number(current.saldoCxC) || 0));
          const liveFavor = Math.max(0, Math.round(Number(current.saldoAFavor) || 0));
          const alloc = allocateClientPaymentWithCreditPriority({
            paymentAmount: val,
            currentCxC: liveCxC,
            currentSaldoAFavor: liveFavor,
            applyExistingFavorFirst: true
          });
          clientAllocSummary = alloc;

          const primaryMovId =
            alloc.paymentAppliedToCxC > 0
              ? movementRef.id
              : alloc.surplusToFavor > 0
                ? surplusFavorMovRef.id
                : favorCrossMovRef.id;

          tx.update(entityRef, {
            saldoCxC: alloc.nextCxC,
            saldoAFavor: alloc.nextSaldoAFavor,
            ultimoAbonoMovimientoId: primaryMovId
          });

          if (alloc.existingFavorAppliedToCxC > 0 && favorCrossMovRef) {
            const favorSplit = calcularRepartoFinanciero(
              alloc.existingFavorAppliedToCxC,
              Math.round(alloc.existingFavorAppliedToCxC * 0.7),
              config.porcentajeOperativo
            );
            tx.set(favorCrossMovRef, {
              consecutivo: nextConsecutivo('MOV'),
              tipo: 'ABONO_CLIENTE',
              descripcion: `Abono automático a crédito desde Saldo a Favor de ${current.nombre}`,
              monto: alloc.existingFavorAppliedToCxC,
              costoReposicion: favorSplit.costoReposicion,
              montoOperativo: favorSplit.montoOperativo,
              montoUtilidad: favorSplit.montoUtilidad,
              medioPago: 'Saldo a Favor',
              deltaEfectivo: 0,
              deltaTransferencia: 0,
              deltaDatafono: 0,
              usuario: activeOperator.nombre,
              rol: activeOperator.rol,
              fecha: nowIso,
              referenciaId: entity.id
            });
          }

          if (alloc.paymentAppliedToCxC > 0) {
            const split = calcularRepartoFinanciero(
              alloc.paymentAppliedToCxC,
              Math.round(alloc.paymentAppliedToCxC * 0.7),
              config.porcentajeOperativo
            );
            const deltaEfectivo = abonoMedio === 'Efectivo' ? alloc.paymentAppliedToCxC : 0;
            const deltaDatafono = abonoMedio === 'Datáfono' ? alloc.paymentAppliedToCxC : 0;
            const deltaTransferencia =
              abonoMedio !== 'Efectivo' && abonoMedio !== 'Datáfono'
                ? alloc.paymentAppliedToCxC
                : 0;
            tx.set(movementRef, {
              consecutivo: nextConsecutivo('MOV'),
              tipo: 'ABONO_CLIENTE',
              descripcion: `Abono a crédito de ${current.nombre}`,
              monto: alloc.paymentAppliedToCxC,
              costoReposicion: split.costoReposicion,
              montoOperativo: split.montoOperativo,
              montoUtilidad: split.montoUtilidad,
              medioPago: abonoMedio,
              deltaEfectivo,
              deltaTransferencia,
              deltaDatafono,
              tieneSoportePago: hasProof,
              soportePagoId: hasProof ? primaryMovId : null,
              usuario: activeOperator.nombre,
              rol: activeOperator.rol,
              fecha: nowIso,
              referenciaId: entity.id
            });
          }

          if (alloc.surplusToFavor > 0 && surplusFavorMovRef) {
            const deltaEfectivo = abonoMedio === 'Efectivo' ? alloc.surplusToFavor : 0;
            const deltaDatafono = abonoMedio === 'Datáfono' ? alloc.surplusToFavor : 0;
            const deltaTransferencia =
              abonoMedio !== 'Efectivo' && abonoMedio !== 'Datáfono' ? alloc.surplusToFavor : 0;
            tx.set(surplusFavorMovRef, {
              consecutivo: nextConsecutivo('MOV'),
              tipo: 'SALDO_A_FAVOR',
              descripcion: `Excedente de abono dejado como saldo a favor de ${current.nombre} (créditos al día)`,
              monto: alloc.surplusToFavor,
              costoReposicion: 0,
              montoOperativo: 0,
              montoUtilidad: 0,
              medioPago: abonoMedio,
              deltaEfectivo,
              deltaTransferencia,
              deltaDatafono,
              tieneSoportePago: hasProof,
              soportePagoId: hasProof ? primaryMovId : null,
              usuario: activeOperator.nombre,
              rol: activeOperator.rol,
              fecha: nowIso,
              referenciaId: entity.id,
              clienteId: entity.id
            });
          }

          if (hasProof) {
            tx.set(getDocRef('paymentProofs', primaryMovId), {
              orderId: primaryMovId,
              dataUrl: abonoProofDataUrl,
              mimeType: 'image/jpeg',
              subidoPor: activeOperator.nombre,
              subidoPorId: activeOperator.id,
              rol: activeOperator.rol,
              fecha: nowIso
            });
          }
        } else {
          const debt = Number(current.saldoCxP) || 0;
          if (val > debt) throw new Error('El abono supera el saldo pendiente actual');

          tx.update(entityRef, { saldoCxP: debt - val });
          tx.set(movementRef, {
            consecutivo: nextConsecutivo('MOV'),
            tipo: 'ABONO_PROVEEDOR',
            descripcion: `Abono a deuda con proveedor ${current.nombre}`,
            monto: val,
            costoReposicion: -val,
            montoOperativo: 0,
            montoUtilidad: 0,
            medioPago: abonoMedio,
            tieneSoportePago: hasProof,
            soportePagoId: hasProof ? movementRef.id : null,
            usuario: activeOperator.nombre,
            rol: activeOperator.rol,
            fecha: nowIso,
            referenciaProveedorId: entity.id,
            proveedorId: entity.id
          });

          if (hasProof) {
            tx.set(getDocRef('paymentProofs', movementRef.id), {
              orderId: movementRef.id,
              dataUrl: abonoProofDataUrl,
              mimeType: 'image/jpeg',
              subidoPor: activeOperator.nombre,
              subidoPorId: activeOperator.id,
              rol: activeOperator.rol,
              fecha: nowIso
            });
          }
        }
      });

      const summaryNote =
        isClient && clientAllocSummary
          ? [
              clientAllocSummary.existingFavorAppliedToCxC > 0
                ? `Saldo a favor cruzado a crédito: ${formatCOP(clientAllocSummary.existingFavorAppliedToCxC)}`
                : null,
              clientAllocSummary.paymentAppliedToCxC > 0
                ? `Abono a crédito: ${formatCOP(clientAllocSummary.paymentAppliedToCxC)}`
                : null,
              clientAllocSummary.surplusToFavor > 0
                ? `Excedente a Saldo a Favor: ${formatCOP(clientAllocSummary.surplusToFavor)}`
                : null
            ]
              .filter(Boolean)
              .join(' · ')
          : '';

      logSystemActivity({
        operator: activeOperator,
        accion: 'ABONO_REGISTRADO',
        categoria: 'CARTERA',
        descripcion: `Abono a ${isClient ? 'cliente (CxC)' : 'proveedor (CxP)'} ${entity.nombre}: ${formatCOP(val)} (${abonoMedio})${summaryNote ? ` · ${summaryNote}` : ''}${abonoProofDataUrl ? ' · Con soporte' : ''}`,
        referenciaId: entity.id,
        config,
        fecha: nowIso
      });
      setAbonoModal(null);
      setAbonoMonto('');
      setAbonoProofDataUrl('');
      showToast(summaryNote || 'Abono registrado correctamente');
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
    const qty = parseQuantityInput(buyQty);
    const sup = suppliers.find((s) => s.id === buySupplierId);
    const prod = products.find((p) => p.id === buyProductId);
    if (!Number.isFinite(qty) || qty <= 0) {
      return showToast('La cantidad debe ser un número mayor que cero (acepta decimales)', 'warning');
    }
    if (!sup || !prod) return showToast('Selecciona proveedor y producto', 'warning');

    const manualTotal = Math.round(Number(buyTotalValor) || 0);
    const fallbackTotal = Math.round((Number(prod.costo) || 0) * qty);
    const resolvedTotal = manualTotal > 0 ? manualTotal : fallbackTotal;
    if (resolvedTotal <= 0) {
      return showToast(
        'Ingresa un valor total de compra mayor a cero (o configura el costo del producto)',
        'warning'
      );
    }

    const supplierRef = getDocRef('suppliers', sup.id);
    const productRef = getDocRef('products', prod.id);
    const movementRef = doc(getColRef('movements'));

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let purchasePendingCovered = 0;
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

        const total =
          manualTotal > 0
            ? manualTotal
            : Math.round((Number(currentProduct.costo) || 0) * qty);
        if (total <= 0) {
          throw new Error('El valor total de la compra debe ser mayor a cero');
        }
        const unitCost = qty > 0 ? Math.round(total / qty) : Math.round(Number(currentProduct.costo) || 0);

        const liveStock = roundQuantity(Number(currentProduct.stock) || 0);
        const livePending = roundQuantity(Number(currentProduct.unidadesPendientesIngreso) || 0);
        const rep = computeStockReplenishment({
          liveStock,
          livePending,
          addedQty: qty,
          coverPendingFirst: true
        });
        purchasePendingCovered = rep.pendingCovered;

        const productPatch = { stock: rep.nextStock };
        if (livePending > 0) {
          productPatch.unidadesPendientesIngreso = rep.nextPending;
        }
        tx.update(productRef, productPatch);
        if (buyTipo === 'Crédito') {
          tx.update(supplierRef, { saldoCxP: (Number(currentSupplier.saldoCxP) || 0) + total });
        }
        tx.set(movementRef, {
          consecutivo: nextConsecutivo('MOV'),
          tipo: buyTipo === 'Contado' ? 'COMPRA_PROVEEDOR' : 'COMPRA_CREDITO',
          descripcion: `Entrada ${formatQuantity(qty)}x ${currentProduct.nombre} de ${currentSupplier.nombre} (${buyTipo}) · Total ${formatCOP(total)}${rep.pendingCovered > 0 ? ` · Cubre ${formatQuantity(rep.pendingCovered)} u. pendientes de ingresar` : ''}`,
          monto: buyTipo === 'Contado' ? total : 0,
          costoReposicion: buyTipo === 'Contado' ? -total : 0,
          montoOperativo: 0,
          montoUtilidad: 0,
          medioPago: buyTipo === 'Contado' ? 'Efectivo' : 'Crédito',
          usuario: activeOperator.nombre,
          rol: activeOperator.rol,
          fecha: nowIso,
          referenciaId: productRef.id,
          productoId: productRef.id,
          productoNombre: currentProduct.nombre,
          proveedorId: supplierRef.id,
          proveedorNombre: currentSupplier.nombre,
          cantidad: qty,
          unidadesPendientesCubiertas: rep.pendingCovered,
          costoUnitarioCompra: unitCost,
          valorTotalCompra: total,
          saldoPendienteCompra: buyTipo === 'Crédito' ? total : 0,
          montoAbonadoCompra: 0,
          montoAbonadoDesdeVentas: 0
        });
      });
      logSystemActivity({
        operator: activeOperator,
        accion: 'COMPRA_PROVEEDOR',
        categoria: 'CARTERA',
        descripcion: `Compra a ${sup.nombre}: ${formatQuantity(qty)}x ${prod.nombre} (${buyTipo}) por ${formatCOP(resolvedTotal)}${purchasePendingCovered > 0 ? ` (cubrió ${formatQuantity(purchasePendingCovered)} u. pendientes de ingresar)` : ''}`,
        referenciaId: productRef.id,
        config,
        fecha: nowIso
      });
      setBuyQty('1');
      setBuyTotalValor('');
      showToast(
        `${buyTipo === 'Crédito'
          ? `Compra a crédito registrada (${formatCOP(resolvedTotal)} cargados a CxP)`
          : `Compra de contado registrada (${formatCOP(resolvedTotal)})`}${purchasePendingCovered > 0 ? ` · Se saldaron ${formatQuantity(purchasePendingCovered)} u. pendientes de ingresar` : ''}`
      );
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

  const modalLiveEntity = abonoModal
    ? abonoModal.type === 'client'
      ? clients.find((c) => c.id === abonoModal.entity?.id) || abonoModal.entity
      : suppliers.find((s) => s.id === abonoModal.entity?.id) || abonoModal.entity
    : null;

  const modalCurrentDebt =
    abonoModal?.type === 'client'
      ? Math.max(0, Math.round(Number(modalLiveEntity?.saldoCxC) || 0))
      : Math.max(0, Math.round(Number(modalLiveEntity?.saldoCxP) || 0));

  const modalCurrentFavor =
    abonoModal?.type === 'client'
      ? Math.max(0, Math.round(Number(modalLiveEntity?.saldoAFavor) || 0))
      : 0;

  const modalClientPreview =
    abonoModal?.type === 'client'
      ? allocateClientPaymentWithCreditPriority({
          paymentAmount: Math.max(0, Math.round(Number(abonoMonto) || 0)),
          currentCxC: modalCurrentDebt,
          currentSaldoAFavor: modalCurrentFavor,
          applyExistingFavorFirst: true
        })
      : null;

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
              {visibleClients.map((c) => {
                const st = statementsByClientId.get(c.id);
                const pendingCount = st?.contributingOrders?.length || 0;
                const totalCreditCount = st?.allCreditOrders?.length || 0;
                const hasDebt = (Number(c.saldoCxC) || 0) > 0;

                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openClientDetail(c)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openClientDetail(c);
                      }
                    }}
                    className="group bg-[#0f1229] hover:bg-[#141838] p-4 rounded-2xl border border-purple-500/20 hover:border-purple-400/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition text-left focus:outline-none focus:ring-2 focus:ring-purple-500/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-bold text-white truncate group-hover:text-purple-200 transition">
                          {c.nombre}
                        </h4>
                        <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-orange-400 shrink-0 transition" />
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        Cupo: {formatCOP(c.limiteCredito)} {c.telefono ? `· ${c.telefono}` : ''}
                      </p>
                      <p className="text-lg font-black text-purple-300 mt-1">
                        Debe: {formatCOP(c.saldoCxC || 0)}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {pendingCount > 0
                          ? `${pendingCount} ${pendingCount === 1 ? 'entrega pendiente' : 'entregas pendientes'} · Clic para ver detalle`
                          : totalCreditCount > 0
                            ? `${totalCreditCount} ${totalCreditCount === 1 ? 'entrega a crédito histórica' : 'entregas a crédito históricas'} · Ver historial`
                            : 'Sin entregas a crédito · Ver detalle'}
                      </p>
                      {Number(c.saldoAFavor) > 0 && (
                        <p className="text-xs font-bold text-emerald-400 mt-0.5">
                          Saldo a favor: {formatCOP(c.saldoAFavor)}
                        </p>
                      )}
                    </div>
                    <div
                      className="flex sm:flex-col items-stretch sm:items-end gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openAbonoModal('client', c)}
                        disabled={!hasDebt}
                        className="flex-1 sm:flex-none px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-xl transition"
                      >
                        Registrar Abono
                      </button>
                      {hasDebt && Number(c.saldoAFavor) > 0 && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleApplySaldoAFavorToCxC(c)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold rounded-xl transition disabled:opacity-50"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Aplicar Favor a CxC
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStatementClientId(c.id)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#161a38] hover:bg-purple-600/25 border border-purple-500/35 text-purple-200 text-[11px] font-bold rounded-xl transition"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-orange-400" /> Estado de Cuenta
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'cxp' && isAdmin && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleRegisterPurchase}
              className="lg:col-span-5 bg-[#0f1229] p-5 rounded-2xl border border-purple-500/20 space-y-3 h-fit"
            >
              <div>
                <h3 className="font-bold text-white">Registrar Entrada de Mercancía</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Guarda el valor total de la compra y, si es a crédito, deja el saldo asociado al producto para abonar desde el informe de ventas.
                </p>
              </div>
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
                <div>
                  <label className="text-[11px] text-slate-400 font-semibold block mb-1">
                    Cantidad
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={buyQty}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || /^\d*[.,]?\d*$/.test(val)) {
                        setBuyQty(val);
                      }
                    }}
                    placeholder="Ej: 10, 2.5"
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 font-semibold block mb-1">
                    Modalidad
                  </label>
                  <select
                    value={buyTipo}
                    onChange={(e) => setBuyTipo(e.target.value)}
                    className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
                  >
                    <option value="Crédito">A Crédito (CxP)</option>
                    <option value="Contado">De Contado</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 font-semibold block mb-1">
                  Valor total de la compra ($)
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={buyTotalValor}
                  onChange={(e) => setBuyTotalValor(e.target.value)}
                  placeholder="Calculado automáticamente (costo × cantidad)"
                  className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white font-semibold"
                />
                {selectedBuyProduct && (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Costo catálogo: {formatCOP(selectedBuyProduct.costo)} ·{' '}
                    {buyTipo === 'Crédito'
                      ? 'Este valor quedará registrado como saldo de crédito con el proveedor.'
                      : 'Se descontará de contado del Fondo de Reposición.'}
                  </p>
                )}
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
                sortedSuppliers.map((s) => {
                  const creditPurchases = activeCreditPurchasesBySupplier.get(s.id) || [];
                  const recentAbonos = (supplierAbonosById.get(s.id) || []).slice(0, 3);
                  return (
                    <div
                      key={s.id}
                      className="bg-[#0f1229] p-4 rounded-2xl border border-purple-500/20 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="font-bold text-white truncate">{s.nombre}</h4>
                          <p className="text-xs text-slate-400 truncate">
                            Contacto: {s.contacto || '-'} · {s.telefono || '-'}
                          </p>
                          <p className="text-lg font-black text-rose-400 mt-1 tabular-nums">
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

                      {creditPurchases.length > 0 && (
                        <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-2.5 space-y-1.5">
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-purple-300">
                            Compras a crédito con saldo ({creditPurchases.length})
                          </p>
                          {creditPurchases.map((p) => (
                            <div
                              key={p.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-purple-500/10 pt-1.5 first:border-0 first:pt-0"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-white">
                                  {formatQuantity(p.cantidad)}x {p.productoNombre}
                                </span>
                                <span className="text-slate-400 ml-1.5">
                                  · Compra: {formatCOP(p.valorTotalCompra)}
                                </span>
                              </div>
                              <span className="font-bold text-rose-300 tabular-nums shrink-0">
                                Saldo: {formatCOP(p.saldoEfectivoPendiente)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {recentAbonos.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Últimos abonos al proveedor
                          </p>
                          {recentAbonos.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between gap-2 text-[11px] text-slate-300"
                            >
                              <span className="truncate">
                                {formatDateTime(m.fecha)} · {m.medioPago || 'Efectivo'}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <strong className="text-emerald-300 tabular-nums">
                                  -{formatCOP(m.monto)}
                                </strong>
                                {m.tieneSoportePago && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setProofViewerRecord({
                                        id: m.soportePagoId || m.id,
                                        consecutivo: m.consecutivo || m.id,
                                        entityLabel: `Proveedor: ${s.nombre}`,
                                        medioPago: m.medioPago
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[10px] font-bold"
                                  >
                                    <ImageIcon className="w-3 h-3" /> Soporte
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <SupplierSalesReportSection
            suppliers={suppliers}
            products={products}
            orders={orders}
            movements={movements}
            config={config}
            activeOperator={activeOperator}
            showToast={showToast}
          />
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
              <ClientAutocomplete
                clients={clients}
                selectedClientId={crossClientId}
                onSelect={setCrossClientId}
                emptyLabel="Sin cliente seleccionado"
                placeholder="Buscar cliente por nombre o teléfono..."
                showBalances
                showSpecialBadge={false}
              />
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
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-sm text-slate-300">
              <span>
                Saldo actual:{' '}
                <strong className="text-orange-400">{formatCOP(modalCurrentDebt)}</strong>
              </span>
              {modalCurrentDebt > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const remainingToPay =
                      abonoModal?.type === 'client'
                        ? Math.max(0, modalCurrentDebt - modalCurrentFavor)
                        : modalCurrentDebt;
                    setAbonoMonto(String(Math.round(remainingToPay || modalCurrentDebt)));
                  }}
                  className="text-xs font-semibold text-purple-300 hover:text-orange-300 underline"
                >
                  {abonoModal?.type === 'client' && modalCurrentFavor > 0 && modalCurrentDebt > modalCurrentFavor
                    ? `Pagar saldo neto (${formatCOP(modalCurrentDebt - modalCurrentFavor)})`
                    : 'Pagar saldo total'}
                </button>
              )}
            </div>
            {abonoModal?.type === 'client' && modalCurrentFavor > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-500/15 border border-indigo-400/40 rounded-xl px-3 py-2 text-xs text-indigo-100">
                <span>
                  Saldo a favor disponible:{' '}
                  <strong className="text-emerald-300">{formatCOP(modalCurrentFavor)}</strong>{' '}
                  (se cruzará primero contra la deuda)
                </span>
                {modalCurrentDebt > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      await handleApplySaldoAFavorToCxC(modalLiveEntity);
                      if (modalCurrentFavor >= modalCurrentDebt) {
                        setAbonoModal(null);
                        setAbonoMonto('');
                        setAbonoProofDataUrl('');
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-[11px]"
                  >
                    Solo aplicar Saldo a Favor ({formatCOP(Math.min(modalCurrentDebt, modalCurrentFavor))})
                  </button>
                )}
              </div>
            )}
          </div>
          <input
            type="number"
            min="1"
            step="1"
            max={abonoModal?.type === 'supplier' ? modalCurrentDebt : undefined}
            value={abonoMonto}
            onChange={(e) => setAbonoMonto(e.target.value)}
            placeholder="Monto del abono ($)"
            className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
          {modalClientPreview && (modalCurrentFavor > 0 || (Number(abonoMonto) || 0) > 0) && (
            <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 text-xs space-y-1">
              <p className="font-bold text-slate-200">Aplicación prioritaria a créditos:</p>
              {modalClientPreview.existingFavorAppliedToCxC > 0 && (
                <div className="flex justify-between text-indigo-200">
                  <span>Cruce automático de saldo a favor a CxC</span>
                  <span className="font-bold tabular-nums">
                    -{formatCOP(modalClientPreview.existingFavorAppliedToCxC)}
                  </span>
                </div>
              )}
              {modalClientPreview.paymentAppliedToCxC > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span>Abono ingresado aplicado a CxC</span>
                  <span className="font-bold tabular-nums">
                    -{formatCOP(modalClientPreview.paymentAppliedToCxC)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-300 pt-1 border-t border-purple-500/20">
                <span>Crédito pendiente resultante (CxC)</span>
                <strong className={modalClientPreview.nextCxC === 0 ? 'text-emerald-300' : 'text-orange-300'}>
                  {formatCOP(modalClientPreview.nextCxC)}
                </strong>
              </div>
              {modalClientPreview.nextSaldoAFavor > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span>Saldo a favor resultante (créditos al día)</span>
                  <strong className="tabular-nums">{formatCOP(modalClientPreview.nextSaldoAFavor)}</strong>
                </div>
              )}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-400 block">
              Medio de pago del abono
            </label>
            <select
              value={abonoMedio}
              onChange={(e) => {
                const next = e.target.value;
                setAbonoMedio(next);
                if (!isDigitalPaymentMethod(next)) {
                  setAbonoProofDataUrl('');
                }
              }}
              className="w-full p-3 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              {CREDIT_ABONO_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </div>

          {isDigitalPaymentMethod(abonoMedio) && (
            <div className="bg-cyan-500/10 border border-cyan-500/35 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                  <Camera className="w-4 h-4" /> Soporte de pago obligatorio ({abonoMedio})
                </p>
                {abonoProofDataUrl && (
                  <button
                    type="button"
                    onClick={() => setAbonoProofDataUrl('')}
                    className="text-[11px] font-bold text-rose-300 hover:text-rose-200 inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> Quitar
                  </button>
                )}
              </div>

              {abonoProofDataUrl ? (
                <img
                  src={abonoProofDataUrl}
                  alt="Soporte de pago del abono"
                  className="w-full max-h-48 object-contain rounded-lg border border-cyan-500/30 bg-black/40"
                />
              ) : (
                <label className="flex flex-col items-center justify-center gap-1.5 border border-dashed border-cyan-400/50 hover:border-cyan-300 rounded-xl p-4 cursor-pointer bg-[#0f1229]/70 transition">
                  <Camera className="w-6 h-6 text-cyan-300" />
                  <span className="text-xs font-bold text-cyan-100">
                    {compressingAbonoProof
                      ? 'Comprimiendo soporte...'
                      : 'Adjuntar comprobante / pantallazo'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    JPG, PNG o WebP (se comprime automáticamente)
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAbonoProofFileChange}
                    disabled={compressingAbonoProof}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={
              saving ||
              compressingAbonoProof ||
              (isDigitalPaymentMethod(abonoMedio) && !abonoProofDataUrl)
            }
            onClick={handleAbono}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Registrando...' : 'Confirmar Abono'}
          </button>
        </div>
      </Modal>

      <Modal
        isOpen={!!detailClient && !!detailStatement}
        onClose={() => setDetailClientId(null)}
        title={`Detalle de Cartera (CxC) · ${detailClient?.nombre || ''}`}
        maxWidth="max-w-3xl"
      >
        {detailClient && detailStatement && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="bg-[#161a38] border border-purple-500/30 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Saldo CxC Actual
                </p>
                <p className="text-xl font-black text-purple-300 mt-0.5 tabular-nums">
                  {formatCOP(detailStatement.currentCxC)}
                </p>
                {detailClient.telefono && (
                  <p className="text-[11px] text-slate-400 mt-0.5">Tel: {detailClient.telefono}</p>
                )}
              </div>
              <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Entregas Sumando a CxC
                </p>
                <p className="text-xl font-black text-white mt-0.5 tabular-nums">
                  {detailStatement.contributingOrders.length}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {detailStatement.appliedPaymentsTotal > 0
                    ? `Abonos aplicados: ${formatCOP(detailStatement.appliedPaymentsTotal)}`
                    : 'Sin abonos globales aplicados'}
                </p>
              </div>
              <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Cupo Disponible
                </p>
                <p className="text-xl font-black text-emerald-300 mt-0.5 tabular-nums">
                  {formatCOP(detailStatement.cupoDisponible)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Cupo total: {formatCOP(detailStatement.limiteCredito)}
                  {detailStatement.saldoAFavor > 0 && (
                    <span className="text-emerald-300 font-semibold">
                      {' '}
                      · Favor: {formatCOP(detailStatement.saldoAFavor)}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                  Entregas facturadas a crédito que suman al saldo actual
                </h4>
                <span className="text-[11px] text-slate-400 font-semibold tabular-nums">
                  Total: {formatCOP(detailStatement.currentCxC)}
                </span>
              </div>

              {detailStatement.contributingOrders.length === 0 &&
              detailStatement.ajusteSaldoInicial === 0 ? (
                <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-5 text-center text-slate-400">
                  Este cliente no tiene entregas pendientes por cobrar en su cuenta.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                  {detailStatement.contributingOrders.map((entry) => {
                    const { order, creditoOriginal, abonoAplicado, saldoPendienteActual } = entry;
                    const orderPaid = Math.max(0, Math.round(Number(order.montoPagado) || 0));
                    return (
                      <div
                        key={order.id}
                        className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold text-purple-200 bg-purple-500/20 px-2 py-0.5 rounded-md">
                              {order.consecutivo || 'Entrega'}
                            </span>
                            <StatusBadge status={order.estado || 'Pendiente'} />
                            <span className="text-[11px] font-semibold text-slate-300 bg-[#0f1229] px-2 py-0.5 rounded-md border border-purple-500/20">
                              {order.medioPago || 'Crédito'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTime(order.fecha)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReceiptOrder(order)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0f1229] hover:bg-purple-600/25 border border-purple-500/30 text-[11px] font-bold text-purple-200 transition"
                            >
                              <FileText className="w-3 h-3" /> Comprobante
                            </button>
                          </div>
                        </div>

                        <div className="bg-[#0f1229] rounded-lg p-2 space-y-1 border border-purple-500/15">
                          {(order.items || []).map((it, idx) => (
                            <div key={idx} className="flex justify-between gap-2 text-slate-200">
                              <span className="truncate">
                                {it.cantidad}x {it.nombre}
                              </span>
                              <span className="font-semibold text-white shrink-0 tabular-nums">
                                {formatCOP(
                                  (Number(it.precioUnitario) || 0) * (Number(it.cantidad) || 0)
                                )}
                              </span>
                            </div>
                          ))}
                          {Number(order.domicilioCosto) > 0 && (
                            <div className="flex justify-between gap-2 text-slate-400 border-t border-purple-500/10 pt-1">
                              <span>Domicilio</span>
                              <span className="tabular-nums">
                                {formatCOP(order.domicilioCosto)}
                              </span>
                            </div>
                          )}
                          {Number(order.descuentoTarifa) + Number(order.descuentoUnico) > 0 && (
                            <div className="flex justify-between gap-2 text-emerald-300">
                              <span>Descuentos</span>
                              <span className="tabular-nums">
                                -
                                {formatCOP(
                                  (Number(order.descuentoTarifa) || 0) +
                                    (Number(order.descuentoUnico) || 0)
                                )}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-purple-500/15 text-[11px]">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300 tabular-nums">
                            <span>
                              Total pedido: <strong className="text-white">{formatCOP(order.total)}</strong>
                            </span>
                            {orderPaid > 0 && (
                              <span>
                                Pagado en pedido:{' '}
                                <strong className="text-emerald-300">{formatCOP(orderPaid)}</strong>
                              </span>
                            )}
                            {abonoAplicado > 0 && (
                              <span>
                                Crédito inicial {formatCOP(creditoOriginal)} · Abonado:{' '}
                                <strong className="text-cyan-300">
                                  -{formatCOP(abonoAplicado)}
                                </strong>
                              </span>
                            )}
                          </div>
                          <div className="text-right tabular-nums">
                            <span className="text-slate-400 mr-1.5">Suma a CxC:</span>
                            <strong className="text-sm font-black text-orange-300">
                              {formatCOP(saldoPendienteActual)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {detailStatement.ajusteSaldoInicial > 0 && (
                    <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-amber-200">
                          Saldo anterior / ajuste de cartera
                        </p>
                        <p className="text-[11px] text-amber-200/80">
                          Valor en CxC sin pedido asociado en el historial actual.
                        </p>
                      </div>
                      <span className="text-sm font-black text-amber-200 tabular-nums">
                        {formatCOP(detailStatement.ajusteSaldoInicial)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="bg-purple-600/20 border border-purple-400/40 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-extrabold uppercase tracking-wide text-purple-100">
                  Total CxC Conciliado
                </span>
                <span className="text-base font-black text-white tabular-nums">
                  {formatCOP(detailStatement.currentCxC)}
                </span>
              </div>
            </div>

            {detailStatement.accountPayments.length > 0 && (
              <div className="bg-[#161a38] border border-purple-500/20 rounded-xl p-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Últimos abonos y cruces aplicados ({detailStatement.accountPayments.length})
                </p>
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {detailStatement.accountPayments.slice(0, 6).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 text-[11px] text-slate-300 border-b border-purple-500/10 pb-1 last:border-0 last:pb-0"
                    >
                      <span className="truncate">
                        {formatDateTime(m.fecha)} ·{' '}
                        {m.tipo === 'CRUCE_PROVEEDOR'
                          ? 'Cruce de cuentas'
                          : `Abono (${m.medioPago || 'Efectivo'})`}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <strong className="text-emerald-300 tabular-nums">
                          -{formatCOP(m.monto)}
                        </strong>
                        {m.tieneSoportePago && (
                          <button
                            type="button"
                            onClick={() =>
                              setProofViewerRecord({
                                id: m.soportePagoId || m.id,
                                consecutivo: m.consecutivo || m.id,
                                entityLabel: `Cliente: ${detailClient.nombre}`,
                                medioPago: m.medioPago
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[10px] font-bold"
                          >
                            <ImageIcon className="w-3 h-3" /> Ver soporte
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailStatement.coveredOrders.length > 0 && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowCoveredHistory((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400 hover:text-purple-200 transition"
                >
                  {showCoveredHistory ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {showCoveredHistory ? 'Ocultar' : 'Ver'} {detailStatement.coveredOrders.length}{' '}
                  {detailStatement.coveredOrders.length === 1
                    ? 'entrega a crédito ya cubierta por abonos'
                    : 'entregas a crédito ya cubiertas por abonos'}
                </button>
                {showCoveredHistory && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {detailStatement.coveredOrders.map(({ order, creditoOriginal }) => (
                      <div
                        key={order.id}
                        className="bg-[#0f1229] border border-emerald-500/20 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-emerald-300">
                            {order.consecutivo}
                          </span>{' '}
                          <span className="text-slate-400">· {formatDateTime(order.fecha)}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-slate-300 tabular-nums">
                            Crédito: {formatCOP(creditoOriginal)} (Cubierto)
                          </span>
                          <button
                            type="button"
                            onClick={() => setReceiptOrder(order)}
                            className="text-purple-300 hover:text-white underline font-semibold"
                          >
                            Comprobante
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailStatement.currentCxC > 0 && detailStatement.saldoAFavor > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleApplySaldoAFavorToCxC(detailClient)}
                className="w-full py-2.5 px-4 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" /> Aplicar Saldo a Favor (
                {formatCOP(Math.min(detailStatement.currentCxC, detailStatement.saldoAFavor))}) a
                Crédito CxC
              </button>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-purple-500/20">
              <button
                type="button"
                onClick={() => setStatementClientId(detailClient.id)}
                className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg transition"
              >
                <Receipt className="w-4 h-4" /> Generar Estado de Cuenta
              </button>
              <button
                type="button"
                disabled={detailStatement.currentCxC <= 0}
                onClick={() => {
                  const target = detailClient;
                  setDetailClientId(null);
                  openAbonoModal('client', target);
                }}
                className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition"
              >
                <Wallet className="w-4 h-4" /> Registrar Abono
              </button>
            </div>
          </div>
        )}
      </Modal>

      <AccountStatementModal
        client={statementClient}
        statement={statementData}
        config={config}
        isOpen={!!statementClient && !!statementData}
        onClose={() => setStatementClientId(null)}
        showToast={showToast}
      />

      <ReceiptModal
        order={receiptOrder}
        config={config}
        isOpen={!!receiptOrder}
        onClose={() => setReceiptOrder(null)}
        showToast={showToast}
      />

      <PaymentProofModal
        isOpen={!!proofViewerRecord}
        onClose={() => setProofViewerRecord(null)}
        order={proofViewerRecord}
        showToast={showToast}
      />
    </div>
  );
}
