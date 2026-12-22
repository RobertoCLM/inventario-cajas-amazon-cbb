import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const tempDir = env?.TEMP || env?.TMP || '.';

export default defineConfig({
  base: './',
  plugins: [react()],
  // Store Vite pre-bundle cache outside Dropbox to prevent Windows EBUSY file-lock errors
  cacheDir: `${tempDir}/vite-cache-inventario-amazon-cbb`,
  server: {
    port: 5173,
    host: true,
  },
});
