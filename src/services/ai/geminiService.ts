import { Box, PaymentMethod, Product, RotationTier, Sale } from '../../types/inventory';
import {
  DEFAULT_CATEGORIES,
  computeBoxSummary,
  formatBsCompact,
  formatPct,
  round2,
} from '../../utils/businessRules';

const GEMINI_KEY_STORAGE = 'amazon_cbb_gemini_api_key_v1';
const GEMINI_WORKING_MODEL_STORAGE = 'amazon_cbb_gemini_model_v1';
const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
];

function getCachedWorkingModel(): string | null {
  try {
    return window.localStorage.getItem(GEMINI_WORKING_MODEL_STORAGE) || null;
  } catch {
    return null;
  }
}

function saveCachedWorkingModel(model: string): void {
  try {
    window.localStorage.setItem(GEMINI_WORKING_MODEL_STORAGE, model);
  } catch {
    // ignore
  }
}

/**
 * Dynamically discovers the best currently-active Gemini Flash/multimodal model
 * available for the user's API key (future-proof against Google model retirements).
 */
async function discoverActiveGeminiModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const candidates = (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((name) => name.startsWith('gemini-') && !name.includes('embedding') && !name.includes('tts') && !name.includes('image-generation'));

    // Prioritize latest flash models first (fast, free-tier friendly, multimodal)
    const score = (name: string): number => {
      let s = 0;
      if (name.includes('flash')) s += 100;
      if (name.includes('lite')) s -= 5;
      if (name.includes('3.')) s += 40;
      else if (name.includes('2.5')) s += 30;
      else if (name.includes('2.0')) s -= 50;
      if (name.includes('exp') || name.includes('thinking')) s -= 15;
      if (name.includes('preview')) s -= 3;
      return s;
    };

    return candidates.sort((a, b) => score(b) - score(a)).slice(0, 6);
  } catch {
    return [];
  }
}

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

async function tryGeminiModel(
  apiKey: string,
  model: string,
  params: {
    contents: GeminiContent[];
    systemInstruction?: string;
    expectJson?: boolean;
  }
): Promise<{ ok: true; text: string } | { ok: false; retryable: boolean; error: Error }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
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
    const lower = errText.toLowerCase();
    const isModelUnavailable =
      res.status === 404 ||
      lower.includes('not found') ||
      lower.includes('no longer available') ||
      lower.includes('deprecated') ||
      lower.includes('not supported for generatecontent');
    if (isModelUnavailable) {
      return {
        ok: false,
        retryable: true,
        error: new Error(`Modelo ${model} no disponible: ${errText.slice(0, 140)}`),
      };
    }
    return {
      ok: false,
      retryable: false,
      error: new Error(`Gemini API (${res.status}): ${errText.slice(0, 220)}`),
    };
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
    return {
      ok: false,
      retryable: false,
      error: new Error('Gemini no devolvió texto en la respuesta.'),
    };
  }
  return { ok: true, text };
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

  const cached = getCachedWorkingModel();
  const initialQueue = Array.from(
    new Set([...(cached ? [cached] : []), ...DEFAULT_GEMINI_MODELS])
  );
  const tried = new Set<string>();
  let lastError: Error | null = null;

  for (const model of initialQueue) {
    tried.add(model);
    const res = await tryGeminiModel(apiKey, model, params);
    if (res.ok) {
      saveCachedWorkingModel(model);
      return res.text;
    }
    if (!res.retryable) throw res.error;
    lastError = res.error;
  }

  // Fallback: auto-discover active models directly from Gemini API for this key
  const discovered = await discoverActiveGeminiModels(apiKey);
  for (const model of discovered) {
    if (tried.has(model)) continue;
    tried.add(model);
    const res = await tryGeminiModel(apiKey, model, params);
    if (res.ok) {
      saveCachedWorkingModel(model);
      return res.text;
    }
    if (!res.retryable) throw res.error;
    lastError = res.error;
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
  horaPago: string; // HH:mm o ''
  montoBs: number;
  metodo: PaymentMethod;
  pagadorNombre: string; // Titular de la cuenta emisora / ordenante (puede ser tercero)
  bancoOrigen: string; // Banco o billetera emisora
  referenciaBancaria: string; // Nro de operación / transacción / comprobante
  referencia: string; // Nota resumida
}

