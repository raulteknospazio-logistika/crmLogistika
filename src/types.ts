/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Pedido {
  ticket: string; // Col A
  fecha: string; // Col B
  tienda: string; // Col C
  cliente: string; // Col D
  tel: string; // Col E
  dir: string; // Col F
  ref: string; // Col G
  tipo: string; // Col H (Todo el Ticket | Entrega Parcial)
  obs: string; // Col I
  estatus: 'CARGADO' | 'RECARGADO' | 'CORREGIR DATOS' | 'PENDIENTE' | 'EN PROCESO / COMPRA' | 'PARCIAL' | 'ENTREGA INMEDIATA' | 'REVISADO' | 'PROGRAMADO' | 'EN RUTA' | 'EN PAQUETERÍA' | 'FINALIZADO' | 'REPROGRAMAR POR INCIDENCIA'; // Col J
  tipoEnvio?: 'CHOFER' | 'PAQUETERIA';
  paqueteriaNombre?: string;
  paqueteriaCosto?: number;
  paqueteriaGuia?: string;
  comprasObs?: string; // Col K
  comprasUbic?: string; // Col L
  chofer?: string; // Col M
  dateenv?: string; // Col N (dd-MMM-yyyy or yyyy-MM-dd)
  orden?: number | null; // Col O
  obsLogistica?: string; // Col P
  lat?: number | string; // Col Q
  lng?: number | string; // Col R
  receptor?: string; // Col S
  fotoUrl?: string; // Col T (Foto Ticket URL)
  fotos?: string[]; // Array of multiple delivery photo URLs or base64s
  dateped?: string; // formatted date for admin view
  numInt?: string;
  fechaFinalizado?: string;
  captura?: string; // Screenshot capture file (base64)
  comentarioChofer?: string; // Driver final comments
  incidenciaMotivo?: string; // Incidence reason option selected by driver
  incidenciaDetalle?: string; // Additional details when 'Otros' is selected
  incidenciaFecha?: string; // Timestamp when incidence was reported
  incidenciaChofer?: string; // Driver who reported the incidence
  incidenciaFotos?: string[]; // Optional photo evidence attached to incidence
  errorCapturaMotivo?: string; // Capture error reason reported by Logistics/Admin
  errorCapturaDetalle?: string; // Detailed explanation of what store must fix
  errorCapturaFecha?: string; // Timestamp when capture error was reported
  errorCapturaReportadoPor?: string; // LOGISTICA or ADMIN
  errorCapturaCorregidoFecha?: string; // Timestamp when store fixed and reloaded the order
  satisfaccion?: 'ENOJADO' | 'NORMAL' | 'ALEGRE'; // Customer satisfaction rating at delivery
  comentarioCliente?: string; // Customer feedback comments at delivery
  firmaCliente?: string; // Customer touch signature (storage path or legacy URL)
  crmClientId?: string | null; // Optional read-only link to crm_clients.id
  sucursalRhId?: string | null; // Official Supabase sucursal_rh_id column
  sucursalOriginal?: string | null; // Original Firebase store label preserved in Supabase
  choferRhId?: string | null; // Official Supabase chofer_rh_id column
  choferOriginal?: string | null; // Original Firebase driver label preserved in Supabase
}

export interface Recoleccion {
  id: string; // Col A (REC-XXX)
  solicitante: 'COMPRAS' | 'LOGISTICA'; // Col B
  proveedor: string; // Col C
  direccion: string; // Col D
  referencias: string; // Col E
  material: string; // Col F
  fechaDisponible: string; // Col G (yyyy-MM-dd)
  chofer?: string; // Col H
  fechaReal?: string; // Col I
  estatus: 'SOLICITADO' | 'PENDIENTE' | 'REVISADO' | 'PROGRAMADO' | 'EN RUTA' | 'RECOLECTADO' | 'FINALIZADO' | 'REPROGRAMAR POR INCIDENCIA'; // Col J
  fechaAlta?: string; // Col K
  orden?: number | null; // Col L
  lat?: number | string; // Col M
  lng?: number | string; // Col N
  fotoUrl?: string; // Optional single photo
  fotos?: string[]; // Optional array of multiple photos
  fechaFinalizado?: string;
  captura?: string; // Screenshot capture file (base64)
  comentarioChofer?: string; // Driver final comments
  incidenciaMotivo?: string; // Incidence reason reported by driver or logistics
  incidenciaDetalle?: string; // Detailed incidence comments
  incidenciaFecha?: string; // Timestamp when incidence was reported
  incidenciaChofer?: string; // Driver associated with incidence
  incidenciaReportadoPor?: string; // CHOFER | LOGISTICA | ADMIN
  incidenciaFotos?: string[]; // Optional photo evidence attached to incidence
  choferRhId?: string | null;
  choferOriginal?: string | null;
}

export interface KilometrajeRegistro {
  id: string; // `${chofer}_${fecha}`
  chofer: string;
  fecha: string;
  foto: string; // Odometer photo (base64)
  fechaAlta: string;
  unidadId?: string; // vehicle linked to this reading
  kmValue?: number; // numeric mileage reading
  choferRhId?: string | null;
  choferOriginal?: string | null;
}

export interface MantenimientoRegistro {
  id: string; // e.g. `MNT-${timestamp}`
  unidadId: string;
  fecha: string; // yyyy-MM-dd
  kilometraje: number;
  tipo: 'SERVICIO_PREVENTIVO' | 'REPARACION';
  concepto: string;
  taller?: string;
  monto: number;
  notas?: string;
  creadoEn?: string;
}

