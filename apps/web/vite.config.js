import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Em desenvolvimento, /subscribe aponta para a página de inscrição (em produção o Express faz isso).
const subscribeRewrite = {
  name: 'subscribe-rewrite',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/subscribe' || req.url?.startsWith('/subscribe?')) req.url = req.url.replace('/subscribe', '/subscribe.html');
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), subscribeRewrite],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        subscribe: resolve(import.meta.dirname, 'subscribe.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/v1': 'http://127.0.0.1:3000', '/health': 'http://127.0.0.1:3000' },
  },
});