function normalizeNameWords(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/**
 * Checks whether the bank account holder who sent the QR/transfer differs from the sale's client.
 * Returns true if pagadorNombre is present and shares no significant word with cliente.
 */
export function isThirdPartyPayer(cliente: string, pagadorNombre?: string): boolean {
  const payer = (pagadorNombre || '').trim();
  const client = (cliente || '').trim();
  if (!payer || !client) return false;
  const payerWords = normalizeNameWords(payer);
  const clientWords = normalizeNameWords(client);
  if (payerWords.length === 0 || clientWords.length === 0) return false;
  const hasMatch = payerWords.some((pw) =>
    clientWords.some((cw) => cw === pw || cw.includes(pw) || pw.includes(cw))
  );
  return !hasMatch;
}

/**
 * 1B. Multimodal QR / Transfer Receipt Scanner (Bolivia: Banco Unión, BNB, Bisa,
 * Mercantil Santa Cruz, Ganadero, Tigo Money, Yape Bolivia, Simple QR, etc.).
 * Extracts payer name (critical when a 3rd party pays on behalf of the client),
 * date, time, amount Bs, bank, and transaction reference.
 */
export async function scanPaymentReceiptFromImage(
  apiKey: string,
  imageDataUrl: string,
  expectedClientName?: string
): Promise<ScannedReceiptResult> {
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('La captura no tiene un formato de imagen válido.');
  }
  const [, mimeType, base64Data] = match;
  const todayIso = new Date().toISOString().slice(0, 10);

  const prompt = `Analiza esta captura/foto de comprobante de pago en Bolivia (QR Simple, Banco Unión, BNB, Banco Mercantil Santa Cruz, Banco Bisa, Ganadero, Económico, Sol, FIE, BCP, Tigo Money, Yape Bolivia, transferencia bancaria o recibo).
${expectedClientName ? `Contexto: El cliente registrado en la venta es "${expectedClientName}", pero el comprobante puede haber sido pagado por un TERCERO (familiar, pareja, amigo). Extrae el nombre REAL de quien envía/paga el dinero tal como figura en el comprobante.` : ''}

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "fecha": "YYYY-MM-DD (fecha exacta de la transacción en el comprobante; si no se distingue, usa ${todayIso})",
  "horaPago": "HH:mm (hora de la transacción si aparece, ej. 14:35; si no aparece, cadena vacía)",
  "montoBs": 150.50,
  "metodo": "Elige exactamente uno: QR, Transferencia, o Efectivo",
  "pagadorNombre": "Nombre completo de quien REALIZA/ENVÍA el pago (Cuenta Origen / Ordenante / Remitente / Titular que paga; NO el beneficiario que recibe). Si no figura, cadena vacía.",
  "bancoOrigen": "Nombre del banco o billetera emisora (ej. Banco Unión, BNB, Mercantil Santa Cruz, Bisa, BCP, Yape Bolivia, Tigo Money). Si no figura, cadena vacía.",
  "referenciaBancaria": "Número de comprobante, operación, transacción o glosa corta (ej. Nro. 849201). Si no figura, cadena vacía.",
  "referencia": "Resumen muy corto para nota (máx 60 caracteres)"
}

Reglas:
- montoBs debe ser un número positivo en Bolivianos (Bs), usando punto decimal si hay centavos.
- Si menciona QR, Simple QR o código QR, metodo = "QR".
- Si es transferencia bancaria ACH / interbancaria sin QR, metodo = "Transferencia".
- Prioriza precisión en fecha, montoBs, pagadorNombre y referenciaBancaria.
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
  const horaPago =
    typeof parsed.horaPago === 'string' && /^\d{1,2}:\d{2}/.test(parsed.horaPago.trim())
      ? parsed.horaPago.trim().slice(0, 5)
      : '';
  const pagadorNombre = String(parsed.pagadorNombre || '').trim();
  const bancoOrigen = String(parsed.bancoOrigen || '').trim();
  const referenciaBancaria = String(parsed.referenciaBancaria || '').trim();

  const fallbackNote = [bancoOrigen, referenciaBancaria ? `Ref ${referenciaBancaria}` : '']
    .filter(Boolean)
    .join(' • ');

  return {
    fecha,
    horaPago,
    montoBs: round2(Math.max(0, Number(parsed.montoBs) || 0)),
    metodo,
    pagadorNombre,
    bancoOrigen,
    referenciaBancaria,
    referencia: String(parsed.referencia || fallbackNote || `Comprobante ${metodo}`).trim(),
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

export interface AiCatalogMatch {
  productId: string;
  reason: string;
}

export interface AiCatalogSearchResult {
  summary: string;
  matches: AiCatalogMatch[];
}

/**
 * 4. Semantic & Visual AI Catalog Search directly over the user's own inventory database.
 * Supports natural Spanish descriptions ("algo para dolor de espalda", "regalo cocina < 100 Bs")
 * AND/OR matching a snapped/uploaded photo against the user's products across boxes.
 */
export async function searchInventoryWithAI(params: {
  apiKey: string;
  query: string;
  imageDataUrl?: string;
  boxes: Box[];
  products: Product[];
}): Promise<AiCatalogSearchResult> {
  const { apiKey, query, imageDataUrl, boxes, products } = params;
  const boxMap = new Map(boxes.map((b) => [b.id, b.codigo]));

  const catalogLines = products
    .map((p) => {
      const boxCode = boxMap.get(p.boxId) ?? '';
      const specs = (p.especificaciones || '').replace(/\s+/g, ' ').slice(0, 85);
      return `${p.id} | [${boxCode}] ${p.codigo} | ${p.nombre} | ${specs} | Cat:${p.categoria} | ${p.estado} | ${p.precioFinal}Bs`;
    })
    .join('\n');

  const parts: GeminiPart[] = [];
  const prompt = `Eres un buscador inteligente de inventario para un negocio de cajas de liquidación de Amazon en Cochabamba, Bolivia (moneda Bs).
Busca EXCLUSIVAMENTE dentro de la base de datos de productos listada abajo.

${query.trim() ? `CONSULTA / DESCRIPCIÓN DEL USUARIO: "${query.trim()}"` : 'El usuario subió una foto para identificar qué producto de su inventario coincide.'}
${imageDataUrl ? 'Se adjunta una FOTO del producto a identificar/buscar dentro del inventario.' : ''}

BASE DE DATOS DE PRODUCTOS (formato: ID | [CAJA] CODIGO | NOMBRE | ESPECIFICACIONES | CATEGORIA | ESTADO | PRECIO):
${catalogLines}

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "summary": "Resumen breve en español (máx 110 caracteres) de lo encontrado",
  "matches": [
    {
      "productId": "ID exacto de la primera columna",
      "reason": "Motivo muy corto (máx 65 caracteres) de por qué coincide"
    }
  ]
}

