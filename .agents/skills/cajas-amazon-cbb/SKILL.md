---
name: cajas-amazon-cbb
description: >-
  Project guide, business rules, architecture map, and Windows/GitHub Pages workflows for the
  "Cajas Amazon CBB" inventory, combos, partial payments, AI, and Google Drive sync web app
  (Cochabamba, Bolivia, currency Bs). Use this skill whenever working on this repository, adding
  features, fixing bugs, importing/exporting Excel/PDF, syncing Google Drive/Sheets, or preparing
  deployments.
---

# Cajas Amazon CBB — Project Skill

## 1. Context & Deployment
- **Business**: Management of Amazon liquidation boxes in **Cochabamba, Bolivia** (currency: **Bs**, formatted via `formatBs` / `formatBsCompact`).
- **Repository**: `https://github.com/RobertoCLM/inventario-cajas-amazon-cbb.git`
- **Live Site (GitHub Pages)**: `https://robertoclm.github.io/inventario-cajas-amazon-cbb/`
- **Users (2-user shared Drive setup)**:
  - Usuario 1 (Dueño): `roberto.lopez.miranda1005@gmail.com`
  - Usuario 2 (Socio/Editor): `amazing.goldstore@gmail.com`
- **Google Cloud Project**: `349778376941`
  - Public OAuth 2.0 Client ID (safe in repo): `349778376941-cah1mgpig00v7hf6bgq754r6fmqpeisu.apps.googleusercontent.com`
  - **NEVER commit secrets** (`GOCSPX-...` Client Secret or Gemini API keys).
- **Language**: Always reply to the user concisely in **Spanish**, with clickable `file:///` links (forward slashes on Windows).

## 2. Tech Stack
- React 19 + TypeScript + Vite 6 + Tailwind CSS
- Recharts (dashboard charts), SheetJS / `xlsx` (Excel import/export), JSZip, jsPDF (Carta Vertical PDF), IndexedDB (compressed WebP photos), PWA (`public/sw.js` + manifest)
- Google Identity Services (Drive API v3 + Sheets API v4) with automatic record-level merge (`src/utils/stateMerge.ts`)
- Gemini AI REST API (`src/services/ai/geminiService.ts`) with dynamic model discovery (`gemini-2.5-flash` priority; never use retired `gemini-2.0-flash`)

## 3. Mandatory Business Rules (NEVER break)
1. **Excel (.xlsx) compatibility** — preserve the 13 base columns: `Código`, `Foto Producto`, `Producto / Modelo`, `Especificaciones`, `Categoría`, `Cant.`, `Precio Menor (Bs)`, `Precio Mayor (Bs)`, `Precio Final (Bs)`, `Estado`, `Precio Vendido Real (Bs)`, `Costo Prorrateado (Bs)`, `Ganancia Neta Ítem (Bs)`.
2. **Formula integrity**:
   - `Utilidad Neta Proyectada = Ingreso Proyectado Precio Final - Costo Total Caja` (Compra + Gastos Adicionales).
   - `Ganancia Neta Ítem = Precio Final (o Precio Vendido Real) - Costo Prorrateado`.
   - **Rule #2**: If an item has `Precio Vendido Real > 0`, it CANNOT remain `"Disponible"` (auto-transitions to `"Vendido (100% pagado)"`).
3. **Decoupled `Productos` vs `Ventas_y_Abonos`**:
   - Sales (`VTA-XXXX` or `LOT-XXXX`) link products, client, and unlimited chronological payments (`abonos`, 5+ installments, `Efectivo` / `QR` / `Transferencia`, collector `cobradoPor`, optional QR receipt scan & third-party payer detection).
   - Automatic product statuses: `Disponible`, `Reservado`, `Entregado (Pago Parcial)`, `Vendido (100% pagado)`, `Uso Personal / Regalo`.
   - Monotonic Sale IDs: always compute max numeric suffix across **both** `state.sales` and `state.deletedIds.sales` so new sales never collide with Drive merge tombstones.
4. **Stock ↔ Ventas bi-directional sync**:
   - Assigning a buyer + sale status (or `Precio Vendido Real > 0`) from Stock (`ProductModal.tsx`) calls `saveProductWithSaleSync` to atomically create/update `VTA-XXXX`, preserve/create the client in `state.clients`, and recalculate `totalVenta`/`saldoPendiente`.
   - Multi-item combos prompt whether to move only the single item or rename the whole sale.
   - Legacy orphan Stock items with a buyer but no `ventaId` can be converted via `syncOrphanStockBuyersToSales` banner in `SalesView.tsx`.
5. **Cloud sync layer**:
   - Keep storage/sync decoupled (`localStorage` + `IndexedDB` + Google Drive `/Inventario_Amazon_Cochabamba/` with `Respaldos/`, `Fotos/`, `Exportables/`, and Google Sheets mirror).
   - Smart merge (`stateMerge.ts`) before uploading to Drive so concurrent edits by Usuario 1 & Usuario 2 never overwrite each other; track `deletedIds` for boxes, products, sales, payments, and clients.
   - Automatic WebP image compression in the browser (`src/utils/imageCompressor.ts`).

