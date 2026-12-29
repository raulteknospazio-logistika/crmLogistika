/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Swal from 'sweetalert2';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { compressBase64Image } from './imageCompressor';

export const EVIDENCIAS_BUCKET = 'logistika-evidencias';
const SIGNED_URL_EXPIRES_SECONDS = 3600; // 1 hora
const CACHE_TTL_MS = 50 * 60 * 1000; // 50 minutos

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const inflightRequests = new Map<string, Promise<string>>();

export const isBase64DataUrl = (val: unknown): boolean => {
  return typeof val === 'string' && /^data:[^;]+;base64,/i.test(val.trim());
};

export const isExternalOrInlineUrl = (val: string): boolean => {
  const s = val.trim().toLowerCase();
  return (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('data:image/') ||
    s.startsWith('blob:')
  );
};

export const isSafeDisplayUrl = (val: unknown): val is string => {
  if (typeof val !== 'string') return false;
  const s = val.trim().toLowerCase();
  return (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('data:image/') ||
    s.startsWith('blob:')
  );
};

export const isStoragePath = (val: unknown): val is string => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (isBase64DataUrl(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('javascript:')
  ) {
    return false;
  }
  return true;
};

export const escapeHtml = (input: unknown): string => {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const sanitizeSegment = (raw: string): string => {
  return String(raw || 'item')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80) || 'item';
};

const dataUrlToBlob = (dataUrl: string): { blob: Blob; mime: string; ext: string } => {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) {
    throw new Error('Formato de imagen base64 inválido.');
  }
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  let ext = 'jpg';
  if (mime.includes('png')) ext = 'png';
  else if (mime.includes('webp')) ext = 'webp';
  else if (mime.includes('gif')) ext = 'gif';
  else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
  return {
    blob: new Blob([bytes], { type: mime }),
    mime,
    ext
  };
};

export interface UploadEvidenceParams {
  coleccion: string;
  origenId: string;
  campo: string;
  dataUrl: string;
  index?: number;
  preservePng?: boolean;
}

/**
 * Compresses an image data URL, uploads it to private bucket "logistika-evidencias",
 * registers metadata via public.gtlog_upsert_evidencia and returns ONLY the storage path.
 */
export const uploadEvidenceDataUrl = async ({
  coleccion,
  origenId,
  campo,
  dataUrl,
  index,
  preservePng = false
}: UploadEvidenceParams): Promise<string> => {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (!isBase64DataUrl(dataUrl)) {
    return dataUrl.trim();
  }

  let processed = dataUrl;
  const isSignaturePng = preservePng || campo.toLowerCase().includes('firma');
  if (!isSignaturePng && dataUrl.toLowerCase().startsWith('data:image/')) {
    processed = await compressBase64Image(dataUrl, 1020, 1020, 0.65);
  }

  const { blob, mime, ext } = dataUrlToBlob(processed);
  const safeCol = sanitizeSegment(coleccion);
  const safeId = sanitizeSegment(origenId);
  const safeField = sanitizeSegment(campo);
  const idxSuffix = typeof index === 'number' ? `_${index}` : '';
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `${safeCol}/${safeId}/${safeField}${idxSuffix}_${unique}.${ext}`;

  const client = getSupabaseClient();
  const { error: uploadError } = await client.storage
    .from(EVIDENCIAS_BUCKET)
    .upload(path, blob, {
      contentType: mime,
      upsert: false,
      cacheControl: '3600'
    });

  if (uploadError) {
    throw new Error(`No se pudo subir evidencia a storage: ${uploadError.message}`);
  }

  const { error: rpcError } = await client.rpc('gtlog_upsert_evidencia', {
    p_coleccion: coleccion,
    p_origen_id: origenId,
    p_campo: typeof index === 'number' ? `${campo}[${index}]` : campo,
    p_ruta: path,
    p_mime: mime
  });

  if (rpcError) {
    console.warn('[Storage] Evidencia subida pero falló gtlog_upsert_evidencia:', rpcError.message);
  }

  return path;
};

/**
 * Ensures any data:*;base64, entries in an evidence field or array are uploaded to Storage
 * and replaced strictly by storage paths.
 */
export const ensureEvidencePath = async (
  coleccion: string,
  origenId: string,
  campo: string,
  value: string | undefined | null,
  opts?: { index?: number; preservePng?: boolean }
): Promise<string> => {
  if (!value || typeof value !== 'string') return '';
  if (!isBase64DataUrl(value)) return value.trim();
  return uploadEvidenceDataUrl({
    coleccion,
    origenId,
    campo,
    dataUrl: value,
    index: opts?.index,
    preservePng: opts?.preservePng
  });
};

export const ensureEvidencePathsArray = async (
  coleccion: string,
  origenId: string,
  campo: string,
  values: string[] | undefined | null
): Promise<string[]> => {
  if (!Array.isArray(values) || values.length === 0) return [];
  const results: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!v || typeof v !== 'string') continue;
    const p = await ensureEvidencePath(coleccion, origenId, campo, v, { index: i });
    if (p) results.push(p);
  }
  return results;
};

/**
 * Recursively strips any lingering base64 data URLs before writing to Supabase RPC
 * to comply strictly with the anti-base64 database constraint.
 */
