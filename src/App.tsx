import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { InventoryProvider, useInventory } from './context/InventoryContext';
import { Sidebar } from './components/layout/Sidebar';
import { BottomNav } from './components/layout/BottomNav';
import { TopBar } from './components/layout/TopBar';
import { DashboardView } from './components/dashboard/DashboardView';
import { InventoryView } from './components/inventory/InventoryView';
import { SalesView } from './components/sales/SalesView';
import { BoxesView } from './components/boxes/BoxesView';
import { ImportExportView } from './components/importExport/ImportExportView';
import { CloudSyncView } from './components/settings/CloudSyncView';
import { AiAssistantView } from './components/ai/AiAssistantView';
import { BulkUnpackModal } from './components/ai/BulkUnpackModal';
import { PublicCatalogView } from './components/catalog/PublicCatalogView';
import { CreateSaleModal } from './components/sales/CreateSaleModal';
import { HandwrittenSalesModal } from './components/sales/HandwrittenSalesModal';

const AppShell: React.FC = () => {
  const { activeTab, setActiveTab, isBooting, toasts, dismissToast } = useInventory();

  const urlCatalogParams = useMemo(() => {
    if (typeof window === 'undefined') return { isExternal: false, wa: '' };
    const sp = new URLSearchParams(window.location.search);
    return {
      isExternal: sp.get('catalogo') === '1',
      wa: sp.get('wa') || '',
    };
  }, []);

  const [catalogMode, setCatalogMode] = useState(urlCatalogParams.isExternal);
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [bulkUnpackOpen, setBulkUnpackOpen] = useState(false);
  const [handwrittenModalOpen, setHandwrittenModalOpen] = useState(false);
  const [preselectedSaleItems, setPreselectedSaleItems] = useState<string[]>([]);
  const [preselectedClient, setPreselectedClient] = useState<{
    cliente: string;
    telefono: string;
  } | null>(null);
  const [openNewProductNonce, setOpenNewProductNonce] = useState(0);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, catalogMode]);

  const handleOpenSaleModal = (
    productIds: string[] = [],
    clientPrefill: { cliente: string; telefono: string } | null = null
  ) => {
    setPreselectedSaleItems(productIds);
    setPreselectedClient(clientPrefill);
    setSaleModalOpen(true);
  };

  const handleQuickScanNewProduct = () => {
    setActiveTab('inventory');
    setOpenNewProductNonce((n) => n + 1);
  };

  if (!isBooting && catalogMode) {
    return (
      <PublicCatalogView
        isExternalClientMode={urlCatalogParams.isExternal}
        externalWhatsapp={urlCatalogParams.wa}
        onExitCatalog={() => setCatalogMode(false)}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenQuickSale={() => handleOpenSaleModal([])} />

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 pb-24 sm:p-6 lg:pb-8">
          {isBooting ? (
            <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-9 w-9 animate-spin text-brand-600" />
              <div>
                <p className="text-base font-bold text-slate-800">
                  Cargando inventario y comprimiendo fotos de tus archivos Excel...
                </p>
                <p className="text-xs text-slate-500">
                  Leyendo CAJA-01 y CAJA-02-11 con validación automática de reglas de negocio.
                </p>
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && <DashboardView />}
              {activeTab === 'inventory' && (
                <InventoryView
                  onStartComboSale={(ids) => handleOpenSaleModal(ids)}
                  onOpenBulkUnpack={() => setBulkUnpackOpen(true)}
                  onOpenPublicCatalog={() => setCatalogMode(true)}
                  openNewProductNonce={openNewProductNonce}
                />
              )}
              {activeTab === 'sales' && (
                <SalesView
                  onOpenNewSale={(clientPrefill) =>
                    handleOpenSaleModal([], clientPrefill ?? null)
                  }
                  onOpenHandwrittenSales={() => setHandwrittenModalOpen(true)}
                />
              )}
              {activeTab === 'boxes' && <BoxesView />}
              {activeTab === 'import_export' && <ImportExportView />}
              {activeTab === 'ai' && (
                <AiAssistantView
                  onQuickScanNewProduct={handleQuickScanNewProduct}
                  onOpenBulkUnpack={() => setBulkUnpackOpen(true)}
                  onOpenHandwrittenSales={() => setHandwrittenModalOpen(true)}
                />
              )}
              {activeTab === 'cloud' && <CloudSyncView />}
            </>
          )}
        </main>
      </div>

      {/* Mobile-only fixed bottom navigation bar */}
      <BottomNav />

      <CreateSaleModal
        open={saleModalOpen}
        initialProductIds={preselectedSaleItems}
        initialClient={preselectedClient}
        onClose={() => setSaleModalOpen(false)}
      />

      <BulkUnpackModal
        open={bulkUnpackOpen}
        onClose={() => setBulkUnpackOpen(false)}
      />

      <HandwrittenSalesModal
        open={handwrittenModalOpen}
        onClose={() => setHandwrittenModalOpen(false)}
      />

      {/* Toast Stack — raised above mobile bottom bar */}
      <div className="fixed bottom-20 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0 lg:bottom-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 shadow-lg backdrop-blur-md ${
              t.type === 'success'
                ? 'border-emerald-200 bg-emerald-50/95 text-emerald-950'
                : t.type === 'warning'
                  ? 'border-amber-200 bg-amber-50/95 text-amber-950'
                  : t.type === 'error'
                    ? 'border-rose-200 bg-rose-50/95 text-rose-950'
                    : 'border-slate-200 bg-white/95 text-slate-900'
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : t.type === 'warning' || t.type === 'error' ? (
              <AlertCircle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  t.type === 'error' ? 'text-rose-600' : 'text-amber-600'
                }`}
              />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            )}
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-bold">{t.title}</p>
              {t.detail && <p className="mt-0.5 opacity-85">{t.detail}</p>}
            </div>
            <button
              onClick={() => dismissToast(t.id)}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export function App() {
  return (
    <InventoryProvider>
      <AppShell />
    </InventoryProvider>
  );
}

export default App;
