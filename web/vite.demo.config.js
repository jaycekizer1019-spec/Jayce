import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Redirects every import of transport.js to the static one.
 *
 * Matching on the specifier string is not enough — the module is imported as
 * both './transport.js' and './lib/transport.js' — so resolve first and compare
 * the actual file, which catches every importer.
 */
function staticTransport() {
  const live = path.resolve(dir, 'src/lib/transport.js');
  const stub = path.resolve(dir, 'src/lib/transport.demo.js');

  return {
    name: 'aurum-static-transport',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source.includes('transport.demo')) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved && path.normalize(resolved.id) === live ? stub : null;
    },
  };
}

/**
 * Builds the read-only preview: same app, static transport, one JS chunk and
 * one CSS file so `scripts/build-preview.mjs` can inline it into a single page.
 */
export default defineConfig({
  plugins: [staticTransport(), react()],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify('1') },
  build: {
    outDir: 'dist-demo',
    cssCodeSplit: false,
    assetsInlineLimit: 1024 * 1024,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'app.js',
        assetFileNames: 'app.[ext]',
      },
    },
  },
});
