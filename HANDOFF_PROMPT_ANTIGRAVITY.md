# Traspaso a Otra Cuenta de Antigravity — Cajas Amazon CBB

Tienes **2 formas** de llevar todo el contexto de esta conversación a otra cuenta de Antigravity:

## Opción 1 (Automática — Recomendada): Usar el Skill ya creado
Ya creé el Skill oficial dentro del repositorio en:
- `.agents/skills/cajas-amazon-cbb/SKILL.md`

En la otra cuenta de Antigravity:
1. Abre esta misma carpeta del proyecto (`ProyectosInventario_Cajas_Amazon`). Antigravity detecta `.agents/skills/` automáticamente.
2. Si quieres tenerlo disponible también como **Skill global** (aunque cambies de carpeta), copia la carpeta `cajas-amazon-cbb` a:
   `C:\Users\<TU_USUARIO>\.gemini\config\skills\cajas-amazon-cbb\SKILL.md`

---

## Opción 2 (Copiar y pegar): Prompt listo para iniciar la nueva conversación

Copia y pega todo el bloque de abajo en tu nueva cuenta de Antigravity:

```text
Hola, estamos continuando el desarrollo de mi aplicación web "Cajas Amazon CBB" (inventario, combos, pagos parciales, IA y sincronización Google Drive/Sheets para cajas de liquidación de Amazon en Cochabamba, Bolivia — moneda: Bs).

Antes de hacer cualquier cambio, lee el Skill del proyecto en `.agents/skills/cajas-amazon-cbb/SKILL.md` si está disponible.

Resumen clave del proyecto:
- Repo GitHub: https://github.com/RobertoCLM/inventario-cajas-amazon-cbb.git
- Sitio publicado (GitHub Pages): https://robertoclm.github.io/inventario-cajas-amazon-cbb/
- Stack: React 19 + TypeScript + Vite 6 + Tailwind CSS + Recharts + SheetJS (xlsx) + JSZip + jsPDF + IndexedDB + PWA + Google Drive/Sheets API v3/v4 + Gemini AI API.
- Usuarios Drive compartido:
  - Usuario 1 (Dueño): roberto.lopez.miranda1005@gmail.com
  - Usuario 2 (Editor): amazing.goldstore@gmail.com
  - Google Cloud Project: 349778376941 (Client ID público en `src/services/seed/initialData.ts`; NUNCA guardar GOCSPX-... ni Gemini API Keys en el repo).

Reglas de negocio obligatorias:
1. Excel (.xlsx) compatible con las 13 columnas base: Código, Foto Producto, Producto / Modelo, Especificaciones, Categoría, Cant., Precio Menor (Bs), Precio Mayor (Bs), Precio Final (Bs), Estado, Precio Vendido Real (Bs), Costo Prorrateado (Bs), Ganancia Neta Ítem (Bs).
2. Utilidad Neta Proyectada = Ingreso Proyectado Precio Final - Costo Total Caja (compra + gastos adicionales). Si un ítem tiene Precio Vendido Real > 0, no puede quedar como "Disponible".
3. Tablas separadas `Productos` y `Ventas_y_Abonos` (VTA-XXXX / LOT-XXXX) con estados automáticos (Disponible, Reservado, Entregado (Pago Parcial), Vendido (100% pagado), Uso Personal / Regalo) e historial ilimitado de pagos cronológicos (Efectivo/QR/Transferencia, cobradoPor, escáner QR con IA y detección de Pago de Tercero).
4. Sincronización automática Stock ↔ Ventas (`saveProductWithSaleSync` en `InventoryContext.tsx`): asignar un cliente/venta desde Stock (`ProductModal`) crea o actualiza automáticamente `VTA-XXXX`, mantiene el directorio ilimitado `state.clients` y muestra el monto final vendido por producto editable en línea directo en Ventas (`SalesView`).
5. Fusión inteligente entre 2 usuarios (`src/utils/stateMerge.ts`) + IDs `VTA-XXXX` estrictamente crecientes respetando `deletedIds.sales`.

Preferencias de UI y entorno:
- Respóndeme de forma concisa en español con enlaces `file:///` clicables.
- PC: menú lateral izquierdo oscuro (4.º ítem se llama "Cajas", no "Comparativo Cajas"). Móvil: barra inferior únicamente + vista de tarjetas + doble gesto atrás para salir.
- Inicio (Dashboard): diseño pastel minimalista que abre siempre mostrando "Todas las cajas" por defecto con selector directo de cajas.
- Stock y Ventas: edición de precios en línea (sin abrir modales) en Rápida, Face, P. Final y Vendido; selector/agrupación `Lote 1` / `Lote 2` por cliente y botón "Agrupar en 1 Lote / Combo".
- Gemini AI: usar prioridad `gemini-2.5-flash` con autodescubrimiento (`gemini-2.0-flash` fue retirado).
- Windows PowerShell: usar siempre `$env:PATH = "C:\Program Files\nodejs;" + $env:PATH; npm.cmd run build` (no `npm`). Si Dropbox da `EPERM` en `dist\assets`, reintentar el build.
- Despliegue: NO ejecutes `git push` automáticamente; dame los 4 comandos de PowerShell (`cd`, `git add .`, `git commit`, `git push`).

Confirma que leíste el contexto del proyecto y queda listo para mi siguiente instrucción.
```
