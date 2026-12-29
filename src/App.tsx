/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogistikaProvider, useLogistika } from './context/LogistikaContext';
import { Tienda } from './views/Tienda';
import { Compras } from './views/Compras';
import { Logistica } from './views/Logistica';
import { Admin } from './views/Admin';
import { Chofer } from './views/Chofer';
import { FotoTicket } from './views/FotoTicket';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { LogistikaAcceso } from './types';
import {
  Shield,
  ShoppingBag,
  Truck,
  AppWindow,
  UserCheck,
  Camera,
  LogOut,
  RefreshCw,
  Lock,
  Mail,
  KeyRound,
  AlertTriangle,
  ShieldOff,
  Loader2
} from 'lucide-react';
import Swal from 'sweetalert2';

type AppModuleView = 'TIENDA' | 'COMPRAS' | 'LOGISTICA' | 'ADMIN' | 'CHOFER' | 'FOTO_TICKET';

const TIENDA_RH_REVERSE: Record<string, string> = {
  b6: 'BODEGA',
  b8: 'FERREKASA',
  b4: 'PANEL CUAJIMALPA',
  b5: 'PANEL NAVIDAD',
  b12: 'PLOMERIA',
  b0: 'TEKNO CUAJIMALPA',
  'ts-interlomas': 'TEKNO INTERLOMAS',
  b2: 'TEKNO LEON',
  b1: 'TEKNO METEPEC'
};

interface AuthenticatedShellProps {
  session: Session;
  acceso: LogistikaAcceso;
  onSignOut: () => Promise<void>;
}

