import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Boxes,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Flame,
  KeyRound,
  Loader2,
  Megaphone,
  MessageCircle,
  NotebookPen,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import {
  ChatTurn,
  chatWithInventoryAssistant,
  getSavedGeminiApiKey,
  saveGeminiApiKey,
} from '../../services/ai/geminiService';

interface AiAssistantViewProps {
  onQuickScanNewProduct: () => void;
  onOpenBulkUnpack: () => void;
  onOpenHandwrittenSales: () => void;
}

const QUICK_ACTIONS: Array<{
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  prompt: string;
}> = [
  {
    id: 'combos',
    label: 'Sugerir combos',
    hint: 'Recuperar capital rápido',
    icon: Boxes,
    accent: 'text-indigo-600 bg-indigo-50',
    prompt:
      '¿Qué ítems disponibles me conviene armar en combos para recuperar más rápido mi caja activa?',
  },
  {
    id: 'cobro',
    label: 'Cobro WhatsApp',
    hint: 'Recordatorio a clientes',
    icon: MessageCircle,
    accent: 'text-emerald-600 bg-emerald-50',
    prompt:
      'Redáctame un recordatorio amable y respetuoso por WhatsApp para cada cliente con saldo pendiente.',
  },
  {
    id: 'liquidar',
    label: 'Liquidar stock',
    hint: 'Ítems lentos o remate',
    icon: Flame,
    accent: 'text-amber-600 bg-amber-50',
    prompt:
      '¿Qué productos llevan poco margen o son difíciles de vender y debería liquidar en remate?',
  },
  {
    id: 'anuncio',
    label: 'Anuncio combo',
    hint: 'Texto para Marketplace',
    icon: Megaphone,
    accent: 'text-violet-600 bg-violet-50',
    prompt:
      'Crea un anuncio vendedor para Facebook Marketplace con un combo de mis 3 mejores ítems disponibles.',
  },
  {
    id: 'rentabilidad',
    label: 'Analizar cajas',
    hint: 'Mejores categorías',
    icon: TrendingUp,
    accent: 'text-sky-600 bg-sky-50',
    prompt:
      'Analiza el rendimiento comparativo de mis cajas y dime qué categorías me dejan mejor ganancia.',
  },
];

