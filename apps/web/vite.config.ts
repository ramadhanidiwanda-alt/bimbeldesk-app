import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Stamps dist/sw.js with a build id derived from the emitted file names (which carry content
 * hashes). A new deploy therefore ships a byte-different service worker, the browser installs
 * it, and old shell caches are dropped. An unchanged build keeps the same id.
 */
function versiServiceWorker(): Plugin {
  let outDir = 'dist';
  let berkas: string[] = [];
  return {
    name: 'bimbeldesk-sw-versi',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    generateBundle(_, bundle) { berkas = Object.keys(bundle).sort(); },
    closeBundle() {
      const sw = path.join(outDir, 'sw.js');
      const id = createHash('sha256').update(berkas.join('\n')).update(readFileSync(sw)).digest('hex').slice(0, 12);
      writeFileSync(sw, readFileSync(sw, 'utf8').replace('__BUILD_ID__', id));
    },
  };
}

export default defineConfig({
  plugins:[react(),tailwindcss(),versiServiceWorker()],
  resolve:{alias:{'@':path.resolve(import.meta.dirname,'./src')}},
  server:{port:5173,proxy:{'/api':'http://127.0.0.1:3200'}},
});
