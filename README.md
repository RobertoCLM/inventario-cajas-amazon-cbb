# Cajas Amazon CBB — Gestión de Inventario, Combos y Rentabilidad (Bs)

Aplicación web (**React + TypeScript + Vite + Tailwind CSS + Recharts + SheetJS**) para gestionar cajas de liquidación de Amazon en Cochabamba, Bolivia (moneda: **Bs**).

## Características principales

- **Importación y exportación Excel (`.xlsx`)** con extracción y compresión automática en el navegador (WebP) de fotos incrustadas y soporte para las 13 columnas base obligatorias.
- **Corrección automática de reglas de negocio:**
  - `Utilidad Neta Proyectada = Ingreso Proyectado Precio Final − Costo Pagado de la Caja`.
  - Ningún ítem con `Precio Vendido Real > 0` puede quedar como `Disponible`.
- **Ventas en combo y pagos parciales (`Ventas_y_Abonos`):**
  - Tabla separada de `Productos` con historial de abonos (`Efectivo`, `QR`, `Transferencia`), edición completa de ventas y transición automática de estados (`Disponible` → `Reservado` → `Entregado (Pago Parcial)` → `Vendido (100% pagado)` / `Uso Personal / Regalo`).
- **Dashboard comparativo y Multi-Caja** (`CAJA-01`, `CAJA-02-11`, `CAJA-03-12`) con KPIs de recuperación real y saldos por cobrar en la calle.
- **Capa de datos desacoplada** (`localStorage` + `IndexedDB` local hoy, adaptadores listos para **Google Sheets API v4** y **Google Drive API v3**).
- **Diseño adaptable:** menú lateral en escritorio y barra de navegación inferior en vista móvil.

## Desarrollo local

```bash
npm install
npm run dev
```

Abrir en el navegador: `http://localhost:5173/`

## Compilación para producción

```bash
npm run build
npm run preview
```

## Despliegue automático en GitHub Pages

El proyecto incluye el workflow `.github/workflows/deploy-pages.yml` y `base: './'` en `vite.config.ts`. Al subir tus cambios a la rama `main` y activar **Settings → Pages → Source: GitHub Actions**, GitHub compila y publica automáticamente tu sitio en:

```text
https://<TU-USUARIO>.github.io/<NOMBRE-DEL-REPOSITORIO>/
```