Reglas:
- Devuelve hasta 12 mejores coincidencias ordenadas de mayor a menor relevancia.
- Entiende sinónimos, español/inglés, uso del producto (ej. "cañerías" = tuberías, "dolor de espalda" = masaje/almohadilla térmica), y filtros de precio (ej. "menos de 100 bs").
- Si hay foto, identifica el objeto de la foto y emparéjalo con los productos reales más parecidos del catálogo.
- Usa SOLO productId exactos que existan en la lista. Si no hay coincidencias reales, devuelve "matches": [].
- Responde SOLO con el JSON.`;

  parts.push({ text: prompt });

  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({
        inline_data: {
          mime_type: match[1],
          data: match[2],
        },
      });
    }
  }

  const rawText = await callGeminiApi({
    apiKey,
    expectJson: true,
    contents: [{ role: 'user', parts }],
  });

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<AiCatalogSearchResult>;
  const validIds = new Set(products.map((p) => p.id));
  const matches: AiCatalogMatch[] = (parsed.matches ?? [])
    .filter((m) => m && typeof m.productId === 'string' && validIds.has(m.productId))
    .map((m) => ({
      productId: m.productId,
      reason: String(m.reason || 'Coincidencia IA').trim(),
    }));

  return {
    summary: String(
      parsed.summary ||
        (matches.length > 0
          ? `Se encontraron ${matches.length} coincidencia(s) en tu inventario.`
          : 'No se encontraron productos similares en esta caja.')
    ).trim(),
    matches,
  };
}

export type MatchConfidence = 'alta' | 'media' | 'ninguna';

export interface HandwrittenSaleItemDraft {
  textoPapel: string;
  cantidad: number;
  productId: string | null; // Matched product ID from user's inventory, or null
  confianza: MatchConfidence;
  motivoCoincidencia: string;
}

export interface HandwrittenSaleDraft {
  id: string;
  selected: boolean;
  fecha: string; // YYYY-MM-DD
  cliente: string;
  telefono: string;
  items: HandwrittenSaleItemDraft[];
  totalVenta: number;
  montoPagado: number;
  metodo: PaymentMethod;
  entregado: boolean;
  notas: string;
  textoOriginalLinea: string;
}

export interface HandwrittenSalesParseResult {
  resumenLectura: string;
  ventas: HandwrittenSaleDraft[];
}

/**
 * 5. Multimodal Handwritten Sales List Reader & Inventory Matcher.
 * Reads a photo of a handwritten paper sales sheet/notebook and matches each
 * written product against the user's real existing inventory for human approval
 * before importing into Ventas_y_Abonos.
 */
export async function parseHandwrittenSalesSheet(params: {
  apiKey: string;
  imageDataUrl: string;
  boxes: Box[];
  products: Product[];
}): Promise<HandwrittenSalesParseResult> {
  const { apiKey, imageDataUrl, boxes, products } = params;
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('La imagen de la hoja no tiene un formato válido.');
  }
  const [, mimeType, base64Data] = match;
  const todayIso = new Date().toISOString().slice(0, 10);
  const boxMap = new Map(boxes.map((b) => [b.id, b.codigo]));

  // Send compact catalog prioritizing Disponible / Reservado / Pago Parcial first, plus recent items
  const sortedCatalog = [...products].sort((a, b) => {
    const rank = (st: string) =>
      st === 'Disponible' ? 0 : st === 'Reservado' ? 1 : st === 'Entregado (Pago Parcial)' ? 2 : 3;
    return rank(a.estado) - rank(b.estado);
  });

  const catalogLines = sortedCatalog
    .map((p) => {
      const boxCode = boxMap.get(p.boxId) ?? '';
      return `${p.id} | [${boxCode}] ${p.codigo} | ${p.nombre} | Cat:${p.categoria} | Cant:${p.cantidad} | ${p.estado} | Final:${p.precioFinal}Bs`;
    })
    .join('\n');

  const prompt = `Eres un asistente experto en transcribir listas de ventas escritas a mano en papel o cuaderno en Cochabamba, Bolivia (moneda Bs) y cruzarlas con el inventario real del vendedor.