export const AiAssistantView: React.FC<AiAssistantViewProps> = ({
  onQuickScanNewProduct,
  onOpenBulkUnpack,
  onOpenHandwrittenSales,
}) => {
  const { state, selectedBoxId, pushToast } = useInventory();

  const [apiKeyInput, setApiKeyInput] = useState(() => getSavedGeminiApiKey());
  const [hasSavedKey, setHasSavedKey] = useState(() => Boolean(getSavedGeminiApiKey()));
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'model',
      text: '¡Hola! Soy tu Asistente IA conectado en tiempo real a tus cajas, inventario y cobranzas de Cochabamba (Bs). Pregúntame qué combos armar, qué precios ajustar o pídeme mensajes de WhatsApp para tus clientes.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    saveGeminiApiKey(apiKeyInput);
    const active = Boolean(apiKeyInput.trim());
    setHasSavedKey(active);
    pushToast({
      type: active ? 'success' : 'info',
      title: active
        ? 'Gemini API Key guardada en este navegador'
        : 'Gemini API Key eliminada de este navegador',
      detail: active
        ? 'Ya puedes usar el Escáner de Fotos, Generador de Anuncios y Chat Financiero.'
        : undefined,
    });
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || loading) return;

    const currentKey = getSavedGeminiApiKey() || apiKeyInput.trim();
    if (!currentKey) {
      pushToast({
        type: 'warning',
        title: 'Ingresa tu Gemini API Key gratuita arriba',
        detail: 'La obtienes en 30 segundos en aistudio.google.com/apikey',
      });
      return;
    }

    const nextHistory = [...messages, { role: 'user' as const, text: clean }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const reply = await chatWithInventoryAssistant({
        apiKey: currentKey,
        history: messages.slice(1),
        userMessage: clean,
        boxes: state.boxes,
        products: state.products,
        sales: state.sales,
        selectedBoxId,
      });
      setMessages((prev) => [...prev, { role: 'model', text: reply }]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error consultando a Gemini.';
      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: `No pude completar la consulta: ${errMsg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const copyMessage = (idx: number, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(null), 1800);
    });
  };

  return (
    <div className="space-y-5">
      {/* Top Banner + Quick Scanner CTA */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-violet-900 via-indigo-900 to-slate-900 p-5 text-white shadow-lg sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-white/15 p-2.5 backdrop-blur-sm">
            <Sparkles className="h-6 w-6 text-amber-300" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              Asistente IA — Cajas Amazon Cochabamba
            </h1>
            <p className="mt-0.5 text-xs text-indigo-100/85">
              Escanea productos con tu cámara, genera anuncios para Facebook/WhatsApp y analiza la rentabilidad real de tus cajas en Bs.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onOpenHandwrittenSales}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2.5 text-xs font-bold text-white ring-1 ring-white/25 backdrop-blur-sm transition hover:bg-white/25"
          >
            <NotebookPen className="h-4 w-4 text-emerald-300" />
            Hoja de Ventas IA
          </button>
          <button
            type="button"
            onClick={onOpenBulkUnpack}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2.5 text-xs font-bold text-white ring-1 ring-white/25 backdrop-blur-sm transition hover:bg-white/25"
          >
            <Camera className="h-4 w-4 text-amber-300" />
            Desempaque Masivo
          </button>
          <button
            type="button"
            onClick={onQuickScanNewProduct}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2.5 text-xs font-extrabold text-slate-950 shadow-md transition hover:bg-amber-300"
          >
            <Camera className="h-4 w-4" />
            Escanear 1 Foto
          </button>
        </div>
      </div>

      {/* Gemini API Key Config Card (strictly localStorage only, never uploaded to Drive/GitHub) */}
      <form
        onSubmit={handleSaveKey}
        className="rounded-2xl border border-violet-200/80 bg-white p-4 shadow-sm"
      >
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-violet-100 p-2 text-violet-700">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-bold text-slate-900">
                  Google Gemini API Key (Gratuita — guardada solo en tu navegador)
                </p>
                {hasSavedKey ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Activa
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    Pendiente
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Obtén tu clave gratis en 30 segundos en{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-bold text-violet-700 underline"
                >
                  aistudio.google.com/apikey <ExternalLink className="h-3 w-3" />
                </a>{' '}
                (nunca se sube a GitHub ni a Drive).
              </p>
            </div>
          </div>

          <div className="flex flex-1 items-center gap-2 md:max-w-md">
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-violet-500 focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-700"
            >
              Guardar
            </button>
          </div>
        </div>
      </form>

      {/* Financial & Commercial Chat Workspace */}
      <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-violet-600" />
            <span className="text-xs font-bold text-slate-800">
              Chat Financiero y Comercial ({state.products.length} ítems • {state.sales.length}{' '}
              ventas en contexto)
            </span>
          </div>
          {messages.length > 1 && (
            <button
              type="button"
              onClick={() => setMessages(messages.slice(0, 1))}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100"
            >
              <Trash2 className="h-3 w-3" /> Limpiar chat
            </button>
          )}
        </div>

        {/* Compact Icon Quick Action Buttons */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50/70 p-3 sm:grid-cols-3 lg:grid-cols-5">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(action.prompt)}
                title={action.prompt}
                className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-2.5 py-2 text-left shadow-sm transition hover:border-violet-300 hover:bg-violet-50/40 disabled:opacity-50"
              >
                <div className={`shrink-0 rounded-lg p-1.5 ${action.accent}`}>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-800">{action.label}</p>
                  <p className="truncate text-[10px] text-slate-500">{action.hint}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Messages */}
        <div className="h-[420px] space-y-3 overflow-y-auto p-4">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-sm sm:max-w-[78%] ${
                  m.role === 'user'
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.role === 'model' && idx > 0 && (
                  <div className="mt-2 flex justify-end border-t border-slate-200/70 pt-1.5">
                    <button
                      type="button"
                      onClick={() => copyMessage(idx, m.text)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 hover:text-violet-700"
                    >
                      {copiedIdx === idx ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedIdx === idx ? 'Copiado' : 'Copiar respuesta'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-xs font-semibold text-violet-800">
                <Loader2 className="h-4 w-4 animate-spin" />
                Analizando tus cajas, precios y cobranzas...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pregunta sobre tus cajas, combos, precios o cobranzas..."
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs focus:border-violet-500 focus:bg-white focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-violet-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </form>
      </div>
    </div>
  );
};
