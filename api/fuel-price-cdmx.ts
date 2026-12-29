/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const monthNames: Record<string, string> = {
      '01': 'Enero',
      '02': 'Febrero',
      '03': 'Marzo',
      '04': 'Abril',
      '05': 'Mayo',
      '06': 'Junio',
      '07': 'Julio',
      '08': 'Agosto',
      '09': 'Septiembre',
      '10': 'Octubre',
      '11': 'Noviembre',
      '12': 'Diciembre'
    };

    const defaultHistorical: Record<string, number> = {
      '2026-01': 24.15,
      '2026-02': 24.22,
      '2026-03': 24.30,
      '2026-04': 24.38,
      '2026-05': 24.42,
      '2026-06': 24.45,
      '2026-07': 24.50,
      '2026-08': 24.50,
      '2026-09': 24.50,
      '2026-10': 24.68,
      '2026-11': 24.75,
      '2026-12': 24.82
    };

    const rawYear = Array.isArray(req.query?.year) ? req.query?.year[0] : req.query?.year;
    const rawMonth = Array.isArray(req.query?.month) ? req.query?.month[0] : req.query?.month;

    const qYear = String(rawYear || new Date().getFullYear());
    const qMonth = String(rawMonth || String(new Date().getMonth() + 1).padStart(2, '0')).padStart(2, '0');
    const mesKey = `${qYear}-${qMonth}`;
    const precioActual = defaultHistorical[mesKey] || 24.50;

    return res.status(200).json({
      success: true,
      mes: mesKey,
      nombreMes: `${monthNames[qMonth] || 'Mes'} ${qYear}`,
      precio: precioActual,
      ciudad: 'Ciudad de México (CDMX)',
      tipo: 'Gasolina Regular (< 91 octanos)',
      fuente:
        mesKey === '2026-07' || mesKey === '2026-08' || mesKey === '2026-09'
          ? 'Acordado Fijo ($24.50)'
          : 'CRE / Promedio CDMX',
      historico2026: defaultHistorical
    });
  } catch (err: any) {
    console.error('[Fuel Price API] Error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Error al obtener precio de combustible'
    });
  }
}