function AuthenticatedShell({ session, acceso, onSignOut }: AuthenticatedShellProps) {
  const {
    tiendas,
    choferes,
    sucursalesActivas,
    choferesActivos,
    isRefreshing,
    lastSyncedAt,
    syncError,
    autoRefreshSec,
    setAutoRefreshSec,
    refrescarDatos,
    initialDataLoaded
  } = useLogistika();

  const rol = String(acceso.rol || '').toLowerCase() as LogistikaAcceso['rol'];
  const isAdmin = rol === 'admin';

  // If URL carries ?crm_client_id=..., open Tienda module automatically for authorized roles
  const hasCrmParam = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return Boolean(params.get('crm_client_id'));
    } catch {
      return false;
    }
  }, []);

  const defaultView: AppModuleView = useMemo(() => {
    if (rol === 'chofer') return 'CHOFER';
    if (rol === 'compras') return 'COMPRAS';
    if (rol === 'tienda') return 'TIENDA';
    if (rol === 'logistica') return 'LOGISTICA';
    if (rol === 'admin') return hasCrmParam ? 'TIENDA' : 'LOGISTICA';
    return 'LOGISTICA';
  }, [rol, hasCrmParam]);

  const [currentView, setCurrentView] = useState<AppModuleView>(defaultView);

  useEffect(() => {
    if (!isAdmin) {
      setCurrentView(defaultView);
    }
  }, [isAdmin, defaultView]);

  const resolvedStoreName = useMemo(() => {
    if (rol !== 'tienda') return undefined;
    const rh = String(acceso.sucursal_rh_id || '').trim().toLowerCase();
    if (rh) {
      const fromActivas = sucursalesActivas.find(s => (s.rh_id || '').toLowerCase() === rh);
      if (fromActivas?.nombre) return fromActivas.nombre.toUpperCase();
      const fromTiendas = tiendas.find(t => (t.rhId || '').toLowerCase() === rh);
      if (fromTiendas?.nombre) return fromTiendas.nombre.toUpperCase();
      if (TIENDA_RH_REVERSE[rh]) return TIENDA_RH_REVERSE[rh];
    }
    return (acceso.sucursal_nombre || acceso.sucursal_rh_id || '').toUpperCase() || undefined;
  }, [rol, acceso, sucursalesActivas, tiendas]);

  const resolvedDriverName = useMemo(() => {
    if (rol !== 'chofer') return undefined;
    const rh = String(acceso.empleado_rh_id || '').trim().toLowerCase();
    if (rh) {
      const fromActivos = choferesActivos.find(c => (c.rh_id || '').toLowerCase() === rh);
      if (fromActivos?.nombre) return fromActivos.nombre;
      const fromChoferes = choferes.find(
        c => (c.rhId || '').toLowerCase() === rh || (c.origenId || '').toLowerCase() === rh || (c.id || '').toLowerCase() === rh
      );
      if (fromChoferes?.nombre) return fromChoferes.nombre;
    }
    return acceso.nombre || acceso.empleado_rh_id || undefined;
  }, [rol, acceso, choferesActivos, choferes]);

  const handleManualRefresh = async () => {
    const ok = await refrescarDatos();
    if (!ok) {
      Swal.fire({
        icon: 'warning',
        title: 'No se pudo actualizar',
        text: 'Verifica tu conexión o permisos e intenta nuevamente.',
        background: '#0d1b2a',
        color: '#fff',
        confirmButtonColor: '#0ea5e9'
      });
    }
  };

  const handleLogoutClick = async () => {
    const res = await Swal.fire({
      title: '¿Cerrar sesión?',
      text: `Se cerrará la sesión de ${session.user.email || 'este usuario'}.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Cerrar sesión',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e11d48',
      background: '#0d1b2a',
      color: '#fff'
    });
    if (res.isConfirmed) {
      await onSignOut();
    }
  };

  const lastSyncLabel = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

  const moduleBadgeText =
    rol === 'admin'
      ? 'ADMIN'
      : rol === 'tienda'
        ? `TIENDA${resolvedStoreName ? ` · ${resolvedStoreName}` : ''}`
        : rol === 'chofer'
          ? `CHOFER${resolvedDriverName ? ` · ${resolvedDriverName}` : ''}`
          : rol.toUpperCase();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-teal-500 selection:text-white">
      {/* Top Brand Header */}
      <header className="bg-slate-900 border-b border-slate-800 shrink-0 sticky top-0 z-40 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Logistika" className="w-8 h-8 rounded-lg object-contain bg-slate-950 p-0.5 border border-slate-800" />
            <div>
              <h1 className="text-base sm:text-lg font-black tracking-wider text-white font-mono flex items-center gap-1.5">
                LOGISTIKA
                <span className="text-[10px] bg-teal-500/20 text-teal-400 border border-teal-800 px-1.5 py-0.5 rounded font-sans tracking-normal">
                  v3.0
                </span>
              </h1>
              <p className="text-[11px] text-slate-400 truncate max-w-[260px] sm:max-w-none">
                {session.user.email} · {moduleBadgeText}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 text-[11px] bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-slate-800 text-slate-300">
              <span className="text-slate-400">Auto:</span>
              <select
                value={autoRefreshSec}
                onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
                aria-label="Intervalo de actualización automática"
                className="bg-transparent text-teal-300 font-bold focus:outline-none cursor-pointer"
              >
                <option value={0} className="bg-slate-900">Manual</option>
                <option value={30} className="bg-slate-900">30s</option>
                <option value={60} className="bg-slate-900">60s</option>
                <option value={120} className="bg-slate-900">2m</option>
              </select>
              <span className="hidden md:inline text-slate-600">|</span>
              <span className="hidden md:inline text-slate-400 font-mono text-[10px]">{lastSyncLabel}</span>
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-teal-300 border border-slate-700 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold transition cursor-pointer"
              title="Actualizar datos desde Supabase"
            >
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            <button
              type="button"
              onClick={handleLogoutClick}
              className="p-2 bg-slate-800 hover:bg-rose-950/40 text-rose-400 border border-slate-700 hover:border-rose-800 rounded-lg flex items-center justify-center transition cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </header>

      {/* Module Selector (ONLY visible for admin role) */}
      {isAdmin && (
        <nav className="bg-slate-900 border-b border-slate-800/80 shrink-0 sticky top-[64px] z-30 overflow-x-auto select-none no-scrollbar">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex space-x-1 py-2">
              {([
                { id: 'TIENDA', label: 'Tienda', icon: AppWindow },
                { id: 'COMPRAS', label: 'Compras', icon: ShoppingBag },
                { id: 'LOGISTICA', label: 'Logística', icon: Truck },
                { id: 'ADMIN', label: 'Admin', icon: Shield },
                { id: 'CHOFER', label: 'Chofer', icon: UserCheck },
                { id: 'FOTO_TICKET', label: 'Foto Ticket', icon: Camera }
              ] as const).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCurrentView(id)}
                  className={`flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition shrink-0 cursor-pointer ${
                    currentView === id
                      ? 'bg-teal-600 text-white shadow shadow-teal-900/40'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </nav>
      )}

      {/* Sync error banner */}
      {syncError && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="bg-rose-950/50 border border-rose-800 text-rose-200 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertTriangle size={15} className="text-rose-400 shrink-0" />
              Error de sincronización: {syncError}
            </span>
            <button
              type="button"
              onClick={handleManualRefresh}
              className="px-2.5 py-1 rounded-lg bg-rose-900/60 hover:bg-rose-800 text-white font-bold cursor-pointer shrink-0"
            >
              Reintentar
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {!initialDataLoaded ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 size={28} className="animate-spin text-teal-400" />
            <p className="text-xs font-semibold">Cargando datos operativos de Logistika...</p>
          </div>
        ) : (
          <div className="animate-view-fade">
            {currentView === 'TIENDA' && <Tienda lockedStore={resolvedStoreName} />}
            {currentView === 'COMPRAS' && <Compras />}
            {currentView === 'LOGISTICA' && <Logistica />}
            {currentView === 'ADMIN' && isAdmin && <Admin />}
            {currentView === 'CHOFER' && <Chofer lockedDriver={resolvedDriverName} />}
            {currentView === 'FOTO_TICKET' && <FotoTicket lockedStore={resolvedStoreName} />}
          </div>
        )}
      </main>

      <footer className="bg-slate-900 border-t border-slate-800/60 py-3 text-center shrink-0">
        <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
          Logistika · Conectado a CRM Master (Supabase)
        </p>
      </footer>
    </div>
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [acceso, setAcceso] = useState<LogistikaAcceso | null>(null);
  const [checkingAcceso, setCheckingAcceso] = useState(false);
  const [accesoError, setAccesoError] = useState<string | null>(null);

  // Login form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const loadMiAcceso = useCallback(async (activeSession: Session | null) => {
    if (!supabase || !activeSession) {
      setAcceso(null);
      setAccesoError(null);
      setCheckingAcceso(false);
      return;
    }
    setCheckingAcceso(true);
    setAccesoError(null);
    try {
      const { data, error } = await supabase.rpc('gtlog_mi_acceso');
      if (error) {
        setAcceso(null);
        setAccesoError(error.message);
      } else if (data && typeof data === 'object' && (data as LogistikaAcceso).activo) {
        setAcceso(data as LogistikaAcceso);
      } else {
        setAcceso(null);
      }
    } catch (err: any) {
      setAcceso(null);
      setAccesoError(err?.message || 'Error al verificar permisos de acceso.');
    } finally {
      setCheckingAcceso(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const current = data.session || null;
      setSession(current);
      setAuthReady(true);
      void loadMiAcceso(current);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      void loadMiAcceso(nextSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadMiAcceso]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setLoginError(null);
    setLoginLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });
      if (error) {
        setLoginError(
          error.message.includes('Invalid login credentials')
            ? 'Correo o contraseña incorrectos.'
            : error.message
        );
      }
    } catch (err: any) {
      setLoginError(err?.message || 'No se pudo iniciar sesión.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setAcceso(null);
    setPassword('');
    setLoginError(null);
  };

  // Unconfigured environment state
  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-amber-700/60 rounded-2xl p-6 space-y-4 text-center shadow-2xl">
          <AlertTriangle size={34} className="mx-auto text-amber-400" />
          <h1 className="text-lg font-extrabold text-white">Configuración Pendiente</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            Para conectar Logistika a Supabase CRM, configura las variables de entorno{' '}
            <code className="bg-slate-950 px-1.5 py-0.5 rounded text-teal-300">VITE_SUPABASE_URL</code> y{' '}
            <code className="bg-slate-950 px-1.5 py-0.5 rounded text-teal-300">VITE_SUPABASE_ANON_KEY</code>{' '}
            en tu entorno local o en Vercel y vuelve a cargar.
          </p>
        </div>
      </div>
    );
  }

  // Checking persisted session
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-teal-400" />
        <p className="text-xs text-slate-400 font-semibold">Verificando sesión...</p>
      </div>
    );
  }

  // Login screen (Supabase Auth email + password)
  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-teal-500 selection:text-white">
        <header className="bg-slate-900 border-b border-slate-800 shrink-0 shadow-md">
          <div className="max-w-7xl mx-auto px-4 py-3.5 flex justify-between items-center">
            <h1 className="text-base font-black tracking-wider text-white font-mono flex items-center gap-2">
              <img src="/logo.png" alt="Logistika" className="w-7 h-7 rounded-md object-contain bg-slate-950 p-0.5 border border-slate-800" />
              LOGISTIKA
              <span className="text-[10px] bg-teal-500/20 text-teal-400 border border-teal-800 px-1.5 py-0.5 rounded font-sans tracking-normal">
                CRM
              </span>
            </h1>
          </div>
        </header>

        <main className="flex-grow flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-7 shadow-2xl space-y-6">
            <div className="text-center space-y-2">
              <div className="inline-flex bg-teal-950/50 text-teal-400 border border-teal-800 p-3 rounded-2xl">
                <Lock size={22} />
              </div>
              <h2 className="text-xl font-extrabold text-white tracking-tight">Iniciar Sesión</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Accede con tu correo y contraseña corporativa. Tu sesión permanecerá activa en este dispositivo.
              </p>
            </div>

            {loginError && (
              <div className="bg-rose-950/50 border border-rose-800/80 text-rose-300 rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0 text-rose-400" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold tracking-widest text-slate-400">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="usuario@empresa.com"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 text-slate-100 rounded-xl py-3 pl-10 pr-4 text-sm focus:outline-none focus:ring-1 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold tracking-widest text-slate-400">
                  Contraseña
                </label>
                <div className="relative">
                  <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 text-slate-100 rounded-xl py-3 pl-10 pr-4 text-sm focus:outline-none focus:ring-1 focus:ring-teal-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loginLoading}
                className="w-full bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-extrabold py-3.5 tracking-wider rounded-2xl text-xs uppercase cursor-pointer shadow-lg shadow-teal-950/40 transition inline-flex items-center justify-center gap-2"
              >
                {loginLoading ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Ingresando...
                  </>
                ) : (
                  'Entrar a Logistika'
                )}
              </button>
            </form>
          </div>
        </main>

        <footer className="bg-slate-900 border-t border-slate-800/60 py-3.5 text-center text-[10px] text-slate-500">
          Logistika · Autenticación segura con Supabase Auth
        </footer>
      </div>
    );
  }

  // Verifying active role in logistika.accesos
  if (checkingAcceso) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-teal-400" />
        <p className="text-xs text-slate-400 font-semibold">Validando permisos de acceso...</p>
      </div>
    );
  }

  // Authenticated but without active row in logistika.accesos
  if (!acceso) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-7 text-center space-y-5 shadow-2xl">
          <div className="inline-flex bg-amber-950/50 text-amber-400 border border-amber-800/70 p-3 rounded-2xl">
            <ShieldOff size={28} />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-extrabold text-white">Sin Acceso Activo</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Tu cuenta <strong className="text-teal-300">{session.user.email}</strong> inició sesión correctamente, pero aún no tiene un perfil activo asignado en{' '}
              <code className="bg-slate-950 px-1.5 py-0.5 rounded text-slate-200">logistika.accesos</code>.
            </p>
            <p className="text-[11px] text-slate-400">
              Solicita al administrador que te dé de alta con tu rol correspondiente (<span className="font-mono">admin</span>, <span className="font-mono">logistica</span>, <span className="font-mono">compras</span>, <span className="font-mono">tienda</span> o <span className="font-mono">chofer</span>).
            </p>
            {accesoError && (
              <p className="text-[11px] text-rose-400 bg-rose-950/40 border border-rose-900/60 rounded-lg p-2 mt-2">
                {accesoError}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void loadMiAcceso(session)}
              className="flex-1 bg-teal-600 hover:bg-teal-500 text-white font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw size={14} /> Reintentar
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex-1 bg-slate-800 hover:bg-rose-950/50 text-rose-300 border border-slate-700 hover:border-rose-800 font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition inline-flex items-center justify-center gap-1.5"
            >
              <LogOut size={14} /> Cerrar Sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LogistikaProvider authenticatedUserId={session.user.id} initialAcceso={acceso}>
      <AuthenticatedShell session={session} acceso={acceso} onSignOut={handleSignOut} />
    </LogistikaProvider>
  );
}
