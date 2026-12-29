import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  DatabaseBackup,
  Download,
  RefreshCw,
  Trash2,
  Upload
} from 'lucide-react';
import { Modal } from './ui';
import { db } from '../firebase';
import { formatDateTime } from '../utils';
import {
  clearSyncedBackupEntries,
  exportBackupEntriesJson,
  getCollectionLabel,
  importBackupEntriesJson,
  removeBackupEntry,
  syncPendingBackupEntries
} from '../utils/firestoreQuotaCache';

export default function QuotaBackupModal({ isOpen, onClose, entries = [], showToast }) {
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const fileInputRef = useRef(null);

  const stats = useMemo(() => {
    const pending = entries.filter((e) => e.status !== 'SYNCED');
    const synced = entries.filter((e) => e.status === 'SYNCED');
    const totalPendingOps = pending.reduce((sum, e) => sum + (Number(e.opsCount) || 0), 0);
    return {
      pendingCount: pending.length,
      syncedCount: synced.length,
      totalPendingOps
    };
  }, [entries]);

  const orderedEntries = useMemo(() => {
    // Mostrar pendientes primero (más antiguos primero por orden FIFO), luego sincronizados recientes
    const pending = entries.filter((e) => e.status !== 'SYNCED');
    const synced = entries.filter((e) => e.status === 'SYNCED').reverse();
    return [...pending, ...synced];
  }, [entries]);

  const handleSync = async (singleEntryId = null) => {
    if (syncing) return;
    setSyncing(true);
    setSyncProgress(null);
    try {
      const result = await syncPendingBackupEntries(db, {
        entryId: singleEntryId || undefined,
        onProgress: (info) => setSyncProgress(info)
      });

      if (result.quotaExhausted) {
        showToast(
          result.syncedCount > 0
            ? `Se sincronizaron ${result.syncedCount} respaldo(s), pero el cupo de Firestore sigue agotado. Quedan ${result.remainingCount} en caché.`
            : 'El cupo diario de escritura en Firestore sigue agotado. Tus respaldos permanecen seguros en caché local.',
          'warning'
        );
      } else if (result.failedCount > 0) {
        showToast(
          `Sincronizados: ${result.syncedCount}. Con error: ${result.failedCount}. Revisa el detalle en la lista.`,
          'warning'
        );
      } else if (result.syncedCount > 0) {
        showToast(
          `✅ ${result.syncedCount} ${result.syncedCount === 1 ? 'registro sincronizado' : 'registros sincronizados'} correctamente con Firestore`
        );
      } else {
        showToast('No hay respaldos pendientes por sincronizar');
      }
    } catch (err) {
      console.error('Error sincronizando respaldos en caché:', err);
      showToast(err?.message || 'No fue posible sincronizar el respaldo', 'error');
    } finally {
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleExportJson = async () => {
    try {
      const jsonText = await exportBackupEntriesJson();
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      link.href = url;
      link.download = `FERCO_FARMA_Respaldo_Cache_${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Copia de seguridad descargada (.json)');
    } catch (err) {
      console.error('Error exportando respaldo:', err);
      showToast('No fue posible exportar la copia de seguridad', 'error');
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const { importedCount } = await importBackupEntriesJson(text);
      if (importedCount > 0) {
        showToast(`Se importaron ${importedCount} respaldo(s) a la caché local`);
      } else {
        showToast('No se agregaron respaldos nuevos (ya existían o el archivo estaba vacío)', 'warning');
      }
    } catch (err) {
      console.error('Error importando respaldo:', err);
      showToast(err?.message || 'Archivo de respaldo inválido', 'error');
    }
  };

  const handleClearSynced = async () => {
    const removed = await clearSyncedBackupEntries();
    if (removed > 0) {
      showToast(`Se limpiaron ${removed} registro(s) ya sincronizados`);
    }
  };

  const handleDeleteEntry = async (entryId) => {
    await removeBackupEntry(entryId);
    setConfirmDeleteId(null);
    if (expandedId === entryId) setExpandedId(null);
    showToast('Respaldo eliminado de la caché local', 'warning');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Copia de Seguridad en Caché · Cupo Firestore"
      size="xl"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100 flex items-start gap-3">
          <DatabaseBackup className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-amber-200">
              Protección automática contra agotamiento de cuota en Firestore
            </p>
            <p className="text-amber-100/85 leading-relaxed">
              Si Firebase Firestore rechaza una escritura por límite diario (<code>resource-exhausted</code>),
              la operación completa se guarda automáticamente en la caché persistente de este navegador
              (IndexedDB + respaldo local). Cuando el cupo se restablezca, sincroniza todo en orden cronológico
              con un clic o descarga el archivo <strong>.json</strong> como copia de seguridad externa.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#121633] border border-amber-500/30 p-3">
            <p className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
              Pendientes por subir
            </p>
            <p className="text-2xl font-black text-amber-300 mt-0.5">{stats.pendingCount}</p>
          </div>
          <div className="rounded-xl bg-[#121633] border border-purple-500/25 p-3">
            <p className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
              Cambios protegidos
            </p>
            <p className="text-2xl font-black text-purple-200 mt-0.5">{stats.totalPendingOps}</p>
          </div>
          <div className="rounded-xl bg-[#121633] border border-emerald-500/25 p-3">
            <p className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
              Sincronizados
            </p>
            <p className="text-2xl font-black text-emerald-300 mt-0.5">{stats.syncedCount}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncing || stats.pendingCount === 0}
            onClick={() => handleSync(null)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-lg shadow-emerald-950/40 transition"
          >
            {syncing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CloudUpload className="w-4 h-4" />
            )}
            {syncing && syncProgress
              ? `Sincronizando ${syncProgress.current}/${syncProgress.total}...`
              : syncing
                ? 'Sincronizando...'
                : `Sincronizar con Firestore (${stats.pendingCount})`}
          </button>

          <button
            type="button"
            disabled={entries.length === 0}
            onClick={handleExportJson}
            className="px-3.5 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e2349] disabled:opacity-45 border border-purple-500/30 text-purple-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            Descargar copia (.json)
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl bg-[#161a38] hover:bg-[#1e2349] border border-purple-500/30 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar (.json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />

          {stats.syncedCount > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleClearSynced}
              className="px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-600/50 text-slate-300 text-xs font-bold inline-flex items-center gap-1.5 ml-auto transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar sincronizados ({stats.syncedCount})
            </button>
          )}
        </div>

        {orderedEntries.length === 0 ? (
          <div className="rounded-2xl border border-purple-500/20 bg-[#0d1026] py-10 px-4 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <p className="text-sm font-bold text-white">Sin respaldos pendientes en caché</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Todas las escrituras se están guardando normalmente en Firestore Cloud. Si en algún
              momento se agota el cupo diario, tus registros aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
            {orderedEntries.map((entry) => {
              const isSynced = entry.status === 'SYNCED';
              const isError = entry.status === 'ERROR';
              const isExpanded = expandedId === entry.id;
              const isConfirmingDelete = confirmDeleteId === entry.id;

              return (
                <div
                  key={entry.id}
                  className={`rounded-xl border p-3.5 transition ${
                    isSynced
                      ? 'bg-emerald-950/20 border-emerald-500/25'
                      : isError
                        ? 'bg-rose-950/25 border-rose-500/40'
                        : 'bg-[#121633] border-amber-500/35'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                            isSynced
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                              : isError
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                                : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                          }`}
                        >
                          {isSynced ? 'Sincronizado' : isError ? 'Error al subir' : 'Pendiente'}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {formatDateTime(entry.createdAt)}
                        </span>
                        <span className="text-[11px] text-purple-300 font-semibold">
                          · {entry.opsCount} {entry.opsCount === 1 ? 'escritura' : 'escrituras'}
                        </span>
                        {entry.operatorName && (
                          <span className="text-[11px] text-slate-400">
                            · {entry.operatorName}
                            {entry.operatorRole ? ` (${entry.operatorRole})` : ''}
                          </span>
                        )}
                      </div>

                      <p className="text-sm font-bold text-white break-words">{entry.summary}</p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {(entry.collections || []).map((col) => (
                          <span
                            key={col}
                            className="px-2 py-0.5 rounded-md bg-[#1a1f47] border border-purple-500/25 text-[10px] font-semibold text-purple-200"
                          >
                            {getCollectionLabel(col)}
                          </span>
                        ))}
                        <span className="text-[10px] text-slate-500 font-mono">{entry.id}</span>
                      </div>

                      {entry.lastError && !isSynced && (
                        <p className="text-[11px] text-rose-300 flex items-start gap-1.5 pt-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{entry.lastError}</span>
                        </p>
                      )}
                      {isSynced && entry.syncedAt && (
                        <p className="text-[11px] text-emerald-300/90 pt-0.5">
                          Subido a Firestore: {formatDateTime(entry.syncedAt)}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!isSynced && (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => handleSync(entry.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 disabled:opacity-45 border border-emerald-500/35 text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          Subir
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1a1f47] hover:bg-[#232959] border border-purple-500/25 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        {isExpanded ? (
                          <>
                            Ocultar <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            Detalle <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(entry.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-[11px] font-bold"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          title="Descartar respaldo de la caché"
                          className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-purple-500/20">
                      <pre className="text-[11px] font-mono text-slate-300 bg-[#070812] rounded-lg p-3 overflow-x-auto max-h-56">
                        {JSON.stringify(entry.ops, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
