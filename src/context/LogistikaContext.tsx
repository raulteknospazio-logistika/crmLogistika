/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  Pedido,
  Recoleccion,
  ChoferConfig,
  ProveedorConfig,
  PaqueteriaConfig,
  TiendaConfig,
  LogRuta,
  HistorialEntrega,
  HistorialRecoleccion,
  KilometrajeRegistro,
  UnidadConfig,
  MantenimientoRegistro,
  CargaGasolina,
  LogistikaAcceso,
  SucursalActiva,
  ChoferActivo,
  EvidenciaMeta,
  CrmClienteLogistika,
  GastoFlotillaCrm
} from '../types';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import {
  ensureEvidencePath,
  ensureEvidencePathsArray,
  isBase64DataUrl,
  stripBase64Deep
} from '../lib/storage';

// Equivalencias oficiales aplicadas en migración Firebase -> Supabase "logistika"
const TIENDA_RH_MAP: Record<string, string> = {
  'BODEGA': 'b6',
  'FERREKASA': 'b8',
  'PANEL CUAJIMALPA': 'b4',
  'PANEL NAVIDAD': 'b5',
  'PLOMERIA': 'b12',
  'TEKNO CUAJIMALPA': 'b0',
  'TEKNO INTERLOMAS': 'ts-interlomas',
  'TEKNO LEON': 'b2',
  'TEKNO METEPEC': 'b1'
};

const TIENDA_RH_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(TIENDA_RH_MAP).map(([nombre, rh]) => [rh.toLowerCase(), nombre])
);

export const normalizeStoreKey = (val?: string | null): string => {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
};

export const matchPedidoToTienda = (
  pedido: Pick<Pedido, 'tienda' | 'sucursalRhId' | 'sucursalOriginal'>,
  tiendaNombre: string,
  tiendasList: TiendaConfig[]
): boolean => {
  const targetNorm = normalizeStoreKey(tiendaNombre);
  if (!targetNorm) return false;

  const selectedTienda = tiendasList.find(t =>
    normalizeStoreKey(t.nombre) === targetNorm ||
    (t.rhId && t.rhId.trim().toLowerCase() === targetNorm.toLowerCase())
  );

  const targetRh = (
    selectedTienda?.rhId ||
    TIENDA_RH_MAP[targetNorm] ||
    ''
  ).trim().toLowerCase();

  const pedidoRh = (
    pedido.sucursalRhId ||
    TIENDA_RH_MAP[normalizeStoreKey(pedido.tienda)] ||
    TIENDA_RH_MAP[normalizeStoreKey(pedido.sucursalOriginal)] ||
    ''
  ).trim().toLowerCase();

  if (targetRh && pedidoRh && targetRh === pedidoRh) {
    return true;
  }

  const pTiendaNorm = normalizeStoreKey(pedido.tienda);
  const pOrigNorm = normalizeStoreKey(pedido.sucursalOriginal);
  if (pTiendaNorm && pTiendaNorm === targetNorm) return true;
  if (pOrigNorm && pOrigNorm === targetNorm) return true;

  if (selectedTienda?.rhId) {
    const officialName = TIENDA_RH_REVERSE[selectedTienda.rhId.toLowerCase()];
    if (officialName) {
      const offNorm = normalizeStoreKey(officialName);
      if (pTiendaNorm === offNorm || pOrigNorm === offNorm) return true;
    }
  }

  return false;
};

const CHOFER_RH_MAP: Record<string, string> = {
  'CALIXTO': 'migracion-004',
  'FERNANDO': 'migracion-010',
  'JOSUE': 'migracion-013',
  'MARIO': 'migracion-018'
};

const CHOFER_RH_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(CHOFER_RH_MAP).map(([nombre, rh]) => [rh.toLowerCase(), nombre])
);

export const normalizeChoferKey = (val?: string | null): string => {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
};

export const matchChoferRecord = (
  item: { chofer?: string | null; choferRhId?: string | null; choferOriginal?: string | null },
  choferTarget: string,
  choferesList: ChoferConfig[]
): boolean => {
  const targetNorm = normalizeChoferKey(choferTarget);
  if (!targetNorm) return false;

  const selectedChofer = choferesList.find(c =>
    normalizeChoferKey(c.nombre) === targetNorm ||
    (c.rhId && c.rhId.trim().toLowerCase() === targetNorm.toLowerCase()) ||
    (c.origenId && normalizeChoferKey(c.origenId) === targetNorm) ||
    (c.id && c.id.trim().toLowerCase() === targetNorm.toLowerCase())
  );

  const targetRh = (
    selectedChofer?.rhId ||
    CHOFER_RH_MAP[targetNorm] ||
    ''
  ).trim().toLowerCase();

  const itemChoferNorm = normalizeChoferKey(item.chofer);
  const itemOrigNorm = normalizeChoferKey(item.choferOriginal);

  const itemRh = (
    item.choferRhId ||
    CHOFER_RH_MAP[itemChoferNorm] ||
    CHOFER_RH_MAP[itemOrigNorm] ||
    ''
  ).trim().toLowerCase();

  // 1) Coincidencia por rh_id oficial de RH/Supabase
  if (targetRh && itemRh && targetRh === itemRh) return true;

  // 2) Coincidencia exacta normalizada (sin acentos/espacios extra)
  if (itemChoferNorm && itemChoferNorm === targetNorm) return true;
  if (itemOrigNorm && itemOrigNorm === targetNorm) return true;

  if (selectedChofer?.origenId) {
    const origIdNorm = normalizeChoferKey(selectedChofer.origenId);
    if (origIdNorm && (itemChoferNorm === origIdNorm || itemOrigNorm === origIdNorm)) return true;
  }

  if (selectedChofer?.rhId) {
    const officialName = CHOFER_RH_REVERSE[selectedChofer.rhId.toLowerCase()];
    if (officialName) {
      const offNorm = normalizeChoferKey(officialName);
      if (itemChoferNorm === offNorm || itemOrigNorm === offNorm) return true;
    }
  }

  // 3) Coincidencia por primer nombre solo si no es ambiguo en el catálogo
  const getFirstToken = (s: string) => s.split(' ')[0] || '';
  const targetFirst = getFirstToken(targetNorm);
  const itemFirst = getFirstToken(itemChoferNorm || itemOrigNorm);
  if (targetFirst && itemFirst && targetFirst.length >= 3 && targetFirst === itemFirst) {
    const sameFirstDrivers = choferesList.filter(
      c => getFirstToken(normalizeChoferKey(c.nombre)) === targetFirst
    );
    if (sameFirstDrivers.length <= 1) {
      return true;
    }
  }

  return false;
};

const AUTO_REFRESH_KEY = 'logistika_auto_refresh_sec';

export interface LogistikaContextType {
  pedidos: Pedido[];
  recolecciones: Recoleccion[];
  choferes: ChoferConfig[];
  proveedores: ProveedorConfig[];
  paqueterias: PaqueteriaConfig[];
  tiendas: TiendaConfig[];
  logs: LogRuta[];
  historialEntregas: HistorialEntrega[];
  historialRecolecciones: HistorialRecoleccion[];
  kilometrajes: KilometrajeRegistro[];
  unidades: UnidadConfig[];
  mantenimientosUnidades: MantenimientoRegistro[];
  cargasGasolina: CargaGasolina[];

  // Supabase bridge state
  miAcceso: LogistikaAcceso | null;
  sucursalesActivas: SucursalActiva[];
  choferesActivos: ChoferActivo[];
  evidencias: EvidenciaMeta[];
  lastSyncedAt: Date | null;
  isRefreshing: boolean;
  syncError: string | null;
  autoRefreshSec: number;
  setAutoRefreshSec: (sec: number) => void;
  refrescarDatos: () => Promise<boolean>;
  exportarBootCompleto: () => Promise<Record<string, unknown>>;
  buscarClientesCRM: (query: string) => Promise<CrmClienteLogistika[]>;
  obtenerGastosFlotilla: () => Promise<{ rows: GastoFlotillaCrm[]; error?: string }>;
  obtenerTelefonosClientesCRM: () => Promise<string[]>;

  guardarKilometrajeHoy: (chofer: string, fecha: string, base64Foto: string, unidadId?: string, kmValue?: number) => Promise<boolean>;
  guardarUnidadFichaAdmin: (unit: UnidadConfig, previousId?: string) => Promise<{ success: boolean; error?: string; renamedLogs?: number; renamedMants?: number }>;
  guardarMantenimientoUnidad: (registro: MantenimientoRegistro, actualizarUltimoServicio?: boolean) => Promise<{ success: boolean; error?: string }>;
  eliminarMantenimientoUnidad: (id: string) => Promise<{ success: boolean; error?: string }>;
  guardarCargaGasolina: (registro: CargaGasolina) => Promise<{ success: boolean; error?: string }>;
  eliminarCargaGasolina: (id: string) => Promise<{ success: boolean; error?: string }>;
  guardarPedidoTienda: (p: Partial<Pedido> & { idTicket: string; esEdicion?: boolean; numInt?: string; entregaEnTienda?: boolean; direccionPegada?: string; captura?: string; crmClientId?: string | null }) => { success: boolean; error?: string };
  verificarTicketExistente: (tienda: string, ticket: string) => boolean;
  guardarDictamenCompras: (data: { ticket: string; estatus: string; comprasObs: string; comprasUbic: string }) => { success: boolean; error?: string };
  guardarSolicitudDesdeCompras: (data: { idRec: string; proveedor: string; direccion: string; referencias: string; material: string; fechaDisponible: string; captura?: string }) => { success: boolean; error?: string };
  crearNuevaRecoleccion: (data: Partial<Recoleccion>) => boolean;

  actualizarPedidoLogistica: (p: { id: string; chofer: string; fecha: string; estatus: string; orden: number | ''; obs?: string }) => void;
  actualizarRecoleccionLogistica: (p: { id: string; chofer: string; fecha: string; estatus: string; orden: number | ''; direccion?: string }) => void;
  guardarServicioConOrden: (p: { id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; chofer: string; fecha: string; estatus: string; orden: number | ''; obs?: string; direccion?: string }) => { ok: boolean; msg?: string; ordenFinal?: number | '' };
  asignarPaqueteriaPedido: (p: { ticket: string; paqueteriaNombre: string; paqueteriaCosto: number; paqueteriaGuia?: string; fechaEnvio: string; estatus: 'EN PAQUETERÍA' | 'PROGRAMADO' | 'FINALIZADO'; obs?: string }) => { ok: boolean; msg?: string };
  finalizarPedidoOficina: (p: { ticket: string; receptor?: string; comentario?: string; origen?: 'LOGISTICA' | 'ADMIN' }) => { ok: boolean; msg?: string };
  finalizarRecoleccionOficina: (p: { id: string; comentario?: string; origen?: 'LOGISTICA' | 'ADMIN' }) => { ok: boolean; msg?: string };
  reportarIncidenciaRecoleccionOficina: (p: { id: string; motivo: string; detalle?: string; reprogramar?: boolean; origen?: 'LOGISTICA' | 'ADMIN' }) => { ok: boolean; msg?: string };
  reportarErrorCapturaPedido: (p: { ticket: string; motivo: string; detalle?: string; origen?: 'LOGISTICA' | 'ADMIN' }) => { ok: boolean; msg?: string };

  obtenerSiguienteOrdenGlobal: (chofer: string, fecha: string) => number;
  moverOrden: (payload: { chofer: string; fecha: string; idActual: string; hojaActual: 'ENTREGAS' | 'RECOLECCIONES'; ordenSolicitado: number }) => { ok: boolean; ordenFinal: number };
  liberarOrden: (payload: { chofer: string; fecha: string; idActual: string; hojaActual: 'ENTREGAS' | 'RECOLECCIONES' }) => { ok: boolean };

  obtenerTareasChofer: (nombre: string) => Array<any>;
  actualizarEstatusChofer: (d: { id: string; hoja: 'DB_PEDIDOS' | 'DB_RECOLECCIONES'; fila?: number; nuevoEstatus: string; chofer: string; lat: number; lng: number; receptor?: string; fotos?: string[]; comentarioChofer?: string; satisfaccion?: 'ENOJADO' | 'NORMAL' | 'ALEGRE'; comentarioCliente?: string; firmaCliente?: string; incidenciaMotivo?: string; incidenciaDetalle?: string }) => string | boolean;
  subirFotoDrive: (idPedido: string, base64Data: string | string[]) => string;
  obtenerEtaParaTicket: (chofer: string, idTicket: string, targetDate: string, startingNow?: boolean) => string;

  obtenerProyeccionRuta: (nombreChofer: string, fechaFila: string, ticketStartingNow?: string) => { inicio: string; fechaConsultada: string; ruta: Array<any> };
  obtenerProyeccionRutaPorTienda: (ticket: string, tienda: string) => { ok: boolean; msg?: string; chofer?: string; fechaConsultada?: string; inicio?: string; ruta?: Array<any> };

  agregarChofer: (nombre: string) => void;
  editarChofer: (filaIdx: number, nombre: string) => void;
  eliminarChofer: (filaIdx: number) => void;

  agregarProveedor: (data: ProveedorConfig) => void;
  editarProveedor: (filaIdx: number, data: ProveedorConfig) => void;
  eliminarProveedor: (filaIdx: number) => void;

  guardarPaqueteria: (data: { id?: string; nombre: string; direccion: string; telefono: string }, previousId?: string) => Promise<{ success: boolean; error?: string }>;
  eliminarPaqueteria: (id: string) => Promise<{ success: boolean; error?: string }>;

  agregarTienda: (data: TiendaConfig) => void;
  editarTienda: (filaIdx: number, data: TiendaConfig) => void;
  eliminarTienda: (filaIdx: number) => void;

  eliminarPedidoAdmin: (ticket: string) => { success: boolean; error?: string };
  eliminarRecoleccionAdmin: (id: string) => { success: boolean; error?: string };
  modificarPedidoAdmin: (data: any) => { success: boolean; error?: string };
  modificarRecoleccionAdmin: (data: any) => { success: boolean; error?: string };

  archivarFinalizados: () => string;
  reemplazarTablaDirecta: (tabla: string, nuevosDatos: any[]) => { success: boolean; error?: string };

  initialDataLoaded: boolean;
  offlineQueue: any[];
  guardarLocalPendiente: (entrega: any) => void;
  sincronizarPendientesLocales: () => Promise<number>;
  clearOfflineQueue: () => void;
}

const LogistikaContext = createContext<LogistikaContextType | undefined>(undefined);

export const normalizarFecha = (val: string | Date | undefined): string => {
  if (!val) return '';
  if (val instanceof Date) {
    try {
      return val.toISOString().split('T')[0];
    } catch {
      return '';
    }
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const m = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const month = m[2].padStart(2, '0');
    const year = m[3];
    return `${year}-${month}-${day}`;
  }

  const m2 = s.match(/^(\d{1,2})[-\/]([A-Za-z]{3})[-\/](\d{4})/);
  if (m2) {
    const meses: { [key: string]: string } = { ene: '01', feb: '02', mar: '03', abr: '04', may: '05', jun: '06', jul: '07', ago: '08', sep: '09', oct: '10', nov: '11', dic: '12' };
    const day = m2[1].padStart(2, '0');
    const mesStr = m2[2].toLowerCase().substring(0, 3);
    const month = meses[mesStr] || '01';
    const year = m2[3];
    return `${year}-${month}-${day}`;
  }

  const parsed = Date.parse(s);
  if (!isNaN(parsed)) {
    return new Date(parsed).toISOString().split('T')[0];
  }
  return s;
};

export const getMexicoCityDateTimeStr = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map: { [key: string]: string } = {};
  parts.forEach(p => {
    map[p.type] = p.value;
  });

  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
};

export const getMexicoCityDateStr = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const map: { [key: string]: string } = {};
  parts.forEach(p => {
    map[p.type] = p.value;
  });

  return `${map.year}-${map.month}-${map.day}`;
};

export const formatedDisplayDate = (val: string | Date | undefined): string => {
  const norm = normalizarFecha(val);
  if (!norm) return '—';
  const parts = norm.split('-');
  if (parts.length === 3) {
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const idx = parseInt(parts[1]) - 1;
    return `${parts[2]}-${months[idx] ?? 'May'}-${parts[0]}`;
  }
  return norm;
};

export const formatedDisplayDateTime = (val: string | undefined): string => {
  if (!val) return '—';
  const cleanStr = val.trim();
  const tSplit = cleanStr.split(' ');
  const datePart = tSplit[0];
  const timePart = tSplit[1] || '';

  const parts = datePart.split('-');
  if (parts.length === 3) {
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const idx = parseInt(parts[1], 10) - 1;
    const formattedDate = `${parts[2]}-${months[idx] ?? 'May'}-${parts[0]}`;
    if (timePart) {
      const timePieces = timePart.split(':');
      if (timePieces.length >= 2) {
        return `${formattedDate} ${timePieces[0]}:${timePieces[1]}`;
      }
      return `${formattedDate} ${timePart}`;
    }
    return formattedDate;
  }
  return val;
};

