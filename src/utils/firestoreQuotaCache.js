import {
  addDoc as rawAddDoc,
  arrayRemove,
  arrayUnion,
  deleteDoc as rawDeleteDoc,
  deleteField,
  doc as rawDoc,
  increment,
  runTransaction as rawRunTransaction,
  serverTimestamp,
  setDoc as rawSetDoc,
  updateDoc as rawUpdateDoc,
  writeBatch as rawWriteBatch
} from 'firebase/firestore';

export const QUOTA_BACKUP_DB_NAME = 'ferco_farma_quota_backup_v1';
export const QUOTA_BACKUP_STORE_NAME = 'pendingWrites';
export const QUOTA_BACKUP_LS_KEY = 'ferco_farma_quota_backup_ls_v1';

const EXCLUDED_COLLECTIONS = new Set(['courierLocations', 'activityLogs']);

const COLLECTION_LABELS = {
  orders: 'Pedidos / Entregas',
  movements: 'Movimientos Caja',
  products: 'Inventario',
  clients: 'Clientes',
  suppliers: 'Proveedores',
  shifts: 'Turnos',
  settlements: 'Liquidaciones',
  schedules: 'Horarios',
  quickNotes: 'Notas Rápidas',
  staff: 'Personal',
  config: 'Configuración'
};

let currentOperatorMeta = {
  id: '',
  nombre: 'Operador',
  rol: ''
};

let memoryStore = [];
let entrySequence = 0;
const listeners = new Set();

export const setBackupCacheOperator = (operator) => {
  if (!operator) {
    currentOperatorMeta = { id: '', nombre: 'Operador', rol: '' };
    return;
  }
  currentOperatorMeta = {
    id: String(operator.id || operator.uid || ''),
    nombre: String(operator.nombre || 'Operador').slice(0, 120),
    rol: String(operator.rol || '')
  };
};

export const isFirestoreQuotaError = (err) => {
  if (!err) return false;
  const code = typeof err.code === 'string' ? err.code.toLowerCase() : '';
  if (code === 'resource-exhausted' || code === 'firestore/resource-exhausted') {
    return true;
  }
  const msg = typeof err.message === 'string' ? err.message : String(err || '');
  return /quota\s*exceeded|resource[\s_-]*exhausted/i.test(msg);
};

export const getCollectionFromPath = (docPath = '') => {
  const parts = String(docPath || '')
    .split('/')
    .filter(Boolean);
  return parts[0] || '';
};

export const getCollectionLabel = (colName = '') => COLLECTION_LABELS[colName] || colName || 'Datos';

export const shouldSkipBackupForOps = (ops = []) => {
  if (!Array.isArray(ops) || ops.length === 0) return true;
  return ops.every((op) => EXCLUDED_COLLECTIONS.has(getCollectionFromPath(op?.path)));
};

export const filterBackupableOps = (ops = []) => {
  if (!Array.isArray(ops)) return [];
  return ops.filter((op) => op && op.path && !EXCLUDED_COLLECTIONS.has(getCollectionFromPath(op.path)));
};

export const serializeFirestoreValue = (value) => {
  if (value === null || value === undefined) return null;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return value;
  if (type === 'number') return Number.isFinite(value) ? value : 0;

  if (value instanceof Date) {
    return { __fercoDate: value.toISOString() };
  }

  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : serializeFirestoreValue(item)));
  }

  if (type === 'object') {
    // Firestore FieldValue sentinels (v10/v11 modular SDK)
    if (typeof value._methodName === 'string') {
      const method = value._methodName;
      if (method === 'increment') {
        return {
          __fercoFieldValue: 'increment',
          operand: Number(value._operand) || 0
        };
      }
      if (method === 'serverTimestamp') {
        return { __fercoFieldValue: 'serverTimestamp' };
      }
      if (method === 'deleteField') {
        return { __fercoFieldValue: 'deleteField' };
      }
      if (method === 'arrayUnion') {
        return {
          __fercoFieldValue: 'arrayUnion',
          elements: Array.isArray(value._elements)
            ? value._elements.map((el) => serializeFirestoreValue(el))
            : []
        };
      }
      if (method === 'arrayRemove') {
        return {
          __fercoFieldValue: 'arrayRemove',
          elements: Array.isArray(value._elements)
            ? value._elements.map((el) => serializeFirestoreValue(el))
            : []
        };
      }
    }

    // Firestore Timestamp-like object
    if (typeof value.toDate === 'function' && typeof value.seconds === 'number') {
      try {
        return { __fercoDate: value.toDate().toISOString() };
      } catch {
        return null;
      }
    }

    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }

  return String(value);
};