## 4. Key Files Map
- Types: `src/types/inventory.ts`
- Formulas & rules: `src/utils/businessRules.ts`
- Two-user smart merge: `src/utils/stateMerge.ts`
- Global state & actions: `src/context/InventoryContext.tsx`
- Seed / sample boxes: `src/services/seed/initialData.ts` (`CAJA-01`, `CAJA-02-11`, `CAJA-03-12`)
- Excel import/export & photo anchor alignment: `src/services/excel/excelService.ts`
- PDF Carta Vertical export: `src/services/pdf/pdfService.ts`
- Google Drive & Sheets sync: `src/services/storage/googleDriveService.ts`
- Gemini AI (scan, bulk unpack, ads, QR receipts, handwritten sales, semantic search): `src/services/ai/geminiService.ts`
- Layout: `src/components/layout/Sidebar.tsx` (desktop left sidebar; 4th item labeled `Cajas`), `TopBar.tsx`, mobile-only bottom nav
- Views:
  - `src/components/dashboard/DashboardView.tsx` (pastel minimalist hero, opens on `Todas las cajas` by default, direct box pills, `Agenda de Cobros y Reservas`)
  - `src/components/inventory/InventoryView.tsx` (cards & 13-col table, direct box filter, AI search/photo search, `Publicado`/`Sin pub.`, stale stock `+30d/+60d`, inline click-to-edit prices with `Costo` under `Ganancia`)
  - `src/components/inventory/ProductModal.tsx` (editable buyer + `VTA-XXXX` sync + unlocked `Precio Vendido Real` + AI photo scan)
  - `src/components/sales/SalesView.tsx` (per-item final sold price pills editable inline, inline `Precio Final`, multi-sale merge into 1 Lote/Combo, `Lote 1`/`Lote 2` client filter & tagging, Mini-CRM `Clientes`, `Arqueo de Caja`, QR receipt AI modal, WhatsApp reminders)
  - `src/components/sales/CreateSaleModal.tsx` (box filter, client autocomplete, `Vendidos sin cliente`, `Lote 1`/`Lote 2` assignment or append to existing lot, `IA Foto / Excel` order importer)
  - `src/components/sales/EditSaleModal.tsx` (`Precio Final` with `-10%`/`Lista`, `Lote del Cliente`, unlimited abonos editor)
  - `src/components/ai/AiAssistantView.tsx`, `BulkUnpackModal.tsx`, `src/components/sales/HandwrittenSalesModal.tsx`
  - `src/components/settings/CloudSyncView.tsx` (Client ID sanitizer + `Restaurar ID oficial`, Usuario 2 invite link, backup/restore)

## 5. UX Preferences & Implemented Features
- **Desktop**: dark left sidebar with **`Cajas`** (not `Comparativo Cajas`).
- **Mobile**: bottom navigation bar only; Cards view default in Stock & Ventas; double-back exit guard + last-task memory (`activeTab`, `selectedBoxId`, `subTab`, `expandedSaleId`).
- **Minimalist**: single-row segmented toolbars; pastel minimalist `Inicio` opening on `Todas las cajas` by default.
- **Currency inputs**: always use `step="any"` on Bs inputs.
- **Caja 01 Excel photos**: `excelService.ts` auto-detects +1 row anchor offset so all 38 embedded photos align exactly (`C01-001`..`C01-040`).
- **Persistent Drive session**: persisted in `localStorage` (`amazon_cbb_google_session_v1`), handles `storageQuotaExceeded` gracefully, 800ms debounce + `pagehide`/`visibilitychange` flush.

## 6. Windows PowerShell & Build Workflow
Always prepend Node path and use **`npm.cmd`** (PowerShell blocks `npm.ps1`):
```powershell
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH; npm.cmd run build
```
- **Dropbox locks**: If `vite build` fails with `EPERM` removing `dist\assets`, retry once (or advise moving the repo out of Dropbox / ignoring `node_modules` and `dist` with `com.dropbox.ignored`).
- **Dev server**:
```powershell
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH; npm.cmd run dev -- --port 5173 --strictPort
```
- **Verification checklist after edits**:
  1. Confirm `npm.cmd run build` (`tsc -b && vite build`) exits with code `0`.
  2. Test affected flows live on `http://localhost:5173/` (desktop & mobile when UI changes) with 0 console errors.
  3. **Always delete any QA test sales/clients** created during verification, restoring items to `Disponible`.
- **Deployment**: **Do NOT run `git push` automatically.** Provide the user with these 4 copy-paste PowerShell commands:
```powershell
cd "c:\Users\empre\Dropbox\ProyectosInventario_Cajas_Amazon"
git add .
git commit -m "<mensaje descriptivo>"
git push
```
