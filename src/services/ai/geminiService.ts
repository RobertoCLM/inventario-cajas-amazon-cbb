import { Box, PaymentMethod, Product, RotationTier, Sale } from '../../types/inventory';
import {
  DEFAULT_CATEGORIES,
  computeBoxSummary,
  formatBsCompact,
  formatPct,
  round2,
} from '../../utils/businessRules';

const GEMINI_KEY_STORAGE = 'amazon_cbb_gemini_api_key_v1';
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];

export function getSavedGeminiApiKey(): string {
  try {
    return window.localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(key: string): void {
  try {
    const clean = key.trim();
    if (!clean) {
      window.localStorage.removeItem(GEMINI_KEY_STORAGE);
    } else {
      window.localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    }
  } catch {
    // ignore storage errors
  }
}

interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

interface GeminiContent {
  role?: 'user' | 'model';
  parts: GeminiPart[];
}

async function callGeminiApi(params: {
  apiKey: string;
  contents: GeminiContent[];
  systemInstruction?: string;
  expectJson?: boolean;
}): Promise<string> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(
      'Primero ingresa tu Gemini API Key gratuita (de Google AI Studio) en la pestaña Asistente IA.'
    );
  }

  let lastError: Error | null = null;

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body: Record<string, unknown> = {
      contents: params.contents,
      generationConfig: {
        temperature: params.expectJson ? 0.25 : 0.65,
        ...(params.expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    };
    if (params.systemInstruction) {
      body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      // Try next fallback model if 404 or model-not-found
      if (res.status === 404 || errText.toLowerCase().includes('not found')) {
        lastError = new Error(`Modelo ${model} no disponible: ${errText.slice(0, 140)}`);
        continue;
      }
      throw new Error(`Gemini API (${res.status}): ${errText.slice(0, 220)}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!text) {
      throw new Error('Gemini no devolvió texto en la respuesta.');
    }
    return text;
  }

  throw lastError ?? new Error('No se pudo conectar con ningún modelo Gemini.');
}

export interface ScannedProductSuggestion {
  nombre: string;
  especificaciones: string;
  categoria: string;
  rotacionTier: RotationTier;
  precioMenor: number; // Venta Rápida (Bs)
  precioMayor: number; // Publicado Face (Bs)
  precioFinal: number; // Precio Final sugerido (Bs)
}

/**
 * 1. Multimodal Vision Scanner: identifies an Amazon liquidation product from its photo
 * and suggests realistic Cochabamba, Bolivia (Bs) resale prices.
 */
export async function scanProductFromImage(
  apiKey: string,
  imageDataUrl: string,
  tipoCambioBsUsd = 11.8
): Promise<ScannedProductSuggestion> {
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('La imagen no tiene un formato base64 válido.');
  }
  const [, mimeType, base64Data] = match;

  const prompt = `Analiza esta foto de un producto de una caja de liquidación / remate de Amazon para vender en Cochabamba, Bolivia (moneda: Bolivianos Bs, tipo de cambio paralelo aprox. ${tipoCambioBsUsd} Bs/USD).

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "nombre": "Nombre comercial claro del producto y marca/modelo si se ve (máx 75 caracteres)",
  "especificaciones": "Detalles clave visibles (tamaño, voltaje, uso, contenido) • Tip: consejo breve de venta en Cochabamba",
  "categoria": "Elige la mejor de esta lista: ${DEFAULT_CATEGORIES.join(', ')}",
  "rotacionTier": "Elige uno: A, A/B, B, B/C, o C (A = venta muy rápida, C = nicho)",
  "precioMenor": 80,
  "precioMayor": 130,
  "precioFinal": 105
}

Reglas:
- Los precios deben ser números enteros en Bolivianos (Bs), realistas para Facebook Marketplace Cochabamba (productos de liquidación Amazon).
- precioMenor = precio de Venta Rápida (Bs).
- precioMayor = precio Publicado en Facebook Marketplace (Bs).
- precioFinal = precio sugerido final de cierre (Bs), entre precioMenor y precioMayor.
- Responde en español.`;

  const rawText = await callGeminiApi({
    apiKey,
    expectJson: true,
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
  });

  // Clean possible markdown code fences if returned
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<ScannedProductSuggestion>;

  const validTiers: RotationTier[] = ['A', 'A/B', 'B', 'B/C', 'C', ''];
  const tier = validTiers.includes((parsed.rotacionTier ?? '') as RotationTier)
    ? ((parsed.rotacionTier ?? 'B') as RotationTier)
    : 'B';

  const precioMenor = Math.max(5, Math.round(Number(parsed.precioMenor) || 50));
  const precioMayor = Math.max(precioMenor, Math.round(Number(parsed.precioMayor) || precioMenor + 30));
  const precioFinal = Math.max(
    precioMenor,
    Math.round(Number(parsed.precioFinal) || (precioMenor + precioMayor) / 2)
  );

  return {
    nombre: String(parsed.nombre || 'Producto importado Amazon').trim(),
    especificaciones: String(parsed.especificaciones || '').trim(),
    categoria: String(parsed.categoria || DEFAULT_CATEGORIES[0]).trim(),
    rotacionTier: tier,
    precioMenor,
    precioMayor,
    precioFinal,
  };
}

export interface ScannedReceiptResult {
  fecha: string; // YYYY-MM-DD
  montoBs: number;
  metodo: PaymentMethod;
  referencia: string;
}

/**
 * 1B. Multimodal QR / Transfer Receipt Scanner (Bolivia: Banco Unión, BNB, Bisa,
 * Mercantil Santa Cruz, Ganadero, Tigo Money, Yape Bolivia, Simple QR, etc.).
 */
export async function scanPaymentReceiptFromImage(
  apiKey: string,
  imageDataUrl: string
): Promise<ScannedReceiptResult> {
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('La captura no tiene un formato de imagen válido.');
  }
  const [, mimeType, base64Data] = match;
  const todayIso = new Date().toISOString().slice(0, 10);

  const prompt = `Analiza esta captura/foto de comprobante de pago en Bolivia (QR Simple, Banco Unión, BNB, Banco Mercantil Santa Cruz, Banco Bisa, Ganadero, Económico, Sol, Tigo Money, Yape Bolivia, transferencia bancaria o recibo de efectivo).

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "fecha": "YYYY-MM-DD (si no se distingue el año o fecha, usa ${todayIso})",
  "montoBs": 150.50,
  "metodo": "Elige exactamente uno: QR, Transferencia, o Efectivo",
  "referencia": "Resumen corto: banco + nro de operación o nombre del pagador (máx 60 caracteres)"
}

Reglas:
- montoBs debe ser un número positivo en Bolivianos (Bs), usando punto decimal si hay centavos.
- Si menciona QR, Simple QR o código QR, metodo = "QR".
- Si es transferencia bancaria ACH / interbancaria sin QR, metodo = "Transferencia".
- Responde SOLO con el JSON.`;

  const rawText = await callGeminiApi({
    apiKey,
    expectJson: true,
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
  });

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<ScannedReceiptResult>;
  const validMethods: PaymentMethod[] = ['QR', 'Transferencia', 'Efectivo'];
  const metodo: PaymentMethod = validMethods.includes(parsed.metodo as PaymentMethod)
    ? (parsed.metodo as PaymentMethod)
    : 'QR';
  const fecha =
    typeof parsed.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fecha.trim())
      ? parsed.fecha.trim()
      : todayIso;

  return {
    fecha,
    montoBs: round2(Math.max(0, Number(parsed.montoBs) || 0)),
    metodo,
    referencia: String(parsed.referencia || `Comprobante ${metodo}`).trim(),
  };
}

export type AdChannel = 'facebook' | 'whatsapp' | 'oferta_combo';

/**
 * 2. Generates ready-to-publish sales copy for Facebook Marketplace or WhatsApp (Cochabamba, Bs).
 */
export async function generateSalesAd(params: {
  apiKey: string;
  products: Product[];
  channel: AdChannel;
  customPriceBs?: number;
  extraNote?: string;
}): Promise<string> {
  const { apiKey, products, channel, customPriceBs, extraNote } = params;
  if (products.length === 0) throw new Error('Selecciona al menos un producto.');

  const isCombo = products.length > 1;
  const totalBs =
    customPriceBs && customPriceBs > 0
      ? round2(customPriceBs)
      : round2(products.reduce((acc, p) => acc + p.precioFinal * Math.max(1, p.cantidad), 0));

  const itemsText = products
    .map(
      (p) =>
        `- ${p.nombre} (Cat: ${p.categoria}, Cant: ${p.cantidad}, Precio lista: ${formatBsCompact(p.precioFinal)}, Detalles: ${p.especificaciones || 'Importado de Amazon'})`
    )
    .join('\n');

  const channelInstructions: Record<AdChannel, string> = {
    facebook:
      'Redacta un anuncio optimizado para Facebook Marketplace en Cochabamba, Bolivia. Incluye: 1) TÍTULO corto llamativo (máx 75 caracteres) con precio en Bs, 2) Descripción clara con viñetas de beneficios y especificaciones, 3) Mención de entrega en Cochabamba (zona céntrica / coordinar entrega) y pago por QR o efectivo, 4) 5 etiquetas/palabras clave al final.',
    whatsapp:
      'Redacta un mensaje corto, vendedor y fácil de leer para Estados o Grupos de WhatsApp en Cochabamba. Usa emojis con moderación, resalta el precio en Bs, beneficios clave en 3-4 líneas y un cierre directo invitando a escribir al privado.',
    oferta_combo:
      'Redacta un anuncio de LIQUIDACIÓN / OFERTA COMBO irresistible para Facebook y WhatsApp en Cochabamba, destacando el ahorro por llevarse todo junto, pocas unidades disponibles y entrega rápida.',
  };

  const prompt = `${channelInstructions[channel]}

${isCombo ? 'COMBO DE PRODUCTOS:' : 'PRODUCTO:'}
${itemsText}

Precio de venta a publicar: ${formatBsCompact(totalBs)}
${extraNote ? `Indicación adicional del vendedor: ${extraNote}` : ''}

Entrega SOLO el texto listo para copiar y publicar, en español boliviano natural (sin comillas alrededor ni explicaciones previas).`;

  return callGeminiApi({
    apiKey,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  });
}

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

/**
 * Builds a concise, real-time financial & inventory snapshot of the user's boxes,
 * available items, and unpaid client balances to ground Gemini's financial advice.
 */
export function buildInventoryContextSummary(params: {
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  selectedBoxId: string | 'ALL';
}): string {
  const { boxes, products, sales, selectedBoxId } = params;
  const overall = computeBoxSummary(boxes, products, sales, 'ALL');
  const active = computeBoxSummary(boxes, products, sales, selectedBoxId);

  const perBoxLines = boxes
    .map((b) => {
      const k = computeBoxSummary(boxes, products, sales, b.id);
      return `  * ${b.codigo} (${b.nombre}): Costo ${formatBsCompact(k.costoBaseCaja)}, Ítems ${k.totalItems} (Disp: ${k.conteoPorEstado.Disponible}, PagoParc: ${k.conteoPorEstado['Entregado (Pago Parcial)']}, Reserv: ${k.conteoPorEstado.Reservado}, Vend: ${k.conteoPorEstado['Vendido (100% pagado)']}), Proy.Rápida ${formatBsCompact(k.proyeccionVentaRapida)}, Proy.Face ${formatBsCompact(k.proyeccionFace)}, Proy.Final ${formatBsCompact(k.proyeccionPrecioFinal)}, Utilidad Proy ${formatBsCompact(k.utilidadNetaProyectada)}, Cobrado Real ${formatBsCompact(k.ingresoCobradoReal)}, Por Cobrar ${formatBsCompact(k.porCobrarCalle)}, Recup.Real ${formatPct(k.porcentajeRecuperacionReal)}.`;
    })
    .join('\n');

  const availableTop = products
    .filter((p) => p.estado === 'Disponible')
    .sort((a, b) => b.precioFinal - a.precioFinal)
    .slice(0, 35)
    .map((p) => {
      const box = boxes.find((b) => b.id === p.boxId);
      return `  * [${box?.codigo ?? ''}] ${p.codigo} | ${p.nombre} | Cat: ${p.categoria} | Rot: ${p.rotacionTier || '-'} | Rápida: ${p.precioVentaRapida} | Face: ${p.precioFace} | Final: ${p.precioFinal} Bs`;
    })
    .join('\n');

  const unpaidSales = sales
    .filter((s) => s.saldoPendiente > 0)
    .map(
      (s) =>
        `  * ${s.id} | Cliente: ${s.cliente} (${s.telefono || 'sin tel'}) | Fecha: ${s.fecha} | Próx.Pago: ${s.fechaProximoPago || 'sin fecha'} | Total: ${formatBsCompact(s.totalVenta)} | Pagado: ${formatBsCompact(s.totalPagado)} (${s.abonos.length} pagos) | Saldo: ${formatBsCompact(s.saldoPendiente)} | Entregado: ${s.entregado ? 'Sí' : 'No (Reservado)'} | Detalle: ${s.loteDescripcion || s.items.map((i) => i.nombre).join(', ')}`
    )
    .join('\n');

  return `CONTEXTO REAL DEL NEGOCIO (Cochabamba, Bolivia — Moneda: Bs — Fecha hoy: ${new Date().toISOString().slice(0, 10)}):
Lote seleccionado actualmente: ${active.boxCodigo}
Consolidado global: Costo Total ${formatBsCompact(overall.costoBaseCaja)}, Cobrado Real en mano ${formatBsCompact(overall.ingresoCobradoReal)} (${formatPct(overall.porcentajeRecuperacionReal)}), Por Cobrar en la calle ${formatBsCompact(overall.porCobrarCalle)}, Proyección Final ${formatBsCompact(overall.proyeccionPrecioFinal)}, Utilidad Neta Proyectada ${formatBsCompact(overall.utilidadNetaProyectada)}.

DETALLE POR CAJA:
${perBoxLines || '  (Sin cajas)'}

CLIENTES CON SALDO PENDIENTE POR COBRAR (${sales.filter((s) => s.saldoPendiente > 0).length}):
${unpaidSales || '  (Ningún saldo pendiente en Ventas_y_Abonos)'}

PRINCIPALES ÍTEMS DISPONIBLES EN STOCK (top 35 por valor):
${availableTop || '  (Sin ítems disponibles)'}`;
}

/**
 * 3. Conversational Financial, Combo & Collections Assistant grounded in the user's real data.
 */
export async function chatWithInventoryAssistant(params: {
  apiKey: string;
  history: ChatTurn[];
  userMessage: string;
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  selectedBoxId: string | 'ALL';
}): Promise<string> {
  const contextText = buildInventoryContextSummary({
    boxes: params.boxes,
    products: params.products,
    sales: params.sales,
    selectedBoxId: params.selectedBoxId,
  });

  const systemInstruction = `Eres un asesor comercial y financiero experto en reventa de cajas de liquidación de Amazon en Cochabamba, Bolivia (moneda Bs, Facebook Marketplace, WhatsApp, pagos por QR/Efectivo/Transferencia).
Responde siempre en español, de forma práctica, directa y con cifras concretas sacadas EXCLUSIVAMENTE de los datos reales proporcionados abajo.
Cuando sugieras combos, indica códigos exactos (ej. C02-003 + C02-041), suma de precio individual y precio combo sugerido en Bs.
Cuando redactes mensajes de cobranza o ventas para WhatsApp, hazlos amables, respetuosos, naturales para Bolivia y listos para copiar y enviar.

${contextText}`;

  const contents: GeminiContent[] = [
    ...params.history.slice(-10).map((t) => ({
      role: t.role,
      parts: [{ text: t.text }],
    })),
    {
      role: 'user',
      parts: [{ text: params.userMessage }],
    },
  ];

  return callGeminiApi({
    apiKey: params.apiKey,
    systemInstruction,
    contents,
  });
}