export const hydrateFirestoreValue = (value) => {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => hydrateFirestoreValue(item));
  }
  if (typeof value !== 'object') return value;

  if (typeof value.__fercoFieldValue === 'string') {
    const kind = value.__fercoFieldValue;
    if (kind === 'increment') {
      return increment(Number(value.operand) || 0);
    }
    if (kind === 'serverTimestamp') {
      return serverTimestamp();
    }
    if (kind === 'deleteField') {
      return deleteField();
    }
    if (kind === 'arrayUnion') {
      const elements = Array.isArray(value.elements)
        ? value.elements.map((el) => hydrateFirestoreValue(el))
        : [];
      return arrayUnion(...elements);
    }
    if (kind === 'arrayRemove') {
      const elements = Array.isArray(value.elements)
        ? value.elements.map((el) => hydrateFirestoreValue(el))
        : [];
      return arrayRemove(...elements);
    }
  }

  if (typeof value.__fercoDate === 'string') {
    const parsed = new Date(value.__fercoDate);
    return Number.isNaN(parsed.getTime()) ? value.__fercoDate : parsed;
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = hydrateFirestoreValue(v);
  }
  return out;
};

const formatSimpleCop = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '';
  return `$${Math.round(num).toLocaleString('es-CO')}`;
};

export const buildBackupEntrySummary = (ops = []) => {
  if (!Array.isArray(ops) || ops.length === 0) return 'Operación sin detalle';

  const orderOp = ops.find((op) => getCollectionFromPath(op.path) === 'orders');
  if (orderOp) {
    const d = orderOp.data || {};
    const consecutivo = d.consecutivo ? ` ${d.consecutivo}` : '';
    const cliente = d.clienteNombre ? ` · ${d.clienteNombre}` : '';
    const estado = d.estado ? ` (${d.estado})` : '';
    const actionLabel =
      orderOp.type === 'delete'
        ? 'Eliminación de pedido'
        : orderOp.type === 'update'
          ? 'Actualización de pedido'
          : 'Registro de pedido';
    return `${actionLabel}${consecutivo}${cliente}${estado}`;
  }

  const settlementOp = ops.find((op) => getCollectionFromPath(op.path) === 'settlements');
  if (settlementOp) {
    const d = settlementOp.data || {};
    const target = d.domiciliarioNombre || d.despachadorNombre || d.nombre || '';
    const total = Number(d.totalPagar ?? d.total ?? d.monto);
    const totalText = Number.isFinite(total) && total > 0 ? ` · ${formatSimpleCop(total)}` : '';
    return `Liquidación nómina${target ? ` · ${target}` : ''}${totalText}`;
  }

  const movementOp = ops.find((op) => getCollectionFromPath(op.path) === 'movements');
  if (movementOp) {
    const d = movementOp.data || {};
    const tipo = d.tipo || 'Movimiento';
    const desc = d.descripcion ? ` · ${String(d.descripcion).slice(0, 48)}` : '';
    const totalText = Number(d.monto) ? ` (${formatSimpleCop(d.monto)})` : '';
    return `${movementOp.type === 'delete' ? 'Eliminar' : 'Movimiento'} ${tipo}${desc}${totalText}`;
  }

  const shiftOp = ops.find((op) => getCollectionFromPath(op.path) === 'shifts');
  if (shiftOp) {
    const d = shiftOp.data || {};
    const who = d.domiciliarioNombre || d.despachadorNombre || '';
    const estado = d.estado ? ` (${d.estado})` : '';
    return `Turno${who ? ` · ${who}` : ''}${estado}`;
  }

  const first = ops[0];
  const col = getCollectionFromPath(first.path);
  const d = first.data || {};
  const label = getCollectionLabel(col);
  const nameHint = d.nombre || d.titulo || d.consecutivo || d.texto || '';
  if (ops.length === 1) {
    const verb = first.type === 'delete' ? 'Eliminar' : first.type === 'update' ? 'Editar' : 'Guardar';
    return `${verb} ${label}${nameHint ? ` · ${String(nameHint).slice(0, 48)}` : ''}`;
  }

  const uniqueCols = Array.from(new Set(ops.map((op) => getCollectionLabel(getCollectionFromPath(op.path)))));
  return `Operación múltiple (${ops.length} cambios: ${uniqueCols.join(', ')})`;
};

