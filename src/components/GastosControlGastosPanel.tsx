/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLogistika, getMexicoCityDateStr } from '../context/LogistikaContext';
import { GastoFlotillaCrm } from '../types';
import { Receipt, RefreshCw, Search, Download, AlertTriangle, ExternalLink } from 'lucide-react';
import { getCrmBaseUrl } from '../lib/supabase';

interface Props {
  title?: string;
  subtitle?: string;
  defaultCategoria?: string;
  compact?: boolean;
}

interface NormalizedGasto {
  key: string;
  fecha: string;
  categoria: string;
  concepto: string;
  proveedor: string;
  sucursal: string;
  monto: number;
  estatus: string;
  metodoPago: string;
  referencia: string;
  notas: string;
}

const pickString = (row: GastoFlotillaCrm, keys: string[]): string => {
  for (const k of keys) {
    const val = row[k];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
    if (typeof val === 'number' && !Number.isNaN(val)) return String(val);
  }
  return '';
};

const pickNumber = (row: GastoFlotillaCrm, keys: string[]): number => {
  for (const k of keys) {
    const val = row[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const cleaned = val.replace(/[^0-9.-]+/g, '');
      const parsed = parseFloat(cleaned);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
};

const normalizeGasto = (row: GastoFlotillaCrm, index: number): NormalizedGasto => {
  const rawFecha = pickString(row, [
    'fecha',
    'expense_date',
    'payment_date',
    'fecha_pago',
    'fecha_gasto',
    'date',
    'created_at'
  ]);
  const fecha = rawFecha ? rawFecha.slice(0, 10) : '';
  const categoria = (
    pickString(row, ['categoria', 'category', 'category_name', 'tipo_gasto', 'tipo']) || 'SIN CATEGORÍA'
  ).toUpperCase();
  const concepto =
    pickString(row, ['concepto', 'description', 'concept', 'descripcion', 'title', 'titulo', 'name']) || '—';
  const proveedor =
    pickString(row, ['proveedor', 'vendor', 'supplier', 'beneficiario', 'payee', 'provider']) || '—';
  const sucursal =
    pickString(row, ['sucursal', 'branch', 'branch_name', 'tienda', 'store', 'centro_costo']) || '—';
  const monto = pickNumber(row, ['monto', 'amount', 'total', 'importe', 'paid_amount', 'payment_amount']);
  const estatus = (pickString(row, ['estatus', 'status', 'estado']) || '').toUpperCase();
  const metodoPago = pickString(row, ['metodo_pago', 'payment_method', 'forma_pago', 'method']);
  const referencia = pickString(row, ['referencia', 'reference', 'folio', 'invoice_number', 'factura', 'ticket']);
  const notas = pickString(row, ['notas', 'notes', 'observaciones', 'comments']);
  const rawId = pickString(row, ['id', 'expense_id', 'payment_id', 'uuid']);

  return {
    key: rawId ? `${rawId}-${index}` : `gasto-${index}-${fecha}-${monto}`,
    fecha,
    categoria,
    concepto,
    proveedor,
    sucursal,
    monto,
    estatus,
    metodoPago,
    referencia,
    notas
  };
};

const formatCurrency = (val: number) =>
  `$${val.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const GastosControlGastosPanel: React.FC<Props> = ({
  title = 'Gastos de Flotilla y Logística (control-gastos)',
  subtitle = 'Lectura en vivo desde public.gtlog_gastos_flotilla() en Supabase (public.expenses + public.payments).',
  defaultCategoria = 'TODAS',
  compact = false
}) => {
  const { obtenerGastosFlotilla } = useLogistika();
  const [rows, setRows] = useState<NormalizedGasto[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [filtroCategoria, setFiltroCategoria] = useState<string>(defaultCategoria);
  const [filtroTexto, setFiltroTexto] = useState<string>('');
  const [filtroMes, setFiltroMes] = useState<string>('TODOS');
  const crmBaseUrl = getCrmBaseUrl();

  const cargarGastos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await obtenerGastosFlotilla();
      const normalized = Array.isArray(data) ? data.map((r, i) => normalizeGasto(r, i)) : [];
      normalized.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
      setRows(normalized);
    } catch (err: any) {
      setError(err?.message || 'No se pudieron consultar los gastos de flotilla en Supabase.');
    } finally {
      setLoading(false);
    }
  }, [obtenerGastosFlotilla]);

  useEffect(() => {
    cargarGastos();
  }, [cargarGastos]);

  const categorias = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.categoria) set.add(r.categoria);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [rows]);

  const meses = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.fecha && r.fecha.length >= 7) set.add(r.fecha.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rows]);

  const effectiveCategoria = useMemo(() => {
    if (filtroCategoria === 'TODAS') return 'TODAS';
    if (categorias.includes(filtroCategoria)) return filtroCategoria;
    const partial = categorias.find((c) => c.includes(filtroCategoria));
    return partial || 'TODAS';
  }, [filtroCategoria, categorias]);

  const filtrados = useMemo(() => {
    const q = filtroTexto.trim().toLowerCase();
    return rows.filter((r) => {
      if (effectiveCategoria !== 'TODAS' && r.categoria !== effectiveCategoria) return false;
      if (filtroMes !== 'TODOS' && (!r.fecha || !r.fecha.startsWith(filtroMes))) return false;
      if (q) {
        const hay = `${r.categoria} ${r.concepto} ${r.proveedor} ${r.sucursal} ${r.referencia} ${r.notas} ${r.estatus}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, effectiveCategoria, filtroMes, filtroTexto]);

  const kpis = useMemo(() => {
    const totalMonto = filtrados.reduce((sum, r) => sum + r.monto, 0);
    const totalRegistros = filtrados.length;
    const promedio = totalRegistros > 0 ? totalMonto / totalRegistros : 0;
    const cats = new Set(filtrados.map((r) => r.categoria)).size;
    return { totalMonto, totalRegistros, promedio, cats };
  }, [filtrados]);

  const handleExportCSV = () => {
    const BOM = '\uFEFF';
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      'Fecha,Categoria,Concepto,Proveedor,Sucursal,Metodo Pago,Referencia,Estatus,Monto (MXN),Notas',
      ...filtrados.map((r) =>
        [
          esc(r.fecha),
          esc(r.categoria),
          esc(r.concepto),
          esc(r.proveedor),
          esc(r.sucursal),
          esc(r.metodoPago),
          esc(r.referencia),
          esc(r.estatus),
          r.monto.toFixed(2),
          esc(r.notas)
        ].join(',')
      )
    ];
    const blob = new Blob([BOM + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gastos_flotilla_control_gastos_${getMexicoCityDateStr()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden space-y-4 p-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <h3 className="text-sm md:text-base font-black uppercase tracking-wide text-slate-100 flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              <Receipt size={16} />
            </span>
            {title}
          </h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          {crmBaseUrl && (
            <a
              href={crmBaseUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition inline-flex items-center gap-1.5"
            >
              <ExternalLink size={12} /> Abrir CRM
            </a>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filtrados.length === 0}
            className="px-3 py-2 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={12} /> CSV
          </button>
          <button
            type="button"
            onClick={cargarGastos}
            disabled={loading}
            className="px-3 py-2 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className={`grid grid-cols-2 ${compact ? 'lg:grid-cols-4' : 'md:grid-cols-4'} gap-3`}>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Gasto</span>
          <span className="text-lg font-black text-emerald-400 font-mono tabular-nums">{formatCurrency(kpis.totalMonto)}</span>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Movimientos</span>
          <span className="text-lg font-black text-slate-100 font-mono tabular-nums">{kpis.totalRegistros}</span>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Promedio / Gasto</span>
          <span className="text-lg font-black text-sky-400 font-mono tabular-nums">{formatCurrency(kpis.promedio)}</span>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Categorías</span>
          <span className="text-lg font-black text-indigo-300 font-mono tabular-nums">{kpis.cats}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between print:hidden">
        <div className="flex flex-wrap gap-2">
          <select
            value={effectiveCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className="bg-slate-950 border border-slate-700 text-slate-100 text-xs font-bold rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
          >
            <option value="TODAS">Todas las categorías ({rows.length})</option>
            {categorias.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={filtroMes}
            onChange={(e) => setFiltroMes(e.target.value)}
            className="bg-slate-950 border border-slate-700 text-slate-100 text-xs font-bold rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
          >
            <option value="TODOS">Todos los meses</option>
            {meses.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
          <input
            type="text"
            value={filtroTexto}
            onChange={(e) => setFiltroTexto(e.target.value)}
            placeholder="Buscar concepto, proveedor, folio..."
            className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 text-slate-100 rounded-lg py-2 pl-9 pr-3 text-xs focus:outline-none"
          />
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="bg-rose-950/40 border border-rose-800/80 rounded-xl p-3 flex items-start gap-2.5 text-xs text-rose-200">
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-400" />
          <div className="flex-1">
            <p className="font-bold">Error al leer control-gastos</p>
            <p className="text-rose-300/90 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto border border-slate-800 rounded-xl">
        <table className="w-full text-left text-xs text-slate-300">
          <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
            <tr>
              <th className="py-2.5 px-3 font-bold">Fecha</th>
              <th className="py-2.5 px-3 font-bold">Categoría</th>
              <th className="py-2.5 px-3 font-bold">Concepto</th>
              <th className="py-2.5 px-3 font-bold">Proveedor</th>
              <th className="py-2.5 px-3 font-bold">Sucursal</th>
              <th className="py-2.5 px-3 font-bold">Estatus</th>
              <th className="py-2.5 px-3 font-bold text-right">Monto (MXN)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                  <RefreshCw size={16} className="animate-spin inline mr-2" />
                  Consultando gastos desde Supabase...
                </td>
              </tr>
            ) : filtrados.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500 text-xs">
                  No se encontraron gastos de flotilla con los filtros actuales.
                </td>
              </tr>
            ) : (
              filtrados.slice(0, compact ? 40 : 250).map((g) => (
                <tr key={g.key} className="hover:bg-slate-800/35 transition">
                  <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-slate-200">
                    {g.fecha || '—'}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-indigo-950/70 text-indigo-300 border border-indigo-800/60 text-[10px] font-bold">
                      {g.categoria}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 max-w-xs">
                    <div className="text-slate-100 font-medium truncate" title={g.concepto}>{g.concepto}</div>
                    {(g.referencia || g.notas) && (
                      <div className="text-[10px] text-slate-500 truncate">
                        {g.referencia ? `Ref: ${g.referencia}` : ''}
                        {g.referencia && g.notas ? ' · ' : ''}
                        {g.notas}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap max-w-[160px] truncate" title={g.proveedor}>
                    {g.proveedor}
                  </td>
                  <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{g.sucursal}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {g.estatus ? (
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-bold">
                        {g.estatus}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-400 whitespace-nowrap">
                    {formatCurrency(g.monto)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {filtrados.length > (compact ? 40 : 250) && (
        <p className="text-[11px] text-slate-500 text-right">
          Mostrando {compact ? 40 : 250} de {filtrados.length} registros. Usa filtros o exporta CSV para ver el total.
        </p>
      )}
    </div>
  );
};
