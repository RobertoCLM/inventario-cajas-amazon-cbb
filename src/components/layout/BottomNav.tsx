import React from 'react';
import {
  BarChart3,
  Cloud,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  ShoppingBag,
} from 'lucide-react';
import { ActiveTab, useInventory } from '../../context/InventoryContext';

const MOBILE_NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutDashboard },
  { id: 'inventory', label: 'Stock', icon: Package },
  { id: 'sales', label: 'Ventas', icon: ShoppingBag },
  { id: 'boxes', label: 'Cajas', icon: BarChart3 },
  { id: 'import_export', label: 'Excel', icon: FileSpreadsheet },
  { id: 'cloud', label: 'Sync', icon: Cloud },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setActiveTab, state } = useInventory();
  const pendingSalesCount = state.sales.filter((s) => s.saldoPendiente > 0).length;

  return (
    <nav
      aria-label="Navegación principal móvil"
      className="fixed inset-x-2.5 bottom-2 z-40 rounded-2xl border border-white/85 bg-white/72 shadow-[0_12px_32px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-2xl lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto grid max-w-lg grid-cols-6 px-1 py-1.5">
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-all ${
                active
                  ? 'bg-white/90 text-brand-700 shadow-sm ring-1 ring-slate-200/60'
                  : 'text-slate-600 hover:bg-white/50 hover:text-slate-900'
              }`}
            >
              <div className="relative">
                <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                {item.id === 'sales' && pendingSalesCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-extrabold text-white shadow-sm">
                    {pendingSalesCount}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] leading-tight ${
                  active ? 'font-bold text-brand-700' : 'font-medium text-slate-600'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
