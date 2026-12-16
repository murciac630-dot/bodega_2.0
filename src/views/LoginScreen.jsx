import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Truck
} from 'lucide-react';
import { FercoLogo } from '../components/ui';
import { isFirebaseConfigured } from '../firebase';
import { formatFirestoreError } from '../utils';

const ROLE_META = {
  Administrador: {
    icon: ShieldCheck,
    description: 'Panel financiero, caja, proveedores, usuarios y configuración'
  },
  Despachador: {
    icon: ShoppingCart,
    description: 'Despachos POS, seguimiento de entregas, clientes y cobro de créditos'
  },
  Domiciliario: {
    icon: Truck,
    description: 'Mis entregas asignadas, ruta GPS y horario semanal'
  }
};

export default function LoginScreen({
  user,
  ownProfile,
  assignedRoles = [],
  profileError,
  sessionNotice,
  roleSwitchBusy = false,
  onLogin,
  onSelectRole,
  onResetPassword,
  onLogout,
  showToast
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [chosenRole, setChosenRole] = useState('');

  useEffect(() => {
    if (!user || assignedRoles.length === 0) {
      setChosenRole('');
      return;
    }
    setChosenRole((prev) => {
      if (prev && assignedRoles.includes(prev)) return prev;
      if (ownProfile?.rol && assignedRoles.includes(ownProfile.rol)) return ownProfile.rol;
      return assignedRoles[0];
    });
  }, [user, assignedRoles, ownProfile?.rol]);

  const submit = async (event) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      return showToast('Ingresa correo y contraseña', 'warning');
    }
    setBusy(true);
    try {
      await onLogin(email, password);
      setPassword('');
    } catch (err) {
      console.error('Error de inicio de sesión:', err);
      showToast(formatFirestoreError(err, 'No fue posible iniciar sesión'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      return showToast('Escribe tu correo electrónico para recuperar la contraseña', 'warning');
    }
    setResetBusy(true);
    try {
      await onResetPassword(cleanEmail);
      showToast(`Correo de recuperación enviado a ${cleanEmail}`);
    } catch (err) {
      console.error('Error enviando recuperación:', err);
      showToast(formatFirestoreError(err, 'No fue posible enviar el correo de recuperación'), 'error');
    } finally {
      setResetBusy(false);
    }
  };

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      showToast('UID copiado al portapapeles');
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      showToast('Copia manualmente el UID mostrado en pantalla', 'warning');
    }
  };

  const renderProfileIssue = () => {
    if (profileError) {
      return (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-2">
          <p className="font-bold flex items-center gap-1.5 text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0" /> Error consultando tu perfil en Firestore
          </p>
          <p>{formatFirestoreError(profileError, 'No se pudo verificar el perfil en Firestore.')}</p>
          <p className="text-rose-300/80">
            Verifica que publicaste <code className="font-mono">firestore.rules</code> en el proyecto{' '}
            <code className="font-mono">bodega-2-6e45e</code>.
          </p>
        </div>
      );
    }

    if (ownProfile && ownProfile.activo === false) {
      return (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1">
          <p className="font-bold text-amber-300">Perfil desactivado</p>
          <p>
            Tu perfil (<span className="font-semibold">{ownProfile.nombre}</span>) se encuentra
            desactivado en Firestore. Solicita al administrador reactivarlo.
          </p>
        </div>
      );
    }

    if (ownProfile) {
      return (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1">
          <p className="font-bold text-amber-300">Perfil incompleto o rol inválido</p>
          <p>
            El documento <code className="font-mono">staff/{user.uid}</code> debe tener{' '}
            <code className="font-mono">uid == &quot;{user.uid}&quot;</code> y un{' '}
            <code className="font-mono">rol</code> válido (<code className="font-mono">Administrador</code>,{' '}
            <code className="font-mono">Despachador</code> o <code className="font-mono">Domiciliario</code>).
          </p>
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-2.5">
        <p className="font-bold text-amber-300">Cuenta autenticada sin perfil en Firestore</p>
        <p>
          Tu usuario (<span className="font-semibold">{user.email}</span>) ya existe en Firebase
          Authentication, pero aún no tiene perfil autorizado en la colección{' '}
          <code className="font-mono text-purple-200">staff/{user.uid}</code>.
        </p>
        <div className="bg-[#070812]/80 border border-purple-500/25 rounded-lg p-2.5 flex items-center justify-between gap-2">
          <code className="text-[11px] font-mono text-purple-200 truncate">{user.uid}</code>
          <button
            type="button"
            onClick={handleCopyUid}
            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-purple-600/30 hover:bg-purple-600/50 text-purple-100 text-[11px] font-semibold"
          >
            {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedUid ? 'Copiado' : 'Copiar UID'}
          </button>
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          Si estás configurando el primer Administrador, crea en Firestore el documento{' '}
          <code className="font-mono text-orange-300">staff/{user.uid}</code> con los campos{' '}
          <code className="font-mono">uid</code>, <code className="font-mono">nombre</code>,{' '}
          <code className="font-mono">rol: &quot;Administrador&quot;</code> y{' '}
          <code className="font-mono">activo: true</code>.
        </p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#070812] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="w-full max-w-md bg-[#0f1229]/95 border border-purple-500/25 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10">
        <FercoLogo size="lg" showText centered />
        {!isFirebaseConfigured ? (
          <div className="mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            Firebase no está configurado. Verifica las variables en <code className="font-mono">src/firebase.js</code>.
          </div>
        ) : user && assignedRoles.length > 0 && !profileError && ownProfile?.activo !== false ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!chosenRole || !assignedRoles.includes(chosenRole)) {
                return showToast('Selecciona un perfil para ingresar', 'warning');
              }
              onSelectRole?.(chosenRole);
            }}
            className="mt-6 space-y-4"
          >
            <div className="text-center space-y-1">
              <p className="text-sm font-extrabold text-white">
                Hola, {ownProfile?.nombre || user.email}
              </p>
              <p className="text-xs text-slate-400">
                Selecciona 1 perfil de tu lista configurada para iniciar sesión:
              </p>
            </div>

            <div className="space-y-2.5" role="radiogroup" aria-label="Perfiles disponibles">
              {assignedRoles.map((role) => {
                const meta = ROLE_META[role] || ROLE_META.Domiciliario;
                const Icon = meta.icon;
                const selected = chosenRole === role;
                return (
                  <label
                    key={role}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl border-2 cursor-pointer transition select-none ${
                      selected
                        ? 'bg-gradient-to-r from-purple-600/25 to-orange-500/15 border-purple-400 text-white shadow-lg shadow-purple-900/25'
                        : 'bg-[#161a38] border-purple-500/20 text-slate-300 hover:border-purple-400/50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="session-role"
                      value={role}
                      checked={selected}
                      onChange={() => setChosenRole(role)}
                      disabled={roleSwitchBusy}
                      className="mt-1 accent-orange-500 w-4 h-4 shrink-0"
                    />
                    <div
                      className={`p-2 rounded-xl shrink-0 ${
                        selected
                          ? 'bg-purple-500/30 text-orange-300'
                          : 'bg-[#0f1229] text-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold leading-tight">{role}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {meta.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={roleSwitchBusy || !chosenRole}
              className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-60 text-white font-extrabold rounded-xl shadow-lg shadow-purple-900/30 transition"
            >
              {roleSwitchBusy
                ? 'Activando perfil...'
                : `Ingresar como ${chosenRole || 'usuario'}`}
            </button>

            <button
              type="button"
              disabled={roleSwitchBusy}
              onClick={onLogout}
              className="w-full py-2.5 bg-[#161a38] hover:bg-rose-600/20 border border-rose-500/30 text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" /> Cambiar de cuenta / Cerrar sesión
            </button>
          </form>
        ) : user ? (
          <div className="mt-6 space-y-4">
            {renderProfileIssue()}
            <button
              type="button"
              onClick={onLogout}
              className="w-full py-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" /> Cerrar sesión
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-7 space-y-4">
            {sessionNotice && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{sessionNotice}</span>
              </div>
            )}
            <div>
              <label htmlFor="login-email" className="block text-xs text-slate-400 mb-1.5">
                Correo electrónico
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full p-3 bg-[#161a38] border border-purple-500/30 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                placeholder="usuario@empresa.com"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs text-slate-400 mb-1.5">
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full p-3 pr-11 bg-[#161a38] border border-purple-500/30 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                  placeholder="Contraseña"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-orange-500 hover:from-purple-500 hover:to-orange-400 disabled:opacity-60 text-white font-bold rounded-xl shadow-lg shadow-purple-900/30 transition"
            >
              {busy ? 'Validando...' : 'Ingresar al sistema'}
            </button>
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={handlePasswordReset}
                disabled={resetBusy}
                className="inline-flex items-center gap-1.5 text-xs text-purple-300 hover:text-orange-300 disabled:opacity-50 transition"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {resetBusy ? 'Enviando enlace...' : '¿Olvidaste tu contraseña?'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 text-center">
              Sesión protegida en memoria: se cierra automáticamente al refrescar, cerrar el navegador o por inactividad.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