const hasIndexedDb = () =>
  typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;

const hasLocalStorage = () => {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined' && window.localStorage !== null;
  } catch {
    return false;
  }
};

const openBackupDb = () =>
  new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    try {
      const request = window.indexedDB.open(QUOTA_BACKUP_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(QUOTA_BACKUP_STORE_NAME)) {
          const store = db.createObjectStore(QUOTA_BACKUP_STORE_NAME, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Error abriendo IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });

const readLocalStorageEntries = () => {
  if (!hasLocalStorage()) return [...memoryStore];
  try {
    const raw = window.localStorage.getItem(QUOTA_BACKUP_LS_KEY);
    if (!raw) return [...memoryStore];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [...memoryStore];
  }
};

const writeLocalStorageEntries = (entries) => {
  memoryStore = Array.isArray(entries) ? [...entries] : [];
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(QUOTA_BACKUP_LS_KEY, JSON.stringify(memoryStore));
  } catch {
    // Si localStorage alcanza su límite (ej. soportes base64 grandes), IndexedDB sigue conservando el registro completo
    try {
      const compact = memoryStore.map((entry) => ({
        ...entry,
        ops: Array.isArray(entry.ops)
          ? entry.ops.map((op) => ({
              type: op.type,
              path: op.path,
              truncatedForLocalStorage: true
            }))
          : []
      }));
      window.localStorage.setItem(QUOTA_BACKUP_LS_KEY, JSON.stringify(compact));
    } catch {
      // Ignorar si localStorage está completamente lleno o bloqueado
    }
  }
};

const sortEntriesChronologically = (entries = []) =>
  [...entries].sort((a, b) => {
    const timeA = String(a?.createdAt || '');
    const timeB = String(b?.createdAt || '');
    if (timeA !== timeB) return timeA.localeCompare(timeB);
    return (Number(a?.seq) || 0) - (Number(b?.seq) || 0);
  });

const notifyListeners = async () => {
  try {
    const entries = await listBackupEntries();
    listeners.forEach((fn) => {
      try {
        fn(entries);
      } catch {
        // Ignorar errores en listeners de UI
      }
    });
  } catch {
    // Ignorar errores de notificación
  }
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key === QUOTA_BACKUP_LS_KEY) {
      notifyListeners();
    }
  });
}

export const subscribeBackupCache = (listener) => {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  listBackupEntries()
    .then((entries) => {
      if (listeners.has(listener)) listener(entries);
    })
    .catch(() => {});
  return () => {
    listeners.delete(listener);
  };
};

