import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    // Em dev, o Vite faz de proxy para a API (em produção é o Nginx).
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
