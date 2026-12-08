import { defineConfig } from 'vite';
export default defineConfig({
  server: { host: '127.0.0.1', port: 5210, strictPort: true },
  preview: { host: '127.0.0.1', port: 4210, strictPort: true },
  build: { chunkSizeWarningLimit: 1500 },
});