const mockGeocode = (address: string): { latitude: number; longitude: number } => {
  const s = address.toUpperCase();
  let lat = 19.367508;
  let lng = -99.284752;

  if (s.includes('INTERLOMAS')) {
    lat = 19.3980; lng = -99.2740;
  } else if (s.includes('POLANCO')) {
    lat = 19.4326; lng = -99.2001;
  } else if (s.includes('SANTA FE')) {
    lat = 19.3587; lng = -99.2748;
  } else if (s.includes('BOSQUES')) {
    lat = 19.3956; lng = -99.2554;
  } else if (s.includes('LOMAS')) {
    lat = 19.4189; lng = -99.2274;
  } else if (s.includes('CONDESA')) {
    lat = 19.4116; lng = -99.1722;
  } else if (s.includes('NAUCALPAN')) {
    lat = 19.4785; lng = -99.2332;
  } else {
    const hash = address.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    lat += ((hash % 100) - 50) / 1000;
    lng += (((hash >> 1) % 100) - 50) / 1000;
  }
  return { latitude: lat, longitude: lng };
};

const cleanPayload = <T extends Record<string, any>>(obj: T): Record<string, any> => {
  const out: Record<string, any> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined) out[k] = v;
  });
  return stripBase64Deep(out);
};

const unpackRowDatos = <T extends Record<string, any>>(row: any, keyField: string): T => {
  if (!row || typeof row !== 'object') return {} as T;
  const datos = row.datos && typeof row.datos === 'object' ? row.datos : row;
  const origenId = row.origen_id ?? datos[keyField];
  return {
    ...datos,
    ...(origenId !== undefined && origenId !== null ? { [keyField]: String(origenId) } : {})
  } as T;
};

interface LogistikaProviderProps {
  children: React.ReactNode;
  authenticatedUserId?: string | null;
  initialAcceso?: LogistikaAcceso | null;
}