export const stripBase64Deep = <T>(value: T): T => {
  if (typeof value === 'string') {
    if (isBase64DataUrl(value)) {
      return '' as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map(item => stripBase64Deep(item))
      .filter(item => item !== '') as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (typeof v === 'string' && isBase64DataUrl(v)) {
        out[k] = '';
      } else {
        out[k] = stripBase64Deep(v);
      }
    }
    return out as T;
  }
  return value;
};

/**
 * Resolves a storage path from "logistika-evidencias" to a cached signed URL.
 * Keeps compatibility with legacy http(s):// URLs and local data:image/ previews.
 */
export const resolveEvidenceUrl = async (ref: string | undefined | null): Promise<string> => {
  if (!ref || typeof ref !== 'string') return '';
  const trimmed = ref.trim();
  if (!trimmed) return '';

  if (isExternalOrInlineUrl(trimmed)) {
    return trimmed;
  }

  if (!isSupabaseConfigured) return '';

  const now = Date.now();
  const cached = signedUrlCache.get(trimmed);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const inflight = inflightRequests.get(trimmed);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.storage
        .from(EVIDENCIAS_BUCKET)
        .createSignedUrl(trimmed, SIGNED_URL_EXPIRES_SECONDS);

      if (error || !data?.signedUrl) {
        console.warn('[Storage] No se pudo firmar URL para:', trimmed, error?.message);
        return '';
      }

      signedUrlCache.set(trimmed, {
        url: data.signedUrl,
        expiresAt: Date.now() + CACHE_TTL_MS
      });
      return data.signedUrl;
    } catch (err) {
      console.warn('[Storage] Error firmando URL:', trimmed, err);
      return '';
    } finally {
      inflightRequests.delete(trimmed);
    }
  })();

  inflightRequests.set(trimmed, task);
  return task;
};

export const resolveEvidenceUrls = async (refs: Array<string | undefined | null>): Promise<string[]> => {
  if (!Array.isArray(refs) || refs.length === 0) return [];
  const resolved = await Promise.all(refs.map(r => resolveEvidenceUrl(r)));
  return resolved.filter(Boolean);
};

export const getCachedSignedUrl = (ref: string | undefined | null): string => {
  if (!ref || typeof ref !== 'string') return '';
  const trimmed = ref.trim();
  if (!trimmed) return '';
  if (isExternalOrInlineUrl(trimmed)) return trimmed;
  const cached = signedUrlCache.get(trimmed);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }
  return '';
};

export const openSingleEvidenceSwal = async (params: {
  title: string;
  ref: string;
  alt?: string;
  confirmButtonColor?: string;
}) => {
  Swal.fire({
    title: params.title,
    text: 'Cargando evidencia...',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading(),
    background: '#0d1b2a',
    color: '#fff'
  });

  const url = await resolveEvidenceUrl(params.ref);
  if (!url || !isSafeDisplayUrl(url)) {
    Swal.fire({
      icon: 'error',
      title: 'Evidencia no disponible',
      text: 'No se pudo generar el enlace firmado para esta imagen.',
      background: '#0d1b2a',
      color: '#fff',
      confirmButtonColor: params.confirmButtonColor || '#0ea5e9'
    });
    return;
  }

  Swal.fire({
    title: params.title,
    imageUrl: url,
    imageAlt: params.alt || params.title,
    background: '#0d1b2a',
    color: '#fff',
    confirmButtonColor: params.confirmButtonColor || '#0ea5e9',
    confirmButtonText: 'Cerrar'
  });
};

export const openEvidenceGallerySwal = async (params: {
  title: string;
  refs: string[];
  borderColorClass?: string;
  confirmButtonColor?: string;
  width?: number | string;
}) => {
  Swal.fire({
    title: params.title,
    text: 'Cargando imágenes...',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading(),
    background: '#0d1b2a',
    color: '#fff'
  });

  const urls = (await resolveEvidenceUrls(params.refs)).filter(isSafeDisplayUrl);
  if (urls.length === 0) {
    Swal.fire({
      icon: 'info',
      title: 'Sin imágenes disponibles',
      text: 'No se pudieron cargar las evidencias solicitadas.',
      background: '#0d1b2a',
      color: '#fff',
      confirmButtonColor: params.confirmButtonColor || '#0ea5e9'
    });
    return;
  }

  const container = document.createElement('div');
  container.className = 'grid grid-cols-2 gap-3 max-h-96 overflow-y-auto p-1';
  urls.forEach((url, idx) => {
    const frame = document.createElement('div');
    frame.className = `border ${params.borderColorClass || 'border-slate-700'} rounded-lg overflow-hidden bg-slate-950 aspect-[4/3]`;
    const img = document.createElement('img');
    img.src = url;
    img.alt = `${params.title} ${idx + 1}`;
    img.className = 'w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-200';
    img.addEventListener('click', () => {
      Swal.fire({
        imageUrl: url,
        imageAlt: `${params.title} ${idx + 1}`,
        background: '#0d1b2a',
        showConfirmButton: true,
        confirmButtonText: 'Cerrar',
        confirmButtonColor: params.confirmButtonColor || '#0ea5e9'
      });
    });
    frame.appendChild(img);
    container.appendChild(frame);
  });

  Swal.fire({
    title: params.title,
    html: container,
    background: '#0d1b2a',
    color: '#fff',
    confirmButtonColor: params.confirmButtonColor || '#0ea5e9',
    confirmButtonText: 'Cerrar',
    width: params.width || 600
  });
};
