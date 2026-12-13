import React, { useState } from 'react';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import { doc, runTransaction, updateDoc, writeBatch } from 'firebase/firestore';
import { ConfirmModal, Modal } from '../components/ui';
import { db, getColRef, getDocRef } from '../firebase';
import { formatFirestoreError, nextConsecutivo } from '../utils';
import { buildActivityLogPayload, logSystemActivity } from '../utils/activityLog';

export default function UsersManagementView({ staff, activeOperator, config, showToast }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ uid: '', nombre: '', rol: 'Domiciliario', activo: true });
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(null);

  const openNew = () => {
    setForm({ uid: '', nombre: '', rol: 'Domiciliario', activo: true });
    setModalOpen(true);
  };

  const handleCopyUid = async (uid) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedId(uid);
      showToast('UID copiado al portapapeles');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('No se pudo copiar automáticamente', 'warning');
    }
  };

  const handleSaveUser = async (event) => {
    event.preventDefault();
    const cleanName = form.nombre.trim();
    if (!cleanName) return showToast('Ingresa el nombre del usuario', 'warning');

    const normalizedName = cleanName.toLocaleLowerCase('es-CO');
    if (
      staff.some(
        (member) =>
          member.id !== form.id &&
          (member.nombre || '').trim().toLocaleLowerCase('es-CO') === normalizedName
      )
    ) {
      return showToast(
        'Ya existe un usuario con ese nombre. Usa un nombre identificable para asignar entregas.',
        'warning'
      );
    }

    if (form.id === activeOperator.id && form.rol !== 'Administrador') {
      return showToast('No puedes cambiar tu propio perfil de Administrador a otro rol.', 'warning');
    }

    const cleanUid = String(form.id || form.uid || '').trim();
    if (!form.id && !/^[A-Za-z0-9_-]{20,}$/.test(cleanUid)) {
      return showToast('Ingresa un UID válido de Firebase Authentication', 'warning');
    }

    if (!form.id && staff.some((member) => member.id === cleanUid)) {
      return showToast('Ese UID ya tiene un perfil registrado. Edita el usuario existente.', 'warning');
    }

    setSaving(true);
    try {
      const payload = {
        nombre: cleanName,
        rol: form.rol,
        uid: cleanUid,
        activo: form.activo !== false
      };

      if (form.id) {
        await updateDoc(getDocRef('staff', form.id), payload);
        logSystemActivity({
          operator: activeOperator,
          accion: 'USUARIO_EDITADO',
          categoria: 'USUARIOS',
          descripcion: `Usuario editado: ${cleanName} (${form.rol})`,
          referenciaId: cleanUid,
          config
        });
        showToast('Usuario actualizado');
      } else {
        const staffRef = getDocRef('staff', cleanUid);
        await runTransaction(db, async (tx) => {
          const existingSnap = await tx.get(staffRef);
          if (existingSnap.exists()) {
            throw new Error('Ese UID ya está registrado en el personal');
          }
          tx.set(staffRef, payload);
        });
        logSystemActivity({
          operator: activeOperator,
          accion: 'USUARIO_CREADO',
          categoria: 'USUARIOS',
          descripcion: `Usuario vinculado: ${cleanName} (${form.rol})`,
          referenciaId: cleanUid,
          config
        });
        showToast('Perfil de usuario vinculado a Firebase Authentication');
      }
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error guardando usuario'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (member) => {
    if (member.id === activeOperator.id) {
      return showToast('No puedes desactivar tu propio usuario activo', 'warning');
    }
    setTogglingId(member.id);
    try {
      const nextActive = member.activo === false;
      await updateDoc(getDocRef('staff', member.id), { activo: nextActive });
      logSystemActivity({
        operator: activeOperator,
        accion: 'USUARIO_ESTADO',
        categoria: 'USUARIOS',
        descripcion: `${member.nombre} ${nextActive ? 'reactivado' : 'desactivado'}`,
        referenciaId: member.id,
        config
      });
      showToast(
        nextActive ? `${member.nombre} reactivado` : `${member.nombre} desactivado`
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'Error cambiando estado del usuario'), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteDeactivatedUser = async () => {
    const member = confirmDeleteUser;
    if (!member) return;
    if (member.id === activeOperator.id) {
      return showToast('No puedes eliminar tu propio usuario activo', 'warning');
    }
    if (member.activo !== false) {
      return showToast('Desactiva primero al usuario antes de eliminarlo definitivamente', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      batch.delete(getDocRef('staff', member.id));
      batch.delete(getDocRef('courierLocations', member.id));
      batch.set(doc(getColRef('movements')), {
        consecutivo: nextConsecutivo('DEL'),
        tipo: 'ELIMINACION_USUARIO',
        descripcion: `Eliminación de usuario desactivado ${member.nombre} (${member.rol}) [UID: ${member.id}]`,
        monto: 0,
        costoReposicion: 0,
        montoOperativo: 0,
        montoUtilidad: 0,
        medioPago: 'Sistema',
        usuario: activeOperator.nombre,
        rol: 'Administrador',
        fecha: nowIso,
        referenciaId: member.id
      });
      batch.set(
        doc(getColRef('activityLogs')),
        buildActivityLogPayload({
          operator: activeOperator,
          accion: 'USUARIO_ELIMINADO',
          categoria: 'USUARIOS',
          descripcion: `Usuario desactivado eliminado: ${member.nombre} (${member.rol})`,
          referenciaId: member.id,
          config,
          fecha: nowIso
        })
      );
      await batch.commit();
      setConfirmDeleteUser(null);
      showToast(
        `Usuario ${member.nombre} eliminado del ERP (si deseas borrar su correo, hazlo en Firebase Console → Authentication)`,
        'warning'
      );
    } catch (err) {
      console.error(err);
      showToast(formatFirestoreError(err, 'No fue posible eliminar el usuario desactivado', 'Eliminar usuario'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Usuarios y Roles</h2>
          <p className="text-sm text-slate-400">
            Administra el acceso por rol (Administrador, Despachador y Domiciliario)
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-purple-600 to-orange-500 text-white text-xs font-bold rounded-xl"
        >
          <Plus className="w-4 h-4" /> Vincular Usuario
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {staff.map((s) => {
          const isActive = s.activo !== false;
          const isToggling = togglingId === s.id;
          return (
            <div
              key={s.id}
              className={`bg-[#0f1229] p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                isActive ? 'border-purple-500/25' : 'border-rose-500/25 opacity-60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-bold text-white truncate">{s.nombre}</h4>
                  <span className="inline-block mt-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300">
                    {s.rol}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyUid(s.id)}
                  title="Copiar UID"
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-purple-200 bg-[#161a38] px-2 py-1 rounded-lg max-w-[140px]"
                >
                  <span className="truncate">{s.id}</span>
                  {copiedId === s.id ? (
                    <Check className="w-3 h-3 shrink-0 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 shrink-0" />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-purple-500/15">
                <span
                  className={`text-xs font-semibold ${
                    isActive ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isActive ? '● Activo' : '● Desactivado'}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setForm(s);
                      setModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#161a38] text-slate-300 hover:text-white text-xs font-semibold"
                  >
                    Editar
                  </button>
                  {!isActive && s.id !== activeOperator.id && (
                    <button
                      type="button"
                      disabled={isToggling || saving}
                      onClick={() => setConfirmDeleteUser(s)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 text-rose-200 border border-rose-500/40 hover:bg-rose-600/35 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                      title="Eliminar usuario desactivado del sistema"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Eliminar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isToggling || saving}
                    onClick={() => toggleActive(s)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${
                      isActive
                        ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {isToggling ? '...' : isActive ? 'Desactivar' : 'Activar'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={form.id ? 'Editar Usuario' : 'Vincular Usuario'}
      >
        <form onSubmit={handleSaveUser} className="space-y-3">
          <div>
            <label className="text-xs text-slate-400 block mb-1">Nombre</label>
            <input
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              required
              placeholder="Ej: David, Sofía..."
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            />
          </div>
          {!form.id && (
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                UID de Firebase Authentication
              </label>
              <input
                value={form.uid || ''}
                onChange={(e) => setForm({ ...form, uid: e.target.value.trim() })}
                required
                placeholder="UID del usuario creado en Firebase"
                className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white font-mono"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Crea primero la cuenta en Firebase Console → Authentication → Users.
              </p>
            </div>
          )}
          <div>
            <label className="text-xs text-slate-400 block mb-1">Rol</label>
            <select
              value={form.rol}
              onChange={(e) => setForm({ ...form, rol: e.target.value })}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option>Domiciliario</option>
              <option>Despachador</option>
              <option>Administrador</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded-xl"
          >
            {saving ? 'Guardando...' : 'Guardar Usuario'}
          </button>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={!!confirmDeleteUser}
        onClose={() => !saving && setConfirmDeleteUser(null)}
        onConfirm={handleDeleteDeactivatedUser}
        title="Eliminar Usuario Desactivado"
        message={`¿Eliminar definitivamente del ERP al usuario desactivado "${confirmDeleteUser?.nombre || ''}" (${confirmDeleteUser?.rol || ''})? Los pedidos y movimientos históricos conservarán su referencia y auditoría. Si deseas impedir también futuros inicios de sesión, elimina su correo en Firebase Console → Authentication.`}
        confirmLabel="Sí, Eliminar Usuario"
        busy={saving}
      />
    </div>
  );
}