export interface CargaGasolina {
  id: string; // e.g. `GAS-${timestamp}`
  unidadId: string; // e.g. "Unidad 1"
  placa: string; // e.g. "PBW580B"
  fecha: string; // yyyy-MM-dd
  litros: number;
  monto: number; // MXN paid
  precioLitro?: number;
  notas?: string;
  registradoPor?: 'LOGISTICA' | 'ADMIN';
  creadoEn?: string;
}

export interface UnidadConfig {
  id: string; // e.g. "FORD"
  placa: string;
  rendimiento: number; // km/L
  combustiblePrecio: number; // Fuel price per Liter
  // Datos fijos
  modelo?: string;
  anio?: string;
  numeroSerie?: string;
  // Mantenimiento
  kmActualManual?: number;
  kmUltimoServicio?: number;
  fechaUltimoServicio?: string; // yyyy-MM-dd
  intervaloServicioKm?: number; // e.g. 10000
  intervaloServicioMeses?: number; // e.g. 6
  // Verificación
  holograma?: string;
  ultimoPeriodoVerificado?: string;
  fechaLimiteVerificacion?: string; // yyyy-MM-dd
  // Seguro automotriz
  aseguradora?: string;
  numeroPoliza?: string;
  telefonoSiniestros?: string;
  fechaVencimientoSeguro?: string; // yyyy-MM-dd
}

export interface ChoferConfig {
  id: string;
  nombre: string;
  rhId?: string;
  origenId?: string;
  sucursal?: string;
  lat?: number;
  lng?: number;
  ultimaUbicacion?: string;
}

export interface ProveedorConfig {
  nombre: string;
  direccion: string;
  referencia: string;
}

export interface PaqueteriaConfig {
  id: string;
  nombre: string;
  direccion: string;
  telefono: string;
}

export interface TiendaConfig {
  nombre: string;
  direccion: string;
  siglas: string;
  rhId?: string;
  tipo?: string;
}

export interface LogRuta {
  id?: string;
  ticketId: string;
  chofer: string;
  horaInicio?: string;
  horaFin?: string;
  horaIncidencia?: string;
  ubicacionInicio?: string;
  ubicacionFin?: string;
  ubicacionIncidencia?: string;
  incidenciaMotivo?: string;
  incidenciaDetalle?: string;
  recibio?: string;
  choferRhId?: string | null;
  choferOriginal?: string | null;
}

export interface HistorialEntrega extends Pedido {
  fechaArchivado: string;
}

export interface HistorialRecoleccion extends Recoleccion {
  fechaArchivado: string;
}

export interface PrecioCombustibleMes {
  mes: string; // e.g. "2026-07"
  nombreMes: string; // e.g. "Julio 2026"
  precio: number; // e.g. 24.50
  fuente?: string;
  actualizadoEn?: string;
}

export interface ResumenChoferUnidad {
  chofer: string;
  placa: string;
  viajes: number;
  kmsTotales: number;
  pctTotal: number;
  odoInicial: number;
  odoFinal: number;
  consumoEstLitros: number;
  costoEstMxn: number;
}

export interface ResumenComparativoMes {
  mesKey: string; // "2026-07"
  nombreMes: string; // "Julio 2026"
  viajes: number;
  kmsTotales: number;
  pctTotal: number;
  promedioViaje: number;
  consumoEstLitros: number;
  precioMes: number;
  costoEstMxn: number;
}

export interface DesgloseMesChofer {
  id: string;
  mesKey: string;
  nombreMes: string;
  chofer: string;
  placa: string;
  viajes: number;
  kmsRecorridos: number;
  consumoEstLitros: number;
  precioMes: number;
  costoEstMxn: number;
}

export type LogistikaRol = 'admin' | 'logistica' | 'compras' | 'tienda' | 'chofer';

export interface LogistikaAcceso {
  user_id: string;
  empleado_rh_id?: string | null;
  rol: LogistikaRol;
  sucursal_rh_id?: string | null;
  activo: boolean;
  nombre?: string | null;
  sucursal_nombre?: string | null;
}

export interface SucursalActiva {
  rh_id: string;
  nombre: string;
  tipo?: string | null;
  siglas?: string | null;
  direccion?: string | null;
}

export interface ChoferActivo {
  rh_id: string;
  nombre: string;
  sucursal?: string | null;
  lat?: number | null;
  lng?: number | null;
  ultima_ubicacion?: string | null;
}

export interface EvidenciaMeta {
  coleccion: string;
  origen_id: string;
  campo: string;
  ruta: string;
  mime?: string | null;
}

export interface CrmClienteLogistika {
  id: string;
  full_name?: string | null;
  phone?: string | null;
  phone_digits?: string | null;
  secondary_phone?: string | null;
  company?: string | null;
  address?: string | null;
  municipality?: string | null;
  postal_code?: string | null;
}

export interface GastoFlotillaCrm {
  id?: string | number;
  expense_id?: string | number;
  fecha?: string | null;
  expense_date?: string | null;
  payment_date?: string | null;
  created_at?: string | null;
  categoria?: string | null;
  category?: string | null;
  concepto?: string | null;
  description?: string | null;
  concept?: string | null;
  proveedor?: string | null;
  vendor?: string | null;
  supplier?: string | null;
  sucursal?: string | null;
  branch?: string | null;
  monto?: number | string | null;
  amount?: number | string | null;
  total?: number | string | null;
  estatus?: string | null;
  status?: string | null;
  metodo_pago?: string | null;
  payment_method?: string | null;
  notas?: string | null;
  notes?: string | null;
  referencia?: string | null;
  reference?: string | null;
  [key: string]: unknown;
}