export const listBackupEntries = async () => {
  if (hasIndexedDb()) {
    try {
      const idb = await openBackupDb();
      const rows = await new Promise((resolve, reject) => {
        const tx = idb.transaction(QUOTA_BACKUP_STORE_NAME, 'readonly');
        const store = tx.objectStore(QUOTA_BACKUP_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      });
      idb.close();
      memoryStore = sortEntriesChronologically(rows);
      return [...memoryStore];
    } catch {
      // Fallback a localStorage / memoria
    }
  }
  const fallbackRows = sortEntriesChronologically(readLocalStorageEntries());
  memoryStore = fallbackRows;
  return [...fallbackRows];
};

export const getPendingBackupCount = async () => {
  const entries = await listBackupEntries();
  return entries.filter((entry) => entry.status !== 'SYNCED').length;
};

const putBackupEntryRecord = async (entry) => {
  if (hasIndexedDb()) {
    try {
      const idb = await openBackupDb();
      await new Promise((resolve, reject) => {
        const tx = idb.transaction(QUOTA_BACKUP_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUOTA_BACKUP_STORE_NAME);
        store.put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      idb.close();
      const all = await listBackupEntries();
      writeLocalStorageEntries(all);
      await notifyListeners();
      return entry;
    } catch {
      // Fallback a localStorage / memoria
    }
  }

  const current = readLocalStorageEntries();
  const idx = current.findIndex((item) => item.id === entry.id);
  if (idx >= 0) {
    current[idx] = entry;
  } else {
    current.push(entry);
  }
  writeLocalStorageEntries(sortEntriesChronologically(current));
  await notifyListeners();
  return entry;
};

export const saveBackupEntry = async ({
  ops = [],
  source = 'write',
  errorCode = 'resource-exhausted',
  errorMessage = 'Quota exceeded.'
}) => {
  const backupOps = filterBackupableOps(ops);
  if (backupOps.length === 0) return null;

  entrySequence += 1;
  const nowIso = new Date().toISOString();
  const randomSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  const collections = Array.from(new Set(backupOps.map((op) => getCollectionFromPath(op.path)).filter(Boolean)));

  const entry = {
    id: `BKP-${Date.now()}-${entrySequence}-${randomSuffix}`,
    seq: entrySequence,
    createdAt: nowIso,
    status: 'PENDING',
    source,
    summary: buildBackupEntrySummary(backupOps),
    collections,
    opsCount: backupOps.length,
    ops: backupOps,
    operatorId: currentOperatorMeta.id,
    operatorName: currentOperatorMeta.nombre,
    operatorRole: currentOperatorMeta.rol,
    errorCode: String(errorCode || 'resource-exhausted'),
    errorMessage: String(errorMessage || 'Quota exceeded.').slice(0, 300),
    attempts: 0,
    lastAttemptAt: null,
    lastError: '',
    syncedAt: null
  };

  return putBackupEntryRecord(entry);
};

export const removeBackupEntry = async (entryId) => {
  if (!entryId) return;
  if (hasIndexedDb()) {
    try {
      const idb = await openBackupDb();
      await new Promise((resolve, reject) => {
        const tx = idb.transaction(QUOTA_BACKUP_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUOTA_BACKUP_STORE_NAME);
        store.delete(entryId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      idb.close();
      const remaining = await listBackupEntries();
      writeLocalStorageEntries(remaining);
      await notifyListeners();
      return;
    } catch {
      // Fallback a localStorage / memoria
    }
  }
  const next = readLocalStorageEntries().filter((item) => item.id !== entryId);
  writeLocalStorageEntries(next);
  await notifyListeners();
};

export const clearSyncedBackupEntries = async () => {
  const entries = await listBackupEntries();
  const syncedIds = entries.filter((e) => e.status === 'SYNCED').map((e) => e.id);
  for (const id of syncedIds) {
    await removeBackupEntry(id);
  }
  return syncedIds.length;
};

export const exportBackupEntriesJson = async () => {
  const entries = await listBackupEntries();
  return JSON.stringify(
    {
      format: 'ferco-farma-firestore-quota-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      totalEntries: entries.length,
      pendingEntries: entries.filter((e) => e.status !== 'SYNCED').length,
      entries
    },
    null,
    2
  );
};

export const importBackupEntriesJson = async (rawJson) => {
  let parsed;
  try {
    parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  } catch {
    throw new Error('El archivo JSON de respaldo no tiene un formato válido.');
  }

  const incoming = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : null;

  if (!incoming) {
    throw new Error('El archivo no contiene una lista válida de respaldos.');
  }

  const existing = await listBackupEntries();
  const existingIds = new Set(existing.map((e) => e.id));
  let importedCount = 0;

  for (const rawEntry of incoming) {
    if (!rawEntry || !Array.isArray(rawEntry.ops) || rawEntry.ops.length === 0) continue;
    const validOps = rawEntry.ops.filter(
      (op) =>
        op &&
        typeof op.path === 'string' &&
        op.path.includes('/') &&
        ['set', 'update', 'delete'].includes(op.type) &&
        !op.truncatedForLocalStorage
    );
    if (validOps.length === 0) continue;

    const id =
      typeof rawEntry.id === 'string' && rawEntry.id.trim()
        ? rawEntry.id.trim()
        : `BKP-IMP-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    if (existingIds.has(id)) continue;

    existingIds.add(id);
    const collections = Array.from(
      new Set(validOps.map((op) => getCollectionFromPath(op.path)).filter(Boolean))
    );
    await putBackupEntryRecord({
      id,
      seq: Number(rawEntry.seq) || Date.now(),
      createdAt: typeof rawEntry.createdAt === 'string' ? rawEntry.createdAt : new Date().toISOString(),
      status: rawEntry.status === 'SYNCED' ? 'SYNCED' : 'PENDING',
      source: String(rawEntry.source || 'imported'),
      summary: String(rawEntry.summary || buildBackupEntrySummary(validOps)),
      collections,
      opsCount: validOps.length,
      ops: validOps,
      operatorId: String(rawEntry.operatorId || ''),
      operatorName: String(rawEntry.operatorName || 'Importado'),
      operatorRole: String(rawEntry.operatorRole || ''),
      errorCode: String(rawEntry.errorCode || 'resource-exhausted'),
      errorMessage: String(rawEntry.errorMessage || ''),
      attempts: Number(rawEntry.attempts) || 0,
      lastAttemptAt: rawEntry.lastAttemptAt || null,
      lastError: String(rawEntry.lastError || ''),
      syncedAt: rawEntry.syncedAt || null
    });
    importedCount += 1;
  }

  return { importedCount };
};

export const resetBackupCacheForTests = async () => {
  memoryStore = [];
  entrySequence = 0;
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(QUOTA_BACKUP_LS_KEY);
    } catch {
      // Ignorar
    }
  }
  await notifyListeners();
};

const getDocRefFromPath = (firestoreDb, docPath) => {
  const segments = String(docPath || '')
    .split('/')
    .filter(Boolean);
  if (segments.length < 2 || segments.length % 2 !== 0) {
    throw new Error(`Ruta de documento Firestore inválida: ${docPath}`);
  }
  return rawDoc(firestoreDb, ...segments);
};

const replaySingleBackupEntry = async (firestoreDb, entry) => {
  const ops = Array.isArray(entry?.ops) ? entry.ops : [];
  if (ops.length === 0) return;

  if (ops.some((op) => op.truncatedForLocalStorage)) {
    throw new Error('Este respaldo fue truncado por límite de almacenamiento y requiere importarse desde archivo .json.');
  }

  if (ops.length === 1) {
    const op = ops[0];
    const ref = getDocRefFromPath(firestoreDb, op.path);
    if (op.type === 'set') {
      const hydrated = hydrateFirestoreValue(op.data);
      if (op.options !== undefined) {
        await rawSetDoc(ref, hydrated, op.options);
      } else {
        await rawSetDoc(ref, hydrated);
      }
      return;
    }
    if (op.type === 'update') {
      const hydrated = hydrateFirestoreValue(op.data);
      await rawUpdateDoc(ref, hydrated);
      return;
    }
    if (op.type === 'delete') {
      await rawDeleteDoc(ref);
      return;
    }
    throw new Error(`Tipo de operación no soportado: ${op.type}`);
  }

  const MAX_BATCH_OPS = 450;
  for (let start = 0; start < ops.length; start += MAX_BATCH_OPS) {
    const chunk = ops.slice(start, start + MAX_BATCH_OPS);
    const batch = rawWriteBatch(firestoreDb);
    for (const op of chunk) {
      const ref = getDocRefFromPath(firestoreDb, op.path);
      if (op.type === 'set') {
        const hydrated = hydrateFirestoreValue(op.data);
        if (op.options !== undefined) {
          batch.set(ref, hydrated, op.options);
        } else {
          batch.set(ref, hydrated);
        }
      } else if (op.type === 'update') {
        const hydrated = hydrateFirestoreValue(op.data);
        batch.update(ref, hydrated);
      } else if (op.type === 'delete') {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }
};

export const syncPendingBackupEntries = async (firestoreDb, { onProgress, entryId } = {}) => {
  if (!firestoreDb) {
    throw new Error('Firestore no está inicializado.');
  }
  const allEntries = await listBackupEntries();
  const pending = allEntries.filter(
    (entry) => entry.status !== 'SYNCED' && (!entryId || entry.id === entryId)
  );

  let syncedCount = 0;
  let failedCount = 0;
  let quotaExhausted = false;

  for (let index = 0; index < pending.length; index += 1) {
    const entry = pending[index];
    if (typeof onProgress === 'function') {
      onProgress({ current: index + 1, total: pending.length, entry });
    }

    const attemptAt = new Date().toISOString();
    try {
      await replaySingleBackupEntry(firestoreDb, entry);
      await putBackupEntryRecord({
        ...entry,
        status: 'SYNCED',
        attempts: (Number(entry.attempts) || 0) + 1,
        lastAttemptAt: attemptAt,
        lastError: '',
        syncedAt: new Date().toISOString()
      });
      syncedCount += 1;
    } catch (err) {
      const stillQuota = isFirestoreQuotaError(err);
      await putBackupEntryRecord({
        ...entry,
        status: stillQuota ? 'PENDING' : 'ERROR',
        attempts: (Number(entry.attempts) || 0) + 1,
        lastAttemptAt: attemptAt,
        lastError: String(err?.message || err?.code || 'Error al sincronizar').slice(0, 300)
      });
      if (stillQuota) {
        quotaExhausted = true;
        break;
      }
      failedCount += 1;
    }
  }

  const remainingCount = await getPendingBackupCount();
  return {
    syncedCount,
    failedCount,
    remainingCount,
    quotaExhausted
  };
};

const normalizeSetOptions = (options) => {
  if (!options || typeof options !== 'object') return undefined;
  const clean = {};
  if (options.merge !== undefined) clean.merge = Boolean(options.merge);
  if (Array.isArray(options.mergeFields)) clean.mergeFields = [...options.mergeFields];
  return Object.keys(clean).length > 0 ? clean : undefined;
};

const normalizeUpdateArgs = (args) => {
  if (!Array.isArray(args) || args.length === 0) return {};
  if (args.length === 1 && args[0] && typeof args[0] === 'object') {
    return args[0];
  }
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = String(args[i] ?? '');
    if (key) out[key] = args[i + 1];
  }
  return out;
};

const decorateQuotaErrorWithBackup = async (err, ops, source) => {
  if (!isFirestoreQuotaError(err) || shouldSkipBackupForOps(ops)) {
    return;
  }
  try {
    const saved = await saveBackupEntry({
      ops,
      source,
      errorCode: err?.code || 'resource-exhausted',
      errorMessage: err?.message || 'Quota exceeded.'
    });
    if (saved) {
      err.savedToLocalCache = true;
      err.backupEntryId = saved.id;
      err.backupSummary = saved.summary;
    }
  } catch (cacheErr) {
    console.error('No se pudo guardar copia de seguridad en caché local:', cacheErr);
  }
};

export const resilientAddDoc = async (colRef, data) => {
  let docRef = null;
  try {
    // Pre-generamos ID determinístico para que el respaldo en caché nunca duplique documentos al sincronizar
    docRef = rawDoc(colRef);
    await rawSetDoc(docRef, data);
    return docRef;
  } catch (err) {
    if (docRef && isFirestoreQuotaError(err)) {
      const ops = [
        {
          type: 'set',
          path: docRef.path,
          data: serializeFirestoreValue(data)
        }
      ];
      await decorateQuotaErrorWithBackup(err, ops, 'addDoc');
    } else if (!docRef) {
      // Fallback extremo si colRef no soporta rawDoc
      return rawAddDoc(colRef, data);
    }
    throw err;
  }
};

export const resilientSetDoc = async (docRef, data, options) => {
  try {
    if (options !== undefined) {
      return await rawSetDoc(docRef, data, options);
    }
    return await rawSetDoc(docRef, data);
  } catch (err) {
    if (isFirestoreQuotaError(err) && docRef?.path) {
      const cleanOptions = normalizeSetOptions(options);
      const ops = [
        {
          type: 'set',
          path: docRef.path,
          data: serializeFirestoreValue(data),
          ...(cleanOptions ? { options: cleanOptions } : {})
        }
      ];
      await decorateQuotaErrorWithBackup(err, ops, 'setDoc');
    }
    throw err;
  }
};

export const resilientUpdateDoc = async (docRef, ...args) => {
  try {
    return await rawUpdateDoc(docRef, ...args);
  } catch (err) {
    if (isFirestoreQuotaError(err) && docRef?.path) {
      const updateObj = normalizeUpdateArgs(args);
      const ops = [
        {
          type: 'update',
          path: docRef.path,
          data: serializeFirestoreValue(updateObj)
        }
      ];
      await decorateQuotaErrorWithBackup(err, ops, 'updateDoc');
    }
    throw err;
  }
};

export const resilientDeleteDoc = async (docRef) => {
  try {
    return await rawDeleteDoc(docRef);
  } catch (err) {
    if (isFirestoreQuotaError(err) && docRef?.path) {
      const ops = [
        {
          type: 'delete',
          path: docRef.path
        }
      ];
      await decorateQuotaErrorWithBackup(err, ops, 'deleteDoc');
    }
    throw err;
  }
};

export const resilientWriteBatch = (firestoreDb) => {
  const rawBatch = rawWriteBatch(firestoreDb);
  const recordedOps = [];

  const wrappedBatch = {
    set(docRef, data, options) {
      const cleanOptions = normalizeSetOptions(options);
      if (docRef?.path) {
        recordedOps.push({
          type: 'set',
          path: docRef.path,
          data: serializeFirestoreValue(data),
          ...(cleanOptions ? { options: cleanOptions } : {})
        });
      }
      if (options !== undefined) {
        rawBatch.set(docRef, data, options);
      } else {
        rawBatch.set(docRef, data);
      }
      return wrappedBatch;
    },
    update(docRef, ...args) {
      if (docRef?.path) {
        recordedOps.push({
          type: 'update',
          path: docRef.path,
          data: serializeFirestoreValue(normalizeUpdateArgs(args))
        });
      }
      rawBatch.update(docRef, ...args);
      return wrappedBatch;
    },
    delete(docRef) {
      if (docRef?.path) {
        recordedOps.push({
          type: 'delete',
          path: docRef.path
        });
      }
      rawBatch.delete(docRef);
      return wrappedBatch;
    },
    async commit() {
      try {
        return await rawBatch.commit();
      } catch (err) {
        if (isFirestoreQuotaError(err) && recordedOps.length > 0) {
          await decorateQuotaErrorWithBackup(err, recordedOps, 'writeBatch');
        }
        throw err;
      }
    }
  };

  return wrappedBatch;
};

export const resilientRunTransaction = async (firestoreDb, updateFunction, options) => {
  let lastRecordedOps = [];

  const wrappedUpdateFn = async (tx) => {
    const attemptOps = [];
    lastRecordedOps = attemptOps;

    const wrappedTx = {
      get(docRef) {
        return tx.get(docRef);
      },
      set(docRef, data, setOptions) {
        const cleanOptions = normalizeSetOptions(setOptions);
        if (docRef?.path) {
          attemptOps.push({
            type: 'set',
            path: docRef.path,
            data: serializeFirestoreValue(data),
            ...(cleanOptions ? { options: cleanOptions } : {})
          });
        }
        if (setOptions !== undefined) {
          tx.set(docRef, data, setOptions);
        } else {
          tx.set(docRef, data);
        }
        return wrappedTx;
      },
      update(docRef, ...args) {
        if (docRef?.path) {
          attemptOps.push({
            type: 'update',
            path: docRef.path,
            data: serializeFirestoreValue(normalizeUpdateArgs(args))
          });
        }
        tx.update(docRef, ...args);
        return wrappedTx;
      },
      delete(docRef) {
        if (docRef?.path) {
          attemptOps.push({
            type: 'delete',
            path: docRef.path
          });
        }
        tx.delete(docRef);
        return wrappedTx;
      }
    };

    return updateFunction(wrappedTx);
  };

  try {
    if (options !== undefined) {
      return await rawRunTransaction(firestoreDb, wrappedUpdateFn, options);
    }
    return await rawRunTransaction(firestoreDb, wrappedUpdateFn);
  } catch (err) {
    if (isFirestoreQuotaError(err) && lastRecordedOps.length > 0) {
      await decorateQuotaErrorWithBackup(err, lastRecordedOps, 'runTransaction');
    }
    throw err;
  }
};
