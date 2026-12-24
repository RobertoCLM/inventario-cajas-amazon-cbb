import React from 'react';
import {
  BarChart3,
  Boxes,
  Cloud,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { ActiveTab, useInventory } from '../../context/InventoryContext';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    subtitle: 'KPIs y recuperación real',
    icon: LayoutDashboard,
  },
  {
    id: 'inventory',
    label: 'Inventario',
    subtitle: 'Productos y fotos',
    icon: Package,
  },
  {
    id: 'sales',
    label: 'Ventas y Abonos',
    subtitle: 'Combos y saldos por cobrar',
    icon: ShoppingBag,
  },
  {
    id: 'boxes',
    label: 'Cajas',
    subtitle: 'CAJA-01 / 02-11 / 03-12',
    icon: BarChart3,
  },
  {
    id: 'import_export',
    label: 'Excel y PDF',
    subtitle: 'Importar, PDF Carta y Drive',
    icon: FileSpreadsheet,
  },
  {
    id: 'ai',
    label: 'Asistente IA',
    subtitle: 'Escáner, anuncios y chat',
    icon: Sparkles,
  },
  {
    id: 'cloud',
    label: 'Google Drive / Sync',
    subtitle: 'Sheets, Drive y compresión',
    icon: Cloud,
  },
];

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, state } = useInventory();
  const pendingSalesCount = state.sales.filter((s) => s.saldoPendiente > 0).length;

  return (
    <aside className="hidden w-64 shrink-0 lg:block">
      <div className="sticky top-0 flex h-screen flex-col border-r border-white/80 bg-white/60 text-slate-700 shadow-[1px_0_0_rgba(15,23,42,0.06)] backdrop-blur-2xl">
        <div className="flex items-center gap-3 border-b border-slate-900/[0.06] px-5 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-orange-400 to-amber-500 text-slate-950 shadow-sm shadow-amber-500/25 ring-1 ring-white/80">
            <Boxes className="h-5 w-5 stroke-[2.2]" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-900">Cajas Amazon CBB</p>
            <p className="text-[11px] font-medium text-slate-500">Cochabamba, Bolivia • Bs</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`group flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-all ${
                  active
                    ? 'bg-brand-600/10 text-brand-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-brand-500/20'
                    : 'text-slate-600 hover:bg-white/65 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 ${
                    active ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{item.label}</span>
                    {item.id === 'sales' && pendingSalesCount > 0 && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200/70">
                        {pendingSalesCount}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-slate-400">{item.subtitle}</p>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-900/[0.06] p-4">
          <div className="mac-glass-subtle rounded-2xl p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Almacenamiento</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-500/20">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Local activo
              </span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
              {state.boxes.length} cajas • {state.products.length} ítems • {state.sales.length} ventas
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};
