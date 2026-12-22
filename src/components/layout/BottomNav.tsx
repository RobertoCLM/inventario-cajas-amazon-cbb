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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)] lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto grid max-w-lg grid-cols-6 px-1.5 py-1.5">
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
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
              }`}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-6 rounded-full bg-brand-600" />
              )}
              <div className="relative">
                <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.25]' : 'stroke-[1.8]'}`} />
                {item.id === 'sales' && pendingSalesCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-extrabold text-white">
                    {pendingSalesCount}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] leading-tight ${
                  active ? 'font-bold text-brand-700' : 'font-medium text-slate-500'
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
