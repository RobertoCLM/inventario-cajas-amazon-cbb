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
  iconBg: string;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    subtitle: 'KPIs y recuperación real',
    icon: LayoutDashboard,
    iconBg: 'from-sky-400 to-blue-600',
  },
  {
    id: 'inventory',
    label: 'Inventario',
    subtitle: 'Productos y fotos',
    icon: Package,
    iconBg: 'from-indigo-400 to-violet-600',
  },
  {
    id: 'sales',
    label: 'Ventas y Abonos',
    subtitle: 'Combos y saldos por cobrar',
    icon: ShoppingBag,
    iconBg: 'from-emerald-400 to-teal-600',
  },
  {
    id: 'boxes',
    label: 'Cajas',
    subtitle: 'CAJA-01 / 02-11 / 03-12',
    icon: BarChart3,
    iconBg: 'from-amber-400 to-orange-500',
  },
  {
    id: 'import_export',
    label: 'Excel y PDF',
    subtitle: 'Importar, PDF Carta y Drive',
    icon: FileSpreadsheet,
    iconBg: 'from-rose-400 to-pink-600',
  },
  {
    id: 'ai',
    label: 'Asistente IA',
    subtitle: 'Escáner, anuncios y chat',
    icon: Sparkles,
    iconBg: 'from-violet-500 to-fuchsia-600',
  },
  {
    id: 'cloud',
    label: 'Google Drive / Sync',
    subtitle: 'Sheets, Drive y compresión',
    icon: Cloud,
    iconBg: 'from-cyan-400 to-sky-600',
  },
];

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, state } = useInventory();
  const pendingSalesCount = state.sales.filter((s) => s.saldoPendiente > 0).length;

  return (
    <aside className="hidden w-64 shrink-0 lg:block">
      <div className="mac-sidebar sticky top-0 flex h-screen flex-col text-slate-700">
        {/* Subtle macOS window traffic lights */}
        <div className="flex items-center gap-1.5 px-5 pt-3.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57] shadow-inner ring-1 ring-black/10" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e] shadow-inner ring-1 ring-black/10" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#28c840] shadow-inner ring-1 ring-black/10" />
        </div>

        <div className="flex items-center gap-3 border-b border-slate-900/[0.06] px-5 py-4">
          <div className="mac-squircle flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-600 text-slate-950">
            <Boxes className="h-5 w-5 stroke-[2.2]" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold tracking-tight text-slate-900">
              amazing.goldstore
            </p>
            <p className="text-[11px] font-medium text-slate-500">Cochabamba, Bolivia • Bs</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`group flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-all duration-150 ${
                  active
                    ? 'bg-white/80 text-slate-950 shadow-[0_6px_18px_-6px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95)] ring-1 ring-white'
                    : 'text-slate-600 hover:bg-white/50 hover:text-slate-900'
                }`}
              >
                <span
                  className={`mac-squircle flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white transition-transform duration-150 ${item.iconBg} ${
                    active ? 'scale-105 opacity-100' : 'opacity-85 group-hover:scale-105 group-hover:opacity-100'
                  }`}
                >
                  <Icon className="h-4 w-4 stroke-[2.2]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-[13px] ${
                        active ? 'font-bold text-slate-950' : 'font-semibold text-slate-700'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.id === 'sales' && pendingSalesCount > 0 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-400/40">
                        {pendingSalesCount}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-slate-500/90">{item.subtitle}</p>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-900/[0.06] p-4">
          <div className="mac-glass-subtle rounded-2xl p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Almacenamiento</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-400/30">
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