export const LogistikaProvider: React.FC<LogistikaProviderProps> = ({
  children,
  authenticatedUserId,
  initialAcceso = null
}) => {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [recolecciones, setRecolecciones] = useState<Recoleccion[]>([]);
  const [choferes, setChoferes] = useState<ChoferConfig[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorConfig[]>([]);
  const [paqueterias, setPaqueterias] = useState<PaqueteriaConfig[]>([]);
  const [tiendas, setTiendas] = useState<TiendaConfig[]>([]);
  const [logs, setLogs] = useState<LogRuta[]>([]);
  const [historialEntregas, setHistorialEntregas] = useState<HistorialEntrega[]>([]);
  const [historialRecolecciones, setHistorialRecolecciones] = useState<HistorialRecoleccion[]>([]);
  const [kilometrajes, setKilometrajes] = useState<KilometrajeRegistro[]>([]);
  const [unidades, setUnidades] = useState<UnidadConfig[]>([]);
  const [mantenimientosUnidades, setMantenimientosUnidades] = useState<MantenimientoRegistro[]>([]);
  const [cargasGasolina, setCargasGasolina] = useState<CargaGasolina[]>([]);

  const [miAcceso, setMiAcceso] = useState<LogistikaAcceso | null>(initialAcceso);
  const [sucursalesActivas, setSucursalesActivas] = useState<SucursalActiva[]>([]);
  const [choferesActivos, setChoferesActivos] = useState<ChoferActivo[]>([]);
  const [evidencias, setEvidencias] = useState<EvidenciaMeta[]>([]);
  const [initialDataLoaded, setInitialDataLoaded] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSecState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(AUTO_REFRESH_KEY);
      if (saved !== null) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 0) return parsed;
      }
    } catch {}
    return 60;
  });

  const [offlineQueue, setOfflineQueue] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('logistika_offline_queue');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (initialAcceso) setMiAcceso(initialAcceso);
  }, [initialAcceso]);

  const setAutoRefreshSec = useCallback((sec: number) => {
    const clean = Math.max(0, sec);
    setAutoRefreshSecState(clean);
    try {
      localStorage.setItem(AUTO_REFRESH_KEY, String(clean));
    } catch {}
  }, []);

  // Sync offline queue to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('logistika_offline_queue', JSON.stringify(offlineQueue));
    } catch {}
  }, [offlineQueue]);

  // Helper resolvers for Supabase extra metadata columns
  const resolveSucursalRhId = useCallback((nombreTienda?: string | null): string | null => {
    if (!nombreTienda) return null;
    const upper = nombreTienda.trim().toUpperCase();
    const match = sucursalesActivas.find(s => (s.nombre || '').trim().toUpperCase() === upper)
      || tiendas.find(t => (t.nombre || '').trim().toUpperCase() === upper);
    if (match) {
      return ('rh_id' in match ? match.rh_id : match.rhId) || TIENDA_RH_MAP[upper] || null;
    }
    return TIENDA_RH_MAP[upper] || null;
  }, [sucursalesActivas, tiendas]);

  const resolveChoferRhId = useCallback((nombreChofer?: string | null): string | null => {
    if (!nombreChofer) return null;
    const norm = normalizeChoferKey(nombreChofer);
    const lowerRaw = nombreChofer.trim().toLowerCase();
    const matchActivo = choferesActivos.find(c =>
      normalizeChoferKey(c.nombre) === norm || (c.rh_id || '').trim().toLowerCase() === lowerRaw
    );
    if (matchActivo?.rh_id) return matchActivo.rh_id;
    const matchCfg = choferes.find(c =>
      normalizeChoferKey(c.nombre) === norm ||
      (c.rhId || '').trim().toLowerCase() === lowerRaw ||
      (c.origenId && normalizeChoferKey(c.origenId) === norm)
    );
    if (matchCfg?.rhId) return matchCfg.rhId;
    if (CHOFER_RH_MAP[norm]) return CHOFER_RH_MAP[norm];
    const first = norm.split(' ')[0] || '';
    if (first.length >= 3 && CHOFER_RH_MAP[first]) return CHOFER_RH_MAP[first];
    return null;
  }, [choferesActivos, choferes]);

  const buildPedidoExtra = useCallback((p: Partial<Pedido>) => ({
    crm_client_id: p.crmClientId || null,
    chofer_rh_id: resolveChoferRhId(p.chofer),
    chofer_original: p.chofer || null,
    sucursal_rh_id: resolveSucursalRhId(p.tienda),
    sucursal_original: p.tienda || null,
    estatus: p.estatus || null
  }), [resolveChoferRhId, resolveSucursalRhId]);

  const buildRecoleccionExtra = useCallback((r: Partial<Recoleccion>) => ({
    chofer_rh_id: resolveChoferRhId(r.chofer),
    chofer_original: r.chofer || null,
    sucursal_rh_id: null,
    sucursal_original: r.solicitante || null,
    estatus: r.estatus || null
  }), [resolveChoferRhId]);

  const buildKilometrajeExtra = useCallback((k: Partial<KilometrajeRegistro>) => ({
    chofer_rh_id: resolveChoferRhId(k.chofer),
    chofer_original: k.chofer || null,
    unidad_id: k.unidadId || null
  }), [resolveChoferRhId]);

  const buildLogExtra = useCallback((l: Partial<LogRuta>) => ({
    chofer_rh_id: resolveChoferRhId(l.chofer),
    chofer_original: l.chofer || null
  }), [resolveChoferRhId]);

  const rpcUpsert = useCallback(async (
    tabla: string,
    origenId: string,
    datos: Record<string, any>,
    extra: Record<string, any> = {}
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const client = getSupabaseClient();
      const sanitizedDatos = cleanPayload(datos);
      const { error } = await client.rpc('gtlog_upsert', {
        p_tabla: tabla,
        p_origen_id: String(origenId),
        p_datos: sanitizedDatos,
        p_extra: extra
      });
      if (error) {
        console.error(`[Supabase RPC gtlog_upsert:${tabla}/${origenId}]`, error.message);
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error(`[Supabase RPC gtlog_upsert:${tabla}/${origenId}]`, msg);
      return { ok: false, error: msg };
    }
  }, []);

  const rpcDelete = useCallback(async (
    tabla: string,
    origenId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const client = getSupabaseClient();
      const { error } = await client.rpc('gtlog_delete', {
        p_tabla: tabla,
        p_origen_id: String(origenId)
      });
      if (error) {
        console.error(`[Supabase RPC gtlog_delete:${tabla}/${origenId}]`, error.message);
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error(`[Supabase RPC gtlog_delete:${tabla}/${origenId}]`, msg);
      return { ok: false, error: msg };
    }
  }, []);

  const applyBootData = useCallback((boot: any) => {
    if (!boot || typeof boot !== 'object') return;

    if (boot.mi_acceso) {
      setMiAcceso(boot.mi_acceso as LogistikaAcceso);
    }

    const rawSucActivas: SucursalActiva[] = Array.isArray(boot.sucursales_activas) ? boot.sucursales_activas : [];
    const rawChofActivos: ChoferActivo[] = Array.isArray(boot.choferes_activos) ? boot.choferes_activos : [];
    setSucursalesActivas(rawSucActivas);
    setChoferesActivos(rawChofActivos);
    setEvidencias(Array.isArray(boot.evidencias) ? boot.evidencias : []);

    // Merge tiendas + sucursales_activas
    const rawTiendas = Array.isArray(boot.tiendas) ? boot.tiendas : [];
    const tiendaByRh = new Map<string, TiendaConfig>();
    rawSucActivas.forEach((s) => {
      if (!s.rh_id) return;
      const fallbackNombre = TIENDA_RH_REVERSE[s.rh_id.toLowerCase()] || s.nombre || s.rh_id.toUpperCase();
      tiendaByRh.set(s.rh_id.toLowerCase(), {
        rhId: s.rh_id,
        nombre: (s.nombre || fallbackNombre).toUpperCase(),
        siglas: (s.siglas || '').toUpperCase(),
        direccion: (s.direccion || '').toUpperCase(),
        tipo: s.tipo || undefined
      });
    });
    rawTiendas.forEach((t: any) => {
      const rhId = String(t.rh_id || t.origen_id || '').trim();
      const key = rhId.toLowerCase();
      const existing = tiendaByRh.get(key);
      const fallbackNombre = TIENDA_RH_REVERSE[key] || t.nombre || rhId.toUpperCase();
      tiendaByRh.set(key, {
        rhId: rhId || existing?.rhId,
        nombre: String(existing?.nombre || t.nombre || fallbackNombre).toUpperCase(),
        siglas: String(t.siglas || existing?.siglas || '').toUpperCase(),
        direccion: String(t.direccion || existing?.direccion || '').toUpperCase(),
        tipo: existing?.tipo
      });
    });
    const mergedTiendas = Array.from(tiendaByRh.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
    setTiendas(mergedTiendas);

    // Merge choferes + choferes_activos
    const rawChoferes = Array.isArray(boot.choferes) ? boot.choferes : [];
    const resolveChoferLabelFromRh = (rhId?: string | null): string => {
      if (!rhId) return '';
      const rhLower = String(rhId).trim().toLowerCase();
      const fromAct = rawChofActivos.find(c => (c.rh_id || '').trim().toLowerCase() === rhLower);
      if (fromAct?.nombre) return fromAct.nombre;
      return CHOFER_RH_REVERSE[rhLower] || '';
    };

    const choferByKey = new Map<string, ChoferConfig>();
    rawChofActivos.forEach((c) => {
      if (!c.rh_id) return;
      choferByKey.set(c.rh_id.toLowerCase(), {
        id: c.rh_id,
        rhId: c.rh_id,
        nombre: c.nombre || c.rh_id,
        sucursal: c.sucursal || undefined,
        lat: c.lat ?? undefined,
        lng: c.lng ?? undefined,
        ultimaUbicacion: c.ultima_ubicacion || ''
      });
    });
    rawChoferes.forEach((c: any) => {
      const rawNombre = String(c.nombre || c.datos?.nombre || '').trim();
      const origenId = String(c.origen_id || '').trim();
      let rhId =
        String(c.rh_id || '').trim() ||
        CHOFER_RH_MAP[normalizeChoferKey(rawNombre || origenId)] ||
        '';
      if (!rhId && (rawNombre || origenId)) {
        const normRaw = normalizeChoferKey(rawNombre || origenId);
        const exactAct = rawChofActivos.find(a => normalizeChoferKey(a.nombre) === normRaw);
        if (exactAct?.rh_id) {
          rhId = exactAct.rh_id;
        } else {
          const firstRaw = normRaw.split(' ')[0] || '';
          if (firstRaw.length >= 3) {
            const firstMatches = rawChofActivos.filter(
              a => (normalizeChoferKey(a.nombre).split(' ')[0] || '') === firstRaw
            );
            if (firstMatches.length === 1 && firstMatches[0].rh_id) {
              rhId = firstMatches[0].rh_id;
            }
          }
        }
      }
      const key = (rhId || origenId).toLowerCase();
      const existing = choferByKey.get(key);
      const nombre = existing?.nombre || rawNombre || origenId || rhId;
      choferByKey.set(key, {
        id: origenId || rhId || existing?.id || nombre,
        rhId: rhId || existing?.rhId,
        origenId: origenId || existing?.origenId,
        nombre,
        sucursal: existing?.sucursal,
        lat: c.lat ?? existing?.lat ?? c.datos?.lat ?? 19.367508,
        lng: c.lng ?? existing?.lng ?? c.datos?.lng ?? -99.284752,
        ultimaUbicacion: c.ultima_ubicacion || existing?.ultimaUbicacion || c.datos?.ultimaUbicacion || ''
      });
    });
    const mergedChoferes = Array.from(choferByKey.values()).sort((a, b) =>
      String(a.nombre || a.id).localeCompare(String(b.nombre || b.id), 'es', { numeric: true })
    );
    setChoferes(mergedChoferes);

    // Pedidos
    const parsedPedidos: Pedido[] = (Array.isArray(boot.pedidos) ? boot.pedidos : []).map((row: any) => {
      const base = unpackRowDatos<Pedido>(row, 'ticket');
      const sucursalRhId = row.sucursal_rh_id ?? base.sucursalRhId ?? null;
      const sucursalOriginal = row.sucursal_original ?? base.sucursalOriginal ?? null;
      const tiendaResolved =
        (base.tienda && String(base.tienda).trim()) ||
        (sucursalOriginal && String(sucursalOriginal).trim()) ||
        (sucursalRhId ? TIENDA_RH_REVERSE[String(sucursalRhId).toLowerCase()] : '') ||
        '';
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        tienda: tiendaResolved,
        sucursalRhId,
        sucursalOriginal,
        chofer: choferResolved,
        choferRhId,
        choferOriginal,
        crmClientId: row.crm_client_id ?? base.crmClientId ?? null,
        estatus: (row.estatus || base.estatus || 'CARGADO') as Pedido['estatus']
      };
    });
    setPedidos(parsedPedidos);

    // Historial Entregas
    const parsedHistE: HistorialEntrega[] = (Array.isArray(boot.historial_entregas) ? boot.historial_entregas : []).map((row: any) => {
      const base = unpackRowDatos<HistorialEntrega>(row, 'ticket');
      const sucursalRhId = row.sucursal_rh_id ?? base.sucursalRhId ?? null;
      const sucursalOriginal = row.sucursal_original ?? base.sucursalOriginal ?? null;
      const tiendaResolved =
        (base.tienda && String(base.tienda).trim()) ||
        (sucursalOriginal && String(sucursalOriginal).trim()) ||
        (sucursalRhId ? TIENDA_RH_REVERSE[String(sucursalRhId).toLowerCase()] : '') ||
        '';
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        tienda: tiendaResolved,
        sucursalRhId,
        sucursalOriginal,
        chofer: choferResolved,
        choferRhId,
        choferOriginal,
        crmClientId: row.crm_client_id ?? base.crmClientId ?? null,
        estatus: (row.estatus || base.estatus || 'FINALIZADO') as Pedido['estatus']
      };
    });
    setHistorialEntregas(parsedHistE);

    // Recolecciones
    const parsedRecs: Recoleccion[] = (Array.isArray(boot.recolecciones) ? boot.recolecciones : []).map((row: any) => {
      const base = unpackRowDatos<Recoleccion>(row, 'id');
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        chofer: choferResolved,
        choferRhId,
        choferOriginal,
        estatus: (row.estatus || base.estatus || 'SOLICITADO') as Recoleccion['estatus']
      };
    });
    setRecolecciones(parsedRecs);

    // Historial Recolecciones
    const parsedHistR: HistorialRecoleccion[] = (Array.isArray(boot.historial_recolecciones) ? boot.historial_recolecciones : []).map((row: any) => {
      const base = unpackRowDatos<HistorialRecoleccion>(row, 'id');
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        chofer: choferResolved,
        choferRhId,
        choferOriginal,
        estatus: (row.estatus || base.estatus || 'FINALIZADO') as Recoleccion['estatus']
      };
    });
    setHistorialRecolecciones(parsedHistR);

    // Proveedores
    const parsedProveedores: ProveedorConfig[] = (Array.isArray(boot.proveedores) ? boot.proveedores : [])
      .map((row: any) => unpackRowDatos<ProveedorConfig>(row, 'nombre'))
      .sort((a: ProveedorConfig, b: ProveedorConfig) => (a.nombre || '').localeCompare(b.nombre || ''));
    setProveedores(parsedProveedores);

    // Paqueterias
    const parsedPaqueterias: PaqueteriaConfig[] = (Array.isArray(boot.paqueterias) ? boot.paqueterias : [])
      .map((row: any) => unpackRowDatos<PaqueteriaConfig>(row, 'id'))
      .sort((a: PaqueteriaConfig, b: PaqueteriaConfig) => (a.nombre || '').localeCompare(b.nombre || ''));
    setPaqueterias(parsedPaqueterias);

    // Unidades
    const parsedUnidades: UnidadConfig[] = (Array.isArray(boot.unidades) ? boot.unidades : [])
      .map((row: any) => unpackRowDatos<UnidadConfig>(row, 'id'))
      .sort((a: UnidadConfig, b: UnidadConfig) => (a.id || '').localeCompare(b.id || ''));
    setUnidades(parsedUnidades);

    // Logs
    const parsedLogs: LogRuta[] = (Array.isArray(boot.logs) ? boot.logs : []).map((row: any) => {
      const base = unpackRowDatos<LogRuta>(row, 'id');
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        chofer: choferResolved,
        choferRhId,
        choferOriginal
      };
    });
    setLogs(parsedLogs);

    // Kilometrajes
    const parsedKm: KilometrajeRegistro[] = (Array.isArray(boot.kilometrajes) ? boot.kilometrajes : []).map((row: any) => {
      const base = unpackRowDatos<KilometrajeRegistro>(row, 'id');
      const choferRhId = row.chofer_rh_id ?? base.choferRhId ?? null;
      const choferOriginal = row.chofer_original ?? base.choferOriginal ?? null;
      const choferResolved =
        (base.chofer && String(base.chofer).trim()) ||
        (choferOriginal && String(choferOriginal).trim()) ||
        resolveChoferLabelFromRh(choferRhId) ||
        '';
      return {
        ...base,
        chofer: choferResolved,
        choferRhId,
        choferOriginal,
        unidadId: row.unidad_id || base.unidadId || ''
      };
    });
    setKilometrajes(parsedKm);

    // Mantenimientos
    const parsedMants: MantenimientoRegistro[] = (Array.isArray(boot.mantenimientos_unidades) ? boot.mantenimientos_unidades : [])
      .map((row: any) => {
        const base = unpackRowDatos<MantenimientoRegistro>(row, 'id');
        return {
          ...base,
          unidadId: row.unidad_id || base.unidadId || ''
        };
      })
      .sort((a: MantenimientoRegistro, b: MantenimientoRegistro) =>
        (b.fecha || '').localeCompare(a.fecha || '') || (b.creadoEn || '').localeCompare(a.creadoEn || '')
      );
    setMantenimientosUnidades(parsedMants);

    // Cargas de gasolina
    const parsedGas: CargaGasolina[] = (Array.isArray(boot.cargas_gasolina) ? boot.cargas_gasolina : [])
      .map((row: any) => {
        const base = unpackRowDatos<CargaGasolina>(row, 'id');
        return {
          ...base,
          unidadId: row.unidad_id || base.unidadId || ''
        };
      })
      .sort((a: CargaGasolina, b: CargaGasolina) =>
        (b.fecha || '').localeCompare(a.fecha || '') || (b.creadoEn || '').localeCompare(a.creadoEn || '')
      );
    setCargasGasolina(parsedGas);

    setInitialDataLoaded(true);
    setLastSyncedAt(new Date());
    setSyncError(null);
  }, []);

  const refreshingRef = useRef(false);
  const refrescarDatos = useCallback(async (): Promise<boolean> => {
    if (!isSupabaseConfigured || !authenticatedUserId) return false;
    if (refreshingRef.current) return false;
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.rpc('gtlog_boot');
      if (error) {
        setSyncError(error.message);
        console.error('[Supabase RPC gtlog_boot]', error.message);
        return false;
      }
      applyBootData(data);
      return true;
    } catch (err: any) {
      const msg = err?.message || 'Error al sincronizar datos con Supabase.';
      setSyncError(msg);
      console.error('[Supabase gtlog_boot]', msg);
      return false;
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, [authenticatedUserId, applyBootData]);

  // Initial load on auth
  useEffect(() => {
    if (authenticatedUserId) {
      void refrescarDatos();
    } else {
      setInitialDataLoaded(false);
    }
  }, [authenticatedUserId, refrescarDatos]);

  // Configurable periodic refresh + window focus sync
  useEffect(() => {
    if (!authenticatedUserId || autoRefreshSec <= 0) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refrescarDatos();
      }
    }, autoRefreshSec * 1000);
    return () => clearInterval(interval);
  }, [authenticatedUserId, autoRefreshSec, refrescarDatos]);

  useEffect(() => {
    if (!authenticatedUserId) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refrescarDatos();
      }
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authenticatedUserId, refrescarDatos]);

  // Auto-archive helper (runs only for admin / logistica to respect role boundaries)
  const autoArchiveStateRef = useRef({ pedidos, recolecciones, logs, miAcceso });
  useEffect(() => {
    autoArchiveStateRef.current = { pedidos, recolecciones, logs, miAcceso };
  }, [pedidos, recolecciones, logs, miAcceso]);

  const checarYArchivarAutomatico = useCallback(async () => {
    const { pedidos: currentPedidos, recolecciones: currentRecs, logs: currentLogs, miAcceso: acc } = autoArchiveStateRef.current;
    if (!acc || (acc.rol !== 'admin' && acc.rol !== 'logistica')) return;

    const ahoraStr = getMexicoCityDateTimeStr();
    const ahoraMs = new Date(ahoraStr.replace(' ', 'T')).getTime();

    let countP = 0;
    let countR = 0;

    for (const p of currentPedidos.filter(x => x.estatus === 'FINALIZADO')) {
      let finalMs: number | null = null;
      if (p.fechaFinalizado) {
        finalMs = new Date(p.fechaFinalizado.replace(' ', 'T')).getTime();
      } else {
        const log = currentLogs.find(l => l.ticketId === p.ticket && l.horaFin);
        if (log?.horaFin) {
          finalMs = new Date(log.horaFin.replace(' ', 'T')).getTime();
        } else if (p.fecha) {
          const parsable = p.fecha.includes(' ') ? p.fecha.replace(' ', 'T') : `${p.fecha}T12:00:00`;
          const ts = Date.parse(parsable);
          if (!isNaN(ts)) finalMs = ts;
        }
      }

      if (finalMs && (ahoraMs - finalMs) / (1000 * 60 * 60) >= 12) {
        const archivedItem: HistorialEntrega = {
          ...p,
          fechaFinalizado: p.fechaFinalizado || getMexicoCityDateTimeStr(new Date(finalMs)),
          fechaArchivado: ahoraStr
        };
        const res = await rpcUpsert('historial_entregas', p.ticket, archivedItem, buildPedidoExtra(archivedItem));
        if (res.ok) {
          await rpcDelete('pedidos', p.ticket);
          countP++;
        }
      }
    }

    for (const r of currentRecs.filter(x => x.estatus === 'FINALIZADO' || x.estatus === 'RECOLECTADO')) {
      let finalMs: number | null = null;
      if (r.fechaFinalizado) {
        finalMs = new Date(r.fechaFinalizado.replace(' ', 'T')).getTime();
      } else {
        const log = currentLogs.find(l => l.ticketId === r.id && l.horaFin);
        if (log?.horaFin) {
          finalMs = new Date(log.horaFin.replace(' ', 'T')).getTime();
        } else if (r.fechaReal) {
          const ts = Date.parse(`${r.fechaReal}T12:00:00`);
          if (!isNaN(ts)) finalMs = ts;
        } else if (r.fechaAlta) {
          const parsable = r.fechaAlta.includes(' ') ? r.fechaAlta.replace(' ', 'T') : `${r.fechaAlta}T12:00:00`;
          const ts = Date.parse(parsable);
          if (!isNaN(ts)) finalMs = ts;
        }
      }

      if (finalMs && (ahoraMs - finalMs) / (1000 * 60 * 60) >= 12) {
        const archivedItem: HistorialRecoleccion = {
          ...r,
          fechaFinalizado: r.fechaFinalizado || getMexicoCityDateTimeStr(new Date(finalMs)),
          fechaArchivado: ahoraStr
        };
        const res = await rpcUpsert('historial_recolecciones', r.id, archivedItem, buildRecoleccionExtra(archivedItem));
        if (res.ok) {
          await rpcDelete('recolecciones', r.id);
          countR++;
        }
      }
    }

    if (countP > 0 || countR > 0) {
      await refrescarDatos();
    }
  }, [rpcUpsert, rpcDelete, buildPedidoExtra, buildRecoleccionExtra, refrescarDatos]);

  useEffect(() => {
    if (!authenticatedUserId) return;
    const intervalId = setInterval(() => {
      void checarYArchivarAutomatico();
    }, 60 * 60 * 1000);
    return () => clearInterval(intervalId);
  }, [authenticatedUserId, checarYArchivarAutomatico]);

  // Read-only RPC helpers
  const exportarBootCompleto = useCallback(async (): Promise<Record<string, unknown>> => {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('gtlog_boot');
    if (error) throw new Error(error.message);
    return (data || {}) as Record<string, unknown>;
  }, []);

  const buscarClientesCRM = useCallback(async (query: string): Promise<CrmClienteLogistika[]> => {
    const trimmed = String(query || '').trim();
    if (!trimmed || !isSupabaseConfigured) return [];
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.rpc('gtlog_buscar_clientes', { p_query: trimmed });
      if (error) {
        console.warn('[CRM] Error en gtlog_buscar_clientes:', error.message);
        return [];
      }
      return Array.isArray(data) ? (data as CrmClienteLogistika[]) : [];
    } catch (err) {
      console.warn('[CRM] Error buscando clientes:', err);
      return [];
    }
  }, []);

  const obtenerTelefonosClientesCRM = useCallback(async (): Promise<string[]> => {
    if (!isSupabaseConfigured) return [];
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.rpc('gtlog_telefonos_clientes');
      if (error) return [];
      return Array.isArray(data) ? data.map(String) : [];
    } catch {
      return [];
    }
  }, []);

  const obtenerGastosFlotilla = useCallback(async (): Promise<{ rows: GastoFlotillaCrm[]; error?: string }> => {
    if (!isSupabaseConfigured) return { rows: [], error: 'Supabase no configurado.' };
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.rpc('gtlog_gastos_flotilla');
      if (error) {
        return { rows: [], error: error.message };
      }
      return { rows: Array.isArray(data) ? (data as GastoFlotillaCrm[]) : [] };
    } catch (err: any) {
      return { rows: [], error: err?.message || 'Error al leer gastos de control-gastos.' };
    }
  }, []);

  const syncListsToSupabase = useCallback(async (
    origPedidos: Pedido[],
    updatedPedidos: Pedido[],
    origRecs: Recoleccion[],
    updatedRecs: Recoleccion[]
  ) => {
    const tasks: Promise<any>[] = [];

    updatedPedidos.forEach(p => {
      const orig = origPedidos.find(x => x.ticket === p.ticket);
      if (
        !orig ||
        orig.orden !== p.orden ||
        orig.chofer !== p.chofer ||
        orig.dateenv !== p.dateenv ||
        orig.estatus !== p.estatus ||
        orig.obsLogistica !== p.obsLogistica ||
        orig.tipoEnvio !== p.tipoEnvio ||
        orig.paqueteriaNombre !== p.paqueteriaNombre ||
        orig.paqueteriaCosto !== p.paqueteriaCosto ||
        orig.paqueteriaGuia !== p.paqueteriaGuia
      ) {
        tasks.push(rpcUpsert('pedidos', p.ticket, p, buildPedidoExtra(p)));
      }
    });

    updatedRecs.forEach(r => {
      const orig = origRecs.find(x => x.id === r.id);
      if (
        !orig ||
        orig.orden !== r.orden ||
        orig.chofer !== r.chofer ||
        orig.fechaReal !== r.fechaReal ||
        orig.estatus !== r.estatus ||
        orig.direccion !== r.direccion ||
        orig.lat !== r.lat ||
        orig.lng !== r.lng
      ) {
        tasks.push(rpcUpsert('recolecciones', r.id, r, buildRecoleccionExtra(r)));
      }
    });

    if (tasks.length > 0) {
      await Promise.all(tasks);
      void refrescarDatos();
    }
  }, [rpcUpsert, buildPedidoExtra, buildRecoleccionExtra, refrescarDatos]);

  const verificarTicketExistente = (tienda: string, ticket: string): boolean => {
    const ticketBuscado = ticket.toString().trim().toUpperCase();
    const existeActivo = pedidos.some(p => p.ticket.toUpperCase() === ticketBuscado && matchPedidoToTienda(p, tienda, tiendas));
    if (existeActivo) return true;
    return historialEntregas.some(h => (h.ticket || '').toUpperCase() === ticketBuscado && matchPedidoToTienda(h, tienda, tiendas));
  };

  const guardarPedidoTienda = (
    datos: Partial<Pedido> & {
      idTicket: string;
      esEdicion?: boolean;
      numInt?: string;
      entregaEnTienda?: boolean;
      direccionPegada?: string;
      captura?: string;
      crmClientId?: string | null;
    }
  ): { success: boolean; error?: string } => {
    try {
      const ticketNuevo = datos.idTicket.toUpperCase().trim();
      const esEdicion = !!datos.esEdicion;
      const tiendaName = datos.tienda || '';

      let dirFinal = '';
      if (datos.entregaEnTienda) {
        const storeMatch = tiendas.find(t => t.nombre.toUpperCase().trim() === tiendaName.toUpperCase().trim());
        if (!storeMatch) {
          return { success: false, error: 'No se encontró la dirección física de ' + tiendaName };
        }
        dirFinal = '(ENTREGA EN TIENDA:) ' + storeMatch.direccion.toUpperCase();
      } else {
        const prefijoInt = datos.numInt?.trim() ? `(INT. ${datos.numInt.toUpperCase()}) ` : '';
        dirFinal = (prefijoInt + (datos.direccionPegada || '')).toUpperCase().trim();
      }

      const { latitude, longitude } = mockGeocode(dirFinal);

      if (esEdicion) {
        const prevData = pedidos.find(p => p.ticket.toUpperCase() === ticketNuevo);
        if (!prevData) {
          return { success: false, error: 'No se encontró el pedido a editar.' };
        }
        const estabaEnCorreccion = String(prevData.estatus || '').toUpperCase() === 'CORREGIR DATOS';
        const crmClientFinal = datos.crmClientId !== undefined ? datos.crmClientId : (prevData.crmClientId ?? null);

        const updateObj: Pedido = {
          ...prevData,
          cliente: (datos.cliente || '').toUpperCase().trim(),
          tel: datos.tel || '',
          dir: dirFinal,
          ref: (datos.ref || '').toUpperCase().trim(),
          tipo: datos.tipo || 'Todo el Ticket',
          obs: (datos.obs || '').toUpperCase().trim(),
          lat: latitude,
          lng: longitude,
          crmClientId: crmClientFinal,
          ...(estabaEnCorreccion
            ? { estatus: 'RECARGADO', errorCapturaCorregidoFecha: getMexicoCityDateTimeStr() }
            : {})
        };

        // Optimistic update without placing raw base64 in permanent state
        if (datos.captura && !isBase64DataUrl(datos.captura)) {
          updateObj.captura = datos.captura;
        }
        setPedidos(prev => prev.map(p => (p.ticket.toUpperCase() === ticketNuevo ? updateObj : p)));

        void (async () => {
          const capturaPath = datos.captura
            ? await ensureEvidencePath('pedidos', ticketNuevo, 'captura', datos.captura)
            : (prevData.captura || '');
          const finalObj: Pedido = { ...updateObj, captura: capturaPath };
          await rpcUpsert('pedidos', ticketNuevo, finalObj, buildPedidoExtra(finalObj));
          await refrescarDatos();
        })();
      } else {
        if (verificarTicketExistente(tiendaName, ticketNuevo)) {
          return { success: false, error: 'Este ID de Ticket ya existe para esta tienda.' };
        }

        const nuevo: Pedido = {
          ticket: ticketNuevo,
          fecha: getMexicoCityDateTimeStr(),
          tienda: tiendaName.toUpperCase(),
          cliente: (datos.cliente || '').toUpperCase().trim(),
          tel: datos.tel || '',
          dir: dirFinal,
          ref: (datos.ref || '').toUpperCase().trim(),
          tipo: datos.tipo || 'Todo el Ticket',
          obs: (datos.obs || '').toUpperCase().trim(),
          estatus: 'CARGADO',
          comprasObs: '',
          comprasUbic: '',
          chofer: '',
          dateenv: '',
          orden: null,
          obsLogistica: '',
          lat: latitude,
          lng: longitude,
          dateped: getMexicoCityDateStr(),
          captura: datos.captura && !isBase64DataUrl(datos.captura) ? datos.captura : '',
          crmClientId: datos.crmClientId || null
        };

        setPedidos(prev => [nuevo, ...prev]);

        void (async () => {
          const capturaPath = datos.captura
            ? await ensureEvidencePath('pedidos', ticketNuevo, 'captura', datos.captura)
            : '';
          const finalObj: Pedido = { ...nuevo, captura: capturaPath };
          await rpcUpsert('pedidos', ticketNuevo, finalObj, buildPedidoExtra(finalObj));
          await refrescarDatos();
        })();
      }

      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  const guardarDictamenCompras = (datos: { ticket: string; estatus: string; comprasObs: string; comprasUbic: string }): { success: boolean; error?: string } => {
    try {
      const ticketBuscado = datos.ticket.toUpperCase().trim();
      const target = pedidos.find(p => p.ticket.toUpperCase() === ticketBuscado);
      if (!target) {
        return { success: false, error: 'Pedido no encontrado.' };
      }
      const updated: Pedido = {
        ...target,
        estatus: datos.estatus.toUpperCase() as Pedido['estatus'],
        comprasObs: datos.comprasObs.toUpperCase(),
        comprasUbic: datos.comprasUbic.toUpperCase()
      };
      setPedidos(prev => prev.map(p => (p.ticket.toUpperCase() === ticketBuscado ? updated : p)));
      void (async () => {
        await rpcUpsert('pedidos', ticketBuscado, updated, buildPedidoExtra(updated));
        await refrescarDatos();
      })();
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  const guardarSolicitudDesdeCompras = (datos: { idRec: string; proveedor: string; direccion: string; referencias: string; material: string; fechaDisponible: string; captura?: string }): { success: boolean; error?: string } => {
    try {
      const idManual = datos.idRec.trim().toUpperCase();
      if (recolecciones.some(r => r.id.toUpperCase() === idManual)) {
        return { success: false, error: "El folio '" + idManual + "' ya existe." };
      }

      const { latitude, longitude } = mockGeocode(datos.direccion);
      const provUpper = datos.proveedor.trim().toUpperCase();
      const provDocId = provUpper.replace(/\//g, '-');

      const proveedorObj: ProveedorConfig = {
        nombre: provUpper,
        direccion: datos.direccion.toUpperCase(),
        referencia: datos.referencias.toUpperCase()
      };

      const nueva: Recoleccion = {
        id: idManual,
        solicitante: 'COMPRAS',
        proveedor: provUpper,
        direccion: datos.direccion.toUpperCase(),
        referencias: datos.referencias.toUpperCase(),
        material: datos.material.toUpperCase(),
        fechaDisponible: datos.fechaDisponible,
        estatus: 'SOLICITADO',
        fechaAlta: getMexicoCityDateTimeStr(),
        lat: latitude,
        lng: longitude,
        captura: datos.captura && !isBase64DataUrl(datos.captura) ? datos.captura : ''
      };

      setRecolecciones(prev => [nueva, ...prev]);

      void (async () => {
        const capturaPath = datos.captura
          ? await ensureEvidencePath('recolecciones', idManual, 'captura', datos.captura)
          : '';
        const finalRec: Recoleccion = { ...nueva, captura: capturaPath };
        await Promise.all([
          rpcUpsert('proveedores', provDocId, proveedorObj),
          rpcUpsert('recolecciones', idManual, finalRec, buildRecoleccionExtra(finalRec))
        ]);
        await refrescarDatos();
      })();

      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  const crearNuevaRecoleccion = (p: Partial<Recoleccion>): boolean => {
    if (!p.id) return false;
    const { latitude, longitude } = mockGeocode(p.direccion || '');
    const provUpper = (p.proveedor || '').trim().toUpperCase();

    const nueva: Recoleccion = {
      id: p.id,
      solicitante: p.solicitante || 'LOGISTICA',
      proveedor: provUpper,
      direccion: (p.direccion || '').toUpperCase(),
      referencias: (p.referencias || '').toUpperCase(),
      material: (p.material || '').toUpperCase(),
      fechaDisponible: p.fechaDisponible || getMexicoCityDateStr(),
      estatus: 'PENDIENTE',
      fechaAlta: getMexicoCityDateTimeStr(),
      lat: latitude,
      lng: longitude
    };

    setRecolecciones(prev => [nueva, ...prev]);

    void (async () => {
      const tasks: Promise<any>[] = [
        rpcUpsert('recolecciones', nueva.id, nueva, buildRecoleccionExtra(nueva))
      ];
      if (provUpper) {
        const provDocId = provUpper.replace(/\//g, '-');
        tasks.push(rpcUpsert('proveedores', provDocId, {
          nombre: provUpper,
          direccion: (p.direccion || '').toUpperCase(),
          referencia: (p.referencias || '').toUpperCase()
        }));
      }
      await Promise.all(tasks);
      await refrescarDatos();
    })();

    return true;
  };

  const obtenerSiguienteOrdenGlobal = (chofer: string, fecha: string): number => {
    if (!chofer || !fecha) return 1;
    const targetDate = normalizarFecha(fecha);
    let maxOrden = 0;

    pedidos.forEach(p => {
      if (matchChoferRecord(p, chofer, choferes) &&
          normalizarFecha(p.dateenv || '') === targetDate &&
          p.estatus === 'PROGRAMADO') {
        const ord = Number(p.orden) || 0;
        if (ord > maxOrden) maxOrden = ord;
      }
    });

    recolecciones.forEach(r => {
      const rDate = r.fechaReal || r.fechaDisponible || '';
      if (matchChoferRecord(r, chofer, choferes) &&
          normalizarFecha(rDate) === targetDate &&
          r.estatus === 'PROGRAMADO') {
        const ord = Number(r.orden) || 0;
        if (ord > maxOrden) maxOrden = ord;
      }
    });

    return maxOrden + 1;
  };

  const moverOrden = (payload: { chofer: string; fecha: string; idActual: string; hojaActual: 'ENTREGAS' | 'RECOLECCIONES'; ordenSolicitado: number }): { ok: boolean; ordenFinal: number } => {
    const { chofer, fecha, idActual, hojaActual, ordenSolicitado } = payload;
    const targetDate = normalizarFecha(fecha);

    const virtualList: Array<{ id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; ordenActual: number | null }> = [];

    pedidos.forEach(p => {
      if (p.ticket !== idActual &&
          matchChoferRecord(p, chofer, choferes) &&
          normalizarFecha(p.dateenv || '') === targetDate &&
          p.estatus === 'PROGRAMADO') {
        virtualList.push({ id: p.ticket, hoja: 'ENTREGAS', ordenActual: p.orden ?? null });
      }
    });

    recolecciones.forEach(r => {
      const rDate = r.fechaReal || r.fechaDisponible || '';
      if (r.id !== idActual &&
          matchChoferRecord(r, chofer, choferes) &&
          normalizarFecha(rDate) === targetDate &&
          r.estatus === 'PROGRAMADO') {
        virtualList.push({ id: r.id, hoja: 'RECOLECCIONES', ordenActual: r.orden ?? null });
      }
    });

    virtualList.sort((a, b) => {
      if (a.ordenActual === null) return 1;
      if (b.ordenActual === null) return -1;
      return a.ordenActual - b.ordenActual;
    });

    const currentItem = { id: idActual, hoja: hojaActual, ordenActual: null as number | null };
    if (hojaActual === 'ENTREGAS') {
      const pMatch = pedidos.find(p => p.ticket === idActual);
      if (pMatch) currentItem.ordenActual = pMatch.orden ?? null;
    } else {
      const rMatch = recolecciones.find(r => r.id === idActual);
      if (rMatch) currentItem.ordenActual = rMatch.orden ?? null;
    }

    let destino = parseInt(String(ordenSolicitado)) || 1;
    if (virtualList.length > 0) {
      destino = Math.max(1, Math.min(destino, virtualList.length + 1));
    }

    virtualList.splice(destino - 1, 0, currentItem);

    const updatedPedidos = [...pedidos];
    const updatedRecs = [...recolecciones];

    virtualList.forEach((x, i) => {
      const nuevo = i + 1;
      if (x.hoja === 'ENTREGAS') {
        const pIdx = updatedPedidos.findIndex(p => p.ticket === x.id);
        if (pIdx >= 0) updatedPedidos[pIdx] = { ...updatedPedidos[pIdx], orden: nuevo };
      } else {
        const rIdx = updatedRecs.findIndex(r => r.id === x.id);
        if (rIdx >= 0) updatedRecs[rIdx] = { ...updatedRecs[rIdx], orden: nuevo };
      }
    });

    setPedidos(updatedPedidos);
    setRecolecciones(updatedRecs);
    void syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);

    return { ok: true, ordenFinal: destino };
  };

  const liberarOrden = (payload: { chofer: string; fecha: string; idActual: string; hojaActual: 'ENTREGAS' | 'RECOLECCIONES' }): { ok: boolean } => {
    const { chofer, fecha, idActual, hojaActual } = payload;
    const targetDate = normalizarFecha(fecha);

    const virtualList: Array<{ id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; ordenActual: number | null }> = [];

    pedidos.forEach(p => {
      if (p.ticket !== idActual &&
          matchChoferRecord(p, chofer, choferes) &&
          normalizarFecha(p.dateenv || '') === targetDate &&
          p.estatus === 'PROGRAMADO') {
        virtualList.push({ id: p.ticket, hoja: 'ENTREGAS', ordenActual: p.orden ?? null });
      }
    });

    recolecciones.forEach(r => {
      const rDate = r.fechaReal || r.fechaDisponible || '';
      if (r.id !== idActual &&
          matchChoferRecord(r, chofer, choferes) &&
          normalizarFecha(rDate) === targetDate &&
          r.estatus === 'PROGRAMADO') {
        virtualList.push({ id: r.id, hoja: 'RECOLECCIONES', ordenActual: r.orden ?? null });
      }
    });

    virtualList.sort((a, b) => {
      if (a.ordenActual === null) return 1;
      if (b.ordenActual === null) return -1;
      return a.ordenActual - b.ordenActual;
    });

    const updatedPedidos = [...pedidos];
    const updatedRecs = [...recolecciones];

    virtualList.forEach((x, i) => {
      const nuevo = i + 1;
      if (x.hoja === 'ENTREGAS') {
        const pIdx = updatedPedidos.findIndex(p => p.ticket === x.id);
        if (pIdx >= 0) updatedPedidos[pIdx] = { ...updatedPedidos[pIdx], orden: nuevo };
      } else {
        const rIdx = updatedRecs.findIndex(r => r.id === x.id);
        if (rIdx >= 0) updatedRecs[rIdx] = { ...updatedRecs[rIdx], orden: nuevo };
      }
    });

    if (hojaActual === 'ENTREGAS') {
      const pIdx = updatedPedidos.findIndex(p => p.ticket === idActual);
      if (pIdx >= 0) updatedPedidos[pIdx] = { ...updatedPedidos[pIdx], orden: null };
    } else {
      const rIdx = updatedRecs.findIndex(r => r.id === idActual);
      if (rIdx >= 0) updatedRecs[rIdx] = { ...updatedRecs[rIdx], orden: null };
    }

    setPedidos(updatedPedidos);
    setRecolecciones(updatedRecs);
    void syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);

    return { ok: true };
  };

  const actualizarPedidoLogistica = (p: { id: string; chofer: string; fecha: string; estatus: string; orden: number | ''; obs?: string }) => {
    const item = pedidos.find(x => x.ticket === p.id);
    if (!item) return;
    const estStatus = p.estatus.toUpperCase();
    const updated: Pedido = {
      ...item,
      chofer: p.chofer,
      dateenv: p.fecha,
      estatus: p.estatus as Pedido['estatus'],
      orden: p.orden === '' ? null : p.orden,
      obsLogistica: p.obs || item.obsLogistica || '',
      fechaFinalizado: estStatus === 'FINALIZADO' ? (item.fechaFinalizado || getMexicoCityDateTimeStr()) : ''
    };
    setPedidos(prev => prev.map(x => (x.ticket === p.id ? updated : x)));
    void (async () => {
      await rpcUpsert('pedidos', p.id, updated, buildPedidoExtra(updated));
      await refrescarDatos();
    })();
  };

  const actualizarRecoleccionLogistica = (p: { id: string; chofer: string; fecha: string; estatus: string; orden: number | ''; direccion?: string }) => {
    const item = recolecciones.find(x => x.id === p.id);
    if (!item) return;
    const { latitude, longitude } = p.direccion ? mockGeocode(p.direccion) : { latitude: item.lat || 19.367508, longitude: item.lng || -99.284752 };
    const estStatus = p.estatus.toUpperCase();
    const updated: Recoleccion = {
      ...item,
      chofer: p.chofer,
      fechaReal: p.fecha,
      estatus: p.estatus as Recoleccion['estatus'],
      orden: p.orden === '' ? null : p.orden,
      direccion: p.direccion ? p.direccion.toUpperCase() : item.direccion,
      lat: p.direccion ? latitude : (item.lat || 19.367508),
      lng: p.direccion ? longitude : (item.lng || -99.284752),
      fechaFinalizado: (estStatus === 'FINALIZADO' || estStatus === 'RECOLECTADO') ? (item.fechaFinalizado || getMexicoCityDateTimeStr()) : ''
    };
    setRecolecciones(prev => prev.map(x => (x.id === p.id ? updated : x)));
    void (async () => {
      await rpcUpsert('recolecciones', p.id, updated, buildRecoleccionExtra(updated));
      await refrescarDatos();
    })();
  };

  const compactarGrupoAntiguo = (
    updatedPedidos: Pedido[],
    updatedRecs: Recoleccion[],
    oldChofer: string | undefined,
    oldFecha: string | undefined,
    excludeId: string,
    excludeHoja: 'ENTREGAS' | 'RECOLECCIONES'
  ) => {
    const oldChoferKey = (oldChofer || '').trim().toUpperCase();
    const oldTargetDate = normalizarFecha(oldFecha || '');
    const oldGroupItems: Array<{ id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; ordenActual: number | null }> = [];

    updatedPedidos.forEach(x => {
      if ((excludeHoja !== 'ENTREGAS' || x.ticket !== excludeId) &&
          String(x.chofer || '').trim().toUpperCase() === oldChoferKey &&
          normalizarFecha(x.dateenv || '') === oldTargetDate &&
          String(x.estatus).toUpperCase() === 'PROGRAMADO') {
        oldGroupItems.push({ id: x.ticket, hoja: 'ENTREGAS', ordenActual: x.orden ?? null });
      }
    });
    updatedRecs.forEach(x => {
      const rDate = x.fechaReal || x.fechaDisponible || '';
      if ((excludeHoja !== 'RECOLECCIONES' || x.id !== excludeId) &&
          String(x.chofer || '').trim().toUpperCase() === oldChoferKey &&
          normalizarFecha(rDate) === oldTargetDate &&
          String(x.estatus).toUpperCase() === 'PROGRAMADO') {
        oldGroupItems.push({ id: x.id, hoja: 'RECOLECCIONES', ordenActual: x.orden ?? null });
      }
    });

    oldGroupItems.sort((a, b) => {
      if (a.ordenActual === null) return 1;
      if (b.ordenActual === null) return -1;
      return a.ordenActual - b.ordenActual;
    });

    oldGroupItems.forEach((x, index) => {
      const nuevoSec = index + 1;
      if (x.hoja === 'ENTREGAS') {
        const pIdx = updatedPedidos.findIndex(item => item.ticket === x.id);
        if (pIdx >= 0) updatedPedidos[pIdx] = { ...updatedPedidos[pIdx], orden: nuevoSec };
      } else {
        const rIdx = updatedRecs.findIndex(item => item.id === x.id);
        if (rIdx >= 0) updatedRecs[rIdx] = { ...updatedRecs[rIdx], orden: nuevoSec };
      }
    });
  };

  const guardarServicioConOrden = (p: { id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; chofer: string; fecha: string; estatus: string; orden: number | ''; obs?: string; direccion?: string }): { ok: boolean; msg?: string; ordenFinal?: number | '' } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];

      const targetPedIdx = p.hoja === 'ENTREGAS' ? updatedPedidos.findIndex(x => x.ticket === p.id) : -1;
      const targetRecIdx = p.hoja === 'RECOLECCIONES' ? updatedRecs.findIndex(x => x.id === p.id) : -1;

      if (p.hoja === 'ENTREGAS' && targetPedIdx === -1) {
        return { ok: false, msg: 'No se encontró el pedido a planificar en el listado.' };
      }
      if (p.hoja === 'RECOLECCIONES' && targetRecIdx === -1) {
        return { ok: false, msg: 'No se encontró la recolección a planificar en el listado.' };
      }

      const viejo = p.hoja === 'ENTREGAS'
        ? { chofer: updatedPedidos[targetPedIdx].chofer, fecha: updatedPedidos[targetPedIdx].dateenv, estatus: updatedPedidos[targetPedIdx].estatus, orden: updatedPedidos[targetPedIdx].orden }
        : { chofer: updatedRecs[targetRecIdx].chofer, fecha: updatedRecs[targetRecIdx].fechaReal || updatedRecs[targetRecIdx].fechaDisponible, estatus: updatedRecs[targetRecIdx].estatus, orden: updatedRecs[targetRecIdx].orden };

      if (p.hoja === 'ENTREGAS') {
        updatedPedidos[targetPedIdx] = {
          ...updatedPedidos[targetPedIdx],
          tipoEnvio: 'CHOFER',
          paqueteriaNombre: '',
          paqueteriaCosto: 0,
          paqueteriaGuia: '',
          chofer: p.chofer,
          dateenv: p.fecha,
          estatus: p.estatus as Pedido['estatus'],
          obsLogistica: p.obs !== undefined ? p.obs : (updatedPedidos[targetPedIdx].obsLogistica || ''),
          orden: p.orden === '' ? null : p.orden
        };
      } else {
        const currentRec = updatedRecs[targetRecIdx];
        const { latitude, longitude } = p.direccion ? mockGeocode(p.direccion) : { latitude: currentRec.lat || 19.367508, longitude: currentRec.lng || -99.284752 };
        updatedRecs[targetRecIdx] = {
          ...currentRec,
          chofer: p.chofer,
          fechaReal: p.fecha,
          estatus: p.estatus as Recoleccion['estatus'],
          direccion: p.direccion ? p.direccion.toUpperCase() : currentRec.direccion,
          lat: latitude,
          lng: longitude,
          orden: p.orden === '' ? null : p.orden
        };
      }

      const cambioChofer = String(viejo.chofer || '').toUpperCase() !== String(p.chofer || '').toUpperCase();
      const cambioFecha = normalizarFecha(viejo.fecha || '') !== normalizarFecha(p.fecha || '');
      const yaNoProgram = String(p.estatus || '').toUpperCase() !== 'PROGRAMADO';

      if ((cambioChofer || cambioFecha || yaNoProgram) && String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO') {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.fecha, p.id, p.hoja);
      }

      let ordenFinal: number | '' = '';
      if (String(p.estatus).toUpperCase() === 'PROGRAMADO') {
        const newChoferKey = p.chofer.trim().toUpperCase();
        const newTargetDate = normalizarFecha(p.fecha);

        const otherGroupItems: Array<{ id: string; hoja: 'ENTREGAS' | 'RECOLECCIONES'; ordenActual: number | null }> = [];
        updatedPedidos.forEach(x => {
          if (x.ticket !== p.id &&
              String(x.chofer || '').trim().toUpperCase() === newChoferKey &&
              normalizarFecha(x.dateenv || '') === newTargetDate &&
              String(x.estatus).toUpperCase() === 'PROGRAMADO') {
            otherGroupItems.push({ id: x.ticket, hoja: 'ENTREGAS', ordenActual: x.orden ?? null });
          }
        });
        updatedRecs.forEach(x => {
          const rDate = x.fechaReal || x.fechaDisponible || '';
          if (x.id !== p.id &&
              String(x.chofer || '').trim().toUpperCase() === newChoferKey &&
              normalizarFecha(rDate) === newTargetDate &&
              String(x.estatus).toUpperCase() === 'PROGRAMADO') {
            otherGroupItems.push({ id: x.id, hoja: 'RECOLECCIONES', ordenActual: x.orden ?? null });
          }
        });

        otherGroupItems.sort((a, b) => {
          if (a.ordenActual === null) return 1;
          if (b.ordenActual === null) return -1;
          return a.ordenActual - b.ordenActual;
        });

        if (p.orden === '') {
          ordenFinal = otherGroupItems.length + 1;
          if (p.hoja === 'ENTREGAS') {
            updatedPedidos[targetPedIdx].orden = ordenFinal;
          } else {
            updatedRecs[targetRecIdx].orden = ordenFinal;
          }
        } else {
          let destino = parseInt(String(p.orden)) || 1;
          if (otherGroupItems.length > 0) {
            destino = Math.max(1, Math.min(destino, otherGroupItems.length + 1));
          }
          ordenFinal = destino;
          otherGroupItems.splice(destino - 1, 0, { id: p.id, hoja: p.hoja, ordenActual: p.orden });

          otherGroupItems.forEach((x, index) => {
            const nuevoSec = index + 1;
            if (x.hoja === 'ENTREGAS') {
              const pIdx = updatedPedidos.findIndex(item => item.ticket === x.id);
              if (pIdx >= 0) updatedPedidos[pIdx] = { ...updatedPedidos[pIdx], orden: nuevoSec };
            } else {
              const rIdx = updatedRecs.findIndex(item => item.id === x.id);
              if (rIdx >= 0) updatedRecs[rIdx] = { ...updatedRecs[rIdx], orden: nuevoSec };
            }
          });
        }
      } else {
        if (p.hoja === 'ENTREGAS') updatedPedidos[targetPedIdx].orden = null;
        else updatedRecs[targetRecIdx].orden = null;
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);
      void syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);

      return { ok: true, ordenFinal };
    } catch (e: any) {
      console.error('Error saving service sequence custom order:', e);
      return { ok: false, msg: e.message };
    }
  };

  const asignarPaqueteriaPedido = (p: {
    ticket: string;
    paqueteriaNombre: string;
    paqueteriaCosto: number;
    paqueteriaGuia?: string;
    fechaEnvio: string;
    estatus: 'EN PAQUETERÍA' | 'PROGRAMADO' | 'FINALIZADO';
    obs?: string;
  }): { ok: boolean; msg?: string } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];
      const idx = updatedPedidos.findIndex(x => x.ticket.toUpperCase() === p.ticket.trim().toUpperCase());
      if (idx === -1) return { ok: false, msg: 'No se encontró el pedido en el listado activo.' };

      const viejo = updatedPedidos[idx];
      const wasProgrammedDriver = String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO' && Boolean((viejo.chofer || '').trim());
      const nowStr = getMexicoCityDateTimeStr();

      updatedPedidos[idx] = {
        ...viejo,
        tipoEnvio: 'PAQUETERIA',
        paqueteriaNombre: p.paqueteriaNombre.toUpperCase().trim(),
        paqueteriaCosto: Number(p.paqueteriaCosto) || 0,
        paqueteriaGuia: (p.paqueteriaGuia || '').toUpperCase().trim(),
        chofer: '',
        orden: null,
        dateenv: p.fechaEnvio,
        estatus: p.estatus,
        obsLogistica: p.obs !== undefined ? p.obs : (viejo.obsLogistica || ''),
        fechaFinalizado: p.estatus === 'FINALIZADO' ? (viejo.fechaFinalizado || nowStr) : ''
      };

      if (wasProgrammedDriver) {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.dateenv, viejo.ticket, 'ENTREGAS');
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);
      void syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, msg: e?.message || 'Error al asignar paquetería.' };
    }
  };

  const finalizarPedidoOficina = (p: {
    ticket: string;
    receptor?: string;
    comentario?: string;
    origen?: 'LOGISTICA' | 'ADMIN';
  }): { ok: boolean; msg?: string } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];
      const idx = updatedPedidos.findIndex(x => x.ticket.toUpperCase() === p.ticket.trim().toUpperCase());
      if (idx === -1) return { ok: false, msg: 'No se encontró el pedido a finalizar.' };

      const viejo = updatedPedidos[idx];
      const wasProgrammedDriver = String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO' && Boolean((viejo.chofer || '').trim());
      const ahora = getMexicoCityDateTimeStr();
      const receptorFinal = (p.receptor || '').trim()
        ? p.receptor!.trim().toUpperCase()
        : (viejo.receptor || 'CONFIRMADO EN OFICINA');
      const comentarioNota = (p.comentario || '').trim();
      const comentarioFinal = comentarioNota
        ? `${comentarioNota} [Finalizado en ${p.origen || 'OFICINA'}]`
        : (viejo.comentarioChofer || `Finalizado desde ${p.origen || 'OFICINA'}`);

      updatedPedidos[idx] = {
        ...viejo,
        estatus: 'FINALIZADO',
        orden: null,
        fechaFinalizado: ahora,
        receptor: receptorFinal,
        comentarioChofer: comentarioFinal
      };

      if (wasProgrammedDriver) {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.dateenv, viejo.ticket, 'ENTREGAS');
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);

      const actor = viejo.chofer || (viejo.paqueteriaNombre ? `PAQUETERÍA:${viejo.paqueteriaNombre}` : (p.origen || 'OFICINA'));
      const logId = `${updatedPedidos[idx].ticket}_${actor}_finalizada`;
      const logEntry: LogRuta = {
        id: logId,
        ticketId: updatedPedidos[idx].ticket,
        chofer: actor,
        horaFin: ahora,
        recibio: receptorFinal
      };
      setLogs(prev => [...prev.filter(l => l.id !== logId), logEntry]);

      void (async () => {
        await syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);
        await rpcUpsert('logs', logId, logEntry, buildLogExtra(logEntry));
        await refrescarDatos();
      })();

      return { ok: true };
    } catch (e: any) {
      return { ok: false, msg: e?.message || 'Error al finalizar pedido en oficina.' };
    }
  };

  const finalizarRecoleccionOficina = (p: {
    id: string;
    comentario?: string;
    origen?: 'LOGISTICA' | 'ADMIN';
  }): { ok: boolean; msg?: string } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];
      const idx = updatedRecs.findIndex(x => x.id.toUpperCase() === p.id.trim().toUpperCase());
      if (idx === -1) return { ok: false, msg: 'No se encontró la recolección a finalizar.' };

      const viejo = updatedRecs[idx];
      const wasProgrammedDriver = String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO' && Boolean((viejo.chofer || '').trim());
      const ahora = getMexicoCityDateTimeStr();
      const comentarioNota = (p.comentario || '').trim();
      const comentarioFinal = comentarioNota
        ? `${comentarioNota} [Finalizado en ${p.origen || 'OFICINA'}]`
        : (viejo.comentarioChofer || `Finalizado desde ${p.origen || 'OFICINA'}`);

      updatedRecs[idx] = {
        ...viejo,
        estatus: 'FINALIZADO',
        orden: null,
        fechaReal: viejo.fechaReal || ahora.split(' ')[0],
        fechaFinalizado: ahora,
        comentarioChofer: comentarioFinal
      };

      if (wasProgrammedDriver) {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.fechaReal || viejo.fechaDisponible, viejo.id, 'RECOLECCIONES');
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);

      const actor = viejo.chofer || p.origen || 'OFICINA';
      const logId = `${updatedRecs[idx].id}_${actor}_finalizada`;
      const logEntry: LogRuta = {
        id: logId,
        ticketId: updatedRecs[idx].id,
        chofer: actor,
        horaFin: ahora,
        recibio: 'RECOLECTADO'
      };
      setLogs(prev => [...prev.filter(l => l.id !== logId), logEntry]);

      void (async () => {
        await syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);
        await rpcUpsert('logs', logId, logEntry, buildLogExtra(logEntry));
        await refrescarDatos();
      })();

      return { ok: true };
    } catch (e: any) {
      return { ok: false, msg: e?.message || 'Error al finalizar recolección en oficina.' };
    }
  };

  const reportarErrorCapturaPedido = (p: {
    ticket: string;
    motivo: string;
    detalle?: string;
    origen?: 'LOGISTICA' | 'ADMIN';
  }): { ok: boolean; msg?: string } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];
      const idx = updatedPedidos.findIndex(x => x.ticket.toUpperCase() === p.ticket.trim().toUpperCase());
      if (idx === -1) return { ok: false, msg: 'No se encontró el pedido.' };

      const viejo = updatedPedidos[idx];
      if (String(viejo.estatus || '').toUpperCase() === 'FINALIZADO') {
        return { ok: false, msg: 'No se puede reportar incidencia en un pedido ya finalizado.' };
      }

      const wasProgrammedDriver = String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO' && Boolean((viejo.chofer || '').trim());
      const ahora = getMexicoCityDateTimeStr();

      updatedPedidos[idx] = {
        ...viejo,
        estatus: 'CORREGIR DATOS',
        chofer: '',
        orden: null,
        dateenv: '',
        tipoEnvio: 'CHOFER',
        errorCapturaMotivo: (p.motivo || 'Datos incorrectos').trim(),
        errorCapturaDetalle: (p.detalle || '').trim(),
        errorCapturaFecha: ahora,
        errorCapturaReportadoPor: p.origen || 'LOGISTICA',
        errorCapturaCorregidoFecha: ''
      };

      if (wasProgrammedDriver) {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.dateenv, viejo.ticket, 'ENTREGAS');
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);
      void syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);

      return { ok: true };
    } catch (e: any) {
      return { ok: false, msg: e?.message || 'Error al reportar incidencia de captura.' };
    }
  };

  const reportarIncidenciaRecoleccionOficina = (p: {
    id: string;
    motivo: string;
    detalle?: string;
    reprogramar?: boolean;
    origen?: 'LOGISTICA' | 'ADMIN';
  }): { ok: boolean; msg?: string } => {
    try {
      const updatedPedidos = [...pedidos];
      const updatedRecs = [...recolecciones];
      const idx = updatedRecs.findIndex(x => x.id.toUpperCase() === p.id.trim().toUpperCase());
      if (idx === -1) return { ok: false, msg: 'No se encontró la recolección.' };

      const viejo = updatedRecs[idx];
      const shouldReprogramar = p.reprogramar !== false;
      const wasProgrammedDriver = String(viejo.estatus || '').toUpperCase() === 'PROGRAMADO' && Boolean((viejo.chofer || '').trim());
      const ahora = getMexicoCityDateTimeStr();

      updatedRecs[idx] = {
        ...viejo,
        estatus: shouldReprogramar ? 'REPROGRAMAR POR INCIDENCIA' : viejo.estatus,
        orden: shouldReprogramar ? null : viejo.orden,
        incidenciaMotivo: (p.motivo || 'Incidencia en recolección').trim(),
        incidenciaDetalle: (p.detalle || '').trim(),
        incidenciaFecha: ahora,
        incidenciaChofer: viejo.chofer || '',
        incidenciaReportadoPor: p.origen || 'LOGISTICA'
      };

      if (shouldReprogramar && wasProgrammedDriver) {
        compactarGrupoAntiguo(updatedPedidos, updatedRecs, viejo.chofer, viejo.fechaReal || viejo.fechaDisponible, viejo.id, 'RECOLECCIONES');
      }

      setPedidos(updatedPedidos);
      setRecolecciones(updatedRecs);

      const actor = viejo.chofer || p.origen || 'LOGISTICA';
      const logId = `${updatedRecs[idx].id}_${actor}_incidencia_oficina`;
      const logEntry: LogRuta = {
        id: logId,
        ticketId: updatedRecs[idx].id,
        chofer: actor,
        horaIncidencia: ahora,
        incidenciaMotivo: updatedRecs[idx].incidenciaMotivo || '',
        incidenciaDetalle: updatedRecs[idx].incidenciaDetalle || ''
      };
      setLogs(prev => [...prev.filter(l => l.id !== logId), logEntry]);

      void (async () => {
        await syncListsToSupabase(pedidos, updatedPedidos, recolecciones, updatedRecs);
        await rpcUpsert('logs', logId, logEntry, buildLogExtra(logEntry));
        await refrescarDatos();
      })();

      return { ok: true };
    } catch (e: any) {
      return { ok: false, msg: e?.message || 'Error al reportar incidencia de recolección.' };
    }
  };

  const obtenerTareasChofer = (nombre: string): Array<any> => {
    const res: any[] = [];
    if (!nombre || !nombre.trim()) return [];

    const todayStr = getMexicoCityDateStr();

    pedidos.forEach(p => {
      if (p.tipoEnvio === 'PAQUETERIA') return;

      const offlineItems = offlineQueue.filter(item => item.id === p.ticket && item.hoja === 'DB_PEDIDOS');
      const latestOffline = offlineItems.length > 0 ? offlineItems[offlineItems.length - 1] : null;
      const estatus = latestOffline ? latestOffline.nuevoEstatus : p.estatus;
      const estatusP = estatus.toUpperCase();

      const fechaNorm = normalizarFecha(p.dateenv || '');
      const esFechaHoy = fechaNorm === todayStr;
      const esActivoTransito = (estatusP === 'EN RUTA' || estatusP === 'CARGADO' || (estatusP === 'PROGRAMADO' && (!fechaNorm || fechaNorm <= todayStr)));

      if (
        matchChoferRecord(p, nombre, choferes) &&
        estatusP !== 'FINALIZADO' &&
        estatusP !== 'REPROGRAMAR POR INCIDENCIA' &&
        estatusP !== 'CORREGIR DATOS' &&
        estatusP !== 'RECARGADO' &&
        estatusP !== 'EN PAQUETERÍA' &&
        (esFechaHoy || esActivoTransito)
      ) {
        res.push({
          id: p.ticket,
          tienda: p.tienda,
          cliente: p.cliente,
          telefono: p.tel,
          direccion: p.dir,
          referencia: p.ref,
          estatus,
          tipo: 'Entrega',
          hoja: 'DB_PEDIDOS',
          orden: p.orden || 999,
          obsLogistica: p.obsLogistica,
          comprasObs: p.comprasObs,
          comprasUbic: p.comprasUbic,
          obs: p.obs
        });
      }
    });

    recolecciones.forEach(r => {
      const offlineItems = offlineQueue.filter(item => item.id === r.id && item.hoja === 'DB_RECOLECCIONES');
      const latestOffline = offlineItems.length > 0 ? offlineItems[offlineItems.length - 1] : null;
      const estatus = latestOffline ? latestOffline.nuevoEstatus : r.estatus;
      const estatusR = estatus.toUpperCase();

      const rDate = r.fechaReal || r.fechaDisponible || '';
      const fechaNorm = normalizarFecha(rDate);
      const esFechaHoy = fechaNorm === todayStr;
      const esActivoTransito = (estatusR === 'EN RUTA' || (estatusR === 'PROGRAMADO' && (!fechaNorm || fechaNorm <= todayStr)));

      if (
        matchChoferRecord(r, nombre, choferes) &&
        estatusR !== 'FINALIZADO' &&
        estatusR !== 'RECOLECTADO' &&
        estatusR !== 'REPROGRAMAR POR INCIDENCIA' &&
        (esFechaHoy || esActivoTransito)
      ) {
        res.push({
          id: r.id,
          cliente: r.proveedor,
          telefono: '',
          direccion: r.direccion,
          referencia: r.referencias,
          material: r.material,
          estatus,
          tipo: 'Recolección',
          hoja: 'DB_RECOLECCIONES',
          orden: r.orden || 999
        });
      }
    });

    return res.sort((a, b) => a.orden - b.orden);
  };

  const actualizarEstatusChofer = (d: {
    id: string;
    hoja: 'DB_PEDIDOS' | 'DB_RECOLECCIONES';
    nuevoEstatus: string;
    chofer: string;
    lat: number;
    lng: number;
    receptor?: string;
    fotos?: string[];
    comentarioChofer?: string;
    satisfaccion?: 'ENOJADO' | 'NORMAL' | 'ALEGRE';
    comentarioCliente?: string;
    firmaCliente?: string;
    incidenciaMotivo?: string;
    incidenciaDetalle?: string;
  }): string | boolean => {
    try {
      const ahora = getMexicoCityDateTimeStr();
      const nuevoEstUpper = d.nuevoEstatus.toUpperCase();

      // Optimistic status update (without placing raw base64 in permanent state)
      if (d.hoja === 'DB_PEDIDOS') {
        setPedidos(prev =>
          prev.map(p =>
            p.ticket === d.id
              ? {
                  ...p,
                  estatus: nuevoEstUpper as Pedido['estatus'],
                  receptor: nuevoEstUpper === 'FINALIZADO' ? d.receptor?.toUpperCase() : p.receptor,
                  ...(nuevoEstUpper === 'FINALIZADO' ? { fechaFinalizado: ahora, satisfaccion: d.satisfaccion || p.satisfaccion, comentarioCliente: d.comentarioCliente?.trim() || p.comentarioCliente } : {}),
                  ...(nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA'
                    ? { orden: null, incidenciaMotivo: d.incidenciaMotivo || '', incidenciaDetalle: d.incidenciaDetalle?.trim() || '', incidenciaFecha: ahora, incidenciaChofer: d.chofer }
                    : {}),
                  ...(d.comentarioChofer?.trim() ? { comentarioChofer: d.comentarioChofer.trim() } : {})
                }
              : p
          )
        );
      } else {
        setRecolecciones(prev =>
          prev.map(r =>
            r.id === d.id
              ? {
                  ...r,
                  estatus: nuevoEstUpper as Recoleccion['estatus'],
                  fechaReal: (nuevoEstUpper === 'FINALIZADO' || nuevoEstUpper === 'RECOLECTADO') ? ahora.split(' ')[0] : r.fechaReal,
                  ...((nuevoEstUpper === 'FINALIZADO' || nuevoEstUpper === 'RECOLECTADO') ? { fechaFinalizado: ahora } : {}),
                  ...(nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA'
                    ? { orden: null, incidenciaMotivo: d.incidenciaMotivo || '', incidenciaDetalle: d.incidenciaDetalle?.trim() || '', incidenciaFecha: ahora, incidenciaChofer: d.chofer, incidenciaReportadoPor: 'CHOFER' }
                    : {}),
                  ...(d.comentarioChofer?.trim() ? { comentarioChofer: d.comentarioChofer.trim() } : {})
                }
              : r
          )
        );
      }

      void (async () => {
        if (d.hoja === 'DB_PEDIDOS') {
          const currentData = pedidos.find(p => p.ticket === d.id);
          if (currentData) {
            const updateObj: any = {
              ...currentData,
              estatus: nuevoEstUpper as Pedido['estatus'],
              receptor: nuevoEstUpper === 'FINALIZADO' ? d.receptor?.toUpperCase() : (currentData.receptor || '')
            };
            if (nuevoEstUpper === 'FINALIZADO') {
              updateObj.fechaFinalizado = ahora;
              if (d.satisfaccion) updateObj.satisfaccion = d.satisfaccion;
              if (d.comentarioCliente?.trim()) updateObj.comentarioCliente = d.comentarioCliente.trim();
              if (d.firmaCliente?.trim()) {
                updateObj.firmaCliente = await ensureEvidencePath('pedidos', d.id, 'firmaCliente', d.firmaCliente, { preservePng: true });
              }
            }
            if (nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA') {
              updateObj.orden = null;
              updateObj.incidenciaMotivo = d.incidenciaMotivo || '';
              updateObj.incidenciaDetalle = d.incidenciaDetalle ? d.incidenciaDetalle.trim() : '';
              updateObj.incidenciaFecha = ahora;
              updateObj.incidenciaChofer = d.chofer;
              updateObj.incidenciaReportadoPor = 'CHOFER';
              if (d.fotos && d.fotos.length > 0) {
                updateObj.incidenciaFotos = await ensureEvidencePathsArray('pedidos', d.id, 'incidenciaFotos', d.fotos);
              }
            } else if (d.fotos && d.fotos.length > 0) {
              updateObj.fotos = await ensureEvidencePathsArray('pedidos', d.id, 'fotos', d.fotos);
            }
            if (d.comentarioChofer?.trim()) {
              updateObj.comentarioChofer = d.comentarioChofer.trim();
            }
            await rpcUpsert('pedidos', d.id, updateObj, buildPedidoExtra(updateObj));
          }
        } else {
          const currentData = recolecciones.find(r => r.id === d.id);
          if (currentData) {
            const updateObj: any = {
              ...currentData,
              estatus: nuevoEstUpper as Recoleccion['estatus'],
              fechaReal: (nuevoEstUpper === 'FINALIZADO' || nuevoEstUpper === 'RECOLECTADO') ? ahora.split(' ')[0] : (currentData.fechaReal || '')
            };
            if (nuevoEstUpper === 'FINALIZADO' || nuevoEstUpper === 'RECOLECTADO') {
              updateObj.fechaFinalizado = ahora;
            }
            if (nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA') {
              updateObj.orden = null;
              updateObj.incidenciaMotivo = d.incidenciaMotivo || '';
              updateObj.incidenciaDetalle = d.incidenciaDetalle ? d.incidenciaDetalle.trim() : '';
              updateObj.incidenciaFecha = ahora;
              updateObj.incidenciaChofer = d.chofer;
              updateObj.incidenciaReportadoPor = 'CHOFER';
              if (d.fotos && d.fotos.length > 0) {
                updateObj.incidenciaFotos = await ensureEvidencePathsArray('recolecciones', d.id, 'incidenciaFotos', d.fotos);
              }
            } else if (d.fotos && d.fotos.length > 0) {
              updateObj.fotos = await ensureEvidencePathsArray('recolecciones', d.id, 'fotos', d.fotos);
            }
            if (d.comentarioChofer?.trim()) {
              updateObj.comentarioChofer = d.comentarioChofer.trim();
            }
            await rpcUpsert('recolecciones', d.id, updateObj, buildRecoleccionExtra(updateObj));
          }
        }

        // Update driver GPS location
        const ch = choferes.find(c =>
          matchChoferRecord({ chofer: c.nombre, choferRhId: c.rhId, choferOriginal: c.origenId }, d.chofer, choferes)
        );
        if (ch) {
          await rpcUpsert(
            'choferes',
            ch.origenId || ch.id,
            {
              nombre: ch.nombre,
              lat: d.lat || ch.lat,
              lng: d.lng || ch.lng,
              ultimaUbicacion: ahora
            },
            {
              rh_id: ch.rhId || resolveChoferRhId(ch.nombre),
              lat: d.lat || ch.lat,
              lng: d.lng || ch.lng,
              ultima_ubicacion: ahora
            }
          );
        }

        // Log route transition
        const logSuffix = nuevoEstUpper === 'EN RUTA'
          ? 'iniciada'
          : nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA'
            ? 'incidencia'
            : 'finalizada';
        const logId = `${d.id}_${d.chofer}_${logSuffix}`;
        let logPayload: LogRuta | null = null;

        if (nuevoEstUpper === 'EN RUTA') {
          logPayload = {
            id: logId,
            ticketId: d.id,
            chofer: d.chofer,
            horaInicio: ahora,
            ubicacionInicio: `${d.lat},${d.lng}`
          };
        } else if (nuevoEstUpper === 'REPROGRAMAR POR INCIDENCIA') {
          logPayload = {
            id: logId,
            ticketId: d.id,
            chofer: d.chofer,
            horaIncidencia: ahora,
            ubicacionIncidencia: `${d.lat},${d.lng}`,
            incidenciaMotivo: d.incidenciaMotivo || '',
            incidenciaDetalle: d.incidenciaDetalle ? d.incidenciaDetalle.trim() : ''
          };
        } else if (nuevoEstUpper === 'FINALIZADO' || nuevoEstUpper === 'RECOLECTADO') {
          const logQuery = logs.find(l => l.ticketId === d.id && l.chofer === d.chofer && !l.horaFin);
          logPayload = {
            ...(logQuery || {}),
            id: logId,
            ticketId: d.id,
            chofer: d.chofer,
            horaFin: ahora,
            ubicacionFin: `${d.lat},${d.lng}`,
            recibio: d.receptor || (d.hoja === 'DB_RECOLECCIONES' ? 'RECOLECTADO' : '')
          };
        }

        if (logPayload) {
          await rpcUpsert('logs', logId, logPayload, buildLogExtra(logPayload));
        }

        await refrescarDatos();
      })();

      return true;
    } catch (e: any) {
      return 'Error: ' + e.toString();
    }
  };

  const subirFotoDrive = (idPedido: string, base64Data: string | string[]): string => {
    const urls = Array.isArray(base64Data) ? base64Data : (base64Data ? [base64Data] : []);
    const principalFoto = urls[0] || '';
    const cleanId = idPedido.trim();
    const upperId = idPedido.toUpperCase().trim();

    if (!principalFoto) return '';

    void (async () => {
      const targetPed = pedidos.find(p => p.ticket === cleanId || p.ticket.toUpperCase() === upperId);
      if (targetPed) {
        const ruta = await ensureEvidencePath('pedidos', targetPed.ticket, 'fotoUrl', principalFoto);
        const updated = { ...targetPed, fotoUrl: ruta };
        await rpcUpsert('pedidos', targetPed.ticket, updated, buildPedidoExtra(updated));
        await refrescarDatos();
        return;
      }

      const targetRec = recolecciones.find(r => r.id === cleanId || r.id.toUpperCase() === upperId);
      if (targetRec) {
        const ruta = await ensureEvidencePath('recolecciones', targetRec.id, 'fotoUrl', principalFoto);
        const updated = { ...targetRec, fotoUrl: ruta };
        await rpcUpsert('recolecciones', targetRec.id, updated, buildRecoleccionExtra(updated));
        await refrescarDatos();
      }
    })();

    return `logistika-evidencias/${cleanId}`;
  };

  const calcularDistanciaKm = (lat1: number | string, lng1: number | string, lat2: number | string, lng2: number | string): number => {
    const p1Lat = typeof lat1 === 'string' ? parseFloat(lat1) : lat1;
    const p1Lng = typeof lng1 === 'string' ? parseFloat(lng1) : lng1;
    const p2Lat = typeof lat2 === 'string' ? parseFloat(lat2) : lat2;
    const p2Lng = typeof lng2 === 'string' ? parseFloat(lng2) : lng2;

    if (isNaN(p1Lat) || isNaN(p1Lng) || isNaN(p2Lat) || isNaN(p2Lng)) return 5.0;

    const R = 6371;
    const dLat = (p2Lat - p1Lat) * Math.PI / 180;
    const dLng = (p2Lng - p1Lng) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(p1Lat * Math.PI / 180) * Math.cos(p2Lat * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const obtenerVelocidadPromedioYMultiplicador = (currTime: Date): { velocidadKmh: number; factorCircuito: number; overheadDeManiobraMins: number } => {
    const horas = currTime.getHours() + currTime.getMinutes() / 60;
    let velocidadKmh = 25.0;
    let overheadDeManiobraMins = 5;
    const factorCircuito = 1.35;

    if (horas >= 8.0 && horas < 10.5) {
      velocidadKmh = 14.0; overheadDeManiobraMins = 8;
    } else if (horas >= 10.5 && horas < 13.5) {
      velocidadKmh = 24.0; overheadDeManiobraMins = 5;
    } else if (horas >= 13.5 && horas < 16.0) {
      velocidadKmh = 18.0; overheadDeManiobraMins = 7;
    } else if (horas >= 16.0 && horas < 18.0) {
      velocidadKmh = 22.0; overheadDeManiobraMins = 5;
    } else if (horas >= 18.0 && horas < 20.5) {
      velocidadKmh = 11.0; overheadDeManiobraMins = 10;
    } else {
      velocidadKmh = 32.0; overheadDeManiobraMins = 3;
    }

    const diaSemana = currTime.getDay();
    if (diaSemana === 0) {
      velocidadKmh *= 1.45;
      overheadDeManiobraMins = Math.max(3, overheadDeManiobraMins - 3);
    } else if (diaSemana === 6) {
      velocidadKmh *= 1.15;
    }

    return { velocidadKmh, factorCircuito, overheadDeManiobraMins };
  };

  const calcularMinutosViaje = (
    latOri: number | string, lngOri: number | string,
    latDest: number | string, lngDest: number | string,
    currTime: Date
  ): number => {
    const distanceLineal = calcularDistanciaKm(latOri, lngOri, latDest, lngDest);
    if (distanceLineal < 0.18) return 3;
    const { velocidadKmh, factorCircuito, overheadDeManiobraMins } = obtenerVelocidadPromedioYMultiplicador(currTime);
    const distanciaCalle = distanceLineal * factorCircuito;
    const horasViaje = distanciaCalle / velocidadKmh;
    const minsCalculado = Math.round(horasViaje * 60) + overheadDeManiobraMins;
    return Math.max(7, minsCalculado);
  };

  const _calcularCronograma = (ruta: any[], targetDate: string, nombreChofer: string, ticketStartingNow?: string) => {
    const cronograma: any[] = [];
    const TIEMPO_DESCARGA = 30;
    const MARGEN_VENTANA = 25;

    let currTime = new Date(`${targetDate}T08:30:00`);
    const todayStr = getMexicoCityDateStr();
    const isToday = targetDate === todayStr;
    const now = new Date();

    let lastLat: number | string = 19.367508;
    let lastLng: number | string = -99.284752;

    const primerItem = ruta[0];
    if (primerItem?.tienda) {
      const st = tiendas.find(t => t.nombre.toUpperCase().trim() === primerItem.tienda.toUpperCase().trim());
      if (st) {
        const geoStore = mockGeocode(st.direccion || '');
        lastLat = geoStore.latitude;
        lastLng = geoStore.longitude;
      }
    }

    ruta.forEach(item => {
      const logEntry = logs.find(l => l.ticketId === item.id && matchChoferRecord(l, nombreChofer, choferes));
      const estatusUpper = (item.estatus || '').toUpperCase();
      let tieneHoraInicio = estatusUpper === 'EN RUTA' || estatusUpper === 'FINALIZADO' || estatusUpper === 'RECOLECTADO';
      let tieneHoraFin = estatusUpper === 'FINALIZADO' || estatusUpper === 'RECOLECTADO';

      let horaInicioVal = logEntry?.horaInicio ? new Date(logEntry.horaInicio) : null;
      let horaFinVal = logEntry?.horaFin ? new Date(logEntry.horaFin) : null;

      const destLat = item.lat || 19.367508;
      const destLng = item.lng || -99.284752;

      if (item.id === ticketStartingNow) {
        tieneHoraInicio = true;
        tieneHoraFin = false;
        horaInicioVal = now;
      }

      if (tieneHoraFin) {
        let displayHoraFin = '';
        if (horaFinVal) {
          displayHoraFin = horaFinVal.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        } else if (item.fechaFinalizado) {
          try {
            const dateParts = item.fechaFinalizado.split(' ');
            const parsed = new Date(dateParts[0] + 'T' + (dateParts[1] || '12:00:00'));
            if (!isNaN(parsed.getTime())) {
              horaFinVal = parsed;
              displayHoraFin = parsed.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
            }
          } catch {}
        }
        if (!displayHoraFin) {
          horaFinVal = now;
          displayHoraFin = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        }
        cronograma.push({
          id: item.id,
          tipo: item.tipo,
          destino: item.destino,
          direccion: item.direccion,
          realizado: true,
          enRuta: false,
          ventana: 'FINALIZADO: ' + displayHoraFin
        });
        currTime = horaFinVal;
      } else if (tieneHoraInicio && (horaInicioVal || item.id === ticketStartingNow)) {
        currTime = horaInicioVal || now;
        const minutosViaje = calcularMinutosViaje(lastLat, lastLng, destLat, destLng, currTime);
        const llegada = new Date(currTime.getTime() + minutosViaje * 60000);
        const ventanaFin = new Date(llegada.getTime() + MARGEN_VENTANA * 60000);
        cronograma.push({
          id: item.id,
          tipo: item.tipo,
          destino: item.destino,
          direccion: item.direccion,
          realizado: false,
          enRuta: true,
          ventana: 'ESTIMADO: ' +
            llegada.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }) + ' - ' +
            ventanaFin.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
        });
        currTime = new Date(ventanaFin.getTime() + TIEMPO_DESCARGA * 60000);
      } else {
        if (isToday) currTime = new Date(Math.max(currTime.getTime(), now.getTime()));
        const minutosViaje = calcularMinutosViaje(lastLat, lastLng, destLat, destLng, currTime);
        const llegada = new Date(currTime.getTime() + minutosViaje * 60000);
        const ventanaFin = new Date(llegada.getTime() + MARGEN_VENTANA * 60000);
        cronograma.push({
          id: item.id,
          tipo: item.tipo,
          destino: item.destino,
          direccion: item.direccion,
          realizado: false,
          enRuta: false,
          ventana:
            llegada.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }) + ' - ' +
            ventanaFin.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
        });
        currTime = new Date(ventanaFin.getTime() + TIEMPO_DESCARGA * 60000);
      }

      lastLat = destLat;
      lastLng = destLng;
    });

    return cronograma;
  };

  const obtenerProyeccionRuta = (nombreChofer: string, fechaFila: string, ticketStartingNow?: string) => {
    const targetDate = normalizarFecha(fechaFila || new Date());
    const rutaUnificada: any[] = [];

    pedidos.forEach(p => {
      if (
        p.tipoEnvio !== 'PAQUETERIA' &&
        p.estatus !== 'EN PAQUETERÍA' &&
        p.estatus !== 'CORREGIR DATOS' &&
        p.estatus !== 'RECARGADO' &&
        matchChoferRecord(p, nombreChofer, choferes) &&
        normalizarFecha(p.dateenv || '') === targetDate &&
        p.estatus !== 'REPROGRAMAR POR INCIDENCIA'
      ) {
        rutaUnificada.push({
          id: p.ticket,
          tipo: 'ENTREGA',
          destino: p.cliente,
          direccion: p.dir,
          orden: p.orden || 99,
          lat: p.lat,
          lng: p.lng,
          tienda: p.tienda,
          estatus: p.estatus,
          fechaFinalizado: p.fechaFinalizado
        });
      }
    });

    recolecciones.forEach(r => {
      const rDate = r.fechaReal || r.fechaDisponible;
      if (matchChoferRecord(r, nombreChofer, choferes) && normalizarFecha(rDate || '') === targetDate) {
        rutaUnificada.push({
          id: r.id,
          tipo: 'RECOLECCIÓN',
          destino: r.proveedor,
          direccion: r.direccion,
          orden: r.orden || 99,
          lat: r.lat,
          lng: r.lng,
          tienda: '',
          estatus: r.estatus,
          fechaFinalizado: r.fechaFinalizado
        });
      }
    });

    rutaUnificada.sort((a, b) => a.orden - b.orden);

    let earliestActivity: Date | null = null;
    rutaUnificada.forEach(item => {
      const logEntry = logs.find(l => l.ticketId === item.id && matchChoferRecord(l, nombreChofer, choferes));
      if (logEntry?.horaInicio) {
        const d = new Date(logEntry.horaInicio);
        if (!earliestActivity || d < earliestActivity) earliestActivity = d;
      }
      if (logEntry?.horaFin) {
        const d = new Date(logEntry.horaFin);
        if (!earliestActivity || d < earliestActivity) earliestActivity = d;
      }
    });

    if (ticketStartingNow) earliestActivity = new Date();

    const formatTo12h = (d: Date): string =>
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

    const displayInicio = earliestActivity ? formatTo12h(earliestActivity) : 'Pendiente (Al iniciar primer recorrido)';
    const crono = _calcularCronograma(rutaUnificada, targetDate, nombreChofer, ticketStartingNow);

    return {
      inicio: displayInicio,
      fechaConsultada: formatedDisplayDate(targetDate),
      ruta: crono
    };
  };

  const obtenerProyeccionRutaPorTienda = (ticket: string, tienda: string) => {
    const p = pedidos.find(x => x.ticket.toUpperCase() === ticket.toUpperCase());
    if (!p || !p.chofer || !p.dateenv) {
      return { ok: false, msg: 'Este pedido aún no tiene chofer o fecha asignada.' };
    }

    const proy = obtenerProyeccionRuta(p.chofer, p.dateenv);
    const ticketIdsDeTienda = pedidos
      .filter(x => matchPedidoToTienda(x, tienda, tiendas))
      .map(x => x.ticket.toUpperCase());

    const rutaMarcada = proy.ruta.map(item => ({
      ...item,
      esDeTienda: ticketIdsDeTienda.includes(item.id.toUpperCase())
    }));

    return {
      ok: true,
      chofer: p.chofer,
      fechaConsultada: proy.fechaConsultada,
      inicio: proy.inicio,
      ruta: rutaMarcada
    };
  };

  const obtenerEtaParaTicket = (chofer: string, idTicket: string, targetDate: string, startingNow: boolean = false): string => {
    try {
      const proy = obtenerProyeccionRuta(chofer, targetDate, startingNow ? idTicket : undefined);
      const parada = proy.ruta.find(x => x.id === idTicket);
      if (parada?.ventana) {
        const v = parada.ventana.replace('ESTIMADO:', '').trim();
        const partes = v.split('-');
        if (partes.length === 2) return 'entre las ' + partes[0].trim() + ' y las ' + partes[1].trim();
        return v;
      }
      return 'en los próximos minutos';
    } catch {
      return 'en los próximos minutos';
    }
  };

  // Catalog CRUD via gtlog_upsert / gtlog_delete
  const agregarChofer = (nombre: string) => {
    const clean = nombre.trim();
    if (!clean) return;
    const rhId = resolveChoferRhId(clean) || `ch-${Date.now()}`;
    const payload: ChoferConfig = {
      id: rhId,
      rhId,
      origenId: rhId,
      nombre: clean,
      lat: 19.367508,
      lng: -99.284752,
      ultimaUbicacion: ''
    };
    setChoferes(prev => [...prev, payload]);
    void (async () => {
      await rpcUpsert('choferes', rhId, payload, { rh_id: rhId, lat: payload.lat, lng: payload.lng, ultima_ubicacion: null });
      await refrescarDatos();
    })();
  };

  const editarChofer = (filaIdx: number, nombre: string) => {
    const idx = filaIdx - 2;
    const target = choferes[idx];
    if (!target) return;
    const updated = { ...target, nombre: nombre.trim() };
    setChoferes(prev => prev.map((c, i) => (i === idx ? updated : c)));
    void (async () => {
      await rpcUpsert('choferes', target.origenId || target.id, updated, {
        rh_id: target.rhId || resolveChoferRhId(updated.nombre),
        lat: updated.lat ?? null,
        lng: updated.lng ?? null,
        ultima_ubicacion: updated.ultimaUbicacion || null
      });
      await refrescarDatos();
    })();
  };

  const eliminarChofer = (filaIdx: number) => {
    const idx = filaIdx - 2;
    const target = choferes[idx];
    if (!target) return;
    setChoferes(prev => prev.filter((_, i) => i !== idx));
    void (async () => {
      await rpcDelete('choferes', target.origenId || target.id);
      await refrescarDatos();
    })();
  };

  const agregarProveedor = (data: ProveedorConfig) => {
    const docId = data.nombre.toUpperCase().trim().replace(/\//g, '-');
    const payload: ProveedorConfig = {
      nombre: data.nombre.toUpperCase(),
      direccion: data.direccion.toUpperCase(),
      referencia: data.referencia.toUpperCase()
    };
    setProveedores(prev => [...prev, payload].sort((a, b) => a.nombre.localeCompare(b.nombre)));
    void (async () => {
      await rpcUpsert('proveedores', docId, payload);
      await refrescarDatos();
    })();
  };

  const editarProveedor = (filaIdx: number, data: ProveedorConfig) => {
    const idx = filaIdx - 2;
    const target = proveedores[idx];
    if (!target) return;
    const oldDocId = target.nombre.toUpperCase().trim().replace(/\//g, '-');
    const newDocId = data.nombre.toUpperCase().trim().replace(/\//g, '-');
    const payload: ProveedorConfig = {
      nombre: data.nombre.toUpperCase(),
      direccion: data.direccion.toUpperCase(),
      referencia: data.referencia.toUpperCase()
    };
    void (async () => {
      if (oldDocId !== newDocId) await rpcDelete('proveedores', oldDocId);
      await rpcUpsert('proveedores', newDocId, payload);
      await refrescarDatos();
    })();
  };

  const eliminarProveedor = (filaIdx: number) => {
    const idx = filaIdx - 2;
    const target = proveedores[idx];
    if (!target) return;
    const docId = target.nombre.toUpperCase().trim().replace(/\//g, '-');
    setProveedores(prev => prev.filter((_, i) => i !== idx));
    void (async () => {
      await rpcDelete('proveedores', docId);
      await refrescarDatos();
    })();
  };

  const guardarPaqueteria = async (
    data: { id?: string; nombre: string; direccion: string; telefono: string },
    previousId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const nombreClean = data.nombre.toUpperCase().trim();
      if (!nombreClean) return { success: false, error: 'El nombre de la paquetería es obligatorio.' };
      const newId = nombreClean.replace(/\//g, '-');
      const prevIdClean = previousId ? previousId.toUpperCase().trim().replace(/\//g, '-') : newId;

      if (prevIdClean !== newId) {
        if (paqueterias.some(p => p.id.toUpperCase().trim() === newId)) {
          return { success: false, error: `Ya existe una paquetería registrada como "${nombreClean}".` };
        }
        await rpcDelete('paqueterias', prevIdClean);
      }

      const payload: PaqueteriaConfig = {
        id: newId,
        nombre: nombreClean,
        direccion: (data.direccion || '').toUpperCase().trim(),
        telefono: (data.telefono || '').trim()
      };
      const res = await rpcUpsert('paqueterias', newId, payload);
      if (!res.ok) return { success: false, error: res.error };
      await refrescarDatos();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error al guardar paquetería.' };
    }
  };

  const eliminarPaqueteria = async (id: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const docId = id.toUpperCase().trim().replace(/\//g, '-');
      const res = await rpcDelete('paqueterias', docId);
      if (!res.ok) return { success: false, error: res.error };
      await refrescarDatos();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error al eliminar paquetería.' };
    }
  };

  const agregarTienda = (data: TiendaConfig) => {
    const rhId = data.rhId || resolveSucursalRhId(data.nombre) || data.nombre.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
    const payload: TiendaConfig = {
      rhId,
      nombre: data.nombre.toUpperCase(),
      direccion: data.direccion.toUpperCase(),
      siglas: data.siglas.toUpperCase()
    };
    setTiendas(prev => [...prev, payload].sort((a, b) => a.nombre.localeCompare(b.nombre)));
    void (async () => {
      await rpcUpsert('tiendas', rhId, payload, { rh_id: rhId, siglas: payload.siglas, direccion: payload.direccion });
      await refrescarDatos();
    })();
  };

  const editarTienda = (filaIdx: number, data: TiendaConfig) => {
    const idx = filaIdx - 2;
    const target = tiendas[idx];
    if (!target) return;
    const rhId = target.rhId || resolveSucursalRhId(target.nombre) || target.nombre.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
    const payload: TiendaConfig = {
      rhId,
      nombre: data.nombre.toUpperCase(),
      direccion: data.direccion.toUpperCase(),
      siglas: data.siglas.toUpperCase()
    };
    setTiendas(prev => prev.map((t, i) => (i === idx ? payload : t)));
    void (async () => {
      await rpcUpsert('tiendas', rhId, payload, { rh_id: rhId, siglas: payload.siglas, direccion: payload.direccion });
      await refrescarDatos();
    })();
  };

  const eliminarTienda = (filaIdx: number) => {
    const idx = filaIdx - 2;
    const target = tiendas[idx];
    if (!target) return;
    const rhId = target.rhId || resolveSucursalRhId(target.nombre) || target.nombre.toUpperCase().trim().replace(/\//g, '-');
    setTiendas(prev => prev.filter((_, i) => i !== idx));
    void (async () => {
      await rpcDelete('tiendas', rhId);
      await refrescarDatos();
    })();
  };

  const eliminarPedidoAdmin = (ticket: string) => {
    const ticketB = ticket.trim().toUpperCase();
    setPedidos(prev => prev.filter(p => p.ticket.toUpperCase() !== ticketB));
    void (async () => {
      await rpcDelete('pedidos', ticketB);
      await refrescarDatos();
    })();
    return { success: true };
  };

  const eliminarRecoleccionAdmin = (id: string) => {
    const idB = id.trim().toUpperCase();
    setRecolecciones(prev => prev.filter(r => r.id.toUpperCase() !== idB));
    void (async () => {
      await rpcDelete('recolecciones', idB);
      await refrescarDatos();
    })();
    return { success: true };
  };

  const modificarPedidoAdmin = (data: any) => {
    try {
      const ticketUpper = data.ticket.toUpperCase().trim();
      const prevData = pedidos.find(p => p.ticket.toUpperCase() === ticketUpper);
      if (!prevData) return { success: false, error: 'Pedido no encontrado.' };

      let dirFinal = '';
      if (data.entregaEnTienda) {
        const dirTienda = tiendas.find(t => t.nombre.toUpperCase().trim() === data.tienda.toUpperCase().trim())?.direccion || '';
        dirFinal = '(ENTREGA EN TIENDA:) ' + dirTienda;
      } else {
        const prefijo = data.numInt ? `(INT. ${data.numInt.toUpperCase()}) ` : '';
        dirFinal = (prefijo + (data.dir || '')).toUpperCase().trim();
      }

      const { latitude, longitude } = mockGeocode(dirFinal);
      const estabaEnCorreccion = String(prevData.estatus || '').toUpperCase() === 'CORREGIR DATOS';
      const updateObj: Pedido = {
        ...prevData,
        cliente: data.cliente.toUpperCase(),
        tel: data.tel,
        dir: dirFinal,
        ref: data.ref.toUpperCase(),
        tipo: data.tipo,
        obs: data.obs.toUpperCase(),
        lat: latitude,
        lng: longitude,
        ...(estabaEnCorreccion
          ? { estatus: 'RECARGADO', errorCapturaCorregidoFecha: getMexicoCityDateTimeStr() }
          : {})
      };

      setPedidos(prev => prev.map(p => (p.ticket.toUpperCase() === ticketUpper ? updateObj : p)));
      void (async () => {
        await rpcUpsert('pedidos', ticketUpper, updateObj, buildPedidoExtra(updateObj));
        await refrescarDatos();
      })();
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  const modificarRecoleccionAdmin = (data: any) => {
    try {
      const idUpper = data.id.toUpperCase().trim();
      const prevData = recolecciones.find(r => r.id.toUpperCase() === idUpper);
      if (!prevData) return { success: false, error: 'Recolección no encontrada.' };

      const { latitude, longitude } = mockGeocode(data.direccion || '');
      const updateObj: any = {
        ...prevData,
        proveedor: data.proveedor.toUpperCase(),
        direccion: data.direccion.toUpperCase(),
        referencias: data.referencias.toUpperCase(),
        material: data.material.toUpperCase(),
        fechaDisponible: data.fechaDisp,
        lat: latitude,
        lng: longitude
      };
      if (data.captura !== undefined && !isBase64DataUrl(data.captura)) {
        updateObj.captura = data.captura;
      }

      setRecolecciones(prev => prev.map(r => (r.id.toUpperCase() === idUpper ? updateObj : r)));
      void (async () => {
        if (data.captura !== undefined) {
          updateObj.captura = data.captura
            ? await ensureEvidencePath('recolecciones', idUpper, 'captura', data.captura)
            : '';
        }
        await rpcUpsert('recolecciones', idUpper, updateObj, buildRecoleccionExtra(updateObj));
        await refrescarDatos();
      })();
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  const archivarFinalizados = (): string => {
    const ahoraStr = getMexicoCityDateTimeStr();
    const finalizadosPedidos = pedidos.filter(p => p.estatus === 'FINALIZADO');
    const finalizadosRecs = recolecciones.filter(r => r.estatus === 'FINALIZADO' || r.estatus === 'RECOLECTADO');

    if (finalizadosPedidos.length === 0 && finalizadosRecs.length === 0) {
      return 'No se encontraron entregas o recolecciones finalizadas elegibles para archivo en este momento.';
    }

    void (async () => {
      for (const p of finalizadosPedidos) {
        const archivedItem: HistorialEntrega = {
          ...p,
          fechaFinalizado: p.fechaFinalizado || ahoraStr,
          fechaArchivado: ahoraStr
        };
        const res = await rpcUpsert('historial_entregas', p.ticket, archivedItem, buildPedidoExtra(archivedItem));
        if (res.ok) await rpcDelete('pedidos', p.ticket);
      }
      for (const r of finalizadosRecs) {
        const archivedItem: HistorialRecoleccion = {
          ...r,
          fechaFinalizado: r.fechaFinalizado || ahoraStr,
          fechaArchivado: ahoraStr
        };
        const res = await rpcUpsert('historial_recolecciones', r.id, archivedItem, buildRecoleccionExtra(archivedItem));
        if (res.ok) await rpcDelete('recolecciones', r.id);
      }
      await refrescarDatos();
    })();

    return `Archivado iniciado: ${finalizadosPedidos.length} entregas y ${finalizadosRecs.length} recolecciones movidas al historial.`;
  };

  const guardarLocalPendiente = (entrega: any) => {
    setOfflineQueue(prev => [...prev, entrega]);
  };

  const sincronizarPendientesLocales = async (): Promise<number> => {
    if (offlineQueue.length === 0) return 0;
    const count = offlineQueue.length;
    offlineQueue.forEach(item => {
      actualizarEstatusChofer({
        id: item.id,
        hoja: item.hoja,
        nuevoEstatus: item.nuevoEstatus,
        chofer: item.chofer,
        lat: item.lat,
        lng: item.lng,
        receptor: item.receptor,
        fotos: item.fotos,
        comentarioChofer: item.comentarioChofer,
        satisfaccion: item.satisfaccion,
        comentarioCliente: item.comentarioCliente,
        firmaCliente: item.firmaCliente,
        incidenciaMotivo: item.incidenciaMotivo,
        incidenciaDetalle: item.incidenciaDetalle
      });
    });
    setOfflineQueue([]);
    return count;
  };

  const clearOfflineQueue = () => {
    setOfflineQueue([]);
  };

  const reemplazarTablaDirecta = (tabla: string, nuevosDatos: any[]): { success: boolean; error?: string } => {
    if (!Array.isArray(nuevosDatos)) {
      return { success: false, error: 'Los datos deben ser un Arreglo (Array) válido de JSON.' };
    }
    let colName = '';
    let keyField = '';
    switch (tabla) {
      case 'DB_PEDIDOS': colName = 'pedidos'; keyField = 'ticket'; break;
      case 'DB_RECOLECCIONES': colName = 'recolecciones'; keyField = 'id'; break;
      case 'DB_CHOFERES': colName = 'choferes'; keyField = 'id'; break;
      case 'DB_PROVEEDORES': colName = 'proveedores'; keyField = 'nombre'; break;
      case 'DB_PAQUETERIAS': colName = 'paqueterias'; keyField = 'id'; break;
      case 'DB_TIENDAS': colName = 'tiendas'; keyField = 'nombre'; break;
      case 'DB_HIST_ENTREGAS': colName = 'historial_entregas'; keyField = 'ticket'; break;
      case 'DB_HIST_RECOLECCIONES': colName = 'historial_recolecciones'; keyField = 'id'; break;
      case 'DB_UNIDADES': colName = 'unidades'; keyField = 'id'; break;
      case 'DB_LOGS': colName = 'logs'; keyField = 'id'; break;
      case 'DB_KILOMETRAJE': colName = 'kilometrajes'; keyField = 'id'; break;
      case 'DB_MANTENIMIENTOS': colName = 'mantenimientos_unidades'; keyField = 'id'; break;
      case 'DB_CARGAS_GASOLINA': colName = 'cargas_gasolina'; keyField = 'id'; break;
      default:
        return { success: false, error: `Tabla '${tabla}' no identificada.` };
    }

    const preserveExactCase = ['unidades', 'logs', 'kilometrajes', 'mantenimientos_unidades', 'cargas_gasolina'].includes(colName);

    void (async () => {
      for (let i = 0; i < nuevosDatos.length; i++) {
        const item = nuevosDatos[i];
        const fallbackKey = colName === 'logs'
          ? `${item.ticketId || 'LOG'}_${item.chofer || 'SYS'}_${item.horaInicio || item.horaFin || item.horaIncidencia || i}`
          : (item[keyField] ?? `ROW_${i}`);
        const rawKey = String(item[keyField] || fallbackKey).trim().replace(/\//g, '-');
        const docId = preserveExactCase ? rawKey : rawKey.toUpperCase();
        let extra: Record<string, any> = {};
        if (colName === 'pedidos' || colName === 'historial_entregas') extra = buildPedidoExtra(item);
        else if (colName === 'recolecciones' || colName === 'historial_recolecciones') extra = buildRecoleccionExtra(item);
        else if (colName === 'kilometrajes') extra = buildKilometrajeExtra(item);
        else if (colName === 'logs') extra = buildLogExtra(item);
        else if (colName === 'mantenimientos_unidades' || colName === 'cargas_gasolina') extra = { unidad_id: item.unidadId || null };

        await rpcUpsert(colName, docId, item, extra);
      }
      await refrescarDatos();
    })();

    return { success: true };
  };

  const guardarKilometrajeHoy = async (
    chofer: string,
    fecha: string,
    base64Foto: string,
    unidadId?: string,
    kmValue?: number
  ): Promise<boolean> => {
    try {
      const docId = `${chofer}_${fecha}`;
      const nowStr = getMexicoCityDateTimeStr();
      const fotoPath = base64Foto
        ? await ensureEvidencePath('kilometrajes', docId, 'foto', base64Foto)
        : '';

      const payload: KilometrajeRegistro = {
        id: docId,
        chofer,
        fecha,
        foto: fotoPath,
        fechaAlta: nowStr,
        unidadId: unidadId || '',
        kmValue: kmValue !== undefined ? kmValue : undefined
      };
      const res = await rpcUpsert('kilometrajes', docId, payload, buildKilometrajeExtra(payload));
      if (!res.ok) return false;
      await refrescarDatos();
      return true;
    } catch (err) {
      console.error('[Supabase] Error guardando kilometraje:', err);
      return false;
    }
  };

  const guardarUnidadFichaAdmin = async (
    unit: UnidadConfig,
    previousId?: string
  ): Promise<{ success: boolean; error?: string; renamedLogs?: number; renamedMants?: number }> => {
    try {
      const newId = String(unit.id || '').trim().replace(/\//g, '-');
      if (!newId) return { success: false, error: 'El nombre o ID de la unidad es obligatorio.' };

      const prevIdClean = previousId ? String(previousId).trim().replace(/\//g, '-') : newId;
      const isRename = prevIdClean !== newId;

      if (isRename) {
        const collision = unidades.some(
          u => u.id.trim().toLowerCase() === newId.toLowerCase() && u.id.trim() !== prevIdClean
        );
        if (collision) return { success: false, error: `Ya existe otra unidad registrada como "${newId}".` };
      }

      const sanitized = cleanPayload({ ...unit, id: newId });
      const res = await rpcUpsert('unidades', newId, sanitized);
      if (!res.ok) return { success: false, error: res.error };

      let renamedLogs = 0;
      let renamedMants = 0;

      if (isRename) {
        await rpcDelete('unidades', prevIdClean);

        for (const k of kilometrajes) {
          if ((k.unidadId || '').trim().toLowerCase() === prevIdClean.toLowerCase()) {
            const upd = { ...k, unidadId: newId };
            await rpcUpsert('kilometrajes', k.id, upd, buildKilometrajeExtra(upd));
            renamedLogs++;
          }
        }
        for (const m of mantenimientosUnidades) {
          if ((m.unidadId || '').trim().toLowerCase() === prevIdClean.toLowerCase()) {
            const upd = { ...m, unidadId: newId };
            await rpcUpsert('mantenimientos_unidades', m.id, upd, { unidad_id: newId });
            renamedMants++;
          }
        }
        for (const g of cargasGasolina) {
          if ((g.unidadId || '').trim().toLowerCase() === prevIdClean.toLowerCase()) {
            const upd = { ...g, unidadId: newId, placa: unit.placa || g.placa || '' };
            await rpcUpsert('cargas_gasolina', g.id, upd, { unidad_id: newId });
            renamedMants++;
          }
        }
      }

      await refrescarDatos();
      return { success: true, renamedLogs, renamedMants };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error al guardar ficha de unidad.' };
    }
  };

  const guardarMantenimientoUnidad = async (
    registro: MantenimientoRegistro,
    actualizarUltimoServicio: boolean = false
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const docId = String(registro.id || `MNT-${Date.now()}`).trim().replace(/\//g, '-');
      const nowStr = getMexicoCityDateTimeStr();
      const payload = cleanPayload({
        ...registro,
        id: docId,
        creadoEn: registro.creadoEn || nowStr
      });
      const res = await rpcUpsert('mantenimientos_unidades', docId, payload, { unidad_id: registro.unidadId || null });
      if (!res.ok) return { success: false, error: res.error };

      if (actualizarUltimoServicio && registro.unidadId) {
        const unitIdClean = String(registro.unidadId).trim().replace(/\//g, '-');
        const existingUnit = unidades.find(u => u.id.trim().toLowerCase() === unitIdClean.toLowerCase());
        const unitObj = {
          ...(existingUnit || { id: unitIdClean, placa: '', rendimiento: 9, combustiblePrecio: 24.5 }),
          kmUltimoServicio: Number(registro.kilometraje) || 0,
          fechaUltimoServicio: registro.fecha
        };
        await rpcUpsert('unidades', unitObj.id, unitObj);
      }

      await refrescarDatos();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error al guardar mantenimiento.' };
    }
  };

  const eliminarMantenimientoUnidad = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const res = await rpcDelete('mantenimientos_unidades', id);
    if (!res.ok) return { success: false, error: res.error };
    await refrescarDatos();
    return { success: true };
  };

  const guardarCargaGasolina = async (registro: CargaGasolina): Promise<{ success: boolean; error?: string }> => {
    try {
      const docId = String(registro.id || `GAS-${Date.now()}`).trim().replace(/\//g, '-');
      const nowStr = getMexicoCityDateTimeStr();
      const litros = Number(registro.litros) || 0;
      const monto = Number(registro.monto) || 0;
      const precioLitro = litros > 0 ? Number((monto / litros).toFixed(2)) : 0;
      const payload = cleanPayload({
        ...registro,
        id: docId,
        litros,
        monto,
        precioLitro,
        creadoEn: registro.creadoEn || nowStr
      });
      const res = await rpcUpsert('cargas_gasolina', docId, payload, { unidad_id: registro.unidadId || null });
      if (!res.ok) return { success: false, error: res.error };
      await refrescarDatos();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error al guardar carga de gasolina.' };
    }
  };

  const eliminarCargaGasolina = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const res = await rpcDelete('cargas_gasolina', id);
    if (!res.ok) return { success: false, error: res.error };
    await refrescarDatos();
    return { success: true };
  };

  return (
    <LogistikaContext.Provider value={{
      pedidos,
      recolecciones,
      choferes,
      proveedores,
      paqueterias,
      tiendas,
      logs,
      historialEntregas,
      historialRecolecciones,
      kilometrajes,
      unidades,
      mantenimientosUnidades,
      cargasGasolina,

      miAcceso,
      sucursalesActivas,
      choferesActivos,
      evidencias,
      lastSyncedAt,
      isRefreshing,
      syncError,
      autoRefreshSec,
      setAutoRefreshSec,
      refrescarDatos,
      exportarBootCompleto,
      buscarClientesCRM,
      obtenerGastosFlotilla,
      obtenerTelefonosClientesCRM,

      guardarKilometrajeHoy,
      guardarUnidadFichaAdmin,
      guardarMantenimientoUnidad,
      eliminarMantenimientoUnidad,
      guardarCargaGasolina,
      eliminarCargaGasolina,

      guardarPedidoTienda,
      verificarTicketExistente,
      guardarDictamenCompras,
      guardarSolicitudDesdeCompras,
      crearNuevaRecoleccion,

      actualizarPedidoLogistica,
      actualizarRecoleccionLogistica,
      guardarServicioConOrden,
      asignarPaqueteriaPedido,
      finalizarPedidoOficina,
      finalizarRecoleccionOficina,
      reportarIncidenciaRecoleccionOficina,
      reportarErrorCapturaPedido,

      obtenerSiguienteOrdenGlobal,
      moverOrden,
      liberarOrden,

      obtenerTareasChofer,
      actualizarEstatusChofer,
      subirFotoDrive,
      obtenerEtaParaTicket,

      obtenerProyeccionRuta,
      obtenerProyeccionRutaPorTienda,

      agregarChofer,
      editarChofer,
      eliminarChofer,
      agregarProveedor,
      editarProveedor,
      eliminarProveedor,
      guardarPaqueteria,
      eliminarPaqueteria,
      agregarTienda,
      editarTienda,
      eliminarTienda,

      eliminarPedidoAdmin,
      eliminarRecoleccionAdmin,
      modificarPedidoAdmin,
      modificarRecoleccionAdmin,

      archivarFinalizados,
      reemplazarTablaDirecta,

      initialDataLoaded,
      offlineQueue,
      guardarLocalPendiente,
      sincronizarPendientesLocales,
      clearOfflineQueue
    }}>
      {children}
    </LogistikaContext.Provider>
  );
};

export const useLogistika = () => {
  const context = useContext(LogistikaContext);
  if (!context) {
    throw new Error('useLogistika must be used within a LogistikaProvider');
  }
  return context;
};