Analiza cuidadosamente la foto adjunta de la hoja de ventas escrita a mano y empareja cada producto anotado con el inventario existente abajo.

INVENTARIO ACTUAL DEL VENDEDOR (formato: ID | [CAJA] CODIGO | NOMBRE | Cat | Cant | ESTADO | PRECIO):
${catalogLines || '(Sin productos en inventario)'}

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "resumenLectura": "Resumen breve (máx 110 caracteres) de cuántas ventas se leyeron en la hoja",
  "ventas": [
    {
      "fecha": "YYYY-MM-DD (usa la fecha escrita en la hoja o ${todayIso} si no aparece)",
      "cliente": "Nombre del cliente anotado (o 'Cliente Mostrador' si no tiene nombre)",
      "telefono": "Teléfono/WhatsApp si figura en la hoja, o cadena vacía",
      "textoOriginalLinea": "Transcripción literal corta de esa línea del papel",
      "items": [
        {
          "textoPapel": "Nombre del producto tal como está escrito a mano",
          "cantidad": 1,
          "productId": "ID exacto de la primera columna del inventario si coincide, o null si no existe en inventario",
          "confianza": "alta | media | ninguna",
          "motivoCoincidencia": "Motivo corto (máx 55 caracteres) de por qué coincide o por qué no"
        }
      ],
      "totalVenta": 120,
      "montoPagado": 120,
      "metodo": "QR | Efectivo | Transferencia",
      "entregado": true,
      "notas": "Anotación extra del papel (ej. 'debe 70', 'paga viernes', 'reservado') o cadena vacía"
    }
  ]
}

