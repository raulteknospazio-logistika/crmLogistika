/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type } from '@google/genai';

interface ServerlessReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: { image?: unknown } | string;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const MAX_IMAGE_CHARS = 15_000_000;

async function verifySupabaseBearer(req: ServerlessReq): Promise<boolean> {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  const headerStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!headerStr || !headerStr.toLowerCase().startsWith('bearer ')) {
    return false;
  }
  const token = headerStr.slice(7).trim();
  if (!token) return false;

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('[OCR API] Missing SUPABASE_URL / VITE_SUPABASE_URL or ANON_KEY for token verification.');
    return false;
  }

  try {
    const authRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`
      }
    });
    return authRes.ok;
  } catch (err) {
    console.error('[OCR API] Error validating Supabase token:', err);
    return false;
  }
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const isValidUser = await verifySupabaseBearer(req);
  if (!isValidUser) {
    return res.status(401).json({ error: 'No autorizado. Inicia sesión para usar el escáner OCR.' });
  }

  try {
    const bodyObj = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const image = bodyObj.image;
    if (typeof image !== 'string' || !image.trim()) {
      return res.status(400).json({ error: 'No image provided' });
    }
    if (image.length > MAX_IMAGE_CHARS) {
      return res.status(413).json({ error: 'La imagen excede el tamaño máximo permitido.' });
    }

    let mimeType = 'image/jpeg';
    let base64Data = image.trim();

    if (base64Data.startsWith('data:')) {
      const match = base64Data.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      }
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      console.error('[OCR API] Missing GEMINI_API_KEY environment variable.');
      return res.status(500).json({ error: 'GEMINI_API_KEY no está configurada en el servidor.' });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    const imagePart = {
      inlineData: {
        mimeType,
        data: base64Data
      }
    };

    const textPart = {
      text: `You are an expert vehicle dashboard analyzer. Look closely at the image of the vehicle dashboard instrument. There might be a speedometer (typically a circular dial or numbers like 20, 40, 60, 80, 100, 120, 140, 160) and one or two odometers (which can be electronic digital LCD displays or analog mechanical rolling cylinders/drums).
1. The main odometer tracks the total accumulated mileage of the vehicle and is usually a 5, 6, or 7-digit number (e.g., '151517').
2. The trip odometer (sometimes located below or adjacent to the main odometer) is a shorter number (often 3 or 4 digits, e.g., '6536').

Your task:
- Identify and extract the MAIN TOTAL accumulated mileage number (which corresponds to total kilometers or miles).
- Do not confuse it with speedometer markings (20, 40, 60, 80, 100, 120, etc.) or unit indicators (MPH, km/h).
- Do not confuse it with the trip odometer (e.g., '6536'), which is usually shorter and placed below/above.
- Extract only the digits of the main total odometer and return it as a pure integer under the 'kmValue' key in the required JSON structure.
- If you see no legible main odometer reading, return null.`
    };

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: { parts: [imagePart, textPart] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            kmValue: {
              type: Type.INTEGER,
              description: 'The extracted numerical mileage reading from the odometer instrument. If you cannot see it, return null.'
            }
          }
        }
      }
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text);
    return res.status(200).json(parsed);
  } catch (error: any) {
    console.error('[OCR API] Error:', error);
    return res.status(500).json({ error: error?.message || 'Error processing image through Gemini OCR' });
  }
}
