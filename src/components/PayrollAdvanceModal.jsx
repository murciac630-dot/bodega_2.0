import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, HandCoins, Info } from 'lucide-react';
import { addDoc } from 'firebase/firestore';
import { Modal } from './ui';
import { getColRef } from '../firebase';
import {
  buildPayrollAdvanceMovementPayload,
  formatCOP,
  formatFirestoreError,
  getPayrollAdvancePendingBalance,
  getPendingPayrollAdvances,
  staffHasRole
} from '../utils';
import { logSystemActivity } from '../utils/activityLog';

const resolveDefaultRoleForEmployee = (employee, preferredRole) => {
  if (!employee) return 'GENERAL';
  const isDom = staffHasRole(employee, 'Domiciliario');
  const isDesp = staffHasRole(employee, 'Despachador');
  const upperPref = String(preferredRole || '').toUpperCase();
  if (upperPref === 'DOMICILIARIO' && isDom) return 'DOMICILIARIO';
  if (upperPref === 'DESPACHADOR' && isDesp) return 'DESPACHADOR';
  if (isDom) return 'DOMICILIARIO';
  if (isDesp) return 'DESPACHADOR';
  return 'GENERAL';
};

export default function PayrollAdvanceModal({
  isOpen,
  onClose,
  staff = [],
  movements = [],
  initialEmployeeId = '',
  initialRolNomina = '',
  accruedByKey = {},
  config,
  activeOperator,
  showToast
}) {
  const employees = useMemo(
    () =>
      staff
        .filter((member) => member && member.id && member.uid === member.id)
        .sort((a, b) => {
          const activeDiff = (b.activo === false ? 0 : 1) - (a.activo === false ? 0 : 1);
          if (activeDiff !== 0) return activeDiff;
          return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
        }),
    [staff]
  );

  const [employeeId, setEmployeeId] = useState('');
  const [rolNomina, setRolNomina] = useState('DOMICILIARIO');
  const [monto, setMonto] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo');
  const [notas, setNotas] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const chosen =
      employees.find((e) => e.id === initialEmployeeId) ||
      employees.find((e) =>
        initialRolNomina === 'DESPACHADOR'
          ? staffHasRole(e, 'Despachador')
          : initialRolNomina === 'DOMICILIARIO'
            ? staffHasRole(e, 'Domiciliario')
            : true
      ) ||
      employees[0] ||
      null;

    setEmployeeId(chosen?.id || '');
    setRolNomina(resolveDefaultRoleForEmployee(chosen, initialRolNomina));
    setMonto('');
    setMedioPago('Efectivo');
    setNotas('');
  }, [isOpen, initialEmployeeId, initialRolNomina, employees]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === employeeId) || null,
    [employees, employeeId]
  );

  const hasDomRole = selectedEmployee ? staffHasRole(selectedEmployee, 'Domiciliario') : false;
  const hasDespRole = selectedEmployee ? staffHasRole(selectedEmployee, 'Despachador') : false;
  const hasBothPayrollRoles = hasDomRole && hasDespRole;

  const handleEmployeeChange = (nextId) => {
    setEmployeeId(nextId);
    const nextEmp = employees.find((e) => e.id === nextId) || null;
    setRolNomina(resolveDefaultRoleForEmployee(nextEmp, initialRolNomina));
  };

  const employeePendingAdvances = useMemo(() => {
    if (!selectedEmployee) return [];
    return getPendingPayrollAdvances({
      movements,
      employeeId: selectedEmployee.id,
      rolNomina: rolNomina === 'GENERAL' ? null : rolNomina
    });
  }, [movements, selectedEmployee, rolNomina]);

  const currentPendingAdvancesTotal = useMemo(
    () =>
      employeePendingAdvances.reduce(
        (sum, adv) => sum + getPayrollAdvancePendingBalance(adv),
        0
      ),
    [employeePendingAdvances]
  );

  const accruedGross = selectedEmployee
    ? Math.max(0, Number(accruedByKey[`${selectedEmployee.id}:${rolNomina}`]) || 0)
    : 0;
  const availableNet = Math.max(0, accruedGross - currentPendingAdvancesTotal);
  const parsedAmount = Math.max(0, Math.round(Number(monto) || 0));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!selectedEmployee) {
      return showToast?.('Selecciona un empleado', 'warning');
    }
    if (parsedAmount <= 0) {
      return showToast?.('Ingresa un monto mayor a cero para el abono o adelanto', 'warning');
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const payload = buildPayrollAdvanceMovementPayload({
        employee: selectedEmployee,
        rolNomina,
        monto: parsedAmount,
        medioPago,
        notas,
        operator: activeOperator,
        nowIso
      });
      const movRef = await addDoc(getColRef('movements'), payload);

      logSystemActivity({
        operator: activeOperator,
        accion: 'ADELANTO_NOMINA',
        categoria: 'NOMINA',
        descripcion: `Abono / adelanto ${payload.consecutivo} a ${selectedEmployee.nombre} (${
          rolNomina === 'DESPACHADOR'
            ? 'Despachador'
            : rolNomina === 'DOMICILIARIO'
              ? 'Domiciliario'
              : 'Empleado'
        }): ${formatCOP(parsedAmount)} (${medioPago})${notas.trim() ? ` · ${notas.trim()}` : ''}`,
        referenciaId: movRef.id,
        referenciaCodigo: payload.consecutivo,
        config,
        fecha: nowIso
      });

      showToast?.(
        `Abono de ${formatCOP(parsedAmount)} registrado a ${selectedEmployee.nombre} (${payload.consecutivo})`
      );
      onClose?.();
    } catch (err) {
      console.error(err);
      showToast?.(
        formatFirestoreError(err, 'No fue posible registrar el abono o adelanto'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !saving && onClose?.()}
      title="Registrar Abono / Adelanto de Nómina"
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">Empleado</label>
          <select
            value={employeeId}
            onChange={(e) => handleEmployeeChange(e.target.value)}
            required
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          >
            {employees.length === 0 ? (
              <option value="">No hay empleados registrados</option>
            ) : (
              employees.map((emp) => {
                const rolesText = Array.isArray(emp.roles) && emp.roles.length
                  ? emp.roles.join(' / ')
                  : emp.rol || 'Personal';
                return (
                  <option key={emp.id} value={emp.id}>
                    {emp.nombre} · {rolesText}
                    {emp.activo === false ? ' (Desactivado)' : ''}
                  </option>
                );
              })
            )}
          </select>
        </div>

        {hasBothPayrollRoles && (
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1.5">
              Descontar de la nómina de:
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRolNomina('DOMICILIARIO')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                  rolNomina === 'DOMICILIARIO'
                    ? 'bg-purple-600/35 border-purple-400 text-white'
                    : 'bg-[#161a38] border-purple-500/20 text-slate-400 hover:text-white'
                }`}
              >
                Domiciliario
              </button>
              <button
                type="button"
                onClick={() => setRolNomina('DESPACHADOR')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                  rolNomina === 'DESPACHADOR'
                    ? 'bg-purple-600/35 border-purple-400 text-white'
                    : 'bg-[#161a38] border-purple-500/20 text-slate-400 hover:text-white'
                }`}
              >
                Despachador ($/h)
              </button>
            </div>
          </div>
        )}

        {selectedEmployee && (
          <div className="bg-[#161a38] border border-purple-500/25 rounded-xl p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between text-slate-300">
              <span>Nómina destino:</span>
              <span className="font-bold text-purple-200">
                {rolNomina === 'DOMICILIARIO'
                  ? 'Domiciliario (Semanal)'
                  : rolNomina === 'DESPACHADOR'
                    ? 'Despachador (Por horas)'
                    : 'Personal General'}
              </span>
            </div>
            {rolNomina !== 'GENERAL' && (
              <div className="flex items-center justify-between text-slate-300">
                <span>Acumulado actual sin liquidar:</span>
                <span className="font-bold text-white">{formatCOP(accruedGross)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-300">
              <span>Adelantos previos sin descontar:</span>
              <span className="font-bold text-amber-300">
                {formatCOP(currentPendingAdvancesTotal)}
              </span>
            </div>
            {rolNomina !== 'GENERAL' && (
              <div className="flex items-center justify-between border-t border-purple-500/15 pt-1.5">
                <span className="text-slate-300 font-semibold">Saldo neto actual acumulado:</span>
                <span className="font-black text-emerald-300">{formatCOP(availableNet)}</span>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-400">Monto del Abono ($)</label>
              {availableNet > 0 && (
                <button
                  type="button"
                  onClick={() => setMonto(String(availableNet))}
                  className="text-[11px] font-bold text-orange-300 hover:text-orange-200"
                >
                  Saldo ({formatCOP(availableNet)})
                </button>
              )}
            </div>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder="Ej: 50000"
              required
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm font-bold text-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Medio de Pago</label>
            <select
              value={medioPago}
              onChange={(e) => setMedioPago(e.target.value)}
              className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
            >
              <option value="Efectivo">Efectivo</option>
              <option value="Transferencia">Transferencia</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-1">
            Concepto / Notas (Opcional)
          </label>
          <input
            type="text"
            maxLength={500}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Ej: Adelanto mitad de semana, abono transporte..."
            className="w-full p-2.5 bg-[#161a38] border border-purple-500/25 rounded-xl text-sm text-white"
          />
        </div>

        {rolNomina !== 'GENERAL' && parsedAmount > availableNet && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2">
            <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>
              Este adelanto supera el saldo neto acumulado actual ({formatCOP(availableNet)}). Se
              registrará igual y el excedente ({formatCOP(parsedAmount - availableNet)}) quedará
              pendiente para descontar en las próximas liquidaciones.
            </span>
          </div>
        )}

        <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3 text-xs text-slate-200 flex items-start gap-2">
          <Banknote className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          <span>
            El abono saldrá hoy de la <strong>Bolsa Operativa</strong> como{' '}
            <strong>Gasto Operativo (Nómina / Adelanto)</strong> y se descontará automáticamente al
            liquidar al empleado, sin duplicar el gasto en caja.
          </span>
        </div>

        <button
          type="submit"
          disabled={saving || !selectedEmployee || parsedAmount <= 0}
          className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-white font-extrabold rounded-xl inline-flex items-center justify-center gap-2 transition"
        >
          <HandCoins className="w-4 h-4" />
          {saving
            ? 'Registrando abono...'
            : parsedAmount > 0
              ? `Confirmar Abono (${formatCOP(parsedAmount)})`
              : 'Confirmar Abono / Adelanto'}
        </button>
      </form>
    </Modal>
  );
}