Reglas obligatorias:
- Si en una misma línea/cliente anotaron 2 o más artículos juntos (combo), agrégalos como múltiples objetos dentro de "items" de esa misma venta.
- Si el papel dice "pagado", "cancelado", "ok", o solo muestra un monto sin decir "debe" / "seña" / "a cuenta" / "saldo", asume montoPagado = totalVenta y entregado = true.
- Si dice "a cuenta X", "dio X", "seña X", "adelanto X", o "debe Y", calcula montoPagado correctamente (si dice "debe Y" y total T, entonces montoPagado = max(0, T - Y)).
- Si dice "reservado" o "apartado", pon entregado = false.
- Prioriza coincidir con productos que estén en estado "Disponible", "Reservado" o "Entregado (Pago Parcial)". Usa SOLO productId exactos de la lista de inventario, o null si no hay coincidencia real.
- Si el papel menciona QR, metodo = "QR"; si dice transferencia/banco/ACH, metodo = "Transferencia"; en caso contrario metodo = "Efectivo".
- Si el precio en papel no está escrito para una línea pero sí coincidió con un producto del inventario, sugiere su precio Final en totalVenta.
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

  const parsed = JSON.parse(cleaned) as {
    resumenLectura?: string;
    ventas?: Array<{
      fecha?: string;
      cliente?: string;
      telefono?: string;
      textoOriginalLinea?: string;
      items?: Array<{
        textoPapel?: string;
        cantidad?: number;
        productId?: string | null;
        confianza?: string;
        motivoCoincidencia?: string;
      }>;
      totalVenta?: number;
      montoPagado?: number;
      metodo?: string;
      entregado?: boolean;
      notas?: string;
    }>;
  };

  const productById = new Map(products.map((p) => [p.id, p]));
  const validMethods: PaymentMethod[] = ['QR', 'Efectivo', 'Transferencia'];

  const ventas: HandwrittenSaleDraft[] = (parsed.ventas ?? []).map((v, idx) => {
    const fecha =
      typeof v.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.fecha.trim())
        ? v.fecha.trim()
        : todayIso;

    const rawItems = Array.isArray(v.items) && v.items.length > 0
      ? v.items
      : [
          {
            textoPapel: v.textoOriginalLinea || 'Producto anotado en papel',
            cantidad: 1,
            productId: null,
            confianza: 'ninguna',
            motivoCoincidencia: 'Sin detalle de ítem',
          },
        ];

    const items: HandwrittenSaleItemDraft[] = rawItems.map((it) => {
      const validId = it.productId && productById.has(it.productId) ? it.productId : null;
      const conf: MatchConfidence =
        validId && (it.confianza === 'alta' || it.confianza === 'media')
          ? it.confianza
          : validId
            ? 'media'
            : 'ninguna';
      return {
        textoPapel: String(it.textoPapel || 'Ítem manuscrito').trim(),
        cantidad: Math.max(1, Math.round(Number(it.cantidad) || 1)),
        productId: validId,
        confianza: conf,
        motivoCoincidencia: String(
          it.motivoCoincidencia || (validId ? 'Coincidencia detectada por IA' : 'No encontrado en inventario')
        ).trim(),
      };
    });

    const fallbackTotal = round2(
      items.reduce((acc, it) => {
        const prod = it.productId ? productById.get(it.productId) : undefined;
        return acc + (prod ? prod.precioFinal * it.cantidad : 0);
      }, 0)
    );
    const totalVenta = round2(
      Math.max(0, Number(v.totalVenta) > 0 ? Number(v.totalVenta) : fallbackTotal)
    );
    const montoPagado = round2(
      Math.max(
        0,
        v.montoPagado !== undefined && v.montoPagado !== null
          ? Number(v.montoPagado) || 0
          : totalVenta
      )
    );
    const metodo: PaymentMethod = validMethods.includes(v.metodo as PaymentMethod)
      ? (v.metodo as PaymentMethod)
      : 'Efectivo';

    return {
      id: `hw-${Date.now()}-${idx}`,
      selected: true,
      fecha,
      cliente: String(v.cliente || 'Cliente Mostrador').trim(),
      telefono: String(v.telefono || '').trim(),
      items,
      totalVenta,
      montoPagado,
      metodo,
      entregado: v.entregado !== false,
      notas: String(v.notas || '').trim(),
      textoOriginalLinea: String(v.textoOriginalLinea || '').trim(),
    };
  });

  return {
    resumenLectura: String(
      parsed.resumenLectura ||
        `Se detectaron ${ventas.length} venta(s) escritas a mano para revisar.`
    ).trim(),
    ventas,
  };
}

