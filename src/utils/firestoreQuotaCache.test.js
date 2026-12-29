import { beforeEach, describe, expect, it } from 'vitest';
import {
  arrayRemove,
  arrayUnion,
  deleteField,
  increment,
  serverTimestamp
} from 'firebase/firestore';
import { formatFirestoreError } from '../utils';
import {
  buildBackupEntrySummary,
  exportBackupEntriesJson,
  filterBackupableOps,
  getPendingBackupCount,
  hydrateFirestoreValue,
  importBackupEntriesJson,
  isFirestoreQuotaError,
  listBackupEntries,
  removeBackupEntry,
  resetBackupCacheForTests,
  saveBackupEntry,
  serializeFirestoreValue,
  setBackupCacheOperator,
  shouldSkipBackupForOps
} from './firestoreQuotaCache';

describe('firestoreQuotaCache — copia de seguridad local ante agotamiento de cuota', () => {
  beforeEach(async () => {
    await resetBackupCacheForTests();
    setBackupCacheOperator({ id: 'admin-1', nombre: 'Ferco Admin', rol: 'Administrador' });
  });

  it('detecta correctamente errores de cuota agotada en Firestore', () => {
    expect(isFirestoreQuotaError({ code: 'resource-exhausted', message: 'Quota exceeded.' })).toBe(true);
    expect(isFirestoreQuotaError({ code: 'firestore/resource-exhausted' })).toBe(true);
    expect(isFirestoreQuotaError(new Error('Quota exceeded.'))).toBe(true);
    expect(isFirestoreQuotaError(new Error('RESOURCE_EXHAUSTED: Write limit reached'))).toBe(true);
    expect(isFirestoreQuotaError({ code: 'permission-denied', message: 'Missing permissions' })).toBe(false);
    expect(isFirestoreQuotaError(null)).toBe(false);
  });

  it('excluye colecciones ruidosas de telemetría (courierLocations y activityLogs) y protege colecciones de negocio', () => {
    expect(
      shouldSkipBackupForOps([
        { type: 'set', path: 'courierLocations/dom-1', data: { lat: 4.6, lng: -74.0 } }
      ])
    ).toBe(true);
    expect(
      shouldSkipBackupForOps([
        { type: 'set', path: 'activityLogs/log-1', data: { accion: 'LOGIN' } }
      ])
    ).toBe(true);
    expect(
      shouldSkipBackupForOps([
        { type: 'update', path: 'orders/ord-1', data: { estado: 'Entregado' } }
      ])
    ).toBe(false);

    const mixed = filterBackupableOps([
      { type: 'set', path: 'courierLocations/dom-1', data: {} },
      { type: 'set', path: 'orders/ord-1', data: { consecutivo: 'DES-001' } },
      { type: 'set', path: 'activityLogs/log-2', data: {} },
      { type: 'update', path: 'clients/cli-1', data: { saldoPorCobrar: 0 } }
    ]);
    expect(mixed).toHaveLength(2);
    expect(mixed.map((op) => op.path)).toEqual(['orders/ord-1', 'clients/cli-1']);
  });

  it('serializa e hidrata centinelas de Firestore (increment, serverTimestamp, deleteField, arrayUnion, arrayRemove) y fechas', () => {
    const sampleDate = new Date('2026-12-26T15:30:00.000Z');
    const original = {
      saldoPorCobrar: increment(-50000),
      saldoAFavor: increment(15000),
      updatedAt: serverTimestamp(),
      legacyField: deleteField(),
      tags: arrayUnion('VIP', 'PRIORIDAD'),
      removedTags: arrayRemove('OLD'),
      fechaObj: sampleDate,
      nested: {
        lista: [1, 'dos', undefined, { delta: increment(3) }]
      },
      ignorable: undefined
    };

    const serialized = serializeFirestoreValue(original);
    expect(serialized.saldoPorCobrar).toEqual({ __fercoFieldValue: 'increment', operand: -50000 });
    expect(serialized.saldoAFavor).toEqual({ __fercoFieldValue: 'increment', operand: 15000 });
    expect(serialized.updatedAt).toEqual({ __fercoFieldValue: 'serverTimestamp' });
    expect(serialized.legacyField).toEqual({ __fercoFieldValue: 'deleteField' });
    expect(serialized.tags).toEqual({ __fercoFieldValue: 'arrayUnion', elements: ['VIP', 'PRIORIDAD'] });
    expect(serialized.removedTags).toEqual({ __fercoFieldValue: 'arrayRemove', elements: ['OLD'] });
    expect(serialized.fechaObj).toEqual({ __fercoDate: '2026-12-26T15:30:00.000Z' });
    expect('ignorable' in serialized).toBe(false);

    // Verificar que sobrevive JSON.stringify / JSON.parse (como ocurre en IndexedDB / localStorage / .json)
    const roundTripped = JSON.parse(JSON.stringify(serialized));
    const hydrated = hydrateFirestoreValue(roundTripped);

    expect(hydrated.saldoPorCobrar._methodName).toBe('increment');
    expect(hydrated.saldoPorCobrar._operand).toBe(-50000);
    expect(hydrated.saldoAFavor._methodName).toBe('increment');
    expect(hydrated.saldoAFavor._operand).toBe(15000);
    expect(hydrated.updatedAt._methodName).toBe('serverTimestamp');
    expect(hydrated.legacyField._methodName).toBe('deleteField');
    expect(hydrated.tags._methodName).toBe('arrayUnion');
    expect(hydrated.removedTags._methodName).toBe('arrayRemove');
    expect(hydrated.fechaObj instanceof Date).toBe(true);
    expect(hydrated.fechaObj.toISOString()).toBe('2026-12-26T15:30:00.000Z');
    expect(hydrated.nested.lista[3].delta._methodName).toBe('increment');
    expect(hydrated.nested.lista[3].delta._operand).toBe(3);
  });

  it('genera resúmenes legibles según el tipo de operación respaldada', () => {
    expect(
      buildBackupEntrySummary([
        {
          type: 'update',
          path: 'orders/ord-9',
          data: { consecutivo: 'DES-2026-01', clienteNombre: 'Juan Pérez', estado: 'Entregado' }
        }
      ])
    ).toContain('Actualización de pedido DES-2026-01 · Juan Pérez (Entregado)');

    expect(
      buildBackupEntrySummary([
        {
          type: 'set',
          path: 'settlements/set-1',
          data: { domiciliarioNombre: 'David L.', totalPagar: 70000 }
        }
      ])
    ).toContain('Liquidación nómina · David L.');

    expect(
      buildBackupEntrySummary([
        {
          type: 'set',
          path: 'movements/mov-1',
          data: { tipo: 'GASTO_OPERATIVO', descripcion: 'Pago gasolina', monto: 25000 }
        }
      ])
    ).toContain('Movimiento GASTO_OPERATIVO · Pago gasolina');
  });

  it('guarda, lista, exporta, importa sin duplicados y elimina respaldos en caché local', async () => {
    const saved1 = await saveBackupEntry({
      source: 'runTransaction',
      ops: [
        {
          type: 'update',
          path: 'orders/ord-100',
          data: { consecutivo: 'DES-100', clienteNombre: 'Cliente A', estado: 'Pendiente' }
        },
        {
          type: 'update',
          path: 'products/prod-1',
          data: { stock: 4 }
        }
      ]
    });

    const saved2 = await saveBackupEntry({
      source: 'addDoc',
      ops: [
        {
          type: 'set',
          path: 'movements/mov-200',
          data: { tipo: 'VENTA', descripcion: 'Venta mostrador', monto: 120000 }
        }
      ]
    });

    expect(saved1).not.toBeNull();
    expect(saved2).not.toBeNull();
    expect(saved1.operatorName).toBe('Ferco Admin');
    expect(saved1.collections).toEqual(['orders', 'products']);
    expect(await getPendingBackupCount()).toBe(2);

    const exportedJson = await exportBackupEntriesJson();
    const parsed = JSON.parse(exportedJson);
    expect(parsed.format).toBe('ferco-farma-firestore-quota-backup');
    expect(parsed.entries).toHaveLength(2);

    // Re-importar los mismos IDs no debe crear duplicados
    const dupImport = await importBackupEntriesJson(exportedJson);
    expect(dupImport.importedCount).toBe(0);

    // Vaciar caché y restaurar desde el JSON exportado
    await resetBackupCacheForTests();
    expect(await getPendingBackupCount()).toBe(0);

    const restored = await importBackupEntriesJson(exportedJson);
    expect(restored.importedCount).toBe(2);
    const listAfterRestore = await listBackupEntries();
    expect(listAfterRestore).toHaveLength(2);
    expect(listAfterRestore[0].id).toBe(saved1.id);
    expect(listAfterRestore[1].id).toBe(saved2.id);

    // Eliminar un respaldo puntual
    await removeBackupEntry(saved1.id);
    expect(await getPendingBackupCount()).toBe(1);

    // Rechazar JSON inválido
    await expect(importBackupEntriesJson('esto-no-es-json')).rejects.toThrow(/formato válido/i);
  });

  it('formatea un mensaje claro en formatFirestoreError cuando la escritura fue respaldada en caché local', () => {
    const quotaErr = new Error('Quota exceeded.');
    quotaErr.code = 'resource-exhausted';
    quotaErr.savedToLocalCache = true;
    quotaErr.backupSummary = 'Actualización de pedido DES-100';

    const message = formatFirestoreError(quotaErr, 'Error guardando');
    expect(message).toContain('copia de seguridad en caché local');
    expect(message).toContain('Actualización de pedido DES-100');
    expect(message).toContain('Respaldo caché');
  });
});
