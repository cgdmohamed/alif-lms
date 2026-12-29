import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { createServer, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Emits static HTML for indexable public routes plus robots.txt / sitemap.xml. */
function prerenderMarketing(): Plugin {
  return {
    name: 'alif-prerender-marketing',
    apply: 'build',
    async closeBundle() {
      const server = await createServer({
        configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
        server: { middlewareMode: true },
        appType: 'custom',
        logLevel: 'silent',
      });
      try {
        const { prerender } = await server.ssrLoadModule('/scripts/prerender.tsx');
        prerender(fileURLToPath(new URL('./dist', import.meta.url)));
      } finally {
        await server.close();
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), prerenderMarketing()],
  optimizeDeps: {
    // Discover dependencies in both lazy app roots before the first navigation.
    entries: ['index.html', 'src/AdminRoot.tsx', 'src/public/PublicApp.tsx'],
    include: ['radix-ui', 'cn'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
  },
});