export interface ClientOrderMatchItem {
  selected: boolean;
  textoOrigen: string;
  cantidad: number;
  productId: string | null;
  confianza: MatchConfidence;
  motivo: string;
}

export interface ClientOrderImportDraft {
  sourceLabel: string;
  resumen: string;
  clienteDetectado: string;
  telefonoDetectado: string;
  fechaDetectada: string;
  totalDetectado: number;
  abonoDetectado: number | null;
  metodoDetectado: PaymentMethod;
  entregadoDetectado: boolean;
  notasDetectadas: string;
  items: ClientOrderMatchItem[];
}

/**
 * 6. Reads a single client's order/purchase list from EITHER:
 *    - a photo/image (handwritten paper list, WhatsApp screenshot, product photo), OR
 *    - an Excel/CSV text dump extracted via SheetJS
 *    and matches every item against the seller's eligible inventory + extracts client info.
 */
export async function parseClientOrderFromFile(params: {
  apiKey: string;
  sourceLabel: string;
  imageDataUrl?: string;
  spreadsheetText?: string;
  boxes: Box[];
  eligibleProducts: Product[];
  knownClients: Array<{ cliente: string; telefono: string }>;
}): Promise<ClientOrderImportDraft> {
  const {
    apiKey,
    sourceLabel,
    imageDataUrl,
    spreadsheetText,
    boxes,
    eligibleProducts,
    knownClients,
  } = params;

  const todayIso = new Date().toISOString().slice(0, 10);
  const boxMap = new Map(boxes.map((b) => [b.id, b.codigo]));

  const catalogLines = eligibleProducts
    .map((p) => {
      const bx = boxMap.get(p.boxId) ?? '';
      return `${p.id} | [${bx}] ${p.codigo} | ${p.nombre} | Cant:${p.cantidad} | ${p.estado} | Final:${p.precioFinal}Bs`;
    })
    .join('\n');

  const clientLines = knownClients
    .slice(0, 40)
    .map((c) => `- ${c.cliente}${c.telefono ? ` (${c.telefono})` : ''}`)
    .join('\n');

  const prompt = `Eres un asistente comercial experto en Cochabamba, Bolivia (moneda Bs).
El vendedor está creando UNA venta/combo/lote para un cliente y te pasó ${imageDataUrl ? 'una IMAGEN/FOTO (lista escrita a mano, captura de WhatsApp o foto)' : 'un archivo EXCEL / CSV'} con el pedido o lista de artículos del cliente.

Cruza cada artículo mencionado contra el INVENTARIO DISPONIBLE del vendedor e identifica al cliente (si coincide con un cliente frecuente registrado, usa su nombre exacto).

CLIENTES FRECUENTES REGISTRADOS:
${clientLines || '(Ninguno todavía)'}

INVENTARIO ELEGIBLE DEL VENDEDOR (ID | [CAJA] CODIGO | NOMBRE | Cant | ESTADO | PRECIO):
${catalogLines || '(Sin ítems disponibles)'}

${spreadsheetText ? `CONTENIDO DEL ARCHIVO EXCEL / CSV:\n${spreadsheetText.slice(0, 14000)}` : ''}

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "resumen": "Resumen corto (máx 100 caracteres) de lo leído",
  "clienteDetectado": "Nombre del cliente si figura (usa el nombre exacto de CLIENTES FRECUENTES si coincide; o cadena vacía si no aparece)",
  "telefonoDetectado": "Teléfono/WhatsApp si figura, o cadena vacía",
  "fechaDetectada": "YYYY-MM-DD (o ${todayIso} si no aparece)",
  "totalDetectado": 0,
  "abonoDetectado": null,
  "metodoDetectado": "QR | Efectivo | Transferencia",
  "entregadoDetectado": true,
  "notasDetectadas": "Observaciones o acuerdos de pago del documento (máx 100 caracteres)",
  "items": [
    {
      "textoOrigen": "Texto o fila original del artículo",
      "cantidad": 1,
      "productId": "ID exacto de la primera columna del inventario elegible si coincide, o null",
      "confianza": "alta | media | ninguna",
      "motivo": "Motivo corto (máx 55 caracteres)"
    }
  ]
}

Reglas:
- Devuelve TODOS los artículos que figuren en la lista/foto/Excel.
- Usa SOLO productId exactos que existan en INVENTARIO ELEGIBLE, o null si no coincide.
- Si aparece un precio total negociado en la hoja/Excel, ponlo en totalDetectado; si no, pon 0 para que la app sume los precios de lista automáticamente.
- Si menciona un pago parcial, adelanto o seña (ej. "dio 50", "seña 30"), pon ese monto numérico en abonoDetectado; si no menciona monto pagado, deja abonoDetectado en null.
- Si menciona "reservado" o "apartado", pon entregadoDetectado = false.
- Responde SOLO con el JSON.`;

  const parts: GeminiPart[] = [{ text: prompt }];
  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('La imagen no tiene un formato válido.');
    parts.push({
      inline_data: {
        mime_type: match[1],
        data: match[2],
      },
    });
  }

  const rawText = await callGeminiApi({
    apiKey,
    expectJson: true,
    contents: [{ role: 'user', parts }],
  });

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<{
    resumen: string;
    clienteDetectado: string;
    telefonoDetectado: string;
    fechaDetectada: string;
    totalDetectado: number;
    abonoDetectado: number | null;
    metodoDetectado: string;
    entregadoDetectado: boolean;
    notasDetectadas: string;
    items: Array<{
      textoOrigen?: string;
      cantidad?: number;
      productId?: string | null;
      confianza?: string;
      motivo?: string;
    }>;
  }>;

  const validIds = new Set(eligibleProducts.map((p) => p.id));
  const validMethods: PaymentMethod[] = ['QR', 'Efectivo', 'Transferencia'];
  const metodoDetectado: PaymentMethod = validMethods.includes(
    parsed.metodoDetectado as PaymentMethod
  )
    ? (parsed.metodoDetectado as PaymentMethod)
    : 'QR';

  const fechaDetectada =
    typeof parsed.fechaDetectada === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(parsed.fechaDetectada.trim())
      ? parsed.fechaDetectada.trim()
      : todayIso;

  const items: ClientOrderMatchItem[] = (parsed.items ?? []).map((it) => {
    const pid = it.productId && validIds.has(it.productId) ? it.productId : null;
    const conf: MatchConfidence =
      pid && (it.confianza === 'alta' || it.confianza === 'media')
        ? it.confianza
        : pid
          ? 'media'
          : 'ninguna';
    return {
      selected: true,
      textoOrigen: String(it.textoOrigen || 'Ítem detectado').trim(),
      cantidad: Math.max(1, Math.round(Number(it.cantidad) || 1)),
      productId: pid,
      confianza: conf,
      motivo: String(it.motivo || (pid ? 'Coincidencia IA' : 'Sin SKU en stock')).trim(),
    };
  });

  // Auto-fill known client phone if AI matched client name without phone
  const detectedName = String(parsed.clienteDetectado || '').trim();
  const knownMatch = knownClients.find(
    (c) => c.cliente.trim().toLowerCase() === detectedName.toLowerCase()
  );

  return {
    sourceLabel,
    resumen: String(
      parsed.resumen || `Se detectaron ${items.length} artículo(s) desde ${sourceLabel}.`
    ).trim(),
    clienteDetectado: knownMatch?.cliente || detectedName,
    telefonoDetectado: String(parsed.telefonoDetectado || '').trim() || knownMatch?.telefono || '',
    fechaDetectada,
    totalDetectado: round2(Math.max(0, Number(parsed.totalDetectado) || 0)),
    abonoDetectado:
      parsed.abonoDetectado !== null &&
      parsed.abonoDetectado !== undefined &&
      !Number.isNaN(Number(parsed.abonoDetectado))
        ? round2(Math.max(0, Number(parsed.abonoDetectado)))
        : null,
    metodoDetectado,
    entregadoDetectado: parsed.entregadoDetectado !== false,
    notasDetectadas: String(parsed.notasDetectadas || '').trim(),
    items,
  };
}
